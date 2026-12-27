import {
  computeDiscQuality,
  desiredSubstatsFromWeights,
  getMainStatProbability,
  qualityTierForRarity,
} from './discQuality'

describe('disc quality tiers', () => {
  it('uses fixed main stats on slots 1-3 and rarer random mains on 4-6', () => {
    expect(getMainStatProbability('1', 'hp')).toBe(1)
    expect(getMainStatProbability('2', 'atk')).toBe(1)
    expect(getMainStatProbability('3', 'def')).toBe(1)
    expect(getMainStatProbability('4', 'crit_')).toBeGreaterThan(0)
    expect(getMainStatProbability('4', 'crit_')).toBeLessThan(
      getMainStatProbability('4', 'atk_')
    )
    expect(getMainStatProbability('5', 'fire_dmg_')).toBeGreaterThan(0)
    expect(getMainStatProbability('6', 'enerRegen_')).toBeGreaterThan(0)
  })

  it('maps rarity to tiers per slot class', () => {
    expect(qualityTierForRarity(0.001, '1')).toBe('prime')
    expect(qualityTierForRarity(0.01, '1')).toBe('prime')
    expect(qualityTierForRarity(0.03, '1')).toBe('solid')
    expect(qualityTierForRarity(0.15, '1')).toBe('filler')
    expect(qualityTierForRarity(0.3, '1')).toBe('fodder')

    expect(qualityTierForRarity(0.004, '4')).toBe('prime')
    expect(qualityTierForRarity(0.015, '4')).toBe('solid')
    expect(qualityTierForRarity(0.08, '4')).toBe('filler')
    expect(qualityTierForRarity(0.2, '4')).toBe('fodder')
  })

  it('ranks more desired hits and rarer main stats as better tiers', () => {
    const disc = {
      slotKey: '1' as const,
      mainStatKey: 'hp' as const,
      substats: [
        { key: 'crit_' as const, upgrades: 0 },
        { key: 'crit_dmg_' as const, upgrades: 0 },
        { key: 'def' as const, upgrades: 0 },
        { key: 'hp_' as const, upgrades: 0 },
      ],
    }
    const twoHits = computeDiscQuality(disc, ['crit_', 'crit_dmg_'])
    const oneHit = computeDiscQuality(disc, ['crit_', 'atk_'])
    const noHits = computeDiscQuality(disc, ['pen'])
    expect(twoHits.rarity).toBeLessThan(oneHit.rarity)
    expect(oneHit.rarity).toBeLessThan(noHits.rarity)
    expect(noHits.rarity).toBe(1)
  })

  it('never counts the main stat as a substat hit', () => {
    const disc = {
      slotKey: '4' as const,
      mainStatKey: 'crit_' as const,
      substats: [
        { key: 'crit_dmg_' as const, upgrades: 0 },
        { key: 'atk_' as const, upgrades: 0 },
        { key: 'def' as const, upgrades: 0 },
        { key: 'hp' as const, upgrades: 0 },
      ],
    }
    const withMain = computeDiscQuality(disc, ['crit_', 'crit_dmg_'])
    const withoutMain = computeDiscQuality(disc, ['crit_dmg_'])
    expect(withMain.rarity).toBe(withoutMain.rarity)
  })

  it('keeps substats with at least half of the top weight', () => {
    expect(
      desiredSubstatsFromWeights(['crit_', 'crit_dmg_', 'atk_', 'pen', 'atk'], {
        crit_: 1.5,
        crit_dmg_: 1.3,
        atk_: 1.3,
        pen: 1.0,
        atk: 0.8,
      })
    ).toEqual(['crit_', 'crit_dmg_', 'atk_', 'pen', 'atk'])
    expect(
      desiredSubstatsFromWeights(['crit_', 'def'], { crit_: 1.5, def: 0.2 })
    ).toEqual(['crit_'])
  })
})
