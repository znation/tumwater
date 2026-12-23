/** The reattach catch-up message (plans/paseo-acp.md "Reattach after idle cleanup", part 9):
 * when Paseo recycles an idle ACP process and the next open resumes the same session, one agent
 * message covers the gap — the counts of runs, merges, problem runs and new questions the team
 * logged since the session's cursor (reading the rotated archives as well, so a log that
 * rotated in the gap loses nothing), the team state changes, and what became of each pending
 * prompt (read by the run that took it and its result, re-queued, dropped, or still queued at
 * its position). No history replay: Paseo keeps its own timeline; this is the one message that
 * says what happened while it was away. */

import fs from "node:fs";
import { eventsArchivePath, eventsLogPath } from "../paths.js";
import { EVENTS_KEEP } from "../events/events.js";
import { parseEventLine } from "../events/event-read.js";
import { readCompleteLines } from "../files/tail.js";
import { eventTypeLabel } from "../events/event-labels.js";
import { textOr } from "../text/text.js";
import { plural } from "../text/phrases.js";
import { queuedRolePromptRecords } from "../inbox/inbox.js";
import { promptIdFromText } from "../inbox/prompt-not-before.js";
import type { HarnessEvent } from "../events/events.js";
import { MODE_EVENTS, PROBLEM_RESULTS, stateChangeText } from "./acp-feed.js";
import type { AcpCursor, AcpPendingPrompt, AcpSessionState } from "./acp-session-state.js";

/** The gap read: the events the cursor has not seen yet, and the byte offset the current log's
 * complete lines reach — the point a resumed feed seeds at, so the gap is counted once and
 * never re-shown. */
interface GapRead {
  events: HarnessEvent[];
  end: number;
}

/** How much of an archive's tail `lastCompleteEventTs` reads to answer its newest event's
 * timestamp. Event lines are small next to the 16 MB rotation cap, so the last 64 KB holds
 * the newest complete line unless the file ends mid-line behind a longer one — and the null
 * fallback (the full read) covers that. */
const ARCHIVE_TAIL_BYTES = 64 * 1024;

/** The timestamp of one file's newest complete event line, read from its tail instead of the
 * whole file: null when the tail cannot answer — no complete event line found, or a read
 * that came up short (the file shrank between the walk's stat and this read) — which leaves
 * the caller to fall back to the full read. A read that starts mid-line drops its leading
 * fragment, and a trailing fragment without its newline is not a complete line — the same
 * torn-tail policy readCompleteLines applies. */
function lastCompleteEventTs(file: string, size: number): number | null {
  const window = Math.min(size, ARCHIVE_TAIL_BYTES);
  const buf = Buffer.allocUnsafe(window);
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return null;
  }
  let got: number;
  try {
    got = fs.readSync(fd, buf, 0, window, size - window);
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
  // A short read — the file shrank under the walk's stat — leaves the rest of the window
  // untouched, so the decoded tail could answer a timestamp the file never held. The tail
  // cannot answer; the caller's whole read takes over.
  if (got !== window) return null;
  let text = buf.toString("utf8");
  if (size > window) {
    const nl = text.indexOf("\n");
    if (nl === -1) return null;
    text = text.slice(nl + 1);
  }
  if (!text.endsWith("\n")) {
    const nl = text.lastIndexOf("\n");
    if (nl === -1) return null;
    text = text.slice(0, nl + 1);
  }
  const lastLine = text.slice(0, -1).split("\n").pop();
  if (lastLine === undefined) return null;
  return parseEventLine(lastLine)?.ts ?? null;
}

/** Read the events past one cursor, rotation included: the newest archive first (rotateIfLarge
 * renames the grown log to events.jsonl.1 and shifts older generations down), then every older
 * archive, then the live log — keeping the events whose timestamp is past the cursor's. The
 * timestamp is the boundary rather than the byte offset because a rotation moves the bytes the
 * offset addresses; timestamps only ever move forward across the append-only archives. Events
 * stamped the same millisecond as the cursor's last event are treated as already seen — the
 * cursor names the last one the session consumed.
 *
 * An archive is skipped whole when its newest complete event line — read from its tail,
 * `lastCompleteEventTs` — is already at or before the cursor: its own timestamp rule then
 * excludes every event it holds, and every older generation is older still (the rotation shifts
 * generations down), so the walk stops at the first fully-seen archive instead of reading all
 * EVENTS_KEEP of them (up to 16 MB each) byte for byte. The live log is always read in full —
 * the gap's tail lives there — and its own complete-line boundary serves as the feed's seed,
 * so the log is read once per reattach, not twice. */
function readGapEvents(root: string, cursor: AcpCursor): GapRead {
  const events: HarnessEvent[] = [];
  for (let gen = 1; gen <= EVENTS_KEEP; gen++) {
    const archive = eventsArchivePath(root, gen);
    let size: number;
    try {
      size = fs.statSync(archive).size;
    } catch {
      continue; // A missing generation simply has no gap events.
    }
    if (size === 0) continue;
    const lastTs = lastCompleteEventTs(archive, size);
    if (lastTs !== null && lastTs <= cursor.ts) break; // Newest seen; older generations are older.
    const { lines } = readCompleteLines(archive, 0, size);
    for (const line of lines) {
      const ev = parseEventLine(line);
      if (ev !== null && ev.ts > cursor.ts) events.push(ev);
    }
  }
  events.sort((a, b) => a.ts - b.ts);
  // The feed's seed: the live log's complete-line boundary (a torn trailing line stays held
  // back by followFile's own policy; a missing or empty log seeds 0).
  let end = 0;
  const live = eventsLogPath(root);
  try {
    const size = fs.statSync(live).size;
    if (size > 0) {
      const { lines, end: liveEnd } = readCompleteLines(live, 0, size);
      for (const line of lines) {
        const ev = parseEventLine(line);
        if (ev !== null && ev.ts > cursor.ts) events.push(ev);
      }
      end = liveEnd;
    }
  } catch {
    end = 0;
  }
  return { events, end };
}

/** The outcome of one pending prompt across the gap, in the order the state landed: a run that
 * took it (named with its source and number, and the run's result once the run ended), a
 * re-queue, a drop or a cancel — each read off the lifecycle events the cursor's gap carries. */
interface PromptOutcome {
  kind: "taken" | "requeued" | "dropped" | "cancelled";
  source?: string;
  run?: number;
  result?: string;
  reason?: string;
}

/** Walk the gap's events for one prompt's lifecycle, newest state last: `prompt_taken` opens a
 * take, the taken run's `run_end` fills its result, and a re-queue, discard or cancel
 * overrides whatever came before it. */
function outcomeFromEvents(promptId: string, events: HarnessEvent[]): PromptOutcome | null {
  let outcome: PromptOutcome | null = null;
  for (const ev of events) {
    // The lifecycle events carry the prompt's id; `run_end` carries none (it is the run's own
    // closing event), so it matches by the (source, run) the take named — the prompt turn's
    // own rule (src/acp/acp-turn.ts).
    if (ev.type !== "run_end" && (typeof ev.promptId !== "string" || ev.promptId !== promptId)) continue;
    switch (ev.type) {
      case "prompt_taken":
        outcome = {
          kind: "taken",
          source: typeof ev.source === "string" ? ev.source : "?",
          run: typeof ev.run === "number" ? ev.run : -1,
        };
        break;
      case "run_end": {
        if (outcome !== null && outcome.kind === "taken" && ev.source === outcome.source && ev.run === outcome.run) {
          outcome = {
            kind: "taken",
            source: outcome.source,
            run: outcome.run,
            result: typeof ev.result === "string" ? ev.result : "?",
          };
        }
        break;
      }
      case "prompt_requeued":
        outcome = { kind: "requeued", reason: typeof ev.reason === "string" ? ev.reason : undefined };
        break;
      case "prompt_discarded":
        outcome = { kind: "dropped", reason: typeof ev.reason === "string" ? ev.reason : undefined };
        break;
      case "prompt_cancelled":
        outcome = { kind: "cancelled" };
        break;
      default:
        break;
    }
  }
  return outcome;
}

/** One pending prompt's line in the catch-up message: the event outcome when the gap carries
 * one, else the queue's own answer — its position when the queue file is still there, or that
 * it left the queue without a lifecycle event. */
function pendingLine(root: string, prompt: AcpPendingPrompt, events: HarnessEvent[]): string {
  const preview = `"${prompt.preview}"`;
  const outcome = outcomeFromEvents(prompt.promptId, events);
  if (outcome !== null) {
    if (outcome.kind === "taken") {
      const result = outcome.result === undefined
        ? `being read by ${outcome.source} run #${outcome.run}`
        : `read by ${outcome.source} run #${outcome.run}: ${eventTypeLabel(outcome.result)}`;
      return `your prompt ${preview} — ${result}.`;
    }
    if (outcome.kind === "requeued") {
      const reason = outcome.reason === undefined ? "" : ` (${textOr(outcome.reason)})`;
      return `your prompt ${preview} — re-queued${reason}, still waiting for a run.`;
    }
    if (outcome.kind === "dropped") {
      const reason = outcome.reason === undefined ? "" : `: ${textOr(outcome.reason)}`;
      return `your prompt ${preview} — dropped by the run${reason}.`;
    }
    return `your prompt ${preview} — cancelled.`;
  }
  const records = queuedRolePromptRecords(root, prompt.role);
  const at = records.findIndex((r) => promptIdFromText(r.text) === prompt.promptId);
  if (at >= 0) return `your prompt ${preview} — still queued, position ${at + 1}.`;
  return `your prompt ${preview} — left the queue without a run.`;
}

/** The catch-up read's answer: the one message's text, the new cursor (the gap's end — a
 * resumed feed seeds and persists from here), and the gap the message was built from (the
 * tests count against it). */
interface CatchUp {
  message: string;
  cursor: AcpCursor;
  events: HarnessEvent[];
}

/** Build the reattach catch-up for one session's saved state: read the gap, count it, word the
 * team state changes with the live feed's own phrases, and answer one line per pending prompt.
 * An empty gap still answers — "nothing changed" is the continuous-feeling answer, and an agent
 * that says nothing reads as one that lost the thread. */
export function buildCatchUp(root: string, state: AcpSessionState): CatchUp {
  const gap = readGapEvents(root, state.cursor);
  let runs = 0;
  let merges = 0;
  let problems = 0;
  let questions = 0;
  const stateLines: string[] = [];
  for (const ev of gap.events) {
    switch (ev.type) {
      case "run_start":
        runs++;
        break;
      case "merged":
        merges++;
        break;
      case "run_end": {
        const result = typeof ev.result === "string" ? ev.result : undefined;
        if (result !== undefined && PROBLEM_RESULTS.has(result)) problems++;
        break;
      }
      case "question_posted":
        questions++;
        break;
      default:
        break;
    }
    if (MODE_EVENTS.has(ev.type)) {
      const text = stateChangeText(ev);
      if (text !== undefined) stateLines.push(text);
    }
  }
  const counts: string[] = [];
  if (runs > 0) counts.push(plural(runs, "run"));
  if (merges > 0) counts.push(plural(merges, "merge"));
  if (problems > 0) counts.push(plural(problems, "problem run"));
  if (questions > 0) counts.push(plural(questions, "new question"));

  const lines: string[] = [];
  if (counts.length > 0) {
    lines.push(`While the agent was closed: ${counts.join(", ")}.`);
  } else if (stateLines.length === 0 && state.pendingPrompts.length === 0) {
    // Nothing at all happened: say so rather than opening with silence.
    return { message: "While the agent was closed, nothing changed in the team.", cursor: { offset: gap.end, ts: state.cursor.ts }, events: gap.events };
  }
  for (const text of stateLines) lines.push(`- ${text}`);
  for (const prompt of state.pendingPrompts) lines.push(`- ${pendingLine(root, prompt, gap.events)}`);

  // The new cursor: the gap's end byte, and the last gap event's timestamp (or the old one
  // when the gap carried no events — the boundary cannot move backwards).
  let ts = state.cursor.ts;
  const last = gap.events[gap.events.length - 1];
  if (last !== undefined) ts = last.ts;
  return { message: lines.join("\n"), cursor: { offset: gap.end, ts }, events: gap.events };
}
