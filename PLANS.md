# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater diff --overlaps --role <base>` and `tumwater prompt --list --role <base>` keep the
    base role's instances too, matching `logs`, `reviews` and `status` (planned 2026-11-29 by the plan role)

**Goal.** A base role id in a `--role` scope means "this role and its instances" for
`logs --role` (cli-log-commands.ts), `reviews --role` (cli-review-commands.ts) and
`status --role` (status-data.ts). All three use `roleInScope` (src/roles/runner-ids.ts). Its doc
comment calls it the one home for that rule. Two read filters still match ids exactly:

- `scopeChangeOverlaps` (src/change/change-data.ts) keeps an overlap only when
  `roles.includes(r)` for one of its holders. Holders are runner ids from
  `knownRoleIdsCached`, so `diff --overlaps --role feature` drops a file that only `feature-2`
  shares with `docs`.
- `promptListFrame` and the `--json` arm of `runPromptList` (src/inbox/prompt-commands.ts)
  filter rows with `listRoles.includes(row.role)`. Every runner has its own inbox, so
  `prompt --list --role feature` hides `feature-2`'s queued messages.

Same rule as the `history --role <base>` entry above, applied to these two filters. They are
independent: either can land first.

**Approach.**
- `scopeChangeOverlaps`: keep an overlap when `o.roles.some((r) => roleInScope(r, roles))`. Each
  kept entry still names every holder.
- `prompt-commands.ts`: one local helper, `scopedListRows(rows, listRoles)`, that filters with
  `roleInScope(row.role, listRoles)`. Use it in both `--list` paths so they cannot drift.
  Sections and each section's numbering stay per runner, so `--cancel <n> --role feature-2`
  still addresses what the list printed under `feature-2`. Keep the empty-inbox wording as it is.
- Leave `--cancel/--edit/--top/--bottom/--show --role <id>` exact. They address one inbox.
- Add "(a base role id takes its instances too)" to the `diff --overlaps` and `prompt --list`
  `--role` prose in src/cli/cli-help-text.ts and their rows in docs/cli.md. Use the wording the
  `status` row already uses.

**Files.** src/change/change-data.ts, src/inbox/prompt-commands.ts, src/cli/cli-help-text.ts,
docs/cli.md, test/change-render.test.ts, plus the prompt `--list` CLI test file (find it with
`grep -ln '"--list"' test/*.ts`).

**Acceptance criteria.**
- Overlaps `[{a.md: [feature-2, docs]}, {b.md: [clean, bugfix]}]` scoped to `["feature"]` keep
  only `a.md`, still naming both holders. Scoped to `["feature-2"]` they keep `a.md`. Scoped to
  `["docs"]` they keep `a.md` and not `b.md` (test/change-render.test.ts). The existing
  `scopeChangeOverlaps` test still passes.
- With one message queued for `feature` and one for `feature-2` (a config with
  `roles.feature.instances: 2`), `tumwater prompt --list --role feature` prints both sections,
  each numbered from 1. `--role feature-2` prints only the `feature-2` section. `--json --role
  feature` returns both rows.
- `tumwater prompt --cancel 1 --role feature` still removes only `feature`'s message.
- `tumwater help diff` and `tumwater help prompt` print the base-id clause.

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
