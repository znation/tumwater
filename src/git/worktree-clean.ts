import fs from "node:fs";
import path from "node:path";
import { ensureParentDir } from "../files/files.js";
import { GitError, git } from "./git-run.js";
import { logEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { quarantineDir } from "../paths.js";

/** One of git's reports of a path it could not remove during a clean, e.g.
 * `warning: failed to remove .build/sub: Permission denied` (current wording; older git and some
 * platforms say `error: failed to delete`). The path is unquoted, so a path containing ": "
 * over-captures — the stray rename then misses (ENOENT) and the paths are tolerated instead. */
const UNCLEANABLE_REPORT = /^(?:warning|error): failed to (?:remove|delete) (.+): /gm;

/** The untracked paths git's clean stderr names as undeletable, in order, duplicates collapsed. */
export function parseUncleanablePaths(stderr: string): string[] {
  const paths: string[] = [];
  for (const match of stderr.matchAll(UNCLEANABLE_REPORT)) {
    const reported = match[1];
    if (reported !== undefined && !paths.includes(reported)) paths.push(reported);
  }
  return paths;
}

/** Rename `rel` (git-relative to `dir`) out of the worktree into `batchDir`, walking UP from the
 * path git named: the wall usually sits on an ANCESTOR of the path (a locked-down dir whose
 * child git reports failing), and a rename needs write on the moved directory itself and on its
 * parent — so the walk finds the shallowest entry that can move, whole. Returns the relative path
 * actually moved, or undefined when nothing could be moved (gone, or every ancestor is itself
 * undeletable — a root-owned dir cannot be renamed across parents). */
function moveUncleanable(dir: string, rel: string, batchDir: string): string | undefined {
  let cur = rel;
  while (cur !== "" && cur !== ".") {
    const dest = path.join(batchDir, cur);
    try {
      ensureParentDir(dest);
      // Clear the destination first: the deeper levels this walk already tried mkdir'd dirs here
      // that would block the rename (ENOTEMPTY). Only this path's own litter can be here — a
      // reported path under one already moved is skipped by the caller.
      fs.rmSync(dest, { recursive: true, force: true });
      fs.renameSync(path.join(dir, cur), dest);
      return cur;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return undefined; // gone since git reported it — nothing to move
      if (code !== "EACCES" && code !== "EPERM" && code !== "ENOTEMPTY" && code !== "EROFS") {
        return undefined; // not a permission wall: quarantining cannot help
      }
      cur = path.dirname(cur); // the wall sits in this directory: try its parent instead
    }
  }
  return undefined;
}

/** Move each named path aside into a fresh batch under root's quarantine dir and log the warning
 * naming what moved. Returns the relative paths moved (empty when none could be). The harness
 * never removes quarantined paths itself — the same permission wall that stopped git clean stops
 * it — so they wait for the operator, named by the warning. An empty batch is removed again. */
function quarantinePaths(dir: string, paths: string[], root: string): string[] {
  const batchDir = path.join(
    quarantineDir(root),
    `${new Date().toISOString().replace(/:/g, "-")}-${process.pid}`,
  );
  const moved: string[] = [];
  for (const p of paths) {
    // A path under one already moved (git names a failing child inside a dir whose ancestor is
    // the wall) came along with its ancestor's rename — skip it.
    if (moved.some((m) => p === m || p.startsWith(`${m}${path.sep}`))) continue;
    const top = moveUncleanable(dir, p, batchDir);
    if (top !== undefined) moved.push(top);
  }
  if (moved.length === 0) {
    fs.rmSync(batchDir, { recursive: true, force: true }); // only empty dirs from failed mkdirs
    return moved;
  }
  logEventBestEffort(root, {
    source: TUMWATER_SOURCE,
    type: "warning",
    message: `git clean -fd could not remove ${moved.join(", ")}; moved aside to ${batchDir} so the run could start`,
  });
  return moved;
}

/** The warning when nothing could be moved aside: git clean removes everything else it can and
 * reports each failure it cannot, so the run continues on a tree clean except the named paths.
 * The remedy is named because the harness never removes them itself — the same permission wall
 * that stopped git clean stops it. */
function tolerateAndWarn(root: string, paths: string[]): void {
  logEventBestEffort(root, {
    source: TUMWATER_SOURCE,
    type: "warning",
    message:
      `git clean -fd could not remove ${paths.join(", ")}; the run continues — delete them or fix ` +
      `their ownership (e.g. sudo chown -R "$(id -un)" <path>) to reclaim the space`,
  });
}

/** Rounds of clean-and-quarantine before the remainder is tolerated: the first rounds move the
 * paths the last clean named aside and retry; the last round warns and lets the run start on a
 * tree clean except those paths. */
const MAX_CLEAN_ROUNDS = 3;

/** The error thrown when clean fails in a way this module cannot heal: the original GitError
 * when its stderr named no undeletable path, otherwise the same failure with the named paths and
 * the remedy appended — the run's error says what blocks the worktree and what the operator can
 * do about it. Reached only when there is no root to quarantine under or no warning to log to. */
function namedCleanFailure(err: GitError): GitError {
  const paths = parseUncleanablePaths(err.stderr);
  if (paths.length === 0) return err;
  return new GitError(
    ["clean", "-fd"],
    `${err.stderr} untracked paths git could not remove: ${paths.join(", ")} — delete them or ` +
      `fix their ownership (e.g. sudo chown -R "$(id -un)" <path>) so the worktree can be cleaned`,
    err.code,
  );
}

/** `git clean -fd` in `dir`, self-healing the undeletable-untracked-files wedge (GitHub issue
 * #8): a root-owned read-only directory made every run of every role end in `error` at run
 * start, because the clean threw and nothing handled the path. When clean exits nonzero naming
 * paths it could not remove, each is renamed aside into `<root>/.tumwater/quarantine/<batch>/`
 * when an ancestor can move, and clean is retried; what cannot move is tolerated — git clean
 * removes everything else it can — with a warning naming it and the remedy, so the run starts
 * instead of ending in `error` forever. A failure whose stderr names no path (or no root to
 * quarantine or warn under) is reported through namedCleanFailure instead. */
export async function cleanWorktree(dir: string, root?: string): Promise<void> {
  for (let round = 0; ; round += 1) {
    let err: unknown;
    try {
      await git(dir, "clean", "-fd");
      return;
    } catch (e) {
      err = e;
    }
    // A spawn failure or timeout (a GitError with no numeric exit) is not the wedge: report it
    // unchanged rather than quarantining anything for it.
    if (!(err instanceof GitError) || typeof err.code !== "number") throw err;
    const paths = parseUncleanablePaths(err.stderr);
    if (paths.length === 0 || root === undefined) throw namedCleanFailure(err);
    const exhausted = round >= MAX_CLEAN_ROUNDS - 1;
    const moved = exhausted ? [] : quarantinePaths(dir, paths, root);
    if (moved.length === 0) {
      tolerateAndWarn(root, paths);
      return;
    }
    // quarantinePaths logged the move; the next round retries clean on the lighter tree.
  }
}
