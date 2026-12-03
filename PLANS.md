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

### `tumwater history --summary` and its dashboard Summary/By model tables count each group's cut-off runs in a `cut off` column, so an operator sees which role or model is burning runs at the context ceiling instead of reading them as ordinary no-change runs (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the dashboard Usage cut-off-by-model entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); neither names src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/gui-client-history.test.ts or docs/cli.md's history row, and this entry adds no flag, config key, event field, report line or endpoint; touches src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/cli-history-result.test.ts test/cli-start.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** A `run_end` truncated at the model's context ceiling already carries `cutOff: true`, and each `RunRow` keeps it (`history-data.ts`), which is why the run listing marks it `no change (cut off)` and `tumwater-team status` names a claim-less idle role's cut-off streak. `history --summary` (and `--summary --by model`) folds that row into the `none` class, so a role or model that keeps losing runs to the ceiling is indistinguishable from one that deliberately no-changed. Count those rows explicitly in the summary, beside the class they refine.

**Approach.**
- src/history/history-data.ts: add an optional `cutOffRuns?: number` to `HistorySummaryRow`, documented zero-absent like `peakContextTokens`/`durationMs` (so a group with none keeps today's JSON shape). `HistoryModelSummaryRow` (`Omit<HistorySummaryRow, "role"> & { model }`) inherits it. In `tallyRows`, for both the group and `total`, add `if (row.cutOff === true) t.cutOffRuns = (t.cutOffRuns ?? 0) + 1;` beside the existing class/token accumulation; the run still counts in `none` as today.
- src/history/history-render.ts: in `renderSummaryTable`, add `"cutoff"` to `cols` between `"none"` and `"refused"`, label it `cut off`, and add a `cell` arm `c === "cutoff" ? (r.cutOffRuns === undefined ? "—" : String(r.cutOffRuns))`. `renderSummary`, `renderModelSummary` and `tumwater start --for`'s `windowSummary` (src/cli/cli-start-summary.ts calls `renderSummary`) all gain the column through this one table.
- src/ui/gui/gui-client-history.ts: in `summaryTableHtml`, put `<th class='num'>Cut off</th>` after None and the matching `cell(r, "cutOffRuns", (n) => (n === undefined || n === null ? "—" : String(Number(n))))` after the none cell; update the column-list comment above it.
- docs/cli.md's history row: extend the `--summary` clause to name the `cut off` column between `none` and `refused` and say it counts the group's runs truncated at their model's context ceiling (still counted in `none`).

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given two no-change rows for role `clean`, one with `cutOff: true`, `summarizeRunRows` returns `{ none: 2, cutOffRuns: 1 }` for `clean` and for `total`; a role whose rows carry no `cutOff` has no `cutOffRuns` key at all, and `summarizeRunRows([])` still deep-equals today's empty total.
- `renderSummary`'s header line reads `runs  changes  none  cut off  refused  problems`; the cut-off-carrying role's cell under `cut off` is `1` while its `none` is `2`, and a group with none renders `—` there. `renderSummary` for `--by model` shows the same column and counts per model.
- `tumwater history --summary` prints that header and the per-role and total counts; `tumwater history --summary --json` carries `cutOffRuns` only for rows with at least one cut-off run.
- The dashboard's `histSummaryHtml`/`histModelSummaryHtml` carry a `Cut off` header between `None` and `Refused`, render the count for a row carrying `cutOffRuns`, and `—` for one without.
- `tumwater start --for`'s printed summary table gains the same `cut off` column (through `renderSummary`), and its `--json` window report carries `cutOffRuns` under the same zero-absent rule.

**Do not.** Change `RunRow.cutOff` or its derivation, the `none` class (cut-off runs stay counted there), the listing's `no change (cut off)` text, or the trail's `cut off at the context ceiling` marker; add a `--result` class, flag, config key, endpoint or new summary grouping; or touch the test harness, src/report/, src/team-cli.ts, src/failure/ or the Usage charts.

### `tumwater doctor` warns when a role keeps losing runs to its model's context ceiling, naming the role's cut-off streak and the fix, so an operator sees a window-burning episode that the once-per-episode event has already scrolled past (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard Usage cut-off-by-model entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts) and the `tumwater history --summary` cut-off-column entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md); none names src/doctor/, src/run/run-apply.ts, src/ui/status-model.ts or test/doctor*.test.ts, and this entry adds no CLI flag, config key, event field, report line, endpoint or dashboard surface; touches src/run/run-apply.ts src/ui/status-model.ts src/doctor/doctor-holds.ts src/doctor/doctor-check-names.ts src/doctor/doctor.ts test/doctor-holds.test.ts test/doctor.test.ts)

**Goal.** A run truncated at its model's context ceiling ends `no_change` with `run_end.cutOff: true`, and `RunnerState.cutOffStreak` counts the consecutive episode (`run-apply.ts` `applyRunStreaks`; any other outcome resets it). Three readers already exist: `tumwater status`'s resting cell and the dashboard role row show ` · cut off ×N` at two or more (`status-model.ts` `restingStreakSuffix`), `tumwater-team status` names a claim-less idle role's streak, and `run-finalize.ts` logs one warning event when the streak reaches `CUT_OFF_RESUME_LIMIT` (3). None is a standing check: the event scrolls out of the feed, and the status cell shows only a *resting* role, so a role that cut off and is already running again — or one whose episode the operator never saw scroll by — is invisible to `tumwater doctor`, the one command an operator runs to find what is wrong. Add a read-only `cut-off streaks` row that names every enabled role whose streak is at or past the status cell's bar, and the fix.

**Approach.**
- src/run/run-apply.ts: export `const CUT_OFF_STREAK_WARN = 2;` beside `CUT_OFF_RESUME_LIMIT`, with a doc comment naming it the bar the status cell and the new doctor row share (two or more consecutive cut-off runs is a pattern; one is ordinary).
- src/ui/status-model.ts: import `CUT_OFF_STREAK_WARN` from `../run/run-apply.js` (it already imports `errorStreakAtWarn` and `QUIET_KILL_RESUME_LIMIT` from there) and replace `restingStreakSuffix`'s inline `cutOff >= 2` with `cutOff >= CUT_OFF_STREAK_WARN`. No behavior change.
- src/doctor/doctor-holds.ts: add `export function checkCutOffStreaks(root, config)` beside `checkErrorStreaks`. It returns `uncheckedConfigOutcome()` for an undefined config; otherwise it filters `loadRunnerStates(root, config)` to `(s.cutOffStreak ?? 0) >= CUT_OFF_STREAK_WARN`. No roles: `okOutcome("no role cut off run after run")`. Otherwise `warnOutcome` with `cut off run after run: <role>: <n> consecutive runs cut off at the context ceiling` per role joined by `; `, ending ` — give the role a smaller task or a longer context window` (one role) or ` — give each role a smaller task or a longer context window` (several). Read-only, never throws, like its neighbours.
- src/doctor/doctor-check-names.ts: add `"cut-off streaks"` directly after `"repeated failures"`.
- src/doctor/doctor.ts: import `checkCutOffStreaks` from `./doctor-holds.js` and add `{ name: "cut-off streaks", run: () => checkCutOffStreaks(root, config) }` directly after the `repeated failures` step.
- No docs change: docs/feature-doctor.md names rows by example and defers the full list to `tumwater doctor --list-checks`, which reads `DOCTOR_CHECK_NAMES`; the dashboard's Health check card paints every row `renderDoctorReport` receives, so it shows the new row with no GUI change.

**Files touched.** src/run/run-apply.ts, src/ui/status-model.ts, src/doctor/doctor-holds.ts, src/doctor/doctor-check-names.ts, src/doctor/doctor.ts, test/doctor-holds.test.ts, test/doctor.test.ts.

**Acceptance criteria.**
- Given a `feature` runner state with `cutOffStreak: 2` and a `clean` one with `cutOffStreak: 1`, `checkCutOffStreaks` returns `warn` whose detail names `feature: 2 consecutive runs cut off at the context ceiling` and ends with the fix, and never names `clean`.
- With every enabled role below 2, it returns `ok` with detail `no role cut off run after run`; with an undefined config it returns the `not checked — tumwater.json unreadable` outcome.
- `tumwater doctor` prints a `cut-off streaks` row directly after `repeated failures`, and `tumwater doctor --list-checks` lists the name there; `tumwater doctor --grep "cut-off"` keeps it.
- `restingStreakSuffix` still renders ` · cut off ×2` for a `cutOffStreak: 2` row and the plain no-change suffix for a streak of 1 or an absent field, now through the shared constant.
- test/doctor-holds.test.ts adds cases beside the `checkErrorStreaks` ones (a warn at 2 naming the role and the fix, an ok below 2, and the unreadable-config outcome); test/doctor.test.ts's pinned check-name array carries `cut-off streaks` after `repeated failures`.

**Do not.** Change `cutOffStreak`'s update rule, `CUT_OFF_RESUME_LIMIT`, the once-per-episode `warnOnCutOff` event, the status cell's wording, or the dashboard role row; add a flag, config key, event field, report line, endpoint or GUI code; or touch the test harness, src/history/, src/report/, src/team-cli.ts or the Usage charts.

### `tumwater history <role> <n>`'s header names a run's session compactions and how many the operator's checkpoints drove, so an operator reading a long run's trail sees it was rewritten mid-run instead of inferring it from the day report (planned 2026-12-03 by the plan role; independent in deliverable of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater history --summary` cut-off-column entry (src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md) and the `tumwater doctor` cut-off-streak entry (src/run/run-apply.ts, src/ui/status-model.ts, src/doctor/, test/doctor*.test.ts); it shares docs/cli.md's history row with the summary entry, but edits the run-detail header clause while that entry edits the `--summary` clause, and it adds no flag, config key, event field, report line, endpoint or GUI code; touches src/history/run-detail-data.ts src/history/run-detail-render.ts test/run-detail-data.test.ts test/run-detail.test.ts docs/cli.md)

**Goal.** A `run_end` already carries `compactions` (how many completed compactions the run's session wrote) and `checkpointCompactions` (how many of those the operator's own checkpoints drove, pi only). The day report tallies both per role and the dashboard Usage view charts them, but `tumwater history <role> <n>`'s header surfaces every other `run_end` usage field — prompt tokens and their cache share, pre-edit tokens, peak context, the cut-off marker — and neither compaction count. So an operator reading one long run's trail cannot see that its session was rewritten mid-run, or that a checkpoint caused it, without leaving the run and reading the day report's team-wide line.

**Approach.**
- src/history/run-detail-data.ts: add `compactions?: number` and `checkpointCompactions?: number` to `RunDetail`, documented zero-absent like `preEditPromptTokens`/`cutOff` so a run whose end reported none keeps today's exact payload. Add `runCompactionFields(end)` beside `runPromptFields`: `const compactions = end === null ? 0 : nonNegativeNumber(end.compactions, 0);` and `const checkpointCompactions = end === null ? 0 : Math.min(nonNegativeNumber(end.checkpointCompactions, 0), compactions);`, returning each key only when positive. Spread it into `detailFrom`'s `RunDetail` beside `...runCutOffField(end)`.
- src/history/run-detail-render.ts: add `runCompactionCell(d)` beside `runPeakContextCell`: null when `(d.compactions ?? 0) <= 0`; `compactions ${d.compactions}` when `(d.checkpointCompactions ?? 0) <= 0`; otherwise `compactions ${d.compactions} (${d.checkpointCompactions} checkpoint-driven)`. Insert it into `runSummaryCells` after `runPeakContextCell(d)` and before `runModelCell(d)`, and update that function's doc comment to name the cell.
- docs/cli.md's history row: in the run-detail header clause, after the peak-context clause and before the cut-off marker, say the header names the run's session compactions and, when any were checkpoint-driven, that share (`compactions 3 (2 checkpoint-driven)`), dropped when the run reported none.

**Files touched.** src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `compactions: 3, checkpointCompactions: 2`, `renderRunDetail`'s first line contains `compactions 3 (2 checkpoint-driven)` between the `peak ctx` cell and the model cell; with `checkpointCompactions` absent or 0 it reads `compactions 3`; with `compactions` absent or 0 the first line is byte-identical to today's.
- A `checkpointCompactions` larger than `compactions` clamps to the total: `compactions: 5, checkpointCompactions: 9` renders `compactions 5 (5 checkpoint-driven)`.
- `readRunDetail` carries `compactions`/`checkpointCompactions` only when non-zero; the `--json` payload omits both keys for a run whose end reported none and for an in-flight run.
- The dashboard's run detail (`GET /api/run`, which serves `renderRunDetail`) shows the same cell with no GUI change.
- test/run-detail-data.test.ts adds cases beside the pre-edit ones (both fields carried, the checkpoint clamp, and neither key on a compaction-free or in-flight run); test/run-detail.test.ts adds a render case beside the peak-context one asserting the cell's position and the omit-when-zero header.

**Do not.** Change the report's `Compactions by role`/`Checkpoint compactions by role` lines, the `run_end` writer, the pi parser, or the checkpoint tool; add a flag, config key, event field, report line, endpoint or GUI code; or touch src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, src/report/, src/team-cli.ts or the test harness.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
