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

### `tumwater-team status`'s header names the backlog's ready and held counts beside its plan and bug counts, so a run reading its team sees whether the idle team actually has claimable work instead of only how many entries are open (planned 2026-12-03 by the plan role; independent of every waiting entry — the role-view usage entry (src/roles/, src/ui/gui/gui-client-drawer.ts, src/events/event-format-fragments.ts, src/history/history-data.ts, docs/cli.md's `role` row), the report Totals pre-edit entry (src/report/, test/report.test.ts, test/report-scope.test.ts, docs/cli.md's `report` row) and the drawer prompt-row entry (src/ui/gui/gui-client-drawer.ts, test/gui-client-drawer.test.ts) name none of src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md or docs/invariants.md; it reads the already-landed `backlogHolds` that `/api/status`'s `planBlocked`/`bugBlocked` and the dashboard's Backlog tile already use, adds no snapshot field, payload key, endpoint, event field, CLI flag, config key, doctor row or dashboard change, and touches only src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md and docs/invariants.md)

**Goal.** The dashboard's today's-progress Backlog tile already reads each open plan's and bug's eligibility hold (`status-payload.ts`'s `planBlocked`/`bugBlocked`, built from `backlogHolds`) and prints `<n> ready · <n> plans · <n> bugs · <n> held`. A run reading its team through `tumwater-team status` sees neither the plan/bug counts nor which of those entries are held, so an idle team with a refused or prerequisite-blocked backlog reads exactly like a team with claimable work. Add the same ready/plans/bugs/held fragment to the status header.

**Approach.**
- src/team-cli.ts: import `backlogHolds` from `./backlog/backlog-eligibility.js`, and add `plural` to the existing `./text/phrases.js` import (beside `shortSpanPhrase`).
- src/team-cli.ts, beside `buildText` and `budgetText`: add a module-private `backlogText(root): string` that calls `backlogHolds(root)` once, takes `plans = holds.plans.length` and `bugs = holds.bugs.length`, counts `held` as the entries whose hold is not `null` across both arrays, and returns `${plans + bugs - held} ready · ${plural(plans, "plan")} · ${plural(bugs, "bug")}` with ` · ${held} held` appended only when `held > 0` — the exact ready/plans/bugs/held wording and order `renderStats`'s Backlog tile sub-line uses.
- src/team-cli.ts, `statusLines`: append ` · backlog: ${backlogText(root)}` to the header template directly after ` · merge queue: ${snap.mergeQueue.depth}`, so the fragment is the header's last segment and the existing team/pause/wake/stop/quiet/build/budget/bootstrap/main-check/queue segments keep their order and text.
- src/team-cli.ts: extend the module doc comment and the `USAGE` status line to name the backlog fragment, and extend `statusLines`' doc comment the same way.
- test/team-cli.test.ts: add cases on freshly initialized roots with no queued merge: one appends to PLANS.md `## Planned` three entries (one carrying `**Refused …**`) and to BUGS.md `## Open` two entries (one carrying a `**Needs review …**` note), then asserts the header ends ` · merge queue: 0 · backlog: 3 ready · 3 plans · 2 bugs · 2 held`; one with all five entries eligible asserts the header ends ` · backlog: 5 ready · 3 plans · 2 bugs` and carries no `held` segment; one on the seeded empty backlog asserts the header ends ` · backlog: 0 ready · 0 plans · 0 bugs`. Update the three existing header assertions that anchor on `merge queue: <n>$` (the status fixture, "the header names today's spend against the daily cap" and the two-entry queue case) to expect the backlog fragment after the queue depth; leave the `.*?`/prefix assertions and every role/queued-line assertion unchanged.
- docs/how-it-works.md, the `tumwater-team status` header clause: add that the header names the backlog's ready, plan, bug and (when any is held) held counts, the same wording as the dashboard's Backlog tile.
- docs/invariants.md, INV-CS2's **Guarantee** and **Binds**: name `backlogHolds` as a reader of PLANS.md/BUGS.md beside `snapshotForStatus` and `readRunRows`, and add `statusLines` to the bound symbols, keeping the guarantee that neither view writes under the team's `.tumwater`.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md, docs/invariants.md.

**Acceptance criteria.**
- Given PLANS.md `## Planned` holding three entries (one with a `**Refused …**` line) and BUGS.md `## Open` holding two (one with a `**Needs review …**` line), `tumwater-team status`'s header ends ` · merge queue: 0 · backlog: 3 ready · 3 plans · 2 bugs · 2 held`.
- With the same five entries all eligible, the header ends ` · backlog: 5 ready · 3 plans · 2 bugs`, with no `held` segment.
- On the seeded empty backlog, the header ends ` · backlog: 0 ready · 0 plans · 0 bugs`.
- The team state, pause/wake/stop/quiet, build, budget, bootstrap, main-check and merge-queue fragments keep their current text and order, and every role line and queued line is unchanged.
- `tumwater-team status` and `tumwater-team runs` still write nothing under `<root>/.tumwater`, and each view still cuts at 4,096 bytes at a line boundary.

**Do not.** Add a questions segment, a `--json` form, a flag, config key, snapshot or payload field, endpoint, doctor row, dashboard change or new formatting helper; change `backlogHolds`, the hold rule, the dashboard's Backlog tile or any other `tumwater status` surface; or touch src/backlog/, src/ui/, src/status/, src/report/ or docs other than docs/how-it-works.md and docs/invariants.md.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
