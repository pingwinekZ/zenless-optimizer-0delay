import {
  cmpGE,
  max,
  min,
  type NumNode,
  prod,
  subscript,
  sum,
} from '@zenless-optimizer/pando/engine'
import { type CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allStats, mappedStats } from '@zenless-optimizer/zzz/stats'
import {
  allBoolConditionals,
  customAnomalyDmg,
  own,
  ownBuff,
  percent,
  register,
  registerBuff,
  team,
  teamBuff,
} from '../../util'
import {
  dmgDazeAndAnomOverride,
  entriesForChar,
  registerAllDmgDazeAndAnom,
} from '../util'

const key: CharacterKey = 'Kafka'
const data_gen = allStats.char[key]
const dm = mappedStats.char[key]

const { char } = own

const { hunters_overture } = allBoolConditionals(key, undefined, {
  hunters_overture: 2,
})

const exSpecialTag = {
  attribute: data_gen.attribute,
  damageType1: 'exSpecial',
} as const
const disorderTag = {
  attribute: data_gen.attribute,
  damageType1: 'disorder',
} as const

// Additional Ability: another squad member is Support or Anomaly.
// Kafka is Anomaly, so a squad count of 2 covers "another qualifying member".
const abilityCheck = (node: NumNode | number) =>
  cmpGE(
    sum(
      team.common.count.withSpecialty('anomaly'),
      team.common.count.withSpecialty('support')
    ),
    2,
    node
  )

// Core: Anomaly Proficiency +42..84
const core_anomProf = ownBuff.combat.anomProf.add(
  subscript(char.core, dm.core.anomProf)
)

// Core ¶3/¶4: Disorder DMG gains an extra 20%..40% special Stun DMG Multiplier
// (even against non-Stunned enemies). The engine has no per-damage-type stun
// multiplier, so it is modelled as a squad-wide, Disorder-only DMG increase,
// which matches the ×1.4 the extra multiplier gives a non-Stunned target.
const core_disorder_dmg_ = teamBuff.combat.dmg_.addWithDmgType(
  'disorder',
  percent(subscript(char.core, dm.core.disorderStunMult_))
)

// Electric Disorder base MV, used for the "3% of the original Disorder DMG"
// part of Lightning Surge.
const disorderMV = sum(percent(4.5), own.final.addl_disorder_)

// Lightning Surge: 3% of the original Disorder DMG + 232%..460% of Anomaly
// Proficiency. The anomaly pipeline applies AP/100 at the end, so the AP term
// is written as 232..460 to land on 2.32..4.60 × AP exactly.
const lightningSurgeBase = sum(
  prod(disorderMV, own.final.atk, percent(dm.core.lightningSurge_disorder_)),
  prod(subscript(char.core, dm.core.lightningSurge_anomProf_), percent(100))
)

// Skill-triggered Disorder instances. Their AP components use the in-game
// CAL formulas (skill-level scaled), expressed as raw percentages because the
// anomaly pipeline applies AP/100 afterwards.
// Basic: Torture #4 → Lightning Surge, 1% of Disorder DMG + (110 + 10Lv)% AP
const tortureLightningSurgeBase = sum(
  prod(disorderMV, own.final.atk, percent(0.01)),
  percent(sum(110, prod(char.basic, 10)))
)
// Basic: Discordant Echo → Polarity Disorder, 25% + (1420 + 115Lv)% AP
const discordantEchoPolarityBase = sum(
  prod(disorderMV, own.final.atk, percent(0.25)),
  percent(sum(1420, prod(char.basic, 115)))
)
// EX: Nocturne Hunt - Recitative → Lightning Surge, 15% + (1040 + 80Lv)% AP
const recitativeLightningSurgeBase = sum(
  prod(disorderMV, own.final.atk, percent(0.15)),
  percent(sum(1040, prod(char.special, 80)))
)
// Ultimate: Requiem for Yesterday → Polarity Disorder, 25% + (1420 + 115Lv)% AP
const ultimatePolarityBase = sum(
  prod(disorderMV, own.final.atk, percent(0.25)),
  percent(sum(1420, prod(char.chain, 115)))
)

// M1: Kafka's Lightning Surge ignores 10% All-Attribute RES.
const m1_lightningSurge_resIgn_ = ownBuff.combat.resIgn_.addWithDmgType(
  'disorder',
  cmpGE(char.mindscape, 1, percent(dm.m1.resIgn_))
)
// M6: Recitative (exSpecial) and the Lightning Surge it triggers (disorder)
// ignore 12% DEF. Kept as two separate buffs so the UI shows one row per
// affected damage instance.
const m6_defIgn_exSpecial_ = ownBuff.combat.defIgn_.addWithDmgType(
  'exSpecial',
  cmpGE(char.mindscape, 6, percent(dm.m6.defIgn_))
)
const m6_defIgn_ = ownBuff.combat.defIgn_.addWithDmgType(
  'disorder',
  cmpGE(char.mindscape, 6, percent(dm.m6.defIgn_))
)

// M6: Recitative gains an extra 40% Anomaly Buildup Rate.
const m6_recitative_anomBuildup_ = ownBuff.combat.anomBuildup_.electric.add(
  cmpGE(char.mindscape, 6, percent(dm.m6.anomBuildup_))
)
// Aria: +50% Anomaly Buildup Rate against enemies not already Shocked
// (assumed to hold whenever the skill is used).
const aria_anomBuildup_ = ownBuff.combat.anomBuildup_.electric.add(percent(0.5))

const sheet = register(
  key,
  // Handles base stats, core stats and Mindscapes 3 + 5
  entriesForChar(data_gen),

  // Formulas
  ...registerAllDmgDazeAndAnom(
    key,
    dm,
    // Recitative: M6 Anomaly Buildup Rate
    dmgDazeAndAnomOverride(
      dm,
      'special',
      'EXSpecialAttackNocturneHuntRecitative',
      0,
      exSpecialTag,
      'atk',
      undefined,
      m6_recitative_anomBuildup_,
      ...m6_defIgn_exSpecial_
    ),
    dmgDazeAndAnomOverride(
      dm,
      'special',
      'EXSpecialAttackNocturneHuntRecitative',
      1,
      exSpecialTag,
      'atk',
      undefined,
      m6_recitative_anomBuildup_,
      ...m6_defIgn_exSpecial_
    ),
    // Aria: +50% Anomaly Buildup Rate
    dmgDazeAndAnomOverride(
      dm,
      'special',
      'EXSpecialAttackNocturneHuntAria',
      0,
      exSpecialTag,
      'atk',
      undefined,
      aria_anomBuildup_
    ),
    dmgDazeAndAnomOverride(
      dm,
      'special',
      'EXSpecialAttackNocturneHuntAria',
      1,
      exSpecialTag,
      'atk',
      undefined,
      aria_anomBuildup_
    )
  ),

  // Lightning Surge (core): triggered by the final hits of Torture and
  // Recitative, and by the Core Passive. Bounces (3x at -50%) are not modelled.
  ...customAnomalyDmg(
    'lightningSurgeDmg',
    disorderTag,
    lightningSurgeBase,
    undefined,
    ...m1_lightningSurge_resIgn_
  ),
  // Skill-triggered Disorder instances (one opt target per source). M1's RES
  // ignore covers Lightning Surge only, so it is not attached to Polarity
  // Disorder.
  ...customAnomalyDmg(
    'tortureLightningSurgeDmg',
    disorderTag,
    tortureLightningSurgeBase,
    undefined,
    ...m1_lightningSurge_resIgn_
  ),
  ...customAnomalyDmg(
    'discordantEchoPolarityDmg',
    disorderTag,
    discordantEchoPolarityBase
  ),
  ...customAnomalyDmg(
    'recitativeLightningSurgeDmg',
    disorderTag,
    recitativeLightningSurgeBase,
    undefined,
    ...m1_lightningSurge_resIgn_,
    ...m6_defIgn_
  ),
  ...customAnomalyDmg('ultimatePolarityDmg', disorderTag, ultimatePolarityBase),

  // Buffs
  registerBuff('core_anomProf', core_anomProf),
  registerBuff('core_disorder_dmg_', core_disorder_dmg_, undefined, true),
  // Ability: AM +10 per 0.12 initial Energy Regen above 1.2, capped at 140.
  registerBuff(
    'ability_anomMas',
    ownBuff.combat.anomMas.add(
      abilityCheck(
        min(
          dm.ability.anomMas_max,
          prod(
            max(
              0,
              sum(own.initial.enerRegen, -dm.ability.energyRegen_threshold)
            ),
            dm.ability.anomMas_perStep / dm.ability.energyRegen_step
          )
        )
      )
    )
  ),
  // M1: squad Disorder DMG +25%
  registerBuff(
    'm1_disorder_dmg_',
    teamBuff.combat.dmg_.addWithDmgType(
      'disorder',
      cmpGE(char.mindscape, 1, percent(dm.m1.disorder_dmg_))
    ),
    undefined,
    true
  ),
  // M1: Lightning Surge RES ignore. Display-only entry — the actual ignore is
  // attached to the Lightning Surge instances so it cannot leak to other
  // Disorder DMG.
  registerBuff(
    'm1_resIgn_',
    m1_lightningSurge_resIgn_,
    undefined,
    false,
    false
  ),
  // M2: Hunter's Overture → AP +35 and DMG +25%
  registerBuff(
    'm2_anomProf',
    ownBuff.combat.anomProf.add(
      cmpGE(char.mindscape, 2, hunters_overture.ifOn(dm.m2.anomProf))
    )
  ),
  registerBuff(
    'm2_dmg_',
    ownBuff.combat.common_dmg_.add(
      cmpGE(char.mindscape, 2, hunters_overture.ifOn(percent(dm.m2.dmg_)))
    )
  ),
  // M6: Recitative + its Lightning Surge DEF ignore. Display-only entries — the
  // actual ignore is attached to the Recitative hits and the surge instance.
  registerBuff(
    'm6_defIgn_exSpecial_',
    m6_defIgn_exSpecial_,
    undefined,
    false,
    false
  ),
  registerBuff('m6_defIgn_', m6_defIgn_, undefined, false, false)
)
export default sheet
