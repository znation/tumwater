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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
