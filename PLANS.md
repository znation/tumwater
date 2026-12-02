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

### `tumwater-team runs` names how long each recent run took, as `tumwater history` does, so a run reading its team sees whether a sibling's latest work was a quick check or a long agent run instead of only its result and summary (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `bug --list` wait-days entry (src/backlog/backlog-eligibility.ts, src/cli/cli-backlog-view.ts and its tests); the in-flight bootstrap-header entry edits `statusLines` in the same src/team-cli.ts and its docs/how-it-works.md status sentence, while this entry edits `runLine` and the docs runs sentence, so whichever lands second rebases there; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team runs` prints one line per recent completed run: the local stamp, role,
`#run`, result, and the squashed detail. `tumwater history` already names the same runs'
duration in its own row (`runRowCells` uses `shortSpanPhrase(row.durationMs)`), and `RunRow`
carries `durationMs`, but the team view drops it. A run reading its siblings' recent runs can see
what they produced but not whether the work was seconds or an hour, so it cannot tell a quick
no-op from a long agent run without opening `tumwater history`. Name the paired duration on each
run line that has one.

**Approach.**
- src/team-cli.ts: import `shortSpanPhrase` from `./text/phrases.js` beside the existing text
  helpers. In `runLine`, after the result and before the ` — ` detail separator, append
  ` · ${shortSpanPhrase(row.durationMs)}` only when `row.durationMs !== null`. `RunRow`'s
  `durationMs` is null exactly when the run's `run_start` is not in the scanned window
  (`readRunRows`'s existing absent-start rule), so an unpaired row keeps today's line byte for
  byte and no fabricated dash is added.
- Update the module docblock's `runs` description and the `USAGE` runs line to say each run
  names how long it took (from its `run_start`), alongside its result and detail.
- docs/how-it-works.md: in the `tumwater-team runs` parenthetical, extend "recent runs and their
  results" to say each run also names how long it took (the paired `run_start`-to-`run_end`
  span, omitted when the log no longer holds the start).
- test/team-cli.test.ts: keep the existing exact-output runs cases (their fixtures write
  `run_end` alone, so `durationMs` is null and the output is unchanged). Add a case that writes
  a `run_start` at `base` and a `run_end` at `base + 90_000` for one run, and the same for a
  second run spanning `130_000` ms, then asserts the two rows read
  `<local stamp> feature #1 changed · 90s — <detail>` and
  `<local stamp> feature #2 changed · 2m — <detail>` (90 seconds stays in the seconds arm;
  130 seconds rounds to 2m). Add a run_end at `base + 200_000` with no `run_start` in the log
  and assert its row has no ` · <duration>` fragment, matching today's line.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a `run_start` at `T` and its `run_end` at `T + 90_000`, `tumwater-team runs` prints
  `<local stamp> feature #1 changed · 90s — <squashed detail>`; at `T + 130_000` it prints
  `· 2m` in that position.
- Given a `run_end` whose `run_start` is not in the scanned log, the row prints exactly today's
  line with a result, ` — ` and the detail and no duration fragment.
- The duration fragment sits between the result and the detail for every run that has one, and
  `tumwater-team status` output, the role filter, the `-n` bounds, the refusals, the 4,096-byte
  cut and the read-only guarantee are unchanged.
- The command's USAGE and module docblock name the run duration, and docs/how-it-works.md's
  `tumwater-team runs` sentence says a run names how long it took and when the duration is
  omitted.
- test/team-cli.test.ts passes, including its existing exact-output runs cases unchanged.

**Do not.** Change `shortSpanPhrase`, `RunRow`, `readRunRows` or `tumwater history`; add tokens,
  cost, model or a commit sha to the team view; add a subsystem, a flag, a JSON form, or a
  dashboard twin; or change the status view's lines.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
