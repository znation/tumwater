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

### `tumwater history --summary`'s table builders carry their column order, labels and absent-value cells in one ordered column table instead of a 17-arm ternary, so "which columns does the summary have, and what does each print when a row has no value?" is answered by one table a reader can scan (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting status prompt-share part 2/2 entry (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, their tests, docs/cli.md's `status` row), the waiting `tumwater role <id>` Spend entry (src/events/event-read.ts, src/roles/, src/ui/gui/gui-client-drawer-config.ts, their tests, docs/cli.md's `role` row) and the waiting failure-digest entry (src/failure/failure-time-spend.ts, src/failure/failure-render.ts, their tests, docs/cli.md's `report` row): none names src/history/history-render.ts or test/history-data.test.ts; it changes no data shape, column, label or output byte, adds no event field, report line, history column, CLI flag, config key, endpoint, doctor row or dashboard surface, and touches only those two files)

**Goal.** `renderSummaryTable` in src/history/history-render.ts carries the whole `--summary` table in one function: the `cell` closure is a 17-arm nested ternary, one arm per column, each with its own `—` fallback, and `baseCols`/`colLabel` hold the same columns a second and third time. Every metric column added since (prompt tok, pre-edit, cached, compactions, checkpoint compactions, est. cost, cut off, self-check reverted) added another arm to that chain, so the answers to "which columns exist, in what order, and what does each print when the run row has no reading?" live in one long expression. Replace the three parallel lists with one ordered column table, leaving every rendered byte unchanged.

**Approach.**
- src/history/history-render.ts, `renderSummaryTable`: keep the `Col` union, and replace `baseCols`, `colLabel` and the `cell` ternary with one ordered `SUMMARY_COLUMNS` table of `{ key: Col, label: string, cell: (r: HistorySummaryRow | HistoryModelSummaryRow) => string }` entries in today's order: runs, changes, none, cutoff, reverted, refused, problems, tokens, prompt, preedit, cached, peak, compactions, checkpoint, cost, time.
- Move each column's reader into its `cell` as a small module-private arrow or named function (`promptCell`, `shareCell`, a shared `dashWhenAbsent(value, render)`), so the `—` rule has one home and each reader names its own field. Keep `compactTokens`, `wholePercent`, `usd`, `humanSeconds`, `String(...)` and the 100%-clamp behavior exactly as the current arms do.
- Keep the conditional `est. cost` column: `showNotional` still inserts the `{ key: "notional", label: "est. cost", cell }` entry between `cost` and `time`, exactly where `baseCols.flatMap` inserts it today.
- `widths` and `line` read `SUMMARY_COLUMNS`; the header keeps the same labels, right-alignment, two-space join, `last change` trailing column and `lastRunCell`-style stamp rendering.
- Extend `renderSummaryTable`'s doc comment to name the table as the one home of column order, labels and the absent-value text; no data shape changes (`HistorySummaryRow`, `HistoryModelRow` stay as they are).

**Files touched.** src/history/history-render.ts, test/history-data.test.ts.

**Acceptance criteria.**
- Every existing `renderSummary`/`renderModelSummary` test passes unchanged, including the exact table strings for prompt tok, pre-edit, cached, compactions, checkpoint compactions and est. cost.
- A new `renderSummary` case with one row carrying every optional reading (`promptTokens`, `preEditPromptTokens`, `cacheReadTokens`, `peakContextTokens`, `compactions`, `checkpointCompactions`, `costUsd`, `notionalCostUsd`, `durationMs`, `cutOffRuns`, `selfCheckRevertedRuns` and a `lastChangeTs`) asserts the exact header and row, pinning all 17 columns and the est. cost insertion point in one place.
- A second row omitting every optional reading prints `—` in exactly the columns that print it today — prompt tok, pre-edit, cached, peak ctx, compactions, checkpoint compactions, est. cost, cut off, self-check reverted and time — while runs, changes, none, refused, problems, tokens and cost keep their numbers.
- `renderModelSummary` still labels its null-model row `(unknown)` and appends the `total` row; a table whose rows carry no positive notional still omits the est. cost column.
- `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard Summary/By model tables stay byte-identical.

**Do not.** Add, remove or reorder a column, change a label, change any cell's text or dash rule, or touch `HistorySummaryRow`, `RunRow`, the history data fold, `gui-client-history.ts`, `docs/cli.md` or any test file other than `test/history-data.test.ts`; add a metric, chart, flag, config key, endpoint or file.

### `tumwater report --failures` prints a `**Top loss causes by spend:**` ranking beside the by-time one when any cause reported real or estimated spend, so a cause the five-item time cap hides but that burned the most plan usage is still visible (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting `tumwater history --summary` table-driven-columns entry (src/history/history-render.ts, test/history-data.test.ts): neither names src/failure/failure-time-spend.ts, src/failure/failure-types.ts, src/failure/failure-data.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts or docs/cli.md's `report` row; it reads the `costUsd`/`notionalCostUsd` the landed digest already sums and prints on each cause line, adds no event field, report fold, `ReportTotals` field, CLI flag, config key, endpoint, status cell, history column, doctor row or dashboard surface (the dashboard Failures view renders this same Markdown through its existing `/api/failures` endpoint), and touches only those files plus docs/cli.md's `report` row)

**Goal.** The digest exists to show what failures cost, but its only ranking is `**Top loss causes by time:**`, capped at `LOSS_TOP` (5), so on a subscription team the cause that burned the most plan usage can sit past the cut and show only as `+N more loss causes by time not listed`. Add a spend lens over the same causes: after the by-time ranking, a `**Top loss causes by spend:**` ranking orders the same bullets by real plus estimated spend and carries its own `+N more loss causes by spend not listed` cut line. A window whose causes all read `$0` real and no estimated spend prints nothing new, so a free team's digest stays byte-identical.

**Approach.**
- src/failure/failure-time-spend.ts, `timeAndSpend`: after `rankedLosses` and the existing time cut, copy that list and sort the copy by `(costUsd + (notionalCostUsd ?? 0))` descending, then `ms` descending, then `runs` descending, then `example.localeCompare` — the time ranking's tie-break shape. Slice it with the same `topAndHidden(..., LOSS_TOP)` call into `lossCausesBySpend` and `lossCausesBySpendHidden`, and return both beside `lossCauses`/`lossCausesHidden`. Do not re-sort `rankedLosses` itself; the time order stays exactly as it is.
- src/failure/failure-types.ts, `FailureReportData`: add `lossCausesBySpend: LossCause[]` and `lossCausesBySpendHidden: number`, commented as the same causes ranked by real plus estimated spend and the count the `LOSS_TOP` cut dropped.
- src/failure/failure-data.ts: destructure and spread the two new fields beside `lossCauses`/`lossCausesHidden` in the returned report, so `--json` and the dashboard's `/api/failures` payload carry them with no other change.
- src/failure/failure-render.ts, `pushTimeAndSpend`: after `pushLossCauses`, call a new module-private `pushLossCausesBySpend(lines, data)`. It returns without printing when `data.lossCausesBySpend` is empty or when no cause reports `costUsd + (notionalCostUsd ?? 0) > 0`; otherwise it pushes a blank line, `**Top loss causes by spend:**`, one bullet per cause in the same shape `pushLossCauses` uses (`hoursPhrase(c.ms)` · `usd(c.costUsd)` + `estimatedSuffix(c.notionalCostUsd)` — `plural(c.runs, "run")`: `lossCauseText(c)`), and when `lossCausesBySpendHidden > 0` the line `_+N more loss cause(s) by spend not listed_` with the `agree` singular/plural rule. Reuse `lossCauseText`, `hoursPhrase`, `usd`, `estimatedSuffix` and `plural` rather than a second renderer, and extend `pushTimeAndSpend`'s doc comment to name both rankings.
- docs/cli.md, the `--failures` clause of the `report` row: say that when any cause reported real or estimated spend the digest also prints a `Top loss causes by spend:` ranking of the same five bullets ordered by real-plus-estimated spend, with its own `+N more … by spend not listed` cut line, and that a window whose causes all read `$0` prints no spend ranking.

**Files touched.** src/failure/failure-time-spend.ts, src/failure/failure-types.ts, src/failure/failure-data.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a window with two loss causes, A at `durationMs: 3600000` with `costUsd: 0` and no `notionalCostUsd`, and B at `durationMs: 360000` with `costUsd: 0` and `notionalCostUsd: 0.42`, the digest prints the by-time ranking with A first, then a `**Top loss causes by spend:**` ranking with B's line first as `- 0.1 h · $0.00 · $0.42 est. — 1 run: <B's cause text>` and A's line second; `report --failures --json` carries `lossCausesBySpend[0]` as B and `lossCausesBySpendHidden: 0`.
- Given a cause with `costUsd: 1` and `notionalCostUsd: 1` and another with `costUsd: 1.5`, the spend ranking puts the summed `$2.00` cause first, proving the key is real plus estimated spend, not either alone.
- Given seven causes where the sixth by time carries the largest spend, the spend ranking's first bullet is that sixth cause, and both rankings print their own cut line: `_+2 more loss causes by time not listed_` and `_+2 more loss causes by spend not listed_`.
- Given a window whose causes all report `costUsd: 0` and no `notionalCostUsd`, the rendered digest carries no `by spend` heading and is byte-identical to the same window's output before the change; the existing exact-string and notional-suffix cases in test/failure-render.test.ts pass unchanged.
- A window with no loss causes still prints one `_no loss to rank_` under the by-time heading and no spend heading.
- The dashboard Failures view shows the same ranking with no client change, because it renders the same Markdown from `/api/failures`.

**Do not.** Change the by-time ranking, its bullets, its cut line or `LOSS_TOP`; change the role × outcome table or any other digest section; add a flag, config key, endpoint, doctor row, status cell or chart; reword a cause's text; or touch the two waiting entries' files.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
