import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { getWengineParams } from '../../../wengine'

const key: WengineKey = 'RequiemAraneae'
const data_gen = getWengineParams(key)

let o = 0

const dm = {
  anomProf: data_gen[o++],
  duration: data_gen[o++][1],
  maxStacks: data_gen[o++][1],
  stacksForBonus: data_gen[o++][1],
  dmg_: data_gen[o++],
  disorder_dmg_: data_gen[o++],
} as const

export default dm
