// Pins docs/cli.md's "Steer the project" table row's CLI mutation-verb segment — the
// --release/--top/--bottom/--cancel/--retire/--edit contracts with their commit-on-main,
// wake/no-wake and still-held rules, and the six position verbs' optional --expect-title
// seen-title refusal — to the code that emits them, so a changed stamp, wake rule, refusal or
// commit behavior breaks a named case instead of silently stale-ing the doc. Emitters measured:
// releaseAndAnnounce, topAndAnnounce, cancelAndAnnounce, retireAndAnnounce and editAndAnnounce
// in src/cli/cli-backlog.ts (the shells cli.ts's runBacklogCommand routes the bug/plan cases
// through), over releaseEntry and moveEntryToTop in src/backlog/backlog-release.ts, cancelBug
// and cancelPlan (cancelEntry) in src/backlog/backlog-write.ts, retireBug and retirePlan
// (retireEntryLocked/retireEntryAt) in src/backlog/backlog-write-retire.ts, editBug, editPlan,
// editBugFromText and editPlanFromText (editEntry/spliceInEditedEntry) in
// src/backlog/backlog-write-edit.ts; commitOperatorBacklogEdit in src/backlog/backlog-commit.ts
// under stampedSubject in src/run/commit-message.ts; requestWake's marker (wakeRequestPath in
// src/paths.ts); cancelledClaimNote, stillHeldNote and holdMark in
// src/backlog/backlog-eligibility.ts; plansReleasedBy and releasedPartsNote in
// src/backlog/backlog-parts.ts; and editInEditor's $VISUAL-over-$EDITOR preference in
// src/editor.ts. Part 4a/4 of the row's pin; the siblings pin the row's git verbs, prompt inbox
// family, filing/list verbs, dashboard drawer twins and archive command. The behavior side of
// these verbs is pinned without the doc by test/backlog-release-holds.test.ts,
// test/backlog-write-cancel.test.ts, test/backlog-write-top.test.ts,
// test/backlog-write-retire.test.ts, test/backlog-write-edit.test.ts and
// test/backlog-write-edit-editor.test.ts; this file pins the doc side of the same contract and
// the doc-to-emitter link, deriving every expected value from the row text or the fixture's own
// entries — never from the emitter's own output and never by importing the emitter's constants.
// Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli, cliWithEnv } from "./helpers/cli-harness.js";
import { commitIn, initializedRepo, sh, tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { cliDocRowSegment, quotedClaim } from "./helpers/doc-claims.js";
import { dateOf } from "./helpers/oracles.js";
import { editorStub } from "./helpers/editor-stub.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { entryKey } from "../src/backlog/backlog-parts.js";
import { wakeRequestPath } from "../src/paths.js";

// --- the row and its mutation-verb segment ---

/** The clause that opens the row's mutation-verb segment: everything before it is the row's
 * git-verb, prompt-inbox and filing/list claims, pinned by parts 1/4–3/4
 * (test/docs-cli-steer-git.test.ts, test/docs-cli-steer-prompt.test.ts,
 * test/docs-cli-steer-backlog-list.test.ts). */
const RELEASE_CLAUSE = "`--release <n>`";

/** The clause that closes the segment: the dashboard drawer claims from "the dashboard's
 * plan/bug drawer" on belong to part 4b/4
 * (test/docs-cli-steer-backlog-drawer.test.ts). */
const DRAWER_CLAUSE = "the dashboard's plan/bug drawer";

/** The row's mutation-verb segment, whitespace-collapsed: from the release clause up to the
 * drawer clause. A moved or renamed boundary fails by name so the slice cannot silently widen
 * into a sibling's claims. */
function mutateSegment(): string {
  return cliDocRowSegment("Steer the project", RELEASE_CLAUSE, DRAWER_CLAUSE, "mutation-verb");
}

// --- measurement helpers ---

/** Today's local date in the shape the retired stamps carry — the test's own clock, never the
 * retire emitter's (oracles.ts's dateOf raw-parts builder, never datetime.ts's formatDate). */
function today(): string {
  return dateOf(new Date());
}

/** The wake marker's roles, or null when no marker exists — how the cases measure which role a
 * command wakes and, for the row's no-wake claims, that it wakes no one. */
function wakeRoles(repo: string): string[] | null {
  const marker = wakeRequestPath(repo);
  if (!fs.existsSync(marker)) return null;
  return (JSON.parse(fs.readFileSync(marker, "utf8")) as { roles?: string[] }).roles ?? null;
}

/** The row's commit-on-main claim, measured: HEAD moved, the new commit carries the
 * `tumwater(operator):` stamp the filing commits carry, its diff names <file>, and the
 * worktree is clean afterwards. Returns the commit subject. */
function assertCommittedOnMain(repo: string, before: string, file: string): string {
  const after = sh(repo, "git", "rev-parse", "HEAD");
  assert.notEqual(after, before, `${file}'s mutation committed no new HEAD`);
  const subject = sh(repo, "git", "log", "-1", "--format=%s");
  assert.match(subject, /^tumwater\(operator\): /, `the mutation commit lacks the filing stamp: ${subject}`);
  const files = sh(repo, "git", "show", "--pretty=format:", "--name-only", "HEAD").split("\n");
  assert.ok(files.includes(file), `the mutation commit's diff does not name ${file}: ${subject}`);
  assert.equal(sh(repo, "git", "status", "--porcelain"), "", "the worktree is not clean after the mutation");
  return subject;
}

/** An initialized repo with both backlog files overwritten to the sections the row names —
 * the ready-repo gate passes and every mutation case seeds its entries on top. */
async function mutateRepo(): Promise<string> {
  const repo = await initializedRepo();
  writeBacklogFile(repo, "PLANS.md", [{ heading: "## Planned" }, { heading: "## Done" }]);
  writeBacklogFile(repo, "BUGS.md", [{ heading: "## Open" }, { heading: "## Fixed" }]);
  return repo;
}

/** Commit the seeded entries so the worktree starts clean: the mutation's own commit is then
 * the only thing porcelain can show afterwards. */
function commitSeed(repo: string): void {
  commitIn(repo, "seed backlog entries");
}

// --- doc-side claims: the row says what the emitters must do ---
// `\x24` in these patterns is a literal `$` — a bare one would be an end anchor.

test("the row's --release claim: lifts a Refused or Needs review note, commits it on main, waking the role; a still-held entry says so and wakes no one", () => {
  const segment = mutateSegment();
  quotedClaim(segment, "docs cli.md Steer row: the release lift, commit and wake",
    /`--release <n>` lifts a Refused or Needs review note and commits it on main, waking the role \(when the entry stays held by another note or an unmerged prerequisite, it says so and wakes no one\)/);
});

test("the row's --top claim: head of its section, a held entry staying held there with the command saying so, committed on main", () => {
  const segment = mutateSegment();
  quotedClaim(segment, "docs cli.md Steer row: the top move, held note and commit",
    /`--top <n>` moves one to the head of its section, so feature or bugfix takes it next \(a held entry stays held there, and the command says so; the team works through each section in file order\), and commits it on main/);
});

test("the row's --bottom mirror and --expect-title claims: the deferral twin and the six position verbs' seen-title refusal", () => {
  const segment = mutateSegment();
  quotedClaim(segment, "docs cli.md Steer row: the bottom mirror and the expect-title refusal",
    /`--bottom <n>` is the mirror, deferring one to the end of its section, and `--release`, `--top`, `--bottom`, `--cancel`, `--retire` and `--edit` each take an optional `--expect-title <title>` — the title the `--list` row showed — refusing with `entry #<n> is now "<title>" — the list changed since you read it; nothing changed`, writing nothing and committing nothing, when the position now holds another entry/);
});

test("the row's --cancel claim: retracts one, names the working role with the abort, and the required parts no longer wait", () => {
  const segment = mutateSegment();
  quotedClaim(segment, "docs cli.md Steer row: the cancel retraction and its notes",
    /`--cancel <n>` retracts one \(and names the role still working on it, with the `abort` that stops its run, and the planned parts that required it, which no longer wait on it\)/);
});

test("the row's --retire claim: the finished section, the retired stamps, the audit record and no wake", () => {
  const segment = mutateSegment();
  quotedClaim(segment, "docs cli.md Steer row: the retire move, stamps and no-wake",
    /`--retire <n> \[--reason <text>\]` moves the Nth bug to BUGS.md's `## Fixed`, or the Nth plan to `## Done`, as retired — closed without being fixed or built — appending a `retired YYYY-MM-DD by the user` heading stamp and a first `\*\*Retired YYYY-MM-DD by the user\[: <reason>\]\*\*` body line, so a duplicate or obsolete bug or plan leaves an audit record instead of vanishing \(no wake\)/);
});

test("the row's --edit claim: the typed, --file and bare-editor forms, the unchanged no-op, no wake, still-held note and the filing commit", () => {
  const segment = mutateSegment();
  quotedClaim(segment, "docs cli.md Steer row: the edit forms, no-op, no-wake and commit",
    /`--edit <n> "<text>"` rewrites one in place \(or `--edit <n> --file <path>` takes the replacement from a file, keeping its lines, or bare `--edit <n>` opens the entry as `--show` prints it in `\x24VISUAL`\/`\x24EDITOR` and writes the saved buffer back, an unchanged buffer writing nothing\), neither with a wake \(an entry still held afterwards by a note or an unmerged prerequisite says so\), and all committed to main like a filing/);
});

// --- release: the lift, the commit, the wake, and the still-held rule ---

test("--release lifts a Refused note, commits it on main, and wakes bugfix", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### crash on start (reported by the operator 2026-12-01)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody one\n\n### plain open bug (reported by the operator 2026-12-02)",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--release", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^released bug in BUGS\.md: crash on start \(reported by the operator 2026-12-01\)/m);
  assert.match(r.stdout, /^wake requested for bugfix/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("**Refused"), "the Refused note is lifted");
  assert.match(bugs, /### crash on start \(reported by the operator 2026-12-01\)\n\nbody one/, "the entry keeps its heading and body");
  assert.deepEqual(wakeRoles(repo), ["bugfix"], "the release wakes bugfix");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("--release lifts a Needs review note and wakes feature", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### Export command (planned 2026-12-01)\n\n**Needs review 2026-12-06 by feature: too large for one run**\n\nbody one",
    },
    { heading: "## Done" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--release", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^released plan in PLANS\.md: Export command \(planned 2026-12-01\)/m);
  assert.match(r.stdout, /^wake requested for feature/m);
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("**Needs review"), "the Needs review note is lifted");
  assert.match(plans, /### Export command \(planned 2026-12-01\)\n\nbody one/);
  assert.deepEqual(wakeRoles(repo), ["feature"], "the release wakes feature");
  assertCommittedOnMain(repo, before, "PLANS.md");
});

test("--release on an entry still held by another note says so and wakes no one", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      // Both note kinds on one entry: the release lifts the Refused note first, leaving the
      // Needs review note — the entry stays held, so the command says so and wakes no one.
      body: "### two notes (reported by the operator 2026-12-01)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\n**Needs review 2026-12-06 by feature: waiting for a recurrence**\n\nbody one",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--release", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^released bug in BUGS\.md: two notes \(reported by the operator 2026-12-01\)/m);
  assert.match(r.stdout, /still held \[blocked: needs review\]: no role takes it until that clears/);
  assert.ok(!r.stdout.includes("wake requested"), "a still-held entry wakes no one");
  assert.equal(wakeRoles(repo), null, "no wake marker was written");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(!bugs.includes("**Refused"), "the Refused note is lifted");
  assert.ok(bugs.includes("**Needs review 2026-12-06 by feature: waiting for a recurrence**"), "the other note keeps the entry held");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("--release on an entry held by an unmerged prerequisite says so and wakes no one", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "PLANS.md", [
    {
      heading: "## Planned",
      body: "### Export series, part 1/3: add export (planned 2026-12-01)\n\nbody one\n\n### Export series, part 2/3: add import (planned 2026-12-02) (requires Export series 1/3 landed)\n\n**Needs review 2026-12-06 by feature: too large for one run**\n\nbody two",
    },
    { heading: "## Done" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--release", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^released plan in PLANS\.md: Export series, part 2\/3: add import \(planned 2026-12-02\) \(requires Export series 1\/3 landed\)/m);
  assert.match(r.stdout, /still held \[blocked: requires Export series 1\/3\]: no role takes it until that clears/);
  assert.ok(!r.stdout.includes("wake requested"), "an entry held by an unmerged prerequisite wakes no one");
  assert.equal(wakeRoles(repo), null, "no wake marker was written");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("**Needs review"), "the Needs review note is lifted");
  assert.ok(plans.includes("(requires Export series 1/3 landed)"), "the unmerged prerequisite still holds the part");
  assertCommittedOnMain(repo, before, "PLANS.md");
});

// --- top: the move, the held entry, and the commit ---

test("--top moves the Nth entry to the head of its section and commits it on main", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### plain open bug (reported by the operator 2026-12-02)\n\nbody one\n\n### zebra crash on start (reported by the operator 2026-12-07)",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--top", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^moved bug to the top of BUGS\.md: zebra crash on start \(reported by the operator 2026-12-07\)/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### zebra crash on start") < bugs.indexOf("### plain open bug"), "the moved entry heads its section");
  assert.equal(wakeRoles(repo), null, "a reorder wakes no one");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("--top on a held entry keeps it held at the head and the command says so", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### plain open bug (reported by the operator 2026-12-02)\n\nbody one\n\n### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody two",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--top", "2");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^moved bug to the top of BUGS\.md: refused bug \(reported by the operator 2026-12-04\)/m);
  assert.match(r.stdout, /still held \[blocked: refused\]: no role takes it until that clears/);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.indexOf("### refused bug") < bugs.indexOf("### plain open bug"), "the held entry heads its section, still held");
  assert.ok(bugs.includes("**Refused 2026-12-05 by bugfix: not reproducible**"), "the move lifts no note");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("--top --json on a held entry carries the hold beside the landed shape", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### plain open bug (reported by the operator 2026-12-02)\n\nbody one\n\n### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody two",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const r = await cli(repo, "bug", "--top", "2", "--json");
  assert.equal(r.code, 0, r.stderr);
  // Landed shape { file, title } plus the hold: no role takes the entry until it clears.
  // The hold value is the same EntryHold "refused" the --edit ack's held pin reads.
  assert.deepEqual(JSON.parse(r.stdout), {
    file: "BUGS.md",
    title: "refused bug (reported by the operator 2026-12-04)",
    hold: "refused",
  });
});

// --- cancel: the retraction, the working-role note, the released parts, and the commit ---

/** The three-part series the cancel cases seed: part 1 the claimed one, part 2 requiring it,
 * part 3 requiring part 2 — the shape the row's required-parts claim names. */
const SERIES_PLANS = [
  "### Export series, part 1/3: add export (planned 2026-12-01)",
  "",
  "body one",
  "",
  "### Export series, part 2/3: add import (planned 2026-12-02) (requires Export series 1/3 landed)",
  "",
  "body two",
  "",
  "### Export series, part 3/3: add polish (planned 2026-12-03) (requires Export series 2/3 landed)",
  "",
  "body three",
].join("\n");

/** Seed the series under PLANS.md ## Planned and claim part 1 for feature-2, the shape the
 * list verbs' working-on-it cases use. */
async function seedClaimedSeries(): Promise<string> {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "PLANS.md", [{ heading: "## Planned", body: SERIES_PLANS }, { heading: "## Done" }]);
  const p1 = "Export series, part 1/3: add export (planned 2026-12-01)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  return repo;
}

test("--cancel retracts the claimed part, names the role still working on it with the abort, and frees the parts that required it", async () => {
  const repo = await seedClaimedSeries();
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--cancel", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^cancelled plan in PLANS\.md: Export series, part 1\/3: add export \(planned 2026-12-01\)$/m);
  assert.match(
    r.stdout,
    /^feature #2 is still working on it — its run goes on; `tumwater abort --role feature-2` stops it$/m,
  );
  assert.match(
    r.stdout,
    /^plan #1 required it and no longer waits on it: Export series, part 2\/3: add import \(planned 2026-12-02\) \(requires Export series 1\/3 landed\) — cancel what cannot stand alone with `tumwater plan --cancel <n>`$/m,
  );
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("part 1/3"), "the cancelled part is retracted");
  assert.ok(plans.includes("part 2/3") && plans.includes("part 3/3"), "the parts that required it remain");
  assert.equal(wakeRoles(repo), null, "a cancel wakes no one");
  assertCommittedOnMain(repo, before, "PLANS.md");
});

test("--cancel on an unclaimed entry retracts it without the working-role or released-parts notes", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: "### Export command (planned 2026-12-01)\n\nbody one" },
    { heading: "## Done" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--cancel", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^cancelled plan in PLANS\.md: Export command \(planned 2026-12-01\)$/m);
  assert.ok(!r.stdout.includes("still working on it"), "an unclaimed entry names no working role");
  assert.ok(!r.stdout.includes("no longer wait"), "a non-series entry releases no parts");
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.ok(!plans.includes("Export command"), "the entry is retracted");
  assertCommittedOnMain(repo, before, "PLANS.md");
});

// --- retire: the move, the stamps, the reason line, and the no-wake rule ---

test("--retire moves the Nth bug to BUGS.md's ## Fixed as retired with the heading stamp and audit line, committing on main without a wake", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### old duplicate (reported by the operator 2026-12-04)\n\nbody one\n\n### kept open bug (reported by the operator 2026-12-05)",
    },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--retire", "1");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^retired bug in BUGS\.md: old duplicate$/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const stamp = today();
  assert.ok(
    bugs.includes(`### old duplicate (reported by the operator 2026-12-04, retired ${stamp} by the user)`),
    "the retired heading carries the stamp inside its parenthetical",
  );
  assert.ok(bugs.includes(`**Retired ${stamp} by the user**`), "the audit line heads the retired record");
  assert.ok(bugs.indexOf("## Fixed") < bugs.indexOf("### old duplicate"), "the retired bug sits under ## Fixed");
  assert.ok(!bugs.slice(0, bugs.indexOf("## Fixed")).includes("old duplicate"), "the retired bug left ## Open");
  assert.ok(bugs.includes("### kept open bug"), "the other bug stays open");
  assert.equal(wakeRoles(repo), null, "retiring wakes no one");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("--retire --reason records the reason in the audit line and the retired heading stamp", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: "### Duplicate plan (planned 2026-12-02)\n\nbody one" },
    { heading: "## Done" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "plan", "--retire", "1", "--reason", "superseded by the rewrite");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^retired plan in PLANS\.md: Duplicate plan$/m);
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  const stamp = today();
  assert.ok(
    plans.includes(`### Duplicate plan (planned 2026-12-02, retired ${stamp} by the user)`),
    "the retired heading carries the stamp",
  );
  assert.ok(plans.includes(`**Retired ${stamp} by the user: superseded by the rewrite**`), "the reason rides the audit line");
  assert.ok(!plans.slice(0, plans.indexOf("## Done")).includes("Duplicate plan"), "the retired plan left ## Planned");
  assert.equal(wakeRoles(repo), null, "retiring wakes no one");
  assertCommittedOnMain(repo, before, "PLANS.md");
});

test("--retire on an unstamped heading adds the fresh retired parenthetical", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### Unstamped bug\n\nbody one" },
    { heading: "## Fixed" },
  ]);
  const r = await cli(repo, "bug", "--retire", "1");
  assert.equal(r.code, 0, r.stderr);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.includes(`### Unstamped bug (retired ${today()} by the user)`), "the fresh parenthetical carries the retired date");
});

// --- edit: the three forms, the unchanged no-op, the still-held note, and the commit ---

test("--edit <n> with typed text rewrites the entry in place, keeping its stamp, and commits on main", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### crash on start (reported by the operator 2026-12-01)\n\nbody one" },
    { heading: "## Fixed" },
  ]);
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--edit", "1", "the corrected symptom");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^edited bug in BUGS\.md: the corrected symptom$/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(
    bugs.includes("### the corrected symptom (reported by the operator 2026-12-01)"),
    "the rewrite keeps the entry's original stamp",
  );
  assert.ok(!bugs.includes("crash on start"), "the old heading is gone");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("--edit <n> --file takes the replacement from a file, keeping its lines, and commits on main", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### crash on start (reported by the operator 2026-12-01)" },
    { heading: "## Fixed" },
  ]);
  const dir = tmpdir("tumwater-edit-");
  const file = path.join(dir, "replacement.md");
  fs.writeFileSync(file, "Revised symptom\n\nfirst body line\n\nsecond body line\n");
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--edit", "1", "--file", file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^edited bug in BUGS\.md: Revised symptom$/m);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(
    bugs.includes("### Revised symptom (reported by the operator 2026-12-01)\n\nfirst body line\n\nsecond body line"),
    "the body is kept line for line, blank lines included",
  );
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("bare --edit <n> opens the entry as --show prints it in $VISUAL and writes the saved buffer back", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### crash on start (reported by the operator 2026-12-01)\n\nbody one" },
    { heading: "## Fixed" },
  ]);
  const dir = tmpdir("tumwater-stub-");
  // Only VISUAL is set: the row names `$VISUAL`/`$EDITOR` and editInEditor prefers VISUAL, so
  // a VISUAL-only stub pins the preferred half of that pair.
  const stub = editorStub("changed", `fs.writeFileSync(file, "New symptom\\n\\nnew body line\\n");`, { dir, varName: "VISUAL" });
  commitSeed(repo);
  const shown = (await cli(repo, "bug", "--show", "1")).stdout;
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cliWithEnv(repo, stub.env, ["bug", "--edit", "1"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^edited bug in BUGS\.md: New symptom$/m);
  assert.equal(fs.readFileSync(stub.received, "utf8").trim(), shown.trim(), "the editor received the entry as --show prints it");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.includes("### New symptom (reported by the operator 2026-12-01)\n\nnew body line"), "the saved buffer wrote back");
  assert.equal(wakeRoles(repo), null, "an edit wakes no one");
  assertCommittedOnMain(repo, before, "BUGS.md");
});

test("an unchanged buffer writes nothing: no commit, no wake, and the line says unchanged", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### crash on start (reported by the operator 2026-12-01)\n\nbody one" },
    { heading: "## Fixed" },
  ]);
  const fileBefore = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  const headBefore = sh(repo, "git", "rev-parse", "HEAD");
  const dir = tmpdir("tumwater-stub-");
  const stub = editorStub("unchanged", "", { dir, varName: "VISUAL" });
  const r = await cliWithEnv(repo, stub.env, ["bug", "--edit", "1"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^unchanged bug 1: crash on start$/m);
  assert.equal(fs.readFileSync(path.join(repo, "BUGS.md"), "utf8"), fileBefore, "the file is byte-identical");
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), headBefore, "no commit landed");
  assert.equal(wakeRoles(repo), null, "the no-op wakes no one");
});

test("--edit on an entry still held by a note says so and commits on main like a filing", async () => {
  const repo = await mutateRepo();
  writeBacklogFile(repo, "BUGS.md", [
    {
      heading: "## Open",
      body: "### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody one",
    },
    { heading: "## Fixed" },
  ]);
  const dir = tmpdir("tumwater-edit-");
  const file = path.join(dir, "replacement.md");
  // The replacement keeps the Refused note in its body, so the entry stays held after the
  // rewrite — the shape the row's "an entry still held afterwards by a note … says so" names.
  fs.writeFileSync(file, "Renamed refused bug\n\n**Refused 2026-12-05 by bugfix: not reproducible**\n\nbody one\n");
  commitSeed(repo);
  const before = sh(repo, "git", "rev-parse", "HEAD");
  const r = await cli(repo, "bug", "--edit", "1", "--file", file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^edited bug in BUGS\.md: Renamed refused bug$/m);
  assert.match(r.stdout, /still held \[blocked: refused\]: no role takes it until that clears/);
  assert.equal(wakeRoles(repo), null, "an edit wakes no one");
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.ok(bugs.includes("### Renamed refused bug (reported by the operator 2026-12-04)"), "the entry was rewritten in place");
  assertCommittedOnMain(repo, before, "BUGS.md");
});
