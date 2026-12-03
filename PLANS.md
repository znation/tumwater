# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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
