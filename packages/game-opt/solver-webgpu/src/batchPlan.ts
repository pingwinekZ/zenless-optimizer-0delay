import { buildCount } from '@zenless-optimizer/game-opt/solver'
import type { Candidate } from '@zenless-optimizer/pando/engine'

/** One sweepable slice of the candidate space. */
export interface CandidateBatch<ID> {
  /** Candidate slots for this slice (same slot order as the input). */
  candidates: Candidate<ID>[][]
  /** Permutations in this slice: the product of its slot sizes. */
  count: number
}

/**
 * Fraction of the device's storage-buffer cap the coords matrix is allowed to
 * occupy. The rest of the budget is headroom for the driver/bind-group
 * implementation details, which we cannot see.
 */
const CAP_SAFETY = 0.9

/** WebGPU's guaranteed `maxStorageBufferBindingSize`, used when limits are absent. */
const DEFAULT_MAX_COORDS_BYTES = 128 * 1024 * 1024

/**
 * Largest number of coordinate rows (candidate entries across all slots) whose
 * coords matrix still fits in a single storage buffer. The GPU solver stores one
 * row per candidate entry, so a wide theoretical-max recipe pool (millions of
 * recipes x ~17 coordinates x 4 B) can exceed the device's default 128 MiB
 * binding limit — the bind group then fails validation and the whole run
 * silently produces nothing. `planCandidateBatches` uses this to split the
 * space instead.
 */
export function maxCoordRows(
  limits:
    | { maxStorageBufferBindingSize?: number; maxBufferSize?: number }
    | undefined,
  coordCount: number,
  bytesPerCoord: number
): number {
  const binding = limits?.maxStorageBufferBindingSize
  const buffer = limits?.maxBufferSize
  const maxBytes = Math.min(
    binding && binding > 0 ? binding : DEFAULT_MAX_COORDS_BYTES,
    buffer && buffer > 0 ? buffer : Number.POSITIVE_INFINITY
  )
  const rowBytes = Math.max(1, coordCount) * Math.max(1, bytesPerCoord)
  return Math.max(1, Math.floor((maxBytes * CAP_SAFETY) / rowBytes))
}

/**
 * Storage-buffer limits to request from an adapter.
 *
 * WebGPU's *default* `maxStorageBufferBindingSize` is a spec-minimum 128 MiB,
 * which a wide theoretical-max coords matrix easily exceeds. Asking for what the
 * adapter actually supports (clamped to a sane cap, and never above the adapter
 * limits) is what lets a single dispatch cover such a pool; anything still too
 * large is split by `planCandidateBatches`.
 */
export function storageLimitsFor(limits: {
  maxStorageBufferBindingSize: number
  maxBufferSize: number
}): { maxStorageBufferBindingSize: number; maxBufferSize: number } {
  // 1 GiB of coordinates is already ~15M recipes; larger requests buy nothing
  // but force the driver to reserve address space for buffers we never fill.
  const CAP = 1 << 30
  const maxStorageBufferBindingSize = Math.min(
    limits.maxStorageBufferBindingSize,
    limits.maxBufferSize,
    CAP
  )
  return {
    maxStorageBufferBindingSize,
    maxBufferSize: Math.min(
      limits.maxBufferSize,
      Math.max(maxStorageBufferBindingSize, CAP)
    ),
  }
}

/**
 * Split the candidate slots into slices whose coords matrix fits `maxRows`.
 *
 * Only the largest slot is split: the other slots (a handful of W-engine and
 * dummy candidates in practice) are kept whole, so every batch sweeps the same
 * per-slot space and the caller can merge the per-batch top-N results. Batch
 * sizes are made equal (except the last) so all but one batch compile the same
 * shader — the WGSL bakes the slot sizes in as constants.
 */
export function planCandidateBatches<ID>(
  candidates: Candidate<ID>[][],
  maxRows: number
): CandidateBatch<ID>[] {
  const sizes = candidates.map((slot) => slot.length)
  const rows = sizes.reduce((n, size) => n + size, 0)
  // An empty slot means there is nothing to sweep; keep it as one (empty) batch
  // so the caller takes the unchanged single-path code.
  if (rows <= maxRows || sizes.includes(0))
    return [{ candidates, count: buildCount(candidates) }]

  const split = sizes.indexOf(Math.max(...sizes))
  const otherRows = rows - sizes[split]
  if (maxRows <= otherRows)
    throw new Error(
      `GPU solver: ${rows.toLocaleString('en-US')} candidate rows do not fit a ${maxRows}-row coords buffer even after splitting the largest slot`
    )

  const perBatch = maxRows - otherRows
  const batchCount = Math.ceil(sizes[split] / perBatch)
  // Equal slices (the last one may be smaller) keep the shader identical across
  // batches, so only one extra pipeline is ever compiled.
  const sliceSize = Math.ceil(sizes[split] / batchCount)
  const batches: CandidateBatch<ID>[] = []
  for (let start = 0; start < sizes[split]; start += sliceSize) {
    const slot = candidates[split].slice(start, start + sliceSize)
    const sliced = candidates.map((cnds, s) => (s === split ? slot : cnds))
    batches.push({ candidates: sliced, count: buildCount(sliced) })
  }
  return batches
}
