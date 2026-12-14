/** The client's decision logic (plans/paseo-plugin.md "Lint and compile scope"): the same
 * helpers the card, badge and panel components call, pinned from plain inputs here — the
 * plugin's client surface the main suite never executes as JSX, executed as logic. Every pin
 * is derived from the contract the components had before the extraction: the label maps, the
 * answer guard and its RPC arguments, and the row lookup and draw rule the badges and the
 * panel duplicate. */

import test from "node:test";
import assert from "node:assert/strict";
import {
  promptCardLabel,
  runCardStateLabel,
  reviewCardVerdictLabel,
  mergeCardShortSha,
  questionAnswerDisabled,
  questionAnswerRequest,
  findStatusRow,
  statusRowDrawsBadges,
  type StatusRowLike,
} from "../paseo-plugin/client/logic.js";

/** A row at the given state, with the two directory fields the lookup compares. */
function row(cwd: string, toplevel: string | null, state: string): StatusRowLike {
  return { cwd, toplevel, state };
}

test("the prompt card labels a queued prompt with its position and passes other states through", () => {
  assert.equal(promptCardLabel("queued", 3), "queued (#3)");
  assert.equal(promptCardLabel("queued", 12), "queued (#12)");
  assert.equal(promptCardLabel("taken", 3), "taken");
  assert.equal(promptCardLabel("withdrawn", 0), "withdrawn");
});

test("the run card reads in_progress as running and passes other states through", () => {
  assert.equal(runCardStateLabel("in_progress"), "running");
  assert.equal(runCardStateLabel("completed"), "completed");
  assert.equal(runCardStateLabel("failed"), "failed");
});

test("the review card labels a null verdict as reviewing and passes a verdict through", () => {
  assert.equal(reviewCardVerdictLabel(null), "reviewing…");
  assert.equal(reviewCardVerdictLabel("approve"), "approve");
  assert.equal(reviewCardVerdictLabel("reject"), "reject");
});

test("the merge card keeps the first eight characters of the sha", () => {
  assert.equal(mergeCardShortSha("9219be3cd0f7e6a5b4c3d2e1f0a9b8c7d6e5f4a3"), "9219be3c");
  assert.equal(mergeCardShortSha("abc123"), "abc123");
});

test("the answer control is disabled when answered, busy, or workspace-less", () => {
  const workspace = { directory: "/work/team" };
  assert.equal(questionAnswerDisabled(false, false, workspace), false);
  assert.equal(questionAnswerDisabled(true, false, workspace), true);
  assert.equal(questionAnswerDisabled(false, true, workspace), true);
  assert.equal(questionAnswerDisabled(false, false, null), true);
  assert.equal(questionAnswerDisabled(true, true, null), true);
});

test("the answer request carries the trimmed decision and the workspace directory", () => {
  const workspace = { directory: "/work/team" };
  assert.deepEqual(questionAnswerRequest(7, "  yes, merge it  ", workspace), {
    cwd: "/work/team",
    question: 7,
    decision: "yes, merge it",
  });
  assert.deepEqual(questionAnswerRequest(1, "x", workspace), {
    cwd: "/work/team",
    question: 1,
    decision: "x",
  });
});

test("the answer request is null without a workspace or with a blank decision", () => {
  assert.equal(questionAnswerRequest(7, "yes", null), null);
  assert.equal(questionAnswerRequest(7, "", { directory: "/work/team" }), null);
  assert.equal(questionAnswerRequest(7, "   \t ", { directory: "/work/team" }), null);
});

test("the row lookup matches on cwd and on toplevel and finds nothing for neither", () => {
  const rows = [
    row("/work/checkout", "/work/toplevel", "running"),
    row("/work/other", "/work/elsewhere", "down"),
  ];
  assert.equal(findStatusRow(rows, "/work/checkout")?.state, "running");
  assert.equal(findStatusRow(rows, "/work/toplevel")?.state, "running");
  assert.equal(findStatusRow(rows, "/work/elsewhere")?.state, "down");
  assert.equal(findStatusRow(rows, "/work/missing"), undefined);
  assert.equal(findStatusRow([], "/work/checkout"), undefined);
});

test("a missing row and a none row draw no badges", () => {
  assert.equal(statusRowDrawsBadges(undefined), false);
  assert.equal(statusRowDrawsBadges(row("/work", null, "none")), false);
  assert.equal(statusRowDrawsBadges(row("/work", null, "running")), true);
  assert.equal(statusRowDrawsBadges(row("/work", null, "down")), true);
});
