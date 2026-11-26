import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { useCharacter } from '@zenless-optimizer/zzz/db-ui'
import { Sunbringer } from '@zenless-optimizer/zzz/formula'
import { GameDesc, GameDescSlice } from '@zenless-optimizer/zzz/i18n'
import { trans } from '../../util'
import { AbilityBodyText, createBaseSheet, fieldForBuff } from '../sheetUtil'

const key: CharacterKey = 'Sunbringer'
const [, ch] = trans('char', key)
const cond = Sunbringer.conditionals
const buff = Sunbringer.buffs
const ns = 'char_Sunbringer_gen'

function useCoreKey(paragraph: number) {
  const char = useCharacter(key)
  const coreLevel = char?.core ?? 0
  return `core.desc.${coreLevel}.${paragraph}`
}

function CritPerCritDmgDescription() {
  return (
    <GameDescSlice
      ns={ns}
      key18={useCoreKey(1)}
      from="For every 1% of Sunbringer's initial CRIT DMG"
      to="0.35%"
      toExact
    />
  )
}

function EternalDayDescription() {
  return (
    <GameDescSlice
      ns={ns}
      key18={useCoreKey(3)}
      from="Upon entering combat"
      to="of the target's DEF"
    />
  )
}

function DefensiveAssistDescription() {
  return (
    <GameDescSlice
      ns={ns}
      key18={useCoreKey(4)}
      from="Daze dealt by Dracaene's <ct color=#FFFFFF>Defensive Assist</ct>"
      to="increased by 50%"
    />
  )
}

function AssistFollowUpDescription() {
  return (
    <GameDescSlice
      ns={ns}
      key18={useCoreKey(4)}
      from="Gash Buildup Rate from Eldreda's"
      to="increased by 20%"
    />
  )
}

const sheet = createBaseSheet(key, {
  core: [
    {
      type: 'fields',
      header: { icon: null, text: ch('core_critPerCritDmg_header') },
      description: <CritPerCritDmgDescription />,
      fields: [fieldForBuff(buff.core_critPerCritDmg)],
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('eternalDayCond'),
        description: <EternalDayDescription />,
        metadata: cond.eternal_day,
        fields: [
          fieldForBuff(buff.core_eternalDay_crit_),
          fieldForBuff(buff.core_eternalDay_defIgn_),
        ],
      },
    },
    {
      type: 'fields',
      header: { icon: null, text: ch('core_defensiveAssist_header') },
      description: <DefensiveAssistDescription />,
      fields: [fieldForBuff(buff.core_defensiveAssist_dazeInc_)],
    },
    {
      type: 'fields',
      header: { icon: null, text: ch('core_assistFollowUp_header') },
      description: <AssistFollowUpDescription />,
      fields: [
        {
          title: ch('assistFollowUp_gashBuildup_'),
          fieldRef: buff.core_assistFollowUp_gashBuildup_.tag,
          team: false,
        },
        fieldForBuff(buff.core_assistFollowUp_dmg_),
      ],
    },
  ],
  ability: [
    {
      type: 'conditional',
      conditional: {
        label: ch('allWishesUnitedCond'),
        description: (
          <>
            <GameDesc ns={ns} key18="ability.desc.0" />
            <AbilityBodyText characterKey={key}>
              <GameDesc ns={ns} key18="ability.desc.1" />
            </AbilityBodyText>
          </>
        ),
        metadata: cond.all_wishes_united,
        fields: [fieldForBuff(buff.ability_allWishesUnited_laceration_)],
      },
    },
  ],
  m1: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m1_header') },
      description: (
        <GameDescSlice
          ns={ns}
          key18="mindscapes.1.desc"
          from="Sunbringer's Gash Buildup Rate"
          to="Fire DMG RES"
        />
      ),
      fields: [
        fieldForBuff(buff.m1_gashBuildup_),
        fieldForBuff(buff.m1_fire_resIgn_),
      ],
    },
  ],
  // M2 (Embermark accumulation / Decibels) has no damage-formula effect
  m4: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m4_header') },
      description: (
        <GameDescSlice
          ns={ns}
          key18="mindscapes.4.desc"
          from="Sunbringer's DMG dealt"
          to="10%"
        />
      ),
      fields: [fieldForBuff(buff.m4_dmg_)],
    },
  ],
  m6: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m6_header') },
      description: (
        <GameDescSlice
          ns={ns}
          key18="mindscapes.6.desc.3"
          from="DMG dealt by Sunbringer's skills ignores"
          to="target's DEF"
        />
      ),
      fields: [fieldForBuff(buff.m6_defIgn_)],
    },
  ],
})

export default sheet
