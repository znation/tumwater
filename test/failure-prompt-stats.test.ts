// The failure digest's prompt-token telemetry fold (src/failure/failure-prompt-stats.ts):
// promptStatsFor's per-role median, pre-edit and cache-read shares with their per-run clamps,
// the skip rules for runs with no usable reading, and promptModelStatsFor's run_start-model
// pairing and heaviest-first ordering — plus the rendered digest lines the two builders feed.
import test from "node:test";
import assert from "node:assert/strict";
import { promptStatsFor, promptModelStatsFor } from "../src/failure/failure-prompt-stats.js";
import { collectFailureReport } from "../src/failure/failure-data.js";
import { renderFailureMarkdown } from "../src/failure/failure-render.js";
import type { HarnessEvent } from "../src/events/events.js";
import { atLocalTs as at } from "./helpers/oracles.js";
import { writeEvents } from "./fixtures/log-fixtures.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

function end(source: string, run: number, extra: Record<string, unknown> = {}): HarnessEvent {
  return { ts: 1000 + run, source, type: "run_end", run, result: "changed", ...extra };
}

function start(source: string, run: number, extra: Record<string, unknown> = {}): HarnessEvent {
  return { ts: 1000 + run, source, type: "run_start", run, ...extra };
}

test("promptStatsFor folds each role's prompt sends into a median, shares, and run count", () => {
  const rows = promptStatsFor([
    // bugfix: an even count takes the mean of the two middles: (20 + 60) / 2 = 40.
    // preEdit 10 + 30 = 40 of 80 prompt tokens = 0.5; cache 4 + 16 = 20 of 80 = 0.25.
    end("bugfix", 1, { promptTokens: 20, preEditPromptTokens: 10, cacheReadTokens: 4 }),
    end("bugfix", 2, { promptTokens: 60, preEditPromptTokens: 30, cacheReadTokens: 16 }),
    // feature: an odd count takes the middle: 100, 200, 300 → 200. preEdit sums 300 of 600
    // = 0.5; no run reported cache reads, so cacheReadShare is omitted, not 0.
    end("feature", 3, { promptTokens: 100, preEditPromptTokens: 100 }),
    end("feature", 4, { promptTokens: 200, preEditPromptTokens: 50 }),
    end("feature", 5, { promptTokens: 300, preEditPromptTokens: 150 }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.role),
    ["bugfix", "feature"],
    "rows read in ascending role order",
  );
  const bugfix = rows[0]!;
  assert.equal(bugfix.runs, 2);
  assert.equal(bugfix.medianPromptTokens, 40);
  assert.equal(bugfix.preEditShare, 0.5);
  assert.equal(bugfix.cacheReadShare, 0.25);
  const feature = rows[1]!;
  assert.equal(feature.runs, 3);
  assert.equal(feature.medianPromptTokens, 200);
  assert.equal(feature.preEditShare, 0.5);
  assert.equal(feature.cacheReadShare, undefined, "no cache reads means no cache-read share");
});

test("promptStatsFor clamps a run's pre-edit and cache-read prefixes to its own prompt total", () => {
  // A torn or hand-edited line whose prefix exceeds the run's prompt total must not push a
  // share past 1 (100%): the fold clamps preEditPromptTokens and cacheReadTokens per run.
  const rows = promptStatsFor([
    end("feature", 1, { promptTokens: 100, preEditPromptTokens: 500, cacheReadTokens: 300 }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.preEditShare, 1);
  assert.equal(rows[0]!.cacheReadShare, 1);
});

test("promptStatsFor skips runs with no usable prompt reading and returns no rows without any", () => {
  // A run without the field, a zero reading (its prefixes clamp to 0 with it), and a negative
  // (the nonNegativeNumber guard rejects it) all contribute nothing.
  assert.deepEqual(
    promptStatsFor([
      end("feature", 1),
      end("bugfix", 2, { promptTokens: 0, preEditPromptTokens: 5, cacheReadTokens: 5 }),
      end("zed", 3, { promptTokens: -3, preEditPromptTokens: 10 }),
    ]),
    [],
  );
  // One usable run among unreadable ones still yields its role's row.
  const rows = promptStatsFor([end("feature", 1), end("bugfix", 2, { promptTokens: 30 })]);
  assert.deepEqual(rows.map((r) => r.role), ["bugfix"]);
  assert.equal(rows[0]!.runs, 1);
  assert.equal(rows[0]!.medianPromptTokens, 30);
});

test("promptModelStatsFor keys runs by their run_start model, heaviest median first", () => {
  const events = [
    start("feature", 1, { model: "alpha-model" }),
    end("feature", 1, { promptTokens: 100 }),
    start("bugfix", 2, { model: "beta-model" }),
    end("bugfix", 2, { promptTokens: 300 }),
    // A start that named no model leaves no entry: its run_end drops out of the model rows.
    start("zed", 3),
    end("zed", 3, { promptTokens: 500 }),
    // An end whose start rotation cut it has no model either: also a no-op here.
    end("q", 9, { promptTokens: 900 }),
  ];
  const rows = promptModelStatsFor(events, events);
  assert.deepEqual(
    rows.map((r) => r.model),
    ["beta-model", "alpha-model"],
    "the heaviest median first",
  );
  assert.equal(rows[0]!.medianPromptTokens, 300);
  assert.equal(rows[0]!.runs, 1);
  assert.equal(rows[1]!.medianPromptTokens, 100);
});

test("promptModelStatsFor breaks a median tie by model name ascending", () => {
  const events = [
    start("b", 1, { model: "zulu-model" }),
    end("b", 1, { promptTokens: 100 }),
    start("a", 2, { model: "alpha-model" }),
    end("a", 2, { promptTokens: 100 }),
  ];
  assert.deepEqual(
    promptModelStatsFor(events, events).map((r) => r.model),
    ["alpha-model", "zulu-model"],
    "equal medians read alphabetically",
  );
});

test("the failure digest renders prompt-token rows from run_end telemetry", () => {
  const root = tmpdir();
  writeEvents(root, [
    { ts: at(0), source: "feature", type: "run_start", run: 1, model: "claude-sonnet-5-5" },
    { ts: at(0), source: "feature", type: "run_end", run: 1, result: "changed", promptTokens: 100, preEditPromptTokens: 50, cacheReadTokens: 20 },
    { ts: at(0), source: "bugfix", type: "run_end", run: 1, result: "changed", promptTokens: 200, preEditPromptTokens: 100 },
  ]);
  const data = collectFailureReport(root, 1);
  assert.deepEqual(
    data.promptStats.map((r) => [r.role, r.medianPromptTokens, r.preEditShare]),
    [
      ["bugfix", 200, 0.5],
      ["feature", 100, 0.5],
    ],
  );
  const markdown = renderFailureMarkdown(data);
  // The contract text of pushPromptStats: a section per axis, one line per row naming the
  // role/model, the median, and the pre-edit share; the cache-read clause only when reported.
  assert.ok(markdown.includes("## Prompt tokens by role"), markdown);
  assert.ok(markdown.includes("- feature: median 100 prompt tokens/run · 50% before first edit · 20% cache reads"), markdown);
  assert.ok(markdown.includes("- bugfix: median 200 prompt tokens/run · 50% before first edit"), markdown);
  assert.ok(markdown.includes("## Prompt tokens by model"), markdown);
  assert.ok(markdown.includes("- claude-sonnet-5-5: median 100 prompt tokens/run · 50% before first edit · 20% cache reads"), markdown);
});
