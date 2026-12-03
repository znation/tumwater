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

### `tumwater role <id>`'s Spend line and the dashboard role drawer's Spend row name the role's prompt tokens and their cache-read and pre-edit shares over its retained event window, the role-scoped twin of the day report's `**Totals:**` prompt parenthetical and the `history --summary` columns, so an operator opening one role sees the input side its recent runs already name run-by-run (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting status prompt-share part 2/2 entry (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, their tests, docs/cli.md's `status` row) and the pending `tumwater report --since` comparison entry (src/report/report-since-render.ts, test/report-scope.test.ts, docs/cli.md's `report` row): none names src/events/event-read.ts, src/roles/role-view-history.ts, src/roles/role-view-types.ts, src/roles/role-view-payload.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer-config.ts, test/event-read.test.ts, test/role-view.test.ts or test/gui-client-drawer.test.ts; it reads the already-landed `run_end.promptTokens`/`cacheReadTokens`/`preEditPromptTokens` that `usageText` and the report fold already read, adds no event field, report fold or line, history column, status cell, CLI flag, config key, endpoint, doctor row or new drawer row, and touches only those files plus docs/cli.md's `role` row)

**Goal.** `tumwater role <id>`'s Spend line names real cost, output tokens and a notional suffix, and the dashboard role drawer prints the same text in its Spend row. It never names prompt tokens, so an operator opening one role cannot see how much input that role burned over the retained window or how much of it was served from cache or sent before its first edit — even though each recent run's usage cell and the day report's totals already name those shares. Add the role's summed prompt total and its cache-read and pre-edit shares to the same Spend line, after the output-token part and before the notional suffix.

**Approach.**
- src/events/event-read.ts, `eventUsage`: return `promptTokens`, `cacheReadTokens` and `preEditPromptTokens` beside `tokens`/`costUsd`/`notionalCostUsd`, each read with `nonNegativeNumber(ev.<field>, 0)` (a torn, non-numeric or negative reading contributes 0, because a negative would poison a share); add `nonNegativeNumber` to the `../files/json-object.js` import. Extend the doc comment to name the three prompt readings and their non-negative guard. Existing destructuring consumers keep working unchanged.
- src/roles/role-view-history.ts: extend the `usage` accumulator's type and initial value with the three prompt sums, add them from `eventUsage(ev)` in the same guarded loop, and extend the comments that describe the window and the zero-means-absent rule.
- src/roles/role-view-types.ts: extend the `usage` type with `promptTokens`, `cacheReadTokens` and `preEditPromptTokens`, and extend its comment.
- src/roles/role-view-payload.ts, `usageFields`: include `usage.promptTokens !== 0` in the presence gate, so a window with prompt tokens but no output tokens or spend still carries `usage` and renders a Spend line.
- src/roles/role-render.ts, `spendLine`: after the output-token part, append ` · <compactTokens(promptTokens)> prompt tokens` when `promptTokens > 0`, and inside one parenthetical the positive shares in cache-then-pre-edit order — `<wholePercent(Math.min(cacheReadTokens, promptTokens), promptTokens)>% cached` then `<wholePercent(Math.min(preEditPromptTokens, promptTokens), promptTokens)>% pre-edit`, joined with ` · ` — before the notional suffix. Import `wholePercent` from `../text/format.js` and extend the doc comment.
- src/ui/gui/gui-client-drawer-config.ts, the Spend row: read `promptTokens`/`cacheReadTokens`/`preEditPromptTokens` with the module's `num`, build the same clause with `fmtTokens` and `Math.round((100 * Math.min(x, prompt)) / prompt)`, and append it after the tokens part and before the notional part, so the drawer and the CLI read identically.
- test/event-read.test.ts: extend the existing `eventUsage` deepEqual expectations with the three zero fields, and add a case carrying prompt/cache/pre-edit (including a negative pre-edit reading as 0).
- test/role-view.test.ts: extend `role payload sums the role's usage and renders a Spend line` so its fixture carries prompt/cache/pre-edit and assert the exact new line; add a prompt-without-shares case, a pre-edit-only case and a share-above-prompt case that clamps to 100%; keep the no-prompt cases byte-identical; extend the torn-line deepEqual and the never-costly test.
- test/gui-client-drawer.test.ts: extend the Spend-row test's usage fixture and assert the exact drawer row text for a prompt-plus-shares case and a prompt-only case, keeping the no-prompt row byte-identical.
- docs/cli.md's `role` row: name the Spend line's prompt-token clause and its cache-then-pre-edit parenthetical after the existing `spend` mention.

**Files touched.** src/events/event-read.ts, src/roles/role-view-history.ts, src/roles/role-view-types.ts, src/roles/role-view-payload.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer-config.ts, test/event-read.test.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md's `role` row.

**Acceptance criteria.**
- Given a role whose `run_end` events sum `tokens: 12500`, `costUsd: 0.05`, `notionalCostUsd: 0.05`, `promptTokens: 80000`, `cacheReadTokens: 40000` and `preEditPromptTokens: 20000`, `tumwater role <id>` prints `- Spend: $0.05 · 12.5k tokens · 80.0k prompt tokens (50% cached · 25% pre-edit) · $0.05 notional`, and `role --json`'s `usage` carries those three prompt sums beside the existing three.
- With prompt tokens but neither share positive the line reads `- Spend: $0.05 · 12.5k tokens · 80.0k prompt tokens · $0.05 notional`; with only pre-edit positive it reads `(25% pre-edit)` and no `% cached`.
- A share larger than the prompt total clamps to `100% cached` or `100% pre-edit`, never above 100%.
- With no prompt tokens in the window the line is byte-identical to today's text (e.g. `- Spend: $0.01 · 1200 tokens`), and a window whose four sums are all zero still carries no `usage` and no Spend line.
- The dashboard role drawer's Spend row shows exactly the CLI line's text after `Spend`, including the parenthetical and the notional suffix.
- Every other `tumwater role` line, `role --json` key, status surface, report line, history cell and event-feed line keeps its current text.

**Do not.** Change the Spend line's existing order or wording (`$cost · N tokens`, `notional`), the recent-run usage cells or any other role-view line; add an event field, report fold or line, history column, status cell, CLI flag, config key, endpoint, doctor row or new drawer row; edit src/ui/status-*, src/report/, src/history/ or docs/cli.md rows other than `role`; or touch test files other than test/event-read.test.ts, test/role-view.test.ts and test/gui-client-drawer.test.ts.


### `tumwater report --since`'s `**Compared with the <duration> before:**` line names both windows' estimated subscription spend after their real-cost pair, so a plan-funded team comparing two windows sees `$0.00 → $0.00` stop hiding the API-equivalent the day report's notional lines and the Usage tiles already name (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight status prompt-share part 2/2 entry (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, their tests, docs/cli.md's `status` row): neither names src/report/report-since-render.ts, test/report-scope.test.ts or docs/cli.md's `report` row; it reads the `notionalCostUsd` that `sinceScopedTotals` and `foldSinceWindow` already put on `totals` and `priorTotals`, adds no report fold, `ReportTotals` field, collector change, `--json` key, event field, CLI flag, config key, endpoint, status cell, doctor row, chart or dashboard surface (the dashboard's trailing-window Usage pane renders this same Markdown through its existing endpoint), and touches only those three files)

**Goal.** `tumwater report --since`'s `**Compared with the 6h before:**` line ends `… · $0.00 → $0.25`. A subscription run reports its API-equivalent in `notionalCostUsd` and no real cost, so a plan-funded window compares as free against free even though the day report prints `Estimated by role`/`Estimated by model` and `totals`/`priorTotals` already carry the notional sums. Append both windows' notional pair to the same line, after the real-cost pair, in the same `estimated` voice.

**Approach.**
- src/report/report-since-render.ts, `comparisonLine`: after the existing `${usd(prior.costUsd)} → ${usd(cur.costUsd)}` cost pair, append a private `estimatedComparisonCell(prior, cur)` result: `""` when both `notionalCostUsd` are absent or zero, else `` · ${usd(prior.notionalCostUsd ?? 0)} → ${usd(cur.notionalCostUsd ?? 0)} estimated ``. It reads the `notionalCostUsd` the collector already sets, so no data or type change; extend the function's doc comment and its `priorTotals`/line-shape description.
- src/report/report-since-data.ts: no change. `sinceScopedTotals` already sets `notionalCostUsd` on `totals` (team sum, or `roleSum(acc.notionalByRole, bases)` for a scoped window) and `priorTotals` is built by that same function, so a role-scoped comparison names the role's own notional spend and leaves the merge slot's team-wide notional out exactly as the totals do.
- test/report-scope.test.ts: add one case beside the pre-edit comparison case whose prior `run_end` carries `notionalCostUsd: 0.42` and whose current one carries `costUsd: 0.5, notionalCostUsd: 0.63` (proven prior span via the 13h marker) asserting the exact line ends ` · $0.00 → $0.50 · $0.42 → $0.63 estimated`; a second case with real cost zero on both sides and notional only, asserting ` · $0.00 → $0.00 · $0.42 → $0.63 estimated`; a third with notional on one side only (` · $0.00 → $0.42 estimated`), and assert `priorTotals.notionalCostUsd`/`totals.notionalCostUsd` in `--json`. Keep an existing no-notional fixture's assertion byte-identical.
- docs/cli.md, the `report` row's `--since` clause: extend the `Compared with the <duration> before:` sentence to name the estimated pair after the runs, commits and cost pairs — both windows' API-equivalent subscription spend as `$0.42 → $0.63 estimated`, never summed into the real cost, omitted when neither window reported any — and add `notionalCostUsd` to the fields the clause says `priorTotals` carries, which it already does.

**Files touched.** src/report/report-since-render.ts, test/report-scope.test.ts, docs/cli.md's `report` row.

**Acceptance criteria.**
- Given a proven prior window whose `run_end` carries `notionalCostUsd: 0.42` and a current one carrying `costUsd: 0.5, notionalCostUsd: 0.63`, `tumwater report --since 6h`'s comparison line ends `· $0.00 → $0.50 · $0.42 → $0.63 estimated`.
- With real cost zero on both sides and notional `0.42`/`0.63` it ends `· $0.00 → $0.00 · $0.42 → $0.63 estimated`; with notional on the current side only it ends `· $0.00 → $0.00 · $0.00 → $0.42 estimated`.
- With neither window carrying a positive notional figure the line is byte-identical to today's, including the existing prompt, pre-edit, cache-only and no-prompt fixtures.
- A `--role <id>` scoped comparison names the same role's notional pair (the role's own `run_end` notional, never the merge slot's), matching what its `totals` and `priorTotals` carry; `--json`'s `priorTotals.notionalCostUsd` and `totals.notionalCostUsd` are unchanged values.
- The dashboard's trailing-window Usage pane shows the same line, since it renders this Markdown through the existing endpoint; every other report line, the day report's notional lines, the failure digest and the `**Totals:**` line keep their current text.

**Do not.** Change the `**Totals:**` line, the day report or its notional lines, the prompt comparison cell, the failure digest, the collector or `sinceScopedTotals`, a `ReportTotals`/`SinceReport` field, an `--json` key, an event field, the run_end writer, a CLI flag, config key, endpoint, status cell, doctor row, chart or dashboard view; or touch src/report/report-since-data.ts, src/report/report-types.ts, src/ui/, src/events/, src/history/ or test files other than test/report-scope.test.ts.


## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
