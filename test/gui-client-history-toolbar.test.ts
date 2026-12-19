// The History card's toolbar click listeners that mutate view state and repaint or
// refetch — the three the History-prefs entry scoped out because no store call sits in
// them: the $("histfilter") outcome-chip delegation (clickClosest's "button[data-hist]"
// found → histFilter = b.dataset.hist; renderHistory()), the $("histearlier")/$("histlater")
// window-stepping pair (histStep += 1 / Math.max(0, histStep - 1), each then
// fetchHistory()), and the $("histrefresh") Refresh button (fetchHistory()). All inside
// buildHistoryView's unregioned band of src/ui/gui/gui-client-history.ts, before the
// `// history-table:start` marker. A dropped listener, a swapped +=/-=, a dropped histStep
// mutation or fetchHistory call, a dropped chip guard, or a dropped Later clamp all ship
// green elsewhere while the chips, stepping and Refresh deaden, misfire, or step the
// window negative. One new file, no src edit. The $("histnewest") button joins the fires:
// its listener calls openHistNewest, and the file's last test pins the role-less last ask,
// the synchronous loading paint and the pinned card through the real registration — the
// wiring the two source-regex pins alone could not prove.
//
// The rig is the History-prefs rig (test/gui-client-history-prefs.test.ts's
// historyPrefsScope) with the two adjustments this entry's arms need: the markActive
// injection becomes a recorder capturing each (el, key, value) call — the chip's
// histFilter is observable through renderHistory's markActive($("histfilter"), "hist",
// histFilter) — and the FakeElement's closest answers "button[data-hist]" (the
// chip-delegation selector) with the fake button carrying dataset.hist, beside the
// "button[data-histsum" prefix the prefs rig answers. The rest carries over: the served
// script's real shared-region stack (ESC_LINE plus the format, labels, view-model,
// err-message, click-delegate and panel-build regions) over GUI_CLIENT_HISTORY_JS and
// GUI_CLIENT_HISTORY_DETAIL_JS in one Function scope, the el(id) stand-in map
// registering each control's listeners by id:type, the paths and pairs recorders, and
// the fire(id, type, ev) helper. Each test opens with `await rig.scope.fetchHistory()`
// (buildHistoryView registers the toolbar listeners and the opening fetch records the
// default ask), then fires the listener under test. The stepping arms set the trailing
// window first by firing the real $("histcount") change listener with "1h" — the
// History-prefs test already exercises that fire — which puts historyQuery's step into
// the ask path, making each histStep mutation observable through the recorded path.
// lastStatus is null, so syncHistoryRoles no-ops, and the listeners' no-argument
// fetchHistory calls never ride the 4-second throttle — every fire's ask is recorded.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_HISTORY_JS } from "../src/ui/gui/gui-client-history.js";
import { GUI_CLIENT_HISTORY_DETAIL_JS } from "../src/ui/gui/gui-client-history-detail.js";
import { clientRegion, ESC_LINE, iconStub } from "./helpers/gui-client-scope.js";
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

/** The write-side rig: the history view as the page builds it — the served script's real
 * shared regions and the whole history module plus its drill-down half in one function
 * scope — with a markActive recorder (an ordered (key, value) list), a paths ask recorder,
 * a store pairs recorder, the el stand-in map, and a fire(id, type, ev) helper. getJson
 * serves the arm's payload and records the ask's path. */
function historyToolbarScope(served: unknown = { rows: [] }) {
  const paths: string[] = [];
  const pairs: Array<[string, string]> = [];
  const marks: Array<{ key: string; value: string }> = [];
  const listeners: Record<string, Array<(ev: unknown) => void>> = {};
  const els: Record<string, ViewEl> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "", innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {},
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      (listeners[id + ":" + type] ||= []).push(fn);
    },
  });
  class FakeElement {
    constructor(private readonly b: unknown) {}
    closest(sel: string) {
      return sel.startsWith("button[data-histsum") || sel === "button[data-hist]" ? this.b : null;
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
    "return { fetchHistory };",
  ].join("\n");
  const keys = ["recall", "store", "$", "icon", "lastStatus", "markActive", "errorPanel", "getJson", "Element"];
  const scope = (new Function(...keys, code) as (...a: unknown[]) => { fetchHistory(): Promise<void> })(
    () => null,
    (key: string, value: string) => { pairs.push([key, String(value)]); },
    $,
    iconStub,
    null,
    (_el: unknown, key: string, value: string) => { marks.push({ key, value }); },
    (title: string) => "<div class='empty'>" + title + "</div>",
    async (path: string) => { paths.push(path); return served; },
    FakeElement,
  );
  return {
    scope,
    el: $,
    paths,
    pairs,
    marks,
    FakeElement,
    fire: (id: string, type: string, ev: unknown) =>
      (listeners[id + ":" + type] || []).forEach((f) => f(ev)),
  };
}

test("an outcome chip re-filters the repaint and refetches nothing", async () => {
  const rig = historyToolbarScope();
  await rig.scope.fetchHistory();
  assert.equal(rig.paths.length, 1, "the opening fetch asked once");
  rig.fire("histfilter", "click", { target: new rig.FakeElement({ dataset: { hist: "changes" } }) });
  // The picked filter reaches renderHistory: the opening repaint marked "all", the chip's
  // repaint marks "changes" — an unwired listener or a dropped assignment leaves the
  // second mark absent (the value would stay "all").
  const histMarks = rig.marks.filter((m) => m.key === "hist").map((m) => m.value);
  assert.deepEqual(histMarks, ["all", "changes"],
    "the chip's repaint marks the picked filter under key 'hist'");
  assert.equal(rig.paths.length, 1, "the chip repaints only — the listener calls renderHistory, not fetchHistory");
  assert.deepEqual(rig.pairs, [], "the chip is view state — no store call sits in the listener");
});

test("a click off a chip repaints nothing", async () => {
  const rig = historyToolbarScope();
  await rig.scope.fetchHistory();
  const before = rig.marks.filter((m) => m.key === "hist").length;
  assert.equal(before, 1, "the opening repaint marked the default filter once");
  // The event's target is an Element whose closest answers no button — the
  // `if (!b) return;` guard must short-circuit before the assignment and the repaint.
  rig.fire("histfilter", "click", { target: new rig.FakeElement(null) });
  assert.equal(rig.marks.filter((m) => m.key === "hist").length, before,
    "no chip off-target: no further markActive 'hist' call");
  assert.equal(rig.marks.filter((m) => m.key === "hist").at(-1)!.value, "all",
    "the filter stays 'all' — the guard fired before the assignment");
  assert.equal(rig.paths.length, 1, "the guarded click fetches nothing");
});

test("Earlier steps the window back one length and refetches", async () => {
  const rig = historyToolbarScope();
  await rig.scope.fetchHistory();
  // Set the trailing window through the real count listener: histSinceKey="1h" puts
  // historyQuery's step encoding into the ask path (each window length 3600000 ms).
  rig.fire("histcount", "change", { target: { value: "1h" } });
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=3600000&summary=1",
    "the window-set ask is the step-0 shape");
  // histStep 0→1: the second window length back — sinceMs=(step+1)*w[0], untilMs=step*w[0].
  rig.fire("histearlier", "click", {});
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=7200000&untilMs=3600000&summary=1",
    "the first Earlier steps the window back one length (step 1)");
  // histStep 1→2: a swap of += and -= would ask the step-0 shape here instead.
  rig.fire("histearlier", "click", {});
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=10800000&untilMs=7200000&summary=1",
    "the second Earlier steps back another length (step 2) — histStep advanced 0→1→2");
  assert.equal(rig.paths.length, 4, "each fire refetched: the opening, the window set, two steppers");
});

test("Later steps the window forward and clamps at zero", async () => {
  const rig = historyToolbarScope();
  await rig.scope.fetchHistory();
  rig.fire("histcount", "change", { target: { value: "1h" } });
  rig.fire("histearlier", "click", {});
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=7200000&untilMs=3600000&summary=1",
    "histStep sits at 1 — one histearlier behind the window");
  // histStep 1→0: the step-0 shape, no untilMs.
  rig.fire("histlater", "click", {});
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=3600000&summary=1",
    "Later steps the window forward to the step-0 shape");
  // Clamped at zero: a second Later keeps the step-0 shape.
  rig.fire("histlater", "click", {});
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=3600000&summary=1",
    "the clamp held histStep at 0 — the second Later asks the step-0 shape again");
  // The clamp evidence: the following Earlier asks the step-1 shape. An unclamped -1
  // would make this ask the step-0 shape instead (0+1=1 → histStep 0).
  rig.fire("histearlier", "click", {});
  assert.equal(rig.paths.at(-1), "/api/history?sinceMs=7200000&untilMs=3600000&summary=1",
    "from the clamped 0, Earlier steps to the step-1 shape — Math.max(0, …) held");
});

test("Refresh refetches the current scope", async () => {
  const rig = historyToolbarScope();
  await rig.scope.fetchHistory();
  assert.equal(rig.paths.length, 1, "the opening ask is the default count scope");
  assert.equal(rig.paths[0], "/api/history?n=50&summary=1", "the default shape before any window or filter change");
  rig.fire("histrefresh", "click", {});
  assert.equal(rig.paths.length, 2, "the Refresh button refetches — one more ask");
  assert.equal(rig.paths[1], "/api/history?n=50&summary=1",
    "the refetch asks the same path the toolbar already asks");
});

test("the Newest failure button asks the role-less last document and pins the served card", async () => {
  // One served document answers both asks: the history rows (empty) and the last-run
  // payload (text/role/run plus a revertSha, so the card's cache key shows in its paint).
  const rig = historyToolbarScope({
    rows: [], text: "bugfix head\nbugfix trail", role: "bugfix", run: 3,
    stat: "", revertSha: "d".repeat(40), hasCommit: false,
  });
  await rig.scope.fetchHistory();
  // A role filter is active at the click: the module promises the button opens the newest
  // failing run regardless of the current role, window or count, so its ask carries neither.
  rig.fire("histrole", "change", { target: { value: "clean" } });
  assert.ok(rig.paths.includes("/api/history?n=50&role=clean&summary=1"),
    "the role fire's own scoped ask stands in the record");
  rig.fire("histnewest", "click", {});
  assert.deepEqual(
    rig.paths.filter((p) => p === "/api/run?last=1&result=problems"),
    ["/api/run?last=1&result=problems"],
    "the click's sole ask is the role-less problems document",
  );
  assert.match(rig.el("histbody").innerHTML, /Loading newest failure/,
    "the loading paint stands synchronously while the ask runs");
  await sleep(0);
  const body = rig.el("histbody").innerHTML;
  assert.match(body, /Newest failure of any role/, "the answered card pins above the table");
  assert.ok(body.includes("<div class='hist-detail-head mono'>bugfix head</div>"),
    "the card's head is the served last document's first line");
  assert.ok(body.includes("data-hist-revert='bugfix#3'"),
    "the card caches under the served role#run key");
  assert.equal(rig.paths.filter((p) => p === "/api/run?last=1&result=problems").length, 1,
    "the answer paints without a second ask");
});
