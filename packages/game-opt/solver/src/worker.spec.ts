import { prod, read, sum } from '@zenless-optimizer/pando/engine'
import type { Progress } from './common'
import { buildCount } from './common'
import { Worker } from './worker'

type ID = any

test('Worker', () => {
  const readA = read({ q: 'a' }, 'sum')
  const readB = read({ q: 'b' }, 'sum')
  const nodes = [prod(readA, sum(readB, 2))]
  const candidates = [...Array(7)].map((_) => [
    ...[...Array(10)].map((_, i) => ({ id: ('t' + i) as ID, a: i, b: 10 - i })),
    ...[...Array(9)].map((_, i) => ({ id: ('b' + i) as ID, a: i, b: 9 - i })),
  ])
  const ids = candidates.map((cnds) => cnds.map((c) => c.id))
  const worker = new Worker({
    nodes,
    minimum: [-Infinity],
    candidates,
    topN: 1,
  })

  worker.add([{ ids, count: buildCount(ids) }])
  expect(total(worker.progress)).toEqual(buildCount(ids))

  const report = worker.resetProgress()
  expect(report.computed).toEqual(0) // compute during `worker.compute` only
  let totalProgress = report.skipped
  let rem = report.remaining

  while (worker.hasWork()) {
    worker.compute()

    const report = worker.resetProgress()
    expect(total(report)).toEqual(rem)
    totalProgress += report.computed + report.skipped
    rem = report.remaining
  }

  const { builds } = worker.resetProgress()
  expect(totalProgress).toEqual(buildCount(ids))
  expect(builds.length).toEqual(1)
  expect(builds[0].ids).toHaveLength(7)
  expect(builds[0].value).toEqual(36 * 36)
})

test('Worker trims above the clean threshold when topN is larger', () => {
  // `topN > cleanThreshold` used to crash: after the sweep the shader-side
  // trim ran as soon as `out.length > 3000`, spliced to `topN` (a no-op when
  // fewer than `topN` results exist), then read `out[topN - 1]`, which is
  // undefined. Two slots are required because the trim sits after them.
  const topN = 4000
  const readA = read({ q: 'a' }, 'sum')
  const readB = read({ q: 'b' }, 'sum')
  const candidates = [
    [...Array(60)].map((_, i) => ({ id: `a${i}`, a: i })),
    [...Array(60)].map((_, i) => ({ id: `b${i}`, b: i })),
  ]
  const ids = candidates.map((cnds) => cnds.map((c) => c.id))
  const worker = new Worker({
    nodes: [sum(readA, readB)],
    minimum: [-Infinity],
    candidates,
    topN,
  })

  // 3,600 results: above `cleanThreshold` but below `topN`.
  expect(buildCount(ids)).toEqual(3600)
  worker.add([{ ids, count: buildCount(ids) }])
  expect(() => worker.compute()).not.toThrow()

  const { builds } = worker.resetProgress()
  expect(builds).toHaveLength(3600)
  expect(builds[0].value).toEqual(59 + 59)
  expect(builds[3599].value).toEqual(0)
})

test('Worker keeps the best results when the trim window is crossed', () => {
  // Two slots of 100 make 10,000 results, more than `2 * topN` (6002), so the
  // trim branch actually runs and must keep the global top `topN`.
  const topN = 3001
  const readA = read({ q: 'a' }, 'sum')
  const readB = read({ q: 'b' }, 'sum')
  const candidates = [
    [...Array(100)].map((_, i) => ({ id: `a${i}`, a: i })),
    [...Array(100)].map((_, i) => ({ id: `b${i}`, b: i })),
  ]
  const ids = candidates.map((cnds) => cnds.map((c) => c.id))
  const worker = new Worker({
    nodes: [sum(readA, readB)],
    minimum: [-Infinity],
    candidates,
    topN,
  })

  worker.add([{ ids, count: buildCount(ids) }])
  worker.compute()

  const { builds } = worker.resetProgress()
  expect(builds).toHaveLength(topN)
  expect(builds[0].value).toEqual(99 + 99)
})

function total(progress: Progress): number {
  return progress.computed + progress.skipped + progress.remaining
}
