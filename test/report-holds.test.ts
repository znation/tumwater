// --- src/report/report-holds.ts: gateHeldMs ---
// Pure per-gate held wall-clock from the gate-hold event trail. Hand-built events in explicit
// local windows (no clock, no log) pin the spell-open/close, sum and window-edge rules.

import test from "node:test";
import assert from "node:assert/strict";
import { gateHeldMs } from "../src/report/report-holds.js";

const HOUR = 3_600_000;
const MIN = 60_000;

const at = (h: number, min = 0) => new Date(2026, 9, 22, h, min).getTime();

test("a closed budget spell prices the elapsed span", () => {
  const t = at(10);
  const held = gateHeldMs(
    [
      { type: "budget_paused", ts: t, source: "t" } as never,
      { type: "budget_resumed", ts: t + 2 * HOUR, source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { budget: 2 * HOUR });
});

test("two budget spells in the window sum", () => {
  const t = at(6);
  const held = gateHeldMs(
    [
      { type: "budget_paused", ts: t, source: "t" } as never,
      { type: "budget_resumed", ts: t + HOUR, source: "t" } as never,
      { type: "budget_paused", ts: t + 3 * HOUR, source: "t" } as never,
      { type: "budget_resumed", ts: t + 5 * HOUR, source: "t" } as never,
    ],
    at(0),
    at(12),
  );
  assert.deepEqual(held, { budget: 3 * HOUR });
});

test("a budget fallback lifts a paused spell when roles start on the fallback", () => {
  const t = at(6);
  const held = gateHeldMs(
    [
      { type: "budget_paused", ts: t, source: "t" } as never,
      { type: "budget_fallback", ts: t + HOUR, source: "t" } as never,
      { type: "budget_resumed", ts: t + 3 * HOUR, source: "t" } as never,
    ],
    at(0),
    at(12),
  );
  assert.deepEqual(held, { budget: HOUR });
});

test("a second opener while open keeps the earlier start", () => {
  const t = at(10);
  const held = gateHeldMs(
    [
      { type: "budget_paused", ts: t, source: "t" } as never,
      { type: "budget_paused", ts: t + 10 * MIN, source: "t" } as never,
      { type: "budget_resumed", ts: t + 2 * HOUR, source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { budget: 2 * HOUR });
});

test("a closer with no opener is ignored", () => {
  const t = at(10);
  const held = gateHeldMs(
    [{ type: "budget_resumed", ts: t, source: "t" } as never],
    at(0),
    at(24),
  );
  assert.deepEqual(held, {});
});

test("a pair outside the window adds nothing", () => {
  const t = at(10);
  const held = gateHeldMs(
    [
      { type: "budget_paused", ts: t - 4 * HOUR, source: "t" } as never,
      { type: "budget_resumed", ts: t - 2 * HOUR, source: "t" } as never,
    ],
    at(8),
    at(20),
  );
  assert.deepEqual(held, {});
});

test("an opener before the window and a closer inside it contribute nothing", () => {
  const t = at(10);
  const held = gateHeldMs(
    [
      { type: "disk_low", ts: t - 2 * HOUR, source: "t" } as never,
      { type: "disk_ok", ts: t + HOUR, source: "t" } as never,
    ],
    at(9),
    at(24),
  );
  assert.deepEqual(held, {});
});

test("a spell still open at toMs counts to toMs", () => {
  const t = at(10);
  const held = gateHeldMs(
    [{ type: "disk_low", ts: t, source: "t" } as never],
    at(0),
    at(12),
  );
  assert.deepEqual(held, { disk: 2 * HOUR });
});

test("a quiet-hours and a maintenance spell are each attributed to their own gate", () => {
  const t = at(6);
  const held = gateHeldMs(
    [
      { type: "quiet_hours_started", ts: t, source: "t" } as never,
      { type: "quiet_hours_ended", ts: t + 8 * HOUR, source: "t" } as never,
      { type: "maintenance_quota_hold", ts: t + 1 * HOUR, source: "t" } as never,
      { type: "maintenance_quota_resumed", ts: t + 2 * HOUR, source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { "quiet-hours": 8 * HOUR, maintenance: 1 * HOUR });
});

test("a torn event with no numeric ts is ignored", () => {
  const t = at(10);
  const held = gateHeldMs(
    [
      { type: "budget_paused", source: "t" } as never,
      { type: "budget_resumed", ts: t, source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, {});
});
