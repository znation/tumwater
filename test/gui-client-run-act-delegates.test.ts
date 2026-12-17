// The run-act region's four plain-delegation branches — the act === "role", "close",
// "budget" and "copy" arms in src/ui/gui/gui-client-run-act.ts, each a one-line delegation
// (openRole(arg), closeDrawer(), openBudgetEditor(), copyText(arg); the budget arm reads no
// arg) — pinned to the calls they drive. They are the dispatcher's plain doors: the team
// alerts' action buttons (act "role" from src/ui/team-alert-shared.ts, "budget" from
// src/ui/team-alert-status.ts, "copy" from src/ui/team-alert-tail.ts) paint through
// src/ui/gui/gui-client-team.ts's alert-actions shell, and the drawer-head close button's
// data-act="close" in src/ui/gui/gui-page.ts, all arriving through the boot dispatcher's
// runAct(act.dataset.act, act.dataset.arg || "") (src/ui/gui/gui-client-boot.ts). No test
// fires these four acts and openBudgetEditor and copyText have zero test/ mentions, so
// renaming a branch's act string or rewiring its delegate deadens the painted button — the
// alert goes inert, the drawer's X stops closing — with every suite green. Five arms: the
// four acts each record exactly their one delegate call with its exact arg and leave the
// other three recorders empty, and an unknown act records nothing — the region's chain ends
// without a default arm, so a grown default or a loose earlier match would answer acts
// nothing paints. Test-only; one new file, no src and no shared-helper edit.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";
import type { RunActFns } from "./helpers/gui-run-act-scope.js";

// One entry per delegate call: the call's argument list, so a rewire that passes an arg the
// branch reads none of (close or budget) reddens the recording instead of passing on a
// bare call count.
interface DelegateCalls {
  openRole: unknown[][];
  closeDrawer: unknown[][];
  openBudgetEditor: unknown[][];
  copyText: unknown[][];
}

/** The run-act rig for the plain-delegation branches: clientScope(["run-act"], ["runAct"],
 * inject) — the boot pin's chain — over four recorders, one per delegate. The region's other
 * arms resolve their own free identifiers only when executed, and the four fired arms call
 * only their delegate, so the recorders are the arms' whole reach: a second call grown on any
 * branch lands in a recorder here, and a branch rewired to a delegate the rig does not inject
 * throws on the undeclared identifier. */
function delegateRig(): { calls: DelegateCalls; run(act: string, arg: string): void } {
  const calls: DelegateCalls = { openRole: [], closeDrawer: [], openBudgetEditor: [], copyText: [] };
  const scope = clientScope<RunActFns>(["run-act"], ["runAct"], {
    openRole: (...args: unknown[]) => { calls.openRole.push(args); },
    closeDrawer: (...args: unknown[]) => { calls.closeDrawer.push(args); },
    openBudgetEditor: (...args: unknown[]) => { calls.openBudgetEditor.push(args); },
    copyText: (...args: unknown[]) => { calls.copyText.push(args); },
  });
  return { calls, run: (act, arg) => scope.runAct(act, arg) };
}

test("run-act: act 'role' delegates once to openRole with the alert action's arg", () => {
  const rig = delegateRig();
  rig.run("role", "ci");
  assert.deepStrictEqual(rig.calls.openRole, [["ci"]]);
  assert.deepStrictEqual(rig.calls.closeDrawer, []);
  assert.deepStrictEqual(rig.calls.openBudgetEditor, []);
  assert.deepStrictEqual(rig.calls.copyText, []);
});

test("run-act: act 'close' delegates once to closeDrawer with no arg", () => {
  const rig = delegateRig();
  rig.run("close", "");
  assert.deepStrictEqual(rig.calls.closeDrawer, [[]]);
  assert.deepStrictEqual(rig.calls.openRole, []);
  assert.deepStrictEqual(rig.calls.openBudgetEditor, []);
  assert.deepStrictEqual(rig.calls.copyText, []);
});

test("run-act: act 'budget' delegates once to openBudgetEditor, reading no arg", () => {
  const rig = delegateRig();
  // The cap advisories paint the act without an arg; a foreign arg still opens the editor.
  rig.run("budget", "plans:0");
  assert.deepStrictEqual(rig.calls.openBudgetEditor, [[]]);
  assert.deepStrictEqual(rig.calls.openRole, []);
  assert.deepStrictEqual(rig.calls.closeDrawer, []);
  assert.deepStrictEqual(rig.calls.copyText, []);
});

test("run-act: act 'copy' delegates once to copyText with the action's arg", () => {
  const rig = delegateRig();
  rig.run("copy", "tumwater start");
  assert.deepStrictEqual(rig.calls.copyText, [["tumwater start"]]);
  assert.deepStrictEqual(rig.calls.openRole, []);
  assert.deepStrictEqual(rig.calls.closeDrawer, []);
  assert.deepStrictEqual(rig.calls.openBudgetEditor, []);
});

test("run-act: an unknown act falls through the chain and calls no delegate", () => {
  const rig = delegateRig();
  rig.run("no-such-act", "");
  assert.deepStrictEqual(rig.calls, { openRole: [], closeDrawer: [], openBudgetEditor: [], copyText: [] });
});
