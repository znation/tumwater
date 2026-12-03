# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater report` and `tumwater report --since` name the window's prompt tokens and the share served from cache in the `**Totals:**` line, so the headline an operator watches for token burn shows the input side instead of only output tokens (planned 2026-12-03 by the plan role; independent of the waiting dashboard pre-edit prompt-chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); it reads the already-landed `ReportDay.promptTokensByRole`/`cacheReadTokensByRole` and `UsageFold.promptTokensByRole`/`cacheReadTokensByRole` maps that the `Prompt tokens by role` lines already read, adds no event field, dashboard chart or tile, history column, status cell, doctor row, CLI flag, config key or endpoint, and touches only src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, test/report.test.ts, test/report-scope.test.ts and docs/cli.md's `report` row)

**Goal.** The day report's `**Totals:**` line names output tokens, runs, commits and cost, and the `--since` report prints the same line. The report already tallies each role's prompt tokens and cache reads in `Prompt tokens by role` and `Prompt tokens by model`, but the headline total omits them, so an operator watching token burn sees only the smaller output side. Add one `N prompt tokens (M% cached)` cell to the `Totals` line, from the same `run_end` readings the per-role lines use, so the day and `--since` reports state the window's input side in one number.

**Approach.**
- src/report/report-types.ts: add optional `promptTokens?: number` and `cacheReadTokens?: number` to `ReportTotals`, documented as the sum of the window's positive `run_end.promptTokens` readings (the same events as `promptTokensByRole`/`promptTokensByModel`) and the cache-read share of them, zero meaning absent so a window with no prompt reading keeps today's exact JSON shape; the cache reading is clamped to the prompt total.
- src/report/report-data.ts: in `foldRunAndCommitCounts`, add each day's `promptTokensByRole` values into `acc.totals.promptTokens` and its `cacheReadTokensByRole` values into `acc.totals.cacheReadTokens` with `?? 0`, writing each key only when a positive value was added (so `collectReport`'s `...totals` spread keeps the fields absent at zero, like `notionalCostUsd`). Do not change `fillDayFromFold` or the per-role maps.
- src/report/report-since-data.ts: in `sinceScopedTotals`, compute the prompt and cache totals from `acc.promptTokensByRole`/`acc.cacheReadTokensByRole` — `roleSum(..., bases)` in the role-scoped arm, and the whole map's sum in the team arm — and spread `promptTokens` (and `cacheReadTokens` when positive, clamped to it) into both returned `ReportTotals` objects only when the prompt total is positive. Leave `priorTotals` alone: the prior-window comparison line keeps naming only tokens/runs/commits/cost.
- src/report/report-render.ts: in `totalsLine`, after the output-token cell and before the run count, append a ` · <compactTokens(prompt)> prompt tokens` cell, followed by ` (<wholePercent(min(cache, prompt), prompt)>% cached)` only when the cache total is positive, and only when `t.promptTokens` is positive; a zero or absent prompt total renders the exact line it renders today.
- test/report.test.ts: add a day-report case whose days carry `promptTokensByRole: { feature: 12000 }` and `cacheReadTokensByRole: { feature: 9000 }` and whose totals carry `promptTokens: 12000, cacheReadTokens: 9000`, asserting the exact `**Totals:**` line; add a prompt-only case (cache absent) asserting the bare `prompt tokens` cell; add a `--since` case (`renderSinceReportMarkdown` with a `SinceReport` whose totals carry the same pair) asserting the same cell; assert a `totals` with no prompt pair keeps today's exact line; assert `--json`'s `totals` carries `promptTokens`/`cacheReadTokens` only when positive.
- test/report-scope.test.ts: extend a role-scoped report case with out-of-scope `promptTokensByRole`/`cacheReadTokensByRole` entries, asserting the scoped `Totals` cell sums only the listed roles' prompt and cache readings.
- docs/cli.md: in the `tumwater report` description, after the `totals include merge runs — reviewer + conflict resolution)` clause, state that the `**Totals:**` line also names the window's prompt tokens and their cache-read share as `120.0k prompt tokens (80% cached)` between the output-token cell and the run count, read from `run_end.promptTokens`/`cacheReadTokens` (clamped to 100% of the prompt total), omitted when no run reported a prompt, and that `--json`'s `totals` carries `promptTokens`/`cacheReadTokens` only when positive.

**Files touched.** src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, test/report.test.ts, test/report-scope.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a day report whose `tokensOut` is `1500`, `runs` `5`, `commits` `1`, `costUsd` `0.75`, and whose days' `promptTokensByRole` sum to `12000` with `cacheReadTokensByRole` summing to `9000`, the line reads `**Totals:** 1500 output tokens · 12.0k prompt tokens (75% cached) · 5 runs · 1 commits · $0.75`.
- Given the same window with no cache-read reading, the line reads `**Totals:** 1500 output tokens · 12.0k prompt tokens · 5 runs · 1 commits · $0.75`; given no positive prompt reading, the line is byte-identical to today's `**Totals:** … output tokens · … runs …`.
- Given a role-scoped report for `feature` whose `feature` readings are prompt `7000` and cache `5600` while an out-of-scope `bugfix` day carries prompt `5000` and cache `4000`, the `Totals` cell reads `7000 prompt tokens (80% cached)` — only the scoped role's readings, never the excluded role's.
- `tumwater report --since` with the same events prints the same prompt cell on its `Totals` line, and `tumwater report --json` / `tumwater report --since --json` carry `totals.promptTokens` and `totals.cacheReadTokens` only when positive; a day or window with no prompt reading carries neither key and keeps its exact pre-feature JSON shape.
- Existing report, `--since` and role-scope tests pass with only the new prompt-cell expectations and cases added.

**Do not.** Change the `Prompt tokens by role`/`Prompt tokens by model` lines or their parentheticals, the per-day token charts, the prior-window comparison line, the failure digest, the dashboard (its Usage tiles and charts stay as they are), the event writer or parser, or add a CLI flag, config key, endpoint, status cell or doctor row.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
