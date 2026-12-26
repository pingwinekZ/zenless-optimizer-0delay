import { useCallback, useEffect, useRef, useState } from 'react'
import { getHealth, ManagerError, probeReachable } from './client'
import type { HealthResponse } from './types'

/** Whether we can talk to the manager at all. */
export type ManagerReachability =
  | 'unknown'
  | 'connected'
  /** Something answers on the port, but the browser refused the response. */
  | 'blocked'
  /** Nothing is listening. */
  | 'offline'

const POLL_INTERVAL_MS = 5000

/**
 * Polls `GET /health` while `enabled` is true.
 *
 * A refused connection and a CORS rejection are indistinguishable from `fetch`
 * alone, so a failed request falls back to a `no-cors` probe to tell the user
 * "add your origin to ZZZManager" instead of "start ZZZManager".
 */
export function useManagerConnection(port: number, enabled = true) {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [reachability, setReachability] =
    useState<ManagerReachability>('unknown')
  const [checking, setChecking] = useState(false)
  const requestSeq = useRef(0)
  const invalidate = useCallback(() => {
    requestSeq.current++
  }, [])

  const refresh = useCallback(async () => {
    const seq = ++requestSeq.current
    setChecking(true)
    try {
      const next = await getHealth(port)
      if (seq !== requestSeq.current) return
      setHealth(next)
      setReachability('connected')
    } catch (e) {
      if (seq !== requestSeq.current) return
      setHealth(null)
      if (e instanceof ManagerError && e.code === 'origin-blocked') {
        setReachability('blocked')
      } else if (e instanceof ManagerError && e.code === 'network') {
        const reachable = await probeReachable(port)
        if (seq !== requestSeq.current) return
        setReachability(reachable ? 'blocked' : 'offline')
      } else {
        setReachability('offline')
      }
    } finally {
      if (seq === requestSeq.current) setChecking(false)
    }
  }, [port])

  useEffect(() => {
    if (!enabled) return
    void refresh()
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS)
    return () => {
      clearInterval(timer)
      // Invalidate in-flight requests so a late response cannot overwrite the
      // state of a newer port / a closed dialog.
      invalidate()
    }
  }, [enabled, refresh, invalidate])

  return { health, reachability, checking, refresh }
}

/** Whether the manager will accept a new job right now. */
export function canSubmitJob(health: HealthResponse | null) {
  return (
    !!health &&
    health.status === 'ok' &&
    health.enabled &&
    health.gameAlive &&
    !health.busy
  )
}
