import type { IDisc } from '@zenless-optimizer/zzz/zood'
import { managerSubstats, toDiscDto, validateDiscForManager } from './toDiscDto'

const baseDisc: IDisc = {
  setKey: 'WoodpeckerElectro',
  slotKey: '4',
  rarity: 'S',
  level: 15,
  mainStatKey: 'crit_',
  substats: [
    { key: 'crit_dmg_', upgrades: 2 },
    { key: 'atk_', upgrades: 2 },
    { key: 'def', upgrades: 1 },
    { key: 'hp', upgrades: 1 },
  ],
  location: '',
  lock: false,
  trash: false,
}

describe('toDiscDto', () => {
  it('drops empty and zero-roll substats', () => {
    const disc: IDisc = {
      ...baseDisc,
      substats: [
        ...baseDisc.substats,
        { key: '', upgrades: 0 },
        { key: 'atk', upgrades: 0 },
      ],
    }
    expect(managerSubstats(disc)).toHaveLength(4)
  })

  it('sends roll counts only, never display values', () => {
    const dto = toDiscDto(baseDisc, 'disc_3')
    expect(dto.id).toBe('disc_3')
    expect(dto.substats).toEqual([
      { key: 'crit_dmg_', upgrades: 2 },
      { key: 'atk_', upgrades: 2 },
      { key: 'def', upgrades: 1 },
      { key: 'hp', upgrades: 1 },
    ])
    for (const sub of dto.substats) expect('value' in sub).toBe(false)
  })

  it('omits id when none is given', () => {
    expect('id' in toDiscDto(baseDisc)).toBe(false)
  })
})

describe('validateDiscForManager', () => {
  it('accepts a valid disc', () => {
    expect(validateDiscForManager(baseDisc)).toEqual([])
  })

  it('rejects no substats, duplicates, main-stat collisions, level and count', () => {
    expect(
      validateDiscForManager({ ...baseDisc, substats: [] }).map((i) => i.code)
    ).toEqual(['noSubstats'])

    expect(
      validateDiscForManager({
        ...baseDisc,
        substats: [
          { key: 'atk_', upgrades: 1 },
          { key: 'atk_', upgrades: 2 },
          { key: 'crit_', upgrades: 1 },
        ],
      }).map((i) => i.code)
    ).toEqual(['duplicateSubstat', 'statEqualsMain'])

    expect(
      validateDiscForManager({
        ...baseDisc,
        level: 16,
        substats: [
          { key: 'atk_', upgrades: 1 },
          { key: 'atk', upgrades: 1 },
          { key: 'def', upgrades: 1 },
          { key: 'hp', upgrades: 1 },
          { key: 'def_', upgrades: 1 },
        ],
      }).map((i) => i.code)
    ).toEqual(['tooManySubstats', 'levelTooHigh'])
  })
})
