import { discTriageSchema } from './DiscTriageEntry'

describe('DiscTriageEntry persisted Min-Max balances', () => {
  it('drops removed tuning selector fields from saved balances', () => {
    const parsed = discTriageSchema.parse({
      minMaxBalances: {
        discExp: 12_000,
        credits: 18_000,
        hiFiMasterCopies: 4,
        tuningCalibrators: 9,
        resonatingCores: 9,
      },
    })
    expect(parsed.minMaxBalances).toEqual({
      discExp: 12_000,
      credits: 18_000,
      hiFiMasterCopies: 4,
    })
    expect(parsed.minMaxBalances).not.toHaveProperty('tuningCalibrators')
    expect(parsed.minMaxBalances).not.toHaveProperty('resonatingCores')
  })

  it('persists the optional weak-slot targeting toggle', () => {
    expect(discTriageSchema.parse({}).minMaxWeakSlotTargeting).toBe(true)
    expect(
      discTriageSchema.parse({ minMaxWeakSlotTargeting: false })
        .minMaxWeakSlotTargeting
    ).toBe(false)
  })

  it('persists the Min-Max character priority toggle', () => {
    expect(discTriageSchema.parse({}).minMaxUseCharacterPriority).toBe(false)
    expect(
      discTriageSchema.parse({ minMaxUseCharacterPriority: true })
        .minMaxUseCharacterPriority
    ).toBe(true)
  })

  it('persists the fast +12 upgrade toggle', () => {
    expect(discTriageSchema.parse({}).minMaxFastUpgradeTo12).toBe(false)
    expect(
      discTriageSchema.parse({ minMaxFastUpgradeTo12: true })
        .minMaxFastUpgradeTo12
    ).toBe(true)
  })

  it('falls back to zero balances for invalid saved data', () => {
    expect(
      discTriageSchema.parse({
        minMaxBalances: { discExp: -5, credits: 'nope' },
      }).minMaxBalances
    ).toEqual({
      discExp: 0,
      credits: 0,
      hiFiMasterCopies: 0,
    })
  })
})
