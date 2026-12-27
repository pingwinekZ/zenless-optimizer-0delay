import type {
  CharacterKey,
  DiscMainStatKey,
  DiscSetKey,
  DiscSlotKey,
  DiscSubStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allCharacterKeys,
  allDiscSlotKeys,
} from '@zenless-optimizer/zzz/consts'
import type {
  ICachedDisc,
  IDiscTriage,
  ZzzDatabase,
} from '@zenless-optimizer/zzz/db'
import type { IDisc } from '@zenless-optimizer/zzz/zood'
import type {
  BuildFilterViolation,
  BuildScoringFilters,
} from '../../scoring/buildScoring'
import { checkBuildDiscFilter } from '../../scoring/buildScoring'
import type { TriageScoreObserver } from '../../scoring/characterInsights'
import { createTriageScorer } from '../../scoring/characterInsights'
import type { QualityTier } from '../../scoring/discQuality'
import {
  computeDiscQuality,
  desiredSignature,
  desiredSubstatsFromWeights,
  getMainStatsForSlot,
  qualityTierRank,
  qualityTiers,
} from '../../scoring/discQuality'
import type { FlexPattern } from '../../scoring/flexPatterns'
import {
  matchFlexPattern,
  resolveFlexPatterns,
} from '../../scoring/flexPatterns'
import {
  getMergedEffectiveStats,
  getMergedMainStats,
  getMergedSubstatWeights,
} from '../../scoring/statWeightUtils'

/** Saved-build scoring context for one character. */
export type TriageBuildContext = {
  characterKey: CharacterKey
  filters: BuildScoringFilters | null
  /** Substats this build wants, used for quality tiers and demand groups. */
  desiredSubstats?: readonly DiscSubStatKey[] | undefined
  /** Main stats accepted per slot; defaults to every slot option. */
  mainStats?: Partial<Record<DiscSlotKey, DiscMainStatKey[]>> | undefined
  score: (disc: IDisc) => {
    currentScore: number
    maxPotential: number
    /** Defaults to `maxPotential` for contexts that only plan best-case rolls. */
    expectedPotential?: number
  }
}

/**
 * Optional saved-build scoring contexts. Each context is one character's saved
 * build; a character may have several contexts. A character with any context
 * is scored against its builds and disc filters; characters without one keep
 * default scoring (unless excluded).
 */
export type TriageBuildContexts = readonly TriageBuildContext[]

export type TriageBucket = 'lock' | 'unlock' | 'discard' | 'keep' | 'protected'

export const triageBuckets: readonly TriageBucket[] = [
  'lock',
  'unlock',
  'discard',
  'keep',
  'protected',
] as const

export type TriageReason =
  | 'manualLock'
  | 'manualKeep'
  | 'manualDiscard'
  | 'equipped'
  | 'equippedProtected'
  | 'noCharacters'
  | 'maxPotential'
  | 'currentScore'
  | 'alreadyLocked'
  | 'unlockSuggested'
  | 'alreadyUnlocked'
  | 'belowDiscardThreshold'
  | 'alreadyDiscarded'
  | 'lockedProtected'
  | 'keepAboveThreshold'
  | 'lockLevelFiltered'
  | 'notEnoughCharacters'
  | 'oversupply'
  | 'rarePattern'
  | 'levelProtected'
  | 'concentrationKeep'
  | 'setSlotFloor'
  | BuildFilterViolation

export type TriageCharacterScore = {
  characterKey: CharacterKey
  currentScore: number
  maxPotential: number
  expectedPotential: number
  /** Quality tier of this disc for this character's wanted substats. */
  tier: QualityTier
}

export type TriageSupplyByTier = Record<QualityTier, number>

/** Supply/demand context for the group a disc competes in. */
export type TriageDemandGroup = {
  key: string
  setKey: DiscSetKey
  slotKey: DiscSlotKey
  mainStatKey: DiscMainStatKey
  /** Sorted substat signature that defines the group. */
  desiredKey: string
  /** Characters who can use a disc in this group (fractional, rounded up). */
  demand: number
  /** Keep target: demand + margin (or demand + margin when quota is off). */
  capacity: number
  /** 1-based quality rank inside the group. */
  rank: number
  total: number
  supplyByTier: TriageSupplyByTier
  /** Substats that define this group's signature. */
  wantedSubstats: DiscSubStatKey[]
  /** Characters who can use a disc in this group. */
  characters: CharacterKey[]
}

export type TriageDecision = {
  id: string
  disc: IDisc
  bucket: TriageBucket
  reason: TriageReason
  override: IDiscTriage['overrides'][string] | null
  bestCharacterKey: CharacterKey | null
  /**
   * Characters that are good for this disc: they meet the lock thresholds
   * (`potential >= keepThreshold` or `currentScore >= lockCurrentThreshold`),
   * ordered by the effective potential. Empty when no character meets them;
   * `bestCharacterKey` still holds the best fallback for display.
   */
  characterKeys: CharacterKey[]
  /**
   * Every scored character's metrics, sorted by the effective potential.
   * Used for tooltips and the expandable row breakdown.
   */
  scores: TriageCharacterScore[]
  /**
   * Highest max-potential score across characters (best-case rolls).
   */
  bestMaxPotential: number
  /** Highest expected-potential score across characters. */
  bestExpectedPotential: number
  /**
   * Highest potential according to `settings.potentialMode`: best-case
   * (`bestMaxPotential`) or average-roll (`bestExpectedPotential`).
   */
  bestPotential: number
  /** Highest current (already rolled) score across characters. */
  bestCurrentScore: number
  /** Drop-rarity quality tier of the substat pattern. */
  qualityTier: QualityTier
  /** Drop probability (0..1) of a disc at least as good, or null if unscored. */
  qualityRarity: number | null
  /** Supply/demand group context, or null when no character matches. */
  demandGroup: TriageDemandGroup | null
  /** Key of the rare pattern that matched this disc, or null. */
  flexPatternKey: string | null
}

type CharacterProfile = {
  characterKey: CharacterKey
  desiredVariants: { signature: string; desired: DiscSubStatKey[] }[]
  mainStatsBySlot: Record<DiscSlotKey, DiscMainStatKey[]>
  /** null means every set is accepted. */
  allowedSets: ReadonlySet<DiscSetKey> | null
}

function emptyMainStatsBySlot(): Record<DiscSlotKey, DiscMainStatKey[]> {
  return {
    '1': [],
    '2': [],
    '3': [],
    '4': [],
    '5': [],
    '6': [],
  }
}

function rollUpgrades(disc: IDisc): number {
  let total = 0
  for (const sub of disc.substats) total += sub.upgrades
  return total
}

function compareGroupDecisions(a: TriageDecision, b: TriageDecision): number {
  return (
    qualityTierRank[a.qualityTier] - qualityTierRank[b.qualityTier] ||
    b.bestPotential - a.bestPotential ||
    b.bestCurrentScore - a.bestCurrentScore ||
    // Stability: when quality ties, keep pieces that are already locked.
    (b.disc.lock ? 1 : 0) - (a.disc.lock ? 1 : 0) ||
    rollUpgrades(b.disc) - rollUpgrades(a.disc) ||
    b.disc.level - a.disc.level ||
    a.id.localeCompare(b.id)
  )
}

/**
 * True when at least half of the upgrade rolls (rolls after the initial one
 * per substat) landed in a single stat category, with at least 3 upgrades.
 */
export function isConcentratedDisc(disc: IDisc): boolean {
  const stats = disc.substats.filter((sub) => sub.upgrades > 0)
  let total = 0
  for (const sub of stats) total += sub.upgrades
  const upgradeRolls = total - stats.length
  if (upgradeRolls < 3) return false
  const categories: readonly (readonly string[])[] = [
    ['crit_', 'crit_dmg_'],
    ['atk', 'atk_'],
    ['hp', 'hp_'],
    ['def', 'def_'],
    ['anomProf'],
    ['pen'],
  ]
  for (const category of categories) {
    let rolls = 0
    for (const sub of stats) {
      if (category.includes(sub.key as string)) rolls += sub.upgrades - 1
    }
    if (rolls / upgradeRolls >= 0.5) return true
  }
  return false
}

function emptySupplyByTier(): TriageSupplyByTier {
  return { prime: 0, solid: 0, filler: 0, fodder: 0 }
}

/**
 * Decide what to do with every disc.
 *
 * Only S-rank discs are considered: the game already bulk-dismantles A and B
 * ranks, so sending instructions for them would only add noise (and inventory
 * walks) to the manager's job.
 */
export function computeTriage(
  discs: readonly ICachedDisc[],
  settings: IDiscTriage,
  database?: ZzzDatabase,
  buildScoring?: TriageBuildContexts | null
): TriageDecision[] {
  const excluded = new Set<CharacterKey>(settings.excludedCharacters)
  // "Unowned" characters are those not added to this database's roster on the
  // Characters page. When enabled they are treated exactly like exclusions, so
  // selected-only mode and saved build targets cannot re-enable them either.
  if (settings.excludeUnownedCharacters && database) {
    const owned = new Set<CharacterKey>(database.chars.keys)
    for (const key of allCharacterKeys) if (!owned.has(key)) excluded.add(key)
  }
  // Exclusions are absolute: a saved build target never re-enables an excluded
  // character. In "selected characters only" mode, characters outside the
  // selection are skipped just like exclusions.
  const selected = settings.scoreOnlySelectedCharacters
    ? new Set(settings.selectedCharacters.filter((key) => !excluded.has(key)))
    : null
  const isEligibleCharacter = (key: CharacterKey) =>
    !excluded.has(key) && (!selected || selected.has(key))
  // Build-target characters that are eligible are scored by their builds
  // instead of the default character weights.
  const buildContexts = buildScoring
    ? buildScoring.filter((context) =>
        isEligibleCharacter(context.characterKey)
      )
    : []
  const defaultExcluded = new Set(excluded)
  if (selected) {
    for (const key of allCharacterKeys)
      if (!selected.has(key)) defaultExcluded.add(key)
  }
  for (const context of buildContexts) defaultExcluded.add(context.characterKey)
  const hasDefaultCharacters = allCharacterKeys.some(
    (key) => !defaultExcluded.has(key)
  )
  const scoreForTriage = hasDefaultCharacters
    ? createTriageScorer(database, [...defaultExcluded])
    : null
  const hasAnyCharacter = hasDefaultCharacters || buildContexts.length > 0

  // Demand profiles: one per eligible character, built from default weights or
  // from that character's assigned saved builds.
  const profilesByCharacter = new Map<CharacterKey, CharacterProfile>()
  const addProfile = (
    characterKey: CharacterKey,
    desired: readonly DiscSubStatKey[],
    mainStats: Partial<Record<DiscSlotKey, DiscMainStatKey[]>> | undefined,
    allowedSets: ReadonlySet<DiscSetKey> | null
  ) => {
    const sortedDesired = [...desired].sort()
    const signature = desiredSignature(sortedDesired)
    let profile = profilesByCharacter.get(characterKey)
    if (!profile) {
      profile = {
        characterKey,
        desiredVariants: [],
        mainStatsBySlot: emptyMainStatsBySlot(),
        allowedSets: allowedSets === null ? null : new Set(allowedSets),
      }
      profilesByCharacter.set(characterKey, profile)
    } else if (profile.allowedSets !== null) {
      if (allowedSets === null) profile.allowedSets = null
      else {
        const merged = new Set(profile.allowedSets)
        for (const set of allowedSets) merged.add(set)
        profile.allowedSets = merged
      }
    }
    if (
      !profile.desiredVariants.some(
        (variant) => variant.signature === signature
      )
    ) {
      profile.desiredVariants.push({ signature, desired: sortedDesired })
    }
    for (const slot of allDiscSlotKeys) {
      const accepted = getMainStatsForSlot(slot, mainStats)
      for (const key of accepted) {
        if (!profile.mainStatsBySlot[slot].includes(key))
          profile.mainStatsBySlot[slot].push(key)
      }
    }
  }

  if (hasDefaultCharacters) {
    for (const key of allCharacterKeys) {
      if (defaultExcluded.has(key)) continue
      const desired = desiredSubstatsFromWeights(
        getMergedEffectiveStats(key, database),
        getMergedSubstatWeights(key, database)
      )
      addProfile(key, desired, getMergedMainStats(key, database), null)
    }
  }
  for (const context of buildContexts) {
    const allowedSets =
      context.filters && context.filters.allowedSets.length > 0
        ? new Set<DiscSetKey>(context.filters.allowedSets)
        : null
    addProfile(
      context.characterKey,
      context.desiredSubstats ?? [],
      context.mainStats,
      allowedSets
    )
  }

  const profiles = [...profilesByCharacter.values()]

  type QualityMatch = {
    rarity: number
    tier: QualityTier
    signature: string
  }

  const resolveQuality = (
    disc: ICachedDisc,
    scoredCharacters?: readonly { characterKey: CharacterKey }[]
  ) => {
    const scored = scoredCharacters
      ? new Set(scoredCharacters.map((entry) => entry.characterKey))
      : null
    let best: QualityMatch | null = null
    const byCharacter = new Map<CharacterKey, QualityMatch>()
    for (const profile of profiles) {
      // Only characters who actually have a score get a per-character tier.
      if (scored && !scored.has(profile.characterKey)) continue
      if (
        profile.allowedSets &&
        !profile.allowedSets.has(disc.setKey as DiscSetKey)
      )
        continue
      if (
        !profile.mainStatsBySlot[disc.slotKey].includes(
          disc.mainStatKey as DiscMainStatKey
        )
      )
        continue
      let characterBest: QualityMatch | null = null
      for (const variant of profile.desiredVariants) {
        const quality = computeDiscQuality(disc, variant.desired)
        const match = { ...quality, signature: variant.signature }
        if (
          !characterBest ||
          match.rarity < characterBest.rarity ||
          (match.rarity === characterBest.rarity &&
            match.signature < characterBest.signature)
        )
          characterBest = match
      }
      if (!characterBest) continue
      byCharacter.set(profile.characterKey, characterBest)
      if (
        !best ||
        characterBest.rarity < best.rarity ||
        (characterBest.rarity === best.rarity &&
          characterBest.signature < best.signature)
      )
        best = characterBest
    }
    return { best, byCharacter }
  }

  const demandForGroup = (
    setKey: DiscSetKey,
    slotKey: DiscSlotKey,
    mainStatKey: DiscMainStatKey,
    signature: string
  ): { demand: number; characters: CharacterKey[] } => {
    let total = 0
    const characters: CharacterKey[] = []
    for (const profile of profiles) {
      if (
        !profile.desiredVariants.some(
          (variant) => variant.signature === signature
        )
      )
        continue
      const accepted = profile.mainStatsBySlot[slotKey]
      if (!accepted.includes(mainStatKey)) continue
      if (profile.allowedSets && !profile.allowedSets.has(setKey)) continue
      total += 1 / accepted.length
      characters.push(profile.characterKey)
    }
    characters.sort((a, b) => a.localeCompare(b))
    if (total <= 0) return { demand: 0, characters }
    return { demand: Math.ceil(total - 1e-9), characters }
  }

  const decisions: TriageDecision[] = []
  const groupInfoById = new Map<
    string,
    {
      key: string
      setKey: DiscSetKey
      slotKey: DiscSlotKey
      mainStatKey: DiscMainStatKey
      signature: string
    }
  >()
  const lockCandidateIds = new Set<string>()

  for (const disc of discs) {
    if (disc.rarity !== 'S') continue

    const characterScores = new Map<
      CharacterKey,
      Omit<TriageCharacterScore, 'tier'>
    >()
    const recordScore: TriageScoreObserver = (
      characterKey,
      currentScore,
      maxPotential,
      expectedPotential
    ) => {
      const existing = characterScores.get(characterKey)
      if (!existing) {
        characterScores.set(characterKey, {
          characterKey,
          currentScore,
          maxPotential,
          expectedPotential,
        })
        return
      }
      if (currentScore > existing.currentScore)
        existing.currentScore = currentScore
      if (maxPotential > existing.maxPotential)
        existing.maxPotential = maxPotential
      if (expectedPotential > existing.expectedPotential)
        existing.expectedPotential = expectedPotential
    }

    scoreForTriage?.(disc, recordScore)

    let filterViolation: BuildFilterViolation | null = null
    let filteredCharacterKey: CharacterKey | null = null
    for (const context of buildContexts) {
      if (context.filters) {
        const violation = checkBuildDiscFilter(
          disc,
          context.filters,
          context.characterKey
        )
        if (violation) {
          if (!filterViolation) {
            filterViolation = violation
            filteredCharacterKey = context.characterKey
          }
          continue
        }
      }
      const scores = context.score(disc)
      recordScore(
        context.characterKey,
        scores.currentScore,
        scores.maxPotential,
        scores.expectedPotential ?? scores.maxPotential
      )
    }

    const hasScoredCandidate = characterScores.size > 0
    let bestScoredCharacterKey: CharacterKey | null = null
    let bestMaxPotential = 0
    let bestExpectedPotential = 0
    let bestCurrentScore = 0
    for (const scores of characterScores.values()) {
      if (bestScoredCharacterKey === null) {
        bestScoredCharacterKey = scores.characterKey
        bestMaxPotential = scores.maxPotential
        bestExpectedPotential = scores.expectedPotential
        bestCurrentScore = scores.currentScore
        continue
      }
      if (scores.currentScore > bestCurrentScore)
        bestCurrentScore = scores.currentScore
      if (scores.expectedPotential > bestExpectedPotential)
        bestExpectedPotential = scores.expectedPotential
      if (scores.maxPotential > bestMaxPotential) {
        bestScoredCharacterKey = scores.characterKey
        bestMaxPotential = scores.maxPotential
      }
    }

    const bestCharacterKey = bestScoredCharacterKey ?? filteredCharacterKey
    const potentialOf = (entry: Omit<TriageCharacterScore, 'tier'>) =>
      settings.potentialMode === 'expected'
        ? entry.expectedPotential
        : entry.maxPotential
    const scores = [...characterScores.values()].sort(
      (a, b) =>
        potentialOf(b) - potentialOf(a) ||
        b.maxPotential - a.maxPotential ||
        b.currentScore - a.currentScore
    )
    let bestPotential = 0
    for (const entry of scores)
      if (potentialOf(entry) > bestPotential) bestPotential = potentialOf(entry)

    const characterKeys: CharacterKey[] = []
    for (const entry of scores) {
      if (
        potentialOf(entry) >= settings.keepThreshold ||
        entry.currentScore >= settings.lockCurrentThreshold
      )
        characterKeys.push(entry.characterKey)
    }

    const qualityInfo = resolveQuality(disc, scores)
    const quality = qualityInfo.best
    const groupInfo = quality
      ? {
          key: `${disc.setKey}|${disc.slotKey}|${disc.mainStatKey}|${quality.signature}`,
          setKey: disc.setKey as DiscSetKey,
          slotKey: disc.slotKey,
          mainStatKey: disc.mainStatKey as DiscMainStatKey,
          signature: quality.signature,
        }
      : null
    const scoresWithTier: TriageCharacterScore[] = scores.map((score) => ({
      ...score,
      tier: qualityInfo.byCharacter.get(score.characterKey)?.tier ?? 'fodder',
    }))

    const decision: TriageDecision = {
      id: disc.id,
      disc,
      bucket: 'keep',
      reason: 'keepAboveThreshold',
      override: settings.overrides[disc.id] ?? null,
      bestCharacterKey,
      characterKeys,
      scores: scoresWithTier,
      bestMaxPotential: hasScoredCandidate ? bestMaxPotential : 0,
      bestExpectedPotential: hasScoredCandidate ? bestExpectedPotential : 0,
      bestPotential: hasScoredCandidate ? bestPotential : 0,
      bestCurrentScore: hasScoredCandidate ? bestCurrentScore : 0,
      qualityTier: quality?.tier ?? 'fodder',
      qualityRarity: quality ? quality.rarity : null,
      demandGroup: null,
      flexPatternKey: null,
    }
    if (groupInfo) groupInfoById.set(disc.id, groupInfo)

    const override = decision.override
    if (override) {
      decision.bucket =
        override === 'keep' ? 'keep' : override === 'lock' ? 'lock' : 'discard'
      decision.reason =
        override === 'keep'
          ? 'manualKeep'
          : override === 'lock'
            ? 'manualLock'
            : 'manualDiscard'
      decisions.push(decision)
      continue
    }

    if (!hasAnyCharacter) {
      decision.bucket = 'protected'
      decision.reason = 'noCharacters'
      decisions.push(decision)
      continue
    }

    if (disc.location && settings.protectEquipped) {
      decision.bucket = 'protected'
      decision.reason = 'equipped'
      decisions.push(decision)
      continue
    }

    // Already marked as discarded: nothing left to send.
    if (disc.trash) {
      decision.bucket = 'keep'
      decision.reason = 'alreadyDiscarded'
      decisions.push(decision)
      continue
    }

    // Build filters describe the disc pool each build was optimized from.
    // Discs outside a build's pool simply cannot be scored against that build;
    // they are protected only when no character (default or build) can use them.
    if (!hasScoredCandidate) {
      decision.bucket = 'protected'
      decision.reason = filterViolation ?? 'noCharacters'
      decisions.push(decision)
      continue
    }

    const meetsLockScore =
      decision.bestPotential >= settings.keepThreshold ||
      decision.bestCurrentScore >= settings.lockCurrentThreshold
    const meetsLockLevel = disc.level >= settings.lockMinLevel
    const meetsLockCount = characterKeys.length >= settings.minCharactersForLock
    const shouldLock = meetsLockScore && meetsLockLevel && meetsLockCount
    const belowUnlock =
      settings.sendUnlock && decision.bestPotential < settings.unlockThreshold
    const wouldDiscard =
      !shouldLock &&
      disc.level >= settings.discardMinLevel &&
      decision.bestPotential < settings.discardThreshold
    // Equipped discs are never marked as discarded. The `protectEquipped`
    // switch only controls whether they are skipped before scoring at all.
    const shouldDiscard = wouldDiscard && !disc.location

    if (shouldLock) {
      lockCandidateIds.add(disc.id)
      decision.bucket = disc.lock ? 'keep' : 'lock'
      decision.reason = disc.lock
        ? 'alreadyLocked'
        : decision.bestPotential >= settings.keepThreshold
          ? 'maxPotential'
          : 'currentScore'
    } else if (disc.lock && belowUnlock) {
      // Unlock precedence: a locked low score is unlocked even when it also
      // falls below the discard threshold (where `protectLocked` would
      // otherwise keep it).
      decision.bucket = 'unlock'
      decision.reason = 'unlockSuggested'
    } else if (shouldDiscard) {
      if (disc.lock && settings.protectLocked) {
        decision.bucket = 'keep'
        decision.reason = 'lockedProtected'
      } else {
        // A locked disc is unlocked by the same job before it is marked.
        decision.bucket = 'discard'
        decision.reason = 'belowDiscardThreshold'
      }
    } else if (belowUnlock) {
      decision.bucket = 'keep'
      decision.reason = 'alreadyUnlocked'
    } else if (wouldDiscard && disc.location) {
      decision.bucket = 'keep'
      decision.reason = 'equippedProtected'
    } else if (meetsLockScore && !meetsLockLevel) {
      decision.bucket = 'keep'
      decision.reason = 'lockLevelFiltered'
    } else if (meetsLockScore && !meetsLockCount) {
      decision.bucket = 'keep'
      decision.reason = 'notEnoughCharacters'
    }

    decisions.push(decision)
  }

  // Supply/demand quotas: within each group only the best pieces up to
  // `demand + quotaMargin` are locked. Prime pieces always lock. Filler-tier
  // pieces are also capped by `fillerKeep`.
  const groupDecisions = new Map<
    string,
    {
      info: NonNullable<ReturnType<typeof groupInfoById.get>>
      items: TriageDecision[]
    }
  >()
  for (const decision of decisions) {
    const info = groupInfoById.get(decision.id)
    if (!info) continue
    let group = groupDecisions.get(info.key)
    if (!group) {
      group = { info, items: [] }
      groupDecisions.set(info.key, group)
    }
    group.items.push(decision)
  }

  for (const { info, items } of groupDecisions.values()) {
    const { demand, characters } = demandForGroup(
      info.setKey,
      info.slotKey,
      info.mainStatKey,
      info.signature
    )
    const capacity = settings.quotaEnabled
      ? demand + settings.quotaMargin
      : Number.POSITIVE_INFINITY
    const supplyByTier = emptySupplyByTier()
    for (const decision of items) supplyByTier[decision.qualityTier]++

    const ordered = [...items].sort(compareGroupDecisions)
    const wantedSubstats = (
      info.signature.length > 0 ? info.signature.split(',') : []
    ) as DiscSubStatKey[]
    const demandGroupBase = {
      key: info.key,
      setKey: info.setKey,
      slotKey: info.slotKey,
      mainStatKey: info.mainStatKey,
      desiredKey: info.signature,
      demand,
      capacity: settings.quotaEnabled
        ? capacity
        : demand + settings.quotaMargin,
      total: ordered.length,
      wantedSubstats,
      characters,
    }
    ordered.forEach((decision, index) => {
      decision.demandGroup = {
        ...demandGroupBase,
        rank: index + 1,
        supplyByTier: { ...supplyByTier },
      }
    })

    let used = 0
    let fillerUsed = 0
    for (const decision of ordered) {
      if (!lockCandidateIds.has(decision.id)) continue
      const tier = decision.qualityTier
      let allocated = false
      if (tier === 'prime') {
        allocated = true
      } else if (used < capacity) {
        allocated = tier !== 'filler' || fillerUsed < settings.fillerKeep
      }
      if (allocated) {
        used++
        if (tier === 'filler') fillerUsed++
      } else if (!decision.disc.lock) {
        decision.bucket = 'keep'
        decision.reason = 'oversupply'
      }
    }
  }

  // Rare-pattern locks: curated and custom patterns lock without build demand.
  // They run after quota allocation so they never take quota slots away from
  // build-based picks. Manual pins and protected rows keep their state.
  const flexPatterns: FlexPattern[] = resolveFlexPatterns(
    settings.customFlexPatterns,
    settings.disabledFlexPatterns
  )
  if (flexPatterns.length > 0) {
    for (const decision of decisions) {
      if (
        decision.override ||
        decision.bucket === 'protected' ||
        decision.reason === 'alreadyDiscarded'
      )
        continue
      const match = matchFlexPattern(decision.disc, flexPatterns)
      if (!match) continue
      decision.flexPatternKey = match.key
      if (decision.disc.lock) {
        if (decision.bucket !== 'lock') {
          decision.bucket = 'keep'
          decision.reason = 'alreadyLocked'
        }
      } else if (decision.bucket !== 'lock') {
        decision.bucket = 'lock'
        decision.reason = 'rarePattern'
      }
    }
  }

  // Level protection: high-level pieces at risk of discard/unlock are kept
  // untouched in the Protected tab.
  if (settings.levelProtection > 0) {
    for (const decision of decisions) {
      if (
        decision.override ||
        decision.bucket === 'protected' ||
        decision.bucket === 'lock' ||
        decision.reason === 'alreadyDiscarded'
      )
        continue
      if (
        (decision.bucket === 'discard' || decision.bucket === 'unlock') &&
        decision.disc.level >= settings.levelProtection
      ) {
        decision.bucket = 'protected'
        decision.reason = 'levelProtected'
      }
    }
  }

  // Concentration keep: pieces whose upgrade rolls landed mostly in one stat
  // category are kept even when their score is low.
  if (settings.concentrationKeep) {
    for (const decision of decisions) {
      if (
        decision.override ||
        decision.bucket === 'protected' ||
        decision.bucket === 'lock' ||
        decision.reason === 'alreadyDiscarded'
      )
        continue
      if (decision.bucket !== 'discard' && decision.bucket !== 'unlock')
        continue
      if (isConcentratedDisc(decision.disc)) {
        decision.bucket = 'protected'
        decision.reason = 'concentrationKeep'
      }
    }
  }

  // Set+slot floor: keep at least `setSlotKeep` pieces per set and slot. Pieces
  // already locked, kept locked, or protected count toward the floor.
  if (settings.setSlotKeep > 0) {
    const groups = new Map<string, TriageDecision[]>()
    for (const decision of decisions) {
      const key = `${decision.disc.setKey}|${decision.disc.slotKey}`
      const list = groups.get(key)
      if (list) list.push(decision)
      else groups.set(key, [decision])
    }
    for (const items of groups.values()) {
      let kept = 0
      for (const decision of items) {
        if (
          decision.bucket === 'lock' ||
          decision.bucket === 'protected' ||
          (decision.bucket === 'keep' && decision.disc.lock)
        )
          kept++
      }
      let needed = settings.setSlotKeep - kept
      if (needed <= 0) continue
      const candidates = items
        .filter(
          (decision) =>
            !decision.override &&
            decision.reason !== 'alreadyDiscarded' &&
            (decision.bucket === 'discard' || decision.bucket === 'unlock')
        )
        .sort(compareGroupDecisions)
      for (const decision of candidates) {
        if (needed <= 0) break
        decision.bucket = 'protected'
        decision.reason = 'setSlotFloor'
        needed--
      }
    }
  }

  return decisions
}

export function groupByBucket(decisions: readonly TriageDecision[]) {
  const groups: Record<TriageBucket, TriageDecision[]> = {
    lock: [],
    unlock: [],
    discard: [],
    keep: [],
    protected: [],
  }
  for (const decision of decisions) groups[decision.bucket].push(decision)
  return groups
}

export type TriageBucketCounts = Record<TriageBucket, number>

/** Number of discs in each triage bucket (convenience for UI summaries). */
export function countTriageBuckets(
  decisions: readonly TriageDecision[]
): TriageBucketCounts {
  const counts: TriageBucketCounts = {
    lock: 0,
    unlock: 0,
    discard: 0,
    keep: 0,
    protected: 0,
  }
  for (const decision of decisions) counts[decision.bucket]++
  return counts
}

export type TriageSlotStatistics = {
  demand: number
  gap: number
  supplyByTier: TriageSupplyByTier
}

export type TriageSetStatistics = {
  setKey: DiscSetKey
  demand: number
  /** Demand not covered by Prime or Solid supply. */
  gap: number
  supplyByTier: TriageSupplyByTier
  slots: Record<DiscSlotKey, TriageSlotStatistics>
}

export type TriageKeepReasons = Record<
  'prime' | 'solid' | 'filler' | 'other',
  number
>

export type TriageStatistics = {
  sets: TriageSetStatistics[]
  totalDemand: number
  totalGap: number
  totalSupply: number
  keepReasons: TriageKeepReasons
}

function emptySlotStatistics(): Record<DiscSlotKey, TriageSlotStatistics> {
  const slots = {} as Record<DiscSlotKey, TriageSlotStatistics>
  for (const slot of allDiscSlotKeys) {
    slots[slot] = { demand: 0, gap: 0, supplyByTier: emptySupplyByTier() }
  }
  return slots
}

/**
 * Aggregate supply/demand per set and slot. Supply counts every S-rank disc
 * assigned to a group; gap is demand not covered by Prime or Solid supply.
 */
export function computeTriageStatistics(
  decisions: readonly TriageDecision[]
): TriageStatistics {
  const groups = new Map<string, TriageDemandGroup>()
  for (const decision of decisions) {
    const group = decision.demandGroup
    if (!group) continue
    if (!groups.has(group.key)) groups.set(group.key, group)
  }

  const setMap = new Map<DiscSetKey, TriageSetStatistics>()
  let totalDemand = 0
  let totalGap = 0
  for (const group of groups.values()) {
    const gap = Math.max(
      0,
      group.demand - group.supplyByTier.prime - group.supplyByTier.solid
    )
    totalDemand += group.demand
    totalGap += gap
    let setStats = setMap.get(group.setKey)
    if (!setStats) {
      setStats = {
        setKey: group.setKey,
        demand: 0,
        gap: 0,
        supplyByTier: emptySupplyByTier(),
        slots: emptySlotStatistics(),
      }
      setMap.set(group.setKey, setStats)
    }
    setStats.demand += group.demand
    setStats.gap += gap
    const slotStats = setStats.slots[group.slotKey]
    slotStats.demand += group.demand
    slotStats.gap += gap
    for (const tier of qualityTiers) {
      setStats.supplyByTier[tier] += group.supplyByTier[tier]
      slotStats.supplyByTier[tier] += group.supplyByTier[tier]
    }
  }

  const keepReasons: TriageKeepReasons = {
    prime: 0,
    solid: 0,
    filler: 0,
    other: 0,
  }
  let totalSupply = 0
  for (const decision of decisions) {
    if (decision.demandGroup) totalSupply++
    if (decision.bucket !== 'lock' && decision.bucket !== 'keep') continue
    if (decision.qualityTier === 'prime') keepReasons.prime++
    else if (decision.qualityTier === 'solid') keepReasons.solid++
    else if (decision.qualityTier === 'filler') keepReasons.filler++
    else keepReasons.other++
  }

  return {
    sets: [...setMap.values()].sort(
      (a, b) => b.gap - a.gap || a.setKey.localeCompare(b.setKey)
    ),
    totalDemand,
    totalGap,
    totalSupply,
    keepReasons,
  }
}
