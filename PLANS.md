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

### `tumwater report` and `tumwater report --since` tally each start model's prompt tokens and their cache-read share as `Prompt tokens by model`, the model twin of the existing `Prompt tokens by role` line, so a mixed-provider team sees which selector's prompts are cached instead of only its output tokens and spend (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `run_end` feed entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause) and the in-flight dashboard checkpoint chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); it reads the already-landed `run_end.promptTokens`/`run_end.cacheReadTokens` and the landed `run_start` model pairing that `tokensByModel` uses, adds no dashboard chart, event field, history column, status cell, doctor row, CLI flag, config key or endpoint, edits docs/cli.md's `report` row (a different clause from the `logs` entry's prose), and touches only the report files, their tests and docs/cli.md)

**Goal.** `tumwater report` prints `Prompt tokens by role` today but has no per-model prompt line, so a mixed-provider team can see which selector burned output tokens (`Tokens by model`), what it cost (`Cost by model`), and how often its session compacted, but not which selector's prompt is cached. Add `Prompt tokens by model` directly after `Tokens by model`, carrying the same cache-share parenthetical in the same format as the role line, to both the day report and `--since` (and their `--json` payloads). A window with no modelled prompt tokens prints exactly today's report.

**Approach.**
- src/report/report-usage-types.ts: add `promptTokensByModel: Record<string, number>` and `cacheReadTokensByModel: Record<string, number>` to `UsageFold` beside `tokensByModel`, documented as the model twin of `promptTokensByRole`/`cacheReadTokensByRole`: each run's prompt/cache tokens attributed to the model its `run_start` named, team-only, zero-means-absent, cache never larger than prompt.
- src/report/report-usage-fold.ts: seed both maps in `zeroUsageFold` beside `tokensByModel`. Extract the existing `foldRunUsage` prompt/cache computation (the `nonNegativeNumber` finite guard and `Math.min` clamp) into a small module-private helper returning `{ prompt, cacheRead }`, and call it from both `foldRunUsage` and `foldRunModelAttribution` so the two attributions cannot drift. In `foldRunModelAttribution`, inside the existing `runModels !== undefined` / `model !== null` branch, add the prompt and cache figures to the model maps when each is positive.
- src/report/report-types.ts: add optional `promptTokensByModel?: Record<string, number>` and `cacheReadTokensByModel?: Record<string, number>` to `ReportDay`'s model block (documented team-only, absent when empty) and to `SinceReport`'s model block (same optional shape, so hand-built fixtures and pre-feature JSON keep their exact shape).
- src/report/report-data.ts: in `applyTeamDay`, `setMapIfNonempty` both maps beside the `tokensByModel` line, so a prompt-less or model-less day omits them.
- src/report/report-since-data.ts: add both keys to `sinceRoleMaps`'s `Partial<Pick<SinceReport, …>>` list and return them through `nonemptyObj<SinceReport>(..., scopedByRole(acc.…, bases))`, the same team-only/absent-when-empty rule `promptTokensByRole` and `cacheReadTokensByRole` use.
- src/report/report-render.ts: give `promptTokensLine` an optional third `label` argument defaulting to `"Prompt tokens by role"` and render `**${label}:**` (existing calls unchanged). In `pushReportProviderLines`' team-only block, directly after the `Tokens by model` line, rank the two new day maps with `rankedBy` and push `promptTokensLine(prompt, cache, "Prompt tokens by model")` only when some prompt value is positive, so a prompt-less model window stays silent like its model siblings.
- src/report/report-since-render.ts: in `pushSinceProviderModelLines`' team-only block, after `Tokens by model`, apply the same presence gate to `rankedRoleMap(data.promptTokensByModel ?? {})` / `rankedRoleMap(data.cacheReadTokensByModel ?? {})` and push the same labelled line.
- docs/cli.md: in the `report` row's prose, add a `Prompt tokens by model` clause directly after its `Tokens by model` clause, naming the cache-share parenthetical, team-only scope and zero-means-absent rule.

**Files touched.** src/report/report-usage-types.ts, src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts, test/report-scope.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a day whose modelled runs reported `acme/m1` with `promptTokens: 12000`, `cacheReadTokens: 9000` and `acme/m2` with `promptTokens: 5000` and no cache read, `tumwater report` prints `**Prompt tokens by model:** acme/m1 — 12.0k (75% cached) · acme/m2 — 5000`, directly after `**Tokens by model:**` and before `**Cost by model:**`; the same selectors rank by prompt total descending, selector ascending on a tie.
- The `--since` report prints the same line from its window totals in the same position, and both `report --json` and `report --since --json` carry `promptTokensByModel`/`cacheReadTokensByModel` with the same values.
- Given modelled runs that reported no prompt tokens, or a window with no modelled start, the day report and `--since` print no `Prompt tokens by model` line at all (not `-`), and their JSON omits both keys, so an older log's report and JSON keep today's exact shape.
- A role-scoped report (`--role feature`) prints no `Prompt tokens by model` line and its JSON carries neither key, because a model is not a role.
- Given an event with `promptTokens: 100` and `cacheReadTokens: 500`, the line prints `(100% cached)` — the share is clamped to the prompt total, never above 100% — and an event with zero/absent cache reads prints the bare token total with no parenthetical.
- The new fold maps are seeded empty by `zeroUsageFold`, so folding an event with no model start, no prompt tokens, or the same run through `foldRunModelAttribution` leaves both maps empty.

**Do not.** Add or change a dashboard chart, endpoint, event field, history column, status cell, doctor row, CLI flag or config key; change the `run_end` writer, the pi parser, `foldRunUsage`'s role maps, the `Prompt tokens by role` line or its `-` fallback, the model `Runs`/`Tokens`/`Cost`/`Estimated`/`Compactions` lines, or the report totals; touch src/ui/, src/events/, src/history/, src/status/, src/doctor/, test/gui-client-*.test.ts or any file the waiting entries name.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
