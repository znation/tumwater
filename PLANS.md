# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### The dashboard day Usage view charts each role's and each model's prompt tokens sent before the run's first edit as `Pre-edit prompt tokens by role` and `Pre-edit prompt tokens by model`, the browser twins of the report lines' `before first edit` share, so an operator reading a multi-day window sees whose prompt input went out before any edit instead of only whose input was cached (planned 2026-12-03 by the plan role; independent of the in-flight `run_end` feed pre-edit entry (src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md's `logs` clause); it reads the already-landed `ReportDay.preEditPromptTokensByRole`/`preEditPromptTokensByModel` that `collectReport` already puts in /api/report and the landed report `before first edit` parenthetical, adds no report fold, server change, event field, endpoint, CLI flag, config key, history column, status cell or doctor row, and touches only src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts and test/gui-client-report.test.ts)

**Goal.** The Usage view already charts `Prompt tokens by role` and `Cached prompt tokens by role`, and their model twins, in the same per-day stacked shape. The day report now also names the share of those prompt tokens sent before the run's first edit (the `before first edit` part of its `Prompt tokens by role` and `Prompt tokens by model` parentheticals), but the browser cannot show that share. Add the two browser twins, as absolute pre-edit token totals beside the prompt and cached charts (the same shape the cache chart uses), so an operator can compare a role's or model's pre-edit input against its prompt total and cache reads on one screen.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: after `chartCacheReadTokensByRole`, add `chartPreEditPromptTokensByRole(data)` returning `roleStackChart(data, "preEditPromptTokensByRole", (n) => fmtTokens(num(n)) + " pre-edit prompt tokens", tokenAxis, true)`, with a comment naming it the browser twin of the report's `Prompt tokens by role` line's before-first-edit share and the pre-edit sibling of `chartCacheReadTokensByRole`, sharing `reportRoleOrder` with the other role charts. After `chartCacheReadTokensByModel`, add `chartPreEditPromptTokensByModel(data)` returning `stackChart(data, reportModelOrder(data), "preEditPromptTokensByModel", (n) => fmtTokens(num(n)) + " pre-edit prompt tokens", tokenAxis, true)`, with a comment naming it the model twin and saying it shares `reportModelOrder` with the other model charts. Do not add `preEditPromptTokensByModel` to `reportModelOrder`'s seed list: the same `run_start` that writes a model's pre-edit reading writes its `runsByModel` entry, so the order is already complete and seeded maps would only change palette order.
- src/ui/gui/gui-client-report.ts: in the Usage render chain, directly after the `Cached prompt tokens by role` term and before the `Spend by role` term, add `(seriesHasAny(d, "preEditPromptTokensByRole") ? block("Pre-edit prompt tokens by role", chartPreEditPromptTokensByRole(d)) : "")`; directly after the `Cached prompt tokens by model` term and before the `Cost by model` term, add `(!d.role && seriesHasAny(d, "preEditPromptTokensByModel") ? block("Pre-edit prompt tokens by model", chartPreEditPromptTokensByModel(d)) : "")`. Keep the existing role-scoping rule: a role-scoped report omits the model chart, as it omits every model chart.
- test/gui-client-report.test.ts: extend the role charts test ("the Prompt tokens by role and Cached prompt tokens by role charts stack per role and match the runs legend") so its `mkDay` prompt bag carries `preEditPromptTokensByRole` and it builds `chartPreEditPromptTokensByRole`, asserting the segment titles, the shared legend, and that a series with no pre-edit map renders no segments while `seriesHasAny` stays false. Extend the model charts test ("the Prompt/Cached prompt tokens by model charts stack per model and share reportModelOrder") the same way for `chartPreEditPromptTokensByModel`. Extend the two render-chain gate tests ("…gates the Cached prompt tokens by role chart right after Prompt tokens by role" and "…gates the Prompt/Cached prompt tokens by model charts right after Tokens by model") to assert each new gated term exists exactly once, sits after its cached sibling and before the following spend/cost term, and carries the exact `seriesHasAny`/`!d.role` gate.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given role days `2026-09-01` with `preEditPromptTokensByRole: { feature: 300 }` and `2026-09-02` with `{ qa: 900 }`, the `Pre-edit prompt tokens by role` chart draws one bar per role-day with titles `2026-09-01 · feature: 300 pre-edit prompt tokens` and `2026-09-02 · qa: 900 pre-edit prompt tokens`, in the same role order and with the same legend as `chartRunsByRole`.
- Given model days `2026-09-01` with `preEditPromptTokensByModel: { "acme/m1": 3000 }` and `2026-09-02` with `{ "acme/m2": 500 }`, the `Pre-edit prompt tokens by model` chart draws one bar per model-day with titles `2026-09-01 · acme/m1: 3000 pre-edit prompt tokens` and `2026-09-02 · acme/m2: 500 pre-edit prompt tokens`, in `reportModelOrder` order and with the same legend as `chartTokensByModel`.
- A day series whose days carry no `preEditPromptTokensByRole`/`preEditPromptTokensByModel` renders no segments for either chart and `seriesHasAny` returns false for both fields; a role-scoped report with the model map present renders no `Pre-edit prompt tokens by model` block, while its role chart still renders from the narrowed role map.
- The Usage render chain places `Pre-edit prompt tokens by role` after `Cached prompt tokens by role` and before `Spend by role`, and `Pre-edit prompt tokens by model` after `Cached prompt tokens by model` and before `Cost by model`, each exactly once.
- Existing Usage chart and render-chain tests pass with only the new pre-edit expectations and cases added.

**Do not.** Change the existing prompt, cached or any other chart's title, field, label, axis, order or gate; reorder the existing charts; seed `reportModelOrder` with the pre-edit map; change the report fold, `/api/report` payload or its keys, the CLI report render, the history view, the failure digest, the event writer or parser, or add a CLI flag, config key, endpoint, status cell or doctor row.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
