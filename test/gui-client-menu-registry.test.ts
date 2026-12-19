// The dashboard's one-open-menu registry — the band in src/ui/gui/gui-client.ts between
// the // menu-registry:start and // menu-registry:end markers this change adds — pinned to
// the outside-click close contract it implements. The band is `let openMenu = null`,
// closeMenus's guard-and-close, and the capture-phase pointerdown listener that closes the
// open menu when a click lands outside its root; the opener is openPopover in the
// shared-operator region, which calls closeMenus first, builds the popover into the slot's
// wrap, and registers { root: wrap, close: remove + paint-cache drop + onClosed }. No test
// had ever run the band: a test/ grep for pointerdown found zero lines, every rig that
// reached closeMenus or openPopover injected them as stand-ins, and the one rig that ran
// the real openPopover pinned only its open path. So dropping the pointerdown listener,
// retyping its event, dropping its capture flag, the instanceof-Node guard, the
// root.contains check, closeMenus's no-menu guard, or openPopover's closeMenus()-first
// would ship green while the budget-editor and pause-menu popovers never closed on an
// outside click, closed on an inside click, or stacked one atop another. This file builds
// one Function over ESC_LINE plus the real click-delegate, menu-registry and
// shared-operator regions — the served script's order — with a listener-recording document
// stand-in, a NodeStub class, per-slot wrap stand-ins and a seedable lastPaint, opens
// popovers through the real openPopover, then fires the captured pointerdown listener at
// outside, inside, non-Node and repeat targets. It edits no existing test file.

import test from "node:test";
import assert from "node:assert/strict";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";

/** The popover options openPopover reads: the class suffix its menu flag earns, the role
 * and aria-label attributes it sets, the html it fills the popover with, and the onClosed
 * the registry's close runs at the tail. */
interface PopoverOpts {
  menu?: boolean;
  role?: string;
  label?: string;
  html: string;
  onClosed: () => void;
}

/** The popover stand-in document.createElement hands back: className/innerHTML as plain
 * setters, setAttribute a recorder, remove() a counter the tests read. */
interface PopStub {
  className: string;
  innerHTML: string;
  attributes: Array<[string, string]>;
  removed: number;
  setAttribute(name: string, value: string): void;
  remove(): void;
}

/** The wrap stand-in $ answers per slot: appendChild a recorder of the popovers built into
 * the slot, contains over the test-held inside-node set the pointerdown fires read. */
interface WrapStub {
  appended: unknown[];
  inside: Set<unknown>;
  appendChild(child: unknown): void;
  contains(target: unknown): boolean;
}

/** The registry's open registration: the slot's wrap as root, the close the outside click
 * and the next openPopover route through. */
interface MenuReg {
  root: WrapStub;
  close: () => void;
}

/** The rig's Node stand-in: the listener's guard checks `ev.target instanceof Node`, so
 * every synthetic target that counts as a node is an instance of this class. */
class NodeStub {}

/** One rig: the three regions' served code run in one Function scope over the stand-ins,
 * with openPopover and a peek closure over the reassigned openMenu handed back (the
 * shorthand return cannot observe a reassigned let), the captured pointerdown listeners
 * for the criterion-1 asserts and the fire, the per-slot wrap stand-ins and the seedable
 * lastPaint the tests seed and read. */
interface Rig {
  openPopover(wrapId: string, opts: PopoverOpts): PopStub;
  peekMenu(): MenuReg | null;
  pointerdownListeners: Array<{ fn: (ev: { target: unknown }) => void; capture: unknown }>;
  fire(target: unknown): void;
  wraps: Record<string, WrapStub>;
  lastPaint: Record<string, unknown>;
}

/** Build the rig: ESC_LINE plus the real click-delegate, menu-registry and shared-operator
 * regions in one Function over a document stand-in that records addEventListener's type,
 * fn and capture flag, a NodeStub class, a $ answering per-slot wrap stand-ins and a
 * lastPaint the test seeds. The build asserts the band registered exactly one pointerdown
 * listener, so a dropped or retyped listener reddens every test in this file. */
function buildRig(): Rig {
  const listeners: Record<string, Array<{ fn: (ev: { target: unknown }) => void; capture: unknown }>> = {};
  const wraps: Record<string, WrapStub> = {};
  const lastPaint: Record<string, unknown> = {};
  const document = {
    addEventListener(type: string, fn: (ev: { target: unknown }) => void, capture: unknown) {
      (listeners[type] ||= []).push({ fn, capture });
    },
    createElement(): PopStub {
      const pop: PopStub = {
        className: "",
        innerHTML: "",
        attributes: [],
        removed: 0,
        setAttribute(name: string, value: string) { pop.attributes.push([name, value]); },
        remove() { pop.removed += 1; },
      };
      return pop;
    },
  };
  const $ = (wrapId: string): WrapStub => {
    const existing = wraps[wrapId];
    if (existing !== undefined) return existing;
    const wrap: WrapStub = {
      appended: [],
      inside: new Set<unknown>(),
      appendChild(child: unknown) { wrap.appended.push(child); },
      contains(target: unknown) { return wrap.inside.has(target); },
    };
    wraps[wrapId] = wrap;
    return wrap;
  };
  const code = [
    ESC_LINE,
    clientRegion("click-delegate"),
    clientRegion("menu-registry"),
    clientRegion("shared-operator"),
    "return { openPopover, peekMenu: () => openMenu };",
  ].join("\n");
  const scope = new Function("document", "Node", "$", "lastPaint", code) as (...args: unknown[]) => {
    openPopover: (wrapId: string, opts: PopoverOpts) => PopStub;
    peekMenu: () => MenuReg | null;
  };
  const served = scope(document, NodeStub, $, lastPaint);
  assert.equal(listeners.pointerdown?.length, 1, "the band registered exactly one pointerdown listener");
  return {
    openPopover: served.openPopover,
    peekMenu: served.peekMenu,
    pointerdownListeners: listeners.pointerdown ?? [],
    fire(target: unknown) {
      const handler = listeners.pointerdown?.[0];
      assert.ok(handler, "the rig captured no pointerdown listener");
      handler.fn({ target });
    },
    wraps,
    lastPaint,
  };
}

/** Open a popover through the real openPopover with the slot's wrap and lastPaint key the
 * given recorders watch, and hand back the built pop stand-in. */
function openSlot(rig: Rig, wrapId: string, closed: number[]): PopStub {
  rig.lastPaint[wrapId] = { painted: true };
  return rig.openPopover(wrapId, {
    role: "dialog",
    html: `<p>${wrapId}</p>`,
    onClosed: () => { closed.push(1); },
  });
}

test("menu-registry: the pointerdown listener registers once, on document, in capture phase", () => {
  const rig = buildRig();
  assert.equal(rig.pointerdownListeners.length, 1);
  assert.equal(rig.pointerdownListeners[0]!.capture, true);
});

test("menu-registry: an outside click closes the open popover exactly once, then stays silent", () => {
  const rig = buildRig();
  const closed: number[] = [];
  const popA = openSlot(rig, "slotA", closed);
  const wrapA = rig.wraps["slotA"]!;
  assert.equal(wrapA.appended[0], popA);
  const outside = new NodeStub();
  assert.equal(wrapA.contains(outside), false);
  rig.fire(outside);
  assert.equal(popA.removed, 1);
  assert.equal("slotA" in rig.lastPaint, false);
  assert.deepEqual(closed, [1]);
  assert.equal(rig.peekMenu(), null);
  // The second outside fire is closeMenus's no-menu guard: nothing further runs.
  rig.fire(outside);
  assert.equal(popA.removed, 1);
  assert.deepEqual(closed, [1]);
});

test("menu-registry: an inside click leaves the menu open, and a following outside click closes it", () => {
  const rig = buildRig();
  const closed: number[] = [];
  const popA = openSlot(rig, "slotA", closed);
  const wrapA = rig.wraps["slotA"]!;
  const inside = new NodeStub();
  wrapA.inside.add(inside);
  assert.equal(wrapA.contains(inside), true);
  rig.fire(inside);
  assert.equal(popA.removed, 0);
  assert.deepEqual(closed, []);
  assert.ok(rig.peekMenu(), "the inside fire left the registration open");
  const outside = new NodeStub();
  rig.fire(outside);
  assert.equal(popA.removed, 1);
  assert.deepEqual(closed, [1]);
  assert.equal(rig.peekMenu(), null);
});

test("menu-registry: a non-Node target leaves the menu open", () => {
  const rig = buildRig();
  const closed: number[] = [];
  const popA = openSlot(rig, "slotA", closed);
  // A plain object is not a NodeStub instance: the instanceof-Node guard silences the fire.
  rig.fire({ plain: true });
  assert.equal(popA.removed, 0);
  assert.deepEqual(closed, []);
  assert.ok(rig.peekMenu(), "the non-Node fire left the registration open");
});

test("menu-registry: the registry holds one menu — opening a second closes the first", () => {
  const rig = buildRig();
  const closedA: number[] = [];
  const closedB: number[] = [];
  const popA = openSlot(rig, "slotA", closedA);
  const regA = rig.peekMenu();
  const popB = rig.openPopover("slotB", {
    menu: true,
    role: "menu",
    label: "Pause for",
    html: "<p>slotB</p>",
    onClosed: () => { closedB.push(1); },
  });
  // openPopover's own closeMenus() first: slotA's pop remove and onClosed ran at the call.
  assert.equal(popA.removed, 1);
  assert.deepEqual(closedA, [1]);
  assert.equal("slotA" in rig.lastPaint, false);
  assert.deepEqual(closedB, []);
  const regB = rig.peekMenu();
  assert.ok(regB, "the second registration is the open one");
  assert.notEqual(regB, regA);
  assert.equal(regB!.root, rig.wraps["slotB"]);
  assert.equal(rig.wraps["slotB"]!.appended[0], popB);
});

test("menu-registry: a fresh rig's first pointerdown fire is silent", () => {
  const rig = buildRig();
  assert.equal(rig.peekMenu(), null);
  // No menu opened: the fire must throw nothing — closeMenus's no-menu guard returns
  // before any close runs — and no slot was ever built, so no remove or onClosed exists.
  rig.fire(new NodeStub());
  assert.deepEqual(rig.wraps, {});
  assert.equal(rig.peekMenu(), null);
});
