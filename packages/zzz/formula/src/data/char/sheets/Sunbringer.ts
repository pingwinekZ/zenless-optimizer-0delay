import {
  cmpEq,
  cmpGE,
  constant,
  type NumNode,
  prod,
  subscript,
  sum,
} from '@zenless-optimizer/pando/engine'
import { type CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allStats, mappedStats } from '@zenless-optimizer/zzz/stats'
import {
  allBoolConditionals,
  own,
  ownBuff,
  percent,
  register,
  registerBuff,
  target,
  team,
  teamBuff,
} from '../../util'
import {
  dmgDazeAndAnomOverride,
  entriesForChar,
  getBaseTag,
  hitBuff,
  registerAllDmgDazeAndAnom,
} from '../util'

const key: CharacterKey = 'Sunbringer'
const data_gen = allStats.char[key]
const dm = mappedStats.char[key]

const { char } = own
const baseTag = getBaseTag(data_gen)

const { eternal_day, all_wishes_united } = allBoolConditionals(key)

// Additional Ability trigger: another squad member is Stun, Defense or Armorer.
// Sunbringer herself (Armorer) contributes 1 to the squad count, so the total
// must reach 2.
const ability_check = (node: NumNode) =>
  cmpGE(
    sum(
      team.common.count.withSpecialty('stun'),
      team.common.count.withSpecialty('defense'),
      team.common.count.withSpecialty('armorer')
    ),
    2,
    node
  )

// Core: Lindverne's and Eldreda's Assist Follow-Up — Gash Buildup Rate +15%,
// DMG dealt +20%. Instance-scoped so Dracaene's follow-up is unaffected.
const core_assistFollowUp_gashBuildup_ = ownBuff.combat.gashBuildup_.add(
  subscript(char.core, dm.core.assistFollowUpGashBuildup_)
)
const core_assistFollowUp_dmg_ = ownBuff.combat.dmg_.addWithDmgType(
  'assistFollowUp',
  subscript(char.core, dm.core.assistFollowUpDmg_)
)
const core_lindverneAssistFollowUpOverride = dmgDazeAndAnomOverride(
  dm,
  'assist',
  'AssistFollowUpUnfalteringZeal',
  0,
  { ...baseTag, damageType1: 'assistFollowUp' },
  'def',
  undefined,
  core_assistFollowUp_gashBuildup_,
  ...core_assistFollowUp_dmg_
)
const core_eldredaAssistFollowUpOverride = dmgDazeAndAnomOverride(
  dm,
  'assist',
  'AssistFollowUpUnwaveringDevotion',
  0,
  { ...baseTag, damageType1: 'assistFollowUp' },
  'def',
  undefined,
  core_assistFollowUp_gashBuildup_,
  ...core_assistFollowUp_dmg_
)

const sheet = register(
  key,
  // Handles base stats, core stats and Mindscapes 3 + 5
  entriesForChar(data_gen),

  // Formulas — all scaling on DEF (armorer), Gash instead of Anomaly
  ...registerAllDmgDazeAndAnom(
    key,
    dm,
    core_lindverneAssistFollowUpOverride,
    core_eldredaAssistFollowUpOverride
  ),

  // Buffs
  // Core: For every 1% of initial CRIT DMG, initial CRIT Rate +0.35%
  // dm.core.critPerCritDmg = 0.0035 per 0.01, so x100 gives 0.35 per 1.00
  registerBuff(
    'core_critPerCritDmg',
    ownBuff.initial.crit_.add(
      prod(own.initial.crit_dmg_, constant(dm.core.critPerCritDmg * 100))
    )
  ),
  // Core: Dracaene's Defensive Assist — Daze dealt +50%
  registerBuff(
    'core_defensiveAssist_dazeInc_',
    ownBuff.combat.dazeInc_.addWithDmgType(
      'defensiveAssist',
      subscript(char.core, dm.core.defensiveAssistDazeInc_)
    )
  ),
  // Core: Eldreda's / Lindverne's Assist Follow-Up buffs are applied through
  // the per-skill overrides above, so they are listing-only here.
  // Parry Gash Buildup has no numeric parameter in the data — unmodeled.
  hitBuff('core_assistFollowUp_gashBuildup_', core_assistFollowUp_gashBuildup_),
  hitBuff('core_assistFollowUp_dmg_', core_assistFollowUp_dmg_),
  // Core: Eternal Day — CRIT Rate and DEF ignore while the state is up
  registerBuff(
    'core_eternalDay_crit_',
    ownBuff.combat.crit_.add(
      eternal_day.ifOn(subscript(char.core, dm.core.eternalDayCrit_))
    )
  ),
  registerBuff(
    'core_eternalDay_defIgn_',
    ownBuff.combat.defIgn_.add(
      eternal_day.ifOn(subscript(char.core, dm.core.eternalDayDefIgn_))
    )
  ),
  // Additional Ability: All Wishes United — squad Armorer agents get
  // Laceration DMG +25% for 45s. Team buff, restricted to Armorer targets.
  registerBuff(
    'ability_allWishesUnited_laceration_',
    teamBuff.combat.laceration_dmg_.add(
      cmpEq(
        target.char.specialty,
        'armorer',
        ability_check(
          all_wishes_united.ifOn(percent(dm.ability.lacerationDmg_))
        )
      )
    ),
    undefined,
    true
  ),
  // M1: Gash Buildup Rate +10% and skill DMG ignores 15% Fire RES
  // (Wishfire/Decibel restoration is unmodeled)
  registerBuff(
    'm1_gashBuildup_',
    ownBuff.combat.gashBuildup_.add(
      cmpGE(char.mindscape, 1, percent(dm.m1.gashBuildup_))
    )
  ),
  registerBuff(
    'm1_fire_resIgn_',
    ownBuff.combat.resIgn_.fire.add(
      cmpGE(char.mindscape, 1, percent(dm.m1.fire_resIgn_))
    )
  ),
  // M2: Embermark accumulation / Decibels are not damage stats — unmodeled
  // M4: DMG dealt +10%
  registerBuff(
    'm4_dmg_',
    ownBuff.combat.common_dmg_.add(
      cmpGE(char.mindscape, 4, percent(dm.m4.dmg_))
    )
  ),
  // M6: Skill DMG ignores 15% of the target's DEF
  // (extra Tune-Up and the follow-up Torch of Eternal Day are unmodeled)
  registerBuff(
    'm6_defIgn_',
    ownBuff.combat.defIgn_.add(cmpGE(char.mindscape, 6, percent(dm.m6.defIgn_)))
  )
)
export default sheet
