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
  lucideName,
  teamHeadline,
  panelActions,
  spendMeter,
  stateTone,
  formatUsd,
  toneColor,
  type StatusRowLike,
  type ThemeColorsLike,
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

test("the answer request carries the trimmed decision, the workspace directory, and the title", () => {
  const workspace = { directory: "/work/team" };
  assert.deepEqual(questionAnswerRequest(7, "Ship the merge?", "  yes  ", workspace), {
    cwd: "/work/team",
    question: 7,
    decision: "yes",
    title: "Ship the merge?",
  });
  assert.deepEqual(questionAnswerRequest(1, "Roll out?", "x", workspace), {
    cwd: "/work/team",
    question: 1,
    decision: "x",
    title: "Roll out?",
  });
});

test("the answer request is null without a workspace or with a blank decision", () => {
  assert.equal(questionAnswerRequest(7, "t", "yes", null), null);
  assert.equal(questionAnswerRequest(7, "t", "", { directory: "/work/team" }), null);
  assert.equal(questionAnswerRequest(7, "t", "   \t ", { directory: "/work/team" }), null);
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

test("icon names reach Paseo in Lucide's PascalCase, whatever case the CLI sent", () => {
  // The CLI's badges carry kebab-case names; Paseo drew them as nothing until they were converted.
  assert.equal(lucideName("dollar-sign"), "DollarSign");
  assert.equal(lucideName("activity"), "Activity");
  assert.equal(lucideName("refresh-cw"), "RefreshCw");
  assert.equal(lucideName("GitBranch"), "GitBranch");
});

test("the panel headline follows the team state, and a paused running team reads as paused", () => {
  assert.deepEqual(
    [
      teamHeadline({ state: "running", paused: false }),
      teamHeadline({ state: "running", paused: true }),
      teamHeadline({ state: "restarting", paused: false }),
      teamHeadline({ state: "down", paused: false }),
      teamHeadline({ state: "uninitialized", paused: false }),
      teamHeadline({ state: "none", paused: false }),
    ].map((h) => [h.title, h.tone]),
    [
      ["Team running", "success"],
      ["Team paused", "warning"],
      ["Team restarting", "warning"],
      ["Team stopped", "muted"],
      ["Not set up", "muted"],
      ["No team here", "muted"],
    ],
  );
  const elsewhere = teamHeadline({ state: "elsewhere", paused: false, elsewhere: { checkout: "/w/other", branch: "dev" } });
  assert.equal(elsewhere.title, "Running in another checkout");
  assert.match(elsewhere.detail, /\/w\/other on dev/);
});

test("an elsewhere row without its checkout info falls back to the generic detail", () => {
  // The wire may report state "elsewhere" with no elsewhere field (missing or explicitly
  // undefined); the guard keeps the headline from dereferencing it, and the generic sentence
  // is what the panel prints instead.
  const bare = teamHeadline({ state: "elsewhere", paused: false });
  assert.equal(bare.title, "Running in another checkout");
  assert.equal(bare.detail, "This repository's team runs from another checkout.");
  assert.equal(bare.icon, "ArrowUpRight");
  assert.equal(bare.tone, "muted");
  const explicit = teamHeadline({ state: "elsewhere", paused: false, elsewhere: undefined });
  assert.equal(explicit.detail, bare.detail);
});

test("the panel offers only the controls the state allows", () => {
  assert.deepEqual(panelActions({ state: "running", paused: false }), ["pause", "wake", "stop", "abort", "test-notify"]);
  assert.deepEqual(panelActions({ state: "running", paused: true }), ["resume", "wake", "stop", "abort", "test-notify"]);
  assert.deepEqual(panelActions({ state: "down", paused: false }), ["test-notify"]);
  for (const state of ["restarting", "elsewhere", "uninitialized", "none"]) {
    assert.deepEqual(panelActions({ state, paused: false }), [], state);
  }
});

test("the spend meter is a clamped share of the cap that warns from 80% and alarms at the cap", () => {
  assert.deepEqual(spendMeter(0, 50), { share: 0, tone: "success" });
  assert.deepEqual(spendMeter(39.99, 50).tone, "success");
  assert.deepEqual(spendMeter(40, 50), { share: 0.8, tone: "warning" });
  assert.deepEqual(spendMeter(75, 50), { share: 1, tone: "danger" });
  assert.deepEqual(spendMeter(5, 0), { share: 0, tone: "muted" });
});

test("card states take a tone from their word", () => {
  assert.equal(stateTone("failed"), "danger");
  assert.equal(stateTone("rejected"), "danger");
  assert.equal(stateTone("in_progress"), "warning");
  assert.equal(stateTone("queued"), "warning");
  assert.equal(stateTone("done"), "success");
  assert.equal(stateTone("approved"), "success");
  assert.equal(stateTone("something-new"), "muted");
});

test("dollar amounts print cents below $100 and whole dollars from there", () => {
  assert.equal(formatUsd(0), "$0.00");
  assert.equal(formatUsd(12.345), "$12.35");
  assert.equal(formatUsd(1234.4), "$1,234");
});

/** A colors stand-in with a distinguishable value per field, so each assertion pins which
 * field a tone reads. */
const TONE_COLORS: ThemeColorsLike = {
  statusSuccess: "success-color",
  statusWarning: "warning-color",
  statusDanger: "danger-color",
  foregroundMuted: "muted-color",
};

test("each tone reads its own theme color, and muted reads the secondary text", () => {
  assert.equal(toneColor(TONE_COLORS, "success"), TONE_COLORS.statusSuccess);
  assert.equal(toneColor(TONE_COLORS, "warning"), TONE_COLORS.statusWarning);
  assert.equal(toneColor(TONE_COLORS, "danger"), TONE_COLORS.statusDanger);
  assert.equal(toneColor(TONE_COLORS, "muted"), TONE_COLORS.foregroundMuted);
});
