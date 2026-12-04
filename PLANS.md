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


### `tumwater report --since`'s `**Compared with the <duration> before:**` line names both windows' failed-run counts as `1 → 2 failed runs` between the runs and commits pairs, so an operator comparing two windows sees whether failures rose or fell without switching to the failure digest (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting history-median entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-*.test.ts, docs/cli.md's `history` row) and the in-flight dashboard `Failed runs by model` chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts): none names src/report/report-types.ts, src/report/report-since-data.ts, src/report/report-since-render.ts or test/report-scope.test.ts; it reads the already-landed `UsageFold.failedRunsByRole` map `sinceScopedTotals` already folds, adds no report line, chart, event field, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `report` row in its `--since` comparison clause)

**Goal.** `tumwater report --since` compares the reported window with the equal-length window before it in one line under `**Totals:**`: output tokens, prompt tokens, runs, commits, real cost and, when either window spent notionally, estimated spend. The failure digest has its own per-role `## Deltas` table, but the usage comparison — where an operator compares two windows' headline work — says nothing about failures. Add both windows' error-class run counts to the comparison line, the same count `Failed runs by role` ranks and `failedRunsByRole` folds, so `report --since` answers "did failures rise?" in the same place it answers "did spend rise?".

**Approach.**
- src/report/report-types.ts: add optional `failedRuns?: number` to `ReportTotals`, documented as the window's error-class `run_end` runs (one per `failedRunsByRole` entry, the rule `Failed runs by role` ranks; a merge failure is not one), zero-means-absent so a failure-free window's totals keep today's exact shape. Only the `--since` totals set it; the day report's totals and printed line are unchanged.
- src/report/report-since-data.ts, `sinceScopedTotals`: beside the existing `prompt`/`cache`/`preEdit` counts, compute `const failed = bases === undefined ? sumValues(acc.failedRunsByRole) : roleSum(acc.failedRunsByRole, bases);` and spread `...(failed > 0 ? { failedRuns: failed } : {})` into the team branch's returned literal and into the role-scoped IIFE's literal. `foldSinceWindow` already builds `acc.failedRunsByRole` through `foldUsageEvent`, so both the reported and prior windows get the field through this one function with no new fold or read; a role-scoped window counts only the scoped base roles' failures.
- src/report/report-since-render.ts, `comparisonLine`: insert the failure segment directly after the runs pair and before the commits pair, as its own ` · `-joined segment from a module-private helper beside `estimatedComparisonCell`, e.g. `failedComparisonCell(prior, cur)` returning `""` when both counts are zero and `${prior.failedRuns ?? 0} → ${cur.failedRuns ?? 0} failed runs` otherwise, so a failure-free comparison renders byte-identically to today and a window with any failure names both sides including a zero (`0 → 2 failed runs`).
- docs/cli.md's `report` row, the `Compared with the <duration> before:` clause: name the failed-run pair after the runs pair, saying it counts each window's error-class runs (the same count `Failed runs by role` ranks), prints only when either window had one, and reads `1 → 2 failed runs`.

**Files touched.** src/report/report-types.ts, src/report/report-since-data.ts, src/report/report-since-render.ts, test/report-scope.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a prior window holding one error-class run on `clean` and a reported window holding error-class runs on `feature` and `clean` plus one `changed` run on `feature`, `tumwater report --since 6h` prints `**Compared with the 6h before:** … · 1 → 3 runs · 1 → 2 failed runs · 0 → 0 commits …` with the failure segment between the runs and commits pairs.
- Given the same events, `tumwater report --since 6h --role feature` prints `0 → 2 runs · 0 → 1 failed runs` in that position, and the team report keeps its own unscoped counts.
- `report --since --json` carries `totals.failedRuns` when the reported window had any error-class run and omits the key when it had none; `priorTotals.failedRuns` follows the same zero-absent rule.
- A window pair in which neither side has an error-class run prints exactly today's comparison line, and every existing comparison-line test in test/report-scope.test.ts keeps its current expected text unchanged.
- The day `tumwater report` text and `--json` totals, the `Failed runs by role`/`Failed runs by model` lines, the failure digest's `Deltas` table and every dashboard surface keep their current text and shape.

**Do not.** Change `failedRunsByRole`'s fold, `Failed runs by role`, `mergeFailed`, the failure digest, the day report's totals line or JSON, `estimateComparisonCell`/`promptComparisonCell`'s existing output, or the comparison line's other segments; add a new report line, chart, event field, CLI flag, config key, endpoint or doctor row; or touch the waiting entries' files.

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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
