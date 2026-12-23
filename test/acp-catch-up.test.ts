/** The reattach catch-up's pending-prompt outcome lines, unit-level (src/acp/acp-catch-up.ts's
 * buildCatchUp): the integration path (test/acp-reattach.test.ts) pins a prompt the gap's run
 * read and one still queued; this file pins the other fates the module's doc comment names —
 * re-queued, dropped, cancelled, and a prompt that left the queue without a lifecycle event —
 * plus the two rules behind them: a run_end fills a take's result only when it names the same
 * (source, run), and the newest lifecycle state overrides the ones before it. Each expected line
 * is the contract wording pendingLine builds; the events are written straight to the log with
 * explicit stamps, so no clock or server sits between the test and the read. The last four
 * tests pin the archive walk's tail-read policy: a tail read that fails or comes up short
 * answers null and the caller falls back to the whole read, and an archive ending mid-line
 * answers the skip from its last complete line — the torn-tail policy readCompleteLines applies. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildCatchUp } from "../src/acp/acp-catch-up.js";
import { logEvent } from "../src/events/events.js";
import { eventsArchivePath, eventsLogPath } from "../src/paths.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import type { AcpPendingPrompt, AcpSessionState } from "../src/acp/acp-session-state.js";

/** A session state whose cursor sits at the origin: every event the test writes is in the gap. */
function stateAtOrigin(pendingPrompts: AcpPendingPrompt[]): AcpSessionState {
  return { cwd: "/", cursor: { offset: 0, ts: 0 }, feed: "merges", pendingPrompts, updatedAt: 0 };
}

const pending = (promptId: string, preview: string): AcpPendingPrompt => ({ promptId, role: "director", preview });

test("a gap's re-queued prompt reads its re-queue line, with the reason when the event carries one", () => {
  const root = tmpdir("acp-catch-up-requeued-");
  logEvent(root, { source: "director", type: "prompt_requeued", promptId: "p1", reason: "the backend died", ts: 1000 });
  logEvent(root, { source: "director", type: "prompt_requeued", promptId: "p2", ts: 1001 });

  const { message } = buildCatchUp(root, stateAtOrigin([pending("p1", "fix the tests"), pending("p2", "ship it")]));
  assert.equal(
    message,
    [
      `- your prompt "fix the tests" — re-queued (the backend died), still waiting for a run.`,
      `- your prompt "ship it" — re-queued, still waiting for a run.`,
    ].join("\n"),
    "the reason rides in parentheses when the event carries one, and the line stands alone without it",
  );
});

test("a gap's discarded prompt reads its drop line, and a non-string reason reads as no reason", () => {
  const root = tmpdir("acp-catch-up-discarded-");
  logEvent(root, { source: "director", type: "prompt_discarded", promptId: "p1", reason: "merge conflict", ts: 1000 });
  // A hand-torn event whose reason is not a string reads as no reason — the typeof guard in
  // outcomeFromEvents keeps the wording from printing "42" or "undefined".
  logEvent(root, { source: "director", type: "prompt_discarded", promptId: "p2", reason: 42, ts: 1001 });

  const { message } = buildCatchUp(root, stateAtOrigin([pending("p1", "fix the tests"), pending("p2", "ship it")]));
  assert.equal(
    message,
    [
      `- your prompt "fix the tests" — dropped by the run: merge conflict.`,
      `- your prompt "ship it" — dropped by the run.`,
    ].join("\n"),
  );
});

test("a gap's cancelled prompt reads the cancelled line", () => {
  const root = tmpdir("acp-catch-up-cancelled-");
  logEvent(root, { source: "director", type: "prompt_cancelled", promptId: "p1", ts: 1000 });

  const { message } = buildCatchUp(root, stateAtOrigin([pending("p1", "ship it")]));
  assert.equal(message, `- your prompt "ship it" — cancelled.`);
});

test("a take stays being-read when the gap's run_end names another run", () => {
  const root = tmpdir("acp-catch-up-other-run-");
  logEvent(root, { source: "director", type: "prompt_taken", promptId: "p1", run: 812, ts: 1000 });
  // A run_end carries no promptId; it matches a take only by the (source, run) the take named,
  // so this run's closing event must not fill the take's result.
  logEvent(root, { source: "director", type: "run_end", run: 999, result: "merged", ts: 1001 });

  const { message } = buildCatchUp(root, stateAtOrigin([pending("p1", "fix the tests")]));
  assert.equal(message, `- your prompt "fix the tests" — being read by director run #812.`);
});

test("a re-queue after a take overrides the take", () => {
  const root = tmpdir("acp-catch-up-override-");
  logEvent(root, { source: "director", type: "prompt_taken", promptId: "p1", run: 812, ts: 1000 });
  logEvent(root, { source: "director", type: "prompt_requeued", promptId: "p1", reason: "watchdog killed the run", ts: 1001 });

  const { message } = buildCatchUp(root, stateAtOrigin([pending("p1", "fix the tests")]));
  assert.equal(
    message,
    `- your prompt "fix the tests" — re-queued (watchdog killed the run), still waiting for a run.`,
    "the newest lifecycle state is the prompt's fate, not the take the re-queue replaced",
  );
});

test("a prompt with no lifecycle event reads as left the queue, and a non-lifecycle event with its id changes nothing", () => {
  const root = tmpdir("acp-catch-up-left-");
  // p1 carries no event at all and no queue file stands: it left the queue without a run.
  // p2's only event is a warning that happens to carry its promptId — not one of the five
  // lifecycle types, so it passes the id guard and changes nothing.
  logEvent(root, { source: "director", type: "warning", promptId: "p2", message: "a slow check", ts: 1000 });

  const { message } = buildCatchUp(root, stateAtOrigin([pending("p1", "fix the tests"), pending("p2", "ship it")]));
  assert.equal(
    message,
    [
      `- your prompt "fix the tests" — left the queue without a run.`,
      `- your prompt "ship it" — left the queue without a run.`,
    ].join("\n"),
  );
});

/** Rename the live log into generation 1 of the archive — the shape rotateIfLarge leaves
 * behind — so the walk reads it as an archive and the live log stands missing. */
function archiveAtGen1(root: string): void {
  fs.renameSync(eventsLogPath(root), eventsArchivePath(root, 1));
}

test("an archive whose tail open fails is read whole instead of skipped, keeping its gap events", () => {
  const root = tmpdir("acp-catch-up-open-fail-");
  logEvent(root, { source: "director", type: "run_start", run: 1, ts: 1000 });
  logEvent(root, { source: "director", type: "question_posted", question: "which backend?", ts: 1001 });
  archiveAtGen1(root);

  // The tail read's first open fails; every later open (readCompleteLines' whole-file read)
  // passes through to the real one. The contract: a tail read that cannot answer falls back
  // to the full read — the archive's gap events are still counted, not lost with the skip.
  const realOpenSync = fs.openSync;
  let thrown = false;
  (fs as { openSync: unknown }).openSync = function (...args: unknown[]): unknown {
    if (!thrown) {
      thrown = true;
      throw new Error("simulated open failure");
    }
    return Reflect.apply(realOpenSync, fs, args);
  };
  let catchUp;
  try {
    catchUp = buildCatchUp(root, stateAtOrigin([]));
  } finally {
    (fs as { openSync: unknown }).openSync = realOpenSync;
  }
  assert.equal(catchUp.message, "While the agent was closed: 1 run, 1 new question.");
});

test("an archive whose tail read fails is read whole instead of skipped, keeping its gap events", () => {
  const root = tmpdir("acp-catch-up-read-fail-");
  logEvent(root, { source: "director", type: "run_start", run: 1, ts: 1000 });
  logEvent(root, { source: "director", type: "question_posted", question: "which backend?", ts: 1001 });
  archiveAtGen1(root);

  // Same contract through the read arm: the tail window's single read throws, the whole-file
  // read that follows passes through, and the gap is counted from it.
  const realReadSync = fs.readSync;
  let thrown = false;
  (fs as { readSync: unknown }).readSync = function (...args: unknown[]): number {
    if (!thrown) {
      thrown = true;
      throw new Error("simulated read failure");
    }
    return Reflect.apply(realReadSync, fs, args) as number;
  };
  let catchUp;
  try {
    catchUp = buildCatchUp(root, stateAtOrigin([]));
  } finally {
    (fs as { readSync: unknown }).readSync = realReadSync;
  }
  assert.equal(catchUp.message, "While the agent was closed: 1 run, 1 new question.");
});

test("an archive whose tail read comes up short is read whole instead of skipped, keeping its gap events", () => {
  const root = tmpdir("acp-catch-up-short-read-");
  logEvent(root, { source: "director", type: "run_start", run: 1, ts: 1001 });
  logEvent(root, { source: "director", type: "question_posted", question: "which backend?", ts: 1002 });
  archiveAtGen1(root);

  // The bytes a shrunken read leaves standing in the window: an event line stamped before the
  // cursor, taken from logEvent's own writer so the fill carries the canonical event shape.
  const scratch = tmpdir("acp-catch-up-short-read-scratch-");
  logEvent(scratch, { source: "director", type: "question_posted", question: "seen before", ts: 999 });
  const stale = Buffer.from(fs.readFileSync(eventsLogPath(scratch), "utf8").trimEnd() + "\n");

  // The shrink's signature: the file shrank between the walk's stat and the tail read, so the
  // window's single read returns 0 bytes and the buffer keeps whatever it held. The contract:
  // a read that did not fill the window cannot answer — the stale line's timestamp must not
  // skip the archive, whose gap events the whole-file read that follows then counts.
  const realReadSync = fs.readSync;
  let shortened = false;
  (fs as { readSync: unknown }).readSync = function (...args: unknown[]): number {
    if (!shortened) {
      shortened = true;
      const [, buffer, offset, length] = args as [number, Buffer, number, number];
      for (let at = 0; at < length; at += stale.length) {
        stale.copy(buffer, offset + at, 0, Math.min(stale.length, length - at));
      }
      return 0;
    }
    return Reflect.apply(realReadSync, fs, args) as number;
  };
  let catchUp;
  try {
    catchUp = buildCatchUp(root, { cwd: "/", cursor: { offset: 0, ts: 1000 }, feed: "merges", pendingPrompts: [], updatedAt: 0 });
  } finally {
    (fs as { readSync: unknown }).readSync = realReadSync;
  }
  assert.ok(shortened, "the tail-window read ran and came up short");
  assert.equal(catchUp.message, "While the agent was closed: 1 run, 1 new question.",
    "the short read answers null, so the archive is read whole and its gap events are kept");
});

test("an archive ending mid-line answers the skip from its last complete line, and the torn fragment counts as no event", () => {
  const root = tmpdir("acp-catch-up-torn-");
  // The lines come from logEvent's own writer, so the fixture carries the canonical event
  // shape: gen 1 holds a complete line at 999 plus a fragment at 1001 torn of its newline
  // (the writer died between the JSON and the "\n" — the fragment is valid JSON but not a
  // complete line), and gen 2 — the generation the skip decision stands to leave unread —
  // holds a complete line at 1002. The cursor sits at 1000: the last complete line is seen,
  // so the walk must stop at gen 1 and gen 2's newer event must not surface.
  const scratch = tmpdir("acp-catch-up-torn-scratch-");
  logEvent(scratch, { source: "director", type: "question_posted", question: "first", ts: 999 });
  logEvent(scratch, { source: "director", type: "question_posted", question: "torn", ts: 1001 });
  logEvent(scratch, { source: "director", type: "question_posted", question: "second gen", ts: 1002 });
  const [line999, line1001, line1002] = fs.readFileSync(eventsLogPath(scratch), "utf8").split("\n");
  fs.mkdirSync(path.dirname(eventsArchivePath(root, 1)), { recursive: true });
  fs.writeFileSync(eventsArchivePath(root, 1), `${line999}\n${line1001}`);
  fs.writeFileSync(eventsArchivePath(root, 2), `${line1002}\n`);

  const catchUp = buildCatchUp(root, { cwd: "/", cursor: { offset: 0, ts: 1000 }, feed: "merges", pendingPrompts: [], updatedAt: 0 });
  assert.equal(catchUp.message, "While the agent was closed, nothing changed in the team.");
  assert.deepEqual(catchUp.cursor, { offset: 0, ts: 1000 }, "the boundary cannot move backwards on an empty gap");
});
