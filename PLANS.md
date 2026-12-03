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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
