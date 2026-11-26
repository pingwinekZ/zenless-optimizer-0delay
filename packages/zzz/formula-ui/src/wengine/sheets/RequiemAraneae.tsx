import type { UISheetElement } from '@zenless-optimizer/game-opt/sheet-ui'
import { wengineAsset } from '@zenless-optimizer/zzz/assets'
import type { WengineKey } from '@zenless-optimizer/zzz/consts'
import { RequiemAraneae } from '@zenless-optimizer/zzz/formula'
import { tagToTagField, trans } from '../../util'
import { PhaseWrapper } from '../components'

const key: WengineKey = 'RequiemAraneae'
const [chg, ch] = trans('wengine', key)
const icon = wengineAsset(key)
const cond = RequiemAraneae.conditionals
const buff = RequiemAraneae.buffs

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
      type: 'conditional',
      conditional: {
        label: ch('exStacksCond'),
        metadata: cond.ex_stacks,
        fields: [
          tagToTagField(buff.cond_anomProf.tag),
          tagToTagField(buff.cond_dmg_.tag),
          tagToTagField(buff.cond_disorder_dmg_.tag),
        ],
      },
    },
  ],
}

export default sheet
