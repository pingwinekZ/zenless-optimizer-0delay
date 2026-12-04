import type { DiscSetKey } from '@zenless-optimizer/zzz/consts'

/**
 * Why a theoretical-max recipe space cannot be generated from the current disc
 * set filter, or `null` when it can.
 *
 * Every recipe bakes in one 4-piece set plus one 2-piece set for the remaining
 * slots, so the generator needs exactly one 4p set and at least one 2p set.
 * With either side empty the pool comes back empty, which otherwise surfaces
 * only as a silent "0 results" run — callers use this to block the run and
 * explain what is missing instead.
 */
export type TheoreticalFilterIssue = 'needs4p' | 'needs2p'

export function theoreticalMaxFilterIssue(
  setFilter2: readonly DiscSetKey[] | undefined,
  setFilter4: readonly DiscSetKey[] | undefined
): TheoreticalFilterIssue | null {
  // More than one 4p set is rejected too: the compact recipe descriptor stores
  // a single 4p set, so extra selections would be silently ignored.
  if ((setFilter4?.length ?? 0) !== 1) return 'needs4p'
  if (!setFilter2?.length) return 'needs2p'
  return null
}
