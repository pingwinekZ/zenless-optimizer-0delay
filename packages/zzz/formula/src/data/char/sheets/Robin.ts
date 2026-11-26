import {
  cmpEq,
  cmpGE,
  constant,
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
  registerAllDmgDazeAndAnom,
} from '../util'

const key: CharacterKey = 'Robin'
const data_gen = allStats.char[key]
const dm = mappedStats.char[key]

const { char } = own

// Guardian Aria: squad DEF scales with Robin's initial Max HP above 16,000 —
// +(44 + 3 per special level) per 1,000 HP, capped at 440 + 30 per level.
const GUARDIAN_ARIA_HP_THRESHOLD = 16000
const GUARDIAN_ARIA_HP_STEP = 1000
const GUARDIAN_ARIA_DEF = 44
const GUARDIAN_ARIA_DEF_PER_LEVEL = 3
const GUARDIAN_ARIA_DEF_MAX = 440
const GUARDIAN_ARIA_DEF_MAX_PER_LEVEL = 30

// Rousing/Guardian Aria and Accent Beat are core effects, so their rows stay
// active at mindscape 0 (Accent Beat only raises the Guardian Aria DEF value).
// Accent Beat consumption also carries M1's DEF ignore, which dims below M1.
// Aftershock starts at M2 and Sharp DMG at M6.
//
// `accent_beat` and `m1_accentBeatDefIgn` describe the same trigger, and
// `m6_sharp_dmg` only applies "with Guardian Aria", so the UI links them and
// each side of a link follows the shared toggle state.
const {
  rousing_aria,
  guardian_aria,
  accent_beat,
  m1_accentBeatDefIgn,
  aftershock_used,
  m6_sharp_dmg,
} = allBoolConditionals(key, undefined, {
  m1_accentBeatDefIgn: 1,
  aftershock_used: 2,
  m6_sharp_dmg: 6,
})

// Additional Ability trigger: another squad member is an Armorer or Stun
// character. Robin is Defense, so any such member satisfies the condition.
const ability_check = (node: NumNode) =>
  cmpGE(
    sum(
      team.common.count.withSpecialty('stun'),
      team.common.count.withSpecialty('armorer')
    ),
    1,
    node
  )

// Core: Guardian Aria — flat DEF from initial Max HP above the threshold,
// +25% (both bonus and cap) while an Accent Beat is consumed.
const guardianAriaDef = prod(
  min(
    sum(
      constant(GUARDIAN_ARIA_DEF_MAX),
      prod(char.special, constant(GUARDIAN_ARIA_DEF_MAX_PER_LEVEL))
    ),
    prod(
      max(
        0,
        prod(
          sum(own.initial.hp, constant(-GUARDIAN_ARIA_HP_THRESHOLD)),
          percent(1 / GUARDIAN_ARIA_HP_STEP)
        )
      ),
      sum(
        constant(GUARDIAN_ARIA_DEF),
        prod(char.special, constant(GUARDIAN_ARIA_DEF_PER_LEVEL))
      )
    )
  ),
  sum(1, accent_beat.ifOn(percent(dm.core.accentBeatDef_)))
)

// Special Attack: Seismic Chorus — heavy attack DMG is additionally increased
// by (44 + 8 per special level)% of Max initial HP, doubled at M6.
const special_exSpecialHp_flat_dmg = ownBuff.combat.flat_dmg.addWithDmgType(
  'exSpecial',
  prod(
    sum(percent(0.44), prod(char.special, percent(0.08))),
    own.initial.hp,
    cmpGE(char.mindscape, 6, constant(dm.m6.hpScalingMult), 1)
  )
)

// M6: EX Special Attack: Seismic Chorus is guaranteed to CRIT. Handled as a
// per-hit extra so it only raises that hit's CRIT Rate (by 100%, then clamped
// to 1 by `cappedCrit_`), the same pattern as Caesar's M6 guaranteed CRIT.
const m6_exSpecialCrit_ = ownBuff.combat.crit_.add(
  cmpGE(char.mindscape, 6, percent(1))
)

const sheet = register(
  key,
  // Handles base stats, core stats and Mindscapes 3 + 5
  entriesForChar(data_gen),

  // Formulas
  ...registerAllDmgDazeAndAnom(
    key,
    dm,
    // Per-hit extra: Seismic Chorus's M6 guaranteed CRIT
    dmgDazeAndAnomOverride(
      dm,
      'special',
      'EXSpecialAttackSeismicChorus',
      0,
      { attribute: data_gen.attribute, damageType1: 'exSpecial' },
      'atk',
      undefined,
      m6_exSpecialCrit_
    )
  ),

  // Buffs
  // Core: Rousing Aria — squad DMG while holding Harmonic Shield
  registerBuff(
    'core_rousingAria_dmg_',
    teamBuff.combat.common_dmg_.add(
      rousing_aria.ifOn(subscript(char.core, dm.core.rousingAriaDmg_))
    ),
    undefined,
    true
  ),
  // Core: Guardian Aria — squad DEF
  registerBuff(
    'core_guardianAria_def',
    teamBuff.combat.def.add(guardian_aria.ifOn(guardianAriaDef)),
    undefined,
    true
  ),
  // Special: Seismic Chorus Max HP scaling bonus (always applies to the skill)
  registerBuff('special_exSpecialHp_flat_dmg', special_exSpecialHp_flat_dmg),
  // Additional Ability: Stun squadmates gain flat ATK
  registerBuff(
    'ability_stunAtk',
    teamBuff.combat.atk.add(
      ability_check(
        cmpEq(
          target.char.specialty,
          'stun',
          min(
            constant(dm.ability.atkMax),
            sum(
              constant(dm.ability.atk),
              prod(char.lvl, constant(dm.ability.atkPerLevel))
            )
          )
        )
      )
    ),
    undefined,
    true
  ),
  // M1: Accent Beat consumed — squad DMG ignores 20% DEF for 80s, off the same
  // trigger as `accent_beat` (Harmonic Protection shield is unmodeled)
  registerBuff(
    'm1_accentBeatDefIgn_',
    teamBuff.combat.defIgn_.add(
      cmpGE(char.mindscape, 1, m1_accentBeatDefIgn.ifOn(percent(dm.m1.defIgn_)))
    ),
    undefined,
    true
  ),
  // M2: Aftershock used — squad DMG ignores 15% All-Attribute DMG RES
  registerBuff(
    'm2_aftershockResIgn_',
    teamBuff.combat.resIgn_.add(
      cmpGE(char.mindscape, 2, aftershock_used.ifOn(percent(dm.m2.resIgn_)))
    ),
    undefined,
    true
  ),
  // M4: Robin's DMG dealt +10% (free Seismic Chorus upgrade is unmodeled)
  registerBuff(
    'm4_dmg_',
    ownBuff.combat.common_dmg_.add(
      cmpGE(char.mindscape, 4, percent(dm.m4.dmg_))
    )
  ),
  // M6: Sharp DMG dealt by squad members with Guardian Aria +15%. The toggle is
  // linked to `guardian_aria` in the UI, so "with Guardian Aria" follows the
  // shared state.
  registerBuff(
    'm6_sharp_dmg_',
    teamBuff.combat.sharp_dmg_.add(
      cmpGE(char.mindscape, 6, m6_sharp_dmg.ifOn(percent(dm.m6.sharp_dmg_)))
    ),
    undefined,
    true
  ),
  // M6: Seismic Chorus guaranteed CRIT (applied per hit above; the original
  // entry is excluded so it never buffs the character's other skills)
  registerBuff('m6_exSpecialCrit_', m6_exSpecialCrit_, undefined, false, false)
)
export default sheet
