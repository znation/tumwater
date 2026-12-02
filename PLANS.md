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

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
