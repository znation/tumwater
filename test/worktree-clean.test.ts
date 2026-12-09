import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { cleanWorktree, parseUncleanablePaths } from "../src/git/worktree-clean.js";
import { resetWorktreeToMain } from "../src/git/worktree.js";
import { quarantineDir } from "../src/paths.js";
import { readEvents } from "../src/events/event-read.js";
import { resetResolvedGit } from "../src/git/git-run.js";
import { assertClean, makeRepo, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { pathPrepend, writeScript } from "./fakes/fake-commands.js";

// The run-start clean's self-heal (src/git/worktree-clean.ts, GitHub issue #8): a root-owned
// read-only directory inside a slot worktree made `git clean -fd` exit 1 forever, ending every
// run of every role in `error` at run start. The fake-git tests pin the heal's contract
// deterministically (quarantine-and-retry when an ancestor can move, tolerate-and-warn when
// none can, named failure when the failure is not the wedge); the real-git tests pin the stderr
// wording the parser reads against actual git.

/** Install a `git` shim that fails the first `failTimes` `clean` calls with one report line and
 * execs the real git afterwards (so a retry is a real clean). Returns the restore function. The
 * harness caches git per process (L26), so the PATH swap resets resolvedGit in both directions. */
function fakeGitFailingClean(failTimes: number, line = "warning: failed to remove .build/sub: Permission denied"): () => void {
  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim().split("\n")[0];
  const dir = tmpdir("fake-git-clean-");
  const counter = path.join(dir, "count");
  writeScript(
    path.join(dir, "git"),
    `if [ "$1" = "clean" ]; then
  n=$(cat ${counter} 2>/dev/null || echo 0)
  echo "$((n + 1))" > ${counter}
  if [ "$n" -lt ${failTimes} ]; then
    echo "${line}" >&2
    exit 1
  fi
fi
exec "${real}" "$@"`,
  );
  const restorePath = pathPrepend(dir);
  resetResolvedGit();
  return () => {
    restorePath();
    resetResolvedGit();
  };
}

/** A fresh leased-slot-shaped worktree under root with `.build/sub/a.o` untracked inside and
 * `junk.txt` untracked at the top, the lock applied at `lockAt` (a directory relative to the
 * worktree) to the mode given. Returns the worktree dir. */
function slotWithUntrackedBuild(root: string, lockAt: string, mode: number): string {
  const wt = path.join(root, ".tumwater", "worktrees", "_slot-9");
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  sh(root, "git", "worktree", "add", "--detach", wt, "HEAD");
  fs.mkdirSync(path.join(wt, ".build", "sub"), { recursive: true });
  fs.writeFileSync(path.join(wt, ".build", "sub", "a.o"), "obj");
  fs.writeFileSync(path.join(wt, "junk.txt"), "junk");
  fs.chmodSync(path.join(wt, lockAt), mode);
  return wt;
}

function quarantineBatches(root: string): string[] {
  const dir = quarantineDir(root);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

test("cleanWorktree tolerates a dir that cannot be renamed aside, warns with the remedy, and returns", async () => {
  const root = makeRepo();
  // The top-level dir itself is the wall (mode 555): no ancestor can be renamed across parents,
  // so the heal tolerates the named paths — git clean already removed everything else — instead
  // of throwing and bricking the run.
  const wt = slotWithUntrackedBuild(root, ".build", 0o555);
  const restore = fakeGitFailingClean(1);
  try {
    await cleanWorktree(wt, root);
  } finally {
    restore();
  }
  assert.ok(fs.existsSync(path.join(wt, ".build")), "the undeletable dir stays, named by the warning");
  assert.deepEqual(quarantineBatches(root), [], "no quarantine batch survives an empty attempt");
  const warnings = readEvents(root).filter((e) => e.type === "warning" && String(e.message).includes(".build"));
  assert.ok(warnings.length >= 1, "a warning event names the tolerated path");
  const first = warnings[0];
  assert.ok(first !== undefined);
  assert.match(String(first.message), /chown|delete/, "the warning names the remedy");
});

test("cleanWorktree quarantines the paths when an ancestor can move, and the retry cleans", async () => {
  const root = makeRepo();
  // The wall sits on `.build/sub` (mode 555) under a writable `.build`: git names the child, the
  // heal walks up to `.build` — the shallowest entry that can rename — moves it whole, and the
  // retry's clean (the real git here) finds the tree clean.
  const wt = slotWithUntrackedBuild(root, ".build/sub", 0o555);
  const restore = fakeGitFailingClean(1);
  try {
    await cleanWorktree(wt, root);
  } finally {
    restore();
  }
  assert.equal(fs.existsSync(path.join(wt, ".build")), false, "the moved dir left the worktree");
  assertClean(wt);
  const batches = quarantineBatches(root);
  assert.equal(batches.length, 1, "one quarantine batch for the one move");
  const batch = batches[0];
  assert.ok(batch !== undefined);
  fs.chmodSync(path.join(quarantineDir(root), batch, ".build", "sub"), 0o755); // teardown can delete it
  assert.ok(fs.existsSync(path.join(quarantineDir(root), batch, ".build", "sub", "a.o")), "moved aside whole");
  const warnings = readEvents(root).filter((e) => e.type === "warning" && String(e.message).includes(".build"));
  assert.ok(warnings.length >= 1, "a warning event names the moved path");
});

test("cleanWorktree reports a clean failure whose stderr names no undeletable path as-is", async () => {
  const root = makeRepo();
  const wt = slotWithUntrackedBuild(root, ".build", 0o755);
  const restore = fakeGitFailingClean(99, "fatal: bogus failure");
  try {
    await assert.rejects(
      () => cleanWorktree(wt, root),
      (err: Error) => {
        assert.match(err.message, /fatal: bogus failure/, "the original failure is reported as-is");
        assert.doesNotMatch(err.message, /untracked paths git could not remove/, "no path named means no remedy added");
        return true;
      },
    );
  } finally {
    restore();
  }
});

test("cleanWorktree names the paths and the remedy when there is no root to quarantine under", async () => {
  const root = makeRepo();
  const wt = slotWithUntrackedBuild(root, ".build", 0o555);
  const restore = fakeGitFailingClean(1);
  try {
    await assert.rejects(
      () => cleanWorktree(wt),
      (err: Error) => {
        assert.match(err.message, /\.build\/sub/, "the offending path is named");
        assert.match(err.message, /chown|delete/, "the remedy is named");
        return true;
      },
    );
  } finally {
    restore();
  }
});

test("real git: a mode-555 worktree-root dir is tolerated and the rest of the tree cleans", async (t) => {
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    t.skip("root ignores the permission wall this reproduces behind");
    return;
  }
  const root = makeRepo();
  const wt = slotWithUntrackedBuild(root, ".build", 0o555);
  try {
    await cleanWorktree(wt, root);
    // Real git's own wording fed the parser: the deletable junk was cleaned, the undeletable dir
    // remains, named by the warning — the run continues instead of ending in error.
    assert.equal(fs.existsSync(path.join(wt, "junk.txt")), false, "the deletable junk was cleaned");
    assert.ok(fs.existsSync(path.join(wt, ".build")), "the undeletable dir remains, tolerated");
    // git clean removed the file inside the tolerated dir, and git sees no files in an empty dir
    // tree — the worktree reads clean to everything downstream.
    assertClean(wt, "the tolerated dir holds no files, so the tree reads clean");
    const warnings = readEvents(root).filter((e) => e.type === "warning" && String(e.message).includes(".build"));
    assert.ok(warnings.length >= 1, "a warning event names the tolerated path");
  } finally {
    fs.chmodSync(path.join(wt, ".build"), 0o755);
  }
});

test("real git: a locked-down subdir is quarantined whole and the worktree ends clean", async (t) => {
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    t.skip("root ignores the permission wall this reproduces behind");
    return;
  }
  const root = makeRepo();
  const wt = slotWithUntrackedBuild(root, ".build/sub", 0o555);
  try {
    await cleanWorktree(wt, root);
    assert.equal(fs.existsSync(path.join(wt, ".build")), false, "the moved dir left the worktree");
    assert.equal(fs.existsSync(path.join(wt, "junk.txt")), false);
    assertClean(wt);
    const batches = quarantineBatches(root);
    assert.equal(batches.length, 1);
    const batch = batches[0];
    assert.ok(batch !== undefined);
    fs.chmodSync(path.join(quarantineDir(root), batch, ".build", "sub"), 0o755); // teardown
    assert.ok(fs.existsSync(path.join(quarantineDir(root), batch, ".build", "sub", "a.o")));
  } finally {
    const sub = path.join(wt, ".build", "sub");
    if (fs.existsSync(sub)) fs.chmodSync(sub, 0o755); // gone when the move succeeded
  }
});

test("resetWorktreeToMain quarantines a locked-down dir under the owning team root", async (t) => {
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    t.skip("root ignores the permission wall this reproduces behind");
    return;
  }
  // The caller arm the module tests never reach: resetWorktreeToMain's hardResetWorktree has no
  // detachRoot, so the quarantine root comes from owningTeamRoot(wt) — the root whose
  // worktreesDir holds the slot. A regression that passes no root (or the wrong one) here would
  // make the reset throw the named failure instead of healing it, bricking every reset caller.
  const root = makeRepo();
  const wt = slotWithUntrackedBuild(root, ".build/sub", 0o555);
  try {
    await resetWorktreeToMain(wt, "main");
    assert.equal(fs.existsSync(path.join(wt, ".build")), false, "the moved dir left the worktree");
    assert.equal(fs.existsSync(path.join(wt, "junk.txt")), false, "the deletable junk was cleaned");
    assertClean(wt);
    const batches = quarantineBatches(root);
    assert.equal(batches.length, 1, "the quarantine batch landed under the owning team root");
    const batch = batches[0];
    assert.ok(batch !== undefined);
    fs.chmodSync(path.join(quarantineDir(root), batch, ".build", "sub"), 0o755); // teardown
    assert.ok(
      fs.existsSync(path.join(quarantineDir(root), batch, ".build", "sub", "a.o")),
      "moved aside whole",
    );
  } finally {
    const sub = path.join(wt, ".build", "sub");
    if (fs.existsSync(sub)) fs.chmodSync(sub, 0o755); // gone when the move succeeded
  }
});

test("parseUncleanablePaths reads git's failed-to-remove reports and ignores the rest", () => {
  const paths = parseUncleanablePaths(
    [
      "warning: failed to remove .build/sub: Permission denied",
      "Removing .build/other",
      "error: failed to delete x/y: Directory not empty",
      "warning: failed to remove .build/sub: Permission denied",
    ].join("\n"),
  );
  assert.deepEqual(paths, [".build/sub", "x/y"], "both wordings read, the rest ignored, duplicates collapsed");
  assert.deepEqual(parseUncleanablePaths("fatal: nothing here"), []);
});
