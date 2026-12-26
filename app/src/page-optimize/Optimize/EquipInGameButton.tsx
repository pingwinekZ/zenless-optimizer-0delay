import { Badge, Button, Group, Stack, Text } from '@mantine/core'
import { IconSend } from '@tabler/icons-react'
import { useDataEntryBase } from '@zenless-optimizer/common/database-ui'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allDiscSlotKeys, statKeyTextMap } from '@zenless-optimizer/zzz/consts'
import type { DiscIds, ICachedDisc } from '@zenless-optimizer/zzz/db'
import { useDatabaseContext, useDiscs } from '@zenless-optimizer/zzz/db-ui'
import { CharacterName, DiscSetName } from '@zenless-optimizer/zzz/ui'
import type { TFunction } from 'i18next'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { applyInstructionOutcomes } from '../../discManager/applyOutcomes'
import {
  buildEquipCommand,
  filterEquipEntriesForTarget,
} from '../../discManager/commands'
import { SendJobModal } from '../../discManager/SendJobModal'
import type { DiscIssue } from '../../discManager/toDiscDto'
import { validateDiscForManager } from '../../discManager/toDiscDto'
import type { InstructionOutcome } from '../../discManager/types'

/**
 * "Equip in game" for one optimizer result: sends the discs of the selected
 * build that are not already equipped by `characterKey` to ZZZManager, which
 * equips them on that character.
 */
export function EquipInGameButton({
  discIds,
  characterKey,
}: {
  discIds: DiscIds
  characterKey: CharacterKey
}) {
  const { t } = useTranslation('page_optimize', { keyPrefix: 'equipInGame' })
  const { t: tIssue } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement.Issues',
  })
  const { database } = useDatabaseContext()
  const settings = useDataEntryBase(database.discTriage)
  const discsBySlot = useDiscs(discIds)
  const [open, setOpen] = useState(false)

  const entries = useMemo(() => {
    const result: { id: string; disc: ICachedDisc }[] = []
    for (const slot of allDiscSlotKeys) {
      const disc = discsBySlot[slot]
      const id = discIds[slot]
      if (disc && id) result.push({ id, disc })
    }
    return result
  }, [discsBySlot, discIds])

  // Slots already wearing the build's disc need no instruction; only the
  // slots with a different (or no) disc are sent to ZZZManager.
  const pendingEntries = useMemo(
    () => filterEquipEntriesForTarget(entries, characterKey),
    [entries, characterKey]
  )
  const skippedCount = entries.length - pendingEntries.length

  const hasEquippedDisc = useMemo(
    () => pendingEntries.some((entry) => entry.disc.location),
    [pendingEntries]
  )

  const issues = useMemo(
    () =>
      pendingEntries.flatMap((entry) =>
        validateDiscForManager(entry.disc).map((issue) => ({
          id: entry.id,
          issue,
        }))
      ),
    [pendingEntries]
  )

  const commands = useMemo(() => {
    if (entries.length < allDiscSlotKeys.length) return []
    if (pendingEntries.length === 0) return []
    if (issues.length > 0) return []
    const command = buildEquipCommand(pendingEntries, characterKey)
    return command ? [command] : []
  }, [entries.length, pendingEntries, issues.length, characterKey])

  const complete = entries.length === allDiscSlotKeys.length
  const allEquipped = complete && pendingEntries.length === 0
  const disabled = !complete || allEquipped

  const handleApplied = useCallback(
    (outcomes: readonly InstructionOutcome[]) => {
      applyInstructionOutcomes(database, outcomes)
    },
    [database]
  )

  return (
    <>
      <Button
        size="xs"
        variant="default"
        leftSection={<IconSend size={14} />}
        disabled={disabled}
        title={
          !complete
            ? t('incomplete')
            : allEquipped
              ? t('allEquipped')
              : undefined
        }
        onClick={() => setOpen(true)}
      >
        {t('button')}
      </Button>
      <SendJobModal
        opened={open}
        onClose={() => setOpen(false)}
        port={settings.port}
        onPortChange={(port) => database.discTriage.set({ port })}
        commands={commands}
        onApplied={handleApplied}
        describeDisc={(discId) => {
          const disc = database.discs.get(discId)
          return disc
            ? `${disc.rarity}${disc.slotKey} ${disc.setKey} +${disc.level}`
            : discId
        }}
        warning={
          <Stack gap={2}>
            <Text size="xs">{t('warning')}</Text>
            {hasEquippedDisc && (
              <Text size="xs" c="dimmed">
                {t('someEquipped')}
              </Text>
            )}
            {issues.map(({ id, issue }) => (
              <Text key={`${id}-${issue.code}`} size="xs" c="red">
                {describeIssue(tIssue, issue)}
              </Text>
            ))}
          </Stack>
        }
        review={
          <Stack gap={2}>
            {pendingEntries.map((entry) => (
              <Group key={entry.id} gap={6} wrap="nowrap">
                <Badge size="xs" variant="light" w={32}>
                  {entry.disc.slotKey}
                </Badge>
                <Text size="xs" truncate>
                  <DiscSetName setKey={entry.disc.setKey} /> · +
                  {entry.disc.level} ·{' '}
                  {statKeyTextMap[entry.disc.mainStatKey] ??
                    entry.disc.mainStatKey}
                </Text>
                <Group style={{ flex: 1 }} justify="flex-end" gap={4}>
                  {entry.disc.location ? (
                    <Badge size="xs" color="orange" variant="light">
                      <CharacterName
                        characterKey={entry.disc.location as CharacterKey}
                      />
                    </Badge>
                  ) : (
                    <Text size="xs" c="dimmed">
                      {t('unequipped')}
                    </Text>
                  )}
                </Group>
              </Group>
            ))}
            {skippedCount > 0 && (
              <Text size="xs" c="dimmed">
                {t('skippedAlreadyEquipped', { count: skippedCount })}
              </Text>
            )}
            <Text size="xs" c="dimmed" mt={4}>
              {t('targetIs')} <CharacterName characterKey={characterKey} />
            </Text>
          </Stack>
        }
      />
    </>
  )
}

function describeIssue(t: TFunction, issue: DiscIssue) {
  switch (issue.code) {
    case 'noSubstats':
      return t('noSubstats')
    case 'tooManySubstats':
      return t('tooManySubstats', { n: issue.count })
    case 'duplicateSubstat':
      return t('duplicateSubstat', { stat: issue.statKey })
    case 'statEqualsMain':
      return t('statEqualsMain', { stat: issue.statKey })
    case 'levelTooHigh':
      return t('levelTooHigh', { level: issue.level, max: issue.max })
  }
}
