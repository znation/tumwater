// The dashboard's payload-to-render seam for the Questions tab's Record-answer act — the
// run-act region's act === "answer-record" branch in src/ui/gui/gui-client-run-act.ts, whose
// postAction("/api/question-answer", { position, title, decision }, done) is the act's one
// ask — fed into the very handleQuestionAnswer the live server routes POST /api/question-answer
// to (src/gui/gui-routes.ts, re-exported from src/gui/gui-endpoint-commands.ts). Each half is
// pinned elsewhere and never joined: the served side self-referentially in
// test/gui-endpoints.test.ts's two handleQuestionAnswer pins (hand-built bodies over tmpdir
// seeds), the client's ask in test/gui-client-boot.test.ts's answer-record pin (a hand-built
// rig that never invokes the handler) — so renaming "/api/question-answer" in the branch's
// postAction call or the route table, renaming position/title/decision in either half, or
// rewording the branch's flash degrades the act with every suite green. This file reddens
// instead: four arms — answered-with-asker, answered-no-asker, gone-on-stale-title and the
// blank-decision guard — each deep-equal the recorded ask, the served document and the flash
// off the served document, with the disk oracle of the moved question. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleQuestionAnswer } from "../src/gui/gui-endpoint-commands.js";
import { formatDate } from "../src/text/datetime.js";
import { tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { clientScope } from "./helpers/gui-client-scope.js";
import { runActPosts, servePosted } from "./helpers/gui-run-act-scope.js";
import type { RunActAsk, RunActFns } from "./helpers/gui-run-act-scope.js";

// The seeded question titles and the decision the box holds — the branch trims the box.
const T_FIRST = "First: which renderer?";
const T_ASKED = "Ship the renderer? (asked by plan 2026-12-16)";
const T_PLAIN = "Pick a backend?";
const DECISION = "use sqlite";
// The branch's inline committed tail off the served committed false — the branch does not
// call uncommittedTail, so no boot-region extraction is needed for this act.
const UNCOMMITTED_TAIL = ", but the write was rolled back — the commit failed and QUESTIONS.md is back at its committed state; the answer is gone, redo it";
const GONE_FLASH = "That question was already answered or moved — refreshed";

interface QuestionAnswerRig {
  asks: RunActAsk[];
  flashes: string[];
  state: { doc: unknown };
  closed: () => number;
  run(act: string, arg: string): void;
}

/** The run-act rig for the answer-record branch: clientScope(["run-act"], ["runAct"], stands)
 * over the shared runActPosts rig (test/helpers/gui-run-act-scope.ts) — the postAction
 * stand-in records { path, body } and answers from the state doc the test sets per arm; the
 * lastStatus questions rows are the status question titles the branch reads by row; the
 * $("answertext") stand-in hands back the answer box's value; closeDrawer records the
 * branch's drawer close; splitTitle is the identity stand-in both boot pins use — a question
 * title carries no stamp to split. */
function questionAnswerScope(questions: string[], boxValue: string): QuestionAnswerRig {
  const posts = runActPosts();
  let closed = 0;
  const scope = clientScope<RunActFns>(["run-act"], ["runAct"], {
    lastStatus: { questions },
    $: () => ({ value: boxValue }),
    closeDrawer: () => {
      closed += 1;
    },
    showFlash: posts.showFlash,
    postAction: posts.postAction,
    splitTitle: (t: string) => ({ title: t }),
  });
  return { ...posts, closed: () => closed, run: (act, arg) => scope.runAct(act, arg) };
}

function seedQuestions(root: string, openBody: string): void {
  writeBacklogFile(root, "QUESTIONS.md", [
    { heading: "## Open", body: openBody },
    { heading: "## Answered" },
  ]);
}

const readQuestions = (root: string): string => fs.readFileSync(path.join(root, "QUESTIONS.md"), "utf8");

/** The answered flash the branch's done callback paints off a served committed-false
 * document for question title t. */
const answeredFlash = (t: string): string => `Answered “${t}” — moved to ## Answered${UNCOMMITTED_TAIL}`;

/** Today's stamp date appendAnsweredEntry writes on the answered record. */
const today = formatDate(new Date());

test("the answered arm: the recorded ask moves the question to ## Answered, wakes the asker, and paints the uncommitted tail", async () => {
  const root = tmpdir();
  seedQuestions(root, `### ${T_FIRST}\n\nbody one\n\n### ${T_ASKED}\n\nbody two`);
  const rig = questionAnswerScope([T_FIRST, T_ASKED], "  use sqlite \n");

  // Pass 1 (record): the branch's one ask — the 0-based row +1, the status row's title
  // verbatim, the trimmed box.
  rig.run("answer-record", "1");
  assert.deepEqual(rig.asks, [
    { path: "/api/question-answer", body: { position: 2, title: T_ASKED, decision: DECISION } },
  ]);

  // Pass 2 (serve): the ask's body through the very handler the route table names, over the
  // tmpdir root (not a repo, so committed false; no config, so knownRoleIdsCached falls back
  // to allRoleIds and the asked-by clause's plan is known — wakeQuestionAsker fires).
  const served = await servePosted(handleQuestionAnswer, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  const { wake, ...rest } = served.data as Record<string, unknown>;
  assert.deepEqual(rest, {
    ok: true,
    status: "answered",
    question: T_ASKED,
    decision: DECISION,
    committed: false,
  });
  assert.equal(typeof wake, "string", "the asked-by clause wakes plan");

  // The disk oracle: the question's block moved verbatim under ## Answered with the dated
  // stamp on the single-line decision, and the other question stays open.
  const md = readQuestions(root);
  const answeredAt = md.indexOf("## Answered");
  const movedAt = md.indexOf(`### ${T_ASKED}`);
  assert.ok(answeredAt !== -1 && movedAt > answeredAt, "the block sits under ## Answered, not ## Open");
  assert.ok(md.includes(`**Answered ${today} by the user:** ${DECISION}`), "the stamp line carries the decision");
  assert.ok(md.includes("body two"), "the moved block's body travels with it");
  assert.ok(md.includes(`### ${T_FIRST}`), "the other question stays open");

  // Pass 3 (answer-back): the served document itself paints the branch's flash — the inline
  // committed tail off the served committed false — and the branch closes the drawer first.
  rig.state.doc = served.data;
  rig.run("answer-record", "1");
  assert.equal(rig.flashes.at(-1), answeredFlash(T_ASKED));
  assert.ok(rig.closed() >= 1, "the done callback closes the drawer");
});

test("the no-asker answered arm: the served document carries no wake key and the flash names the moved question", async () => {
  const root = tmpdir();
  seedQuestions(root, `### ${T_PLAIN}\n\nbody`);
  const rig = questionAnswerScope([T_PLAIN], "  use sqlite \n");
  rig.run("answer-record", "0");
  assert.deepEqual(rig.asks, [
    { path: "/api/question-answer", body: { position: 1, title: T_PLAIN, decision: DECISION } },
  ]);

  const served = await servePosted(handleQuestionAnswer, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  // The whole-document deep-equal: a title with no asked-by clause answers no asker, so the
  // served document carries no wake key at all.
  assert.deepEqual(served.data, {
    ok: true,
    status: "answered",
    question: T_PLAIN,
    decision: DECISION,
    committed: false,
  });
  const md = readQuestions(root);
  assert.ok(md.indexOf("## Answered") < md.indexOf(`### ${T_PLAIN}`), "the block moved under ## Answered");
  assert.ok(md.includes(`**Answered ${today} by the user:** ${DECISION}`));

  rig.state.doc = served.data;
  rig.run("answer-record", "0");
  assert.equal(rig.flashes.at(-1), answeredFlash(T_PLAIN));
});

test("the gone arm: a stale title serves gone, leaves QUESTIONS.md byte-identical, and paints the refreshed toast", async () => {
  const root = tmpdir();
  seedQuestions(root, `### ${T_ASKED}\n\nbody two`);
  // The outbox moved on: the status row no longer matches the file's entry at position 1.
  const rig = questionAnswerScope(["Ship something else?"], DECISION);
  rig.run("answer-record", "0");
  assert.deepEqual(rig.asks, [
    { path: "/api/question-answer", body: { position: 1, title: "Ship something else?", decision: DECISION } },
  ]);

  const before = readQuestions(root);
  const served = await servePosted(handleQuestionAnswer, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, { ok: true, status: "gone" });
  assert.equal(readQuestions(root), before, "the file stays byte-identical");

  rig.state.doc = served.data;
  rig.run("answer-record", "0");
  assert.equal(rig.flashes.at(-1), GONE_FLASH);
});

test("the blank-decision arm: a whitespace box posts nothing and paints the guard's flash", () => {
  const rig = questionAnswerScope([T_PLAIN], "   ");
  rig.run("answer-record", "0");
  assert.deepEqual(rig.asks, [], "the branch returns before any post");
  assert.deepEqual(rig.flashes, ["Write an answer first"]);
});
