import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { EVENTS_MAX_BYTES, eventsRotationLabel, logEvent, logEventBestEffort, subscribeEvents, TUMWATER_SOURCE, warnEventBestEffort } from "../src/events/events.js";
import { NOTIFY_EVENT_TYPES } from "../src/events/event-notify.js";
import { parseEventLine, readEvents, readEventsTailWithEnd } from "../src/events/event-read.js";
import { followFile } from "../src/files/tail.js";
import { eventsLogPath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

test("eventsRotationLabel derives the report header's rotation phrase from EVENTS_MAX_BYTES", () => {
  // Pinned to the literal, not recomputed from the constant: a recomputation would pass even
  // if the function stopped deriving (the drift this pins) or the phrase changed shape.
  assert.equal(eventsRotationLabel(), "rotated at 16 MB, 5 kept");
  assert.equal(EVENTS_MAX_BYTES, 16 * 1024 * 1024);
});

test("logEvent appends and readEvents tails in order", () => {
  const dir = tmpdir();
  logEvent(dir, { source: "clean", type: "run_start", run: 1 });
  logEvent(dir, { source: "clean", type: "run_end", run: 1, result: "no_change" });
  const events = readEvents(dir);
  assert.equal(events.length, 2);
  assert.equal(events[0]?.type, "run_start");
  assert.equal(events[1]?.type, "run_end");
  assert.deepEqual(readEvents(dir, 1).map((e) => e.type), ["run_end"]);
});

test("the best-effort stderr fallbacks strip terminal controls from the text they surface", (t) => {
  // A directory where events.jsonl belongs makes every append throw EISDIR, driving both
  // best-effort loggers into their stderr fallback — whose message can be model-supplied (a
  // stalled tool call's label) or carry a path with control characters.
  const dir = tmpdir();
  fs.mkdirSync(eventsLogPath(dir), { recursive: true });
  const writes: string[] = [];
  t.mock.method(process.stderr, "write", (chunk: string | Uint8Array) => {
    writes.push(String(chunk));
    return true;
  });
  logEventBestEffort(dir, { source: "feature", type: "warning" });
  warnEventBestEffort(dir, "feature", "stalled \u001b[31mred\u001b[0m tool \u0007");
  const out = writes.join("");
  assert.ok(out.includes("could not log warning event"), "the log fallback still names the event");
  assert.ok(out.includes("stalled [31mred[0m tool"), "the warning fallback keeps the visible text");
  assert.ok(!/\u001b|\u0007/.test(out), "no ESC or BEL reaches the operator's terminal");
});

// The memo's contract: after this process's own append, the next append stats a file exactly
// the recorded shape and skips the torn-tail check's fd cycle. The recorded growth is written
// in UTF-8 bytes, so it must be counted with Buffer.byteLength — line.length (code units)
// leaves the memo short for any event line with multi-byte text, and every later append
// silently re-opens the file (the "one stat, not an fd cycle" win the memo exists for dies
// on the team's real traffic, which is full of em dashes).
test("logEvent's post-append shape memo counts UTF-8 bytes, so a multi-byte event's next append skips the torn-tail fd cycle", (t) => {
  const dir = tmpdir();
  // First append: no file yet, nothing to terminate, no shape recorded. Second: appends from
  // an existing file, so the post-append shape is memoized — byte-exact only when the growth
  // is counted in bytes. Both lines carry multi-byte text (an em dash writes 3 bytes).
  logEvent(dir, { source: "clean", type: "run_start", run: 1, message: "timed out — 30s over" });
  logEvent(dir, { source: "clean", type: "run_end", run: 1, result: "error", message: "em dash — rides along" });
  const open = t.mock.method(fs, "openSync");
  logEvent(dir, { source: "clean", type: "run_end", run: 2, result: "error" });
  assert.equal(open.mock.calls.length, 0); // Memo hit: the stat matched the recorded byte shape.
  // Safety stays: a shape this process did not leave (an external append) misses the memo,
  // and the torn-tail check opens the file exactly once — and terminates nothing, because
  // the external line ended in a newline.
  fs.appendFileSync(eventsLogPath(dir), '{"ts":1,"loop":"x"}\n');
  logEvent(dir, { source: "clean", type: "run_end", run: 2, result: "error" });
  assert.equal(open.mock.calls.length, 1);
  // The three logged run_end events survive the external append and read back in order.
  assert.deepEqual(
    readEvents(dir).filter((e) => e.type === "run_end").map((e) => e.run),
    [1, 2, 2],
  );
});

// The seam `tumwater logs -f` follows from: the tail read reports the byte end it covered, so
// a follow seeded from that same read cannot skip an event appended after the read but before
// the follow starts — the both-neither gap a fresh `statOrNull(file).size` seed carried.
test("readEventsTailWithEnd reports the covered byte end, so a follow seeded from it delivers an event appended after the read", () => {
  const dir = tmpdir();
  logEvent(dir, { source: "clean", type: "run_start", run: 1 });
  logEvent(dir, { source: "clean", type: "run_end", run: 1, result: "no_change" });
  const file = eventsLogPath(dir);

  const { events, coveredEnd } = readEventsTailWithEnd(dir, 50);
  assert.equal(events.length, 2);
  // The read covers through EOF as of the read itself — the invariant the follow seed needs.
  assert.equal(coveredEnd, fs.statSync(file).size);

  // The race, replayed deterministically: an event lands AFTER the read (the old code's seed
  // stat, taken later, measured a size past it, so the event was printed by neither view).
  logEvent(dir, { source: "clean", type: "run_start", run: 2 });

  // followFile's first poll runs synchronously, so the appended event must arrive immediately.
  const delivered: string[] = [];
  const stop = followFile(file, coveredEnd, (lines) => delivered.push(...lines));
  stop();
  assert.equal(delivered.length, 1, `exactly the appended event, not the read's window:\n${JSON.stringify(delivered)}`);
  assert.match(delivered[0] ?? "", /"run":2/);
});

// The seed must sit on a line boundary even when the log's last line is torn (a write in
// flight): readCompleteLines' offset contract. A seed past the torn line's start would make
// the follow deliver the line's tail as a garbled fragment once the writer completes it,
// its head never delivered.
test("readEventsTailWithEnd's covered end stops at the last complete line when the log's last line is torn", () => {
  const dir = tmpdir();
  logEvent(dir, { source: "clean", type: "run_start", run: 1 });
  const file = eventsLogPath(dir);
  const torn = '{"loop":"clean","type":"run_end","run":1'; // A write in flight: no newline yet.
  fs.appendFileSync(file, torn);

  const { events, coveredEnd } = readEventsTailWithEnd(dir, 50);
  assert.equal(events.length, 1, "the torn line is held back, not parsed");
  assert.equal(coveredEnd, fs.statSync(file).size - Buffer.byteLength(torn));

  // The writer completes the line; a follow seeded at coveredEnd delivers it whole, once.
  fs.appendFileSync(file, ',"result":"no_change"}\n');
  const delivered: string[] = [];
  const stop = followFile(file, coveredEnd, (lines) => delivered.push(...lines));
  stop();
  assert.equal(delivered.length, 1, `the completed line, whole:\n${JSON.stringify(delivered)}`);
  assert.match(delivered[0] ?? "", /"run_end"/);
});

// And the boundary the seed must sit on exactly: coveredEnd is the read's EOF, so re-following
// from it after the read re-delivers nothing already read.
test("readEventsTailWithEnd on a missing log scans to nothing with coveredEnd 0", () => {
  const dir = tmpdir();
  assert.deepEqual(readEventsTailWithEnd(dir, 10), { events: [], coveredEnd: 0 });
});

test("readEvents skips corrupt lines", () => {
  const dir = tmpdir();
  logEvent(dir, { source: "x", type: "warning", message: "ok" });
  fs.appendFileSync(eventsLogPath(dir), "{torn\n");
  logEvent(dir, { source: "x", type: "warning", message: "after" });
  assert.equal(readEvents(dir).length, 2);
});

// A line of valid JSON that is not an event object (a scalar, null, or array) is just as
// corrupt as a torn one: it must read as no data, not as a truthy non-object the feed would
// render as garbage.
test("parseEventLine treats valid-JSON non-object lines as no data", () => {
  for (const line of ["null", "123", '"text"', "[1,2]", "true"]) {
    assert.equal(parseEventLine(line), null, line);
  }
  assert.deepEqual(parseEventLine('{"loop":"x","type":"warning"}'), { source: "x", type: "warning" });
});

test("readEvents skips a valid-JSON non-object line", () => {
  const dir = tmpdir();
  logEvent(dir, { source: "x", type: "warning", message: "ok" });
  fs.appendFileSync(eventsLogPath(dir), "123\n");
  logEvent(dir, { source: "x", type: "warning", message: "after" });
  assert.deepEqual(readEvents(dir).map((e) => e.message), ["ok", "after"]);
});

// A crash or power loss mid-append leaves the last line without its newline. Without
// termination the next append glues onto the fragment and BOTH lines fail JSON.parse forever —
// one complete event lost from every consumer until rotation.
test("logEvent terminates a torn trailing line before appending", () => {
  const dir = tmpdir();
  logEvent(dir, { source: "x", type: "warning", message: "ok" });
  const frag = '{"loop":"x","type":"run_end","run":1,"resu'; // no trailing \n
  fs.appendFileSync(eventsLogPath(dir), frag);
  logEvent(dir, { source: "x", type: "warning", message: "after" });
  const lines = fs.readFileSync(eventsLogPath(dir), "utf8").split("\n").filter(Boolean);
  assert.equal(lines.length, 3); // ok / torn fragment on its own line / after
  assert.equal(lines[1], frag); // terminated in place — not glued onto the next event
  const events = readEvents(dir);
  assert.deepEqual(events.map((e) => e.message), ["ok", "after"]); // the torn fragment is skipped, "after" survives
});

// While events.jsonl ends with an unterminated line — a torn write in flight, or between a
// crash and the next event — that fragment must not occupy one of the `limit` slots: hold it
// back until its newline lands, the same policy as readCompleteLines.
test("readEvents holds back a torn trailing line instead of letting it eat a limit slot", () => {
  const dir = tmpdir();
  const limit = 5;
  for (let i = 0; i < limit + 2; i++) {
    logEvent(dir, { source: "x", type: "warning", message: `event ${i}` });
  }
  fs.appendFileSync(eventsLogPath(dir), '{"loop":"x","type":"run_end","resu'); // no trailing \n
  const events = readEvents(dir, limit);
  assert.equal(events.length, limit); // not limit-1: the fragment is held back, not counted
  assert.deepEqual(
    events.map((e) => e.message),
    ["event 2", "event 3", "event 4", "event 5", "event 6"],
  );
});

// A non-positive limit is an empty window, not a raw slice(-limit): slice(-0) is slice(0)
// (the whole scanned window comes back) and a negative limit is slice(k), a positive-start
// cut that keeps the window minus its first k lines. With 10 events, the pre-fix module
// returned 10 at limit 0 and 7 at limit -3 — both asserted empty here.
test("readEvents honors non-positive limits: slice(-0) must not widen the window", () => {
  const dir = tmpdir();
  for (let i = 1; i <= 10; i++) logEvent(dir, { source: "x", type: "warning", message: `event ${i}` });
  assert.deepEqual(readEvents(dir, 0), []);
  assert.deepEqual(readEvents(dir, -3), []);
});

// NaN is not <= 0 (every comparison with NaN is false), so a `limit <= 0` guard passes it —
// and slice(-NaN) is slice(0), the whole window, exactly the widening the sibling entry
// fixed for 0 and negatives. The non-numeric boundary reads as none, like every
// non-positive one: with 10 events the pre-NaN-guard module returned all 10.
test("readEvents honors a non-numeric limit as an empty window: NaN must not pass the guard", () => {
  const dir = tmpdir();
  for (let i = 1; i <= 10; i++) logEvent(dir, { source: "x", type: "warning", message: `event ${i}` });
  assert.deepEqual(readEvents(dir, NaN), []);
});

// Reference implementation: read the whole file (what readEvents used to do).
function referenceTail(root: string, limit: number) {
  const lines = fs.readFileSync(eventsLogPath(root), "utf8").split("\n").filter(Boolean);
  return lines.slice(-limit).map((l) => JSON.parse(l));
}

// The windowed path must return exactly the last `limit` lines at every log size past the
// whole-read threshold — including mid-size logs where limit < total line count (the case a
// grown event log spends most of its life in, polled every second by the GUI).
test("readEvents matches a full-file read on logs past the tail-scan threshold", () => {
  for (const [count, minBytes] of [
    [100, 8 * 1024], // just over the threshold: window smaller than the file
    [4000, 384 * 1024], // well past it: many chunks back from EOF
  ] as const) {
    const dir = tmpdir();
    // ~115 bytes per event; 4000 events ≈ 460KB.
    for (let i = 0; i < count; i++) {
      logEvent(dir, { source: "clean", type: "warning", message: `event number ${i} with some padding to grow the file` });
    }
    assert.ok(fs.statSync(eventsLogPath(dir)).size > minBytes);
    for (const limit of [1, 7, 40, 200, count - 1]) {
      const got = readEvents(dir, limit).map((e) => e.message as string);
      const want = referenceTail(dir, limit).map((e: { message?: unknown }) => String(e.message));
      assert.deepEqual(got, want, `count ${count}, limit ${limit}`);
    }
  }
});

// formatEvent's tests live in test/event-format.test.ts (presentation module).

test("subscribeEvents sees logged events until unsubscribed", () => {
  const dir = tmpdir();
  const seen: string[] = [];
  const unsubscribe = subscribeEvents((e) => seen.push(e.type));
  logEvent(dir, { source: "x", type: "run_start", run: 1 });
  unsubscribe();
  logEvent(dir, { source: "x", type: "run_end", run: 1, result: "no_change" });
  assert.deepEqual(seen, ["run_start"]);
});

// One subscriber's throw must not starve the others of the event, nor make the already-
// appended event write appear to fail to its caller: logEvent keeps running every listener
// and returns normally, surfacing the failed listener's error on stderr instead. (A register
// ordering where the throwing listener is registered before the watching one is the only one
// that exercises the isolation both arms need: the throw must not prevent the later-
// registered listener from running.)
test("a throwing event subscriber does not stop the other subscribers or the event write", (t) => {
  const dir = tmpdir();
  const seen: string[] = [];
  const boom = subscribeEvents(() => {
    throw new Error("boom \u001b[31mred\u001b[0m");
  });
  const watch = subscribeEvents((e) => seen.push(e.type));
  const writes: string[] = [];
  t.mock.method(process.stderr, "write", (chunk: string | Uint8Array) => {
    writes.push(String(chunk));
    return true;
  });
  // Returns normally rather than throwing to the caller, and the event still lands in the log.
  const evt = logEvent(dir, { source: "x", type: "run_start", run: 1 });
  assert.equal(evt.type, "run_start");
  assert.deepEqual(seen, ["run_start"], "the later subscriber still receives the event");
  assert.equal(readEvents(dir).length, 1, "the event is committed despite the subscriber failure");
  const out = writes.join("");
  assert.ok(out.includes("event subscriber failed"), "the subscriber failure is surfaced, not swallowed");
  assert.ok(out.includes("boom") && !out.includes("\u001b"), "the surfaced text is sanitized");
  boom();
  watch();
});

// The lessons-grooming event (PLANS.md "Shared lessons, part 3/4"; plans/shared-lessons.md
// "Shared design"): the steward's cross-role edit of a role's lessons store. The stores live
// in untracked state, so this event is the only record of the edit — it carries the groomed
// store, the lesson id, the action, and the caller. Grooming is routine curation: it stays
// out of the notify allowlist, so it never pages the operator.
test("lesson_groomed carries the grooming payload and stays out of the notify allowlist", () => {
  const dir = tmpdir();
  logEvent(dir, {
    source: TUMWATER_SOURCE,
    type: "lesson_groomed",
    store: "feature",
    id: "L3",
    action: "retired",
    by: "steward",
  });
  const [e] = readEvents(dir);
  assert.equal(e?.type, "lesson_groomed");
  assert.equal(e?.source, TUMWATER_SOURCE);
  assert.equal(e?.store, "feature");
  assert.equal(e?.id, "L3");
  assert.equal(e?.action, "retired");
  assert.equal(e?.by, "steward");
  assert.ok(
    !(NOTIFY_EVENT_TYPES as readonly string[]).includes("lesson_groomed"),
    "grooming never pages the operator",
  );
});
