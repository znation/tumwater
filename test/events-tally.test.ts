import test from "node:test";
import assert from "node:assert/strict";
import { eventTypeTally } from "../src/events/event-tally.js";
import type { HarnessEvent } from "../src/events/events.js";

// Unit pins for the shared tally helper: ties break in type-name (code-unit) order, most
// frequent first, and an empty input yields no entries.
test("eventTypeTally counts each present type, most-frequent first", () => {
  const events = [
    { ts: 0, source: "x", type: "run_start" },
    { ts: 1, source: "x", type: "run_end" },
    { ts: 2, source: "x", type: "run_start" },
    { ts: 3, source: "x", type: "run_end" },
    { ts: 4, source: "x", type: "run_start" },
  ] as HarnessEvent[];
  assert.deepEqual(eventTypeTally(events), [
    ["run_start", 3],
    ["run_end", 2],
  ]);
});

test("eventTypeTally breaks equal counts in code-unit (type-name) order", () => {
  const events = [
    { ts: 0, source: "x", type: "run_end" },
    { ts: 1, source: "x", type: "run_start" },
    { ts: 2, source: "x", type: "wake" },
    { ts: 3, source: "x", type: "run_start" },
    { ts: 4, source: "x", type: "run_end" },
    { ts: 5, source: "x", type: "wake" },
  ] as HarnessEvent[];
  assert.deepEqual(eventTypeTally(events), [
    ["run_end", 2],
    ["run_start", 2],
    ["wake", 2],
  ]);
});

test("eventTypeTally returns no entries for empty input", () => {
  assert.deepEqual(eventTypeTally([]), []);
});
