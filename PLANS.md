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

### `tumwater report --failures` prints a `**Top loss causes by spend:**` ranking beside the by-time one when any cause reported real or estimated spend, so a cause the five-item time cap hides but that burned the most plan usage is still visible (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting `tumwater history --summary` table-driven-columns entry (src/history/history-render.ts, test/history-data.test.ts): neither names src/failure/failure-time-spend.ts, src/failure/failure-types.ts, src/failure/failure-data.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts or docs/cli.md's `report` row; it reads the `costUsd`/`notionalCostUsd` the landed digest already sums and prints on each cause line, adds no event field, report fold, `ReportTotals` field, CLI flag, config key, endpoint, status cell, history column, doctor row or dashboard surface (the dashboard Failures view renders this same Markdown through its existing `/api/failures` endpoint), and touches only those files plus docs/cli.md's `report` row)

**Goal.** The digest exists to show what failures cost, but its only ranking is `**Top loss causes by time:**`, capped at `LOSS_TOP` (5), so on a subscription team the cause that burned the most plan usage can sit past the cut and show only as `+N more loss causes by time not listed`. Add a spend lens over the same causes: after the by-time ranking, a `**Top loss causes by spend:**` ranking orders the same bullets by real plus estimated spend and carries its own `+N more loss causes by spend not listed` cut line. A window whose causes all read `$0` real and no estimated spend prints nothing new, so a free team's digest stays byte-identical.

**Approach.**
- src/failure/failure-time-spend.ts, `timeAndSpend`: after `rankedLosses` and the existing time cut, copy that list and sort the copy by `(costUsd + (notionalCostUsd ?? 0))` descending, then `ms` descending, then `runs` descending, then `example.localeCompare` — the time ranking's tie-break shape. Slice it with the same `topAndHidden(..., LOSS_TOP)` call into `lossCausesBySpend` and `lossCausesBySpendHidden`, and return both beside `lossCauses`/`lossCausesHidden`. Do not re-sort `rankedLosses` itself; the time order stays exactly as it is.
- src/failure/failure-types.ts, `FailureReportData`: add `lossCausesBySpend: LossCause[]` and `lossCausesBySpendHidden: number`, commented as the same causes ranked by real plus estimated spend and the count the `LOSS_TOP` cut dropped.
- src/failure/failure-data.ts: destructure and spread the two new fields beside `lossCauses`/`lossCausesHidden` in the returned report, so `--json` and the dashboard's `/api/failures` payload carry them with no other change.
- src/failure/failure-render.ts, `pushTimeAndSpend`: after `pushLossCauses`, call a new module-private `pushLossCausesBySpend(lines, data)`. It returns without printing when `data.lossCausesBySpend` is empty or when no cause reports `costUsd + (notionalCostUsd ?? 0) > 0`; otherwise it pushes a blank line, `**Top loss causes by spend:**`, one bullet per cause in the same shape `pushLossCauses` uses (`hoursPhrase(c.ms)` · `usd(c.costUsd)` + `estimatedSuffix(c.notionalCostUsd)` — `plural(c.runs, "run")`: `lossCauseText(c)`), and when `lossCausesBySpendHidden > 0` the line `_+N more loss cause(s) by spend not listed_` with the `agree` singular/plural rule. Reuse `lossCauseText`, `hoursPhrase`, `usd`, `estimatedSuffix` and `plural` rather than a second renderer, and extend `pushTimeAndSpend`'s doc comment to name both rankings.
- docs/cli.md, the `--failures` clause of the `report` row: say that when any cause reported real or estimated spend the digest also prints a `Top loss causes by spend:` ranking of the same five bullets ordered by real-plus-estimated spend, with its own `+N more … by spend not listed` cut line, and that a window whose causes all read `$0` prints no spend ranking.

**Files touched.** src/failure/failure-time-spend.ts, src/failure/failure-types.ts, src/failure/failure-data.ts, src/failure/failure-render.ts, test/failure-time-spend.test.ts, test/failure-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a window with two loss causes, A at `durationMs: 3600000` with `costUsd: 0` and no `notionalCostUsd`, and B at `durationMs: 360000` with `costUsd: 0` and `notionalCostUsd: 0.42`, the digest prints the by-time ranking with A first, then a `**Top loss causes by spend:**` ranking with B's line first as `- 0.1 h · $0.00 · $0.42 est. — 1 run: <B's cause text>` and A's line second; `report --failures --json` carries `lossCausesBySpend[0]` as B and `lossCausesBySpendHidden: 0`.
- Given a cause with `costUsd: 1` and `notionalCostUsd: 1` and another with `costUsd: 1.5`, the spend ranking puts the summed `$2.00` cause first, proving the key is real plus estimated spend, not either alone.
- Given seven causes where the sixth by time carries the largest spend, the spend ranking's first bullet is that sixth cause, and both rankings print their own cut line: `_+2 more loss causes by time not listed_` and `_+2 more loss causes by spend not listed_`.
- Given a window whose causes all report `costUsd: 0` and no `notionalCostUsd`, the rendered digest carries no `by spend` heading and is byte-identical to the same window's output before the change; the existing exact-string and notional-suffix cases in test/failure-render.test.ts pass unchanged.
- A window with no loss causes still prints one `_no loss to rank_` under the by-time heading and no spend heading.
- The dashboard Failures view shows the same ranking with no client change, because it renders the same Markdown from `/api/failures`.

**Do not.** Change the by-time ranking, its bullets, its cut line or `LOSS_TOP`; change the role × outcome table or any other digest section; add a flag, config key, endpoint, doctor row, status cell or chart; reword a cause's text; or touch the two waiting entries' files.

### `tumwater logs` takes `--result merged|none|refused|problems[,...]` to keep only `run_end` events in those outcome classes, the feed twin of `tumwater history --result`, so an operator can watch failures as they land (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and of the failure-digest spend ranking above; it reuses history-data's `HISTORY_RESULT_CLASSES`/`historyClass`, history's `parseHistoryResultList` and cli-flag-specs' `resultFlagSpec`, adds no event field, config key, endpoint, GUI surface or doctor row; touches src/cli.ts src/cli/cli-log-commands.ts src/cli/cli-help-text.ts docs/cli.md test/cli-logs-type.test.ts test/help.test.ts)

**Goal.** `tumwater history --result` already narrows runs to the `merged`, `none`, `refused` and `problems` outcome classes, but the live feed has no equivalent: an operator watching a bad window can filter by event type and free text, not by outcome, and `--grep error` matches any line that merely mentions an error. Add `--result` to `tumwater logs` with history's exact classes and spellings, keeping only `run_end` events whose result falls in a listed class, so `tumwater logs -f --result problems` follows only errored runs as they finish. Every other event type is dropped while the flag is set, just as `--type run_end` would drop them.

**Approach.**
- src/cli/cli-log-commands.ts: import `parseResultFlag` from `./cli-args.js`, `parseHistoryResultList` from `../history/history.js`, and `historyClass` plus the `HistoryResultClass` type from `../history/history-data.js`. Add an exported `export const RESULT_VALUE_ERROR = "logs --result needs a value";` beside `TYPE_VALUE_ERROR` so the gate and the body share one wording.
- src/cli/cli-log-commands.ts, `LogsFeed` and `parseLogsFilters`: add `resultClasses: HistoryResultClass[] | null`. After the `--type` scan, call `const { rest: resultRest, raw } = parseResultFlag(rest, RESULT_VALUE_ERROR)`, then `const resultClasses = raw === null ? null : parseHistoryResultList(raw)`, and carry `resultRest` through the later scans where `rest` was used. Refuse the transcript view when classes are set (`rejectTranscriptViewRival(resultRest, "--result", resultClasses !== null)`), the same rival rule `--type` and `--role` follow.
- src/cli/cli-log-commands.ts, `composeLogsFilter`: take `resultClasses` and add a filter that keeps an event only when `e.type === "run_end"` and `typeof eventResult(e) === "string"` and `resultClasses.includes(historyClass(eventResult(e)!))`; the rule applies to the `-n` tail, the `-f` follow, the `--since` window and the `--count` tally because all four already flow through `feed.filter`.
- src/cli/cli-log-commands.ts: add `resultClasses !== null` to the two places that decide whether the tail needs filtering at all (`readTailShown`'s filter condition and `sayTailEmptyNote`'s guard). Give the empty-match prose one result arm in `sayLogsWindowNoMatch` and `sayLogsTailNoMatch`, checked before the type/grep arms: `no events in the "<class>" result class` for one class and `no events in the "<a>, <b>" result classes` for several, using `Object.values(HISTORY_RESULT_FLAG_NAMES)` spellings.
- src/cli.ts, `cmdLogsCase`: add `resultFlagSpec("logs --result needs a value")` to the `rejectUnknownArgs` list beside `typeFlagSpec`, importing it from cli-flag-specs; no other dispatch change.
- src/cli/cli-help-text.ts: add `[--result <class>[,<class>...]]` to the `tumwater logs` usage line and one prose bullet saying it keeps only `run_end` events whose outcome falls in the listed history classes (`merged`, `none`, `refused`, `problems`; merged = changed/queued, none = no_change/skipped/user_aborted, refused = refused, problems = any other result), drops every non-`run_end` event, and composes with `--since`, `--grep`, `--type`, `--role`, `-n`, `-f`, `--count` and `--json`.
- docs/cli.md: in the `tumwater logs` clause of the Check state row, add the same `--result` contract and class meanings after the `--type` clause.
- Tests: test/cli-logs-type.test.ts gains a `--- logs --result ---` block: seed `run_end` rows with results `changed`, `no_change`, `refused` and `error` plus a `run_start` and a `merge_done`, then assert `--result problems` prints only the error row, `--result merged` only the changed row, `--result none` only the no_change row, and `--result refused` only the refused row, with the run_start and merge_done lines absent from every result-filtered output; assert `--result problems --json` emits exactly the errored `run_end` JSON objects; assert `--since 1h --result problems --count` prints only the `run_end` tally; assert `--result refused` over a log with none prints the result-class no-match line; assert a trailing `--result` and `--result ""` fail with `logs --result needs a value`, `--result bogus` names merged/none/refused/problems, and `--transcript feature --result problems` is refused naming both flags; and assert `tumwater help logs` names `--result` (extend the existing `tumwater help logs documents --type` case). test/help.test.ts's `logs` usage regex gains `--result` beside its `-f/--follow` and `--transcript` checks.

**Files touched.** src/cli.ts, src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, docs/cli.md, test/cli-logs-type.test.ts, test/help.test.ts.

**Acceptance criteria.**
- Given a log whose events include `run_end` #1 result `changed`, #2 `no_change`, #3 `refused` and #4 `error`, plus a `run_start` #5 and a `merge_done` #6, `tumwater logs -n 50 --result problems` prints only run #4's `run_end` line, `--result merged` only #1, `--result none` only #2, and `--result refused` only #3; runs #5 and #6 appear under none of the four.
- `tumwater logs --since 1h --result problems --count` prints one `1 × run_end` line when that window holds one errored run and no other event type, proving the tally reads the filtered window.
- `tumwater logs --result problems --json` emits exactly the errored `run_end` objects, one JSON document per line, and no `run_start`, merge or routine object.
- A result-filtered view with no match prints the class-naming prose (`no events in the "refused" result class`) rather than a bare empty output, in both the `-n` view and the `--since` window.
- `tumwater logs --result` and `logs --result ""` exit 1 with `logs --result needs a value`; `logs --result bogus` exits 1 naming `merged, none, refused, problems`; `logs --transcript feature --result problems` is refused naming both flags.
- `tumwater help logs` and the `docs/cli.md` logs clause name `--result` with the four classes and their meanings.
- The existing `logs`, `history` and `help` tests pass with only the new cases and usage assertions added.

**Do not.** Change history's `--result` classes, its spellings or `historyClass`; add a dashboard Activity-feed toggle, status field, config key, event field, endpoint or doctor row; make `--result` match non-`run_end` events; or touch the two waiting entries' files.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
