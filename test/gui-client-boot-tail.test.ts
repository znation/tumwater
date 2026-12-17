// The dashboard's boot-tail seam — GUI_CLIENT_BOOT_JS's five terminal statements
// (`composerHint();`, `attachReportTip();`, `route();`, `refreshToday(true);`,
// `pollLoop();`): the calls that turn the painted dashboard HTML into a running
// page — the composer hint paints, the report tip attaches, the initial hash
// routes to its view, today's report fetches, and the one-second poll chain
// starts. Each callee has a pin of its own — route() in test/gui-client-boot.test.ts,
// the poll chain and pollSignal's bound in test/gui.test.ts, attachReportTip in
// test/gui-client-report.test.ts, the #prompthint paint in
// test/gui-client-composer.test.ts — but no test fired the sequence itself: a test/
// grep for "refreshToday(true)" and "composerHint()" finds no file, so deleting a
// call, reordering the sequence, or dropping the forced stats flag left the painted
// page half-booted with every suite green. This file joins the tail to the calls it
// drives the way test/gui-client-boot-themetoggle.test.ts extracts the themetoggle
// listener: it lifts the blob's terminal five statements into a new Function scope
// whose five parameters are recording stand-ins, fires the sequence — pinning the
// five-call order with the stats fetch forced against the unforced
// refreshToday(false) its event-driven sibling makes, route() ahead of pollLoop() —
// and the tail as the blob's terminal sequence with each call occurring once. It
// edits no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";

/** The boot tail — GUI_CLIENT_BOOT_JS's last five statements, extracted anchored on
 * its unique `\n  composerHint();` opener (the string `composerHint();` occurs once
 * in the blob) and running to the blob's end (`[\s\S]*$`). The tail sits after the
 * blob's only marked region (view-routing:start/end) and after every listener, so
 * the rig regexes GUI_CLIENT_BOOT_JS directly, as the themetoggle, viewnav and
 * keydown rigs do. A rename or deletion that loses the anchor leaves this empty and
 * the rig's assert reddens the way clientRegion throws on a missing region. */
const TAIL = (/\n  composerHint\(\);[\s\S]*$/.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The five call strings the tail holds, in the blob's order — the sequence arm 1
 * fires and the terminal-sequence arm's per-line list deep-equals. */
const TAIL_CALLS = [
  "composerHint();",
  "attachReportTip();",
  "route();",
  "refreshToday(true);",
  "pollLoop();",
] as const;

interface TailRig {
  fire(): void;
  calls: unknown[][];
}

/** Builds the rig: the extracted tail alone in one new Function scope whose five
 * parameters are the five called names, each argument a recorder pushing its name —
 * and refreshToday's force argument — into one shared call log. The tail holds no
 * await and the recorders return undefined, so firing completes synchronously. */
function buildRig(): TailRig {
  assert.ok(TAIL.length > 0, "no boot tail found in GUI_CLIENT_BOOT_JS");
  const calls: unknown[][] = [];
  const record = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); };
  const run = new Function(
    "composerHint", "attachReportTip", "route", "refreshToday", "pollLoop", TAIL,
  ) as (...args: unknown[]) => void;
  return {
    fire: () => {
      run(
        record("composerHint"), record("attachReportTip"), record("route"),
        record("refreshToday"), record("pollLoop"),
      );
    },
    calls,
  };
}

test("the boot tail fires all five terminal calls in order, the stats fetch forced", () => {
  const rig = buildRig();
  rig.fire();
  // The blob's boot contract: the hint and the tip attach before the first route,
  // route() runs ahead of pollLoop() (the view-routing region's route() comment
  // names the order), and the boot fetch forces the stats fetch past the throttle
  // (`if (todayLoading || (!force && Date.now() - todayAt < 20000)) return;`,
  // src/ui/gui/gui-client-team.ts) its event-driven sibling's unforced
  // refreshToday(false) (onNewEvents, the blob's poll region) leaves unforced.
  assert.deepEqual(rig.calls, [
    ["composerHint"],
    ["attachReportTip"],
    ["route"],
    ["refreshToday", true],
    ["pollLoop"],
  ]);
});

test("the tail is the blob's terminal sequence, each call occurring exactly once", () => {
  assert.ok(TAIL.length > 0, "no boot tail found in GUI_CLIENT_BOOT_JS");
  // The match runs to the blob's end: the tail is GUI_CLIENT_BOOT_JS's last
  // characters, so nothing follows it to boot the page a second way.
  assert.ok(GUI_CLIENT_BOOT_JS.endsWith(TAIL), "the extracted tail does not end the blob");
  for (const call of TAIL_CALLS) {
    assert.equal(
      GUI_CLIENT_BOOT_JS.split(call).length - 1, 1,
      `the blob does not hold ${call} exactly once`,
    );
  }
  // The extracted slice is the five two-space-indented calls, in order; the
  // anchor's leading newline trims to an empty first line, which drops out.
  assert.deepEqual(
    TAIL.split("\n").map((line) => line.trim()).filter((line) => line.length > 0),
    [...TAIL_CALLS],
  );
});
