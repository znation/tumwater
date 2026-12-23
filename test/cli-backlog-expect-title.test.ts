// Pins the --expect-title guard of the six position-keyed backlog verbs — `tumwater bug|plan
// --top <n>`, `--bottom <n>`, `--release <n>`, `--cancel <n>`, `--retire <n>` and `--edit <n>`
// (all three of its forms): an optional `--expect-title <title>` the position-keyed exit writers
// compare under the lock they already hold (src/backlog/backlog-release.ts for the steering
// three; cancelEntry/removeEntryLocked in src/backlog/backlog-write.ts, retireEntryLocked in
// src/backlog/backlog-write-retire.ts and editEntryLocked in src/backlog/backlog-write-edit.ts
// for the destructive three), so a write whose position now holds another entry refuses with the
// family's shared sentence — entryMovedSentence in src/backlog/backlog-write.ts, the backlog
// twin of the answer guard's moved sentence — instead of moving, deferring, releasing,
// canceling, retiring or rewriting whatever the shifted list put at that position. Each verb's
// arms ride the CLI: mismatch refuses with the exact sentence, writes nothing, commits nothing
// and wakes no role; match proceeds as today (confirmation line and commit subject); absent
// behaves as today. The flag's own wording is pinned per verb (the peel names the command and
// the verb in play). Rig: initializedRepo + writeBacklogFile + commitIn
// (test/fixtures/repo-fixtures.ts) over the cli() harness, which runs bug/plan in-process; the
// editor form's arm rides cliWithEnv + editorStub.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli, cliWithEnv } from "./helpers/cli-harness.js";
import { commitIn, initializedRepo, sh, tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { editorStub } from "./helpers/editor-stub.js";
import { dateOf } from "./helpers/oracles.js";
import { entryMovedSentence } from "../src/backlog/backlog-write.js";
import { wakeRequestPath } from "../src/paths.js";

// The fixture's titles, spelled whole so an arm's expected sentence cites them verbatim.
const PLAIN = "plain open bug (reported by the operator 2026-12-02)";
const ZEBRA = "zebra crash on start (reported by the operator 2026-12-07)";
const REFUSED_BUG = "refused bug (reported by the operator 2026-12-04)";
const PLAN_A = "export command (planned 2026-12-08 by the plan role)";
const PLAN_B = "import command (planned 2026-12-09 by the plan role)";

/** The family's shared refusal sentence as the contract spells it — the position, the title
 * now at the position, and the no-write outcome — so each arm's expected stderr is derived
 * from the contract, never from the emitter's own output. */
function movedSentence(n: number, title: string): string {
  return `entry #${n} is now "${title}" — the list changed since you read it; nothing changed`;
}

/** Today's local date in the shape the retired stamps carry — the test's own clock, never the
 * retire emitter's (oracles.ts's dateOf raw-parts builder). */
function today(): string {
  return dateOf(new Date());
}

/** The steering fixture: BUGS.md ## Open holds the plain bug at position 1 and the zebra
 * crash at position 2, so --top 2, --bottom 1 and the mismatch arms address distinct
 * positions; both backlog files are committed so the refusal's "no commit" and the match's
 * "commit landed" arms measure against a clean worktree. */
async function steerRepo(): Promise<string> {
  const repo = await initializedRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: `### ${PLAIN}\n\nbody one\n\n### ${ZEBRA}` },
    { heading: "## Fixed" },
  ]);
  writeBacklogFile(repo, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  commitIn(repo, "seed backlog entries");
  return repo;
}

/** The release fixture: the refused bug (carrying a Refused note) at position 1 and the
 * plain bug at position 2 — the mismatch arm addresses position 1 by the title position 2
 * holds, the match and absent arms release the held entry. */
async function releaseRepo(): Promise<string> {
  const repo = await initializedRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: `### ${REFUSED_BUG}\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody one\n\n### ${PLAIN}` },
    { heading: "## Fixed" },
  ]);
  writeBacklogFile(repo, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  commitIn(repo, "seed backlog entries");
  return repo;
}

/** The destructive-three fixture: BUGS.md ## Open holds the plain bug at position 1 and the
 * zebra crash at position 2 — the steering fixture's shape — and PLANS.md ## Planned holds two
 * planned entries, so the plan-kind arms address positions the bug arms never touch. Both files
 * are committed so the refusal's "no commit" and the match's "commit landed" arms measure
 * against a clean worktree. */
async function destroyRepo(): Promise<string> {
  const repo = await initializedRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: `### ${PLAIN}\n\nbody one\n\n### ${ZEBRA}` },
    { heading: "## Fixed" },
  ]);
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: `### ${PLAN_A}\n\nbody one\n\n### ${PLAN_B}` },
    { heading: "## Done" },
  ]);
  commitIn(repo, "seed backlog entries");
  return repo;
}

/** The wake marker's roles, or null when no marker exists — how the arms measure which role
 * a command wakes and, for the no-wake arms, that it wakes no one. */
function wakeRoles(repo: string): string[] | null {
  const marker = wakeRequestPath(repo);
  if (!fs.existsSync(marker)) return null;
  return (JSON.parse(fs.readFileSync(marker, "utf8")) as { roles?: string[] }).roles ?? null;
}

/** The match arm's commit pin, measured: HEAD moved, the subject names the verb, the command
 * and the touched title, and the worktree is clean afterwards. */
function assertCommit(repo: string, before: string, subject: string): void {
  assert.notEqual(sh(repo, "git", "rev-parse", "HEAD"), before, "the write committed no new HEAD");
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), subject);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the worktree is clean after the commit");
}

test("entryMovedSentence names the position, the title now there and the no-write outcome", () => {
  assert.equal(
    entryMovedSentence(2, "zebra crash on start (reported by the operator 2026-12-07)"),
    'entry #2 is now "zebra crash on start (reported by the operator 2026-12-07)" — the list changed since you read it; nothing changed',
  );
});

// --- --top: the mismatch, the match and the absent flag ---

test("--top with a mismatched --expect-title refuses with the sentence, writes nothing, commits nothing and wakes no one", async () => {
  const repo = await steerRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--top", "2", "--expect-title", PLAIN);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, ZEBRA)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "BUGS.md is byte-identical");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
  assert.deepEqual(wakeRoles(repo), null, "a refused reorder wakes no one");
});

test("--top with the matching --expect-title moves the entry as today", async () => {
  const repo = await steerRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--top", "2", "--expect-title", ZEBRA);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^moved bug to the top of BUGS\.md: zebra crash on start \(reported by the operator 2026-12-07\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### zebra crash on start") < bugs.indexOf("### plain open bug"), "the moved entry heads its section");
  assertCommit(repo, before, `tumwater(operator): Prioritize bug: ${ZEBRA}`);
  assert.deepEqual(wakeRoles(repo), null, "a reorder wakes no one");
});

test("--top without --expect-title behaves as today", async () => {
  const repo = await steerRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--top", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^moved bug to the top of BUGS\.md: zebra crash on start \(reported by the operator 2026-12-07\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### zebra crash on start") < bugs.indexOf("### plain open bug"), "the moved entry heads its section");
  assertCommit(repo, before, `tumwater(operator): Prioritize bug: ${ZEBRA}`);
});

// --- --bottom: the mismatch, the match and the absent flag ---

test("--bottom with a mismatched --expect-title refuses with the sentence, writes nothing, commits nothing and wakes no one", async () => {
  const repo = await steerRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--bottom", "1", "--expect-title", ZEBRA);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(1, PLAIN)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "BUGS.md is byte-identical");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
  assert.deepEqual(wakeRoles(repo), null, "a refused deferral wakes no one");
});

test("--bottom with the matching --expect-title defers the entry as today", async () => {
  const repo = await steerRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--bottom", "1", "--expect-title", PLAIN);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^moved bug to the bottom of BUGS\.md: plain open bug \(reported by the operator 2026-12-02\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### plain open bug") > bugs.indexOf("### zebra crash on start"), "the deferred entry ends its section");
  assertCommit(repo, before, `tumwater(operator): Defer bug: ${PLAIN}`);
  assert.deepEqual(wakeRoles(repo), null, "a deferral wakes no one");
});

test("--bottom without --expect-title behaves as today", async () => {
  const repo = await steerRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--bottom", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^moved bug to the bottom of BUGS\.md: plain open bug \(reported by the operator 2026-12-02\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### plain open bug") > bugs.indexOf("### zebra crash on start"), "the deferred entry ends its section");
  assertCommit(repo, before, `tumwater(operator): Defer bug: ${PLAIN}`);
});

// --- --release: the mismatch, the match and the absent flag ---

test("--release with a mismatched --expect-title refuses with the sentence, lifts no note, commits nothing and wakes no role", async () => {
  const repo = await releaseRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--release", "1", "--expect-title", PLAIN);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(1, REFUSED_BUG)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.equal(bugs, bugsBefore, "BUGS.md is byte-identical");
  assert.ok(bugs.includes("**Refused 2026-12-05 by bugfix: not reproducible**"), "the note lifts on no refusal");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
  assert.deepEqual(wakeRoles(repo), null, "a refused release wakes no role");
});

test("--release with the matching --expect-title lifts the note, wakes the role and commits as today", async () => {
  const repo = await releaseRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--release", "1", "--expect-title", REFUSED_BUG);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^released bug in BUGS\.md: refused bug \(reported by the operator 2026-12-04\) \(lifted the Refused notes\)/m);
  assert.match(r.stdout, /^wake requested for bugfix/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("**Refused"), "the Refused note is lifted");
  assert.match(bugs, /### refused bug \(reported by the operator 2026-12-04\)\n\nbody one/, "the entry keeps its heading and body");
  assertCommit(repo, before, `tumwater(operator): Release bug: ${REFUSED_BUG}`);
  assert.deepEqual(wakeRoles(repo), ["bugfix"], "the release wakes bugfix");
});

test("--release without --expect-title behaves as today", async () => {
  const repo = await releaseRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--release", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^released bug in BUGS\.md: refused bug \(reported by the operator 2026-12-04\) \(lifted the Refused notes\)/m);
  assert.match(r.stdout, /^wake requested for bugfix/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("**Refused"), "the Refused note is lifted");
  assertCommit(repo, before, `tumwater(operator): Release bug: ${REFUSED_BUG}`);
  assert.deepEqual(wakeRoles(repo), ["bugfix"], "the release wakes bugfix");
});

// --- --cancel: the mismatch, the match and the absent flag ---

test("--cancel with a mismatched --expect-title refuses with the sentence, leaves the entry open and commits nothing", async () => {
  const repo = await destroyRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--cancel", "2", "--expect-title", PLAIN);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, ZEBRA)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "BUGS.md is byte-identical — the entry stays open");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
  assert.deepEqual(wakeRoles(repo), null, "a refused cancel wakes no one");
});

test("--cancel with the matching --expect-title removes the entry as today", async () => {
  const repo = await destroyRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--cancel", "2", "--expect-title", ZEBRA);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^cancelled bug in BUGS\.md: zebra crash on start \(reported by the operator 2026-12-07\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("### zebra crash on start"), "the cancelled entry is gone");
  assert.ok(bugs.includes("### plain open bug"), "the other entry stays open");
  assert.equal(wakeRoles(repo), null, "a cancel wakes no one");
  assertCommit(repo, before, `tumwater(operator): Cancel bug: ${ZEBRA}`);
});

test("--cancel without --expect-title behaves as today", async () => {
  const repo = await destroyRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--cancel", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^cancelled bug in BUGS\.md: zebra crash on start \(reported by the operator 2026-12-07\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("### zebra crash on start"), "the cancelled entry is gone");
  assertCommit(repo, before, `tumwater(operator): Cancel bug: ${ZEBRA}`);
});

// --- --retire: the mismatch, the match and the absent flag ---

test("--retire with a mismatched --expect-title refuses with the sentence, stamps nothing and moves nothing", async () => {
  const repo = await destroyRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--retire", "2", "--expect-title", PLAIN);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, ZEBRA)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "BUGS.md is byte-identical — no ## Fixed move");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});

test("--retire with the matching --expect-title moves the entry to ## Fixed as today", async () => {
  const repo = await destroyRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--retire", "2", "--expect-title", ZEBRA, "--reason", "duplicate");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^retired bug in BUGS\.md: zebra crash on start$/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const stamp = today();
  assert.ok(
    bugs.includes(`### zebra crash on start (reported by the operator 2026-12-07, retired ${stamp} by the user)`),
    "the retired heading carries the stamp inside its parenthetical",
  );
  assert.ok(bugs.includes(`**Retired ${stamp} by the user: duplicate**`), "the audit line carries the reason");
  assert.ok(bugs.indexOf("## Fixed") < bugs.indexOf("### zebra crash on start"), "the retired bug sits under ## Fixed");
  assert.ok(!bugs.slice(0, bugs.indexOf("## Fixed")).includes("### zebra crash on start"), "the retired bug left ## Open");
  assert.ok(bugs.includes("### plain open bug"), "the other bug stays open");
  assert.equal(wakeRoles(repo), null, "retiring wakes no one");
  assertCommit(repo, before, "tumwater(operator): Retire bug: zebra crash on start");
});

test("--retire without --expect-title behaves as today", async () => {
  const repo = await destroyRepo();
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--retire", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^retired bug in BUGS\.md: zebra crash on start$/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("## Fixed") < bugs.indexOf("### zebra crash on start"), "the retired bug sits under ## Fixed");
  assertCommit(repo, before, "tumwater(operator): Retire bug: zebra crash on start");
});

// --- --edit: the mismatch, the match and the absent flag over all three forms ---

test("--edit --file with a mismatched --expect-title refuses with the sentence, leaves the entry byte-identical and commits nothing", async () => {
  const repo = await destroyRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const dir = tmpdir("tumwater-edit-");
  const file = path.join(dir, "replacement.md");
  fs.writeFileSync(file, "Revised zebra symptom\n\nfirst body line\n");
  const r = await cli(repo, "bug", "--edit", "2", "--file", file, "--expect-title", PLAIN);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, ZEBRA)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "BUGS.md is byte-identical — the wrong entry's body stands");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});

test("--edit --file with the matching --expect-title rewrites the entry as today", async () => {
  const repo = await destroyRepo();
  const dir = tmpdir("tumwater-edit-");
  const file = path.join(dir, "replacement.md");
  fs.writeFileSync(file, "Revised zebra symptom\n\nfirst body line\n");
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--edit", "2", "--file", file, "--expect-title", ZEBRA);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^edited bug in BUGS\.md: Revised zebra symptom$/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(
    bugs.includes("### Revised zebra symptom (reported by the operator 2026-12-07)\n\nfirst body line"),
    "the entry is rewritten in place, keeping its stamp",
  );
  assert.ok(bugs.includes("### plain open bug"), "the other entry is untouched");
  assert.equal(wakeRoles(repo), null, "an edit wakes no one");
  assertCommit(repo, before, "tumwater(operator): Edit bug: Revised zebra symptom");
});

test("--edit --file without --expect-title behaves as today", async () => {
  const repo = await destroyRepo();
  const dir = tmpdir("tumwater-edit-");
  const file = path.join(dir, "replacement.md");
  fs.writeFileSync(file, "Revised zebra symptom\n\nfirst body line\n");
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--edit", "2", "--file", file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^edited bug in BUGS\.md: Revised zebra symptom$/m);
  assertCommit(repo, before, "tumwater(operator): Edit bug: Revised zebra symptom");
});

test("--edit with typed text and a mismatched --expect-title refuses with the sentence, splicing nothing", async () => {
  const repo = await destroyRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--edit", "2", "the corrected symptom", "--expect-title", PLAIN);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, ZEBRA)}\n`);
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "BUGS.md is byte-identical");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});

test("bare --edit opens the editor first and a mismatched --expect-title refuses at the write, the buffer discarded", async () => {
  const repo = await destroyRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const dir = tmpdir("tumwater-stub-");
  const stub = editorStub("moved", `fs.writeFileSync(file, "New symptom\\n\\nnew body line\\n");`, { dir });
  const shown = (await cli(repo, "bug", "--show", "2")).stdout;
  const r = await cliWithEnv(repo, stub.env, ["bug", "--edit", "2", "--expect-title", PLAIN]);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, ZEBRA)}\n`);
  assert.equal(r.stdout, "", "a refusal prints no prose");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "the file stands untouched — the buffer is discarded");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
  assert.equal(fs.readFileSync(stub.received, "utf8").trim(), shown.trim(), "the editor opened the entry at the position first");
});

// --- the plan kind's arms: the same refusal over PLANS.md ---

test("plan --cancel with a mismatched --expect-title refuses with the sentence over PLANS.md", async () => {
  const repo = await destroyRepo();
  const plansBefore = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--cancel", "2", "--expect-title", PLAN_A);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(2, PLAN_B)}\n`);
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), plansBefore, "PLANS.md is byte-identical");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});

test("plan --retire with a mismatched --expect-title refuses with the sentence over PLANS.md", async () => {
  const repo = await destroyRepo();
  const plansBefore = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--retire", "1", "--expect-title", PLAN_B);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(1, PLAN_A)}\n`);
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), plansBefore, "PLANS.md is byte-identical — no ## Done move");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});

test("plan --edit with a mismatched --expect-title refuses with the sentence over PLANS.md", async () => {
  const repo = await destroyRepo();
  const plansBefore = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--edit", "1", "a new title", "--expect-title", PLAN_B);
  assert.equal(r.code, 1);
  assert.equal(r.stderr, `tumwater: ${movedSentence(1, PLAN_A)}\n`);
  assert.equal(fs.readFileSync(path.join(repo, "PLANS.md"), "utf8"), plansBefore, "PLANS.md is byte-identical");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});

// --- the flag's own wording, per verb ---

test("--expect-title without a value, with an empty value, flag-looking or repeated fails naming the flag", async () => {
  const repo = await steerRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const valueless = await cli(repo, "bug", "--top", "--expect-title");
  assert.equal(valueless.code, 1);
  assert.equal(valueless.stderr, "tumwater: bug --top --expect-title needs a title\n");
  const empty = await cli(repo, "bug", "--top", "2", "--expect-title", "");
  assert.equal(empty.code, 1);
  assert.equal(empty.stderr, "tumwater: bug --top --expect-title needs a title\n");
  const flagLooking = await cli(repo, "bug", "--top", "2", "--expect-title", "--json");
  assert.equal(flagLooking.code, 1);
  assert.equal(flagLooking.stderr, 'tumwater: bug --top --expect-title needs a value (the next token "--json" is a flag, not a value)\n');
  const repeated = await cli(repo, "bug", "--top", "2", "--expect-title", "a", "--expect-title", "b");
  assert.equal(repeated.code, 1);
  assert.equal(repeated.stderr, "tumwater: --expect-title may only be given once\n");
  const releaseValueless = await cli(repo, "bug", "--release", "--expect-title");
  assert.equal(releaseValueless.stderr, "tumwater: bug --release --expect-title needs a title\n");
  const planValueless = await cli(repo, "plan", "--top", "--expect-title");
  assert.equal(planValueless.stderr, "tumwater: plan --top --expect-title needs a title\n");
  const cancelValueless = await cli(repo, "bug", "--cancel", "--expect-title");
  assert.equal(cancelValueless.stderr, "tumwater: bug --cancel --expect-title needs a title\n");
  const retireValueless = await cli(repo, "plan", "--retire", "--expect-title");
  assert.equal(retireValueless.stderr, "tumwater: plan --retire --expect-title needs a title\n");
  const editValueless = await cli(repo, "bug", "--edit", "--expect-title");
  assert.equal(editValueless.stderr, "tumwater: bug --edit --expect-title needs a title\n");
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "no refusal wrote the file");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no refusal committed");
});
