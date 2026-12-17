// The dashboard's viewnav tab re-click listener joined to the calls it drives: the boot
// blob's `$("viewnav").addEventListener("click", …)` statement — the
// clickClosest(ev, "a.tab") lookup, the `a && a.getAttribute("href") === location.hash`
// guard, and the ev.preventDefault() + switchView(location.hash.slice(1)) pair. No test
// pinned this listener at all — a test/ grep for "viewnav" and "a.tab" found no file before
// this one — and what it owns is silent to lose: a same-hash anchor fires no hashchange, so
// without the listener the open tab's refetch never happens, and dropping the href comparison
// dead-ends every other tab with every suite green. This file extracts the statement from
// GUI_CLIENT_BOOT_JS the way test/gui-client-backlog-file-payload.test.ts extracts
// UNCOMMITTED_TAIL, runs it over ESC_LINE plus the click-delegate region (the real
// clickClosest) in one function scope with a $ stand-in that captures the nav's click handler
// and location/switchView/Element injections, and fires synthetic clicks. Every assertion
// reads the rig's own captured log or a fire's preventDefault count, never a value recomputed
// through the code under test.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";

/** The statement's opener — unique in the blob because `viewnav` occurs exactly once — and
 * its anchor: the unique body line `const a = clickClosest(ev, "a.tab");` (`a.tab` occurs
 * exactly once). The match extends back from the anchor to the opener immediately preceding
 * it and forward to the statement's own close, the first `\n  });`, which neither body line
 * imitates (both sit at four-space indentation). */
const VIEWNAV_OPENER = '$("viewnav").addEventListener("click", (ev) => {';
const VIEWNAV_ANCHOR = 'const a = clickClosest(ev, "a.tab");';
const VIEWNAV_CLOSE = "\n  });";

/** Extract the viewnav statement from the served blob, asserting each step: a rename or
 * reformat that loses the opener or the anchor reddens the rig at import, the way clientRegion
 * throws on a missing region, before any handler fires. */
function viewnavStatement(): string {
  const openerCount = GUI_CLIENT_BOOT_JS.split(VIEWNAV_OPENER).length - 1;
  assert.equal(openerCount, 1, `the boot blob's viewnav opener occurs ${openerCount} times, not once`);
  const anchorCount = GUI_CLIENT_BOOT_JS.split(VIEWNAV_ANCHOR).length - 1;
  assert.equal(anchorCount, 1, `the boot blob's viewnav anchor occurs ${anchorCount} times, not once`);
  const at = GUI_CLIENT_BOOT_JS.indexOf(VIEWNAV_ANCHOR);
  const open = GUI_CLIENT_BOOT_JS.lastIndexOf(VIEWNAV_OPENER, at);
  assert.notEqual(open, -1, "no viewnav opener precedes the anchor in the boot blob");
  const close = GUI_CLIENT_BOOT_JS.indexOf(VIEWNAV_CLOSE, at + VIEWNAV_ANCHOR.length);
  assert.notEqual(close, -1, "no viewnav close follows the anchor in the boot blob");
  const statement = GUI_CLIENT_BOOT_JS.slice(open, close + VIEWNAV_CLOSE.length);
  assert.ok(statement.length > 0 && statement.includes(VIEWNAV_ANCHOR),
    "the extracted statement is non-empty and carries its anchor");
  return statement;
}

const VIEWNAV_CLICK = viewnavStatement();

/** The rig's Element stand-in: the click-delegate region's clickClosest checks
 * `ev.target instanceof Element`, so synthetic targets must be instances of this class for the
 * narrowing to run. */
class ElementStub {}

/** A synthetic click target whose closest answers the test's selector→answer map and null for
 * everything else — an Element instance, so clickClosest's instanceof guard lets the narrowing
 * through to closest. */
function targetWith(answers: Record<string, unknown>): ElementStub {
  const target = new ElementStub();
  Object.assign(target, { closest: (sel: string) => answers[sel] ?? null });
  return target;
}

/** An anchor stub: getAttribute answers its href for "href" and null for any other name. */
function anchorStub(href: string): { getAttribute: (name: string) => string | null } {
  return { getAttribute: (name: string) => (name === "href" ? href : null) };
}

interface ViewnavRig {
  handler: (ev: { target: unknown; preventDefault: () => void }) => void;
  location: { hash: string };
  switchViewLog: string[];
}

/** Build the rig: ESC_LINE, the click-delegate region (the real clickClosest) and the
 * extracted statement in one function scope, with a $ stand-in whose per-id element record
 * captures the handler by id and type, a seedable location whose hash the statement reads
 * twice — the guard's comparison and switchView's argument — a switchView recorder, and the
 * rig's Element stub. The build asserts it captured exactly one handler, under "click", for
 * "viewnav" — the statements' own id and event type — so the rig runs exactly the extracted
 * statement and no other listener of the blob. */
function viewnavRig(hash: string): ViewnavRig {
  const captured: Array<{ id: string; type: string; fn: (ev: unknown) => void }> = [];
  const $ = (id: string) => ({
    addEventListener: (type: string, fn: (ev: unknown) => void) => { captured.push({ id, type, fn }); },
  });
  const location = { hash };
  const switchViewLog: string[] = [];
  const switchView = (v: string) => { switchViewLog.push(v); };
  const code = [ESC_LINE, clientRegion("click-delegate"), VIEWNAV_CLICK].join("\n");
  const run = new Function("$", "location", "switchView", "Element", code) as
    (...args: unknown[]) => void;
  run($, location, switchView, ElementStub);
  assert.equal(captured.length, 1, "the build runs exactly the extracted viewnav statement");
  assert.deepEqual(captured.map((h) => [h.id, h.type]), [["viewnav", "click"]],
    "the captured handler is the nav's click listener");
  const [nav] = captured;
  assert.ok(nav, "the nav click handler stands");
  return { handler: nav.fn, location, switchViewLog };
}

/** Fire the captured handler with a synthetic click — { target, preventDefault }, everything
 * else the handler reads off the event — and report how many times preventDefault ran. */
function fireClick(handler: ViewnavRig["handler"], target: unknown): number {
  let prevented = 0;
  handler({ target, preventDefault: () => { prevented += 1; } });
  return prevented;
}

test("Re-clicking the open tab preventDefaults and refetches that view", () => {
  const rig = viewnavRig("#settings");
  // The anchor's href answers the location's own hash: the re-click half of the blob's
  // "re-clicking the open tab refetches its data" comment — a same-hash anchor fires no
  // hashchange, so this listener is the only thing that can call switchView.
  const target = targetWith({ "a.tab": anchorStub("#settings") });
  assert.equal(fireClick(rig.handler, target), 1, "the re-click preventDefaults the navigation");
  assert.deepEqual(rig.switchViewLog, ["settings"],
    "switchView recorded exactly once with the hash minus its leading #");
});

test("A click on a different tab passes through to the browser", () => {
  const rig = viewnavRig("#history");
  // The href differs from the hash: no preventDefault and no switchView — the browser
  // navigates, hashchange fires, and route() (pinned by test/gui-client-boot.test.ts's
  // view-routing run) does the switch; the listener's guard keeps it off that path.
  const target = targetWith({ "a.tab": anchorStub("#team") });
  assert.equal(fireClick(rig.handler, target), 0, "a different tab's click prevents nothing");
  assert.deepEqual(rig.switchViewLog, [], "switchView is never reached for a different tab");
});

test("A nav click that merges no tab anchor is inert", () => {
  const rig = viewnavRig("#settings");
  // A click on the nav's own padding or a non-anchor child: closest answers null, so the
  // `a &&` guard holds — no preventDefault, no switchView, and no throw (with the guard
  // dropped, a.getAttribute would throw on null and redden this arm).
  const target = targetWith({});
  assert.equal(fireClick(rig.handler, target), 0, "an anchor-less click prevents nothing");
  assert.deepEqual(rig.switchViewLog, [], "switchView is never reached without an anchor");
});

test("A non-Element target is a no-op through clickClosest's guard", () => {
  const rig = viewnavRig("#settings");
  // A plain object is not an Element instance: the click-delegate region's instanceof guard
  // answers null before closest is ever read, so the handler is a no-op and does not throw.
  // The object's closest would answer a hash-matching anchor should the guard ever be dropped,
  // reddening the pins below.
  const notElement = { closest: () => anchorStub("#settings") };
  assert.equal(fireClick(rig.handler, notElement), 0, "a non-Element target prevents nothing");
  assert.deepEqual(rig.switchViewLog, [], "a non-Element target reaches neither anchor nor switchView");
});
