import { SandboxStorage } from '@zenless-optimizer/common/database'
import { ZzzDatabase } from '@zenless-optimizer/zzz/db'
import { useDatabaseContext } from '@zenless-optimizer/zzz/db-ui'
import {
  mergeCapturedMaterials,
  parseCapturedMaterials,
} from '@zenless-optimizer/zzz/schema'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  LIVE_IMPORT_URL,
  LiveImportContext,
  type LiveImportSnapshot,
  type LiveImportStatus,
  zoodHasDiscUids,
} from './useLiveImport'

type Waiter = {
  afterRevision: number
  resolve: (snapshot: LiveImportSnapshot) => void
  reject: (error: Error) => void
  timer: number
}

// Owns the live-import WebSocket connection.
//
// Mounted once at the app root (inside `DatabaseProvider`), so navigating
// between pages never unmounts it and the connection stays up. UI such as
// `LiveImportCard` only reads state via `useLiveImport()` and never owns a
// socket of its own.
export function LiveImportProvider({ children }: { children: ReactNode }) {
  const { databases, database, setDatabase } = useDatabaseContext()
  const [enabled, setEnabled] = useState(
    () => localStorage.getItem('zzz_liveImport') === '1'
  )
  const [status, setStatus] = useState<LiveImportStatus>('disabled')
  const [lastImport, setLastImport] = useState<LiveImportSnapshot>()
  const [lastImportAt, setLastImportAt] = useState<number>()
  const [lastError, setLastError] = useState<string>()

  const databaseRef = useRef(database)
  databaseRef.current = database
  const databasesRef = useRef(databases)
  databasesRef.current = databases
  const setDatabaseRef = useRef(setDatabase)
  setDatabaseRef.current = setDatabase
  const revisionRef = useRef(0)
  const lastImportRef = useRef<LiveImportSnapshot | undefined>(undefined)
  const waitersRef = useRef<Waiter[]>([])

  const settleWaiters = useCallback((snapshot: LiveImportSnapshot) => {
    const remaining: Waiter[] = []
    for (const waiter of waitersRef.current) {
      if (snapshot.revision > waiter.afterRevision) {
        window.clearTimeout(waiter.timer)
        waiter.resolve(snapshot)
      } else remaining.push(waiter)
    }
    waitersRef.current = remaining
  }, [])

  const rejectWaiters = useCallback((message: string) => {
    const waiters = waitersRef.current
    waitersRef.current = []
    for (const waiter of waiters) {
      window.clearTimeout(waiter.timer)
      waiter.reject(new Error(message))
    }
  }, [])

  useEffect(() => {
    localStorage.setItem('zzz_liveImport', enabled ? '1' : '0')
  }, [enabled])

  useEffect(() => {
    if (!enabled) {
      setStatus('disabled')
      return
    }
    let ws: WebSocket | undefined
    let retryTimer: number | undefined
    let disposed = false

    const connect = () => {
      if (disposed) return
      setStatus('connecting')
      try {
        ws = new WebSocket(LIVE_IMPORT_URL)
      } catch {
        retryTimer = window.setTimeout(connect, 2000)
        return
      }
      ws.onopen = () => {
        if (!disposed) setStatus('connected')
      }
      ws.onclose = () => {
        if (disposed) return
        setStatus('connecting')
        rejectWaiters('Live import connection closed')
        retryTimer = window.setTimeout(connect, 2000)
      }
      ws.onmessage = (ev) => {
        const current = databaseRef.current
        const index = databasesRef.current.findIndex((d) => d === current)
        if (index < 0) return
        try {
          const zood = JSON.parse(ev.data as string)
          if (
            typeof zood !== 'object' ||
            zood === null ||
            (zood.format !== 'ZOD' && zood.format !== 'ZOOD')
          )
            return
          const hasUids = zoodHasDiscUids(zood)
          const playerUid =
            typeof (zood as { playerUid?: unknown }).playerUid === 'number'
              ? (zood as { playerUid: number }).playerUid
              : undefined
          const copyStorage = new SandboxStorage(undefined, 'zzz')
          copyStorage.copyFrom(current.storage)
          const importedDatabase = new ZzzDatabase(
            (index + 1) as 1 | 2 | 3 | 4,
            copyStorage
          )
          const result = importedDatabase.importZOOD(zood, false, false)
          importedDatabase.swapStorage(current)
          setDatabaseRef.current(index, importedDatabase)
          // Blocked when the snapshot would empty the database (e.g. a failed
          // capture), which leaves the last good inventory in place.
          importedDatabase.persistSlot()
          const revision = ++revisionRef.current
          const parsedMaterials = parseCapturedMaterials(
            (zood as { materials?: unknown }).materials
          )
          const mergedMaterials = mergeCapturedMaterials(
            lastImportRef.current?.materials,
            parsedMaterials
          )
          const hasMaterials = Object.keys(mergedMaterials).length > 0
          const snapshot: LiveImportSnapshot = {
            result,
            dbTotal: importedDatabase.discs.values.length,
            revision,
            hasUids,
            ...(playerUid !== undefined ? { playerUid } : {}),
            ...(hasMaterials ? { materials: mergedMaterials } : {}),
            discs: [...importedDatabase.discs.values],
          }
          lastImportRef.current = snapshot
          setLastImport(snapshot)
          setLastImportAt(Date.now())
          setLastError(undefined)
          settleWaiters(snapshot)
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e)
          setLastError(message)
          console.error('Failed to process live import message', e)
        }
      }
    }
    connect()

    return () => {
      disposed = true
      if (retryTimer) window.clearTimeout(retryTimer)
      ws?.close()
      rejectWaiters('Live import stopped')
    }
  }, [enabled, settleWaiters, rejectWaiters])

  const setEnabledPersisted = useCallback(
    (value: boolean) => setEnabled(value),
    []
  )

  const waitForSnapshot = useCallback(
    (afterRevision: number, timeoutMs = 30_000) =>
      new Promise<LiveImportSnapshot>((resolve, reject) => {
        // Resolve immediately when a newer snapshot already arrived between the
        // caller reading the baseline revision and registering a waiter.
        const latest = lastImportRef.current
        if (latest && latest.revision > afterRevision) {
          resolve(latest)
          return
        }
        const waiter: Waiter = {
          afterRevision,
          resolve,
          reject,
          timer: window.setTimeout(() => {
            waitersRef.current = waitersRef.current.filter((w) => w !== waiter)
            reject(new Error('Timed out waiting for a newer live snapshot'))
          }, timeoutMs),
        }
        waitersRef.current.push(waiter)
      }),
    []
  )

  const value = useMemo(
    () => ({
      enabled,
      setEnabled: setEnabledPersisted,
      status,
      lastImport,
      lastImportAt,
      lastError,
      waitForSnapshot,
    }),
    [
      enabled,
      setEnabledPersisted,
      status,
      lastImport,
      lastImportAt,
      lastError,
      waitForSnapshot,
    ]
  )

  return (
    <LiveImportContext.Provider value={value}>
      {children}
    </LiveImportContext.Provider>
  )
}
