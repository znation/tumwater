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

### The failure digest's `Time and spend by outcome` cells name each cell's median run duration beside its summed hours and cost, so an operator sees whether an outcome's time came from a few long runs or many short ones (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting dashboard Usage `Failed runs` tile (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-styles.ts, test/gui-report.test.ts) and the waiting report `**Totals:**` failed-run cell (src/report/report-data.ts, src/report/report-render.ts, src/report/report-types.ts, test/report.test.ts, test/report-data.test.ts, docs/cli.md's `report` row): none names src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts or test/failure-render.test.ts; it reads the already-landed `run_end.durationMs` and `run_start`-pairing span the cell's `ms` already sums, adds no report line, chart, status cell, event field, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `report` row in its `--failures` clause, not the waiting entry's totals clause)

**Goal.** The failure digest's `Time and spend by outcome` table prices each role's merged, no-change and error-or-blocked runs as summed agent-hours and dollars, but a cell reading `6.0 h` cannot tell a few multi-hour runs from many short ones. The `history --summary` tables now name each group's median run duration, and the digest already reads each run's attested span (`runDurationMs`). Add each cell's median run duration to that cell, after its summed time and spend.

**Approach.**
- src/failure/failure-time-spend.ts, `runDurationMs`: return `number | null` — the run_end's own `durationMs` when it carries one, else the `runSpanMs` start→end pairing, else `null` when the start rotated out and no span is attested (today's `0` conflates that absence with an instant run). Its caller adds `durationMs ?? 0` to the cell's `ms`, so every existing sum, cost, count and rank stays identical; only an attested span is recorded for the median.
- src/failure/failure-time-spend.ts, `SpendCell`: add optional `medianMs?: number`, documented as the lower median (`lowerMedian` from ../collections.js) of the cell's attested run spans, absent when the cell has no attested span, so a cell whose starts all rotated out keeps today's exact public shape. Collect the spans in a private draft cell (a `SpendCell` plus a `spans: number[]` field) and emit a plain `SpendCell` from it, so `timeSpend`'s public JSON never carries the sample array; the empty cell starts with `spans: []`. The `tally` helper keeps its current signature — push the span at the call site, then pass `durationMs ?? 0` as today.
- src/failure/failure-render.ts, `spendCell`: after the estimated-spend suffix, append ` · ${durationLabel(cell.medianMs)} median` when `medianMs !== undefined` (import `durationLabel` from ../text/duration.js), so a cell with runs 1h, 2h and 3h reads `6.0 h · $0.30 · 2h median` and a zero-run cell stays `—`. A cell with runs but no attested span keeps its current text, e.g. `0.0 h · $0.00`.
- docs/cli.md, the `report` row's `--failures` clause: after "each role's time and spend by outcome", state that each cell appends its lower median run duration as ` · 2h median` after the spend when at least one of its runs' spans is attested, absent when none is, and that the median is never added to the summed hours.
- Tests: test/failure-time-spend.test.ts — a `timeAndSpend` case with one role's error cell holding spans 1h, 2h, 3h asserts `medianMs` 2h (the lower median) and `ms` 6h; a case whose runs have no `run_start` and no `durationMs` asserts `medianMs` is absent while `runs` and `ms` still fold; update the existing cell `deepEqual` expectations that now carry `medianMs` (they use durations) and keep a no-attested-span cell's exact shape. test/failure-render.test.ts — a written-log digest asserts the exact table line with `6.0 h · $0.30 · 2h median`; a digest whose only error run has no start asserts `0.0 h · $0.00` with no median; `report --failures --json` carries `medianMs` on an attested cell and omits it on an unattested one.

**Files touched.** src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given one role's error-class cell with three runs whose attested spans are 1h, 2h and 3h and $0.30 total cost, the `Time and spend by outcome` cell reads `6.0 h · $0.30 · 2h median`, and its `--json` `medianMs` is 7200000.
- Given a cell whose runs carry neither `durationMs` nor a paired `run_start`, the cell reads `0.0 h · $0.00` and its JSON cell has no `medianMs` key; an empty class stays `—`.
- A merged or no-change cell gains the same ` · <duration> median` suffix from its own attested spans, and the table's rows, column order and header stay exactly as today.
- The `Top loss causes by time` and `Top loss causes by spend` lines, the `Outcome by role` table, every other digest section, and each cell's summed hours, cost and estimated suffix keep their current text.

**Do not.** Add the median to the loss-cause lines or any other table, section, report line or dashboard surface; change `SpendCell.runs`/`ms`/`costUsd`/`notionalCostUsd`'s arithmetic, the ranking, `OUTCOME_CLASS`, or the queued→merge-outcome join; or add an event field, CLI flag, config key, endpoint or doctor row.

### The dashboard team view's `Merged today` tile sub-line names the day's merge-failure count beside its work/maintenance split, so an operator watching the default view sees changes bouncing off the merge gate even when no run ended in error (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting failure-digest median entry (src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md's `report` row): neither names src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts or docs/how-it-works.md; it reads the already-landed `ReportTotals.mergeFailed` that GET `/api/report?days=1` already returns and the day report's `of which merge runs` line already names, adds no `/api/report` or `/api/status` payload field, report line, CLI output, chart, tile, event field, CLI flag, config key, endpoint or doctor row, and leaves the `Failed today` tile's error-class count alone — a merge failure is not a failed run)

**Goal.** The team view's `Merged today` tile names the day's commits and, below them, its features done, bugs fixed and work/maintenance split. A day whose changes keep failing the merge gate looks quiet there: a `merge_failed` event is not a `run_end`, so the `Failed today` tile stays at zero while commits stop landing. Name the day's merge-failure count on the `Merged today` sub-line, from the `mergeFailed` total the same `/api/report?days=1` payload already carries.

**Approach.**
- src/ui/gui/gui-client-team.ts, `renderStats`: beside `const failed = ...`, derive `const mergeFailed = t ? Number(t.mergeFailed) || 0 : 0;`. In the `Merged today` tile's `sub`, append ` · ` + `plural(mergeFailed, "merge failure")` after `workSplit(t)` only when `mergeFailed > 0`, inside the existing `esc(...)`. A totals object with no `mergeFailed` key or a zero count keeps the sub-line byte-identical, and a missing `today` keeps `counting…`.
- docs/how-it-works.md, the paragraph naming the `Backlog` and `Failed today` tiles: add that the `Merged today` tile's sub-line names the day's merge-failure count beside the work/maintenance split, and that a merge failure is not counted as a failed run.
- test/gui-client-team.test.ts, beside the `Merged today` work/maintenance case: a totals object with `mergeFailed: 2` asserts the exact sub-line `4 features done · 2 bugs fixed · 2 work / 3 maintenance · 2 merge failures` and the value `5 commits`; a totals object with `mergeFailed` absent and one with `mergeFailed: 0` assert the current sub-line unchanged; a day with `mergeFailed: 2` and `failedRuns` 0 asserts `Failed today` still reads `0 failed runs`.

**Files touched.** src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a day report whose totals carry `commits` 5, `featuresDone` 4, `bugsFixed` 2, `workCommits` 2, `maintenanceCommits` 3 and `mergeFailed` 2, the team view's `Merged today` value reads `5 commits` and its sub-line reads `4 features done · 2 bugs fixed · 2 work / 3 maintenance · 2 merge failures`.
- Given the same totals with no `mergeFailed` key, and again with `mergeFailed` 0, the `Merged today` sub-line is exactly the current `4 features done · 2 bugs fixed · 2 work / 3 maintenance`.
- Given a day with `mergeFailed` 2 and `failedRuns` 0, the `Failed today` tile still reads `0 failed runs`, and every other tile's label, value, sub-line and order is unchanged.
- Before the first `/api/report?days=1` response, the `Merged today` tile still reads `—` and `counting…`.

**Do not.** Change the `Merged today` value or its `history` route, the `Failed today` tile or its `failedRuns` count, the report's `of which merge runs` line or any other CLI line, `/api/report`/`/api/status` payloads, the Usage view, a chart, an event field, a CLI flag, a config key, an endpoint or a doctor row; or count a merge failure as a failed run.

### Each `tumwater backlog --json` plan and bug row names its own eligibility hold and the role working on it, matching `plan --list --json` and `bug --list --json`, so a filtered combined backlog document needs no parallel arrays (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting failure-digest median entry (src/failure/failure-time-spend.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md's `report` row `--failures` clause) and the in-flight dashboard `Merged today` sub-line entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts, docs/how-it-works.md): none names src/backlog/backlog-render.ts, test/backlog-render.test.ts or docs/cli.md's `backlog` row; it reuses the already-landed `backlogHolds`/`backlogInProgress` values the command already passes `positionBacklog`, adds no hold rule, event field, payload key, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `backlog` row, a different row from the waiting entry's `report` row)

**Goal.** `tumwater backlog --json` prints `plans`, `bugs` and `questions` rows with `position`, `title`, `body` and (when the heading is stamped) `since`/`ageDays`, plus top-level `holds` and `inProgress` arrays parallel to `plans`/`bugs`. The per-list forms already put the same facts on each row: `plan --list --json` and `bug --list --json` rows carry `hold` and `inProgress` directly. A script reading one filtered combined document must zip those parallel arrays by index, and a consumer that filters, slices or reorders rows silently mis-associates them. Name each plan and bug row's own hold and claimed runner so the combined document is self-describing.

**Approach.**
- src/backlog/backlog-render.ts, `PositionedEntry`: add `hold: EntryHold | null` and `inProgress: string | null` (the `EntryHold` type this file already imports), documented as the same values `activeListJson` puts on a `plan`/`bug --list --json` row: `hold` null when no hold keeps the entry from being picked, `inProgress` the claiming runner id or null.
- `positionBacklog`: in the existing per-section maps, build each plan row with `hold: view.holds?.plans[i] ?? null` and `inProgress: view.inProgress?.plans[i] ?? null`; build each bug row from `view.holds?.bugs[i]` and `view.inProgress?.bugs[i]` the same way. Questions keep their current shape — no `hold`, no `inProgress` — since they carry neither. The top-level `holds`/`inProgress` fields pass through the existing `...view` spread unchanged, so current consumers keep working. `readyBacklog`, `heldBacklog` and `grepBacklog` need no change: they pick entries (and so their new fields) by the same kept indexes, and they already re-pick the parallel arrays consistently.
- docs/cli.md, the `backlog` row: after the `inProgress` key clause, state that each plan and bug row also carries that row's own `hold` (the eligibility hold, or null) and `inProgress` (the claiming runner id, or null), so a filtered row needs no parallel arrays; questions carry neither; the parallel `holds`/`inProgress` arrays still print.
- Tests, test/backlog-render.test.ts: update the exact key-order assertions that list a plan row's keys to include `hold` and `inProgress` in their emitted order; add a view whose plans are one eligible and one refused (`hold: "refused"`) and whose bug is claimed by `bugfix-2`, asserting each row's own values and that the question row has neither key; assert that after `grepBacklog` keeps only the claimed bug, its row still carries the unfiltered `position` and `inProgress: "bugfix-2"`, and that after `readyBacklog` drops the refused plan its kept rows carry `hold: null`. A bare view passed no `holds`/`inProgress` yields `hold: null` and `inProgress: null` on each plan/bug row.

**Files touched.** src/backlog/backlog-render.ts, test/backlog-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given PLANS.md holding one eligible plan and one plan carrying a `**Refused …**` note, and BUGS.md holding one bug claimed by `bugfix-2`, `tumwater backlog --json` prints both plan rows and the bug row with their own `hold` (`null`, `"refused"`) and `inProgress` (the bug row `"bugfix-2"`, the plans `null`), while the top-level `holds` and `inProgress` arrays still print as today.
- Given a `--grep` or `--ready`/`--held` document that keeps only some rows, each kept plan or bug row still carries the values its own entry had before filtering and its unfiltered `position`; no row's values come from another row's index.
- Each plan and bug row keeps `position`, `title` and `body`, gains `hold` and `inProgress`, and still carries `since`/`ageDays` only when its heading is stamped; every question row keeps exactly its current keys.
- `tumwater backlog` prose (including `-f/--follow`) and `plan --list --json`/`bug --list --json` print exactly as today.

**Do not.** Change how a hold or claim is computed or worded, the top-level `holds`/`inProgress` arrays, the per-list JSON, the dashboard `/api/backlog` payload or the status payload, the prose renderers or the filters, or add a CLI flag, config key, endpoint or doctor row.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
