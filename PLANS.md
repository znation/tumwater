# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Pin docs/how-it-works.md's "Scheduling" section's prose claims — the `worktreeSlots` default `maxConcurrent + 1`, the `instances(feature) + 1` plan target (4 at the default), the 1–8 instance range and default 3, the twice-as-many runners, the `feature #2` / `feature-1` display and pause keys, the 24 h claim-idle release, the `no free entry` settle and the `woke (leftover)` wake text — to the code they cite, in a new test/docs-how-it-works-scheduling.test.ts (planned 2026-12-08 by the plan role; independent of the waiting image-input and config-points entries, which take docs/backends.md and their own new test files; no waiting, pending or done entry pins this section's prose — test/docs-how-it-works.test.ts pins only its quoted numeric constants, and the wait-event thresholds and 10-minute warn totals it already pins are not re-pinned here; anchors src/config/config.ts `slotCount`/`defaultConfig`, src/scheduling/claims.ts `planBacklogTarget`/`CLAIM_IDLE_MAX_MS`, src/roles/runner-ids.ts `DEFAULT_INSTANCES`/`runnerIds`/`instancePauseKey`, src/roles/role-labels.ts `roleLabel`, src/config/config-validation-roles.ts `INSTANCE_COUNT`, src/events/event-format-run.ts `runEventMessage`, src/scheduling/scheduling.ts's `"leftover"` wake reason, src/doctor/doctor-check-names.ts `DOCTOR_CHECK_NAMES`, and the `"no free entry"` literal in src/scheduling/admit.ts; touches a new test/docs-how-it-works-scheduling.test.ts and docs/how-it-works.md only where a case measures a claim as drifted)

**Goal.** The operator guide's Scheduling section states how instances, workspaces and the plan
backlog target behave, and nothing reads its prose: a retune of the instance range, the plan
target formula, the runner-id shape or the pause-key rule cannot leave the doc describing a
schedule the scheduler no longer builds.

**Approach.** New test/docs-how-it-works-scheduling.test.ts, one `test(...)` per pinned claim,
following test/docs-how-it-works.test.ts's pattern (read docs/how-it-works.md, extract the quoted
claim with a named regex so a moved sentence fails pointing at itself, and compare against the
imported code's answer — never by recomputing the expected value from the code under test). Where
the doc and the code disagree, the doc changes to the code's rule and the test pins the corrected
sentence. No src behavior change; no re-pin of the numeric constants test/docs-how-it-works.test.ts
already holds (the 30 s wait-event thresholds, the 10-minute warn totals, `maxConcurrentChecks`,
`maintenanceFloorCount`).

**Pinned claims.**
  - the pool default: the doc's "default `maxConcurrent` + 1" for `worktreeSlots` equals
    `slotCount(defaultConfig())` minus `defaultConfig().maxConcurrent`, and an explicit
    `worktreeSlots` wins over the formula (`slotCount({ maxConcurrent: 6, worktreeSlots: 4 })`
    is 4).
  - the plan target: `planBacklogTarget(defaultConfig())` is 4 — the doc's "`instances(feature) + 1`
    eligible plans ahead (4 at the default)" — and with `roles.feature.instances` set to 1 it is 2.
  - the instance range and default: `DEFAULT_INSTANCES` is 3 (the doc's "default 3"), and a config
    loading `roles.feature.instances: 0` or `: 9` is refused while `: 1` and `: 8` load (the
    doc's "1–8").
  - twice the runners: with the default config, `runnerIds` holds `feature` and `feature-2` …
    `feature-6` (six ids for three instances), and with `instances: 1` only the bare `feature` —
    the doc's "above 1 tumwater keeps up to twice as many runners".
  - the display and pause keys: `roleLabel("feature-2")` is "feature #2" (the doc's "shown as
    `feature #2`") and `instancePauseKey(defaultConfig(), "feature")` is "feature-1" while
    `instances: 1` keeps the bare id (the doc's "instance 1's pause shows as `feature-1`").
  - the claim-idle release: `CLAIM_IDLE_MAX_MS` is 24 h (the doc's "sits idle past 24 h" and
    "has sat idle past `CLAIM_IDLE_MAX_MS`").
  - the wake and settle texts: `runEventMessage` on a wake event whose reason is "leftover"
    renders "woke (leftover)" (the doc's "wakes as `woke (leftover)`"), and the `"no free entry"`
    settle literal the doc quotes is present in src/scheduling/admit.ts (source-scan assertion,
    since the settle string is inline there).
  - the doctor row names: `DOCTOR_CHECK_NAMES` holds "workspaces" and "parallel instances"
    (the doc's quoted row names), and the "workspaces" row's stale-pin clause is one day
    (`PIN_STALE_MS` in src/doctor/doctor-contention-checks.ts equals `DAY_MS`; export the constant
    if the test needs it).

**Acceptance criteria.**
- test/docs-how-it-works-scheduling.test.ts passes on the tree, and each case fails when the doc's
  sentence or the cited code changes by one: `DEFAULT_INSTANCES` moving to 4, `slotCount` dropping
  the `+ 1`, `RUNNERS_PER_INSTANCE` moving, `instancePauseKey` returning the bare id at the
  default, `CLAIM_IDLE_MAX_MS` moving off a day, or `runEventMessage` changing its wake format
  each trips the matching case; a moved or reworded doc sentence trips its case's regex assertion.
- docs/how-it-works.md changes only in claims the cases measure as drifted; the merge-pipeline,
  spend and interruptions sections are byte-identical.
- The project's check is green; no src logic edited — one new test file (plus at most one
  `export` keyword on `PIN_STALE_MS`) and doc corrections only.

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
