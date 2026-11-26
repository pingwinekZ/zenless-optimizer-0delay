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
  customDmg,
  enemyDebuff,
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
  getBaseTag,
  hitBuff,
  registerAllDmgDazeAndAnom,
} from '../util'

const key: CharacterKey = 'JuFufu'
const data_gen = allStats.char[key]
const dm = mappedStats.char[key]
const baseTag = getBaseTag(data_gen)

const { char } = own

// Tiger's Roar state is split into 4 bool conditionals (ATK→CD+M2 CD, DMG,
// Impact, plus M4 CD) so each buff group can be toggled independently in the
// UI. They are linked in the UI sheet, so toggling any one of them flips all
// four together. M2/M4 CD only apply while in Tiger's Roar (per their game
// text); M2 is folded into the ATK→CD conditional since both grant team CD.
const {
  tigers_roar_atkToCd,
  tigers_roar_dmg,
  tigers_roar_impact,
  tigers_roar_m4_cd,
  m1_chain_stun,
  potential_tigers_roar,
  aura_of_authority,
} = allBoolConditionals(key, undefined, {
  tigers_roar_m4_cd: 4,
  m1_chain_stun: 1,
})

// Core: ATK above the threshold adds Impact (+3.4 per 100 ATK, max +20).
const core_atk_impact = ownBuff.combat.impact.add(
  min(
    dm.core.max_atk_impact,
    prod(
      max(0, sum(own.final.atk, -dm.core.atk_impact_threshold)),
      dm.core.impact_per_atk,
      percent(1 / dm.core.atk_impact_step)
    )
  )
)
// Additional Ability: Aura of Authority (requires another Attack/Rupture
// character). While in Tiger's Roar, hits raise the enemy's Stun DMG
// Multiplier.
const ability_check = (node: NumNode | number) =>
  cmpGE(
    sum(
      team.common.count.withSpecialty('attack'),
      team.common.count.withSpecialty('rupture')
    ),
    1,
    node
  )
const ability_stun_ = enemyDebuff.common.stun_.add(
  ability_check(aura_of_authority.ifOn(percent(dm.ability.stun_)))
)

const core_crit_dmg_ = teamBuff.combat.crit_dmg_.add(
  tigers_roar_atkToCd.ifOn(
    sum(
      percent(subscript(char.core, dm.core.crit_dmg_)),
      min(
        percent(dm.core.max_crit_dmg_),
        prod(
          max(0, sum(own.final.atk, -dm.core.atk_threshold)),
          percent(dm.core.additional_crit_dmg_),
          percent(1 / dm.core.atk_step)
        )
      ),
      // M2: additional team CRIT DMG while in Tiger's Roar — folded into the
      // parent buff (§3.10), so the field shows the base value at M0-1 and
      // grows once M2 is enabled.
      cmpGE(char.mindscape, 2, percent(dm.m2.crit_dmg_))
    )
  )
)
const core_chain_dmg_ = teamBuff.combat.dmg_.addWithDmgType(
  'chain',
  tigers_roar_dmg.ifOn(percent(subscript(char.core, dm.core.chain_dmg_)))
)
const core_ult_dmg_ = teamBuff.combat.dmg_.addWithDmgType(
  'ult',
  tigers_roar_dmg.ifOn(percent(subscript(char.core, dm.core.ult_dmg_)))
)
const core_impact = ownBuff.combat.impact.add(
  tigers_roar_impact.ifOn(percent(subscript(char.core, dm.core.impact)))
)
const m1_crit_ = ownBuff.combat.crit_.add(
  cmpGE(char.mindscape, 1, percent(dm.m1.crit_))
)
// M1: Stun DMG Multiplier while the target is stunned (Roxy/Trigger
// pattern). Only stun_ is registered (no unstun_); the Might gain and stun
// duration have no optimizer effect.
const m1_stun = cmpGE(
  char.mindscape,
  1,
  m1_chain_stun.ifOn(percent(dm.m1.stun_))
)
const m4_crit_dmg_ = ownBuff.combat.crit_dmg_.add(
  tigers_roar_m4_cd.ifOn(cmpGE(char.mindscape, 4, percent(dm.m4.crit_dmg_)))
)
const m6_chain_dmg_ = ownBuff.combat.dmg_.addWithDmgType(
  'chain',
  cmpGE(char.mindscape, 6, percent(dm.m6.chain_dmg_))
)

// Potential awakening (always at P6): while in Tiger's Roar, Ju Fufu's own
// Chain Attack / Ultimate DMG goes up, and both Hu Wei attacks deal more Daze.
const potential_chain_dmg_ = ownBuff.combat.dmg_.addWithDmgType(
  'chain',
  potential_tigers_roar.ifOn(percent(dm.potential.chain_dmg_[6]))
)
const potential_ult_dmg_ = ownBuff.combat.dmg_.addWithDmgType(
  'ult',
  potential_tigers_roar.ifOn(percent(dm.potential.ult_dmg_[6]))
)
const potential_huWei_daze_ = ownBuff.combat.dazeInc_.add(
  potential_tigers_roar.ifOn(percent(dm.potential.huWei_daze_[6]))
)
const potential_mountainKingsGame_daze_ = ownBuff.combat.dazeInc_.add(
  potential_tigers_roar.ifOn(percent(dm.potential.mountainKingsGame_daze_[6]))
)

const sheet = register(
  key,
  // Handles base stats, core stats and Mindscapes 3 + 5
  entriesForChar(data_gen),

  // Formulas
  ...registerAllDmgDazeAndAnom(
    key,
    dm,
    // Basic Attack 1-2 hits are physical
    dmgDazeAndAnomOverride(
      dm,
      'basic',
      'BasicAttackTigerSevenFormsFlamingClaw',
      0,
      { damageType1: 'basic' },
      'atk'
    ),
    dmgDazeAndAnomOverride(
      dm,
      'basic',
      'BasicAttackTigerSevenFormsFlamingClaw',
      1,
      { damageType1: 'basic' },
      'atk'
    ),
    // Dash attack Tiger Seven Forms Tiger Charge is physical
    dmgDazeAndAnomOverride(
      dm,
      'dodge',
      'DashAttackTigerSevenFormsTigerCharge',
      0,
      { damageType1: 'dash' },
      'atk'
    ),
    // Basic Attack: Hu Wei (potential awakening adds Daze)
    dmgDazeAndAnomOverride(
      dm,
      'basic',
      'BasicAttackHuWei',
      0,
      { ...baseTag, damageType1: 'basic' },
      'atk',
      undefined,
      potential_huWei_daze_
    ),
    // Dash Attack Tiger Seven Forms Mountain King's Game is physical
    dmgDazeAndAnomOverride(
      dm,
      'dodge',
      'DashAttackTigerSevenFormsMountainKingsGame',
      0,
      { damageType1: 'dash' },
      'atk',
      undefined,
      potential_mountainKingsGame_daze_
    ),
    // Chain Attack Suppressing Tiger Cauldron is an aftershock
    dmgDazeAndAnomOverride(
      dm,
      'chain',
      'ChainAttackSuppressingTigerCauldron',
      0,
      { ...baseTag, damageType1: 'chain', damageType2: 'aftershock' },
      'atk'
    )
  ),

  // M6: 3 popcorns, each dealing 160% of ATK as Fire DMG treated as Chain
  // Attack DMG.
  // Registers the actual damage formula + a display buff (like Dialyn's
  // m6_dmg) so it shows as an "Additional DMG" passive in the M6 sheet.
  ...customDmg(
    'm6_dmg',
    { attribute: 'fire', damageType1: 'chain' },
    cmpGE(
      char.mindscape,
      6,
      prod(own.final.atk, percent(dm.m6.dmg), dm.m6.popcorn)
    )
  ),
  registerBuff(
    'm6_dmg',
    ownBuff.combat.dmg_.addWithDmgType(
      'chain',
      cmpGE(char.mindscape, 6, percent(dm.m6.dmg))
    ),
    undefined,
    undefined,
    false
  ),

  // Buffs
  registerBuff('ability_stun_', ability_stun_, undefined, true),
  registerBuff('core_atk_impact', core_atk_impact),
  registerBuff('core_crit_dmg_', core_crit_dmg_, undefined, true),
  registerBuff('core_chain_dmg_', core_chain_dmg_, undefined, true),
  registerBuff('core_ult_dmg_', core_ult_dmg_, undefined, true),
  registerBuff('core_impact', core_impact),
  registerBuff('m1_crit_', m1_crit_),
  registerBuff(
    'm1_stun_',
    enemyDebuff.common.stun_.add(m1_stun),
    undefined,
    true
  ),
  registerBuff('m4_crit_dmg_', m4_crit_dmg_),
  registerBuff('m6_chain_dmg_', m6_chain_dmg_),
  registerBuff('potential_chain_dmg_', potential_chain_dmg_),
  registerBuff('potential_ult_dmg_', potential_ult_dmg_),
  hitBuff('potential_huWei_daze_', potential_huWei_daze_),
  hitBuff(
    'potential_mountainKingsGame_daze_',
    potential_mountainKingsGame_daze_
  )
)
export default sheet
