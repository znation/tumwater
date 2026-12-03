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

### `tumwater history <role> <n>`'s trail header names the run's billing in a `billing subscription` / `billing API` cell, so an operator reading a `$0.00` subscription run sees it was paid for by a plan instead of reading as a free run (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting `tumwater history --summary` est. cost entry (src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts); it shares docs/cli.md's history row with that entry, but edits the run-detail header clause while that entry edits the `--summary` clause, and shares no src/history file with it (run-detail-data.ts and run-detail-render.ts are free — the compactions entry landed); it adds no flag, config key, event field, report line, summary column, listing cell, endpoint or GUI chart; touches src/history/run-detail-data.ts src/history/run-detail-render.ts test/run-detail-data.test.ts test/run-detail.test.ts docs/cli.md)

**Goal.** A `run_end` on a subscription or API-billed seam carries `billing` (`"subscription"` or `"api"`) and the backend that reported it, written by `logRunEnd` (src/run/run-finalize.ts) from `RunUsage`. The run trail header shows the run's usage, tokens, duration and model but not how it was paid for, so a claude subscription run whose `costUsd` is `0` reads the same as a genuinely free run. Name the billing mode the backend itself reported, on the header an operator already opens from `tumwater history <role> <n>` and the dashboard trail.

**Approach.**
- src/history/run-detail-data.ts: add `billing?: "subscription" | "api"` to `RunDetail` beside `model`, documented absent when the run reported none (so an old or pi run keeps today's exact payload and `--json` shape). Add a module-private `runBillingField(end)` returning `Pick<RunDetail, "billing">`; it returns the key only when `end?.billing` is exactly `"subscription"` or `"api"`, so a torn, missing, or unknown value contributes nothing. Spread it in `detailFrom` beside `...runCutOffField(end)`, and list it in that function's doc comment.
- src/history/run-detail-render.ts: add `runBillingCell(d)` returning `billing subscription` or `billing API`, or `null` when `d.billing` is absent. Insert it in `runSummaryCells` after `runUsageCell` and before `runPromptCell`, and extend the cell-order doc comments. The model cell already names the backend-selector the run started on, so the cell does not repeat `agent`.
- docs/cli.md's history row: in the `tumwater history <role>` header clause, after the usage sentence, add that a run whose backend reported a billing mode names `billing subscription` or `billing API`, and that a run reporting none omits the cell.

**Files touched.** src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a run whose `run_end` carries `tokens: 1200, costUsd: 0, billing: "subscription"`, `readRunDetail` returns `billing: "subscription"`; the same run with `billing: "api"` returns `"api"`; a run whose end carries neither, or a non-string or other value, leaves the `billing` key out.
- `renderRunDetail` of the subscription run puts `billing subscription` after the usage cell and before the prompt/model cells on the header line; the API run prints `billing API`; a run without a billing field renders exactly today's header (the existing render test's assertions stay unedited and pass).
- `tumwater history <role> <n> --json` prints `"billing":"subscription"` on that run and omits the key on the no-billing run, with no other payload change.
- The dashboard run trail, which serves the same pre-rendered `renderRunDetail` text, shows the same cell with no GUI code change.
- test/run-detail-data.test.ts adds the field cases beside the model case; test/run-detail.test.ts adds the header case and the `--json` case beside the existing run-detail cases.

**Do not.** Read the subscription account file, infer billing from `costUsd`, `notionalCostUsd`, the model selector or the config, or name the reporter's `agent` (the model cell already carries the backend-qualified selector); add the cell when the run reported no billing, or change the listing rows, the summary table, the report, the `run_end` writer, or `usageText`.

### `tumwater-team runs` marks a run whose pre-queue self-check reverted its whole change with a ` (self-check reverted)` suffix, so a run reading its team sees a sibling discarded its work instead of taking the `no_change` at face value (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater history --summary` est. cost entry (src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts), and the `tumwater history <role> <n>` billing-cell entry (src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts); it reads the already-landed `RunRow.selfCheckReverted` without changing history code, adds no flag, config key, event field, status field, report line or dashboard surface, and touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** A run can end `no_change` because its pre-queue self-check could not close its findings and reverted the whole change; `run_end` carries `selfCheckReverted: true` for it, and `tumwater history`'s result cell already appends ` (self-check reverted)`. `tumwater-team runs` reads the same `RunRow` but appends only the cut-off suffix, so the team-context view shows that discarded run as an ordinary `no_change` — the one surface a run uses to read its siblings' recent work is the one that hides the loss.

**Approach.**
- src/team-cli.ts: in `runLine`, add `const reverted = row.selfCheckReverted === true ? " (self-check reverted)" : "";` and place it after the existing `cutOff` fragment and before the model fragment, matching `runRowCells`' result order (` (cut off)` then ` (self-check reverted)`). Update the module docblock's `runs` description, the `USAGE` runs sentence, and `cmdRuns`'s doc comment where they name the suffixes, so the comment and the printed line cannot disagree.
- docs/how-it-works.md: in the `tumwater-team` paragraph, extend the `tumwater-team runs` sentence beside its cut-off suffix: a run whose `run_end` was reverted by the pre-queue self-check carries ` (self-check reverted)`, the same suffix `tumwater history`'s result cell appends.
- test/team-cli.test.ts: add a case beside the existing "runs marks a cut-off run with the history suffix" case, using a `run_end` with `result: "no_change", selfCheckReverted: true` and a sibling without the flag, asserting the exact two lines. Add one case covering a `run_end` carrying both `cutOff: true` and `selfCheckReverted: true`, asserting `(cut off) (self-check reverted)` in that order.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a run whose `run_end` carries `result: "no_change", selfCheckReverted: true` and one whose `run_end` carries the same result without the flag, `tumwater-team runs` prints the first line as `<time> <role> #<n> no_change (self-check reverted) ...` and the second with no suffix.
- Given a `run_end` carrying both `cutOff: true` and `selfCheckReverted: true`, the line reads `... no_change (cut off) (self-check reverted) ...`; a `run_end` carrying only `cutOff: true` keeps today's ` (cut off)` line unchanged (the existing cut-off test stays unedited and passes).
- `tumwater-team runs --role <id> -n <n>` still filters and bounds the same rows, and no other view's line changes.
- test/team-cli.test.ts gains the two cases; docs/how-it-works.md's `tumwater-team runs` sentence names the new suffix and its source flag.

**Do not.** Change `src/history/` or the `RunRow` shape, add the suffix for any other result, infer the reversion from a `no_change` result alone, reorder the existing cut-off/model/duration fragments, or touch `tumwater-team status`, the dashboard, the report, or the `run_end` writer.


## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
