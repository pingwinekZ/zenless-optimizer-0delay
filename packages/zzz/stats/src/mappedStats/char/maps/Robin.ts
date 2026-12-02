import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { getCharStat } from '../../../char'

const key: CharacterKey = 'Robin'
const data_gen = getCharStat(key)

const dm = {
  basic: {
    BasicAttackGentleNotes:
      data_gen.skillParams['basic']['BasicAttackGentleNotes'],
  },
  dodge: {
    DodgeSwayToTheMusic: data_gen.skillParams['dodge']['DodgeSwayToTheMusic'],
    DashAttackMusicalFeatherstep:
      data_gen.skillParams['dodge']['DashAttackMusicalFeatherstep'],
    DodgeCounterTwinklingRhythm:
      data_gen.skillParams['dodge']['DodgeCounterTwinklingRhythm'],
  },
  special: {
    SpecialAttackAllVoicesSingWithMe:
      data_gen.skillParams['special']['SpecialAttackAllVoicesSingWithMe'],
    SpecialAttackSongsInHarmony:
      data_gen.skillParams['special']['SpecialAttackSongsInHarmony'],
    EXSpecialAttackSeismicChorus:
      data_gen.skillParams['special']['EXSpecialAttackSeismicChorus'],
  },
  chain: {
    ChainAttackBoomingBeat:
      data_gen.skillParams['chain']['ChainAttackBoomingBeat'],
    UltimateStellarConcerto:
      data_gen.skillParams['chain']['UltimateStellarConcerto'],
  },
  assist: {
    EntrySkillMomentOfStarglow:
      data_gen.skillParams['assist']['EntrySkillMomentOfStarglow'],
    QuickAssistLastMinuteEntrance:
      data_gen.skillParams['assist']['QuickAssistLastMinuteEntrance'],
    DefensiveAssistSoundwaveReverb:
      data_gen.skillParams['assist']['DefensiveAssistSoundwaveReverb'],
    AssistFollowUpShiningAid:
      data_gen.skillParams['assist']['AssistFollowUpShiningAid'],
    CounterAssistNeverendingHarmony:
      data_gen.skillParams['assist']['CounterAssistNeverendingHarmony'],
    AssistFollowUpPerfectRhythm:
      data_gen.skillParams['assist']['AssistFollowUpPerfectRhythm'],
  },
  core: {
    shieldDuration: data_gen.coreParams[0][0],
    shieldMaxDuration: data_gen.coreParams[1][0],
    shieldCap_: data_gen.coreParams[2][0],
    rousingAriaDmg_: data_gen.coreParams[3],
    rousingAriaDuration: data_gen.coreParams[4][0],
    backstageDuration: data_gen.coreParams[5][0],
    starglowMax: data_gen.coreParams[6][0],
    starglowThreshold: data_gen.coreParams[7][0],
    starglowCost: data_gen.coreParams[8][0],
    accentBeatMax: data_gen.coreParams[9][0],
    accentBeatGranted: data_gen.coreParams[11][0],
    accentBeatDef_: data_gen.coreParams[12][0],
    maimEnergy: data_gen.coreParams[13][0],
  },
  ability: {
    decibels: data_gen.abilityParams[0],
    investigationCooldown: data_gen.abilityParams[1],
    atk: data_gen.abilityParams[2],
    atkPerLevel: data_gen.abilityParams[3],
    atkMax: data_gen.abilityParams[4],
  },
  m1: {
    protectionStacks: data_gen.mindscapeParams[0][0],
    protectionMax: data_gen.mindscapeParams[0][1],
    defIgn_: data_gen.mindscapeParams[0][5],
    defIgnDuration: data_gen.mindscapeParams[0][6],
  },
  m2: {
    resIgn_: data_gen.mindscapeParams[1][0],
    duration: data_gen.mindscapeParams[1][1],
  },
  m4: {
    dmg_: data_gen.mindscapeParams[3][0],
    upgradeCooldown: data_gen.mindscapeParams[3][1],
  },
  m6: {
    hpScalingMult: data_gen.mindscapeParams[5][0],
    sharp_dmg_: data_gen.mindscapeParams[5][1],
  },
} as const

export default dm
