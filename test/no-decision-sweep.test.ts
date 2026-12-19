import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { queueSweepIfQuestionsAdded } from "../src/inbox/no-decision-sweep.js";
import { loadConfig } from "../src/config/config.js";
import { DIRECTOR_PROMPT_MAX_CHARS } from "../src/inbox/inbox-submit.js";
import { inboxSize, queuedRolePrompts } from "../src/inbox/inbox.js";
import { eventsOfType } from "./fixtures/log-fixtures.js";
import {
  commitIn,
  initializedWorktree,
  skipIfRoot,
  tmpdir,
} from "./fixtures/repo-fixtures.js";

/** Unit coverage for src/inbox/no-decision-sweep.ts (PLANS.md's No-decision mode part 3/3): a
 * finished role run that left an open question in its worktree's QUESTIONS.md that main's
 * committed copy does not carry queues exactly one director prompt to answer them — never with
 * autoDecide off, never when every open title main's copy already carries (the count-up-only
 * duplicate-title fallback excepted), and never for the director role itself (excluded at the
 * run-verdict.ts call site). */

/** A QUESTIONS.md body with one open question under `## Open` — the shape a role run leaves
 * behind when it posts a question for the operator. */
const ONE_QUESTION = `# Questions

## Open

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The options and the asker's recommendation.

## Answered

_None yet._
`;

/** The config with the no-decision mode on, off the project's resolved defaults. */
function autoDecideOn(root: string) {
  return { ...loadConfig(root), autoDecide: true };
}

test("autoDecide unset or false queues nothing even when the worktree adds a question", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_QUESTION);

  // The resolved default carries autoDecide false; the explicit false arm reads the same.
  assert.equal(await queueSweepIfQuestionsAdded(root, wt, "main", loadConfig(root)), null);
  assert.equal(
    await queueSweepIfQuestionsAdded(root, wt, "main", { ...loadConfig(root), autoDecide: false }),
    null,
  );
  assert.equal(inboxSize(root, "director"), 0, "no director prompt was queued");
});

test("a worktree one question above main's queues exactly one director prompt naming it", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_QUESTION);

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true });

  const queued = queuedRolePrompts(root, "director");
  assert.equal(queued.length, 1, "exactly one director prompt");
  const text = queued[0]!;
  assert.ok(text.includes("Should the widget ship blue?"), "the new question's title is named");
  assert.ok(text.startsWith("No-decision mode is on:"), "the fixed preamble rides first");
  assert.ok(text.includes("no-decision mode"), "the fixed ask rides last");

  const events = eventsOfType(root, "prompt_enqueued");
  assert.equal(events.length, 1);
  assert.equal(events[0]!.source, "director", "the event names the director");
});

/** The whole composed prompt verbatim: the loose pins above accept a reworded ask that still
 * says "no-decision mode", but the ask's mechanics are the contract the director reads — the
 * module doc promises them — so this test pins preamble, body line, and ask in full. */
test("the sweep prompt's fixed framing is verbatim: preamble, titled body, and the routing ask", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_QUESTION);

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true });

  const expected = [
    "No-decision mode is on: a finished role run added open questions to QUESTIONS.md that main's copy does not carry yet. Decide them yourself instead of waiting for the user:",
    "",
    "- Should the widget ship blue? (asked 2026-12-19 by the qa role)",
    "",
    "For each question listed above, pick the choice that moves the work forward (normally the asker's recommendation), then answer it under your routing rule for an answer to an open question: move the entry from QUESTIONS.md's ## Open to ## Answered, recording the decision with today's date and that you decided under no-decision mode, and apply or route any follow-on work the answer implies.",
  ].join("\n");
  assert.equal(queuedRolePrompts(root, "director")[0], expected, "the composed prompt is the fixed framing verbatim");
});

test("a count raised only by a duplicated title still queues a prompt naming it", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // Main carries the question once; the worktree's copy carries the SAME heading twice.
  // The count rises with no new title, so the degenerate fallback (added = wtTitles)
  // still names what to answer instead of queueing an empty body.
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), ONE_QUESTION);
  commitIn(root, "seed the question on main");
  fs.writeFileSync(
    path.join(wt, "QUESTIONS.md"),
    `# Questions

## Open

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The options and the asker's recommendation.

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The same question posted a second time.

## Answered

_None yet._
`,
  );

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true }, "the raised count queues even with no new title");
  const queued = queuedRolePrompts(root, "director");
  assert.equal(queued.length, 1, "exactly one director prompt");
  assert.ok(
    queued[0]!.includes("Should the widget ship blue?"),
    "the fallback still names what to answer",
  );
});

test("equal counts queue nothing: an untouched worktree matches main's copy", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // The worktree's QUESTIONS.md is main's committed copy verbatim (the fixture's skeleton).
  assert.equal(await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root)), null);
  assert.equal(inboxSize(root, "director"), 0);
});

test("a worktree holding no title main's copy lacks queues nothing", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // Main gains a question the worktree's stale copy does not carry: the worktree holds no open
  // title of its own, so the gate reads no addition and nothing is queued — the sweep fires on
  // titles main's copy lacks, not on counts (the tie tests below pin that).
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), ONE_QUESTION);
  commitIn(root, "seed an open question on main");

  assert.equal(await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root)), null);
  assert.equal(inboxSize(root, "director"), 0);
});

test("a concurrent merge to main never strands the question the run itself added", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // The worktree synced to main when the widget question was the only open one; a concurrent
  // merge then landed a second question on main while the run worked, and the run's own
  // uncommitted edit added a third. At verdict time both copies carry two open questions —
  // the counts tie — and the run's question must still reach the director.
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), ONE_QUESTION);
  commitIn(root, "seed the widget question on main");
  fs.writeFileSync(
    path.join(root, "QUESTIONS.md"),
    `# Questions

## Open

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The options and the asker's recommendation.

### Should the dashboard name the busy roles? (asked 2026-12-19 by the perf role)
Its own options and recommendation.

## Answered

_None yet._
`,
  );
  commitIn(root, "the concurrent merge raises main's count");
  fs.writeFileSync(
    path.join(wt, "QUESTIONS.md"),
    `# Questions

## Open

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The options and the asker's recommendation.

### Should the roster name the retired slots? (asked 2026-12-19 by the bugfix role)
The run's own question, added while main moved underneath it.

## Answered

_None yet._
`,
  );

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true }, "the tie never strands the run's question");
  const text = queuedRolePrompts(root, "director")[0]!;
  assert.ok(
    text.includes("Should the roster name the retired slots?"),
    "the question the run added is named",
  );
  assert.ok(!text.includes("widget ship blue"), "main's own question is not named as new");
  assert.ok(!text.includes("dashboard name the busy roles"), "the concurrent question is not named");
});

test("a run that answers one question and asks another still sweeps the new one", async () => {
  const { root, wt } = await initializedWorktree("improve");
  // Main carries the widget question; the run moves it under ## Answered and posts a new one,
  // so the counts tie at one while the worktree's copy carries a genuine addition.
  fs.writeFileSync(path.join(root, "QUESTIONS.md"), ONE_QUESTION);
  commitIn(root, "seed the widget question on main");
  fs.writeFileSync(
    path.join(wt, "QUESTIONS.md"),
    `# Questions

## Open

### Should the roster name the retired slots? (asked 2026-12-19 by the bugfix role)
The run's own new question.

## Answered

### Should the widget ship blue? (asked 2026-12-19 by the qa role)
The run answered it under no-decision mode.
`,
  );

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true }, "the tie never strands the new question");
  const text = queuedRolePrompts(root, "director")[0]!;
  assert.ok(text.includes("Should the roster name the retired slots?"), "the new question is named");
  assert.ok(!text.includes("widget ship blue"), "the answered question is not named as new");
});

test("a missing main copy counts zero and still sweeps the worktree's question", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_QUESTION);

  // A branch main does not have: `git show` fails, the main copy counts 0, and the worktree's
  // question still queues — the unreadable-main arm never strands a question.
  const out = await queueSweepIfQuestionsAdded(root, wt, "no-such-branch", autoDecideOn(root));
  assert.deepEqual(out, { queued: true });
  assert.ok(queuedRolePrompts(root, "director")[0]!.includes("Should the widget ship blue?"));
});

test("a missing or unreadable worktree QUESTIONS.md queues nothing", async (t) => {
  const { root, wt } = await initializedWorktree("improve");
  const file = path.join(wt, "QUESTIONS.md");

  fs.rmSync(file); // The run's file vanished: missing reads as no questions.
  assert.equal(await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root)), null);

  if (skipIfRoot(t)) return;
  fs.writeFileSync(file, ONE_QUESTION);
  fs.chmodSync(file, 0o000); // Unreadable: the same null read, never a throw.
  try {
    assert.equal(await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root)), null);
  } finally {
    fs.chmodSync(file, 0o644);
  }
  assert.equal(inboxSize(root, "director"), 0);
});

test("a symlinked worktree QUESTIONS.md never sweeps an outside file's questions", async (t) => {
  if (skipIfRoot(t)) return;
  const { root, wt } = await initializedWorktree("improve");
  // An outside file the worktree's path points at: a run that swapped its QUESTIONS.md for a
  // symlink must not pull the outside file's open questions into the director's sweep prompt
  // (the lstat-guarded read, INV-G3's prompt-input policy).
  const outsideDir = tmpdir();
  const outsideFile = path.join(outsideDir, "QUESTIONS.md");
  fs.writeFileSync(outsideFile, ONE_QUESTION);
  fs.rmSync(path.join(wt, "QUESTIONS.md")); // The fixture's committed copy yields to the symlink.
  fs.symlinkSync(outsideFile, path.join(wt, "QUESTIONS.md"));

  // The outside file holds one open question and main's copy holds none, so an unguarded read
  // would queue; the symlink reads as absent and nothing queues.
  assert.equal(await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root)), null);
  assert.equal(inboxSize(root, "director"), 0, "the symlinked read queued nothing");
  assert.ok(!queuedRolePrompts(root, "director").some((text) => text.includes("Should the widget ship blue?")));
});

test("a many-titles body truncates under the cap with the visible over-cap note", async () => {
  const { root, wt } = await initializedWorktree("improve");
  const many = Array.from(
    { length: 150 },
    (_, i) =>
      `### Question number ${i} about the widget's color and shape choices (asked 2026-12-19 by the qa role)`,
  ).join("\n\n");
  fs.writeFileSync(
    path.join(wt, "QUESTIONS.md"),
    `# Questions\n\n## Open\n\n${many}\n\n## Answered\n\n_None yet._\n`,
  );

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true }, "an over-cap body is truncated and queued, not dropped");
  const text = queuedRolePrompts(root, "director")[0]!;
  assert.ok(text.length <= DIRECTOR_PROMPT_MAX_CHARS, "the composed prompt fits the cap");
  assert.ok(text.includes("…[body over the prompt cap; truncated]"), "the visible note signals the cap");
  assert.ok(text.includes("Question number 0 "), "the first title survives the cut");
  assert.ok(!text.includes("Question number 149 "), "the tail was truncated, not queued whole");
});

test("a fenced question heading is quoted content the count never sees", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(
    path.join(wt, "QUESTIONS.md"),
    `# Questions\n\n## Open\n\n### Should the widget ship blue? (asked 2026-12-19 by the qa role)\n\n` +
      `\`\`\`\n### This quoted line is not a question\n\`\`\`\n\n## Answered\n\n_None yet._\n`,
  );

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true });
  const text = queuedRolePrompts(root, "director")[0]!;
  assert.ok(text.includes("Should the widget ship blue?"), "the real question is named");
  assert.ok(!text.includes("This quoted line is not a question"), "the fenced heading is never counted or named");
});

test("an injected queue throw returns its error", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_QUESTION);
  const broken = (_root: string, _role: string, _text: string): string => {
    throw new Error("inbox broken");
  };

  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root), broken);
  assert.deepEqual(out, { error: "inbox broken" });
  assert.equal(inboxSize(root, "director"), 0, "nothing was queued");
});

test("the default queue seam is submitRolePrompt: a real submit enqueues under director", async () => {
  const { root, wt } = await initializedWorktree("improve");
  fs.writeFileSync(path.join(wt, "QUESTIONS.md"), ONE_QUESTION);
  const out = await queueSweepIfQuestionsAdded(root, wt, "main", autoDecideOn(root));
  assert.deepEqual(out, { queued: true });
  assert.equal(inboxSize(root, "director"), 1, "the prompt queued under director through the real seam");
});
