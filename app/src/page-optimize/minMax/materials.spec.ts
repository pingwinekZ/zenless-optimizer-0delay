import { zeroCost } from './costs'
import {
  balancesFromCapturedMaterials,
  capsFromCapturedMaterials,
  clampBalancesToCaps,
  equivalentFullUpgradeDiscs,
} from './materials'

describe('Min-Max captured material mapping', () => {
  it('maps Dennies, Plating Agents and Hi-Fi copies into resource caps', () => {
    expect(capsFromCapturedMaterials(undefined)).toEqual({})
    expect(
      capsFromCapturedMaterials({
        dennies: 123_456,
        moldedPlatingAgent: 2,
        crystallizedPlatingAgent: 3,
        etherPlatingAgent: 4,
        hifiMasterCopy: 7,
      })
    ).toEqual({
      credits: 123_456,
      discExp: 2 * 100 + 3 * 500 + 4 * 2000,
      hiFiMasterCopies: 7,
    })
  })

  it('leaves resources without captured keys uncapped instead of zeroing them', () => {
    expect(capsFromCapturedMaterials({ dennies: 0 })).toEqual({
      credits: 0,
    })
    expect(capsFromCapturedMaterials({ moldedPlatingAgent: 5 })).toEqual({
      discExp: 500,
    })
    expect(capsFromCapturedMaterials({ moldedPlatingAgent: 0 })).toEqual({
      discExp: 0,
    })
  })

  it('defaults known resources to captured amounts and falls back for unknown ones', () => {
    expect(
      balancesFromCapturedMaterials(
        { dennies: 5000, etherPlatingAgent: 2 },
        {
          ...zeroCost(),
          credits: 999,
          discExp: 111,
          hiFiMasterCopies: 4,
        }
      )
    ).toEqual({
      discExp: 4000,
      credits: 5000,
      hiFiMasterCopies: 4,
    })
  })

  it('converts Drive Disc EXP into equivalent +0 to +15 discs', () => {
    expect(equivalentFullUpgradeDiscs(48_000)).toBe(1)
    expect(equivalentFullUpgradeDiscs(421_048)).toBeCloseTo(421_048 / 48_000)
    expect(equivalentFullUpgradeDiscs(0)).toBe(0)
  })

  it('clamps balances down to caps without raising them', () => {
    expect(
      clampBalancesToCaps(
        {
          discExp: 10_000,
          credits: 500,
          hiFiMasterCopies: 2,
        },
        { credits: 1000, hiFiMasterCopies: 1 }
      )
    ).toEqual({
      discExp: 10_000,
      credits: 500,
      hiFiMasterCopies: 1,
    })
  })
})
