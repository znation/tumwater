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



### `tumwater-team status` names the configured quiet-hours window in its header — `quiet 23:00-07:00`, or `quiet until 07:00` while it holds — so a run reading its team sees why idle roles start no new runs instead of reading a bare `running` header (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the `tumwater role <id>` instructions-length entry, which takes src/roles/role-render.ts, src/ui/gui/gui-client-drawer-config.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row, and the `tumwater principles` entry, which takes src/cli/cli-principles-command.ts, src/cli.ts, src/cli/cli-help-text.ts, test/cli-principles-command.test.ts, docs/cli.md's new row and docs/how-it-works.md's Prompts paragraph; this entry takes none of those files and edits a different docs/how-it-works.md paragraph; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status` already names the two team-wide holds an operator sets from
outside — a team pause (`paused`, with its countdown and reason) and a scheduled stop — but
not the third: a configured `quietHours` window, during which the gate starts no new role
runs. Both surfaces that show the team header do not agree today: `tumwater status` renders
`quietBadge` (`· quiet 23:00-07:00` standing, `· quiet until 07:00` while the hold is on),
while `tumwater-team status` omits it entirely. A run that reads `tumwater-team status` to see
why its colleagues are idle sees only `team: running · main check …` and has to infer the
schedule. Add the same fragment to the team view's header, from the same snapshot fields and
the same badge helper, so the two headers cannot disagree.

**Approach.**
- src/team-cli.ts: import `quietBadge` from `./ui/badges.js` (the same helper
  `src/ui/status-render.ts` uses) and, in `statusLines`, compute
  `const quiet = quietBadge(snap.quietHours, snap.inQuietHours);`. Insert `${quiet}` in the
  header between `${stop}` and the ` · ${mainCheckText(...)}` segment, so a configured window
  reads `team: running · quiet 23:00-07:00 · main check …` and an active one reads
  `team: running · quiet until 07:00 · main check …`. With quiet hours off (the default),
  `quietBadge` returns `""`, so the header is byte-identical to today. Update the
  `statusLines` doc comment to list the quiet-hours fragment with the pause and stop markers.
- test/team-cli.test.ts: two new cases against `fixtureTeam()`-style initialized roots whose
  `tumwater.json` sets `quietHours`. Derive each window from the test's own local clock, never
  from the code under test: for the standing case use a same-day window starting 90 minutes
  from now and ending 150 minutes later, and assert the header carries
  `quiet <start>-<end>` (formatted `HH:MM` by the test's own pad helper); for the active case
  use a window starting 30 minutes before now and ending 30 minutes after, and assert it
  carries `quiet until <end>`. Both windows are far from their boundaries, so a test that runs
  across a minute tick still lands inside/outside as intended. Leave the existing header
  assertion (`/^team: stopped · main check not run yet/`) unchanged — it pins the unset
  header.
- docs/how-it-works.md's `tumwater-team` paragraph: beside "the team's pause and a scheduled
  stop", name the configured quiet-hours window and the two readings (`quiet 23:00-07:00`
  standing, `quiet until 07:00` while it holds), the same words `tumwater status` shows.

**Acceptance criteria.**
- On an initialized repo with `"quietHours": "23:00-07:00"` and the local clock outside the
  window, `tumwater-team status`'s first line contains ` · quiet 23:00-07:00 · ` between the
  team state and main's check; with the local clock inside the window it contains
  ` · quiet until 07:00 · ` there instead.
- With no `quietHours` in `tumwater.json`, the first line is unchanged from today's output
  (`team: <state> · main check …`), with no extra separator.
- The role lines, merge-queue lines, `tumwater-team runs` view, 4 KB bound and read-only rule
  are unchanged; the command still never writes under `<root>/.tumwater`.
- `test/team-cli.test.ts` passes with the new cases, and `node scripts/tsc.mjs --incremental`
  passes.

**Do not.** Change `quietBadge`, `quietHoursStatus`, the quiet-hours gate or its events, the
`tumwater status` header, per-role quiet hours (`quietHoursPerRole`), or add quiet-hours
fields to `tumwater-team runs`.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
