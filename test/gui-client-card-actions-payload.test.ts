// The dashboard's payload-to-render seam for the Roles card header's two all-roles buttons —
// the $("wakeall") and $("resetall") click listeners the card-actions region of
// src/ui/gui/gui-client-roles.ts registers — the asks those controls actually post, fed into
// the very handleWake and handleResetCounters the live server routes POST /api/wake and
// POST /api/reset-counters to (src/gui/gui-routes.ts), and the documents those handlers serve
// answered back into the flashes the client paints. Each half is pinned in isolation elsewhere
// — the client side against hand-built replies or source-text regexes
// (test/gui-client.test.ts's wake-later pin, test/docs-cli-control-actions.test.ts's resetall
// listener match; the wakeall listener driven by no test at all), the served side against
// hand-built bodies over a live server (test/gui-operator.test.ts's wake and reset-counters
// pins) — so a one-sided shape change leaves every suite green while the card-header path
// degrades: renaming "/api/wake" or "/api/reset-counters" in either listener's postAction
// call leaves the recorded asks and the route table disagreeing; renaming the $() id in a
// listener away from the page button's id in src/ui/gui/gui-page.ts breaks the wiring
// silently; renaming the fallback strings or the okMsg callback shape degrades the flashes —
// the served side's pins deep-equal against their own seeds and move with a `message` rename,
// and no pin reads either button's flash. This file reddens instead. It adds two comment-only
// region markers around the two listeners and changes no src behavior.

import test from "node:test";
import assert from "node:assert/strict";
import { handleWake, handleResetCounters } from "../src/gui/gui-endpoint-commands.js";
import { resetRequestPath, wakeRequestPath } from "../src/paths.js";
import { loadConfig } from "../src/config/config.js";
import { initProject } from "../src/init/init.js";
import { freshRunnerState, saveRunnerState } from "../src/runner/runner-state.js";
import { loadRunnerState } from "../src/runner/runner-state-load.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson } from "./helpers/json-read.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";

/** One recorded ask: the path the blob posted and the body it posted. */
interface CardAsk {
  path: string;
  body: unknown;
}

interface CardRig {
  asks: CardAsk[];
  flashes: string[];
  state: { doc: unknown };
  click(id: "wakeall" | "resetall"): Promise<void>;
}

/** The card-header rig: the wake-later rig pattern of test/gui-client-wake-payload.test.ts
 * (the same region chain shape and injection set, the same macrotask fire), with the $
 * handing back per-id stubs that record the click handler instead of echoing the id, and
 * the card-actions region exporting no declarations, so names is []. The record pass answers
 * {} — the fallback wording — until an answer-back rig is served the real document. */
function cardActionsScope(): CardRig {
  const asks: CardAsk[] = [];
  const flashes: string[] = [];
  const state: { doc: unknown } = { doc: {} };
  const listeners = new Map<string, () => void>();
  clientScope<object>(["format", "err-message", "post-action", "card-actions"], [], {
    $: (id: string) => ({
      addEventListener: (type: string, fn: () => void) => {
        assert.equal(type, "click", "the card header's buttons register click listeners");
        listeners.set(id, fn);
      },
    }),
    $$: () => [],
    icon: iconStub,
    openMenu: null,
    openPopover: () => {},
    onClick: () => {},
    closeMenus: () => {},
    postJson: async (path: string, body: unknown) => {
      asks.push({ path, body });
      return state.doc;
    },
    showFlash: (m: string) => void flashes.push(m),
    refresh: () => {},
  });
  assert.ok(
    listeners.has("wakeall") && listeners.has("resetall"),
    "the card-actions region registered both button listeners",
  );
  const click = async (id: "wakeall" | "resetall"): Promise<void> => {
    listeners.get(id)!();
    // The listeners fire postAction without returning it; one macrotask lets the await chain
    // (postJson → showFlash) run to the painted flash.
    await new Promise((r) => setImmediate(r));
  };
  return { asks, flashes, state, click };
}

/** A makeRepo + initProject root carrying no orchestrator marker — both handlers' not-live
 * arm — seeded with the feature state file the reset pin of test/gui-operator.test.ts seeds
 * (runs 7): offlineWriteTargets reaches only ids with an existing state file, so feature is
 * the one counter the all-roles reset can zero. The bare defaults config disables selfcheck
 * and feedback, the two disabled roles the all-roles wake names. */
async function cardActionsRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "card actions payload test");
  const s = freshRunnerState("feature");
  s.runs = 7;
  saveRunnerState(root, s);
  return root;
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleWake /
 * handleResetCounters the live server routes POST /api/wake and POST /api/reset-counters to. */
function serveWake(root: string, body: unknown) {
  return captureJson((res) => handleWake(fakeReq(JSON.stringify(body)), res, root));
}

function serveResetCounters(root: string, body: unknown) {
  return captureJson((res) => handleResetCounters(fakeReq(JSON.stringify(body)), res, root));
}

const messageOf = (data: unknown): string => (data as { message: string }).message;

test("the card header's recorded asks drive handleWake and handleResetCounters in drive order, landing the wake request and the zeroed counters on disk", async () => {
  const root = await cardActionsRoot();
  const rig = cardActionsScope();
  const configured = Object.keys(loadConfig(root).roles);

  // Wake all first: the all-roles immediate wake over the not-live arm. The empty body is
  // the handler's every-configured-role default — the same configuredRoleIds the CLI pin
  // (test/gui-args.test.ts) holds.
  await rig.click("wakeall");
  assert.deepEqual(rig.asks, [{ path: "/api/wake", body: {} }]);
  const wakeBefore = Date.now();
  const wakeServed = await serveWake(root, rig.asks[0]!.body);
  const wakeAfter = Date.now();
  assert.equal(wakeServed.captured.status, 200);
  const wakeMessage = messageOf(wakeServed.data);
  assert.ok(wakeMessage.startsWith("wake requested for "), "the all-roles wake's head");
  assert.ok(
    wakeMessage.includes("takes effect on the next `tumwater start` (tumwater is not running)"),
    "the not-live clause, shape-asserted like the wake entry's all-roles arm",
  );
  assert.ok(
    wakeMessage.includes("selfcheck") && wakeMessage.includes("feedback") && wakeMessage.includes("disabled"),
    "the disabled-role note names the two disabled roles",
  );
  const wakeMarker = readJson<{ at: number; roles: string[] }>(wakeRequestPath(root));
  assert.deepEqual(Object.keys(wakeMarker), ["at", "roles"], "the wake request's own two fields");
  assert.ok(wakeMarker.at >= wakeBefore && wakeMarker.at <= wakeAfter, "`at` rides the call's clock");
  assert.deepEqual(wakeMarker.roles, configured, "the all-roles ask scoped every configured role");
  assert.equal(
    loadRunnerState(root, "feature").runs,
    7,
    "the wake arm clears backoff, not counters — the reset arm's zeroing is its own",
  );

  // Reset counters second: the all-roles zeroing. feature's seeded file is the one
  // offlineWriteTargets can reach, and its counters land at zero.
  await rig.click("resetall");
  assert.deepEqual(rig.asks, [
    { path: "/api/wake", body: {} },
    { path: "/api/reset-counters", body: {} },
  ], "the two asks in drive order");
  const resetBefore = Date.now();
  const resetServed = await serveResetCounters(root, rig.asks.at(-1)!.body);
  const resetAfter = Date.now();
  assert.equal(resetServed.captured.status, 200);
  const resetMessage = messageOf(resetServed.data);
  assert.ok(resetMessage.startsWith("counters reset for "), "the all-roles reset's head");
  assert.ok(
    resetMessage.includes("takes effect on the next `tumwater start` (tumwater is not running)"),
    "the same not-running clause the wake message carries",
  );
  const resetMarker = readJson<{ at: number; roles: string[] }>(resetRequestPath(root));
  assert.deepEqual(Object.keys(resetMarker), ["at", "roles"], "the reset request's own two fields");
  assert.ok(resetMarker.at >= resetBefore && resetMarker.at <= resetAfter, "`at` rides the call's clock");
  assert.deepEqual(resetMarker.roles, configured, "the reset named the same all-roles list");
  assert.equal(loadRunnerState(root, "feature").runs, 0, "the seeded counters zeroed");
});

test("the card-actions rig's flashes read the served documents verbatim — no fallback wording", async () => {
  const root = await cardActionsRoot();
  const configured = Object.keys(loadConfig(root).roles);
  const record = cardActionsScope();
  // The served documents the two clicks produce, in drive order (wake first).
  await record.click("wakeall");
  const wakeDoc = await serveWake(root, record.asks[0]!.body);
  await record.click("resetall");
  const resetDoc = await serveResetCounters(root, record.asks.at(-1)!.body);
  assert.equal(wakeDoc.captured.status, 200);
  assert.equal(resetDoc.captured.status, 200);

  // The answer-back: the served documents themselves, not hand-built replies, paint the
  // flashes — each off its own arm's ask.
  const answer = cardActionsScope();
  answer.state.doc = wakeDoc.data;
  await answer.click("wakeall");
  assert.deepEqual(answer.asks, [{ path: "/api/wake", body: {} }]);
  assert.equal(answer.flashes.at(-1), messageOf(wakeDoc.data), "the wake message verbatim");
  answer.state.doc = resetDoc.data;
  await answer.click("resetall");
  assert.deepEqual(answer.asks.at(-1), { path: "/api/reset-counters", body: {} });
  assert.equal(answer.flashes.at(-1), messageOf(resetDoc.data), "the reset message verbatim");

  // The served messages carry what the bare fallbacks lack: the "for <roles>" tail naming
  // every configured role, and the not-running clause.
  assert.ok(
    messageOf(wakeDoc.data).startsWith("wake requested for " + configured.join(", ") + " — "),
    "the wake message's head names every configured role",
  );
  assert.ok(
    messageOf(resetDoc.data).startsWith("counters reset for " + configured.join(", ") + " — "),
    "the reset message's head names the same list",
  );
  for (const fallback of ["every role woken", "counters reset"]) {
    assert.ok(!answer.flashes.includes(fallback), "the bare fallback never the whole flash: " + fallback);
  }
});
