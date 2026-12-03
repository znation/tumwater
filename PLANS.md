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

### `tumwater report` and `tumwater report --since` name which model's session compactions the operator's own checkpoints drove, so a mixed-provider team sees which selector's rewrites are its own doing instead of only which role's (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting history checkpoint-compactions-column entry (src/history/, src/ui/gui/gui-client-history.ts, its tests, docs/cli.md's `history` row); it reads the already-landed `run_end.checkpointCompactions` and the `run_start` model pairing, adds no event field, CLI flag, config key, endpoint or GUI chart, and is the per-model twin of the landed `Checkpoint compactions by role` line; it appends after the in-flight report per-model compactions entry's `Compactions by model` line in the same report modules (src/report/report-usage-fold.ts, src/report/report-usage-types.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-render.ts, src/report/report-since-data.ts, src/report/report-since-render.ts, docs/cli.md's `report` prose, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts), so claim it only after that sibling entry has merged)

**Goal.** `tumwater report` prints `Compactions by role` and, beside it, `Checkpoint compactions by role`, and the per-model block prints `Compactions by model`, but no per-model checkpoint share. An operator whose team mixes providers and fallbacks can see which model's sessions compact and which role's compactions their checkpoints drove, but not which model's rewrites the checkpoints drove. Fold each run's already-emitted `run_end.checkpointCompactions` under the model its `run_start` named and print `Checkpoint compactions by model` directly after the per-model compactions line, so the two report surfaces agree about the share.

**Approach.**
- src/report/report-usage-types.ts: add `checkpointCompactionsByModel: Record<string, number>` to `UsageFold` beside `checkpointCompactionsByRole` and the other `*ByModel` maps, documented as the model twin of `checkpointCompactionsByRole`: each run's `checkpointCompactions` attributed to the model its `run_start` named; start-less or model-less runs still count in `checkpointCompactionsByRole`; team-only; zero-means-absent.
- src/report/report-usage-fold.ts: initialize `checkpointCompactionsByModel: {}` in `zeroUsageFold` beside `checkpointCompactionsByRole`. In `foldRunModelAttribution`'s `runModels !== undefined` / `model !== null` branch, read `const checkpointCompactions = nonNegativeNumber(ev.checkpointCompactions, 0)` and, directly after the `selfCheckRevertedRunsByModel` line, `if (checkpointCompactions > 0) addTo(target.checkpointCompactionsByModel, model, checkpointCompactions)` — the same finite non-negative heal and zero-means-absent rule as `foldRunUsage`'s `checkpointCompactionsByRole` (the writer's never-more rule is unchanged; this fold does not clamp, exactly like the role twin).
- src/report/report-types.ts: add optional `checkpointCompactionsByModel?: Record<string, number>` to `ReportDay` beside `checkpointCompactionsByRole` (team-only, absent when the day has none), and required `checkpointCompactionsByModel: Record<string, number>` to `ReportSeries` beside the other always-present model maps (empty when none).
- src/report/report-data.ts: in `applyTeamDay`, directly after the `checkpointCompactionsByRole` `setMapIfNonempty` call (and after the sibling `compactionsByModel` call when it is present), add `setMapIfNonempty(day, "checkpointCompactionsByModel", fold.checkpointCompactionsByModel)`. Leave `applyRoleDay` unchanged, like every other model map: a role-scoped day carries no model attribution.
- src/report/report-render.ts: in the `data.role === undefined` model block of `pushReportProviderAndModelLines`, directly after the `Compactions by model` line (or, when that line is absent, after `Self-check reverted runs by model` and before the block closes), add `pushPresentRankedLine(lines, "Checkpoint compactions by model", rankedBy(data.series, "checkpointCompactionsByModel"))` with a comment naming it the per-model twin of `Checkpoint compactions by role` and noting zero-means-absent.
- src/report/report-since-data.ts: add `"checkpointCompactionsByModel"` to the `SinceReport` Pick in `sinceRoleMaps` beside the other model maps, and in its return add `checkpointCompactionsByModel: scopedByRole(acc.checkpointCompactionsByModel, bases)` beside them (always present, empty for a role-scoped window, like the other model maps).
- src/report/report-since-render.ts: in the same model block of `pushSinceProviderAndModelLines`, directly after the `Compactions by model` line (or, when absent, after `Self-check reverted runs by model`), add `pushPresentRankedLine(lines, "Checkpoint compactions by model", rankedRoleMap(data.checkpointCompactionsByModel))`.
- docs/cli.md: in the `report` prose, in the per-model clause directly after the `Compactions by model` sentence (or after the `Self-check reverted runs by model` sentence when the sibling entry has not landed), name `Checkpoint compactions by model`: each run's `run_end` `checkpointCompactions` count attributed to the model its `run_start` named, pi backend only (a claude compaction names no origin), team report only, ranked count descending then selector ascending, zero meaning absent so a window whose modelled compactions were all automatic prints no line.
- Tests: test/report-usage-fold.test.ts gains a case beside the `selfCheckRevertedRunsByModel` one asserting a checkpoint count lands under its start model, a start-less run's count lands in no model map, and a zero/absent/non-finite reading adds no key. test/report-data.test.ts gains a case asserting a team day carries `checkpointCompactionsByModel` while a role-scoped day omits it, beside the existing model-map cases. test/report.test.ts gains a day case (two models, one with `compactions: 2, checkpointCompactions: 1` and one with `compactions: 1` only) asserting the rendered line prints directly after `Compactions by model` and the `--json` day carries the map only when nonzero, plus a `--since` case asserting the team line and the scoped window's empty map.

**Files touched.** src/report/report-usage-types.ts, src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-render.ts, src/report/report-since-data.ts, src/report/report-since-render.ts, docs/cli.md, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts.

**Acceptance criteria.**
- Given one run on model `acme/m1` with `compactions: 2` and `checkpointCompactions: 1` and one on `acme/m2` with `compactions: 1` and no checkpoint count, `tumwater report --days 2` prints `**Compactions by model:** acme/m1 — 2 · acme/m2 — 1` followed directly by `**Checkpoint compactions by model:** acme/m1 — 1`, and neither line appears on a role-scoped report.
- A day whose modelled runs compacted automatically only prints no `Checkpoint compactions by model` line, and a model whose runs reported no checkpoint count contributes no key; `tumwater report --json` carries `checkpointCompactionsByModel` on a day and series only when nonempty, with the role-scoped day omitting it and the role-scoped `--since` window carrying an empty map like the other model maps.
- `tumwater report --since 6h` prints the same `Checkpoint compactions by model` line after its `Compactions by model` line, ranked count descending then selector ascending, and a `--role`-scoped `--since` prints neither model line.
- The existing report, report-data and report-usage-fold tests pass with only the new line, map and fixture expectations added.

**Do not.** Change the `Compactions by role`/`Checkpoint compactions by role`/`Compactions by model` lines, the `run_end` writer, the pi parser or the checkpoint tool; add a flag, config key, event field, endpoint or GUI chart; or touch src/history/, src/ui/gui/, test/history-*.test.ts, test/gui-client-*.test.ts or any file the waiting Test CPU part 2/4 entry names.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
