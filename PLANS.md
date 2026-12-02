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

### `tumwater-team status` names a role's last run outcome and how long ago when the role holds no claim, so a run reading its team sees an idle sibling's latest result without a second `runs` call (planned 2026-12-01 by the plan role; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `statusLines` (src/team-cli.ts) prints a role line as `<id> — <state>` or, when
the role holds a claim, `<id> — <state> — <claim title>`. A role with no claim therefore shows
nothing about what it just did, so a run reading its team cannot tell an idle sibling that just
merged from one whose last run errored or was refused without running `tumwater-team runs`. Put
the last completed outcome on the claim-less line, with its age, while leaving claimed lines
exactly as they read today.

**Approach.**
- Add a module-private `lastOutcomeText(row, now)` in src/team-cli.ts returning
  `last: <label> <ago>` for a row whose runner state carries `lastResult`, and null otherwise.
  The label is `eventTypeLabel(row.lastResult)` from src/events/event-labels.js, so it uses the
  same words as the `tumwater status` result cell (`changed` → `merged`, `no_change` →
  `no change`, `rejected` → `rejected in review`); run it through the existing `displayText` so
  a hand-edited state file cannot inject terminal controls. The age is the existing
  `humanAgo(row.lastRunEndedAt, now)` and is omitted when `lastRunEndedAt` is not a number, so
  the field still renders for an old state file that predates the timestamp.
- In `statusLines`, keep the claim branch unchanged. On the no-claim branch, append
  ` — ${lastOutcomeText(...)}` only when the helper returns a string; otherwise emit today's
  `<id> — <state>` line. A running role with no claim (transient) also takes the last outcome
  when its state carries one.
- Update the module doc comment's description of `status`, the `status` line in `USAGE`, and
  the `tumwater-team status` parenthetical in docs/how-it-works.md to say a claim-less role
  names its last outcome and how long ago.

**Acceptance criteria.**
- Given a fixture role with no claim whose saved state carries `lastResult: "changed"` and a
  `lastRunEndedAt` in the past, its status line matches
  `/^<id> — idle — last: merged .* ago$/`; with `lastResult: "no_change"` it reads
  `last: no change ... ago`; with `lastResult: "rejected"` it reads
  `last: rejected in review ... ago`.
- Given the same role with a `lastResult` but no `lastRunEndedAt`, its line ends
  `last: <label>` with no ` ago` suffix.
- Given a role with no `lastResult` and no claim, its line is exactly `<id> — idle`, and a
  claimed role's line is exactly today's `<id> — <state> — <cut title>` (the existing tests'
  assertions pass unedited).
- A last result whose raw code carries terminal control characters renders them stripped, like
  a claim title, never as escape sequences.
- The existing status tests pass, including the 4,096-byte cut test, and a status view built
  from rows with last outcomes still cuts at a line boundary within the cap.

### `tumwater role ci` and the dashboard role drawer report the ci observer's parity ledger, so an operator sees what the last full-suite run covered and whether main has moved without reading the assembled prompt (planned 2026-12-01 by the plan role; independent of every waiting entry in code — none names `ciParity` or takes src/roles/ or the drawer; the two team-status entries take only src/team-cli.ts and test/team-cli.test.ts, the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, and all three share only docs/how-it-works.md, at different sentences; touches src/roles/role-view.ts src/roles/role-view-types.ts src/roles/role-render.ts src/ui/gui/gui-client-drawer.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** `tumwater role qa` shows its flow-coverage ledger (`flowCoverage`) and `tumwater role
feedback` its filing ledger (`filings`), but the `ci` role's parity ledger has no drill-down:
the operator sees it only inside the role view's "Next run's prompt" block or through the
`CI:` badge and the doctor `ci parity` row. Add a `ciParity` field to the ci role's payload,
read through `ciParityForPoll` — the same helper the `tumwater status` badge uses — so the role
view, the badge and the doctor row answer with one verdict.

**Approach.**
- In `src/roles/role-view.ts`'s `observerLedgers`, take the loaded config (the caller
  `rolePayload` already has `cfg`) and add `...(role === "ci" ? { ciParity:
  ciParityForPoll(root, cfg) } : {})` beside the qa and feedback arms, so every other role's
  payload stays byte-identical. `ciParityForPoll` (src/status/status-polls.ts) returns
  `undefined` when no ledger exists, so a never-run ci carries no field.
- In `src/roles/role-view-types.ts`, add an optional `ciParity?: CiParityStatus` (the status
  poll's `{ state: "current" | "stale" | "failed"; covered: string; lastRunAt: number }`,
  imported as a type) with a doc comment naming it the operator twin of the ci prompt's
  parity block.
- In `src/roles/role-render.ts`, add `inspectCiParityLines(p, now)` to `inspectBodyLines`
  after the filings section: `## CI parity`, one bullet naming the state and the covered
  tip's first seven characters (`covered.slice(0, 7)`, the whole string when shorter) plus
  `formatAge(now - lastRunAt)` — `current` says the last green run covers this tip, `stale`
  says main has moved since, `failed` says the last full-suite run failed. No section when
  `p.ciParity` is absent.
- In `src/ui/gui/gui-client-drawer.ts`, read `view.ciParity` as an object with those three
  fields and paint a `countedListSection("CI parity", ...)` after the Filings section, one
  row with the state, covered tip and `fmtAgo` age; a missing or malformed field adds nothing.
- docs/cli.md's `tumwater role` row and the observer-ledger sentence in
  docs/how-it-works.md (beside the feedback filings sentence) name the ci parity read.

**Files touched.** src/roles/role-view.ts, src/roles/role-view-types.ts,
src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts,
test/gui-client-drawer.test.ts, docs/cli.md, docs/how-it-works.md.

**Acceptance criteria.**
- In a repo fixture whose main tip is covered by a passing record (`recordParity(root,
  mainSha(root), "passed", <stamp>)`, the shape test/status-polls.test.ts's
  "ciParityForPoll reads current, stale, failed and none" builds), `tumwater role ci --json`
  carries `ciParity` equal to `{ state: "current", covered: <that sha>, lastRunAt: <stamp> }`,
  and the rendered view has a `## CI parity` section with a line containing `current` and
  the sha's first seven characters.
- After another commit moves main, the same view's `ciParity.state` and section say `stale`
  and still name the covered tip; a record written as `failed` says `failed`.
- With no parity ledger, the ci payload's `ciParity` is undefined and the render has no `## CI
  parity` section; a non-ci role's payload has no `ciParity` field even when a ledger exists
  in the same tree.
- A role drawer payload carrying `ciParity` paints a CI parity section naming the state and
  covered tip; one without it paints no such section.
- The existing role-view, role-render and drawer tests pass unchanged.

**Do not.** Change the status snapshot, the `CI:` badge, the doctor `ci parity` row, or the
ci run prompt's parity block; add a second parity reader or a second current/stale decision;
add a flag to `tumwater role`.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
