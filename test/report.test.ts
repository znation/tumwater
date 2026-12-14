import test from "node:test";
import assert from "node:assert/strict";
import { collectReport } from "../src/report/report-data.js";
import type { ReportData, SinceReport } from "../src/report/report-types.js";
import { renderReportMarkdown, promptTokensLine } from "../src/report/report-render.js";
import { renderSinceReportMarkdown } from "../src/report/report-since-render.js";
import { atLocalTs as at, dayKey, HOUR, ago, todayTs } from "./helpers/oracles.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { mkReportDay, zeroReportTotals } from "./fixtures/report-fixtures.js";
import { makeRepo, tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { runCli } from "./helpers/cli-harness.js";

// The usage collectors' unit tests (collectReport, collectReportSince) live in
// test/report-data.test.ts; this file pins the Markdown renders and the `tumwater report`
// CLI surface over them. The CLI entry point and its --json payloads live in
// report-cli.test.ts and the --role and --until scoping in report-scope.test.ts, split off so
// each file fits the gate's 30 s budget.

/** The zero-value `SinceReport` the renderSinceReportMarkdown fixtures below start from: each
 * test spreads it and overrides only the fields it pins, so a new required SinceReport field
 * gets its zero here once (the return type refuses to compile without it). The optional
 * prompt/notional role maps stay absent unless a test names them — their presence changes the
 * render — so they never ride the base. */
function zeroSinceReport(overrides: Partial<SinceReport>): SinceReport {
  return {
    sinceMs: HOUR,
    fromIso: new Date(ago(HOUR)).toISOString(),
    mainRedMs: 0,
    totals: { tokensOut: 0, runs: 0, commits: 0, costUsd: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    runsByRole: {},
    costByRole: {},
    rejectionsByRole: {},
    postMergeRejectionsByRole: {},
    revisionsByRole: {},
    refusalsByRole: {},
    failedRunsByRole: {},
    failedRunsByModel: {},
    imageReroutesByRole: {},
    compactionsByRole: {},
    checkpointCompactionsByRole: {},
    tokensByRole: {},
    commitsByRole: {},
    mergedByRole: {},
    mergeFailedByRole: {},
    mergeFailedByReason: {},
    costByProvider: {},
    notionalByProvider: {},
    runsByModel: {},
    tokensByModel: {},
    costByModel: {},
    cutOffRunsByModel: {},
    selfCheckRevertedRunsByModel: {},
    compactionsByModel: {},
    checkpointCompactionsByModel: {},
    notionalByModel: {},
    coversFullWindow: true,
    ...overrides,
  };
}

test("renderReportMarkdown pins the header, totals, table shape, and role line", () => {
  const from = "2026-09-08";
  const to = "2026-09-10";
  const data: ReportData = {
    days: 3,
    from,
    to,
    series: [
      { date: "2026-09-08", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-09", tokensOut: 600_000, runsByRole: { feature: 3, bugfix: 1 }, costByRole: {}, commits: 2, costUsd: 0.86, featuresDone: 1, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 1_234_567, runsByRole: { feature: 2 }, costByRole: {}, commits: 1, costUsd: 1.48, featuresDone: 0, bugsFixed: 1 },
    ],
    totals: { tokensOut: 1_834_567, runs: 6, commits: 3, costUsd: 2.34, featuresDone: 1, bugsFixed: 1, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    coversFullWindow: true,
  };
  const lines = renderReportMarkdown(data).split("\n");

  assert.equal(lines[0], "# tumwater usage report");
  assert.equal(lines[1], "");
  assert.equal(lines[2], `Window: ${from} → ${to} (3 days) · source: events.jsonl (rotated at 16 MB, 5 kept)`);
  assert.equal(lines[3], "");
  assert.equal(
    lines[4],
    "**Totals:** 1.8M output tokens · 6 runs · 3 commits · $2.34 · 1 features done · 1 bugs fixed",
  );
  assert.equal(lines[5], "");
  assert.equal(lines[6], "| day | tokens out | runs | commits | cost |");
  assert.equal(lines[7], "| --- | ---: | ---: | ---: | ---: |");
  // Zero day: no bar, token count as-is.
  assert.equal(lines[8], `| 09-08 | 0 | 0 | 0 | $0.00 |`);
  // Middle day: one decimal + k suffix; bar = round(20·600000/1234567) = 10 blocks.
  assert.equal(lines[9], `| 09-09 | 600.0k ${"█".repeat(10)} | 4 | 2 | $0.86 |`);
  // Max day: exactly 20 blocks; M suffix above a million.
  assert.equal(lines[10], `| 09-10 | 1.2M ${"█".repeat(20)} | 2 | 1 | $1.48 |`);
  assert.equal(lines[11], "");
  // Window totals per role: feature 3+2=5 before bugfix 1 (count desc); the cost line under
  // it renders "-" — no role in this fixture carries spend.
  assert.equal(lines[12], "**Runs by role:** feature — 5 · bugfix — 1");
  assert.equal(lines[13], "**Tokens by role:** -", "no token spend renders '-' like the cost line");
  assert.equal(lines[14], "**Prompt tokens by role:** -", "no prompt tokens render '-' like the output-token line above it");
  assert.equal(lines[15], "**Cost by role:** -");
  assert.equal(lines[16], "**Rejections by role:** -", "no rejections renders the line as '-', the shared zero-means-absent convention");
  assert.equal(lines[17], "**Post-merge rejections by role:** -", "no post-merge rejections renders the line as '-', its sibling's convention");
});

test("renderReportMarkdown appends the window's newly filed plans and bugs to the totals line", () => {
  const data: ReportData = {
    days: 3,
    from: "2026-09-08",
    to: "2026-09-10",
    series: [
      { date: "2026-09-08", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, plansAdded: 1, bugsFiled: 1 },
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, plansAdded: 1 },
    ],
    totals: { tokensOut: 0, runs: 0, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0, plansAdded: 2, bugsFiled: 1 },
    coversFullWindow: true,
  };
  const lines = renderReportMarkdown(data).split("\n");
  assert.equal(
    lines[4],
    "**Totals:** 0 output tokens · 0 runs · 0 commits · $0.00 · 0 features done · 0 bugs fixed · 2 plans added · 1 bugs filed",
  );
});

test("renderReportMarkdown prints a Rejections by role line ranked by count, only when rejections exist", () => {
  const md = renderReportMarkdown({
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, rejectionsByRole: { feature: 1 }, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, rejectionsByRole: { feature: 2, qa: 1 }, postMergeRejectionsByRole: { feature: 2 }, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  });
  assert.match(md, /\*\*Rejections by role:\*\* feature — 3 · qa — 1/, "window rejections rank by count desc then name asc");
  assert.match(md, /\*\*Post-merge rejections by role:\*\* feature — 2/, "the post-merge line ranks its afterMerge subset like its sibling");
});

test("report folds revision events into Revisions by role, beside Rejections by role", async () => {
  const root = makeRepo();
  // One rejection yesterday; two revisions today, on distinct roles. The window's day report
  // must render rejections and revisions as two independent lines, and --json must carry the
  // new revisionsByRole field only on the day(s) that have one (zero-means-absent).
  writeEvents(root, [
    JSON.stringify({ ts: at(1), loop: "feature", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "revision", action: "applied", round: 1, sha: "abc" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "revision", action: "conflict", round: 2, sha: "def" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "2");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Rejections by role:\*\* feature — 1/);
  assert.match(md.out, /\*\*Revisions by role:\*\* clean — 1 · feature — 1/, "revisions fold as their own line, ranked desc then name asc like rejections");

  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "2")).out);
  const today = json.series[1];
  const yesterday = json.series[0];
  assert.deepEqual(today.revisionsByRole, { feature: 1, clean: 1 }, "--json carries revisionsByRole on the day that has them");
  assert.ok(!("revisionsByRole" in yesterday), "a day with no revision carries no revisionsByRole key (zero means absent)");
  assert.equal(yesterday.rejectionsByRole?.feature, 1, "the rejection still lands on its own day");
});

test("report renders 'Revisions by role: -' when the window has no revision events", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Revisions by role:\*\* -/, "no revisions render the line as '-', the zero-means-absent convention");
});

test("report --since narrows Revisions by role to the scoped base role", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "revision", action: "applied", round: 1, sha: "abc" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "clean", type: "revision", action: "conflict", round: 1, sha: "def" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  assert.match(team.out, /\*\*Revisions by role:\*\* clean — 1 · feature — 1/, "the team window sums both roles' revisions, ranked name asc on a tie");

  const scoped = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.equal(scoped.code, 0);
  assert.match(scoped.out, /\*\*Revisions by role:\*\* feature — 1/, "scoping --since narrows revisions to the base role");
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.revisionsByRole, { feature: 1 }, "the scoped since JSON narrows revisionsByRole");

  const cleanNone = await runCli(root, "report", "--role", "bugfix", "--since", "6h");
  assert.equal(cleanNone.code, 0);
  assert.match(cleanNone.out, /\*\*Revisions by role:\*\* -/, "a scoped role with no revisions carries an empty map that renders '-'");
});

test("report folds error-class run_ends into Failed runs by role, beside Revisions by role", async () => {
  const root = makeRepo();
  // Two failed runs today on distinct roles (one hard error, one merge_conflict), a clean
  // run yesterday, and one revision. The day report must fold the failing run_ends into
  // their own line, --json must carry failedRunsByRole only on the day that has failures
  // (zero-means-absent), and the failed tally must never subtract from Runs by role.
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "error", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 2, result: "merge_conflict", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(1), loop: "feature", type: "run_end", run: 3, result: "changed", tokens: 20 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "revision", action: "applied", round: 1, sha: "abc" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "2");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Failed runs by role:\*\* clean — 1 · feature — 1/, "error-class run_ends fold as their own line, ranked desc then name asc");
  assert.match(md.out, /\*\*Revisions by role:\*\* feature — 1/, "revisions stay on their own line");
  assert.match(md.out, /\*\*Runs by role:\*\* feature — 2 · clean — 1/, "the failed runs still count in Runs by role (never subtracted)");
  assert.match(md.out, /\*\*Totals:\*\* [^\n]*3 runs · 2 failed runs · 0 commits/, "the day totals line names the window's failed-run count beside runs");

  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "2")).out);
  const today = json.series[1];
  const yesterday = json.series[0];
  assert.deepEqual(today.failedRunsByRole, { feature: 1, clean: 1 }, "--json carries failedRunsByRole on the day that has them");
  assert.ok(!("failedRunsByRole" in yesterday), "a day with no failure carries no failedRunsByRole key (zero means absent)");
  assert.equal(json.totals.failedRuns, 2, "--json carries the window's failed-run count in totals");
});

test("report --since folds failed runs by role and narrows to the scoped base role", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "error", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "clean", type: "run_end", run: 2, result: "no_change", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  assert.match(team.out, /\*\*Failed runs by role:\*\* feature — 1/, "the team window counts only the error-class role (no_change is not a failure)");

  const scoped = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.equal(scoped.code, 0);
  assert.match(scoped.out, /\*\*Failed runs by role:\*\* feature — 1/, "scoping --since narrows failed runs to the base role");
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.failedRunsByRole, { feature: 1 }, "the scoped since JSON narrows failedRunsByRole");

  const cleanNone = await runCli(root, "report", "--role", "clean", "--since", "6h");
  assert.equal(cleanNone.code, 0);
  assert.match(cleanNone.out, /\*\*Failed runs by role:\*\* -/, "a scoped role with no failures renders '-'");
  assert.doesNotMatch(cleanNone.out, /failed runs?/, "a scoped role with no failures carries no failed-run cell on the totals line");
  assert.match(team.out, /\*\*Totals:\*\* [^\n]*2 runs · 1 failed run · 0 commits/, "the --since totals line names the window's failed-run count beside runs");
  assert.match(scoped.out, /\*\*Totals:\*\* [^\n]*1 runs · 1 failed run · 0 commits/, "the scoped --since totals line names only the scoped role's failed run");
  const teamJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.equal(teamJson.totals.failedRuns, 1, "the team --since totals JSON carries the failed-run count");
  assert.equal(scopedJson.totals.failedRuns, 1, "the scoped --since totals JSON carries the scoped role's count");
});

test("report folds refused run_ends into Refusals by role, beside Revisions by role", async () => {
  const root = makeRepo();
  // Two refusals today on distinct roles, plus one clean run_end today and one revision. A
  // refusal is a deliberate outcome (result "refused") — not error-class — so it gets its own
  // line and must never join Failed runs by role, while Runs by role still counts it.
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "refused", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 2, result: "refused", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 3, result: "changed", tokens: 20 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "revision", action: "applied", round: 1, sha: "abc" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "2");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Refusals by role:\*\* clean — 1 · feature — 1/, "refused run_ends fold as their own line, ranked desc then name asc");
  assert.match(md.out, /\*\*Revisions by role:\*\* feature — 1/, "revisions stay on their own line");
  assert.match(md.out, /\*\*Runs by role:\*\* bugfix — 1 · clean — 1 · feature — 1/, "the refused runs still count in Runs by role (never subtracted)");
  assert.match(md.out, /\*\*Failed runs by role:\*\* -/, "a refusal is not error-class, so Failed runs by role stays empty");

  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "2")).out);
  const today = json.series[1];
  assert.deepEqual(today.refusalsByRole, { feature: 1, clean: 1 }, "--json carries refusalsByRole on the day that has them");
  assert.ok(!("failedRunsByRole" in today), "a refused run is not error-class, so no failedRunsByRole key");
});

test("report --since folds refused runs by role and narrows to the scoped base role", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "refused", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "clean", type: "run_end", run: 2, result: "refused", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  assert.match(team.out, /\*\*Refusals by role:\*\* clean — 1 · feature — 1/, "the team window sums both roles' refusals, ranked name asc on a tie");

  const scoped = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.equal(scoped.code, 0);
  assert.match(scoped.out, /\*\*Refusals by role:\*\* feature — 1/, "scoping --since narrows refusals to the base role");
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.refusalsByRole, { feature: 1 }, "the scoped since JSON narrows refusalsByRole");
});

test("report folds run_end compactions into Compactions by role, after Refusals by role", async () => {
  const root = makeRepo();
  // Two compactions on a feature run, one on a clean run, and a run that reported none at all
  // (an older event shape): the count is a parallel tally, never subtracted from Runs by role,
  // and the compaction-free run contributes no key and no cell.
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "refused", tokens: 10, compactions: 2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 2, result: "changed", tokens: 5, compactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 3, result: "changed", tokens: 20 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "2");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Refusals by role:\*\* feature — 1/, "the refusals line the new line sits under");
  assert.match(md.out, /\*\*Compactions by role:\*\* feature — 2 · clean — 1/, "count desc, name asc on a tie");
  assert.ok(
    md.out.indexOf("**Compactions by role:**") > md.out.indexOf("**Refusals by role:**"),
    "the compactions line prints directly after the refusals line",
  );
  assert.match(md.out, /\*\*Runs by role:\*\* bugfix — 1 · clean — 1 · feature — 1/, "compactions never subtract from runs");

  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "2")).out);
  const today = json.series[1];
  assert.deepEqual(today.compactionsByRole, { feature: 2, clean: 1 }, "--json carries compactionsByRole on the day that has them");

  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "2");
  assert.equal(quietMd.code, 0);
  assert.ok(!quietMd.out.includes("**Compactions by role:**"), "a compaction-free day prints no line");
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "2")).out);
  assert.ok(!("compactionsByRole" in quietJson.series[1]), "a compaction-free day carries no key");
});

test("report --since folds compactions by role and narrows to the scoped base role", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: 2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(90 * 60_000), loop: "feature-2", type: "run_end", run: 2, result: "changed", tokens: 5, compactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(20 * 60_000), loop: "clean", type: "run_end", run: 3, result: "changed", tokens: 5, compactions: 3 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  assert.match(team.out, /\*\*Compactions by role:\*\* clean — 3 · feature — 2 · feature-2 — 1/, "the team window sums every day's compactions, ranked count desc then name asc");

  const scoped = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.equal(scoped.code, 0);
  assert.match(scoped.out, /\*\*Compactions by role:\*\* feature — 3/, "scoping --since narrows compactions to the base role");
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.compactionsByRole, { feature: 3 }, "the scoped since JSON narrows compactionsByRole");
});

test("report folds run_end checkpointCompactions into a line beside Compactions by role", async () => {
  const root = makeRepo();
  // Three arms, matching the plan's acceptance case: a feature run with one checkpoint-driven
  // compaction of two, a clean run whose one compaction is automatic (no `checkpointCompactions`
  // field — pi's own force-compaction, and every event an older build wrote), and a bugfix run
  // reporting no compaction at all.
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: 2, checkpointCompactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 2, result: "changed", tokens: 5, compactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 3, result: "changed", tokens: 20 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "2");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compactions by role:\*\* feature — 2 · clean — 1/, "the total line keeps counting every origin");
  assert.match(
    md.out,
    /\*\*Checkpoint compactions by role:\*\* feature — 1/,
    "the split line names only the role with checkpoint-driven compactions",
  );
  assert.ok(
    md.out.includes("**Compactions by role:** feature — 2 · clean — 1\n**Checkpoint compactions by role:** feature — 1"),
    "the split line prints on the line directly after the total line",
  );
  assert.match(md.out, /\*\*Refusals by role:\*\*/, "the line the pair sits under still prints");

  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "2")).out);
  const today = json.series[1];
  assert.deepEqual(today.checkpointCompactionsByRole, { feature: 1 }, "--json carries checkpointCompactionsByRole beside the total");
  assert.deepEqual(today.compactionsByRole, { feature: 2, clean: 1 }, "and the total map unchanged");

  // A day whose compactions are all pi's own keeps its exact shape: no line, no key.
  const automatic = makeRepo();
  writeEvents(automatic, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const automaticMd = await runCli(automatic, "report", "--days", "2");
  assert.equal(automaticMd.code, 0);
  assert.match(automaticMd.out, /\*\*Compactions by role:\*\* feature — 1/, "the total line still prints");
  assert.ok(
    !automaticMd.out.includes("**Checkpoint compactions by role:**"),
    "an automatic-only day prints no split line",
  );
  const automaticJson = JSON.parse((await runCli(automatic, "report", "--json", "--days", "2")).out);
  assert.ok(
    !("checkpointCompactionsByRole" in automaticJson.series[1]),
    "and an automatic-only day carries no key: its exact pre-change shape",
  );
});

test("report --since folds checkpoint compactions by role and narrows to the scoped base role", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: 1, checkpointCompactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(90 * 60_000), loop: "feature-2", type: "run_end", run: 2, result: "changed", tokens: 5, compactions: 4, checkpointCompactions: 3 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(20 * 60_000), loop: "clean", type: "run_end", run: 3, result: "changed", tokens: 5, compactions: 3 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  assert.match(
    team.out,
    /\*\*Checkpoint compactions by role:\*\* feature-2 — 3 · feature — 1/,
    "the team window sums every day's split, ranked count desc then name asc, and omits the automatic-only role",
  );
  assert.match(team.out, /\*\*Compactions by role:\*\* feature-2 — 4 · clean — 3 · feature — 1/, "the total line ranks all three roles and keeps counting every origin");

  const scoped = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.equal(scoped.code, 0);
  assert.match(scoped.out, /\*\*Checkpoint compactions by role:\*\* feature — 4/, "scoping --since folds the instance's split onto its base role");
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.checkpointCompactionsByRole, { feature: 4 }, "the scoped since JSON narrows checkpointCompactionsByRole");
});

test("report --since prints no compaction line for a compaction-free window and no checkpoint line when every compaction is automatic", async () => {
  // The --since compaction pair's zero-means-absent contract, the twin of the day render's:
  // an older log whose runs reported no compactions at all prints neither line, and a window
  // whose compactions are all pi's own keeps the total line and prints no split line — the
  // exact shapes these windows had before the pair existed. The presence pins above cannot
  // catch a gate that flipped to always-print: a "-" line only shows in an empty window.
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--since", "6h");
  assert.equal(quietMd.code, 0);
  assert.ok(!quietMd.out.includes("**Compactions by role:**"), "a compaction-free window prints no compactions line");
  assert.ok(!quietMd.out.includes("**Checkpoint compactions by role:**"), "and no checkpoint split line either");

  const automatic = makeRepo();
  writeEvents(automatic, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: 2 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const automaticMd = await runCli(automatic, "report", "--since", "6h");
  assert.equal(automaticMd.code, 0);
  assert.match(automaticMd.out, /\*\*Compactions by role:\*\* feature — 2/, "the automatic-only window still prints the total line");
  assert.ok(!automaticMd.out.includes("**Checkpoint compactions by role:**"), "an automatic-only window prints no split line");
});

test("renderReportMarkdown prints the fixed bugs' Validation gaps as a team-only line", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    series: base.series,
    totals: { ...base.totals, validationGapsByTag: { "no-repro": 2, "no-fake": 1 } },
  };
  const md = renderReportMarkdown(data);
  // Count desc then name asc, printed right after the Commits line.
  assert.match(md, /\*\*Validation gaps:\*\* no-repro — 2 · no-fake — 1/);
  const commitIdx = md.indexOf("**Commits:");
  const gapIdx = md.indexOf("**Validation gaps:");
  assert.ok(gapIdx > commitIdx, "the Validation gaps line follows the Commits line");

  // A role-scoped report or an empty tally prints no such line.
  const scoped: ReportData = { ...base, role: "bugfix", totals: { ...base.totals, validationGapsByTag: { "no-repro": 1 } } };
  assert.ok(!renderReportMarkdown(scoped).includes("**Validation gaps:"));
  const emptyTags: ReportData = { ...base, totals: { ...base.totals, validationGapsByTag: {} } };
  assert.ok(!renderReportMarkdown(emptyTags).includes("**Validation gaps:"));
  const noTags: ReportData = { ...base };
  assert.ok(!renderReportMarkdown(noTags).includes("**Validation gaps:"));
});

test("renderReportMarkdown prints the Backlog lag median line per day that carries one, team-only", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    series: [
      { ...base.series[0]!, backlogLagMedianDays: 3 },
      base.series[1]!,
    ],
  };
  const md = renderReportMarkdown(data);
  const lagIdx = md.indexOf("**Backlog lag median:");
  assert.ok(lagIdx >= 0, "a day carrying the field prints the line");
  const commitIdx = md.indexOf("**Commits:");
  assert.ok(lagIdx > commitIdx, "the Backlog lag median line follows the Commits line");
  assert.match(md, new RegExp("\\*\\*Backlog lag median:\\*\\* " + base.series[0]!.date.slice(5) + " 3d"));

  // No day carrying the field prints no line.
  const noLag: ReportData = { ...base };
  assert.ok(!renderReportMarkdown(noLag).includes("**Backlog lag median:"));
  // A role-scoped report never prints the line (a lag has no role).
  const scoped: ReportData = { ...base, role: "bugfix" };
  assert.ok(!renderReportMarkdown(scoped).includes("**Backlog lag median:"));
});

test("renderReportMarkdown prints commits by role and the work/maintenance split with commits per item", () => {
  const data: ReportData = {
    days: 1,
    from: "2026-09-10",
    to: "2026-09-10",
    series: [
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 5, commitsByRole: { clean: 3, feature: 2 }, workCommits: 2, maintenanceCommits: 3, costUsd: 0, featuresDone: 1, bugsFixed: 1 },
    ],
    totals: { tokensOut: 0, runs: 0, commits: 5, commitsByRole: { clean: 3, feature: 2 }, workCommits: 2, maintenanceCommits: 3, costUsd: 0, featuresDone: 1, bugsFixed: 1, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    coversFullWindow: true,
  };
  const md = renderReportMarkdown(data);
  assert.match(md, /\*\*Commits by role:\*\* clean — 3 · feature — 2/);
  assert.match(md, /\*\*Commits:\*\* 2 work \/ 3 maintenance · 2\.5 commits per backlog item/);
});

test("renderReportMarkdown shows the merge line under Totals only when merge ran", () => {
  const base = collectReport(tmpdir(), 2);
  // Zero merge runs: the line is omitted entirely, so a team with no merge spend
  // renders byte-identically to the pre-merge-line shape.
  assert.ok(!renderReportMarkdown(base).includes("merge runs"));
  const data: ReportData = {
    ...base,
    totals: { ...base.totals, tokensOut: 45_500, costUsd: 0.95, mergeRuns: 12, mergeTokens: 45_200, mergeCostUsd: 0.84 },
  };
  assert.match(
    renderReportMarkdown(data),
    /of which merge runs: 12 runs · 45\.2k tokens · \$0\.84 \(reviewer \+ conflict resolution\)/,
  );
});

test("renderReportMarkdown shows (N failed) on the merge line only when some merge failed", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    totals: {
      ...base.totals,
      tokensOut: 45_500, costUsd: 0.95, mergeRuns: 12, mergeFailed: 3, mergeTokens: 45_200, mergeCostUsd: 0.84,
    },
  };
  assert.match(
    renderReportMarkdown(data),
    /of which merge runs: 12 runs \(3 failed\) · 45\.2k tokens · \$0\.84 \(reviewer \+ conflict resolution\)/,
  );
  // Zero failures: the annotation stays off — a merge-ful but failure-free line is untouched.
  const clean: ReportData = {
    ...base,
    totals: { ...base.totals, tokensOut: 45_500, costUsd: 0.95, mergeRuns: 12, mergeTokens: 45_200, mergeCostUsd: 0.84 },
  };
  assert.match(
    renderReportMarkdown(clean),
    /of which merge runs: 12 runs · 45\.2k tokens · \$0\.84 \(reviewer \+ conflict resolution\)/,
  );
  assert.ok(!renderReportMarkdown(clean).includes("0 failed"), "a failure-free line never prints (0 failed)");
});

test("renderReportMarkdown renders token counts through the shared compactTokens rule", () => {
  const data: ReportData = {
    days: 1,
    from: "2026-09-10",
    to: "2026-09-10",
    series: [
      { date: "2026-09-10", tokensOut: 1_500, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: { tokensOut: 1_500, runs: 0, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    coversFullWindow: true,
  };
  const md = renderReportMarkdown(data);
  // compactTokens leaves values below 10k bare (the report's old private copy suffixed them at
  // 1k); pin the shared rule so the table and totals cannot drift from the status table again.
  assert.match(md, /\| 09-10 \| 1500 █{20} \| 0 \| 0 \| \$0\.00 \|/);
  assert.match(md, /\*\*Totals:\*\* 1500 output tokens/);
});

test("renderReportMarkdown shows a one-day window as one whole day, matching the failure digest", () => {
  const data: ReportData = {
    days: 1,
    from: "2026-09-10",
    to: "2026-09-10",
    series: [
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(data), /^Window: 2026-09-10 → 2026-09-10 \(1 day\) · source: events\.jsonl \(rotated at 16 MB, 5 kept\)$/m);
});

test("renderReportMarkdown shows no bars for an all-zero window and min width 1 above zero", () => {
  const data = collectReport(tmpdir(), 3); // every source missing → all zeros
  const md = renderReportMarkdown(data);
  assert.ok(!md.includes("█"), "no bars when every day is zero");
  for (const d of data.series) {
    assert.match(md, new RegExp(`\\| ${d.date.slice(5)} \\| 0 \\| 0 \\| 0 \\| \\$0\\.00 \\|`));
  }
  assert.match(md, /\*\*Runs by role:\*\* -/);

  // <1000 renders as-is; a nonzero day below the max still gets one block (min width).
  const tweaked: ReportData = {
    ...data,
    series: data.series.map((d) => ({
      ...d,
      tokensOut: d.date === data.to ? 999 : d.date === data.from ? 1 : 0,
    })),
    totals: { ...data.totals, tokensOut: 1000 },
  };
  const md2 = renderReportMarkdown(tweaked);
  assert.match(md2, new RegExp(`\\| ${data.to.slice(5)} \\| 999 ${"█".repeat(20)} \\|`));
  assert.match(md2, new RegExp(`\\| ${data.from.slice(5)} \\| 1 █ \\|`));
});

test("renderReportMarkdown orders the role line by count desc then name asc", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    series: [
      { date: base.from, tokensOut: 0, runsByRole: { zeta: 5, alpha: 5 }, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: base.to, tokensOut: 0, runsByRole: { beta: 2 }, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: { ...base.totals, runs: 12 },
  };
  assert.match(renderReportMarkdown(data), /\*\*Runs by role:\*\* alpha — 5 · zeta — 5 · beta — 2/);
});

test("renderReportMarkdown prints a Cost by role line ranked by spend desc then name asc", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    series: [
      { date: base.from, tokensOut: 0, runsByRole: { feature: 3, zeta: 1 }, costByRole: { feature: 0.3 }, commits: 0, costUsd: 0.3, featuresDone: 0, bugsFixed: 0 },
      { date: base.to, tokensOut: 0, runsByRole: { bugfix: 1 }, costByRole: { alpha: 0.9, bugfix: 0.9, feature: 0 }, commits: 0, costUsd: 1.8, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: { ...base.totals, runs: 5, costUsd: 2.1 },
  };
  const md = renderReportMarkdown(data);
  // Ranked by spend (the two $0.90 roles first), not by run count — feature leads the runs
  // line with 3 runs but sits last on the cost line; equal spend breaks by name asc (alpha
  // before bugfix). zeta has runs but no spend, and feature's $0 entry: both omitted.
  assert.match(md, /\*\*Cost by role:\*\* alpha — \$0\.90 · bugfix — \$0\.90 · feature — \$0\.30/);
  assert.match(md, /\*\*Runs by role:\*\* feature — 3 · bugfix — 1 · zeta — 1/);
  // The window's role split sums exactly to the Totals cost (both sourced from run_end alone).
  assert.match(md, /\*\*Totals:\*\* 0 output tokens · 5 runs · 0 commits · \$2\.10 ·/);
});

test("renderReportMarkdown folds providerCost into Cost by provider and Estimated by provider, team-only", () => {
  const root = makeRepo();
  // A multi-provider day: the default provider's real spend and a claude subscription seam's
  // notional spend ride two run_ends' providerCost, and a merge's reviewer spend keys to
  // the reviewer's provider.
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, costUsd: 1.5, providerCost: { deepinfra: { costUsd: 1.5, notionalCostUsd: 0 } } }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 2, result: "changed", tokens: 20, notionalCostUsd: 2, providerCost: { claude: { costUsd: 0, notionalCostUsd: 2 } } }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "merge_done", commit: "abc1234", tokens: 5, costUsd: 0.4, providerCost: { claude: { costUsd: 0.4, notionalCostUsd: 0 } } }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = renderReportMarkdown(collectReport(root, 2));
  // The parallel provider line: real spend per provider, the merge's reviewer spend folding
  // under claude, ranked by spend desc then name asc.
  assert.match(md, /\*\*Cost by provider:\*\* deepinfra — \$1\.50 · claude — \$0\.40/);
  // A subscription seam's API-equivalent spend lands on its own notional provider line.
  assert.match(md, /\*\*Estimated by provider:\*\* claude — \$2\.00/);
  // The provider maps are a parallel tally, never subtracted: the per-role lines keep their
  // exact current values (Cost by role from run_end costByRole alone — clean's notional run
  // adds no real costByRole entry), and the totals still sum the merge share.
  assert.match(md, /\*\*Cost by role:\*\* feature — \$1\.50/);
  assert.match(md, /\*\*Totals:\*\* 35 output tokens · 2 runs · 0 commits · \$1\.90 ·/);
  // A role-scoped report prints no provider line — a provider is not a role, so the attribution
  // is team-only (ROLE_SCOPE_NOTE stays unchanged).
  const scoped = renderReportMarkdown(collectReport(root, 2, "feature"));
  assert.ok(!scoped.includes("Cost by provider"), "a role-scoped report omits the provider line");
});

test("renderReportMarkdown splits model spend beside a shared provider, team-only", () => {
  const root = makeRepo();
  // Two selectors on ONE provider: the model lines split what the provider line sums, and
  // the totals do not move (the model maps are a parallel attribution, not a partition).
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, costUsd: 1.5, providerCost: { acme: { costUsd: 1.5, notionalCostUsd: 0 } } }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 2, result: "changed", tokens: 20, costUsd: 0.5, notionalCostUsd: 2, providerCost: { acme: { costUsd: 0.5, notionalCostUsd: 2 } } }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = renderReportMarkdown(collectReport(root, 2));
  // The provider line sums both selectors' spend; the model lines split it per selector,
  // ranked by amount descending then selector ascending.
  assert.match(md, /\*\*Cost by provider:\*\* acme — \$2\.00/);
  assert.match(md, /\*\*Estimated by provider:\*\* acme — \$2\.00/);
  assert.match(md, /\*\*Cost by model:\*\* acme\/m1 — \$1\.50 · acme\/m2 — \$0\.50/);
  assert.match(md, /\*\*Estimated by model:\*\* acme\/m2 — \$2\.00/);
  // The parallel attribution never subtracts: the role lines and the totals keep their
  // exact values.
  assert.match(md, /\*\*Cost by role:\*\* feature — \$1\.50 · clean — \$0\.50/);
  assert.match(md, /\*\*Totals:\*\* 30 output tokens · 2 runs · 0 commits · \$2\.00/);
  // A role-scoped report prints neither model spend line — a model is not a role.
  const scoped = renderReportMarkdown(collectReport(root, 2, "feature"));
  assert.ok(!scoped.includes("Cost by model"), "a role-scoped report omits Cost by model");
  assert.ok(!scoped.includes("Estimated by model"), "a role-scoped report omits Estimated by model");
});

test("report omits Cost by provider and the provider JSON maps when no event carries providerCost", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = renderReportMarkdown(collectReport(root, 2));
  assert.ok(!md.includes("Cost by provider"), "no providerCost renders no provider line");
  assert.ok(!md.includes("Estimated by provider"), "nor a notional provider line");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "2")).out);
  const day = json.series.find((d: { date: string }) => d.date === dayKey(at(0)));
  assert.ok(!("costByProvider" in day), "report --json omits costByProvider when no provider spent");
  assert.ok(!("notionalByProvider" in day), "and notionalByProvider");
});

test("--since sums per-provider spend across the window into Cost by provider", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(5 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, costUsd: 0.5, providerCost: { deepinfra: { costUsd: 0.5, notionalCostUsd: 0 } } }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(2 * HOUR), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 8, costUsd: 0.5, providerCost: { deepinfra: { costUsd: 0.5, notionalCostUsd: 0 } } }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR), loop: "plan", type: "run_end", run: 3, result: "changed", tokens: 5, notionalCostUsd: 1, providerCost: { claude: { costUsd: 0, notionalCostUsd: 1 } } }), // retired-name-ok: legacy event field in a fixture
  ]);
  const json = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  // Summed across the window like costByRole: both deepinfra runs fold into one provider cell.
  assert.deepEqual(json.costByProvider, { deepinfra: 1 });
  assert.deepEqual(json.notionalByProvider, { claude: 1 });
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Cost by provider:\*\* deepinfra — \$1\.00/);
  assert.match(md.out, /\*\*Estimated by provider:\*\* claude — \$1\.00/);
});

test("renderReportMarkdown prints a Tokens by role line ranked by tokens desc, its own data", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    series: [
      // alpha carries 4000 tokens but spends $0 — it must lead the tokens line while the
      // cost line omits it, proving the tokens line renders its own data.
      { date: base.from, tokensOut: 0, runsByRole: { feature: 5, alpha: 1 }, tokensByRole: { alpha: 4000, feature: 5000 }, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: base.to, tokensOut: 0, runsByRole: { bugfix: 1 }, tokensByRole: { feature: 7000, beta: 800 }, costByRole: { beta: 0.5 }, commits: 0, costUsd: 0.5, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: { ...base.totals, runs: 7, costUsd: 0.5 },
  };
  const md = renderReportMarkdown(data);
  // feature 5000+7000 = 12.0k, alpha 4000, beta 800 — ranked tokens desc then name asc.
  assert.match(md, /\*\*Tokens by role:\*\* feature — 12\.0k · alpha — 4000 · beta — 800/);
  // alpha holds 4000 tokens but spent $0, so it leads the tokens line while the cost line
  // omits it — the two lines render different data, not a re-render of Cost by role.
  assert.match(md, /\*\*Cost by role:\*\* beta — \$0\.50/);
});

test("renderReportMarkdown prints a Prompt tokens by role line with the cache-read share", () => {
  const base = collectReport(tmpdir(), 2);
  const data: ReportData = {
    ...base,
    series: [
      { date: base.from, tokensOut: 0, runsByRole: {}, promptTokensByRole: { feature: 7000 }, cacheReadTokensByRole: { feature: 5600 }, preEditPromptTokensByRole: { feature: 2500 }, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: base.to, tokensOut: 0, runsByRole: {}, promptTokensByRole: { feature: 5000, bugfix: 5000 }, cacheReadTokensByRole: { feature: 4000 }, preEditPromptTokensByRole: { feature: 500 }, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: { ...base.totals, runs: 0 },
  };
  const md = renderReportMarkdown(data);
  const lines = md.split("\n");
  // feature 7000+5000 = 12.0k with 5600+4000 = 9600 cached (80%); bugfix 5000 uncached.
  assert.match(md, /\*\*Prompt tokens by role:\*\* feature — 12\.0k \(80% cached · 25% before first edit\) · bugfix — 5000/);
  const tokensIdx = lines.findIndex((l) => l.startsWith("**Tokens by role:"));
  const promptIdx = lines.findIndex((l) => l.startsWith("**Prompt tokens by role:"));
  assert.equal(promptIdx, tokensIdx + 1, "the prompt line sits directly after the output-token line");
  // bugfix sent 5000 prompts with no cache read — its cell carries no parenthetical share.
  assert.ok(!md.includes("bugfix — 5000 ("), "a role with no cache read and no pre-edit reading carries no parenthetical");
  assert.ok(!md.includes("bugfix — 5000 ·"), "bugfix renders with no parenthetical at all");
});

// This file's assertions match combined stdout+stderr via the shared runCli bridge; a few
// assertions need the streams apart, so those call cli-harness's cli() directly.

test("tumwater report prints the Markdown report and validates --days", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: at(3), loop: "feature", type: "run_end", run: 1, result: "no_change", tokens: 313 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 42 }), // retired-name-ok: legacy event field in a fixture
  ]);
  writeBacklogFile(root, "PLANS.md", [
    { heading: "## Planned" },
    { heading: "## Done", body: `- Epitaph (planned 2026-09-01, done ${dayKey(at(0))}; commit abc)` },
  ]);

  const full = await runCli(root, "report");
  assert.equal(full.code, 0);
  assert.match(full.out, /^# tumwater usage report/m);
  assert.match(full.out, /\(14 days\)/); // default window
  assert.match(full.out, /355 output tokens/); // 313 + 42 in the totals line
  assert.match(full.out, /1 features done/);

  const one = await runCli(root, "report", "--days", "1");
  assert.equal(one.code, 0);
  assert.match(one.out, new RegExp(`\\| ${dayKey(at(0)).slice(5)} \\| 42`)); // today only…
  assert.ok(!one.out.includes("313"), "…and the older day is outside a 1-day window");

  for (const bad of ["0", "abc"]) {
    const r = await runCli(root, "report", "--days", bad);
    assert.notEqual(r.code, 0, `--days ${bad} fails`);
    assert.match(r.out, /--days needs a positive integer/);
  }
});

test("renderSinceReportMarkdown pins the header, totals voice, role ranking, and zero window", () => {
  const zero = renderSinceReportMarkdown(zeroSinceReport({}));
  assert.match(zero, /^# tumwater usage report/);
  assert.match(zero, /window: last 1h \(since /);
  assert.match(zero, /\*\*Totals:\*\* 0 output tokens · 0 runs · 0 commits · \$0\.00/);
  assert.match(zero, /\*\*Runs by role:\*\* -/);
  assert.match(zero, /\*\*Tokens by role:\*\* -/);
  assert.match(zero, /\*\*Prompt tokens by role:\*\* -/, "a prompt-free window renders '-' like the output-token line above it");
  assert.match(zero, /\*\*Cost by role:\*\* -/);
  assert.ok(!zero.includes("rotated"));

  const data = renderSinceReportMarkdown(zeroSinceReport({
    sinceMs: 90 * 60_000,
    fromIso: new Date(ago(90 * 60_000)).toISOString(),
    totals: { tokensOut: 1500, runs: 5, commits: 1, costUsd: 0.75, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    // Equal totals rank by name asc; a zero-cost role is omitted from the cost line.
    runsByRole: { bugfix: 2, feature: 2, clean: 1 },
    costByRole: { feature: 0.75, bugfix: 0 },
    rejectionsByRole: { feature: 1, clean: 1 },
    postMergeRejectionsByRole: { feature: 1 },
    revisionsByRole: { feature: 1 },
    // clean carries the most tokens but $0 spend — it must appear on the tokens line (its
    // own ranked data) while the cost line omits it, proving the lines differ.
    tokensByRole: { clean: 12000, feature: 5000, bugfix: 800 },
  }));
  assert.match(data, /window: last 90m \(since /);
  assert.match(data, /\*\*Totals:\*\* 1500 output tokens · 5 runs · 1 commits · \$0\.75/);
  assert.match(data, /\*\*Runs by role:\*\* bugfix — 2 · feature — 2 · clean — 1/);
  assert.match(data, /\*\*Tokens by role:\*\* clean — 12\.0k · feature — 5000 · bugfix — 800/);
  assert.match(data, /\*\*Cost by role:\*\* feature — \$0\.75/);
  assert.match(data, /\*\*Rejections by role:\*\* clean — 1 · feature — 1/, "equal rejection counts rank by name asc");
  assert.match(data, /\*\*Post-merge rejections by role:\*\* feature — 1/, "the post-merge line ranks its afterMerge subset");
  assert.match(data, /\*\*Revisions by role:\*\* feature — 1/);
  assert.match(data, /backlog tallies \(features done \/ bugs fixed \/ plans added \/ bugs filed\) need the day report \(--days\)/);
});

test("promptTokensLine keeps cache-only cells and clamps a pre-edit reading to 100%", () => {
  // A role with a cache read but no pre-edit reading keeps today's cell.
  assert.equal(
    promptTokensLine([["feature", 5000]], [["feature", 2500]]),
    "**Prompt tokens by role:** feature — 5000 (50% cached)",
  );
  // A pre-edit reading above the prompt total prints 100%, never a share above 100%.
  assert.equal(
    promptTokensLine([["feature", 5000]], [], [["feature", 9000]]),
    "**Prompt tokens by role:** feature — 5000 (100% before first edit)",
  );
});

test("renderSinceReportMarkdown prints the Prompt tokens by role line with the cache-read share", () => {
  const since = renderSinceReportMarkdown(zeroSinceReport({
    sinceMs: 90 * 60_000,
    fromIso: new Date(ago(90 * 60_000)).toISOString(),
    promptTokensByRole: { feature: 12000, bugfix: 5000 },
    cacheReadTokensByRole: { feature: 9600 },
    preEditPromptTokensByRole: { feature: 3600 },
  }));
  const lines = since.split("\n");
  assert.match(since, /\*\*Prompt tokens by role:\*\* feature — 12\.0k \(80% cached · 30% before first edit\) · bugfix — 5000/);
  const tokensIdx = lines.findIndex((l) => l.startsWith("**Tokens by role:"));
  const promptIdx = lines.findIndex((l) => l.startsWith("**Prompt tokens by role:"));
  assert.equal(promptIdx, tokensIdx + 1, "the prompt line sits directly after the output-token line");
  assert.ok(!since.includes("bugfix — 5000 ("), "a role with no cache read carries no parenthetical");
});

test("renderSinceReportMarkdown shows the merge line under Totals only when merge ran", () => {
  const zero = renderSinceReportMarkdown(zeroSinceReport({}));
  assert.ok(!zero.includes("merge runs"), "zero merge runs omit the line entirely");

  const data = renderSinceReportMarkdown(zeroSinceReport({
    totals: { tokensOut: 1000, runs: 2, commits: 0, costUsd: 0.5, mergeRuns: 1, mergeTokens: 900, mergeCostUsd: 0.4 },
    runsByRole: { feature: 2 },
    costByRole: { feature: 0.1 },
    tokensByRole: { feature: 900 },
  }));
  assert.match(data, /of which merge runs: 1 runs · 900 tokens · \$0\.40 \(reviewer \+ conflict resolution\)/);
});

test("renderSinceReportMarkdown shows (N failed) on the merge line when a merge failed", () => {
  const data = renderSinceReportMarkdown(zeroSinceReport({
    totals: { tokensOut: 1000, runs: 2, commits: 0, costUsd: 0.5, mergeRuns: 2, mergeFailed: 1, mergeTokens: 1200, mergeCostUsd: 0.5 },
    runsByRole: { feature: 2 },
    costByRole: { feature: 0.1 },
    tokensByRole: { feature: 900 },
  }));
  assert.match(data, /of which merge runs: 2 runs \(1 failed\) · 1200 tokens · \$0\.50 \(reviewer \+ conflict resolution\)/);
});

test("renderSinceReportMarkdown prints Commits by role and Estimated by role matching the day render", () => {
  const data = renderSinceReportMarkdown(zeroSinceReport({
    totals: { tokensOut: 1500, runs: 5, commits: 4, costUsd: 0.75, notionalCostUsd: 0.9, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    runsByRole: { feature: 5 },
    costByRole: { feature: 0.75 },
    revisionsByRole: { feature: 3 },
    tokensByRole: { feature: 1500 },
    // The same ranking (count desc / spend desc, then name asc) and `usd` formatting the
    // day render applies to its Commits/Estimated by role lines — window and day speak one shape.
    commitsByRole: { feature: 3, clean: 1 },
    notionalByRole: { feature: 0.4, plan: 0.5 },
  }));
  assert.match(data, /\*\*Commits by role:\*\* feature — 3 · clean — 1/);
  assert.match(data, /\*\*Estimated by role:\*\* plan — \$0\.50 · feature — \$0\.40/);
});

test("renderSinceReportMarkdown prints Cost per commit and Estimated per commit matching the day render", () => {
  const data = renderSinceReportMarkdown(zeroSinceReport({
    totals: { tokensOut: 1500, runs: 5, commits: 5, costUsd: 1.8, notionalCostUsd: 0.9, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    runsByRole: { feature: 5 },
    // costByRole is keyed by role id, so feature-2 joins feature; commitsByRole already base-keyed.
    costByRole: { feature: 0.2, "feature-2": 0.1, clean: 0.9, plan: 0.9 },
    commitsByRole: { feature: 2, clean: 3 },
    notionalByRole: { feature: 0.4, plan: 0.5 },
  }));
  // The day render's exact wording and ranking: merged roles by cost per commit desc then name
  // asc, the spend-only `plan` idle last; the notional twin comes directly after Estimated by role.
  assert.match(data, /\*\*Cost per commit:\*\* clean — \$0\.30 \(3\) · feature — \$0\.15 \(2\) · plan — \$0\.90, no commits/);
  assert.match(data, /\*\*Estimated per commit:\*\* feature — \$0\.20 \(2\) · plan — \$0\.50, no commits/);
  // Order: Cost per commit precedes Estimated by role, and Estimated per commit follows it.
  assert.ok(data.indexOf("**Cost per commit:") < data.indexOf("**Estimated by role:"));
  assert.ok(data.indexOf("**Estimated by role:") < data.indexOf("**Estimated per commit:"));
});

test("renderSinceReportMarkdown renders an empty window's Commits by role and omits Estimated by role", () => {
  const zero = renderSinceReportMarkdown(zeroSinceReport({}));
  // The now-required commitsByRole renders "-" when empty; a window with no notional spend
  // carries no Estimated by role line at all — the same conditional omission the day render uses.
  assert.match(zero, /\*\*Commits by role:\*\* -/);
  assert.match(zero, /\*\*Cost per commit:\*\* -/);
  assert.ok(!zero.includes("**Estimated by role:"), "no notional spend omits the line entirely");
  assert.ok(!zero.includes("**Estimated per commit:"), "no notional spend omits Estimated per commit too");
});

test("renderSinceReportMarkdown prints Main red wall-clock for a positive window total and omits it at zero", () => {
  const shape = zeroSinceReport({});
  assert.ok(!renderSinceReportMarkdown({ ...shape, mainRedMs: 0 }).includes("**Main red:"), "zero omits the line");
  assert.match(renderSinceReportMarkdown({ ...shape, mainRedMs: 63 * 60_000 }), /^\*\*Main red:\*\* 63m$/m);
  // Main red by test rides the same window, team-only: a positive ranking prints, and an
  // all-zero map or a role-scoped window omits the line.
  assert.match(
    renderSinceReportMarkdown({ ...shape, mainRedByTest: { "test/a.test.ts": 2 } }),
    /^\*\*Main red by test:\*\* test\/a\.test\.ts — 2$/m,
  );
  assert.ok(
    !renderSinceReportMarkdown({ ...shape, mainRedByTest: { "test/a.test.ts": 0 } }).includes("**Main red by test:"),
    "an all-zero map omits the line",
  );
  assert.ok(
    !renderSinceReportMarkdown({ ...shape, role: "feature", mainRedByTest: { "test/a.test.ts": 2 } }).includes("**Main red by test:"),
    "role scope omits the line",
  );
  // Main red by merge rides the same window, team-only and zero-absent: a positive map
  // prints, an all-zero map and a role-scoped window omit the line.
  assert.match(
    renderSinceReportMarkdown({ ...shape, mainRedByCulprit: { "feature abc12345": 2 } }),
    /^\*\*Main red by merge:\*\* feature abc12345 — 2$/m,
  );
  assert.ok(
    !renderSinceReportMarkdown({ ...shape, mainRedByCulprit: { "feature abc12345": 0 } }).includes("**Main red by merge:"),
    "an all-zero map omits the line",
  );
  assert.ok(
    !renderSinceReportMarkdown({ ...shape, role: "feature", mainRedByCulprit: { "feature abc12345": 2 } }).includes("**Main red by merge:"),
    "role scope omits the line",
  );
});

test("tumwater report --since prints the window totals and validates its flags", async () => {
  const root = makeRepo();
  // The event log is append-only and chronological: seed oldest first, like every log the
  // harness itself writes (a reverse-ordered log is malformed input, not a coverage case).
  writeEvents(root, [
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 2, result: "no_change", tokens: 999 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 777, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const ok = await runCli(root, "report", "--since", "6h");
  assert.equal(ok.code, 0);
  assert.match(ok.out, /^# tumwater usage report/m);
  assert.match(ok.out, /window: last 6h \(since /);
  assert.match(ok.out, /777 output tokens/);
  assert.match(ok.out, /\*\*Runs by role:\*\* feature — 1/);
  assert.match(ok.out, /\*\*Cost per commit:\*\*/);
  assert.ok(!ok.out.includes("999"), "the 8h-old event is outside the 6h window");
  assert.match(ok.out, /backlog tallies \(features done \/ bugs fixed \/ plans added \/ bugs filed\) need the day report/);

  // --days is the one remaining rival shape; --failures --since dispatches the windowed
  // digest (covered in test/failure-render.test.ts), so it is no longer a failure.
  const rival = ["--days", "3"];
  const r = await runCli(root, "report", "--since", "6h", ...rival);
  assert.notEqual(r.code, 0, `--since with ${rival[0]} fails`);
  assert.match(r.out, new RegExp(`report --since cannot be combined with ${rival[0]}`), "the failure names the rival");
  assert.match(r.out, /--since/, "the failure names both flags");

  const over = await runCli(root, "report", "--since", "8d");
  assert.notEqual(over.code, 0);
  assert.match(over.out, /capped at 7d/);

  for (const bad of ["abc", ""]) {
    const r = await runCli(root, "report", "--since", bad);
    assert.notEqual(r.code, 0, `--since ${bad} fails`);
    assert.match(r.out, /report --since needs a duration like 45s, 90m, 1h30m, or 2d/);
  }
  const missing = await runCli(root, "report", "--since");
  assert.notEqual(missing.code, 0);
  assert.match(missing.out, /report --since needs a value/);

  const help = await runCli(root, "help", "report");
  assert.equal(help.code, 0);
  assert.match(help.out, /report --since <duration>/);
});

test("tumwater report --since prints Commits/Estimated by role and --json carries them", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "merged", commit: "abc1234" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(9 * 60_000), loop: "clean", type: "merged", commit: "def5678" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * 60_000), loop: "plan", type: "run_end", run: 1, result: "changed", tokens: 10, notionalCostUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Commits by role:\*\* clean — 1 · feature — 1/);
  assert.match(md.out, /\*\*Estimated by role:\*\* plan — \$0\.50/);

  const json = await runCli(root, "report", "--json", "--since", "6h");
  assert.equal(json.code, 0);
  const parsed = JSON.parse(json.out);
  assert.deepEqual(parsed.commitsByRole, { feature: 1, clean: 1 }, "the since JSON carries commitsByRole");
  assert.deepEqual(parsed.notionalByRole, { plan: 0.5 }, "the since JSON carries notionalByRole when nonzero");
  assert.ok(!("series" in parsed), "the since shape carries totals, not a day series");
});

test("report --since names each subscription backend on the notional line", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", notionalCostUsd: 3, agent: "claude", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(9 * 60_000), loop: "plan", type: "run_end", run: 2, result: "changed", notionalCostUsd: 2, agent: "codex", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /Claude subscription, API-equivalent: \$3\.00 estimated/);
  assert.match(md.out, /Codex subscription, API-equivalent: \$2\.00 estimated/);

  const json = await runCli(root, "report", "--json", "--since", "6h");
  assert.equal(json.code, 0);
  const parsed = JSON.parse(json.out);
  assert.deepEqual(parsed.totals.notionalByBackend, { claude: 3, codex: 2 }, "the since totals carry notionalByBackend");
});

test("renderReportMarkdown prints each role's cost per merged commit, folding instances and days", () => {
  const day = (date: string, costByRole: Record<string, number>, commitsByRole: Record<string, number>) => ({
    date, tokensOut: 0, runsByRole: {}, costByRole, commits: 0, commitsByRole, workCommits: 0, maintenanceCommits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0,
  });
  const render = (series: ReportData["series"]) =>
    renderReportMarkdown({
      days: series.length, from: "2026-09-10", to: "2026-09-11", series,
      totals: zeroReportTotals(),
      coversFullWindow: true,
    });
  const want = "**Cost per commit:** clean — $0.30 (3) · feature — $0.15 (2) · plan — $0.90, no commits";
  const one = render([day("2026-09-10", { feature: 0.2, "feature-2": 0.1, clean: 0.9, plan: 0.9 }, { feature: 2, clean: 3 })]);
  assert.ok(one.split("\n").includes(want), one);
  const two = render([
    day("2026-09-10", { feature: 0.2, clean: 0.4, plan: 0.5 }, { feature: 1, clean: 1 }),
    day("2026-09-11", { "feature-2": 0.1, clean: 0.5, plan: 0.4 }, { feature: 1, clean: 2 }),
  ]);
  assert.ok(two.split("\n").includes(want), two);
  const free = render([day("2026-09-10", {}, { docs: 4 })]);
  assert.ok(free.split("\n").includes("**Cost per commit:** -"), free);
});

test("renderReportMarkdown prints notional spend by role and per commit only when the window has any", () => {
  const day = (date: string, extra: object) => ({
    date, tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, commitsByRole: {}, workCommits: 0, maintenanceCommits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, ...extra,
  });
  const render = (series: ReportData["series"], notionalCostUsd?: number) =>
    renderReportMarkdown({
      days: series.length, from: "2026-09-10", to: "2026-09-11", series,
      totals: { tokensOut: 0, runs: 0, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0, ...(notionalCostUsd ? { notionalCostUsd } : {}) },
      coversFullWindow: true,
    });
  const out = render([
    day("2026-09-10", { notionalByRole: { feature: 0.4, plan: 0.5 }, commitsByRole: { feature: 2 } }),
    day("2026-09-11", { notionalByRole: { "feature-2": 0.2 }, commitsByRole: { feature: 1 } }),
  ], 1.1).split("\n");
  assert.ok(out.includes("**Estimated by role:** plan — $0.50 · feature — $0.40 · feature-2 — $0.20"), out.join("\n"));
  assert.ok(out.includes("**Estimated per commit:** feature — $0.20 (3) · plan — $0.50, no commits"), out.join("\n"));
  assert.ok(out.includes("**Cost per commit:** -"));
  const none = render([day("2026-09-10", {})]).split("\n");
  assert.ok(!none.some((l) => l.startsWith("**Estimated")));
});

test("renderReportMarkdown prints Merge check median for the days that carry one, team scope only", () => {
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, checkMedianMs: 95_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Merge check median:\*\* 09-10 95s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ checkMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Merge check median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Merge check median"));
});

test("renderReportMarkdown prints Red merge checks for the days that carry one, team scope only", () => {
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, checkFailures: 3 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Red merge checks:\*\* 09-10 ×3$/m);

  const none: ReportData = { ...base, series: base.series.map(({ checkFailures: _c, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Red merge checks"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Red merge checks"));
});

test("renderReportMarkdown prints Main red wall-clock for the days that carry one, team scope only", () => {
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, mainRedMs: 63 * 60_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Main red:\*\* 09-10 63m$/m);

  const none: ReportData = { ...base, series: base.series.map(({ mainRedMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("**Main red:"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("**Main red:"));
});

test("renderReportMarkdown ranks each series day's main-red tests", () => {
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0, mainRedByTest: { "test/a.test.ts": 2 } },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Main red by test:\*\* test\/a\.test\.ts — 2$/m);
  const bare: ReportData = { ...base, series: base.series.map(({ mainRedByTest: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(bare).includes("**Main red by test:"), "a bare series omits the line");
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("**Main red by test:"), "role scope omits the line");
  // The same day-twin rule for the merges the watch blamed: a positive map prints, and a
  // bare series or role scope omits the line. Only the second series day carries the map, so
  // the ranked total is 2, not twice it.
  const culprit: ReportData = {
    ...base,
    series: base.series.map((d) => (d.date === "2026-09-10" ? { ...d, mainRedByCulprit: { "feature abc12345": 2 } } : d)),
  };
  assert.match(renderReportMarkdown(culprit), /^\*\*Main red by merge:\*\* feature abc12345 — 2$/m);
  const bareCulprit: ReportData = { ...culprit, series: culprit.series.map(({ mainRedByCulprit: _c, ...d }) => d) };
  assert.ok(!renderReportMarkdown(bareCulprit).includes("**Main red by merge:"), "a bare series omits the line");
  assert.ok(!renderReportMarkdown({ ...culprit, role: "feature" }).includes("**Main red by merge:"), "role scope omits the line");
});

test("renderReportMarkdown prints Merge wait median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, mergeWaitMedianMs: 95_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Merge wait median:\*\* 09-10 95s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ mergeWaitMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Merge wait median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Merge wait median"));
});

test("renderReportMarkdown prints Merge slot median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const slot = { mergeSlotMedianMs: 110_000 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, ...slot },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Merge slot median:\*\* 09-10 110s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ mergeSlotMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Merge slot median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Merge slot median"));
});

test("renderReportMarkdown prints Run duration median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, runMedianMs: 95_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Run duration median:\*\* 09-10 95s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ runMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Run duration median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Run duration median"));
});

test("renderReportMarkdown prints Review duration median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, reviewMedianMs: 95_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Review duration median:\*\* 09-10 95s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ reviewMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Review duration median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Review duration median"));
});

test("renderReportMarkdown prints Provider wait median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, providerWaitMedianMs: 40_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Provider wait median:\*\* 09-10 40s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ providerWaitMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Provider wait median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Provider wait median"));
});

test("renderReportMarkdown prints Workspace wait median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, slotWaitMedianMs: 40_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Workspace wait median:\*\* 09-10 40s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ slotWaitMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Workspace wait median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Workspace wait median"));
});

test("renderReportMarkdown prints Check wait median for the days that carry one, team scope only", () => {
  const day = { tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 };
  const base: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      { date: "2026-09-09", ...day },
      { date: "2026-09-10", ...day, checkWaitMedianMs: 40_000 },
    ],
    totals: zeroReportTotals(),
    coversFullWindow: true,
  };
  assert.match(renderReportMarkdown(base), /^\*\*Check wait median:\*\* 09-10 40s$/m);

  const none: ReportData = { ...base, series: base.series.map(({ checkWaitMedianMs: _m, ...d }) => d) };
  assert.ok(!renderReportMarkdown(none).includes("Check wait median"));
  assert.ok(!renderReportMarkdown({ ...base, role: "feature" }).includes("Check wait median"));
});

test("report tallies review_dropped events per role in day and --since reports", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "review_dropped", commit: "a".repeat(40), summary: "x" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "review_dropped", commit: "b".repeat(40), summary: "y" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "bugfix", type: "review_dropped", commit: "c".repeat(40), summary: "z" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Dropped post-merge reviews by role:\*\* feature — 2 · bugfix — 1/, "the day report ranks drops by count desc then name asc");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].droppedReviewsByRole, { feature: 2, bugfix: 1 });

  const since = await runCli(root, "report", "--since", "1d");
  assert.match(since.out, /\*\*Dropped post-merge reviews by role:\*\* feature — 2 · bugfix — 1/, "the window sums and ranks the same way the day render does");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "1d")).out);
  assert.deepEqual(sinceJson.droppedReviewsByRole, { feature: 2, bugfix: 1 });

  const scoped = await runCli(root, "report", "--role", "feature", "--since", "1d");
  assert.match(scoped.out, /\*\*Dropped post-merge reviews by role:\*\* feature — 2/);
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "1d")).out);
  assert.deepEqual(scopedJson.droppedReviewsByRole, { feature: 2 });

  const dayScoped = await runCli(root, "report", "--role", "feature", "--days", "1");
  assert.match(dayScoped.out, /\*\*Dropped post-merge reviews by role:\*\* feature — 2\n/);
  assert.doesNotMatch(dayScoped.out, /bugfix/, "a role-scoped day report drops the other roles' entries");
  const dayScopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--days", "1")).out);
  assert.deepEqual(dayScopedJson.series[0].droppedReviewsByRole, { feature: 2 });
});

test("report prints no Dropped post-merge reviews line on a drop-free report", async () => {
  const root = makeRepo();
  // todayTs() keeps the run_end inside both windows at any hour — at(0) is today at 12:00
  // local, which is in the future before noon and can leave --since 1d empty, passing every
  // absence pin below vacuously — so each pin is about the missing drop, not an empty window.
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.doesNotMatch(md.out, /Dropped post-merge reviews/);
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.ok(!("droppedReviewsByRole" in json.series[0]), "a drop-free day omits the key");
  // The --since markdown carries the same zero-means-absent gate as the day and JSON surfaces:
  // a drop-free window prints no line at all, never an empty "-" tally.
  const sinceMd = await runCli(root, "report", "--since", "1d");
  assert.match(sinceMd.out, /\*\*Runs by role:\*\* feature — 1/, "the window is non-empty, so the absence below is about the drop");
  assert.doesNotMatch(sinceMd.out, /Dropped post-merge reviews/, "a drop-free --since window prints no line");
  const since = await runCli(root, "report", "--json", "--since", "1d");
  assert.ok(!("droppedReviewsByRole" in JSON.parse(since.out)), "a drop-free --since JSON omits the key");
});

test("report folds cut-off runs per model, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", cutOff: true }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "clean", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "clean", type: "run_end", run: 2, result: "no_change", cutOff: true }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(240_000), loop: "bugfix", type: "run_end", run: 3, result: "no_change", cutOff: true }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Cut-off runs by model:\*\* acme\/m1 — 1 · acme\/m2 — 1/, "each cut-off run attributes to its start's model");
  assert.ok(md.out.indexOf("**Estimated by model:**") < md.out.indexOf("**Cut-off runs by model:**") || !md.out.includes("**Estimated by model:**"), "the model cut-off line follows the spend lines");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].cutOffRunsByModel, { "acme/m1": 1, "acme/m2": 1 });
  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Cut-off runs by model:\*\* acme\/m1 — 1 · acme\/m2 — 1/, "the window prints the same line");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.cutOffRunsByModel, { "acme/m1": 1, "acme/m2": 1 });
  // Role scope: no model line, empty scoped --since map.
  const scoped = await runCli(root, "report", "--role", "feature", "--days", "1");
  assert.doesNotMatch(scoped.out, /Cut-off runs by model/);
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.cutOffRunsByModel, {});
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Cut-off runs by model/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("cutOffRunsByModel" in quietJson.series[0]), "a cut-off-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.deepEqual(quietSince.cutOffRunsByModel, {}, "a cut-off-free --since JSON carries an empty map");
  // The --since markdown twin of the day gate: a cut-off-free window prints no line at all,
  // never an always-printed "-" — zero-means-absent holds on the since render too, which the
  // empty JSON map above cannot see.
  const quietSinceMd = await runCli(quiet, "report", "--since", "1d");
  assert.match(quietSinceMd.out, /\*\*Runs by role:\*\* feature — 1/, "the window is non-empty, so the absence is about the cut-off");
  assert.doesNotMatch(quietSinceMd.out, /Cut-off runs by model/, "a cut-off-free --since window prints no line");
});

test("report folds self-check-reverted runs per model, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", selfCheckReverted: true }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "clean", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "clean", type: "run_end", run: 2, result: "no_change", selfCheckReverted: true }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(240_000), loop: "bugfix", type: "run_end", run: 3, result: "no_change", selfCheckReverted: true }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Self-check reverted runs by model:\*\* acme\/m1 — 1 · acme\/m2 — 1/, "each reverted run attributes to its start's model");
  assert.ok(md.out.indexOf("**Cut-off runs by model:**") < md.out.indexOf("**Self-check reverted runs by model:**") || !md.out.includes("**Cut-off runs by model:**"), "the self-check line follows the cut-off line");
  assert.match(md.out, /\*\*Self-check reverted runs by role:\*\* (feature|clean|bugfix)/, "the unpaired bugfix run still counts by role");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].selfCheckRevertedRunsByModel, { "acme/m1": 1, "acme/m2": 1 });
  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Self-check reverted runs by model:\*\* acme\/m1 — 1 · acme\/m2 — 1/, "the window prints the same line");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.selfCheckRevertedRunsByModel, { "acme/m1": 1, "acme/m2": 1 });
  // Role scope: no model line, empty scoped --since map.
  const scoped = await runCli(root, "report", "--role", "feature", "--days", "1");
  assert.doesNotMatch(scoped.out, /Self-check reverted runs by model/);
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.selfCheckRevertedRunsByModel, {});
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Self-check reverted runs by model/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("selfCheckRevertedRunsByModel" in quietJson.series[0]), "a revert-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.deepEqual(quietSince.selfCheckRevertedRunsByModel, {}, "a revert-free --since JSON carries an empty map");
  // The --since markdown twin of the day gate: a revert-free window prints no line at all,
  // never an always-printed "-" — zero-means-absent holds on the since render too, which the
  // empty JSON map above cannot see.
  const quietSinceMd = await runCli(quiet, "report", "--since", "1d");
  assert.match(quietSinceMd.out, /\*\*Runs by role:\*\* feature — 1/, "the window is non-empty, so the absence is about the revert");
  assert.doesNotMatch(quietSinceMd.out, /Self-check reverted runs by model/, "a revert-free --since window prints no line");
});

test("report folds compactions per model, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", compactions: 2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "clean", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "clean", type: "run_end", run: 2, result: "no_change", compactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(240_000), loop: "bugfix", type: "run_end", run: 3, result: "no_change", compactions: 9 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Compactions by model:\*\* acme\/m1 — 2 · acme\/m2 — 1/, "each run's compactions attribute to its start's model");
  assert.ok(md.out.indexOf("**Self-check reverted runs by model:**") < md.out.indexOf("**Compactions by model:**") || !md.out.includes("**Self-check reverted runs by model:**"), "the compaction line follows the self-check line");
  assert.match(md.out, /\*\*Compactions by role:\*\* (feature|clean|bugfix)/, "the unpaired bugfix run still counts by role");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].compactionsByModel, { "acme/m1": 2, "acme/m2": 1 });
  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Compactions by model:\*\* acme\/m1 — 2 · acme\/m2 — 1/, "the window prints the same line");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.compactionsByModel, { "acme/m1": 2, "acme/m2": 1 });
  const scoped = await runCli(root, "report", "--role", "feature", "--days", "1");
  assert.doesNotMatch(scoped.out, /Compactions by model/);
  const scopedJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.deepEqual(scopedJson.compactionsByModel, {});
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Compactions by model/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("compactionsByModel" in quietJson.series[0]), "a compaction-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.deepEqual(quietSince.compactionsByModel, {}, "a compaction-free --since JSON carries an empty map");
});

test("report folds checkpointCompactions per model, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", compactions: 2, checkpointCompactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "clean", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "clean", type: "run_end", run: 2, result: "no_change", compactions: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Compactions by model:\*\* acme\/m1 — 2 · acme\/m2 — 1/);
  assert.match(md.out, /\*\*Checkpoint compactions by model:\*\* acme\/m1 — 1/, "the checkpoint line prints directly after the compactions line");
  assert.ok(md.out.indexOf("**Compactions by model:**") < md.out.indexOf("**Checkpoint compactions by model:**"), "checkpoint line follows compactions line");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].checkpointCompactionsByModel, { "acme/m1": 1 });
  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Checkpoint compactions by model:\*\* acme\/m1 — 1/, "the window prints the same line");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.checkpointCompactionsByModel, { "acme/m1": 1 });
  const scoped = await runCli(root, "report", "--role", "feature", "--json", "--since", "6h");
  assert.deepEqual(JSON.parse(scoped.out).checkpointCompactionsByModel, {}, "a scoped window carries an empty map");
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Checkpoint compactions by model/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("checkpointCompactionsByModel" in quietJson.series[0]), "a checkpoint-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.deepEqual(quietSince.checkpointCompactionsByModel, {}, "a checkpoint-free --since JSON carries an empty map");
});

test("report folds cut-off runs per role, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "no_change", cutOff: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(30 * 60_000), loop: "feature", type: "run_end", run: 2, result: "no_change", cutOff: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(90 * 60_000), loop: "clean", type: "run_end", run: 3, result: "no_change", cutOff: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(2 * 60_000), loop: "bugfix", type: "run_end", run: 4, result: "no_change", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(3 * 60_000), loop: "clean", type: "run_end", run: 5, result: "no_change", cutOff: false, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Cut-off runs by role:\*\* feature — 2 · clean — 1/, "a day sums every cut-off run in it");
  assert.ok(md.out.indexOf("**Failed runs by role:**") < md.out.indexOf("**Cut-off runs by role:**"), "the cut-off line follows the failed-runs line");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].cutOffRunsByRole, { feature: 2, clean: 1 });

  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Cut-off runs by role:\*\* feature — 2 · clean — 1/, "the window sums across days, count desc then name asc");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.cutOffRunsByRole, { feature: 2, clean: 1 });

  const scoped = await runCli(root, "report", "--role", "feature", "--json", "--since", "6h");
  assert.deepEqual(JSON.parse(scoped.out).cutOffRunsByRole, { feature: 2 }, "role scope narrows cutOffRunsByRole");

  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Cut-off runs/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("cutOffRunsByRole" in quietJson.series[0]), "a cut-off-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.ok(!("cutOffRunsByRole" in quietSince), "a cut-off-free --since JSON omits the key");
  // The --since markdown twin of the day gate: a cut-off-free window prints no line at all,
  // never an always-printed "-" — zero-means-absent holds on the since render too, which the
  // omitted JSON key above cannot see.
  const quietSinceMd = await runCli(quiet, "report", "--since", "1d");
  assert.match(quietSinceMd.out, /\*\*Runs by role:\*\* feature — 1/, "the window is non-empty, so the absence is about the cut-off");
  assert.doesNotMatch(quietSinceMd.out, /Cut-off runs by role/, "a cut-off-free --since window prints no line");
});

test("report folds self-check-reverted runs per role, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "no_change", selfCheckReverted: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(30 * 60_000), loop: "feature", type: "run_end", run: 2, result: "no_change", selfCheckReverted: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(90 * 60_000), loop: "clean", type: "run_end", run: 3, result: "no_change", selfCheckReverted: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(2 * 60_000), loop: "bugfix", type: "run_end", run: 4, result: "no_change", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(3 * 60_000), loop: "clean", type: "run_end", run: 5, result: "no_change", selfCheckReverted: false, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Self-check reverted runs by role:\*\* feature — 2 · clean — 1/, "a day sums every reverted run in it");
  assert.ok(md.out.indexOf("**Failed runs by role:**") < md.out.indexOf("**Self-check reverted runs by role:**"), "the line follows the failed-runs line");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].selfCheckRevertedRunsByRole, { feature: 2, clean: 1 });
  assert.deepEqual(json.series[0].runsByRole, { feature: 2, clean: 2, bugfix: 1 }, "reverted runs still count in Runs by role");

  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Self-check reverted runs by role:\*\* feature — 2 · clean — 1/, "the window sums across days, count desc then name asc");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.selfCheckRevertedRunsByRole, { feature: 2, clean: 1 });

  const scoped = await runCli(root, "report", "--role", "feature", "--json", "--since", "6h");
  assert.deepEqual(JSON.parse(scoped.out).selfCheckRevertedRunsByRole, { feature: 2 }, "role scope narrows selfCheckRevertedRunsByRole");

  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Self-check reverted runs/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("selfCheckRevertedRunsByRole" in quietJson.series[0]), "a reverted-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.ok(!("selfCheckRevertedRunsByRole" in quietSince), "a reverted-free --since JSON omits the key");
  // The --since markdown twin of the day gate: a revert-free window prints no line at all,
  // never an always-printed "-" — zero-means-absent holds on the since render too, which the
  // omitted JSON key above cannot see.
  const quietSinceMd = await runCli(quiet, "report", "--since", "1d");
  assert.match(quietSinceMd.out, /\*\*Runs by role:\*\* feature — 1/, "the window is non-empty, so the absence is about the revert");
  assert.doesNotMatch(quietSinceMd.out, /Self-check reverted runs by role/, "a revert-free --since window prints no line");
});

test("report folds high-friction runs per role, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", highFriction: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(30 * 60_000), loop: "feature", type: "run_end", run: 2, result: "changed", highFriction: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(90 * 60_000), loop: "clean", type: "run_end", run: 3, result: "changed", highFriction: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(2 * 60_000), loop: "bugfix", type: "run_end", run: 4, result: "changed", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(3 * 60_000), loop: "clean", type: "run_end", run: 5, result: "changed", highFriction: false, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*High-friction runs by role:\*\* feature — 2 · clean — 1/, "a day sums every high-friction run in it");
  assert.ok(md.out.indexOf("**Self-check reverted runs by role:**") < md.out.indexOf("**High-friction runs by role:**"), "the line follows the self-check-reverted line");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].highFrictionRunsByRole, { feature: 2, clean: 1 });

  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*High-friction runs by role:\*\* feature — 2 · clean — 1/, "the window sums across days, count desc then name asc");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.highFrictionRunsByRole, { feature: 2, clean: 1 });

  const scoped = await runCli(root, "report", "--role", "feature", "--json", "--since", "6h");
  assert.deepEqual(JSON.parse(scoped.out).highFrictionRunsByRole, { feature: 2 }, "role scope narrows highFrictionRunsByRole");

  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /High-friction runs/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("highFrictionRunsByRole" in quietJson.series[0]), "a friction-free day omits the key");
  const quietSince = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.ok(!("highFrictionRunsByRole" in quietSince), "a friction-free --since JSON omits the key");
  // The --since markdown twin of the day gate: a friction-free window prints no line at all,
  // never an always-printed "-" — zero-means-absent holds on the since render too.
  const quietSinceMd = await runCli(quiet, "report", "--since", "1d");
  assert.match(quietSinceMd.out, /\*\*Runs by role:\*\* feature — 1/, "the window is non-empty, so the absence is about the friction");
  assert.doesNotMatch(quietSinceMd.out, /High-friction runs by role/, "a friction-free --since window prints no line");
});

test("report folds prompt tokens per model, day and --since, zero-means-absent", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "clean", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "clean", type: "run_end", run: 2, result: "no_change", promptTokens: 5000, preEditPromptTokens: 5000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--days", "1");
  assert.match(md.out, /\*\*Prompt tokens by model:\*\* acme\/m1 — 12\.0k \(75% cached · 25% before first edit\) · acme\/m2 — 5000 \(100% before first edit\)/);
  assert.ok(md.out.indexOf("**Tokens by model:**") < md.out.indexOf("**Prompt tokens by model:**"), "the prompt-by-model line follows Tokens by model");
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.deepEqual(json.series[0].promptTokensByModel, { "acme/m1": 12000, "acme/m2": 5000 });
  assert.deepEqual(json.series[0].cacheReadTokensByModel, { "acme/m1": 9000 });
  assert.deepEqual(json.series[0].preEditPromptTokensByModel, { "acme/m1": 3000, "acme/m2": 5000 });
  const since = await runCli(root, "report", "--since", "6h");
  assert.match(since.out, /\*\*Prompt tokens by model:\*\* acme\/m1 — 12\.0k \(75% cached · 25% before first edit\) · acme\/m2 — 5000 \(100% before first edit\)/, "the window prints the same line");
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.deepEqual(sinceJson.promptTokensByModel, { "acme/m1": 12000, "acme/m2": 5000 });
  assert.deepEqual(sinceJson.cacheReadTokensByModel, { "acme/m1": 9000 });
  assert.deepEqual(sinceJson.preEditPromptTokensByModel, { "acme/m1": 3000, "acme/m2": 5000 });
  const scoped = await runCli(root, "report", "--role", "feature", "--days", "1");
  assert.doesNotMatch(scoped.out, /Prompt tokens by model/);
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietMd = await runCli(quiet, "report", "--days", "1");
  assert.doesNotMatch(quietMd.out, /Prompt tokens by model/);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("promptTokensByModel" in quietJson.series[0]), "a prompt-free day omits the key");
  // The --since twin of the same gate: the window's prompt maps are omitted (nonemptyObj),
  // so the renderer reads the missing key — it must still print no line, and the JSON must
  // keep the exact pre-feature shape (report-types.ts: "zero means absent, so a prompt-free
  // window keeps the exact pre-feature shape").
  const quietSinceMd = await runCli(quiet, "report", "--since", "1d");
  assert.equal(quietSinceMd.code, 0, "a prompt-free --since window renders cleanly");
  assert.doesNotMatch(quietSinceMd.out, /Prompt tokens by model/);
  const quietSinceJson = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.ok(!("promptTokensByModel" in quietSinceJson), "a prompt-free --since window omits the key");
  assert.ok(!("cacheReadTokensByModel" in quietSinceJson), "its cache-read twin is omitted too");
  assert.ok(!("preEditPromptTokensByModel" in quietSinceJson), "its pre-edit twin is omitted too");
});

test("report --since prints no model or provider lines for a model-less window, zero-means-absent", async () => {
  // A window whose only run never started on a model: the run_end folds into the role and
  // total lines, but every model attribution (runsByModel, tokensByModel, their spend and
  // compaction twins) and the provider maps stay empty. The zero-means-absent gate
  // (pushPresentRankedLine / pushCostAndNotionalLines) must print no line for any of them —
  // an always-printed "-" would claim a figure-free window as a zero — and the always-present
  // maps must stay empty in the --since JSON rather than vanish (the prompt maps, omitted by
  // nonemptyObj, are pinned in the test above).
  // The stamp is todayTs(), not atLocalTs(0): a noon stamp is future-dated before local noon,
  // and the --since fold drops future events (foldSinceWindow's ts filter), which would leave
  // the window empty and make every absence assertion below vacuous.
  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(quiet, "report", "--since", "1d");
  assert.equal(md.code, 0, "a model-less --since window renders cleanly");
  // Non-vacuity: the window folded the run, so the role line carries it — the absences below
  // are the gate at work, not an empty window.
  assert.match(md.out, /\*\*Runs by role:\*\* feature — 1/, "the window is not empty: the role line carries the model-less run");
  assert.doesNotMatch(md.out, /Runs by model/, "a window with no modelled start prints no Runs by model line");
  assert.doesNotMatch(md.out, /Failed runs by model/, "no failed runs by model line");
  assert.doesNotMatch(md.out, /Tokens by model/, "the run's tokens attribute to no model, so no Tokens by model line");
  assert.doesNotMatch(md.out, /Prompt tokens by model/, "no prompt-by-model line for a model-less window");
  assert.doesNotMatch(md.out, /Cost by model/, "no model spend line");
  assert.doesNotMatch(md.out, /Estimated by model/, "no model notional line");
  assert.doesNotMatch(md.out, /Compactions by model/, "no model compaction line");
  assert.doesNotMatch(md.out, /Checkpoint compactions by model/, "no model checkpoint line");
  assert.doesNotMatch(md.out, /Cost by provider/, "no provider spend line");
  assert.doesNotMatch(md.out, /Estimated by provider/, "no provider notional line");
  // The JSON twin: the always-present maps stay empty — the collector's "always present, empty
  // when none" contract — so a consumer reading the window sees the shape, not a missing key.
  const json = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  for (const key of [
    "runsByModel",
    "tokensByModel",
    "failedRunsByModel",
    "costByModel",
    "notionalByModel",
    "compactionsByModel",
    "checkpointCompactionsByModel",
    "costByProvider",
    "notionalByProvider",
  ]) {
    assert.deepEqual(json[key], {}, `a model-less --since window carries an empty ${key} map`);
  }
});

test("renderReportMarkdown names prompt tokens and the cache-read share on the Totals line", () => {
  const data: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    series: [
      mkReportDay("2026-09-09", { promptTokensByRole: { feature: 9000 }, cacheReadTokensByRole: { feature: 6750 } }),
      mkReportDay("2026-09-10", { promptTokensByRole: { feature: 3000 }, cacheReadTokensByRole: { feature: 2250 } }),
    ],
    totals: { tokensOut: 1500, runs: 5, commits: 1, costUsd: 0.75, featuresDone: 0, bugsFixed: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0, promptTokens: 12000, cacheReadTokens: 9000 },
    coversFullWindow: true,
  };
  const out = renderReportMarkdown(data);
  assert.match(out, /\*\*Totals:\*\* 1500 output tokens · 12\.0k prompt tokens \(75% cached\) · 5 runs · 1 commits · \$0\.75/);

  // Prompt-only (no cache reading): bare cell.
  const promptOnly = renderReportMarkdown({
    ...data,
    totals: { ...data.totals, cacheReadTokens: undefined },
  });
  assert.match(promptOnly, /\*\*Totals:\*\* 1500 output tokens · 12\.0k prompt tokens · 5 runs · 1 commits · \$0\.75/);

  // Cache + pre-edit together.
  const both = renderReportMarkdown({
    ...data,
    totals: { ...data.totals, preEditPromptTokens: 3000 },
  });
  assert.match(both, /\*\*Totals:\*\* 1500 output tokens · 12\.0k prompt tokens \(75% cached · 25% before first edit\) · 5 runs · 1 commits · \$0\.75/);

  // Pre-edit only.
  const preOnly = renderReportMarkdown({
    ...data,
    totals: { ...data.totals, cacheReadTokens: undefined, preEditPromptTokens: 3000 },
  });
  assert.match(preOnly, /12\.0k prompt tokens \(25% before first edit\)/);

  // Pre-edit clamped to prompt total.
  const clamped = renderReportMarkdown({
    ...data,
    totals: { ...data.totals, cacheReadTokens: undefined, preEditPromptTokens: 50000 },
  });
  assert.match(clamped, /12\.0k prompt tokens \(100% before first edit\)/);

  // No prompt pair: byte-identical to today's line.
  const noPrompt = renderReportMarkdown({
    ...data,
    totals: { tokensOut: 1500, runs: 5, commits: 1, costUsd: 0.75, featuresDone: 0, bugsFixed: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
  });
  assert.match(noPrompt, /\*\*Totals:\*\* 1500 output tokens · 5 runs · 1 commits · \$0\.75/);
  assert.ok(!noPrompt.includes("prompt tokens"), "no prompt cell without a positive prompt total");
});

test("renderSinceReportMarkdown names the prompt cell on its Totals line", () => {
  const since = renderSinceReportMarkdown(zeroSinceReport({
    sinceMs: 90 * 60_000,
    fromIso: new Date(ago(90 * 60_000)).toISOString(),
    totals: { tokensOut: 1500, runs: 5, commits: 1, costUsd: 0.75, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0, promptTokens: 12000, cacheReadTokens: 9000 },
    runsByRole: { feature: 5 },
    costByRole: { feature: 0.75 },
    tokensByRole: { feature: 1500 },
    promptTokensByRole: { feature: 12000 },
    cacheReadTokensByRole: { feature: 9000 },
    commitsByRole: { feature: 1 },
  }));
  assert.match(since, /\*\*Totals:\*\* 1500 output tokens · 12\.0k prompt tokens \(75% cached\) · 5 runs · 1 commits · \$0\.75/);
});

test("report --json carries totals.promptTokens/cacheReadTokens only when positive", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 313, costUsd: 0.31, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 42, promptTokens: 100, preEditPromptTokens: 250 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const json = JSON.parse((await runCli(root, "report", "--json", "--days", "1")).out);
  assert.equal(json.totals.promptTokens, 12100);
  assert.equal(json.totals.cacheReadTokens, 9000);
  assert.equal(json.totals.preEditPromptTokens, 3100);
  const sinceJson = JSON.parse((await runCli(root, "report", "--json", "--since", "6h")).out);
  assert.equal(sinceJson.totals.promptTokens, 12100);
  assert.equal(sinceJson.totals.cacheReadTokens, 9000);
  assert.equal(sinceJson.totals.preEditPromptTokens, 3100);

  const quiet = makeRepo();
  writeEvents(quiet, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const quietJson = JSON.parse((await runCli(quiet, "report", "--json", "--days", "1")).out);
  assert.ok(!("promptTokens" in quietJson.totals) && !("cacheReadTokens" in quietJson.totals), "a prompt-free window carries no prompt keys");
  const quietSinceJson = JSON.parse((await runCli(quiet, "report", "--json", "--since", "1d")).out);
  assert.ok(!("promptTokens" in quietSinceJson.totals) && !("cacheReadTokens" in quietSinceJson.totals));
});

test("report --since carries the prompt cells the reported window gained into priorTotals", async () => {
  const root = makeRepo();
  writeEvents(root, [
    // Older than the prior span, so the prior read is provably complete; not folded into it.
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, promptTokens: 800, cacheReadTokens: 400 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 20, promptTokens: 1200, cacheReadTokens: 900 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.totals.promptTokens, 1200);
  assert.equal(json.totals.cacheReadTokens, 900);
  assert.equal(json.priorTotals.tokensOut, 10);
  assert.equal(json.priorTotals.promptTokens, 800);
  assert.equal(json.priorTotals.cacheReadTokens, 400);
});
