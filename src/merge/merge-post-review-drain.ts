import type { SemaphoreLease } from "../concurrency/semaphore.js";
import { warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { postReviewWorktreePath } from "../paths.js";
import { useWorktree } from "../git/worktree-use.js";
import { readPostReviews, reviewMergedCommit, unreviewed, type PostReview } from "../review/post-merge-review.js";
import { fileDroppedReview, settlePostReviewOutcome, type PostReviewSettleHooks } from "../review/post-merge-review-settle.js";
import { shortSha } from "../text/format.js";
import { errorMessage } from "../text/text.js";
import { abortOnShutdown, acquireUnlessAborted, guardMergeTask, type InFlightMerge, type MergePipeline, type MergePipelineContext } from "./merge-pipeline.js";
import { resolveAuthor, VERIFY_TIER } from "./merge-author.js";
import { seamHoldKey, seamPairName } from "../config/config-views.js";
import { mergeReviewerFix } from "./merge-post-review-fix.js";

/** One poll of the post-merge reviews: a rejected commit is answered by the reviewer's own fix
 * (Forward, never back 1/6) — never by a revert — and a fix its pre-check rejects leaves that
 * entry rejected with no landed fix; an unverified (host-sleep) tree is also withheld, but that
 * entry stays queued for another review. Either way the next unreviewed commit starts its review
 * task. One review at a time, parked or running; starts a task and returns. */
export function drainPostReviews(ctx: MergePipelineContext, p: MergePipeline): void {
  const pending = readPostReviews(ctx.root);
  if (pending.length === 0) return;
  if (p.postReview !== null || ctx.startHeld()) return;
  const next = pending.find(unreviewed);
  if (next) startPostReview(ctx, p, next);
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

/** Start one review task and record it in `p.postReview` until it settles. It parks for a team
 * permit at VERIFY_TIER, ahead of every queued role run, as a pre-merge verification does. It
 * used to start only when a permit was free at the poll and never queue, and the peek's
 * synchronous return cleared `p.postReview` before the drain stored the task, leaving a settled
 * task in the slot. On 2026-11-03 that stopped every review until the next restart: 2 reviews
 * against 81 merges, 68 commits waiting. */
function startPostReview(ctx: MergePipelineContext, p: MergePipeline, entry: PostReview): void {
  const { root, semaphore } = ctx;
  // The review names its commit's author role, so the restart and shutdown wording says what it
  // waits on and `tumwater abort --role <author>` reaches it (BUGS.md 2026-11-19).
  const task: InFlightMerge = { promise: Promise.resolve(), controller: new AbortController(), roles: [entry.role], userAborted: false, parked: true, review: true };
  p.postReview = task;
  const detach = abortOnShutdown(ctx.signal, task.controller);
  const author = resolveAuthor(ctx, entry.role);
  // The verdict's two caller-owned acts (plans/review-as-run.md part 1): a fix lands through the
  // pipeline's fix landing, and a dropped review is filed by the settle module's own filer.
  const hooks: PostReviewSettleHooks = {
    mergeFix: (reviewed, fix, reasons) => mergeReviewerFix(ctx, reviewed, fix, reasons, author.state),
    fileDropped: (reviewed, detail) => fileDroppedReview(ctx.root, reviewed, detail),
  };
  const run = (async () => {
    try {
      const lease = await acquireUnlessAborted(semaphore, VERIFY_TIER, task.controller.signal);
      if (!admitPostReview(root, lease, task, ctx, entry)) return;
      // The review AND the settle that may land its fix run under one hold of the post-review
      // worktree, so nothing can reset or reuse it between the reviewer's edit and the commit
      // that captures it, or between that commit and the landing that checks the fix ref back
      // out (plans/review-as-run.md part 1). The permit rides the review only, as before.
      await useWorktree(root, postReviewWorktreePath(root), async () => {
        let outcome;
        try {
          // The reviewer's final run is folded into the AUTHORING role here (foldMergeUsage on
          // the run's own seam — exactly the reviewer seam the run executed on), exactly as the
          // pre-merge gate folds its final reviewer run (merge-core's reviewPinnedChange folds
          // gate.run). runGatePi folds only a RETRIED first attempt, never the final run, so
          // this is the final run's one fold — not a double count. Without it a post-merge
          // review's cost and its 429 / backend stamps never reach the author (BUGS.md
          // 2026-11-16). The retried fold inside runGatePi already stamps the hold before any
          // wait; this stamps the outcome it ends on.
          outcome = await reviewMergedCommit(
            root,
            ctx.liveConfig,
            entry,
            (opts) =>
              author
                .runGatePi(opts)
                .then((pi) => {
                  author.foldMergeUsage(pi, seamHoldKey(opts.config), seamPairName(opts.config));
                  return pi;
                }),
            task.controller.signal,
            postReviewWorktreePath(root),
          );
        } finally {
          lease?.release(); // lease is non-null once admission passed; the `?.` keeps the guard honest
        }
        await settlePostReviewOutcome(root, entry, outcome, hooks, task.controller.signal.aborted);
      });
    } catch (err) {
      warnEventBestEffort(root, TUMWATER_SOURCE, `the post-merge review of ${shortSha(entry.commit)} could not run: ${errorMessage(err)}`);
    } finally {
      detach();
      if (p.postReview === task) p.postReview = null;
    }
  })();
  task.promise = guardMergeTask(root, `post-merge review of ${shortSha(entry.commit)}`, run);
}
