import { ColorText } from '@zenless-optimizer/common/ui'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { useCharacter } from '@zenless-optimizer/zzz/db-ui'
import { Kafka } from '@zenless-optimizer/zzz/formula'
import { GameDesc, GameDescSlice, GameText } from '@zenless-optimizer/zzz/i18n'
import { useTranslation } from 'react-i18next'
import { trans } from '../../util'
import {
  AbilityBodyText,
  createBaseSheet,
  fieldForBuff,
  SkillGameDesc,
} from '../sheetUtil'
import { getVariant } from '../util'

const key: CharacterKey = 'Kafka'
const [, ch] = trans('char', key)
const cond = Kafka.conditionals
const buff = Kafka.buffs
const formula = Kafka.formulas

const NS = 'char_Kafka_gen'

// Core description for the equipped core level (CAL tokens evaluated).
function KafkaCoreDescription({ paragraph }: { paragraph: number }) {
  const char = useCharacter(key)
  return (
    <SkillGameDesc
      characterKey={key}
      ns={NS}
      key18={`core.desc.${char?.core ?? 0}.${paragraph}`}
    />
  )
}

// Only the Anomaly Proficiency sentence of core ¶0.
function KafkaCoreApSentence() {
  const char = useCharacter(key)
  const { t } = useTranslation(NS)
  const text = t(`${NS}:core.desc.${char?.core ?? 0}.0`)
  if (typeof text !== 'string') return null
  const cut = text.indexOf('Using EX Special Attack')
  const sentence = (cut > 0 ? text.slice(0, cut) : text).trim()
  return <GameText text={sentence} />
}

const sheet = createBaseSheet(key, {
  perSkillAbility: {
    basic: {
      BasicAttackTorture: [
        {
          type: 'fields',
          // Damage target only — not a passive for the Optimize panel.
          hideInOptimize: true,
          header: { icon: null, text: ch('lightningSurge_header') },
          description: (
            <SkillGameDesc
              characterKey={key}
              ns={NS}
              key18="basic.BasicAttackTorture.desc"
              paragraph={2}
            />
          ),
          fields: [
            {
              title: (
                <ColorText
                  color={getVariant(formula.tortureLightningSurgeDmg.tag)}
                >
                  {ch('tortureLightningSurgeDmg')}
                </ColorText>
              ),
              fieldRef: formula.tortureLightningSurgeDmg.tag,
            },
          ],
        },
      ],
      BasicAttackDiscordantEcho: [
        {
          type: 'fields',
          hideInOptimize: true,
          header: { icon: null, text: ch('polarityDisorder_header') },
          description: (
            <SkillGameDesc
              characterKey={key}
              ns={NS}
              key18="basic.BasicAttackDiscordantEcho.desc"
              paragraph={3}
            />
          ),
          fields: [
            {
              title: (
                <ColorText
                  color={getVariant(formula.discordantEchoPolarityDmg.tag)}
                >
                  {ch('discordantEchoPolarityDmg')}
                </ColorText>
              ),
              fieldRef: formula.discordantEchoPolarityDmg.tag,
            },
          ],
        },
      ],
    },
    special: {
      EXSpecialAttackNocturneHuntRecitative: [
        {
          type: 'fields',
          hideInOptimize: true,
          header: { icon: null, text: ch('lightningSurge_header') },
          description: (
            <SkillGameDesc
              characterKey={key}
              ns={NS}
              key18="special.EXSpecialAttackNocturneHuntRecitative.desc"
              paragraph={3}
            />
          ),
          fields: [
            {
              title: (
                <ColorText
                  color={getVariant(formula.recitativeLightningSurgeDmg.tag)}
                >
                  {ch('recitativeLightningSurgeDmg')}
                </ColorText>
              ),
              fieldRef: formula.recitativeLightningSurgeDmg.tag,
            },
          ],
        },
      ],
    },
    chain: {
      UltimateRequiemForYesterday: [
        {
          type: 'fields',
          hideInOptimize: true,
          header: { icon: null, text: ch('polarityDisorder_header') },
          description: (
            <SkillGameDesc
              characterKey={key}
              ns={NS}
              key18="chain.UltimateRequiemForYesterday.desc"
              paragraph={2}
            />
          ),
          fields: [
            {
              title: (
                <ColorText color={getVariant(formula.ultimatePolarityDmg.tag)}>
                  {ch('ultimatePolarityDmg')}
                </ColorText>
              ),
              fieldRef: formula.ultimatePolarityDmg.tag,
            },
          ],
        },
      ],
    },
  },
  core: [
    {
      type: 'fields',
      header: { icon: null, text: ch('core_ap_header') },
      description: <KafkaCoreApSentence />,
      fields: [fieldForBuff(buff.core_anomProf)],
    },
    {
      type: 'fields',
      header: { icon: null, text: ch('core_disorder_header') },
      description: (
        <>
          <div style={{ marginBottom: 8 }}>
            <KafkaCoreDescription paragraph={3} />
          </div>
          <KafkaCoreDescription paragraph={4} />
        </>
      ),
      fields: [
        {
          ...fieldForBuff(buff.core_disorder_dmg_),
          title: (
            <ColorText color={getVariant(buff.core_disorder_dmg_.tag)}>
              {ch('core_disorder_dmg_')}
            </ColorText>
          ),
        },
      ],
    },
    {
      type: 'fields',
      header: { icon: null, text: ch('core_lightningSurge_header') },
      // Damage target only — not a passive for the Optimize panel.
      hideInOptimize: true,
      description: (
        <>
          <div style={{ marginBottom: 8 }}>
            <KafkaCoreDescription paragraph={1} />
          </div>
          <KafkaCoreDescription paragraph={2} />
        </>
      ),
      fields: [
        {
          title: (
            <ColorText color={getVariant(formula.lightningSurgeDmg.tag)}>
              {ch('lightningSurgeDmg')}
            </ColorText>
          ),
          fieldRef: formula.lightningSurgeDmg.tag,
        },
      ],
    },
  ],
  ability: [
    {
      type: 'fields',
      header: { icon: null, text: ch('ability_header') },
      description: (
        <>
          <GameDesc ns={NS} key18="ability.desc.0" />
          <AbilityBodyText characterKey={key}>
            <GameDesc ns={NS} key18="ability.desc.2" />
          </AbilityBodyText>
        </>
      ),
      fields: [fieldForBuff(buff.ability_anomMas)],
    },
  ],
  m1: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m1_disorder_header') },
      description: (
        <GameDescSlice
          ns={NS}
          key18="mindscapes.1.desc"
          from="<ct color=#FFFFFF>Disorder</ct> DMG dealt by all squad members"
          to="increases by 25%"
        />
      ),
      fields: [
        {
          ...fieldForBuff(buff.m1_disorder_dmg_),
          title: (
            <ColorText color={getVariant(buff.m1_disorder_dmg_.tag)}>
              {ch('m1_disorder_dmg_')}
            </ColorText>
          ),
        },
      ],
    },
    {
      type: 'fields',
      header: { icon: null, text: ch('m1_resIgn_header') },
      description: (
        <GameDescSlice
          ns={NS}
          key18="mindscapes.1.desc"
          from="DMG dealt by Kafka's"
          to="she gains 10 Energy"
        />
      ),
      fields: [
        {
          ...fieldForBuff(buff.m1_resIgn_),
          title: (
            <ColorText color={getVariant(buff.m1_resIgn_.tag)}>
              {ch('m1_resIgn_')}
            </ColorText>
          ),
        },
      ],
    },
  ],
  m2: [
    {
      type: 'conditional',
      conditional: {
        label: ch('m2Cond'),
        description: <GameDesc ns={NS} key18="mindscapes.2.desc" />,
        metadata: cond.hunters_overture,
        fields: [fieldForBuff(buff.m2_anomProf), fieldForBuff(buff.m2_dmg_)],
      },
    },
  ],
  m6: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m6_header') },
      description: (
        <GameDescSlice
          ns={NS}
          key18="mindscapes.6.desc"
          from="DMG dealt by <ct color=#FFFFFF>EX Special Attack: Nocturne Hunt - Recitative</ct> and the <ct color=#FFFFFF>Lightning Surge</ct> it triggers"
          to="ignores 30% of the target's DEF"
        />
      ),
      fields: [
        {
          ...fieldForBuff(buff.m6_defIgn_exSpecial_),
          title: (
            <ColorText color={getVariant(buff.m6_defIgn_exSpecial_.tag)}>
              {ch('m6_defIgn_exSpecial_')}
            </ColorText>
          ),
        },
        {
          ...fieldForBuff(buff.m6_defIgn_),
          title: (
            <ColorText color={getVariant(buff.m6_defIgn_.tag)}>
              {ch('m6_defIgn_')}
            </ColorText>
          ),
        },
      ],
    },
  ],
})

export default sheet
