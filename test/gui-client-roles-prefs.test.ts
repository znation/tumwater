// The Roles card's remembered Search text — the unregioned glue band of
// src/ui/gui/gui-client-roles.ts's GUI_CLIENT_ROLES_JS that no test fires: the
// $("rolesgrep") input listener (`roleGrep = ev.target.value; store("roles-grep", roleGrep);
// rerender();` — the raw typed text, no trim) and the load-time recall seed
// (`roleGrep = recall("roles-grep") || ""; $("rolesgrep").value = roleGrep;`). A test/ grep for
// rolesgrep and for roles-grep finds zero lines: the box-adding entry's cases pin roleTableRows'
// filtering only, and the rerender entry's anchors name the handler only as a rerender caller —
// so a dropped store("roles-grep", …) or a dropped rerender() ships green while the box forgets
// on every reload or the table stops narrowing as the operator types. One new file, no src edit:
// the whole blob runs in one new Function with the five stand-ins its load-time statements
// reach — $ (an el(id) map recording each addEventListener handler by id and type, carrying a
// settable value and no parentElement, so the Abort-all IIFE short-circuits before document),
// recall (a seeded map recording its keys), store (an ordered pairs recorder), rerender (a call
// counter) and onClick (a recorder) — and each write arm fires the captured ("rolesgrep",
// "input") handler directly with a { target: { value } } event. Three arms: the typed text's
// stored pair and its one repaint, the raw-text shape with every fire repainting (no trim, no
// gate), and the reload's recalled box value with its "" fallback.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_ROLES_JS } from "../src/ui/gui/gui-client-roles.js";

type RolesListener = (ev: unknown) => void;

/** The write-side rig: the whole roles blob — the glue is unregioned, so the blob is the code —
 * in one function scope with the five stand-ins its load-time statements reach, then the
 * captures handed back. The $ stand-in is the el(id) map: each id gets one stand-in recording
 * its addEventListener handlers by "id:type" and carrying a settable value; the stand-in has no
 * parentElement, so the Abort-all IIFE's $("roles-title").parentElement guard returns before
 * document.getElementById. Each fire asserts the id's listener registered exactly once, so a
 * renamed id or an unwired listener reddens the fire itself. */
function rolesScope(recalled: Record<string, string> = {}) {
  const stores: Record<string, string> = {};
  const pairs: [string, string][] = [];
  const recallKeys: string[] = [];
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
  let repaints = 0;
  let onClickCalls = 0;
  const run = new Function("$", "recall", "store", "rerender", "onClick",
    GUI_CLIENT_ROLES_JS) as (...args: unknown[]) => void;
  run(
    $,
    (key: string) => { recallKeys.push(key); return recalled[key] ?? null; },
    (key: string, value: string) => { stores[key] = String(value); pairs.push([key, value]); },
    () => { repaints++; },
    () => { onClickCalls++; },
  );
  return {
    stores,
    pairs,
    recallKeys,
    els,
    repaints: () => repaints,
    onClickCalls: () => onClickCalls,
    fire: (id: string, type: string, ev: unknown) => {
      const fns = listeners[id + ":" + type] || [];
      assert.equal(fns.length, 1, `the ${id} ${type} listener registered exactly once`);
      fns[0]?.(ev);
    },
  };
}

test("typing in the Search box stores the raw text and repaints the table", () => {
  const { stores, pairs, repaints, fire } = rolesScope();
  fire("rolesgrep", "input", { target: { value: "feature" } });
  assert.equal(stores["roles-grep"], "feature", "the typed text stores under its key");
  assert.deepEqual(pairs, [["roles-grep", "feature"]],
    "exactly the one store pair, no other key");
  assert.equal(repaints(), 1, "the one fire repaints exactly once");
});

test("every fire stores and repaints — the raw text, no trim, no gate", () => {
  const { stores, pairs, repaints, fire } = rolesScope();
  fire("rolesgrep", "input", { target: { value: " feat " } });
  assert.equal(stores["roles-grep"], " feat ", "the remembered text is the raw typed text");
  fire("rolesgrep", "input", { target: { value: " feat " } });
  assert.deepEqual(pairs, [["roles-grep", " feat "], ["roles-grep", " feat "]],
    "two fires, two stores — the listener carries no change-detection gate");
  assert.equal(repaints(), 2, "two fires, two repaints — no debounce or throttle");
});

test("the reload recalls the remembered text into the box, falling back to empty", () => {
  const remembered = rolesScope({ "roles-grep": "qa" });
  assert.equal(remembered.els["rolesgrep"]?.value, "qa",
    "the box shows the remembered text");
  assert.deepEqual(remembered.recallKeys, ["roles-grep"],
    "the load-time seed reads the one key");
  const fresh = rolesScope();
  assert.equal(fresh.els["rolesgrep"]?.value, "", "nothing remembered seeds the box empty");
  assert.deepEqual(fresh.pairs, [], "the load-time seed stores nothing");
});
