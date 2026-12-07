import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  findSeedOffset,
  parseProgress,
  readLiveProgress,
  stalledToolLabel,
  toolCallStallMs,
  unansweredReply,
} from "../src/ui/progress-data.js";
import { piLogPath, worktreePath, worktreesDir } from "../src/paths.js";
import { tmpdir, writeConfig } from "./fixtures/repo-fixtures.js";
import { assistantLine, errorLine, kindMarker } from "./fixtures/pi-events.js";
import { claudeAssistant, claudeToolUse } from "./fixtures/claude-events.js";
import { claudeTranslator } from "../src/agent/claude/claude-stream.js";
import { writeLogLines } from "./fixtures/log-fixtures.js";
import { sleep } from "./helpers/wait.js";

function toolStart(toolName: string, args: unknown): string {
  return JSON.stringify({ type: "tool_execution_start", toolCallId: "c1", toolName, args });
}

function toolUpdate(toolCallId: string, partialResult: unknown): string {
  return JSON.stringify({ type: "tool_execution_update", toolCallId, partialResult });
}

const SESSION = JSON.stringify({ type: "session", version: 3, id: "x" });

/** pi's line for a model request going out: an assistant message_start stamped `timestamp`. */
function requestStart(timestamp: number): string {
  return JSON.stringify({
    type: "message_start",
    message: { role: "assistant", content: [], provider: "huggingface", model: "m:deepinfra", stopReason: "pending", timestamp },
  });
}

/** A streaming delta carrying `delta` (empty: a keepalive). */
function delta(text: string): string {
  return JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: text } });
}

test("parseProgress counts turns/tools and tracks the latest context size", () => {
  const lines = [
    SESSION,
    JSON.stringify({ type: "agent_start" }),
    assistantLine("let me look", { tokens: 2201 }),
    toolStart("read", { path: "/deep/dir/README.md" }),
    toolStart("read", { path: "/deep/dir/PLANS.md" }),
    assistantLine("now the tests", { tokens: 4015 }),
    toolStart("bash", { command: "npm test" }),
  ];
  const p = parseProgress(lines, 5000);
  assert.equal(p.turns, 2);
  assert.equal(p.toolCalls, 3);
  assert.equal(p.contextTokens, 4015);
  assert.equal(p.lastTool, "bash npm test");
  assert.equal(p.quietMs, 5000);
});

test("parseProgress resets at a new session (previous run's events ignored)", () => {
  const lines = [
    SESSION,
    assistantLine("old run", { tokens: 9999 }),
    toolStart("bash", { command: "old" }),
    SESSION,
    assistantLine("new run", { tokens: 100 }),
  ];
  const p = parseProgress(lines, 0);
  assert.equal(p.turns, 1);
  assert.equal(p.toolCalls, 0);
  assert.equal(p.contextTokens, 100);
  assert.equal(p.lastTool, undefined);
});

test("parseProgress accumulates output tokens and peak context for the current run", () => {
  const lines = [
    SESSION,
    assistantLine("first turn", { tokens: 10_000, output: 250 }),
    toolStart("bash", { command: "npm test" }),
    assistantLine("second turn", { tokens: 4_000, output: 750 }),
  ];
  const p = parseProgress(lines, 0);
  assert.equal(p.outputTokens, 1000, "output sums across turns");
  assert.equal(
    p.peakContextTokens,
    10_000,
    "peak is the largest request context of the run — not a sum and not the last value",
  );
});

test("parseProgress resets output/peak at a new session", () => {
  const lines = [
    SESSION,
    assistantLine("old run", { tokens: 99_000, output: 5_000 }),
    SESSION,
    assistantLine("new run", { tokens: 1_000, output: 42 }),
  ];
  const p = parseProgress(lines, 0);
  assert.equal(p.outputTokens, 42);
  assert.equal(p.peakContextTokens, 1_000);
});

test("parseProgress ignores corrupt usage numbers instead of poisoning the live cell", () => {
  // pi's log carries unvalidated JSON, and some providers serialize usage numbers as strings
  // (the same wire shape pi-stream.ts's usageNumber guards): a string output must not turn the
  // `+=` accumulator into concatenation, and a string/negative total must not make peak NaN.
  const usageLine = (usage: unknown): string =>
    JSON.stringify({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "later" }], usage },
    });
  const lines = [
    SESSION,
    assistantLine("first", { tokens: 1_000, output: 40 }),
    usageLine({ totalTokens: "5000", output: "900" }),
    usageLine({ totalTokens: -3, output: -7 }),
  ];
  const p = parseProgress(lines, 0);
  assert.equal(p.outputTokens, 40, "a string or negative output is read as absent, not concatenated");
  assert.equal(p.contextTokens, 1_000, "an unusable total keeps the last good context");
  assert.equal(p.peakContextTokens, 1_000, "the peak never becomes NaN");
});

test("parseProgress survives noise and blank lines", () => {
  const p = parseProgress([SESSION, "", "not json", assistantLine("hi", { tokens: 10 })], 0);
  assert.equal(p.turns, 1);
});

// Current work item: the first assistant text of the run ("I'll implement plan X").

test("parseProgress captures the first assistant text as the current work item", () => {
  const lines = [
    SESSION,
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "hmm" }] } }),
    toolStart("read", { path: "PLANS.md" }),
    assistantLine('I\'ll implement plan "Linear history on main"'),
    assistantLine("a later message must not replace it"),
  ];
  const p = parseProgress(lines, 0);
  assert.equal(p.currentWork, 'I\'ll implement plan "Linear history on main"');
});

test("parseProgress resets the work item at a new session", () => {
  const lines = [
    SESSION,
    assistantLine("old run's work item"),
    SESSION,
    toolStart("bash", { command: "npm test" }), // no text yet in the new run
  ];
  assert.equal(parseProgress(lines, 0).currentWork, undefined);
});

test("parseProgress collapses whitespace and truncates long work items with an ellipsis", () => {
  const spaced = parseProgress([SESSION, assistantLine("  fix   the\n\tzombie streams  ")], 0);
  assert.equal(spaced.currentWork, "fix the zombie streams");

  const p = parseProgress([SESSION, assistantLine("a".repeat(80))], 0);
  assert.ok(p.currentWork && p.currentWork.length <= 60, `too long: ${p.currentWork?.length}`);
  assert.match(p.currentWork ?? "", /…$/);
});

test("parseProgress leaves the work item unset for thinking/tool-call-only runs", () => {
  const lines = [
    SESSION,
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "planning" }], usage: {} } }),
    toolStart("bash", { command: "npm test" }),
  ];
  assert.equal(parseProgress(lines, 0).currentWork, undefined);
});

test("parseProgress skips empty text blocks when capturing the work item", () => {
  const lines = [
    SESSION,
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "   " }, { type: "thinking", thinking: "x" }] } }),
    assistantLine("the real item"),
  ];
  assert.equal(parseProgress(lines, 0).currentWork, "the real item");
});

test("readLiveProgress reads the role's raw log and reports quiet time", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  const written = Date.now();
  writeLogLines(file, [SESSION, assistantLine("working", { tokens: 500 }), toolStart("read", { path: "x.ts" })]);
  const p = readLiveProgress(root, "clean");
  const read = Date.now();
  assert.ok(p);
  assert.equal(p.turns, 1);
  assert.equal(p.lastTool, "read x.ts");
  // Quiet since the write: no longer than the write-to-read span, plus 50 ms for the file
  // clock's granularity (Linux stamps mtimes from a coarse kernel clock) — not a fixed 5 s a
  // stalled host could exceed.
  assert.ok(p.quietMs <= read - written + 50, `quietMs ${p.quietMs} vs ${read - written} ms since the write`);
  assert.equal(readLiveProgress(root, "idle-role"), null);
});

test("readLiveProgress accumulates appended lines across polls", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [SESSION]);
  assert.equal(readLiveProgress(root, "clean")?.turns, 0);
  fs.appendFileSync(file, assistantLine("one", { tokens: 100 }) + "\n");
  assert.equal(readLiveProgress(root, "clean")?.turns, 1);
  fs.appendFileSync(file, toolStart("bash", { command: "npm test" }) + "\n");
  const p = readLiveProgress(root, "clean");
  assert.equal(p?.toolCalls, 1);
  assert.equal(p?.lastTool, "bash npm test");
});

// A role's log carries several agent run kinds — the authoring agent run and the review gate's
// runs (reviewer, conflict resolver) in the role's pooled slot (legacy logs: its `_land-<role>`
// merge slot worktree) — each with its own `session` event (cwd names the worktree). A gate session
// must reset only the gate's
// counts, never the working run's (BUGS.md 2026-09-22: a merge's reviewer run reset the
// author's cell to turn 1 mid-run and its turns/ctx/tool described the wrong run).

test("a merge slot (gate) session mid-log does not reset the author run's counts", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  const gateSession = JSON.stringify({
    type: "session",
    version: 3,
    id: "g",
    cwd: path.join(worktreesDir(root), "_land-clean"),
  });
  writeLogLines(file, [
      SESSION,
      assistantLine("author turn one", { tokens: 100 }),
      assistantLine("author turn two", { tokens: 200 }),
      gateSession, // the merge's reviewer run starts mid-run
      assistantLine("reviewer turn", { tokens: 300 }),
    ]);
  const author = readLiveProgress(root, "clean");
  assert.equal(author?.turns, 2, "the working cell keeps the author run's turns");
  assert.equal(author?.contextTokens, 200);
  const gate = readLiveProgress(root, "clean", "gate");
  assert.equal(gate?.turns, 1, "the reviewing cell reads the reviewer run");
  assert.equal(gate?.contextTokens, 300);
  assert.equal(gate?.currentWork, "reviewer turn");
});

test("the next author session resets only the author accumulator, and gate lines fold into gate", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  const gateSession = JSON.stringify({
    type: "session",
    version: 3,
    id: "g",
    cwd: path.join(worktreesDir(root), "_land-clean"),
  });
  const authorSession = JSON.stringify({
    type: "session",
    version: 3,
    id: "a",
    cwd: worktreePath(root, "clean"),
  });
  writeLogLines(file, [
      SESSION,
      assistantLine("old run", { tokens: 999 }),
      gateSession,
      assistantLine("reviewer", { tokens: 50 }),
      authorSession, // the role's next run starts
      assistantLine("new run", { tokens: 10 }),
    ]);
  const author = readLiveProgress(root, "clean");
  assert.equal(author?.turns, 1, "the new agent run starts from zero");
  assert.equal(author?.contextTokens, 10);
  const gate = readLiveProgress(root, "clean", "gate");
  assert.equal(gate?.turns, 1, "the finished reviewer run's counts survive untouched");
  assert.equal(gate?.contextTokens, 50);
});

test("the harness's review label line routes following lines to the gate accumulator", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [
      SESSION,
      assistantLine("author", { tokens: 100 }),
      // src/agent/agent-run.ts writes the harness's label line before the reviewer's session
      // event.
      JSON.stringify({ type: "tumwater_run", label: "review" }),
      assistantLine("reviewer", { tokens: 200 }),
    ]);
  assert.equal(readLiveProgress(root, "clean")?.turns, 1, "the author run keeps its count");
  const gate = readLiveProgress(root, "clean", "gate");
  assert.equal(gate?.turns, 1, "the labeled run's line folded into gate");
  assert.equal(gate?.currentWork, "reviewer");
});

test("a kind-bearing marker demuxes by kind when author and gate runs share one cwd", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  // Both runs report the SAME cwd (the shape worktree-pool parts 2/5 and 4/5 create, and the
  // reason the marker's kind replaced the cwd test); only the marker can tell them apart. The
  // session cwd here is the author worktree, so a cwd-only demux would fold BOTH into author.
  const shared = JSON.stringify({ type: "session", version: 3, id: "s", cwd: worktreePath(root, "clean") });
  writeLogLines(file, [
      kindMarker("author"),
      shared,
      assistantLine("author work", { tokens: 100 }),
      kindMarker("gate", "review"),
      shared,
      assistantLine("review work", { tokens: 200 }),
    ]);
  const author = readLiveProgress(root, "clean");
  assert.equal(author?.turns, 1, "the author run keeps its own count");
  assert.equal(author?.contextTokens, 100);
  assert.equal(author?.currentWork, "author work");
  const gate = readLiveProgress(root, "clean", "gate");
  assert.equal(gate?.turns, 1, "the gate run folds by its marker, not the shared cwd");
  assert.equal(gate?.contextTokens, 200);
  assert.equal(gate?.currentWork, "review work");
});

test("a review label line starts the gate accumulator fresh — the previous gate run's counts cannot bleed into the next review", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  const gateSession = JSON.stringify({ type: "session", version: 3, id: "g", cwd: path.join(worktreesDir(root), "_land-clean") });
  writeLogLines(file, [
      SESSION,
      assistantLine("author", { tokens: 100 }),
      // One finished gate run (a previous review, or this gate's build-fix run)…
      JSON.stringify({ type: "tumwater_run", label: "review" }),
      gateSession,
      assistantLine("first reviewer", { tokens: 300 }),
      // …then the next review's label line, which runPi writes before pi spawns. The merge
      // cell reads the gate accumulator as soon as the marker's stage says reviewing — which
      // can precede this run's session event by a poll — so the reset must happen here.
      JSON.stringify({ type: "tumwater_run", label: "review" }),
    ]);
  const gate = readLiveProgress(root, "clean", "gate");
  assert.equal(gate?.turns, 0, "the previous run's turns are gone at the new label");
  assert.equal(gate?.contextTokens, 0, "its context too");
  assert.equal(gate?.currentWork, undefined, "and its work item");
  assert.equal(readLiveProgress(root, "clean")?.turns, 1, "the author accumulator is untouched");
  // The new run's own lines then fold in as usual.
  fs.appendFileSync(file, gateSession + "\n" + assistantLine("second reviewer", { tokens: 700 }) + "\n");
  const next = readLiveProgress(root, "clean", "gate");
  assert.equal(next?.turns, 1);
  assert.equal(next?.contextTokens, 700);
  assert.equal(next?.currentWork, "second reviewer");
});

test("readLiveProgress does not count a torn trailing line until it is complete", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [SESSION]);
  fs.appendFileSync(file, '{"type":"message_end","mess'); // torn write, no newline
  assert.equal(readLiveProgress(root, "clean")?.turns, 0);
  assert.equal(readLiveProgress(root, "clean")?.turns, 0); // still incomplete: not counted twice or lost
  fs.appendFileSync(file, 'age":{"role":"assistant","usage":{"totalTokens":42}}}' + "\n");
  const p = readLiveProgress(root, "clean");
  assert.equal(p?.turns, 1);
  assert.equal(p?.contextTokens, 42);
});

test("readLiveProgress reseeds when the log is rotated (renamed) mid-observation", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [SESSION, assistantLine("old run", { tokens: 999 })]);
  assert.equal(readLiveProgress(root, "clean")?.turns, 1);
  // rotateIfLarge renames the log and a fresh file starts for the next run.
  fs.renameSync(file, file + ".1");
  writeLogLines(file, [SESSION, assistantLine("new run", { tokens: 7 })]);
  const p = readLiveProgress(root, "clean");
  assert.equal(p?.turns, 1);
  assert.equal(p?.contextTokens, 7);
});

test("parseProgress ignores streaming deltas and other event types (fast-path equivalence)", () => {
  // message_update lines are ~97% of pi's log; the type-first pre-filter skips parsing them
  // entirely. Behavior must be identical to parsing-and-discarding: no turns, tools, or work.
  const delta = JSON.stringify({
    type: "message_update",
    message: { content: [{ type: "text", text: "x".repeat(10_000) }], usage: { totalTokens: 999_999 } },
  });
  const p = parseProgress([SESSION, delta, JSON.stringify({ type: "agent_start" }), assistantLine("done", { tokens: 5 })], 0);
  assert.equal(p.turns, 1);
  assert.equal(p.toolCalls, 0);
  assert.equal(p.contextTokens, 5);
  assert.equal(p.currentWork, "done");
});

test("parseProgress still parses non-compact JSON shapes (fast-path fallback)", () => {
  // The fast path only skips lines matching pi's exact compact `type`-first prefix; anything
  // else — reordered keys, whitespace after the colon, foreign or torn JSON — must fall back
  // to a full parse and count exactly as before. Pin that safe-degradation contract so a
  // future change cannot silently drop events whose serialization differs from pi's.
  const spaced = parseProgress(
    ['{ "type": "message_end", "message": { "role": "assistant", "content": [{ "type": "text", "text": "hi" }], "usage": { "totalTokens": 7, "output": 2, "cost": { "total": 0 } }, "stopReason": "stop" } }'],
    0,
  ); // spaced JSON still counts (fast path falls back to parse)
  assert.equal(spaced.turns, 1);
  assert.equal(spaced.contextTokens, 7);

  const reordered = parseProgress(
    ['{"message":{"role":"assistant","content":[],"usage":{"totalTokens":9,"output":1,"cost":{"total":0}},"stopReason":"stop"},"type":"message_end"}'],
    0,
  ); // type not first: the prefix check cannot apply, full parse still counts it
  assert.equal(reordered.turns, 1);
  assert.equal(reordered.contextTokens, 9);
});

// Open-tool-call tracking feeds the dashboard's stall flag (BUGS.md 2026-09-13 sibling):
// a hung command must be nameable in the state cell while it is still open.

test("parseProgress tracks open tool calls and clears them at end", () => {
  const p = parseProgress([SESSION, toolStart("bash", { command: "find / -name x" })], 0);
  assert.deepEqual(
    p.openToolCalls?.map((c) => [c.id, c.label]),
    [["c1", "bash find / -name x"]],
    "the open call is tracked by id with a label that names the command",
  );
  // A parallel sibling stays tracked when one ends (pi runs calls concurrently by default).
  const both = parseProgress(
    [
      SESSION,
      toolStart("bash", { command: "find / -name x" }),
      JSON.stringify({ type: "tool_execution_start", toolCallId: "c2", toolName: "read", args: { path: "/a/b.ts" } }),
      JSON.stringify({ type: "tool_execution_end", toolCallId: "c1", toolName: "bash", result: {}, isError: false }),
    ],
    0,
  );
  assert.deepEqual(both.openToolCalls?.map((c) => c.id), ["c2"]);
  // A new session restores the at-time-zero state (no calls tracked).
  const reset = parseProgress(
    [
      SESSION,
      toolStart("bash", { command: "find / -name x" }),
      JSON.stringify({ type: "session", version: 3, id: "y" }),
    ],
    0,
  );
  assert.equal(reset.openToolCalls?.length ?? 0, 0);
});

test("a content-bearing tool_execution_update moves the open call's activity clock", async () => {
  // Liveness proof: a streaming command that still prints output must not be flagged stalled,
  // so the feed forwards content-bearing updates to the open call's clock.
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [SESSION, toolStart("bash", { command: "npm test" })]);
  const stamp1 = readLiveProgress(root, "clean")?.openToolCalls?.[0]?.lastActivityAt;
  assert.ok(stamp1 !== undefined, "the bash call is open after start");

  await sleep(10); // measurable gap between the start stamp and the update stamp

  fs.appendFileSync(file, toolUpdate("c1", { content: [{ type: "text", text: "test output" }] }) + "\n");
  const p2 = readLiveProgress(root, "clean");
  const stamp2 = p2?.openToolCalls?.[0]?.lastActivityAt;
  assert.ok(stamp2 !== undefined, "the call is still open after the update");
  assert.ok(stamp2 > stamp1, `content-bearing update must move the clock (${stamp2} vs ${stamp1})`);
});

test("content-free tool_execution_updates leave the activity clock alone (no keepalive masking a hang)", async () => {
  // bash emits one empty-content update right after start; a whitespace-only text block is
  // equally content-free. Neither may move the clock, or a hung command that dribbles
  // keepalives would never go stale. Equality is exact: the untouched entry keeps the start
  // stamp's epoch value through the later read, no wall-clock tolerance needed.
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [SESSION, toolStart("bash", { command: "npm test" })]);
  const stamp1 = readLiveProgress(root, "clean")?.openToolCalls?.[0]?.lastActivityAt;
  assert.ok(stamp1 !== undefined);

  await sleep(10);

  fs.appendFileSync(file, toolUpdate("c1", { content: [] }) + "\n");
  fs.appendFileSync(file, toolUpdate("c1", { content: [{ type: "text", text: "   " }] }) + "\n");
  const p2 = readLiveProgress(root, "clean");
  assert.deepEqual(p2?.openToolCalls?.map((c) => c.id), ["c1"], "the call stays open after keepalives");
  assert.equal(
    p2?.openToolCalls?.[0]?.lastActivityAt,
    stamp1,
    "content-free updates must not move the clock — the hang stays nameable",
  );
});

test("a tool_execution_update before any tool call started is ignored", () => {
  // No start means no open-call list yet; the update must not create one (or crash).
  const p = parseProgress(
    [SESSION, toolUpdate("c1", { content: [{ type: "text", text: "orphan output" }] })],
    0,
  );
  assert.equal(p.openToolCalls, undefined, "an update before start creates no tracked call");
  assert.equal(p.toolCalls, 0);
});

test("a tool_execution_update for an unknown id leaves open calls untouched", async () => {
  // pi runs a message's calls concurrently: a sibling's content-bearing update must not be
  // credited to our call — entries are matched by id, never by position.
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [SESSION, toolStart("bash", { command: "npm test" })]);
  const stamp1 = readLiveProgress(root, "clean")?.openToolCalls?.[0]?.lastActivityAt;
  assert.ok(stamp1 !== undefined);

  await sleep(10);

  fs.appendFileSync(file, toolUpdate("cX", { content: [{ type: "text", text: "sibling output" }] }) + "\n");
  const p2 = readLiveProgress(root, "clean");
  assert.deepEqual(p2?.openToolCalls?.map((c) => c.id), ["c1"], "no call opened for the unknown id");
  assert.equal(
    p2?.openToolCalls?.[0]?.lastActivityAt,
    stamp1,
    "another call's update must not move this call's clock",
  );
});

test("stalledToolLabel names the first call silent past the threshold", () => {
  const now = Date.now();
  assert.equal(stalledToolLabel(undefined), undefined, "no tracked calls — no flag");
  // A fresh call is not stalled (freshly fed lines stamp Date.now()).
  assert.equal(
    stalledToolLabel([{ id: "c1", label: "bash npm test", lastActivityAt: now - 1000 }]),
    undefined,
  );
  // Past the five-minute default it names the call.
  assert.equal(
    stalledToolLabel([{ id: "c1", label: "bash find / -name x", lastActivityAt: now - 301_000 }]),
    "bash find / -name x",
  );
  // With parallel calls, the silent one is named even while a sibling streams.
  assert.equal(
    stalledToolLabel([
      { id: "c1", label: "bash npm test", lastActivityAt: now - 1000 },
      { id: "c2", label: "bash find / -name x", lastActivityAt: now - 301_000 },
    ]),
    "bash find / -name x",
  );
  // A zero threshold disables the flag.
  assert.equal(
    stalledToolLabel([{ id: "c1", label: "x", lastActivityAt: now - 999_999 }], now, 0),
    undefined,
  );
});

test("a piped call is flagged past the buffered wall-clock threshold, not the silence one", () => {
  const now = Date.now();
  // End-to-end through the parser: the full raw command rides the open call (BUGS.md
  // 2026-09-28, the dashboard half of the piped-stall fix). Silence past the threshold is
  // still the prescribed shape for a piped verify command (its bytes are held away from pi),
  // but a piped command can also hang (BUGS.md 2026-10-06: a leaked grandchild keeps `tail`
  // from ever seeing EOF), so past the buffered wall-clock threshold it is flagged anyway.
  const piped = "npm run test 2>&1 | tail -8";
  const p = parseProgress([SESSION, toolStart("bash", { command: piped })], 0);
  assert.equal(p.openToolCalls?.[0]?.command, piped, "the full raw command rides the open call");
  assert.equal(
    stalledToolLabel(p.openToolCalls, now + 301_000),
    undefined,
    "silence past the silence threshold is not evidence for a buffered command",
  );
  assert.equal(
    stalledToolLabel(p.openToolCalls, now + 601_000),
    "bash npm run test 2>&1 | tail -8",
    "open past the 10-minute buffered wall-clock floor is a stall",
  );
  // The display label truncates at 32 chars, so a redirect operator can live entirely past
  // it — the classification must read the raw command, never the label.
  const redirected = "npm run test --run ./test/long-suite-name.test.ts > /tmp/tw-out.log";
  const p2 = parseProgress([SESSION, toolStart("bash", { command: redirected })], 0);
  assert.ok(!p2.openToolCalls?.[0]?.label.includes(">"), "the redirect is invisible in the label");
  assert.equal(stalledToolLabel(p2.openToolCalls, now + 301_000), undefined);
  assert.equal(
    stalledToolLabel(p2.openToolCalls, now + 601_000),
    "bash npm run test --run ./test/long-…",
    "a redirected command is flagged past the buffered wall-clock threshold too",
  );
  // A bare (live-stdout) call beside a silent piped one is still named.
  const both = parseProgress(
    [
      SESSION,
      toolStart("bash", { command: piped }),
      JSON.stringify({ type: "tool_execution_start", toolCallId: "c2", toolName: "bash", args: { command: "find / -name x" } }),
    ],
    0,
  );
  assert.equal(stalledToolLabel(both.openToolCalls, now + 301_000), "bash find / -name x");
});

test("a claude call is flagged at the buffered threshold and carries the marker's agent", () => {
  const now = Date.now();
  // The marker's agent reaches the accumulator (readLiveProgress reads it into LiveProgress),
  // and a claude call — which never receives content updates, buffered or not — is classified
  // by the buffered wall-clock threshold (plans/agent-backends.md "Watchdogs and progress").
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  // The start line comes from the real translator, so the flag is exercised on the canonical
  // event claude actually produces while a tool runs, not a hand-written one.
  // The translator also opens the model's answer window (a message_update) on the same message;
  // only the open call is the line this test reads.
  const toolUse = claudeAssistant({ blocks: [claudeToolUse("t1", "Bash", { command: "sleep 999" })], stopReason: "tool_use" });
  const canonicalStart = claudeTranslator()
    .translate(toolUse)
    .filter((line) => JSON.parse(line).type === "tool_execution_start");
  assert.equal(canonicalStart.length, 1, "the translator emits the open call at the tool_use block");
  writeLogLines(file, [
    JSON.stringify({ type: "tumwater_run", kind: "author", agent: "claude" }),
    SESSION,
    ...canonicalStart,
  ]);
  const p = readLiveProgress(root, "clean");
  assert.equal(p?.agent, "claude", "the marker's agent lands on LiveProgress");
  assert.equal(
    stalledToolLabel(p?.openToolCalls, now + 301_000, 300_000, p?.agent),
    undefined,
    "past toolCallStallSeconds but short of the buffered floor is not a claude stall",
  );
  assert.equal(
    stalledToolLabel(p?.openToolCalls, now + 601_000, 300_000, p?.agent),
    "bash sleep 999",
    "past the buffered wall-clock floor it is a claude stall",
  );
  // The same unbuffered command on a pi (or marker-less) run keeps the silence threshold.
  assert.equal(
    stalledToolLabel(
      [{ id: "c1", label: "bash sleep 999", command: "sleep 999", lastActivityAt: now }],
      now + 301_000,
      300_000,
    ),
    "bash sleep 999",
  );
});

test("toolCallStallMs resolves the configured threshold, defaulting to five minutes", () => {
  assert.equal(toolCallStallMs(tmpdir()), 300_000, "no tumwater.json — the documented default");
  const root = tmpdir();
  writeConfig(root, { toolCallStallSeconds: 5 });
  assert.equal(toolCallStallMs(root), 5_000);
});

// A first observation seeds from a bare `size - TAIL_BYTES` offset (BUGS.md 2026-09-22): when
// the log is larger than that window — role logs accumulate across runs up to logMaxBytes —
// the window opens mid-run and the turns it reports counted from an arbitrary byte offset,
// a number with no defined meaning. The fix grows the seed window until it contains the
// log's last `session` event, anchoring the read at a real run boundary.

test("findSeedOffset grows its window until it contains the log's last session", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  const first = assistantLine("before", { tokens: 1 });
  const lines = [first, SESSION, assistantLine("after", { tokens: 2 })];
  writeLogLines(file, lines);
  const size = fs.statSync(file).size;
  const sessionOffset = first.length + 1; // Byte offset of the session line.
  // A 40-byte window cannot hold the session; the scan must grow past it.
  const from = findSeedOffset(file, size, 40);
  assert.ok(from > 0 && from <= sessionOffset, `from=${from}, session at ${sessionOffset}`);
  // A window that already holds the session needs no growth.
  assert.equal(findSeedOffset(file, size, size), 0);
});

test("findSeedOffset returns 0 for a log with no session event", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  writeLogLines(file, [assistantLine("a"), assistantLine("b")]);
  assert.equal(findSeedOffset(file, fs.statSync(file).size, 40), 0);
});

test("readLiveProgress counts a run past the default tail window from its session, not from the window edge", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  // Two turns, a session (the current run's anchor), one turn, then >4 MB of streaming
  // deltas: the last 4 MB hold no session and no turns, so the old seed reported 0 turns
  // for a run whose real count is 1.
  const filler = JSON.stringify({ type: "message_update", delta: "x".repeat(120) });
  const lines = [assistantLine("old run", { tokens: 1 }), SESSION, assistantLine("current", { tokens: 9 })];
  const need = 4 * 1024 * 1024 + 1024 - lines.join("\n").length;
  for (let i = 0, n = Math.ceil(need / filler.length); i < n; i++) lines.push(filler);
  writeLogLines(file, lines);
  const p = readLiveProgress(root, "clean");
  assert.ok(p);
  assert.equal(p.turns, 1, "the run after the last session has exactly one turn");
});

test("readLiveProgress counts every turn of a run larger than the tail window", () => {
  const root = tmpdir();
  const file = piLogPath(root, "clean");
  // One session, then more than 4 MB of assistant turns: the old seed counted only the
  // turns inside the last 4 MB — a fraction of the run — on first observation.
  const lines = [SESSION];
  const turns: string[] = [];
  for (let i = 0; i < 24_000; i++) turns.push(assistantLine(`turn ${i}`, { tokens: 10 }));
  writeLogLines(file, lines.concat(turns));
  assert.ok(fs.statSync(file).size > 4 * 1024 * 1024, "the fixture must exceed the tail window");
  assert.equal(readLiveProgress(root, "clean")?.turns, 24_000);
});

// BUGS.md 2026-10-29: a provider accepted plan's request and never answered it, and the cell said
// only "no agent output", restarting its clock with every pi retry. The pending reply is what lets
// the cell name the real cause and its whole wait.

test("parseProgress tracks an unanswered model request from pi's own timestamp", () => {
  const sent = Date.now() - 12 * 60_000;
  const userStart = JSON.stringify({ type: "message_start", message: { role: "user", content: [], timestamp: sent - 5 } });
  const p = parseProgress([SESSION, userStart, requestStart(sent)], 0);
  assert.deepEqual(p.pendingReply, { since: sent, target: "huggingface/m:deepinfra", attempts: 1 });
  assert.ok(p.unansweredReply, "twelve minutes is past the default five-minute threshold");
  assert.equal(p.unansweredReply.attempts, 1);
  assert.ok(p.unansweredReply.waitedMs >= 12 * 60_000, "the wait counts from when pi sent the request");
});

test("a retry after a failed attempt keeps the wait's start and counts the attempt", () => {
  const sent = Date.now() - 40 * 60_000;
  const p = parseProgress(
    [SESSION, requestStart(sent), errorLine("TimeoutError: Timeout on reading data from socket"), requestStart(sent + 30 * 60_000)],
    0,
  );
  assert.deepEqual(p.pendingReply, { since: sent, target: "huggingface/m:deepinfra", attempts: 2 });
});

test("the first content-bearing delta or an answered message ends the wait; a keepalive does not", () => {
  const sent = Date.now() - 10 * 60_000;
  assert.ok(parseProgress([SESSION, requestStart(sent), delta("")], 0).pendingReply, "an empty delta proves nothing");
  assert.equal(parseProgress([SESSION, requestStart(sent), delta("Let me")], 0).pendingReply, undefined);
  assert.equal(parseProgress([SESSION, requestStart(sent), assistantLine("done")], 0).pendingReply, undefined);
  assert.equal(parseProgress([requestStart(sent), SESSION], 0).pendingReply, undefined, "a new session starts fresh");
});

test("unansweredReply flags a wait only once it reaches the target's threshold", () => {
  const pending = { since: 1_000_000, target: "huggingface/m", attempts: 3 };
  const stallMsFor = () => 300_000;
  assert.equal(unansweredReply(pending, 1_000_000 + 299_999, stallMsFor), undefined);
  assert.deepEqual(unansweredReply(pending, 1_000_000 + 300_000, stallMsFor), { waitedMs: 300_000, attempts: 3 });
  assert.equal(unansweredReply(pending, 2_000_000, () => 0), undefined, "a 0 threshold disables the flag for that model");
  assert.equal(unansweredReply(undefined, 2_000_000, stallMsFor), undefined);
});

test("unansweredReply resolves a per-model override and a cloud default for different targets", () => {
  // The slow local qwen gets the configured 30-minute window; an unlisted cloud model keeps the
  // five-minute `toolCallStallSeconds` default — the same unansweredStallSecondsFor agreement
  // the watchdog and the state cell share.
  const qwen = { since: 1_000_000, target: "qwenrunner/Qwen3.8-27B-MLX-Serve-4bit", attempts: 1 };
  const cloud = { since: 1_000_000, target: "huggingface/m", attempts: 1 };
  const overrides: Record<string, number> = { "qwenrunner/Qwen3.8-27B-MLX-Serve-4bit": 1_800_000 };
  const forTarget = (t: string) => overrides[t] ?? 300_000;
  // At five minutes the cloud model (default 5 m) is flagged, the slow local model is not —
  // still prefilling inside its 30-minute window.
  assert.deepEqual(unansweredReply(cloud, 1_000_000 + 600_000, forTarget), { waitedMs: 600_000, attempts: 1 });
  assert.equal(unansweredReply(qwen, 1_000_000 + 600_000, forTarget), undefined);
  // Past the local override both are flagged.
  assert.deepEqual(unansweredReply(qwen, 1_000_000 + 1_800_000, forTarget), { waitedMs: 1_800_000, attempts: 1 });
  assert.deepEqual(unansweredReply(cloud, 1_000_000 + 1_800_000, forTarget), { waitedMs: 1_800_000, attempts: 1 });
});

test("readLiveProgress clears a pending reply when a later poll brings the answer's first delta", () => {
  const root = tmpdir();
  const file = piLogPath(root, "plan");
  writeLogLines(file, [kindMarker("author"), SESSION, requestStart(Date.now() - 7 * 60_000)]);
  const waiting = readLiveProgress(root, "plan");
  assert.ok(waiting?.unansweredReply, "seven minutes unanswered is flagged");
  fs.appendFileSync(file, `${delta("Reading the plan")}\n`);
  assert.equal(readLiveProgress(root, "plan")?.pendingReply, undefined, "the answer's first delta ends the wait");
});
