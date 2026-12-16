import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleBudget } from "../src/gui/gui-endpoint-commands.js";
import { configPath } from "../src/paths.js";
import { initProject } from "../src/init/init.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { byId, clientScope, iconStub } from "./helpers/gui-client-scope.js";

// The dashboard's budget badge editor seam, joined both ways: the body saveBudget actually
// records through the operatorScope rig is fed into the very handleBudget the live server
// routes POST /api/budget to (src/gui/gui-routes.ts), and the documents those handler's
// served 200s carry are answered back into a second rig so the painted flash reads the
// served document's own `unchanged` field. The two halves are each pinned in isolation
// elsewhere — the client's recorded asks against a hand-built reply (test/gui-client.test.ts's
// cap-editor tests), the handler against hand-built bodies over a live server
// (test/gui-operator.test.ts's POST /api/budget pin) — so a one-sided shape change would
// leave every suite green while the cap editor silently degrades: renaming `maxDailyCostUsd`
// in handleBudget's body read leaves the editor posting into a handler reading undefined (every
// Save answers 400 and the cap never changes), renaming the "/api/budget" path string leaves
// the recorded ask and the route table disagreeing, and renaming `unchanged` in unchangedFlag's
// spread paints "Daily cap set to $25" where the operator should see the "already — nothing
// saved" wording. This file reddens instead. It creates no src change and edits no existing
// file.

interface CapEditorFns {
  parseBudgetField(raw: string): { ok: true; value: number } | { ok: false; error: string };
  capFieldValue(input: { value: string; validity: { badInput: boolean } }): number | undefined;
  saveBudget(): Promise<void>;
}

// The operatorScope rig of test/gui-client.test.ts, narrowed to the cap editor's three names:
// the same region chain — so the real postAction runs over the injected postJson — and the
// same injection set. postJson records { path, body } and answers from `state.doc`, the test's
// per-arm answer; showFlash captures the painted flash.
function budgetScope(): {
  scope: CapEditorFns;
  asks: Array<{ path: string; body: unknown }>;
  flashes: string[];
  els: Record<string, unknown>;
  state: { doc: unknown };
} {
  const asks: Array<{ path: string; body: unknown }> = [];
  const flashes: string[] = [];
  const els: Record<string, unknown> = {};
  const state: { doc: unknown } = { doc: {} };
  const scope = clientScope<CapEditorFns>(
    [
      "format",
      "err-message",
      "post-action",
      "click-delegate",
      "shared-operator",
      "budget-edit",
      "pause-control",
      "stop-control",
    ],
    ["parseBudgetField", "capFieldValue", "saveBudget"],
    {
      document: {
        addEventListener: () => {},
        createElement: () => ({ setAttribute() {}, remove() {} }),
      },
      $: byId(els),
      paintPanel: () => true,
      lastPaint: {},
      icon: iconStub,
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        return state.doc;
      },
      showFlash: (m: string) => void flashes.push(m),
      closeMenus: () => {},
      refresh: () => {},
      openMenu: null,
      lastStatus: null,
    },
  );
  return { scope, asks, flashes, els, state };
}

// A makeRepo + initProject root: its defaultConfig carries maxDailyCostUsd 50, so a posted 25
// is a change and the same cap served again is the no-op — the fixture test/gui-operator.test.ts's
// POST /api/budget pin uses.
async function budgetRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "gui budget payload test");
  return root;
}

// The serveBudget idiom: the recorded ask's exact body through fakeReq(JSON.stringify(body))
// into the handler over captureJson — the config-write seam's serve helper, for /api/budget.
function serveBudget(root: string, body: unknown) {
  return captureJson((res) => handleBudget(fakeReq(JSON.stringify(body)), res, root));
}

test("saveBudget's recorded asks land the parsed cap on disk through handleBudget", async () => {
  const root = await budgetRoot();
  const { scope, asks, els, state } = budgetScope();
  state.doc = {}; // this arm asserts the ask, not the flash

  // Whole dollars: the cap input's "25" rides the ask as the number 25.
  els.budgetinput = { value: "25", validity: { badInput: false } };
  await scope.saveBudget();
  assert.equal(asks.length, 1, "one ask per Save");
  assert.deepEqual(asks[0], { path: "/api/budget", body: { maxDailyCostUsd: 25 } });
  const whole = await serveBudget(root, asks[0]!.body);
  assert.equal(whole.captured.status, 200);
  assert.deepEqual(whole.data, { ok: true, maxDailyCostUsd: 25 }, "the changed serve has no unchanged key");
  // The write the client's ask produced lands on disk — the parsed number, not the text.
  assert.equal((readJson(configPath(root)) as { maxDailyCostUsd: number }).maxDailyCostUsd, 25);

  // Fractional dollars keep their cents through the ask and onto the disk.
  els.budgetinput = { value: "12.34", validity: { badInput: false } };
  await scope.saveBudget();
  assert.deepEqual(asks[1], { path: "/api/budget", body: { maxDailyCostUsd: 12.34 } });
  const frac = await serveBudget(root, asks[1]!.body);
  assert.equal(frac.captured.status, 200);
  assert.deepEqual(frac.data, { ok: true, maxDailyCostUsd: 12.34 });
  assert.equal((readJson(configPath(root)) as { maxDailyCostUsd: number }).maxDailyCostUsd, 12.34);

  // The clear arm: a cleared type=number field means no cap — the ask carries 0 and the
  // disk follows.
  els.budgetinput = { value: "", validity: { badInput: false } };
  await scope.saveBudget();
  assert.deepEqual(asks[2], { path: "/api/budget", body: { maxDailyCostUsd: 0 } });
  const clear = await serveBudget(root, asks[2]!.body);
  assert.equal(clear.captured.status, 200);
  assert.deepEqual(clear.data, { ok: true, maxDailyCostUsd: 0 });
  assert.equal((readJson(configPath(root)) as { maxDailyCostUsd: number }).maxDailyCostUsd, 0);
});

test("the same cap served a second time answers unchanged: true and leaves the bytes unmoved", async () => {
  const root = await budgetRoot();
  const { scope, asks, els, state } = budgetScope();
  state.doc = {};
  els.budgetinput = { value: "25", validity: { badInput: false } };
  await scope.saveBudget();
  assert.deepEqual(asks[0], { path: "/api/budget", body: { maxDailyCostUsd: 25 } });
  // First serve: the cap changes off the init default of 50.
  const first = await serveBudget(root, asks[0]!.body);
  assert.equal(first.captured.status, 200);
  assert.deepEqual(first.data, { ok: true, maxDailyCostUsd: 25 });
  // The repeat of the same ask writes nothing: unchanged: true, bytes identical.
  const bytes = readFileSync(configPath(root), "utf8");
  const repeat = await serveBudget(root, asks[0]!.body);
  assert.equal(repeat.captured.status, 200);
  assert.deepEqual(repeat.data, { ok: true, maxDailyCostUsd: 25, unchanged: true });
  assert.equal(readFileSync(configPath(root), "utf8"), bytes, "the no-op's bytes stay identical");
});

test("the served documents answered back into the rig paint the cap flashes from their own fields", async () => {
  const root = await budgetRoot();
  // The record rig exists to produce the ask (its postJson answers an empty object and its
  // flash is ignored); the answer rig exists to paint the flash off the served document.
  const record = budgetScope();
  record.state.doc = {};
  const answer = budgetScope();

  // One arm: drive a Save through the record rig, serve the recorded ask through handleBudget
  // over root, then answer the served document itself back into the answer rig.
  async function arm(typed: string): Promise<string> {
    record.els.budgetinput = { value: typed, validity: { badInput: false } };
    const recorded = record.asks.length;
    await record.scope.saveBudget();
    const ask = record.asks[recorded]!;
    assert.equal(ask.path, "/api/budget", "every arm posts the budget path");
    const served = await serveBudget(root, ask.body);
    assert.equal(served.captured.status, 200);
    answer.state.doc = served.data; // the served document itself — never a hand-built reply
    answer.els.budgetinput = { value: typed, validity: { badInput: false } };
    const painted = answer.flashes.length;
    await answer.scope.saveBudget();
    assert.equal(answer.flashes.length, painted + 1, "the answer-back paints exactly one flash");
    return answer.flashes[painted]!;
  }

  // The changed cap off a real write (the root's 50 moves to 25).
  assert.equal(await arm("25"), "Daily cap set to $25");
  // The same cap served a second time: the served document carries unchanged: true, and the
  // flash reads that field — the "already" wording, not the set wording.
  assert.equal(await arm("25"), "Daily cap is already $25 — nothing saved");
  // Fractional cents keep their wording.
  assert.equal(await arm("12.34"), "Daily cap set to $12.34");
  // The cleared field: no cap, served and flashed as removal.
  assert.equal(await arm(""), "Daily cap removed");
  // And the zero cap served again carries unchanged: true off the no-op write.
  assert.equal(await arm(""), "Daily cap is already removed — nothing saved");
});
