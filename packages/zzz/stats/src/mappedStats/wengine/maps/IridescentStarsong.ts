import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { getWengineParams } from '../../../wengine'

const key: WengineKey = 'IridescentStarsong'
const data_gen = getWengineParams(key)

let o = 0

const dm = {
  shield_: data_gen[o++],
  laceration_dmg_: data_gen[o++],
  duration: data_gen[o++][1],
  maxDuration: data_gen[o++][1],
  team_dmg_: data_gen[o++],
  team_dmg_duration: data_gen[o++][1],
  maxStacks: data_gen[o++][1],
} as const

export default dm
