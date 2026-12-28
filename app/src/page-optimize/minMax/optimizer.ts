import type {
  DiscSlotKey,
  PhaseKey,
  WengineKey,
} from '@zenless-optimizer/zzz/consts'
import { allDiscSlotKeys, discMaxLevel } from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc, TargetTag, Team } from '@zenless-optimizer/zzz/db'
import type { Calculator } from '@zenless-optimizer/zzz/formula'
import { buildOptimizerDiscPools } from '../Optimize/optimizerPools'
import { runOptimizerHeadless } from '../Optimize/optimizerSolver'
import type { MinMaxEvaluate } from './planner'

export type MinMaxEvaluatorDeps = {
  calc: Calculator
  team: Team
  target: TargetTag
  wenginePhase: PhaseKey
}

/**
 * Create a Min-Max evaluator that runs the real optimizer headlessly in
 * Potentially Best Discs mode:
 * - same owned-disc slot/owner filtering as the Optimize page (level range
 *   ignored so low-level discs are still considered),
 * - same `boostDiscToPotential` max-potential boost,
 * - same team/target frames and solver config,
 * - frozen set/slot-main-stat/stat filters and fixed W-engine.
 *
 * The selected solver disc IDs are mapped back to the current snapshot discs
 * so callers get the optimizer-chosen uid per slot.
 */
export function createMinMaxEvaluator(
  deps: MinMaxEvaluatorDeps
): MinMaxEvaluate {
  return async ({ setup, discs }, options) => {
    const pools = buildOptimizerDiscPools({
      discs,
      effectiveStats: setup.effectiveStats,
      weights: setup.weights,
      usePotentialBest: true,
      filter: {
        levelLow: 0,
        levelHigh: discMaxLevel['S'],
        useEquipped: setup.allowOtherCharacters,
        useCharacterPriority: setup.useCharacterPriority,
        slot4: setup.slotMainStats['4'] ?? [],
        slot5: setup.slotMainStats['5'] ?? [],
        slot6: setup.slotMainStats['6'] ?? [],
        characterKey: setup.characterKey,
        customSortOrder: [...(setup.customSortOrder ?? [])],
      },
    })

    const wengineKeys = setup.wengineKey ? [setup.wengineKey as WengineKey] : []
    const statFilters = (setup.statFilters ?? []).filter(
      (filter) => !filter.disabled
    )

    const result = await runOptimizerHeadless({
      characterKey: setup.characterKey,
      calc: deps.calc,
      team: deps.team,
      target: deps.target,
      statFilters,
      setFilter2: [...setup.setFilter2],
      setFilter4: [...setup.setFilter4],
      wengineKeys,
      wenginePhase: deps.wenginePhase,
      discsBySlot: pools.discsBySlot,
      limit: setup.maxBuildsToShow ?? 100,
      ...(options?.signal ? { signal: options.signal } : {}),
    })

    const top = result.builds[0]
    if (!top) return undefined

    const byId = new Map<string, ICachedDisc>()
    const byUid = new Map<number, ICachedDisc>()
    for (const disc of discs) {
      byId.set(disc.id, disc)
      if (disc.uid !== undefined) byUid.set(disc.uid, disc)
    }

    const slots: Partial<
      Record<DiscSlotKey, { disc: ICachedDisc; uid: number }>
    > = {}
    for (const slotKey of allDiscSlotKeys) {
      const boosted = top.discs[slotKey]
      if (!boosted) continue
      const actual =
        byId.get(boosted.id) ??
        (boosted.uid !== undefined ? byUid.get(boosted.uid) : undefined)
      if (!actual || actual.uid === undefined) continue
      slots[slotKey] = { disc: actual, uid: actual.uid }
    }

    return { value: top.value, slots }
  }
}
