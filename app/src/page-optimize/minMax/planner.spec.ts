import type { DiscSlotKey } from '@zenless-optimizer/zzz/consts'
import { allCharacterKeys, allDiscSetKeys } from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import { discUpgradeCost, zeroCost } from './costs'
import { type MinMaxEvaluate, type MinMaxSetup, planMinMax } from './planner'

const characterKey = allCharacterKeys[0]
const otherCharacterKey = allCharacterKeys[1] ?? allCharacterKeys[0]
const setKey = allDiscSetKeys[0]

const makeSetup = (overrides: Partial<MinMaxSetup> = {}): MinMaxSetup => ({
  characterKey,
  allowOtherCharacters: false,
  useCharacterPriority: false,
  customSortOrder: [],
  tuningEnabled: false,
  weakSlotTargeting: false,
  slotMainStats: {},
  setFilter2: [],
  setFilter4: [],
  statFilters: [],
  wengineKey: 'CloudcleaveRadiance',
  maxBuildsToShow: 100,
  effectiveStats: ['crit_', 'crit_dmg_', 'atk_', 'hp_', 'def_'],
  weights: { crit_: 1, crit_dmg_: 0.8, atk_: 0.5, hp_: 0.1, def_: 0 },
  preferredMainStats: { '4': ['crit_', 'crit_dmg_'] },
  ...overrides,
})

const makeDisc = (overrides: Partial<ICachedDisc> = {}): ICachedDisc => ({
  id: `disc-${overrides.uid ?? 1}`,
  setKey,
  slotKey: '1',
  rarity: 'S',
  level: 0,
  mainStatKey: 'hp',
  substats: [
    { key: 'crit_', upgrades: 1 },
    { key: 'crit_dmg_', upgrades: 1 },
    { key: 'atk_', upgrades: 1 },
    { key: 'hp_', upgrades: 1 },
  ],
  location: '',
  lock: false,
  trash: false,
  uid: 1,
  ...overrides,
})

const richBalances = {
  ...zeroCost(),
  discExp: 100_000,
  credits: 150_000,
  hiFiMasterCopies: 12,
}

/** Pick one disc per slot from the eligible discs by uid. */
function pickBySlot(
  discs: readonly ICachedDisc[],
  preferred: Partial<Record<DiscSlotKey, number>> = {}
): MinMaxEvaluate {
  return async ({ discs: eligible }) => {
    const slots: Partial<
      Record<DiscSlotKey, { disc: ICachedDisc; uid: number }>
    > = {}
    for (const disc of eligible) {
      if (disc.uid === undefined) continue
      const wanted = preferred[disc.slotKey]
      const existing = slots[disc.slotKey]
      if (wanted !== undefined) {
        if (disc.uid !== wanted) continue
      } else if (existing) {
        continue
      }
      slots[disc.slotKey] = { disc, uid: disc.uid }
    }
    void discs
    return { value: 100, slots }
  }
}

describe('planMinMax', () => {
  it('selects an unequipped disc by uid and emits one stage upgrade without equip', async () => {
    const disc = makeDisc({ uid: 11 })
    const plan = await planMinMax({
      setup: makeSetup(),
      discs: [disc],
      balances: richBalances,
      evaluate: pickBySlot([disc]),
    })

    expect(plan.slots).toHaveLength(1)
    expect(plan.slots[0]?.source.uid).toBe(11)
    expect(plan.slots[0]?.targetLevel).toBe(15)
    expect(plan.actions).toHaveLength(1)
    expect(plan.nextAction).toMatchObject({
      kind: 'upgrade',
      slotKey: '1',
      uid: 11,
      targetLevel: 3,
      plannedLevel: 15,
      cost: discUpgradeCost('S', 0, 3),
    })
    expect(plan.actions.some((action) => action.kind === 'equip')).toBe(false)
  })

  it('fast mode jumps discs below +12 straight to +12, then keeps +15 stage', async () => {
    const disc = makeDisc({ uid: 13, level: 0 })
    const fastSetup = makeSetup({ fastUpgradeTo12: true })
    const first = await planMinMax({
      setup: fastSetup,
      discs: [disc],
      balances: richBalances,
      evaluate: pickBySlot([disc]),
    })
    expect(first.nextAction).toMatchObject({
      kind: 'upgrade',
      uid: 13,
      targetLevel: 12,
      plannedLevel: 15,
      cost: discUpgradeCost('S', 0, 12),
    })

    const at12 = { ...disc, level: 12 }
    const second = await planMinMax({
      setup: fastSetup,
      discs: [at12],
      balances: richBalances,
      evaluate: pickBySlot([at12]),
    })
    expect(second.nextAction).toMatchObject({
      kind: 'upgrade',
      uid: 13,
      targetLevel: 15,
      plannedLevel: 15,
      cost: discUpgradeCost('S', 12, 15),
    })
  })

  it('fast mode stops at budget exhaustion when the jump to +12 is unaffordable', async () => {
    const disc = makeDisc({ uid: 14, level: 0 })
    const stageCost = discUpgradeCost('S', 0, 3)
    const plan = await planMinMax({
      setup: makeSetup({ fastUpgradeTo12: true }),
      discs: [disc],
      balances: {
        ...zeroCost(),
        discExp: stageCost.discExp,
        credits: stageCost.credits,
      },
      evaluate: pickBySlot([disc]),
    })
    expect(plan.nextAction).toBeUndefined()
    expect(plan.budgetLimited).toBe(true)
  })

  it('never emits or charges tune actions even when the tuning flag is set', async () => {
    const disc = makeDisc({ uid: 12, level: 0 })
    const plan = await planMinMax({
      setup: makeSetup({ tuningEnabled: true, weakSlotTargeting: true }),
      discs: [disc],
      balances: richBalances,
      evaluate: () => Promise.resolve(undefined),
    })
    expect(plan.selectionMissing).toBe(true)
    expect(plan.actions).toEqual([])
    expect(plan.totalCost).toEqual(zeroCost())

    const withSelection = await planMinMax({
      setup: makeSetup({ tuningEnabled: true, weakSlotTargeting: true }),
      discs: [disc],
      balances: richBalances,
      evaluate: pickBySlot([disc]),
    })
    expect(withSelection.actions.map((action) => action.kind)).toEqual([
      'upgrade',
    ])
    expect(withSelection.totalCost.hiFiMasterCopies).toBe(0)
    expect(withSelection.actions.some((action) => action.kind === 'tune')).toBe(
      false
    )
  })

  it('tie-breaks equal-level selected discs in stable slot order from the cursor', async () => {
    const discs = [
      makeDisc({ uid: 21, slotKey: '1' }),
      makeDisc({ uid: 22, slotKey: '2' }),
      makeDisc({ uid: 23, slotKey: '3' }),
    ]
    const evaluate = pickBySlot(discs)

    const first = await planMinMax({
      setup: makeSetup(),
      discs,
      balances: richBalances,
      evaluate,
      slotCursor: '1',
    })
    expect(first.nextAction).toMatchObject({ kind: 'upgrade', slotKey: '1' })
    expect(first.nextSlotCursor).toBe('2')

    const second = await planMinMax({
      setup: makeSetup(),
      discs,
      balances: richBalances,
      evaluate,
      slotCursor: first.nextSlotCursor,
    })
    expect(second.nextAction).toMatchObject({ kind: 'upgrade', slotKey: '2' })
    expect(second.nextSlotCursor).toBe('3')

    const wraps = await planMinMax({
      setup: makeSetup(),
      discs,
      balances: richBalances,
      evaluate,
      slotCursor: '4',
    })
    expect(wraps.nextAction).toMatchObject({ kind: 'upgrade', slotKey: '1' })
  })

  it('upgrades the lowest-level selected disc first regardless of slot', async () => {
    const discs = [
      makeDisc({ uid: 24, slotKey: '1', level: 12 }),
      makeDisc({ uid: 25, slotKey: '2', level: 6 }),
      makeDisc({ uid: 26, slotKey: '4', level: 0 }),
    ]
    const evaluate = pickBySlot(discs)

    const first = await planMinMax({
      setup: makeSetup(),
      discs,
      balances: richBalances,
      evaluate,
    })
    expect(first.nextAction).toMatchObject({
      kind: 'upgrade',
      slotKey: '4',
      uid: 26,
      targetLevel: 3,
    })

    const raised = discs.map((disc) =>
      disc.uid === 26 ? { ...disc, level: 3 } : disc
    )
    const second = await planMinMax({
      setup: makeSetup(),
      discs: raised,
      balances: richBalances,
      evaluate,
    })
    expect(second.nextAction).toMatchObject({
      kind: 'upgrade',
      slotKey: '4',
      uid: 26,
      targetLevel: 6,
    })
  })

  it('stops at budget exhaustion when no selected disc stage is affordable', async () => {
    const disc = makeDisc({ uid: 31, level: 0 })
    const plan = await planMinMax({
      setup: makeSetup(),
      discs: [disc],
      balances: zeroCost(),
      evaluate: pickBySlot([disc]),
    })
    expect(plan.nextAction).toBeUndefined()
    expect(plan.budgetLimited).toBe(true)
    expect(plan.actions).toEqual([])
  })

  it('equips final optimizer-selected discs only after every selected disc is capped', async () => {
    const uncapped = makeDisc({ uid: 41, slotKey: '1', level: 12 })
    const capped = makeDisc({ uid: 42, slotKey: '2', level: 15 })
    const evaluate = pickBySlot([uncapped, capped])

    const beforeCap = await planMinMax({
      setup: makeSetup(),
      discs: [uncapped, capped],
      balances: richBalances,
      evaluate,
    })
    expect(beforeCap.nextAction).toMatchObject({
      kind: 'upgrade',
      uid: 41,
      targetLevel: 15,
    })
    expect(beforeCap.actions.some((action) => action.kind === 'equip')).toBe(
      false
    )

    const atCap = await planMinMax({
      setup: makeSetup(),
      discs: [{ ...uncapped, level: 15 }, capped],
      balances: zeroCost(),
      evaluate,
    })
    expect(atCap.nextAction).toMatchObject({
      kind: 'equip',
      slotKey: '1',
      uid: 41,
      reason: 'final',
      cost: zeroCost(),
    })
    expect(atCap.actions).toHaveLength(1)
  })

  it('follows the evaluator selection and ignores the optimizer level filter', async () => {
    const low = makeDisc({ uid: 51, level: 0 })
    const high = makeDisc({ uid: 52, level: 15 })
    const evaluate = pickBySlot([low, high], { '1': 51 })
    const plan = await planMinMax({
      setup: makeSetup(),
      discs: [low, high],
      balances: richBalances,
      evaluate,
    })
    expect(plan.slots[0]?.source.uid).toBe(51)
    expect(plan.nextAction).toMatchObject({ uid: 51, targetLevel: 3 })
  })

  it('excludes other characters’ discs unless the cross-character option is on', async () => {
    const disc = makeDisc({
      uid: 61,
      level: 15,
      location: otherCharacterKey,
    })
    const off = await planMinMax({
      setup: makeSetup({ allowOtherCharacters: false }),
      discs: [disc],
      balances: zeroCost(),
      evaluate: pickBySlot([disc]),
    })
    expect(off.slots).toEqual([])
    expect(off.warnings.some((w) => w.includes('excluded'))).toBe(true)

    const on = await planMinMax({
      setup: makeSetup({ allowOtherCharacters: true }),
      discs: [disc],
      balances: zeroCost(),
      evaluate: pickBySlot([disc]),
    })
    expect(on.slots).toHaveLength(1)
    expect(on.nextAction).toMatchObject({
      kind: 'equip',
      uid: 61,
      reason: 'final',
    })
  })

  it('excludes discs from higher-priority characters when priority is on', async () => {
    const disc = makeDisc({
      uid: 62,
      level: 15,
      location: otherCharacterKey,
    })
    const setup = makeSetup({
      allowOtherCharacters: true,
      useCharacterPriority: true,
      customSortOrder: [otherCharacterKey, characterKey],
    })

    // The lower-priority target cannot take the higher-priority owner's disc.
    const plan = await planMinMax({
      setup,
      discs: [disc],
      balances: zeroCost(),
      evaluate: pickBySlot([disc]),
    })
    expect(plan.slots).toEqual([])
    expect(plan.warnings.some((w) => w.includes('higher-priority'))).toBe(true)

    // Reversing priority (target listed first) allows using the disc.
    const allowed = await planMinMax({
      setup: makeSetup({
        allowOtherCharacters: true,
        useCharacterPriority: true,
        customSortOrder: [characterKey, otherCharacterKey],
      }),
      discs: [disc],
      balances: zeroCost(),
      evaluate: pickBySlot([disc]),
    })
    expect(allowed.slots).toHaveLength(1)

    // Priority is ignored when cross-character discs are disabled entirely.
    const priorityOff = await planMinMax({
      setup: makeSetup({
        allowOtherCharacters: true,
        useCharacterPriority: false,
        customSortOrder: [otherCharacterKey, characterKey],
      }),
      discs: [disc],
      balances: zeroCost(),
      evaluate: pickBySlot([disc]),
    })
    expect(priorityOff.slots).toHaveLength(1)
  })

  it('ignores discs without a uid and warns about them', async () => {
    const plan = await planMinMax({
      setup: makeSetup(),
      discs: [makeDisc({ uid: undefined, id: 'no-uid' })],
      balances: richBalances,
      evaluate: pickBySlot([]),
    })
    expect(plan.slots).toEqual([])
    expect(plan.warnings.some((w) => w.includes('without a game uid'))).toBe(
      true
    )
  })

  it('reports a missing optimizer selection', async () => {
    const plan = await planMinMax({
      setup: makeSetup(),
      discs: [makeDisc({ uid: 71 })],
      balances: richBalances,
      evaluate: () => Promise.resolve(undefined),
    })
    expect(plan.selectionMissing).toBe(true)
    expect(plan.nextAction).toBeUndefined()
    expect(plan.warnings.some((w) => w.includes('no feasible build'))).toBe(
      true
    )
  })
})
