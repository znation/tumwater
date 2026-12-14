// Pins docs/cli.md's "Audit" table row's `tumwater report` day/team-form usage-and-cost
// claims — the held wall-clock lines, the per-day medians, the per-role token/cost lines and
// the rejection family — to the code that emits them, so a changed line label, median source,
// team-only scoping rule or json field breaks a named case instead of silently stale-ing the
// doc. Part 3/6 of the Audit row pin — the siblings take the row's invocation and check list,
// the doctor repair flags, the outcome tallies, the model-qualified tallies and totals, and
// the scoped/windowed forms in their own files.
// Measured 2026-12-13 against: cmdReport's day-shape dispatch in src/report/report.ts over
// renderReportMarkdown/pushReportSummary/promptTokensLine/pushCostAndNotionalLines/
// costPerCommitLine/rankedRoleLine/pushRankedRoleLine/pushPresentRankedLine in
// src/report/report-render.ts; GATE_HOLD_PAIRS/gateHeldMs/providerHoldMs/roleCapHeldMs in
// src/report/report-holds.ts; mainRedMinutesByDay/mainRedFailingTestsByDay in
// src/report/report-main-red.ts over isRedMain/isPassingMainCheck in
// src/baseline/main-guardrails.ts; collectReport/applyTeamDay/applyRoleDay/applyBacklogLags/
// applyCompletionAndFilingCounts in src/report/report-data.ts; the per-event fold families in
// src/report/report-usage-fold.ts; scopedByRole/narrowToRole/foldWindowEvents in
// src/report/report-fold.ts; eventWithheldFix/eventRole in src/events/event-read.ts; the
// backlog stamp readers (STAMP_DATE_RE/DONE_DATE_RE/FIXED_DATE_RE/entryLags/
// sectionCompletionLags/sectionFilingDates) in src/backlog/backlog.ts; the report shapes in
// src/report/report-types.ts. The fixtures are test/fixtures/report-fixtures.ts's
// mkReportDay/mkReport/zeroReportTotals (the pure-render case) with the events
// test/fixtures/log-fixtures.ts's writeEvents seeds into the repos
// test/fixtures/repo-fixtures.ts's makeRepo builds. Every expected value is derived from the
// fixture's own events or the row text, never from the emitter's own output. The behavior
// tests test/report-cli.test.ts, test/report-data.test.ts, test/report-fold-scope.test.ts,
// test/report-follow.test.ts, test/report-holds.test.ts, test/report-main-red.test.ts and
// test/report-usage-fold.test.ts pin the collectors' behavior without reading the doc; this
// file pins the doc's claims about the same emitters. Tests only; no behavior change.
import test from "node:test";
import assert from "node:assert/strict";
import { cmdReport } from "../src/report/report.js";
import { renderReportMarkdown } from "../src/report/report-render.js";
import { runInCliIo, type CliIo } from "../src/terminal.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { mkReport, mkReportDay } from "./fixtures/report-fixtures.js";
import { cliDocRowText, quotedClaim } from "./helpers/doc-claims.js";
import { atLocalTs, dayKey, todayTs, HOUR } from "./helpers/oracles.js";

const MIN = 60_000;

/** The "Audit" table row with its whitespace collapsed — every claim below reads it. */
function auditRow(): string {
  return cliDocRowText("Audit");
}

/** Drive cmdReport inside a runInCliIo capture: the stdout text the CLI prints and the exit
 * code (a flag refusal throws CliExit in scope). The day forms never fail on a fixture repo,
 * so the code stays 0 in every case below — the capture keeps the seam honest. */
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

/** The report's `--json` payload for the args below, parsed: the totals fields the row's
 * json claims name (`heldByGateMs`/`heldByRoleCapMs`/`heldByProviderMs`/filings). */
interface ReportJson {
  totals: {
    heldByGateMs?: Record<string, number>;
    heldByRoleCapMs?: Record<string, number>;
    heldByProviderMs?: Record<string, number>;
    plansAdded?: number;
    bugsFiled?: number;
  };
}

async function reportJson(root: string, args: string[]): Promise<ReportJson> {
  const r = await reportRun(root, [...args, "--json"]);
  assert.equal(r.code, 0, `expected exit 0 for report ${args.join(" ")}:\n${r.out}`);
  return JSON.parse(r.out) as ReportJson;
}

/** One report line by its bold label, or undefined when the window printed no such line —
 * the zero-means-absent rule's read side: a label the emitter dropped reads undefined. */
function lineOf(out: string, label: string): string | undefined {
  return out.split("\n").find((l) => l.startsWith(`**${label}:**`));
}

/** One fixture event: the writer's role id rides the legacy `loop` field the reader maps to
 * `source` (the same shape report-cli.test.ts seeds), stamped `ts`. */
function ev(ts: number, role: string, rest: Record<string, unknown>): Record<string, unknown> {
  return { ts, loop: role, ...rest }; // retired-name-ok: legacy event field in a fixture
}

/** The local-day key `n` days before today, from raw date parts (the oracles' rule). */
function daysAgoKey(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dayKey(d.getTime());
}

/** The `MM-DD` half of a day key — the cameo cell's date prefix, the row's day shape read
 * off the key's own parts (the render's monthDay is the same slice). */
function md(key: string): string {
  return key.slice(5);
}

// ---- the held wall-clock lines ----

test("the row's held wall-clock by gate: the four gates hold in the row's order, team-only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the held wall-clock by gate",
    /names the window's held wall-clock by gate — budget cap, quiet hours, disk floor and the maintenance allowance \(team-only, so scoped reports omit it\)/,
  );
  const root = makeRepo();
  // Yesterday's spells, each pair clear of the 02:00–03:00 DST window so the spans are
  // exact whole durations on every day of the year: budget 2h, quiet hours 8h, disk floor
  // 30m, maintenance 1h — the gate order GATE_HOLD_PAIRS fixes.
  writeEvents(root, [
    ev(atLocalTs(1, 9), "feature", { type: "budget_paused" }),
    ev(atLocalTs(1, 11), "feature", { type: "budget_resumed" }),
    ev(atLocalTs(1, 10), "feature", { type: "quiet_hours_started" }),
    ev(atLocalTs(1, 18), "feature", { type: "quiet_hours_ended" }),
    ev(atLocalTs(1, 13) + 30 * MIN, "feature", { type: "disk_low" }),
    ev(atLocalTs(1, 14), "feature", { type: "disk_ok" }),
    ev(atLocalTs(1, 6), "feature", { type: "maintenance_quota_hold" }),
    ev(atLocalTs(1, 7), "feature", { type: "maintenance_quota_resumed" }),
  ]);

  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(
    lineOf(team.out, "Held by gates"),
    "**Held by gates:** budget 2h · quiet hours 8h · disk floor 30m · maintenance 1h",
    "the held-by-gates line no longer names the row's four gates in the row's order",
  );
  const teamJson = await reportJson(root, ["--days", "2"]);
  assert.deepEqual(teamJson.totals.heldByGateMs, {
    budget: 2 * HOUR,
    "quiet-hours": 8 * HOUR,
    disk: 30 * MIN,
    maintenance: HOUR,
  });

  // Team-only: a scoped report omits the line and the totals key (the collector hands the
  // walk an empty map when a scope is set, and the totals spread drops an empty map).
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Held by gates"), undefined, "a scoped report still prints the gate holds");
  const scopedJson = await reportJson(root, ["--days", "2", "--role", "feature"]);
  assert.equal(scopedJson.totals.heldByGateMs, undefined, "a scoped json still carries heldByGateMs");
});

test("the row's `Held by role caps` claim: names by role, narrows to the scoped roles, ranks by held ms descending, json only when non-empty", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Held by role caps line",
    /a `Held by role caps` line naming a role's own daily-cap holds by role the same way \(`--json`'s `totals` carries `heldByRoleCapMs` only when non-empty\), narrowed to the scoped roles, ranked by held ms descending and absent when no role was held/,
  );
  const root = makeRepo();
  // feature held 2h, bugfix held 1h — the ranking must put feature (more held ms) first.
  writeEvents(root, [
    ev(atLocalTs(1, 9), "feature", { type: "role_cap_paused", role: "feature" }),
    ev(atLocalTs(1, 11), "feature", { type: "role_cap_resumed", role: "feature" }),
    ev(atLocalTs(1, 13), "bugfix", { type: "role_cap_paused", role: "bugfix" }),
    ev(atLocalTs(1, 14), "bugfix", { type: "role_cap_resumed", role: "bugfix" }),
  ]);

  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(
    lineOf(team.out, "Held by role caps"),
    "**Held by role caps:** feature 2h · bugfix 1h",
    "the role-caps line no longer ranks by held ms descending",
  );
  const teamJson = await reportJson(root, ["--days", "2"]);
  assert.deepEqual(teamJson.totals.heldByRoleCapMs, { feature: 2 * HOUR, bugfix: HOUR });

  // Narrowed to the scoped roles: scoping to bugfix names only bugfix's own hold.
  const scoped = await reportRun(root, ["--days", "2", "--role", "bugfix"]);
  assert.equal(lineOf(scoped.out, "Held by role caps"), "**Held by role caps:** bugfix 1h");
  const scopedJson = await reportJson(root, ["--days", "2", "--role", "bugfix"]);
  assert.deepEqual(scopedJson.totals.heldByRoleCapMs, { bugfix: HOUR });

  // Absent when no role was held: a hold-free window prints no line and carries no key.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(10 * MIN), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietRun = await reportRun(quiet, ["--days", "2"]);
  assert.equal(lineOf(quietRun.out, "Held by role caps"), undefined, "a hold-free window still prints the line");
  const quietJson = await reportJson(quiet, ["--days", "2"]);
  assert.equal(quietJson.totals.heldByRoleCapMs, undefined, "a hold-free window's json still carries the key");
});

test("the row's `Held by provider holds` claim: names the rate-limit pairs by provider with pi's default keyed `default`, json only when non-empty, team-only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Held by provider holds line",
    /plus a `Held by provider holds` line naming the provider-failure holds by provider \(the `rate_limit_hold`\/`rate_limit_resumed` pair, pi's default keyed as `default`\)/,
  );
  quotedClaim(
    row,
    "docs cli.md Audit row: the provider holds' team-only scoping",
    /team-only, so a scoped report omits it — a provider hold stops the roles on a provider, not a base role/,
  );
  const root = makeRepo();
  // The provider-less hold (pi's default) keys as `default`; the named provider keys itself.
  writeEvents(root, [
    ev(atLocalTs(1, 8), "feature", { type: "rate_limit_hold" }),
    ev(atLocalTs(1, 10), "feature", { type: "rate_limit_resumed" }),
    ev(atLocalTs(1, 13), "feature", { type: "rate_limit_hold", provider: "deepinfra" }),
    ev(atLocalTs(1, 13) + 30 * MIN, "feature", { type: "rate_limit_resumed", provider: "deepinfra" }),
  ]);

  const team = await reportRun(root, ["--days", "2"]);
  assert.equal(
    lineOf(team.out, "Held by provider holds"),
    "**Held by provider holds:** default 2h · deepinfra 30m",
    "the provider-holds line no longer keys pi's default as `default` or ranks by held ms",
  );
  const teamJson = await reportJson(root, ["--days", "2"]);
  assert.deepEqual(teamJson.totals.heldByProviderMs, { default: 2 * HOUR, deepinfra: 30 * MIN });

  // Team-only: a scoped report omits the line and the key.
  const scoped = await reportRun(root, ["--days", "2", "--role", "feature"]);
  assert.equal(lineOf(scoped.out, "Held by provider holds"), undefined, "a scoped report still prints the holds");
  const scopedJson = await reportJson(root, ["--days", "2", "--role", "feature"]);
  assert.equal(scopedJson.totals.heldByProviderMs, undefined, "a scoped json still carries heldByProviderMs");

  // Absent when no provider held.
  const quiet = makeRepo();
  writeEvents(quiet, [ev(todayTs(10 * MIN), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quietRun = await reportRun(quiet, ["--days", "2"]);
  assert.equal(lineOf(quietRun.out, "Held by provider holds"), undefined, "a hold-free window still prints the line");
  const quietJson = await reportJson(quiet, ["--days", "2"]);
  assert.equal(quietJson.totals.heldByProviderMs, undefined, "a hold-free window's json still carries the key");
});

// ---- the per-day medians ----

test("the row's median merge wait: enqueue-to-merged from merge_done.queuedMs, per-day cameo", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: the median merge wait", /each day's median merge wait \(enqueue to merged on main\)/);
  const root = makeRepo();
  // Three landed merges today; the lower median of [60s, 120s, 300s] is the 120s sample.
  const today = dayKey(Date.now());
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "merge_done", commit: "a1", queuedMs: 60_000 }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "merge_done", commit: "b2", queuedMs: 120_000 }),
    ev(todayTs(HOUR), "feature", { type: "merge_done", commit: "c3", queuedMs: 300_000 }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Merge wait median"), `**Merge wait median:** ${md(today)} 2m`);
});

test("the row's median merge-slot time: verification start to outcome from merge_done.durationMs, team report only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the median merge-slot time",
    /each day's median merge-slot time \(verification start to outcome, from `merge_done\.durationMs`; team report only\)/,
  );
  const root = makeRepo();
  const today = dayKey(Date.now());
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "merge_done", commit: "a1", durationMs: 900_000 }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "merge_done", commit: "b2", durationMs: 1_800_000 }),
    ev(todayTs(HOUR), "feature", { type: "merge_done", commit: "c3", durationMs: 3_600_000 }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(team, "Merge slot median"), `**Merge slot median:** ${md(today)} 30m`);
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Merge slot median"), undefined, "a scoped report still prints the slot median");
});

test("the row's median run duration: from run_end.durationMs, team report only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the median run duration",
    /each day's median run duration \(run_start to run_end, from `run_end\.durationMs`; team report only\)/,
  );
  const root = makeRepo();
  const today = dayKey(Date.now());
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", durationMs: 300_000 }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 2, result: "changed", durationMs: 600_000 }),
    ev(todayTs(HOUR), "feature", { type: "run_end", run: 3, result: "changed", durationMs: 900_000 }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(team, "Run duration median"), `**Run duration median:** ${md(today)} 10m`);
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Run duration median"), undefined, "a scoped report still prints the run median");
});

test("the row's median review duration: review_verdict approvals and review_rejected durations, beside the merge check median, team report only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the median review duration",
    /each day's median review duration \(how long the review gate took, from `review_verdict` approvals and rejecting `review_rejected` durations; team report only\) beside the merge check median/,
  );
  const root = makeRepo();
  const today = dayKey(Date.now());
  writeEvents(root, [
    ev(todayTs(4 * HOUR), "reviewer", { type: "review_verdict", run: 1, verdict: "approved", durationMs: 600_000 }),
    ev(todayTs(3 * HOUR), "reviewer", { type: "review_rejected", run: 2, reasons: ["sloppy"], durationMs: 900_000 }),
    // A duration-less rejection (a build pre-check's) contributes no sample.
    ev(todayTs(2 * HOUR), "reviewer", { type: "review_rejected", run: 3, reasons: ["sloppy"] }),
    // The merge check median's samples: two passing full-suite merge checks.
    ev(todayTs(5 * HOUR), "feature", { type: "build_check", status: "passed", scope: "merge", durationMs: 1_200_000 }),
    ev(todayTs(4 * HOUR + 30 * MIN), "feature", { type: "build_check", status: "passed", scope: "merge", durationMs: 2_400_000 }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  // The lower median of [600s, 900s] is the 600s sample; the check median's lower median of
  // [1200s, 2400s] is the 1200s one — the review line prints beside it in the same block.
  assert.equal(lineOf(team, "Review duration median"), `**Review duration median:** ${md(today)} 10m`);
  assert.equal(lineOf(team, "Merge check median"), `**Merge check median:** ${md(today)} 20m`);
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Review duration median"), undefined, "a scoped report still prints the review median");
  assert.equal(lineOf(scoped, "Merge check median"), undefined, "a scoped report still prints the check median");
});

test("the row's median backlog lag: whole days from each finished plan's and bug's filing stamp to its done/fixed stamp, team report only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the median backlog lag",
    /each day's median backlog lag \(whole days from each finished plan or bug's filing stamp to its done\/fixed stamp, team report only\)/,
  );
  const root = makeRepo();
  const today = dayKey(Date.now());
  // A plan filed 3 days ago and a bug filed 1 day ago, both finished today: the lags are
  // [3, 1] whole days and the day's lower median is the 1-day bug.
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned" },
    { heading: "## Done", body: `### Aged plan (planned ${daysAgoKey(3)} by the feature role; done ${today}; commit abc1234)` },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open" },
    { heading: "## Fixed", body: `### Aged bug (found by the qa role ${daysAgoKey(1)}); fixed ${today}; commit def4567)` },
  ]);
  const team = (await reportRun(root, ["--days", "4"])).out;
  assert.equal(lineOf(team, "Backlog lag median"), `**Backlog lag median:** ${md(today)} 1d`);
  const scoped = (await reportRun(root, ["--days", "4", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Backlog lag median"), undefined, "a scoped report still prints the lag median");
});

test("the row's red full-suite merge checks: each day's count of red full-suite checks", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: the red full-suite merge checks", /each day's red full-suite merge checks/);
  const root = makeRepo();
  const today = dayKey(Date.now());
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "build_check", status: "failed", scope: "merge", durationMs: 30_000 }),
    ev(todayTs(HOUR), "bugfix", { type: "build_check", status: "failed", scope: "merge", durationMs: 30_000 }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(team, "Red merge checks"), `**Red merge checks:** ${md(today)} ×2`);
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Red merge checks"), undefined, "a scoped report still prints the red checks");
});

test("the row's main-red wall-clock: how long main had no passing full check, from the main_check/main_red_hold rule, team report only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the main-red wall-clock",
    /each day's main-red wall-clock \(how long main had no passing full check, from G1's `main_check`\/`main_red_hold` rule; team report only\)/,
  );
  const root = makeRepo();
  const yesterday = dayKey(atLocalTs(1, 12));
  // A red hold opens the spell at 13:00 and a passing full check closes it at 13:30: the
  // day's red wall-clock is the 30m span.
  writeEvents(root, [
    ev(atLocalTs(1, 13), "tumwater", { type: "main_red_hold" }),
    ev(atLocalTs(1, 13) + 30 * MIN, "tumwater", { type: "main_check", status: "passed", durationMs: 60_000 }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(team, "Main red"), `**Main red:** ${md(yesterday)} 30m`);
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Main red"), undefined, "a scoped report still prints main's red time");
});

test("the row's main red by test: the failing tests main's red checks named, ranked by count descending with the name tie-break, team report only", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the main red by test line",
    /each day's main red by test \(which failing tests main's own red checks named, ranked by count descending, name the tie-break, from that same `main_check`\/`main_red_hold` trail; team report only\)/,
  );
  const root = makeRepo();
  writeEvents(root, [
    // test-b twice, then test-a, test-m and test-z once each: the count ranking puts test-b
    // first and the 1-count names tie-break alphabetically (test-a before test-m before test-z).
    ev(todayTs(2 * HOUR), "tumwater", { type: "main_red_hold", failingTests: ["test-b", "test-a", "test-b"] }),
    ev(todayTs(HOUR), "tumwater", { type: "main_red_hold", failingTests: ["test-m", "test-z"] }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(
    lineOf(team, "Main red by test"),
    `**Main red by test:** test-b — 2 · test-a — 1 · test-m — 1 · test-z — 1`,
  );
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Main red by test"), undefined, "a scoped report still prints main's red tests");
});

test("the row's median provider-slot and workspace-slot waits: per-day medians in the team report", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the provider-slot and workspace-slot wait medians",
    /each day's median provider-slot wait and each day's median workspace-slot wait in the team report/,
  );
  const root = makeRepo();
  const today = dayKey(Date.now());
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "provider_wait", waitedMs: 60_000 }),
    ev(todayTs(2 * HOUR), "feature", { type: "provider_wait", waitedMs: 180_000 }),
    ev(todayTs(3 * HOUR), "feature", { type: "slot_wait", waitedMs: 120_000 }),
    ev(todayTs(2 * HOUR), "feature", { type: "slot_wait", waitedMs: 240_000 }),
  ]);
  const team = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(team, "Provider wait median"), `**Provider wait median:** ${md(today)} 60s`);
  assert.equal(lineOf(team, "Workspace wait median"), `**Workspace wait median:** ${md(today)} 2m`);
  const scoped = (await reportRun(root, ["--days", "2", "--role", "feature"])).out;
  assert.equal(lineOf(scoped, "Provider wait median"), undefined, "a scoped report still prints the provider waits");
  assert.equal(lineOf(scoped, "Workspace wait median"), undefined, "a scoped report still prints the slot waits");
});

// ---- the per-role cost and token lines ----

test("the row's merged commits by role and each role's cost per merged commit", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: merged commits by role", /and with merged commits by role/);
  quotedClaim(row, "docs cli.md Audit row: cost per merged commit", /each role's cost per merged commit/);
  const root = makeRepo();
  // feature merged 2 commits for $1.00 of run spend ($0.50 per commit); bugfix spent $2.00
  // and merged nothing — the idle list names it beside the per-commit list.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "merged", commit: "a1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "merged", commit: "b2" }),
    ev(todayTs(4 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", costUsd: 1 }),
    ev(todayTs(3 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", costUsd: 2 }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Commits by role"), "**Commits by role:** feature — 2");
  assert.equal(lineOf(out, "Cost per commit"), "**Cost per commit:** feature — $0.50 (2) · bugfix — $2.00, no commits");
});

test("the row's work/maintenance split: merged commits by base-role tier", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: the work/maintenance split", /the work\/maintenance split/);
  const root = makeRepo();
  // feature is a work-tier role, organize a maintenance-tier one: the split counts each.
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "merged", commit: "a1" }),
    ev(todayTs(2 * HOUR), "feature", { type: "merged", commit: "b2" }),
    ev(todayTs(HOUR), "organize", { type: "merged", commit: "c3" }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Commits"), "**Commits:** 2 work / 1 maintenance");
});

test("the row's newly filed plans and bugs: the window's filing-stamp counts", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: newly filed plans and bugs", /the window's newly filed plans and bugs/);
  const root = makeRepo();
  const today = dayKey(Date.now());
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned", body: `### Alpha (planned ${today} by the feature role)\n\nBody.` },
    { heading: "## Done" },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    { heading: "## Open", body: `### Bar (found by the qa role ${today})` },
    { heading: "## Fixed" },
  ]);
  const totals = lineOf((await reportRun(root, ["--days", "2"])).out, "Totals") ?? "";
  assert.ok(totals.includes("· 1 plans added · 1 bugs filed"), `the totals line no longer carries the filings: ${totals}`);
  const json = await reportJson(root, ["--days", "2"]);
  assert.equal(json.totals.plansAdded, 1);
  assert.equal(json.totals.bugsFiled, 1);
});

test("the row's ranked per-role token lines and `Prompt tokens by role`: cache-read and before-first-edit shares clamped to the prompt total", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the Prompt tokens by role line",
    /ranked per-role lines for tokens, each role's prompt tokens and the share of them served from cache and the share sent before the role's first edit \(`Prompt tokens by role`, e\.g\. `feature — 12\.0k \(80% cached · 25% before first edit\)`; the before-first-edit share is read from `run_end\.preEditPromptTokens` clamped to the prompt total, and the parenthetical is absent when no run reported either reading\)/,
  );
  const root = makeRepo();
  // feature: 12000 prompt tokens, 9600 cached (80%), 3000 before its first edit (25%) — the
  // row's worked example. coverage: readings past the prompt total, clamped to 100%. bugfix:
  // a prompt with neither reading — the bare cell.
  writeEvents(root, [
    ev(todayTs(4 * HOUR), "feature", {
      type: "run_end", run: 1, result: "changed", tokens: 12_000,
      promptTokens: 12_000, cacheReadTokens: 9_600, preEditPromptTokens: 3_000,
    }),
    ev(todayTs(3 * HOUR), "coverage", {
      type: "run_end", run: 1, result: "changed", tokens: 1_000,
      promptTokens: 1_000, cacheReadTokens: 2_500, preEditPromptTokens: 4_000,
    }),
    ev(todayTs(2 * HOUR), "bugfix", { type: "run_end", run: 1, result: "changed", tokens: 5_000, promptTokens: 5_000 }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Tokens by role"), "**Tokens by role:** feature — 12.0k · bugfix — 5000 · coverage — 1000");
  assert.equal(
    lineOf(out, "Prompt tokens by role"),
    "**Prompt tokens by role:** feature — 12.0k (80% cached · 25% before first edit) · bugfix — 5000 · coverage — 1000 (100% cached · 100% before first edit)",
  );
});

test("the row's `Prompt tokens by role` parenthetical is absent when no run reported either reading", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the parenthetical's omission rule",
    /the parenthetical is absent when no run reported either reading/,
  );
  const root = makeRepo();
  // A prompt-free window: output tokens only, so the line prints with the bare dash.
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 1, result: "changed", tokens: 700 }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Prompt tokens by role"), "**Prompt tokens by role:** -");
});

test("the render's `Prompt tokens by role` shares clamp to the prompt total and rank prompt desc then name asc", () => {
  // The pure render's own rule, off stand-in days: feature's pre-edit reading (9000) is
  // clamped to its 12000 prompt total (75%), and the zero-reading role prints no parenthetical.
  const today = dayKey(Date.now());
  const data = mkReport(
    [
      mkReportDay(today, {
        tokensOut: 12_000,
        promptTokensByRole: { feature: 12_000, bugfix: 4_000 },
        cacheReadTokensByRole: { feature: 6_000 },
        preEditPromptTokensByRole: { feature: 9_000 },
      }),
    ],
    1,
  );
  const out = renderReportMarkdown(data);
  assert.equal(
    lineOf(out, "Prompt tokens by role"),
    "**Prompt tokens by role:** feature — 12.0k (50% cached · 75% before first edit) · bugfix — 4000",
  );
});

// ---- the rejection family ----

test("the row's rejections and post-merge rejections: from review_rejected, the afterMerge subset with a withheld reviewer fix excluded", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: the rejections line", /rejections \(from `review_rejected` events\)/);
  quotedClaim(
    row,
    "docs cli.md Audit row: the post-merge rejections line",
    /post-merge rejections \(those `review_rejected` events that carried `afterMerge: true` — a merged commit the reviewer turned back, whose rejection stays recorded on main; a reviewer fix its own pre-check withheld is excluded, since that review stays open and re-runs\)/,
  );
  const root = makeRepo();
  writeEvents(root, [
    ev(todayTs(3 * HOUR), "feature", { type: "review_rejected", run: 1, reasons: ["sloppy"] }),
    ev(todayTs(2 * HOUR), "feature", { type: "review_rejected", run: 2, reasons: ["sloppy"] }),
    // A post-merge turn-back of an already-merged commit: the costlier subset.
    ev(todayTs(HOUR), "feature", { type: "review_rejected", run: 3, reasons: ["sloppy"], afterMerge: true }),
    // The same subset's exclusion: a reviewer fix its own pre-check withheld stays out —
    // the review is still open and re-runs.
    ev(todayTs(40 * MIN), "feature", {
      type: "review_rejected", run: 4, reasons: ["sloppy"], afterMerge: true, withheldFix: "abc1234",
    }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Rejections by role"), "**Rejections by role:** feature — 4");
  assert.equal(lineOf(out, "Post-merge rejections by role"), "**Post-merge rejections by role:** feature — 1");
});

test("the row's dropped post-merge reviews: one per dropped verdict-less review, no line when none", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the dropped post-merge reviews line",
    /dropped post-merge reviews \(`review_dropped` events, one per dropped verdict-less review — the commit stays on main unreviewed; a day or window with none prints no line\)/,
  );
  const withDrops = makeRepo();
  writeEvents(withDrops, [
    ev(todayTs(2 * HOUR), "feature", { type: "review_dropped", run: 1 }),
    ev(todayTs(HOUR), "bugfix", { type: "review_dropped", run: 1 }),
    ev(todayTs(40 * MIN), "feature", { type: "review_dropped", run: 2 }),
  ]);
  const out = (await reportRun(withDrops, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Dropped post-merge reviews by role"), "**Dropped post-merge reviews by role:** feature — 2 · bugfix — 1");

  // A window with none prints no line at all.
  const without = makeRepo();
  writeEvents(without, [ev(todayTs(HOUR), "feature", { type: "run_end", run: 1, result: "changed" })]);
  const quiet = (await reportRun(without, ["--days", "2"])).out;
  assert.equal(lineOf(quiet, "Dropped post-merge reviews by role"), undefined, "a drop-free window still prints the line");
});

test("the row's revisions: rework rounds after a rejection", async () => {
  const row = auditRow();
  quotedClaim(row, "docs cli.md Audit row: the revisions line", /revisions \(rework rounds after a rejection\)/);
  const root = makeRepo();
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "revision", run: 2 }),
    ev(todayTs(HOUR), "feature", { type: "revision", run: 3 }),
    ev(todayTs(40 * MIN), "bugfix", { type: "revision", run: 2 }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Revisions by role"), "**Revisions by role:** feature — 2 · bugfix — 1");
});

test("the row's refusals: runs a role deliberately declined its entry, from run_end events whose result is refused", async () => {
  const row = auditRow();
  quotedClaim(
    row,
    "docs cli.md Audit row: the refusals line",
    /refusals \(runs a role deliberately declined its entry, from `run_end` events whose result is `refused`\)/,
  );
  const root = makeRepo();
  writeEvents(root, [
    ev(todayTs(2 * HOUR), "feature", { type: "run_end", run: 1, result: "refused", summary: "nothing to do" }),
    ev(todayTs(HOUR), "bugfix", { type: "run_end", run: 1, result: "refused", summary: "nothing to do" }),
    ev(todayTs(40 * MIN), "feature", { type: "run_end", run: 2, result: "refused", summary: "nothing to do" }),
  ]);
  const out = (await reportRun(root, ["--days", "2"])).out;
  assert.equal(lineOf(out, "Refusals by role"), "**Refusals by role:** feature — 2 · bugfix — 1");
});
