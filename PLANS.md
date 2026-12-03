# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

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

### The `tumwater history` listing and the dashboard's History table name each run's prompt tokens and their cache-read share in the Usage cell beside its output tokens and cost, so an operator scanning the run list sees the input side of a run's token burn without opening its trail header (planned 2026-12-03 by the plan role; independent of the in-flight `tumwater-team runs` prompt entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md) and the in-flight dashboard `Runs today` tile entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts), which are different views and files; it reads the already-landed `run_end.promptTokens`/`cacheReadTokens` that `runRowFromEnd` already puts on `RunRow`, adds no event field, report fold, endpoint, status cell, doctor row, CLI flag, config key or GUI code, and touches only src/history/history-data.ts, test/history-data.test.ts, test/cli-history-result.test.ts and docs/cli.md's `history` row)

**Goal.** `tumwater history`'s listing (and the dashboard's History table, which renders the same `RunRow.usage`) shows each run's output tokens and cost in its Usage cell but not its prompt tokens, even though the run's trail header, the `--summary` table, the report and the failure digest already name the input side. Add the prompt total and its cache-read share to the cell, so the main run list names a run's full token use at a glance.

**Approach.**
- src/history/history-data.ts: add a private `runUsageText(e: HarnessEvent)` beside `runRowFromEnd`, reading `eventUsage(e)`'s `tokens`/`costUsd` plus positive-only `promptTokens` and `cacheReadTokens` clamped to the prompt total via `nonNegativeNumber`. Build the cell from three parts joined by ` · ` in this order: `compactTokens(tokens) + " tok"` when tokens are positive; `compactTokens(prompt) + " prompt tok"` plus ` (" + wholePercent(cache, prompt) + "% cached)"` when cache is positive, when the prompt total is positive; `usd(costUsd)` when cost is positive. A run whose end carries no prompt reading returns exactly `usageText(e)`'s string, so older run_end lines and prompt-free rows keep today's cell byte-identical.
- src/history/history-data.ts, `runRowFromEnd`: set `usage: runUsageText(e)` in place of `usageText(e)`, and extend `RunRow.usage`'s doc comment to say the cell also names the prompt total and cache share when the run reported them.
- test/history-data.test.ts: beside the existing "runRows shows tokens and cost only when the event carries them" case, add a case whose `run_end` carries `tokens: 1234`, `costUsd: 0.5`, `promptTokens: 46500` and `cacheReadTokens: 31000`, asserting the row's `usage`; cover a prompt-only run (no output or cost), a prompt with no cache reading, a cache reading above the prompt total (clamped to 100%), and a row with no prompt reading (the existing exact string).
- test/cli-history-result.test.ts: add a listing case (not `--summary`) that writes a `run_end` carrying the same prompt/cache pair and asserts the rendered row's collapsed Usage cell, plus the `--json` row's `usage` string and positive-only `promptTokens`/`cacheReadTokens`.
- docs/cli.md: in the `history` row's listing clause (the `tumwater history --json for the rows as JSON` sentence), state that each listing row's Usage cell also names the run's prompt tokens and their cache-read share as `46.5k prompt tok (67% cached)` between the output tokens and the cost, clamped to 100% of the prompt total, omitted when the run reported no prompt, and served as the row's `usage` string to `--json` and the dashboard's History table.

**Files touched.** src/history/history-data.ts, test/history-data.test.ts, test/cli-history-result.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `tokens: 1234`, `costUsd: 0.5`, `promptTokens: 46500` and `cacheReadTokens: 31000`, the history listing row's Usage cell reads `1234 tok · 46.5k prompt tok (67% cached) · $0.50`.
- Given only `promptTokens: 46500` and `cacheReadTokens: 31000` (no output tokens or cost), the cell reads `46.5k prompt tok (67% cached)` with no leading separator; given a prompt total with no cache reading it reads `46.5k prompt tok`; a cache reading above the prompt total reads `(100% cached)`.
- Given a `run_end` with no `promptTokens` (or zero), the row's `usage` is byte-identical to today's output-token/cost string.
- `tumwater history --json` rows carry that same `usage` string while `promptTokens`/`cacheReadTokens` keep their current positive-only values; the dashboard's History table renders the same cell because it prints `RunRow.usage` unchanged.
- The existing `--summary` table tests, the trail-header tests and the dashboard History tests pass unchanged.

**Do not.** Change the listing column order or headers, `--summary` or its prompt/pre-edit/cached columns, the trail header, the report, the failure digest, `tumwater-team runs`, the event writer or parser, `/api/history`'s payload keys, or any GUI file; reformat `usageText` itself (the run-detail header keeps it); or add a CLI flag, config key, endpoint, status cell or doctor row.

### `tumwater report --since`'s prior-window comparison line names the prompt-token change and both windows' cache-read shares beside the output-token change, so an operator comparing two windows sees whether the input side grew while output stayed flat instead of reading only output tokens, runs, commits and cost (planned 2026-12-03 by the plan role; independent of the in-flight `tumwater-team runs` prompt entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md) and the in-flight `tumwater history` listing prompt entry (src/history/history-data.ts, test/history-data.test.ts, test/cli-history-result.test.ts, docs/cli.md's `history` row), which are different views and files; it reads the already-landed `ReportTotals.promptTokens`/`cacheReadTokens` that `sinceScopedTotals` already puts on both `totals` and `priorTotals`, adds no event field, fold, `/api/report` payload key, GUI code, flag, config key, endpoint, status cell or doctor row, and touches only src/report/report-since-render.ts, test/report-scope.test.ts, src/cli/cli-help-text.ts and docs/cli.md's `report` clause)

**Goal.** `tumwater report --since`'s `**Compared with the <duration> before:**` line names the prior → current output tokens, runs, commits and cost, but not the prompt tokens, even though the `**Totals:**` line directly above it names the current window's prompt total and cache-read share, and `priorTotals` already carries the same two fields for the prior window. Add the prompt pair and both windows' cache-read shares to the comparison line, so a window-over-window read shows the input side it already shows for a single window.

**Approach.**
- src/report/report-since-render.ts, `comparisonLine`: insert one prompt clause directly after the output-token pair and before the runs pair, built by a private helper beside `comparisonLine` (e.g. `promptComparisonCell(prior, cur)`):
  - Omit the clause entirely when both `prior.promptTokens` and `cur.promptTokens` are absent or zero, so a prompt-free window keeps today's line byte-identical.
  - Otherwise append ` · ${compactTokens(prior.promptTokens ?? 0)} → ${compactTokens(cur.promptTokens ?? 0)} prompt tokens`.
  - Then, only when both prompt totals are positive and at least one side's `cacheReadTokens` is positive, append ` (${wholePercent(Math.min(prior.cacheReadTokens ?? 0, prior.promptTokens), prior.promptTokens)}% → ${wholePercent(Math.min(cur.cacheReadTokens ?? 0, cur.promptTokens), cur.promptTokens)}% cached)`, so each share is clamped to its own window's prompt total.
- Use `compactTokens` and `wholePercent` from src/text/format.ts (import `wholePercent` alongside `compactTokens`), matching the `**Totals:**` line's formatting; extend `comparisonLine`'s doc comment to say it also names the prompt pair and cache shares.
- test/report-scope.test.ts: add a case beside "report --since names the prior equal-length window under the Totals line" that seeds an older marker event beyond the prior cutoff (so `eventWindowCovers` proves the prior span, as `seedWindowEvents` does with its 13h event), a prior-window `run_end` and a current-window `run_end` carrying `promptTokens`/`cacheReadTokens`, and asserts the exact comparison line; also cover a prompt pair with no cache reading (no cache parenthetical), a prior side with no prompt (`0 → …` and no cache parenthetical), and a cache reading above its prompt total (clamped to 100%). Assert the existing prompt-free seeds still print their current exact lines unchanged.
- src/cli/cli-help-text.ts: in the `report --since` usage prose, change the parenthetical `(prior → current tokens/runs/commits/cost)` to name the output-token, prompt-token/cache-share, runs, commits and cost pairs.
- docs/cli.md: in the `report --since` clause that names the `Compared with the <duration> before:` line, extend the figures it names from `tokens/runs/commits/cost` to name the prompt-token pair and both windows' cache-read shares between the output tokens and the runs, clamped to each window's prompt total, and note the pair is omitted when neither window reported a prompt; state that `priorTotals` already carries `promptTokens`/`cacheReadTokens` the same way `totals` does.

**Files touched.** src/report/report-since-render.ts, test/report-scope.test.ts, src/cli/cli-help-text.ts, docs/cli.md.

**Acceptance criteria.**
- Given an older marker event proving the prior span, a prior-window `run_end` with `tokens: 900`, `promptTokens: 40000`, `cacheReadTokens: 25000` and a current-window `run_end` with `tokens: 1000`, `costUsd: 0.5`, `promptTokens: 60000`, `cacheReadTokens: 45000`, `tumwater report --since 6h` prints `**Compared with the 6h before:** 900 → 1000 output tokens · 40.0k → 60.0k prompt tokens (63% → 75% cached) · 1 → 1 runs · 0 → 0 commits · $0.00 → $0.50`.
- Given prompt totals on both sides but no cache reading on either, the line names `… prompt tokens` with no cached parenthetical; given a prior side reporting no prompt and a current prompt total, it names `0 → 60.0k prompt tokens` with no cached parenthetical.
- A `cacheReadTokens` above its window's prompt total prints no share above 100% for that side.
- Given two windows whose run_end events carry no prompt reading (the existing `seedWindowEvents` fixtures), the comparison line is byte-identical to today's and the existing report-scope assertions pass unchanged.
- The dashboard's trailing-window Usage report serves the same comparison line unchanged, because src/gui/gui-report-endpoints.ts renders this function's markdown; `tumwater help report` and docs/cli.md name the new prompt pair in the comparison line.

**Do not.** Change the `**Totals:**` line or its prompt cell, the day report, the failure digest's `Deltas` section, the window line, or any JSON key (`priorTotals` already carries `promptTokens`/`cacheReadTokens`); reorder the comparison line's existing output/runs/commits/cost pairs; touch any GUI file, event writer or parser, report fold, CLI flag, config key, endpoint, status cell or doctor row; or add a new file.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
