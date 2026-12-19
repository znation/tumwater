// The dashboard's one POST-and-toast step — postAction, in src/ui/gui/gui-client.ts's
// post-action region — pinned over the real region bodies: the failure path, where a
// rejected postJson must paint flashError's "error: <reason>" line and return without
// closing the menus or refreshing, and the success tail, where the flash is followed by
// closeMenus() then refresh(), in that order. Every rig that loads the real post-action
// region (test/gui-client-wake-payload.test.ts, budget-keydown-save, pause-payload,
// abort-all-payload, card-actions-payload, and gui-client.test.ts's wake-later, rowAction
// and pause/stop rigs) injects a postJson that always resolves and closeMenus/refresh as
// no-ops or unread records, so dropping the try/catch, replacing flashError with a raw
// showFlash, dropping the typeof-okMsg dispatch, dropping closeMenus() or refresh(), or
// swapping their order would ship green while a failed POST went unreported across every
// control, a menu stacked atop the next one, or the page stayed stale until the next poll.
// This file runs the err-message and post-action regions in one Function scope through
// test/helpers/gui-client-scope.ts's clientScope — which also serves the real serverMessage
// line — over a postJson the test arms per drive with a served document or a rejection, and
// fires postAction directly. It creates no src change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import { clientScope } from "./helpers/gui-client-scope.js";

/** One drive's postJson answer: a value to throw (the rejection), or a document to resolve
 * (null being the answer postJson's own JSON-parse catch returns when the server sent none). */
type Arm = { mode: "reject"; value: unknown } | { mode: "answer"; value: unknown };

interface PostActionScope {
  postAction: (path: string, body: unknown, okMsg: unknown) => Promise<void>;
  serverMessage: (d: unknown) => string | null;
  flashes: string[];
  order: string[];
  asks: Array<{ path: string; body: unknown }>;
}

/** The rig: the real err-message and post-action regions in one scope, postJson a stand-in
 * armed per drive, showFlash/closeMenus/refresh recorders sharing one order log — the flash
 * text lands in flashes and "flash" in order, the close and refresh calls in order alone. */
function postActionScope(arm: Arm): PostActionScope {
  const flashes: string[] = [];
  const order: string[] = [];
  const asks: Array<{ path: string; body: unknown }> = [];
  const scope = clientScope<Pick<PostActionScope, "postAction" | "serverMessage">>(
    ["err-message", "post-action"],
    ["postAction", "serverMessage"],
    {
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        if (arm.mode === "reject") throw arm.value;
        return arm.value;
      },
      showFlash: (m: string) => {
        flashes.push(m);
        order.push("flash");
      },
      closeMenus: () => { order.push("close"); },
      refresh: () => { order.push("refresh"); },
    },
  );
  return {
    postAction: scope.postAction,
    serverMessage: scope.serverMessage,
    flashes,
    order,
    asks,
  };
}

test("a rejected POST paints flashError's line and returns without closing or refreshing", async () => {
  const rig = postActionScope({ mode: "reject", value: new Error("server said no") });
  // The await resolving is the pin: with the region's try/catch dropped, the rejection would
  // escape postAction and reject this await, reddening the drive.
  await rig.postAction("/api/pause", { role: "feature" }, "Team paused");
  assert.deepEqual(rig.flashes, ["error: server said no"]);
  assert.deepEqual(rig.order, ["flash"], "neither closeMenus nor refresh ran on the failure");
});

test("a non-Error rejection is named through String(err), not read for a .message", async () => {
  const rig = postActionScope({ mode: "reject", value: "boom" });
  await rig.postAction("/api/wake", { role: "feature" }, "woken");
  assert.deepEqual(rig.flashes, ["error: boom"]);
  assert.deepEqual(rig.order, ["flash"]);
});

test("the string okMsg paints its literal even when the served document carries a message", async () => {
  const rig = postActionScope({ mode: "answer", value: { message: "ignored" } });
  await rig.postAction("/api/pause", { role: "feature" }, "Team paused");
  assert.deepEqual(rig.flashes, ["Team paused"], "the served document feeds no flash field");
  assert.deepEqual(rig.asks, [{ path: "/api/pause", body: { role: "feature" } }]);
});

test("the function okMsg paints the served message, falling back on postJson's null answer", async () => {
  const served = postActionScope({ mode: "answer", value: { message: "woken" } });
  await served.postAction("/api/wake", { role: "feature" },
    (d: unknown) => served.serverMessage(d) ?? "every role woken");
  assert.deepEqual(served.flashes, ["woken"]);

  const noJson = postActionScope({ mode: "answer", value: null });
  await noJson.postAction("/api/wake", { role: "feature" },
    (d: unknown) => noJson.serverMessage(d) ?? "every role woken");
  assert.deepEqual(noJson.flashes, ["every role woken"]);
});

test("every success flashes, closes the menus, and refreshes in that order", async () => {
  const stringOk = postActionScope({ mode: "answer", value: {} });
  await stringOk.postAction("/api/pause", {}, "Team paused");
  assert.deepEqual(stringOk.order, ["flash", "close", "refresh"]);

  const fnOk = postActionScope({ mode: "answer", value: null });
  await fnOk.postAction("/api/wake", {},
    (d: unknown) => fnOk.serverMessage(d) ?? "every role woken");
  assert.deepEqual(fnOk.order, ["flash", "close", "refresh"]);
});
