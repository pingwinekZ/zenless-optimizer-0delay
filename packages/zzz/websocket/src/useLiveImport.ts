import type { ICachedDisc, ImportResult } from '@zenless-optimizer/zzz/db'
import type { CapturedMaterials } from '@zenless-optimizer/zzz/schema'
import { createContext, useContext } from 'react'

export const LIVE_IMPORT_URL = 'ws://127.0.0.1:23313/ws'

export type LiveImportStatus = 'disabled' | 'connecting' | 'connected'

export type LiveImportSnapshot = {
  result: ImportResult
  dbTotal: number
  /** Monotonic counter, bumped for every snapshot successfully imported. */
  revision: number
  /**
   * True when the payload carried a uid on every disc. Min-Max requires this
   * so that discs can be correlated by game uid across snapshots.
   */
  hasUids: boolean
  /** Player uid from the snapshot, when the capture exported it. */
  playerUid?: number
  /**
   * Material balances reported by the packet capture, merged with previously
   * seen values so a missing key never resets a known balance to zero.
   */
  materials?: CapturedMaterials
  /** Discs exactly as imported from this snapshot. */
  discs: readonly ICachedDisc[]
}

export type LiveImportState = {
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  status: LiveImportStatus
  lastImport: LiveImportSnapshot | undefined
  lastImportAt: number | undefined
  /** Last malformed/failed message, cleared by the next good snapshot. */
  lastError: string | undefined
  /**
   * Resolves with the first snapshot whose revision is greater than
   * `afterRevision`. Rejects on timeout or when the connection drops.
   */
  waitForSnapshot: (
    afterRevision: number,
    timeoutMs?: number
  ) => Promise<LiveImportSnapshot>
}

// Provided by `LiveImportProvider`, which is mounted once at the app root so
// the connection outlives page navigation.
export const LiveImportContext = createContext<LiveImportState | undefined>(
  undefined
)

/**
 * Whether a raw ZOD payload carries a numeric game uid for every disc.
 * Used to reject snapshots that cannot support uid-based Min-Max tracking.
 * An empty `discs` array is accepted so tune-only runs can start on an
 * inventory with no owned discs; the array itself must still be present.
 */
export function zoodHasDiscUids(zood: unknown): boolean {
  if (typeof zood !== 'object' || zood === null) return false
  const discs = (zood as { discs?: unknown }).discs
  if (!Array.isArray(discs)) return false
  return discs.every(
    (disc) =>
      typeof disc === 'object' &&
      disc !== null &&
      Number.isInteger((disc as { uid?: unknown }).uid) &&
      ((disc as { uid: number }).uid ?? -1) >= 0
  )
}

// Live database sync over WebSocket.
//
// The capturer (zzz_packet_capture) broadcasts a full ZOD snapshot on every
// inventory change. Each snapshot is imported with replace semantics
// (keepNotInImport = false), so dismantled discs vanish from the database, and
// duplicate detection stays on (ignoreDups = false). Categories the capturer
// has no data for are null in the ZOD and are left untouched.
export function useLiveImport(): LiveImportState {
  const ctx = useContext(LiveImportContext)
  if (!ctx)
    throw new Error('useLiveImport must be used within LiveImportProvider')
  return ctx
}
