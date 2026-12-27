import type {
  DiscMainStatKey,
  DiscSlotKey,
  DiscSubStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allDiscSubStatKeys,
  allElementalDmgMainStatKeys,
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
  /** True for user-created patterns. */
  custom?: boolean
}

export function makeFlexPatternKey(
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey,
  requiredSubstats: readonly DiscSubStatKey[]
): string {
  const sorted = [...new Set(requiredSubstats)].sort()
  return `flex:${slotKey}:${mainStatKey}:${sorted.join(',')}`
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
  custom: boolean
): FlexPattern | null {
  if (!discSlotToMainStatKeys[slotKey].includes(mainStatKey)) return null
  const subs = [...new Set(requiredSubstats)].sort()
  if (subs.length === 0 || subs.length > 4) return null
  if (subs.some((sub) => !allDiscSubStatKeys.includes(sub))) return null
  if ((subs as string[]).includes(mainStatKey)) return null
  const rarity = computePatternRarity(slotKey, mainStatKey, subs)
  if (!(rarity > 0)) return null
  const pattern: FlexPattern = {
    key: makeFlexPatternKey(slotKey, mainStatKey, subs),
    slotKey,
    mainStatKey,
    requiredSubstats: subs,
    rarity,
  }
  if (custom) pattern.custom = true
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
      true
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

export function matchFlexPattern(
  disc: Pick<IDisc, 'slotKey' | 'mainStatKey' | 'substats'>,
  patterns: readonly FlexPattern[]
): FlexPattern | null {
  if (disc.substats.length === 0) return null
  const keys = new Set(disc.substats.map((sub) => sub.key as DiscSubStatKey))
  for (const pattern of patterns) {
    if (pattern.slotKey !== disc.slotKey) continue
    if (pattern.mainStatKey !== disc.mainStatKey) continue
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
