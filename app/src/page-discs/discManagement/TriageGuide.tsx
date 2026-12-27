import {
  Badge,
  Box,
  Button,
  Group,
  List,
  Modal,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
} from '@mantine/core'
import { IconBook } from '@tabler/icons-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { bucketCatColor, catBadgeStyle } from './catppuccin'
import type { TriageBucket } from './triage/engine'

const GUIDE_IMAGE_SRC = `${import.meta.env.BASE_URL ?? '/'}disc-management-guide.png`

const bucketOrder: readonly TriageBucket[] = [
  'lock',
  'unlock',
  'discard',
  'keep',
  'protected',
]

/** Reference guide for the triage inbox, opened from the tools bar. */
export function TriageGuide() {
  const { t } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement.Guide',
  })
  const { t: tRoot } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement',
  })
  const [opened, setOpened] = useState(false)

  const steps = [
    {
      title: t('Steps.Score.Title'),
      text: t('Steps.Score.Text'),
    },
    {
      title: t('Steps.Review.Title'),
      text: t('Steps.Review.Text'),
    },
    {
      title: t('Steps.Send.Title'),
      text: t('Steps.Send.Text'),
    },
  ]

  return (
    <>
      <Button
        size="xs"
        variant="subtle"
        leftSection={<IconBook size={14} />}
        onClick={() => setOpened(true)}
      >
        {t('Button')}
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t('Title')}
        size="min(1400px, calc(100vw - 32px))"
        centered
      >
        <Stack gap="sm">
          <Text size="xs" c="dimmed">
            {t('Subtitle')}
          </Text>
          <Box>
            <Text size="sm" fw={600} mb={6}>
              {t('VisualGuide')}
            </Text>
            <img
              src={GUIDE_IMAGE_SRC}
              alt={t('ImageAlt')}
              loading="lazy"
              style={{
                display: 'block',
                width: '100%',
                height: 'auto',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
              }}
            />
          </Box>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing={8}>
            {steps.map((step) => (
              <Box
                key={step.title}
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--layer-2)',
                }}
              >
                <Text size="xs" fw={600}>
                  {step.title}
                </Text>
                <Text size="xs" c="dimmed" mt={2}>
                  {step.text}
                </Text>
              </Box>
            ))}
          </SimpleGrid>

          <Tabs defaultValue="scoring" variant="pills" keepMounted={false}>
            <Tabs.List>
              <Tabs.Tab
                value="scoring"
                style={{
                  padding: '4px 8px',
                  fontSize: 'var(--mantine-font-size-xs)',
                }}
              >
                {t('Tabs.Scoring')}
              </Tabs.Tab>
              <Tabs.Tab
                value="buckets"
                style={{
                  padding: '4px 8px',
                  fontSize: 'var(--mantine-font-size-xs)',
                }}
              >
                {t('Tabs.Buckets')}
              </Tabs.Tab>
              <Tabs.Tab
                value="list"
                style={{
                  padding: '4px 8px',
                  fontSize: 'var(--mantine-font-size-xs)',
                }}
              >
                {t('Tabs.List')}
              </Tabs.Tab>
              <Tabs.Tab
                value="send"
                style={{
                  padding: '4px 8px',
                  fontSize: 'var(--mantine-font-size-xs)',
                }}
              >
                {t('Tabs.Send')}
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="scoring" pt={6}>
              <List size="xs" spacing={2}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
                  <List.Item key={index}>{t(`Rules.P${index}`)}</List.Item>
                ))}
              </List>
            </Tabs.Panel>

            <Tabs.Panel value="buckets" pt={6}>
              <Stack gap={4}>
                {bucketOrder.map((bucket) => (
                  <Group key={bucket} gap={6} wrap="nowrap" align="flex-start">
                    <Badge
                      size="xs"
                      variant="light"
                      w={92}
                      style={{
                        ...catBadgeStyle(bucketCatColor[bucket]),
                        flexShrink: 0,
                      }}
                    >
                      {tRoot(`Buckets.${bucket}`)}
                    </Badge>
                    <Text size="xs" c="dimmed">
                      {t(`Buckets.${bucket}`)}
                    </Text>
                  </Group>
                ))}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="list" pt={6}>
              <List size="xs" spacing={2}>
                {[1, 2, 3, 4, 5, 6].map((index) => (
                  <List.Item key={index}>{t(`List.P${index}`)}</List.Item>
                ))}
              </List>
            </Tabs.Panel>

            <Tabs.Panel value="send" pt={6}>
              <List size="xs" spacing={2}>
                {[1, 2, 3, 4, 5, 6].map((index) => (
                  <List.Item key={index}>{t(`Send.P${index}`)}</List.Item>
                ))}
              </List>
            </Tabs.Panel>
          </Tabs>
        </Stack>
      </Modal>
    </>
  )
}
