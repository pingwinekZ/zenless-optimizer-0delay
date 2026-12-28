import type {
  DismantleRequest,
  EquipRequest,
  HealthResponse,
  JobAccepted,
  JobResult,
  JobStatus,
  LockRequest,
  MinMaxStateResponse,
  TuneRequest,
  UpgradeRequest,
} from './types'

/** Matches ZZZManager's 5 MB body limit with plenty of headroom for a batch. */
const DEFAULT_TIMEOUT_MS = 15_000

export type ManagerErrorCode =
  | 'network'
  | 'origin-blocked'
  | 'paused'
  | 'busy'
  | 'bad-request'
  | 'not-found'
  | 'http'

export class ManagerError extends Error {
  constructor(
    public readonly code: ManagerErrorCode,
    public readonly status: number,
    public readonly detail: string
  ) {
    super(
      status
        ? `ZZZManager responded ${status}${detail ? `: ${detail}` : ''}`
        : `Could not reach ZZZManager${detail ? `: ${detail}` : ''}`
    )
    this.name = 'ManagerError'
  }
}

export function managerBaseUrl(port: number) {
  return `http://127.0.0.1:${port}`
}

function codeForStatus(status: number): ManagerErrorCode {
  switch (status) {
    case 403:
      return 'origin-blocked'
    case 409:
      return 'busy'
    case 503:
      return 'paused'
    case 400:
      return 'bad-request'
    case 404:
      return 'not-found'
    default:
      return 'http'
  }
}

/** Pull `{"error": "..."}` out of a failed response body. */
function errorDetail(body: string) {
  if (!body) return ''
  try {
    const parsed = JSON.parse(body) as { error?: unknown }
    if (typeof parsed.error === 'string') return parsed.error
  } catch {
    // Not JSON - fall through to the raw text.
  }
  return body.slice(0, 300)
}

async function fetchJson<T>(
  port: number,
  path: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response: Response
  try {
    response = await fetch(`${managerBaseUrl(port)}${path}`, {
      ...init,
      signal: controller.signal,
      cache: 'no-store',
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    throw new ManagerError('network', 0, message)
  } finally {
    clearTimeout(timer)
  }
  const body = await response.text()
  if (!response.ok) {
    throw new ManagerError(
      codeForStatus(response.status),
      response.status,
      errorDetail(body)
    )
  }
  if (!body) return undefined as T
  try {
    return JSON.parse(body) as T
  } catch {
    throw new ManagerError('http', response.status, 'Response was not JSON')
  }
}

export function getHealth(port: number) {
  return fetchJson<HealthResponse>(port, '/health')
}

export function getStatus(port: number) {
  return fetchJson<JobStatus>(port, '/status')
}

export function getResult(port: number, jobId: string) {
  return fetchJson<JobResult>(
    port,
    `/result?jobId=${encodeURIComponent(jobId)}`
  )
}

function postJson<T>(port: number, path: string, body: unknown) {
  return fetchJson<T>(port, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function postLock(port: number, body: LockRequest) {
  return postJson<JobAccepted>(port, '/lock', body)
}

export function postEquip(port: number, body: EquipRequest) {
  return postJson<JobAccepted>(port, '/equip', body)
}

export function postDismantle(port: number, body: DismantleRequest) {
  return postJson<JobAccepted>(port, '/dismantle', body)
}

export function postTune(port: number, body: TuneRequest) {
  return postJson<JobAccepted>(port, '/tune', body)
}

export function postUpgrade(port: number, body: UpgradeRequest) {
  return postJson<JobAccepted>(port, '/upgrade', body)
}

/** Start or release the manager's between-jobs indicator hold for a Min-Max run. */
export function postMinMax(port: number, active: boolean) {
  return postJson<MinMaxStateResponse>(port, '/minmax', { active })
}

/**
 * Distinguish "the server is not running" from "the browser blocked us".
 *
 * A CORS failure and a refused connection both reject the normal request with
 * the same `TypeError`, but `no-cors` only fails for the latter: an opaque
 * response still resolves when something is listening on the port.
 */
export async function probeReachable(port: number): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  try {
    await fetch(`${managerBaseUrl(port)}/health`, {
      mode: 'no-cors',
      signal: controller.signal,
      cache: 'no-store',
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
