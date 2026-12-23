// Pins the --expect-title guard of the three steering position verbs — `tumwater bug|plan
// --top <n>`, `--bottom <n>` and `--release <n>`: an optional `--expect-title <title>` the
// position-keyed exit writers compare under the lock they already hold (src/backlog/
// backlog-release.ts), so a write whose position now holds another entry refuses with the
// family's shared sentence — entryMovedSentence in src/backlog/backlog-write.ts, the backlog
// twin of the answer guard's moved sentence — instead of moving, deferring or releasing
// whatever the shifted list put at that position. The sentence helper is pinned directly: a
// test file counts as its user, so the exports filter stays green until part 2/2's src callers
// join it. Each verb's three arms ride the CLI: mismatch refuses with the exact sentence,
// writes nothing, commits nothing and wakes no role; match proceeds as today (confirmation
// line, commit subject, and for --release the lifted note and the wake); absent behaves as
// today. The flag's own wording is pinned on --top, --release and plan --top (the peel names
// the command and the verb in play), and --cancel still refuses the flag as an unknown token
// until part 2/2 merges. Rig: initializedRepo + writeBacklogFile + commitIn
// (test/fixtures/repo-fixtures.ts) over the cli() harness, which runs bug/plan in-process.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli } from "./helpers/cli-harness.js";
import { commitIn, initializedRepo, sh, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { entryMovedSentence } from "../src/backlog/backlog-write.js";
import { wakeRequestPath } from "../src/paths.js";

// The fixture's titles, spelled whole so an arm's expected sentence cites them verbatim.
const PLAIN = "plain open bug (reported by the operator 2026-12-02)";
const ZEBRA = "zebra crash on start (reported by the operator 2026-12-07)";
const REFUSED_BUG = "refused bug (reported by the operator 2026-12-04)";

/** The family's shared refusal sentence as the contract spells it — the position, the title
 * now at the position, and the no-write outcome — so each arm's expected stderr is derived
 * from the contract, never from the emitter's own output. */
function movedSentence(n: number, title: string): string {
  return `entry #${n} is now "${title}" — the list changed since you read it; nothing changed`;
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

// --- the flag's own wording, and its refusal on --cancel until part 2/2 merges ---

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
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "no refusal wrote the file");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no refusal committed");
});

test("--expect-title is refused on --cancel as an unknown token until part 2/2 lands", async () => {
  const repo = await steerRepo();
  const bugsBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--cancel", "1", "--expect-title", ZEBRA);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /takes no arguments/);
  assert.match(r.stderr, /--expect-title/);
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), bugsBefore, "the entry stays open, the file untouched");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
});
