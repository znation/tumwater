// The Usage view's 60-second fetch throttle — GUI_CLIENT_REPORT_VIEWS_JS's windowView factory
// `fetchView(throttled)` gate pair: the `if (throttled && Date.now() - fetchedAt < 60000)
// return;` guard and the `fetchedAt = Date.now();` stamp that runs before the quarantine disarm,
// the panel rebuild and the awaited endpoint GET. No test fired the gate's window: the only
// fetchReport(true) call in test/ is gui-client-report.test.ts's quarantine arm, which fires on
// the real clock milliseconds after a first fetch and pins only that the suppressed refetch
// returns before any rebuild. Moving the stamp above the gate self-suppresses every event-driven
// refetch (the Usage panel goes stale forever on events), and widening, narrowing or
// de-strictening the window each left the suite green. This file joins the served report-view
// chain to the throttle behavior it implements: one new Function scope whose keys are the
// quarantine rig's stand-ins plus a fake-clock Date parameter (the team-refresh rig's shadowing
// pattern — the chain's only Date reads are the gate and the stamp), fired across the fresh-boot
// first call, the in-window suppression, the strict +60000 boundary, the unforced bypass and the
// stamp anchoring. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_REPORT_JS } from "../src/ui/gui/gui-client-report.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";
import { GUI_CLIENT_REPORT_CHART_JS } from "../src/ui/gui/gui-client-report-chart.js";
import { clientRegion, ESC_LINE, iconStub, reportFormatStubs, identityMarkdown, errorPanelDiv, noopRecall, noopStore, noopMarkActive, byId } from "./helpers/gui-client-scope.js";

/** The epoch-scale clock the fresh scopes start on: `let fetchedAt = 0`'s zero start means the
 * first call passes the window at any epoch-scale value, so a window never fakes itself. */
const EPOCH = 1_700_000_000_000;

/** The one ask the default toolbar makes: noopRecall answers null, so the persisted day window
 * is off-menu and the view's defaultDays 14 stands, with no since window and no role scope. */
const ASK = "/api/report?days=14";

interface ThrottleRig {
  fetchReport(throttled?: boolean): Promise<void>;
  asks: string[];
  usageBody(): string;
  setClock(value: number): void;
}

/** Builds the rig: the served report-view chain — the report test's quarantine rig's chain — in
 * one new Function scope whose keys are the quarantine test's inject set plus a "Date"
 * parameter: a fake clock `{ now: () => clock }` over a mutable clock the arm advances by hand,
 * shadowing the global exactly the way test/gui-client-team-refresh.test.ts shadows Date. The
 * chain's only Date reads are the gate and the stamp, so the shadow reaches exactly the
 * 60-second contract. getJson records each ask's path and serves a { markdown } document whose
 * text tags the clock at fetch time, so a re-render repaints the Usage body with a visibly
 * different mark — a suppressed call that repaints nothing leaves the body byte-identical. */
function buildRig(): ThrottleRig {
  let clock = EPOCH;
  const asks: string[] = [];
  const els: Record<string, { dataset: Record<string, string>; innerHTML: string; addEventListener(_type: string, _fn: (ev: unknown) => void): void }> = {};
  for (const id of ["report", "failures", "usagebody", "failbody", "usagewindow", "failwindow", "usagerole", "failrole"]) {
    els[id] = { dataset: {}, innerHTML: "", addEventListener(_type, _fn) {} };
  }
  const inject = {
    document: { getElementById: byId(els) },
    $: byId(els),
    markActive: noopMarkActive,
    recall: noopRecall,
    store: noopStore,
    lastStatus: null,
    getJson: async (url: string) => { asks.push(url); return { markdown: "# usage " + clock }; },
    errorPanel: errorPanelDiv,
    clickClosest: (): null => null,
    renderMarkdown: identityMarkdown,
    icon: iconStub,
    ...reportFormatStubs,
    workSplit: () => "",
    postAction: (): void => {},
    Date: { now: () => clock },
  };
  const keys = Object.keys(inject);
  const run = new Function(...keys, `${[ESC_LINE, clientRegion("panel-build"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS].join("\n")}\nreturn { fetchReport };`) as (...args: unknown[]) => { fetchReport(throttled?: boolean): Promise<void> };
  const { fetchReport } = run(...keys.map((k) => inject[k as keyof typeof inject]));
  return { fetchReport, asks, usageBody: () => els["usagebody"]!.innerHTML, setClock: (value) => { clock = value; } };
}

test("a fresh scope's first throttled fetchReport(true) call fetches", async () => {
  const rig = buildRig();
  await rig.fetchReport(true);
  assert.deepEqual(rig.asks, [ASK], "the fresh-boot first throttled call records exactly one ask");
  assert.equal(rig.usageBody(), "<article class='card md'># usage " + EPOCH + "</article>", "the gate passed, so the awaited GET rendered into the Usage body");
});

test("the in-window throttled call is suppressed with the fetch path's side effects unreached", async () => {
  const rig = buildRig();
  await rig.fetchReport(true);
  const painted = rig.usageBody();
  assert.deepEqual(rig.asks, [ASK]);
  rig.setClock(EPOCH + 59_999);
  await rig.fetchReport(true);
  assert.deepEqual(rig.asks, [ASK], "the in-window call records no ask");
  assert.equal(rig.usageBody(), painted, "the body is byte-identical: no Loading… repaint, no re-render past the gate");
});

test("the window is strict: the throttled call at exactly +60000 fetches", async () => {
  const rig = buildRig();
  await rig.fetchReport(true);
  rig.setClock(EPOCH + 60_000);
  await rig.fetchReport(true);
  assert.deepEqual(rig.asks, [ASK, ASK], "the boundary call passes the strict less-than and fetches");
});

test("the unforced term short-circuits the gate and stamps regardless", async () => {
  const rig = buildRig();
  await rig.fetchReport();
  rig.setClock(EPOCH + 1);
  await rig.fetchReport();
  assert.deepEqual(rig.asks, [ASK, ASK], "the unforced pair fetches back-to-back — the user's picker and Refresh path");
  rig.setClock(EPOCH + 2);
  await rig.fetchReport(true);
  assert.deepEqual(rig.asks, [ASK, ASK], "the unforced pair armed the window: the throttled call at +2 suppresses");
});

test("suppression does not re-stamp: the window stays anchored at the last real fetch", async () => {
  const rig = buildRig();
  // The arm's sequence — base (fetch), base+59999 (suppress), base+60001 (fetch) — records two
  // asks: the suppressed call records nothing, and the third call's fetch is the anchor check.
  // Stamping inside the suppress return would slide the window to base+59999 and suppress the
  // third call too, leaving one ask.
  await rig.fetchReport(true);
  rig.setClock(EPOCH + 59_999);
  await rig.fetchReport(true);
  rig.setClock(EPOCH + 60_001);
  await rig.fetchReport(true);
  assert.deepEqual(rig.asks, [ASK, ASK], "the suppressed call does not re-stamp: the window stays anchored at the base fetch");
});
