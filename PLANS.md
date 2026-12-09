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

### Pin docs/config.md's opening-paragraph prose claims — the `maintenancePerWorkMerge` default 2 with its floor of 12, the `diskHoldGB` default 10 with the 5 GB recovery hysteresis, the `diskReclaimGB` default 40, the `worktreeIdleReclaimHours` default 24 with its hourly pass, the 80% budget warning, notify's once-a-minute paging gap and the `merge_failed` test event, the quietHours director exemption, the 1–8 instance range with default 3, and the per-role `minRunIntervalSeconds` catalog — to the code they cite, in a new test/docs-config-prose.test.ts (planned 2026-12-08 by the plan role; independent of the waiting Scheduling entry, which takes docs/how-it-works.md and its own new test file — no waiting, pending or done entry pins this doc's opening-paragraph prose: test/config-doc.test.ts pins only the two key tables' key order and the top-level table's Default cells, and test/docs-config-per-role-gates.test.ts only the `maxDailyCostUsdPerRole`/`quietHoursPerRole` rows; anchors src/config/config.ts `defaultConfig` (its `maintenancePerWorkMerge`, `diskHoldGB`, `diskReclaimGB`, `worktreeIdleReclaimHours` values and its `roles.*.minRunIntervalSeconds` catalog), src/gates/maintenance-quota-gates.ts `MAINTENANCE_DAILY_FLOOR`, src/gates/disk-gates.ts `DISK_HOLD_HYSTERESIS_GB`, src/team/team-reclaim.ts `pollIdle`'s `HOUR_MS` throttle, src/budget/budget.ts `BUDGET_WARNING_FRACTION`, src/events/event-notify.ts `NOTIFY_MIN_GAP_MS`, src/events/notify-test.ts `NOTIFY_TEST_TYPE` (currently module-private — the plan exports it), src/scheduling/quiet-hours.ts `roleQuietHeldRoles`, src/config/config-validation-roles.ts's `INSTANCE_COUNT` rule reached through `validateConfig`, and src/roles/runner-ids.ts `DEFAULT_INSTANCES`; touches a new test/docs-config-prose.test.ts, one `export` keyword on `NOTIFY_TEST_TYPE`, and docs/config.md only where a claim disagrees)

**Goal.** The operator's first page for settings quotes concrete figures and rules in its opening
paragraph — the maintenance ratio and floor, the disk hold and reclaim defaults with their
thresholds, the idle-reclaim window and its hourly cadence, the 80% budget warning, notify's
once-a-minute paging and `merge_failed` test event, the quietHours director exemption, the 1–8
instance range, and the per-role run-interval catalog. Nothing reads that prose: test/config-doc.test.ts
scans only the two key tables' key order and the top-level table's Default cells, and a retuned
constant or a loosened exemption cannot leave the intro describing behavior the code no longer has.

**Approach.** New test/docs-config-prose.test.ts, one `test(...)` per pinned claim below, each
following test/docs-how-it-works.test.ts's pattern: read docs/config.md, extract the quoted claim
with a named regex so a moved or reworded sentence fails pointing at itself, and compare against the
imported code's answer — never by recomputing the expected value from the code under test. Where
the doc and the code disagree, the doc changes to the code's rule and the test pins the corrected
sentence. No src behavior change; the only src edit allowed is adding `export` to
`NOTIFY_TEST_TYPE` in src/events/notify-test.ts so the test-event type is importable.

**Pinned claims.**
  - the maintenance quota: the doc's "default 2" equals `defaultConfig().maintenancePerWorkMerge`,
    and its "floor of 12" equals `MAINTENANCE_DAILY_FLOOR`.
  - the disk hold: the doc's "default 10" equals `defaultConfig().diskHoldGB`, and its "recovers
    5 GB above it" equals `DISK_HOLD_HYSTERESIS_GB`.
  - the pressure reclaim: the doc's "default 40" equals `defaultConfig().diskReclaimGB`.
  - the idle reclaim: the doc's "default 24" equals `defaultConfig().worktreeIdleReclaimHours`,
    and its "hourly pass" matches the throttle `pollIdle` applies (`HOUR_MS`: one pass armed per
    hour) — asserted against `HOUR_MS` from src/text/datetime.ts, not by running the timer.
  - the budget warning: the doc's "at 80% of the cap" equals `BUDGET_WARNING_FRACTION * 100`.
  - notify paging: the doc's "pages at most once a minute" equals `NOTIFY_MIN_GAP_MS` in minutes,
    and its "`tumwater notify --test` sends `merge_failed`" equals `NOTIFY_TEST_TYPE` (exported).
  - the director exemption: `roleQuietHeldRoles({ director: "00:00-23:59" }, ["director"], now)`
    is empty at a time inside the window — the doc's "(the director is exempt)" — while a non-director
    role under the same window is held.
  - the instance range: `DEFAULT_INSTANCES` is 3 (the doc's "default 3"), `validateConfig` refuses
    `roles.feature.instances: 0` and `: 9` while `: 1` and `: 8` load (the doc's "1–8"), and an
    `instances` entry on a non-instance role (e.g. `roles.qa`) is refused ("accepted only for
    feature and bugfix" — checked through the `INSTANCE_ROLES` set's gate in config validation).
  - the per-role run-interval catalog: the `minRunIntervalSeconds` role-table row's quoted values
    match `defaultConfig().roles` — 3600 for plan and organize, 1800 for readme, 7200 for qa, ci,
    selfcheck and feedback, 21600 for steward.

**Acceptance criteria.**
- test/docs-config-prose.test.ts passes on the tree, and each case fails when the doc's sentence or
  the cited code changes by one: `MAINTENANCE_DAILY_FLOOR` moving off 12, `DISK_HOLD_HYSTERESIS_GB`
  moving off 5, `BUDGET_WARNING_FRACTION` moving off 0.8, `NOTIFY_MIN_GAP_MS` moving off 60 s,
  `DEFAULT_INSTANCES` moving off 3, `INSTANCE_COUNT`'s bounds widening, the director exemption
  dropping, or any `defaultConfig()` figure moving each trips the matching case; a moved or reworded
  doc sentence trips its case's regex assertion.
- docs/config.md changes only in claims the cases measure as drifted; both key tables and the
  Notify events table are otherwise byte-identical.
- The project's check is green; no src logic edited — one new test file plus the `export` keyword on
  `NOTIFY_TEST_TYPE` and doc corrections only.

### Wake the director when the issues mirror queues an issue prompt, so mirroring starts at the first eligible poll instead of waiting out the self-requeue interval clock (planned 2026-12-08 by the director role from a user request; independent of the two in-flight docs-pinning entries — no shared files)

User request 2026-12-08: the GUI banner "GitHub issues are waiting to be mirrored" tells the
operator the team is waiting; instead of telling, kick the director off immediately once an
issue prompt is queued.

Goal: when `queueOneIssue` (src/github/issue-scan.ts) submits the composed issue prompt with
`submitRolePrompt`, the director runs at the first poll it is eligible — no deferral to the
clock a just-ended run scheduled.

Why it waits today: the mirror prompt is stamped when the orchestrator enqueues it, which is
often while a director run is in flight. After that run ends, every deliverable prompt is
stamped at or before `lastRunEndedAt`, so `skipRunner`'s `allDeliverablesPredateLastRun`
(src/scheduling/skip.ts) sets `inboxSelfRequeued`, and `directorGate`'s
`inboxSelfRequeued` arm (src/scheduling/scheduling.ts) defers the inbox to
`dueOnMinInterval` — `now >= s.nextRunAt`, where `nextRunAt` is whatever the just-ended run's
outcome scheduled (a min-interval or an advanced backoff step, possibly minutes out). The
self-requeue gate exists to stop a director's own `requeueUnfulfilled` prompt re-firing at the
~2 s poll cadence; a mirror prompt the orchestrator queued is not that case, but it is
classified as it.

Approach: in `queueOneIssue`, immediately after `submitRolePrompt`, request a director wake via
the existing operator-intent seam `requestWake(root, [DIRECTOR_ROLE])` (src/operator/operator-
intent.ts — the same call `submitRolePromptAndWake` composes). The wake marker is consumed
within the same poll (`consumeWakeRequest` runs after `pollGithubIssues` in
src/orchestrator/orchestrator-poll.ts): `RoleRunner.wake` applies `clearBackoff` (backoff 0,
`nextRunAt = now`, `wokenAt = now`, src/scheduling/backoff.ts), so `dueOnMinInterval` admits the
prompt on the very next eligibility check even under `inboxSelfRequeued`. When a director run is
in flight, the marker is consumed mid-run and `restoreMidRunWake` (src/scheduling/backoff.ts,
called by the run's end-save in src/run/run-apply.ts) re-applies the demand after
`applyRunOutcome` re-stamps `lastRunEndedAt` — so the mirror prompt runs at the first poll after
the run ends. Offline (no team running), `requestWakeOutcome`'s offline arm clears the state
file's backoff the same way.

Constraints the plan holds:
- The one-issue-prompt-at-a-time queue (decision 5) is unchanged: `nextIssuePrompt` still
  returns null while a queued prompt opens `GitHub issue #`; the second waiting issue is
  offered — and woken — on a later poll once the first settles.
- The `ownPinDraining` hold (src/scheduling/skip.ts) stands: a wake does not admit a
  promptless recovery run while the director's own change drains; the drain ends first, then
  the inbox arm runs.
- The wake event's wording stays: `applyWakeMarker` logs `reason: "operator"` for every wake;
  this run accepts that for mirror wakes rather than widening the reason vocabulary.
- src/ui/team-alert-status.ts (the banner) is untouched — the banner stays true until the
  director actually starts mirroring; it just stops describing a long wait.

Files touched: src/github/issue-scan.ts (`queueOneIssue` and the `pollGithubIssues` doc
comment's "offer the next unmirrored issue" sentence, to name the wake); test/github-issue-
queue.test.ts (or a new focused test file if that suite's shape does not fit); docs/invariants.md
only if the GitHub issues mirror section's pinned statements (the INV-DE block) disagree with
the wake — extend rather than reword if so.

Acceptance criteria:
- After `queueOneIssue` enqueues an issue, a wake request for the director is on disk (or,
  offline, the director's state carries `wokenAt`/cleared backoff): a test that enqueues via
  `queueOneIssue` against a fake config and asserts the wake lands.
- A scheduling-level test pins the behavior change: with an inbox prompt stamped at or before
  `lastRunEndedAt` (`inboxSelfRequeued` true) and the wake applied (`nextRunAt` now),
  `isEligible` returns `{ run: true, reason: "inbox" }`; without the wake it still defers to
  `dueOnMinInterval` (the self-requeue hot-loop guard itself is unchanged).
- A test pins the mid-run case: a wake consumed while `wokenAt > lastRunStartedAt` is restored
  by `restoreMidRunWake` at the run's end-save so the mirror prompt is due next poll; a cut-off
  outcome's `resumePending` still does not restore (already pinned behavior, not regressed).
- `nextIssuePrompt`'s one-prompt rule and the declined/fixed/hold gates are unedited; their
  existing tests pass unchanged.
- The project's check (`npm run test`) is green.

### Re-route an issue the mirror already mirrored when its GitHub copy changes afterwards — an edit or a new comment sets the issue back in the queue instead of leaving the mirroring entry stale (planned 2026-12-08 by the director role from a user request; independent of the in-flight wake and docs-pinning entries — no shared files beyond the GitHub-mirror tests)

User request 2026-12-08: "Do GitHub issues that are mirrored take into account edits after the
fact, or further comments/replies on the issue? They should." Today they do not: once a
`### ` heading carries `mirrors GitHub issue #<n>`, `nextIssuePrompt`
(src/github/issue-queue.ts) skips the issue on every poll (`if (mirrors.has(row.number) &&
!isReopened(ledger, row)) continue;`), so a later edit or comment on the GitHub issue never
reaches the director and the mirroring entry can drift silently from what the thread now says.
The only change signals that exist today are `isDeclinedHold` (a declined issue offered again
once its `updatedAt` differs) and `isReopened` (tied to a `closed` record). A mirrored issue has
neither.

Goal: the scan records, per mirrored issue, the `updatedAt` it was mirrored at; a later `updatedAt`
change on GitHub's copy (which covers a body/title edit and a new comment alike — GitHub bumps
`updated_at` on both) makes the issue due again in the queue, with a prompt that says the thread
moved since mirroring so the director updates the existing entry in place rather than mirroring
the issue a second time.

Approach:
- Ledger (src/github/github-issues-state.ts): add an optional field
  `mirrored?: Record<string, { updatedAt: string; at: number }>` — the issue's `updatedAt` as of
  the scan that first observed it mirrored, and when that scan ran. Add a predicate
  `isMirroredChanged(ledger, row)`: the row is mirrored, a `mirrored` record exists for it, and
  `record.updatedAt !== row.updatedAt` (exact string equality, the same comparison rule
  `isDeclinedHold` uses — a mismatch fails open toward offering, never toward hiding). Absent
  record or equal strings: not changed. Also read the predicate in `githubIssuesSummary` so a
  changed-mirrored issue counts in the `unmirrored` fold the banner and status read (the fold's
  doc comment names the new condition).
- Scan (src/github/issue-scan.ts, `scanGithubIssues`): inside the ledger rewrite, for each listed
  open trusted row that is mirrored, write `mirrored[<n>] = { updatedAt: row.updatedAt, at: now }
  ` only when no record exists yet or the existing record's `updatedAt` equals the row's previous
  one from `previous` — i.e. the baseline moves forward only while the issue is quiet, so an edit
  that lands before the scan sees the mirror still baselines at the edited state rather than
  silently absorbing silent drift. A row whose `updatedAt` differs from the recorded baseline is
  left alone: the record stays at the mirrored state until the queue re-offers and the director's
  next run merges an updated entry, at which point the quiet scan re-baselines. Drop the record
  when the issue leaves the open list (it rides the same spot as the `closedRows` reopen filter).
- Queue (src/github/issue-queue.ts, `nextIssuePrompt`): the mirror skip becomes
  `if (mirrors.has(row.number) && !isReopened(ledger, row) && !isMirroredChanged(ledger, row))
  continue;` — the changed-mirrored issue then falls through the existing queued-hold, declined
  and fixed gates untouched (a `fixedIn` record still settles it permanently, and the 24 h hold
  still applies to a re-offer that already happened). In `composePrompt`, when
  `isMirroredChanged` holds, extend the preamble: `... and its backlog entry mirrors it, but the
  issue was edited or commented on afterwards (<updatedAt>)` — and the fixed ask already routes
  "if an existing entry already covers it, add that phrase to the entry instead", which is the
  right instruction for this case; no ask change needed.
- `queueOneIssue` is unedited: its `queued[<n>]` record (with the `updatedAt` it saw) already
  governs the re-offer hold, and `restoreIssueTimedHold`'s double-mirror guard stands — the
  re-offer only fires after the baseline scan observed the merged mirror.

Edge cases the plan holds:
- A `mirrored` record for an issue that stops being mirrored (entry retired) simply stops being
  read — `mirrors.has` is false — and the record drops with the row when it leaves the open list.
- Untrusted issues keep never being offered (the `row.trusted` gate is ahead of the mirror skip).
- The `retiredOnly` ledger list and the close pass (src/github/issue-close.ts) are unedited.

Files touched: src/github/github-issues-state.ts (`GithubIssuesLedger.mirrored`,
`isMirroredChanged`, the `unmirrored` fold), src/github/issue-scan.ts (`scanGithubIssues` baseline
recording), src/github/issue-queue.ts (`nextIssuePrompt` skip, `composePrompt` preamble),
test/github-issues-state.test.ts, test/github-issue-scan.test.ts, test/github-issue-queue.test.ts
(new cases), docs/steering.md (the mirror paragraph — one added sentence: a mirrored issue whose
GitHub copy is later edited or commented on goes back to the director to update its entry),
docs/invariants.md (extend the INV-DE block's guarantee text with the changed-mirrored re-offer,
and its Binds/Pinned-by lists).

Acceptance criteria:
- State test: `isMirroredChanged` is false with no record, true on a differing `updatedAt`, false
  on an equal one; the `unmirrored` fold counts a changed-mirrored trusted issue and not an
  unchanged one.
- Scan test: a scan that first sees an issue mirrored writes the `mirrored` baseline; a later scan
  with a changed `updatedAt` keeps the baseline; a quiet scan re-baselines after the mismatch has
  been settled; an issue leaving the open list drops its record.
- Queue test: a mirrored issue with a changed baseline is offered again past the mirror skip, while
  an unchanged mirrored issue is still skipped; the composed prompt's preamble names the
  edit/comment; the existing declined/fixed/hold tests pass unchanged.
- docs/invariants.md's INV-DE block and docs/steering.md's mirror paragraph state the new
  behavior.
- The project's check (`npm run test`) is green.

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
