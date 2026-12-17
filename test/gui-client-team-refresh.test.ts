// The dashboard's team-view day-stats seam — GUI_CLIENT_TEAM_JS's
// `let today = null;` block: the `todayLoading || (!force && Date.now() -
// todayAt < 20000)` gate, the `today = await getJson("/api/report?days=1",
// pollSignal())` fetch with its `todayAt = Date.now()` stamp, the catch that
// keeps the last numbers, and the `lastStatus && activeView === "team"`
// repaint. No test fired the block — a test/ grep for "refreshToday",
// "todayAt" and "todayLoading" finds only test/gui-client-boot-tail.test.ts's
// comment prose — so flipping the window's strict less-than, dropping the
// force term, dropping the todayLoading term, widening the repaint's view
// guard or stamping todayAt before the await each left the suite green while
// the dashboard refetched in a loop, stalled a rejected day's retry, or
// repainted the wrong view. This file joins the block to the behavior it
// implements the way test/gui-client-boot-tail.test.ts lifts blob statements:
// the block sits in the asset's unnamed today's-progress area between the
// alerts:end and stats:start markers, so the rig regexes GUI_CLIENT_TEAM_JS
// directly, rebuilds it in a new Function scope that shadows Date as a
// fake-clock parameter, and fires it across the window, the force flag, the
// in-flight guard, the repaint guards and the rejection path. It edits no
// src file.

import test from "node:test";
import assert from "node:assert/strict";
import { GUI_CLIENT_TEAM_JS } from "../src/ui/gui/gui-client-team.js";

/** The refreshToday block — the team asset's three today lets and its
 * refreshToday function, extracted anchored on the unique `let today = null;`
 * opener and closing non-greedily at the first `\n  }` (every block inside
 * the body is indented four or more spaces, so the match lands on
 * refreshToday's own close). The block sits outside any marked region — the
 * asset's today's-progress area lies between the alerts:end and stats:start
 * markers — so the rig regexes the asset directly. A rename or reformat that
 * loses the match leaves this empty and the rig's assert reddens the way
 * clientRegion throws on a missing region. */
const BLOCK = (/let today = null;[\s\S]*?\n  \}/.exec(GUI_CLIENT_TEAM_JS))?.[0] ?? "";

/** The epoch-scale clock the fresh scopes start on: at any epoch-scale value
 * the first unforced call passes the window gate, todayAt starting at 0. */
const EPOCH = 1_700_000_000_000;

/** The three lets the block's peek closure exposes after a firing. */
interface Peeked {
  today: unknown;
  todayAt: number;
  todayLoading: boolean;
}

/** The seeds a scope enters with: the clock it starts on and the blob's two
 * state lets the repaint guard reads. */
interface RigSeed {
  clock?: number;
  lastStatus?: unknown;
  activeView?: string;
}

interface TeamRefreshRig {
  refreshToday(force: boolean): Promise<void>;
  peek(): Peeked;
  fetches: Array<{ path: string; signal: unknown }>;
  renders: unknown[];
  marker: unknown;
  setClock(value: number): void;
  resolvePending(payload: unknown): void;
  rejectPending(reason: Error): void;
}

/** Builds the rig: the extracted block alone in one new Function scope whose
 * six parameters are getJson, pollSignal, Date, lastStatus, activeView and
 * renderStats — Date a fake clock `{ now: () => clock }` over a mutable clock
 * the test advances, shadowing the global so the body's two Date.now() reads
 * resolve to the rig's clock — with the block's three lets observed through
 * the scope's returned peek closure. getJson records { path, signal } and
 * hands back a promise the test resolves or rejects through the pending
 * queue, so the in-flight guard and the rejection path fire on demand. */
function buildRig(seed: RigSeed = {}): TeamRefreshRig {
  assert.ok(BLOCK.length > 0, "no refreshToday block found in GUI_CLIENT_TEAM_JS");
  let clock = seed.clock ?? EPOCH;
  const fetches: Array<{ path: string; signal: unknown }> = [];
  const renders: unknown[] = [];
  const marker = { timeout: "team-refresh-poll-marker" };
  const pending: Array<{ resolve: (payload: unknown) => void; reject: (e: Error) => void }> = [];
  const getJson = (path: string, signal: unknown): Promise<unknown> => {
    fetches.push({ path, signal });
    return new Promise((resolve, reject) => { pending.push({ resolve, reject }); });
  };
  const pollSignal = () => marker;
  const dateStub = { now: () => clock };
  const renderStats = (frame: unknown) => { renders.push(frame); };
  const body = `
${BLOCK}
return { refreshToday, peek: () => ({ today, todayAt, todayLoading }) };`;
  const run = new Function(
    "getJson", "pollSignal", "Date", "lastStatus", "activeView", "renderStats", body,
  ) as (...args: unknown[]) => {
    refreshToday: (force: boolean) => Promise<void>;
    peek: () => Peeked;
  };
  const scope = run(
    getJson, pollSignal, dateStub, seed.lastStatus ?? null, seed.activeView ?? "team",
    renderStats,
  );
  const takePending = (what: string) => {
    const next = pending.shift();
    assert.ok(next !== undefined, `refreshToday rig: no pending getJson to ${what}`);
    return next;
  };
  return {
    refreshToday: scope.refreshToday,
    peek: scope.peek,
    fetches,
    renders,
    marker,
    setClock: (value) => { clock = value; },
    resolvePending: (payload) => { takePending("resolve").resolve(payload); },
    rejectPending: (reason) => { takePending("reject").reject(reason); },
  };
}

test("the first unforced fetch stamps the window at its resolve clock", async () => {
  const rig = buildRig();
  const payload = { totals: { merges: 3 } };
  const fired = rig.refreshToday(false);
  assert.equal(rig.fetches.length, 1);
  assert.equal(rig.fetches[0]?.path, "/api/report?days=1");
  assert.equal(rig.fetches[0]?.signal, rig.marker);
  rig.setClock(EPOCH + 5000);
  rig.resolvePending(payload);
  await fired;
  assert.deepEqual(rig.peek(), { today: payload, todayAt: EPOCH + 5000, todayLoading: false });
});

test("the window suppresses until exactly 20 seconds, then passes", async () => {
  const rig = buildRig();
  const first = rig.refreshToday(false);
  rig.setClock(EPOCH + 3000);
  rig.resolvePending({ day: "first" });
  await first;
  assert.equal(rig.peek().todayAt, EPOCH + 3000);
  rig.setClock(EPOCH + 3000 + 19999);
  await rig.refreshToday(false);
  assert.equal(rig.fetches.length, 1, "the +19999 call is inside the window");
  rig.setClock(EPOCH + 3000 + 20000);
  const second = rig.refreshToday(false);
  assert.equal(rig.fetches.length, 2, "the +20000 call lands on the boundary");
  rig.setClock(EPOCH + 3000 + 20500);
  rig.resolvePending({ day: "second" });
  await second;
  assert.deepEqual(rig.peek(), {
    today: { day: "second" },
    todayAt: EPOCH + 3000 + 20500,
    todayLoading: false,
  });
});

test("the force flag bypasses the window one millisecond inside it", async () => {
  const rig = buildRig();
  const first = rig.refreshToday(false);
  rig.setClock(EPOCH + 1000);
  rig.resolvePending({ day: "first" });
  await first;
  rig.setClock(EPOCH + 1001);
  const forced = rig.refreshToday(true);
  assert.equal(rig.fetches.length, 2, "the forced call refetches inside the window");
  rig.resolvePending({ day: "forced" });
  await forced;
  assert.equal(rig.peek().todayLoading, false);
});

test("the in-flight guard swallows concurrent callers, forced and unforced", async () => {
  const rig = buildRig();
  const first = rig.refreshToday(false);
  assert.equal(rig.fetches.length, 1);
  const unforced = rig.refreshToday(false);
  const forced = rig.refreshToday(true);
  assert.equal(rig.fetches.length, 1, "todayLoading blocks both caller kinds");
  assert.equal(rig.peek().todayLoading, true);
  rig.setClock(EPOCH + 1000);
  rig.resolvePending({ day: "held" });
  await Promise.all([first, unforced, forced]);
  assert.equal(rig.peek().todayLoading, false);
  assert.equal(rig.peek().todayAt, EPOCH + 1000);
  rig.setClock(EPOCH + 21000);
  const next = rig.refreshToday(false);
  assert.equal(rig.fetches.length, 2, "the next call proceeds once the guard lifts");
  rig.resolvePending({ day: "next" });
  await next;
});

test("the repaint runs only for a team view carrying a last status", async () => {
  const status = { project: "p" };
  const team = buildRig({ lastStatus: status, activeView: "team" });
  const a = team.refreshToday(false);
  team.resolvePending({ day: "a" });
  await a;
  assert.deepEqual(team.renders, [status]);
  const history = buildRig({ lastStatus: status, activeView: "history" });
  const b = history.refreshToday(false);
  history.resolvePending({ day: "b" });
  await b;
  assert.deepEqual(history.renders, [], "the history view repaints nothing");
  const bare = buildRig({ lastStatus: null, activeView: "team" });
  const c = bare.refreshToday(false);
  bare.resolvePending({ day: "c" });
  await c;
  assert.deepEqual(bare.renders, [], "no last status repaints nothing");
});

test("the rejection keeps the last numbers, the stamp and the repaint", async () => {
  const status = { project: "p" };
  const rig = buildRig({ lastStatus: status, activeView: "team" });
  const payload = { day: "kept" };
  const first = rig.refreshToday(false);
  rig.setClock(EPOCH + 20000);
  rig.resolvePending(payload);
  await first;
  rig.setClock(EPOCH + 40000);
  const rejected = rig.refreshToday(false);
  rig.rejectPending(new Error("server down"));
  await rejected;
  assert.deepEqual(rig.peek(), {
    today: payload,
    todayAt: EPOCH + 20000,
    todayLoading: false,
  }, "the catch keeps the last numbers and the stamp never moves");
  assert.deepEqual(rig.renders, [status, status], "the repaint runs after the catch");
  const next = rig.refreshToday(false);
  assert.equal(rig.fetches.length, 3, "the unstamped rejection retries immediately");
  rig.resolvePending({ day: "retry" });
  await next;
});
