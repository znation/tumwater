// The Roles card's whole row surface's one owner — the `$("rolerows")` click listener in
// src/ui/gui/gui-client-roles.ts's unregioned band between roles-table:end and
// card-actions:start — fired for the first time: a test/ grep for rolerows finds only an id
// list and the boot-dispatcher rig's stand-in map, `tr[data-role]` finds zero lines, and no
// source-text regex pins the listener, so dropping the listener, dropping either arm,
// dropping the `Number(` (the ask carries the string "3"), replacing the undefined guard
// with a bare Number (a row's control button posts inSeconds NaN instead of opening the
// chooser), dropping the early return (a row's control button also toggles the drawer), or
// hoisting the preventDefault out of the button branch ships green while the page's row
// surface deadens or misfires. The whole GUI_CLIENT_ROLES_JS blob runs in one Function with
// the recording stand-ins its load-time statements and the fired paths reach — $ (an el(id)
// map registering listeners by "id:type", carrying no parentElement, so the Abort-all IIFE
// short-circuits before document), recall (null, unseeded), store, rerender, onClick,
// clickClosest (answers a per-arm stands map keyed by selector, recording each selector
// consulted), toggleRole (recording its role argument) and postAction (recording
// [path, body], not invoking the answer-back callback). rowAction is NOT injected: the blob
// declares it as a function declaration, which shadows an injected parameter of the same
// name — the real rowAction runs and postAction is the recording seam for its asks. Four
// arms fire the captured ("rolerows", "click") listener through a fake ev carrying a
// preventDefault recorder: the control button's dataset handoff and stop, the row's drawer
// toggle, data-for absent to undefined, and the neither-selector silence.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_ROLES_JS } from "../src/ui/gui/gui-client-roles.js";

type RolesListener = (ev: unknown) => void;

/** One clickClosest answer: the element stub the listener's arm reads, or null for no match. */
type RowStub = { dataset: Record<string, string> } | null;

/** The row-surface rig: the whole roles blob in one function scope with the stand-ins above,
 * then the fires handed back. The $ stand-in is the el(id) map: each id gets one stand-in
 * recording its addEventListener handlers by "id:type"; the stand-in has no parentElement,
 * so the Abort-all IIFE's $("roles-title").parentElement guard returns before document.
 * The fire asserts the rolerows element's click listener registered exactly once, so
 * dropping the listener reddens every arm's fire itself. */
function rowsScope(stands: Record<string, RowStub>) {
  const listeners: Record<string, RolesListener[]> = {};
  const els: Record<string, {
    value: string;
    addEventListener: (type: string, fn: RolesListener) => void;
  }> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "",
    addEventListener: (type: string, fn: RolesListener) => {
      (listeners[id + ":" + type] ||= []).push(fn);
    },
  });
  const asks: [string, unknown][] = [];
  const toggles: string[] = [];
  const consulted: string[] = [];
  const stores: [string, string][] = [];
  let repaints = 0;
  let preventDefaults = 0;
  const clickClosest = (_ev: unknown, selector: string) => {
    consulted.push(selector);
    const hit = stands[selector];
    return hit === undefined ? null : hit;
  };
  const run = new Function("$", "recall", "store", "rerender", "onClick", "clickClosest",
    "toggleRole", "postAction", GUI_CLIENT_ROLES_JS) as (...args: unknown[]) => void;
  run(
    $,
    () => null,
    (key: string, value: string) => { stores.push([key, String(value)]); },
    () => { repaints++; },
    () => {},
    clickClosest,
    (role: string) => { toggles.push(role); },
    (path: string, body: unknown) => { asks.push([path, body]); },
  );
  return {
    asks,
    toggles,
    consulted,
    stores,
    repaints: () => repaints,
    preventDefaults: () => preventDefaults,
    fire: () => {
      const fns = listeners["rolerows:click"] || [];
      assert.equal(fns.length, 1, "the rolerows click listener registered exactly once");
      fns[0]?.({ preventDefault: () => { preventDefaults++; } });
    },
  };
}

test("a row's control button drives rowAction with the mapped dataset and stops there", () => {
  const rig = rowsScope({
    "button.rowaction": { dataset: { action: "wake-in", role: "bugfix", for: "3" } },
    "tr[data-role]": { dataset: { role: "qa" } },
  });
  rig.fire();
  assert.deepEqual(rig.asks, [["/api/wake", { role: "bugfix", inSeconds: 3 }]],
    "the ask carries action and role verbatim and data-for as the number 3, not \"3\"");
  assert.equal(rig.preventDefaults(), 1, "the button branch suppresses the click's default once");
  assert.deepEqual(rig.consulted, ["button.rowaction"],
    "the button arm returns before the row lookup — tr[data-role] never consulted");
  assert.deepEqual(rig.toggles, [], "the row's drawer toggle does not fire behind the button");
  assert.deepEqual(rig.stores, [], "the row surface's fires store nothing");
});

test("a row's click opens its drawer", () => {
  const rig = rowsScope({
    "button.rowaction": null,
    "tr[data-role]": { dataset: { role: "qa" } },
  });
  rig.fire();
  assert.deepEqual(rig.toggles, ["qa"], "the row's role toggles its drawer");
  assert.deepEqual(rig.asks, [], "a row click is not an action ask");
  assert.equal(rig.preventDefaults(), 0, "the row click is not a default action to suppress");
  assert.deepEqual(rig.consulted, ["button.rowaction", "tr[data-role]"],
    "the button miss falls through to the row lookup");
});

test("data-for absent passes undefined, not NaN", () => {
  const rig = rowsScope({
    "button.rowaction": { dataset: { action: "wake-in", role: "qa" } },
  });
  rig.fire();
  assert.equal(rig.repaints(), 1,
    "rowAction's chooser branch opens the duration chooser and repaints");
  assert.deepEqual(rig.asks, [],
    "a bare Number(undefined) would post inSeconds NaN instead of opening the chooser");
  assert.equal(rig.preventDefaults(), 1, "the button branch still suppresses the default");
  assert.deepEqual(rig.consulted, ["button.rowaction"],
    "the chooser branch returns before the row lookup");
});

test("a click matching neither selector does nothing", () => {
  const rig = rowsScope({});
  rig.fire();
  assert.deepEqual(rig.consulted, ["button.rowaction", "tr[data-role]"],
    "both selectors consulted, both answering null");
  assert.deepEqual(rig.asks, [], "no ask");
  assert.deepEqual(rig.toggles, [], "no toggleRole");
  assert.equal(rig.preventDefaults(), 0, "no preventDefault");
  assert.equal(rig.repaints(), 0, "no rerender");
});
