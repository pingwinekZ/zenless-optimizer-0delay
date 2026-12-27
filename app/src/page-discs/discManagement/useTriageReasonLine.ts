import { statKeyTextMap } from '@zenless-optimizer/zzz/consts'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { formatScorePct } from '../scoring/scoreFormatting'
import type { TriageDecision } from './triage/engine'

/** Shared card/detail reason line: reason + the key evidence for it. */
export function useTriageReasonLine(decision: TriageDecision) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { t: tc } = useTranslation('charNames_gen')
  const { disc } = decision

  const patternLabel = useMemo(() => {
    if (!decision.flexPatternKey) return null
    const parts = decision.flexPatternKey.split(':')
    const mainStat = parts[2] ?? ''
    const subs = (parts[3] ?? '').split(',').filter(Boolean)
    return [mainStat, ...subs]
      .map((key) => statKeyTextMap[key] ?? key)
      .join(' + ')
  }, [decision.flexPatternKey])

  const whyDetail = useMemo(() => {
    const group = decision.demandGroup
    switch (decision.reason) {
      case 'maxPotential':
        return t('Row.DetailPotential', {
          value: formatScorePct(decision.bestPotential),
        })
      case 'currentScore':
        return t('Row.DetailCurrent', {
          value: formatScorePct(decision.bestCurrentScore),
        })
      case 'rarePattern':
        return patternLabel
      case 'levelProtected':
        return t('Row.DetailLevel', { level: disc.level })
      case 'oversupply':
      case 'setSlotFloor':
      case 'concentrationKeep':
        return group
          ? t('Row.DetailRank', { rank: group.rank, total: group.total })
          : null
      case 'equipped':
        return disc.location
          ? t('Row.EquippedBy', { name: tc(disc.location) })
          : null
      default:
        return null
    }
  }, [decision, t, patternLabel, disc.level, disc.location, tc])

  const reasonLine = `${t(`Reason.${decision.reason}`)}${
    whyDetail ? ` · ${whyDetail}` : ''
  }`

  return { reasonLine, patternLabel, whyDetail }
}
