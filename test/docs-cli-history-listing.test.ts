// Pins docs/cli.md's "Watch run history" table row's `tumwater history` listing-form claims to
// the code that emits them, so a changed column, refusal, marker, flag sentence or json field
// breaks a test instead of silently stale-ing the doc. Measured 2026-12-13 against: cmdHistory,
// parseHistoryQuery, parseHistoryModelList, parseHistoryResultList, historySummaryGroup and the
// four HISTORY_GREP/RESULT/MODEL/BY_VALUE_ERROR sentences in src/history/history.ts; the RunRow
// collection, row cells, grep haystack and positive-only fields in src/history/history-data.ts;
// the Usage cell (runUsageText, moneyFragment) in src/events/event-format-fragments.ts; the
// summary tables and their column order (renderSummaryTable, renderModelSummary) in
// src/history/history-render.ts; the follow rival sentences, the since/until pair rule and the
// shared cap sentence (failFollowSinceRival, failFollowJsonRival, parseSinceUntilFlags,
// failUntilShorterThanSince, failOverDurationCap) in src/cli/cli-args.ts with LOGS_SINCE_MAX_MS
// in src/events/event-window.ts; the repaint cadence (FOLLOW_VIEW_INTERVAL_MS) and the
// parent-death seams in src/follow.ts; and the dashboard History view's Summary and By model
// modes, the By model row drill-down and the Newest failure button in
// src/ui/gui/gui-client-history.ts, src/ui/gui/gui-client-history-detail.ts and
// src/gui/gui-history-endpoints.ts. The behavior is already pinned by test/cli-history.test.ts,
// test/cli-history-filtering.test.ts, test/cli-history-model.test.ts,
// test/cli-history-result.test.ts, test/cli-history-views.test.ts, test/history-follow.test.ts,
// test/history-data.test.ts and test/gui-client-history.test.ts; this file pins the doc side of
// the same contract — the row's listing claims — and every expected value here is derived from
// the fixture's own events or the row text, never from the emitter's own output. The row's
// trail form is the sibling entry's (test/docs-cli-history-trail.test.ts). Tests only; no
// behavior change.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { initProject } from "../src/init/init.js";
import { cmdHistory } from "../src/history/history.js";
import { eventsLogPath } from "../src/paths.js";
import { ensureParentDir } from "../src/files/files.js";
import { expectedSupervisorPid } from "../src/process/supervisor.js";
import { GUI_CLIENT_HISTORY_JS } from "../src/ui/gui/gui-client-history.js";
import { GUI_CLIENT_HISTORY_DETAIL_JS } from "../src/ui/gui/gui-client-history-detail.js";
import { repoRoot, fileUnder } from "./helpers/repo-root.js";
import { cliDocRowText } from "./helpers/doc-claims.js";
import { captureStdout } from "./helpers/exit-capture.js";
import { expectedTimestamp } from "./helpers/oracles.js";
import { sleep } from "./helpers/wait.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { seedWindowedHistory } from "./fixtures/history-fixtures.js";
import { cli } from "./helpers/cli-harness.js";

// The row the whole file pins, read with the family's row reader (whitespace-collapsed, fails
// by name when the row is gone).
function historyRow(): string {
  return cliDocRowText("Watch run history");
}

const ROOT = repoRoot(fileURLToPath(import.meta.url));

// --- the listing fixture: eight completed runs across five roles, every claim shape at once

/** Fixed instants for the listing fixture (a fixed past log, the seededHistoryRepo pattern). */
const T0 = 1_787_222_600_000;

/** The listing fixture's own figures, the one place the expected cells derive from: feature #1
 * is the full-usage run (the row's Usage example's exact token figures — 46.5k prompt, 67%
 * cached, 26% pre-edit), feature-2 #2 is the instance the base-id rule keeps, clean #3 is the
 * usage-less untimed run, bugfix #4 carries the subscription spend, qa #5 the refusal,
 * and feature #6/#7/#8 the three markers. */
const FIXTURE = {
  widget: { tokens: 2400, costUsd: 0.02, prompt: 46_500, cache: 31_155, preEdit: 12_090 },
  peak: 110_000,
  compactions: 3,
  checkpointCompactions: 1,
  unreachable: { tokens: 100, costUsd: 0.01, notional: 0.42 },
};

/** The shared listing repo: eight completed runs, newest first the log holds feature #8,
 * feature #7, feature #6, qa #5, bugfix #4, clean #3, feature-2 #2 and feature #1. */
async function listingRepo(): Promise<string> {
  const repo = makeRepo();
  await initProject(repo, "docs cli history listing");
  writeEvents(repo, [
    { ts: T0, source: "feature", type: "run_start", run: 1, model: "acme/m1" },
    {
      ts: T0 + 4_000, source: "feature", type: "run_end", run: 1, result: "changed",
      summary: "added a widget", tokens: FIXTURE.widget.tokens, costUsd: FIXTURE.widget.costUsd,
      promptTokens: FIXTURE.widget.prompt, cacheReadTokens: FIXTURE.widget.cache,
      preEditPromptTokens: FIXTURE.widget.preEdit, peakContextTokens: FIXTURE.peak,
      compactions: FIXTURE.compactions, checkpointCompactions: FIXTURE.checkpointCompactions,
    },
    { ts: T0 + 8_000, source: "feature-2", type: "run_start", run: 2, model: "acme/m2" },
    { ts: T0 + 9_000, source: "feature-2", type: "run_end", run: 2, result: "changed", summary: "instance work" },
    { ts: T0 + 12_000, source: "clean", type: "run_end", run: 3, result: "no_change", summary: "tidied" },
    { ts: T0 + 16_000, source: "bugfix", type: "run_start", run: 4, model: "acme/m1" },
    {
      ts: T0 + 21_000, source: "bugfix", type: "run_end", run: 4, result: "error",
      error: "pi unreachable", tokens: FIXTURE.unreachable.tokens, costUsd: FIXTURE.unreachable.costUsd,
      notionalCostUsd: FIXTURE.unreachable.notional,
    },
    { ts: T0 + 24_000, source: "qa", type: "run_end", run: 5, result: "refused", summary: "out of scope" },
    { ts: T0 + 28_000, source: "feature", type: "run_end", run: 6, result: "no_change", summary: "truncated", cutOff: true },
    { ts: T0 + 32_000, source: "feature", type: "run_end", run: 7, result: "no_change", summary: "reverted", selfCheckReverted: true },
    // The high-friction marker's run: a changed run past both thrash thresholds (the flag
    // only rides a changed run), like #6/#7 with no start in the log.
    { ts: T0 + 36_000, source: "feature", type: "run_end", run: 8, result: "changed", summary: "burned the budget", highFriction: true },
  ]);
  return repo;
}

/** The rows the listing table prints, newest first, as rendered-label#run keys. An instance
 * row's role cell carries its instance suffix ("feature #2"), so its key reads "feature #2#2". */
function rowKeys(stdout: string): string[] {
  return stdout.trim().split("\n").map((line) => {
    const m = /\s(\S+(?: #\d+)?)\s+#(\d+)\s/.exec(line);
    assert.ok(m, `every listing row carries a role and run cell: ${line}`);
    return `${m[1]}#${m[2]}`;
  });
}

/** A summary table's lines split into cells: cells join on two spaces and no cell holds a
 * double space inside (labels, numbers and timestamps are single-spaced), so splitting on runs
 * of two-or-more spaces recovers the cell values in order — padded cells' own padding only
 * widens the boundary, never splits a cell's text. */
function summaryCells(line: string): string[] {
  return line.trim().split(/\s{2,}/);
}

/** The summary table's lines: header first, then one per group, then the total. */
function summaryLines(stdout: string): string[][] {
  const lines = stdout.trimEnd().split("\n");
  assert.ok(lines.length >= 2, `the summary printed a header and rows: ${stdout}`);
  return lines.map(summaryCells);
}

// --- the flag surface: the four value-error sentences, each with no listing behind it

test("history --grep fails with the row's pattern sentence and prints no listing", async () => {
  // The row names the flag (`[--grep <text>]`); a valueless or empty value fails with the
  // command's own sentence and no row of the listing.
  assert.match(historyRow(), /`tumwater history \[--role <id>\[,<id>\.\.\.\]\] \[-n N\].*--grep <text>\]/);
  const repo = await listingRepo();
  for (const args of [["--grep"], ["--grep", ""]] as string[][]) {
    const r = await cli(repo, "history", ...args);
    assert.equal(r.code, 1, `history ${args.join(" ")} should fail`);
    assert.equal(r.stderr, "tumwater: history --grep needs a pattern\n");
    assert.equal(r.stdout, "", "no listing behind the failure");
  }
});

test("history --result fails with the row's value sentence and prints no listing", async () => {
  // The row names the flag and its class spellings (`[--result
  // <merged|none|refused|problems>[,...]]`); a valueless or empty value
  // fails with the command's own sentence and no listing.
  assert.match(historyRow(), /--result <merged\|none\|refused\|problems>\[,\.\.\.\]/);
  const repo = await listingRepo();
  for (const args of [["--result"], ["--result", ""]] as string[][]) {
    const r = await cli(repo, "history", ...args);
    assert.equal(r.code, 1, `history ${args.join(" ")} should fail`);
    assert.equal(r.stderr, "tumwater: history --result needs a value\n");
    assert.equal(r.stdout, "", "no listing behind the failure");
  }
});

test("history --model fails with the row's selector sentence and prints no listing", async () => {
  // The row names the flag (`[--model <selector>[,...]]`) and what a selector is (the exact
  // strings `--summary --by model` prints); a valueless value fails with its own sentence.
  assert.match(historyRow(), /--model <selector>\[,\.\.\.\]/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--model");
  assert.equal(r.code, 1);
  assert.equal(r.stderr, "tumwater: history --model needs a model selector\n");
  assert.equal(r.stdout, "", "no listing behind the failure");
});

test("history --by fails with the row's grouping sentence and prints no listing", async () => {
  // The row names the flag and its two groupings (`[--summary] [--by role|model]`); a valueless
  // value fails with the command's own sentence, a missing --summary with the requirement's,
  // and a bad grouping with the vocabulary's.
  const row = historyRow();
  assert.match(row, /--summary\] \[--by role\|model\]/);
  const repo = await listingRepo();
  const bare = await cli(repo, "history", "--summary", "--by");
  assert.equal(bare.code, 1);
  assert.equal(bare.stderr, "tumwater: history --by needs role or model\n");
  assert.equal(bare.stdout, "", "no listing behind the failure");
  const noSummary = await cli(repo, "history", "--by", "model");
  assert.equal(noSummary.code, 1);
  assert.equal(noSummary.stderr, "tumwater: history --by needs --summary (it picks how the summary groups runs)\n");
  const bad = await cli(repo, "history", "--summary", "--by", "size");
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /^tumwater: history --by must be one of role, model \(got "size"\)/);
  // `--by role` is the default grouping: the same table --summary prints on its own.
  const plain = await cli(repo, "history", "--summary");
  const byRole = await cli(repo, "history", "--summary", "--by", "role");
  assert.equal(byRole.code, 0);
  assert.equal(byRole.stdout, plain.stdout);
});

// --- the row filters: --role's instance rule and comma list, --model's exact selectors,
// --result's did-not-merge scoping

test("history --role feature keeps feature-2's rows, the base-id-keeps-instances rule", async () => {
  // The row: "a base id keeps its instances' rows too (`--role feature` also keeps
  // `feature-2`'s)". The fixture's feature-2 #2 must ride along with feature #1/#6/#7/#8.
  assert.match(historyRow(), /a base id keeps its instances' rows too \(`--role feature` also keeps `feature-2`'s\)/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--role", "feature");
  assert.equal(r.code, 0);
  assert.deepEqual(rowKeys(r.stdout), ["feature#8", "feature#7", "feature#6", "feature #2#2", "feature#1"]);
});

test("history --role takes a comma list of role ids", async () => {
  // The row: "a comma list keeps the rows of any listed role". feature,qa keeps feature
  // #1/#6/#7/#8 (and feature-2's #2 — a listed base id keeps its instances), qa #5 and feature
  // #1, newest first. The row's own example then tallies both feature instances together.
  assert.match(historyRow(), /a comma list keeps the rows of any listed role/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--role", "feature,qa");
  assert.equal(r.code, 0);
  assert.deepEqual(rowKeys(r.stdout), ["feature#8", "feature#7", "feature#6", "qa#5", "feature #2#2", "feature#1"]);
  assert.match(historyRow(), /`--role feature,feature-2 --summary` tallies both feature instances/);
  const tally = await cli(repo, "history", "--role", "feature,feature-2", "--summary");
  assert.equal(tally.code, 0);
  assert.deepEqual(summaryLines(tally.stdout).slice(1).map((cells) => cells[0]!), ["feature", "feature #2", "total"]);
});

test("history --model keeps only the runs that started on the listed selectors", async () => {
  // The row: "`--model` keeps only the runs that started on the listed models". The fixture
  // starts feature #1 and bugfix #4 on acme/m1, feature-2 #2 on acme/m2, and #3/#5/#6/#7/#8 on
  // none — the comma list keeps the three listed runs, an unlisted selector keeps nothing, and
  // a partial selector matches none (the selectors are exact strings).
  assert.match(historyRow(), /`--model` keeps only the runs that started on the listed models/);
  const repo = await listingRepo();
  const one = await cli(repo, "history", "--model", "acme/m1");
  assert.equal(one.code, 0);
  assert.deepEqual(rowKeys(one.stdout), ["bugfix#4", "feature#1"]);
  const both = await cli(repo, "history", "--model", "acme/m1,acme/m2");
  assert.equal(both.code, 0);
  assert.deepEqual(rowKeys(both.stdout), ["bugfix#4", "feature #2#2", "feature#1"]);
  const partial = await cli(repo, "history", "--model", "acme");
  assert.equal(partial.code, 0);
  assert.equal(partial.stdout, 'no runs on model "acme"\n');
});

test("history --model --summary tallies just that model's runs by role, the row's example", async () => {
  // The row: "the exact selectors `--summary --by model` prints (`--model acme/m1 --summary`
  // tallies just that model's runs by role)". The acme/m1 rows are feature #1 and bugfix #4,
  // so the role tally carries exactly those two groups plus the total.
  assert.match(historyRow(), /`--model acme\/m1 --summary` tallies just that model's runs by role/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--model", "acme/m1", "--summary");
  assert.equal(r.code, 0);
  const groups = summaryLines(r.stdout).slice(1).map((cells) => cells[0]);
  assert.deepEqual(groups, ["bugfix", "feature", "total"]);
});

test("history --result none,refused,problems keeps exactly the runs that did not merge", async () => {
  // The row: "`--result none,refused,problems` shows every run that did not merge". The
  // fixture's merged runs are feature #1, feature-2 #2 and the high-friction #8; the other
  // five (no_change #3, error #4, refused #5, and the two no_change markers #6/#7) stay.
  assert.match(historyRow(), /`--result none,refused,problems` shows every run that did not merge/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--result", "none,refused,problems");
  assert.equal(r.code, 0);
  assert.deepEqual(rowKeys(r.stdout), ["feature#7", "feature#6", "qa#5", "bugfix#4", "clean#3"]);
});

// --- the window: --since's cap, --until's pair rules, and the window's composition

test("history --since shows the window's runs instead of the last N", async () => {
  // The row: "`--since <duration>` shows the window's runs instead of the last N". The shared
  // window fixture holds a 2-day-old run outside a 1h window and a clean (ended 45m ago) and
  // a feature (ended 10m ago) run inside it — newest first.
  assert.match(historyRow(), /`--since <duration>` shows the window's runs instead of the last N/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history window");
  seedWindowedHistory(repo);
  const r = await cli(repo, "history", "--since", "1h");
  assert.equal(r.code, 0);
  assert.deepEqual(rowKeys(r.stdout), ["feature#3", "clean#2"]);
});

test("history --since is capped at 7d, like logs --since", async () => {
  // The row: "(capped at 7d, like `logs --since`)". The cap sentence names the command, the
  // cap and the asked window; the cap is the shared logs cap, so the wording cannot drift.
  assert.match(historyRow(), /capped at 7d, like `logs --since`/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history cap");
  const r = await cli(repo, "history", "--since", "8d");
  assert.equal(r.code, 1);
  assert.equal(r.stderr, "tumwater: history --since is capped at 7d (got 8d)\n");
  assert.equal(r.stdout, "");
});

test("history --until requires --since and must be shorter than it", async () => {
  // The row: "(it requires `--since`, must be shorter than it, ...)". Both pair rules fail
  // with their own sentences, each naming the windows the operator can retype.
  assert.match(historyRow(), /\(it requires `--since`, must be shorter than it/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history until");
  const alone = await cli(repo, "history", "--until", "30m");
  assert.equal(alone.code, 1);
  assert.equal(alone.stderr, "tumwater: history --until requires --since\n");
  assert.equal(alone.stdout, "");
  const equal = await cli(repo, "history", "--since", "1h", "--until", "1h");
  assert.equal(equal.code, 1);
  assert.equal(equal.stderr, "tumwater: history --until (1h) must be shorter than --since (1h)\n");
  assert.equal(equal.stdout, "");
});

test("history --since --until ends the window that long ago and composes with --since's filters", async () => {
  // The row: "`--since 4d --until 3d` shows one past day's runs ... and composes with every
  // filter `--since` does, like `logs --until`". On the shared fixture the 1h window ended 30m
  // ago keeps only the clean run (ended 45m ago; the feature run ended 10m ago sits inside the
  // excluded recent half, the 2-day-old run outside the window), and --role and --grep compose
  // with the bounded window the same way they compose with --since alone.
  assert.match(historyRow(), /`--since 4d --until 3d` shows one past day's runs/);
  assert.match(historyRow(), /composes with every filter `--since` does, like `logs --until`/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history until compose");
  seedWindowedHistory(repo);
  const windowed = await cli(repo, "history", "--since", "1h", "--until", "30m");
  assert.equal(windowed.code, 0);
  assert.deepEqual(rowKeys(windowed.stdout), ["clean#2"]);
  const scoped = await cli(repo, "history", "--since", "1h", "--until", "30m", "--role", "clean");
  assert.equal(scoped.code, 0);
  assert.deepEqual(rowKeys(scoped.stdout), ["clean#2"]);
  const filtered = await cli(repo, "history", "--since", "1h", "--grep", "new work");
  assert.equal(filtered.code, 0);
  assert.deepEqual(rowKeys(filtered.stdout), ["feature#3"]);
  // The row's own example: `--since 4d --until 3d` shows one past day's runs. A run that
  // ended 3.5 days ago sits inside that day; the fixture's 2-day-old run sits after it and
  // the recent runs after that — the window prints exactly the past day's run. The rotation
  // hedge the windowed scan may append is the shared note's own claim, pinned by its case in
  // cli-history-filtering; this example pins the row set the window carries.
  const now = Date.now();
  fs.appendFileSync(
    eventsLogPath(repo),
    followLine({ ts: now - 3.5 * 86_400_000 - 60_000, source: "feature", type: "run_start", run: 4 }) +
      followLine({ ts: now - 3.5 * 86_400_000, source: "feature", type: "run_end", run: 4, result: "changed", summary: "past day" }),
  );
  const example = await cli(repo, "history", "--since", "4d", "--until", "3d");
  assert.equal(example.code, 0);
  const exampleRows = example.stdout
    .split("\n")
    .filter((line) => !line.startsWith("note:"))
    .join("\n");
  assert.deepEqual(rowKeys(exampleRows), ["feature#4"]);
});

// --- the summary tables: the row's column set and order, the per-group figures, the dash
// rules, the median's untimed exclusion, the last-change naming, and the conditional est. cost

/** The summary header's column order, the order the row's "between" sentences name: cut off
 * between none and self-check reverted, self-check reverted between cut off and high friction,
 * high friction between self-check reverted and refused, refused between high friction and
 * problems, prompt tok between tokens and peak ctx,
 * pre-edit between prompt tok and cached, cached between pre-edit and peak ctx, compactions
 * between peak ctx and cost, checkpoint compactions between compactions and cost, est. cost
 * between cost and time, median time directly after time. */
const SUMMARY_ORDER = [
  "role", "runs", "changes", "none", "cut off", "self-check reverted", "high friction", "refused", "problems",
  "tokens", "prompt tok", "pre-edit", "cached", "peak ctx", "compactions",
  "checkpoint compactions", "cost", "est. cost", "time", "median time", "last change",
];

test("history --summary carries the row's column set in the row's order", async () => {
  // The row names every column and its neighbours; the header carries them in that order, and
  // each "between" sentence the row states holds in the printed header.
  const row = historyRow();
  assert.match(row, /a per-role and total `cut off` column between `none` and `self-check reverted`/);
  assert.match(row, /a per-role and total `self-check reverted` column between `cut off` and `high friction`/);
  assert.match(row, /a per-role and total `high friction` column between `self-check reverted` and `refused`/);
  assert.match(row, /a per-role and total `refused` column between `high friction` and `problems`/);
  assert.match(row, /a per-role and total `prompt tok` column between `tokens` and `peak ctx`/);
  assert.match(row, /a per-role and total `pre-edit` column between `prompt tok` and `cached`/);
  assert.match(row, /a `cached` column between `pre-edit` and `peak ctx`/);
  assert.match(row, /a per-role and total `compactions` column between `peak ctx` and `cost`/);
  assert.match(row, /a per-role and total `checkpoint compactions` column between `compactions` and `cost`/);
  assert.match(row, /an `est\. cost` column between `cost` and `time`/);
  assert.match(row, /a per-role and total `median time` column directly after `time`/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--summary");
  assert.equal(r.code, 0);
  const header = summaryLines(r.stdout)[0]!;
  assert.deepEqual(header, SUMMARY_ORDER);
  // The row's order claims, read off the printed header itself: each column sits between the
  // neighbours the row names, and median time sits directly after time.
  const at = (name: string): number => {
    const i = header.indexOf(name);
    assert.ok(i >= 0, `the header carries the ${name} column: ${header.join(", ")}`);
    return i;
  };
  assert.ok(at("none") < at("cut off") && at("cut off") < at("self-check reverted"));
  assert.ok(at("self-check reverted") < at("high friction") && at("high friction") < at("refused"));
  assert.ok(at("refused") < at("problems"));
  assert.ok(at("tokens") < at("prompt tok") && at("prompt tok") < at("peak ctx"));
  assert.ok(at("prompt tok") < at("pre-edit") && at("pre-edit") < at("cached"));
  assert.ok(at("cached") < at("peak ctx") && at("peak ctx") < at("compactions"));
  assert.ok(at("compactions") < at("checkpoint compactions") && at("checkpoint compactions") < at("cost"));
  assert.ok(at("cost") < at("est. cost") && at("est. cost") < at("time"));
  assert.equal(at("median time"), at("time") + 1);
});

test("history --summary prints one line per role plus a total, with the fixture's own figures", async () => {
  // Every cell derives from the fixture's own events: the counts per outcome class, the token
  // and cost sums, the peak max, the compaction sums, the timed spans and their lower medians,
  // and the last-change timestamps. Groups come back in plain string order.
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--summary");
  assert.equal(r.code, 0);
  const rows = summaryLines(r.stdout).slice(1);
  assert.deepEqual(rows.map((cells) => cells[0]!), ["bugfix", "clean", "feature", "feature #2", "qa", "total"]);
  const cellsOf = (label: string): string[] => {
    const cells = rows.find((c) => c[0] === label);
    assert.ok(cells, `the summary carries the ${label} row`);
    return cells;
  };
  // bugfix: one error run, timed 5s (start 16s before end 21s), the fixture's spend.
  assert.deepEqual(cellsOf("bugfix"), [
    "bugfix", "1", "0", "0", "—", "—", "—", "0", "1", "100", "—", "—", "—", "—", "—", "—",
    "$0.01", "$0.42", "5s", "5s", "—",
  ]);
  // feature: four runs — the merged widget (#1), the two markers (#6 cut off, #7
  // reverted) counted in none, and the high-friction merged run (#8); the widget's usage
  // totals; timed only by #1 (4s); the newest merged change is #8's end.
  assert.deepEqual(cellsOf("feature"), [
    "feature", "4", "2", "2", "1", "1", "1", "0", "0", "2400", "46.5k", "26%", "67%", "110.0k",
    "3", "1", "$0.02", "—", "4s", "4s", expectedTimestamp(T0 + 36_000),
  ]);
  // feature-2: the instance's own merged run, timed 1s, its own last change.
  assert.deepEqual(cellsOf("feature #2"), [
    "feature #2", "1", "1", "0", "—", "—", "—", "0", "0", "0", "—", "—", "—", "—", "—", "—",
    "$0.00", "—", "1s", "1s", expectedTimestamp(T0 + 9_000),
  ]);
  // The total sums every group: 8 runs, 3 merged, 3 none, 1 refused, 1 problem, the marker
  // tallies, the token/cost sums, the 10s of timed spans, and the newest merged change (#8).
  assert.deepEqual(cellsOf("total"), [
    "total", "8", "3", "3", "1", "1", "1", "1", "1", "2500", "46.5k", "26%", "67%", "110.0k",
    "3", "1", "$0.03", "$0.42", "10s", "4s", expectedTimestamp(T0 + 36_000),
  ]);
});

test("history --summary prints a dash when a group had none", async () => {
  // The row's dash rules: prompt tok, pre-edit, cached, peak ctx, compactions, checkpoint
  // compactions, est. cost, time and median time each print a dash for a group that reported
  // none. The clean run carries no usage, no start and no flags, so its row is all dashes
  // beside its class counts — and the never-changed groups' last change is a dash too.
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--summary");
  assert.equal(r.code, 0);
  const clean = summaryLines(r.stdout).slice(1).find((cells) => cells[0] === "clean");
  assert.ok(clean, "the summary carries the clean row");
  assert.deepEqual(clean, [
    "clean", "1", "0", "1", "—", "—", "—", "0", "0", "0", "—", "—", "—", "—", "—", "—",
    "$0.00", "—", "—", "—", "—",
  ]);
  const qa = summaryLines(r.stdout).slice(1).find((cells) => cells[0] === "qa");
  assert.ok(qa, "the summary carries the qa row");
  assert.equal(qa[20]!, "—", "a group with no merged change dashes its last change");
});

test("history --summary's median time excludes untimed rows", async () => {
  // The row: "the lower median of the group's timed run spans (a row whose start sat outside
  // the scanned window is untimed and excluded; a group with no timed row prints a dash)". The
  // feature group's timed span is only #1's 4s — #6/#7/#8 have no start in the log, so counting
  // them as zero would drag the median to 0s; the clean group has no timed row at all.
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--summary");
  assert.equal(r.code, 0);
  const rows = summaryLines(r.stdout).slice(1);
  const feature = rows.find((cells) => cells[0] === "feature");
  const clean = rows.find((cells) => cells[0] === "clean");
  assert.ok(feature && clean, "the summary carries the feature and clean rows");
  // The median column is the one after time: feature's stays 4s (its one timed span), the
  // clean group's is a dash — not a fabricated 0s.
  assert.equal(feature[19]!, "4s");
  assert.equal(clean[19]!, "—");
});

test("history --summary names the group's newest merged change and the total's", async () => {
  // The row: the summary names "its newest merged change (plus a total) instead of the rows".
  // The last-change column is the group's newest changes-class run's end timestamp; a group
  // with none dashes it.
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--summary");
  assert.equal(r.code, 0);
  const rows = summaryLines(r.stdout).slice(1);
  const feature = rows.find((cells) => cells[0] === "feature");
  const instance = rows.find((cells) => cells[0] === "feature #2");
  const total = rows.find((cells) => cells[0] === "total");
  assert.ok(feature && instance && total, "the summary carries the feature, feature #2 and total rows");
  assert.equal(feature[20]!, expectedTimestamp(T0 + 36_000), "feature's newest merged change (#8)");
  assert.equal(instance[20]!, expectedTimestamp(T0 + 9_000), "the instance's newest merged change");
  assert.equal(total[20]!, expectedTimestamp(T0 + 36_000), "the total's newest merged change (#8)");
});

test("history --summary drops the est. cost column when no run reported spend", async () => {
  // The row: the est. cost column rides "when the window's runs reported any subscription
  // spend ... never summed into `cost` (dropped when no run reported any)". Without notional
  // the column is gone and cost sits directly before time; with it (the listing fixture) the
  // column appears between them and the API-equivalent is never summed into cost — the total's
  // cost stays the real $0.03 while est. cost carries the $0.42.
  assert.match(historyRow(), /dropped when no run reported any/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history no spend");
  writeEvents(repo, [
    { ts: T0, source: "feature", type: "run_end", run: 1, result: "changed", summary: "work", tokens: 100, costUsd: 0.01 },
  ]);
  const plain = await cli(repo, "history", "--summary");
  assert.equal(plain.code, 0);
  const header = summaryLines(plain.stdout)[0]!;
  assert.ok(!header.includes("est. cost"), `no est. cost column without spend: ${header.join(", ")}`);
  assert.ok(header.indexOf("cost") < header.indexOf("time"), "cost still sits before time");
  const withSpend = await cli(await listingRepo(), "history", "--summary");
  const spendRows = summaryLines(withSpend.stdout);
  assert.ok(spendRows[0]!.includes("est. cost"), "the est. cost column returns with spend");
  const total = spendRows.slice(1).find((cells) => cells[0] === "total");
  assert.ok(total, "the summary carries the total row");
  const costAt = spendRows[0]!.indexOf("cost");
  const estAt = spendRows[0]!.indexOf("est. cost");
  assert.equal(total[costAt]!, "$0.03", "the real cost total, never the API-equivalent");
  assert.equal(total[estAt]!, "$0.42", "the est. cost total");
});

test("history --summary --by model prints one line per model, (unknown) for a start the log no longer holds, plus the total", async () => {
  // The row: "`--summary --by model` prints one line per model with the same columns,
  // `(unknown)` for runs whose start the log no longer holds". The fixture starts feature #1
  // and bugfix #4 on acme/m1, feature-2 #2 on acme/m2, and #3/#5/#6/#7/#8 on starts the log no
  // longer holds — the null bucket, printed last as (unknown).
  assert.match(historyRow(), /`--summary --by model` prints one line per model with the same columns, `\(unknown\)` for runs whose start the log no longer holds/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--summary", "--by", "model");
  assert.equal(r.code, 0);
  const table = summaryLines(r.stdout);
  assert.deepEqual(table[0]!, ["model", ...SUMMARY_ORDER.slice(1)], "the model table carries the same columns under its model header");
  assert.deepEqual(table.slice(1).map((cells) => cells[0]!), ["acme/m1", "acme/m2", "(unknown)", "total"]);
  const cellsOf = (label: string): string[] => {
    const cells = table.slice(1).find((c) => c[0] === label);
    assert.ok(cells, `the model table carries the ${label} row`);
    return cells;
  };
  // acme/m1: the widget run and the error run — the fixture's m1 figures.
  assert.deepEqual(cellsOf("acme/m1"), [
    "acme/m1", "2", "1", "0", "—", "—", "—", "0", "1", "2500", "46.5k", "26%", "67%", "110.0k",
    "3", "1", "$0.03", "$0.42", "9s", "4s", expectedTimestamp(T0 + 4_000),
  ]);
  // The (unknown) bucket: the five runs whose starts the log no longer holds — three none,
  // one merged (the high-friction #8), one refused, the three markers, no usage, no spans;
  // its last-change cell names #8's end, the bucket's newest changes-class run.
  assert.deepEqual(cellsOf("(unknown)"), [
    "(unknown)", "5", "1", "3", "1", "1", "1", "1", "0", "0", "—", "—", "—", "—", "—", "—",
    "$0.00", "—", "—", "—", expectedTimestamp(T0 + 36_000),
  ]);
  const total = cellsOf("total");
  assert.equal(total[1]!, "8", "the model table's total counts every run");
});

// --- the --json payload and the listing rows' Usage cell

test("history --json rows carry the usage strings and the positive-only fields", async () => {
  // The row: the Usage cell is "served as the row's `usage` string to `--json`", and the json
  // rows carry promptTokens/cacheReadTokens/preEditPromptTokens/peakContextTokens/
  // compactions/checkpointCompactions/notionalCostUsd only when positive. The widget row
  // carries every usage figure the fixture seeded; the bugfix row the notional; the clean row
  // carries none of the optional keys (its run reported none), and the unpaired runs carry a
  // null durationMs and model.
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--json");
  assert.equal(r.code, 0);
  const payload = JSON.parse(r.stdout) as { rows: Array<Record<string, unknown>> };
  const rows = payload.rows;
  assert.equal(rows.length, 8);
  const widget = rows.find((row) => row["role"] === "feature" && row["run"] === 1)!;
  assert.equal(widget["usage"], "2400 tok · 46.5k prompt tok (67% cached · 26% pre-edit) · $0.02");
  assert.equal(widget["promptTokens"], FIXTURE.widget.prompt);
  assert.equal(widget["cacheReadTokens"], FIXTURE.widget.cache);
  assert.equal(widget["preEditPromptTokens"], FIXTURE.widget.preEdit);
  assert.equal(widget["peakContextTokens"], FIXTURE.peak);
  assert.equal(widget["compactions"], FIXTURE.compactions);
  assert.equal(widget["checkpointCompactions"], FIXTURE.checkpointCompactions);
  assert.equal(widget["model"], "acme/m1");
  const spend = rows.find((row) => row["role"] === "bugfix")!;
  assert.equal(spend["notionalCostUsd"], FIXTURE.unreachable.notional);
  assert.equal(spend["usage"], "100 tok · $0.01 · $0.42 est.");
  const clean = rows.find((row) => row["role"] === "clean")!;
  for (const key of [
    "promptTokens", "cacheReadTokens", "preEditPromptTokens", "peakContextTokens",
    "compactions", "checkpointCompactions", "notionalCostUsd",
  ]) {
    assert.ok(!(key in clean), `the usage-less row carries no ${key} key`);
  }
  assert.equal(clean["usage"], "");
  assert.equal(clean["durationMs"], null);
  assert.equal(clean["model"], null);
  const marker = rows.find((row) => row["run"] === 6)!;
  assert.equal(marker["cutOff"], true);
  const reverted = rows.find((row) => row["run"] === 7)!;
  assert.equal(reverted["selfCheckReverted"], true);
  // The true-only flags: the high-friction #8 carries `highFriction`, a run without it (the
  // widget) carries no key.
  const thrashed = rows.find((row) => row["run"] === 8)!;
  assert.equal(thrashed["highFriction"], true);
  assert.ok(!("highFriction" in widget), "a run without the flag carries no highFriction key");
  // The row: the Usage cell is "served as the row's `usage` string to `--json` and the
  // dashboard's History table" — the table's Usage cell renders the same field verbatim.
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /esc\(r\.usage \|\| "—"\)/,
    "the dashboard's History table serves the row's usage string",
  );
});

test("history listing rows' Usage cell names the prompt tokens and shares from the fixture's figures", async () => {
  // The row's example: each listing row's Usage cell names the run's prompt tokens and their
  // cache-read and pre-edit shares — `46.5k prompt tok (67% cached · 26% pre-edit)` — between
  // the output tokens and the cost. The fixture's widget run carries exactly those figures, so
  // the row's own example string is the cell the table prints.
  const row = historyRow();
  assert.match(row, /`46\.5k prompt tok \(67% cached · 26% pre-edit\)`/);
  const repo = await listingRepo();
  const r = await cli(repo, "history");
  assert.equal(r.code, 0);
  const widgetRow = r.stdout.split("\n").find((line) => line.includes("added a widget"));
  assert.ok(widgetRow, "the table carries the widget run");
  assert.ok(
    widgetRow.includes("2400 tok · 46.5k prompt tok (67% cached · 26% pre-edit) · $0.02"),
    `the Usage cell carries the row's example between tokens and cost: ${widgetRow}`,
  );
});

test("each Usage share clamps to 100% of the prompt, and the parenthetical omits what the run reported none of", async () => {
  // The row: "each share clamped to 100% of the prompt total, the pre-edit share omitted when
  // the run reported none, and the whole parenthetical omitted when the run reported no
  // share". The clamp fixture reports cache and pre-edit past its prompt total; the share-only
  // fixture reports cache without pre-edit; the prompt-only fixture reports no share at all.
  assert.match(historyRow(), /each share clamped to 100% of the prompt total/);
  assert.match(historyRow(), /the pre-edit share omitted when the run reported none/);
  assert.match(historyRow(), /the whole parenthetical omitted when the run reported no share/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history usage shares");
  writeEvents(repo, [
    {
      ts: T0, source: "feature", type: "run_end", run: 1, result: "changed", summary: "clamped",
      promptTokens: 40_000, cacheReadTokens: 50_000, preEditPromptTokens: 45_000,
    },
    {
      ts: T0 + 1_000, source: "feature", type: "run_end", run: 2, result: "changed", summary: "cached only",
      promptTokens: 46_500, cacheReadTokens: 31_155,
    },
    {
      ts: T0 + 2_000, source: "feature", type: "run_end", run: 3, result: "changed", summary: "prompt only",
      promptTokens: 46_500,
    },
  ]);
  const r = await cli(repo, "history", "--json");
  assert.equal(r.code, 0);
  const rows = (JSON.parse(r.stdout) as { rows: Array<{ run: number; usage: string }> }).rows;
  const usageOf = (run: number): string => rows.find((row) => row.run === run)!.usage;
  // Both shares clamp to the prompt total: 100% each, never past it.
  assert.equal(usageOf(1), "40.0k prompt tok (100% cached · 100% pre-edit)");
  // A run reporting no pre-edit keeps its cache share and drops the pre-edit piece.
  assert.equal(usageOf(2), "46.5k prompt tok (67% cached)");
  // A run reporting no share at all keeps the prompt total and drops the whole parenthetical.
  assert.equal(usageOf(3), "46.5k prompt tok");
});

test("a subscription run appends its API-equivalent as ` · $0.42 est.` after any real cost", async () => {
  // The row: "a run reporting subscription spend appends its API-equivalent as
  // ` · $0.42 est.` after any real cost (omitted when the run reported none)". The bugfix run
  // carries both figures, so the suffix rides after the real cost; a run with no spend carries
  // no suffix (the widget run's cell ends at its cost).
  assert.match(historyRow(), /appends its API-equivalent as ` · \$0\.42 est\.` after any real cost/);
  const repo = await listingRepo();
  const r = await cli(repo, "history", "--json");
  assert.equal(r.code, 0);
  const rows = (JSON.parse(r.stdout) as { rows: Array<{ role: string; run: number; usage: string }> }).rows;
  const spend = rows.find((row) => row.role === "bugfix")!.usage;
  assert.ok(spend.endsWith(" · $0.42 est."), `the suffix rides after the real cost: ${spend}`);
  assert.ok(spend.includes("$0.01 · $0.42 est."), `the real cost precedes the suffix: ${spend}`);
  // The omission: a run reporting no spend carries no suffix — the widget run's cell ends at
  // its real cost.
  const widget = rows.find((row) => row.role === "feature" && row.run === 1)!.usage;
  assert.ok(!widget.includes("est."), `a run reporting no spend carries no suffix: ${widget}`);
});

test("history marks cut-off, self-check-reverted and high-friction runs, and --grep matches the markers", async () => {
  // The row: the table marks `no change (cut off)` when the run_end carried cutOff,
  // `no change (self-check reverted)` when it carried selfCheckReverted, and
  // `merged (high friction)` when it carried highFriction — "all three matched by --grep".
  // The fixture's #6, #7 and #8 carry the flags; each grep keeps exactly its row.
  assert.match(historyRow(), /marks `no change \(cut off\)` when its `run_end` carried `cutOff`/);
  assert.match(historyRow(), /marks `no change \(self-check reverted\)` when its `run_end` carried `selfCheckReverted`/);
  assert.match(historyRow(), /marks `merged \(high friction\)` when its `run_end` carried `highFriction`/);
  assert.match(historyRow(), /all three matched by `--grep`/);
  const repo = await listingRepo();
  const table = await cli(repo, "history");
  assert.equal(table.code, 0);
  assert.match(table.stdout, /no change \(cut off\)/);
  assert.match(table.stdout, /no change \(self-check reverted\)/);
  assert.match(table.stdout, /merged \(high friction\)/);
  const cut = await cli(repo, "history", "--grep", "cut off");
  assert.equal(cut.code, 0);
  assert.deepEqual(rowKeys(cut.stdout), ["feature#6"]);
  const reverted = await cli(repo, "history", "--grep", "self-check reverted");
  assert.equal(reverted.code, 0);
  assert.deepEqual(rowKeys(reverted.stdout), ["feature#7"]);
  const hf = await cli(repo, "history", "--grep", "high friction");
  assert.equal(hf.code, 0);
  assert.deepEqual(rowKeys(hf.stdout), ["feature#8"]);
});

// --- the follow form: the rival refusals, the compact json stream, and the repaint's end

/** The follow fixture's seed: a clean no-change run and a merged feature run, oldest first in
 * the log (the seed frame must print them oldest first). */
const FOLLOW_AT = (n: number): number => Date.UTC(2026, 0, 1, 0, 0, n);
const followLine = (o: object): string => `${JSON.stringify(o)}\n`;
const followSeed =
  followLine({ ts: FOLLOW_AT(1), source: "clean", type: "run_start", run: 1 }) +
  followLine({ ts: FOLLOW_AT(2), source: "clean", type: "run_end", run: 1, result: "no_change", summary: "tidied" }) +
  followLine({ ts: FOLLOW_AT(3), source: "feature", type: "run_start", run: 2, model: "acme/m1" }) +
  followLine({ ts: FOLLOW_AT(4), source: "feature", type: "run_end", run: 2, result: "changed", summary: "widget" });

test("history -f refuses --since with the shared follow-since sentence, before any output", async () => {
  // The row: `-f` runs "(not with `--since`)", and the `--summary` follow "refuses ...
  // `--since`". Both forms fail with the shared rival sentence and print no listing. The
  // follow forms go through the cli() harness's spawn path (a follow never resolves in
  // process), so the capture is the child's own streams — the failure line and nothing else.
  assert.match(historyRow(), /then one row per run as it ends, until Ctrl\+C or its parent exits \(not with `--since`/);
  assert.match(historyRow(), /refuses `--json` — the live form is read-only — and `--since`/);
  const repo = makeRepo();
  await initProject(repo, "docs cli history follow refusals");
  const sentence =
    'tumwater: history --since cannot be combined with -f/--follow (follow means "from now on"; --since shows a bounded past window)\n';
  const listing = await cli(repo, "history", "-f", "--since", "1h");
  assert.equal(listing.code, 1);
  assert.equal(listing.stderr, sentence);
  assert.equal(listing.stdout, "", "no listing behind the refusal");
  const summary = await cli(repo, "history", "--summary", "-f", "--since", "1h");
  assert.equal(summary.code, 1);
  assert.equal(summary.stderr, sentence);
  assert.equal(summary.stdout, "", "no frame behind the refusal");
});

test("history --summary -f refuses --json before any frame", async () => {
  // The row: the `--summary` follow "refuses `--json` — the live form is read-only". The
  // refusal names the pair and the shared sentence; no frame prints.
  const repo = makeRepo();
  await initProject(repo, "docs cli history json refusal");
  const r = await cli(repo, "history", "--summary", "-f", "--json");
  assert.equal(r.code, 1);
  assert.equal(
    r.stderr,
    "tumwater: history --summary --json prints one document; -f/--follow repaints a live view — drop one of them\n",
  );
  assert.equal(r.stdout, "", "no frame before the refusal");
});

test("history -f --json streams one compact object per line, seed oldest first, until its parent exits", async (t: TestContext) => {
  // The row: "with `--json` each row is one compact JSON object per line, like `logs -f
  // --json`", and `-f` "prints the last N rows oldest first, then one row per run as it ends,
  // until Ctrl+C or its parent exits". The seed's two rows print oldest first as two
  // single-object lines; the appended run_end adds exactly one more line; the follow resolves
  // when the fake parent is gone, and nothing prints after it.
  assert.match(historyRow(), /`-f` prints the last N rows oldest first, then one row per run as it ends, until Ctrl\+C or its parent exits/);
  assert.match(historyRow(), /with `--json` each row is one compact JSON object per line, like `logs -f --json`/);
  const repo = makeRepo();
  const file = eventsLogPath(repo);
  ensureParentDir(file);
  fs.writeFileSync(file, followSeed);
  const cap = captureStdout();
  // The fake parent starts at the supervised pid when the shell handed one down (the watch
  // compares the seam against it) and flips to 1 to end the follow.
  const parent = { value: expectedSupervisorPid() ?? 4242 };
  let done = false;
  let failure: unknown = null;
  t.mock.timers.enable({ apis: ["setInterval"] });
  const promise = cmdHistory(repo, ["-f", "--json"], { ppid: () => parent.value, intervalMs: 10 }).then(
    () => (done = true),
    (err: unknown) => {
      failure = err;
      done = true;
    },
  );
  try {
    // Pull the emitter's rows out by their object shape: the test runner's own frames can
    // interleave with an in-process capture across awaits, and only the follow's rows are
    // whole compact JSON objects on their own line.
    interface FollowRow {
      role: string;
      run: number;
    }
    const rowsOf = (out: string): FollowRow[] =>
      out
        .split("\n")
        .filter((l) => l.startsWith("{") && l.endsWith("}"))
        .map((l) => JSON.parse(l) as FollowRow);
    let out = cap.out();
    for (let i = 0; i < 3000 && rowsOf(out).length === 0 && !done; i++) {
      await sleep(10);
      out = cap.out();
    }
    const seedRows = rowsOf(out);
    assert.equal(seedRows.length, 2, `the seed frame is one line per row: ${out}`);
    assert.deepEqual(seedRows.map((r) => r.run), [1, 2], "seed rows print oldest first");
    fs.appendFileSync(file, followLine({ ts: FOLLOW_AT(5), source: "clean", type: "run_start", run: 3 }));
    fs.appendFileSync(file, followLine({ ts: FOLLOW_AT(6), source: "clean", type: "run_end", run: 3, result: "changed", summary: "third" }));
    t.mock.timers.tick(500); // retired-name-ok: node:test mock clock
    parent.value = 1;
    t.mock.timers.tick(10); // retired-name-ok: node:test mock clock
    await promise;
    assert.ok(done, "the follow resolves once the parent is gone");
    if (failure !== null) throw failure;
    const rows = rowsOf(cap.out());
    assert.equal(rows.length, 3, `one line per row, the ended run appended: ${cap.out()}`);
    for (const row of rows) {
      assert.ok(row.role === "clean" || row.role === "feature", `the row carries a role: ${JSON.stringify(row)}`);
    }
    assert.deepEqual(rows.map((r) => r.run), [1, 2, 3], "the ended run joins as one more row");
    // The settle check: no further row prints after the follow ended.
    fs.appendFileSync(file, followLine({ ts: FOLLOW_AT(7), source: "clean", type: "run_end", run: 4, result: "changed" }));
    t.mock.timers.tick(60_000); // retired-name-ok: node:test mock clock
    assert.deepEqual(rowsOf(cap.out()), rows, "no row printed after the follow ended");
  } finally {
    parent.value = 1;
    t.mock.timers.tick(10); // retired-name-ok: node:test mock clock
    try {
      await promise;
    } catch {
      // The follow failed; whatever it printed is already captured.
    }
    t.mock.timers.reset();
    cap.restore();
  }
});

test("the summary follow repaints every couple of seconds until its parent exits", () => {
  // The row: the `--summary` follow "repaints that table every couple of seconds until Ctrl+C
  // or its parent exits". The repaint cadence is the shared follow view's fixed interval, and
  // the parent-death watch is the seam-driven one the follow tests drive.
  assert.match(historyRow(), /it repaints that table every couple of seconds until Ctrl\+C or its parent exits/);
  const follow = fileUnder(ROOT, "src/follow.ts");
  assert.match(follow, /FOLLOW_VIEW_INTERVAL_MS = 2000/, "the repaint cadence is two seconds");
  assert.match(follow, /export async function followView/, "the summary follow drives the shared repaint loop");
  assert.match(fileUnder(ROOT, "src/history/history.ts"), /followHistorySummary\(root, q, seams\)/, "cmdHistory hands the seams to the summary follow");
});

// --- the dashboard History view: the row's three twin claims, tied to the emitters

test("the dashboard History view has Summary and By model modes for the two groupings", () => {
  // The row's closing sentence: the dashboard's History view has Summary and By model modes
  // for the two groupings — the CLI's --by role|model pair. The view carries exactly those two
  // mode labels, Summary paints the per-role tally and By model the per-model one, and the
  // server folds the served rows through the same summarizeRunRows/ByModel collectors the CLI
  // prints, so the dashboard and the table cannot disagree.
  assert.match(historyRow(), /the dashboard's History view has Summary and By model modes for the two groupings/);
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /HIST_MODES = \[\["table", "Table"\], \["summary", "Summary"\], \["models", "By model"\]\]/,
    "the view carries the row's two mode labels",
  );
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /function histSummaryHtml\(summary\) \{\s*\n\s*const entries = summary\.roles\.map/,
    "Summary mode paints the per-role tally",
  );
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /function histModelSummaryHtml\(summary\) \{\s*\n\s*const entries = summary\.models\.map/,
    "By model mode paints the per-model tally",
  );
  const endpoints = fileUnder(ROOT, "src/gui/gui-history-endpoints.ts");
  assert.match(endpoints, /summarizeRunRows/, "the endpoint folds the roles tally");
  assert.match(endpoints, /summarizeRunRowsByModel/, "the endpoint folds the model tally");
});

test("clicking a model in By model lists its runs, the --model twin", () => {
  // The row: "clicking a model in By model lists its runs, the `--model` twin". The By model
  // table renders each model as a drill-down button carrying the selector; the click sets the
  // view's model filter and refetches the table with the selector as &model= — the same
  // selector string the CLI's --model matches and the endpoint filters through the shared
  // runRowsOnModels rule.
  assert.match(historyRow(), /clicking a model in By model lists its runs, the `--model` twin/);
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /data-histmodel='" \+ esc\(r\.model\)/,
    "each By model row carries its selector as a drill-down button",
  );
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /histModel = b\.dataset\.histmodel;/,
    "the click sets the view's model filter",
  );
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /&model=" \+ encodeURIComponent\(model\)/,
    "the refetch carries the selector as the model query",
  );
  const endpoints = fileUnder(ROOT, "src/gui/gui-history-endpoints.ts");
  assert.match(endpoints, /runRowsOnModels/, "the endpoint filters through the shared model rule");
});

test("the Newest failure button opens the newest failing run of any role, the history --last --result problems twin", () => {
  // The row: "its Newest failure button opens the newest failing run of any role, the
  // `history --last --result problems` twin". The toolbar carries the button, wired to
  // openHistNewest, which asks the role-less last endpoint for the problems class — the same
  // resolution the CLI's `history --last --result problems` performs — and the card the
  // button pins names the any-role scope the row claims.
  assert.match(
    historyRow(),
    /its Newest failure button opens the newest failing run of any role, the `history --last --result problems` twin/,
  );
  assert.match(GUI_CLIENT_HISTORY_JS, /id='histnewest'>Newest failure<\/button>/, "the toolbar carries the button");
  assert.match(
    GUI_CLIENT_HISTORY_JS,
    /\$\("histnewest"\)\.addEventListener\("click", \(\) => openHistNewest\(\)\)/,
    "the button wires its click to openHistNewest",
  );
  assert.match(
    GUI_CLIENT_HISTORY_DETAIL_JS,
    /getJson\("\/api\/run\?last=1&result=problems"\)/,
    "the handler asks the role-less last endpoint for the problems class",
  );
  assert.match(
    GUI_CLIENT_HISTORY_DETAIL_JS,
    /Newest failure of any role/,
    "the pinned card names the any-role scope the row claims",
  );
});
