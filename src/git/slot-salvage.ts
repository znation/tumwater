/** Saving what a pooled slot still holds before it is reset for another lease, and handing a
 * role's unfinished work back to its next run. A run the harness could not clean up after
 * (killed, or its own git calls failing, as every spawn did during the 2026-10-21 process-table
 * wedge) can release its slot with uncommitted edits still in it. The next lease resets the slot
 * to main, which used to fail on those edits for every role it was handed ("Your local changes …
 * would be overwritten by checkout"), and a role branch's forced checkout dropped them without a
 * trace. The reset now always succeeds (worktree.ts checks out with --force), so this is the step
 * that keeps the work: the edits become a patch and a warning names the slot, the role that left
 * them and the file.
 *
 * A patch whose run gave its slot up unsettled (the slot record's `unsettledRun`: an exception
 * escaped the run, or its process died holding the lease) waits under salvagePendingDir until
 * that role's next run, which restores it into its fresh checkout (restoreSalvagedWork) and
 * runs as a handoff over it. A patch the role's branch has moved under still goes back: files
 * that conflict keep their markers, and hunks git cannot place at all reach the run as text to
 * apply by hand. Every other patch is edits a settled run chose to discard, or a verification's
 * scratch output: those stay directly under salvageDir for the operator. Session retention
 * prunes both kinds (src/orchestrator/retention.ts).
 *
 * Neither half throws work away on a git that could not start (gitCouldNotStart, the wedge's
 * EAGAIN): the salvage leaves the slot as it is and fails the lease, and the restore leaves the
 * patch waiting, so the next attempt finds everything where it was. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { dirEntryNames, ensureDir, writeTextAtomic } from "../files/files.js";
import { conflictedFiles } from "../merge/merge-git.js";
import { salvageDir, salvagePendingDir } from "../paths.js";
import { errorMessage } from "../text/text.js";
import { formatDate, pad2 } from "../text/datetime.js";
import { plural } from "../text/phrases.js";
import { git, gitCouldNotStart, gitTry, gitTryStarted, runGit, runGitRaw } from "./git-run.js";
import { isUsableWorktree } from "./worktree.js";

/** The patch file's name: a sortable local timestamp, the slot's directory name and the role that
 * last held it, so a listing reads in order and names whose work each file is. */
function salvageFileName(now: Date, slotDir: string, leftBy: string | null): string {
  const stamp =
    `${formatDate(now)}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  return `${stamp}-${path.basename(slotDir)}-${leftBy ?? "unknown"}.patch`;
}

/** Who a salvage is about: the slot's last holder (`leftBy`), the role whose unsettled run the
 * leftovers are (`recoverFor`, or null when they are not work to hand back) and the role whose
 * lease is about to reset the slot (`forRole`). */
interface SalvageParties {
  leftBy: string | null;
  recoverFor: string | null;
  forRole: string;
}

/** Build-output directory names salvage never treats as work (GitHub issue #9): a role branch's
 * checked-out commit can hold a `.gitignore` that predates the repo's ignore rules, so build
 * output counts as untracked in a slot and every lease reset salvaged the whole build tree as a
 * multi-MB patch. One opinionated default, not a knob — the denylist the issue offers. Written
 * as gitignore-style directory patterns for the capture's excludes file, and matched as parent
 * path segments when telling junk-only pending patches from real work. */
const BUILD_OUTPUT_DIRS = [".build", "dist", "node_modules", "target"];

/** Write the build-output denylist as a gitignore-style excludes file in `tmp` (the salvage temp
 * dir) and return its path, for `git -c core.excludesFile=<path>` on the status probe and the
 * capture's `git add -A`: the slot's own ignore rules are stale, but the denylist is the repo's
 * own opinion of build output, applied by git at any depth. Trailing slashes keep the patterns
 * directory-only, so a tracked file named e.g. `dist` is never excluded. */
function writeBuildOutputExcludes(tmp: string): string {
  const file = path.join(tmp, "build-output-excludes");
  fs.writeFileSync(file, `${BUILD_OUTPUT_DIRS.map((dir) => `${dir}/`).join("\n")}\n`);
  return file;
}

/** The slot's uncommitted status (`git status --porcelain --untracked-files=all`, with the
 * build-output denylist applied). Returns the status text, or `null` for a clean slot (nothing
 * to save) and for a worktree git cannot read (a slot about to be recreated). Rethrows when git
 * could not start on a usable worktree, so the caller fails the lease with the slot untouched. */
async function salvageStatus(dir: string, excludes: string): Promise<string | null> {
  let status: string;
  try {
    status = await git(
      dir,
      "-c",
      `core.excludesFile=${excludes}`,
      "status",
      "--porcelain",
      "--untracked-files=all",
    );
  } catch (err) {
    if (gitCouldNotStart(err) && (await isUsableWorktree(dir))) throw err;
    return null;
  }
  if (status === "") return null;
  return status;
}

/** Capture the slot's uncommitted changes as a raw binary patch against its HEAD, through a
 * temporary index in `tmp` (the slot's own index is untouched), with the build-output denylist
 * applied so untracked build output is never added. Returns the patch text, or `null` when the
 * diff is empty (nothing to save). */
async function captureSalvagePatch(dir: string, tmp: string, excludes: string): Promise<string | null> {
  const env = { GIT_INDEX_FILE: path.join(tmp, "index") };
  await runGit(dir, ["read-tree", "HEAD"], env);
  await runGit(dir, ["-c", `core.excludesFile=${excludes}`, "add", "-A"], env);
  // Raw, not runGit: its trimEnd drops a last hunk's trailing blank context line, and the
  // patch then no longer applies (a 28-file patch kept on 2026-11-04 was cut that way).
  const patch = await runGitRaw(dir, ["diff", "--cached", "--binary", "HEAD"], env);
  if (patch === "") return null;
  return patch;
}

/** Write the salvage patch file: resolve the destination (salvageDir for a settled run,
 * salvagePendingDir for a role's unsettled work), ensure the directory, write atomically, and
 * log the warning naming the slot, the role that left the work and the file. Returns the
 * file's path. */
function writeSalvagePatch(
  root: string,
  dir: string,
  { leftBy, recoverFor, forRole }: SalvageParties,
  patch: string,
  base: string,
  files: number,
  now: Date,
): string {
  const slot = path.basename(dir);
  const by = leftBy ?? "an unknown role";
  const home = recoverFor === null ? salvageDir(root) : salvagePendingDir(root, recoverFor);
  const file = path.join(home, salvageFileName(now, dir, leftBy));
  ensureDir(home);
  // Atomic: the patch is the only copy left once the lease resets the workspace, so a kill
  // mid-write must never leave a truncated .patch that a later restore reads and partially
  // applies. Written to a temp name and renamed, a reader (restoreSalvagedWork) sees either
  // no file or the complete patch, never a prefix.
  writeTextAtomic(
    file,
    `# ${plural(files, "uncommitted file")} ${by} left in workspace ${slot}, saved before ${forRole} reused it\n` +
      `# base ${base}; apply with: git apply --index <this file> on a checkout of that commit\n` +
      patch,
  );
  const saved = path.relative(root, file);
  warnEventBestEffort(
    root,
    TUMWATER_SOURCE,
    recoverFor === null
      ? `workspace ${slot} still held ${plural(files, "uncommitted file")} ${by} left behind; saved them to ${saved} and reset it for ${forRole}`
      : `workspace ${slot} still held ${plural(files, "uncommitted file")} from ${recoverFor}'s unfinished run; saved them to ${saved} for its next run and reset it for ${forRole}`,
  );
  return file;
}

/** Save the uncommitted changes in `dir` (modified, deleted and untracked files, ignored ones
 * and build output excepted) as a patch against its HEAD, and log a warning naming the slot,
 * the role that left them and the file, before `forRole`'s lease resets it. The patch waits
 * for `recoverFor`'s next run under salvagePendingDir when it is set, and is kept directly
 * under salvageDir otherwise.
 * Returns the patch path, or null when there was nothing to save or `dir` is not a worktree git
 * can read (a slot about to be recreated). The patch is built through a temporary index, so the
 * slot's own index is untouched. Throws only when git could not start (gitCouldNotStart), which
 * fails the lease with the slot untouched: the lease that finds git running again saves the
 * edits. Any other failure to save is logged as a warning that the edits are being discarded
 * unsaved, and the reset goes ahead, since a slot that no lease can reset would fail every role
 * the pool hands it. */
export async function salvageSlotLeftovers(
  root: string,
  dir: string,
  { leftBy, recoverFor, forRole }: SalvageParties,
  now: Date = new Date(),
): Promise<string | null> {
  const by = leftBy ?? "an unknown role";
  let tmp: string | undefined;
  let files = 0;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tumwater-salvage-"));
    const excludes = writeBuildOutputExcludes(tmp);
    const status = await salvageStatus(dir, excludes);
    if (status === null) return null;
    files = status.split("\n").filter((line) => line.trim() !== "").length;
    const patch = await captureSalvagePatch(dir, tmp, excludes);
    if (patch === null) return null;
    const base = await git(dir, "rev-parse", "HEAD");
    return writeSalvagePatch(root, dir, { leftBy, recoverFor, forRole }, patch, base, files, now);
  } catch (err) {
    if (gitCouldNotStart(err)) throw err;
    const slot = path.basename(dir);
    warnEventBestEffort(
      root,
      TUMWATER_SOURCE,
      `workspace ${slot} still held ${plural(files, "uncommitted file")} ${by} left behind, and saving them failed (${errorMessage(err)}); resetting it for ${forRole} discards them`,
    );
    return null;
  } finally {
    if (tmp !== undefined) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The patches waiting for `role`'s next run, newest first (the timestamped names sort in time
 * order). Empty when none wait or the directory cannot be read. */
function pendingPatches(root: string, role: string): string[] {
  const dir = salvagePendingDir(root, role);
  const names = dirEntryNames(dir); // missing or unreadable pending dir: nothing waiting
  return names
    .filter((name) => name.endsWith(".patch"))
    .sort()
    .reverse()
    .map((name) => path.join(dir, name));
}

/** Move a pending patch out to salvageDir, where it is kept for the operator until retention
 * prunes it, and return its new path (the old one when the move fails, so the warning that
 * names it still points at the file). */
function settlePatch(root: string, file: string): string {
  const kept = path.join(salvageDir(root), path.basename(file));
  try {
    fs.renameSync(file, kept);
    return kept;
  } catch {
    return file;
  }
}

/** Settle every patch waiting for `role`'s next run under salvageDir for the operator instead
 * of restoring it: the work it saved belongs to a withdrawn backlog entry (the runner's
 * `withdrawn` marker). Returns the kept paths, newest first. */
export function keepSalvagedWorkForOperator(root: string, role: string): string[] {
  return pendingPatches(root, role).map((file) => settlePatch(root, file));
}

/** Whether a patch path lives inside a build-output directory — a denylist name as a parent
 * segment — matching the gitignore-style directory patterns the capture side excludes. A path
 * that is itself a denylist name (a file named `dist`) is not inside one. */
function isBuildOutputPath(relPath: string): boolean {
  const parents = relPath.split("/").slice(0, -1);
  return BUILD_OUTPUT_DIRS.some((dir) => parents.includes(dir));
}

/** Whether a pending patch's content is entirely build output: every path its `diff --git`
 * headers name (both sides, so a rename out of a build dir counts as real work) lives inside a
 * build-output directory. An unreadable patch or one with no diff sections is not junk — the
 * normal path handles it (and warns), so real work is never skipped on a parse doubt. */
function isBuildOutputOnlyPatch(file: string): boolean {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return false;
  }
  const headers = text.matchAll(/^diff --git a\/(.*?) b\/(.*)$/gm);
  const paths = [...headers].flatMap((m) => [m[1]!, m[2]!]);
  if (paths.length === 0) return false;
  return paths.every(isBuildOutputPath);
}

/** What restoring a salvaged patch into a checkout did: the patch's new path under salvageDir,
 * the files left with conflict markers (`<<<<<<< ours` the branch now, `>>>>>>> theirs` the saved
 * edits), and the hunks git could not place at all, per file, as diff text. */
interface RestoredWork {
  patch: string;
  conflicted: string[];
  unplaced: { path: string; diff: string }[];
}

/** Restore the newest patch of `role`'s unfinished work waiting under salvagePendingDir into `dir`,
 * the fresh checkout of the role's branch its run is about to work in, as uncommitted edits. The
 * patch applies exactly when the checkout is still at the patch's base. When the branch has moved,
 * each file goes back on its own (placeSalvagedFile): by a three-way merge, which may leave
 * conflict markers, else hunk by hunk, with the hunks that fit nowhere returned as text. The
 * result is unstaged, so the run finds the worktree an interrupted run would have kept. The
 * patch, and any older one it supersedes, then moves out to salvageDir. Returns null when
 * nothing was pending. A pending patch whose every path is build output is junk queued before
 * the capture fix: it is neither applied into the checkout nor settled out to the operator's dir
 * (which would re-fire the notification), and stays waiting until retention prunes it. When git
 * could not start or the patch could not be read, the checkout is
 * put back as it was, the patch stays waiting for the role's next run, and a warning says so.
 * Never throws. */
export async function restoreSalvagedWork(root: string, role: string, dir: string): Promise<RestoredWork | null> {
  const waiting = pendingPatches(root, role).filter((file) => !isBuildOutputOnlyPatch(file));
  const [newest, ...older] = waiting;
  if (newest === undefined) return null;
  let placed: Omit<RestoredWork, "patch">;
  try {
    placed = await applySalvage(dir, newest);
  } catch (err) {
    await gitTry(dir, "reset", "-q", "--hard");
    await gitTry(dir, "clean", "-fdq");
    warnEventBestEffort(
      root,
      role,
      `could not restore the uncommitted work an earlier run left unfinished (${errorMessage(err)}); it stays waiting at ${path.relative(root, newest)} for the next run`,
    );
    return null;
  }
  for (const file of older) settlePatch(root, file);
  return { patch: settlePatch(root, newest), ...placed };
}

/** Apply `patch` into the clean checkout `dir`: exactly when it fits, else file by file. Throws
 * only when git could not start or the patch cannot be read. */
async function applySalvage(dir: string, patch: string): Promise<Omit<RestoredWork, "patch">> {
  try {
    await git(dir, "apply", "--index", patch);
    await git(dir, "reset", "-q");
    return { conflicted: [], unplaced: [] };
  } catch (err) {
    if (gitCouldNotStart(err)) throw err;
  }
  const unplaced: RestoredWork["unplaced"] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tumwater-restore-"));
  try {
    const sections = fs.readFileSync(patch, "utf8").split(/^(?=diff --git )/m).filter((p) => p.startsWith("diff --git "));
    for (const [i, section] of sections.entries()) {
      const file = path.join(tmp, `${i}.patch`);
      fs.writeFileSync(file, section);
      unplaced.push(...(await placeSalvagedFile(dir, file, section)));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // Read before the reset drops the unmerged index entries; the markers stay in the files.
  const conflicted = await conflictedFiles(dir);
  await git(dir, "reset", "-q");
  return { conflicted, unplaced };
}

/** The patch's `git apply --stat` summary — the per-file ` f |    2 +-` lines and the
 * `N file changed, …` total — read without applying, so `salvage --show` (the read path in
 * cli-salvage-command.ts) can print the per-file summary between its saved line and the patch
 * text. `--stat` only reads the patch: it works in a plain directory as well as a repository
 * and writes nothing. It returns the trimmed output, or `null` when git prints nothing or
 * the file is not a diff git can parse (a non-diff body); through `gitTry` it never throws. */
export async function salvagePatchStat(root: string, file: string): Promise<string | null> {
  const stat = await gitTry(root, "apply", "--stat", path.join(salvageDir(root), file));
  return stat === null || stat === "" ? null : stat;
}

/** Whether a kept patch would apply to `root`'s current working tree, read without writing
 * anything: `git apply --check` parses the whole patch against the tree and places every hunk
 * in memory, reporting success or failure without touching any file. This is the read-only
 * step behind `tumwater salvage --apply <n>` (cli-salvage-command.ts): the real apply calls it
 * and applies only on success, and the `--dry-run` preview asks this same question alone, so
 * the two paths cannot disagree about whether the patch fits. A patch whose context no longer
 * fits yields false. The caller is the checkout's own command, so a git that cannot start is
 * an error that propagates (gitTryStarted) rather than a clean refusal. */
export async function checkSalvagePatchForOperator(root: string, file: string): Promise<boolean> {
  return (await gitTryStarted(root, "apply", "--check", path.join(salvageDir(root), file))) !== null;
}

/** Apply a kept patch the operator asks for (`tumwater salvage --apply <n>`,
 * cli-salvage-command.ts) into `root`'s working tree, unstaged: no `--index`, no commit, no
 * deletion of the patch. `checkSalvagePatchForOperator` runs `git apply --check` first, so the
 * tree is written only when the whole patch places cleanly; a patch whose context no longer
 * fits leaves every file untouched and this returns false, with the patch kept for the
 * operator to inspect or drop. The caller is the checkout's own command, so a git that cannot
 * start is an error that propagates (gitTryStarted) rather than a clean refusal. */
export async function applySalvagePatchForOperator(root: string, file: string): Promise<boolean> {
  if (!(await checkSalvagePatchForOperator(root, file))) return false;
  return (await gitTryStarted(root, "apply", path.join(salvageDir(root), file))) !== null;
}

/** The refusal wording for a patch the operator asked to apply that does not fit the
 * current tree: it names the patch, says nothing was written, and points at `--show`.
 * Two callers share it so they cannot drift: `tumwater salvage --apply`
 * (cli-salvage-command.ts, in both its dry-run and real branches) and the dashboard's
 * apply endpoint (gui-salvage-commands.ts). */
export function salvageNotAppliedMessage(file: string, position: number): string {
  return `salvaged workspace patch ${file} does not apply cleanly to this checkout — no files were changed (run tumwater salvage --show ${position} to print it for a manual apply)`;
}

/** The refusal wording for a salvage apply run outside a git checkout — the same two
 * callers as salvageNotAppliedMessage (cli-salvage-command.ts, gui-salvage-commands.ts). */
export const SALVAGE_APPLY_NEEDS_CHECKOUT = "salvage --apply needs a git checkout (run it from the checkout the patch should apply to)";

/** The paths one file's section of a patch touches (`git apply --numstat -z`: a rename names its
 * new path), without decoding git's quoting by hand. */
async function sectionPaths(dir: string, file: string): Promise<string[]> {
  const fields = (await git(dir, "apply", "--numstat", "-z", file)).split("\0");
  const paths: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const m = /^[-\d]+\t[-\d]+\t(.*)$/s.exec(fields[i]!);
    if (m === null) continue;
    if (m[1] !== "") paths.push(m[1]!);
    else if (fields[i + 2] !== undefined) {
      paths.push(fields[i + 2]!); // a rename: the empty path is followed by its old and new path
      i += 2;
    }
  }
  return paths;
}

/** The label a section's unplaced hunks are reported under: the paths it touches, or the
 * `diff --git a/… b/…` header's path, or "a file" when neither parses. */
function salvageSectionLabel(paths: string[], section: string): string {
  return paths.join(", ") || (/^diff --git a\/(.*?) b\//.exec(section)?.[1] ?? "a file");
}

/** Whether a deletion section is already done: the section declares a deleted file and every
 * path it names is gone from the worktree (the branch has already removed them). */
function salvageDeletionDone(dir: string, section: string, paths: string[]): boolean {
  return (
    /^deleted file mode /m.test(section) &&
    paths.length > 0 &&
    paths.every((p) => !fs.existsSync(path.join(dir, p)))
  );
}

/** The `.rej` files a `--reject` apply left in `dir`, read and removed so they are never
 * committed. Returns one entry per rejected file with its diff text; empty when git placed
 * every hunk. */
function collectRejectedHunks(dir: string, paths: string[]): RestoredWork["unplaced"] {
  const rejected: RestoredWork["unplaced"] = [];
  for (const p of paths) {
    const rej = path.join(dir, `${p}.rej`);
    if (!fs.existsSync(rej)) continue;
    rejected.push({ path: p, diff: fs.readFileSync(rej, "utf8") });
    fs.rmSync(rej, { force: true });
  }
  return rejected;
}

/** Put one file's section of a salvaged patch back into `dir`: by a three-way merge, which leaves
 * conflict markers where both sides changed the same lines, else by direct application hunk by
 * hunk. Returns the hunks that fit nowhere (git's `.rej` text, read and removed so it is never
 * committed), or the whole section when git could place none of it; empty when all of it went
 * back. */
async function placeSalvagedFile(dir: string, file: string, section: string): Promise<RestoredWork["unplaced"]> {
  const paths = await sectionPaths(dir, file).catch((err: unknown) => {
    if (gitCouldNotStart(err)) throw err;
    return [];
  });
  const label = salvageSectionLabel(paths, section);
  if (await applied(dir, ["apply", "--3way", file])) return [];
  if (paths.length > 0 && (await git(dir, "--literal-pathspecs", "ls-files", "-u", "--", ...paths)) !== "") return [];
  if (salvageDeletionDone(dir, section, paths)) return [];
  if (await applied(dir, ["apply", "--reject", file])) return [];
  const rejected = collectRejectedHunks(dir, paths);
  return rejected.length > 0 ? rejected : [{ path: label, diff: section }];
}

/** Run one `git apply` and say whether it succeeded; a git that could not start throws. */
async function applied(dir: string, args: string[]): Promise<boolean> {
  try {
    await git(dir, ...args);
    return true;
  } catch (err) {
    if (gitCouldNotStart(err)) throw err;
    return false;
  }
}
