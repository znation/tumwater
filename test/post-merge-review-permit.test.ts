import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { Semaphore } from "../src/concurrency/semaphore.js";
import { launchDueRuns } from "../src/orchestrator/orchestrator-launch.js";
import { newMergePipeline, type MergePipelineContext } from "../src/merge/merge-pipeline.js";
import { acceptPostReviewBySha } from "../src/review/post-merge-review-accept.js";
import { addPostReview, readPostReviews, settlePostReview, type PostReview } from "../src/review/post-merge-review.js";
import { reviewRunFakeRunner } from "./fixtures/review-run-fixtures.js";
import type { RoleRunner } from "../src/runner/runner.js";
import { piRunResult } from "./fakes/fake-pi.js";
import { headSha, makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { sleep, waitFor } from "./helpers/wait.js";
import type { TeamGateStates } from "../src/gates/gate-polls.js";
import { FALLBACK_BREAKER_POLICY } from "../src/budget/fallback-breaker.js";

// The post-merge review waits for a team permit the way a pre-merge verification does: parked
// at VERIFY_TIER, ahead of every queued role run. On 2026-11-03 the poll only peeked for a free
// permit and never queued, so with ~30 roles parked on 8 permits every freed permit went
// straight to a role run: 2 reviews ran against 81 merges and 68 commits sat unreviewed.
//
// Since plans/review-as-run.md part 2d the review's permit lifecycle is the launch pass's — the
// drain that used to park the review as a pipeline task is retired — so these tests follow the
// review to the run: they drive launchDueRuns with the scheduling pass's `review` reason and its
// claimed entry, the way one poll does (orchestrator-launch.test.ts covers the same arm from the
// launch side).

function fakeRunner(role: string, verdict: string, host: { root: string; signal: AbortSignal }): RoleRunner {
  // The review runs through the real review-run arm (plans/review-as-run.md part 2c's delegated
  // start): the verdict stub is the only fake, and the harness signal rides the run signal the
  // way the orchestrator's does, so the abort tests below reach the run through it. The no-op
  // fold keeps the fold a no-op: these permit tests assert only parking/permits.
  return reviewRunFakeRunner({
    root: host.root,
    role,
    signal: host.signal,
    runGatePi: async () => ({ ok: true, verdictText: verdict }),
  }).runner;
}

/** A launch context for the permit tests, wired like orchestrator-launch.test.ts's. The review
 * path reads only the semaphore, the signal, the in-flight buckets, the two start-gate callbacks
 * and the merge pipeline — the breaker wiring stays empty because a review run never folds
 * breaker evidence and never admits a probe. */
function launchCtx(over: Partial<Parameters<typeof launchDueRuns>[0]>) {
  return {
    root: "",
    reasons: new Map<RoleRunner, string | undefined>(),
    reviews: new Map<RoleRunner, PostReview>(),
    merges: newMergePipeline(),
    mergeCtx: {} as MergePipelineContext,
    reviewStartHeld: () => false,
    signal: new AbortController().signal,
    gateStates: { budget: { breakers: {}, engaged: null } } as unknown as TeamGateStates,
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

/** Await the launch pass's in-flight tasks: the review run, once it started, is one of them. */
async function settle(c: ReturnType<typeof launchCtx>): Promise<void> {
  await Promise.all([...c.roleInFlight, ...c.directorInFlight]);
}

/** One merged commit queued for its post-merge review, with a team of `permits` permits all
 * held by role runs (their releases returned), the scheduling pass's claim on the runner, and a
 * launch context wired for one `review`-reason poll. `reviewStartHeld` decides the permit-time
 * start gate. */
async function saturated(permits: number, reviewStartHeld: () => boolean = () => false) {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "x.txt"), "x");
  sh(root, "git", "add", "--", "x.txt");
  sh(root, "git", "commit", "-m", "add x");
  const commit = headSha(root);
  const semaphore = new Semaphore(permits);
  const roleRuns = [];
  for (let i = 0; i < permits; i++) roleRuns.push(await semaphore.acquireLease(0));
  const shutdown = new AbortController();
  const runner = fakeRunner("improve", "VERDICT: approve\n1. fine", { root, signal: shutdown.signal });
  // The scheduling pass's cross-poll claim (part 2d): the entry is picked for this runner's
  // next run, ahead of new work.
  runner.state.reviewClaim = { commit, role: "improve", at: 1 };
  const entry: PostReview = { commit, role: "improve", summary: "add x" };
  addPostReview(root, entry);
  const mergeCtx = {
    root,
    mainBranch: "main",
    liveConfig: defaultConfig(),
    runners: [runner],
    semaphore,
    signal: shutdown.signal,
    startHeld: () => false,
  } as unknown as MergePipelineContext;
  const p = newMergePipeline();
  const c = launchCtx({
    root,
    semaphore,
    signal: shutdown.signal,
    reasons: new Map([[runner, "review"]]),
    reviews: new Map([[runner, entry]]),
    reviewStartHeld,
    merges: p,
    mergeCtx,
  });
  return { root, commit, semaphore, roleRuns, shutdown, runner, entry, c, p };
}

test("a post-merge review parks for a busy team's next permit ahead of a queued role run", async () => {
  const { root, semaphore, roleRuns, runner, c, p } = await saturated(2);
  let roleGranted = false;
  const queuedRole = semaphore.acquireLease(0).then((lease) => {
    roleGranted = true;
    return lease;
  });
  launchDueRuns(c);
  await sleep(10);
  assert.equal(runner.state.running, true, "the parked review reserves its runner");
  assert.ok(typeof runner.state.parkedSince === "number", "the review parks while it waits");
  assert.equal(c.roleInFlight.size, 1, "the parked review is in the in-flight bucket");
  assert.equal(eventsOfType(root, "review_start").length, 0, "nothing runs before a permit frees");

  roleRuns[0]!.release();
  await settle(c);
  assert.equal(eventsOfType(root, "review_start").length, 1, "the freed permit runs the review");
  assert.equal(readPostReviews(root).length, 0, "the approval settles the entry");
  assert.equal(runner.state.reviewClaim, undefined, "the claim cleared when the review run began");
  assert.equal(roleGranted, true, "the review's release hands its permit on to the queued role run");
  assert.equal(p.reviewFix, null, "the review is no pipeline task: the fix-landing slot stays free");
  (await queuedRole).release();
  roleRuns[1]!.release();
});

test("a post-merge review run is the author runner's, so the restart and abort wording names it", async () => {
  const { root, roleRuns, runner, c } = await saturated(1);
  launchDueRuns(c);
  // The retired drain's task named its role in the pipeline record; the review run is now the
  // author runner's own run, so `tumwater abort --role improve` and the restart wording reach it
  // through the runner — and the wake the launch pass logs names the role's source too.
  assert.equal(runner.state.role, "improve", "the review run is the runner's own: abort --role names it");
  assert.ok(
    eventsOfType(root, "wake").some((e) => e.source === "improve" && String(e.reason) === "review"),
    "the review's wake event names the author role",
  );
  roleRuns[0]!.release();
  await settle(c);
});

test("a parked post-merge review whose start gate closes hands its permit back and keeps its entry", async () => {
  let held = false;
  const { root, commit, semaphore, roleRuns, runner, c, p } = await saturated(1, () => held);
  launchDueRuns(c);
  await sleep(10);
  held = true; // a restart or team hold closes the gate while the review waits
  roleRuns[0]!.release();
  await settle(c);
  assert.equal(eventsOfType(root, "review_start").length, 0, "no review starts under a closed gate");
  assert.deepEqual(readPostReviews(root).map((e) => e.commit), [commit], "the entry stays for a later poll");
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the permit is free again");
  // The turn-away must not wedge (the 11-03 park wedge's other half): the reservation is handed
  // back, the claim is released for the next owner, and no pipeline record is left behind.
  assert.equal(runner.state.running, false, "the reservation is handed back");
  assert.equal(runner.state.reviewClaim, undefined, "the claim is released for the next owner");
  assert.equal(p.reviewFix, null, "the turn-away left no pipeline record");
  held = false;
  // The next poll re-picks the entry — the scheduling pass's claim again — and the open gate
  // reviews it.
  runner.state.reviewClaim = { commit, role: "improve", at: 2 };
  launchDueRuns(c);
  await settle(c);
  assert.equal(eventsOfType(root, "review_start").length, 1, "the gate's next opening reviews the commit");
  assert.equal(readPostReviews(root).length, 0);
});

test("a restart's abort of a running post-merge review keeps its entry and marks its session for resume", async () => {
  // The 2026-11-21 waste: a restart aborted a review 38 minutes into it and the next generation
  // opened a fresh session 3 seconds later, so 44 minutes of review work were thrown away. The
  // aborted run's entry stays queued AND records that its session is kept, the way a progressing
  // timeout's does, so the next attempt continues it.
  const { root, commit, roleRuns, shutdown, runner, c } = await saturated(1);
  let abortSeen = false;
  (runner as { runGatePi: RoleRunner["runGatePi"] }).runGatePi = async (opts) => {
    // The fake stands in for a reviewer run still working when the restart fires its abort.
    await new Promise<void>((resolve) => {
      if (opts.signal?.aborted) {
        abortSeen = true;
        return resolve();
      }
      opts.signal?.addEventListener("abort", () => {
        abortSeen = true;
        resolve();
      });
    });
    return piRunResult({ ok: false, aborted: true });
  };
  launchDueRuns(c);
  roleRuns[0]!.release(); // the review's permit, so the review actually starts
  await waitFor(() => eventsOfType(root, "review_start").length === 1, "the reviewer run to be in flight");
  shutdown.abort(); // the restart's stop reaches the review run through the runner's run signal
  await settle(c);
  const kept = readPostReviews(root)[0];
  assert.equal(abortSeen, true, "the reviewer run saw the abort");
  assert.equal(kept?.commit, commit, "the entry stays queued for the next generation");
  assert.equal(kept?.resume, true, "the aborted run's session is kept for the next attempt");
  assert.equal(kept?.failures, undefined, "an aborted review counts no failed run");
});

test("an abort of a running post-merge review leaves an entry accepted mid-run settled", async () => {
  // The abort arm's resume write only touches an entry still awaiting its review (INV-BT9's
  // second clause, sharing INV-BT4's removal): an operator accept during the run settles the
  // entry, and the abort must not resurrect it with resume: true — the next generation would
  // then re-review a commit the operator already settled unreviewed.
  const { root, commit, roleRuns, shutdown, runner, c } = await saturated(1);
  (runner as { runGatePi: RoleRunner["runGatePi"] }).runGatePi = async (opts) => {
    // The fake stands in for a reviewer run still working when the accept and the abort fire.
    await new Promise<void>((resolve) => {
      if (opts.signal?.aborted) return resolve();
      opts.signal?.addEventListener("abort", () => resolve());
    });
    return piRunResult({ ok: false, aborted: true });
  };
  launchDueRuns(c);
  roleRuns[0]!.release(); // the review's permit, so the review actually starts
  await waitFor(() => eventsOfType(root, "review_start").length === 1, "the reviewer run to be in flight");
  const accept = acceptPostReviewBySha(root, commit);
  assert.equal(accept.status, "accepted", "the operator's mid-run accept settles the entry");
  shutdown.abort(); // the restart's stop reaches the review run through the runner's run signal
  await settle(c);
  assert.deepEqual(
    readPostReviews(root),
    [],
    "the abort's resume write skipped the settled entry: it stays settled, not resurrected",
  );
});

test("a parked post-merge review whose entry settles meanwhile runs nothing", async () => {
  const { root, commit, semaphore, roleRuns, runner, c } = await saturated(1);
  launchDueRuns(c);
  await sleep(10);
  settlePostReview(root, commit, null); // `tumwater review --accept` while the review waited
  roleRuns[0]!.release();
  await settle(c);
  assert.equal(eventsOfType(root, "review_start").length, 0, "the settled commit is not reviewed");
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the permit is free again");
  assert.equal(runner.state.reviewClaim, undefined, "the turn-away released the claim");
});

test("a shutdown settles a parked post-merge review at once, keeping its entry", async () => {
  const { root, commit, semaphore, roleRuns, shutdown, runner, c } = await saturated(1);
  launchDueRuns(c);
  await sleep(10);
  shutdown.abort();
  await settle(c);
  assert.equal(eventsOfType(root, "review_start").length, 0);
  assert.deepEqual(readPostReviews(root).map((e) => e.commit), [commit]);
  assert.equal(runner.state.running, false, "the parked review handed its reservation back");
  assert.equal(runner.state.reviewClaim, undefined, "the claim is released for the next owner");
  roleRuns[0]!.release();
  await sleep(0);
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the abandoned wait took no permit");
});
