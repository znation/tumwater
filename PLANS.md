# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Test CPU, part 2/4: the test harness runs eligible CLI commands in-process, behind a parity guard and a child-mode switch (planned 2026-11-30 by the operator; requires Test CPU part 1/4 landed; touches test/helpers/cli-harness.ts test/cli-harness.test.ts test/cli-harness-parity.test.ts DEVELOPMENT.md)

**Goal.** Use part 1/4's `runCli` for the bulk of the suite's 2,159 CLI starts.
test/helpers/cli-harness.ts's `cli()` (1,694 call sites) and `runCli()` (168) make up most of
them. The commands are mostly read and backlog commands: `role` 249, `plan` 169, `prompt` 167,
`history` 152, `report` 152, `logs` 141, `bug` 103, `questions` 83, `issues` 78, `reviews` 73,
`diff` 69, `salvage` 62. Expected saving: about 230 CPU-s per unit-tier run after CPU hot paths
1–2, about 400 CPU-s before (plans/test-cpu.md).

**Approach.**
- `cliWithEnv(cwd, env, args)` (and so `cli`/`runCli`) runs in-process through
  `runCli(args, { cwd, out, err })` when *all* of these hold:
  - `env` adds or overrides nothing (`cli`/`runCli` pass `{}`).
  - `process.env.PATH` equals the PATH this worker started with (captured at import), so no fake
    git, npm or agent sits first on PATH.
  - `args[0]` is on an explicit allowlist in cli-harness.ts. It starts with the read and backlog
    commands above and excludes `start`, `run`, `tick`, `gui`, `restart`, `stop`, any `--follow`
    form, every `--edit` form (it launches an editor), and every command part 1/4's docblock
    lists as changing process-wide state.
  - `TUMWATER_TEST_CLI` is not `child`. Setting `TUMWATER_TEST_CLI=child` sends every call to a
    child, for bisecting a failure that might come from in-process mode.
- Otherwise the call spawns exactly as today. `spawnCli` (streaming) always spawns.
- In-process results keep the `CliResult` shape: `code`, plus `stdout`/`stderr` assembled from
  the sink. A `CliExit` sentinel caught by anything other than `runCli` must fail loudly. If a
  command resolves while `io.err` holds a `fail` line but the code is 0, throw in the harness
  with the command named: that is a swallowed sentinel.
- New test/cli-harness-parity.test.ts. On one initialized repo with a few plans, bugs, questions
  and history rows, run every allowlisted command form the suite uses, at least one each with and
  without `--json`, both ways (child, then in-process). Assert identical code, stdout and stderr,
  and that `process.getActiveResourcesInfo()` has no more entries after the in-process call than
  before. This file always runs both modes, whatever `TUMWATER_TEST_CLI` says.
- DEVELOPMENT.md: one paragraph on the two modes, the allowlist rule (add a command only with a
  parity case), and `TUMWATER_TEST_CLI=child`.

**Acceptance criteria.**
- The full unit tier passes in both modes: default, and `TUMWATER_TEST_CLI=child npm run
  test:rerun`.
- test/cli-harness-parity.test.ts covers every allowlisted command and passes.
- A spawn census of the default run (cpu-hot-paths.md appendix) counts at most 500 `node …
  dist/src/cli.js` children (2,159 before). An uninstrumented run's user+sys CPU drops by at
  least 150 CPU-s from the same build in child mode, interleaved over two runs per mode.
- test/cli-harness.test.ts's existing cases pass, plus new ones: a call with an env override
  spawns; a call with a fake dir prepended to PATH spawns; `gui` spawns.

### `tumwater report` and `tumwater report --since` tally the post-merge reviews dropped without a verdict, by role, so an operator sees the commits left unreviewed instead of finding them only in the event log (planned 2026-12-01 by the plan role; independent in src of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the team-status entry takes src/team-cli.ts and test/team-cli.test.ts, and the issue-detail entry takes src/github/github-issues-render.ts, src/cli/cli-query-commands.ts, src/gui/gui-issues-commands.ts and their tests; none names src/report/ or test/report*; its docs edits land in docs/cli.md's report row and docs/invariants.md's INV-R5, different lines from the waiting issue entry's issues row and INV-DE6; touches src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-usage-fold.test.ts test/report.test.ts docs/cli.md docs/invariants.md)

**Goal.** The post-merge review drain drops an entry after `POST_REVIEW_FAILURE_LIMIT`
verdict-less runs and logs one `review_dropped` event (`src/merge/merge-post-review-drain.ts`),
whose `source` is the role whose commit it was; that commit stays on main unreviewed.
`tumwater reviews --requeue-dropped` can put those back, and `tumwater reviews --show` can read
one, but the usage report never says how many the team dropped or which role's changes went
unreviewed. The report already ranks `Post-merge rejections by role` (the afterMerge subset of
`review_rejected`) and `Refusals by role`; add the missing sibling: a per-role tally of
`review_dropped` events, in the day report and the `--since` report, carried in their `--json`
and narrowed like every other role map by a role-scoped report.

**Approach.**
- `src/report/report-usage-fold.ts`: add `droppedReviewsByRole: Record<string, number>` to
  `UsageFold` (documented as `review_dropped` events per source role) and to `zeroUsageFold()`
  as `{}`; add `else if (ev.type === "review_dropped") foldReviewDropped(target, ev);` to
  `foldUsageEvent`, the fold being `addTo(target.droppedReviewsByRole, eventRole(ev), 1)`.
- `src/report/report-types.ts`: add optional `droppedReviewsByRole?: Record<string, number>`
  to `ReportDay` and to `SinceReport`, documented zero-means-absent like the sibling maps.
- `src/report/report-data.ts`: in `applyTeamDay` and the role-scoped day path, add
  `setMapIfNonempty(day, "droppedReviewsByRole", fold.droppedReviewsByRole)` and its
  `narrowToRole(fold.droppedReviewsByRole, bases)` twin.
- `src/report/report-since-data.ts`: add the optional field to `sinceRoleMaps`' `Partial`
  group and return
  `...nonemptyObj<SinceReport>("droppedReviewsByRole", scopedByRole(acc.droppedReviewsByRole, bases))`.
- `src/report/report-render.ts`'s `pushReportFrictionLines`: directly after the
  `Post-merge rejections by role` line, add
  `pushPresentRankedLine(lines, "Dropped post-merge reviews by role", rankedBy(data.series, "droppedReviewsByRole"));`
  — present-only, so a drop-free report prints no new line and keeps today's exact output.
- `src/report/report-since-render.ts`'s `pushSinceFrictionLines`: the same line from
  `rankedRoleMap(data.droppedReviewsByRole ?? {})`, directly after its post-merge rejection line.
- `docs/cli.md`'s `tumwater report` row: add the `Dropped post-merge reviews by role` line to the
  enumerated report lines, naming `review_dropped` as its source and the zero-means-absent rule.
  `docs/invariants.md` INV-R5's Guarantee: one sentence saying each `review_dropped` folds into
  `droppedReviewsByRole` by its source role through the one `foldUsageEvent`, absent when none.

**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts,
src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts,
src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report.test.ts,
docs/cli.md, docs/invariants.md.

**Acceptance criteria.**
- Given a day whose events include two `review_dropped` events with `source: "feature"` and one
  with `source: "bugfix"`, the rendered day report contains exactly
  `**Dropped post-merge reviews by role:** feature — 2 · bugfix — 1` in the friction block after
  `Post-merge rejections by role`; the same day with no `review_dropped` event prints no such
  line and its output is unchanged from today's.
- A `--since` report over the same events renders the same line, ranking equal counts by role
  name (`bugfix` before `feature`); a role-scoped day report (`tumwater report --role feature`)
  counts only `feature`'s drops in the same line, and a role-scoped `--since` report does too.
- `tumwater report --json`'s day objects and `--since --json`'s document carry
  `droppedReviewsByRole` with `{"feature":2,"bugfix":1}` for that window; a drop-free report's
  JSON is byte-identical to today's (no key).
- `test/report-usage-fold.test.ts`: `foldUsageEvent` on one `review_dropped` increments
  `droppedReviewsByRole` for its source and leaves `zeroUsageFold().droppedReviewsByRole` empty
  when no drop was folded; an `review_failed`, `review_verdict` or `review_rejected` event
  changes it not at all.
- Existing report, report-scope, report-data and follow tests pass unchanged (the line and key
  are zero-absent), with the new drop cases added to test/report.test.ts.

**Do not.** Count `review_failed`, `review_rejected` or `review_verdict` events as drops; change
`merge-post-review-drain.ts`, `reviews --requeue-dropped`, the failure digest or any existing
report line's wording or order; add a flag; print the line or the JSON key on a drop-free report.

### `tumwater doctor`'s `stale plans` row names planned entries that have waited 14 or more days for a feature run, so a stuck queue is visible without reading `plan --list` (planned 2026-12-01 by the plan role; independent of every waiting entry — none touches src/doctor/ or test/doctor*.ts, and the team-status entry edits docs/how-it-works.md's `tumwater-team status` sentence while this one edits the doctor-row sentence below it; touches src/doctor/doctor-backlog.ts src/doctor/doctor-backlog-plans.ts src/doctor/doctor.ts src/doctor/doctor-check-names.ts test/doctor-backlog.test.ts test/doctor.test.ts docs/feature-doctor.md docs/how-it-works.md)

**Goal.** `tumwater plan --list` shows each waiting plan's age, but only when the operator
asks. `tumwater doctor` warns on stale questions (7 days) and stale bugs (3 days), yet a planned
entry free for the feature role can sit for weeks while the doctor reports every row ok:
feature disabled, feature failing, or a queue long enough that the entry never reaches a
runner. Add the sibling `stale plans` row: a planned entry with no hold, no live claim, and a
filing stamp at least 14 days old is named with the plan-role position `plan --list` prints and
the same `--top`/`--cancel` remedies the stale-bugs row gives.

**Approach.**
- `src/doctor/doctor-backlog.ts`: beside `STALE_BUG_DAYS`, add `export const STALE_PLAN_DAYS = 14`
  documented as an opinionated default with no knob, long enough that a plan waiting behind the
  queue's head or a part in flight does not warn.
- `src/doctor/doctor-backlog-plans.ts`: add `checkStalePlans(root)`, in the shape of
  `checkStaleBugs` (`doctor-backlog-bugs.ts`). `readBacklogChecked(root, "PLANS.md")` supplies
  the no-file outcome; read `plannedPlanEntries(root)` and `backlogInProgress(root).plans`
  (import `backlogInProgress` and `entryHoldAgainst` from `../backlog/backlog-eligibility.js`,
  `plannedPartKeys` from `../backlog/backlog-parts.js`; add `ageInDays` and `filingDate` to the
  `../backlog/backlog.js` import). Build `plannedPartKeys(planned)` once, as `checkHeldBugs`
  does. For each planned entry, skip it when `entryHoldAgainst(entry, parts) !== null` (a
  Refused or Needs-review note, or an unmerged prerequisite) or its parallel claim is non-null
  (a role is on it); skip an undated heading;
  collect `{ position: index + 1, title, days: ageInDays(stamp) }` when `days >=
  STALE_PLAN_DAYS`. Warn once, naming the first as `PLANS.md plan #<position> "<title>" has
  waited <days> d for a run`, the rest through `andMore` as `#<position> "<title>"`, and the
  remedy `check that the feature role is enabled and not failing, move it up with \`tumwater
  plan --top <position>\`, or retract it with \`tumwater plan --cancel <position>\``. The ok row
  reads `no planned plan free for the feature role has waited more than 14 days for a run`.
- `src/doctor/doctor.ts`: register `{ name: "stale plans", run: () => checkStalePlans(root) }`
  directly after the `stale bugs` row.
- `src/doctor/doctor-check-names.ts`: add `"stale plans"` at the same position in
  `DOCTOR_CHECK_NAMES`.
- `test/doctor-backlog.test.ts`: add cases beside the stale-bug ones (the file's
  `daysAgoStamp`/`stampAge` helpers already exist): one stale plan warns with its position,
  title and whole-day age; several warn once with the `andMore` tail; fresh, undated, Refused,
  Needs-review, prerequisite-held, claimed and Done entries all read ok; a missing PLANS.md
  reads `no PLANS.md — nothing to verify`. A claimed plan is built with `freshRunnerState` +
  `saveRunnerState` (imported from `../src/runner/runner-state.js`, as
  test/doctor-checks.test.ts does) carrying a claim whose `key` is the entry's title.
- `test/doctor.test.ts`: add `"stale plans"` to the hard-coded expected row-name list after
  `"stale bugs"`.
- `docs/feature-doctor.md`'s Backlog health list and `docs/how-it-works.md`'s doctor-row
  sentence: name the new row.

**Files touched.** src/doctor/doctor-backlog.ts, src/doctor/doctor-backlog-plans.ts,
src/doctor/doctor.ts, src/doctor/doctor-check-names.ts, test/doctor-backlog.test.ts,
test/doctor.test.ts, docs/feature-doctor.md, docs/how-it-works.md.

**Acceptance criteria.**
- Given PLANS.md with one `## Planned` entry stamped 15 days ago and no note, claim or
  `requires` clause, `tumwater doctor stale plans` prints one warn row whose detail begins
  `PLANS.md plan #1 "<title>" has waited <n> d for a run`, with `<n>` the whole days the
  `plan --list` age suffix shows, and ends with the `plan --top 1` and `plan --cancel 1`
  remedy.
- With two such entries the row names the first and adds `(and 1 more: #2 "<title>")`; with
  only fresh (13-day), undated, Refused, Needs-review, prerequisite-held, claimed or Done
  entries the row reads ok with `no planned plan free for the feature role has waited more than
  14 days for a run`; a missing PLANS.md reads `no PLANS.md — nothing to verify`.
- `tumwater doctor --list-checks` and shell completion include `stale plans` between `stale
  bugs` and `held bugs`, and the full report lists the row in that position.
- Existing doctor tests pass unchanged except the two updated expected-name lists; the new
  cases pass.

**Do not.** Warn on a plan held by a note or an unmerged prerequisite, or on one a role
currently claims; change `plan --list`, the stale-bug or stale-question thresholds, or any
existing doctor row's wording or order; add a flag or a dashboard alert.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
