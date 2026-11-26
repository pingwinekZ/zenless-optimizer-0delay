import { cmpEq, cmpGE } from '@zenless-optimizer/pando/engine'
import type { DiscSetKey } from '@zenless-optimizer/zzz/consts'
import {
  allBoolConditionals,
  own,
  ownBuff,
  percent,
  registerBuff,
  teamBuff,
} from '../../util'
import { entriesForDisc, registerDisc } from '../util'

const key: DiscSetKey = 'BloodwingNocturne'

const discCount = own.common.count.sheet(key)
const showCond4Set = cmpGE(discCount, 4, 'infer', '')

const { ex_chain_used } = allBoolConditionals(key)

const sheet = registerDisc(
  key,
  // Handle 2-set effects
  entriesForDisc(key),

  // 4-set: The equipper's CRIT DMG increases by 30%
  registerBuff(
    'set4_crit_dmg_',
    ownBuff.combat.crit_dmg_.add(cmpGE(discCount, 4, percent(0.3))),
    showCond4Set
  ),
  // 4-set: Daze dealt by attacks increases by 5%
  registerBuff(
    'set4_dazeInc_',
    ownBuff.combat.dazeInc_.add(cmpGE(discCount, 4, percent(0.05))),
    showCond4Set
  ),
  // 4-set: Stun equipper using an EX Special or Chain Attack at >=50% CRIT Rate
  // grants the squad 8% Sharp DMG. The "one instance per squad" restriction is
  // not modeled.
  registerBuff(
    'set4_sharp_dmg_',
    teamBuff.combat.sharp_dmg_.add(
      cmpGE(
        discCount,
        4,
        cmpEq(
          own.char.specialty,
          'stun',
          cmpGE(own.final.crit_, 0.5, ex_chain_used.ifOn(percent(0.08)))
        )
      )
    ),
    showCond4Set,
    true
  )
)
export default sheet
