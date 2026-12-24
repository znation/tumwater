import fs from "node:fs";
import path from "node:path";
import { loadConfigSafe } from "../config/config.js";
import { withYieldedPrimaryWorktreeLockAsync } from "../concurrency/lock.js";
import { currentBranch, targetBranch } from "../git/git.js";
import { commitOnlyArgs, gitTry } from "../git/git-run.js";

/** Commit one operator-written backlog file on main, so the entry reaches the worktrees that
 * branch from main and the primary checkout stays clean for the next fast-forward. Runs under
 * the primary-worktree lock `ffMainTo`'s working-tree arm takes, so the commit and a
 * fast-forward cannot interleave. A file whose working-tree content already matches HEAD needs
 * no commit — the edit is recorded in the committed state — and is landed with no new commit;
 * a file the base branch does not hold can never match HEAD, so it is staged and committed.
 * Returns false when the commit did not land — the primary is
 * not on the base branch (the ref-push arm: the working tree is not main's), or git failed —
 * and in that case restores the file to its committed state so the primary checkout does not
 * stay dirty and block every merge touching it with "the merge would overwrite files in the
 * primary checkout". `opts.rollbackOnFailure: false` skips that restore: the doctor repair
 * commits pre-existing dirty operator work, and a failed commit must leave the edit for the
 * operator to commit by hand, never destroy it. It never throws. `--only` with a pathspec
 * commits just that file's working-tree content and leaves other staged or dirty paths alone. */
export async function commitOperatorBacklogEdit(
  root: string,
  file: string,
  subject: string,
  opts?: { rollbackOnFailure?: boolean },
): Promise<boolean> {
  try {
    return await withYieldedPrimaryWorktreeLockAsync(root, async () => {
      const primary = await currentBranch(root);
      const onBase =
        primary !== null &&
        targetBranch(loadConfigSafe(root).config?.baseBranch, primary) === primary;
      let committed = false;
      if (onBase) {
        // A file the base branch does not hold can never match HEAD — `git diff HEAD` ignores
        // an untracked path — so it takes the commit arm, staged first so `--only` knows it.
        const inHead = (await gitTry(root, "cat-file", "-e", `HEAD:${file}`)) !== null;
        if (!inHead) await gitTry(root, "add", "--", file);
        // A file whose working-tree content already matches HEAD has nothing to commit: the
        // edit is recorded in the committed state (a re-answer byte-identical to the committed
        // one, an edit back to the committed text), so the write is landed with no new commit.
        const matchesHead =
          inHead && (await gitTry(root, "diff", "--quiet", "HEAD", "--", file)) !== null;
        committed =
          matchesHead ||
          (await gitTry(root, ...(await commitOnlyArgs(root, subject, [file])))) !== null;
      }
      if (!committed && opts?.rollbackOnFailure !== false) {
        // The write landed in the working tree but could not be committed to the base branch:
        // roll the file back to its committed state (HEAD) so the primary checkout stays clean
        // for the next fast-forward instead of refusing every merge that touches it. Only this
        // file is touched; other staged or dirty paths are left alone. The repair arm
        // (rollbackOnFailure: false) keeps the dirty edit: it is the operator's pre-existing
        // work, not a write a retry can redo. A file the base branch does not hold has no HEAD
        // state to check out — `git checkout HEAD -- <file>` fails the path as unknown — so its
        // committed state is absence: the file leaves the index (`git rm`, which the staging
        // above may have put it in) and the working tree, never left staged-and-dirty to refuse
        // every merge that adds the same path.
        const inHead = (await gitTry(root, "cat-file", "-e", `HEAD:${file}`)) !== null;
        if (inHead) {
          await gitTry(root, "checkout", "HEAD", "--", file);
        } else if ((await gitTry(root, "rev-parse", "--git-dir")) !== null) {
          // The removal is for an index that could hold the file, so it needs a repo: in a
          // plain directory `git rm` stages nothing and the rmSync would destroy the write
          // outright — there is no committed state to return to, so the edit stays.
          await gitTry(root, "rm", "-f", "--quiet", "--ignore-unmatch", "--", file);
          fs.rmSync(path.join(root, file), { force: true });
        }
      }
      return committed;
    });
  } catch {
    return false;
  }
}
