// PiStreamParser behavior tests, split out of test/pi.test.ts (2026-09-28): pure stream
// parsing — final text, usage, the nothing-to-do/refusal sentinels, error and rate-limit
// classification, compaction, progress counting, and open tool-call tracking. The tests that
// drive the parser through a real (fake-pi) process — the quiet watchdog, stall warnings, and
// runPi lifecycle — stay in test/pi.test.ts.
//
// test/pi-stream.test.ts's edge-shape unit tests (blank-line tolerance, keepalive progress,
// contentless turns, the onToolCallStart hook) merged in here on 2026-09-29: they tested the
// same class at the same level, so the parser now has exactly one unit-test home beside
// pi.test.ts's process-level runs.
import test from "node:test";
import assert from "node:assert/strict";
import { PiStreamParser } from "../src/pi/pi-stream.js";
import { claudeTranslator } from "../src/agent/claude/claude-stream.js";
import { REFUSED_SENTINEL } from "../src/verdict/reply-contract.js";
import { assistantLine, errorLine, thinkingOnlyLine } from "./fixtures/pi-events.js";
import { claudeAssistant, claudeInit, claudeText, claudeToolResult, claudeToolUse } from "./fixtures/claude-events.js";

test("parser keeps the last non-empty assistant text and sums usage", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine("thinking about it", { tokens: 100, output: 40, cost: 0.01 }) + "\n");
  parser.feed(assistantLine("final answer\nSUMMARY: do it", { tokens: 50, output: 10, cost: 0.02 }) + "\n");
  assert.equal(parser.finalText, "final answer\nSUMMARY: do it");
  assert.equal(parser.outputTokens, 50, "output sums across turns");
  assert.equal(parser.peakContextTokens, 100, "peak is the largest request context, not a sum");
  assert.ok(Math.abs(parser.costUsd - 0.03) < 1e-9);
  assert.equal(parser.stopReason, "stop");
  // plans/commit-bodies.md: turns counts completed assistant messages — it feeds
  // PiRunResult.turns, which the commit trailer and the high-friction flag read.
  assert.equal(parser.turns, 2, "one turn per assistant message_end");
});

test("parser sums prompt tokens and freezes the pre-edit prefix at the first edit turn", () => {
  // PLANS.md, per-run prompt-token telemetry: prompt = input + cacheRead + cacheWrite, and
  // the pre-edit prefix includes every turn up to and including the one carrying edit/write.
  const parser = new PiStreamParser();
  const turn = (
    usage: Record<string, unknown>,
    content: Array<{ type: string; text?: string; name?: string }>,
  ): string =>
    JSON.stringify({ type: "message_end", message: { role: "assistant", content, usage, stopReason: "stop" } });

  parser.feed(turn({ input: 100, output: 10, cacheRead: 900, cacheWrite: 50, totalTokens: 1000, cost: { total: 0 } }, [{ type: "text", text: "thinking" }]) + "\n");
  // The second turn carries the edit tool call — its own prompt is still pre-edit.
  parser.feed(turn({ input: 200, output: 20, cacheRead: 1800, cacheWrite: 0, totalTokens: 2000, cost: { total: 0 } }, [{ type: "toolCall", name: "edit" }]) + "\n");
  parser.feed(turn({ input: 300, output: 30, cacheRead: 2700, cacheWrite: 0, totalTokens: 3000, cost: { total: 0 } }, [{ type: "text", text: "done" }]) + "\n");

  assert.equal(parser.promptTokens, 100 + 900 + 50 + 200 + 1800 + 300 + 2700);
  assert.equal(parser.cacheReadTokens, 900 + 1800 + 2700);
  assert.equal(parser.preEditPromptTokens, 100 + 900 + 50 + 200 + 1800);
  assert.equal(parser.firstEditTurn, 2);
});

test("a run with no edit or write has preEditPromptTokens equal to promptTokens", () => {
  const parser = new PiStreamParser();
  const turn = (input: number, cacheRead: number): string =>
    JSON.stringify({
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "x" }],
        usage: { input, cacheRead, cacheWrite: 0, totalTokens: input, output: 0, cost: { total: 0 } },
        stopReason: "stop",
      },
    });
  parser.feed(turn(100, 50) + "\n");
  parser.feed(turn(200, 25) + "\n");
  assert.equal(parser.firstEditTurn, undefined);
  assert.equal(parser.preEditPromptTokens, parser.promptTokens);
  assert.equal(parser.promptTokens, 100 + 50 + 200 + 25);
});

test("parser ignores a model server's string-valued usage numbers instead of poisoning the totals", () => {
  // Some OpenAI-compatible servers serialize usage numbers as JSON strings; `?? 0` would let
  // one through, turning costUsd into a string and then NaN — a cap that never trips and a
  // dashboard rendering "$NaN".
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "hi" }],
        usage: { totalTokens: "120", output: "40", cost: { total: "0.01" } },
        stopReason: "stop",
      },
    }) + "\n",
  );
  parser.feed(assistantLine("done", { tokens: 50, output: 10, cost: 0.02 }) + "\n");
  assert.equal(parser.outputTokens, 10, "the string turn's usage is ignored, the good turn's kept");
  assert.equal(parser.peakContextTokens, 50, "the string context is ignored, not NaN");
  assert.ok(Math.abs(parser.costUsd - 0.02) < 1e-9, "only usable costs sum");
});

test("parser drops negative and non-finite usage numbers", () => {
  const parser = new PiStreamParser();
  // 1e999 overflows JSON.parse to Infinity; a negative output would run the token total
  // backwards and a negative cost the spend total.
  parser.feed(
    '{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"hi"}],'
      + '"usage":{"totalTokens":-1,"output":-5,"cost":{"total":1e999}},"stopReason":"stop"}}\n',
  );
  parser.feed(assistantLine("done", { tokens: 50, output: 10, cost: 0.02 }) + "\n");
  assert.equal(parser.outputTokens, 10);
  assert.equal(parser.peakContextTokens, 50);
  assert.ok(Math.abs(parser.costUsd - 0.02) < 1e-9);
});

test("parser reads a non-array or non-object message content as empty instead of throwing", () => {
  // pi's stdout is unvalidated JSON: a torn/foreign message_end whose `content` is an object,
  // a scalar, or an array holding a null/scalar entry must read as no blocks. `.filter`/`.some`
  // on the raw field would otherwise throw straight out of the child's stdout data handler.
  const parser = new PiStreamParser();
  parser.feed('{"type":"message_end","message":{"role":"assistant","content":{},"stopReason":"stop"}}\n');
  parser.feed('{"type":"message_end","message":{"role":"assistant","content":"nope","stopReason":"stop"}}\n');
  parser.feed(
    '{"type":"message_end","message":{"role":"assistant","content":[null,5,{"type":"text","text":"ok"}],'
      + '"stopReason":"stop"}}\n',
  );
  assert.equal(parser.finalText, "ok", "the valid text block is still read");
  assert.equal(parser.finalMessageContentless, false, "the text block makes the final turn contentful");
  assert.equal(parser.turns, 3, "each assistant message_end still counts a turn");
});

test("parser counts zero turns when no assistant message completes", () => {
  // Structural events (turn boundaries), streaming updates, and user messages are not
  // completed assistant turns — only an assistant message_end counts one.
  const parser = new PiStreamParser();
  parser.feed(JSON.stringify({ type: "turn_start" }) + "\n");
  parser.feed(
    JSON.stringify({
      type: "message_update",
      message: { role: "assistant", content: [{ type: "thinking", thinking: "hmm" }] },
    }) + "\n",
  );
  parser.feed(
    JSON.stringify({
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: "prompt" }] },
    }) + "\n",
  );
  assert.equal(parser.turns, 0);
});

test("parser keeps a sentinel declared in an intermediate message (regression)", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine("TUMWATER_NOTHING_TO_DO", { tokens: 10 }) + "\n");
  parser.feed(assistantLine("all done", { tokens: 5 }) + "\n");
  assert.equal(parser.finalText, "all done", "finalText stays the last message");
  assert.ok(parser.declaredNothingToDo, "sentinel from an earlier turn is not lost");
});

test("parser does not flag nothing-to-do when no message carries the sentinel", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine("thinking about it") + "\n");
  parser.feed(assistantLine("all done\nSUMMARY: x") + "\n");
  assert.equal(parser.declaredNothingToDo, false);
});

// The refusal flag and reason must survive later messages, mirroring the nothing-to-do sentinel
// (a compliant run emits the sentinel once, in its final message — but a closing remark after it
// must not erase the declaration).

test("parser records refused + reason from the sentinel line", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine(`declining\n${REFUSED_SENTINEL}: plan conflicts with PRINCIPLES.md`) + "\n");
  assert.equal(parser.refused, true);
  assert.equal(parser.refusedReason, "plan conflicts with PRINCIPLES.md");
});

test("parser keeps a refusal declared in an intermediate message (regression)", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine(`${REFUSED_SENTINEL}: too risky to land`) + "\n");
  parser.feed(assistantLine("closing remarks about the refusal") + "\n");
  assert.equal(parser.finalText, "closing remarks about the refusal", "finalText stays the last message");
  assert.equal(parser.refused, true, "refusal from an earlier turn is not lost");
  assert.equal(parser.refusedReason, "too risky to land");
});

test("parser does not treat a bare sentinel as a refusal", () => {
  // BUGS.md 2026-09-23: the refusal comes only from an anchored line with a reason — a bare
  // sentinel is a mention, not a declaration, and must not route the run to handleRefusal.
  const parser = new PiStreamParser();
  parser.feed(assistantLine(REFUSED_SENTINEL) + "\n");
  assert.equal(parser.refused, false);
  assert.equal(parser.refusedReason, "");
});

test("parser does not treat a mid-sentence mention as a refusal", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine(`I would say ${REFUSED_SENTINEL}: no, let me keep going`) + "\n");
  assert.equal(parser.refused, false, "only an anchored line declares a refusal");
  assert.equal(parser.refusedReason, "");
});

test("parser clears the refusal when a negating reason follows it, last line wins both ways", () => {
  // BUGS.md 2026-09-23: `TUMWATER_REFUSED: none` on an ordinary work-completed reply must not
  // refuse; and the run's FINAL anchored line is its verdict in both directions — a real
  // reason after a negation refuses again, a negation after a real reason clears.
  const parser = new PiStreamParser();
  parser.feed(assistantLine(`${REFUSED_SENTINEL}: too risky to land`) + "\n");
  parser.feed(assistantLine(`reconsidered\n${REFUSED_SENTINEL}: none`) + "\n");
  assert.equal(parser.refused, false, "a negating reason clears an earlier refusal");
  assert.equal(parser.refusedReason, "");
  parser.feed(assistantLine(`${REFUSED_SENTINEL}: on reflection, still too risky`) + "\n");
  assert.equal(parser.refused, true, "a real reason after a negation refuses again");
  assert.equal(parser.refusedReason, "on reflection, still too risky");
});

test("parser never refuses on a negating reason alone, in every recorded shape", () => {
  // The exact shapes the discarded runs emitted (BUGS.md 2026-09-23): `none`, `(none — no
  // entry refused this run)`, and the empty reason a bare labeled line leaves.
  for (const text of [
    `${REFUSED_SENTINEL}: none`,
    `${REFUSED_SENTINEL}: (none — no entry refused this run)`,
    `${REFUSED_SENTINEL}: n/a`,
    `${REFUSED_SENTINEL}: N/A`,
    `${REFUSED_SENTINEL}:`,
  ]) {
    const parser = new PiStreamParser();
    parser.feed(assistantLine(`all done\nSUMMARY: shipped it\n${text}`) + "\n");
    assert.equal(parser.refused, false, `not a refusal: ${JSON.stringify(text)}`);
    assert.equal(parser.refusedReason, "");
  }
});

test("parser does not set refused when no message carries the sentinel", () => {
  const parser = new PiStreamParser();
  parser.feed(assistantLine("all done\nSUMMARY: fix it") + "\n");
  assert.equal(parser.refused, false);
  assert.equal(parser.refusedReason, "");
});

test("parser flags a contentless final message (generation cut off mid-stream)", () => {
  // A thinking-only LAST message is the cut-off signature (observed live: pi clamped
  // max_output_tokens to 16 near the declared context window and LM Studio reported the
  // truncation as a normal stop).
  const parser = new PiStreamParser();
  parser.feed(assistantLine("reading files") + "\n");
  parser.feed(thinkingOnlyLine("git.ts looks clean. Next let's check gui.ts (16:3", { output: 16 }) + "\n");
  assert.ok(parser.finalMessageContentless, "thinking-only final message is contentless");
  assert.equal(parser.finalText, "reading files", "earlier text is retained for the summary");

  // Only the LAST message counts: a substantive message after a cut-off clears the flag.
  const recovered = new PiStreamParser();
  recovered.feed(thinkingOnlyLine("hmm") + "\n");
  recovered.feed(assistantLine("SUMMARY: fix it") + "\n");
  assert.equal(recovered.finalMessageContentless, false);

  // A tool call is substantive content even without a text block.
  const toolOnly = new PiStreamParser();
  toolOnly.feed(
    JSON.stringify({
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "toolCall", name: "bash" }],
        stopReason: "toolUse",
      },
    }) + "\n",
  );
  assert.equal(toolOnly.finalMessageContentless, false);
});

test("parser tracks whether any assistant message carried content of its own", () => {
  // The 2026-10-06 provider error shape: one message_end with empty content and stopReason
  // "error". It counts as a turn but produced nothing, so a dirty worktree is not this run's.
  const failed = new PiStreamParser();
  failed.feed(errorLine("400: model_not_supported") + "\n");
  assert.equal(failed.turns, 1, "the provider's error turn still counts as a turn");
  assert.equal(failed.producedAssistantContent, false, "an empty error turn produced nothing");

  const worked = new PiStreamParser();
  worked.feed(assistantLine("editing the file") + "\n");
  worked.feed(errorLine("connection lost") + "\n");
  assert.equal(
    worked.producedAssistantContent,
    true,
    "an earlier content turn is this run's own work",
  );
});

test("parser records that pi auto-compacted the session", () => {
  const parser = new PiStreamParser();
  assert.equal(parser.compacted, false);
  assert.equal(parser.compactions, 0, "no event has arrived, so nothing was written");
  parser.feed(JSON.stringify({ type: "compaction_start", reason: "threshold" }) + "\n");
  // pi emits the start before it has summarized anything, so a start alone is not evidence a
  // compaction exists (BUGS.md 2026-11-18) — only the completed end is.
  assert.equal(parser.compacted, false, "a compaction that never completed wrote nothing");
  assert.equal(parser.compactions, 0, "a start alone counts as no compaction");
  parser.feed(
    JSON.stringify({ type: "compaction_end", reason: "threshold", result: { summary: "s" }, aborted: false }) + "\n",
  );
  assert.ok(parser.compacted, "a completed compaction marks the session compacted");
  assert.equal(parser.compactions, 1, "a completed compaction counts as one");
});

test("parser counts a completed compaction from either arm, never more than one per event", () => {
  // The count is the flag's evidence rule read as a number: pi's automatic compaction arrives
  // as a completed `compaction_end` and a checkpoint's as the boundary draft's
  // `entry_appended`, so a run rewritten once by each path counts 2 — the case the collapsed
  // boolean hid, where five rewrites and one looked identical.
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({ type: "compaction_end", reason: "threshold", result: { summary: "s" }, aborted: false }) + "\n",
  );
  parser.feed(
    JSON.stringify({
      type: "entry_appended",
      entry: { type: "compaction", id: "c1", summary: "s", firstKeptEntryId: "e4", details: { kind: "checkpoint" } },
    }) + "\n",
  );
  assert.equal(parser.compactions, 2, "one completed end and one appended compaction entry");
  assert.equal(parser.compacted, true, "the flag keeps its exact meaning beside the count");
});

test("the parser splits the compaction count by origin: only a checkpoint's details kind counts", () => {
  // The split lives on the payload's `details`: our checkpoint extension stamps
  // `{ kind: "checkpoint", accepted, declined }` on the compaction entry it drafts
  // (src/pi-extension/checkpoint.ts) and pi 1.5.2 carries that details through on both arms, while
  // pi's own automatic compaction gets its details from compact() (`{ readFiles, modifiedFiles }`,
  // no kind) or reports none at all. So an origin the harness never asked for stays in the
  // total and out of the split — the rule that keeps the split from ever exceeding the count.
  const checkpointDetails = { kind: "checkpoint", accepted: ["one"], declined: [] };
  const automaticDetails = { readFiles: ["src/a.ts"], modifiedFiles: [] };
  const cases: { name: string; lines: Record<string, unknown>[]; compactions: number; checkpoint: number }[] = [
    {
      name: "compaction_end carrying the checkpoint details",
      lines: [{ type: "compaction_end", reason: "manual", result: { summary: "s", details: checkpointDetails }, aborted: false }],
      compactions: 1,
      checkpoint: 1,
    },
    {
      name: "compaction_end carrying compact()'s own details",
      lines: [{ type: "compaction_end", reason: "threshold", result: { summary: "s", details: automaticDetails }, aborted: false }],
      compactions: 1,
      checkpoint: 0,
    },
    {
      name: "compaction_end with no details at all (a claude compact_boundary translated here)",
      lines: [{ type: "compaction_end", reason: "threshold", result: { summary: "s" }, aborted: false }],
      compactions: 1,
      checkpoint: 0,
    },
    {
      name: "an appended compaction entry with the checkpoint details",
      lines: [{ type: "entry_appended", entry: { type: "compaction", id: "c1", summary: "s", firstKeptEntryId: "e4", details: checkpointDetails } }],
      compactions: 1,
      checkpoint: 1,
    },
    {
      name: "an appended compaction entry with empty details",
      lines: [{ type: "entry_appended", entry: { type: "compaction", id: "c1", summary: "s", firstKeptEntryId: "e4", details: {} } }],
      compactions: 1,
      checkpoint: 0,
    },
    {
      name: "an appended compaction entry with no details",
      lines: [{ type: "entry_appended", entry: { type: "compaction", id: "c1", summary: "s", firstKeptEntryId: "e4" } }],
      compactions: 1,
      checkpoint: 0,
    },
    {
      name: "a details-bearing end that aborted counts on neither arm",
      lines: [{ type: "compaction_end", reason: "manual", result: { summary: "s", details: checkpointDetails }, aborted: true }],
      compactions: 0,
      checkpoint: 0,
    },
    {
      name: "a non-compaction entry carrying checkpoint details counts on neither arm",
      lines: [{ type: "entry_appended", entry: { type: "context_edit", id: "x1", targetId: "m1", replacement: null, details: checkpointDetails } }],
      compactions: 0,
      checkpoint: 0,
    },
  ];
  for (const c of cases) {
    const parser = new PiStreamParser();
    for (const l of c.lines) parser.feed(JSON.stringify(l) + "\n");
    assert.equal(parser.compactions, c.compactions, `${c.name}: the total`);
    assert.equal(parser.checkpointCompactions, c.checkpoint, `${c.name}: the checkpoint-driven share`);
    assert.ok(parser.checkpointCompactions <= parser.compactions, `${c.name}: the split never exceeds the total`);
  }
});

test("the origin split sums across a mixed run: one checkpoint-driven and one automatic rewrite", () => {
  // The live ledger's shape (BUGS.md 2026-11-19): one run rewritten several times, some by the
  // operator's checkpoints and some by pi's own threshold — the case the collapsed boolean and
  // the single total both hid. The checkpoint arm arrives as the boundary draft's entry_appended
  // and the automatic one as pi's compaction_end carrying compact()'s details.
  const parser = new PiStreamParser();
  const line = (event: Record<string, unknown>) => JSON.stringify(event) + "\n";
  parser.feed(line({ type: "entry_appended", entry: { type: "compaction", id: "c1", summary: "s", firstKeptEntryId: "e4", details: { kind: "checkpoint", accepted: [], declined: [] } } }));
  parser.feed(line({ type: "compaction_end", reason: "threshold", result: { summary: "a", details: { readFiles: [], modifiedFiles: [] } }, aborted: false }));
  assert.equal(parser.compactions, 2, "both rewrites count in the total");
  assert.equal(parser.checkpointCompactions, 1, "and only the operator's checkpoint counts in the split");

  // A bare compaction_end result — an older pi build, or a payload with no details at all — stays
  // in the total alone.
  const bare = new PiStreamParser();
  bare.feed(line({ type: "compaction_end", reason: "threshold", result: {}, aborted: false }));
  assert.equal(bare.compactions, 1, "a bare result still counts as one compaction");
  assert.equal(bare.checkpointCompactions, 0, "and names no origin");
});

test("parser ignores a compaction_end that aborted or failed", () => {
  // pi's failure arms emit the end with no result: `result: undefined` with `aborted: true`
  // when it was cancelled, and with an `errorMessage` when the summary call itself failed.
  // The last case is the defensive arm INV-DD1 names: pi 1.5.2 never pairs a result with
  // `aborted: true`, so without this line the aborted guard could be dropped with a green suite.
  for (const end of [
    { type: "compaction_end", reason: "manual", result: undefined, aborted: true },
    { type: "compaction_end", reason: "overflow", result: undefined, aborted: false, errorMessage: "Compaction failed: x" },
    { type: "compaction_end", reason: "manual", result: { summary: "s" }, aborted: true },
  ]) {
    const parser = new PiStreamParser();
    parser.feed(JSON.stringify({ type: "compaction_start", reason: end.reason }) + "\n");
    parser.feed(JSON.stringify(end) + "\n");
    assert.equal(parser.compacted, false, JSON.stringify(end));
    assert.equal(parser.compactions, 0, `${JSON.stringify(end)} counts as no compaction`);
  }
});

test("a boundary-draft compaction entry_appended marks the session compacted", () => {
  // A checkpoint writes its compaction entry as a turn-boundary draft, so the session holds it
  // the moment pi appends it — the entry already exists when `entry_appended` fires, which meets
  // the same completion bar a completed `compaction_end` does.
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({
      type: "entry_appended",
      entry: { type: "compaction", id: "c1", summary: "s", firstKeptEntryId: "e4", details: { kind: "checkpoint" } },
    }) + "\n",
  );
  assert.ok(parser.compacted, "an appended compaction entry is a written compaction");
  assert.equal(parser.compactions, 1, "and it counts as one compaction");
});

test("an entry_appended of any other entry type is not compaction evidence", () => {
  // context_edit is the neighbour that proves the type guard: pi appends one through the same
  // boundary-draft path (context-shake), and it rewrites nothing.
  for (const entry of [
    { type: "context_edit", id: "x1", targetId: "m1", replacement: null },
    { type: "message", id: "m2", message: { role: "assistant", content: [] } },
    { id: "m3" },
    "not-an-object",
  ]) {
    const parser = new PiStreamParser();
    parser.feed(JSON.stringify({ type: "entry_appended", entry }) + "\n");
    assert.equal(parser.compacted, false, JSON.stringify(entry));
    assert.equal(parser.compactions, 0, `${JSON.stringify(entry)} counts as no compaction`);
  }
});

test("parser counts a compaction that never completed as forward progress", () => {
  // The progress count keeps the hang watchdog off a run that is mid-compaction, so the
  // stricter `compacted` rule must not stop the start event from counting.
  const parser = new PiStreamParser();
  parser.feed(JSON.stringify({ type: "compaction_start", reason: "manual" }) + "\n");
  assert.equal(parser.progressCount, 1, "the start is still progress");
});

test("parser handles chunked lines and ignores noise", () => {
  const parser = new PiStreamParser();
  const line = assistantLine("hello", { tokens: 5 });
  parser.feed(line.slice(0, 20));
  parser.feed(line.slice(20) + "\nnot json\n" + JSON.stringify({ type: "turn_start" }) + "\n");
  assert.equal(parser.finalText, "hello");
  assert.equal(parser.peakContextTokens, 5);
});

test("parser skips valid-JSON non-object lines without throwing or counting progress", () => {
  // pi's stream is one JSON object per line. A stray `null` used to throw a TypeError out of
  // feed() (reading `.errorMessage` off null), and a scalar passed the truthy check and was
  // counted as forward progress — resetting the hang watchdog for a line that proves nothing.
  const parser = new PiStreamParser();
  parser.feed("null\n5\n[]\n\"noise\"\n");
  assert.equal(parser.progressCount, 0, "non-object lines are not forward progress");
  parser.feed(JSON.stringify({ type: "turn_start" }) + "\n");
  assert.equal(parser.progressCount, 1, "a real event still counts");
});

test("parser records error messages and clears them after a later success", () => {
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({
      type: "message_end",
      message: { role: "assistant", content: [], stopReason: "error", errorMessage: "Connection error." },
    }) + "\n",
  );
  assert.equal(parser.errorMessage, "Connection error.");
  assert.equal(parser.stopReason, "error");
  parser.feed(assistantLine("recovered") + "\n");
  assert.equal(parser.errorMessage, undefined);
  assert.equal(parser.stopReason, "stop");
});

test("parser flags the LM Studio predict-stream timeout as a transient server failure (regression)", () => {
  const parser = new PiStreamParser();
  parser.feed(
    errorLine("Engine protocol predict stream timed out after 600000ms without receiving data.") + "\n",
  );
  assert.equal(parser.transientServerTimeout, true);
  assert.equal(parser.contextExceeded, false, "a timeout is not a context overflow");
  assert.equal(parser.stopReason, "error");
});

test("parser does not flag other errors as transient server timeouts", () => {
  const parser = new PiStreamParser();
  parser.feed(errorLine("Connection error.") + "\n");
  parser.feed(
    JSON.stringify({ type: "error", errorMessage: "request timed out after 30s" }) + "\n",
  );
  assert.equal(parser.transientServerTimeout, false);
});

test("parser flags a provider 429 rate-limit rejection as transient, with its Retry-After hint (regression, BUGS.md 2026-09-21)", () => {
  const parser = new PiStreamParser();
  parser.feed(errorLine('429 "Rate limit exceeded"') + "\n");
  assert.equal(parser.transientRateLimit, true);
  assert.equal(parser.retryAfterSeconds, undefined, "no hint in the observed team error text");
  assert.equal(parser.transientServerTimeout, false, "a rate limit is its own class, not a stream timeout");
});

test("parser flags a plain-text quota wall (no 429, no 'rate limit' prose) as a transient rate limit (regression, BUGS.md 2026-11-09)", () => {
  const parser = new PiStreamParser();
  parser.feed(errorLine("You’ve hit your usage limit. Upgrade to Pro or try again at 9:09 AM.") + "\n");
  assert.equal(parser.transientRateLimit, true, "a usage-limit refusal is the transient rate limit it is");
  assert.equal(parser.configError, false, "it is not a config error");
  assert.equal(parser.transientBackend, false, "it is not a backend failure");
  // The existing prose arms are unchanged: a text that is neither a 429 nor a quota wall still
  // reads as whatever it always read as.
  const other = new PiStreamParser();
  other.feed(errorLine("gateway retry after 30s") + "\n");
  assert.equal(other.transientRateLimit, false, "a Retry-After outside a quota/limit is not one");
});

test("parser captures a Retry-After delay from the rate-limit error text and ignores it on other errors", () => {
  const parser = new PiStreamParser();
  parser.feed(errorLine("Too Many Requests — retry after 30s") + "\n");
  assert.equal(parser.transientRateLimit, true);
  assert.equal(parser.retryAfterSeconds, 30);
  const other = new PiStreamParser();
  other.feed(errorLine("gateway retry after 30s") + "\n");
  assert.equal(other.transientRateLimit, false, "a Retry-After hint outside a rate limit is not one");
  assert.equal(other.retryAfterSeconds, undefined);
});

test("parser ignores user message_end events", () => {
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: "prompt" }] },
    }) + "\n",
  );
  assert.equal(parser.finalText, "");
});

// Progress counting feeds the quiet watchdog (runPi kills a run that stops making progress):
// structural/boundary events count, and so does a content-bearing streaming delta — a long
// thinking block on a slow model emits nothing else for its whole duration, so ignoring
// deltas quiet-killed live runs (BUGS.md 2026-10-17). A content-free keepalive (in any shape)
// still counts for nothing, so a zombie stream cannot hold the watchdog off.

test("content-bearing message updates count as progress; content-free ones do not", () => {
  const parser = new PiStreamParser();
  // Current wire format: constant-size usage plus a small delta event, no cumulative message.
  const update = (delta: string) =>
    JSON.stringify({
      type: "message_update",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: {} },
      assistantMessageEvent: { type: "thinking_delta", contentIndex: 0, delta },
    }) + "\n";
  parser.feed(update("a"));
  parser.feed(update("ab"));
  assert.equal(parser.progressCount, 2, "a delta carrying text is real generation");
  parser.feed(update(""));
  parser.feed(update("   "));
  assert.equal(parser.progressCount, 2, "an empty or whitespace-only delta is a keepalive");
  parser.feed(JSON.stringify({ type: "turn_end" }) + "\n");
  assert.equal(parser.progressCount, 3, "structural events are progress");
});

test("message updates with no delta event never count as progress", () => {
  const parser = new PiStreamParser();
  // The pre-strip wire format carried a growing message snapshot and no delta event; whatever
  // arrives under the message_update type without a content-bearing delta is a keepalive and
  // must not count as progress.
  parser.feed(
    JSON.stringify({
      type: "message_update",
      message: { role: "assistant", content: [{ type: "text", text: "a".repeat(50) }] },
    }) + "\n",
  );
  assert.equal(parser.progressCount, 0);
});

test("parser tracks open tool calls across start, update, and end", () => {
  const parser = new PiStreamParser();
  assert.equal(parser.openToolCalls.length, 0);
  parser.feed(
    JSON.stringify({ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: { command: "find / -name x" } }) + "\n",
  );
  assert.deepEqual(
    parser.openToolCalls.map((c) => [c.id, c.label]),
    [["c1", "bash find / -name x"]],
    "the open call is tracked by id with a label that names the command",
  );
  const call = parser.openToolCalls[0];
  assert.ok(call, "one entry for the started call");
  // A content-bearing update moves the activity clock…
  call.lastActivityAt -= 60_000; // simulate a minute of silence
  const beforeUpdate = Date.now();
  parser.feed(
    JSON.stringify({
      type: "tool_execution_update",
      toolCallId: "c1",
      toolName: "bash",
      args: {},
      partialResult: { content: [{ type: "text", text: "some output" }] },
    }) + "\n",
  );
  assert.ok(call.lastActivityAt >= beforeUpdate, "content update moves the clock");
  // …but an empty-content one (bash emits it right after start) does not.
  call.lastActivityAt -= 60_000;
  const before = call.lastActivityAt;
  parser.feed(
    JSON.stringify({
      type: "tool_execution_update",
      toolCallId: "c1",
      toolName: "bash",
      args: {},
      partialResult: { content: [] },
    }) + "\n",
  );
  assert.equal(call.lastActivityAt, before, "empty-content update does not move the clock");
  // An end clears only its own call — parallel siblings stay tracked.
  parser.feed(JSON.stringify({ type: "tool_execution_start", toolCallId: "c2", toolName: "read", args: { path: "/a/b.ts" } }) + "\n");
  parser.feed(JSON.stringify({ type: "tool_execution_end", toolCallId: "c1", toolName: "bash", result: {}, isError: false }) + "\n");
  assert.deepEqual(parser.openToolCalls.map((c) => c.id), ["c2"]);
});

test("a start without toolName still names the command (or 'tool') in the open-call label", () => {
  const parser = new PiStreamParser();
  // pi omits toolName on some start events: the warning must name the bare command, with no
  // leading space and no empty name.
  parser.feed(JSON.stringify({ type: "tool_execution_start", toolCallId: "c1", args: { command: "sleep 999" } }) + "\n");
  assert.deepEqual(
    parser.openToolCalls.map((c) => c.label),
    ["sleep 999"],
    "no toolName — the label is the bare command, not ' sleep 999' or ''",
  );
  // No name and no recognizable arg falls back to 'tool', like src/ui/progress-data.ts's stall
  // flag.
  parser.feed(JSON.stringify({ type: "tool_execution_start", toolCallId: "c2", args: {} }) + "\n");
  assert.deepEqual(parser.openToolCalls.map((c) => c.label), ["sleep 999", "tool"]);
});

test("parser flags context-exceeded errors surfaced in retry events", () => {
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({
      type: "auto_retry_start",
      attempt: 3,
      errorMessage:
        'Engine protocol predict stream returned an error: {"code":500,"message":"Context size has been exceeded.","type":"server_error"}',
    }) + "\n",
  );
  assert.equal(parser.contextExceeded, true);
  const clean = new PiStreamParser();
  clean.feed(JSON.stringify({ type: "auto_retry_start", errorMessage: "Connection error." }) + "\n");
  assert.equal(clean.contextExceeded, false);
});

test("feed skips blank and whitespace-only lines without delivering them to onLine", () => {
  const parser = new PiStreamParser();
  const seen: string[] = [];
  const good = assistantLine("hello", { tokens: 5 });

  // Leading, trailing, and interior blank lines — the whitespace case matters because pi can
  // end a chunk with a bare newline; feeding "" to the raw-log callback (or parsing it) would
  // both pollute the transcript and, for a non-whitespace-tolerant check, throw on JSON.parse.
  parser.feed(`\n  \n${good}\n\t\n\n`, (line) => seen.push(line));

  assert.deepEqual(seen, [good], "only the non-blank line reaches onLine");
  assert.equal(parser.finalText, "hello");
  assert.equal(parser.turns, 1, "the blank lines are not parsed as events");
  assert.equal(parser.progressCount, 1);
});

test("content-free tool_execution_updates do not count as progress (no keepalive reset of the hang watchdog)", () => {
  // progressCount drives runPi's quiet watchdog (src/pi/pi-watchdogs.ts's allowedSilenceMs): a
  // zombie stream that emits periodic content-free tool_execution_update keepalives must not
  // reset it, the same rule a content-free message_update delta obeys. Only a content-bearing
  // update counts.
  const parser = new PiStreamParser();
  const line = (event: Record<string, unknown>) => JSON.stringify(event) + "\n";
  parser.feed(
    line({ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: { command: "sleep 600" } }) +
      line({ type: "tool_execution_update", toolCallId: "c1", partialResult: { content: [{ type: "text", text: "" }] } }) +
      line({ type: "tool_execution_update", toolCallId: "c1", partialResult: { content: [] } }) +
      line({ type: "tool_execution_update", toolCallId: "c1", partialResult: {} }),
  );
  assert.equal(parser.progressCount, 1, "only the start counts — keepalive updates do not reset the watchdog");
  assert.equal(parser.openToolCalls.length, 1, "the call stays tracked");
  parser.feed(
    line({ type: "tool_execution_update", toolCallId: "c1", partialResult: { content: [{ type: "text", text: "alive" }] } }),
  );
  assert.equal(parser.progressCount, 2, "a content-bearing update is real progress");
});

test("an assistant message_end with no content array is handled as an empty, contentless turn", () => {
  const parser = new PiStreamParser();
  // No `content` field at all: messageText's `?? []` fallback and finalMessageContentless'
  // `msg.content ?? []` must both tolerate it (a TypeError here would crash the whole parse).
  parser.feed(
    JSON.stringify({
      type: "message_end",
      message: {
        role: "assistant",
        usage: { totalTokens: 7, output: 3, cost: { total: 0 } },
        stopReason: "stop",
      },
    }) + "\n",
  );

  assert.equal(parser.finalText, "", "no text blocks");
  assert.equal(parser.finalMessageContentless, true);
  assert.equal(parser.turns, 1);
  assert.equal(parser.outputTokens, 3);
  assert.equal(parser.peakContextTokens, 7);
});

test("onToolCallStart observes each tool call once, at its start, with pi's name and raw args", () => {
  const seen: Array<[string, unknown]> = [];
  const parser = new PiStreamParser((toolName, args) => seen.push([toolName, args]));
  const line = (event: Record<string, unknown>) => JSON.stringify(event) + "\n";
  parser.feed(
    line({ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: { command: "npm test" } }) +
      line({ type: "tool_execution_update", toolCallId: "c1", partialResult: { content: [{ type: "text", text: "ok" }] } }) +
      line({ type: "tool_execution_end", toolCallId: "c1", result: {}, isError: false }) +
      // pi omits toolName on some start events: the hook still fires, with an empty name.
      line({ type: "tool_execution_start", toolCallId: "c2", args: { command: "ls" } }),
  );
  assert.deepEqual(seen, [
    ["bash", { command: "npm test" }],
    ["", { command: "ls" }],
  ]);
  // The hook only observes: the parser's own open-call tracking runs exactly as without it.
  assert.deepEqual(parser.openToolCalls.map((c) => c.id), ["c2"]);
});

// The backend-failure classification (PLANS.md 2026-09-29): the non-429 provider-wide
// failures — connection errors, request timeouts, 5xx status texts, model-load failures —
// set transientBackend with the kind the team-wide hold groups storms by, while 429 texts
// stay rate-limit-only (rate-limit is matched first, so a 429 is never also a backend
// failure).
test("parser classifies backend-failure error texts into the kinds", () => {
  const cases: Array<[string, string]> = [
    ["Connection error.", "connection"],
    ["fetch failed: connect ECONNREFUSED 127.0.0.1:11434", "connection"],
    ["read ECONNRESET from provider", "connection"],
    ["Request timed out", "timeout"],
    ["request timed out after 30s", "timeout"],
    ["500 Internal Server Error", "server"],
    ["502 Bad Gateway", "server"],
    ["503 Service Unavailable", "server"],
    ["504 Gateway Timeout", "server"],
    // The provider pausing itself team-wide: a 503 whose body carries prose rather than
    // a status phrase — the 2026-10-08 digest's #2 loss cause, unclassified before this
    // (BUGS.md 2026-10-08).
    ["503 \"Provider 'deepinfra' is currently failing for model 'deepseek-ai/DeepSeek-V4.1-Flash' and has been paused by the provider\"", "server"],
    ["Failed to load model: llama-3-70b", "model-load"],
    // undici's bare word when it cuts the HTTP stream — the 2026-09-30 digest's #2 loss
    // cause, silent before this classification (BUGS.md 2026-09-30). With prefix and
    // punctuation too, as pi renders wrapped provider errors.
    ["terminated", "stream-severed"],
    ["terminated.", "stream-severed"],
    ["Error: terminated", "stream-severed"],
    // oMLX's memory-guard kill mid-prefill when the host exceeds its memory ceiling — the
    // 2026-12-07 window's #1 loss cause, unclassified before this kind.
    ["oMLX memory guard aborted this request mid-prefill: Request aborted: process memory limit exceeded (usage 97.7 GB, abort threshold (hard watermark) 76.7 GB, dynamic ceiling 80.8 GB)", "memory"],
    ["process memory limit exceeded", "memory"],
  ];
  for (const [text, kind] of cases) {
    const parser = new PiStreamParser();
    parser.feed(errorLine(text) + "\n");
    assert.equal(parser.transientBackend, true, `${text} is a backend failure`);
    assert.equal(parser.backendFailureKind, kind, `${text} classifies as ${kind}`);
  }
});

test("parser never claims a 429 text as a backend failure", () => {
  const parser = new PiStreamParser();
  parser.feed(errorLine('429 "Rate limit exceeded"') + "\n");
  assert.equal(parser.transientRateLimit, true);
  assert.equal(parser.transientBackend, false, "a 429 stays a rate limit");
  assert.equal(parser.backendFailureKind, undefined);
  // Even a 429 text that mentions words the backend regex matches elsewhere.
  const mixed = new PiStreamParser();
  mixed.feed(errorLine("429 too many requests, service unavailable") + "\n");
  assert.equal(mixed.transientRateLimit, true);
  assert.equal(mixed.transientBackend, false, "rate-limit wins the match");
  assert.equal(mixed.backendFailureKind, undefined);
});

test("parser leaves the backend flags alone on unrelated errors", () => {
  const parser = new PiStreamParser();
  parser.feed(errorLine("context size has been exceeded") + "\n");
  assert.equal(parser.transientBackend, false);
  assert.equal(parser.backendFailureKind, undefined);
  // The stream-severed pattern is end-anchored on purpose: an unrelated error that merely
  // CONTAINS the word must not read as a severed stream (BUGS.md 2026-09-30's fix sketch).
  const mentions = new PiStreamParser();
  mentions.feed(errorLine("worker terminated with exit code 1") + "\n");
  assert.equal(mentions.transientBackend, false);
  assert.equal(mentions.backendFailureKind, undefined);
  // The memory-guard pattern is deliberately narrow: oMLX's unrelated HTTP-400 config error
  // "oMLX prefill memory guard rejected this prompt" must stay a config error, never a
  // transient backend failure.
  const guard = new PiStreamParser();
  guard.feed(
    errorLine("HTTP 400: oMLX prefill memory guard rejected this prompt (prefill_memory_exceeded)") + "\n",
  );
  assert.equal(guard.transientBackend, false);
  assert.equal(guard.backendFailureKind, undefined);
});

test("parser flags a permanent 4xx config error and never a transient or unrelated one", () => {
  // The permanent-config-error spellings (isPermanentConfigError in pi-failure.ts) set the
  // parser's configError flag, which the settle half uses to keep a misconfiguration from
  // being retried as transient — the pi-seam twin of the claude/codex/opencode stream tests.
  for (const text of [
    "400: model_not_supported",
    "invalid_request_error: model does not exist",
    "401 unauthorized",
    "403 Forbidden",
    "404 Not Found",
    "provider returned 400 bad request",
  ]) {
    const parser = new PiStreamParser();
    parser.feed(errorLine(text) + "\n");
    assert.equal(parser.configError, true, `${text} is a permanent config error`);
    assert.equal(parser.transientBackend, false, `${text} is not a backend failure`);
    assert.equal(parser.transientRateLimit, false, `${text} is not a rate limit`);
  }
  // A transient backend failure is its own class and must never double as a config error.
  const backend = new PiStreamParser();
  backend.feed(errorLine("Connection error.") + "\n");
  assert.equal(backend.transientBackend, true);
  assert.equal(backend.configError, false, "transient wins, config never also set");
  // A 429 rate limit and unrelated errors are neither backend failures nor config errors.
  for (const text of ['429 "Rate limit exceeded"', "context size has been exceeded", "boom"]) {
    const p = new PiStreamParser();
    p.feed(errorLine(text) + "\n");
    assert.equal(p.configError, false, `${text} is not a permanent config error`);
  }
});

// --- Blind image-read detection (plans/image-input.md "Detecting a blind read") ---
// pi's read tool returns a `result` whose content holds a text block starting
// `Read image file [<mimeType>]` (plus an `image` block when the image was processed) and,
// on a non-vision model, pi's note `[Current model does not support images. …]`. The parser
// blames the blameable path from the matching start's args, keys concurrent reads by
// toolCallId, and fires the runner hook once for the FIRST blind read.

function readStart(id: string, path: string): string {
  return JSON.stringify({ type: "tool_execution_start", toolCallId: id, toolName: "read", args: { path } });
}
function readEnd(id: string, content: unknown[]): string {
  return JSON.stringify({ type: "tool_execution_end", toolCallId: id, toolName: "read", result: { content }, isError: false });
}
const NON_VISION_NOTE = "[Current model does not support images. The image will be omitted from this request.]";

test("a read carrying pi's non-vision note is a blind read, and the runner hook fires once", () => {
  const calls: string[] = [];
  const parser = new PiStreamParser(undefined, { imageInput: true, onBlindRead: (p) => calls.push(p) });
  parser.feed(readStart("r1", "/x/shot.png") + "\n");
  parser.feed(
    readEnd("r1", [
      { type: "text", text: `Read image file [png]\n${NON_VISION_NOTE}` },
      { type: "image", data: "aGk=", mimeType: "image/png" },
    ]) + "\n",
  );
  assert.deepEqual(parser.imageBlind, { path: "/x/shot.png" });
  assert.deepEqual(calls, ["/x/shot.png"], "the runner hook fires once with the blameable path");
});

test("a blind read is caught on a seam whose effective image input is false even with no note", () => {
  const calls: string[] = [];
  // No pi note: pi thinks the model reads images, but the seam's effective input is false (a
  // claim the doctor's probe proved false) — still blind.
  const parser = new PiStreamParser(undefined, { imageInput: false, onBlindRead: (p) => calls.push(p) });
  parser.feed(readStart("r1", "/x/shot.png") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: "Read image file [png]" }, { type: "image", data: "aGk=", mimeType: "image/png" }]) + "\n");
  assert.deepEqual(parser.imageBlind, { path: "/x/shot.png" });
  assert.deepEqual(calls, ["/x/shot.png"]);
});

test("an image read with no note is NOT blind on a seam that reads images", () => {
  const calls: string[] = [];
  const parser = new PiStreamParser(undefined, { imageInput: true, onBlindRead: (p) => calls.push(p) });
  parser.feed(readStart("r1", "/x/shot.png") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: "Read image file [png]" }, { type: "image", data: "aGk=", mimeType: "image/png" }]) + "\n");
  assert.equal(parser.imageBlind, undefined);
  assert.deepEqual(calls, []);
});

test("an unknown seam (null) is blind only when pi's note appears", () => {
  const calls: string[] = [];
  // Unknown (a model missing from models.json): pi's own default adds the note, so a
  // note-less image read is not flagged — the note is the only signal for an unknown seam.
  const parser = new PiStreamParser(undefined, { imageInput: null, onBlindRead: (p) => calls.push(p) });
  parser.feed(readStart("r1", "/x/shot.png") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: "Read image file [png]" }, { type: "image", data: "aGk=", mimeType: "image/png" }]) + "\n");
  assert.equal(parser.imageBlind, undefined);
  assert.deepEqual(calls, []);
});

test("a processing-failure note ([Image omitted…]) is not a blind read", () => {
  const calls: string[] = [];
  const parser = new PiStreamParser(undefined, { imageInput: true, onBlindRead: (p) => calls.push(p) });
  // pi could not convert the image — a processing failure, not a capability gap, so it is
  // not blind (a non-vision seam's read would ALSO carry its own note and be flagged).
  parser.feed(readStart("r1", "/x/shot.png") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: "Read image file [png]\n[Image omitted: could not be converted…]" }]) + "\n");
  assert.equal(parser.imageBlind, undefined);
  assert.deepEqual(calls, []);
});

test("a plain text read (no image) is not a blind read", () => {
  const parser = new PiStreamParser(undefined, { imageInput: false });
  parser.feed(readStart("r1", "/x/code.ts") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: "export const x = 1;" }]) + "\n");
  assert.equal(parser.imageBlind, undefined);
});

test("concurrent reads attribute each end to its own start by toolCallId", () => {
  const calls: string[] = [];
  const parser = new PiStreamParser(undefined, { imageInput: true, onBlindRead: (p) => calls.push(p) });
  // A non-image read (r1) ends after an image read (r2) starts: each result blames its own
  // path, out of completion order.
  parser.feed(readStart("r1", "/a/code.ts") + "\n");
  parser.feed(readStart("r2", "/b/shot.png") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: "some code" }]) + "\n");
  parser.feed(readEnd("r2", [{ type: "text", text: `Read image file [png]\n${NON_VISION_NOTE}` }]) + "\n");
  assert.deepEqual(parser.imageBlind, { path: "/b/shot.png" }, "the image read (r2) blames /b/shot.png");
  assert.deepEqual(calls, ["/b/shot.png"]);
});

test("the first blind read wins; a later one does not re-fire the hook", () => {
  const calls: string[] = [];
  const parser = new PiStreamParser(undefined, { imageInput: true, onBlindRead: (p) => calls.push(p) });
  parser.feed(readStart("r1", "/a.png") + "\n");
  parser.feed(readEnd("r1", [{ type: "text", text: `Read image file [png]\n${NON_VISION_NOTE}` }]) + "\n");
  parser.feed(readStart("r2", "/b.png") + "\n");
  parser.feed(readEnd("r2", [{ type: "text", text: `Read image file [png]\n${NON_VISION_NOTE}` }]) + "\n");
  assert.deepEqual(parser.imageBlind, { path: "/a.png" });
  assert.deepEqual(calls, ["/a.png"], "only the first blind read reaches the hook");
});

test("a run_usage with the full token split replaces the summed prompt/output figures", () => {
  // plan opencode-backend part 4/7: the export's run_usage is authoritative the way run_cost
  // is. Seed the parser with a summed per-message stream, then overlay the run_usage from
  // opencodeExportLines(edit-run-export.json) — it must override, not add.
  const parser = new PiStreamParser();
  const turn = (input: number, output: number): string =>
    JSON.stringify({
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "x" }],
        usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output, cost: { total: 1 } },
        stopReason: "stop",
      },
    });
  parser.feed(turn(1000, 100) + "\n");
  parser.feed(turn(2000, 200) + "\n");
  assert.equal(parser.outputTokens, 300, "summed before the overlay");

  // The export's numbers (input 3223, output 433, cache read 7680) replace the sums.
  const beforePeak = parser.peakContextTokens;
  const runUsage = { type: "run_usage", input: 3223, output: 433, cacheRead: 7680, cacheWrite: 0 };
  parser.feed(JSON.stringify(runUsage) + "\n");
  assert.equal(parser.outputTokens, 433, "output is the export's, not the stream's sum");
  assert.equal(parser.promptTokens, 3223 + 7680, "prompt = input + cacheRead");
  assert.equal(parser.cacheReadTokens, 7680);
  assert.equal(parser.peakContextTokens, beforePeak, "the split's cumulative sum is not a per-request peak");
});

test("parser fires onAnswered once per open request that is answered (busy-vs-dead signal)", () => {
  // plans/model-check.md busy part 1/2: the runner records when a request was last answered, so
  // the model check can tell a busy server from a dead one. An assistant message_start opens a
  // request; a content-bearing message_update or a non-failed assistant message_end answers it.
  const start = JSON.stringify({
    type: "message_start",
    message: { role: "assistant", provider: "qwenrunner", model: "Q" },
  });
  const update = (delta: string) =>
    JSON.stringify({
      type: "message_update",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: {} },
      assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta },
    });
  const countAnswered = () => {
    const box = { count: 0 };
    const parser = new PiStreamParser(undefined, {}, () => (box.count += 1));
    return { parser, count: () => box.count };
  };

  // A content-bearing message_update after an open start answers once.
  const { parser: p1, count: c1 } = countAnswered();
  p1.feed(start + "\n");
  assert.equal(c1(), 0);
  p1.feed(update("hello") + "\n");
  assert.equal(c1(), 1);
  p1.feed(update("more") + "\n");
  assert.equal(c1(), 1, "a second update on an already-closed request does not fire again");

  // A content-free message_update does not answer an open request.
  const { parser: p2, count: c2 } = countAnswered();
  p2.feed(start + "\n");
  p2.feed(update("") + "\n");
  assert.equal(c2(), 0, "a content-free keepalive does not close the request");
  p2.feed(update("  ") + "\n");
  assert.equal(c2(), 0);

  // A message_end with stopReason "error" keeps the request open; a later non-failed end on
  // that same open request answers it once.
  const { parser: p3, count: c3 } = countAnswered();
  p3.feed(start + "\n");
  p3.feed(JSON.stringify({ type: "message_end", message: { role: "assistant", stopReason: "error" } }) + "\n");
  assert.equal(c3(), 0, "a failed end does not answer");
  p3.feed(assistantLine("final", { stopReason: "stop" }) + "\n");
  assert.equal(c3(), 1, "the non-failed end on the same open request answers once");

  // A message_end with no open request fires nothing.
  const { parser: p4, count: c4 } = countAnswered();
  p4.feed(assistantLine("final", { stopReason: "stop" }) + "\n");
  assert.equal(c4(), 0, "no open request means nothing to answer");
});

test("a run_usage carrying only outputTokens (claude) still replaces just the output", () => {
  const parser = new PiStreamParser();
  parser.feed(
    JSON.stringify({
      type: "message_end",
      message: { role: "assistant", content: [{ type: "text", text: "x" }], usage: { output: 50, cost: { total: 0 } }, stopReason: "stop" },
    }) + "\n",
  );
  parser.feed(JSON.stringify({ type: "run_usage", outputTokens: 7 }) + "\n");
  assert.equal(parser.outputTokens, 7, "the claude-style run_usage replaces the output sum");
});

test("the claude translator's canonical lines open and answer the unanswered window through the parser", () => {
  // A non-pi backend's reply window reaches the parser's pendingReply (plans/model-check.md's
  // per-backend boundaries): init opens the first request, the tool call answers it, the tool
  // results reopen it, and the next message's first content answers that one.
  let answered = 0;
  const parser = new PiStreamParser(undefined, {}, () => (answered += 1));
  const translator = claudeTranslator();
  // A closure, so the reads below are not narrowed by asserts comparing the field to undefined.
  const open = () => parser.pendingReply;
  const feed = (native: string): void => {
    for (const line of translator.translate(native)) parser.feed(line + "\n");
  };

  feed(claudeInit({ model: "claude-x" }));
  assert.equal(open()?.attempts, 1, "init opens the first request");
  assert.equal(open()?.target, "claude-x", "the window names the model");
  assert.equal(answered, 0);

  feed(claudeAssistant({ id: "msg-1", blocks: [claudeToolUse("t1", "Bash", { command: "ls" })], model: "claude-x" }));
  assert.equal(open(), undefined, "the tool call's update answers the first request");
  assert.equal(answered, 1);

  feed(claudeToolResult("t1"));
  assert.equal(open()?.attempts, 1, "the tool results open the next request");
  assert.equal(open()?.target, "claude-x");

  // A content-free update does not close the window.
  parser.feed(JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "" } }) + "\n");
  assert.ok(open() !== undefined, "a content-free update leaves the request open");
  assert.equal(answered, 1);

  feed(claudeAssistant({ id: "msg-2", blocks: [claudeText("done")], model: "claude-x" }));
  assert.equal(open(), undefined);
  assert.equal(answered, 2, "onAnswered fires once per answered request");
});
