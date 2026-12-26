import type { ICachedDisc } from '@zenless-optimizer/zzz/db'
import {
  discSubstatScore,
  optimisticDiscAtLevel,
  optimisticDiscPotential,
  optimisticRolls,
} from './potential'

const baseDisc = (overrides: Partial<ICachedDisc> = {}): ICachedDisc => ({
  id: 'disc-1',
  setKey: 'WoodpeckerElectro',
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
  uid: 100,
  ...overrides,
})

const effectiveStats = ['crit_', 'crit_dmg_', 'atk_'] as const
const weights = { crit_: 1, crit_dmg_: 0.8, atk_: 0.5, hp_: 0 }

describe('optimistic Min-Max potential', () => {
  it('allocates future rolls greedily to highest-weight substats up to the cap', () => {
    const disc = baseDisc({
      level: 0,
      substats: [
        { key: 'crit_', upgrades: 1 },
        { key: 'crit_dmg_', upgrades: 1 },
        { key: 'atk_', upgrades: 1 },
        { key: 'hp_', upgrades: 1 },
      ],
    })
    // 5 rolls: 4 more onto crit_ (cap 5), then one onto crit_dmg_.
    expect(optimisticRolls(disc, 5, [...effectiveStats], weights)).toEqual([
      'crit_',
      'crit_',
      'crit_',
      'crit_',
      'crit_dmg_',
    ])
  })

  it('opens new substat slots when the top stat is already capped', () => {
    const disc = baseDisc({
      level: 0,
      substats: [{ key: 'hp', upgrades: 1 }],
    })
    expect(optimisticRolls(disc, 6, [...effectiveStats], weights)).toEqual([
      'crit_',
      'crit_',
      'crit_',
      'crit_',
      'crit_',
      'crit_dmg_',
    ])
  })

  it('only adds rolls provided by the requested level delta', () => {
    const disc = baseDisc({
      level: 12,
      substats: [
        { key: 'crit_', upgrades: 2 },
        { key: 'crit_dmg_', upgrades: 2 },
        { key: 'atk_', upgrades: 2 },
        { key: 'hp_', upgrades: 2 },
      ],
    })
    const at15 = optimisticDiscAtLevel(disc, 15, [...effectiveStats], weights)
    expect(at15.level).toBe(15)
    expect(at15.substats.find((s) => s.key === 'crit_')?.upgrades).toBe(3)
    // Same level is a no-op returning the original object.
    expect(optimisticDiscAtLevel(disc, 12, [...effectiveStats], weights)).toBe(
      disc
    )
    const atCap = optimisticDiscPotential(disc, [...effectiveStats], weights)
    expect(atCap.level).toBe(15)
  })

  it('scores weighted rolls and ignores zero-weight stats', () => {
    expect(discSubstatScore(baseDisc(), [...effectiveStats], weights)).toBe(
      1 + 0.8 + 0.5
    )
  })
})
