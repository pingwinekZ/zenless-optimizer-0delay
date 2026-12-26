import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allCharacterKeys } from '@zenless-optimizer/zzz/consts'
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

/** Saved-build scoring context for one character. */
export type TriageBuildContext = {
  characterKey: CharacterKey
  filters: BuildScoringFilters | null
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
  | BuildFilterViolation

export type TriageCharacterScore = {
  characterKey: CharacterKey
  currentScore: number
  maxPotential: number
  expectedPotential: number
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
  const decisions: TriageDecision[] = []

  for (const disc of discs) {
    if (disc.rarity !== 'S') continue

    const characterScores = new Map<CharacterKey, TriageCharacterScore>()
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
    const potentialOf = (entry: TriageCharacterScore) =>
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

    const decision: TriageDecision = {
      id: disc.id,
      disc,
      bucket: 'keep',
      reason: 'keepAboveThreshold',
      override: settings.overrides[disc.id] ?? null,
      bestCharacterKey,
      characterKeys,
      scores,
      bestMaxPotential: hasScoredCandidate ? bestMaxPotential : 0,
      bestExpectedPotential: hasScoredCandidate ? bestExpectedPotential : 0,
      bestPotential: hasScoredCandidate ? bestPotential : 0,
      bestCurrentScore: hasScoredCandidate ? bestCurrentScore : 0,
    }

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
