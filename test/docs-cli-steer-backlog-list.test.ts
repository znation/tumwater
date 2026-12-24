// Pins docs/cli.md's "Steer the project" table row's filing-and-read-only-list segment — the
// bug/plan filing contract and its commit stamp, the --list marks and their json fields, the
// --grep/--ready/--held/--older-than scoping, the follow rules, and the --done/--show reads — to
// the code
// that emits them, so a changed mark, refusal, composition rule or json field breaks a named
// case instead of silently stale-ing the doc. Emitters measured: fileAndAnnounce, bugTitleOf
// and planTitleOf in src/cli/cli-backlog.ts; listAndAnnounce, showAndAnnounce,
// renderFinishedList, activeListView, activeListJson, activeListProse and positionRuns in
// src/cli/cli-backlog-view.ts (the awaiting-recurrence wait tail lives beside them); fileBug,
// filePlan, filePlanFromText, fileBugFromText, splitEntryFile, normalizeEntryBody, the
// `reported by the user <date>` stamp of appendOperatorEntry, bugWakeText, planWakeText and
// OPERATOR_FILE_KINDS in src/backlog/backlog-write.ts; commitOperatorBacklogEdit in
// src/backlog/backlog-commit.ts under stampedSubject in src/run/commit-message.ts; holdMark,
// inProgressMark, recurrenceWaitDaysLeft, backlogHolds, backlogInProgress and backlogMarks in
// src/backlog/backlog-eligibility.ts; groupBlockedSeries and partsLabel in
// src/backlog/backlog-index-data.ts; entryMatches, fixedBugEntries, donePlanEntries and
// finishedEntries (live section then archive) in src/backlog/backlog.ts; failFollowJsonRival
// in src/cli/cli-args.ts; followView's repaint and parent-death rules in src/follow.ts; the
// dashboard payload's planHolds/bugHolds and donePlans/fixedBugs (DASHBOARD_RECENT_FINISHED)
// in src/ui/status-payload.ts; and the Plans/Bugs tabs' mark rendering and their Done/Fixed
// recently sections in the served browser script GUI_CLIENT_BACKLOG_JS in
// src/ui/gui/gui-client-backlog.ts. Part 3/4 of the row's pin; the siblings pin the row's git
// verbs, its prompt inbox family and its backlog mutations (from the `--release <n>` clause on).
// The behavior side of these commands is pinned without the doc by test/backlog.test.ts,
// test/backlog-write-list.test.ts, test/cli-backlog-list-follow.test.ts,
// test/cli-backlog-follow.test.ts, test/backlog-commit.test.ts and
// test/backlog-archive.test.ts; this file pins the doc side of the same contract and the
// doc-to-emitter link, deriving every expected value from the row text or the fixture's own
// entries — never from the emitter's own output and never by importing the emitter's constants.
// Tests only; no behavior change.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { CLI, cli } from "./helpers/cli-harness.js";
import { initializedRepo, makeRepo, sh, writeBacklogFile, writeConfig } from "./fixtures/repo-fixtures.js";
import { loadConfig } from "../src/config/config.js";
import { cliDocRowSegment, quotedClaim } from "./helpers/doc-claims.js";
import { utcDaysAgoKey } from "./helpers/oracles.js";
import { GUI_CLIENT_BACKLOG_JS } from "../src/ui/gui/gui-client-backlog.js";
import { listAndAnnounce } from "../src/cli/cli-backlog-view.js";
import { splitEntryFile } from "../src/backlog/backlog-write.js";
import { queuedRolePrompts } from "../src/inbox/inbox.js";
import { saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { entryKey } from "../src/backlog/backlog-parts.js";
import { statusPayload } from "../src/ui/status-payload.js";
import { CLEAR, followSeams, runFollowedView } from "./fixtures/follow-fixtures.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";

// --- the row and its filing-and-list segment ---

/** The clause that opens the row's filing-and-list segment: everything before it is the row's
 * operator-git-verb and prompt-inbox claims, pinned by parts 1/4 and 2/4
 * (test/docs-cli-steer-git.test.ts, test/docs-cli-steer-prompt.test.ts). */
const BUG_CLAUSE = '`tumwater bug "<symptom>"`';

/** The clause that closes the segment: the row's mutation verbs from `--release <n>` on belong
 * to part 4/4 (test/docs-cli-steer-backlog-mutate.test.ts). */
const RELEASE_CLAUSE = "`--release <n>`";

/** The row's filing-and-list segment, whitespace-collapsed: from the bug-filing clause up to
 * the release clause. A moved or renamed boundary fails by name so the slice cannot silently
 * widen into a sibling's claims. */
function backlogListSegment(): string {
  return cliDocRowSegment("Steer the project", BUG_CLAUSE, RELEASE_CLAUSE, "filing-and-list");
}

/** A list line by index for assertions: an out-of-range index reads as "", so a shortened
 * output fails the startsWith/match check beside it instead of tripping the message
 * argument's string type. */
function lineAt(lines: string[], i: number): string {
  return lines[i] ?? "";
}

// --- doc-side claims: the row says what the emitters must do ---

test("the row's filing claims: bug into BUGS.md's Open waking bugfix, plan into PLANS.md's Planned waking feature, --file's title-and-body contract", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: bug files into BUGS.md's Open and wakes bugfix",
    /`tumwater bug "<symptom>"` files a bug into BUGS\.md's Open section and wakes the bugfix role/);
  quotedClaim(segment, "docs cli.md Steer row: plan files into PLANS.md's Planned and wakes feature",
    /`tumwater plan "<title>" \[body\.\.\.\]` — or `--file <path>` \(`-` for stdin\) to file one from a markdown file, its first line the title and the rest the body, kept line for line — files a plan request into PLANS\.md's Planned section and wakes the feature role/);
});

test("the row's stamp and commit claims: reported by you, committed as tumwater(operator): File <kind>: <title> on the base branch", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: both kinds stamped as reported by you",
    /both stamped as reported by you \(the other half of `tumwater backlog`\)/);
  quotedClaim(segment, "docs cli.md Steer row: the filing commit stamp on the base branch",
    /committed to main as `tumwater\(operator\): File <kind>: <title>` when your checkout is on the base branch/);
});

test("the row's --list claims: numbered entries with their eligibility marks, the recurrence tails and the working-on-it mark", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: --list numbers entries with their eligibility marks",
    /`--list` shows a command's own entries numbered with their eligibility marks/);
  quotedClaim(segment, "docs cli.md Steer row: an awaiting-recurrence bug names the days left",
    /a bug held waiting for a recurrence also names the days left before tumwater closes it, `\(closes in N d unless it recurs\)` or `\(closes now unless it recurs\)`/);
  quotedClaim(segment, "docs cli.md Steer row: the working-on-it mark",
    /a `\[working on it: …\]` mark on an entry a role is working on/);
});

test("the row's list json, dashboard-marks and blocked-series claims", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: the --json list fields",
    /`--json` for scripts, each entry carrying `inProgress` and, for an awaiting-recurrence bug, `waitClosesInDays`/);
  quotedClaim(segment, "docs cli.md Steer row: the dashboard tabs show the same marks beside each title",
    /the dashboard's Plans\/Bugs tabs show the same marks beside each title/);
  quotedClaim(segment, "docs cli.md Steer row: a series' blocked parts show as one line naming their positions",
    /`plan --list` shows a series' blocked parts as one line naming their positions/);
});

test("the row's --grep claim: heading-or-body matches under their unfiltered numbers, the active twin of --done --grep", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: --grep keeps heading-or-body matches under unfiltered numbers",
    /`--grep <text>` on the active `--list` keeps those whose heading or body contains the text, under their unfiltered numbers — the active twin of `--list --done --grep`/);
});

test("the row's --ready and --held claims: inverse scoping, composition with --grep and --json, and their --done/--ready refusals", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: --ready keeps the unheld entries",
    /`--ready` keeps only the entries no hold keeps from being picked, under their unfiltered numbers \(composes with `--grep` and `--json`; not with `--done`\)/);
  quotedClaim(segment, "docs cli.md Steer row: --held keeps the held entries",
    /`--held` its inverse, only the entries a hold keeps from being picked, under theirs \(composes with `--grep` and `--json`; not with `--done` or `--ready`\)/);
});

test("the row's --older-than claim: age narrowing under unfiltered numbers, the undated rule, composition and the --done refusal", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: --older-than keeps the aged entries",
    /`--older-than <days>` keeps only the waiting entries whose filing stamp is at least `<days>` days old, under their unfiltered numbers/);
  quotedClaim(segment, "docs cli.md Steer row: --older-than keeps undated entries and composes with the active-list flags",
    /an undated entry is always kept — it carries no age to fail the bound; composes with `--grep`, `--ready`, `--held` and `--json`; not with `--done`/);
});

test("the row's follow claim: repaint cadence, parent-death ending, composition and the --json refusal", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: the follow repaint and its rules",
    /`tumwater plan --list \[-f\/--follow\]` and `tumwater bug --list \[-f\/--follow\]` — on the active `--list` and on `--list --done` — repaint the list every couple of seconds until Ctrl\+C or the process that started it exits, so a backgrounded follow does not outlive its parent, composing with `--ready`, `--grep` and `-n` and refusing `--json`/);
});

test("the row's --done list claims: the archive after the live file's finished sections, -n, --grep and --show --done", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: --done lists the newest finished entries",
    /`--list --done \[-n <count>\] \[--grep <text>\]` lists the newest fixed bugs or done plans instead \(read from BUGS-FIXED\.md or PLANS-DONE\.md, after any still under the live file's `## Fixed` or `## Done`\), newest first, numbered/);
  quotedClaim(segment, "docs cli.md Steer row: --done --grep keeps matches under unfiltered numbers",
    /\(`--grep` keeps those whose heading or body contains the text, under their unfiltered numbers\)/);
  quotedClaim(segment, "docs cli.md Steer row: --show <n> --done prints the Nth in full with completedOn",
    /`--show <n> --done` prints the Nth one in full \(`--json` carries each one's `completedOn` date/);
});

test("the row's dashboard 5-newest claim names the count the payload serves", () => {
  const segment = backlogListSegment();
  const match = quotedClaim(segment, "docs cli.md Steer row: the dashboard's 5 newest done plans and fixed bugs",
    /the dashboard's Plans and Bugs tabs also list the (\d+) newest done plans and fixed bugs/);
  assert.equal(match[1], "5", "the row's newest-done count is no longer 5");
});

test("the row's --show claim: the Nth entry as the markdown --edit <n> --file takes back", () => {
  const segment = backlogListSegment();
  quotedClaim(segment, "docs cli.md Steer row: --show prints the entry as --edit --file markdown",
    /`--show <n>` prints the Nth entry as the markdown file `--edit <n> --file` takes back \(`--json` for scripts\)/);
});

// --- filing: the entry, the stamp, the wake and the commit ---

test("bug filing lands under BUGS.md ## Open stamped reported by the user, wakes bugfix, and commits on main", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "bug", "mystery crash on start");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^filed bug in BUGS\.md: mystery crash on start$/m);
  assert.match(r.stdout, /wake requested for bugfix/);
  const bugs = fs.readFileSync(path.join(repo, "BUGS.md"), "utf8");
  assert.match(bugs, /### mystery crash on start \(reported by the user \d{4}-\d{2}-\d{2}\)/);
  assert.ok(
    queuedRolePrompts(repo, "bugfix").some((t) => t.includes("mystery crash on start")),
    "the wake prompt names the filed bug",
  );
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): File bug: mystery crash on start");
});

test("plan filing lands under PLANS.md ## Planned with its body, wakes feature, and commits on main", async () => {
  const repo = await initializedRepo();
  const r = await cli(repo, "plan", "Export series", "one line of body");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^filed plan in PLANS\.md: Export series$/m);
  assert.match(r.stdout, /wake requested for feature/);
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(plans, /### Export series \(reported by the user \d{4}-\d{2}-\d{2}\)\n\none line of body/);
  assert.ok(
    queuedRolePrompts(repo, "feature").some((t) => t.includes("Export series")),
    "the wake prompt names the requested plan",
  );
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): File plan: Export series");
});

test("plan --file takes the title from the first line and keeps the body line for line", async () => {
  const repo = await initializedRepo();
  const file = path.join(repo, "plan.md");
  fs.writeFileSync(file, "# Export series\n\nfirst body line\n\nsecond body line\n");
  const r = await cli(repo, "plan", "--file", file);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^filed plan in PLANS\.md: Export series$/m);
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  // The body kept line for line: the inner blank line between the two body lines survives.
  assert.match(
    plans,
    /### Export series \(reported by the user \d{4}-\d{2}-\d{2}\)\n\nfirst body line\n\nsecond body line/,
  );
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): File plan: Export series");
});

test("plan --file - reads the entry from stdin", async () => {
  const repo = await initializedRepo();
  const stdin = spawnSync(process.execPath, [CLI, "plan", "--file", "-"], {
    cwd: repo, timeout: 20_000, input: "# From stdin\n\nstdin body line\n", encoding: "utf8",
  });
  assert.equal(stdin.status, 0, stdin.stderr);
  assert.match(stdin.stdout, /^filed plan in PLANS\.md: From stdin$/m);
  const plans = fs.readFileSync(path.join(repo, "PLANS.md"), "utf8");
  assert.match(plans, /### From stdin \(reported by the user \d{4}-\d{2}-\d{2}\)\n\nstdin body line/);
  assert.equal(sh(repo, "git", "log", "-1", "--format=%s"), "tumwater(operator): File plan: From stdin");
});

test("off the base branch the filing is rolled back to its committed state", async () => {
  const repo = await initializedRepo();
  const head = sh(repo, "git", "rev-parse", "HEAD");
  sh(repo, "git", "checkout", "-q", "-b", "side");
  // The base branch is what commitOperatorBacklogEdit compares the checkout against; without
  // it the config's baseBranch stays unset and the checked-out branch is its own target.
  const cfg = loadConfig(repo);
  cfg.baseBranch = "main";
  writeConfig(repo, cfg);
  const r = await cli(repo, "bug", "q");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /warning: the BUGS\.md write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it/);
  assert.equal(sh(repo, "git", "rev-parse", "HEAD"), head, "no commit landed on the checkout's branch");
  assert.ok(!sh(repo, "git", "status", "--porcelain").includes("BUGS.md"), "the write rolled back");
});

// --- the active list: marks, json fields, --grep, --ready/--held and their refusals ---

/** The three-part series fixture: part 1 eligible, parts 2–3 blocked by their still-planned
 * prerequisites — the plan list the row's blocked-series line and claim cases read. */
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

/** The open-bug fixture the list cases seed: a refused bug, the two awaiting-recurrence waits
 * (the row's two tail shapes — a 2-day-old wait with 5 days left and a 7-day-old wait closed
 * out), a heading match and a body match for --grep's case-insensitive rule, and a plain bug. */
function listBugs(): string {
  return [
    "### refused bug (reported by the operator 2026-12-04)",
    "",
    "**Refused 2026-12-04 by bugfix: not reproducible.**",
    "",
    "### waiting one (reported by the operator 2026-12-05)",
    "",
    `**Needs review ${utcDaysAgoKey(2)} by bugfix: waiting for the next failure**`,
    "",
    "### waiting two (reported by the operator 2026-12-06)",
    "",
    `**Needs review ${utcDaysAgoKey(7)} by bugfix: waiting for the next failure**`,
    "",
    "### zebra crash on start (reported by the operator 2026-12-07)",
    "",
    "body four",
    "",
    "### plain open bug (reported by the operator 2026-12-08)",
    "",
    "Feed the Zebra with care.",
  ].join("\n");
}

function seedListRepo(): string {
  const repo = makeRepo();
  writeBacklogFile(repo, "PLANS.md", [{ heading: "## Planned", body: SERIES_PLANS }, { heading: "## Done" }]);
  writeBacklogFile(repo, "BUGS.md", [{ heading: "## Open", body: listBugs() }, { heading: "## Fixed" }]);
  return repo;
}

test("the active list numbers entries with their eligibility marks", async () => {
  const repo = seedListRepo();
  const bugs = await cli(repo, "bug", "--list");
  assert.equal(bugs.code, 0, bugs.stderr);
  const bugLines = bugs.stdout.trimEnd().split("\n");
  assert.equal(bugLines[0], "open bugs in BUGS.md:");
  assert.ok(bugLines[1]!.startsWith("1. refused bug (reported by the operator 2026-12-04) [blocked: refused]"), lineAt(bugLines, 1));
  assert.match(bugLines[1]!, / · since 2026-12-04 \(\d+d\)$/, "the entry's own filing date rides the tail");
  assert.ok(bugLines[4]!.startsWith("4. zebra crash on start (reported by the operator 2026-12-07) ·"), lineAt(bugLines, 4));
  assert.ok(bugLines[5]!.startsWith("5. plain open bug (reported by the operator 2026-12-08) ·"), lineAt(bugLines, 5));

  const plans = await cli(repo, "plan", "--list");
  assert.equal(plans.code, 0, plans.stderr);
  const planLines = plans.stdout.trimEnd().split("\n");
  assert.equal(planLines[0], "planned features in PLANS.md:");
  assert.ok(planLines[1]!.startsWith("1. Export series, part 1/3: add export (planned 2026-12-01) ·"), lineAt(planLines, 1));
  // The two blocked parts compress to one line naming their positions, as the row claims.
  assert.match(planLines[2]!, /^2–3\. Export series, 2 blocked parts \([^)]*\) \[blocked: each waits on an earlier part\]$/, lineAt(planLines, 2));
  assert.match(plans.stdout, /\(each blocked series is one line; --show <n> prints a part, --json lists every entry\)/);
});

test("an awaiting-recurrence bug names the days left in both tail shapes", async () => {
  const repo = seedListRepo();
  const r = await cli(repo, "bug", "--list");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.ok(
    lines[2]!.startsWith("2. waiting one (reported by the operator 2026-12-05) [blocked: waiting for a recurrence] (closes in 5 d unless it recurs)"),
    lineAt(lines, 2),
  );
  assert.ok(
    lines[3]!.startsWith("3. waiting two (reported by the operator 2026-12-06) [blocked: waiting for a recurrence] (closes now unless it recurs)"),
    lineAt(lines, 3),
  );
});

test("the working-on-it mark rides the entry a role is working on", async () => {
  const repo = seedListRepo();
  const p1 = "Export series, part 1/3: add export (planned 2026-12-01)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const r = await cli(repo, "plan", "--list");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.match(lines[1]!, /^1\. Export series, part 1\/3: add export \(planned 2026-12-01\) \[working on it: [^\]]+\]/, lineAt(lines, 1));
  assert.match(lines[1]!, /\[working on it: feature #2\]/, "the mark names the claiming instance");
  assert.ok(!lines[2]!.includes("[working on it:"), "the blocked part carries no claim mark");
});

test("--json carries inProgress and waitClosesInDays only where the row names them", async () => {
  const repo = seedListRepo();
  const p1 = "Export series, part 1/3: add export (planned 2026-12-01)";
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const bugs = JSON.parse((await cli(repo, "bug", "--list", "--json")).stdout) as {
    entries: { position: number; hold: unknown; inProgress: string | null; waitClosesInDays?: number }[];
  };
  assert.deepEqual(bugs.entries.map((e) => e.hold), ["refused", "awaiting-recurrence", "awaiting-recurrence", null, null]);
  assert.deepEqual(bugs.entries.map((e) => e.inProgress), [null, null, null, null, null]);
  assert.equal(bugs.entries[1]!.waitClosesInDays, 5, "the 2-day-old wait has 5 days left");
  assert.equal(bugs.entries[2]!.waitClosesInDays, 0, "the 7-day-old wait closes now");
  assert.equal("waitClosesInDays" in bugs.entries[0]!, false, "a refused bug carries no wait figure");
  assert.equal("waitClosesInDays" in bugs.entries[3]!, false, "an eligible bug carries no wait figure");

  const plans = JSON.parse((await cli(repo, "plan", "--list", "--json")).stdout) as {
    entries: { position: number; inProgress: string | null }[];
  };
  assert.deepEqual(plans.entries.map((e) => e.inProgress), ["feature-2", null, null]);
});

test("--grep keeps heading-or-body matches under their unfiltered numbers", async () => {
  const repo = seedListRepo();
  const r = await cli(repo, "bug", "--list", "--grep", "zebra");
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines[0], "open bugs in BUGS.md:");
  assert.ok(lines[1]!.startsWith("4. zebra crash on start"), lineAt(lines, 1));
  // The body-only match keeps its unfiltered number (5), and the case-insensitive rule matches
  // "Zebra" in the body.
  assert.ok(lines[2]!.startsWith("5. plain open bug"), lineAt(lines, 2));
  assert.ok(!r.stdout.includes("refused bug"), "the non-match is dropped");
});

test("--ready and --held keep opposite sets under their unfiltered numbers, composing with --grep and --json", async () => {
  const repo = seedListRepo();
  let r = await cli(repo, "bug", "--list", "--ready");
  assert.equal(r.code, 0, r.stderr);
  let lines = r.stdout.trimEnd().split("\n");
  assert.equal(lines[0], "open bugs in BUGS.md:");
  assert.ok(lines[1]!.startsWith("4. zebra crash on start"), lineAt(lines, 1));
  assert.ok(lines[2]!.startsWith("5. plain open bug"), lineAt(lines, 2));
  assert.equal(lines[3], "(3 held entries hidden; run `tumwater bug --list` to see them)");

  r = await cli(repo, "bug", "--list", "--held");
  lines = r.stdout.trimEnd().split("\n");
  assert.ok(lines[1]!.startsWith("1. refused bug"), lineAt(lines, 1));
  assert.ok(lines[2]!.startsWith("2. waiting one"), lineAt(lines, 2));
  assert.ok(lines[3]!.startsWith("3. waiting two"), lineAt(lines, 3));
  assert.equal(lines[4], "(2 unheld entries hidden; run `tumwater bug --list` to see them)");

  // --ready composes with --grep: only the unheld matches survive, under their numbers.
  r = await cli(repo, "bug", "--list", "--ready", "--grep", "plain");
  assert.match(r.stdout, /^open bugs in BUGS\.md:\n5\. plain open bug/);
  r = await cli(repo, "bug", "--list", "--ready", "--grep", "refused");
  assert.equal(r.stdout, 'no open bugs ready (1 held; run `tumwater bug --list` to see them)\n');
  // --held composes with --json: the held matches with their holds and positions.
  const held = JSON.parse((await cli(repo, "bug", "--list", "--held", "--json")).stdout) as {
    entries: { position: number; hold: unknown }[];
  };
  assert.deepEqual(held.entries.map((e) => e.position), [1, 2, 3]);
  assert.equal(held.entries[0]!.hold, "refused");
  const ready = JSON.parse((await cli(repo, "bug", "--list", "--ready", "--json")).stdout) as {
    entries: { position: number; hold: unknown }[];
  };
  assert.deepEqual(ready.entries.map((e) => e.position), [4, 5]);
  assert.deepEqual(ready.entries.map((e) => e.hold), [null, null]);
});

test("the composition refusals: --ready/--held with --done, --ready with --held, -n without --done", async () => {
  const repo = seedListRepo();
  let r = await cli(repo, "bug", "--list", "--ready", "--done");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--ready needs the active list \(finished entries carry no holds\)/);
  r = await cli(repo, "bug", "--list", "--held", "--done");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--held needs the active list \(finished entries carry no holds\)/);
  r = await cli(repo, "bug", "--list", "--ready", "--held");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--ready and --held are mutually exclusive: each keeps the entries the other hides/);
  r = await cli(repo, "bug", "--list", "-n", "5");
  assert.equal(r.code, 1);
  assert.match(r.stderr, /-n needs --done \(it limits the finished entries listed\)/);
});

// --- the dashboard: the payload's marks and the 5-newest finished lists ---

test("the dashboard's Plans/Bugs tabs carry the same marks beside each title", async () => {
  const repo = makeRepo();
  const p1 = "claimed plan (planned 2026-12-01)";
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: `### ${p1}\n\nbody\n\n### plain plan (planned 2026-12-02)\n\nbody` },
    { heading: "## Done" },
  ]);
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### refused bug (reported by the operator 2026-12-04)\n\n**Refused 2026-12-04 by bugfix: not reproducible.**" },
    { heading: "## Fixed" },
  ]);
  saveRunnerState(repo, {
    ...loadRunnerState(repo, "feature-2"),
    claim: { file: "PLANS.md", key: entryKey(p1), title: p1, at: 1, source: "assigned" },
  });
  const payload = await statusPayload(repo, Date.now(), null, path.join(repo, "no-models.json"));
  const held = payload as { planHolds: string[]; bugHolds: string[] };
  assert.match(held.planHolds[0]!, /\[working on it: feature #2\]/, "the claim's mark rides the payload");
  assert.equal(held.planHolds[1], "", "an eligible unclaimed entry carries no mark");
  assert.match(held.bugHolds[0]!, /\[blocked: /, "the refused bug's hold mark rides the payload");
  // The served script paints each payload mark beside its title, and the blocked rows under a
  // divider — the tab's half of the row's "same marks beside each title" claim.
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('const holds = key === "plans" ? (d.planHolds || []) : key === "bugs" ? (d.bugHolds || []) : [];'));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('const mark = holds[i] || "";'));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes(`(mark ? "<span class='li-meta'>" + esc(mark.trim()) + "</span>" : "")`));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes("Blocked ("));
});

test("the dashboard's Plans and Bugs tabs list the 5 newest done plans and fixed bugs", async () => {
  const repo = makeRepo();
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: "### open plan (planned 2026-12-13)\n\nbody" },
    { heading: "## Done", body: "### live done plan (planned 2026-12-01, done 2026-12-13)\n\nbody" },
  ]);
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open", body: "### open bug (reported by the operator 2026-12-13)\n\nbody" },
    { heading: "## Fixed", body: "### live fixed bug (found by the qa role 2026-12-01; fixed 2026-12-13)\n\nbody" },
  ]);
  const archivePlans = ["# Done plans", "", "## Done", ""];
  const archiveBugs = ["# Fixed bugs", "", "## Fixed", ""];
  for (let i = 1; i <= 6; i++) {
    const d = `2026-12-${String(12 - i).padStart(2, "0")}`;
    archivePlans.push(`### archived done plan ${i} (planned 2026-11-01, done ${d})`, "", "body", "");
    archiveBugs.push(`### archived fixed bug ${i} (found by the qa role 2026-11-01; fixed ${d})`, "", "body", "");
  }
  fs.writeFileSync(path.join(repo, "PLANS-DONE.md"), archivePlans.join("\n"));
  fs.writeFileSync(path.join(repo, "BUGS-FIXED.md"), archiveBugs.join("\n"));
  const match = quotedClaim(backlogListSegment(), "docs cli.md Steer row: the dashboard's 5 newest",
    /the dashboard's Plans and Bugs tabs also list the (\d+) newest done plans and fixed bugs/);
  const claimed = Number(match[1]);
  const payload = await statusPayload(repo, Date.now(), null, path.join(repo, "no-models.json"));
  const done = payload as { donePlans: { completedOn: string | null }[]; fixedBugs: { completedOn: string | null }[] };
  // Six finished entries per file; the tabs carry the row's count of them, the live file's own
  // finished entry first, then the archive's newest — the payload's order the client paints.
  assert.equal(done.donePlans.length, claimed);
  assert.deepEqual(done.donePlans.map((e) => e.completedOn), ["2026-12-13", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08"]);
  assert.equal(done.fixedBugs.length, claimed);
  assert.deepEqual(done.fixedBugs.map((e) => e.completedOn), ["2026-12-13", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08"]);
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('const finished = (key === "plans" ? (d.donePlans || []) : key === "bugs" ? (d.fixedBugs || []) : [])'));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes('(key === "plans" ? "Done recently" : "Fixed recently")'));
  assert.ok(GUI_CLIENT_BACKLOG_JS.includes(`esc((key === "plans" ? "done " : "fixed ") + f.completedOn)`));
});

// --- follow: the repaint rules on the active and --done lists ---

test("plan --list -f composes with --ready and repaints until its parent exits", async (t: TestContext) => {
  const repo = seedListRepo();
  const parent = { value: 4242 };
  const out = await runFollowedView(
    t,
    (seams) => listAndAnnounce(repo, ["-f", "--ready"], "plan", "PLANS.md", "Planned", seams),
    followSeams(() => parent.value),
    (o) => (o.match(/part 1\/3/g) ?? []).length,
    2,
    () => (parent.value = 1),
  );
  assert.match(out, /planned features in PLANS\.md:/);
  assert.match(out, /1\. Export series, part 1\/3/);
  assert.match(out, /2 held entries hidden; run `tumwater plan --list` to see them/);
  assert.ok(!out.includes("blocked parts"), "the blocked parts stay out of a --ready follow");
  assert.ok(!out.includes(CLEAR), "non-TTY shape has no clear-screen");
});

test("bug --list --done -f -n repaints the finished list under its count until its parent exits", async (t: TestContext) => {
  const repo = makeRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open" },
    { heading: "## Fixed", body: "### live fixed bug (found by the qa role 2026-12-01; fixed 2026-12-13)\n\nbody" },
  ]);
  fs.writeFileSync(
    path.join(repo, "BUGS-FIXED.md"),
    [
      "# Fixed bugs", "", "## Fixed", "",
      "### archived bug one (found by the qa role 2026-11-01; fixed 2026-12-08)", "", "body", "",
      "### archived bug two (found by the qa role 2026-10-01; fixed 2026-11-15)", "", "body", "",
    ].join("\n"),
  );
  const parent = { value: 4242 };
  const out = await runFollowedView(
    t,
    (seams) => listAndAnnounce(repo, ["--done", "-f", "-n", "1"], "bug", "BUGS.md", "Open", seams),
    followSeams(() => parent.value),
    (o) => (o.match(/live fixed bug/g) ?? []).length,
    2,
    () => (parent.value = 1),
  );
  assert.match(out, /fixed bugs in BUGS\.md, newest first:/);
  assert.match(out, /1\. live fixed bug/);
  assert.match(out, /\(2 older; -n 3 shows more\)/);
  assert.ok(!out.includes("archived bug"), "-n 1 limits the frames to the newest entry");
});

test("plan --list -f --json is refused before anything prints", async () => {
  const repo = seedListRepo();
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => listAndAnnounce(repo, ["-f", "--json"], "plan", "PLANS.md", "Planned", { ppid: () => 4242, intervalMs: 5 }));
    assert.match(err, /plan --list --json prints one document; -f\/--follow repaints a live view — drop one of them/);
    assert.equal(cap.out(), "", "no frame and no JSON document printed");
  } finally {
    cap.restore();
  }
});

// --- the finished lists and --show ---

/** The finished-entry fixture both files carry: the live file's own `## Fixed`/`## Done` entry
 * (newest) plus two archived ones, the order `finishedEntries` reads — live section first,
 * then the archive. */
function seedFinishedRepo(): string {
  const repo = makeRepo();
  writeBacklogFile(repo, "BUGS.md", [
    { heading: "## Open" },
    { heading: "## Fixed", body: "### live fixed bug (found by the qa role 2026-12-01; fixed 2026-12-13)\n\nlive body" },
  ]);
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned" },
    { heading: "## Done", body: "### live done plan (planned 2026-12-01, done 2026-12-12)\n\nlive plan body" },
  ]);
  fs.writeFileSync(
    path.join(repo, "BUGS-FIXED.md"),
    [
      "# Fixed bugs", "", "## Fixed", "",
      "### archived newest bug (found by the qa role 2026-11-01; fixed 2026-12-08)", "", "archived body zebra", "",
      "### archived older bug (found by the qa role 2026-10-01; fixed 2026-11-15)", "", "body", "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(repo, "PLANS-DONE.md"),
    [
      "# Done plans", "", "## Done", "",
      "### archived newest plan (planned 2026-11-01, done 2026-12-07)", "", "body", "",
      "### archived older plan (planned 2026-10-01, done 2026-11-14)", "", "body", "",
    ].join("\n"),
  );
  return repo;
}

test("--list --done reads the archive after the live file's finished sections, newest first and numbered", async () => {
  const repo = seedFinishedRepo();
  const bugs = await cli(repo, "bug", "--list", "--done");
  assert.equal(bugs.code, 0, bugs.stderr);
  assert.equal(
    bugs.stdout,
    [
      "fixed bugs in BUGS.md, newest first:",
      "1. live fixed bug (found by the qa role 2026-12-01; fixed 2026-12-13)",
      "2. archived newest bug (found by the qa role 2026-11-01; fixed 2026-12-08)",
      "3. archived older bug (found by the qa role 2026-10-01; fixed 2026-11-15)",
      "",
    ].join("\n"),
  );
  const plans = await cli(repo, "plan", "--list", "--done");
  assert.equal(plans.code, 0, plans.stderr);
  assert.equal(
    plans.stdout,
    [
      "done plans in PLANS.md, newest first:",
      "1. live done plan (planned 2026-12-01, done 2026-12-12)",
      "2. archived newest plan (planned 2026-11-01, done 2026-12-07)",
      "3. archived older plan (planned 2026-10-01, done 2026-11-14)",
      "",
    ].join("\n"),
  );
  // -n limits the shown entries and counts the rest; --grep keeps matches under their
  // unfiltered numbers.
  const limited = await cli(repo, "bug", "--list", "--done", "-n", "1");
  assert.equal(limited.stdout, "fixed bugs in BUGS.md, newest first:\n1. live fixed bug (found by the qa role 2026-12-01; fixed 2026-12-13)\n(2 older; -n 3 shows more)\n");
  const grepped = await cli(repo, "bug", "--list", "--done", "--grep", "zebra");
  assert.equal(
    grepped.stdout,
    'fixed bugs in BUGS.md matching "zebra", newest first:\n2. archived newest bug (found by the qa role 2026-11-01; fixed 2026-12-08)\n',
  );
});

test("--show <n> --done prints the Nth in full and --json carries its completedOn", async () => {
  const repo = seedFinishedRepo();
  const r = await cli(repo, "bug", "--show", "2", "--done");
  assert.equal(r.code, 0, r.stderr);
  assert.equal(
    r.stdout,
    "archived newest bug (found by the qa role 2026-11-01; fixed 2026-12-08)\n\narchived body zebra\n",
  );
  const j = await cli(repo, "bug", "--show", "2", "--done", "--json");
  assert.equal(j.code, 0, j.stderr);
  const parsed = JSON.parse(j.stdout) as { position: number; title: string; body: string; completedOn: string | null };
  assert.equal(parsed.position, 2);
  assert.equal(parsed.title, "archived newest bug (found by the qa role 2026-11-01; fixed 2026-12-08)");
  assert.equal(parsed.body, "archived body zebra");
  assert.equal(parsed.completedOn, "2026-12-08", "the heading's fixed date rides the json");
  const plan = JSON.parse((await cli(repo, "plan", "--show", "1", "--done", "--json")).stdout) as { completedOn: string | null };
  assert.equal(plan.completedOn, "2026-12-12", "a done plan's heading date reads the same way");
});

test("--show <n> prints the entry as the markdown --edit <n> --file takes back", async () => {
  const repo = makeRepo();
  writeBacklogFile(repo, "PLANS.md", [
    { heading: "## Planned", body: "### Export series (planned 2026-12-01)\n\nfirst body line\n\nsecond body line" },
    { heading: "## Done" },
  ]);
  const r = await cli(repo, "plan", "--show", "1");
  assert.equal(r.code, 0, r.stderr);
  // The prose is the title, a blank line, then the body — the stamp stripped from the title.
  assert.equal(r.stdout, "Export series\n\nfirst body line\n\nsecond body line\n");
  // The row's round-trip claim: the markdown `--edit <n> --file` takes back splits from the
  // same first-line-title rule and keeps the body line for line.
  const split = splitEntryFile(r.stdout);
  assert.equal(split.title, "Export series");
  assert.equal(split.body, "first body line\n\nsecond body line");
  const j = await cli(repo, "plan", "--show", "1", "--json");
  assert.equal(j.code, 0, j.stderr);
  const parsed = JSON.parse(j.stdout) as { position: number; title: string; body: string; hold: unknown };
  assert.equal(parsed.position, 1);
  assert.equal(parsed.title, "Export series");
  assert.equal(parsed.body, "first body line\n\nsecond body line");
  assert.equal(parsed.hold, null);
});
