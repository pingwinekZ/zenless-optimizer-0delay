import type {
  DiscMainStatKey,
  DiscSetKey,
  DiscSlotKey,
  DiscSubStatKey,
  PandoStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allDiscSubStatKeys,
  allElementalDmgMainStatKeys,
  disc2pEffect,
  discSlotToMainStatKeys,
} from '@zenless-optimizer/zzz/consts'
import type { CustomFlexPattern } from '@zenless-optimizer/zzz/db'
import type { IDisc } from '@zenless-optimizer/zzz/zood'
import { computePatternRarity } from './discQuality'

/** Rare main stat + substat pattern that locks without build demand. */
export type FlexPattern = {
  key: string
  slotKey: DiscSlotKey
  mainStatKey: DiscMainStatKey
  requiredSubstats: DiscSubStatKey[]
  /** Drop probability of the pattern (lower = rarer). */
  rarity: number
  /** When set, only sets whose 2p effect grants this stat match. */
  twoPieceEffect?: PandoStatKey
  /** True for user-created patterns. */
  custom?: boolean
}

export function makeFlexPatternKey(
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey,
  requiredSubstats: readonly DiscSubStatKey[],
  twoPieceEffect?: PandoStatKey
): string {
  const sorted = [...new Set(requiredSubstats)].sort()
  const base = `flex:${slotKey}:${mainStatKey}:${sorted.join(',')}`
  return twoPieceEffect ? `${base}:2p=${twoPieceEffect}` : base
}

type RawFlex = [
  DiscSlotKey,
  (DiscMainStatKey | 'elemental%')[],
  DiscSubStatKey[],
]

/** Curated ZZZ patterns worth locking for any build. */
const CURATED: RawFlex[] = [
  ['1', ['hp'], ['crit_', 'crit_dmg_', 'atk_']],
  ['2', ['atk'], ['crit_', 'crit_dmg_', 'atk_']],
  ['3', ['def'], ['crit_', 'crit_dmg_', 'atk_']],
  ['4', ['anomProf'], ['crit_', 'crit_dmg_']],
  ['4', ['crit_'], ['crit_dmg_', 'atk_']],
  ['4', ['crit_dmg_'], ['crit_', 'atk_']],
  ['4', ['atk_', 'hp_', 'def_'], ['crit_', 'crit_dmg_']],
  ['5', ['elemental%'], ['crit_', 'crit_dmg_']],
  ['5', ['atk_', 'hp_', 'def_', 'pen_'], ['crit_', 'crit_dmg_']],
  [
    '6',
    ['enerRegen_', 'impact_', 'anomMas_', 'atk_', 'hp_', 'def_'],
    ['crit_', 'crit_dmg_'],
  ],
]

function expandMainStats(
  mainStats: (DiscMainStatKey | 'elemental%')[]
): DiscMainStatKey[] {
  const result: DiscMainStatKey[] = []
  for (const key of mainStats) {
    if (key === 'elemental%') {
      for (const electric of allElementalDmgMainStatKeys) result.push(electric)
    } else result.push(key)
  }
  return result
}

function buildPattern(
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey,
  requiredSubstats: DiscSubStatKey[],
  custom: boolean,
  twoPieceEffect?: PandoStatKey
): FlexPattern | null {
  if (!discSlotToMainStatKeys[slotKey].includes(mainStatKey)) return null
  const subs = [...new Set(requiredSubstats)].sort()
  if (subs.length === 0 || subs.length > 4) return null
  if (subs.some((sub) => !allDiscSubStatKeys.includes(sub))) return null
  if ((subs as string[]).includes(mainStatKey)) return null
  const rarity = computePatternRarity(slotKey, mainStatKey, subs)
  if (!(rarity > 0)) return null
  const pattern: FlexPattern = {
    key: makeFlexPatternKey(slotKey, mainStatKey, subs, twoPieceEffect),
    slotKey,
    mainStatKey,
    requiredSubstats: subs,
    rarity,
  }
  if (custom) pattern.custom = true
  if (twoPieceEffect) pattern.twoPieceEffect = twoPieceEffect
  return pattern
}

export const curatedFlexPatterns: FlexPattern[] = (() => {
  const patterns: FlexPattern[] = []
  const seen = new Set<string>()
  for (const [slotKey, mainStats, requiredSubstats] of CURATED) {
    for (const mainStatKey of expandMainStats(mainStats)) {
      const pattern = buildPattern(
        slotKey,
        mainStatKey,
        requiredSubstats,
        false
      )
      if (!pattern || seen.has(pattern.key)) continue
      seen.add(pattern.key)
      patterns.push(pattern)
    }
  }
  return patterns
})()

export function buildCustomFlexPatterns(
  custom: readonly CustomFlexPattern[]
): FlexPattern[] {
  const patterns: FlexPattern[] = []
  for (const entry of custom) {
    const pattern = buildPattern(
      entry.slotKey,
      entry.mainStatKey,
      entry.requiredSubstats,
      true,
      entry.twoPieceEffect
    )
    if (pattern) patterns.push(pattern)
  }
  return patterns
}

/** Enabled patterns: curated plus custom, minus disabled keys. */
export function resolveFlexPatterns(
  custom: readonly CustomFlexPattern[],
  disabledKeys: readonly string[]
): FlexPattern[] {
  const disabled = new Set(disabledKeys)
  const patterns = [...curatedFlexPatterns, ...buildCustomFlexPatterns(custom)]
  const seen = new Set<string>()
  const result: FlexPattern[] = []
  for (const pattern of patterns) {
    if (disabled.has(pattern.key) || seen.has(pattern.key)) continue
    seen.add(pattern.key)
    result.push(pattern)
  }
  return result
}

const elementalMainStats: ReadonlySet<string> = new Set(
  allElementalDmgMainStatKeys
)

/**
 * A set whose 2p effect grants one element's DMG bonus is only useful with that
 * same elemental main stat; another element's DMG main stat is wasted on it.
 */
function setMatchesPattern(setKey: DiscSetKey, pattern: FlexPattern): boolean {
  const effect: Partial<Record<PandoStatKey, number>> =
    disc2pEffect[setKey] ?? {}
  if (pattern.twoPieceEffect && !(pattern.twoPieceEffect in effect))
    return false
  if (elementalMainStats.has(pattern.mainStatKey)) {
    for (const key of Object.keys(effect)) {
      if (elementalMainStats.has(key) && key !== pattern.mainStatKey)
        return false
    }
  }
  return true
}

export function matchFlexPattern(
  disc: Pick<IDisc, 'setKey' | 'slotKey' | 'mainStatKey' | 'substats'>,
  patterns: readonly FlexPattern[]
): FlexPattern | null {
  if (disc.substats.length === 0) return null
  const keys = new Set(disc.substats.map((sub) => sub.key as DiscSubStatKey))
  for (const pattern of patterns) {
    if (pattern.slotKey !== disc.slotKey) continue
    if (pattern.mainStatKey !== disc.mainStatKey) continue
    if (!setMatchesPattern(disc.setKey, pattern)) continue
    if (pattern.requiredSubstats.every((sub) => keys.has(sub))) return pattern
  }
  return null
}

export function flexPatternLabel(pattern: {
  mainStatKey: string
  requiredSubstats: readonly string[]
}): string {
  return [pattern.mainStatKey, ...pattern.requiredSubstats].join(' + ')
}
