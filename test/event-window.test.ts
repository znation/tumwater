import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { eventsSince, readEventsSince, readWindowEvents } from "../src/events/event-window.js";
import { eventsLogPath } from "../src/paths.js";
import { collectReport } from "../src/report/report-data.js";
import { sumValues } from "../src/collections.js";
import { renderReportMarkdown } from "../src/report/report-render.js";
import { atLocalTs as tsDaysAgo, dayKey } from "./helpers/oracles.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { writeEvents, writeLogLines } from "./fixtures/log-fixtures.js";

// `readWindowEvents` scans the append-only event log BACKWARDS in 8 KB chunks and early-stops
// once the oldest complete line in hand predates the window. The subtle parts — a line torn by
// a chunk boundary, a chunk that ends inside a line, and the one-chunk log whose own oldest line
// was never checked for an early stop — are what these tests pin.

function eventLine(ts: number, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ ts, source: "feature", type: "run_end", ...extra });
}

/** Write the rotated archive (events.jsonl.1) beside the fixture root's live log. */
function writeArchive(root: string, lines: string[]): void {
  writeLogLines(path.join(root, ".tumwater", "log", "events.jsonl.1"), lines);
}

/** Write one rotated event-log generation (events.jsonl.<gen>) beside the fixture root's live
 * log, so a test can stage the multi-generation G4 layout without hand-rolling the path. */
function writeArchiveGen(root: string, gen: number, lines: string[]): void {
  writeLogLines(path.join(root, ".tumwater", "log", `events.jsonl.${gen}`), lines);
}

/** The live log's covered end for these newline-terminated fixture logs — the byte size the
 * scan read through, which `readWindowEvents` reports as `liveEnd` (0 for a missing log). */
function liveEndOf(root: string): number {
  try {
    return fs.statSync(eventsLogPath(root)).size;
  } catch {
    return 0;
  }
}

test("a missing or empty log reads as an empty window that does not cover", () => {
  const missing = tmpdir();
  assert.deepEqual(readWindowEvents(missing, dayKey(tsDaysAgo(0))), {
    events: [],
    coversFullWindow: false,
    liveEnd: 0,
    logState: "empty",
  });

  const empty = tmpdir();
  writeEvents(empty, []);
  assert.deepEqual(readWindowEvents(empty, dayKey(tsDaysAgo(0))), {
    events: [],
    coversFullWindow: false,
    liveEnd: liveEndOf(empty),
    logState: "empty",
  });
});

test("a single-chunk log returns in-window events oldest-first and skips bad lines", () => {
  const root = tmpdir();
  const oldest = tsDaysAgo(2);
  writeEvents(root, [
    eventLine(oldest, { run: 1 }),
    "this line is not json", // torn/corrupt line: skipped
    "", // blank line: skipped
    JSON.stringify({ ts: "not a number", source: "feature", type: "run_end" }), // no numeric ts: skipped
    eventLine(tsDaysAgo(1), { run: 2 }),
    eventLine(tsDaysAgo(0), { run: 3 }),
  ]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(oldest));
  // The window is inclusive: the event exactly on the boundary counts.
  assert.deepEqual(
    events.map((e) => e.run),
    [1, 2, 3],
  );
  // The retained log starts at the window boundary, not before it, so nothing was rotated away.
  assert.equal(coversFullWindow, false);
});

test("a trailing complete-JSON line without its newline is consumed and moves liveEnd past it", () => {
  const root = tmpdir();
  writeEvents(root, [eventLine(tsDaysAgo(2), { run: 1 })]);
  // A write in flight: the event's JSON is fully on disk, its newline is not. The scan parses
  // it, so liveEnd must sit past it or a resumed ingest re-reads it once the newline lands.
  fs.appendFileSync(eventsLogPath(root), eventLine(tsDaysAgo(1), { run: 2 }));
  const window = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    window.events.map((e) => e.run),
    [1, 2],
  );
  assert.equal(window.liveEnd, fs.statSync(eventsLogPath(root)).size, "liveEnd consumes the parsed fragment");
});

test("a trailing torn fragment is left unconsumed, with liveEnd at the last complete line", () => {
  const root = tmpdir();
  writeEvents(root, [eventLine(tsDaysAgo(2), { run: 1 })]);
  const fragment = eventLine(tsDaysAgo(1), { run: 2 });
  const torn = fragment.slice(0, fragment.length - 3); // mid-JSON: cannot parse yet
  fs.appendFileSync(eventsLogPath(root), torn);
  const window = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    window.events.map((e) => e.run),
    [1],
  );
  assert.equal(
    window.liveEnd,
    fs.statSync(eventsLogPath(root)).size - Buffer.byteLength(torn),
    "a torn fragment must stay past liveEnd for the next read",
  );
});

test("a one-line log is dated from its own single line, not discarded as torn", () => {
  const within = tmpdir();
  const recent = tsDaysAgo(1);
  writeEvents(within, [eventLine(recent, { run: 1 })]);
  assert.deepEqual(readWindowEvents(within, dayKey(tsDaysAgo(5))), {
    events: [{ ts: recent, source: "feature", type: "run_end", run: 1 }],
    coversFullWindow: false,
    liveEnd: liveEndOf(within),
    logState: "ok",
  });

  const before = tmpdir();
  writeEvents(before, [eventLine(tsDaysAgo(10), { run: 1 })]);
  const { events, coversFullWindow } = readWindowEvents(before, dayKey(tsDaysAgo(5)));
  assert.deepEqual(events, []);
  assert.equal(coversFullWindow, true);
});

test("a single-chunk log whose own oldest line predates the window reports full coverage", () => {
  const root = tmpdir();
  writeEvents(root, [
    eventLine(tsDaysAgo(10), { run: 1 }),
    eventLine(tsDaysAgo(1), { run: 2 }),
    eventLine(tsDaysAgo(0), { run: 3 }),
  ]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    events.map((e) => e.run),
    [2, 3],
  );
  assert.equal(coversFullWindow, true);
});

test("the backwards scan early-stops when a line spanning chunks is older than the window", () => {
  const root = tmpdir();
  // old1 is the file's first line; hugeOld straddles every chunk boundary so the scan must
  // stitch it back together from several parts before it can date it; recent sits after it.
  const recent = tsDaysAgo(0);
  writeEvents(root, [
    eventLine(tsDaysAgo(20), { run: 1 }),
    eventLine(tsDaysAgo(15), { run: 2, pad: "y".repeat(20000) }),
    eventLine(recent, { run: 3, note: "recent" }),
  ]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.equal(coversFullWindow, true);
  assert.equal(events.length, 1, "only the in-window event survives");
  assert.equal(events[0]!.run, 3);
  assert.equal(events[0]!.note, "recent");
});

test("a multi-chunk log with no line before the window reports an uncovered window", () => {
  const root = tmpdir();
  writeEvents(root, [
    eventLine(tsDaysAgo(2), { run: 1, pad: "a".repeat(20000) }),
    eventLine(tsDaysAgo(1), { run: 2, pad: "b".repeat(20000) }),
    eventLine(tsDaysAgo(0), { run: 3 }),
  ]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    events.map((e) => e.run),
    [1, 2, 3],
  );
  // Every retained line lies inside the window; the early stop never fires.
  assert.equal(coversFullWindow, false);
});

// Rotation moves the grown log to events.jsonl.1; the windowed readers continue into it so a
// 16 MB live file no longer truncates a multi-day window. These cases pin the boundary: both
// files' in-window events returned oldest-first, coverage reported from whichever file reaches
// farthest back, and the no-archive case unchanged.

test("a window spanning the rotation boundary reads both files, oldest-first, in-window only", () => {
  const root = tmpdir();
  writeArchive(root, [
    eventLine(tsDaysAgo(6), { run: 1 }),
    eventLine(tsDaysAgo(3), { run: 2 }),
  ]);
  writeEvents(root, [
    eventLine(tsDaysAgo(1), { run: 3 }),
    eventLine(tsDaysAgo(0), { run: 4 }),
  ]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  // The archive's day-6 event predates the window and drops out; the day-3 one comes first,
  // then the live file's two — archive events are strictly older than the live file's.
  assert.deepEqual(
    events.map((e) => e.run),
    [2, 3, 4],
  );
  // The archive's oldest event predates the window start, so nothing rotated away.
  assert.equal(coversFullWindow, true);
});

test("the report's per-day series sums to the seeded totals across the boundary", () => {
  const root = tmpdir();
  writeArchive(root, [
    eventLine(tsDaysAgo(3), { run: 1, source: "feature", tokens: 10 }),
    eventLine(tsDaysAgo(3), { run: 2, source: "bugfix", tokens: 20 }),
  ]);
  writeEvents(root, [
    eventLine(tsDaysAgo(0), { run: 3, source: "feature", tokens: 30 }),
  ]);
  const report = collectReport(root, 5);
  const totalRuns = report.series.reduce((n, d) => n + sumValues(d.runsByRole), 0);
  const totalTokens = report.series.reduce((n, d) => n + d.tokensOut, 0);
  assert.equal(totalRuns, 3, "both files' in-window runs fold into the series");
  assert.equal(totalTokens, 60);
  // The out-of-window archive day contributes nothing, and the series' dates do not repeat.
  const featureDay3 = report.series.find((d) => d.runsByRole["feature"] !== undefined);
  assert.ok(featureDay3, "the archive day's feature run lands on its own date");
});

test("coversFullWindow is false when even the archive starts inside the window", () => {
  const root = tmpdir();
  writeArchive(root, [
    eventLine(tsDaysAgo(3), { run: 1 }),
    eventLine(tsDaysAgo(2), { run: 2 }),
  ]);
  writeEvents(root, [eventLine(tsDaysAgo(0), { run: 3 })]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    events.map((e) => e.run),
    [1, 2, 3],
  );
  // Both files' oldest events lie inside the window: the note must still warn that older
  // events rotated out.
  assert.equal(coversFullWindow, false);
});

test("the day report says so when even the archive starts inside the window", () => {
  // collectReport was the one windowed consumer without a truncation note: the --since report
  // and the failure digest both carry one, but the day report could undercount a window that
  // outran the single kept archive generation in silence.
  const root = tmpdir();
  writeArchive(root, [eventLine(tsDaysAgo(3), { run: 1, source: "feature", tokens: 10 })]);
  writeEvents(root, [eventLine(tsDaysAgo(0), { run: 2, source: "feature", tokens: 20 })]);
  const report = collectReport(root, 5);
  assert.equal(report.coversFullWindow, false, "both files' oldest events lie inside the window");
  assert.match(renderReportMarkdown(report), /older events may have rotated out/);
});

test("the day report stays silent when the archive proves the window's coverage", () => {
  const root = tmpdir();
  writeArchive(root, [eventLine(tsDaysAgo(6), { run: 1, source: "feature", tokens: 10 })]);
  writeEvents(root, [eventLine(tsDaysAgo(0), { run: 2, source: "feature", tokens: 20 })]);
  const report = collectReport(root, 5);
  assert.equal(report.coversFullWindow, true, "the archive's day-6 event predates the window's first day");
  assert.ok(!renderReportMarkdown(report).includes("rotated out"), "a fully covered window claims no truncation");
});

test("a missing or empty archive leaves the live file's window behavior unchanged", () => {
  const missingArchive = tmpdir();
  writeEvents(missingArchive, [
    eventLine(tsDaysAgo(1), { run: 1 }),
    eventLine(tsDaysAgo(1, 13), { run: 2 }),
  ]);
  assert.deepEqual(readWindowEvents(missingArchive, dayKey(tsDaysAgo(1))), {
    events: [
      { ts: tsDaysAgo(1), source: "feature", type: "run_end", run: 1 },
      { ts: tsDaysAgo(1, 13), source: "feature", type: "run_end", run: 2 },
    ],
    coversFullWindow: false,
    liveEnd: liveEndOf(missingArchive),
    logState: "ok",
  });

  const emptyArchive = tmpdir();
  writeArchive(emptyArchive, []);
  writeEvents(emptyArchive, [eventLine(tsDaysAgo(1), { run: 1 })]);
  assert.deepEqual(readWindowEvents(emptyArchive, dayKey(tsDaysAgo(1))), {
    events: [{ ts: tsDaysAgo(1), source: "feature", type: "run_end", run: 1 }],
    coversFullWindow: false,
    liveEnd: liveEndOf(emptyArchive),
    logState: "ok",
  });
});

test("the archive follows the live file's skip policy, and a covered window never touches it", () => {
  const root = tmpdir();
  writeArchive(root, [
    "this line is not json", // torn/corrupt archive line: skipped
    "", // blank line: skipped
    eventLine(tsDaysAgo(1), { run: 1 }),
  ]);
  // The live file's own oldest line predates the window, so the read never needs the archive —
  // and anything the archive holds must not leak into the result.
  writeEvents(root, [
    eventLine(tsDaysAgo(10), { run: 99 }),
    eventLine(tsDaysAgo(0), { run: 2 }),
  ]);
  const { events, coversFullWindow } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    events.map((e) => e.run),
    [2],
  );
  assert.equal(coversFullWindow, true);

  // And when the window does reach into the archive, the same skip policy applies there.
  const archiveInside = tmpdir();
  writeArchive(archiveInside, [
    "still not json",
    eventLine(tsDaysAgo(2), { run: 1 }),
  ]);
  writeEvents(archiveInside, [eventLine(tsDaysAgo(0), { run: 2 })]);
  const spanned = readWindowEvents(archiveInside, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    spanned.events.map((e) => e.run),
    [1, 2],
  );
  assert.equal(spanned.coversFullWindow, false);
});

test("a window reaching past .1 reads .2's in-window events first, oldest-first overall", () => {
  const root = tmpdir();
  writeArchiveGen(root, 2, [eventLine(tsDaysAgo(4), { run: 1 })]);
  writeArchiveGen(root, 1, [eventLine(tsDaysAgo(3), { run: 2 })]);
  writeEvents(root, [eventLine(tsDaysAgo(1), { run: 3 })]);
  const { events } = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(
    events.map((e) => e.run),
    [1, 2, 3],
    ".2 (oldest) read first, then .1, then the live file, so the whole is oldest-first",
  );
});

test("coversFullWindow is true when .2 reaches before the window", () => {
  const root = tmpdir();
  writeArchiveGen(root, 2, [eventLine(tsDaysAgo(6), { run: 1 })]);
  writeArchiveGen(root, 1, [eventLine(tsDaysAgo(3), { run: 2 })]);
  writeEvents(root, [eventLine(tsDaysAgo(1), { run: 3 })]);
  const window = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.equal(window.coversFullWindow, true, ".2's day-6 event predates the window's first day");
  assert.deepEqual(
    window.events.map((e) => e.run),
    [2, 3],
    ".2's pre-window event is dropped (coverage only), .1 and live contribute in-window events",
  );
});

test("a missing .2 reads as nothing", () => {
  const root = tmpdir();
  writeArchiveGen(root, 1, [eventLine(tsDaysAgo(3), { run: 1 })]); // .1 only; .2 absent
  writeEvents(root, [eventLine(tsDaysAgo(1), { run: 2 })]);
  const window = readWindowEvents(root, dayKey(tsDaysAgo(5)));
  assert.deepEqual(window.events.map((e) => e.run), [1, 2], "a missing .2 adds no events");
  assert.equal(window.coversFullWindow, false);
});

// readEventsSince is the duration-shaped window read `logs --since` and `history --since`
// share: the cutoff is now − sinceMs, the day-keyed read may over-read earlier hours of the
// cutoff's own day, and the ts filter removes them — so these tests pin the instant filter's
// margins with Date.now()-relative timestamps (noon fixtures would straddle the cutoff
// depending on when the suite runs), and the coverage verdict with the same local-noon
// fixtures readWindowEvents' tests above use.

test("readEventsSince filters the day-keyed over-read by the cutoff instant", () => {
  const root = tmpdir();
  const t0 = Date.now();
  writeEvents(root, [
    eventLine(t0 - 120_000, { run: 1 }), // before the cutoff: the ts filter drops it (it sits
    // inside the cutoff's local day for every run except one within 2 minutes of midnight,
    // where the day key drops it instead — the assertion holds either way)
    JSON.stringify({ ts: "not a number", source: "feature", type: "run_end" }), // no numeric ts
    eventLine(t0 - 30_000, { run: 2 }), // inside the window
    eventLine(t0, { run: 3 }),
  ]);
  const readFrom = Date.now();
  const { cutoff, events, covered } = readEventsSince(root, 60_000);
  const readTo = Date.now();
  assert.deepEqual(
    events.map((e) => e.run),
    [2, 3],
  );
  // The cutoff is the read's own now − sinceMs: bracketed by clock reads around the read, not
  // a fixed tolerance around the fixture's t0 that a stalled host could exceed.
  assert.ok(
    cutoff >= readFrom - 60_000 && cutoff <= readTo - 60_000,
    `cutoff ${cutoff} vs the read's ${readFrom - 60_000}..${readTo - 60_000}`,
  );
  // Covered: the day-keyed read hands back the 2-min-ago event too, and its being at-or-before
  // the cutoff proves nothing older could have rotated away — even though the ts filter then
  // drops it from the returned events. Coverage is judged on the window's oldest retained
  // event, not on the filtered result's.
  assert.equal(covered, true);
});

test("eventsSince keeps only the kind that clears the now seam", () => {
  const root = tmpdir();
  const t0 = Date.now();
  writeEvents(root, [
    eventLine(t0 - 120_000, { type: "slot_wait" }), // before now − window: dropped
    eventLine(t0 - 30_000, { type: "provider_wait" }), // inside, wrong kind: dropped
    eventLine(t0 - 30_000, { type: "slot_wait" }), // inside and a match: kept
    eventLine(t0, { type: "slot_wait" }),
  ]);
  const kept = eventsSince(root, 60_000, t0, (e) => e.type === "slot_wait");
  assert.deepEqual(
    kept.map((e) => e.type),
    ["slot_wait", "slot_wait"],
  );
  // The default keep-all arm: the ts-only reader keeps the in-window events of any kind.
  const all = eventsSince(root, 60_000, t0);
  assert.deepEqual(
    all.map((e) => e.type),
    ["provider_wait", "slot_wait", "slot_wait"],
  );
});

test("an empty window reads as covered — an idle team prints no rotation note", () => {
  const root = tmpdir();
  writeEvents(root, []);
  const { events, covered } = readEventsSince(root, 60_000);
  assert.deepEqual(events, []);
  // eventWindowCovers' vacuous case: with no retained events nothing can have rotated away,
  // so `logs --since` on a team that never ran must not hedge.
  assert.equal(covered, true);
});

test("a log born inside a wide --since window reads as uncovered", () => {
  const root = tmpdir();
  writeEvents(root, [eventLine(tsDaysAgo(1), { run: 1 }), eventLine(tsDaysAgo(0), { run: 2 })]);
  const { events, covered } = readEventsSince(root, 3 * 24 * 60 * 60 * 1000);
  assert.deepEqual(
    events.map((e) => e.run),
    [1, 2],
  );
  // Every retained line lies inside the window's days and the oldest is younger than the
  // cutoff instant: the read cannot distinguish "idle since" from "younger than the window".
  assert.equal(covered, false);
});

test("a --since window spanning the rotation boundary reads the archive through the same filter", () => {
  const root = tmpdir();
  writeArchive(root, [eventLine(tsDaysAgo(4), { run: 1 }), eventLine(tsDaysAgo(2), { run: 2 })]);
  writeEvents(root, [eventLine(tsDaysAgo(0), { run: 3 })]);
  const { events, covered } = readEventsSince(root, 3 * 24 * 60 * 60 * 1000);
  // Archive first (strictly older), the pre-window 4-days-ago event dropped, the in-window
  // 2-days-ago one kept: the instant filter applies to the concatenation, not just the live file.
  assert.deepEqual(
    events.map((e) => e.run),
    [2, 3],
  );
  // The archive's oldest line predates the window, so the read proves its own coverage —
  // the rotation note stays silent even though the live file alone would not.
  assert.equal(covered, true);
});
