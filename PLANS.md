# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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
