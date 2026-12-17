// The dashboard's click-to-act dispatch seam — GUI_CLIENT_BOOT_JS's one delegated
// `onClick((t, ev) => …)` statement, the page's single bridge from a painted click to
// the calls it drives: a `data-act` ancestor's act/arg dataset into runAct(act, arg)
// with the `|| ""` fallback for an attribute that carries no arg, and — for a click
// with no data-act ancestor — a `[data-open]` row into toggleRole(open.dataset.open),
// skipping the #rolerows roster rows and the [data-rundetail] history drill-down
// buttons whose own handlers own the click. The family's act entries drive
// scope.runAct directly and the paint entries pin the painted attributes, but no test
// fired the dispatcher — deleting the statement, dropping the `|| ""` fallback,
// dropping preventDefault, breaking the data-act branch's return, or dropping either
// exclusion guard deadened the page's whole act surface with every suite green. This
// file joins the statement to the calls it drives the way
// test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL: it lifts the
// dispatcher out of the boot blob, runs it over ESC_LINE plus the click-delegate
// region in a new Function scope with a document stand-in that captures the click
// handler and runAct/toggleRole recorders, and fires synthetic clicks through the
// captured handler — the act/arg handoff with its fallback, the precedence, the drawer
// expansion, both drill-down exclusions, and the inert-click guards. It edits no src
// file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";
import { clientRegion, ESC_LINE } from "./helpers/gui-client-scope.js";

/** The dispatcher statement — the boot blob's one onClick call, extracted anchored on
 * its unique `onClick((t, ev) => {` opening and closing at the first `\n  });` (no
 * line inside the handler's body starts with two spaces followed by `});`), so a
 * rename or reformat that loses the match leaves this empty and the rig's assert
 * reddens the way clientRegion throws on a missing region. */
const DISPATCH =
  (/onClick\(\(t, ev\) => \{[\s\S]*?\n  \}\);/.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** A synthetic click: the target the click-delegate region's instanceof guard reads
 * and the preventDefault counter the dispatcher's branches call. */
interface FakeEv {
  target: unknown;
  preventDefault: () => void;
}

/** The rig's Element stand-in — the class injected as the blob's Element free
 * variable, so the click-delegate region's `ev.target instanceof Element` guard
 * accepts the rig's own synthetic targets and nothing else. closest(selector) answers
 * from the target's selector→answer map: null for a selector the map does not carry. */
class RigElement {
  constructor(private readonly answers: Record<string, unknown>) {}
  closest(selector: string): unknown {
    return this.answers[selector] ?? null;
  }
}

interface BootDispatchRig {
  fire(ev: FakeEv): void;
  runActCalls: unknown[][];
  toggleRoleCalls: unknown[][];
}

/** Builds the rig: the dispatcher statement over ESC_LINE and the click-delegate
 * region in one new Function scope, with the document stand-in capturing the click
 * handler onClick registers and the two recorders standing in for the calls the
 * dispatcher drives. The handler body reaches nothing else: t.closest,
 * ev.preventDefault, the two recorders. */
function buildRig(): BootDispatchRig {
  assert.ok(DISPATCH.length > 0, "no dispatcher statement found in GUI_CLIENT_BOOT_JS");
  const clickHandlers: Array<(ev: FakeEv) => void> = [];
  const runActCalls: unknown[][] = [];
  const toggleRoleCalls: unknown[][] = [];
  const documentStand = {
    addEventListener(type: string, handler: (ev: FakeEv) => void) {
      if (type === "click") clickHandlers.push(handler);
    },
  };
  const runAct = (...args: unknown[]) => { runActCalls.push(args); };
  const toggleRole = (...args: unknown[]) => { toggleRoleCalls.push(args); };
  const code = [ESC_LINE, clientRegion("click-delegate"), DISPATCH].join("\n");
  const run = new Function("document", "Element", "runAct", "toggleRole", code) as (
    doc: unknown, element: unknown, act: unknown, toggle: unknown) => void;
  run(documentStand, RigElement, runAct, toggleRole);
  assert.equal(clickHandlers.length, 1, "the dispatcher registered no click handler");
  const handler = clickHandlers[0];
  assert.ok(handler, "the captured click handler is missing");
  return { fire: handler, runActCalls, toggleRoleCalls };
}

/** Fires the captured handler over a target and hands back the preventDefault count. */
function fireClick(rig: BootDispatchRig, target: unknown): number {
  let prevents = 0;
  rig.fire({ target, preventDefault: () => { prevents += 1; } });
  return prevents;
}

test("the act arm: a data-act click hands runAct the dataset's act and arg", () => {
  const rig = buildRig();
  const prevents = fireClick(rig, new RigElement({
    "[data-act]": { dataset: { act: "mention", arg: "plans:1" } },
    "[data-open]": null,
  }));
  assert.deepEqual(rig.runActCalls, [["mention", "plans:1"]]);
  assert.deepEqual(rig.toggleRoleCalls, []);
  assert.equal(prevents, 1);
});

test("the fallback arm: a data-act with no arg hands runAct the empty-string arg", () => {
  const rig = buildRig();
  const prevents = fireClick(rig, new RigElement({
    "[data-act]": { dataset: { act: "answer-record" } },
  }));
  assert.deepEqual(rig.runActCalls, [["answer-record", ""]]);
  assert.equal(prevents, 1);
});

test("the precedence arm: the data-act branch's return keeps a matching data-open shut", () => {
  const rig = buildRig();
  const prevents = fireClick(rig, new RigElement({
    "[data-act]": { dataset: { act: "mention", arg: "plans:1" } },
    "[data-open]": { dataset: { open: "feature" } },
  }));
  assert.deepEqual(rig.runActCalls, [["mention", "plans:1"]]);
  assert.deepEqual(rig.toggleRoleCalls, []);
  assert.equal(prevents, 1);
});

test("the open arm: a data-open click with no drill-down ancestor expands the drawer", () => {
  const rig = buildRig();
  const prevents = fireClick(rig, new RigElement({
    "[data-act]": null,
    "[data-open]": { dataset: { open: "feature" } },
    "#rolerows": null,
    "[data-rundetail]": null,
  }));
  assert.deepEqual(rig.toggleRoleCalls, [["feature"]]);
  assert.deepEqual(rig.runActCalls, []);
  assert.equal(prevents, 1);
});

test("the exclusions arm: roster rows and history drill-down buttons keep the drawer shut", () => {
  const rig = buildRig();
  const rosterPrevents = fireClick(rig, new RigElement({
    "[data-act]": null,
    "[data-open]": { dataset: { open: "feature" } },
    "#rolerows": new RigElement({}),
    "[data-rundetail]": null,
  }));
  const detailPrevents = fireClick(rig, new RigElement({
    "[data-act]": null,
    "[data-open]": { dataset: { open: "feature" } },
    "#rolerows": null,
    "[data-rundetail]": new RigElement({}),
  }));
  assert.deepEqual(rig.toggleRoleCalls, []);
  assert.deepEqual(rig.runActCalls, []);
  assert.equal(rosterPrevents, 0);
  assert.equal(detailPrevents, 0);
});

test("the inert arm: an unmatched target and a non-Element target touch nothing", () => {
  const rig = buildRig();
  const unmatchedPrevents = fireClick(rig, new RigElement({}));
  const textPrevents = fireClick(rig, { nodeType: 3 });
  assert.deepEqual(rig.runActCalls, []);
  assert.deepEqual(rig.toggleRoleCalls, []);
  assert.equal(unmatchedPrevents, 0);
  assert.equal(textPrevents, 0);
});
