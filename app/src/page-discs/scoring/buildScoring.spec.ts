import { createTestDBStorage } from '@zenless-optimizer/common/database'
import { objKeyMap } from '@zenless-optimizer/common/util'
import type {
  CharacterKey,
  DiscMainStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allDiscSetKeys,
  allDiscSlotKeys,
  discSlotToMainStatKeys,
} from '@zenless-optimizer/zzz/consts'
import type { DiscIds, ICachedDisc } from '@zenless-optimizer/zzz/db'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import { BuildSource, type SavedBuild } from '@zenless-optimizer/zzz/zood'
import {
  checkBuildDiscFilter,
  createBuildTriageScorer,
  createBuildTriageScorers,
  parseBuildFilters,
  prepareBuildScoring,
} from './buildScoring'
import {
  getMergedEffectiveStats,
  getMergedSubstatWeights,
} from './statWeightUtils'

const charKey: CharacterKey = 'Sunbringer'
const otherChar: CharacterKey = 'Lycaon'
const targetSheet = 'Sunbringer'
const targetName = 'BasicAttackThornbreak_0_dmg'

function makeDiscIds(discId: string): DiscIds {
  return objKeyMap(allDiscSlotKeys, (slot) =>
    slot === '1' ? discId : undefined
  ) as DiscIds
}

function setupDatabase() {
  const database = new ZzzDatabase(1, createTestDBStorage('zzz'))
  database.chars.getOrCreate(charKey)
  const discId = database.discs.new({
    setKey: allDiscSetKeys[0],
    slotKey: '1',
    rarity: 'S',
    level: 15,
    mainStatKey: 'hp',
    substats: [
      { key: 'def_', upgrades: 2 },
      { key: 'crit_', upgrades: 2 },
      { key: 'crit_dmg_', upgrades: 2 },
      { key: 'atk_', upgrades: 1 },
    ],
    location: charKey,
    lock: false,
    trash: false,
  })
  return { database, discId, discIds: makeDiscIds(discId) }
}

function optimizerBuild(
  discIds: DiscIds,
  overrides: Partial<SavedBuild> = {}
): SavedBuild {
  return {
    name: 'sanbringa basic',
    source: BuildSource.Optimizer,
    characterKey: charKey,
    discIds,
    charSetup: {
      level: 60,
      promotion: 5,
      mindscape: 0,
      core: 6,
      dodge: 11,
      basic: 11,
      chain: 11,
      special: 11,
      assist: 11,
    },
    wengineSetup: { wengineKey: '', wenginePhase: 1 },
    optimizerSettings: {
      levelLow: 15,
      levelHigh: 15,
      setFilter2: [allDiscSetKeys[0]],
      setFilter4: [],
      slot4: ['crit_'],
      slot5: [],
      slot6: [],
      useEquipped: false,
    },
    teamSnapshot: {
      teammates: [{ characterKey: charKey }],
      frames: [
        {
          tag: { sheet: targetSheet, name: targetName },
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
    },
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

describe('parseBuildFilters', () => {
  it('defaults to the optimizer defaults and filters invalid values', () => {
    expect(parseBuildFilters(undefined)).toBeNull()
    expect(parseBuildFilters({})).toEqual({
      levelLow: 15,
      levelHigh: 15,
      allowedSets: [],
      slotMainStats: { 4: [], 5: [], 6: [] },
      useEquipped: false,
    })

    const setA = allDiscSetKeys[0]
    const setB = allDiscSetKeys[2]
    const parsed = parseBuildFilters({
      levelLow: 15,
      levelHigh: 3,
      setFilter2: [setA, 'NotASet'],
      setFilter4: [setB, setA],
      slot4: ['crit_', 'not_a_main'],
      slot5: [],
      slot6: [],
      useEquipped: true,
    })
    expect(parsed).toEqual({
      levelLow: 3,
      levelHigh: 15,
      allowedSets: [setA, setB],
      slotMainStats: { 4: ['crit_'], 5: [], 6: [] },
      useEquipped: true,
    })
  })
})

describe('checkBuildDiscFilter', () => {
  const setA = allDiscSetKeys[0]
  const setB = allDiscSetKeys[1]
  const filters = parseBuildFilters({
    levelLow: 10,
    levelHigh: 15,
    setFilter2: [setA],
    slot4: ['crit_'],
    useEquipped: false,
  })
  if (!filters) throw new Error('filters should parse')
  const nonCritSlot4Main = discSlotToMainStatKeys['4'].find(
    (key) => key !== 'crit_'
  )
  if (!nonCritSlot4Main)
    throw new Error('slot 4 should allow another main stat')

  function disc(overrides: Partial<ICachedDisc> = {}): ICachedDisc {
    return {
      id: 'disc',
      setKey: setA,
      slotKey: '1',
      rarity: 'S',
      level: 15,
      mainStatKey: 'hp',
      substats: [],
      location: '',
      lock: false,
      trash: false,
      ...overrides,
    }
  }

  it('accepts discs inside the build pool', () => {
    expect(checkBuildDiscFilter(disc(), filters, charKey)).toBeNull()
    expect(
      checkBuildDiscFilter(disc({ location: charKey }), filters, charKey)
    ).toBeNull()
    expect(
      checkBuildDiscFilter(
        disc({ slotKey: '4', mainStatKey: 'crit_' }),
        filters,
        charKey
      )
    ).toBeNull()
  })

  it('reports each filter violation', () => {
    expect(checkBuildDiscFilter(disc({ level: 9 }), filters, charKey)).toBe(
      'buildLevelFiltered'
    )
    expect(checkBuildDiscFilter(disc({ setKey: setB }), filters, charKey)).toBe(
      'buildSetFiltered'
    )
    expect(
      checkBuildDiscFilter(
        disc({
          slotKey: '4',
          mainStatKey: nonCritSlot4Main as DiscMainStatKey,
        }),
        filters,
        charKey
      )
    ).toBe('buildMainStatFiltered')
    expect(
      checkBuildDiscFilter(disc({ location: otherChar }), filters, charKey)
    ).toBe('buildEquippedFiltered')
  })

  it('allows equipped discs when the build enables useEquipped', () => {
    const withEquipped = { ...filters, useEquipped: true }
    expect(
      checkBuildDiscFilter(disc({ location: otherChar }), withEquipped, charKey)
    ).toBeNull()
  })
})

describe('prepareBuildScoring', () => {
  it('derives substat weights from the build target and parses filters', () => {
    const { database, discIds } = setupDatabase()
    database.chars.set(charKey, {
      builds: [optimizerBuild(discIds)],
    })

    const prepared = prepareBuildScoring(database, {
      characterKey: charKey,
      buildName: 'sanbringa basic',
    })
    expect(prepared).not.toBeNull()
    if (!prepared) return
    expect(prepared.usedDefaultWeights).toBe(false)
    expect(prepared.metric).toBe('dmg')
    expect(prepared.targetLabel).toContain(targetName)
    expect(prepared.weights.def_).toBeGreaterThan(0)
    expect(prepared.weights.crit_).toBeGreaterThan(0)
    expect(prepared.weights.crit_dmg_).toBeGreaterThan(0)
    const weightValues = Object.values(prepared.weights).filter(
      (value): value is number => typeof value === 'number'
    )
    expect(Math.max(...weightValues)).toBeCloseTo(1.5, 5)
    expect(prepared.filters).toEqual({
      levelLow: 15,
      levelHigh: 15,
      allowedSets: [allDiscSetKeys[0]],
      slotMainStats: { 4: ['crit_'], 5: [], 6: [] },
      useEquipped: false,
    })

    const scorer = createBuildTriageScorer(database, {
      characterKey: charKey,
      buildName: 'sanbringa basic',
    })
    expect(scorer).not.toBeNull()
    if (!scorer) return
    expect(scorer.filters).toEqual(prepared.filters)
    const sample = database.discs.get(prepared.build.discIds['1'] ?? '')
    expect(sample).toBeDefined()
    if (!sample) return
    const scored = scorer.score(sample)
    expect(scored.currentScore).toBeGreaterThan(0)
    expect(scored.maxPotential).toBeGreaterThanOrEqual(scored.currentScore)
  })

  it('falls back to character default weights when the build has no target', () => {
    const { database, discIds } = setupDatabase()
    const charBuild: SavedBuild = {
      name: 'character tab build',
      source: BuildSource.Character,
      characterKey: charKey,
      discIds,
      charSetup: {
        level: 60,
        promotion: 6,
        mindscape: 0,
        core: 6,
        dodge: 11,
        basic: 11,
        chain: 11,
        special: 11,
        assist: 11,
      },
      createdAt: 1,
      updatedAt: 1,
    }
    database.chars.set(charKey, { builds: [charBuild] })

    const prepared = prepareBuildScoring(database, {
      characterKey: charKey,
      buildName: 'character tab build',
    })
    expect(prepared).not.toBeNull()
    if (!prepared) return
    expect(prepared.usedDefaultWeights).toBe(true)
    expect(prepared.targetLabel).toBeNull()
    expect(prepared.filters).toBeNull()
    expect(prepared.weights).toEqual(getMergedSubstatWeights(charKey, database))
    expect(prepared.effectiveStats).toEqual(
      getMergedEffectiveStats(charKey, database)
    )
  })

  it('returns null when the selected build no longer exists', () => {
    const { database, discIds } = setupDatabase()
    database.chars.set(charKey, { builds: [optimizerBuild(discIds)] })
    expect(
      prepareBuildScoring(database, {
        characterKey: charKey,
        buildName: 'missing',
      })
    ).toBeNull()
  })

  it('prepares every existing build target per character', () => {
    const { database, discIds } = setupDatabase()
    database.chars.set(charKey, {
      builds: [
        optimizerBuild(discIds),
        optimizerBuild(discIds, { name: 'alt build' }),
      ],
    })
    const scorers = createBuildTriageScorers(database, {
      [charKey]: ['sanbringa basic', 'alt build', 'missing'],
      [otherChar]: ['missing'],
    })
    expect(scorers.map((scorer) => scorer.characterKey)).toEqual([
      charKey,
      charKey,
    ])
    expect(scorers.map((scorer) => scorer.prepared.build.name)).toEqual([
      'sanbringa basic',
      'alt build',
    ])
  })

  it('supports combo targets and reports the hit count', () => {
    const { database, discIds } = setupDatabase()
    database.chars.set(charKey, {
      builds: [
        optimizerBuild(discIds, {
          name: 'combo build',
          teamSnapshot: {
            teammates: [{ characterKey: charKey }],
            frames: [
              {
                tag: {
                  rotation: [
                    { sheet: targetSheet, name: targetName },
                    { sheet: targetSheet, name: targetName },
                  ],
                  comboType: 'simple',
                  comboKind: 'dmg',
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
          },
        }),
      ],
    })

    const prepared = prepareBuildScoring(database, {
      characterKey: charKey,
      buildName: 'combo build',
    })
    expect(prepared).not.toBeNull()
    if (!prepared) return
    expect(prepared.usedDefaultWeights).toBe(false)
    expect(prepared.targetLabel).toBe('2 hits (dmg)')
    expect(prepared.metric).toBe('dmg')
    expect(prepared.weights.def_).toBeGreaterThan(0)
  })

  it('labels daze targets as daze', () => {
    const { database, discIds } = setupDatabase()
    database.chars.set(charKey, {
      builds: [
        optimizerBuild(discIds, {
          name: 'daze build',
          teamSnapshot: {
            teammates: [{ characterKey: charKey }],
            frames: [
              {
                tag: {
                  sheet: targetSheet,
                  name: 'BasicAttackThornbreak_0_daze',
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
          },
        }),
      ],
    })

    const prepared = prepareBuildScoring(database, {
      characterKey: charKey,
      buildName: 'daze build',
    })
    expect(prepared).not.toBeNull()
    expect(prepared?.metric).toBe('daze')
    expect(prepared?.targetLabel).toBe(
      `${targetSheet}.BasicAttackThornbreak_0_daze`
    )
  })
})
