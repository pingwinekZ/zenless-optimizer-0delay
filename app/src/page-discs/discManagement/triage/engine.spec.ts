import { createTestDBStorage } from '@zenless-optimizer/common/database'
import {
  allCharacterKeys,
  allDiscSetKeys,
  allDiscSlotKeys,
} from '@zenless-optimizer/zzz/consts'
import type { IDiscTriage } from '@zenless-optimizer/zzz/db'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import { parseBuildFilters } from '../../scoring/buildScoring'
import { curatedFlexPatterns } from '../../scoring/flexPatterns'
import type { TriageBuildContext } from './engine'
import { computeTriage } from './engine'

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
    // Substat-free at max level scores 0 on both current and potential, which
    // lets the tests pin the threshold branches.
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
    // These tests pin threshold behaviour; quota, floor and rare patterns are
    // covered separately.
    setSlotKeep: 0,
    disabledFlexPatterns: allCuratedPatternKeys,
    ...overrides,
  }
}

describe('computeTriage', () => {
  it('ignores A and B rank discs', () => {
    const database = testDatabase()
    newDisc(database)
    newDisc(database, { rarity: 'A' })
    newDisc(database, { rarity: 'B' })
    const decisions = computeTriage(
      database.discs.values,
      settings(database),
      database
    )
    expect(decisions).toHaveLength(1)
    expect(decisions[0].disc.rarity).toBe('S')
  })

  it('locks unlocked discs above the thresholds and leaves locked ones alone', () => {
    const database = testDatabase()
    const unlocked = newDisc(database)
    const locked = newDisc(database, { lock: true })
    const decisions = computeTriage(
      database.discs.values,
      settings(database, { keepThreshold: 0, lockCurrentThreshold: 0 }),
      database
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(unlocked)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
    })
    expect(byId.get(locked)).toMatchObject({
      bucket: 'keep',
      reason: 'alreadyLocked',
    })
  })

  it('protects equipped discs when skip-equipped scoring is enabled', () => {
    const database = testDatabase()
    const equipped = newDisc(database, {
      location: allCharacterKeys[0],
    })
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        keepThreshold: 1,
        lockCurrentThreshold: 1,
        discardThreshold: 1,
      }),
      database
    )
    expect(decisions[0]).toMatchObject({
      id: equipped,
      bucket: 'protected',
      reason: 'equipped',
    })
  })

  it('never marks equipped discs as discarded when they participate in scoring', () => {
    const database = testDatabase()
    const equipped = newDisc(database, {
      location: allCharacterKeys[0],
    })
    const base = settings(database, {
      protectEquipped: false,
      keepThreshold: 1,
      lockCurrentThreshold: 1,
      discardThreshold: 1,
      discardMinLevel: 0,
    })
    const [low] = computeTriage(database.discs.values, base, database)
    expect(low).toMatchObject({
      id: equipped,
      bucket: 'keep',
      reason: 'equippedProtected',
    })

    const [high] = computeTriage(
      database.discs.values,
      { ...base, keepThreshold: 0 },
      database
    )
    expect(high).toMatchObject({
      id: equipped,
      bucket: 'lock',
      reason: 'maxPotential',
    })
  })

  it('marks low discs as discarded and respects the lock and level guards', () => {
    const database = testDatabase()
    const unlocked = newDisc(database)
    const locked = newDisc(database, { lock: true })
    const lowLevel = newDisc(database, { level: 5 })
    const base = settings(database, {
      keepThreshold: 1,
      lockCurrentThreshold: 1,
      discardThreshold: 1,
      discardMinLevel: 10,
    })
    const byId = (s: IDiscTriage) =>
      new Map(
        computeTriage(database.discs.values, s, database).map((d) => [d.id, d])
      )
    const first = byId(base)
    expect(first.get(unlocked)).toMatchObject({
      bucket: 'discard',
      reason: 'belowDiscardThreshold',
    })
    expect(first.get(locked)).toMatchObject({
      bucket: 'keep',
      reason: 'lockedProtected',
    })
    expect(first.get(lowLevel)).toMatchObject({
      bucket: 'keep',
      reason: 'keepAboveThreshold',
    })

    // Dropping the lock guard lets the locked disc be discarded; the command
    // builder then unlocks it first.
    const unprotected = byId({ ...base, protectLocked: false })
    expect(unprotected.get(locked)).toMatchObject({ bucket: 'discard' })
  })

  it('leaves already-discarded discs alone', () => {
    const database = testDatabase()
    const trash = newDisc(database, { trash: true })
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        keepThreshold: 1,
        lockCurrentThreshold: 1,
        discardThreshold: 1,
      }),
      database
    )
    expect(decisions[0]).toMatchObject({
      id: trash,
      bucket: 'keep',
      reason: 'alreadyDiscarded',
    })
  })

  it('unlocks low locked discs only when enabled', () => {
    const database = testDatabase()
    const locked = newDisc(database, { lock: true })
    const unlocked = newDisc(database)
    const base = settings(database, {
      keepThreshold: 1,
      lockCurrentThreshold: 1,
      discardThreshold: 0,
      unlockThreshold: 1,
      sendUnlock: false,
    })
    const byId = (s: IDiscTriage) =>
      new Map(
        computeTriage(database.discs.values, s, database).map((d) => [d.id, d])
      )
    expect(byId(base).get(locked)?.bucket).toBe('keep')
    const on = byId({ ...base, sendUnlock: true })
    expect(on.get(locked)).toMatchObject({
      bucket: 'unlock',
      reason: 'unlockSuggested',
    })
    expect(on.get(unlocked)).toMatchObject({
      bucket: 'keep',
      reason: 'alreadyUnlocked',
    })
  })

  it('prefers unlock over locked-discard protection below both thresholds', () => {
    const database = testDatabase()
    const locked = newDisc(database, { lock: true })
    const base = settings(database, {
      keepThreshold: 1,
      lockCurrentThreshold: 1,
      discardThreshold: 0.5,
      unlockThreshold: 0.5,
      discardMinLevel: 0,
      protectLocked: true,
      sendUnlock: true,
    })
    const [unlocked] = computeTriage(database.discs.values, base, database)
    expect(unlocked).toMatchObject({
      id: locked,
      bucket: 'unlock',
      reason: 'unlockSuggested',
    })

    // Without the unlock rule the locked disc stays protected from discarding.
    const [off] = computeTriage(
      database.discs.values,
      { ...base, sendUnlock: false },
      database
    )
    expect(off).toMatchObject({
      id: locked,
      bucket: 'keep',
      reason: 'lockedProtected',
    })
  })

  it('lets manual pins override scoring', () => {
    const database = testDatabase()
    const a = newDisc(database)
    const b = newDisc(database)
    const c = newDisc(database)
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        overrides: { [a]: 'keep', [b]: 'lock', [c]: 'discard' },
      }),
      database
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(a)?.bucket).toBe('keep')
    expect(byId.get(b)?.bucket).toBe('lock')
    expect(byId.get(c)?.bucket).toBe('discard')
  })

  it('protects every disc when all characters are excluded', () => {
    const database = testDatabase()
    newDisc(database)
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: [...allCharacterKeys],
        keepThreshold: 1,
        lockCurrentThreshold: 1,
        discardThreshold: 1,
      }),
      database
    )
    expect(decisions[0]).toMatchObject({
      bucket: 'protected',
      reason: 'noCharacters',
    })
  })

  it('scores against a selected build and protects discs outside its filters', () => {
    const database = testDatabase()
    const buildChar = allCharacterKeys[1]
    const otherChar = allCharacterKeys[2]
    const scoredSubstats = [
      { key: 'crit_' as const, upgrades: 4 },
      { key: 'def_' as const, upgrades: 1 },
    ]
    const inPool = newDisc(database, {
      substats: scoredSubstats,
    })
    const weak = newDisc(database, { substats: [] })
    const setOut = newDisc(database, {
      setKey: allDiscSetKeys[1],
      substats: scoredSubstats,
    })
    const equippedOther = newDisc(database, {
      location: otherChar,
      substats: scoredSubstats,
    })
    const lowLevel = newDisc(database, {
      level: 10,
      substats: scoredSubstats,
    })
    const buildScoring: TriageBuildContext = {
      characterKey: buildChar,
      filters: parseBuildFilters({
        levelLow: 15,
        levelHigh: 15,
        setFilter2: [allDiscSetKeys[0]],
        slot4: [],
        slot5: [],
        slot6: [],
        useEquipped: false,
      }),
      score: (disc) =>
        disc.substats.length > 0
          ? { currentScore: 0.9, maxPotential: 0.95 }
          : { currentScore: 0.1, maxPotential: 0.1 },
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter((key) => key !== buildChar),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.5,
        discardMinLevel: 0,
        protectEquipped: false,
      }),
      database,
      [buildScoring]
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(inPool)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: buildChar,
      bestMaxPotential: 0.95,
      bestCurrentScore: 0.9,
    })
    expect(byId.get(weak)).toMatchObject({
      bucket: 'discard',
      reason: 'belowDiscardThreshold',
    })
    expect(byId.get(setOut)).toMatchObject({
      bucket: 'protected',
      reason: 'buildSetFiltered',
    })
    expect(byId.get(equippedOther)).toMatchObject({
      bucket: 'protected',
      reason: 'buildEquippedFiltered',
    })
    expect(byId.get(lowLevel)).toMatchObject({
      bucket: 'protected',
      reason: 'buildLevelFiltered',
    })
  })

  it('lets manual pins override build filters', () => {
    const database = testDatabase()
    const setOut = newDisc(database, { setKey: allDiscSetKeys[1] })
    const manualContext: TriageBuildContext = {
      characterKey: allCharacterKeys[0],
      filters: parseBuildFilters({
        levelLow: 15,
        levelHigh: 15,
        setFilter2: [allDiscSetKeys[0]],
        useEquipped: false,
      }),
      score: () => ({ currentScore: 0, maxPotential: 0 }),
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        overrides: { [setOut]: 'lock' },
      }),
      database,
      [manualContext]
    )
    expect(decisions[0]).toMatchObject({
      id: setOut,
      bucket: 'lock',
      reason: 'manualLock',
    })
  })

  it('scores each character with its own build target', () => {
    const database = testDatabase()
    const buildChar = allCharacterKeys[1]
    const secondBuildChar = allCharacterKeys[2]
    const inFirstBuildPool = newDisc(database, {
      setKey: allDiscSetKeys[0],
      substats: [{ key: 'crit_', upgrades: 4 }],
    })
    const inSecondBuildOnly = newDisc(database, {
      setKey: allDiscSetKeys[1],
      substats: [{ key: 'crit_', upgrades: 4 }],
    })
    const contexts: TriageBuildContext[] = [
      {
        characterKey: buildChar,
        filters: parseBuildFilters({
          levelLow: 15,
          levelHigh: 15,
          setFilter2: [allDiscSetKeys[0]],
          useEquipped: false,
        }),
        score: () => ({ currentScore: 0.2, maxPotential: 0.95 }),
      },
      {
        characterKey: secondBuildChar,
        filters: null,
        score: (disc) =>
          disc.setKey === allDiscSetKeys[1]
            ? { currentScore: 0.9, maxPotential: 0.92 }
            : { currentScore: 0.1, maxPotential: 0.1 },
      },
    ]
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter(
          (key) => key !== buildChar && key !== secondBuildChar
        ),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.5,
      }),
      database,
      contexts
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(inFirstBuildPool)).toMatchObject({
      bucket: 'lock',
      bestCharacterKey: buildChar,
      bestMaxPotential: 0.95,
    })
    // Filtered out of the first build, but still eligible for the second.
    expect(byId.get(inSecondBuildOnly)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: secondBuildChar,
      bestMaxPotential: 0.92,
    })
  })

  it('keeps default scoring for unassigned characters and excludes targeted characters too', () => {
    const database = testDatabase()
    const buildChar = allCharacterKeys[1]
    const defaultChar = allCharacterKeys[0]
    const outsideBuildFilter = newDisc(database, {
      setKey: allDiscSetKeys[1],
    })
    const insideBuildFilter = newDisc(database, {
      setKey: allDiscSetKeys[0],
    })
    let contextCalls = 0
    const context: TriageBuildContext = {
      characterKey: buildChar,
      filters: parseBuildFilters({
        levelLow: 15,
        levelHigh: 15,
        setFilter2: [allDiscSetKeys[0]],
        useEquipped: false,
      }),
      score: () => {
        contextCalls += 1
        return { currentScore: 0.95, maxPotential: 0.95 }
      },
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        // Every character except the default one is excluded, including the
        // character with an explicit build target.
        excludedCharacters: allCharacterKeys.filter(
          (key) => key !== defaultChar
        ),
        keepThreshold: 0,
        lockCurrentThreshold: 0,
        discardThreshold: 0,
      }),
      database,
      [context]
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(contextCalls).toBe(0)
    expect(byId.get(outsideBuildFilter)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: defaultChar,
      characterKeys: [defaultChar],
    })
    expect(byId.get(insideBuildFilter)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: defaultChar,
      characterKeys: [defaultChar],
    })
  })

  it('scores only selected characters when selected-only mode is on', () => {
    const database = testDatabase()
    const selectedBuildChar = allCharacterKeys[1]
    const selectedDefaultChar = allCharacterKeys[2]
    const excludedSelectedChar = allCharacterKeys[3]
    const unselectedBuildChar = allCharacterKeys[4]
    newDisc(database)
    let unselectedCalls = 0
    const contexts: TriageBuildContext[] = [
      {
        characterKey: selectedBuildChar,
        filters: null,
        score: () => ({ currentScore: 0.2, maxPotential: 0.95 }),
      },
      {
        characterKey: excludedSelectedChar,
        filters: null,
        score: () => ({ currentScore: 0.2, maxPotential: 0.95 }),
      },
      {
        characterKey: unselectedBuildChar,
        filters: null,
        score: () => {
          unselectedCalls += 1
          return { currentScore: 0.2, maxPotential: 0.95 }
        },
      },
    ]
    const base = settings(database, {
      scoreOnlySelectedCharacters: true,
      selectedCharacters: [
        selectedBuildChar,
        selectedDefaultChar,
        excludedSelectedChar,
      ],
      excludedCharacters: [excludedSelectedChar],
      keepThreshold: 0,
      lockCurrentThreshold: 0,
      discardThreshold: 0,
    })
    const [decision] = computeTriage(
      database.discs.values,
      base,
      database,
      contexts
    )
    expect(unselectedCalls).toBe(0)
    expect(decision).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: selectedBuildChar,
    })
    expect(new Set(decision.characterKeys)).toEqual(
      new Set([selectedBuildChar, selectedDefaultChar])
    )

    const [none] = computeTriage(
      database.discs.values,
      { ...base, selectedCharacters: [] },
      database,
      contexts
    )
    expect(none).toMatchObject({
      bucket: 'protected',
      reason: 'noCharacters',
      bestCharacterKey: null,
      characterKeys: [],
    })
  })

  it('skips unowned characters when excludeUnownedCharacters is on', () => {
    const database = testDatabase()
    const ownedChar = allCharacterKeys[1]
    const unownedChar = allCharacterKeys[2]
    database.chars.getOrCreate(ownedChar)
    newDisc(database)
    let unownedCalls = 0
    const contexts: TriageBuildContext[] = [
      {
        characterKey: ownedChar,
        filters: null,
        score: () => ({ currentScore: 0.2, maxPotential: 0.95 }),
      },
      {
        characterKey: unownedChar,
        filters: null,
        score: () => {
          unownedCalls += 1
          return { currentScore: 0.9, maxPotential: 0.99 }
        },
      },
    ]
    const base = settings(database, {
      excludedCharacters: allCharacterKeys.filter(
        (key) => key !== ownedChar && key !== unownedChar
      ),
      excludeUnownedCharacters: true,
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.8,
      discardThreshold: 0.5,
    })
    const [decision] = computeTriage(
      database.discs.values,
      base,
      database,
      contexts
    )
    expect(unownedCalls).toBe(0)
    expect(decision).toMatchObject({
      bucket: 'lock',
      bestCharacterKey: ownedChar,
      characterKeys: [ownedChar],
      bestMaxPotential: 0.95,
    })
    expect(decision.scores.map((s) => s.characterKey)).toEqual([ownedChar])

    // With the toggle off, the unowned build target scores again.
    const [all] = computeTriage(
      database.discs.values,
      { ...base, excludeUnownedCharacters: false },
      database,
      contexts
    )
    expect(unownedCalls).toBe(1)
    expect(all).toMatchObject({
      bucket: 'lock',
      bestCharacterKey: unownedChar,
      bestMaxPotential: 0.99,
    })

    // Selecting an unowned character does not bypass the ownership filter.
    const [selectedUnowned] = computeTriage(
      database.discs.values,
      {
        ...base,
        scoreOnlySelectedCharacters: true,
        selectedCharacters: [unownedChar],
      },
      database,
      contexts
    )
    expect(unownedCalls).toBe(1)
    expect(selectedUnowned).toMatchObject({
      bucket: 'protected',
      reason: 'noCharacters',
      characterKeys: [],
    })

    // Remaining characters can still be excluded explicitly.
    const [excludedOwned] = computeTriage(
      database.discs.values,
      { ...base, excludedCharacters: [ownedChar] },
      database,
      contexts
    )
    expect(excludedOwned).toMatchObject({
      bucket: 'protected',
      reason: 'noCharacters',
      characterKeys: [],
    })
  })

  it('protects every disc when all characters are excluded even with build targets', () => {
    const database = testDatabase()
    newDisc(database)
    const context: TriageBuildContext = {
      characterKey: allCharacterKeys[1],
      filters: null,
      score: () => ({ currentScore: 0.95, maxPotential: 0.95 }),
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: [...allCharacterKeys],
      }),
      database,
      [context]
    )
    expect(decisions[0]).toMatchObject({
      bucket: 'protected',
      reason: 'noCharacters',
      bestCharacterKey: null,
      characterKeys: [],
    })
  })

  it('considers every build target assigned to the same character', () => {
    const database = testDatabase()
    const buildChar = allCharacterKeys[1]
    const inFirstBuildPool = newDisc(database, {
      setKey: allDiscSetKeys[0],
      substats: [{ key: 'crit_', upgrades: 4 }],
    })
    const inSecondBuildPool = newDisc(database, {
      setKey: allDiscSetKeys[1],
      substats: [{ key: 'crit_', upgrades: 4 }],
    })
    const contexts: TriageBuildContext[] = [
      {
        characterKey: buildChar,
        filters: parseBuildFilters({
          levelLow: 15,
          levelHigh: 15,
          setFilter2: [allDiscSetKeys[0]],
          useEquipped: false,
        }),
        score: () => ({ currentScore: 0.2, maxPotential: 0.95 }),
      },
      {
        characterKey: buildChar,
        filters: parseBuildFilters({
          levelLow: 15,
          levelHigh: 15,
          setFilter2: [allDiscSetKeys[1]],
          useEquipped: false,
        }),
        score: () => ({ currentScore: 0.9, maxPotential: 0.9 }),
      },
    ]
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter((key) => key !== buildChar),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.8,
        discardThreshold: 0.5,
      }),
      database,
      contexts
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(inFirstBuildPool)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: buildChar,
      bestMaxPotential: 0.95,
    })
    // The first build filters this disc out, but the character's second build
    // still scores it instead of protecting it.
    expect(byId.get(inSecondBuildPool)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: buildChar,
      bestMaxPotential: 0.9,
    })
  })

  it('lists every character that is good for a disc', () => {
    const database = testDatabase()
    const [firstChar, secondChar, weakChar] = [
      allCharacterKeys[0],
      allCharacterKeys[1],
      allCharacterKeys[2],
    ]
    const strongDisc = newDisc(database, { setKey: allDiscSetKeys[0] })
    const currentScoreDisc = newDisc(database, { setKey: allDiscSetKeys[1] })
    const contexts: TriageBuildContext[] = [
      {
        characterKey: firstChar,
        filters: null,
        score: (disc) =>
          disc.setKey === allDiscSetKeys[0]
            ? { currentScore: 0.2, maxPotential: 0.95 }
            : { currentScore: 0.2, maxPotential: 0.79 },
      },
      {
        characterKey: secondChar,
        filters: null,
        score: (disc) =>
          disc.setKey === allDiscSetKeys[0]
            ? { currentScore: 0.1, maxPotential: 0.85 }
            : { currentScore: 0.75, maxPotential: 0.75 },
      },
      {
        characterKey: weakChar,
        filters: null,
        score: () => ({ currentScore: 0.1, maxPotential: 0.4 }),
      },
    ]
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter(
          (key) => key !== firstChar && key !== secondChar && key !== weakChar
        ),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.7,
        discardThreshold: 0.5,
      }),
      database,
      contexts
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(strongDisc)).toMatchObject({
      bucket: 'lock',
      reason: 'maxPotential',
      bestCharacterKey: firstChar,
      characterKeys: [firstChar, secondChar],
    })
    expect(byId.get(currentScoreDisc)).toMatchObject({
      bucket: 'lock',
      reason: 'currentScore',
      bestCharacterKey: firstChar,
      characterKeys: [secondChar],
    })
  })

  it('uses average-roll potential for thresholds in expected mode', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const highBest = newDisc(database)
    const lowExpected = newDisc(database)
    const context: TriageBuildContext = {
      characterKey: char,
      filters: null,
      score: (disc) =>
        disc.id === highBest
          ? { currentScore: 0.2, maxPotential: 0.95, expectedPotential: 0.6 }
          : { currentScore: 0.2, maxPotential: 0.9, expectedPotential: 0.4 },
    }
    const base = settings(database, {
      excludedCharacters: allCharacterKeys.filter((key) => key !== char),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.7,
      discardThreshold: 0.5,
      discardMinLevel: 0,
    })
    const best = new Map(
      computeTriage(database.discs.values, base, database, [context]).map(
        (d) => [d.id, d]
      )
    )
    expect(best.get(highBest)).toMatchObject({
      bucket: 'lock',
      bestPotential: 0.95,
      bestExpectedPotential: 0.6,
    })
    expect(best.get(lowExpected)?.bucket).toBe('lock')

    const expected = new Map(
      computeTriage(
        database.discs.values,
        { ...base, potentialMode: 'expected' },
        database,
        [context]
      ).map((d) => [d.id, d])
    )
    expect(expected.get(highBest)).toMatchObject({
      bucket: 'keep',
      reason: 'keepAboveThreshold',
      bestPotential: 0.6,
      bestExpectedPotential: 0.6,
      characterKeys: [],
    })
    expect(expected.get(highBest)?.scores[0]).toMatchObject({
      characterKey: char,
      maxPotential: 0.95,
      expectedPotential: 0.6,
    })
    expect(expected.get(lowExpected)).toMatchObject({
      bucket: 'discard',
      reason: 'belowDiscardThreshold',
    })
  })

  it('requires enough characters to lock and respects the lock level floor', () => {
    const database = testDatabase()
    const [charA, charB] = [allCharacterKeys[1], allCharacterKeys[2]]
    const disc = newDisc(database)
    const levelTen = newDisc(database, { level: 10 })
    const contexts: TriageBuildContext[] = [charA, charB].map(
      (characterKey) => ({
        characterKey,
        filters: null,
        score: () => ({
          currentScore: 0.1,
          maxPotential: characterKey === charA ? 0.95 : 0.9,
        }),
      })
    )
    const base = settings(database, {
      excludedCharacters: allCharacterKeys.filter(
        (key) => key !== charA && key !== charB
      ),
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.7,
      discardThreshold: 0.5,
      discardMinLevel: 0,
      lockMinLevel: 15,
    })
    const byId = (s: IDiscTriage) =>
      new Map(
        computeTriage(database.discs.values, s, database, contexts).map((d) => [
          d.id,
          d,
        ])
      )

    const two = byId(base)
    expect(two.get(disc)).toMatchObject({
      bucket: 'lock',
      characterKeys: [charA, charB],
    })
    expect(two.get(disc)?.scores.map((s) => s.characterKey)).toEqual([
      charA,
      charB,
    ])
    expect(two.get(levelTen)).toMatchObject({
      bucket: 'keep',
      reason: 'lockLevelFiltered',
    })

    const needsThree = byId({
      ...base,
      lockMinLevel: 0,
      minCharactersForLock: 3,
    })
    expect(needsThree.get(disc)).toMatchObject({
      bucket: 'keep',
      reason: 'notEnoughCharacters',
      characterKeys: [charA, charB],
    })
  })

  it('rates discs by active potential thresholds', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    const prime = newDisc(database)
    const solid = newDisc(database)
    const filler = newDisc(database)
    const fodder = newDisc(database)
    const potentials = new Map([
      [prime, 0.95],
      [solid, 0.85],
      [filler, 0.75],
      [fodder, 0.74],
    ])
    const context: TriageBuildContext = {
      characterKey: char,
      filters: null,
      score: (disc) => ({
        currentScore: 0.1,
        maxPotential: potentials.get(disc.id) ?? 0,
      }),
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter((key) => key !== char),
        keepThreshold: 0.9,
        lockCurrentThreshold: 0.9,
        discardThreshold: 0.1,
      }),
      database,
      [context]
    )
    const byId = new Map(decisions.map((d) => [d.id, d]))
    expect(byId.get(prime)?.qualityTier).toBe('prime')
    expect(byId.get(solid)?.qualityTier).toBe('solid')
    expect(byId.get(filler)?.qualityTier).toBe('filler')
    expect(byId.get(fodder)?.qualityTier).toBe('fodder')
    expect(byId.get(fodder)?.scores[0]?.tier).toBe('fodder')
  })

  it('keeps good-character keys empty when nobody meets the lock thresholds', () => {
    const database = testDatabase()
    const char = allCharacterKeys[1]
    newDisc(database)
    const context: TriageBuildContext = {
      characterKey: char,
      filters: null,
      score: () => ({ currentScore: 0.1, maxPotential: 0.79 }),
    }
    const decisions = computeTriage(
      database.discs.values,
      settings(database, {
        excludedCharacters: allCharacterKeys.filter((key) => key !== char),
        keepThreshold: 0.8,
        lockCurrentThreshold: 0.7,
        discardThreshold: 0.5,
      }),
      database,
      [context]
    )
    expect(decisions[0]).toMatchObject({
      bucket: 'keep',
      reason: 'keepAboveThreshold',
      bestCharacterKey: char,
      characterKeys: [],
    })
  })
})

describe('DiscTriageEntry defaults', () => {
  it('defaults to a sensible configuration and reset keeps the port and pins', () => {
    const database = testDatabase()
    const entry = database.discTriage
    expect(entry.get()).toMatchObject({
      port: 8765,
      keepThreshold: 0.8,
      lockCurrentThreshold: 0.7,
      discardThreshold: 0.5,
      unlockThreshold: 0.5,
      discardMinLevel: 0,
      lockMinLevel: 0,
      minCharactersForLock: 1,
      potentialMode: 'best',
      protectEquipped: true,
      protectLocked: true,
      sendUnlock: false,
      excludedCharacters: [],
      scoreOnlySelectedCharacters: false,
      excludeUnownedCharacters: false,
      selectedCharacters: [],
      overrides: {},
      buildTargets: {},
    })
    entry.set({
      port: 9000,
      scoreOnlySelectedCharacters: true,
      excludeUnownedCharacters: true,
      overrides: { disc_0: 'keep' },
      buildTargets: {
        [allCharacterKeys[0]]: ['basic', 'alt'],
        [allCharacterKeys[1]]: ['stun'],
      },
    })
    entry.set({ action: 'reset' })
    expect(entry.get()).toMatchObject({
      port: 9000,
      scoreOnlySelectedCharacters: false,
      excludeUnownedCharacters: false,
      overrides: { disc_0: 'keep' },
      buildTargets: {
        [allCharacterKeys[0]]: ['basic', 'alt'],
        [allCharacterKeys[1]]: ['stun'],
      },
    })
    // Invalid build targets are dropped and legacy single-build strings are
    // upgraded to one-element lists without invalidating the entry.
    entry.set({
      buildTargets: {
        [allCharacterKeys[0]]: 'basic',
        [allCharacterKeys[1]]: ['alt', '', 'alt', 42],
        NotACharacter: 'ignored',
      } as never,
    })
    expect(entry.get().buildTargets).toEqual({
      [allCharacterKeys[0]]: ['basic'],
      [allCharacterKeys[1]]: ['alt'],
    })
  })
})
