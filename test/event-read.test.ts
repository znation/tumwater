import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRunStartModel,
  eventDayKey,
  eventRole,
  eventUsage,
  runSpanMs,
  runStartMap,
  runStartModel,
  runStartModelMap,
} from "../src/events/event-read.js";
import type { HarnessEvent } from "../src/events/events.js";
import { dayKey as dayKeyOracle } from "./helpers/oracles.js";

// The read side's per-event query conventions — eventRole, eventUsage, eventDayKey, and the
// run_start↔run_end pairing (runStartMap/runSpanMs) — are the rules the history rows, the
// usage report, and the failure digest all share. These tests pin those conventions directly:
// what a corrupt or absent field contributes, and what an unpaired run end costs.

function ev(extra: Partial<HarnessEvent> & { ts?: number }): HarnessEvent {
  return { ts: 1000, source: "feature", type: "run_end", ...extra } as HarnessEvent;
}

test("eventRole answers '?' for absent, empty, and non-string role fields", () => {
  assert.equal(eventRole({ ts: 1, type: "wake" } as HarnessEvent), "?"); // no role at all
  assert.equal(eventRole(ev({ source: "" })), "?"); // empty: not a real role grouping
  assert.equal(eventRole(ev({ source: 42 as unknown as string })), "?"); // corrupt field
  assert.equal(eventRole(ev({ source: "director" })), "director");
});

test("eventUsage coerces non-numeric or non-finite usage to 0 and passes real numbers through", () => {
  assert.deepEqual(eventUsage(ev({ tokens: 120, costUsd: 0.5 })), { tokens: 120, costUsd: 0.5, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 });
  // `unknown` through the index signature: absent, wrong-typed, NaN, and Infinity all read as 0,
  // so a corrupt line contributes nothing instead of poisoning a report's totals with NaN.
  assert.deepEqual(eventUsage(ev({})), { tokens: 0, costUsd: 0, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 });
  assert.deepEqual(eventUsage(ev({ tokens: "many" as unknown as number })), {
    tokens: 0,
    costUsd: 0,
    notionalCostUsd: 0,
    promptTokens: 0,
    cacheReadTokens: 0,
    preEditPromptTokens: 0,
  });
  assert.deepEqual(
    eventUsage(ev({ tokens: Number.NaN, costUsd: Number.POSITIVE_INFINITY })),
    { tokens: 0, costUsd: 0, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 },
  );
  // Subscription spend is coerced the same way and passes a real number through.
  assert.deepEqual(eventUsage(ev({ notionalCostUsd: 3 })), { tokens: 0, costUsd: 0, notionalCostUsd: 3, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 });
  assert.deepEqual(eventUsage(ev({ notionalCostUsd: "lots" as unknown as number })), {
    tokens: 0,
    costUsd: 0,
    notionalCostUsd: 0,
    promptTokens: 0,
    cacheReadTokens: 0,
    preEditPromptTokens: 0,
  });
  // Prompt readings pass through; negative and non-finite readings read as 0.
  assert.deepEqual(
    eventUsage(ev({ promptTokens: 80000, cacheReadTokens: 40000, preEditPromptTokens: 20000 })),
    { tokens: 0, costUsd: 0, notionalCostUsd: 0, promptTokens: 80000, cacheReadTokens: 40000, preEditPromptTokens: 20000 },
  );
  assert.deepEqual(
    eventUsage(ev({ promptTokens: -5, cacheReadTokens: Number.NaN, preEditPromptTokens: "x" as unknown as number })),
    { tokens: 0, costUsd: 0, notionalCostUsd: 0, promptTokens: 0, cacheReadTokens: 0, preEditPromptTokens: 0 },
  );
});

test("eventDayKey buckets by ts and answers null when ts is not a number", () => {
  // The expectation is a local-day oracle built from raw date parts (never datetime.ts), so a
  // drift in eventDayKey's keying fails the assertion instead of matching its own output.
  const ts = new Date().setHours(12, 0, 0, 0);
  assert.equal(eventDayKey(ev({ ts })), dayKeyOracle(ts));
  assert.equal(eventDayKey({ ts: "not a number" } as unknown as HarnessEvent), null);
  assert.equal(eventDayKey({} as HarnessEvent), null);
  // A ts present but not finite is unusable too — JSON `1e999` parses to Infinity, and
  // `typeof Infinity === "number"` let it through to dayKey's `new Date(Infinity)`, whose
  // bucket key was "NaN-NaN-NaN".
  assert.equal(eventDayKey(ev({ ts: Number.POSITIVE_INFINITY })), null);
  assert.equal(eventDayKey(ev({ ts: Number.NaN })), null);
  // Finite but past Date's ±8.64e15 ms range is as unusable: JSON's `1e16` parses finite,
  // and its Invalid Date's bucket key would be "NaN-NaN-NaN" — the same loss the Infinity
  // guard exists for.
  assert.equal(eventDayKey(ev({ ts: 1e16 })), null);
  assert.equal(eventDayKey(ev({ ts: -1e16 })), null);
});

test("runStartMap pairs only run_start events by role#run", () => {
  const starts = runStartMap([
    ev({ type: "run_start", source: "feature", run: 7, ts: 100 }),
    ev({ type: "run_end", source: "feature", run: 7, ts: 150 }), // not a start: ignored
    ev({ type: "run_start", source: "director", run: 7, ts: 200 }), // same run, other role
    ev({ type: "run_start", source: "feature", run: 8, ts: 300 }),
  ]);
  assert.deepEqual(
    [...starts.entries()],
    [
      ["feature#7", 100],
      ["director#7", 200],
      ["feature#8", 300],
    ],
  );
});

test("runStartModelMap pairs only model-carrying run_start events, and runStartModel reads null for an unpaired end", () => {
  const models = runStartModelMap([
    ev({ type: "run_start", source: "feature", run: 7, ts: 100, model: "huggingface/x" }),
    ev({ type: "run_end", source: "feature", run: 7, ts: 150 }), // not a start: ignored
    ev({ type: "run_start", source: "director", run: 7, ts: 200, model: "" }), // empty model: no entry
    ev({ type: "run_start", source: "feature", run: 8, ts: 300 }), // no model: no entry
  ]);
  assert.deepEqual([...models.entries()], [["feature#7", "huggingface/x"]]);
  // runStartModel reads the pairing for one run_end; an unpaired end is null.
  assert.equal(runStartModel(ev({ run: 7 }), models), "huggingface/x");
  assert.equal(runStartModel(ev({ run: 8 }), models), null);
  assert.equal(runStartModel(ev({ run: 9 }), models), null);
  assert.equal(runStartModel(ev({ run: 1 }), runStartModelMap([])), null);
});

test("applyRunStartModel keeps the last start's model per run key, and the batch map agrees", () => {
  // The streaming folds (report-fold.ts, report-since-data.ts) grow a pairing event by event
  // with this rule; runStartModelMap is the same rule over a whole list. Both spellings must
  // decide identically, or the report and history disagree on one run's model.
  const models = new Map<string, string>();
  applyRunStartModel(models, ev({ type: "run_start", source: "feature", run: 4, model: "acme/m1" }));
  assert.deepEqual([...models.entries()], [["feature#4", "acme/m1"]]);
  // A later start for the same run number replaces the model.
  applyRunStartModel(models, ev({ type: "run_start", source: "feature", run: 4, model: "acme/m2" }));
  assert.deepEqual([...models.entries()], [["feature#4", "acme/m2"]]);
  // A model-less start for that key CLEARS it: a run number reused after reset-counters must
  // not inherit the earlier run's model.
  applyRunStartModel(models, ev({ type: "run_start", source: "feature", run: 4 }));
  assert.deepEqual([...models.entries()], []);
  applyRunStartModel(models, ev({ type: "run_start", source: "feature", run: 4, model: "" }));
  assert.deepEqual([...models.entries()], []);
  // Every other event type leaves the map untouched — including a run_end for a paired key.
  applyRunStartModel(models, ev({ type: "run_end", source: "feature", run: 4, model: "acme/m3" }));
  assert.deepEqual([...models.entries()], []);
  // The batch read lands on the same answer for the same stream.
  const stream = [
    ev({ type: "run_start", source: "feature", run: 4, ts: 100, model: "acme/m1" }),
    ev({ type: "run_start", source: "feature", run: 4, ts: 200, model: "acme/m2" }),
    ev({ type: "run_start", source: "feature", run: 4, ts: 300 }),
    ev({ type: "run_start", source: "clean", run: 1, ts: 400, model: "acme/m9" }),
    ev({ type: "run_end", source: "clean", run: 1, ts: 500, model: "acme/nope" }),
  ];
  assert.deepEqual([...runStartModelMap(stream).entries()], [["clean#1", "acme/m9"]]);
  // A start with no usable ts is invisible to the pairing: it neither names a model nor clears
  // one, so a torn line cannot erase a good start's model — the finite-`ts` guard the batch read
  // applies rides runStartEvents, and a streaming fold drops the same line with its own filter.
  const torn = [
    ev({ type: "run_start", source: "feature", run: 4, ts: 100, model: "acme/m1" }),
    ev({ type: "run_start", source: "feature", run: 4, ts: Number.NaN }),
  ];
  assert.deepEqual([...runStartModelMap(torn).entries()], [["feature#4", "acme/m1"]]);
});

test("runSpanMs measures start→end, clamps negatives to 0, and reads an unpaired end as null", () => {
  const starts = runStartMap([ev({ type: "run_start", source: "feature", run: 1, ts: 500 })]);
  assert.equal(runSpanMs(ev({ run: 1, ts: 1750 }), starts), 1250);
  // A clock skew (end stamped before its start) must not price a negative span.
  assert.equal(runSpanMs(ev({ run: 1, ts: 400 }), starts), 0);
  // Rotation cut the start out of the window: no pairing, no invented cost.
  assert.equal(runSpanMs(ev({ run: 2, ts: 900 }), starts), null);
  assert.equal(runSpanMs(ev({ run: 1, ts: 600 }), runStartMap([])), null);
});

test("run timestamps that are not finite numbers never yield a NaN span", () => {
  // A run_start with no usable ts adds no entry — every value in the map is real epoch ms.
  const starts = runStartMap([
    ev({ type: "run_start", source: "feature", run: 1, ts: undefined }),
    ev({ type: "run_start", source: "feature", run: 2, ts: Number.NaN }),
    ev({ type: "run_start", source: "feature", run: 3, ts: 500 }),
  ]);
  assert.deepEqual([...starts.entries()], [["feature#3", 500]]);
  // A corrupt end ts reads as an unpaired span, not `Math.max(0, undefined - start)` → NaN.
  assert.equal(runSpanMs(ev({ run: 3, ts: undefined }), starts), null);
  assert.equal(runSpanMs(ev({ run: 3, ts: Number.NaN }), starts), null);
  // A finite end still measures against the good start: the guards do not over-reject.
  assert.equal(runSpanMs(ev({ run: 3, ts: 900 }), starts), 400);
});

test("run timestamps finite but past Date's range pair and span to nothing", () => {
  // JSON's `1e16` parses finite — one digit past Date's ±8.64e15 ms range, year 318870 — so a
  // finiteness-only floor paired it: a corrupt run_end spanned `Math.max(0, 1e16 - start)`,
  // ~317,000 years the failure digest folded into its agent-hour totals, and a corrupt
  // run_start won every pairing as a huge negative the clamp turned into a fake 0 ms span.
  // eventTs is the one home of the usable-instant test, and both reads go through it.
  const starts = runStartMap([
    ev({ type: "run_start", source: "feature", run: 1, ts: 1e16 }),
    ev({ type: "run_start", source: "feature", run: 2, ts: 500 }),
  ]);
  // The corrupt start adds no entry: the map holds only real instants.
  assert.deepEqual([...starts.entries()], [["feature#2", 500]]);
  // A corrupt end spans to null — no data, not ~1e16 ms — in either direction.
  assert.equal(runSpanMs(ev({ run: 2, ts: 1e16 }), starts), null);
  assert.equal(runSpanMs(ev({ run: 2, ts: -1e16 }), starts), null);
  // The corrupt start's end is unpaired (no entry to span against), not a clamped 0.
  assert.equal(runSpanMs(ev({ run: 1, ts: 2000 }), starts), null);
  // A corrupt start carries no model attribution either: the pairing holds no entry.
  const models = runStartModelMap([
    ev({ type: "run_start", source: "feature", run: 3, ts: 1e16, model: "m" }),
  ]);
  assert.equal(models.size, 0);
  // A finite, in-range end still measures against the good start: the guard does not over-reject.
  assert.equal(runSpanMs(ev({ run: 2, ts: 900 }), starts), 400);
});
