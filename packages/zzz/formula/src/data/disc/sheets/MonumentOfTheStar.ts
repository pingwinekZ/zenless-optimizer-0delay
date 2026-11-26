import { cmpGE } from '@zenless-optimizer/pando/engine'
import type { DiscSetKey } from '@zenless-optimizer/zzz/consts'
import { own, ownBuff, percent, registerBuff } from '../../util'
import { entriesForDisc, registerDisc } from '../util'

const key: DiscSetKey = 'MonumentOfTheStar'

const discCount = own.common.count.sheet(key)
const showCond4Set = cmpGE(discCount, 4, 'infer', '')

const sheet = registerDisc(
  key,
  // Handle 2-set effects
  entriesForDisc(key),

  // 4-set: The equipper's CRIT Rate increases by 12%
  registerBuff(
    'set4_crit_',
    ownBuff.combat.crit_.add(cmpGE(discCount, 4, percent(0.12))),
    showCond4Set
  ),
  // 4-set: When the equipper deals Fire Sharp DMG, they ignore 20% of the enemy's DEF
  registerBuff(
    'set4_sharp_defIgn_',
    ownBuff.combat.defIgn_.fire.addWithDmgType(
      'sharp',
      cmpGE(discCount, 4, percent(0.2))
    ),
    showCond4Set
  )
)
export default sheet
