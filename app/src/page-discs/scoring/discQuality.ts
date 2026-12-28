import type {
  DiscMainStatKey,
  DiscSlotKey,
  DiscSubStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allDiscSubStatKeys,
  discSlotToMainStatKeys,
} from '@zenless-optimizer/zzz/consts'
import type { IDisc } from '@zenless-optimizer/zzz/zood'

/**
 * Quality tiers answer how close a disc is to its best possible score:
 * 95%+ of max potential is Prime, 85%+ Solid, 75%+ Filler, and anything below
 * is Fodder. The drop-probability helpers below are only used to pick the
 * substat pattern that defines a demand group and rare-pattern chance.
 */
export const qualityTiers = ['prime', 'solid', 'filler', 'fodder'] as const
export type QualityTier = (typeof qualityTiers)[number]

export const qualityTierRank: Record<QualityTier, number> = {
  prime: 0,
  solid: 1,
  filler: 2,
  fodder: 3,
}

/** Minimum potential (0..1) for each tier. */
export const qualityTierThresholds = {
  prime: 0.95,
  solid: 0.85,
  filler: 0.75,
} as const

export function qualityTierForPotential(potential: number): QualityTier {
  if (!Number.isFinite(potential)) return 'fodder'
  if (potential >= qualityTierThresholds.prime) return 'prime'
  if (potential >= qualityTierThresholds.solid) return 'solid'
  if (potential >= qualityTierThresholds.filler) return 'filler'
  return 'fodder'
}

/**
 * Approximate S-rank main stat drop weights per slot. Slots 1-3 are fixed.
 * Values are normalized in `getMainStatProbability`.
 */
const MAIN_STAT_WEIGHTS: Record<
  DiscSlotKey,
  Partial<Record<DiscMainStatKey, number>>
> = {
  '1': { hp: 1 },
  '2': { atk: 1 },
  '3': { def: 1 },
  '4': {
    hp_: 0.3,
    atk_: 0.3,
    def_: 0.3,
    crit_: 0.1 / 3,
    crit_dmg_: 0.1 / 3,
    anomProf: 0.1 / 3,
  },
  '5': {
    hp_: 0.2,
    atk_: 0.2,
    def_: 0.2,
    pen_: 0.1,
    electric_dmg_: 0.05,
    fire_dmg_: 0.05,
    ice_dmg_: 0.05,
    physical_dmg_: 0.05,
    ether_dmg_: 0.05,
    wind_dmg_: 0.05,
  },
  '6': {
    hp_: 0.2,
    atk_: 0.2,
    def_: 0.2,
    anomMas_: 0.1,
    impact_: 0.1,
    enerRegen_: 0.2,
  },
}

/**
 * Substat draw weights fitted to community tuning data: bulk stats are more
 * common than crit / pen / anomaly proficiency.
 */
const SUBSTAT_WEIGHTS: Record<DiscSubStatKey, number> = {
  hp: 11,
  hp_: 11,
  def: 11,
  def_: 11,
  atk: 10,
  atk_: 10,
  crit_: 9,
  crit_dmg_: 9,
  pen: 9,
  anomProf: 9,
}

const SUBSTAT_DRAWS = 4

/** Probability a freshly dropped S-rank disc has this main stat on this slot. */
export function getMainStatProbability(
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey
): number {
  const weights = MAIN_STAT_WEIGHTS[slotKey]
  if (!weights) return 0
  let total = 0
  for (const weight of Object.values(weights)) total += weight ?? 0
  if (total <= 0) return 0
  return (weights[mainStatKey] ?? 0) / total
}

export function getSubstatPool(mainStatKey: DiscMainStatKey): DiscSubStatKey[] {
  return allDiscSubStatKeys.filter((key) => key !== (mainStatKey as string))
}

const subProbCache = new Map<string, number>()

/**
 * Probability that a disc drawn from `pool` (weighted, without replacement)
 * ends up with at least `minHits` substats from `desired` among its 4 lines.
 */
function substatHitProbability(
  mainStatKey: DiscMainStatKey,
  desired: readonly DiscSubStatKey[],
  minHits: number
): number {
  if (minHits <= 0) return 1
  const pool = getSubstatPool(mainStatKey)
  const desiredSet = new Set(
    desired.filter((key) => pool.includes(key))
  ) as ReadonlySet<DiscSubStatKey>
  if (desiredSet.size === 0) return 0

  const cacheKey = `${mainStatKey}|${[...desiredSet].sort().join(',')}|${minHits}`
  const cached = subProbCache.get(cacheKey)
  if (cached !== undefined) return cached

  const items = pool.map((key) => ({
    weight: SUBSTAT_WEIGHTS[key],
    desired: desiredSet.has(key),
  }))
  const used = new Array<boolean>(items.length).fill(false)
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0)

  const walk = (
    remainingWeight: number,
    drawsLeft: number,
    hits: number,
    prob: number
  ): number => {
    if (hits >= minHits) return prob
    if (drawsLeft === 0 || hits + drawsLeft < minHits) return 0
    let sum = 0
    for (let i = 0; i < items.length; i++) {
      if (used[i]) continue
      const item = items[i]
      if (!item || remainingWeight <= 0) continue
      used[i] = true
      sum += walk(
        remainingWeight - item.weight,
        drawsLeft - 1,
        hits + (item.desired ? 1 : 0),
        prob * (item.weight / remainingWeight)
      )
      used[i] = false
    }
    return sum
  }

  const result = walk(totalWeight, SUBSTAT_DRAWS, 0, 1)
  subProbCache.set(cacheKey, result)
  return result
}

/**
 * Drop probability of a disc with this slot, main stat and required substats.
 * Returns 0 when a required substat equals the main stat (impossible roll).
 */
export function computePatternRarity(
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey,
  requiredSubstats: readonly DiscSubStatKey[]
): number {
  const mainProb = getMainStatProbability(slotKey, mainStatKey)
  const pool = getSubstatPool(mainStatKey)
  const unique = [...new Set(requiredSubstats)]
  const usable = unique.filter((key) => pool.includes(key))
  if (usable.length !== unique.length || usable.length === 0) return 0
  const subProb = substatHitProbability(mainStatKey, usable, usable.length)
  return Math.max(0, Math.min(1, mainProb * subProb))
}

/**
 * Drop probability of a disc with this slot and main stat that has at least
 * as many desired substat hits as `disc`.
 */
export function computeDiscPatternRarity(
  disc: Pick<IDisc, 'slotKey' | 'mainStatKey' | 'substats'>,
  desired: readonly DiscSubStatKey[]
): number {
  const mainProb = getMainStatProbability(disc.slotKey, disc.mainStatKey)
  const pool = getSubstatPool(disc.mainStatKey)
  const desiredSet = new Set(
    desired.filter((key) => pool.includes(key))
  ) as ReadonlySet<DiscSubStatKey>
  let hits = 0
  for (const sub of disc.substats) {
    if (desiredSet.has(sub.key as DiscSubStatKey)) hits++
  }
  const subProb =
    hits > 0 ? substatHitProbability(disc.mainStatKey, desired, hits) : 1
  return Math.max(0, Math.min(1, mainProb * subProb))
}

/**
 * Picks the substats a character cares about: those with at least half the
 * top weight. Lower-weight stats only rank pieces inside a tier.
 */
export function desiredSubstatsFromWeights(
  effectiveStats: readonly DiscSubStatKey[],
  weights: Partial<Record<DiscSubStatKey, number>>
): DiscSubStatKey[] {
  let maxWeight = 0
  for (const stat of effectiveStats) {
    const weight = weights[stat] ?? 0
    if (weight > maxWeight) maxWeight = weight
  }
  if (maxWeight <= 0) return []
  return effectiveStats.filter(
    (stat) => (weights[stat] ?? 0) >= maxWeight * 0.5
  )
}

export function desiredSignature(desired: readonly DiscSubStatKey[]): string {
  return [...desired].sort().join(',')
}

export function getMainStatsForSlot(
  slotKey: DiscSlotKey,
  mainStats?: Partial<Record<DiscSlotKey, DiscMainStatKey[]>>
): DiscMainStatKey[] {
  const configured = mainStats?.[slotKey]
  if (configured && configured.length > 0) return configured
  return [...discSlotToMainStatKeys[slotKey]]
}
