import type { DiscRarityKey } from '@zenless-optimizer/zzz/consts'
import { discMaxLevel } from '@zenless-optimizer/zzz/consts'

/**
 * Explicit, versioned material cost tables for Min-Max planning.
 *
 * Upgrade EXP per level (level `n` is the EXP to go from `n-1` to `n`),
 * sourced from the Drive Disc enhancement table. Credits are always 1.5x EXP.
 * Tuning costs follow Advanced Tuning with random main stat and substats:
 * 3 Hi-Fi Master Copies for a random partition, 6 when a partition is
 * selected. Min-Max always tunes x1 and never selects main stat or substats.
 */
export const MIN_MAX_COST_TABLE_VERSION = 'zzz-2026.12' as const

export type MaterialCost = {
  /** Total Drive Disc EXP (Plating Agents converted to EXP). */
  discExp: number
  credits: number
  hiFiMasterCopies: number
}

export type MaterialKey = keyof MaterialCost
export const materialKeys = [
  'discExp',
  'credits',
  'hiFiMasterCopies',
] as const satisfies readonly MaterialKey[]

export function zeroCost(): MaterialCost {
  return {
    discExp: 0,
    credits: 0,
    hiFiMasterCopies: 0,
  }
}

export function addCost(a: MaterialCost, b: MaterialCost): MaterialCost {
  return {
    discExp: a.discExp + b.discExp,
    credits: a.credits + b.credits,
    hiFiMasterCopies: a.hiFiMasterCopies + b.hiFiMasterCopies,
  }
}

export function subtractCost(a: MaterialCost, b: MaterialCost): MaterialCost {
  return {
    discExp: a.discExp - b.discExp,
    credits: a.credits - b.credits,
    hiFiMasterCopies: a.hiFiMasterCopies - b.hiFiMasterCopies,
  }
}

export function canAfford(balance: MaterialCost, cost: MaterialCost): boolean {
  return materialKeys.every((key) => balance[key] >= cost[key])
}

export function costIsZero(cost: MaterialCost): boolean {
  return materialKeys.every((key) => cost[key] === 0)
}

export function totalCostAmount(cost: MaterialCost): number {
  return materialKeys.reduce((sum, key) => sum + cost[key], 0)
}

const EXP_BY_RARITY: Record<DiscRarityKey, readonly number[]> = {
  B: [240, 360, 600, 720, 840, 1080, 1200, 1320, 1640],
  A: [400, 600, 1010, 1210, 1410, 1810, 2020, 2220, 2620, 3020, 3430, 4250],
  S: [
    480, 720, 1200, 1440, 1680, 2160, 2400, 2640, 3120, 3600, 4080, 5040, 5760,
    6480, 7200,
  ],
}

export const CREDITS_PER_EXP = 1.5

/** Accumulated EXP for each level 0..cap (index is level). */
function cumulativeExp(rarity: DiscRarityKey): number[] {
  const perLevel = EXP_BY_RARITY[rarity]
  const result = [0]
  for (const exp of perLevel) result.push(result[result.length - 1]! + exp)
  return result
}

const CUMULATIVE_EXP: Record<DiscRarityKey, number[]> = {
  S: cumulativeExp('S'),
  A: cumulativeExp('A'),
  B: cumulativeExp('B'),
}

/** Validate that the tables line up with the game's rarity caps. */
export function costTableIssues(): string[] {
  const issues: string[] = []
  for (const rarity of ['S', 'A', 'B'] as const) {
    if (EXP_BY_RARITY[rarity].length !== discMaxLevel[rarity])
      issues.push(
        `${rarity}: expected ${discMaxLevel[rarity]} levels, got ${EXP_BY_RARITY[rarity].length}`
      )
    if (CUMULATIVE_EXP[rarity].length !== discMaxLevel[rarity] + 1)
      issues.push(`${rarity}: cumulative table length mismatch`)
  }
  return issues
}

/**
 * Cost to raise a disc from `fromLevel` to `toLevel`. Levels are clamped to
 * the rarity cap; throwing on an impossible range keeps planner bugs loud.
 */
export function discUpgradeCost(
  rarity: DiscRarityKey,
  fromLevel: number,
  toLevel: number
): MaterialCost {
  const cap = discMaxLevel[rarity]
  if (
    !Number.isFinite(fromLevel) ||
    !Number.isFinite(toLevel) ||
    fromLevel < 0 ||
    toLevel > cap ||
    toLevel < fromLevel
  )
    throw new RangeError(
      `Invalid upgrade range ${fromLevel}->${toLevel} for ${rarity}-rank disc (cap ${cap})`
    )
  const exp =
    CUMULATIVE_EXP[rarity][toLevel]! - CUMULATIVE_EXP[rarity][fromLevel]!
  return {
    ...zeroCost(),
    discExp: exp,
    credits: Math.round(exp * CREDITS_PER_EXP),
  }
}

/** Total EXP to raise a fresh disc of `rarity` from +0 to its level cap. */
export function fullUpgradeExp(rarity: DiscRarityKey = 'S'): number {
  return discUpgradeCost(rarity, 0, discMaxLevel[rarity]).discExp
}

/** Stage levels (multiples of 3) available above `currentLevel`. */
export function remainingStageLevels(
  rarity: DiscRarityKey,
  currentLevel: number
): number[] {
  const cap = discMaxLevel[rarity]
  const stages: number[] = []
  for (
    let level = Math.floor(currentLevel / 3) * 3 + 3;
    level <= cap;
    level += 3
  )
    stages.push(level)
  return stages
}

/** The next upgrade milestone (multiple of 3), or undefined at the cap. */
export function nextStageLevel(
  rarity: DiscRarityKey,
  currentLevel: number
): number | undefined {
  return remainingStageLevels(rarity, currentLevel)[0]
}

export const ADVANCED_TUNE_BASE_HIFI = 3
export const ADVANCED_TUNE_PARTITION_HIFI = 6

/**
 * Cost of one Advanced Tuning action (count 1) with random main stat and
 * substats. A random partition costs 3 Hi-Fi Master Copies; targeting a
 * partition costs 6.
 */
export function tuneCost(spec: { slotKey: string }): MaterialCost {
  const partitionSelected = spec.slotKey !== '' && spec.slotKey !== 'random'
  return {
    ...zeroCost(),
    hiFiMasterCopies: partitionSelected
      ? ADVANCED_TUNE_PARTITION_HIFI
      : ADVANCED_TUNE_BASE_HIFI,
  }
}
