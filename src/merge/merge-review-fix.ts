/** The reviewer-fix half of the merge drain (plans/review-as-run.md part 3): the live review-fix
 * pins the drain lists beside authored pins, the merged-tree check a reviewer fix's task runs
 * under the merge lock (INV-BT10), and the post-merge review settle its task reaches instead of
 * the merge queue's. The drain's pin ordering and merge task stay in merge-drain.ts; this module
 * owns everything that settles a PostReview entry after a reviewer's repair lands or withholds. */
import { deleteRef, headOf, refsUnder } from "../git/git.js";
import { gitTryOrEmpty } from "../git/git-run.js";
import { REVIEW_FIX_REF_PREFIX, reviewRunSessionDir } from "../paths.js";
import { saveRunnerStateBestEffort } from "../runner/runner-state.js";
import { warnEventBestEffort, logEventBestEffort } from "../events/events.js";
import { addPostReview, POST_REVIEW_FAILURE_LIMIT, readPostReviews, settlePostReview, type PostReview } from "../review/post-merge-review.js";
import { fileDroppedReview } from "../review/post-merge-review-settle.js";
import { gateBuildPrecheck } from "../review/review-precheck.js";
import { setupFailureResult } from "../agent/agent-settle.js";
import { firstReason } from "../text/phrases.js";
import { recordReview } from "../run/run-apply.js";
import { shortSha } from "../text/format.js";
import { resolveAuthor } from "./merge-author.js";
import type { MergePipelineContext } from "./merge-pipeline.js";
import type { PinCandidate } from "./merge-drain.js";
import type { RoleRunner } from "../runner/runner.js";
import type { RunResult } from "../run/run-outcome.js";
import type { RunnerState } from "../runner/runner-state-types.js";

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
export async function reviewFixCandidates(ctx: MergePipelineContext): Promise<PinCandidate[]> {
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

/** A reviewer-fix pin's landing (plans/review-as-run.md part 3): the queue entry the pin belongs
 * to and the review-fix ref the review run committed the repair at. The task gates and merges the
 * ref's sha through the ordinary path; `settleReviewFixOutcome` settles the ENTRY from the reached
 * result — the merge queue's settle owns nothing here. */
export interface ReviewFixMerge {
  entry: PostReview;
  ref: string;
}

/** The merged-tree check's holding, carried back out of mergeToMain's merge lock for the task's
 * settle: `withheld` names what held the rebased tree back and `reasons` the check's own reasons.
 * Absent when the check let the tree land or never ran (an unmoved main pays no check). */
export interface MergedTreeHeld {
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
export async function checkReviewFixMergedTree(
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
export async function settleReviewFixOutcome(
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
