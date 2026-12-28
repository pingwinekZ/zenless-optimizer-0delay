import { useCallback, useRef, useState } from 'react'
import {
  getResult,
  getStatus,
  ManagerError,
  postDismantle,
  postEquip,
  postLock,
  postTune,
  postUpgrade,
} from './client'
import { chunkCommand, commandInstructionCount } from './commands'
import type {
  InstructionAction,
  InstructionOutcome,
  ManagerCommand,
} from './types'

const POLL_INTERVAL_MS = 1000
/** A full inventory walk can take minutes; this only stops an endless poll. */
const MAX_WAIT_MS = 20 * 60 * 1000

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

/** Which action each instruction in `command` performs, keyed by disc id. */
function actionsOf(command: ManagerCommand) {
  const actions = new Map<
    string,
    { action: InstructionAction; location?: string }
  >()
  if (command.kind === 'lock') {
    for (const item of command.lock) actions.set(item.id, { action: 'lock' })
    for (const item of command.unlock)
      actions.set(item.id, { action: 'unlock' })
    for (const item of command.dismantle ?? [])
      actions.set(item.id, { action: 'dismantle' })
  } else if (command.kind === 'dismantle') {
    for (const item of command.dismantle)
      actions.set(item.id, { action: 'dismantle' })
  } else if (command.kind === 'equip') {
    for (const entry of command.equip)
      actions.set(entry.item.id, {
        action: 'equip',
        location: entry.location,
      })
  } else if (command.kind === 'tune') {
    for (const entry of command.tune)
      if (entry.id) actions.set(entry.id, { action: 'tune' })
  } else {
    for (const entry of command.upgrade)
      actions.set(entry.item.id, {
        action: 'upgrade',
        ...(entry.location ? { location: entry.location } : {}),
      })
  }
  return actions
}

function submit(port: number, command: ManagerCommand, minMax = false) {
  const flag = minMax ? { minMax: true } : {}
  if (command.kind === 'lock')
    return postLock(port, {
      ...flag,
      lock: command.lock.map((item) => item.dto),
      unlock: command.unlock.map((item) => item.dto),
      dismantle: (command.dismantle ?? []).map((item) => item.dto),
    })
  if (command.kind === 'dismantle')
    return postDismantle(port, {
      ...flag,
      dismantle: command.dismantle.map((item) => item.dto),
    })
  if (command.kind === 'equip')
    return postEquip(port, {
      ...flag,
      equip: command.equip.map((entry) => ({
        disc: entry.item.dto,
        location: entry.location,
      })),
    })
  if (command.kind === 'tune')
    return postTune(port, { ...flag, tune: command.tune })
  return postUpgrade(port, {
    ...flag,
    upgrade: command.upgrade.map((entry) => ({
      disc: entry.item.dto,
      ...(entry.location ? { location: entry.location } : {}),
      ...(entry.targetLevel !== undefined
        ? { targetLevel: entry.targetLevel }
        : {}),
    })),
  })
}

export type JobProgressPhase = {
  label: string
  completed: number
  total: number
}

export type JobRunState = {
  phase: 'idle' | 'running' | 'done' | 'error'
  /** Chunk counter, 1-based, for "batch 2 of 3". */
  batch: number
  batches: number
  progress: JobProgressPhase | null
  outcomes: InstructionOutcome[]
  error: ManagerError | Error | null
}

export const initialJobState: JobRunState = {
  phase: 'idle',
  batch: 0,
  batches: 0,
  progress: null,
  outcomes: [],
  error: null,
}

/**
 * Submit one manager command, poll until it completes and map the result
 * back to per-instruction outcomes. Exported for the Min-Max run loop, which
 * executes one instruction at a time.
 */
export async function runManagerCommand(
  port: number,
  command: ManagerCommand,
  onProgress: (progress: JobProgressPhase) => void = () => {},
  options: { minMax?: boolean } = {}
): Promise<InstructionOutcome[]> {
  const actions = actionsOf(command)
  const accepted = await submit(port, command, options.minMax === true)
  const deadline = Date.now() + MAX_WAIT_MS

  for (;;) {
    if (Date.now() > deadline)
      throw new ManagerError('http', 0, 'Timed out waiting for the job.')
    const status = await getStatus(port)
    if (status.state === 'running') {
      onProgress({
        label: status.progress?.phase ?? 'Working',
        completed: status.progress?.completed ?? 0,
        total: status.progress?.total ?? commandInstructionCount(command),
      })
    } else if (status.state === 'completed') {
      // `completed` also covers the previous job until ours starts reporting,
      // so only stop once the finished job is the one we submitted.
      if (status.jobId === accepted.jobId) break
    }
    await sleep(POLL_INTERVAL_MS)
  }

  const result = await getResult(port, accepted.jobId)
  return result.results
    .map((instructionResult) => {
      const target = actions.get(instructionResult.id)
      if (!target) return null
      return {
        discId: instructionResult.id,
        action: target.action,
        ...(target.location ? { location: target.location } : {}),
        result: instructionResult,
      } satisfies InstructionOutcome
    })
    .filter((outcome): outcome is InstructionOutcome => outcome !== null)
}

/**
 * Runs commands back to back, one manager job at a time.
 *
 * There is no cancel endpoint on the manager side, so the only way to stop is
 * the manager's own UI; this stops watching instead of pretending to cancel.
 */
export function useManagerJob(port: number) {
  const [state, setState] = useState<JobRunState>(initialJobState)
  const runningRef = useRef(false)

  const run = useCallback(
    async (
      commands: ManagerCommand[]
    ): Promise<InstructionOutcome[] | null> => {
      if (runningRef.current) return null
      runningRef.current = true
      const chunks = commands.flatMap((command) => chunkCommand(command))
      setState({
        phase: 'running',
        batch: 0,
        batches: chunks.length,
        progress: null,
        outcomes: [],
        error: null,
      })
      const outcomes: InstructionOutcome[] = []
      try {
        for (let i = 0; i < chunks.length; i++) {
          const command = chunks[i]!
          setState((s) => ({ ...s, batch: i + 1, progress: null }))
          const chunkOutcomes = await runManagerCommand(
            port,
            command,
            (progress) => setState((s) => ({ ...s, progress }))
          )
          outcomes.push(...chunkOutcomes)
        }
        setState({
          phase: 'done',
          batch: chunks.length,
          batches: chunks.length,
          progress: null,
          outcomes,
          error: null,
        })
        return outcomes
      } catch (error) {
        setState({
          phase: 'error',
          batch: 0,
          batches: chunks.length,
          progress: null,
          outcomes,
          error: error instanceof Error ? error : new Error(String(error)),
        })
        return outcomes.length ? outcomes : null
      } finally {
        runningRef.current = false
      }
    },
    [port]
  )

  const reset = useCallback(() => setState(initialJobState), [])

  return { state, run, reset, running: state.phase === 'running' }
}
