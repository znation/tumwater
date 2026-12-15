import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { Semaphore } from "../src/concurrency/semaphore.js";
import { drainPostReviews } from "../src/merge/merge-post-review-drain.js";
import { mergeTasks, newMergePipeline, type MergePipelineContext } from "../src/merge/merge-pipeline.js";
import { acceptPostReviewBySha } from "../src/review/post-merge-review-accept.js";
import { addPostReview, readPostReviews, settlePostReview } from "../src/review/post-merge-review.js";
import { reviewRunFakeRunner } from "./fixtures/review-run-fixtures.js";
import type { RoleRunner } from "../src/runner/runner.js";
import { piRunResult } from "./fakes/fake-pi.js";
import { headSha, makeRepo, sh } from "./fixtures/repo-fixtures.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import { sleep, waitFor } from "./helpers/wait.js";

// The post-merge review waits for a team permit the way a pre-merge verification does: parked
// at VERIFY_TIER, ahead of every queued role run. On 2026-11-03 the poll only peeked for a free
// permit and never queued, so with ~30 roles parked on 8 permits every freed permit went
// straight to a role run: 2 reviews ran against 81 merges and 68 commits sat unreviewed.

function fakeRunner(role: string, verdict: string, host: { root: string; signal: AbortSignal }): RoleRunner {
  // The review runs through the real review-run arm (plans/review-as-run.md part 2c's delegated
  // start): the verdict stub is the only fake, and the drain's signal rides the run signal the
  // way the orchestrator's does, so the abort tests below reach the run through it. The no-op
  // fold keeps the fold a no-op: these permit tests assert only parking/permits.
  return reviewRunFakeRunner({
    root: host.root,
    role,
    signal: host.signal,
    runGatePi: async () => ({ ok: true, verdictText: verdict }),
  }).runner;
}

/** One merged commit queued for its post-merge review, with a team of `permits` permits all
 * held by role runs (their releases returned) and `held` deciding the start gate. */
async function saturated(permits: number, held: () => boolean = () => false) {
  const root = makeRepo();
  fs.writeFileSync(path.join(root, "x.txt"), "x");
  sh(root, "git", "add", "--", "x.txt");
  sh(root, "git", "commit", "-m", "add x");
  const commit = headSha(root);
  const semaphore = new Semaphore(permits);
  const roleRuns = [];
  for (let i = 0; i < permits; i++) roleRuns.push(await semaphore.acquireLease(0));
  const shutdown = new AbortController();
  const ctx = {
    root,
    mainBranch: "main",
    liveConfig: defaultConfig(),
    runners: [fakeRunner("improve", "VERDICT: approve\n1. fine", { root, signal: shutdown.signal })],
    semaphore,
    signal: shutdown.signal,
    startHeld: held,
  } as unknown as MergePipelineContext;
  addPostReview(root, { commit, role: "improve", summary: "add x" });
  return { root, commit, semaphore, roleRuns, shutdown, ctx };
}

test("a post-merge review parks for a busy team's next permit ahead of a queued role run", async () => {
  const { root, semaphore, roleRuns, ctx } = await saturated(2);
  let roleGranted = false;
  const queuedRole = semaphore.acquireLease(0).then((lease) => {
    roleGranted = true;
    return lease;
  });
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  await sleep(10);
  assert.ok(p.reviewFix, "the review stays in flight, parked, while every permit is busy");
  assert.equal(p.reviewFix.parked, true);
  assert.deepEqual(mergeTasks(p), [], "a parked review holds nothing a shutdown or restart must wait on");
  assert.equal(eventsOfType(root, "review_start").length, 0, "nothing runs before a permit frees");

  roleRuns[0]!.release();
  await p.reviewFix.promise;
  assert.equal(eventsOfType(root, "review_start").length, 1, "the freed permit runs the review");
  assert.equal(readPostReviews(root).length, 0, "the approval settles the entry");
  assert.equal(roleGranted, true, "the review's release hands its permit on to the queued role run");
  assert.equal(p.reviewFix, null, "a settled review leaves the slot free for the next poll");
  (await queuedRole).release();
  roleRuns[1]!.release();
});

test("a post-merge review task carries its author role, so the restart and abort wording names it", async () => {
  const { roleRuns, ctx } = await saturated(1);
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  assert.deepEqual(p.reviewFix!.roles, ["improve"], "the review names the role whose commit it reviews");
  roleRuns[0]!.release();
  await p.reviewFix!.promise;
});

test("a parked post-merge review whose start gate closes hands its permit back and keeps its entry", async () => {
  let held = false;
  const { root, commit, semaphore, roleRuns, ctx } = await saturated(1, () => held);
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  await sleep(10);
  held = true; // a restart or team hold closes the gate while the review waits
  roleRuns[0]!.release();
  await p.reviewFix!.promise;
  assert.equal(eventsOfType(root, "review_start").length, 0, "no review starts under a closed gate");
  assert.deepEqual(readPostReviews(root).map((e) => e.commit), [commit], "the entry stays for a later poll");
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the permit is free again");
  // The task that ran nothing must not stay in the slot: the 11-03 wedge left a settled task
  // there, and the drain then never started another review until the team restarted.
  assert.equal(p.reviewFix, null);
  held = false;
  drainPostReviews(ctx, p);
  await p.reviewFix!.promise;
  assert.equal(eventsOfType(root, "review_start").length, 1, "the gate's next opening reviews the commit");
  assert.equal(readPostReviews(root).length, 0);
});

test("a restart's abort of a running post-merge review keeps its entry and marks its session for resume", async () => {
  // The 2026-11-21 waste: a restart aborted a review 38 minutes into it and the next generation
  // opened a fresh session 3 seconds later, so 44 minutes of review work were thrown away. The
  // aborted run's entry stays queued AND records that its session is kept, the way a progressing
  // timeout's does, so the next attempt continues it.
  const { root, commit, roleRuns, shutdown, ctx } = await saturated(1);
  let abortSeen = false;
  const runner = (ctx as unknown as { runners: RoleRunner[] }).runners[0]!;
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
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  roleRuns[0]!.release(); // the review's permit, so the review actually starts
  await waitFor(() => eventsOfType(root, "review_start").length === 1, "the reviewer run to be in flight");
  shutdown.abort(); // the restart's stop reaches the review run through the runner's run signal
  await p.reviewFix!.promise;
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
  const { root, commit, roleRuns, shutdown, ctx } = await saturated(1);
  const runner = (ctx as unknown as { runners: RoleRunner[] }).runners[0]!;
  (runner as { runGatePi: RoleRunner["runGatePi"] }).runGatePi = async (opts) => {
    // The fake stands in for a reviewer run still working when the accept and the abort fire.
    await new Promise<void>((resolve) => {
      if (opts.signal?.aborted) return resolve();
      opts.signal?.addEventListener("abort", () => resolve());
    });
    return piRunResult({ ok: false, aborted: true });
  };
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  roleRuns[0]!.release(); // the review's permit, so the review actually starts
  await waitFor(() => eventsOfType(root, "review_start").length === 1, "the reviewer run to be in flight");
  const accept = acceptPostReviewBySha(root, commit);
  assert.equal(accept.status, "accepted", "the operator's mid-run accept settles the entry");
  shutdown.abort(); // the restart's stop reaches the review run through the runner's run signal
  await p.reviewFix!.promise;
  assert.deepEqual(
    readPostReviews(root),
    [],
    "the abort's resume write skipped the settled entry: it stays settled, not resurrected",
  );
});

test("a parked post-merge review whose entry settles meanwhile runs nothing", async () => {
  const { root, commit, semaphore, roleRuns, ctx } = await saturated(1);
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  await sleep(10);
  settlePostReview(root, commit, null); // `tumwater review --accept` while the review waited
  roleRuns[0]!.release();
  await p.reviewFix!.promise;
  assert.equal(eventsOfType(root, "review_start").length, 0, "the settled commit is not reviewed");
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the permit is free again");
});

test("a shutdown settles a parked post-merge review at once, keeping its entry", async () => {
  const { root, commit, semaphore, roleRuns, shutdown, ctx } = await saturated(1);
  const p = newMergePipeline();
  drainPostReviews(ctx, p);
  await sleep(10);
  shutdown.abort();
  await p.reviewFix!.promise;
  assert.equal(eventsOfType(root, "review_start").length, 0);
  assert.deepEqual(readPostReviews(root).map((e) => e.commit), [commit]);
  roleRuns[0]!.release();
  await sleep(0);
  assert.equal(semaphore.canLeaseAtOnce(0), true, "the abandoned wait took no permit");
});
