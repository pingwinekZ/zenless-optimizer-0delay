import { buildCount } from '@zenless-optimizer/game-opt/solver'
import type { Candidate, NumTagFree } from '@zenless-optimizer/pando/engine'
import { prune } from '@zenless-optimizer/pando/engine'

export interface PrepareInputConfig<ID> {
  nodes: NumTagFree[]
  minimum: number[]
  candidates: Candidate<ID>[][]
  topN: number
}

export interface PreparedInput<ID> {
  nodes: NumTagFree[]
  minimum: number[]
  candidates: Candidate<ID>[][]
  /** combinations in the caller's pool, before pruning */
  beforeCount: number
  /** combinations the GPU will actually sweep */
  afterCount: number
}

/**
 * Decide what the GPU is about to sweep.
 *
 * The GPU evaluates *every* permutation it is handed and rejects candidates
 * in the shader, but rejecting them still costs a full evaluation. The CPU
 * solver prunes the same pool down by orders of magnitude first (a set filter
 * alone can turn 5.4e12 raw combinations into 5e6), so skipping the prune here
 * makes the GPU do millions of times more work and lose badly on wall time.
 *
 * `shouldPrune` should only be false when the pool is already small enough to
 * sweep directly: either the caller pruned with the same graph (the
 * theoretical-max CPU path, which prunes in a worker) or the pool is a
 * generated recipe set instead of a per-disc cross product (the
 * theoretical-max GPU path, where the prune itself is the slow part). Pruned
 * nodes/candidates are incompatible with the originals, so never mix them —
 * this function returns the matching triple either way.
 */
export function prepareInput<ID>(
  cfg: PrepareInputConfig<ID>,
  shouldPrune: boolean
): PreparedInput<ID> {
  const beforeCount = buildCount(cfg.candidates)
  const prepared = shouldPrune
    ? prune(cfg.nodes, cfg.candidates, 'q', cfg.minimum, cfg.topN)
    : {
        nodes: cfg.nodes,
        minimum: cfg.minimum,
        candidates: cfg.candidates,
      }
  return {
    nodes: prepared.nodes,
    minimum: prepared.minimum,
    candidates: prepared.candidates,
    beforeCount,
    afterCount: buildCount(prepared.candidates),
  }
}
