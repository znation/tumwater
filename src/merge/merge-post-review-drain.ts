import type { SemaphoreLease } from "../concurrency/semaphore.js";
import { warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { readPostReviews, unreviewed, type PostReview } from "../review/post-merge-review.js";
import { fileDroppedReview, type PostReviewSettleHooks } from "../review/post-merge-review-settle.js";
import { shortSha } from "../text/format.js";
import { errorMessage } from "../text/text.js";
import { abortOnShutdown, acquireUnlessAborted, guardMergeTask, type InFlightMerge, type MergePipeline, type MergePipelineContext } from "./merge-pipeline.js";
import { resolveAuthor, VERIFY_TIER } from "./merge-author.js";
import { mergeReviewerFix } from "./merge-post-review-fix.js";
import type { RoleRunner } from "../runner/runner.js";

/** One poll of the post-merge reviews: a rejected commit is answered by the reviewer's own fix
 * (Forward, never back 1/6) — never by a revert — and a fix its pre-check rejects leaves that
 * entry rejected with no landed fix; an unverified (host-sleep) tree is also withheld, but that
 * entry stays queued for another review. Either way the next unreviewed commit starts its review
 * task. One review at a time, parked or running; starts a task and returns.
 *
 * Since plans/review-as-run.md part 2c the drain still STARTS every owed review, but the review
 * itself is the author runner's: the task hands the entry to the runner's `reviewRun` arm, which
 * runs it as a run of kind `review` in the runner's own leased slot (the role card, runs list and
 * logs see it), and a `fixed` verdict's settle starts the reviewer-fix landing as a task in the
 * pipeline's slot. The start waits for the author runner to be idle, so a review waits for a busy
 * author's next idle poll instead of rotating a live run's log. */
export function drainPostReviews(ctx: MergePipelineContext, p: MergePipeline): void {
  const pending = readPostReviews(ctx.root);
  if (pending.length === 0) return;
  if (p.reviewFix !== null || ctx.startHeld()) return;
  const next = pending.find(unreviewed);
  if (!next) return;
  // The review runs on the author's runner, in the runner's own leased slot: a runner with a run
  // in flight cannot take one without giving the role log two writers (the 2026-11-04 false
  // stall). A busy author's review waits for the next poll instead — the queue keeps its order
  // and the entry, uncounted, until the runner is idle.
  const author = resolveAuthor(ctx, next.role);
  if (author.state.running) return;
  startPostReview(ctx, p, next, author);
}

/** Whether a parked review is admitted to run at all, once the team permit is held: it clears
 * `task.parked` (no longer waiting on the permit) and hands the lease straight back — and returns
 * false — when the shutdown signal fired while parked (a late grant is released by the acquire
 * race, so the lease is null and there is nothing to release here); when a restart or team hold
 * closed the start gate meanwhile; or when the entry was settled (`tumwater review --accept`) or
 * re-reviewed meanwhile and so no longer `unreviewed`. True only when the gate is open and the
 * entry still awaits its review. The check is synchronous (no `await` in its body) so the
 * IIFE's `if (!admitPostReview(...)) return;` gate is synchronous too, exactly as the pre-split
 * `if (stale)` was: a review never starts under a closed gate or over a settled entry. The IIFE
 * releases the lease again in its `finally` after the run, but the semaphore's release is
 * idempotent, so a not-admitted path's release is a no-op there, and the IIFE's `task.parked`
 * and slot cleanup still run on every path. */
function admitPostReview(
  root: string,
  lease: SemaphoreLease | null,
  task: InFlightMerge,
  ctx: MergePipelineContext,
  entry: PostReview,
): boolean {
  task.parked = false;
  if (lease === null) return false; // a shutdown while parked: the entry stays for the next generation
  // A busy team's wait can be long. A restart or team hold that closed the gate meanwhile, or
  // an entry settled meanwhile (`tumwater review --accept`), hands the permit straight back.
  const stale =
    task.controller.signal.aborted ||
    ctx.startHeld() ||
    !readPostReviews(root).some((e) => e.commit === entry.commit && unreviewed(e));
  if (stale) {
    lease.release();
    return false;
  }
  return true;
}

/** Start one review task and record it in `p.reviewFix` until it settles. It parks for a team
 * permit at VERIFY_TIER, ahead of every queued role run, as a pre-merge verification does. It
 * used to start only when a permit was free at the poll and never queue, and the peek's
 * synchronous return cleared `p.reviewFix` before the drain stored the task, leaving a settled
 * task in the slot. On 2026-11-03 that stopped every review until the next restart: 2 reviews
 * against 81 merges, 68 commits waiting.
 *
 * At admission the task hands the entry to the author runner's `reviewRun` arm (part 2a's
 * review-run phase): the review runs in the runner's own leased slot, logs `run_start`/`run_end`
 * with `kind: "review"`, sets `phase`/`reviewing`, and settles through the same hooks — the
 * permit rides the review run only, and the settle's acts land beside it. */
function startPostReview(ctx: MergePipelineContext, p: MergePipeline, entry: PostReview, author: RoleRunner): void {
  const { root, semaphore } = ctx;
  // Reserve the author runner before the park, the way the launch pass reserves before its
  // permit wait (orchestrator-launch.ts): the scheduling pass runs after this drain in the same
  // poll, and a review task whose beginRun has not run yet must not admit an authoring run onto
  // the same runner — two pi runs would give the role log two writers, the exact concurrency the
  // idle gate exists to prevent. The task hands the reservation back on every path that starts
  // no run (a not-admitted park, or a throw before the run's beginRun).
  author.state.running = true;
  // The review names its commit's author role, so the restart and shutdown wording says what it
  // waits on and `tumwater abort --role <author>` reaches it (BUGS.md 2026-11-19). The review run
  // itself is reached by `tumwater abort --role` through the runner (its state reports the run
  // while it runs); the record's controller aborts the parked wait and the shutdown drain.
  const task: InFlightMerge = { promise: Promise.resolve(), controller: new AbortController(), roles: [entry.role], userAborted: false, parked: true };
  p.reviewFix = task;
  const detach = abortOnShutdown(ctx.signal, task.controller);
  // The verdict's two caller-owned acts (plans/review-as-run.md part 1): a fix lands through the
  // pipeline's fix landing, started as its own task in this slot, and a dropped review is filed by
  // the settle module's own filer.
  const hooks: PostReviewSettleHooks = {
    // Fire-and-forget by design: the landing is its own pipeline task, and the review run must
    // end (and hand its permit back) when the verdict settles, not when the fix lands.
    mergeFix: async (reviewed, fix, reasons) => {
      startReviewerFix(ctx, p, reviewed, fix, reasons, author);
    },
    fileDropped: (reviewed, detail) => fileDroppedReview(ctx.root, reviewed, detail),
  };
  const run = (async () => {
    // Whether the review run began: set when the arm returns (the run finalized, its own
    // bookkeeping done) — the reservation's hand-back keys on it.
    let ran = false;
    try {
      const lease = await acquireUnlessAborted(semaphore, VERIFY_TIER, task.controller.signal);
      if (!admitPostReview(root, lease, task, ctx, entry)) return;
      try {
        // The review run settles its own verdict (the settle module, with these hooks); the
        // mergeFix hook starts the fix landing as a replacement task in this slot and returns at
        // once, so the permit is handed back when the RUN ends, not when the fix lands — the
        // landing holds no permit of its own, exactly as when it ran inside this task.
        await author.reviewRun(entry, hooks);
        ran = true;
      } finally {
        lease?.release(); // lease is non-null once admission passed; the `?.` keeps the guard honest
      }
    } catch (err) {
      warnEventBestEffort(root, TUMWATER_SOURCE, `the post-merge review of ${shortSha(entry.commit)} could not run: ${errorMessage(err)}`);
    } finally {
      detach();
      // Clear the slot only while this record still owns it: a `fixed` verdict's settle replaced
      // it with the reviewer-fix landing task, which services the slot until it lands.
      if (p.reviewFix === task) p.reviewFix = null;
      if (!ran) {
        // Hand the reservation back on every path that started no run: a not-admitted park, or a
        // throw before the run's beginRun (the head read) — which leaves the review markers set
        // with no run to clear them. A begun run finalized its own state; the hand-back never
        // touches it (and so never clears a reservation the scheduler took in between).
        author.state.running = false;
        if (author.state.phase === "review" && author.state.reviewing === entry.commit) {
          author.state.phase = undefined;
          author.state.reviewing = undefined;
        }
      }
    }
  })();
  task.promise = guardMergeTask(root, `post-merge review of ${shortSha(entry.commit)}`, run);
}

/** Start the reviewer-fix landing a `fixed` verdict's settle asked for, as the one task in
 * `p.reviewFix` — replacing the review record (whose own cleanup then leaves the slot alone).
 * `mergeReviewerFix` does the whole landing — pin sync, pre-check, merge, merged-tree re-verify
 * and the settle that requeues the fix — in the post-review worktree, holding no permit of its
 * own; its internal runs take the merge tiers as the merge slot's do. A throw inside it is
 * reported best-effort like any task's, and the entry stays as the settle left it. */
function startReviewerFix(
  ctx: MergePipelineContext,
  p: MergePipeline,
  entry: PostReview,
  fix: string,
  reasons: string[],
  author: RoleRunner,
): void {
  const task: InFlightMerge = { promise: Promise.resolve(), controller: new AbortController(), roles: [entry.role], userAborted: false };
  p.reviewFix = task;
  const detach = abortOnShutdown(ctx.signal, task.controller);
  const run = (async () => {
    try {
      await mergeReviewerFix(ctx, entry, fix, reasons, author.state);
    } catch (err) {
      warnEventBestEffort(ctx.root, TUMWATER_SOURCE, `the reviewer fix of ${shortSha(entry.commit)} could not land: ${errorMessage(err)}`);
    } finally {
      detach();
      if (p.reviewFix === task) p.reviewFix = null;
    }
  })();
  task.promise = guardMergeTask(ctx.root, `reviewer fix of ${shortSha(entry.commit)}`, run);
}
