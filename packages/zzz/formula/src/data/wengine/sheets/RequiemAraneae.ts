import { cmpEq, prod, subscript } from '@zenless-optimizer/pando/engine'
import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { mappedStats } from '@zenless-optimizer/zzz/stats'
import { allNumConditionals, own, ownBuff, registerBuff } from '../../util'
import {
  cmpSpecialtyAndEquipped,
  entriesForWengine,
  registerWengine,
  showSpecialtyAndEquipped,
} from '../util'

const key: WengineKey = 'RequiemAraneae'
const dm = mappedStats.wengine[key]
const { phase } = own.wengine

// Electric EX Special hits, 30s per stack, separately timed, max 3
const { ex_stacks } = allNumConditionals(key, true, 0, dm.maxStacks)

const sheet = registerWengine(
  key,
  // Handles base stats and passive buffs
  entriesForWengine(key),

  // Conditional: Anomaly Proficiency per stack
  registerBuff(
    'cond_anomProf',
    ownBuff.combat.anomProf.add(
      cmpSpecialtyAndEquipped(
        key,
        prod(ex_stacks, subscript(phase, dm.anomProf))
      )
    ),
    showSpecialtyAndEquipped(key)
  ),
  // Conditional: DMG dealt at max stacks
  registerBuff(
    'cond_dmg_',
    ownBuff.combat.common_dmg_.add(
      cmpSpecialtyAndEquipped(
        key,
        cmpEq(ex_stacks, dm.stacksForBonus, subscript(phase, dm.dmg_))
      )
    ),
    showSpecialtyAndEquipped(key)
  ),
  // Conditional: Disorder DMG at max stacks
  registerBuff(
    'cond_disorder_dmg_',
    ownBuff.combat.buff_.addWithDmgType(
      'disorder',
      cmpSpecialtyAndEquipped(
        key,
        cmpEq(ex_stacks, dm.stacksForBonus, subscript(phase, dm.disorder_dmg_))
      )
    ),
    showSpecialtyAndEquipped(key)
  )
)
export default sheet
