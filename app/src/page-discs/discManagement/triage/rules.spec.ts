import { createTestDBStorage } from '@zenless-optimizer/common/database'
import {
  allCharacterKeys,
  allDiscSetKeys,
  allDiscSlotKeys,
} from '@zenless-optimizer/zzz/consts'
import type { IDiscTriage } from '@zenless-optimizer/zzz/db'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import {
  curatedFlexPatterns,
  makeFlexPatternKey,
} from '../../scoring/flexPatterns'
import type { TriageBuildContext } from './engine'
import { computeTriage, isConcentratedDisc } from './engine'

const allCuratedPatternKeys = curatedFlexPatterns.map((pattern) => pattern.key)

function testDatabase(): ZzzDatabase {
  return new ZzzDatabase(1, createTestDBStorage('zzz'))
}

function newDisc(
  database: ZzzDatabase,
  overrides: Partial<Parameters<ZzzDatabase['discs']['new']>[0]> = {}
) {
  return database.discs.new({
    setKey: allDiscSetKeys[0],
    slotKey: allDiscSlotKeys[0],
    rarity: 'S',
    level: 15,
    mainStatKey: 'hp',
    substats: [],
    location: '',
    lock: false,
    trash: false,
    ...overrides,
  })
}

function settings(database: ZzzDatabase, overrides: Partial<IDiscTriage> = {}) {
  return {
    ...database.discTriage.get(),
    setSlotKeep: 0,
    levelProtection: 0,
    concentrationKeep: false,
    disabledFlexPatterns: allCuratedPatternKeys,
    ...overrides,
  }
}

function lowScoreContext(char: string): TriageBuildContext {
  return {
    characterKey: char as (typeof allCharacterKeys)[number],
    filters: null,
    score: () => ({ currentScore: 0.1, maxPotential: 0.1 }),
  }
}

function onlyChar(char: string) {
  return allCharacterKeys.filter((key) => key !== char)
}

describe('triage rare patterns', () => {
  it('locks a disc that matches a curated rare pattern without build demand', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const disc = newDisc(database, {
      slotKey: '5',
      mainStatKey: 'fire_dmg_',
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'crit_dmg_', upgrades: 1 },
        { key: 'def', upgrades: 1 },
        { key: 'hp', upgrades: 1 },
      ],
    })
    const base = settings(database, {
      excludedCharacters: onlyChar(char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.8,
      discardMinLevel: 0,
      disabledFlexPatterns: [],
    })
    const [decision] = computeTriage(database.discs.values, base, database, [
      lowScoreContext(char),
    ])
    const expectedKey = makeFlexPatternKey('5', 'fire_dmg_', [
      'crit_',
      'crit_dmg_',
    ])
    expect(decision).toMatchObject({
      id: disc,
      bucket: 'lock',
      reason: 'rarePattern',
      flexPatternKey: expectedKey,
    })

    // Turning the pattern off restores the normal discard recommendation.
    const [off] = computeTriage(
      database.discs.values,
      { ...base, disabledFlexPatterns: [expectedKey] },
      database,
      [lowScoreContext(char)]
    )
    expect(off).toMatchObject({ bucket: 'discard' })
    expect(off?.flexPatternKey).toBeNull()
  })

  it('ignores an elemental main stat that mismatches the set 2p effect', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const substats = [
      { key: 'crit_' as const, upgrades: 1 },
      { key: 'crit_dmg_' as const, upgrades: 1 },
      { key: 'def' as const, upgrades: 1 },
      { key: 'hp' as const, upgrades: 1 },
    ]
    const mismatched = newDisc(database, {
      setKey: 'WutheringSalon',
      slotKey: '5',
      mainStatKey: 'fire_dmg_',
      substats,
    })
    const matched = newDisc(database, {
      setKey: 'InfernoMetal',
      slotKey: '5',
      mainStatKey: 'fire_dmg_',
      substats,
    })
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: onlyChar(char),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.8,
        discardMinLevel: 0,
        disabledFlexPatterns: [],
      }),
      database,
      [lowScoreContext(char)]
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(mismatched)).toMatchObject({ bucket: 'discard' })
    expect(byId.get(mismatched)?.flexPatternKey).toBeNull()
    expect(byId.get(matched)).toMatchObject({
      bucket: 'lock',
      reason: 'rarePattern',
      flexPatternKey: makeFlexPatternKey('5', 'fire_dmg_', [
        'crit_',
        'crit_dmg_',
      ]),
    })
  })

  it('requires a custom pattern 2p effect to match the set', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const substats = [
      { key: 'crit_', upgrades: 1 },
      { key: 'anomProf', upgrades: 1 },
      { key: 'def', upgrades: 1 },
      { key: 'hp', upgrades: 1 },
    ]
    const wind = newDisc(database, {
      setKey: 'WutheringSalon',
      slotKey: '4',
      mainStatKey: 'crit_dmg_',
      substats,
    })
    const other = newDisc(database, {
      setKey: 'AstralVoice',
      slotKey: '4',
      mainStatKey: 'crit_dmg_',
      substats,
    })
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: onlyChar(char),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.8,
        discardMinLevel: 0,
        customFlexPatterns: [
          {
            slotKey: '4',
            mainStatKey: 'crit_dmg_',
            requiredSubstats: ['crit_', 'anomProf'],
            twoPieceEffect: 'wind_dmg_',
          },
        ],
      }),
      database,
      [lowScoreContext(char)]
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    const expectedKey = makeFlexPatternKey(
      '4',
      'crit_dmg_',
      ['crit_', 'anomProf'],
      'wind_dmg_'
    )
    expect(byId.get(wind)).toMatchObject({
      bucket: 'lock',
      reason: 'rarePattern',
      flexPatternKey: expectedKey,
    })
    expect(byId.get(other)).toMatchObject({ bucket: 'discard' })
    expect(byId.get(other)?.flexPatternKey).toBeNull()
  })

  it('locks a disc that matches a user-created pattern', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const disc = newDisc(database, {
      slotKey: '4',
      mainStatKey: 'crit_dmg_',
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'anomProf', upgrades: 1 },
        { key: 'def', upgrades: 1 },
        { key: 'hp', upgrades: 1 },
      ],
    })
    const [decision] = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: onlyChar(char),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.8,
        discardMinLevel: 0,
        customFlexPatterns: [
          {
            slotKey: '4',
            mainStatKey: 'crit_dmg_',
            requiredSubstats: ['crit_', 'anomProf'],
          },
        ],
      }),
      database,
      [lowScoreContext(char)]
    )
    expect(decision).toMatchObject({
      id: disc,
      bucket: 'lock',
      reason: 'rarePattern',
      flexPatternKey: makeFlexPatternKey('4', 'crit_dmg_', [
        'crit_',
        'anomProf',
      ]),
    })
  })
})

describe('triage level protection and concentration', () => {
  it('protects pieces at or above the configured level', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const high = newDisc(database, { level: 15 })
    const low = newDisc(database, { level: 12 })
    const base = settings(database, {
      excludedCharacters: onlyChar(char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.8,
      discardMinLevel: 0,
      levelProtection: 15,
    })
    const byId = new Map(
      computeTriage(database.discs.values, base, database, [
        lowScoreContext(char),
      ]).map((d) => [d.id, d])
    )
    expect(byId.get(high)).toMatchObject({
      bucket: 'protected',
      reason: 'levelProtected',
    })
    expect(byId.get(low)).toMatchObject({ bucket: 'discard' })
  })

  it('keeps pieces with upgrade rolls concentrated in one stat', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const concentrated = newDisc(database, {
      substats: [
        { key: 'crit_', upgrades: 4 },
        { key: 'def', upgrades: 1 },
        { key: 'hp_', upgrades: 1 },
        { key: 'atk', upgrades: 1 },
      ],
    })
    const spread = newDisc(database, {
      substats: [
        { key: 'crit_', upgrades: 2 },
        { key: 'def_', upgrades: 2 },
        { key: 'hp_', upgrades: 2 },
        { key: 'atk', upgrades: 1 },
      ],
    })
    expect(isConcentratedDisc(database.discs.get(concentrated)!)).toBe(true)
    expect(isConcentratedDisc(database.discs.get(spread)!)).toBe(false)

    const base = settings(database, {
      excludedCharacters: onlyChar(char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.8,
      discardMinLevel: 0,
      concentrationKeep: true,
    })
    const byId = new Map(
      computeTriage(database.discs.values, base, database, [
        lowScoreContext(char),
      ]).map((d) => [d.id, d])
    )
    expect(byId.get(concentrated)).toMatchObject({
      bucket: 'protected',
      reason: 'concentrationKeep',
    })
    expect(byId.get(spread)).toMatchObject({ bucket: 'discard' })
  })
})

describe('triage set and slot floor', () => {
  it('promotes the best at-risk pieces to protected up to the floor', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const best = newDisc(database, {
      setKey: allDiscSetKeys[0],
      slotKey: '3',
      mainStatKey: 'def',
    })
    const other = newDisc(database, {
      setKey: allDiscSetKeys[0],
      slotKey: '3',
      mainStatKey: 'def',
    })
    const otherSet = newDisc(database, {
      setKey: allDiscSetKeys[1],
      slotKey: '3',
      mainStatKey: 'def',
    })
    const base = settings(database, {
      excludedCharacters: onlyChar(char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.8,
      discardMinLevel: 0,
      setSlotKeep: 1,
    })
    const byId = new Map(
      computeTriage(database.discs.values, base, database, [
        {
          characterKey: char,
          filters: null,
          score: (disc) =>
            disc.id === best
              ? { currentScore: 0.3, maxPotential: 0.3 }
              : { currentScore: 0.1, maxPotential: 0.1 },
        },
      ]).map((d) => [d.id, d])
    )
    expect(byId.get(best)).toMatchObject({
      bucket: 'protected',
      reason: 'setSlotFloor',
    })
    expect(byId.get(other)).toMatchObject({ bucket: 'discard' })
    expect(byId.get(otherSet)).toMatchObject({
      bucket: 'protected',
      reason: 'setSlotFloor',
    })

    // Floor off: every disc is discarded again.
    const off = computeTriage(
      database.discs.values,
      { ...base, setSlotKeep: 0 },
      database,
      [
        {
          characterKey: char,
          filters: null,
          score: () => ({ currentScore: 0.1, maxPotential: 0.1 }),
        },
      ]
    )
    expect(off.every((d) => d.bucket === 'discard')).toBe(true)
  })

  it('prefers an already locked piece when the floor fills', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const locked = newDisc(database, {
      setKey: allDiscSetKeys[0],
      slotKey: '3',
      mainStatKey: 'def',
      lock: true,
    })
    const unlocked = newDisc(database, {
      setKey: allDiscSetKeys[0],
      slotKey: '3',
      mainStatKey: 'def',
    })
    const base = settings(database, {
      excludedCharacters: onlyChar(char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.8,
      discardMinLevel: 0,
      protectLocked: false,
      sendUnlock: true,
      unlockThreshold: 0.8,
      setSlotKeep: 1,
    })
    const byId = new Map(
      computeTriage(database.discs.values, base, database, [
        {
          characterKey: char,
          filters: null,
          score: () => ({ currentScore: 0.1, maxPotential: 0.1 }),
        },
      ]).map((d) => [d.id, d])
    )
    expect(byId.get(locked)).toMatchObject({
      bucket: 'protected',
      reason: 'setSlotFloor',
    })
    expect(byId.get(unlocked)).toMatchObject({ bucket: 'discard' })
  })
})
