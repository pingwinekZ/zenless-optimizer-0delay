import {
  computeDiscPatternRarity,
  desiredSubstatsFromWeights,
  getMainStatProbability,
  qualityTierForPotential,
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

  it('maps potential percentages to quality tiers', () => {
    expect(qualityTierForPotential(1)).toBe('prime')
    expect(qualityTierForPotential(0.95)).toBe('prime')
    expect(qualityTierForPotential(0.949)).toBe('solid')
    expect(qualityTierForPotential(0.85)).toBe('solid')
    expect(qualityTierForPotential(0.849)).toBe('filler')
    expect(qualityTierForPotential(0.75)).toBe('filler')
    expect(qualityTierForPotential(0.749)).toBe('fodder')
    expect(qualityTierForPotential(0)).toBe('fodder')
    expect(qualityTierForPotential(Number.NaN)).toBe('fodder')
  })

  it('ranks more desired hits and rarer main stats as rarer patterns', () => {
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
    const twoHits = computeDiscPatternRarity(disc, ['crit_', 'crit_dmg_'])
    const oneHit = computeDiscPatternRarity(disc, ['crit_', 'atk_'])
    const noHits = computeDiscPatternRarity(disc, ['pen'])
    expect(twoHits).toBeLessThan(oneHit)
    expect(oneHit).toBeLessThan(noHits)
    expect(noHits).toBe(1)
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
    const withMain = computeDiscPatternRarity(disc, ['crit_', 'crit_dmg_'])
    const withoutMain = computeDiscPatternRarity(disc, ['crit_dmg_'])
    expect(withMain).toBe(withoutMain)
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
