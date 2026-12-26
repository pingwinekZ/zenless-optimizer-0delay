import type { DiscRarityKey } from '@zenless-optimizer/zzz/consts'
import type { CapturedMaterials } from '@zenless-optimizer/zzz/schema'
import {
  fullUpgradeExp,
  type MaterialCost,
  type MaterialKey,
  materialKeys,
  zeroCost,
} from './costs'

/** Drive Disc EXP granted by each Plating Agent, matching the packet capture. */
export const PLATING_AGENT_EXP = {
  moldedPlatingAgent: 100,
  crystallizedPlatingAgent: 500,
  etherPlatingAgent: 2000,
} as const

export type MaterialCaps = Partial<Record<MaterialKey, number>>

/**
 * Convert captured material counts into Min-Max resource caps.
 *
 * - captured Dennies cap credits
 * - captured Plating Agents convert to total Drive Disc EXP
 * - captured Hi-Fi Master Copies cap tuning copies
 *
 * Missing captured keys produce no cap for that resource so an unseen item is
 * never mistaken for a zero balance.
 */
export function capsFromCapturedMaterials(
  materials: CapturedMaterials | undefined
): MaterialCaps {
  const caps: MaterialCaps = {}
  if (!materials) return caps
  if (materials.dennies !== undefined) caps.credits = materials.dennies
  if (materials.hifiMasterCopy !== undefined)
    caps.hiFiMasterCopies = materials.hifiMasterCopy

  const platingKeys = Object.keys(
    PLATING_AGENT_EXP
  ) as (keyof typeof PLATING_AGENT_EXP)[]
  if (platingKeys.some((key) => materials[key] !== undefined)) {
    caps.discExp = platingKeys.reduce(
      (sum, key) => sum + (materials[key] ?? 0) * PLATING_AGENT_EXP[key],
      0
    )
  }
  return caps
}

/** Default each known resource to its captured cap, keeping fallbacks for unknown resources. */
export function balancesFromCapturedMaterials(
  materials: CapturedMaterials | undefined,
  fallback: MaterialCost
): MaterialCost {
  const caps = capsFromCapturedMaterials(materials)
  const result = { ...zeroCost() }
  for (const key of materialKeys) {
    result[key] = caps[key] ?? fallback[key]
  }
  return result
}

/**
 * How many fresh discs could be taken from +0 to the level cap with `discExp`.
 * Fractional so the UI can show partial progress toward another disc.
 */
export function equivalentFullUpgradeDiscs(
  discExp: number,
  rarity: DiscRarityKey = 'S'
): number {
  const fullCost = fullUpgradeExp(rarity)
  return fullCost > 0 ? discExp / fullCost : 0
}

/** Clamp balances down to any captured caps without raising them. */
export function clampBalancesToCaps(
  balances: MaterialCost,
  caps: MaterialCaps
): MaterialCost {
  const result = { ...balances }
  for (const key of materialKeys) {
    const cap = caps[key]
    if (cap !== undefined && result[key] > cap) result[key] = cap
  }
  return result
}
