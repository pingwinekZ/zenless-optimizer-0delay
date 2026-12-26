import type { DiscSubStatKey } from '@zenless-optimizer/zzz/consts'
import {
  discMaxLevel,
  discSubstatRollData,
} from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import { materializeBoostedSubstats } from '../../page-discs/scoring/potentialDiscs'

export type StatWeights = Partial<Record<DiscSubStatKey, number>>

function activeSubstats(disc: ICachedDisc) {
  return disc.substats.filter(
    (s): s is { key: DiscSubStatKey; upgrades: number } =>
      !!s.key && s.upgrades > 0
  )
}

/**
 * Best-case greedy allocation of `rollCount` future enhancement rolls for
 * this character. Mirrors `planPotentialRolls` but works from any current
 * level/stage, not only from the disc's full remaining max-level budget.
 */
export function optimisticRolls(
  disc: ICachedDisc,
  rollCount: number,
  effectiveStats: readonly DiscSubStatKey[],
  weights: StatWeights
): DiscSubStatKey[] {
  if (rollCount <= 0) return []
  const maxPerStat = discSubstatRollData[disc.rarity].numUpgrades
  const existing = new Map<DiscSubStatKey, number>()
  for (const sub of activeSubstats(disc)) {
    existing.set(sub.key, (existing.get(sub.key) ?? 0) + sub.upgrades)
  }
  const candidateKeys = [
    ...new Set([
      ...effectiveStats,
      ...(Object.keys(weights).filter(Boolean) as DiscSubStatKey[]),
    ]),
  ]
  if (candidateKeys.length === 0) return []
  const weightOf = (key: DiscSubStatKey) => weights[key] ?? 1
  const ordered = [...candidateKeys].sort(
    (a, b) => weightOf(b) - weightOf(a) || a.localeCompare(b)
  )

  const rolls: DiscSubStatKey[] = []
  for (let i = 0; i < rollCount; i++) {
    let chosen: DiscSubStatKey | null = null
    for (const key of ordered) {
      const current = existing.get(key)
      if (current !== undefined) {
        if (current >= maxPerStat) continue
        existing.set(key, current + 1)
      } else {
        if (existing.size >= 4) continue
        existing.set(key, 1)
      }
      chosen = key
      break
    }
    if (!chosen) break
    rolls.push(chosen)
  }
  return rolls
}

/**
 * Optimistic post-state of `disc` once enhanced to `targetLevel`: every new
 * enhancement roll lands on the character's best remaining substats.
 */
export function optimisticDiscAtLevel(
  disc: ICachedDisc,
  targetLevel: number,
  effectiveStats: readonly DiscSubStatKey[],
  weights: StatWeights
): ICachedDisc {
  const maxLevel = discMaxLevel[disc.rarity]
  const level = Math.min(
    maxLevel,
    Math.max(disc.level, Math.floor(targetLevel))
  )
  if (level === disc.level) return disc
  const rolls = Math.max(0, Math.floor(level / 3) - Math.floor(disc.level / 3))
  const planned = optimisticRolls(disc, rolls, effectiveStats, weights)
  if (planned.length === 0) return { ...disc, level }
  return {
    ...disc,
    level,
    substats: materializeBoostedSubstats(disc, planned),
  }
}

/** Optimistic max-level ceiling for a disc. */
export function optimisticDiscPotential(
  disc: ICachedDisc,
  effectiveStats: readonly DiscSubStatKey[],
  weights: StatWeights
): ICachedDisc {
  return optimisticDiscAtLevel(
    disc,
    discMaxLevel[disc.rarity],
    effectiveStats,
    weights
  )
}

/** Weighted roll score of a disc's current substats for this character. */
export function discSubstatScore(
  disc: Pick<ICachedDisc, 'substats'>,
  effectiveStats: readonly DiscSubStatKey[],
  weights: StatWeights
): number {
  const effective = new Set(effectiveStats)
  let score = 0
  for (const sub of disc.substats) {
    if (!sub.key || sub.upgrades <= 0) continue
    const key = sub.key as DiscSubStatKey
    const weight = weights[key] ?? (effective.has(key) ? 1 : 0)
    score += sub.upgrades * weight
  }
  return score
}
