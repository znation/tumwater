// The dashboard's poll-refresh seam — GUI_CLIENT_BOOT_JS's
// `async function refresh()` statement: the guarded
// `getJson("/api/status", pollSignal())` fetch, the offline catch arm that
// replays the last good frame, the serverBuildSha record-and-reload branch,
// the per-view render dispatch, the lastEventKey refetch signal and the
// trailing `await refreshDrawer()`. No test fired this statement — a test/
// grep for "refresh()" finds only two comments — so deleting it or one of
// its arms froze the dashboard on its first frame or painted broken frames
// over a dead server, with every suite green. This file joins the statement
// to the calls it drives the way test/gui-client-boot-themetoggle.test.ts
// extracts the themetoggle listener: it lifts the statement out of the boot
// blob, declares the blob's five state lets in a new Function scope, injects
// the fetch-and-render stand-ins, and fires refresh over scripted frames —
// pinning the good-frame paint and build record, the per-view dispatch, the
// offline arm's replay, the stale-build reload, the event-tail refetch
// signal and the render-throw log that still refetches the drawer. It edits
// no src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_BOOT_JS } from "../src/ui/gui/gui-client-boot.js";

/** The refresh statement — the boot blob's one `async function refresh() {`,
 * extracted anchored on that unique opener and closing non-greedily at the
 * first `\n  }` (every block inside the body is indented four or more
 * spaces, so the match lands on the statement's own close). The statement
 * sits outside the blob's only marked region (view-routing:start/end), so
 * clientRegion cannot extract it. A rename or reformat that loses the match
 * leaves this empty and the rig's assert reddens the way clientRegion throws
 * on a missing region. */
const REFRESH =
  (/async function refresh\(\) \{[\s\S]*?\n  \}/.exec(GUI_CLIENT_BOOT_JS))?.[0] ?? "";

/** The eight render/sync helpers and the event-tail refetcher the statement
 * dispatches to; each stand-in records its frame argument under its name. */
const RENDERER_NAMES = [
  "renderSidebar", "renderAlerts", "renderComposer", "renderTeam",
  "renderPendingQueue", "renderPendingReviews", "syncHistoryRoles",
  "syncReportRoles",
] as const;

/** The eight render/sync helper names and the log record keyed by them — a
 * finite-key record so stand-in logs read back without an undefined arm. */
type RendererName = (typeof RENDERER_NAMES)[number];
type RendersLog = Record<RendererName, unknown[][]>;

/** The new Function parameter order: the fourteen free functions and objects
 * the statement reaches — the fetch pair, the eight renderers, onNewEvents,
 * refreshDrawer, console and location. */
const PARAM_NAMES = [
  "getJson", "pollSignal", ...RENDERER_NAMES,
  "onNewEvents", "refreshDrawer", "console", "location",
] as const;

/** One scripted fetch answer: a factory returning the frame's promise or a
 * rejection — the getJson stand-in shifts one per call. */
type Responder = () => Promise<unknown>;

interface RigState {
  lastStatus: unknown;
  offline: boolean;
  serverBuildSha: unknown;
  activeView: string;
  lastEventKey: unknown;
}

interface RefreshRig {
  refresh(): Promise<void>;
  state(): RigState;
  setView(view: string): void;
  marker: unknown;
  fetches: Array<{ path: string; signal: unknown }>;
  renders: RendersLog;
  newEventsCalls: number;
  drawerCalls: number;
  consoleErrors: unknown[][];
  reloads: unknown[];
}

/** Builds the rig: the extracted statement alone in one new Function scope
 * below the blob's five state lets (lastStatus, offline, serverBuildSha,
 * activeView in src/ui/gui/gui-client.ts's shared block, lastEventKey in the
 * blob's own poll region) — declared there because a new Function parameter
 * re-binds on every call and could not carry state across frames — with the
 * statement's fourteen free names as parameters and stand-ins: getJson
 * shifting the scripted responders and recording { path, signal }, pollSignal
 * answering one marker object, the eight renderers recording their frame,
 * onNewEvents and refreshDrawer counting calls, console recording error
 * arguments and location recording reloads. */
function buildRig(
  responders: Responder[],
  throwOn?: { name: string; call: number },
): RefreshRig {
  assert.ok(REFRESH.length > 0, "no refresh statement found in GUI_CLIENT_BOOT_JS");
  const queue = [...responders];
  const fetches: Array<{ path: string; signal: unknown }> = [];
  const marker = { timeout: "poll-signal-marker" };
  const pollSignal = () => marker;
  const getJson = (path: string, signal: unknown): Promise<unknown> => {
    fetches.push({ path, signal });
    const next = queue.shift();
    if (next === undefined) {
      return Promise.reject(new Error("refresh rig: no scripted frame left"));
    }
    return next();
  };
  const renders = {} as RendersLog;
  for (const name of RENDERER_NAMES) {
    renders[name] = [];
  }
  const rendererStandIns: Array<(frame: unknown) => void> = [];
  for (const name of RENDERER_NAMES) {
    const log = renders[name];
    rendererStandIns.push((frame: unknown) => {
      log.push([frame]);
      if (throwOn?.name === name && log.length === throwOn?.call) {
        throw new Error(`${name} stand-in exploded`);
      }
    });
  }
  const newEventsLog: unknown[] = [];
  const onNewEvents = () => { newEventsLog.push(null); };
  const drawerLog: unknown[] = [];
  const refreshDrawer = async () => { drawerLog.push(null); };
  const consoleErrors: unknown[][] = [];
  const consoleStub = { error: (...args: unknown[]) => { consoleErrors.push(args); } };
  const reloads: unknown[] = [];
  const locationStub = { reload: () => { reloads.push(null); } };
  const body = `
let lastStatus = null;
let offline = false;
let serverBuildSha = null;
let activeView = "team";
let lastEventKey = null;
${REFRESH}
return {
  refresh,
  state: () => ({ lastStatus, offline, serverBuildSha, activeView, lastEventKey }),
  setView: (view) => { activeView = view; },
};`;
  const run = new Function(...PARAM_NAMES, body) as (
    ...args: unknown[]) => {
    refresh: () => Promise<void>;
    state: () => RigState;
    setView: (view: string) => void;
  };
  const scope = run(
    getJson, pollSignal, ...rendererStandIns, onNewEvents, refreshDrawer,
    consoleStub, locationStub,
  );
  return {
    refresh: scope.refresh,
    state: scope.state,
    setView: scope.setView,
    marker,
    fetches,
    renders,
    get newEventsCalls() { return newEventsLog.length; },
    get drawerCalls() { return drawerLog.length; },
    consoleErrors,
    reloads,
  };
}

test("a good frame paints the open view and records the serving build", async () => {
  const frame = { serverBuildSha: "sha-a", eventItems: [{ ts: 1, type: "merge", source: "x" }] };
  const rig = buildRig([() => Promise.resolve(frame)]);
  await rig.refresh();
  assert.deepEqual(rig.fetches, [{ path: "/api/status", signal: rig.marker }]);
  assert.deepEqual(rig.renders.renderSidebar, [[frame]]);
  assert.deepEqual(rig.renders.renderAlerts, [[frame]]);
  assert.deepEqual(rig.renders.renderComposer, [[frame]]);
  assert.deepEqual(rig.renders.renderTeam, [[frame]]);
  assert.deepEqual(rig.renders.renderPendingQueue, []);
  assert.deepEqual(rig.renders.renderPendingReviews, []);
  assert.deepEqual(rig.renders.syncHistoryRoles, []);
  assert.deepEqual(rig.renders.syncReportRoles, []);
  assert.equal(rig.drawerCalls, 1, "the trailing drawer refetch ran once");
  assert.equal(rig.newEventsCalls, 0, "the first frame records its tail silently");
  assert.deepEqual(rig.state(), {
    lastStatus: frame, offline: false, serverBuildSha: "sha-a",
    activeView: "team", lastEventKey: "1:merge:x",
  });
});

test("the render dispatch follows activeView", async () => {
  const frame = { eventItems: [] };
  const rig = buildRig([
    () => Promise.resolve(frame),
    () => Promise.resolve(frame),
    () => Promise.resolve(frame),
    () => Promise.resolve(frame),
  ]);
  rig.setView("pending");
  await rig.refresh();
  assert.deepEqual(rig.renders.renderPendingQueue, [[frame]]);
  assert.deepEqual(rig.renders.renderPendingReviews, [[frame]]);
  assert.deepEqual(rig.renders.renderTeam, []);
  rig.setView("history");
  await rig.refresh();
  assert.deepEqual(rig.renders.syncHistoryRoles, [[frame]]);
  rig.setView("usage");
  await rig.refresh();
  assert.deepEqual(rig.renders.syncReportRoles, [[frame]]);
  rig.setView("failures");
  await rig.refresh();
  assert.equal(rig.renders.syncReportRoles.length, 2, "failures joins usage on syncReportRoles");
  for (const name of ["renderSidebar", "renderAlerts", "renderComposer"] as const) {
    assert.equal(rig.renders[name].length, 4, `${name} paints on every view's frame`);
  }
});

test("a rejected fetch keeps the last good frame and says so", async () => {
  const frame = { serverBuildSha: "sha-a", eventItems: [{ ts: 1, type: "merge", source: "x" }] };
  const rig = buildRig([
    () => Promise.resolve(frame),
    () => Promise.reject(new Error("server down")),
  ]);
  await rig.refresh();
  await rig.refresh();
  assert.deepEqual(rig.renders.renderSidebar, [[frame], [frame]], "the replay passes d1, not null");
  assert.deepEqual(rig.renders.renderAlerts, [[frame], [frame]]);
  assert.equal(rig.renders.renderComposer.length, 1, "the catch arm paints nothing over the dead server");
  assert.equal(rig.renders.renderTeam.length, 1);
  assert.equal(rig.drawerCalls, 1, "the catch arm returns before the drawer refetch");
  const state = rig.state();
  assert.equal(state.lastStatus, frame);
  assert.equal(state.offline, true);
});

test("a newer serving build reloads before painting", async () => {
  const f1 = { eventItems: [] };
  const f2 = { serverBuildSha: "sha-a", eventItems: [] };
  const f3 = { serverBuildSha: "sha-a", eventItems: [] };
  const f4 = { serverBuildSha: "sha-b", eventItems: [] };
  const rig = buildRig([
    () => Promise.resolve(f1),
    () => Promise.resolve(f2),
    () => Promise.resolve(f3),
    () => Promise.resolve(f4),
  ]);
  await rig.refresh();
  assert.equal(rig.state().serverBuildSha, null, "a null sha records nothing");
  assert.deepEqual(rig.renders.renderSidebar, [[f1]]);
  await rig.refresh();
  assert.equal(rig.state().serverBuildSha, "sha-a", "the null-then-record branch records");
  assert.equal(rig.renders.renderSidebar.length, 2);
  await rig.refresh();
  assert.equal(rig.renders.renderSidebar.length, 3, "an equal sha paints without reloading");
  assert.equal(rig.reloads.length, 0);
  await rig.refresh();
  assert.equal(rig.reloads.length, 1, "a stale build reloads");
  assert.equal(rig.renders.renderSidebar.length, 3, "the stale frame paints nothing");
});

test("a changed event tail refetches the views events move", async () => {
  const tail1 = { eventItems: [{ ts: 1, type: "merge", source: "x" }] };
  const tail2 = { eventItems: [{ ts: 2, type: "commit", source: "y" }] };
  const rig = buildRig([
    () => Promise.resolve(tail1),
    () => Promise.resolve(tail2),
    () => Promise.resolve(tail2),
  ]);
  await rig.refresh();
  assert.equal(rig.newEventsCalls, 0, "the first frame's tail records behind the null guard");
  assert.equal(rig.state().lastEventKey, "1:merge:x");
  await rig.refresh();
  assert.equal(rig.newEventsCalls, 1, "a different tail fires onNewEvents once");
  assert.equal(rig.state().lastEventKey, "2:commit:y");
  await rig.refresh();
  assert.equal(rig.newEventsCalls, 1, "a repeated tail fires nothing more");
});

test("a throwing renderer is logged and the drawer still refetches", async () => {
  const frame1 = { eventItems: [] };
  const frame2 = { eventItems: [] };
  const rig = buildRig(
    [() => Promise.resolve(frame1), () => Promise.resolve(frame2)],
    { name: "renderSidebar", call: 2 },
  );
  await rig.refresh();
  await rig.refresh();
  assert.equal(rig.consoleErrors.length, 1, "the render throw is caught and logged");
  const logged = rig.consoleErrors[0];
  assert.ok(logged !== undefined, "the render throw logged one call");
  const [label, err] = logged;
  assert.equal(label, "tumwater: render failed");
  assert.ok(err instanceof Error);
  assert.match(String((err as Error).message), /renderSidebar/);
  assert.equal(rig.renders.renderAlerts.length, 1, "the throw skips the rest of the dispatch");
  assert.equal(rig.renders.renderTeam.length, 1);
  assert.equal(rig.drawerCalls, 2, "the drawer await sits outside the render try/catch");
  assert.equal(rig.state().lastStatus, frame2, "the frame is stored before the render try");
});
