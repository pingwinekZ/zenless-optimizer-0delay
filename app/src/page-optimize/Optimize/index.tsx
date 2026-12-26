import { Flex, Loader, Stack, Text } from '@mantine/core'
import { useDataManagerBase } from '@zenless-optimizer/common/database-ui'
import { DeferCreate, DeferCreateProvider } from '@zenless-optimizer/common/ui'
import {
  type GeneratedBuild,
  getTeamFrame0,
  type ICachedDisc,
  type StatFilters,
} from '@zenless-optimizer/zzz/db'
import {
  OptConfigContext,
  OptConfigProvider,
  useCharacterContext,
  useDatabaseContext,
  useTeam,
} from '@zenless-optimizer/zzz/db-ui'
import { useZzzCalcContext } from '@zenless-optimizer/zzz/formula-ui'
import type { TheoreticalFilterIssue } from '@zenless-optimizer/zzz/solver'
import { theoreticalMaxFilterIssue } from '@zenless-optimizer/zzz/solver'
import { buildRowId } from '@zenless-optimizer/zzz/solver/buildStatsUtils'
import { getCharStat } from '@zenless-optimizer/zzz/stats'
import { DiscEditorModal } from '@zenless-optimizer/zzz/ui'
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useResponsive } from '../hooks'
import type { StatDisplay } from '../Sidebar'
import { useOptimizerDisplayStore } from '../stores/useOptimizerDisplayStore'
import { useOptModeStore } from '../stores/useOptModeStore'
import { nextSelectedBuild } from './buildSelection'
import { ExpandedDataPanel } from './ExpandedDataPanel'
import { useEngineSelection } from './engineSelection'
import { MinMaxDialog } from './MinMaxDialog'
import { OptimizerForm } from './OptimizerForm'
import { OptimizerGrid } from './OptimizerGrid'
import { OptimizerSidebarPanel } from './OptimizerSidebarPanel'
import { SelectedBuildPanel } from './SelectedBuildPanel'
import { materializeReturnedDiscs } from './solverResults'
import { useBuildActions } from './useBuildActions'
import { useBuildAnalysis } from './useBuildAnalysis'
import { useDiscPools } from './useDiscPools'
import { useSolverRun } from './useSolverRun'
import { useTheoreticalDiscStore } from './useTheoreticalDiscStore'
import { useTheoreticalReference } from './useTheoreticalReference'

export default function Optimize() {
  const { key: characterKey } = useCharacterContext()!
  const team = useTeam(characterKey)!
  const { database } = useDatabaseContext()
  const mate = team.teammates.find((t) => t.characterKey === characterKey)
  const optConfigId = mate?.optConfigId

  useEffect(() => {
    if (!optConfigId) {
      const newOptConfigId = database.optConfigs.new({
        wEngineTypes: [getCharStat(characterKey).specialty],
      })
      database.teams.setTeammateOptConfigId(
        characterKey,
        characterKey,
        newOptConfigId
      )
    }
  }, [optConfigId, characterKey, database])

  if (!optConfigId) return null
  return (
    <OptConfigProvider optConfigId={optConfigId}>
      <OptimizeWrapper />
    </OptConfigProvider>
  )
}

function OptimizeWrapper() {
  const { database } = useDatabaseContext()
  const calc = useZzzCalcContext()
  const character = useCharacterContext()!
  const { key: characterKey } = character
  const team = useTeam(characterKey)!
  const { tag: target } = getTeamFrame0(team)
  const { optConfig, optConfigId } = useContext(OptConfigContext)
  const { engine, setEngine } = useEngineSelection(
    optConfig.engine,
    optConfigId,
    database
  )
  const statFiltersRef = useRef<StatFilters>(optConfig.statFilters ?? [])

  // Keep the stat filter ref in sync with the persisted config (e.g. when a
  // preset replaces the stat filters) so optimizer runs use the latest values.
  useEffect(() => {
    statFiltersRef.current = optConfig.statFilters ?? []
  }, [optConfig.statFilters])

  // Sidebar display state — individual subscriptions to stable setter functions
  // avoids re-rendering on unrelated store changes
  const setPermutationDetails = useOptimizerDisplayStore(
    (s) => s.setPermutationDetails
  )
  const setPermutations = useOptimizerDisplayStore((s) => s.setPermutations)
  const setPermutationsSearched = useOptimizerDisplayStore(
    (s) => s.setPermutationsSearched
  )
  const setPermutationsResults = useOptimizerDisplayStore(
    (s) => s.setPermutationsResults
  )
  const setOptimizationInProgress = useOptimizerDisplayStore(
    (s) => s.setOptimizationInProgress
  )
  const setOptimizerStartTime = useOptimizerDisplayStore(
    (s) => s.setOptimizerStartTime
  )
  const setOptimizerEndTime = useOptimizerDisplayStore(
    (s) => s.setOptimizerEndTime
  )
  const setOptimizerProgress = useOptimizerDisplayStore(
    (s) => s.setOptimizerProgress
  )

  // Theoretical max / potentially-best mode toggles — persisted per
  // character (see useOptModeStore) so a page switch or refresh keeps
  // displaying the last result set the same way the run produced it.
  // The two modes are mutually exclusive (enforced in the store):
  // theoretical ignores real discs entirely, while potentially-best boosts
  // real discs to their max potential.
  const useTheoreticalMax = useOptModeStore(
    (s) => s.modes[characterKey]?.theoretical ?? false
  )
  const usePotentialBest = useOptModeStore(
    (s) => s.modes[characterKey]?.potential ?? false
  )
  const setTheoreticalMode = useOptModeStore((s) => s.setTheoretical)
  const setPotentialMode = useOptModeStore((s) => s.setPotential)
  const setUseTheoreticalMax = useCallback(
    (v: boolean) => setTheoreticalMode(characterKey, v),
    [setTheoreticalMode, characterKey]
  )
  const setUsePotentialBest = useCallback(
    (v: boolean) => setPotentialMode(characterKey, v),
    [setPotentialMode, characterKey]
  )

  // Theoretical max bakes exactly one 4-piece and at least one 2-piece set into
  // every recipe. Without them the generated pool is empty, which used to show
  // up only as a silent "0 results" run, so block Start and explain why.
  const theoreticalFilterIssue = useMemo<TheoreticalFilterIssue | null>(
    () =>
      useTheoreticalMax
        ? theoreticalMaxFilterIssue(optConfig.setFilter2, optConfig.setFilter4)
        : null,
    [useTheoreticalMax, optConfig.setFilter2, optConfig.setFilter4]
  )

  // Theoretical max disc cache — maps fake disc IDs to ICachedDisc for stat computation
  // Uses a ref for synchronous access (avoids race with batchComputeBuildStats)
  // and React state for triggering re-renders
  const {
    theoreticalDiscMapRef,
    enrichedValuesRef,
    theoreticalDiscMap,
    setTheoreticalDiscMap,
    runRecipeMetaRef,
    persistedRecipesRef,
    discMapIdentityRef,
    recipeMetaRef,
  } = useTheoreticalDiscStore()

  // Stat display toggle (combat vs basic stats in grid)
  const [statDisplay, setStatDisplay] = useState<StatDisplay>('combat')

  // Search space: disc pools per slot, wengine keys to sweep, and the
  // permutation counts the sidebar reports.
  const {
    discsBySlot,
    filteredWengineKeys,
    totalPermutations,
    potentialDiscMap,
  } = useDiscPools({
    database,
    characterKey,
    equippedWengineKey: character.wengineKey,
    optConfig,
    usePotentialBest,
    setPermutationDetails,
    setPermutations,
  })

  // Bumped by a completed solver run to force the grid to re-sort
  const [sortTrigger, setSortTrigger] = useState(0)

  const { optimizing, progress, onOptimize, onCancel } = useSolverRun({
    calc,
    target,
    team,
    character,
    characterKey,
    statFiltersRef,
    useTheoreticalMax,
    database,
    optConfig,
    optConfigId,
    filteredWengineKeys,
    discsBySlot,
    engine,
    setOptimizationInProgress,
    setOptimizerStartTime,
    setOptimizerEndTime,
    setOptimizerProgress,
    setPermutationsSearched,
    setPermutationsResults,
    setPermutationDetails,
    setPermutations,
    setSortTrigger,
    theoreticalDiscMapRef,
    setTheoreticalDiscMap,
    runRecipeMetaRef,
    persistedRecipesRef,
    discMapIdentityRef,
  })

  // Equipped build: the character's currently equipped discs + wengine (always first row)
  const equippedBuild = useMemo(
    (): GeneratedBuild => ({
      wengineKey: character.wengineKey || undefined,
      discIds: character.equippedDiscs,
      value: 0,
    }),
    [character.wengineKey, character.equippedDiscs]
  )

  // Selected build for disc preview below grid — start with equipped build by default
  const [selectedBuild, setSelectedBuild] =
    useState<GeneratedBuild>(equippedBuild)

  // Update progress in sidebar. Only 'Searched' tracks solver progress;
  // 'Results' is the number of builds the run returned and must never be
  // derived from the computed-permutation counter.
  useEffect(() => {
    if (progress) {
      setPermutationsSearched(progress.computed)
      if (totalPermutations > 0) {
        setOptimizerProgress(
          progress.computed / (progress.computed + progress.remaining || 1)
        )
      }
    }
  }, [
    progress,
    totalPermutations,
    setPermutationsSearched,
    setOptimizerProgress,
  ])

  // Get generated builds for the grid (reactive — updates when list changes)
  const generatedBuildList =
    useDataManagerBase(
      database.generatedBuildList,
      optConfig.generatedBuildListId ?? ''
    ) || undefined

  // Generated builds only (used as main grid rows)
  const allBuilds = useMemo(
    () => generatedBuildList?.builds ?? [],
    [generatedBuildList?.builds]
  )

  // Theoretical results are half-persisted: the build list (with its
  // `recipe_*` disc ids) is stored in the database, but the fake disc map
  // and recipe metadata live only in React state. Rebuild both from the
  // recipes stored with the list so theoretical rows keep their stats —
  // and summary/pinning keep working — after a page switch or refresh.
  // When the result-set identity changes (page/character switch), the map's
  // recipe layer first drops: recipe ids are only unique within a run, so
  // leftovers would let the new rows resolve to another run's discs.
  // Completed runs stamp the identity themselves, so their freshly
  // materialized (full) disc map is never rebuilt or re-statted here.
  useEffect(() => {
    const recipes = generatedBuildList?.recipes
    persistedRecipesRef.current = recipes ?? {}
    const identity = generatedBuildList
      ? `${optConfigId}:${generatedBuildList.buildDate}`
      : ''
    if (discMapIdentityRef.current === identity) return
    discMapIdentityRef.current = identity

    const current = theoreticalDiscMapRef.current
    const hasStaleRecipeDiscs = Object.keys(current).some((id) =>
      id.startsWith('recipe_')
    )
    const discs =
      generatedBuildList && recipes
        ? materializeReturnedDiscs(
            generatedBuildList.builds,
            (id) => recipes[id]
          )
        : {}
    if (!hasStaleRecipeDiscs && Object.keys(discs).length === 0) return
    // Non-recipe discs (pinned-reference `theoref_*` ids) are not tied to a
    // result set and survive the swap.
    const next: Record<string, ICachedDisc> = {}
    for (const [id, disc] of Object.entries(current))
      if (!id.startsWith('recipe_')) next[id] = disc
    Object.assign(next, discs)
    theoreticalDiscMapRef.current = next
    setTheoreticalDiscMap(next)
  }, [
    optConfigId,
    generatedBuildList,
    persistedRecipesRef,
    theoreticalDiscMapRef,
    setTheoreticalDiscMap,
    discMapIdentityRef,
  ])

  // Pinned theoretical reference for this character (reactive). Absent
  // means the reference feature stays invisible for this character.
  const pinnedReference =
    useDataManagerBase(database.theoReferences, characterKey) ?? undefined

  // Reset the selected build only when a genuinely new result set arrives
  // (new optimizer run or different build list). Unrelated DB updates must
  // keep the current selection so the grid stays on the user's chosen row.
  const resultIdentity = `${optConfig.generatedBuildListId}:${generatedBuildList?.buildDate ?? ''}`
  const lastResultIdentityRef = useRef(resultIdentity)
  useEffect(() => {
    const isNewResultSet = lastResultIdentityRef.current !== resultIdentity
    lastResultIdentityRef.current = resultIdentity
    setSelectedBuild((current) =>
      nextSelectedBuild({
        isNewResultSet,
        builds: generatedBuildList?.builds ?? [],
        useTheoreticalMax,
        equippedBuild,
        current,
        allBuilds,
      })
    )
  }, [
    resultIdentity,
    generatedBuildList?.builds,
    allBuilds,
    equippedBuild,
    useTheoreticalMax,
  ])

  // Form/config writes, equip, pin/unpin, clear-pins, stat-filter re-run.
  const {
    onResultLimitChange,
    onCharacterChange,
    onWengineChange,
    onReset,
    onEquip,
    onClearPins,
    onFilter,
    onPin,
  } = useBuildActions({
    database,
    optConfigId,
    character,
    characterKey,
    team,
    selectedBuild,
    allBuilds,
    lastBuildDate: generatedBuildList?.buildDate,
    statFiltersRef,
    theoreticalDiscMapRef,
  })

  // Pin the selected build as this character's perfect reference, and
  // rehydrate the disc map from a persisted reference on load.
  const { onPinReference } = useTheoreticalReference({
    selectedBuild,
    pinnedReference,
    database,
    character,
    characterKey,
    team,
    target,
    setFilter2: optConfig.setFilter2,
    setFilter4: optConfig.setFilter4,
    enrichedValuesRef,
    recipeMetaRef,
    theoreticalDiscMapRef,
    setTheoreticalDiscMap,
  })

  // Recompute per-build stats + the selected build's analysis payload.
  const {
    enrichedBuilds,
    isComputingStats,
    analysisData,
    isComputingAnalysis,
  } = useBuildAnalysis({
    equippedBuild,
    allBuilds,
    selectedBuild,
    character,
    characterKey,
    team,
    database,
    target,
    pinnedReference,
    setFilter2: optConfig.setFilter2,
    setFilter4: optConfig.setFilter4,
    theoreticalDiscMap,
    theoreticalDiscMapRef,
    enrichedValuesRef,
    usePotentialBest,
    potentialDiscMap,
  })

  const { t } = useTranslation('page_optimize')
  const { isMobileLayout } = useResponsive()
  const [minMaxOpen, setMinMaxOpen] = useState(false)

  if (generatedBuildList && generatedBuildList.builds.length > 0) {
    console.log(
      '[Display] useTheoreticalMax=',
      useTheoreticalMax,
      '| discIds[1]=',
      selectedBuild.discIds['1'],
      '| startsWith=',
      selectedBuild.discIds['1']?.startsWith('recipe_'),
      '| mapKeys=',
      Object.keys(theoreticalDiscMap).length,
      '| selectedValue=',
      selectedBuild.value
    )
  }

  return (
    <DeferCreateProvider enabled={true} resetKey={characterKey}>
      <Flex
        gap="md"
        align="flex-start"
        style={{
          width: '100%',
          paddingBottom: isMobileLayout ? 80 : 0,
        }}
      >
        {/* ─── Left Column: Form + Grid ─── */}
        <Stack gap="md" style={{ flex: 1, minWidth: 0 }}>
          {/* Form Area */}
          <OptimizerForm
            characterKey={characterKey}
            character={character}
            team={team}
            discsBySlot={discsBySlot}
            statFiltersRef={statFiltersRef}
            onCharacterChange={onCharacterChange}
            onWengineChange={onWengineChange}
            useTheoreticalMax={useTheoreticalMax}
            setUseTheoreticalMax={setUseTheoreticalMax}
            usePotentialBest={usePotentialBest}
            setUsePotentialBest={setUsePotentialBest}
            onOpenMinMax={() => setMinMaxOpen(true)}
            minMaxDisabled={useTheoreticalMax || !target || optimizing}
            minMaxDisabledReason={
              useTheoreticalMax
                ? t('minMax.blocked.theoretical')
                : !target
                  ? t('minMax.blocked.noTarget')
                  : t('minMax.blocked.optimizing')
            }
          />

          {/* Results Grid — kept mounted while stats recompute (overlay
              loader instead of unmount) so selection/scroll survive DB updates */}
          <DeferCreate>
            <div style={{ position: 'relative' }}>
              <OptimizerGrid
                builds={allBuilds}
                enrichedBuilds={enrichedBuilds}
                pinnedBuild={equippedBuild}
                statDisplay={statDisplay}
                sortTrigger={sortTrigger}
                specialityKey={getCharStat(characterKey).specialty}
                selectedBuildId={
                  selectedBuild ? buildRowId(selectedBuild) : undefined
                }
                onBuildSelect={(build) => {
                  setSelectedBuild(build)
                }}
              />
              {isComputingStats && (
                <Flex
                  align="center"
                  justify="center"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backgroundColor: 'rgba(0, 0, 0, 0.55)',
                    borderRadius: 6,
                    zIndex: 10,
                    gap: 8,
                    pointerEvents: 'none',
                  }}
                >
                  <Loader size="sm" />
                  <Text size="sm" c="dimmed">
                    {t('grid.computingStats', 'Computing build stats...')}
                  </Text>
                </Flex>
              )}
            </div>
          </DeferCreate>

          {/* Selected build preview — show recipe summary in theoretical mode, otherwise disc cards */}
          {selectedBuild && (
            <SelectedBuildPanel
              selectedBuild={selectedBuild}
              enrichedBuilds={enrichedBuilds}
              resolveRecipeMeta={recipeMetaRef.current}
              theoreticalDiscMap={theoreticalDiscMap}
              useTheoreticalMax={useTheoreticalMax}
              characterKey={characterKey}
              isPinned={!!pinnedReference}
              pinnedRecipeId={pinnedReference?.bestRecipe?.id}
              onPinReference={onPinReference}
            />
          )}

          {/* Optimization Results Analysis */}
          <DeferCreate>
            <ExpandedDataPanel
              analysisData={analysisData}
              isComputingAnalysis={isComputingAnalysis}
            />
          </DeferCreate>
        </Stack>

        {/* ─── Right Column: Sticky Sidebar (233px) + mobile bottom bar ─── */}
        <OptimizerSidebarPanel
          isMobileLayout={isMobileLayout}
          optimizing={optimizing}
          totalPermutations={totalPermutations}
          hasTarget={!!target}
          statDisplay={statDisplay}
          useTheoreticalMax={useTheoreticalMax}
          theoreticalFilterIssue={theoreticalFilterIssue}
          engine={engine}
          resultLimit={optConfig.maxBuildsToShow}
          selectedBuild={selectedBuild}
          characterKey={characterKey}
          onEngineChange={setEngine}
          onOptimize={onOptimize}
          onCancel={onCancel}
          onReset={onReset}
          onResultLimitChange={onResultLimitChange}
          onStatDisplayChange={setStatDisplay}
          onEquip={onEquip}
          onFilter={onFilter}
          onPin={onPin}
          onClearPins={onClearPins}
        />
      </Flex>

      {/* Disc editor modal (global, opened by clicking disc cards) */}
      <DiscEditorModal />
      <MinMaxDialog
        opened={minMaxOpen}
        onClose={() => setMinMaxOpen(false)}
        characterKey={characterKey}
        character={character}
        team={team}
        target={target}
        optConfig={optConfig}
        hasTarget={!!target}
        useTheoreticalMax={useTheoreticalMax}
      />
    </DeferCreateProvider>
  )
}
