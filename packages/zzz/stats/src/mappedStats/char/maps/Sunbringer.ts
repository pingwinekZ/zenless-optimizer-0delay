import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { getCharStat } from '../../../char'

const key: CharacterKey = 'Sunbringer'
const data_gen = getCharStat(key)

const dm = {
  basic: {
    BasicAttackThornbreak:
      data_gen.skillParams['basic']['BasicAttackThornbreak'],
    BasicAttackFlagbearer:
      data_gen.skillParams['basic']['BasicAttackFlagbearer'],
    BasicAttackFlagbearerGatheringBlades:
      data_gen.skillParams['basic']['BasicAttackFlagbearerGatheringBlades'],
    BasicAttackHurledLight:
      data_gen.skillParams['basic']['BasicAttackHurledLight'],
  },
  dodge: {
    DodgePhaseCollapse: data_gen.skillParams['dodge']['DodgePhaseCollapse'],
    DashAttackVoidCleave: data_gen.skillParams['dodge']['DashAttackVoidCleave'],
    DodgeCounterRisingEmbers:
      data_gen.skillParams['dodge']['DodgeCounterRisingEmbers'],
    DodgeSpatialReconstruction:
      data_gen.skillParams['dodge']['DodgeSpatialReconstruction'],
    DashAttackRealityReversal:
      data_gen.skillParams['dodge']['DashAttackRealityReversal'],
    DodgeExpedition: data_gen.skillParams['dodge']['DodgeExpedition'],
    DashAttackExpeditionShadowrealmAssault:
      data_gen.skillParams['dodge']['DashAttackExpeditionShadowrealmAssault'],
    DodgeCounterFrostflameEdge:
      data_gen.skillParams['dodge']['DodgeCounterFrostflameEdge'],
    SwitchLeadOneBodyOneHeart:
      data_gen.skillParams['dodge']['SwitchLeadOneBodyOneHeart'],
  },
  special: {
    SpecialAttackNightburn:
      data_gen.skillParams['special']['SpecialAttackNightburn'],
    EXSpecialAttackNightburnDawnrise:
      data_gen.skillParams['special']['EXSpecialAttackNightburnDawnrise'],
    EXSpecialAttackNightburnDawnriseModified:
      data_gen.skillParams['special'][
        'EXSpecialAttackNightburnDawnriseModified'
      ],
    EXSpecialAttackNightburnEternalDarknesssDemise:
      data_gen.skillParams['special'][
        'EXSpecialAttackNightburnEternalDarknesssDemise'
      ],
    SpecialAttackKindledLight:
      data_gen.skillParams['special']['SpecialAttackKindledLight'],
    EXSpecialAttackKindledLightFadingDarkness:
      data_gen.skillParams['special'][
        'EXSpecialAttackKindledLightFadingDarkness'
      ],
    EXSpecialAttackKindledLightFadingDarknessModified:
      data_gen.skillParams['special'][
        'EXSpecialAttackKindledLightFadingDarknessModified'
      ],
    EXSpecialAttackKindledLightTorchOfEternalDay:
      data_gen.skillParams['special'][
        'EXSpecialAttackKindledLightTorchOfEternalDay'
      ],
  },
  chain: {
    ChainAttackADreamForAll:
      data_gen.skillParams['chain']['ChainAttackADreamForAll'],
    UltimateFaceTheRoadAheadTogether:
      data_gen.skillParams['chain']['UltimateFaceTheRoadAheadTogether'],
    ChainAttackInTheNameOfSunbringer:
      data_gen.skillParams['chain']['ChainAttackInTheNameOfSunbringer'],
    UltimateThisWishShallReshapeTheWorld:
      data_gen.skillParams['chain']['UltimateThisWishShallReshapeTheWorld'],
  },
  assist: {
    QuickAssistFearlessAid:
      data_gen.skillParams['assist']['QuickAssistFearlessAid'],
    AssistFollowUpUnfalteringZeal:
      data_gen.skillParams['assist']['AssistFollowUpUnfalteringZeal'],
    QuickAssistBladesPath:
      data_gen.skillParams['assist']['QuickAssistBladesPath'],
    AssistFollowUpUnwaveringDevotion:
      data_gen.skillParams['assist']['AssistFollowUpUnwaveringDevotion'],
    DefensiveAssistVowOfProtection:
      data_gen.skillParams['assist']['DefensiveAssistVowOfProtection'],
    CounterAssistBastionOfHope:
      data_gen.skillParams['assist']['CounterAssistBastionOfHope'],
    AssistFollowUpLighthouseInTheSky:
      data_gen.skillParams['assist']['AssistFollowUpLighthouseInTheSky'],
  },
  core: {
    gashMaxStacks: data_gen.coreParams[0][0],
    critThreshold: data_gen.coreParams[2][0],
    critDmgStep: data_gen.coreParams[3][0],
    critPerCritDmg: data_gen.coreParams[4][0],
    sharpnessOnEnter: data_gen.coreParams[5][0],
    investigationCooldown: data_gen.coreParams[6][0],
    eternalDayCrit_: data_gen.coreParams[7],
    eternalDayDefIgn_: data_gen.coreParams[8],
    eternalDayDuration: data_gen.coreParams[9][0],
    defensiveAssistDazeInc_: data_gen.coreParams[10],
    assistFollowUpGashBuildup_: data_gen.coreParams[11],
    assistFollowUpDmg_: data_gen.coreParams[12],
    wishfirePerGash: data_gen.coreParams[13][0],
    wishfireMax: data_gen.coreParams[14][0],
    wishfireCost: data_gen.coreParams[15][0],
  },
  ability: {
    lacerationDmg_: data_gen.abilityParams[0],
    duration: data_gen.abilityParams[1],
  },
  m1: {
    wishfire: data_gen.mindscapeParams[0][0],
    gashBuildup_: data_gen.mindscapeParams[0][4],
    fire_resIgn_: data_gen.mindscapeParams[0][5],
  },
  m2: {
    embermark: data_gen.mindscapeParams[1][0],
    embermarkBoost: data_gen.mindscapeParams[1][1],
    decibels: data_gen.mindscapeParams[1][2],
  },
  m4: {
    decibels: data_gen.mindscapeParams[3][0],
    embermarkBoost: data_gen.mindscapeParams[3][2],
    dmg_: data_gen.mindscapeParams[3][4],
  },
  m6: {
    embermark: data_gen.mindscapeParams[5][2],
    defIgn_: data_gen.mindscapeParams[5][3],
  },
} as const

export default dm
