/** Landing a post-merge reviewer's fix on main. The settle module
 * (src/review/post-merge-review-settle.ts) settles each review's verdict and calls in here to
 * land a fix the reviewer committed (mergeReviewerFix); a review it drops at
 * POST_REVIEW_FAILURE_LIMIT is filed by fileDroppedReview, which lives in that settle module. */
import { withRunPermit } from "../concurrency/run-permit.js";
import { subscribeEvents, warnEventBestEffort, logEventBestEffort } from "../events/events.js";
import { deleteRef, headOf, setRef, subjectOfCommit } from "../git/git.js";
import { gitTryOrEmpty } from "../git/git-run.js";
import { ensureDetachedWorktree } from "../git/worktree.js";
import { useWorktree } from "../git/worktree-use.js";
import { postReviewWorktreePath, reviewFixRef, reviewRunSessionDir } from "../paths.js";
import { POST_REVIEW_FAILURE_LIMIT, addPostReview, settlePostReview, type PostReview } from "../review/post-merge-review.js";
import { fileDroppedReview } from "../review/post-merge-review-settle.js";
import { shortSha } from "../text/format.js";
import type { MergePipelineContext } from "./merge-pipeline.js";
import { resolveWaitStage } from "./merge-slot.js";
import { mergeToMain } from "./merge-to-main.js";
import { rebaseOntoMain } from "./merge-git.js";
import { MERGE_TIER, resolveAuthor } from "./merge-author.js";
import { gateBuildPrecheck } from "../review/review-precheck.js";
import { reviewAheadOfMain, type ReviewContext } from "../review/review.js";
import { setupFailureResult } from "../agent/agent-settle.js";
import { recordReview } from "../run/run-apply.js";
import { firstReason } from "../text/phrases.js";
import { saveRunnerStateBestEffort } from "../runner/runner-state.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import type { RoleRunner } from "../runner/runner.js";
import type { RunResult } from "../run/run-outcome.js";

/** Distinguishes this task's `merged` event from another merge for the same role: a role's queued
 * change (or another fix) logs `merged` under the same `source` while this fix's merge finishes. */
let postReviewMergeSeq = 0;

/** Land a reviewer's fix commit on main, in five named phases: the pin synced onto main's current
 * tip, the deterministic pre-check that may withhold the fix, the guarded merge onto main that
 * names the sha that actually landed, the landed-fix settle and requeue, and the failed-merge
 * settle with its drop-at-the-limit path. Each phase reads from one helper below; this body only
 * orders them. Throws when git could not start; a failed merge itself returns a non-terminal
 * RunResult and is never a throw. */
export async function mergeReviewerFix(ctx: MergePipelineContext, entry: PostReview, fix: string, finding: string[], state: RunnerState): Promise<void> {
  const author = resolveAuthor(ctx, entry.role);
  // The tree the pre-check judges must be the tree that lands (BUGS.md 2026-11-23: main sat red 82
  // minutes on a duplicate import NO parent commit carried). mergeToMain rebases onto main's tip
  // inside its lock and fast-forwards with no check of the rebase's output, so a fix pinned against
  // the reviewed base was checked on bytes main had never held: git auto-merged two independently
  // added identical lines into one tree that failed the check while both inputs passed it. Syncing
  // the pin first makes the pre-check, the ref, and the `withheldFix` event name the post-rebase
  // commit. Syncing is not enough on its own: the pre-check runs OUTSIDE the merge lock, so main
  // can still move between it and `mergeToMain`'s own in-lock rebase — the fix merge passes
  // `verifyMergedTree` (merge-to-main.ts, INV-BT10) to catch a tree rewritten in that window.
  const synced = await syncReviewerFixPin(ctx, entry, fix);
  if (!(await precheckReviewerFix(ctx, entry, synced, finding, state))) return;
  const outcome = await mergeReviewerFixCommit(ctx, entry, synced, finding, author);
  if (outcome.result === "changed") {
    await settleMergedReviewerFix(ctx, entry, outcome.merged);
    return;
  }
  // The merged-tree check over the rebased tree held the merge back (BUGS.md 2026-11-23). The
  // check ran under the merge lock, so its settle was deferred to here: at the drop limit a settle
  // files a BUGS.md entry, and fileBugsOnMain takes the merge lock — settling from inside
  // tryMerge's lock would re-enter it and stall every merge until the lock timeout. A `rejected`
  // verdict settles the entry open with its failure counted now; an unverified check counts
  // nothing and leaves the entry untouched. Neither may reach settleFailedReviewerFix (one attempt
  // spends one failure, not two).
  if (outcome.mergedTreeWithheld) {
    if (outcome.mergedTreeWithheld === "rejected") {
      await settleWithheldReviewerFix(ctx, entry, finding, outcome.mergedTreeWithheldReasons ?? []);
    }
    return;
  }
  await settleFailedReviewerFix(ctx, entry, outcome.result);
}

/** Rebase the reviewer's fix pin onto main's current tip in the post-review worktree and move the
 * ref to the result, so everything downstream — the pre-check, the merge, the `withheldFix` event,
 * and a reader who picks the ref up — names the tree that can actually merge. The same sync the
 * merge slot's gates run before reviewing (merge-core.ts syncPinToMain): a pinned bare sha does not
 * move when git rebase rewrites it, so without this the pre-check judges the pre-rebase tree while
 * mergeToMain lands the post-rebase one (BUGS.md 2026-11-23, INV-DI1).
 * Returns the sha to check and land, which is `fix` unchanged when nothing needed moving: main is
 * already the fix's base, the rebase CONFLICTS (`rebaseOntoMain` aborts and restores the pin, and a
 * conflicting fix keeps today's path — the pre-check on the pinned tree, then mergeToMain's
 * resolver and its `recheckResolved` gate over the resolution), the sync found the same head, or
 * the ref move failed (in which case the worktree is reset back to the pinned fix so the bytes the
 * pre-check reads always match the sha it is told). The worktree is held for the whole sync
 * (plans/disk-floor.md part 2/4) and left AT the synced tree, which is where the pre-check runs.
 * Throws when git could not start, like every other git site here. */
async function syncReviewerFixPin(ctx: MergePipelineContext, entry: PostReview, fix: string): Promise<string> {
  return useWorktree(ctx.root, postReviewWorktreePath(ctx.root), async () => {
    const wt = await ensureDetachedWorktree(ctx.root, postReviewWorktreePath(ctx.root), fix);
    if (!(await rebaseOntoMain(wt, ctx.mainBranch))) return fix;
    const synced = await headOf(wt, "HEAD");
    if (!synced || synced === fix) return fix;
    if (await setRef(ctx.root, reviewFixRef(entry.commit), synced)) return synced;
    // The ref could not move, so the synced commit would be unreachable the moment the worktree is
    // next reset: keep pinning the reviewed-base fix and put its tree back for the pre-check.
    await ensureDetachedWorktree(ctx.root, postReviewWorktreePath(ctx.root), fix);
    return fix;
  });
}

/** The rejection record BOTH deterministic gates that hold a reviewer's fix off main share —
 * `precheckReviewerFix`'s pinned pre-check and `checkMergedTreeAfterRebase`'s merged-tree check:
 * record the rejection for the authoring role (the reviewer's finding rides beside the gate's
 * `reasons`, so a role is never handed a rejection naming only a lint line on a commit it can no
 * longer revise), save the runner state, and log the `review_rejected` event whose `head` stays
 * the reviewed commit — the one on main a reader can act on — while the sha that actually failed
 * rides as `withheldFix`, the discriminator every observer reads (event-read.ts
 * eventWithheldFix). Counted as an ordinary author rejection, the event made the digest print its
 * never-re-reviewed footer over a review that is still open and re-runs (INV-BT8), and spent the
 * doctor's post-merge churn warn on lint in reviewer-authored bytes (BUGS.md 2026-11-22). Returns
 * the gate's `rejected` verdict; each caller's own settle (or deferral of it) is its business. */
function recordWithheldFixRejection(
  ctx: MergePipelineContext,
  state: RunnerState,
  entry: PostReview,
  finding: string[],
  reasons: string[],
  withheldFix: string,
  why: string,
): { decision: "rejected"; detail: string } {
  recordReview(state, "reject", [...finding, ...reasons], withheldFix);
  saveRunnerStateBestEffort(ctx.root, state);
  logEventBestEffort(ctx.root, {
    source: entry.role,
    type: "review_rejected",
    head: entry.commit,
    reasons,
    ...(finding.length > 0 ? { finding } : {}),
    withheldFix,
    afterMerge: true,
  });
  warnEventBestEffort(ctx.root, entry.role, `the post-merge fix of ${shortSha(entry.commit)} ${why} and was withheld: ${firstReason(reasons)}`);
  return { decision: "rejected", detail: firstReason(reasons) };
}

/** The ReviewContext for this file's three deterministic gates (the pinned pre-check, the
 * merged-tree check, the resolution recheck). None runs a model, so runGatePi is a stub that only
 * satisfies the ReviewContext; its reason names which check never spent a reviewer run. The three
 * sites differ only in the worktree, the run number, the session-dir label, and the check name. */
function deterministicGateContext(
  ctx: MergePipelineContext,
  entry: PostReview,
  opts: { wt: string; runNumber: number; sessionLabel: string; check: string },
): ReviewContext {
  return {
    root: ctx.root,
    role: entry.role,
    wt: opts.wt,
    mainBranch: ctx.mainBranch,
    config: ctx.liveConfig,
    runNumber: opts.runNumber,
    sessionDir: reviewRunSessionDir(ctx.root, entry.role, opts.sessionLabel),
    signal: ctx.signal,
    runGatePi: async () =>
      setupFailureResult("precheck", `the ${opts.check} is deterministic; no reviewer run`),
  };
}

/** The deterministic pre-check that withholds a reviewer's fix before main moves. A reviewer's
 * fix is reviewer-authored bytes main has never checked: since part 4l/3 mergeToMain is a bare
 * rebase and fast-forward with no check of its own, the fix tree runs through the same
 * deterministic gate check a queued change gets (review-precheck.ts) BEFORE the write path
 * touches main (BUGS.md 2026-11-04: a broken repair landed unchecked and main sat red ~20 h). It
 * runs OUTSIDE the merge lock, over the fix tree rebased onto main's current tip
 * (`syncReviewerFixPin` above, BUGS.md 2026-11-23): a passing check or a failure main
 * already carries lands as before (a conflict still hands the tree to the resolver path below),
 * while a reproduced failure that is the fix's — or a check that could not be run at all — is
 * withheld without touching main. It is deterministic: no model run, so no reviewer budget is
 * consumed. A withholding never throws.
 * Returns false when the pre-check resolved `rejected` or `failed` — the fix must not land — and
 * true otherwise. */
async function precheckReviewerFix(ctx: MergePipelineContext, entry: PostReview, fix: string, finding: string[], state: RunnerState): Promise<boolean> {
  const wt = postReviewWorktreePath(ctx.root);
  const pre = await gateBuildPrecheck(
    deterministicGateContext(ctx, entry, {
      wt,
      runNumber: state.runs,
      sessionLabel: `post-${shortSha(fix)}`,
      check: "fix pre-check",
    }),
    state,
    fix,
    async (reasons) => {
      // The shared withheld-rejection record (see recordWithheldFixRejection), then the settle
      // that keeps the entry OPEN with the pre-check as the review's failure: settling it
      // `rejected` here was the bug (BUGS.md 2026-11-21) — a settled entry is terminal, so a fix
      // one mechanical rewrap would repair became the review's last word. The broken fix commit
      // stays pinned at the review-fix ref so the withheld commit remains reachable for a reader.
      const outcome = recordWithheldFixRejection(ctx, state, entry, finding, reasons, fix, "failed its pre-check");
      await settleWithheldReviewerFix(ctx, entry, finding, reasons);
      return outcome;
    },
  );
  // `verifiedHead` (a passing check) and `knownMainFailures` (main's own failures, not the
  // fix's) both land: the known-failure excuse is the gate's own and the main watch re-checks
  // the tip after it lands. An unverified (host-sleep) tree is also a `failed` the pre-check
  // attributes to nothing — it stays out of main for the next poll's retry, as the `rejected`
  // withholding below already covers the fix that must not land.
  if (pre.resolved && (pre.resolved.decision === "rejected" || pre.resolved.decision === "failed")) return false;
  return true;
}

/** Land the withheld fix through the merge's own write path while naming the sha that actually
 * merged. The fix merge's conflict resolver rides the same team permit the merge slot's resolver
 * does (merge-drain.ts startMerge): the MERGE_TIER lease is acquired on the one team total and
 * rides in the run-permit store, so a conflict resolution counts against maxConcurrent like any
 * other strong-tier run. mergeToMain fast-forwards main under the shared mergeLockDir mutex, so
 * a fix landing and the ordinary merge slot serialize on main's one writer either way — but from
 * the DEDICATED post-review worktree (which already holds the fix commit), NOT the shared
 * `_merge` checkout that belongs to the merge slot. That removes the race the merge slot's
 * mergeApprovedChangeIn has: each resets and merges its own worktree, so a fix landing can never
 * reset or merge the shared `_merge` worktree concurrently with the merge slot (both could start
 * in one poll), while main's writes stay serialized by the real mergeLockDir mutex. Hold the
 * worktree from before ensureDetachedWorktree through the merge (plans/disk-floor.md part 2/4);
 * this task is the only user of the post-review worktree while p.postReview is held, so the
 * reset-and-merge cannot collide with a fresh review.
 * Resolves `merged` to the commit that actually landed — from our own `merged` event (not the
 * pre-rebase `fix`), falling back to main's head — and unsubscribes in `finally`. A failed merge
 * returns a non-terminal RunResult and names no merged commit, so it never reads main's head.
 * `mergedTreeWithheld` says the merge's own check over the REBASED tree rejected it; the entry's
 * settle is the caller's, deferred out of the merge lock (BUGS.md 2026-11-23). */
async function mergeReviewerFixCommit(
  ctx: MergePipelineContext,
  entry: PostReview,
  fix: string,
  finding: string[],
  author: ReturnType<typeof resolveAuthor>,
): Promise<
  | { result: "changed"; merged: string }
  | {
      result: Exclude<RunResult, "changed">;
      merged: null;
      /** Set when the merged-tree check over the REBASED tree held the merge back: "rejected" means
       * the caller must settle the entry open with its failure counted (deferred out of the merge
       * lock, which a drop-limit settle would re-enter), "unverified" means the check made no
       * verdict about the tree, so the entry stays exactly as it was for the next poll's retry.
       * Either way the caller must not reach settleFailedReviewerFix. */
      mergedTreeWithheld?: "rejected" | "unverified";
      /** The merged-tree check's reasons, for the caller's deferred settle. */
      mergedTreeWithheldReasons?: string[];
    }
> {
  const runPi = runFixMergePi(ctx, entry, author);
  // The commit that actually merges, from our own `merged` event (not the pre-rebase `fix`):
  // mergeToMain rebases `fix` onto main's tip, so when main moved under the review the landed
  // commit is a different sha — and `fixed` must name a commit that is provably on main.
  // Subscribing mirrors the merge slot's startMerge, so a concurrent merge landing after ours
  // cannot overwrite the sha we record. Only this fix merge's own tagged event counts: another
  // merge for the same role logs `merged` under the same source.
  const mergedTag = `post-review-${++postReviewMergeSeq}`;
  const mergedMine = new Map<string, string>();
  const unsubscribe = subscribeEvents((e) => {
    if (e.type === "merged" && e.mergedTag === mergedTag && e.source === entry.role && typeof e.commit === "string") {
      mergedMine.set(e.source, e.commit);
    }
  });
  let result: RunResult;
  // The merged-tree check over the tree the rebase produced (checkMergedTreeAfterRebase below;
  // BUGS.md 2026-11-23) records its holding here, carried back out of the merge lock for the
  // caller's deferred settle.
  const treeHeld: MergedTreeHeld = {};
  const verifyMergedTree = (mergeWt: string, mergedHead: string) =>
    checkMergedTreeAfterRebase(ctx, entry, fix, finding, author, treeHeld, mergeWt, mergedHead);
  try {
    result = await useWorktree(ctx.root, postReviewWorktreePath(ctx.root), async () => {
      const wt = await ensureDetachedWorktree(ctx.root, postReviewWorktreePath(ctx.root), fix);
      return mergeToMain(
        {
          root: ctx.root,
          role: entry.role,
          mainBranch: ctx.mainBranch,
          config: ctx.liveConfig,
          runNumber: author.state.runs,
          mergedTag,
          runPi,
          verifyMergedTree,
          // A conflict resolution of the reviewer's fix is resolver-authored bytes the reviewer
          // never judged, so a resolved tree must not land silently on the fix's pre-check alone
          // (BUGS.md 2026-10-01: a resolver had restored code main deliberately reverted). But a
          // fix that CONFLICTS with main is also routine, and a sound resolution — one that
          // integrates main's concurrent edit and delivers the fix's intent — inherently diverges
          // from the fix-only diff (main's new wording is a line the fix, authored on the older
          // base, never carried). Discarding every such resolution by always retrying never lands
          // a conflicting fix and re-runs the whole review each retry (BUGS.md 2026-11-05). The
          // resolved tree is therefore re-reviewed by the same deterministic gate
          // mergeApprovedChange re-runs (review.ts's reviewAheadOfMain — no model reviewer since
          // part 3h/3): a resolution that passes — a green build with no brief/protected/secret
          // finding — merges as the fix landed against main; one the gate rejects is withheld and
          // the entry stays queued for the next poll's retry, the fix ref kept.
          recheckResolved: (resolvedWt) => recheckFixResolution(ctx, entry, author, fix, resolvedWt),
        },
        wt,
        (await subjectOfCommit(wt, fix)) ?? `Fix ${shortSha(entry.commit)}`,
      );
    });
  } finally {
    unsubscribe();
  }
  if (result === "changed") {
    const merged = mergedMine.get(entry.role) ?? (await headOf(ctx.root, ctx.mainBranch));
    return { result, merged };
  }
  return {
    result,
    merged: null,
    ...(treeHeld.withheld ? { mergedTreeWithheld: treeHeld.withheld } : {}),
    ...(treeHeld.reasons ? { mergedTreeWithheldReasons: treeHeld.reasons } : {}),
  };
}

/** The merged-tree check's holding, carried back out of mergeToMain's merge lock for the caller's
 * deferred settle: `withheld` names what held the rebased tree back and `reasons` the check's own
 * reasons. Absent when the check let the tree land or never ran (an unmoved main pays no check). */
interface MergedTreeHeld { withheld?: "rejected" | "unverified"; reasons?: string[] }

/** The fix merge's run-pi path: the same team-permit discipline the merge slot's resolver run gets
 * (merge-drain.ts startMerge) — a MERGE_TIER lease on the one team total, released when the run
 * ends — so a conflict resolution of the reviewer's fix counts against maxConcurrent like any
 * other strong-tier run. */
function runFixMergePi(
  ctx: MergePipelineContext,
  entry: PostReview,
  author: RoleRunner,
) {
  return async (wt: string, prompt: string, sessionName: string, config?: Parameters<RoleRunner["runMergePi"]>[3]) => {
    const hooks = resolveWaitStage(ctx.root, entry.role);
    if (!ctx.semaphore.canLeaseAtOnce(MERGE_TIER)) hooks.waiting();
    const lease = await ctx.semaphore.acquireLease(MERGE_TIER);
    hooks.granted();
    try {
      return await withRunPermit(
        lease,
        () => author.runMergePi(wt, prompt, sessionName, config),
      );
    } finally {
      lease.release();
    }
  };
}

/** The deterministic check over the tree the rebase produced (BUGS.md 2026-11-23). The pre-check
 * judged the fix AS PINNED — based on the reviewed commit, main's history as of the review — but
 * main may have moved since, and mergeToMain's automatic rebase then builds a tree nobody ever
 * checked. git resolves a line both sides add WITHOUT a conflict, keeping both copies, so the
 * bytes that land can fail the project's check while the pinned tree was green (main's tip
 * 1706a712: a duplicated import, TS2300). mergeToMain calls it under the merge lock, after
 * rebaseOntoMain and before the fast-forward, and only when that rebase rewrote the head — so a
 * fix that landed on an unmoved main pays no extra check. The worktree stands at the merged head
 * here, so the gate check runs in place over the tree that would land. A `rejected` verdict writes
 * the holding into `held` (the settle is the caller's, deferred out of the merge lock, which a
 * drop-limit settle would re-enter); a `failed` verdict (a sleep- or signal-killed check) makes no
 * verdict about the tree and holds it back the same way, unverified, so the entry stays for the
 * next poll. Returns true only when the rebased tree may land. */
async function checkMergedTreeAfterRebase(
  ctx: MergePipelineContext,
  entry: PostReview,
  fix: string,
  finding: string[],
  author: RoleRunner,
  held: MergedTreeHeld,
  mergeWt: string,
  mergedHead: string,
): Promise<boolean> {
  const pre = await gateBuildPrecheck(
    deterministicGateContext(ctx, entry, {
      wt: mergeWt,
      runNumber: author.state.runs,
      sessionLabel: `post-${shortSha(fix)}-merged`,
      check: "merged-tree check",
    }),
    author.state,
    mergedHead,
    async (reasons) => {
      // The same withheld-rejection record as the pinned pre-check's, with `withheldFix` naming
      // the MERGED head — the tree that actually failed — not the pinned fix. The entry's settle
      // is deferred to mergeReviewerFix, after tryMerge's merge lock is released: a drop-limit
      // settle files a BUGS.md entry, and fileBugsOnMain takes that lock.
      held.withheld = "rejected";
      held.reasons = reasons;
      return recordWithheldFixRejection(ctx, author.state, entry, finding, reasons, mergedHead, "failed its merged-tree check on the rebased tree");
    },
  );
  // A green check (or one excused as main's own failure) lands the rebased tree. A `rejected`
  // verdict withheld it above. A `failed` verdict made no verdict about the tree (a sleep- or
  // signal-killed check): hold it from main like the pinned pre-check does and leave the entry
  // for the next poll, with no failure counted.
  const decision = pre.resolved?.decision;
  if (decision === "rejected") return false;
  if (decision === "failed") {
    held.withheld = "unverified";
    return false;
  }
  return true;
}

/** The verdict the deterministic gate returns for a conflict resolution of the reviewer's fix:
 * a resolution the gate rejects is a verdict on the tree (mergeToMain settles `rejected` and the
 * entry stays queued for the next poll's retry); a `failed` gate (dead check, abort) is no verdict
 * about the tree, so retry like any non-verdict, keeping the fix ref. */
async function recheckFixResolution(
  ctx: MergePipelineContext,
  entry: PostReview,
  author: RoleRunner,
  fix: string,
  resolvedWt: string,
): Promise<{ verdict: "approved" | "rejected" | "retry" }> {
  const gate = await reviewAheadOfMain(
    deterministicGateContext(ctx, entry, {
      wt: resolvedWt,
      runNumber: author.state.runs,
      sessionLabel: `post-${shortSha(fix)}-resolved`,
      check: "fix-resolution recheck",
    }),
    author.state,
  );
  // A rejected resolution is a verdict on the tree (a brief/protected/secret finding
  // or a reproduced build failure the resolution's own): the gate already reset the
  // worktree to main and recorded the review, so mergeToMain settles `rejected` and
  // the entry stays queued for the next poll's retry. A `failed` gate (dead check,
  // abort) is no verdict about the tree: retry like any non-verdict, keeping the fix
  // ref for the next poll.
  if (ctx.signal.aborted) return { verdict: "retry" };
  if (gate.decision === "rejected") return { verdict: "rejected" };
  if (gate.decision === "failed" || gate.aborted) return { verdict: "retry" };
  return { verdict: "approved" };
}

/** Settle a fix that landed on main as `fixed`: delete the fix ref, settle the entry naming the
 * landed sha, and re-queue it as a post-review entry. The fix is on main, so the ref has done its
 * job; a landed fix is a new post-review entry (Forward never back 2/6) — re-queue it so the next
 * iteration reviews it like any unreviewed commit, counting its round toward the same
 * REVISION_BACKSTOP — the round lives on the fix commit's `Revision:` trailer. The re-queued entry
 * carries the fix's OWN claims — the fix commit's subject and body — and names the commit the fix
 * repairs, so its review judges the repair against the findings that produced it and never the
 * original change's summary, which describes a larger diff the repair does not contain (BUGS.md
 * 2026-12-15). */
async function settleMergedReviewerFix(ctx: MergePipelineContext, entry: PostReview, merged: string): Promise<void> {
  await deleteRef(ctx.root, reviewFixRef(entry.commit)); // the fix is on main; the ref has done its job
  settlePostReview(ctx.root, entry.commit, { ...entry, fixed: merged }); // the entry names the landed fix
  const claims = await fixReviewClaims(ctx.root, merged, entry.commit);
  addPostReview(ctx.root, { commit: merged, role: entry.role, ...claims, repairs: entry.commit });
}

/** The claims a landed reviewer fix's re-queued review entry carries: the fix commit's own
 * subject as the summary and the rest of its message (the numbered findings and the `Revision:`
 * trailer) as the body, so the fix's own review reads the findings the repair answers instead of
 * the original change's summary. When the message cannot be read, the summary names the repair. */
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

/** Settle a review whose reviewer's fix was withheld by its own pre-check: the entry stays open,
 * counted as one failed review run, with the pre-check's reason as `lastFailure` and the reviewer's
 * finding kept in `finding` (BUGS.md 2026-11-21 — the old `rejected` settle ended the review and
 * buried the finding). The count is the brake: at POST_REVIEW_FAILURE_LIMIT the entry is
 * dropped and
 * filed like any other abandoned review, the ref deleted so it pins nothing forever. */
async function settleWithheldReviewerFix(
  ctx: MergePipelineContext,
  entry: PostReview,
  finding: string[],
  reasons: string[],
): Promise<void> {
  const failures = (entry.failures ?? 0) + 1;
  const detail = `fix pre-check withheld the repair: ${firstReason(reasons)}`;
  if (failures >= POST_REVIEW_FAILURE_LIMIT) {
    warnEventBestEffort(ctx.root, entry.role, `dropping the post-merge review of ${shortSha(entry.commit)} after ${failures} withheld fix runs; it stays on main unreviewed`);
    await deleteRef(ctx.root, reviewFixRef(entry.commit));
    await fileDroppedReview(ctx.root, entry, detail, finding);
    settlePostReview(ctx.root, entry.commit, null);
    return;
  }
  warnEventBestEffort(ctx.root, entry.role, `the post-merge review of ${shortSha(entry.commit)} keeps its finding after a withheld fix; the next poll reviews it again`);
  settlePostReview(ctx.root, entry.commit, {
    ...entry,
    failures,
    lastFailure: detail,
    ...(finding.length > 0 ? { finding } : {}),
    consecutiveTransientFailures: 0,
    resume: undefined,
  });
}

/** Settle a fix whose merge failed: main is unmoved and the fix ref survives. Count the failure
 * against the drop limit — keeping the entry (with the failure recorded) so the next poll retries
 * the review, but dropping it once the limit is reached, so the reviewer is not re-run
 * unboundedly. At the limit, warn, delete the ref, file the bug, and settle the entry away. */
async function settleFailedReviewerFix(ctx: MergePipelineContext, entry: PostReview, result: RunResult): Promise<void> {
  const failures = (entry.failures ?? 0) + 1;
  if (failures >= POST_REVIEW_FAILURE_LIMIT) {
    warnEventBestEffort(ctx.root, entry.role, `dropping the post-merge review of ${shortSha(entry.commit)} after ${failures} failed fix merges; the fix stays unreviewed`);
    await deleteRef(ctx.root, reviewFixRef(entry.commit)); // the merge gave up on the fix; the ref must not pin it forever
    await fileDroppedReview(ctx.root, entry, `fix did not merge: ${result}`);
    settlePostReview(ctx.root, entry.commit, null);
    return;
  }
  warnEventBestEffort(ctx.root, entry.role, `the post-merge fix of ${shortSha(entry.commit)} could not merge (${result}); it stays queued for the next poll`);
  settlePostReview(ctx.root, entry.commit, { ...entry, failures, lastFailure: `fix did not merge: ${result}`, resume: undefined });
}
