import { Button, Group, MultiSelect, Select, Stack, Text } from '@mantine/core'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allCharacterKeys } from '@zenless-optimizer/zzz/consts'
import type {
  DiscTriageBuildTargets,
  ICachedCharacter,
} from '@zenless-optimizer/zzz/db'
import { CharacterName, CharIconCircle } from '@zenless-optimizer/zzz/ui'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Per-character saved-build scoring targets for Disc management.
 *
 * A character with a build target is scored with that build's optimization
 * weights and optimizer disc filters; characters without one keep the default
 * character stat weights.
 */
export function BuildScoringSelector({
  buildTargets,
  onChange,
  characters,
}: {
  buildTargets: DiscTriageBuildTargets
  onChange: (value: DiscTriageBuildTargets) => void
  characters: readonly ICachedCharacter[]
}) {
  const { t } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement.BuildScoring',
  })
  const { t: tc } = useTranslation('charNames_gen')

  // Local character browsing lets the user pick a character before choosing
  // one of its builds without persisting an incomplete selection.
  const [browseCharacter, setBrowseCharacter] = useState<CharacterKey | null>(
    null
  )

  const charactersByKey = useMemo(
    () => new Map(characters.map((char) => [char.key, char])),
    [characters]
  )
  const assignedKeys = useMemo(
    () => allCharacterKeys.filter((key) => !!buildTargets[key]),
    [buildTargets]
  )

  const activeCharacterKey = browseCharacter ?? assignedKeys[0] ?? null
  const activeCharacter = activeCharacterKey
    ? charactersByKey.get(activeCharacterKey)
    : undefined
  const builds = useMemo(() => activeCharacter?.builds ?? [], [activeCharacter])
  const availableBuildNames = useMemo(
    () => new Set(builds.map((build) => build.name)),
    [builds]
  )
  const selectedBuildValues = activeCharacterKey
    ? (buildTargets[activeCharacterKey] ?? []).filter((name) =>
        availableBuildNames.has(name)
      )
    : []

  const characterData = useMemo(
    () =>
      allCharacterKeys.map((key) => {
        const count = charactersByKey.get(key)?.builds.length ?? 0
        const name = tc(key) || key
        return {
          value: key,
          label: count > 0 ? `${name} (${count})` : name,
          disabled: count === 0,
        }
      }),
    [charactersByKey, tc]
  )

  const buildData = useMemo(
    () => builds.map((build) => ({ value: build.name, label: build.name })),
    [builds]
  )

  const setTarget = (
    characterKey: CharacterKey,
    buildNames: readonly string[]
  ) => {
    const next = { ...buildTargets }
    const unique = [...new Set(buildNames)].filter(Boolean)
    if (unique.length > 0) next[characterKey] = unique
    else delete next[characterKey]
    onChange(next)
  }

  const handleCharacterChange = (value: string | null) => {
    setBrowseCharacter((value as CharacterKey | null) ?? null)
  }

  const handleBuildChange = (values: string[]) => {
    if (!activeCharacterKey) return
    setTarget(activeCharacterKey, values)
  }

  const handleClear = () => {
    setBrowseCharacter(null)
    onChange({})
  }

  return (
    <Stack gap={4}>
      <Group gap={6} align="flex-end" wrap="wrap">
        <Select
          size="xs"
          w={210}
          searchable
          clearable
          comboboxProps={{ withinPortal: false }}
          label={t('Character')}
          placeholder={t('CharacterPlaceholder')}
          data={characterData}
          value={activeCharacterKey}
          onChange={handleCharacterChange}
          renderOption={({ option }) => (
            <Group gap={6} wrap="nowrap">
              <CharIconCircle characterKey={option.value as CharacterKey} />
              <Text size="xs" style={{ flex: 1 }}>
                <CharacterName characterKey={option.value as CharacterKey} />
              </Text>
              {!!charactersByKey.get(option.value as CharacterKey)?.builds
                .length && (
                <Text size="xs" c="dimmed">
                  {
                    charactersByKey.get(option.value as CharacterKey)?.builds
                      .length
                  }
                </Text>
              )}
            </Group>
          )}
        />
        <MultiSelect
          size="xs"
          w={280}
          searchable
          clearable
          comboboxProps={{ withinPortal: false }}
          label={t('Build')}
          placeholder={
            activeCharacterKey
              ? builds.length > 0
                ? t('BuildPlaceholder')
                : t('NoBuilds')
              : t('SelectCharacterFirst')
          }
          disabled={!activeCharacterKey || builds.length === 0}
          data={buildData}
          value={selectedBuildValues}
          onChange={handleBuildChange}
        />
        {assignedKeys.length > 0 && (
          <Button size="xs" variant="subtle" onClick={handleClear}>
            {t('ClearAll')}
          </Button>
        )}
      </Group>

      {assignedKeys.length === 0 && (
        <Text size="xs" c="dimmed">
          {t('DefaultHint')}
        </Text>
      )}
    </Stack>
  )
}
