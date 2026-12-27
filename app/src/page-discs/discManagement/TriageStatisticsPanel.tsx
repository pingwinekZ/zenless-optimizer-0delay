import {
  Badge,
  Button,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Table,
  Text,
  UnstyledButton,
} from '@mantine/core'
import { IconChartBar, IconChevronRight } from '@tabler/icons-react'
import type { DiscSlotKey } from '@zenless-optimizer/zzz/consts'
import { allDiscSlotKeys } from '@zenless-optimizer/zzz/consts'
import { DiscSetName } from '@zenless-optimizer/zzz/ui'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { QualityTier } from '../scoring/discQuality'
import { qualityTiers } from '../scoring/discQuality'
import { catBadgeStyle, qualityTierCatColor } from './catppuccin'
import type { TriageDecision } from './triage/engine'
import { computeTriageStatistics } from './triage/engine'

function TierSupply({ supply }: { supply: Record<QualityTier, number> }) {
  return (
    <Group gap={4} wrap="wrap">
      {qualityTiers.map((tier) => (
        <Badge
          key={tier}
          size="xs"
          variant="light"
          style={catBadgeStyle(qualityTierCatColor[tier])}
        >
          {supply[tier]}
        </Badge>
      ))}
    </Group>
  )
}

export function TriageStatisticsPanel({
  decisions,
}: {
  decisions: readonly TriageDecision[]
}) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const [opened, setOpened] = useState(false)
  const [expandedSet, setExpandedSet] = useState<string | null>(null)
  const statistics = useMemo(
    () => (opened ? computeTriageStatistics(decisions) : null),
    [opened, decisions]
  )

  return (
    <>
      <Button
        size="xs"
        variant="subtle"
        leftSection={<IconChartBar size={14} />}
        onClick={() => setOpened(true)}
        disabled={decisions.length === 0}
      >
        {t('Stats.Button')}
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t('Stats.Title')}
        size="xl"
      >
        {statistics && (
          <Stack gap="sm">
            <Text size="xs" c="dimmed">
              {t('Stats.Description')}
            </Text>
            <Group gap={8} wrap="wrap">
              <Badge size="xs" variant="light" style={catBadgeStyle('green')}>
                {t('Stats.Totals', {
                  demand: statistics.totalDemand,
                  gap: statistics.totalGap,
                  supply: statistics.totalSupply,
                })}
              </Badge>
              <Badge
                size="xs"
                variant="light"
                style={catBadgeStyle('overlay2')}
              >
                {t('Stats.KeepReasons', {
                  prime: statistics.keepReasons.prime,
                  solid: statistics.keepReasons.solid,
                  filler: statistics.keepReasons.filler,
                  other: statistics.keepReasons.other,
                })}
              </Badge>
            </Group>
            <Group gap={6} wrap="wrap">
              {qualityTiers.map((tier) => (
                <Badge
                  key={tier}
                  size="xs"
                  variant="light"
                  style={catBadgeStyle(qualityTierCatColor[tier])}
                >
                  {t(`Tier.${tier}`)}
                </Badge>
              ))}
            </Group>
            {statistics.sets.length === 0 ? (
              <Text size="xs" c="dimmed">
                {t('Stats.NoSets')}
              </Text>
            ) : (
              <ScrollArea.Autosize mah={460}>
                <Table
                  striped
                  highlightOnHover
                  withTableBorder
                  verticalSpacing={4}
                  horizontalSpacing={6}
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>{t('Stats.Set')}</Table.Th>
                      <Table.Th ta="right">{t('Stats.Gap')}</Table.Th>
                      <Table.Th ta="right">{t('Stats.Demand')}</Table.Th>
                      <Table.Th>{t('Stats.Supply')}</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {statistics.sets.flatMap((set) => {
                      const isExpanded = expandedSet === set.setKey
                      const rows = [
                        <Table.Tr key={set.setKey}>
                          <Table.Td>
                            <UnstyledButton
                              onClick={() =>
                                setExpandedSet(isExpanded ? null : set.setKey)
                              }
                              aria-expanded={isExpanded}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              <IconChevronRight
                                size={12}
                                style={{
                                  transform: isExpanded
                                    ? 'rotate(90deg)'
                                    : undefined,
                                  transition: 'transform 120ms ease',
                                }}
                              />
                              <DiscSetName setKey={set.setKey} />
                            </UnstyledButton>
                          </Table.Td>
                          <Table.Td ta="right">
                            <Text size="xs" fw={set.gap > 0 ? 600 : 400}>
                              {set.gap}
                            </Text>
                          </Table.Td>
                          <Table.Td ta="right">
                            <Text size="xs">{set.demand}</Text>
                          </Table.Td>
                          <Table.Td>
                            <TierSupply supply={set.supplyByTier} />
                          </Table.Td>
                        </Table.Tr>,
                      ]
                      if (isExpanded) {
                        for (const slot of allDiscSlotKeys) {
                          const slotStats = set.slots[slot as DiscSlotKey]
                          if (!slotStats || slotStats.demand === 0) continue
                          rows.push(
                            <Table.Tr key={`${set.setKey}:${slot}`}>
                              <Table.Td pl={28}>
                                <Text size="xs" c="dimmed">
                                  {t('Stats.SlotLabel', { slot })}
                                </Text>
                              </Table.Td>
                              <Table.Td ta="right">
                                <Text size="xs">{slotStats.gap}</Text>
                              </Table.Td>
                              <Table.Td ta="right">
                                <Text size="xs">{slotStats.demand}</Text>
                              </Table.Td>
                              <Table.Td>
                                <TierSupply supply={slotStats.supplyByTier} />
                              </Table.Td>
                            </Table.Tr>
                          )
                        }
                      }
                      return rows
                    })}
                  </Table.Tbody>
                </Table>
              </ScrollArea.Autosize>
            )}
          </Stack>
        )}
      </Modal>
    </>
  )
}
