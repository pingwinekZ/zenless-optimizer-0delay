import type {
  CharacterKey,
  DiscRarityKey,
  DiscSubStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allCharacterKeys,
  allDiscRarityKeys,
} from '@zenless-optimizer/zzz/consts'
import type { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import {
  computeMaxPossibleWeighted,
  getDiscAbsoluteMax,
} from '@zenless-optimizer/zzz/util'
import type { IDisc } from '@zenless-optimizer/zzz/zood'
import {
  activeSubstats,
  getEffectiveMaxUpgrades,
  remainingUpgrades,
} from './potentialDiscs'
import {
  getMergedEffectiveStats,
  getMergedSubstatWeights,
} from './statWeightUtils'

export type CharacterInsight = {
  characterKey: CharacterKey
  currentScore: number
  maxPotential: number
  /** Max potential when every future roll is an average-weight roll. */
  expectedPotential: number
  effectiveStats: DiscSubStatKey[]
  missingStats: DiscSubStatKey[]
  hasStats: DiscSubStatKey[]
}

export type DiscScores = {
  currentScore: number
  maxPotential: number
  expectedPotential: number
}

export type DiscScoringConfig = {
  effectiveStats: DiscSubStatKey[]
  weights: Partial<Record<DiscSubStatKey, number>>
}

type PreparedScoring = DiscScoringConfig & {
  effectiveSet: ReadonlySet<DiscSubStatKey>
  /** `planPotentialRolls`'s candidate order, which only depends on the config. */
  orderedCandidates: DiscSubStatKey[]
  /** Average weight of a future roll, used by expected-potential scoring. */
  expectedWeight: number
  /** `computeMaxPossibleWeighted` for each rarity, which only depends on the config. */
  maxPossibleByRarity: Record<DiscRarityKey, number>
}

type PreparedCharacter = PreparedScoring & {
  characterKey: CharacterKey
}

type PreparedDisc = {
  rarity: DiscRarityKey
  active: ReturnType<typeof activeSubstats>
  remainingUpgrades: number
  maxUpgrades: number
}

/** Precompute the config-only parts of scoring (shared by characters and builds). */
export function prepareScoring(config: DiscScoringConfig): PreparedScoring {
  const { effectiveStats, weights } = config
  const candidates = [
    ...new Set([...effectiveStats, ...Object.keys(weights).filter(Boolean)]),
  ].filter(Boolean) as DiscSubStatKey[]
  const orderedCandidates = [...candidates].sort(
    (a, b) => (weights[b] ?? 1) - (weights[a] ?? 1)
  )
  const maxPossibleByRarity = {} as Record<DiscRarityKey, number>
  for (const rarity of allDiscRarityKeys) {
    const { maxRolls, maxSubstats } = getDiscAbsoluteMax(rarity)
    maxPossibleByRarity[rarity] = computeMaxPossibleWeighted(
      maxRolls,
      maxSubstats,
      effectiveStats,
      weights
    )
  }
  const expectedWeight =
    orderedCandidates.length > 0
      ? orderedCandidates.reduce((sum, key) => sum + (weights[key] ?? 1), 0) /
        orderedCandidates.length
      : 0
  return {
    effectiveStats,
    weights,
    effectiveSet: new Set(effectiveStats),
    orderedCandidates,
    expectedWeight,
    maxPossibleByRarity,
  }
}

function prepareCharacter(
  characterKey: CharacterKey,
  database?: ZzzDatabase
): PreparedCharacter {
  const effectiveStats = getMergedEffectiveStats(characterKey, database)
  const weights = getMergedSubstatWeights(characterKey, database)
  return {
    characterKey,
    ...prepareScoring({ effectiveStats, weights }),
  }
}

function prepareDisc(disc: IDisc): PreparedDisc {
  return {
    rarity: disc.rarity,
    active: activeSubstats(disc),
    remainingUpgrades: remainingUpgrades(disc),
    maxUpgrades: getEffectiveMaxUpgrades(disc),
  }
}

/**
 * Equivalent to `computeCurrentScore` + `computeMaxPotential` for a prepared
 * character and disc, without rebuilding the character's denominator or
 * candidate ordering on every (disc, character) pair. `computeTriage` runs this
 * ~100k times for a full inventory, so those repeated allocations dominate.
 */
function scorePreparedCharacter(
  disc: PreparedDisc,
  character: PreparedScoring
): DiscScores {
  const {
    effectiveStats,
    effectiveSet,
    weights,
    orderedCandidates,
    expectedWeight,
    maxPossibleByRarity,
  } = character
  if (effectiveStats.length === 0)
    return { currentScore: 0, maxPotential: 0, expectedPotential: 0 }

  const denominator = maxPossibleByRarity[disc.rarity]
  let totalRolls = 0
  let weightedCurrent = 0
  for (const sub of disc.active) {
    totalRolls += sub.upgrades
    if (effectiveSet.has(sub.key))
      weightedCurrent += sub.upgrades * (weights[sub.key] ?? 1)
  }
  const currentScore = totalRolls > 0 ? weightedCurrent / denominator : 0
  // At max level there are no rolls left to plan, so potential equals current.
  if (disc.remainingUpgrades === 0)
    return {
      currentScore,
      maxPotential: currentScore,
      expectedPotential: currentScore,
    }

  const nextKeys: DiscSubStatKey[] = []
  const nextUpgrades: number[] = []
  for (const sub of disc.active) {
    nextKeys.push(sub.key)
    nextUpgrades.push(sub.upgrades)
  }

  const existing = new Set<DiscSubStatKey>()
  const caps: Partial<Record<DiscSubStatKey, number>> = {}
  for (const sub of disc.active) {
    existing.add(sub.key)
    caps[sub.key] = disc.maxUpgrades - sub.upgrades
  }
  let newSlots = Math.max(0, 4 - disc.active.length)
  const budget = disc.remainingUpgrades
  const maxUpgrades = disc.maxUpgrades

  for (let i = 0; i < budget; i++) {
    let chosen: DiscSubStatKey | null = null
    for (const key of orderedCandidates) {
      if (existing.has(key)) {
        if ((caps[key] ?? 0) <= 0) continue
        caps[key] = (caps[key] ?? 0) - 1
      } else {
        if (newSlots <= 0) continue
        newSlots -= 1
        existing.add(key)
      }
      chosen = key
      break
    }
    if (chosen === null) break

    let target = -1
    for (let j = 0; j < nextKeys.length; j++) {
      if (nextKeys[j] === chosen) {
        target = j
        break
      }
    }
    if (target >= 0) {
      nextUpgrades[target] = (nextUpgrades[target] ?? 0) + 1
    } else if (nextKeys.length < 4) {
      nextKeys.push(chosen)
      nextUpgrades.push(1)
    } else {
      let weakest = 0
      for (let j = 1; j < nextUpgrades.length; j++) {
        if ((nextUpgrades[j] ?? 0) < (nextUpgrades[weakest] ?? 0)) weakest = j
      }
      if ((nextUpgrades[weakest] ?? 0) < maxUpgrades) {
        nextKeys[weakest] = chosen
        nextUpgrades[weakest] = (nextUpgrades[weakest] ?? 0) + 1
      }
    }
  }

  let totalNext = 0
  let weightedNext = 0
  for (let j = 0; j < nextKeys.length; j++) {
    const upgrades = nextUpgrades[j] ?? 0
    const key = nextKeys[j]
    if (key === undefined) continue
    totalNext += upgrades
    if (effectiveSet.has(key)) weightedNext += upgrades * (weights[key] ?? 1)
  }
  const maxPotential =
    totalNext === 0 ? 0 : denominator > 0 ? weightedNext / denominator : 0
  const expectedPotential =
    denominator > 0
      ? Math.min(
          maxPotential,
          (weightedCurrent + disc.remainingUpgrades * expectedWeight) /
            denominator
        )
      : 0
  return { currentScore, maxPotential, expectedPotential }
}

/**
 * Scorer for an arbitrary effective-stat/weight config (used by saved-build
 * scoring, which derives both from the build's optimization target).
 */
export function createScoringScorer(config: DiscScoringConfig) {
  const prepared = prepareScoring(config)
  return function scoreDisc(disc: IDisc): DiscScores {
    return scorePreparedCharacter(prepareDisc(disc), prepared)
  }
}

/**
 * Builds a per-character scorer.
 *
 * The merged stat weights are resolved once per character instead of once per
 * (disc, character) pair, which matters when triaging a whole inventory.
 */
export function createCharacterScorer(database?: ZzzDatabase) {
  const scoring = allCharacterKeys.map((characterKey) => ({
    characterKey,
    prepared: prepareCharacter(characterKey, database),
  }))

  return function scoreForCharacters(
    disc: IDisc,
    exclude: readonly CharacterKey[] = []
  ): CharacterInsight[] {
    const excluded = new Set(exclude)
    const preparedDisc = prepareDisc(disc)
    const activeSubstatKeys = new Set(
      preparedDisc.active.map((sub) => sub.key as string)
    )
    return scoring
      .filter((entry) => !excluded.has(entry.characterKey))
      .map(({ characterKey, prepared }) => ({
        characterKey,
        ...scorePreparedCharacter(preparedDisc, prepared),
        effectiveStats: prepared.effectiveStats,
        hasStats: prepared.effectiveStats.filter((stat) =>
          activeSubstatKeys.has(stat as string)
        ),
        missingStats: prepared.effectiveStats.filter(
          (stat) => !activeSubstatKeys.has(stat as string)
        ),
      }))
  }
}

export type TriageScoreSummary = {
  bestCharacterKey: CharacterKey
  bestMaxPotential: number
  bestCurrentScore: number
}

/** Receives each eligible character's score for one disc. */
export type TriageScoreObserver = (
  characterKey: CharacterKey,
  currentScore: number,
  maxPotential: number,
  expectedPotential: number
) => void

/**
 * Aggregate scorer for triage: returns the best-character summary and can
 * report every eligible character's scores without allocating per-character
 * insight objects. Returns null when every character is excluded.
 */
export function createTriageScorer(
  database?: ZzzDatabase,
  excludedCharacters: readonly CharacterKey[] = []
) {
  const excluded = new Set(excludedCharacters)
  const scoring = allCharacterKeys
    .filter((characterKey) => !excluded.has(characterKey))
    .map((characterKey) => ({
      characterKey,
      prepared: prepareCharacter(characterKey, database),
    }))

  return function scoreForTriage(
    disc: IDisc,
    onCharacterScore?: TriageScoreObserver
  ): TriageScoreSummary | null {
    const first = scoring[0]
    if (!first) return null
    const preparedDisc = prepareDisc(disc)
    let bestCharacterKey = first.characterKey
    let bestMaxPotential = 0
    let bestCurrentScore = 0
    for (const { characterKey, prepared } of scoring) {
      const { currentScore, maxPotential, expectedPotential } =
        scorePreparedCharacter(preparedDisc, prepared)
      onCharacterScore?.(
        characterKey,
        currentScore,
        maxPotential,
        expectedPotential
      )
      if (currentScore > bestCurrentScore) bestCurrentScore = currentScore
      if (maxPotential > bestMaxPotential) {
        bestCharacterKey = characterKey
        bestMaxPotential = maxPotential
      }
    }
    return { bestCharacterKey, bestMaxPotential, bestCurrentScore }
  }
}

/** Per-character scores for a single disc. */
export function computeCharacterInsights(
  disc: IDisc,
  database?: ZzzDatabase
): CharacterInsight[] {
  return createCharacterScorer(database)(disc)
}

/** The character that benefits most from `disc`, by max potential. */
export function bestCharacterInsight(
  insights: readonly CharacterInsight[]
): CharacterInsight | null {
  let best: CharacterInsight | null = null
  for (const insight of insights) {
    if (!best || insight.maxPotential > best.maxPotential) best = insight
  }
  return best
}
