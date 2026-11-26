import { prod, subscript } from '@zenless-optimizer/pando/engine'
import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { mappedStats } from '@zenless-optimizer/zzz/stats'
import {
  allBoolConditionals,
  allNumConditionals,
  own,
  ownBuff,
  registerBuff,
  teamBuff,
} from '../../util'
import {
  cmpSpecialtyAndEquipped,
  entriesForWengine,
  registerWengine,
  showSpecialtyAndEquipped,
} from '../util'

const key: WengineKey = 'IridescentStarsong'
const dm = mappedStats.wengine[key]
const { phase } = own.wengine

const { granted_shield } = allBoolConditionals(key)
// Aftershocks, 20s, max 2 stacks (only one instance per squad)
const { aftershock_stacks } = allNumConditionals(key, true, 0, dm.maxStacks)

const sheet = registerWengine(
  key,
  // Handles base stats and passive buffs
  entriesForWengine(key),

  // Passive: Shield granted by the equipper
  registerBuff(
    'passive_shield_',
    ownBuff.combat.shield_.add(
      cmpSpecialtyAndEquipped(key, subscript(phase, dm.shield_))
    ),
    showSpecialtyAndEquipped(key)
  ),
  // Conditional: granting Shield → squad Laceration DMG (one instance/squad)
  registerBuff(
    'cond_laceration_',
    teamBuff.combat.laceration_dmg_.addOnce(
      key,
      cmpSpecialtyAndEquipped(
        key,
        granted_shield.ifOn(subscript(phase, dm.laceration_dmg_))
      )
    ),
    showSpecialtyAndEquipped(key),
    true
  ),
  // Conditional: Aftershock → squad DMG per stack (one instance/squad)
  registerBuff(
    'cond_team_dmg_',
    teamBuff.combat.common_dmg_.addOnce(
      key,
      cmpSpecialtyAndEquipped(
        key,
        prod(aftershock_stacks, subscript(phase, dm.team_dmg_))
      )
    ),
    showSpecialtyAndEquipped(key),
    true
  )
)
export default sheet
