// The Roles card head's Abort-all wiring — the load-time IIFE in src/ui/gui/gui-client-roles.ts
// that inserts the button and delegates its click — fired for the first time. The landed pins
// cover the button's markup (rolesAbortAllButton) and rowAction's abort-all branch, but the
// IIFE itself is pinned only by a source-text regex on its insertAdjacentHTML line, and no test
// fires the click listener it registers — so dropping the listener, dropping the preventDefault,
// dropping the already-inserted guard (a re-run double-inserts), or inserting beside the head
// instead of into it ships green while the header's Abort all button deadens or doubles. The
// whole GUI_CLIENT_ROLES_JS blob runs in one Function with the recording stand-ins its load-time
// statements and the fired paths reach — $ (an el(id) map; "roles-title" carries a parentElement
// so the IIFE completes), recall (null, unseeded), store, rerender, onClick, postAction
// (recording [path, body], not invoking the answer-back callback), icon (a marker string),
// document (getElementById answering the pre-seeded or inserted button, recording each read),
// and setTimeout (recording delays, so the shared confirm slot's 5100 ms auto-disarm never
// leaves a real timer). rowAction is NOT injected: the blob declares it as a function
// declaration, which shadows an injected parameter of the same name — the real rowAction runs
// and postAction is the recording seam for its ask. Four arms: the load-time insert and its one
// click registration, the two-click fire through the listener, the already-inserted guard, and
// the no-card-head short-circuit before document.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_ROLES_JS } from "../src/ui/gui/gui-client-roles.js";

type ClickFn = (ev: { preventDefault: () => void }) => void;

/** An element stand-in: records its click handlers; the card head additionally records inserts. */
interface El {
  value: string;
  parentElement?: { insertAdjacentHTML: (pos: string, html: string) => void };
  clicks: ClickFn[];
  addEventListener: (type: string, fn: ClickFn) => void;
}

/** The abort-all head rig: opts.headMissing leaves "roles-title" without a parentElement (the
 * IIFE's guard returns before document); opts.buttonPreexists seeds the button as already in the
 * head (the IIFE's dedupe guard returns before inserting). The insert itself makes the button
 * exist, so the IIFE's second getElementById read finds it and registers the listener on it. */
function abortAllScope(opts: { headMissing?: boolean; buttonPreexists?: boolean } = {}) {
  const mkEl = (): El => {
    const clicks: ClickFn[] = [];
    return {
      value: "",
      clicks,
      addEventListener: (type: string, fn: ClickFn) => { if (type === "click") clicks.push(fn); },
    };
  };
  const els: Record<string, El> = {};
  const $ = (id: string) => (els[id] ||= mkEl());
  const inserts: [string, string][] = [];
  const docReads: string[] = [];
  const asks: [string, unknown][] = [];
  const timerDelays: number[] = [];
  let preventDefaults = 0;
  let button: El | null = opts.buttonPreexists ? mkEl() : null;
  const title = $("roles-title");
  if (!opts.headMissing) {
    title.parentElement = {
      insertAdjacentHTML: (pos: string, html: string) => {
        inserts.push([pos, html]);
        button = mkEl();
      },
    };
  }
  const document = {
    getElementById: (id: string) => {
      docReads.push(id);
      return id === "abortall" ? button : null;
    },
  };
  const run = new Function("$", "recall", "store", "rerender", "onClick", "postAction",
    "icon", "document", "setTimeout", GUI_CLIENT_ROLES_JS) as (...args: unknown[]) => void;
  run(
    $,
    () => null,
    () => {},
    () => {},
    () => {},
    (path: string, body: unknown) => { asks.push([path, body]); },
    (name: string) => "<i data-icon='" + name + "'></i>",
    document,
    (_fn: unknown, delay: number) => { timerDelays.push(delay); },
  );
  return {
    asks,
    inserts,
    docReads,
    timerDelays,
    button: () => button,
    fire: () => {
      const el = button;
      assert.ok(el, "the abort-all button exists after the IIFE ran");
      assert.equal(el.clicks.length, 1, "the abort-all click listener registered exactly once");
      el.clicks[0]?.({ preventDefault: () => { preventDefaults++; } });
    },
    preventDefaults: () => preventDefaults,
  };
}

test("the load-time IIFE inserts the abort-all button into the card head and registers one listener", () => {
  const rig = abortAllScope();
  assert.equal(rig.inserts.length, 1, "one insert on load");
  const [pos, html] = rig.inserts[0] ?? ["", ""];
  assert.equal(pos, "beforeend", "the button goes to the end of the card head");
  assert.match(html, /id='abortall'/, "the inserted button carries the id the listener looks up");
  assert.match(html, /data-action='abort-all'/, "the inserted button carries the rowAction key");
  assert.match(html, /Abort all<\/span>/, "the inserted button is the Abort all button");
  assert.deepEqual(rig.docReads, ["abortall", "abortall"],
    "the guard read, then the post-insert listener lookup");
  assert.deepEqual(rig.asks, [], "loading the card posts nothing");
});

test("the button's first click arms the confirm without posting; the second posts /api/abort-all", () => {
  const rig = abortAllScope();
  rig.fire();
  assert.deepEqual(rig.asks, [], "the first click arms the two-click confirm and posts nothing");
  assert.equal(rig.preventDefaults(), 1, "the click's default is suppressed");
  assert.ok(rig.timerDelays.includes(5100), "arming schedules the shared slot's auto-disarm");
  rig.fire();
  assert.deepEqual(rig.asks, [["/api/abort-all", {}]],
    "the second click within the window drives rowAction's abort-all ask");
  assert.equal(rig.preventDefaults(), 2, "each click suppresses the default once");
});

test("a button already in the head stops the IIFE before it inserts", () => {
  const rig = abortAllScope({ buttonPreexists: true });
  assert.deepEqual(rig.inserts, [], "the already-inserted guard skips the insert");
  assert.deepEqual(rig.docReads, ["abortall"], "the guard read is the document's only consult");
  const pre = rig.button();
  assert.ok(pre?.clicks.length === 0, "no second listener on the pre-existing button");
});

test("no card head returns before consulting document", () => {
  const rig = abortAllScope({ headMissing: true });
  assert.deepEqual(rig.docReads, [], "the missing head short-circuits before getElementById");
  assert.deepEqual(rig.inserts, [], "nothing is inserted without a head");
  assert.deepEqual(rig.asks, [], "nothing posts");
});
