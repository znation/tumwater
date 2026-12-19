import test from "node:test";
import assert from "node:assert/strict";
import { byId, clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The sidebar pause control's click wiring: the pause-control region's onClick delegation
// (src/ui/gui/gui-client-operator.ts) — a document click whose target narrows to #pausebadge
// opens the timed-pause menu, posts the resume while the team is paused, or closes the open
// menu; a click that narrows to a [data-pause] choice posts that pause with the reason
// field's text. No test fired it before this file: the operator rigs inject document's
// addEventListener as a no-op, test/ carried no "data-pause" hit at all, and the one
// pausebadge mention (gui-client.test.ts) pins only the painted button's HTML — so deleting
// the delegation left every suite green while the sidebar pause control went dead on the
// painted page. This file captures the document click handlers instead of discarding them
// and fires synthetic events over the region chain, pinning the menu open, the resume, the
// timed and standing choice bodies, the close-when-open arm, and onClick's Element guard.

// The rig's Element stand-in: onClick checks `ev.target instanceof Element`, so a target that
// counts is an instance of this class and carries a closest() answering the selectors the
// region's arms narrow to (null for every other selector).
class PauseTargetStub {
  private readonly matches: Record<string, unknown>;
  constructor(matches: Record<string, unknown>) {
    this.matches = matches;
  }
  closest(selector: string): unknown {
    return this.matches[selector] ?? null;
  }
}

interface ClickEvent {
  target: unknown;
  preventDefault: () => void;
}

/** The popover openPopover builds and the pausewrap slot receives. */
interface PopoverStub {
  className: string;
  innerHTML: string;
  attrs: Record<string, string>;
  setAttribute(name: string, value: string): void;
  remove(): void;
  querySelector(): null;
}

/** The pause-control rig: the two operator regions that register document click handlers
 * (budget-edit, pause-control) run over injected stand-ins — document captures the click
 * handlers, createElement hands back popovers the test records, $ serves the pausewrap slot
 * and the optional reason field, postJson/showFlash/closeMenus record, lastStatus is the
 * paused state the badge arm reads. */
function pauseRig(state: { lastStatus?: object | null; reason?: string } = {}) {
  const asks: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  const popovers: PopoverStub[] = [];
  const wrapChildren: PopoverStub[] = [];
  const clicks: Array<(ev: ClickEvent) => void> = [];
  let closeCalls = 0;
  const els: Record<string, unknown> = {
    pausewrap: {
      appendChild: (pop: PopoverStub) => {
        wrapChildren.push(pop);
      },
    },
  };
  if (state.reason !== undefined) els.pausereason = { value: state.reason };
  clientScope<object>(
    ["format", "err-message", "post-action", "click-delegate", "shared-operator", "budget-edit", "pause-control"],
    [],
    {
      Element: PauseTargetStub,
      document: {
        addEventListener: (type: string, handler: (ev: ClickEvent) => void) => {
          if (type === "click") clicks.push(handler);
        },
        createElement: (): PopoverStub => {
          const pop: PopoverStub = {
            className: "",
            innerHTML: "",
            attrs: {},
            setAttribute(name, value) {
              this.attrs[name] = value;
            },
            remove() {},
            querySelector: () => null,
          };
          popovers.push(pop);
          return pop;
        },
      },
      $: byId(els),
      paintPanel: () => true,
      lastPaint: {},
      icon: iconStub,
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        return { ok: true };
      },
      showFlash: (m: string) => {
        flashes.push(m);
      },
      closeMenus: () => {
        closeCalls += 1;
      },
      refresh: () => {},
      openMenu: null,
      lastStatus: state.lastStatus ?? null,
    },
  );
  assert.equal(clicks.length, 2, "the budget-edit and pause-control regions each register one click listener");
  // Fire every captured handler; the return counts preventDefault calls, so an arm that must
  // swallow the click's default is told apart from one that never ran.
  const fire = (target: unknown): number => {
    let prevented = 0;
    const ev: ClickEvent = { target, preventDefault: () => { prevented += 1; } };
    for (const handler of clicks) handler(ev);
    return prevented;
  };
  const badge = () => new PauseTargetStub({ "#pausebadge": {} });
  const choice = (secs: string) => new PauseTargetStub({ "[data-pause]": { dataset: { pause: secs } } });
  return { asks, flashes, popovers, wrapChildren, fire, badge, choice, closeCalls: () => closeCalls };
}

test("clicking the pause badge opens the timed-pause menu with the five choices and the reason field", () => {
  const rig = pauseRig();
  const prevented = rig.fire(rig.badge());
  assert.equal(prevented, 1, "the badge arm swallows the click's default");
  assert.deepEqual(rig.asks, [], "opening the menu posts nothing");
  assert.equal(rig.wrapChildren.length, 1, "the popover lands in the pausewrap slot");
  const pop = rig.popovers[0];
  assert.ok(pop, "openPopover built the menu's popover");
  assert.equal(pop.className, "popover menu", "the pause menu is a menu-flavoured popover");
  assert.equal(pop.attrs.role, "menu", "the popover carries the menu role for assistive tech");
  const choices: Array<[string, string]> = [
    ["1800", "For 30 minutes"],
    ["3600", "For 1 hour"],
    ["7200", "For 2 hours"],
    ["28800", "For 8 hours"],
    ["0", "Until I resume it"],
  ];
  for (const [secs, label] of choices) {
    assert.ok(pop.innerHTML.includes(`data-pause='${secs}'`), `the menu offers the ${secs}s choice`);
    assert.ok(pop.innerHTML.includes(label), `the ${secs}s choice reads "${label}"`);
  }
  assert.ok(pop.innerHTML.includes("id='pausereason'"), "the menu carries the optional reason field");
});

test("clicking the pause badge while the team is paused posts the resume and toasts it", async () => {
  const rig = pauseRig({ lastStatus: { paused: true } });
  rig.fire(rig.badge());
  // postAction is async: the ask records synchronously, the toast and the menu close ride
  // the awaited POST's resolution, so the flush lets the success tail land before asserting.
  await new Promise((r) => setTimeout(r, 0));
  // The paused branch's body is the bare resume — no forSeconds, no reason — and the toast is
  // setTeamPause's own wording; postAction's success tail closes the menus once.
  assert.deepEqual(rig.asks, [{ path: "/api/pause", body: { paused: false } }]);
  assert.deepEqual(rig.flashes, ["Team resumed"]);
  assert.equal(rig.wrapChildren.length, 0, "the resume arm posts instead of opening the menu");
  assert.equal(rig.closeCalls(), 1, "postAction's success tail closes any open menu");
});

test("clicking a timed choice posts that pause with the reason field's trimmed text", async () => {
  const rig = pauseRig({ reason: "  deploy freeze " });
  rig.fire(rig.choice("3600"));
  await new Promise((r) => setTimeout(r, 0));
  // "3600" rides as the number 3600 on forSeconds (a string would fail the server's shape),
  // the reason arrives trimmed, and the toast carries humanSeconds' "1h" span.
  assert.deepEqual(rig.asks, [
    { path: "/api/pause", body: { paused: true, forSeconds: 3600, reason: "deploy freeze" } },
  ]);
  assert.deepEqual(rig.flashes, ["Team paused for 1h — current runs finish"]);
});

test("clicking the standing choice posts no forSeconds and a missing reason field reads as none", async () => {
  const rig = pauseRig();
  rig.fire(rig.choice("0"));
  await new Promise((r) => setTimeout(r, 0));
  // The standing pause is 0, which setTeamPause drops from the body, and with no reason field
  // painted the arm reads "" — the body stays the bare { paused: true } the server accepts.
  assert.deepEqual(rig.asks, [{ path: "/api/pause", body: { paused: true } }]);
  assert.deepEqual(rig.flashes, ["Team paused — current runs finish"]);
});

test("clicking the pause badge while its menu is open closes the menu instead of posting", () => {
  const rig = pauseRig();
  rig.fire(rig.badge());
  assert.equal(rig.wrapChildren.length, 1, "the first click opened the menu");
  const before = rig.closeCalls();
  rig.fire(rig.badge());
  // The pauseMenuOpen guard routes the second click to closeMenus, not to another open or a
  // pause POST; the popover is appended exactly once either way.
  assert.equal(rig.closeCalls(), before + 1, "the open-menu arm routes to closeMenus");
  assert.deepEqual(rig.asks, [], "a closed menu posts no pause");
  assert.equal(rig.wrapChildren.length, 1, "no second menu popover is built");
});

test("a click with a non-Element target never reaches the delegation", () => {
  const rig = pauseRig();
  // A plain object wearing a closest(): without onClick's instanceof-Element guard this target
  // would sail through and open the menu from a click no browser could produce.
  const prevented = rig.fire({ closest: () => ({}) });
  assert.equal(prevented, 0, "the guard skips the handlers before any arm runs");
  assert.equal(rig.wrapChildren.length, 0);
  assert.deepEqual(rig.asks, []);
});
