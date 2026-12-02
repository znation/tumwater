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

### The dashboard's roles table names how long an idle or merging instance has held its claimed entry, the browser twin of the planned `tumwater-team status` claim-age suffix, so an operator sees a stale claim without opening the CLI (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the claim-age CLI entry takes src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's team-status sentence, and the note-size entry takes src/prompt/prompt.ts, src/run/run-prompt.ts, test/prompt.test.ts, test/run-prompt.test.ts and docs/how-it-works.md's role-notes sentence; none names src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, test/status-payload.test.ts or test/gui-client-roles.test.ts, and this entry edits docs/how-it-works.md's parallel-instances sentence, a different sentence from both; touches src/ui/status-payload.ts src/ui/gui/gui-client-roles.ts test/status-payload.test.ts test/gui-client-roles.test.ts docs/how-it-works.md)

**Goal.** The dashboard's Roles card already shows the entry an idle or merging instance holds
(`l.claim`, `roleCells` in src/ui/gui/gui-client-roles.ts) but not how long it has held it, so an
operator cannot tell a claim assigned seconds ago from one stuck for hours without running
`tumwater-team status`. Ship the claim's `at` stamp in the status payload and render it beside
the title, so the browser answers "how long has this role been on this entry?" the way the
planned CLI suffix does.

**Approach.**
- src/ui/status-payload.ts: in `roleInstanceFields`, after the `claim` spread, add
  `...(s.claim && Number.isFinite(s.claim.at) && s.claim.at > 0 ? { claimAt: s.claim.at } : {}),`.
  The `> 0` guard mirrors the CLI twin: `healNestedRecords` in src/runner/runner-state-load.ts
  rewrites a foreign `claim.at` to 0, and an age from that stamp would be nonsense. Update the
  function's docblock to name `claimAt`.
- src/ui/gui/gui-client-roles.ts: in `roleCells`, build
  `const claimText = l.claim ? l.claim + (l.claimAt ? " · claimed " + fmtAgo(l.claimAt) : "") : "";`
  and use it in both places the claim title is shown: the live branch's
  `const text = l.currentWork || claimText || mergeSummary(d, l.role);` and the idle claim
  branch's `const text = claimText;`. `fmtAgo` is already in the served script
  (src/ui/gui/gui-client.ts) and used in this file for `lastMergedAt`/`lastRunEndedAt`. The text
  and its `title=` attribute both carry the suffix. Update the part 6/7 comments beside those
  branches.
- docs/how-it-works.md: change the parallel-instances sentence "`tumwater status` and the
  dashboard name each instance's assigned entry while it is idle or merging" to "…name each
  instance's assigned entry and how long it has held it while it is idle or merging".
- test/status-payload.test.ts: extend "status payload carries an instance's claim title and base
  role" — give the claim a fixed `at` const and assert the row's `claimAt` equals it; assert the
  bare role carries no `claimAt`; add a surplus runner whose claim `at` is 0 and assert its row
  carries the title but no `claimAt`.
- test/gui-client-roles.test.ts: extend "an idle instance's activity shows its claimed entry…"
  with a claim two hours old and assert the activity contains `Plan A · claimed 2h ago` (text
  and title); add a `claimAt: 0` case that renders exactly `Plan A` with no `claimed` text.

**Files touched.** src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts,
test/status-payload.test.ts, test/gui-client-roles.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a runner state whose `claim.at` is two hours before a status poll, the claimed
  instance's payload row carries `claimAt` equal to that stamp; a claim-less row carries no
  `claimAt`.
- Given a claim whose `at` is 0 (the healed foreign-stamp value), the payload row carries the
  title and no `claimAt`.
- Given an idle or merging instance row with a claim and `claimAt` two hours old, the activity
  cell reads `Plan A · claimed 2h ago`, in both the visible text and the title attribute.
- Given an instance row with a claim but no `claimAt` (an older server or a healed stamp), the
  activity cell reads exactly today's claim text with no `claimed` suffix.
- Given a live working row with `currentWork`, the activity cell is unchanged.
- The existing "status payload carries an instance's claim title and base role" and "an idle
  instance's activity shows its claimed entry…" tests pass with the new assertions.

**Do not.** Change the claim store, assignment, release, `CLAIM_IDLE_MAX_MS` or the CLI
`tumwater-team status`; add a dashboard control, route, or new card; change the role drawer (it
shows no claim today); change how a corrupt claim is healed.

### `tumwater status` names how long an idle or merging instance has held its claimed entry in its state cell, so the operator's terminal table shows a stale claim the way the landed `tumwater-team status` suffix and the planned dashboard roles table do (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, and the dashboard claim-age entry takes src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, test/status-payload.test.ts, test/gui-client-roles.test.ts and docs/how-it-works.md's parallel-instances sentence; the landed CLI claim-age work took src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's team-status sentence; none names src/ui/status-model.ts, src/ui/status-render.ts, test/status-model.test.ts or test/status-render.test.ts, and this entry edits no docs because that parallel-instances sentence, already being changed to cover both `tumwater status` and the dashboard, becomes true for this surface when both land; touches src/ui/status-model.ts src/ui/status-render.ts test/status-model.test.ts test/status-render.test.ts)

**Goal.** `tumwater status`'s state cell (status-render.ts's `stateCell`) leads an idle or
merging instance row with the entry it claimed via `idleClaimText` (status-model.ts), then the
phase: `Plan A · idle`. The title carries no age, while the landed `tumwater-team status` suffix
and the planned dashboard roles table both name one, so the operator's own table would be the one
surface that cannot tell a claim assigned seconds ago from one held for hours. Append the claim's
age from its `at` stamp, guarded the same way as those two surfaces.

**Approach.**
- src/ui/status-model.ts: add `humanAgo` to the existing `../text/datetime.js` import. Change
  `idleClaimText(s, phase, now)` to return
  ``s.claim ? `${s.claim.title}${Number.isFinite(s.claim.at) && s.claim.at > 0 ? ` · claimed ${humanAgo(s.claim.at, now)}` : ""}` : null``.
  The `> 0` guard mirrors the landed CLI suffix and the planned dashboard twin:
  `healNestedRecords` in src/runner/runner-state-load.ts rewrites a foreign `claim.at` to 0, and
  "claimed 20395d ago" would be a worse answer than today's bare title. Update its doc comment to
  say it names the claimed entry and how long the instance has held it.
- src/ui/status-render.ts: `stateCell` gains a `now: number` parameter after `live`, passes it
  to `idleClaimText(s, phase, now)`, and `statusRoleRows`'s `const state = stateCell(root, s,
  phase, live);` passes the `now` it already receives. `renderStatusSpans` already reads one
  `now` per render, so the age and the next-run cell share one clock.
- test/status-model.test.ts: in "idleClaimText names the claimed entry, or why an extra instance
  is idle", replace the fixture's `at: 1` with a fixed `const now = Date.UTC(2026, 11, 1, 12)`
  and `at: now - 2 * 60 * 60_000`, pass `now` to every call, and assert
  `"Plan A · claimed 2h ago"` for the three claimed cases; add a claim with `at: 0` and assert
  exactly `"Plan A"`.
- test/status-render.test.ts: in "status table leads an idle instance row with its claimed
  entry", stamp the claim `at: Date.now() - 2 * 60 * 60_000` and assert the rendered text
  contains `Plan A · claimed 2h ago`; keep the "only the claiming row carries the title"
  assertion. Add a zero-stamp case asserting the row carries `Plan A` and no `claimed` text.

**Files touched.** src/ui/status-model.ts, src/ui/status-render.ts, test/status-model.test.ts,
test/status-render.test.ts.

**Acceptance criteria.**
- Given an idle or merging instance whose claim's `at` is two hours before `tumwater status`
  renders, the row's state cell reads `Plan A · claimed 2h ago · <phase>`.
- Given a claim whose `at` is 0 (the healed foreign-stamp value), the state cell reads
  `Plan A · <phase>`, with no `claimed` suffix.
- Given a claim-less idle instance, the state cell is unchanged: the phase label alone.
- Given a working row, the state cell still leads with `currentWork`, unchanged.
- The existing "status table leads an idle instance row with its claimed entry" test passes
  with the two-hour stamp and the new suffix; the new zero-stamp test passes.

**Do not.** Change the claim store, assignment, release or `CLAIM_IDLE_MAX_MS`; change
`tumwater-team status` (landed), the dashboard roles table or src/ui/status-payload.ts (in
flight); add a CLI flag or JSON field; change docs/how-it-works.md's parallel-instances sentence
(the in-flight dashboard entry edits it to cover both surfaces); change the phase labels, the
last-result wording, or how a corrupt claim is healed.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
