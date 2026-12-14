/** The reattach catch-up's pending-prompt outcome lines, unit-level (src/acp/acp-catch-up.ts's
 * buildCatchUp): the integration path (test/acp-reattach.test.ts) pins a prompt the gap's run
 * read and one still queued; this file pins the other fates the module's doc comment names —
 * re-queued, dropped, cancelled, and a prompt that left the queue without a lifecycle event —
 * plus the two rules behind them: a run_end fills a take's result only when it names the same
 * (source, run), and the newest lifecycle state overrides the ones before it. Each expected line
 * is the contract wording pendingLine builds; the events are written straight to the log with
 * explicit stamps, so no clock or server sits between the test and the read. */

import test from "node:test";
import assert from "node:assert/strict";
import { buildCatchUp } from "../src/acp/acp-catch-up.js";
import { logEvent } from "../src/events/events.js";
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
