// The dashboard's payload-to-render seam for the question drawer's "Ask the director
// instead" act — the run-act region's act === "answer" branch in
// src/ui/gui/gui-client-run-act.ts, whose ((lastStatus && lastStatus.questions) ||
// [])[Number(arg)] lookup feeds the view-model region's real splitTitle (src/ui/gui/
// gui-client-model.ts, the ENTRY_STAMP_RE compiled from backlog-md.ts's
// ENTRY_STAMP_META_SOURCE) into the draftForDirector("Answer to the open question
// “" + splitTitle(q).title + "”: ") hand-off the composer receives. Each half is
// pinned elsewhere and never joined: draftForDirector's own behavior in
// test/gui-client-composer.test.ts, the sibling Record-answer act's POST join in
// test/gui-client-question-answer-payload.test.ts — whose rig injects the identity
// splitTitle stand-in and never fires this act — so renaming the branch's
// draftForDirector call, changing the wording or either curly quote, breaking the
// questions index read or the undefined guard, or dropping the splitTitle(q).title
// stamp strip deadened the button with every suite green. This file reddens instead:
// four arms over a clientScope(["run-act", "view-model"]) rig that carries the real
// splitTitle and records the draft handed to a draftForDirector stand-in — the stamped
// arm's asked stamp stripped, the unstamped arm's title verbatim, the stale-index and
// null-lastStatus arms handing the recorder nothing. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";
import { runActPosts } from "./helpers/gui-run-act-scope.js";
import type { RunActAsk, RunActFns } from "./helpers/gui-run-act-scope.js";

// The seeded question titles the status payload's openQuestions rows carry — the first
// with a trailing asked stamp (the stamp verb list includes asked), the second plain.
const Q_STAMPED = "Use sqlite? (asked 2026-12-15 by qa)";
const Q_PLAIN = "Use postgres instead";

// The branch's draft wording off the painted button's 0-based data-arg: the question
// drawer's "Ask the director instead" button paints the row index, runAct Number()-
// coerces it, and the draft quotes the stamp-stripped title between U+201C and U+201D
// with a trailing space after the colon.
const DRAFT_STAMPED = "Answer to the open question “Use sqlite?”: ";
const DRAFT_PLAIN = "Answer to the open question “Use postgres instead”: ";

interface AnswerDraftRig {
  asks: RunActAsk[];
  flashes: string[];
  drafts: string[];
  closed: () => number;
  run(act: string, arg: string): void;
}

/** The run-act rig for the answer branch: clientScope(["run-act", "view-model"],
 * ["runAct"], stands) — the run-act region's dispatcher over the view-model region's
 * real splitTitle, never an identity stand-in (the draft must carry the stamp-stripped
 * title). lastStatus serves the arm's questions rows; the draftForDirector stand-in
 * records the text the branch hands the composer — the branch's only side effect; the
 * runActPosts rig's postAction/showFlash recorders keep the "posts nothing" assertion
 * honest; $ and closeDrawer stay inert for the region's other branches. */
function answerDraftScope(questions: string[] | null): AnswerDraftRig {
  const posts = runActPosts();
  let closed = 0;
  const drafts: string[] = [];
  const scope = clientScope<RunActFns>(["run-act", "view-model"], ["runAct"], {
    lastStatus: questions === null ? null : { questions },
    $: () => null,
    closeDrawer: () => {
      closed += 1;
    },
    showFlash: posts.showFlash,
    postAction: posts.postAction,
    draftForDirector: (text: string) => {
      drafts.push(text);
    },
  });
  return { ...posts, drafts, closed: () => closed, run: (act, arg) => scope.runAct(act, arg) };
}

test("the stamped arm: the asked stamp strips off the title and the draft carries the curly-quote wording", () => {
  const rig = answerDraftScope([Q_STAMPED, Q_PLAIN]);
  rig.run("answer", "0");

  // The view-model region's real splitTitle: the regex's leading \s* lands the match on
  // the space before the parenthesis, so the sliced title is "Use sqlite?" with no
  // trailing space, and the draft deep-equals the exact wording off the seeded title.
  assert.deepEqual(rig.drafts, [DRAFT_STAMPED]);
  assert.equal(rig.drafts.length, 1, "the branch hands the composer exactly one draft");

  // The branch posts nothing and closes nothing — the draft is the whole act.
  assert.deepEqual(rig.asks, []);
  assert.deepEqual(rig.flashes, []);
  assert.equal(rig.closed(), 0);
});

test("the unstamped arm: the plain title rides into the draft verbatim", () => {
  const rig = answerDraftScope([Q_STAMPED, Q_PLAIN]);
  rig.run("answer", "1");

  // The splitTitle no-match arm (meta "") through the act: the title is unchanged.
  assert.deepEqual(rig.drafts, [DRAFT_PLAIN]);
  assert.deepEqual(rig.asks, []);
  assert.deepEqual(rig.flashes, []);
  assert.equal(rig.closed(), 0);
});

test("the stale-index arm: an index past the questions array hands the recorder nothing", () => {
  const rig = answerDraftScope([Q_STAMPED, Q_PLAIN]);
  rig.run("answer", "7");

  // The branch's undefined guard: q === undefined returns before the draft, so a row
  // the list no longer shows deadens the button instead of drafting "undefined".
  assert.deepEqual(rig.drafts, []);
  assert.deepEqual(rig.asks, []);
  assert.deepEqual(rig.flashes, []);
  assert.equal(rig.closed(), 0);
});

test("the null lastStatus arm: the questions read's null guard hands the recorder nothing", () => {
  const rig = answerDraftScope(null);
  rig.run("answer", "0");

  // (lastStatus && lastStatus.questions) || [] answers the empty list, so index 0 is
  // undefined and the guard holds with no status polled yet.
  assert.deepEqual(rig.drafts, []);
  assert.deepEqual(rig.asks, []);
  assert.deepEqual(rig.flashes, []);
  assert.equal(rig.closed(), 0);
});
