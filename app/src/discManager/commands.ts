import type { IDisc } from '@zenless-optimizer/zzz/zood'
import { toDiscDto } from './toDiscDto'
import type {
  EquipCommand,
  JobItem,
  ManagerCommand,
  TuneCommand,
  UpgradeCommand,
} from './types'

/**
 * Drop discs already equipped by the target character. Equipping is per slot,
 * so a disc whose `location` is already `location` needs no instruction; any
 * slot wearing a different (or no) disc stays in the list.
 */
export function filterEquipEntriesForTarget<
  T extends { disc: Pick<IDisc, 'location'> },
>(entries: readonly T[], location: string): T[] {
  return entries.filter((entry) => entry.disc.location !== location)
}

/**
 * Build an equip command for a single character.
 *
 * `location` is the target agent key; ZZZManager resolves it through its own
 * `characters.json` and matches the whole agent name while it walks the roster.
 */
export function buildEquipCommand(
  discs: readonly { id: string; disc: IDisc }[],
  location: string
): EquipCommand | null {
  if (discs.length === 0) return null
  return {
    kind: 'equip',
    equip: discs.map(({ id, disc }) => ({
      item: { id, dto: toDiscDto(disc, id) },
      location,
    })),
  }
}

/** Fields needed to create one random tuned disc (Min-Max always tunes x1). */
export type TuneBlueprintSpec = {
  setKey: string
  /** `"1"`-`"6"` to target a partition, or `"random"` for a random partition. */
  slotKey: string
}

/** Build a single-instruction Advanced Tuning command with no stat selectors. */
export function buildTuneCommand(
  id: string,
  spec: TuneBlueprintSpec
): TuneCommand {
  return {
    kind: 'tune',
    tune: [
      {
        id,
        setKey: spec.setKey,
        slotKey: spec.slotKey,
        count: 1,
        after: 'return',
      },
    ],
  }
}

/**
 * Build a single-instruction upgrade command. The disc is matched by its
 * manager fingerprint, so no equip step is required first; `location` is the
 * agent key whose Equipment screen the manager opens, and it is required even
 * when the target disc is not equipped.
 */
export function buildUpgradeCommand(
  item: JobItem,
  location: string,
  targetLevel: number
): UpgradeCommand {
  return {
    kind: 'upgrade',
    upgrade: [
      {
        item,
        location,
        targetLevel,
      },
    ],
  }
}

/**
 * ZZZManager rejects a job with more than `MaxBatch` instructions; its
 * default is 300. Jobs are chained automatically instead of exposing a batch
 * size setting, so a large triage report simply becomes several jobs.
 */
export const MANAGER_MAX_BATCH = 300

/**
 * Split a command into per-job batches.
 */
export function chunkCommand(
  command: ManagerCommand,
  maxBatch: number = MANAGER_MAX_BATCH
): ManagerCommand[] {
  const size = Math.max(1, Math.floor(maxBatch))
  if (command.kind === 'lock') {
    const flat = [
      ...command.lock.map((item) => ({ action: 'lock' as const, item })),
      ...command.unlock.map((item) => ({ action: 'unlock' as const, item })),
      ...(command.dismantle ?? []).map((item) => ({
        action: 'dismantle' as const,
        item,
      })),
    ]
    const chunks: ManagerCommand[] = []
    for (let i = 0; i < flat.length; i += size) {
      const slice = flat.slice(i, i + size)
      chunks.push({
        kind: 'lock',
        lock: slice
          .filter((entry) => entry.action === 'lock')
          .map((entry) => entry.item),
        unlock: slice
          .filter((entry) => entry.action === 'unlock')
          .map((entry) => entry.item),
        dismantle: slice
          .filter((entry) => entry.action === 'dismantle')
          .map((entry) => entry.item),
      })
    }
    return chunks
  }
  if (command.kind === 'dismantle') {
    const chunks: ManagerCommand[] = []
    for (let i = 0; i < command.dismantle.length; i += size)
      chunks.push({
        kind: 'dismantle',
        dismantle: command.dismantle.slice(i, i + size),
      })
    return chunks
  }
  if (command.kind === 'equip') {
    const chunks: ManagerCommand[] = []
    for (let i = 0; i < command.equip.length; i += size)
      chunks.push({ kind: 'equip', equip: command.equip.slice(i, i + size) })
    return chunks
  }
  if (command.kind === 'tune') {
    const chunks: ManagerCommand[] = []
    for (let i = 0; i < command.tune.length; i += size)
      chunks.push({ kind: 'tune', tune: command.tune.slice(i, i + size) })
    return chunks
  }
  const chunks: ManagerCommand[] = []
  for (let i = 0; i < command.upgrade.length; i += size)
    chunks.push({
      kind: 'upgrade',
      upgrade: command.upgrade.slice(i, i + size),
    })
  return chunks
}

/**
 * Keep only the instructions for the given disc ids, dropping commands that
 * end up empty. Used to retry the instructions that failed in a finished run.
 */
export function filterCommandsByDiscIds(
  commands: readonly ManagerCommand[],
  discIds: ReadonlySet<string>
): ManagerCommand[] {
  const result: ManagerCommand[] = []
  for (const command of commands) {
    if (command.kind === 'lock') {
      const lock = command.lock.filter((item) => discIds.has(item.id))
      const unlock = command.unlock.filter((item) => discIds.has(item.id))
      const dismantle = (command.dismantle ?? []).filter((item) =>
        discIds.has(item.id)
      )
      if (lock.length > 0 || unlock.length > 0 || dismantle.length > 0)
        result.push({ kind: 'lock', lock, unlock, dismantle })
    } else if (command.kind === 'dismantle') {
      const dismantle = command.dismantle.filter((item) => discIds.has(item.id))
      if (dismantle.length > 0) result.push({ kind: 'dismantle', dismantle })
    } else if (command.kind === 'equip') {
      const equip = command.equip.filter((entry) => discIds.has(entry.item.id))
      if (equip.length > 0) result.push({ kind: 'equip', equip })
    } else if (command.kind === 'tune') {
      const tune = command.tune.filter(
        (instruction) => !!instruction.id && discIds.has(instruction.id)
      )
      if (tune.length > 0) result.push({ kind: 'tune', tune })
    } else {
      const upgrade = command.upgrade.filter((entry) =>
        discIds.has(entry.item.id)
      )
      if (upgrade.length > 0) result.push({ kind: 'upgrade', upgrade })
    }
  }
  return result
}

/** How many instructions a command sends, across all of its lists. */
export function commandInstructionCount(command: ManagerCommand) {
  if (command.kind === 'lock')
    return (
      command.lock.length +
      command.unlock.length +
      (command.dismantle?.length ?? 0)
    )
  if (command.kind === 'dismantle') return command.dismantle.length
  if (command.kind === 'equip') return command.equip.length
  if (command.kind === 'tune') return command.tune.length
  return command.upgrade.length
}

/** How many manager jobs the given commands turn into at `maxBatch`. */
export function commandJobCount(
  commands: readonly ManagerCommand[],
  maxBatch: number = MANAGER_MAX_BATCH
) {
  const size = Math.max(1, Math.floor(maxBatch))
  return commands.reduce(
    (jobs, command) =>
      jobs + Math.ceil(commandInstructionCount(command) / size),
    0
  )
}
