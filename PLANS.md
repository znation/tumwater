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

### `tumwater report --since`'s `**Compared with the <duration> before:**` line names both windows' pre-edit prompt shares beside their cache-read shares, so a window-over-window read shows how much of each window's prompt went out before the first edit as well as how much was cached (planned 2026-12-03 by the plan role; independent of the waiting dashboard role-drawer `Prompt` row (src/ui/gui/gui-client-drawer.ts, test/gui-client-drawer.test.ts) and the waiting `tumwater-team status` backlog fragment (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md, docs/invariants.md): neither names src/report/report-since-render.ts, test/report-scope.test.ts or docs/cli.md's `report` row; it reads the already-landed `preEditPromptTokens` that `ReportTotals` carries and `sinceScopedTotals` fills on both `totals` and `priorTotals`, adds no event field, fold map, totals field, dashboard surface, endpoint, CLI flag, config key, status cell or doctor row, and edits only the comparison line's parenthetical, its tests and the `report` row's `--since` clause)

**Goal.** The `--since` `**Totals:**` line names the current window's pre-edit prompt share, and the comparison line under it names both windows' prompt totals and cache-read shares — but not their pre-edit shares. An operator comparing two windows can see whether caching improved but not whether the prompt loop sent more of its input before any edit. Add the pre-edit pair to the comparison line's prompt parenthetical, using the same wording and clamp as the `**Totals:**` line.

**Approach.**
- src/report/report-since-render.ts, `promptComparisonCell`: alongside the existing clamped cache pair, compute each side's pre-edit share as `Math.min(preEdit, prompt)` when `preEdit > 0` and `prompt > 0` (absent otherwise). Build the prompt parenthetical when both windows reported a prompt and at least one of the four shares is positive, joining the positive pairs with ` · ` in cache-then-pre-edit order, each pair naming its own two clamped whole percentages: `(63% → 75% cached · 25% → 25% before first edit)`. A pair is present only when at least one side's share for that reading is positive, and each side prints `0%` when its own reading is absent. Keep the prompt-free omission, and keep the cache-only text byte-identical to today's `(63% → 75% cached)`.
- src/report/report-since-render.ts: extend `comparisonLine`'s and `promptComparisonCell`'s doc comments to name the pre-edit pair beside the cache share.
- test/report-scope.test.ts: extend "report --since comparison line names the prompt pair and both windows' cache shares" (or add one sibling case) with a prior-window `run_end` carrying `promptTokens: 40000`, `cacheReadTokens: 25000`, `preEditPromptTokens: 10000` and a current-window one carrying `promptTokens: 60000`, `cacheReadTokens: 45000`, `preEditPromptTokens: 15000`, asserting the exact line; add cases for pre-edit only (`(25% → 50% before first edit)` with no cache reads), a pre-edit above its prompt total (renders `100%`), and a prior side with no pre-edit reading while the current one has one (`(0% → 25% before first edit)`). Leave the existing cache-only, no-cache, clamped-cache and no-prompt-prior assertions unchanged, and assert `--json`'s `priorTotals.preEditPromptTokens` and `totals.preEditPromptTokens` in the new case.
- docs/cli.md's `report` row, the `--since` clause: extend the `Compared with the <duration> before:` sentence to name both windows' pre-edit shares beside their cache-read shares, each clamped to its own window's prompt total and omitted when no side reported one, and add `preEditPromptTokens` to the `priorTotals`/`totals` field list it names.

**Acceptance criteria.**
- Given a prior-window `run_end` with `tokens: 900`, `promptTokens: 40000`, `cacheReadTokens: 25000`, `preEditPromptTokens: 10000` and a current-window one with `tokens: 1000`, `costUsd: 0.5`, `promptTokens: 60000`, `cacheReadTokens: 45000`, `preEditPromptTokens: 15000`, `tumwater report --since 6h` prints `**Compared with the 6h before:** 900 → 1000 output tokens · 40.0k → 60.0k prompt tokens (63% → 75% cached · 25% → 25% before first edit) · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.50`.
- With both windows' prompts positive and only pre-edit readings positive (prior 10000 of 40000, current 30000 of 60000), the parenthetical reads `(25% → 50% before first edit)`.
- A side whose pre-edit reading is above its prompt total renders `100%`, never a share above 100%; a side with no pre-edit reading prints `0%` in that pair while the other side's real share prints.
- The cache-only, no-cache, clamped-cache and no-prompt-prior `--since` cases keep their current exact comparison lines, and a prompt-free window keeps its current line with no parenthetical.
- `tumwater report --since --json`'s `priorTotals` and `totals` carry `preEditPromptTokens` only when positive, and both carry it for the seeded case above.
- The day `tumwater report`, the `**Totals:**` line, the `Prompt tokens by role`/`Prompt tokens by model` lines, the `Held by role caps`/`Held by gates` lines and every other report line keep their current text.

**Files touched.** src/report/report-since-render.ts, test/report-scope.test.ts, docs/cli.md.

**Do not.** Change the `**Totals:**` line, the per-role/per-model prompt lines, `report-since-data.ts`, `report-types.ts` or any other report line; add a totals field, event field, fold map, dashboard surface, endpoint, CLI flag, config key, status cell or doctor row; change `--json`'s series shape; or touch src/ui/, src/status/, src/history/, src/team-cli.ts, src/backlog/ or test files other than test/report-scope.test.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
