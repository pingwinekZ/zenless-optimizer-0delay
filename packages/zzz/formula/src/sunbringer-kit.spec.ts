import { compileTagMapValues, read } from '@zenless-optimizer/pando/engine'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { mappedStats } from '@zenless-optimizer/zzz/stats'
import { describe, expect, it } from 'vitest'
import {
  charTagMapNodeEntries,
  own,
  ownBuff,
  Sunbringer,
  teamData,
  withMember,
} from '.'
import { Calculator } from './calculator'
import { keys, values } from './data'
import type { TagMapNodeEntries } from './data/util'
import { conditionalEntries, enemy, enemyDebuff } from './data/util'

const charKey: CharacterKey = 'Sunbringer'
const dm = mappedStats.char[charKey]

// Sunbringer's core stat boost at core 6 is CRIT Rate +28.8% (`coreStats`)
const CORE6_CRIT_ = 0.288
// Universal Armorer base Laceration DMG is 150%
const ARMORER_BASE_LACERATION_ = 1.5

function setupCalc(opts: {
  mindscape?: number
  teammates?: boolean
  eternalDay?: boolean
  allWishesUnited?: boolean
}): Calculator {
  const members = opts.teammates
    ? (['Sunbringer', 'Lycaon'] as const)
    : (['Sunbringer'] as const)
  const cond = (name: string, value: number) =>
    conditionalEntries(charKey, charKey, null)(name, value)
  const data: TagMapNodeEntries = [
    ...teamData(members),
    ...withMember(
      'Sunbringer',
      ...charTagMapNodeEntries({
        level: 60,
        promotion: 5,
        key: charKey,
        mindscape: opts.mindscape ?? 0,
        basic: 11,
        dodge: 11,
        special: 11,
        chain: 11,
        assist: 11,
        core: 6,
      }),
      // Specialty counts are normally injected by the calculator providers
      ownBuff.common.count.withSpecialty('armorer').add(1)
    ),
    ...(opts.teammates
      ? [
          ...withMember(
            'Lycaon',
            ...charTagMapNodeEntries({
              level: 60,
              promotion: 5,
              key: 'Lycaon',
              mindscape: 0,
              basic: 11,
              dodge: 11,
              special: 11,
              chain: 11,
              assist: 11,
              core: 6,
            }),
            ownBuff.common.count.withSpecialty('stun').add(1)
          ),
        ]
      : []),
    own.common.critMode.add('avg'),
    enemy.common.def.add(953),
    enemy.common.lvl.add(100),
    enemy.common.res_.fire.add(0.1),
    enemyDebuff.common.resRed_.fire.add(0.15),
    enemyDebuff.common.dmgInc_.add(0.1),
    enemyDebuff.common.dmgRed_.add(0.15),
    enemyDebuff.common.stun_.add(1.5),
    enemyDebuff.common.unstun_.add(1),
    cond('eternal_day', opts.eternalDay === false ? 0 : 1),
    cond('all_wishes_united', opts.allWishesUnited === false ? 0 : 1),
  ]
  return new Calculator(keys, values, compileTagMapValues(keys, data)).withTag({
    src: charKey,
    dst: charKey,
  })
}

const val = (calc: Calculator, tag: unknown) =>
  calc.compute(read(tag as never)).val as number

describe('Sunbringer kit', () => {
  it('core: CD to CR conversion, core CR and Eternal Day', () => {
    const on = setupCalc({})
    const critDmg = val(on, own.initial.crit_dmg_.tag)
    // 5% base + 28.8% core stat + 0.35% CR per 1% initial CRIT DMG
    expect(val(on, own.initial.crit_.tag)).toBeCloseTo(
      0.05 + CORE6_CRIT_ + critDmg * 0.35,
      6
    )
    expect(val(on, own.combat.crit_.tag)).toBeCloseTo(
      dm.core.eternalDayCrit_[6],
      6
    )
    expect(val(on, own.final.defIgn_.tag)).toBeCloseTo(
      dm.core.eternalDayDefIgn_[6],
      6
    )

    const off = setupCalc({ eternalDay: false })
    expect(val(off, own.combat.crit_.tag)).toBeCloseTo(0, 6)
    expect(val(off, own.final.defIgn_.tag)).toBeCloseTo(0, 6)
  })

  it('additional ability: Armorer Laceration DMG needs a qualifying teammate', () => {
    const on = setupCalc({ teammates: true })
    expect(val(on, own.final.laceration_dmg_.tag)).toBeCloseTo(
      ARMORER_BASE_LACERATION_ + dm.ability.lacerationDmg_,
      6
    )
    const noTeammate = setupCalc({ teammates: false })
    expect(val(noTeammate, own.final.laceration_dmg_.tag)).toBeCloseTo(
      ARMORER_BASE_LACERATION_,
      6
    )
    const condOff = setupCalc({ teammates: true, allWishesUnited: false })
    expect(val(condOff, own.final.laceration_dmg_.tag)).toBeCloseTo(
      ARMORER_BASE_LACERATION_,
      6
    )
  })

  it('mindscapes 1, 4 and 6', () => {
    const m6 = setupCalc({ mindscape: 6 })
    expect(val(m6, own.final.gashBuildup_.tag)).toBeCloseTo(
      dm.m1.gashBuildup_,
      6
    )
    expect(val(m6, own.final.resIgn_.fire.tag)).toBeCloseTo(
      dm.m1.fire_resIgn_,
      6
    )
    expect(val(m6, own.final.common_dmg_.tag)).toBeCloseTo(dm.m4.dmg_, 6)
    expect(val(m6, own.final.defIgn_.tag)).toBeCloseTo(
      dm.core.eternalDayDefIgn_[6] + dm.m6.defIgn_,
      6
    )

    const m0 = setupCalc({ mindscape: 0 })
    expect(val(m0, own.final.gashBuildup_.tag)).toBeCloseTo(0, 6)
    expect(val(m0, own.final.resIgn_.fire.tag)).toBeCloseTo(0, 6)
    expect(val(m0, own.final.common_dmg_.tag)).toBeCloseTo(0, 6)
    expect(val(m0, own.final.defIgn_.tag)).toBeCloseTo(
      dm.core.eternalDayDefIgn_[6],
      6
    )
  })

  it("core: Dracaene's Defensive Assist Daze +50%", () => {
    const calc = setupCalc({})
    expect(val(calc, own.final.dazeInc_.defensiveAssist[0].tag)).toBeCloseTo(
      dm.core.defensiveAssistDazeInc_[6],
      6
    )
    // Only the Defensive Assist is boosted
    expect(val(calc, own.final.dazeInc_.assistFollowUp[0].tag)).toBeCloseTo(
      0,
      6
    )
  })

  it("core: Eldreda's and Lindverne's Assist Follow-Up buffs", () => {
    const calc = setupCalc({})
    const { formulas } = Sunbringer
    const assistMult = (param: {
      DamagePercentage: number
      DamagePercentageGrowth: number
    }) => param.DamagePercentage + 10 * param.DamagePercentageGrowth
    const assist = dm.assist as Record<
      string,
      readonly {
        DamagePercentage: number
        DamagePercentageGrowth: number
        AttributeInfliction: number
      }[]
    >
    const normalized = (name: string, kind: 'dmg' | 'gashBuildup') => {
      const formula = (
        formulas as unknown as Record<string, { tag: unknown; _kind?: never }>
      )[`${name}_0_${kind}`]
      const value = val(calc, formula.tag)
      const base =
        kind === 'dmg'
          ? assistMult(assist[name]![0])
          : assist[name]![0].AttributeInfliction / 100
      return value / base
    }

    const eldredaDmg = normalized('AssistFollowUpUnwaveringDevotion', 'dmg')
    const lindverneDmg = normalized('AssistFollowUpUnfalteringZeal', 'dmg')
    const dracaeneDmg = normalized('AssistFollowUpLighthouseInTheSky', 'dmg')
    expect(eldredaDmg / dracaeneDmg).toBeCloseTo(1.2, 6)
    expect(lindverneDmg / dracaeneDmg).toBeCloseTo(1.2, 6)

    const eldredaGash = normalized(
      'AssistFollowUpUnwaveringDevotion',
      'gashBuildup'
    )
    const lindverneGash = normalized(
      'AssistFollowUpUnfalteringZeal',
      'gashBuildup'
    )
    const dracaeneGash = normalized(
      'AssistFollowUpLighthouseInTheSky',
      'gashBuildup'
    )
    expect(eldredaGash / dracaeneGash).toBeCloseTo(1.15, 6)
    expect(lindverneGash / dracaeneGash).toBeCloseTo(1.15, 6)

    // The Gash Buildup bonus is scoped to the two follow-up skills: any other
    // skill keeps its unmodified Gash Buildup (no global +15%).
    const basicGash =
      val(calc, Sunbringer.formulas.BasicAttackThornbreak_0_gashBuildup.tag) /
      (dm.basic.BasicAttackThornbreak[0].AttributeInfliction / 100)
    expect(basicGash).toBeCloseTo(1, 6)
  })

  it('skill formulas are DEF-scaled Fire Sharp DMG', () => {
    const calc = setupCalc({})
    const def = val(calc, own.final.def.tag)
    const formula = Sunbringer.formulas.BasicAttackThornbreak_0_dmg
    expect(val(calc, formula.tag)).toBeGreaterThan(def)
    expect(formula.tag.q).toBe('sharpDmg')
    expect(formula.tag.attribute).toBe('fire')
    expect(formula.tag.damageType1).toBe('basic')
  })
})
