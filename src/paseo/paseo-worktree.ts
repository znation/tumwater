/** `tumwater paseo worktree-created`'s payload builder (plans/paseo-plugin.md "The contract"):
 * a new Paseo worktree of a repository whose `tumwater.json` is gitignored gets a copy of the
 * config from the checkout it was made from, so the worktree starts as an initialized checkout
 * without a hand edit. Copying happens only when all three hold: the source checkout's toplevel
 * has a `tumwater.json`, the worktree's toplevel does not, and `git check-ignore` says the
 * worktree ignores it (a tracked config arrives with the checkout and is never touched). The
 * copy never overwrites and never throws on a refused shape — a refusal answers a `reason`
 * instead. The copy lands tmp+rename (writeBytesAtomic): a process killed mid-copy leaves the
 * target absent, not a truncated config a later copy would refuse as `exists` forever. */

import fs from "node:fs";
import path from "node:path";
import { repoToplevel } from "../git/git.js";
import { gitTry } from "../git/git-run.js";
import { writeBytesAtomic } from "../files/files.js";

/** Why a worktree was left without a copied config: `no-config` the source checkout had none,
 * `exists` the worktree already held one, `tracked` git does not ignore the path in the
 * worktree (a tracked config comes with the checkout, so there is nothing to copy). */
type WorktreeCopyReason = "no-config" | "exists" | "tracked";

/** The copy's answer: `{ copied: ["tumwater.json"] }` when the file was copied, else
 * `{ copied: [], reason }`. */
type WorktreeCopyResult =
  | { copied: ["tumwater.json"] }
  | { copied: []; reason: WorktreeCopyReason };

/** Copy `tumwater.json` from the source checkout's toplevel into the new worktree's toplevel
 * under the rules above. `source` and `worktree` may be any directory inside their checkouts;
 * both resolve to their git toplevel first. Non-git or unreadable inputs answer the reason they
 * fail (`no-config` without a source toplevel or source config, `tracked` when the worktree is
 * no checkout at all, since git cannot ignore anything there). */
export async function copyTumwaterConfigToWorktree(
  source: string,
  worktree: string,
): Promise<WorktreeCopyResult> {
  const sourceRoot = await repoToplevel(path.resolve(source));
  if (sourceRoot === null || !fs.existsSync(path.join(sourceRoot, "tumwater.json")))
    return { copied: [], reason: "no-config" };
  const worktreeRoot = await repoToplevel(path.resolve(worktree));
  // Not a checkout: git ignores nothing there, and the worktree holds no config to copy.
  if (worktreeRoot === null) return { copied: [], reason: "tracked" };
  const ignored = await gitTry(worktreeRoot, "check-ignore", "--", "tumwater.json");
  if (ignored === null) return { copied: [], reason: "tracked" };
  const target = path.join(worktreeRoot, "tumwater.json");
  if (fs.existsSync(target)) return { copied: [], reason: "exists" };
  // The source config can vanish or turn unreadable between the existsSync check above and
  // this read (the operator deleting the source checkout, a permission change): an unguarded
  // read would throw out of the command, breaking the plugin's JSON-line contract with prose
  // on stderr. An unreadable source config answers the contract's own `no-config` reason —
  // from the caller's side there is nothing copyable either way.
  let body: Buffer;
  try {
    body = fs.readFileSync(path.join(sourceRoot, "tumwater.json"));
  } catch {
    return { copied: [], reason: "no-config" };
  }
  writeBytesAtomic(target, body);
  return { copied: ["tumwater.json"] };
}
