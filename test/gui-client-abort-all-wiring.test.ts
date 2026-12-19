// The Roles card header's Abort all button — the unregioned-band IIFE in
// src/ui/gui/gui-client-roles.ts between card-actions:end and wake-later:start that inserts
// rolesAbortAllButton() into the card head ($("roles-title").parentElement) and binds the
// inserted #abortall button's click to ev.preventDefault() then rowAction("abort-all", "all") —
// fired for the first time. The button's markup and rowAction's abort-all arm-then-post logic are
// each pinned in isolation (test/gui-client.test.ts, test/gui-client-abort-all-payload.test.ts),
// and the $("rolerows") tbody listener fires in test/gui-client-roles-rows.test.ts from a rig
// whose $ carries no parentElement, so this IIFE's `!head` guard short-circuits there; but no test
// runs the IIFE itself — dropping the insertAdjacentHTML, dropping the click bind, dropping
// ev.preventDefault(), changing rowAction's args, or dropping either guard arm ships green while
// the button never appears, appears dead, double-inserts, or posts the wrong ask. The whole
// GUI_CLIENT_ROLES_JS blob runs in one Function with the stand-ins its load-time statements, the
// IIFE's guard-passing path and the abort-all click reach: $ (an el(id) map recording listeners by
// "id:type"; "roles-title" carries a parentElement whose insertAdjacentHTML records the insert and
// registers the inserted button, whose addEventListener feeds the same listener map), recall
// (null, unseeded), store, rerender (a counter), onClick (a counter), icon (a stand-in svg
// string), document (getElementById answers from the rig's element map — null before the insert,
// the button after), postAction (records { path, body }, resolves {}, never invokes the okMsg
// callback) and setTimeout (() => 0 — the arm's real 5100 ms auto-disarm timer would hold the test
// process ~5.4 s past the last assertion; the payload rigs stand it in the same way). rowAction is
// not injected: the blob's function declaration shadows any injected parameter of the same name,
// so the real rowAction runs and postAction is the recording seam. Four arms: the one header
// insert with its once-registered click listener, the click's armed-then-posting ask, the missing
// header's silence, and the existing button's silence.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_ROLES_JS } from "../src/ui/gui/gui-client-roles.js";

type RolesListener = (ev: unknown) => void;

/** One recorded header insert: the insertAdjacentHTML position and html arguments. */
interface InsertRecord {
  position: string;
  html: string;
}

/** One recorded ask: the path rowAction posted and the body it posted. */
interface AbortAsk {
  path: string;
  body: unknown;
}

/** The insert-and-arm rig options: `header` answers "roles-title" with a parentElement (the
 * guard-passing path); `existingButton` pre-seeds the document map's "abortall" so the second
 * guard sees an element already in the head. */
interface WiringScopeOptions {
  header?: boolean;
  existingButton?: boolean;
}

/** The rig: the whole roles blob in one Function with the stand-ins above, then the captures
 * handed back. The fire asserts the inserted button's click listener registered exactly once, so
 * dropping the bind reddens the fire itself. */
function wiringScope(options: WiringScopeOptions = {}) {
  const header = options.header ?? true;
  const listeners: Record<string, RolesListener[]> = {};
  const els: Record<string, {
    value: string;
    parentElement?: { insertAdjacentHTML: (position: string, html: string) => void };
    addEventListener: (type: string, fn: RolesListener) => void;
  }> = {};
  const $ = (id: string) => (els[id] ||= {
    value: "",
    addEventListener: (type: string, fn: RolesListener) => {
      (listeners[id + ":" + type] ||= []).push(fn);
    },
  });
  const inserts: InsertRecord[] = [];
  const posts: AbortAsk[] = [];
  const docEls: Record<string, {
    addEventListener: (type: string, fn: RolesListener) => void;
  }> = {};
  // The inserted button's stand-in: its addEventListener records into the same listener map the
  // $ stand-in feeds, keyed "abortall:type".
  const buttonStub = () => ({
    addEventListener: (type: string, fn: RolesListener) => {
      (listeners["abortall:" + type] ||= []).push(fn);
    },
  });
  if (header) {
    $("roles-title").parentElement = {
      insertAdjacentHTML: (position: string, html: string) => {
        inserts.push({ position, html });
        docEls["abortall"] ||= buttonStub();
      },
    };
  }
  if (options.existingButton) docEls["abortall"] = buttonStub();
  let repaints = 0;
  let onClickCalls = 0;
  let preventDefaults = 0;
  const run = new Function("$", "recall", "store", "rerender", "onClick", "icon", "document",
    "postAction", "setTimeout", GUI_CLIENT_ROLES_JS) as (...args: unknown[]) => void;
  run(
    $,
    () => null,
    () => {},
    () => { repaints++; },
    () => { onClickCalls++; },
    (name: string) => "<svg data-icon='" + name + "'></svg>",
    { getElementById: (id: string) => docEls[id] ?? null },
    (path: string, body: unknown) => {
      posts.push({ path, body });
      return Promise.resolve({});
    },
    () => 0,
  );
  return {
    inserts,
    posts,
    repaints: () => repaints,
    onClickCalls: () => onClickCalls,
    clicks: () => (listeners["abortall:click"] || []).length,
    preventDefaults: () => preventDefaults,
    fire: () => {
      const fns = listeners["abortall:click"] || [];
      assert.equal(fns.length, 1, "the inserted button's click listener registered exactly once");
      fns[0]?.({ preventDefault: () => { preventDefaults++; } });
    },
  };
}

test("the load inserts the Abort all button into the card head once and arms its click once", () => {
  const rig = wiringScope();
  assert.equal(rig.inserts.length, 1, "exactly one header insert on load");
  assert.equal(rig.inserts[0]?.position, "beforeend", "the insert appends to the card head");
  const html = rig.inserts[0]?.html ?? "";
  assert.ok(html.includes("id='abortall'"), "the insert carries the button's id");
  assert.ok(html.includes("data-action='abort-all'"), "the insert carries the abort-all action");
  assert.ok(html.includes("Abort all"), "the insert carries the button's label");
  assert.equal(rig.clicks(), 1, "the inserted button's click listener registered exactly once");
  assert.equal(rig.posts.length, 0, "the insert posts nothing on its own");
});

test("the inserted button's click drives rowAction's two-click abort-all ask", () => {
  const rig = wiringScope();
  rig.fire();
  assert.equal(rig.preventDefaults(), 1, "the first click suppresses the click's default");
  assert.deepEqual(rig.posts, [], "the first click only arms — it posts nothing");
  assert.equal(rig.repaints(), 1, "the arm repaints the card");
  rig.fire();
  assert.equal(rig.preventDefaults(), 2, "the second click suppresses its default too");
  assert.deepEqual(rig.posts, [{ path: "/api/abort-all", body: {} }],
    "the second click fires the one abort-all ask");
});

test("a missing header skips the insert", () => {
  const rig = wiringScope({ header: false });
  assert.deepEqual(rig.inserts, [], "the !head guard returns before the insert");
  assert.equal(rig.clicks(), 0, "no insert means no button and no click listener");
  assert.deepEqual(rig.posts, [], "no button means no ask");
});

test("an existing button skips the insert", () => {
  const rig = wiringScope({ existingButton: true });
  assert.deepEqual(rig.inserts, [], "the getElementById guard returns before the insert — " +
    "a re-render never doubles the button");
  assert.equal(rig.clicks(), 0, "the pre-existing button keeps its own listener");
  assert.deepEqual(rig.posts, [], "no new listener means no new ask");
});
