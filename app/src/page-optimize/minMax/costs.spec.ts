import {
  costTableIssues,
  discUpgradeCost,
  materialKeys,
  nextStageLevel,
  remainingStageLevels,
  tuneCost,
  zeroCost,
} from './costs'

describe('Min-Max material cost tables', () => {
  it('has complete level tables for every rarity', () => {
    expect(costTableIssues()).toEqual([])
  })

  it('matches total upgrade EXP and 1.5x credits for each rarity', () => {
    expect(discUpgradeCost('S', 0, 15)).toEqual({
      ...zeroCost(),
      discExp: 48000,
      credits: 72000,
    })
    expect(discUpgradeCost('A', 0, 12)).toEqual({
      ...zeroCost(),
      discExp: 24000,
      credits: 36000,
    })
    expect(discUpgradeCost('B', 0, 9)).toEqual({
      ...zeroCost(),
      discExp: 8000,
      credits: 12000,
    })
  })

  it('charges only the delta between levels', () => {
    const whole = discUpgradeCost('S', 0, 9)
    const first = discUpgradeCost('S', 0, 6)
    const second = discUpgradeCost('S', 6, 9)
    expect(second.discExp).toBe(whole.discExp - first.discExp)
    expect(second.credits).toBe(whole.credits - first.credits)
  })

  it('rejects impossible upgrade ranges', () => {
    expect(() => discUpgradeCost('S', 15, 15)).not.toThrow()
    expect(() => discUpgradeCost('S', 16, 16)).toThrow(RangeError)
    expect(() => discUpgradeCost('S', 12, 9)).toThrow(RangeError)
    expect(() => discUpgradeCost('B', 0, 10)).toThrow(RangeError)
  })

  it('lists next multiples of three above the current level', () => {
    expect(remainingStageLevels('S', 0)).toEqual([3, 6, 9, 12, 15])
    expect(remainingStageLevels('S', 4)).toEqual([6, 9, 12, 15])
    expect(remainingStageLevels('A', 10)).toEqual([12])
    expect(remainingStageLevels('B', 9)).toEqual([])
    expect(nextStageLevel('S', 12)).toBe(15)
    expect(nextStageLevel('S', 15)).toBeUndefined()
  })

  it('prices random Advanced Tuning and higher-cost partition targeting', () => {
    expect(materialKeys).toEqual(['discExp', 'credits', 'hiFiMasterCopies'])
    expect(tuneCost({ slotKey: 'random' })).toEqual({
      ...zeroCost(),
      hiFiMasterCopies: 3,
    })
    expect(tuneCost({ slotKey: '' })).toEqual({
      ...zeroCost(),
      hiFiMasterCopies: 3,
    })
    expect(tuneCost({ slotKey: '4' })).toEqual({
      ...zeroCost(),
      hiFiMasterCopies: 6,
    })
    expect(tuneCost({ slotKey: '2' })).toEqual({
      ...zeroCost(),
      hiFiMasterCopies: 6,
    })
  })
})
