/** The run's output streaming (plans/paseo-acp.md "The prompt turn", part 5b/10): each test
 * starts startRunStream against a temp checkout's pi log, appends canonical pi-vocabulary
 * fixture lines, and asserts the updates the stream sends — assistant text and thinking as
 * chunks, tool calls as kind'd cards that close with their status, a gate segment folded to
 * one "Review gate" card with its verdict, and nothing after the stream stops. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startRunStream, type RunStream } from "../src/acp/acp-run-stream.js";
import { piLogPath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";

/** Append one canonical pi event line to the checkout's director pi log. */
function appendPi(root: string, event: Record<string, unknown>): void {
  const file = piLogPath(root, "director");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(event)}\n`);
}

interface StreamRig {
  root: string;
  updates: Record<string, unknown>[];
  stream: RunStream;
}

function streamRig(): StreamRig {
  const root = tmpdir();
  const updates: Record<string, unknown>[] = [];
  const stream = startRunStream({
    root,
    source: "director",
    send: (update) => { updates.push(update as Record<string, unknown>); },
    intervalMs: 5,
  });
  return { root, updates, stream };
}

/** Poll until `predicate` holds, failing the test after a few seconds. */
async function waitFor(predicate: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const texts = (rig: StreamRig): string[] =>
  rig.updates
    .filter((u) => u.sessionUpdate === "agent_message_chunk")
    .map((u) => (u as { content?: { text?: string } }).content?.text ?? "");

const kinds = (rig: StreamRig): (string | undefined)[] =>
  rig.updates
    .filter((u) => u.sessionUpdate === "tool_call")
    .map((u) => u.kind as string | undefined);

test("the author segment streams: text, thinking, and a card per tool call closing with its status", async () => {
  const rig = streamRig();
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "I'll read the plan." }] } });
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "thinking", thinking: "which module?" }] } });
  appendPi(rig.root, { type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: { command: "ls" } });
  appendPi(rig.root, { type: "tool_execution_end", toolCallId: "t1", isError: false, result: { content: [{ type: "text", text: "file.txt" }] } });
  appendPi(rig.root, { type: "tool_execution_start", toolCallId: "t2", toolName: "edit", args: { path: "src/x.ts" } });
  appendPi(rig.root, { type: "tool_execution_end", toolCallId: "t2", isError: true });
  appendPi(rig.root, { type: "tool_execution_start", toolCallId: "t3", toolName: "grep", args: { pattern: "TODO" } });
  appendPi(rig.root, { type: "tool_execution_end", toolCallId: "t3", isError: false });
  appendPi(rig.root, { type: "tool_execution_start", toolCallId: "t4", toolName: "wombat", args: {} });
  appendPi(rig.root, { type: "tool_execution_end", toolCallId: "t4", isError: false });
  await waitFor(() => rig.updates.length >= 10, "every streamed update");
  // Text and thinking ride as their chunk kinds, in order.
  assert.deepEqual(texts(rig), ["I'll read the plan."]);
  const thoughts = rig.updates.filter((u) => u.sessionUpdate === "agent_thought_chunk");
  assert.equal(thoughts.length, 1);
  assert.equal((thoughts[0] as { content?: { text?: string } }).content?.text, "which module?");
  // One card per call, in the plan's kinds; each closes with its status.
  assert.deepEqual(kinds(rig), ["execute", "edit", "search", "other"]);
  const cards = rig.updates.filter((u) => u.sessionUpdate === "tool_call");
  assert.deepEqual(cards.map((c) => c.toolCallId), ["tool:t1", "tool:t2", "tool:t3", "tool:t4"]);
  assert.match(String(cards[0]!.title), /bash/);
  const closes = rig.updates.filter((u) => u.sessionUpdate === "tool_call_update");
  assert.deepEqual(closes.map((c) => [c.toolCallId, c.status]), [
    ["tool:t1", "completed"],
    ["tool:t2", "failed"],
    ["tool:t3", "completed"],
    ["tool:t4", "completed"],
  ]);
  // The end's result text rides the closing update; a result-less end carries none.
  assert.deepEqual((closes[0] as { content?: unknown[] }).content, [{ type: "text", text: "file.txt" }]);
  assert.equal((closes[1] as { content?: unknown[] }).content, undefined);
});

test("lines written before the take are history and never replay", async () => {
  const root = tmpdir();
  fs.mkdirSync(path.dirname(piLogPath(root, "director")), { recursive: true });
  fs.appendFileSync(
    piLogPath(root, "director"),
    `${JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "an earlier run" }] } })}\n`,
  );
  const updates: Record<string, unknown>[] = [];
  const stream = startRunStream({ root, source: "director", send: (update) => { updates.push(update as Record<string, unknown>); }, intervalMs: 5 });
  try {
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(updates, []);
    fs.appendFileSync(
      piLogPath(root, "director"),
      `${JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "the live line" }] } })}\n`,
    );
    await waitFor(() => updates.length === 1, "the live line");
    assert.deepEqual(texts({ root, updates, stream }), ["the live line"]);
  } finally {
    stream.stop();
  }
});

test("a gate segment folds to one Review gate card carrying its verdict, and author resumes after it", async () => {
  const rig = streamRig();
  appendPi(rig.root, { type: "tumwater_run", kind: "gate", agent: "claude", ts: 1700000000000 });
  // The gate's prose stays folded: no chunks, only the card.
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "The change is clean.\nVERDICT: approve" }] } });
  // A second gate message must not open a second card.
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "VERDICT: approve" }] } });
  await waitFor(() => rig.updates.length >= 2, "the gate card and its verdict");
  const card = rig.updates.find((u) => u.sessionUpdate === "tool_call");
  assert.equal(card?.toolCallId, "gate");
  assert.equal(card?.status, "in_progress");
  assert.equal(card?.title, "Review gate");
  assert.equal(texts(rig).length, 0);
  const verdict = rig.updates.find((u) => u.sessionUpdate === "tool_call_update");
  assert.equal(verdict?.toolCallId, "gate");
  assert.equal(verdict?.status, "completed");
  assert.equal(verdict?.title, "Review gate — approved");
  // Back to the author segment: text streams again.
  appendPi(rig.root, { type: "tumwater_run", kind: "author", agent: "claude", ts: 1700000001000 });
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "back to work" }] } });
  await waitFor(() => texts(rig).includes("back to work"), "the author text after the gate");
  // Still exactly one gate card in the whole stream.
  assert.equal(rig.updates.filter((u) => u.sessionUpdate === "tool_call").length, 1);
});

test("a rejected gate fails its card", async () => {
  const rig = streamRig();
  appendPi(rig.root, { type: "tumwater_run", kind: "gate", label: "review" }); // legacy label-only marker
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "VERDICT: reject\nthe tests fail" }] } });
  await waitFor(() => rig.updates.length >= 2, "the gate card and its verdict");
  const verdict = rig.updates.find((u) => u.sessionUpdate === "tool_call_update");
  assert.equal(verdict?.status, "failed");
  assert.equal(verdict?.title, "Review gate — rejected");
});

test("a tool_execution_end for a call the stream did not open updates no card", async () => {
  const rig = streamRig();
  appendPi(rig.root, { type: "tool_execution_end", toolCallId: "from-before-the-take", isError: false });
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "still here" }] } });
  await waitFor(() => texts(rig).includes("still here"), "the text line");
  assert.equal(rig.updates.filter((u) => u.sessionUpdate === "tool_call_update").length, 0);
});

test("nothing written after stop() is sent", async () => {
  const rig = streamRig();
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "before the stop" }] } });
  await waitFor(() => texts(rig).includes("before the stop"), "the first line");
  rig.stream.stop();
  appendPi(rig.root, { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "after the run_end" }] } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(texts(rig), ["before the stop"]);
});
