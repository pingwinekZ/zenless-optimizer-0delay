import {
  Accordion,
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Chip,
  Group,
  NativeSelect,
  NumberInput,
  Pagination,
  ScrollArea,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core'
import {
  IconArrowDown,
  IconArrowUp,
  IconSearch,
  IconSend,
  IconX,
} from '@tabler/icons-react'
import {
  useDataEntryBase,
  useDataManagerValues,
} from '@zenless-optimizer/common/database-ui'
import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import { allCharacterKeys } from '@zenless-optimizer/zzz/consts'
import type {
  DiscTriageBuildTargets,
  IDiscTriage,
  TriageOverride,
} from '@zenless-optimizer/zzz/db'
import { useDatabaseContext } from '@zenless-optimizer/zzz/db-ui'
import { DiscSetName } from '@zenless-optimizer/zzz/ui'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { applyInstructionOutcomes } from '../../discManager/applyOutcomes'
import { commandJobCount } from '../../discManager/commands'
import { SendJobModal } from '../../discManager/SendJobModal'
import type { InstructionOutcome } from '../../discManager/types'
import { useManagerConnection } from '../../discManager/useManagerConnection'
import classes from '../pageDiscs.module.css'
import { createBuildTriageScorers } from '../scoring/buildScoring'
import { formatScorePct } from '../scoring/scoreFormatting'
import { BuildScoringSelector } from './BuildScoringSelector'
import { TriageGuide } from './TriageGuide'
import { TriageRow } from './TriageRow'
import type { TriagePreviewCounts } from './TriageSettingsPanel'
import { TriageSettingsPanel } from './TriageSettingsPanel'
import { buildTriageCommands, countTriageInstructions } from './triage/commands'
import type { TriageBucket, TriageDecision } from './triage/engine'
import {
  computeTriage,
  countTriageBuckets,
  groupByBucket,
  triageBuckets,
} from './triage/engine'

const tabColor: Record<TriageBucket, string> = {
  lock: 'teal',
  unlock: 'blue',
  discard: 'red',
  keep: 'gray',
  protected: 'orange',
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
              color={tabColor[decision.bucket]}
              variant="light"
              w={78}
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
      <Badge size="xs" color="gray" variant="light">
        {t('Connection.Checking')}
      </Badge>
    )
  if (reachability === 'offline')
    return (
      <Badge
        size="xs"
        color="red"
        variant="light"
        title={t('Connection.Offline', { port })}
      >
        {t('Connection.OfflineShort')}
      </Badge>
    )
  if (reachability === 'blocked')
    return (
      <Badge
        size="xs"
        color="orange"
        variant="light"
        title={t('Connection.Blocked', { origin: window.location.origin })}
      >
        {t('Connection.BlockedShort')}
      </Badge>
    )
  if (!health) return null
  if (!health.enabled)
    return (
      <Badge size="xs" color="orange" variant="light">
        {t('Connection.Paused')}
      </Badge>
    )
  if (!health.gameAlive)
    return (
      <Badge size="xs" color="yellow" variant="light">
        {t('Connection.NoGame')}
      </Badge>
    )
  if (health.busy)
    return (
      <Badge size="xs" color="blue" variant="light">
        {t('Connection.Busy')}
      </Badge>
    )
  return (
    <Badge size="xs" color="teal" variant="light">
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
  return (
    <div className={classes.accordionWrapper}>
      <Accordion
        multiple
        defaultValue={[]}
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
  const hasActiveFilters =
    search.trim().length > 0 ||
    goodFor.length > 0 ||
    minPotentialValue > 0 ||
    lockedOnly ||
    equippedOnly ||
    overriddenOnly ||
    trashedOnly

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
    sortKey,
    sortDir,
  ])

  const totalFiltered = useMemo(
    () => triageBuckets.reduce((sum, b) => sum + filteredGroups[b].length, 0),
    [filteredGroups]
  )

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

  const totalActions = counts.lock + counts.unlock + counts.discard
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

  return (
    <Stack gap={8}>
      <TriageGuide />
      <Box
        style={{
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-subtle)',
          background: 'var(--layer-1)',
          padding: '8px 10px',
        }}
      >
        <Stack gap={8}>
          <Group
            justify="space-between"
            align="flex-start"
            wrap="wrap"
            gap="sm"
          >
            <Stack gap={6} style={{ flex: '1 1 360px', minWidth: 0 }}>
              <Text size="sm" c="dimmed">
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
            <Stack gap={4} align="flex-end">
              <Group gap={6} wrap="wrap" justify="flex-end">
                <ManagerStatusBadge port={settings.port} />
                <TriageSettingsPanel
                  settings={settings}
                  onChange={(value) => database.discTriage.set(value)}
                  baselineCounts={baselineCounts}
                  computePreviewCounts={computePreviewCounts}
                  ownedCount={ownedKeys.size}
                />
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
              {(selectedActions > 0 || counts.implicitUnlock > 0) && (
                <Stack gap={2} align="flex-end">
                  {selectedActions > 0 && (
                    <Text size="xs" c="dimmed">
                      {t('Actions.Estimate', { n: selectedActions, jobs })}
                    </Text>
                  )}
                  {counts.implicitUnlock > 0 && (
                    <Text size="xs" c="orange">
                      {t('AutoUnlock', { n: counts.implicitUnlock })}
                    </Text>
                  )}
                </Stack>
              )}
            </Stack>
          </Group>
          <Group gap={4} wrap="wrap" align="center">
            <Badge size="xs" variant="light" color="gray">
              {t('Scope.Characters', { count: eligibleCount })}
            </Badge>
            <Badge size="xs" variant="light" color="gray">
              {t('Scope.Targets', { count: buildScorers.length })}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              color="blue"
              title={t('Scope.ModeTitle')}
            >
              {settings.potentialMode === 'expected'
                ? t('Scope.ModeExpected')
                : t('Scope.ModeBest')}
            </Badge>
            <Badge
              size="xs"
              variant="light"
              color="teal"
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
              color="red"
              title={t('Scope.DiscardThresholdTitle', {
                discard: Math.round(settings.discardThreshold * 100),
                level: settings.discardMinLevel,
              })}
            >
              {t('Scope.DiscardThreshold', {
                discard: Math.round(settings.discardThreshold * 100),
              })}
            </Badge>
          </Group>
        </Stack>
      </Box>

      {totalActions === 0 && (
        <Text size="sm" c="dimmed">
          {t('NothingToDo')}
        </Text>
      )}

      <Box
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 'var(--radius-md)',
          background: 'var(--layer-1)',
        }}
      >
        <Select
          size="xs"
          searchable
          clearable
          w={170}
          placeholder={t('Filters.GoodFor')}
          aria-label={t('Filters.GoodFor')}
          data={characterOptions}
          value={goodFor || null}
          onChange={(value) => {
            setGoodFor(value ?? '')
            setPage(1)
          }}
        />
        <TextInput
          size="xs"
          w={190}
          leftSection={<IconSearch size={13} />}
          placeholder={t('Filters.Search')}
          aria-label={t('Filters.Search')}
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value)
            setPage(1)
          }}
        />
        <NumberInput
          size="xs"
          w={110}
          min={0}
          max={100}
          suffix="%"
          placeholder={t('Filters.MinPotential')}
          aria-label={t('Filters.MinPotential')}
          value={minPotential}
          onChange={(value) => {
            setMinPotential(value)
            setPage(1)
          }}
        />
        <Chip
          size="xs"
          variant="light"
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
          checked={trashedOnly}
          onChange={() => {
            setTrashedOnly((v) => !v)
            setPage(1)
          }}
        >
          {t('Filters.Trashed')}
        </Chip>
        {hasActiveFilters && (
          <Button
            size="xs"
            variant="subtle"
            leftSection={<IconX size={13} />}
            onClick={() => {
              setSearch('')
              setGoodFor('')
              setMinPotential('')
              setLockedOnly(false)
              setEquippedOnly(false)
              setOverriddenOnly(false)
              setTrashedOnly(false)
              setPage(1)
            }}
          >
            {t('Filters.Clear')}
          </Button>
        )}
        <Box style={{ flex: 1 }} />
        <NativeSelect
          size="xs"
          w={140}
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
        />
        <ActionIcon
          size="sm"
          variant="default"
          aria-label={
            sortDir === 'desc' ? t('Sort.Ascending') : t('Sort.Descending')
          }
          title={
            sortDir === 'desc' ? t('Sort.Ascending') : t('Sort.Descending')
          }
          onClick={() => setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))}
        >
          {sortDir === 'desc' ? (
            <IconArrowDown size={14} />
          ) : (
            <IconArrowUp size={14} />
          )}
        </ActionIcon>
        <NativeSelect
          size="xs"
          w={110}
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
      </Box>

      {hasActiveFilters && (
        <Text size="xs" c="dimmed">
          {t('Filters.Showing', {
            shown: totalFiltered,
            total: decisions.length,
          })}
        </Text>
      )}

      <Tabs
        value={tab}
        onChange={(value) => {
          setTab((value ?? 'lock') as TriageBucket)
          setPage(1)
        }}
        keepMounted={false}
      >
        <Tabs.List>
          {triageBuckets.map((bucket) => (
            <Tabs.Tab key={bucket} value={bucket}>
              <Group gap={6} wrap="nowrap">
                <span>{t(`Buckets.${bucket}`)}</span>
                <Badge size="xs" color={tabColor[bucket]} variant="light">
                  {hasActiveFilters
                    ? `${filteredGroups[bucket].length}/${groups[bucket].length}`
                    : groups[bucket].length}
                </Badge>
              </Group>
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {triageBuckets.map((bucket) => {
          const items = filteredGroups[bucket]
          const totalPages = Math.ceil(items.length / pageSize)
          const currentPage = Math.min(page, Math.max(1, totalPages))
          const pageDecisions = items.slice(
            (currentPage - 1) * pageSize,
            currentPage * pageSize
          )
          const selectable =
            bucket === 'lock' || bucket === 'unlock' || bucket === 'discard'
          return (
            <Tabs.Panel key={bucket} value={bucket} pt={8}>
              {items.length === 0 ? (
                <Text size="sm" c="dimmed">
                  {t('Empty')}
                </Text>
              ) : (
                <Stack gap={6}>
                  {selectable && (
                    <Group gap={6} justify="space-between">
                      <Group gap={6}>
                        <Button
                          size="xs"
                          variant="light"
                          onClick={() => setTabDeselected(true)}
                        >
                          {t('Filters.SelectAll')}
                        </Button>
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() => setTabDeselected(false)}
                        >
                          {t('Filters.DeselectAll')}
                        </Button>
                      </Group>
                      <Text size="xs" c="dimmed">
                        {t('Filters.SelectedInTab', {
                          selected: items.filter(
                            (d) => !deselectedIds.has(d.id)
                          ).length,
                          total: items.length,
                        })}
                      </Text>
                    </Group>
                  )}
                  <Box
                    className={`${classes.triageGrid} ${classes.triageListHeader}`}
                    aria-hidden="true"
                  >
                    <span className={classes.cellCheck} />
                    <span className={classes.cellIcon} />
                    <Text
                      size="xs"
                      fw={600}
                      c="dimmed"
                      className={classes.cellInfo}
                    >
                      {t('Row.Headers.Disc')}
                    </Text>
                    <Text
                      size="xs"
                      fw={600}
                      c="dimmed"
                      className={classes.cellCharacters}
                    >
                      {t('Row.Headers.Characters')}
                    </Text>
                    <Text
                      size="xs"
                      fw={600}
                      c="dimmed"
                      className={classes.cellScore}
                    >
                      {t('Row.Headers.Score')}
                    </Text>
                    <Text
                      size="xs"
                      fw={600}
                      c="dimmed"
                      className={classes.cellVerdict}
                    >
                      {t('Row.Headers.Verdict')}
                    </Text>
                    <Text
                      size="xs"
                      fw={600}
                      c="dimmed"
                      className={classes.cellOverride}
                    >
                      {t('Row.Headers.Override')}
                    </Text>
                    <span className={classes.cellExpand} />
                  </Box>
                  <ScrollArea.Autosize mah={560}>
                    <Stack gap={4}>
                      {pageDecisions.map((decision) => (
                        <TriageRow
                          key={decision.id}
                          decision={decision}
                          selected={
                            selectable
                              ? !deselectedIds.has(decision.id)
                              : undefined
                          }
                          onToggleSelected={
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
                    </Stack>
                  </ScrollArea.Autosize>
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
              )}
            </Tabs.Panel>
          )
        })}
      </Tabs>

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
    </Stack>
  )
}
