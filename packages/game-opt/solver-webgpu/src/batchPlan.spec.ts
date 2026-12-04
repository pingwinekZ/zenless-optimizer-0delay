import { describe, expect, it } from 'vitest'
import {
  maxCoordRows,
  planCandidateBatches,
  storageLimitsFor,
} from './batchPlan'

const cand = (id: string, extra: Record<string, number> = {}) => ({
  id,
  ...extra,
})

/** Total coordinate rows (candidate entries) across all slots. */
function rows(candidates: { id: string }[][]): number {
  return candidates.reduce((n, slot) => n + slot.length, 0)
}

describe('maxCoordRows', () => {
  it('derives the row cap from the binding limit, not the buffer limit', () => {
    // 128 MiB / (17 coords * 4 B) * 0.9
    expect(
      maxCoordRows(
        { maxStorageBufferBindingSize: 128 * 1024 * 1024, maxBufferSize: 2e9 },
        17,
        4
      )
    ).toBe(Math.floor((128 * 1024 * 1024 * 0.9) / (17 * 4)))
  })

  it('uses the smaller of the binding and buffer limits', () => {
    expect(
      maxCoordRows(
        { maxStorageBufferBindingSize: 1e9, maxBufferSize: 1e6 },
        1,
        4
      )
    ).toBe(Math.floor((1e6 * 0.9) / 4))
  })

  it('falls back to the 128 MiB spec default without limits', () => {
    expect(maxCoordRows(undefined, 1, 4)).toBe(
      Math.floor((128 * 1024 * 1024 * 0.9) / 4)
    )
  })

  it('never returns less than one row', () => {
    expect(maxCoordRows({ maxStorageBufferBindingSize: 16 }, 40, 4)).toBe(1)
  })
})

describe('storageLimitsFor', () => {
  it('requests the adapter limits when they are below the cap', () => {
    expect(
      storageLimitsFor({
        maxStorageBufferBindingSize: 128 * 1024 * 1024,
        maxBufferSize: 256 * 1024 * 1024,
      })
    ).toEqual({
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
    })
  })

  it('caps huge adapters and keeps buffer >= binding', () => {
    const limits = storageLimitsFor({
      maxStorageBufferBindingSize: 2 ** 40,
      maxBufferSize: 2 ** 41,
    })
    expect(limits.maxStorageBufferBindingSize).toBe(1 << 30)
    expect(limits.maxBufferSize).toBe(1 << 30)
    expect(limits.maxBufferSize).toBeGreaterThanOrEqual(
      limits.maxStorageBufferBindingSize
    )
  })

  it('never exceeds the adapter buffer limit', () => {
    const limits = storageLimitsFor({
      maxStorageBufferBindingSize: 1e9,
      maxBufferSize: 1e8,
    })
    expect(limits.maxStorageBufferBindingSize).toBe(1e8)
    expect(limits.maxBufferSize).toBe(1e8)
  })
})

describe('planCandidateBatches', () => {
  it('keeps a space that fits as one batch', () => {
    const candidates = [
      [cand('w', { atk: 1 })],
      [cand('r1', { atk: 2 }), cand('r2', { atk: 3 })],
    ]
    const batches = planCandidateBatches(candidates, 100)
    expect(batches).toHaveLength(1)
    expect(batches[0].candidates).toBe(candidates)
    expect(batches[0].count).toBe(2)
  })

  it('splits only the largest slot into equal slices that fit', () => {
    const recipes = Array.from({ length: 1000 }, (_, i) => cand(`r${i}`))
    const candidates = [[cand('w')], recipes, [cand('d')]]
    // 2 fixed rows elsewhere + at most 500 rows per batch
    const batches = planCandidateBatches(candidates, 502)

    expect(batches.length).toBeGreaterThan(1)
    let seen = 0
    for (const batch of batches) {
      expect(rows(batch.candidates)).toBeLessThanOrEqual(502)
      // Only the recipe slot was sliced.
      expect(batch.candidates[0]).toBe(candidates[0])
      expect(batch.candidates[2]).toBe(candidates[2])
      expect(batch.candidates[1].length).toBe(500)
      expect(batch.count).toBe(500)
      seen += batch.candidates[1].length
    }
    expect(seen).toBe(1000)
    // Slices are contiguous and keep the original order.
    const ids = batches.flatMap((b) => b.candidates[1].map((c) => c.id))
    expect(ids).toEqual(recipes.map((c) => c.id))
  })

  it('makes all but the last batch the same size', () => {
    const recipes = Array.from({ length: 10 }, (_, i) => cand(`r${i}`))
    const batches = planCandidateBatches([[cand('w')], recipes], 5)
    const sizes = batches.map((b) => b.candidates[1].length)
    expect(sizes).toEqual([4, 4, 2])
  })

  it('leaves an empty space as a single batch', () => {
    const candidates = [[cand('w')], []]
    const batches = planCandidateBatches(candidates, 10)
    expect(batches).toHaveLength(1)
    expect(batches[0].count).toBe(0)
  })

  it('throws when the split cannot make the space fit', () => {
    const candidates = [
      [cand('a'), cand('b'), cand('c'), cand('d'), cand('e')],
      [cand('f'), cand('g'), cand('h'), cand('i'), cand('j')],
    ]
    // Splitting one 5-row slot still leaves the other 5 rows, so nothing fits.
    expect(() => planCandidateBatches(candidates, 5)).toThrow(
      /do not fit a 5-row coords buffer/
    )
  })
})
