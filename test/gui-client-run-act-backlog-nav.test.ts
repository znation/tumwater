// The three dashboard controls that route the operator to the Backlog card share one
// run-act branch (src/ui/gui/gui-client-run-act.ts — `if (act === "questions" || act ===
// "queued" || act === "backlog")`): the questions banner's Answer button, the refused
// banner's Open backlog action, and the Backlog stat tile; the queued act is the
// dispatcher-side sibling of questions. The branch has three halves — navigate to the
// team view, switch the card (landing the named row for a backlog arg), scroll
// #backlogcard into view once — and the existing pins cover only the middle: the boot
// refused-banner test injects activeView "team" (so the `location.hash = "team"` line
// never runs) and a recording-less `$` stub (so neither the scroll target nor its
// options is observed), and no test fires the questions or queued acts. This rig records
// all three halves: the location stand-in's "#team" read, the setBacklogTab/toggleEntry
// call log (one shared log, so the backlog arm's tab-then-entry order is observable),
// and the backlogcard stand-in's scrollIntoView options. Five arms, each firing runAct
// on a fresh rig: questions and queued from a non-team view, the backlog act with a
// file:index arg, the backlog act without an arg (the stat tile's shape), and the
// team-view arm (no hash write). Test-only; one new file, no src and no shared-helper
// edit.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";
import type { RunActFns } from "./helpers/gui-run-act-scope.js";

// The one scroll options object the branch passes, as the acceptance criteria pin it.
const SMOOTH_START = { behavior: "smooth", block: "start" };

/** One rig per arm: the run-act region over five injections — activeView (the arm's
 * value), the setBacklogTab and toggleEntry recorders sharing one call log, `$` answering
 * "backlogcard" with a stand-in whose scrollIntoView pushes its options onto a scroll log
 * (a foreign id gets a recording-less stub, so a wrong scroll target reddens the log
 * rather than passing on a count), and the location stand-in with the boot-viewscroll
 * file's getter/setter shape — assigning a bare view name stores it as "#" + the name and
 * reading returns the stored string, so the assert sees the browser's "#team" rather than
 * a bare "team". The region's only load-time statement is the ENTRY_GONE_TOAST string
 * const — its remaining top-level entries are function declarations — so evaluating the
 * scope calls no un-injected name, and entryRef is the region's own real code: the
 * "bugs:1" parse is the served code, not an injected stand-in. */
function navRig(activeView: string): {
  scope: RunActFns;
  calls: string[];
  scrollLog: Array<Record<string, string>>;
  location: { hash: string };
} {
  const calls: string[] = [];
  const scrollLog: Array<Record<string, string>> = [];
  const backlogcard = { scrollIntoView(opts: Record<string, string>) { scrollLog.push(opts); } };
  let rawHash = "";
  const location = {
    get hash() { return rawHash; },
    set hash(v: string) { rawHash = v === "" ? "" : "#" + v; },
  };
  const scope = clientScope<RunActFns>(["run-act"], ["runAct"], {
    activeView,
    setBacklogTab: (t: string) => { calls.push("tab " + t); },
    toggleEntry: (f: string, i: number) => { calls.push("entry " + f + ":" + i); },
    $: (id: string) => (id === "backlogcard" ? backlogcard : { scrollIntoView: () => {} }),
    location,
  });
  return { scope, calls, scrollLog, location };
}

test("run-act backlog-nav: the questions act navigates to the team view, switches the card and scrolls #backlogcard once", () => {
  const rig = navRig("history");
  rig.scope.runAct("questions", "");
  // The navigation line ran (a non-team view wrote the hash), the card switched on its own
  // act name, no row was landed, and the card scrolled exactly once with the body's options.
  assert.equal(rig.location.hash, "#team");
  assert.deepStrictEqual(rig.calls, ["tab questions"]);
  assert.deepStrictEqual(rig.scrollLog, [SMOOTH_START]);
});

test("run-act backlog-nav: the queued act mirrors the questions act", () => {
  const rig = navRig("history");
  rig.scope.runAct("queued", "");
  assert.equal(rig.location.hash, "#team");
  assert.deepStrictEqual(rig.calls, ["tab queued"]);
  assert.deepStrictEqual(rig.scrollLog, [SMOOTH_START]);
});

test("run-act backlog-nav: the backlog act with a file:index arg navigates, switches to that file's tab and lands the row", () => {
  const rig = navRig("history");
  rig.scope.runAct("backlog", "bugs:1");
  assert.equal(rig.location.hash, "#team");
  // One shared log, in call order: the tab switched to the arg's file first, then the row
  // landed — toggleEntry received ("bugs", 1), the region's own entryRef parse of "bugs:1".
  assert.deepStrictEqual(rig.calls, ["tab bugs", "entry bugs:1"]);
  assert.deepStrictEqual(rig.scrollLog, [SMOOTH_START]);
});

test("run-act backlog-nav: the backlog act without an arg navigates and scrolls without touching the card's tab", () => {
  const rig = navRig("history");
  // The Backlog stat tile's shape: no arg, so no tab switch and no row landing — the card
  // keeps its current tab and the page simply moves to it.
  rig.scope.runAct("backlog", "");
  assert.equal(rig.location.hash, "#team");
  assert.deepStrictEqual(rig.calls, []);
  assert.deepStrictEqual(rig.scrollLog, [SMOOTH_START]);
});

test("run-act backlog-nav: the team-view arm never writes the hash", () => {
  const rig = navRig("team");
  rig.scope.runAct("questions", "");
  // Already on the team view: the navigation line is guarded off, the stand-in stays empty.
  assert.equal(rig.location.hash, "");
  assert.deepStrictEqual(rig.calls, ["tab questions"]);
  assert.deepStrictEqual(rig.scrollLog, [SMOOTH_START]);
});
