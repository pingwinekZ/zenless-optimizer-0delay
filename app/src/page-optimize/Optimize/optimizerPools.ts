import type { DiscSlotKey, DiscSubStatKey } from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import { boostDiscToPotential } from '../../page-discs/scoring/potentialDiscs'
import { type DiscPoolOptions, filterDiscsBySlot } from './discFiltering'

/**
 * Shared Potentially Best Discs candidate-pool builder used by both the
 * Optimize page and the Min-Max run loop. Applies the same slot/level/owner
 * filtering and boosts each disc to its max potential for the character.
 */
export function buildOptimizerDiscPools(input: {
  discs: readonly ICachedDisc[]
  filter: DiscPoolOptions
  effectiveStats: readonly DiscSubStatKey[]
  weights: Partial<Record<DiscSubStatKey, number>>
  usePotentialBest: boolean
}): {
  discsBySlot: Record<DiscSlotKey, ICachedDisc[]>
  potentialDiscMap: Record<string, ICachedDisc>
} {
  const filtered = filterDiscsBySlot(input.discs, input.filter)
  if (!input.usePotentialBest)
    return { discsBySlot: filtered, potentialDiscMap: {} }

  const map: Record<string, ICachedDisc> = {}
  const boosted = Object.fromEntries(
    (Object.entries(filtered) as [DiscSlotKey, ICachedDisc[]][]).map(
      ([slot, slotDiscs]) => [
        slot,
        slotDiscs.map((disc) => {
          const boostedDisc = boostDiscToPotential(
            disc,
            [...input.effectiveStats],
            input.weights
          )
          if (boostedDisc !== disc) map[disc.id] = boostedDisc
          return boostedDisc
        }),
      ]
    )
  ) as Record<DiscSlotKey, ICachedDisc[]>
  return { discsBySlot: boosted, potentialDiscMap: map }
}
