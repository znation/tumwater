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

### The dashboard's Flake quarantine card gets a Search box matching `tumwater quarantine --grep`, so an operator finds one quarantined test by its path or filed-bug heading without scanning the whole card (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the Post-merge reviews search entry takes src/gui/gui-operator-commands.ts, src/gui/gui-endpoint-commands.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-pending.ts and their tests, and the Roles search entry takes src/ui/gui/gui-page.ts, src/ui/gui/gui-client-roles.ts, test/gui-client-roles.test.ts and a different sentence in docs/how-it-works.md (its Team-view paragraph; this entry edits the Failures-view sentence); none names src/review/quarantine-render.ts, src/ui/gui/gui-client-report.ts, test/quarantine-render.test.ts or test/gui-client-report.test.ts; touches src/review/quarantine-render.ts src/ui/gui/gui-client-report.ts test/quarantine-render.test.ts test/gui-client-report.test.ts docs/how-it-works.md)

**Goal.** The Failures view's Flake quarantine card (`quarantineCardHtml` in
src/ui/gui/gui-client-report.ts) paints one row per quarantined test with View and Release
buttons but offers no text filter, while `tumwater quarantine --grep <text>` already keeps only
the entries whose test path or filed-bug heading contains the text, case-insensitively. Add a
Search box to the card that applies that same match in the browser, so a long quarantine can be
narrowed to one test. Clearing the box restores every row, and an empty quarantine still renders
no card.

**Approach.**
- src/review/quarantine-render.ts: add `bug: string` to `QuarantineViewRow` (the entry's filed-bug
  heading, `""` when none) and set it from `r.bug` in `quarantineViewRows`. The card needs the
  unsquashed heading to match the way `grepQuarantineRows` does; `detail` keeps its 80-character
  squash, so it cannot carry the match. This is the only server-side change: the field rides the
  existing `/api/failures` `quarantine.rows` payload (src/gui/gui-report-endpoints.ts passes the
  rows through unchanged).
- src/ui/gui/gui-client-report.ts, inside the `report-quarantine` block: add
  `let quarantineGrep = "";` beside `quarantineOpen`. Add `function setQuarantineGrep(text)` that
  stores `String(text || "").trim()` in `quarantineGrep`; it returns nothing and does not fetch.
  In `quarantineCardHtml(q)`, keep the existing empty-list early return (an empty quarantine still
  renders nothing) and the open-row reset against the whole `rows` list, then build the kept list:
  an empty `quarantineGrep` keeps every row, otherwise a row is kept when
  `r.test.toLowerCase()` or `String(r.bug || "").toLowerCase()` contains the lowercased
  `quarantineGrep`. Render the card header, then a controls row with
  `<label><span class='sr-only'>Search</span><input class='field' data-action='quarantine-grep'
  type='search' placeholder='Search quarantine…' autocomplete='off' value='<escaped
  quarantineGrep>'></label>`, then either the kept rows' `<ul>` or, when the whole list is
  non-empty and the kept list is empty, `<p class='empty'>no quarantined tests match
  "<escaped quarantineGrep>"</p>`. The open-row detail renders only for a kept row; filtering a
  row out does not clear `quarantineOpen`, so clearing the search restores its open detail.
- src/ui/gui/gui-client-report.ts, inside `wireClicks`: add a `change` listener (the trigger the
  Settings issues search uses: Enter or blur) for `input[data-action='quarantine-grep']` that calls
  `setQuarantineGrep(input.value)` and then `fetchView()`. A `change` trigger means the box is not
  re-rendered mid-typing, and the value painted after the refetch is the kept state.
- test/quarantine-render.test.ts: in the `quarantineViewRows positions and details each entry`
  case, assert `view[0]!.bug` is the filed heading and `view[1]!.bug` is `""`; add a case with a
  filed-bug heading over 80 characters showing `bug` is the whole heading while `detail` stays
  squashed.
- test/gui-client-report.test.ts: add `quarantineCardHtml` and `setQuarantineGrep` to a scope's
  returned names and interface. Add cases: with two rows whose tests are `test/a.test.ts` and
  `test/b.test.ts`, and b's `bug` `"A hidden zebra flake"`, `setQuarantineGrep("ZEBRA")` then
  `quarantineCardHtml` keeps only b's row and its Release button; `setQuarantineGrep("test/A")`
  keeps only a (case-insensitively); `setQuarantineGrep("nope")` yields the
  `no quarantined tests match "nope"` line and no row buttons; `setQuarantineGrep("  ")` restores
  every row; an empty `rows` list still returns `""` whatever the text.
- docs/how-it-works.md: in the sentence naming the Failures view's flake quarantine ("the Failures
  view lists the current flake quarantine below the digest…"), add that the card's Search box
  keeps only the entries whose test path or filed-bug heading contains the text,
  case-insensitively, as `tumwater quarantine --grep` does, and that a search matching none shows
  `no quarantined tests match "<text>"`.

**Files touched.** src/review/quarantine-render.ts, src/ui/gui/gui-client-report.ts,
  test/quarantine-render.test.ts, test/gui-client-report.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a quarantine holding `test/a.test.ts` (unfiled) and `test/b.test.ts` filed under `A hidden
  zebra flake`, typing `zebra` in the card's Search box and pressing Enter leaves only b's row and
  its View and Release buttons; clearing the box restores both rows.
- The match is case-insensitive and covers the test path as well as the filed-bug heading, so
  `TEST/A` keeps a and `ZEBRA` keeps b; a filed-bug heading longer than 80 characters still matches
  on text past the card's squashed `detail`.
- A search matching nothing shows `no quarantined tests match "<text>"` with the box still holding
  the text, and a search of only whitespace shows every row again.
- An empty quarantine still renders no card, and `tumwater quarantine --grep` output is unchanged.

**Do not.** Change the quarantine rows' View or Release behaviour, `quarantineRows`,
  `grepQuarantineRows`, `quarantineViewRows`' `detail` text or ordering, `/api/failures`' digest
  Markdown, `/api/quarantine-show`, or the CLI `quarantine` flags; add a route, a server-side
  filter, a poll or a timer; or persist the search across reloads.

### `tumwater-team status` tells the same main-check story as the status header — a cleared red, the next full check's due time, and a green whose tip main has moved past — so a run reading its team does not take a stale green for current main (planned 2026-12-02 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; the Flake quarantine search entry takes src/review/quarantine-render.ts, src/ui/gui/gui-client-report.ts, test/quarantine-render.test.ts and test/gui-client-report.test.ts; neither names src/team-cli.ts or test/team-cli.test.ts, and this entry edits a different sentence in docs/how-it-works.md (the `tumwater-team` paragraph; the quarantine entry edits the Failures-view sentence); touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status`'s header reads its main check through `mainCheckText`
(src/team-cli.ts), which only knows the check's status word, covered sha and age. The status
header's badge (`mainCheckBadge`, src/ui/badges.ts) knows more from the same snapshot: a red
cleared while its confirming full run is still settling, when the next full check is due, and
whether a green was taken on a head main has since moved past (`tipAdvanced`). So a run reading
its own team can see `main check green <sha>, 2m ago` for a stale or cleared green that
`tumwater status` already flags, and cannot tell when main will next be checked. Make the team
view tell the same story, keeping its red failing-test detail.

**Approach.**
- src/team-cli.ts: import `mainCheckBadge` beside `pauseBadge` and `runWindowBadge`. Replace
  `mainCheckText`'s body with a thin composition: with no check it still returns
  `main check not run yet`; otherwise `mainCheckBadge(check, now)` with its leading `" · "`
  stripped supplies the verdict, covered sha, age, `next in …`/`due now`, `tip advanced`, and
  `cleared at <sha> · full check running` wording. For a failed check that carries
  `red.failingTests`, append the existing ` · failing: a; b; c (+N more)` fragment (the same
  first-three-and-overflow rule, each name through `displayText`) after the badge text, so the
  red detail is unchanged. Keep the `MainCheckStatus` type import and the rest of `statusLines`
  untouched.
- test/team-cli.test.ts: update the existing red and green header assertions from
  `main check red <sha7>,` / `main check green` to the shared badge wording
  (`full check red at <sha7>`, `full check green at <sha7>`), and keep the red failing-name
  assertions. Add cases: a passed check with a `merged` event after it naming a commit other
  than main's tip renders `tip advanced`; a passed check whose `checkedAt` is older than the
  configured full-check interval renders `due now`, and a fresh one renders `next in …`; a
  `main_check` event carrying `cleared: true` renders `cleared at <sha7> · full check running`
  and no `green`; a red check with no `main_culprit` still renders the verdict with no
  `failing:` text.
- docs/how-it-works.md: in the `tumwater-team` paragraph (the sentence naming `status`'s views),
  say its main-check field carries the same verdict, age, next-due, tip-advanced and cleared
  wording as `tumwater status`, and still names its first failing tests when red.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a passed check whose covered head is no longer main's tip, `tumwater-team status`'s
  header contains `tip advanced`; given a fresh green it does not.
- Given a green whose next full check is due in the future, the header contains
  `next in <duration>`; once that time has passed it contains `due now`.
- Given a red that cleared while its confirming full run has not settled, the header contains
  `cleared at <sha7> · full check running` and does not call that head `green`.
- Given a red check with a `main_culprit`, the header still names its first three failing tests
  and `(+N more)` after the verdict; the verdict, covered sha and age wording is identical to
  the one `tumwater status` shows for the same snapshot.
- With no check the header still says `main check not run yet`; the 4,096-byte cap and every
  other `tumwater-team status` line are unchanged, and `tumwater-team runs` is unchanged.

**Do not.** Change `mainCheckBadge`, `mainCheckForPoll` or `tumwater status`; add a
`tumwater-team` flag, subcommand or `--json` form; change the red failing-name cut, the
merge-queue lines or the role lines; or alter `tumwater-team runs`.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
