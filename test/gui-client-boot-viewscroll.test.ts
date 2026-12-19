// The team band's "Open Health check" control round-trip: runAct's view branch
// (src/ui/gui/gui-client-run-act.ts — `pendingDoctorScroll = true` for arg "settings",
// `location.hash = arg` for every arg) and switchView's consumption arm
// (src/ui/gui/gui-client-boot.ts — `pendingDoctorScroll && v === "settings" &&
// $("doctorcard")`: reset the flag, one scrollIntoView({behavior:"smooth",
// block:"start"}) on #doctorcard). The delegation entry pinned the four plain-delegation
// branches and scoped this one out: a run-act-only rig cannot observe the flag, because
// clientScope binds injected keys as parameters and the assignment rebinds the parameter
// unobservably. This rig answers that by injecting no flag at all: the view-routing and
// run-act regions load into one clientScope, so the view-routing region's own
// `let pendingDoctorScroll` is shared state runAct assigns and switchView reads. The
// regions' top-level declarations are disjoint (view-routing: VIEWS, pendingDoctorScroll,
// switchView, routed, route; run-act: ten function declarations plus the ENTRY_GONE_TOAST
// string const), and the run-act region's only load-time statement is that string const,
// so evaluating the combined scope calls no un-injected name. Four arms: the health-check
// round-trip, the consumed-once flag reset, the other-views arm (the flag is set only for
// arg "settings"), and the plain-settings arm (only the band control sets the flag).
// Test-only; one new file, no src and no shared-helper edit.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";

// The six view sections and six tabs switchView toggles, plus #doctorcard — the Settings
// view's Health card, the one element the consumption arm scrolls into view.
const SECTION_IDS = ["team-view", "history", "report", "failures", "pending", "settings-view"];
const TAB_IDS = ["tab-team", "tab-history", "tab-usage", "tab-failures", "tab-pending", "tab-settings"];
// The seven fetchers switchView fires for the settings view, in the source's order.
const SETTINGS_FETCHERS = [
  "fetchSettings", "fetchDoctor", "fetchSalvage", "fetchRetirable",
  "fetchBrief", "fetchPrinciples", "fetchIssues",
];

/** A fake DOM element good enough for switchView: hidden, classList, and the aria
 * attributes the tab toggling drives, each change recorded for the assertions
 * (test/gui-client-boot.test.ts's pattern). */
function fakeEl(log: string[], tag: string) {
  let hidden = true;
  return {
    get hidden() { return hidden; },
    set hidden(v: boolean) { hidden = v; log.push(`${tag} hidden=${v}`); },
    classList: { toggle(cls: string, on: boolean) { log.push(`${tag} ${cls}${on ? "+" : "-"}`); } },
    setAttribute(k: string, v: string) { log.push(`${tag} ${k}=${v}`); },
    removeAttribute(k: string) { log.push(`${tag} -${k}`); },
  };
}

/** One rig over both regions: $ answers the pre-built sections, tabs and doctorcard by id,
 * `location` mimics the browser's hash stand-in — runAct's `location.hash = arg`
 * stores the "#"-prefixed form and route() reads it back through `.slice(1)` — and
 * every fetcher
 * switchView can fire records its name. The scroll log holds each scrollIntoView options
 * object the doctorcard receives. */
function viewScrollRig() {
  const log: string[] = [];
  const calls: string[] = [];
  const scrollLog: Array<Record<string, string>> = [];
  const els: Record<string, ReturnType<typeof fakeEl>> = {};
  for (const id of [...SECTION_IDS, ...TAB_IDS]) els[id] = fakeEl(log, id);
  const doctorcard = { scrollIntoView(opts: Record<string, string>) { scrollLog.push(opts); } };
  const rec = (name: string) => () => { calls.push(name); };
  // The browser's location.hash contract: assigning a bare view name stores it with a
  // leading "#", and route() slices that prefix off. A bare-string stand-in would hand
  // route() "ettings" and redden every arm's view assert.
  let rawHash = "";
  const location = {
    get hash() { return rawHash; },
    set hash(v: string) { rawHash = v === "" ? "" : "#" + v; },
  };
  const scope = clientScope<{
    runAct(act: string, arg: string): void;
    switchView(v: string): void;
    route(): void;
  }>(
    ["view-routing", "run-act"], ["runAct", "switchView", "route"],
    {
      $: (id: string) => (id === "doctorcard" ? doctorcard : els[id]),
      location,
      openRoleId: () => null,
      lastStatus: null,
      renderTeam: rec("renderTeam"),
      fetchHistory: rec("fetchHistory"),
      fetchReport: rec("fetchReport"),
      fetchFailures: rec("fetchFailures"),
      fetchPending: rec("fetchPending"),
      fetchSettings: rec("fetchSettings"),
      fetchDoctor: rec("fetchDoctor"),
      fetchSalvage: rec("fetchSalvage"),
      fetchRetirable: rec("fetchRetirable"),
      fetchBrief: rec("fetchBrief"),
      fetchPrinciples: rec("fetchPrinciples"),
      fetchIssues: rec("fetchIssues"),
    },
  );
  return { scope, log, calls, scrollLog, location };
}

test("boot-viewscroll: the band control's view act navigates to settings and route() scrolls #doctorcard once", () => {
  const rig = viewScrollRig();
  // The control's fire: the view branch sets the flag (arg "settings") and writes the hash.
  rig.scope.runAct("view", "settings");
  assert.equal(rig.location.hash, "#settings");
  // The hashchange the real page receives: route() dispatches the fragment to switchView,
  // which shows the Settings pane and scrolls the card — the flag is consumed here.
  rig.scope.route();
  assert.equal(rig.log.filter((l) => l.startsWith("settings-view ")).join("|"), "settings-view hidden=false");
  assert.equal(
    rig.log.filter((l) => l.startsWith("tab-settings ")).join("|"),
    "tab-settings active+|tab-settings aria-current=page",
  );
  // Each of the seven settings fetchers ran exactly once, and no other view's did.
  assert.deepStrictEqual(rig.calls, SETTINGS_FETCHERS);
  // Exactly one scroll, with the body's own options object.
  assert.deepStrictEqual(rig.scrollLog, [{ behavior: "smooth", block: "start" }]);
});

test("boot-viewscroll: a second settings route records no further scroll — the flag is consumed once", () => {
  const rig = viewScrollRig();
  rig.scope.runAct("view", "settings");
  rig.scope.route();
  assert.strictEqual(rig.scrollLog.length, 1);
  // The same fragment again: the pane refetches, but the flag's reset means the page
  // never moves a second time — a normal Settings visit must not scroll.
  rig.scope.route();
  assert.deepStrictEqual(rig.scrollLog, [{ behavior: "smooth", block: "start" }]);
});

test("boot-viewscroll: a view act for another arg sets no flag and route() scrolls nowhere", () => {
  const rig = viewScrollRig();
  rig.scope.runAct("view", "history");
  assert.equal(rig.location.hash, "#history");
  rig.scope.route();
  assert.deepStrictEqual(rig.calls, ["fetchHistory"]);
  assert.deepStrictEqual(rig.scrollLog, []);
});

test("boot-viewscroll: switchView('settings') with no band control behind it records no scroll", () => {
  const rig = viewScrollRig();
  // No runAct("view", "settings") fired: the flag stays false, so the plain tab visit
  // shows and refetches the pane without moving the page.
  rig.scope.switchView("settings");
  assert.deepStrictEqual(rig.calls, SETTINGS_FETCHERS);
  assert.deepStrictEqual(rig.scrollLog, []);
});
