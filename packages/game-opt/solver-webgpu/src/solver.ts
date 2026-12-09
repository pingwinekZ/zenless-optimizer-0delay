import type { Progress } from '@zenless-optimizer/game-opt/solver'
import {
  type BuildResult,
  Solver,
  type SolverConfig,
} from '@zenless-optimizer/game-opt/solver'
import { type PreparedInput, prepareInput } from './prepareInput'
import { type OptimizationConfig, optimize } from './webgpuOptimizer'

/**
 * Optional WebGPU solver tuning knobs. Mirrors the `OptimizationConfig`
 * fields; left undefined, the proven 256/256 f32 defaults are used.
 */
export interface WebGpuSolverOptions {
  /** threads per workgroup baked into the WGSL (default 256) */
  workgroupSize?: number
  /** permutations evaluated per invocation (default 256) */
  cyclesPerInvocation?: number
  /** f16 coordinate storage when the device supports `shader-f16` */
  f16?: boolean
  /** EXPERIMENTAL: double-buffered dispatch; off by default (A/B test first) */
  doubleBuffer?: boolean
  /** target # of dispatches for the run (default 4); bigger chunks = fewer roundtrips */
  targetChunks?: number
  /** per-dispatch GPU-time budget (ms) for Windows TDR safety (default 1000) */
  chunkMs?: number
  /** force/disable the TDR rate calibration (default: auto on Windows) */
  calibrate?: boolean
  /**
   * Prune the candidate space before dispatching (default true). The GPU
   * evaluates every permutation it is handed, so pruning is what keeps a wide
   * raw pool (trillions of combinations) from becoming a multi-minute sweep:
   * the CPU solver prunes the same pool down by orders of magnitude first.
   * Set false only when the caller knows the pool is already small enough to
   * sweep directly — either it pruned with the same graph (the theoretical-max
   * CPU path, which prunes in a worker) or the pool is a generated recipe set
   * rather than a per-disc cross product (the theoretical-max GPU path, where
   * the prune itself is the slow part). Pruned nodes/candidates are
   * incompatible with the originals, so never mix them.
   */
  prune?: boolean
}

/**
 * Above this many builds, `WebGpuSolver` refuses an inline CPU fallback when it
 * was told not to prune. The fallback (`new Solver(cfg)`) prunes the whole pool
 * synchronously on the calling thread and then structured-clones it to every
 * worker; on a wide theoretical-max pool that freezes the page for minutes.
 * Real-disc runs always prune inside `prepareInput` and are unaffected — their
 * candidate pools are small by the time they reach this check.
 */
const MAX_INLINE_CPU_FALLBACK = 200_000

/**
 * GPU-accelerated substitute for `Solver` with an identical interface and
 * high-level semantics: prune, sweep the pruned candidate space, keep the top
 * `topN` builds. Falls back to the CPU `Solver` when WebGPU is unavailable or
 * the node graph cannot be compiled to WGSL.
 */
export class WebGpuSolver<ID extends string | number> {
  results: Promise<BuildResult<ID>[]>
  terminate: (reason: unknown) => void = () => {}
  private aborted = false
  /**
   * The CPU solver created when the GPU path fails. Kept so `terminate()` can
   * stop it: cancelling a run that already fell back would otherwise leave its
   * workers sweeping the whole pool while the UI shows an idle optimizer.
   */
  private cpuFallback?: Solver<ID>

  constructor(
    cfg: SolverConfig<ID>,
    private options: WebGpuSolverOptions = {}
  ) {
    const { setProgress } = cfg

    // Prune before dispatching (default): the GPU sweeps every permutation it
    // is given, so the pruned pool — not the raw one — is what makes the GPU
    // faster than the CPU solver. See `prepareInput`.
    const prepared = prepareInput(cfg, options.prune ?? true)

    const progress: Progress = {
      computed: 0,
      failed: 0,
      skipped: prepared.beforeCount - prepared.afterCount,
      remaining: prepared.afterCount,
    }
    if (progress.remaining > Number.MAX_SAFE_INTEGER)
      throw new Error('too many combinations')

    let finalize: (result: BuildResult<ID>[]) => void = () => {}
    const report = () => setProgress({ ...progress })
    this.results = new Promise((res, rej) => {
      finalize = (result) => {
        // A cancelled run can still reach here through the CPU fallback's
        // late resolution; never report or resolve once we are done.
        if (this.aborted) return
        report()
        res(result)
      }
      this.terminate = (reason) => {
        if (this.aborted) return
        this.aborted = true
        this.cpuFallback?.terminate(reason)
        rej(reason)
      }
    })

    void this.run(cfg, prepared, progress, finalize)
  }

  private async run(
    cfg: SolverConfig<ID>,
    pruned: PreparedInput<ID>,
    progress: Progress,
    finalize: (result: BuildResult<ID>[]) => void
  ) {
    // `prune` is a solver-level decision, not an `optimize()` knob — strip it
    // so the rest of the options pass through untouched.
    const { prune: _prune, ...tuning } = this.options
    const params: OptimizationConfig<ID> = {
      candidates: pruned.candidates,
      nodes: pruned.nodes,
      minimum: pruned.minimum,
      topN: cfg.topN,
      setProgress: (p) => {
        Object.assign(progress, p)
        // Forward to the app (the optimizer throttles these to ~50ms)
        cfg.setProgress({ ...progress })
      },
      isAborted: () => this.aborted,
      ...tuning,
    }
    try {
      finalize(await optimize(params))
    } catch (e) {
      if (this.aborted) return
      console.warn(
        '[WebGpuSolver] WebGPU optimization failed, falling back to CPU:',
        e
      )
      // The caller asked us not to prune because the pool is GPU-sized, so a
      // CPU fallback would prune it (and clone it to every worker) on the main
      // thread — minutes of frozen UI on a wide theoretical-max pool. Fail
      // loudly instead; the CPU engine already prunes such pools in a worker.
      if (
        this.options.prune === false &&
        pruned.afterCount > MAX_INLINE_CPU_FALLBACK
      ) {
        this.terminate(
          new Error(
            `WebGPU solve failed and the pool of ${pruned.afterCount.toLocaleString('en-US')} builds is too large to prune on the main thread. Switch the engine to CPU (it prunes in a worker) and retry. Cause: ${e}`
          )
        )
        return
      }
      this.startCpuFallback(cfg, finalize)
    }
  }

  /**
   * Hand the run to the CPU solver. Constructing it can throw (it spawns
   * workers and prunes synchronously), and that throw would leave `results`
   * pending forever with the UI stuck on "optimizing" — so settle with the
   * error instead of escaping `run`.
   */
  private startCpuFallback(
    cfg: SolverConfig<ID>,
    finalize: (result: BuildResult<ID>[]) => void
  ) {
    try {
      // The CPU solver prunes internally, so it takes the original config.
      const cpu = new Solver<ID>(cfg)
      this.cpuFallback = cpu
      cpu.results.then(finalize, (reason) => this.terminate(reason))
    } catch (e) {
      this.terminate(e)
    }
  }
}
