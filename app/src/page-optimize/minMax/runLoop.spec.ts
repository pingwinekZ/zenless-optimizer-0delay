import type { DiscSlotKey } from '@zenless-optimizer/zzz/consts'
import { allCharacterKeys, allDiscSetKeys } from '@zenless-optimizer/zzz/consts'
import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import type { LiveImportSnapshot } from '@zenless-optimizer/zzz/websocket/useLiveImport'
import type {
  InstructionOutcome,
  InstructionStatus,
  ManagerAction,
  ManagerCommand,
} from '../../discManager/types'
import { discUpgradeCost, zeroCost } from './costs'
import type { MinMaxEvaluate, MinMaxSetup } from './planner'
import { MIN_MAX_ADVANCED_TUNING_ENABLED, runMinMaxLoop } from './runLoop'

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
  id: `local-${overrides.uid ?? 1}`,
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

function makeSnapshot(
  revision: number,
  discs: ICachedDisc[],
  overrides: Partial<LiveImportSnapshot> = {}
): LiveImportSnapshot {
  return {
    result: {} as LiveImportSnapshot['result'],
    dbTotal: discs.length,
    revision,
    hasUids: true,
    discs,
    ...overrides,
  }
}

function outcomeFor(
  command: ManagerCommand,
  status: InstructionStatus = 'success'
): InstructionOutcome[] {
  let discId = ''
  let action: ManagerAction = 'upgrade'
  if (command.kind === 'equip') {
    discId = command.equip[0]?.item.id ?? ''
    action = 'equip'
  } else if (command.kind === 'upgrade') {
    discId = command.upgrade[0]?.item.id ?? ''
    action = 'upgrade'
  } else if (command.kind === 'tune') {
    discId = command.tune[0]?.id ?? ''
    action = 'tune'
  }
  return [
    {
      discId,
      action,
      result: { id: discId, status },
    },
  ]
}

function makeHarness(initial: LiveImportSnapshot) {
  const commands: ManagerCommand[] = []
  const snapshots: LiveImportSnapshot[] = []
  let revision = initial.revision
  let waitCalls = 0

  const pushSnapshot = (
    discs: ICachedDisc[],
    overrides: Partial<LiveImportSnapshot> = {}
  ) => {
    revision += 1
    const snapshot = makeSnapshot(revision, discs, overrides)
    snapshots.push(snapshot)
    return snapshot
  }

  const waitForSnapshot = async (afterRevision: number) => {
    waitCalls += 1
    const index = snapshots.findIndex((s) => s.revision > afterRevision)
    if (index < 0)
      throw new Error('Timed out waiting for a newer live snapshot')
    return snapshots.splice(index, 1)[0]!
  }

  return {
    commands,
    pushSnapshot,
    waitForSnapshot,
    get waitCalls() {
      return waitCalls
    },
  }
}

/** Evaluate one uid per slot, chosen by `select`. */
function makeEvaluator(
  select: (
    discs: readonly ICachedDisc[]
  ) => Partial<Record<DiscSlotKey, number>>
): MinMaxEvaluate {
  return async ({ discs }) => {
    const selected = select(discs)
    const slots: Partial<
      Record<DiscSlotKey, { disc: ICachedDisc; uid: number }>
    > = {}
    for (const [slotKey, uid] of Object.entries(selected) as [
      DiscSlotKey,
      number | undefined,
    ][]) {
      if (uid === undefined) continue
      const disc = discs.find((entry) => entry.uid === uid)
      if (!disc || disc.uid === undefined) continue
      slots[slotKey] = { disc, uid: disc.uid }
    }
    return { value: 100, slots }
  }
}

/** Extract the disc uid from a Min-Max action id (`mm-upgrade-1-10-3`). */
function uidFromActionId(id: string | undefined): number | undefined {
  if (!id) return undefined
  const match = id.match(/^mm-(?:upgrade|equip)-\d+-(\d+)/)
  return match ? Number(match[1]) : undefined
}

/** Pick the first disc per slot in the eligible list. */
const pickFirstPerSlot: MinMaxEvaluate = makeEvaluator((discs) => {
  const result: Partial<Record<DiscSlotKey, number>> = {}
  for (const disc of discs) {
    if (disc.uid === undefined) continue
    if (result[disc.slotKey] === undefined) result[disc.slotKey] = disc.uid
  }
  return result
})

describe('runMinMaxLoop', () => {
  it('upgrades an unequipped disc by uid, confirms via snapshot, and deducts cost', async () => {
    const disc = makeDisc({ uid: 10 })
    const initial = makeSnapshot(1, [disc])
    const harness = makeHarness(initial)
    let upgradedSnapshot: LiveImportSnapshot | undefined

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 2400, credits: 3600 },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          // Reveal a bad roll (hp_) so the loop must re-plan from actual data.
          const upgraded: ICachedDisc = {
            ...disc,
            level: 3,
            substats: [
              { key: 'crit_', upgrades: 1 },
              { key: 'crit_dmg_', upgrades: 1 },
              { key: 'atk_', upgrades: 1 },
              { key: 'hp_', upgrades: 2 },
            ],
          }
          upgradedSnapshot = harness.pushSnapshot([upgraded], {
            hasUids: true,
          })
        }
        return outcomeFor(command)
      },
    })

    expect(harness.commands.map((c) => c.kind)).toEqual(['upgrade'])
    const upgradeCommand = harness.commands[0]
    expect(upgradeCommand?.kind).toBe('upgrade')
    if (upgradeCommand?.kind === 'upgrade') {
      expect(upgradeCommand.upgrade[0]?.targetLevel).toBe(3)
      expect(upgradeCommand.upgrade[0]?.location).toBe(characterKey)
    }
    expect(result.reason).toBe('budget-exhausted')
    expect(result.records).toHaveLength(1)
    expect(result.records[0]).toMatchObject({
      action: { kind: 'upgrade', targetLevel: 3, uid: 10 },
      status: 'confirmed',
      levelAfter: 3,
      locationAfter: '',
      spent: {
        ...zeroCost(),
        discExp: 2400,
        credits: 3600,
      },
    })
    expect(result.spent).toEqual({
      ...zeroCost(),
      discExp: 2400,
      credits: 3600,
    })
    expect(result.balances).toEqual(zeroCost())
    expect(result.snapshot).toBe(upgradedSnapshot)
    // Final plan uses the revealed snapshot disc.
    expect(result.plan?.slots[0]?.source.disc.level).toBe(3)
  })

  it('marks every manager job as part of a min-max run', async () => {
    const disc = makeDisc({ uid: 12 })
    const initial = makeSnapshot(1, [disc])
    const harness = makeHarness(initial)
    const seenOptions: Array<{ minMax?: boolean } | undefined> = []

    await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 2400, credits: 3600 },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command, _onProgress, options) => {
        seenOptions.push(options)
        if (command.kind === 'upgrade') {
          harness.pushSnapshot([{ ...disc, level: 3 }])
        }
        return outcomeFor(command)
      },
    })

    expect(seenOptions).toEqual([{ minMax: true }])
  })

  it('follows a new optimizer selection after revealing rolls', async () => {
    const discA = makeDisc({ uid: 10, id: 'local-a' })
    const discB = makeDisc({ uid: 11, id: 'local-b' })
    const initial = makeSnapshot(1, [discA, discB])
    const harness = makeHarness(initial)
    const balances = {
      ...zeroCost(),
      discExp: 4800,
      credits: 7200,
    }

    let snapshotDiscs = [discA, discB]
    const evaluate = makeEvaluator((discs) => {
      const a = discs.find((d) => d.uid === 10)
      // Before its first upgrade, A is the optimizer's choice; after the
      // revealed bad roll, the optimizer switches to B.
      const pick = a && a.level < 3 ? 10 : 11
      return { '1': pick }
    })

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances,
      initialSnapshot: initial,
      evaluate,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          const uid = uidFromActionId(command.upgrade[0]?.item.id)
          const nextLevel = command.upgrade[0]?.targetLevel ?? 0
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid
              ? {
                  ...disc,
                  level: nextLevel,
                  substats: [
                    { key: 'crit_', upgrades: 1 },
                    { key: 'crit_dmg_', upgrades: 1 },
                    { key: 'atk_', upgrades: 1 },
                    { key: 'hp_', upgrades: 1 },
                    { key: 'def_', upgrades: 1 },
                  ],
                }
              : disc
          )
          harness.pushSnapshot(snapshotDiscs)
        }
        return outcomeFor(command)
      },
    })

    expect(harness.commands.map((c) => c.kind)).toEqual(['upgrade', 'upgrade'])
    const uids = harness.commands.map((command) =>
      command.kind === 'upgrade'
        ? uidFromActionId(command.upgrade[0]?.item.id)
        : undefined
    )
    expect(uids).toEqual([10, 11])
    expect(result.reason).toBe('budget-exhausted')
    expect(result.records).toHaveLength(2)
    expect(result.records[0]).toMatchObject({
      action: { uid: 10, targetLevel: 3 },
      status: 'confirmed',
    })
    expect(result.records[1]).toMatchObject({
      action: { uid: 11, targetLevel: 3 },
      status: 'confirmed',
    })
    // The partially upgraded disc stays in inventory, unequipped.
    expect(result.snapshot.discs.find((disc) => disc.uid === 10)?.level).toBe(3)
  })

  it('keeps a stable selection and tie-breaks equal levels by slot order', async () => {
    const disc1 = makeDisc({ uid: 20, id: 'local-20', slotKey: '1' })
    const disc2 = makeDisc({ uid: 21, id: 'local-21', slotKey: '2' })
    const initial = makeSnapshot(1, [disc1, disc2])
    const harness = makeHarness(initial)
    let snapshotDiscs = [disc1, disc2]
    const stageCost = discUpgradeCost('S', 0, 3)
    const balances = {
      ...zeroCost(),
      discExp: stageCost.discExp * 2,
      credits: stageCost.credits * 2,
    }

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances,
      initialSnapshot: initial,
      evaluate: makeEvaluator((discs) => {
        const result: Partial<Record<DiscSlotKey, number>> = {}
        for (const disc of discs) {
          if (disc.uid === 20) result['1'] = 20
          if (disc.uid === 21) result['2'] = 21
        }
        return result
      }),
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          const uid = uidFromActionId(command.upgrade[0]?.item.id)
          const target = command.upgrade[0]?.targetLevel ?? 0
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid ? { ...disc, level: target } : disc
          )
          harness.pushSnapshot(snapshotDiscs)
        }
        return outcomeFor(command)
      },
    })

    expect(
      harness.commands.map((command) =>
        command.kind === 'upgrade'
          ? [
              uidFromActionId(command.upgrade[0]?.item.id),
              command.upgrade[0]?.targetLevel,
            ]
          : null
      )
    ).toEqual([
      [20, 3],
      [21, 3],
    ])
    expect(result.reason).toBe('budget-exhausted')
  })

  it('upgrades the lowest-level selected disc first regardless of slot', async () => {
    const disc1 = makeDisc({ uid: 27, id: 'local-27', slotKey: '1', level: 6 })
    const disc2 = makeDisc({ uid: 28, id: 'local-28', slotKey: '3', level: 0 })
    const initial = makeSnapshot(1, [disc1, disc2])
    const harness = makeHarness(initial)
    let snapshotDiscs = [disc1, disc2]
    const stageCost = discUpgradeCost('S', 0, 3)

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: {
        ...zeroCost(),
        discExp: stageCost.discExp,
        credits: stageCost.credits,
      },
      initialSnapshot: initial,
      evaluate: makeEvaluator((discs) => {
        const result: Partial<Record<DiscSlotKey, number>> = {}
        for (const disc of discs) {
          if (disc.uid === 27) result['1'] = 27
          if (disc.uid === 28) result['3'] = 28
        }
        return result
      }),
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          const uid = uidFromActionId(command.upgrade[0]?.item.id)
          const target = command.upgrade[0]?.targetLevel ?? 0
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid ? { ...disc, level: target } : disc
          )
          harness.pushSnapshot(snapshotDiscs)
        }
        return outcomeFor(command)
      },
    })

    expect(
      harness.commands.map((command) =>
        command.kind === 'upgrade'
          ? [
              uidFromActionId(command.upgrade[0]?.item.id),
              command.upgrade[0]?.targetLevel,
            ]
          : null
      )
    ).toEqual([[28, 3]])
    expect(result.reason).toBe('budget-exhausted')
  })

  it('fast mode sends one upgrade command straight to +12 and deduces its cost', async () => {
    const disc = makeDisc({ uid: 29, id: 'local-29', slotKey: '1', level: 0 })
    const initial = makeSnapshot(1, [disc])
    const harness = makeHarness(initial)
    let snapshotDiscs = [disc]
    const jumpCost = discUpgradeCost('S', 0, 12)

    const result = await runMinMaxLoop({
      setup: makeSetup({ fastUpgradeTo12: true }),
      balances: {
        ...zeroCost(),
        discExp: jumpCost.discExp,
        credits: jumpCost.credits,
      },
      initialSnapshot: initial,
      evaluate: makeEvaluator((discs) => {
        const selected = discs.find((entry) => entry.uid === 29)
        return selected?.uid !== undefined ? { '1': selected.uid } : {}
      }),
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          const uid = uidFromActionId(command.upgrade[0]?.item.id)
          const target = command.upgrade[0]?.targetLevel ?? 0
          snapshotDiscs = snapshotDiscs.map((entry) =>
            entry.uid === uid ? { ...entry, level: target } : entry
          )
          harness.pushSnapshot(snapshotDiscs)
        }
        return outcomeFor(command)
      },
    })

    expect(harness.commands).toHaveLength(1)
    expect(
      harness.commands[0]?.kind === 'upgrade'
        ? harness.commands[0].upgrade[0]?.targetLevel
        : undefined
    ).toBe(12)
    expect(result.records[0]).toMatchObject({
      status: 'confirmed',
      levelAfter: 12,
      spent: jumpCost,
    })
    expect(result.reason).toBe('budget-exhausted')
  })

  it('does not equip before all selected discs are capped, then equips final discs and confirms done', async () => {
    const discs = [
      makeDisc({ uid: 31, id: 'local-31', slotKey: '1', level: 12 }),
      makeDisc({ uid: 32, id: 'local-32', slotKey: '2', level: 15 }),
      makeDisc({ uid: 33, id: 'local-33', slotKey: '3', level: 15 }),
      makeDisc({ uid: 34, id: 'local-34', slotKey: '4', level: 15 }),
      makeDisc({ uid: 35, id: 'local-35', slotKey: '5', level: 15 }),
      makeDisc({ uid: 36, id: 'local-36', slotKey: '6', level: 15 }),
    ]
    const initial = makeSnapshot(1, discs)
    const harness = makeHarness(initial)
    let snapshotDiscs = discs
    const capCost = discUpgradeCost('S', 12, 15)
    const evaluate = makeEvaluator((eligible) => {
      const result: Partial<Record<DiscSlotKey, number>> = {}
      for (const disc of eligible) {
        if (disc.uid !== undefined) result[disc.slotKey] = disc.uid
      }
      return result
    })

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: {
        ...zeroCost(),
        discExp: capCost.discExp,
        credits: capCost.credits,
      },
      initialSnapshot: initial,
      evaluate,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          const uid = uidFromActionId(command.upgrade[0]?.item.id)
          const target = command.upgrade[0]?.targetLevel ?? 0
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid ? { ...disc, level: target } : disc
          )
          harness.pushSnapshot(snapshotDiscs)
        } else if (command.kind === 'equip') {
          const uid = uidFromActionId(command.equip[0]?.item.id)
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid ? { ...disc, location: characterKey } : disc
          )
          harness.pushSnapshot(snapshotDiscs)
        }
        return outcomeFor(command)
      },
    })

    expect(harness.commands.map((c) => c.kind)).toEqual([
      'upgrade',
      'equip',
      'equip',
      'equip',
      'equip',
      'equip',
      'equip',
    ])
    expect(harness.commands[0]).toMatchObject({
      kind: 'upgrade',
      upgrade: [{ targetLevel: 15 }],
    })
    const equipIds = harness.commands
      .slice(1)
      .map((command) =>
        command.kind === 'equip'
          ? uidFromActionId(command.equip[0]?.item.id)
          : undefined
      )
    expect(equipIds).toEqual([31, 32, 33, 34, 35, 36])
    expect(result.reason).toBe('done')
    expect(
      result.records.every((record) => record.status === 'confirmed')
    ).toBe(true)
    expect(
      result.records.filter((record) => record.action.kind === 'equip')
    ).toHaveLength(6)
    expect(
      result.snapshot.discs.every((d) => d.location === characterKey)
    ).toBe(true)
    // Final optimizer verification produced a completed plan.
    expect(result.plan?.nextAction).toBeUndefined()
    expect(result.plan?.selectionMissing).toBe(false)
  })

  it('resolves a changed optimizer selection on the final verification before done', async () => {
    const selected = makeDisc({
      uid: 40,
      id: 'local-40',
      slotKey: '1',
      level: 15,
    })
    const fallback = makeDisc({
      uid: 41,
      id: 'local-41',
      slotKey: '1',
      level: 0,
    })
    const initial = makeSnapshot(1, [selected, fallback])
    const harness = makeHarness(initial)
    let snapshotDiscs = [selected, fallback]
    const stageCost = discUpgradeCost('S', 0, 3)

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: {
        ...zeroCost(),
        discExp: stageCost.discExp,
        credits: stageCost.credits,
      },
      initialSnapshot: initial,
      evaluate: makeEvaluator((discs) => {
        const equipped = discs.find(
          (disc) => disc.uid === 40 && disc.location === characterKey
        )
        return { '1': equipped ? 41 : 40 }
      }),
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'equip') {
          const uid = uidFromActionId(command.equip[0]?.item.id)
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid ? { ...disc, location: characterKey } : disc
          )
        } else if (command.kind === 'upgrade') {
          const uid = uidFromActionId(command.upgrade[0]?.item.id)
          const target = command.upgrade[0]?.targetLevel ?? 0
          snapshotDiscs = snapshotDiscs.map((disc) =>
            disc.uid === uid ? { ...disc, level: target } : disc
          )
        }
        harness.pushSnapshot(snapshotDiscs)
        return outcomeFor(command)
      },
    })

    expect(harness.commands.map((c) => c.kind)).toEqual(['equip', 'upgrade'])
    expect(result.records[0]).toMatchObject({
      action: { kind: 'equip', uid: 40, reason: 'final' },
      status: 'confirmed',
    })
    expect(result.records[1]).toMatchObject({
      action: { kind: 'upgrade', uid: 41 },
      status: 'confirmed',
    })
    expect(result.reason).toBe('budget-exhausted')
  })

  it('stops unconfirmed without deducting when no newer snapshot arrives', async () => {
    const initial = makeSnapshot(1, [makeDisc({ uid: 11 })])
    const harness = makeHarness(initial)
    let executed = 0
    const balances = { ...zeroCost(), discExp: 2400, credits: 3600 }

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances,
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      confirmTimeoutMs: 100,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        executed += 1
        return outcomeFor(command)
      },
    })

    expect(executed).toBe(1)
    expect(harness.waitCalls).toBe(1)
    expect(result.reason).toBe('unconfirmed')
    expect(result.records[0]).toMatchObject({
      status: 'unconfirmed',
      spent: zeroCost(),
    })
    expect(result.balances).toEqual(balances)
    expect(result.snapshot).toBe(initial)
  })

  it('stops immediately when the initial snapshot has no uids', async () => {
    const initial = makeSnapshot(1, [makeDisc({ uid: 12 })], {
      hasUids: false,
    })
    const harness = makeHarness(initial)
    let executed = 0
    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 100_000, credits: 150_000 },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        executed += 1
        return outcomeFor(command)
      },
    })
    expect(result.reason).toBe('live-unusable')
    expect(executed).toBe(0)
  })

  it('stops when the live connection drops while confirming', async () => {
    const initial = makeSnapshot(1, [makeDisc({ uid: 13 })])
    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 2400, credits: 3600 },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: () =>
        Promise.reject(new Error('Live import connection closed')),
      execute: async (_port, command) => outcomeFor(command),
    })
    expect(result.reason).toBe('live-unusable')
    expect(result.records[0]?.status).toBe('unconfirmed')
    expect(result.balances).toEqual({
      ...zeroCost(),
      discExp: 2400,
      credits: 3600,
    })
  })

  it('halts on a failed manager outcome without waiting for a snapshot', async () => {
    const initial = makeSnapshot(1, [makeDisc({ uid: 14 })])
    const harness = makeHarness(initial)
    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 2400, credits: 3600 },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => outcomeFor(command, 'not_found'),
    })
    expect(result.reason).toBe('action-failed')
    expect(harness.waitCalls).toBe(0)
    expect(result.records[0]?.status).toBe('failed')
    expect(result.balances).toEqual({
      ...zeroCost(),
      discExp: 2400,
      credits: 3600,
    })
  })

  it('stops on optimizer failure without executing actions', async () => {
    const initial = makeSnapshot(1, [makeDisc({ uid: 15 })])
    const harness = makeHarness(initial)
    let executed = 0
    const balances = { ...zeroCost(), discExp: 2400, credits: 3600 }
    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances,
      initialSnapshot: initial,
      evaluate: () => Promise.reject(new Error('solver exploded')),
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        executed += 1
        return outcomeFor(command)
      },
    })
    expect(result.reason).toBe('optimizer-error')
    expect(result.message).toContain('solver exploded')
    expect(executed).toBe(0)
    expect(result.balances).toEqual(balances)
    expect(result.records).toEqual([])
  })

  it('stops with optimizer-error when no feasible optimizer build exists', async () => {
    const initial = makeSnapshot(1, [makeDisc({ uid: 16 })])
    const harness = makeHarness(initial)
    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 2400, credits: 3600 },
      initialSnapshot: initial,
      evaluate: () => Promise.resolve(undefined),
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => outcomeFor(command),
    })
    expect(result.reason).toBe('optimizer-error')
    expect(result.records).toEqual([])
  })

  it('never emits or charges tune actions even when tuning is enabled in setup', async () => {
    expect(MIN_MAX_ADVANCED_TUNING_ENABLED).toBe(false)
    const disc = makeDisc({ uid: 17 })
    const initial = makeSnapshot(1, [disc])
    const harness = makeHarness(initial)
    const balances = {
      ...zeroCost(),
      discExp: 2400,
      credits: 3600,
      hiFiMasterCopies: 12,
    }
    const result = await runMinMaxLoop({
      setup: makeSetup({ tuningEnabled: true, weakSlotTargeting: true }),
      balances,
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          harness.pushSnapshot([{ ...disc, level: 3 }])
        }
        return outcomeFor(command)
      },
    })
    expect(harness.commands.some((command) => command.kind === 'tune')).toBe(
      false
    )
    expect(result.spent.hiFiMasterCopies).toBe(0)
    expect(result.records.some((record) => record.action.kind === 'tune')).toBe(
      false
    )
  })

  it('stops on user abort after confirming the in-flight action', async () => {
    const disc = makeDisc({ uid: 20 })
    const initial = makeSnapshot(1, [disc])
    const harness = makeHarness(initial)
    const controller = new AbortController()
    const stageCost = discUpgradeCost('S', 0, 3)

    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: {
        ...zeroCost(),
        discExp: stageCost.discExp * 5,
        credits: stageCost.credits * 5,
      },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      signal: controller.signal,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        harness.commands.push(command)
        if (command.kind === 'upgrade') {
          harness.pushSnapshot([
            {
              ...disc,
              level: command.upgrade[0]!.targetLevel!,
            },
          ])
          controller.abort()
        }
        return outcomeFor(command)
      },
    })

    expect(result.reason).toBe('user-stop')
    expect(result.records).toHaveLength(1)
    expect(result.records[0]).toMatchObject({
      action: { kind: 'upgrade' },
      status: 'confirmed',
      spent: stageCost,
    })
    // The final plan is re-computed from the confirmed post-upgrade snapshot.
    expect(result.plan?.slots[0]?.source.disc.level).toBe(3)
  })

  it('halts with budget-mismatch if a confirmed upgrade costs more than planned', async () => {
    const disc = makeDisc({ uid: 30 })
    const initial = makeSnapshot(1, [disc])
    const harness = makeHarness(initial)
    const result = await runMinMaxLoop({
      setup: makeSetup(),
      balances: { ...zeroCost(), discExp: 2400, credits: 3600 },
      initialSnapshot: initial,
      evaluate: pickFirstPerSlot,
      port: 8765,
      waitForSnapshot: harness.waitForSnapshot,
      execute: async (_port, command) => {
        if (command.kind === 'upgrade') {
          // Captured snapshot shows the disc jumped straight to +6.
          harness.pushSnapshot([{ ...disc, level: 6 }])
        }
        return outcomeFor(command)
      },
    })
    expect(result.reason).toBe('budget-mismatch')
    expect(result.records.at(-1)).toMatchObject({
      action: { kind: 'upgrade' },
      status: 'unconfirmed',
      spent: zeroCost(),
    })
    expect(result.balances).toEqual({
      ...zeroCost(),
      discExp: 2400,
      credits: 3600,
    })
    // Final plan reflects the confirmed snapshot, not the pre-action plan.
    expect(result.plan?.slots[0]?.source.disc.level).toBe(6)
    expect(otherCharacterKey).toBeDefined()
  })
})
