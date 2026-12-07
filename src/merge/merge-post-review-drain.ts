import type { SemaphoreLease } from "../concurrency/semaphore.js";
import { warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { POST_REVIEW_FAILURE_LIMIT, readPostReviews, reviewMergedCommit, settlePostReview, type PostReview, type PostReviewOutcome } from "../review/post-merge-review.js";
import { shortSha } from "../text/format.js";
import { errorMessage } from "../text/text.js";
import { abortOnShutdown, acquireUnlessAborted, guardMergeTask, type InFlightMerge, type MergePipeline, type MergePipelineContext } from "./merge-pipeline.js";
import { resolveAuthor, VERIFY_TIER } from "./merge-author.js";
import { escalatedHoldMs } from "../team/team-hold.js";
import { seamHoldKey, seamPairName } from "../config/config-views.js";
import type { RoleRunner } from "../runner/runner.js";
import { fileDroppedReview, mergeReviewerFix } from "./merge-post-review-fix.js";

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

/** Whether an entry still awaits its review. A `fixed` entry is a settled record naming both shas
 * (the reviewed commit and its landed fix); a rejected one is terminal too — the reviewer proposed
 * no fix, or its pre-check withheld the one it proposed — so neither is ever re-reviewed (Forward
 * never back 1a/6). An entry still inside its transient-failure backoff (`notBeforeMs` in the
 * future) is not reviewable yet either: the last review run ended on a provider failure and the
 * team is re-probing the wall on a schedule, not every poll (BUGS.md 2026-11-16), so the drain
 * skips it until the deadline passes and picks the next due entry — a later entry's review still
 * runs, only the wall-fed one waits. */
function unreviewed(e: PostReview): boolean {
  if (e.rejected !== undefined || e.fixed !== undefined) return false;
  if (e.notBeforeMs !== undefined && e.notBeforeMs > Date.now()) return false;
  return true;
}

/** The backoff a run that ended on a transient provider failure schedules, in ms: the longest
 * of the team-hold base (provider rate limits meter in per-minute buckets, so a minute is the
 * shortest pause that lets one refill) doubled with the entry's consecutive transient failures
 * and the run's own retry-after, capped at the team-hold cap — the same escalation the team hold
 * uses, so a wall that outlasts every re-probe re-probes a few times an hour instead of parking
 * the review forever and never hammering the provider every poll (BUGS.md 2026-11-16).
 * `escalation` is how many consecutive transient failures the entry carried BEFORE this run, so
 * it is 0 on the first failure and the first pause is the one-minute base, doubling on each
 * repeat until the cap. The run's retry-after (a 429's hint) wins over the escalated base when it
 * outlasts it, since the provider asked for more than our backoff would wait; a shorter hint is
 * floored up to the base. The doubling-and-cap itself is the team hold's ladder — one
 * `escalatedHoldMs` in src/team/team-hold.ts, the module that owns the base and cap constants —
 * so the two waits cannot drift apart. */
export function reviewBackoffMs(
  escalation: number,
  retryAfterSeconds: number | undefined,
): number {
  const retryAfterMs =
    retryAfterSeconds && retryAfterSeconds > 0 ? Math.max(0, retryAfterSeconds * 1000) : 0;
  return escalatedHoldMs(escalation, retryAfterMs);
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

/** Settle a review's verdict, one arm per `PostReviewOutcome` shape: `approve` clears the entry
 * (`settlePostReview(null)`), `reject` keeps it with the reviewer's recorded reasons, `fixed`
 * routes through `mergeReviewerFix` (lands the fix or keeps the entry on a failed landing),
 * `exhausted` clears it with no reviewer fix, a transient `infrastructure` failure warns and keeps
 * the entry WITHOUT counting it toward `POST_REVIEW_FAILURE_LIMIT` or filing a bug, and a plain
 * `failed` warns and either files-and-drops at the limit or keeps it with the incremented count.
 * The `aborted` flag is read once by the caller, at the point the ladder read it, so a shutdown
 * between the run and this settles nothing. */
async function settlePostReviewOutcome(
  root: string,
  ctx: MergePipelineContext,
  entry: PostReview,
  outcome: PostReviewOutcome,
  author: RoleRunner,
  aborted: boolean,
): Promise<void> {
  // A shutdown or a restart's abort: the entry stays queued for the next generation, and its
  // review session is kept so the next attempt continues it (as a progressing timeout's does)
  // instead of throwing away every turn the aborted run had read (BUGS.md 2026-11-21). Only an
  // entry still awaiting its review is rewritten: one `tumwater review --accept` settled during
  // the run stays settled (INV-BT4).
  if (aborted) {
    if (readPostReviews(root).some((e) => e.commit === entry.commit && unreviewed(e))) {
      settlePostReview(root, entry.commit, { ...entry, resume: true });
    }
    return;
  }
  if (outcome.kind === "approve") settlePostReview(root, entry.commit, null);
  else if (outcome.kind === "reject") settlePostReview(root, entry.commit, { ...entry, rejected: outcome.reasons, resume: undefined });
  else if (outcome.kind === "fixed") await mergeReviewerFix(ctx, entry, outcome.fix, outcome.reasons, author.state);
  else if (outcome.kind === "exhausted") {
    // A self-fix chain at the backstop: reviewMergedCommit has already recorded the surviving
    // findings; the entry is cleared so nothing re-reviews it (Forward never back 2/6).
    settlePostReview(root, entry.commit, null);
  } else if (outcome.kind === "failed" && outcome.infrastructure) {
    // The run ended on a transient provider failure (a 429 or quota wall, a backend
    // failure): a world failure, not a review content failure. Keep the entry queued
    // WITHOUT counting it toward POST_REVIEW_FAILURE_LIMIT and without filing a product
    // bug — a multi-hour provider quota wall must not generate one "never reached a
    // verdict" BUGS.md entry per commit (BUGS.md 2026-11-09). A bare keep-without-count
    // is not a brake: the next poll (a couple of seconds later) re-selects the same
    // unchanged entry and re-runs the review, opening a fresh agent session every poll
    // for as long as the wall holds (BUGS.md 2026-11-16). So the entry also gets a
    // backoff deadline — the escalated pause, floored to the run's own retry-after when it
    // outlasts it, and capped at the team-hold cap — and the drain skips it until that passes,
    // so the team re-probes the wall on a schedule (a few times an hour at the cap) instead of
    // on every poll, while a later entry's review still runs now.
    warnEventBestEffort(root, entry.role, `the post-merge review of ${shortSha(entry.commit)} failed on a transient provider failure (${outcome.detail}); keeping it queued — not counted, not filed — and re-tried only once the wait clears`);
    // Each transient failure bumps the counter (persisted for the next re-probe) and sets the
    // backoff from the PRIOR count, so the first failure rests the team-hold base (one minute,
    // so a per-minute rate-limit bucket refills) and each subsequent one doubles it until the
    // cap — a still-parked wall that the provider keeps refusing re-arms from a higher base.
    const consecutiveTransientFailures = (entry.consecutiveTransientFailures ?? 0) + 1;
    settlePostReview(root, entry.commit, {
      ...entry,
      consecutiveTransientFailures,
      notBeforeMs: Date.now() + reviewBackoffMs(entry.consecutiveTransientFailures ?? 0, outcome.retryAfterSeconds),
    });
  } else {
    const failures = (entry.failures ?? 0) + 1;
    warnEventBestEffort(root, entry.role, `the post-merge review of ${shortSha(entry.commit)} failed (${outcome.detail})`);
    if (failures >= POST_REVIEW_FAILURE_LIMIT) {
      warnEventBestEffort(root, entry.role, `dropping the post-merge review of ${shortSha(entry.commit)} after ${failures} failed runs; it stays on main unreviewed`);
      await fileDroppedReview(ctx, entry, outcome.detail);
      settlePostReview(root, entry.commit, null);
    } else {
      // The count still brakes a review that never finishes; a progressing timeout's kept session
      // lets each attempt continue the last instead of restarting (BUGS.md 2026-11-18).
      const resume = outcome.resumable === true ? true : undefined;
      settlePostReview(root, entry.commit, { ...entry, failures, lastFailure: outcome.detail, consecutiveTransientFailures: 0, resume });
    }
  }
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
  const run = (async () => {
    try {
      const lease = await acquireUnlessAborted(semaphore, VERIFY_TIER, task.controller.signal);
      if (!admitPostReview(root, lease, task, ctx, entry)) return;
      let outcome;
      try {
        // The reviewer's final run is folded into the AUTHORING role here (foldMergeUsage on the
        // run's own seam — exactly the reviewer seam the run executed on), exactly as the pre-merge
        // gate folds its final reviewer run (merge-core's reviewPinnedChange folds gate.run).
        // runGatePi folds only a RETRIED first attempt, never the final run, so this is the final
        // run's one fold — not a double count. Without it a post-merge review's cost and its 429
        // / backend stamps never reach the author (BUGS.md 2026-11-16). The retried fold inside
        // runGatePi already stamps the hold before any wait; this stamps the outcome it ends on.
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
        );
      } finally {
        lease?.release(); // lease is non-null once admission passed; the `?.` keeps the guard honest
      }
      await settlePostReviewOutcome(root, ctx, entry, outcome, author, task.controller.signal.aborted);
    } catch (err) {
      warnEventBestEffort(root, TUMWATER_SOURCE, `the post-merge review of ${shortSha(entry.commit)} could not run: ${errorMessage(err)}`);
    } finally {
      detach();
      if (p.postReview === task) p.postReview = null;
    }
  })();
  task.promise = guardMergeTask(root, `post-merge review of ${shortSha(entry.commit)}`, run);
}
