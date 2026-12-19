import test from "node:test";
import assert from "node:assert/strict";
import { byId, clientScope } from "./helpers/gui-client-scope.js";

// The cap editor's Enter-to-save wiring: the budget-edit region's top-level
// `document.addEventListener("keydown", …)` (src/ui/gui/gui-client-operator.ts) —
// Enter whose target is the #budgetinput element preventDefaults and runs
// saveBudget. Every other rig injects `document: { addEventListener: () => {} }`,
// so the handler was registered and never fired anywhere: deleting the listener
// left every suite green while Enter in the cap editor went dead on the painted
// page. This file captures the handler instead of discarding it and fires
// synthetic keydown events, pinning the three guard arms (Enter key, Element
// target, budgetinput id), the preventDefault, and the saveBudget chain —
// including the badInput refusal that flashes and posts nothing. It creates no
// src change and edits no existing file.

// The rig's Element stand-in: the handler checks `ev.target instanceof Element`,
// so every synthetic target that counts as an element is an instance of this
// class, carrying the id the handler compares against "budgetinput".
class ElementStub {
  readonly id: string;
  constructor(id: string) {
    this.id = id;
  }
}

interface KeydownEvent {
  key: string;
  target: unknown;
  preventDefault: () => void;
}

// One rig per arm: the format/err-message/post-action/shared-operator/budget-edit
// chain runs the real capFieldValue → parseBudgetField → saveBudget → postAction
// chain over injected stand-ins. document.addEventListener captures the keydown
// handler instead of discarding it; $ hands back the cap input record; postJson
// records { path, body }; showFlash captures the painted flash.
function budgetKeyRig(input: { value: string; validity: { badInput: boolean } }) {
  const asks: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  const els: Record<string, unknown> = { budgetinput: input };
  const keydown: Array<(ev: KeydownEvent) => void> = [];
  clientScope<object>(
    ["format", "err-message", "post-action", "shared-operator", "budget-edit"],
    [],
    {
      Element: ElementStub,
      document: {
        addEventListener: (type: string, handler: (ev: KeydownEvent) => void) => {
          if (type === "keydown") keydown.push(handler);
        },
      },
      onClick: () => {},
      $: byId(els),
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        return {};
      },
      showFlash: (m: string) => void flashes.push(m),
      closeMenus: () => {},
      refresh: () => {},
    },
  );
  assert.equal(keydown.length, 1, "the region registers exactly one keydown listener");
  // Fire one event; preventDefault is recorded, and the count returns so an arm
  // that must not prevent can be told apart from one that never ran.
  const fire = (ev: Omit<KeydownEvent, "preventDefault">): number => {
    let prevented = 0;
    const full: KeydownEvent = { ...ev, preventDefault: () => void prevented++ };
    for (const handler of keydown) handler(full);
    return prevented;
  };
  return { asks, flashes, fire };
}

test("Enter over the cap input preventDefaults, posts the parsed cap and toasts the set message", async () => {
  const rig = budgetKeyRig({ value: "25", validity: { badInput: false } });
  const prevented = rig.fire({ key: "Enter", target: new ElementStub("budgetinput") });

  assert.equal(prevented, 1, "the handler swallows Enter's default form action");
  // The ask is saveBudget's contract, pinned shape-identical to the payload rig's:
  // the field's "25" rides as the number 25 on the /api/budget path.
  assert.deepEqual(rig.asks, [{ path: "/api/budget", body: { maxDailyCostUsd: 25 } }]);
  // The postAction success tail: the derived message through the real fmtCap.
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(rig.flashes, ["Daily cap set to $25"]);
});

test("Enter over another field stays inert even with a valid cap input present", () => {
  const rig = budgetKeyRig({ value: "25", validity: { badInput: false } });
  const prevented = rig.fire({ key: "Enter", target: new ElementStub("pausereason") });

  assert.equal(prevented, 0, "a foreign target gets no preventDefault");
  assert.equal(rig.asks.length, 0, "the id guard routes Enter only from the cap input");
});

test("Enter over a non-Element target stays inert — the instanceof guard", () => {
  const rig = budgetKeyRig({ value: "25", validity: { badInput: false } });
  // A plain object wearing the id: without `ev.target instanceof Element` this
  // target would sail through the id check and fire a save.
  const prevented = rig.fire({ key: "Enter", target: { id: "budgetinput" } });

  assert.equal(prevented, 0);
  assert.equal(rig.asks.length, 0, "only a real Element target reaches saveBudget");
});

test("A non-Enter key over the cap input stays inert", () => {
  const rig = budgetKeyRig({ value: "25", validity: { badInput: false } });
  const prevented = rig.fire({ key: "Escape", target: new ElementStub("budgetinput") });

  assert.equal(prevented, 0, "only Enter saves");
  assert.equal(rig.asks.length, 0);
});

test("Enter over a browser-rejected edit flashes the number error and posts nothing", () => {
  // The badInput arm of capFieldValue, reached through the wiring: the guard
  // passed, so Enter is prevented, but the refused field posts no cap.
  const rig = budgetKeyRig({ value: "$25", validity: { badInput: true } });
  const prevented = rig.fire({ key: "Enter", target: new ElementStub("budgetinput") });

  assert.equal(prevented, 1, "the wiring preventDefaults before the field check");
  assert.equal(rig.asks.length, 0, "a refused edit posts nothing");
  assert.deepEqual(rig.flashes, [
    "error: the cap must be a number of 0 or more — leave it empty for no cap",
  ]);
});
