import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Modal,
  MultiSelect,
  ScrollArea,
  Select,
  Stack,
  Switch,
  Text,
} from '@mantine/core'
import { IconPlus, IconPuzzle, IconTrash } from '@tabler/icons-react'
import type {
  DiscMainStatKey,
  DiscSlotKey,
  DiscSubStatKey,
  PandoStatKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allDiscSlotKeys,
  allDiscSubStatKeys,
  disc2pEffect,
  discSlotToMainStatKeys,
  statKeyTextMap,
} from '@zenless-optimizer/zzz/consts'
import type { CustomFlexPattern, IDiscTriage } from '@zenless-optimizer/zzz/db'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildCustomFlexPatterns,
  curatedFlexPatterns,
  makeFlexPatternKey,
} from '../scoring/flexPatterns'
import { formatScorePct } from '../scoring/scoreFormatting'
import { catBadgeStyle } from './catppuccin'

function statLabel(key: string) {
  return statKeyTextMap[key] ?? key
}

export function FlexPatternsModal({
  settings,
  onChange,
}: {
  settings: IDiscTriage
  onChange: (value: Partial<IDiscTriage>) => void
}) {
  const { t } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement.RarePatterns',
  })
  const [opened, setOpened] = useState(false)
  const [slotKey, setSlotKey] = useState<DiscSlotKey>('5')
  const [mainStatKey, setMainStatKey] = useState<DiscMainStatKey>(
    discSlotToMainStatKeys['5'][0] ?? 'atk_'
  )
  const [requiredSubstats, setRequiredSubstats] = useState<DiscSubStatKey[]>([])
  const [twoPieceEffect, setTwoPieceEffect] = useState<PandoStatKey | null>(
    null
  )

  const patterns = useMemo(
    () => [
      ...curatedFlexPatterns,
      ...buildCustomFlexPatterns(settings.customFlexPatterns),
    ],
    [settings.customFlexPatterns]
  )
  const disabled = useMemo(
    () => new Set(settings.disabledFlexPatterns),
    [settings.disabledFlexPatterns]
  )

  const slotData = allDiscSlotKeys.map((slot) => ({
    value: slot,
    label: t('SlotN', { n: slot }),
  }))
  const mainOptions = discSlotToMainStatKeys[slotKey].map((key) => ({
    value: key,
    label: statLabel(key),
  }))
  const subOptions = allDiscSubStatKeys
    .filter((key) => key !== (mainStatKey as string))
    .map((key) => ({ value: key, label: statLabel(key) }))
  const twoPieceEffectOptions = useMemo(() => {
    const keys = new Set<PandoStatKey>()
    for (const effect of Object.values(disc2pEffect)) {
      for (const key of Object.keys(effect) as PandoStatKey[]) keys.add(key)
    }
    return [...keys]
      .map((key) => ({ value: key, label: statLabel(key) }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [])

  const togglePattern = (key: string, enabled: boolean) => {
    const current = settings.disabledFlexPatterns
    onChange({
      disabledFlexPatterns: enabled
        ? current.filter((item) => item !== key)
        : current.includes(key)
          ? current
          : [...current, key],
    })
  }

  const handleSlotChange = (value: string | null) => {
    if (!value) return
    const nextSlot = value as DiscSlotKey
    setSlotKey(nextSlot)
    const mains = discSlotToMainStatKeys[nextSlot]
    setMainStatKey(mains[0] ?? 'atk_')
    setRequiredSubstats([])
  }

  const handleMainChange = (value: string | null) => {
    if (!value) return
    setMainStatKey(value as DiscMainStatKey)
    setRequiredSubstats((current) =>
      current.filter((key) => key !== (value as string))
    )
  }

  const handleAdd = () => {
    if (requiredSubstats.length === 0) return
    const subs = [...requiredSubstats].sort()
    const key = makeFlexPatternKey(
      slotKey,
      mainStatKey,
      subs,
      twoPieceEffect ?? undefined
    )
    const exists =
      patterns.some((pattern) => pattern.key === key) ||
      settings.customFlexPatterns.some(
        (entry) =>
          makeFlexPatternKey(
            entry.slotKey,
            entry.mainStatKey,
            entry.requiredSubstats,
            entry.twoPieceEffect
          ) === key
      )
    if (exists) return
    const entry: CustomFlexPattern = {
      slotKey,
      mainStatKey,
      requiredSubstats: subs,
    }
    if (twoPieceEffect) entry.twoPieceEffect = twoPieceEffect
    onChange({
      customFlexPatterns: [...settings.customFlexPatterns, entry],
    })
    setRequiredSubstats([])
    setTwoPieceEffect(null)
  }

  const handleRemoveCustom = (target: {
    slotKey: DiscSlotKey
    mainStatKey: DiscMainStatKey
    requiredSubstats: DiscSubStatKey[]
    twoPieceEffect?: PandoStatKey
  }) => {
    const key = makeFlexPatternKey(
      target.slotKey,
      target.mainStatKey,
      target.requiredSubstats,
      target.twoPieceEffect
    )
    onChange({
      customFlexPatterns: settings.customFlexPatterns.filter(
        (entry) =>
          makeFlexPatternKey(
            entry.slotKey,
            entry.mainStatKey,
            entry.requiredSubstats,
            entry.twoPieceEffect
          ) !== key
      ),
      disabledFlexPatterns: settings.disabledFlexPatterns.filter(
        (item) => item !== key
      ),
    })
  }

  const customKeys = useMemo(
    () =>
      new Set(
        buildCustomFlexPatterns(settings.customFlexPatterns).map(
          (pattern) => pattern.key
        )
      ),
    [settings.customFlexPatterns]
  )

  return (
    <>
      <Button
        size="xs"
        variant="subtle"
        leftSection={<IconPuzzle size={14} />}
        onClick={() => setOpened(true)}
      >
        {t('Button')}
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t('Title')}
        size="lg"
      >
        <Stack gap="sm">
          <Text size="xs" c="dimmed">
            {t('Description')}
          </Text>
          <ScrollArea.Autosize mah={320} type="auto">
            <Stack gap={4} pr={6}>
              {patterns.map((pattern) => {
                const isCustom = customKeys.has(pattern.key)
                const label = `${t('SlotN', { n: pattern.slotKey })} · ${[
                  pattern.mainStatKey,
                  ...pattern.requiredSubstats,
                ]
                  .map(statLabel)
                  .join(' + ')}${
                  pattern.twoPieceEffect
                    ? ` · ${t('TwoPieceEffectTag', {
                        effect: statLabel(pattern.twoPieceEffect),
                      })}`
                    : ''
                }`
                return (
                  <Group key={pattern.key} gap={8} wrap="nowrap" align="center">
                    <Switch
                      size="xs"
                      checked={!disabled.has(pattern.key)}
                      onChange={(event) =>
                        togglePattern(pattern.key, event.currentTarget.checked)
                      }
                      aria-label={label}
                    />
                    <Text size="xs" style={{ flex: 1, minWidth: 0 }} truncate>
                      {label}
                    </Text>
                    {isCustom && (
                      <Badge
                        size="xs"
                        variant="light"
                        style={catBadgeStyle('blue')}
                      >
                        {t('Custom')}
                      </Badge>
                    )}
                    <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                      {formatScorePct(pattern.rarity)}
                    </Text>
                    {isCustom && (
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="red"
                        aria-label={t('Remove')}
                        title={t('Remove')}
                        onClick={() => handleRemoveCustom(pattern)}
                      >
                        <IconTrash size={13} />
                      </ActionIcon>
                    )}
                  </Group>
                )
              })}
            </Stack>
          </ScrollArea.Autosize>
          <Stack gap={4}>
            <Text size="xs" fw={600}>
              {t('AddTitle')}
            </Text>
            <Group gap={6} wrap="wrap" align="flex-end">
              <Select
                size="xs"
                w={100}
                label={t('Slot')}
                data={slotData}
                value={slotKey}
                onChange={handleSlotChange}
                allowDeselect={false}
              />
              <Select
                size="xs"
                w={140}
                label={t('MainStat')}
                data={mainOptions}
                value={mainStatKey}
                onChange={handleMainChange}
                allowDeselect={false}
              />
              <MultiSelect
                size="xs"
                style={{ flex: '1 1 220px', minWidth: 200 }}
                label={t('Substats')}
                data={subOptions}
                value={[...requiredSubstats]}
                onChange={(value) =>
                  setRequiredSubstats(value as DiscSubStatKey[])
                }
                hidePickedOptions
                maxValues={4}
                comboboxProps={{ withinPortal: false }}
              />
              <Select
                size="xs"
                w={150}
                label={t('TwoPieceEffect')}
                placeholder={t('AnyTwoPieceEffect')}
                data={twoPieceEffectOptions}
                value={twoPieceEffect}
                onChange={(value) =>
                  setTwoPieceEffect((value as PandoStatKey | null) ?? null)
                }
                clearable
                comboboxProps={{ withinPortal: false }}
              />
              <Button
                size="xs"
                leftSection={<IconPlus size={14} />}
                disabled={requiredSubstats.length === 0}
                onClick={handleAdd}
              >
                {t('Add')}
              </Button>
            </Group>
            <Text size="xs" c="dimmed">
              {t('AddHint')}
            </Text>
          </Stack>
        </Stack>
      </Modal>
    </>
  )
}
