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

### `tumwater status`, the dashboard's role rows and `tumwater-team status` show a role's consecutive self-check-reverted runs as a ` · self-check reverted ×N` cell beside the landed cut-off streak, so an operator watching a role sees that its authoring keeps being discarded instead of reading a run of benign `no change` resting cells (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `tumwater history --summary` self-check column (src/history/, src/ui/gui/gui-client-history.ts) and the in-flight `tumwater history <role> <n>` trail-header entry (src/history/); it reads the already-landed `RunnerState.revertedStreak` and `REVERTED_STREAK_WARN` and the landed doctor row, adds no runner-state field, doctor row, report line, history column, run_end field, flag, config key or endpoint, and shares only docs/how-it-works.md's team-status sentence with no waiting entry; it mirrors the landed ` · cut off ×N` resting cell and the `status --json` cut-off field, and touches src/ui/status-model.ts src/ui/status-payload.ts src/ui/gui/gui-client-roles.ts src/team-cli.ts test/status-model.test.ts test/status-payload.test.ts test/gui-client-roles.test.ts test/team-cli.test.ts docs/backends.md docs/how-it-works.md)

**Goal.** The landed doctor `self-check reverts` row and the persisted `RunnerState.revertedStreak` count consecutive runs whose pre-queue self-check fix-up reverted the whole change (`REVERTED_STREAK_WARN` is 2). Nothing operator-facing shows that counter: a role sleeping between reverted runs reads a resting cell that names only `cut off ×N` or `no change ×N`, so a role repeatedly discarding its authoring looks like a role idly finding nothing to do. Add the same one-line cell the cut-off streak has to the four places that derive that resting text, reading the same counter.

**Approach.**
- src/ui/status-model.ts: in `restingStreakSuffix`, replace the single cut-off/no-change return with a parts list in this order and joined by ` · `, each prefixed once by the caller's ` · `: `cut off ×${cutOff}` when `cutOff >= CUT_OFF_STREAK_WARN`; `self-check reverted ×${reverted}` when `(s.revertedStreak ?? 0) >= REVERTED_STREAK_WARN`; and `no change ×${noChange}` only when neither of the first two is present. Import `REVERTED_STREAK_WARN` beside `CUT_OFF_STREAK_WARN` from `../run/run-apply.js` and extend the comment above the function to say a self-check-reverted run is also a no_change, so the reverted fragment replaces the plain one exactly as the cut-off fragment does, while a cut-off and a reverted streak both at 2+ show both causes.
- src/ui/status-payload.ts: in `roleScheduleFields`, add `revertedStreak: s.revertedStreak ?? 0` after `cutOffStreak` with a comment naming it the pre-queue self-check reverted streak; this one field feeds both the GUI's `phaseDetailBase` and `status --json`.
- src/ui/gui/gui-client-roles.ts: in `phaseDetailBase`, after the existing cut-off/no-change derivation, append the same fragment to `streak`: when the resting key set applies and `(l.revertedStreak || 0) >= 2`, add ` · self-check reverted ×N` (and drop `noChange` when the reverted fragment is present with no cut-off, matching `restingStreakSuffix`). Extend the comment naming the three payload fields.
- src/team-cli.ts: extend `lastOutcomeText`'s `row` type with `revertedStreak?: number`, and build its suffix from the same parts rule — cut off at 2+, then self-check reverted at 2+, then no change only when neither is shown — so `tumwater-team status`'s claim-less and gate-held rows carry it between the last-outcome label and any ` · next run:` fragment.
- docs/backends.md: in the cut-off paragraph that names the resting ` · cut off ×N` cell, add one sentence that a consecutive self-check-reverted streak at 2+ shows ` · self-check reverted ×N` (and both appear when both streaks are at 2+). docs/how-it-works.md's `tumwater-team status` sentence gains the same cell beside its cut-off-streak description.

**Files touched.** src/ui/status-model.ts, src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, src/team-cli.ts, test/status-model.test.ts, test/status-payload.test.ts, test/gui-client-roles.test.ts, test/team-cli.test.ts, docs/backends.md, docs/how-it-works.md.

**Acceptance criteria.**
- `rolePhase` for a sleeping role with `revertedStreak: 2` and `noChangeStreak: 2` prints `sleeping (for 1h) · self-check reverted ×2`; with `revertedStreak: 1` it keeps ` · no change ×2`; with `cutOffStreak: 2` and `revertedStreak: 3` it prints `sleeping (for 1h) · cut off ×2 · self-check reverted ×3`; with neither new counter set it is byte-identical to today's label.
- `status --json` (the `statusPayload` roles) carries `revertedStreak: 3` for a role whose state file holds 3, and `0` for a role whose state file has no such key.
- The dashboard's `phaseDetail` prints `wakes in 2m · self-check reverted ×2` for a sleeping role with `revertedStreak: 2`, `wakes in 2m · cut off ×2 · self-check reverted ×3` when both streaks are at 2+, and its existing cut-off/no-change cases print unchanged text.
- `tumwater-team status` prints `feature — idle — last: no change 5m ago · self-check reverted ×2` for a claim-less `revertedStreak: 2` row, and keeps ` · next run: 10m` after that fragment when the row has one; the existing ` · cut off ×2` and ` · no change ×4` row expectations are unchanged.
- test/status-model.test.ts adds the reverted cases beside its no-change/cut-off cases, test/gui-client-roles.test.ts beside its cut-off cases, test/team-cli.test.ts beside its cut-off row cases, and test/status-payload.test.ts extends its streak case with `revertedStreak`; docs/backends.md and docs/how-it-works.md name the cell.

**Do not.** Change `revertedStreak`'s derivation, `REVERTED_STREAK_WARN`, the doctor `self-check reverts` row, the `no change (self-check reverted)` history marker or the trail header; add a warning event, a report line, a `--json` field beyond the status payload's `revertedStreak`, a flag, a config key, or a new status header/alert; or touch src/report/, src/history/, src/doctor/ or src/run/.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
