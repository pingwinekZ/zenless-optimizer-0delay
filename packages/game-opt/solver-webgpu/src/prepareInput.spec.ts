import type { Candidate, NumTagFree } from '@zenless-optimizer/pando/engine'
import { read, sum } from '@zenless-optimizer/pando/engine'
import { describe, expect, it } from 'vitest'
import { prepareInput } from './prepareInput'

const candidates: Candidate<string>[][] = [
  [
    { id: 'a', atk_: 1 },
    { id: 'b', atk_: 2 },
  ],
  [
    { id: 'c', crit_: 1 },
    { id: 'd', crit_: 2 },
  ],
]

// Objective is the sum; the constraint requires total `atk_ >= 2`, so
// candidate `a` (atk_ = 1, and no other slot contributes atk_) is infeasible
// and prune should drop it from slot 0.
const nodes: NumTagFree[] = [
  sum(read({ q: 'atk_' }), read({ q: 'crit_' })),
  sum(read({ q: 'atk_' })),
]
const minimum = [-Infinity, 2]

describe('prepareInput', () => {
  it('prunes the pool before the GPU sweeps it', () => {
    const prepared = prepareInput(
      { nodes, minimum, candidates, topN: 10 },
      true
    )
    expect(prepared.beforeCount).toBe(4)
    expect(prepared.afterCount).toBeLessThan(prepared.beforeCount)
    expect(prepared.candidates[0].map((c) => c.id)).toEqual(['b'])
  })

  it('leaves the pool untouched when pruning is disabled', () => {
    const prepared = prepareInput(
      { nodes, minimum, candidates, topN: 10 },
      false
    )
    expect(prepared.beforeCount).toBe(4)
    expect(prepared.afterCount).toBe(4)
    expect(prepared.candidates).toBe(candidates)
    expect(prepared.nodes).toBe(nodes)
    expect(prepared.minimum).toBe(minimum)
  })
})
