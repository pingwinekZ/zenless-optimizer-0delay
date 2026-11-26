import { prettify } from '@zenless-optimizer/common/util'
import {
  compileTagMapValues,
  setDebugMode,
} from '@zenless-optimizer/pando/engine'
import type {
  CharacterKey,
  SpecialityKey,
  WengineKey,
} from '@zenless-optimizer/zzz/consts'
import { getWengineStat } from '@zenless-optimizer/zzz/stats'
import {
  charTagMapNodeEntries,
  conditionals,
  teamData,
  wengineTagMapNodeEntries,
  withMember,
} from '../..'
import { Calculator } from '../../calculator'
import { data, keys, values } from '..'
import type { Read } from '../util'
import {
  conditionalEntries,
  convert,
  enemy,
  enemyDebuff,
  own,
  ownBuff,
  ownTag,
  type TagMapNodeEntries,
} from '../util'

setDebugMode(true)
// This is generally unnecessary, but without it, some tags in `DebugCalculator` will be missing
Object.assign(values, compileTagMapValues(keys, data))
const specialityMap: Record<SpecialityKey, CharacterKey> = {
  attack: 'Billy',
  stun: 'Anby',
  anomaly: 'Piper',
  support: 'Nicole',
  defense: 'Ben',
  armorer: 'Claret',
}

function testCharacterData(wengineKey: WengineKey) {
  const type = getWengineStat(wengineKey).type
  const characterKey = specialityMap[type]
  const data: TagMapNodeEntries = [
    ...teamData([characterKey]),
    ...withMember(
      characterKey,
      ...charTagMapNodeEntries({
        level: 60,
        promotion: 5,
        key: characterKey,
        mindscape: 0,
        basic: 0,
        dodge: 0,
        special: 0,
        assist: 0,
        chain: 0,
        core: 0,
      }),
      ...wengineTagMapNodeEntries({
        key: wengineKey,
        level: 60,
        modification: 5,
        phase: 5,
      })
    ),
    own.common.critMode.add('avg'),
    enemy.common.def.add(953),
    enemy.common.res_.electric.add(0.1),
    enemyDebuff.common.resRed_.electric.add(0.15),
    enemyDebuff.common.dmgInc_.add(0.1),
    enemyDebuff.common.dmgRed_.add(0.15),
    enemyDebuff.common.stun_.add(1.5),
  ]
  return { data, characterKey }
}

function cond(
  characterKey: CharacterKey,
  wKey: WengineKey,
  name: string,
  value: number
) {
  return conditionalEntries(wKey, characterKey, null)(name, value)
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function printDebug(calc: Calculator, read: Read) {
  console.log(prettify(calc.toDebug().compute(read)))
}

describe('Disc sheets test', () => {
  it('BashfulDemon', () => {
    const { data, characterKey } = testCharacterData('BashfulDemon')
    data.push(
      cond(
        characterKey,
        'BashfulDemon',
        conditionals.BashfulDemon.launch_ex_attack.name,
        4
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.dmg_.ice).val).toBeCloseTo(0.24) // passive
    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(4 * 0.032) // cond
  })

  it('BloodmarrowCoffer', () => {
    const { data, characterKey } = testCharacterData('BloodmarrowCoffer')
    const char = convert(ownTag, { et: 'own', src: characterKey })
    // P5: 0.8% DMG per whole 1% CRIT over 100%, capped at 40%
    const baseCrit = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    )
      .withTag({ src: characterKey, dst: characterKey })
      .compute(char.final.crit_).val
    const critDmgAt = (critRate: number) =>
      new Calculator(
        keys,
        values,
        compileTagMapValues(keys, [
          ...data,
          ownBuff.combat.crit_.add(critRate - baseCrit),
        ])
      )
        .withTag({ src: characterKey, dst: characterKey })
        .compute(char.combat.common_dmg_).val

    expect(critDmgAt(1.01)).toBeCloseTo(0.008) // 1 step
    expect(critDmgAt(1.019)).toBeCloseTo(0.008) // fractional excess floored away
    expect(critDmgAt(1.02)).toBeCloseTo(0.016) // 2 steps
    expect(critDmgAt(1.025)).toBeCloseTo(0.016) // still 2 steps
    expect(critDmgAt(1.51)).toBeCloseTo(0.4) // capped at 40%
  })

  // BigCyliner should be here but no conds

  it('BlazingLaurel', () => {
    const { data, characterKey } = testCharacterData('BlazingLaurel')
    data.push(
      cond(
        characterKey,
        'BlazingLaurel',
        conditionals.BlazingLaurel.quickOrPerfectAssistUsed.name,
        1
      ),
      cond(
        characterKey,
        'BlazingLaurel',
        conditionals.BlazingLaurel.wilt.name,
        30
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    // expect(calc.compute(char.final.impact_).val).toBeCloseTo(0.4)
    // Base + W-engine cond
    expect(calc.compute(char.final.crit_dmg_.ice).val).toBeCloseTo(
      0.5 + 30 * 0.024
    )
    expect(calc.compute(char.final.crit_dmg_.fire).val).toBeCloseTo(
      0.5 + 30 * 0.024
    )
  })

  it('BoxCutter', () => {
    const { data, characterKey } = testCharacterData('BoxCutter')
    data.push(
      cond(
        characterKey,
        'BoxCutter',
        conditionals.BoxCutter.launchedAftershock.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.dmg_.physical).val).toBeCloseTo(0.24)
  })

  it('BunnyBand', () => {
    const { data, characterKey } = testCharacterData('BunnyBand')
    data.push(
      cond(
        characterKey,
        'BunnyBand',
        conditionals.BunnyBand.wearerShielded.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.hp_).val).toBeCloseTo(0.128)
    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.16)
  })

  it('CannonRotor', () => {
    const { data, characterKey } = testCharacterData('CannonRotor')
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.12)
  })

  it('DeepSeaVisitor', () => {
    const { data, characterKey } = testCharacterData('DeepSeaVisitor')
    data.push(
      cond(
        characterKey,
        'DeepSeaVisitor',
        conditionals.DeepSeaVisitor.basicHit.name,
        1
      ),
      cond(
        characterKey,
        'DeepSeaVisitor',
        conditionals.DeepSeaVisitor.iceDashAtkHit.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.dmg_.ice).val).toBeCloseTo(0.5)
    expect(calc.compute(char.combat.crit_).val).toBeCloseTo(0.4)
  })

  it('DemaraBatteryMarkII', () => {
    const { data, characterKey } = testCharacterData('DemaraBatteryMarkII')
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.dmg_.electric).val).toBeCloseTo(0.24)
  })

  it('DragonfireMirage', () => {
    const { data, characterKey } = testCharacterData('DragonfireMirage')
    const char = convert(ownTag, { et: 'own', src: characterKey })
    const calcWith = (triggered: boolean) =>
      new Calculator(
        keys,
        values,
        compileTagMapValues(keys, [
          ...data,
          cond(
            characterKey,
            'DragonfireMirage',
            conditionals.DragonfireMirage.ex_special_or_enter.name,
            triggered ? 1 : 0
          ),
        ])
      ).withTag({ src: characterKey, dst: characterKey })

    // P5 passive: CRIT Rate 28%
    const on = calcWith(true)
    expect(on.compute(char.combat.crit_).val).toBeCloseTo(0.28)
    expect(on.compute(char.final.dmg_.fire).val).toBeCloseTo(0.32)
    expect(on.compute(char.final.sharp_dmg_.fire).val).toBeCloseTo(0.16)

    // Fire DMG / Fire Sharp DMG only apply while the conditional holds
    const off = calcWith(false)
    expect(off.compute(char.combat.crit_).val).toBeCloseTo(0.28)
    expect(off.compute(char.final.dmg_.fire).val).toBeCloseTo(0)
    expect(off.compute(char.final.sharp_dmg_.fire).val).toBeCloseTo(0)
  })

  it('DrillRigRedAxis', () => {
    const { data, characterKey } = testCharacterData('DrillRigRedAxis')
    data.push(
      cond(
        characterKey,
        'DrillRigRedAxis',
        conditionals.DrillRigRedAxis.exSpecialOrChainUsed.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.dmg_.electric.basic[0]).val).toBeCloseTo(0.8)
    expect(calc.compute(char.final.dmg_.electric.dash[0]).val).toBeCloseTo(0.8)
  })

  it('ElectroLipGloss', () => {
    const { data, characterKey } = testCharacterData('ElectroLipGloss')
    data.push(
      cond(
        characterKey,
        'ElectroLipGloss',
        conditionals.ElectroLipGloss.anomalyOnEnemy.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.16)
    expect(calc.compute(char.final.common_dmg_).val).toBeCloseTo(0.25)
  })

  it('ElegantVanity', () => {
    const { data, characterKey } = testCharacterData('ElegantVanity')
    data.push(
      cond(
        characterKey,
        'ElegantVanity',
        conditionals.ElegantVanity.consumed25Energy.name,
        2
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.common_dmg_).val).toBeCloseTo(2 * 0.16)
  })

  it('FlamemakerShaker', () => {
    const { data, characterKey } = testCharacterData('FlamemakerShaker')
    data.push(
      cond(
        characterKey,
        'FlamemakerShaker',
        conditionals.FlamemakerShaker.exSpecialAssistHits.name,
        10
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.common_dmg_).val).toBeCloseTo(10 * 0.07)
    expect(calc.compute(char.combat.anomProf).val).toBeCloseTo(100)
  })

  it('FusionCompiler', () => {
    const { data, characterKey } = testCharacterData('FusionCompiler')
    data.push(
      cond(
        characterKey,
        'FusionCompiler',
        conditionals.FusionCompiler.specialUsed.name,
        3
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.24)
    expect(calc.compute(char.combat.anomProf).val).toBeCloseTo(3 * 50)
  })

  it('GildedBlossom', () => {
    const { data, characterKey } = testCharacterData('GildedBlossom')
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.096)
    expect(calc.compute(char.final.dmg_.exSpecial[0]).val).toBeCloseTo(0.24)
  })

  it('HailstormShrine', () => {
    const { data, characterKey } = testCharacterData('HailstormShrine')
    data.push(
      cond(
        characterKey,
        'HailstormShrine',
        conditionals.HailstormShrine.exSpecialOrAnomaly.name,
        2
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    // Base + passive
    expect(calc.compute(char.final.crit_dmg_).val).toBeCloseTo(0.5 + 0.8)
    expect(calc.compute(char.final.dmg_.ice).val).toBeCloseTo(2 * 0.32)
  })

  it('HeartstringNocturne', () => {
    const { data, characterKey } = testCharacterData('HeartstringNocturne')
    data.push(
      cond(
        characterKey,
        'HeartstringNocturne',
        conditionals.HeartstringNocturne.heartstring.name,
        2
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    // Base + passive
    expect(calc.compute(char.final.crit_dmg_).val).toBeCloseTo(0.5 + 0.8)
    expect(calc.compute(char.final.resIgn_.fire.chain[0]).val).toBeCloseTo(
      2 * 0.2
    )
    expect(calc.compute(char.final.resIgn_.fire.ult[0]).val).toBeCloseTo(
      2 * 0.2
    )
  })

  it('HellfireGears', () => {
    const { data, characterKey } = testCharacterData('HellfireGears')
    data.push(
      cond(
        characterKey,
        'HellfireGears',
        conditionals.HellfireGears.exSpecialUsed.name,
        2
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.impact_).val).toBeCloseTo(2 * 0.2)
  })

  it('Housekeeper', () => {
    const { data, characterKey } = testCharacterData('Housekeeper')
    data.push(
      cond(
        characterKey,
        'Housekeeper',
        conditionals.Housekeeper.exSpecialHits.name,
        15
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.dmg_.physical).val).toBeCloseTo(15 * 0.048)
  })

  it('IceJadeTeapot', () => {
    const { data, characterKey } = testCharacterData('IceJadeTeapot')
    data.push(
      cond(
        characterKey,
        'IceJadeTeapot',
        conditionals.IceJadeTeapot.teariffic.name,
        30
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.impact_).val).toBeCloseTo(30 * 0.014)
    expect(calc.compute(char.final.common_dmg_).val).toBeCloseTo(0.32)
  })

  it('IridescentStarsong', () => {
    const { data, characterKey } = testCharacterData('IridescentStarsong')
    const char = convert(ownTag, { et: 'own', src: characterKey })
    const calcAt = (shield: number, stacks: number) => {
      const at = [...data]
      if (shield)
        at.push(
          cond(
            characterKey,
            'IridescentStarsong',
            conditionals.IridescentStarsong.granted_shield.name,
            shield
          )
        )
      if (stacks)
        at.push(
          cond(
            characterKey,
            'IridescentStarsong',
            conditionals.IridescentStarsong.aftershock_stacks.name,
            stacks
          )
        )
      return new Calculator(
        keys,
        values,
        compileTagMapValues(keys, at)
      ).withTag({ src: characterKey, dst: characterKey })
    }
    const base = calcAt(0, 0)
    const shield = calcAt(1, 0)

    // Phase 5: 24% Shield, unconditional
    expect(base.compute(char.combat.shield_).val).toBeCloseTo(0.24)
    expect(shield.compute(char.combat.shield_).val).toBeCloseTo(0.24)
    // Phase 5: 24% squad Laceration DMG only while granting Shield
    expect(base.compute(char.combat.laceration_dmg_).val).toBeCloseTo(0)
    expect(shield.compute(char.combat.laceration_dmg_).val).toBeCloseTo(0.24)
    // Phase 5: 13.6% squad DMG per Aftershock stack, max 2
    expect(base.compute(char.combat.common_dmg_).val).toBeCloseTo(0)
    expect(calcAt(1, 1).compute(char.combat.common_dmg_).val).toBeCloseTo(0.136)
    expect(calcAt(1, 2).compute(char.combat.common_dmg_).val).toBeCloseTo(
      2 * 0.136
    )
  })

  it('IdentityBase', () => {
    const { data, characterKey } = testCharacterData('IdentityBase')
    data.push(
      cond(
        characterKey,
        'IdentityBase',
        conditionals.IdentityBase.equipperAttacked.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.def_).val).toBeCloseTo(0.32)
  })

  // IdentityInflection should be here but no conds

  it('KaboomTheCannon', () => {
    const { data, characterKey } = testCharacterData('KaboomTheCannon')
    data.push(
      cond(
        characterKey,
        'KaboomTheCannon',
        conditionals.KaboomTheCannon.allyHitsEnemy.name,
        4
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(4 * 0.04)
  })

  it('LunarDecrescent', () => {
    const { data, characterKey } = testCharacterData('LunarDecrescent')
    data.push(
      cond(
        characterKey,
        'LunarDecrescent',
        conditionals.LunarDecrescent.chainOrUltUsed.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.common_dmg_).val).toBeCloseTo(0.25)
  })

  // LunarNoviluna should be here but no conds

  it('LunarPleniluna', () => {
    const { data, characterKey } = testCharacterData('LunarPleniluna')
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.final.dmg_.basic[0]).val).toBeCloseTo(0.2)
    expect(calc.compute(char.final.dmg_.dash[0]).val).toBeCloseTo(0.2)
    expect(calc.compute(char.final.dmg_.dodgeCounter[0]).val).toBeCloseTo(0.2)
  })

  it('MagneticStormAlpha', () => {
    const { data, characterKey } = testCharacterData('MagneticStormAlpha')
    data.push(
      cond(
        characterKey,
        'MagneticStormAlpha',
        conditionals.MagneticStormAlpha.anomalyBuildupIncreased.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.anomMas).val).toBeCloseTo(40)
  })

  it('MagneticStormBravo', () => {
    const { data, characterKey } = testCharacterData('MagneticStormBravo')
    data.push(
      cond(
        characterKey,
        'MagneticStormBravo',
        conditionals.MagneticStormBravo.anomalyBuildupIncreased.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.anomProf).val).toBeCloseTo(40)
  })

  // MagneticStormCharlie should be here but no conds

  it('MarcatoDesire', () => {
    const { data, characterKey } = testCharacterData('MarcatoDesire')
    data.push(
      cond(
        characterKey,
        'MarcatoDesire',
        conditionals.MarcatoDesire.stacks.name,
        2
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(2 * 0.096)
  })

  it('OriginalTransmorpher', () => {
    const { data, characterKey } = testCharacterData('OriginalTransmorpher')
    data.push(
      cond(
        characterKey,
        'OriginalTransmorpher',
        conditionals.OriginalTransmorpher.equipperHit.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.hp_).val).toBeCloseTo(0.125)
    expect(calc.compute(char.combat.impact_).val).toBeCloseTo(0.16)
  })

  it('PeacekeeperSpecialized', () => {
    const { data, characterKey } = testCharacterData('PeacekeeperSpecialized')
    const _calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const _char = convert(ownTag, { et: 'own', src: characterKey })

    // TODO: check anomaly buildup
  })

  // TODO: add PreciousFossilizedCore

  it('RainforestGourmet', () => {
    const { data, characterKey } = testCharacterData('RainforestGourmet')
    data.push(
      cond(
        characterKey,
        'RainforestGourmet',
        conditionals.RainforestGourmet.energyConsumed.name,
        10
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(10 * 0.04)
  })

  it('RequiemAraneae', () => {
    const { data, characterKey } = testCharacterData('RequiemAraneae')
    const char = convert(ownTag, { et: 'own', src: characterKey })
    const calcAt = (stacks: number) => {
      const at = [...data]
      if (stacks)
        at.push(
          cond(
            characterKey,
            'RequiemAraneae',
            conditionals.RequiemAraneae.ex_stacks.name,
            stacks
          )
        )
      return new Calculator(
        keys,
        values,
        compileTagMapValues(keys, at)
      ).withTag({ src: characterKey, dst: characterKey })
    }
    const base = calcAt(0)
    const baseProf = base.compute(char.final.anomProf).val

    // Phase 5: 48 Anomaly Proficiency per stack, max 3
    expect(calcAt(1).compute(char.final.anomProf).val).toBeCloseTo(
      baseProf + 48
    )
    expect(calcAt(3).compute(char.final.anomProf).val).toBeCloseTo(
      baseProf + 3 * 48
    )
    // Phase 5: 48% DMG and 24% Disorder DMG only at 3 stacks
    expect(
      calcAt(2).compute(char.final.common_dmg_).val -
        base.compute(char.final.common_dmg_).val
    ).toBeCloseTo(0)
    expect(
      calcAt(3).compute(char.final.common_dmg_).val -
        base.compute(char.final.common_dmg_).val
    ).toBeCloseTo(0.48)
    expect(calcAt(2).compute(char.combat.buff_.disorder[0]).val).toBeCloseTo(0)
    expect(calcAt(3).compute(char.combat.buff_.disorder[0]).val).toBeCloseTo(
      0.24
    )
  })

  it('ReverbMarkI', () => {
    const { data, characterKey } = testCharacterData('ReverbMarkI')
    data.push(
      cond(
        characterKey,
        'ReverbMarkI',
        conditionals.ReverbMarkI.exSpecialUsed.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.impact_).val).toBeCloseTo(0.12)
  })

  it('ReverbMarkII', () => {
    const { data, characterKey } = testCharacterData('ReverbMarkII')
    data.push(
      cond(
        characterKey,
        'ReverbMarkII',
        conditionals.ReverbMarkII.exSpecialOrChainUsed.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.anomMas).val).toBeCloseTo(16)
    expect(calc.compute(char.combat.anomProf).val).toBeCloseTo(16)
  })

  it('ReverbMarkIII', () => {
    const { data, characterKey } = testCharacterData('ReverbMarkIII')
    data.push(
      cond(
        characterKey,
        'ReverbMarkIII',
        conditionals.ReverbMarkIII.chainOrUltUsed.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.12)
  })

  it('RiotSuppressorMarkVI', () => {
    const { data, characterKey } = testCharacterData('RiotSuppressorMarkVI')
    data.push(
      cond(
        characterKey,
        'RiotSuppressorMarkVI',
        conditionals.RiotSuppressorMarkVI.charge.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    // Base + wengine bonus
    expect(calc.compute(char.final.crit_).val).toBeCloseTo(0.35)
    expect(calc.compute(char.final.dmg_.ether.basic[0]).val).toBeCloseTo(0.7)
    expect(calc.compute(char.final.dmg_.ether.dash[0]).val).toBeCloseTo(0.7)
  })

  it('RoaringRide', () => {
    const { data, characterKey } = testCharacterData('RoaringRide')
    data.push(
      cond(characterKey, 'RoaringRide', conditionals.RoaringRide.atk_.name, 1),
      cond(
        characterKey,
        'RoaringRide',
        conditionals.RoaringRide.anomProf.name,
        1
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.atk_).val).toBeCloseTo(0.128)
    expect(calc.compute(char.combat.anomProf).val).toBeCloseTo(64)
    // TODO: check anomaly buildup rate
  })

  it('SeveredInnocence', () => {
    const { data, characterKey } = testCharacterData('SeveredInnocence')
    data.push(
      cond(
        characterKey,
        'SeveredInnocence',
        conditionals.SeveredInnocence.basicSpecialAftershockHit.name,
        3
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    // Base + wengine bonus
    expect(calc.compute(char.combat.crit_dmg_).val).toBeCloseTo(0.48 + 3 * 0.16)
    expect(calc.compute(char.combat.dmg_.electric).val).toBeCloseTo(0.32)
  })

  it('SharpenedStinger', () => {
    const { data, characterKey } = testCharacterData('SharpenedStinger')
    data.push(
      cond(
        characterKey,
        'SharpenedStinger',
        conditionals.SharpenedStinger.predatoryInstinct.name,
        3
      )
    )
    const calc = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: characterKey, dst: characterKey })
    const char = convert(ownTag, { et: 'own', src: characterKey })

    expect(calc.compute(char.combat.dmg_.physical).val).toBeCloseTo(3 * 0.24)
    // TODO: check anomaly buildup rate
  })

  it('HalfSugarBunny multi-member non-stacking', () => {
    const members = ['Billy', 'Ben', 'Seth']
    const data: TagMapNodeEntries = [
      ...teamData(members),
      ...withMember(
        'Billy',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Billy',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        })
      ),
      ...withMember(
        'Ben',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Ben',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        }),
        ...wengineTagMapNodeEntries({
          key: 'HalfSugarBunny',
          level: 60,
          modification: 5,
          phase: 5,
        })
      ),
      ...withMember(
        'Seth',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Seth',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        }),
        ...wengineTagMapNodeEntries({
          key: 'HalfSugarBunny',
          level: 60,
          modification: 5,
          phase: 5,
        })
      ),
      own.common.critMode.add('avg'),
      enemy.common.def.add(953),
      enemy.common.res_.electric.add(0.1),
      enemyDebuff.common.resRed_.electric.add(0.15),
      enemyDebuff.common.dmgInc_.add(0.1),
      enemyDebuff.common.dmgRed_.add(0.15),
      enemyDebuff.common.stun_.add(1.5),
    ]

    // Billy (no wengine) should get the team's non-stacked HalfSugarBunny buff
    const calcBilly = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: 'Billy', dst: 'Billy' })
    const billy = convert(ownTag, { et: 'own', src: 'Billy' })
    const billyHp = calcBilly.compute(billy.combat.hp_).val

    // Ben (w/ wengine) gets his own stackIn + team buff (same value, non-stacked)
    const calcBen = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: 'Ben', dst: 'Ben' })
    const ben = convert(ownTag, { et: 'own', src: 'Ben' })
    const benHp = calcBen.compute(ben.combat.hp_).val

    // Seth (w/ wengine) same as Ben
    const calcSeth = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, data)
    ).withTag({ src: 'Seth', dst: 'Seth' })
    const seth = convert(ownTag, { et: 'own', src: 'Seth' })
    const sethHp = calcSeth.compute(seth.combat.hp_).val

    // All three should get the team buff 0.16 (non-stacked, applied once via team routing)
    expect(billyHp).toBeCloseTo(0.16, 2)
    expect(benHp).toBeCloseTo(0.16, 2)
    expect(sethHp).toBeCloseTo(0.16, 2)
  })

  it('HalfSugarBunny buff goes away when wengine is removed', () => {
    const members = ['Billy', 'Seth']
    // Billy has no wengine, Seth has HalfSugarBunny
    const dataWithBuff: TagMapNodeEntries = [
      ...teamData(members),
      ...withMember(
        'Billy',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Billy',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        })
      ),
      ...withMember(
        'Seth',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Seth',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        }),
        ...wengineTagMapNodeEntries({
          key: 'HalfSugarBunny',
          level: 60,
          modification: 5,
          phase: 5,
        })
      ),
      own.common.critMode.add('avg'),
    ]

    // Seth has the wengine → both get the buff
    const calcWithBuff = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, dataWithBuff)
    ).withTag({ src: 'Billy', dst: 'Billy' })
    const billy = convert(ownTag, { et: 'own', src: 'Billy' })
    expect(calcWithBuff.compute(billy.combat.hp_).val).toBeCloseTo(0.16, 2)

    // Now remove HalfSugarBunny from Seth (no wengine entries)
    const dataWithoutBuff: TagMapNodeEntries = [
      ...teamData(members),
      ...withMember(
        'Billy',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Billy',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        })
      ),
      ...withMember(
        'Seth',
        ...charTagMapNodeEntries({
          level: 60,
          promotion: 5,
          key: 'Seth',
          mindscape: 0,
          basic: 0,
          dodge: 0,
          special: 0,
          assist: 0,
          chain: 0,
          core: 0,
        })
        // No wengine → wengineTagMapNodeEntries is omitted
      ),
      own.common.critMode.add('avg'),
    ]

    const calcWithoutBuff = new Calculator(
      keys,
      values,
      compileTagMapValues(keys, dataWithoutBuff)
    ).withTag({ src: 'Billy', dst: 'Billy' })
    // Buff should be 0: no one has HalfSugarBunny equipped
    expect(calcWithoutBuff.compute(billy.combat.hp_).val).toBeCloseTo(0, 2)
  })
})
