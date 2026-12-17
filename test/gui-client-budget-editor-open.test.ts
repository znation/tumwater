import test from "node:test";
import assert from "node:assert/strict";
import { byId, clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The cap editor's open side, pinned whole: the budget-edit region's openBudgetEditor fires
// over a rig that injects openPopover as a recorder and loads the served script's real
// renderBudgetBadge/budgetCardHtml chain, so the guard arms, the cap prefill, the hint arms,
// the focus/select pair and the open editor's hold on the badge slot are each observable.
// The save side stays pinned in test/gui-client-budget-payload.test.ts and the act "budget"
// delegation in test/gui-client-run-act-delegates.test.ts. This file creates no src change
// and edits no existing file.

interface PopOpen {
  wrapId: string;
  opts: { role: string; label: string; html: string; onClosed: () => void };
}

interface BudgetEditorFns {
  openBudgetEditor(): void;
  renderBudgetBadge(d: unknown): void;
}

// One rig per arm: the format region for fmtUsd (the hint's money) and the budget-edit region
// for the act plus the real renderBudgetBadge chain. openPopover records instead of popping,
// $ is byId over the cap input's { focus, select } recorders, paintPanel records the slot
// writes, and the region's two top-level registrations — the badge click toggle and the
// Enter-keydown save — are consumed by their injected stand-ins and never fired.
function editorScope(lastStatus: unknown): {
  scope: BudgetEditorFns;
  pops: PopOpen[];
  paints: Array<{ id: string; html: string }>;
  focusCalls: Array<unknown>;
  selectCalls: () => number;
} {
  const pops: PopOpen[] = [];
  const paints: Array<{ id: string; html: string }> = [];
  const focusCalls: Array<unknown> = [];
  let selectCalls = 0;
  const scope = clientScope<BudgetEditorFns>(
    ["format", "budget-edit"],
    ["openBudgetEditor", "renderBudgetBadge"],
    {
      openPopover: (wrapId: string, opts: PopOpen["opts"]) => void pops.push({ wrapId, opts }),
      $: byId({
        budgetinput: {
          focus: (o: unknown) => void focusCalls.push(o),
          select: () => void selectCalls++,
        },
      }),
      document: { addEventListener: () => {} },
      onClick: () => {},
      paintPanel: (id: string, html: string) => void paints.push({ id, html }),
      icon: iconStub,
      lastStatus,
    },
  );
  return { scope, pops, paints, focusCalls, selectCalls: () => selectCalls };
}

test("openBudgetEditor with no lastStatus records no dialog, no focus and no select — the guard's no-payload arm", () => {
  const rig = editorScope(null);
  rig.scope.openBudgetEditor();
  assert.equal(rig.pops.length, 0, "no payload opens no dialog");
  assert.equal(rig.focusCalls.length, 0);
  assert.equal(rig.selectCalls(), 0);
});

test("openBudgetEditor with a payload carrying no budget block records no dialog — the guard's missing-budget arm", () => {
  const rig = editorScope({ teamAlerts: [] });
  rig.scope.openBudgetEditor();
  assert.equal(rig.pops.length, 0, "a payload with no budget block opens no dialog");
  assert.equal(rig.focusCalls.length, 0);
  assert.equal(rig.selectCalls(), 0);
});

test("openBudgetEditor over a free team's budget records no dialog — the guard's free arm, whose card carries no editor", () => {
  const rig = editorScope({ budget: { capUsd: 0, spentUsd: 3.2, free: true } });
  rig.scope.openBudgetEditor();
  assert.equal(rig.pops.length, 0, "the free team's badge is the Free models card, with no editor to open");
  assert.equal(rig.focusCalls.length, 0);
  assert.equal(rig.selectCalls(), 0);
});

test("openBudgetEditor over a capped team opens the budgetwrap dialog pre-filled with the cap, holds the slot while open and releases it on onClosed", () => {
  const lastStatus = { budget: { capUsd: 50, spentUsd: 12.5, fallback: true, free: false } };
  const rig = editorScope(lastStatus);
  rig.scope.openBudgetEditor();

  // The dialog: the budgetwrap slot, the role and label, and the html's cap prefill and hint.
  assert.equal(rig.pops.length, 1, "one dialog per open");
  assert.equal(rig.pops[0]!.wrapId, "budgetwrap");
  assert.equal(rig.pops[0]!.opts.role, "dialog");
  assert.equal(rig.pops[0]!.opts.label, "Daily spend cap");
  const html = rig.pops[0]!.opts.html;
  assert.match(html, /value='50'/, "the cap input prefills the current cap");
  assert.match(html, /placeholder='no cap'/);
  assert.ok(html.includes("Spent today: $12.50"), "the hint names the day's spend through fmtUsd");
  assert.ok(html.includes("switch to the free fallback model"), "the fallback team's hint arm");

  // The focus pair: one focus({ preventScroll: true }) and one select per open.
  assert.equal(rig.focusCalls.length, 1);
  assert.deepEqual(rig.focusCalls[0], { preventScroll: true });
  assert.equal(rig.selectCalls(), 1);

  // The slot hold: the open editor owns the badge slot, so renderBudgetBadge paints nothing.
  rig.scope.renderBudgetBadge(lastStatus);
  assert.equal(rig.paints.length, 0, "the open editor owns the slot until save or cancel");

  // The release: onClosed clears the flag and repaints the spend card, and further fires paint.
  rig.pops[0]!.opts.onClosed();
  assert.equal(rig.paints.length, 1, "onClosed repaints the slot once");
  assert.equal(rig.paints[0]!.id, "budgetwrap");
  assert.match(rig.paints[0]!.html, /id='budgetbadge'/, "the repaint carries the spend card");
  rig.scope.renderBudgetBadge(lastStatus);
  assert.equal(rig.paints.length, 2, "the flag cleared — a further render paints again");
});

test("openBudgetEditor over an uncapped team pre-fills the cap input empty and hints the pause consequence", () => {
  const rig = editorScope({ budget: { capUsd: 0, spentUsd: 0, fallback: false, free: false } });
  rig.scope.openBudgetEditor();
  assert.equal(rig.pops.length, 1, "the uncapped team's badge carries the editor");
  const html = rig.pops[0]!.opts.html;
  assert.match(html, /value=''/, "the no-cap prefill is empty");
  assert.ok(html.includes("Spent today: $0.00"));
  assert.ok(html.includes("At the cap the roles pause until midnight"), "the non-fallback hint arm names pause");
  assert.equal(rig.focusCalls.length, 1);
  assert.deepEqual(rig.focusCalls[0], { preventScroll: true });
  assert.equal(rig.selectCalls(), 1);
});
