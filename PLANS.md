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

### `tumwater doctor` warns when a role keeps losing runs to the pre-queue self-check, naming the role's reverted streak and the fix, so an operator sees a role whose changes keep being discarded instead of reading a run of quiet `no change`s (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater history <role> <n>` billing-cell entry (src/history/run-detail-data.ts, src/history/run-detail-render.ts, test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md), and the `tumwater-team runs` self-check-reverted suffix entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md); it adds one observational RunnerState counter and one doctor row, and no flag, config key, event field, status cell, GUI surface, report line or backlog column; it is the sibling of the landed `cut-off streaks` doctor row, which reads the same kind of persisted streak; touches src/runner/runner-state-types.ts src/runner/runner-state-load.ts src/run/run-apply.ts src/doctor/doctor-holds.ts src/doctor/doctor.ts src/doctor/doctor-check-names.ts test/run-apply.test.ts test/doctor-holds.test.ts test/doctor.test.ts)

**Goal.** A run whose pre-queue self-check's one-turn fix-up cannot close its findings reverts the whole change and ends `no_change` with `selfCheckReverted: true` (src/run/run-stage.ts), and the unclosed finding is filed as one deduped BUGS.md entry. Each reverted run still burns its whole authoring spend, and a role can repeat this for hours while the filed bug waits behind other work — but nothing counts the repetition: `tumwater history` marks one run, the failure digest prices the loss per episode, and `tumwater doctor`'s `cut-off streaks` row counts only context-ceiling losses. Count consecutive self-check-reverted runs per role, like `cutOffStreak`, and warn from doctor when the count shows a pattern, naming the fix the role's filed bug already holds. Two or more is the bar: one revert is ordinary, as `CUT_OFF_STREAK_WARN` treats a cut-off.

**Approach.**
- src/runner/runner-state-types.ts: add `revertedStreak?: number` beside `cutOffStreak`, documented as the consecutive runs whose pre-queue self-check fix-up reverted the whole change (`selfCheckReverted`), observational only — read by the doctor's `self-check reverts` row, never by scheduling — reset by any outcome that is not a reverted run, and absent on older states reads as 0.
- src/runner/runner-state-load.ts: heal it beside `cutOffStreak` with `healOptionalNumber(s, "revertedStreak");`, so a corrupt persisted value reads as 0 rather than defeating the threshold.
- src/run/run-apply.ts: add `export const REVERTED_STREAK_WARN = 2;` beside `CUT_OFF_STREAK_WARN`, with the same "two is a pattern, one is ordinary" rationale; in `applyRunStreaks`, after the cut-off line, set `s.revertedStreak = bumpOrResetStreak(s.revertedStreak, outcome.selfCheckReverted === true);` with a comment saying a reverted run is also a `no_change` but only the discarded-work subset grows this count; extend `bumpOrResetStreak`'s doc comment to name the reverted streak among the counters that share it.
- src/doctor/doctor-holds.ts: add `export function checkSelfCheckRevertStreaks(root, config)` beside `checkCutOffStreaks`. It returns `uncheckedConfigOutcome()` for an undefined config, `okOutcome("no role losing runs to its own self-check")` when no enabled role reaches the bar, and otherwise a `warnOutcome` of `reverted run after run: ` + one phrase per hit joined by `; `, each phrase `` `${roleLabel(s.role)}: ${s.revertedStreak} consecutive runs reverted by the pre-queue self-check` ``, followed by a fix clause naming the run's filed bug: ` — fix the finding the run's filed bug names, or give the role a smaller task`. Load states through `loadRunnerStates`, as the neighbouring checks do.
- src/doctor/doctor.ts: register the step in `doctorSteps` right after `cut-off streaks`, `{ name: "self-check reverts", run: () => checkSelfCheckRevertStreaks(root, config) }`.
- src/doctor/doctor-check-names.ts: add `"self-check reverts"` to `DOCTOR_CHECK_NAMES` immediately after `"cut-off streaks"`, so the CLI accepts the row name and the completion offers it.

**Files touched.** src/runner/runner-state-types.ts, src/runner/runner-state-load.ts, src/run/run-apply.ts, src/doctor/doctor-holds.ts, src/doctor/doctor.ts, src/doctor/doctor-check-names.ts, test/run-apply.test.ts, test/doctor-holds.test.ts, test/doctor.test.ts.

**Acceptance criteria.**
- `applyRunOutcome` on a `no_change` outcome carrying `selfCheckReverted: true` sets `revertedStreak` to 1, and a second such run sets it to 2; a following plain `no_change` (no flag), and each of a `changed`, `queued`, `error`, `skipped` and `cutOff`-only outcome, resets it to 0.
- A loaded state file holding `"revertedStreak": "3"` (or a negative or `NaN`) reads `revertedStreak: 0`; a state with the key absent reads 0 and saves without errors.
- `checkSelfCheckRevertStreaks` with a v2 state at `revertedStreak: 2` returns a `warn` whose detail names the role label, `2 consecutive runs reverted by the pre-queue self-check`, and the fix clause; one at 1, at 0, or with no key returns the `ok` detail `no role losing runs to its own self-check`; an undefined config returns the `not checked — tumwater.json unreadable` outcome.
- `runDoctor`'s composed report lists the row `self-check reverts` immediately after `cut-off streaks`, and `tumwater doctor "self-check reverts"` (quoted, as the other multi-word check names are) runs exactly that row.
- test/run-apply.test.ts adds the reverted-streak cases beside its existing no-change and skip-streak cases; test/doctor-holds.test.ts adds the three `checkSelfCheckRevertStreaks` cases beside the `checkCutOffStreaks` ones; test/doctor.test.ts's expected report-order array gains `self-check reverts` after `cut-off streaks` (its `DOCTOR_CHECK_NAMES`-minus-conditional comparison stays green).

**Do not.** Emit a warning event when the streak crosses the bar, add a status/team-CLI cell or GUI surface, a report line, a `--json` field, a flag or a config key; count plain `no_change` runs, change what `selfCheckReverted` means or how the self-check files its bug; read the event log instead of the persisted counter; or expose `revertedStreak` in the status payload.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
