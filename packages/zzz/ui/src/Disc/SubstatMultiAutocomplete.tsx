import { Badge } from '@mantine/core'
import { iconInlineProps } from '@zenless-optimizer/common/svgicons'
import { GeneralAutocompleteMulti } from '@zenless-optimizer/common/ui'
import { getUnitStr } from '@zenless-optimizer/common/util'
import type { DiscSubStatKey } from '@zenless-optimizer/zzz/consts'
import { StatIcon } from '@zenless-optimizer/zzz/svgicons'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

export function SubstatMultiAutocomplete<
  SubstatKeyParam extends DiscSubStatKey,
>({
  substatKeys,
  setSubstatKeys,
  totals,
  allSubstatKeys,
}: {
  substatKeys: SubstatKeyParam[]
  setSubstatKeys: (keys: SubstatKeyParam[]) => void
  totals: any
  allSubstatKeys: SubstatKeyParam[]
}) {
  const { t } = useTranslation('disc')
  const { t: tk } = useTranslation('statKey_gen')
  const options = useMemo(
    () =>
      allSubstatKeys.map((key) => ({
        key,
        label: `${tk(key as any)}${getUnitStr(key)}`,
      })),
    [allSubstatKeys, tk]
  )
  const toImg = useCallback(
    (key: DiscSubStatKey) => (
      <StatIcon statKey={key} iconProps={iconInlineProps} />
    ),
    []
  )
  const toExLabel = useCallback(
    (key: SubstatKeyParam) => <strong>{totals[key]}</strong>,
    [totals]
  )
  const toExItemLabel = useCallback(
    (key: SubstatKeyParam) => <Badge size="sm">{totals[key]}</Badge>,
    [totals]
  )
  return (
    <GeneralAutocompleteMulti
      options={options}
      toImg={toImg}
      toExLabel={toExLabel}
      toExItemLabel={toExItemLabel}
      valueKeys={substatKeys}
      onChange={setSubstatKeys}
      label={t('autocompleteLabels.substats')}
    />
  )
}
