# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### The dashboard team view's `Runs today` tile names the day's pre-edit prompt share beside its cache-read share, so the default view an operator watches for token burn shows how much of the prompt went out before the first edit the report's `**Totals:**` line already names (planned 2026-12-03 by the plan role; independent of the waiting `tumwater-team status` backlog fragment (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md, docs/invariants.md), the waiting `tumwater report --since` comparison entry (src/report/report-since-render.ts, test/report-scope.test.ts, docs/cli.md's `report` row) and the waiting `tumwater history` Usage-cell entry (src/events/event-format-fragments.ts, src/history/history-data.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/role-view.test.ts, docs/cli.md's `history`/`role` rows): none names src/ui/gui/gui-client-team.ts or test/gui-client-team.test.ts; it reads the already-landed `ReportTotals.preEditPromptTokens` that the tile's `/api/report?days=1` totals already carry, adds no report fold, `ReportTotals` field, `/api/report` or `/api/status` change, payload key, endpoint, event field, CLI flag, config key, status cell or doctor row, changes no other tile or view, and touches only src/ui/gui/gui-client-team.ts and test/gui-client-team.test.ts)

**Goal.** The team view's `Runs today` tile prints `1500 output tokens · 12.0k prompt tokens (75% cached) · $0.75`, and `/api/report?days=1`'s totals now also carry `preEditPromptTokens`. The report's `**Totals:**` line and the Usage view's pre-edit charts name that share, but the tile an operator watches by default stops at the cache slice. Add the pre-edit share to the same prompt parenthetical, in the cache-then-pre-edit order the report and the event feed use.

**Approach.**
- src/ui/gui/gui-client-team.ts, inside the existing `// stats:start` … `// stats:end` region beside `statTile`: add a module-private `promptShareParenthetical(t)` that returns `""` when `t.promptTokens` is absent or zero, else builds a `shares` list in cache-then-pre-edit order — push `${Math.min(100, Math.round((100 * t.cacheReadTokens) / t.promptTokens))}% cached` only when `t.cacheReadTokens > 0`, then `${Math.min(100, Math.round((100 * t.preEditPromptTokens) / t.promptTokens))}% pre-edit` only when `t.preEditPromptTokens > 0` — and returns `shares.length ? " (" + shares.join(" · ") + ")" : ""`.
- src/ui/gui/gui-client-team.ts, `renderStats`'s `Runs today` tile `sub`: replace the inline cache-only parenthetical with `promptShareParenthetical(t)` after the `prompt tokens` text, keeping `fmtTokens(t.tokensOut) + " output tokens"`, the `prompt tokens` cell and the ` · $cost` suffix in their current order and text. A day with no prompt reading, or with a prompt reading but neither share, keeps today's exact string.
- src/ui/gui/gui-client-team.ts: extend the module doc comment's today's-progress clause to name the tile's prompt tokens with their cache-read and pre-edit shares.
- test/gui-client-team.test.ts: extend the `statsScope` fixtures beside the existing `Runs today` tile cases — add `preEditPromptTokens` to the cache-carrying fixture and assert the new parenthetical; add a pre-edit-only case, a pre-edit-above-prompt case and a cache-only case whose text stays as it is today; keep the prompt-free and no-share cases on fixtures without a pre-edit reading.

**Files touched.** src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts.

**Acceptance criteria.**
- Given `/api/report?days=1` totals with `tokensOut: 1500`, `promptTokens: 12000`, `cacheReadTokens: 9000`, `preEditPromptTokens: 3000` and `costUsd: 0.75`, the team view's `Runs today` sub-line reads `1500 output tokens · 12.0k prompt tokens (75% cached · 25% pre-edit) · $0.75`.
- With only `promptTokens: 12000` and `preEditPromptTokens: 3000` positive, it reads `1500 output tokens · 12.0k prompt tokens (25% pre-edit) · $0.75`; a pre-edit reading above the prompt total reads `100% pre-edit`, never a share above 100%.
- With only `cacheReadTokens: 9000` positive it keeps today's exact `(75% cached)` form, with neither share positive it keeps today's bare `12.0k prompt tokens`, and with no prompt reading it keeps exactly `1500 output tokens · $0.75`.
- The `In flight`, `Merged today`, `Backlog` and every other team-view tile, the Usage view's summary tiles and charts, and the report's CLI lines keep their current text.
- `renderStats` still only writes through `paintPanel("stats", …)` and reads no new endpoint or payload key.

**Do not.** Add a prompt share to any other tile or view, a helper export, a `ReportTotals`/`ReportDay` field, report fold, `/api/report` or `/api/status` change, event field, CLI flag, config key, endpoint, status cell or doctor row; change `src/ui/gui/gui-client-report.ts` or its charts; or touch docs, src/report/, src/status/, src/history/, src/events/, src/team-cli.ts or test files other than test/gui-client-team.test.ts.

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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
