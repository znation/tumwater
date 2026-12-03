# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### `tumwater-team runs` names each recent run's prompt tokens, their cache-read share and their pre-edit share, so a run reading its team sees a sibling's input-side token burn without opening `tumwater logs` (planned 2026-12-03 by the plan role; independent of the waiting dashboard `Runs today` prompt-token sub-line entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts), which is a different view and file; it reads the already-landed `RunRow.promptTokens`/`cacheReadTokens`/`preEditPromptTokens` that `readRunRows` fills from `run_end`, adds no event field, report fold, endpoint, status cell, CLI flag, config key or GUI chart, and touches only src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` sentence)

**Goal.** `tumwater-team runs` is the concise view a run reads to see its team: each line names the result, model, duration and detail, but not the run's prompt tokens, even though `tumwater logs`' `run_end` line and `tumwater history`'s run header already name them. Add the prompt total and its cache-read and pre-edit shares to each run line, so a run sees a sibling's input-side token burn without a second command.

**Approach.**
- src/team-cli.ts, `runLine`: after the existing model/duration suffix and before the ` — ` detail separator, append a fragment built from `row.promptTokens` (positive-only): ` · prompt <compactTokens(n)> tok`, then a parenthetical when `row.cacheReadTokens` and/or `row.preEditPromptTokens` is positive, each share clamped to the prompt total. Join positive shares with ` · ` inside the parenthetical, in the order cache then pre-edit: `(67% cached)`, `(34% pre-edit)` or `(67% cached · 34% pre-edit)`. Use `compactTokens` and `wholePercent` from src/text/format.ts. An absent or zero `promptTokens` appends nothing, so an old or prompt-free run's line stays byte-identical.
- Update `runLine`'s doc comment and the `USAGE` `runs` sentence to name the new fragment.
- test/team-cli.test.ts: add tests beside "runs names each run's model selector between the result and the duration" that write `run_end` events carrying `promptTokens`/`cacheReadTokens`/`preEditPromptTokens` and assert the exact line; cover the no-prompt case and a cache/pre-edit reading above the prompt total.
- docs/how-it-works.md: in the `tumwater-team runs` parenthetical (the one starting "recent runs and their results, each naming how long it took"), add the prompt-token fragment after the model-selector clause.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a `run_end` with `promptTokens: 46500`, `cacheReadTokens: 31000` and `preEditPromptTokens: 15810`, and a paired `run_start` 90 s earlier, `tumwater-team runs` prints `… feature #1 changed · 90s · prompt 46.5k tok (67% cached · 34% pre-edit) — first`; a run with a model selector keeps the model before the duration, so the fragment follows both.
- Given only `promptTokens: 46500` and `cacheReadTokens: 31000`, the line reads `… prompt 46.5k tok (67% cached) …`; with only the pre-edit reading positive it reads `… prompt 46.5k tok (34% pre-edit) …`; with neither positive it reads `… prompt 46.5k tok …`.
- A `cacheReadTokens` or `preEditPromptTokens` above the prompt total never prints a share above 100%.
- Given a `run_end` with no `promptTokens` (or zero), the line is byte-identical to today's.
- The 4,096-byte cap still holds with prompt fragments on every line, and `tumwater-team`'s usage text names the prompt fragment.

**Do not.** Change the result, model, duration, flags or detail order on a run line, `tumwater logs`' `run_end` wording, `tumwater history`, the dashboard team view or its tiles, the event writer or parser, `RunRow`, the report fold, or any CLI flag, config key or endpoint; or add a new file.

### The dashboard's team view names the day's prompt tokens and their cache-read share in the `Runs today` tile's sub-line beside its output tokens, so the default view an operator watches for token burn shows the input side the report's `**Totals:**` line already carries (planned 2026-12-03 by the plan role; independent of the in-flight dashboard Usage `Prompt tokens` tile entry (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts), which is a different view and file; it reads the already-landed `ReportTotals.promptTokens`/`cacheReadTokens` that the `/api/report?days=1` day report the tile already fetches now carries, adds no report fold, `/api/report` change, event field, chart, CSS rule, CLI flag, config key, endpoint, status cell or doctor row, and touches only src/ui/gui/gui-client-team.ts and test/gui-client-team.test.ts)

**Goal.** The team view's `Runs today` tile sub-line reads `1500 output tokens · $0.75`: it names the day's output side and spend but not the prompt tokens those runs sent, even though the day report's totals now carry `promptTokens`/`cacheReadTokens`. Add the input side to the same sub-line, so the default view an operator watches states the day's token burn in full.

**Approach.**
- src/ui/gui/gui-client-team.ts, `renderStats`: in the `Runs today` tile's `sub`, after the output-token phrase and before the spend clause, insert `t.promptTokens > 0 ? " · " + fmtTokens(t.promptTokens) + " prompt tokens" + (t.cacheReadTokens > 0 ? " (" + Math.min(100, Math.round((100 * t.cacheReadTokens) / t.promptTokens)) + "% cached)" : "") : ""`. Treat an absent or zero field as absent, so a prompt-free day renders the exact sub-line it renders today, and clamp the cache share to 100%. Leave the tile's label, icon, value, act, arg and hint unchanged.
- test/gui-client-team.test.ts: add a `Runs today` sub-line test beside the existing `Merged today` case, using `statsScope({ totals: { … } })`.

**Files touched.** src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts.

**Acceptance criteria.**
- Given a day report whose totals carry `tokensOut: 1500`, `promptTokens: 12000`, `cacheReadTokens: 9000`, `costUsd: 0.75`, the `Runs today` tile's sub reads `1500 output tokens · 12.0k prompt tokens (75% cached) · $0.75`.
- Given the same totals without `promptTokens`/`cacheReadTokens`, the sub is byte-identical to today's `1500 output tokens · $0.75`.
- A prompt total with no cache reading reads `· 12.0k prompt tokens` with no parenthetical; a cache reading above the prompt total reads `(100% cached)`; a zero `costUsd` still omits the spend clause.
- Existing `In flight`, `Merged today` and `Backlog` tile tests pass unchanged.

**Do not.** Change the `Runs today` tile's label, icon, value, act, arg, hint or order, the other three tiles, `/api/report`, the report fold, the Usage view or its charts, the CLI report, the history view, the failure digest, or the event writer or parser; or add a CSS rule, docs sentence, CLI flag, config key, endpoint, status cell or doctor row.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
