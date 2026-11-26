import { compileTagMapValues, read } from '@zenless-optimizer/pando/engine'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { mappedStats } from '@zenless-optimizer/zzz/stats'
import { describe, expect, it } from 'vitest'
import {
  charTagMapNodeEntries,
  conditionals,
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

const charKey: CharacterKey = 'Robin'
const dm = mappedStats.char[charKey]

type CondName =
  | 'rousing_aria'
  | 'guardian_aria'
  | 'accent_beat'
  | 'm1_accentBeatDefIgn'
  | 'aftershock_used'
  | 'm6_sharp_dmg'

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
  hpBonus?: number
  conds?: Partial<Record<CondName, number>>
  withTeammate?: boolean
  dst?: CharacterKey
  critMode?: 'avg' | 'crit' | 'nonCrit'
}): Calculator {
  const cond = (name: CondName, value: number) =>
    conditionalEntries(charKey, charKey, null)(name, value)
  const data: TagMapNodeEntries = [
    ...teamData(['Robin', 'Lycaon']),
    ...withMember(
      'Robin',
      ...charTagMapNodeEntries({
        ...BASE_CHAR,
        key: charKey,
        mindscape: opts.mindscape ?? 0,
        core: opts.core ?? BASE_CHAR.core,
      }),
      ...(opts.hpBonus ? [ownBuff.initial.hp.add(opts.hpBonus)] : [])
    ),
    own.common.critMode.add(opts.critMode ?? 'avg'),
    // Enemy data so per-hit formulas (used by the M6 guaranteed-CRIT test)
    // resolve to real damage instead of zero multipliers.
    enemy.common.def.add(953),
    enemyDebuff.common.stun_.add(1.5),
    enemyDebuff.common.unstun_.add(1),
    ...withMember(
      'Lycaon',
      ...charTagMapNodeEntries({ ...BASE_CHAR, key: 'Lycaon' }),
      // Specialty counts are normally injected by the calculator providers
      ownBuff.common.count.withSpecialty('stun').add(opts.withTeammate ? 1 : 0)
    ),
    ...(
      [
        'rousing_aria',
        'guardian_aria',
        'accent_beat',
        'm1_accentBeatDefIgn',
        'aftershock_used',
        'm6_sharp_dmg',
      ] as const
    ).map((name) => cond(name, opts.conds?.[name] ?? 0)),
  ]
  return new Calculator(keys, values, compileTagMapValues(keys, data)).withTag({
    src: opts.dst ?? charKey,
    dst: opts.dst ?? charKey,
  })
}

describe('Robin kit', () => {
  it('core: Rousing Aria scales with core level', () => {
    const on = setupCalc({ conds: { rousing_aria: 1 } })
    expect(on.compute(own.final.common_dmg_).val).toBeCloseTo(
      dm.core.rousingAriaDmg_[6],
      6
    )
    const off = setupCalc({})
    expect(off.compute(own.final.common_dmg_).val).toBeCloseTo(0, 6)
    const core0 = setupCalc({ core: 0, conds: { rousing_aria: 1 } })
    expect(core0.compute(own.final.common_dmg_).val).toBeCloseTo(
      dm.core.rousingAriaDmg_[0],
      6
    )
  })

  it('core: Guardian Aria DEF scales with initial HP and Accent Beat', () => {
    // Effective special level is 11 with no M3/M5 (44 + 3 * 11 = 77 per
    // 1,000 HP, capped at 440 + 30 * 11 = 770).
    const baseDef = setupCalc({}).compute(own.final.def).val
    const belowThreshold = setupCalc({
      hpBonus: 5000,
      conds: { guardian_aria: 1 },
    })
    expect(belowThreshold.compute(own.initial.hp).val).toBeLessThan(16000)
    expect(belowThreshold.compute(own.final.def).val).toBeCloseTo(baseDef, 6)

    const capped = setupCalc({ hpBonus: 20000, conds: { guardian_aria: 1 } })
    expect(capped.compute(own.final.def).val - baseDef).toBeCloseTo(770, 6)

    const accented = setupCalc({
      hpBonus: 20000,
      conds: { guardian_aria: 1, accent_beat: 1 },
    })
    expect(accented.compute(own.final.def).val - baseDef).toBeCloseTo(
      770 * 1.25,
      6
    )

    const ariaOff = setupCalc({ hpBonus: 20000 })
    expect(ariaOff.compute(own.final.def).val).toBeCloseTo(baseDef, 6)
  })

  it('additional ability: Stun squadmates gain ATK', () => {
    const stunAtk = dm.ability.atk + BASE_CHAR.level * dm.ability.atkPerLevel
    const withTeammate = setupCalc({ withTeammate: true, dst: 'Lycaon' })
    const alone = setupCalc({ dst: 'Lycaon' })
    expect(
      withTeammate.compute(own.final.atk).val - alone.compute(own.final.atk).val
    ).toBeCloseTo(Math.min(dm.ability.atkMax, stunAtk), 6)
  })

  it('mindscape 1: Accent Beat spent ignores 20% DEF', () => {
    const m1 = setupCalc({ mindscape: 1, conds: { m1_accentBeatDefIgn: 1 } })
    expect(m1.compute(own.final.defIgn_).val).toBeCloseTo(dm.m1.defIgn_, 6)
    const condOff = setupCalc({ mindscape: 1 })
    expect(condOff.compute(own.final.defIgn_).val).toBeCloseTo(0, 6)
    const m0 = setupCalc({ conds: { m1_accentBeatDefIgn: 1 } })
    expect(m0.compute(own.final.defIgn_).val).toBeCloseTo(0, 6)
    // Accent Beat itself no longer grants DEF ignore at any mindscape
    expect(
      setupCalc({ mindscape: 6, conds: { accent_beat: 1 } }).compute(
        own.final.defIgn_
      ).val
    ).toBeCloseTo(0, 6)
  })

  it('gates the M2 conditional row behind mindscape 2 in the UI', () => {
    // The UI dims/disables a conditional row when the character's mindscape is
    // below `mindscapeRequirement`, so M2's trigger must declare it.
    const conds = conditionals.Robin as unknown as Record<
      string,
      { mindscapeRequirement?: number }
    >
    expect(conds.aftershock_used?.mindscapeRequirement).toBe(2)
    expect(conds.m1_accentBeatDefIgn?.mindscapeRequirement).toBe(1)
    expect(conds.m6_sharp_dmg?.mindscapeRequirement).toBe(6)
    // Core-level effects stay usable at mindscape 0
    expect(conds.rousing_aria?.mindscapeRequirement).toBeUndefined()
    expect(conds.guardian_aria?.mindscapeRequirement).toBeUndefined()
    expect(conds.accent_beat?.mindscapeRequirement).toBeUndefined()
  })

  it('mindscape 2: Aftershock ignores All-Attribute DMG RES', () => {
    const m2 = setupCalc({ mindscape: 2, conds: { aftershock_used: 1 } })
    expect(m2.compute(own.final.resIgn_).val).toBeCloseTo(dm.m2.resIgn_, 6)
    const m1 = setupCalc({ mindscape: 1, conds: { aftershock_used: 1 } })
    expect(m1.compute(own.final.resIgn_).val).toBeCloseTo(0, 6)
  })

  it('mindscape 4: DMG dealt +10%', () => {
    const m4 = setupCalc({ mindscape: 4 })
    expect(m4.compute(own.final.common_dmg_).val).toBeCloseTo(dm.m4.dmg_, 6)
    const m3 = setupCalc({ mindscape: 3 })
    expect(m3.compute(own.final.common_dmg_).val).toBeCloseTo(0, 6)
  })

  it('mindscape 6: Guardian Aria grants Sharp DMG', () => {
    const m6 = setupCalc({ mindscape: 6, conds: { m6_sharp_dmg: 1 } })
    expect(m6.compute(own.final.sharp_dmg_).val).toBeCloseTo(
      dm.m6.sharp_dmg_,
      6
    )
    const noAria = setupCalc({ mindscape: 6 })
    expect(noAria.compute(own.final.sharp_dmg_).val).toBeCloseTo(0, 6)
    const m5 = setupCalc({ mindscape: 5, conds: { m6_sharp_dmg: 1 } })
    expect(m5.compute(own.final.sharp_dmg_).val).toBeCloseTo(0, 6)
  })

  it('mindscape 6: Seismic Chorus is guaranteed to CRIT', () => {
    const formulaDmg = (calc: Calculator, tag: unknown) =>
      calc.compute(read(tag as never, undefined)).val as number
    const ex = formulas.Robin.EXSpecialAttackSeismicChorus_0_dmg.tag
    const basic = formulas.Robin.BasicAttackGentleNotes_0_dmg.tag

    // A guaranteed CRIT hit is worth exactly its always-CRIT value...
    expect(formulaDmg(setupCalc({ mindscape: 6 }), ex)).toBeCloseTo(
      formulaDmg(setupCalc({ mindscape: 6, critMode: 'crit' }), ex),
      4
    )
    // ...while below M6 the expected (average) hit is worth less.
    expect(formulaDmg(setupCalc({ mindscape: 5 }), ex)).toBeLessThan(
      formulaDmg(setupCalc({ mindscape: 5, critMode: 'crit' }), ex)
    )

    // The guarantee is scoped to Seismic Chorus: other skills are unchanged.
    expect(formulaDmg(setupCalc({ mindscape: 6 }), basic)).toBeCloseTo(
      formulaDmg(setupCalc({ mindscape: 5 }), basic),
      4
    )
  })

  it('special: Seismic Chorus Max HP scaling, doubled at M6', () => {
    const hpBonus = 20000
    const calc = setupCalc({ hpBonus })
    const hp = calc.compute(own.initial.hp).val
    // Effective special level 11 (no M3/M5): (44 + 8 * 11)% of Max initial HP
    expect(calc.compute(own.combat.flat_dmg.exSpecial[0]!).val).toBeCloseTo(
      (0.44 + 0.08 * 11) * hp,
      4
    )

    const m6 = setupCalc({ hpBonus, mindscape: 6 })
    const m6Hp = m6.compute(own.initial.hp).val
    // M6 doubles the HP scaling; effective special level is 15 (M3 + M5)
    expect(m6.compute(own.combat.flat_dmg.exSpecial[0]!).val).toBeCloseTo(
      2 * (0.44 + 0.08 * 15) * m6Hp,
      4
    )
  })
})
