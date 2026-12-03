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

### `tumwater-team status` names a claim-less idle role's cut-off streak, so a run reading its team can tell a context-ceiling episode from an ordinary no-change run (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the remote-tracking ci-ref entry (src/observer/remote-ci.ts, src/observer/remote-ci-watch.ts, src/orchestrator/orchestrator-poll.ts, test/remote-ci.test.ts, test/remote-ci-watch.test.ts, docs/invariants.md) and the dashboard cut-off-runs chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); none names src/team-cli.ts, test/team-cli.test.ts or docs/how-it-works.md's `tumwater-team` paragraph, and this entry adds no CLI flag, config key, event type, status field, endpoint or dashboard surface; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)
**Goal.** A run truncated at its model's context ceiling ends `no_change` with `run_end.cutOff: true`, so `RunnerState.cutOffStreak` counts the episode while `noChangeStreak` counts the same runs as ordinary no-change ones. `tumwater status`'s resting cell already reads ` · cut off ×N` (via `restingStreakSuffix` in src/ui/status-model.ts, threshold 2), and the dashboard's role rows mirror it. `tumwater-team status` — the compact view a *run* reads to see what its siblings are doing — shows only `last: no change 5m ago` for that same role, so a sibling cannot tell a window-burning cut-off episode from a benign idle run.
**Approach.**
- src/team-cli.ts: widen `lastOutcomeText`'s row parameter with `cutOffStreak?: number` and, after the `last: <label><age>` fragment is built, append ` · cut off ×N` when `(row.cutOffStreak ?? 0) >= 2`, using the same two-or-more threshold and wording as `restingStreakSuffix`. A value of 0, 1, or an absent field appends nothing, so today's line stays byte-identical. The number is not free text, so it crosses no new terminal boundary.
- Both existing call sites (the gate-held branch and the ordinary claim-less branch) already hand `lastOutcomeText` the whole `StatusRoleRow` (`RunnerState` carries `cutOffStreak`), so no caller changes; the suffix rides before the existing ` · next run: …` fragment so an idle role reads `last: no change 5m ago · cut off ×2 · next run: 10m`.
- docs/how-it-works.md: in the `tumwater-team` paragraph, after the sentence naming each claim-less role's `last outcome and how long ago`, add that the line also names ` · cut off ×N` when the role's consecutive cut-off streak stands at two or more (the status table's resting-cell threshold and wording), so a run reading its team sees a context-ceiling episode rather than an ordinary no-change run.
- No `src/ui/status-payload.ts`, `src/status/`, `src/ui/status-model.ts` or GUI change: the field already rides the snapshot, and the status table and role drawer already render the streak.
**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- Given a claim-less idle `feature` row with `lastResult: "no_change"`, `lastRunEndedAt` five minutes ago and `cutOffStreak: 2`, `tumwater-team status` prints exactly `feature — idle — last: no change 5m ago · cut off ×2`.
- With that role also due a next run (`nextRunAt` ten minutes out), the line reads `feature — idle — last: no change 5m ago · cut off ×2 · next run: 10m`; the cut-off fragment sits between the last outcome and the next-run fragment.
- The same row with `cutOffStreak: 1` or `cutOffStreak` absent prints `feature — idle — last: no change 5m ago` (or with only its next-run suffix), exactly as today; a `cutOffStreak: 3` row prints ` · cut off ×3`.
- A running role, a role holding a claim, and a gate-held role with `cutOffStreak: 2` keep every existing fragment and gain the cut-off suffix on their `last:` clause where one is shown; `tumwater-team runs` and every other status line render unchanged.
- test/team-cli.test.ts adds one case beside `a claim-less role names its last outcome and age`, and its existing assertions (including the exact held, quiet-hours and next-run lines) pass unchanged.
**Do not.** Add or change a `no change ×N` suffix, change `rolePhase`/`restingStreakSuffix` or the status table's threshold, add a status-payload field or GUI element, chart or alert, touch the `tumwater-team runs` view or its 4 KB bound, or reorder the existing header and role fragments.

### `tumwater-team runs` names each recent run's model selector, so a run reading its team sees a sibling's fallback, override, or other backend instead of only its result and duration (planned 2026-12-02 by the plan role; independent in deliverable of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; it shares src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md with the waiting `tumwater-team status` cut-off-streak entry, but touches `runLine`/the `runs` view and its test case, and edits the `tumwater-team runs` sentence, while that entry touches `lastOutcomeText`/the status view and the status sentence, so whichever lands second rebases; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)
**Goal.** `tumwater-team runs` prints one line per recent completed run with the stamp, role, `#<run>`, result, duration and detail. `tumwater history` already prints the model selector each run's `run_start` named (`RunRow.model` — a per-role override, a fallback, or the primary), but the compact team view drops it, so a run reading its team cannot tell that a sibling's last work ran on a fallback or a different backend rather than the configured model.
**Approach.**
- src/team-cli.ts: in `runLine`, append ` · <model>` between the result and the duration when `row.model` is non-empty, passing it through `displayText` (the same control-strip and `TEXT_MAX` squash the detail already gets). A null or empty model appends nothing, so a run whose start sits outside the scanned log keeps today's exact line.
- Extend the `runLine` doc comment, the `USAGE` `runs` line, and the file header's `runs` description to say a run names the model selector it started on when the log holds its start.
- docs/how-it-works.md: in the `tumwater-team runs` parenthetical, after the duration clause, add that each line also names the model selector the run started on when the log holds its `run_start`.
- No change to `RunRow`, `readRunRows`, `runRowCells`/`runRowLine`, `tumwater history`, the dashboard, or any flag: the model already rides every `RunRow`.
**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- Given a `run_start` at `T` whose `model` is `claude/claude-opus-5-5` and its `run_end` at `T + 90_000` for `feature #1` with result `changed` and summary `first`, `tumwater-team runs` prints `<local stamp of T + 90_000> feature #1 changed · claude/claude-opus-5-5 · 90s — first`: the model sits between the result and the duration.
- A run whose `run_start` carries no model, and a run whose start is outside the scanned log (the existing duration test's `#3` and `#2` rows), print exactly the lines they print today — no empty or placeholder fragment.
- A model selector containing terminal control characters, or longer than 100 characters, is stripped and squashed the way the detail is, and the view's existing 4 KB cut is unchanged.
- `tumwater-team status` output and every existing `test/team-cli.test.ts` assertion (including the exact runs-duration and status lines) are unchanged; one new case beside `runs names each run's duration between the result and the detail` covers the model fragment and the no-model rows.
- `tumwater help`/the command's usage and docs/how-it-works.md both name the model fragment on `tumwater-team runs`.
**Do not.** Add a `--model` filter, `--json` form or new flag; change `RunRow`, `readRunRows`, `tumwater history`'s rows or columns, the status view, the 4 KB bound, or the order of the existing result/duration/detail fragments beyond inserting the model between result and duration.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
