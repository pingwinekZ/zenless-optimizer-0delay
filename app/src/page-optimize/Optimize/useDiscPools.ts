import { useDataManagerValues } from '@zenless-optimizer/common/database-ui'
import { buildCount } from '@zenless-optimizer/game-opt/solver'
import type { CharacterKey, WengineKey } from '@zenless-optimizer/zzz/consts'
import type { OptConfig, ZzzDatabase } from '@zenless-optimizer/zzz/db'
import { useEffect, useMemo } from 'react'
import {
  getMergedEffectiveStats,
  getMergedSubstatWeights,
} from '../../page-discs/scoring/statWeightUtils'
import {
  buildPermutationDetails,
  type DiscPoolOptions,
  filterDiscsBySets,
  filterWengineKeys,
} from './discFiltering'
import { buildOptimizerDiscPools } from './optimizerPools'

/** Inputs for the disc-pool hook — values owned by `OptimizeWrapper`. */
export type DiscPoolInputs = {
  database: ZzzDatabase
  characterKey: CharacterKey
  /** The character's equipped wengine (used by equipped-only search mode). */
  equippedWengineKey: WengineKey | '' | undefined
  optConfig: OptConfig
  /** When true, discs are evaluated at max potential (max level + remaining
   * rolls into the character's best substats), keeping original IDs. */
  usePotentialBest: boolean
  setPermutationDetails: (
    details: ReturnType<typeof buildPermutationDetails>
  ) => void
  setPermutations: (n: number) => void
}

/**
 * The optimizer's search space: discs grouped and filtered by slot, the
 * wengine keys to sweep, and the permutation counts the sidebar reports.
 * Owns both data-manager subscriptions and the sidebar-details effect.
 * Verbatim move from `Optimize/index.tsx`.
 */
export function useDiscPools(inputs: DiscPoolInputs) {
  const {
    database,
    characterKey,
    equippedWengineKey,
    optConfig,
    usePotentialBest,
    setPermutationDetails,
    setPermutations,
  } = inputs

  const discs = useDataManagerValues(database.discs)
  const allWengineData = useDataManagerValues(database.wengines)

  // Get custom sort order for priority checking
  // When empty, all characters have equal priority (no filtering)
  const customSortOrder = useMemo(
    () => database.displayCharacter.get()?.customSortOrder ?? [],
    [database.displayCharacter]
  )

  const filterOptions = useMemo<DiscPoolOptions>(
    () => ({
      levelLow: optConfig.levelLow,
      levelHigh: optConfig.levelHigh,
      useEquipped: optConfig.useEquipped,
      useCharacterPriority: optConfig.useCharacterPriority,
      slot4: optConfig.slot4,
      slot5: optConfig.slot5,
      slot6: optConfig.slot6,
      characterKey,
      customSortOrder,
    }),
    [
      optConfig.slot4,
      optConfig.slot5,
      optConfig.slot6,
      optConfig.levelLow,
      optConfig.levelHigh,
      optConfig.useEquipped,
      optConfig.useCharacterPriority,
      characterKey,
      customSortOrder,
    ]
  )

  const scoring = useMemo(
    () =>
      usePotentialBest
        ? {
            effectiveStats: getMergedEffectiveStats(characterKey, database),
            weights: getMergedSubstatWeights(characterKey, database),
          }
        : { effectiveStats: [], weights: {} },
    [usePotentialBest, characterKey, database]
  )

  // Potentially-best view: same pools, but each disc is boosted to max
  // potential for this character (max-level main stat + remaining rolls into
  // the character's best substats). IDs are preserved so solver results still
  // reference the real discs. Filtering uses real levels.
  const { discsBySlot: boostedDiscsBySlot, potentialDiscMap } = useMemo(
    () =>
      buildOptimizerDiscPools({
        discs,
        filter: filterOptions,
        effectiveStats: scoring.effectiveStats,
        weights: scoring.weights,
        usePotentialBest,
      }),
    [discs, filterOptions, scoring, usePotentialBest]
  )

  const filteredWengineKeys = useMemo(
    () =>
      filterWengineKeys(allWengineData, {
        optWengine: optConfig.optWengine,
        wEngineTypes: optConfig.wEngineTypes,
        equippedWengineKey,
      }),
    [
      equippedWengineKey,
      allWengineData,
      optConfig.optWengine,
      optConfig.wEngineTypes,
    ]
  )

  // Compute filtered discs per slot based on active set filters.
  // When set filters are active, only discs from the selected sets
  // contribute to the permutation estimate shown to the user.
  const filteredDiscsBySlot = useMemo(
    () =>
      filterDiscsBySets(
        boostedDiscsBySlot,
        optConfig.setFilter2,
        optConfig.setFilter4
      ),
    [boostedDiscsBySlot, optConfig.setFilter2, optConfig.setFilter4]
  )

  // Total permutations: the disc × wengine space the solver enumerates.
  // 'Perms' must report this and not the set-filtered count below — set
  // filters are solver constraints, not pool filters, so the solver still
  // sweeps every combination and 'Searched' could otherwise exceed 'Perms'.
  const totalPermutations = useMemo(
    () =>
      buildCount(Object.values(boostedDiscsBySlot)) *
      filteredWengineKeys.length,
    [filteredWengineKeys.length, boostedDiscsBySlot]
  )

  // Update sidebar permutation details:
  // - count: number of discs per slot AFTER the active set filters
  // - total: number of discs per slot BEFORE any filters (raw from all discs)
  // This way the PermutationDisplay shows the filter reduction ratio
  // (e.g. slot 5 with Pen Ratio filter might show 1/13 - 8%), which is a
  // lower-bound estimate of how many builds can satisfy the filters.
  useEffect(() => {
    setPermutationDetails(buildPermutationDetails(discs, filteredDiscsBySlot))
    setPermutations(totalPermutations)
  }, [
    discs,
    filteredDiscsBySlot,
    totalPermutations,
    setPermutationDetails,
    setPermutations,
  ])

  return {
    discsBySlot: boostedDiscsBySlot,
    filteredWengineKeys,
    totalPermutations,
    potentialDiscMap,
  }
}
