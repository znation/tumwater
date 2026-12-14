// Pins docs/cli.md's "Audit" table row's report-FORM claims — `tumwater report --role`
// scoping, the `--since`/`--until` trailing window with its comparison line and
// `priorTotals`, the day forms' `-f/--follow`, `--json`, and the `--failures` failure
// digest — to the code that emits them, so a changed scoping rule, window rule, comparison
// wording, digest label or json field breaks a named case instead of silently stale-ing the
// doc. Part 6/6 of the Audit row pin — the siblings take the row's invocation and check
// list, the doctor repair flags, the usage-and-cost core, the outcome tallies, and the
// model-qualified tallies and totals cells in their own files.
// Measured 2026-12-13 against: cmdReport's day/`--since`/`--failures` dispatch in
// src/report/report.ts over parseSinceUntilFlags/failUntilShorterThanSince/failFollowSinceRival/
// failFollowJsonRival/failRivalShapes in src/cli/cli-args.ts, parseFollowFlag in
// src/cli/cli-flag-specs.ts and cmdReportCase's rejectUnknownArgs vocabulary in src/cli.ts;
// collectReportSince/sinceScopedTotals/foldSinceWindow in src/report/report-since-data.ts and
// renderSinceReportMarkdown/pushSinceSummary/comparisonLine/promptComparisonCell/comparisonClause
// in src/report/report-since-render.ts (the window totals, the prior-window span and the
// comparison line's pair order and omission rules); scopeBases/foldBaseRoles/roleSum/
// narrowToRole/scopedByRole in src/report/report-fold.ts (the role scoping and its
// zero-means-absent rule); gateHeldMs/providerHoldMs/roleCapHeldMs in src/report/report-holds.ts
// and heldByGatesLine/rankedHoldLine/pushReportSummary/totalsLine/mergeShareLine in
// src/report/report-render.ts (the held lines, the totals voice and the merge-share line);
// applyRoleDay/applyCompletionAndFilingCounts/foldSeriesTotals in src/report/report-data.ts
// (the scoped day series and its team-only backlog tallies); eventWindowCovers/sinceWindowTiming/
// readWindowEvents in src/events/event-window.ts (the coverage proof the comparison's
// absence rule reads); collectFailureReport/collectFailureReportSince/assembleFailureReport/
// failedRunsByModelCounts in src/failure/failure-data.ts, timeAndSpend and its attested-span
// medians in src/failure/failure-time-spend.ts, promptModelStatsFor in
// src/failure/failure-prompt-stats.ts and renderFailureMarkdown/spendCell/medianSuffix/
// estimatedSuffix/pushLossCauses/pushLossCausesBySpend/pushPromptModelStats/pushFailedRunsByModel/
// renderClusters in src/failure/failure-render.ts with the shapes in src/failure/failure-types.ts
// (the digest's sections); durationLabel/spanLabel/trailingWindowLine in src/text/duration.ts,
// compactTokens/usd/wholePercent in src/text/format.ts, plural in src/text/phrases.ts and
// markdownTable in src/text/markdown.ts (the display forms the assertions derive). The fixtures
// are test/fixtures/log-fixtures.ts's writeEvents seeds into the repos
// test/fixtures/repo-fixtures.ts's makeRepo builds, with the relative-clock oracles
// test/helpers/oracles.ts's ago/todayTs/atLocalTs. Every expected value is derived from the
// fixture's own events or the row text, never from the emitter's own output. The writer-side
// rules these forms read are already pinned without the doc by test/report-cli.test.ts,
// test/report-follow.test.ts and the since-side pins in test/report.test.ts (the row's own
// reference to a test/report-since.test.ts names no such file — the `--since` behavior pins
// live in test/report.test.ts); this file pins the doc's claims about the same emitters.
// Tests only; no behavior change.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { cmdReport } from "../src/report/report.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { ago, atLocalTs, todayTs, HOUR } from "./helpers/oracles.js";
import { captureStdout, expectFailAsync } from "./helpers/exit-capture.js";
import { followSeams, runFollowedView } from "./fixtures/follow-fixtures.js";

const MIN = 60_000;
const DAY = 24 * HOUR;

/** The "Audit" table row with its whitespace collapsed — every claim below reads it. */
function auditRow(): string {
  return cliDocRowText("Audit");
}

/** Drive cmdReport inside a runInCliIo capture: the stdout text the CLI prints and the exit
 * code. The non-follow forms below never fail on a fixture repo, so the code stays 0 in every
 * success case — the capture keeps the seam honest. */
async function reportRun(root: string, args: string[]): Promise<{ out: string; code: number }> {
  let out = "";
  const io: CliIo = { cwd: root, out: (text) => void (out += text), err: () => {} };
  let code = 0;
  try {
    await runInCliIo(io, () => cmdReport(root, args));
  } catch (e) {
    code = (e as { code?: number }).code ?? 1;
  }
  return { out, code };
}

/** The report's `--json` payload for the args below — the day ReportData, the SinceReport or
 * the FailureReportData, per the form's own dispatch. */
async function reportJson(root: string, args: string[]): Promise<Record<string, unknown>> {
  const r = await reportRun(root, [...args, "--json"]);
  assert.equal(r.code, 0, `expected exit 0 for report ${args.join(" ")}:\n${r.out}`);
  return JSON.parse(r.out) as Record<string, unknown>;
}

/** One report line by its bold label, or undefined when the form printed no such line —
 * the zero-means-absent rule's read side. */
function lineOf(out: string, label: string): string | undefined {
  return out.split("\n").find((l) => l.startsWith(`**${label}:**`));
}

/** The line directly under the `**Totals:**` line — the comparison line's seat. */
function lineAfterTotals(out: string): string | undefined {
  const lines = out.split("\n");
  const i = lines.findIndex((l) => l.startsWith("**Totals:**"));
  assert.ok(i >= 0, "the form printed no totals line");
  return lines[i + 1];
}

/** One fixture event: the writer's role id rides the legacy `loop` field the reader maps to
 * `source` (the same shape report-cli.test.ts seeds), stamped `ts`. */
function ev(ts: number, role: string, rest: Record<string, unknown>): Record<string, unknown> {
  return { ts, loop: role, ...rest }; // retired-name-ok: legacy event field in a fixture
}

/** Run cmdReport and assert it fails with the one message the row's rule names — the shared
 * fail() exit the rival/cap/pair guards throw, captured over stdout so nothing prints. */
async function expectReportFail(root: string, args: string[], pattern: RegExp): Promise<void> {
  const cap = captureStdout();
  try {
    const err = await expectFailAsync(() => cmdReport(root, args));
    assert.match(err, pattern, `report ${args.join(" ")} failed with the wrong sentence`);
    assert.equal(cap.out(), "", "a refused report still printed a document");
  } finally {
    cap.restore();
  }
}

// ---- the --role scoping ----

test("the row's --role day scoping: scopes the day report to the listed roles' runs, tokens, cost and commits, summed with one by-role entry per listed role; merge runs and backlog tallies team-wide and omitted", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the --role scoping claim",
    /`tumwater report --role <id>\[,<id>\.\.\.\]` \(scopes the day or `--since` report to the listed roles' runs, tokens, cost, and commits, summed with one by-role entry per listed role; merge runs and backlog tallies are team-wide and omitted/,
  );
  const root = makeRepo();
  // feature ($0.25), feature-2 ($0.125) and bugfix ($0.0625) runs — the instance folds into
  // its base — plus the merge slot's events: the `merged` commit and its `merge_done`
  // outcome ($0.03, 200 tokens), the pair the merge slot writes for one landed change. The
  // team report sums the merge spend into its totals and names it on the merge-share line;
  // the scoped report sums only the listed base roles and omits both. Costs are exact binary
  // fractions so the sums below are float-exact.
  writeEvents(root, [
    ev(todayTs(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000, costUsd: 0.25 }),
    ev(todayTs(4 * HOUR), "feature-2", { type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.125 }),
    ev(todayTs(3 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 300, costUsd: 0.0625 }),
    ev(todayTs(2 * HOUR), "feature", { type: "merged", commit: "abc12345" }),
    ev(todayTs(2 * HOUR), "feature", { type: "merge_done", commit: "abc12345", summary: "x", tokens: 200, costUsd: 0.03 }),
  ]);
  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(team.code, 0);
  assert.equal(
    lineOf(team.out, "Totals"),
    "**Totals:** 2000 output tokens · 3 runs · 1 commits · $0.47 · 0 features done · 0 bugs fixed",
    "the team totals line no longer sums the merge slot's spend into the window",
  );
  assert.ok(
    team.out.includes("of which merge runs: 1 runs · 200 tokens · $0.03 (reviewer + conflict resolution)"),
    "the team report no longer names the merge share under its totals line",
  );
  assert.equal(
    lineOf(team.out, "Runs by role"),
    "**Runs by role:** bugfix — 1 · feature — 1 · feature-2 — 1",
    "the team runs-by-role line no longer names each role id as written",
  );

  // The scoped report: the two listed base roles' runs/tokens/cost/commits summed, one
  // by-role entry per listed role (feature-2 folded into feature), the merge spend and the
  // backlog tallies omitted — the totals line ends at the cost and the scope note states it.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature,bugfix"]);
  assert.equal(scoped.code, 0);
  assert.equal(
    lineOf(scoped.out, "Totals"),
    "**Totals:** 1800 output tokens · 3 runs · 1 commits · $0.44",
    "the scoped totals line no longer drops the merge slot's cells or keeps the backlog cells",
  );
  assert.ok(!scoped.out.includes("of which merge runs"), "a scoped report still prints the merge share");
  assert.ok(
    scoped.out.includes(
      "role scope: merge runs and backlog tallies (features done / bugs fixed / plans added / bugs filed) are team-wide and omitted",
    ),
    "a scoped report no longer states the team-wide omission",
  );
  assert.equal(
    lineOf(scoped.out, "Runs by role"),
    "**Runs by role:** feature — 2 · bugfix — 1",
    "the scoped runs-by-role line no longer carries one entry per listed role",
  );
  const scopedJson = await reportJson(root, ["--days", "2", "--role", "feature,bugfix"]);
  const totals = scopedJson.totals as {
    tokensOut: number;
    runs: number;
    commits: number;
    costUsd: number;
    featuresDone: number;
    bugsFixed: number;
    mergeRuns: number;
  };
  assert.equal(totals.tokensOut, 1_800, "the scoped day totals no longer sum the listed roles' tokens");
  assert.equal(totals.runs, 3, "the scoped day totals no longer sum the listed roles' runs");
  assert.equal(totals.commits, 1, "the scoped day totals no longer sum the listed roles' commits");
  assert.equal(totals.costUsd, 0.4375, "the scoped day totals no longer sum the listed roles' cost");
  assert.equal(totals.featuresDone, 0, "a scoped day report still counts backlog completions");
  assert.equal(totals.bugsFixed, 0, "a scoped day report still counts backlog fixes");
  assert.equal(totals.mergeRuns, 0, "a scoped day report still counts merge runs");
});

test("the row's --role --since scoping: scopes the --since report to the listed roles' runs, tokens, cost and commits, summed with one by-role entry per listed role", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the --role --since scoping claim",
    /`tumwater report --role <id>\[,<id>\.\.\.\]` \(scopes the day or `--since` report to the listed roles' runs, tokens, cost, and commits/,
  );
  const root = makeRepo();
  // Two roles inside a 4h window: the bugfix scope sums only bugfix's run, and the report
  // names its scope the way the day shape does.
  writeEvents(root, [
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000, costUsd: 0.25 }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 200, costUsd: 0.0625 }),
  ]);
  const json = await reportJson(root, ["--role", "bugfix", "--since", "4h"]);
  assert.equal(json.role, "bugfix", "the scoped --since report no longer names its scope");
  const totals = json.totals as { tokensOut: number; runs: number; commits: number; costUsd: number };
  assert.equal(totals.tokensOut, 200, "the scoped --since totals no longer sum the scoped role's tokens");
  assert.equal(totals.runs, 1, "the scoped --since totals no longer sum the scoped role's runs");
  assert.equal(totals.costUsd, 0.0625, "the scoped --since totals no longer sum the scoped role's cost");
  const scoped = await reportRun(root, ["--role", "bugfix", "--since", "4h"]);
  assert.equal(
    lineOf(scoped.out, "Runs by role"),
    "**Runs by role:** bugfix — 1",
    "the scoped --since runs-by-role line no longer carries one entry per listed role",
  );
});

test("the row's --role --failures scoping: with --failures, scopes the failure digest to those roles too", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the --role --failures scoping claim",
    /with `--failures`, scopes the failure digest to those roles too\)/,
  );
  const root = makeRepo();
  // One error-class run per role, each start naming its model: the team digest ranks both
  // models' failing runs; the feature-scoped digest carries only feature's outcomes and no
  // model line at all (a model is not a role).
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 1, result: "error", error: "boom" }),
    ev(todayTs(HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "error", error: "boom" }),
  ]);
  const teamJson = await reportJson(root, ["--failures"]);
  assert.deepEqual(
    teamJson.failedRunsByModel,
    { "acme/m1": 1, "claude-sonnet-4-5": 1 },
    "the team digest no longer tallies the failing runs by their start models",
  );
  const team = await reportRun(root, ["--failures"]);
  assert.equal(
    lineOf(team.out, "Failed runs by model"),
    "**Failed runs by model:** acme/m1 — 1 · claude-sonnet-4-5 — 1",
    "the team digest's failed-runs-by-model line changed shape",
  );

  const scopedJson = await reportJson(root, ["--failures", "--role", "feature"]);
  assert.equal(scopedJson.failedRunsByModel, undefined, "a role-scoped digest still carries the model tally");
  assert.equal(scopedJson.role, "feature", "the scoped digest no longer names its scope");
  const outcomes = scopedJson.outcomes as { role: string }[];
  assert.deepEqual(
    outcomes.map((o) => o.role),
    ["feature"],
    "the scoped digest no longer narrows its outcome rows to the listed roles",
  );
  const scoped = await reportRun(root, ["--failures", "--role", "feature"]);
  assert.ok(scoped.out.includes("role: feature"), "the scoped digest no longer prints its role line");
  assert.equal(
    lineOf(scoped.out, "Failed runs by model"),
    undefined,
    "a role-scoped digest still prints the model line",
  );
});

// ---- the --since/--until window ----

test("the row's --since cap: totals over a trailing window, capped at 7d", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the --since cap claim",
    /`tumwater report --since <duration> \[--until <duration>\]` \(totals over a trailing window, capped at 7d/,
  );
  const root = makeRepo();
  writeEvents(root, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 100 })]);
  await expectReportFail(root, ["--since", "8d"], /report --since is capped at 7d \(got 8d\)/);
  const atCap = await reportRun(root, ["--since", "7d"]);
  assert.equal(atCap.code, 0, "a window at the cap still failed");
  assert.ok(atCap.out.includes("# tumwater usage report"), "the at-cap window printed no report");
});

test("the row's --until pair: it requires --since and must be shorter than it", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the --until pair claim",
    /`--until` ends that window that long ago, so `--since 4d --until 3d` totals one past day \(it requires `--since`, must be shorter than it\)/,
  );
  const root = makeRepo();
  await expectReportFail(root, ["--until", "3d"], /report --until requires --since/);
  await expectReportFail(
    root,
    ["--since", "3d", "--until", "3d"],
    /report --until \(3d\) must be shorter than --since \(3d\)/,
  );
  await expectReportFail(
    root,
    ["--since", "2d", "--until", "3d"],
    /report --until \(3d\) must be shorter than --since \(2d\)/,
  );
});

test("the row's --since 4d --until 3d totals one past day, with the bounded window line and the pair's json fields", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the one-past-day claim",
    /`--since 4d --until 3d` totals one past day/,
  );
  const root = makeRepo();
  // One run 3.5 days ago — inside the past day [now-4d, now-3d) at any current time — and
  // one a day ago, in the window --until 3d drops [now-3d, now]: the bounded window totals
  // only the past day's run. (Fixed local hours would land inside or outside the bounded
  // window depending on the run's current time; the ago() offsets cannot.)
  writeEvents(root, [
    ev(ago(3.5 * DAY), "feature", { type: "run_end", run: 1, result: "changed", tokens: 700, costUsd: 0.25 }),
    ev(ago(DAY), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 900, costUsd: 0.125 }),
  ]);
  const json = await reportJson(root, ["--since", "4d", "--until", "3d"]);
  assert.equal(json.sinceMs, 4 * DAY, "the bounded window no longer carries its since bound");
  assert.equal(json.untilMs, 3 * DAY, "the bounded window no longer carries its until bound");
  assert.equal(typeof json.toIso, "string", "the bounded window no longer carries its end instant");
  const totals = json.totals as { tokensOut: number; runs: number };
  assert.equal(totals.tokensOut, 700, "the bounded window no longer totals only the past day");
  assert.equal(totals.runs, 1, "the bounded window no longer totals only the past day's runs");
  const out = (await reportRun(root, ["--since", "4d", "--until", "3d"])).out;
  assert.ok(
    out.startsWith("# tumwater usage report\n\nwindow: 4d to 3d ago (since "),
    "the bounded window no longer prints the two-ended window line",
  );
});

test("the row's window held lines: the gate hold, the role-cap holds narrowed and ranked, and the provider holds, team-only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the window held-lines claim",
    /names the window's held wall-clock by gate — budget cap, quiet hours, disk floor and the maintenance allowance \(team-only, so scoped reports omit it\) — and a role's own daily-cap holds by role the same way, narrowed to the scoped roles, ranked by held ms descending, plus a `Held by provider holds` line naming the provider-failure holds by provider the same way \(`--json`'s `totals` carries `heldByProviderMs` only when non-empty; team-only, so a scoped report omits it\)/,
  );
  // Yesterday's fixed hours: inside a 2d window at any current time, and no spell crosses
  // local midnight, so every held figure below is the fixture's own closer-minus-opener.
  const root = makeRepo();
  writeEvents(root, [
    ev(atLocalTs(1, 9), "feature", { type: "budget_paused" }),
    ev(atLocalTs(1, 11), "feature", { type: "budget_resumed" }),
    ev(atLocalTs(1, 13), "feature", { type: "role_cap_paused", role: "feature" }),
    ev(atLocalTs(1, 14), "feature", { type: "role_cap_resumed", role: "feature" }),
    ev(atLocalTs(1, 14), "bugfix", { type: "role_cap_paused", role: "bugfix" }),
    ev(atLocalTs(1, 14) + 30 * MIN, "bugfix", { type: "role_cap_resumed", role: "bugfix" }),
    ev(atLocalTs(1, 8), "feature", { type: "rate_limit_hold" }),
    ev(atLocalTs(1, 10), "feature", { type: "rate_limit_resumed" }),
    ev(atLocalTs(1, 13), "feature", { type: "rate_limit_hold", provider: "deepinfra" }),
    ev(atLocalTs(1, 13) + 30 * MIN, "feature", { type: "rate_limit_resumed", provider: "deepinfra" }),
  ]);
  const team = await reportRun(root, ["--since", "2d"]);
  assert.equal(team.code, 0);
  assert.equal(lineOf(team.out, "Held by gates"), "**Held by gates:** budget 2h", "the window's gate hold changed");
  assert.equal(
    lineOf(team.out, "Held by role caps"),
    "**Held by role caps:** feature 1h · bugfix 30m",
    "the window's role-cap line is no longer ranked by held ms descending",
  );
  assert.equal(
    lineOf(team.out, "Held by provider holds"),
    "**Held by provider holds:** default 2h · deepinfra 30m",
    "the window's provider-hold line changed: pi's default keys as `default`",
  );
  const json = await reportJson(root, ["--since", "2d"]);
  const totals = json.totals as Record<string, Record<string, number> | undefined>;
  assert.deepEqual(totals.heldByGateMs, { budget: 2 * HOUR }, "the window json lost the gate hold");
  assert.deepEqual(
    totals.heldByRoleCapMs,
    { feature: HOUR, bugfix: 30 * MIN },
    "the window json lost the role-cap holds",
  );
  assert.deepEqual(
    totals.heldByProviderMs,
    { default: 2 * HOUR, deepinfra: 30 * MIN },
    "the window json lost the provider holds",
  );

  // Team-only: a scoped report omits the gate and provider lines, keeps the role-cap line
  // narrowed to the scoped role, and carries neither heldByGateMs nor heldByProviderMs.
  const scoped = await reportRun(root, ["--role", "bugfix", "--since", "2d"]);
  assert.equal(lineOf(scoped.out, "Held by gates"), undefined, "a scoped report still prints the gate hold");
  assert.equal(lineOf(scoped.out, "Held by provider holds"), undefined, "a scoped report still prints the provider hold");
  assert.equal(
    lineOf(scoped.out, "Held by role caps"),
    "**Held by role caps:** bugfix 30m",
    "the scoped role-cap line is no longer narrowed to the scoped role",
  );
  const scopedJson = await reportJson(root, ["--role", "bugfix", "--since", "2d"]);
  const scopedTotals = scopedJson.totals as Record<string, Record<string, number> | undefined>;
  assert.equal(scopedTotals.heldByGateMs, undefined, "a scoped window json still carries heldByGateMs");
  assert.equal(scopedTotals.heldByProviderMs, undefined, "a scoped window json still carries heldByProviderMs");
  assert.deepEqual(
    scopedTotals.heldByRoleCapMs,
    { bugfix: 30 * MIN },
    "the scoped window json no longer narrows the role-cap holds",
  );

  // Only when non-empty: a hold-free window carries neither key and prints neither line.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 100 })]);
  const quietOut = (await reportRun(quiet, ["--since", "2d"])).out;
  assert.equal(lineOf(quietOut, "Held by gates"), undefined, "a hold-free window still prints the gate hold");
  assert.equal(lineOf(quietOut, "Held by provider holds"), undefined, "a hold-free window still prints the provider hold");
  const quietJson = await reportJson(quiet, ["--since", "2d"]);
  const quietTotals = quietJson.totals as Record<string, unknown>;
  assert.equal(quietTotals.heldByProviderMs, undefined, "a hold-free window json still carries heldByProviderMs");
});

// ---- the comparison line and priorTotals ----

test("the row's comparison line: the output-token, runs, commits and cost pairs under the Totals line, with priorTotals carrying the same figures in --json", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the comparison line's base pairs",
    /prints a `Compared with the <duration> before:` line under the `\*\*Totals:\*\*` line naming the equal-length prior window's output-token pair/,
  );
  const root = makeRepo();
  // A coverage event 25h before the prior window's start (so the retained log provably
  // reaches back before it), one run and one merge in the prior window [now-8h, now-4h),
  // one run and two merges in the current window [now-4h, now].
  writeEvents(root, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 10_000, costUsd: 0.25 }),
    ev(ago(5 * HOUR), "feature", { type: "merged", commit: "aaa11111" }),
    ev(ago(2 * HOUR), "feature", { type: "run_end", run: 2, result: "changed", tokens: 30_000, costUsd: 0.5 }),
    ev(ago(90 * MIN), "feature", { type: "merged", commit: "bbb22222" }),
    ev(ago(HOUR), "feature", { type: "merged", commit: "ccc33333" }),
  ]);
  const out = (await reportRun(root, ["--since", "4h"])).out;
  assert.equal(out.startsWith("# tumwater usage report\n"), true, "the --since report lost its heading");
  assert.equal(
    lineAfterTotals(out),
    "**Compared with the 4h before:** 10.0k → 30.0k output tokens · 1 → 1 runs · 1 → 2 commits · $0.25 → $0.50",
    "the comparison line's base pairs changed seat or wording",
  );
  const json = await reportJson(root, ["--since", "4h"]);
  const prior = json.priorTotals as { tokensOut: number; runs: number; commits: number; costUsd: number };
  assert.deepEqual(
    { tokensOut: prior.tokensOut, runs: prior.runs, commits: prior.commits, costUsd: prior.costUsd },
    { tokensOut: 10_000, runs: 1, commits: 1, costUsd: 0.25 },
    "priorTotals no longer carries the prior window's own figures",
  );
});

test("the row's comparison line: the prompt-token pair and the share parenthetical's omission rules, each share pair printed only when a side reported it, its absent side 0%", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the prompt-comparison claim",
    /the prompt-token pair and both windows' cache-read and pre-edit shares \(each clamped to its own window's prompt total; the prompt-token pair is omitted when neither window reported a prompt, and the parenthetical prints only when both windows reported a prompt, with each share pair printed only when at least one side reported that reading, its absent side printing `0%`\)/,
  );
  // Both windows report a prompt and both shares on both sides: the parenthetical prints
  // with each share pair, the prior window's cache reading clamped to its own prompt total
  // (15000 against 10000 reads 100%).
  const both = makeRepo();
  writeEvents(both, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 1_000,
      promptTokens: 10_000, cacheReadTokens: 15_000, preEditPromptTokens: 2_500,
    }),
    ev(ago(HOUR), "feature", {
      type: "run_end", run: 2, result: "changed", tokens: 2_000,
      promptTokens: 40_000, cacheReadTokens: 50, preEditPromptTokens: 10_000,
    }),
  ]);
  const bothOut = (await reportRun(both, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(bothOut),
    "**Compared with the 4h before:** 1000 → 2000 output tokens · 10.0k → 40.0k prompt tokens (100% → 0% cached · 25% → 25% before first edit) · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.00",
    "the comparison line's prompt parenthetical changed: the clamp, the 0% absent side or the pair order",
  );
  // priorTotals carries the prompt fields too, each clamped to its own window's prompt
  // total: the prior window's 15000 cache reading against its 10000 prompt reads 10000.
  const bothJson = await reportJson(both, ["--since", "4h"]);
  const bothPrior = bothJson.priorTotals as { promptTokens?: number; cacheReadTokens?: number; preEditPromptTokens?: number };
  assert.deepEqual(
    { promptTokens: bothPrior.promptTokens, cacheReadTokens: bothPrior.cacheReadTokens, preEditPromptTokens: bothPrior.preEditPromptTokens },
    { promptTokens: 10_000, cacheReadTokens: 10_000, preEditPromptTokens: 2_500 },
    "priorTotals no longer carries the prior window's prompt fields",
  );

  // Only the current window reports a prompt: the pair prints, but the parenthetical prints
  // only when both windows reported a prompt, so a one-sided window carries the bare pair.
  const oneSided = makeRepo();
  writeEvents(oneSided, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 2_000,
      promptTokens: 40_000, cacheReadTokens: 20_000, preEditPromptTokens: 10_000,
    }),
  ]);
  const oneOut = (await reportRun(oneSided, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(oneOut),
    "**Compared with the 4h before:** 0 → 2000 output tokens · 0 → 40.0k prompt tokens · 0 → 1 runs · 0 → 0 commits · $0.00 → $0.00",
    "a one-sided prompt window still prints the share parenthetical",
  );

  // Both windows report a prompt but only one side reports a cache reading: the share pair
  // prints with its absent side at 0%, while the pre-edit pair prints with both sides'
  // readings.
  const halfCache = makeRepo();
  writeEvents(halfCache, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 1_000,
      promptTokens: 10_000, cacheReadTokens: 5_000, preEditPromptTokens: 2_500,
    }),
    ev(ago(HOUR), "feature", {
      type: "run_end", run: 2, result: "changed", tokens: 2_000,
      promptTokens: 40_000, preEditPromptTokens: 10_000,
    }),
  ]);
  const halfOut = (await reportRun(halfCache, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(halfOut),
    "**Compared with the 4h before:** 1000 → 2000 output tokens · 10.0k → 40.0k prompt tokens (50% → 0% cached · 25% → 25% before first edit) · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.00",
    "a share pair no longer prints its absent side at 0%",
  );

  // Neither window reports a prompt: the pair and the parenthetical are omitted entirely,
  // keeping the prompt-free window's line byte-identical to the base-pairs shape.
  const none = makeRepo();
  writeEvents(none, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000 }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 2, result: "changed", tokens: 2_000 }),
  ]);
  const noneOut = (await reportRun(none, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(noneOut),
    "**Compared with the 4h before:** 1000 → 2000 output tokens · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.00",
    "a prompt-free window's comparison line still carries a prompt pair",
  );

  // Both windows report a prompt but neither side reports either reading: the pair prints
  // with no parenthetical at all.
  const noReadings = makeRepo();
  writeEvents(noReadings, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000, promptTokens: 10_000 }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 2, result: "changed", tokens: 2_000, promptTokens: 40_000 }),
  ]);
  const noOut = (await reportRun(noReadings, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(noOut),
    "**Compared with the 4h before:** 1000 → 2000 output tokens · 10.0k → 40.0k prompt tokens · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.00",
    "a share-free prompt comparison still prints a parenthetical",
  );
});

test("the row's comparison line: the failed-run and merge-failure pairs, printed only when either window had one", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the failed-run and merge-failure pairs",
    /the runs, both windows' error-class failed-run pair \(the same count `Failed runs by role` ranks; printed only when either window had one, reading `1 → 2 failed runs`\), the commits pair and both windows' merge-failure pair \(`1 → 2 merge failures`, the same count the day report's `of which merge runs` line names; printed only when either window had one, team-only because a role-scoped report omits merge usage\)/,
  );
  const root = makeRepo();
  // The prior window holds one error-class run and one merge failure; the current window
  // holds two error-class runs and no merge failure: both pairs print on the either-rule,
  // the merge pair on the team report only.
  writeEvents(root, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "error", tokens: 1_000 }),
    ev(ago(5 * HOUR), "feature", { type: "merge_failed", commit: "aaa11111", summary: "x", result: "conflict" }),
    ev(ago(2 * HOUR), "feature", { type: "run_end", run: 2, result: "error", tokens: 2_000 }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 3, result: "error", tokens: 3_000 }),
  ]);
  const out = (await reportRun(root, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(out),
    "**Compared with the 4h before:** 1000 → 5000 output tokens · 1 → 2 runs · 1 → 2 failed runs · 0 → 0 commits · 1 → 0 merge failures · $0.00 → $0.00",
    "the failed-run or merge-failure pair changed wording or seat",
  );
  const json = await reportJson(root, ["--since", "4h"]);
  const prior = json.priorTotals as { failedRuns?: number; mergeFailed?: number };
  assert.equal(prior.failedRuns, 1, "priorTotals no longer carries the prior window's failed-run count");
  assert.equal(prior.mergeFailed, 1, "priorTotals no longer carries the prior window's merge-failure count");
  // The same count the day report's `of which merge runs` line names: the prior window's one
  // merge failure reads "(1 failed)" under the day form's merge-share line.
  const day = await reportRun(root, ["--days", "2"]);
  assert.ok(
    day.out.includes("of which merge runs: 1 runs (1 failed)"),
    "the day report's merge-share line no longer names the merge-failure count the comparison pair carries",
  );

  // Neither window had a failure: both clauses are absent.
  const quiet = makeRepo();
  writeEvents(quiet, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000 }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 2, result: "changed", tokens: 2_000 }),
  ]);
  const quietOut = (await reportRun(quiet, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(quietOut),
    "**Compared with the 4h before:** 1000 → 2000 output tokens · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.00",
    "a failure-free comparison still prints a failed-run or merge-failure pair",
  );

  // Team-only: a role-scoped report omits merge usage, so the merge clause never prints
  // even when the team window had merge failures.
  const scoped = await reportRun(root, ["--role", "feature", "--since", "4h"]);
  assert.ok(
    !lineAfterTotals(scoped.out)?.includes("merge failures"),
    "a role-scoped comparison still prints the merge-failure pair",
  );
});

test("the row's comparison line: the estimated subscription spend pair after the real-cost pair, never summed into it, omitted when neither window reported any", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the estimated-pair claim",
    /then the cost pair, both windows' estimated subscription spend pair \(`\$0\.42 → \$0\.63 estimated`, after the real-cost pair, never summed into it, omitted when neither window reported any\)/,
  );
  const root = makeRepo();
  // Both windows' runs carry subscription spend: the pair prints after the cost pair, and
  // the totals' real cost stays the runs' own costUsd — the notional is never summed into it.
  writeEvents(root, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000, costUsd: 0.25, notionalCostUsd: 0.42 }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 2, result: "changed", tokens: 2_000, costUsd: 0.5, notionalCostUsd: 0.63 }),
  ]);
  const out = (await reportRun(root, ["--since", "4h"])).out;
  assert.equal(
    lineAfterTotals(out),
    "**Compared with the 4h before:** 1000 → 2000 output tokens · 1 → 1 runs · 0 → 0 commits · $0.25 → $0.50 · $0.42 → $0.63 estimated",
    "the estimated pair changed seat, wording or its never-summed rule",
  );
  const json = await reportJson(root, ["--since", "4h"]);
  const totals = json.totals as { costUsd: number; notionalCostUsd?: number };
  const prior = json.priorTotals as { costUsd: number; notionalCostUsd?: number };
  assert.equal(totals.costUsd, 0.5, "the real-cost pair summed the notional into it");
  assert.equal(totals.notionalCostUsd, 0.63, "the window totals lost their notional spend");
  assert.equal(prior.costUsd, 0.25, "priorTotals summed the notional into its real cost");
  assert.equal(prior.notionalCostUsd, 0.42, "priorTotals lost its notional spend");

  // Neither window reported any: the clause is omitted.
  const none = makeRepo();
  writeEvents(none, [
    ev(ago(33 * HOUR), "feature", { type: "run_end", run: 99, result: "changed", tokens: 0 }),
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000 }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 2, result: "changed", tokens: 2_000 }),
  ]);
  const noneOut = (await reportRun(none, ["--since", "4h"])).out;
  assert.ok(
    !lineAfterTotals(noneOut)?.includes("estimated"),
    "a notional-free comparison still prints the estimated pair",
  );
});

test("the row's comparison absence: absent when the retained log cannot cover the whole prior span", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the comparison-absence claim",
    /absent when the retained log cannot cover the whole prior span/,
  );
  // A log born inside the current window: the prior span [now-8h, now-4h) holds no retained
  // event reaching back to its start, so the comparison line and priorTotals are both absent.
  const root = makeRepo();
  writeEvents(root, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000 })]);
  const out = (await reportRun(root, ["--since", "4h"])).out;
  assert.ok(!out.includes("Compared with"), "a log that cannot cover the prior span still prints the comparison");
  const json = await reportJson(root, ["--since", "4h"]);
  assert.equal(json.priorTotals, undefined, "a log that cannot cover the prior span still carries priorTotals");
});

// ---- the follow and json forms ----

test("the row's -f/--follow on the day forms: repaints until its parent exits, and refuses --json and --since", async (t: TestContext) => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the follow claim",
    /`-f\/--follow` on the day forms \(`tumwater report`, `tumwater report --failures`\) repaints that report every couple of seconds until Ctrl\+C or its parent process exits \(a backgrounded follow does not outlive its parent, like `status -f`\), and refuses `--json` and `--since`/,
  );
  // The repaint-until-parent-exits mechanism, driven through the same follow seams
  // test/report-follow.test.ts uses: two frames repaint, the parent flip ends the follow,
  // and nothing prints once it has. Ctrl+C is the doc's wording for the same live-view
  // lifetime; the parent-death seam is the measurable half.
  const repo = makeRepo();
  const parent = { value: 4242 };
  const usage = await runFollowedView(
    t,
    (seams) => cmdReport(repo, ["-f"], seams),
    followSeams(() => parent.value),
    (o) => (o.match(/# tumwater usage report/g) ?? []).length,
    2,
    () => (parent.value = 1),
  );
  assert.ok(usage.includes("# tumwater usage report"), "the followed day form printed no usage report");
  const parent2 = { value: 4242 };
  const digest = await runFollowedView(
    t,
    (seams) => cmdReport(repo, ["--failures", "-f"], seams),
    followSeams(() => parent2.value),
    (o) => (o.match(/# tumwater failure digest/g) ?? []).length,
    2,
    () => (parent2.value = 1),
  );
  assert.ok(digest.includes("# tumwater failure digest"), "the followed day form printed no failure digest");

  await expectReportFail(repo, ["-f", "--json"], /report --json prints one document; -f\/--follow repaints a live view — drop one of them/);
  await expectReportFail(repo, ["-f", "--since", "1d"], /report --since cannot be combined with -f\/--follow \(follow means "from now on"; --since shows a bounded past window\)/);
});

test("the row's --json: the --days, --since and --failures reports as JSON for scripts", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the --json claim",
    /`tumwater report --json` \(the `--days`\/`--since`\/`--failures` reports as JSON, for scripts\)/,
  );
  const root = makeRepo();
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 1_000, costUsd: 0.25 }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 2, result: "error", error: "boom" }),
  ]);
  // The day form: the series payload, not the Markdown.
  const day = await reportJson(root, ["--days", "2"]);
  assert.equal(day.days, 2, "the day json lost its window length");
  assert.equal(typeof day.from, "string", "the day json lost its window start");
  assert.equal(typeof day.to, "string", "the day json lost its window end");
  assert.ok(Array.isArray(day.series), "the day json is no longer a series payload");
  assert.equal((day.totals as { tokensOut: number }).tokensOut, 1_000, "the day json lost the window's tokens");
  // The --since form: the trailing-window payload.
  const since = await reportJson(root, ["--since", "4h"]);
  assert.equal(since.sinceMs, 4 * HOUR, "the since json lost its window length");
  assert.equal(typeof since.fromIso, "string", "the since json lost its cutoff instant");
  assert.equal((since.totals as { runs: number }).runs, 2, "the since json lost the window's runs");
  // The --failures form: the digest's own data payload, over the --days window it names.
  const failures = await reportJson(root, ["--days", "2", "--failures"]);
  assert.equal(failures.days, 2, "the failures json is no longer the day digest's payload");
  assert.ok(Array.isArray(failures.outcomes), "the failures json is no longer the digest's payload");
  // The windowed digest form too: the --since dispatch's json choice.
  const sinceFailures = await reportJson(root, ["--failures", "--since", "4h"]);
  assert.equal(sinceFailures.sinceMs, 4 * HOUR, "the windowed digest json lost its window length");
});

// ---- the failure digest ----

test("the row's digest outcomes and model lines: per-role outcomes, the team-only Failed runs by model line and Prompt tokens by model section", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest outcomes claim",
    /`tumwater report --failures` \(the failure digest: per-role outcomes/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest Failed runs by model claim",
    /a team-only `Failed runs by model` line ranking each start model's error-class runs \(the exact selectors a mixed-provider team's failing runs ran on; absent on a role-scoped digest and when no failing run names a model\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest Prompt tokens by model claim",
    /a team-only `Prompt tokens by model` section naming each start model's median prompt tokens, the share of those sent before the run's first edit, and its cache-read share \(absent on a role-scoped digest and on a window whose runs carry no prompt fields\)/,
  );
  const root = makeRepo();
  // feature's acme/m1 run carries the prompt telemetry (median 10000, 25% pre-edit, 50%
  // cached); bugfix's claude run carries a prompt with no cache reading, so its line names
  // no cache share. One error-class run per start model feeds the Failed runs by model line.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_start", run: 1, model: "acme/m1" }),
    ev(todayTs(3 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", durationMs: 2 * HOUR, tokens: 1_000,
      promptTokens: 10_000, cacheReadTokens: 5_000, preEditPromptTokens: 2_500,
    }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_start", run: 1, model: "claude-sonnet-4-5" }),
    ev(todayTs(2 * HOUR), "bugfix", {
      type: "run_end", run: 1, result: "changed", durationMs: HOUR,
      promptTokens: 4_000, preEditPromptTokens: 1_000,
    }),
    ev(todayTs(HOUR), "feature", { type: "run_start", run: 2, model: "acme/m1" }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 2, result: "error", error: "boom" }),
  ]);
  const out = (await reportRun(root, ["--failures"])).out;
  assert.ok(out.startsWith("# tumwater failure digest\n"), "the digest lost its heading");
  // The outcome table: feature's row carries its changed and error counts, bugfix's its
  // changed count — read by header label so the column order follows the window's evidence.
  const header = out.split("\n").find((l) => l.startsWith("| role |"));
  assert.ok(header !== undefined, "the digest printed no outcome table header");
  const cols = header!.split("|").slice(1, -1).map((c) => c.trim());
  const featureRow = out.split("\n").find((l) => l.startsWith("| feature |"));
  assert.ok(featureRow !== undefined, "the digest's outcome table has no feature row");
  const cells = featureRow!.split("|").slice(1, -1).map((c) => c.trim());
  assert.equal(cells[cols.indexOf("merged")], "1", "the outcome table's merged count is wrong");
  assert.equal(cells[cols.indexOf("error")], "1", "the outcome table's error count is wrong");
  // The team-only model lines: the error-class runs ranked by start model, and the prompt
  // section's per-model median with its pre-edit share and the cache share when reported.
  assert.equal(
    lineOf(out, "Failed runs by model"),
    "**Failed runs by model:** acme/m1 — 1",
    "the digest's failed-runs-by-model line changed",
  );
  const modelSection = out.slice(out.indexOf("## Prompt tokens by model"));
  assert.ok(
    modelSection.startsWith("## Prompt tokens by model\n- acme/m1: median 10000 prompt tokens/run · 25% before first edit · 50% cache reads\n- claude-sonnet-4-5: median 4000 prompt tokens/run · 25% before first edit\n"),
    "the digest's prompt-tokens-by-model section changed shape or ranking",
  );

  // The no-failing-run-names-a-model absence: a digest whose error run has no start model
  // carries no model line.
  const modelless = makeRepo();
  writeEvents(modelless, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "error", error: "boom" })]);
  const modellessOut = (await reportRun(modelless, ["--failures"])).out;
  assert.equal(
    lineOf(modellessOut, "Failed runs by model"),
    undefined,
    "a digest with no modelled failing run still prints the model line",
  );
  // The no-prompt-fields absence: a window whose runs carry no prompt fields prints no
  // prompt section at all.
  assert.ok(!modellessOut.includes("## Prompt tokens by model"), "a prompt-free digest still prints the section");
});

test("the row's digest time-and-spend cells: each cell's attested-span median suffix after the spend, never added to the summed hours, and the est. API-equivalents", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest median-suffix claim",
    /each role's time and spend by outcome \(each cell appends its lower median run duration as ` · 2h median` after the spend when at least one of its runs' spans is attested — never added to the summed hours — and omits the suffix when no span is attested\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest est-suffix claim",
    /a cell or cause whose runs reported subscription spend appends its API-equivalent as ` · \$0\.42 est\.` after the real cost, never summed into it, and a run with no notional reading keeps today's text/,
  );
  const root = makeRepo();
  // feature's merged cell attests one 2h span with $0.42 of subscription spend: the cell
  // reads "2.0 h · $0.50 · $0.42 est. · 2h median". bugfix's merged cell holds a 45m run
  // and a run with no attested span at all: the median names the one attested span and the
  // unattested run adds no hours. clean's cell attests a 15m span with no spend.
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", durationMs: 2 * HOUR, costUsd: 0.5, notionalCostUsd: 0.42,
    }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", durationMs: 45 * MIN, costUsd: 0.05 }),
    ev(todayTs(40 * MIN), "bugfix", { type: "run_end", run: 9, result: "changed", costUsd: 0.125 }),
    ev(todayTs(30 * MIN), "clean", { type: "run_end", run: 1, result: "changed", durationMs: 15 * MIN }),
  ]);
  const out = (await reportRun(root, ["--failures"])).out;
  // The time-and-spend table's own section — the outcome table above carries the same role
  // rows, so the cell read starts inside the section it belongs to.
  const spendSection = out.slice(out.indexOf("## Time and spend by outcome"));
  const header = spendSection.split("\n").find((l) => l.startsWith("| role | merged |"));
  assert.ok(header !== undefined, "the digest printed no time-and-spend table");
  const featureCell = spendSection.split("\n").find((l) => l.startsWith("| feature |"))!.split("|")[2]!.trim();
  assert.equal(
    featureCell,
    "2.0 h · $0.50 · $0.42 est. · 2h median",
    "the digest's merged cell changed its est. suffix or its median suffix",
  );
  const bugfixCell = spendSection.split("\n").find((l) => l.startsWith("| bugfix |"))!.split("|")[2]!.trim();
  assert.equal(
    bugfixCell,
    "0.8 h · $0.17 · 45m median",
    "the digest's merged cell no longer prices only the attested span or keeps the unattested run's hours",
  );
  const cleanCell = spendSection.split("\n").find((l) => l.startsWith("| clean |"))!.split("|")[2]!.trim();
  assert.equal(cleanCell, "0.3 h · $0.00 · 15m median", "the digest's attested-span median suffix changed");
  // The no-suffix rule: a cell whose runs attest no span at all keeps today's text.
  const spanless = makeRepo();
  writeEvents(spanless, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed", costUsd: 0.5 })]);
  const spanlessOut = (await reportRun(spanless, ["--failures"])).out;
  const spanlessSection = spanlessOut.slice(spanlessOut.indexOf("## Time and spend by outcome"));
  const spanlessCell = spanlessSection.split("\n").find((l) => l.startsWith("| feature |"))!.split("|")[2]!.trim();
  assert.equal(spanlessCell, "0.0 h · $0.50", "a span-free cell still prints a median suffix");
});

test("the row's digest loss-cause rankings: the top five by agent-hours with the cut marker, the by-spend ranking with its own cut line, and the all-$0 no-ranking rule", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest loss-causes claim",
    /the top five loss causes ranked by agent-hours — with a marker naming how many were cut; when any cause reported real or estimated spend, the top five loss causes by real-plus-estimated spend as a `Top loss causes by spend:` ranking with its own `\+N more … by spend not listed` cut line \(a window whose causes all read `\$0` prints no spend ranking\)/,
  );
  // Six distinct causes — the no_change pair, the two error clusters, the cut-off and the
  // self-check-reverted authoring — so the by-time ranking cuts one and marks it. Only the
  // alpha cluster reports spend (real plus the $0.42 notional), so the by-spend ranking
  // prints with its own cut line.
  const root = makeRepo();
  writeEvents(root, [
    ev(todayTs(6 * HOUR), "bugfix", { type: "run_end", run: 1, result: "no_change", durationMs: 5 * HOUR, costUsd: 0.1 }),
    ev(todayTs(5 * HOUR), "feature", { type: "run_end", run: 1, result: "error", durationMs: 4 * HOUR, costUsd: 0.3, notionalCostUsd: 0.42, error: "boom alpha" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_end", run: 2, result: "no_change", durationMs: HOUR, costUsd: 0.2 }),
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 3, result: "no_change", cutOff: true, durationMs: 30 * MIN }),
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 4, result: "no_change", selfCheckReverted: true, durationMs: 20 * MIN }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 2, result: "error", durationMs: 10 * MIN, costUsd: 0.1, error: "boom beta" }),
  ]);
  const out = (await reportRun(root, ["--failures"])).out;
  const byTime = out.slice(out.indexOf("**Top loss causes by time:**"));
  assert.ok(byTime.startsWith("**Top loss causes by time:**\n"), "the digest lost its by-time loss ranking");
  assert.ok(
    byTime.includes("- 5.0 h · $0.10 — 1 run: no change on bugfix"),
    "the by-time ranking no longer leads with the window's largest cause",
  );
  assert.ok(
    byTime.includes("- 4.0 h · $0.30 · $0.42 est. — 1 run: boom alpha (feature)"),
    "the by-time ranking's cause line changed its est. suffix or text",
  );
  assert.ok(
    byTime.includes("_+1 more loss cause by time not listed_"),
    "the by-time ranking no longer marks its cut",
  );
  const bySpend = out.slice(out.indexOf("**Top loss causes by spend:**"));
  assert.ok(bySpend.startsWith("**Top loss causes by spend:**\n"), "the digest lost its by-spend loss ranking");
  assert.ok(
    bySpend.includes("- 4.0 h · $0.30 · $0.42 est. — 1 run: boom alpha (feature)"),
    "the by-spend ranking no longer leads with the window's largest spend cause",
  );
  assert.ok(
    bySpend.includes("_+1 more loss cause by spend not listed_"),
    "the by-spend ranking no longer marks its cut",
  );

  // The all-$0 rule: a window whose causes all read $0 prints no spend ranking at all.
  const free = makeRepo();
  writeEvents(free, [
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "no_change", durationMs: HOUR }),
    ev(todayTs(40 * MIN), "bugfix", { type: "run_end", run: 1, result: "error", durationMs: 10 * MIN, error: "boom" }),
  ]);
  const freeOut = (await reportRun(free, ["--failures"])).out;
  assert.ok(freeOut.includes("**Top loss causes by time:**"), "the free window lost its by-time ranking");
  assert.ok(!freeOut.includes("Top loss causes by spend"), "an all-$0 window still prints the spend ranking");
});

test("the row's digest rejection clusters: the post-merge cluster and the window's post-merge rejection count", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest rejection-clusters claim",
    /its rejection clusters mark the already-landed commits a post-merge review turned back \(with the window's post-merge rejection count\)/,
  );
  const root = makeRepo();
  // One pre-merge and one post-merge review rejection: the post-merge cluster names the
  // already-landed commit's turned-back review, and the window's count prints under it.
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "review_rejected", head: "abc12345", reasons: ["sloppy handling"], durationMs: 400 }),
    ev(todayTs(HOUR), "feature", { type: "review_rejected", head: "def67890", reasons: ["sloppy handling"], afterMerge: true }),
  ]);
  const out = (await reportRun(root, ["--failures"])).out;
  assert.ok(out.includes("## Top rejection clusters"), "the digest lost its rejection clusters section");
  assert.ok(
    out.includes("post-merge rejection: sloppy handling"),
    "the rejection clusters no longer mark the post-merge review turned back",
  );
  assert.ok(
    out.includes(
      "_1 post-merge rejection — the commit already reached main, so it stays there with the reviewer's recorded reasons (never re-reviewed — Forward, never back)_",
    ),
    "the digest's post-merge rejection count line changed",
  );
  const json = await reportJson(root, ["--failures"]);
  assert.equal(json.postMergeRejections, 1, "the digest json lost the window's post-merge rejection count");
});

test("the row's digest windows: --since over a trailing span compared against the equal-length window before it, --until ending it that long ago with the preceding window taking the bounded window's length", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest --since window claim",
    /`--since <duration>` windows the digest over a trailing span, capped at 7d, compared against the equal-length window before it/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the digest --until window claim",
    /`--until <duration>` ends that window that long ago, and the preceding window then has the bounded window's length/,
  );
  const root = makeRepo();
  // One error-class run in the window [now-4h, now] and one in the equal-length window
  // before it [now-8h, now-4h): the Deltas table compares like with like.
  writeEvents(root, [
    ev(ago(5 * HOUR), "feature", { type: "run_end", run: 1, result: "error", error: "boom before" }),
    ev(ago(HOUR), "feature", { type: "run_end", run: 2, result: "error", error: "boom now" }),
  ]);
  const since = (await reportRun(root, ["--failures", "--since", "4h"])).out;
  assert.ok(since.startsWith("# tumwater failure digest\n\nwindow: last 4h (since "), "the windowed digest lost its trailing window line");
  assert.ok(since.includes("## Deltas vs the preceding 4h"), "the windowed digest no longer names the equal-length preceding window");
  const sinceJson = await reportJson(root, ["--failures", "--since", "4h"]);
  assert.equal(sinceJson.sinceMs, 4 * HOUR, "the windowed digest json lost its window length");
  const deltas = sinceJson.deltas as { role: string; prevRuns: number; runs: number }[];
  assert.deepEqual(
    deltas.map((d) => ({ role: d.role, prevRuns: d.prevRuns, runs: d.runs })),
    [{ role: "feature", prevRuns: 1, runs: 1 }],
    "the windowed digest no longer compares the equal-length window before it",
  );

  // Bounded: --since 4d --until 3d windows [now-4d, now-3d), and the preceding window then
  // has the bounded window's own length — one past day — so the Deltas heading names it.
  const bounded = await reportRun(root, ["--failures", "--since", "4d", "--until", "3d"]);
  assert.equal(bounded.code, 0);
  assert.ok(
    bounded.out.startsWith("# tumwater failure digest\n\nwindow: 4d to 3d ago (since "),
    "the bounded digest lost its two-ended window line",
  );
  assert.ok(
    bounded.out.includes("## Deltas vs the preceding 1d"),
    "the bounded digest's preceding window no longer takes the bounded window's length",
  );
  const boundedJson = await reportJson(root, ["--failures", "--since", "4d", "--until", "3d"]);
  assert.equal(boundedJson.untilMs, 3 * DAY, "the bounded digest json lost its until bound");
});
