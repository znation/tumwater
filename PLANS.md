# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### The dashboard's day Usage view names the window's prompt tokens and their cache-read share in a `Prompt tokens` stat tile beside `Output tokens`, so the summary an operator watches for token burn shows the input side the report's `Prompt tokens by role` lines already carry (planned 2026-12-03 by the plan role; independent of the in-flight `tumwater report` `**Totals:**` entry (src/report/, test/report*.test.ts, docs/cli.md's `report` row), which adds no dashboard change; it reads the already-landed `ReportDay.promptTokensByRole`/`cacheReadTokensByRole` maps `/api/report` already serves and sums them from `data.series`, adds no report fold, `ReportTotals` field, server change, event field, CLI flag, config key, endpoint, status cell or doctor row, and touches only src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts and test/gui-report.test.ts)

**Goal.** The day Usage view's stat grid names the window's commits, runs, output tokens and spend, but not the prompt tokens those runs sent. The per-role and per-model `Prompt tokens by role` charts below it carry the input side, and the report's `Prompt tokens by role` lines already state it, but the summary row does not — so an operator watching token burn reads only the output half. Add one `Prompt tokens` tile after `Output tokens`, from the same `promptTokensByRole`/`cacheReadTokensByRole` maps `/api/report` already serves.

**Approach.**
- src/ui/gui/gui-client-report.ts: in `reportSummary`, sum the `data.series` days' `promptTokensByRole` values into a `prompt` total and their `cacheReadTokensByRole` values into a `cache` total (`cache` clamped to `prompt`); treat a missing map or value as zero. Add `tile("Prompt tokens", "bars", fmtTokens(prompt), perDay(prompt, (v) => fmtTokens(Math.round(v))), prompt > 0 && cache > 0 ? " · " + Math.min(100, Math.round((100 * cache) / prompt)) + "% cached" : undefined)` directly after the `Output tokens` tile and before `Spent`. The tile always renders (value `0` when no run reported a prompt), like `Output tokens`, so the grid keeps its shape. In the Usage render chain, change the stats-grid class from `(d.role ? "" : " six")` to `(d.role ? " five" : " seven")`, since the role-scoped grid drops the two backlog tiles and now holds five tiles.
- src/ui/gui/gui-styles.ts: add `.stats.five` and `.stats.seven` beside `.stats.six` (`repeat(5)`/`repeat(7)`), and in the `max-width: 1180px` block give `.stats.five` three columns and `.stats.seven` four, and in the `max-width: 680px` block give both two — the same ladder `.stats.six` follows.
- test/gui-report.test.ts: add a Usage render test (the `fetchReport` seam with `reportFormatStubs`) whose team window carries a day with `promptTokensByRole: { feature: 12000, qa: 3000 }` and `cacheReadTokensByRole: { feature: 9000 }`, asserting the grid is `class='stats seven'` and the `Prompt tokens` tile's value `15000` and sub `≈ 2143 a day · 60% cached`; a role-scoped window whose narrowed day carries `{ feature: 12000 }`/`{ feature: 9000 }` asserting `class='stats five'` and the tile's `12000`/`≈ 1714 a day · 75% cached`; a window with no prompt maps asserting value `0`, sub `≈ 0 a day`, and no `% cached`; and a cache larger than prompt asserting `(100% cached)`. Keep the existing scoped/team tile assertions passing.
- No docs edit: docs/how-it-works.md does not enumerate the Usage view's tiles or charts.

**Files touched.** src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts.

**Acceptance criteria.**
- Given a team day window whose series day carries `promptTokensByRole: { feature: 12000, qa: 3000 }` and `cacheReadTokensByRole: { feature: 9000 }`, the Usage summary's `Prompt tokens` tile shows value `15000` and sub `≈ 2143 a day · 60% cached` under the report seam's identity `fmtTokens` stub (the page's real formatter renders the same number as `15.0k`), sitting between `Output tokens` and `Spent`, and the grid carries `class='stats seven'`.
- Given a role-scoped (`feature`) window whose narrowed day carries `promptTokensByRole: { feature: 12000 }` and `cacheReadTokensByRole: { feature: 9000 }`, the tile shows `12000` and `≈ 1714 a day · 75% cached`, and the grid carries `class='stats five'` (the two backlog tiles stay out).
- A window whose series carries no prompt or cache map shows the tile at value `0` and sub `≈ 0 a day` with no cache clause; a cache reading above the prompt total reads `(100% cached)`.
- The seven-tile and five-tile grids break to 4/3 columns under 1180px and 2 under 680px, as `.stats.six` does; existing Usage chart, chain-order and scoped-tile tests pass with only the new tile expectations added.

**Do not.** Change the `Output tokens`, `Spent` or other tiles' label, icon, value, sub or order; change the charts, the report fold, `/api/report`'s payload or keys, the CLI report render, the history view, the failure digest, the event writer or parser; or add a CLI flag, config key, endpoint, status cell, doctor row, docs sentence or a new client formatter.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
