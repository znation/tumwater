import { changeBaseRev, deleteRef, headOf, setRef } from "../git/git.js";
import { mergeRefName, mergeWorktreePath, rejectedRefName, reviewRunSessionDir } from "../paths.js";
import { tryLeaseSlot } from "../git/worktree-pool.js";
import { slotCount } from "../config/config.js";
import { ensureDetachedWorktree } from "../git/worktree.js";
import { useWorktree } from "../git/worktree-use.js";
import { mergeToMain } from "./merge-to-main.js";
import { rebaseOntoMain } from "./merge-git.js";
import { runBacklogRepairs } from "./merge-backlog-repairs.js";
import { reviewAheadOfMain, type GateResult, type ReviewContext } from "../review/review.js";
import { logEventBestEffort } from "../events/events.js";
import type { GateRunsPi, PiRunWiring } from "../runner/runner-pi.js";
import { saveRunnerStateBestEffort } from "../runner/runner-state.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import { REVISION_FINAL_ON_REPEAT, REVISION_BACKSTOP, holdEntryAfterExhaustion } from "../runner/runner-revision.js";
import { priorObjectionNumber } from "../review/review-verdict.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { shortSha } from "../text/format.js";
import { setMergeStage } from "./merge-slot.js";
import type { TumwaterConfig } from "../config/config-schema.js";
import type { RunResult } from "../run/run-outcome.js";
import type { PiRunResult } from "../pi/pi-run-result.js";
import type { PriorReview } from "./merge-queue.js";

import { dropWithdrawnPin, withdrawnPinReason, type MergeClaim } from "./merge-withdrawn.js";

/** Reviewing and merging a pinned commit outside the author's worktree (plans/merge-queue.md,
 * entry 2/5). A run commits in its role worktree, pins the sha by `refs/tumwater/merge/<role>`,
 * resets that worktree to main, and queues the sha for the ORCHESTRATOR's merge pipeline
 * (merge-drain.ts, merge queue 3/5 and land-queue speed 2c), which checks it out detached in the
 * shared `_merge` checkout (plans/worktree-pool.md) and runs it through the review gate here
 * (reviewPinnedChange) and the merge (mergeApprovedChange) — so no diff reaches main unreviewed
 * (invariant 1) and nothing is rebased inside a role worktree any more. Leftover recovery
 * re-pins its pin, which the drain's kept-pin scan merges onto that same pipeline. This is
 * harness code, never a role: the only model runs it starts are the reviewer and
 * merge-to-main.ts's conflict resolver. */

/** One merge request: a pinned commit plus everything its gate and events need. `role` names
 * the owning runner (events, session naming, the merge worktree) — the merger itself is not a
 * role. */
export interface MergeRequest {
  role: string;
  /** The pinned commit to merge — checked out detached in the shared `_merge` checkout. */
  sha: string;
  /** Current run number, for the unique per-run session names (review + conflict resolution). */
  runNumber: number;
  summary: string;
  /** The author's claimed WHY/RISK/VERIFIED — the reviewer checks it against the diff. On a
   * recovery merge these are read back from the pinned commit's message (the authoring run
   * is gone); a hand-made or pre-contract commit has none. */
  body?: string;
  highFriction?: boolean;
  /** The revision round this change is, absent for a fresh change (plans/revise-rejected.md):
   * carried from the MergeEntry so a rejection at round N records round N+1, and a rejection
   * that is final stops the revision there instead of continuing (BUGS.md 2026-10-14). */
  revisionRound?: number;
  /** The prior rejection this merge is revising, absent for a fresh change
   * (plans/revise-rejected.md part 2/2): carried from the MergeEntry so the re-review sees the
   * prior objections and the interdiff. A recovery carries it only when the pinned commit's
   * Prior-review trailer stamps it. */
  priorReview?: PriorReview;
  /** The head the one-step merge's gate pre-check ran green on, when it ran one on exactly
   * `sha` (GateResult.verifiedHead) — historically the SHA that seeded the red-main baseline
   * when the in-lock rebase was a no-op; parts 4l/3 and 4m/3 removed that seeding. */
  verifiedHead?: string;
  /** The backlog entry the authoring run was assigned (MergeEntry.claim): the one-step merge's
   * pre-gate check and its in-lock check drop the change as `withdrawn` once main no longer
   * lists it. */
  claim?: MergeClaim;
  /** The ref the gate and the merge discard when the change reaches a terminal verdict, when it
   * is not the role's own merge ref: a reviewer-fix pin (plans/review-as-run.md part 3) lives at
   * its `reviewFixRef` beside the author's merge ref, and the sync, the gate's approved-head
   * tracking and the terminal discards all move THAT ref. Absent for an authored change, whose
   * pin is `mergeRefName(role)`. Its presence also marks the request as a reviewer's fix, whose
   * gate rejection is not the author's change to revise (the revision bookkeeping is skipped). */
  pinRef?: string;
}

/** The repo scope every merge step reads from its caller: the worktree root, the branch
 * merges fast-forward, the live config, and the task's abort signal (harness shutdown or a
 * deliberate `abort --role` for any of the task's roles), fresh per call. MergerContext and
 * ReviewGateContext extend it, so the scope's shape has one home. */
interface MergeScopeContext {
  root: string;
  mainBranch: string;
  config: TumwaterConfig;
  /** The task's abort signal, fresh per call. */
  signal(): AbortSignal;
  /** Whether the reviewer's provider is held: a failed reviewer run's in-place retry waits for
   * the hold to lift (ReviewContext.reviewHeld). */
  reviewHeld?(): boolean;
  /** Test seams for the reviewer's in-place retries (ReviewContext.retries / retryDelayMs);
   * production callers leave them unset. */
  reviewRetries?: number;
  reviewRetryDelayMs?: number;
}

/** MergerContext: what the merger (merge-core.ts) needs from its owning
 * runner — not merge-to-main.ts's MergeContext, which is the conflict-resolving merge's own. It
 * carries the repo scope (MergeScopeContext), the live
 * state object (the gate updates it in place exactly as when it ran inside runOnce), the runner's
 * shared pi wiring for merge-to-main.ts's conflict resolver — which folds usage internally —
 * and an explicit foldUsage for the reviewer run's FINAL result (runGatePi folds a retried
 * first attempt at retry time and leaves the final run to this fold — folding it in both
 * places would count the reviewer twice). */
export interface MergerContext extends PiRunWiring, MergeScopeContext {
  state: RunnerState;
  /** Forwarded to mergeToMain's MergeContext: a token stamped on this merge's `merged` event so
   * the task that started it can tell its own landing from another merge for the same role. */
  mergedTag?: string;
  /** Acquire the team lease a gating call holds while it runs reviewQueuedChange (part 3b/6):
   * takes a VERIFY_TIER lease for the gate's length and returns the release. The merge drain
   * supplies it for every task; the fixtures leave it unset, so a fixture merge never contends
   * for a team permit. */
  gatePermit?: () => Promise<() => void>;
  /** Forwarded to mergeToMain's MergeContext: the caller's landing check over a tree the in-lock
   * rebase rewrote (INV-BT10). The merge drain supplies it for a reviewer-fix pin's task — the
   * fix's gate pre-check ran on the synced pin, outside the merge lock, and main can still move
   * before the fast-forward; an authored change leaves it unset (the drain's own sync-then-gate
   * covers the same window for the tree the gate judged). */
  verifyMergedTree?: (wt: string, mergedHead: string) => boolean | Promise<boolean>;
}

/** A gate invocation's outcome: `gate` when the change is approved/exempt and may be merged
 * (`sha` is the head to merge — the pin as the gate judged it), `result` when it is already
 * terminal (aborted, rejected, or review_error). */
export type GateOutcome =
  | { kind: "gate"; gate: GateResult; sha: string }
  | { kind: "result"; result: RunResult };

/** The identity every gate invocation needs from its caller — MergerContext satisfies it, so
 * the gate never hand-assembles its ReviewContext argument object. */
interface ReviewGateContext extends GateRunsPi, MergeScopeContext {}

/** Rebase a pinned change in its leased pool slot `wt` (checked out detached at `req.sha`) onto
 * main's CURRENT head before its review gate, and return the request that gate must judge.
 * The gate must review main's current tree, not the main the author started from: when main
 * moved after the pin (the common queued-merge case), a pre-check against the stale tree
 * fails on a failure main already fixed and every queued merge rejects in a cascade — and a
 * reviewer whose checkout is behind main reads main's newer commits as the change deleting
 * them (BUGS.md 2026-09-23: d13cf2e, a sound feature, rejected for "reverting" five commits
 * that merged after its pin). A no-op when main has not moved; on a clean rebase the ref and
 * the request track the synced head so the merge ref names the tree that can actually merge. On
 * a conflict rebaseOntoMain has already aborted and restored the
 * detached pin — the gate reviews the pinned tree and mergeToMain's resolver merges it. Every
 * gate runs it before the review (reviewQueuedChange, below), so a gate never judges a stale
 * pin; each call rebases only its own worktree, onto main itself — never onto another queued
 * change — so concurrent gates in distinct checkouts cannot interfere. */
export async function syncPinToMain(
  ctx: Pick<ReviewGateContext, "root" | "mainBranch">,
  wt: string,
  req: MergeRequest,
): Promise<MergeRequest> {
  if (!(await rebaseOntoMain(wt, ctx.mainBranch))) return req;
  // The clean rebase can stack a change's backlog lines beside main's new content (BUGS.md,
  // 2026-12-26): run the in-lock repairs here so the gate judges the tree that would merge. The
  // merge lock runs them again, since main can move after this point. Outside the lock main may
  // already have moved past the rebase, so the passes diff against the commit the rebase landed
  // on (the merge-base), never a newer tip whose commits would read as the change removing them.
  await runBacklogRepairs(wt, await changeBaseRev(wt, ctx.mainBranch));
  const syncedHead = await headOf(wt, "HEAD");
  if (syncedHead === req.sha) return req;
  await setRef(ctx.root, req.pinRef ?? mergeRefName(req.role), syncedHead);
  return { ...req, sha: syncedHead };
}

/** Set to "0" to run every gate check before its review, as before Fast merge part 12 (a test seam
 * for the suites that pin the sequential merge stages). */
const REVIEW_OVERLAP_ENV = "TUMWATER_REVIEW_CHECK_OVERLAP";

/** The ReviewContext for judging merge request `req` in worktree `wt` — the single
 * home of that argument object, shared by reviewPinnedChange's pinned verify and
 * mergeApprovedChange's re-review of a resolved conflict (its recheckResolved callback), so the
 * two gate invocations cannot drift on which fields the reviewer sees. Both callers' contexts
 * (ReviewGateContext and MergerContext) carry the root/mainBranch/config/signal/runGatePi fields
 * this reads. */
function reviewContextFor(
  ctx: Pick<ReviewGateContext, "root" | "mainBranch" | "config" | "signal" | "runGatePi" | "reviewHeld" | "reviewRetries" | "reviewRetryDelayMs">,
  req: MergeRequest,
  wt: string,
  foldUsage: (run: PiRunResult) => void,
): ReviewContext {
  return {
    root: ctx.root,
    role: req.role,
    wt,
    mainBranch: ctx.mainBranch,
    config: ctx.config,
    runNumber: req.runNumber,
    // One directory per review of one change: run plus the pinned sha, so a re-gate of the
    // same sha reuses it and the gate and the conflict-resolved re-review agree.
    sessionDir: reviewRunSessionDir(ctx.root, req.role, `${req.runNumber}-${shortSha(req.sha)}`),
    signal: ctx.signal(),
    runGatePi: ctx.runGatePi,
    foldUsage,
    // The check overlaps the review unless a test that pins the sequential stages opts out.
    ...(process.env[REVIEW_OVERLAP_ENV] === "0"
      ? {}
      : {
          leaseCheckSlot: (ref: string) =>
            tryLeaseSlot(ctx.root, { role: req.role, purpose: "verify-check", ref, slotBudget: slotCount(ctx.config) }),
        }),
    ...(ctx.reviewRetries !== undefined ? { retries: ctx.reviewRetries } : {}),
    ...(ctx.reviewRetryDelayMs !== undefined ? { retryDelayMs: ctx.reviewRetryDelayMs } : {}),
    ...(ctx.reviewHeld ? { reviewHeld: () => ctx.reviewHeld!() } : {}),
    revisionRound: req.revisionRound,
    priorReview: req.priorReview,
  };
}

/** Run one pinned change through the review gate in checkout `wt` and handle the
 * immediate bookkeeping — the heart of the one-step merge's gate (reviewQueuedChange). Persists the
 * verdict at once, folds the reviewer's usage, and routes
 * the three terminal outcomes: aborted (ref kept — fail closed, the next run re-merges it),
 * rejected (ref deleted — final for this sha), and failed (ref kept for the next re-merge,
 * a red main's failure included). Returns
 * the gate result only when the change may be merged, alongside the head to merge it at. An
 * abort that has already fired is observed HERE, before the gate starts, not only by the
 * gate's pi runs: a gate that short-circuits on an already-approved head (a re-verified change's)
 * runs no pi at all, and one that does still spends its build pre-check first — so a stopping
 * merge (a restart hand-off past its deadline, BUGS.md 2026-09-23) would otherwise sail
 * through its gate into the check. */
export async function reviewPinnedChange(
  ctx: ReviewGateContext,
  req: MergeRequest,
  wt: string,
  state: RunnerState,
  foldUsage: (run: PiRunResult) => void,
): Promise<GateOutcome> {
  const { root } = ctx;
  const { role } = req;
  // The pin the gate discards on a final verdict: the role's merge ref, or the request's own pin
  // ref (a reviewer-fix pin's review-fix ref — plans/review-as-run.md part 3).
  const ref = req.pinRef ?? mergeRefName(role);
  // The rejection below is the one use that ends a pinned change without keeping it: drop
  // the pin ref. Both callers run the gate in a shared, reused checkout — the
  // pipelined `_merge` worktree or a pooled slot (plans/worktree-pool.md, "Vets and merges") — so
  // this path must not remove the worktree it ran in.
  const discardPin = async () => {
    await deleteRef(root, ref);
  };
  // Already stopping: the gate never starts, so nothing is persisted or folded — the ref stays
  // (fail closed) exactly as for an abort mid-review below.
  if (ctx.signal().aborted) return { kind: "result", result: "aborted" };
  const gate = await reviewAheadOfMain(
    reviewContextFor(ctx, req, wt, foldUsage),
    state,
    req.summary,
    req.body,
    req.highFriction,
  );
  // The gate is over, whatever it decided: move the merge cell off the gate's stages (a no-op
  // outside a queued merge). What follows is the merge lock's rebase and fast-forward — the same
  // task re-stages the change `merging` as it continues — and a finished reviewer's last turns
  // left in the cell would accrue a false `no pi output` flag for the rest of the merge.
  setMergeStage(root, role, "merging");
  await applyGateVerdictBookkeeping(gate, root, role, state, req, foldUsage);
  return settleGateVerdict(gate, root, role, req, state, wt, discardPin);
}

/** The gate verdict's cross-run bookkeeping, in the order the gate must run it: record a
 * rejected round, persist the role state best-effort, then fold the reviewer's up to three
 * runs exactly once each. A state save that fails only warns (INV-CL1) and never throws, so
 * the three folds still run and the merge write-back saves the same state later. */
async function applyGateVerdictBookkeeping(
  gate: GateResult,
  root: string,
  role: string,
  state: RunnerState,
  req: MergeRequest,
  foldUsage: (run: PiRunResult) => void,
): Promise<void> {
  if (gate.decision === "rejected" && req.pinRef === undefined) {
    // A rejection keeps the rejected commit alive while a revision is due (plans/revise-rejected.
    // md): point the rejected ref at the head the gate judged and record the round, so the
    // author's next run re-applies it. A rejection is final — clear the state, delete the ref, and
    // log `exhausted` — when the same objection has survived two revisions or the chain hit the
    // backstop (BUGS.md 2026-10-14). Done before the save below so the round rides the
    // persisted state. A reviewer-fix pin (pinRef set) skips this: the rejected bytes are the
    // reviewer's own repair, not the author's change to revise — the review entry's settle keeps
    // it open for a fresh review run instead (INV-BT8).
    await recordRejectedChange(
      root,
      role,
      state,
      state.lastReview?.head ?? req.sha,
      req.revisionRound,
      req.priorReview?.counts,
      req.claim,
    );
  }
  // Persist the verdict immediately, not at the run's end save: the gate's bookkeeping is
  // cross-run memory (a persisted "reject" injects a "your previous change was rejected"
  // note into the next prompt), and this run's tail — the merge plus the still-to-come
  // authoring run — can outlive a sudden death by hours. A mid-run crash (power loss,
  // kill -9) would otherwise roll the state file back to the last run-boundary snapshot
  // and re-inject a superseded rejection even though its replacement is already on main. The
  // save is best-effort (it warns "could not save the role's state"): a throw here would skip
  // the reviewer's usage fold below, and the merge write-back saves the same state later.
  saveRunnerStateBestEffort(root, state);
  // The reviewer's usage is folded exactly once per attempt: runGatePi folds a RETRIED first
  // attempt at retry time (stamping the team-wide rate-limit hold promptly, BUGS.md
  // 2026-10-01), and the final run is folded HERE — not also inside the wiring, which would
  // count the reviewer twice.
  if (gate.run) foldUsage(gate.run);
  // The verdict-recovery follow-up (review.ts) charges to the same role totals as the run
  // that produced it — one more line here, because a GateResult carries two runs now.
  if (gate.followUpRun) foldUsage(gate.followUpRun);
  // The no-re-run nudge turn (review.ts) charges to the same role totals as the run that
  // produced it — one more line here, because a GateResult carries a third run now.
  if (gate.nudgeRun) foldUsage(gate.nudgeRun);
}

/** How each post-gate decision settles a pinned change: a consumed abort fails closed (the
 * ref stays for the next run), a final rejection discards the pin, a failed verdict keeps it
 * (naming the failure), and an approved or exempt
 * verdict re-tracks the pin to the head the gate judged. The discarded ref is the change's
 * merge ref in the shared checkout — this path never removes the worktree it ran in. */
async function settleGateVerdict(
  gate: GateResult,
  root: string,
  role: string,
  req: MergeRequest,
  state: RunnerState,
  wt: string,
  discardPin: () => Promise<void>,
): Promise<GateOutcome> {
  const ref = req.pinRef ?? mergeRefName(role);
  // Shutdown/user abort mid-review: fail closed — the ref stays and the next run re-merges it.
  // The caller routes "aborted" through its own abort handling (which discards the pin too when
  // the abort was a deliberate user stop).
  if (gate.aborted) return { kind: "result", result: "aborted" };

  if (gate.decision === "rejected") {
    // The gate already reset this worktree to main; the verdict is final for this sha.
    await discardPin();
    return { kind: "result", result: "rejected" };
  }

  if (gate.decision === "failed") {
    state.lastError = `review failed: ${gate.detail}`;
    // A failed review — a dead reviewer, a red pre-check — keeps the pin as it is: the gate
    // never commits, so the pin still names the tree the next re-merge reviews.
    return { kind: "result", result: "review_error" };
  }

  // Approved or exempt: track the pin to the head the verdict judged, so a merge that cannot
  // finish (conflict/blocked) leaves recovery re-merging that tree, not a stale pin.
  // verifiedHead carries it when the pre-check ran green; otherwise the worktree head does. An
  // unreadable head keeps the old pin (fail closed).
  const sha = gate.verifiedHead ?? (await headOf(wt, "HEAD").catch(() => req.sha));
  if (sha !== req.sha) {
    await setRef(root, ref, sha);
    req = { ...req, sha };
  }
  return { kind: "gate", gate, sha };
}

/** The gate a queued change runs before it may merge: rebase its pinned tree onto main's
 * current head (syncPinToMain) and run the review gate (reviewPinnedChange) in the caller's
 * checkout, returning the gate's outcome. One named home for the sync-then-review sequence,
 * so the one-step merge (mergeApprovedChange) and its in-lock conflict re-review run the same
 * gate code. */
export async function reviewQueuedChange(
  ctx: ReviewGateContext,
  req: MergeRequest,
  wt: string,
  state: RunnerState,
  foldUsage: (run: PiRunResult) => void,
): Promise<GateOutcome> {
  const synced = await syncPinToMain(ctx, wt, req);
  return reviewPinnedChange(ctx, synced, wt, state, foldUsage);
}

/** The failed merge outcomes that KEEP the pin for another attempt: a review failure, or a
 * merge that could not be rebased/merged. They are exactly a merge's
 * non-terminal failures (`rejected` is final and deletes the pin; `aborted` is a shutdown;
 * `changed` merged), so a run of them on the leftover-recovery path is what feeds the error
 * streak — a dead reviewer backend raises the alarm instead of resetting it every run
 * (BUGS.md 2026-09-21). */
export const RETRIABLE_MERGE_RESULTS: ReadonlySet<RunResult> = new Set([
  "review_error",
  "merge_conflict",
  "merge_blocked",
]);

/** Record a gate rejection for the revise-rejected feature (plans/revise-rejected.md; the
 * repeat-finality policy in BUGS.md 2026-10-14): a rejection sends the change back for another
 * round UNLESS the same objection has survived two revisions — a `(prior N)` restatement whose
 * count reaches REVISION_FINAL_ON_REPEAT, counted from `priorCounts` — or the chain has reached
 * the REVISION_BACKSTOP cap, when it ends even if the objections never repeat. While it keeps
 * revising, point `refs/tumwater/rejected/<role>` at the head the gate judged and set
 * RunnerState.revision (with each reason's persistence count) so the author's next run re-applies
 * it; when final, clear the revision, delete the ref and log `exhausted`. `priorCounts` is the
 * previous round's per-reason persistence counts, carried from the queued merge's PriorReview;
 * absent for a fresh change's first rejection and for a recovery whose commit carries no
 * Prior-review trailer, a `(prior N)` tag then counts as having survived one revision (count 1):
 * not final that round. Shared by a pinned
 * change's rejection (reviewPinnedChange) and the in-lock re-review rejection of a resolved
 * conflict (mergeApprovedChange), so both send the change back for revision the same way. A
 * rejection with no `revisionRound` is a fresh change's first round (1). The director never
 * revises. */
export async function recordRejectedChange(
  root: string,
  role: string,
  state: RunnerState,
  rejectedHead: string,
  revisionRound?: number,
  priorCounts?: number[],
  rejectedClaim?: MergeClaim,
): Promise<void> {
  if (role === DIRECTOR_ROLE) return;
  const nextRound = (revisionRound ?? 0) + 1;
  const reasons = state.lastReview?.reasons ?? [];
  // Each reason's persistence count: a new (untagged) objection starts at 0; a `(prior N)`
  // restatement has survived one more revision than that objection's own count from the prior
  // round, so an objection standing across two revisions reaches REVISION_FINAL_ON_REPEAT. An
  // out-of-range or missing tag (a stale prior list, no prior round) counts 1: not final yet.
  const prior = priorCounts ?? [];
  const counts = reasons.map((r) => {
    const n = priorObjectionNumber(r);
    return n === null ? 0 : 1 + (prior[n - 1] ?? 0);
  });
  const repeatedFinal = counts.some((c) => c >= REVISION_FINAL_ON_REPEAT);
  if (nextRound >= REVISION_BACKSTOP || repeatedFinal) {
    state.revision = undefined;
    await deleteRef(root, rejectedRefName(role));
    // The next run gets the plain rejected note, not a revision note; mark it final so that
    // note says the rejected diff is gone rather than inviting another revision.
    if (state.lastReview) state.lastReview.exhausted = true;
    // The convergence rule (PLANS.md "Reviewer as a regular role, part 3/4"): the reject→revise
    // loop has stopped converging, so hold the PLANS.md plan for the plan role instead of
    // leaving it for a fresh author pick that would restart the cycle. The surviving
    // objections go verbatim into the hold text, which is then committed on main. Best-effort:
    // it must never make the already-terminal exhaustion throw (a BUGS.md claim is never held
    // — the convergence hold is PLANS.md-only by design: it parks the revised plan for the plan
    // role to clear, which resolves a bug's hold by splitting it rather than parking it).
    await holdEntryAfterExhaustion(root, role, rejectedClaim ?? state.claim, reasons);
    logEventBestEffort(root, { source: role, type: "revision", action: "exhausted", round: nextRound, sha: rejectedHead });
    return;
  }
  await setRef(root, rejectedRefName(role), rejectedHead);
  if (rejectedClaim !== undefined) restoreRejectedClaim(state, rejectedClaim);
  state.revision = { sha: rejectedHead, round: nextRound, at: Date.now(), reasonCounts: counts };
}

/** Point the runner's claim at the entry its rejected change moved, so the revision works that
 * entry (BUGS.md 2026-12-26). The runner's current claim may be a newer entry it took after the
 * change was queued. An idle runner has no work behind that newer claim, so the rejected entry
 * replaces it and a sibling may take the newer entry. A runner with a run or a resume in flight
 * keeps its claim: the pending revision holds the rejected entry instead (queuedMergeClaimKeys
 * reads it from the rejected ref). */
function restoreRejectedClaim(state: RunnerState, rejected: MergeClaim): void {
  if (state.running || state.resumePending === true) return;
  if (state.claim?.key === rejected.key) return;
  state.claim = { file: rejected.file, key: rejected.key, title: rejected.title, at: Date.now(), source: "assigned" };
}

/** Merge a head through the merge slot — the one way a change merges now (the batch/stack path
 * is gone, part 4m/3; the verify stage's marked fast-forward is gone, part 4/4). This call owns
 * the queued change's one gate: it checks for withdrawal (and drops the pin), then runs
 * reviewQueuedChange under the caller's `gatePermit` before anything touches main, so every diff
 * is reviewed exactly once before it merges. The gate's own rebase rewrites a pin that fell
 * behind main; a clean rebase is accepted as-is: mergeToMain's in-lock rebase moves it onto
 * main's tip and fast-forwards. A conflicting rebase gets mergeToMain's resolver — the rule for
 * a pin whose pre-gate rebase conflicted. `lastApprovedHead` is neither read nor widened: the
 * gate vouched for the head it judged. Owns
 * the merge ref's lifecycle from here: deleted on merge, KEPT on every non-terminal outcome
 * (aborted, merge_conflict, merge_blocked) for the next run's leftover recovery. An abort that has
 * already fired returns "aborted" before anything starts, ref kept — the merge's step-boundary
 * stop (BUGS.md 2026-09-23): this call observes it before the gate starts, so a stopping merge
 * cannot sail through its gate into the check. Never throws for a failed merge: git-level failures
 * propagate like any other failure. */
export async function mergeApprovedChange(ctx: MergerContext, req: MergeRequest): Promise<RunResult> {
  if (ctx.signal().aborted) return "aborted";
  // Hold the merge worktree from before ensureDetachedWorktree (its reset is part of the
  // use) through the merge (plans/disk-floor.md, part 2/4).
  return useWorktree(ctx.root, mergeWorktreePath(ctx.root), () => mergeApprovedChangeIn(ctx, req));
}

async function mergeApprovedChangeIn(ctx: MergerContext, req: MergeRequest): Promise<RunResult> {
  const wt = await ensureDetachedWorktree(ctx.root, mergeWorktreePath(ctx.root), req.sha);
  // This call owns the queued change's one gate: run it in the merge worktree before anything
  // touches main. Every merge goes through here, so a queued diff never merges unreviewed and
  // never pays a second gate.
  // A change main no longer lists is dropped before its rebase moves the change's base past the
  // removal (merge-withdrawn.ts), before the gate's own rebase moves the change's base.
  const withdrawn = await withdrawnPinReason(wt, ctx.mainBranch, req, "HEAD");
  if (withdrawn !== null) {
    await dropWithdrawnPin(ctx.root, req.role, ctx.state, withdrawn);
    return "withdrawn";
  }
  // A gating call holds a VERIFY_TIER team lease for the gate's length, so a concurrent gate or
  // pre-merge check waits while this change is judged, and holds none while the merge runs below
  // (the merge's conflict resolver takes MERGE_TIER itself).
  const release = ctx.gatePermit ? await ctx.gatePermit() : undefined;
  try {
    const outcome = await reviewQueuedChange(ctx, req, wt, ctx.state, ctx.foldUsage);
    if (outcome.kind === "result") return outcome.result;
    // Merge the gate-cleared head (the synced pin the gate judged), carrying verifiedHead only
    // when the pre-check ran green on exactly that head — the same rule the verify verdict used.
    req =
      outcome.gate.verifiedHead === outcome.sha
        ? { ...req, sha: outcome.sha, verifiedHead: outcome.gate.verifiedHead }
        : { ...req, sha: outcome.sha };
  } finally {
    release?.();
  }
  const result = await mergeToMain(
    {
      root: ctx.root,
      role: req.role,
      mainBranch: ctx.mainBranch,
      config: ctx.config,
      runNumber: req.runNumber,
      ...(ctx.mergedTag !== undefined ? { mergedTag: ctx.mergedTag } : {}),
      // The caller's landing check over a rewritten tree (INV-BT10): the merge drain supplies it
      // for a reviewer-fix pin's task, whose gate pre-check ran on the synced pin outside the
      // merge lock; an authored change leaves it unset.
      ...(ctx.verifyMergedTree !== undefined ? { verifyMergedTree: ctx.verifyMergedTree } : {}),
      // Main may have dropped the change's backlog entry since its verify: checked again in the
      // lock, where a withdrawn change deletes its pin and the merge settles `withdrawn`.
      withdrawn: async (mergeWt) => {
        const reason = await withdrawnPinReason(mergeWt, ctx.mainBranch, req, "HEAD");
        if (reason === null) return false;
        await dropWithdrawnPin(ctx.root, req.role, ctx.state, reason);
        return true;
      },
      runPi: ctx.runPi,
      recheckResolved: async (resolvedWt) => {
        if (ctx.signal().aborted) return { verdict: "retry" };
        // A resolved diff that left the reviewed change's lines goes back through the same gate
        // the pin went through (BUGS.md 2026-10-01: a resolution that restored code main had
        // deliberately reverted merged on the build check alone). Same gate, same worktree
        // convention as reviewPinnedChange: the reject path records the verdict, resets the
        // worktree to main and logs review_rejected itself; the ref and the lastError are ours.
        const gate = await reviewAheadOfMain(
          reviewContextFor(ctx, req, resolvedWt, ctx.foldUsage),
          ctx.state,
          req.summary,
          req.body,
          req.highFriction,
        );
        if (gate.run) ctx.foldUsage(gate.run);
        if (gate.followUpRun) ctx.foldUsage(gate.followUpRun);
        if (gate.nudgeRun) ctx.foldUsage(gate.nudgeRun);
        setMergeStage(ctx.root, req.role, "merging");
        saveRunnerStateBestEffort(ctx.root, ctx.state);
        if (gate.aborted) return { verdict: "retry" };
        if (gate.decision === "approved" || gate.decision === "exempt") {
          return { verdict: "approved" };
        }
        if (gate.decision === "rejected") {
          // A rejection here is a gate rejection too: send the resolved change back to its
          // author for revision (plans/revise-rejected.md), exactly as a pinned change's
          // rejection does, then drop this pin. Persist before returning — the state save above
          // predates this bookkeeping. A reviewer-fix pin (pinRef set) skips the revision
          // bookkeeping: the rejected bytes are the reviewer's repair, not the author's change
          // to revise (INV-BT8).
          if (req.pinRef === undefined) {
            await recordRejectedChange(
              ctx.root,
              req.role,
              ctx.state,
              ctx.state.lastReview?.head ?? req.sha,
              req.revisionRound,
              req.priorReview?.counts,
              req.claim,
            );
          }
          saveRunnerStateBestEffort(ctx.root, ctx.state);
          await deleteRef(ctx.root, req.pinRef ?? mergeRefName(req.role)); // the verdict is final for this pin
          ctx.state.lastError = "merge failed: conflict resolution rejected on re-review";
          return { verdict: "rejected" };
        }
        // A failed gate (dead reviewer, aborted run) is no verdict about the tree: the pin
        // stays for recovery's re-merge.
        ctx.state.lastError = `merge failed: re-review failed: ${gate.detail}`;
        return { verdict: "retry" };
      },
    },
    wt,
    req.summary,
  );
  if (result === "changed") {
    await deleteRef(ctx.root, req.pinRef ?? mergeRefName(req.role)); // merged: the pin has done its job
    return result;
  }
  // Withdrawn in the lock: the closure above already deleted the pin and wrote the lastError.
  if (result === "withdrawn") return result;
  // merge_conflict / merge_blocked: keep the ref — the next run's recovery re-merges it.
  // (The deterministic cross-check blocks — fix-claim and backlog structure — no longer come
  // through here: since part 3m/3 they are repairable and land for the main watch.)
  // A rejected recheck already wrote its own lastError and deleted its ref — leave it.
  if (result !== "rejected") ctx.state.lastError = `merge failed: ${result}`;
  return result;
}
