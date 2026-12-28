import { createTestDBStorage } from '@zenless-optimizer/common/database'
import type {
  CharacterKey,
  DiscSlotKey,
  PhaseKey,
} from '@zenless-optimizer/zzz/consts'
import { allDiscSlotKeys, discMaxLevel } from '@zenless-optimizer/zzz/consts'
import type {
  ICachedCharacter,
  ICachedDisc,
  TargetTag,
  Team,
} from '@zenless-optimizer/zzz/db'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db/Database/Database'
import { zzzCalculatorWithEntries } from '@zenless-optimizer/zzz/formula'
import { buildCalculatorEntries } from '@zenless-optimizer/zzz/solver/buildStatsUtils'
import yeDiscs from '@zenless-optimizer/zzz/solver/ye-shunguang-entry-rotation-discs.json'
import {
  getCharacterEffectiveStats,
  getCharacterSubstatWeights,
} from '@zenless-optimizer/zzz/util'
import { buildOptimizerDiscPools } from '../Optimize/optimizerPools'
import { runOptimizerHeadless } from '../Optimize/optimizerSolver'
import { zeroCost } from './costs'
import { createMinMaxEvaluator } from './optimizer'
import type { MinMaxSetup } from './planner'
import { planMinMax } from './planner'

const YE = 'YeShunguang' as CharacterKey
const SUNNA = 'Sunna' as CharacterKey
const ZHAO = 'Zhao' as CharacterKey
const WENGINE = 'CloudcleaveRadiance'

const ROTATION = [
  'BasicAttackEnlightenedMindSunderlight_0_dmg',
  'BasicAttackEnlightenedMindSunderlight_1_dmg',
]

function mockCharacter(
  key: CharacterKey,
  wengineKey = '',
  mindscape = 0
): ICachedCharacter {
  return {
    key,
    level: 60,
    promotion: 5,
    basic: 10,
    dodge: 9,
    special: 10,
    chain: 10,
    assist: 10,
    core: 6,
    mindscape,
    wengineKey,
    wenginePhase: 5,
    equippedDiscs: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' },
  } as unknown as ICachedCharacter
}

function makeDatabase(): ZzzDatabase {
  return new ZzzDatabase(1, createTestDBStorage('zzz'))
}

function makeTeam(_database: ZzzDatabase): Team {
  return {
    teammates: [
      { characterKey: YE },
      { characterKey: SUNNA },
      { characterKey: ZHAO },
    ],
    frames: [
      {
        tag: {
          rotation: ROTATION.map((name) => ({ sheet: YE, name })),
          comboType: 'advanced',
          comboStateJson: JSON.stringify({ version: '1.0', values: {} }),
        },
        multiplier: 1,
        critMode: 'avg',
        bonusStats: [],
        conditionals: [],
        enemyStats: [],
      },
    ],
    enemyLvl: 80,
    enemyDef: 953,
    enemyStunMultiplier: 150,
  } as Team
}

function buildCalc(
  database: ZzzDatabase,
  character: ICachedCharacter,
  team: Team
) {
  for (const disc of yeDiscs.discs) {
    const { id, ...data } = disc
    database.discs.set(id, { ...data, id } as never)
  }
  const discs = Object.fromEntries(
    yeDiscs.discs.map((disc) => [
      disc.slotKey,
      database.discs.get(disc.id) ?? undefined,
    ])
  ) as Record<DiscSlotKey, ICachedDisc | undefined>
  const getTeammateChar = (key: CharacterKey) =>
    key === SUNNA
      ? mockCharacter(key, 'Thoughtbop', 6)
      : key === ZHAO
        ? mockCharacter(key, 'HalfSugarBunny')
        : undefined
  return zzzCalculatorWithEntries(
    buildCalculatorEntries(
      character,
      discs,
      team,
      getTeammateChar,
      (id) => database.discs.get(id) ?? undefined
    )
  )
}

const mainStats: Record<(typeof allDiscSlotKeys)[number], string> = {
  '1': 'hp',
  '2': 'atk',
  '3': 'def',
  '4': 'crit_',
  '5': 'atk_',
  '6': 'atk_',
}

function makeDisc(
  slotKey: (typeof allDiscSlotKeys)[number],
  uid: number,
  overrides: Partial<ICachedDisc> = {}
): ICachedDisc {
  return {
    id: `disc-${uid}`,
    setKey: 'WoodpeckerElectro',
    slotKey,
    rarity: 'S',
    level: 0,
    mainStatKey: mainStats[slotKey] as ICachedDisc['mainStatKey'],
    substats: [
      { key: 'crit_', upgrades: 1 },
      { key: 'crit_dmg_', upgrades: 1 },
      { key: 'atk_', upgrades: 1 },
      { key: 'def_', upgrades: 1 },
    ],
    location: '',
    lock: false,
    trash: false,
    uid,
    ...overrides,
  }
}

function makeSetup(): MinMaxSetup {
  return {
    characterKey: YE,
    allowOtherCharacters: true,
    useCharacterPriority: false,
    customSortOrder: [],
    tuningEnabled: false,
    weakSlotTargeting: false,
    slotMainStats: {},
    setFilter2: [],
    setFilter4: [],
    statFilters: [],
    wengineKey: WENGINE,
    maxBuildsToShow: 10,
    effectiveStats: getCharacterEffectiveStats(YE),
    weights: getCharacterSubstatWeights(YE),
    preferredMainStats: {},
  }
}

describe('Min-Max optimizer-backed evaluation', () => {
  it('uses the same Potentially Best Discs selection as the Optimize page and re-evaluates after a revealed roll', async () => {
    const character = mockCharacter(YE, WENGINE)
    const database = makeDatabase()
    const team = makeTeam(database)
    const target: TargetTag = team.frames[0]!.tag!
    const calc = buildCalc(database, character, team)
    const setup = makeSetup()

    const slot1A = makeDisc('1', 101)
    const slot1B = makeDisc('1', 102)
    const otherSlots = allDiscSlotKeys
      .filter((slotKey) => slotKey !== '1')
      .map((slotKey, index) => makeDisc(slotKey, 200 + index))
    const discs = [slot1A, slot1B, ...otherSlots]

    const evaluate = createMinMaxEvaluator({
      calc,
      team,
      target,
      wenginePhase: character.wenginePhase as PhaseKey,
    })

    // Same filtering + Potentially Best Discs boost as the Optimize page.
    const pools = buildOptimizerDiscPools({
      discs,
      effectiveStats: [...setup.effectiveStats],
      weights: setup.weights,
      usePotentialBest: true,
      filter: {
        levelLow: 0,
        levelHigh: discMaxLevel['S'],
        useEquipped: true,
        useCharacterPriority: false,
        slot4: [],
        slot5: [],
        slot6: [],
        characterKey: YE,
        customSortOrder: [],
      },
    })
    const direct = await runOptimizerHeadless({
      characterKey: YE,
      calc,
      team,
      target,
      statFilters: [],
      setFilter2: [],
      setFilter4: [],
      wengineKeys: [WENGINE as never],
      wenginePhase: character.wenginePhase as PhaseKey,
      discsBySlot: pools.discsBySlot,
      limit: 10,
    })
    const directTop = direct.builds[0]
    expect(directTop).toBeDefined()
    expect(Number.isFinite(directTop!.value)).toBe(true)
    const directSelection = directTop!.discs['1']?.uid
    expect(directSelection).toBeDefined()

    const firstPlan = await planMinMax({
      setup,
      discs,
      balances: { ...zeroCost(), discExp: 1_000_000, credits: 1_000_000 },
      evaluate,
    })
    expect(firstPlan.selectionMissing).toBe(false)
    const firstSelectedUid = firstPlan.slots.find(
      (slot) => slot.slotKey === '1'
    )?.source.uid
    expect(firstSelectedUid).toBe(directSelection)

    // Reveal a roll on the selected slot-1 disc: level +3 with one extra bad
    // roll lowers its max potential. Re-evaluating must pick the other disc,
    // matching the Optimize page pipeline on the updated pool.
    const updatedDiscs = discs.map((disc) => {
      if (disc.uid !== firstSelectedUid) return disc
      return {
        ...disc,
        level: 3,
        substats: disc.substats.map((sub) =>
          sub.key === 'def_' ? { ...sub, upgrades: 2 } : sub
        ),
      }
    })
    const updatedPools = buildOptimizerDiscPools({
      discs: updatedDiscs,
      effectiveStats: [...setup.effectiveStats],
      weights: setup.weights,
      usePotentialBest: true,
      filter: {
        levelLow: 0,
        levelHigh: discMaxLevel['S'],
        useEquipped: true,
        useCharacterPriority: false,
        slot4: [],
        slot5: [],
        slot6: [],
        characterKey: YE,
        customSortOrder: [],
      },
    })
    const updatedDirect = await runOptimizerHeadless({
      characterKey: YE,
      calc,
      team,
      target,
      statFilters: [],
      setFilter2: [],
      setFilter4: [],
      wengineKeys: [WENGINE as never],
      wenginePhase: character.wenginePhase as PhaseKey,
      discsBySlot: updatedPools.discsBySlot,
      limit: 10,
    })
    const updatedDirectSelection = updatedDirect.builds[0]?.discs['1']?.uid
    expect(updatedDirectSelection).toBeDefined()
    expect(updatedDirectSelection).not.toBe(firstSelectedUid)

    const secondPlan = await planMinMax({
      setup,
      discs: updatedDiscs,
      balances: { ...zeroCost(), discExp: 1_000_000, credits: 1_000_000 },
      evaluate,
    })
    const secondSelectedUid = secondPlan.slots.find(
      (slot) => slot.slotKey === '1'
    )?.source.uid
    expect(secondSelectedUid).toBe(updatedDirectSelection)
    expect(secondSelectedUid).not.toBe(firstSelectedUid)
  })
})
