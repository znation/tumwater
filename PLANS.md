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

### The failure digest's `Time and spend by outcome` cells name each cell's median run duration beside its summed hours and cost, so an operator sees whether an outcome's time came from a few long runs or many short ones (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting dashboard Usage `Failed runs` tile (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts) and the waiting report `**Totals:**` failed-run cell (src/report/report-data.ts, src/report/report-render.ts, src/report/report-types.ts, test/report.test.ts, test/report-data.test.ts, docs/cli.md's `report` row): none names src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts or test/failure-render.test.ts; it reads the already-landed `run_end.durationMs` and `run_start`-pairing span the cell's `ms` already sums, adds no report line, chart, status cell, event field, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `report` row in its `--failures` clause, not the waiting entry's totals clause)

**Goal.** The failure digest's `Time and spend by outcome` table prices each role's merged, no-change and error-or-blocked runs as summed agent-hours and dollars, but a cell reading `6.0 h` cannot tell a few multi-hour runs from many short ones. The `history --summary` tables now name each group's median run duration, and the digest already reads each run's attested span (`runDurationMs`). Add each cell's median run duration to that cell, after its summed time and spend.

**Approach.**
- src/failure/failure-time-spend.ts, `runDurationMs`: return `number | null` — the run_end's own `durationMs` when it carries one, else the `runSpanMs` start→end pairing, else `null` when the start rotated out and no span is attested (today's `0` conflates that absence with an instant run). Its caller adds `durationMs ?? 0` to the cell's `ms`, so every existing sum, cost, count and rank stays identical; only an attested span is recorded for the median.
- src/failure/failure-time-spend.ts, `SpendCell`: add optional `medianMs?: number`, documented as the lower median (`lowerMedian` from ../collections.js) of the cell's attested run spans, absent when the cell has no attested span, so a cell whose starts all rotated out keeps today's exact public shape. Collect the spans in a private draft cell (a `SpendCell` plus a `spans: number[]` field) and emit a plain `SpendCell` from it, so `timeSpend`'s public JSON never carries the sample array; the empty cell starts with `spans: []`. The `tally` helper keeps its current signature — push the span at the call site, then pass `durationMs ?? 0` as today.
- src/failure/failure-render.ts, `spendCell`: after the estimated-spend suffix, append ` · ${durationLabel(cell.medianMs)} median` when `medianMs !== undefined` (import `durationLabel` from ../text/duration.js), so a cell with runs 1h, 2h and 3h reads `6.0 h · $0.30 · 2h median` and a zero-run cell stays `—`. A cell with runs but no attested span keeps its current text, e.g. `0.0 h · $0.00`.
- docs/cli.md, the `report` row's `--failures` clause: after "each role's time and spend by outcome", state that each cell appends its lower median run duration as ` · 2h median` after the spend when at least one of its runs' spans is attested, absent when none is, and that the median is never added to the summed hours.
- Tests: test/failure-time-spend.test.ts — a `timeAndSpend` case with one role's error cell holding spans 1h, 2h, 3h asserts `medianMs` 2h (the lower median) and `ms` 6h; a case whose runs have no `run_start` and no `durationMs` asserts `medianMs` is absent while `runs` and `ms` still fold; update the existing cell `deepEqual` expectations that now carry `medianMs` (they use durations) and keep a no-attested-span cell's exact shape. test/failure-render.test.ts — a written-log digest asserts the exact table line with `6.0 h · $0.30 · 2h median`; a digest whose only error run has no start asserts `0.0 h · $0.00` with no median; `report --failures --json` carries `medianMs` on an attested cell and omits it on an unattested one.

**Files touched.** src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given one role's error-class cell with three runs whose attested spans are 1h, 2h and 3h and $0.30 total cost, the `Time and spend by outcome` cell reads `6.0 h · $0.30 · 2h median`, and its `--json` `medianMs` is 7200000.
- Given a cell whose runs carry neither `durationMs` nor a paired `run_start`, the cell reads `0.0 h · $0.00` and its JSON cell has no `medianMs` key; an empty class stays `—`.
- A merged or no-change cell gains the same ` · <duration> median` suffix from its own attested spans, and the table's rows, column order and header stay exactly as today.
- The `Top loss causes by time` and `Top loss causes by spend` lines, the `Outcome by role` table, every other digest section, and each cell's summed hours, cost and estimated suffix keep their current text.

**Do not.** Add the median to the loss-cause lines or any other table, section, report line or dashboard surface; change `SpendCell.runs`/`ms`/`costUsd`/`notionalCostUsd`'s arithmetic, the ranking, `OUTCOME_CLASS`, or the queued→merge-outcome join; or add an event field, CLI flag, config key, endpoint or doctor row.

### The dashboard team view's today-progress tiles gain a `Failed today` tile directly after `Runs today`, naming the day's error-class failed-run count and its share of the day's runs, so the default view an operator watches shows a day going wrong without opening the Failures view (planned 2026-12-03 by the plan role; independent of the in-flight dashboard Usage `Failed runs` tile (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts) — that tile is the Usage view's selectable window, this one the team view's day — and of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the failure digest median entry (src/failure/, test/failure-*.test.ts, docs/cli.md's `report` row): none of them names src/ui/gui/gui-client-team.ts, src/ui/gui/gui-page.ts, test/gui-client-team.test.ts or docs/how-it-works.md; it reads the already-landed `ReportTotals.failedRuns` that GET `/api/report?days=1` already returns, adds no server payload field, CLI output, report line, chart, event field, CLI flag, config key, endpoint or doctor row, and changes no Usage-view tile or chart)

**Goal.** The team view's today-progress tiles are the first thing the default dashboard shows: `In flight`, `Merged today`, `Runs today` and `Backlog`. `Runs today` names the day's output/prompt tokens and spend, but a day whose runs keep ending in error looks as healthy there as a clean one; the failed-run count only appears after switching to the Failures view. Add a `Failed today` tile that names the day's error-class failed-run count (the same `ReportTotals.failedRuns` the report's `**Totals:**` line now prints) and its share of the day's runs, and opens the Failures view.

**Approach.**
- src/ui/gui/gui-client-team.ts, `renderStats`: beside the existing `t = today && today.totals`, derive `const failed = t ? Number(t.failedRuns) || 0 : null;`. Insert a tile after the `Runs today` entry: label `Failed today`, icon `fail`, `act: "view"`, `arg: "failures"`, hint naming the failure digest; `value` is `—` when `failed === null`, else `String(failed) + " <small>" + agree(failed, "failed run", "failed runs") + "</small>"`; `sub` is `counting…` when `failed === null`, `"no runs yet"` when `t.runs <= 0`, else `Math.min(100, Math.round((100 * failed) / t.runs)) + "% of runs"`. Zero failures still paint the tile, so the tile set stays fixed like its siblings.
- src/ui/gui/gui-page.ts: the team view's static `<div id="stats" class="stats">` becomes `class="stats five"`, so five tiles lay out in one row and use the existing `.stats.five` breakpoints; gui-styles.ts already carries those rules and is not edited.
- test/gui-client-team.test.ts: extend `statsScope` cases with day totals carrying `runs` and `failedRuns`; assert the new tile's value, sub-line, order after `Runs today` and before `Backlog`, the zero-failure and zero-run forms, the `today === null` form, and that `GUI_PAGE` contains `id="stats" class="stats five"`. Assert the other tiles' text is unchanged.
- docs/how-it-works.md, the today's-progress paragraph beside the Backlog tile sentence: one sentence saying the `Failed today` tile names the day's error-class failed-run count and its share of the day's runs and opens the Failures view.

**Acceptance criteria.**
- Given a day report whose `totals.runs` is 12 and `totals.failedRuns` is 3, the team view paints five tiles, the `Failed today` tile sits directly after `Runs today` and before `Backlog`, its value reads `3 failed runs`, and its sub-line reads `25% of runs`; the `Failed today` tile routes to the `failures` view.
- Given the same 12 runs with no `failedRuns` key, the tile still paints, reading `0 failed runs` and `0% of runs`; given `totals.runs` 0, it reads `0 failed runs` and `no runs yet`.
- Before the first `/api/report?days=1` response, the tile reads `—` and `counting…`, like the `Merged today` and `Runs today` tiles.
- `GUI_PAGE`'s team stats container carries `stats five`, and the `In flight`, `Merged today`, `Runs today` and `Backlog` tiles keep their current labels, values, sub-lines and relative order.

**Files touched.** src/ui/gui/gui-client-team.ts, src/ui/gui/gui-page.ts, test/gui-client-team.test.ts, docs/how-it-works.md.

**Do not.** Change `/api/report`, `ReportTotals`/`ReportDay`, the day report or `--since` render, the Usage view or its tiles/charts, any other team tile, or any `.stats` rule; add a server payload field, report line, CLI output, CLI flag, config key, endpoint, event field or doctor row; or edit gui-client-report.ts, gui-styles.ts, test/gui-report.test.ts or docs/cli.md.

### `tumwater report --since`'s `**Compared with the <duration> before:**` line names both windows' merge-failure counts as `1 → 2 merge failures` between the commits and cost pairs, so an operator comparing two windows sees whether merges started failing as well as whether runs did (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting failure-digest median entry (src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md's `report` row `--failures` clause) and the in-flight dashboard team-view `Failed today` tile (src/ui/gui/gui-client-team.ts, src/ui/gui/gui-page.ts, test/gui-client-team.test.ts, docs/how-it-works.md): none names src/report/report-since-render.ts, test/report-scope.test.ts or docs/cli.md's `report` row `--since` comparison clause; it reads the already-landed `ReportTotals.mergeFailed` that both the reported window's `sinceScopedTotals` and the prior window's already set, adds no report line, event field, fold, `/api/report` payload key, chart, tile, CLI flag, config key, endpoint or doctor row, and leaves the day report's `of which merge runs` line, the failure digest and the role-scoped totals' merge-usage omission unchanged)

**Goal.** The `--since` comparison line answers "did the window get worse?" for output tokens, prompt tokens, runs, error-class failed runs, commits and cost. It never names merge failures, though the day report's `of which merge runs` line already names a window's `mergeFailed` count as `(N failed)` and both windows in the comparison carry the field. An operator comparing two windows can therefore see failures rise without seeing whether the merge slot itself started bouncing changes off the gate.

**Approach.**
- src/report/report-since-render.ts, beside `failedComparisonCell`: add a module-private `mergeFailureComparisonCell(prior: ReportTotals, cur: ReportTotals): string`, returning `""` when `(prior.mergeFailed ?? 0) <= 0 && (cur.mergeFailed ?? 0) <= 0`, else ` · ${prior.mergeFailed ?? 0} → ${cur.mergeFailed ?? 0} merge failures`. Both halves are always printed, including a zero side, exactly like the failed-run pair.
- `comparisonLine` inserts `mergeFailureComparisonCell(prior, cur)` directly after the `${prior.commits} → ${cur.commits} commits` pair and before the real-cost pair, so a window with both failures reads `… 0 → 0 runs · 0 → 0 commits · 1 → 2 merge failures · $0.00 → $0.00`; a window with no merge failure in either half stays byte-identical to today's line. Update the function's doc comment to name the merge-failure pair.
- docs/cli.md, the `report` row's `Compared with the <duration> before:` clause: name the merge-failure pair after the commits pair and before the cost pair, saying it counts each window's `merge_failed` events (the same count the day report's `of which merge runs` line names), prints only when either window had one, reads `1 → 2 merge failures`, and is team-only because a role-scoped report omits merge usage; add `mergeFailed` to the fields the clause already lists as carried on `priorTotals`.
- test/report-scope.test.ts, beside the failed-run comparison cases: seed a prior-window `merge_failed` and two reported-window `merge_failed` events (role-attributed like the existing merge fixtures) and assert the exact `0 → 0 commits · 1 → 2 merge failures · $0.00 → $0.00` fragment plus `priorTotals.mergeFailed`/`totals.mergeFailed` in `--json`; a window whose only merge outcomes are `merge_done` asserts no `merge failures` text and no `mergeFailed` key; a `--role feature` run over the same team events asserts the clause and the scoped key stay absent.

**Files touched.** src/report/report-since-render.ts, test/report-scope.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a prior window with one `merge_failed` event and a reported window with two, `tumwater report --since 6h` prints the merge-failure pair as `1 → 2 merge failures` directly after the commits pair and before the cost pair, and `--json` carries `priorTotals.mergeFailed` 1 and `totals.mergeFailed` 2.
- Given neither window had a `merge_failed` event, the comparison line carries no `merge failures` text and is byte-identical to today's line, and neither `totals` nor `priorTotals` carries a `mergeFailed` key.
- Given the same team events, a role-scoped `tumwater report --since 6h --role feature` prints no merge-failure pair and carries no `mergeFailed` key, because a role-scoped report omits merge usage as today.
- The day report's `**Totals:**` line and `of which merge runs` line, the `--failures` digest, the run/prompt/failed-run/commit/cost/estimated pairs and their order, and every other report section keep their current text and shape.

**Do not.** Change `ReportTotals`/`ReportDay`, `sinceScopedTotals`, the usage fold, the day report or its merge-share line, the failure digest, the day report's other lines, any `/api/report` payload, chart, tile, status cell, event field, CLI flag, config key, endpoint or doctor row; or edit src/failure/, src/ui/gui/, test/failure-*.test.ts or docs/cli.md's `--failures` clause.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
