import test from "node:test";
import assert from "node:assert/strict";
import { collectReportSince } from "../src/report/report-since-data.js";
import type { ReportData } from "../src/report/report-types.js";
import { collectFailureReportSince } from "../src/failure/failure-data.js";
import { renderReportMarkdown } from "../src/report/report-render.js";
import { HOUR, ago, atLocalTs, todayTs } from "./helpers/oracles.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { runCli } from "./helpers/cli-harness.js";

// The narrowed reports (see report.test.ts for the split): --role scoping, one role or a
// comma list, and the --since --until window, for the Markdown report, its --json payload and
// the --failures digest.

test("renderReportMarkdown scopes a role report: role line, no backlog tail, scope note", () => {
  const data: ReportData = {
    days: 2,
    from: "2026-09-09",
    to: "2026-09-10",
    role: "feature",
    series: [
      { date: "2026-09-09", tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 },
      { date: "2026-09-10", tokensOut: 500, runsByRole: { feature: 1 }, costByRole: { feature: 0.5 }, commits: 1, commitsByRole: { feature: 1 }, workCommits: 1, maintenanceCommits: 0, costUsd: 0.5, featuresDone: 0, bugsFixed: 0 },
    ],
    totals: { tokensOut: 500, runs: 1, commits: 1, costUsd: 0.5, featuresDone: 0, bugsFixed: 0, commitsByRole: { feature: 1 }, workCommits: 1, maintenanceCommits: 0, mergeRuns: 0, mergeTokens: 0, mergeCostUsd: 0 },
    coversFullWindow: true,
  };
  const out = renderReportMarkdown(data);
  assert.match(out, /^role: feature$/m);
  assert.match(out, /^\*\*Totals:\*\* 500 output tokens · 1 runs · 1 commits · \$0\.50$/m);
  assert.ok(!out.includes('features done · 0 bugs fixed'), "the team backlog cells are dropped from the totals line");
  assert.ok(!out.includes("of which merge runs"), "no merge-share line prints");
  assert.match(out, /role scope: merge runs and backlog tallies \(features done \/ bugs fixed \/ plans added \/ bugs filed\) are team-wide and omitted/);
});

test("tumwater report --role scopes the report, scopes --since/--json, and validates the flag", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 313, costUsd: 0.31 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(9 * 60_000), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 42, costUsd: 0.04 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const scoped = await runCli(root, "report", "--role", "feature");
  assert.equal(scoped.code, 0);
  assert.match(scoped.out, /^role: feature$/m);
  assert.match(scoped.out, /313 output tokens/);
  assert.ok(!scoped.out.includes("42 output tokens"), "the other role's tokens are excluded");
  assert.match(scoped.out, /role scope: merge runs and backlog tallies/);

  const team = await runCli(root, "report");
  assert.ok(!/^role:/m.test(team.out), "the team report carries no role line");

  const json = JSON.parse((await runCli(root, "report", "--role", "feature", "--json")).out) as {
    role?: string;
    totals: { tokensOut: number };
  };
  assert.equal(json.role, "feature");
  assert.equal(json.totals.tokensOut, 313);

  const since = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.equal(since.code, 0);
  assert.match(since.out, /^role: feature$/m);
  assert.match(since.out, /role scope: merge runs and backlog tallies/);
  // The scope note already states the backlog-tally omission, so the --days pointer (which
  // would imply a scoped day report shows tallies it too omits) must not also print.
  assert.ok(!since.out.includes("need the day report"), "scoped --since does not repeat the --days tally pointer");

  const bogus = await runCli(root, "report", "--role", "bogus");
  assert.notEqual(bogus.code, 0);
  assert.match(bogus.out, /unknown role: bogus/);

  // --role now scopes the failure digest too: the old rival-shape rejection is retired.
  const scopedFailures = await runCli(root, "report", "--role", "feature", "--failures");
  assert.equal(scopedFailures.code, 0);
  assert.match(scopedFailures.out, /^role: feature$/m);
  const failuresJson = JSON.parse(
    (await runCli(root, "report", "--failures", "--role", "feature", "--json")).out,
  ) as { role?: string };
  assert.equal(failuresJson.role, "feature");

  const scopedSince = await runCli(root, "report", "--failures", "--role", "feature", "--since", "6h");
  assert.equal(scopedSince.code, 0);
  assert.match(scopedSince.out, /^role: feature$/m);

  const bogusFailures = await runCli(root, "report", "--failures", "--role", "bogus");
  assert.notEqual(bogusFailures.code, 0);
  assert.match(bogusFailures.out, /unknown role: bogus/);

  const trailing = await runCli(root, "report", "--role");
  assert.notEqual(trailing.code, 0);
  assert.match(trailing.out, /--role needs a role id/);
});

test("report --role takes a comma list and sums the listed roles", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(30 * 60_000), loop: "clean", type: "run_end", run: 1, result: "changed", tokens: 10, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(20 * 60_000), loop: "dedupe", type: "run_end", run: 1, result: "changed", tokens: 20, costUsd: 0.25 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 40, costUsd: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const day = JSON.parse((await runCli(root, "report", "--role", "clean,dedupe", "--json", "--days", "1")).out);
  assert.equal(day.role, "clean,dedupe");
  const today = day.series[day.series.length - 1];
  assert.deepEqual(Object.keys(today.runsByRole).sort(), ["clean", "dedupe"]);
  assert.deepEqual(Object.keys(today.costByRole).sort(), ["clean", "dedupe"]);
  assert.equal(today.tokensOut, 30);
  assert.equal(today.costUsd, 0.75);

  const since = JSON.parse((await runCli(root, "report", "--role", "clean,dedupe", "--json", "--since", "6h")).out);
  assert.equal(since.totals.runs, 2);
  const md = await runCli(root, "report", "--role", "clean,dedupe", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /role: clean,dedupe/);

  const dup = JSON.parse((await runCli(root, "report", "--role", "dedupe,clean,dedupe", "--json", "--days", "1")).out);
  assert.equal(dup.role, "dedupe,clean");
});

test("report --failures --role takes a comma list and scopes the digest to those roles", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "clean", type: "run_end", run: 1, result: "error", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(20 * 60_000), loop: "dedupe", type: "run_end", run: 1, result: "error", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "error", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const out = await runCli(root, "report", "--failures", "--role", "clean,dedupe", "--json");
  assert.equal(out.code, 0);
  const digest = JSON.parse(out.out);
  assert.equal(digest.role, "clean,dedupe");
  assert.ok(digest.outcomes.length > 0);
  assert.ok(!JSON.stringify(digest.outcomes).includes("feature"));
});

test("report --role rejects an unknown id and an empty list in a comma list", async () => {
  const root = makeRepo();
  const ghost = await runCli(root, "report", "--role", "clean,ghost");
  assert.notEqual(ghost.code, 0);
  assert.match(ghost.out, /unknown role: ghost/);
  const empty = await runCli(root, "report", "--role", ",");
  assert.notEqual(empty.code, 0);
  assert.match(empty.out, /--role needs a role id/);
});

function seedWindowEvents(root: string): void {
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 999 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 555, costUsd: 0.25 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR / 2), loop: "feature", type: "run_end", run: 3, result: "changed", tokens: 777 }), // retired-name-ok: legacy event field in a fixture
  ]);
}

test("report --since --until totals only the events between the two edges", async () => {
  const root = makeRepo();
  seedWindowEvents(root);
  const md = await runCli(root, "report", "--since", "6h", "--until", "1h");
  assert.equal(md.code, 0);
  assert.match(md.out, /window: 6h to 1h ago \(since .*, until .*\)/);
  assert.match(md.out, /555 output tokens/);
  assert.doesNotMatch(md.out, /\*\*Totals:\*\*[^\n]*777|\*\*Totals:\*\*[^\n]*999/);
  // The comparison line is the one place the prior window's events appear; everywhere else the
  // 30m and 8h-old runs must not leak in.
  assert.doesNotMatch(md.out.replace(/\*\*Compared with[^\n]*/, ""), /777|999/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--until", "1h", "--json")).out);
  assert.equal(json.untilMs, HOUR);
  assert.equal(typeof json.toIso, "string");
  assert.equal(json.totals.tokensOut, 555);
  const open = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.ok(!("untilMs" in open) && !("toIso" in open), "an unbounded window omits the until keys");
});

test("collectReportSince with untilMs drops events at or after the window end", () => {
  const root = makeRepo();
  seedWindowEvents(root);
  assert.equal(collectReportSince(root, 6 * HOUR, undefined, HOUR).totals.tokensOut, 555);
  assert.equal(collectReportSince(root, 6 * HOUR).totals.tokensOut, 1332);
});

test("report --until is refused without --since, and when not shorter", async () => {
  const root = makeRepo();
  const cases: Array<[string[], RegExp]> = [
    [["--until", "1h"], /report --until requires --since/],
    [["--since", "1h", "--until", "2h"], /report --until \(.*\) must be shorter than --since/],
    [["--since", "1h", "--until", "1h"], /report --until \(.*\) must be shorter than --since/],
    [["--since", "6h", "--until", "6h", "--failures"], /report --until \(.*\) must be shorter than --since/],
    [["--since", "6h", "--until"], /report --until needs a value/],
  ];
  for (const [flags, re] of cases) {
    const r = await runCli(root, "report", ...flags);
    assert.notEqual(r.code, 0, flags.join(" "));
    assert.match(r.out, re, flags.join(" "));
  }
  assert.match((await runCli(root, "help", "report")).out, /--until <duration>/);
});

function seedBoundedFailures(root: string): void {
  writeEvents(root, [
    { ts: ago(8 * HOUR), error: "prior-a" },
    { ts: ago(3 * HOUR), error: "current-b" },
    { ts: ago(HOUR / 2), error: "after-c" },
  ].map((e, i) => JSON.stringify({ ...e, loop: "feature", type: "run_end", run: i + 1, result: "error" }))); // retired-name-ok: legacy event field in a fixture
}

test("report --failures --since --until digests only the bounded window and compares the same length before", async () => {
  const root = makeRepo();
  seedBoundedFailures(root);
  const md = await runCli(root, "report", "--failures", "--since", "6h", "--until", "1h");
  assert.equal(md.code, 0, md.out);
  assert.match(md.out, /window: 6h to 1h ago \(since .*, until .*\) · 1 runs/);
  assert.match(md.out, /## Deltas vs the preceding 5h/);
  const json = JSON.parse((await runCli(root, "report", "--failures", "--since", "6h", "--until", "1h", "--json")).out) as {
    runs: number;
    untilMs: number;
    toIso: unknown;
    deltas: Array<{ role: string; runs: number; prevRuns: number }>;
  };
  assert.equal(json.runs, 1);
  assert.equal(json.untilMs, HOUR);
  assert.equal(typeof json.toIso, "string");
  const row = json.deltas.find((d) => d.role === "feature");
  assert.equal(row?.runs, 1);
  assert.equal(row?.prevRuns, 1);
});

test("collectFailureReportSince with untilMs drops events at or after the window end", () => {
  const root = makeRepo();
  seedBoundedFailures(root);
  assert.equal(collectFailureReportSince(root, 6 * HOUR, undefined, HOUR).runs, 1);
  const unbounded = collectFailureReportSince(root, 6 * HOUR);
  assert.equal(unbounded.runs, 2);
  assert.ok(!("untilMs" in unbounded));
});

test("report --since names the prior equal-length window under the Totals line", async () => {
  const root = makeRepo();
  seedWindowEvents(root);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 999 → 1332 output tokens · 1 → 2 runs · 0 → 0 commits · \$0\.00 → \$0\.25/);
  // The comparison line prints directly under the totals line.
  const totalsIdx = md.out.indexOf("**Totals:**");
  const comparedIdx = md.out.indexOf("**Compared with");
  assert.ok(comparedIdx > totalsIdx, "comparison line follows the totals line");
  const totalsLine = md.out.split("\n").find((l) => l.startsWith("**Totals:**"))!;
  const afterTotals = md.out.slice(md.out.indexOf(totalsLine) + totalsLine.length + 1).trimStart();
  assert.ok(afterTotals.startsWith("**Compared with"), "comparison line immediately follows totals");

  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.priorTotals.tokensOut, 999);
  assert.equal(json.priorTotals.runs, 1);
  assert.equal(json.priorTotals.commits, 0);
  assert.ok(Math.abs(json.priorTotals.costUsd - 0) < 1e-9);
  assert.equal(json.totals.tokensOut, 1332);
});

test("report --since comparison line names the prompt pair and both windows' cache shares", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000, cacheReadTokens: 25000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, costUsd: 0.5, promptTokens: 60000, cacheReadTokens: 45000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 40\.0k → 60\.0k prompt tokens \(63% → 75% cached\) · 1 → 1 runs · 0 → 0 commits · \$0\.00 → \$0\.50/);
});

test("report --since comparison line names both windows' notional spend", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, notionalCostUsd: 0.42 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, costUsd: 0.5, notionalCostUsd: 0.63 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 1 → 1 runs · 0 → 0 commits · \$0\.00 → \$0\.50 · \$0\.42 → \$0\.63 estimated/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.priorTotals.notionalCostUsd, 0.42);
  assert.equal(json.totals.notionalCostUsd, 0.63);
});

test("report --since comparison line names notional-only windows", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, notionalCostUsd: 0.42 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, notionalCostUsd: 0.63 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 1 → 1 runs · 0 → 0 commits · \$0\.00 → \$0\.00 · \$0\.42 → \$0\.63 estimated/);

  const root2 = makeRepo();
  writeEvents(root2, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, notionalCostUsd: 0.42 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md2 = await runCli(root2, "report", "--since", "6h");
  assert.equal(md2.code, 0);
  assert.match(md2.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 1 → 1 runs · 0 → 0 commits · \$0\.00 → \$0\.00 · \$0\.00 → \$0\.42 estimated/);
});

test("report --since comparison line names both windows' pre-edit shares", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000, cacheReadTokens: 25000, preEditPromptTokens: 10000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, costUsd: 0.5, promptTokens: 60000, cacheReadTokens: 45000, preEditPromptTokens: 15000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 40\.0k → 60\.0k prompt tokens \(63% → 75% cached · 25% → 25% before first edit\) · 1 → 1 runs · 0 → 0 commits · \$0\.00 → \$0\.50/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.priorTotals.preEditPromptTokens, 10000);
  assert.equal(json.totals.preEditPromptTokens, 15000);
});

test("report --since comparison line names the pre-edit pair with no cache reads", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000, preEditPromptTokens: 10000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, promptTokens: 60000, preEditPromptTokens: 30000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\(25% → 50% before first edit\)/);
});

test("report --since comparison line clamps the pre-edit share and prints 0% for an absent side", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000, preEditPromptTokens: 50000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, promptTokens: 60000, preEditPromptTokens: 15000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\(100% → 25% before first edit\)/);

  const root2 = makeRepo();
  writeEvents(root2, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, promptTokens: 60000, preEditPromptTokens: 15000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md2 = await runCli(root2, "report", "--since", "6h");
  assert.equal(md2.code, 0);
  assert.match(md2.out, /\(0% → 25% before first edit\)/);
});

test("report --since comparison line omits cache parenthetical when neither side read from cache", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, promptTokens: 60000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 40\.0k → 60\.0k prompt tokens · 1 → 1 runs/);
});

test("report --since comparison line covers prompt pair without cache, no-prompt prior side and a clamped cache share", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900, promptTokens: 40000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, promptTokens: 60000, cacheReadTokens: 70000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 40\.0k → 60\.0k prompt tokens \(0% → 100% cached\) · 1 → 1 runs/);

  const root2 = makeRepo();
  writeEvents(root2, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 900 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 1000, promptTokens: 60000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md2 = await runCli(root2, "report", "--since", "6h");
  assert.equal(md2.code, 0);
  assert.match(md2.out, /\*\*Compared with the 6h before:\*\* 900 → 1000 output tokens · 0 → 60\.0k prompt tokens · 1 → 1 runs/);
});

test("report --since --until compares against the 5h ending 6h ago", async () => {
  const root = makeRepo();
  seedWindowEvents(root);
  const md = await runCli(root, "report", "--since", "6h", "--until", "1h");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Compared with the 5h before:\*\* 999 → 555 output tokens · 1 → 1 runs · 0 → 0 commits · \$0\.00 → \$0\.25/);
});

test("report --since --until's prior span is the bounded window's own length", async () => {
  const root = makeRepo();
  // The reported window is [6h ago, 1h ago) — 5h long — so its equal-length prior span is
  // [11h ago, 6h ago). The 11.5h run proves coverage but must stay out of the prior totals; a
  // prior span read as sinceMs (12h ago) would wrongly fold its 222 tokens in.
  writeEvents(root, [
    JSON.stringify({ ts: ago(11.5 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 222 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 999 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 555, costUsd: 0.25 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--until", "1h", "--json")).out);
  assert.equal(json.totals.tokensOut, 555);
  assert.equal(json.priorTotals.tokensOut, 999);
});

test("report --since scopes priorTotals the same way it scopes totals", async () => {
  const root = makeRepo();
  seedWindowEvents(root);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--role", "feature", "--json")).out);
  assert.equal(json.priorTotals.tokensOut, 999);
  assert.equal(json.totals.tokensOut, 1332);
});

test("report --since omits the comparison line when the log cannot cover the prior span", async () => {
  const root = makeRepo();
  // Only the 3h and 30m runs retained: nothing reaches back before the 6h window, so the
  // prior span's read is not provably complete — no comparison line, no priorTotals key.
  writeEvents(root, [
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 555, costUsd: 0.25 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR / 2), loop: "feature", type: "run_end", run: 3, result: "changed", tokens: 777 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.ok(!md.out.includes("Compared with"), "no comparison line over an unprovable prior span");
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.ok(!("priorTotals" in json), "no priorTotals key when the prior span is unproven");
});

test("report names the window's held wall-clock by gate, team-only", async () => {
  const root = makeRepo();
  // One clock for the closed budget spell, so it is exactly 2h (two ago() reads can land a
  // millisecond apart). The open disk hold runs to the CLI's own now, a ms-precision span.
  const now = Date.now();
  writeEvents(root, [
    JSON.stringify({ ts: now - 4 * HOUR, loop: "feature", type: "budget_paused", source: "t" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - 2 * HOUR, loop: "feature", type: "budget_resumed", source: "t" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - 9 * 60_000, loop: "feature", type: "disk_low", source: "t", freeGB: 1, holdGB: 2 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  // The open hold is 9 minutes plus however long the CLI took to start; it reads in whole
  // seconds (`9m`, `9m1s`), never as raw milliseconds like `540174ms`.
  assert.match(team.out, /\*\*Held by gates:\*\* budget 2h · disk floor 9m(\d+s)?\n/);
  // Team-only: a scoped report omits it (gates stop the whole team, not one role).
  const scoped = await runCli(root, "report", "--since", "6h", "--role", "feature");
  assert.ok(!scoped.out.includes("Held by gates:"), "a scoped --since report omits the held-by-gates line");
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.totals.heldByGateMs.budget, 2 * HOUR);
  assert.ok(json.totals.heldByGateMs.disk >= 9 * 60_000 && json.totals.heldByGateMs.disk < 10 * 60_000, "the open disk hold reaches the window end");
});

test("report names the window's held wall-clock by role cap, scope-aware", async () => {
  const root = makeRepo();
  // Yesterday 10:00–12:00 is always wholly inside a 3d window and inside one local day, so the
  // cap's midnight reset cannot split the spell at test time.
  const pausedAt = atLocalTs(1, 10);
  const resumedAt = atLocalTs(1, 12);
  writeEvents(root, [
    JSON.stringify({ ts: pausedAt, loop: "feature", type: "role_cap_paused", source: "t", role: "feature" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: resumedAt, loop: "feature", type: "role_cap_resumed", source: "t", role: "feature" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: pausedAt, loop: "bugfix", type: "role_cap_paused", source: "t", role: "bugfix" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: resumedAt, loop: "bugfix", type: "role_cap_resumed", source: "t", role: "bugfix" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const team = await runCli(root, "report", "--since", "3d");
  assert.equal(team.code, 0);
  assert.match(team.out, /\*\*Held by role caps:\*\* bugfix 2h · feature 2h/);
  const json = JSON.parse((await runCli(root, "report", "--since", "3d", "--json")).out);
  assert.equal(json.totals.heldByRoleCapMs.feature, 2 * HOUR);
  const scoped = await runCli(root, "report", "--since", "3d", "--role", "bugfix");
  assert.ok(scoped.out.includes("**Held by role caps:** bugfix 2h"), "a scoped --since report keeps the scoped role's hold");
  assert.ok(!scoped.out.includes("feature 2h"), "a scoped --since report omits the unscoped role's hold");
  assert.ok(!scoped.out.includes("Held by gates:"), "gate holds are team-only and stay out");
});

test("report names the day report's held wall-clock by role cap", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: atLocalTs(1, 10), loop: "feature", type: "role_cap_paused", source: "t", role: "feature" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: atLocalTs(1, 12), loop: "feature", type: "role_cap_resumed", source: "t", role: "feature" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Held by role caps:\*\* feature 2h/);
});

test("report names the day report's held wall-clock by gate, team-only", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(4 * 60_000), loop: "feature", type: "maintenance_quota_hold", source: "t", work: 1, maint: 4, allowance: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(2 * 60_000), loop: "feature", type: "maintenance_quota_resumed", source: "t", work: 1, maint: 4, allowance: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Held by gates:\*\* maintenance 2m/);
  const scoped = await runCli(root, "report", "--role", "feature");
  assert.ok(!scoped.out.includes("Held by gates:"), "a scoped day report omits the held-by-gates line");
});

test("report --since names the window's held wall-clock by provider hold, right after the role-caps line", async () => {
  const root = makeRepo();
  const pausedAt = atLocalTs(1, 10);
  const resumedAt = atLocalTs(1, 12);
  // One clock for the closed provider spell, so it is exactly 2h in the --json assertion.
  const now = Date.now();
  writeEvents(root, [
    JSON.stringify({ ts: pausedAt, loop: "feature", type: "role_cap_paused", source: "t", role: "feature" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: resumedAt, loop: "feature", type: "role_cap_resumed", source: "t", role: "feature" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - 4 * HOUR, loop: "feature", type: "rate_limit_hold", source: "t", provider: "deepinfra", kind: "rate_limit", roles: ["feature"], holdMs: 2 * HOUR, escalation: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - 2 * HOUR, loop: "feature", type: "rate_limit_resumed", source: "t", provider: "deepinfra", kind: "rate_limit" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const team = await runCli(root, "report", "--since", "3d");
  assert.equal(team.code, 0);
  assert.match(
    team.out,
    /\*\*Held by role caps:\*\* feature 2h\n\*\*Held by provider holds:\*\* deepinfra 2h\n/,
    "the provider-holds line sits directly after the role-caps line",
  );
  const scoped = await runCli(root, "report", "--since", "3d", "--role", "feature");
  assert.ok(!scoped.out.includes("Held by provider holds:"), "a scoped --since report omits the provider-holds line");
  const json = JSON.parse((await runCli(root, "report", "--since", "3d", "--json")).out);
  assert.equal(json.totals.heldByProviderMs.deepinfra, 2 * HOUR);
});

test("report names the day report's held wall-clock by provider hold, team-only", async () => {
  const root = makeRepo();
  // One clock for the closed provider spell, so it is exactly 1h in the --json assertion.
  const now = Date.now();
  writeEvents(root, [
    JSON.stringify({ ts: now - 90 * 60_000, loop: "feature", type: "rate_limit_hold", source: "t", kind: "rate_limit", roles: ["feature"], holdMs: 90 * 60_000, escalation: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: now - 30 * 60_000, loop: "feature", type: "rate_limit_resumed", source: "t", kind: "rate_limit" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report");
  assert.equal(md.code, 0);
  assert.match(md.out, /\*\*Held by provider holds:\*\* default 1h/);
  const json = JSON.parse((await runCli(root, "report", "--json")).out);
  assert.equal(json.totals.heldByProviderMs.default, 60 * 60_000);
  const scoped = await runCli(root, "report", "--role", "feature");
  assert.ok(!scoped.out.includes("Held by provider holds:"), "a scoped day report omits the provider-holds line");
});

test("report omits the provider-holds line when no provider held", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const team = await runCli(root, "report", "--since", "6h");
  assert.equal(team.code, 0);
  assert.ok(!team.out.includes("Held by provider holds:"), "a hold-free window prints no provider-holds line");
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.ok(!("heldByProviderMs" in json.totals), "a hold-free window carries no heldByProviderMs key");
});

test("report --since does not count a hold that opened before the window", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * HOUR), loop: "feature", type: "budget_paused", source: "t" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(1 * HOUR), loop: "feature", type: "budget_resumed", source: "t" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.equal(md.code, 0);
  assert.ok(!md.out.includes("Held by gates:"), "a hold opened before the window contributes nothing");
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.ok(!("heldByGateMs" in json.totals), "no heldByGateMs key in the --json payload");
});

test("report --since Totals line names the pre-edit share beside the cache share", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(4 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.5, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.match(md.out, /\*\*Totals:\*\* 100 output tokens · 12\.0k prompt tokens \(75% cached · 25% before first edit\) · 1 runs · 0 commits · \$0\.50/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.totals.promptTokens, 12000);
  assert.equal(json.totals.cacheReadTokens, 9000);
  assert.equal(json.totals.preEditPromptTokens, 3000);
});

test("role-scoped report totals sum only the listed roles' prompt and cache reads", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.5, promptTokens: 7000, cacheReadTokens: 5600 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 100, costUsd: 0.5, promptTokens: 5000, cacheReadTokens: 4000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--role", "feature", "--days", "1");
  assert.match(md.out, /\*\*Totals:\*\* 100 output tokens · 7000 prompt tokens \(80% cached\) · 1 runs · 0 commits · \$0\.50/);
  const json = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--days", "1")).out);
  assert.equal(json.totals.promptTokens, 7000);
  assert.equal(json.totals.cacheReadTokens, 5600);
  const since = await runCli(root, "report", "--role", "feature", "--since", "6h");
  assert.match(since.out, /7000 prompt tokens \(80% cached\)/);
  const sinceJson = JSON.parse((await runCli(root, "report", "--role", "feature", "--json", "--since", "6h")).out);
  assert.equal(sinceJson.totals.promptTokens, 7000);
  assert.equal(sinceJson.totals.cacheReadTokens, 5600);
});

test("report --since comparison line names both windows' failed-run counts", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(7 * HOUR), loop: "clean", type: "run_end", run: 1, result: "error", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "error", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(2 * HOUR), loop: "clean", type: "run_end", run: 3, result: "error", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR), loop: "feature", type: "run_end", run: 4, result: "changed", tokens: 10, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.match(md.out, /1 → 3 runs · 1 → 2 failed runs · 0 → 0 commits/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.priorTotals.failedRuns, 1);
  assert.equal(json.totals.failedRuns, 2);

  const scoped = await runCli(root, "report", "--since", "6h", "--role", "feature");
  assert.match(scoped.out, /0 → 2 runs · 0 → 1 failed runs/);
  const scopedJson = JSON.parse((await runCli(root, "report", "--since", "6h", "--role", "feature", "--json")).out);
  assert.equal(scopedJson.priorTotals.failedRuns, undefined);
  assert.equal(scopedJson.totals.failedRuns, 1);
});

test("report --since omits the failed-run clause when neither window failed", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 9 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.doesNotMatch(md.out, /failed runs/);
  assert.match(md.out, /1 → 1 runs · 0 → 0 commits/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.ok(!("failedRuns" in json.priorTotals), "no priorTotals.failedRuns key");
  assert.ok(!("failedRuns" in json.totals), "no totals.failedRuns key");
});

test("report --since comparison line names both windows' merge-failure counts", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(11 * HOUR), loop: "feature", type: "merge_failed", commit: "a1", summary: "x" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "run_end", run: 0, result: "changed", tokens: 7 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "merge_failed", commit: "b1", summary: "y" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(2 * HOUR), loop: "feature", type: "merge_failed", commit: "b2", summary: "z" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.match(md.out, /0 → 0 commits · 1 → 2 merge failures · \$0\.00 → \$0\.50/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.equal(json.priorTotals.mergeFailed, 1);
  assert.equal(json.totals.mergeFailed, 2);

  const scoped = await runCli(root, "report", "--since", "6h", "--role", "feature");
  assert.doesNotMatch(scoped.out, /merge failures/);
  const scopedJson = JSON.parse((await runCli(root, "report", "--since", "6h", "--role", "feature", "--json")).out);
  assert.ok(!("mergeFailed" in scopedJson.priorTotals), "no scoped priorTotals.mergeFailed key");
  assert.ok(!("mergeFailed" in scopedJson.totals), "no scoped totals.mergeFailed key");
});

test("report --since omits the merge-failure clause when no window failed", async () => {
  const root = makeRepo();
  writeEvents(root, [
    JSON.stringify({ ts: ago(13 * HOUR), loop: "feature", type: "merge_done", commit: "a1", summary: "x" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "merge_done", commit: "b1", summary: "y" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(3 * HOUR), loop: "feature", type: "merge_done", commit: "c1", summary: "z" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const md = await runCli(root, "report", "--since", "6h");
  assert.doesNotMatch(md.out, /merge failures/);
  const json = JSON.parse((await runCli(root, "report", "--since", "6h", "--json")).out);
  assert.ok(!("mergeFailed" in json.priorTotals), "no priorTotals.mergeFailed key");
  assert.ok(!("mergeFailed" in json.totals), "no totals.mergeFailed key");
});
