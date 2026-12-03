# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### `tumwater report` and `tumwater report --since` name the share of the window's prompt tokens sent before the runs' first edit in the `**Totals:**` line beside the cache-read share, so the headline total shows the same input-side split the `Prompt tokens by role` and `Prompt tokens by model` lines carry instead of only how much of it was cached (planned 2026-12-03 by the plan role; independent of the waiting role-view usage entry (src/roles/, src/ui/gui/gui-client-drawer.ts, src/events/event-format-fragments.ts, src/history/history-data.ts, docs/cli.md's `role` row) and the waiting dashboard day-Usage held-by-role-caps entry (src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); neither names src/report/ or test/report.test.ts/test/report-scope.test.ts, and this entry edits docs/cli.md's `report` row, a different row from the role-view entry's; it reads the already-landed `run_end.preEditPromptTokens` that `UsageFold.preEditPromptTokensByRole` and each `ReportDay.preEditPromptTokensByRole` already carry, adds no event field, fold map, dashboard surface, endpoint, CLI flag, config key, status cell, doctor row or comparison-line change, and touches src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, test/report.test.ts, test/report-scope.test.ts and docs/cli.md's `report` row)

**Goal.** `tumwater report`'s `**Totals:**` line names the window's prompt tokens and their cache-read share, and the `Prompt tokens by role`/`Prompt tokens by model` lines below it already name the share sent before each group's first edit. The totals headline has no pre-edit cut, so an operator reading it cannot see how much of the window's prompt input went out before any edit without scanning the per-role lines. Add the pre-edit share to the same parenthetical, matching the per-role lines' wording.

**Approach.**
- src/report/report-types.ts: add `preEditPromptTokens?: number` beside `promptTokens`/`cacheReadTokens` on `ReportTotals`, documented as the share of `promptTokens` sent before the runs' first edit, clamped to it, and absent when zero/absent — the pre-edit twin of `cacheReadTokens`.
- src/report/report-data.ts: `foldRunAndCommitCounts` sums each day's `preEditPromptTokensByRole` values into `acc.totals.preEditPromptTokens`; in `foldSeriesTotals`' existing prompt/cache clamp block, delete the field when the prompt total or the pre-edit sum is zero, else clamp it with `Math.min(preEdit, prompt)`.
- src/report/report-since-data.ts: `sinceScopedTotals` sums `acc.preEditPromptTokensByRole` the same way as `prompt`/`cache` (every value, or `roleSum` over the scoped bases), and adds `preEditPromptTokens: Math.min(preEdit, prompt)` to `promptCell` only when positive. `priorTotals` uses the same helper, so it carries the field under the same rule.
- src/report/report-render.ts, `totalsLine`: build the prompt-token parenthetical from the positive shares in cache-then-pre-edit order joined with ` · `, each clamped to the prompt total: `(75% cached)`, `(25% before first edit)`, or `(75% cached · 25% before first edit)`; leave the prompt tokens bare when neither share is positive, and keep the whole prompt cell absent when the prompt total is zero.
- test/report.test.ts: extend "renderReportMarkdown names prompt tokens and the cache-read share on the Totals line" with pre-edit totals cases (cache + pre-edit, pre-edit only, a pre-edit above the prompt total, and the existing cache-only and prompt-free cases unchanged).
- test/report-scope.test.ts: add a `--since` case seeded with `run_end` events carrying `promptTokens`/`cacheReadTokens`/`preEditPromptTokens` in the window, asserting the exact `**Totals:**` line and that `--json`'s `totals` carries the clamped `preEditPromptTokens`; keep the existing prompt-free and cache-only assertions unchanged.
- docs/cli.md's `report` row: extend the `**Totals:**` clause to say it names the pre-edit share beside the cache-read share (e.g. `12.0k prompt tokens (80% cached · 25% before first edit)`), clamped to the prompt total and omitted when no run reported a pre-edit reading, and that `--json`'s `totals` carries `preEditPromptTokens` only when positive.

**Acceptance criteria.**
- Given a day report whose totals carry `promptTokens: 12000`, `cacheReadTokens: 9000` and `preEditPromptTokens: 3000`, the `**Totals:**` line reads `**Totals:** 1500 output tokens · 12.0k prompt tokens (75% cached · 25% before first edit) · 5 runs · 1 commits · $0.75` (the surrounding cells unchanged).
- With only `promptTokens` and `cacheReadTokens` positive, the line is byte-identical to today's `(75% cached)` form; with only `preEditPromptTokens` positive it reads `(25% before first edit)`; with neither positive the prompt tokens stay bare.
- A `preEditPromptTokens` above `promptTokens` renders `100% before first edit`, never a share above 100%.
- A report whose totals carry no positive `promptTokens` keeps today's exact line and carries no prompt segment.
- `tumwater report --json`'s `totals` carries `preEditPromptTokens` only when positive, and `tumwater report --since <duration> --json`'s `totals` does the same; `--since`'s rendered `**Totals:**` line uses the same parenthetical as the day report.
- The `Prompt tokens by role`, `Prompt tokens by model`, `Compared with …` and every other report line keep their current text.
- docs/cli.md's `report` row names the pre-edit share and its omission.

**Files touched.** src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, test/report.test.ts, test/report-scope.test.ts, docs/cli.md.

**Do not.** Change the role/model prompt lines, the comparison line, the failure digest, the day/`--since` comparison fields or any other report line; add a dashboard twin, chart, endpoint, event field, fold map, CLI flag, config key, status cell or doctor row; change `run_end` writing or the `--json` series shape; or touch src/ui/, src/status/, src/history/, src/failure/ or src/runner/.

### The dashboard role drawer's stats row names the role's prompt tokens and their cache-read share in a `Prompt` row between `Tokens` and `Peak context`, the browser twin of the `tumwater status` prompt column, so an operator opening a role sees the input side beside its output without returning to the team table (planned 2026-12-03 by the plan role; independent of the waiting role-view usage entry (src/roles/, src/ui/gui/gui-client-drawer.ts, src/events/event-format-fragments.ts, src/history/history-data.ts, docs/cli.md's `role` row): it shares src/ui/gui/gui-client-drawer.ts but edits only the stats `<dl>` built in `renderRoleDrawer`, while that entry edits the Recent runs and Recent outcomes rows and the role CLI/history files; it names neither src/ui/gui/gui-client-report.ts nor src/report/; it reads the already-landed `prompt`/`cacheRead`/`promptLabel` that `/api/status` role rows already carry, adds no payload field, endpoint, event field, report line, CLI flag, config key, status cell or doctor row, and touches only src/ui/gui/gui-client-drawer.ts and test/gui-client-drawer.test.ts)

**Goal.** The `tumwater status` table prints a prompt-token cell with its cache-read share, and `/api/status` role rows carry its exact text as `promptLabel`, but the role drawer's stats list still names only `Tokens` and `Peak context` beside the run word. An operator who opens a role from the team view loses the input-side reading. Add one `Prompt` row that prints the payload's preformatted label, using the table's `-` when the role has no completed prompt reading.

**Approach.**
- src/ui/gui/gui-client-drawer.ts, `renderRoleDrawer`'s `const stats = "<dl class='kv'>"...` chain: add `kvRow("Prompt, " + runWord, l.promptLabel || "-")` directly after the `Tokens,` row and before the `Peak context,` row. `runWord` is already `"this run"` for a live role and `"last run"` otherwise, so the new row follows its neighbours. Leave the Tokens and Peak context row bodies unchanged, and add a short comment that this is the drawer twin of the status table's prompt cell, reading the payload's `promptLabel` (absent while a run is in flight or when no run reported a prompt, in which case it prints the table's `-`).
- test/gui-client-drawer.test.ts: beside the existing "drawer's Peak context row reads a declared window's share label" case, add a case whose status holds a sleeping role row (`phase: "sleeping"`, `inFlight: false`) carrying `prompt: 46500`, `cacheRead: 31000` and `promptLabel: "46.5k (67% cached)"`, and assert `drawermeta` contains the exact `<dt>Prompt, last run</dt><dd title='46.5k (67% cached)'>46.5k (67% cached)</dd>` between the `Tokens, last run` row and the `Peak context, last run` row. Add a second case with the same row minus `promptLabel`, asserting the row is `Prompt, last run` with the value `-`. Keep the existing Tokens and Peak context assertions unchanged.

**Acceptance criteria.**
- Given a sleeping role row carrying `prompt: 46500`, `cacheRead: 31000` and `promptLabel: "46.5k (67% cached)"`, the drawer's stats list shows `<dt>Prompt, last run</dt><dd title='46.5k (67% cached)'>46.5k (67% cached)</dd>` directly after the `Tokens, last run` row and before the `Peak context, last run` row.
- For a live role the row's key uses `Prompt, this run`, matching `Tokens, this run` on that row's run word.
- A role row with no `promptLabel` shows `Prompt, <runWord>` with the value `-`, matching the status table's prompt cell.
- The existing `Tokens`, `Peak context`, `Spent today`, `Spent in total`, `Last run ended`, `Last merged` and `Next run` rows keep their current text and order.
- The row adds no fetch, panel or endpoint, and it survives a status poll that repaints `drawermeta` unchanged.

**Files touched.** src/ui/gui/gui-client-drawer.ts, test/gui-client-drawer.test.ts.

**Do not.** Add a payload field, fetch, endpoint, CSS rule, CLI flag, config key, status cell or doctor row; change `promptLabel`'s server computation or the status table; reorder or reword the other stats rows; or touch src/ui/status-*.ts, src/roles/, src/report/, docs or test files other than test/gui-client-drawer.test.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
