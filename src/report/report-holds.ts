/** Team-wide gate holds over a window: how long the window the team was deliberately held
 * by each gate — budget cap, quiet hours, disk floor and the maintenance allowance — from
 * the same event log the rest of the report reads. Pure and synchronous over an event list,
 * so the day and --since collectors share one rule. A gate hold is a pair: an opener type
 * opens the spell and a closer type closes it; a spell still open at `toMs` runs to the
 * window's end. An opener whose ts lies outside [fromMs, toMs) is ignored, so a hold that
 * began before the window is not counted (the same rule report-main-red.ts documents for an
 * open red spell) — the report measures the hold inside the window it was asked for. */
import type { HarnessEvent } from "../events/events.js";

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

/** Per-base-role held wall-clock under that role's own daily cap over `[fromMs, toMs)`, from
 * the same spell rules as `gateHeldMs` but keyed by the `role` the role-cap gate wrote (its
 * base id), so instances fold into their group naturally. A role's opener `role_cap_paused`
 * while its spell is already open keeps the earlier start; a closer `role_cap_resumed` with an
 * open start adds `ts - start`; a closer with no opener is ignored; a spell still open at
 * `toMs` adds `toMs - start`. Events whose `ts` is not a number, lies outside `[fromMs, toMs)`,
 * or carry no `role` are ignored; only roles whose summed ms is above 0 are returned. */
export function roleCapHeldMs(
  events: readonly HarnessEvent[],
  fromMs: number,
  toMs: number,
): Record<string, number> {
  const held: Record<string, number> = {};
  const openStart = new Map<string, number>();
  for (const e of events) {
    if (typeof e.ts !== "number" || e.ts < fromMs || e.ts >= toMs) continue;
    const role = e.role as string | undefined;
    if (typeof role !== "string" || role.length === 0) continue;
    const ts = e.ts;
    if (e.type === "role_cap_paused") {
      if (!openStart.has(role)) openStart.set(role, ts);
      continue;
    }
    if (e.type !== "role_cap_resumed") continue;
    const start = openStart.get(role);
    if (start === undefined) continue;
    openStart.delete(role);
    held[role] = (held[role] ?? 0) + (ts - start);
  }
  for (const [role, start] of openStart) {
    held[role] = (held[role] ?? 0) + (toMs - start);
  }
  const result: Record<string, number> = {};
  for (const [role, ms] of Object.entries(held)) {
    if (ms > 0) result[role] = ms;
  }
  return result;
}
