# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### The dashboard day Usage view's `Prompt tokens` stat tile names the window's pre-edit prompt share beside its cache-read share, so the summary an operator watches for token burn shows how much of the window's prompt went out before the runs' first edit that the pre-edit charts below it and the report's `**Totals:**` line already name (planned 2026-12-03 by the plan role; independent of the waiting `tumwater-team status` backlog fragment (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md, docs/invariants.md) and the in-flight `Runs today` pre-edit entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts): neither names src/ui/gui/gui-client-report.ts or test/gui-report.test.ts; it reads the already-landed `ReportDay.preEditPromptTokensByRole` that `collectReport` and its role-scoped twin already put in `/api/report`, adds no report fold, `ReportTotals` field, `/api/report` or `/api/status` change, payload key, event field, CLI flag, config key, endpoint, status cell or doctor row, changes no chart or other tile, and touches only src/ui/gui/gui-client-report.ts and test/gui-report.test.ts)

**Goal.** The Usage view's `Prompt tokens` tile shows the window's prompt total with `≈ 2143 a day · 60% cached`, and the `Pre-edit prompt tokens by role`/`by model` charts below it name the window's pre-edit input. The tile has no pre-edit cut, so an operator reading the summary row sees only the cached slice. Add the window's pre-edit share to the same sub-line, after the cache share, in the cache-then-pre-edit order the report, history cell and event feed use.

**Approach.**
- src/ui/gui/gui-client-report.ts, `reportSummary`: beside `let prompt = 0, cache = 0;` add `preEdit = 0`; in the `data.series` loop sum each day's `preEditPromptTokensByRole` values into it (a missing map or value is zero), and after `cache = Math.min(cache, prompt);` add `preEdit = Math.min(preEdit, prompt);`. Extend the loop's comment to name the three maps and both clamps.
- src/ui/gui/gui-client-report.ts, `reportSummary`'s `Prompt tokens` tile: replace the inline cache-only `extra` with a `shares` list — `${Math.min(100, Math.round((100 * cache) / prompt))}% cached` pushed only when `prompt > 0 && cache > 0`, then `${Math.min(100, Math.round((100 * preEdit) / prompt))}% pre-edit` pushed only when `prompt > 0 && preEdit > 0` — joined with ` · `, and pass `shares.length ? " · " + shares.join(" · ") : undefined`. Keep the tile's label, icon, value, per-day average and position between `Output tokens` and `Spent` unchanged, so a window with no positive share renders today's exact sub-line.
- test/gui-report.test.ts, the existing test "the Usage Prompt tokens tile sums the series' prompt/cache maps and clamps the cache share": add `preEditPromptTokensByRole` to the team and role-scoped fixtures and assert the new sub-lines; add a pre-edit-only case (prompt and pre-edit positive, no cache) and a pre-edit-above-prompt case; keep the empty, cache-clamp and prompt-free fixtures without a pre-edit reading so their assertions stay byte-identical, and extend the `empty` assertion to also reject `% pre-edit`.

**Files touched.** src/ui/gui/gui-client-report.ts, test/gui-report.test.ts.

**Acceptance criteria.**
- Given a team window whose single day carries `promptTokensByRole: { feature: 12000, qa: 3000 }`, `cacheReadTokensByRole: { feature: 9000 }` and `preEditPromptTokensByRole: { feature: 3000 }`, the `Prompt tokens` tile shows value `15000` and sub `≈ 2143 a day · 60% cached · 20% pre-edit`, between `Output tokens` and `Spent`, with the grid carrying `class='stats seven'`.
- Given a role-scoped (`feature`) window whose narrowed day carries `{ feature: 12000 }`, `{ feature: 9000 }` and `{ feature: 3000 }`, the tile shows `12000` and `≈ 1714 a day · 75% cached · 25% pre-edit`, with the grid carrying `class='stats five'`.
- With only prompt and pre-edit positive (`12000`/`3000`) the tile shows `≈ 1714 a day · 25% pre-edit` and no `% cached`; a pre-edit reading above the prompt total shows `100% pre-edit`, never a share above 100%.
- With only cache positive the tile keeps today's exact `≈ … a day · N% cached` form; with neither share positive it keeps `≈ … a day`; with no prompt maps it keeps `≈ 0 a day` and carries no share.
- Every other Usage summary tile, the pre-edit role and model charts, and every report line keep their current text.

**Do not.** Change any chart or their render-chain gates, another tile or the stats-grid class, a `ReportDay`/`ReportTotals` field, report fold, `/api/report`, payload key, event field, CLI flag, config key, endpoint, status cell, doctor row or docs; or touch any test file other than test/gui-report.test.ts.

### The status prompt cell's pre-edit share, part 1/2: `RunnerState` persists each role's last completed run's pre-edit prompt tokens beside its prompt and cache-read totals, so the status surfaces can name how much of that prompt went out before the first edit without re-deriving it from the event log (planned 2026-12-03 by the plan role; part 1/2 of the `tumwater status` pre-edit prompt-share series, independent of the in-flight `Runs today` tile entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts) and the waiting Usage-tile entry (src/ui/gui/gui-client-report.ts, test/gui-report.test.ts), and of part 2/2 (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-model.test.ts, test/status-render.test.ts, test/status-payload.test.ts, docs/cli.md's `status` row): this part touches only src/runner/, src/run/run-usage.ts, test/run-usage.test.ts and test/runner-state.test.ts, reads the already-landed `PiRunResult.preEditPromptTokens` and `RunUsage.preEditPromptTokens`, and adds no status cell, payload key, event field, report line, CLI flag, config key, endpoint, doctor row or doc change)

**Goal.** `RunUsage` already folds each run's pre-edit prefix (authoring runs only, frozen at the first edit) and `run_end` carries it, but only `promptTokens` and `cacheReadTokens` are copied onto the persisted `RunnerState`. The status table, `status --json` and the dashboard role drawer read those persisted fields, so the pre-edit share is unavailable to them without scanning the event log. Persist the third counter with the same per-run semantics the other two have.

**Approach.**
- src/runner/runner-state-types.ts: beside `cacheReadTokens`, add `preEditPromptTokens?: number` with a doc comment naming it as the pre-edit twin for the same per-run window, positive-only and never above `promptTokens` in the surfaces that divide them.
- src/run/run-usage.ts, `foldPromptTokens`: take the runner state as a parameter (update the `fold` call) and, inside the existing `if (authoring) { if (!this.editSeen) … }` branch, add this run's `preEditPromptTokens` to `s.preEditPromptTokens` through the existing `counter` helper, so the persisted field freezes and skips review/merge runs exactly as the in-memory counter does. Do not change `foldLifetimeTotals`' prompt/cache lines.
- src/runner/runner-state.ts: add `preEditPromptTokens: 0` to `freshRunnerState` and zero it in `zeroCounters` beside the prompt/cache counters.
- src/runner/runner-state-load.ts: heal it with `healOptionalNumber(s, "preEditPromptTokens")` beside the prompt/cache pair, and extend the surrounding comment so the list of healed fields still reads true.
- test/run-usage.test.ts: extend the existing `fold persists prompt/cache-read totals on the state` test to fold an editing authoring run and a later authoring run with a pre-edit reading, asserting the persisted freeze; extend the review-run case to assert a non-authoring fold leaves the persisted pre-edit counter alone.
- test/runner-state.test.ts: extend the `zeroCounters clears prompt/cache-read counters` and corrupt-load tests with a populated, then corrupt (`"lots"`, `-5`), `preEditPromptTokens`, and assert a valid positive value survives a save/load round trip.

**Files touched.** src/runner/runner-state-types.ts, src/run/run-usage.ts, src/runner/runner-state.ts, src/runner/runner-state-load.ts, test/run-usage.test.ts, test/runner-state.test.ts.

**Acceptance criteria.**
- Folding an authoring run with `preEditPromptTokens: 100` and no first edit, then an authoring run with `preEditPromptTokens: 200` and `firstEditTurn: 2`, leaves the runner state's `preEditPromptTokens` at `300`; a third authoring run with `preEditPromptTokens: 50` after that edit leaves it at `300`.
- Folding the same run with `authoring = false` adds nothing to the runner state's `preEditPromptTokens`, while the same fold still adds its `promptTokens` and `cacheReadTokens` exactly as today.
- `freshRunnerState` carries `preEditPromptTokens: 0`; `zeroCounters` turns a populated `preEditPromptTokens` into `0` alongside the prompt/cache counters.
- A persisted state with `preEditPromptTokens: "lots"` or `-5` loads as `0`, a persisted `1234` loads as `1234`, and `promptTokens`/`cacheReadTokens` heal and round-trip exactly as they do today.

**Do not.** Change how `promptTokens`/`cacheReadTokens` fold, reset or heal; add a status cell, payload key, event field, report or history line, CLI flag, config key, endpoint, doctor row or doc change; or touch src/ui/, src/report/, src/history/, src/events/, src/team-cli.ts or test files other than test/run-usage.test.ts and test/runner-state.test.ts.

### The status prompt cell's pre-edit share, part 2/2: `tumwater status` and `status --json` name each role's pre-edit prompt share beside its cache-read share in the `prompt` cell and `promptLabel`, so the resting team table and the dashboard role drawer show how much of a role's last completed run's prompt went out before its first edit (planned 2026-12-03 by the plan role; "requires part 1/2 landed"; the `RunnerState.preEditPromptTokens` field this entry reads; part 2/2 of the `tumwater status` pre-edit prompt-share series, independent of the in-flight `Runs today` tile entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts) and the waiting Usage-tile entry (src/ui/gui/gui-client-report.ts, test/gui-report.test.ts): neither names src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts or their tests, and this entry edits docs/cli.md's `status` row, which neither names; it reads the already-landed `promptTokens`/`cacheReadTokens`/`preEditPromptTokens` on `RunnerState` and adds no runner-state or event field, report or history line, CLI flag, config key, endpoint, status alert, doctor row, chart or new table column; touches src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-model.test.ts, test/status-render.test.ts, test/status-payload.test.ts and docs/cli.md's `status` row)

**Goal.** The status table's `prompt` cell prints e.g. `46.5k (67% cached)`, and `status --json`'s `promptLabel` ships that same text to the dashboard drawer. The report, history cells, event feed and team views already name the pre-edit share; the resting team table and its JSON twin stop at the cached slice, even though part 1/2 now persists the reading they need. Add the pre-edit share to the same parenthetical, in cache-then-pre-edit order.

**Approach.**
- src/ui/status-model.ts, `promptCell`: take `preEdit` beside `prompt`/`cache`, keep `-` for a non-positive prompt, and build a `shares` list — `${wholePercent(Math.min(cache, prompt), prompt)}% cached` when `cache > 0`, then `${wholePercent(Math.min(preEdit, prompt), prompt)}% pre-edit` when `preEdit > 0` — joined with ` · ` inside one ` (…)`; return `compactTokens(prompt)` alone when the list is empty. Update the doc comment.
- src/ui/status-model.ts, `displayTokenMetrics`: return `preEdit` beside `prompt`/`cacheRead`, `0` while a run is in flight exactly like `cacheRead`, else `s.preEditPromptTokens ?? 0`; extend the comment's per-run-window list. Pass it through `roleRowCells`' return object.
- src/ui/status-render.ts: add `preEdit` to `StatusRowMetric.m`, carry it from `cells.preEdit` in `statusRoleRows`, pass it to `promptCell`, and sum it beside prompt/cache in `statusTotalsRow`'s `prompt` call so the totals row pools the share.
- src/ui/status-payload.ts, `roleTallyFields`: take `preEdit` beside `prompt`/`cacheRead`, ship `preEdit` unconditionally beside them, pass it into `promptCell` for `promptLabel`, and extend the comments that describe the fields and the label; destructure `preEdit` from `roleRowCells` in `roleRows`.
- test/status-model.test.ts: extend `roleRowCells reports prompt/cacheRead for idle roles but 0 while a run is in flight` with a populated `preEditPromptTokens` off a `RunnerState` and a stale running one, asserting `preEdit` mirrors prompt's idle/in-flight rule.
- test/status-render.test.ts: extend `prompt cell: - when no completed run reported a prompt; 46.5k (67% cached); clamped; totals row sums` with a pre-edit reading and a row with no shares, and add a pre-edit-only/pre-edit-above-prompt case; keep the in-flight test asserting `-`.
- test/status-payload.test.ts: extend the prompt-fields test so the row carries `preEdit` and the exact `promptLabel` text, and a prompt-free role still carries neither.
- docs/cli.md, the `status` row: extend the prompt-column clause to name the cache-then-pre-edit parenthetical, the raw `preEdit` field on role rows, and `promptLabel` holding that cell's exact text.

**Files touched.** src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-model.test.ts, test/status-render.test.ts, test/status-payload.test.ts, docs/cli.md's `status` row.

**Acceptance criteria.**
- Given an idle role whose `RunnerState` carries `promptTokens: 46500`, `cacheReadTokens: 31000` and `preEditPromptTokens: 12000`, `tumwater status`'s `prompt` cell reads `46.5k (67% cached · 26% pre-edit)`, and the totals row pools the shown roles' prompt, cache and pre-edit sums the same way.
- With only prompt and pre-edit positive (`46500`/`12000`) the cell reads `46.5k (26% pre-edit)` and no `% cached`; a pre-edit reading above the prompt total reads `100% pre-edit`, never a share above 100%.
- With only cache positive the cell keeps today's exact `46.5k (67% cached)`; with neither share positive it keeps `46.5k`; with no completed prompt, including while a run is in flight, it keeps `-`.
- `status --json`'s role row and `/api/status`'s matching row carry `preEdit` beside `prompt`/`cacheRead` for the same last completed run (0 while in flight), and `promptLabel` holds the cell's exact text only when the prompt total is positive.
- The dashboard role drawer's `Prompt, last run` row shows that same `promptLabel` text; `output`, `peak ctx`, `cost`, `today`, and every other status column, alert and the `--json` keys not named here keep their current values.

**Do not.** Change the column order or headers, a runner-state or event field, a report or history line, the event feed, `tumwater-team` views, a chart, another payload key, a CLI flag, config key, endpoint, status alert or doctor row; edit docs outside the `status` row; or touch src/runner/, src/run/, src/report/, src/history/, src/events/, src/team-cli.ts, src/ui/gui/ or test files other than test/status-model.test.ts, test/status-render.test.ts and test/status-payload.test.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
