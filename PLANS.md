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

### `tumwater report` and `tumwater report --since` count each model selector's self-check-reverted runs, so an operator sees which model's changes keep being discarded by the pre-queue self-check instead of only which role's (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight `tumwater history --summary` compactions entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md); neither names src/report/ or docs/cli.md's report row, and this entry adds no flag, config key, event field, status cell, doctor row, history column, endpoint or GUI chart; it reads the already-landed `run_end.selfCheckReverted` and the landed `run_start` model pairing that `Cut-off runs by model` uses, and touches src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-usage-fold.test.ts test/report-data.test.ts test/report.test.ts docs/cli.md)

**Goal.** The day report already prints `Self-check reverted runs by role` (a run whose pre-queue
self-check's one-turn fix-up reverted the whole change) and `Cut-off runs by model` (each cut-off
attributed to the model its `run_start` named). It does not attribute the self-check reverts to a
model, so an operator reading a mixed-backend team cannot tell whether one model's changes keep
being discarded across roles or whether the reverts track the roles themselves. Add the model twin
of the self-check line directly after `Cut-off runs by model`, from the same `run_start`/`run_end`
pairing, team-only and zero-means-absent.

**Approach.**
- src/report/report-usage-fold.ts: add `selfCheckRevertedRunsByModel: Record<string, number>;` to
  `UsageFold` beside `cutOffRunsByModel`, with a doc comment naming the `run_start` pairing, the
  team-only rule, and that a start-less or model-less run still counts in
  `selfCheckRevertedRunsByRole`. Initialize it `{}` beside `cutOffRunsByModel: {}`. In
  `foldRunModelAttribution`, inside the `model !== null` block and directly after the cut-off
  line, add `if (ev.selfCheckReverted === true) addTo(target.selfCheckRevertedRunsByModel, model, 1);`.
- src/report/report-types.ts: add `selfCheckRevertedRunsByModel?: Record<string, number>;` to
  `ReportDay` after `cutOffRunsByModel` (team-only; absent when the day has none, zero means
  absent), and `selfCheckRevertedRunsByModel: Record<string, number>;` to `SinceReport` after
  `cutOffRunsByModel` (always present, an empty map when none).
- src/report/report-data.ts: in the day collector, directly after the `cutOffRunsByModel`
  `setMapIfNonempty`, add `setMapIfNonempty(day, "selfCheckRevertedRunsByModel", fold.selfCheckRevertedRunsByModel);`
  so a revert-free day omits the key.
- src/report/report-since-data.ts: add `"selfCheckRevertedRunsByModel"` to `sinceRoleMaps`'s
  always-present `Pick<SinceReport, …>` union, and
  `selfCheckRevertedRunsByModel: scopedByRole(acc.selfCheckRevertedRunsByModel, bases),` beside the
  `cutOffRunsByModel` line in its return.
- src/report/report-render.ts: in `pushReportProviderLines`'s team-gated model block, directly
  after `pushPresentRankedLine(lines, "Cut-off runs by model", …)`, add
  `pushPresentRankedLine(lines, "Self-check reverted runs by model", rankedBy(data.series, "selfCheckRevertedRunsByModel"));`
  with a comment naming it the model twin of the role line.
- src/report/report-since-render.ts: in `pushSinceProviderModelLines`, directly after the
  `Cut-off runs by model` line, add
  `pushPresentRankedLine(lines, "Self-check reverted runs by model", rankedRoleMap(data.selfCheckRevertedRunsByModel));`.
- docs/cli.md's `tumwater report` row: after the `Cut-off runs by model` clause, name the
  `Self-check reverted runs by model` line — each self-check-reverted run attributed to the model
  its `run_start` named, team-only and absent when the window has none.
- Tests: in test/report-usage-fold.test.ts add a case beside "run_end: cutOff runs are attributed
  to the model their run_start named" with two reverted runs on different models, one unpaired
  reverted run and one non-reverted run, asserting the new map and that
  `selfCheckRevertedRunsByRole` still counts all three. In test/report.test.ts add an integration
  case modeled on "report folds cut-off runs per model, day and --since, zero-means-absent"
  asserting the line text and its position after `Cut-off runs by model`, the day JSON map, the
  `--since` line and JSON map, no line on a role-scoped report, an empty scoped `--since` map, and
  no line/key on a revert-free day; add `selfCheckRevertedRunsByModel: {}` to each expected
  `SinceReport` literal the empty-report tests build. In test/report-data.test.ts extend the
  existing model-tally case to assert a team day carries the map only when positive and a scoped
  report's map is empty.

**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts,
src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts,
src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report-data.test.ts,
test/report.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given `run_start` acme/m1 for feature#1 and acme/m2 for clean#2, `run_end` selfCheckReverted true
  for both, and an unpaired bugfix#3 reverted run, `tumwater report` prints
  `**Self-check reverted runs by model:** acme/m1 — 1 · acme/m2 — 1` directly after the
  `Cut-off runs by model` line (or where that line would be), and `tumwater report --since 6h`
  prints the same line; the bugfix run still counts in `Self-check reverted runs by role`.
- `tumwater report --json` day rows carry `selfCheckRevertedRunsByModel: { "acme/m1": 1, "acme/m2": 1 }`
  and the `--since` JSON carries the same map.
- A day or window with no self-check-reverted run prints no `Self-check reverted runs by model`
  line and omits the key from the day JSON; a `--since` JSON carries an empty map; a role-scoped
  report prints no line and its `--since` JSON carries an empty map.
- Every existing report line, its value and its ordering print unchanged, and the existing report
  tests pass once the expected `SinceReport` literals carry the new empty key.

**Do not.** Change the self-check itself, the `run_end` writer, the `Self-check reverted runs by
role` line, the cut-off fold or lines, the failure digest, the history summary or the dashboard;
add a CLI flag, config key, event field, endpoint, status cell or GUI chart; or touch src/history/,
src/ui/gui/, src/runner/, src/run/ or src/doctor/.

### The event feed marks a run whose `run_end` was cut off at its context ceiling or reverted by the pre-queue self-check, so an operator scanning `tumwater logs` or the dashboard's activity rows sees discarded or truncated work instead of reading it as an ordinary `no change` (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `tumwater history --summary` compactions entry (src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md) and the in-flight `tumwater report` per-model self-check entry (src/report/, test/report*.test.ts, docs/cli.md); none names src/events/event-format-run.ts or test/event-format.test.ts, and this entry adds no report fold, history column, status cell, CLI flag, config key, event field, endpoint or GUI chart; it reads the already-landed `run_end.cutOff` and `run_end.selfCheckReverted` and edits docs/cli.md's `tumwater logs` clause, which neither waiting entry edits; touches src/events/event-format-run.ts test/event-format.test.ts docs/cli.md)

**Goal.** `tumwater history`'s listing and trail header, `tumwater-team runs`, the day report, the status resting cell and the failure digest all name a run the pre-queue self-check reverted or the model cut off at its context ceiling. The live event feed does not: `runEndMessage` prints `run #N <outcome>` with any summary and usage, so a discarded or truncated run's own `run_end` line reads exactly like a benign no-change, and only a separate warning event hints at the revert. Append the same ` (cut off)` and ` (self-check reverted)` suffixes the other run listings print, so an operator scanning `tumwater logs` (or the dashboard's activity rows, which render the same line builder) sees what happened on the run's own line.

**Approach.**
- src/events/event-format-run.ts: add a small helper `runEndFlags(e)` returning ` (cut off)` when `e.cutOff === true` and ` (self-check reverted)` when `e.selfCheckReverted === true`, in that order, each omitted otherwise. Insert it in `runEndMessage` directly after `eventTypeLabel(outcomeText(e))` and before `extra`, so the line reads `run #N <outcome><flags>< — summary|error><usage>`. Extend `runEndMessage`'s doc comment to name the two suffixes and that `tumwater-team runs` and the history listing print the same words.
- test/event-format.test.ts: beside the per-run usage test, add one case building `run_end` events with `cutOff: true`, with `selfCheckReverted: true`, with both, and with a summary plus `cutOff`, and assert the exact rendered lines; keep the existing absent-flag/zero-usage case as the unchanged-shape check.
- docs/cli.md: in the `tumwater logs` clause, name that a `run_end` line whose event carried `cutOff` or `selfCheckReverted` appends ` (cut off)` or ` (self-check reverted)` after the outcome, the same suffixes the team and history views print.

**Files touched.** src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `result: "no_change"`, `cutOff: true` and 900 tokens, `tumwater logs` prints `run #6 no change (cut off) · 900 tok`; with `selfCheckReverted: true` instead and 500 tokens it prints `run #7 no change (self-check reverted) · 500 tok`; with both flags it prints `run #8 no change (cut off) (self-check reverted)`.
- A `run_end` carrying a summary and `cutOff: true` prints `run #9 merged (cut off) — <summary>`, so the suffix sits between the outcome and the em-dash payload; a `run_end` with neither flag renders byte-identically to today's line.
- The dashboard's activity row message for those same events (`eventFeedItem`) carries the same suffix, because it renders the same line builder, and the history trail's `run_end` line shows it too; the trail header's own `cut off at the context ceiling` and `change reverted by the pre-queue self-check` markers are unchanged.
- `tumwater logs --grep "(cut off)"` matches the cut-off `run_end` line as well as any other line whose rendered text names it, because the shared grep haystack is the rendered line.
- docs/cli.md's `tumwater logs` clause names both suffixes, and the existing event-format tests pass with only the new cases added.

**Do not.** Change the `run_end` writer, the warning event the self-check logs, the history listing or trail-header markers, `tumwater-team runs`, the report folds or lines, the status cells, the failure digest or the dashboard charts; add an event field, CLI flag, config key, endpoint or GUI surface; or touch src/history/, src/report/, src/ui/gui/, src/team-cli.ts, src/runner/, src/run/ or src/doctor/.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
