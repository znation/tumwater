import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_REPORT_JS } from "../src/ui/gui/gui-client-report.js";
import { GUI_CLIENT_REPORT_VIEWS_JS } from "../src/ui/gui/gui-client-report-views.js";
import { GUI_CLIENT_REPORT_CHART_JS } from "../src/ui/gui/gui-client-report-chart.js";
import {
  clientRegion, ESC_LINE, iconStub, reportFormatStubs, identityMarkdown, errorPanelDiv,
  noopRecall, noopMarkActive, byId,
} from "./helpers/gui-client-scope.js";

// The Failures view's two change arms — the listeners windowView's wireClicks registers on the
// container beside the click arm: the Role picker's change (`role = select.value;
// store(o.roleKey, role); fetchView();`, the write side of the fail-role round trip, since
// syncRolePicker only persists its own fallback) and the quarantine Search box's change
// (`setQuarantineGrep(box.value); fetchView();`, the wiring that feeds the card's client-side
// grep). No test fired either: every view-scaffold rig injects addEventListener no-ops, and the
// release-arm test in test/gui-client-report.test.ts captures only the "failures" click handler.
// The setQuarantineGrep body is pinned by direct clientScope calls there; the change event's
// path into it — and the Role arm's persist-and-refetch — are this file's. Dropping
// store(o.roleKey, role) would leave the Role choice forgotten on every reload with the suite
// green; dropping `role = select.value` would refetch the team-wide endpoint after a scope
// change; dropping setQuarantineGrep's call would leave the Search box typing into a card that
// never filters. Expected values come from the view's own config (roleKey "fail-role",
// defaultDays 14) and reportEndpoint's documented URL shape (?days=, &role= appended when set).

interface StandInEl {
  dataset: Record<string, string>;
  innerHTML: string;
  addEventListener(type: string, fn: (ev: unknown) => void): void;
}

interface ChangeTarget {
  value: string;
}

const SERVED = {
  markdown: "# Failure digest\n\nbody text\n",
  quarantine: {
    warning: null,
    rows: [
      { position: 1, test: "test/A.test.ts", detail: "first seen 5d ago", bug: "" },
      { position: 2, test: "test/B.test.ts", detail: "first seen 1h ago", bug: "" },
    ],
  },
};

// Build the served view chain the release-arm test builds — ESC_LINE, the panel-build region,
// the chart, report and views blobs — with recording stand-ins, prime it with one fetchFailures(),
// and hand back the container's change handlers (wireClicks runs at module scope, so they are
// registered before the first fetch). fire() dispatches an event through both arms' selectors.
async function buildChangeRig(): Promise<{
  els: Record<string, StandInEl>;
  stores: [string, string][];
  urls: string[];
  roleTarget: ChangeTarget | null;
  grepTarget: ChangeTarget | null;
  changeHandlers: ((ev: unknown) => void)[];
  fire: () => void;
  flush: () => Promise<void>;
}> {
  const els: Record<string, StandInEl> = {};
  const changeHandlers: ((ev: unknown) => void)[] = [];
  for (const id of ["report", "failures", "usagebody", "failbody", "usagewindow", "failwindow", "usagerole", "failrole"]) {
    els[id] = {
      dataset: {}, innerHTML: "",
      addEventListener(type, fn) {
        if (type === "change" && id === "failures") changeHandlers.push(fn);
      },
    };
  }
  const stores: [string, string][] = [];
  const urls: string[] = [];
  // The two targets the change arms narrow to, nulled per test to stand for "some other change".
  const rigState: { role: ChangeTarget | null; grep: ChangeTarget | null } = {
    role: { value: "" }, grep: { value: "" },
  };
  const inject: Record<string, unknown> = {
    document: { getElementById: byId(els) },
    $: byId(els),
    markActive: noopMarkActive,
    recall: noopRecall,
    store: (key: string, value: string) => { stores.push([key, value]); },
    lastStatus: null,
    getJson: async (url: string) => { urls.push(url); return SERVED; },
    errorPanel: errorPanelDiv,
    clickClosest: (_ev: unknown, sel: string) => {
      if (sel === "select[data-role]") return rigState.role;
      if (sel === "input[data-action='quarantine-grep']") return rigState.grep;
      return null;
    },
    renderMarkdown: identityMarkdown,
    icon: iconStub,
    ...reportFormatStubs,
    workSplit: () => "",
    postAction: (_path: string, _body: unknown, pick: (d: unknown) => unknown) => pick({ message: "ok" }),
  };
  const keys = Object.keys(inject);
  const chain = [
    ESC_LINE, clientRegion("panel-build"),
    GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS,
  ].join("\n");
  const run = new Function(...keys, `${chain}\nreturn { fetchFailures };`) as
    (...args: unknown[]) => { fetchFailures(): Promise<void> };
  const { fetchFailures } = run(...keys.map((k) => inject[k]));
  await fetchFailures();
  // The change handlers call fetchView() without awaiting it, so let the served promise and the
  // repaint settle: bounded macrotask turns, enough for the microtask chain to drain.
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
  await flush();
  return {
    els, stores, urls, changeHandlers, flush,
    get roleTarget() { return rigState.role; },
    set roleTarget(v: ChangeTarget | null) { rigState.role = v; },
    get grepTarget() { return rigState.grep; },
    set grepTarget(v: ChangeTarget | null) { rigState.grep = v; },
    fire: () => { for (const fn of changeHandlers) fn({}); },
  };
}

test("the Role picker's change persists the chosen scope and refetches the scoped endpoint", async () => {
  const rig = await buildChangeRig();
  // wireClicks registers the Role arm first (the view configured a rolePickerId), then the
  // Search box arm; the Role arm answers only the select selector, the other null.
  assert.equal(rig.changeHandlers.length, 2, "the container holds the two change arms");
  rig.roleTarget = { value: "feature" };
  rig.grepTarget = null;
  rig.changeHandlers[0]!({});
  await rig.flush();
  assert.deepEqual(rig.stores, [["fail-role", "feature"]], "the choice persists under the view's roleKey");
  assert.deepEqual(
    rig.urls,
    ["/api/failures?days=14", "/api/failures?days=14&role=feature"],
    "the refetch carries the new scope through reportEndpoint's &role= append",
  );
  assert.ok(rig.els.failbody!.innerHTML.includes("body text"), "the refetched digest repaints");
});

test("an empty Role choice persists the team-wide scope and the endpoint drops the role", async () => {
  const rig = await buildChangeRig();
  rig.roleTarget = { value: "" };
  rig.grepTarget = null;
  rig.changeHandlers[0]!({});
  await rig.flush();
  assert.deepEqual(rig.stores, [["fail-role", ""]], "the empty scope still persists — reload stays team-wide");
  assert.deepEqual(
    rig.urls,
    ["/api/failures?days=14", "/api/failures?days=14"],
    "reportEndpoint appends no &role= for the empty scope",
  );
});

test("a change that is neither the Role select nor the Search box records nothing", async () => {
  const rig = await buildChangeRig();
  rig.roleTarget = null;
  rig.grepTarget = null;
  rig.fire();
  await rig.flush();
  assert.deepEqual(rig.stores, [], "no arm stores on a change it does not narrow to");
  assert.deepEqual(rig.urls, ["/api/failures?days=14"], "no arm refetches either");
});

test("the Search box's change trims the grep and repaints the filtered quarantine card", async () => {
  const rig = await buildChangeRig();
  rig.roleTarget = null;
  rig.grepTarget = { value: "  test/A  " };
  rig.changeHandlers[1]!({});
  await rig.flush();
  assert.deepEqual(rig.stores, [], "the grep arm is client-side: it stores nothing");
  assert.deepEqual(
    rig.urls,
    ["/api/failures?days=14", "/api/failures?days=14"],
    "the arm refetches, so the card repaints from the fresh render",
  );
  const html = rig.els.failbody!.innerHTML;
  assert.ok(html.includes("test/A.test.ts"), "the matching row paints");
  assert.equal(html.includes("test/B.test.ts"), false, "the non-matching row is filtered out");
  assert.ok(
    html.includes("value='test/A'"),
    "the repainted Search box carries the trimmed grep the wiring stored",
  );
});
