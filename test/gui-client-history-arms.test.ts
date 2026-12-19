// The History card's histbody drill-down delegation, fired arm by arm: the seven unfired
// arms of src/ui/gui/gui-client-history.ts's buildHistoryView — the $("histbody") click
// delegation's data-rundetail, data-hist-revert/data-hist-revert-go, data-hist-patch,
// data-hist-transcript, data-hist-transcript-prompts and data-hist-newest-close arms, and
// its change delegation's input[data-hist-transcript-grep] arm — pinned to the dataset
// handoff and guard contracts they implement. The landed By model fire answers closest for
// "button[data-histmodel" alone, so every other arm returns on its `if (!b) return` guard
// in every existing test; the landed drill-down pins drive toggleHistDetail,
// previewHistRevert, runHistRevert, toggleHistPatch, toggleHistTranscript,
// toggleHistTranscriptPrompts, searchHistTranscript and closeHistNewest by direct scope
// calls. This file fires the registrations themselves: a dropped registration, a retyped
// change event, a misread dataset field (histRevertGo for histRevert, say), a dropped arm
// selector, the revert arm's histRevertGo split, or a dropped guard all redden here while
// the drill-down deadens, posts the preview shape on the commit button, or fetches a field
// for a card that was never seeded.
//
// The rig is the History-prefs rig's Function scope (test/gui-client-history-prefs.test.ts)
// — ESC_LINE plus the format, labels, view-model, err-message, click-delegate and
// panel-build regions over GUI_CLIENT_HISTORY_JS and GUI_CLIENT_HISTORY_DETAIL_JS in one
// new Function — with four adjustments: the target's closest consults a per-fire
// selector-to-answer map (each fire reaches exactly one arm); postJson joins the injected
// keys as a recorder (histRevertStep's free variable); getJson dispatches shaped documents
// per path — the rows payload for the opening fetch and each runApiUrl shape, each carrying
// the field fetchRunField demands; and the scope returns its own histDetails map,
// openHistNewest and fetchHistory, so a test seeds a card the way the landed drill-down
// tests seed one. lastStatus is null, so syncHistoryRoles no-ops and the known-role set is
// empty — the drill-down card rides the open row whether or not the row carries a toggle.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_HISTORY_JS } from "../src/ui/gui/gui-client-history.js";
import { GUI_CLIENT_HISTORY_DETAIL_JS } from "../src/ui/gui/gui-client-history-detail.js";
import { clientRegion, ESC_LINE, iconStub, noopMarkActive } from "./helpers/gui-client-scope.js";
import { sleep } from "./helpers/wait.js";

interface ViewEl {
  value: string;
  innerHTML: string;
  textContent: string;
  style: Record<string, string>;
  disabled: boolean;
  dataset: Record<string, string>;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

interface DetailEntry {
  state: string;
  text?: string;
  stat?: string;
  revertSha?: string | null;
  hasCommit?: boolean;
  patch?: Record<string, unknown>;
  transcript?: Record<string, unknown>;
  revert?: Record<string, unknown>;
}

interface ArmsScope {
  fetchHistory(): Promise<void>;
  openHistNewest(): Promise<void>;
  histDetails: Map<string, DetailEntry>;
}

interface ArmsRig {
  scope: ArmsScope;
  el(id: string): ViewEl;
  /** Every getJson ask's path, in order. */
  paths: string[];
  /** Every postJson post as [path, body], in order. */
  posts: Array<[string, unknown]>;
  /** A synthetic target: closest consults the per-fire selector-to-answer map and answers
   * null for every other selector; the real clickClosest's instanceof-Element guard runs
   * against the injected Element class. */
  target(answers: Record<string, unknown>): object;
  /** How many listeners the capture holds at "id:type". */
  count(id: string, type: string): number;
  /** Invoke every listener captured at "id:type" with ev, in registration order. */
  fire(id: string, type: string, ev: unknown): void;
}

/** The opening fetch's rows payload: one clean#9 row, since the open drill-down card rides
 * beneath its row in the table. */
const ROW = {
  ts: 1, time: "t", role: "clean", run: 9, result: "changed",
  durationMs: 46_000, usage: "", detail: "added the widget tests",
};

/** The rows document the opening "/api/history?n=50&summary=1" fetch is served. */
const rowsDoc = () => ({ rows: [ROW] });

function historyArmsScope(docs: Map<string, unknown>): ArmsRig {
  const paths: string[] = [];
  const posts: Array<[string, unknown]> = [];
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const els: Record<string, ViewEl> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {},
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      (listeners[id + ":" + type] ||= []).push(fn);
    },
  });
  class FakeElement {
    constructor(private readonly answers: Record<string, unknown>) {}
    closest(sel: string) {
      return Object.prototype.hasOwnProperty.call(this.answers, sel) ? this.answers[sel] : null;
    }
  }
  const code = [
    ESC_LINE,
    clientRegion("format"),
    clientRegion("labels"),
    clientRegion("view-model"),
    clientRegion("err-message"),
    clientRegion("click-delegate"),
    clientRegion("panel-build"),
    GUI_CLIENT_HISTORY_JS,
    GUI_CLIENT_HISTORY_DETAIL_JS,
    "return { fetchHistory, openHistNewest, histDetails };",
  ].join("\n");
  const keys = ["recall", "store", "$", "icon", "lastStatus", "markActive", "errorPanel", "getJson", "postJson", "Element"];
  const scope = (new Function(...keys, code) as (...a: unknown[]) => ArmsScope)(
    () => null,
    () => {},
    $,
    iconStub,
    null,
    noopMarkActive,
    (title: string) => "<div class='empty'>" + title + "</div>",
    async (path: string) => { paths.push(path); return docs.get(path) ?? {}; },
    async (path: string, body: unknown) => { posts.push([path, body]); return { ok: true }; },
    FakeElement,
  );
  return {
    scope,
    el: $,
    paths,
    posts,
    target: (answers: Record<string, unknown>) => new FakeElement(answers),
    count: (id: string, type: string) => (listeners[id + ":" + type] || []).length,
    fire: (id: string, type: string, ev: unknown) =>
      (listeners[id + ":" + type] || []).forEach((f) => f(ev)),
  };
}

test("the histbody delegation registers seven click listeners and one change listener", async () => {
  const rig = historyArmsScope(new Map<string, unknown>([["/api/history?n=50&summary=1", rowsDoc()]]));
  await rig.scope.fetchHistory();
  assert.equal(rig.count("histbody", "click"), 7,
    "the click delegation registers seven arms on histbody");
  assert.equal(rig.count("histbody", "change"), 1,
    "the transcript search registers one change arm on histbody");
});

test("the row drill-down arm hands the clicked row's role and run to the detail fetch", async () => {
  const rig = historyArmsScope(new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rowsDoc()],
    ["/api/run?role=clean&run=9", { text: "the clean run trail", stat: "", revertSha: null, hasCommit: false }],
  ]));
  await rig.scope.fetchHistory();
  rig.fire("histbody", "click", {
    target: rig.target({ "button[data-rundetail]": { dataset: { role: "clean", run: "9" } } }),
  });
  assert.deepEqual(
    rig.paths.filter((p) => p === "/api/run?role=clean&run=9"),
    ["/api/run?role=clean&run=9"],
    "the arm's one ask is runApiUrl's shape at the clicked row's role and run",
  );
  await sleep(0);
  const body = rig.el("histbody").innerHTML;
  assert.match(body, /hist-detail/, "the repaint carries the row's drill-down card");
  assert.match(body, /the clean run trail/, "the card paints the served document's text");
  // The guard: a click whose closest answers null reaches no arm — no ask, no repaint.
  const asksBefore = rig.paths.length;
  const bodyBefore = rig.el("histbody").innerHTML;
  rig.fire("histbody", "click", { target: rig.target({}) });
  await sleep(0);
  assert.equal(rig.paths.length, asksBefore, "the null-closest click records no ask");
  assert.equal(rig.el("histbody").innerHTML, bodyBefore, "the null-closest click repaints nothing");
});

test("the revert arm splits on which of its two buttons the click found", async () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const rig = historyArmsScope(new Map<string, unknown>([["/api/history?n=50&summary=1", rowsDoc()]]));
  // The seed rides after the opening fetch: fetchHistory clears histDetails (and the open
  // card) once its rows land, so a card seeded before the fetch never survives it.
  await rig.scope.fetchHistory();
  rig.scope.histDetails.set("clean#9", {
    state: "ok", text: "head line", stat: "", revertSha: sha, hasCommit: false,
  });
  // The arm's one registration queries both buttons' selectors; the split rides the found
  // button's dataset, so each fire answers the compound selector with one button's dataset.
  const revertSel = "button[data-hist-revert], button[data-hist-revert-go]";
  rig.fire("histbody", "click", {
    target: rig.target({ [revertSel]: { dataset: { histRevert: "clean#9" } } }),
  });
  await sleep(0);
  assert.deepEqual(rig.posts, [["/api/revert", { sha, dryRun: true }]],
    "the preview button posts the dryRun shape at the seeded entry's revertSha");
  rig.fire("histbody", "click", {
    target: rig.target({ [revertSel]: { dataset: { histRevertGo: "clean#9" } } }),
  });
  await sleep(0);
  assert.deepEqual(rig.posts[1], ["/api/revert", { sha }],
    "the go button posts the commit shape — no dryRun key");
  // The guard: a key histDetails never seeded posts nothing (histRevertStep's entry check).
  rig.fire("histbody", "click", {
    target: rig.target({ [revertSel]: { dataset: { histRevert: "ghost#1" } } }),
  });
  await sleep(0);
  assert.equal(rig.posts.length, 2, "an unseeded key records no post");
});

test("the patch and transcript arms fetch their field at the clicked card's key", async () => {
  const rig = historyArmsScope(new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rowsDoc()],
    ["/api/run?role=clean&run=9&patch=1", { patch: "the served patch" }],
    ["/api/run?role=clean&run=9&transcript=1", { transcript: "the served transcript" }],
  ]));
  await rig.scope.fetchHistory();
  rig.scope.histDetails.set("clean#9", {
    state: "ok", text: "head line", stat: "", revertSha: null, hasCommit: false,
  });
  rig.fire("histbody", "click", {
    target: rig.target({ "button[data-hist-patch]": { dataset: { histPatch: "clean#9" } } }),
  });
  await sleep(0);
  assert.deepEqual(
    rig.paths.filter((p) => p === "/api/run?role=clean&run=9&patch=1"),
    ["/api/run?role=clean&run=9&patch=1"],
    "the patch arm asks runApiUrl's &patch=1 query at the clicked card's key",
  );
  rig.fire("histbody", "click", {
    target: rig.target({ "button[data-hist-transcript]": { dataset: { histTranscript: "clean#9" } } }),
  });
  await sleep(0);
  assert.deepEqual(
    rig.paths.filter((p) => p === "/api/run?role=clean&run=9&transcript=1"),
    ["/api/run?role=clean&run=9&transcript=1"],
    "the transcript arm asks runApiUrl's &transcript=1 query at the clicked card's key",
  );
  // The guard: an unseeded key's patch arm records no ask (toggleHistDetailField's ok check).
  const asksBefore = rig.paths.length;
  rig.fire("histbody", "click", {
    target: rig.target({ "button[data-hist-patch]": { dataset: { histPatch: "ghost#1" } } }),
  });
  await sleep(0);
  assert.equal(rig.paths.length, asksBefore, "an unseeded key records no ask");
});

test("the prompts arm re-fetches the open transcript with prompts", async () => {
  const rig = historyArmsScope(new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rowsDoc()],
    ["/api/run?role=clean&run=9&transcript=1&prompt=1", { transcript: "the served prompts" }],
  ]));
  await rig.scope.fetchHistory();
  rig.scope.histDetails.set("clean#9", {
    state: "ok", text: "head line", stat: "", revertSha: null, hasCommit: false,
    transcript: { state: "ok", text: "plain trail", open: true },
  });
  rig.fire("histbody", "click", {
    target: rig.target({
      "button[data-hist-transcript-prompts]": { dataset: { histTranscriptPrompts: "clean#9" } },
    }),
  });
  await sleep(0);
  assert.deepEqual(
    rig.paths.filter((p) => p === "/api/run?role=clean&run=9&transcript=1&prompt=1"),
    ["/api/run?role=clean&run=9&transcript=1&prompt=1"],
    "the prompts arm asks the transcript with the prompt flag at the clicked card's key",
  );
});

test("the transcript search arm routes the box's key and trimmed text, and blank clears", async () => {
  const rig = historyArmsScope(new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rowsDoc()],
    ["/api/run?role=clean&run=9&transcript=1&grep=leak", { transcript: "leaked lines" }],
  ]));
  await rig.scope.fetchHistory();
  rig.scope.histDetails.set("clean#9", {
    state: "ok", text: "head line", stat: "", revertSha: null, hasCommit: false,
    transcript: { state: "ok", text: "plain trail", open: true },
  });
  // Open the row's card through the drill-down arm: the seeded entry is cached, so the
  // open records no ask and paints the seeded transcript.
  rig.fire("histbody", "click", {
    target: rig.target({ "button[data-rundetail]": { dataset: { role: "clean", run: "9" } } }),
  });
  await sleep(0);
  assert.match(rig.el("histbody").innerHTML, /plain trail/,
    "the open card paints the seeded transcript");
  const grepTarget = (value: string) => rig.target({
    "input[data-hist-transcript-grep]": { dataset: { histTranscriptGrep: "clean#9" }, value },
  });
  const asksBefore = rig.paths.length;
  rig.fire("histbody", "change", { target: grepTarget("  leak  ") });
  await sleep(0);
  assert.deepEqual(
    rig.paths.filter((p) => p === "/api/run?role=clean&run=9&transcript=1&grep=leak"),
    ["/api/run?role=clean&run=9&transcript=1&grep=leak"],
    "the search arm asks the trimmed text, encoded, at the box's key",
  );
  assert.match(rig.el("histbody").innerHTML, /leaked lines/,
    "the repaint paints the served grep answer over the plain transcript");
  // The blank branch: no ask, and the repaint clears the grep markers back to the text.
  rig.fire("histbody", "change", { target: grepTarget("") });
  await sleep(0);
  assert.equal(rig.paths.length, asksBefore + 1, "the blank fire records no ask");
  const body = rig.el("histbody").innerHTML;
  assert.match(body, /plain trail/, "the blank repaint restores the plain transcript");
  assert.doesNotMatch(body, /leaked lines/, "the blank repaint drops the served grep answer");
});

test("the newest-close arm closes the pinned card", async () => {
  const rig = historyArmsScope(new Map<string, unknown>([
    ["/api/history?n=50&summary=1", rowsDoc()],
    ["/api/run?last=1&result=problems", {
      text: "bugfix head\nbugfix trail", role: "bugfix", run: 1, stat: "", revertSha: null, hasCommit: false,
    }],
  ]));
  await rig.scope.fetchHistory();
  await rig.scope.openHistNewest();
  assert.match(rig.el("histbody").innerHTML, /Newest failure of any role/,
    "the served newest document pins the card above the table");
  rig.fire("histbody", "click", {
    target: rig.target({ "button[data-hist-newest-close]": { dataset: {} } }),
  });
  const body = rig.el("histbody").innerHTML;
  assert.doesNotMatch(body, /Newest failure of any role/,
    "the close arm's repaint drops the pinned card");
});
