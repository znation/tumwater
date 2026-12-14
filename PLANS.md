# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Surface high-friction runs in the report, part 1/2: the run_end flag, the per-role fold, and the CLI report's "High-friction runs by role" line and its docs/cli.md clause (planned 2026-12-13 by the plan role; independent in files of the waiting dashboard-twin part 2/2, which takes only the GUI chart, its block and its test; no done or pending entry aggregates the friction flag — the PLANS-DONE grep for "high-friction"/"highFriction" finds the commit trailer, the review-prompt warning and the reviewer-test re-points, never a run_end field, a report line or a fold map, and src/report and docs/cli.md carry no high-friction line; anchors verified at ee503140f — outcome.highFriction in src/run/run-outcome.ts set by stageRunMerge's frictionSnapshot in src/run/run-stage.ts, the run_end emit in src/run/run-finalize.ts beside its cutOff and selfCheckReverted flags, foldRunOutcomes and zeroUsageFold in src/report/report-usage-fold.ts, the FrictionField union and FRICTION_LINES table in src/report/report-render.ts, the day and scoped folds in src/report/report-data.ts and the window fold in src/report/report-since-data.ts, and the sibling cut-off line's pins in test/report.test.ts, test/report-usage-fold.test.ts and test/report-data.test.ts — touches src/run/run-finalize.ts src/events/events.ts src/report/report-usage-fold.ts src/report/report-usage-types.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts docs/cli.md test/report-usage-fold.test.ts test/report-data.test.ts test/report.test.ts test/docs-cli-audit-report-tallies.test.ts)

**Goal.** The harness already measures a friction signal — a changed run that burns more than `thrashTurns` assistant turns AND more than `thrashMinutes` wall-clock is flagged high-friction (plans/refusal-and-thrash.md; `frictionSnapshot` in src/run/run-stage.ts), the flag rides the commit's Friction trailer, gives the reviewer extra scrutiny (`reviewPreambleParts` in src/prompt/gate-prompts.ts) and shows in the merge queue's Pending table. But no report surfaces it: the day and `--since` reports' friction breakdown (`FRICTION_LINES` in src/report/report-render.ts) ranks rejections, revisions, compactions, failed runs, cut-off runs and self-check reverts by role — while the event log shows high-friction runs are common (94–146 turns, 33–63 min against the 40-turn/30-min defaults) — so "which roles' merged work is burning the most agent time" has no line to read. Carry the already-computed flag onto the run_end event and add a "High-friction runs by role" line beside its cut-off and self-check-reverted siblings, so the operator reads the team's difficulty as a trend and steers the backlog (smaller entries, splits) accordingly.

**Approach.** Follow the `cutOff`/`selfCheckReverted` precedent exactly — the flag is already on the outcome, so this is one emit line, one fold line, the map's plumbing, and the shared table's one entry:
- src/run/run-finalize.ts's run_end emit: add `...(outcome.highFriction === true ? { highFriction: true } : {})` beside the `cutOff` and `selfCheckReverted` lines — `outcome.highFriction` is already set by `stageRunMerge` (src/run/run-stage.ts), so no new plumbing from the run. Omitted when false, so a routine run and every older run_end render byte-identically.
- src/events/events.ts: extend the run_end line's comment to name the new flag (the event type is loose — the fold reads `ev.highFriction === true`).
- src/report/report-usage-fold.ts: in `foldRunOutcomes`, add `if (ev.highFriction === true) addTo(target.highFrictionRunsByRole, role, 1);` beside the cutOff/selfCheckReverted folds; add `highFrictionRunsByRole: {}` to `zeroUsageFold`.
- src/report/report-usage-types.ts and src/report/report-types.ts: add `highFrictionRunsByRole: Record<string, number>` beside `cutOffRunsByRole`.
- src/report/report-data.ts (the day fold and the scoped fold) and src/report/report-since-data.ts (the window fold): carry the map through `setMapIfNonempty`/`scopedByRole` beside `cutOffRunsByRole`.
- src/report/report-render.ts: add `"highFrictionRunsByRole"` to the `FrictionField` union and `{ label: "High-friction runs by role", field: "highFrictionRunsByRole", present: true }` to `FRICTION_LINES` after the cut-off and self-check-reverted entries — the shared table drives both the day and `--since` reports via `pushFrictionLines`, so src/report/report-since-render.ts needs no edit. `present: true` keeps the line absent on a window with no high-friction run, so normal reports stay byte-identical.
- docs/cli.md's Audit row: add the "High-friction runs by role" clause beside the existing "Cut-off runs by role"/"Self-check reverted runs by role" clauses (each run_end whose `highFriction` is true attributed to its role; zero meaning absent), and the matching `--json` totals field where the siblings carry one.
- Tests, extending the siblings' cases: test/report-usage-fold.test.ts (a highFriction run_end folds into highFrictionRunsByRole; absent when false), test/report-data.test.ts (the map survives the day and scoped folds), test/report.test.ts (a seeded high-friction run renders "High-friction runs by role" with the role's count; a window with none prints no line; the `--since` form renders it too). Derive every expected count from the seeded events, never from the emitter's own output.

**Files touched.** src/run/run-finalize.ts, src/events/events.ts, src/report/report-usage-fold.ts, src/report/report-usage-types.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, docs/cli.md, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts, test/docs-cli-audit-report-tallies.test.ts. No behavior change to the flag, the trailer, the reviewer prompt or the Pending table; the run_end event gains one omitted-when-false field.

**Acceptance criteria.**
- A changed run past both thresholds emits a run_end carrying `highFriction: true`; a run under either emits none — the field is absent and that run_end's rendered line is byte-identical to today's.
- `tumwater report` over a window with a high-friction run prints "High-friction runs by role" ranking the role's count beside the cut-off and self-check-reverted lines; a window with none prints no such line.
- `tumwater report --since <duration>` renders the same line over the window; `--role` scoping narrows it to the scoped roles; the `--json` report carries the map only when non-empty, as an optional field matching the siblings (report-types.ts's `cutOffRunsByRole`/`selfCheckRevertedRunsByRole`).
- The existing report tests pass unchanged where no high-friction run is seeded (the line is absent), and the new cases pin the fold, the data carry and the rendered line.
- docs/cli.md's Audit row names the new line, and the doc-pin tallies test (test/docs-cli-audit-report-tallies.test.ts) pins the new clause beside the siblings' — or, if it measures the line's absence/presence rather than the doc text, gains the matching case.

### Surface high-friction runs in the report, part 2/2: the dashboard's "High-friction runs by role" twin chart (planned 2026-12-13 by the plan role; "requires part 1/2 landed"; independent in files of part 1/2's CLI-report slice — this part takes only the GUI chart, its block and its test, reading the highFrictionRunsByRole map part 1/2 adds to the series data; no done entry renders a high-friction chart — the PLANS-DONE grep for a high-friction GUI block finds none; anchors verified at ee503140f — chartCutOffRunsByRole and chartSelfCheckRevertedRunsByRole in src/ui/gui/gui-client-report-chart.ts and their blocks in src/ui/gui/gui-client-report-views.ts, with the sibling pins in test/gui-client-report.test.ts — touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report-views.ts test/gui-client-report.test.ts)

**Goal.** The dashboard's report views render a twin chart for every per-role friction line the CLI report prints — "Cut-off runs by role" and "Self-check reverted runs by role" included (blocks in src/ui/gui/gui-client-report-views.ts, charts in src/ui/gui/gui-client-report-chart.ts). Part 1/2 adds "High-friction runs by role" to the CLI report and the series data; this part gives the dashboard its twin, so the browser view shows the team's high-friction trend beside its cut-off and self-check-revert charts and the two surfaces cannot drift.

**Approach.** Follow the cut-off twin exactly: add `chartHighFrictionRunsByRole(d)` in src/ui/gui/gui-client-report-chart.ts beside `chartCutOffRunsByRole` (the same per-role count shape over `data.series`' `highFrictionRunsByRole`, the same count axis and the plural label "high-friction run"), and in src/ui/gui/gui-client-report-views.ts add `(seriesHasAny(d, "highFrictionRunsByRole") ? block("High-friction runs by role", chartHighFrictionRunsByRole(d)) : "")` beside the cut-off and self-check-reverted blocks, with the same team/role scoping those use. Reuse the existing chart helpers — no new dependency, no new layout.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report-views.ts, test/gui-client-report.test.ts. No src/report or src/run edit; this part reads the map part 1/2 lands.

**Acceptance criteria.**
- The dashboard's report views show a "High-friction runs by role" chart for a window whose runs include a high-friction run, counting the role's flagged runs; a window with none shows no such block (the `seriesHasAny` guard).
- The chart matches its siblings' shape (per-role counts, same axis and pluralization) and is scoped exactly where the cut-off and self-check-reverted charts are.
- test/gui-client-report.test.ts gains a case seeding a high-friction run and asserting the block renders with the role's count, plus the absence case; the existing GUI report tests pass unchanged.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
