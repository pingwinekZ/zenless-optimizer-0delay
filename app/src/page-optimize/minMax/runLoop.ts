import type { DiscSlotKey } from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import type { LiveImportSnapshot } from '@zenless-optimizer/zzz/websocket/useLiveImport'
import {
  buildEquipCommand,
  buildTuneCommand,
  buildUpgradeCommand,
} from '../../discManager/commands'
import { toDiscDto } from '../../discManager/toDiscDto'
import {
  appliedStatuses,
  type InstructionOutcome,
  type ManagerCommand,
} from '../../discManager/types'
import {
  type JobProgressPhase,
  runManagerCommand,
} from '../../discManager/useManagerJob'
import {
  addCost,
  discUpgradeCost,
  type MaterialCost,
  materialKeys,
  subtractCost,
  zeroCost,
} from './costs'
import {
  type MinMaxAction,
  type MinMaxEvaluate,
  type MinMaxPlan,
  type MinMaxSetup,
  planMinMax,
} from './planner'

/**
 * Advanced Tuning is intentionally disabled for now. The tune action types and
 * execution branch stay dormant so tuning can be re-enabled later without a
 * persisted-data migration.
 */
export const MIN_MAX_ADVANCED_TUNING_ENABLED = false

export type MinMaxStopReason =
  | 'done'
  | 'budget-exhausted'
  | 'user-stop'
  | 'live-unusable'
  | 'unconfirmed'
  | 'ambiguous-tune'
  | 'optimizer-error'
  | 'manager-error'
  | 'action-failed'
  | 'state-mismatch'
  | 'budget-mismatch'

export type MinMaxActionRecord = {
  seq: number
  action: MinMaxAction
  status: 'confirmed' | 'failed' | 'unconfirmed'
  /** Material actually deducted for this action. */
  spent: MaterialCost
  /** Post-action disc uid (new uid for tune). */
  uid?: number
  levelAfter?: number
  locationAfter?: string
  message?: string
}

export type MinMaxRunResult = {
  reason: MinMaxStopReason
  message?: string
  plan: MinMaxPlan | undefined
  balances: MaterialCost
  spent: MaterialCost
  snapshot: LiveImportSnapshot
  records: MinMaxActionRecord[]
}

export type MinMaxRunCallbacks = {
  onPlan?: (
    plan: MinMaxPlan,
    snapshot: LiveImportSnapshot,
    balances: MaterialCost
  ) => void
  onActionStart?: (action: MinMaxAction, command: ManagerCommand) => void
  onProgress?: (action: MinMaxAction, progress: JobProgressPhase) => void
  onRecord?: (record: MinMaxActionRecord) => void
}

export type MinMaxRunOptions = {
  setup: MinMaxSetup
  balances: MaterialCost
  initialSnapshot: LiveImportSnapshot
  /** Frozen headless optimizer evaluator (Potentially Best Discs). */
  evaluate: MinMaxEvaluate
  port: number
  signal?: AbortSignal
  /** How long to wait for a confirming snapshot after each manager job. */
  confirmTimeoutMs?: number
  execute?: typeof runManagerCommand
  waitForSnapshot: (
    afterRevision: number,
    timeoutMs?: number
  ) => Promise<LiveImportSnapshot>
  /** Whether live capture is still connected/usable before the next action. */
  isLiveUsable?: () => boolean
  /** Latest snapshot observed by the host, if newer than the last confirmed one. */
  getLatestSnapshot?: () => LiveImportSnapshot | undefined
  now?: () => number
  callbacks?: MinMaxRunCallbacks
}

const DEFAULT_CONFIRM_TIMEOUT_MS = 30_000
const MAX_ACTIONS = 10_000

function discByUid(snapshot: LiveImportSnapshot, uid: number) {
  return snapshot.discs.find((disc) => disc.uid === uid)
}

function outcomesApplied(
  outcomes: readonly InstructionOutcome[],
  instructionId: string
) {
  const outcome = outcomes.find((entry) => entry.discId === instructionId)
  if (!outcome)
    return {
      ok: false as const,
      message: 'Manager returned no result for the instruction.',
    }
  if (!appliedStatuses.includes(outcome.result.status)) {
    const detail = outcome.result.message ? `: ${outcome.result.message}` : ''
    return {
      ok: false as const,
      message: `Manager reported ${outcome.result.status}${detail}`,
    }
  }
  return { ok: true as const, status: outcome.result.status }
}

function tuneMatches(
  disc: ICachedDisc,
  blueprint: Extract<MinMaxAction, { kind: 'tune' }>['blueprint']
) {
  if (disc.setKey !== blueprint.setKey) return false
  if (disc.rarity !== 'S') return false
  if (blueprint.targetSlotKey && disc.slotKey !== blueprint.targetSlotKey)
    return false
  return true
}

type SnapshotWaitResult =
  | { kind: 'confirmed'; snapshot: LiveImportSnapshot }
  | { kind: 'ambiguous'; snapshot: LiveImportSnapshot; message: string }
  | { kind: 'unconfirmed'; snapshot: LiveImportSnapshot; message: string }
  | { kind: 'timeout'; snapshot: LiveImportSnapshot; message: string }
  | { kind: 'connection-error'; snapshot: LiveImportSnapshot; message: string }

async function waitForConfirmation(input: {
  afterRevision: number
  timeoutMs: number
  now: () => number
  waitForSnapshot: MinMaxRunOptions['waitForSnapshot']
  baseline: LiveImportSnapshot
  check: (
    snapshot: LiveImportSnapshot
  ) =>
    | { kind: 'confirmed' }
    | { kind: 'wait' }
    | { kind: 'ambiguous'; message: string }
}): Promise<SnapshotWaitResult> {
  const { afterRevision, timeoutMs, now, waitForSnapshot, check } = input
  const deadline = now() + timeoutMs
  let revision = afterRevision
  let last = input.baseline
  for (;;) {
    const remaining = deadline - now()
    if (remaining <= 0)
      return {
        kind: 'timeout',
        snapshot: last,
        message: 'Timed out waiting for a newer live-import snapshot.',
      }
    let snapshot: LiveImportSnapshot
    try {
      snapshot = await waitForSnapshot(revision, remaining)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const timedOut = /timed out/i.test(message)
      return {
        kind: timedOut ? 'timeout' : 'connection-error',
        snapshot: last,
        message,
      }
    }
    last = snapshot
    if (!snapshot.hasUids)
      return {
        kind: 'unconfirmed',
        snapshot,
        message: 'Live-import snapshot did not include disc uids.',
      }
    const result = check(snapshot)
    if (result.kind === 'confirmed') return { kind: 'confirmed', snapshot }
    if (result.kind === 'ambiguous')
      return { kind: 'ambiguous', snapshot, message: result.message }
    revision = snapshot.revision
  }
}

function negativeBalance(balance: MaterialCost) {
  return materialKeys.some((key) => balance[key] < 0)
}

function buildActionCommand(
  action: MinMaxAction,
  disc: ICachedDisc | undefined,
  characterKey: MinMaxSetup['characterKey']
): { command: ManagerCommand } | { error: string } {
  if (action.kind === 'tune') {
    const blueprint = action.blueprint
    return {
      command: buildTuneCommand(action.id, {
        setKey: blueprint.setKey,
        slotKey: blueprint.targetSlotKey ?? 'random',
      }),
    }
  }

  if (!disc)
    return { error: 'The target disc is no longer in the live snapshot.' }

  if (action.kind === 'equip') {
    const command = buildEquipCommand([{ id: action.id, disc }], characterKey)
    if (!command) return { error: 'No equip instruction could be built.' }
    return { command }
  }

  return {
    command: buildUpgradeCommand(
      { id: action.id, dto: toDiscDto(disc, action.id) },
      characterKey,
      action.targetLevel
    ),
  }
}

/**
 * Adaptive one-action-at-a-time Min-Max run loop.
 *
 * Each iteration re-plans from the latest live-import snapshot and remaining
 * balances, submits exactly one manager instruction, then waits for a newer
 * snapshot to confirm the postcondition before deducting materials and
 * re-planning. Any ambiguity or missing confirmation stops automation.
 */
export async function runMinMaxLoop(
  options: MinMaxRunOptions
): Promise<MinMaxRunResult> {
  const {
    setup,
    initialSnapshot,
    evaluate,
    port,
    signal,
    confirmTimeoutMs = DEFAULT_CONFIRM_TIMEOUT_MS,
    execute = runManagerCommand,
    waitForSnapshot,
    isLiveUsable,
    getLatestSnapshot,
    callbacks,
  } = options
  const now = options.now ?? (() => Date.now())

  let balances = { ...options.balances }
  let spent = zeroCost()
  let snapshot = initialSnapshot
  let plan: MinMaxPlan | undefined
  let slotCursor: DiscSlotKey = '1'
  const records: MinMaxActionRecord[] = []

  const finish = async (
    reason: MinMaxStopReason,
    message?: string
  ): Promise<MinMaxRunResult> => {
    // Always leave the caller with a plan computed from the snapshot and
    // balances at the actual stop point (e.g. a confirmed upgrade that then
    // hit a budget mismatch, or a user stop after the in-flight action).
    if (snapshot.hasUids && reason !== 'optimizer-error') {
      try {
        plan = await planMinMax({
          setup,
          discs: snapshot.discs,
          balances,
          evaluate,
          slotCursor,
          ...(signal ? { signal } : {}),
        })
        callbacks?.onPlan?.(plan, snapshot, balances)
      } catch {
        // Keep the last good plan when the final re-plan fails.
      }
    }
    return {
      reason,
      ...(message ? { message } : {}),
      plan,
      balances,
      spent,
      snapshot,
      records,
    }
  }

  if (!snapshot.hasUids)
    return finish(
      'live-unusable',
      'Live-import snapshot does not contain disc uids.'
    )

  for (let seq = 0; seq < MAX_ACTIONS; seq++) {
    if (signal?.aborted) return finish('user-stop', 'Stopped by user.')

    const latest = getLatestSnapshot?.()
    if (latest && latest.revision > snapshot.revision) snapshot = latest
    if (!snapshot.hasUids || isLiveUsable?.() === false)
      return finish(
        'live-unusable',
        'Live-import connection or UID-bearing snapshot is no longer available.'
      )

    let nextPlan: MinMaxPlan
    try {
      nextPlan = await planMinMax({
        setup,
        discs: snapshot.discs,
        balances,
        evaluate,
        slotCursor,
        ...(signal ? { signal } : {}),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return finish('optimizer-error', `Optimizer failed: ${message}`)
    }
    plan = nextPlan
    callbacks?.onPlan?.(nextPlan, snapshot, balances)

    if (nextPlan.selectionMissing)
      return finish(
        'optimizer-error',
        'The optimizer returned no feasible build for the current setup.'
      )

    const nextSlotCursor: DiscSlotKey = nextPlan.nextSlotCursor ?? slotCursor
    const action = nextPlan.nextAction
    if (!action) {
      return plan.budgetLimited
        ? finish(
            'budget-exhausted',
            'No affordable improvement remains with the current materials.'
          )
        : finish('done', 'No further improvements are available.')
    }

    if (signal?.aborted) return finish('user-stop', 'Stopped by user.')

    if (action.kind === 'equip') {
      const current = discByUid(snapshot, action.uid)
      if (!current)
        return finish(
          'state-mismatch',
          `Disc uid ${action.uid} is missing from the current snapshot.`
        )
      if (current.location === setup.characterKey) {
        // Already satisfied between plan and execution; no instruction needed.
        const record: MinMaxActionRecord = {
          seq,
          action,
          status: 'confirmed',
          spent: zeroCost(),
          uid: action.uid,
          levelAfter: current.level,
          locationAfter: current.location,
          message: 'Already equipped.',
        }
        records.push(record)
        callbacks?.onRecord?.(record)
        slotCursor = nextSlotCursor
        continue
      }
    }

    if (action.kind === 'upgrade') {
      const current = discByUid(snapshot, action.uid)
      if (!current)
        return finish(
          'state-mismatch',
          `Disc uid ${action.uid} is missing from the current snapshot.`
        )
      if (current.level >= action.targetLevel) {
        const record: MinMaxActionRecord = {
          seq,
          action,
          status: 'confirmed',
          spent: zeroCost(),
          uid: action.uid,
          levelAfter: current.level,
          locationAfter: current.location,
          message: 'Upgrade already satisfied.',
        }
        records.push(record)
        callbacks?.onRecord?.(record)
        slotCursor = nextSlotCursor
        continue
      }
    }

    if (action.kind === 'tune' && !MIN_MAX_ADVANCED_TUNING_ENABLED) {
      return finish('state-mismatch', 'Advanced Tuning is disabled in Min-Max.')
    }

    const beforeDisc =
      action.kind === 'tune' ? undefined : discByUid(snapshot, action.uid)
    const built = buildActionCommand(action, beforeDisc, setup.characterKey)
    if ('error' in built) return finish('state-mismatch', built.error)

    callbacks?.onActionStart?.(action, built.command)

    let outcomes: InstructionOutcome[]
    try {
      outcomes = await execute(
        port,
        built.command,
        (progress) => callbacks?.onProgress?.(action, progress),
        { minMax: true }
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const record: MinMaxActionRecord = {
        seq,
        action,
        status: 'failed',
        spent: zeroCost(),
        message,
      }
      records.push(record)
      callbacks?.onRecord?.(record)
      return finish('manager-error', message)
    }

    const applied = outcomesApplied(outcomes, action.id)
    if (!applied.ok) {
      const record: MinMaxActionRecord = {
        seq,
        action,
        status: 'failed',
        spent: zeroCost(),
        message: applied.message,
      }
      records.push(record)
      callbacks?.onRecord?.(record)
      return finish('action-failed', applied.message)
    }

    const beforeRevision = snapshot.revision
    const knownUids = new Set(
      snapshot.discs
        .map((disc) => disc.uid)
        .filter((uid): uid is number => uid !== undefined)
    )

    if (action.kind === 'tune') {
      const blueprint = action.blueprint
      const waited = await waitForConfirmation({
        afterRevision: beforeRevision,
        timeoutMs: confirmTimeoutMs,
        now,
        waitForSnapshot,
        baseline: snapshot,
        check: (next) => {
          const candidates = next.discs.filter(
            (disc) =>
              disc.uid !== undefined &&
              !knownUids.has(disc.uid) &&
              tuneMatches(disc, blueprint)
          )
          if (candidates.length === 1) return { kind: 'confirmed' }
          if (candidates.length > 1)
            return {
              kind: 'ambiguous',
              message: `Live snapshot contains ${candidates.length} new tuned discs matching the tuning blueprint.`,
            }
          return { kind: 'wait' }
        },
      })
      if (waited.kind !== 'confirmed') {
        const reason: MinMaxStopReason =
          waited.kind === 'connection-error' || waited.kind === 'unconfirmed'
            ? 'live-unusable'
            : waited.kind === 'ambiguous'
              ? 'ambiguous-tune'
              : 'unconfirmed'
        const record: MinMaxActionRecord = {
          seq,
          action,
          status: 'unconfirmed',
          spent: zeroCost(),
          message: waited.message,
        }
        records.push(record)
        callbacks?.onRecord?.(record)
        snapshot = waited.snapshot
        return finish(reason, waited.message)
      }

      const newDisc = waited.snapshot.discs.find(
        (disc) =>
          disc.uid !== undefined &&
          !knownUids.has(disc.uid) &&
          tuneMatches(disc, blueprint)
      )
      const cost = { ...action.cost }
      const nextBalances = subtractCost(balances, cost)
      if (negativeBalance(nextBalances)) {
        const message = 'Tuning cost exceeds the remaining material balance.'
        const record: MinMaxActionRecord = {
          seq,
          action,
          status: 'unconfirmed',
          spent: zeroCost(),
          ...(newDisc?.uid !== undefined ? { uid: newDisc.uid } : {}),
          message,
        }
        records.push(record)
        callbacks?.onRecord?.(record)
        snapshot = waited.snapshot
        return finish('budget-mismatch', message)
      }
      balances = nextBalances
      spent = addCost(spent, cost)
      snapshot = waited.snapshot
      const record: MinMaxActionRecord = {
        seq,
        action,
        status: 'confirmed',
        spent: cost,
        ...(newDisc?.uid !== undefined ? { uid: newDisc.uid } : {}),
        ...(newDisc ? { levelAfter: newDisc.level } : {}),
        ...(newDisc ? { locationAfter: newDisc.location } : {}),
      }
      records.push(record)
      callbacks?.onRecord?.(record)
      slotCursor = nextSlotCursor
      continue
    }

    if (action.kind === 'equip') {
      const uid = action.uid
      const waited = await waitForConfirmation({
        afterRevision: beforeRevision,
        timeoutMs: confirmTimeoutMs,
        now,
        waitForSnapshot,
        baseline: snapshot,
        check: (next) => {
          const disc = discByUid(next, uid)
          return disc?.location === setup.characterKey
            ? { kind: 'confirmed' }
            : { kind: 'wait' }
        },
      })
      if (waited.kind !== 'confirmed') {
        const reason: MinMaxStopReason =
          waited.kind === 'connection-error' || waited.kind === 'unconfirmed'
            ? 'live-unusable'
            : waited.kind === 'ambiguous'
              ? 'unconfirmed'
              : 'unconfirmed'
        const record: MinMaxActionRecord = {
          seq,
          action,
          status: 'unconfirmed',
          spent: zeroCost(),
          uid,
          message: waited.message,
        }
        records.push(record)
        callbacks?.onRecord?.(record)
        snapshot = waited.snapshot
        return finish(reason, waited.message)
      }
      const confirmedDisc = discByUid(waited.snapshot, uid)
      snapshot = waited.snapshot
      const record: MinMaxActionRecord = {
        seq,
        action,
        status: 'confirmed',
        spent: zeroCost(),
        uid,
        ...(confirmedDisc ? { levelAfter: confirmedDisc.level } : {}),
        ...(confirmedDisc ? { locationAfter: confirmedDisc.location } : {}),
      }
      records.push(record)
      callbacks?.onRecord?.(record)
      slotCursor = nextSlotCursor
      continue
    }

    // upgrade
    const uid = action.uid
    const before = beforeDisc
    if (!before)
      return finish(
        'state-mismatch',
        `Disc uid ${uid} is missing from the current snapshot.`
      )
    const waited = await waitForConfirmation({
      afterRevision: beforeRevision,
      timeoutMs: confirmTimeoutMs,
      now,
      waitForSnapshot,
      baseline: snapshot,
      check: (next) => {
        const disc = discByUid(next, uid)
        if (!disc) return { kind: 'wait' }
        if (disc.level >= action.targetLevel) return { kind: 'confirmed' }
        return { kind: 'wait' }
      },
    })
    if (waited.kind !== 'confirmed') {
      const reason: MinMaxStopReason =
        waited.kind === 'connection-error' || waited.kind === 'unconfirmed'
          ? 'live-unusable'
          : 'unconfirmed'
      const record: MinMaxActionRecord = {
        seq,
        action,
        status: 'unconfirmed',
        spent: zeroCost(),
        uid,
        message: waited.message,
      }
      records.push(record)
      callbacks?.onRecord?.(record)
      snapshot = waited.snapshot
      return finish(reason, waited.message)
    }
    const confirmedDisc = discByUid(waited.snapshot, uid)
    if (!confirmedDisc) {
      snapshot = waited.snapshot
      return finish(
        'state-mismatch',
        `Disc uid ${uid} disappeared from the snapshot after upgrade.`
      )
    }
    let cost: MaterialCost
    try {
      cost = discUpgradeCost(before.rarity, before.level, confirmedDisc.level)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      snapshot = waited.snapshot
      return finish('state-mismatch', message)
    }
    const nextBalances = subtractCost(balances, cost)
    if (negativeBalance(nextBalances)) {
      const message =
        'Upgrade cost exceeds the remaining material balance; the snapshot may contain a larger upgrade than planned.'
      const record: MinMaxActionRecord = {
        seq,
        action,
        status: 'unconfirmed',
        spent: zeroCost(),
        uid,
        ...(confirmedDisc ? { levelAfter: confirmedDisc.level } : {}),
        ...(confirmedDisc ? { locationAfter: confirmedDisc.location } : {}),
        message,
      }
      records.push(record)
      callbacks?.onRecord?.(record)
      snapshot = waited.snapshot
      return finish('budget-mismatch', message)
    }
    balances = nextBalances
    spent = addCost(spent, cost)
    snapshot = waited.snapshot
    const record: MinMaxActionRecord = {
      seq,
      action,
      status: 'confirmed',
      spent: cost,
      uid,
      levelAfter: confirmedDisc.level,
      locationAfter: confirmedDisc.location,
    }
    records.push(record)
    callbacks?.onRecord?.(record)
    slotCursor = nextSlotCursor
  }

  return finish(
    'unconfirmed',
    'Stopped after reaching the safety action limit.'
  )
}
