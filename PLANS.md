# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater logs` and the dashboard's activity rows name the share of each run's prompt tokens it sent before its first edit in the `run_end` line's prompt parenthetical, so the feed that already says how much of a run's input was cached also says how much went out before any edit (planned 2026-12-03 by the plan role; independent of the in-flight Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the in-flight `history --summary` pre-edit entry (src/history/, src/ui/gui/gui-client-history.ts, its tests, docs/cli.md's `history` row) and the in-flight `report` pre-edit entry (src/report/, its tests, docs/cli.md's `report` row); it reads the already-landed `run_end.preEditPromptTokens` that the history trail header's `pre-edit … tok` cell, the failure digest and the `history --summary`/`report` entries read, adds no event field, report fold, history column, dashboard chart, status cell, doctor row, CLI flag, config key or endpoint, edits docs/cli.md's `logs` clause (a different row from `history` and `report`), and touches only src/events/event-format-run.ts, test/event-format.test.ts and docs/cli.md)

**Goal.** The `run_end` line in `tumwater logs` and the dashboard's activity rows already appends ` · prompt 12.0k tok (75% cached)` when the run reported prompt tokens. The single-run history header prints `pre-edit 12.0k tok`, and the waiting summary and report entries add the pre-edit share there, but the live feed cannot show that a run spent its prompt before writing anything. Add the pre-edit share to the same parenthetical, in the trail header's `pre-edit` word, so a scanning operator sees both shares side by side.

**Approach.**
- src/events/event-format-run.ts, `runPromptSuffix`: beside `cached`, compute `const preEdit = Math.min(finiteNumber(e.preEditPromptTokens, 0), prompt);`, the same clamp `cached` uses. Build the parenthetical from at most two parts — `${wholePercent(cached, prompt)}% cached` when `cached > 0`, `${wholePercent(preEdit, prompt)}% pre-edit` when `preEdit > 0` — joined with ` · `, and append ` (${parts.join(" · ")})` only when at least one part exists. A run whose prompt total is absent, zero or negative still returns `""`; a run with a positive prompt but no positive share still renders exactly today's ` · prompt N tok`; an absent, zero, negative or non-finite `preEditPromptTokens` contributes no part.
- test/event-format.test.ts: extend "formatEvent renders run_end prompt suffix after usage" — the existing both-fields case gains `preEditPromptTokens: 3000` and asserts `(75% cached · 25% pre-edit)`; add a pre-edit-only case (`promptTokens: 5000, preEditPromptTokens: 1000`) asserting `prompt 5000 tok (20% pre-edit)`; add a clamp case (`promptTokens: 100, preEditPromptTokens: 500`) asserting `100% pre-edit`; assert a `preEditPromptTokens` that is absent, `0`, negative or non-finite (`1e999`) leaves the line identical to today's; extend "eventFeedItem carries the same prompt suffix" so the dashboard's message carries the same parenthetical.
- docs/cli.md: in the `tumwater logs` clause, after the existing ` (M% cached)` sentence, state that the parenthetical also names the share of the prompt tokens sent before the run's first edit (`M% pre-edit`, after the cache share and separated by ` · `), read from `run_end.preEditPromptTokens` clamped to the prompt total, and that a run with neither share positive keeps today's exact ` · prompt N tok` text.

**Files touched.** src/events/event-format-run.ts, test/event-format.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `run: 7, result: "changed", summary: "add usage", tokens: 18400, costUsd: 0.37, promptTokens: 12000, cacheReadTokens: 9000, preEditPromptTokens: 3000, compactions: 2, checkpointCompactions: 1`, `formatEvent` ends `run #7 merged — add usage · 18.4k tok · $0.37 · prompt 12.0k tok (75% cached · 25% pre-edit) · compactions 2 (1 checkpoint-driven)`.
- Given a run with `promptTokens: 5000, preEditPromptTokens: 1000` and no cache read, the line ends `· prompt 5000 tok (20% pre-edit)`; given `promptTokens: 100, preEditPromptTokens: 500`, it ends `(100% pre-edit)`, never a share above `100%`.
- A run with `promptTokens: 5000` and no pre-edit reading, or one whose `preEditPromptTokens` is `0`, negative or non-finite (`1e999`), keeps today's exact ` · prompt 5000 tok` / `(75% cached)` text; a run with no positive prompt keeps no suffix at all.
- The dashboard's activity row for the same event (`eventFeedItem(...).message`) carries the identical parenthetical, since both surfaces render one message.
- Existing `run_end` usage, compaction and feed tests pass with only the new pre-edit expectations and cases added.

**Do not.** Change the cache-share wording or order (cache stays first), the usage or compaction suffixes, the `history` trail header or summary, the failure digest, the day or `--since` report, the event writer or parser, any event field, dashboard chart, status cell, doctor row, endpoint or CLI flag; or add a new config key.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.


## Done
