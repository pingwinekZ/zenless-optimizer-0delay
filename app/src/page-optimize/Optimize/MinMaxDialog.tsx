import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Divider,
  Group,
  Loader,
  Modal,
  NumberInput,
  ScrollArea,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core'
import { IconRefresh, IconSparkles, IconX } from '@tabler/icons-react'
import { useDataEntryBase } from '@zenless-optimizer/common/database-ui'
import type {
  CharacterKey,
  DiscMainStatKey,
  DiscSetKey,
  PhaseKey,
} from '@zenless-optimizer/zzz/consts'
import { statKeyTextMap } from '@zenless-optimizer/zzz/consts'
import type {
  ICachedCharacter,
  OptConfig,
  OptFrame,
  Team,
} from '@zenless-optimizer/zzz/db'
import { targetTag } from '@zenless-optimizer/zzz/db'
import { useDatabaseContext } from '@zenless-optimizer/zzz/db-ui'
import { useZzzCalcContext } from '@zenless-optimizer/zzz/formula-ui'
import type { CapturedMaterials } from '@zenless-optimizer/zzz/schema'
import {
  CharacterName,
  DiscSetName,
  WengineName,
} from '@zenless-optimizer/zzz/ui'
import { useLiveImport } from '@zenless-optimizer/zzz/websocket/useLiveImport'
import type { TFunction } from 'i18next'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { postMinMax } from '../../discManager/client'
import {
  canSubmitJob,
  useManagerConnection,
} from '../../discManager/useManagerConnection'
import {
  getMergedEffectiveStats,
  getMergedMainStats,
  getMergedSubstatWeights,
} from '../../page-discs/scoring/statWeightUtils'
import { optTargetLabel } from '../Analysis/actionLabel'
import {
  fullUpgradeExp,
  type MaterialCost,
  type MaterialKey,
  materialKeys,
  zeroCost,
} from '../minMax/costs'
import {
  balancesFromCapturedMaterials,
  capsFromCapturedMaterials,
  equivalentFullUpgradeDiscs,
  PLATING_AGENT_EXP,
} from '../minMax/materials'
import { createMinMaxEvaluator } from '../minMax/optimizer'
import type { MinMaxAction, MinMaxPlan, MinMaxSetup } from '../minMax/planner'
import { planMinMax } from '../minMax/planner'
import {
  type MinMaxActionRecord,
  type MinMaxRunResult,
  type MinMaxStopReason,
  runMinMaxLoop,
} from '../minMax/runLoop'

type MinMaxDialogProps = {
  opened: boolean
  onClose: () => void
  characterKey: CharacterKey
  character: ICachedCharacter
  team: Team
  target: OptFrame['tag']
  optConfig: OptConfig
  hasTarget: boolean
  useTheoreticalMax: boolean
}

/** Snapshot of the run-defining inputs, frozen when Start is pressed. */
type FrozenSummary = {
  characterKey: CharacterKey
  wengineKey: ICachedCharacter['wengineKey']
  teamKeys: CharacterKey[]
  targetLabel: string
  setFilter2: DiscSetKey[]
  setFilter4: DiscSetKey[]
  slotMainStats: {
    '4': DiscMainStatKey[]
    '5': DiscMainStatKey[]
    '6': DiscMainStatKey[]
  }
  statFilters: OptConfig['statFilters']
  allowOtherCharacters: boolean
  useCharacterPriority: boolean
  fastUpgradeTo12: boolean
}

function balancesFromSettings(settings: {
  minMaxBalances: MaterialCost
}): MaterialCost {
  return { ...zeroCost(), ...settings.minMaxBalances }
}

function materialLabel(t: TFunction, key: MaterialKey) {
  return t(`materials.${key}`)
}

function CapturedMaterialsSummary({
  materials,
  t,
}: {
  materials?: CapturedMaterials
  t: TFunction
}) {
  if (!materials)
    return (
      <Text size="xs" c="dimmed">
        {t('materials.notReported')}
      </Text>
    )
  const parts: string[] = []
  if (materials.dennies !== undefined)
    parts.push(
      t('materials.capturedDennies', {
        amount: materials.dennies.toLocaleString(),
      })
    )
  const platingKeys = Object.keys(
    PLATING_AGENT_EXP
  ) as (keyof typeof PLATING_AGENT_EXP)[]
  if (platingKeys.some((key) => materials[key] !== undefined)) {
    const molded = materials.moldedPlatingAgent ?? 0
    const crystallized = materials.crystallizedPlatingAgent ?? 0
    const ether = materials.etherPlatingAgent ?? 0
    const exp =
      molded * PLATING_AGENT_EXP.moldedPlatingAgent +
      crystallized * PLATING_AGENT_EXP.crystallizedPlatingAgent +
      ether * PLATING_AGENT_EXP.etherPlatingAgent
    parts.push(
      t('materials.capturedPlating', {
        molded: molded.toLocaleString(),
        crystallized: crystallized.toLocaleString(),
        ether: ether.toLocaleString(),
        exp: exp.toLocaleString(),
      })
    )
  }
  if (materials.hifiMasterCopy !== undefined)
    parts.push(
      t('materials.capturedHifi', {
        amount: materials.hifiMasterCopy.toLocaleString(),
      })
    )
  return (
    <Text size="xs" c="dimmed">
      {parts.length > 0
        ? t('materials.capturedSummary', { summary: parts.join(' · ') })
        : t('materials.notReported')}
    </Text>
  )
}

function CostText({ cost, t }: { cost: MaterialCost; t: TFunction }) {
  const parts = materialKeys
    .filter((key) => cost[key] > 0)
    .map((key) => `${materialLabel(t, key)} ${cost[key].toLocaleString()}`)
  return (
    <Text size="xs" c="dimmed">
      {parts.length > 0 ? parts.join(' · ') : t('cost.free')}
    </Text>
  )
}

function actionLabel(action: MinMaxAction, t: TFunction) {
  if (action.kind === 'tune') {
    return action.blueprint.targetSlotKey
      ? t('action.tuneSlot', {
          set: action.blueprint.setKey,
          slot: action.blueprint.targetSlotKey,
        })
      : t('action.tuneRandom', { set: action.blueprint.setKey })
  }
  if (action.kind === 'equip') {
    return t('action.equip', {
      set: action.disc.setKey,
      slot: action.slotKey,
      uid: action.uid,
      level: action.disc.level,
    })
  }
  return t('action.upgrade', {
    set: action.disc.setKey,
    slot: action.slotKey,
    uid: action.uid,
    level: action.targetLevel,
  })
}

export function MinMaxDialog({
  opened,
  onClose,
  characterKey,
  character,
  team,
  target,
  optConfig,
  hasTarget,
  useTheoreticalMax,
}: MinMaxDialogProps) {
  const { t } = useTranslation('page_optimize', { keyPrefix: 'minMax' })
  const { database } = useDatabaseContext()
  const calc = useZzzCalcContext()
  const live = useLiveImport()
  const settings = useDataEntryBase(database.discTriage)
  const displayCharacter = useDataEntryBase(database.displayCharacter)
  const customSortOrder = displayCharacter.customSortOrder
  const { health, reachability, checking, refresh } = useManagerConnection(
    settings.port,
    opened && !useTheoreticalMax
  )
  const liveRef = useRef(live)
  liveRef.current = live
  const databaseRef = useRef(database)
  databaseRef.current = database

  const liveSnapshot = live.lastImport
  const caps = useMemo(
    () => capsFromCapturedMaterials(liveSnapshot?.materials),
    [liveSnapshot?.materials]
  )
  const capsSignature = materialKeys
    .map((key) => `${key}:${caps[key] ?? ''}`)
    .join('|')

  const [balances, setBalances] = useState<MaterialCost>(() =>
    balancesFromCapturedMaterials(
      liveSnapshot?.materials,
      balancesFromSettings(settings)
    )
  )
  const [allowOther, setAllowOther] = useState(
    settings.minMaxAllowOtherCharacters
  )
  const [useCharacterPriority, setUseCharacterPriority] = useState(
    settings.minMaxUseCharacterPriority
  )
  const [fastUpgrade, setFastUpgrade] = useState(settings.minMaxFastUpgradeTo12)
  const [confirmed, setConfirmed] = useState(false)
  const [phase, setPhase] = useState<'setup' | 'running' | 'finished'>('setup')
  const [stopRequested, setStopRequested] = useState(false)
  const [plan, setPlan] = useState<MinMaxPlan | undefined>()
  const [activeAction, setActiveAction] = useState<MinMaxAction | null>(null)
  const [progressText, setProgressText] = useState<string | null>(null)
  const [records, setRecords] = useState<MinMaxActionRecord[]>([])
  const [result, setResult] = useState<MinMaxRunResult | null>(null)
  const [unexpectedError, setUnexpectedError] = useState<string | null>(null)
  const [frozenSummary, setFrozenSummary] = useState<FrozenSummary | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const editedBalanceKeysRef = useRef<Set<MaterialKey>>(new Set())
  const lastCapsSignatureRef = useRef('')

  const targetLabel = useMemo(
    () => (target ? optTargetLabel(targetTag(target)) : t('frozen.none')),
    [target, t]
  )
  const currentSummary = useMemo<FrozenSummary>(
    () => ({
      characterKey,
      wengineKey: character.wengineKey || '',
      teamKeys: team.teammates.map((teammate) => teammate.characterKey),
      targetLabel,
      setFilter2: [...optConfig.setFilter2],
      setFilter4: [...optConfig.setFilter4],
      slotMainStats: {
        '4': [...(optConfig.slot4 ?? [])],
        '5': [...(optConfig.slot5 ?? [])],
        '6': [...(optConfig.slot6 ?? [])],
      },
      statFilters: (optConfig.statFilters ?? [])
        .filter((filter) => !filter.disabled)
        .map((filter) => structuredClone(filter)),
      allowOtherCharacters: allowOther,
      useCharacterPriority: useCharacterPriority,
      fastUpgradeTo12: fastUpgrade,
    }),
    [
      characterKey,
      character.wengineKey,
      team.teammates,
      targetLabel,
      optConfig.setFilter2,
      optConfig.setFilter4,
      optConfig.slot4,
      optConfig.slot5,
      optConfig.slot6,
      optConfig.statFilters,
      allowOther,
      useCharacterPriority,
      fastUpgrade,
    ]
  )
  const displayedSummary =
    phase === 'setup' || !frozenSummary ? currentSummary : frozenSummary

  // Reset local form state only when the dialog opens/closes so persisted
  // settings writes during a run do not clobber active inputs.
  useEffect(() => {
    if (!opened) return
    editedBalanceKeysRef.current = new Set()
    lastCapsSignatureRef.current = ''
    setBalances(
      balancesFromCapturedMaterials(
        liveRef.current.lastImport?.materials,
        balancesFromSettings(settings)
      )
    )
    setAllowOther(settings.minMaxAllowOtherCharacters)
    setUseCharacterPriority(settings.minMaxUseCharacterPriority)
    setFastUpgrade(settings.minMaxFastUpgradeTo12)
    setConfirmed(false)
    setPhase('setup')
    setStopRequested(false)
    setPlan(undefined)
    setActiveAction(null)
    setProgressText(null)
    setRecords([])
    setResult(null)
    setUnexpectedError(null)
    setFrozenSummary(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened])

  useEffect(() => {
    if (opened) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened])

  // Track live-captured material caps while in setup: untouched fields default
  // to the captured amount, edited fields are only clamped down to the cap.
  // Never runs during a run so active balances are not clobbered.
  useEffect(() => {
    if (!opened || phase !== 'setup') return
    if (capsSignature === lastCapsSignatureRef.current) return
    lastCapsSignatureRef.current = capsSignature
    setBalances((prev) => {
      const next = { ...prev }
      let changed = false
      for (const key of materialKeys) {
        const cap = caps[key]
        if (cap === undefined) continue
        const value = editedBalanceKeysRef.current.has(key)
          ? Math.min(prev[key], cap)
          : cap
        if (value !== prev[key]) {
          next[key] = value
          changed = true
        }
      }
      return changed ? next : prev
    })
    setConfirmed(false)
  }, [opened, phase, capsSignature, caps])

  const setup = useMemo<MinMaxSetup>(
    () => ({
      characterKey,
      allowOtherCharacters: allowOther,
      useCharacterPriority: useCharacterPriority,
      customSortOrder: [...customSortOrder],
      fastUpgradeTo12: fastUpgrade,
      // Advanced Tuning stays hidden and disabled; persisted fields remain.
      tuningEnabled: false,
      weakSlotTargeting: false,
      slotMainStats: {
        '4': [...(optConfig.slot4 ?? [])],
        '5': [...(optConfig.slot5 ?? [])],
        '6': [...(optConfig.slot6 ?? [])],
      },
      setFilter2: [...optConfig.setFilter2],
      setFilter4: [...optConfig.setFilter4],
      statFilters: (optConfig.statFilters ?? [])
        .filter((filter) => !filter.disabled)
        .map((filter) => structuredClone(filter)),
      wengineKey: character.wengineKey || '',
      maxBuildsToShow: optConfig.maxBuildsToShow,
      effectiveStats: getMergedEffectiveStats(characterKey, database),
      weights: getMergedSubstatWeights(characterKey, database),
      preferredMainStats: getMergedMainStats(characterKey, database),
    }),
    [
      characterKey,
      allowOther,
      useCharacterPriority,
      customSortOrder,
      fastUpgrade,
      optConfig.slot4,
      optConfig.slot5,
      optConfig.slot6,
      optConfig.setFilter2,
      optConfig.setFilter4,
      optConfig.statFilters,
      optConfig.maxBuildsToShow,
      character.wengineKey,
      database,
    ]
  )

  const liveReady =
    live.status === 'connected' &&
    !!liveSnapshot &&
    liveSnapshot.hasUids === true

  const evaluator = useMemo(() => {
    if (!calc || !target) return undefined
    return createMinMaxEvaluator({
      calc,
      team,
      target,
      wenginePhase: character.wenginePhase as PhaseKey,
    })
  }, [calc, team, target, character.wenginePhase])

  const [previewPlan, setPreviewPlan] = useState<MinMaxPlan | undefined>()
  useEffect(() => {
    if (
      !opened ||
      phase !== 'setup' ||
      !liveReady ||
      !liveSnapshot ||
      !evaluator
    ) {
      setPreviewPlan(undefined)
      return
    }
    let cancelled = false
    const controller = new AbortController()
    const timer = setTimeout(() => {
      planMinMax({
        setup,
        discs: liveSnapshot.discs,
        balances,
        evaluate: evaluator,
        slotCursor: '1',
        signal: controller.signal,
      })
        .then((next) => {
          if (!cancelled) setPreviewPlan(next)
        })
        .catch(() => {
          if (!cancelled) setPreviewPlan(undefined)
        })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [opened, phase, liveReady, liveSnapshot, setup, balances, evaluator])

  const displayedPlan = phase === 'setup' ? previewPlan : plan

  const managerReady = canSubmitJob(health)
  const theoreticalBlocked = useTheoreticalMax
  const canStart =
    phase === 'setup' &&
    !theoreticalBlocked &&
    hasTarget &&
    !!calc &&
    liveReady &&
    managerReady &&
    confirmed &&
    !!liveSnapshot

  const persistSettings = (
    nextBalances: MaterialCost = balances,
    nextAllow: boolean = allowOther,
    nextFast: boolean = fastUpgrade,
    nextUsePriority: boolean = useCharacterPriority
  ) => {
    // Live-import snapshots replace the active database object's storage, so
    // always write through the latest database seen by this dialog.
    // Dormant tuning fields are intentionally not written here so their
    // persisted values survive unchanged.
    databaseRef.current.discTriage.set({
      minMaxBalances: nextBalances,
      minMaxAllowOtherCharacters: nextAllow,
      minMaxFastUpgradeTo12: nextFast,
      minMaxUseCharacterPriority: nextUsePriority,
    })
  }

  // Persist the final balances once the run has rendered with the active
  // database, including when a snapshot swap happened right before the run
  // ended (the async closure may still hold the previous database object).
  useEffect(() => {
    if (!opened || phase !== 'finished') return
    persistSettings()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, phase, database])

  const handleClose = () => {
    if (phase === 'running') return
    persistSettings()
    onClose()
  }

  const handleStop = () => {
    setStopRequested(true)
    abortRef.current?.abort()
  }

  const handleStart = async () => {
    if (!canStart || !liveSnapshot || !calc || !target) return
    const startBalances = { ...balances }
    const frozenSetup = setup
    const startSnapshot = liveSnapshot
    const frozenEvaluator = createMinMaxEvaluator({
      calc,
      team,
      target,
      wenginePhase: character.wenginePhase as PhaseKey,
    })
    const controller = new AbortController()
    abortRef.current = controller
    setFrozenSummary(currentSummary)
    setPhase('running')
    setStopRequested(false)
    setRecords([])
    setResult(null)
    setUnexpectedError(null)
    setActiveAction(null)
    setProgressText(null)
    setPlan(previewPlan)
    persistSettings(
      startBalances,
      allowOther,
      fastUpgrade,
      useCharacterPriority
    )
    const managerPort = settings.port

    try {
      await postMinMax(managerPort, true).catch(() => {})
      const runResult = await runMinMaxLoop({
        setup: frozenSetup,
        balances: startBalances,
        initialSnapshot: startSnapshot,
        evaluate: frozenEvaluator,
        port: managerPort,
        signal: controller.signal,
        waitForSnapshot: live.waitForSnapshot,
        isLiveUsable: () => {
          const current = liveRef.current
          return (
            current.status === 'connected' &&
            current.lastImport?.hasUids === true
          )
        },
        getLatestSnapshot: () => liveRef.current.lastImport,
        callbacks: {
          onPlan: (nextPlan, _snapshot, nextBalances) => {
            setPlan(nextPlan)
            setBalances(nextBalances)
          },
          onActionStart: (action) => {
            setActiveAction(action)
            setProgressText(null)
          },
          onProgress: (_action, progress) => {
            setProgressText(
              `${progress.label} ${progress.completed}/${progress.total}`
            )
          },
          onRecord: (record) => {
            setRecords((prev) => [...prev, record])
            setActiveAction(null)
            setProgressText(null)
          },
        },
      })
      setResult(runResult)
      setPlan(runResult.plan ?? previewPlan)
      setBalances(runResult.balances)
      persistSettings(
        runResult.balances,
        allowOther,
        fastUpgrade,
        useCharacterPriority
      )
      setPhase('finished')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setUnexpectedError(message)
      setPhase('finished')
    } finally {
      await postMinMax(managerPort, false).catch(() => {})
      abortRef.current = null
      setActiveAction(null)
      setProgressText(null)
    }
  }

  const updateBalance = (key: MaterialKey, value: number) => {
    editedBalanceKeysRef.current.add(key)
    const cap = caps[key]
    const nextValue = Math.max(0, value || 0)
    setBalances((prev) => ({
      ...prev,
      [key]: cap !== undefined ? Math.min(nextValue, cap) : nextValue,
    }))
    setConfirmed(false)
  }

  const handleToggleOther = (value: boolean) => {
    setAllowOther(value)
    setConfirmed(false)
  }

  const handleToggleCharacterPriority = (value: boolean) => {
    setUseCharacterPriority(value)
    setConfirmed(false)
  }

  const handleToggleFastUpgrade = (value: boolean) => {
    setFastUpgrade(value)
    setConfirmed(false)
  }

  const stopReasonKey: Record<MinMaxStopReason, string> = {
    done: 'done',
    'budget-exhausted': 'budgetExhausted',
    'user-stop': 'userStop',
    'live-unusable': 'liveUnusable',
    unconfirmed: 'unconfirmed',
    'ambiguous-tune': 'ambiguousTune',
    'optimizer-error': 'optimizerError',
    'manager-error': 'managerError',
    'action-failed': 'actionFailed',
    'state-mismatch': 'stateMismatch',
    'budget-mismatch': 'budgetMismatch',
  }

  const stopReasonLabel = (reason: MinMaxStopReason) =>
    t(`stop.${stopReasonKey[reason]}.label`)

  const stopReasonDetail = (reason: MinMaxStopReason) =>
    t(`stop.${stopReasonKey[reason]}.detail`)

  const liveColor =
    live.status === 'connected'
      ? live.lastImport?.hasUids
        ? 'teal'
        : 'orange'
      : live.status === 'connecting'
        ? 'yellow'
        : 'gray'

  const liveStatusLabel =
    live.status === 'connected'
      ? live.lastImport
        ? live.lastImport.hasUids
          ? t('live.connectedWithUids')
          : t('live.connectedNoUids')
        : t('live.waitingSnapshot')
      : live.status === 'connecting'
        ? t('live.connecting')
        : t('live.disabled')

  const managerStatus = (() => {
    if (checking && !health)
      return (
        <Group gap={6}>
          <Loader size={12} />
          <Text size="xs" c="dimmed">
            {t('manager.checking')}
          </Text>
        </Group>
      )
    if (reachability === 'offline')
      return (
        <Badge color="red" variant="light">
          {t('manager.offline', { port: settings.port })}
        </Badge>
      )
    if (reachability === 'blocked')
      return (
        <Badge color="orange" variant="light">
          {t('manager.blocked')}
        </Badge>
      )
    if (!health) return null
    if (health.status !== 'ok')
      return (
        <Badge color="orange" variant="light">
          {t('manager.notReady')}
        </Badge>
      )
    if (!health.enabled)
      return (
        <Badge color="orange" variant="light">
          {t('manager.paused')}
        </Badge>
      )
    if (!health.gameAlive)
      return (
        <Badge color="yellow" variant="light">
          {t('manager.noGame')}
        </Badge>
      )
    if (health.busy)
      return (
        <Badge color="yellow" variant="light">
          {t('manager.busy')}
        </Badge>
      )
    return (
      <Badge color="teal" variant="light">
        {t('manager.ready')}
      </Badge>
    )
  })()

  const blockingReason = theoreticalBlocked
    ? t('blocked.theoretical')
    : !hasTarget
      ? t('blocked.noTarget')
      : !calc
        ? t('blocked.noCalc')
        : !liveReady
          ? live.status !== 'connected'
            ? t('blocked.liveNotConnected')
            : !liveSnapshot
              ? t('blocked.liveNoSnapshot')
              : t('blocked.liveNoUids')
          : !managerReady
            ? t('blocked.managerNotReady')
            : !confirmed
              ? t('blocked.confirmBudget')
              : null

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      title={
        <Group gap={8}>
          <IconSparkles size={18} />
          <Title order={4}>{t('title')}</Title>
        </Group>
      }
      size="xl"
      centered
      closeOnClickOutside={phase !== 'running'}
      closeOnEscape={phase !== 'running'}
      withCloseButton={phase !== 'running'}
      scrollAreaComponent={ScrollArea.Autosize}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t('description')}
        </Text>

        {theoreticalBlocked && (
          <Alert color="orange" variant="light">
            {t('blocked.theoretical')}
          </Alert>
        )}

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          {/* Frozen setup summary */}
          <Stack gap={4}>
            <Text fw={600} size="sm">
              {t('frozen.title')}
            </Text>
            <Text size="xs">
              {t('frozen.character')}:{' '}
              <CharacterName characterKey={displayedSummary.characterKey} />
            </Text>
            <Text size="xs">
              {t('frozen.wengine')}:{' '}
              {displayedSummary.wengineKey ? (
                <WengineName wKey={displayedSummary.wengineKey} />
              ) : (
                t('frozen.none')
              )}
            </Text>
            <Text size="xs">
              {t('frozen.team')}:{' '}
              {displayedSummary.teamKeys.length > 0
                ? displayedSummary.teamKeys.map((key) => (
                    <Badge key={key} size="xs" variant="light" mr={4}>
                      <CharacterName characterKey={key} />
                    </Badge>
                  ))
                : t('frozen.none')}
            </Text>
            <Text size="xs">
              {t('frozen.target')}: {displayedSummary.targetLabel}
            </Text>
            <Text size="xs">
              {t('frozen.setFilters')}:{' '}
              {displayedSummary.setFilter2.length +
                displayedSummary.setFilter4.length >
              0
                ? [
                    ...new Set([
                      ...displayedSummary.setFilter2,
                      ...displayedSummary.setFilter4,
                    ]),
                  ].map((setKey) => (
                    <Badge key={setKey} size="xs" variant="light" mr={4}>
                      <DiscSetName setKey={setKey} />
                    </Badge>
                  ))
                : t('frozen.none')}
            </Text>
            <Text size="xs">
              {t('frozen.slotFilters')}:{' '}
              {(['4', '5', '6'] as const)
                .filter(
                  (slot) => displayedSummary.slotMainStats[slot].length > 0
                )
                .map((slot) => (
                  <Badge key={slot} size="xs" variant="light" mr={4}>
                    {slot}:{' '}
                    {displayedSummary.slotMainStats[slot]
                      .map((key) => statKeyTextMap[key] ?? key)
                      .join(', ')}
                  </Badge>
                ))}
              {(['4', '5', '6'] as const).every(
                (slot) => displayedSummary.slotMainStats[slot].length === 0
              ) && t('frozen.none')}
            </Text>
            <Text size="xs">
              {t('frozen.statFilters')}:{' '}
              {displayedSummary.statFilters.length > 0
                ? displayedSummary.statFilters.map((filter, index) => (
                    <Badge
                      key={`${filter.tag.q}-${filter.tag.qt ?? ''}-${filter.isMax}-${index}`}
                      size="xs"
                      variant="light"
                      mr={4}
                    >
                      {statKeyTextMap[filter.tag.q] ?? filter.tag.q}{' '}
                      {filter.isMax ? '≤' : '≥'} {filter.value}
                    </Badge>
                  ))
                : t('frozen.none')}
            </Text>
            <Text size="xs">
              {t('frozen.allowOther')}:{' '}
              {displayedSummary.allowOtherCharacters
                ? t('frozen.on')
                : t('frozen.off')}
            </Text>
            <Text size="xs">
              {t('frozen.characterPriority')}:{' '}
              {displayedSummary.useCharacterPriority
                ? t('frozen.on')
                : t('frozen.off')}
            </Text>
            <Text size="xs">
              {t('frozen.fastUpgrade')}:{' '}
              {displayedSummary.fastUpgradeTo12
                ? t('frozen.on')
                : t('frozen.off')}
            </Text>
            <Text size="xs" c="dimmed">
              {t('frozen.levelFilterIgnored')}
            </Text>
          </Stack>

          {/* Live capture + manager status */}
          <Stack gap={6}>
            <Text fw={600} size="sm">
              {t('requirements.title')}
            </Text>
            <Group justify="space-between" gap={6}>
              <Group gap={6}>
                <Badge color={liveColor} variant="light">
                  {liveStatusLabel}
                </Badge>
                {live.lastImport && (
                  <Text size="xs" c="dimmed">
                    {t('live.snapshotInfo', {
                      revision: live.lastImport.revision,
                      discs: live.lastImport.dbTotal,
                    })}
                  </Text>
                )}
              </Group>
              {!live.enabled && (
                <Button
                  size="compact-xs"
                  variant="light"
                  onClick={() => live.setEnabled(true)}
                >
                  {t('live.enable')}
                </Button>
              )}
            </Group>
            {live.lastImport && !live.lastImport.hasUids && (
              <Text size="xs" c="orange">
                {t('live.noUidsDetail')}
              </Text>
            )}
            {live.lastError && (
              <Text size="xs" c="red">
                {t('live.error', { message: live.lastError })}
              </Text>
            )}
            <Divider my={2} />
            <Group gap={8} wrap="wrap">
              <NumberInput
                size="xs"
                w={110}
                label={t('manager.port')}
                value={settings.port}
                min={1}
                max={65535}
                allowDecimal={false}
                disabled={phase === 'running'}
                onChange={(value) => {
                  const port = typeof value === 'number' ? value : Number(value)
                  if (Number.isInteger(port) && port > 0 && port <= 65535)
                    database.discTriage.set({ port })
                }}
              />
              <Button
                size="xs"
                variant="default"
                mt={18}
                leftSection={<IconRefresh size={14} />}
                loading={checking}
                onClick={() => void refresh()}
              >
                {t('manager.refresh')}
              </Button>
              <Group mt={18}>{managerStatus}</Group>
            </Group>
          </Stack>
        </SimpleGrid>

        <Divider />

        {/* Material balances */}
        <Stack gap={6}>
          <Text fw={600} size="sm">
            {t('balances.title')}
          </Text>
          <CapturedMaterialsSummary materials={liveSnapshot?.materials} t={t} />
          <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="xs">
            {materialKeys.map((key) => {
              const cap = caps[key]
              return (
                <NumberInput
                  key={key}
                  size="xs"
                  label={materialLabel(t, key)}
                  min={0}
                  step={key === 'credits' || key === 'discExp' ? 1000 : 1}
                  thousandSeparator=","
                  value={balances[key]}
                  disabled={phase !== 'setup'}
                  clampBehavior="blur"
                  {...(cap !== undefined
                    ? {
                        max: cap,
                        description: t('materials.capturedMax', {
                          amount: cap.toLocaleString(),
                        }),
                      }
                    : {})}
                  onChange={(value) =>
                    updateBalance(
                      key,
                      typeof value === 'number' ? value : Number(value)
                    )
                  }
                />
              )
            })}
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            {t('materials.discExpEquivalent', {
              exp: balances.discExp.toLocaleString(),
              discs: equivalentFullUpgradeDiscs(
                balances.discExp,
                'S'
              ).toLocaleString(undefined, { maximumFractionDigits: 1 }),
              fullCost: fullUpgradeExp('S').toLocaleString(),
            })}
          </Text>
          <Text size="xs" c="dimmed">
            {t('materials.capHint')}
          </Text>
          <Group gap="lg" mt={4}>
            <Checkbox
              size="xs"
              label={t('options.allowOtherCharacters')}
              checked={allowOther}
              disabled={phase !== 'setup'}
              onChange={(e) => handleToggleOther(e.currentTarget.checked)}
            />
            {allowOther && (
              <Checkbox
                size="xs"
                label={t('options.useCharacterPriority')}
                checked={useCharacterPriority}
                disabled={phase !== 'setup'}
                onChange={(e) =>
                  handleToggleCharacterPriority(e.currentTarget.checked)
                }
              />
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {t('options.allowOtherHint')}
          </Text>
          {allowOther && (
            <Text size="xs" c="dimmed">
              {t('options.useCharacterPriorityHint')}
            </Text>
          )}
          <Group gap="lg" mt={4}>
            <Checkbox
              size="xs"
              label={t('options.fastUpgradeTo12')}
              checked={fastUpgrade}
              disabled={phase !== 'setup'}
              onChange={(e) => handleToggleFastUpgrade(e.currentTarget.checked)}
            />
          </Group>
          <Text size="xs" c="dimmed">
            {t('options.fastUpgradeHint')}
          </Text>
        </Stack>

        <Divider />

        {/* Plan preview / active plan */}
        <Stack gap={6}>
          <Group justify="space-between">
            <Text fw={600} size="sm">
              {phase === 'setup'
                ? t('plan.previewTitle')
                : t('plan.currentTitle')}
            </Text>
            {displayedPlan && (
              <Group gap={6}>
                <Badge size="xs" variant="light">
                  {t('plan.ceiling', {
                    ceiling: displayedPlan.ceilingScore.toFixed(1),
                    base: displayedPlan.baseScore.toFixed(1),
                  })}
                </Badge>
                <Text size="xs" c="dimmed">
                  {t('plan.tableVersion', {
                    version: displayedPlan.costTableVersion,
                  })}
                </Text>
              </Group>
            )}
          </Group>
          <Alert color="blue" variant="light" py={6}>
            <Text size="xs">{t('plan.optimisticNotice')}</Text>
          </Alert>
          {!liveReady && phase === 'setup' && (
            <Text size="xs" c="dimmed">
              {t('plan.waitingLive')}
            </Text>
          )}
          {displayedPlan && (
            <>
              <Stack gap={4}>
                {displayedPlan.slots.map((slot) => {
                  const disc = slot.source.disc
                  return (
                    <Group
                      key={slot.slotKey}
                      gap={8}
                      wrap="nowrap"
                      align="flex-start"
                    >
                      <Badge size="xs" variant="light" w={30}>
                        {slot.slotKey}
                      </Badge>
                      <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                        <Text size="xs" fw={500} truncate>
                          {slot.source.kind === 'tune'
                            ? t('plan.newTune')
                            : `${disc.rarity}${disc.slotKey} +${disc.level}`}{' '}
                          · <DiscSetName setKey={disc.setKey} /> ·{' '}
                          {statKeyTextMap[disc.mainStatKey] ?? disc.mainStatKey}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {t('plan.targetLevel', {
                            from: slot.currentLevel,
                            to: slot.targetLevel,
                          })}
                        </Text>
                        <CostText cost={slot.cost} t={t} />
                      </Stack>
                    </Group>
                  )
                })}
                {displayedPlan.slots.length === 0 && (
                  <Text size="xs" c="dimmed">
                    {t('plan.empty')}
                  </Text>
                )}
              </Stack>
              <Group justify="space-between" mt={4}>
                <Text size="sm" fw={500}>
                  {t('plan.totalCost')}
                </Text>
                <CostText cost={displayedPlan.totalCost} t={t} />
              </Group>
              {displayedPlan.warnings.length > 0 && (
                <Stack gap={2}>
                  {displayedPlan.warnings.map((warning) => (
                    <Text key={warning} size="xs" c="orange">
                      {warning}
                    </Text>
                  ))}
                </Stack>
              )}
            </>
          )}
        </Stack>

        <Divider />

        {/* Run controls and progress */}
        <Stack gap={6}>
          {phase === 'setup' && (
            <>
              <Checkbox
                size="xs"
                label={t('confirm.label')}
                checked={confirmed}
                onChange={(e) => setConfirmed(e.currentTarget.checked)}
              />
              <Text size="xs" c="dimmed">
                {t('confirm.hint')}
              </Text>
              {blockingReason && (
                <Text size="xs" c="orange">
                  {blockingReason}
                </Text>
              )}
              <Group justify="flex-end" gap="xs">
                <Button variant="default" onClick={handleClose}>
                  {t('buttons.close')}
                </Button>
                <Button
                  leftSection={<IconSparkles size={16} />}
                  onClick={() => void handleStart()}
                  disabled={!canStart}
                >
                  {t('buttons.start')}
                </Button>
              </Group>
            </>
          )}

          {phase === 'running' && (
            <Stack gap={6}>
              <Group justify="space-between">
                <Group gap={8}>
                  <Loader size="sm" />
                  <Text size="sm" fw={500}>
                    {stopRequested ? t('run.stopping') : t('run.running')}
                  </Text>
                </Group>
                <Button
                  size="xs"
                  color="red"
                  variant="light"
                  leftSection={<IconX size={14} />}
                  disabled={stopRequested}
                  onClick={handleStop}
                >
                  {t('buttons.stop')}
                </Button>
              </Group>
              {activeAction && (
                <Text size="xs">
                  {t('run.currentAction')}: {actionLabel(activeAction, t)}
                </Text>
              )}
              {progressText && (
                <Text size="xs" c="dimmed">
                  {progressText}
                </Text>
              )}
            </Stack>
          )}

          {phase === 'finished' && (
            <Stack gap={6}>
              {unexpectedError ? (
                <Alert color="red" variant="light">
                  {t('run.unexpectedError', { message: unexpectedError })}
                </Alert>
              ) : (
                result && (
                  <Alert
                    color={
                      result.reason === 'done'
                        ? 'teal'
                        : result.reason === 'budget-exhausted' ||
                            result.reason === 'user-stop'
                          ? 'blue'
                          : 'orange'
                    }
                    variant="light"
                    title={stopReasonLabel(result.reason)}
                  >
                    <Text size="xs">
                      {result.message ?? stopReasonDetail(result.reason)}
                    </Text>
                  </Alert>
                )
              )}
              <Group justify="space-between">
                <Text size="xs" c="dimmed">
                  {t('run.remainingBalances')}
                </Text>
                <CostText cost={balances} t={t} />
              </Group>
              <Group justify="space-between">
                <Text size="xs" c="dimmed">
                  {t('run.spentBalances')}
                </Text>
                <CostText cost={result?.spent ?? zeroCost()} t={t} />
              </Group>
              <Group justify="flex-end" gap="xs">
                <Button variant="default" onClick={handleClose}>
                  {t('buttons.close')}
                </Button>
                <Button
                  variant="light"
                  onClick={() => {
                    setPhase('setup')
                    setRecords([])
                    setResult(null)
                    setUnexpectedError(null)
                    setPlan(undefined)
                    setActiveAction(null)
                    setProgressText(null)
                    setConfirmed(false)
                    setFrozenSummary(null)
                  }}
                >
                  {t('buttons.backToSetup')}
                </Button>
              </Group>
            </Stack>
          )}
        </Stack>

        {/* Action log */}
        {(records.length > 0 || phase !== 'setup') && (
          <>
            <Divider />
            <Stack gap={4}>
              <Text fw={600} size="sm">
                {t('log.title')}
              </Text>
              {records.length === 0 && (
                <Text size="xs" c="dimmed">
                  {t('log.empty')}
                </Text>
              )}
              {records.map((record) => (
                <Stack key={`${record.seq}-${record.action.id}`} gap={0}>
                  <Group gap={6} wrap="nowrap" align="flex-start">
                    <Badge
                      size="xs"
                      color={
                        record.status === 'confirmed'
                          ? 'teal'
                          : record.status === 'failed'
                            ? 'red'
                            : 'orange'
                      }
                      variant="light"
                    >
                      {t(`log.status.${record.status}`)}
                    </Badge>
                    <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                      <Text size="xs">
                        {record.seq + 1}. {actionLabel(record.action, t)}
                      </Text>
                      {record.status === 'confirmed' && (
                        <CostText cost={record.spent} t={t} />
                      )}
                      {record.message && (
                        <Text size="xs" c="dimmed">
                          {record.message}
                        </Text>
                      )}
                    </Stack>
                  </Group>
                </Stack>
              ))}
            </Stack>
          </>
        )}
      </Stack>
    </Modal>
  )
}
