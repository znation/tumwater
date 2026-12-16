/** Settling a post-merge review's verdict: the arms one `PostReviewOutcome` shape answers with,
 * the backoff a transient failure stamps, and the filing of a review dropped at the failure
 * limit. The home moved here from the merge pipeline (plans/review-as-run.md part 1) so a review
 * run can settle its own verdict without one: the settle takes the two acts that belong to its
 * caller — landing a fix and filing a dropped review — as a hooks object instead of a pipeline
 * context, and this module imports nothing from src/merge/. */
import { fileBugsOnMain } from "../backlog/backlog-file-bugs.js";
import { logEventBestEffort, warnEventBestEffort } from "../events/events.js";
import { escalatedHoldMs } from "../team/team-hold.js";
import { shortSha } from "../text/format.js";
import { formatDate } from "../text/datetime.js";
import { collapseWhitespace, errorMessage } from "../text/text.js";
import {
  POST_REVIEW_FAILURE_LIMIT,
  readPostReviews,
  settlePostReview,
  unreviewed,
  type PostReview,
  type PostReviewOutcome,
} from "./post-merge-review.js";

/** The one act a verdict needs that the settle module owns no business knowing: `fileDropped`
 * files the review the verdict drops at POST_REVIEW_FAILURE_LIMIT as ordinary backlog work.
 * Landing a fix is no longer a hook's business (plans/review-as-run.md part 3): the review run
 * already committed the repair and pinned it at its review-fix ref, and the merge drain lists
 * that ref as an ordinary pin — the `fixed` arm below only records the entry as awaiting the
 * landing. */
export interface PostReviewSettleHooks {
  fileDropped(entry: PostReview, detail: string): Promise<void>;
}

/** How a dropped review's BUGS.md entry is settled, written into the entry itself. The drain
 * settles the review, so it never runs again and no later failure can lift a bugfix
 * wait-for-the-next-failure note: on 2026-10-29/30 seven entries were parked that way after
 * their commits had been checked, and every open bug ended up held. */
const DROPPED_REVIEW_CLOSE =
  "To settle it, read the commit's diff on main: fix what is wrong, or move this entry to Fixed with a Fix paragraph " +
  "naming what you checked. Do not park it with a Needs review note: the review never runs again, so nothing would " +
  "lift the note.";

/** File a post-merge review that is being dropped at POST_REVIEW_FAILURE_LIMIT (its commit stays
 * on main, so it becomes ordinary backlog work a role can pick up) as one BUGS.md `## Open`
 * entry in a best-effort `tumwater(operator):` commit. A skipped filing (off-base checkout or a
 * BUGS.md with uncommitted changes) or a throw logs one warning and returns, so a filing problem
 * never prevents the entry from being dropped and never throws out of the caller. */
export async function fileDroppedReview(
  root: string,
  entry: PostReview,
  failure: string,
  finding?: string[],
): Promise<void> {
  // The machine-readable record of the drop: the warning names the commit by short SHA only, so a
  // reader cannot select or match it. Logged before the filing, so a filing failure keeps it too.
  logEventBestEffort(root, { source: entry.role, type: "review_dropped", commit: entry.commit, summary: entry.summary, reason: failure });
  try {
    const outcome = await fileBugsOnMain(
      root,
      [
        {
          title: `post-merge review of ${shortSha(entry.commit)} never reached a verdict (found by the review role ${formatDate(new Date())})`,
          // The failure text is untrusted and can carry newlines (a backend/stderr trace) or a
          // `## `/code-fence line that would make appendBugEntryLocked call fail() and exit the
          // whole drain; folding it to one line keeps the body structurally sound, so a hostile
          // failure skips the filing via the ordinary throw path instead of killing the process.
          // A review that got as far as a finding names it too: the reviewer's objection is what a
          // role acting on this entry needs, and a withheld fix used to be all the entry carried.
          body: collapseWhitespace(
            `The post-merge review of commit \`${entry.commit}\` (${entry.summary}) never reached a verdict: ${failure}.` +
              (finding && finding.length > 0
                ? ` The reviewer's finding on the reviewed change: ${finding.join("; ")}.`
                : "") +
              ` It stays on main as ordinary unreviewed backlog work. ${DROPPED_REVIEW_CLOSE}`,
          ),
        },
      ],
      () => "File an unreviewed post-merge commit in BUGS.md",
    );
    if (outcome.status === "skipped") {
      warnEventBestEffort(root, entry.role, `could not file the dropped post-merge review of ${shortSha(entry.commit)} in BUGS.md (${outcome.reason})`);
    }
  } catch (err) {
    warnEventBestEffort(root, entry.role, `could not file the dropped post-merge review of ${shortSha(entry.commit)} in BUGS.md: ${errorMessage(err)}`);
  }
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

/** Settle a review's verdict, one arm per `PostReviewOutcome` shape: `approve` clears the entry
 * (`settlePostReview(null)`), `reject` keeps it with the reviewer's recorded reasons,
 * `exhausted` clears it with no reviewer fix, a transient `infrastructure` failure warns and keeps
 * the entry WITHOUT counting it toward `POST_REVIEW_FAILURE_LIMIT` or filing a bug, a `fixed`
 * verdict records the pinned repair on the entry (its finding and the fix sha, which keeps the
 * entry out of the owed-review selection until the merge drain lands the pin and re-settles it
 * with the landed sha), and a plain `failed` warns and either files-and-drops at the limit or
 * keeps it with the incremented count.
 * The `aborted` flag is read once by the caller, at the point the ladder read it, so a shutdown
 * between the run and this settles nothing. */
export async function settlePostReviewOutcome(
  root: string,
  entry: PostReview,
  outcome: PostReviewOutcome,
  hooks: PostReviewSettleHooks,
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
  else if (outcome.kind === "fixed") {
    // The reviewer's repair is already committed and pinned at the review-fix ref (the review
    // run's work, surviving the slot's release). Record it on the entry so the owed-review
    // selection skips it while the pin waits: `fixed` is set (so `unreviewed` is false) and the
    // verdict's reasons ride as `finding` — what the merge drain's settle keeps open when the
    // gate rejects the fix, and what a reader sees while the repair waits. The drain's landing
    // re-settles the entry with the sha that actually merged (INV-BT8).
    settlePostReview(root, entry.commit, {
      ...entry,
      ...(outcome.reasons.length > 0 ? { finding: outcome.reasons } : {}),
      fixed: outcome.fix,
      resume: undefined,
    });
  }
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
      await hooks.fileDropped(entry, outcome.detail);
      settlePostReview(root, entry.commit, null);
    } else {
      // The count still brakes a review that never finishes; a progressing timeout's kept session
      // lets each attempt continue the last instead of restarting (BUGS.md 2026-11-18).
      const resume = outcome.resumable === true ? true : undefined;
      settlePostReview(root, entry.commit, { ...entry, failures, lastFailure: outcome.detail, consecutiveTransientFailures: 0, resume });
    }
  }
}
