import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { getCharStat } from '../../../char'

const key: CharacterKey = 'Kafka'
const data_gen = getCharStat(key)

const dm = {
  basic: {
    BasicAttackTorture: data_gen.skillParams['basic']['BasicAttackTorture'],
    BasicAttackDiscordantEcho:
      data_gen.skillParams['basic']['BasicAttackDiscordantEcho'],
  },
  dodge: {
    DodgeShadowPursuit: data_gen.skillParams['dodge']['DodgeShadowPursuit'],
    DashAttackPlunder: data_gen.skillParams['dodge']['DashAttackPlunder'],
    DodgeCounterEphemeral:
      data_gen.skillParams['dodge']['DodgeCounterEphemeral'],
  },
  special: {
    SpecialAttackNocturneHunt:
      data_gen.skillParams['special']['SpecialAttackNocturneHunt'],
    SpecialAttackNocturneHuntDelirium:
      data_gen.skillParams['special']['SpecialAttackNocturneHuntDelirium'],
    EXSpecialAttackNocturneHuntRecitative:
      data_gen.skillParams['special']['EXSpecialAttackNocturneHuntRecitative'],
    EXSpecialAttackNocturneHuntAria:
      data_gen.skillParams['special']['EXSpecialAttackNocturneHuntAria'],
  },
  chain: {
    ChainAttackMoonlightConcerto:
      data_gen.skillParams['chain']['ChainAttackMoonlightConcerto'],
    UltimateRequiemForYesterday:
      data_gen.skillParams['chain']['UltimateRequiemForYesterday'],
  },
  assist: {
    QuickAssistCaress: data_gen.skillParams['assist']['QuickAssistCaress'],
    DefensiveAssistDominance:
      data_gen.skillParams['assist']['DefensiveAssistDominance'],
    AssistFollowUpMonologue:
      data_gen.skillParams['assist']['AssistFollowUpMonologue'],
  },
  core: {
    anomProf: data_gen.coreParams[0],
    improvisedPerformance: data_gen.coreParams[1][0],
    improvisedPerformanceMax: data_gen.coreParams[2][0],
    lightningSurge_disorder_: data_gen.coreParams[3][0],
    lightningSurge_anomProf_: data_gen.coreParams[4],
    lightningSurge_cooldown: data_gen.coreParams[5][0],
    lightningSurge_bounces: data_gen.coreParams[6][0],
    lightningSurge_bounceReduction_: data_gen.coreParams[7][0],
    disorderStunMult_: data_gen.coreParams[8],
    disorderStunMult_cap_: data_gen.coreParams[9],
  },
  ability: {
    shockDuration: data_gen.abilityParams[0],
    maxElectricAnomalyDuration: data_gen.abilityParams[1],
    energyRegen_threshold: data_gen.abilityParams[2],
    anomMas_perStep: data_gen.abilityParams[3],
    energyRegen_step: data_gen.abilityParams[4],
    anomMas_max: data_gen.abilityParams[5],
    duration: data_gen.abilityParams[6],
  },
  m1: {
    disorder_dmg_: data_gen.mindscapeParams[0][0],
    resIgn_: data_gen.mindscapeParams[0][1],
    energyRestore: data_gen.mindscapeParams[0][2],
  },
  m2: {
    anomProf: data_gen.mindscapeParams[1][0],
    dmg_: data_gen.mindscapeParams[1][1],
    duration: data_gen.mindscapeParams[1][2],
  },
  m6: {
    exUses: data_gen.mindscapeParams[5][0],
    defIgn_: data_gen.mindscapeParams[5][1],
    reducedEnergyUses: data_gen.mindscapeParams[5][2],
    energyReduction_: data_gen.mindscapeParams[5][3],
    anomBuildup_: data_gen.mindscapeParams[5][4],
  },
} as const

export default dm
