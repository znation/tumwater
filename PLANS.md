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

### `tumwater logs` and the dashboard's activity rows name each run's session compactions and their checkpoint-driven share on the `run_end` line, so an operator scanning the feed sees which run rewrote its session instead of only which role's or model's runs did in the day report (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight report checkpoint-compactions-by-model entry (src/report/, test/report*.test.ts, docs/cli.md's `report` prose) and the in-flight dashboard `Compactions by model` chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); it reads the already-landed `run_end.compactions` and `run_end.checkpointCompactions` that the history trail header's `compactions N (M checkpoint-driven)` cell already reads, adds no event field, report fold, history column, status cell, CLI flag, config key, endpoint or GUI chart, and is the per-run twin of that history cell; it touches only src/events/event-format-run.ts, test/event-format.test.ts and docs/cli.md's `tumwater logs` clause, a different clause from the report entry's `report` prose)

**Goal.** A `run_end` line in `tumwater logs`, `logs -f`, `logs --since` and the dashboard's activity rows names the run's completed session compactions and, when any were the operator's own checkpoints', that share, so the per-run feed explains a run that kept rewriting its context instead of leaving that fact only in the day report's aggregate lines and the history trail header. A run that reported no compactions keeps today's line byte-identical.

**Approach.** In src/events/event-format-run.ts add a `runCompactionSuffix(e)` beside `runEndFlags`: read `finiteNumber(e.compactions, 0)` and clamp `finiteNumber(e.checkpointCompactions, 0)` to it, return `""` when the total is not positive, ` · compactions N` otherwise, and ` · compactions N (M checkpoint-driven)` when the clamped share is positive — the same words `runCompactionCell` in src/history/run-detail-render.ts prints. Append it in `runEndMessage` after `usagePhrase(e)` so the suffix sits after the result, payload and usage fragment. Because `eventFeedItem`/`eventMessage` are the one home both `tumwater logs` and the dashboard's activity rows read, no GUI or CLI-command change is needed. Extend the run_end usage/flag tests in test/event-format.test.ts with the compaction cases (both, total-only, absent/zero/negative, clamped, and no-usage), and append the suffix rule to docs/cli.md's `tumwater logs` clause right after its existing cut-off/self-check sentence.

**Files touched.** src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `run: 7, result: "changed", summary: "add usage", tokens: 18400, costUsd: 0.37, compactions: 2, checkpointCompactions: 1`, `formatEvent` prints `run #7 merged — add usage · 18.4k tok · $0.37 · compactions 2 (1 checkpoint-driven)`.
- Given `compactions: 3` and no `checkpointCompactions`, the line ends ` · compactions 3` with no parenthetical.
- Given `compactions: 2, checkpointCompactions: 5` (a hand-edited log), the line prints ` · compactions 2 (2 checkpoint-driven)` — the share is clamped to the total, never larger.
- Given a `run_end` whose `compactions` is absent, `0`, or negative, `formatEvent` returns exactly today's line; a run that reported tokens and cost but no compactions prints exactly today's usage line, with no trailing separator.
- Given a `run_end` with `compactions: 2` but no tokens and no cost, the suffix still appears after the result and any summary/error payload.
- `eventFeedItem(e).message` for such an event carries the same suffix, so the dashboard activity row and `tumwater logs` cannot disagree.
- The docs/cli.md `logs` clause states the suffix, the checkpoint parenthetical, and the clamp.

**Do not.** Change the `run_end` writer, the pi parser or the checkpoint tool; alter the cut-off/self-check flags or the usage fragment; add an event field, report line, history column, status cell, CLI flag, config key, endpoint or GUI chart; or touch src/report/, src/history/, src/ui/gui/, test/report*.test.ts, test/history*.test.ts, test/gui-client-*.test.ts or docs/cli.md's `report` row.

### The dashboard day Usage view charts each day's checkpoint-driven session compactions by model, the browser twin of the report's `Checkpoint compactions by model` line, so an operator reading a multi-day window in the browser sees which selector's session rewrites were their own checkpoints instead of only which role's were (planned 2026-12-03 by the plan role; claim only after the in-flight dashboard `Compactions by model` chart entries in those same files have merged; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight `run_end` feed entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause); it reads the already-landed `ReportSeries.checkpointCompactionsByModel` field and the landed report `Checkpoint compactions by model` line, adds no report fold, event field, endpoint, CLI flag, config key, doctor row or docs sentence, and touches only src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)

**Goal.** `tumwater report` prints `Compactions by model` and, directly after it, `Checkpoint compactions by model` from each day series' `checkpointCompactionsByModel` map (both landed), and the dashboard's day Usage view charts the per-model compaction count beside the per-role compaction pair. It has no per-model checkpoint chart, so an operator reading a 7/14/30/90-day window in the browser cannot see which exact selector's session rewrites their own checkpoints drove without switching to the CLI. Add the missing twin directly after the `Compactions by model` chart, reading the already-landed field.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: add `function chartCheckpointCompactionsByModel(data) { return stackChart(data, reportModelOrder(data), "checkpointCompactionsByModel", (n) => plural(n, "checkpoint compaction"), countAxis, true); }` directly after `chartCompactionsByModel` (the sibling chart this depends on), with a short comment naming it the browser twin of the report's `Checkpoint compactions by model` line and the per-model twin of `chartCheckpointCompactionsByRole`. Do not seed `reportModelOrder` with `checkpointCompactionsByModel`: `foldRunModelAttribution` writes that map and `runsByModel` for the same `run_start`-named model, the same reason the other model charts need no seed, and the report ranks the line from the map directly while the chart's legend and colors stay in `reportModelOrder`'s order. Keep the region backtick- and template-literal-free like its siblings.
- src/ui/gui/gui-client-report.ts: in the Usage render chain, directly after the `Compactions by model` term and before the `Deferred runs by reason` term, insert `(!d.role && seriesHasAny(d, "checkpointCompactionsByModel") ? block("Checkpoint compactions by model", chartCheckpointCompactionsByModel(d)) : "") +`, mirroring the report's order (the checkpoint line directly after the compaction line) and its zero-means-absent rule, so a window whose modelled compactions were all automatic renders no card and older payloads keep today's markup.
- test/gui-client-report.test.ts: add a chart case beside the `Compactions by model` chart case asserting the per-(day, model) titles and the shared `Runs by model` legend, plus the empty and zero-only gating; add a chain case beside the `Compactions by model` chain case asserting the new term sits after `Compactions by model` and before `Deferred runs by reason`, is team-only, and appears once.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given a series whose first day carries `runsByModel: { "acme/m1": 2, "acme/m2": 1 }` with `checkpointCompactionsByModel: { "acme/m1": 1 }` and whose second day carries `runsByModel: { "acme/m1": 1 }` with `checkpointCompactionsByModel: { "acme/m1": 2 }`, the chart renders these titles in order: `2026-09-01 · acme/m1: 1 checkpoint compaction`, `2026-09-02 · acme/m1: 2 checkpoint compactions`, with the same legend as `chartRunsByModel` on that series.
- A series with no `checkpointCompactionsByModel` key on any day renders no `Checkpoint compactions by model` card; a series whose only checkpoint map is `{ "acme/m1": 0 }` renders no segments and `seriesHasAny(d, "checkpointCompactionsByModel")` is false; a role-scoped `d.role` series renders no card even when the map is present.
- The Usage chain places the `Checkpoint compactions by model` term after `Compactions by model` and before `Deferred runs by reason`, exactly once, and every other chart term is unchanged.
- The existing gui-client-report tests pass with only the new chart and chain cases added.

**Do not.** Change the report's `Checkpoint compactions by model` line or its fold, the role compaction charts, the `run_end` writer, the pi parser or the checkpoint tool; add a flag, config key, event field, report line, endpoint or docs sentence; chart a zeroed map as if it were data; or touch src/report/, src/history/, src/events/, docs/, test/report*.test.ts, test/history*.test.ts, test/event-format.test.ts or any file the waiting entries name.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
