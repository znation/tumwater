/** The run's own output streaming (plans/paseo-acp.md "The prompt turn", part 5b/10): while a
 * prompt turn's director run works, the run's pi log (`log/<source>.pi.jsonl`) is followed from
 * the take and its author segment translated into the session's updates — assistant text as
 * agent message chunks, thinking as thought chunks, each tool call as a card that closes with
 * the run's own tool_execution_end — while a `tumwater_run {kind: "gate"}` segment folds to one
 * "Review gate" card carrying its verdict. The turn owns the stream's lifetime: it stops it at
 * the matching run_end, at a re-queue, at a cancel, and when the session's peer stream ends, so
 * nothing after any of those reaches the session. */

import fs from "node:fs";
import { piLogPath } from "../paths.js";
import { followFile } from "../files/tail.js";
import { isJsonObject } from "../files/json-object.js";
import { parsePiEventLine } from "../pi/pi-event-line.js";
import { describeToolCall } from "../text/phrases.js";
import { isNonEmptyString } from "../text/text.js";
import { verdictLines } from "../verdict/reply-contract.js";
import {
  agentMessageChunk,
  agentThoughtChunk,
  toolCall,
  toolCallUpdate,
  type ToolCallKind,
} from "./acp-updates.js";
import { parseVerdict } from "../review/review-verdict.js";
import { reviewCard, type TumwaterCard } from "./acp-cards.js";

/** The pi log lines the stream acts on; every other line pi writes (the ~97% streaming
 * message_update deltas, usage, retries) is verifiably skipped by parsePiEventLine's
 * type-first pre-filter without being parsed. */
const STREAM_TYPES = new Set([
  "tumwater_run",
  "message_end",
  "tool_execution_start",
  "tool_execution_end",
]);

/** The fields the stream reads off one parsed pi event (a structural subset of pi's JSON —
 * the same guarded-read policy pi-stream.ts and progress-data.ts apply). */
interface PiLine {
  type?: string;
  /** tumwater_run markers only: the harness's run kind ("author" | "gate"). */
  kind?: string;
  /** tumwater_run markers only: the harness's label ("review" on a legacy gate marker). */
  label?: string;
  message?: { role?: string; content?: unknown };
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  /** tool_execution_end only: the tool's final result; its text blocks ride the closing card. */
  result?: unknown;
  /** tool_execution_end only: the run's error flag for the call. */
  isError?: unknown;
}

/** The review-gate card's id: one per stream, so a second gate segment reuses the same card
 * rather than opening a second one (the plan asks for exactly one). */
const GATE_CARD_ID = "gate";

/** A pi tool name → the card kind fact 9 renders (plans/paseo-acp.md "The prompt turn"):
 * bash runs, read reads, edit/write edits, grep/find/ls search; anything else shows raw
 * input/output as `other`. */
function toolKindOf(toolName: string): ToolCallKind {
  switch (toolName) {
    case "bash": return "execute";
    case "read": return "read";
    case "edit":
    case "write": return "edit";
    case "grep":
    case "find":
    case "ls": return "search";
    default: return "other";
  }
}

/** The joined text blocks of a tool_execution_end's result: what the closing card carries as
 * its output. A result that is not an object, holds no content array, or holds no text block
 * yields "" — the update then closes on status alone. */
function resultText(result: unknown): string {
  if (!isJsonObject(result) || !Array.isArray(result.content)) return "";
  const texts = result.content
    .filter((block) => isJsonObject(block) && block.type === "text" && typeof block.text === "string")
    .map((block) => (block as { text: string }).text);
  return texts.join("\n");
}

/** The inputs: the checkout whose run's pi log is followed, the role whose log it is, the
 * update sink, and the injectable poll interval the tests shrink. The stream seeds at the
 * log's byte end at start — the take — so no earlier run's history replays. */
interface RunStreamDeps {
  root: string;
  source: string;
  send: (update: Record<string, unknown>) => void;
  intervalMs?: number;
  /** The card sink (Paseo plugin part 6/13): set when the session opened with
   * `_meta["tumwater.cards"] === 1`. With it, the review gate goes out as a
   * `tumwater-review` `_tumwater/card` notification instead of its `tool_call`/
   * `tool_call_update` frames; the author segment's message chunks, thought chunks and the
   * run's own tool cards are unchanged either way. */
  sendCard?: (card: TumwaterCard) => void;
}

/** A running stream: `stop` ends the follow; the turn calls it at the run's end, at a re-queue,
 * at a cancel, and when the peer stream ends. Idempotent. */
export interface RunStream {
  stop(): void;
}

/** Starts following the run's pi log from its current end and translating the run's output
 * into session updates. The author segment streams; a gate segment (a `tumwater_run` marker
 * with kind "gate", or a legacy label-only "review" marker) folds to the one "Review gate"
 * card, updated with the verdict when the segment's assistant text carries a VERDICT line. */
export function startRunStream(deps: RunStreamDeps): RunStream {
  const file = piLogPath(deps.root, deps.source);
  // The seed: the log's size at the take. A log that does not exist yet starts at 0 —
  // followFile re-stats each poll and delivers whatever the run writes later.
  let seed = 0;
  try {
    seed = fs.statSync(file).size;
  } catch {
    // Not created yet (or rotated away between the take and the start): follow from 0.
  }

  /** Which segment of the role's one interleaved log the lines now belong to. Author until a
   * gate marker says otherwise (agent-spawn demultiplexes both runs into one log). */
  let segment: "author" | "gate" = "author";
  let gateCardOpen = false;
  /** The tool calls this stream opened (author segment only): an end for any other id — a
   * call from before the take, or a gate segment's — updates no card. */
  const openCalls = new Set<string>();

  const onGateMarker = (): void => {
    segment = "gate";
    if (!gateCardOpen) {
      gateCardOpen = true;
      if (deps.sendCard !== undefined) {
        deps.sendCard(reviewCard({ id: GATE_CARD_ID, verdict: null }));
        return;
      }
      deps.send(toolCall({
        toolCallId: GATE_CARD_ID,
        status: "in_progress",
        title: "Review gate",
      }));
    }
  };

  /** One assistant message_end: stream its blocks (author segment) or read its verdict
   * (gate segment, whose prose stays folded in the card). */
  const onMessageEnd = (ev: PiLine): void => {
    const message = ev.message;
    if (message?.role !== "assistant" || !Array.isArray(message?.content)) return;
    let prose = "";
    for (const raw of message.content) {
      if (!isJsonObject(raw)) continue;
      if (raw.type === "text" && isNonEmptyString(raw.text)) {
        prose += prose === "" ? raw.text : `\n${raw.text}`;
        if (segment === "author") deps.send(agentMessageChunk(raw.text));
      } else if (raw.type === "thinking" && isNonEmptyString(raw.thinking)) {
        if (segment === "author") deps.send(agentThoughtChunk(raw.thinking));
      }
    }
    if (segment !== "gate") return;
    // The gate's verdict: the last VERDICT line of the segment's prose (the prompt asks for
    // exactly one; review-verdict.ts's parseVerdict takes the final match the same way).
    if (deps.sendCard !== undefined) {
      // Part 6/13: the card carries the verdict and its reasons; parseVerdict reads both the
      // same way the reviewer's own verdict reader does.
      const verdict = parseVerdict(prose);
      if (verdict === null) return;
      deps.sendCard(reviewCard({ id: GATE_CARD_ID, verdict: verdict.verdict, reasons: verdict.reasons }));
      return;
    }
    const matches = verdictLines(prose);
    const last = matches[matches.length - 1];
    if (last === undefined) return;
    deps.send(toolCallUpdate({
      toolCallId: GATE_CARD_ID,
      status: last.verdict === "approve" ? "completed" : "failed",
      title: `Review gate — ${last.verdict === "approve" ? "approved" : "rejected"}`,
    }));
  };

  const onToolStart = (ev: PiLine): void => {
    if (segment !== "author") return;
    const id = typeof ev.toolCallId === "string" ? ev.toolCallId : "";
    const name = typeof ev.toolName === "string" ? ev.toolName : "";
    openCalls.add(id);
    deps.send(toolCall({
      toolCallId: `tool:${id}`,
      status: "in_progress",
      kind: toolKindOf(name),
      title: describeToolCall(name, ev.args) || name || "tool",
    }));
  };

  const onToolEnd = (ev: PiLine): void => {
    const id = typeof ev.toolCallId === "string" ? ev.toolCallId : "";
    if (!openCalls.delete(id)) return; // Not a call this stream opened: nothing to close.
    const output = resultText(ev.result);
    deps.send(toolCallUpdate({
      toolCallId: `tool:${id}`,
      status: ev.isError === true ? "failed" : "completed",
      ...(output !== "" ? { content: [{ type: "text" as const, text: output }] } : {}),
    }));
  };

  const onLines = (lines: string[]): void => {
    for (const line of lines) {
      const ev = parsePiEventLine<PiLine>(line, STREAM_TYPES);
      if (ev === null) continue;
      switch (ev.type) {
        case "tumwater_run":
          if (ev.kind === "gate" || ev.label === "review") onGateMarker();
          else segment = "author";
          break;
        case "message_end":
          onMessageEnd(ev);
          break;
        case "tool_execution_start":
          onToolStart(ev);
          break;
        case "tool_execution_end":
          onToolEnd(ev);
          break;
        default:
          break;
      }
    }
  };

  // Unref'd like the turn's event follow: the peer stream owns the stream's lifetime.
  const stop = followFile(file, seed, onLines, deps.intervalMs ?? 500, true);
  return { stop };
}
