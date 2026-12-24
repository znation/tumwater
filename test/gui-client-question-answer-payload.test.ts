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
// instead: five arms — the rolled-back answered arm with an asked-by clause, the same without
// one, gone-on-stale-title, the blank-decision guard and the wake-failed arm (a landed answer
// whose wake write failed serves wakeError and paints the failed-wake flash) — each deep-equal
// the recorded ask, the served document and the flash off the served document, with the disk
// oracle of the moved question. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleQuestionAnswer } from "../src/gui/gui-endpoint-commands.js";
import { formatDate } from "../src/text/datetime.js";
import { initializedRepo, tmpdir, writeBacklogFile } from "./fixtures/repo-fixtures.js";
import { clientScope } from "./helpers/gui-client-scope.js";
import { runActPosts, servePosted } from "./helpers/gui-run-act-scope.js";
import type { RunActAsk, RunActFns } from "./helpers/gui-run-act-scope.js";

// The seeded question titles and the decision the box holds — the branch trims the box.
const T_FIRST = "First: which renderer?";
const T_ASKED = "Ship the renderer? (asked by plan 2026-12-16)";
const T_PLAIN = "Pick a backend?";
const DECISION = "use sqlite";
// The branch's rolled-back flash off the served committed false — the server wakes no asker
// for a rolled-back answer and the branch no longer claims the moved block, so the flash is
// the rollback sentence, not the answered copy plus a tail. The branch does not call
// uncommittedTail, so no boot-region extraction is needed for this act.
const rolledBackFlash = (t: string): string =>
  `The answer to “${t}” was rolled back — the commit failed and the answer is gone, redo it; the question is still open`;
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

/** Today's stamp date appendAnsweredEntry writes on the answered record. */
const today = formatDate(new Date());

test("the rolled-back answered arm: the recorded ask moves the question on disk, serves no wake, and paints the rolled-back flash", async () => {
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
  // tmpdir root (not a repo, so committed false — the server wakes no asker for a rolled-back
  // answer, asked-by clause or not).
  const served = await servePosted(handleQuestionAnswer, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  assert.deepEqual(served.data, {
    ok: true,
    status: "answered",
    question: T_ASKED,
    decision: DECISION,
    committed: false,
  });

  // The disk oracle: the question's block moved verbatim under ## Answered with the dated
  // stamp on the single-line decision, and the other question stays open.
  const md = readQuestions(root);
  const answeredAt = md.indexOf("## Answered");
  const movedAt = md.indexOf(`### ${T_ASKED}`);
  assert.ok(answeredAt !== -1 && movedAt > answeredAt, "the block sits under ## Answered, not ## Open");
  assert.ok(md.includes(`**Answered ${today} by the user:** ${DECISION}`), "the stamp line carries the decision");
  assert.ok(md.includes("body two"), "the moved block's body travels with it");
  assert.ok(md.includes(`### ${T_FIRST}`), "the other question stays open");

  // Pass 3 (answer-back): the served document itself paints the branch's flash — the
  // rolled-back sentence off the served committed false — and the branch closes the drawer first.
  rig.state.doc = served.data;
  rig.run("answer-record", "1");
  assert.equal(rig.flashes.at(-1), rolledBackFlash(T_ASKED));
  assert.ok(rig.closed() >= 1, "the done callback closes the drawer");
});

test("the no-asker answered arm: the served document carries no wake key and the flash names the rolled-back answer", async () => {
  const root = tmpdir();
  seedQuestions(root, `### ${T_PLAIN}\n\nbody`);
  const rig = questionAnswerScope([T_PLAIN], "  use sqlite \n");
  rig.run("answer-record", "0");
  assert.deepEqual(rig.asks, [
    { path: "/api/question-answer", body: { position: 1, title: T_PLAIN, decision: DECISION } },
  ]);

  const served = await servePosted(handleQuestionAnswer, root, rig.asks[0]!.body);
  assert.equal(served.captured.status, 200);
  // The whole-document deep-equal: a rolled-back answer wakes no asker, asked-by clause or
  // not, so the served document carries no wake key at all.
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
  assert.equal(rig.flashes.at(-1), rolledBackFlash(T_PLAIN));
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

test("the wake-failed arm: a landed answer whose wake write failed serves wakeError and paints the failed-wake flash", async () => {
  // A real repo, so the answer's commit lands (committed true) and the wake is attempted: the
  // marker path holds a directory, the wake's rename onto it fails, and the served document
  // carries wakeError beside the recorded answer — the flash names the failed wake.
  const root = await initializedRepo();
  seedQuestions(root, `### ${T_ASKED}\n\nbody`);
  const rig = questionAnswerScope([T_ASKED], "  use sqlite \n");
  rig.run("answer-record", "0");
  assert.deepEqual(rig.asks, [
    { path: "/api/question-answer", body: { position: 1, title: T_ASKED, decision: DECISION } },
  ]);
  fs.mkdirSync(path.join(root, ".tumwater", "wake.json"), { recursive: true });
  const served = await servePosted(handleQuestionAnswer, root, rig.asks[0]!.body);
  fs.rmSync(path.join(root, ".tumwater", "wake.json"), { recursive: true, force: true });
  assert.equal(served.captured.status, 200);
  assert.equal((served.data as { committed?: unknown }).committed, true);
  assert.equal(typeof (served.data as { wakeError?: unknown }).wakeError, "string");
  assert.equal((served.data as { wake?: unknown }).wake, undefined);
  rig.state.doc = served.data;
  rig.run("answer-record", "0");
  const flash = rig.flashes.at(-1) as string;
  assert.ok(flash.startsWith(`Answered “${T_ASKED}” — moved to ## Answered`), flash);
  assert.ok(flash.includes("the wake request failed"), flash);
});
