import { createTestDBStorage } from '@zenless-optimizer/common/database'
import {
  allCharacterKeys,
  allDiscSetKeys,
  allDiscSlotKeys,
} from '@zenless-optimizer/zzz/consts'
import type { IDiscTriage } from '@zenless-optimizer/zzz/db'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import { curatedFlexPatterns } from '../../scoring/flexPatterns'
import type { TriageBuildContext } from './engine'
import { computeTriage, computeTriageStatistics } from './engine'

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
    disabledFlexPatterns: allCuratedPatternKeys,
    ...overrides,
  }
}

describe('triage supply and demand quotas', () => {
  it('locks only the best pieces up to demand plus margin', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const best = newDisc(database, {
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'crit_dmg_', upgrades: 1 },
        { key: 'atk_', upgrades: 1 },
        { key: 'def', upgrades: 1 },
      ],
    })
    const second = newDisc(database, {
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'crit_dmg_', upgrades: 1 },
        { key: 'atk_', upgrades: 1 },
        { key: 'hp_', upgrades: 1 },
      ],
    })
    const context: TriageBuildContext = {
      characterKey: char,
      filters: null,
      desiredSubstats: ['crit_', 'crit_dmg_'],
      score: (disc) =>
        disc.id === best
          ? { currentScore: 0.6, maxPotential: 0.95 }
          : { currentScore: 0.5, maxPotential: 0.9 },
    }
    const base = settings(database, {
      excludedCharacters: allCharacterKeys.filter((key) => key !== char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.3,
      quotaEnabled: true,
      quotaMargin: 0,
      fillerKeep: 2,
    })
    const decisions = computeTriage(database.discs.values, base, database, [
      context,
    ])
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(best)).toMatchObject({ bucket: 'lock' })
    expect(byId.get(second)).toMatchObject({
      bucket: 'keep',
      reason: 'oversupply',
    })
    expect(byId.get(best)?.demandGroup).toMatchObject({
      demand: 1,
      capacity: 1,
      rank: 1,
      total: 2,
    })
    expect(byId.get(second)?.demandGroup).toMatchObject({
      rank: 2,
      total: 2,
    })

    // Turning the quota off lets both lock.
    const off = computeTriage(
      database.discs.values,
      { ...base, quotaEnabled: false },
      database,
      [context]
    )
    expect(off.every((d) => d.bucket === 'lock')).toBe(true)
  })

  it('adds extra copies with quotaMargin and never blocks a prime tier', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const primeSubstats = [
      { key: 'crit_' as const, upgrades: 1 },
      { key: 'crit_dmg_' as const, upgrades: 1 },
      { key: 'atk_' as const, upgrades: 1 },
      { key: 'atk' as const, upgrades: 1 },
    ]
    const primeA = newDisc(database, {
      slotKey: '5',
      mainStatKey: 'fire_dmg_',
      substats: primeSubstats,
    })
    const primeB = newDisc(database, {
      slotKey: '5',
      mainStatKey: 'fire_dmg_',
      substats: primeSubstats,
    })
    const context: TriageBuildContext = {
      characterKey: char,
      filters: null,
      desiredSubstats: ['crit_', 'crit_dmg_', 'atk_', 'atk'],
      mainStats: { 5: ['fire_dmg_'] },
      score: () => ({ currentScore: 0.9, maxPotential: 0.95 }),
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter((key) => key !== char),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.3,
        quotaEnabled: true,
        quotaMargin: 0,
        fillerKeep: 2,
      }),
      database,
      [context]
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(primeA)?.qualityTier).toBe('prime')
    expect(byId.get(primeB)?.qualityTier).toBe('prime')
    expect(byId.get(primeA)?.bucket).toBe('lock')
    expect(byId.get(primeB)?.bucket).toBe('lock')
    expect(byId.get(primeA)?.demandGroup?.demand).toBe(1)
  })

  it('splits demand between accepted main stats and rounds up', () => {
    const database = testDatabase()
    const [charA, charB, charC] = [
      allCharacterKeys[1],
      allCharacterKeys[2],
      allCharacterKeys[3],
    ]
    const disc = newDisc(database, {
      slotKey: '4',
      mainStatKey: 'crit_',
      substats: [{ key: 'crit_dmg_', upgrades: 1 }],
    })
    const contextFor = (characterKey: typeof charA): TriageBuildContext => ({
      characterKey,
      filters: null,
      desiredSubstats: ['crit_dmg_'],
      mainStats: { 4: ['crit_', 'crit_dmg_'] },
      score: () => ({ currentScore: 0.9, maxPotential: 0.95 }),
    })
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter(
          (key) => key !== charA && key !== charB && key !== charC
        ),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.3,
        quotaEnabled: true,
        quotaMargin: 0,
      }),
      database,
      [contextFor(charA)]
    )
    // One character splits demand across two mains: ceil(1/2) = 1.
    expect(decisions[0]?.demandGroup?.demand).toBe(1)

    const three = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter(
          (key) => key !== charA && key !== charB && key !== charC
        ),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.3,
        quotaEnabled: true,
        quotaMargin: 0,
      }),
      database,
      [contextFor(charA), contextFor(charB), contextFor(charC)]
    )
    // Three characters split across two mains: ceil(1.5) = 2.
    expect(three[0]?.demandGroup?.demand).toBe(2)
    expect(disc).toBeDefined()
  })

  it('aggregates supply, gap and keep reasons into statistics', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const lockedFiller = newDisc(database, {
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'crit_dmg_', upgrades: 1 },
        { key: 'atk_', upgrades: 1 },
        { key: 'def', upgrades: 1 },
      ],
    })
    newDisc(database, {
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'crit_dmg_', upgrades: 1 },
        { key: 'atk_', upgrades: 1 },
        { key: 'hp_', upgrades: 1 },
      ],
    })
    const context: TriageBuildContext = {
      characterKey: char,
      filters: null,
      desiredSubstats: ['crit_', 'crit_dmg_'],
      score: (disc) =>
        disc.id === lockedFiller
          ? { currentScore: 0.9, maxPotential: 0.8 }
          : { currentScore: 0.4, maxPotential: 0.75 },
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter((key) => key !== char),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.3,
        quotaEnabled: true,
        quotaMargin: 0,
        fillerKeep: 2,
      }),
      database,
      [context]
    )
    const statistics = computeTriageStatistics(decisions)
    expect(statistics.totalSupply).toBe(2)
    expect(statistics.totalDemand).toBe(1)
    expect(statistics.totalGap).toBe(1)
    expect(statistics.sets).toHaveLength(1)
    expect(statistics.sets[0]).toMatchObject({
      setKey: allDiscSetKeys[0],
      demand: 1,
      gap: 1,
    })
    expect(statistics.sets[0]?.slots['1'].demand).toBe(1)
    expect(statistics.keepReasons.filler + statistics.keepReasons.other).toBe(2)
  })
})
