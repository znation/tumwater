// The dashboard's payload-to-render seam for the sidebar's wake controls — the Wake later
// menu's choice click and Cancel click, and the roles-table rows' wake / wake-in / wake-cancel
// controls — the asks those controls actually post, fed into the very handleWake and
// handleWakeCancel the live server routes POST /api/wake and POST /api/wake-cancel to
// (src/gui/gui-routes.ts), and the documents those handlers serve answered back into the
// flashes the client paints. Each half is pinned in isolation elsewhere — the client side
// against hand-built replies (test/gui-client.test.ts's wake-later and role-control pins),
// the served side against hand-built bodies over a live server (test/gui-operator.test.ts's
// three wake pins) — so a one-sided shape change leaves every suite green while the wake
// path degrades: renaming `inSeconds` in wakeLater's body build or in wakeInSecondsMs's
// boundedSecondsMs read posts a body the handler reads as an immediate wake — the scheduled
// marker never written, the "wakes in" message never served; renaming `role` in rowAction's
// wake/wake-cancel body build or in requireRole's body read turns a row's role-scoped ask
// into an all-roles one, cancelling every role's wakes when the row named one; renaming the
// "/api/wake" or "/api/wake-cancel" path strings leaves the recorded asks and the route
// table disagreeing; renaming `message` in the handlers' sendJson degrades every flash to
// the client's fallback wording — the gui-operator pins deep-equal the served documents
// against their own seeds and move with the rename. This file reddens instead. It creates
// no src change and edits no existing file.

import test from "node:test";
import assert from "node:assert/strict";
import { handleWake, handleWakeCancel } from "../src/gui/gui-endpoint-commands.js";
import { wakeRequestPath } from "../src/paths.js";
import { loadConfig } from "../src/config/config.js";
import { initProject } from "../src/init/init.js";
import { captureJson, fakeReq } from "./fakes/fake-res.js";
import { makeRepo } from "./fixtures/repo-fixtures.js";
import { readJson, readScheduledWakes } from "./helpers/json-read.js";
import { clientScope, iconStub } from "./helpers/gui-client-scope.js";

/** One recorded ask: the path the blob posted and the body it posted. */
interface WakeAsk {
  path: string;
  body: unknown;
}

interface RowScopeFns {
  rowAction(action: string, role: string, forSeconds?: number): Promise<void>;
}

/** The wake-later rig of test/gui-client.test.ts's "Wake later opens a four-choice menu"
 * pin: the same four-region chain and the same injection set, with a postJson that records
 * { path, body } and answers from the `state.doc` the test sets per arm (the record rig
 * answers {} — the fallback wording — until an answer-back rig is served the real document),
 * a showFlash recorder, and click helpers that fire the region's captured onClick handler at
 * synthetic targets whose closest answers only the named selector. */
function wakeLaterScope(): {
  asks: WakeAsk[];
  flashes: string[];
  state: { doc: unknown };
  clickChoice(wakein: string): Promise<void>;
  clickCancel(): Promise<void>;
} {
  const asks: WakeAsk[] = [];
  const flashes: string[] = [];
  const state: { doc: unknown } = { doc: {} };
  const handlers: Array<(t: unknown, ev: unknown) => void> = [];
  const hit = (sel: string, dataset: Record<string, string> = {}) => ({
    closest: (q: string) => (q === sel ? { dataset } : null),
  });
  clientScope<object>(["format", "err-message", "post-action", "wake-later"], [], {
    $: (id: string) => id,
    $$: () => [],
    icon: iconStub,
    openMenu: null,
    openPopover: () => {},
    onClick: (fn: (t: unknown, ev: unknown) => void) => handlers.push(fn),
    closeMenus: () => {},
    postJson: async (path: string, body: unknown) => {
      asks.push({ path, body });
      return state.doc;
    },
    showFlash: (m: string) => void flashes.push(m),
    refresh: () => {},
  });
  assert.equal(handlers.length, 1, "the wake-later region registered its click handler");
  const fire = async (target: unknown): Promise<void> => {
    handlers[0]!(target, { preventDefault() {} });
    // The handler fires wakeLater / the cancel's postAction without returning them; one
    // macrotask lets the await chain (postJson → showFlash) run to the painted flash.
    await new Promise((r) => setImmediate(r));
  };
  return {
    asks,
    flashes,
    state,
    clickChoice: (wakein: string) => fire(hit("[data-wakein]", { wakein })),
    clickCancel: () => fire(hit("[data-wakecancel]")),
  };
}

/** The row-actions rig of test/gui-client.test.ts's "a role's controls post explicit
 * states" pin: the same four-region chain and injection set, rowAction exported, and the
 * same record-and-answer postJson and flash recorder. */
function rowScope(): {
  scope: RowScopeFns;
  asks: WakeAsk[];
  flashes: string[];
  state: { doc: unknown };
} {
  const asks: WakeAsk[] = [];
  const flashes: string[] = [];
  const state: { doc: unknown } = { doc: {} };
  const scope = clientScope<RowScopeFns>(
    ["format", "err-message", "post-action", "row-actions"],
    ["rowAction"],
    {
      closeMenus: () => {},
      postJson: async (path: string, body: unknown) => {
        asks.push({ path, body });
        return state.doc;
      },
      showFlash: (m: string) => void flashes.push(m),
      refresh: () => {},
      rerender: () => {},
      setTarget: () => {},
      focusComposer: () => {},
      setTimeout: () => 0,
    },
  );
  return { scope, asks, flashes, state };
}

/** A makeRepo + initProject root carrying no orchestrator marker — requestWakeOutcome's
 * not-live arm, which needs no state-file seed (loadRunnerState falls back to fresh state
 * when a role's file is missing). The seeded config is the bare defaults (the template repo
 * ships no tumwater.example.json), so selfcheck and feedback are the two disabled roles an
 * all-roles wake names. */
async function wakeRoot(): Promise<string> {
  const root = makeRepo();
  await initProject(root, "wake payload test");
  return root;
}

/** The recorded body through fakeReq(JSON.stringify(body)) into the very handleWake /
 * handleWakeCancel the live server routes POST /api/wake and POST /api/wake-cancel to. */
function serveWake(root: string, body: unknown) {
  return captureJson((res) => handleWake(fakeReq(JSON.stringify(body)), res, root));
}

function serveWakeCancel(root: string, body: unknown) {
  return captureJson((res) => handleWakeCancel(fakeReq(JSON.stringify(body)), res, root));
}

const messageOf = (data: unknown): string => (data as { message: string }).message;

test("the wake controls' recorded asks drive handleWake and handleWakeCancel in drive order, landing the schedules, the cancels, and Wake-now on disk", async () => {
  const root = await wakeRoot();
  const menu = wakeLaterScope();
  const rows = rowScope();
  const configured = Object.keys(loadConfig(root).roles);

  // The menu's 30-minute choice: the all-roles wake, thirty minutes out. The synthetic
  // target's closest("[data-wakein]") answers the choice's dataset, and the recorded ask
  // carries the dataset's number, not its label.
  await menu.clickChoice("1800");
  assert.deepEqual(menu.asks, [{ path: "/api/wake", body: { inSeconds: 1800 } }]);
  const menuBefore = Date.now();
  const menuServed = await serveWake(root, menu.asks[0]!.body);
  const menuAfter = Date.now();
  assert.equal(menuServed.captured.status, 200);
  const menuMessage = messageOf(menuServed.data);
  assert.ok(menuMessage.startsWith("wake scheduled for "), "the all-roles schedule's head");
  assert.ok(
    menuMessage.includes(
      "— wakes in 30m — tumwater is not running — the next `tumwater start` applies it after the deadline",
    ),
    "the not-live schedule clause, shape-asserted like gui-operator's all-roles pin",
  );
  assert.ok(
    menuMessage.includes("selfcheck") && menuMessage.includes("feedback") && menuMessage.includes("disabled"),
    "the message names the two disabled roles",
  );
  let wakes = readScheduledWakes(root);
  assert.equal(wakes.length, 1, "the menu's ask wrote one scheduled marker");
  assert.deepEqual(Object.keys(wakes[0]!).sort(), ["at", "notBeforeMs", "roles"], "the marker's own fields");
  assert.equal(wakes[0]!.notBeforeMs - wakes[0]!.at, 1_800_000, "the posted thirty minutes, exactly");
  assert.ok(wakes[0]!.at >= menuBefore && wakes[0]!.at <= menuAfter, "`at` rides the call's clock");
  assert.deepEqual(wakes[0]!.roles, configured, "the all-roles ask scoped every configured role");

  // The menu's Cancel: the all-roles cancel over the pending schedule.
  await menu.clickCancel();
  assert.deepEqual(menu.asks.at(-1), { path: "/api/wake-cancel", body: {} });
  const menuCancelled = await serveWakeCancel(root, menu.asks.at(-1)!.body);
  assert.equal(menuCancelled.captured.status, 200);
  assert.deepEqual(menuCancelled.data, { ok: true, message: "cancelled 1 scheduled wake" });
  assert.deepEqual(readScheduledWakes(root), [], "the all-roles cancel emptied the wake directory");

  // The row's wake-in choice: bugfix, an hour out — the role-scoped schedule.
  await rows.scope.rowAction("wake-in", "bugfix", 3600);
  assert.deepEqual(rows.asks, [{ path: "/api/wake", body: { role: "bugfix", inSeconds: 3600 } }]);
  const rowBefore = Date.now();
  const rowServed = await serveWake(root, rows.asks[0]!.body);
  const rowAfter = Date.now();
  assert.equal(rowServed.captured.status, 200);
  assert.deepEqual(rowServed.data, {
    ok: true,
    message: "wake scheduled for bugfix — wakes in 1h — tumwater is not running" +
      " — the next `tumwater start` applies it after the deadline",
  });
  wakes = readScheduledWakes(root);
  assert.equal(wakes.length, 1, "the row's ask wrote one scheduled marker");
  assert.equal(wakes[0]!.notBeforeMs - wakes[0]!.at, 3_600_000, "the posted hour, exactly");
  assert.ok(wakes[0]!.at >= rowBefore && wakes[0]!.at <= rowAfter, "`at` rides the call's clock");
  assert.deepEqual(wakes[0]!.roles, ["bugfix"], "the row's ask scoped only its role");

  // The row's wake-cancel: bugfix's share of the pending wakes.
  await rows.scope.rowAction("wake-cancel", "bugfix");
  assert.deepEqual(rows.asks.at(-1), { path: "/api/wake-cancel", body: { role: "bugfix" } });
  const rowCancelled = await serveWakeCancel(root, rows.asks.at(-1)!.body);
  assert.equal(rowCancelled.captured.status, 200);
  assert.deepEqual(rowCancelled.data, { ok: true, message: "cancelled 1 scheduled wake for bugfix" });
  assert.deepEqual(readScheduledWakes(root), [], "the role-scoped cancel emptied the wake directory");

  // The same cancel over no pending wake: the standing no-op wording.
  await rows.scope.rowAction("wake-cancel", "bugfix");
  assert.deepEqual(rows.asks.at(-1), { path: "/api/wake-cancel", body: { role: "bugfix" } });
  const rowNone = await serveWakeCancel(root, rows.asks.at(-1)!.body);
  assert.equal(rowNone.captured.status, 200);
  assert.deepEqual(rowNone.data, { ok: true, message: "no scheduled wake pending for bugfix" });
  assert.deepEqual(readScheduledWakes(root), [], "still nothing pending");

  // Wake-now on the feature row: the immediate arm writes the wake request, not a schedule.
  await rows.scope.rowAction("wake", "feature");
  assert.deepEqual(rows.asks.at(-1), { path: "/api/wake", body: { role: "feature" } });
  const nowBefore = Date.now();
  const nowServed = await serveWake(root, rows.asks.at(-1)!.body);
  const nowAfter = Date.now();
  assert.equal(nowServed.captured.status, 200);
  assert.deepEqual(nowServed.data, {
    ok: true,
    message: "wake requested for feature — takes effect on the next `tumwater start` (tumwater is not running)",
  });
  const marker = readJson<{ at: number; roles: string[] }>(wakeRequestPath(root));
  assert.deepEqual(Object.keys(marker), ["at", "roles"], "the wake request's own two fields");
  assert.ok(marker.at >= nowBefore && marker.at <= nowAfter, "`at` rides the call's clock");
  assert.deepEqual(marker.roles, ["feature"], "Wake-now named its row's role");
  assert.deepEqual(readScheduledWakes(root), [], "Wake-now wrote no scheduled marker");
});

test("the wake-later rig's flashes read the served documents verbatim — no fallback wording", async () => {
  const root = await wakeRoot();
  const record = wakeLaterScope();
  // The served documents the menu's two asks produce, in drive order.
  await record.clickChoice("1800");
  const schedule = await serveWake(root, record.asks[0]!.body);
  await record.clickCancel();
  const cancel = await serveWakeCancel(root, record.asks.at(-1)!.body);
  assert.equal(cancel.captured.status, 200);

  // The answer-back: the served document itself, not a hand-built reply, paints the flash.
  const answer = wakeLaterScope();
  answer.state.doc = schedule.data;
  await answer.clickChoice("1800");
  assert.deepEqual(answer.asks, [{ path: "/api/wake", body: { inSeconds: 1800 } }]);
  assert.equal(answer.flashes.at(-1), messageOf(schedule.data), "the schedule message verbatim");
  answer.state.doc = cancel.data;
  await answer.clickCancel();
  assert.deepEqual(answer.asks.at(-1), { path: "/api/wake-cancel", body: {} });
  assert.equal(answer.flashes.at(-1), "cancelled 1 scheduled wake", "the cancel message verbatim");
  assert.ok(!answer.flashes.includes("wake scheduled in 30m"), "the choice's fallback never appears");
  assert.ok(!answer.flashes.includes("scheduled wakes cancelled"), "the cancel's fallback never appears");
});

test("the row rig's flashes read the served documents verbatim — no fallback wording", async () => {
  const root = await wakeRoot();
  const record = rowScope();
  // The served documents the row's four asks produce, in drive order.
  await record.scope.rowAction("wake-in", "bugfix", 3600);
  const schedule = await serveWake(root, record.asks[0]!.body);
  await record.scope.rowAction("wake-cancel", "bugfix");
  const cancel = await serveWakeCancel(root, record.asks.at(-1)!.body);
  await record.scope.rowAction("wake-cancel", "bugfix");
  const none = await serveWakeCancel(root, record.asks.at(-1)!.body);
  await record.scope.rowAction("wake", "feature");
  const now = await serveWake(root, record.asks.at(-1)!.body);
  assert.equal(schedule.captured.status, 200);
  assert.equal(cancel.captured.status, 200);
  assert.equal(none.captured.status, 200);
  assert.equal(now.captured.status, 200);

  // The answer-back: each served document answers its arm's flash verbatim, off the served
  // body — the row's own fallbacks never appear.
  const answer = rowScope();
  answer.state.doc = schedule.data;
  await answer.scope.rowAction("wake-in", "bugfix", 3600);
  assert.equal(answer.flashes.at(-1), messageOf(schedule.data), "the row's schedule message verbatim");
  answer.state.doc = cancel.data;
  await answer.scope.rowAction("wake-cancel", "bugfix");
  assert.equal(answer.flashes.at(-1), "cancelled 1 scheduled wake for bugfix");
  answer.state.doc = none.data;
  await answer.scope.rowAction("wake-cancel", "bugfix");
  assert.equal(answer.flashes.at(-1), "no scheduled wake pending for bugfix");
  answer.state.doc = now.data;
  await answer.scope.rowAction("wake", "feature");
  assert.equal(
    answer.flashes.at(-1),
    "wake requested for feature — takes effect on the next `tumwater start` (tumwater is not running)",
  );
  const fallbacks = [
    "bugfix wakes in 1h",
    "bugfix: scheduled wake cancelled",
    "feature: done",
  ];
  for (const fallback of fallbacks) {
    assert.ok(!answer.flashes.includes(fallback), "the row's fallback wording never appears: " + fallback);
  }
});
