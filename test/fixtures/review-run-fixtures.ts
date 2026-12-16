import { defaultConfig } from "../../src/config/config.js";
import type { TumwaterConfig } from "../../src/config/config-schema.js";
import { reviewRunPhase, type RunnerRunContext } from "../../src/runner/runner-run.js";
import { freshRunnerState } from "../../src/runner/runner-state.js";
import type { RunnerState } from "../../src/runner/runner-state-types.js";
import type { RoleRunner } from "../../src/runner/runner.js";
import { RunUsage } from "../../src/run/run-usage.js";
import type { PiRunOptions } from "../../src/pi/pi.js";
import type { ResolvedModelConfig } from "../../src/config/config-views.js";
import type { PiRunResult } from "../../src/pi/pi-run-result.js";
import type { PostReview } from "../../src/review/post-merge-review.js";
import type { PostReviewSettleHooks } from "../../src/review/post-merge-review-settle.js";

/** A fake RoleRunner whose `reviewRun` drives the REAL review-run arm (reviewRunPhase) over a
 * fake RunnerRunContext — the verdict stub is the only fake: the slot lease, the detached
 * checkout of the reviewed commit, the reviewer seam's settle and the finalize path are the
 * production ones — so the drain-driven tests exercise the delegated start (plans/review-as-run.md
 * part 2c) end to end: the drain hands the entry to the runner, the runner runs it as a run of
 * kind `review`, and the verdict settles through the real settle module.
 *
 * The drain's signal rides the run signal the way the orchestrator's does — RoleRunner.runSignal
 * is the harness signal OR the per-run controller — so a shutdown, a restart's internal stop and
 * `tumwater abort --role` all reach the run through it. `replaceRunGatePi`-style tests may swap
 * `runner.runGatePi` at any time: the arm's pi stub delegates to that face at call time, so the
 * swap lands on the next review run (and `countReviews`' wrapper keeps counting).
 *
 * `usage` is the run's real RunUsage (the accounting finalizeRun reads); a test that asserts the
 * reviewer's final-run fold (INV-BT7) replaces `runner.foldMergeUsage` with the fold it wants to
 * observe — the arm's fold closure calls that face at fold time. */
export function reviewRunFakeRunner(opts: {
  root: string;
  role: string;
  config?: TumwaterConfig;
  /** The drain's signal (the harness signal in production); undefined when the test has none. */
  signal?: AbortSignal;
  runGatePi: (opts: PiRunOptions) => Promise<Partial<PiRunResult>>;
  /** The fix landing's conflict-resolver face: the merge drain's reviewer-fix task resolves the
   * author from the pipeline's runners and calls `runMergePi` on it when the fix conflicts with
   * main (plans/review-as-run.md part 3). Pass it when the test's fix lands through a resolver;
   * a fix that merges clean never calls it. */
  runMergePi?: (wt: string, prompt: string, sessionName: string, config?: ResolvedModelConfig) => Promise<PiRunResult>;
}): { runner: RoleRunner; state: RunnerState; usage: RunUsage } {
  const { root, role, config = defaultConfig(), signal, runGatePi, runMergePi } = opts;
  const state = freshRunnerState(role);
  const usage = new RunUsage();
  // The per-run controller beginRun resets at every run start (ctx.resetRunAbort).
  let runAbort = new AbortController();
  const self = {
    role,
    baseRole: role,
    // The config the scheduling pass reads (runnerEnabled, part 2d's owed-review pick) — the
    // same config the review run reads.
    config,
    state,
    runGatePi: async (piOpts: PiRunOptions) => runGatePi(piOpts),
    runMergePi: runMergePi
      ? async (wt: string, prompt: string, sessionName: string, config?: ResolvedModelConfig) =>
          runMergePi(wt, prompt, sessionName, config)
      : undefined,
    foldMergeUsage: (_run: PiRunResult, _provider?: string, _pair?: string) => {},
    reviewRun: (entry: PostReview, hooks: PostReviewSettleHooks) => reviewRunPhase(runCtx, entry, hooks),
  };
  const runCtx = {
    root,
    role,
    mainBranch: "main",
    baseRole: role,
    config,
    state,
    usage,
    // The review path never touches the inbox or the authoring pipeline's hooks.
    pending: { get: () => null, requeuePendingUnfulfilled: () => {}, settleImages: () => {} },
    pi: {
      runGatePi: async (piOpts: PiRunOptions) => self.runGatePi(piOpts),
    },
    save: () => {},
    warn: () => {},
    runSignal: () => (signal ? AbortSignal.any([signal, runAbort.signal]) : runAbort.signal),
    runPrompt: () => null,
    rerouteRegime: () => "primary" as const,
    recoveryFailure: undefined,
    setRecoveryFailure: () => {},
    setRunPair: () => {},
    setHandedBack: () => {},
    foldMergeUsage: (run: PiRunResult, provider?: string, pair?: string) => {
      self.foldMergeUsage(run, provider, pair);
    },
    resetRunAbort: () => {
      runAbort = new AbortController();
    },
    runOnce: async () => ({ result: "no_change" as const }),
    finishAbortedRun: async () => ({ result: "no_change" as const }),
    pinAndReset: async () => true,
    finishRecoveryRun: async () => ({ result: "no_change" as const }),
  } as unknown as RunnerRunContext;
  return { runner: self as unknown as RoleRunner, state, usage };
}
