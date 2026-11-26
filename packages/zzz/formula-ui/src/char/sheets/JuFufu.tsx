import { ColorText } from '@zenless-optimizer/common/ui'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { useCharacter } from '@zenless-optimizer/zzz/db-ui'
import { JuFufu } from '@zenless-optimizer/zzz/formula'
import { GameDesc, GameDescSlice } from '@zenless-optimizer/zzz/i18n'
import { trans } from '../../util'
import {
  AbilityBodyText,
  CoreGameDesc,
  createBaseSheet,
  fieldForBuff,
  PrefixedLine,
  useEffectiveMindscape,
} from '../sheetUtil'
import { getVariant } from '../util'

const key: CharacterKey = 'JuFufu'
const [, ch] = trans('char', key)
const cond = JuFufu.conditionals
const buff = JuFufu.buffs
const formula = JuFufu.formulas

// Impact sentence only, sliced out of the level-scaled core paragraph so the
// value tracks the core level (25→50) instead of a hardcoded number.
function ImpactDescription() {
  const char = useCharacter(key)
  const coreLevel = char?.core ?? 0
  return (
    <GameDescSlice
      ns="char_JuFufu_gen"
      key18={`core.desc.${coreLevel}.4`}
      from="While Ju Fufu"
      to="Impact increases by"
    />
  )
}

// M2 augments the ATK→CD effect, so its line is appended to the parent
// description (§3.12) and its value is folded into the parent buff (§3.10).
function TigersRoarAtkDescription() {
  const mindscape = useEffectiveMindscape(key)
  return (
    <>
      <CoreGameDesc characterKey={key} paragraph={2} />
      <PrefixedLine prefix="M2" dimmed={mindscape < 2}>
        <GameDescSlice
          ns="char_JuFufu_gen"
          key18="mindscapes.2.desc"
          from="While in the"
          to="additional 22%."
        />
      </PrefixedLine>
    </>
  )
}

function AbilityDescription() {
  return (
    <>
      <GameDesc ns="char_JuFufu_gen" key18="ability.desc.0" />
      <AbilityBodyText characterKey={key}>
        <GameDesc ns="char_JuFufu_gen" key18="ability.desc.2" />
      </AbilityBodyText>
    </>
  )
}

const sheet = createBaseSheet(key, {
  // Tiger's Roar state is split into 3 conditionals (ATK→CD, DMG, Impact,
  // plus M4 CD), all linked so toggling any one flips the rest — they
  // describe the same Tiger's Roar buff state, just grouped by which stats
  // they grant. M2 CD is folded into the ATK→CD buff since both grant team
  // CRIT DMG.
  core: [
    {
      // ATK above 2,800 adds Impact (core paragraph 0, added in 3.4.12).
      type: 'fields',
      header: { icon: null, text: ch('core_atkImpact_header') },
      description: (
        <GameDescSlice
          ns="char_JuFufu_gen"
          key18="core.desc.6.0"
          from="When Ju Fufu"
          to="maximum additional increase"
        />
      ),
      fields: [fieldForBuff(buff.core_atk_impact)],
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('tigersRoarAtkToCdCond'),
        description: <TigersRoarAtkDescription />,
        metadata: cond.tigers_roar_atkToCd,
        fields: [fieldForBuff(buff.core_crit_dmg_)],
        linked: ['tigers_roar_dmg', 'tigers_roar_impact', 'tigers_roar_m4_cd'],
      },
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('tigersRoarDmgCond'),
        description: <CoreGameDesc characterKey={key} paragraph={3} />,
        metadata: cond.tigers_roar_dmg,
        fields: [
          fieldForBuff(buff.core_chain_dmg_),
          fieldForBuff(buff.core_ult_dmg_),
        ],
        linked: [
          'tigers_roar_atkToCd',
          'tigers_roar_impact',
          'tigers_roar_m4_cd',
        ],
      },
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('tigersRoarImpactCond'),
        description: <ImpactDescription />,
        metadata: cond.tigers_roar_impact,
        fields: [fieldForBuff(buff.core_impact)],
        linked: ['tigers_roar_atkToCd', 'tigers_roar_dmg', 'tigers_roar_m4_cd'],
      },
    },
  ],
  ability: [
    {
      type: 'conditional',
      conditional: {
        label: ch('abilityAuraCond'),
        description: <AbilityDescription />,
        metadata: cond.aura_of_authority,
        fields: [fieldForBuff(buff.ability_stun_)],
      },
    },
  ],
  potential: [
    {
      // The potential awakening only works while in Tiger's Roar, so it shares
      // that state with the core conditionals.
      type: 'conditional',
      conditional: {
        label: ch('potentialTigersRoarCond'),
        description: <GameDesc ns="char_JuFufu_gen" key18="potential.desc.6" />,
        metadata: cond.potential_tigers_roar,
        fields: [
          fieldForBuff(buff.potential_chain_dmg_),
          fieldForBuff(buff.potential_ult_dmg_),
          {
            title: (
              <ColorText color={getVariant(buff.potential_huWei_daze_.tag)}>
                {ch('potential_huWei_daze_')}
              </ColorText>
            ),
            fieldRef: buff.potential_huWei_daze_.tag,
          },
          {
            title: (
              <ColorText
                color={getVariant(buff.potential_mountainKingsGame_daze_.tag)}
              >
                {ch('potential_mountainKingsGame_daze_')}
              </ColorText>
            ),
            fieldRef: buff.potential_mountainKingsGame_daze_.tag,
          },
        ],
        linked: [
          'tigers_roar_atkToCd',
          'tigers_roar_dmg',
          'tigers_roar_impact',
          'tigers_roar_m4_cd',
        ],
      },
    },
  ],
  m1: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m1_header') },
      description: (
        <GameDescSlice
          ns="char_JuFufu_gen"
          key18="mindscapes.1.desc"
          from="Upon entering combat"
          to="gains 100"
        />
      ),
      fields: [fieldForBuff(buff.m1_crit_)],
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('m1StunCond'),
        description: (
          <GameDescSlice
            ns="char_JuFufu_gen"
            key18="mindscapes.1.desc"
            from="When Ju Fufu's"
            to="30s."
          />
        ),
        metadata: cond.m1_chain_stun,
        fields: [fieldForBuff(buff.m1_stun_)],
      },
    },
  ],
  m4: [
    {
      type: 'conditional',
      conditional: {
        label: ch('tigersRoarM4CdCond'),
        description: (
          <GameDesc ns="char_JuFufu_gen" key18="mindscapes.4.desc" />
        ),
        metadata: cond.tigers_roar_m4_cd,
        fields: [fieldForBuff(buff.m4_crit_dmg_)],
        linked: [
          'tigers_roar_atkToCd',
          'tigers_roar_dmg',
          'tigers_roar_impact',
        ],
      },
    },
  ],
  m6: [
    {
      type: 'fields',
      header: { icon: null, text: ch('m6_header') },
      description: (
        <GameDescSlice
          ns="char_JuFufu_gen"
          key18="mindscapes.6.desc"
          from="Ju Fufu's"
          to="by 30%."
        />
      ),
      fields: [fieldForBuff(buff.m6_chain_dmg_)],
    },
    {
      // M6: 3 popcorns, each 160% of ATK, treated as Chain Attack DMG.
      type: 'fields',
      header: { icon: null, text: ch('m6_dmg') },
      description: (
        <GameDescSlice
          ns="char_JuFufu_gen"
          key18="mindscapes.6.desc"
          from="Upon consuming"
          to="treated as"
        />
      ),
      fields: [
        {
          title: (
            <ColorText color={getVariant(formula.m6_dmg.tag)}>
              {ch('m6AdditionalDmg')}
            </ColorText>
          ),
          fieldRef: formula.m6_dmg.tag,
        },
      ],
    },
  ],
})

export default sheet
