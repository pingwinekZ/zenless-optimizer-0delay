import {
  zodBoolean,
  zodClampedNumber,
  zodFilteredArray,
} from '@zenless-optimizer/common/database'
import type {
  CharacterKey,
  DiscMainStatKey,
  DiscSlotKey,
  DiscSubStatKey,
  PandoStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allCharacterKeys,
  allDiscMainStatKeys,
  allDiscSlotKeys,
  allDiscSubStatKeys,
  disc2pEffect,
  discSlotToMainStatKeys,
} from '@zenless-optimizer/zzz/consts'
import { z } from 'zod'
import type { ZzzDatabase } from '../Database'
import { DataEntry } from '../DataEntry'

/** Manual per-disc pin, overriding whatever the triage engine decides. */
export const triageOverrideValues = ['lock', 'keep', 'discard'] as const
export type TriageOverride = (typeof triageOverrideValues)[number]

const overridesSchema: z.ZodType<Record<string, TriageOverride>> = z.preprocess(
  (val) => {
    const result: Record<string, TriageOverride> = {}
    if (typeof val !== 'object' || val === null) return result
    for (const [id, value] of Object.entries(val as Record<string, unknown>)) {
      if (triageOverrideValues.includes(value as TriageOverride))
        result[id] = value as TriageOverride
    }
    return result
  },
  z.record(z.string(), z.enum(triageOverrideValues))
)

/**
 * Per-character saved build targets: characters present in this map are scored
 * with every listed build's optimizer target and disc filters, while every
 * other character keeps its default stat weights. Multiple builds for the same
 * character are all considered when judging a disc.
 */
export type DiscTriageBuildTargets = Partial<Record<CharacterKey, string[]>>

export type DiscTriageBuildSelection = {
  characterKey: CharacterKey
  buildName: string
}

const buildTargetsSchema: z.ZodType<DiscTriageBuildTargets> = z.preprocess(
  (val) => {
    const result: DiscTriageBuildTargets = {}
    if (typeof val !== 'object' || val === null || Array.isArray(val))
      return result
    for (const [key, rawBuildNames] of Object.entries(
      val as Record<string, unknown>
    )) {
      if (!(allCharacterKeys as readonly string[]).includes(key)) continue
      // Accept the old single-build string form as a one-element list.
      const names = Array.isArray(rawBuildNames)
        ? rawBuildNames
        : typeof rawBuildNames === 'string'
          ? [rawBuildNames]
          : []
      const buildNames: string[] = []
      for (const name of names) {
        if (typeof name !== 'string' || name.length === 0) continue
        if (!buildNames.includes(name)) buildNames.push(name)
      }
      if (buildNames.length > 0) result[key as CharacterKey] = buildNames
    }
    return result
  },
  z.record(z.string(), z.array(z.string()))
)

const twoPieceEffectKeys: ReadonlySet<string> = new Set(
  Object.values(disc2pEffect).flatMap((effect) => Object.keys(effect))
)

/** User-created rare pattern: a slot, main stat and required substats. */
export type CustomFlexPattern = {
  slotKey: DiscSlotKey
  mainStatKey: DiscMainStatKey
  requiredSubstats: DiscSubStatKey[]
  /** Optional set 2-piece effect the disc's set must provide. */
  twoPieceEffect?: PandoStatKey
}

const customFlexPatternsSchema: z.ZodType<CustomFlexPattern[]> = z.preprocess(
  (val) => {
    const result: CustomFlexPattern[] = []
    if (!Array.isArray(val)) return result
    const seen = new Set<string>()
    for (const raw of val) {
      if (typeof raw !== 'object' || raw === null) continue
      const rec = raw as Record<string, unknown>
      const slotKey = rec.slotKey
      if (
        typeof slotKey !== 'string' ||
        !(allDiscSlotKeys as readonly string[]).includes(slotKey)
      )
        continue
      const mainOptions = discSlotToMainStatKeys[slotKey as DiscSlotKey]
      const mainStatKey = rec.mainStatKey
      if (
        typeof mainStatKey !== 'string' ||
        !(mainOptions as readonly string[]).includes(mainStatKey)
      )
        continue
      const rawSubs = Array.isArray(rec.requiredSubstats)
        ? rec.requiredSubstats
        : []
      const subs: DiscSubStatKey[] = []
      for (const sub of rawSubs) {
        if (typeof sub !== 'string') continue
        if (!(allDiscSubStatKeys as readonly string[]).includes(sub)) continue
        if (sub === mainStatKey) continue
        if (!subs.includes(sub as DiscSubStatKey))
          subs.push(sub as DiscSubStatKey)
      }
      if (subs.length === 0 || subs.length > 4) continue
      subs.sort()
      const rawEffect = rec.twoPieceEffect
      const twoPieceEffect =
        typeof rawEffect === 'string' && twoPieceEffectKeys.has(rawEffect)
          ? (rawEffect as PandoStatKey)
          : undefined
      const key = `${slotKey}|${mainStatKey}|${subs.join(',')}|${twoPieceEffect ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      const pattern: CustomFlexPattern = {
        slotKey: slotKey as DiscSlotKey,
        mainStatKey: mainStatKey as DiscMainStatKey,
        requiredSubstats: subs,
      }
      if (twoPieceEffect) pattern.twoPieceEffect = twoPieceEffect
      result.push(pattern)
    }
    return result
  },
  z.array(
    z.object({
      slotKey: z.enum(allDiscSlotKeys),
      mainStatKey: z.enum(allDiscMainStatKeys),
      requiredSubstats: z.array(z.enum(allDiscSubStatKeys)),
      twoPieceEffect: z
        .custom<PandoStatKey>(
          (value) => typeof value === 'string' && twoPieceEffectKeys.has(value)
        )
        .optional(),
    })
  )
)

export const discTriageSchema = z.object({
  /** ZZZManager HTTP port (`zzzmanager.json` -> `Port`). */
  port: zodClampedNumber(1, 65535, 8765),
  /** Best max-potential score at or above which a disc is worth locking. */
  keepThreshold: zodClampedNumber(0, 1, 0.8),
  /** Current (already rolled) score that also justifies a lock. */
  lockCurrentThreshold: zodClampedNumber(0, 1, 0.7),
  /** Best max-potential score below which a disc is marked as discarded. */
  discardThreshold: zodClampedNumber(0, 1, 0.5),
  /** Locked discs below this max-potential score are unlocked when enabled. */
  unlockThreshold: zodClampedNumber(0, 1, 0.5),
  /** Discs below this level are never marked as discarded. */
  discardMinLevel: zodClampedNumber(0, 15, 0),
  /** Discs below this level are never locked. */
  lockMinLevel: zodClampedNumber(0, 15, 0),
  /** Minimum number of characters that must meet the lock thresholds. */
  minCharactersForLock: zodClampedNumber(1, 6, 1),
  /** Limit locks by per-group demand (characters who can use the disc). */
  quotaEnabled: zodBoolean(true),
  /** Extra copies kept per demand group on top of demand. */
  quotaMargin: zodClampedNumber(0, 20, 5),
  /** Maximum filler-tier copies kept per demand group. */
  fillerKeep: zodClampedNumber(0, 10, 2),
  /** Keep at least this many pieces per set and slot (0 disables). */
  setSlotKeep: zodClampedNumber(0, 10, 3),
  /** Protect pieces at or above this level from discard/unlock (0 disables). */
  levelProtection: zodClampedNumber(0, 15, 0),
  /** Keep pieces whose upgrade rolls concentrate in one stat. */
  concentrationKeep: zodBoolean(),
  /** User-created rare patterns that lock without build demand. */
  customFlexPatterns: customFlexPatternsSchema,
  /** Keys of rare patterns the user disabled. */
  disabledFlexPatterns: z.array(z.string()).catch([]),
  /** Use best-case or average-roll potential for threshold decisions. */
  potentialMode: z.enum(['best', 'expected']).catch('best'),
  protectEquipped: zodBoolean(true),
  protectLocked: zodBoolean(true),
  sendUnlock: zodBoolean(),
  excludedCharacters: zodFilteredArray(allCharacterKeys, []),
  /** When on, only `selectedCharacters` (minus exclusions) are scored. */
  scoreOnlySelectedCharacters: zodBoolean(),
  /** When on, characters not added on the Characters page are skipped. */
  excludeUnownedCharacters: zodBoolean(),
  selectedCharacters: zodFilteredArray(allCharacterKeys, []),
  overrides: overridesSchema.catch({}),
  /**
   * Per-character saved build targets. Characters without an entry use default
   * character scoring. `{ action: 'reset' }` keeps this map.
   */
  buildTargets: buildTargetsSchema,
  /** Persisted Min-Max material balances (Drive Disc EXP, Dennies, Hi-Fi). */
  minMaxBalances: z
    .object({
      discExp: z.number().finite().min(0).catch(0),
      credits: z.number().finite().min(0).catch(0),
      hiFiMasterCopies: z.number().finite().min(0).catch(0),
    })
    .catch({
      discExp: 0,
      credits: 0,
      hiFiMasterCopies: 0,
    }),
  /** Min-Max: allow using/equipping discs worn by other characters. */
  minMaxAllowOtherCharacters: zodBoolean(),
  /**
   * Min-Max: when allowing other characters' discs, exclude discs worn by
   * higher-priority characters (same rule as the Optimize page).
   */
  minMaxUseCharacterPriority: zodBoolean(),
  /** Min-Max: jump discs below +12 directly to +12 in one action. */
  minMaxFastUpgradeTo12: zodBoolean(),
  /** Min-Max: allow creating new discs via Advanced Tuning. */
  minMaxTuningEnabled: zodBoolean(true),
  /**
   * Min-Max: when tuning, target one substantially weaker slot at the higher
   * partition cost instead of always creating a random disc.
   */
  minMaxWeakSlotTargeting: zodBoolean(true),
})
export type IDiscTriage = z.infer<typeof discTriageSchema>

export class DiscTriageEntry extends DataEntry<
  // Not `disc_triage`: the storage key would start with `zzz_disc_`, which is
  // the legacy per-disc key prefix that slot migration reads as discs.
  'triage',
  'triage',
  IDiscTriage,
  IDiscTriage
> {
  constructor(database: ZzzDatabase) {
    super(database, 'triage', () => discTriageSchema.parse({}), 'triage')
  }
  override validate(obj: unknown): IDiscTriage | undefined {
    const result = discTriageSchema.safeParse(obj)
    return result.success ? result.data : undefined
  }
  override set(
    value:
      | Partial<IDiscTriage>
      | ((v: IDiscTriage) => Partial<IDiscTriage> | void)
      | { action: 'reset' }
  ): boolean {
    if ('action' in value) {
      if (value.action === 'reset') {
        // Keep the connection setting, build selection and the user's pins:
        // "reset" is about the thresholds, not about forgetting the device,
        // the scoring context or the decisions.
        const current = this.get()
        return super.set({
          ...discTriageSchema.parse({}),
          port: current.port,
          overrides: current.overrides,
          buildTargets: current.buildTargets,
          minMaxBalances: current.minMaxBalances,
          minMaxAllowOtherCharacters: current.minMaxAllowOtherCharacters,
          minMaxUseCharacterPriority: current.minMaxUseCharacterPriority,
          minMaxFastUpgradeTo12: current.minMaxFastUpgradeTo12,
          minMaxTuningEnabled: current.minMaxTuningEnabled,
          minMaxWeakSlotTargeting: current.minMaxWeakSlotTargeting,
        })
      }
      return false
    }
    return super.set(value)
  }
}
