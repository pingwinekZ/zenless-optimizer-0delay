import type { DiscSubStatKey } from '@zenless-optimizer/zzz/consts'
import { discMaxLevel } from '@zenless-optimizer/zzz/consts'
import type { IDisc, ISubstat } from '@zenless-optimizer/zzz/zood'
import type { DiscDto, DiscSubstatDto } from './types'

/**
 * The substats we can describe to ZZZManager: real keys with at least one roll.
 *
 * The manager requires the substat *count* to match the OCR'd disc exactly, so
 * empty/zero-roll placeholders must never be sent.
 */
export function managerSubstats(disc: IDisc): ISubstat[] {
  return disc.substats.filter((sub) => sub.key !== '' && sub.upgrades > 0)
}

export type DiscIssue =
  | { code: 'noSubstats' }
  | { code: 'tooManySubstats'; count: number }
  | { code: 'duplicateSubstat'; statKey: string }
  | { code: 'statEqualsMain'; statKey: string }
  | { code: 'levelTooHigh'; level: number; max: number }

/**
 * Checks the rules ZZZManager enforces before it accepts a disc (`400` list).
 *
 * Checking locally turns a rejected job into an inline message, and matters most
 * for lock state: a disc that fails here would simply come back `not_found`
 * after a multi-minute inventory walk.
 */
export function validateDiscForManager(disc: IDisc): DiscIssue[] {
  const issues: DiscIssue[] = []
  const substats = managerSubstats(disc)

  if (substats.length === 0) issues.push({ code: 'noSubstats' })
  else if (substats.length > 4)
    issues.push({ code: 'tooManySubstats', count: substats.length })

  const seen = new Set<string>()
  for (const sub of substats) {
    if (seen.has(sub.key)) {
      issues.push({ code: 'duplicateSubstat', statKey: sub.key })
    } else seen.add(sub.key)
    if (sub.key === disc.mainStatKey)
      issues.push({ code: 'statEqualsMain', statKey: sub.key })
  }

  const max = discMaxLevel[disc.rarity]
  if (disc.level > max)
    issues.push({ code: 'levelTooHigh', level: disc.level, max })

  return issues
}

/**
 * Convert a local disc into the manager's wire format.
 *
 * `upgrades` is sent instead of `value`: we only know roll counts, and the
 * manager's substat matcher rejects a disc when a supplied field disagrees.
 */
export function toDiscDto(disc: IDisc, id?: string): DiscDto {
  const substats: DiscSubstatDto[] = managerSubstats(disc).map((sub) => ({
    key: sub.key as DiscSubStatKey,
    upgrades: sub.upgrades,
  }))
  return {
    ...(id ? { id } : {}),
    setKey: disc.setKey,
    slotKey: disc.slotKey,
    rarity: disc.rarity,
    level: disc.level,
    mainStatKey: disc.mainStatKey,
    substats,
    location: disc.location,
    lock: disc.lock,
  }
}
