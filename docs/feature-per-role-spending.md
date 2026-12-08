# Feature: Per-role spending tracking and budget gates

> Written before the 2026-10-16 plain-terms rename, so it uses older words such as loop, tick, landing and fleet; [docs/glossary.md](glossary.md) maps them to today's terms.

## Summary

Upgrade cost accounting from a single fleet-wide number to **per-role** accounting, and
let operators control spend at the role level.

- **Tracking.** The existing usage/cost ledger keeps a per-role breakdown of
  per-tick token usage and estimated cost, aggregated by role id and reported in the
  same windows used today (day / all-time).
- **Surfaces.**
  - `tumwater report` prints a per-role table (ticks, tokens, cost) alongside the
    fleet totals; `--json` exposes the same rows as data.
  - `tumwater report --role <id>` scopes the whole report to one role.
  - Dashboard (GUI) shows a per-role cost breakdown view and/or per-role cost
    column where roles are already listed.
- **Budget gates (operator controls).**
  - A **daily per-role cap** (`maxDailyCostUsdPerRole`) — optional; a role that hits
    its cap logs a `role_cap_paused` event citing the cap (advance signal: a
    `role_cap_warning` event when the role's spend crosses 80% of the cap) and starts
    no new runs until local midnight or a live config edit raises or removes the cap.
    The director is exempt from per-role caps. The existing fleet-wide daily cap keeps
    working independently.
  - When only the fleet-wide cap is set, behavior is unchanged from today.
- **Enforcement points.** Caps are checked at tick start (cheap ledger read), so a
  role's in-flight tick finishes but no new tick starts past the cap.

## User experience

1. Operator sets `"maxDailyCostUsdPerRole": { "feature": 5, "organize": 1 }` in
   `tumwater.json` (absent keys = unlimited for that role, subject to fleet cap).
2. Mid-day, `tumwater report` shows `organize` at $1.02 — the dashboard shows it
   paused with a "daily cap reached" status.
3. Next morning the role resumes automatically; per-role counters start fresh.

## Rationale

- Roles have wildly different costs (e.g., a heavy planning loop vs. a light docs
  loop). A single fleet cap forces operators to starve cheap roles to protect budget
  from expensive ones; per-role caps let both coexist with predictable spend.
- Per-role visibility is the diagnostic half of the same problem: today, "where did
  my spend go" is answerable only by eyeballing tick logs.

## Constraints and notes

- Cost estimation uses the same model/pricing data as today; no new pricing source.
- Caps apply to the **local day** boundary, consistent with the existing daily cap.
- Pausing for a cap must be observable: the hold is stateless — the gate writes no
  pause marker — and lifts at local midnight or when a live config edit raises or
  removes the cap. `tumwater resume --role <id>` does not lift it; that command
  clears only the operator's own pause marker.
- Zero runtime dependencies; ledger stays in local project state (no external DB).
- Keep the config schema backward compatible: the new key is optional and fleet-wide
  behavior is byte-for-byte unchanged when it's absent.
