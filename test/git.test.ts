import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { unquotePorcelainPath } from "../src/git/git-diff.js";
import {
  aheadOfMain,
  commitAll,
  commitMessage,
  commitPathsAndDiscardRest,
  currentBranch,
  deleteRef,
  hasCommits,
  headOf,
  isDirty,
  isGitRepo,
  isMergedInto,
  branchesPhrase,
  listBranches,
  patchId,
  readBranchHead,
  refSha,
  repoToplevel,
  branchExists,
  setRef,
  subjectsBetween,
  targetBranch,
} from "../src/git/git.js";
import { gitCouldNotStart, gitTryStarted, runGit } from "../src/git/git-run.js";
import { ensureWorktree, resetWorktreeToMain } from "../src/git/worktree.js";
import { UNSTARTABLE_GIT_ARG } from "./helpers/git-faults.js";
// The merge-flow git helpers live in merge-git.ts — moved there from merge-to-main.ts (which got
// them from git.ts in the bugfix that completed the half-finished organize run 78 move) once the
// merger and the batch merger started calling them directly.
import {
  MAX_LISTED_HUNKS,
  conflictHunkRanges,
  conflictedFileHunks,
  conflictedFiles,
  continueRebase,
  ffMainTo,
  hasConflictMarkers,
  rebaseOntoMain,
  rebaseOntoMainLeaveConflicts,
} from "../src/merge/merge-git.js";
import { branchName } from "../src/paths.js";
import { pidAlive } from "../src/process/process.js";
import { pathPrepend, pathReplace, writeScript } from "./fakes/fake-commands.js";
import { headSha, mainSha, makeRepo, seedCommit, seedConflict, sh, tmpdir } from "./fixtures/repo-fixtures.js";
import { waitFor } from "./helpers/wait.js";

test("isGitRepo and hasCommits", async () => {
  const repo = makeRepo();
  assert.ok(await isGitRepo(repo));
  assert.ok(await hasCommits(repo));
  const plain = tmpdir();
  assert.ok(!(await isGitRepo(plain)));
});

test("currentBranch reads the HEAD file: symref, detached HEAD, and linked-worktree root", async () => {
  const repo = makeRepo();
  assert.equal(await currentBranch(repo), "main");
  // Detached HEAD stores a bare sha — null, exactly what `git symbolic-ref` reports.
  sh(repo, "git", "checkout", "--detach", "HEAD");
  assert.equal(await currentBranch(repo), null);
  // A linked worktree's root has a `gitdir:` pointer .git — the branch resolves through it.
  const wt = await ensureWorktree(repo, "clean", "main");
  assert.equal(await currentBranch(wt), branchName("clean"));
});

test("an unreadable HEAD file falls back to the spawn instead of throwing", async () => {
  const repo = makeRepo();
  // With the HEAD file gone the fast-path reader cannot answer, so the spawn decides:
  // `git symbolic-ref` fails on the HEAD-less repo and the caller gets the same null the
  // detached case reports — the every-poll branch watch must see "cannot tell", never a
  // thrown read error.
  const head = path.join(repo, ".git", "HEAD");
  const saved = fs.readFileSync(head, "utf8");
  fs.rmSync(head);
  assert.equal(await currentBranch(repo), null);
  fs.writeFileSync(head, saved);
  assert.equal(await currentBranch(repo), "main", "a restored HEAD answers from the file again");

  // The same through a linked worktree: the gitdir its .git pointer names has no HEAD, so
  // the read fails inside the pointed-at directory and the spawn decides there too.
  const wt = await ensureWorktree(repo, "clean", "main");
  const pointer = fs.readFileSync(path.join(wt, ".git"), "utf8").trim();
  const gitdir = path.resolve(wt, pointer.slice("gitdir:".length).trim());
  const wtHead = path.join(gitdir, "HEAD");
  const wtSaved = fs.readFileSync(wtHead, "utf8");
  fs.rmSync(wtHead);
  assert.equal(await currentBranch(wt), null);
  fs.writeFileSync(wtHead, wtSaved);
  assert.equal(await currentBranch(wt), branchName("clean"));
});

test("commitAll stages everything and ffMainTo merges it while root is on main", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "improve", "main");
  fs.writeFileSync(path.join(wt, "new.txt"), "hi\n");
  assert.ok(await isDirty(wt));
  const commit = await commitAll(wt, "tumwater(improve): add new.txt");
  assert.ok(!(await isDirty(wt)));
  assert.equal(await aheadOfMain(wt, "main"), 1);

  assert.ok(await rebaseOntoMain(wt, "main"));
  assert.ok(await ffMainTo(repo, branchName("improve"), "main"));
  assert.equal(await headOf(repo, "main"), commit);
  // The primary checkout's working tree got the file too.
  assert.ok(fs.existsSync(path.join(repo, "new.txt")));
});

test("ffMainTo works via ref push when root is on another branch", async () => {
  const repo = makeRepo();
  sh(repo, "git", "checkout", "-b", "scratch");
  const wt = await ensureWorktree(repo, "improve", "main");
  fs.writeFileSync(path.join(wt, "other.txt"), "x\n");
  const commit = await commitAll(wt, "tumwater(improve): add other.txt");
  assert.ok(await ffMainTo(repo, branchName("improve"), "main"));
  assert.equal(await headOf(repo, "main"), commit);
});

// The merge-ref helpers (merge queue 2/5): refs/tumwater/merge/<role> pins a committed sha
// across the role branch's reset-to-main. setRef/deleteRef/refSha are the pin mechanics;
// isMergedInto tells recovery apart a stale pin from real work.
test("setRef creates and moves a ref; refSha reads it back", async () => {
  const repo = makeRepo();
  sh(repo, "git", "commit", "--allow-empty", "-m", "one");
  const first = headSha(repo);

  assert.equal(await refSha(repo, "refs/tumwater/merge/improve"), null, "absent before creation");
  await setRef(repo, "refs/tumwater/merge/improve", first);
  assert.equal(await refSha(repo, "refs/tumwater/merge/improve"), first);

  sh(repo, "git", "commit", "--allow-empty", "-m", "two");
  const second = headSha(repo);
  await setRef(repo, "refs/tumwater/merge/improve", second);
  assert.equal(await refSha(repo, "refs/tumwater/merge/improve"), second, "re-pinning moves the ref");
});

test("deleteRef removes a ref and is idempotent on an absent one", async () => {
  const repo = makeRepo();
  const sha = headSha(repo);
  await setRef(repo, "refs/tumwater/merge/improve", sha);

  await deleteRef(repo, "refs/tumwater/merge/improve");
  assert.equal(await refSha(repo, "refs/tumwater/merge/improve"), null);
  await assert.doesNotReject(() => deleteRef(repo, "refs/tumwater/merge/improve"));
});

test("isMergedInto is true for ancestors and equality, false otherwise", async () => {
  const repo = makeRepo();
  const base = headSha(repo);
  sh(repo, "git", "commit", "--allow-empty", "-m", "one");
  const one = headSha(repo);

  assert.ok(await isMergedInto(repo, base, "main"), "an ancestor counts as contained");
  assert.ok(await isMergedInto(repo, one, "main"), "the tip itself counts (equality)");

  // A commit on a side branch that main does not hold.
  sh(repo, "git", "checkout", "-b", "side");
  sh(repo, "git", "commit", "--allow-empty", "-m", "side work");
  const side = headSha(repo);
  assert.ok(!(await isMergedInto(repo, side, "main")), "unmerged work is not contained");
});

test("rebaseOntoMain resolves divergence and aborts cleanly on conflict", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "clean", "main");

  // Non-conflicting divergence rebases.
  seedCommit(repo, "main-only.txt", "m\n", "main advance");
  fs.writeFileSync(path.join(wt, "branch-only.txt"), "b\n");
  await commitAll(wt, "branch work");
  assert.ok(await rebaseOntoMain(wt, "main"));
  assert.ok(await ffMainTo(repo, branchName("clean"), "main"));

  // Conflicting divergence aborts and leaves the worktree usable.
  seedConflict(repo, wt);
  assert.ok(!(await rebaseOntoMain(wt, "main")));
  assert.ok(!(await isDirty(wt)));
});

test("rebaseOntoMain keeps the branch's commits when main has not advanced", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "improve", "main");
  fs.writeFileSync(path.join(wt, "new.txt"), "hi\n");
  const commit = await commitAll(wt, "branch work");
  assert.ok(await rebaseOntoMain(wt, "main"));
  // No rewrite: the run's commit hash is preserved (a no-op rebase).
  assert.equal(await headOf(wt, "HEAD"), commit);
});

test("rebaseOntoMainLeaveConflicts leaves markers in place for a resolver", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "clean", "main");

  // Clean divergence reports clean.
  fs.writeFileSync(path.join(wt, "branch-only.txt"), "b\n");
  await commitAll(wt, "branch work");
  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "clean");

  // Conflicting divergence stops mid-rebase with markers in the worktree.
  seedConflict(repo, wt);
  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "conflict");
  const conflicted = fs.readFileSync(path.join(wt, "seed.txt"), "utf8");
  assert.match(conflicted, /<<<<<<< /);
  assert.match(conflicted, />>>>>>> /);

  // A rebase that cannot start (dirty worktree) reports failed and leaves no state.
  await resetWorktreeToMain(wt, "main");
  fs.writeFileSync(path.join(wt, "seed.txt"), "uncommitted edit\n");
  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "failed");
});

test("continueRebase concludes a resolved conflict on top of main", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "clean", "main");

  seedConflict(repo, wt);

  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "conflict");
  fs.writeFileSync(path.join(wt, "seed.txt"), "combined version\n");
  const head = await continueRebase(wt);
  // The branch now sits on top of main with the resolution as its own commit.
  assert.equal(await aheadOfMain(wt, "main"), 1);
  assert.ok(fs.existsSync(path.join(repo, "seed.txt")));
  assert.match(sh(wt, "git", "log", "-1", "--format=%s"), /branch seed edit/);
  // The rebased commit is a plain (non-merge) commit.
  assert.equal(sh(wt, "git", "log", "-1", "--format=%P").split(" ").length, 1);
  assert.ok(await ffMainTo(repo, branchName("clean"), "main"));
  assert.equal(await headOf(repo, "main"), head);
});

test("continueRebase skips a resolution that leaves no unique content", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "clean", "main");

  seedConflict(repo, wt);

  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "conflict");
  // The resolver takes main's side entirely: the replayed commit is now empty and git
  // skips it, finishing the rebase with the branch equal to main.
  fs.writeFileSync(path.join(wt, "seed.txt"), "main version\n");
  await continueRebase(wt);
  assert.equal(await aheadOfMain(wt, "main"), 0);
});

test("hasConflictMarkers detects leftover conflict blocks", () => {
  const dir = tmpdir();
  fs.writeFileSync(
    path.join(dir, "full.txt"),
    "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> main\n",
  );
  // A partial resolution that keeps only the start marker is still unresolved.
  fs.writeFileSync(path.join(dir, "partial.txt"), "<<<<<<< HEAD\nours\n");
  assert.ok(hasConflictMarkers(dir, ["full.txt", "partial.txt"]));
});

test("hasConflictMarkers does not flag setext/RST underlines of seven equals (regression)", () => {
  const dir = tmpdir();
  // A correctly resolved file that keeps a markdown setext heading whose underline is
  // exactly seven '=' — legitimate content, not a conflict separator.
  fs.writeFileSync(path.join(dir, "docs.md"), "History\n=======\n\nFirst entry.\nSecond entry.\n");
  assert.ok(!hasConflictMarkers(dir, ["docs.md"]));
});

test("hasConflictMarkers treats a deleted file as resolved", () => {
  const dir = tmpdir();
  assert.ok(!hasConflictMarkers(dir, ["gone.txt"]));
});

// The conflict prompts name each hunk's 1-based line range so the resolver reads the hunks, not
// the conflicted file from line 1 (2026-10-17..19: 2.0M chars of top-of-PLANS.md reads).
test("conflictHunkRanges gives each hunk's 1-based start and end marker lines", () => {
  const text = [
    "intro", // 1
    "<<<<<<< HEAD", // 2
    "ours", // 3
    "||||||| base", // 4
    "base", // 5
    "=======", // 6
    "theirs", // 7
    ">>>>>>> 1234567 (branch edit)", // 8
    "between", // 9
    "```", // 10: a markdown code fence does not hide a hunk
    "<<<<<<< HEAD", // 11
    "=======", // 12
    "x", // 13
    ">>>>>>> main", // 14
    "```", // 15
    "",
  ].join("\n");
  assert.deepEqual(conflictHunkRanges(text), [
    { start: 2, end: 8 },
    { start: 11, end: 14 },
  ]);
});

test("conflictHunkRanges uses the marker check's own definition of a marker", () => {
  // A setext underline of seven `=` and eight-character runs are content, CRLF lines still
  // count, and a stray end marker outside a hunk opens nothing.
  const text = "Title\r\n=======\r\n>>>>>>> stray\r\n<<<<<<<<\r\n<<<<<<<\r\nours\r\n>>>>>>>\r\n";
  assert.deepEqual(conflictHunkRanges(text), [{ start: 5, end: 7 }]);
  assert.deepEqual(conflictHunkRanges("no markers\n"), []);
});

test("conflictHunkRanges runs an unterminated hunk to the last line", () => {
  assert.deepEqual(conflictHunkRanges("a\n<<<<<<< HEAD\nours\nlast\n"), [{ start: 2, end: 4 }]);
  assert.deepEqual(conflictHunkRanges("a\n<<<<<<< HEAD\nours"), [{ start: 2, end: 3 }]);
});

test("conflictedFileHunks caps each file's list and names no hunks in a gone or binary file", () => {
  const dir = tmpdir();
  const hunk = "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> main\n";
  fs.writeFileSync(path.join(dir, "many.ts"), hunk.repeat(MAX_LISTED_HUNKS + 3));
  fs.writeFileSync(path.join(dir, "blob.bin"), `\0${hunk}`);
  const [many, gone, blob] = conflictedFileHunks(dir, ["many.ts", "gone.txt", "blob.bin"]);
  assert.equal(many!.path, "many.ts");
  assert.equal(many!.hunks.length, MAX_LISTED_HUNKS);
  assert.deepEqual(many!.hunks.slice(0, 2), [
    { start: 1, end: 5 },
    { start: 6, end: 10 },
  ]);
  assert.equal(many!.more, 3, "the hunks past the cap are counted, not listed");
  assert.deepEqual(gone, { path: "gone.txt", hunks: [], more: 0 });
  assert.deepEqual(blob, { path: "blob.bin", hunks: [], more: 0 });
});

// A non-ASCII conflicted filename arrives C-quoted from `git diff --name-only` (core.quotePath
// is on by default). Undecoded it does not exist on disk, so hasConflictMarkers could never
// read the file — an unresolved conflict in such a file passed the marker check and
// continueRebase committed its markers to main.
test("conflictedFiles decodes C-quoted paths for non-ASCII filenames", async () => {
  const repo = makeRepo();
  seedCommit(repo, "h\u00e9llo.ts", "base\n", "seed non-ascii file");
  const wt = await ensureWorktree(repo, "clean", "main");

  seedConflict(repo, wt, "h\u00e9llo.ts", "main edit", "branch edit");

  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "conflict");
  const files = await conflictedFiles(wt);
  // The decoded name is the real path on disk — not git's C-quoted form.
  assert.deepEqual(files, ["h\u00e9llo.ts"]);
  assert.ok(fs.existsSync(path.join(wt, files[0] ?? "")));
  // And the marker check can actually read it: an unresolved conflict is detected.
  assert.ok(hasConflictMarkers(wt, files));
  await resetWorktreeToMain(wt, "main");
});

// git C-quotes a path with a quote, tab, newline, carriage return, or backslash and escapes
// each as \", \t, \n, \r, \\ — the escapes a real filename is most likely to need, and the
// ones an operator notices when conflictedFiles hands a mangled path back to the conflict
// resolver. The BEL/BS/FF/VT test above covers the rare control bytes; this one drives the
// common escapes through git's own output rather than hand-built strings.
test("conflictedFiles decodes C-quoted quote/tab/newline/CR/backslash filenames", async () => {
  const name = 'we"ird\tna\nnd\r\\me.md';
  const repo = makeRepo();
  seedCommit(repo, name, "base\n", "seed special-char file");
  const wt = await ensureWorktree(repo, "clean", "main");

  seedConflict(repo, wt, name, "main edit", "branch edit");

  assert.equal(await rebaseOntoMainLeaveConflicts(wt, "main"), "conflict");
  const files = await conflictedFiles(wt);
  // Every escape decodes back to the byte in the real filename, so the path exists on disk.
  assert.deepEqual(files, [name]);
  assert.ok(fs.existsSync(path.join(wt, files[0] ?? "")));
  assert.ok(hasConflictMarkers(wt, files), "the marker check can read the decoded path");
  await resetWorktreeToMain(wt, "main");

  // The mapping itself, spelled out so a regression names the exact escape it broke.
  assert.equal(unquotePorcelainPath('"a\\nb"'), "a\nb");
  assert.equal(unquotePorcelainPath('"a\\tb"'), "a\tb");
  assert.equal(unquotePorcelainPath('"a\\rb"'), "a\rb");
  assert.equal(unquotePorcelainPath('"a\\\\b"'), "a\\b");
  assert.equal(unquotePorcelainPath('"a\\"b"'), 'a"b');
});

test("readBranchHead matches git rev-parse across loose and packed refs", () => {
  const repo = makeRepo();
  // Fresh init keeps the branch as a loose ref.
  let head = mainSha(repo);
  assert.equal(readBranchHead(repo, "main"), head);

  // pack-refs moves main into packed-refs and deletes the loose file.
  sh(repo, "git", "pack-refs", "--all");
  assert.ok(!fs.existsSync(path.join(repo, ".git", "refs", "heads", "main")));
  assert.equal(readBranchHead(repo, "main"), head);

  // A new commit re-loosens the ref while packed-refs keeps the stale entry — loose wins.
  seedCommit(repo, "b.txt", "b\n", "second");
  head = mainSha(repo);
  assert.equal(readBranchHead(repo, "nope"), null); // unknown branch: null, not the stale sha
  assert.equal(readBranchHead(repo, "main"), head);
});

// --- commitPathsAndDiscardRest: the refusal path's commit (src/verdict/refusal.ts) ---
// A refusing run's files arrive already decoded by changedFiles (test/git-diff.test.ts);
// these tests pin the staging half: commit only the classified paths, discard the rest.

test("commitPathsAndDiscardRest returns null without side effects when nothing is stageable", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "note.md"), "n\n"); // untracked, not in the pathspec

  assert.equal(await commitPathsAndDiscardRest(repo, "m", []), null);
  assert.equal(await commitPathsAndDiscardRest(repo, "m", ["missing.md"]), null);
  // The early return must not discard anything: the caller decides what to do with the rest.
  assert.ok(fs.existsSync(path.join(repo, "note.md")), "untracked work survives a null result");
  assert.equal(await headOf(repo, "HEAD"), await headOf(repo, "main"), "no commit was made");
});

test("commitPathsAndDiscardRest returns null when the paths hold no changes", async () => {
  const repo = makeRepo();
  // seed.txt is tracked and untouched: `git add` succeeds but stages nothing.
  assert.equal(await commitPathsAndDiscardRest(repo, "m", ["seed.txt"]), null);
});

test("commitPathsAndDiscardRest commits only the given paths and discards every other change", async () => {
  const repo = makeRepo();
  seedCommit(repo, "notes.md", "old\n", "second");

  // A refusing run's leftovers: the objection note (md), a half-done code edit, and junk.
  fs.writeFileSync(path.join(repo, "notes.md"), "objection\n");
  fs.writeFileSync(path.join(repo, "seed.txt"), "tampered\n");
  fs.writeFileSync(path.join(repo, "junk.txt"), "half-done\n");

  const head = await commitPathsAndDiscardRest(repo, "tumwater(coverage): refuse — test", ["notes.md"]);
  assert.ok(head && /^[0-9a-f]{40}$/.test(head));
  assert.equal(await headOf(repo, "HEAD"), head);
  assert.match(sh(repo, "git", "log", "-1", "--format=%s"), /refuse — test/);

  // The note was committed with its new content…
  assert.equal(fs.readFileSync(path.join(repo, "notes.md"), "utf8"), "objection\n");
  // …and everything else was discarded: tracked edit reverted, untracked junk cleaned.
  assert.equal(fs.readFileSync(path.join(repo, "seed.txt"), "utf8"), "seed\n");
  assert.ok(!fs.existsSync(path.join(repo, "junk.txt")));
  assert.ok(!(await isDirty(repo)), "worktree is clean after the discard");
  // The test runs in a checkout that IS on main, so the note commit becomes main's new tip.
  assert.equal(await headOf(repo, "main"), head);
});

test("readBranchHead returns null for missing refs, bad content, and non-repos", () => {
  const repo = makeRepo();
  assert.equal(readBranchHead(repo, "nope"), null); // branch does not exist
  assert.equal(readBranchHead(tmpdir(), "main"), null); // no .git at all

  // Malformed loose content with no packed fallback: reject rather than return garbage.
  const loose = path.join(repo, ".git", "refs", "heads", "main");
  fs.writeFileSync(loose, "not-a-sha\n");
  assert.equal(readBranchHead(repo, "main"), null);

  // A worktree-pointer .git file is not a gitdir: the spawn fallback handles those.
  const wt = tmpdir();
  fs.writeFileSync(path.join(wt, ".git"), `gitdir: ${path.join(repo, ".git", "worktrees", "x")}\n`);
  assert.equal(readBranchHead(wt, "main"), null);
});

// --- runGit's error contract: a GitError must always say why when there is a why to say ---
// These messages surface verbatim as a role's lastError on the dashboards (src/runner/runner-run.ts
// records errorMessage(err) for any run failure), so an unexplained "failed (ENOENT): " tail is
// what an operator actually reads.

test("runGit names the spawn failure when git cannot be started (empty stderr)", async () => {
  const repo = makeRepo();
  // A PATH holding no git: execFile then fails with code "ENOENT" and an EMPTY stderr —
  // pre-fix, `e.stderr ?? String(err)` kept the empty string and the message ended in ": ".
  const restorePath = pathReplace(tmpdir("no-git-"));
  try {
    await assert.rejects(
      runGit(repo, ["status"]),
      (err: unknown) =>
        err instanceof Error &&
        err.message === `git status failed (ENOENT): spawn git ENOENT`,
    );
  } finally {
    restorePath();
  }
});

test("runGit reports a silent nonzero exit by its code alone, with no dangling colon", async () => {
  const repo = makeRepo();
  fs.writeFileSync(path.join(repo, "seed.txt"), "edited\n"); // unstaged change → diff --quiet exits 1 silently
  await assert.rejects(
    runGit(repo, ["diff", "--quiet"]),
    (err: unknown) => err instanceof Error && err.message === `git diff --quiet failed (1)`,
  );
});

test("runGit quotes a whitespace-bearing argv value so the failing command reads unambiguously", async () => {
  // One seed commit, a clean tree: `git commit -m "some message"` has nothing to commit and
  // exits nonzero — the same failure a multi-word commit message surfaces on a dirty state.
  const repo = makeRepo();
  await assert.rejects(
    runGit(repo, ["commit", "-m", "some message"]),
    (err: unknown) =>
      err instanceof Error &&
      err.message.includes('git commit -m "some message" failed') &&
      !err.message.includes("git commit -m some message failed"),
  );
});

test("runGit keeps git's stderr on a noisy nonzero exit (format unchanged)", async () => {
  const repo = makeRepo();
  await assert.rejects(
    runGit(repo, ["rev-parse", "--verify", "no-such-ref"]),
    (err: unknown) =>
      err instanceof Error && err.message.startsWith("git rev-parse --verify no-such-ref failed (128): fatal: "),
  );
});

test("runGit times out a hung git and names the deadline instead of stalling forever", async () => {
  const dir = tmpdir("hung-git-");
  // `exec` so the sourced shim becomes the sleeper: our SIGTERM reaches it directly, leaving
  // no orphaned child behind to keep the suite alive.
  writeScript(path.join(dir, "git"), "exec sleep 30");
  const restorePath = pathPrepend(dir);
  try {
    await assert.rejects(
      runGit(dir, ["status"], undefined, 200),
      (err: unknown) =>
        err instanceof Error && err.message === "git status failed: timed out after 200ms",
    );
  } finally {
    restorePath();
  }
});

test("runGit SIGKILLs a git that ignores SIGTERM, taking its grandchild with it", async () => {
  const dir = tmpdir("stubborn-git-");
  const pidFile = path.join(dir, "grand.pid");
  // The fake git spawns a grandchild, records its pid, then ignores SIGTERM and waits. The shim and
  // the grandchild both inherit SIG_IGN, so only the group-wide SIGKILL ends them; the call must
  // settle at deadline + grace, not wait out the sleeps. This pins the detached process group: if
  // the child were not its own group leader (execFile drops `detached`), the negative-pid kill
  // would fall back to the direct child alone and orphan the grandchild. The 0.7s pause stands in
  // for a loaded host starting the shim slowly: the 2s deadline must leave the script time to
  // record the pid before the group kill arrives.
  writeScript(path.join(dir, "git"), `trap '' TERM\nsleep 0.7\nsleep 30 &\necho $! > "${pidFile}"\nwait`);
  const restorePath = pathPrepend(dir);
  const started = Date.now();
  let grand: number | undefined;
  try {
    await assert.rejects(
      runGit(dir, ["status"], undefined, 2_000, 300),
      (err: unknown) =>
        err instanceof Error && err.message === "git status failed: timed out after 2000ms",
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 5_000, `settled in ${elapsed}ms, not after the 30s sleeps`); // timing-bound-ok: boundedness contract — the 2 s deadline + grace settles far under this
    assert.ok(fs.existsSync(pidFile), "the fake git wrote grand.pid before the group kill (start race)");
    grand = Number(fs.readFileSync(pidFile, "utf8").trim());
    assert.ok(Number.isInteger(grand) && grand > 0, `recorded grandchild pid: ${grand}`);
    // The grandchild must not outlive its group: a single-PID teardown would orphan it.
    await waitFor(() => grand !== undefined && !pidAlive(grand), "the grandchild to die with its group", 2_000);
  } finally {
    restorePath();
    if (grand !== undefined && pidAlive(grand)) {
      try {
        process.kill(grand, "SIGKILL");
      } catch {
        // Already gone.
      }
    }
  }
});

test("runGit SIGKILLs a git that floods stdout past the buffer cap and reports the overflow", async () => {
  const dir = tmpdir("flood-git-");
  // A fake git writing well past EXEC_MAX_BUFFER (32 MiB) to stdout: execGitBounded must kill
  // the whole group and fail with the named overflow instead of accumulating an unbounded diff.
  writeScript(path.join(dir, "git"), "yes A | head -c 40000000");
  const restorePath = pathPrepend(dir);
  try {
    await assert.rejects(
      runGit(dir, ["status"]),
      (err: unknown) =>
        err instanceof Error &&
        (err as { code?: unknown }).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" &&
        err.message ===
          "git status failed (ERR_CHILD_PROCESS_STDIO_MAXBUFFER): stdout maxBuffer length exceeded",
    );
  } finally {
    restorePath();
  }
});

test("runGit SIGKILLs a git that floods stderr past the buffer cap and reports the overflow", async () => {
  const dir = tmpdir("flood-stderr-git-");
  // The stderr handler has its own cap: the accumulated stderr rides along as the GitError's
  // detail (it is not empty, so runGit keeps it rather than the fallback message), but the
  // code and the prefixed message still name the overflow.
  writeScript(path.join(dir, "git"), "yes A | head -c 40000000 1>&2");
  const restorePath = pathPrepend(dir);
  try {
    await assert.rejects(runGit(dir, ["status"]), (err: unknown) => {
      return (
        err instanceof Error &&
        (err as { code?: unknown }).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" &&
        err.message.startsWith("git status failed (ERR_CHILD_PROCESS_STDIO_MAXBUFFER): ")
      );
    });
  } finally {
    restorePath();
  }
});

test("runGit reassembles a UTF-8 character split across two output chunks", async () => {
  const dir = tmpdir("split-utf8-git-");
  // The euro sign is the bytes 342 202 254; the pause makes the first two arrive alone.
  writeScript(path.join(dir, "git"), String.raw`printf '\342\202'
sleep 0.2
printf '\254\n'`);
  const restorePath = pathPrepend(dir);
  try {
    assert.equal(await runGit(dir, ["status"]), "€");
  } finally {
    restorePath();
  }
});

test("runGit's extraEnv adds to the inherited environment rather than replacing it", async () => {
  const dir = tmpdir("extra-env-git-");
  writeScript(path.join(dir, "git"), `printf '%s|%s' "$TUMWATER_GIT_RUN_PROBE" "$PATH"`);
  const restorePath = pathPrepend(dir);
  try {
    const out = await runGit(dir, ["status"], { TUMWATER_GIT_RUN_PROBE: "set" });
    assert.equal(out, `set|${process.env.PATH}`);
  } finally {
    restorePath();
  }
});

test("subjectsBetween lists main's subjects since a head, newest first; null for an unknown base", async () => {
  const repo = makeRepo(); // one seed commit on main
  const base = await headOf(repo, "main");
  seedCommit(repo, "a.txt", "1\n", "tumwater(feature): a");
  seedCommit(repo, "b.txt", "2\n", "tumwater(readme): b");
  seedCommit(repo, "c.txt", "3\n", "human commit c");
  assert.deepEqual(await subjectsBetween(repo, base, "main"), [
    "human commit c",
    "tumwater(readme): b",
    "tumwater(feature): a",
  ]);
  // Nothing merged since the tip → empty, not null.
  const tip = await headOf(repo, "main");
  assert.deepEqual(await subjectsBetween(repo, tip, "main"), []);
  // An unresolvable base yields null so callers fall back conservatively.
  assert.equal(
    await subjectsBetween(repo, "0000000000000000000000000000000000000000", "main"),
    null,
  );
});

// --- patchId (land-queue speed 2a: approvals keyed by the diff, not the sha) ---

/** A repo whose `side` branch edits line 6 of a ten-line file on top of main, checked out on
 * `side`. Returns the side head. */
function patchFixture(): { repo: string; side: string } {
  const repo = makeRepo();
  const lines = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`);
  seedCommit(repo, "a.txt", lines.join("\n") + "\n", "ten lines");
  sh(repo, "git", "checkout", "-q", "-b", "side");
  fs.writeFileSync(path.join(repo, "a.txt"), lines.map((l, i) => (i === 5 ? "changed" : l)).join("\n") + "\n");
  sh(repo, "git", "commit", "-am", "side change");
  return { repo, side: headSha(repo) };
}

/** Advance main by one commit that rewrites a.txt with `edit`, then return to `side`. */
function advanceMain(repo: string, edit: (text: string) => string): void {
  sh(repo, "git", "checkout", "-q", "main");
  const file = path.join(repo, "a.txt");
  fs.writeFileSync(file, edit(fs.readFileSync(file, "utf8")));
  sh(repo, "git", "commit", "-am", "main moves");
  sh(repo, "git", "checkout", "-q", "side");
}

test("patchId is the same for one diff at two shas: a clean rebase onto a moved main keeps it", async () => {
  const { repo, side } = patchFixture();
  const before = await patchId(repo, "main", side);
  assert.match(before ?? "", /^[0-9a-f]{40,64}$/);
  // Main grows above the hunk, outside its context: every line number shifts, the patch does not.
  advanceMain(repo, (t) => "new top 1\nnew top 2\n" + t);
  // The old head, against the moved main, still reads its own change (the merge-base range).
  assert.equal(await patchId(repo, "main", side), before);
  sh(repo, "git", "rebase", "-q", "main");
  const rebased = headSha(repo);
  assert.notEqual(rebased, side, "the rebase rewrote the sha");
  assert.equal(await patchId(repo, "main", rebased), before, "same diff, same patch-id");
});

test("patchId differs when the change's own lines differ, whitespace alone included; context does not count", async () => {
  const { repo, side } = patchFixture();
  const before = await patchId(repo, "main", side);
  // Main edits a line next to the hunk (context under -U3, not under -U0): the patch is the same.
  advanceMain(repo, (t) => t.replace("line 4\n", "line four\n"));
  sh(repo, "git", "rebase", "-q", "main");
  assert.equal(await patchId(repo, "main", "HEAD"), before, "context is not part of the id");
  // Amending the change's own line is a different patch.
  fs.writeFileSync(path.join(repo, "a.txt"), fs.readFileSync(path.join(repo, "a.txt"), "utf8").replace("changed\n", "changed again\n"));
  sh(repo, "git", "commit", "-a", "--amend", "--no-edit");
  assert.notEqual(await patchId(repo, "main", "HEAD"), before);

  // A whitespace-only difference in the added line is a different patch too (`--stable` would
  // strip it and match).
  const other = patchFixture();
  const base = await patchId(other.repo, "main", other.side);
  const file = path.join(other.repo, "a.txt");
  sh(other.repo, "git", "reset", "--hard", "main");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("line 6\n", "changed  \n"));
  sh(other.repo, "git", "commit", "-am", "side change, trailing spaces");
  assert.notEqual(await patchId(other.repo, "main", "HEAD"), base);
});

test("patchId is null, never a throw, when there is nothing to identify or git fails", async () => {
  const { repo, side } = patchFixture();
  assert.equal(await patchId(repo, "main", "main"), null, "an empty diff has no patch");
  assert.equal(await patchId(repo, "main", "0".repeat(40)), null, "an unknown head");
  assert.equal(await patchId(tmpdir(), "main", side), null, "not a repository");

  // `git patch-id` itself failing (a git too old for --verbatim, say): a shim git on PATH
  // passes everything through to the real one except patch-id, which dies.
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const bin = tmpdir();
  writeScript(
    path.join(bin, "git"),
    `if [ "$1" = patch-id ]; then echo 'unknown option' >&2; exit 129; fi\nexec '${realGit}' "$@"`,
  );
  const restore = pathPrepend(bin);
  try {
    assert.equal(await patchId(repo, "main", side), null, "a failed patch-id");
  } finally {
    restore();
  }
});

// --- repoToplevel / branchExists / listBranches (portability 2/7) ---

test("repoToplevel resolves the repo root from any subdirectory, and null outside a repo", async () => {
  const repo = makeRepo();
  const sub = path.join(repo, "src", "deep");
  fs.mkdirSync(sub, { recursive: true });
  // git resolves symlinks (macOS /var → /private/var), so compare real paths.
  assert.equal(await repoToplevel(sub), fs.realpathSync(repo), "a subdirectory resolves to the toplevel");
  assert.equal(await repoToplevel(repo), fs.realpathSync(repo));
  assert.equal(await repoToplevel(tmpdir()), null, "not a repository → null");
});

test("branchExists and listBranches answer from the refs, not the checkout", async () => {
  const repo = makeRepo();
  sh(repo, "git", "branch", "side");
  assert.equal(await branchExists(repo, "main"), true);
  assert.equal(await branchExists(repo, "side"), true);
  assert.equal(await branchExists(repo, "nope"), false);
  assert.deepEqual((await listBranches(repo)).sort(), ["main", "side"]);
  // An empty repo (no commits) still lists nothing without throwing.
  const empty = tmpdir();
  sh(empty, "git", "init", "-b", "main");
  assert.deepEqual(await listBranches(empty), []);
});

test('branchesPhrase is the comma-joined list a failed branch lookup names, "none" when bare', async () => {
  const bare = tmpdir();
  sh(bare, "git", "init", "-b", "main");
  assert.equal(await branchesPhrase(bare), "none", "no branches yet → the literal none");
  const repo = makeRepo();
  sh(repo, "git", "branch", "side");
  assert.equal(await branchesPhrase(repo), "main, side");
});

test("targetBranch applies the shared read-only precedence: baseBranch, checkout, main", () => {
  assert.equal(targetBranch("trunk", "feature"), "trunk", "a configured baseBranch wins");
  assert.equal(targetBranch(undefined, "feature"), "feature", "else the checked-out branch");
  assert.equal(targetBranch(undefined, null), "main", "detached HEAD degrades to the literal main");
  assert.equal(targetBranch(undefined, undefined), "main", "an unreadable HEAD degrades too");
});

test("commitMessage returns the full message and null for an unknown sha", async () => {
  const repo = makeRepo();
  const wt = await ensureWorktree(repo, "improve", "main");
  fs.writeFileSync(path.join(wt, "x.txt"), "x\n");
  const sha = await commitAll(wt, "subject line\n\nWHY: it matters\n");
  // git's %B drops the commit message's trailing newline when it prints it.
  assert.equal(await commitMessage(wt, sha), "subject line\n\nWHY: it matters");
  assert.equal(await commitMessage(wt, "0123456789abcdef0123456789abcdef01234567"), null);
});

test("gitCouldNotStart is true for a git that never ran and false for git's own failure", async () => {
  const repo = makeRepo();
  const failure = async (cwd: string, args: string[]): Promise<unknown> => runGit(cwd, args).then(() => undefined, (e: unknown) => e);
  // A cwd that does not exist fails the spawn itself, as a full process table (EAGAIN) does.
  assert.equal(gitCouldNotStart(await failure(path.join(repo, "gone"), ["status"])), true);
  assert.equal(gitCouldNotStart(await failure(repo, ["rev-parse", "--verify", "no-such-ref"])), false);
  assert.equal(gitCouldNotStart(new Error("not a git error")), false);
});

test("gitTryStarted is null when git ran and failed, and throws when git could not start", async () => {
  const repo = makeRepo();
  assert.equal(await gitTryStarted(repo, "rev-parse", "--verify", "HEAD"), headSha(repo));
  assert.equal(await gitTryStarted(repo, "rev-parse", "--verify", "no-such-ref"), null);
  await assert.rejects(gitTryStarted(repo, "rev-parse", "--verify", UNSTARTABLE_GIT_ARG), (err) => gitCouldNotStart(err));
});
