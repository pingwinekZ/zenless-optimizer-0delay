import {
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Group,
  Loader,
  Modal,
  NumberInput,
  Progress,
  ScrollArea,
  Stack,
  Text,
} from '@mantine/core'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  commandInstructionCount,
  commandJobCount,
  filterCommandsByDiscIds,
} from './commands'
import type { ManagerCommand } from './types'
import { appliedStatuses, type InstructionOutcome } from './types'
import { canSubmitJob, useManagerConnection } from './useManagerConnection'
import { useManagerJob } from './useManagerJob'

const statusColor: Record<string, string> = {
  success: 'teal',
  already_correct: 'blue',
  not_found: 'orange',
  ocr_error: 'red',
  ui_error: 'red',
  aborted: 'gray',
}

/**
 * Review, send and watch a set of ZZZManager jobs.
 *
 * Shared by the disc triage section and the optimizer's "Equip in game"
 * button; everything specific to what is being sent comes from `commands` and
 * `review`.
 */
export function SendJobModal({
  opened,
  onClose,
  port,
  onPortChange,
  commands,
  review,
  onApplied,
  warning,
  describeDisc,
  confirmLabel,
}: {
  opened: boolean
  onClose: () => void
  port: number
  onPortChange: (port: number) => void
  commands: readonly ManagerCommand[]
  review: ReactNode
  onApplied?: (outcomes: readonly InstructionOutcome[]) => void
  warning?: ReactNode
  describeDisc?: (discId: string) => string
  /** When set, the send button stays disabled until this is checked. */
  confirmLabel?: string
}) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { health, reachability, checking, refresh } = useManagerConnection(
    port,
    opened
  )
  const { state, run, reset, running } = useManagerJob(port)
  const [portDraft, setPortDraft] = useState(port)
  const [confirmed, setConfirmed] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => setPortDraft(port), [port])
  useEffect(() => {
    if (opened) {
      reset()
      setConfirmed(false)
      setCopied(false)
    }
  }, [opened, reset])

  const instructionCount = useMemo(
    () => commands.reduce((sum, c) => sum + commandInstructionCount(c), 0),
    [commands]
  )
  const jobs = useMemo(() => commandJobCount(commands), [commands])

  const ready = canSubmitJob(health) && instructionCount > 0
  const finished = state.phase === 'done' || state.phase === 'error'

  const summary = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const outcome of state.outcomes)
      counts[outcome.result.status] = (counts[outcome.result.status] ?? 0) + 1
    return counts
  }, [state.outcomes])

  const failures = useMemo(
    () =>
      state.outcomes.filter(
        (outcome) => !appliedStatuses.includes(outcome.result.status)
      ),
    [state.outcomes]
  )

  const handleApply = async () => {
    const outcomes = await run([...commands])
    if (outcomes?.length) onApplied?.(outcomes)
  }

  const handleRetryFailed = async () => {
    if (failures.length === 0) return
    const failedIds = new Set(failures.map((outcome) => outcome.discId))
    const retryCommands = filterCommandsByDiscIds(commands, failedIds)
    if (retryCommands.length === 0) return
    const outcomes = await run(retryCommands)
    if (outcomes?.length) onApplied?.(outcomes)
  }

  const handleCopyFailures = async () => {
    const lines = failures.map((outcome) => {
      const label = describeDisc
        ? `${describeDisc(outcome.discId)} (${outcome.discId})`
        : outcome.discId
      const message = outcome.result.message
        ? `: ${outcome.result.message}`
        : ''
      return `${label} — ${t(`Send.Status.${outcome.result.status}`)}${message}`
    })
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(true)
    } catch {
      // Clipboard permission can be denied; the list stays visible below.
    }
  }

  const connectionNode = (() => {
    if (checking && reachability === 'unknown')
      return (
        <Group gap={6}>
          <Loader size={12} />
          <Text size="xs" c="dimmed">
            {t('Connection.Checking')}
          </Text>
        </Group>
      )
    if (reachability === 'offline')
      return (
        <Badge color="red" variant="light">
          {t('Connection.Offline', { port })}
        </Badge>
      )
    if (reachability === 'blocked')
      return (
        <Badge color="orange" variant="light">
          {t('Connection.Blocked', { origin: window.location.origin })}
        </Badge>
      )
    if (!health) return null
    if (!health.enabled)
      return (
        <Badge color="orange" variant="light">
          {t('Connection.Paused')}
        </Badge>
      )
    if (!health.gameAlive)
      return (
        <Badge color="yellow" variant="light">
          {t('Connection.NoGame')}
        </Badge>
      )
    if (health.busy && state.phase !== 'running')
      return (
        <Badge color="blue" variant="light">
          {t('Connection.Busy')}
        </Badge>
      )
    return (
      <Badge color="teal" variant="light">
        {t('Connection.Connected')}
      </Badge>
    )
  })()

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('Send.Title')}
      size="lg"
      centered
      closeOnClickOutside={!running}
      closeOnEscape={!running}
      withCloseButton={!running}
    >
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          {connectionNode}
          <Group gap={6} align="center">
            <NumberInput
              value={portDraft}
              onChange={(value) =>
                setPortDraft(typeof value === 'number' ? value : portDraft)
              }
              onBlur={() => portDraft !== port && onPortChange(portDraft)}
              min={1}
              max={65535}
              size="xs"
              w={100}
              label={t('Connection.Port')}
            />
            <Button
              size="xs"
              variant="default"
              onClick={() => void refresh()}
              mt={18}
            >
              {t('Connection.Retry')}
            </Button>
          </Group>
        </Group>

        <Text size="sm" c="dimmed">
          {t('Send.Summary', { n: instructionCount, jobs })}
        </Text>

        {warning && (
          <Alert color="orange" variant="light">
            {warning}
          </Alert>
        )}

        <ScrollArea.Autosize mah={280}>
          <Box>{review}</Box>
        </ScrollArea.Autosize>

        {running && (
          <Stack gap={4}>
            <Text size="sm">
              {t('Send.Running', {
                batch: state.batch,
                batches: state.batches,
              })}
            </Text>
            {state.progress && (
              <Text size="xs" c="dimmed">
                {t('Send.Phase', {
                  label: state.progress.label,
                  completed: state.progress.completed,
                  total: state.progress.total,
                })}
              </Text>
            )}
            <Progress
              value={
                state.progress && state.progress.total > 0
                  ? (state.progress.completed / state.progress.total) * 100
                  : 0
              }
              animated
              size="sm"
            />
          </Stack>
        )}

        {finished && (
          <>
            <Divider />
            <Group gap="xs">
              <Text size="sm" fw={600}>
                {state.phase === 'error' ? t('Send.Failed') : t('Send.Done')}
              </Text>
              {Object.entries(summary).map(([status, count]) => (
                <Badge
                  key={status}
                  color={statusColor[status] ?? 'gray'}
                  variant="light"
                >
                  {t(`Send.Status.${status}`)} {count}
                </Badge>
              ))}
            </Group>
            {state.error && (
              <Alert color="red" variant="light">
                {state.error.message}
              </Alert>
            )}
            {failures.length > 0 && (
              <>
                <Group gap="xs">
                  <Button
                    size="xs"
                    variant="light"
                    loading={running}
                    onClick={() => void handleRetryFailed()}
                  >
                    {t('Send.RetryFailed', { n: failures.length })}
                  </Button>
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => void handleCopyFailures()}
                  >
                    {copied ? t('Send.Copied') : t('Send.CopyFailures')}
                  </Button>
                </Group>
                <ScrollArea.Autosize mah={160}>
                  <Stack gap={2}>
                    {failures.map((outcome) => (
                      <Text key={outcome.discId} size="xs">
                        <b>
                          {describeDisc
                            ? describeDisc(outcome.discId)
                            : outcome.discId}
                        </b>{' '}
                        — {t(`Send.Status.${outcome.result.status}`)}
                        {outcome.result.message
                          ? `: ${outcome.result.message}`
                          : ''}
                      </Text>
                    ))}
                  </Stack>
                </ScrollArea.Autosize>
              </>
            )}
          </>
        )}

        {confirmLabel && !finished && instructionCount > 0 && (
          <Checkbox
            size="xs"
            color="red"
            checked={confirmed}
            disabled={running}
            onChange={(event) => setConfirmed(event.currentTarget.checked)}
            label={confirmLabel}
          />
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={running}>
            {t('Send.Close')}
          </Button>
          <Button
            onClick={() => void handleApply()}
            loading={running}
            disabled={!ready || finished || (!!confirmLabel && !confirmed)}
          >
            {t('Send.Start')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
