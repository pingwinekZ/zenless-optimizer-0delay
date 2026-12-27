import {
  ActionIcon,
  Badge,
  Box,
  Checkbox,
  Group,
  Menu,
  Text,
  UnstyledButton,
} from '@mantine/core'
import { IconCheck, IconLock, IconPin, IconTrash } from '@tabler/icons-react'
import { ImgIcon } from '@zenless-optimizer/common/ui'
import { discDefIcon } from '@zenless-optimizer/zzz/assets'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import {
  rarityColor,
  statKeyTextMap,
  themeColorVar,
} from '@zenless-optimizer/zzz/consts'
import type { TriageOverride } from '@zenless-optimizer/zzz/db'
import { CharIconCircle, DiscSetName } from '@zenless-optimizer/zzz/ui'
import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '../pageDiscs.module.css'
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

type OverrideOption = TriageOverride | 'auto'

const overrideOptions: readonly OverrideOption[] = [
  'auto',
  'keep',
  'lock',
  'discard',
]

const MAX_VISIBLE_CHARACTERS = 3

/**
 * One row in the triage queue. The row selects the disc for the detail pane;
 * the checkbox and override menu work directly from the list.
 */
export const TriageRow = memo(function TriageRow({
  decision,
  selected,
  included,
  onSelect,
  onToggleIncluded,
  onOverride,
  onFilterCharacter,
}: {
  decision: TriageDecision
  selected: boolean
  included?: boolean | undefined
  onSelect: () => void
  onToggleIncluded?: (() => void) | undefined
  onOverride: (value: TriageOverride | null) => void
  onFilterCharacter?: ((characterKey: CharacterKey) => void) | undefined
}) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { t: tc } = useTranslation('charNames_gen')
  const { reasonLine } = useTriageReasonLine(decision)
  const { disc } = decision
  const rarityColorVar = themeColorVar(rarityColor[disc.rarity])
  const bucketHex = catHex(bucketCatColor[decision.bucket])
  const overrideHex = decision.override
    ? catHex(overrideCatColor[decision.override])
    : undefined
  const mainStatLabel = statKeyTextMap[disc.mainStatKey] ?? disc.mainStatKey

  const scoreByCharacter = useMemo(
    () => new Map(decision.scores.map((score) => [score.characterKey, score])),
    [decision.scores]
  )
  const scoreTitle = (characterKey: CharacterKey) => {
    const score = scoreByCharacter.get(characterKey)
    if (!score) return tc(characterKey)
    return `${tc(characterKey)} · ${formatScorePct(score.currentScore)} → ${formatScorePct(score.maxPotential)} (${t('Row.Expected', { value: formatScorePct(score.expectedPotential) })})`
  }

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
  // Keep the best fallback match visible on neutral rows only. Discard and
  // protected rows hide it so the "least bad" match never looks like advice.
  const fallbackCharacterKey =
    decision.characterKeys.length === 0 &&
    decision.bestCharacterKey &&
    decision.bucket !== 'discard' &&
    decision.bucket !== 'protected'
      ? decision.bestCharacterKey
      : null

  const overrideLabel = (option: OverrideOption) => {
    if (option === 'keep') return t('Override.keep')
    if (option === 'lock') return t('Override.lock')
    if (option === 'discard') return t('Override.discard')
    return t('Override.Auto')
  }

  const overrideIcon = (option: OverrideOption) => {
    if (option === 'keep') return <IconCheck size={13} />
    if (option === 'lock') return <IconLock size={13} />
    if (option === 'discard') return <IconTrash size={13} />
    return <IconPin size={13} />
  }

  const activeOverride: OverrideOption = decision.override ?? 'auto'

  return (
    <Box
      role="option"
      aria-selected={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      className={`${classes.triageRow} ${
        selected ? classes.triageRowSelected : ''
      }`}
      style={{
        borderLeftColor: selected
          ? bucketHex
          : overrideHex
            ? overrideHex
            : 'transparent',
      }}
    >
      {onToggleIncluded ? (
        <Checkbox
          size="xs"
          mt={2}
          aria-label={t('Filters.IncludeRow')}
          checked={included ?? true}
          onClick={(event) => event.stopPropagation()}
          onChange={() => onToggleIncluded()}
          style={{ flexShrink: 0 }}
        />
      ) : (
        <Box style={{ width: 16, flexShrink: 0 }} />
      )}

      <Box
        style={{
          width: 32,
          height: 32,
          marginTop: 2,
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

      <Box style={{ flex: 1, minWidth: 0 }}>
        <Group gap={5} wrap="nowrap" align="center">
          <Text size="sm" fw={600} truncate style={{ color: rarityColorVar }}>
            <DiscSetName setKey={disc.setKey} />
          </Text>
          <Badge
            size="xs"
            variant="light"
            style={{
              ...catBadgeStyle(qualityTierCatColor[decision.qualityTier]),
              flexShrink: 0,
              letterSpacing: 0.2,
            }}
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
          {decision.override && (
            <IconPin
              size={11}
              style={{ flexShrink: 0, color: overrideHex ?? catHex('blue') }}
            />
          )}
        </Group>
        <Text size="xs" c="dimmed" truncate>
          {t('Row.CardLine', {
            slot: disc.slotKey,
            main: mainStatLabel,
            level: disc.level,
          })}
        </Text>
        <Group gap={5} wrap="nowrap" mt={2} align="center">
          <Box
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: bucketHex,
              flexShrink: 0,
            }}
          />
          <Text
            size="xs"
            c="dimmed"
            truncate
            title={reasonLine}
            style={{ flex: 1, minWidth: 0 }}
          >
            {reasonLine}
          </Text>
          <Group gap={2} wrap="nowrap" align="center" style={{ flexShrink: 0 }}>
            {visibleCharacterKeys.map((characterKey) => {
              const icon = (
                <Box
                  component="span"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: 11,
                    lineHeight: 0,
                  }}
                >
                  <CharIconCircle characterKey={characterKey} />
                </Box>
              )
              return onFilterCharacter ? (
                <UnstyledButton
                  key={characterKey}
                  type="button"
                  title={`${scoreTitle(characterKey)} · ${t('Row.FilterHint')}`}
                  aria-label={t('Row.FilterByCharacter', {
                    name: tc(characterKey),
                  })}
                  onClick={(event) => {
                    event.stopPropagation()
                    onFilterCharacter(characterKey)
                  }}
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
                style={catBadgeStyle('overlay2')}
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
                style={{ opacity: 0.45, lineHeight: 0, fontSize: 11 }}
              >
                <CharIconCircle characterKey={fallbackCharacterKey} />
              </Box>
            )}
          </Group>
        </Group>
      </Box>

      <Box style={{ textAlign: 'right', flexShrink: 0 }}>
        <Text
          size="sm"
          fw={700}
          style={{
            color: bucketHex,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.2,
          }}
        >
          {formatScorePct(decision.bestPotential)}
        </Text>
        <Text
          size="xs"
          c="dimmed"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {formatScorePct(decision.bestCurrentScore)}
        </Text>
      </Box>

      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon
            size="sm"
            variant={decision.override ? 'light' : 'subtle'}
            aria-label={t('Override.Label')}
            title={`${t('Override.Label')}: ${overrideLabel(activeOverride)}`}
            onClick={(event) => event.stopPropagation()}
            style={{
              flexShrink: 0,
              color: overrideHex,
              background: overrideHex ? `${overrideHex}24` : undefined,
            }}
          >
            {overrideIcon(activeOverride)}
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t('Override.Label')}</Menu.Label>
          {overrideOptions.map((option) => (
            <Menu.Item
              key={option}
              leftSection={overrideIcon(option)}
              rightSection={
                activeOverride === option ? <IconCheck size={12} /> : undefined
              }
              onClick={() => onOverride(option === 'auto' ? null : option)}
            >
              {overrideLabel(option)}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </Box>
  )
})
