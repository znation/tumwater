// The dashboard's one feedback channel — showFlash in src/ui/gui/gui-client.ts's DOM_JS,
// between the // show-flash:start and // show-flash:end markers this change adds — pinned
// to the show-and-clear contract it implements. Every flash in the dashboard reaches the
// bar through it: the err-message region's flashError prefixes every catch with "error: ",
// the post-action region's okMsg line carries every write reply, and copyText's two wording
// arms land here. The body had no pin — every test that touches showFlash injects it as a
// recorder — so a swapped delay ternary, a dropped clearTimeout or a flipped className
// ternary reached every viewer with every suite green. The rig runs clientScope over the
// show-flash region with $ over a flash element record and setTimeout/clearTimeout
// recorders (the injected names shadow the globals the body reaches for), and fires the
// three arms: a plain message, an error message, and a replacement fired before the first
// timer runs. Expected values are the body's own literals — never computed by calling it.

import test from "node:test";
import assert from "node:assert/strict";
import { byId, clientScope } from "./helpers/gui-client-scope.js";

interface TimerRecord { fn: () => void; ms: number }

/** The show-flash rig: clientScope(["show-flash"], ["showFlash"], inject) with $ answering
 * the flash element record and the two timer globals as recorders. setTimeout pushes
 * { fn, ms } and returns the record as the handle; clearTimeout pushes the handle it was
 * given. flashTimer is the region's own state, so a replacement fire clears the previous
 * handle through the recorder rather than a real clock. */
function flashRig(): {
  el: { textContent: string; className: string };
  timers: TimerRecord[];
  cleared: unknown[];
  flash(msg: string): void;
} {
  const el = { textContent: "", className: "" };
  const timers: TimerRecord[] = [];
  const cleared: unknown[] = [];
  const scope = clientScope<{ showFlash: (msg: string) => void }>(
    ["show-flash"],
    ["showFlash"],
    {
      $: byId({ flash: el }),
      setTimeout: (fn: () => void, ms: number) => { const t = { fn, ms }; timers.push(t); return t; },
      clearTimeout: (h: unknown) => { cleared.push(h); },
    },
  );
  return { el, timers, cleared, flash: (msg) => scope.showFlash(msg) };
}

test("show-flash: a plain message paints the toast and schedules a 3500 ms clear", () => {
  const rig = flashRig();
  rig.flash("Copied: tumwater start");
  assert.equal(rig.el.textContent, "Copied: tumwater start");
  assert.equal(rig.el.className, "toast");
  assert.equal(rig.timers.length, 1);
  assert.equal(rig.timers[0]!.ms, 3500);
  rig.timers[0]!.fn();
  assert.equal(rig.el.textContent, "");
});

test("show-flash: an error message paints the error toast and schedules a 7000 ms clear", () => {
  const rig = flashRig();
  rig.flash("error: boom");
  assert.equal(rig.el.textContent, "error: boom");
  assert.equal(rig.el.className, "toast error");
  assert.equal(rig.timers.length, 1);
  assert.equal(rig.timers[0]!.ms, 7000);
});

test("show-flash: a second flash disarms the first timer and replaces the message", () => {
  const rig = flashRig();
  rig.flash("Copied: one");
  const first = rig.timers[0]!;
  rig.flash("Copied: two");
  // The first fire's handle is disarmed exactly once — a dropped clearTimeout would leave
  // the stale timer to wipe the second message mid-window.
  assert.equal(rig.cleared.filter((h) => h === first).length, 1);
  assert.equal(rig.timers.length, 2);
  assert.equal(rig.timers[0]!.ms, 3500);
  assert.equal(rig.timers[1]!.ms, 3500);
  assert.equal(rig.el.textContent, "Copied: two");
  rig.timers[1]!.fn();
  assert.equal(rig.el.textContent, "");
});
