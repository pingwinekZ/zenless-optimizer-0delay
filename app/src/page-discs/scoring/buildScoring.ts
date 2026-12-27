import type {
  CharacterKey,
  DiscMainStatKey,
  DiscSetKey,
  DiscSlotKey,
  DiscSubStatKey,
  MilestoneKey,
  WengineKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allCharacterKeys,
  allDiscSetKeys,
  allDiscSlotKeys,
  allDiscSubStatKeys,
  discSlotToMainStatKeys,
  getDiscSubStatBaseVal,
  isWengineKey,
} from '@zenless-optimizer/zzz/consts'
import type {
  DiscIds,
  DiscTriageBuildSelection,
  DiscTriageBuildTargets,
  ICachedCharacter,
  ICachedDisc,
  Team,
  ZzzDatabase,
} from '@zenless-optimizer/zzz/db'
import {
  getComboFrames,
  getTeamFrame0,
  isComboTarget,
  targetTag,
} from '@zenless-optimizer/zzz/db'
import type { Tag } from '@zenless-optimizer/zzz/formula'
import type { BuildTargetInput } from '@zenless-optimizer/zzz/solver/buildStatsUtils'
import { computeBuildStats } from '@zenless-optimizer/zzz/solver/buildStatsUtils'
import {
  BuildSource,
  type IDisc,
  type SavedBuild,
  type SavedTeammateGear,
} from '@zenless-optimizer/zzz/zood'
import { createScoringScorer, type DiscScores } from './characterInsights'
import { desiredSubstatsFromWeights, getMainStatsForSlot } from './discQuality'
import {
  getMergedEffectiveStats,
  getMergedSubstatWeights,
} from './statWeightUtils'

export type BuildScoringMetric = 'dmg' | 'daze' | 'buildup'

export type BuildFilterViolation =
  | 'buildSetFiltered'
  | 'buildMainStatFiltered'
  | 'buildLevelFiltered'
  | 'buildEquippedFiltered'

/**
 * Disc-pool filters carried over from the saved build's optimizer settings.
 * Empty set/main-stat lists mean "all allowed", matching the optimizer form.
 */
export type BuildScoringFilters = {
  levelLow: number
  levelHigh: number
  allowedSets: DiscSetKey[]
  slotMainStats: Record<'4' | '5' | '6', DiscMainStatKey[]>
  useEquipped: boolean
}

export type PreparedBuildScoring = {
  selection: DiscTriageBuildSelection
  characterKey: CharacterKey
  build: SavedBuild
  effectiveStats: DiscSubStatKey[]
  weights: Partial<Record<DiscSubStatKey, number>>
  filters: BuildScoringFilters | null
  /** True when the build has no usable target and character defaults were used. */
  usedDefaultWeights: boolean
  targetLabel: string | null
  metric: BuildScoringMetric | null
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

/**
 * Parse the build's optimizerSettings filters defensively: stored builds are
 * loosely validated records, so unknown or stale keys are dropped/ignored.
 * Returns null when the build has no optimizer settings (character-tab saves).
 */
export function parseBuildFilters(
  optimizerSettings: Record<string, unknown> | undefined
): BuildScoringFilters | null {
  if (!optimizerSettings) return null

  let levelLow = clampInt(optimizerSettings.levelLow, 0, 15, 15)
  let levelHigh = clampInt(optimizerSettings.levelHigh, 0, 15, 15)
  if (levelLow > levelHigh) [levelLow, levelHigh] = [levelHigh, levelLow]

  const allowedSetSet = new Set<string>()
  for (const list of [
    optimizerSettings.setFilter2,
    optimizerSettings.setFilter4,
  ]) {
    if (!Array.isArray(list)) continue
    for (const key of list) if (typeof key === 'string') allowedSetSet.add(key)
  }
  const allowedSets = allDiscSetKeys.filter((key) => allowedSetSet.has(key))

  const parseSlotMains = (slot: '4' | '5' | '6') => {
    const raw = optimizerSettings[`slot${slot}`]
    if (!Array.isArray(raw)) return []
    const keys = new Set<string>()
    for (const key of raw) if (typeof key === 'string') keys.add(key)
    return discSlotToMainStatKeys[slot].filter((key) => keys.has(key))
  }
  const slotMainStats = {
    4: parseSlotMains('4'),
    5: parseSlotMains('5'),
    6: parseSlotMains('6'),
  }

  return {
    levelLow,
    levelHigh,
    allowedSets,
    slotMainStats,
    // OptConfig defaults `useEquipped` to false.
    useEquipped: optimizerSettings.useEquipped === true,
  }
}

/** Why a disc is outside the selected build's disc pool, or null if eligible. */
export function checkBuildDiscFilter(
  disc: Pick<
    ICachedDisc,
    'rarity' | 'level' | 'location' | 'slotKey' | 'setKey' | 'mainStatKey'
  >,
  filters: BuildScoringFilters,
  characterKey: CharacterKey
): BuildFilterViolation | null {
  if (disc.level < filters.levelLow || disc.level > filters.levelHigh)
    return 'buildLevelFiltered'
  if (!filters.useEquipped && disc.location && disc.location !== characterKey)
    return 'buildEquippedFiltered'
  if (
    filters.allowedSets.length > 0 &&
    !filters.allowedSets.includes(disc.setKey as DiscSetKey)
  )
    return 'buildSetFiltered'
  if (disc.slotKey === '4' || disc.slotKey === '5' || disc.slotKey === '6') {
    const mains = filters.slotMainStats[disc.slotKey]
    if (
      mains.length > 0 &&
      !mains.includes(disc.mainStatKey as DiscMainStatKey)
    )
      return 'buildMainStatFiltered'
  }
  return null
}

function emptyDiscIds(): DiscIds {
  return Object.fromEntries(
    allDiscSlotKeys.map((slot) => [slot, undefined])
  ) as DiscIds
}

function extractTeammateGear(raw: unknown): SavedTeammateGear {
  if (!raw || typeof raw !== 'object') return {}
  const rec = raw as Record<string, unknown>
  const gear: SavedTeammateGear = {}
  if (typeof rec.wengineKey === 'string') gear.wengineKey = rec.wengineKey
  if (typeof rec.wenginePhase === 'number' && Number.isFinite(rec.wenginePhase))
    gear.wenginePhase = Math.max(1, Math.min(5, Math.round(rec.wenginePhase)))
  if (typeof rec.mindscape === 'number' && Number.isFinite(rec.mindscape))
    gear.mindscape = Math.max(0, Math.min(6, Math.round(rec.mindscape)))
  if (rec.discIds && typeof rec.discIds === 'object') {
    const ids: Record<DiscSlotKey, string | undefined> = {
      ...(emptyDiscIds() as Record<DiscSlotKey, string | undefined>),
    }
    const rawIds = rec.discIds as Record<string, unknown>
    for (const slot of allDiscSlotKeys) {
      const id = rawIds[slot]
      ids[slot] = typeof id === 'string' && id.length > 0 ? id : undefined
    }
    gear.discIds = ids as DiscIds
  }
  return gear
}

function defaultTeam(characterKey: CharacterKey): Team {
  return {
    teammates: [{ characterKey }],
    frames: [],
    enemyLvl: 80,
    enemyDef: 953,
    enemyStunMultiplier: 150,
  }
}

function resolveBuildTeam(
  database: ZzzDatabase,
  characterKey: CharacterKey,
  build: SavedBuild
): { team: Team; teammateGear: Map<CharacterKey, SavedTeammateGear> } {
  const liveTeam = database.teams.get(characterKey)
  const snap = build.teamSnapshot
  const teammateGear = new Map<CharacterKey, SavedTeammateGear>()

  if (
    snap &&
    ((Array.isArray(snap.teammates) && snap.teammates.length > 0) ||
      Array.isArray(snap.frames))
  ) {
    const rawTeammates: unknown[] =
      Array.isArray(snap.teammates) && snap.teammates.length > 0
        ? snap.teammates
        : (liveTeam?.teammates ?? [{ characterKey }])
    for (const raw of rawTeammates) {
      if (!raw || typeof raw !== 'object') continue
      const key = (raw as { characterKey?: unknown }).characterKey
      if (typeof key === 'string' && !teammateGear.has(key as CharacterKey))
        teammateGear.set(key as CharacterKey, extractTeammateGear(raw))
    }
    const rawTeam = {
      teammates: rawTeammates,
      frames: Array.isArray(snap.frames)
        ? snap.frames
        : (liveTeam?.frames ?? []),
      enemyLvl: snap.enemyLvl ?? liveTeam?.enemyLvl ?? 80,
      enemyDef: snap.enemyDef ?? liveTeam?.enemyDef ?? 953,
      enemyStunMultiplier:
        snap.enemyStunMultiplier ?? liveTeam?.enemyStunMultiplier ?? 150,
    }
    const validated = database.teams.validate(rawTeam, characterKey)
    if (validated) return { team: validated, teammateGear }
  }

  // Character-tab builds have no saved team/optimization context; falling
  // back to the live team would silently score them against whatever target
  // happens to be open in the optimizer. Use a bare single-character team so
  // they fall back to the character's default stat weights.
  if (build.source === BuildSource.Optimizer && liveTeam)
    return { team: liveTeam, teammateGear }
  return { team: defaultTeam(characterKey), teammateGear }
}

function resolveBuildCharacter(
  database: ZzzDatabase,
  characterKey: CharacterKey,
  build: SavedBuild
): ICachedCharacter {
  const live = database.chars.get(characterKey)
  const setup = build.charSetup
  const rawWengine =
    build.wengineSetup?.wengineKey ?? build.wengineKey ?? live?.wengineKey ?? ''
  const wengineKey = isWengineKey(rawWengine)
    ? rawWengine
    : ('' as WengineKey | '')
  return {
    key: characterKey,
    level: clampInt(setup?.level, 1, 60, live?.level ?? 60),
    promotion: clampInt(
      setup?.promotion,
      0,
      5,
      live?.promotion ?? 5
    ) as MilestoneKey,
    mindscape: clampInt(setup?.mindscape, 0, 6, live?.mindscape ?? 0),
    core: setup?.core ?? live?.core ?? 0,
    dodge: setup?.dodge ?? live?.dodge ?? 1,
    basic: setup?.basic ?? live?.basic ?? 1,
    chain: setup?.chain ?? live?.chain ?? 1,
    special: setup?.special ?? live?.special ?? 1,
    assist: setup?.assist ?? live?.assist ?? 1,
    wengineKey,
    wenginePhase: clampInt(
      build.wengineSetup?.wenginePhase,
      1,
      5,
      live?.wenginePhase ?? 1
    ),
    builds: live?.builds ?? [],
    equippedDiscs: { ...build.discIds } as Record<
      DiscSlotKey,
      string | undefined
    >,
  }
}

function createTeammateCharResolver(
  database: ZzzDatabase,
  teammateGear: Map<CharacterKey, SavedTeammateGear>
): (key: CharacterKey) => ICachedCharacter | undefined {
  const cache = new Map<CharacterKey, ICachedCharacter | undefined>()
  return (key) => {
    if (cache.has(key)) return cache.get(key)
    const live = database.chars.get(key)
    const gear = teammateGear.get(key)
    if (!live && !gear) {
      cache.set(key, undefined)
      return undefined
    }
    let wengineKey: WengineKey | '' = live?.wengineKey ?? ''
    if (gear?.wengineKey !== undefined) {
      if (gear.wengineKey === '') wengineKey = ''
      else if (isWengineKey(gear.wengineKey)) wengineKey = gear.wengineKey
    }
    const equippedDiscs: Record<DiscSlotKey, string | undefined> =
      gear?.discIds !== undefined
        ? { ...(gear.discIds as Record<DiscSlotKey, string | undefined>) }
        : live
          ? { ...live.equippedDiscs }
          : (emptyDiscIds() as Record<DiscSlotKey, string | undefined>)
    const char: ICachedCharacter = {
      key,
      level: live?.level ?? 60,
      promotion: live?.promotion ?? 5,
      mindscape: gear?.mindscape ?? live?.mindscape ?? 0,
      core: live?.core ?? 6,
      dodge: live?.dodge ?? 11,
      basic: live?.basic ?? 11,
      chain: live?.chain ?? 11,
      special: live?.special ?? 11,
      assist: live?.assist ?? 11,
      wengineKey,
      wenginePhase: gear?.wenginePhase ?? live?.wenginePhase ?? 1,
      builds: live?.builds ?? [],
      equippedDiscs,
    }
    cache.set(key, char)
    return char
  }
}

const DAMAGE_QS = new Set([
  'standardDmg',
  'teammateDmg',
  'anomalyDmg',
  'sheerDmg',
  'sharpDmg',
  'maimDmg',
])

function metricFromTag(tag: Tag): BuildScoringMetric {
  const q = tag['q'] ?? ''
  if (DAMAGE_QS.has(q)) return 'dmg'
  // Daze formulas use `dazeBuildup`; check it before the generic buildup
  // branch so daze targets are labelled (and scored) as daze.
  if (q.includes('daze')) return 'daze'
  if (q.includes('buildup')) return 'buildup'
  return 'dmg'
}

function resolveBuildTarget(team: Team): {
  input: BuildTargetInput
  label: string
  metric: BuildScoringMetric
} | null {
  const frame = getTeamFrame0(team)
  const tag = frame.tag
  if (!tag) return null

  if (isComboTarget(tag)) {
    const rows: { tag: Tag; multiplier: number }[] = []
    for (const comboFrame of getComboFrames(team)) {
      if (!comboFrame.tag?.sheet || !comboFrame.tag?.name) continue
      rows.push({
        tag: targetTag({
          sheet: comboFrame.tag.sheet,
          name: comboFrame.tag.name,
        }),
        multiplier: comboFrame.multiplier,
      })
    }
    if (rows.length === 0) return null
    const comboKind = tag.comboKind
    const metric: BuildScoringMetric =
      comboKind === 'daze'
        ? 'daze'
        : comboKind === 'buildup'
          ? 'buildup'
          : 'dmg'
    return {
      input: rows,
      label: `${rows.length} hits (${metric})`,
      metric,
    }
  }

  const formulaTag = targetTag(tag)
  const label =
    tag.sheet && tag.name
      ? `${tag.sheet}.${tag.name}`
      : tag.q
        ? `${tag.q}${tag.qt ? ` (${tag.qt})` : ''}`
        : (formulaTag.name ?? 'Target')
  return { input: formulaTag, label, metric: metricFromTag(formulaTag) }
}

function computeTargetWeights(params: {
  character: ICachedCharacter
  team: Team
  discs: Record<DiscSlotKey, ICachedDisc | undefined>
  target: BuildTargetInput
  getTeammateChar: (key: CharacterKey) => ICachedCharacter | undefined
  getDisc: (id: string) => ICachedDisc | undefined
}): Partial<Record<DiscSubStatKey, number>> | null {
  const { character, team, discs, target, getTeammateChar, getDisc } = params
  // Adding a roll to an S-rank disc is exact for the S-rank discs we triage;
  // scale only when the build's discs are lower rarity.
  let baseSlot: DiscSlotKey | undefined
  for (const slotKey of allDiscSlotKeys) {
    const disc = discs[slotKey]
    if (!disc) continue
    if (disc.rarity === 'S') {
      baseSlot = slotKey
      break
    }
    if (!baseSlot) baseSlot = slotKey
  }
  if (!baseSlot) return null
  const baseDisc = discs[baseSlot]
  if (!baseDisc) return null

  let baseValue: number | undefined
  try {
    baseValue = computeBuildStats(
      character,
      discs,
      team,
      target,
      getTeammateChar,
      getDisc
    ).targetValue
  } catch {
    return null
  }
  if (baseValue === undefined || !(baseValue > 0)) return null

  const deltas = new Map<DiscSubStatKey, number>()
  for (const key of allDiscSubStatKeys) {
    // One-roll simulation: only the added substat entry matters, the rest of
    // the disc is unchanged.
    const upgradedDisc: ICachedDisc = {
      ...baseDisc,
      substats: [...baseDisc.substats, { key, upgrades: 1 }],
    }
    const upgradedDiscs = { ...discs, [baseSlot]: upgradedDisc }
    try {
      const upgraded = computeBuildStats(
        character,
        upgradedDiscs,
        team,
        target,
        getTeammateChar,
        getDisc
      ).targetValue
      if (upgraded === undefined || !Number.isFinite(upgraded)) continue
      const rarityBase = getDiscSubStatBaseVal(key, baseDisc.rarity)
      const sBase = getDiscSubStatBaseVal(key, 'S')
      const scale = rarityBase > 0 ? sBase / rarityBase : 1
      const delta = (upgraded - baseValue) * scale
      if (Number.isFinite(delta) && delta > 0) deltas.set(key, delta)
    } catch {
      // A substat the calculator cannot evaluate has no weight.
    }
  }

  let maxDelta = 0
  for (const delta of deltas.values()) if (delta > maxDelta) maxDelta = delta
  if (!(maxDelta > 0)) return null

  // Drop floating-point noise so a stat the target does not really use never
  // becomes an effective stat with a near-zero weight.
  const threshold = Math.max(1e-9, maxDelta * 1e-6)
  const weights: Partial<Record<DiscSubStatKey, number>> = {}
  for (const [key, delta] of deltas) {
    if (delta > threshold) weights[key] = (1.5 * delta) / maxDelta
  }
  return Object.keys(weights).length > 0 ? weights : null
}

/**
 * Prepare everything needed to score discs against a saved build: resolve the
 * build's character/team/discs, derive one-roll substat weights from its
 * optimization target, and parse its disc-pool filters.
 *
 * Returns null when the selected character/build no longer exists.
 */
export function prepareBuildScoring(
  database: ZzzDatabase,
  selection: DiscTriageBuildSelection
): PreparedBuildScoring | null {
  const liveChar = database.chars.get(selection.characterKey)
  const build = liveChar?.builds?.find((b) => b.name === selection.buildName)
  if (!liveChar || !build) return null

  const { team, teammateGear } = resolveBuildTeam(
    database,
    selection.characterKey,
    build
  )
  const character = resolveBuildCharacter(
    database,
    selection.characterKey,
    build
  )
  const getTeammateChar = createTeammateCharResolver(database, teammateGear)
  const getDisc = (id: string) => database.discs.get(id)

  const discs = Object.fromEntries(
    allDiscSlotKeys.map((slot) => {
      const id = build.discIds[slot]
      const disc = id ? getDisc(id) : undefined
      return [slot, disc && disc.slotKey === slot ? disc : undefined]
    })
  ) as Record<DiscSlotKey, ICachedDisc | undefined>

  const filters = parseBuildFilters(build.optimizerSettings)
  const target = resolveBuildTarget(team)

  let weights: Partial<Record<DiscSubStatKey, number>> | null = null
  if (target) {
    weights = computeTargetWeights({
      character,
      team,
      discs,
      target: target.input,
      getTeammateChar,
      getDisc,
    })
  }

  const usedDefaultWeights = weights === null
  const resolvedWeights =
    weights ?? getMergedSubstatWeights(selection.characterKey, database)
  const effectiveStats = usedDefaultWeights
    ? getMergedEffectiveStats(selection.characterKey, database)
    : allDiscSubStatKeys.filter((key) => (resolvedWeights[key] ?? 0) > 0)

  return {
    selection,
    characterKey: selection.characterKey,
    build,
    effectiveStats,
    weights: resolvedWeights,
    filters,
    usedDefaultWeights,
    targetLabel: target?.label ?? null,
    metric: target?.metric ?? null,
  }
}

export type BuildTriageScorer = {
  prepared: PreparedBuildScoring
  characterKey: CharacterKey
  filters: BuildScoringFilters | null
  /** Substats this build wants, used for quality tiers and demand groups. */
  desiredSubstats: DiscSubStatKey[]
  /** Main stats this build accepts per slot (all slot options when unfiltered). */
  mainStats: Partial<Record<DiscSlotKey, DiscMainStatKey[]>>
  score: (disc: IDisc) => DiscScores
}

/**
 * Prepare the saved-build scoring context and return the prepared metadata
 * plus the disc scorer. Returns null when the character or build is gone.
 */
export function createBuildTriageScorer(
  database: ZzzDatabase,
  selection: DiscTriageBuildSelection
): BuildTriageScorer | null {
  const prepared = prepareBuildScoring(database, selection)
  if (!prepared) return null
  const mainStats: Partial<Record<DiscSlotKey, DiscMainStatKey[]>> = {}
  for (const slot of allDiscSlotKeys) {
    const filtered =
      slot === '4' || slot === '5' || slot === '6'
        ? prepared.filters?.slotMainStats[slot]
        : undefined
    mainStats[slot] = getMainStatsForSlot(
      slot,
      filtered && filtered.length > 0 ? { [slot]: filtered } : undefined
    )
  }
  return {
    prepared,
    characterKey: prepared.characterKey,
    filters: prepared.filters,
    desiredSubstats: desiredSubstatsFromWeights(
      prepared.effectiveStats,
      prepared.weights
    ),
    mainStats,
    score: createScoringScorer({
      effectiveStats: prepared.effectiveStats,
      weights: prepared.weights,
    }),
  }
}

/**
 * Prepare every per-character saved-build target that still resolves. Multiple
 * builds for one character are all returned as separate contexts. Characters
 * whose builds no longer exist are omitted so they fall back to default
 * scoring.
 */
export function createBuildTriageScorers(
  database: ZzzDatabase,
  targets: DiscTriageBuildTargets
): BuildTriageScorer[] {
  const scorers: BuildTriageScorer[] = []
  for (const characterKey of allCharacterKeys) {
    const buildNames = targets[characterKey]
    if (!buildNames?.length) continue
    for (const buildName of buildNames) {
      const scorer = createBuildTriageScorer(database, {
        characterKey,
        buildName,
      })
      if (scorer) scorers.push(scorer)
    }
  }
  return scorers
}
