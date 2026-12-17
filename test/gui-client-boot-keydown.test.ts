// The dashboard's keyboard-shortcut seam — GUI_CLIENT_BOOT_JS's `const typing`
// guard plus its `document.addEventListener("keydown", …)` statement: Escape
// closes the open menu first, then the drawer behind the typing guard, and "/"
// focuses the composer unless a field or a modifier holds it back. No test
// pinned either statement — a test/ grep for "const typing" finds no file — so
// deleting the pair left Escape and "/" dead on the painted page, inverting the
// Escape branch order closed the drawer instead of the open menu, dropping
// `!typing(ev.target)` closed the drawer or stole a half-typed prompt, and
// dropping the modifier guard turned Cmd+/ Ctrl+/ Alt+/ into composer focuses,
// each with every suite green. This file joins the statements to the calls they
// drive the way test/gui-client-backlog-file-payload.test.ts extracts
// UNCOMMITTED_TAIL: it lifts both out of the boot blob, runs them in a new
// Function scope with document / Element / openMenu / closeMenus / drawer /
// closeDrawer / focusComposer stand-ins, rebuilds the handler per menu and
// drawer state, and fires synthetic keydown events — pinning the
// menu-before-drawer Escape ordering, the drawer close behind the typing
// guard, the "/" focus with its modifier guard, and the typing() instanceof
// guard in both directions. It edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";

/** The typing guard and the keydown listener — the boot blob's two keyboard
 * statements, extracted anchored on the unique `const typing = (el) =>` line
 * and closing non-greedily at the first `\n  });` (the handler body's lines are
 * indented four spaces, so the match lands on the listener's own close). A
 * rename or reformat that loses the match leaves this empty and the rig's
 * assert reddens the way clientRegion throws on a missing region. */
const KEYDOWN_SHORTCUTS =
  (/const typing = \(el\) =>[\s\S]*?\n  \}\);/.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The field stub typing()'s closest answers for a target inside a form field —
 * the guard only checks the answer is not null. */
const FIELD = { tag: "input" };

/** The rig's Element stand-in: typing()'s guard checks `el instanceof Element`,
 * so every synthetic target that counts as an element is an instance of this
 * class, and closest answers the field stub or null per the arm's state. */
class ElementStub {
  constructor(private readonly inField: boolean) {}
  closest(_selector: string): unknown {
    return this.inField ? FIELD : null;
  }
}

interface KeydownEvent {
  key: string;
  target: unknown;
  preventDefault: () => void;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

interface KeyRig {
  fire(ev: Omit<KeydownEvent, "preventDefault">): void;
  log: string[];
}

/** Builds the rig for one menu/drawer state: the extracted statements alone in
 * one new Function scope with the seven stand-ins the body reaches — document
 * recording the handler it registers, Element as the stub class typing()'s
 * instanceof guard checks, openMenu and drawer as the arm's state, and
 * closeMenus, closeDrawer and focusComposer as recorders. Every side effect
 * pushes its name into one shared log so the arms pin order as well as counts. */
function buildRig(state: { openMenu: unknown; drawer: unknown }): KeyRig {
  assert.ok(KEYDOWN_SHORTCUTS.length > 0,
    "no typing/keydown statements found in GUI_CLIENT_BOOT_JS");
  const log: string[] = [];
  const registered: Array<{ type: string; handler: (ev: KeydownEvent) => void }> = [];
  const document = {
    addEventListener(type: string, handler: (ev: KeydownEvent) => void) {
      registered.push({ type, handler });
    },
  };
  const closeMenus = () => { log.push("closeMenus"); };
  const closeDrawer = () => { log.push("closeDrawer"); };
  const focusComposer = () => { log.push("focusComposer"); };
  const code = KEYDOWN_SHORTCUTS;
  const run = new Function("document", "Element", "openMenu", "closeMenus",
    "drawer", "closeDrawer", "focusComposer", code) as (
    doc: unknown, el: unknown, menu: unknown, menus: unknown,
    dr: unknown, drawerClose: unknown, composer: unknown) => void;
  run(document, ElementStub, state.openMenu, closeMenus, state.drawer,
    closeDrawer, focusComposer);
  const keydown = registered.filter((entry) => entry.type === "keydown");
  assert.equal(keydown.length, 1,
    "the statements registered no keydown handler");
  const handler = keydown[0]?.handler;
  assert.ok(handler, "the captured keydown handler is missing");
  return {
    log,
    fire: (ev) => {
      handler({ preventDefault: () => { log.push("preventDefault"); }, ...ev });
    },
  };
}

test("Escape closes the open menu before the drawer", () => {
  const rig = buildRig({ openMenu: "menu", drawer: "drawer" });
  rig.fire({ key: "Escape", target: new ElementStub(false) });
  // The menu branch's return runs first, so the open drawer is not touched.
  assert.deepEqual(rig.log, ["closeMenus"]);
});

test("Escape closes the open drawer when no menu is open", () => {
  const rig = buildRig({ openMenu: null, drawer: "drawer" });
  rig.fire({ key: "Escape", target: new ElementStub(false) });
  assert.deepEqual(rig.log, ["closeDrawer"]);
});

test("Escape is inert while typing or with nothing open", () => {
  const field = buildRig({ openMenu: null, drawer: "drawer" });
  field.fire({ key: "Escape", target: new ElementStub(true) });
  // The `!typing(ev.target)` guard holds: the drawer stays under the prompt.
  assert.deepEqual(field.log, []);
  const idle = buildRig({ openMenu: null, drawer: null });
  idle.fire({ key: "Escape", target: new ElementStub(false) });
  // The `drawer &&` guard holds and the Escape path never preventDefaults.
  assert.deepEqual(idle.log, []);
});

test('"/" focuses the composer', () => {
  const rig = buildRig({ openMenu: null, drawer: null });
  rig.fire({ key: "/", target: new ElementStub(false) });
  assert.deepEqual(rig.log, ["preventDefault", "focusComposer"]);
});

test('"/" is blocked while typing or under any modifier', () => {
  const blocked: Array<Omit<KeydownEvent, "preventDefault">> = [
    { key: "/", target: new ElementStub(true) },
    { key: "/", target: new ElementStub(false), metaKey: true },
    { key: "/", target: new ElementStub(false), ctrlKey: true },
    { key: "/", target: new ElementStub(false), altKey: true },
  ];
  for (const ev of blocked) {
    const rig = buildRig({ openMenu: null, drawer: null });
    rig.fire(ev);
    assert.deepEqual(rig.log, []);
  }
});

test("a non-Element target takes the not-typing path", () => {
  // A plain object fails typing()'s instanceof guard, so both shortcuts run
  // their not-typing path; a dropped or inverted guard would throw on closest.
  const plain = {};
  const escape = buildRig({ openMenu: null, drawer: "drawer" });
  escape.fire({ key: "Escape", target: plain });
  assert.deepEqual(escape.log, ["closeDrawer"]);
  const slash = buildRig({ openMenu: null, drawer: null });
  slash.fire({ key: "/", target: plain });
  assert.deepEqual(slash.log, ["preventDefault", "focusComposer"]);
});

test("other keys do nothing", () => {
  for (const key of ["a", "Enter"]) {
    const rig = buildRig({ openMenu: "menu", drawer: "drawer" });
    rig.fire({ key, target: new ElementStub(false) });
    assert.deepEqual(rig.log, []);
  }
});
