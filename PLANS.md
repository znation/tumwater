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

### `tumwater-team status` names a pending scheduled wake, so a run reading its team knows why a role's `next run` countdown may be cut short (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md); it shares src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md with the waiting `tumwater-team runs` model-selector entry (`runLine`) and the `tumwater-team status` cut-off-streak entry (`lastOutcomeText`), but touches only `statusLines`'s header template plus one new case beside the scheduled-stop header case, adds no role-line fragment, and changes no import beyond adding `wakeBadge` to the existing `./ui/badges.js` line; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status`'s header names a paused team, a scheduled stop, a configured quiet-hours window, the running build, the daily budget, bootstrap progress, main's check and the merge queue. `tumwater status`'s own header additionally names a pending scheduled wake as ` · wake scheduled in 3m (ci)` (`wakeBadge` in src/ui/badges.ts), and the dashboard role rows name each role's own ` · wake in 3m`. The run-facing team view shows nothing about a pending wake, so an idle sibling's `next run: 10m` reads as its earliest possible start even when an operator's `tumwater wake --in 3m --role ci` will start it sooner — and a run cannot see that a wake is about to fire at all. `wakeBadge`'s own doc comment states the gap: a scheduled wake is otherwise invisible between the CLI writing it and the consumer applying it.

**Approach.**
- src/team-cli.ts: add `wakeBadge` to the existing named import from `./ui/badges.js`. In `statusLines`, build `const wake = wakeBadge(snap.scheduledWake, now);` beside the `pause`/`stop`/`quiet` locals, and interpolate `${pause}${wake}${stop}${quiet}` in the header template. `wakeBadge` already carries its leading ` · `, renders `(roles.join(", "))` with the marker's own role ids, and returns `""` when no wake stands or its deadline is at or before `now`, so a team with no pending wake keeps today's header byte-identical. Placing it directly after `pause` matches `tumwater status`'s `headerScheduleSpans` order (pause, wake, quiet).
- Update `statusLines`'s doc comment (the clause naming the header's pause and scheduled-stop fragments), the module doc's `status` subcommand description, and the `USAGE` `status` sentence to name a pending scheduled wake beside the pause and scheduled-stop markers.
- docs/how-it-works.md: in the `tumwater-team` paragraph's `tumwater-team status` parenthetical, in the header list that currently reads "the team's pause and a scheduled stop", also name a pending scheduled wake, with the sample `wake scheduled in 3m (ci)`.
- No change to `StatusSnapshot`, `status-data.ts`, `wakeBadge`, the role lines, the `runs` view, or any flag: `scheduledWake` already rides the status poll and `status --json`, and the header alone names the wake's roles.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- With a scheduled-wake marker under `scheduledWakeDir(root)` (the `wake --in` file: `{ at, roles: ["ci"], notBeforeMs: now + 3 * 60_000 }`, the shape `operator-requests.test.ts` writes), `tumwater-team status`'s first line matches `^team: \w+ · wake scheduled in .* \(ci\) · ` and still ends `· main check … · merge queue: N`.
- With no wake marker, and with a marker whose `notBeforeMs` is already past (or absent — the immediate reading), the header is byte-identical to today's: the existing exact-header assertions (bootstrap, budget, quiet-hours, timed/indefinite pause, scheduled-stop) pass unchanged.
- With a team pause and a pending wake together, the header reads the pause fragment first, then the wake fragment, then any scheduled-stop and quiet-hours fragments.
- The wake fragment is the snapshot's own: the same `scheduledWake` prints the same ` · wake scheduled in … (<roles>)` text `tumwater status` prints; the 4,096-byte cut and every role and queued line are unchanged.
- test/team-cli.test.ts adds one case beside `status header names a scheduled stop: stops in <duration> while live, stopping once past`; no existing assertion changes.

**Do not.** Add `wakeBadge` to role lines or a second wake wording; change `wakeBadge`, `StatusSnapshot`, `status-data.ts`, `tumwater status`, the dashboard, the `runs` view or the 4 KB bound; or add a flag, config key, event or status field.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
