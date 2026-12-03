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

### The dashboard day Usage view charts each day's self-check-reverted runs by model, the browser twin of the report's `Self-check reverted runs by model` line, so an operator reading a multi-day window in the browser sees which model keeps losing authoring to its own pre-queue self-check instead of switching to the CLI (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md); it reads the already-landed `ReportDay.selfCheckRevertedRunsByModel` and the landed report line, adds no report fold, endpoint, status field, CLI flag, config key or event field, and mirrors the landed `Cut-off runs by model` chart; touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)

**Goal.** The day Usage view already charts `Cut-off runs by model` from `ReportDay.cutOffRunsByModel`, and the per-role self-check-reverted chart from `selfCheckRevertedRunsByRole`, but it has no per-model twin even though the day report prints `Self-check reverted runs by model` and the day collector already sets `selfCheckRevertedRunsByModel` (src/report/report-data.ts). Add the missing card beside the cut-off-by-model chart so a browser reader sees which model's authoring keeps being discarded, matching the report line.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: beside `chartCutOffRunsByModel`, add `chartSelfCheckRevertedRunsByModel(data)` returning `stackChart(data, reportModelOrder(data), "selfCheckRevertedRunsByModel", (n) => plural(n, "self-check reverted run"), countAxis, true)`, with a comment naming the report twin and its placement after the cut-off-by-model chart, as `chartSelfCheckRevertedRunsByRole` does for the role pair.
- src/ui/gui/gui-client-report.ts: in the Usage render chain, directly after the `Cut-off runs by model` term and before `Deferred runs by reason`, add `(!d.role && seriesHasAny(d, "selfCheckRevertedRunsByModel") ? block("Self-check reverted runs by model", chartSelfCheckRevertedRunsByModel(d)) : "")`, the same team-only gate the cut-off-by-model term carries.
- test/gui-client-report.test.ts: beside the `Cut-off runs by model` chart test, add a chart test (segment titles per day and model with singular/plural wording, legend equal to the `Runs by model` legend, `seriesHasAny` false for absent or all-zero maps and true otherwise) and a render-chain test (the term sits after `Cut-off runs by model` and before `Deferred runs by reason`, appears once, and carries `!d.role &&`).

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given two days whose `selfCheckRevertedRunsByModel` maps name `acme/m1` 2, `acme/m2` 1 and then `acme/m1` 1, the chart's segment titles are `2026-09-01 · acme/m1: 2 self-check reverted runs`, `2026-09-01 · acme/m2: 1 self-check reverted run`, `2026-09-02 · acme/m1: 1 self-check reverted run`, and its legend equals the `Runs by model` chart's legend.
- A series whose maps are absent or carry only zero renders no card and `seriesHasAny` is false; a series with one positive value renders the card and `seriesHasAny` is true.
- The card appears in the day Usage view directly after `Cut-off runs by model` and before `Deferred runs by reason`, exactly once, and only when `!d.role` — a role-scoped report renders no card, as the report's team-only line is absent on a role-scoped report.
- The existing gui-client-report tests pass with only the new cases added.

**Do not.** Change the report fold, types, render or `--since` files, the cut-off charts, `tallyAcross`, the report server handler or its endpoint; add a CLI flag, config key, event field, status field or docs row; or touch any file the waiting Test CPU part 2/4 entry names.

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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done

_None yet._
