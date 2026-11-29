# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater-team runs` takes its count as `-n <n>`, the spelling every `tumwater` list uses,
    instead of its lone `--limit <n>` (planned 2026-11-29 by the plan role)

**Goal.** Every count-bounded `tumwater` view spells its count `-n N`: `history`, `logs`,
`questions --answered`, `plan|bug --list`, each parsed through `parseCountFlag`
(src/cli/cli-args.ts). `tumwater-team runs` is the one exception, at `--limit <n>`. A run that
knows `tumwater history -n 5` and types `tumwater-team runs -n 5` gets exit 2 and the usage
text. One spelling is the opinionated default. Nothing outside the team's own runs calls
`tumwater-team`, so `-n` replaces `--limit` outright and keeps no alias.

**Approach.**
- src/team-cli.ts `cmdRuns`: match `-n` where it matches `--limit` now. Keep its value rules
  (whole number, 1..`RUNS_MAX`, default `RUNS_DEFAULT`) and its exit codes. Its two refusals name
  the new flag: `-n takes a whole number, not <value>` and `-n must be from 1 to 30, not <n>`.
  A `--limit` token falls through to `usageError` (exit 2), and the usage text names `-n`.
- src/team-cli.ts: `USAGE` (`runs [--role <id>] [-n <n>]`), the header comment's subcommand
  table and exit-code line, and `cmdRuns`' doc comment all say `-n`.
- test/team-cli.test.ts: the three `--limit` tests (the role-plus-count rows, the cap of 31, the
  non-number) switch to `-n`. Add a case showing that `runs --limit 2` exits 2 with the usage on
  stderr. test/notes-shim.test.ts: the team-shim spawn's `["runs", "--limit", "1"]` becomes
  `["runs", "-n", "1"]`.
- test/team-cli.test.ts' header comment ("--limit bounds") says `-n` too. `grep -rn -- '--limit'
  docs src/prompt` finds no `tumwater-team` mention, so no doc prose changes.

**Files.** src/team-cli.ts, test/team-cli.test.ts, test/notes-shim.test.ts.

**Acceptance criteria.**
- With a log holding five `feature` runs and three `bugfix` runs, `tumwater-team runs --role
  feature -n 2` exits 0 and prints exactly the two newest `feature` lines, newest first.
- `tumwater-team runs -n 31` exits 1 with stderr naming `-n` and the cap of 30. `tumwater-team runs -n
  many` exits 1 with stderr naming `-n` and the bad value.
- `tumwater-team runs --limit 2` exits 2 and prints the usage, whose `runs` line names `-n <n>`
  and not `--limit`.
- `tumwater-team runs` with no count still prints at most 10 runs.
- `grep -n -- '--limit' src/team-cli.ts test/notes-shim.test.ts` finds nothing, and in
  test/team-cli.test.ts it finds only the new exit-2 test.

## Done
