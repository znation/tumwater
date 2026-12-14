import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { collectChangeOverlaps, collectTeamChanges, collectRoleChange, collectRoleChanges, normalizeDiffPath, parseLog } from "../src/change/change-data.js";
import { execFileSync } from "node:child_process";
import { loadConfig } from "../src/config/config.js";
import { initProject } from "../src/init/init.js";
import { ensureDetachedWorktree, ensureWorktree } from "../src/git/worktree.js";
import { slotWorktreePath, slotsStatePath } from "../src/paths.js";
import { writeSlotsState } from "../src/git/slots-state.js";
import { commitIn, headSha, makeRepo, sh, writeConfig } from "./fixtures/repo-fixtures.js";
import { writeFileDeep } from "./helpers/write-file-deep.js";
import { dropLooseObject } from "./helpers/git-faults.js";

// `tumwater diff`'s collector (src/change/change-data.ts), called directly: the cli-diff tests
// reach
// it through child-process CLI runs, whose coverage node --test never sees, and the collector
// edges they do not exercise at all — a configured base branch that does not exist, a branch
// that is fully merged while the worktree stays dirty, and a commit with an empty subject —
// had no test anywhere before this file. (test/change-render.test.ts pins the renderer beside
// the collector's absent-worktree and truncation paths; this file is the collector's
// remaining half.)

test("an empty role list still resolves the shared main branch", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data empty roster");
  const cfg = loadConfig(repo);
  cfg.baseBranch = "ghost";
  writeConfig(repo, cfg);
  const view = await collectRoleChanges(repo, []);
  assert.equal(view.mainBranch, "ghost");
  assert.deepEqual(view.roles, []);
});

test("a configured base branch that does not exist degrades to no-base", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data no-base");
  const cfg = loadConfig(repo);
  cfg.baseBranch = "ghost";
  writeConfig(repo, cfg);
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "no-base");
  assert.equal(view.mainBranch, "ghost");
  assert.equal(view.ahead, 0);
  assert.deepEqual(view.commits, []);
  assert.deepEqual(view.dirtyFiles, []);
  assert.equal(view.diff, "");
  assert.equal(view.uncommittedDiff, "");

  // The team view degrades the same way, per role, and takes its baseline from the entries.
  const team = await collectTeamChanges(repo);
  assert.equal(team.mainBranch, "ghost");
  assert.ok(team.roles.length > 0, "every known role gets an entry");
  assert.ok(team.roles.every((r) => r.state === "no-base"));
});

test("a fully merged branch with a dirty worktree shows only the uncommitted half", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data merged but dirty");
  fs.writeFileSync(path.join(repo, "notes.txt"), "seeded\n");
  commitIn(repo, "seed notes.txt");
  const wt = await ensureWorktree(repo, "feature", "main");
  // No commits ahead: the tracked edit is the only pending change, so the ahead-of-main
  // patch stays "" while the uncommitted half carries it.
  fs.appendFileSync(path.join(wt, "notes.txt"), "uncommitted work\n");
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "ready");
  assert.equal(view.ahead, 0);
  assert.deepEqual(view.commits, []);
  assert.equal(view.diff, "");
  assert.deepEqual(view.dirtyFiles, ["notes.txt"]);
  assert.match(view.uncommittedDiff, /notes\.txt/);
});

test("the change views still answer when git cannot diff a role's branch", async () => {
  // aheadOfMainFiles and aheadOfMainDiff throw for the merge gate's sake; a view catches them.
  const repo = makeRepo();
  await initProject(repo, "change-data unreadable diff");
  const wt = await ensureWorktree(repo, "feature", "main");
  writeFileDeep(path.join(wt, "sub", "new.ts"), "export const added = 1;\n");
  commitIn(wt, "branch change");
  dropLooseObject(wt, "HEAD:sub");
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "ready");
  assert.equal(view.ahead, 1);
  assert.equal(view.diff, "");
  assert.equal((await collectChangeOverlaps(repo)).state, "ready");
});

test("a commit with an empty message parses to a sha with an empty subject", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data empty subject");
  const wt = await ensureWorktree(repo, "feature", "main");
  sh(wt, "git", "commit", "--allow-empty", "--allow-empty-message", "-m", "");
  sh(wt, "git", "commit", "--allow-empty", "-m", "a real subject");
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "ready");
  assert.equal(view.ahead, 2);
  // Newest first: the subjectful commit leads, the empty-subject one follows with its sha
  // intact and nothing to say — an empty message must not crash the parse or shift the order.
  assert.equal(view.commits[0]?.subject, "a real subject");
  assert.equal(view.commits[1]?.subject, "");
  assert.match(view.commits[1]?.sha ?? "", /^[0-9a-f]+$/);
});

test("a slot leased for a role's run serves its change to the diff reader", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data slot lease");
  // The role's legacy worktree stays at main; its only work lives in the detached pool slot,
  // the way a role run holds it. The reader must read the slot, not the stale legacy worktree.
  const legacy = await ensureWorktree(repo, "feature", "main");
  const slot = slotWorktreePath(repo, 1);
  await ensureDetachedWorktree(repo, slot, "main");
  fs.writeFileSync(path.join(slot, "feature.md"), "work\n");
  commitIn(slot, "feature work");
  writeSlotsState(repo, {
    slots: [
      {
        dir: slot,
        lease: { role: "feature", purpose: "run", since: Date.now(), pid: process.pid },
        pinnedFor: null,
        lastRole: null,
        lastReleasedAt: null,
      },
    ],
  });

  // The legacy checkout still points at main, so only the resolver can yield the slot's work.
  assert.equal(headSha(legacy), sh(repo, "git", "rev-parse", "main"));
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "ready");
  assert.equal(view.ahead, 1);
  assert.deepEqual(
    view.commits.map((c) => c.subject),
    ["feature work"],
    "the slot's ahead-of-main commit is read",
  );
});

test("a malformed slots.json degrades to no pooled slot instead of crashing the reader", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data malformed slots");
  const legacy = await ensureWorktree(repo, "feature", "main");
  // A stray null in the persisted pool (a hand edit, an older writer): every reader of
  // slots.json — `tumwater diff`, the dashboard, retire — must degrade, not throw.
  writeFileDeep(slotsStatePath(repo), JSON.stringify({ slots: [null] }));
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "ready", "the legacy worktree still answers");
  assert.equal(view.ahead, 0);
  // The team-wide reader (the dashboard's /api/diff) survives the same file.
  const team = await collectTeamChanges(repo);
  assert.ok(team.roles.some((r) => r.role === "feature"));
  // The raw legacy path still resolves past the corrupt pool.
  assert.ok(fs.existsSync(legacy));
});

test("the team view keeps the counts and drops the patch fields", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data team view");
  fs.writeFileSync(path.join(repo, "notes.txt"), "seeded\n");
  commitIn(repo, "seed notes.txt");
  const wt = await ensureWorktree(repo, "feature", "main");
  fs.writeFileSync(path.join(wt, "feature.md"), "work\n");
  commitIn(wt, "feature work");
  fs.appendFileSync(path.join(wt, "notes.txt"), "uncommitted\n");

  const team = await collectTeamChanges(repo);
  assert.equal(team.mainBranch, "main");
  const feature = team.roles.find((r) => r.role === "feature");
  assert.ok(feature, "the holding role appears");
  assert.equal(feature.state, "ready");
  assert.equal(feature.ahead, 1);
  assert.deepEqual(feature.commits.map((c) => c.subject), ["feature work"]);
  assert.deepEqual(feature.dirtyFiles, ["notes.txt"]);
  assert.ok(!("diff" in feature) && !("uncommittedDiff" in feature), "the patch halves never ride the team view");
});

test("a branch whose base lags main reports behind beside ahead, in both views", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data behind");
  const wt = await ensureWorktree(repo, "feature", "main");
  fs.writeFileSync(path.join(wt, "feature.md"), "work\n");
  commitIn(wt, "feature work");
  fs.writeFileSync(path.join(repo, "later.txt"), "1\n");
  commitIn(repo, "main moves on");
  fs.writeFileSync(path.join(repo, "later.txt"), "2\n");
  commitIn(repo, "main moves again");

  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.ahead, 1);
  assert.equal(view.behind, 2);
  const team = await collectTeamChanges(repo);
  const feature = team.roles.find((r) => r.role === "feature");
  assert.equal(feature?.behind, 2);
  assert.equal(team.roles.find((r) => r.state === "absent")?.behind ?? 0, 0);
});

// `normalizeDiffPath` (src/change/change-data.ts) is the shared path-traversal boundary both
// user-facing `--path` / `?path=` scopes route through: `diff --path` (diffPathArg fails on null)
// and the dashboard `GET /api/diff?path=` (handleDiff) refuse an argument it turns into null, so
// a guard that stopped refusing `..`/absolute would let either climb out of the intended scope.
// It is pure string logic (two replaces plus ===/isAbsolute and split/includes), so each accept
// and refuse branch is pinned with a single literal — no repo, fs, git or clock needed.
test("normalizeDiffPath accepts a plain and a nested relative path, returned as-is", () => {
  assert.equal(normalizeDiffPath("src/cli.ts"), "src/cli.ts");
  assert.equal(normalizeDiffPath("a/b"), "a/b");
});

test("normalizeDiffPath strips leading ./ pieces before the refusal checks run", () => {
  assert.equal(normalizeDiffPath("./src/x.ts"), "src/x.ts");
  assert.equal(normalizeDiffPath("././x"), "x");
});

test("normalizeDiffPath strips a trailing / so it is not mistaken for a segment", () => {
  assert.equal(normalizeDiffPath("src/"), "src");
  assert.equal(normalizeDiffPath("src/x/"), "src/x");
});

test("normalizeDiffPath returns null when there is nothing to scope to", () => {
  assert.equal(normalizeDiffPath(""), null);
  assert.equal(normalizeDiffPath("./"), null); // ./ collapses to the empty form
  assert.equal(normalizeDiffPath("."), null); // a lone dot names the current dir, not a scope
});

test("normalizeDiffPath refuses any .. segment rather than normalising it away", () => {
  assert.equal(normalizeDiffPath(".."), null);
  assert.equal(normalizeDiffPath("src/../secrets"), null);
  assert.equal(normalizeDiffPath("src/.."), null);
});

test("normalizeDiffPath refuses an absolute path", () => {
  assert.equal(normalizeDiffPath("/etc/passwd"), null);
});

test("a role's unmerged commit carries a committedAt close to its committer time", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data committedAt");
  const wt = await ensureWorktree(repo, "feature", "main");
  const twoHoursAgo = Date.now() - 2 * 3600 * 1000;
  fs.writeFileSync(path.join(wt, "w.md"), "w\n");
  execFileSync("git", ["add", "-A"], { cwd: wt });
  execFileSync("git", ["commit", "-m", "work"], {
    cwd: wt,
    env: { ...process.env, GIT_COMMITTER_DATE: new Date(twoHoursAgo).toISOString() },
  });
  const view = await collectRoleChange(repo, "feature");
  assert.equal(view.state, "ready");
  assert.equal(view.commits.length, 1);
  assert.ok(Math.abs((view.commits[0]?.committedAt ?? 0) - twoHoursAgo) < 5000, "committedAt tracks the commit time");
});

test("an untracked file both roles hold overlaps even when one role's parent directory is wholly untracked", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data overlap untracked dir");
  // feature's worktree: docs/ holds a tracked file, so its untracked docs/only-f2.md is listed
  // individually by git status.
  const fw = await ensureWorktree(repo, "feature", "main");
  writeFileDeep(path.join(fw, "docs", "notes.md"), "tracked doc\n");
  commitIn(fw, "seed docs/notes.md");
  writeFileDeep(path.join(fw, "docs", "only-f2.md"), "shared untracked\n");
  // bugfix's worktree: docs/ is wholly untracked, so git status collapses it to `docs/`.
  const bw = await ensureWorktree(repo, "bugfix", "main");
  writeFileDeep(path.join(bw, "docs", "only-f2.md"), "shared untracked\n");
  const view = await collectChangeOverlaps(repo);
  assert.equal(view.state, "ready");
  const shared = view.overlaps.find((o) => o.path === "docs/only-f2.md");
  assert.ok(shared, "the file both roles hold untracked must be listed");
  assert.deepEqual([...shared.roles].sort(), ["bugfix", "feature"]);
  // A collapsed untracked directory is a claim about a whole subtree, not a path two roles can
  // hold: no directory entry may surface as an overlap file.
  assert.equal(view.overlaps.find((o) => o.path.endsWith("/")), undefined);
});

test("two wholly-untracked directories holding different files do not overlap", async () => {
  const repo = makeRepo();
  await initProject(repo, "change-data overlap untracked dirs differ");
  const fw = await ensureWorktree(repo, "feature", "main");
  const bw = await ensureWorktree(repo, "bugfix", "main");
  writeFileDeep(path.join(fw, "extra", "a.md"), "a\n");
  writeFileDeep(path.join(bw, "extra", "b.md"), "b\n");
  const view = await collectChangeOverlaps(repo);
  assert.equal(view.state, "ready");
  assert.deepEqual(view.overlaps, []);
});

test("a log line with a missing or malformed timestamp omits committedAt", () => {
  assert.deepEqual(parseLog("abc123\u0000\u0000subject\n"), [{ sha: "abc123", subject: "subject" }]);
  assert.deepEqual(parseLog("abc123\u0000notanumber\u0000subject\n"), [{ sha: "abc123", subject: "subject" }]);
  assert.deepEqual(parseLog("abc123\u0000-5\u0000subject\n"), [{ sha: "abc123", subject: "subject" }]);
  assert.deepEqual(parseLog("abc123\u00000\u0000subject\n"), [{ sha: "abc123", subject: "subject" }]);
  const ok = parseLog("abc123\u00001700000000\u0000a subject\n");
  assert.equal(ok[0]?.committedAt, 1700000000 * 1000);
});
