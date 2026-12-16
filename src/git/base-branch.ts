/** The branch this root's work lands on: the configured baseBranch, else the primary
 * checkout's current branch, else "main" (targetBranch's default). The brief edit, the
 * post-review requeue handler, the bug-waits hold key, and the operator's steer each
 * re-spelled this expression, and the brief's confirmation hard-coded "main" instead
 * (the bug fixed 2026-12-15, BUGS-FIXED.md) — one resolution keeps the semantics in one
 * place. */
import { loadConfigSafe } from "../config/config.js";
import { currentBranch, targetBranch } from "./git.js";

/** The name of the branch this root's work lands on, resolved from the config and the primary
 * checkout's current branch. A pure read: no working tree is switched to it — callers take the
 * name to judge or report against the base branch. */
export async function baseBranchName(root: string): Promise<string> {
  return targetBranch(loadConfigSafe(root).config?.baseBranch, await currentBranch(root));
}
