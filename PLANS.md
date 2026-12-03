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

### `tumwater doctor` warns when a role keeps losing runs to the pre-queue self-check, naming the role's reverted streak and the fix, so an operator sees a role whose changes keep being discarded instead of reading a run of quiet `no change`s (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater history <role> <n>` billing-cell entry (src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md), and the `tumwater-team runs` self-check-reverted suffix entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md); it adds one observational RunnerState counter and one doctor row, and no flag, config key, event field, status cell, GUI surface, report line or backlog column; it is the sibling of the landed `cut-off streaks` doctor row, which reads the same kind of persisted streak; touches src/runner/runner-state-types.ts src/runner/runner-state-load.ts src/run/run-apply.ts src/doctor/doctor-holds.ts src/doctor/doctor.ts src/doctor/doctor-check-names.ts test/run-apply.test.ts test/doctor-holds.test.ts test/doctor.test.ts)

**Goal.** A run whose pre-queue self-check's one-turn fix-up cannot close its findings reverts the whole change and ends `no_change` with `selfCheckReverted: true` (src/run/run-stage.ts), and the unclosed finding is filed as one deduped BUGS.md entry. Each reverted run still burns its whole authoring spend, and a role can repeat this for hours while the filed bug waits behind other work — but nothing counts the repetition: `tumwater history` marks one run, the failure digest prices the loss per episode, and `tumwater doctor`'s `cut-off streaks` row counts only context-ceiling losses. Count consecutive self-check-reverted runs per role, like `cutOffStreak`, and warn from doctor when the count shows a pattern, naming the fix the role's filed bug already holds. Two or more is the bar: one revert is ordinary, as `CUT_OFF_STREAK_WARN` treats a cut-off.

**Approach.**
- src/runner/runner-state-types.ts: add `revertedStreak?: number` beside `cutOffStreak`, documented as the consecutive runs whose pre-queue self-check fix-up reverted the whole change (`selfCheckReverted`), observational only — read by the doctor's `self-check reverts` row, never by scheduling — reset by any outcome that is not a reverted run, and absent on older states reads as 0.
- src/runner/runner-state-load.ts: heal it beside `cutOffStreak` with `healOptionalNumber(s, "revertedStreak");`, so a corrupt persisted value reads as 0 rather than defeating the threshold.
- src/run/run-apply.ts: add `export const REVERTED_STREAK_WARN = 2;` beside `CUT_OFF_STREAK_WARN`, with the same "two is a pattern, one is ordinary" rationale; in `applyRunStreaks`, after the cut-off line, set `s.revertedStreak = bumpOrResetStreak(s.revertedStreak, outcome.selfCheckReverted === true);` with a comment saying a reverted run is also a `no_change` but only the discarded-work subset grows this count; extend `bumpOrResetStreak`'s doc comment to name the reverted streak among the counters that share it.
- src/doctor/doctor-holds.ts: add `export function checkSelfCheckRevertStreaks(root, config)` beside `checkCutOffStreaks`. It returns `uncheckedConfigOutcome()` for an undefined config, `okOutcome("no role losing runs to its own self-check")` when no enabled role reaches the bar, and otherwise a `warnOutcome` of `reverted run after run: ` + one phrase per hit joined by `; `, each phrase `` `${roleLabel(s.role)}: ${s.revertedStreak} consecutive runs reverted by the pre-queue self-check` ``, followed by a fix clause naming the run's filed bug: ` — fix the finding the run's filed bug names, or give the role a smaller task`. Load states through `loadRunnerStates`, as the neighbouring checks do.
- src/doctor/doctor.ts: register the step in `doctorSteps` right after `cut-off streaks`, `{ name: "self-check reverts", run: () => checkSelfCheckRevertStreaks(root, config) }`.
- src/doctor/doctor-check-names.ts: add `"self-check reverts"` to `DOCTOR_CHECK_NAMES` immediately after `"cut-off streaks"`, so the CLI accepts the row name and the completion offers it.

**Files touched.** src/runner/runner-state-types.ts, src/runner/runner-state-load.ts, src/run/run-apply.ts, src/doctor/doctor-holds.ts, src/doctor/doctor.ts, src/doctor/doctor-check-names.ts, test/run-apply.test.ts, test/doctor-holds.test.ts, test/doctor.test.ts.

**Acceptance criteria.**
- `applyRunOutcome` on a `no_change` outcome carrying `selfCheckReverted: true` sets `revertedStreak` to 1, and a second such run sets it to 2; a following plain `no_change` (no flag), and each of a `changed`, `queued`, `error`, `skipped` and `cutOff`-only outcome, resets it to 0.
- A loaded state file holding `"revertedStreak": "3"` (or a negative or `NaN`) reads `revertedStreak: 0`; a state with the key absent reads 0 and saves without errors.
- `checkSelfCheckRevertStreaks` with a v2 state at `revertedStreak: 2` returns a `warn` whose detail names the role label, `2 consecutive runs reverted by the pre-queue self-check`, and the fix clause; one at 1, at 0, or with no key returns the `ok` detail `no role losing runs to its own self-check`; an undefined config returns the `not checked — tumwater.json unreadable` outcome.
- `runDoctor`'s composed report lists the row `self-check reverts` immediately after `cut-off streaks`, and `tumwater doctor "self-check reverts"` (quoted, as the other multi-word check names are) runs exactly that row.
- test/run-apply.test.ts adds the reverted-streak cases beside its existing no-change and skip-streak cases; test/doctor-holds.test.ts adds the three `checkSelfCheckRevertStreaks` cases beside the `checkCutOffStreaks` ones; test/doctor.test.ts's expected report-order array gains `self-check reverts` after `cut-off streaks` (its `DOCTOR_CHECK_NAMES`-minus-conditional comparison stays green).

**Do not.** Emit a warning event when the streak crosses the bar, add a status/team-CLI cell or GUI surface, a report line, a `--json` field, a flag or a config key; count plain `no_change` runs, change what `selfCheckReverted` means or how the self-check files its bug; read the event log instead of the persisted counter; or expose `revertedStreak` in the status payload.

### `tumwater report` and `tumwater report --since` count each role's self-check-reverted runs, so an operator sees which role keeps losing authoring to its own pre-queue self-check over a window instead of only the single-run markers `tumwater history` and `tumwater-team runs` show (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight `tumwater doctor` self-check-reverted streak entry (src/runner/, src/run/run-apply.ts, src/doctor/); it reads the already-landed `run_end.selfCheckReverted` flag without changing it, includes no runner-state field, doctor row, status cell or GUI chart, and touches only the report files, their tests and docs/cli.md)

**Goal.** A run whose pre-queue self-check's one-turn fix-up reverts the whole change ends `no_change` with `run_end.selfCheckReverted: true` (src/run/run-stage.ts), and three surfaces already mark that single run: `tumwater history`'s listing suffix, `tumwater-team runs`' suffix, and the failure digest's loss pricing. `tumwater report` folds the same `run_end` into `Runs by role` and its no-change tally but never separates the discarded-work subset, and it already counts the sibling context-ceiling losses as `Cut-off runs by role`. Count self-check-reverted runs per role the same way, so a role that keeps burning authoring on findings its own fix-up reverts is visible as a repeated loss over a day or window rather than only one row at a time. The run stays counted in `Runs by role`; this is a parallel tally, never a subtraction.

**Approach.**
- src/report/report-usage-fold.ts: `UsageFold` gains `selfCheckRevertedRunsByRole: Record<string, number>` beside `cutOffRunsByRole`, documented as `run_end` events per role whose `selfCheckReverted` is true — the discarded-work subset of the no-change runs, a parallel tally never subtracted from `runsByRole`. `zeroUsageFold` seeds it `{}`. In `foldRunOutcomes`, beside the cut-off line, add `if (ev.selfCheckReverted === true) addTo(target.selfCheckRevertedRunsByRole, role, 1);`.
- src/report/report-types.ts: `ReportDay` gains optional `selfCheckRevertedRunsByRole?: Record<string, number>` (absent when the day has none, like `cutOffRunsByRole`); `SinceReport` gains optional `selfCheckRevertedRunsByRole?: Record<string, number>` (absent when the window has none, like `cutOffRunsByRole`). Both doc comments name the `run_end` flag and the never-subtracted rule.
- src/report/report-data.ts: in `applyTeamDay`, add `setMapIfNonempty(day, "selfCheckRevertedRunsByRole", fold.selfCheckRevertedRunsByRole);` beside the cut-off line; in `applyRoleDay`, add `setMapIfNonempty(day, "selfCheckRevertedRunsByRole", narrowToRole(fold.selfCheckRevertedRunsByRole, bases));` beside its cut-off line, so `tumwater report --role` narrows it like the other per-role maps.
- src/report/report-since-data.ts: add `"selfCheckRevertedRunsByRole"` to the `Partial<Pick<SinceReport, …>>` field list beside `"cutOffRunsByRole"`, and in the returned window object add `...nonemptyObj<SinceReport>("selfCheckRevertedRunsByRole", scopedByRole(acc.selfCheckRevertedRunsByRole, bases)),` beside the cut-off entry.
- src/report/report-render.ts: in `pushReportFrictionLines`, immediately after the `Cut-off runs by role` line, add `pushPresentRankedLine(lines, "Self-check reverted runs by role", rankedBy(data.series, "selfCheckRevertedRunsByRole"));` — zero-means-absent, so a day with none prints no line.
- src/report/report-since-render.ts: in `pushSinceFrictionLines`, immediately after the `Cut-off runs by role` line, add `pushPresentRankedLine(lines, "Self-check reverted runs by role", rankedRoleMap(data.selfCheckRevertedRunsByRole ?? {}));` — the same zero-means-absent rule.
- docs/cli.md: in the `tumwater report` row's per-role-line sentence, after the cut-off-runs clause, add that each `run_end` whose `selfCheckReverted` is true is counted per role as `Self-check reverted runs by role` (a day or window with none prints no line; the run still counts in `Runs by role`).

**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report.test.ts, test/report-data.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a day whose `run_end` events are two `no_change` runs for `feature` (one with `selfCheckReverted: true`) and one plain `no_change` for `clean`, `tumwater report --days 1` prints `**Self-check reverted runs by role:** feature — 1` after `**Failed runs by role:**` and after `**Cut-off runs by role:**` when that line prints, and names neither `clean` nor the plain run; the same day's `--json` series carries `selfCheckRevertedRunsByRole: { "feature": 1 }`.
- The same events under `tumwater report --since 6h` print the same line in the same position, and its top-level `--json` carries `selfCheckRevertedRunsByRole: { "feature": 1 }`.
- Two roles' counts rank by count descending then role name ascending, the same order as `Cut-off runs by role`.
- `tumwater report --role feature` keeps `{ "feature": 1 }` and drops `clean`; a role with none omits the key.
- A day or `--since` window with no `selfCheckReverted` run prints no `Self-check reverted runs by role` line and omits the key from its JSON; a `--days` report with no reportable lines is otherwise unchanged.
- A self-check-reverted run still appears in `Runs by role` with the same count as before this change, so the new line adds to the report and subtracts from nothing.
- test/report-usage-fold.test.ts adds a case folding a `run_end` with `selfCheckReverted: true`, one with `false`, and one without the field, asserting `{ feature: 1 }` and that `runsByRole` still counts all three; test/report.test.ts extends the cut-off case with the day and `--since` renders, their JSON, the ordering, the role scope and the quiet absences; test/report-data.test.ts narrows a scoped day's map the way its `cutOffRunsByRole` case does.
- docs/cli.md's `tumwater report` row names `Self-check reverted runs by role`.

**Do not.** Add a dashboard chart, card or endpoint; add or change a `RunnerState` field, doctor row, status cell, CLI flag, config key or event field; change `selfCheckReverted`'s meaning, the stage self-check's revert/filing path, or the failure digest; count plain `no_change` runs; or touch the waiting Test CPU files.

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard's Summary/By model tables count each group's self-check-reverted runs in a `self-check reverted` column, so an operator sees which role or model keeps losing authoring to its own pre-queue self-check instead of reading those discarded runs as ordinary no-change runs (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `tumwater report` self-check tally entry (src/report/) and the in-flight `tumwater history <role> <n>` trail-header entry (src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md); it reads the already-landed `RunRow.selfCheckReverted` and the landed listing marker, adds no runner-state field, doctor row, status cell, report line, run_end field, flag, config key or endpoint, and shares docs/cli.md's history row with the trail-header entry only across different clauses (`--summary` vs the run-detail header); it mirrors the landed `cut off` summary column beside it and touches src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** A run whose pre-queue self-check's one-turn fix-up reverted the whole change ends `no_change` with `run_end.selfCheckReverted: true`; each `RunRow` keeps it (`history-data.ts`), `tumwater history`'s listing marks it `no change (self-check reverted)`, and the report (in flight) tallies it per day. `history --summary` (`--by role` and `--by model`) folds that row into the `none` class beside the landed `cut off` column, so a role or model that keeps throwing away its authoring is indistinguishable from one that deliberately no-changed. Count those rows explicitly in the summary, next to the class they refine, exactly as `cutOffRuns` already does.

**Approach.**
- src/history/history-data.ts: add an optional `selfCheckRevertedRuns?: number` to `HistorySummaryRow` beside `cutOffRuns`, documented zero-absent (the key appears only when at least one contributing row carried the flag, so a group with none keeps today's exact JSON shape) and counted in `none` as well — this column only names the subset. `HistoryModelSummaryRow` (`Omit<HistorySummaryRow, "role"> & { model }`) inherits it. In `tallyRows`, beside the `cutOffRuns` line, add `if (row.selfCheckReverted === true) t.selfCheckRevertedRuns = (t.selfCheckRevertedRuns ?? 0) + 1;`.
- src/history/history-render.ts: add `"reverted"` to `renderSummaryTable`'s `Col` union, to `baseCols` between `"cutoff"` and `"refused"`, and to `colLabel` as `self-check reverted`; add a `cell` arm `c === "reverted" ? (r.selfCheckRevertedRuns === undefined ? "—" : String(r.selfCheckRevertedRuns))` beside the `cutoff` arm. `renderSummary`, `renderModelSummary` and `tumwater start --for`'s window summary all gain the column through this one table.
- src/ui/gui/gui-client-history.ts: in `summaryTableHtml`, add `cell(r, "selfCheckRevertedRuns", (n) => (n === undefined || n === null ? "—" : String(Number(n))))` directly after the `cutOffRuns` cell and `<th class='num'>Self-check reverted</th>` directly after the `Cut off` header; update the comment above it that lists the columns.
- docs/cli.md's history row: in the `--summary` clause, after the `cut off` column description and before the `refused` column description, say the summary counts each group's self-check-reverted runs in a `self-check reverted` column between `cut off` and `refused` (the runs whose pre-queue self-check reverted their whole change, still counted in `none`).

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given rows for `clean` that are (a) `no_change` with `cutOff: true` and `selfCheckReverted: true`, (b) `no_change` with `selfCheckReverted: true`, (c) plain `no_change`, and one plain `no_change` for `bugfix`, `summarizeRunRows` returns `selfCheckRevertedRuns: 2`, `cutOffRuns: 1` and `none: 3` for `clean`, no `selfCheckRevertedRuns` key for `bugfix`, and `2` for `total`; `summarizeRunRows([])`'s total has no key. `--by model` counts the same per model.
- `renderSummary`'s header line matches `none\s+cut off\s+self-check reverted\s+refused`; the `clean` row's `self-check reverted` cell is `2` while its `none` is `3`, and a group with none renders `—` there. `renderModelSummary` shows the same column and counts per model.
- `tumwater history --summary` prints that header and the per-role and total counts; `tumwater history --summary --json` carries `selfCheckRevertedRuns` only for rows with at least one such run. `tumwater start --for`'s printed window summary gains the same column through `renderSummary`.
- The dashboard's `histSummaryHtml`/`histModelSummaryHtml` carry a `Self-check reverted` header between `Cut off` and `Refused`, render the count for a row carrying `selfCheckRevertedRuns`, and `—` for one without; the existing header-list and exact-row assertions in test/gui-client-history.test.ts are updated for the added column.
- test/history-data.test.ts adds a `summarizeRunRows`/`summarizeRunRowsByModel` case beside the `cutOffRuns` one and a `renderSummary` column case beside its `cut off` one, working expected values from the fixture rows; test/gui-client-history.test.ts adds a summary-table case beside the `cut off` one.
- docs/cli.md's history row names the `self-check reverted` summary column between `cut off` and `refused`.

**Do not.** Change `RunRow.selfCheckReverted` or its derivation, the listing's `no change (self-check reverted)` text, the trail header, the `none` class (self-check-reverted runs stay counted there), the `cut off` column, or the report files, src/team-cli.ts, src/run/ or src/doctor/; add a flag, config key, event field, endpoint or new summary grouping.

### `tumwater history <role> <n>`'s trail header marks a run whose pre-queue self-check reverted its whole change, so an operator who opens a discarded run's trail sees why its work vanished instead of reading `no change` with no explanation (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `tumwater doctor` self-check-reverted streak entry (src/runner/, src/run/run-apply.ts, src/doctor/) and the in-flight `tumwater report` self-check tally entry (src/report/); it reads the already-landed `run_end.selfCheckReverted` flag, adds no runner-state field, doctor row, report line, status cell, listing marker, CLI flag, config key or event field, and touches only the run-detail files, their tests and docs/cli.md)

**Goal.** A run whose pre-queue self-check's one-turn fix-up reverts the whole change ends `no_change` with `run_end.selfCheckReverted: true` (src/run/run-stage.ts). Three surfaces already mark that single run — `tumwater history`'s listing (`no change (self-check reverted)`), `tumwater-team runs` (` (self-check reverted)`) and the failure digest's loss pricing — and the trail header explains its sibling truncation: `tumwater history <role> <n>` prints `cut off at the context ceiling` when `run_end.cutOff` is true (`runCutOffCell`, src/history/run-detail-render.ts). A reverted run's trail header says only `no change`, so an operator who follows the listing marker into the run reads a clean result with no sign the authoring was thrown away. Give the header the same one-line explanation, read from the same already-landed flag, so the CLI trail and the dashboard's run drill-down (which serves `renderRunDetail`'s text through GET /api/run) both show it.

**Approach.**
- src/history/run-detail-data.ts: add `selfCheckReverted?: boolean` to `RunDetail` beside `cutOff`, documented as the `run_end`'s pre-queue-self-check flag, absent when the run did not revert (and for an in-flight run with no end), so a non-reverted payload is unchanged. Add a `runSelfCheckRevertedField(end)` helper beside `runCutOffField` returning `end !== null && end.selfCheckReverted === true ? { selfCheckReverted: true } : {}`, spread it into `detailFrom` right after `...runCutOffField(end)`, and name it in `detailFrom`'s docblock helper list.
- src/history/run-detail-render.ts: add `runSelfCheckRevertedCell(d)` beside `runCutOffCell`: null unless `d.selfCheckReverted === true`, else `change reverted by the pre-queue self-check`. Insert it into `runSummaryCells` immediately after `runCutOffCell(d)`, and extend that function's docblock and `renderRunDetail`'s to name the new cell.
- docs/cli.md: in the `tumwater history <role> [<n>] …` clause's list of header cells, after the `cut off at the context ceiling` marker sentence, add that a `change reverted by the pre-queue self-check` marker follows when the run's `run_end` carried `selfCheckReverted` (its pre-queue self-check's fix-up reverted the whole change).

**Files touched.** src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md.

**Acceptance criteria.**
- `renderRunDetail` for a completed `no_change` run whose detail carries `selfCheckReverted: true` prints `feature run #12 — no change · change reverted by the pre-queue self-check · 1s` (the marker immediately after the result cell and, when both are set, after `cut off at the context ceiling`); the same run without the field keeps today's exact header, and an in-flight run never carries the marker.
- `readRunDetail` on a log whose `run_end` carries `selfCheckReverted: true` returns `selfCheckReverted: true`; a `run_end` with `false` or without the field, and an in-flight run, leave the key absent (`undefined`).
- `tumwater history <role> <n> --json` for the reverted run carries `selfCheckReverted: true`; for any other run the key is omitted, so its payload is byte-identical to today's.
- test/run-detail-data.test.ts adds the four read cases beside `readRunDetail carries a run's context cut-off`; test/run-detail.test.ts adds a header case beside `renderRunDetail names a context cut-off in its header`, and its existing header assertions (including the exact cut-off and billing lines) pass unchanged.

**Do not.** Change the listing row's `no change (self-check reverted)` marker or `RunRow`, the first-run `cut off` marker or its wording, the failure digest, or the stage self-check's revert/filing path; add a `--json` top-level key, report line, doctor row, status cell, CLI flag, config key or event field; or touch `src/ui/gui/` (the GUI serves the same rendered header through GET /api/run).

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
