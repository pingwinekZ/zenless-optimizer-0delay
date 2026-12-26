import type { CharacterKey } from '@zenless-optimizer/zzz/consts'
import type { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import { appliedStatuses, type InstructionOutcome } from './types'

/**
 * Write manager results back into the database.
 *
 * Only instructions the manager reports as carried out are applied; anything
 * `not_found` or failed leaves the local copy alone, which keeps the next
 * triage run honest about what the game actually holds.
 */
export function applyInstructionOutcomes(
  database: ZzzDatabase,
  outcomes: readonly InstructionOutcome[]
) {
  for (const outcome of outcomes) {
    if (!appliedStatuses.includes(outcome.result.status)) continue
    const disc = database.discs.get(outcome.discId)
    if (!disc) continue
    switch (outcome.action) {
      case 'lock':
        if (!disc.lock) database.discs.set(outcome.discId, { lock: true })
        break
      case 'unlock':
        if (disc.lock) database.discs.set(outcome.discId, { lock: false })
        break
      case 'dismantle':
        // Marking discards a locked disc through an unlock first, so it ends unlocked.
        if (!disc.trash || disc.lock)
          database.discs.set(outcome.discId, { trash: true, lock: false })
        break
      case 'equip':
        if (outcome.location && disc.location !== outcome.location)
          database.discs.set(outcome.discId, {
            location: outcome.location as CharacterKey,
          })
        break
      case 'tune':
      case 'upgrade':
        // Disc state (new disc, level, rolled substats) is only authoritative
        // from the live-import snapshot; Min-Max confirms postconditions there.
        break
    }
  }
}
