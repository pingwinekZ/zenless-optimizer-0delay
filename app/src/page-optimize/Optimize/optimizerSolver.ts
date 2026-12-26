import type {
  BuildResult,
  Candidate,
  Progress as SolverProgress,
} from '@zenless-optimizer/game-opt/solver'
import { Solver } from '@zenless-optimizer/game-opt/solver'
import type {
  CharacterKey,
  DiscSetKey,
  DiscSlotKey,
  PhaseKey,
  WengineKey,
} from '@zenless-optimizer/zzz/consts'
import { allDiscSlotKeys } from '@zenless-optimizer/zzz/consts'
import type {
  ICachedDisc,
  StatFilter,
  TargetTag,
  Team,
} from '@zenless-optimizer/zzz/db'
import type { Calculator } from '@zenless-optimizer/zzz/formula'
import { createSolverConfig } from '@zenless-optimizer/zzz/solver'
import { resolveSolverFrames } from './solverResults'
import { sliceResultsToLimit } from './solverRunUtils'

/** Frames resolved from the frozen team and optimization target. */
export function resolveOptimizerFrames(team: Team, target: TargetTag) {
  return resolveSolverFrames(team, target)
}

export type OptimizerSolverConfigInputs = {
  characterKey: CharacterKey
  calc: Calculator
  team: Team
  target: TargetTag
  statFilters: Array<Omit<StatFilter, 'disabled'>>
  setFilter2: DiscSetKey[]
  setFilter4: DiscSetKey[]
  wengineKeys: WengineKey[]
  wenginePhase: PhaseKey
  discsBySlot: Record<DiscSlotKey, ICachedDisc[]>
  numWorkers: number
  limit: number
  setProgress?: (progress: SolverProgress) => void
  recipeCandidates?: Candidate<string>[]
}

/**
 * Shared solver-config builder used by the Optimize page and headless
 * Min-Max evaluation. Resolves team/target frames the same way for both.
 */
export function createOptimizerSolverConfig(
  inputs: OptimizerSolverConfigInputs
) {
  const frames = resolveOptimizerFrames(inputs.team, inputs.target)
  return createSolverConfig(
    inputs.characterKey,
    inputs.calc,
    frames,
    inputs.statFilters,
    inputs.setFilter2,
    inputs.setFilter4,
    inputs.wengineKeys,
    inputs.wenginePhase,
    inputs.discsBySlot,
    inputs.numWorkers,
    inputs.limit,
    inputs.setProgress ?? (() => {}),
    inputs.recipeCandidates
  )
}

export type HeadlessOptimizerInputs = {
  characterKey: CharacterKey
  calc: Calculator
  team: Team
  target: TargetTag
  statFilters: Array<Omit<StatFilter, 'disabled'>>
  setFilter2: DiscSetKey[]
  setFilter4: DiscSetKey[]
  wengineKeys: WengineKey[]
  wenginePhase: PhaseKey
  discsBySlot: Record<DiscSlotKey, ICachedDisc[]>
  limit?: number
  numWorkers?: number
  signal?: AbortSignal
}

export type OptimizerBuildSelection = {
  value: number
  wengineKey: string
  discIds: Record<DiscSlotKey, string | undefined>
  /** Solver-selected boosted disc object per slot. */
  discs: Partial<Record<DiscSlotKey, ICachedDisc>>
}

export type HeadlessOptimizerResult = {
  builds: OptimizerBuildSelection[]
}

function mapBuildResult(
  result: BuildResult<string>,
  discsById: ReadonlyMap<string, ICachedDisc>
): OptimizerBuildSelection {
  const ids = result.ids.map((id) =>
    id === undefined ? undefined : String(id)
  )
  const discIds = {} as Record<DiscSlotKey, string | undefined>
  const discs: Partial<Record<DiscSlotKey, ICachedDisc>> = {}
  allDiscSlotKeys.forEach((slotKey, index) => {
    const id = ids[index + 1]
    discIds[slotKey] = id
    const disc = id !== undefined ? discsById.get(id) : undefined
    if (disc) discs[slotKey] = disc
  })
  return {
    value: result.value,
    wengineKey: ids[0] ?? '',
    discIds,
    discs,
  }
}

function hasEmptySlot(discsBySlot: Record<DiscSlotKey, ICachedDisc[]>) {
  return allDiscSlotKeys.some((slotKey) => discsBySlot[slotKey].length === 0)
}

/**
 * Headless Potentially Best Discs optimization against a disc pool that the
 * caller already boosted. Uses the same solver config as the Optimize page
 * and returns the selected build(s) ordered by value.
 */
export async function runOptimizerHeadless(
  inputs: HeadlessOptimizerInputs
): Promise<HeadlessOptimizerResult> {
  if (inputs.wengineKeys.length === 0 || hasEmptySlot(inputs.discsBySlot))
    return { builds: [] }

  const discsById = new Map<string, ICachedDisc>()
  for (const slotKey of allDiscSlotKeys)
    for (const disc of inputs.discsBySlot[slotKey]) discsById.set(disc.id, disc)

  const config = createOptimizerSolverConfig({
    ...inputs,
    numWorkers: inputs.numWorkers ?? 1,
    limit: inputs.limit ?? 100,
  })
  const optimizer = new Solver<string>(config)

  let removeAbortListener: (() => void) | undefined
  if (inputs.signal) {
    if (inputs.signal.aborted) {
      optimizer.terminate(new Error('Optimizer cancelled.'))
      throw new Error('Optimizer cancelled.')
    }
    const onAbort = () => optimizer.terminate(new Error('Optimizer cancelled.'))
    inputs.signal.addEventListener('abort', onAbort, { once: true })
    removeAbortListener = () =>
      inputs.signal?.removeEventListener('abort', onAbort)
  }

  try {
    const raw = await optimizer.results
    const results = sliceResultsToLimit(raw, inputs.limit ?? 100)
    return {
      builds: results.map((result) => mapBuildResult(result, discsById)),
    }
  } finally {
    removeAbortListener?.()
  }
}
