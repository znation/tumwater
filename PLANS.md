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

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard's Summary/By model tables name each group's prompt tokens and the share served from cache in `prompt tok` and `cached` columns beside the landed `tokens`, so an operator sees whose input side is cached instead of only whose output tokens they paid for (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight report `Prompt tokens by model` entry (src/report/, test/report*.test.ts, docs/cli.md's `report` row) and the in-flight dashboard checkpoint chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); it reads the already-landed `run_end.promptTokens`/`cacheReadTokens` that the `history <role> <n>` header's `prompt … (% cached)` cell already reads, adds no report fold, event field, endpoint, CLI flag, config key, status cell or doctor row, edits docs/cli.md's `history` row (a different row from the `report` row), and touches only src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/cli-history-result.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** `tumwater history --summary` counts each group's output `tokens` but not the input side; the one-run header already prints `prompt 100.0k tok (80% cached)` from the same `run_end`. A role or model whose prompts are mostly cache reads therefore looks as expensive per output token as one paying full price for every prompt. Add the input side to the summary tables: a `prompt tok` column and a `cached` percentage column, both zero-means-absent like `compactions`, so an older log's summary keeps today's exact output.

**Approach.**
- src/history/history-data.ts: add optional `promptTokens` and `cacheReadTokens` to `RunRow` beside `peakContextTokens`, documented positive-only and zero-absent like their siblings (the cache figure clamped to the prompt total, the same `Math.min` rule run-detail-data.ts applies). In `runRowFromEnd`, read `promptTokens = nonNegativeNumber(e.promptTokens, 0)` and `cacheReadTokens = Math.min(nonNegativeNumber(e.cacheReadTokens, 0), promptTokens)`, spreading each key only when positive. Add the same two optional fields to `HistorySummaryRow` as sums, and accumulate both in `tallyRows` through the existing `if (row.x !== undefined)` pattern so a group whose rows reported none omits the keys.
- src/history/history-render.ts: add `prompt` and `cached` to the `Col` union and `baseCols`, directly after `tokens` and before `peak`; label them `prompt tok` and `cached` in `colLabel`. Render `prompt` as `compactTokens` with `—` when absent, and `cached` as `${wholePercent(cache, prompt)}%` with `—` when absent (import `wholePercent` beside `compactTokens`).
- src/ui/gui/gui-client-history.ts: in `summaryTableHtml`, add a cell after `tokens` and before `peakContextTokens` for each new field, formatted like the CLI (`fmtTokens` for the prompt total, `Math.round((100 * cache) / prompt) + "%"` for the share, `—` when absent), and add `<th class='num'>Prompt tok</th><th class='num'>Cached</th>` in the same position. Update the region comment's column list.
- docs/cli.md: in the `Watch run history` row's `--summary` sentence, name the `prompt tok` and `cached` columns between `tokens` and `peak ctx` for both the per-role and `--by model` tables, and say the `--json` rows carry `promptTokens`/`cacheReadTokens` only when positive.
- Tests: test/history-data.test.ts for the `RunRow` extraction (positive, zero/absent, cache clamped) and `summarizeRunRows`/`summarizeRunRowsByModel` sums plus `renderSummary` header/value positions; test/cli-history-result.test.ts for the header regex and a `--summary` line; test/gui-client-history.test.ts for the two new headers and cells, including the dash for a group with no prompt tokens.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given rows whose `run_end`s carry `feature` with `promptTokens: 12000, cacheReadTokens: 9000`, `bugfix` with `promptTokens: 5000` and no cache read, and `clean` with neither, `tumwater history --summary` prints `prompt tok` and `cached` headers directly after `tokens` and before `peak ctx`; the feature row shows `12.0k` and `75%`, the bugfix row `5000` and `—`, the clean row `—` and `—`, and the total row sums them (`17.0k` and `53%`).
- `tumwater history --summary --by model` prints the same two columns from each model group's sums, with `(unknown)` rows covered by the same dash rule.
- `tumwater history --json` rows carry `promptTokens`/`cacheReadTokens` only when positive, and the summary payload carries them on groups and `total` under the same rule, so a log whose `run_end`s predate the fields keeps today's exact JSON shape.
- Given an event with `promptTokens: 100, cacheReadTokens: 500`, the row and summary carry `cacheReadTokens: 100`, and the `cached` cell prints `100%`, never above 100%.
- The dashboard's Summary and By model tables render `Prompt tok` and `Cached` headers directly after `Tokens` and before `Peak ctx`, with the same values and dashes as the CLI; a group with no prompt tokens shows `—` in both cells.
- The existing history, summary and dashboard-history tests pass with only the new column expectations and cases added.

**Do not.** Change the `run_end` writer, the one-run detail header, the non-summary history table, the report, failure digest or status surfaces, or the `peak ctx`/`compactions`/`checkpoint compactions` columns; add a CLI flag, config key, endpoint, event field, report line or dashboard chart; print `0` or `0%` where a value is absent; or touch src/report/, src/events/, src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/report*.test.ts, test/gui-client-report.test.ts or any file the waiting entries name.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
