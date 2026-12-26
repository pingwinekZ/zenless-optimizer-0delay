import {
  Badge,
  Box,
  Button,
  Collapse,
  Divider,
  Group,
  List,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  ThemeIcon,
} from '@mantine/core'
import { IconBook, IconChevronDown } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TriageBucket } from './triage/engine'

const bucketColor: Record<TriageBucket, string> = {
  lock: 'teal',
  unlock: 'blue',
  discard: 'red',
  keep: 'gray',
  protected: 'orange',
}

const bucketOrder: readonly TriageBucket[] = [
  'lock',
  'unlock',
  'discard',
  'keep',
  'protected',
]

// Preference key: "first run" is derived from its absence. On the first mount
// we write the collapsed preference so returning users only see the compact
// banner unless they explicitly reopen the guide.
const GUIDE_STORAGE_KEY = 'zenless-optimizer:disc-triage-guide'

function readInitialGuideOpen() {
  try {
    if (typeof window === 'undefined') return true
    return window.localStorage.getItem(GUIDE_STORAGE_KEY) !== 'collapsed'
  } catch {
    return true
  }
}

function saveGuideOpen(open: boolean) {
  try {
    if (typeof window !== 'undefined')
      window.localStorage.setItem(
        GUIDE_STORAGE_KEY,
        open ? 'open' : 'collapsed'
      )
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
}

/**
 * Onboarding guide at the top of the Disc management accordion. Stays compact
 * on returning visits and expands into three workflow steps plus reference
 * tabs for scoring, buckets, list controls, and sending.
 */
export function TriageGuide() {
  const { t } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement.Guide',
  })
  const { t: tRoot } = useTranslation('discTab', {
    keyPrefix: 'DiscManagement',
  })
  const [open, setOpen] = useState(readInitialGuideOpen)

  useEffect(() => {
    try {
      if (
        typeof window !== 'undefined' &&
        window.localStorage.getItem(GUIDE_STORAGE_KEY) === null
      )
        saveGuideOpen(false)
    } catch {
      // Ignore unavailable storage.
    }
  }, [])

  const toggleOpen = () => {
    setOpen((current) => {
      const next = !current
      saveGuideOpen(next)
      return next
    })
  }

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
    <Box
      style={{
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-subtle)',
        background: 'var(--layer-1)',
      }}
    >
      <Group
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={8}
        style={{ padding: '8px 10px' }}
      >
        <Group gap={8} wrap="nowrap" style={{ flex: '1 1 280px', minWidth: 0 }}>
          <ThemeIcon size={28} radius="xl" variant="light" color="teal">
            <IconBook size={15} />
          </ThemeIcon>
          <Box style={{ minWidth: 0 }}>
            <Text size="sm" fw={600}>
              {t('Title')}
            </Text>
            <Text size="xs" c="dimmed">
              {t('Subtitle')}
            </Text>
          </Box>
        </Group>
        <Button
          size="xs"
          variant="subtle"
          aria-expanded={open}
          rightSection={
            <IconChevronDown
              size={14}
              style={{
                transform: open ? 'rotate(180deg)' : undefined,
                transition: 'transform 120ms ease',
              }}
            />
          }
          onClick={toggleOpen}
        >
          {open ? t('Hide') : t('Show')}
        </Button>
      </Group>

      <Collapse expanded={open} keepMounted={false}>
        <Divider />
        <Stack gap={10} p="xs">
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
                      color={bucketColor[bucket]}
                      variant="light"
                      w={92}
                      style={{ flexShrink: 0 }}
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
      </Collapse>
    </Box>
  )
}
