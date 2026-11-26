import { compileTagMapValues, read } from '@zenless-optimizer/pando/engine'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allStats, mappedStats } from '@zenless-optimizer/zzz/stats'
import { describe, expect, it } from 'vitest'
import {
  buffs,
  charTagMapNodeEntries,
  formulas,
  own,
  ownBuff,
  teamData,
  withMember,
} from '.'
import { Calculator } from './calculator'
import { keys, values } from './data'
import type { TagMapNodeEntries } from './data/util'
import { conditionalEntries, enemy, enemyDebuff } from './data/util'

const charKey: CharacterKey = 'Kafka'
const dm = mappedStats.char[charKey]

const BASE_CHAR = {
  level: 60,
  promotion: 5,
  mindscape: 0,
  basic: 11,
  dodge: 11,
  special: 11,
  chain: 11,
  assist: 11,
  core: 6,
} as const

function setupCalc(opts: {
  mindscape?: number
  core?: number
  huntersOverture?: number
  erBonus?: number
  withTeammate?: boolean
  basic?: number
  special?: number
  chain?: number
}): Calculator {
  const cond = (name: 'hunters_overture', value: number) =>
    conditionalEntries(charKey, charKey, null)(name, value)
  const data: TagMapNodeEntries = [
    ...teamData(['Kafka', 'Nicole']),
    ...withMember(
      'Kafka',
      ...charTagMapNodeEntries({
        ...BASE_CHAR,
        key: charKey,
        mindscape: opts.mindscape ?? 0,
        core: opts.core ?? BASE_CHAR.core,
        basic: opts.basic ?? BASE_CHAR.basic,
        special: opts.special ?? BASE_CHAR.special,
        chain: opts.chain ?? BASE_CHAR.chain,
      }),
      ownBuff.common.count.withSpecialty('anomaly').add(1),
      ...(opts.erBonus ? [ownBuff.initial.enerRegen_.add(opts.erBonus)] : [])
    ),
    own.common.critMode.add('avg'),
    // Enemy data so per-hit formulas resolve to real damage.
    enemy.common.def.add(953),
    enemyDebuff.common.stun_.add(1.5),
    enemyDebuff.common.unstun_.add(1),
    ...withMember(
      'Nicole',
      ...charTagMapNodeEntries({ ...BASE_CHAR, key: 'Nicole' }),
      ownBuff.common.count
        .withSpecialty('support')
        .add(opts.withTeammate === false ? 0 : 1)
    ),
    cond('hunters_overture', opts.huntersOverture ?? 0),
  ]
  return new Calculator(keys, values, compileTagMapValues(keys, data)).withTag({
    src: charKey,
    dst: charKey,
  })
}

function formulaValue(calc: Calculator, tag: any) {
  return calc.compute(read(tag, undefined)).val
}

describe('Kafka kit', () => {
  it('core: Anomaly Proficiency scales with core level', () => {
    const core1 = setupCalc({ core: 1 }).compute(own.final.anomProf).val
    const core6 = setupCalc({ core: 6 }).compute(own.final.anomProf).val
    // Core params cover the passive's AP bonus; coreStats cover the stat table.
    const coreStats = allStats.char[charKey].coreStats
    expect(core6 - core1).toBeCloseTo(
      dm.core.anomProf[6] -
        dm.core.anomProf[1] +
        (coreStats[5].anomProf - coreStats[0].anomProf),
      6
    )
  })

  it('ability: AM from initial Energy Regen above 1.2, capped at 140', () => {
    const base = setupCalc({}).compute(own.final.anomMas).val
    // Energy Regen is a multiplicative stat: +10% moves 1.2 to 1.32, one
    // 0.12 step above the 1.2 threshold.
    const oneStep = setupCalc({ erBonus: 0.1 }).compute(own.final.anomMas).val
    const twoSteps = setupCalc({ erBonus: 0.2 }).compute(own.final.anomMas).val
    expect(oneStep - base).toBeCloseTo(10, 6)
    expect(twoSteps - base).toBeCloseTo(20, 6)
    const capped = setupCalc({ erBonus: 3 }).compute(own.final.anomMas).val
    expect(capped - base).toBeCloseTo(dm.ability.anomMas_max, 6)
    const noTeammate = setupCalc({ erBonus: 0.2, withTeammate: false }).compute(
      own.final.anomMas
    ).val
    expect(noTeammate - base).toBeCloseTo(0, 6)
  })

  it('core: Disorder gains an extra Stun DMG Multiplier', () => {
    const core1 = setupCalc({ core: 1 })
    const core6 = setupCalc({ core: 6 })
    // Modelled as a Disorder-only DMG increase: normalising by Anomaly DMG
    // cancels the ATK/AP changes from the core stat table.
    const disorder = formulas.Kafka.disorderDmgInst_electric.tag
    const anomaly = formulas.Kafka.anomalyDmgInst.tag
    const coreRatio =
      formulaValue(core6, disorder) / formulaValue(core6, anomaly)
    const baseRatio =
      formulaValue(core1, disorder) / formulaValue(core1, anomaly)
    expect(coreRatio / baseRatio).toBeCloseTo(
      (1 + dm.core.disorderStunMult_[6]) / (1 + dm.core.disorderStunMult_[1]),
      4
    )
    // The sheet's display row reports the multiplier, not the raw stat name.
    expect(formulaValue(core6, buffs.Kafka.core_disorder_dmg_.tag)).toBeCloseTo(
      dm.core.disorderStunMult_[6],
      6
    )
  })

  it('mindscape 1: squad Disorder DMG +25%', () => {
    const tag = formulas.Kafka.disorderDmgInst_electric.tag
    const m0 = formulaValue(setupCalc({}), tag)
    const m1 = formulaValue(setupCalc({ mindscape: 1 }), tag)
    const coreBonus = dm.core.disorderStunMult_[6]
    expect(m1 / m0).toBeCloseTo(
      (1 + coreBonus + dm.m1.disorder_dmg_) / (1 + coreBonus),
      4
    )
  })

  it("mindscape 2: Hunter's Overture grants AP +35 and DMG +25%", () => {
    const off = setupCalc({ mindscape: 2 })
    const on = setupCalc({ mindscape: 2, huntersOverture: 1 })
    expect(
      on.compute(own.final.anomProf).val - off.compute(own.final.anomProf).val
    ).toBeCloseTo(dm.m2.anomProf, 6)
    expect(
      on.compute(own.final.common_dmg_).val -
        off.compute(own.final.common_dmg_).val
    ).toBeCloseTo(dm.m2.dmg_, 6)
    const m1 = setupCalc({ mindscape: 1, huntersOverture: 1 })
    expect(
      m1.compute(own.final.anomProf).val -
        setupCalc({ mindscape: 1 }).compute(own.final.anomProf).val
    ).toBeCloseTo(0, 6)
  })

  it('mindscape 1: Lightning Surge ignores RES, other Disorder does not', () => {
    const surge = formulas.Kafka.lightningSurgeDmg.tag
    const polarity = formulas.Kafka.ultimatePolarityDmg.tag
    const surgeRatio =
      formulaValue(setupCalc({ mindscape: 1 }), surge) /
      formulaValue(setupCalc({}), surge)
    const polarityRatio =
      formulaValue(setupCalc({ mindscape: 1 }), polarity) /
      formulaValue(setupCalc({}), polarity)
    // Polarity Disorder only gains the squad Disorder DMG +25% (additive
    // with the core Disorder bonus).
    const coreBonus = dm.core.disorderStunMult_[6]
    expect(polarityRatio).toBeCloseTo(
      (1 + coreBonus + dm.m1.disorder_dmg_) / (1 + coreBonus),
      4
    )
    // Lightning Surge additionally ignores All-Attribute RES.
    expect(surgeRatio).toBeGreaterThan(polarityRatio)
    expect(
      formulaValue(setupCalc({ mindscape: 1 }), buffs.Kafka.m1_resIgn_.tag)
    ).toBeCloseTo(dm.m1.resIgn_, 6)
  })

  it('mindscape 6: Recitative and its Lightning Surge ignore DEF', () => {
    const recitative =
      formulas.Kafka.EXSpecialAttackNocturneHuntRecitative_0_dmg.tag
    const aria = formulas.Kafka.EXSpecialAttackNocturneHuntAria_0_dmg.tag
    const m5 = setupCalc({ mindscape: 5 })
    const m6 = setupCalc({ mindscape: 6 })
    expect(formulaValue(m5, recitative)).toBeGreaterThan(0)
    expect(formulaValue(m6, recitative)).toBeGreaterThan(
      formulaValue(m5, recitative)
    )
    expect(dm.m6.defIgn_).toBeCloseTo(0.12, 6)
    expect(formulaValue(m6, aria)).toBeCloseTo(formulaValue(m5, aria), 6)
    // Both display rows report the 12% DEF ignore, and only at M6.
    expect(formulaValue(m6, buffs.Kafka.m6_defIgn_exSpecial_.tag)).toBeCloseTo(
      dm.m6.defIgn_,
      6
    )
    expect(formulaValue(m6, buffs.Kafka.m6_defIgn_.tag)).toBeCloseTo(
      dm.m6.defIgn_,
      6
    )
    expect(formulaValue(m5, buffs.Kafka.m6_defIgn_.tag)).toBeCloseTo(0, 6)
    // Recitative's Lightning Surge inherits the DEF ignore; other Disorder
    // instances do not.
    const recitativeSurge = formulas.Kafka.recitativeLightningSurgeDmg.tag
    expect(formulaValue(m6, recitativeSurge)).toBeGreaterThan(
      formulaValue(m5, recitativeSurge)
    )
    const coreSurge = formulas.Kafka.lightningSurgeDmg.tag
    expect(formulaValue(m6, coreSurge)).toBeCloseTo(
      formulaValue(m5, coreSurge),
      6
    )
  })

  it('core: Lightning Surge scales with core level', () => {
    const tag = formulas.Kafka.lightningSurgeDmg.tag
    const core1 = formulaValue(setupCalc({ core: 1 }), tag)
    const core6 = formulaValue(setupCalc({ core: 6 }), tag)
    expect(core1).toBeGreaterThan(0)
    expect(core6).toBeGreaterThan(core1)
  })

  it('lists one Disorder target per skill source', () => {
    const calc = setupCalc({ mindscape: 4 })
    const names = [
      'tortureLightningSurgeDmg',
      'discordantEchoPolarityDmg',
      'recitativeLightningSurgeDmg',
      'ultimatePolarityDmg',
    ] as const
    for (const name of names) {
      expect(formulaValue(calc, formulas.Kafka[name].tag)).toBeGreaterThan(0)
    }
    // The ultimate and Discordant Echo share the same Disorder scaling, while
    // Recitative has its own higher Disorder ratio.
    expect(
      formulaValue(calc, formulas.Kafka.ultimatePolarityDmg.tag)
    ).toBeCloseTo(
      formulaValue(calc, formulas.Kafka.discordantEchoPolarityDmg.tag),
      6
    )
  })

  it('skill Disorder targets scale their AP component with skill level', () => {
    const cases = [
      ['tortureLightningSurgeDmg', { basic: 11 }, { basic: 12 }],
      ['discordantEchoPolarityDmg', { basic: 11 }, { basic: 12 }],
      ['recitativeLightningSurgeDmg', { special: 11 }, { special: 12 }],
      ['ultimatePolarityDmg', { chain: 11 }, { chain: 12 }],
    ] as const
    for (const [name, low, high] of cases) {
      const tag = formulas.Kafka[name].tag
      expect(formulaValue(setupCalc(high), tag)).toBeGreaterThan(
        formulaValue(setupCalc(low), tag)
      )
    }
  })
})
