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

### The dashboard day Usage view charts each day's self-check-reverted runs by role, the browser twin of the report's `Self-check reverted runs by role` line, so an operator reading a multi-day window in the browser sees which role keeps losing authoring to its own pre-queue self-check instead of switching to the CLI (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `tumwater history --summary` self-check column (src/history/, src/ui/gui/gui-client-history.ts) and the in-flight status resting-cell entry (src/ui/status-model.ts, src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, src/team-cli.ts); it reads the already-landed `ReportDay.selfCheckRevertedRunsByRole` and the landed `Self-check reverted runs by role` report line, adds no report fold, endpoint, status field, CLI flag, config key or event field, and touches no file the waiting entries touch; it mirrors the landed `Cut-off runs by role` chart and touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)

**Goal.** `tumwater report` and `tumwater report --since` print `Self-check reverted runs by role` from each day series' `selfCheckRevertedRunsByRole` (landed with the report line), and the dashboard's since window renders that Markdown. The dashboard's day Usage view charts the cut-off tally and every other per-role friction tally the report prints, but no self-check-reverted chart, so an operator reading a 7/14/30/90-day window in the browser cannot see which role keeps discarding its authoring without switching to the CLI. Add the missing twin beside the cut-off chart, reading the already-landed field.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: add `function chartSelfCheckRevertedRunsByRole(data)` directly after `chartCutOffRunsByRole`, with a doc comment naming it the browser twin of the report's `Self-check reverted runs by role` line, drawn beside the cut-off chart as the report prints the two lines, and one line: `return roleStackChart(data, "selfCheckRevertedRunsByRole", (n) => plural(n, "self-check reverted run"), countAxis, true);`. Add `"selfCheckRevertedRunsByRole"` to `reportRoleOrder`'s seed-field list directly after `"cutOffRunsByRole"`, so a role present only in that map keeps a row (on a real series every reverted run also counts in `runsByRole`, so this only matches the cut-off seed's defensive rule and changes no existing ordering). Keep the region backtick- and template-literal-free like its siblings.
- src/ui/gui/gui-client-report.ts: in the Usage render chain, directly after the `Cut-off runs by role` term and before the `Merged by role` term, insert `(seriesHasAny(d, "selfCheckRevertedRunsByRole") ? block("Self-check reverted runs by role", chartSelfCheckRevertedRunsByRole(d)) : "") +`, keeping the zero-means-absent rule so a window with none renders no card and older payloads keep today's markup.
- test/gui-client-report.test.ts: add a chart case beside the `Cut-off runs by role` case, and a chain case beside the cut-off chain case.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given a two-day series whose first day carries `selfCheckRevertedRunsByRole: { feature: 2, bugfix: 1 }` and whose second carries `{ qa: 1 }`, `chartSelfCheckRevertedRunsByRole` draws three segments titled `2026-09-01 · feature: 2 self-check reverted runs`, `2026-09-01 · bugfix: 1 self-check reverted run` and `2026-09-02 · qa: 1 self-check reverted run`, and its legend before the closing `</div>` is byte-identical to `chartRunsByRole`'s legend for the same series.
- `seriesHasAny` is false for a series where the field is absent or carries only zero, and true for the series above; a report with no self-check-reverted run renders no card, and a role-scoped report renders the card when its series carries the map, exactly as the cut-off chart does.
- A series whose only entry for a role is in `selfCheckRevertedRunsByRole` (empty `runsByRole`) still gets that role in `reportRoleOrder` and a titled segment in the chart.
- The Usage render chain carries exactly one `seriesHasAny(d, "selfCheckRevertedRunsByRole") ? block("Self-check reverted runs by role", chartSelfCheckRevertedRunsByRole(d)) : ""` term, positioned after `block("Cut-off runs by role"` and before `block("Merged by role"`; every existing chart, tile and line renders unchanged, and the existing cut-off chart and chain tests stay unedited and pass.
- The test case works each expected title and ordering from its fixture rows, and its assertions fail if the chart reads the wrong field, drops the seed entry, or is gated on `!d.role`.

**Do not.** Change the report's fold, day series, `ReportDay.selfCheckRevertedRunsByRole`, the CLI report or `--since` render, the failure digest, or the GUI since-Markdown path; add an endpoint, status field, CLI flag, config key or event field; reorder or alter any existing chart, card or chain term beyond inserting this one; or touch src/report/, src/history/, src/team-cli.ts, src/doctor/ or src/run/.

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard's Summary/By model tables name each group's completed session compactions in a `compactions` column beside the landed `peak ctx`, so an operator sees which role or model's runs keep rewriting their context instead of only how high one request peaked (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight status resting-cell entry (src/ui/status-model.ts, src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, src/team-cli.ts) and the in-flight dashboard Usage self-check chart (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); none of them names src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts or test/gui-client-history.test.ts, and this entry adds no event field, runner-state field, report fold, report line, doctor row, status cell, endpoint, CLI flag, config key or GUI chart; it reads the already-landed `run_end.compactions` that the trail header's compactions cell and the report's `Compactions by role` line already read, and touches src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/cli-history-result.test.ts test/cli-start.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** `tumwater history <role> <n>`'s trail header already names a run's `compactions N` (with the checkpoint-driven share), and `tumwater report` charts `Compactions by role` per day. The per-window tally that compares roles or models shows `peak ctx`, `cut off` and `self-check reverted` but not compactions, so an operator reading a multi-run summary cannot tell a group whose sessions keep being rewritten from one that merely had one high request. Add the same count as a summary column, reading the landed `run_end.compactions`.

**Approach.**
- src/history/history-data.ts: add `compactions?: number` to `RunRow`, positive-only and zero-absent like `peakContextTokens`; carry it in `runRowFromEnd` from `nonNegativeNumber(e.compactions, 0)` so an older run_end or one that reported no compaction keeps today's exact row and `history --json` shape. Add `compactions?: number` to `HistorySummaryRow` as the group's sum (unlike `peakContextTokens`, a max), and in `tallyRows` add each row's positive count to both the group and the total, leaving the key absent when no contributing row carried one.
- src/history/history-render.ts: add `"compactions"` to `renderSummaryTable`'s `Col` union and to `baseCols` directly after `"peak"`, label it `compactions`, and render its cell as `String(r.compactions)` when present and `—` when absent, so the existing `notional` insertion before `time` leaves it between `peak ctx` and `cost`.
- src/ui/gui/gui-client-history.ts: in `summaryTableHtml`, add `<th class='num'>Compactions</th>` directly after `Peak ctx` and the matching `cell(r, "compactions", …)` directly after the peak cell, with `—` when absent; extend the comment that lists the mirrored column set.
- docs/cli.md: in the `tumwater history` row's `--summary` clause, add a per-role and total `compactions` column between `peak ctx` and `cost`, naming the completed session compactions the group's runs wrote (summed from each `run_end`'s `compactions` count, the same count the trail header's cell names).
- Tests: in test/history-data.test.ts add cases beside the peak/cut-off ones — `runRows` carries a positive `compactions` and omits an absent or zero one; `summarizeRunRows` sums a group's counts and the total, zero-absent, for role and model groups; `renderSummary` names the column between `peak ctx` and `cost` and shows `—` when absent. Update the exact summary header and row expectations in test/cli-history-result.test.ts (the header string and the `problems` row regex) and test/cli-start.test.ts's `windowSummary` header regex, and add the header plus a count/dash cell to test/gui-client-history.test.ts's Summary case.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given rows whose `run_end` carries `compactions: 2` and `compactions: 1` for one role and none for another, `tumwater history --summary` prints `3` in the first group's compactions cell and `—` in the second's; the total prints the sum; the header names `compactions` directly after `peak ctx` and before `cost`, and `--by model` prints the same column.
- `tumwater history --summary --json` role and model rows carry `compactions: 3` only when at least one contributing run reported a positive count and omit the key otherwise; `tumwater history --json` run rows carry `compactions: 2` only for a run whose `run_end` carried it and omit it otherwise, so a log without the field keeps today's row shape.
- The dashboard's Summary and By model tables render a `Compactions` header directly after `Peak ctx` and before `Cost`, print the group's sum, and a dash for a group with none; the total row sums.
- Every existing column, its value and the cut-off/self-check-reverted counts print unchanged; the existing summary tests pass once their header expectations name the new column.
- docs/cli.md's `tumwater history` row names the `compactions` column in its `--summary` clause.

**Do not.** Change the report's compactions fold or charts, the trail header's compactions cell, the `run_end` writer, `checkpointCompactions`, the failure digest, or the cut-off/self-check folds; add a CLI flag, config key, event field, endpoint or a per-run cell in the `history` table; or touch src/report/, src/run/, src/runner/, src/doctor/, src/team-cli.ts or src/ui/status-model.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
