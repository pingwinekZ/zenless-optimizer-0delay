/**
 * Wire types for the ZZZManager local HTTP API.
 *
 * These mirror `Core/DiscDto.cs` and `Core/JobModels.cs` in ZZZManager field for
 * field (the manager binds them with JSON.NET), so do not rename anything here
 * without changing the manager too. See `docs/dev/disc-management.md`.
 */

export type ManagerRarity = 'S' | 'A' | 'B'

export type DiscSubstatDto = {
  key: string
  /**
   * Number of rolls on this substat. The manager compares it for exact equality
   * when present, which is what we can supply from our own data (we do not
   * store display values). Never send `value` as well: it is an extra hard
   * check with a +/-0.15 tolerance, so sending both only adds a way to fail.
   */
  upgrades?: number
  value?: number
}

export type DiscDto = {
  /** Correlation id, echoed back in `JobResult.results[].id`. Must be unique per job. */
  id?: string
  setKey: string
  slotKey: string
  rarity: ManagerRarity
  level: number
  mainStatKey: string
  substats: DiscSubstatDto[]
  /** Owner character key; empty means unequipped. */
  location?: string
  lock?: boolean
}

/** Set by the Min-Max loop so the manager keeps its job indicator visible between jobs. */
type MinMaxJobFlag = {
  minMax?: boolean
}

export type LockRequest = MinMaxJobFlag & {
  lock: DiscDto[]
  unlock: DiscDto[]
  /** Optional merged triage list: discarded in the same job and scan (a locked disc is unlocked first). */
  dismantle?: DiscDto[]
  /** Optional extra list: clear the discard mark in the same job and scan. */
  unmark?: DiscDto[]
}

export type EquipInstruction = {
  disc: DiscDto
  /** Target agent key, or `''` to unequip. */
  location: string
}

export type EquipRequest = MinMaxJobFlag & {
  equip: EquipInstruction[]
}

export type DismantleRequest = MinMaxJobFlag & {
  dismantle: DiscDto[]
}

/** Advanced-Tuning request instruction (manager `TuneInstruction`). */
export type TuneInstruction = {
  id?: string
  setKey: string
  /** `"1"`–`"6"`, or `""` / `"random"` for a random partition. */
  slotKey: string
  mainStatKey?: string
  /** 0–2 distinct substat keys. */
  substats?: string[]
  count?: 1 | 10
  after?: 'return' | 'again'
}

export type TuneRequest = MinMaxJobFlag & {
  tune: TuneInstruction[]
}

/** Upgrade request instruction (manager `UpgradeInstruction`). */
export type UpgradeInstruction = {
  disc: DiscDto
  /** Agent key; falls back to `disc.location`. */
  location?: string
  /** Stage level (multiple of 3) or 0/omitted for the rarity cap. */
  targetLevel?: number
}

export type UpgradeRequest = MinMaxJobFlag & {
  upgrade: UpgradeInstruction[]
}

export type MinMaxStateResponse = {
  active: boolean
}

export type HealthResponse = {
  status: string
  enabled: boolean
  busy: boolean
  gameAlive: boolean
}

export type JobAccepted = {
  jobId: string
  total: number
}

export type InstructionStatus =
  | 'success'
  | 'already_correct'
  | 'not_found'
  | 'ocr_error'
  | 'ui_error'
  | 'aborted'

/** Statuses whose disc-level instruction can be treated as carried out. */
export const appliedStatuses: readonly InstructionStatus[] = [
  'success',
  'already_correct',
]

export type InstructionResult = {
  id: string
  status: InstructionStatus
  message?: string
}

export type ResultSummary = {
  total: number
  success: number
  already_correct: number
  not_found: number
  errors: number
  aborted: number
  note?: string
}

export type JobResult = {
  results: InstructionResult[]
  summary: ResultSummary
}

export type JobProgress = {
  completed: number
  total: number
  phase?: string
}

export type JobStatus =
  | { state: 'idle' }
  | { state: 'running'; jobId: string; progress?: JobProgress }
  | { state: 'completed'; jobId: string; summary?: ResultSummary }

/** What the app is trying to do, so results can be written back consistently. */
export type ManagerAction =
  'lock' | 'unlock' | 'dismantle' | 'equip' | 'tune' | 'upgrade'

export type JobItem = {
  /** Our disc id, sent as `DiscDto.id` and echoed back by the manager. */
  id: string
  dto: DiscDto
}

export type LockCommand = {
  kind: 'lock'
  lock: JobItem[]
  unlock: JobItem[]
  /** Optional merged triage list sent in the same job and scan. */
  dismantle?: JobItem[]
}

export type DismantleCommand = {
  kind: 'dismantle'
  dismantle: JobItem[]
}

export type EquipCommandItem = {
  item: JobItem
  /** Target agent key. */
  location: string
}

export type EquipCommand = {
  kind: 'equip'
  equip: EquipCommandItem[]
}

export type TuneCommand = {
  kind: 'tune'
  tune: TuneInstruction[]
}

export type UpgradeCommandItem = {
  item: JobItem
  location?: string
  targetLevel?: number
}

export type UpgradeCommand = {
  kind: 'upgrade'
  upgrade: UpgradeCommandItem[]
}

export type ManagerCommand =
  LockCommand | DismantleCommand | EquipCommand | TuneCommand | UpgradeCommand

/** The action a single instruction performs, for result write-back. */
export type InstructionAction = ManagerAction

export type InstructionOutcome = {
  discId: string
  action: InstructionAction
  result: InstructionResult
  /** Target character for equip instructions. */
  location?: string
}
