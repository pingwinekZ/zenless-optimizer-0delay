import type { UISheet } from '@zenless-optimizer/game-opt/sheet-ui'
import { discDefIcon } from '@zenless-optimizer/zzz/assets'
import type { DiscSetKey } from '@zenless-optimizer/zzz/consts'
import { BloodwingNocturne } from '@zenless-optimizer/zzz/formula'
import { tagToTagField, trans } from '../../util'
import { Set2Display, Set4Display } from '../components'

const key: DiscSetKey = 'BloodwingNocturne'
const [chg, ch] = trans('disc', key)
const icon = discDefIcon(key)
const cond = BloodwingNocturne.conditionals
const buff = BloodwingNocturne.buffs

const sheet: UISheet<'2' | '4'> = {
  2: {
    title: <Set2Display />,
    img: icon,
    documents: [
      {
        type: 'text',
        text: chg('desc2'),
      },
    ],
  },
  4: {
    title: <Set4Display />,
    img: icon,
    documents: [
      {
        type: 'text',
        text: chg('desc4'),
      },
      {
        type: 'fields',
        fields: [
          tagToTagField(buff.set4_crit_dmg_.tag),
          tagToTagField(buff.set4_dazeInc_.tag),
        ],
      },
      {
        type: 'conditional',
        conditional: {
          label: ch('set4_cond'),
          description: ch('set4_cond_desc'),
          metadata: cond.ex_chain_used,
          fields: [tagToTagField(buff.set4_sharp_dmg_.tag)],
        },
      },
    ],
  },
}
export default sheet
