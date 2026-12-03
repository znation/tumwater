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

### The report and `--since` count each model selector's session compactions, so an operator sees which model's sessions keep filling their context instead of only which role's (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight dashboard self-check-by-model chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); it reads the already-landed `run_end.compactions` and the `run_start` model pairing, adds no event field, CLI flag, config key, endpoint or GUI chart, and mirrors the landed per-model cut-off and self-check lines; touches src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-render.ts src/report/report-since-data.ts src/report/report-since-render.ts docs/cli.md test/report-usage-fold.test.ts test/report-data.test.ts test/report.test.ts)

**Goal.** `tumwater report` prints `Compactions by role` and `Checkpoint compactions by role`, and it prints `Runs`, `Tokens`, `Cost`, `Cut-off runs` and `Self-check reverted runs` by model, but it has no per-model compaction count. A team mixing providers, per-role overrides and fallbacks can see which role's sessions fill, not which model's do. Fold each run's already-emitted `run_end.compactions` under the model its `run_start` named and print `Compactions by model` in both the day report and `--since`, so an operator sees which exact selector keeps rewriting its session at the context ceiling.

**Approach.**
- src/report/report-usage-fold.ts: add `compactionsByModel: Record<string, number>` to `UsageFold` beside `selfCheckRevertedRunsByModel`, documented as the model twin of `compactionsByRole` (each run's `compactions` attributed to the model its `run_start` named; start-less or model-less runs still count in `compactionsByRole`; team-only). Initialize it to `{}` in the fold's initializer. In `foldRunModelAttribution`'s `runModels !== undefined` / `model !== null` branch, read `const compactions = nonNegativeNumber(ev.compactions, 0)` and `if (compactions > 0) addTo(target.compactionsByModel, model, compactions)` — the same finite non-negative heal and zero-means-absent rule as `foldRunUsage`, so a torn log cannot put NaN or a negative in the map.
- src/report/report-types.ts: add optional `compactionsByModel?: Record<string, number>` to `ReportDay` beside `selfCheckRevertedRunsByModel` (team-only, absent when the day has none), and required `compactionsByModel: Record<string, number>` to `ReportSeries` beside `selfCheckRevertedRunsByModel` (always present, empty when none).
- src/report/report-data.ts: in `applyTeamDay`, directly after the `setMapIfNonempty(day, "selfCheckRevertedRunsByModel", …)` call, add `setMapIfNonempty(day, "compactionsByModel", fold.compactionsByModel)`. Leave `applyRoleDay` unchanged, like every other model map: a role-scoped day carries no model attribution.
- src/report/report-render.ts: in the `data.role === undefined` model block of `pushReportProviderAndModelLines`, directly after the `Self-check reverted runs by model` line and before the block closes, add `pushPresentRankedLine(lines, "Compactions by model", rankedBy(data.series, "compactionsByModel"))` with a comment naming it the per-model twin of `Compactions by role` and noting zero-means-absent.
- src/report/report-since-data.ts: add `"compactionsByModel"` to the `SinceReport` Pick in `sinceRoleMaps` beside `selfCheckRevertedRunsByModel`, and in its return add `compactionsByModel: scopedByRole(acc.compactionsByModel, bases)` beside `selfCheckRevertedRunsByModel` (always present, empty for a scoped window, like the other model maps).
- src/report/report-since-render.ts: in the same model block of `pushSinceProviderAndModelLines`, directly after the `Self-check reverted runs by model` line, add `pushPresentRankedLine(lines, "Compactions by model", rankedRoleMap(data.compactionsByModel))`.
- docs/cli.md: in the `tumwater report` row, after the `Self-check reverted runs by model` clause, add a clause for `Compactions by model`: each `run_start`-named selector's session compactions summed from each `run_end`'s `compactions` count, team report only, zero meaning absent, so a window with no modelled compaction prints no line.
- Tests: test/report-usage-fold.test.ts gains a case beside the `selfCheckRevertedRunsByModel` case asserting the map pairs each run's compactions with its own start's model and skips a model-less start and a zero/absent count; test/report-data.test.ts gains assertions that a day's `ReportDay` and the `--since` map carry `compactionsByModel`, a compaction-free day omits the day key, and a role-scoped day and `--since` carry none; test/report.test.ts adds `compactionsByModel: {}` to each existing `SinceReport` literal fixture and adds render cases for the day line, the `--since` line, the `--json` maps and the role-scoped omission.

**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-render.ts, src/report/report-since-data.ts, src/report/report-since-render.ts, docs/cli.md, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts.

**Acceptance criteria.**
- Given three `run_end` events whose `run_start` named `acme/m1` and whose `compactions` are 2, 1 and 1, the day report prints `**Compactions by model:** acme/m1 — 4`; a second model with 1 compaction renders after it on count, and two models with equal counts rank by selector ascending.
- A run whose start is absent or named no model, or whose `compactions` is absent, zero or non-finite, contributes no model entry, while still counting in `Compactions by role`.
- A day or `--since` window with no modelled compaction prints no `Compactions by model` line, so an older log's output is unchanged; a role-scoped report (`--role`, or `--since --role`) prints no line.
- `tumwater report --json` carries `compactionsByModel` on a day's series entry when that day had one, and `tumwater report --since … --json` always carries a `compactionsByModel` map (empty when none), matching the other model maps.
- The `Compactions by model` line sits directly after `Self-check reverted runs by model` in the day report and the `--since` report, and before `Compactions by role`.
- The existing report, `--since`, `--json` and role-scoped tests pass with only the new fixture field and cases added.

**Do not.** Add `Checkpoint compactions by model`; change how `run_end.compactions` is written or folded per role; change the cut-off, self-check, runs, tokens, cost or notional lines; touch src/events/, src/ui/gui/, src/history/ or any file the waiting Test CPU part 2/4 entry names; or add an event field, CLI flag, config key, endpoint or GUI surface.

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard's Summary/By model tables name the checkpoint-driven share of each group's session compactions in a `checkpoint compactions` column beside the landed `compactions`, so an operator sees how many rewrites their own checkpoints drove instead of only how many compactions happened (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting event-feed entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause), the in-flight report compactions-by-model entry (src/report/, test/report*.test.ts, docs/cli.md's `report` row) and the pending dashboard self-check-by-model chart (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); none names src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts or test/gui-client-history.test.ts, it edits docs/cli.md's `history` row (a different row from the `logs` clause and the `report` row), and it adds no report fold, event field, runner-state field, status cell, CLI flag, config key, endpoint or GUI endpoint; it reads the already-landed `run_end.checkpointCompactions` and the landed `compactions` column it mirrors; touches src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/cli-history-result.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** `tumwater history --summary` sums each group's `run_end.compactions` in a `compactions` column, and the report already prints `Checkpoint compactions by role` beside its total, but the summary and its dashboard twin show no checkpoint share. An operator whose sessions are rewritten by their own checkpoints sees only that compaction happened, not that the checkpoint drove it. Sum each row's already-emitted `run_end.checkpointCompactions` beside the total and print it as a `checkpoint compactions` column, so the history summary and the report agree about the share.

**Approach.**
- src/history/history-data.ts: add optional `checkpointCompactions?: number` to `RunRow` beside `compactions`, positive-only and zero-absent, documented as the checkpoint-driven subset of `compactions` clamped to it. Add optional `checkpointCompactions?: number` to `HistorySummaryRow` beside `compactions`, zero-absent, documented as the sum of the rows' clamped counts. In `runRowFromEnd`, compute `const checkpointCompactions = Math.min(nonNegativeNumber(e.checkpointCompactions, 0), compactions)` beside the `compactions` read and spread it only when positive, so a torn log cannot record more checkpoint compactions than compactions (the same clamp `run-detail-data.ts`'s `runEndCompactionFields` already applies). In `tallyRows`, sum `row.checkpointCompactions` into the group and total with the same `if (... !== undefined) t.x = (t.x ?? 0) + x` shape as `compactions`. `summarizeRunRowsByModel` inherits the field through `HistoryModelSummaryRow`, so no separate change is needed there.
- src/history/history-render.ts: in `renderSummaryTable`, add `"checkpoint"` to the `Col` union and to `baseCols` directly after `"compactions"`, label it `"checkpoint compactions"` in `colLabel`, and add a `cell` branch after the `compactions` one returning `"—"` when the field is undefined else the number as a string, the same shape as the `compactions` branch.
- src/ui/gui/gui-client-history.ts: in `summaryTableHtml`, after the `compactions` cell render `cell(r, "checkpointCompactions", (n) => (n === undefined || n === null ? "—" : String(Number(n))))`, add `<th class='num'>Checkpoint compactions</th>` directly after the `Compactions` header, and extend the comment above `summaryTableHtml` to list the new column between `compactions` and `cost`.
- docs/cli.md: in the `history` row's `--summary` clause, directly after the `compactions` sentence, name a per-role and total `checkpoint compactions` column between `compactions` and `cost`: the sum of each run's `run_end` `checkpointCompactions` count clamped to that run's `compactions` (pi backend only, since a claude compaction names no origin), a dash when a group had none, and `--json` rows carrying `checkpointCompactions` only when positive.
- Tests: test/history-data.test.ts gains a case beside the `compactions` row case asserting a positive `checkpointCompactions` lands clamped, an absent/zero one is omitted, and a count above `compactions` clamps down; and a `summarizeRunRows` case asserting the group and total sums are zero-absent and `--by model` carries the same total. test/cli-history-result.test.ts updates the expected `history --summary` header and rows in "history --summary tallies each role's outcomes" to include the new always-present column (dashes in that fixture), updates the `est. cost` header regexes to expect `checkpoint compactions` before `cost`, and adds a case whose `run_end` carries `compactions: 4` with `checkpointCompactions: 3` asserting the printed cell and the `--json` field. test/gui-client-history.test.ts adds `Checkpoint compactions` to the expected header list and a `checkpointCompactions: 3` fixture value, asserting the cell renders in the same position as the CLI column.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given one run with `compactions: 2` and `checkpointCompactions: 1` and another with `compactions: 4` and `checkpointCompactions: 3` in one role, `tumwater history --summary` prints a `checkpoint compactions` column directly after `compactions` with `1`, `3` on the role line and `4` on the total line.
- A run with `compactions: 2` and no `checkpointCompactions` contributes `—` to the checkpoint column while still contributing `2` to `compactions`; a run with `checkpointCompactions: 5` and `compactions: 2` contributes `2`.
- A group and a total with no checkpoint compactions print `—` in the checkpoint column, which stays present in every summary like the always-present `compactions` column; `--by model` prints the same column and totals.
- `tumwater history --summary --json` carries `checkpointCompactions` on a group and on `total` only when positive and omits it otherwise; `tumwater history --json` rows carry it when the run_end reported one, matching `compactions`.
- The dashboard Summary and By model tables render the `Checkpoint compactions` header directly after `Compactions` and a dash-or-count cell in the same column position as the CLI, from the same server summary.
- The existing history, dashboard-history and summary tests pass with only the new column expectations, the new fixture value and the new cases added.

**Do not.** Change the run-detail header's `compactions N (M checkpoint-driven)` cell, the report's `Compactions by role`/`Checkpoint compactions by role` lines, the `run_end` writer, the pi parser or the checkpoint tool; add a flag, config key, event field, endpoint or run-listing column; or touch src/report/, src/events/, test/report*.test.ts or any file the waiting Test CPU part 2/4 entry names.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
