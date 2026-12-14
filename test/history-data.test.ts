import test from "node:test";
import assert from "node:assert/strict";
import type { HarnessEvent } from "../src/events/events.js";
import { readRunRowsSince, summarizeRunRows, summarizeRunRowsByModel, runRowCells, runRows, runRowsMatchingGrep, runRowsOnModels, type HistorySummaryRow, type RunRow } from "../src/history/history-data.js";
import { renderSummary } from "../src/history/history-render.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { writeEvents } from "./fixtures/log-fixtures.js";

// The `src/history/history-data.ts` unit tests: the pure runRows collector's pairing,
// filtering, bounding, and usage/detail rendering, plus the `history --since` collector.
// readRunRowsSince reuses the pure runRows over a day-keyed window read (event-window.ts),
// filters the window's events to the cutoff, and reports coverage with the same predicate
// cmdLogs consults. These tests pin the window's composition — what crosses the cutoff, what
// pairs across it, and what `covered` claims — against a log seeded relative to the reader's
// own clock. Cutoff-sensitive fixtures sit minutes away from the cutoff so a few ms of clock
// drift between seeding and the read cannot flip an assertion.

const TWO_HOURS = 7_200_000;
const MIN = 60_000;
// The since-window the spanning-pin tests read through: one hour back from the reader's
// own clock, so the cutoff sits mid-window and a few ms of drift between seeding and the
// read cannot move an event across it.
const SINCE = 60 * MIN;

function endEvent(over: Partial<HarnessEvent>): HarnessEvent {
  return { ts: 0, source: "feature", type: "run_end", run: 1, result: "changed", ...over } as HarnessEvent;
}

function startEvent(over: Partial<HarnessEvent>): HarnessEvent {
  return { ts: 0, source: "feature", type: "run_start", run: 1, ...over } as HarnessEvent;
}

test("runRowsMatchingGrep matches the canonical unpadded row line, run_end-prefixed", () => {
  // The shared haystack `tumwater history --grep` and the dashboard's /api/history?grep both
  // filter through: the row exactly as renderRow prints it when it is the widest row in each
  // column (padToWidth is the identity), with the raw event type in front so `run_end` is
  // greppable the way logs --grep's haystack carries e.type. A pattern is matched as a
  // substring of that line, so the whole line matching pins its exact text.
  const row: RunRow = {
    ts: 1,
    time: "2026-10-10 12:00:00",
    role: "feature",
    run: 7,
    result: "changed",
    model: "acme/m1",
    durationMs: 45_000,
    tokens: 1234,
    costUsd: 0.5,
    usage: "1234 tok · $0.50",
    detail: "added a widget",
  };
  const line = "run_end 2026-10-10 12:00:00  feature  #7  merged  acme/m1  45s  1234 tok · $0.50  added a widget feature changed";
  assert.equal(runRowsMatchingGrep([row], line).length, 1);
  assert.equal(runRowsMatchingGrep([row], `${line}x`).length, 0);
  // A row whose run_end lost its start keeps the em dash the renderer shows — not a
  // fabricated duration; the trailing empty cells trim away exactly as renderRow's trimEnd does.
  const unpaired: RunRow = { ...row, durationMs: null, usage: "", detail: "" };
  assert.equal(runRowsMatchingGrep([unpaired], "run_end 2026-10-10 12:00:00  feature  #7  merged  acme/m1  — feature changed").length, 1);
  assert.equal(runRowsMatchingGrep([unpaired], "45s").length, 0);
});

test("a corrupt event's role renders as ? like the reports", () => {
  // eventRole's "?" rule (the usage report and failure digest already apply it); the row
  // used to carry String(undefined)'s literal "undefined", which the history table and the
  // GUI's /api/history rows printed.
  const rows = runRows([{ ts: 1, type: "run_end", run: 1, result: "changed" } as never], 10, null);
  assert.equal(rows[0]!.role, "?");
});

test("a corrupt event's run reads as 0, never NaN", () => {
  // The row's run used to be Number(e.run) raw: a torn or hand-edited run_end rendered
  // "#NaN" in the table and shipped JSON null (JSON.stringify(NaN)) in /api/history.
  for (const runNumber of [undefined, NaN, Infinity, "oops"] as const) {
    const rows = runRows([endEvent({ run: runNumber } as never)], 10, null);
    assert.equal(rows[0]!.run, 0);
  }
});

test("a corrupt run_end outcome renders as ?, never undefined", () => {
  // The result cell used String(e.result) raw: a torn or hand-edited run_end rendered the
  // literal "undefined" in the history table and /api/history rows. It now rides the shared
  // outcomeText, matching the role's and run's corrupt-field rule.
  for (const result of [undefined, 7, null] as const) {
    const rows = runRows([endEvent({ result } as never)], 10, null);
    assert.equal(rows[0]!.result, "?");
  }
});

test("a queued run's torn merge outcome reads as its type default, never [object Object]", () => {
  // resolveQueuedResult read the merge outcome's result through String(), so a torn or
  // hand-edited `merged` event whose result parsed to an object rendered the literal
  // "[object Object]" in the history table and /api/history. The shared textOr read falls
  // back to the merged type's own default instead.
  const events = [
    { ts: 40, source: "feature", type: "merge_queued", commit: "sha1", summary: "work" },
    { ts: 42, source: "feature", type: "run_end", run: 1, result: "queued", summary: "work" },
    { ts: 50, source: "feature", type: "merge_done", commit: "sha1", result: { torn: true } },
  ] as never;
  const rows = runRows(events, 10, null);
  assert.equal(rows[0]!.result, "changed");
});

test("a torn summary falls back to the run's error, never [object Object]", () => {
  // The detail cell read String(e.summary ?? e.error): a summary that parsed to an object is
  // not nullish, so the real error was hidden behind "[object Object]". textOr reads the
  // summary as no text and falls through to the error.
  const rows = runRows(
    [endEvent({ summary: { torn: true }, error: "disk full" } as never)],
    10,
    null,
  );
  assert.equal(rows[0]!.detail, "disk full");
});

test("runRows pairs each run_end with its run_start for the duration", () => {
  const rows = runRows(
    [
      startEvent({ ts: 1000, source: "feature", run: 1 }),
      endEvent({ ts: 46_000, source: "feature", run: 1, summary: "tidy up" }),
    ],
    20,
    null,
  );
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  assert.equal(row.role, "feature");
  assert.equal(row.run, 1);
  assert.equal(row.result, "changed");
  assert.equal(row.durationMs, 45_000); // 45s, not 46s: measured from the start event.
  assert.equal(row.detail, "tidy up");
});

test("runRows names the model its run_start carried, or none when the start is absent or unnamed", () => {
  // A run_start's model is the selector string (a per-role override, fallback, or primary);
  // the row carries it into the cells and the grep haystack so every surface can name it.
  const rows = runRows(
    [
      startEvent({ ts: 1000, source: "feature", run: 1, model: "acme/m1" }),
      endEvent({ ts: 2000, source: "feature", run: 1, result: "changed", summary: "tidy" }),
    ],
    20,
    null,
  );
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  assert.equal(row.model, "acme/m1");
  assert.equal(runRowCells(row).model, "acme/m1");
  assert.equal(runRowsMatchingGrep([row], "acme/m1").length, 1);
  // A run_end whose start is absent (rotation cut it) names no model — an empty cell, never
  // a fabricated selector.
  const unpaired = runRows([endEvent({ ts: 5000, run: 2, result: "skipped" })], 20, null);
  assert.equal(unpaired[0]!.model, null);
  assert.equal(runRowCells(unpaired[0]!).model, "");
  // A run_start that carried no model names none, even though the start is present.
  const unnamed = runRows(
    [
      startEvent({ ts: 1000, source: "feature", run: 3 }),
      endEvent({ ts: 2000, source: "feature", run: 3, result: "changed" }),
    ],
    20,
    null,
  );
  assert.equal(unnamed[0]!.model, null);
  assert.equal(runRowCells(unnamed[0]!).model, "");
});

test("runRows renders no duration when the run's start is outside the scanned window", () => {
  // A skipped run never logs run_start; log rotation can drop an older start too. Neither
  // may claim a duration.
  const rows = runRows([endEvent({ ts: 5000, run: 2, result: "skipped" })], 20, null);
  assert.equal(rows[0]!.durationMs, null);
  assert.equal(rows[0]!.result, "skipped");
});

test("runRows returns the newest limit rows, newest first, and filters by role", () => {
  const events = [
    startEvent({ ts: 1000, source: "feature", run: 1 }),
    endEvent({ ts: 2000, source: "feature", run: 1 }),
    endEvent({ ts: 3000, source: "clean", run: 1, result: "no_change" }),
    endEvent({ ts: 4000, source: "feature", run: 2, result: "error", error: "boom" }),
    endEvent({ ts: 5000, source: "feature", run: 3, result: "no_change" }),
  ];
  assert.deepEqual(
    runRows(events, 2, null).map((r) => [r.role, r.run, r.result]),
    [
      ["feature", 3, "no_change"],
      ["feature", 2, "error"],
    ],
  );
  // The error row's detail is the error; the summary-less no_change row has none.
  const all = runRows(events, 20, null);
  assert.equal(all[1]!.detail, "boom");
  assert.equal(all[0]!.detail, "");
  // --role narrows to one role, ends and starts alike: the clean run vanishes, and feature's
  // durations still pair.
  const scoped = runRows(events, 20, "clean");
  assert.deepEqual(scoped.map((r) => [r.role, r.run]), [["clean", 1]]);
  const feature = runRows(events, 20, "feature");
  assert.equal(feature.length, 3);
  assert.equal(feature[2]!.durationMs, 1000); // run 1 still paired within the scoped window.
});

test("runRows keeps a base id's instances only under the withInstances scope", () => {
  const events = [
    endEvent({ ts: 1000, source: "feature", run: 1 }),
    endEvent({ ts: 2000, source: "feature-2", run: 1 }),
    endEvent({ ts: 3000, source: "clean", run: 1, result: "no_change" }),
  ];
  const ids = (rows: RunRow[]) => rows.map((r) => `${r.role}#${r.run}`);
  // A string or list scope keeps the exact id: `feature` drops feature-2's run.
  assert.deepEqual(ids(runRows(events, 10, "feature")), ["feature#1"]);
  assert.deepEqual(ids(runRows(events, 10, ["feature"])), ["feature#1"]);
  // The withInstances form keeps the base id's instances, newest first, and still drops clean.
  assert.deepEqual(ids(runRows(events, 10, { withInstances: ["feature"] })), ["feature-2#1", "feature#1"]);
  // An instance id under the same form names only itself.
  assert.deepEqual(ids(runRows(events, 10, { withInstances: ["feature-2"] })), ["feature-2#1"]);
});

test("runRows inserts prompt total and cache share between output tokens and cost", () => {
  const full = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 1234, costUsd: 0.5, promptTokens: 46_500, cacheReadTokens: 31_000, preEditPromptTokens: 12_000 })],
    20,
    null,
  )[0]!;
  assert.equal(full.usage, "1234 tok · 46.5k prompt tok (67% cached · 26% pre-edit) · $0.50");
  // Prompt-only run: no output tokens or cost, no leading separator.
  const promptOnly = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46_500, cacheReadTokens: 31_000, preEditPromptTokens: 12_000 })],
    20,
    null,
  )[0]!;
  assert.equal(promptOnly.usage, "46.5k prompt tok (67% cached · 26% pre-edit)");
  // Pre-edit-only run: no cache reading.
  const preEditOnly = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46_500, preEditPromptTokens: 12_000 })],
    20,
    null,
  )[0]!;
  assert.equal(preEditOnly.usage, "46.5k prompt tok (26% pre-edit)");
  // Pre-edit above the prompt total clamps to 100%.
  const preEditClamped = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46_500, preEditPromptTokens: 50_000 })],
    20,
    null,
  )[0]!;
  assert.equal(preEditClamped.usage, "46.5k prompt tok (100% pre-edit)");
  // Prompt total with no cache reading: no parenthetical.
  const noCache = runRows([endEvent({ ts: 1000, run: 1, promptTokens: 46_500 })], 20, null)[0]!;
  assert.equal(noCache.usage, "46.5k prompt tok");
  // Cache reading above the prompt total clamps to 100%.
  const clamped = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46_500, cacheReadTokens: 50_000 })],
    20,
    null,
  )[0]!;
  assert.equal(clamped.usage, "46.5k prompt tok (100% cached)");
  // A run with no prompt reading keeps today's output-token/cost string byte-identically.
  const noPrompt = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 1234, costUsd: 0.5 })],
    20,
    null,
  )[0]!;
  assert.equal(noPrompt.usage, "1234 tok · $0.50");
});

test("runRows shows tokens and cost only when the event carries them", () => {
  const withUsage = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 1234, costUsd: 0.5 })],
    20,
    null,
  )[0]!;
  assert.equal(withUsage.usage, "1234 tok · $0.50");
  const bare = runRows([endEvent({ ts: 1000, run: 1 })], 20, null)[0]!;
  assert.equal(bare.usage, "");
  const zero = runRows([endEvent({ ts: 1000, run: 1, tokens: 0, costUsd: 0 })], 20, null)[0]!;
  assert.equal(zero.usage, "");
});

test("runRows adds prompt tokens and cache share to the Usage cell", () => {
  const full = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 1234, costUsd: 0.5, promptTokens: 46500, cacheReadTokens: 31000, preEditPromptTokens: 12000 })],
    20,
    null,
  )[0]!;
  assert.equal(full.usage, "1234 tok · 46.5k prompt tok (67% cached · 26% pre-edit) · $0.50");

  const promptOnly = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46500, cacheReadTokens: 31000, preEditPromptTokens: 12000 })],
    20,
    null,
  )[0]!;
  assert.equal(promptOnly.usage, "46.5k prompt tok (67% cached · 26% pre-edit)");

  const preEditOnly = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46500, preEditPromptTokens: 12000 })],
    20,
    null,
  )[0]!;
  assert.equal(preEditOnly.usage, "46.5k prompt tok (26% pre-edit)");

  const preEditClamped = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 100, preEditPromptTokens: 200 })],
    20,
    null,
  )[0]!;
  assert.equal(preEditClamped.usage, "100 prompt tok (100% pre-edit)");

  const noCache = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 46500 })],
    20,
    null,
  )[0]!;
  assert.equal(noCache.usage, "46.5k prompt tok");

  const clamped = runRows(
    [endEvent({ ts: 1000, run: 1, promptTokens: 100, cacheReadTokens: 200 })],
    20,
    null,
  )[0]!;
  assert.equal(clamped.usage, "100 prompt tok (100% cached)");

  const noPrompt = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 1234, costUsd: 0.5 })],
    20,
    null,
  )[0]!;
  assert.equal(noPrompt.usage, "1234 tok · $0.50");
});

test("runRows carries a positive peakContextTokens and omits an absent or zero one", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, peakContextTokens: 96_000 }),
      endEvent({ ts: 2000, run: 2 }),
      endEvent({ ts: 3000, run: 3, peakContextTokens: 0 }),
    ],
    20,
    null,
  );
  // Newest first: the zero-peak run, then the no-peak run, then the peak-carrying run.
  assert.equal(rows[2]!.peakContextTokens, 96_000);
  // A peak-less (or zero) run_end keeps today's exact row, so `history --json` shape is
  // unchanged for a run that reported none.
  assert.equal("peakContextTokens" in rows[0]!, false);
  assert.equal("peakContextTokens" in rows[1]!, false);
});

test("runRows carries a positive checkpointCompactions clamped to compactions", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, compactions: 2, checkpointCompactions: 1 }),
      endEvent({ ts: 2000, run: 2, compactions: 2, checkpointCompactions: 5 }),
      endEvent({ ts: 3000, run: 3, compactions: 2 }),
    ],
    20,
    null,
  );
  assert.equal(rows[2]!.checkpointCompactions, 1);
  assert.equal(rows[1]!.checkpointCompactions, 2);
  assert.equal("checkpointCompactions" in rows[0]!, false);
});

test("runRows carries a positive compactions and omits an absent or zero one", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, compactions: 2 }),
      endEvent({ ts: 2000, run: 2 }),
      endEvent({ ts: 3000, run: 3, compactions: 0 }),
    ],
    20,
    null,
  );
  // Newest first; oldest (run 1) carries the count.
  assert.equal(rows[2]!.compactions, 2);
  assert.equal("compactions" in rows[0]!, false);
  assert.equal("compactions" in rows[1]!, false);
});

test("runRows carries a run's context cut-off and marks its result cell", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, result: "no_change", cutOff: true }),
      endEvent({ ts: 3000, run: 3, result: "no_change" }),
    ],
    20,
    null,
  );
  // Oldest-first input (runRows's contract, as readEvents yields); the output is newest
  // first, so rows[0] is the plain newest run and rows[1] the older cut-off one.
  assert.equal("cutOff" in rows[0]!, false);
  assert.equal(rows[1]!.cutOff, true);
  assert.equal(runRowCells(rows[0]!).result, "no change");
  assert.equal(runRowCells(rows[1]!).result, "no change (cut off)");
  assert.equal(runRowsMatchingGrep([rows[0]!], "cut off").length, 0);
  assert.equal(runRowsMatchingGrep([rows[1]!], "cut off").length, 1);
});

test("runRows carries self-check-reverted flags and marks the result cell", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, result: "no_change", selfCheckReverted: true }),
      endEvent({ ts: 3000, run: 2, result: "no_change", cutOff: true, selfCheckReverted: true }),
      endEvent({ ts: 4000, run: 3, result: "no_change" }),
    ],
    20,
    null,
  );
  assert.equal("selfCheckReverted" in rows[0]!, false);
  assert.equal(rows[1]!.selfCheckReverted, true);
  assert.equal(rows[2]!.selfCheckReverted, true);
  assert.equal(runRowCells(rows[0]!).result, "no change");
  assert.equal(runRowCells(rows[1]!).result, "no change (cut off) (self-check reverted)");
  assert.equal(runRowCells(rows[2]!).result, "no change (self-check reverted)");
  assert.equal(runRowsMatchingGrep([rows[2]!], "self-check reverted").length, 1);
  assert.equal(runRowsMatchingGrep([rows[0]!], "self-check reverted").length, 0);
});

test("runRows carries high-friction flags and marks the result cell", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, result: "changed", highFriction: true }),
      endEvent({ ts: 3000, run: 2, result: "no_change", cutOff: true, selfCheckReverted: true, highFriction: true }),
      endEvent({ ts: 4000, run: 3, result: "changed" }),
    ],
    20,
    null,
  );
  // Newest first: the plain run carries no flag, the flagged runs carry it.
  assert.equal("highFriction" in rows[0]!, false);
  assert.equal(rows[1]!.highFriction, true);
  assert.equal(rows[2]!.highFriction, true);
  // The suffix rides after the outcome label and after any sibling flags.
  assert.equal(runRowCells(rows[0]!).result, "merged");
  assert.equal(runRowCells(rows[1]!).result, "no change (cut off) (self-check reverted) (high friction)");
  assert.equal(runRowCells(rows[2]!).result, "merged (high friction)");
  // The same cells feed the grep haystack, so --grep finds the marker the way it finds
  // "(cut off)".
  assert.equal(runRowsMatchingGrep([rows[1]!], "high friction").length, 1);
  assert.equal(runRowsMatchingGrep([rows[0]!], "high friction").length, 0);
});

test("runRows collapses and truncates the detail to keep the row one line", () => {
  const rows = runRows(
    [endEvent({ ts: 1000, run: 1, summary: "wrapped  across\nmany   lines" })],
    20,
    null,
  );
  assert.equal(rows[0]!.detail, "wrapped across many lines");
  const long = runRows([endEvent({ ts: 1000, run: 1, summary: "x".repeat(200) })], 20, null);
  assert.ok(long[0]!.detail.length < 200);
  assert.ok(long[0]!.detail.endsWith("…"));
});

test("a missing or empty log reads as no rows over a covered window", () => {
  const missing = tmpdir();
  assert.deepEqual(readRunRowsSince(missing, TWO_HOURS, null), { rows: [], covered: true });

  const empty = tmpdir();
  writeEvents(empty, []);
  assert.deepEqual(readRunRowsSince(empty, TWO_HOURS, null), { rows: [], covered: true });
});

test("rows keep the in-window runs, newest first, and drop everything before the cutoff", () => {
  const root = tmpdir();
  const cutoff = Date.now() - TWO_HOURS;
  // The log is append-only chronological: the pre-cutoff run rides first.
  writeEvents(root, [
    endEvent({ ts: cutoff - MIN, run: 1, result: "no_change" }),
    endEvent({ ts: Date.now() - 30 * MIN, run: 2 }),
    endEvent({ ts: Date.now() - 10 * MIN, run: 3, summary: "latest work" }),
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(
    rows.map((r) => [r.run, r.result, r.detail]),
    [
      [3, "changed", "latest work"],
      [2, "changed", ""],
    ],
  );
});

test("a run spanning the cutoff renders a dash: the ts filter removes its start too", () => {
  const root = tmpdir();
  // One clock read per test, every ts derived from it (the BUGS.md 2026-09-30 strictEqual
  // flake in the --role test below was exactly this shape: a durationMs asserted at an exact
  // value while its two ts reads were independent Date.now() calls, so a clock slew between
  // them jitters the span). A span is now exact arithmetic on one base.
  const base = Date.now();
  const t = (mins: number) => base - mins * MIN;
  const cutoff = base - TWO_HOURS;
  writeEvents(root, [
    // Started before the cutoff, ended inside it: the window's ts filter drops the start,
    // so the row must show the dash, not a duration spanning the cutoff.
    startEvent({ ts: cutoff - MIN, run: 1 }),
    endEvent({ ts: t(10), run: 1 }),
    // Fully inside the window: still paired, still timed.
    startEvent({ ts: t(30), run: 2 }),
    endEvent({ ts: t(20), run: 2 }),
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.run, 2);
  assert.equal(rows[0]!.durationMs, 10 * MIN);
  assert.equal(rows[1]!.run, 1);
  assert.equal(rows[1]!.durationMs, null);
});

test("a run_end with a corrupt ts renders the em dash time, never NaN", () => {
  // The history table renders row.time unguarded; a corrupt ts reached it as
  // `NaN-NaN-NaN NaN:NaN:NaN`. formatTimestamp now owns that guard, so the row time is safe
  // for both a non-finite number and a non-numeric JSON field.
  const rows = runRows(
    [endEvent({ ts: NaN, run: 1 }), endEvent({ ts: "oops" as never, run: 2 })],
    10,
    null,
  );
  assert.deepEqual(
    rows.map((r) => [r.run, r.time]),
    [
      [2, "—"],
      [1, "—"],
    ],
  );
});

test("--role narrows the window to one role", () => {
  const root = tmpdir();
  // One clock read (see the span test above): the durationMs assertion at the bottom is
  // exact arithmetic on this base, not a difference of two independent Date.now() calls.
  const base = Date.now();
  const t = (mins: number) => base - mins * MIN;
  writeEvents(root, [
    startEvent({ ts: t(30), source: "feature", run: 1 }),
    endEvent({ ts: t(20), source: "feature", run: 1 }),
    endEvent({ ts: t(15), source: "clean", run: 1, result: "no_change" }),
    endEvent({ ts: t(5), source: "clean", run: 2, result: "changed" }),
  ]);
  const all = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(all.rows.map((r) => [r.role, r.run]), [
    ["clean", 2],
    ["clean", 1],
    ["feature", 1],
  ]);
  const clean = readRunRowsSince(root, TWO_HOURS, "clean");
  assert.deepEqual(clean.rows.map((r) => [r.role, r.run]), [
    ["clean", 2],
    ["clean", 1],
  ]);
  // The role filter scoping starts as well: the feature run still pairs within its rows.
  const feature = readRunRowsSince(root, TWO_HOURS, "feature");
  assert.equal(feature.rows[0]!.durationMs, 10 * MIN);
});

test("a queued run resolves to its change's merge outcome — merged or merge_failed (BUGS.md 2026-09-30)", () => {
  const root = tmpdir();
  const t = (mins: number) => Date.now() - mins * MIN;
  // The real order: merge_queued is logged DURING the run (before its run_end); the merge
  // slot logs merge_done/merge_failed with the same commit sha later.
  writeEvents(root, [
    { ts: t(50), source: "feature", type: "run_start", run: 1 },
    { ts: t(49), source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: t(48), source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: t(40), source: "feature", type: "merge_done", commit: "sha1", result: "changed" },
    { ts: t(30), source: "feature", type: "run_start", run: 2 },
    { ts: t(29), source: "feature", type: "merge_queued", commit: "sha2", summary: "work two" },
    { ts: t(28), source: "feature", type: "run_end", run: 2, result: "queued", summary: "work two" },
    { ts: t(20), source: "feature", type: "merge_failed", commit: "sha2", result: "merge_conflict" },
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  // Each queued row joins its OWN change: the newest merge_queued at or before its run_end,
  // then the FINAL same-sha merge outcome after that pin — never the other run's.
  assert.deepEqual(
    rows.map((r) => [r.run, r.result, r.detail]),
    [
      [2, "merge_conflict", "work two"],
      [1, "changed", "work one"],
    ],
  );
});

test("a heldOnBranch run_end is not joined, and the earlier queued run keeps its own verdict (interlock relief 1/4)", () => {
  const root = tmpdir();
  const t = (mins: number) => Date.now() - mins * MIN;
  // The role's first change is queued (merge_queued sha1). While it waits, the scheduler-admitted
  // relief run (part 1/4) commits but holds on the branch: its run_end carries heldOnBranch and
  // must not claim sha1's pin or verdict. The first run still resolves to its own merge.
  writeEvents(root, [
    { ts: t(50), source: "feature", type: "run_start", run: 1 },
    { ts: t(49), source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: t(48), source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: t(47), source: "feature", type: "run_start", run: 2 },
    { ts: t(46), source: "feature", type: "run_end", run: 2, result: "queued", summary: "work two", heldOnBranch: true },
    { ts: t(40), source: "feature", type: "merge_done", commit: "sha1", result: "changed" },
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(
    rows.map((r) => [r.run, r.result, r.detail]),
    [
      // The held run keeps its raw queued label — it enqueued nothing, so nothing claims the pin.
      [2, "queued", "work two"],
      // The earlier queued run still gets its own pin's verdict: a merge is not stolen from it.
      [1, "changed", "work one"],
    ],
  );
});

test("a queued run resolves past a rebased retriable failure to the recovery's merged verdict (BUGS.md 2026-10-10)", () => {
  const root = tmpdir();
  const t = (mins: number) => Date.now() - mins * MIN;
  // A retriable merge failure (merge_blocked) keeps the pin. When main moved first, the
  // verification's syncPinToMain rebased the ref before the gate, so recovery re-enqueues the
  // REBASED sha (sha2) while the failed attempt logged its authored sha (sha1), and the recovery's
  // `merged` logs sha2. The authoring run's row must read the FINAL outcome ("changed"),
  // not latch sha1's first, non-terminal failure; the recovery run's row reads the attempt it
  // re-queued (sha1's merge_blocked), so each attempt's verdict shows on exactly one row.
  writeEvents(root, [
    { ts: t(50), source: "feature", type: "run_start", run: 1 },
    { ts: t(49), source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: t(48), source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: t(40), source: "feature", type: "merge_failed", commit: "sha1", result: "merge_blocked" },
    { ts: t(30), source: "feature", type: "run_start", run: 2 },
    { ts: t(29), source: "feature", type: "merge_queued", commit: "sha2", summary: "recovered leftover work from feature: work one" },
    { ts: t(28), source: "feature", type: "run_end", run: 2, result: "queued", summary: "recovered leftover work from feature: work one" },
    { ts: t(20), source: "feature", type: "merge_done", commit: "sha2", result: "changed" },
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(
    rows.map((r) => [r.run, r.result]),
    [
      [2, "merge_blocked"],
      [1, "changed"],
    ],
  );
});

test("while a re-queued attempt is pending, the recovery row shows the failure and the authoring row waits to merge", () => {
  const root = tmpdir();
  const t = (mins: number) => Date.now() - mins * MIN;
  // The rebased recovery pin is enqueued but has no outcome yet. Its retriable failure shows
  // once, on the recovery run's row (the attempt that run re-queued); the authoring row, whose
  // change is waiting to merge again, keeps the raw "queued" label rather than repeating it.
  writeEvents(root, [
    { ts: t(50), source: "feature", type: "run_start", run: 1 },
    { ts: t(49), source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: t(48), source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: t(40), source: "feature", type: "merge_failed", commit: "sha1", result: "merge_blocked" },
    { ts: t(30), source: "feature", type: "run_start", run: 2 },
    { ts: t(29), source: "feature", type: "merge_queued", commit: "sha2", summary: "recovered leftover work from feature: work one" },
    { ts: t(28), source: "feature", type: "run_end", run: 2, result: "queued", summary: "recovered leftover work from feature: work one" },
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(
    rows.map((r) => [r.run, r.result]),
    [
      [2, "merge_blocked"],
      [1, "queued"],
    ],
  );
});

test("a change re-queued after seven review timeouts and then rejected reads each attempt once (feature-3, 2026-10-18)", () => {
  // The live team's feature-3 runs 253–260: run 253 authored a change (204 min); its review
  // timed out, and each of runs 254–259 — leftover recovery, a second of re-queueing and no
  // work — re-queued it, only for that review to time out too; run 260's re-queue was finally
  // rejected. Recovery rebased the ref twice (sha0 → sha1 → sha2) and then re-queued sha2
  // unchanged four times. The rows used to read "rejected in review" on all eight runs; they
  // must read the rejection once (the authoring run, the change's final verdict) and each of
  // the seven timeouts once (the recovery run that re-queued it).
  const subject = "resolve all remaining conflict markers in the 7 objection files, keeping main's content";
  const recovered = `recovered leftover work from feature-3: ${subject}`;
  const shas = ["sha0", "sha0", "sha1", "sha2", "sha2", "sha2", "sha2", "sha2"];
  const events: HarnessEvent[] = [];
  let ts = 1_000_000;
  shas.forEach((sha, i) => {
    const run = 253 + i;
    const summary = i === 0 ? subject : recovered;
    events.push({ ts: (ts += 1_000), source: "feature-3", type: "run_start", run } as HarnessEvent);
    events.push({ ts: (ts += i === 0 ? 12_224_000 : 200), source: "feature-3", type: "merge_queued", commit: sha, summary } as HarnessEvent);
    events.push({ ts: (ts += 50), source: "feature-3", type: "run_end", run, result: "queued", summary } as HarnessEvent);
    const last = i === shas.length - 1;
    events.push(
      last
        ? ({ ts: (ts += 1_700_000), source: "feature-3", type: "review_rejected", head: sha, reasons: ["stale archive duplicates"] } as HarnessEvent)
        : ({ ts: (ts += 3_000_000), source: "feature-3", type: "review_failed", head: sha, message: "timed out after 1800s" } as HarnessEvent),
    );
    events.push({ ts: (ts += 100), source: "feature-3", type: "merge_failed", commit: sha, result: last ? "rejected" : "review_error", summary } as HarnessEvent);
  });
  const rows = runRows(events, 20, "feature-3");
  assert.deepEqual(
    rows.map((r) => [r.run, r.result]),
    [
      [260, "review_error"],
      [259, "review_error"],
      [258, "review_error"],
      [257, "review_error"],
      [256, "review_error"],
      [255, "review_error"],
      [254, "review_error"],
      [253, "rejected"],
    ],
  );
  // What the CLI table and the dashboard drawer print: seven timeouts, one rejection.
  const labels = rows.map((r) => runRowCells(r).result);
  assert.equal(labels.filter((l) => l === "review failed").length, 7);
  assert.deepEqual(labels.filter((l) => l === "rejected in review"), ["rejected in review"]);
  // The summary counts them the same way: eight problem runs, none of them merges.
  const { total } = summarizeRunRows(rows);
  assert.deepEqual([total.runs, total.problems, total.changes], [8, 8, 0]);
});

test("a recovery pin after a change that ended is a fresh change's first attempt, read by the authoring rule", () => {
  // Leftover recovery also adopts a commit a crash left unpinned, so its re-queue can be a
  // change's FIRST pin: the previous pin's attempt ended (rejected), so there is no kept
  // attempt this run re-queued. Its row takes its own change's final verdict, never the
  // previous change's rejection.
  const events: HarnessEvent[] = [
    { ts: 1_000, source: "feature", type: "run_start", run: 1 },
    { ts: 1_100, source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: 1_200, source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: 1_300, source: "feature", type: "merge_failed", commit: "sha1", result: "rejected" },
    { ts: 2_000, source: "feature", type: "run_start", run: 2 },
    { ts: 2_100, source: "feature", type: "merge_queued", commit: "sha2", summary: "recovered leftover work from feature: work two" },
    { ts: 2_200, source: "feature", type: "run_end", run: 2, result: "queued", summary: "recovered leftover work from feature: work two" },
    { ts: 2_300, source: "feature", type: "merge_failed", commit: "sha2", result: "merge_conflict" },
    { ts: 3_000, source: "feature", type: "run_start", run: 3 },
    { ts: 3_100, source: "feature", type: "merge_queued", commit: "sha3", summary: "recovered leftover work from feature: work two" },
    { ts: 3_200, source: "feature", type: "run_end", run: 3, result: "queued", summary: "recovered leftover work from feature: work two" },
    { ts: 3_300, source: "feature", type: "merge_done", commit: "sha3", result: "changed" },
  ];
  assert.deepEqual(
    runRows(events, 20, null).map((r) => [r.run, r.result]),
    [
      [3, "merge_conflict"],
      [2, "changed"],
      [1, "rejected"],
    ],
  );
});

test("a retriable verdict is not swept up by the next FRESH change's merge (BUGS.md 2026-10-10)", () => {
  const root = tmpdir();
  const t = (mins: number) => Date.now() - mins * MIN;
  // A retriable failure keeps the pin, but the same role can queue a fresh change before the
  // recovery re-enqueue lands (e.g. a conflict-cap discard starts new work). The walk must stop
  // at that fresh, non-recovery pin and keep the retriable verdict — never crediting the fresh
  // change's later merge to the authoring run.
  writeEvents(root, [
    { ts: t(50), source: "feature", type: "run_start", run: 1 },
    { ts: t(49), source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: t(48), source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: t(40), source: "feature", type: "merge_failed", commit: "sha1", result: "merge_blocked" },
    { ts: t(30), source: "feature", type: "run_start", run: 2 },
    { ts: t(29), source: "feature", type: "merge_queued", commit: "sha2", summary: "work two" },
    { ts: t(28), source: "feature", type: "run_end", run: 2, result: "queued", summary: "work two" },
    { ts: t(20), source: "feature", type: "merge_done", commit: "sha2", result: "changed" },
  ]);
  const { rows } = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(
    rows.map((r) => [r.run, r.result]),
    [
      [2, "changed"],
      [1, "merge_blocked"],
    ],
  );
});

test("a queued run whose pin sits before the --since cutoff still resolves (BUGS.md 2026-09-30)", () => {
  const root = tmpdir();
  // Run 1 SPANS the cutoff: its run_start and merge_queued pin sit before it, its run_end
  // and merge outcome after it. The row set (ts-filtered at the cutoff) keeps the run_end
  // and the outcome but cuts the pin — so the join reads wider evidence (RUN_ROW_JOIN_BACK
  // SLACK_MS) for the pins and claims them only while the row's run block is whole there.
  // Run 2 sits fully inside the window; both changes merge, so both rows must resolve.
  const cutoff = Date.now() - SINCE;
  const before = (mins: number) => cutoff - mins * MIN;
  const after = (mins: number) => cutoff + mins * MIN;
  writeEvents(root, [
    { ts: before(6), source: "feature", type: "run_start", run: 1 },
    { ts: before(5), source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: after(1), source: "feature", type: "run_end", run: 1, result: "queued", summary: "work one" },
    { ts: after(2), source: "feature", type: "merge_done", commit: "sha1", result: "changed" },
    { ts: after(3), source: "feature", type: "run_start", run: 2 },
    { ts: after(4), source: "feature", type: "merge_queued", commit: "sha2", summary: "work two" },
    { ts: after(5), source: "feature", type: "run_end", run: 2, result: "queued", summary: "work two" },
    { ts: after(10), source: "feature", type: "merge_done", commit: "sha2", result: "changed" },
  ]);
  const { rows } = readRunRowsSince(root, SINCE, null);
  assert.deepEqual(
    rows.map((r) => [r.run, r.result, r.detail]),
    [
      [2, "changed", "work two"],
      [1, "changed", "work one"],
    ],
  );
});

test("a queued row whose run_start predates the join read's floor keeps the raw label", () => {
  // The guard, unit-pinned on the pure collector: a row whose run block is not whole in the
  // join set (here the floor sits between the run_start and the pin) cannot prove its own
  // pin survived the read, and a pre-cutoff run's pin IS in the join set — claiming it would
  // join another change's merge. Conservative fallback: the raw label.
  const events: HarnessEvent[] = [
    { ts: 1_000, source: "feature", type: "run_start", run: 1 },
    { ts: 1_100, source: "feature", type: "merge_queued", commit: "shaOld", summary: "old work" },
    { ts: 1_200, source: "feature", type: "run_end", run: 1, result: "no_change", summary: "old work" },
    { ts: 2_000, source: "feature", type: "run_start", run: 2 },
    { ts: 2_100, source: "feature", type: "merge_queued", commit: "sha1", summary: "work one" },
    { ts: 2_200, source: "feature", type: "run_end", run: 2, result: "queued", summary: "work one" },
    { ts: 2_500, source: "feature", type: "merge_done", commit: "sha1", result: "changed" },
  ];
  // The row set is the ts-filtered tail the since scan would keep (run 1 dropped as
  // pre-cutoff); the join set is the unfiltered read, floor between run 2's start and pin.
  const rowEvents = events.filter((e) => e.ts >= 1_500);
  const rows = runRows(rowEvents, rowEvents.length, null, { events, floorTs: 2_050 });
  assert.deepEqual(rows.map((r) => [r.run, r.result]), [[2, "queued"]]);
  // The same rows with a floor BELOW run 2's start resolve normally: the guard only bites
  // when the join read may have cut the run's own block.
  const resolved = runRows(rowEvents, rowEvents.length, null, { events, floorTs: 1_500 });
  assert.deepEqual(resolved.map((r) => [r.run, r.result]), [[2, "changed"]]);
});

test("a queued run whose merge is still in the pipeline keeps the raw label", () => {
  const root = tmpdir();
  writeEvents(root, [
    { ts: Date.now() - 10 * MIN, source: "feature", type: "run_start", run: 1 },
    { ts: Date.now() - 9 * MIN, source: "feature", type: "merge_queued", commit: "sha1", summary: "pending work" },
    { ts: Date.now() - 8 * MIN, source: "feature", type: "run_end", run: 1, result: "queued", summary: "pending work" },
  ]);
  assert.deepEqual(
    readRunRowsSince(root, TWO_HOURS, null).rows.map((r) => [r.run, r.result]),
    [[1, "queued"]],
  );
});

test("a queued run stays raw when no merge outcome matches its pinned sha", () => {
  const root = tmpdir();
  // The only merge outcome in the log resolved a DIFFERENT change (an older retry's sha):
  // joining by role alone would steal it, so the sha must match and the unmatched row keeps
  // the raw label (its verdict is genuinely not in the log — still in the pipeline).
  writeEvents(root, [
    { ts: Date.now() - 40 * MIN, source: "feature", type: "merge_done", commit: "sha0", result: "changed" },
    { ts: Date.now() - 10 * MIN, source: "feature", type: "run_start", run: 1 },
    { ts: Date.now() - 9 * MIN, source: "feature", type: "merge_queued", commit: "sha1", summary: "unresolved work" },
    { ts: Date.now() - 8 * MIN, source: "feature", type: "run_end", run: 1, result: "queued", summary: "unresolved work" },
  ]);
  assert.deepEqual(
    readRunRowsSince(root, TWO_HOURS, null).rows.map((r) => [r.run, r.result]),
    [[1, "queued"]],
  );
});

test("the resolution survives the --role filter and never crosses roles", () => {
  const root = tmpdir();
  writeEvents(root, [
    { ts: Date.now() - 30 * MIN, source: "feature", type: "merge_queued", commit: "shaF", summary: "feature work" },
    { ts: Date.now() - 29 * MIN, source: "feature", type: "run_end", run: 1, result: "queued", summary: "feature work" },
    { ts: Date.now() - 25 * MIN, source: "clean", type: "merge_queued", commit: "shaC", summary: "clean work" },
    { ts: Date.now() - 24 * MIN, source: "clean", type: "run_end", run: 1, result: "queued", summary: "clean work" },
    { ts: Date.now() - 20 * MIN, source: "feature", type: "merge_done", commit: "shaF", result: "changed" },
    { ts: Date.now() - 15 * MIN, source: "clean", type: "merge_failed", commit: "shaC", result: "rejected" },
  ]);
  const all = readRunRowsSince(root, TWO_HOURS, null);
  assert.deepEqual(
    all.rows.map((r) => [r.role, r.run, r.result]),
    [
      ["clean", 1, "rejected"],
      ["feature", 1, "changed"],
    ],
  );
  // The role-filtered scope carries each role's own merge events, so the join holds there too.
  const clean = readRunRowsSince(root, TWO_HOURS, "clean");
  assert.deepEqual(clean.rows.map((r) => [r.role, r.result]), [["clean", "rejected"]]);
});

test("covered is false while the log starts inside the window, true once an event predates the cutoff", () => {
  const inside = tmpdir();
  writeEvents(inside, [
    endEvent({ ts: Date.now() - 30 * MIN, run: 1 }),
    endEvent({ ts: Date.now() - 10 * MIN, run: 2 }),
  ]);
  assert.equal(readRunRowsSince(inside, TWO_HOURS, null).covered, false);

  // The same log plus one older run: the window's oldest event predates the cutoff, so
  // the read covers it — exactly the predicate cmdLogs' coverage note consults.
  const spanning = tmpdir();
  const cutoff = Date.now() - TWO_HOURS;
  writeEvents(spanning, [
    endEvent({ ts: cutoff - MIN, run: 1, result: "no_change" }),
    endEvent({ ts: Date.now() - 30 * MIN, run: 2 }),
  ]);
  assert.equal(readRunRowsSince(spanning, TWO_HOURS, null).covered, true);
});

test("summarizeRunRows tallies each role's outcome classes in name order with a total", () => {
  const row = (role: string, result: string, ts = 0): RunRow => ({
    ts, time: "", role, run: 1, result, model: null, durationMs: null, tokens: 0, costUsd: 0, usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", "changed", 100),
    row("bugfix", "queued", 300),
    row("feature", "no_change", 900),
    row("bugfix", "skipped", 800),
    row("feature", "error", 700),
    row("bugfix", "rejected", 600),
    row("feature", "refused", 400),
  ]);
  assert.deepEqual(summary.roles, [
    { role: "bugfix", runs: 3, changes: 1, none: 1, refused: 0, problems: 1, tokens: 0, costUsd: 0, lastChangeTs: 300 },
    { role: "feature", runs: 4, changes: 1, none: 1, refused: 1, problems: 1, tokens: 0, costUsd: 0, lastChangeTs: 100 },
  ]);
  assert.deepEqual(summary.total, { role: "total", runs: 7, changes: 2, none: 2, refused: 1, problems: 2, tokens: 0, costUsd: 0, lastChangeTs: 300 });
  assert.deepEqual(summarizeRunRows([]), { roles: [], total: { role: "total", runs: 0, changes: 0, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0, lastChangeTs: null } });
  const newest = summarizeRunRows([row("a", "changed", 5), row("a", "changed", 9), row("a", "changed", 7)]);
  assert.equal(newest.roles[0]?.lastChangeTs, 9);
});

test("summarizeRunRows sums tokens and cost per role and into the total", () => {
  const row = (role: string, tokens: number, costUsd: number): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs: null, tokens, costUsd, usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", 1000, 0.1),
    row("bugfix", 200, 0.02),
    row("feature", 14000, 1.4),
    row("bugfix", 0, 0),
  ]);
  assert.deepEqual(summary.roles, [
    { role: "bugfix", runs: 2, changes: 2, none: 0, refused: 0, problems: 0, tokens: 200, costUsd: 0.02, lastChangeTs: 0 },
    { role: "feature", runs: 2, changes: 2, none: 0, refused: 0, problems: 0, tokens: 15000, costUsd: 1.5, lastChangeTs: 0 },
  ]);
  assert.deepEqual(summary.total, { role: "total", runs: 4, changes: 4, none: 0, refused: 0, problems: 0, tokens: 15200, costUsd: 1.52, lastChangeTs: 0 });
});

test("summarizeRunRows sums each role's run time into the total, skipping null spans", () => {
  const row = (role: string, durationMs: number | null): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs, tokens: 0, costUsd: 0, usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", 60_000),
    row("bugfix", 30_000),
    row("feature", 120_000),
    row("bugfix", null), // a lost start adds nothing
  ]);
  assert.deepEqual(summary.roles, [
    { role: "bugfix", runs: 2, changes: 2, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0, durationMs: 30000, medianDurationMs: 30000, lastChangeTs: 0 },
    { role: "feature", runs: 2, changes: 2, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0, durationMs: 180000, medianDurationMs: 60000, lastChangeTs: 0 },
  ]);
  assert.deepEqual(summary.total, { role: "total", runs: 4, changes: 4, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0, durationMs: 210000, medianDurationMs: 60000, lastChangeTs: 0 });
});

test("summarizeRunRows leaves durationMs absent when every row's span is null", () => {
  const row = (role: string): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs: null, tokens: 0, costUsd: 0, usage: "", detail: "",
  });
  const summary = summarizeRunRows([row("feature"), row("bugfix")]);
  for (const r of [...summary.roles, summary.total]) assert.equal("durationMs" in r, false);
  // The empty-row shape also stays keyless.
  assert.equal("durationMs" in summarizeRunRows([]).total, false);
});

test("summarizeRunRows sums a group's compactions", () => {
  const row = (role: string, compactions?: number, checkpointCompactions?: number): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(compactions !== undefined ? { compactions } : {}), ...(checkpointCompactions !== undefined ? { checkpointCompactions } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", 2, 1),
    row("feature", 1, 1),
    row("clean", 3),
    row("bugfix"),
  ]);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.compactions, 3);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.checkpointCompactions, 2);
  assert.equal(summary.roles.find((r) => r.role === "clean")!.compactions, 3);
  assert.equal("checkpointCompactions" in summary.roles.find((r) => r.role === "clean")!, false);
  assert.equal("compactions" in summary.roles.find((r) => r.role === "bugfix")!, false);
  assert.equal(summary.total.compactions, 6);
  assert.equal(summary.total.checkpointCompactions, 2);
  const byModel = summarizeRunRowsByModel([
    row("feature", 2, 1),
    row("feature", 1, 1),
    row("clean", 3),
    row("bugfix"),
  ]);
  assert.equal(byModel.total.compactions, 6);
  assert.equal(byModel.models[0]!.checkpointCompactions, 2);
  assert.equal(byModel.total.checkpointCompactions, 2);
});

test("summarizeRunRows carries each group's largest single-request context", () => {
  const row = (role: string, peakContextTokens?: number): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(peakContextTokens !== undefined ? { peakContextTokens } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", 96_000),
    row("feature", 110_000),
    row("clean", 32_000),
    row("bugfix"),
  ]);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.peakContextTokens, 110_000);
  assert.equal(summary.roles.find((r) => r.role === "clean")!.peakContextTokens, 32_000);
  assert.equal("peakContextTokens" in summary.roles.find((r) => r.role === "bugfix")!, false);
  // The total is the max across every row, not a sum, and order-independent.
  assert.equal(summary.total.peakContextTokens, 110_000);
  const byModel = summarizeRunRowsByModel([
    row("feature", 96_000),
    row("feature", 110_000),
    row("clean", 32_000),
    row("bugfix"),
  ]);
  assert.equal(byModel.total.peakContextTokens, 110_000);
});

test("renderSummary shows tokens, peak ctx, cost and time columns in order, with a dash for an untimed role", () => {
  const row = (role: string, durationMs?: number, peakContextTokens?: number): HistorySummaryRow => ({
    role, runs: 1, changes: 1, none: 0, refused: 0, problems: 0, tokens: 14000, costUsd: 0.5, durationMs, ...(peakContextTokens !== undefined ? { peakContextTokens } : {}), lastChangeTs: null,
  });
  const out = renderSummary({
    roles: [row("feature", 3_600_000, 110_000), row("bugfix")],
    total: row("total", 3_600_000, 110_000),
  });
  const lines = out.split("\n");
  assert.match(lines[0]!, /peak ctx\s+compactions\s+checkpoint compactions\s+cost/);
  assert.match(lines[1]!, /\b1h\b/); // the timed role's run time via humanSeconds
  assert.match(lines[1]!, /110\.0k/); // the peak-carrying role's compactTokens of its peak
  assert.match(lines[2]!, /—/); // the untimed, peak-less role shows a dash
  assert.match(lines[3]!, /\b1h\b/); // the total, the one timed span summed
  assert.match(lines[3]!, /110\.0k/); // the total's peak (the max) renders too
});

test("runRows takes a list of role ids, joining each queued row's merge verdict", () => {
  const events = [
    { ts: 10, source: "feature", type: "merge_queued", commit: "s1", summary: "a" },
    { ts: 11, source: "feature", type: "run_end", run: 1, result: "queued", summary: "a" },
    { ts: 12, source: "clean", type: "run_end", run: 1, result: "no_change" },
    { ts: 13, source: "bugfix", type: "run_end", run: 1, result: "no_change" },
    { ts: 20, source: "feature", type: "merge_done", commit: "s1", result: "merged" },
  ] as never as HarnessEvent[];
  const both = runRows(events, 10, ["feature", "clean"]);
  assert.deepEqual(both.map((r) => r.role).sort(), ["clean", "feature"]);
  assert.equal(both.find((r) => r.role === "feature")!.result, runRows(events, 10, "feature")[0]!.result);
  assert.deepEqual(runRows(events, 10, ["feature"]), runRows(events, 10, "feature"));
});

test("summarizeRunRows counts cut-off rows in cutOffRuns beside none, zero-absent", () => {
  const row = (role: string, cutOff?: boolean): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "no_change", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(cutOff === true ? { cutOff: true } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([row("clean", true), row("clean"), row("clean", true), row("bugfix")]);
  assert.equal(summary.roles.find((r) => r.role === "clean")!.cutOffRuns, 2);
  assert.equal(summary.roles.find((r) => r.role === "clean")!.none, 3);
  assert.equal("cutOffRuns" in summary.roles.find((r) => r.role === "bugfix")!, false);
  assert.equal(summary.total.cutOffRuns, 2);
  assert.equal(summary.total.none, 4);
  assert.equal("cutOffRuns" in summarizeRunRows([]).total, false);
  const byModel = summarizeRunRowsByModel([
    { ...row("clean", true), model: "a/m1" },
    { ...row("clean"), model: "a/m1" },
    { ...row("clean", true), model: "b/m2" },
  ]);
  assert.equal(byModel.models.find((m) => m.model === "a/m1")!.cutOffRuns, 1);
  assert.equal(byModel.models.find((m) => m.model === "b/m2")!.cutOffRuns, 1);
});


test("summarizeRunRows counts self-check-reverted rows beside none, zero-absent", () => {
  const row = (role: string, reverted?: boolean, cutOff?: boolean): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "no_change", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(reverted === true ? { selfCheckReverted: true } : {}), ...(cutOff === true ? { cutOff: true } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([row("clean", true, true), row("clean", true), row("clean"), row("bugfix")]);
  const clean = summary.roles.find((r) => r.role === "clean")!;
  assert.equal(clean.selfCheckRevertedRuns, 2);
  assert.equal(clean.cutOffRuns, 1);
  assert.equal(clean.none, 3);
  assert.equal("selfCheckRevertedRuns" in summary.roles.find((r) => r.role === "bugfix")!, false);
  assert.equal(summary.total.selfCheckRevertedRuns, 2);
  assert.equal("selfCheckRevertedRuns" in summarizeRunRows([]).total, false);
  const byModel = summarizeRunRowsByModel([
    { ...row("clean", true), model: "a/m1" },
    { ...row("clean", true), model: "a/m1" },
    { ...row("clean"), model: "b/m2" },
  ]);
  assert.equal(byModel.models.find((m) => m.model === "a/m1")!.selfCheckRevertedRuns, 2);
  assert.equal("selfCheckRevertedRuns" in byModel.models.find((m) => m.model === "b/m2")!, false);
});

test("summarizeRunRows counts high-friction rows in highFrictionRuns beside changes, zero-absent", () => {
  const row = (role: string, highFriction?: boolean): RunRow => ({
    ts: 0, time: "", role, run: 1, result: highFriction === true ? "changed" : "no_change", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(highFriction === true ? { highFriction: true } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([row("clean", true), row("clean"), row("clean", true), row("bugfix")]);
  const clean = summary.roles.find((r) => r.role === "clean")!;
  assert.equal(clean.highFrictionRuns, 2);
  assert.equal(clean.changes, 2);
  assert.equal("highFrictionRuns" in summary.roles.find((r) => r.role === "bugfix")!, false);
  assert.equal(summary.total.highFrictionRuns, 2);
  assert.equal(summary.total.changes, 2);
  assert.equal("highFrictionRuns" in summarizeRunRows([]).total, false);
  const byModel = summarizeRunRowsByModel([
    { ...row("clean", true), model: "a/m1" },
    { ...row("clean", true), model: "a/m1" },
    { ...row("clean"), model: "b/m2" },
  ]);
  assert.equal(byModel.models.find((m) => m.model === "a/m1")!.highFrictionRuns, 2);
  assert.equal("highFrictionRuns" in byModel.models.find((m) => m.model === "b/m2")!, false);
});

test("renderSummary prints the cut off column between none and self-check reverted", () => {
  const row = (role: string, cutOffRuns?: number): HistorySummaryRow => ({
    role, runs: 2, changes: 0, none: 2, refused: 0, problems: 0, tokens: 0, costUsd: 0, ...(cutOffRuns !== undefined ? { cutOffRuns } : {}), lastChangeTs: null,
  });
  const out = renderSummary({
    roles: [row("clean", 2), row("bugfix")],
    total: row("total", 2),
  });
  const lines = out.split("\n");
  assert.match(lines[0]!, /none\s+cut off\s+self-check reverted/);
  const clean = lines[1]!.split(/\s+/);
  assert.equal(clean[4], "2"); // role, runs, changes, none, cut off
  const bugfix = lines[2]!.split(/\s+/);
  assert.equal(bugfix[4], "—");
});

test("renderSummary prints the self-check reverted column between cut off and high friction", () => {
  const row = (role: string, selfCheckRevertedRuns?: number): HistorySummaryRow => ({
    role, runs: 2, changes: 0, none: 3, refused: 0, problems: 0, tokens: 0, costUsd: 0, ...(selfCheckRevertedRuns !== undefined ? { selfCheckRevertedRuns } : {}), lastChangeTs: null,
  });
  const out = renderSummary({
    roles: [row("clean", 2), row("bugfix")],
    total: row("total", 2),
  });
  const lines = out.split("\n");
  assert.match(lines[0]!, /none\s+cut off\s+self-check reverted\s+high friction/);
  const clean = lines[1]!.split(/\s+/);
  assert.equal(clean[3], "3"); // none
  assert.equal(clean[5], "2"); // self-check reverted
  const bugfix = lines[2]!.split(/\s+/);
  assert.equal(bugfix[5], "—");
});

test("renderSummary prints the high friction column between self-check reverted and refused", () => {
  const row = (role: string, highFrictionRuns?: number): HistorySummaryRow => ({
    role, runs: 2, changes: 2, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0, ...(highFrictionRuns !== undefined ? { highFrictionRuns } : {}), lastChangeTs: null,
  });
  const out = renderSummary({
    roles: [row("clean", 2), row("bugfix")],
    total: row("total", 2),
  });
  const lines = out.split("\n");
  assert.match(lines[0]!, /self-check reverted\s+high friction\s+refused/);
  const clean = lines[1]!.split(/\s+/);
  assert.equal(clean[6], "2"); // role, runs, changes, none, cut off, self-check reverted, high friction
  const bugfix = lines[2]!.split(/\s+/);
  assert.equal(bugfix[6], "—");
});

test("summarizeRunRowsByModel tallies per model with the null bucket last and the same total", () => {
  const row = (model: string | null, result: string): RunRow => ({
    ts: 0, time: "", role: "feature", run: 1, result, model, durationMs: null, tokens: 0, costUsd: 0, usage: "", detail: "",
  });
  const rows = [row("b/m2", "error"), row(null, "changed"), row("a/m1", "changed"), row("a/m1", "no_change")];
  const summary = summarizeRunRowsByModel(rows);
  assert.deepEqual(summary.models.map((m) => m.model), ["a/m1", "b/m2", null]);
  assert.deepEqual(summary.models[0], { model: "a/m1", runs: 2, changes: 1, none: 1, refused: 0, problems: 0, tokens: 0, costUsd: 0, lastChangeTs: 0 });
  assert.deepEqual(summary.total, summarizeRunRows(rows).total);
});

test("runRowsOnModels keeps exact, case-sensitive matches and drops null-model rows", () => {
  const row = (model: string | null): RunRow => ({ ts: 0, time: "t", role: "r", run: 1, result: "changed", model, durationMs: null, usage: "", detail: "" }) as unknown as RunRow;
  const rows = [row("m-a"), row("m-b"), row(null), row("m-c")];
  assert.deepEqual(runRowsOnModels(rows, ["m-a"]).map((r) => r.model), ["m-a"]);
  assert.deepEqual(runRowsOnModels(rows, ["m-a", "m-c"]).map((r) => r.model), ["m-a", "m-c"]);
  assert.deepEqual(runRowsOnModels(rows, ["M-A"]), [], "a case-different selector matches nothing");
  assert.equal(runRowsOnModels(rows, ["null"]).length, 0);
});

test("runRows carries a positive notionalCostUsd and omits an absent or zero one", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, tokens: 1000, notionalCostUsd: 0.42 }),
      endEvent({ ts: 2000, run: 2 }),
      endEvent({ ts: 3000, run: 3, notionalCostUsd: 0 }),
    ],
    20,
    null,
  );
  // Newest first: the zero-notional run, then the no-notional run, then the carrying run.
  assert.equal(rows[2]!.notionalCostUsd, 0.42);
  assert.equal(rows[2]!.costUsd, 0);
  assert.equal("notionalCostUsd" in rows[0]!, false);
  assert.equal("notionalCostUsd" in rows[1]!, false);
});

test("summarizeRunRows sums notional per group and total, zero-absent", () => {
  const row = (role: string, notionalCostUsd?: number): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(notionalCostUsd !== undefined ? { notionalCostUsd } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([row("feature", 0.42), row("feature", 0.08), row("clean"), row("bugfix")]);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.notionalCostUsd, 0.5);
  assert.equal("notionalCostUsd" in summary.roles.find((r) => r.role === "clean")!, false);
  assert.equal(summary.total.notionalCostUsd, 0.5);
  assert.equal("notionalCostUsd" in summarizeRunRows([]).total, false);
  const byModel = summarizeRunRowsByModel([
    { ...row("feature", 0.42), model: "a/m1" },
    { ...row("feature", 0.08), model: "b/m2" },
  ]);
  assert.equal(byModel.models.find((m) => m.model === "a/m1")!.notionalCostUsd, 0.42);
  assert.equal(byModel.models.find((m) => m.model === "b/m2")!.notionalCostUsd, 0.08);
});

test("renderSummary shows an est. cost column between cost and time only when a row carries notional", () => {
  const row = (role: string, notionalCostUsd?: number): HistorySummaryRow => ({
    role, runs: 1, changes: 1, none: 0, refused: 0, problems: 0, tokens: 1000, costUsd: 0, ...(notionalCostUsd !== undefined ? { notionalCostUsd } : {}), lastChangeTs: null,
  });
  const out = renderSummary({ roles: [row("feature", 0.42), row("clean")], total: row("total", 0.42) });
  const lines = out.split("\n");
  assert.match(lines[0]!, /cost\s+est\. cost\s+time/);
  assert.match(lines[1]!, /\$0\.42/);
  assert.match(lines[2]!, /—/); // the notional-free role shows a dash
  assert.match(lines[3]!, /\$0\.42/); // the total carries it too
  const free = renderSummary({ roles: [row("feature")], total: row("total") });
  assert.equal(free.split("\n")[0]!.includes("est. cost"), false);
});

test("runRows carries a positive promptTokens and cacheReadTokens clamped to it", () => {
  const rows = runRows(
    [
      endEvent({ ts: 1000, run: 1, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000 }),
      endEvent({ ts: 2000, run: 2, promptTokens: 100, cacheReadTokens: 500, preEditPromptTokens: 9999 }),
      endEvent({ ts: 3000, run: 3, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 5 }),
      endEvent({ ts: 4000, run: 4, promptTokens: 50, preEditPromptTokens: 1e999 }),
      endEvent({ ts: 5000, run: 5, promptTokens: 50, preEditPromptTokens: -7 }),
      endEvent({ ts: 6000, run: 6 }),
    ],
    20,
    null,
  );
  // Newest first: run6, run5 (negative), run4 (non-finite), run3 (zero), run2, run1.
  assert.equal(rows[0]!.promptTokens, undefined);
  assert.equal("cacheReadTokens" in rows[0]!, false);
  assert.equal("preEditPromptTokens" in rows[0]!, false);
  assert.equal(rows[1]!.promptTokens, 50);
  assert.equal("preEditPromptTokens" in rows[1]!, false);
  assert.equal(rows[2]!.promptTokens, 50);
  assert.equal("preEditPromptTokens" in rows[2]!, false);
  assert.equal("promptTokens" in rows[3]!, false);
  assert.equal("preEditPromptTokens" in rows[3]!, false);
  assert.equal(rows[4]!.promptTokens, 100);
  assert.equal(rows[4]!.cacheReadTokens, 100);
  assert.equal(rows[4]!.preEditPromptTokens, 100);
  assert.equal(rows[5]!.promptTokens, 12000);
  assert.equal(rows[5]!.cacheReadTokens, 9000);
  assert.equal(rows[5]!.preEditPromptTokens, 3000);
});

test("summarizeRunRows sums promptTokens, preEditPromptTokens and cacheReadTokens per group and total, zero-absent", () => {
  const row = (role: string, promptTokens?: number, cacheReadTokens?: number, preEditPromptTokens?: number): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model: null, durationMs: null, tokens: 0, costUsd: 0, ...(promptTokens !== undefined ? { promptTokens } : {}), ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}), ...(preEditPromptTokens !== undefined ? { preEditPromptTokens } : {}), usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", 12000, 9000, 3000),
    row("feature", 5000, undefined, 500),
    row("bugfix", 5000),
    row("clean"),
  ]);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.promptTokens, 17000);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.cacheReadTokens, 9000);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.preEditPromptTokens, 3500);
  assert.equal(summary.roles.find((r) => r.role === "bugfix")!.promptTokens, 5000);
  assert.equal("cacheReadTokens" in summary.roles.find((r) => r.role === "bugfix")!, false);
  assert.equal("preEditPromptTokens" in summary.roles.find((r) => r.role === "bugfix")!, false);
  assert.equal("promptTokens" in summary.roles.find((r) => r.role === "clean")!, false);
  assert.equal(summary.total.promptTokens, 22000);
  assert.equal(summary.total.cacheReadTokens, 9000);
  assert.equal(summary.total.preEditPromptTokens, 3500);
  const byModel = summarizeRunRowsByModel([
    { ...row("feature", 12000, 9000, 3000), model: "a/m1" },
    { ...row("feature", 5000, 0, 500), model: "b/m2" },
  ]);
  assert.equal(byModel.models.find((m) => m.model === "a/m1")!.cacheReadTokens, 9000);
  assert.equal(byModel.models.find((m) => m.model === "a/m1")!.preEditPromptTokens, 3000);
  assert.equal(byModel.total.cacheReadTokens, 9000);
  assert.equal(byModel.total.preEditPromptTokens, 3500);
});

test("renderSummary prints prompt tok, pre-edit and cached between tokens and peak ctx", () => {
  const row = (role: string, promptTokens?: number, cacheReadTokens?: number, preEditPromptTokens?: number): HistorySummaryRow => ({
    role, runs: 1, changes: 1, none: 0, refused: 0, problems: 0, tokens: 14000, costUsd: 0, ...(promptTokens !== undefined ? { promptTokens } : {}), ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}), ...(preEditPromptTokens !== undefined ? { preEditPromptTokens } : {}), lastChangeTs: null,
  });
  const out = renderSummary({
    roles: [row("feature", 12000, 9000, 3000), row("clean", 12000)],
    total: row("total", 12000, 9000, 3000),
  });
  const lines = out.split("\n");
  assert.match(lines[0]!, /tokens\s+prompt tok\s+pre-edit\s+cached\s+peak ctx/);
  assert.match(lines[1]!, /12\.0k\s+25%\s+75%/); // prompt tok, pre-edit, cached
  assert.match(lines[2]!, /12\.0k\s+—\s+—/); // clean: prompt tok, then pre-edit and cached dashes
  assert.match(lines[3]!, /12\.0k\s+25%\s+75%/); // total
});

test("runRows appends a notional estimated spend after any real cost", () => {
  const sub = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 10000, promptTokens: 80000, cacheReadTokens: 40000, preEditPromptTokens: 20000, notionalCostUsd: 0.42 })],
    20,
    null,
  )[0]!;
  assert.equal(sub.usage, "10.0k tok · 80.0k prompt tok (50% cached · 25% pre-edit) · $0.42 est.");
  const api = runRows(
    [endEvent({ ts: 1000, run: 1, tokens: 10000, promptTokens: 80000, cacheReadTokens: 40000, preEditPromptTokens: 20000, costUsd: 0.05 })],
    20,
    null,
  )[0]!;
  assert.equal(api.usage, "10.0k tok · 80.0k prompt tok (50% cached · 25% pre-edit) · $0.05");
});

test("renderSummary pins all 19 columns and the est. cost insertion point in one row", () => {
  const ts = new Date(2026, 0, 15, 10, 30, 0).getTime();
  const row: HistorySummaryRow = {
    role: "feature", runs: 5, changes: 2, none: 3, refused: 1, problems: 1, tokens: 150_000, costUsd: 0.5,
    promptTokens: 120_000, preEditPromptTokens: 30_000, cacheReadTokens: 90_000, peakContextTokens: 110_000,
    compactions: 3, checkpointCompactions: 2, notionalCostUsd: 1.5, durationMs: 3_600_000, medianDurationMs: 1_800_000,
    cutOffRuns: 2, selfCheckRevertedRuns: 1, lastChangeTs: ts,
  };
  const total: HistorySummaryRow = { ...row, role: "total" };
  const out = renderSummary({ roles: [row], total });
  const lines = out.split("\n");
  assert.equal(lines[0], "role     runs  changes  none  cut off  self-check reverted  high friction  refused  problems  tokens  prompt tok  pre-edit  cached  peak ctx  compactions  checkpoint compactions   cost  est. cost  time  median time  last change");
  assert.equal(lines[1], `feature     5        2     3        2                    1              —        1         1  150.0k      120.0k       25%     75%    110.0k            3                       2  $0.50      $1.50    1h          30m  2026-01-15 10:30:00`);
  assert.equal(lines[2], `total       5        2     3        2                    1              —        1         1  150.0k      120.0k       25%     75%    110.0k            3                       2  $0.50      $1.50    1h          30m  2026-01-15 10:30:00`);
});

test("renderSummary prints a dash in exactly the columns that print it when a row carries no optional readings", () => {
  const row: HistorySummaryRow = {
    role: "clean", runs: 5, changes: 2, none: 3, refused: 1, problems: 1, tokens: 150_000, costUsd: 0.5, lastChangeTs: null,
  };
  const out = renderSummary({ roles: [row], total: { ...row, role: "total" } });
  const lines = out.split("\n");
  assert.equal(lines[0], "role   runs  changes  none  cut off  self-check reverted  high friction  refused  problems  tokens  prompt tok  pre-edit  cached  peak ctx  compactions  checkpoint compactions   cost  time  median time  last change");
  assert.equal(lines[1], "clean     5        2     3        —                    —              —        1         1  150.0k           —         —       —         —            —                       —  $0.50     —            —  —");
  assert.equal(lines[2], "total     5        2     3        —                    —              —        1         1  150.0k           —         —       —         —            —                       —  $0.50     —            —  —");
});

test("summarizeRunRows carries a lower median span per group and total, absent for untimed groups", () => {
  const row = (role: string, durationMs: number | null, model: string | null = null): RunRow => ({
    ts: 0, time: "", role, run: 1, result: "changed", model, durationMs, tokens: 0, costUsd: 0, usage: "", detail: "",
  });
  const summary = summarizeRunRows([
    row("feature", 10_000), row("feature", 20_000), row("feature", 30_000), row("feature", 40_000),
    row("bugfix", 100_000),
    row("clean", null),
  ]);
  assert.equal(summary.roles.find((r) => r.role === "feature")!.medianDurationMs, 20_000);
  assert.equal(summary.roles.find((r) => r.role === "bugfix")!.medianDurationMs, 100_000);
  assert.equal("medianDurationMs" in summary.roles.find((r) => r.role === "clean")!, false);
  assert.equal(summary.total.medianDurationMs, 30_000);
  assert.equal("medianDurationMs" in summarizeRunRows([]).total, false);
  const byModel = summarizeRunRowsByModel([
    row("feature", 10_000, "m1"), row("feature", 20_000, "m1"), row("feature", 30_000, "m1"), row("feature", 40_000, "m1"),
    row("bugfix", 100_000, "m2"),
  ]);
  assert.equal(byModel.models.find((m) => m.model === "m1")!.medianDurationMs, 20_000);
  assert.equal(byModel.models.find((m) => m.model === "m2")!.medianDurationMs, 100_000);
  assert.equal(byModel.total.medianDurationMs, 30_000);
});

test("renderSummary prints the median time column after time, with a dash when absent", () => {
  const row = (role: string, durationMs?: number, medianDurationMs?: number): HistorySummaryRow => ({
    role, runs: 1, changes: 1, none: 0, refused: 0, problems: 0, tokens: 0, costUsd: 0,
    durationMs, ...(medianDurationMs !== undefined ? { medianDurationMs } : {}), lastChangeTs: null,
  });
  const out = renderSummary({ roles: [row("feature", 60_000, 20_000), row("clean")], total: row("total", 60_000, 20_000) });
  const lines = out.split("\n");
  assert.match(lines[0]!, /time\s+median time\s+last change/);
  assert.match(lines[1]!, /1m\s+20s/);
  assert.match(lines[2]!, /—\s+—/);
});
