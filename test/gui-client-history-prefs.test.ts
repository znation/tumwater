// The History card's remembered view state — the four view-state listeners of
// src/ui/gui/gui-client-history.ts's buildHistoryView whose stored value no test
// ever fires: the $("histrole") change listener's hist-role store (the Role
// picker's chosen value), the $("histgrep") change listener's trimmed hist-grep
// store, the $("histcount") change listener's two-branch stores (the count
// branch's hist-n, and hist-since on both), and the $("histsum") click
// listener's hist-mode store (the Table/Summary/By model toggle). The store/
// recall wrappers, the recall side's seeds, the hist-role fallback's "" re-
// persist and the drill-down's hist-mode "table" write are pinned elsewhere
// (test/gui-client-history.test.ts and the viewer-prefs test), and the grep's
// and mode's store lines carry only source-text presence pins — so a dropped
// store call, an unwired listener, or a store relocated out of the listener's
// path all leave those pins green while the control forgets on every reload.
// One new file, no src edit.
//
// The rig fuses two precedents: the By model test's Function rig in
// test/gui-client-history.test.ts (the el(id) stand-in map registering each
// control's listeners by id and type, the pairs and paths recorders, the
// FakeElement/closest and Element injection for the data-histsum fire), over
// the history-payload rig's real shared-region stack (ESC_LINE plus the
// format, labels and view-model regions) — arm 4's Summary repaint reaches
// summaryTableHtml's formatters (fmtTokens, fmtUsd, fmtAgo, durCell,
// roleLabel), which the By model rig's CAPITALIZE_LINE/TIMESPAN_LINE extracts
// do not carry — and the served script's real buildOnce (panel-build) and
// clickClosest (click-delegate), so the view wires its listeners exactly as
// the page does: buildOnce's first call returns true and the el stand-in's
// dataset carries the built mark. lastStatus is null, so syncHistoryRoles
// no-ops in every fetch, and the listeners' no-argument fetchHistory calls
// never ride the 4-second throttle — every fire's ask is recorded.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_HISTORY_JS } from "../src/ui/gui/gui-client-history.js";
import { GUI_CLIENT_HISTORY_DETAIL_JS } from "../src/ui/gui/gui-client-history-detail.js";
import { clientRegion, ESC_LINE, iconStub, noopMarkActive } from "./helpers/gui-client-scope.js";

interface ViewEl {
  value: string;
  innerHTML: string;
  textContent: string;
  style: Record<string, string>;
  disabled: boolean;
  dataset: Record<string, string>;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

/** The write-side rig: the history view as the page builds it — the served
 * script's real shared regions and the whole history module plus its drill-
 * down half in one function scope — with a recording store (an ordered pairs
 * list), a paths ask recorder, the el stand-in map, and a fire(id, type, ev)
 * helper. getJson serves the arm's payload and records the ask's path. */
function historyPrefsScope(served: unknown = { rows: [] }) {
  const paths: string[] = [];
  const pairs: Array<[string, string]> = [];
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
    closest(sel: string) { return sel.startsWith("button[data-histsum") ? this.b : null; }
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
    noopMarkActive,
    (title: string) => "<div class='empty'>" + title + "</div>",
    async (path: string) => { paths.push(path); return served; },
    FakeElement,
  );
  return {
    scope,
    el: $,
    paths,
    pairs,
    FakeElement,
    fire: (id: string, type: string, ev: unknown) =>
      (listeners[id + ":" + type] || []).forEach((f) => f(ev)),
  };
}

test("picking a Role stores it and asks /api/history narrowed to that role", async () => {
  const rig = historyPrefsScope();
  await rig.scope.fetchHistory();
  assert.deepEqual(rig.paths, ["/api/history?n=50&summary=1"], "the opening ask is the default scope");
  rig.fire("histrole", "change", { target: { value: "qa" } });
  assert.deepEqual(rig.pairs, [["hist-role", "qa"]],
    "the Role pick stores under hist-role and nothing else");
  assert.equal(rig.paths[rig.paths.length - 1], "/api/history?n=50&role=qa&summary=1",
    "the refetch composes the picked role into the count shape, summary=1 riding");
});

test("the Search box stores the trimmed text and asks with it", async () => {
  const rig = historyPrefsScope();
  await rig.scope.fetchHistory();
  rig.fire("histgrep", "change", { target: { value: "  boom  " } });
  assert.deepEqual(rig.pairs, [["hist-grep", "boom"]],
    "the box's raw text never stores — the trimmed value does");
  assert.equal(rig.paths[rig.paths.length - 1], "/api/history?n=50&grep=boom&summary=1",
    "the ask carries the same trimmed text (an untrimmed store would ask grep=%20%20boom%20%20)");
});

test("the count picker remembers its branch: a count clears the window, a window never writes the count", async () => {
  const rig = historyPrefsScope();
  await rig.scope.fetchHistory();
  // The count branch: the picker's count stores under hist-n, and the window key clears.
  rig.fire("histcount", "change", { target: { value: "100" } });
  assert.deepEqual(rig.pairs, [["hist-n", "100"], ["hist-since", ""]],
    "the count branch stores hist-n then clears hist-since");
  assert.equal(rig.paths[rig.paths.length - 1], "/api/history?n=100&summary=1",
    "the count branch asks the picker's count");
  // The window branch: the trailing window stores under hist-since alone — a window key
  // never lands under hist-n, and a count never lands under hist-since.
  rig.fire("histcount", "change", { target: { value: "1h" } });
  assert.deepEqual(rig.pairs, [["hist-n", "100"], ["hist-since", ""], ["hist-since", "1h"]],
    "the window branch adds hist-since and no second hist-n write");
  assert.equal(rig.paths[rig.paths.length - 1], "/api/history?sinceMs=3600000&summary=1",
    "the window branch asks HIST_WINDOWS' 1h milliseconds — the window --since 1h asks for");
});

test("the mode toggle stores the Summary mode, repaints to the summary view, and never refetches", async () => {
  // The payload's rows and server summary: the Summary view paints only when the fetch
  // carried summary.roles over actual rows, and the row's own figures keep the table
  // view's paint distinguishable from the summary's.
  const detail = "added the widget tests";
  const rig = historyPrefsScope({
    rows: [{ ts: 1, time: "t", role: "clean", run: 9, result: "changed", durationMs: 46_000, usage: "", detail }],
    summary: {
      roles: [{ role: "clean", runs: 1, changes: 1, none: 0, refused: 0, problems: 0, tokens: 100, costUsd: 0, lastChangeTs: null }],
      total: { role: "total", runs: 1, changes: 1, none: 0, refused: 0, problems: 0, tokens: 100, costUsd: 0, lastChangeTs: null },
    },
  });
  await rig.scope.fetchHistory();
  assert.equal(rig.paths.length, 1, "the opening fetch asked once, summary riding it");
  assert.match(rig.el("histbody").innerHTML, /<th>When<\/th>/, "the opening paint is the table view");
  rig.fire("histsum", "click", { target: new rig.FakeElement({ dataset: { histsum: "summary" } }) });
  assert.deepEqual(rig.pairs, [["hist-mode", "summary"]],
    "the toggle stores the picked mode under hist-mode");
  // The repaint swaps the body to the Summary view: the histSummaryHtml test's header set
  // (the columns `tumwater history --summary` prints), and neither the table's own header
  // nor its row survives the swap.
  const body = rig.el("histbody").innerHTML;
  for (const h of ["Role", "Runs", "Merged", "None", "Cut off", "Refused", "Problems", "Tokens", "Cost", "Last change"]) {
    assert.match(body, new RegExp("<th[^>]*>" + h + "</th>"), "the Summary view's " + h + " header");
  }
  assert.doesNotMatch(body, /<th>When<\/th>/, "the table's own header is gone");
  assert.doesNotMatch(body, new RegExp(detail), "the table's row is gone with the table view");
  assert.equal(rig.paths.length, 1, "the toggle repaints only — the summary rode the fetch");
});
