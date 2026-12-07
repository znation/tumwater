// --- src/report/report-holds.ts: gateHeldMs ---
// Pure per-gate held wall-clock from the gate-hold event trail. Hand-built events in explicit
// local windows (no clock, no log) pin the spell-open/close, sum and window-edge rules.

import test from "node:test";
import assert from "node:assert/strict";
import { gateHeldMs, providerHoldMs, roleCapHeldMs } from "../src/report/report-holds.js";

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

// --- src/report/report-holds.ts: roleCapHeldMs ---
// Pure per-role held wall-clock from role_cap_paused/resumed spells; the same spell rules as
// gateHeldMs but keyed by the base role the cap wrote.

test("a closed role-cap spell prices the elapsed span", () => {
  const t = at(10);
  const held = roleCapHeldMs(
    [
      { type: "role_cap_paused", ts: t, role: "feature", source: "t" } as never,
      { type: "role_cap_resumed", ts: t + 2 * HOUR, role: "feature", source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { feature: 2 * HOUR });
});

test("a role-cap spell outside the window contributes nothing", () => {
  const t = at(10);
  const held = roleCapHeldMs(
    [
      { type: "role_cap_paused", ts: t - 2 * HOUR, role: "feature", source: "t" } as never,
      { type: "role_cap_resumed", ts: t, role: "feature", source: "t" } as never,
    ],
    at(9),
    at(24),
  );
  assert.deepEqual(held, {});
});

test("two role-cap spells accrue to their role, and a torn event is ignored", () => {
  const t = at(6);
  const held = roleCapHeldMs(
    [
      { type: "role_cap_paused", ts: t, role: "feature", source: "t" } as never,
      { type: "role_cap_resumed", ts: t + HOUR, role: "feature", source: "t" } as never,
      { type: "role_cap_paused", ts: t + 3 * HOUR, role: "feature", source: "t" } as never,
      { source: "t", type: "role_cap_paused" } as never,
      { type: "role_cap_resumed", ts: t + 4 * HOUR, role: "feature", source: "t" } as never,
      { type: "role_cap_resumed", ts: t + 5 * HOUR, source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { feature: 2 * HOUR });
});

test("a role-cap spell still open at toMs counts to toMs", () => {
  const t = at(10);
  const held = roleCapHeldMs(
    [{ type: "role_cap_paused", ts: t, role: "feature", source: "t" } as never],
    at(0),
    at(12),
  );
  assert.deepEqual(held, { feature: 2 * HOUR });
});

test("a role-cap spell never crosses local midnight", () => {
  const nextDayNoon = new Date(2026, 9, 23, 12).getTime();
  const held = roleCapHeldMs(
    [{ type: "role_cap_paused", ts: at(23), role: "feature", source: "t" } as never],
    at(0),
    nextDayNoon,
  );
  // The daily cap resets at midnight, so a stale opener (a restart missed the resume) prices
  // only 23:00–00:00, not the whole next morning.
  assert.deepEqual(held, { feature: HOUR });
});

test("a pause on a later local day closes the stale spell and opens fresh", () => {
  const nextDayNoon = new Date(2026, 9, 23, 12).getTime();
  const held = roleCapHeldMs(
    [
      { type: "role_cap_paused", ts: at(23), role: "feature", source: "t" } as never,
      { type: "role_cap_paused", ts: nextDayNoon - 2 * HOUR, role: "feature", source: "t" } as never,
    ],
    at(0),
    nextDayNoon,
  );
  // 23:00–00:00 from the stale spell, then 10:00–12:00 from the new day's own crossing.
  assert.deepEqual(held, { feature: 3 * HOUR });
});

// --- src/report/report-holds.ts: providerHoldMs ---
// The provider-failure hold's spell rules, the same as gateHeldMs's but keyed by the
// provider the event names ("default" for the provider-less pi default) and clamped at no
// midnight — a provider hold does not reset at local midnight.

test("a closed provider-hold spell prices the elapsed span", () => {
  const t = at(10);
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: t, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + 2 * HOUR, provider: "deepinfra", source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { deepinfra: 2 * HOUR });
});

test("two spells at one provider in the window sum", () => {
  const t = at(6);
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: t, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + HOUR, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_hold", ts: t + 3 * HOUR, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + 5 * HOUR, provider: "deepinfra", source: "t" } as never,
    ],
    at(0),
    at(12),
  );
  assert.deepEqual(held, { deepinfra: 3 * HOUR });
});

test("a second opener while the spell is open keeps the earlier start", () => {
  const t = at(10);
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: t, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_hold", ts: t + HOUR, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + 3 * HOUR, provider: "deepinfra", source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { deepinfra: 3 * HOUR });
});

test("a provider-hold closer with no opener is ignored", () => {
  const held = providerHoldMs(
    [{ type: "rate_limit_resumed", ts: at(10), provider: "deepinfra", source: "t" } as never],
    at(0),
    at(24),
  );
  assert.deepEqual(held, {});
});

test("a provider-hold pair wholly outside the window adds nothing", () => {
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: at(30), provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: at(31), provider: "deepinfra", source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, {});
});

test("a provider-hold opener before the window with a closer inside contributes nothing", () => {
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: at(-2), provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: at(1), provider: "deepinfra", source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, {});
});

test("a provider-hold spell still open at toMs counts to toMs", () => {
  const held = providerHoldMs(
    [{ type: "rate_limit_hold", ts: at(10), provider: "deepinfra", source: "t" } as never],
    at(0),
    at(12),
  );
  assert.deepEqual(held, { deepinfra: 2 * HOUR });
});

test("a provider-hold spell runs past local midnight to its closer", () => {
  // No midnight clamp: unlike a role cap, the spell prices the whole overnight span.
  const lateEvening = new Date(2026, 9, 22, 23).getTime();
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: lateEvening, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: new Date(2026, 9, 23, 2).getTime(), provider: "deepinfra", source: "t" } as never,
    ],
    lateEvening - HOUR,
    new Date(2026, 9, 23, 4).getTime(),
  );
  assert.deepEqual(held, { deepinfra: 3 * HOUR });
});

test("two providers' holds are attributed to their own keys", () => {
  const t = at(10);
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: t, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_hold", ts: t, provider: "openai", source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + 2 * HOUR, provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + 30 * MIN, provider: "openai", source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { deepinfra: 2 * HOUR, openai: 30 * MIN });
});

test("a provider-less hold is keyed default", () => {
  const t = at(10);
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: t, source: "t" } as never,
      { type: "rate_limit_resumed", ts: t + HOUR, source: "t" } as never,
    ],
    at(0),
    at(24),
  );
  assert.deepEqual(held, { default: HOUR });
});

test("a provider-hold torn event with no numeric ts is ignored", () => {
  const held = providerHoldMs(
    [
      { type: "rate_limit_hold", ts: at(10), provider: "deepinfra", source: "t" } as never,
      { type: "rate_limit_resumed", source: "t" } as never,
    ],
    at(0),
    at(12),
  );
  // The torn closer is ignored, so the spell is still open at toMs.
  assert.deepEqual(held, { deepinfra: 2 * HOUR });
});
