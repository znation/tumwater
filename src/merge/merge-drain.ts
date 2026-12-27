import { mergeApprovedChange, RETRIABLE_MERGE_RESULTS, type MergerContext } from "./merge-core.js";
import { addMergeChange, mergeUsage, removeMergeChange, resolveWaitStage, setMergeChangeStatus } from "./merge-slot.js";
import { withRunPermit } from "../concurrency/run-permit.js";
import type { MergeEntry } from "./merge-queue.js";
import { deleteRef, headOf, refAbsentFromFiles, refsUnder } from "../git/git.js";
import { gitTryOrEmpty } from "../git/git-run.js";
import { mergeRefName, REVIEW_FIX_REF_PREFIX, reviewRunSessionDir } from "../paths.js";
import { pinCommitDates, reviewFixPinDates } from "./merge-pins.js";
import { errorMessage } from "../text/text.js";
import { warnEventBestEffort, logEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { saveRunnerState, saveRunnerStateBestEffort } from "../runner/runner-state.js";
import { inboxSize } from "../inbox/inbox.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";

import { addPostReview, POST_REVIEW_FAILURE_LIMIT, readPostReviews, settlePostReview, type PostReview } from "../review/post-merge-review.js";
import { fileDroppedReview } from "../review/post-merge-review-settle.js";
import { gateBuildPrecheck } from "../review/review-precheck.js";
import { setupFailureResult } from "../agent/agent-settle.js";
import { firstReason } from "../text/phrases.js";
import { recordReview } from "../run/run-apply.js";
import { shortSha } from "../text/format.js";
import { subscribeEvents } from "../events/events.js";
import { treeDiffFiles } from "../git/git-diff.js";
import { isExemptDiff } from "../review/exemptions.js";
import type { TumwaterConfig } from "../config/config-schema.js";
import {
  abortOnShutdown,
  acquireUnlessAborted,
  discardPinnedRefs,
  guardMergeTask,
  settleMergeOutcome,
  type InFlightMerge,
  type MergePipeline,
  type MergePipelineContext,
} from "./merge-pipeline.js";
import { withdrawnEntries } from "./merge-withdrawn.js";
import { pinnedMergeEntry, pinnedRetrySha, recoveredMetadata } from "../runner/runner-leftover.js";
import { MERGE_TIER, VERIFY_TIER, resolveAuthor } from "./merge-author.js";
import type { RoleRunner } from "../runner/runner.js";
import type { PiRunResult } from "../pi/pi-run-result.js";
import type { RunResult } from "../run/run-outcome.js";
import type { RunnerState } from "../runner/runner-state-types.js";

/** The one change a gate-then-merge task holds, built in memory by startMerge: the pin's
 * entry, when the task started (the outcome event's durationMs runs from here), and the
 * authoring runner's wiring — the gate and merge run with its state, usage fold and pi. The
 * task's own InFlightMerge carries the controller and the abort flags. */
interface MergeTaskRecord {
  entry: MergeEntry;
  startedAt: number;
  author: RoleRunner;
  foldUsage: (run: PiRunResult) => void;
  /** A reviewer-fix pin's ref (plans/review-as-run.md part 3), carried onto the merge request so
   * the gate's sync, approved-head tracking and terminal discards move the fix's own ref and
   * never the role's merge ref. Absent for an authored change. */
  pinRef?: string;
}

/** Whether a merged change still needs a post-merge review: the pre-merge gate skips review when
 * it is disabled or the diff is exempt, so those changes queue none either. A diff that cannot be
 * read queues the review. */
async function postReviewDue(config: TumwaterConfig, root: string, commit: string): Promise<boolean> {
  if (!config.review.enabled) return false;
  const files = await treeDiffFiles(root, `${commit}^`, commit);
  return files === null || !isExemptDiff(files, config.review.exemptPaths);
}

/** One poll of the merge queue (the scheduler's WHEN: after the gates, never while a restart
 * or a disk hold is pending): the merge drain's one serial gate-then-merge task per kept pin —
 * a pinned change is gated and merged by the one task (drainMerge, below). A kept pin is the
 * role's own authored change OR a reviewer's fix listed from its review-fix ref (plans/review-
 * as-run.md part 3); both are ordered by their commit date and gated and merged alike. Since
 * plans/review-as-run.md part 2d the drain starts NO post-merge review: the scheduling pass
 * selects the owed reviews (the queue's own `unreviewed` selection) and the launch pass runs
 * each on the author runner's `reviewRun` arm, so a reviewer-provider hold parks the review
 * starts there and never a merge entry — no verify or landing waits on the reviewer. A
 * pinned merge is COMMITTED work awaiting completion, not a new run, so the budget and
 * user-pause gates deliberately do not hold it (pausing it would leave main behind while the
 * interlock blocks that role's next run forever). Starts tasks and returns; never awaits them
 * — authors keep running behind them, which is the entire point. */
export async function drainMergeQueue(ctx: MergePipelineContext, p: MergePipeline): Promise<void> {
  await drainMerge(ctx, p);
}

/** The merge drain — the queue's one whole stage: start ONE gate-then-merge task for the oldest
 * eligible kept pin (its commit's date; the list's order breaks ties; the director's own pin
 * goes first while its inbox holds a prompt) — the role's own authored pin or a reviewer's fix
 * listed from its review-fix ref (plans/review-as-run.md part 3), which the drain orders by the
 * fix commit's date beside the authored pins. A queue file in
 * `.tumwater/merge-queue/` an older build left starts nothing: the drain reads only the live
 * merge pins. The stale/dangling-pin drops and `startHeld` — checks the verify stage used to
 * own — run here in the serial drain, so a pinned change is gated and merged by the one task
 * (startMerge) and no separate verification starts at all. A pin whose gate/merge the pipeline
 * does not reach is left for the next poll; the merge slot frees when its task settles, so the
 * next poll starts the next pin. The drain is single-flight (INV-G6): it checks the slot before
 * its first await and re-checks it right before each startMerge, so overlapping drains (a test
 * that runs a background pump and a pumpUntil) never start a duplicate task for the same pin. */
export async function drainMerge(ctx: MergePipelineContext, p: MergePipeline): Promise<void> {
  // First gate (INV-G6): a merge already in flight means this poll starts nothing. Because this
  // runs before the drain's first await, a concurrent drain that begins while one is in flight
  // sees the slot taken and returns here; the re-checks right before each startMerge below cover
  // the overlap that passes this gate in the drain's async gaps.
  if (p.merge !== null) return;
  // The reads below await git, so a drain that entered with the slot free can find it taken by a
  // concurrent drain that started first. Each start re-checks just before the assignment (single
  // flight: one gate-then-merge task at a time, BUGS.md 2026-11-09).
  if (p.merge !== null) return;
  // Scan the pinned runners and the live reviewer-fix pins oldest pin first (the director's own
  // pin first while its inbox holds a prompt), and start the one
  // task for the first kept pin the drain may retry itself (pinnedRetrySha allows for an authored
  // pin, the entry's own settle rule for a reviewer-fix pin). A queue file an older build left
  // starts nothing: the drain reads only the live merge pins. pinnedRetrySha deletes a dangling
  // or stale pin and refuses a pin at MERGE_CONFLICT_LIMIT, which the drain leaves untouched for
  // its author's hand-back, exactly as recovery does. One task per poll.
  const pinned = await pinCandidatesOrdered(ctx);
  for (const candidate of pinned) {
    if (p.merge !== null) return; // one task at a time: the next pin waits in its ref
    if (candidate.reviewFix !== undefined) {
      // A reviewer-fix pin (plans/review-as-run.md part 3): the review run committed the repair
      // and pinned it at its review-fix ref. The pin's own eligibility: the entry must still be
      // an open review — the candidate scan dropped refs whose entry was gone or terminally
      // rejected, and this re-read catches one settled between the scan and the start (a
      // `tumwater review --accept` landing in that window): the pin is dropped unmerged.
      const { entry: reviewed, ref } = candidate.reviewFix;
      const current = readPostReviews(ctx.root).find((e) => e.commit === reviewed.commit);
      if (current === undefined || current.rejected !== undefined) {
        await deleteRef(ctx.root, ref);
        continue;
      }
      if (ctx.startHeld(candidate.runner.role)) continue;
      // Same single-flight re-check as the authored pin's below: the reads above awaited git.
      if (p.merge !== null) return;
      p.merge = await startReviewFixMerge(ctx, p, candidate, current);
      return;
    }
    const runner = candidate.runner;
    // A withdrawn claim's pin is not merged here: its role's next run sets the work aside
    // before leftover recovery (runner-leftover.ts setAsideWithdrawnWork), because such a pin
    // carries no claim the merge's own withdrawn check can read. The scheduling pass that
    // leaves this marker runs after the drain, so the pin check below also reads the runner's
    // live claim on the first poll after a withdrawal.
    if (runner.state.withdrawn !== undefined) continue;
    const sha = await pinnedRetrySha(ctx.root, runner.role, ctx.mainBranch, runner.state);
    if (sha === null) {
      // pinnedRetrySha dropped a stale or dangling pin, or found one at the conflict limit:
      // clear the in-flight marker it read, so neither leaves an observer reading a merge no
      // process is running.
      removeMergeChange(ctx.root, runner.role);
      continue;
    }
    const entry = await pinnedMergeEntry(ctx.root, runner.role, sha, { currentRun: runner.state.runs });
    if (await pinClaimWithdrawn(ctx, runner, entry.run)) continue;
    if (ctx.startHeld(runner.role)) continue;
    // Same single-flight re-check as the serial drain's one-task rule: the pin's pinnedRetrySha /
    // pinnedMergeEntry / pinClaimWithdrawn each awaited git, so a concurrent drain may have
    // assigned the slot since the reservation at the top of the drain.
    if (p.merge !== null) return;
    p.merge = startMerge(ctx, p, entry, null);
    return;
  }
}

/** One drain candidate: a runner and the pin its merge task would gate — the role's own
 * authored change (no `reviewFix`), or a reviewer's fix listed from its review-fix ref (part 3),
 * attributed to the runner that made the fix. `date` is the pin's commit date, the drain's
 * oldest-first order; a pin whose date cannot be read sorts last. */
interface PinCandidate {
  runner: RoleRunner;
  date: number;
  reviewFix?: { entry: PostReview; ref: string; sha: string };
}

/** Every drain candidate — the pinned runners' authored pins and the live reviewer-fix pins —
 * oldest pin first, except that the director's authored pin leads while its inbox holds a
 * prompt (directorFirstWhenPrompted). One `for-each-ref` per prefix reads the commit dates
 * (pinCommitDates, reviewFixPinDates); a single candidate keeps its order without the date
 * reads, as the drain's runner order used to. Equal dates keep the list's order (a stable
 * sort): authored pins first, then review-fix pins in ref order. */
async function pinCandidatesOrdered(ctx: MergePipelineContext): Promise<PinCandidate[]> {
  const authored: PinCandidate[] = pinCandidates(ctx).map((runner) => ({ runner, date: Number.POSITIVE_INFINITY }));
  const fixPins = await reviewFixCandidates(ctx);
  const all = [...authored, ...fixPins];
  if (all.length < 2) return directorFirstWhenPrompted(ctx.root, all);
  const dates = await pinCommitDates(ctx.root);
  const fixDates = await reviewFixPinDates(ctx.root);
  for (const c of authored) c.date = dates.get(c.runner.role) ?? Number.POSITIVE_INFINITY;
  for (const c of fixPins) {
    c.date = fixDates.get(c.reviewFix?.ref.slice(REVIEW_FIX_REF_PREFIX.length) ?? "") ?? Number.POSITIVE_INFINITY;
  }
  return directorFirstWhenPrompted(ctx.root, all.sort((a, b) => a.date - b.date));
}

/** The director's own authored pin goes first while its inbox holds a deliverable prompt
 * (inboxSize counts only prompts that are due now, so a deferred prompt does not count). The
 * director's queued prompt is held by its own pin (skip.ts ownPinDraining), so its pin must
 * not wait behind every older feature, bugfix and maintenance pin. A reviewer-fix pin is not
 * the director's, and an empty inbox leaves the date order as it is. */
function directorFirstWhenPrompted(root: string, candidates: PinCandidate[]): PinCandidate[] {
  if (inboxSize(root, DIRECTOR_ROLE) === 0) return candidates;
  const at = candidates.findIndex((c) => c.reviewFix === undefined && c.runner.role === DIRECTOR_ROLE);
  const director = candidates[at];
  if (director === undefined || at <= 0) return candidates;
  return [director, ...candidates.slice(0, at), ...candidates.slice(at + 1)];
}

/** The live reviewer-fix pins (plans/review-as-run.md part 3): every ref under the review-fix
 * prefix whose queue entry still exists and whose ref has moved PAST the reviewed commit — the
 * review run committed the repair and advanced the ref from C to the fix commit, so the ref names
 * a real repair the drain can gate and merge, whether or not the entry recorded the fix yet (a
 * crash between the ref's advance and the settle loses nothing: the merged settle re-records it).
 * A ref whose entry is gone (accepted or dropped meanwhile) is dropped unmerged; a ref still
 * pointing AT C is deleted — the review has not committed a repair, so it is either in flight
 * (the run re-establishes the ref when the repair lands, so the delete cannot break it) or the
 * review ended without one (a failed run's leftover, the retired landing's withheld-fix pin):
 * either way it pins no repair and must not pin forever. Each pin is attributed to the entry's
 * role through resolveAuthor, the same resolution the task's author wiring uses, so a disabled
 * author's fix still lands through a throwaway runner's wiring. */
async function reviewFixCandidates(ctx: MergePipelineContext): Promise<PinCandidate[]> {
  const refs = await refsUnder(ctx.root, REVIEW_FIX_REF_PREFIX).catch(() => []);
  if (refs.length === 0) return [];
  const queue = readPostReviews(ctx.root);
  const pins: PinCandidate[] = [];
  for (const { ref, sha } of refs) {
    if (!ref.startsWith(REVIEW_FIX_REF_PREFIX)) continue;
    // The ref names the REVIEWED commit's short sha (reviewFixRef), whatever sha it now holds.
    const suffix = ref.slice(REVIEW_FIX_REF_PREFIX.length);
    const entry = queue.find((e) => shortSha(e.commit) === suffix);
    if (entry === undefined || entry.rejected !== undefined) {
      // Gone (accepted, dropped or settled elsewhere) or terminally rejected: the ref pins a
      // review that is no longer open — dropped unmerged.
      await deleteRef(ctx.root, ref);
      continue;
    }
    if (sha === entry.commit) {
      // Still at the reviewed commit: no repair to land — the review is in flight or ended
      // without one; the ref pins nothing (see the doc above).
      await deleteRef(ctx.root, ref);
      continue;
    }
    pins.push({ runner: resolveAuthor(ctx, entry.role), date: Number.POSITIVE_INFINITY, reviewFix: { entry, ref, sha } });
  }
  return pins;
}

/** The runners that may hold a pin, in runner order. A runner the ref files settle as having no
 * pin is dropped without yielding: an empty-queue poll must not add an async hop just to confirm,
 * on most polls, that nothing is pinned (a concurrent parked task's permit window). A present or
 * unsettled ref stays, for pinnedRetrySha to resolve through git. */
function pinCandidates(ctx: MergePipelineContext): RoleRunner[] {
  return ctx.runners.filter((r) => !refAbsentFromFiles(ctx.root, mergeRefName(r.role)));
}

/** Whether the pin's own run still owes its live claim and main no longer lists that entry.
 * The scheduling poll that turns such a claim into RunnerState.withdrawn runs after the drain,
 * so without this read the drain would merge the pin on the first poll after a withdrawal,
 * before the marker exists. Only the pin's authoring run may lend its claim: a role can hold
 * an older pin while a later run's claim names another entry. */
async function pinClaimWithdrawn(
  ctx: MergePipelineContext,
  runner: RoleRunner,
  pinRun: number,
): Promise<boolean> {
  const { claim, revision, resumePending, resumePromptFile, runs } = runner.state;
  const owesClaim = revision !== undefined || (resumePending === true && resumePromptFile === undefined);
  if (!owesClaim || claim === undefined || pinRun !== runs) return false;
  // Read the claim against main itself, not the pin: this asks only whether the claim's
  // entry is still listed, while the pin's own moved-out entries stay the merge's check.
  const withdrawn = await withdrawnEntries(ctx.root, ctx.mainBranch, runner.role, ctx.mainBranch, claim);
  return withdrawn.length > 0;
}

/** Signals that a restart or disk hold closed the start gate while the task waited for its
 * gate permit, so the gate must not start. The task keeps its entry queued exactly as a parked
 * verification did; it is control flow, not a failure, so the task's catch does not record it. */
class GateDeferredByHold extends Error {}

/** Distinguishes the tasks' `merged` events: a role's other merges can run concurrently with
 * its queue entry's gate-then-merge (a post-merge-review fix or a refusal note merges through
 * mergeToMain as the same `source` role), so the task must recognise its OWN landing. */
let mergeTaskSeq = 0;

/** How many gate-then-merge tasks this process has started, for the mergeTaskStarts() getter.
 * Bumped once per startMerge call, before its task runs. */
let mergeTaskStartsTotal = 0;

/** How many gate-then-merge tasks this process has started. A single kept pin may own at
 * most one at a time (the single-flight invariant, INV-G6), so a drain that starts one for a
 * pin already held by a live task is the duplicate the drain race can produce; the merge-drain
 * regression drives two overlapping drains and reads this to pin the shape. */
export function mergeTaskStarts(): number {
  return mergeTaskStartsTotal;
}

/** Clear the gate-then-merge start counter so a test that starts tasks can read its own starts
 * in isolation. Exported for test/merge-drain.test.ts; production code never calls it. */
export function resetMergeTaskStarts(): void {
  mergeTaskStartsTotal = 0;
}

/** Run the change's merge the way `startMerge`'s task used to: when the task's role is already
 * user-aborted, end the change "aborted" here (the entry dropped, and the pin discarded in the
 * task's finally); otherwise mark the change `merging` and run `mergeApprovedChange`, which owns
 * the change's one gate. Returns the reached `RunResult`, or `undefined` when the merge did not
 * reach one — a user abort, or a throw that is not a `GateDeferredByHold` (a hold that closed the
 * gate during the permit wait defers it: the task keeps its entry for the next poll and records
 * no failure; any other throw is a plumbing failure, so the entry stays queued and unapproved,
 * the message rides on the role's state, and the next poll re-runs it on the surviving pin).
 * An unwritable state file in that catch warns and keeps going so the task's settle and slot-
 * release still run, exactly as the inline catch did. */
async function runMergeApproval(
  root: string,
  role: string,
  merge: InFlightMerge,
  entry: MergeEntry,
  author: RoleRunner,
  v: MergeTaskRecord,
  mergerCtxOf: (v: MergeTaskRecord) => MergerContext,
): Promise<RunResult | undefined> {
  if (merge.userAborted) {
    // A user abort that lands before the change starts ends it here: "aborted" written back,
    // the entry dropped, and (in the finally) the pin discarded.
    return "aborted";
  }
  setMergeChangeStatus(root, role, "merging");
  try {
    return await mergeApprovedChange(
      mergerCtxOf(v),
      {
        role,
        sha: entry.sha,
        runNumber: entry.run,
        summary: entry.summary,
        // The task owns the change's one gate: mergeApprovedChange runs reviewQueuedChange
        // under gatePermit before mergeToMain.
        ...(entry.claim !== undefined ? { claim: entry.claim } : {}),
        body: entry.body,
        highFriction: entry.highFriction,
        ...(entry.revisionRound !== undefined ? { revisionRound: entry.revisionRound } : {}),
        ...(entry.priorReview !== undefined ? { priorReview: entry.priorReview } : {}),
        // A reviewer-fix pin's task gates the fix's own ref, not the role's merge ref
        // (plans/review-as-run.md part 3).
        ...(v.pinRef !== undefined ? { pinRef: v.pinRef } : {}),
      },
    );
  } catch (err) {
    // A hold that closed the gate during the permit wait defers the gate: the task keeps its
    // entry for the next poll and records no failure. Any other throw is a plumbing failure:
    // the entry stays queued and unapproved, the message rides on its role's state, and the
    // next poll re-runs it on the surviving pin.
    if (!(err instanceof GateDeferredByHold)) {
      author.state.lastError = errorMessage(err);
      // The catch exists to keep the entry queued when the merge throws. A throw out of this
      // write — an unwritable state file — must not skip the settle and the finally that frees
      // the merge slot, or the pipeline wedges with p.merge set forever; the write is
      // bookkeeping a later save retries, so warn and keep going.
      try {
        saveRunnerState(root, author.state);
      } catch (writeErr) {
        warnEventBestEffort(
          root,
          TUMWATER_SOURCE,
          `the merge error for ${role} could not be saved: ${errorMessage(writeErr)}`,
        );
      }
    }
    return undefined;
  }
}

/** Settle the outcome a merge task reached, when `settleOne` never fired: keep the
 * `if (!settled)` guard over the task's own `settled` snapshot (set exactly once, where
 * `settleOne` fires) and its four arms. Settle "changed" when this task's own `mergedCommit`
 * event fired, else the reached result, else "aborted" under a user abort, else remove the
 * change marker. A completed outcome wins over a late abort, so a merge that already landed is
 * never rewritten as "aborted". A retriable outcome has not landed, though: there the operator's
 * stop wins, so the change cannot be re-queued against the pin the task's finally then discards;
 * a change with no result (deferred or thrown before its outcome) settles aborted for a user
 * stop as well.
 *
 * A `merged` event fires inside the lock the moment the fast-forward moves main, and the task's
 * subscription keeps only THIS task's tagged event (a concurrent post-merge-review fix or refusal
 * note also logs `merged` under the same role). So a set `mergedCommit` is the ground truth that
 * this change LANDED — it outranks whatever the merge reported. If a consumed abort lands after
 * the ff, the merge can still throw before it finalizes (result stays undefined), and the branch
 * below would otherwise rewrite the already-landed change to "aborted". Landing means main holds
 * the commit, so the only honest outcome is "changed" — the same path the ordinary merged settle
 * takes. The retriable branch keeps the operator's stop for outcomes that never landed; a change
 * with no result and no landing settles aborted for a user stop, or clears its marker otherwise.
 * The call sits outside the run's catch, so a throw settling it (an unwritable state or queue
 * file) surfaces through the task's guard and the finally still frees the slot. */
async function settleReachedOutcome(
  root: string,
  role: string,
  merge: InFlightMerge,
  result: RunResult | undefined,
  mergedCommit: string | undefined,
  settled: boolean,
  settleOne: (r: RunResult) => Promise<void>,
): Promise<void> {
  // A change the merge did not reach (a plumbing throw) keeps its entry for the next poll and
  // clears its marker record; a user abort settles the change as "aborted" and discards its pin
  // in the task's finally below.
  if (!settled) {
    if (mergedCommit !== undefined) await settleOne("changed");
    else if (result !== undefined && !(merge.userAborted && RETRIABLE_MERGE_RESULTS.has(result))) await settleOne(result);
    else if (merge.userAborted) await settleOne("aborted");
    else removeMergeChange(root, role);
  }
}

/** The merge task — main's one writer in the pipeline: the first eligible kept pin's gate and
 * merge in one task (a rebase onto main's tip then the fast-forward under the merge lock). A
 * reviewer-fix pin's task (plans/review-as-run.md part 3) gates and merges the fix's ref the
 * same way — the request carries the review-fix ref as its `pinRef`, the task offers the
 * merged-tree check (INV-BT10), and the settle is the entry's own (settleReviewFixOutcome),
 * not the merge queue's. The
 * task's `mergeApprovedChange` call owns the change's ONE gate: it runs
 * `reviewQueuedChange` in the merge worktree under the gate's VERIFY_TIER team lease
 * (mergerCtxOf's gatePermit, released by merge-core before `mergeToMain`) before the merge, so
 * a queued diff never merges unreviewed and never pays a second gate. Each defined result is
 * written back and its entry dropped; a merge that leaves the change non-terminal (a resolver
 * conflict, a loss to main) keeps entry + ref for the next merge: the pin is the waiting
 * state, and the next poll re-merges it under MERGE_CONFLICT_LIMIT. A plumbing throw keeps the
 * entry queued, but unapproved: its one gate-then-merge is re-run from its pin next poll. A
 * user abort of the task's role stops the
 * merge, and the change ends "aborted" with its pin discarded; a shutdown keeps the pins. The
 * task takes no permit of its own — its only model runs are the gate's reviewer, under the
 * gatePermit VERIFY_TIER lease the gate's call holds, and merge-to-main.ts's conflict
 * resolver, which takes a shared permit at MERGE_TIER for the run's length, outside the merge
 * lock. */
function startMerge(
  ctx: MergePipelineContext,
  p: MergePipeline,
  entry: MergeEntry,
  file: string | null,
  reviewFix?: ReviewFixMerge,
): InFlightMerge {
  const { root, mainBranch, signal, roleConfig, semaphore } = ctx;
  const author = resolveAuthor(ctx, entry.role);
  const { usage, foldUsage } = mergeUsage(author, root);
  const merge: InFlightMerge = {
    promise: Promise.resolve(), // Replaced below; the placeholder satisfies the type.
    controller: new AbortController(),
    roles: [entry.role],
    userAborted: false,
    // A reviewer-fix pin's task discards the fix's OWN ref on a deliberate user stop: the fix is
    // committed work the stop throws away (plans/review-as-run.md part 3). The role's merge ref
    // is NOT part of this task's discard: the runner may hold an authored pin beside the fix
    // (part 3), and this task's stop must not throw that other change away — the task's finally
    // discards no role merge ref for a reviewFix task.
    ...(reviewFix !== undefined ? { discardRefs: [reviewFix.ref] } : {}),
  };
  // Stamped on this task's own `merged` event, so a concurrent merge for the same role cannot
  // look like this change's landing.
  const mergedTag = `merge-${++mergeTaskSeq}`;
  // Bumped once per call so a test can pin that a kept pin started at most one task (INV-G6):
  // the drain race starts a duplicate for the same pin, and this is what that duplicate does
  // (a second startMerge) even when both tasks' downstream effects look like a normal merge.
  mergeTaskStartsTotal += 1;
  const detachShutdown = abortOnShutdown(signal, merge.controller);
  // The one change the task holds. `file` is the entry's queue file (dropped once the outcome
  // is written) or null for a pin-only merge with no queue entry — a null file writes no
  // queue file and keeps the pin on a retriable outcome; `usage` is the task's own spend —
  // both ride the closures below.
  const v: MergeTaskRecord = {
    entry,
    startedAt: Date.now(),
    author,
    foldUsage,
    ...(reviewFix !== undefined ? { pinRef: reviewFix.ref } : {}),
  };
  // A reviewer-fix pin's task carries the merged-tree check's holding (INV-BT10) out of the
  // merge lock for its settle: the fix's gate pre-check ran on the synced pin OUTSIDE the lock,
  // and main can still move before mergeToMain's in-lock rebase rewrites the tree.
  const treeHeld: MergedTreeHeld = {};
  // Each change's MergerContext, resolved from its authoring runner: the live state, the role's
  // usage fold and shared pi wiring (the resolver's permit rides in the run-permit store for its
  // run, so an idle pause inside it re-takes the same team permit).
  const mergerCtxOf = (v: MergeTaskRecord): MergerContext => ({
    root,
    mainBranch,
    config: roleConfig,
    state: v.author.state,
    foldUsage: v.foldUsage,
    runGatePi: (opts) => v.author.runGatePi(opts),
    runPi: async (w, prompt, s, cfg) => {
      // A parked resolver names its wait (resolve-wait, then resolving once granted) the way
      // a parked check does (withCheckPermit): on 2026-10-12 one waited 2.5 min for a permit
      // with the merge queue behind it, reading as "merging". The resolution waits on the
      // one team total (maxConcurrent) like any other MERGE_TIER run
      // (plans/provider-concurrency.md §4). canLeaseAtOnce is acquireLease's own fast path
      // decided synchronously, so a free permit shows no wait; MERGE_TIER ignores the
      // maintenance reserve.
      const hooks = resolveWaitStage(root, v.entry.role);
      if (!semaphore.canLeaseAtOnce(MERGE_TIER)) hooks.waiting();
      const lease = await semaphore.acquireLease(MERGE_TIER);
      hooks.granted();
      try {
        // The resolver's lease rides in the run-permit store for its run, so an idle
        // pause inside it (a failed review's in-place retry) re-takes the same permit.
        return await withRunPermit(lease, () => v.author.runMergePi(w, prompt, s, cfg));
      } finally {
        lease.release();
      }
    },
    signal: () => merge.controller.signal,
    mergedTag,
    reviewHeld: () => ctx.startHeld(),
    // A reviewer-fix pin's task checks the tree the in-lock rebase produced before main moves
    // (INV-BT10); an authored change leaves the hook unset — its sync-then-gate covers the tree
    // the gate judged (merge-core.ts's own note on the window).
    ...(reviewFix !== undefined
      ? {
          verifyMergedTree: (mergeWt: string, mergedHead: string) =>
            checkReviewFixMergedTree(ctx, reviewFix, v.author, treeHeld, mergeWt, mergedHead),
        }
      : {}),
    gatePermit: async () => {
      // A gating call holds a VERIFY_TIER team lease around its gate — the tier a verification
      // used to hold — and merge-core's mergeApprovedChange releases it before
      // `mergeToMain`, whose conflict resolver takes MERGE_TIER itself. So one merge never holds
      // both tiers at once, and the gate's lease waits for the same team total as a
      // verification's did. A shutdown hands back any late grant and defers the gate: the entry
      // stays queued for the next generation, exactly as a parked verification did.
      const lease = await acquireUnlessAborted(semaphore, VERIFY_TIER, merge.controller.signal);
      // The start gate can close while the permit wait runs (a restart or disk hold). Re-check it
      // at the grant, as a parked verification does: a task queued before the hold must not start
      // its gate mid-drain or into the storm.
      if (lease === null || merge.controller.signal.aborted || ctx.startHeld(entry.role)) {
        lease?.release();
        throw new GateDeferredByHold();
      }
      return () => {
        lease.release();
      };
    },
  });
  const task = (async () => {
    const { role } = entry;
    // Open the change's marker record — the observers read it from the moment the task starts.
    // The serial drain holds exactly this role's one task, so the marker keeps only its record.
    // A reviewer-fix pin's task opens no marker: the fix is the reviewer's repair landing on the
    // author's pin, not the author's own queued change (the retired landing kept no marker
    // either), and the merge cell must not read as the author's change merging.
    if (reviewFix === undefined) addMergeChange(root, entry, new Set([entry.role]));
    // The change's terminal outcome: `undefined` means the merge did not reach it (a plumbing
    // throw, or a user abort that stopped the run) and it keeps its entry.
    let result: RunResult | undefined;
    let settled = false;
    // A `merged` event names the commit the role produced: the post-merge review of the merged
    // change is queued once it settles as merged. Only this task's own tagged event counts —
    // another merge for the same role (a post-merge-review fix, a refusal note) logs `merged`
    // under the same source and must not stand in for this change's landing.
    let mergedCommit: string | undefined;
    const unsubscribe = subscribeEvents((e) => {
      if (e.type === "merged" && e.mergedTag === mergedTag && e.source === role && typeof e.commit === "string") mergedCommit = e.commit;
    });
    // A result reaches settleMergeOutcome the moment the merge finalizes it.
    const settleOne = async (r: RunResult): Promise<void> => {
      settled = true;
      if (reviewFix !== undefined) {
        // The reviewer-fix pin's settle (plans/review-as-run.md part 3): the entry's arms, not
        // the merge queue's — no merge outcome on the author's state, no queue file.
        await settleReviewFixOutcome(ctx, reviewFix, r, mergedCommit, treeHeld, author.state);
        return;
      }
      if (r === "changed" && mergedCommit !== undefined && (await postReviewDue(ctx.liveConfig, root, mergedCommit))) {
        addPostReview(root, { commit: mergedCommit, role, summary: entry.summary, ...(entry.body !== undefined ? { body: entry.body } : {}) });
      }
      await settleMergeOutcome(root, entry, author.state, r, Date.now() - v.startedAt, usage, file);
    };
    try {
      result = await runMergeApproval(root, role, merge, entry, author, v, mergerCtxOf);
      await settleReachedOutcome(root, role, merge, result, mergedCommit, settled, settleOne);
    } finally {
      unsubscribe();
      detachShutdown();
      // A deliberate user stop discards the task's own pin(s): the role's merge ref for an
      // authored change, or the review-fix ref alone for a reviewer-fix task — whose role merge
      // ref is a different, authored change the runner may hold beside the fix (part 3).
      if (merge.userAborted) await discardPinnedRefs(root, reviewFix !== undefined ? [] : merge.roles, merge.discardRefs);
      // Free the slot only if this task still owns it (INV-G6). The drain is single-flight, so
      // in practice this is always true — but an orphaned task (one a duplicate drain started
      // before the single-flight guard) or a test that overwrote p.merge must not clear the
      // slot another live task now holds: it would free the slot early and let the next poll
      // start a second task for the same head while this task is still running.
      if (p.merge === merge) p.merge = null;
    }
  })();
  merge.promise = guardMergeTask(root, merge.roles.join(", "), task);
  return merge;
}

/** A reviewer-fix pin's landing (plans/review-as-run.md part 3): the queue entry the pin belongs
 * to and the review-fix ref the review run committed the repair at. The task gates and merges the
 * ref's sha through the ordinary path; `settleReviewFixOutcome` settles the ENTRY from the reached
 * result — the merge queue's settle owns nothing here. */
interface ReviewFixMerge {
  entry: PostReview;
  ref: string;
}

/** Build the reviewer-fix pin's merge task: the ref's sha as the change, the entry's role as the
 * author (resolveAuthor inside startMerge supplies the wiring), and the entry's own settle
 * overlay. The merge request carries the review-fix ref as its `pinRef`, so the gate's sync,
 * approved-head tracking and terminal discards all move THAT ref and never the role's own merge
 * ref — a runner may hold one authored pin and one review-fix pin at once. */
async function startReviewFixMerge(
  ctx: MergePipelineContext,
  p: MergePipeline,
  candidate: PinCandidate,
  current: PostReview,
): Promise<InFlightMerge> {
  const { entry: reviewed, ref, sha } = candidate.reviewFix!;
  const meta = await recoveredMetadata(ctx.root, sha);
  const entry: MergeEntry = {
    role: reviewed.role,
    sha,
    run: candidate.runner.state.runs,
    summary: meta.subject ?? `Fix ${shortSha(reviewed.commit)}`,
    ...(meta.body !== undefined ? { body: meta.body } : {}),
    enqueuedAt: Date.now(),
  };
  return startMerge(ctx, p, entry, null, { entry: current, ref });
}

/** The merged-tree check's holding, carried back out of mergeToMain's merge lock for the task's
 * settle: `withheld` names what held the rebased tree back and `reasons` the check's own reasons.
 * Absent when the check let the tree land or never ran (an unmoved main pays no check). */
interface MergedTreeHeld {
  withheld?: "rejected" | "unverified";
  reasons?: string[];
}

/** The deterministic landing check over the tree the in-lock rebase produced for a reviewer's fix
 * (INV-BT10; BUGS.md 2026-11-23): the fix's gate pre-check judged the fix AS PINNED — based on
 * the reviewed commit and main's history as of the review — but main may have moved since, and
 * mergeToMain's automatic rebase then builds a tree nobody ever checked (git auto-merges a line
 * both sides add, duplicating it with no conflict, so the landing tree can fail the check while
 * the pinned tree was green). mergeToMain calls this under the merge lock, after
 * rebaseOntoMain and before the fast-forward, and only when that rebase rewrote the head — so a
 * fix that lands on an unmoved main pays no extra check. The worktree stands at the merged head
 * here, so the check runs in place over the tree that would land. It is deterministic: no model
 * run, so the runGatePi stub only satisfies the ReviewContext. A `rejected` verdict writes the
 * holding into `held` (the entry's settle is the task's, deferred out of the merge lock, which a
 * drop-limit settle would re-enter) and records the author's rejection with the finding; a
 * `failed` verdict (a sleep- or signal-killed check) makes no verdict about the tree and holds it
 * back the same way, unverified, so the entry stays for the next poll. Returns true only when the
 * rebased tree may land. */
async function checkReviewFixMergedTree(
  ctx: MergePipelineContext,
  reviewFix: ReviewFixMerge,
  author: RoleRunner,
  held: MergedTreeHeld,
  mergeWt: string,
  mergedHead: string,
): Promise<boolean> {
  const { root } = ctx;
  const { entry } = reviewFix;
  const pre = await gateBuildPrecheck(
    {
      root,
      role: entry.role,
      wt: mergeWt,
      mainBranch: ctx.mainBranch,
      config: ctx.liveConfig,
      runNumber: author.state.runs,
      sessionDir: reviewRunSessionDir(root, entry.role, `post-${shortSha(entry.commit)}-merged`),
      signal: ctx.signal,
      runGatePi: async () => setupFailureResult("precheck", "the merged-tree check is deterministic; no reviewer run"),
    },
    author.state,
    mergedHead,
    async (reasons) => {
      // The withheld-rejection record the retired landing kept (INV-BT8): the author's rejection
      // record carries the reviewer's finding alongside the check's reason, so a role is never
      // handed a rejection naming only a lint line on a commit it can no longer revise, and the
      // `review_rejected` event's head stays the REVIEWED commit — the one on main a reader can
      // act on — while `withheldFix` names the MERGED head, the bytes that actually failed. The
      // entry's settle is the task's, deferred out of the merge lock.
      held.withheld = "rejected";
      held.reasons = reasons;
      recordReview(author.state, "reject", [...(entry.finding ?? []), ...reasons], mergedHead);
      saveRunnerStateBestEffort(root, author.state);
      logEventBestEffort(root, {
        source: entry.role,
        type: "review_rejected",
        head: entry.commit,
        reasons,
        ...(entry.finding !== undefined && entry.finding.length > 0 ? { finding: entry.finding } : {}),
        withheldFix: mergedHead,
        afterMerge: true,
      });
      warnEventBestEffort(root, entry.role, `the post-merge fix of ${shortSha(entry.commit)} failed its merged-tree check on the rebased tree and was withheld: ${firstReason(reasons)}`);
      return { decision: "rejected" as const, detail: firstReason(reasons) };
    },
  );
  const decision = pre.resolved?.decision;
  if (decision === "rejected") return false;
  if (decision === "failed") {
    held.withheld = "unverified";
    return false;
  }
  return true;
}

/** The claims a landed reviewer fix's re-queued review entry carries: the fix commit's own
 * subject as the summary and the rest of its message (the numbered findings and the `Revision:`
 * trailer) as the body, so the fix's own review reads the findings the repair answers instead of
 * the original change's summary, which describes a larger diff the repair does not contain
 * (BUGS.md 2026-12-15). When the message cannot be read, the summary names the repair. */
async function fixReviewClaims(root: string, merged: string, reviewed: string): Promise<{ summary: string; body?: string }> {
  const message = await gitTryOrEmpty(root, "log", "-1", "--format=%B", merged);
  const lineBreak = message.indexOf("\n");
  const subject = (lineBreak === -1 ? message : message.slice(0, lineBreak)).trim();
  const body = (lineBreak === -1 ? "" : message.slice(lineBreak + 1)).trim();
  return {
    summary: subject !== "" ? subject : `tumwater(reviewer): Fix ${shortSha(reviewed)} — reviewer repair`,
    ...(body !== "" ? { body } : {}),
  };
}

/** Queue a landed fix for its own review: the fix commit's own claims (fixReviewClaims) over a
 * new entry naming the reviewed commit as its `repairs`. */
async function queueFixReview(root: string, mergedCommit: string, entry: PostReview): Promise<void> {
  const claims = await fixReviewClaims(root, mergedCommit, entry.commit);
  addPostReview(root, { commit: mergedCommit, role: entry.role, ...claims, repairs: entry.commit });
}

/** Count one failed or withheld fix run against the entry's failure cap. At
 * POST_REVIEW_FAILURE_LIMIT the review is dropped: warn with `why` naming the count (the shared
 * "dropping the post-merge review of" prefix the doctor's dropped-review row matches), delete the
 * pin ref — it may already be gone, and gone is not an error — file the dropped review under
 * `detail`, and settle the entry null. Returns the counted failures and whether the cap dropped
 * the review, so the caller returns without settling a second time. */
async function countFixFailure(
  root: string,
  entry: PostReview,
  ref: string,
  current: PostReview,
  detail: string,
  why: string,
): Promise<{ failures: number; dropped: boolean }> {
  const failures = (current.failures ?? 0) + 1;
  if (failures < POST_REVIEW_FAILURE_LIMIT) return { failures, dropped: false };
  warnEventBestEffort(
    root,
    entry.role,
    `dropping the post-merge review of ${shortSha(entry.commit)} after ${failures} ${why}`,
  );
  await deleteRef(root, ref);
  await fileDroppedReview(root, current, detail, current.finding);
  settlePostReview(root, entry.commit, null);
  return { failures, dropped: true };
}

/** The reviewer-fix pin's task settle (plans/review-as-run.md part 3), one arm per the merge's
 * reached result — the entry's arms, not the merge queue's:
 * - `changed`: the fix is on main (merge-core deleted the pin ref). Settle the entry `fixed`
 *   naming the sha that actually landed — the rebase may have rewritten the fix — and queue the
 *   fix for its own review, as the retired fix landing's merged settle did.
 * - `changed` with no merged commit: the rebase dropped the fix as already on main, so nothing
 *   landed. Settle the entry `fixed` by main's tip with no failure counted and no review queued.
 * - `rejected`, or `merge_blocked` the merged-tree check withheld as `rejected`: the fix may not
 *   land. Keep the entry OPEN and reviewable again with its finding and one counted failure
 *   (`lastFailure` names the gate's reason; `fixed` clears, the ref is gone), filing at
 *   POST_REVIEW_FAILURE_LIMIT — INV-BT8's guarantee on the ordinary path.
 * - `aborted`: the same open settle with `fixed` cleared, so a fresh review run retries — a user
 *   stop's ref discard leaves the entry reviewable rather than stranded on a pin that is gone.
 * - A plain failed merge (a conflict, a refused fast-forward, a dead check): one counted failure
 *   with `fix did not merge: <result>`, the entry and the ref kept — the pin is the waiting state
 *   and the next poll re-merges it, the count the brake that drops the review at the limit, as
 *   the retired fix landing's failed-merge settle counted. An UNVERIFIED merged-tree check
 *   (a sleep- or signal-killed check) makes no verdict about the tree: it counts nothing and
 *   leaves the entry and the ref untouched (INV-BT10).
 * An entry settled meanwhile (`tumwater review --accept`, a drop at the limit) is gone: a landed
 * fix still queues its own review — it is a commit on main like any other — and an unlanded pin
 * is dropped unmerged. */
async function settleReviewFixOutcome(
  ctx: MergePipelineContext,
  reviewFix: ReviewFixMerge,
  result: RunResult,
  mergedCommit: string | undefined,
  treeHeld: MergedTreeHeld,
  state: RunnerState,
): Promise<void> {
  const { root } = ctx;
  const { entry, ref } = reviewFix;
  const current = readPostReviews(root).find((e) => e.commit === entry.commit);
  if (current === undefined || current.rejected !== undefined) {
    // Settled meanwhile (accepted, dropped, or terminally rejected): a landed fix still queues
    // its own review — it is a commit on main like any other — and an unlanded pin is dropped
    // unmerged.
    if (result === "changed" && mergedCommit !== undefined) {
      await queueFixReview(root, mergedCommit, entry);
    } else {
      await deleteRef(root, ref);
    }
    return;
  }
  if (result === "changed" && mergedCommit !== undefined) {
    settlePostReview(root, entry.commit, { ...current, fixed: mergedCommit });
    await queueFixReview(root, mergedCommit, entry);
    return;
  }
  // "changed" with no merged commit: the rebase dropped the repair as already on main, so the
  // fast-forward moved nothing and merge-core already deleted the pin's ref (BUGS.md 2026-12-26).
  // Main holds the repair, so the entry settles repaired by main's tip — no failure counted, no
  // warning, no review of a commit that never landed, and the unmerged pin's sha is not recorded.
  if (result === "changed") {
    settlePostReview(root, entry.commit, {
      ...current,
      fixed: await headOf(root, ctx.mainBranch),
      failures: undefined,
      lastFailure: undefined,
      resume: undefined,
    });
    return;
  }
  // An unverified merged-tree check made no verdict about the tree: keep everything, uncounted.
  if (result === "merge_blocked" && treeHeld.withheld === "unverified") return;
  const gateRejected = result === "rejected";
  const treeRejected = result === "merge_blocked" && treeHeld.withheld === "rejected";
  if (!gateRejected && !treeRejected && result !== "aborted") {
    // A plain failed merge: the entry keeps its recorded fix and the ref keeps the commit — the
    // next poll re-merges it — with one counted failure as the brake (the retired fix
    // landing's failed-merge settle's).
    const { failures, dropped } = await countFixFailure(
      root,
      entry,
      ref,
      current,
      `fix did not merge: ${result}`,
      "failed fix merges; the fix stays unreviewed",
    );
    if (dropped) return;
    warnEventBestEffort(root, entry.role, `the post-merge fix of ${shortSha(entry.commit)} could not merge (${result}); the pin stays for the next poll`);
    settlePostReview(root, entry.commit, { ...current, failures, lastFailure: `fix did not merge: ${result}`, resume: undefined });
    return;
  }
  // A withheld fix (the gate's rejection, or the merged-tree check's) or an aborted landing: the
  // entry stays open and reviewable again — `fixed` clears, the finding stays — with the failure
  // counted, as the retired fix landing's withheld settle kept it (BUGS.md 2026-11-21).
  const reasons = gateRejected ? (state.lastReview?.reasons ?? []) : (treeHeld.reasons ?? []);
  const detail =
    result === "aborted"
      ? "fix merge aborted"
      : gateRejected
        ? `fix withheld by the gate: ${firstReason(reasons)}`
        : `fix pre-check withheld the repair on the merged tree: ${firstReason(reasons)}`;
  const { failures, dropped } = await countFixFailure(
    root,
    entry,
    ref,
    current,
    detail,
    "withheld fix runs; it stays on main unreviewed",
  );
  if (dropped) return;
  warnEventBestEffort(root, entry.role, `the post-merge review of ${shortSha(entry.commit)} keeps its finding after a withheld fix; the next poll reviews it again`);
  // The pin goes with the withholding: a withheld or aborted fix is final for the ref (the gate's
  // rejection already deleted it through merge-core's discard; the merged-tree check holds the
  // landing WITHOUT a terminal result, so the delete is this settle's) — a fresh review run tries
  // again, and the ref must not pin the repair forever.
  await deleteRef(root, ref);
  settlePostReview(root, entry.commit, { ...current, fixed: undefined, failures, lastFailure: detail, resume: undefined });
}
