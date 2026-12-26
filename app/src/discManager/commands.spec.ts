import type { IDisc } from '@zenless-optimizer/zzz/zood'
import {
  buildEquipCommand,
  buildTuneCommand,
  buildUpgradeCommand,
  chunkCommand,
  commandJobCount,
  filterCommandsByDiscIds,
  filterEquipEntriesForTarget,
} from './commands'
import type { JobItem } from './types'

const disc: IDisc = {
  setKey: 'WoodpeckerElectro',
  slotKey: '4',
  rarity: 'S',
  level: 15,
  mainStatKey: 'crit_',
  substats: [{ key: 'atk_', upgrades: 1 }],
  location: '',
  lock: false,
  trash: false,
}

function items(prefix: string, count: number): JobItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`,
    dto: {
      id: `${prefix}${i}`,
      setKey: disc.setKey,
      slotKey: disc.slotKey,
      rarity: disc.rarity,
      level: disc.level,
      mainStatKey: disc.mainStatKey,
      substats: disc.substats,
    },
  }))
}

describe('chunkCommand', () => {
  it('splits lock instructions into batches, keeping both lists', () => {
    const command = {
      kind: 'lock' as const,
      lock: items('l', 3),
      unlock: items('u', 3),
    }
    const chunks = chunkCommand(command, 4)
    expect(chunks).toHaveLength(2)
    const first = chunks[0]
    const second = chunks[1]
    if (first?.kind !== 'lock' || second?.kind !== 'lock') return
    expect(first.lock.map((i) => i.id)).toEqual(['l0', 'l1', 'l2'])
    expect(first.unlock.map((i) => i.id)).toEqual(['u0'])
    expect(second.lock).toEqual([])
    expect(second.unlock.map((i) => i.id)).toEqual(['u1', 'u2'])
  })

  it('splits a merged lock + dismantle command, keeping all lists', () => {
    const command = {
      kind: 'lock' as const,
      lock: items('l', 2),
      unlock: items('u', 1),
      dismantle: items('d', 2),
    }
    const chunks = chunkCommand(command, 3)
    expect(chunks).toHaveLength(2)
    const [first, second] = chunks
    if (first?.kind !== 'lock' || second?.kind !== 'lock') return
    expect(first.lock.map((i) => i.id)).toEqual(['l0', 'l1'])
    expect(first.unlock.map((i) => i.id)).toEqual(['u0'])
    expect(first.dismantle).toEqual([])
    expect(second.lock).toEqual([])
    expect(second.dismantle?.map((i) => i.id)).toEqual(['d0', 'd1'])
    expect(
      chunks.map((c) =>
        c.kind === 'lock'
          ? c.lock.length + c.unlock.length + (c.dismantle?.length ?? 0)
          : 0
      )
    ).toEqual([3, 2])
  })

  it('splits dismantle and equip lists', () => {
    const dismantle = chunkCommand(
      { kind: 'dismantle', dismantle: items('d', 5) },
      2
    )
    expect(
      dismantle.map((c) => (c.kind === 'dismantle' ? c.dismantle.length : 0))
    ).toEqual([2, 2, 1])

    const equip = chunkCommand(
      {
        kind: 'equip',
        equip: items('e', 3).map((item) => ({ item, location: 'Ellen' })),
      },
      2
    )
    expect(equip).toHaveLength(2)
  })

  it('splits at the manager MaxBatch limit by default', () => {
    const lock = {
      kind: 'lock' as const,
      lock: items('l', 600),
      unlock: items('u', 1),
    }
    const chunks = chunkCommand(lock)
    expect(
      chunks.map((c) =>
        c.kind === 'lock' ? c.lock.length + c.unlock.length : 0
      )
    ).toEqual([300, 300, 1])
    expect(commandJobCount([lock])).toBe(3)
  })

  it('builds single-instruction random tune and upgrade commands', () => {
    expect(
      buildTuneCommand('tune-1', {
        setKey: disc.setKey,
        slotKey: '4',
      })
    ).toEqual({
      kind: 'tune',
      tune: [
        {
          id: 'tune-1',
          setKey: disc.setKey,
          slotKey: '4',
          count: 1,
          after: 'return',
        },
      ],
    })
    expect(
      buildTuneCommand('tune-2', {
        setKey: disc.setKey,
        slotKey: 'random',
      }).tune[0]
    ).toEqual({
      id: 'tune-2',
      setKey: disc.setKey,
      slotKey: 'random',
      count: 1,
      after: 'return',
    })

    const [upgradeItem] = items('u', 1)
    expect(upgradeItem).toBeDefined()
    if (!upgradeItem) return
    expect(buildUpgradeCommand(upgradeItem, 'Ellen', 6)).toEqual({
      kind: 'upgrade',
      upgrade: [
        {
          item: upgradeItem,
          location: 'Ellen',
          targetLevel: 6,
        },
      ],
    })
    const [equipItem] = items('e', 1)
    if (!equipItem) return
    expect(buildEquipCommand([{ id: equipItem.id, disc }], 'Ellen')).toEqual({
      kind: 'equip',
      equip: [
        {
          item: {
            id: equipItem.id,
            dto: expect.objectContaining({ id: equipItem.id }),
          },
          location: 'Ellen',
        },
      ],
    })
  })

  it('filters and chunks tune/upgrade commands by id', () => {
    const tune = {
      kind: 'tune' as const,
      tune: [
        {
          id: 't0',
          setKey: disc.setKey,
          slotKey: '1',
          count: 1 as const,
          after: 'return' as const,
        },
        {
          id: 't1',
          setKey: disc.setKey,
          slotKey: '2',
          count: 1 as const,
          after: 'return' as const,
        },
      ],
    }
    expect(chunkCommand(tune, 1)).toHaveLength(2)
    const filteredTune = filterCommandsByDiscIds([tune], new Set(['t1']))
    expect(filteredTune).toHaveLength(1)
    expect(
      filteredTune[0]?.kind === 'tune' &&
        filteredTune[0].tune.map((entry) => entry.id)
    ).toEqual(['t1'])

    const [first, second] = items('up', 2)
    if (!first || !second) return
    const upgrade = {
      kind: 'upgrade' as const,
      upgrade: [
        { item: first, location: 'Ellen', targetLevel: 3 },
        { item: second, location: 'Ellen', targetLevel: 6 },
      ],
    }
    expect(chunkCommand(upgrade, 1)).toHaveLength(2)
    const filteredUpgrade = filterCommandsByDiscIds([upgrade], new Set(['up1']))
    expect(filteredUpgrade).toHaveLength(1)
    expect(
      filteredUpgrade[0]?.kind === 'upgrade' &&
        filteredUpgrade[0].upgrade.map((entry) => entry.item.id)
    ).toEqual(['up1'])
  })

  it('matches the job count preview to the chunks actually produced', () => {
    const lock = {
      kind: 'lock' as const,
      lock: items('l', 5),
      unlock: items('u', 2),
    }
    const dismantle = { kind: 'dismantle' as const, dismantle: items('d', 3) }
    expect(commandJobCount([lock, dismantle], 4)).toBe(
      chunkCommand(lock, 4).length + chunkCommand(dismantle, 4).length
    )
  })
})

describe('filterEquipEntriesForTarget', () => {
  const entry = (id: string, location: string) => ({
    id,
    disc: { ...disc, location },
  })

  it('skips discs already equipped by the target and keeps the rest', () => {
    const entries = [
      entry('slot1', 'Ellen'),
      entry('slot2', ''),
      entry('slot3', 'Lycaon'),
      entry('slot4', 'Ellen'),
    ]
    expect(
      filterEquipEntriesForTarget(entries, 'Ellen').map((e) => e.id)
    ).toEqual(['slot2', 'slot3'])
  })

  it('returns nothing when every disc is already equipped by the target', () => {
    expect(
      filterEquipEntriesForTarget([entry('slot1', 'Ellen')], 'Ellen')
    ).toEqual([])
  })
})

describe('filterCommandsByDiscIds', () => {
  it('keeps only failed instructions and drops empty commands', () => {
    const commands = [
      { kind: 'lock' as const, lock: items('l', 2), unlock: items('u', 2) },
      { kind: 'dismantle' as const, dismantle: items('d', 2) },
      {
        kind: 'equip' as const,
        equip: items('e', 2).map((item) => ({ item, location: 'Ellen' })),
      },
    ]
    const filtered = filterCommandsByDiscIds(
      commands,
      new Set(['l1', 'u0', 'd0', 'e1'])
    )
    expect(filtered).toHaveLength(3)
    const [lock, dismantle, equip] = filtered
    expect(lock?.kind === 'lock' && lock.lock.map((i) => i.id)).toEqual(['l1'])
    expect(lock?.kind === 'lock' && lock.unlock.map((i) => i.id)).toEqual([
      'u0',
    ])
    expect(
      dismantle?.kind === 'dismantle' && dismantle.dismantle.map((i) => i.id)
    ).toEqual(['d0'])
    expect(
      equip?.kind === 'equip' && equip.equip.map((e) => e.item.id)
    ).toEqual(['e1'])

    expect(filterCommandsByDiscIds(commands, new Set(['missing']))).toEqual([])
    expect(
      filterCommandsByDiscIds(
        [{ kind: 'lock', lock: items('l', 1), unlock: items('u', 1) }],
        new Set(['l0'])
      )
    ).toEqual([
      {
        kind: 'lock',
        lock: [expect.objectContaining({ id: 'l0' })],
        unlock: [],
        dismantle: [],
      },
    ])
  })
})
