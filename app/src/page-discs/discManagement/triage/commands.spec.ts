import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import { buildTriageCommands, countTriageInstructions } from './commands'
import type { TriageDecision } from './engine'

function decision(
  id: string,
  bucket: TriageDecision['bucket'],
  lock = false
): TriageDecision {
  const disc: ICachedDisc = {
    id,
    setKey: 'WoodpeckerElectro',
    slotKey: '4',
    rarity: 'S',
    level: 15,
    mainStatKey: 'crit_',
    substats: [{ key: 'atk_', upgrades: 1 }],
    location: '',
    lock,
    trash: false,
  }
  return {
    id,
    disc,
    bucket,
    reason: 'keepAboveThreshold',
    override: null,
    bestCharacterKey: null,
    characterKeys: [],
    bestMaxPotential: 0,
    bestCurrentScore: 0,
  }
}

describe('buildTriageCommands', () => {
  it('combines locks, unlocks and discards into one merged job', () => {
    const commands = buildTriageCommands([
      decision('a', 'lock'),
      decision('b', 'unlock', true),
      decision('c', 'discard'),
      decision('d', 'keep'),
    ])
    expect(commands.map((c) => c.kind)).toEqual(['lock'])
    const [lock] = commands
    if (lock?.kind !== 'lock') return
    expect(lock.lock.map((i) => i.id)).toEqual(['a'])
    expect(lock.unlock.map((i) => i.id)).toEqual(['b'])
    expect(lock.dismantle?.map((i) => i.id)).toEqual(['c'])
  })

  it('marks a locked discard target in the same job without a separate unlock', () => {
    const commands = buildTriageCommands([decision('x', 'discard', true)])
    expect(commands).toHaveLength(1)
    const [lock] = commands
    if (lock?.kind !== 'lock') throw new Error('expected one merged job')
    expect(lock.unlock).toEqual([])
    expect(lock.dismantle).toHaveLength(1)
    expect(lock.dismantle?.[0].dto.lock).toBe(false)
  })

  it('reports the auto-unlock note without adding a separate instruction', () => {
    const decisions = [
      decision('a', 'lock'),
      decision('b', 'unlock', true),
      decision('c', 'discard'),
      decision('d', 'discard', true),
    ]
    expect(countTriageInstructions(decisions)).toEqual({
      lock: 1,
      unlock: 1,
      discard: 2,
      implicitUnlock: 1,
    })
    // Every counted instruction actually reaches the merged command.
    const commands = buildTriageCommands(decisions)
    const total = commands.reduce(
      (sum, c) =>
        sum +
        (c.kind === 'lock'
          ? c.lock.length + c.unlock.length + (c.dismantle?.length ?? 0)
          : c.kind === 'dismantle'
            ? c.dismantle.length
            : c.equip.length),
      0
    )
    expect(total).toBe(4)
  })
})
