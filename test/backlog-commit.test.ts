import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../src/config/config.js";
import { commitOperatorBacklogEdit } from "../src/backlog/backlog-commit.js";
import { handleBacklogFile } from "../src/gui/gui-endpoint-commands.js";
import { assertClean, initializedRepo, sh, tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { wakeRequestPath } from "../src/paths.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { cli } from "./helpers/cli-harness.js";

// INV-B5: an operator-filed entry is committed on main under the primary-worktree lock.

const subject = (repo: string) => sh(repo, "git", "log", "-1", "--format=%s");

test("tumwater bug and plan commit the filed entry on main, leaving the checkout clean", async () => {
  const repo = await initializedRepo();
  assertClean(repo);
  assert.equal((await cli(repo, "bug", "x")).code, 0);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): File bug: x");
  assert.equal((await cli(repo, "plan", "y")).code, 0);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): File plan: y");
  const file = path.join(tmpdir(), "entry.md");
  fs.writeFileSync(file, "# from file\n\nbody line\n");
  assert.equal((await cli(repo, "plan", "--file", file)).code, 0);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): File plan: from file");
});

test("filing commits only the backlog file and leaves other staged paths staged", async () => {
  const repo = await initializedRepo();
  fs.writeFileSync(path.join(repo, "other.txt"), "x\n");
  sh(repo, "git", "add", "other.txt");
  assert.equal((await cli(repo, "bug", "z")).code, 0);
  assert.equal(sh(repo, "git", "show", "--name-only", "--format=", "HEAD").trim(), "BUGS.md");
  assert.equal(sh(repo, "git", "status", "--porcelain").trim(), "A  other.txt");
});

test("off the base branch the entry is rolled back, and the helper returns false without throwing", async () => {
  const repo = await initializedRepo();
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const clean = sh(repo, "git", "show", "HEAD:BUGS.md");
  sh(repo, "git", "checkout", "-q", "-b", "side");
  const cfg = loadConfig(repo);
  cfg.baseBranch = "main";
  writeConfig(repo, cfg);
  const filed = await cli(repo, "bug", "q");
  assert.equal(filed.code, 0);
  // The write could not be committed (off the base branch), so it is rolled back rather than
  // left dirty to block every merge touching BUGS.md (the bugfix for the stuck primary).
  // tumwater.json stays the one dirty path: writeConfig's own uncommitted edit, not the write.
  assert.match(filed.stderr, /warning: the BUGS\.md write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it/);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  assert.ok(!sh(repo, "git", "status", "--porcelain").includes("BUGS.md"));
  assert.equal(sh(repo, "git", "show", "HEAD:BUGS.md"), clean);
  assert.equal(await commitOperatorBacklogEdit(repo, "BUGS.md", "tumwater(operator): x"), false);
  assert.equal(await commitOperatorBacklogEdit(tmpdir(), "BUGS.md", "tumwater(operator): x"), false);
});

test("a write whose file content already matches HEAD is landed with no new commit", async () => {
  const repo = await initializedRepo();
  const head = sh(repo, "git", "rev-parse", "HEAD");
  // The working tree holds no edit — PLANS.md is exactly what HEAD holds — so there is
  // nothing to commit: the write is landed (the edit is recorded in the committed state),
  // never rolled back, and no commit is made.
  assert.equal(await commitOperatorBacklogEdit(repo, "PLANS.md", "tumwater(operator): x"), true);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head, "no new commit");
  assertClean(repo);
});

test("a write whose file the base branch does not hold commits it for real, never a no-op ack", async () => {
  const repo = await initializedRepo();
  // The base branch stops holding BUGS.md (an operator committed the deletion), so the next
  // filing recreates the file as an untracked path. `git diff HEAD` ignores untracked paths,
  // so a diff-only check calls the write identical to HEAD and skips the commit — the entry
  // would never reach main while every surface acked the write as landed.
  sh(repo, "git", "rm", "-q", "BUGS.md");
  sh(repo, "git", "commit", "-qm", "remove BUGS.md");
  const content = "# Bugs\n\n## Open\n\n_None yet._\n";
  fs.writeFileSync(path.join(repo, "BUGS.md"), content);
  const head = sh(repo, "git", "rev-parse", "HEAD");
  assert.equal(
    await commitOperatorBacklogEdit(repo, "BUGS.md", "tumwater(operator): File bug: x"),
    true,
  );
  // The true ack holds only because the edit reached the committed state: a real commit whose
  // BUGS.md carries the written content, with the checkout clean afterwards.
  assert.notEqual(sh(repo, "git", "rev-parse", "HEAD"), head, "the write commits");
  // `sh` trims the trailing newline git show's output carries, so the pinned text ends at the
  // last content line — the committed blob is the file the write put in the working tree.
  assert.equal(sh(repo, "git", "show", "HEAD:BUGS.md"), "# Bugs\n\n## Open\n\n_None yet._");
  assertClean(repo);
});

test("a write whose file the base branch does not hold is gone after a failed commit, never left staged-and-dirty", async () => {
  const repo = await initializedRepo();
  // The base branch stops holding BUGS.md, so the filing recreates it as an untracked path:
  // the helper stages it, and only the commit can land it. A planted commit failure must roll
  // the write all the way back to its committed state — absence — never leave the file staged
  // and dirty: a leftover would refuse every merge that adds BUGS.md (the stuck primary this
  // rollback exists to prevent) while every surface reports the write rolled back and gone.
  sh(repo, "git", "rm", "-q", "BUGS.md");
  sh(repo, "git", "commit", "-qm", "remove BUGS.md");
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(repo, ".git", "hooks", "pre-commit"), 0o755);
  fs.writeFileSync(path.join(repo, "BUGS.md"), "# Bugs\n\n## Open\n\n### b\n\nbody\n");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  assert.equal(
    await commitOperatorBacklogEdit(repo, "BUGS.md", "tumwater(operator): File bug: b"),
    false,
  );
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head, "the failed commit moved nothing");
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the checkout stays clean");
  assert.equal(fs.existsSync(path.join(repo, "BUGS.md")), false, "the write is gone, redo it");
});

test("a write in a directory that is not a repo reports false and keeps the file's edit", async () => {
  const root = tmpdir();
  const content = "# Bugs\n\n## Open\n\n### b\n\nbody\n";
  fs.writeFileSync(path.join(root, "BUGS.md"), content);
  // No git at all: nothing can commit, and there is no index for the rollback to clean — the
  // deletion arm exists for a repo's index, so the write stays on disk for the caller to
  // report. The handler rigs pin this shape: committed false, the file still there.
  assert.equal(
    await commitOperatorBacklogEdit(root, "BUGS.md", "tumwater(operator): File bug: b"),
    false,
  );
  assert.equal(fs.readFileSync(path.join(root, "BUGS.md"), "utf8"), content);
});

test("a rolled-back filing wakes no role, where the landed filing wakes the bugfix role", async () => {
  const repo = await initializedRepo();
  // The control arm first: on the base branch the filing lands and wakes its kind's role, so
  // the negative arm below measures a wake the rig does write when the commit lands.
  assert.equal((await cli(repo, "bug", "wake control")).code, 0);
  const marker = wakeRequestPath(repo);
  assert.ok(fs.existsSync(marker), "the landed filing wrote the wake marker");
  assert.deepEqual((JSON.parse(fs.readFileSync(marker, "utf8")) as { roles?: string[] }).roles, ["bugfix"]);
  fs.rmSync(marker, { force: true });
  // Off the base branch the commit fails and the write rolls back: a discarded entry wakes no one.
  sh(repo, "git", "checkout", "-q", "-b", "side");
  const cfg = loadConfig(repo);
  cfg.baseBranch = "main";
  writeConfig(repo, cfg);
  const rolled = await cli(repo, "bug", "rolled back");
  assert.equal(rolled.code, 0, rolled.stderr);
  assert.match(
    rolled.stderr,
    /warning: the BUGS\.md write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it/,
  );
  assert.ok(!fs.existsSync(marker), "a rolled-back filing wakes no role");
});

test("a backlog write whose commit fails is rolled back to its committed state, leaving the checkout clean", async () => {
  const repo = await initializedRepo();
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const committed = sh(repo, "git", "show", "HEAD:PLANS.md");
  // A planted git-commit failure (a pre-commit hook that exits nonzero) after a write: the
  // failed commit must restore the file so the primary checkout never stays dirty (the
  // reproduce in the "stuck primary" bug: BUGS.md lines 70-79).
  fs.mkdirSync(path.join(repo, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n");
  fs.chmodSync(path.join(repo, ".git", "hooks", "pre-commit"), 0o755);
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "PLANS.md"), plans.replace("## Planned\n", "## Planned\n\n### stuck\n\nbody\n"));
  const ok = await commitOperatorBacklogEdit(repo, "PLANS.md", "tumwater(operator): x");
  assert.equal(ok, false);
  // The failed commit left the checkout clean: PLANS.md is back to its committed state, so no
  // merge is refused over an uncommitted backlog file.
  assert.equal(sh(repo, "git", "status", "--porcelain"), "");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  assert.equal(sh(repo, "git", "show", "HEAD:PLANS.md"), committed);
});

test("POST /api/backlog-file commits the entry on main", async () => {
  const repo = await initializedRepo();
  const req = fakeReq(JSON.stringify({ kind: "bug", title: "dash" }));
  const { captured } = await captureJson((res) => handleBacklogFile(req, res, repo));
  assert.equal(captured.status, 200);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): File bug: dash");
});

test("plan and bug --release lift the Refused note and commit it on main", async () => {
  const repo = await initializedRepo();
  const note = "**Refused 2026-10-12 by feature: nope**";
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "PLANS.md"), plans.replace("## Planned\n", `## Planned\n\n### first\n\nbody\n\n### parked\n\n${note}\n\n**Goal.** g\n`));
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "BUGS.md"), bugs.replace("## Open\n", `## Open\n\n### broken\n${note}\n`));
  sh(repo, "git", "commit", "-qam", "seed");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const none = await cli(repo, "plan", "--release", "1");
  assert.notEqual(none.code, 0);
  assert.match(none.stderr, /plan #1 "first" carries no Refused or Needs review note/);
  assert.notEqual((await cli(repo, "plan", "--release", "9")).code, 0);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  assertClean(repo);
  const out = await cli(repo, "plan", "--release", "2");
  assert.equal(out.code, 0);
  assert.match(out.stdout, /released plan in PLANS\.md: parked \(lifted the Refused notes\)/);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Release plan: parked");
  assert.ok(!fs.readFileSync(path.join(repo, "PLANS.md"), "utf8").includes("**Refused"));
  assert.ok(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8").includes("### parked\n\n**Goal.** g"));
  const json = await cli(repo, "bug", "--release", "1", "--json");
  assert.equal(json.code, 0);
  assert.deepEqual(JSON.parse(json.stdout), { file: "BUGS.md", title: "broken", lifted: "refused" });
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Release bug: broken");
});

const HELD_NOTE = "**Refused 2026-10-12 by feature: nope**";
function seedHeldSeries(repo: string, extra = "", note = HELD_NOTE): void {
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const seed =
    "## Planned\n\n### Export series, part 1/2: a (planned 2026-10-01)\n\nbody\n\n" +
    `### Export series, part 2/2: b (planned 2026-10-02; requires part 1/2 landed)\n\n${note}\n\nbody\n${extra}`;
  fs.writeFileSync(path.join(repo, "PLANS.md"), plans.replace("## Planned\n", seed));
  sh(repo, "git", "commit", "-qam", "seed");
}

test("plan --release says when the entry stays held and --json carries the hold", async () => {
  const repo = await initializedRepo();
  seedHeldSeries(repo, `\n### both\n\n${HELD_NOTE}\n\n**Needs review 2026-10-13 by feature: big**\n`);
  const out = await cli(repo, "plan", "--release", "2");
  assert.equal(out.code, 0);
  assert.equal(subject(repo), "tumwater(operator): Release plan: Export series, part 2/2: b (planned 2026-10-02; requires part 1/2 landed)");
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8").split("**Refused").length - 1, 1);
  assert.match(out.stdout, /still held \[blocked: requires Export series 1\/2\]/);
  const both = await cli(repo, "plan", "--release", "3");
  assert.equal(both.code, 0);
  assert.match(both.stdout, /still held \[blocked: needs review\]/);
});

test("plan --release --json carries hold for a still-held entry", async () => {
  const repo = await initializedRepo();
  seedHeldSeries(repo);
  const json = await cli(repo, "plan", "--release", "2", "--json");
  assert.equal(json.code, 0);
  assert.deepEqual(JSON.parse(json.stdout).hold, { blockedBy: ["Export series 1/2"] });
});

test("plan --top on a held entry names the hold; an unheld move prints none", async () => {
  const repo = await initializedRepo();
  seedHeldSeries(repo, "", "plain note");
  const out = await cli(repo, "plan", "--top", "2");
  assert.equal(out.code, 0);
  assert.match(out.stdout, /still held \[blocked: requires Export series 1\/2\]/);
  const free = await cli(repo, "plan", "--top", "2", "--json");
  assert.equal(free.code, 0);
  assert.deepEqual(Object.keys(JSON.parse(free.stdout)), ["file", "title"]);
  const heldRepo = await initializedRepo();
  seedHeldSeries(heldRepo, "", "plain note");
  const json = await cli(heldRepo, "plan", "--top", "2", "--json");
  assert.deepEqual(JSON.parse(json.stdout).hold, { blockedBy: ["Export series 1/2"] });
});

test("plan and bug --top move an entry to the head of its section and commit it on main", async () => {
  const repo = await initializedRepo();
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "PLANS.md"), plans.replace("## Planned\n", "## Planned\n\n### first\n\nbody\n\n### second\n\nbody\n"));
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "BUGS.md"), bugs.replace("## Open\n", "## Open\n\n### b1\nx\n\n### b2\ny\n"));
  sh(repo, "git", "commit", "-qam", "seed");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  for (const bad of [["--top", "1"], ["--top", "9"], ["--top"], ["--top", "2", "extra"]]) {
    assert.notEqual((await cli(repo, "plan", ...bad)).code, 0, bad.join(" "));
  }
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  const out = await cli(repo, "plan", "--top", "2");
  assert.equal(out.code, 0);
  assert.match(out.stdout, /moved plan to the top of PLANS\.md: second/);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Prioritize plan: second");
  const list = JSON.parse((await cli(repo, "plan", "--list", "--json")).stdout);
  assert.match(JSON.stringify(list[0] ?? list.entries?.[0]), /second/);
  const json = await cli(repo, "bug", "--top", "2", "--json");
  assert.equal(json.code, 0);
  assert.deepEqual(JSON.parse(json.stdout), { file: "BUGS.md", title: "b2" });
  assert.equal(subject(repo), "tumwater(operator): Prioritize bug: b2");
});

test("plan and bug --bottom move an entry to the end of its section and commit it on main", async () => {
  const repo = await initializedRepo();
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "PLANS.md"), plans.replace("## Planned\n", "## Planned\n\n### first\n\nbody\n\n### second\n\nbody\n"));
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "BUGS.md"), bugs.replace("## Open\n", "## Open\n\n### b1\nx\n\n### b2\ny\n"));
  sh(repo, "git", "commit", "-qam", "seed");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  const plansBefore = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  for (const bad of [["--bottom", "9"], ["--bottom"], ["--bottom", "2", "extra"]]) {
    assert.notEqual((await cli(repo, "plan", ...bad)).code, 0, bad.join(" "));
  }
  const last = await cli(repo, "plan", "--bottom", "2");
  assert.notEqual(last.code, 0);
  assert.match(last.stderr, /is already last/);
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), plansBefore);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  const out = await cli(repo, "plan", "--bottom", "1");
  assert.equal(out.code, 0);
  assert.match(out.stdout, /moved plan to the bottom of PLANS\.md: first/);
  assert.equal(out.stdout.includes("held"), false);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Defer plan: first");
  const json = await cli(repo, "bug", "--bottom", "1", "--json");
  assert.equal(json.code, 0);
  assert.deepEqual(JSON.parse(json.stdout), { file: "BUGS.md", title: "b1" });
  assert.equal(subject(repo), "tumwater(operator): Defer bug: b1");
});

test("bug --cancel, plan --edit, and questions answer each commit on main; a missing position commits nothing", async () => {
  const repo = await initializedRepo();
  assert.equal((await cli(repo, "bug", "b1")).code, 0);
  assert.equal((await cli(repo, "plan", "p1")).code, 0);
  fs.appendFileSync(path.join(repo, "QUESTIONS.md"), "");
  const q = fs.readFileSync(path.join(repo, "QUESTIONS.md"), "utf8");
  fs.writeFileSync(path.join(repo, "QUESTIONS.md"), q.replace(/## Open\n(\s*_None yet\._\n)?/, "## Open\n\n### ask?\n\ncontext\n\n"));
  sh(repo, "git", "commit", "-qam", "seed question");
  const head = sh(repo, "git", "rev-parse", "HEAD");
  assert.notEqual((await cli(repo, "bug", "--cancel", "9")).code, 0);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head);
  const cancelled = await cli(repo, "bug", "--cancel", "1");
  assert.equal(cancelled.code, 0);
  assert.equal(cancelled.stderr, "");
  assertClean(repo);
  assert.match(subject(repo), /^tumwater\(operator\): Cancel bug: b1/);
  assert.equal((await cli(repo, "plan", "--edit", "1", "z")).code, 0);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Edit plan: z");
  assert.equal((await cli(repo, "questions", "answer", "1", "yes")).code, 0);
  assertClean(repo);
  assert.equal(subject(repo), "tumwater(operator): Answer question: ask?");
});
