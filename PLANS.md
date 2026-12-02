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

### The dashboard's roles table names how long an idle or merging instance has held its claimed entry, the browser twin of the landed `tumwater-team status` claim-age suffix, so an operator sees a stale claim without opening the CLI (planned 2026-12-01 by the plan role; independent of the other entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the landed claim-age CLI entry took src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's team-status sentence, and the note-size entry takes src/prompt/prompt.ts, src/run/run-prompt.ts, test/prompt.test.ts, test/run-prompt.test.ts and docs/how-it-works.md's role-notes sentence; none names src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, test/status-payload.test.ts or test/gui-client-roles.test.ts, and this entry edits docs/how-it-works.md's parallel-instances sentence, a different sentence from both; touches src/ui/status-payload.ts src/ui/gui/gui-client-roles.ts test/status-payload.test.ts test/gui-client-roles.test.ts docs/how-it-works.md)

**Goal.** The dashboard's Roles card already shows the entry an idle or merging instance holds
(`l.claim`, `roleCells` in src/ui/gui/gui-client-roles.ts) but not how long it has held it, so an
operator cannot tell a claim assigned seconds ago from one stuck for hours without running
`tumwater-team status`. Ship the claim's `at` stamp in the status payload and render it beside
the title, so the browser answers "how long has this role been on this entry?" the way the
CLI suffix does.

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

### `tumwater report --since` and the dashboard's window report compare the window's totals with the equal-length window before it, so an operator reading a trailing week sees whether runs, tokens, commits and spend rose or fell instead of running a second command (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `bug --list` wait-days entry (src/backlog/backlog-eligibility.ts, src/cli/cli-backlog-view.ts and its tests, docs/cli.md's bug list row) and the `tumwater-team runs` duration entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md); none names src/report/ or test/report-scope.test.ts, and this entry edits docs/cli.md's `report` row and cli-help-text.ts's `report --since` prose, different rows and lines; touches src/report/report-types.ts src/report/report-since-data.ts src/report/report-since-render.ts src/report/report-render.ts test/report-scope.test.ts test/report-data.test.ts docs/cli.md src/cli/cli-help-text.ts)

**Goal.** A `--since` window answers "how much did the team do"; the operator's next question is
whether that is more or less than the window before. `tumwater report --failures --since` already
compares its digest against the equal-length window immediately before it
(src/failure/failure-data.ts), but the usage report's `**Totals:**` line stands alone. Name the same
comparison for the window's headline totals: output tokens, runs, commits and cost, prior → current.

The dashboard's Usage view renders the same `renderSinceReportMarkdown` from /api/report, so the
browser gains the line with no GUI change, the same way the CLI and browser share the day report.

**Approach.**
- `SinceReport` (src/report/report-types.ts) gains an optional `priorTotals?: ReportTotals`,
  documented as the totals over the equal-length window immediately before the reported one. It is
  absent when the retained log cannot cover the whole prior span, so a partial read never claims a
  prior number (the same honesty rule as `coversFullWindow`). Optional keeps the day-report and
  hand-built test literals typechecking unchanged.
- `collectReportSince` (src/report/report-since-data.ts) folds the prior span with the one existing
  `foldSinceWindow` reader and turns its accumulator through `sinceScopedTotals` with the same base
  roles the current window used. The prior span is `[cutoff − sinceMs, cutoff)`, where `cutoff` is
  `sinceWindowTiming`'s current window start; with `--until` that is
  `[now − until − since, now − until)`. Set `priorTotals` only when
  `eventWindowCovers(prior.raw, priorCutoff)` holds. One extra window read, no new read path and no
  new flag.
- `pushSinceSummary` (src/report/report-since-render.ts) prints one line directly under
  `**Totals:**` when `priorTotals` is present:
  `**Compared with the 6h before:** 999 → 1332 output tokens · 1 → 2 runs · 0 → 0 commits · $0.00 → $0.25`,
  using the totals line's own `compactTokens`/`usd` formatting and `durationLabel` for the span.
  `pushReportSummary` (src/report/report-render.ts) gains an optional line slot after
  `totalsLine` so the day report passes nothing and its output stays byte-identical.
- docs/cli.md's `report --since` row and the `tumwater report --since` prose in
  src/cli/cli-help-text.ts name the comparison line and the `priorTotals` JSON key.

**Acceptance criteria.**
- With test/report-scope.test.ts's `seedWindowEvents` (a 999-token run 8h old, 555 at 3h with
  `costUsd` 0.25, 777 at 30m), `tumwater report --since 6h` prints
  `**Compared with the 6h before:** 999 → 1332 output tokens · 1 → 2 runs · 0 → 0 commits · $0.00 → $0.25`
  directly under its `**Totals:**` line (`compactTokens` keeps four low digits exact; it only
  shortens at 10,000).
- `tumwater report --since 6h --until 1h` compares against the 6h ending 7h ago, so its prior side
  names the 8h run and its current side the 3h run: `999 → 555 output tokens`.
- `tumwater report --since 6h --json` carries `priorTotals.tokensOut`, `.runs`, `.commits` and
  `.costUsd` with the prior window's figures; `--role feature --since 6h` scopes `priorTotals` the
  same way it scopes `totals`.
- When the retained log does not reach back over the prior span, the report prints no comparison
  line and its JSON carries no `priorTotals` key; the existing rotation case in
  test/report-data.test.ts can seed that partial log.
- The day report is unchanged: test/report.test.ts's exact `**Totals:**` assertions pass unedited.

**Do not.** Add a flag or knob, change the `--failures` digest, touch src/failure/, or change the
  day report's totals line or ordering.
### `tumwater-team status` names when each claim-less idle role next runs, so a run reading its team can tell a sibling sleeping out an interval or backoff from one that has simply finished its last run (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater report --since` comparison entry (src/report/, test/report-scope.test.ts, test/report-data.test.ts, docs/cli.md) and the doctor/upstream-mirror entry (src/doctor/, test/doctor-checks.test.ts, docs/feature-doctor.md, docs/invariants.md); none names src/team-cli.ts, test/team-cli.test.ts or docs/how-it-works.md, and this entry adds no new invariant; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status` is a run's view of its own team, but a claim-less role only
says `idle — last: … 5m ago`: it does not say whether that role is waiting out its
`minRunIntervalSeconds`, a backoff after repeated failures, or a yield-stretched gap, or is free
to run on the next poll. `tumwater status` already answers that in its `next run` cell; give the
team view the same fact rather than leaving the operator and a run to run the other command.

**Approach.**
- In `src/team-cli.ts`, import the existing `nextRunCell` from `./ui/status-render.js` (the one
  home of the next-run rule: a stopped team, an in-flight role or an active phase reads `-`, a
  due role reads `now`, a future one its remaining time, a backoff `sleeping <duration>`, and the
  yield multiplier `×N`). Do not copy its rules into a second helper.
- In `statusLines`, for a claim-less role line only, when the computed `state` is `idle` and
  `nextRunCell(row, state, now, snap.running)` returns a value other than `-` or exactly `now`,
  append ` · next run: <cell>` after the line's last field (after the `last: …` fragment when
  one exists, else directly after the state). A due-but-unblocked role gains nothing: `idle`
  already means it may run now. A done-now cell carrying a yield multiplier (for example
  `now ×4`) is kept, since it means the role is waiting out a stretched gap.
- Leave a claim-holding role line unchanged (its claim and held age are the useful fields), and
  leave paused and running roles without the suffix (`nextRunCell` already returns `-` for a
  stopped team and an in-flight role; the `idle` guard covers paused roles). The existing
  `boundedView` 4 KB cut stays the outer wrapper.
- docs/how-it-works.md's `tumwater-team` paragraph names the suffix: each claim-less idle role
  says when it next runs, using the same `next run` wording and rules as `tumwater status`, and
  the suffix is absent when the team is stopped, the role is paused or in flight, or the role
  holds a claim.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- With an orchestrator marker making the team running, a `feature` runner state whose
  `lastResult` is `no_change`, `lastRunEndedAt` is five minutes ago and `nextRunAt` is ten
  minutes from now renders `feature — idle — last: no change 5m ago · next run: 10m`.
- The same state with `backoffSeconds` positive and the same `nextRunAt` renders
  `… · next run: sleeping 10m`; a runner state with `nextRunAt` in the past gains no suffix
  (`feature — idle — last: no change 5m ago`), and one whose `nextRunAt` is past but whose
  `recentOutcomes` gives a yield multiplier of 4 keeps the suffix (`… · next run: now ×4`).
- A claim-less idle role with no `lastResult` reads `readme — idle · next run: 10m`; a
  claim-holding role, a running role and a paused role gain no suffix, and their lines match
  the fixture's existing shape otherwise.
- A stopped team (no orchestrator info) renders every role line byte-identically to today,
  including the existing `feature — idle — last: merged 5m ago`, `bugfix — idle` and
  `readme — idle` cases, and the full view still cuts at most 4,096 bytes with the existing
  `… (<k> more lines)` marker.
- `tumwater status`'s own `next run` cell is unchanged; the team view names the same cell value
  for the same runner state and `now`.

**Do not.** Change `nextRunCell`, `src/ui/status-render.ts`, the status snapshot, or any command
other than `tumwater-team status`; add a flag, subcommand or JSON shape; print the suffix on a
claim-holding, paused, running or stopped-team line; or add an invariant entry (INV-CS2's
read-only and 4 KB guarantees are unchanged).

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
