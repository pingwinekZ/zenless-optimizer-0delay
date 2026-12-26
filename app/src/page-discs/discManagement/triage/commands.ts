import { toDiscDto } from '../../../discManager/toDiscDto'
import type { JobItem, ManagerCommand } from '../../../discManager/types'
import type { TriageDecision } from './engine'

/**
 * Turn the triage buckets into one merged manager job.
 *
 * Lock, unlock and discard instructions share one `/lock` request because
 * ZZZManager walks the inventory once per job and that walk dominates the
 * runtime. A discard target that is locked in game is unlocked first by the
 * manager (T, then R), so it needs no separate unlock instruction.
 */
export function buildTriageCommands(
  decisions: readonly TriageDecision[]
): ManagerCommand[] {
  const lock: JobItem[] = []
  const unlock: JobItem[] = []
  const discard: JobItem[] = []

  for (const decision of decisions) {
    const dto = toDiscDto(decision.disc, decision.id)
    if (decision.bucket === 'lock') lock.push({ id: decision.id, dto })
    else if (decision.bucket === 'unlock') unlock.push({ id: decision.id, dto })
    else if (decision.bucket === 'discard') {
      discard.push({ id: decision.id, dto: { ...dto, lock: false } })
    }
  }

  if (lock.length === 0 && unlock.length === 0 && discard.length === 0)
    return []
  return [{ kind: 'lock', lock, unlock, dismantle: discard }]
}

export function countTriageInstructions(decisions: readonly TriageDecision[]) {
  let lock = 0
  let unlock = 0
  let discard = 0
  let implicitUnlock = 0
  for (const decision of decisions) {
    if (decision.bucket === 'lock') lock++
    else if (decision.bucket === 'unlock') unlock++
    else if (decision.bucket === 'discard') {
      discard++
      // A locked disc pinned for discarding is unlocked first by the manager in
      // the same instruction; it stays in the discard bucket and adds no
      // separate instruction.
      if (decision.disc.lock) implicitUnlock++
    }
  }
  return { lock, unlock, discard, implicitUnlock }
}
