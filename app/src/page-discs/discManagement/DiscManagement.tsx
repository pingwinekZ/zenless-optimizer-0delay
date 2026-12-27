import {
  Accordion,
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Chip,
  Drawer,
  Group,
  MultiSelect,
  NativeSelect,
  NumberInput,
  Pagination,
  Popover,
  ScrollArea,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import {
  IconAdjustmentsHorizontal,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconFilter,
  IconLayoutList,
  IconLock,
  IconLockOpen,
  IconSearch,
  IconSend,
  IconShield,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import {
  useDataEntryBase,
  useDataManagerValues,
} from '@zenless-optimizer/common/database-ui'
import type {
  CharacterKey,
  DiscSetKey,
  DiscSlotKey,
} from '@zenless-optimizer/zzz/consts'
import {
  allCharacterKeys,
  allDiscSetKeys,
  allDiscSlotKeys,
  discSetNames,
} from '@zenless-optimizer/zzz/consts'
import type {
  DiscTriageBuildTargets,
  IDiscTriage,
  TriageOverride,
} from '@zenless-optimizer/zzz/db'
import { useDatabaseContext } from '@zenless-optimizer/zzz/db-ui'
import { DiscSetName } from '@zenless-optimizer/zzz/ui'
import type { KeyboardEvent } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { applyInstructionOutcomes } from '../../discManager/applyOutcomes'
import { commandJobCount } from '../../discManager/commands'
import { SendJobModal } from '../../discManager/SendJobModal'
import type { InstructionOutcome } from '../../discManager/types'
import { useManagerConnection } from '../../discManager/useManagerConnection'
import classes from '../pageDiscs.module.css'
import { createBuildTriageScorers } from '../scoring/buildScoring'
import type { QualityTier } from '../scoring/discQuality'
import { qualityTiers } from '../scoring/discQuality'
import { formatScorePct } from '../scoring/scoreFormatting'
import { BuildScoringSelector } from './BuildScoringSelector'
import {
  bucketCatColor,
  catBadgeStyle,
  catChipStyle,
  catHex,
  qualityTierCatColor,
} from './catppuccin'
import { FlexPatternsModal } from './FlexPatternsModal'
import { TriageDetail } from './TriageDetail'
import { TriageGuide } from './TriageGuide'
import { TriageRow } from './TriageRow'
import type { TriagePreviewCounts } from './TriageSettingsPanel'
import { TriageSettingsPanel } from './TriageSettingsPanel'
import { TriageStatisticsPanel } from './TriageStatisticsPanel'
import { buildTriageCommands, countTriageInstructions } from './triage/commands'
import type { TriageBucket, TriageDecision } from './triage/engine'
import {
  computeTriage,
  countTriageBuckets,
  groupByBucket,
  triageBuckets,
} from './triage/engine'

const tabIcons: Record<TriageBucket, typeof IconLock> = {
  lock: IconLock,
  unlock: IconLockOpen,
  discard: IconTrash,
  keep: IconCheck,
  protected: IconShield,
}

const PAGE_SIZES = [25, 50, 100] as const

type SortKey = 'potential' | 'current' | 'level' | 'set' | 'slot'
type SortDir = 'asc' | 'desc'

const sortKeys: readonly SortKey[] = [
  'potential',
  'current',
  'level',
  'set',
  'slot',
]

const selectableBuckets: readonly TriageBucket[] = ['lock', 'unlock', 'discard']

/** Paginated review list for the send modal: same reason as the tab pages. */
function TriageReviewList({ items }: { items: readonly TriageDecision[] }) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const [page, setPage] = useState(1)
  const pageSize = 25
  const totalPages = Math.ceil(items.length / pageSize)
  const currentPage = Math.min(page, Math.max(1, totalPages))
  const pageItems = items.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )
  return (
    <Stack gap={6}>
      <Stack gap={2}>
        {pageItems.map((decision) => (
          <Group key={decision.id} gap={6} wrap="nowrap">
            <Badge
              size="xs"
              variant="light"
              w={78}
              style={catBadgeStyle(bucketCatColor[decision.bucket])}
            >
              {t(`Buckets.${decision.bucket}`)}
            </Badge>
            <Text size="xs" truncate>
              {decision.disc.rarity}
              {decision.disc.slotKey} ·{' '}
              <DiscSetName setKey={decision.disc.setKey} /> · +
              {decision.disc.level}
            </Text>
            <Box style={{ flex: 1 }} />
            <Text size="xs" c="dimmed">
              {formatScorePct(decision.bestPotential)}
            </Text>
          </Group>
        ))}
      </Stack>
      {totalPages > 1 && (
        <Group justify="center">
          <Pagination
            size="xs"
            total={totalPages}
            value={currentPage}
            onChange={setPage}
            withEdges
          />
        </Group>
      )}
    </Stack>
  )
}

function ManagerStatusBadge({ port }: { port: number }) {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { health, reachability, checking } = useManagerConnection(port, true)
  if (checking && reachability === 'unknown')
    return (
      <Badge size="xs" variant="light" style={catBadgeStyle('overlay1')}>
        {t('Connection.Checking')}
      </Badge>
    )
  if (reachability === 'offline')
    return (
      <Badge
        size="xs"
        variant="light"
        style={catBadgeStyle('red')}
        title={t('Connection.Offline', { port })}
      >
        {t('Connection.OfflineShort')}
      </Badge>
    )
  if (reachability === 'blocked')
    return (
      <Badge
        size="xs"
        variant="light"
        style={catBadgeStyle('peach')}
        title={t('Connection.Blocked', { origin: window.location.origin })}
      >
        {t('Connection.BlockedShort')}
      </Badge>
    )
  if (!health) return null
  if (!health.enabled)
    return (
      <Badge size="xs" variant="light" style={catBadgeStyle('yellow')}>
        {t('Connection.Paused')}
      </Badge>
    )
  if (!health.gameAlive)
    return (
      <Badge size="xs" variant="light" style={catBadgeStyle('yellow')}>
        {t('Connection.NoGame')}
      </Badge>
    )
  if (health.busy)
    return (
      <Badge size="xs" variant="light" style={catBadgeStyle('blue')}>
        {t('Connection.Busy')}
      </Badge>
    )
  return (
    <Badge size="xs" variant="light" style={catBadgeStyle('green')}>
      {t('Connection.Connected')}
    </Badge>
  )
}

/**
 * "Disc management": triage every S-rank disc and push the result to
 * ZZZManager as lock / unlock / mark-as-discarded instructions.
 *
 * Lives below the disc grid; the panel is only mounted while the accordion is
 * open because triaging scores every disc against every character.
 */
export function DiscManagement() {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const location = useLocation()
  const [accordionValue, setAccordionValue] = useState<string[]>([
    'discManagement',
  ])

  useEffect(() => {
    if (location.hash !== '#disc-management') return
    setAccordionValue((current) =>
      current.includes('discManagement')
        ? current
        : [...current, 'discManagement']
    )
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById('disc-management')
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [location.hash, location.key])

  return (
    <div
      id="disc-management"
      className={classes.accordionWrapper}
      style={{ scrollMarginTop: 12 }}
    >
      <Accordion
        multiple
        value={accordionValue}
        onChange={(value) => setAccordionValue(value)}
        keepMounted={false}
        chevronPosition="right"
        variant="default"
        transitionDuration={200}
        styles={{
          control: {
            fontSize: 18,
            alignItems: 'baseline',
            background: 'var(--layer-1)',
          },
          content: { paddingBlock: 0, paddingBottom: 10 },
          chevron: { paddingInlineStart: 12 },
        }}
      >
        <Accordion.Item value="discManagement">
          <Accordion.Control>{t('Header')}</Accordion.Control>
          <Accordion.Panel>
            <DiscManagementPanel />
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </div>
  )
}

function DiscManagementPanel() {
  const { t } = useTranslation('discTab', { keyPrefix: 'DiscManagement' })
  const { t: tc } = useTranslation('charNames_gen')
  const { database } = useDatabaseContext()
  const allDiscs = useDataManagerValues(database.discs)
  const characters = useDataManagerValues(database.chars)
  // Subscribed so a build-scoring context is rebuilt when the live snapshot
  // fallbacks (team / stat weights / build discs) change.
  const teams = useDataManagerValues(database.teams)
  const statWeights = useDataManagerValues(database.statWeights)
  const settings = useDataEntryBase(database.discTriage)
  const [tab, setTab] = useState<TriageBucket>('lock')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])
  const [sendOpen, setSendOpen] = useState(false)
  const [include, setInclude] = useState({
    lock: true,
    unlock: true,
    discard: true,
  })
  const [deselectedIds, setDeselectedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const isMobile = useMediaQuery('(max-width: 900px)')

  // List view controls.
  const [search, setSearch] = useState('')
  const [goodFor, setGoodFor] = useState('')
  const [minPotential, setMinPotential] = useState<number | string>('')
  const [lockedOnly, setLockedOnly] = useState(false)
  const [equippedOnly, setEquippedOnly] = useState(false)
  const [overriddenOnly, setOverriddenOnly] = useState(false)
  const [trashedOnly, setTrashedOnly] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>('potential')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [hiddenTiers, setHiddenTiers] = useState<ReadonlySet<QualityTier>>(
    () => new Set()
  )
  const [setFilter, setSetFilter] = useState<ReadonlySet<DiscSetKey>>(
    () => new Set()
  )
  const [slotFilter, setSlotFilter] = useState<ReadonlySet<DiscSlotKey>>(
    () => new Set()
  )

  const buildTargets = settings.buildTargets
  const buildTargetsKey = JSON.stringify(
    allCharacterKeys.flatMap((key) =>
      buildTargets[key] ? [[key, buildTargets[key]]] : []
    )
  )
  const buildScorers = useMemo(() => {
    // Touch the live collections: the scorers read through `database`, and
    // these subscriptions invalidate them when snapshot fallbacks change.
    void allDiscs
    void characters
    void teams
    void statWeights
    const targets = Object.fromEntries(
      JSON.parse(buildTargetsKey) as [string, string][]
    ) as DiscTriageBuildTargets
    return createBuildTriageScorers(database, targets)
  }, [database, buildTargetsKey, allDiscs, characters, teams, statWeights])

  const decisions = useMemo(
    () => computeTriage(allDiscs, settings, database, buildScorers),
    [allDiscs, settings, database, buildScorers]
  )
  const groups = useMemo(() => groupByBucket(decisions), [decisions])
  const tierCounts = useMemo(() => {
    const counts: Record<QualityTier, number> = {
      prime: 0,
      solid: 0,
      filler: 0,
      fodder: 0,
    }
    for (const decision of decisions) counts[decision.qualityTier]++
    return counts
  }, [decisions])
  const counts = useMemo(() => countTriageInstructions(decisions), [decisions])
  const baselineCounts = useMemo<TriagePreviewCounts>(
    () => ({
      ...countTriageBuckets(decisions),
      implicitUnlock: counts.implicitUnlock,
    }),
    [decisions, counts.implicitUnlock]
  )
  // Settings drawer preview: recompute with the draft thresholds only while
  // the drawer is open; the parent list itself stays on the applied settings.
  const computePreviewCounts = useCallback(
    (nextSettings: IDiscTriage): TriagePreviewCounts => {
      const nextDecisions = computeTriage(
        allDiscs,
        nextSettings,
        database,
        buildScorers
      )
      return {
        ...countTriageBuckets(nextDecisions),
        implicitUnlock: countTriageInstructions(nextDecisions).implicitUnlock,
      }
    },
    [allDiscs, database, buildScorers]
  )

  const characterOptions = useMemo(
    () => [
      { value: '', label: t('Filters.AnyCharacter') },
      ...allCharacterKeys.map((key) => ({ value: key, label: tc(key) })),
    ],
    [t, tc]
  )

  const minPotentialValue =
    typeof minPotential === 'number' && Number.isFinite(minPotential)
      ? Math.max(0, Math.min(100, minPotential))
      : 0
  const activeFilterCount = [
    goodFor.length > 0,
    minPotentialValue > 0,
    lockedOnly,
    equippedOnly,
    overriddenOnly,
    trashedOnly,
    setFilter.size > 0,
    slotFilter.size > 0,
  ].filter(Boolean).length
  const hasActiveFilters =
    search.trim().length > 0 || activeFilterCount > 0 || hiddenTiers.size > 0

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase()
    const goodForKey = goodFor as CharacterKey | ''
    const matchesFilters = (decision: TriageDecision) => {
      const { disc } = decision
      if (query.length > 0) {
        const haystack =
          `${disc.setKey} ${disc.slotKey} ${disc.mainStatKey} ${disc.level} ${decision.id}`.toLowerCase()
        if (!haystack.includes(query)) return false
      }
      if (goodForKey) {
        if (!decision.scores.some((s) => s.characterKey === goodForKey))
          return false
        if (!decision.characterKeys.includes(goodForKey)) return false
      }
      if (
        minPotentialValue > 0 &&
        decision.bestPotential * 100 < minPotentialValue
      )
        return false
      if (lockedOnly && !disc.lock) return false
      if (equippedOnly && !disc.location) return false
      if (overriddenOnly && !decision.override) return false
      if (trashedOnly && !disc.trash) return false
      if (hiddenTiers.has(decision.qualityTier)) return false
      if (setFilter.size > 0 && !setFilter.has(disc.setKey as DiscSetKey))
        return false
      if (slotFilter.size > 0 && !slotFilter.has(disc.slotKey as DiscSlotKey))
        return false
      return true
    }

    const compare = (a: TriageDecision, b: TriageDecision) => {
      let diff = 0
      switch (sortKey) {
        case 'potential':
          diff = a.bestPotential - b.bestPotential
          break
        case 'current':
          diff = a.bestCurrentScore - b.bestCurrentScore
          break
        case 'level':
          diff = a.disc.level - b.disc.level
          break
        case 'set':
          diff = a.disc.setKey.localeCompare(b.disc.setKey)
          break
        case 'slot':
          diff = a.disc.slotKey.localeCompare(b.disc.slotKey)
          break
      }
      if (diff === 0) diff = a.id.localeCompare(b.id)
      return sortDir === 'asc' ? diff : -diff
    }

    const result = {} as Record<TriageBucket, TriageDecision[]>
    for (const bucket of triageBuckets) {
      result[bucket] = groups[bucket].filter(matchesFilters).sort(compare)
    }
    return result
  }, [
    groups,
    search,
    goodFor,
    minPotentialValue,
    lockedOnly,
    equippedOnly,
    overriddenOnly,
    trashedOnly,
    hiddenTiers,
    setFilter,
    slotFilter,
    sortKey,
    sortDir,
  ])

  const totalFiltered = useMemo(
    () => triageBuckets.reduce((sum, b) => sum + filteredGroups[b].length, 0),
    [filteredGroups]
  )

  const activeItems = filteredGroups[tab]
  const activeTotalPages = Math.ceil(activeItems.length / pageSize)
  const currentPage = Math.min(page, Math.max(1, activeTotalPages))
  const activePageDecisions = activeItems.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )
  const selectedDecision =
    activePageDecisions.find((d) => d.id === selectedId) ??
    activePageDecisions[0] ??
    null
  const selectable = selectableBuckets.includes(tab)

  const toggleDeselected = useCallback((id: string) => {
    setDeselectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const handleFilterCharacter = useCallback((characterKey: CharacterKey) => {
    setGoodFor(characterKey)
    setPage(1)
    setDetailOpen(false)
  }, [])

  const handleSelectRow = useCallback(
    (id: string) => {
      setSelectedId(id)
      if (isMobile) setDetailOpen(true)
    },
    [isMobile]
  )

  const handleListKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      if (activePageDecisions.length === 0) return
      event.preventDefault()
      const currentIndex = selectedDecision
        ? activePageDecisions.findIndex((d) => d.id === selectedDecision.id)
        : -1
      const nextIndex =
        event.key === 'ArrowDown'
          ? Math.min(activePageDecisions.length - 1, currentIndex + 1)
          : Math.max(0, currentIndex - 1)
      const next = activePageDecisions[nextIndex]
      if (next) setSelectedId(next.id)
    },
    [activePageDecisions, selectedDecision]
  )

  const clearFilters = useCallback(() => {
    setSearch('')
    setGoodFor('')
    setMinPotential('')
    setLockedOnly(false)
    setEquippedOnly(false)
    setOverriddenOnly(false)
    setTrashedOnly(false)
    setHiddenTiers(new Set())
    setSetFilter(new Set())
    setSlotFilter(new Set())
    setPage(1)
  }, [])

  const setTabDeselected = useCallback(
    (select: boolean) => {
      const ids = filteredGroups[tab]
        .filter((d) => d.bucket !== 'keep' && d.bucket !== 'protected')
        .map((d) => d.id)
      if (ids.length === 0) return
      setDeselectedIds((current) => {
        const next = new Set(current)
        for (const id of ids) {
          if (select) next.delete(id)
          else next.add(id)
        }
        return next
      })
    },
    [filteredGroups, tab]
  )

  const actionable = useMemo(
    () =>
      decisions.filter((decision) => {
        if (deselectedIds.has(decision.id)) return false
        if (decision.bucket === 'lock') return include.lock
        if (decision.bucket === 'unlock') return include.unlock
        if (decision.bucket === 'discard') return include.discard
        return false
      }),
    [decisions, include, deselectedIds]
  )

  const commands = useMemo(() => buildTriageCommands(actionable), [actionable])
  const jobs = useMemo(() => commandJobCount(commands), [commands])
  const discardsToSend = useMemo(
    () => actionable.filter((d) => d.bucket === 'discard').length,
    [actionable]
  )

  const handleOverride = useCallback(
    (discId: string, value: TriageOverride | null) => {
      database.discTriage.set((current) => {
        const overrides = { ...current.overrides }
        if (value) overrides[discId] = value
        else delete overrides[discId]
        return { overrides }
      })
    },
    [database]
  )

  const handleApplied = useCallback(
    (outcomes: readonly InstructionOutcome[]) => {
      applyInstructionOutcomes(database, outcomes)
    },
    [database]
  )

  const selectedActions = actionable.length

  const excludedSet = useMemo(
    () => new Set(settings.excludedCharacters),
    [settings.excludedCharacters]
  )
  const ownedKeys = useMemo(
    () => new Set(characters.map((char) => char.key)),
    [characters]
  )
  const eligibleCount = (
    settings.scoreOnlySelectedCharacters
      ? settings.selectedCharacters
      : allCharacterKeys
  ).filter(
    (key) =>
      !excludedSet.has(key) &&
      !(settings.excludeUnownedCharacters && !ownedKeys.has(key))
  ).length

  const renderDetail = (decision: TriageDecision) => (
    <TriageDetail
      decision={decision}
      included={!deselectedIds.has(decision.id)}
      onToggleIncluded={
        selectableBuckets.includes(decision.bucket)
          ? () => toggleDeselected(decision.id)
          : undefined
      }
      onOverride={(value) => handleOverride(decision.id, value)}
      onFilterCharacter={handleFilterCharacter}
    />
  )

  return (
    <>
      <Tabs
        value={tab}
        onChange={(value) => {
          setTab((value ?? 'lock') as TriageBucket)
          setPage(1)
          setDetailOpen(false)
        }}
        keepMounted={false}
        className={classes.triageShell}
        styles={{ list: { borderBottom: 'none', gap: 2 } }}
      >
        <Box className={classes.triageTop}>
          <Tabs.List className={classes.triageTabs}>
            {triageBuckets.map((bucket) => {
              const isActive = tab === bucket
              const colorHex = catHex(bucketCatColor[bucket])
              const TabIcon = tabIcons[bucket]
              const shown = hasActiveFilters
                ? `${filteredGroups[bucket].length}/${groups[bucket].length}`
                : groups[bucket].length
              return (
                <Tabs.Tab
                  key={bucket}
                  value={bucket}
                  style={{
                    border: 'none',
                    borderRadius: 0,
                    padding: '10px 10px',
                    height: 42,
                    background: isActive ? `${colorHex}1f` : 'transparent',
                    color: isActive
                      ? catHex('text')
                      : 'var(--mantine-color-dimmed)',
                    fontWeight: isActive ? 600 : 500,
                    borderBottom: `2px solid ${
                      isActive ? colorHex : 'transparent'
                    }`,
                  }}
                >
                  <Group gap={6} wrap="nowrap">
                    <TabIcon
                      size={14}
                      style={{
                        color: colorHex,
                        opacity: isActive ? 1 : 0.7,
                      }}
                    />
                    <span>{t(`Buckets.${bucket}`)}</span>
                    <span
                      style={{
                        fontSize: 'var(--mantine-font-size-xs)',
                        fontVariantNumeric: 'tabular-nums',
                        color: isActive ? colorHex : undefined,
                        opacity: isActive ? 0.95 : 0.75,
                      }}
                    >
                      {shown}
                    </span>
                  </Group>
                </Tabs.Tab>
              )
            })}
          </Tabs.List>
          <Group gap={6} wrap="nowrap" className={classes.triageTopActions}>
            <ManagerStatusBadge port={settings.port} />
            <Button
              size="xs"
              leftSection={<IconSend size={14} />}
              disabled={selectedActions === 0}
              title={t('Actions.SendTitle', { n: selectedActions })}
              onClick={() => setSendOpen(true)}
            >
              {t('Actions.Send', { n: selectedActions })}
            </Button>
          </Group>
        </Box>

        <Box className={classes.triageMeta}>
          <Group gap={4} wrap="wrap" align="center">
            <Badge
              size="xs"
              variant="light"
              tt="none"
              style={catBadgeStyle('overlay2')}
            >
              {t('Scope.Characters', { count: eligibleCount })}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              tt="none"
              style={catBadgeStyle('overlay2')}
            >
              {t('Scope.Targets', { count: buildScorers.length })}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              tt="none"
              style={catBadgeStyle('blue')}
              title={t('Scope.ModeTitle')}
            >
              {settings.potentialMode === 'expected'
                ? t('Scope.ModeExpected')
                : t('Scope.ModeBest')}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              tt="none"
              style={catBadgeStyle('green')}
              title={t('Scope.LockThresholdsTitle', {
                keep: Math.round(settings.keepThreshold * 100),
                current: Math.round(settings.lockCurrentThreshold * 100),
                level: settings.lockMinLevel,
              })}
            >
              {t('Scope.LockThresholds', {
                keep: Math.round(settings.keepThreshold * 100),
                current: Math.round(settings.lockCurrentThreshold * 100),
              })}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              tt="none"
              style={catBadgeStyle('red')}
              title={t('Scope.DiscardThresholdTitle', {
                discard: Math.round(settings.discardThreshold * 100),
                level: settings.discardMinLevel,
              })}
            >
              {t('Scope.DiscardThreshold', {
                discard: Math.round(settings.discardThreshold * 100),
              })}
            </Badge>
            {selectedActions > 0 && (
              <Text size="xs" c="dimmed" ml={4}>
                {t('Actions.Estimate', { n: selectedActions, jobs })}
              </Text>
            )}
            {counts.implicitUnlock > 0 && (
              <Text size="xs" style={{ color: catHex('peach') }}>
                {t('AutoUnlock', { n: counts.implicitUnlock })}
              </Text>
            )}
          </Group>
          <Group gap={2} wrap="wrap" align="center">
            <Popover
              width="min(540px, calc(100vw - 24px))"
              position="bottom-end"
              shadow="md"
              withinPortal
            >
              <Popover.Target>
                <Button
                  size="xs"
                  variant="subtle"
                  leftSection={<IconAdjustmentsHorizontal size={14} />}
                >
                  {t('BuildScoring.Button')}
                </Button>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap={8}>
                  <Text size="xs" c="dimmed">
                    {t('Description')}
                  </Text>
                  <BuildScoringSelector
                    buildTargets={settings.buildTargets}
                    onChange={(buildTargets) =>
                      database.discTriage.set({ buildTargets })
                    }
                    characters={characters}
                  />
                </Stack>
              </Popover.Dropdown>
            </Popover>
            <TriageGuide />
            <FlexPatternsModal
              settings={settings}
              onChange={(value) => database.discTriage.set(value)}
            />
            <TriageStatisticsPanel decisions={decisions} />
            <TriageSettingsPanel
              settings={settings}
              onChange={(value) => database.discTriage.set(value)}
              baselineCounts={baselineCounts}
              computePreviewCounts={computePreviewCounts}
              ownedCount={ownedKeys.size}
            />
          </Group>
        </Box>

        {triageBuckets.map((bucket) => (
          <Tabs.Panel key={bucket} value={bucket} pt={0}>
            {bucket === tab && (
              <Box className={classes.triageBody}>
                <Box className={classes.triageListPane}>
                  <Box className={classes.triageListControls}>
                    <Group gap={6} wrap="nowrap" align="center">
                      <TextInput
                        size="xs"
                        style={{ flex: 1, minWidth: 80 }}
                        leftSection={<IconSearch size={13} />}
                        placeholder={t('Filters.Search')}
                        aria-label={t('Filters.Search')}
                        value={search}
                        onChange={(event) => {
                          setSearch(event.currentTarget.value)
                          setPage(1)
                        }}
                        rightSection={
                          search ? (
                            <ActionIcon
                              size="xs"
                              variant="subtle"
                              color="gray"
                              aria-label={t('Filters.Clear')}
                              onClick={() => {
                                setSearch('')
                                setPage(1)
                              }}
                            >
                              <IconX size={12} />
                            </ActionIcon>
                          ) : undefined
                        }
                      />
                      <Popover
                        width={330}
                        position="bottom-start"
                        shadow="md"
                        withinPortal
                      >
                        <Popover.Target>
                          <Button
                            size="xs"
                            variant={
                              activeFilterCount > 0 ? 'light' : 'default'
                            }
                            leftSection={<IconFilter size={13} />}
                            style={{ flexShrink: 0 }}
                          >
                            {t('Filters.Button')}
                            {activeFilterCount > 0
                              ? ` (${activeFilterCount})`
                              : ''}
                          </Button>
                        </Popover.Target>
                        <Popover.Dropdown>
                          <Stack gap={8}>
                            <Select
                              size="xs"
                              searchable
                              clearable
                              comboboxProps={{ withinPortal: false }}
                              label={t('Filters.GoodFor')}
                              placeholder={t('Filters.AnyCharacter')}
                              data={characterOptions}
                              value={goodFor || null}
                              onChange={(value) => {
                                setGoodFor(value ?? '')
                                setPage(1)
                              }}
                            />
                            <MultiSelect
                              size="xs"
                              searchable
                              clearable
                              comboboxProps={{ withinPortal: false }}
                              label={t('Filters.Sets')}
                              placeholder={t('Filters.Sets')}
                              data={allDiscSetKeys.map((key) => ({
                                value: key,
                                label: discSetNames[key],
                              }))}
                              value={[...setFilter]}
                              onChange={(value) => {
                                setSetFilter(new Set(value as DiscSetKey[]))
                                setPage(1)
                              }}
                              hidePickedOptions
                            />
                            <Box>
                              <Text size="xs" fw={500} mb={4}>
                                {t('Filters.SlotLabel')}
                              </Text>
                              <Group gap={4}>
                                {allDiscSlotKeys.map((slot) => (
                                  <Chip
                                    key={slot}
                                    size="xs"
                                    variant="light"
                                    style={catChipStyle('lavender')}
                                    checked={slotFilter.has(slot)}
                                    onChange={() => {
                                      setSlotFilter((current) => {
                                        const next = new Set(current)
                                        if (next.has(slot)) next.delete(slot)
                                        else next.add(slot)
                                        return next
                                      })
                                      setPage(1)
                                    }}
                                  >
                                    {t('Filters.SlotChip', { n: slot })}
                                  </Chip>
                                ))}
                              </Group>
                            </Box>
                            <Box>
                              <Text size="xs" fw={500} mb={4}>
                                {t('Filters.State')}
                              </Text>
                              <Group gap={4}>
                                <Chip
                                  size="xs"
                                  variant="light"
                                  style={catChipStyle('green')}
                                  checked={lockedOnly}
                                  onChange={() => {
                                    setLockedOnly((v) => !v)
                                    setPage(1)
                                  }}
                                >
                                  {t('Filters.Locked')}
                                </Chip>
                                <Chip
                                  size="xs"
                                  variant="light"
                                  style={catChipStyle('blue')}
                                  checked={equippedOnly}
                                  onChange={() => {
                                    setEquippedOnly((v) => !v)
                                    setPage(1)
                                  }}
                                >
                                  {t('Filters.Equipped')}
                                </Chip>
                                <Chip
                                  size="xs"
                                  variant="light"
                                  style={catChipStyle('mauve')}
                                  checked={overriddenOnly}
                                  onChange={() => {
                                    setOverriddenOnly((v) => !v)
                                    setPage(1)
                                  }}
                                >
                                  {t('Filters.Overridden')}
                                </Chip>
                                <Chip
                                  size="xs"
                                  variant="light"
                                  style={catChipStyle('red')}
                                  checked={trashedOnly}
                                  onChange={() => {
                                    setTrashedOnly((v) => !v)
                                    setPage(1)
                                  }}
                                >
                                  {t('Filters.Trashed')}
                                </Chip>
                              </Group>
                            </Box>
                            <NumberInput
                              size="xs"
                              min={0}
                              max={100}
                              suffix="%"
                              label={t('Filters.MinPotential')}
                              placeholder={t('Filters.MinPotential')}
                              value={minPotential}
                              onChange={(value) => {
                                setMinPotential(value)
                                setPage(1)
                              }}
                            />
                          </Stack>
                        </Popover.Dropdown>
                      </Popover>
                      <NativeSelect
                        size="xs"
                        w={148}
                        aria-label={t('Sort.Label')}
                        value={sortKey}
                        onChange={(event) => {
                          setSortKey(event.currentTarget.value as SortKey)
                          setPage(1)
                        }}
                        data={sortKeys.map((key) => ({
                          value: key,
                          label: t(`Sort.${key}`),
                        }))}
                        style={{ flexShrink: 0 }}
                      />
                      <ActionIcon
                        size="md"
                        variant="default"
                        aria-label={
                          sortDir === 'desc'
                            ? t('Sort.Ascending')
                            : t('Sort.Descending')
                        }
                        title={
                          sortDir === 'desc'
                            ? t('Sort.Ascending')
                            : t('Sort.Descending')
                        }
                        onClick={() =>
                          setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
                        }
                        style={{ flexShrink: 0 }}
                      >
                        {sortDir === 'desc' ? (
                          <IconArrowDown size={14} />
                        ) : (
                          <IconArrowUp size={14} />
                        )}
                      </ActionIcon>
                    </Group>

                    <Group gap={4} wrap="wrap" align="center">
                      {qualityTiers.map((tier) => (
                        <Chip
                          key={tier}
                          size="xs"
                          variant="light"
                          style={catChipStyle(qualityTierCatColor[tier])}
                          checked={!hiddenTiers.has(tier)}
                          onChange={() => {
                            setHiddenTiers((current) => {
                              const next = new Set(current)
                              if (next.has(tier)) next.delete(tier)
                              else next.add(tier)
                              return next
                            })
                            setPage(1)
                          }}
                        >
                          <span
                            style={{
                              color: catHex(qualityTierCatColor[tier]),
                              fontWeight: 700,
                            }}
                          >
                            {tierCounts[tier]}
                          </span>{' '}
                          {t(`Tier.${tier}`)}
                        </Chip>
                      ))}
                    </Group>

                    {hasActiveFilters && (
                      <Group justify="space-between" wrap="nowrap" gap={6}>
                        <Text size="xs" c="dimmed">
                          {t('Filters.Showing', {
                            shown: totalFiltered,
                            total: decisions.length,
                          })}
                        </Text>
                        <Button
                          size="xs"
                          variant="subtle"
                          leftSection={<IconX size={13} />}
                          onClick={clearFilters}
                        >
                          {t('Filters.Clear')}
                        </Button>
                      </Group>
                    )}

                    {selectable && activeItems.length > 0 && (
                      <Group justify="space-between" wrap="nowrap" gap={6}>
                        <Text size="xs" c="dimmed">
                          {t('Filters.SelectedInTab', {
                            selected: activeItems.filter(
                              (d) => !deselectedIds.has(d.id)
                            ).length,
                            total: activeItems.length,
                          })}
                        </Text>
                        <Group gap={0} wrap="nowrap">
                          <Button
                            size="xs"
                            variant="subtle"
                            px={6}
                            onClick={() => setTabDeselected(true)}
                          >
                            {t('Filters.SelectAll')}
                          </Button>
                          <Button
                            size="xs"
                            variant="subtle"
                            px={6}
                            onClick={() => setTabDeselected(false)}
                          >
                            {t('Filters.DeselectAll')}
                          </Button>
                        </Group>
                      </Group>
                    )}
                  </Box>

                  {activeItems.length === 0 ? (
                    <Box className={classes.triageListEmpty}>
                      <Text size="sm" c="dimmed">
                        {t('Empty')}
                      </Text>
                    </Box>
                  ) : (
                    <ScrollArea h={640} type="auto">
                      <div
                        role="listbox"
                        tabIndex={0}
                        aria-label={t('Header')}
                        className={classes.triageList}
                        onKeyDown={handleListKeyDown}
                      >
                        {activePageDecisions.map((decision) => (
                          <TriageRow
                            key={decision.id}
                            decision={decision}
                            selected={selectedDecision?.id === decision.id}
                            included={!deselectedIds.has(decision.id)}
                            onSelect={() => handleSelectRow(decision.id)}
                            onToggleIncluded={
                              selectable
                                ? () => toggleDeselected(decision.id)
                                : undefined
                            }
                            onOverride={(value) =>
                              handleOverride(decision.id, value)
                            }
                            onFilterCharacter={handleFilterCharacter}
                          />
                        ))}
                      </div>
                    </ScrollArea>
                  )}

                  {activeItems.length > 0 && (
                    <Group
                      className={classes.triageListFooter}
                      justify="space-between"
                      gap={6}
                      wrap="nowrap"
                    >
                      <NativeSelect
                        size="xs"
                        w={100}
                        aria-label={t('Sort.PageSize')}
                        value={String(pageSize)}
                        onChange={(event) => {
                          setPageSize(Number(event.currentTarget.value))
                          setPage(1)
                        }}
                        data={PAGE_SIZES.map((size) => ({
                          value: String(size),
                          label: t('Sort.PageSizeValue', { n: size }),
                        }))}
                      />
                      {activeTotalPages > 1 && (
                        <Pagination
                          size="xs"
                          total={activeTotalPages}
                          value={currentPage}
                          onChange={setPage}
                        />
                      )}
                    </Group>
                  )}
                </Box>

                <Box className={classes.triageDetailPane}>
                  <ScrollArea h={640} type="auto">
                    {selectedDecision ? (
                      renderDetail(selectedDecision)
                    ) : (
                      <Stack
                        align="center"
                        justify="center"
                        gap={6}
                        h={600}
                        px="md"
                      >
                        <IconLayoutList
                          size={28}
                          style={{ color: 'var(--mantine-color-dimmed)' }}
                        />
                        <Text size="sm" fw={600}>
                          {t('Detail.EmptyTitle')}
                        </Text>
                        <Text size="xs" c="dimmed" ta="center">
                          {t('Detail.EmptyText')}
                        </Text>
                      </Stack>
                    )}
                  </ScrollArea>
                </Box>
              </Box>
            )}
          </Tabs.Panel>
        ))}
      </Tabs>

      <Drawer
        opened={isMobile && detailOpen}
        onClose={() => setDetailOpen(false)}
        position="right"
        size="100%"
        title={t('Detail.Title')}
        padding="md"
      >
        {selectedDecision && renderDetail(selectedDecision)}
      </Drawer>

      <SendJobModal
        opened={sendOpen}
        onClose={() => setSendOpen(false)}
        port={settings.port}
        onPortChange={(port) => database.discTriage.set({ port })}
        commands={commands}
        onApplied={handleApplied}
        confirmLabel={
          discardsToSend > 0
            ? t('Send.ConfirmDiscard', { n: discardsToSend })
            : undefined
        }
        describeDisc={(discId) => {
          const disc = database.discs.get(discId)
          return disc
            ? `${disc.rarity}${disc.slotKey} ${disc.setKey} +${disc.level}`
            : discId
        }}
        warning={
          <Stack gap={4}>
            <Text size="xs">{t('Send.Warning')}</Text>
            <Text size="xs" c="orange">
              {t('Send.MarkOnly')}
            </Text>
            <Checkbox
              size="xs"
              checked={include.lock}
              onChange={(e) =>
                setInclude((s) => ({ ...s, lock: e.currentTarget.checked }))
              }
              label={t('Send.IncludeLock', { n: counts.lock })}
            />
            <Checkbox
              size="xs"
              checked={include.unlock}
              onChange={(e) =>
                setInclude((s) => ({ ...s, unlock: e.currentTarget.checked }))
              }
              label={t('Send.IncludeUnlock', { n: counts.unlock })}
            />
            <Checkbox
              size="xs"
              checked={include.discard}
              onChange={(e) =>
                setInclude((s) => ({ ...s, discard: e.currentTarget.checked }))
              }
              label={t('Send.IncludeDiscard', { n: counts.discard })}
            />
            {counts.implicitUnlock > 0 && (
              <Text size="xs" c="dimmed" pl={24}>
                {t('Send.ImplicitUnlock', { n: counts.implicitUnlock })}
              </Text>
            )}
          </Stack>
        }
        review={<TriageReviewList items={actionable} />}
      />
    </>
  )
}
