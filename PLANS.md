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

### `tumwater logs` and the dashboard's activity rows name each run's prompt tokens and the share served from cache on the `run_end` line, the per-run twin of the history trail header's `prompt … (% cached)` cell, so an operator scanning the feed sees whose input side was cached without opening the run (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting `history --summary` prompt/cache entry (src/history/, src/ui/gui/gui-client-history.ts, its tests, docs/cli.md's `history` row) and the waiting dashboard model-prompt chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); it reads the already-landed `run_end.promptTokens`/`cacheReadTokens` that the history trail header already reads, adds no event field, report fold, history column, status cell, CLI flag, config key, endpoint or GUI chart, edits docs/cli.md's `tumwater logs` clause (a different clause from the `history` and `report` rows), and touches only src/events/event-format-run.ts, test/event-format.test.ts and docs/cli.md)

**Goal.** The day report already prints `Prompt tokens by role`/`Prompt tokens by model` and each run's history trail header prints `prompt 100.0k tok (80% cached)`, but the live event feed's `run_end` line carries only output-side usage (`N tok · $cost`) and compaction counts. Add the run's prompt-token total and cache-read share to that line, so `tumwater logs` and the dashboard's activity rows show the input side at a glance.

**Approach.**
- src/events/event-format-run.ts: add a module-private `runPromptSuffix(e)` beside `runCompactionSuffix`, documented as the per-run twin of the history header's prompt cell. Read `finiteNumber(e.promptTokens, 0)`; return `""` when it is not positive. Read `finiteNumber(e.cacheReadTokens, 0)` and clamp it to the prompt total with `Math.min`. Return ` · prompt ${compactTokens(prompt)} tok` and append ` (${wholePercent(cached, prompt)}% cached)` only when the clamped share is positive — the same `${n}% cached` wording and `compactTokens` format `runPromptCell` in src/history/run-detail-render.ts prints. Import `compactTokens` and `wholePercent` from ../text/format.js.
- src/events/event-format-run.ts: in `runEndMessage`, append `runPromptSuffix(e)` after `usagePhrase(e)` and before `runCompactionSuffix(e)`, so the order is outcome, flags, payload, usage, prompt share, compactions. Because `eventFeedItem`/`eventMessage` are the one home both `tumwater logs` and the dashboard's activity rows read, no GUI or CLI-command change is needed.
- test/event-format.test.ts: extend the run_end usage/compaction tests with prompt cases (both present, prompt-only, clamped cache, absent/zero/negative, and a run with no usage but prompt tokens), and add an `eventFeedItem` assertion that its message carries the same suffix.
- docs/cli.md: in the `tumwater logs` clause, after the existing compactions sentence, state that a `run_end` with a positive `promptTokens` count also appends ` · prompt N tok` between usage and compactions, with ` (M% cached)` when its `cacheReadTokens` share is positive (clamped to the prompt total), and that a run whose prompt total is absent, zero or negative keeps the line unchanged.

**Files touched.** src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `run: 7, result: "changed", summary: "add usage", tokens: 18400, costUsd: 0.37, promptTokens: 12000, cacheReadTokens: 9000, compactions: 2, checkpointCompactions: 1`, `formatEvent` prints `run #7 merged — add usage · 18.4k tok · $0.37 · prompt 12.0k tok (75% cached) · compactions 2 (1 checkpoint-driven)`.
- Given `promptTokens: 5000` and no cache read, the line carries ` · prompt 5000 tok` with no parenthetical; given `promptTokens: 100, cacheReadTokens: 500`, the share prints `(100% cached)` — clamped, never above 100%.
- Given a `run_end` whose `promptTokens` is absent, `0` or negative, the line is exactly today's, with no prompt fragment and no doubled or trailing separator; a run with prompt tokens but no `tokens`/`costUsd` still prints the prompt fragment after the result and payload.
- `eventFeedItem` for the same event carries the same full message, so `tumwater logs` and the dashboard activity rows show the fragment without a GUI change.
- The existing event-format tests pass with only the new prompt expectations and cases added.

**Do not.** Change the `run_end` writer, the pi parser, the checkpoint tool, `runEndFlags`, the usage fragment or the compactions suffix; add an event field, report line, history column, status cell, CLI flag, config key, endpoint or GUI chart; or touch src/report/, src/history/, src/ui/, docs/cli.md's `history` or `report` rows, test/report*.test.ts, test/history*.test.ts or test/gui-client-*.test.ts.

### The failure digest names each start model's prompt-token median and pre-edit share in a `Prompt tokens by model` section, the model twin of its `Prompt tokens by role` section, so a mixed-provider operator sees which selector's input goes out before any edit and how much of it is cached (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight `run_end` feed prompt entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause); it reads the already-landed `run_end.promptTokens`/`preEditPromptTokens`/`cacheReadTokens` and the landed `run_start` model pairing that `Failed runs by model` uses, adds no event field, report fold, dashboard chart, history column, status cell, CLI flag, config key or endpoint, and touches only src/failure/failure-types.ts, src/failure/failure-data.ts, src/failure/failure-render.ts, test/failure-render.test.ts and docs/cli.md's `tumwater report` row)

**Goal.** The failure digest's `## Prompt tokens by role` section gives each role's median prompt send and the share spent before its first edit, plus a cache-read share. Its `Failed runs by model` line already names which selector's runs failed, but the prompt section has no model cut, so a mixed-provider operator cannot see which selector's input is mostly spent before any edit or mostly uncached. Add `## Prompt tokens by model`, the model twin built from the same `run_end` fields paired with each run's `run_start` model, sorted with the prompt-heaviest selector first.

**Approach.**
- src/failure/failure-types.ts: add `PromptModelStatRow` beside `PromptStatRow` — `model: string`, `runs: number`, `medianPromptTokens: number`, `preEditShare: number`, optional `cacheReadShare?: number` — with the same field comments; add `promptStatsByModel?: PromptModelStatRow[]` to `FailureReportData` beside `promptStats`, team-only like `failedRunsByModel`.
- src/failure/failure-data.ts: lift the accumulator (`prompts`, `promptSum`, `preEditSum`, `cacheReadSum`) and the per-run fold out of `promptStatsFor` into a module-private `foldPromptRuns(runs, keyOf: (ev: HarnessEvent) => string | null)` that skips a null/empty key and keeps the existing `nonNegativeNumber` guards for `promptTokens`, `preEditPromptTokens` and `cacheReadTokens`. `promptStatsFor` keeps its role rows via `eventRole`; a new `promptModelStatsFor(runs, allEvents)` builds `runStartModelMap(allEvents)` once and keys by `runStartModel(ev, models)`. Both builders filter `promptSum > 0`, compute `median`, `preEditShare` and the optional `cacheReadShare` exactly as today; role rows keep `sortByRoleAscending`, model rows sort by `medianPromptTokens` descending then `model` ascending.
- src/failure/failure-data.ts, `collectFailureReport`: beside `promptStats`, compute `const promptStatsByModel = bases === undefined ? promptModelStatsFor(runEvents, allEvents) : undefined;` and spread it into the return only when non-empty, so a role-scoped digest omits the key just as it omits `failedRunsByModel`.
- src/failure/failure-render.ts: add a module-private `pushPromptModelStats(lines, data)` called from `renderFailureMarkdown` immediately after `pushPromptStats`; return early when `promptStatsByModel` is absent or empty, else push a blank line, `## Prompt tokens by model`, and one `- <model>: median <n> prompt tokens/run · <p>% before first edit` line, appending ` · <c>% cache reads` only when `cacheReadShare` is present (the same `percent(..., 1)` wording as the role section).
- test/failure-render.test.ts: add a team-digest test with `run_start` events naming models and matching `run_end` prompt fields, assert the model rows' values and order and that the section follows `## Prompt tokens by role`; extend the role-scoped test to assert the key and section are absent; keep the existing no-prompt and non-finite cases and assert the model section stays absent there too.
- docs/cli.md: in the `tumwater report` row's `--failures` digest clause, after the `Failed runs by model` clause, name the team-only `Prompt tokens by model` section — each start model's median prompt tokens, the share sent before the run's first edit, and its cache-read share — absent on a role-scoped digest and on a window whose runs carry no prompt fields.

**Files touched.** src/failure/failure-types.ts, src/failure/failure-data.ts, src/failure/failure-render.ts, test/failure-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given two runs started on `acme/m1` with `promptTokens: 100, preEditPromptTokens: 40` and `promptTokens: 300, preEditPromptTokens: 20`, one started on `acme/m2` with `promptTokens: 50, preEditPromptTokens: 50, cacheReadTokens: 40`, and one with a prompt reading whose start named no model, the team digest prints a `## Prompt tokens by model` section directly after `## Prompt tokens by role` with `acme/m1: median 200 prompt tokens/run · 15% before first edit` then `acme/m2: median 50 prompt tokens/run · 100% before first edit · 80% cache reads`; the model-less run appears in the role section only.
- A role-scoped digest (`collectFailureReport(root, 1, "feature")`, the `report --failures --role feature` form) renders no `## Prompt tokens by model` section and its payload carries no `promptStatsByModel` key, while the team digest's payload carries the rows when non-empty.
- A log whose `run_end`s carry no prompt fields renders neither prompt section, and a non-finite (`1e999`) prompt, pre-edit or cache-read reading contributes nothing and prints no `NaN` or `Infinity`.
- `renderFailureMarkdown`'s existing sections, the role section's rows, order and wording, and the `Failed runs by model` line stay byte-identical apart from the added section.
- The existing test/failure-render.test.ts cases pass with only the new expectations and cases added.

**Do not.** Change the `run_end` writer, the `run_start` writer, `promptStatsFor`'s role values, order or wording, the report's `Prompt tokens by model` line, the dashboard charts, any event field, history column, status cell, CLI flag, config key or endpoint; clamp the cache share to the prompt total (the role section's existing math is inherited unchanged); or touch src/report/, src/history/, src/events/, src/ui/ or test/report*.test.ts.

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard's Summary/By model tables name how much of each group's prompt tokens went out before its first edit in a `pre-edit` column, so an operator sees which role or model spends its input before writing instead of only how much of it was cached (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `run_end` feed prompt entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause) and the in-flight failure-digest `Prompt tokens by model` entry (src/failure/, test/failure-render.test.ts, docs/cli.md's `report` row); it reads the already-landed `run_end.preEditPromptTokens` that the `history <role> <n>` header's `pre-edit … tok` cell already reads, adds no report fold, failure digest, event field, dashboard Usage/Failures chart, endpoint, CLI flag, config key, status cell or doctor row, edits docs/cli.md's `history` row (a different row from the `logs` and `report` rows), and touches only src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts and docs/cli.md)

**Goal.** The summary tables whose rows group by role or by model already tally each group's input side — `prompt tok` and the `cached` share of it — and the single-run header prints `pre-edit 12.0k tok` and the failure digest prints `…% before first edit`. The summary groups have no pre-edit cut, so an operator cannot see which role or model spends most of its prompt before writing its first edit. Add a `pre-edit` column that names the share of the group's prompt tokens its runs reported spending before their first edit, between `prompt tok` and `cached`.

**Approach.**
- src/history/history-data.ts: add `preEditPromptTokens?: number` to `RunRow` beside `promptTokens`/`cacheReadTokens`, documented positive-only and zero-absent like those fields. In `runRowFromEnd`, compute `const preEditPromptTokens = Math.min(nonNegativeNumber(e.preEditPromptTokens, 0), promptTokens);` and spread it only when it is positive, so a run whose end carries no pre-edit reading or a torn negative/non-finite one keeps today's exact row, and a pre-edit reading above its prompt total is clamped rather than printing over 100%.
- src/history/history-data.ts: add `preEditPromptTokens?: number` to `HistorySummaryRow` beside `cacheReadTokens`, documented as the positive-only sum of the group's rows. In `tallyRows`, add `if (row.preEditPromptTokens !== undefined) t.preEditPromptTokens = (t.preEditPromptTokens ?? 0) + row.preEditPromptTokens;` with the sibling sums. `HistoryModelSummaryRow`'s `Omit<HistorySummaryRow, "role">` inherits the field, so the By model grouping needs no separate builder.
- src/history/history-render.ts, `renderSummaryTable`: add the column after `prompt` and before `cached` — `"pre-edit"` in the `Col` union, `baseCols` and `colLabel` (`pre-edit`). Its cell is `—` when `preEditPromptTokens` or `promptTokens` is undefined, else `${wholePercent(preEditPromptTokens, promptTokens)}%`, the same `wholePercent` share format the adjacent `cached` cell uses.
- src/ui/gui/gui-client-history.ts, `summaryTableHtml`: add `<th class='num'>Pre-edit</th>` between Prompt tok and Cached and, in each row, a cell after `promptTokens` and before `cacheReadTokens` that prints `—` when either field is absent and otherwise `Math.round((100 * Number(preEditPromptTokens)) / Number(promptTokens)) + "%"`, the existing Cached cell's pattern. Update the function's header comment that lists the columns in CLI order.
- test/history-data.test.ts: extend the prompt summary cases — `runRowFromEnd` carries a positive pre-edit reading, clamps one above the prompt total, and drops an absent/zero/negative/non-finite one; `summarizeRunRows` sums `preEditPromptTokens` per role and total with zero-absent keys, and `summarizeRunRowsByModel` carries the same field; `renderSummary` prints the header and values in the new position with `—` for a group that reported prompt tokens but no pre-edit reading.
- test/cli-history-result.test.ts: extend the summary table cases to assert the new `pre-edit` header between `prompt tok` and `cached`, the per-role and total percentages, the bugfix dash, and the `--json` rows' positive-only `preEditPromptTokens`.
- test/gui-client-history.test.ts: extend the Summary and By model table cases to assert the `Pre-edit` header order and the same cells the CLI prints.
- docs/cli.md: in the `history` row's `--summary` clause, after the `prompt tok` and `cached` sentence, state that a `pre-edit` column between `prompt tok` and `cached` names the share of the group's prompt tokens reported before its runs' first edit (`wholePercent(preEditPromptTokens, promptTokens)%`, clamped to never exceed 100%), a dash when a group had none, and that `--json` rows carry `preEditPromptTokens` only when positive; say the `--summary --by model` table has the same columns.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a summary over three `run_end`s — `feature` with `promptTokens: 12000, preEditPromptTokens: 3000`, `feature` with `promptTokens: 28000, preEditPromptTokens: 5000`, and `bugfix` with `promptTokens: 5000` and no pre-edit reading — the CLI header reads `prompt tok  pre-edit  cached` in that order, the feature row prints `20%`, the bugfix row prints `—`, and the total row prints `18%` (8000 of 45000, rounded).
- Given a run with `promptTokens: 5000, preEditPromptTokens: 9000`, its row is clamped to 5000 and every rendered share is `100%`; a run whose `preEditPromptTokens` is absent, `0`, negative or non-finite (`1e999`) contributes no key and prints the dash, never `0%`, `NaN` or `Infinity`.
- `tumwater history --summary --json` prints `preEditPromptTokens` on a role, model and total object only when it is positive (the feature object `8000`, the bugfix object without the key, the total `8000`), and the existing `promptTokens`, `cacheReadTokens` and other keys keep their current values.
- The dashboard's Summary and By model tables print the `Pre-edit` header between Prompt tok and Cached and the same percentages and dashes as the CLI, with every other column and value unchanged.
- Existing summary tests pass with only the new column expectations, cases and shifted column positions added.

**Do not.** Change the single-run trail header's `pre-edit … tok` cell, the failure digest, the day or `--since` report, the event writer or parser, any event field, status cell, doctor row, endpoint or CLI flag; add a new config key; or touch src/history/run-detail*.ts, src/failure/, src/report/, src/events/ or docs/cli.md's `logs` or `report` rows.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
