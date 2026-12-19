import fs from "node:fs";
import path from "node:path";
import { GIT_TIMEOUT_MS, git, gitTry } from "./git-run.js";
import { branchExists, commitExists, deleteRef, hasWorktreeRegistrations, isGitRepo, refShaFromFiles, refsUnder, resolveGitDir } from "./git.js";
import { logEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { isDirectory, pruneOldDirectory, removeTree, subdirectoryNames } from "../files/files.js";
import { KILL_GRACE_MS } from "../process/process-group.js";
import { branchName, owningTeamRoot, worktreePath, worktreesDir } from "../paths.js";
import { cleanWorktree } from "./worktree-clean.js";
import { shortSha } from "../text/format.js";
import { errorMessage } from "../text/text.js";

/** Persistent-worktree lifecycle for the harness: role worktrees (one per role, reset to main
 * on every fresh run) and the detached mirror worktree redeploy.ts verifies and compiles.
 * The generic git plumbing these build on lives in git/git.ts; this module owns creating,
 * self-healing, resetting, and abort-syncing those worktrees. */

/** True when `dir` exists and is still a usable git worktree — its .git pointer file present
 * and resolvable via rev-parse. The shared usability probe of both ensure* functions below;
 * a directory that fails it (pointer lost, or admin-side registration under <root>/.git/
 * worktrees/ pruned by outside git maintenance) is rebuilt from scratch instead of failing
 * every run. Also exported for read-only viewers that must classify a worktree as absent
 * rather than fail (change/change-data.ts's collectRoleChange), so the probe's exact
 * conditions live in one place. */
export async function isUsableWorktree(dir: string): Promise<boolean> {
  return fs.existsSync(dir) && (await isGitRepo(dir));
}

/** `git worktree prune` in `root`, skipped when the files show no registration to prune
 * (hasWorktreeRegistrations): the first worktree a repository gets, which is most of them in
 * the test suite, then costs one spawn instead of two. */
async function pruneWorktrees(root: string): Promise<void> {
  if (hasWorktreeRegistrations(root) === false) return;
  await gitTry(root, "worktree", "prune");
}

/** Clear the way for `worktree add` at `dir`: prune stale registrations first (a registration
 * whose directory was deleted still blocks the add), then remove a leftover unusable directory
 * and prune again so no registration points at it. The removed content is harness scratch only
 * — role worktrees are reset to main on every fresh run, and branch commits survive in
 * refs/heads either way. Call only inside serializeSetup: a prune deletes any registration
 * another `worktree add` is still creating. */
async function clearStaleWorktree(root: string, dir: string): Promise<void> {
  await pruneWorktrees(root);
  if (fs.existsSync(dir)) {
    removeTree(dir);
    await pruneWorktrees(root); // drop any registration left pointing at it
  }
}

/** Age past which a stale `dist/` build dir inside a worktree is pruned (see pruneOldDirectory).
 * `git clean -fd` leaves gitignored dirs like `dist/` (this repo's tsconfig outDir) behind, so
 * they are reaped by age. */
const BUILD_PRUNE_DAYS = 7;

/** The gitignored build dir inside a worktree, reaped by age under it — never the worktree root
 * itself, which every ensureDetachedWorktree/resetWorktreeToMain caller uses right after. */
function pruneStaleBuildDir(wt: string): void {
  pruneOldDirectory(path.join(wt, "dist"), BUILD_PRUNE_DAYS);
}

/** The tail of each repository's queue of worktree setups (serializeSetup). */
const setupQueues = new Map<string, Promise<unknown>>();

/** Run `setup` — a clear-and-add of one worktree — after every earlier setup for the same
 * repository has finished. `git worktree add` creates the new registration's directory under
 * .git/worktrees a moment before it writes the `locked` file that shields it from prune, and a `git
 * worktree prune` running in between deletes the registration: the add then dies with "could not
 * open '.git/worktrees/<name>/locked' for writing". The merge pipeline verifies its changes
 * concurrently, each verify ensuring its own leased pool slot, so two verifies' clear-and-add steps
 * did interleave — and the loser's verify ended in a terminal "error" that dropped its queue entry.
 * Serializing the harness's own setups per repository closes that; the usable-worktree fast path
 * never takes the queue. */
async function serializeSetup<T>(root: string, setup: () => Promise<T>): Promise<T> {
  const key = path.resolve(root);
  const run = (setupQueues.get(key) ?? Promise.resolve()).then(setup);
  const tail = run.catch(() => undefined);
  setupQueues.set(key, tail);
  try {
    return await run;
  } finally {
    if (setupQueues.get(key) === tail) setupQueues.delete(key);
  }
}

/** Ensure a persistent worktree + branch exists for a role. Returns the worktree path. Self-heals
 * when the directory exists but is no longer a usable worktree: it removes and re-adds the
 * directory instead of failing every run (see clearStaleWorktree). No src caller remains: every
 * role's run — the director included since Director counts part 4/6 — leases a pooled
 * `_slot-<n>` via leaseSlot instead. It stays as a test-support export: the test fixtures build
 * role worktrees through it, and exports.test.ts counts test files as users. */
export async function ensureWorktree(root: string, role: string, mainBranch: string): Promise<string> {
  const wt = worktreePath(root, role);
  const branch = branchName(role);
  if (await isUsableWorktree(wt)) return wt;
  return serializeSetup(root, async () => {
    if (await isUsableWorktree(wt)) return wt; // a setup queued ahead of this one made it
    await clearStaleWorktree(root, wt);
    if (await branchExists(root, branch)) {
      await git(root, "worktree", "add", wt, branch);
    } else {
      await git(root, "worktree", "add", "-b", branch, wt, mainBranch);
    }
    return wt;
  });
}

/** Remove the worktree checkout at `dir` and its git registration, self-healing every dead-
 * registration shape: the registration's `locked` file (ensureWorktree's setup race) shields
 * it from prune, so it is cleared before `git worktree remove --force`; a remove that fails or
 * leaves a leftover directory (directory gone, or the admin dir pruned by outside maintenance —
 * the same states isUsableWorktree classifies) falls back to `worktree prune` and a directory
 * removal, pruned once more so a registration pointing at the now-missing directory unregisters.
 * Shared by removeWorktree (role checkouts) and worktree-pool.ts's shrunken-slot cleanup, so
 * both classes of checkout heal identically. */
export async function removeWorktreeDir(root: string, dir: string): Promise<void> {
  const gitdir = isUsableWorktreeSyncPath(dir) ? resolveGitDir(dir) : undefined;
  if (gitdir !== undefined) {
    try {
      fs.rmSync(path.join(gitdir, "locked"), { force: true });
    } catch {
      // An unreadable registration dir: remove --force or the prune below still runs.
    }
  }
  const removed = (await gitTry(root, "worktree", "remove", "--force", dir)) !== null;
  if (!removed || fs.existsSync(dir)) {
    await gitTry(root, "worktree", "prune");
    if (fs.existsSync(dir)) {
      removeTree(dir);
      // Prune once more: the registration may have survived the first prune (its directory was
      // still present, e.g. a corrupt .git pointer) and only a missing directory unregisters it.
      await gitTry(root, "worktree", "prune");
    }
  }
}

/** Remove a role's persistent worktree and its git registration, through the shared checkout
 * remover (removeWorktreeDir). */
export async function removeWorktree(root: string, role: string): Promise<void> {
  await removeWorktreeDir(root, worktreePath(root, role));
}

/** Remove the `_land-<role>` checkouts left by a pre-pool build: the pool's runs keep their
 * commit on the role branch and a queued merge re-verifies from its pinned ref, so the checkout
 * holds nothing to keep. Called once at orchestrator startup, before any run; each removal goes
 * through removeWorktreeDir (force `worktree remove`, with the shared dead-registration fallback),
 * then one prune registers the vanished checkouts. */
export async function removeLegacyLandWorktrees(root: string): Promise<void> {
  const dir = worktreesDir(root);
  // A missing worktrees dir (a team that has not started) yields no names to remove.
  const names = subdirectoryNames(dir, (name) => name.startsWith("_land-"));
  for (const name of names) await removeWorktreeDir(root, path.join(dir, name));
  if (names.length > 0) await gitTry(root, "worktree", "prune");
}

/** Delete every `refs/tumwater/` ref whose commit is missing, loose or packed, logging a warning
 * for each, and return the dropped names in refsUnder order: a dangling pin makes `git gc` exit
 * 128 until someone deletes it. Uses the unguarded deleteRef, as checkoutDetached does, so
 * the delete does not depend on the sha read. Runs at team start, before any run, while nothing
 * else writes pins; refs outside `refs/tumwater/` are never touched. */
export async function dropDanglingTumwaterPins(root: string): Promise<string[]> {
  const dropped: string[] = [];
  for (const { ref, sha } of await refsUnder(root, "refs/tumwater/")) {
    if (await commitExists(root, sha)) continue;
    logDroppedRef(root, ref, "at team start");
    await deleteRef(root, ref);
    dropped.push(ref);
  }
  return dropped;
}

/** Cheap file-existence shape probe for removeWorktreeDir: resolveGitDir needs the `.git` pointer,
 * and probing it for a directory that does not exist would only produce a caught throw — the
 * existence check keeps the common absent case allocation-free. Not a usability check; that
 * is isUsableWorktree's spawn-backed probe. */
function isUsableWorktreeSyncPath(dir: string): boolean {
  return fs.existsSync(path.join(dir, ".git"));
}

/** Ensure a detached worktree at `dir` checked out at `ref` (a branch name or sha), creating or
 * repairing it like ensureWorktree does for role worktrees, then hard-reset and cleaned so it holds
 * exactly `ref`'s tree. A stale index.lock left by a killed git is cleared first, or the
 * checkout/reset below would fail on it forever. Used by redeploy.ts as the pristine copy of main
 * it verifies and compiles — the primary checkout may be dirty or on another branch, a role
 * worktree is never pristine while its role works. */
export async function ensureDetachedWorktree(root: string, dir: string, ref: string): Promise<string> {
  if (!(await isUsableWorktree(dir))) {
    const created = await serializeSetup(root, async () => {
      if (await isUsableWorktree(dir)) return false; // a setup queued ahead of this one made it
      await clearStaleWorktree(root, dir);
      await git(root, "worktree", "add", "--detach", dir, ref);
      return true;
    });
    if (created) return dir;
  }
  await hardResetWorktree(dir, ref, root);
  return dir;
}

/** True when no merge and no rebase is in progress in `wt`, checked from the state files
 * git itself leaves behind — MERGE_HEAD for a merge, rebase-merge/ or rebase-apply/ for a
 * rebase — instead of spawning two aborts that can only fail. Returns false ("run the
 * aborts anyway") whenever either is running OR the gitdir cannot be resolved from files:
 * false is always safe, it just means "do exactly what the old spawn-based check did".
 * Synchronous and microsecond-scale: this exists because abortSync runs on every fresh run
 * and the common case used to cost two ~10ms subprocess spawns that were guaranteed no-ops. */
function syncStateClear(wt: string): boolean {
  const gitdir = resolveGitDir(wt);
  if (gitdir === undefined) return false; // Not a repo we can inspect — fall back to the spawns.
  if (!isDirectory(gitdir)) return false; // Pointer target gone: uncertain.
  try {
    fs.statSync(path.join(gitdir, "MERGE_HEAD"));
    return false;
  } catch {
    // No merge in progress — rebase state next.
  }
  for (const dir of ["rebase-merge", "rebase-apply"]) {
    if (isDirectory(path.join(gitdir, dir))) return false;
  }
  return true;
}

/** Abort any in-progress merge or rebase (no-op when neither is running). The common case —
 * nothing in progress — returns after a microsecond-scale file check instead of spawning
 * two aborts that can only fail. */
export async function abortSync(wt: string): Promise<void> {
  if (syncStateClear(wt)) return;
  await gitTry(wt, "merge", "--abort");
  await gitTry(wt, "rebase", "--abort");
}

/** Age past which a git `index.lock` left in a worktree is treated as a dead git's wreckage
 * rather than a live writer's claim. Every git the harness itself starts is bounded by
 * GIT_TIMEOUT_MS plus the KILL_GRACE_MS escalation, after which the whole process group is
 * confirmed dead — so an index.lock older than that cannot belong to a live git of ours. */
const STALE_GIT_LOCK_MS = GIT_TIMEOUT_MS + KILL_GRACE_MS;

/** Remove a stale `index.lock` from `wt`'s gitdir. A git killed mid-write — our own group
 * deadline's SIGKILL after a SIGTERM it could not handle, a crashed harness, an operator kill —
 * leaves index.lock behind, and every later `git reset --hard` then fails "Unable to create
 * '…/index.lock': File exists" with no self-heal, wedging the role on every run. A *fresh*
 * lock is left alone: it may belong to a git still running, so this clears wreckage, never a
 * live writer. */
function clearStaleIndexLock(wt: string): void {
  const gitdir = resolveGitDir(wt);
  if (gitdir === undefined) return;
  const lock = path.join(gitdir, "index.lock");
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs >= STALE_GIT_LOCK_MS) fs.rmSync(lock, { force: true });
  } catch {
    // No lock file (the common case), or an unreadable gitdir: nothing to clear.
  }
}

/** `git checkout --detach --force ref`, tolerating a dangling tumwater pin. `--force` because every
 * caller hard-resets to `ref` right after: without it, uncommitted edits a killed run left in the
 * worktree failed the checkout ("Your local changes … would be overwritten") on every later reset,
 * so a pooled slot holding them failed each role it was handed (2026-10-21). A pooled slot's
 * edits are saved first (slot-salvage.ts); the harness's own scratch worktrees hold nothing to
 * keep. Leaving a detached HEAD makes
 * git walk every ref to report orphaned commits, so one `refs/tumwater/…` pin (merge, rejected,
 * legacy landing) whose object is gone fails the checkout "fatal: bad object <ref>" (128) and
 * errors the role's run. The pin is unusable either way, so the named ref is deleted and the
 * checkout retried, after a `warning` event records its name, sha and file age as evidence; any
 * other failure, or a bad ref outside refs/tumwater/, still throws. */
async function checkoutDetached(root: string, wt: string, ref: string): Promise<void> {
  for (;;) {
    try {
      await git(wt, "checkout", "--detach", "--force", ref);
      return;
    } catch (err) {
      const dangling = /fatal: bad object (refs\/tumwater\/\S+)/.exec(errorMessage(err));
      if (dangling === null) throw err;
      const bad = dangling[1]!;
      logDroppedRef(root, bad, "so a worktree checkout could proceed");
      await git(wt, "update-ref", "-d", bad);
    }
  }
}

/** Record a dangling pin about to be deleted: its ref, the sha it named and, for a loose ref
 * file, when it was last written (omitted when the ref was packed). */
function logDroppedRef(root: string, ref: string, why: string): void {
  const sha = refShaFromFiles(root, ref);
  const gitDir = resolveGitDir(root);
  let refWrittenAt: string | undefined;
  try {
    if (gitDir !== undefined) refWrittenAt = new Date(fs.statSync(path.join(gitDir, ref)).mtimeMs).toISOString();
  } catch {
    // Packed ref, or the file is already gone: no age to report.
  }
  logEventBestEffort(root, {
    source: TUMWATER_SOURCE,
    type: "warning",
    message: `dropped dangling ref ${ref} (${sha ? shortSha(sha) : "unknown sha"}, object missing) ${why}`,
    ref,
    sha,
    ...(refWrittenAt === undefined ? {} : { refWrittenAt }),
  });
}

/** Hard-reset a worktree to `ref`, self-healing the two wedges a killed git leaves behind: a
 * stale index.lock is cleared first (or the reset fails "Unable to create '…/index.lock'"
 * forever), and an interrupted merge or rebase is aborted (or the run wedges on "you are
 * already rebasing"). With `detachRoot` (the repository root), the worktree is checked out
 * detached at `ref` first — ensureDetachedWorktree's repair path for a worktree left on a
 * branch; resetWorktreeToMain leaves its branch checked out. Untracked files are
 * dropped (ignored files survive; the stale `dist/` build dir is reaped by age) — and a clean
 * that fails on paths the user cannot delete quarantines them aside instead of wedging the
 * reset forever (cleanWorktree, GitHub issue #8). */
async function hardResetWorktree(wt: string, ref: string, detachRoot?: string): Promise<void> {
  clearStaleIndexLock(wt);
  await abortSync(wt);
  if (detachRoot !== undefined) await checkoutDetached(detachRoot, wt, ref);
  await git(wt, "reset", "--hard", ref);
  // The quarantine lands under the repository root: the explicit one when the caller has it
  // (detachRoot), else the root whose worktreesDir holds `wt` — undefined only for a worktree
  // outside any team root, where cleanWorktree names the failure instead of quarantining.
  await cleanWorktree(wt, detachRoot ?? owningTeamRoot(wt));
  pruneStaleBuildDir(wt);
}

/** Hard-reset a worktree's branch to main — the fresh-run reset. */
export async function resetWorktreeToMain(wt: string, mainBranch: string): Promise<void> {
  await hardResetWorktree(wt, mainBranch);
}
