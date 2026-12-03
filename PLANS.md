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

### The dashboard day Usage view charts each day's cut-off runs by model, the browser twin of the report's `Cut-off runs by model` line (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater-team status` pending-wake entry and the `tumwater-team runs` cut-off entry (both src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md); none names src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts or test/gui-client-report.test.ts, and this entry adds no report fold, CLI flag, config key, event type, status field or endpoint; touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)

**Goal.** `tumwater report` and `tumwater report --since` print `Cut-off runs by model` — each `run_end` whose `cutOff` is true attributed to the model its `run_start` named, team-only, directly after `Estimated by model` — and the day series already carries `ReportDay.cutOffRunsByModel`. The dashboard day Usage view charts the report's role-keyed cut-off line (`Cut-off runs by role`) and every model line (`Runs by model`, `Tokens by model`, `Cost by model`, `Estimated spend by model`), but no model-keyed cut-off chart, so an operator reading a multi-day window in the browser cannot tell which model's context window kept truncating runs without switching to the CLI.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: add `function chartCutOffRunsByModel(data)` directly after `chartNotionalByModel`, with a doc comment naming it the browser twin of the report's `Cut-off runs by model` line, and one line: `return stackChart(data, reportModelOrder(data), "cutOffRunsByModel", (n) => plural(n, "cut-off run"), countAxis, true);`. No change to `reportModelOrder`: every model `cutOffRunsByModel` names is also in `runsByModel`, since both are folded from the same `run_start`/`run_end` pairing (`foldRunStarted` counts every modelled start; `foldRunModelAttribution` adds a cut-off entry only when that start named a model), so the existing order already lists it, and seeding it would change every model chart's rows.
- src/ui/gui/gui-client-report.ts: in the team-gated model block, directly after the `Estimated spend by model` term and before the `Deferred runs by reason` term, insert `(!d.role && seriesHasAny(d, "cutOffRunsByModel") ? block("Cut-off runs by model", chartCutOffRunsByModel(d)) : "") +`, keeping the zero-means-absent rule so a window with no cut-off run renders no card and older payloads keep today's markup.
- No src/report, server, docs or flag change: `ReportDay.cutOffRunsByModel` already rides the day series `/api/report` returns, and docs/how-it-works.md does not enumerate the Usage view's charts.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given a two-day series whose first day carries `cutOffRunsByModel: { "acme/m1": 2, "acme/m2": 1 }` and whose second carries `{ "acme/m1": 1 }`, `chartCutOffRunsByModel` draws three segments titled `2026-09-01 · acme/m1: 2 cut-off runs`, `2026-09-01 · acme/m2: 1 cut-off run` and `2026-09-02 · acme/m1: 1 cut-off run`, in `reportModelOrder`'s order, and its legend before the closing `</div>` is byte-identical to `chartRunsByModel`'s legend for the same series.
- A series whose only cut-off map is `{ "acme/m1": 0 }` renders no segments and `seriesHasAny(d, "cutOffRunsByModel")` is false; a series with a positive cut-off map is true.
- The Usage render chain carries exactly one `(!d.role && seriesHasAny(d, "cutOffRunsByModel") ? block("Cut-off runs by model", chartCutOffRunsByModel(d)) : "")` term, positioned after `block("Estimated spend by model"` and before `block("Deferred runs by reason"`; a report with no cut-off renders neither card, a role-scoped report renders none even when the map is present, and every existing chart, tile and line renders unchanged.
- test/gui-client-report.test.ts adds one chart case beside `the tokens/cost/notional by model charts stack per model and share reportModelOrder` and one render-chain case beside `the Usage render chain gates the three model-keyed charts right after Runs by model`, asserting the new term's position and single occurrence.

**Do not.** Change `reportModelOrder`, `stackChart`, `seriesHasAny`, `ReportDay`/`ReportData`, the report fold, the server payload, docs, a flag, config key, event field or role-keyed chart; rename or relabel any chart; or touch src/team-cli.ts, src/report/ or docs/.

### `tumwater history --summary` and its dashboard Summary/By model tables count each group's cut-off runs in a `cut off` column, so an operator sees which role or model is burning runs at the context ceiling instead of reading them as ordinary no-change runs (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the dashboard Usage cut-off-by-model entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); neither names src/history/, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/gui-client-history.test.ts or docs/cli.md's history row, and this entry adds no flag, config key, event field, report line or endpoint; touches src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/cli-history-result.test.ts test/cli-start.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** A `run_end` truncated at the model's context ceiling already carries `cutOff: true`, and each `RunRow` keeps it (`history-data.ts`), which is why the run listing marks it `no change (cut off)` and `tumwater-team status` names a claim-less idle role's cut-off streak. `history --summary` (and `--summary --by model`) folds that row into the `none` class, so a role or model that keeps losing runs to the ceiling is indistinguishable from one that deliberately no-changed. Count those rows explicitly in the summary, beside the class they refine.

**Approach.**
- src/history/history-data.ts: add an optional `cutOffRuns?: number` to `HistorySummaryRow`, documented zero-absent like `peakContextTokens`/`durationMs` (so a group with none keeps today's JSON shape). `HistoryModelSummaryRow` (`Omit<HistorySummaryRow, "role"> & { model }`) inherits it. In `tallyRows`, for both the group and `total`, add `if (row.cutOff === true) t.cutOffRuns = (t.cutOffRuns ?? 0) + 1;` beside the existing class/token accumulation; the run still counts in `none` as today.
- src/history/history-render.ts: in `renderSummaryTable`, add `"cutoff"` to `cols` between `"none"` and `"refused"`, label it `cut off`, and add a `cell` arm `c === "cutoff" ? (r.cutOffRuns === undefined ? "—" : String(r.cutOffRuns))`. `renderSummary`, `renderModelSummary` and `tumwater start --for`'s `windowSummary` (src/cli/cli-start-summary.ts calls `renderSummary`) all gain the column through this one table.
- src/ui/gui/gui-client-history.ts: in `summaryTableHtml`, put `<th class='num'>Cut off</th>` after None and the matching `cell(r, "cutOffRuns", (n) => (n === undefined || n === null ? "—" : String(Number(n))))` after the none cell; update the column-list comment above it.
- docs/cli.md's history row: extend the `--summary` clause to name the `cut off` column between `none` and `refused` and say it counts the group's runs truncated at their model's context ceiling (still counted in `none`).

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given two no-change rows for role `clean`, one with `cutOff: true`, `summarizeRunRows` returns `{ none: 2, cutOffRuns: 1 }` for `clean` and for `total`; a role whose rows carry no `cutOff` has no `cutOffRuns` key at all, and `summarizeRunRows([])` still deep-equals today's empty total.
- `renderSummary`'s header line reads `runs  changes  none  cut off  refused  problems`; the cut-off-carrying role's cell under `cut off` is `1` while its `none` is `2`, and a group with none renders `—` there. `renderSummary` for `--by model` shows the same column and counts per model.
- `tumwater history --summary` prints that header and the per-role and total counts; `tumwater history --summary --json` carries `cutOffRuns` only for rows with at least one cut-off run.
- The dashboard's `histSummaryHtml`/`histModelSummaryHtml` carry a `Cut off` header between `None` and `Refused`, render the count for a row carrying `cutOffRuns`, and `—` for one without.
- `tumwater start --for`'s printed summary table gains the same `cut off` column (through `renderSummary`), and its `--json` window report carries `cutOffRuns` under the same zero-absent rule.

**Do not.** Change `RunRow.cutOff` or its derivation, the `none` class (cut-off runs stay counted there), the listing's `no change (cut off)` text, or the trail's `cut off at the context ceiling` marker; add a `--result` class, flag, config key, endpoint or new summary grouping; or touch the test harness, src/report/, src/team-cli.ts, src/failure/ or the Usage charts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
