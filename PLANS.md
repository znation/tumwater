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
### The Pending view and `tumwater diff` name how long each unmerged commit has waited, so an operator sees a role's branch holding work for hours instead of only its subject (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard claim-age entry (src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, test/status-payload.test.ts, test/gui-client-roles.test.ts, docs/how-it-works.md) and the `tumwater report --since` comparison entry (src/report/, test/report-scope.test.ts, test/report-data.test.ts, docs/cli.md's `report` row, src/cli/cli-help-text.ts); none names src/change/, src/cli/cli-query-commands.ts, src/ui/gui/gui-client.ts or test/gui-client-pending.test.ts, this entry edits docs/cli.md's `diff` row (a different row from that entry's `report` row), and it adds no invariant; touches src/change/change-data.ts src/change/change-render.ts src/cli/cli-query-commands.ts src/ui/gui/gui-client.ts test/change-data.test.ts test/change-render.test.ts test/gui-client-pending.test.ts docs/cli.md)
**Goal.** The dashboard's Pending roster, its role drawer's Pending change section, and
`tumwater diff --role` all list each unmerged commit as a sha and subject. None names when the
commit was made, so a branch that has carried work through several failed merges looks exactly
like one committed seconds ago. Name each commit's age beside its subject, from git's committer
timestamp, so the operator sees stale unmerged work where it is listed.
**Approach.**
- src/change/change-data.ts: `RoleChangeCommit` gains an optional `committedAt?: number` (epoch
  ms), documented as the commit's committer time. `roleChangeCommitState` asks git for
  `--format=%h%x00%ct%x00%s` instead of `--oneline`; the parser splits each line on NUL into
  sha, seconds and subject, keeps the existing blank-line skip and empty-subject result, and
  sets `committedAt` to `seconds * 1000` only when the middle field is a finite positive
  integer (a missing or malformed timestamp omits it rather than inventing a time).
- src/change/change-render.ts: `renderRoleChange(view, now?)` and
  `renderRoleChanges(view, now?)` append ` · ${humanAgo(c.committedAt, now)}` to each commit
  line when both are finite numbers, and print exactly today's line otherwise. Import
  `humanAgo` from src/text/datetime.ts.
- src/cli/cli-query-commands.ts: the `readChange` closure passes `Date.now()` to both renders
  (the per-role view and the comma list), so a `--follow` frame recomputes each age.
- src/ui/gui/gui-client.ts: `commitRowsHtml` appends ` · ` + `fmtAgo(c.committedAt)` when
  `c.committedAt` is a finite number. The Pending roster's Ahead cell and the role drawer's
  Pending change section both use it, so the two cannot drift; an absent stamp leaves today's
  `sha subject` line.
- docs/cli.md's `diff` row: name the per-commit age and the JSON's `committedAt` field.
- Tests: test/change-data.test.ts asserts a committed-on-a-role-branch view's commit carries a
  `committedAt` close to the fixture's commit time, and that an absent/malformed middle field
  omits it; test/change-render.test.ts renders a literal view with a fixed `now` and a
  two-hour-old `committedAt` and asserts the exact ` · 2h ago` suffix, plus the unchanged line
  with no `committedAt` and with no `now`; test/gui-client-pending.test.ts adds one commit with
  a `committedAt` two hours before the test's `now` and asserts the Ahead cell names
  ` · 2h ago`, while the existing stamp-less fixtures still render unchanged.
**Files touched.** src/change/change-data.ts, src/change/change-render.ts,
src/cli/cli-query-commands.ts, src/ui/gui/gui-client.ts, test/change-data.test.ts,
test/change-render.test.ts, test/gui-client-pending.test.ts, docs/cli.md.
**Acceptance criteria.**
- Given a role branch holding one commit whose committer time is two hours before the render's
  now, `tumwater diff --role feature` prints its commit line as `<sha> <subject> · 2h ago`, and
  `tumwater diff --role feature --json` carries `committedAt` equal to that committer time in
  epoch ms.
- Given the same view in the browser, the Pending roster's Ahead cell and the role drawer's
  Pending change section each render `<sha> <subject> · 2h ago`.
- Given a commit with no readable committer timestamp, or a render called without `now`, the
  commit line is exactly today's `<sha> <subject>` and the JSON carries no `committedAt`.
- Given a comma-list `--role` view, each role's commit lines carry their own ages from the same
  frame clock.
- `tumwater diff`'s team roster and its `--overlaps` output are unchanged, and the existing
  change-data, change-render and gui-client-pending cases pass.
**Do not.** Change the merge queue cards, the status payload, the doctor's branch rows, the
  harness's commit history, or any other `git log --oneline` caller; add a flag or a new read
  path.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
