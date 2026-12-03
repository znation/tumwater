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

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard's Summary/By model tables name how much of each group's prompt tokens went out before its first edit in a `pre-edit` column, so an operator sees which role or model spends its input before writing instead of only how much of it was cached (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `run_end` feed prompt entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause) and the in-flight failure-digest `Prompt tokens by model` entry (src/failure/, test/failure-render.test.ts, docs/cli.md's `report` row); it reads the already-landed `run_end.preEditPromptTokens` that the `history <role> <n>` header's `pre-edit … tok` cell already reads, adds no report fold, failure digest, event field, dashboard Usage/Failures chart, endpoint, CLI flag, config key, status cell or doctor row, edits docs/cli.md's `history` row (a different row from the `logs` and `report` rows), and touches only src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts and docs/cli.md)

**Goal.** The summary tables whose rows group by role or by model already tally each group's input side — `prompt tok` and the `cached` share of it — and the single-run header prints `pre-edit 12.0k tok` and the failure digest prints `…% before first edit`. The summary groups have no pre-edit cut, so an operator cannot see which role or model spends most of its prompt before writing its first edit. Add a `pre-edit` column that names the share of the group's prompt tokens its runs reported spending before their first edit, between `prompt tok` and `cached`.

**Approach.**
- src/history/history-data.ts: add `preEditPromptTokens?: number` to `RunRow` beside `promptTokens`/`cacheReadTokens`, documented positive-only and zero-absent like those fields. In `runRowFromEnd`, compute `const preEditPromptTokens = Math.min(nonNegativeNumber(e.preEditPromptTokens, 0), promptTokens);` and spread it only when it is positive, so a run whose end carries no pre-edit reading or a torn negative/non-finite one keeps today's exact row, and a pre-edit reading above its prompt total is clamped rather than printing over 100%.
- src/history/history-data.ts: add `preEditPromptTokens?: number` to `HistorySummaryRow` beside `cacheReadTokens`, documented as the positive-only sum of the group's rows. In `tallyRows`, add `if (row.preEditPromptTokens !== undefined) t.preEditPromptTokens = (t.preEditPromptTokens ?? 0) + row.preEditPromptTokens;` with the sibling sums. `HistoryModelSummaryRow`'s `Omit<HistorySummaryRow, "role">` inherits the field, so the By model grouping needs no separate builder.
- src/history/history-render.ts, `renderSummaryTable`: add the column after `prompt` and before `cached` — `"pre-edit"` in the `Col` union, `baseCols` and `colLabel` (`pre-edit`). Its cell is `—` when `preEditPromptTokens` or `promptTokens` is undefined, else `${wholePercent(preEditPromptTokens, promptTokens)}%`, the same `wholePercent` share format the adjacent `cached` cell uses.
- src/ui/gui/gui-client-history.ts, `summaryTableHtml`: add `<th class='num'>Pre-edit</th>` between Prompt tok and Cached and, in each row, a cell after `promptTokens` and before `cacheReadTokens` that prints `—` when either field is absent and otherwise `Math.round((100 * Number(preEditPromptTokens)) / Number(promptTokens)) + "%"`, the existing Cached cell's pattern. Update the function's header comment that lists the columns in CLI order.
- test/history-data.test.ts: extend the prompt summary cases — `runRowFromEnd` carries a positive pre-edit reading, clamps one above the prompt total, and drops an absent/zero/negative/non-finite one; `summarizeRunRows` sums `preEditPromptTokens` per role and total with zero-absent keys, and `summarizeRunRowsByModel` carries the same field; `renderSummary` prints the header and values in the new position with `—` for a group that reported prompt tokens but no pre-edit reading.
- test/cli-history-result.test.ts: extend the summary table cases to assert the new `pre-edit` header between `prompt tok` and `cached`, the per-role and total percentages, the bugfix dash, and the `--json` rows' positive-only `preEditPromptTokens`.
- test/gui-client-history.test.ts: extend the Summary and By model table cases to assert the `Pre-edit` header order and the same cells the CLI prints.
- docs/cli.md: in the `history` row's `--summary` clause, after the `prompt tok` and `cached` sentence, state that a `pre-edit` column between `prompt tok` and `cached` names the share of the group's prompt tokens reported before its runs' first edit (`wholePercent(preEditPromptTokens, promptTokens)%`, clamped to never exceed 100%), a dash when a group had none, and that `--json` rows carry `preEditPromptTokens` only when positive; say the `--summary --by model` table has the same columns.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a summary over three `run_end`s — `feature` with `promptTokens: 12000, preEditPromptTokens: 3000`, `feature` with `promptTokens: 28000, preEditPromptTokens: 5000`, and `bugfix` with `promptTokens: 5000` and no pre-edit reading — the CLI header reads `prompt tok  pre-edit  cached` in that order, the feature row prints `20%`, the bugfix row prints `—`, and the total row prints `18%` (8000 of 45000, rounded).
- Given a run with `promptTokens: 5000, preEditPromptTokens: 9000`, its row is clamped to 5000 and every rendered share is `100%`; a run whose `preEditPromptTokens` is absent, `0`, negative or non-finite (`1e999`) contributes no key and prints the dash, never `0%`, `NaN` or `Infinity`.
- `tumwater history --summary --json` prints `preEditPromptTokens` on a role, model and total object only when it is positive (the feature object `8000`, the bugfix object without the key, the total `8000`), and the existing `promptTokens`, `cacheReadTokens` and other keys keep their current values.
- The dashboard's Summary and By model tables print the `Pre-edit` header between Prompt tok and Cached and the same percentages and dashes as the CLI, with every other column and value unchanged.
- Existing summary tests pass with only the new column expectations, cases and shifted column positions added.

**Do not.** Change the single-run trail header's `pre-edit … tok` cell, the failure digest, the day or `--since` report, the event writer or parser, any event field, status cell, doctor row, endpoint or CLI flag; add a new config key; or touch src/history/run-detail*.ts, src/failure/, src/report/, src/events/ or docs/cli.md's `logs` or `report` rows.

### `tumwater report` and `tumwater report --since` name the share of each role's prompt tokens it sent before its first edit in the `Prompt tokens by role` line, and the same per-model share in `Prompt tokens by model`, so the day or window report that already says whose prompts are cached also says whose input goes out before any edit (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the in-flight `history --summary` pre-edit entry (src/history/, src/ui/gui/gui-client-history.ts, its tests, docs/cli.md's `history` row); it reads the already-landed `run_end.preEditPromptTokens` that the failure digest's role and model sections and the history trail header already read, adds no event field, dashboard chart, history column, status cell, doctor row, CLI flag, config key or endpoint, edits docs/cli.md's `report` row, and touches only src/report/report-usage-types.ts, src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, src/report/report-since-data.ts, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts and docs/cli.md)

**Goal.** `tumwater report` and `tumwater report --since` print `Prompt tokens by role` (and the team-only `Prompt tokens by model`) with each group's prompt-token total and, when reported, the share of it served from cache. The failure digest and the single-run history header already name the share sent before the first edit, but the day and window reports do not, so an operator cannot see which role or model spends most of its prompt input before writing anything. Add that share to both prompt lines, in the same parenthetical as the cache share and in the same `% before first edit` wording the failure digest uses.

**Approach.**
- src/report/report-usage-types.ts: add `preEditPromptTokensByRole` beside `promptTokensByRole`/`cacheReadTokensByRole` and `preEditPromptTokensByModel` beside `promptTokensByModel`/`cacheReadTokensByModel` on `UsageFold`, documented as the positive-only sum of each group's `run_end.preEditPromptTokens`, never larger than that group's prompt total.
- src/report/report-usage-fold.ts: initialise both maps to `{}` in `zeroUsageFold`. Return `preEdit` from `promptCacheFor` as `Math.min(nonNegativeNumber(ev.preEditPromptTokens, 0), prompt)` beside `cacheRead`, so a torn or hand-edited reading is clamped to the prompt total and an absent, zero, negative or non-finite one becomes 0. In `foldRunUsage` and `foldRunModelAttribution`, when `preEdit > 0`, add it to the role/model map with the same `addTo` and zero-means-absent rule as the sibling prompt maps.
- src/report/report-types.ts: add optional `preEditPromptTokensByRole?: Record<string, number>` to `ReportDay` beside `cacheReadTokensByRole`, and optional `preEditPromptTokensByModel?: Record<string, number>` beside `cacheReadTokensByModel`; add the same two optional maps to `SinceReport` beside their prompt/cache twins. The model map stays team-only; the role map is carried by both team and role-scoped reports.
- src/report/report-data.ts: in `applyTeamDay`, `setMapIfNonempty(day, "preEditPromptTokensByRole", fold.preEditPromptTokensByRole)` and the model twin beside their sibling maps. In `applyRoleDay`, set the role map narrowed with `narrowToRole(fold.preEditPromptTokensByRole, bases)`; leave the model map out, like its siblings.
- src/report/report-since-data.ts: add both names to the `SinceReport` `Partial<Pick<…>>` union and emit each with `nonemptyObj<SinceReport>(…, scopedByRole(acc.…, bases))` beside its prompt/cache twins, so a role-scoped window narrows the role map and drops the model map.
- src/report/report-render.ts: give `promptTokensLine` a `preEdit` pair list between `cache` and `label` (`preEdit: [string, number][] = []`), build a `Map` from it, and build each cell's parenthetical from at most two parts — `${wholePercent(c, n)}% cached` when `c > 0`, `${wholePercent(p, n)}% before first edit` when `p > 0` — joined with ` · `; a cell with neither part keeps today's exact text. Skip prompt groups with a non-positive total exactly as today. At the day role call site pass `rankedBy(data.series, "preEditPromptTokensByRole")`; at the day model call site pass `rankedBy(data.series, "preEditPromptTokensByModel")` as the third argument and `"Prompt tokens by model"` as the fourth, keeping the existing positive-total gate and position.
- src/report/report-since-render.ts: pass `rankedRoleMap(data.preEditPromptTokensByRole ?? {})` to the role call and the model twin plus the label to the model call, the same two positions.
- test/report-usage-fold.test.ts: extend the prompt-fold cases — `preEditPromptTokensByRole`/`ByModel` sum only positive readings, a reading above the prompt total is clamped, and an absent/zero/negative/non-finite reading leaves no key.
- test/report-data.test.ts: extend the prompt-map cases to assert both pre-edit maps in the day and `--since` payloads, the role-scoped window narrowing the role map and omitting the model map, and a fixture with no pre-edit reading keeping its exact shape (no key, no empty map).
- test/report.test.ts: extend the `Prompt tokens by role` and `Prompt tokens by model` render cases (day and `--since`) to assert the new parenthetical position and wording, a role window with cache but no pre-edit reading keeping today's cell, and a clamped reading printing `100%`.
- docs/cli.md: in the `tumwater report` row, extend the `Prompt tokens by role` clause to say the parenthetical also names the share of those prompt tokens sent before the role's first edit (`N% before first edit`, after the cache share and separated by ` · `), read from `run_end.preEditPromptTokens` clamped to the prompt total, absent when no run reported either reading; extend the `Prompt tokens by model` clause the same way for the model twin. Name no dashboard change.

**Acceptance criteria.**
- Given a day series where `feature` reports prompt `7000` with `preEditPromptTokens: 2500` and cache `5600` on one day and prompt `5000` with `preEditPromptTokens: 500` and cache `4000` on the next, and `bugfix` reports prompt `5000` with neither reading, `tumwater report` prints `**Prompt tokens by role:** feature — 12.0k (80% cached · 25% before first edit) · bugfix — 5000`; `tumwater report --since` renders the same line for the same window.
- Given model series where `acme/m1` reports prompt `12000`, cache `9000` and `preEditPromptTokens: 3000`, and `acme/m2` reports prompt `5000` and `preEditPromptTokens: 5000` with no cache read, the team report prints `**Prompt tokens by model:** acme/m1 — 12.0k (75% cached · 25% before first edit) · acme/m2 — 5000 (100% before first edit)` in the same position after `Tokens by model`; a role-scoped report still prints no model line.
- A group whose prompt is `5000` and pre-edit reading `9000` prints `100% before first edit`, never a share above `100%`; a reading that is absent, `0`, negative or non-finite (`1e999`) contributes no key and prints no pre-edit part (the cell keeps today's text), never `0%`, `NaN` or `Infinity`.
- `tumwater report --json` and `tumwater report --since --json` carry `preEditPromptTokensByRole` (and, team-only, `preEditPromptTokensByModel`) only when positive, while the existing `promptTokensByRole`/`cacheReadTokensByRole` and model maps keep their names and values; a day or window with no pre-edit reading keeps its exact pre-feature JSON shape.
- Existing report, `--since`, `--role` and report-data tests pass with only the new pre-edit expectations and cases added.

**Do not.** Change the `Prompt tokens by role`/`Prompt tokens by model` line order, labels or cache-share format; the failure digest; the dashboard Usage charts or any GUI file; the history summary or trail header; the event writer or parser; any event field, status cell, doctor row, endpoint or CLI flag; or add a new config key.

### `tumwater logs` and the dashboard's activity rows name the share of each run's prompt tokens it sent before its first edit in the `run_end` line's prompt parenthetical, so the feed that already says how much of a run's input was cached also says how much went out before any edit (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `history --summary` pre-edit entry (src/history/, src/ui/gui/gui-client-history.ts, its tests, docs/cli.md's `history` row) and the in-flight `report` pre-edit entry (src/report/, its tests, docs/cli.md's `report` row); it reads the already-landed `run_end.preEditPromptTokens` that the history trail header's `pre-edit … tok` cell, the failure digest and the `history --summary`/`report` entries read, adds no event field, report fold, history column, dashboard chart, status cell, doctor row, CLI flag, config key or endpoint, edits docs/cli.md's `logs` clause (a different row from `history` and `report`), and touches only src/events/event-format-run.ts, test/event-format.test.ts and docs/cli.md)

**Goal.** The `run_end` line in `tumwater logs` and the dashboard's activity rows already appends ` · prompt 12.0k tok (75% cached)` when the run reported prompt tokens. The single-run history header prints `pre-edit 12.0k tok`, and the waiting summary and report entries add the pre-edit share there, but the live feed cannot show that a run spent its prompt before writing anything. Add the pre-edit share to the same parenthetical, in the trail header's `pre-edit` word, so a scanning operator sees both shares side by side.

**Approach.**
- src/events/event-format-run.ts, `runPromptSuffix`: beside `cached`, compute `const preEdit = Math.min(finiteNumber(e.preEditPromptTokens, 0), prompt);`, the same clamp `cached` uses. Build the parenthetical from at most two parts — `${wholePercent(cached, prompt)}% cached` when `cached > 0`, `${wholePercent(preEdit, prompt)}% pre-edit` when `preEdit > 0` — joined with ` · `, and append ` (${parts.join(" · ")})` only when at least one part exists. A run whose prompt total is absent, zero or negative still returns `""`; a run with a positive prompt but no positive share still renders exactly today's ` · prompt N tok`; an absent, zero, negative or non-finite `preEditPromptTokens` contributes no part.
- test/event-format.test.ts: extend "formatEvent renders run_end prompt suffix after usage" — the existing both-fields case gains `preEditPromptTokens: 3000` and asserts `(75% cached · 25% pre-edit)`; add a pre-edit-only case (`promptTokens: 5000, preEditPromptTokens: 1000`) asserting `prompt 5000 tok (20% pre-edit)`; add a clamp case (`promptTokens: 100, preEditPromptTokens: 500`) asserting `100% pre-edit`; assert a `preEditPromptTokens` that is absent, `0`, negative or non-finite (`1e999`) leaves the line identical to today's; extend "eventFeedItem carries the same prompt suffix" so the dashboard's message carries the same parenthetical.
- docs/cli.md: in the `tumwater logs` clause, after the existing ` (M% cached)` sentence, state that the parenthetical also names the share of the prompt tokens sent before the run's first edit (`M% pre-edit`, after the cache share and separated by ` · `), read from `run_end.preEditPromptTokens` clamped to the prompt total, and that a run with neither share positive keeps today's exact ` · prompt N tok` text.

**Files touched.** src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `run: 7, result: "changed", summary: "add usage", tokens: 18400, costUsd: 0.37, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000, compactions: 2, checkpointCompactions: 1`, `formatEvent` ends `run #7 merged — add usage · 18.4k tok · $0.37 · prompt 12.0k tok (75% cached · 25% pre-edit) · compactions 2 (1 checkpoint-driven)`.
- Given a run with `promptTokens: 5000, preEditPromptTokens: 1000` and no cache read, the line ends `· prompt 5000 tok (20% pre-edit)`; given `promptTokens: 100, preEditPromptTokens: 500`, it ends `(100% pre-edit)`, never a share above `100%`.
- A run with `promptTokens: 5000` and no pre-edit reading, or one whose `preEditPromptTokens` is `0`, negative or non-finite (`1e999`), keeps today's exact ` · prompt 5000 tok` / `(75% cached)` text; a run with no positive prompt keeps no suffix at all.
- The dashboard's activity row for the same event (`eventFeedItem(...).message`) carries the identical parenthetical, since both surfaces render one message.
- Existing `run_end` usage, compaction and feed tests pass with only the new pre-edit expectations and cases added.

**Do not.** Change the cache-share wording or order (cache stays first), the usage or compaction suffixes, the `history` trail header or summary, the failure digest, the day or `--since` report, the event writer or parser, any event field, dashboard chart, status cell, doctor row, endpoint or CLI flag; or add a new config key.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
