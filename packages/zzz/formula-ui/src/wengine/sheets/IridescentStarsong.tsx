import type { UISheetElement } from '@zenless-optimizer/game-opt/sheet-ui'
import { wengineAsset } from '@zenless-optimizer/zzz/assets'
import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { IridescentStarsong } from '@zenless-optimizer/zzz/formula'
import { tagToTagField, trans } from '../../util'
import { PhaseWrapper } from '../components'

const key: WengineKey = 'IridescentStarsong'
const [chg, ch] = trans('wengine', key)
const icon = wengineAsset(key)
const cond = IridescentStarsong.conditionals
const buff = IridescentStarsong.buffs

const sheet: UISheetElement = {
  title: chg('phase'),
  img: icon,
  documents: [
    {
      type: 'text',
      text: (
        <PhaseWrapper wKey={key}>
          {(phase) => chg(`phaseDescs.${phase - 1}`)}
        </PhaseWrapper>
      ),
    },
    // Hidden on request: the passive's 15% Shield Effect readout.
    // {
    //   type: 'fields',
    //   header: { icon: null, text: ch('passive_header') },
    //   fields: [tagToTagField(buff.passive_shield_.tag)],
    // },
    {
      type: 'conditional',
      conditional: {
        label: ch('grantedShieldCond'),
        metadata: cond.granted_shield,
        fields: [tagToTagField(buff.cond_laceration_.tag)],
      },
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('aftershockCond'),
        metadata: cond.aftershock_stacks,
        fields: [tagToTagField(buff.cond_team_dmg_.tag)],
      },
    },
  ],
}

export default sheet
