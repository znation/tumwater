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

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard Summary/By model tables name each group's median run duration in a `median time` column beside the landed `time` total, so an operator comparing roles or models sees per-run latency instead of only the group's summed wall-clock (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting `tumwater role <id>` model-selector entry (src/roles/, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md's `role` row): neither names src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts or test/gui-client-history.test.ts; it changes the summary table's `renderSummaryTable` column set, not the history listing's `renderRow`/Model column or the run trail header, reads the already-landed `RunRow.durationMs` the `time` column already sums, adds no event field, report line, status cell, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `history` row in its `--summary` column clause, a different row from the role entry's `role` row)

**Goal.** `tumwater history --summary` sums each role's run spans in `time` and the `--by model` table does the same per model, so a model that runs twice as often as another always looks slower even when its runs are shorter. The day report's `Run duration median` is a team-wide per-day figure, so no surface answers "which role or model's runs are slow per run?" Add a `median time` column beside `time` in the CLI summary, its `--by model` twin, and the dashboard's Summary and By model tables.

**Approach.**
- src/history/history-data.ts: add optional `medianDurationMs?: number` to `HistorySummaryRow` (and so to `HistoryModelSummaryRow`), documented as the lower median of the group's non-`null` `RunRow.durationMs` spans — the same `lowerMedian` the day report's medians use — set only when at least one contributing row carried a span. Zero is a real span (an instant run prints `0s`); a group whose every row's start sat outside the scanned window leaves the key absent, matching `durationMs`'s own absent-when-untimed rule.
- `tallyRows` in the same file: keep a `Map<string, number[]>` of spans beside `byKey` (and one `number[]` for `total`), push each row's non-null `durationMs` in the existing loop, and after the loop set `medianDurationMs` on each group and the total through `lowerMedian` (import it from ../collections.js beside `compareCodeUnits`). Both groupings call `tallyRows`, so the role and model tables get the median from this one computation; the total's median is over every contributing row, not the mean of the group medians.
- src/history/history-render.ts: add `"median"` to `renderSummaryTable`'s `Col` union and a `{ key: "median", label: "median time", cell: (r) => dashWhenAbsent(r.medianDurationMs === undefined ? undefined : humanSeconds(r.medianDurationMs / 1000)) }` entry directly after `time`, so the header reads `… time  median time  last change` and a group with no timed span prints `—`. The conditional `est. cost` insertion before `time` keeps its key on `time`.
- src/ui/gui/gui-client-history.ts, `summaryTableHtml`: add a `Median time` `<th>` directly after `Time` and a `<td>` using the existing `durCell(r.medianDurationMs)` directly after the `durationMs` cell, and update the comment listing the mirrored column set.
- docs/cli.md, the `tumwater history` row's `--summary` clause: name a per-role and total `median time` column directly after `time`, the lower median of the group's timed run spans (a row whose start sat outside the scanned window is untimed and excluded), a dash when the group had none, and say the `--by model` table carries the same column.
- Tests: test/history-data.test.ts — `summarizeRunRows` over `feature` rows with spans 10s, 20s, 30s, 40s (lower median 20s), a `bugfix` row of 100s, and a `clean` row whose span is `null`: each group's median, the model grouping's median, and the total's median 30s (not the 60s a mean of the two timed group medians would give); `"medianDurationMs" in …` false for the untimed `clean` group and for `summarizeRunRows([]).total`; `renderSummary`'s header order and `—` cell. test/cli-history-result.test.ts — `history --summary --json` carries `medianDurationMs` on a timed role row and omits the key on an untimed one. test/gui-client-history.test.ts — add `Median time` to the header list it asserts and check a row's cell text from its `medianDurationMs`, plus `—` when absent.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given `tumwater history --summary` rows for `feature` whose paired spans are 10s, 20s, 30s and 40s, `bugfix` at 100s, and a `clean` row whose span is null, the `feature` row's `median time` cell reads `20s`, `bugfix`'s reads `2m`, `clean`'s reads `—`, and the total's reads `30s` (the lower median over all five timed rows).
- The header of both the role and `--by model` tables reads `time` then `median time` then `last change`, and every other column keeps its current label, order and cell text.
- `tumwater history --summary --json` carries `medianDurationMs` on a group with a timed row and omits the key on a group whose rows are all untimed (and on `summarizeRunRows([]).total`); `history --summary --by model --json` carries the same field on each model group.
- The dashboard's Summary and By model tables paint a `Median time` column directly after `Time` with the same cell text and `—`, so the browser and CLI cannot disagree on a group's median.
- The history listing table, its Model column, the run trail header's `peak ctx`/duration cells, and every existing summary test pass with only the new cases added.

**Do not.** Change `RunRow.durationMs` or its pairing, `historyClass`, the `time` sum column, the history listing (`renderRow`) or trail header, the report's per-day medians, the status surfaces or `tumwater-team runs`; add a CLI flag, config key, endpoint, event field, report line, doctor row or dashboard chart; or touch the waiting entries' files.

### The dashboard Usage view's stat tiles gain a `Failed runs` tile beside `Runs`, naming the window's failed-run count and its share of runs, so an operator scanning the headline numbers sees a failing window before scrolling to the `Failed runs by role` and `Failed runs by model` charts below (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting history-median entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-*.test.ts, docs/cli.md's `history` row), the waiting `tumwater role <id>` model-selector entry (src/roles/, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md's `role` row) and the in-flight report `--since` failed-run pair (src/report/, test/report-scope.test.ts, docs/cli.md's `report` row): none names src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts or test/gui-report.test.ts; it sums the already-landed per-day `ReportDay.failedRunsByRole` maps the Usage view's charts already read, adds no server payload field, report line, CLI output, chart, event field, CLI flag, config key, endpoint or doctor row, and edits no docs row)

**Goal.** The Usage view's tiles summarize the window's commits, runs, output tokens, prompt tokens and spend, but a window in which runs keep failing looks as healthy in that headline as a clean one; the failure numbers only appear in the charts far below. Add a `Failed runs` tile beside `Runs` whose value is the window's error-class run count (the same count `Failed runs by role` ranks) and whose sub-line names the per-day average and the count's share of the window's runs.

**Approach.**
- src/ui/gui/gui-client-report.ts, `reportSummary`: in the same loop that sums the prompt maps, keep a `failed` total from each day's `failedRunsByRole` map (`Number(v) || 0`, the prompt loop's guard), then insert a `tile("Failed runs", "fail", String(failed), perDay(failed, (v) => v.toFixed(1)), ...)` directly after the `Runs` tile. The extra sub-line segment is `" · " + pct + "% of runs"` where `pct = Math.min(100, Math.round((100 * failed) / t.runs))`, present only when `t.runs > 0`; a window with no runs prints just the per-day average. Zero failures still render the tile (`0`, and `0% of runs` when the window had runs), so the tile list stays fixed like its siblings.
- The same render's stats wrapper class moves from `" five"`/`" seven"` to `" six"`/`" eight"`, and its comment's tile count is updated: a role scope has Commits, Runs, Failed runs, Output tokens, Prompt tokens and Spent; the team-wide render adds Features done and Bugs fixed.
- src/ui/gui/gui-styles.ts: add `.stats.eight` beside the existing `.five`/`.six`/`.seven` rules — base `repeat(8, minmax(0, 1fr))`, the `max-width: 1180px` block `repeat(4, minmax(0, 1fr))`, and the `max-width: 680px` block `repeat(2, minmax(0, 1fr))` — matching how `.six`/`.seven` step down.
- test/gui-report.test.ts: update the two existing `class='stats seven'`/`class='stats five'` assertions to `eight`/`six`, and add a case with a day series whose `failedRunsByRole` maps sum to 3 and `totals.runs` 12, asserting the tile reads `3`, `≈ 0.4 a day · 25% of runs`, and that a scoped payload uses its own scoped maps and runs total. Add a case with no `failedRunsByRole` keys asserting `0` and `0% of runs` (with runs) and a case with `totals.runs` 0 asserting the sub-line carries the per-day average only.

**Files touched.** src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts.

**Acceptance criteria.**
- Given a seven-day team Usage payload whose days' `failedRunsByRole` maps sum to 3 and whose `totals.runs` is 12, the Usage summary paints eight tiles, the `Failed runs` tile sits directly after `Runs`, its value reads `3`, and its sub-line reads `≈ 0.4 a day · 25% of runs`.
- Given the same series with a `role` scope, the scoped payload's days sum to that role's failures, `totals.runs` is the scoped run count, the summary paints six tiles, and the `Failed runs` tile's value and rate come from those scoped numbers; the Features done/Bugs fixed tiles stay out as today.
- A team payload with no `failedRunsByRole` keys paints `Failed runs` `0` with `≈ 0.0 a day · 0% of runs` when `totals.runs` is positive, and a payload with `totals.runs` 0 paints `0` with only `≈ 0.0 a day`.
- Every other tile's label, value, sub-line and order, the `Failed runs by role`/`Failed runs by model` charts, the scoped omission line, the since-window Markdown render, and the CLI's `tumwater report` output keep their current text and shape.

**Do not.** Change `ReportTotals`/`ReportDay`, the report fold, `/api/report`, any CLI output, docs/cli.md, the report Markdown render, the team view's `Runs today` tile, any chart, or add a CLI flag, config key, endpoint, event field or doctor row; or touch the waiting entries' files.

### `tumwater report`'s `**Totals:**` line names the window's error-class failed-run count beside `runs`, on the day report and the `--since` window, so an operator reading the headline sees failing runs without scrolling to `Failed runs by role` (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting history-median entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-*.test.ts, docs/cli.md's `history` row) and the waiting dashboard Usage `Failed runs` tile (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts): none names src/report/report-data.ts, src/report/report-render.ts, src/report/report-types.ts, test/report.test.ts, test/report-data.test.ts or docs/cli.md's `report` row; it folds the already-landed per-day `ReportDay.failedRunsByRole` maps the day report already prints and reads the already-landed `ReportTotals.failedRuns` the `--since` totals already carry, adds no event field, report line, chart, CLI flag, config key, endpoint or doctor row)

**Goal.** The day report's `**Totals:**` line names output tokens, runs, commits and cost, and the `--since` window's totals line names the same, but neither names how many of those runs ended in error; an operator reading the headline has to scroll to the ranked `Failed runs by role` line and sum it. The `--since` comparison line already names both windows' failed counts (`1 → 2 failed runs`) from `ReportTotals.failedRuns`, but the day report's totals never fold that field. Add the window's failed-run count as one cell directly after `runs` on both totals lines, from the same `failedRunsByRole` map `Failed runs by role` ranks.

**Approach.**
- src/report/report-data.ts, `foldRunAndCommitCounts`: beside the `d.runsByRole` sum, add `acc.totals.failedRuns = (acc.totals.failedRuns ?? 0) + sumValues(d.failedRunsByRole);`. A role-scoped day already carries its narrowed `failedRunsByRole` (`applyRoleDay`), so the same fold yields the role's count with no extra branch.
- src/report/report-data.ts, `foldSeriesTotals`: after the day loop, zero means absent like the prompt fields — `if ((acc.totals.failedRuns ?? 0) <= 0) delete acc.totals.failedRuns;`, so a failure-free window's totals object keeps its exact current keys and the printed line its exact current text.
- src/report/report-types.ts, the `ReportTotals.failedRuns` doc comment: drop "Only the `--since` totals set it." and say both the day fold and the `--since` totals set it, from the same per-day `failedRunsByRole` maps `Failed runs by role` ranks, zero-means-absent.
- src/report/report-render.ts, `totalsLine`: build `const failedCell = (t.failedRuns ?? 0) > 0 ? ` · ${plural(t.failedRuns!, "failed run")}` : "";` and insert `${failedCell}` directly after `${t.runs} runs`, so the cell reads `1 failed run` or `2 failed runs` and a failure-free window renders byte-identically. Import `plural` from ../text/phrases.js beside the existing `shortSpanPhrase` import. Both renders call this line through `pushReportSummary`, so the day report and `--since` window gain the cell from this one place; the `--since` totals now name the current window's count on the totals line while its comparison line still names both windows' pair.
- docs/cli.md, the `tumwater report` row's `**Totals:**` sentence: name the failed-run cell directly after the run count as `N failed run`/`N failed runs`, the window's error-class `run_end` count (the same count `Failed runs by role` ranks, never subtracted from `runs`), a role-scoped report counting only the scoped base roles, zero meaning the cell is absent, and say both the day report and the `--since` window carry it.

**Files touched.** src/report/report-data.ts, src/report/report-render.ts, src/report/report-types.ts (comment only), test/report.test.ts, test/report-data.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given two error-class `run_end`s (one `error`, one `merge_conflict`), one `changed` run and no commits in a two-day window, `tumwater report --days 2` prints a totals line containing `35 output tokens · 3 runs · 2 failed runs · 0 commits · $0.00`, and its `--json` `totals.failedRuns` is `2`.
- Given the same events, `tumwater report --days 2 --role clean` counts only clean's one error-class run: its totals line reads `5 output tokens · 1 runs · 1 failed run · 0 commits · $0.00`, and its JSON `totals.failedRuns` is `1`.
- Given one error-class run on `feature` and one `no_change` run on `clean` in the last six hours, `tumwater report --since 6h` prints `15 output tokens · 2 runs · 1 failed run · 0 commits · $0.00`, `report --since 6h --role feature` prints `10 output tokens · 1 runs · 1 failed run · 0 commits · $0.00`, and the existing `**Compared with ...**` comparison line keeps its current text and failed-run pair.
- A failure-free window's totals line and `--json` totals are byte-identical to today: no `failed run` cell and no `failedRuns` key (the existing `renderReportMarkdown` totals-line fixture and the refusal test's window stay green unchanged).

**Do not.** Change `failedRunsByRole`'s fold or the `Failed runs by role`/`Failed runs by model` lines, `mergeFailed`, the `--since` comparison line's failed-run segment or any other segment, the prompt-token cells, the day-by-day table (including its `runs` column), the dashboard Usage view or its tiles/charts, or any other report line; add a new report line, chart, event field, CLI flag, config key, endpoint or doctor row; or touch the waiting entries' files.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
