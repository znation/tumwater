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

### The status prompt cell's pre-edit share, part 1/2: `RunnerState` persists each role's last completed run's pre-edit prompt tokens beside its prompt and cache-read totals, so the status surfaces can name how much of that prompt went out before the first edit without re-deriving it from the event log (planned 2026-12-03 by the plan role; part 1/2 of the `tumwater status` pre-edit prompt-share series, independent of the in-flight `Runs today` tile entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts) and the waiting Usage-tile entry (src/ui/gui/gui-client-report.ts, test/gui-report.test.ts), and of part 2/2 (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-model.test.ts, test/status-render.test.ts, test/status-payload.test.ts, docs/cli.md's `status` row): this part touches only src/runner/, src/run/run-usage.ts, test/run-usage.test.ts and test/runner-state.test.ts, reads the already-landed `PiRunResult.preEditPromptTokens` and `RunUsage.preEditPromptTokens`, and adds no status cell, payload key, event field, report line, CLI flag, config key, endpoint, doctor row or doc change)

**Goal.** `RunUsage` already folds each run's pre-edit prefix (authoring runs only, frozen at the first edit) and `run_end` carries it, but only `promptTokens` and `cacheReadTokens` are copied onto the persisted `RunnerState`. The status table, `status --json` and the dashboard role drawer read those persisted fields, so the pre-edit share is unavailable to them without scanning the event log. Persist the third counter with the same per-run semantics the other two have.

**Approach.**
- src/runner/runner-state-types.ts: beside `cacheReadTokens`, add `preEditPromptTokens?: number` with a doc comment naming it as the pre-edit twin for the same per-run window, positive-only and never above `promptTokens` in the surfaces that divide them.
- src/run/run-usage.ts, `foldPromptTokens`: take the runner state as a parameter (update the `fold` call) and, inside the existing `if (authoring) { if (!this.editSeen) … }` branch, add this run's `preEditPromptTokens` to `s.preEditPromptTokens` through the existing `counter` helper, so the persisted field freezes and skips review/merge runs exactly as the in-memory counter does. Do not change `foldLifetimeTotals`' prompt/cache lines.
- src/runner/runner-state.ts: add `preEditPromptTokens: 0` to `freshRunnerState` and zero it in `zeroCounters` beside the prompt/cache counters.
- src/runner/runner-state-load.ts: heal it with `healOptionalNumber(s, "preEditPromptTokens")` beside the prompt/cache pair, and extend the surrounding comment so the list of healed fields still reads true.
- test/run-usage.test.ts: extend the existing `fold persists prompt/cache-read totals on the state` test to fold an editing authoring run and a later authoring run with a pre-edit reading, asserting the persisted freeze; extend the review-run case to assert a non-authoring fold leaves the persisted pre-edit counter alone.
- test/runner-state.test.ts: extend the `zeroCounters clears prompt/cache-read counters` and corrupt-load tests with a populated, then corrupt (`"lots"`, `-5`), `preEditPromptTokens`, and assert a valid positive value survives a save/load round trip.

**Files touched.** src/runner/runner-state-types.ts, src/run/run-usage.ts, src/runner/runner-state.ts, src/runner/runner-state-load.ts, test/run-usage.test.ts, test/runner-state.test.ts.

**Acceptance criteria.**
- Folding an authoring run with `preEditPromptTokens: 100` and no first edit, then an authoring run with `preEditPromptTokens: 200` and `firstEditTurn: 2`, leaves the runner state's `preEditPromptTokens` at `300`; a third authoring run with `preEditPromptTokens: 50` after that edit leaves it at `300`.
- Folding the same run with `authoring = false` adds nothing to the runner state's `preEditPromptTokens`, while the same fold still adds its `promptTokens` and `cacheReadTokens` exactly as today.
- `freshRunnerState` carries `preEditPromptTokens: 0`; `zeroCounters` turns a populated `preEditPromptTokens` into `0` alongside the prompt/cache counters.
- A persisted state with `preEditPromptTokens: "lots"` or `-5` loads as `0`, a persisted `1234` loads as `1234`, and `promptTokens`/`cacheReadTokens` heal and round-trip exactly as they do today.

**Do not.** Change how `promptTokens`/`cacheReadTokens` fold, reset or heal; add a status cell, payload key, event field, report or history line, CLI flag, config key, endpoint, doctor row or doc change; or touch src/ui/, src/report/, src/history/, src/events/, src/team-cli.ts or test files other than test/run-usage.test.ts and test/runner-state.test.ts.

### The status prompt cell's pre-edit share, part 2/2: `tumwater status` and `status --json` name each role's pre-edit prompt share beside its cache-read share in the `prompt` cell and `promptLabel`, so the resting team table and the dashboard role drawer show how much of a role's last completed run's prompt went out before its first edit (planned 2026-12-03 by the plan role; "requires part 1/2 landed"; the `RunnerState.preEditPromptTokens` field this entry reads; part 2/2 of the `tumwater status` pre-edit prompt-share series, independent of the in-flight `Runs today` tile entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts) and the waiting Usage-tile entry (src/ui/gui/gui-client-report.ts, test/gui-report.test.ts): neither names src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts or their tests, and this entry edits docs/cli.md's `status` row, which neither names; it reads the already-landed `promptTokens`/`cacheReadTokens`/`preEditPromptTokens` on `RunnerState` and adds no runner-state or event field, report or history line, CLI flag, config key, endpoint, status alert, doctor row, chart or new table column; touches src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-model.test.ts, test/status-render.test.ts, test/status-payload.test.ts and docs/cli.md's `status` row)

**Goal.** The status table's `prompt` cell prints e.g. `46.5k (67% cached)`, and `status --json`'s `promptLabel` ships that same text to the dashboard drawer. The report, history cells, event feed and team views already name the pre-edit share; the resting team table and its JSON twin stop at the cached slice, even though part 1/2 now persists the reading they need. Add the pre-edit share to the same parenthetical, in cache-then-pre-edit order.

**Approach.**
- src/ui/status-model.ts, `promptCell`: take `preEdit` beside `prompt`/`cache`, keep `-` for a non-positive prompt, and build a `shares` list — `${wholePercent(Math.min(cache, prompt), prompt)}% cached` when `cache > 0`, then `${wholePercent(Math.min(preEdit, prompt), prompt)}% pre-edit` when `preEdit > 0` — joined with ` · ` inside one ` (…)`; return `compactTokens(prompt)` alone when the list is empty. Update the doc comment.
- src/ui/status-model.ts, `displayTokenMetrics`: return `preEdit` beside `prompt`/`cacheRead`, `0` while a run is in flight exactly like `cacheRead`, else `s.preEditPromptTokens ?? 0`; extend the comment's per-run-window list. Pass it through `roleRowCells`' return object.
- src/ui/status-render.ts: add `preEdit` to `StatusRowMetric.m`, carry it from `cells.preEdit` in `statusRoleRows`, pass it to `promptCell`, and sum it beside prompt/cache in `statusTotalsRow`'s `prompt` call so the totals row pools the share.
- src/ui/status-payload.ts, `roleTallyFields`: take `preEdit` beside `prompt`/`cacheRead`, ship `preEdit` unconditionally beside them, pass it into `promptCell` for `promptLabel`, and extend the comments that describe the fields and the label; destructure `preEdit` from `roleRowCells` in `roleRows`.
- test/status-model.test.ts: extend `roleRowCells reports prompt/cacheRead for idle roles but 0 while a run is in flight` with a populated `preEditPromptTokens` off a `RunnerState` and a stale running one, asserting `preEdit` mirrors prompt's idle/in-flight rule.
- test/status-render.test.ts: extend `prompt cell: - when no completed run reported a prompt; 46.5k (67% cached); clamped; totals row sums` with a pre-edit reading and a row with no shares, and add a pre-edit-only/pre-edit-above-prompt case; keep the in-flight test asserting `-`.
- test/status-payload.test.ts: extend the prompt-fields test so the row carries `preEdit` and the exact `promptLabel` text, and a prompt-free role still carries neither.
- docs/cli.md, the `status` row: extend the prompt-column clause to name the cache-then-pre-edit parenthetical, the raw `preEdit` field on role rows, and `promptLabel` holding that cell's exact text.

**Files touched.** src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-model.test.ts, test/status-render.test.ts, test/status-payload.test.ts, docs/cli.md's `status` row.

**Acceptance criteria.**
- Given an idle role whose `RunnerState` carries `promptTokens: 46500`, `cacheReadTokens: 31000` and `preEditPromptTokens: 12000`, `tumwater status`'s `prompt` cell reads `46.5k (67% cached · 26% pre-edit)`, and the totals row pools the shown roles' prompt, cache and pre-edit sums the same way.
- With only prompt and pre-edit positive (`46500`/`12000`) the cell reads `46.5k (26% pre-edit)` and no `% cached`; a pre-edit reading above the prompt total reads `100% pre-edit`, never a share above 100%.
- With only cache positive the cell keeps today's exact `46.5k (67% cached)`; with neither share positive it keeps `46.5k`; with no completed prompt, including while a run is in flight, it keeps `-`.
- `status --json`'s role row and `/api/status`'s matching row carry `preEdit` beside `prompt`/`cacheRead` for the same last completed run (0 while in flight), and `promptLabel` holds the cell's exact text only when the prompt total is positive.
- The dashboard role drawer's `Prompt, last run` row shows that same `promptLabel` text; `output`, `peak ctx`, `cost`, `today`, and every other status column, alert and the `--json` keys not named here keep their current values.

**Do not.** Change the column order or headers, a runner-state or event field, a report or history line, the event feed, `tumwater-team` views, a chart, another payload key, a CLI flag, config key, endpoint, status alert or doctor row; edit docs outside the `status` row; or touch src/runner/, src/run/, src/report/, src/history/, src/events/, src/team-cli.ts, src/ui/gui/ or test files other than test/status-model.test.ts, test/status-render.test.ts and test/status-payload.test.ts.

### `tumwater-team runs` names each run's spend — its real cost and, for a subscription run, its API-equivalent estimated spend — beside its prompt tokens, so a run reading its own team's recent runs sees what a `$0.00` subscription run drew from the plan instead of only its tokens (planned 2026-12-03 by the plan role; independent of the waiting status prompt-share part 1/2 (src/runner/, src/run/, test/run-usage.test.ts, test/runner-state.test.ts) and part 2/2 (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, their tests, docs/cli.md's `status` row) and the in-flight per-run Usage estimated-spend entry (src/events/event-format-fragments.ts, src/history/run-detail-data.ts, src/roles/role-view-history.ts, test/event-format.test.ts, test/history-data.test.ts, test/run-detail.test.ts, test/role-view.test.ts, docs/cli.md's `history`/`role` rows): none names src/team-cli.ts, test/team-cli.test.ts or docs/how-it-works.md; it reads the already-landed `RunRow.costUsd`/`RunRow.notionalCostUsd` and adds no event field, history row or column, CLI flag, config key, endpoint, status cell, doctor row or dashboard surface, and does not change `usageText`/`runUsageText`)

**Goal.** `tumwater-team runs`' line already names the run's prompt tokens and their shares, but no spend: a subscription run's `run_end` carries its API-equivalent in `notionalCostUsd` and no real `costUsd`, so its line shows tokens only and reads like a free run. Append the same real-then-estimated money wording the per-run usage cells use, without adding a field or changing history code.

**Approach.**
- src/team-cli.ts: add `usd` to the existing `./text/format.js` import beside `compactTokens`/`wholePercent`.
- src/team-cli.ts, beside `promptFragment`: add a module-private `spendFragment(row: RunRow): string` that returns `""` when both `row.costUsd` and `row.notionalCostUsd` are zero or absent, and otherwise a leading ` · ` plus the positive pieces joined with ` · `: `usd(row.costUsd)` when real cost is positive, then `${usd(row.notionalCostUsd)} est.` when the notional figure is positive. Its doc comment names the real-then-estimated order and the zero-absent rule.
- src/team-cli.ts, `runLine`: compute `const spend = spendFragment(row)` and place it after `${prompt}` and before ` — ${detail}`, so a prompt-free cost run reads `… · 2m · $0.05 — detail`. Extend `runLine`'s doc comment, the module doc comment's runs clause and the `USAGE` runs line to name the spend fragment.
- test/team-cli.test.ts: add one case modeled on `runs names each run's prompt tokens with cache and pre-edit shares`, whose `run_end`s carry (a) `costUsd: 0.05` only, (b) `notionalCostUsd: 0.42` only, (c) both plus `promptTokens`/`cacheReadTokens`, and (d) neither, asserting the exact lines and that (d) keeps today's byte-identical line.
- docs/how-it-works.md: in the `tumwater-team runs` clause of the `tumwater-team` paragraph, after the prompt-tokens clause, add that each run also names its spend (` · $0.05` for real cost, ` · $0.42 est.` for subscription-equivalent spend, both in that order when both are positive, omitted when neither is).

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- A run whose `run_end` carries `costUsd: 0.05` and no notional renders `… changed · 2m · $0.05 — <detail>`; one carrying `notionalCostUsd: 0.42` and `costUsd: 0` renders `… · $0.42 est. — <detail>`.
- A run with both positive renders `… · $0.05 · $0.42 est. — <detail>`; with prompt tokens too, the spend follows the prompt fragment: `… · prompt 46.5k tok (67% cached) · $0.05 · $0.42 est. — <detail>`.
- A run with neither figure positive renders exactly today's line, with no extra separator or trailing text; a prompt-free run with spend still names the spend after its duration.
- Every other `runs` fragment (date, role, `#run`, result, cut-off/self-check suffixes, model, duration, prompt tokens, detail) and every `tumwater-team status` line keep their current text and order.

**Do not.** Change `readRunRows`, `RunRow`, `usageText`/`runUsageText`, the history/role/report/dashboard cells or `eventUsage`; add a flag, config key, event field, endpoint, status cell, doctor row or new column; or edit docs outside the `tumwater-team` sentence in docs/how-it-works.md.

### The dashboard team view's `Runs today` tile names the day's estimated subscription spend beside its real cost, so the default view an operator watches shows what a subscription run drew from the plan instead of only the `$0.00` real spend the Usage view and the report already price as estimated (planned 2026-12-03 by the plan role; independent of the waiting status prompt-share part 1/2 (src/runner/, src/run/, test/run-usage.test.ts, test/runner-state.test.ts) and part 2/2 (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, their tests, docs/cli.md's `status` row), the in-flight per-run Usage estimated-spend entry (src/events/event-format-fragments.ts, src/history/run-detail-data.ts, src/roles/role-view-history.ts, test/event-format.test.ts, test/history-data.test.ts, test/run-detail.test.ts, test/role-view.test.ts, docs/cli.md's `history`/`role` rows) and the waiting `tumwater-team runs` spend entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md): none names src/ui/gui/gui-client-team.ts or test/gui-client-team.test.ts; it reads the already-landed `ReportTotals.notionalCostUsd` that the tile's `/api/report?days=1` totals already carry and reuses the landed Usage view `Spent` tile's `estimated` wording; it adds no report fold, payload key, endpoint, event field, CLI flag, config key, status cell, doctor row or other tile, and touches only src/ui/gui/gui-client-team.ts and test/gui-client-team.test.ts)

**Goal.** The team view's `Runs today` tile prints `1500 output tokens · 12.0k prompt tokens (75% cached) · $0.75`, appending ` · <real cost>` only while `costUsd > 0`. A subscription run reports its API-equivalent in `notionalCostUsd` and no real cost, so a day of plan-funded work shows no money at all — the same gap the Usage view's `Spent` tile closes with ` · $0.42 estimated`. Add the notional figure to the same sub-line, after the real cost, so the default view an operator watches reads a subscription day as plan spend rather than free.

**Approach.**
- src/ui/gui/gui-client-team.ts, `renderStats`' `Runs today` tile `sub`: after the existing real-cost clause `(t.costUsd > 0 ? " · " + fmtUsd(t.costUsd) : "")`, append `(t.notionalCostUsd > 0 ? " · " + fmtUsd(t.notionalCostUsd) + " estimated" : "")`, keeping real-then-estimated order, the `estimated` word and the ` · ` separator the Usage view's `Spent` tile uses, and omitting the clause when the figure is absent or zero. Extend the module doc comment's Runs today clause to name that spend beside the prompt shares.
- test/gui-client-team.test.ts: beside the existing `Runs today` cases, add one with `costUsd: 0` and `notionalCostUsd: 0.42`, one with both positive, one with prompt readings plus both figures, and keep an existing no-notional fixture asserting today's exact sub-line; assert the full sub-line text in each case.

**Files touched.** src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts.

**Acceptance criteria.**
- Given a day report whose totals carry `runs: 3, tokensOut: 1500, costUsd: 0, notionalCostUsd: 0.42`, the `Runs today` tile's sub-line reads `1500 output tokens · $0.42 estimated`.
- With `costUsd: 0.75` and `notionalCostUsd: 0.42` it reads `1500 output tokens · $0.75 · $0.42 estimated`; with `promptTokens: 12000` and `cacheReadTokens: 9000` too it reads `1500 output tokens · 12.0k prompt tokens (75% cached) · $0.75 · $0.42 estimated`.
- With `notionalCostUsd` absent or zero the sub-line is byte-identical to today's text, including the existing `costUsd`-only and no-spend cases.
- Every other team-view tile (`In flight`, `Merged today`, `Backlog`), the Usage view's tiles and the report lines keep their current text.

**Do not.** Change the Usage view's `Spent` tile, `ReportTotals`, the report fold, `/api/report`, `fmtUsd`, another team-view tile, the status surfaces, the CLI or docs; or touch any file other than src/ui/gui/gui-client-team.ts and test/gui-client-team.test.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
