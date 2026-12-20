/** The in-lock repairs' shared tail: the stray-placeholder repair
 * (merge-stray-placeholders.ts), the archive-duplicate repair (merge-readded-archives.ts) and
 * the planned-twin repair (merge-readded-planned.ts) each read the landing diff for one file,
 * plan a repair from it, write the repaired file into the merge worktree, stage it, and amend
 * the head so the fast-forward lands the repair, and a step that throws must restore the path
 * so the merge proceeds exactly as before — a failed repair never blocks a merge. One helper
 * owns the diff read, the plan seam, and the amend-and-restore sequence, so the repairs'
 * behavior cannot drift apart. Pure git argv and one atomic write — no model run. */

import path from "node:path";
import { writeTextAtomic } from "../files/files.js";
import { commitAuthorArgs, committerIdentArgs, git, gitTry } from "../git/git-run.js";

/** Write `text` to `relPath` in the merge worktree at `wt`, stage it, and amend the head with
 * --allow-empty — a repair whose whole content was dropped leaves nothing to commit, and git
 * refuses an amend that empties its commit; the empty commit still fast-forwards, and an empty
 * diff is exempt from the post-merge review. Any step that throws restores the path to the
 * post-rebase head (index and worktree) and returns false, so the merge proceeds exactly as
 * before the repair pass — the repair's content may land, which the main watch reports, but a
 * failed repair never turns a mergeable change into a blocked one. True when the amended head
 * holds the repair. */
export async function amendRepairedFile(
  wt: string,
  relPath: string,
  text: string,
): Promise<boolean> {
  try {
    writeTextAtomic(path.join(wt, relPath), text);
    await git(wt, "add", "--", relPath);
    await git(
      wt,
      ...(await committerIdentArgs(wt)),
      "commit",
      "--amend",
      "--allow-empty",
      "--no-edit",
      ...commitAuthorArgs(),
    );
    return true;
  } catch {
    // Restore the post-rebase tree (index and worktree) so the merge proceeds exactly as
    // before this pass.
    await gitTry(wt, "checkout", "HEAD", "--", relPath);
    return false;
  }
}

/** The three in-lock repairs' shared post-gate tail: read the landing diff (main tip → HEAD) for
 * one file, hand it to the caller's repair plan, and when the plan finds a repair, write it with
 * amendRepairedFile and return the repaired items' titles. [] — the merge proceeds exactly as
 * before — when git could not produce the diff, the plan found nothing this change's diff
 * reaches, or the amend could not complete (amendRepairedFile restores the tree in that arm).
 * Each repair keeps its own pre-diff gates at its call site, so the common case — nothing to
 * repair — costs the gate's read and no diff. Three call sites: dropStrayForFile,
 * dropReaddedForArchive and dropReaddedPlannedCopies. */
export async function repairFromMergeDiff(
  wt: string,
  mainTip: string,
  relPath: string,
  plan: (diff: string) => { text: string; titles: string[] } | null,
): Promise<string[]> {
  const diff = await gitTry(wt, "diff", mainTip, "HEAD", "--", relPath);
  if (diff === null) return []; // git could not produce the diff: leave the tree alone
  const repair = plan(diff);
  if (repair === null) return []; // the plan found nothing this change's diff reaches
  const amended = await amendRepairedFile(wt, relPath, repair.text);
  if (!amended) return []; // the amend could not complete: the tree is restored, the merge proceeds
  return repair.titles;
}
