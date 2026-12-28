import type {
  CharacterKey,
  DiscMainStatKey,
  DiscSetKey,
  DiscSlotKey,
  DiscSubStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allDiscSetKeys,
  allDiscSlotKeys,
  discMaxLevel,
  discSlotToMainStatKeys,
} from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc, StatFilter } from '@zenless-optimizer/zzz/db'
import { hasHigherPriority } from '@zenless-optimizer/zzz/util'
import { createScoringScorer } from '../../page-discs/scoring/characterInsights'
import {
  addCost,
  canAfford,
  costIsZero,
  discUpgradeCost,
  type MaterialCost,
  MIN_MAX_COST_TABLE_VERSION,
  nextStageLevel,
  remainingStageLevels,
  subtractCost,
  totalCostAmount,
  tuneCost,
  zeroCost,
} from './costs'
import {
  discSubstatScore,
  optimisticDiscAtLevel,
  optimisticDiscPotential,
  type StatWeights,
} from './potential'

export type MinMaxSetup = {
  characterKey: CharacterKey
  /** Allow using/equipping discs currently worn by other characters. Default off. */
  allowOtherCharacters: boolean
  /**
   * When allowing other characters' discs, exclude discs worn by characters
   * with higher priority (same rule as the Optimize page's Use Character
   * Priority option).
   */
  useCharacterPriority: boolean
  /**
   * Character priority order (lower index = higher priority, as in the
   * characters page custom sort order). Empty means all characters have equal
   * priority.
   */
  customSortOrder?: readonly string[]
  /**
   * Dormant Advanced Tuning flag. Kept for persisted settings compatibility;
   * the active planner never emits `/tune` actions.
   */
  tuningEnabled: boolean
  /**
   * Dormant weak-slot targeting flag kept for persisted settings compatibility.
   */
  weakSlotTargeting: boolean
  /** Frozen optimizer slot main-stat filters (slots 4-6). */
  slotMainStats: Partial<Record<'4' | '5' | '6', readonly DiscMainStatKey[]>>
  /** Frozen optimizer set filters. Empty means any owned set. */
  setFilter2: readonly DiscSetKey[]
  setFilter4: readonly DiscSetKey[]
  /** Frozen optimizer stat filters (disabled entries are ignored by callers). */
  statFilters?: readonly StatFilter[]
  /** Frozen fixed W-engine key for the optimizer run. */
  wengineKey?: string
  /** Frozen optimizer result count. */
  maxBuildsToShow?: number
  effectiveStats: readonly DiscSubStatKey[]
  weights: StatWeights
  /** Character's preferred main stats per slot (merged effective main stats). */
  preferredMainStats: Partial<Record<DiscSlotKey, readonly DiscMainStatKey[]>>
  /** Optional extra set keys allowed for tuning when no set filter is active. */
  tuningSetKeys?: readonly DiscSetKey[]
  /**
   * Faster but less efficient mode: discs below +12 are upgraded directly to
   * +12 in a single action, skipping intermediate stage upgrades and the
   * optimizer re-analysis after each of them. Final +12 -> +15 upgrades keep
   * the normal per-stage analysis.
   */
  fastUpgradeTo12?: boolean
}

export type TuneBlueprint = {
  setKey: DiscSetKey
  /**
   * Targeted partition. Omitted for a fully random partition (random slot,
   * main stat and substats). Only set when one slot is substantially weaker
   * than the other slots.
   */
  targetSlotKey?: DiscSlotKey
  /**
   * Synthetic optimistic disc at level 0 before any upgrade rolls. Its main
   * stat and substats are a best-case ceiling only; they are never sent to
   * the game because Min-Max creates random discs.
   */
  syntheticDisc: ICachedDisc
}

type PlanSource = {
  key: string
  kind: 'owned' | 'tune'
  /** Present for owned discs (game uid). */
  uid?: number
  /** Current owned disc, or synthetic level-0 blueprint disc for tuning. */
  disc: ICachedDisc
  blueprint?: TuneBlueprint
}

type SlotOption = {
  source: PlanSource
  targetLevel: number
  cost: MaterialCost
  optimisticDisc: ICachedDisc
  score: number
}

export type MinMaxPlanSlot = {
  slotKey: DiscSlotKey
  source: PlanSource
  targetLevel: number
  currentLevel: number
  cost: MaterialCost
  optimisticDisc: ICachedDisc
  score: number
}

export type TuneMinMaxAction = {
  kind: 'tune'
  id: string
  slotKey: DiscSlotKey
  blueprint: TuneBlueprint
  targetLevel: number
  /** Immediate cost of the tune action. */
  cost: MaterialCost
}

export type EquipMinMaxAction = {
  kind: 'equip'
  id: string
  slotKey: DiscSlotKey
  uid: number
  disc: ICachedDisc
  location: CharacterKey
  reason: 'upgrade' | 'final'
  cost: MaterialCost
}

export type UpgradeMinMaxAction = {
  kind: 'upgrade'
  id: string
  slotKey: DiscSlotKey
  uid: number
  disc: ICachedDisc
  /** Next stage (multiple of 3) for this immediate action. */
  targetLevel: number
  /** Final planned target level this option aims for. */
  plannedLevel: number
  cost: MaterialCost
}

export type MinMaxAction =
  TuneMinMaxAction | EquipMinMaxAction | UpgradeMinMaxAction

export type MinMaxPlan = {
  costTableVersion: string
  slots: MinMaxPlanSlot[]
  actions: MinMaxAction[]
  nextAction: MinMaxAction | undefined
  totalCost: MaterialCost
  /** Optimizer-selected Potentially Best Discs build value. */
  ceilingScore: number
  /** Same selected build value (kept for the optimistic preview badge). */
  baseScore: number
  /**
   * True when selected discs still need upgrades but the remaining balances
   * cannot afford the next stage of any of them.
   */
  budgetLimited: boolean
  /** True when the optimizer returned no feasible build for this setup. */
  selectionMissing?: boolean
  /** Next slot cursor for stable tie-breaking among equal-level discs. */
  nextSlotCursor?: DiscSlotKey
  warnings: string[]
}

export type MinMaxOptimizerSlotSelection = {
  /** Snapshot disc currently selected for this slot. */
  disc: ICachedDisc
  uid: number
}

export type MinMaxOptimizerEvaluation = {
  /** Optimizer build value for the selected Potentially Best Discs set. */
  value: number
  /** Optimizer-selected disc per slot. */
  slots: Partial<Record<DiscSlotKey, MinMaxOptimizerSlotSelection>>
}

export type MinMaxEvaluate = (
  input: {
    setup: MinMaxSetup
    discs: readonly ICachedDisc[]
  },
  options?: { signal?: AbortSignal }
) => Promise<MinMaxOptimizerEvaluation | undefined>

export const MAX_OWNED_CANDIDATES_PER_SLOT = 6
export const MAX_TUNING_SETS = 4
/** A slot is targeted for tuning when it is below this fraction of the others' median. */
export const WEAK_SLOT_RATIO = 0.75

const EPSILON = 1e-9

function weightOf(
  key: DiscSubStatKey,
  setup: Pick<MinMaxSetup, 'effectiveStats' | 'weights'>
): number {
  const weight = setup.weights[key]
  if (weight !== undefined) return weight
  return setup.effectiveStats.includes(key) ? 1 : 0
}

function mainStatScore(
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey,
  preferred: Partial<Record<DiscSlotKey, readonly DiscMainStatKey[]>>
): number {
  const list = preferred[slotKey] ?? []
  const index = list.indexOf(mainStatKey)
  return index >= 0 ? Math.max(1, 28 - index * 4) : 0
}

function scoreOptimisticDisc(
  disc: ICachedDisc,
  slotKey: DiscSlotKey,
  setup: MinMaxSetup
): number {
  return (
    discSubstatScore(disc, setup.effectiveStats, setup.weights) +
    mainStatScore(slotKey, disc.mainStatKey, setup.preferredMainStats)
  )
}

function allowedSets(setup: MinMaxSetup): Set<DiscSetKey> {
  return new Set([...setup.setFilter2, ...setup.setFilter4])
}

/**
 * True when a disc worn by another character is protected by character
 * priority (matches the Optimize page's `filterDiscsBySlot` rule).
 */
function excludedByCharacterPriority(
  disc: ICachedDisc,
  setup: MinMaxSetup
): boolean {
  if (
    !disc.location ||
    disc.location === setup.characterKey ||
    !setup.allowOtherCharacters ||
    !setup.useCharacterPriority
  )
    return false
  return hasHigherPriority(disc.location, setup.characterKey, [
    ...(setup.customSortOrder ?? []),
  ])
}

function discPassesSlotFilters(
  disc: ICachedDisc,
  setup: MinMaxSetup,
  sets: ReadonlySet<DiscSetKey>
): boolean {
  if (sets.size > 0 && !sets.has(disc.setKey)) return false
  if (disc.slotKey === '4' || disc.slotKey === '5' || disc.slotKey === '6') {
    const filter = setup.slotMainStats[disc.slotKey] ?? []
    if (filter.length > 0 && !filter.includes(disc.mainStatKey)) return false
  }
  return true
}

function rankedSubstats(
  setup: MinMaxSetup,
  mainStatKey?: string
): DiscSubStatKey[] {
  const keys = new Set<DiscSubStatKey>([
    ...setup.effectiveStats,
    ...(Object.keys(setup.weights).filter(Boolean) as DiscSubStatKey[]),
  ])
  if (mainStatKey) keys.delete(mainStatKey as DiscSubStatKey)
  return [...keys].sort(
    (a, b) => weightOf(b, setup) - weightOf(a, setup) || a.localeCompare(b)
  )
}

function buildBlueprintSyntheticDisc(
  setKey: DiscSetKey,
  slotKey: DiscSlotKey,
  mainStatKey: DiscMainStatKey,
  ranked: readonly DiscSubStatKey[]
): ICachedDisc {
  const substatKeys = ranked.filter((key) => key !== mainStatKey).slice(0, 4)
  return {
    id: `tune:${setKey}:${slotKey}:${mainStatKey}:${substatKeys.join(',')}`,
    setKey,
    slotKey,
    rarity: 'S',
    level: 0,
    mainStatKey,
    substats: substatKeys.map((key) => ({ key, upgrades: 1 })),
    location: '',
    lock: false,
    trash: false,
  }
}

function tuningSetsForSlot(
  slotKey: DiscSlotKey,
  eligible: readonly ICachedDisc[],
  setup: MinMaxSetup,
  activeSets: ReadonlySet<DiscSetKey>
): DiscSetKey[] {
  if (activeSets.size > 0) return [...activeSets].slice(0, MAX_TUNING_SETS)
  if (setup.tuningSetKeys && setup.tuningSetKeys.length > 0)
    return [...new Set(setup.tuningSetKeys)].slice(0, MAX_TUNING_SETS)

  const counts = new Map<DiscSetKey, number>()
  const slotCounts = new Map<DiscSetKey, number>()
  for (const disc of eligible) {
    if (disc.slotKey === slotKey)
      slotCounts.set(disc.setKey, (slotCounts.get(disc.setKey) ?? 0) + 1)
    if (disc.location === setup.characterKey) {
      // Equipped discs are the strongest hint for which set the target wants.
      counts.set(disc.setKey, (counts.get(disc.setKey) ?? 0) + 100)
    } else {
      counts.set(disc.setKey, (counts.get(disc.setKey) ?? 0) + 1)
    }
  }
  const ordered = [...counts.keys()].sort(
    (a, b) =>
      (counts.get(b) ?? 0) - (counts.get(a) ?? 0) ||
      (slotCounts.get(b) ?? 0) - (slotCounts.get(a) ?? 0) ||
      a.localeCompare(b)
  )
  if (ordered.length > 0) return ordered.slice(0, MAX_TUNING_SETS)
  return allDiscSetKeys.slice(0, MAX_TUNING_SETS)
}

function tuningMainStat(
  slotKey: DiscSlotKey,
  setup: MinMaxSetup
): DiscMainStatKey {
  if (slotKey === '1') return 'hp'
  if (slotKey === '2') return 'atk'
  if (slotKey === '3') return 'def'
  const filter = setup.slotMainStats[slotKey] ?? []
  const allowed = filter.length > 0 ? filter : discSlotToMainStatKeys[slotKey]
  const preferred = setup.preferredMainStats[slotKey] ?? []
  const chosen = preferred.find((key) => allowed.includes(key)) ?? allowed[0]
  return chosen ?? discSlotToMainStatKeys[slotKey][0]
}

function buildTuneBlueprints(
  slotKey: DiscSlotKey,
  eligible: readonly ICachedDisc[],
  setup: MinMaxSetup,
  activeSets: ReadonlySet<DiscSetKey>,
  targeted: boolean
): TuneBlueprint[] {
  if (!setup.tuningEnabled) return []
  const sets = tuningSetsForSlot(slotKey, eligible, setup, activeSets)
  if (sets.length === 0) return []
  const main = tuningMainStat(slotKey, setup)
  const ranked = rankedSubstats(setup, main)

  return sets.map((setKey) => ({
    setKey,
    ...(targeted ? { targetSlotKey: slotKey } : {}),
    syntheticDisc: buildBlueprintSyntheticDisc(setKey, slotKey, main, ranked),
  }))
}

function buildOwnedSlotOptions(
  slotKey: DiscSlotKey,
  eligibleDiscs: readonly ICachedDisc[],
  setup: MinMaxSetup
): SlotOption[] {
  const options: SlotOption[] = []
  const slotDiscs = eligibleDiscs.filter((d) => d.slotKey === slotKey)

  const withPotential = slotDiscs.map((disc) => {
    const potential = optimisticDiscPotential(
      disc,
      setup.effectiveStats,
      setup.weights
    )
    return {
      disc,
      maxScore: scoreOptimisticDisc(potential, slotKey, setup),
    }
  })
  withPotential.sort(
    (a, b) =>
      b.maxScore - a.maxScore ||
      b.disc.level - a.disc.level ||
      (a.disc.uid ?? 0) - (b.disc.uid ?? 0)
  )
  const kept = withPotential
    .slice(0, MAX_OWNED_CANDIDATES_PER_SLOT)
    .map((entry) => entry.disc)
  // Never drop the disc currently worn by the target in this slot.
  const equipped = slotDiscs.find(
    (disc) => disc.location === setup.characterKey
  )
  if (equipped && !kept.some((disc) => disc.uid === equipped.uid))
    kept.push(equipped)

  for (const disc of kept) {
    const uid = disc.uid
    if (uid === undefined) continue
    const source: PlanSource = {
      key: `owned:${uid}`,
      kind: 'owned',
      uid,
      disc,
    }
    const targetLevels = [
      disc.level,
      ...remainingStageLevels(disc.rarity, disc.level),
    ]
    for (const targetLevel of targetLevels) {
      const cost = discUpgradeCost(disc.rarity, disc.level, targetLevel)
      const optimisticDisc = optimisticDiscAtLevel(
        disc,
        targetLevel,
        setup.effectiveStats,
        setup.weights
      )
      options.push({
        source,
        targetLevel,
        cost,
        optimisticDisc,
        score: scoreOptimisticDisc(optimisticDisc, slotKey, setup),
      })
    }
  }
  return options
}

function buildTuneSlotOptions(
  slotKey: DiscSlotKey,
  eligibleDiscs: readonly ICachedDisc[],
  setup: MinMaxSetup,
  activeSets: ReadonlySet<DiscSetKey>,
  targeted: boolean
): SlotOption[] {
  const options: SlotOption[] = []
  const blueprints = buildTuneBlueprints(
    slotKey,
    eligibleDiscs,
    setup,
    activeSets,
    targeted
  )
  for (const blueprint of blueprints) {
    const source: PlanSource = {
      key: `tune:${blueprint.setKey}:${blueprint.targetSlotKey ?? 'random'}:${slotKey}`,
      kind: 'tune',
      disc: blueprint.syntheticDisc,
      blueprint,
    }
    const tune = tuneCost({ slotKey: blueprint.targetSlotKey ?? 'random' })
    const targetLevels = [0, ...remainingStageLevels('S', 0)]
    for (const targetLevel of targetLevels) {
      const cost = addCost(tune, discUpgradeCost('S', 0, targetLevel))
      const optimisticDisc = optimisticDiscAtLevel(
        blueprint.syntheticDisc,
        targetLevel,
        setup.effectiveStats,
        setup.weights
      )
      options.push({
        source,
        targetLevel,
        cost,
        optimisticDisc,
        score: scoreOptimisticDisc(optimisticDisc, slotKey, setup),
      })
    }
  }
  return options
}

function bestFreeOption(
  options: readonly SlotOption[],
  characterKey: string
): SlotOption | undefined {
  const free = options.filter((option) => costIsZero(option.cost))
  if (free.length === 0) return undefined
  return free.reduce((a, b) => {
    if (b.score > a.score + EPSILON) return b
    if (a.score > b.score + EPSILON) return a
    // Prefer what the target already wears on a tie to avoid pointless swaps.
    const aEquipped = a.source.disc.location === characterKey
    const bEquipped = b.source.disc.location === characterKey
    if (bEquipped && !aEquipped) return b
    return a
  })
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/**
 * A slot is substantially weaker when it is the strict minimum and sits well
 * below the median of the other five slots. A tie for weakest means there is
 * no single weak slot to target.
 */
function findWeakSlot(
  scores: Record<DiscSlotKey, number>
): DiscSlotKey | undefined {
  const entries = allDiscSlotKeys.map((slotKey) => ({
    slotKey,
    score: scores[slotKey],
  }))
  const sorted = [...entries].sort(
    (a, b) =>
      a.score - b.score ||
      allDiscSlotKeys.indexOf(a.slotKey) - allDiscSlotKeys.indexOf(b.slotKey)
  )
  const weakest = sorted[0]
  const second = sorted[1]
  if (!weakest || !second) return undefined
  if (weakest.score >= second.score - EPSILON) return undefined
  const otherScores = sorted.slice(1).map((entry) => entry.score)
  const othersMedian = median(otherScores)
  if (othersMedian <= EPSILON) return undefined
  return weakest.score < othersMedian * WEAK_SLOT_RATIO
    ? weakest.slotKey
    : undefined
}

function optionOrder(a: SlotOption, b: SlotOption): number {
  return (
    totalCostAmount(a.cost) - totalCostAmount(b.cost) ||
    b.score - a.score ||
    a.source.key.localeCompare(b.source.key) ||
    a.targetLevel - b.targetLevel
  )
}

/**
 * Build an affordable Min-Max plan from current discs and material balances.
 *
 * Ranking uses best-case (optimistic) rolls for each candidate's target level.
 * The hard budget is enforced across all selected slot options; callers
 * execute only the returned `nextAction` and re-plan after the live snapshot
 * confirms it, so revealed substats replace optimistic assumptions.
 */
export function planMinMaxOptimisticLegacy(input: {
  setup: MinMaxSetup
  discs: readonly ICachedDisc[]
  balances: MaterialCost
}): MinMaxPlan {
  const { setup, discs, balances } = input
  const warnings: string[] = []
  const sets = allowedSets(setup)
  const characterKey = setup.characterKey

  let missingUid = 0
  let excludedOtherEquipped = 0
  let excludedHigherPriority = 0
  const eligible: ICachedDisc[] = []
  const seenUids = new Set<number>()
  for (const disc of discs) {
    if (!discPassesSlotFilters(disc, setup, sets)) continue
    if (
      disc.location &&
      disc.location !== characterKey &&
      !setup.allowOtherCharacters
    ) {
      excludedOtherEquipped++
      continue
    }
    if (excludedByCharacterPriority(disc, setup)) {
      excludedHigherPriority++
      continue
    }
    if (disc.uid === undefined) {
      missingUid++
      continue
    }
    if (seenUids.has(disc.uid)) continue
    seenUids.add(disc.uid)
    eligible.push(disc)
  }
  if (missingUid > 0)
    warnings.push(
      `${missingUid} disc(s) without a game uid were ignored; Min-Max tracks discs by uid.`
    )
  if (excludedOtherEquipped > 0)
    warnings.push(
      `${excludedOtherEquipped} disc(s) equipped by other characters were excluded. Enable the cross-character option to consider them.`
    )
  if (excludedHigherPriority > 0)
    warnings.push(
      `${excludedHigherPriority} disc(s) equipped by higher-priority characters were excluded by character priority.`
    )

  const optionsBySlot = Object.fromEntries(
    allDiscSlotKeys.map((slotKey) => [
      slotKey,
      buildOwnedSlotOptions(slotKey, eligible, setup).sort(optionOrder),
    ])
  ) as Record<DiscSlotKey, SlotOption[]>

  // Measure each slot's current disc strength before adding tuning options.
  // When weak-slot targeting is enabled, tuning targets a partition only if
  // one slot is substantially weaker than the others; otherwise it always
  // creates a disc with a random partition.
  const bestFreeBySlot: Record<DiscSlotKey, SlotOption | undefined> = {
    1: undefined,
    2: undefined,
    3: undefined,
    4: undefined,
    5: undefined,
    6: undefined,
  }
  const currentScores: Record<DiscSlotKey, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  }
  const currentScorer = createScoringScorer({
    effectiveStats: [...setup.effectiveStats],
    weights: setup.weights,
  })
  for (const slotKey of allDiscSlotKeys) {
    const bestFree = bestFreeOption(optionsBySlot[slotKey], characterKey)
    bestFreeBySlot[slotKey] = bestFree
    const disc = bestFree?.source.disc
    currentScores[slotKey] = disc ? currentScorer(disc).currentScore : 0
  }

  if (setup.tuningEnabled) {
    const weakSlot = setup.weakSlotTargeting
      ? findWeakSlot(currentScores)
      : undefined
    let tuneSlot: DiscSlotKey | undefined = weakSlot
    const targeted = weakSlot !== undefined
    if (!tuneSlot) {
      // A random-partition tune is represented by the slot where its
      // optimistic ceiling improves the plan most.
      let bestGain = -Infinity
      for (const slotKey of allDiscSlotKeys) {
        const blueprints = buildTuneBlueprints(
          slotKey,
          eligible,
          setup,
          sets,
          false
        )
        for (const blueprint of blueprints) {
          const score = scoreOptimisticDisc(
            blueprint.syntheticDisc,
            slotKey,
            setup
          )
          const gain = score - (bestFreeBySlot[slotKey]?.score ?? 0)
          if (gain > bestGain + EPSILON) {
            bestGain = gain
            tuneSlot = slotKey
          }
        }
      }
    }
    if (tuneSlot) {
      optionsBySlot[tuneSlot] = [
        ...optionsBySlot[tuneSlot],
        ...buildTuneSlotOptions(tuneSlot, eligible, setup, sets, targeted),
      ].sort(optionOrder)
    }
  }
  if (setup.tuningEnabled) {
    for (const slotKey of allDiscSlotKeys) {
      if (optionsBySlot[slotKey].length > 0) continue
      const message = `No eligible uid-bearing disc or tuning blueprint for slot ${slotKey}.`
      if (!warnings.includes(message)) warnings.push(message)
    }
  }

  // Start from the best zero-cost (current-state) option per slot.
  const selected: Record<DiscSlotKey, SlotOption | undefined> = {
    1: undefined,
    2: undefined,
    3: undefined,
    4: undefined,
    5: undefined,
    6: undefined,
  }
  let totalCost = zeroCost()
  let baseScore = 0
  for (const slotKey of allDiscSlotKeys) {
    const best = bestFreeBySlot[slotKey]
    if (!best) continue
    selected[slotKey] = best
    baseScore += best.score
  }

  // Greedy coordinate ascent over slot options under the multi-resource
  // budget. Each step picks the affordable replacement with the largest score
  // gain; ties prefer lower total cost for determinism.
  for (let guard = 0; guard < 10_000; guard++) {
    let best:
      | {
          slotKey: DiscSlotKey
          option: SlotOption
          newTotal: MaterialCost
          gain: number
        }
      | undefined

    for (const slotKey of allDiscSlotKeys) {
      const current = selected[slotKey]
      const currentCost = current?.cost ?? zeroCost()
      const currentScore = current?.score ?? 0
      for (const option of optionsBySlot[slotKey]) {
        if (option === current) continue
        const newTotal = addCost(
          totalCost,
          subtractCost(option.cost, currentCost)
        )
        if (!canAfford(balances, newTotal)) continue
        const gain = option.score - currentScore
        if (gain <= EPSILON) continue
        if (!best) {
          best = { slotKey, option, newTotal, gain }
          continue
        }
        const betterGain = gain > best.gain + EPSILON
        const sameGain = Math.abs(gain - best.gain) <= EPSILON
        const betterCost =
          totalCostAmount(newTotal) < totalCostAmount(best.newTotal) ||
          (totalCostAmount(newTotal) === totalCostAmount(best.newTotal) &&
            totalCostAmount(option.cost) < totalCostAmount(best.option.cost))
        if (betterGain || (sameGain && betterCost))
          best = { slotKey, option, newTotal, gain }
      }
    }
    if (!best) break
    selected[best.slotKey] = best.option
    totalCost = best.newTotal
  }

  let budgetLimited = false
  for (const slotKey of allDiscSlotKeys) {
    const current = selected[slotKey]
    const currentScore = current?.score ?? 0
    const currentCost = current?.cost ?? zeroCost()
    for (const option of optionsBySlot[slotKey]) {
      if (option === current) continue
      if (option.score <= currentScore + EPSILON) continue
      const swapped = addCost(totalCost, subtractCost(option.cost, currentCost))
      if (!canAfford(balances, swapped)) {
        budgetLimited = true
        break
      }
    }
    if (budgetLimited) break
  }

  const slots: MinMaxPlanSlot[] = []
  const actions: MinMaxAction[] = []
  let ceilingScore = 0
  for (const slotKey of allDiscSlotKeys) {
    const option = selected[slotKey]
    if (!option) continue
    ceilingScore += option.score
    const { source } = option
    slots.push({
      slotKey,
      source,
      targetLevel: option.targetLevel,
      currentLevel: source.disc.level,
      cost: option.cost,
      optimisticDisc: option.optimisticDisc,
      score: option.score,
    })

    if (source.kind === 'tune') {
      const blueprint = source.blueprint
      if (!blueprint) continue
      actions.push({
        kind: 'tune',
        id: `mm-tune-${slotKey}-${actions.length}`,
        slotKey,
        blueprint,
        targetLevel: option.targetLevel,
        cost: tuneCost({
          slotKey: blueprint.targetSlotKey ?? 'random',
        }),
      })
      continue
    }

    const uid = source.uid
    if (uid === undefined) continue
    const disc = source.disc
    const needsUpgrade = option.targetLevel > disc.level
    const needsEquip = disc.location !== characterKey
    if (needsUpgrade) {
      if (needsEquip)
        actions.push({
          kind: 'equip',
          id: `mm-equip-${slotKey}-${uid}`,
          slotKey,
          uid,
          disc,
          location: characterKey,
          reason: 'upgrade',
          cost: zeroCost(),
        })
      let previousLevel = disc.level
      for (const stage of remainingStageLevels(disc.rarity, disc.level)) {
        if (stage > option.targetLevel) break
        actions.push({
          kind: 'upgrade',
          id: `mm-upgrade-${slotKey}-${uid}-${stage}`,
          slotKey,
          uid,
          disc,
          targetLevel: stage,
          plannedLevel: option.targetLevel,
          cost: discUpgradeCost(disc.rarity, previousLevel, stage),
        })
        previousLevel = stage
      }
    } else if (needsEquip) {
      actions.push({
        kind: 'equip',
        id: `mm-equip-${slotKey}-${uid}`,
        slotKey,
        uid,
        disc,
        location: characterKey,
        reason: 'final',
        cost: zeroCost(),
      })
    }
  }

  return {
    costTableVersion: MIN_MAX_COST_TABLE_VERSION,
    slots,
    actions,
    nextAction: actions[0],
    totalCost,
    ceilingScore,
    baseScore,
    budgetLimited,
    warnings,
  }
}

/** Speed-mode breakpoint: jump straight here instead of +3/+6/+9 stages. */
export const MIN_MAX_FAST_UPGRADE_LEVEL = 12

/**
 * Next upgrade target for a selected disc. In fast mode discs below +12 jump
 * straight to +12 (or the rarity cap when lower, e.g. A-rank +12, B-rank +9),
 * skipping intermediate stage analysis. Further upgrades keep the normal
 * next-stage behavior.
 */
export function nextUpgradeLevel(
  rarity: ICachedDisc['rarity'],
  currentLevel: number,
  fastUpgradeTo12 = false
): number | undefined {
  if (fastUpgradeTo12) {
    const fastTarget = Math.min(
      MIN_MAX_FAST_UPGRADE_LEVEL,
      discMaxLevel[rarity]
    )
    if (currentLevel < fastTarget) return fastTarget
  }
  return nextStageLevel(rarity, currentLevel)
}

/** Max stage level for a disc's rarity, exported for UI display. */
export function discLevelCap(disc: Pick<ICachedDisc, 'rarity'>): number {
  return discMaxLevel[disc.rarity]
}

/**
 * Build the next Min-Max action from the optimizer's Potentially Best Discs
 * selection on the current snapshot.
 *
 * - All otherwise-eligible owned discs are considered regardless of level.
 * - Advanced Tuning is never emitted or charged.
 * - Selected discs are upgraded one stage at a time by UID, without equipping
 *   them first. The lowest-level selected disc is upgraded first, regardless
 *   of slot; equal levels use stable slot order from the cursor.
 * - Only after every selected disc is at its rarity level cap are the final
 *   selected discs equipped (one at a time), and the loop re-optimizes after
 *   every confirmed action.
 */
export async function planMinMax(input: {
  setup: MinMaxSetup
  discs: readonly ICachedDisc[]
  balances: MaterialCost
  evaluate: MinMaxEvaluate
  /** Cursor for stable tie-breaking between equal-level selected discs. */
  slotCursor?: DiscSlotKey
  signal?: AbortSignal
}): Promise<MinMaxPlan> {
  const { setup, discs, balances, evaluate } = input
  const slotCursor = input.slotCursor ?? allDiscSlotKeys[0]
  const warnings: string[] = []
  const sets = allowedSets(setup)
  const characterKey = setup.characterKey

  let missingUid = 0
  let excludedOtherEquipped = 0
  let excludedHigherPriority = 0
  const eligible: ICachedDisc[] = []
  const seenUids = new Set<number>()
  for (const disc of discs) {
    if (!discPassesSlotFilters(disc, setup, sets)) continue
    if (
      disc.location &&
      disc.location !== characterKey &&
      !setup.allowOtherCharacters
    ) {
      excludedOtherEquipped++
      continue
    }
    if (excludedByCharacterPriority(disc, setup)) {
      excludedHigherPriority++
      continue
    }
    if (disc.uid === undefined) {
      missingUid++
      continue
    }
    if (seenUids.has(disc.uid)) continue
    seenUids.add(disc.uid)
    eligible.push(disc)
  }
  if (missingUid > 0)
    warnings.push(
      `${missingUid} disc(s) without a game uid were ignored; Min-Max tracks discs by uid.`
    )
  if (excludedOtherEquipped > 0)
    warnings.push(
      `${excludedOtherEquipped} disc(s) equipped by other characters were excluded. Enable the cross-character option to consider them.`
    )
  if (excludedHigherPriority > 0)
    warnings.push(
      `${excludedHigherPriority} disc(s) equipped by higher-priority characters were excluded by character priority.`
    )

  const selection = await evaluate(
    { setup, discs: eligible },
    input.signal ? { signal: input.signal } : undefined
  )

  if (!selection) {
    warnings.push('The optimizer returned no feasible build.')
    return {
      costTableVersion: MIN_MAX_COST_TABLE_VERSION,
      slots: [],
      actions: [],
      nextAction: undefined,
      totalCost: zeroCost(),
      ceilingScore: 0,
      baseScore: 0,
      budgetLimited: false,
      selectionMissing: true,
      nextSlotCursor: slotCursor,
      warnings,
    }
  }

  type SelectedSlot = {
    slotKey: DiscSlotKey
    disc: ICachedDisc
    uid: number
    cap: number
    nextStage: number | undefined
    nextCost: MaterialCost
    remainingCost: MaterialCost
  }

  const selectedSlots: SelectedSlot[] = []
  for (const slotKey of allDiscSlotKeys) {
    const pick = selection.slots[slotKey]
    if (!pick) continue
    const disc = pick.disc
    const uid = disc.uid ?? pick.uid
    if (uid === undefined) continue
    const cap = discMaxLevel[disc.rarity]
    const nextStage = nextUpgradeLevel(
      disc.rarity,
      disc.level,
      setup.fastUpgradeTo12 === true
    )
    const nextCost =
      nextStage !== undefined
        ? discUpgradeCost(disc.rarity, disc.level, nextStage)
        : zeroCost()
    const remainingCost =
      disc.level < cap
        ? discUpgradeCost(disc.rarity, disc.level, cap)
        : zeroCost()
    selectedSlots.push({
      slotKey,
      disc,
      uid,
      cap,
      nextStage,
      nextCost,
      remainingCost,
    })
  }

  const slots: MinMaxPlanSlot[] = selectedSlots.map((entry) => ({
    slotKey: entry.slotKey,
    source: {
      key: `owned:${entry.uid}`,
      kind: 'owned',
      uid: entry.uid,
      disc: entry.disc,
    },
    targetLevel: entry.cap,
    currentLevel: entry.disc.level,
    cost: entry.remainingCost,
    optimisticDisc: entry.disc,
    score: selection.value,
  }))

  let totalCost = zeroCost()
  for (const entry of selectedSlots)
    totalCost = addCost(totalCost, entry.remainingCost)

  const actions: MinMaxAction[] = []
  let nextAction: MinMaxAction | undefined
  let budgetLimited = false
  let nextSlotCursor = slotCursor

  const needsUpgrade = selectedSlots.some(
    (entry) => entry.nextStage !== undefined
  )

  if (needsUpgrade) {
    const startIndex = Math.max(0, allDiscSlotKeys.indexOf(slotCursor))
    let chosen: SelectedSlot | undefined
    let chosenLevel = Number.POSITIVE_INFINITY
    for (let offset = 0; offset < allDiscSlotKeys.length; offset++) {
      const slotKey =
        allDiscSlotKeys[(startIndex + offset) % allDiscSlotKeys.length]
      if (!slotKey) continue
      const candidate = selectedSlots.find(
        (entry) =>
          entry.slotKey === slotKey &&
          entry.nextStage !== undefined &&
          canAfford(balances, entry.nextCost)
      )
      if (candidate && candidate.disc.level < chosenLevel) {
        chosen = candidate
        chosenLevel = candidate.disc.level
      }
    }

    if (chosen && chosen.nextStage !== undefined) {
      const targetLevel = chosen.nextStage
      nextAction = {
        kind: 'upgrade',
        id: `mm-upgrade-${chosen.slotKey}-${chosen.uid}-${targetLevel}`,
        slotKey: chosen.slotKey,
        uid: chosen.uid,
        disc: chosen.disc,
        targetLevel,
        plannedLevel: chosen.cap,
        cost: chosen.nextCost,
      }
      actions.push(nextAction)
      const index = allDiscSlotKeys.indexOf(chosen.slotKey)
      nextSlotCursor =
        allDiscSlotKeys[(index + 1) % allDiscSlotKeys.length] ?? slotCursor
    } else {
      budgetLimited = true
      warnings.push(
        'No affordable upgrade remains for the optimizer-selected discs with the current materials.'
      )
    }
  } else {
    const target = selectedSlots.find(
      (entry) => entry.disc.location !== characterKey
    )
    if (target) {
      nextAction = {
        kind: 'equip',
        id: `mm-equip-${target.slotKey}-${target.uid}`,
        slotKey: target.slotKey,
        uid: target.uid,
        disc: target.disc,
        location: characterKey,
        reason: 'final',
        cost: zeroCost(),
      }
      actions.push(nextAction)
    }
  }

  return {
    costTableVersion: MIN_MAX_COST_TABLE_VERSION,
    slots,
    actions,
    nextAction,
    totalCost,
    ceilingScore: selection.value,
    baseScore: selection.value,
    budgetLimited,
    selectionMissing: false,
    nextSlotCursor,
    warnings,
  }
}
