# Disc management (ZZZManager integration)

Two ways to push instructions to the local **ZZZManager** app
(`D:\AI\projects\zzz_ocr\ZZZManager`, plain HTTP on `http://127.0.0.1:8765`):

- **Disc management** on the Discs page (`app/src/page-discs/discManagement/`):
  triage every S-rank disc, then send lock / unlock / mark-as-discarded jobs.
- **Equip in game** on the Optimize page's Selected Build header
  (`app/src/page-optimize/Optimize/EquipInGameButton.tsx`): equip only the
  build's discs that the target character does not already wear.

The wire protocol lives in `app/src/discManager/` (shared by both features).
The authoritative API reference is `ZZZManager/docs/MANAGER_API.md`.

## Transport (`app/src/discManager/`)

- `types.ts` mirrors ZZZManager's DTOs (`DiscDto`, `JobStatus`, `JobResult`).
  Field names are binding — the manager binds with JSON.NET.
- `client.ts` wraps the endpoints: `GET /health`, `POST /lock`, `POST /equip`,
  `POST /dismantle`, `GET /status`, `GET /result`. There is no cancel endpoint.
- `useManagerJob.ts` runs commands one manager job at a time, polling `/status`
  every second and matching `jobId`. It never sleeps longer than 20 minutes.
  Commands are split with `chunkCommand` automatically at `MANAGER_MAX_BATCH`
  (300) instructions per job, matching the manager's default `MaxBatch`; there
  is no user-facing batch-size setting. Larger triages simply chain more jobs.
- `useManagerConnection.ts` polls `/health` while a dialog is open. A failed
  request is followed by a `no-cors` probe: a refused connection and a CORS
  rejection look identical to `fetch`, but `no-cors` succeeds only when the
  manager is listening. That separates "start ZZZManager" from "add your origin
  to ZZZManager's allowed origins".
- `SendJobModal.tsx` is the shared review → progress → result dialog. The
  caller supplies `commands`, the review node, warnings, `onApplied`, an
  optional `confirmLabel` checkbox gate (required for sends that include
  discards), and an optional `describeDisc`. After a finished run, failures can
  be retried on their own (`filterCommandsByDiscIds` keeps only failed ids) or
  copied as a text list.
- `applyOutcomes.ts` writes results back into our database for `success` and
  `already_correct` only: `lock` sets `lock: true`, `unlock` sets `lock: false`,
  `dismantle` sets `trash: true`, `equip` sets `location`. Failed instructions
  leave the local copy untouched.

### Disc fingerprint

`toDiscDto.ts` converts our `IDisc` to `DiscDto`. ZZZManager matches discs on
`setKey`, `slotKey`, `rarity`, `level`, `mainStatKey`, exact substat count, and
every substat by key plus:

- `value` within ±0.15 (display value, which our database does not store), or
- `upgrades` exactly.

We send **`upgrades` only and omit `value`**: supplying both makes the manager
check both, and a stale value would reject a disc whose roll counts match. The
instruction `id` is our `disc.id` (unique per job, echoed in results).

The manager validates discs (4 substats max, no duplicates, non-empty substats,
level within the rarity cap). `validateDiscForManager` applies the same checks
locally so bad discs are reported inline instead of coming back `not_found`
after a multi-minute inventory walk.

## Triage (`app/src/page-discs/discManagement/triage/`)

`engine.ts` scores every disc against every character using the existing
per-character scoring (`../scoring/characterInsights.ts`, shared with
`RelicInsight`) or that character's optional saved-build target, then assigns
one bucket:

| Bucket      | Meaning                                                                |
| ----------- | ---------------------------------------------------------------------- |
| `lock`      | Unlocked disc worth locking                                            |
| `unlock`    | Locked disc below the unlock threshold (when `sendUnlock` is on)       |
| `discard`   | Not trashed, below discard threshold and level guard                   |
| `keep`      | Nothing to do (already locked/unlocked/discarded, or above thresholds) |
| `protected` | Equipped discs, and discs with no character left to score against      |

Buckets are computed in this order: manual override → exclusions / unowned /
selected-only scope → equipped skip-protection (`protectEquipped`) → already
discarded (`trash`) → lock → unlock → discard → keep.

- **S rank only.** A and B ranks are bulk-dismantled in game.
- **Override** (`overrides`): per-disc manual pin `lock` / `keep` / `discard`
  that bypasses scoring and protections.
- **Protections**: `protectEquipped` (default on) skips equipped discs entirely
  (`protected`). Equipped discs are **never** marked as discarded even when
  `protectEquipped` is off; in that case they participate in scoring and lock
  suggestions, and a would-be discard becomes `keep` with `equippedProtected`.
  `protectLocked` (locked discs are never marked as discarded), `discardMinLevel`.
- **Excluded characters** (`excludedCharacters`): excluded characters are
  skipped completely, even when they have assigned saved-build targets. Saved
  build targets only change how non-excluded characters are scored.
- **Owned characters only** (`excludeUnownedCharacters`, off by default): when
  on, characters not added to the local roster on the Characters page
  (`database.chars.keys`) are skipped like exclusions, even if they have saved
  build targets or are picked in selected-only mode. If no character remains,
  every disc is `protected` (`noCharacters`).
- **Selected characters only** (`scoreOnlySelectedCharacters` + `selectedCharacters`):
  when on, only picked characters (minus exclusions and unowned characters)
  are scored, with exclusions still taking precedence. Default is off (all
  non-excluded characters).
- **Saved build targets**: a targeted character that is not excluded is scored
  with its saved builds instead of default character weights.
- **Character icons**: each row shows the characters that are truly good for the
  disc — they meet the lock thresholds (`maxPotential >= keepThreshold` or
  `currentScore >= lockCurrentThreshold`) — ordered by max potential. When none
  meet them, `bestCharacterKey` is kept as a muted fallback icon on
  lock/unlock/keep rows, and hidden on discard/protected rows. Manual pins can
  still show good-character icons if the disc meets the thresholds.
- **Thresholds**: `keepThreshold` (potential) combined with
  `lockCurrentThreshold` (current score) decides locking; `discardThreshold`
  (potential) decides marking; `unlockThreshold` is used when `sendUnlock` is
  on. `potentialMode` (`best` or `expected`) chooses whether threshold
  comparisons use the best-case max potential or the average-roll expected
  potential; the row still shows the current score over the active potential.
  `lockMinLevel` prevents locking low-level discs (keep, `lockLevelFiltered`),
  and `minCharactersForLock` requires that many characters to meet the lock
  thresholds (otherwise keep, `notEnoughCharacters`). Unlock precedence: a
  locked disc below `unlockThreshold` is bucketed as `unlock` before
  locked-discard protection / discard checks, so low locked discs are actually
  unlocked instead of landing in `lockedProtected`.

### Optional saved-build scoring

The selector at the top of Disc management lets you assign one or more saved
build targets to any character. Characters with targets are scored with every
listed build's optimization target and disc filters; characters without targets
keep their default per-character scoring unless selected-only mode restricts the
scope. With no targets set, scoring is unchanged.

- `scoring/buildScoring.ts` reconstructs each target build's character, team
  and six discs from the saved snapshot (with live database fallbacks), resolves
  the frame 0 optimization target (combo-aware), and measures each substat's
  one-roll delta through `computeBuildStats`. Deltas are normalized to weights
  with max 1.5, matching the character default weight range.
- The build's optimizer disc filters (`levelLow`/`levelHigh`, `setFilter2` and
  `setFilter4` as a set whitelist, `slot4`/`slot5`/`slot6` main stats, and
  `useEquipped`) are parsed defensively. For a targeted character, every listed
  build is considered for each disc; discs outside one build's pool still pass
  through the character's other builds and every other character. A disc is
  bucketed as **Protected** with a specific filter reason only when no build or
  default character can use it. Manual pins still override filters.
- Character-tab builds have no optimizer settings or team snapshot; they use
  the character's default stat weights and apply no extra filters.
- The per-character map `buildTargets: { [characterKey]: buildName[] }` is
  stored in `DiscTriageEntry` and kept on reset. Legacy single-build string
  values are normalized to one-element lists. If a selected build is later
  deleted, that character falls back to its remaining builds (or default
  scoring).
- Build preparation runs `computeBuildStats` for the base plus each substat, so
  it is memoized in `DiscManagement.tsx` and only recomputed when the target
  assignments or live character/team/disc/stat-weight data change (threshold
  edits reuse the prepared scorers).

### Quality tiers, demand quotas and statistics

- **Quality tiers** (`scoring/discQuality.ts`): every disc gets a tier from
  drop rarity, not from its score: `prime` / `solid` / `filler` / `fodder`.
  Rarity is the slot's main-stat drop probability times the chance that 4
  substat draws include at least as many wanted substats. Wanted substats are
  the character or build stats with at least half the top weight. Slots 1-3
  use their fixed main stat and looser thresholds; slots 4-6 use tighter ones.
  The row shows the tier badge (tooltip has the drop rarity), and the header
  quality chips filter the list by tier.
- **Supply/demand quotas**: discs are grouped by set, slot, main stat and
  wanted-substat signature. Demand counts eligible characters who accept that
  slot and main stat (each character once, split `1/N` when the slot accepts
  `N` main stats, rounded up). Within a group only the best pieces up to
  `demand + quotaMargin` are locked; `prime` discs always lock; `filler` discs
  are also capped by `fillerKeep`. Others that only passed the score thresholds
  stay in `keep` with reason `oversupply`. Saved-build set filters restrict a
  build's demand to its sets; default character scoring accepts every set.
  `quotaEnabled` turns the quota off (thresholds alone decide).
- **Statistics** (`computeTriageStatistics`, the header Statistics button):
  per set and slot shows demand, gap (demand not covered by prime or solid
  supply) and supply counts per tier, sorted by gap, plus totals and kept
  counts by tier.

### Rare patterns, floor and protection

These passes run after quota allocation. They only move `discard` / `unlock`
rows (and quota-losing unlocked rows for patterns) and never touch manual pins,
equipped rows or rows with an earlier protected reason.

- **Rare patterns** (`scoring/flexPatterns.ts`): a disc that contains every
  substat of an enabled pattern for its slot and main stat locks without build
  demand (`lock`, reason `rarePattern`, `flexPatternKey`). Curated patterns
  cover crit pairs on rare main stats (elemental/ATK%/HP%/DEF%/PEN on slot 5,
  energy/impact/anomaly mastery/ATK%/HP%/DEF% on slot 6, crit/anomaly
  proficiency on slot 4) and crit+crit damage+ATK% on slots 1-3. Users can add
  custom patterns (slot, main stat, 1-4 required substats) or turn any pattern
  off in the Rare patterns dialog; custom patterns and disabled keys live in
  `DiscTriageEntry` (`customFlexPatterns`, `disabledFlexPatterns`). Pattern drop
  chance comes from `computePatternRarity` in `discQuality.ts`. A locked disc
  that matches stays in `keep` with `alreadyLocked`.
- **Level protection** (`levelProtection`, default 0 = off): a piece at or
  above this level that would be discarded or unlocked moves to `protected`
  with reason `levelProtected`.
- **Concentration keep** (`concentrationKeep`, default off): a piece whose
  upgrade rolls (upgrades after the first roll per substat) total at least 3
  and put at least half of those rolls in one stat category (crit pair, ATK,
  HP, DEF, anomaly proficiency, PEN) moves to `protected` with reason
  `concentrationKeep`.
- **Set+slot floor** (`setSlotKeep`, default 3): at least this many pieces per
  set and slot are kept. Locked-keep, lock and protected rows count toward the
  floor; missing pieces are promoted from at-risk rows in comparator order to
  `protected` with reason `setSlotFloor`.
- **Stability tie-break**: the group comparator sorts by quality tier, then
  potential, then current score, then **already locked first**, then upgrade
  rolls, level and id. When a quota or floor is filled, an already locked piece
  wins a tie, so applying a result and running triage again does not propose
  lock/unlock swaps. Default `setSlotKeep` is 3 for new settings; tests that
  pin threshold behaviour set it to 0.

`commands.ts` turns the selected buckets into one merged manager command:

- Locks, unlocks and discards share one `POST /lock` request (optional
  `dismantle` list), so the manager filters and walks the inventory once and acts
  on both during the same scan.
- A locked discard target needs no separate unlock instruction: the manager
  unlocks it with T (verified) and then marks it with R, never sending R to a
  locked disc. `countTriageInstructions` keeps `unlock` as pure `unlock`-bucket
  count and reports locked discard targets as `implicitUnlock` for the notes;
  they add no extra instruction. Write-back of an applied `dismantle` result also
  clears the local `lock` flag.

### List controls and details

The panel is a two-pane review inbox: the bucket queue sits on the left and
shows the selected disc's full details on the right. The layout uses flush
bucket tabs, compact rows, and a single selection highlight instead of
expandable cards.

- **Header**: flush tabs for Lock / Unlock / Mark discarded / Keep / Protected
  with icons and counts (`filtered/total` while a filter is active). The top
  right holds the live connection badge and the Send button. The meta row under
  the tabs shows eligible characters, build targets, potential mode, thresholds,
  the instruction/job estimate, and the tools: **Scoring setup** (popover with
  the description and saved-build selector), **How it works** (guide dialog),
  **Rare patterns**, **Statistics**, and **Settings**.
- **Queue rows** (`TriageRow.tsx`): checkbox (actionable buckets only),
  set icon, set name, quality tier badge, pin marker, slot/main stat/level,
  bucket-colored dot with the reason line, up to three good-for character icons
  (click one to filter by that character; on narrow screens the opened detail
  shows all characters), the active potential above the current score, and an
  override menu (Auto / Keep / Lock / Discard). Rows outside actionable buckets
  have no checkbox.
- **Selection and keyboard**: clicking a row selects it; the detail pane follows.
  With the list focused, `ArrowUp` / `ArrowDown` move the selection. If the
  selected disc leaves the current filtered page, the first visible row becomes
  selected. On screens at or below 900px the detail pane is hidden and opens as
  a full-width drawer when a row is clicked.
- **Detail pane** (`TriageDetail.tsx`): set icon, name, tier and bucket badges,
  state badges (lock, equipped-by, marked, pinned), the reason callout,
  current → potential scores with a progress bar, the decision segmented
  control, an Include in send toggle for actionable buckets, substats with roll
  counts, character scores grouped by quality tier (up to 6 per tier, sorted by
  potential, tooltips include expected potential), and the deciding group
  block (wanted substats, characters, demand, keep limit, rank, tier supply
  counts) plus the state line.
- **Sorting**: potential (default), current score, level, set, or slot, with a
  descending/ascending toggle.
- **Filters**: the search box covers set/slot/main stat/level/id. The Filters
  button opens one popover with "good for character" (must be listed in
  `characterKeys`), set multi-select, slot chips, state chips (locked, equipped,
  pinned, marked), and minimum potential. Quality tier chips stay visible above
  the queue. A Showing count and Clear filters action appear while filters are
  active.
- **Pagination**: rows per page 25 / 50 / 100 inside the left pane footer; the
  list scrolls in a 640px `ScrollArea`.
- **Per-row inclusion**: actionable rows carry a checkbox and the detail pane
  has an Include in send toggle; selected ids are tracked as a deselected set,
  so new triage results default to included. "Include all shown" / "Exclude all
  shown" apply to the current tab's filtered rows. Only selected rows are sent.
- **Settings drawer**: edits a local draft so nothing is saved until Apply;
  Cancel/Close discards the draft. Preset cards (Conservative / Balanced /
  Cleanup) are selectable and the status shows the active preset, what it was
  modified from, or "Custom settings", plus an unsaved-changes badge. A live
  projected-impact footer recomputes bucket counts (`from → to`) from the draft
  and warns when `discardThreshold >= keepThreshold`. Reset stages defaults in
  the draft while preserving port, pins, and build targets; Apply writes only
  changed fields.
- **Send**: the Send button shows the instruction/job estimate next to the
  scope badges, and sends that include discards require confirming the
  mark-as-discarded checkbox.

### Performance

Opening the section must stay responsive with ~2,000 discs and ~60 characters.
`DiscManagement.tsx` sets `keepMounted={false}` so the panel only mounts while
open. `characterInsights.ts` precomputes each character's roll-candidate order
and max-roll denominator once, and `createTriageScorer` reports per-character
scores (current, max, expected) through a callback; `computeTriage` keeps them
on each decision for tooltips/details without re-scoring. Scored inventories
drop from seconds to tens of milliseconds; keep row pages small because
Mantine controls still dominate dev-mode render time.

### Discard mark semantics

`POST /dismantle` only sets the in-game discard (trash) mark. It never opens the
dismantle screen or removes a disc, and the request has no `confirm` field. The
UI treats it as **mark as discarded** (`trash: true`) and asks for confirmation
before marking discs; the player removes marked discs in the game. The manager
also accepts an `unmark` list, but triage has no unmark bucket, so the app only
sends `dismantle`.

## Equip in game

`EquipInGameButton` in `SelectedBuildPanel.tsx` (non-theoretical builds only)
sends `POST /equip` with the build's discs and `location: characterKey`. It is
disabled unless the build has a disc in all six slots, and any disc failing
`validateDiscForManager` blocks the send with an inline reason.

- Only discs **not already equipped by the target character** are sent; a slot
  whose build disc has `location === characterKey` is skipped. If only slot 3
  differs, the job contains one slot-3 equip instruction. Discs already
  equipped on another character are still included (the manager moves them),
  and each included disc is validated and listed in the review dialog.
- When every disc in the build is already equipped by the target, the button
  is disabled with the "already equipped" tooltip.
- Write-back of an equip outcome moves the target disc to the character and
  `DiscDataManager` moves any replaced slot disc out (or swaps it to the target
  disc's previous owner), matching the manager's slot replacement.

Manager constraints worth remembering:

- The target agent must be owned. A locked (not owned) character's slot list
  does not open, so the instruction returns `ui_error` without changing a disc.
- The manager finds the agent by reading the name in the agent bar and walking
  it with the left/right arrows (up to `AgentArrowSteps`, 80, per direction).
  The agent does not need to be first in the roster, and roster tiles are not
  clicked.
- Each slot list is filtered to the wanted disc's set and walked page by page
  (up to `EquipListPages`, 40, stopping at the bottom), so the disc does not
  need to be on page 1. If the filter cannot be set, the full list is scrolled
  from the top.
- Agent keys come from the manager's `ScannerFiles/characters.json`; the
  manager matches the whole in-game name (with a small OCR edit distance), not
  a substring.

## Settings storage

`DiscTriageEntry` (`packages/zzz/db/src/Database/DataEntries/DiscTriageEntry.ts`)
stores thresholds, `potentialMode`, `lockMinLevel`, `minCharactersForLock`,
port, excluded characters, owned-only and selected-only character scope,
overrides and the per-character `buildTargets` map (character → list of build
names) in the database (`database.discTriage`), so
they persist and travel with database import/export. Its key is `triage`
(`zzz_triage`), deliberately **not**
`disc_triage`: the `zzz_disc_` prefix is reserved for legacy per-disc keys that
slot migration parses as discs. `zzz_triage` is listed in
`legacyStorageEntryKeys` so migration cleans it up with the rest.

## Deployment notes

- `localhost` / `127.0.0.1` origins are allowed by ZZZManager by default. The
  app is also deployed on a public HTTPS site; that origin must be added to the
  manager's allowed origins, otherwise requests fail with `403` and the UI shows
  the "origin blocked" badge with the current origin.
- HTTPS → `http://127.0.0.1` is allowed by browsers (loopback is considered a
  potentially trustworthy origin). Chrome's Private Network Access may require
  the manager to answer preflights with
  `Access-Control-Allow-Private-Network: true`.
