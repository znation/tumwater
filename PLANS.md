# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the remaining quoted figures in docs/how-it-works.md that have an exported constant — the 4096-character brief-prompt cap, the fixed 80% budget and per-role-cap warning threshold, the 10-consecutive-failure pause, the three 30 s wait-event thresholds, the three 10-minute doctor contention warn totals and the 20 s min-run clock — in test/docs-how-it-works.test.ts (planned 2026-12-08 by the plan role; independent of the waiting bugfix entries, which take no doc or test file; extends the two landed docs-how-it-works pin plans — PLANS-DONE "The numeric defaults docs/how-it-works.md quotes are pinned" and "Pin the six remaining quoted defaults" — which between them pin the timeouts, quarantine figures, fallback cool-down, note caps, `maxConcurrentChecks`, the maintenance floor, `diskReclaimGB`, `worktreeIdleReclaimHours`, the restart cooldown and the daily-cap default, and no waiting, pending or done entry pins the figures below; verified: each figure currently agrees with its constant, so the docs half is a no-op and the deliverable is the new `pinned()` cases plus three `export` keywords; anchors src/brief/brief.ts `BRIEF_TEXT_MAX_CHARS`, src/budget/budget.ts `BUDGET_WARNING_FRACTION`, src/run/run-apply.ts `ERROR_STREAK_BREAKER`, src/git/worktree-pool.ts `SLOT_WAIT_EVENT_MS`, src/orchestrator/orchestrator-launch.ts `PROVIDER_WAIT_EVENT_MS`, src/build/build-check-events.ts `CHECK_WAIT_EVENT_MS`, src/doctor/doctor-contention-checks.ts `SLOT_WAIT_WARN_TOTAL_MS`/`PROVIDER_WAIT_WARN_TOTAL_MS`/`CHECK_WAIT_WARN_TOTAL_MS` (currently module-private — the plan exports them), src/config/config.ts `defaultConfig` `minRunIntervalSeconds`; touches src/doctor/doctor-contention-checks.ts test/docs-how-it-works.test.ts and docs/how-it-works.md only where a quoted figure disagrees)

**Goal.** A retune of any of these quoted figures cannot leave the operator guide stale:
the existing test already pins the timeouts, quarantine figures, fallback cool-down, note caps and
the six defaults; these remaining figures in docs/how-it-works.md each have a value that lives in
a constant the test can cite.

**Approach.**
- Add `export` to the three contention warn totals in src/doctor/doctor-contention-checks.ts
  (`SLOT_WAIT_WARN_TOTAL_MS`, `PROVIDER_WAIT_WARN_TOTAL_MS`, `CHECK_WAIT_WARN_TOTAL_MS`) — no
  behavior change; they keep their `10 * 60_000` values.
- One new `test(...)` case per figure in test/docs-how-it-works.test.ts, using the file's existing
  `pinned()` helper (doc regex + constant comparison). Several doc sentences wrap across lines, so
  each regex must tolerate a line break between the figure and its following words (e.g.
  `/total (\d+)\s+minutes/`, `/waits (\d+) s or more\s+logs a .slot_wait./`):
  - "The prompt is capped at 4096 characters" vs `BRIEF_TEXT_MAX_CHARS` (src/brief/brief.ts).
  - "spend crosses a fixed 80% of the cap" vs `BUDGET_WARNING_FRACTION * 100` (src/budget/budget.ts);
    the per-role sentence "crosses the same fixed 80%" pins the same constant (role-cap-gates.ts
    reaches it through `budgetWarning`).
  - "after 10 consecutive failed runs a role is paused" vs `ERROR_STREAK_BREAKER` (src/run/run-apply.ts).
  - the three "waits 30 s" event sentences (slot_wait / provider_wait / check_wait) vs
    `SLOT_WAIT_EVENT_MS / 1000`, `PROVIDER_WAIT_EVENT_MS / 1000`, `CHECK_WAIT_EVENT_MS / 1000`.
  - the three "warns at/total 10 minutes" contention sentences vs the three
    `*_WAIT_WARN_TOTAL_MS / 60_000` constants, each regex anchored by its surrounding words so the
    provider and check sentences cannot cross-match.
  - "min-run clock (20 s by default)" vs `defaultConfig().minRunIntervalSeconds` (src/config/config.ts).
- Each regex must match the prose exactly as it stands today (every sentence verified present);
  no doc edit unless a figure disagrees with its constant.

**Acceptance criteria.**
- test/docs-how-it-works.test.ts passes on the current tree, and each new case fails when the doc's
  figure or the cited constant changes by one (an off-by-one in either side trips `pinned()`'s
  string comparison; a moved sentence trips the "the doc does not quote a figure here" assertion).
- src/doctor/doctor-contention-checks.ts exports the three warn totals with unchanged values, and
  the project's check is green with the module's existing tests unaffected.
- docs/how-it-works.md is byte-unchanged unless a quoted figure disagrees with its constant, in
  which case the doc is corrected to the constant.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
