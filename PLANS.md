# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### `tumwater role <id>`'s Recent runs and the dashboard role drawer name each run's usage cell — output tokens, prompt tokens with their cache-read share, and cost — so an operator reading one role's recent work sees its input side beside its output instead of only in the history listing (planned 2026-12-03 by the plan role; independent of the in-flight `tumwater status` prompt-column entry (src/runner/, src/run/run-usage.ts, src/ui/status-model.ts, src/ui/status-render.ts, docs/cli.md's `status` row), the in-flight per-role-cap entry (src/report/, src/cli/cli-help-text.ts, docs/cli.md's `report` row), the in-flight per-model-compactions entry (src/report/) and the pending `--since` comparison entry (src/report/report-since-render.ts), which edit different rows and files; it reads the already-landed `run_end.promptTokens`/`cacheReadTokens` that the history listing's Usage cell already renders, adds no event field, runner-state field, status cell, report line, endpoint, CLI flag, config key or doctor row, and touches src/events/event-format-fragments.ts, src/history/history-data.ts, src/roles/role-view-history.ts, src/roles/role-view-types.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's `role` row)

**Goal.** `tumwater role <id>`'s `## Recent runs` bullets and the dashboard role drawer's Recent runs and Recent outcomes rows show a run's time, result, duration and summary only. The history listing's Usage cell already names the same `run_end`'s output tokens, prompt tokens with their cache-read share, and cost through a private `runUsageText` in src/history/history-data.ts. Share that one string with the per-role views so an operator comparing a role's recent runs sees the input side in the place they already look, without adding a new payload, event field or flag.

**Approach.**
- Move history-data.ts's private `runUsageText(e)` to src/events/event-format-fragments.ts beside `usageText`, exported with the same body (prompt-token total inserted between the output-token and cost parts; cache share clamped to the prompt total; a run with no positive `promptTokens` returns `usageText(e)` byte-identically). Import it back in history-data.ts's `runRowFromEnd`, so `RunRow.usage` and the history table's Usage cell do not change.
- src/roles/role-view-history.ts: each `recentOutcomes` entry gains `usage: runUsageText(ev)` when that string is non-empty, omitted otherwise so a zero-usage run's entry keeps the current shape.
- src/roles/role-view-types.ts: the `recentOutcomes` element type gains `usage?: string`.
- src/roles/role-render.ts: `recentOutcomeLine` takes the optional `usage` and appends ` · <usage>` after the duration and before the ` — <summary>`.
- src/ui/gui/gui-client-drawer.ts: the Recent runs row (from `/api/history`, whose `RunRow.usage` already carries the string) appends its `usage` after the result/detail; the Recent outcomes row appends `o.usage` after its duration. Both escape the string and add nothing when it is absent or empty.
- docs/cli.md's `tumwater role <id>` row says the Recent runs bullets carry the usage segment and leave it out for a run with no usage.

**Acceptance criteria.**
- Given a `run_end` with `tokens: 3000`, `promptTokens: 12000`, `cacheReadTokens: 9000` and `costUsd: 0.5`, `tumwater role feature` prints a Recent runs bullet whose usage segment is `3.0k tok · 12.0k prompt tok (75% cached) · $0.50`, placed between the duration and the summary; `--json`'s `recentOutcomes[0].usage` is that same string.
- The same run's row in the dashboard role drawer's Recent runs list and its Recent outcomes list both show that usage segment; a run with no usage segment renders as today in both lists.
- A run with `promptTokens` absent, `tokens: 3000` and `costUsd: 0.5` shows `3.0k tok · $0.50` with no prompt segment; a run with no positive tokens or cost shows no usage segment and carries no `usage` key in `tumwater role <id> --json`.
- A run whose `cacheReadTokens` exceeds its `promptTokens` reads `(100% cached)`, not a share above 100%.
- `tumwater history`'s Usage cell stays byte-identical for a prompt-carrying row and for a prompt-free row (the existing history tests pass unchanged).
- docs/cli.md's `role` row names the usage segment and its omission.

**Files touched.** src/events/event-format-fragments.ts, src/history/history-data.ts, src/roles/role-view-history.ts, src/roles/role-view-types.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md.

**Do not.** Add a RunnerState or status field, an event field, a report or history line, a CLI flag, config key, endpoint, doctor row or new dashboard view; change `run_end` writing or the history table's columns; touch src/report/, src/status/, src/runner/, src/team-cli.ts or any docs/cli.md row other than `role`.

### The dashboard's day Usage view names how long each role's own daily cap held its runs, the browser twin of the report's `Held by role caps` line, so an operator watching the browser sees which role ran out of its own budget instead of only why the whole team paused (planned 2026-12-03 by the plan role; independent of the waiting role-view usage entry (src/roles/, src/ui/gui/gui-client-drawer.ts, src/events/event-format-fragments.ts, src/history/history-data.ts, docs/cli.md's `role` row) and the in-flight `tumwater status --json` prompt-fields entry (src/ui/status-model.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-payload.test.ts, docs/cli.md's `status` row); neither names src/ui/gui/gui-client-report.ts or test/gui-client-report.test.ts; it reads the already-landed `ReportTotals.heldByRoleCapMs` that the day report's `--json` totals already carries, adds no report fold, server change, endpoint, event field, CLI flag, config key, status cell, doctor row or stylesheet rule, and touches only src/ui/gui/gui-client-report.ts and test/gui-client-report.test.ts)

**Goal.** The dashboard day Usage view prints the report's `Held by gates` paragraph, but the report also prints `Held by role caps` and the browser has no twin. An operator watching the browser sees why a team-wide gate held new runs, but not which role spent its own daily cap or for how long. Draw the same line from the day report's totals.

**Approach.**
- src/ui/gui/gui-client-report.ts: inside the `report-held` marked region beside `heldSpanLabel` and `heldByGatesText`, add `heldByRoleCapsText(t)` returning `""` when `t.heldByRoleCapMs` is absent or holds no positive value, else `"Held by role caps: "` plus the positive entries mapped to `<role> <heldSpanLabel(ms)>` joined with `" · "`, ranked by held ms descending then role id ascending — the same order and wording as the CLI's `heldByRoleCapsLine`, and labelled in a comment as its browser twin.
- src/ui/gui/gui-client-report.ts: in the Usage `render` chain, render it as its own muted paragraph directly after the held-by-gates paragraph and before the merge-share paragraph, with the same empty-string omission: `(heldByRoleCapsText(d.totals) ? "<p class='muted held-by-role-caps'>" + esc(heldByRoleCapsText(d.totals)) + "</p>" : "")`.
- test/gui-client-report.test.ts: beside the `heldByGatesText` case, a `heldByRoleCapsText` case extracting the `report-held` region, asserting the ranked wording, the role-id tie order, and the empty result for an absent, empty or all-zero map; beside the held-by-gates render-chain case, a render-chain case asserting the new paragraph is drawn once, after the held-by-gates paragraph and before `merge-share`.

**Files touched.** src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given a day report whose totals carry `heldByRoleCapMs: { feature: 7200000, bugfix: 1800000 }`, the Usage view renders the paragraph `Held by role caps: feature 2h · bugfix 30m` directly after the held-by-gates paragraph, or directly after the stats grid when no gate was held, and before the merge-share paragraph.
- A totals object with `heldByRoleCapMs` absent, empty, or holding only zero values renders no held-by-role-caps paragraph, leaving the view's existing output unchanged.
- Roles holding 30m and 2h render the 2h role first; equal held times render in role id ascending order.
- The existing held-by-gates, merge-share and cost-per-commit paragraphs keep their current text and relative order.

**Do not.** Touch src/report/, src/status/, src/ui/status-*.ts, src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-styles.ts, docs or test files other than test/gui-client-report.test.ts; add a chart, tile, endpoint, CLI flag, config key, event field or CSS rule; or change the day report's data.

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
