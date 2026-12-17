// The dashboard's event-refetch dispatch seam — GUI_CLIENT_BOOT_JS's
// `function onNewEvents()` statement: the unforced `refreshToday(false)` and
// `loadRoleRuns(false)` calls every new event fires, the `activeView ===
// "history"` and `activeView === "usage"` guard arms that add the forced
// `fetchHistory(true)` and `fetchReport(true)` refetches between them, in
// that order. No test fired the body — the refresh seam test stubs it as a
// recorder and pins only its call site, the tail file's mentions are
// comments, and switchView's pins record the view-routing region's refetch
// without arguments — so dropping a call left a panel stale after new
// events, flipping a force/throttled flag handed the callee the wrong gate,
// and breaking a view guard refetched the wrong view's source, with every
// suite green. This file joins the statement to the refetches it drives the
// way test/gui-client-boot-refresh.test.ts lifts the refresh statement: it
// extracts the statement out of the boot blob, rebuilds it in a new Function
// scope that declares the blob's activeView let seeded per firing and
// injects the four refetch recorders, and fires over the Team, History,
// Usage and Failures views — pinning the unforced pair every event fires,
// the forced history and report refetches behind their exact view guards,
// the call order, and the statement as the blob's pure synchronous fan-out
// that fetches nothing itself. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";

/** The onNewEvents statement — the boot blob's one `function onNewEvents() {`,
 * extracted anchored on that unique opener and closing non-greedily at the
 * first `\n  }` (every line inside the body is indented four spaces, so the
 * match lands on the statement's own close). A rename or reformat that
 * loses the match leaves this empty and the rig's assert reddens the way
 * clientRegion throws on a missing region. */
const NEW_EVENTS =
  (/function onNewEvents\(\) \{[\s\S]*?\n  \}/.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The four refetch callees the statement dispatches to, in the new Function
 * parameter order: refreshToday, fetchHistory, fetchReport, loadRoleRuns. */
const RECORDER_NAMES = [
  "refreshToday", "fetchHistory", "fetchReport", "loadRoleRuns",
] as const;

/** One recorded refetch: the callee's name and the flag it was called with. */
type Call = [string, boolean];

/** The identifiers the statement may name: the keywords and boolean literals
 * it uses, its own definition name, the seeded view let, and the four
 * recorder parameters — arm 4 reddens on any other identifier it grows. */
const ALLOWED_NAMES = new Set<string>([
  "function", "if", "true", "false", "onNewEvents", "activeView",
  ...RECORDER_NAMES,
]);

/** Builds the firing rig: the extracted statement alone in one new Function
 * scope below `let activeView = <seed>` — declared there because the seed is
 * fixed per firing — with the statement's four called names as parameters,
 * each a recorder pushing [name, flag] into one shared call log. The
 * recorders return undefined and the statement holds no await, so firing
 * completes synchronously. */
function buildRig(view: string): { fire: () => void; calls: Call[] } {
  assert.ok(NEW_EVENTS.length > 0, "no onNewEvents statement found in GUI_CLIENT_BOOT_JS");
  const calls: Call[] = [];
  const recorders = RECORDER_NAMES.map((name) => (flag: boolean) => {
    calls.push([name, flag]);
  });
  const body = `
let activeView = "${view}";
${NEW_EVENTS}
return onNewEvents;`;
  const run = new Function(...RECORDER_NAMES, body) as (
    ...args: Array<(flag: boolean) => void>
  ) => () => void;
  const fire = run(...recorders);
  return { fire, calls };
}

test("the Team view's event refetch is the unforced pair, in order", () => {
  for (const view of ["team", "failures"]) {
    const rig = buildRig(view);
    rig.fire();
    assert.deepEqual(rig.calls, [
      ["refreshToday", false],
      ["loadRoleRuns", false],
    ], `the ${view} view fires the unforced pair only`);
  }
});

test("the History view adds the forced history refetch between the pair", () => {
  const rig = buildRig("history");
  rig.fire();
  assert.deepEqual(rig.calls, [
    ["refreshToday", false],
    ["fetchHistory", true],
    ["loadRoleRuns", false],
  ]);
});

test("the Usage view adds the forced report refetch between the pair", () => {
  const rig = buildRig("usage");
  rig.fire();
  assert.deepEqual(rig.calls, [
    ["refreshToday", false],
    ["fetchReport", true],
    ["loadRoleRuns", false],
  ]);
});

test("the dispatcher is a pure synchronous fan-out that fetches nothing itself", () => {
  assert.ok(NEW_EVENTS.length > 0, "no onNewEvents statement found in GUI_CLIENT_BOOT_JS");
  assert.ok(!NEW_EVENTS.includes("await"), "the dispatcher must await nothing");
  assert.ok(!NEW_EVENTS.includes("getJson"), "the dispatcher must fetch nothing itself");
  const ids: string[] = NEW_EVENTS.replace(/"[^"]*"/g, "").match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  for (const id of ids) {
    assert.ok(ALLOWED_NAMES.has(id), `the dispatcher names no identifier beyond its seam: ${id}`);
  }
  for (const name of [...RECORDER_NAMES, "activeView"]) {
    assert.ok(ids.includes(name), `the dispatcher must reach ${name}`);
  }
  assert.equal(
    (GUI_CLIENT_BOOT_JS.match(/function onNewEvents/g) ?? []).length,
    1,
    "the blob holds exactly one onNewEvents definition",
  );
});
