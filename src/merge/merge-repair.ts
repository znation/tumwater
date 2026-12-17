/** The in-lock repairs' shared amend tail: the stray-placeholder repair
 * (merge-stray-placeholders.ts) and the archive-duplicate repair (merge-readded-archives.ts)
 * both write a repaired file into the merge worktree, stage it, and amend the head so the
 * fast-forward lands the repair, and a step that throws must restore the path so the merge
 * proceeds exactly as before — a failed repair never blocks a merge. One helper owns the
 * sequence and its restore arm, so the two repairs' amend-and-restore behavior cannot drift
 * apart. Pure git argv and one atomic write — no model run. */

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
