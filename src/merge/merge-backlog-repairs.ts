/** The four in-lock backlog repairs in one order, run by both doors that replay a change onto
 * main: the team merge (src/merge/merge-to-main.ts's lock section, between `rebaseOntoMain`
 * and the fast-forward) and `tumwater land`'s replay arm (src/operator/operator-land.ts's
 * `steerToMain`). Each replay can re-add backlog content main's tip already holds — an archive
 * heading, stray placeholders stacked beside entries, a planned twin, a finished replay — and
 * each pass drops its copies from the worktree and amends the head, so the fast-forward lands a
 * clean tree. One driver owns the order: a fifth pass joins both doors at once and the two
 * sequences cannot drift apart. The passes' shared tail — the diff read, the plan step, the
 * amend-and-restore — lives in merge-repair.ts; a repair that cannot complete restores the tree
 * and the door proceeds exactly as before, the scans staying the after-the-fact record. Pure
 * git argv and markdown text walks — no model run. */

import { dropReaddedArchiveCopies } from "./merge-readded-archives.js";
import { dropReaddedFinishedCopies } from "./merge-readded-finished.js";
import { dropReaddedPlannedCopies } from "./merge-readded-planned.js";
import { dropStrayPlaceholders } from "./merge-stray-placeholders.js";

/** Run the four repairs in `wt`, in the order both doors run them: the archive-duplicate
 * repair, the stray-placeholder repair, the planned-twin repair and the finished-replay repair.
 * `mainTip` is main's tip as the caller read it under its merge lock — or, for the gate's
 * pre-review pass (syncPinToMain), the commit its rebase landed on — the passes never move it,
 * so one read serves all four. Each pass returns the repaired items' titles; both doors ignore
 * them (a landed repair is the main watch's to report), so the driver returns nothing. */
export async function runBacklogRepairs(wt: string, mainTip: string): Promise<void> {
  // The archive repair (BUGS.md 2026-12-15): the rebase or cherry-pick is the rewrite that can
  // replay a pasted archive heading main's tip already holds — git applies the block as its own
  // hunk with no conflict, and every diff rule judged the change against the base it was
  // authored on, so the duplicate would land with the main watch's warning as the only
  // response. Drop those copies from the tree and amend the head before the fast-forward reads
  // it, so the door lands a clean archive; a repair that cannot complete restores the tree and
  // the merge proceeds as before. Under the lock, so main's tip cannot move mid-check.
  await dropReaddedArchiveCopies(wt, mainTip);
  // The live-backlog repair (BUGS.md, found by the selfcheck role 2026-12-17): the same replay
  // can land a change onto a main whose section was meanwhile emptied to the `_None yet._`
  // placeholder, stacking the change's entries onto the placeholder side — the backlog conflict
  // resolutions keep both sides, and the placeholder-beside-entry bytes would land with the
  // always-run scan reddening main as the only response. Drop the stray placeholders the
  // landing diff stacked beside entries and amend the head, beside the archive repair above; a
  // repair that cannot complete restores the tree and the merge proceeds as before.
  await dropStrayPlaceholders(wt, mainTip);
  // The planned-twin repair (PLANS.md's ## Planned, planned 2026-12-19 by the plan role): the
  // same replay can re-add a planned heading main's tip already holds — the plan run's rebuild
  // copied PLANS.md from a newer tip than its git base, git applies the pasted block as its own
  // hunk with no conflict, and the twin would land with the scan and a role's hand retirement
  // as the only response. Drop the replayed copies — grouped by the one identity
  // duplicatePlannedEntries uses — from the tree and amend the head before the fast-forward
  // reads it, so the door lands a clean queue; a repair that cannot complete restores the tree
  // and the merge proceeds as before. Under the lock, so main's tip cannot move mid-check.
  await dropReaddedPlannedCopies(wt, mainTip);
  // The finished-replay repair (PLANS.md "Add a fourth in-lock merge repair"): the same replay
  // can re-add a live heading main's tip archive already holds as finished — main moved the
  // entry between the branch base and the merge, so the had-before rule counts the key against
  // the emptied live section and the replay reads as new work, the design-doc-headers shape —
  // while the staging finding and the scan both stay blind to the race. Drop those blocks —
  // keyed by the archive arm's finished identity — from the tree and amend the head before the
  // fast-forward reads it, so the door lands a clean backlog; a repair that cannot complete
  // restores the tree and the merge proceeds as before. Under the lock, so main's tip cannot
  // move mid-check.
  await dropReaddedFinishedCopies(wt, mainTip);
}
