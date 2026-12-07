/** Team-wide gate holds over a window: how long the window the team was deliberately held
 * by each gate — budget cap, quiet hours, disk floor and the maintenance allowance — from
 * the same event log the rest of the report reads. Pure and synchronous over an event list,
 * so the day and --since collectors share one rule. A gate hold is a pair: an opener type
 * opens the spell and a closer type closes it; a spell still open at `toMs` runs to the
 * window's end. An opener whose ts lies outside [fromMs, toMs) is ignored, so a hold that
 * began before the window is not counted (the same rule report-main-red.ts documents for an
 * open red spell) — the report measures the hold inside the window it was asked for. */
import type { HarnessEvent } from "../events/events.js";
import { dayAt, dayKey } from "../text/datetime.js";

/** The four team-wide gates, in stable render order (budget, quiet hours, disk, maintenance). */
export type GateId = "budget" | "quiet-hours" | "disk" | "maintenance";

/** The four team-wide gates and their opener/closer event types. Fixed order is the
 * render's order too. A gate may have more than one closer: the budget pause lifts either
 * when the cap reopens (`budget_resumed`) or when a cost-free fallback becomes usable and
 * roles start again on it (`budget_fallback`). */
export const GATE_HOLD_PAIRS = [
  { opener: "budget_paused", closers: ["budget_resumed", "budget_fallback"], id: "budget" },
  { opener: "quiet_hours_started", closers: ["quiet_hours_ended"], id: "quiet-hours" },
  { opener: "disk_low", closers: ["disk_ok"], id: "disk" },
  { opener: "maintenance_quota_hold", closers: ["maintenance_quota_resumed"], id: "maintenance" },
] as const satisfies readonly { opener: HarnessEvent["type"]; closers: readonly HarnessEvent["type"][]; id: GateId }[];

const PAIR_BY_OPENER = new Map<string, GateId>(GATE_HOLD_PAIRS.map((p) => [p.opener, p.id]));
const PAIR_BY_CLOSER = new Map<string, GateId>();
for (const p of GATE_HOLD_PAIRS) for (const closer of p.closers) PAIR_BY_CLOSER.set(closer, p.id);

/** Total held wall-clock per gate over `[fromMs, toMs)`. One open start per gate, kept in
 * log order: an opener while the gate is already open keeps the earlier start (a repeated
 * pause does not reset the clock); a closer with an open start adds `ts - start`; a closer
 * with no opener is ignored; a spell still open at `toMs` adds `toMs - start`. Entries with
 * numeric ts outside the window, and a torn log line with no numeric ts, are ignored. Only
 * gates whose summed ms is above 0 are returned, so a hold-free window returns `{}`. */
export function gateHeldMs(
  events: readonly HarnessEvent[],
  fromMs: number,
  toMs: number,
): Partial<Record<GateId, number>> {
  const held: Partial<Record<GateId, number>> = {};
  const openStart = new Map<GateId, number>();
  for (const e of events) {
    if (typeof e.ts !== "number" || e.ts < fromMs || e.ts >= toMs) continue;
    const ts = e.ts;
    const id = PAIR_BY_OPENER.get(e.type);
    if (id !== undefined) {
      if (!openStart.has(id)) openStart.set(id, ts);
      continue;
    }
    const closerId = PAIR_BY_CLOSER.get(e.type);
    if (closerId === undefined) continue;
    const start = openStart.get(closerId);
    if (start === undefined) continue; // closer with no opener: ignored
    openStart.delete(closerId);
    const prev = held[closerId] ?? 0;
    held[closerId] = prev + (ts - start);
  }
  for (const [id, start] of openStart) {
    const prev = held[id] ?? 0;
    held[id] = prev + (toMs - start);
  }
  const result: Partial<Record<GateId, number>> = {};
  for (const [id, ms] of Object.entries(held) as [GateId, number][]) {
    if (ms > 0) result[id] = ms;
  }
  return result;
}

/** Per-provider held wall-clock under the team-wide provider-failure hold over
 * `[fromMs, toMs)`, with `gateHeldMs`'s spell rules but keyed by the provider the event
 * names (`provider` when a non-blank string), else by the fixed label `"default"` for the
 * provider-less hold `pollTeamHold` writes for pi's default — the same absent-provider case
 * `providerAt`/`providerScope` (src/events/event-format-fragments.ts) special-cases. The
 * opener is `rate_limit_hold` and the closer `rate_limit_resumed`. An opener while a spell
 * is open keeps the earlier start; a closer with an open start adds `ts - start`; a closer
 * with no opener is ignored; a spell still open at `toMs` adds `toMs - start`. No midnight
 * clamp: unlike a role cap, a provider hold does not reset at local midnight. Events whose
 * `ts` is not a number or lies outside `[fromMs, toMs)` are ignored; only providers whose
 * summed ms is above 0 are returned. */
export function providerHoldMs(
  events: readonly HarnessEvent[],
  fromMs: number,
  toMs: number,
): Record<string, number> {
  const held: Record<string, number> = {};
  const openStart = new Map<string, number>();
  for (const e of events) {
    if (typeof e.ts !== "number" || e.ts < fromMs || e.ts >= toMs) continue;
    const provider = typeof e.provider === "string" && e.provider.length > 0 ? e.provider : "default";
    const ts = e.ts;
    if (e.type === "rate_limit_hold") {
      if (!openStart.has(provider)) openStart.set(provider, ts);
      continue;
    }
    if (e.type !== "rate_limit_resumed") continue;
    const start = openStart.get(provider);
    if (start === undefined) continue; // closer with no opener: ignored
    openStart.delete(provider);
    held[provider] = (held[provider] ?? 0) + (ts - start);
  }
  for (const [provider, start] of openStart) {
    held[provider] = (held[provider] ?? 0) + (toMs - start);
  }
  const result: Record<string, number> = {};
  for (const [provider, ms] of Object.entries(held)) {
    if (ms > 0) result[provider] = ms;
  }
  return result;
}

/** A role's daily cap lifts at local midnight (the gate logs `role_cap_resumed` then). The
 * gate keeps its crossing memory in memory only, so a restart across midnight leaves the
 * previous day's pause open with no resume to close it; a cap cannot hold into the next local
 * day, so clamp every spell to the first midnight after it opens rather than reading a stale
 * opener as a hold through every later day. */
function spellEndWithinDay(startMs: number, endMs: number): number {
  return Math.min(endMs, dayAt(-1, new Date(startMs)).getTime());
}

/** Per-base-role held wall-clock under that role's own daily cap over `[fromMs, toMs)`, with
 * `gateHeldMs`'s spell rules but keyed by the `role` the role-cap gate wrote (its base id), so
 * instances fold into their group naturally. A role's opener `role_cap_paused`
 * while its spell is already open keeps the earlier start; a closer `role_cap_resumed` with an
 * open start adds `ts - start`; a closer with no opener is ignored; a spell still open at
 * `toMs` adds `toMs - start`. A spell never crosses local midnight, when the cap resets, so
 * each spell is clamped there; a pause on a later local day closes the stale spell at its
 * midnight and opens a fresh one. Events whose `ts` is not a number, lies outside
 * `[fromMs, toMs)`, or carry no `role` are ignored; only roles whose summed ms is above 0 are
 * returned. */
export function roleCapHeldMs(
  events: readonly HarnessEvent[],
  fromMs: number,
  toMs: number,
): Record<string, number> {
  const held: Record<string, number> = {};
  const openStart = new Map<string, number>();
  for (const e of events) {
    if (typeof e.ts !== "number" || e.ts < fromMs || e.ts >= toMs) continue;
    const role = e.role;
    if (typeof role !== "string" || role.length === 0) continue;
    const ts = e.ts;
    if (e.type === "role_cap_paused") {
      const open = openStart.get(role);
      if (open === undefined) {
        openStart.set(role, ts);
      } else if (dayKey(open) !== dayKey(ts)) {
        held[role] = (held[role] ?? 0) + (spellEndWithinDay(open, ts) - open);
        openStart.set(role, ts);
      }
      continue;
    }
    if (e.type !== "role_cap_resumed") continue;
    const start = openStart.get(role);
    if (start === undefined) continue;
    openStart.delete(role);
    held[role] = (held[role] ?? 0) + (spellEndWithinDay(start, ts) - start);
  }
  for (const [role, start] of openStart) {
    held[role] = (held[role] ?? 0) + (spellEndWithinDay(start, toMs) - start);
  }
  const result: Record<string, number> = {};
  for (const [role, ms] of Object.entries(held)) {
    if (ms > 0) result[role] = ms;
  }
  return result;
}
