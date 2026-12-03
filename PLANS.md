# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Test CPU, part 2/4: the test harness runs eligible CLI commands in-process, behind a parity guard and a child-mode switch (planned 2026-11-30 by the operator; requires Test CPU part 1/4 landed; touches test/helpers/cli-harness.ts test/cli-harness.test.ts test/cli-harness-parity.test.ts DEVELOPMENT.md)
**Goal.** Use part 1/4's `runCli` for the bulk of the suite's 2,159 CLI starts.
test/helpers/cli-harness.ts's `cli()` (1,694 call sites) and `runCli()` (168) make up most of
them. The commands are mostly read and backlog commands: `role` 249, `plan` 169, `prompt` 167,
`history` 152, `report` 152, `logs` 141, `bug` 103, `questions` 83, `issues` 78, `reviews` 73,
`diff` 69, `salvage` 62. Expected saving: about 230 CPU-s per unit-tier run after CPU hot paths
1–2, about 400 CPU-s before (plans/test-cpu.md).
**Approach.**
- `cliWithEnv(cwd, env, args)` (and so `cli`/`runCli`) runs in-process through
  `runCli(args, { cwd, out, err })` when *all* of these hold:
  - `env` adds or overrides nothing (`cli`/`runCli` pass `{}`).
  - `process.env.PATH` equals the PATH this worker started with (captured at import), so no fake
    git, npm or agent sits first on PATH.
  - `args[0]` is on an explicit allowlist in cli-harness.ts. It starts with the read and backlog
    commands above and excludes `start`, `run`, `tick`, `gui`, `restart`, `stop`, any `--follow`
    form, every `--edit` form (it launches an editor), and every command part 1/4's docblock
    lists as changing process-wide state.
  - `TUMWATER_TEST_CLI` is not `child`. Setting `TUMWATER_TEST_CLI=child` sends every call to a
    child, for bisecting a failure that might come from in-process mode.
- Otherwise the call spawns exactly as today. `spawnCli` (streaming) always spawns.
- In-process results keep the `CliResult` shape: `code`, plus `stdout`/`stderr` assembled from
  the sink. A `CliExit` sentinel caught by anything other than `runCli` must fail loudly. If a
  command resolves while `io.err` holds a `fail` line but the code is 0, throw in the harness
  with the command named: that is a swallowed sentinel.
- New test/cli-harness-parity.test.ts. On one initialized repo with a few plans, bugs, questions
  and history rows, run every allowlisted command form the suite uses, at least one each with and
  without `--json`, both ways (child, then in-process). Assert identical code, stdout and stderr,
  and that `process.getActiveResourcesInfo()` has no more entries after the in-process call than
  before. This file always runs both modes, whatever `TUMWATER_TEST_CLI` says.
- DEVELOPMENT.md: one paragraph on the two modes, the allowlist rule (add a command only with a
  parity case), and `TUMWATER_TEST_CLI=child`.
**Acceptance criteria.**
- The full unit tier passes in both modes: default, and `TUMWATER_TEST_CLI=child npm run
  test:rerun`.
- test/cli-harness-parity.test.ts covers every allowlisted command and passes.
- A spawn census of the default run (cpu-hot-paths.md appendix) counts at most 500 `node …
  dist/src/cli.js` children (2,159 before). An uninstrumented run's user+sys CPU drops by at
  least 150 CPU-s from the same build in child mode, interleaved over two runs per mode.
- test/cli-harness.test.ts's existing cases pass, plus new ones: a call with an env override
  spawns; a call with a fake dir prepended to PATH spawns; `gui` spawns.

### `tumwater history <role> <n>`'s header names a run's session compactions and how many the operator's checkpoints drove, so an operator reading a long run's trail sees it was rewritten mid-run instead of inferring it from the day report (planned 2026-12-03 by the plan role; independent in deliverable of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater history --summary` cut-off-column entry (src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/cli-start.test.ts, test/gui-client-history.test.ts, docs/cli.md) and the `tumwater doctor` cut-off-streak entry (src/run/run-apply.ts, src/ui/status-model.ts, src/doctor/, test/doctor*.test.ts); it shares docs/cli.md's history row with the summary entry, but edits the run-detail header clause while that entry edits the `--summary` clause, and it adds no flag, config key, event field, report line, endpoint or GUI code; touches src/history/run-detail-data.ts src/history/run-detail-render.ts test/run-detail-data.test.ts test/run-detail.test.ts docs/cli.md)

**Goal.** A `run_end` already carries `compactions` (how many completed compactions the run's session wrote) and `checkpointCompactions` (how many of those the operator's own checkpoints drove, pi only). The day report tallies both per role and the dashboard Usage view charts them, but `tumwater history <role> <n>`'s header surfaces every other `run_end` usage field — prompt tokens and their cache share, pre-edit tokens, peak context, the cut-off marker — and neither compaction count. So an operator reading one long run's trail cannot see that its session was rewritten mid-run, or that a checkpoint caused it, without leaving the run and reading the day report's team-wide line.

**Approach.**
- src/history/run-detail-data.ts: add `compactions?: number` and `checkpointCompactions?: number` to `RunDetail`, documented zero-absent like `preEditPromptTokens`/`cutOff` so a run whose end reported none keeps today's exact payload. Add `runCompactionFields(end)` beside `runPromptFields`: `const compactions = end === null ? 0 : nonNegativeNumber(end.compactions, 0);` and `const checkpointCompactions = end === null ? 0 : Math.min(nonNegativeNumber(end.checkpointCompactions, 0), compactions);`, returning each key only when positive. Spread it into `detailFrom`'s `RunDetail` beside `...runCutOffField(end)`.
- src/history/run-detail-render.ts: add `runCompactionCell(d)` beside `runPeakContextCell`: null when `(d.compactions ?? 0) <= 0`; `compactions ${d.compactions}` when `(d.checkpointCompactions ?? 0) <= 0`; otherwise `compactions ${d.compactions} (${d.checkpointCompactions} checkpoint-driven)`. Insert it into `runSummaryCells` after `runPeakContextCell(d)` and before `runModelCell(d)`, and update that function's doc comment to name the cell.
- docs/cli.md's history row: in the run-detail header clause, after the peak-context clause and before the cut-off marker, say the header names the run's session compactions and, when any were checkpoint-driven, that share (`compactions 3 (2 checkpoint-driven)`), dropped when the run reported none.

**Files touched.** src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `compactions: 3, checkpointCompactions: 2`, `renderRunDetail`'s first line contains `compactions 3 (2 checkpoint-driven)` between the `peak ctx` cell and the model cell; with `checkpointCompactions` absent or 0 it reads `compactions 3`; with `compactions` absent or 0 the first line is byte-identical to today's.
- A `checkpointCompactions` larger than `compactions` clamps to the total: `compactions: 5, checkpointCompactions: 9` renders `compactions 5 (5 checkpoint-driven)`.
- `readRunDetail` carries `compactions`/`checkpointCompactions` only when non-zero; the `--json` payload omits both keys for a run whose end reported none and for an in-flight run.
- The dashboard's run detail (`GET /api/run`, which serves `renderRunDetail`) shows the same cell with no GUI change.
- test/run-detail-data.test.ts adds cases beside the pre-edit ones (both fields carried, the checkpoint clamp, and neither key on a compaction-free or in-flight run); test/run-detail.test.ts adds a render case beside the peak-context one asserting the cell's position and the omit-when-zero header.

**Do not.** Change the report's `Compactions by role`/`Checkpoint compactions by role` lines, the `run_end` writer, the pi parser, or the checkpoint tool; add a flag, config key, event field, report line, endpoint or GUI code; or touch src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, src/report/, src/team-cli.ts or the test harness.

### `tumwater history`'s listing marks a run whose pre-queue self-check reverted its whole change, so an operator scanning runs sees discarded work instead of reading it as an ordinary `no change` (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `tumwater history <role> <n>` compactions-cell entry (src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts); it shares docs/cli.md's history row with the compactions entry but edits the listing clause while that entry edits the run-detail header clause, and it adds no flag, config key, event field, report line, summary column or endpoint; touches src/history/history-data.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** A run whose pre-queue self-check's one-turn fix-up reverted the whole change ends `no_change` with `selfCheckReverted: true` on its `run_end` (src/run/run-finalize.ts). The day report's failure digest prices that as its own loss cause, but `tumwater history`'s listing and the dashboard History table render the run as an ordinary `no change` — the same row a genuinely idle run shows. So an operator scanning runs cannot see that the role authored work and threw it away.

**Approach.**
- src/history/history-data.ts: add `selfCheckReverted?: boolean` to `RunRow` beside `cutOff`, documented true-only/omit-when-absent so a run whose end carried no flag keeps today's exact row and `--json` shape. In `runRowFromEnd`, spread `...(e.selfCheckReverted === true ? { selfCheckReverted: true } : {})` beside the `cutOff` spread. In `runRowCells`, build the result cell from the two flags: `eventTypeLabel(row.result)` plus ` (cut off)` when `row.cutOff === true` and ` (self-check reverted)` when `row.selfCheckReverted === true`, in that order when both are set; a row with neither keeps today's bare label.
- src/ui/gui/gui-client-history.ts: in `historyTableHtml`'s Result cell, beside the existing `r.cutOff === true` muted span, add a muted `self-check reverted` span with title `self-check reverted the whole change` when `r.selfCheckReverted === true`, after the cut-off span.
- docs/cli.md's history row: in the listing clause that names the `no change (cut off)` marker, say the listing also marks a run whose `run_end` carried `selfCheckReverted` as `no change (self-check reverted)`, and that `--grep` matches it.

**Files touched.** src/history/history-data.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a `run_end` with `result: "no_change", selfCheckReverted: true`, `runRowCells(row).result` is `no change (self-check reverted)` and `runRowsMatchingGrep([row], "self-check reverted")` keeps it.
- A plain `no_change` run's result cell stays `no change`; a cut-off run stays `no change (cut off)`; a run with both flags reads `no change (cut off) (self-check reverted)`.
- `runRows` carries `selfCheckReverted: true` only when the end set it, and the `--json` row omits the key for a run whose end did not.
- The dashboard History table shows a muted `self-check reverted` marker on that row's Result cell and no marker on the other rows.
- test/history-data.test.ts adds a case beside the cut-off one; test/gui-client-history.test.ts adds a fixture row and asserts the marker appears once.

**Do not.** Change the run-detail header (the in-flight compactions entry owns it), the `--summary` columns, the failure digest, the `run_end` writer, or the self-check itself; add a flag, config key, event field, report line, endpoint or summary column.

### `tumwater history --summary` and its dashboard Summary/By model tables name each group's estimated subscription spend in an `est. cost` column, so a subscription run's real cost of `$0.00` stops reading as free (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `tumwater history <role> <n>` compactions entry (src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md); it overlaps the unclaimed `tumwater history` listing entry only at `RunRow`/`runRowFromEnd` in src/history/history-data.ts, where each adds one optional omit-when-zero field, and at docs/cli.md's single history row, where that entry edits the listing clause and this one the `--summary` clause, so whichever lands second rebases; the compactions entry's Do-not list confines that entry and holds no file for later plans; it adds no flag, config key, event field, report line, endpoint, GUI chart or per-run row cell; touches src/history/history-data.ts src/history/history-render.ts src/ui/gui/gui-client-history.ts test/history-data.test.ts test/cli-history-result.test.ts test/gui-client-history.test.ts docs/cli.md)

**Goal.** A `run_end` on a subscription seam carries `notionalCostUsd` (the API-equivalent spend) and no real `costUsd` — that is the split `usageFragment` and `eventUsage` (src/events/) preserve and the usage report prices as `Estimated by role`/`Estimated by model`. `tumwater history`'s summary reads only `costUsd`, so every subscription run tallies `$0.00` next to its tokens: a role or model that burned a plan's quota is indistinguishable from one that ran free. Name the estimated share in the summary that already groups spend by role and by model, without folding it into real cost.

**Approach.**
- src/history/history-data.ts: add `notionalCostUsd?: number` to `RunRow` beside `costUsd`, documented omit-when-zero like `peakContextTokens` (so a run whose end carried none keeps today's exact row and `--json` shape). In `runRowFromEnd`, `eventUsage(e)` already returns the third number: spread `...(usage.notionalCostUsd > 0 ? { notionalCostUsd: usage.notionalCostUsd } : {})` beside `tokens`/`costUsd`. Add `notionalCostUsd?: number` to `HistorySummaryRow` with the same zero-absent contract, and in `tallyRows` (both the group and `total` accumulators) add a row's notional only when it is set: `if (row.notionalCostUsd !== undefined) t.notionalCostUsd = (t.notionalCostUsd ?? 0) + row.notionalCostUsd;`. `summarizeRunRowsByModel` already passes the extra fields through its `Omit`/spread, so no change there.
- src/history/history-render.ts: `renderSummaryTable` builds its column list at render time. Compute `const showNotional = all.some(({ row }) => (row.notionalCostUsd ?? 0) > 0);`, then insert `"notional"` between `"cost"` and `"time"` only when true, with `colLabel.notional = "est. cost"` and a cell branch `usd(r.notionalCostUsd)` (an undefined value on a sibling row renders `—`, the cut-off/peak guard's dash rule). The `cols` array and `colLabel` map must stay typed from one union so the existing exhaustive cell switch still compiles.
- src/ui/gui/gui-client-history.ts: `summaryTableHtml` computes `const showEst = entries.some((e) => (e.row.notionalCostUsd ?? 0) > 0);` and, only then, emits `<th class='num'>Est. cost</th>` after the Cost header and `<td class='num'>` with the page's `fmtUsd` (a `—` cell when the field is undefined) before the Time cell. Nothing is re-derived: the cells read the server's summary, which already serves the new field.
- docs/cli.md's history row: in the `--summary` clause, after the tokens/cost/run-time sentence, add that a summary whose runs reported subscription spend gains an `est. cost` column between `cost` and `time` (the API-equivalent the report's `Estimated by role`/`Estimated by model` names, never summed into `cost`), dropped when no run reported any.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a run log whose `run_end` carries `tokens: 1000, notionalCostUsd: 0.42` and one that carries no notional field, `runRows` returns the first row with `notionalCostUsd: 0.42` and `costUsd: 0`, and the second with no `notionalCostUsd` key; `tumwater history --json` prints that key for the first row only.
- `summarizeRunRows` of those rows gives the carrying role and the `total` row `notionalCostUsd: 0.42`, while a role whose rows carry none has no key; a row set with no notional anywhere leaves the existing `deepEqual` totals objects unchanged.
- `renderSummary` of a notional-carrying row set prints an `est. cost` header between `cost` and `time`, `$0.42` on the carrying role's line and on `total`, and `—` on a role with none; `renderSummary` of the existing notional-free fixture prints exactly today's lines (the current test/cli-history-result.test.ts summary assertions stay unedited and pass).
- `tumwater history --summary --by model` on rows from two models with notional `0.42` and `0.08` prints one `est. cost` cell per model with its own amount, not the window total twice.
- The dashboard Summary and By model tables add the `Est. cost` header and its cells only when the served summary carries any notional; with none the header set stays exactly today's twelve (the existing gui-client-history summary header loop passes unedited).
- `tumwater start --for`'s window summary prints the same table through `renderSummary` and its `--json` document carries `notionalCostUsd` on a role/total once a run reported it, with no change to the no-notional shape.
- test/history-data.test.ts adds a row/summary case; test/cli-history-result.test.ts adds the text case beside the existing summary test; test/gui-client-history.test.ts adds a summary fixture with notional and asserts the header and one cell.

**Do not.** Change what `costUsd` means, fold notional into it, or touch the per-run listing's usage cell, the run-detail header, the report code, the `run_end` writer, or `usageText`; add the column unconditionally (the zero-absent rule is what keeps every notional-free window byte-identical); add a flag, config key, event field, report line, endpoint, or a new `--json` wrapper.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
