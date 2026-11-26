import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { Robin } from '@zenless-optimizer/zzz/formula'
import { GameDesc, GameDescSlice } from '@zenless-optimizer/zzz/i18n'
import { trans } from '../../util'
import {
  AbilityBodyText,
  CoreGameDesc,
  createBaseSheet,
  fieldForBuff,
  PrefixedLine,
  SkillGameDesc,
  useEffectiveMindscape,
} from '../sheetUtil'

const key: CharacterKey = 'Robin'
const [, ch] = trans('char', key)
const cond = Robin.conditionals
const buff = Robin.buffs
const ns = 'char_Robin_gen'

// Seismic Chorus's Max HP scaling doubles at M6; the mindscape clause is
// appended to the skill's Max HP Scaling description and dims below M6.
function M6HpScaling() {
  const mindscape = useEffectiveMindscape(key)
  return (
    <PrefixedLine prefix="M6" dimmed={mindscape < 6}>
      <GameDescSlice
        ns={ns}
        key18="mindscapes.6.desc"
        from="The additional heavy attack DMG bonus"
        to="200% of its original value"
        toExact
      />
    </PrefixedLine>
  )
}

const sheet = createBaseSheet(key, {
  core: [
    {
      type: 'conditional',
      conditional: {
        label: ch('rousingAriaCond'),
        description: <CoreGameDesc characterKey={key} paragraph={1} />,
        metadata: cond.rousing_aria,
        fields: [fieldForBuff(buff.core_rousingAria_dmg_)],
      },
    },
    {
      // Accent Beat has no buff of its own: consuming it raises the Guardian
      // Aria DEF bonus (and its cap) by 25%, so the value lives on the Guardian
      // Aria row. The DEF ignore belongs to M1 and shares this trigger.
      // It is a squad-wide toggle (it changes the team's DEF), so it must show
      // in the teammate view even though it has no field of its own.
      type: 'conditional',
      conditional: {
        label: ch('accentBeatCond'),
        description: <CoreGameDesc characterKey={key} paragraph={6} />,
        metadata: cond.accent_beat,
        linked: ['m1_accentBeatDefIgn'],
        showInTeammateView: true,
      },
    },
  ],
  ability: [
    {
      type: 'fields',
      header: { icon: null, text: ch('ability_header') },
      description: (
        <>
          <GameDesc ns={ns} key18="ability.desc.0" />
          {/* Only the Stun ATK effect: the Decibels/Investigation Zone line
              (desc.1) is unmodeled here and just clutters the description. */}
          <AbilityBodyText characterKey={key}>
            <GameDesc ns={ns} key18="ability.desc.2" />
          </AbilityBodyText>
        </>
      ),
      fields: [fieldForBuff(buff.ability_stunAtk)],
    },
  ],
  perSkillAbility: {
    special: {
      EXSpecialAttackSeismicChorus: [
        {
          // Guardian Aria is granted by this skill's Backstage Concerto state,
          // so its row is listed with the Special category.
          type: 'conditional',
          conditional: {
            label: ch('guardianAriaCond'),
            description: (
              <SkillGameDesc
                characterKey={key}
                ns={ns}
                key18="special.SpecialAttackAllVoicesSingWithMe.desc"
                paragraph={5}
              />
            ),
            metadata: cond.guardian_aria,
            fields: [fieldForBuff(buff.core_guardianAria_def)],
            // M6 Sharp DMG only applies "with Guardian Aria"
            linked: ['m6_sharp_dmg'],
          },
        },
        {
          type: 'fields',
          header: { icon: null, text: ch('exHpScaling_header') },
          description: (
            <>
              <SkillGameDesc
                characterKey={key}
                ns={ns}
                key18="special.EXSpecialAttackSeismicChorus.desc"
                paragraph={2}
              />
              <M6HpScaling />
            </>
          ),
          fields: [fieldForBuff(buff.special_exSpecialHp_flat_dmg)],
        },
      ],
    },
  },
  m1: [
    {
      type: 'conditional',
      conditional: {
        label: ch('m1AccentBeatCond'),
        description: (
          <GameDescSlice
            ns={ns}
            key18="mindscapes.1.desc"
            from="Whenever <ct color=#FFFFFF>Accent Beat</ct> is consumed"
            to="target's DEF"
          />
        ),
        metadata: cond.m1_accentBeatDefIgn,
        fields: [fieldForBuff(buff.m1_accentBeatDefIgn_)],
        linked: ['accent_beat'],
      },
    },
  ],
  m2: [
    {
      type: 'conditional',
      conditional: {
        label: ch('aftershockCond'),
        description: <GameDesc ns={ns} key18="mindscapes.2.desc" />,
        metadata: cond.aftershock_used,
        fields: [fieldForBuff(buff.m2_aftershockResIgn_)],
      },
    },
  ],
  m4: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m4_header') },
      description: (
        <GameDescSlice
          ns={ns}
          key18="mindscapes.4.desc"
          from="Robin's DMG increases by"
          to="10%"
          toExact
        />
      ),
      fields: [fieldForBuff(buff.m4_dmg_)],
    },
  ],
  m6: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m6_crit_header') },
      description: (
        <GameDescSlice
          ns={ns}
          key18="mindscapes.6.desc"
          from="<ct color=#FFFFFF>EX Special Attack: Seismic Chorus</ct>"
          to="guaranteed to CRIT"
          toExact
        />
      ),
      fields: [
        {
          title: ch('m6_crit_field'),
          fieldRef: buff.m6_exSpecialCrit_.tag,
          team: false,
        },
      ],
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('m6_header'),
        description: (
          <GameDescSlice
            ns={ns}
            key18="mindscapes.6.desc"
            from="Sharp DMG dealt by all squad members"
            to="15%"
            toExact
          />
        ),
        metadata: cond.m6_sharp_dmg,
        fields: [fieldForBuff(buff.m6_sharp_dmg_)],
        // Applies only while Guardian Aria is active
        linked: ['guardian_aria'],
      },
    },
  ],
})

export default sheet
