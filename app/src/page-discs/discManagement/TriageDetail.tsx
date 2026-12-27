import {
  Badge,
  Box,
  Group,
  Progress,
  SegmentedControl,
  Stack,
  Text,
  UnstyledButton,
} from '@mantine/core'
import { IconInfoCircle, IconPin } from '@tabler/icons-react'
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
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '../pageDiscs.module.css'
import type { QualityTier } from '../scoring/discQuality'
import { qualityTiers } from '../scoring/discQuality'
import { formatScorePct } from '../scoring/scoreFormatting'
import {
  bucketCatColor,
  catBadgeStyle,
  catHex,
  overrideCatColor,
  qualityTierCatColor,
} from './catppuccin'
import type { TriageDecision } from './triage/engine'
import { useTriageReasonLine } from './useTriageReasonLine'

const MAX_SCORES_PER_TIER = 6

const overrideOptions = [
  { value: 'auto', labelKey: 'Auto' },
  { value: 'keep', labelKey: 'keep' },
  { value: 'lock', labelKey: 'lock' },
  { value: 'discard', labelKey: 'discard' },
] as const

function isSelectableBucket(bucket: TriageDecision['bucket']) {
  return bucket === 'lock' || bucket === 'unlock' || bucket === 'discard'
}

export function TriageDetail({
  decision,
  included,
  onToggleIncluded,
  onOverride,
  onFilterCharacter,
}: {
  decision: TriageDecision
  included: boolean
  onToggleIncluded: (() => void) | undefined
  onOverride: (value: TriageOverride | null) => void
  onFilterCharacter?: ((characterKey: CharacterKey) => void) | undefined
}) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { t: tc } = useTranslation('charNames_gen')
  const { reasonLine } = useTriageReasonLine(decision)
  const { disc } = decision
  const selectable = isSelectableBucket(decision.bucket)
  const rarityColorVar = themeColorVar(rarityColor[disc.rarity])
  const bucketHex = catHex(bucketCatColor[decision.bucket])
  const mainStatLabel = statKeyTextMap[disc.mainStatKey] ?? disc.mainStatKey
  const mainStatText = `${mainStatLabel} ${toPercent(
    getDiscMainStatVal(disc.rarity, disc.mainStatKey, disc.level),
    disc.mainStatKey
  ).toFixed(statKeyToFixed(disc.mainStatKey))}${getUnitStr(disc.mainStatKey)}`

  const scoreByCharacter = useMemo(
    () => new Map(decision.scores.map((score) => [score.characterKey, score])),
    [decision.scores]
  )
  const scoresByTier = useMemo(() => {
    const groups: Record<QualityTier, TriageDecision['scores']> = {
      prime: [],
      solid: [],
      filler: [],
      fodder: [],
    }
    for (const score of decision.scores) {
      if (score.maxPotential <= 0 && score.currentScore <= 0) continue
      groups[score.tier].push(score)
    }
    for (const tier of qualityTiers) {
      groups[tier].sort((a, b) => b.maxPotential - a.maxPotential)
    }
    return groups
  }, [decision.scores])

  const scoreTitle = (characterKey: CharacterKey) => {
    const score = scoreByCharacter.get(characterKey)
    if (!score) return tc(characterKey)
    return `${tc(characterKey)} · ${formatScorePct(score.currentScore)} → ${formatScorePct(score.maxPotential)} (${t('Row.Expected', { value: formatScorePct(score.expectedPotential) })})`
  }

  const substats = disc.substats.filter((sub) => sub.key && sub.upgrades > 0)

  return (
    <Stack gap={12} className={classes.triageDetail}>
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap={8}>
        <Group
          gap={10}
          align="flex-start"
          wrap="nowrap"
          style={{ minWidth: 0 }}
        >
          <Box
            style={{
              width: 46,
              height: 46,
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
            <ImgIcon src={discDefIcon(disc.setKey)} size={2.5} />
          </Box>
          <Box style={{ minWidth: 0 }}>
            <Group gap={6} wrap="wrap" align="center">
              <Text
                size="md"
                fw={700}
                style={{ color: rarityColorVar, lineHeight: 1.25 }}
              >
                <DiscSetName setKey={disc.setKey} />
              </Text>
              <Badge
                size="xs"
                variant="light"
                style={catBadgeStyle(qualityTierCatColor[decision.qualityTier])}
                title={
                  decision.qualityRarity === null
                    ? t('Row.QualityTitle')
                    : `${t('Row.QualityTitle')} · ${t('Row.QualityRarity', {
                        value: formatScorePct(decision.qualityRarity),
                      })}`
                }
              >
                {t(`Tier.${decision.qualityTier}`)}
              </Badge>
              <Badge
                size="xs"
                variant="light"
                style={catBadgeStyle(bucketCatColor[decision.bucket])}
              >
                {t(`Buckets.${decision.bucket}`)}
              </Badge>
            </Group>
            <Text size="xs" c="dimmed" mt={2}>
              {t('Row.CardLine', {
                slot: disc.slotKey,
                main: mainStatText,
                level: disc.level,
              })}
            </Text>
            <Group gap={4} mt={5} wrap="wrap">
              <Badge
                size="xs"
                variant="light"
                style={catBadgeStyle(disc.lock ? 'green' : 'overlay2')}
              >
                {disc.lock ? t('Row.StateLocked') : t('Row.StateUnlocked')}
              </Badge>
              <Badge
                size="xs"
                variant="light"
                style={catBadgeStyle(disc.location ? 'blue' : 'overlay2')}
              >
                {disc.location
                  ? t('Row.EquippedBy', { name: tc(disc.location) })
                  : t('Row.StateUnequipped')}
              </Badge>
              {disc.trash && (
                <Badge size="xs" variant="light" style={catBadgeStyle('red')}>
                  {t('Row.StateTrashed')}
                </Badge>
              )}
              {decision.override && (
                <Badge
                  size="xs"
                  variant="light"
                  style={catBadgeStyle(overrideCatColor[decision.override])}
                  leftSection={<IconPin size={10} />}
                  title={t('Override.Label')}
                >
                  {t(`Override.${decision.override}`)}
                </Badge>
              )}
            </Group>
          </Box>
        </Group>
      </Group>

      <Box
        className={classes.triageReasonBox}
        style={{ borderLeftColor: bucketHex }}
      >
        <IconInfoCircle
          size={14}
          style={{ flexShrink: 0, marginTop: 1, color: bucketHex }}
        />
        <Text size="xs" fw={500} style={{ lineHeight: 1.4 }}>
          {reasonLine}
        </Text>
      </Box>

      <Box className={classes.triageDetailBlock}>
        <Group justify="space-between" align="flex-end" gap={8}>
          <Box>
            <Text size="xs" c="dimmed">
              {t('Detail.Current')}
            </Text>
            <Text
              size="xl"
              fw={700}
              lh={1.1}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {formatScorePct(decision.bestCurrentScore)}
            </Text>
          </Box>
          <Text size="sm" c="dimmed" mb={5}>
            →
          </Text>
          <Box style={{ flex: 1 }}>
            <Text size="xs" c="dimmed">
              {t('Detail.Potential')}
            </Text>
            <Text
              size="xl"
              fw={700}
              lh={1.1}
              style={{
                color: bucketHex,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatScorePct(decision.bestPotential)}
            </Text>
          </Box>
        </Group>
        <Progress
          value={Math.min(100, Math.round(decision.bestPotential * 100))}
          size={5}
          styles={{ section: { background: bucketHex } }}
          mt={6}
        />
      </Box>

      <Box>
        <Text
          size="xs"
          fw={600}
          c="dimmed"
          className={classes.triageSectionTitle}
        >
          {t('Detail.Override')}
        </Text>
        <SegmentedControl
          size="xs"
          fullWidth
          value={decision.override ?? 'auto'}
          onChange={(value) =>
            onOverride(value === 'auto' ? null : (value as TriageOverride))
          }
          data={overrideOptions.map((option) => ({
            value: option.value,
            label: t(`Override.${option.labelKey}`),
          }))}
          mt={4}
        />
        {selectable && onToggleIncluded && (
          <Box
            component="button"
            type="button"
            onClick={onToggleIncluded}
            className={`${classes.triageIncludeToggle} ${
              included ? classes.triageIncludeToggleOn : ''
            }`}
            aria-pressed={included}
          >
            <Box
              className={`${classes.triageIncludeTick} ${
                included ? classes.triageIncludeTickOn : ''
              }`}
            >
              {included && (
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 12 12"
                  aria-hidden="true"
                >
                  <path
                    d="M2 6.5 4.6 9 10 3.2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </Box>
            <Text size="xs" fw={500}>
              {t('Detail.Include')}
            </Text>
          </Box>
        )}
      </Box>

      <Box>
        <Text
          size="xs"
          fw={600}
          c="dimmed"
          className={classes.triageSectionTitle}
        >
          {t('Row.Substats')}
        </Text>
        {substats.length === 0 ? (
          <Text size="xs" c="dimmed" mt={4}>
            {t('Row.NoSubstats')}
          </Text>
        ) : (
          <Group gap={4} mt={4}>
            {substats.map((sub) => (
              <Badge
                key={sub.key}
                size="sm"
                variant="light"
                tt="none"
                style={{
                  ...catBadgeStyle('lavender'),
                  fontWeight: 500,
                }}
              >
                {statKeyTextMap[sub.key] ?? sub.key} ×{sub.upgrades}
              </Badge>
            ))}
          </Group>
        )}
      </Box>

      <Box>
        <Text
          size="xs"
          fw={600}
          c="dimmed"
          className={classes.triageSectionTitle}
        >
          {t('Row.CharacterScores')}
        </Text>
        {qualityTiers.every((tier) => scoresByTier[tier].length === 0) ? (
          <Text size="xs" c="dimmed" mt={4}>
            {t('Row.NoScores')}
          </Text>
        ) : (
          <Stack gap={8} mt={4}>
            {qualityTiers.map((tier) => {
              const entries = scoresByTier[tier]
              if (entries.length === 0) return null
              const shown = entries.slice(0, MAX_SCORES_PER_TIER)
              return (
                <Box key={tier}>
                  <Group gap={6} align="center">
                    <Badge
                      size="xs"
                      variant="light"
                      style={{
                        ...catBadgeStyle(qualityTierCatColor[tier]),
                        letterSpacing: 0.2,
                      }}
                    >
                      {t(`Tier.${tier}`)}
                    </Badge>
                    <Text size="xs" c="dimmed">
                      {entries.length}
                    </Text>
                  </Group>
                  <Stack gap={1} mt={3}>
                    {shown.map((score) => {
                      const rowContent = (
                        <>
                          <Box
                            component="span"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              fontSize: 12,
                              lineHeight: 0,
                              flexShrink: 0,
                            }}
                          >
                            <CharIconCircle characterKey={score.characterKey} />
                          </Box>
                          <Text
                            size="xs"
                            style={{ flex: 1, minWidth: 0 }}
                            truncate
                          >
                            {tc(score.characterKey)}
                          </Text>
                          <Text
                            size="xs"
                            c="dimmed"
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatScorePct(score.currentScore)} →{' '}
                            {formatScorePct(score.maxPotential)}
                          </Text>
                        </>
                      )
                      return onFilterCharacter ? (
                        <UnstyledButton
                          key={score.characterKey}
                          type="button"
                          title={`${scoreTitle(score.characterKey)} · ${t('Row.FilterHint')}`}
                          onClick={() => onFilterCharacter(score.characterKey)}
                          className={classes.triageCharRow}
                        >
                          {rowContent}
                        </UnstyledButton>
                      ) : (
                        <Box
                          key={score.characterKey}
                          title={scoreTitle(score.characterKey)}
                          className={classes.triageCharRow}
                        >
                          {rowContent}
                        </Box>
                      )
                    })}
                  </Stack>
                  {entries.length > shown.length && (
                    <Text size="xs" c="dimmed" mt={2}>
                      {t('Row.MoreCharacters', {
                        n: entries.length - shown.length,
                      })}
                    </Text>
                  )}
                </Box>
              )
            })}
          </Stack>
        )}
      </Box>

      {decision.demandGroup && (
        <Box>
          <Text
            size="xs"
            fw={600}
            c="dimmed"
            className={classes.triageSectionTitle}
          >
            {t('Row.GroupContext')}
          </Text>
          <Stack gap={2} mt={4}>
            <Text size="xs" c="dimmed">
              {t('Row.Wanted')}:{' '}
              {decision.demandGroup.wantedSubstats
                .map((key) => statKeyTextMap[key] ?? key)
                .join(' + ') || '—'}
            </Text>
            <Text size="xs" c="dimmed">
              {t('Row.Characters')}:{' '}
              {decision.demandGroup.characters
                .map((key) => tc(key))
                .join(', ') || '—'}
            </Text>
            <Text size="xs" c="dimmed">
              {t('Row.DemandLine', {
                demand: decision.demandGroup.demand,
                limit: decision.demandGroup.capacity,
                rank: decision.demandGroup.rank,
                total: decision.demandGroup.total,
              })}
            </Text>
            <Group gap={4} mt={2}>
              {qualityTiers.map((tier) => (
                <Badge
                  key={tier}
                  size="xs"
                  variant="light"
                  style={{
                    ...catBadgeStyle(qualityTierCatColor[tier]),
                    letterSpacing: 0.2,
                  }}
                >
                  {t(`Tier.${tier}`)}{' '}
                  {decision.demandGroup?.supplyByTier[tier] ?? 0}
                </Badge>
              ))}
            </Group>
          </Stack>
        </Box>
      )}

      <Text size="xs" c="dimmed">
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
    </Stack>
  )
}
