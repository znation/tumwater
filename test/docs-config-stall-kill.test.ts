/** Pins docs/config.md's `quietTimeoutSeconds` row to the watchdog's own per-call stall-kill
 * bound: the row must state the kill at twice the quiet window — and that `0` disables both
 * kills — while the code's factor is measured from the watchdog's own deps on a mocked clock,
 * the way test/pi-watchdogs.test.ts's stalledCallDeps drives them. A factor change on either
 * side — the watchdog's `stallKillMs` or the row's stated multiple — without the other
 * reddens this file, so the operator reference cannot drift from the kill it describes.
 * Anchors: src/pi/pi-watchdogs.ts's `stallKillMs` (quietMs × 2, INV-A9's awake-time
 * last-activity measurement) and `killStalledCallCheck`; the kill message in
 * src/agent/agent-settle.ts's settleErrorMessage; the docs-config-* pin family's
 * test/helpers/doc-claims.ts `configDocRowText`. The kill's behavior stays pinned in
 * test/pi-watchdogs.test.ts; this file pins only the row ↔ factor tie. Test-only; no source
 * change. */
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { startPiWatchdogs } from "../src/pi/pi-watchdogs.js";
import { defaultConfig } from "../src/config/config.js";
import { watchdogClock } from "./helpers/wait.js";
import { configDocRowText } from "./helpers/doc-claims.js";

/** Drive the watchdog's deps the way test/pi-watchdogs.test.ts's stalledCallDeps does: one
 * stale open call, a run that keeps trickling progress (so the total-silence quiet kill's
 * window is refreshed at every check and never fires — the case the per-call kill exists
 * for), and the mocked clock. Returns the clock, the kill flag reader and the stop call. */
function staleCallSetup(t: TestContext, quietMs: number) {
  const clock = watchdogClock(t);
  const t0 = Date.now(); // the clock's `now` at enable; pin the call's age to it
  let killed = false;
  const wd = startPiWatchdogs({
    progressCount: () => Math.floor(Date.now() / 250), // rises with the mocked clock
    openToolCalls: () => [{ id: "c1", label: "sleep 999", lastActivityAt: t0 }],
    runTimeoutMs: 3_600_000, // far out: the deadline is not the reaper here
    quietMs,
    stallMs: 0, // no warnings: the kill arm alone
    kill: () => {
      killed = true;
    },
  });
  wd.noteByte(); // the run has begun: the stall-kill's sawOutput gate is satisfied
  return { clock, wd, killed: () => killed, stop: () => wd.stop() };
}

test("the quietTimeoutSeconds row states the per-call kill at twice the window and 0 disabling both", () => {
  const row = configDocRowText("quietTimeoutSeconds");
  assert.ok(row.includes("twice this window"),
    "the `quietTimeoutSeconds` row must state the per-call kill at twice the window — stallKillMs");
  assert.ok(row.includes("no content-bearing update"),
    "the `quietTimeoutSeconds` row must name the kill's trigger — a call's missing content-bearing update");
  assert.ok(row.includes("keeps making progress"),
    "the `quietTimeoutSeconds` row must say the kill fires while the run keeps making progress");
  assert.ok(row.includes("0 disables both kills"),
    "the `quietTimeoutSeconds` row must say 0 disables both kills — the bound derives from the same window");
});

test("the toolCallStallSeconds row scopes its no-kill to the warning and cross-references quietTimeoutSeconds", () => {
  const row = configDocRowText("toolCallStallSeconds");
  assert.ok(row.includes("never kills"),
    "the `toolCallStallSeconds` row must scope the no-kill claim to its warning");
  assert.ok(row.includes("`quietTimeoutSeconds` doubled"),
    "the `toolCallStallSeconds` row must cross-reference the kill's quietTimeoutSeconds-derived bound");
  assert.ok("quietTimeoutSeconds" in defaultConfig(),
    "the cross-reference must name a key the config model carries, so validateConfig accepts it");
});

test("the watchdog kills a stale call at exactly twice the quiet window, and the row states that factor", (t) => {
  // quietMs 500: the check period is quietMs/2 floored at 250 ms, so the mocked clock's
  // 250 ms steps walk the watchdog's checks one at a time: the first step that kills is
  // the bound's first check, and every step before it the call survived. The factor is
  // resolved to one step (250 ms = half this quiet window), so a factor change that moves
  // the bound across a step — × 3, × 1.5, any other integer or half-integer factor —
  // reddens this test, and the bound sitting exactly on 2 × quietMs pins the two-window
  // scale the row states.
  const quietMs = 500;
  const { clock, wd, killed, stop } = staleCallSetup(t, quietMs);
  let advanced = 0;
  let survivedBelow = false;
  while (!killed() && advanced < 60_000) {
    clock.advance(250);
    advanced += 250;
    if (!killed()) survivedBelow = true; // a step the call survived: below the kill
  }
  stop();
  assert.ok(killed(), "a stale call was never killed — the kill arm stopped firing");
  assert.ok(survivedBelow, "the call must survive at least one step below the kill");
  assert.equal(wd.stallKilled, true, "the kill is the stall-kill, not the quiet kill");
  assert.equal(wd.quietKilled, false, "the still-progressing run is never quiet-killed");
  // The factor measured from the code: the kill landed at `advanced`, with no step below it
  // killing, so the bound is `advanced` ms at this quietMs — and it must be the factor the
  // row states, twice.
  const factor = advanced / quietMs;
  assert.equal(factor, 2, "the watchdog's per-call kill factor changed from the 2 the row states");
  const row = configDocRowText("quietTimeoutSeconds");
  assert.ok(row.includes("twice this window"),
    "the `quietTimeoutSeconds` row must state the factor the watchdog measures — twice this window");
});
