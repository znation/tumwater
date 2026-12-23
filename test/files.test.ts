import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  dirEntryNames,
  ensureDir,
  ensureParentDir,
  findOnPath,
  pruneOldFiles,
  readDirTextOrEmpty,
  readOneShotRequestFile,
  readRegularTextOrNull,
  readRegularTextOrEmpty,
  readTextIfExists,
  readTextOrNull,
  removeQuiet,
  rotateIfLarge,
  sameStatIdentity,
  statOrNull,
  subdirectoryNames,
  tryReadDirEntries,
  unlinkAllMissingTolerant,
  walkFiles,
  writeTextAtomic,
  xdgConfigHomeDir,
} from "../src/files/files.js";
import { runningAsRoot, skipIfRoot, tmpdir } from "./fixtures/repo-fixtures.js";
import { backdate } from "./helpers/backdate.js";
import { failRenameSyncOn } from "./helpers/fs-faults.js";

test("rotateIfLarge rotates once over the cap and replaces the previous rotation", () => {
  const dir = tmpdir();
  const file = path.join(dir, "log.jsonl");
  fs.writeFileSync(file, "x".repeat(100));
  assert.equal(rotateIfLarge(file, 1000), false);
  assert.equal(rotateIfLarge(file, 50), true);
  assert.ok(!fs.existsSync(file));
  assert.equal(fs.readFileSync(file + ".1", "utf8").length, 100);
  fs.writeFileSync(file, "y".repeat(80));
  assert.equal(rotateIfLarge(file, 50), true);
  assert.equal(fs.readFileSync(file + ".1", "utf8")[0], "y", "old rotation replaced");
  assert.equal(rotateIfLarge(path.join(dir, "missing"), 50), false);
});

test("rotateIfLarge shifts generations down and drops the one past keep", () => {
  const dir = tmpdir();
  const file = path.join(dir, "log.jsonl");
  fs.writeFileSync(file, "a".repeat(100));
  fs.writeFileSync(file + ".1", "b".repeat(10));
  fs.writeFileSync(file + ".2", "c".repeat(10));
  assert.equal(rotateIfLarge(file, 50, 3), true);
  assert.equal(fs.readFileSync(file + ".1", "utf8"), "a".repeat(100), "live file moved to .1");
  assert.equal(fs.readFileSync(file + ".2", "utf8"), "b".repeat(10), "old .1 shifted to .2");
  assert.equal(fs.readFileSync(file + ".3", "utf8"), "c".repeat(10), "old .2 shifted to .3");

  // A .3 present when the next rotation runs is dropped, never leaving a fourth generation.
  fs.writeFileSync(file, "d".repeat(90));
  assert.equal(rotateIfLarge(file, 50, 3), true);
  assert.equal(fs.readFileSync(file + ".1", "utf8"), "d".repeat(90));
  assert.equal(fs.readFileSync(file + ".2", "utf8"), "a".repeat(100), "old .1 shifted to .2");
  assert.equal(fs.readFileSync(file + ".3", "utf8"), "b".repeat(10), "old .2 shifted to .3, old .3 dropped");
  assert.ok(!fs.existsSync(file + ".4"), "nothing beyond keep");

  // keep 1 replaces .1 as today.
  const single = path.join(dir, "single.jsonl");
  fs.writeFileSync(single, "x".repeat(100));
  fs.writeFileSync(single + ".1", "oldoldold");
  assert.equal(rotateIfLarge(single, 50, 1), true);
  assert.equal(fs.readFileSync(single + ".1", "utf8"), "x".repeat(100), "keep 1 replaced .1");
  assert.ok(!fs.existsSync(single + ".2"), "keep 1 leaves no second generation");
});

test("pruneOldFiles removes only files older than the retention window", () => {
  const dir = tmpdir();
  fs.mkdirSync(path.join(dir, "role"), { recursive: true });
  const oldFile = path.join(dir, "role", "old.jsonl");
  const newFile = path.join(dir, "role", "new.jsonl");
  fs.writeFileSync(oldFile, "old");
  fs.writeFileSync(newFile, "new");
  // A second old file two levels down: the walk must recurse past every directory level.
  const deepDir = path.join(dir, "role", "nested");
  fs.mkdirSync(deepDir, { recursive: true });
  const deepOldFile = path.join(deepDir, "deep.jsonl");
  fs.writeFileSync(deepOldFile, "old");
  backdate(oldFile, 10 * 24 * 3600 * 1000);
  backdate(deepOldFile, 10 * 24 * 3600 * 1000);
  assert.equal(pruneOldFiles(dir, 7), 2);
  assert.ok(!fs.existsSync(oldFile));
  assert.ok(fs.existsSync(newFile));
  assert.equal(pruneOldFiles(path.join(dir, "nope"), 7), 0);
});

test("pruneOldFiles removes an old empty directory and keeps a non-empty or fresh one", () => {
  // Per-run review dirs (reviewRunSessionDir) hold only files, so once the pass above has
  // pruned their contents the now-empty directory must go too — otherwise it accumulates.
  const dir = tmpdir();
  const review = path.join(dir, "review", "feature");
  const oldEmpty = path.join(review, "1-old");
  const freshEmpty = path.join(review, "1-fresh");
  const oldFull = path.join(review, "1-full");
  fs.mkdirSync(oldEmpty, { recursive: true });
  fs.mkdirSync(freshEmpty, { recursive: true });
  fs.mkdirSync(oldFull, { recursive: true });
  fs.writeFileSync(path.join(oldFull, "session.jsonl"), "live");
  backdate(oldEmpty, 10 * 24 * 3600 * 1000);
  backdate(oldFull, 10 * 24 * 3600 * 1000);

  pruneOldFiles(dir, 7);
  assert.ok(!fs.existsSync(oldEmpty), "an old empty directory is removed");
  assert.ok(fs.existsSync(freshEmpty), "a fresh empty directory is left for the next pass");
  assert.ok(fs.existsSync(oldFull), "a non-empty directory is never removed");
  assert.ok(fs.existsSync(path.join(oldFull, "session.jsonl")), "its file survives too");
});

test("findOnPath locates executables like spawn would resolve them", () => {
  const dir = tmpdir();
  const bin = path.join(dir, "pi");
  fs.writeFileSync(bin, "#!/bin/sh\n");
  fs.chmodSync(bin, 0o755);
  assert.equal(findOnPath("pi", dir), bin);

  // A directory named like the binary is not a match (spawn would fail on it too).
  const dirs = tmpdir();
  fs.mkdirSync(path.join(dirs, "pi"));
  assert.equal(findOnPath("pi", dirs), null);

  // Non-executable files are skipped; empty PATH segments are ignored.
  const noexec = tmpdir();
  const plain = path.join(noexec, "pi");
  fs.writeFileSync(plain, "#!/bin/sh\n");
  fs.chmodSync(plain, 0o644);
  assert.equal(findOnPath("pi", `${noexec}::${dir}`), bin);

  // Missing binary or empty PATH.
  assert.equal(findOnPath("definitely-missing-xyz", dir), null);
  assert.equal(findOnPath("pi", ""), null);
});

test("xdgConfigHomeDir takes XDG_CONFIG_HOME only when set and non-empty", () => {
  assert.equal(xdgConfigHomeDir({ XDG_CONFIG_HOME: "/xdg" }, "/home/op"), "/xdg");
  // The XDG base-directory rule: unset OR empty takes the ~/.config default. An empty value
  // read through `path.join` would land every reader on a cwd-relative path ("opencode", "git").
  assert.equal(xdgConfigHomeDir({}, "/home/op"), path.join("/home/op", ".config"));
  assert.equal(xdgConfigHomeDir({ XDG_CONFIG_HOME: "" }, "/home/op"), path.join("/home/op", ".config"));
});

test("statOrNull treats a missing file as no data, not an error", () => {
  const dir = tmpdir();
  const file = path.join(dir, "state.json");

  assert.equal(statOrNull(file), null); // missing — no throw

  fs.writeFileSync(file, JSON.stringify({ runs: 3 }));
  assert.ok(statOrNull(file)!.isFile());
});

test("removeQuiet swallows every failure — an escape would crash the poll that calls it", () => {
  const dir = tmpdir();

  // A path already gone (a concurrent pass or an earlier cycle took it) reads as success.
  assert.doesNotThrow(() => removeQuiet(path.join(dir, "never-existed")));

  // rmSync without recursive throws EISDIR on a directory; whatever the errno, the helper's
  // contract is to stay quiet and leave the target for the next pass (orchestrator marker
  // removal runs every poll cycle).
  const sub = path.join(dir, "subdir");
  fs.mkdirSync(sub);
  assert.doesNotThrow(() => removeQuiet(sub));
  assert.ok(fs.existsSync(sub), "the unremovable target is left in place");

  // A plain file is still removed — swallowing errors must not swallow the delete.
  const marker = path.join(dir, "marker");
  fs.writeFileSync(marker, "x");
  removeQuiet(marker);
  assert.ok(!fs.existsSync(marker));
});

test("unlinkAllMissingTolerant removes every file and tolerates one already gone", () => {
  const dir = tmpdir();
  const first = path.join(dir, "a.png");
  const second = path.join(dir, "b.png");
  fs.writeFileSync(first, "a");
  fs.writeFileSync(second, "b");

  // The middle path is the rollback's raced-deletion case: a file vanished between the save
  // that recorded it and this unwind, which must not abort the deletion of the rest.
  unlinkAllMissingTolerant([first, path.join(dir, "vanished.png"), second]);

  assert.ok(!fs.existsSync(first), "the first file is removed");
  assert.ok(!fs.existsSync(second), "a missing entry does not stop the later removals");
});

test("unlinkAllMissingTolerant rethrows a real removal failure", () => {
  const dir = tmpdir();
  const sub = path.join(dir, "subdir");
  fs.mkdirSync(sub);

  // unlinkSync on a directory fails EISDIR/EPERM — a removal the caller cannot treat as
  // "already gone", so it must surface instead of being swallowed like ENOENT.
  assert.throws(
    () => unlinkAllMissingTolerant([sub]),
    (err: NodeJS.ErrnoException) => err.code !== "ENOENT",
    "a non-ENOENT failure is rethrown",
  );
  assert.ok(fs.existsSync(sub), "the failed target is left in place");
});

/**
 * Run the prune pass over a `locked/` subdir holding an old file plus a free old file.
 * `lockedMode` is the permission applied to `locked/` as non-root; `unremovableMsg` is the
 * final assertion's message. Under root the permission is bypassed and both files prune.
 */
function lockingPruneCase(lockedMode: number, unremovableMsg: string): void {
  const asRoot = runningAsRoot();
  const dir = tmpdir();
  const lockedDir = path.join(dir, "locked");
  fs.mkdirSync(lockedDir);
  const lockedOld = path.join(lockedDir, "old.jsonl");
  fs.writeFileSync(lockedOld, "old");
  backdate(lockedOld, 10 * 24 * 3600 * 1000);
  const freeOld = path.join(dir, "free.jsonl");
  fs.writeFileSync(freeOld, "old");
  backdate(freeOld, 10 * 24 * 3600 * 1000);

  try {
    if (!asRoot) fs.chmodSync(lockedDir, lockedMode);
    let pruned = -1;
    assert.doesNotThrow(() => {
      pruned = pruneOldFiles(dir, 7);
    });
    assert.ok(!fs.existsSync(freeOld), "the removable file is still pruned");
    if (asRoot) {
      assert.equal(pruned, 2);
    } else {
      assert.equal(pruned, 1, "only the removable file counts");
      assert.ok(fs.existsSync(lockedOld), unremovableMsg);
    }
  } finally {
    fs.chmodSync(lockedDir, 0o755); // restore so temp-dir cleanup can remove it
  }
}

test("pruneOldFiles skips files it cannot delete instead of crashing the session cleanup", () => {
  // A read-only directory makes rmSync fail with EACCES; the walk must skip that file,
  // still prune what it can, and count only what was actually removed. Under root the
  // permission is bypassed — then the file IS pruned, which also satisfies "no crash".
  lockingPruneCase(0o555, "the unremovable file stays for the next pass"); // not writable
});

test("pruneOldFiles skips an unreadable subdirectory instead of crashing the session cleanup", () => {
  // A subdirectory without read permission makes the walk's readdirSync throw EACCES while
  // listing it. The retention pass runs as a background task, so an escaping throw fails the
  // whole pass; the walk must skip the directory and still prune what it can.
  // Under root the permission is bypassed — then the locked file IS pruned, which also
  // satisfies "no crash".
  lockingPruneCase(0o111, "the unreadable subdirectory is left for the next pass"); // execute only
});

test("pruneOldFiles skips symlinks: it neither deletes a linked file nor walks a linked directory", () => {
  // A symlink is neither file nor directory under lstat semantics (the readdir entry's
  // isFile/isDirectory are both false), so the walk must skip it on both counts. The stakes
  // are real: pruneOldFiles is the session cleanup's delete pass, and a walk that followed
  // links would delete (or prune inside) whatever the link points at — data the retention
  // window does not own and may sit far outside the pruned tree.
  const dir = tmpdir();
  const outside = tmpdir();
  // An old file outside the prune root, linked from inside it.
  const linkedFile = path.join(outside, "old.jsonl");
  fs.writeFileSync(linkedFile, "old");
  backdate(linkedFile, 10 * 24 * 3600 * 1000);
  fs.symlinkSync(linkedFile, path.join(dir, "link.jsonl"));

  // Same stake one level deeper: a linked directory must not be recursed into, or the
  // walk would prune the target tree's own old files.
  const linkedDir = path.join(outside, "tree");
  fs.mkdirSync(linkedDir);
  const linkedDirOld = path.join(linkedDir, "old.jsonl");
  fs.writeFileSync(linkedDirOld, "old");
  backdate(linkedDirOld, 10 * 24 * 3600 * 1000);
  fs.symlinkSync(linkedDir, path.join(dir, "tree-link"), "dir");

  // A dangling link: skipped like any non-regular entry, never a crash mid-walk.
  fs.symlinkSync(path.join(outside, "vanished-target"), path.join(dir, "dangling.jsonl"));

  assert.equal(pruneOldFiles(dir, 7), 0, "nothing counts as pruned");
  assert.ok(fs.existsSync(linkedFile), "the linked file itself survives");
  assert.ok(fs.existsSync(linkedDirOld), "nothing inside the linked directory is pruned");
  // The links are checked with lstat: existsSync follows them, so a dangling link would
  // read as gone even though it was never touched.
  for (const link of ["link.jsonl", "tree-link", "dangling.jsonl"])
    assert.ok(fs.lstatSync(path.join(dir, link)).isSymbolicLink(), `${link} stays`);
});

test("writeTextAtomic writes the exact text and leaves no tmp remnant", () => {
  const dir = tmpdir();
  const file = path.join(dir, "deep", "queue", "p.md");
  writeTextAtomic(file, "hello world");
  assert.equal(fs.readFileSync(file, "utf8"), "hello world");
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((f) => f.includes(".tmp-")), []);
});

test("subdirectoryNames lists immediate subdirectories, skips files, and honors keep", () => {
  // The worktree-root scans (pool startup, reclaim, `_land-*` removal, the doctor's
  // clean-blockers row) all read this way: only entries that ARE directories count, and `keep`
  // filters the surviving names. Order is readdir's, so compare sorted.
  const dir = tmpdir();
  fs.mkdirSync(path.join(dir, "slot-1"));
  fs.mkdirSync(path.join(dir, "_land-old"));
  fs.writeFileSync(path.join(dir, "notes.txt"), "x");
  assert.deepEqual(subdirectoryNames(dir).sort(), ["_land-old", "slot-1"], "files excluded");
  assert.deepEqual(
    subdirectoryNames(dir, (name) => name.startsWith("slot-")).sort(),
    ["slot-1"],
    "keep narrows to matching directories",
  );
  // Nested subdirectories are NOT included — these readers want the immediate level only.
  fs.mkdirSync(path.join(dir, "slot-1", "nested"));
  assert.deepEqual(subdirectoryNames(dir).sort(), ["_land-old", "slot-1"], "no recursion");
});

test("subdirectoryNames and dirEntryNames read a missing or unreadable dir as empty", (t) => {
  // The documented contract: "[] when the directory is missing or unreadable" — a vanished
  // worktrees root must degrade to no candidates, never throw into the doctor or reclaim pass.
  const dir = tmpdir();
  assert.deepEqual(subdirectoryNames(path.join(dir, "gone")), []);
  assert.deepEqual(dirEntryNames(path.join(dir, "gone")), []);
  if (skipIfRoot(t)) return;
  const locked = path.join(dir, "locked");
  fs.mkdirSync(locked);
  fs.chmodSync(locked, 0o000);
  try {
    assert.deepEqual(subdirectoryNames(locked), []);
    assert.deepEqual(dirEntryNames(locked), []);
    assert.equal(tryReadDirEntries(locked), null, "the Dirent sibling reports no data as null");
  } finally {
    fs.chmodSync(locked, 0o755); // restore so temp-dir cleanup can remove it
  }
});

test("tryReadDirEntries reports the dirent kinds a directory scan filters on", () => {
  // Directories report isDirectory() true and symlinks report it false (lstat semantics) —
  // the distinction subdirectoryNames and walkFiles both key off.
  const dir = tmpdir();
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "file.txt"), "x");
  fs.symlinkSync(path.join(dir, "sub"), path.join(dir, "link"), "dir");
  const entries = tryReadDirEntries(dir);
  assert.ok(entries !== null);
  const byName = new Map(entries!.map((e) => [e.name, e]));
  assert.equal(byName.get("sub")!.isDirectory(), true);
  assert.equal(byName.get("file.txt")!.isDirectory(), false);
  assert.equal(byName.get("link")!.isDirectory(), false, "a symlink is not a directory here");
  assert.equal(tryReadDirEntries(path.join(dir, "gone")), null);
});

test("walkFiles visits every non-directory entry recursively with full paths", () => {
  // The shared recursion behind the ledger prune and the source haystack: files at every
  // depth arrive joined to the root, directories themselves never do, and a skipDirs name
  // (node_modules/dist for the haystack) is not descended.
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "top.jsonl"), "a");
  fs.mkdirSync(path.join(dir, "deep"));
  fs.writeFileSync(path.join(dir, "deep", "mid.jsonl"), "b");
  fs.mkdirSync(path.join(dir, "deep", "deeper"));
  fs.writeFileSync(path.join(dir, "deep", "deeper", "leaf.jsonl"), "c");
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.writeFileSync(path.join(dir, "node_modules", "dep.jsonl"), "d");
  const visited: string[] = [];
  walkFiles(dir, (file) => visited.push(file), new Set(["node_modules"]));
  assert.deepEqual(visited.sort(), [
    path.join(dir, "deep", "deeper", "leaf.jsonl"),
    path.join(dir, "deep", "mid.jsonl"),
    path.join(dir, "top.jsonl"),
  ]);
});

test("walkFiles skips a vanished or unreadable directory instead of throwing", (t) => {
  // The harness's missing-is-no-data policy at every level of the recursion: one bad
  // subdirectory costs its subtree, not the whole walk (the retention pass and the haystack
  // scan both run unattended).
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, "keep.jsonl"), "a");
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "in.jsonl"), "b");
  const visited: string[] = [];
  walkFiles(dir, (file) => visited.push(file));
  assert.equal(visited.length, 2);
  // A vanished root: the walk simply visits nothing.
  walkFiles(path.join(dir, "gone"), () => assert.fail("a vanished dir must not visit"));
  if (skipIfRoot(t)) return;
  const locked = path.join(dir, "locked");
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, "hidden.jsonl"), "c");
  fs.chmodSync(locked, 0o000);
  try {
    const seen: string[] = [];
    walkFiles(dir, (file) => seen.push(file));
    assert.ok(!seen.some((f) => f.startsWith(locked)), "the unreadable subtree is skipped");
    assert.ok(seen.includes(path.join(dir, "keep.jsonl")), "the readable siblings still walk");
  } finally {
    fs.chmodSync(locked, 0o755); // restore so temp-dir cleanup can remove it
  }
});

test("readTextOrNull returns the file's text, and null for a missing path or a directory", () => {
  const dir = tmpdir();
  const file = path.join(dir, "note.md");
  fs.writeFileSync(file, "# note\nbody\n");
  assert.equal(readTextOrNull(file), "# note\nbody\n", "a readable file reads whole");
  assert.equal(readTextOrNull(path.join(dir, "absent.md")), null, "a missing path reads as no data");
  // The render paths' "missing is no data" policy swallows every read failure: a directory's
  // EISDIR reads as null here, never thrown (readTextIfExists rethrows it — the twin rule).
  assert.equal(readTextOrNull(dir), null, "a directory's EISDIR is swallowed, not thrown");
});

test("readTextIfExists distinguishes a missing path (null) from an unreadable one (rethrown)", () => {
  const dir = tmpdir();
  const file = path.join(dir, "note.md");
  fs.writeFileSync(file, "body\n");
  assert.equal(readTextIfExists(file), "body\n", "a readable file reads whole");
  assert.equal(readTextIfExists(path.join(dir, "absent.md")), null, "ENOENT reads as absent");
  // A directory is EISDIR, not ENOENT: readTextIfExists must rethrow it, never read it as an
  // absent file — the backlog scaffold's read-modify-write would otherwise overwrite it.
  let thrown: unknown;
  try {
    readTextIfExists(dir);
  } catch (err) {
    thrown = err;
  }
  assert.ok(thrown instanceof Error, "a non-ENOENT read failure is rethrown, not swallowed as absent");
  assert.equal((thrown as NodeJS.ErrnoException).code, "EISDIR", "the rethrow is the EISDIR itself");
});

test("readRegularTextOrNull reads a regular file and refuses a symlink, a directory, and a missing path", () => {
  const dir = tmpdir();
  const file = path.join(dir, "notes.md");
  fs.writeFileSync(file, "role notes\n");
  assert.equal(readRegularTextOrNull(file), "role notes\n", "a regular file reads whole");
  assert.equal(readRegularTextOrNull(path.join(dir, "absent.md")), null, "a missing path reads as absent");
  // The lstat guard (INV-G3): a symlink is never followed, even when its target is readable, so
  // a hostile entry at a prompt-input path cannot pull an outside host file's text in.
  const outside = path.join(dir, "outside.md");
  fs.writeFileSync(outside, "secret\n");
  const link = path.join(dir, "link.md");
  fs.symlinkSync(outside, link);
  assert.equal(readRegularTextOrNull(link), null, "a symlink is refused, never followed");
  assert.equal(readRegularTextOrNull(dir), null, "a directory is not a regular file");
});

test("readOneShotRequestFile reads a regular request file whole and leaves an unreadable one as it is", (t) => {
  // The shared head of both request consumers (config-request's applyConfigRequest,
  // director-request's applyDirectorRequest): a regular file reads as its text and stays for
  // the caller's delete-on-every-path step; the squat-removal arm unlinks only non-regular
  // entries, so a regular file — even an unreadable one — survives the head untouched.
  const dir = tmpdir();
  const request = path.join(dir, "request.json");
  fs.writeFileSync(request, '{"entries":[]}');
  assert.equal(readOneShotRequestFile(request), '{"entries":[]}', "a regular request file reads whole");
  assert.ok(fs.existsSync(request), "the head never deletes a readable regular file");

  if (skipIfRoot(t)) return;
  fs.chmodSync(request, 0o000);
  try {
    // lstat still sees a regular file, but readFileSync fails with EACCES: the read reports
    // absent (null), and the removal step must not unlink a regular file — the file stays on
    // disk for a later run that can read it (the doc's "even an unreadable one" arm).
    assert.equal(readOneShotRequestFile(request), null, "an unreadable regular file reads as absent");
    assert.ok(fs.existsSync(request), "the unreadable regular file is left exactly as it is");
  } finally {
    fs.chmodSync(request, 0o755); // restore so temp-dir cleanup can remove it
  }
});

test("readTextOrNull follows a symlink that readRegularTextOrNull refuses", () => {
  // The policy difference between the two readers on one symlink: readTextOrNull reads through
  // readFileSync (follows the link), readRegularTextOrNull lstat-guards it (refuses a link).
  const dir = tmpdir();
  const outside = path.join(dir, "outside.md");
  fs.writeFileSync(outside, "target text\n");
  const link = path.join(dir, "link.md");
  fs.symlinkSync(outside, link);
  assert.equal(readTextOrNull(link), "target text\n", "readTextOrNull follows the symlink to its target");
  assert.equal(readRegularTextOrNull(link), null, "readRegularTextOrNull refuses the same symlink");
});

test("readRegularTextOrEmpty and readDirTextOrEmpty default a refused or missing read to empty", () => {
  const dir = tmpdir();
  const file = path.join(dir, "head.md");
  fs.writeFileSync(file, "head text\n");
  assert.equal(readRegularTextOrEmpty(file), "head text\n", "a regular file reads whole");
  assert.equal(readRegularTextOrEmpty(path.join(dir, "absent.md")), "", "a missing path defaults to empty");
  assert.equal(readRegularTextOrEmpty(dir), "", "a directory defaults to empty");
  const outside = path.join(dir, "outside.md");
  fs.writeFileSync(outside, "secret\n");
  const link = path.join(dir, "link.md");
  fs.symlinkSync(outside, link);
  assert.equal(readRegularTextOrEmpty(link), "", "a symlink defaults to empty, never the target's text");
  assert.equal(readDirTextOrEmpty(dir, "head.md"), "head text\n", "a present file under dir reads whole");
  assert.equal(readDirTextOrEmpty(dir, "absent.md"), "", "a missing file under dir defaults to empty");
});

test("sameStatIdentity accepts only a stat with matching dev, ino, size and tracked mtime", () => {
  const st = { dev: 1, ino: 2, size: 100, mtimeMs: 500 };
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 2, size: 100, mtimeMs: 500 }), true);
  assert.equal(sameStatIdentity(st, { dev: 2, ino: 2, size: 100, mtimeMs: 500 }), false, "a different device is a different file");
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 3, size: 100, mtimeMs: 500 }), false, "a replaced inode is different even at the same size");
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 2, size: 101, mtimeMs: 500 }), false, "grown bytes are a different observation");
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 2, size: 100, mtimeMs: 501 }), false, "a changed mtime is a different observation");
});

test("sameStatIdentity skips the mtime check when the caller omits it, the events.ts shape-memo arm", () => {
  // events.ts's appendedShape memo stores { dev, ino, size } with no mtimeMs, so it decides
  // "our own append left this log clean" from identity and size alone — a rewrite that kept the
  // same bytes (or an mtime-only touch) must still read as the same shape.
  const st = { dev: 1, ino: 2, size: 100, mtimeMs: 500 };
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 2, size: 100 }), true, "an omitted mtimeMs never fails the check");
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 2, size: 100, mtimeMs: 999 }), false, "but a tracked mtime still must match");
  assert.equal(sameStatIdentity(st, { dev: 1, ino: 2, size: 99 }), false, "size is checked even when mtime is omitted");
});

test("ensureDir and ensureParentDir create missing directories recursively and tolerate existing ones", () => {
  const dir = tmpdir();
  const nested = path.join(dir, "a", "b", "c");
  assert.equal(fs.existsSync(nested), false);
  ensureDir(nested); // recursive: a and b are created on the way down
  assert.ok(fs.statSync(nested).isDirectory());
  ensureDir(nested); // already exists — must not throw
  assert.ok(fs.statSync(nested).isDirectory());

  const file = path.join(dir, "a", "b", "state.json");
  const fileDir = path.dirname(file);
  fs.rmSync(fileDir, { recursive: true });
  assert.equal(fs.existsSync(fileDir), false);
  ensureParentDir(file);
  assert.ok(fs.statSync(fileDir).isDirectory(), "ensureParentDir creates the file's parent");
  assert.equal(fs.existsSync(file), false, "and creates no file itself");
});

test("writeTextAtomic rethrows a failed rename and leaves no tmp remnant", () => {
  const dir = tmpdir();
  const file = path.join(dir, "p.md");
  const undo = failRenameSyncOn(file, "boom");
  try {
    assert.throws(() => writeTextAtomic(file, "x"), /boom/);
    assert.ok(!fs.existsSync(file), "the target must stay absent on failure");
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes(".tmp-")), []);
  } finally {
    undo();
  }
});
