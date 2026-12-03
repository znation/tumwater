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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
