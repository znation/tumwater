# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### `tumwater-team runs` names each recent run's prompt tokens, their cache-read share and their pre-edit share, so a run reading its team sees a sibling's input-side token burn without opening `tumwater logs` (planned 2026-12-03 by the plan role; independent of the dashboard `Runs today` prompt-token sub-line entry (now landed) (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts), which is a different view and file; it reads the already-landed `RunRow.promptTokens`/`cacheReadTokens`/`preEditPromptTokens` that `readRunRows` fills from `run_end`, adds no event field, report fold, endpoint, status cell, CLI flag, config key or GUI chart, and touches only src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` sentence)

**Goal.** `tumwater-team runs` is the concise view a run reads to see its team: each line names the result, model, duration and detail, but not the run's prompt tokens, even though `tumwater logs`' `run_end` line and `tumwater history`'s run header already name them. Add the prompt total and its cache-read and pre-edit shares to each run line, so a run sees a sibling's input-side token burn without a second command.

**Approach.**
- src/team-cli.ts, `runLine`: after the existing model/duration suffix and before the ` — ` detail separator, append a fragment built from `row.promptTokens` (positive-only): ` · prompt <compactTokens(n)> tok`, then a parenthetical when `row.cacheReadTokens` and/or `row.preEditPromptTokens` is positive, each share clamped to the prompt total. Join positive shares with ` · ` inside the parenthetical, in the order cache then pre-edit: `(67% cached)`, `(34% pre-edit)` or `(67% cached · 34% pre-edit)`. Use `compactTokens` and `wholePercent` from src/text/format.ts. An absent or zero `promptTokens` appends nothing, so an old or prompt-free run's line stays byte-identical.
- Update `runLine`'s doc comment and the `USAGE` `runs` sentence to name the new fragment.
- test/team-cli.test.ts: add tests beside "runs names each run's model selector between the result and the duration" that write `run_end` events carrying `promptTokens`/`cacheReadTokens`/`preEditPromptTokens` and assert the exact line; cover the no-prompt case and a cache/pre-edit reading above the prompt total.
- docs/how-it-works.md: in the `tumwater-team runs` parenthetical (the one starting "recent runs and their results, each naming how long it took"), add the prompt-token fragment after the model-selector clause.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a `run_end` with `promptTokens: 46500`, `cacheReadTokens: 31000` and `preEditPromptTokens: 15810`, and a paired `run_start` 90 s earlier, `tumwater-team runs` prints `… feature #1 changed · 90s · prompt 46.5k tok (67% cached · 34% pre-edit) — first`; a run with a model selector keeps the model before the duration, so the fragment follows both.
- Given only `promptTokens: 46500` and `cacheReadTokens: 31000`, the line reads `… prompt 46.5k tok (67% cached) …`; with only the pre-edit reading positive it reads `… prompt 46.5k tok (34% pre-edit) …`; with neither positive it reads `… prompt 46.5k tok …`.
- A `cacheReadTokens` or `preEditPromptTokens` above the prompt total never prints a share above 100%.
- Given a `run_end` with no `promptTokens` (or zero), the line is byte-identical to today's.
- The 4,096-byte cap still holds with prompt fragments on every line, and `tumwater-team`'s usage text names the prompt fragment.

**Do not.** Change the result, model, duration, flags or detail order on a run line, `tumwater logs`' `run_end` wording, `tumwater history`, the dashboard team view or its tiles, the event writer or parser, `RunRow`, the report fold, or any CLI flag, config key or endpoint; or add a new file.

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

### The failure digest's `Time and spend by outcome` cells and `Top loss causes by time` lines name each run's estimated subscription spend beside its real cost, so `tumwater report --failures` stops pricing plan-funded failures at `$0.00` while the day report's `Estimated by …` lines and the per-run usage cells already name what those runs drew from the plan (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight status prompt-share part 2/2 entry (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, their tests, docs/cli.md's `status` row) and the in-flight `tumwater role <id>` Spend entry (src/events/event-read.ts, src/roles/, src/ui/gui/gui-client-drawer-config.ts, their tests, docs/cli.md's `role` row): none names src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts or docs/cli.md's `report` row; it reads the already-landed `run_end.notionalCostUsd` that `eventUsage` already returns and the per-run usage cells already print, adds no event field, report fold or line, history column, status cell, CLI flag, config key, endpoint, doctor row or dashboard surface, and touches only those four code/test files plus docs/cli.md's `report` row)

**Goal.** `tumwater report --failures` renders a `Time and spend by outcome` table whose cells read `1.0 h · $0.00` for a role whose runs failed on a subscription model, and a `Top loss causes by time` line `- 1.0 h · $0.00 — 3 runs: <cause>`. A subscription run reports its API-equivalent in `run_end.notionalCostUsd` and no real cost, so the digest that exists to show what failures cost prices every plan-funded loss as free, even though the day report's `Estimated by role`/`Estimated by model` lines, the per-run usage cells (`$0.42 est.`) and the `history --summary` `est. cost` column already name it. Append each cell's and cause's estimated sum to the same spend text, after the real cost.

**Approach.**
- src/failure/failure-time-spend.ts: add an optional `notionalCostUsd?: number` to `SpendCell` and `LossCause`, and to `LossDraft`, documented zero-absent like the sibling optional fields — a cell or cause whose runs reported no notional spend carries no key, so an API-only or notional-free window keeps today's exact objects. Extend `tally`'s target type and, after `target.costUsd += usage.costUsd`, add `usage.notionalCostUsd` only when it is positive (`target.notionalCostUsd = (target.notionalCostUsd ?? 0) + usage.notionalCostUsd`); `emptyCell` and the `LossDraft` initializer leave the key absent. In the final `rankedLosses` mapping spread `...(d.notionalCostUsd !== undefined ? { notionalCostUsd: d.notionalCostUsd } : {})`. `eventUsage(ev)` already returns the field; no event or fold change.
- src/failure/failure-render.ts: add one private helper (e.g. `estimatedSuffix(notional: number | undefined): string`) returning `" · <usd> est."` when the figure is positive and `""` otherwise, in the per-run usage cell's `est.` voice. Append it in `spendCell` after the real-cost part (`x.x h · $0.05 · $0.42 est.`) and in `pushLossCauses`' line after `usd(c.costUsd)` and before the ` — ` cause separator, so the table and the ranking agree. Extend both functions' doc comments with the estimated suffix and its zero-absent rule.
- test/failure-time-spend.test.ts: add a case whose run_ends carry `notionalCostUsd` on a merged, a no-change and an error run, asserting each cell's summed `notionalCostUsd` and the loss causes' sums; a sibling case with the same runs and no notional asserts the cells and causes carry no key (deep-equal against today's shape); assert a torn/negative/non-numeric notional contributes nothing. Leave the existing deepEqual fixtures unedited.
- test/failure-render.test.ts: extend a `Time and spend by outcome`/`Top loss causes` render case with a notional-carrying run and assert the exact cell and line text, add a real-plus-notional case, and keep an existing no-notional digest assertion byte-identical; extend `report --failures --json` so a notional-carrying run shows the optional cell field.
- docs/cli.md, the `report` row's `--failures` clause: after the sentence naming each role's time and spend by outcome and the top loss causes ranked by agent-hours, state that a cell or cause whose runs reported subscription spend appends its API-equivalent as ` · $0.42 est.` after the real cost, never summed into it, and that a run with no notional reading keeps today's text.

**Files touched.** src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md's `report` row.

**Acceptance criteria.**
- Given a window whose error-class `run_end` carries `durationMs: 3600000`, `costUsd: 0` and `notionalCostUsd: 0.42`, the digest's error cell under that role reads `1.0 h · $0.00 · $0.42 est.`, and the matching `Top loss causes by time` line reads `- 1.0 h · $0.00 · $0.42 est. — 1 run: <cause>`.
- A cell whose runs carry both `costUsd: 0.05` and `notionalCostUsd: 0.42` reads `1.0 h · $0.05 · $0.42 est.`; with real cost only it keeps today's exact `1.0 h · $0.05`; a class with no runs still reads `—`.
- A window with no notional on any run renders every time-and-spend cell and loss-cause line byte-identical to today, and `report --failures --json` carries no `notionalCostUsd` key anywhere in `timeSpend`/`lossCauses`.
- `--json`'s `timeSpend` cells and `lossCauses` carry `notionalCostUsd` only on the entries whose runs reported a positive figure, and each equals the sum of those runs' `run_end.notionalCostUsd`.
- A `--role <id>`-scoped digest and a `--since`-windowed digest report the same per-cell and per-cause estimated sums as the team digest, scoped and windowed exactly as their real costs and run counts already are; every other digest section (outcomes, deltas, clusters, state changes, merges, prompt-token section) and the day/`--since` report lines keep their current text and figures.

**Do not.** Add or change an event field, runner-state field, report fold or line, history column, status cell, `RunRow`, CLI flag, config key, endpoint, doctor row, dashboard chart or new digest section; fold notional into `costUsd` or the daily cap; print `$0.00 est.` where the reading is absent; or touch src/report/, src/history/, src/events/, src/ui/, src/roles/ or test files other than test/failure-time-spend.test.ts and test/failure-render.test.ts.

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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
