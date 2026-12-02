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

### `tumwater-team status` names the new-project bootstrap's progress in its header — `bootstrap: 2/5 plans done` — so a run reading its team sees maintenance roles held on purpose instead of idle for no stated reason (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md, and the dashboard notes-editor entry, which takes src/ui/gui/gui-client-drawer.ts, test/gui-client-drawer.test.ts, docs/cli.md and docs/how-it-works.md's role-notes paragraph; the header already carries the running build's `buildText` fragment from the recent build-header entry, and this adds the bootstrap fragment beside it; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater status` and the dashboard name the new-project bootstrap while it holds
maintenance roles (`bootstrap: 2/5 plans done`, `bootstrapBadge` in src/ui/badges.ts), but
`tumwater-team status` — the read-only view a run uses to see its own team — does not. A run on
a fresh project sees those roles idle and cannot tell a deliberate bootstrap hold from a
stalled or disabled team, so its header should carry the same fragment the status header
shows, after the running build and before main's check.

**Approach.**
- src/team-cli.ts: import `bootstrapBadge` beside `buildBadge`/`mainCheckBadge` from
  `./ui/badges.js`. In `statusLines` the header's build fragment is already
  `${build ? ` · ${build}` : ""}` between `${quiet}` and ` · ${mainCheckText(...)}`; insert
  `${bootstrapBadge(snap.bootstrap)}` immediately after that build fragment and before the
  main-check separator. The badge already carries its leading ` · ` and returns `""` when
  `snap.bootstrap` is undefined (no configured bootstrap, or the latch has completed it), so a
  project without an active bootstrap prints today's header byte for byte, with no doubled
  separator. The snapshot's `bootstrap` (filled by `bootstrapStatus` in
  src/status/status-data.ts) is present only while the hold is active.
- Use the badge's own wording rather than a new one, so `tumwater status`, the dashboard sidebar
  and `tumwater-team status` name bootstrap progress identically. Do not add role-row hold
  labels in this change.
- Update the module docblock's `status` subcommand description and the `USAGE` status line to
  say the header names bootstrap progress while the hold is active.
- test/team-cli.test.ts: `fixtureTeam` calls `initProject` on a fresh root, so its config
  carries `bootstrap: { untilPlansDone: 5 }` and PLANS.md has no done plans. Update the first
  test's header assertion to `^team: stopped · bootstrap: 0/5 plans done · main check not run
  yet`, and keep its `merge queue: 1` suffix assertion. Add a test that appends two `### `
  headings under PLANS.md's `## Done` and asserts the header reads
  `bootstrap: 2/5 plans done`. Add a test that removes the `bootstrap` key from the fixture's
  loaded config and writes it back (`loadConfig`, `delete cfg.bootstrap`, `writeConfig`) and
  asserts the first line is `team: stopped · main check not run yet` with no `bootstrap:`
  substring — today's output.
- docs/how-it-works.md: in the `tumwater-team status` parenthetical, after the running build
  and before main's check, name the new-project bootstrap's progress
  (`bootstrap: 2/5 plans done`) while it holds maintenance roles.

**Acceptance criteria.**
- Given a fresh initialized project with `bootstrap.untilPlansDone` 5 and no done plans, the
  first line of `tumwater-team status` begins
  `team: stopped · bootstrap: 0/5 plans done · main check not run yet`, and the
  `merge queue:` suffix still ends the line.
- After two plan headings are added under PLANS.md's `## Done`, the same line names
  `bootstrap: 2/5 plans done`.
- Given a config with no `bootstrap` key (or a completed latch), the first line carries no
  `bootstrap:` text and is byte-identical to today's first line.
- `tumwater-team runs` output is unchanged, and `tumwater-team status` still writes nothing
  under the team root (the INV-CS2 read-only guarantee).
- test/team-cli.test.ts's existing header, pause, quiet-hours, main-check, run and read-only
  cases pass beside the new bootstrap cases.

**Do not.** Change the bootstrap gate, its latch, `bootstrapBadge`, `tumwater status` or the
  dashboard; add a role-row hold label; read `tumwater.json` or the latch directly in
  src/team-cli.ts (use the snapshot's `bootstrap`); or print the bootstrap fragment while the
  hold is inactive.

### `tumwater bug --list` names how long a held bug's wait for a recurrence has left before tumwater closes it, so an operator triaging a parked bug sees its fate instead of only the bare `[blocked: waiting for a recurrence]` mark (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts and test/cli-harness*.test.ts, and the bootstrap-header entry, which takes src/team-cli.ts and test/team-cli.test.ts; this takes none of those and edits docs/cli.md's bug/plan list row; touches src/backlog/backlog-eligibility.ts src/cli/cli-backlog-view.ts test/bug-waits.test.ts test/backlog-write-list.test.ts docs/cli.md)

**Goal.** A bug the bugfix role parks with a `**Needs review <date> by bugfix: …**` note is held as
`[blocked: waiting for a recurrence]`, and tumwater closes it on its own after
`BUGFIX_WAIT_QUIET_DAYS` (7) without the failure returning. `tumwater bug --list` shows only the
hold mark and the filing age, so an operator reading one parked bug among others cannot tell
whether it closes tomorrow or has been open for weeks; the 7-day rule lives only in
docs/how-it-works.md and in the doctor's `every … bug is held` row, which fires only when every
open bug is held. The list should name each recurrence wait's remaining days beside its hold.

**Approach.**
- src/backlog/backlog-eligibility.ts: beside `bugfixWaitDate`, add
  `export function recurrenceWaitDaysLeft(body: string, now = Date.now()): number | null` —
  `null` when `bugfixWaitDate(body)` is null, else
  `Math.max(0, BUGFIX_WAIT_QUIET_DAYS - ageInDays(date, now))`, using the existing
  `BUGFIX_WAIT_QUIET_DAYS` import from `../roles/role-guidance.js` and `ageInDays` from
  `./backlog.js`. It is the one place the remaining days are computed; do not add a second
  seven-day number.
- src/cli/cli-backlog-view.ts: in `activeListProse`'s `line`, take the whole entry (it already
  has `entry.body` in `kept`) and, only when `entryHolds[i]` is `"awaiting-recurrence"` and the
  helper returns a number, append after `holdMark(...)`:
  ` (closes in <N> d unless it recurs)` for `N >= 1`, and
  ` (closes now unless it recurs)` for `N === 0`. The clause sits before `inProgressMark` and
  `entryAgeSuffix`, so the existing age tail keeps ending the line.
- `activeListJson`: add `waitClosesInDays` to an entry's object only when its hold is
  `"awaiting-recurrence"` and the helper returns a number; every other entry keeps today's
  object shape with no such key.
- docs/cli.md: in the `tumwater bug … --list` row, after the eligibility-marks sentence, say a
  bug waiting for a recurrence also names the days left before tumwater closes it, and that
  `--json` carries the same number as `waitClosesInDays`.
- Tests: test/bug-waits.test.ts gains cases for `recurrenceWaitDaysLeft` at ages 0, 6 and 7
  days and for a body with no bugfix wait note (`null`). test/backlog-write-list.test.ts's bug
  list cases gain a recurrence bug whose wait note is 6 days old (row carries
  `(closes in 1 d unless it recurs)`) and one 7 days old (`(closes now unless it recurs)`),
  plus the `--json` key present for those two and absent for a refused and an eligible bug.

**Acceptance criteria.**
- Given `now` 2026-12-02 and a bug whose newest bugfix wait note is dated 2026-11-26, its
  `tumwater bug --list` row reads `[blocked: waiting for a recurrence] (closes in 1 d unless it
  recurs)` followed by its unchanged age tail; dated 2026-11-25 it reads
  `(closes now unless it recurs)`.
- A bug held by a Refused or Needs-review note, a bug held by an unmerged prerequisite, and an
  eligible bug print exactly the line they print today, with no `closes` clause.
- `tumwater bug --list --json` gives an awaiting-recurrence entry `waitClosesInDays` (`0` to `7`)
  and gives every other entry no such key; the rest of each object is unchanged.
- `tumwater plan --list` output is unchanged (a plan never carries a bugfix wait note).
- test/bug-waits.test.ts and test/backlog-write-list.test.ts pass.

**Do not.** Change `holdMark`'s wording, add a dashboard field or badge, add a doctor row or
  alert, or change `BUGFIX_WAIT_QUIET_DAYS`, the auto-close behaviour or `quietWaitsOf`'s
  selection.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
