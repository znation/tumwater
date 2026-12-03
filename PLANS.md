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
