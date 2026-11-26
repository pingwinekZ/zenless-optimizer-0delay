import type { UISheetElement } from '@zenless-optimizer/game-opt/sheet-ui'
import { wengineAsset } from '@zenless-optimizer/zzz/assets'
import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { DragonfireMirage } from '@zenless-optimizer/zzz/formula'
import { tagToTagField, trans } from '../../util'
import { PhaseWrapper } from '../components'

const key: WengineKey = 'DragonfireMirage'
const [chg, ch] = trans('wengine', key)
const icon = wengineAsset(key)
const cond = DragonfireMirage.conditionals
const buff = DragonfireMirage.buffs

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
    {
      type: 'fields',
      header: { icon: null, text: ch('passive_header') },
      fields: [tagToTagField(buff.passive_crit_.tag)],
    },
    {
      type: 'conditional',
      conditional: {
        label: ch('exSpecialOrEnterCond'),
        metadata: cond.ex_special_or_enter,
        fields: [
          tagToTagField(buff.cond_fire_dmg_.tag),
          tagToTagField(buff.cond_fire_sharp_dmg_.tag),
        ],
      },
    },
  ],
}

export default sheet
