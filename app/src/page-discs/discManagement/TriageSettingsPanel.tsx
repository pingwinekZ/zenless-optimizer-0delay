import {
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Drawer,
  Group,
  MultiSelect,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text,
} from '@mantine/core'
import { IconAlertTriangle, IconCheck, IconSettings } from '@tabler/icons-react'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allCharacterKeys } from '@zenless-optimizer/zzz/consts'
import type { IDiscTriage } from '@zenless-optimizer/zzz/db'
import { discTriageSchema } from '@zenless-optimizer/zzz/db'
import { CharacterName, CharIconCircle } from '@zenless-optimizer/zzz/ui'
import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '../pageDiscs.module.css'
import { bucketCatColor, catBadgeStyle } from './catppuccin'
import type { TriageBucket, TriageBucketCounts } from './triage/engine'

export type TriagePreviewCounts = TriageBucketCounts & {
  implicitUnlock: number
}

const presetFields = [
  'keepThreshold',
  'lockCurrentThreshold',
  'discardThreshold',
  'unlockThreshold',
  'discardMinLevel',
  'lockMinLevel',
  'minCharactersForLock',
  'potentialMode',
  'protectEquipped',
  'protectLocked',
  'sendUnlock',
] as const

type PresetField = (typeof presetFields)[number]
type PresetValues = Pick<IDiscTriage, PresetField>

const presetValues: Record<
  'conservative' | 'balanced' | 'cleanup',
  PresetValues
> = {
  conservative: {
    keepThreshold: 0.85,
    lockCurrentThreshold: 0.8,
    discardThreshold: 0.4,
    unlockThreshold: 0.45,
    discardMinLevel: 0,
    lockMinLevel: 0,
    minCharactersForLock: 1,
    potentialMode: 'best',
    protectEquipped: true,
    protectLocked: true,
    sendUnlock: false,
  },
  balanced: {
    keepThreshold: 0.8,
    lockCurrentThreshold: 0.7,
    discardThreshold: 0.5,
    unlockThreshold: 0.5,
    discardMinLevel: 0,
    lockMinLevel: 0,
    minCharactersForLock: 1,
    potentialMode: 'best',
    protectEquipped: true,
    protectLocked: true,
    sendUnlock: false,
  },
  cleanup: {
    keepThreshold: 0.78,
    lockCurrentThreshold: 0.7,
    discardThreshold: 0.55,
    unlockThreshold: 0.5,
    discardMinLevel: 0,
    lockMinLevel: 0,
    minCharactersForLock: 1,
    potentialMode: 'expected',
    protectEquipped: true,
    protectLocked: true,
    sendUnlock: true,
  },
}

const presetCards: readonly {
  id: 'conservative' | 'balanced' | 'cleanup'
  labelKey: 'PresetConservative' | 'PresetBalanced' | 'PresetCleanup'
  hintKey: 'PresetConservativeHint' | 'PresetBalancedHint' | 'PresetCleanupHint'
  values: PresetValues
}[] = [
  {
    id: 'conservative',
    labelKey: 'PresetConservative',
    hintKey: 'PresetConservativeHint',
    values: presetValues.conservative,
  },
  {
    id: 'balanced',
    labelKey: 'PresetBalanced',
    hintKey: 'PresetBalancedHint',
    values: presetValues.balanced,
  },
  {
    id: 'cleanup',
    labelKey: 'PresetCleanup',
    hintKey: 'PresetCleanupHint',
    values: presetValues.cleanup,
  },
]

const editableFields = [
  ...presetFields,
  'quotaEnabled',
  'quotaMargin',
  'fillerKeep',
  'setSlotKeep',
  'levelProtection',
  'concentrationKeep',
  'scoreOnlySelectedCharacters',
  'excludeUnownedCharacters',
  'selectedCharacters',
  'excludedCharacters',
] as const

const defaults = discTriageSchema.parse({})

const previewBuckets: readonly TriageBucket[] = [
  'lock',
  'unlock',
  'discard',
  'keep',
  'protected',
]

function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}

function buildChanges(
  base: IDiscTriage,
  draft: IDiscTriage
): Partial<IDiscTriage> {
  const changes: Partial<IDiscTriage> = {}
  for (const field of editableFields) {
    if (!sameValue(base[field], draft[field]))
      Object.assign(changes, { [field]: draft[field] })
  }
  return changes
}

function findPreset(settings: IDiscTriage) {
  return (
    presetCards.find((card) =>
      presetFields.every((field) =>
        sameValue(card.values[field], settings[field])
      )
    ) ?? null
  )
}

function CharacterOption({ characterKey }: { characterKey: CharacterKey }) {
  return (
    <Group gap={6} wrap="nowrap">
      <CharIconCircle characterKey={characterKey} />
      <Text size="xs">
        <CharacterName characterKey={characterKey} />
      </Text>
    </Group>
  )
}

/** Percent slider bound to a 0..1 setting. */
function ThresholdSlider({
  label,
  value,
  onChange,
  description,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  description?: string | undefined
}) {
  return (
    <Stack gap={2}>
      <Group justify="space-between">
        <Text size="xs" fw={500}>
          {label}
        </Text>
        <Text size="xs" c="dimmed">
          {Math.round(value * 100)}%
        </Text>
      </Group>
      <Slider
        value={Math.round(value * 100)}
        onChange={(next) => onChange(next / 100)}
        min={0}
        max={100}
        step={1}
        label={(next) => `${next}%`}
      />
      {description && (
        <Text size="xs" c="dimmed">
          {description}
        </Text>
      )}
    </Stack>
  )
}

function LevelInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <Group justify="space-between" align="center" gap="xs">
      <Text size="xs" fw={500}>
        {label}
      </Text>
      <NumberInput
        size="xs"
        w={80}
        min={0}
        max={15}
        value={value}
        onChange={(next) => typeof next === 'number' && onChange(next)}
      />
    </Group>
  )
}

export function TriageSettingsPanel({
  settings,
  onChange,
  baselineCounts,
  computePreviewCounts,
  ownedCount,
}: {
  settings: IDiscTriage
  onChange: (value: Partial<IDiscTriage>) => void
  baselineCounts: TriagePreviewCounts
  computePreviewCounts: (settings: IDiscTriage) => TriagePreviewCounts
  ownedCount: number
}) {
  const { t } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement.Settings',
  })
  const { t: tRoot } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement',
  })
  const [opened, setOpened] = useState(false)
  const [draft, setDraft] = useState<IDiscTriage>(settings)

  const deferredDraft = useDeferredValue(draft)
  const changes = useMemo(
    () => buildChanges(settings, draft),
    [settings, draft]
  )
  const hasChanges = Object.keys(changes).length > 0
  const activePreset = useMemo(() => findPreset(draft), [draft])
  const basePreset = useMemo(() => findPreset(settings), [settings])
  const statusLabel = activePreset
    ? t('StatusPreset', { name: t(activePreset.labelKey) })
    : basePreset
      ? t('StatusModifiedFrom', { name: t(basePreset.labelKey) })
      : t('StatusCustom')
  const thresholdWarning = draft.discardThreshold >= draft.keepThreshold
  const previewCounts = useMemo(
    () => (opened ? computePreviewCounts(deferredDraft) : baselineCounts),
    [opened, computePreviewCounts, deferredDraft, baselineCounts]
  )
  const previewPending = opened && deferredDraft !== draft

  const updateDraft = (value: Partial<IDiscTriage>) => {
    setDraft((current) => ({ ...current, ...value }))
  }

  const handleOpen = () => {
    setDraft(settings)
    setOpened(true)
  }

  const handleApply = () => {
    if (hasChanges) onChange(changes)
    setOpened(false)
  }

  const handleResetDraft = () => {
    setDraft((current) => {
      const next = { ...current }
      for (const field of editableFields)
        Object.assign(next, { [field]: defaults[field] })
      return next
    })
  }

  return (
    <>
      <Button
        size="xs"
        variant="subtle"
        leftSection={<IconSettings size={14} />}
        onClick={handleOpen}
      >
        {t('Title')}
      </Button>
      <Drawer
        opened={opened}
        onClose={() => setOpened(false)}
        position="right"
        size={430}
        title={t('Title')}
        overlayProps={{ backgroundOpacity: 0.25, blur: 2 }}
      >
        <Stack gap="sm">
          <Group justify="space-between" align="center" gap="xs">
            <Text size="xs" c="dimmed" fw={500}>
              {statusLabel}
            </Text>
            {hasChanges && (
              <Badge size="xs" variant="light" style={catBadgeStyle('peach')}>
                {t('UnsavedChanges')}
              </Badge>
            )}
          </Group>

          <Stack gap={4}>
            <Text size="xs" fw={600}>
              {t('Presets')}
            </Text>
            <SimpleGrid cols={3} spacing={6}>
              {presetCards.map((card) => {
                const active = activePreset?.id === card.id
                return (
                  <button
                    key={card.id}
                    type="button"
                    className={`${classes.presetCard} ${
                      active ? classes.presetCardActive : ''
                    }`}
                    aria-pressed={active}
                    onClick={() => updateDraft({ ...card.values })}
                  >
                    <Group
                      gap={4}
                      justify="space-between"
                      w="100%"
                      wrap="nowrap"
                    >
                      <Text size="xs" fw={600}>
                        {t(card.labelKey)}
                      </Text>
                      {active && <IconCheck size={12} />}
                    </Group>
                    <Text size="xs" c="dimmed">
                      {t(card.hintKey)}
                    </Text>
                  </button>
                )
              })}
            </SimpleGrid>
            <Text size="xs" c="dimmed">
              {t('PresetsHint')}
            </Text>
          </Stack>

          <Divider label={t('SectionThresholds')} labelPosition="left" />

          <ThresholdSlider
            label={t('KeepThreshold')}
            description={t('KeepThresholdHint')}
            value={draft.keepThreshold}
            onChange={(keepThreshold) => updateDraft({ keepThreshold })}
          />
          <ThresholdSlider
            label={t('LockCurrentThreshold')}
            description={t('LockCurrentThresholdHint')}
            value={draft.lockCurrentThreshold}
            onChange={(lockCurrentThreshold) =>
              updateDraft({ lockCurrentThreshold })
            }
          />
          <LevelInput
            label={t('LockMinLevel')}
            value={draft.lockMinLevel}
            onChange={(lockMinLevel) => updateDraft({ lockMinLevel })}
          />
          <ThresholdSlider
            label={t('DiscardThreshold')}
            description={t('DiscardThresholdHint')}
            value={draft.discardThreshold}
            onChange={(discardThreshold) => updateDraft({ discardThreshold })}
          />
          <LevelInput
            label={t('DiscardMinLevel')}
            value={draft.discardMinLevel}
            onChange={(discardMinLevel) => updateDraft({ discardMinLevel })}
          />
          {thresholdWarning && (
            <Alert
              color="orange"
              variant="light"
              p="xs"
              icon={<IconAlertTriangle size={14} />}
            >
              <Text size="xs">{t('ThresholdWarning')}</Text>
            </Alert>
          )}

          <Divider label={t('SectionProtections')} labelPosition="left" />

          <Switch
            size="xs"
            label={t('ProtectEquipped')}
            checked={draft.protectEquipped}
            onChange={(e) =>
              updateDraft({ protectEquipped: e.currentTarget.checked })
            }
          />
          <Text size="xs" c="dimmed">
            {t('ProtectEquippedHint')}
          </Text>
          <Switch
            size="xs"
            label={t('ProtectLocked')}
            checked={draft.protectLocked}
            onChange={(e) =>
              updateDraft({ protectLocked: e.currentTarget.checked })
            }
          />
          <Switch
            size="xs"
            label={t('SendUnlock')}
            checked={draft.sendUnlock}
            onChange={(e) =>
              updateDraft({ sendUnlock: e.currentTarget.checked })
            }
          />
          {draft.sendUnlock && (
            <ThresholdSlider
              label={t('UnlockThreshold')}
              description={t('UnlockThresholdHint')}
              value={draft.unlockThreshold}
              onChange={(unlockThreshold) => updateDraft({ unlockThreshold })}
            />
          )}

          <Divider label={t('SectionFloor')} labelPosition="left" />

          <Stack gap={2}>
            <LevelInput
              label={t('LevelProtection')}
              value={draft.levelProtection}
              onChange={(levelProtection) => updateDraft({ levelProtection })}
            />
            <Text size="xs" c="dimmed">
              {t('LevelProtectionHint')}
            </Text>
          </Stack>
          <Stack gap={2}>
            <Group justify="space-between" align="center" gap="xs">
              <Text size="xs" fw={500}>
                {t('SetSlotKeep')}
              </Text>
              <NumberInput
                size="xs"
                w={80}
                min={0}
                max={10}
                value={draft.setSlotKeep}
                onChange={(value) =>
                  typeof value === 'number' &&
                  updateDraft({ setSlotKeep: value })
                }
              />
            </Group>
            <Text size="xs" c="dimmed">
              {t('SetSlotKeepHint')}
            </Text>
          </Stack>
          <Stack gap={2}>
            <Switch
              size="xs"
              label={t('ConcentrationKeep')}
              checked={draft.concentrationKeep}
              onChange={(e) =>
                updateDraft({ concentrationKeep: e.currentTarget.checked })
              }
            />
            <Text size="xs" c="dimmed">
              {t('ConcentrationKeepHint')}
            </Text>
          </Stack>

          <Divider label={t('SectionQuota')} labelPosition="left" />

          <Stack gap={2}>
            <Switch
              size="xs"
              label={t('QuotaEnabled')}
              checked={draft.quotaEnabled}
              onChange={(e) =>
                updateDraft({ quotaEnabled: e.currentTarget.checked })
              }
            />
            <Text size="xs" c="dimmed">
              {t('QuotaEnabledHint')}
            </Text>
          </Stack>
          {draft.quotaEnabled && (
            <>
              <Group justify="space-between" align="center" gap="xs">
                <Text size="xs" fw={500}>
                  {t('QuotaMargin')}
                </Text>
                <NumberInput
                  size="xs"
                  w={80}
                  min={0}
                  max={20}
                  value={draft.quotaMargin}
                  onChange={(value) =>
                    typeof value === 'number' &&
                    updateDraft({ quotaMargin: value })
                  }
                />
              </Group>
              <Text size="xs" c="dimmed">
                {t('QuotaMarginHint')}
              </Text>
              <Group justify="space-between" align="center" gap="xs">
                <Text size="xs" fw={500}>
                  {t('FillerKeep')}
                </Text>
                <NumberInput
                  size="xs"
                  w={80}
                  min={0}
                  max={10}
                  value={draft.fillerKeep}
                  onChange={(value) =>
                    typeof value === 'number' &&
                    updateDraft({ fillerKeep: value })
                  }
                />
              </Group>
              <Text size="xs" c="dimmed">
                {t('FillerKeepHint')}
              </Text>
            </>
          )}

          <Divider label={t('SectionScope')} labelPosition="left" />

          <Stack gap={2}>
            <Text size="xs" fw={500}>
              {t('PotentialMode')}
            </Text>
            <SegmentedControl
              size="xs"
              fullWidth
              value={draft.potentialMode}
              onChange={(value) =>
                updateDraft({
                  potentialMode: value as IDiscTriage['potentialMode'],
                })
              }
              data={[
                { value: 'best', label: t('PotentialModeBest') },
                { value: 'expected', label: t('PotentialModeExpected') },
              ]}
            />
            <Text size="xs" c="dimmed">
              {t('PotentialModeHint')}
            </Text>
          </Stack>

          <Group justify="space-between" align="center" gap="xs">
            <Text size="xs" fw={500}>
              {t('MinCharactersForLock')}
            </Text>
            <NumberInput
              size="xs"
              w={80}
              min={1}
              max={6}
              value={draft.minCharactersForLock}
              onChange={(value) =>
                typeof value === 'number' &&
                updateDraft({ minCharactersForLock: value })
              }
            />
          </Group>
          <Text size="xs" c="dimmed">
            {t('MinCharactersForLockHint')}
          </Text>

          <Stack gap={2}>
            <Switch
              size="xs"
              label={t('ExcludeUnownedCharacters')}
              checked={draft.excludeUnownedCharacters}
              onChange={(e) =>
                updateDraft({
                  excludeUnownedCharacters: e.currentTarget.checked,
                })
              }
            />
            <Text size="xs" c="dimmed">
              {t('ExcludeUnownedCharactersHint', { count: ownedCount })}
            </Text>
          </Stack>

          <Stack gap={2}>
            <Switch
              size="xs"
              label={t('ScoreOnlySelectedCharacters')}
              checked={draft.scoreOnlySelectedCharacters}
              onChange={(e) =>
                updateDraft({
                  scoreOnlySelectedCharacters: e.currentTarget.checked,
                })
              }
            />
            <Text size="xs" c="dimmed">
              {t('ScoreOnlySelectedCharactersHint')}
            </Text>
            {draft.scoreOnlySelectedCharacters && (
              <>
                <Text size="xs" fw={500} mt={4}>
                  {t('SelectedCharacters')}
                </Text>
                <MultiSelect
                  size="xs"
                  searchable
                  clearable
                  hidePickedOptions
                  comboboxProps={{ withinPortal: false }}
                  data={allCharacterKeys}
                  value={[...draft.selectedCharacters]}
                  onChange={(value) =>
                    updateDraft({
                      selectedCharacters:
                        value as IDiscTriage['selectedCharacters'],
                    })
                  }
                  renderOption={({ option }) => (
                    <CharacterOption
                      characterKey={option.value as CharacterKey}
                    />
                  )}
                />
                <Text
                  size="xs"
                  c={
                    draft.selectedCharacters.length === 0 ? 'orange' : 'dimmed'
                  }
                >
                  {draft.selectedCharacters.length === 0
                    ? t('SelectedCharactersEmpty')
                    : t('SelectedCharactersHint')}
                </Text>
              </>
            )}
          </Stack>

          <Stack gap={2}>
            <Text size="xs" fw={500}>
              {t('ExcludedCharacters')}
            </Text>
            <MultiSelect
              size="xs"
              searchable
              clearable
              hidePickedOptions
              comboboxProps={{ withinPortal: false }}
              data={allCharacterKeys}
              value={[...draft.excludedCharacters]}
              onChange={(value) =>
                updateDraft({
                  excludedCharacters:
                    value as IDiscTriage['excludedCharacters'],
                })
              }
              renderOption={({ option }) => (
                <CharacterOption characterKey={option.value as CharacterKey} />
              )}
            />
            <Text size="xs" c="dimmed">
              {t('ExcludedCharactersHint')}
            </Text>
          </Stack>

          <Divider />

          <Group justify="space-between" align="flex-start" gap="xs">
            <Box style={{ flex: 1, minWidth: 0 }}>
              <Text size="xs" fw={600}>
                {t('Reset')}
              </Text>
              <Text size="xs" c="dimmed">
                {t('ResetHint')}
              </Text>
            </Box>
            <Button
              size="xs"
              variant="subtle"
              color="red"
              onClick={handleResetDraft}
            >
              {t('Reset')}
            </Button>
          </Group>

          <Box
            style={{
              position: 'sticky',
              bottom: 0,
              zIndex: 2,
              marginInline: 'calc(var(--mantine-spacing-md) * -1)',
              padding:
                '8px var(--mantine-spacing-md) var(--mantine-spacing-md)',
              background: 'var(--mantine-color-body)',
              borderTop: '1px solid var(--border-subtle)',
              opacity: previewPending ? 0.65 : 1,
              transition: 'opacity 120ms ease',
            }}
          >
            <Stack gap={6}>
              <Group justify="space-between" align="center">
                <Text size="xs" fw={600}>
                  {t('Preview')}
                </Text>
                {previewPending && (
                  <Text size="xs" c="dimmed">
                    {t('PreviewPending')}
                  </Text>
                )}
              </Group>
              <Group gap={4}>
                {previewBuckets.map((bucket) => {
                  const from = baselineCounts[bucket]
                  const to = previewCounts[bucket]
                  const changed = from !== to
                  return (
                    <Badge
                      key={bucket}
                      size="xs"
                      variant="light"
                      style={catBadgeStyle(bucketCatColor[bucket], changed)}
                    >
                      {tRoot(`Buckets.${bucket}`)} {from}
                      {changed ? ` → ${to}` : ''}
                    </Badge>
                  )
                })}
              </Group>
              {previewCounts.implicitUnlock > 0 && (
                <Text size="xs" c="dimmed">
                  {tRoot('AutoUnlock', { n: previewCounts.implicitUnlock })}
                </Text>
              )}
              <Group justify="space-between" gap="xs" mt={2}>
                <Button
                  size="xs"
                  variant="default"
                  onClick={() => setOpened(false)}
                >
                  {hasChanges ? t('Cancel') : t('Close')}
                </Button>
                <Button size="xs" onClick={handleApply} disabled={!hasChanges}>
                  {t('Apply')}
                </Button>
              </Group>
            </Stack>
          </Box>
        </Stack>
      </Drawer>
    </>
  )
}
