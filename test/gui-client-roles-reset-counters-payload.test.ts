// The dashboard's payload-to-render seam for the Roles card's per-row "Reset counters"
// control — the reset-counters arm of rowAction in src/ui/gui/gui-client-roles.ts's
// row-actions region — the ask the control actually posts ({ path, body: { role } }), fed
// through fakeReq into the very handleResetCounters the route table names
// (src/gui/gui-routes.ts), over a seeded repo root, and the documents the handler serves
// answered back into the rig's postJson stand-in so the real postAction paints the served
// sentence as the flash. Each half is pinned in isolation elsewhere — the client side against
// a hand-built { ok, message } answer (test/gui-client.test.ts's row-action rig), the
// all-roles `{}` body through the card header's resetall listener
// (test/gui-client-card-actions-payload.test.ts), the handler over a live server with
// hand-built bodies (test/gui-operator.test.ts) — but no test feeds the per-role row's
// recorded ask into the handler or answers the served document back into the rig. The `role`
// field is the join's risk point: handleResetCounters reads read.role and, when it is
// undefined, defaults to every configured role — so a body that drops or renames `role`
// zeroes the whole team and names every role in the flash, where the row's one-role reset
// must zero and name exactly one. A one-sided path rename, a `role`-field rename, or a
// message-field rename ships green while the row control deadens or zeroes the wrong scope;
// this file reddens instead. It creates one new test file: no src, no existing test, no docs.

import test from "node:test";
import assert from "node:assert/strict";
import { handleResetCounters } from "../src/gui/gui-endpoint-commands.js";
import { buildGuiRoutes } from "../src/gui/gui-routes.js";
import { resetRequestPath } from "../src/paths.js";
import { initProject } from "../src/init/init.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope, type RecordedAsk } from "./helpers/gui-client-scope.js";

// The served documents' contract sentences, hand-written from handleResetCounters's sendJson
// and requestResetCounters's return contract — never copied from a response the code under
// test produced. The offline root carries no orchestrator marker, so the confirmation carries
// applyClause's not-running branch.
const HIT_MESSAGE =
  "counters reset for feature — takes effect on the next `tumwater start` (tumwater is not running)";
// The refusal's head: requireRole's unknown-id line over the seeded root's catalog, which
// starts "feature, bugfix" (the list test/gui-operator.test.ts regex-pins).
const REFUSAL_HEAD = 'unknown role "nope" (valid ids: ';
// The row's bare fallback wording — never a success flash: the served document's own message
// always answers it.
const FALLBACK = "feature: done";
// The two roles' seeded run counts: the scope proof — a scoped reset zeroes feature and
// leaves bugfix at its seed, an all-roles default would zero both.
const FEATURE_RUNS = 7;
const BUGFIX_RUNS = 3;

// The rig's postJson answer: the status and document the stand-in replies with (or rejects
// with, for a non-2xx). The test mutates the properties per arm — the stand-in's closure
// holds this object, so reassigning it would leave the closure reading the original.
interface ResetServe { status: number; doc: unknown }

interface ResetRig {
  asks: RecordedAsk[];
  flashes: string[];
  state: ResetServe;
  rowAction(action: string, role: string): Promise<void>;
  abortConfirming(role: string): boolean;
}

/** The row-action rig: the region chain and injection set test/gui-client.test.ts's
 * "a role's controls post explicit states…" test already runs — the format, err-message,
 * post-action and row-actions regions exporting rowAction — with the postJson stand-in
 * recording { path, body } and answering from the mutable serve state, mirroring the live
 * postJson path: a 2xx resolves with the served document, a non-2xx rejects with apiError's
 * wrapper over the status and the served error string, which postAction's catch paints
 * through flashError's "error: " form. The remaining injections are the existing rig's
 * no-ops, so the real postAction and flashError run. */
function resetRig(): ResetRig {
  const asks: RecordedAsk[] = [];
  const flashes: string[] = [];
  const state: ResetServe = { status: 200, doc: {} };
  const scope = clientScope<{
    rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
    abortConfirming(role: string): boolean;
  }>(["format", "err-message", "post-action", "row-actions"], ["rowAction", "abortConfirming"], {
    closeMenus: () => {},
    postJson: async (path: string, body: unknown): Promise<unknown> => {
      asks.push({ path, body });
      if (state.status >= 200 && state.status < 300) return state.doc;
      const served = state.doc as { error?: unknown } | null;
      const detail = served && typeof served.error === "string" ? served.error : String(state.doc);
      throw new Error(path + " failed: HTTP " + state.status + (detail ? " — " + detail : ""));
    },
    showFlash: (m: string) => { flashes.push(m); },
    refresh: () => {},
    rerender: () => {},
    setTarget: () => {},
    focusComposer: () => {},
    setTimeout: () => 0,
  });
  return {
    asks,
    flashes,
    state,
    rowAction: (action, role) => scope.rowAction(action, role),
    abortConfirming: (role) => scope.abortConfirming(role),
  };
}

/** A makeRepo + initProject root carrying no orchestrator marker — requestResetCounters's
 * not-live arm — with two roles' runner state seeded (runs > 0) so the reset's scope is
 * observable: offlineWriteTargets reaches ids with an existing state file, and the scoped
 * reset must zero feature alone. */
async function seededRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "roles reset counters payload test");
  seedRunner(root, "feature", FEATURE_RUNS);
  seedRunner(root, "bugfix", BUGFIX_RUNS);
  return root;
}

function seedRunner(root: string, role: string, runs: number): void {
  const s = freshRunnerState(role);
  s.runs = runs;
  saveRunnerState(root, s);
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleResetCounters
 * the live server routes POST /api/reset-counters to. */
function serveResetCounters(root: string, body: unknown) {
  return captureJson((res) => handleResetCounters(fakeReq(JSON.stringify(body)), res, root));
}

test("the row's reset-counters arm records exactly the ask the route table names — one click, no confirm slot", async () => {
  const root = await seededRoot();
  const rig = resetRig();
  await rig.rowAction("reset-counters", "feature");
  assert.equal(rig.asks.length, 1, "one click records exactly one ask");
  const recorded = rig.asks[0]!;
  assert.deepEqual(recorded, { path: "/api/reset-counters", body: { role: "feature" } });
  const routes = buildGuiRoutes(root, null);
  assert.ok(
    Object.hasOwn(routes, "POST " + recorded.path),
    "the route table holds the recorded path under POST",
  );
  assert.equal(rig.abortConfirming("feature"), false, "the arm arms no confirm slot");
});

test("the real handler answers the recorded ask over the seeded root — the scoped zeroing, the marker, and the bad-role refusal", async () => {
  const root = await seededRoot();
  const rig = resetRig();
  await rig.rowAction("reset-counters", "feature");
  const recordedBody = rig.asks[0]!.body;

  const before = Date.now();
  const hit = await serveResetCounters(root, recordedBody);
  const after = Date.now();
  assert.equal(hit.captured.status, 200);
  assert.deepEqual(hit.data, { ok: true, message: HIT_MESSAGE });
  assert.equal(loadRunnerState(root, "feature").runs, 0, "the named role's counters zeroed");
  assert.equal(
    loadRunnerState(root, "bugfix").runs,
    BUGFIX_RUNS,
    "the other role's counters untouched — a dropped `role` would zero both",
  );
  const marker = readJson<{ at: number; roles: string[] }>(resetRequestPath(root));
  assert.deepEqual(Object.keys(marker), ["at", "roles"], "the marker's own two fields");
  assert.ok(marker.at >= before && marker.at <= after, "`at` rides the call's clock");
  assert.deepEqual(marker.roles, ["feature"], "the marker names exactly the one role");

  // The refusal arm: re-seed so "untouched" means the refusal wrote nothing, then post the
  // recorded body with its role replaced by an unconfigured id — the failures-release
  // precedent's refusal-body mutation.
  seedRunner(root, "feature", FEATURE_RUNS);
  seedRunner(root, "bugfix", BUGFIX_RUNS);
  const refusalBody = { ...(recordedBody as Record<string, unknown>), role: "nope" };
  const refusal = await serveResetCounters(root, refusalBody);
  assert.equal(refusal.captured.status, 400);
  const servedError = (refusal.data as { error: string }).error;
  assert.ok(servedError.startsWith(REFUSAL_HEAD), "the 400 names the unknown role and the catalog head");
  assert.ok(
    servedError.includes("feature") && servedError.includes("bugfix"),
    "the served ids list the seeded root's catalog",
  );
  assert.equal(loadRunnerState(root, "feature").runs, FEATURE_RUNS, "the refusal leaves feature's counters");
  assert.equal(loadRunnerState(root, "bugfix").runs, BUGFIX_RUNS, "the refusal leaves bugfix's counters");
});

test("the served documents answer back into the rig — the 200's message verbatim, the 400 through apiError's wrapper", async () => {
  const root = await seededRoot();
  const rig = resetRig();
  await rig.rowAction("reset-counters", "feature");
  const recordedBody = rig.asks[0]!.body;
  const hit = await serveResetCounters(root, recordedBody);
  const refusal = await serveResetCounters(
    root,
    { ...(recordedBody as Record<string, unknown>), role: "nope" },
  );
  assert.equal(hit.captured.status, 200);
  assert.equal(refusal.captured.status, 400);
  const servedError = (refusal.data as { error: string }).error;

  // The answer-back: the serve state set per arm and the arm re-fired, so the real postAction
  // paints from the served documents themselves — mutate the state's properties, never the
  // object the stand-in's closure holds.
  rig.state.status = 200;
  rig.state.doc = hit.data;
  await rig.rowAction("reset-counters", "feature");
  assert.deepEqual(rig.asks.at(-1), { path: "/api/reset-counters", body: { role: "feature" } });
  assert.equal(rig.flashes.at(-1), HIT_MESSAGE, "the served message verbatim");
  assert.notEqual(rig.flashes.at(-1), FALLBACK, "the row's bare fallback never paints");

  rig.state.status = 400;
  rig.state.doc = refusal.data;
  await rig.rowAction("reset-counters", "feature");
  assert.equal(
    rig.flashes.at(-1),
    "error: /api/reset-counters failed: HTTP 400 — " + servedError,
    "the refusal paints apiError's wrapper over the served error",
  );

  for (const flash of rig.flashes) {
    assert.ok(!flash.includes("undefined"), "no flash carries a dropped field: " + flash);
  }
});
