/** Unit-tier scaffolding for the orchestrator's launch pass
 * (src/orchestrator/orchestrator-launch.ts's launchDueRuns): the launch-context factory and
 * the in-flight settle awaiter, shared by its two test files — orchestrator-launch.test.ts
 * (the launch mechanics) and post-merge-review-permit.test.ts (the review arm's permit
 * lifecycle) — so the two cannot drift when LaunchContext grows a field: plans/review-as-run.md
 * part 2d grew it four at once and both copies had to follow in the same change. */

import type { launchDueRuns } from "../../src/orchestrator/orchestrator-launch.js";
import { newMergePipeline, type MergePipelineContext } from "../../src/merge/merge-pipeline.js";
import type { PostReview } from "../../src/review/post-merge-review.js";
import type { RoleRunner } from "../../src/runner/runner.js";
import type { TeamGateStates } from "../../src/gates/gate-polls.js";
import { IDLE_FALLBACK_BREAKER, FALLBACK_BREAKER_POLICY, type FallbackBreaker } from "../../src/budget/fallback-breaker.js";
import { Semaphore } from "../../src/concurrency/semaphore.js";
import { tmpdir } from "./repo-fixtures.js";

/** The team gates' empty starting shape — no fallback engaged — or the shape around one
 * named breaker, for the tests that fold evidence into it. */
export function emptyGateStates(breaker: FallbackBreaker = IDLE_FALLBACK_BREAKER): TeamGateStates {
  const breakers = breaker.pair !== null ? { [breaker.pair]: breaker } : {};
  return { budget: { breakers, engaged: breaker.pair } } as unknown as TeamGateStates;
}

/** A launch context for the launch-pass tests: every field launchDueRuns reads at its idle
 * default (an empty due map, a free 4-permit semaphore, both start gates open, empty breaker
 * wiring), with `over` replacing any field. The review fields (reviews, merges, mergeCtx,
 * reviewStartHeld) stay idle unless a test claims a review; the breaker fields stay idle
 * because a review run never folds breaker evidence and never admits a probe. */
export function launchCtx(over: Partial<Parameters<typeof launchDueRuns>[0]>) {
  return {
    root: tmpdir("launch-"),
    reasons: new Map<RoleRunner, string | undefined>(),
    reviews: new Map<RoleRunner, PostReview>(),
    merges: newMergePipeline(),
    mergeCtx: {} as MergePipelineContext,
    reviewStartHeld: () => false,
    signal: new AbortController().signal,
    gateStates: emptyGateStates(),
    breakerPolicy: FALLBACK_BREAKER_POLICY,
    breakerNow: Date.now,
    probePair: null,
    probeRoles: new Set<string>(),
    budgetActive: false,
    semaphore: new Semaphore(4),
    rolePermitHolders: new Set<RoleRunner>(),
    roleInFlight: new Set<Promise<void>>(),
    directorInFlight: new Set<Promise<void>>(),
    roleRunDurationsMs: [],
    startHeld: () => false,
    ...over,
  };
}

/** Await the launch pass's in-flight tasks: every run the pass started, once it ended. */
export async function settleLaunch(c: ReturnType<typeof launchCtx>): Promise<void> {
  await Promise.all([...c.roleInFlight, ...c.directorInFlight]);
}
