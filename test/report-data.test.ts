// --- src/report/report-data.ts + src/report/report-since-data.ts: the usage collectors ---
// The day-window collector (report-data.ts) buckets run_end/merged/merge events by LOCAL
// calendar day and tallies the backlog trackers' completions; the trailing-window collector
// (report-since-data.ts) totals a --since window with a coverage proof. The Markdown render
// of both lives one layer up in src/report/report-render.ts (test/report.test.ts); these tests
// pin the collectors' data contract.

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { collectReport } from "../src/report/report-data.js";
import { collectReportSince } from "../src/report/report-since-data.js";
import { renderReportMarkdown } from "../src/report/report-render.js";
import { renderSinceReportMarkdown } from "../src/report/report-since-render.js";
import { REPORT_SINCE_MAX_MS } from "../src/events/event-window.js";
import { eventsLogPath } from "../src/paths.js";
import { atLocalTs as at, dayKey, HOUR, ago, todayTs } from "./helpers/oracles.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { sumValues } from "../src/collections.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { patchFsMethod } from "./helpers/fs-faults.js";

// The report buckets by LOCAL calendar day, so fixtures build timestamps from local date parts
// (never UTC strings) and compute expected keys the same way (dayKey).

// The --since window's cutoff is Date.now() minus sinceMs, and Date.now() also seeds the
// fixtures — with the live clock, the time between seeding and reading stretches under host
// load, so the fromIso stamp could only be asserted within a tolerance. Pinning Date for the
// whole test (node:test's mock, as inbox.test.ts does; the test context restores it after) makes
// the cutoff exact, so the stamp is asserted as one instant. A fixed epoch (2026, far from the
// window edges) keeps every local-day key the fixtures expect.
const PINNED_NOW = Date.UTC(2026, 6, 15, 12, 0, 0);
function pinDate(t: TestContext): void { // retired-name-ok: node:test mock clock
  t.mock.timers.enable({ apis: ["Date"], now: PINNED_NOW });
  t.after(() => t.mock.timers.reset());
}

test("collectReport buckets run_end/merged events by local day and totals them", () => {
  const root = tmpdir();
  writeEvents(root, [
    // Out of the 5-day window (7 days ago) — must not count.
    JSON.stringify({ ts: at(6), loop: "feature", type: "run_end", run: 1, result: "no_change", tokens: 999 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(4), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 500, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    // No tokens/costUsd fields — counts as a run with zero spend (omitted when zero in the log).
    JSON.stringify({ ts: at(4), loop: "bugfix", type: "run_end", run: 3, result: "no_change" }), // retired-name-ok: legacy event field in a fixture
    "this line is not json", // malformed lines are ignored
    JSON.stringify({ ts: at(3), loop: "feature", type: "merged", commit: "abc1234", summary: "x" }), // retired-name-ok: legacy event field in a fixture
    // Gap day (at 2) stays zero-filled.
    JSON.stringify({ ts: at(1), loop: "feature", type: "run_end", run: 5, result: "changed", tokens: 1500, costUsd: 1.25 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "steward", type: "merged", commit: "def5678", summary: "y" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 6, result: "no_change", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 5);

  assert.equal(data.days, 5);
  assert.equal(data.from, dayKey(at(4)));
  assert.equal(data.to, dayKey(at(0)));
  assert.equal(data.series.length, 5);
  for (let i = 1; i < data.series.length; i++) {
    const prev = data.series[i - 1]?.date ?? "";
    const cur = data.series[i]?.date ?? "";
    assert.ok(cur > prev, "series is oldest→newest");
  }

  const d0 = data.series[0]; // at(4)
  assert.equal(d0?.tokensOut, 500);
  assert.deepEqual(d0?.runsByRole, { feature: 1, bugfix: 1 });
  assert.deepEqual(d0?.costByRole, { feature: 0.5 }, "cost splits by role from the same run_end event");
  assert.ok(Math.abs((d0?.costUsd ?? -1) - 0.5) < 1e-9);
  const d1 = data.series[1]; // at(3): a commit day with no runs
  assert.equal(d1?.commits, 1);
  assert.equal(d1?.tokensOut, 0);
  const d2 = data.series[2]; // at(2): zero-filled gap
  assert.deepEqual(d2, { date: dayKey(at(2)), tokensOut: 0, runsByRole: {}, costByRole: {}, commits: 0, commitsByRole: {}, workCommits: 0, maintenanceCommits: 0, costUsd: 0, featuresDone: 0, bugsFixed: 0 });
  const d3 = data.series[3]; // at(1)
  assert.equal(d3?.tokensOut, 1500);
  assert.deepEqual(d3?.costByRole, { feature: 1.25 });
  assert.ok(Math.abs((d3?.costUsd ?? -1) - 1.25) < 1e-9);
  const d4 = data.series[4]; // today
  assert.equal(d4?.commits, 1);
  assert.deepEqual(d4?.runsByRole, { feature: 1 });

  assert.equal(data.totals.tokensOut, 2010);
  assert.equal(data.totals.runs, 4);
  assert.equal(data.totals.commits, 2);
  assert.ok(Math.abs(data.totals.costUsd - 1.75) < 1e-9);
  // costByRole folds from the same run_end events as costUsd (never a second pass), so the
  // per-day split sums exactly to the day's cost — and the window's to the Totals cost.
  for (const d of data.series) {
    assert.ok(Math.abs(sumValues(d.costByRole) - d.costUsd) < 1e-9, `${d.date} costByRole sums to costUsd`);
  }
  assert.equal(data.totals.featuresDone, 0);
  assert.equal(data.totals.bugsFixed, 0);
});

test("collectReport folds review_rejected events into per-day per-role rejections", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "qa", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.1 }), // retired-name-ok: legacy event field in a fixture
    // Merely merge a commit is not a rejection: it must fold no rejection anywhere.
    JSON.stringify({ ts: at(1), loop: "feature", type: "merged", commit: "abc1234", summary: "x" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 4);
  const today = data.series[data.series.length - 1];
  assert.deepEqual(today?.rejectionsByRole, { feature: 2, qa: 1 });
  assert.deepEqual(today?.runsByRole, { feature: 1 }, "run_end still counts runs alongside rejections");
  // A day with no review_rejected has no rejectionsByRole key at all (zero means absent).
  for (const d of data.series) {
    if (d !== today) {
      assert.ok(!Object.hasOwn(d, "rejectionsByRole"), `${d.date} carries no rejectionsByRole`);
    }
  }
  // The window totals fold the same events: rejections sum across the series.
  const total = data.series.reduce(
    (m, d) => m + sumValues(d.rejectionsByRole ?? {}),
    0,
  );
  assert.equal(total, 3);
});

test("collectReport folds post-merge review_rejected events into their own map", () => {
  const root = tmpdir();
  writeEvents(root, [
    // A rejection that reached an already-merged commit: afterMerge true.
    JSON.stringify({ ts: at(0), loop: "feature", type: "review_rejected", afterMerge: true }), // retired-name-ok: legacy event field in a fixture
    // A pre-merge rejection: same rejection, never escaped to main.
    JSON.stringify({ ts: at(0), loop: "clean", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 4);
  const today = data.series[data.series.length - 1];
  // Both still count as rejections; only the afterMerge one reaches the post-merge map.
  assert.deepEqual(today?.rejectionsByRole, { feature: 1, clean: 1 });
  assert.deepEqual(today?.postMergeRejectionsByRole, { feature: 1 });
  // A day with no afterMerge rejection carries no postMergeRejectionsByRole key (zero means
  // absent, like its rejectionsByRole sibling).
  for (const d of data.series) {
    if (d !== today) {
      assert.ok(!Object.hasOwn(d, "postMergeRejectionsByRole"), `${d.date} carries no postMergeRejectionsByRole`);
    }
  }
});

test("collectReportSince folds review_rejected events into the window totals", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "qa", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    // Outside the 6 h window — must not count.
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReportSince(root, 6 * HOUR);
  assert.deepEqual(data.rejectionsByRole, { feature: 1, qa: 1 });
});

test("collectReportSince carries the post-merge rejection subset", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "review_rejected", afterMerge: true }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "clean", type: "review_rejected" }), // retired-name-ok: legacy event field in a fixture
    // Outside the 6 h window — must not count.
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "review_rejected", afterMerge: true }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReportSince(root, 6 * HOUR);
  assert.deepEqual(data.rejectionsByRole, { feature: 1, clean: 1 });
  assert.deepEqual(data.postMergeRejectionsByRole, { feature: 1 });

  const empty = collectReportSince(tmpdir(), 6 * HOUR);
  assert.deepEqual(empty.postMergeRejectionsByRole, {});
});

test("collectReport folds run_end prompt and cache-read tokens per role", () => {
  const root = tmpdir();
  // todayTs (not at(0), which is noon and can sit outside/future of the 6h --since window)
  // so the same events feed both the day and the --since assertions on any run time.
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", promptTokens: 100, cacheReadTokens: 80, preEditPromptTokens: 25 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "bugfix", type: "run_end", run: 2, result: "changed", promptTokens: 50 }), // retired-name-ok: legacy event field in a fixture
    // No promptTokens reading at all — contributes nothing to either map.
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 3, result: "changed" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 2);
  const today = data.series[data.series.length - 1];
  assert.deepEqual(today?.promptTokensByRole, { feature: 100, bugfix: 50 });
  assert.deepEqual(today?.cacheReadTokensByRole, { feature: 80 }, "only the role that reported a cache read has one");
  assert.deepEqual(today?.preEditPromptTokensByRole, { feature: 25 }, "only the role that reported a pre-edit reading has one");

  const since = collectReportSince(root, 6 * HOUR);
  assert.deepEqual(since.promptTokensByRole, { feature: 100, bugfix: 50 });
  assert.deepEqual(since.cacheReadTokensByRole, { feature: 80 });
  assert.deepEqual(since.preEditPromptTokensByRole, { feature: 25 });

  // A role-scoped day folds only the named base role's prompts and cache reads.
  const scoped = collectReport(root, 2, "feature");
  const scopedToday = scoped.series[scoped.series.length - 1];
  assert.deepEqual(scopedToday?.promptTokensByRole, { feature: 100 });
  assert.deepEqual(scopedToday?.cacheReadTokensByRole, { feature: 80 });
  assert.deepEqual(scopedToday?.preEditPromptTokensByRole, { feature: 25 });

  const scopedSince = collectReportSince(root, 6 * HOUR, "feature");
  assert.deepEqual(scopedSince.preEditPromptTokensByRole, { feature: 25 }, "the role-scoped window narrows the pre-edit map");
  assert.ok(!("preEditPromptTokensByModel" in scopedSince), "the role-scoped window omits the model map");
});

test("collectReport clamps a cache read to the same event's prompt total and folds a non-finite reading as absent", () => {
  const root = tmpdir();
  writeEvents(root, [
    // cacheReadTokens above the same event's promptTokens must clamp to the prompt total.
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", promptTokens: 10, cacheReadTokens: 999 }), // retired-name-ok: legacy event field in a fixture
    // A non-finite reading (1e999 JSON-parses to Infinity) folds as absent, not non-finite.
    `{"ts":${todayTs()},"loop":"bugfix","type":"run_end","run":2,"result":"changed","promptTokens":1e999,"cacheReadTokens":1}`,
  ]);
  const data = collectReport(root, 2);
  const today = data.series[data.series.length - 1];
  assert.deepEqual(today?.promptTokensByRole, { feature: 10 }, "the non-finite reading is absent, not a poisoned key");
  assert.deepEqual(today?.cacheReadTokensByRole, { feature: 10 }, "the over-budget cache read clamps to the prompt total");
});

test("collectReport clamps a pre-edit reading to the prompt total and folds a non-finite reading as absent", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", promptTokens: 10, preEditPromptTokens: 999 }), // retired-name-ok: legacy event field in a fixture
    `{"ts":${todayTs()},"loop":"bugfix","type":"run_end","run":2,"result":"changed","promptTokens":10,"preEditPromptTokens":1e999}`,
  ]);
  const data = collectReport(root, 2);
  const today = data.series[data.series.length - 1];
  assert.deepEqual(today?.preEditPromptTokensByRole, { feature: 10 }, "over-total clamps to the prompt total; the non-finite reading is absent");
});

test("a day and window with no pre-edit reading keep their exact shape (no key)", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 2);
  assert.ok(!("preEditPromptTokensByRole" in (data.series[data.series.length - 1] ?? {})));
  const since = collectReportSince(root, 6 * HOUR);
  assert.ok(!("preEditPromptTokensByRole" in since));
  assert.ok(!("preEditPromptTokensByModel" in since));
});

test("collectReport narrows a day's compactionsByRole to the scoped base role, folded across instances", () => {
  // The scoped day path derives the day from the fold's per-role map (applyRoleDay), not the
  // team map: only the named base role's entry survives, its instance siblings fold into it, a
  // role that compacted gets no key at all, and the render's Compactions-by-role line for the
  // same scoped report says only that role — the caller branches on this day's map.
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: 2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature-2", type: "run_end", run: 2, result: "changed", tokens: 5, compactions: 1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 3, result: "changed", tokens: 5, compactions: 4 }), // retired-name-ok: legacy event field in a fixture
  ]);

  // Team scope keeps every role id, instances included, unsummed per base.
  const teamToday = collectReport(root, 2).series.at(-1);
  assert.deepEqual(teamToday?.compactionsByRole, { feature: 2, "feature-2": 1, clean: 4 });

  // Role scope: feature's own 2 plus feature-2's 1 fold to the base; clean never appears, and
  // no zero entry is invented for a role that compacted nothing.
  const scoped = collectReport(root, 2, "feature");
  assert.deepEqual(scoped.series.at(-1)?.compactionsByRole, { feature: 3 }, "the scoped day folds instances to the base role only");
  const scopedMd = renderReportMarkdown(scoped);
  assert.match(scopedMd, /\*\*Compactions by role:\*\* feature — 3/, "the scoped render's line carries the folded base total");
  assert.ok(!scopedMd.includes("clean —"), "a scoped report never names another role on the line");

  // A scoped window whose named role ran but never compacted omits the key (zero-means-absent),
  // exactly as the team report omits it for a compaction-free day.
  const root2 = tmpdir();
  writeEvents(root2, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 2, result: "changed", tokens: 5, compactions: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  for (const d of collectReport(root2, 2, "feature").series) {
    assert.ok(!("compactionsByRole" in (d as object)), "a compaction-free scoped day carries no key");
  }
});

test("collectReport folds a negative, non-finite or non-number compactions reading as absent", () => {
  // The fold heals ev.compactions through nonNegativeNumber — the same policy as the prompt
  // counters — so a torn or hand-edited log line can never put NaN or a negative in the map.
  // Expected shape from that contract, not from output: only the one well-formed reading counts.
  const root = tmpdir();
  writeEvents(root, [
    // A negative count would run the tally backwards (and rank below a real role's total).
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10, compactions: -3 }), // retired-name-ok: legacy event field in a fixture
    // 1e999 JSON-parses to Infinity: non-finite is unusable, not a huge count.
    `{"ts":${todayTs()},"loop":"bugfix","type":"run_end","run":2,"result":"changed","tokens":5,"compactions":1e999}`,
    // A wire string is not a count, even a numeric-looking one.
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 3, result: "changed", tokens: 5, compactions: "2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "qa", type: "run_end", run: 4, result: "changed", tokens: 5, compactions: 2 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const today = collectReport(root, 2).series.at(-1);
  assert.deepEqual(today?.compactionsByRole, { qa: 2 }, "only the finite non-negative number counts");
  const md = renderReportMarkdown(collectReport(root, 2));
  assert.match(md, /\*\*Compactions by role:\*\* qa — 2/, "the healed map renders one role, no NaN and no negative");
});

test("collectReport splits merged events by base role and by work/maintenance tier", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature-2", type: "merged", commit: "a" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "merged", commit: "b" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "merged", commit: "c" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "merged", commit: "d" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "readme", type: "merged", commit: "e" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 1);
  // The instance suffix folds into its base role, and the tier split names work vs upkeep.
  assert.deepEqual(data.totals.commitsByRole, { feature: 1, bugfix: 1, clean: 2, readme: 1 });
  assert.equal(data.totals.workCommits, 2);
  assert.equal(data.totals.maintenanceCommits, 3);
  assert.equal(data.totals.commits, 5);
});

test("collectReport skips a future-dated or timestamp-less event instead of folding into a missing day", () => {
  // The usage fold indexes only the window's days: an event dated ahead of today (clock
  // skew, a bad writer) has no bucket, and the reader can hand the fold such an event —
  // scanEventsFile only drops lines OLDER than the window. The skip guard is load-bearing:
  // without it the event would be folded into `undefined` and the whole `tumwater report`
  // (and the GUI's report view with it) would crash on one skewed timestamp. The two
  // timestamp-less lines document the layer beneath: the reader itself drops events whose
  // day key is not a number, so the fold never sees them at all.
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(4), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    // Dated two days into the future: no bucket exists for it.
    JSON.stringify({ ts: at(-2), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 9999 }), // retired-name-ok: legacy event field in a fixture
    // ts present but not a number; eventDayKey returns null for it.
    JSON.stringify({ ts: "not-a-timestamp", loop: "bugfix", type: "run_end", run: 3, result: "changed", tokens: 8888 }), // retired-name-ok: legacy event field in a fixture
    // ts omitted entirely.
    JSON.stringify({ loop: "dedupe", type: "run_end", run: 4, result: "changed", tokens: 7777 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 5);
  // Only the in-window, well-timestamped event counts; the others vanish without a trace.
  assert.equal(data.totals.tokensOut, 500);
  assert.equal(data.totals.runs, 1);
  assert.deepEqual(data.series[0]?.runsByRole, { feature: 1 });
  for (const d of data.series) {
    assert.deepEqual(Object.keys(d.runsByRole), d.runsByRole.feature ? ["feature"] : [], `${d.date} carries no phantom roles`);
  }
});

test("collectReport folds merge_done/merge_failed usage into the day and totals, with the merge share named", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "merge_done", commit: "abc1234", summary: "x", tokens: 45_200, costUsd: 0.84 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "docs", type: "merge_failed", summary: "conflict", tokens: 300, costUsd: 0.01 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "merged", commit: "abc1234", summary: "x" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  const today = data.series[2];
  // The day's tokensOut/costUsd include the merge share (the budget charges these same
  // events, so the day series must keep summing to the totals), while the merge fields
  // name the reviewer's part of it: both merge events' tokens/cost, 2 runs.
  assert.equal(today?.tokensOut, 45_600); // 100 run tokens + 45,500 merge tokens
  assert.ok(Math.abs((today?.costUsd ?? -1) - 0.95) < 1e-9);
  assert.equal(today?.mergeRuns, 2);
  assert.equal(today?.mergeTokens, 45_500);
  assert.ok(Math.abs((today?.mergeCostUsd ?? -1) - 0.85) < 1e-9);
  assert.equal(data.totals.mergeRuns, 2);
  assert.equal(data.totals.mergeTokens, 45_500);
  assert.ok(Math.abs(data.totals.mergeCostUsd - 0.85) < 1e-9);
  assert.equal(data.totals.tokensOut, 45_600);
  assert.ok(Math.abs(data.totals.costUsd - 0.95) < 1e-9);
  assert.equal(data.totals.runs, 1);
  assert.equal(data.totals.commits, 1, "merged still counts only as a commit");
  // costByRole stays a runs-only breakdown — the merge line is how the reviewer's share
  // is named, not a role entry.
  assert.ok(Math.abs(sumValues(today?.costByRole ?? {}) - 0.1) < 1e-9);
  // Merge fields are sparse: a day that folded no merge event carries none.
  assert.ok(data.series.slice(0, 2).every((d) => !("mergeCostUsd" in d)), "no merge keys on merge-free days");
});

test("collectReport reads a grown event log with bounded backwards I/O", () => {
  const root = tmpdir();
  // ~250 KB of out-of-window history (well past the 8 KB whole-read threshold) plus three
  // in-window events: the tail scan must stop at the window, not rescan the file.
  const lines: unknown[] = [];
  for (let i = 0; i < 2500; i++) {
    lines.push(JSON.stringify({ ts: at(40), loop: "feature", type: "run_end", run: i, result: "no_change", tokens: 1 })); // retired-name-ok: legacy event field in a fixture
  }
  lines.push(JSON.stringify({ ts: at(3), loop: "bugfix", type: "merged", commit: "aaa", summary: "old" })); // retired-name-ok: legacy event field in a fixture
  lines.push(JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 9, result: "changed", tokens: 777 })); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, lines);

  const data = collectReport(root, 7);
  assert.equal(data.totals.tokensOut, 777); // the 2500 old runs are out of window
  assert.equal(data.totals.runs, 1);
  assert.equal(data.totals.commits, 1);
  const today = data.series[data.series.length - 1];
  assert.deepEqual(today?.runsByRole, { feature: 1 });
});

test("collectReport does not double-count an event appended between the cache's stat and its read", () => {
  const root = tmpdir();
  const first = JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100 }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [first]);
  const second = JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 50 }); // retired-name-ok: legacy event field in a fixture
  const log = eventsLogPath(root);
  // Reproduce the full-re-read race: the fold records the outer stat's size as the offset it
  // will append from, then the event lands, then readWindowEvents scans the grown file and
  // folds the new event. The offset must come from the scan itself, or the next report reads
  // from the stale offset and folds the appended event a second time.
  let appended = false;
  const restoreStat = patchFsMethod("statSync", (orig) => (p, ...args) => {
    const st = orig(p, ...args) as fs.Stats;
    if (!appended && String(p) === log) {
      appended = true;
      fs.appendFileSync(log, second + "\n");
    }
    return st;
  });
  try {
    const raced = collectReport(root, 7);
    assert.equal(raced.totals.tokensOut, 150, "the racing read folds both events once");
    const after = collectReport(root, 7);
    assert.equal(after.totals.tokensOut, 150, "a repeat report must not fold the appended event again");
  } finally {
    restoreStat();
  }
});

test("collectReport counts features done and bugs fixed from backlog history", () => {
  const root = tmpdir();
  const d1 = dayKey(at(4));
  const d2 = dayKey(at(3));
  const d3 = dayKey(at(2));
  const dOld = dayKey(at(30)); // out of the 5-day window

  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: `### Still planned (planned ${dayKey(at(1))})

Body prose that mentions done ${d2} — the Planned section is never scanned.`,
    },
    {
      heading: "## Done",
      // The real-world false positive: a body bullet whose following prose paragraph carries a
      // lowercase cross-reference to another entry must not count as that other entry. The
      // wrapped entry's date lands on its second line.
      body: `### Full heading entry (planned 2026-09-01, done ${d1})

**Goal.** Body prose that says done ${d3} — only the heading's metadata counts.

- acceptance bullet without a date

**Relationship to other plans.** Sibling of the done daily-cost-budget plan (done ${d2}) — never counted.

### Wrapped heading entry (planned 2026-09-02, done
${d2})

Body.

- Compressed epitaph (planned 2026-08-25, done ${d3}; commit abc1234)
- No date epitaph (planned 2026-08-20; commit def5678)
- Out-of-window epitaph (planned 2026-07-01, done ${dOld}; commit 9999999)`,
    },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Open",
      body: `### Still open (found by qa loop ${dayKey(at(1))})\n\nBody.`,
    },
    {
      heading: "## Fixed",
      body: `### Full fixed entry (found by bugfix loop 2026-09-05, fixed ${d2})

**Symptom:** Body with a repro bullet that carries no date.

- repro step one

- Closed variant (reported 2026-08-30, closed ${d1}; commit abc)
- Resolved variant (found by human log analysis 2026-09-04, resolved ${d3}; commit def)
- Old epitaph (reported 2026-07-01, fixed ${dOld}; commit 8888888)`,
    },
  ]);

  const data = collectReport(root, 5);
  const byDate = new Map(data.series.map((d) => [d.date, d]));

  assert.equal(byDate.get(d1)?.featuresDone, 1); // full heading
  assert.equal(byDate.get(d2)?.featuresDone, 1); // wrapped heading — the body's "done" prose did not add one
  assert.equal(byDate.get(d3)?.featuresDone, 1); // compressed epitaph only (the body mention of d3 did not count)
  assert.equal(byDate.get(dOld)?.featuresDone ?? 0, 0);

  assert.equal(byDate.get(d1)?.bugsFixed, 1); // closed variant
  assert.equal(byDate.get(d2)?.bugsFixed, 1); // full heading (fixed)
  assert.equal(byDate.get(d3)?.bugsFixed, 1); // resolved variant
  assert.equal(data.totals.featuresDone, 3);
  assert.equal(data.totals.bugsFixed, 3);
});

test("collectReport folds finished entries' filing-to-done lags into each day's median, team-only", () => {
  const root = tmpdir();
  const d1 = dayKey(at(1)); // two lag-carrying completions land here
  const dNoLag = dayKey(at(2)); // its only completion has no filing stamp
  const dSolo = dayKey(at(0)); // its only completion carries a filing stamp
  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Done",
      // P1's filing at(5)→done d1 is 4 days; P2's filing at(3)→done d1 is 2 days; P3 closes
      // dNoLag with no filing stamp (still a featuresDone); P4's filing at(1)→dSolo is 1 day.
      body: `### P1 (planned ${dayKey(at(5))}; done ${d1})

### P2 (planned ${dayKey(at(3))}; done ${d1})

### P3 (done ${dNoLag})

### P4 (planned ${dayKey(at(1))}; done ${dSolo})`,
    },
  ]);
  const data = collectReport(root, 5);
  const byDate = new Map(data.series.map((x) => [x.date, x]));
  const day = byDate.get(d1)!;
  // P1's 4-day lag and P2's 2-day lag: the lower median is 2 (sorted [2, 4] → index 0).
  assert.equal(day.backlogLagMedianDays, 2);
  // P3 still counts toward featuresDone but, as the day's only completion with no filing
  // stamp, leaves that day's median unset.
  assert.equal(byDate.get(dNoLag)!.featuresDone, 1);
  assert.ok(!("backlogLagMedianDays" in byDate.get(dNoLag)!), "a no-filing completion leaves the day's median unset");
  // P4's sole completion gives the day its single 1-day lag.
  assert.equal(byDate.get(dSolo)!.backlogLagMedianDays, 1);
  // No other series day carries the field.
  for (const x of data.series) {
    if (x.date !== d1 && x.date !== dSolo) assert.ok(!("backlogLagMedianDays" in x));
  }
  // A role-scoped report attributes no lags: every day unset (a lag has no role).
  const scoped = collectReport(root, 5, "bugfix");
  for (const d of scoped.series) assert.ok(!("backlogLagMedianDays" in (d as object)));
});

test("collectReport tallies fixed bugs' Validation gap tags over the window, team-only", () => {
  const root = tmpdir();
  const d0 = dayKey(at(0));
  const d1 = dayKey(at(1));
  const dOld = dayKey(at(10)); // outside the 3-day window
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `### Tagged no-repro (found 2026-09-01, fixed ${d0})

- **Validation gap:** no-repro — the flake never reproduced.

### Tagged no-repro again (found 2026-09-02, fixed ${d1})

**Validation gap:** no-repro — also never reproduced.

### Tagged no-fake (found 2026-09-03, fixed ${d1})

**Validation gap:** no-fake — had to write a shim.

### Untagged in window (found 2026-09-04, fixed ${d1})

**Symptom:** no trace line here.

### Tagged none but out of window (found 2026-09-01, fixed ${dOld})

**Validation gap:** none — the existing suite confirmed it.`,
    },
  ]);

  const team = collectReport(root, 3, undefined);
  assert.deepEqual(team.totals.validationGapsByTag, { "no-repro": 2, "no-fake": 1 });

  // The per-day series carries each day's tags: day d0 recorded one no-repro, day d1
  // recorded a no-repro and a no-fake, the untagged and out-of-window entries reach no day,
  // and the third (untagged) day omits the field (zero-means-absent).
  const dayOf = (date: string) => team.series.find((d) => d.date === date);
  assert.deepEqual(dayOf(d0)?.validationGapsByTag, { "no-repro": 1 });
  assert.deepEqual(dayOf(d1)?.validationGapsByTag, { "no-repro": 1, "no-fake": 1 });
  for (const d of team.series) {
    if (d.date === d0 || d.date === d1) continue;
    assert.ok(!("validationGapsByTag" in (d as object)), "an untagged day omits the field");
  }
  assert.ok(!dayOf(dOld), "the out-of-window entry reaches no day");

  // Role scope drops the tally: a tag has no role — neither the window map nor any series day.
  const scoped = collectReport(root, 3, "bugfix");
  assert.ok(!("validationGapsByTag" in scoped.totals));
  for (const d of scoped.series) assert.ok(!("validationGapsByTag" in (d as object)));

  // A window whose only fixed bug is untagged omits the key (zero-means-absent).
  const root2 = tmpdir();
  writeBacklogFile(root2, "BUGS.md", [
    { heading: "## Fixed", body: `### Untagged only (found 2026-09-01, fixed ${d0})\n\n**Symptom:** nothing.` },
  ]);
  const untagged = collectReport(root2, 3, undefined);
  assert.ok(!("validationGapsByTag" in untagged.totals));
  for (const d of untagged.series) assert.ok(!("validationGapsByTag" in (d as object)));
});

// The per-day filing read folds the same entry detection as the completion read, so an
// entry's opened day (its `planned`/`reported`/`found by` stamp) drives these two fields
// — not its completion stamp, which only the done/fixed read consumes.
test("collectReport counts plans added and bugs filed from backlog filing stamps", () => {
  const root = tmpdir();
  const d1 = dayKey(at(4));
  const d2 = dayKey(at(3));
  const d3 = dayKey(at(2)); // the completion day of the done entries — never a filing day

  writeBacklogFile(root, "PLANS.md", [
    {
      heading: "## Planned",
      body: `### Open plan (planned ${d1})\n\nBody.`,
    },
    {
      heading: "## Done",
      body: `### Closed plan (planned ${d2}, done ${d3})`,
    },
  ]);
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Open",
      body: `### Open bug (found by qa loop ${d1})\n\nBody.`,
    },
    {
      heading: "## Fixed",
      body: `### Fixed bug (reported ${d2}, fixed ${d3})`,
    },
  ]);

  const data = collectReport(root, 5);
  const byDate = new Map(data.series.map((d) => [d.date, d]));

  assert.equal(byDate.get(d1)?.plansAdded, 1); // the open plan
  assert.equal(byDate.get(d2)?.plansAdded, 1); // the done plan's FILING day, not its d3 completion
  assert.equal(byDate.get(d3)?.plansAdded ?? 0, 0);
  assert.equal(byDate.get(d1)?.bugsFiled, 1); // the open bug
  assert.equal(byDate.get(d2)?.bugsFiled, 1); // the fixed bug's filing day
  assert.equal(byDate.get(d3)?.bugsFiled ?? 0, 0);
  assert.equal(data.totals.plansAdded, 2);
  assert.equal(data.totals.bugsFiled, 2);
});

test("a ### heading quoted in a fenced block inside a Fixed entry adds no phantom completion", () => {
  // An entry quoting a markdown template (or BUGS.md itself) must not count as completions of
  // its own: before the fix each fenced `### `/`- ` date line inflated the report's fixed count.
  const root = tmpdir();
  const d1 = dayKey(at(2));
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `### Real bug (found 2026-08-01, fixed ${d1})

Body prose.

\`\`\`md
## Fixed

### Quoted entry (fixed ${dayKey(at(1))})

- Quoted epitaph (fixed ${dayKey(at(0))}; commit abc)
\`\`\``,
    },
  ]);

  const data = collectReport(root, 5);
  assert.equal(data.totals.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d1)?.bugsFixed, 1);
});

test("a body bullet that mentions a completion date is not an entry; an epitaph's commit-bearing tail still is", () => {
  // A Fixed entry's body can carry a bulleted list whose items mention a sibling's completion
  // ("- same shape as the sibling bug (fixed 2026-09-24)") — those are body text, not entries,
  // and before the epitaph guard each one inflated the report's fixed count on the sibling's
  // day. An epitaph bullet keeps counting: its trailing parenthetical carries the date beside
  // its merge commit.
  const root = tmpdir();
  const d1 = dayKey(at(2));
  const d2 = dayKey(at(1));
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `### Real entry with a body list (found by bugfix loop ${d1}, fixed ${d1})

The sibling symptom was recorded twice before:

- a first false start (fixed ${d2})
- a second false start (fixed ${d2})

And a closing note.

- A real epitaph in the compressed style (found by telemetry loop ${d2}, fixed ${d2}; commit abc1234)`,
    },
  ]);

  const data = collectReport(root, 5);
  assert.equal(data.totals.bugsFixed, 2); // the entry's own day + the epitaph's day — not 5
  assert.equal(data.series.find((d) => d.date === d1)?.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d2)?.bugsFixed, 1); // the epitaph only
});

test("an epitaph whose trailing parenthetical quotes a nested parenthetical still counts; a body bullet with one still does not", () => {
  // The epitaph guard reads the trailing parenthetical to separate entries from body bullets.
  // The flat [^()] match could not span a nested group: "(…; commit abc (re-merged after
  // review fix))" matched only the innermost "(re-merged after review fix)", whose text
  // carries neither the date nor the commit reference, so the epitaph's completion date
  // vanished from the day report with no error. The nesting-aware backward scan keeps it.
  const root = tmpdir();
  const d1 = dayKey(at(2));
  const d2 = dayKey(at(1));
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `- Nested-paren epitaph (planned ${d1}, fixed ${d2}; commit abc1234 (re-landed after review fix))
- A body bullet after it (fixed ${d2})`,
    },
  ]);

  const data = collectReport(root, 5);
  assert.equal(data.totals.bugsFixed, 1); // the epitaph only — the body bullet still counts nowhere
  assert.equal(data.series.find((d) => d.date === d2)?.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d1)?.bugsFixed, 0); // zero-filled, not counted
});

test("a Fixed heading whose completion is recorded as re-merged counts on that date; an undated fixed mention counts nowhere", () => {
  // The bugfix prompt pins the completion DATE, not the verb: an entry whose first merge was
  // rejected in review is completed by the re-merge, and its epitaph says "re-merged <date>" —
  // the real BUGS.md entry this reproduces. Before the fix the collector's verb list
  // (fixed|closed|resolved) matched nothing in that heading and the day's bug count came up one
  // short, silently. A heading that mentions "was fixed" with no dated verb still counts
  // nowhere — the date must ride a completion verb.
  const root = tmpdir();
  const d1 = dayKey(at(2));
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `### The rebuild's compile spawn failing (found by telemetry loop ${d1}; decomposed when the sustained-pin half was fixed; the spawn-classification half re-landed ${d1} after a review objection was addressed)

Body prose.

### Never dated as completed (found by qa loop ${d1}; the fix was attempted but never finished)

Body prose.`,
    },
  ]);

  const data = collectReport(root, 5);
  assert.equal(data.totals.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d1)?.bugsFixed, 1);
});

test("a Fixed heading's completion date is its LAST dated verb; a sibling's earlier dated fix mention does not steal the day", () => {
  // Headings routinely mention siblings with their own dated verbs ("decomposed from the X bug
  // fixed <date>") before the entry's own completion record. The collector read the FIRST
  // verb+date match in the meta, so the sibling's date won and the entry was counted on the
  // wrong day — silently, whenever the sibling merged the day before. The completion record is
  // conventionally the meta's last dated verb (found-by and decomposition mentions precede it).
  const root = tmpdir();
  const d1 = dayKey(at(3));
  const d2 = dayKey(at(2));
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `### A real entry (found by qa loop ${d2}, decomposed from the sibling bug fixed ${d1}, fixed ${d2})

Body prose.`,
    },
  ]);

  const data = collectReport(root, 5);
  assert.equal(data.totals.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d2)?.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d1)?.bugsFixed, 0); // the sibling's day stays at zero
});

test("an epitaph bullet's completion date is the LAST dated verb in its trailing parenthetical; a sibling's earlier dated fix mention inside it does not steal the day", () => {
  // The heading branch takes the meta's LAST dated verb (the previous fix), but the bullet
  // branch matched the trailing parenthetical's FIRST verb+date — so a decomposition
  // cross-reference inside the epitaph ("decomposed from the sibling bug fixed <date>, fixed
  // <date>") put the entry on the sibling's day, silently, whenever the sibling merged first.
  // The convention is the same for both shapes: found-by and sibling mentions precede the
  // completion record, so the last dated verb is the completion.
  const root = tmpdir();
  const d1 = dayKey(at(3));
  const d2 = dayKey(at(2));
  writeBacklogFile(root, "BUGS.md", [
    {
      heading: "## Fixed",
      body: `- A real fix, cross-referencing its sibling inside the epitaph (decomposed from the sibling bug fixed ${d1}, fixed ${d2}; commit abc1234)`,
    },
  ]);

  const data = collectReport(root, 5);
  assert.equal(data.totals.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d2)?.bugsFixed, 1);
  assert.equal(data.series.find((d) => d.date === d1)?.bugsFixed, 0); // the sibling's day stays at zero
});

test("collectReport degrades to zeros when every source is missing", () => {
  const root = tmpdir(); // no .tumwater/, no PLANS.md, no BUGS.md
  const data = collectReport(root, 3);
  assert.equal(data.days, 3);
  assert.equal(data.from, dayKey(at(2)));
  assert.equal(data.to, dayKey(at(0)));
  for (const d of data.series) {
    assert.deepEqual(d.runsByRole, {});
    assert.deepEqual(d.costByRole, {});
    assert.equal(d.tokensOut + d.commits + d.costUsd + d.featuresDone + d.bugsFixed, 0);
  }
  assert.deepEqual(data.totals, {
    tokensOut: 0,
    runs: 0,
    commits: 0,
    commitsByRole: {},
    workCommits: 0,
    maintenanceCommits: 0,
    costUsd: 0,
    featuresDone: 0,
    bugsFixed: 0,
    mergeRuns: 0,
    mergeTokens: 0,
    mergeCostUsd: 0,
  });
});

// ---- report --since <duration> ----

test("collectReportSince totals a trailing window: cutoff filter, role split, and coverage proofs", (t) => {
  const root = tmpdir();
  pinDate(t); // ago() and the collector's Date.now() then read the same fixed instant
  writeEvents(root, [
    // Oldest: 7h ago — outside the 6h window (and older than the cutoff instant, so it proves
    // the retained log reaches back past the window start even when its local day matches the
    // cutoff's own day, the case a day-keyed read cannot decide).
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "run_end", run: 1, result: "no_change", tokens: 999 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(6.5 * HOUR), loop: "feature", type: "merged", commit: "old1234", summary: "outside" }), // retired-name-ok: legacy event field in a fixture
    // Inside the window: two runs and one commit.
    JSON.stringify({ ts: ago(HOUR), loop: "feature", type: "run_end", run: 2, result: "changed", tokens: 100, costUsd: 0.1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "bugfix", type: "run_end", run: 3, result: "no_change" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "merged", commit: "abc1234", summary: "inside" }), // retired-name-ok: legacy event field in a fixture
    // Future-dated: dropped, matching collectReport's day-map guard.
    JSON.stringify({ ts: Date.now() + HOUR, loop: "feature", type: "run_end", run: 4, result: "changed", tokens: 5000, costUsd: 9 }), // retired-name-ok: legacy event field in a fixture
    "this line is not json", // malformed lines are ignored
  ]);
  const data = collectReportSince(root, 6 * HOUR);

  assert.equal(data.sinceMs, 6 * HOUR);
  // With the clock pinned, the cutoff is exactly the pinned instant minus six hours — no
  // tolerance for the time the test itself takes to run.
  assert.equal(data.fromIso, new Date(PINNED_NOW - 6 * HOUR).toISOString());
  assert.equal(data.totals.runs, 2);
  assert.equal(data.totals.tokensOut, 100);
  assert.equal(data.totals.commits, 1);
  assert.ok(Math.abs(data.totals.costUsd - 0.1) < 1e-9);
  assert.deepEqual(data.runsByRole, { feature: 1, bugfix: 1 });
  assert.deepEqual(data.costByRole, { feature: 0.1 }, "zero-cost runs leave no cost key");
  assert.equal(data.coversFullWindow, true, "the log's oldest event predates the cutoff");
});

test("collectReportSince folds merge_done/merge_failed usage into the window totals", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: ago(2 * HOUR), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR), loop: "feature", type: "merge_done", commit: "abc1234", summary: "x", tokens: 45_200, costUsd: 0.84 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(30 * 60_000), loop: "docs", type: "merge_failed", summary: "conflict", tokens: 300, costUsd: 0.01 }), // retired-name-ok: legacy event field in a fixture
    // Outside the 6h window: must not count.
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "merge_done", commit: "old1234", summary: "old", tokens: 9_999, costUsd: 9 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReportSince(root, 6 * HOUR);
  assert.equal(data.totals.mergeRuns, 2);
  assert.equal(data.totals.mergeTokens, 45_500);
  assert.ok(Math.abs(data.totals.mergeCostUsd - 0.85) < 1e-9);
  // The surfaced totals include the merge share — the same events the daily budget
  // charges — so the report and the budget header agree.
  assert.equal(data.totals.tokensOut, 45_600);
  assert.ok(Math.abs(data.totals.costUsd - 0.95) < 1e-9);
  assert.equal(data.totals.runs, 1);
});

test("collectReportSince aggregation matches a same-seed collectReport slice", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 321, costUsd: 0.2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(5 * 60_000), loop: "bugfix", type: "run_end", run: 2, result: "no_change", tokens: 11 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(2 * 60_000), loop: "feature", type: "merged", commit: "abc1234", summary: "x" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const since = collectReportSince(root, HOUR);
  assert.equal(since.totals.runs, 2);
  assert.equal(since.totals.tokensOut, 332);
  assert.equal(since.totals.commits, 1);
  assert.ok(Math.abs(since.totals.costUsd - 0.2) < 1e-9);
  // The same seed through the day collector: its 2-day window contains every seeded event
  // whenever the test itself has not crossed local midnight in the last 10 minutes, so the
  // two collectors must agree on the four totals. (Around midnight the day collector's window
  // legitimately spans two days the since view does not — the hand-computed assertions above
  // carry the check on their own.)
  if (dayKey(ago(10 * 60_000)) === dayKey(Date.now())) {
    const day = collectReport(root, 2);
    assert.equal(day.totals.runs, since.totals.runs);
    assert.equal(day.totals.tokensOut, since.totals.tokensOut);
    assert.equal(day.totals.commits, since.totals.commits);
    assert.ok(Math.abs(day.totals.costUsd - since.totals.costUsd) < 1e-9);
  }
});

test("collectReportSince proves coverage on a same-day log start and notes a log born inside the window", () => {
  // The log's oldest event is 7h old and the cutoff is 6h ago: the two may share a local day
  // (the day-keyed read then cannot prove coverage by itself), yet the oldest event's ts
  // predates the cutoff — no rotation note may fire.
  const proven = tmpdir();
  writeEvents(proven, [
    JSON.stringify({ ts: ago(7 * HOUR), loop: "feature", type: "run_end", run: 1, result: "no_change" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(HOUR), loop: "feature", type: "run_end", run: 2, result: "no_change" }), // retired-name-ok: legacy event field in a fixture
  ]);
  assert.equal(collectReportSince(proven, 6 * HOUR).coversFullWindow, true);
  assert.ok(!renderSinceReportMarkdown(collectReportSince(proven, 6 * HOUR)).includes("rotated"));

  // A log born inside the window (a fresh install's first hour): the oldest retained event
  // lies inside the window with no proof older data was not rotated away — the report notes
  // the possible truncation instead of silently presenting a sparse window as complete.
  const truncated = tmpdir();
  writeEvents(truncated, [
    JSON.stringify({ ts: ago(30 * 60_000), loop: "feature", type: "run_end", run: 1, result: "no_change" }), // retired-name-ok: legacy event field in a fixture
  ]);
  const t = collectReportSince(truncated, 6 * HOUR);
  assert.equal(t.coversFullWindow, false);
  assert.match(renderSinceReportMarkdown(t), /the log's oldest retained event lies inside this window/);
});

test("collectReportSince rejects an out-of-range window and accepts the exact cap", () => {
  // The window length is the collector's contract with its callers (the CLI validates --since
  // before calling, but every future caller inherits this guard): zero, negative, and
  // past-the-cap windows are refused with the offending value named — never silently
  // truncated into a report that reads as complete.
  const root = tmpdir();
  assert.throws(() => collectReportSince(root, 0), /sinceMs must be between 1 and 7d \(got 0\)/);
  assert.throws(() => collectReportSince(root, -HOUR), /\(got -3600000\)/);
  // A non-finite length is outside the range too, and would slip past both comparisons
  // (`NaN <= 0` and `NaN > MAX` are false): the guard tests finiteness first.
  assert.throws(() => collectReportSince(root, Number.NaN), /\(got NaN\)/);
  assert.throws(() => collectReportSince(root, Number.POSITIVE_INFINITY), /\(got Infinity\)/);
  assert.throws(
    () => collectReportSince(root, REPORT_SINCE_MAX_MS + 1),
    new RegExp(`\\(got ${REPORT_SINCE_MAX_MS + 1}\\)`),
  );
  // The cap itself is a valid window — exactly 7 days ends the legal range (an empty log,
  // so zero totals fall out of the same call).
  const data = collectReportSince(root, REPORT_SINCE_MAX_MS);
  assert.equal(data.sinceMs, REPORT_SINCE_MAX_MS);
  assert.equal(data.totals.runs, 0);
});

test("collectReportSince treats an empty or missing event log as fully covered, not truncated", () => {
  const empty = tmpdir(); // No events.jsonl at all — a fresh directory.
  const data = collectReportSince(empty, 6 * HOUR);
  assert.deepEqual(data.totals, {
    tokensOut: 0,
    runs: 0,
    commits: 0,
    costUsd: 0,
    mergeRuns: 0,
    mergeTokens: 0,
    mergeCostUsd: 0,
  });
  assert.deepEqual(data.runsByRole, {});
  assert.deepEqual(data.costByRole, {});
  assert.equal(data.coversFullWindow, true, "nothing was ever logged, so nothing rotated away");
  const out = renderSinceReportMarkdown(data);
  assert.ok(!out.includes("rotated"), "a missing log must not claim events rotated out");
  assert.match(out, /backlog tallies \(features done \/ bugs fixed \/ plans added \/ bugs filed\) need the day report/);
});

test("collectReport scopes the day series and totals to one role, leaving team cells off", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 100, costUsd: 0.2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "merged", commit: "abc1234" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "clean", type: "merged", commit: "def5678" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "merge_done", commit: "aaa", tokens: 40, costUsd: 0.4 }), // retired-name-ok: legacy event field in a fixture
  ]);
  writeBacklogFile(root, "PLANS.md", [{ heading: "## Done", body: `- A (done ${dayKey(at(0))}; commit 1)` }]);
  writeBacklogFile(root, "BUGS.md", [{ heading: "## Fixed", body: `- B (fixed ${dayKey(at(0))}; commit 2)` }]);

  const scoped = collectReport(root, 5, "feature");
  const today = scoped.series[scoped.series.length - 1];
  assert.equal(scoped.role, "feature");
  assert.equal(today?.tokensOut, 500, "only feature's run tokens; not bugfix's or the merge share");
  assert.deepEqual(today?.runsByRole, { feature: 1 });
  assert.deepEqual(today?.costByRole, { feature: 0.5 });
  assert.equal(today?.commits, 1);
  assert.deepEqual(today?.commitsByRole, { feature: 1 });
  assert.equal(today?.workCommits, 1);
  assert.equal(today?.maintenanceCommits, 0);
  assert.ok(Math.abs((today?.costUsd ?? -1) - 0.5) < 1e-9);
  assert.equal(today?.mergeRuns, undefined, "merge fields stay off the scoped series");
  assert.equal(today?.featuresDone, 0);
  assert.equal(today?.bugsFixed, 0);
  assert.equal(today?.plansAdded, undefined); // role scope leaves the filing tallies absent
  assert.equal(today?.bugsFiled, undefined);
  assert.equal(scoped.totals.tokensOut, 500);
  assert.equal(scoped.totals.runs, 1);
  assert.equal(scoped.totals.commits, 1);
  assert.ok(Math.abs(scoped.totals.costUsd - 0.5) < 1e-9);
  assert.equal(scoped.totals.featuresDone, 0);
  assert.equal(scoped.totals.bugsFixed, 0);
  assert.equal(scoped.totals.plansAdded, undefined);
  assert.equal(scoped.totals.bugsFiled, undefined);
  assert.equal(scoped.totals.mergeRuns, 0);

  // The same fixture without a role totals every role and reads the day-granular backlog tallies.
  const team = collectReport(root, 5);
  assert.equal(team.role, undefined);
  assert.equal(team.totals.tokensOut, 640); // 500 + 100 + the 40 merge tokens
  assert.equal(team.totals.runs, 2);
  assert.equal(team.totals.commits, 2);
  assert.ok(Math.abs(team.totals.costUsd - 1.1) < 1e-9);
  assert.equal(team.totals.featuresDone, 1);
  assert.equal(team.totals.bugsFixed, 1);
  assert.equal(team.totals.mergeRuns, 1);
});

test("collectReport scopes an instance id to its base role, aggregating its siblings' usage", () => {
  const root = tmpdir();
  // The day collector buckets by local calendar day while the --since collector drops
  // future-dated timestamps, so each anchor alone fails at one end of the clock: a bare
  // `ago(...)` lands in yesterday's bucket on a run just after midnight, and a bare `at(0)`
  // (noon) is future-dated before noon. The later of the two is always in today's bucket and
  // inside the HOUR window below — the case this fixture tests.
  const recent = (ms: number): number => Math.max(ago(ms), at(0, 0));
  writeEvents(root, [
    JSON.stringify({ ts: recent(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100, costUsd: 0.1 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: recent(9 * 60_000), loop: "feature-2", type: "run_end", run: 1, result: "changed", tokens: 300, costUsd: 0.3 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: recent(8 * 60_000), loop: "feature-2", type: "merged", commit: "abc1234" }), // retired-name-ok: legacy event field in a fixture
  ]);

  // The scope normalizes to the base role, so the instance's usage and its sibling's commits
  // both count — the same group the base-role cap reads (objection: exact-id vs base-role mix).
  const scoped = collectReport(root, 2, "feature-2");
  assert.equal(scoped.role, "feature");
  const today = scoped.series[scoped.series.length - 1];
  assert.equal(today?.tokensOut, 400);
  assert.deepEqual(today?.runsByRole, { feature: 2 });
  assert.ok(Math.abs((today?.costByRole.feature ?? -1) - 0.4) < 1e-9);
  assert.equal(today?.commits, 1);
  assert.deepEqual(today?.commitsByRole, { feature: 1 });
  assert.equal(scoped.totals.tokensOut, 400);
  assert.equal(scoped.totals.runs, 2);
  assert.equal(scoped.totals.commits, 1);
  assert.ok(Math.abs(scoped.totals.costUsd - 0.4) < 1e-9);

  const since = collectReportSince(root, HOUR, "feature-2");
  assert.equal(since.role, "feature");
  assert.equal(since.totals.tokensOut, 400);
  assert.equal(since.totals.runs, 2);
  assert.equal(since.totals.commits, 1);
  assert.ok(Math.abs(since.totals.costUsd - 0.4) < 1e-9);
  assert.deepEqual(since.runsByRole, { feature: 2 });
  assert.ok(Math.abs((since.costByRole.feature ?? -1) - 0.4) < 1e-9);
});

test("collectReportSince scopes a trailing window to one role, excluding the merge share", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 500, costUsd: 0.5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(9 * 60_000), loop: "bugfix", type: "run_end", run: 2, result: "changed", tokens: 100, costUsd: 0.2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(8 * 60_000), loop: "feature", type: "merged", commit: "abc1234" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(7 * 60_000), loop: "clean", type: "merged", commit: "def5678" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(6 * 60_000), loop: "feature", type: "merge_done", commit: "aaa", tokens: 40, costUsd: 0.4 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const scoped = collectReportSince(root, HOUR, "feature");
  assert.equal(scoped.role, "feature");
  assert.deepEqual(scoped.totals, {
    tokensOut: 500,
    runs: 1,
    commits: 1,
    costUsd: 0.5,
    mergeRuns: 0,
    mergeTokens: 0,
    mergeCostUsd: 0,
  });
  assert.deepEqual(scoped.runsByRole, { feature: 1 });
  assert.deepEqual(scoped.costByRole, { feature: 0.5 });

  const team = collectReportSince(root, HOUR);
  assert.equal(team.role, undefined);
  assert.equal(team.totals.tokensOut, 640);
  assert.equal(team.totals.runs, 2);
  assert.equal(team.totals.commits, 2);
  assert.ok(Math.abs(team.totals.costUsd - 1.1) < 1e-9);
});

// The claude billing split (plans/agent-backends.md part 6a): a subscription run's cost is
// API-equivalent notional spend, summed on its own line and never in the budgeted totals.
test("subscription runs total as notional spend, never in the cost totals", () => {
  const root = tmpdir();
  const lines: string[] = [];
  for (let i = 0; i < 10; i++) {
    lines.push(
      JSON.stringify({
        ts: at(0),
        loop: "feature", // retired-name-ok: legacy event field in a fixture
        type: "run_end",
        run: i + 1,
        result: "changed",
        notionalCostUsd: 3,
        billing: "subscription",
      }),
    );
  }
  writeEvents(root, lines);

  const data = collectReport(root, 1);
  assert.equal(data.totals.notionalCostUsd, 30, "ten $3 subscription runs");
  assert.equal(data.totals.costUsd, 0, "against the cap");
  assert.equal(data.series[data.series.length - 1]?.notionalCostUsd, 30);
  assert.match(renderReportMarkdown(data), /claude subscription, API-equivalent: \$30\.00 estimated/);
});

test("collectReport carries notionalByRole per role id and narrows it for a role scope", () => {
  const root = tmpdir();
  const run = (loop: string, n: number) => // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop, type: "run_end", run: n, result: "changed", notionalCostUsd: 2, billing: "subscription" }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [run("feature", 1), run("feature-2", 2), run("plan", 3)]);
  const day = collectReport(root, 1).series[0];
  assert.deepEqual(day?.notionalByRole, { feature: 2, "feature-2": 2, plan: 2 });
  assert.deepEqual(collectReport(root, 1, "feature").series[0]?.notionalByRole, { feature: 4 });
  const empty = tmpdir();
  writeEvents(empty, [JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed" })]); // retired-name-ok: legacy event field in a fixture
  assert.equal("notionalByRole" in (collectReport(empty, 1).series[0] ?? {}), false);
});

// A subscription merge's API-equivalent spend joins the notional line, while only the real
// share reaches the budgeted cost totals (plans/agent-backends.md part 6a).
test("a subscription merge's spend is notional, never in the cost totals", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "merge_done", commit: "abc", tokens: 40, costUsd: 0.5, notionalCostUsd: 2 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const data = collectReport(root, 1);
  assert.equal(data.totals.costUsd, 0.5, "only the real share is budgeted");
  assert.equal(data.totals.mergeCostUsd, 0.5);
  assert.equal(data.totals.notionalCostUsd, 2);
  assert.equal(data.series[data.series.length - 1]?.costUsd, 0.5);
  assert.equal(data.series[data.series.length - 1]?.notionalCostUsd, 2);
  assert.match(renderReportMarkdown(data), /claude subscription, API-equivalent: \$2\.00 estimated/);
});

// A run_end's notional spend is keyed by its backend (its `agent`, plans/codex-backend.md
// part 3d/9), so a report over two subscription backends renders one labeled line each; when
// the window's spend decomposes fully into backends, no generic "claude" line remains.
test("collectReport carries notionalByBackend and names each backend on the notional line", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", notionalCostUsd: 3, agent: "claude", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "plan", type: "run_end", run: 2, result: "changed", notionalCostUsd: 2, agent: "codex", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const data = collectReport(root, 1);
  assert.equal(data.totals.notionalCostUsd, 5, "both runs are subscription spend");
  assert.deepEqual(data.totals.notionalByBackend, { claude: 3, codex: 2 });
  assert.deepEqual(data.series[0]?.notionalByBackend, { claude: 3, codex: 2 });
  const md = renderReportMarkdown(data);
  assert.match(md, /Claude subscription, API-equivalent: \$3\.00 estimated/);
  assert.match(md, /Codex subscription, API-equivalent: \$2\.00 estimated/);
  assert.ok(!md.includes("claude subscription, API-equivalent: $5.00"), "a fully-decomposed window names each backend, not a generic total");
});

// A legacy window event (billing subscription, no `agent`) attributes its notional to claude
// — the old default backend — and still renders the byte-identical generic line, because a
// single backend is not labeled apart.
test("notionalByBackend falls back to claude for a legacy subscription run_end", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", notionalCostUsd: 3, billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const data = collectReport(root, 1);
  assert.deepEqual(data.totals.notionalByBackend, { claude: 3 });
  assert.match(renderReportMarkdown(data), /claude subscription, API-equivalent: \$3\.00 estimated/);
});

// A codex-only subscription window is not mislabeled: a single, fully-attributed non-claude
// backend still names itself — the generic claude line is only for a claude account, an
// old-log window, or unattributed merge spend (plans/codex-backend.md part 3d/9).
test("a codex-only window names its own backend, not the generic claude line", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "plan", type: "run_end", run: 1, result: "changed", notionalCostUsd: 2, agent: "codex", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const data = collectReport(root, 1);
  assert.deepEqual(data.totals.notionalByBackend, { codex: 2 });
  const md = renderReportMarkdown(data);
  assert.match(md, /Codex subscription, API-equivalent: \$2\.00 estimated/);
  assert.ok(!md.includes("claude subscription"), "a codex-only window is not mislabeled claude");
});

// A subscription merge's notional spend is keyed by the backend that ran it (merge-slot.ts
// emits notionalByBackend on the event), so a codex merge's spend folds to codex and names
// codex on the notional line instead of the generic claude one (plans/codex-backend.md part 3d/9).
test("a codex subscription merge's notional is attributed to codex, not claude", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "merge_done", commit: "abc", tokens: 40, costUsd: 0.5, notionalCostUsd: 2, notionalByBackend: { codex: 2 } }), // retired-name-ok: legacy event field in a fixture
  ]);

  const data = collectReport(root, 1);
  assert.equal(data.totals.notionalCostUsd, 2);
  assert.deepEqual(data.totals.notionalByBackend, { codex: 2 });
  const md = renderReportMarkdown(data);
  assert.match(md, /Codex subscription, API-equivalent: \$2\.00 estimated/);
  assert.ok(!md.includes("claude subscription"), "a codex merge is not mislabeled claude");
});

// The per-day total and the per-backend sums accumulate in different orders, so a fully
// attributed window's float traces need not coincide exactly (`0.1`-style math leaves a
// ~1e-16 gap even for whole-cent repeats). The render compares them tolerantly, so that
// rounding noise does not collapse the labeled per-backend lines back to the generic one.
test("a fully-attributed window names each backend even when float rounding separates the sums", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", notionalCostUsd: 0.1, agent: "claude", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "plan", type: "run_end", run: 2, result: "changed", notionalCostUsd: 0.1, agent: "codex", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 3, result: "changed", notionalCostUsd: 0.1, agent: "claude", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(1), loop: "feature", type: "run_end", run: 4, result: "changed", notionalCostUsd: 0.1, agent: "claude", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(1), loop: "plan", type: "run_end", run: 5, result: "changed", notionalCostUsd: 0.1, agent: "codex", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(1), loop: "feature", type: "run_end", run: 6, result: "changed", notionalCostUsd: 0.2, agent: "claude", billing: "subscription" }), // retired-name-ok: legacy event field in a fixture
  ]);

  const data = collectReport(root, 2);
  const md = renderReportMarkdown(data);
  assert.match(md, /Claude subscription, API-equivalent: \$0\.50 estimated/);
  assert.match(md, /Codex subscription, API-equivalent: \$0\.20 estimated/);
});

// Role scoping carries a role's OWN notional spend (its run_end events), so `report --role`
// does not misreport a subscription role as $0; the merge slot's notional stays team-wide
// and omitted, exactly like its real cost (plans/agent-backends.md part 6a).
test("collectReport scopes notional spend to the role, like cost", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: at(0), loop: "feature", type: "run_end", run: 1, result: "changed", notionalCostUsd: 3 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(0), loop: "bugfix", type: "run_end", run: 1, result: "changed", notionalCostUsd: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const scoped = collectReport(root, 1, "feature");
  assert.equal(scoped.totals.notionalCostUsd, 3, "the feature loop's own notional spend");
  assert.equal(scoped.totals.costUsd, 0);
  assert.equal(scoped.series[scoped.series.length - 1]?.notionalCostUsd, 3);

  const team = collectReport(root, 1);
  assert.equal(team.totals.notionalCostUsd, 8, "the team report sums both roles");
});

test("collectReportSince scopes notional spend to the role, like cost", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: ago(10 * 60_000), loop: "feature", type: "run_end", run: 1, result: "changed", notionalCostUsd: 3 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: ago(9 * 60_000), loop: "bugfix", type: "run_end", run: 1, result: "changed", notionalCostUsd: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);

  const scoped = collectReportSince(root, HOUR, "feature");
  assert.equal(scoped.totals.notionalCostUsd, 3);
  assert.equal(scoped.totals.costUsd, 0);
});

test("collectReport and collectReportSince count image_reroute per role, zero meaning absent", () => {
  const root = tmpdir();
  const reroute = (ts: number, loop: string, preflight: boolean) => // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts, loop, type: "image_reroute", preflight }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    reroute(todayTs(), "feature", true),
    reroute(todayTs(), "feature", false),
    reroute(todayTs(), "qa", true),
    reroute(at(1), "feature-2", false),
    JSON.stringify({ ts: todayTs(), loop: "bugfix", type: "image_blind" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: at(2), loop: "feature", type: "run_end", run: 1, result: "no_change", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.ok(!("imageReroutesByRole" in (data.series[0] ?? {})), "a day with none carries no key");
  assert.deepEqual(data.series[1]?.imageReroutesByRole, { "feature-2": 1 }, "yesterday");
  assert.deepEqual(data.series[2]?.imageReroutesByRole, { feature: 2, qa: 1 }, "today; image_blind adds nothing");
  assert.match(renderReportMarkdown(data), /\*\*Image reroutes by role:\*\* feature — 2 · feature-2 — 1 · qa — 1/);

  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.imageReroutesByRole, { feature: 2, "feature-2": 1, qa: 1 });
  assert.match(renderSinceReportMarkdown(since), /\*\*Image reroutes by role:\*\* feature — 2 · feature-2 — 1 · qa — 1/);
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").imageReroutesByRole, { feature: 3 }, "feature-2 folds into feature");
  assert.match(renderReportMarkdown(collectReport(tmpdir(), 2)), /\*\*Image reroutes by role:\*\* -/);
});

test("collectReport gives each day the lower median of its passing full-suite checks, team scope only", () => {
  const root = tmpdir();
  const check = (status: string, scope: string, durationMs: number) =>
    JSON.stringify({ ts: at(0), loop: "lander", type: "build_check", status, scope, durationMs }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    check("passed", "merge", 60_000),
    check("passed", "batch", 120_000),
    check("passed", "baseline", 90_000),
    check("passed", "gate", 5_000), // a gate check can run a subset of the suite
    check("failed", "merge", 1_000),
  ]);
  const data = collectReport(root, 2);
  assert.equal(data.series[1]!.checkMedianMs, 90_000);
  assert.ok(!("checkMedianMs" in data.series[0]!));
  for (const d of collectReport(root, 2, "feature").series) assert.ok(!("checkMedianMs" in d));
});

test("collectReport counts each day's red full-suite merge checks, team scope only", () => {
  const root = tmpdir();
  const check = (status: string, scope: string) =>
    JSON.stringify({ ts: at(0), loop: "lander", type: "build_check", status, scope }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    check("failed", "merge"),
    check("failed", "batch"),
    check("failed", "baseline"),
    check("failed", "gate"), // a gate check can run a subset of the suite
    check("passed", "merge"),
  ]);
  const data = collectReport(root, 2);
  assert.equal(data.series[1]!.checkFailures, 3);
  assert.ok(!("checkFailures" in data.series[0]!));
  const passing = tmpdir();
  writeEvents(passing, [check("passed", "merge")]);
  assert.ok(!("checkFailures" in collectReport(passing, 2).series[1]!));
  for (const d of collectReport(root, 2, "feature").series) assert.ok(!("checkFailures" in d));
});

test("collectReport and collectReportSince carry heldByGateMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, source: "t", ...extra }); // retired-name-ok: legacy event field in a fixture
  const holdTs = todayTs();
  writeEvents(root, [
    ev(holdTs - 90 * 60_000, "budget_paused", {}),
    ev(holdTs - 30 * 60_000, "budget_resumed", {}),
  ]);
  const data = collectReport(root, 2);
  assert.equal(data.totals.heldByGateMs?.budget, 60 * 60_000, "the closed spell prices its 60 min");
  assert.ok(!("heldByGateMs" in collectReport(root, 2, "feature").totals), "a scoped day report omits the held-by-gates key");
  const since = collectReportSince(root, 2 * 24 * HOUR);
  assert.equal(since.totals.heldByGateMs?.budget, 60 * 60_000, "--since sums the closed spell over the window");
  assert.ok(!("heldByGateMs" in collectReportSince(root, 2 * 24 * HOUR, "feature").totals), "a scoped --since omits it");
});

test("collectReport prices a budget spell the fallback lifted", () => {
  // The day collector reads its gate trace from the fold's holdEvents, which keeps the
  // closer set report-holds.ts names: budget_fallback lifts a pause just as budget_resumed
  // does. Without it in that set the pause would run on to the resume, overcounting by the
  // fallback's slot.
  const root = tmpdir();
  const ev = (ts: number, type: string) =>
    JSON.stringify({ ts, loop: "feature", type, source: "t" }); // retired-name-ok: legacy event field in a fixture
  const holdTs = todayTs();
  writeEvents(root, [
    ev(holdTs - 90 * 60_000, "budget_paused"),
    ev(holdTs - 60 * 60_000, "budget_fallback"),
    ev(holdTs - 30 * 60_000, "budget_resumed"),
  ]);
  assert.equal(
    collectReport(root, 2).totals.heldByGateMs?.budget,
    30 * 60_000,
    "the fallback lifts the pause after its 30 min",
  );
});

test("collectReport and collectReportSince carry heldByRoleCapMs, scope-aware", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, source: "t", ...extra }); // retired-name-ok: legacy event field in a fixture
  // Yesterday 10:00–11:00 is one local day (a cap spell cannot cross midnight) and always
  // inside both the 2-day report and a 3-day --since window.
  const holdTs = at(1, 10);
  const liftedTs = at(1, 11);
  writeEvents(root, [
    ev(holdTs, "role_cap_paused", { role: "feature" }),
    ev(liftedTs, "role_cap_resumed", { role: "feature" }),
    ev(holdTs, "role_cap_paused", { role: "bugfix" }),
    ev(liftedTs, "role_cap_resumed", { role: "bugfix" }),
  ]);
  const data = collectReport(root, 2);
  assert.equal(data.totals.heldByRoleCapMs?.feature, 60 * 60_000, "the closed spell prices its 60 min");
  assert.equal(data.totals.heldByRoleCapMs?.bugfix, 60 * 60_000);
  const scoped = collectReport(root, 2, "bugfix");
  assert.ok(!("heldByRoleCapMs" in scoped.totals) || Object.keys(scoped.totals.heldByRoleCapMs ?? {}).every((r) => r === "bugfix"));
  assert.equal(scoped.totals.heldByRoleCapMs?.bugfix, 60 * 60_000);
  assert.ok(!("feature" in (scoped.totals.heldByRoleCapMs ?? {})), "a scoped day report narrows to the scoped role");
  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.equal(since.totals.heldByRoleCapMs?.feature, 60 * 60_000, "--since prices the closed spell");
  const scopedSince = collectReportSince(root, 3 * 24 * HOUR, "bugfix");
  assert.equal(scopedSince.totals.heldByRoleCapMs?.bugfix, 60 * 60_000);
  assert.ok(!("feature" in (scopedSince.totals.heldByRoleCapMs ?? {})));
});

test("collectReport and collectReportSince omit heldByRoleCapMs when no role was held", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  assert.ok(!("heldByRoleCapMs" in collectReport(root, 2).totals), "a hold-free day report carries no heldByRoleCapMs key");
  assert.ok(!("heldByRoleCapMs" in collectReportSince(root, 2 * 24 * HOUR).totals), "a hold-free --since window carries none");
});

test("collectReport and collectReportSince omit heldByGateMs when no gate held", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  assert.ok(!("heldByGateMs" in collectReport(root, 2).totals), "a hold-free day report carries no heldByGateMs key");
  assert.ok(!("heldByGateMs" in collectReportSince(root, 2 * 24 * HOUR).totals), "a hold-free --since window carries none");
});

test("collectReport and collectReportSince carry heldByProviderMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, source: "t", ...extra }); // retired-name-ok: legacy event field in a fixture
  const holdTs = todayTs();
  writeEvents(root, [
    ev(holdTs - 90 * 60_000, "rate_limit_hold", { provider: "deepinfra" }),
    ev(holdTs - 30 * 60_000, "rate_limit_resumed", { provider: "deepinfra" }),
  ]);
  const data = collectReport(root, 2);
  assert.equal(data.totals.heldByProviderMs?.deepinfra, 60 * 60_000, "the closed spell prices its 60 min");
  assert.ok(
    !("heldByProviderMs" in collectReport(root, 2, "feature").totals),
    "a scoped day report omits the held-by-provider key",
  );
  const since = collectReportSince(root, 2 * 24 * HOUR);
  assert.equal(since.totals.heldByProviderMs?.deepinfra, 60 * 60_000, "--since sums the closed spell over the window");
  assert.ok(
    !("heldByProviderMs" in collectReportSince(root, 2 * 24 * HOUR, "feature").totals),
    "a scoped --since omits it",
  );
});

test("collectReport and collectReportSince omit heldByProviderMs when no provider held", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 10 }), // retired-name-ok: legacy event field in a fixture
  ]);
  assert.ok(
    !("heldByProviderMs" in collectReport(root, 2).totals),
    "a hold-free day report carries no heldByProviderMs key",
  );
  assert.ok(
    !("heldByProviderMs" in collectReportSince(root, 2 * 24 * HOUR).totals),
    "a hold-free --since window carries none",
  );
});

test("collectReport gives each day main's red wall-clock from a main_red_hold closed by a passing main_check, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, sha: "abc123", ...extra }); // retired-name-ok: legacy event field in a fixture
  const holdTs = at(1); // yesterday noon
  writeEvents(root, [
    ev(holdTs, "main_red_hold", {}),
    ev(holdTs + 40 * 60_000, "main_check", { status: "passed", durationMs: 2000 }),
  ]);
  const data = collectReport(root, 2);
  assert.equal(data.series[0]!.mainRedMs, 40 * 60_000, "the closed hold prices its 40 min on its day");
  assert.ok(!("mainRedMs" in data.series[1]!), "a day with no red has none");
  for (const d of collectReport(root, 2, "feature").series) assert.ok(!("mainRedMs" in d));
  const since = collectReportSince(root, 2 * 24 * HOUR);
  assert.equal(since.mainRedMs, 40 * 60_000, "--since sums the closed spell over the window");
  assert.equal(collectReportSince(root, 2 * 24 * HOUR, "feature").mainRedMs, 0, "a scoped --since window carries 0");
});

test("collectReport gives each day the lower median of its merge_done queuedMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "merge_done", { queuedMs: 60_000 }),
    ev(at(0), "merge_done", { queuedMs: 300_000 }),
    ev(at(0), "merge_done", { queuedMs: 120_000 }),
    ev(at(0), "merge_done", {}), // logged before queuedMs existed: skipped, not counted as zero
    ev(at(0), "merge_failed", { queuedMs: 9_000_000 }), // a failed merge's wait is not a merge wait
    ev(at(2), "merge_failed", { queuedMs: 5_000 }),
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.mergeWaitMedianMs, 120_000);
  assert.ok(!("mergeWaitMedianMs" in data.series[1]!));
  assert.ok(!("mergeWaitMedianMs" in data.series[0]!), "a day with only a merge_failed has none");
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("mergeWaitMedianMs" in d));
});

test("collectReport gives each day the lower median of its merge_done durationMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "merge_done", { queuedMs: 60_000, durationMs: 60_000 }),
    ev(at(0), "merge_done", { queuedMs: 300_000, durationMs: 240_000 }),
    ev(at(0), "merge_done", { queuedMs: 120_000, durationMs: 120_000 }),
    ev(at(0), "merge_done", { queuedMs: 5_000 }), // logged before durationMs existed: skipped, not counted as zero
    ev(at(0), "merge_failed", { queuedMs: 9_000_000, durationMs: 9_000_000 }), // a failed merge's duration is not a slot duration
    ev(at(2), "merge_done", { queuedMs: 5_000, durationMs: 0 }), // a 0 duration contributes nothing
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.mergeSlotMedianMs, 120_000);
  assert.ok(!("mergeSlotMedianMs" in data.series[1]!), "a day with only non-qualifying merges has none");
  assert.ok(!("mergeSlotMedianMs" in data.series[0]!), "a day with only a merge_failed has none");
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("mergeSlotMedianMs" in d));
});

test("collectReport gives each day the lower median of its run_end durationMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "run_end", { durationMs: 10_000 }),
    ev(at(0), "run_end", { durationMs: 20_000 }),
    ev(at(0), "run_end", { durationMs: 30_000 }),
    ev(at(0), "merge_done", { queuedMs: 0, durationMs: 9_000_000 }), // a merge's duration is not a run duration
    ev(at(2), "run_end", {}), // logged before durationMs existed: skipped, not counted as zero
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.runMedianMs, 20_000);
  assert.ok(!("runMedianMs" in data.series[1]!), "a day with no run_end has none");
  assert.ok(!("runMedianMs" in data.series[0]!), "a day with only a duration-less run_end has none");
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("runMedianMs" in d));
});

test("collectReport gives each day the lower median of its provider_wait waitedMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "provider_wait", { waitedMs: 40_000 }),
    ev(at(0), "provider_wait", { waitedMs: 200_000 }),
    ev(at(0), "provider_wait", {}), // logged before waitedMs existed: skipped, not counted as zero
    ev(at(1), "provider_wait", { waitedMs: 0 }), // a zero wait is not a provider-slot wait
    ev(at(2), "merge_done", { queuedMs: 5_000 }), // a merge wait is not a provider wait
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.providerWaitMedianMs, 40_000);
  assert.ok(!("providerWaitMedianMs" in data.series[1]!), "a day whose only wait is 0 ms has none");
  assert.ok(!("providerWaitMedianMs" in data.series[0]!), "a day with no provider_wait has none");
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("providerWaitMedianMs" in d));
});

test("collectReport gives each day the lower median of its slot_wait waitedMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "slot_wait", { waitedMs: 40_000 }),
    ev(at(0), "slot_wait", { waitedMs: 200_000 }),
    ev(at(1), "slot_wait", {}), // logged before waitedMs existed: skipped, not counted as zero
    ev(at(1), "slot_wait", { waitedMs: 0 }), // a zero wait is not a workspace-slot wait
    ev(at(2), "provider_wait", { waitedMs: 50_000 }), // a provider wait is not a workspace wait
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.slotWaitMedianMs, 40_000);
  assert.ok(!("slotWaitMedianMs" in data.series[1]!), "a day whose only wait is 0 ms has none");
  assert.ok(!("slotWaitMedianMs" in data.series[0]!), "a day with only a provider_wait has none");
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("slotWaitMedianMs" in d));
});

test("collectReport gives each day the lower median of its check_wait waitedMs, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "check_wait", { waitedMs: 40_000 }),
    ev(at(0), "check_wait", { waitedMs: 200_000 }),
    ev(at(1), "check_wait", {}), // no waitedMs: skipped, not counted as zero
    ev(at(1), "check_wait", { waitedMs: 0 }), // a zero wait is not a check-slot wait
    ev(at(2), "slot_wait", { waitedMs: 50_000 }), // a workspace wait is not a check wait
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.checkWaitMedianMs, 40_000);
  assert.ok(!("checkWaitMedianMs" in data.series[1]!), "a day whose only waits are 0 ms or unmeasured has none");
  assert.ok(!("checkWaitMedianMs" in data.series[0]!), "a day with only a slot_wait has none");
  assert.ok(!("slotWaitMedianMs" in data.series[2]!), "a check_wait does not feed the slot-wait median");
  assert.equal(data.series[0]!.slotWaitMedianMs, 50_000);
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("checkWaitMedianMs" in d));
});

test("collectReport gives each day the lower median of its reviewer-run durations, team scope only", () => {
  const root = tmpdir();
  const ev = (ts: number, type: string, extra: Record<string, unknown>) =>
    JSON.stringify({ ts, loop: "feature", type, summary: "x", ...extra }); // retired-name-ok: legacy event field in a fixture
  writeEvents(root, [
    ev(at(0), "review_verdict", { durationMs: 2 * 60_000 }),
    ev(at(0), "review_verdict", { durationMs: 4 * 60_000 }),
    ev(at(0), "review_verdict", { durationMs: 6 * 60_000 }),
    ev(at(0), "review_rejected", { durationMs: 5 * 60_000 }), // a rejection that ran joins the median
    ev(at(1), "review_rejected", {}), // duration-less rejection: no reviewer actually ran
    ev(at(1), "review_failed", { durationMs: 60_000 }), // failed review: no verdict, stays out
  ]);
  const data = collectReport(root, 3);
  assert.equal(data.series[2]!.reviewMedianMs, 240_000);
  assert.ok(!("reviewMedianMs" in data.series[1]!), "a day with only a duration-less rejection and a review_failed has none");
  assert.ok(!("reviewMedianMs" in data.series[0]!), "a review-free day has none");
  for (const d of collectReport(root, 3, "feature").series) assert.ok(!("reviewMedianMs" in d));
});

test("collectReport and collectReportSince tally run_start per model, zero meaning absent, team scope only", () => {
  const start = (ts: number, run: number, model?: string) =>
    JSON.stringify({ ts, loop: "feature", type: "run_start", run, ...(model === undefined ? {} : { model }) }); // retired-name-ok: legacy event field in a fixture
  const end = (ts: number, run: number, tokens: number, costUsd = 0, notionalCostUsd = 0, result = "changed") =>
    JSON.stringify({ ts, loop: "feature", type: "run_end", run, result, tokens, costUsd, notionalCostUsd }); // retired-name-ok: legacy event field in a fixture
  const root = tmpdir();
  writeEvents(root, [
    start(todayTs(), 1, "acme/m1"),
    start(todayTs(), 2, "acme/m2"),
    start(todayTs(), 3, "acme/m1"),
    start(todayTs(), 4), // no configured model: contributes no key
    end(todayTs(), 1, 100, 0.75),
    end(todayTs(), 2, 40, 0.5, 2, "error"),
    end(todayTs(), 4, 0, 0, 0, "error"), // model-less start: its error counts in the role, in no model map
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(data.series[2]?.runsByModel, { "acme/m1": 2, "acme/m2": 1 }, "counts modelled starts, skips the model-less one");
  assert.ok(!("runsByModel" in (data.series[0] ?? {})), "a day with no modelled start omits the field");
  // Each run_end's tokens are attributed to the model its run_start named.
  assert.deepEqual(data.series[2]?.tokensByModel, { "acme/m1": 100, "acme/m2": 40 }, "each run's tokens pair with its own start's model");
  assert.ok(!("tokensByModel" in (data.series[0] ?? {})), "a day with no model tokens omits the field");
  assert.deepEqual(data.series[2]?.tokensByRole, { feature: 140 }, "both runs still count in Tokens by role");
  // The spend twins: each run_end's real and notional spend pairs with its own start's model.
  assert.deepEqual(data.series[2]?.costByModel, { "acme/m1": 0.75, "acme/m2": 0.5 }, "each run's cost pairs with its own start's model");
  assert.deepEqual(data.series[2]?.notionalByModel, { "acme/m2": 2 }, "the notional spend pairs with its own start's model");
  assert.ok(!("costByModel" in (data.series[0] ?? {})), "a day with no modelled spend omits the field");
  assert.deepEqual(data.series[2]?.costByRole, { feature: 1.25 }, "the spend still counts in Cost by role");

  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.runsByModel, { "acme/m1": 2, "acme/m2": 1 }, "--since carries the same runs map");
  assert.deepEqual(since.tokensByModel, { "acme/m1": 100, "acme/m2": 40 }, "--since carries the token map");
  assert.deepEqual(since.costByModel, { "acme/m1": 0.75, "acme/m2": 0.5 }, "--since carries the cost map");
  assert.deepEqual(since.notionalByModel, { "acme/m2": 2 }, "--since carries the notional map");
  assert.deepEqual(since.failedRunsByModel, { "acme/m2": 1 }, "--since carries the failed-runs map");
  assert.match(renderSinceReportMarkdown(since), /\*\*Failed runs by model:\*\* acme\/m2 — 1/);
  assert.equal(since.totals.tokensOut, 140, "totals unchanged");
  assert.equal(since.totals.costUsd, 1.25, "the window's totals still sum all the spend");
  assert.equal(since.totals.failedRuns, 2, "the --since totals carry the window's failed-run count");
  assert.equal(data.totals.failedRuns, 2, "the day totals carry the same count");
  // Renders name the tallies, count desc then name asc, team report only.
  assert.match(renderReportMarkdown(data), /\*\*Runs by model:\*\* acme\/m1 — 2 · acme\/m2 — 1/);
  assert.match(renderReportMarkdown(data), /\*\*Tokens by model:\*\* acme\/m1 — 100 · acme\/m2 — 40/);
  assert.match(renderReportMarkdown(data), /\*\*Cost by model:\*\* acme\/m1 — \$0\.75 · acme\/m2 — \$0\.50/);
  assert.match(renderReportMarkdown(data), /\*\*Estimated by model:\*\* acme\/m2 — \$2\.00/);
  assert.deepEqual(data.series[2]?.failedRunsByModel, { "acme/m2": 1 }, "the modelled error run attributes to its start's model");
  assert.match(renderReportMarkdown(data), /\*\*Failed runs by model:\*\* acme\/m2 — 1/);
  const runsModelIdx = renderReportMarkdown(data).indexOf("**Runs by model:**");
  const failedModelIdx = renderReportMarkdown(data).indexOf("**Failed runs by model:**");
  assert.ok(runsModelIdx !== -1 && failedModelIdx > runsModelIdx, "Failed runs by model renders after Runs by model");
  assert.match(renderSinceReportMarkdown(since), /\*\*Runs by model:\*\* acme\/m1 — 2 · acme\/m2 — 1/);
  assert.match(renderSinceReportMarkdown(since), /\*\*Tokens by model:\*\* acme\/m1 — 100 · acme\/m2 — 40/);
  assert.match(renderSinceReportMarkdown(since), /\*\*Cost by model:\*\* acme\/m1 — \$0\.75 · acme\/m2 — \$0\.50/);
  assert.match(renderSinceReportMarkdown(since), /\*\*Estimated by model:\*\* acme\/m2 — \$2\.00/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Runs by model:/, "a scoped day report omits Runs by model");
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Tokens by model:/, "a scoped day report omits Tokens by model");
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Cost by model:/, "a scoped day report omits Cost by model");
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Estimated by model:/, "a scoped day report omits Estimated by model");
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Failed runs by model:/, "a scoped day report omits Failed runs by model");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Runs by model:/, "a scoped --since report omits Runs by model");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Tokens by model:/, "scoped --since omits it");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Cost by model:/, "scoped --since omits Cost by model");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Estimated by model:/, "scoped --since omits Estimated by model");

  // Team-only: a model is not a role, so a role-scoped report carries none of the model maps.
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").runsByModel, {}, "scoped window carries an empty runs map");
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").tokensByModel, {}, "scoped window carries an empty tokens map");
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").costByModel, {}, "scoped window carries an empty cost map");
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").notionalByModel, {}, "scoped window carries an empty notional map");
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").failedRunsByModel, {}, "scoped window carries an empty failed-runs map");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Failed runs by model:/, "scoped --since omits Failed runs by model");
  const scoped = collectReport(root, 3, "feature");
  assert.ok(!("runsByModel" in (scoped.series[2] ?? {})), "scoped day omits the runs field");
  assert.ok(!("tokensByModel" in (scoped.series[2] ?? {})), "scoped day omits the tokens field");
  assert.ok(!("costByModel" in (scoped.series[2] ?? {})), "scoped day omits the cost field");
  assert.ok(!("notionalByModel" in (scoped.series[2] ?? {})), "scoped day omits the notional field");

  // A log with no modelled start: the team day omits the fields and --since returns empty maps.
  const plain = tmpdir();
  writeEvents(plain, [start(todayTs(), 1), end(todayTs(), 1, 7, 3, 1)]);
  assert.ok(!("runsByModel" in collectReport(plain, 2).series[0]!), "a model-less team day omits the runs field");
  assert.ok(!("tokensByModel" in collectReport(plain, 2).series[0]!), "a model-less team day omits the tokens field");
  assert.ok(!("costByModel" in collectReport(plain, 2).series[0]!), "a model-less team day omits the cost field");
  assert.ok(!("notionalByModel" in collectReport(plain, 2).series[0]!), "a model-less team day omits the notional field");
  assert.deepEqual(collectReport(plain, 2).series[1]?.costByRole, { feature: 3 }, "the spend still counts in Cost by role");
  assert.deepEqual(collectReportSince(plain, 2 * 24 * HOUR).runsByModel, {});
  assert.deepEqual(collectReportSince(plain, 2 * 24 * HOUR).tokensByModel, {});
  assert.deepEqual(collectReportSince(plain, 2 * 24 * HOUR).costByModel, {});
  assert.deepEqual(collectReportSince(plain, 2 * 24 * HOUR).notionalByModel, {});
  assert.deepEqual(collectReportSince(plain, 2 * 24 * HOUR).failedRunsByModel, {});
  assert.ok(!("failedRunsByModel" in collectReport(plain, 2).series[1]!), "a model-less team day omits the failed-runs field");
  assert.equal(collectReportSince(plain, 2 * 24 * HOUR).totals.costUsd, 3, "the spend still counts in the totals");
  // Zero-means-absent at the render: no modelled start prints none of the model lines.
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*Runs by model:/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*Tokens by model:/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*Cost by model:/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*Estimated by model:/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*Failed runs by model:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*Failed runs by model:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*Runs by model:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*Tokens by model:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*Cost by model:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*Estimated by model:/);
});

test("a model whose runs all reported zero tokens leaves no entry and no Tokens by model line", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 0 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 2);
  assert.deepEqual(data.series[1]?.runsByModel, { "acme/m1": 1 }, "the start still counts");
  assert.ok(!("tokensByModel" in (data.series[1] ?? {})), "zero tokens leaves no entry");
  const since = collectReportSince(root, 2 * 24 * HOUR);
  assert.deepEqual(since.tokensByModel, {}, "--since carries an empty map");
  assert.doesNotMatch(renderReportMarkdown(data), /\*\*Tokens by model:/);
  assert.doesNotMatch(renderSinceReportMarkdown(since), /\*\*Tokens by model:/);
});

test("a modelled zero-token run prints Runs by model while Tokens by model stays silent, day and --since", () => {
  // The model lines gate independently: "Runs by model" keys off runsByModel — one tally per
  // run_start that named a model, whatever the run later reported — while "Tokens by model"
  // keys off tokensByModel, and zero tokens leaves no entry (report-usage-fold.ts's
  // tokens > 0 gate). The all-empty and all-present tests cannot see a gate coupled to the
  // wrong map; this window — a modelled run reporting zero tokens — fails only on that.
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 0 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const dayMd = renderReportMarkdown(collectReport(root, 2));
  const sinceMd = renderSinceReportMarkdown(collectReportSince(root, 2 * 24 * HOUR));
  // Non-vacuity: both surfaces folded the run — the always-printed role line carries it.
  assert.match(dayMd, /\*\*Runs by role:\*\* feature — 1/, "the day folded the run");
  assert.match(sinceMd, /\*\*Runs by role:\*\* feature — 1/, "the window folded the run");
  // The runs line prints off runsByModel alone, even with no tokens behind it ...
  assert.match(dayMd, /\*\*Runs by model:\*\* acme\/m1 — 1/, "the day prints Runs by model for the modelled start");
  assert.match(sinceMd, /\*\*Runs by model:\*\* acme\/m1 — 1/, "the window prints the same line");
  // ... while the tokens line stays silent: the zero-token run left no tokensByModel entry.
  assert.doesNotMatch(dayMd, /\*\*Tokens by model:/, "zero tokens prints no Tokens by model line");
  assert.doesNotMatch(sinceMd, /\*\*Tokens by model:/, "the window prints no Tokens by model line either");
});

test("a modelled run that spent nothing prints Tokens by model while Cost and Estimated by model stay silent, day and --since", () => {
  // The spend twins gate independently of the token twin: "Tokens by model" keys off
  // tokensByModel (tokens > 0), while "Cost by model" and "Estimated by model" key off
  // costByModel and notionalByModel, and zero spend leaves no entry (report-usage-fold.ts's
  // costUsd !== 0 / notionalCostUsd !== 0 gates). The all-present test cannot see a spend line
  // coupled to the tokens map; this window — a modelled run reporting tokens at zero spend —
  // fails only on that.
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 120, costUsd: 0, notionalCostUsd: 0 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 2);
  assert.deepEqual(data.series[1]?.tokensByModel, { "acme/m1": 120 }, "the run's tokens pair with its start's model");
  assert.ok(!("costByModel" in (data.series[1] ?? {})), "zero real spend leaves no costByModel entry");
  assert.ok(!("notionalByModel" in (data.series[1] ?? {})), "zero notional spend leaves no notionalByModel entry");
  const since = collectReportSince(root, 2 * 24 * HOUR);
  assert.deepEqual(since.tokensByModel, { "acme/m1": 120 }, "--since carries the token map");
  assert.deepEqual(since.costByModel, {}, "--since carries an empty cost map");
  assert.deepEqual(since.notionalByModel, {}, "--since carries an empty notional map");
  const dayMd = renderReportMarkdown(data);
  const sinceMd = renderSinceReportMarkdown(since);
  // Non-vacuity: both surfaces folded the run — the always-printed role lines carry it.
  assert.match(dayMd, /\*\*Runs by role:\*\* feature — 1/, "the day folded the run");
  assert.match(dayMd, /\*\*Tokens by role:\*\* feature — 120/, "the day folded its tokens");
  assert.match(sinceMd, /\*\*Tokens by role:\*\* feature — 120/, "the window folded its tokens");
  // The tokens line prints off tokensByModel alone, even with no spend behind it ...
  assert.match(dayMd, /\*\*Tokens by model:\*\* acme\/m1 — 120/, "the day prints Tokens by model for the modelled run");
  assert.match(sinceMd, /\*\*Tokens by model:\*\* acme\/m1 — 120/, "the window prints the same line");
  // ... while both spend lines stay silent: zero spend left no costByModel/notionalByModel entry.
  assert.doesNotMatch(dayMd, /\*\*Cost by model:/, "zero spend prints no Cost by model line");
  assert.doesNotMatch(dayMd, /\*\*Estimated by model:/, "zero notional spend prints no Estimated by model line");
  assert.doesNotMatch(sinceMd, /\*\*Cost by model:/, "the window prints no Cost by model line either");
  assert.doesNotMatch(sinceMd, /\*\*Estimated by model:/, "the window prints no Estimated by model line either");
});

test("a run whose start names no model still counts in Tokens by role and window totals, with no model entry", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1 }), // retired-name-ok: legacy event field in a fixture (no model)
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 55 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 2);
  const day = data.series[1]!;
  assert.equal(day.tokensOut, 55, "the run counts in the day total");
  assert.deepEqual(day.tokensByRole, { feature: 55 }, "the run counts in Tokens by role");
  assert.ok(!("tokensByModel" in day), "no model entry");
  assert.deepEqual(collectReportSince(root, 2 * 24 * HOUR).tokensByModel, {}, "--since map is empty");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 2 * 24 * HOUR)), /\*\*Tokens by model:/);
});

test("a later model-less start for a reused run number does not inherit the earlier model's tokens", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 100 }), // retired-name-ok: legacy event field in a fixture
    // reset-counters reuses run 1; this start names no model, so its run contributes no
    // model entry even though the earlier run 1 was on acme/m1.
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1 }), // retired-name-ok: legacy event field in a fixture (no model)
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 40 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const day = collectReport(root, 2).series[1]!;
  assert.deepEqual(day.runsByModel, { "acme/m1": 1 }, "the model-carrying start still counts");
  assert.deepEqual(day.tokensByModel, { "acme/m1": 100 }, "only the modelled run's tokens pair");
  assert.deepEqual(day.tokensByRole, { feature: 140 }, "both runs still count by role");
  assert.deepEqual(collectReportSince(root, 2 * 24 * HOUR).tokensByModel, { "acme/m1": 100 }, "--since drops the stale pairing too");
});

test("collectReport and collectReportSince tally merge_failed by reason, zero meaning absent, team scope only", () => {
  const failed = (ts: number, result?: string) =>
    JSON.stringify({ ts, loop: "feature", type: "merge_failed", run: 1, ...(result === undefined ? {} : { result }) }); // retired-name-ok: legacy event field in a fixture
  const root = tmpdir();
  writeEvents(root, [
    failed(todayTs(), "rejected"),
    failed(todayTs(), "rejected"),
    failed(todayTs(), "merge_conflict"),
    failed(todayTs()), // legacy event with no result: folds under unknown
    failed(at(1), "merge_blocked"),
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(
    data.series[2]?.mergeFailedByReason,
    { rejected: 2, merge_conflict: 1, unknown: 1 },
    "bucket by result, folding a result-less event under unknown",
  );
  assert.deepEqual(data.series[1]?.mergeFailedByReason, { merge_blocked: 1 }, "another day's failures carry their own map");
  assert.ok(!("mergeFailedByReason" in (data.series[0] ?? {})), "a failure-free day omits the field");
  // Each day's reason buckets sum to its mergeFailed.
  const today = data.series[2]!;
  assert.equal(sumValues(today.mergeFailedByReason ?? {}), today.mergeFailed, "the reason buckets sum to mergeFailed");

  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.mergeFailedByReason, { rejected: 2, merge_conflict: 1, unknown: 1, merge_blocked: 1 }, "--since carries the same window map");
  // Renders name the tally, count desc then code asc, team report only.
  assert.match(renderReportMarkdown(data), /\*\*Merge failures by reason:\*\* rejected — 2 · merge_blocked — 1 · merge_conflict — 1 · unknown — 1/);
  assert.match(renderSinceReportMarkdown(since), /\*\*Merge failures by reason:\*\* rejected — 2 · merge_blocked — 1 · merge_conflict — 1 · unknown — 1/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Merge failures by reason:/, "a scoped day report omits it");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Merge failures by reason:/, "a scoped --since report omits it");

  // Team-only: a reason code is not a role, so a role-scoped report carries no map.
  assert.deepEqual(collectReportSince(root, 3 * 24 * HOUR, "feature").mergeFailedByReason, {}, "scoped window carries an empty map");
  const scoped = collectReport(root, 3, "feature");
  assert.ok(!("mergeFailedByReason" in (scoped.series[2] ?? {})), "scoped day omits the field");

  // A log with no merge_failed: the team day omits the field and --since returns an empty map.
  const plain = tmpdir();
  writeEvents(plain, [JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed" })]); // retired-name-ok: legacy event field in a fixture
  assert.ok(!("mergeFailedByReason" in collectReport(plain, 2).series[0]!), "a failure-free team day omits the field");
  assert.deepEqual(collectReportSince(plain, 2 * 24 * HOUR).mergeFailedByReason, {});
});

test("collectReport and collectReportSince tally run_deferred by reason, zero meaning absent, team scope only", () => {
  const deferred = (ts: number, reason?: string) =>
    JSON.stringify({ ts, loop: "feature", type: "run_deferred", run: 1, ...(reason === undefined ? {} : { reason }) }); // retired-name-ok: legacy event field in a fixture
  const root = tmpdir();
  writeEvents(root, [
    deferred(todayTs(), "backlog"),
    deferred(todayTs(), "no-work"),
    deferred(todayTs(), "backlog"),
    deferred(todayTs()), // no reason: folds as no-work, matching deferredReasonText's fallback
    JSON.stringify({ ts: at(1), loop: "feature", type: "run_deferred", reason: "plans-full" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(data.series[2]?.deferredByReason, { backlog: 2, "no-work": 2 }, "counts reasons and folds the reason-less one into no-work");
  assert.deepEqual(data.series[1]?.deferredByReason, { "plans-full": 1 }, "the plans-full day carries its own map");
  assert.ok(!("deferredByReason" in (data.series[0] ?? {})), "a day with no deferral omits the field");

  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.deferredByReason, { backlog: 2, "no-work": 2, "plans-full": 1 }, "--since carries the same window map");
  // Renders name the tally, count desc then name asc, team report only.
  assert.match(renderReportMarkdown(data), /\*\*Deferred runs by reason:\*\* backlog — 2 · no-work — 2 · plans-full — 1/);
  assert.match(renderSinceReportMarkdown(since), /\*\*Deferred runs by reason:\*\* backlog — 2 · no-work — 2 · plans-full — 1/);
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*Deferred runs by reason:/, "a scoped day report omits it");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*Deferred runs by reason:/, "a scoped --since report omits it");

  // Team-only: a reason is not a role, so a role-scoped report carries nothing.
  assert.ok(!("deferredByReason" in collectReportSince(root, 3 * 24 * HOUR, "feature")), "scoped window omits the field");
  const scoped = collectReport(root, 3, "feature");
  assert.ok(!("deferredByReason" in (scoped.series[2] ?? {})), "scoped day omits the field");

  // A deferral-free window: no run_deferred at all, so the team day and --since omit the
  // field and print no line.
  const plain = tmpdir();
  writeEvents(plain, [JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1 })]); // retired-name-ok: legacy event field in a fixture
  assert.ok(!("deferredByReason" in collectReport(plain, 2).series[0]!), "a deferral-free team day omits the field");
  assert.ok(!("deferredByReason" in collectReportSince(plain, 2 * 24 * HOUR)), "a deferral-free --since omits the field");
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*Deferred runs by reason:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*Deferred runs by reason:/);
});

test("collectReport and collectReportSince tally the GitHub-issues mirror by outcome, zero meaning absent, team scope only", () => {
  const issue = (ts: number, type: string, issue: number) =>
    JSON.stringify({ ts, source: "tumwater", type, repo: "o/r", issue });
  const root = tmpdir();
  writeEvents(root, [
    issue(todayTs(), "github_issue_queued", 7),
    issue(todayTs(5000), "github_issue_queued", 9),
    issue(todayTs(4000), "github_issue_queued", 11),
    issue(todayTs(3000), "github_issue_closed", 7),
    issue(todayTs(2000), "github_issue_closed", 9),
    issue(todayTs(1000), "github_issue_declined", 5),
    // The one lost issue: an upstream close, which never emits github_issue_closed, so the
    // window counts it once and only under `lost`.
    issue(todayTs(500), "github_issue_upstream_closed", 8),
    JSON.stringify({ ts: at(1), source: "tumwater", type: "github_issues_unavailable", repo: "o/r" }),
    // One merge failure so the ordering criterion has both neighbours on the page.
    JSON.stringify({ ts: todayTs(400), loop: "feature", type: "merge_failed", commit: "abc1234", summary: "x", result: "merge_conflict" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(
    data.series[2]?.githubIssuesByOutcome,
    { queued: 3, closed: 2, declined: 1, lost: 1 },
    "the day holding the mirror events carries all four outcomes",
  );
  assert.ok(!("githubIssuesByOutcome" in (data.series[0] ?? {})), "a day with no mirror event omits the field");
  assert.ok(!("githubIssuesByOutcome" in (data.series[1] ?? {})), "the outage day alone names no outcome");

  // INV-R5's agreement: the --since window's map equals the day series folded.
  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.githubIssuesByOutcome, { queued: 3, closed: 2, declined: 1, lost: 1 }, "--since carries the same window map");

  // Both renders rank count desc, outcome name asc (declined before lost at a tie), and spell
  // an upstream close the word `tumwater issues --lost` prints.
  const line = /\*\*GitHub issues by outcome:\*\* queued — 3 · closed — 2 · declined — 1 · lost — 1/;
  assert.match(renderReportMarkdown(data), line);
  assert.match(renderSinceReportMarkdown(since), line);
  // Positioned after the merge-failure lines in both renders, so an operator reads what the
  // team did with a change before what it did with the tracker.
  for (const md of [renderReportMarkdown(data), renderSinceReportMarkdown(since)]) {
    const merge = md.indexOf("**Merge failures by reason:**");
    const outcomes = md.indexOf("**GitHub issues by outcome:**");
    assert.ok(merge >= 0 && outcomes >= 0, "both lines print in this fixture");
    assert.ok(merge < outcomes, "the outcome line follows the merge-failure reason line");
  }
  assert.doesNotMatch(renderReportMarkdown(collectReport(root, 3, "feature")), /\*\*GitHub issues by outcome:/, "a scoped day report omits it");
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(root, 3 * 24 * HOUR, "feature")), /\*\*GitHub issues by outcome:/, "a scoped --since report omits it");

  // Team-only: an outcome has no role, so a role-scoped report carries nothing.
  assert.ok(!("githubIssuesByOutcome" in collectReportSince(root, 3 * 24 * HOUR, "feature")), "scoped window omits the field");
  for (const day of collectReport(root, 3, "feature").series) {
    assert.ok(!("githubIssuesByOutcome" in day), "every scoped day omits the field");
  }

  // A window that never touched the tracker: the team day and --since omit the field and print
  // no line, so every existing report fixture's output is unchanged.
  const plain = tmpdir();
  writeEvents(plain, [JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", tokens: 1 })]); // retired-name-ok: legacy event field in a fixture
  assert.ok(!("githubIssuesByOutcome" in collectReport(plain, 2).series[0]!), "an issue-free team day omits the field");
  assert.ok(!("githubIssuesByOutcome" in collectReportSince(plain, 2 * 24 * HOUR)), "an issue-free --since omits the field");
  assert.doesNotMatch(renderReportMarkdown(collectReport(plain, 2)), /\*\*GitHub issues by outcome:/);
  assert.doesNotMatch(renderSinceReportMarkdown(collectReportSince(plain, 2 * 24 * HOUR)), /\*\*GitHub issues by outcome:/);
});

test("collectReport and collectReportSince rank main's red by failing test, team scope only", () => {
  const root = tmpdir();
  writeEvents(root, [
    // Two failed full-scope main_check events (durationMs > 0, so G1 treats them as ran) on
    // the same day, both naming the same failing test.
    JSON.stringify({ ts: at(2), source: "tumwater", type: "main_check", status: "failed", durationMs: 2000, sha: "a".repeat(40), failingTests: ["test/a.test.ts"] }),
    JSON.stringify({ ts: at(2), source: "tumwater", type: "main_check", status: "failed", durationMs: 2000, sha: "b".repeat(40), failingTests: ["test/a.test.ts"] }),
    // A main_culprit blame names the merge the watch blamed.
    JSON.stringify({ ts: at(2), source: "tumwater", type: "main_culprit", commit: "abc1234567", runner: "feature" }),
    // A second blame without a runner labels it `merge <shortSha>`; at a different day too.
    JSON.stringify({ ts: at(2), source: "tumwater", type: "main_culprit", commit: "deadbeef9999" }),
  ]);
  const day = collectReport(root, 5).series.find((d) => d.mainRedByTest !== undefined);
  assert.deepEqual(day?.mainRedByTest, { "test/a.test.ts": 2 }, "the day's main-red tests sum both checks");
  assert.deepEqual(day?.mainRedByCulprit, { "feature abc12345": 1, "merge deadbeef": 1 }, "the day's main-red culprits label each blame");
  assert.deepEqual(collectReportSince(root, 7 * 24 * HOUR).mainRedByTest, { "test/a.test.ts": 2 }, "--since sums the same checks");
  assert.deepEqual(collectReportSince(root, 7 * 24 * HOUR).mainRedByCulprit, { "feature abc12345": 1, "merge deadbeef": 1 }, "--since sums the same culprits");

  // A red-free repo carries no field in either shape.
  const clean = tmpdir();
  assert.ok(!("mainRedByTest" in collectReport(clean, 5).series[0]!), "a red-free team day omits the field");
  assert.ok(!("mainRedByCulprit" in collectReport(clean, 5).series[0]!), "a blame-free team day omits the field");
  assert.ok(!("mainRedByTest" in collectReportSince(clean, 7 * 24 * HOUR)), "a red-free --since omits the field");
  assert.ok(!("mainRedByCulprit" in collectReportSince(clean, 7 * 24 * HOUR)), "a blame-free --since omits the field");

  // Main's failing tests and blame are main's own, so a role-scoped window carries none.
  assert.ok(collectReport(root, 5, "feature").series.every((d) => d.mainRedByTest === undefined), "scoped day omits the field");
  assert.ok(collectReport(root, 5, "feature").series.every((d) => d.mainRedByCulprit === undefined), "scoped day omits the blame field");
  assert.ok(!("mainRedByTest" in collectReportSince(root, 7 * 24 * HOUR, "feature")), "scoped --since omits the field");
  assert.ok(!("mainRedByCulprit" in collectReportSince(root, 7 * 24 * HOUR, "feature")), "scoped --since omits the blame field");
});

test("collectReport narrows a day's cutOffRunsByRole to the scoped base role", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "no_change", cutOff: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature-2", type: "run_end", run: 2, result: "no_change", cutOff: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 3, result: "no_change", cutOff: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const teamToday = collectReport(root, 2).series.at(-1);
  assert.deepEqual(teamToday?.cutOffRunsByRole, { feature: 1, "feature-2": 1, clean: 1 });
  const scoped = collectReport(root, 2, "feature");
  assert.deepEqual(scoped.series.at(-1)?.cutOffRunsByRole, { feature: 2 });
});

test("collectReport narrows a day's selfCheckRevertedRunsByRole to the scoped base role", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "no_change", selfCheckReverted: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature-2", type: "run_end", run: 2, result: "no_change", selfCheckReverted: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 3, result: "no_change", selfCheckReverted: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const teamToday = collectReport(root, 2).series.at(-1);
  assert.deepEqual(teamToday?.selfCheckRevertedRunsByRole, { feature: 1, "feature-2": 1, clean: 1 });
  const scoped = collectReport(root, 2, "feature");
  assert.deepEqual(scoped.series.at(-1)?.selfCheckRevertedRunsByRole, { feature: 2 });
});

test("collectReport narrows a day's highFrictionRunsByRole to the scoped base role", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_end", run: 1, result: "changed", highFriction: true, tokens: 10 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "feature-2", type: "run_end", run: 2, result: "changed", highFriction: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(), loop: "clean", type: "run_end", run: 3, result: "changed", highFriction: true, tokens: 5 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const teamToday = collectReport(root, 2).series.at(-1);
  assert.deepEqual(teamToday?.highFrictionRunsByRole, { feature: 1, "feature-2": 1, clean: 1 });
  const scoped = collectReport(root, 2, "feature");
  assert.deepEqual(scoped.series.at(-1)?.highFrictionRunsByRole, { feature: 2 });
});

test("compactions attribute to their run_start model, team day only", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", compactions: 2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "feature", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "feature", type: "run_end", run: 2, result: "no_change", compactions: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(data.series[2]?.compactionsByModel, { "acme/m1": 2, "acme/m2": 1 });
  assert.ok(!("compactionsByModel" in (data.series[0] ?? {})), "a compaction-free day omits the key");
  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.compactionsByModel, { "acme/m1": 2, "acme/m2": 1 });
  const scopedDay = collectReport(root, 3, "feature");
  assert.ok(!("compactionsByModel" in (scopedDay.series[2] ?? {})), "a scoped day omits the key");
  const scoped = collectReportSince(root, 3 * 24 * HOUR, "feature");
  assert.deepEqual(scoped.compactionsByModel, {}, "a scoped report's map is empty");
});

test("checkpointCompactions attribute to their run_start model, team day only", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", checkpointCompactions: 2 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "feature", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "feature", type: "run_end", run: 2, result: "no_change", checkpointCompactions: 1 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(data.series[2]?.checkpointCompactionsByModel, { "acme/m1": 2, "acme/m2": 1 });
  assert.ok(!("checkpointCompactionsByModel" in (data.series[0] ?? {})), "a checkpoint-free day omits the key");
  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.checkpointCompactionsByModel, { "acme/m1": 2, "acme/m2": 1 });
  const scoped = collectReportSince(root, 3 * 24 * HOUR, "feature");
  assert.deepEqual(scoped.checkpointCompactionsByModel, {}, "a scoped report's map is empty");
});

test("self-check-reverted runs attribute to their run_start model, team day only", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", selfCheckReverted: true }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "feature", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "feature", type: "run_end", run: 2, result: "no_change", selfCheckReverted: true }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(data.series[2]?.selfCheckRevertedRunsByModel, { "acme/m1": 1, "acme/m2": 1 });
  assert.ok(!("selfCheckRevertedRunsByModel" in (data.series[0] ?? {})), "a revert-free day omits the key");
  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.selfCheckRevertedRunsByModel, { "acme/m1": 1, "acme/m2": 1 });
  const scoped = collectReportSince(root, 3 * 24 * HOUR, "feature");
  assert.deepEqual(scoped.selfCheckRevertedRunsByModel, {}, "a scoped report's map is empty");
});

test("prompt and cache attribute to their run_start model, team day only", () => {
  const root = tmpdir();
  writeEvents(root, [
    JSON.stringify({ ts: todayTs(), loop: "feature", type: "run_start", run: 1, model: "acme/m1" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(60_000), loop: "feature", type: "run_end", run: 1, result: "no_change", promptTokens: 12000, cacheReadTokens: 9000 }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(120_000), loop: "feature", type: "run_start", run: 2, model: "acme/m2" }), // retired-name-ok: legacy event field in a fixture
    JSON.stringify({ ts: todayTs(180_000), loop: "feature", type: "run_end", run: 2, result: "no_change", promptTokens: 5000 }), // retired-name-ok: legacy event field in a fixture
  ]);
  const data = collectReport(root, 3);
  assert.deepEqual(data.series[2]?.promptTokensByModel, { "acme/m1": 12000, "acme/m2": 5000 });
  assert.deepEqual(data.series[2]?.cacheReadTokensByModel, { "acme/m1": 9000 });
  const since = collectReportSince(root, 3 * 24 * HOUR);
  assert.deepEqual(since.promptTokensByModel, { "acme/m1": 12000, "acme/m2": 5000 });
  assert.deepEqual(since.cacheReadTokensByModel, { "acme/m1": 9000 });
  const scoped = collectReportSince(root, 3 * 24 * HOUR, "feature");
  assert.ok(!("promptTokensByModel" in scoped), "a scoped window omits the prompt map");
  assert.ok(!("cacheReadTokensByModel" in scoped), "a scoped window omits the cache map");
});
