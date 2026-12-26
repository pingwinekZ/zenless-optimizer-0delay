import { ColorText } from '@zenless-optimizer/common/ui'
import { CalcContext } from '@zenless-optimizer/game-opt/formula-ui'
import { read } from '@zenless-optimizer/pando/engine'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { Trigger, team } from '@zenless-optimizer/zzz/formula'
import { GameDesc, GameDescSlice } from '@zenless-optimizer/zzz/i18n'
import { useContext, useMemo } from 'react'
import { trans } from '../../util'
import {
  AbilityBodyText,
  AbilityGateContext,
  CoreGameDesc,
  createBaseSheet,
  fieldForBuff,
  PrefixedLine,
  useEffectiveMindscape,
} from '../sheetUtil'
import { getVariant } from '../util'

const key: CharacterKey = 'Trigger'
const [, ch] = trans('char', key)
const cond = Trigger.conditionals
const buff = Trigger.buffs
const formula = Trigger.formulas

function CoreDescription() {
  const mindscape = useEffectiveMindscape(key)
  return (
    <>
      <CoreGameDesc characterKey={key} />
      <PrefixedLine prefix="M1" dimmed={mindscape < 1}>
        <GameDescSlice
          ns="char_Trigger_gen"
          key18="mindscapes.1.desc"
          from="The Stun DMG Multiplier"
          to="Soul-Searching Gaze"
        />
      </PrefixedLine>
    </>
  )
}

function AbilityDescription() {
  const calc = useContext(CalcContext)
  const gate = useMemo(() => {
    if (!calc) return true
    const attackCount = calc.compute(
      read(team.common.count.withSpecialty('attack').tag)
    ).val as number
    const electricCount = calc.compute(read(team.common.count.electric.tag))
      .val as number
    return attackCount + electricCount >= 2
  }, [calc])
  return (
    <AbilityGateContext.Provider value={gate}>
      <>
        <GameDesc ns="char_Trigger_gen" key18="ability.desc.0" />
        <AbilityBodyText characterKey={key}>
          <GameDescSlice
            ns="char_Trigger_gen"
            key18="ability.desc.1"
            from="When Trigger's CRIT Rate exceeds"
            to="75%"
          />
        </AbilityBodyText>
      </>
    </AbilityGateContext.Provider>
  )
}

const sheet = createBaseSheet(key, {
  core: [
    {
      type: 'conditional',
      conditional: {
        label: ch('coreCond'),
        description: <CoreDescription />,
        metadata: cond.aftershock_hit,
        fields: [fieldForBuff(buff.core_stun_)],
      },
    },
  ],
  ability: [
    {
      type: 'fields',
      description: <AbilityDescription />,
      header: { icon: null, text: ch('ability_header') },
      fields: [
        {
          title: (
            <ColorText color={getVariant(buff.ability_aftershock_dazeInc_.tag)}>
              {ch('ability_aftershock_dazeInc_')}
            </ColorText>
          ),
          fieldRef: buff.ability_aftershock_dazeInc_.tag,
        },
      ],
    },
  ],
  m2: [
    {
      type: 'conditional',
      conditional: {
        label: ch('m2Cond'),
        description: (
          <GameDesc ns="char_Trigger_gen" key18="mindscapes.2.desc" />
        ),
        metadata: cond.hunters_gaze,
        fields: [fieldForBuff(buff.m2_crit_dmg_)],
      },
    },
  ],
  m4: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m4_header') },
      fields: [
        {
          title: (
            <ColorText color={getVariant(formula.m4_disconnect_dmg.tag)}>
              {ch('m4_disconnect_dmg')}
            </ColorText>
          ),
          fieldRef: formula.m4_disconnect_dmg.tag,
        },
        {
          title: (
            <ColorText color={getVariant(formula.m4_disconnect_daze.tag)}>
              {ch('m4_disconnect_daze')}
            </ColorText>
          ),
          fieldRef: formula.m4_disconnect_daze.tag,
        },
      ],
    },
  ],
  m6: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m6_header') },
      fields: [
        {
          title: (
            <ColorText
              color={getVariant(formula.m6_armor_break_rounds_dmg.tag)}
            >
              {ch('m6_armor_break_rounds_dmg')}
            </ColorText>
          ),
          fieldRef: formula.m6_armor_break_rounds_dmg.tag,
        },
      ],
    },
  ],
})

export default sheet
