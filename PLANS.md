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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
