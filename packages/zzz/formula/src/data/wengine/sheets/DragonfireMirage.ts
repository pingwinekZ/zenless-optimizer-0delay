import { subscript } from '@zenless-optimizer/pando/engine'
import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { mappedStats } from '@zenless-optimizer/zzz/stats'
import {
  allBoolConditionals,
  own,
  ownBuff,
  percent,
  registerBuff,
} from '../../util'
import {
  cmpSpecialtyAndEquipped,
  entriesForWengine,
  registerWengine,
  showSpecialtyAndEquipped,
} from '../util'

const key: WengineKey = 'DragonfireMirage'
const dm = mappedStats.wengine[key]
const { phase } = own.wengine

const { ex_special_or_enter } = allBoolConditionals(key)

const sheet = registerWengine(
  key,
  // Handles base stats and passive buffs
  entriesForWengine(key),

  // Passive: CRIT Rate for the Armorer equipper
  registerBuff(
    'passive_crit_',
    ownBuff.combat.crit_.add(
      cmpSpecialtyAndEquipped(key, percent(subscript(phase, dm.crit_)))
    ),
    showSpecialtyAndEquipped(key)
  ),
  // Passive: EX Special / entering combat → Fire DMG and Fire Sharp DMG
  registerBuff(
    'cond_fire_dmg_',
    ownBuff.combat.dmg_.fire.add(
      cmpSpecialtyAndEquipped(
        key,
        ex_special_or_enter.ifOn(percent(subscript(phase, dm.fire_dmg_)))
      )
    ),
    showSpecialtyAndEquipped(key)
  ),
  registerBuff(
    'cond_fire_sharp_dmg_',
    ownBuff.combat.sharp_dmg_.fire.add(
      cmpSpecialtyAndEquipped(
        key,
        ex_special_or_enter.ifOn(percent(subscript(phase, dm.fire_sharp_dmg_)))
      )
    ),
    showSpecialtyAndEquipped(key)
  )
)
export default sheet
