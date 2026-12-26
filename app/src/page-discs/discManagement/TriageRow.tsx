import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Collapse,
  Group,
  Menu,
  Progress,
  Text,
  UnstyledButton,
} from '@mantine/core'
import {
  IconCheck,
  IconChevronDown,
  IconLock,
  IconPin,
  IconTrash,
} from '@tabler/icons-react'
import { ImgIcon } from '@zenless-optimizer/common/ui'
import {
  getUnitStr,
  statKeyToFixed,
  toPercent,
} from '@zenless-optimizer/common/util'
import { discDefIcon } from '@zenless-optimizer/zzz/assets'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import {
  getDiscMainStatVal,
  rarityColor,
  statKeyTextMap,
  themeColorVar,
} from '@zenless-optimizer/zzz/consts'
import type { TriageOverride } from '@zenless-optimizer/zzz/db'
import { CharIconCircle, DiscSetName } from '@zenless-optimizer/zzz/ui'
import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '../pageDiscs.module.css'
import { formatScorePct } from '../scoring/scoreFormatting'
import type { TriageDecision } from './triage/engine'

const bucketColor: Record<TriageDecision['bucket'], string> = {
  lock: 'teal',
  unlock: 'blue',
  discard: 'red',
  keep: 'gray',
  protected: 'orange',
}

const overrideColor: Record<TriageOverride, string> = {
  keep: 'gray',
  lock: 'teal',
  discard: 'red',
}

type OverrideOption = TriageOverride | 'auto'

const overrideOptions: readonly OverrideOption[] = [
  'auto',
  'keep',
  'lock',
  'discard',
]

const MAX_DETAIL_SCORES = 12
const MAX_VISIBLE_CHARACTERS = 4

export const TriageRow = memo(function TriageRow({
  decision,
  onOverride,
  selected,
  onToggleSelected,
  onFilterCharacter,
}: {
  decision: TriageDecision
  onOverride: (value: TriageOverride | null) => void
  selected?: boolean | undefined
  onToggleSelected?: (() => void) | undefined
  onFilterCharacter?: ((characterKey: CharacterKey) => void) | undefined
}) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { t: tc } = useTranslation('charNames_gen')
  const [expanded, setExpanded] = useState(false)
  const { disc } = decision
  const rarityColorVar = themeColorVar(rarityColor[disc.rarity])
  const mainStatLabel = statKeyTextMap[disc.mainStatKey] ?? disc.mainStatKey
  const scoreByCharacter = useMemo(
    () => new Map(decision.scores.map((score) => [score.characterKey, score])),
    [decision.scores]
  )
  const detailScores = useMemo(
    () =>
      decision.scores
        .filter((score) => score.maxPotential > 0 || score.currentScore > 0)
        .slice(0, MAX_DETAIL_SCORES),
    [decision.scores]
  )
  const activeScoreCount = useMemo(
    () =>
      decision.scores.filter(
        (score) => score.maxPotential > 0 || score.currentScore > 0
      ).length,
    [decision.scores]
  )
  const visibleCharacterKeys = decision.characterKeys.slice(
    0,
    MAX_VISIBLE_CHARACTERS
  )
  const hiddenCharacterCount =
    decision.characterKeys.length - visibleCharacterKeys.length
  const hiddenCharacterNames = decision.characterKeys
    .slice(MAX_VISIBLE_CHARACTERS)
    .map((key) => tc(key))
    .join(', ')
  // When no character is good for this disc, keep the fallback best visible on
  // actionable/neutral rows as a muted icon. Discard and protected rows hide
  // it so the "least bad" match never looks like a recommendation.
  const fallbackCharacterKey =
    decision.characterKeys.length === 0 &&
    decision.bestCharacterKey &&
    decision.bucket !== 'discard' &&
    decision.bucket !== 'protected'
      ? decision.bestCharacterKey
      : null
  const scoreTitle = (characterKey: CharacterKey) => {
    const score = scoreByCharacter.get(characterKey)
    if (!score) return tc(characterKey)
    return `${tc(characterKey)} · ${formatScorePct(score.currentScore)} → ${formatScorePct(score.maxPotential)} (${t('Row.Expected', { value: formatScorePct(score.expectedPotential) })})`
  }

  const overrideLabel = (option: OverrideOption) => {
    if (option === 'keep') return t('Override.keep')
    if (option === 'lock') return t('Override.lock')
    if (option === 'discard') return t('Override.discard')
    return t('Override.Auto')
  }

  const overrideIcon = (option: OverrideOption) => {
    if (option === 'keep') return <IconCheck size={12} />
    if (option === 'lock') return <IconLock size={12} />
    if (option === 'discard') return <IconTrash size={12} />
    return <IconPin size={12} />
  }

  const activeOverride: OverrideOption = decision.override ?? 'auto'

  return (
    <Box
      style={{
        borderRadius: 'var(--radius-md)',
        background: 'var(--layer-1)',
        border: `1px solid ${
          decision.override
            ? 'var(--mantine-color-blue-4)'
            : 'var(--border-subtle)'
        }`,
        boxShadow: decision.override
          ? 'inset 3px 0 0 var(--mantine-color-blue-5)'
          : undefined,
      }}
    >
      <Box className={classes.triageGrid} style={{ padding: '6px 10px' }}>
        <Box className={classes.cellCheck}>
          {onToggleSelected && (
            <Checkbox
              size="xs"
              aria-label={t('Filters.IncludeRow')}
              checked={selected ?? true}
              onChange={() => onToggleSelected()}
            />
          )}
        </Box>

        <Box className={classes.cellIcon}>
          <Box
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: `2px solid ${rarityColorVar}`,
              overflow: 'hidden',
              background: 'var(--layer-2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <ImgIcon src={discDefIcon(disc.setKey)} size={1.8} />
          </Box>
        </Box>

        <Box className={classes.cellInfo}>
          <Group gap={6} wrap="nowrap">
            <Text size="xs" fw={600} truncate>
              <DiscSetName setKey={disc.setKey} />
            </Text>
            <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
              S{disc.slotKey} · +{disc.level}
            </Text>
          </Group>
          <Text size="xs" c="dimmed" truncate>
            {mainStatLabel}{' '}
            {toPercent(
              getDiscMainStatVal(disc.rarity, disc.mainStatKey, disc.level),
              disc.mainStatKey
            ).toFixed(statKeyToFixed(disc.mainStatKey))}
            {getUnitStr(disc.mainStatKey)}
          </Text>
        </Box>

        <Box className={classes.cellCharacters}>
          {visibleCharacterKeys.map((characterKey) => {
            const icon = <CharIconCircle characterKey={characterKey} />
            return onFilterCharacter ? (
              <UnstyledButton
                key={characterKey}
                type="button"
                title={`${scoreTitle(characterKey)} · ${t('Row.FilterHint')}`}
                aria-label={t('Row.FilterByCharacter', {
                  name: tc(characterKey),
                })}
                onClick={() => onFilterCharacter(characterKey)}
                style={{ borderRadius: '50%', lineHeight: 0 }}
              >
                {icon}
              </UnstyledButton>
            ) : (
              <Box
                key={characterKey}
                title={scoreTitle(characterKey)}
                style={{ lineHeight: 0 }}
              >
                {icon}
              </Box>
            )
          })}
          {hiddenCharacterCount > 0 && (
            <Badge
              size="xs"
              variant="light"
              color="gray"
              title={t('Row.MoreGoodCharacters', {
                names: hiddenCharacterNames,
              })}
            >
              +{hiddenCharacterCount}
            </Badge>
          )}
          {fallbackCharacterKey && (
            <Box
              title={`${scoreTitle(fallbackCharacterKey)} · ${t('Row.BelowThreshold')}`}
              style={{ opacity: 0.45, lineHeight: 0 }}
            >
              <CharIconCircle characterKey={fallbackCharacterKey} />
            </Box>
          )}
          {visibleCharacterKeys.length === 0 && !fallbackCharacterKey && (
            <Text size="xs" c="dimmed">
              —
            </Text>
          )}
        </Box>

        <Box className={classes.cellScore} title={t('Row.ScoreTitle')}>
          <Group gap={4} justify="space-between" wrap="nowrap">
            <Text size="xs" c="dimmed">
              {t('Row.CurrentLabel')}
            </Text>
            <Text size="xs" fw={600}>
              {formatScorePct(decision.bestCurrentScore)}
            </Text>
          </Group>
          <Group gap={4} justify="space-between" wrap="nowrap">
            <Text size="xs" c="dimmed">
              {t('Row.PotentialLabel')}
            </Text>
            <Text size="xs" fw={600} c={bucketColor[decision.bucket]}>
              {formatScorePct(decision.bestPotential)}
            </Text>
          </Group>
          <Progress
            value={Math.round(decision.bestPotential * 100)}
            size={4}
            color={bucketColor[decision.bucket]}
            mt={3}
          />
        </Box>

        <Box className={classes.cellVerdict}>
          <Badge
            color={bucketColor[decision.bucket]}
            variant="light"
            size="xs"
            title={t(`Reason.${decision.reason}`)}
            style={{
              whiteSpace: 'normal',
              height: 'auto',
              paddingBlock: 2,
              lineHeight: 1.25,
              maxWidth: '100%',
            }}
          >
            {t(`Reason.${decision.reason}`)}
          </Badge>
        </Box>

        <Box className={classes.cellOverride}>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <Button
                size="xs"
                variant={decision.override ? 'light' : 'default'}
                color={
                  decision.override ? overrideColor[decision.override] : 'gray'
                }
                leftSection={overrideIcon(activeOverride)}
                rightSection={<IconChevronDown size={12} />}
                aria-label={t('Override.Label')}
                title={t('Override.Label')}
                fullWidth
                px={6}
              >
                {overrideLabel(activeOverride)}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>{t('Override.Label')}</Menu.Label>
              {overrideOptions.map((option) => (
                <Menu.Item
                  key={option}
                  leftSection={overrideIcon(option)}
                  rightSection={
                    activeOverride === option ? (
                      <IconCheck size={12} />
                    ) : undefined
                  }
                  onClick={() => onOverride(option === 'auto' ? null : option)}
                >
                  {overrideLabel(option)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </Box>

        <ActionIcon
          className={classes.cellExpand}
          size="sm"
          variant="subtle"
          color="gray"
          aria-label={expanded ? t('Row.HideDetails') : t('Row.ShowDetails')}
          title={expanded ? t('Row.HideDetails') : t('Row.ShowDetails')}
          onClick={() => setExpanded((value) => !value)}
        >
          <IconChevronDown
            size={14}
            style={{
              transform: expanded ? 'rotate(180deg)' : undefined,
              transition: 'transform 120ms ease',
            }}
          />
        </ActionIcon>
      </Box>

      <Collapse expanded={expanded} keepMounted={false}>
        <Box
          style={{
            padding: '6px 10px 8px 10px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <Group gap={8} align="flex-start" wrap="wrap">
            <Box style={{ minWidth: 180, flex: '1 1 220px' }}>
              <Text size="xs" fw={600}>
                {t('Row.Substats')}
              </Text>
              <Text size="xs" c="dimmed">
                {disc.substats.length === 0
                  ? t('Row.NoSubstats')
                  : disc.substats
                      .map(
                        (sub) =>
                          `${statKeyTextMap[sub.key] ?? sub.key} ×${sub.upgrades}`
                      )
                      .join(' · ')}
              </Text>
            </Box>
            <Box style={{ minWidth: 200, flex: '2 1 320px' }}>
              <Text size="xs" fw={600}>
                {t('Row.CharacterScores')}
              </Text>
              {detailScores.length === 0 ? (
                <Text size="xs" c="dimmed">
                  {t('Row.NoScores')}
                </Text>
              ) : (
                <Group gap={8} mt={2}>
                  {detailScores.map((score) => (
                    <Box
                      key={score.characterKey}
                      title={scoreTitle(score.characterKey)}
                    >
                      <Text size="xs" c="dimmed">
                        {tc(score.characterKey)}{' '}
                        {formatScorePct(score.currentScore)} →{' '}
                        {formatScorePct(score.maxPotential)}
                      </Text>
                    </Box>
                  ))}
                  {activeScoreCount > detailScores.length && (
                    <Text size="xs" c="dimmed">
                      {t('Row.MoreCharacters', {
                        n: activeScoreCount - detailScores.length,
                      })}
                    </Text>
                  )}
                </Group>
              )}
            </Box>
          </Group>
          <Text size="xs" c="dimmed" mt={4}>
            {t('Row.State', {
              level: disc.level,
              locked: disc.lock ? t('Row.StateLocked') : t('Row.StateUnlocked'),
              equipped: disc.location
                ? t('Row.EquippedBy', { name: tc(disc.location) })
                : t('Row.StateUnequipped'),
              trashed: disc.trash
                ? t('Row.StateTrashed')
                : t('Row.StateNotTrashed'),
            })}
          </Text>
        </Box>
      </Collapse>
    </Box>
  )
})
