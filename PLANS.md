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

### The dashboard Usage view draws a `Failed runs by model` chart right after `Runs by model`, so a team mixing providers, per-role overrides and fallbacks sees which model selector's runs ended in error, the browser twin of the report's landed `Failed runs by model` line (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting `tumwater role <id>` model-selector entry (src/roles/, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md's `role` row) and the waiting history-median entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts): none names src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts or test/gui-client-report.test.ts; it reads the already-landed per-day `ReportDay.failedRunsByModel` the report fold and `/api/report` already carry, adds no event field, report data, CLI flag, config key, endpoint or doctor row, and edits no docs row)

**Goal.** The day report prints `Failed runs by model` directly after `Runs by model`, and the dashboard Usage view already has a `Runs by model` chart plus per-model twins for tokens, spend, estimated spend, cut-off runs, self-check-reverted runs, compactions and checkpoint compactions. It has no per-model failure chart: the browser shows `Failed runs by role` but an operator cannot see which exact selector's runs errored. Add the model twin beside `Runs by model`, from the `failedRunsByModel` map the report data already builds for each day.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: beside `chartCutOffRunsByModel`, add `chartFailedRunsByModel(data)` as one line — `return stackChart(data, reportModelOrder(data), "failedRunsByModel", (n) => plural(n, "failed run"), countAxis, true);` — under a doc comment naming it the browser twin of the report's `Failed runs by model` line and the model twin of `chartFailedRunsByRole`.
- src/ui/gui/gui-client-report.ts, the Usage render chain's team-only model block: directly after the `Runs by model` term and before `Tokens by model`, add `(!d.role && seriesHasAny(d, "failedRunsByModel") ? block("Failed runs by model", chartFailedRunsByModel(d)) : "") +`, so a role-scoped report and a window with no modelled error render no block, matching the report's team-only, zero-means-absent line.
- test/gui-client-report.test.ts: add a chart case in the shape of the `Cut-off runs by model` one — a seeded `failedRunsByModel` of `{ "acme/m1": 2, "acme/m2": 1 }` on one day and `{ "acme/m1": 1 }` on the next gives titles `2026-09-01 · acme/m1: 2 failed runs`, `2026-09-01 · acme/m2: 1 failed run`, `2026-09-02 · acme/m1: 1 failed run`; its legend equals `chartRunsByModel`'s; `seriesHasAny` is false for a series with none and for a map holding only zero. Add a render-chain case asserting `block("Failed runs by model"` sits after `block("Runs by model"` and before `block("Tokens by model"`, matches the `!d.role && seriesHasAny(...)` gated term exactly once, and that the string `chartFailedRunsByModel` appears once.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given days whose `failedRunsByModel` maps are `{ "acme/m1": 2, "acme/m2": 1 }` and `{ "acme/m1": 1 }`, the Usage view paints a `Failed runs by model` card whose segment titles read exactly `2026-09-01 · acme/m1: 2 failed runs`, `2026-09-01 · acme/m2: 1 failed run` and `2026-09-02 · acme/m1: 1 failed run`.
- The card sits directly after `Runs by model` and before `Tokens by model` in the render chain, and its segments and legend follow the same model order and colours as the `Runs by model` chart.
- A role-scoped report, a window whose days all lack `failedRunsByModel`, and a window whose map holds only zero values each paint no `Failed runs by model` card.
- Every existing Usage chart and test keeps its current text and order with only the new cases added.

**Do not.** Change `failedRunsByModel`'s fold, the report's `Failed runs by model` line or its position, `chartFailedRunsByRole`, `seriesHasAny`, `reportModelOrder` or `stackChart`; add a chart elsewhere, an event field, report field, CLI flag, config key, endpoint or doctor row; or touch the waiting entries' files.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
