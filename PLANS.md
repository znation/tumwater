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

### `tumwater report` and `tumwater report --since` name each start model's error-class runs as `Failed runs by model`, the model twin of `Failed runs by role`, so a mixed-provider team sees which exact selector's runs are failing instead of only which role's (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting `tumwater logs --result` entry (src/cli.ts, src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, test/cli-logs-type.test.ts, test/help.test.ts); it reads the same `run_end.result` and `run_start.model` pairing the landed model lines already fold, adds no event field, failure-digest change, dashboard chart, CLI flag, config key or endpoint, and edits docs/cli.md's `report` row in its model-lines clause, a different clause from that row's `--failures` digest clause; touches src/report/report-usage-types.ts src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-usage-fold.test.ts test/report-data.test.ts test/report.test.ts docs/cli.md)

**Goal.** Both `tumwater report` and `tumwater report --since` already break runs, tokens, prompt tokens, cost, estimated spend, cut-off runs, self-check-reverted runs, compactions and checkpoint compactions down by the model each run started on, and they print `Failed runs by role`; the failure digest already prints `Failed runs by model`. The day and `--since` reports have no model twin of their own failure line, so on a team mixing providers, per-role overrides and fallbacks an operator sees which role failed but not which exact selector's runs failed. Add `Failed runs by model` beside `Runs by model` in both reports, counting the same error-class `run_end` results `Failed runs by role` counts (`OUTCOME_CLASS[result] === "error"`), each attributed to the model its `run_start` named.

**Approach.**
- src/report/report-usage-types.ts: add `failedRunsByModel: Record<string, number>` to `UsageFold` beside `failedRunsByRole`, documented as its model twin (each error-class run attributed to the model its `run_start` named; a start-less or model-less run still counts in `failedRunsByRole`; team-only; never subtracted from anything). Initialize it to `{}` in `zeroUsageFold` (src/report/report-usage-fold.ts) beside `failedRunsByRole: {}`.
- src/report/report-usage-fold.ts, `foldRunModelAttribution`'s `model !== null` branch: after the cut-off/self-check additions, add `if (OUTCOME_CLASS[ev.result as RunResult] === "error") addTo(target.failedRunsByModel, model, 1);`, reusing the same `OUTCOME_CLASS` test `foldRunOutcomes` uses so the role and model failure lines cannot drift on what counts as failed. `OUTCOME_CLASS` and `RunResult` are already imported there.
- src/report/report-types.ts: add optional `failedRunsByModel?: Record<string, number>` to `ReportDay` beside `cutOffRunsByModel` (team-only, absent when the day has none — zero means absent, so a day with no modelled failure keeps its exact shape), and required `failedRunsByModel: Record<string, number>` to `SinceReport` beside `cutOffRunsByModel` (always present, empty when none, team-only).
- src/report/report-data.ts, `applyTeamDay`: in the model block beside `setMapIfNonempty(day, "cutOffRunsByModel", …)`, add `setMapIfNonempty(day, "failedRunsByModel", fold.failedRunsByModel)`. Leave `applyRoleDay` unchanged, like every other model map: a role-scoped day carries no model attribution.
- src/report/report-since-data.ts, `sinceRoleMaps`: add `"failedRunsByModel"` to the `SinceReport` Pick union beside `"cutOffRunsByModel"`, and in the return add `failedRunsByModel: scopedByRole(acc.failedRunsByModel, bases)` beside `cutOffRunsByModel`. A model never maps to a role, so a scoped window carries an empty map, matching the other model maps.
- src/report/report-render.ts, `pushReportProviderLines`'s `data.role === undefined` block: directly after the `pushPresentRankedLine(..., "Runs by model", ...)` call and before `Tokens by model`, add `pushPresentRankedLine(lines, "Failed runs by model", rankedBy(data.series, "failedRunsByModel"))`, with a comment naming it the error-class subset of the runs line (team report only, zero means absent).
- src/report/report-since-render.ts, `pushSinceProviderModelLines`'s `data.role === undefined` block: the same call with `rankedRoleMap(data.failedRunsByModel)`, in the same position after `Runs by model`.
- docs/cli.md, the `tumwater report` row's model-lines clause: after the `Runs by model` sentence, add one sentence for `Failed runs by model` — each `run_start`-named selector's error-class `run_end` runs, counted by the same rule as `Failed runs by role`, ranked count descending then selector ascending, team report only, zero meaning absent, so a window with no modelled failure prints no line.
- Tests: test/report-usage-fold.test.ts gains a case beside the failed-run fold cases asserting `failedRunsByModel` pairs each error-class run with its own start's model, skips a model-less or start-less error-class run (which still lands in `failedRunsByRole`), and leaves the map empty for a `changed` run. test/report-data.test.ts extends the existing `collectReport and collectReportSince tally run_start per model` test: give its `end` helper a result parameter, make one modelled run end `error`, and assert the day's `failedRunsByModel`, the `--since` map, the day and `--since` render lines, a day with no modelled failure omitting the key and line, and a role-scoped day/`--since` omitting both. test/report.test.ts adds `failedRunsByModel: {}` to each existing `SinceReport` literal fixture (the render helpers' zero-window fixtures) so they still typecheck.

**Files touched.** src/report/report-usage-types.ts, src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a day where run 1 starts on `acme/m1` and ends `error`, run 2 starts on `acme/m1` and ends `changed`, run 3 starts on `acme/m2` and ends `merge_conflict`, and run 4 ends `error` after a start that named no model, `tumwater report --days 1` prints `**Failed runs by model:** acme/m1 — 1 · acme/m2 — 1` directly after `**Runs by model:**` and before `**Tokens by model:**`; run 4 contributes no model entry but still appears in `**Failed runs by role:**`.
- With `acme/m2` carrying two error-class runs and `acme/m1` one, the line reads `acme/m2 — 2 · acme/m1 — 1` (count descending, then selector ascending); two selectors with equal counts rank by selector ascending.
- A day or `--since` window whose only error-class runs named no start model prints no `Failed runs by model` line, and a window with no error-class run prints none either, so every existing report whose runs all succeeded is byte-identical apart from the new line appearing only when it has an entry.
- `tumwater report --json --days N` carries `failedRunsByModel` on a day's series entry when that day had a modelled failure and omits the key on a day without one; `tumwater report --since … --json` always carries a `failedRunsByModel` map (empty when none), matching the other model maps.
- `tumwater report --role feature` and `tumwater report --since … --role feature` print no `Failed runs by model` line, and the scoped `--since --json` carries `failedRunsByModel` as an empty map.
- The failure digest's own `**Failed runs by model:**` line keeps its current text, ranking and position; the day and `--since` line uses the same `model — n` bullet-and-` · `-join shape as the other `by model` lines.
- The existing report, `--since`, `--json` and role-scoped tests pass with only the new cases and the added fixture field.

**Do not.** Change `failedRunsByRole`, the failure digest's `Failed runs by model` line, `OUTCOME_CLASS`, or how `run_start.model` is paired; add a dashboard chart, event field, CLI flag, config key or endpoint; or touch the two waiting entries' files or docs/cli.md's `--failures` digest clause.

### The dashboard Activity feed's Outcome picker keeps only `run_end` events in one history outcome class, the browser twin of the CLI's `logs --result`, so an operator watching failures in the browser can drop routine events without switching to a terminal filter (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting `tumwater logs --result` entry (src/cli.ts, src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, docs/cli.md, test/cli-logs-type.test.ts, test/help.test.ts) — that entry's Do not excludes the dashboard and it names none of this entry's files — and the waiting report `Failed runs by model` entry (src/report/, docs/cli.md's report row): it reuses the browser `historyClass` the History filter already applies, moves that one function to the shared view-model region so both cards call it, adds no server endpoint, payload field, CLI flag, config key, event field, report line or doctor row, and touches src/ui/gui/gui-client-model.ts src/ui/gui/gui-client-history.ts src/ui/gui/gui-client-feed.ts src/ui/gui/gui-page.ts test/gui-client-team.test.ts docs/how-it-works.md)

**Goal.** The browser's History view already narrows runs to the outcome classes Changes, No change, Refused and Problems with a segmented control over the rows it fetched, but the Activity feed cannot: its only narrowing is Notable/All, a Role picker, Search, a Window picker and one-type tally chips, so an operator watching a bad window in the browser cannot drop the routine events and follow only the `run_end` events whose result falls in one history class. Add an Outcome picker to the Activity card head that keeps only `run_end` events in the chosen class, using the same class buckets and labels the History filter applies, and drops every other event type while it is set.

**Approach.**
- src/ui/gui/gui-client-model.ts, the `// view-model:start` region: move `historyClass(result)` here verbatim from src/ui/gui/gui-client-history.ts's history-table region. Give it a doc comment naming both callers (the History filter and the Activity Outcome picker) and that it is the browser copy of src/history/history-data.ts's canonical rule. src/ui/gui/gui-client-history.ts: delete its local copy; `historyTableHtml` keeps calling it through the shared script scope. test/gui-client-history.test.ts already scopes the `view-model` region in `HISTORY_REGIONS`, so its existing `historyClass` parity test keeps finding it.
- src/ui/gui/gui-page.ts, the Activity card head: add `<label><span class='sr-only'>Outcome</span><select class="field" id="feedoutcome"></select></label>` directly after `#feedrole` and before `#feedwindow`.
- src/ui/gui/gui-client-feed.ts: add `const FEED_OUTCOMES = [["", "All outcomes"], ["changes", "Changes"], ["none", "No change"], ["refused", "Refused"], ["problems", "Problems"]];` and a `feedOutcomeOf(v)` normalizer like `feedWindowOf`, then `let feedOutcome = feedOutcomeOf(recall("feed-outcome") || "");` beside `feedType`. In `renderFeed`, after the existing `preType` rows (which already carry the carried window or the server slice, narrowed by Notable/All, role and Search), derive `const preOutcome = feedOutcome ? preType.filter((it) => it.type === "run_end" && historyClass(it.result) === feedOutcome) : preType;` and take `shown` and `tallyChips` from `preOutcome` instead of `preType`, so the chips list only the surviving `run_end` events while an outcome is set. Include `feedOutcome` beside `feedType` in the empty-state filter condition and the Clear-filter message choice.
- src/ui/gui/gui-client-feed.ts: populate `$("feedoutcome")` from `FEED_OUTCOMES` and set its value from `feedOutcome`, beside the `feedwindow` population; add a `change` listener that assigns `feedOutcomeOf(ev.target.value)`, stores `feed-outcome`, and repaints via `renderFeed(lastStatus)`. In `clearFeedFilter`, reset `feedOutcome = ""`, store an empty `feed-outcome`, and clear the select's value beside the other controls.
- test/gui-client-team.test.ts: add one `feedScope` case seeding carried `eventItems` with `run_end` rows for results `changed`, `no_change`, `refused` and `error` plus a `merged` event and a `run_start`, recalled with `{"feed-outcome": "problems"}`; assert the feed paints only the error `run_end`, and repeat for `changes`, `none` and `refused` with recalled outcomes. Assert the tally chips show only `run_end` while an outcome is set. Add a change case asserting the select's change stores `feed-outcome` and repaints, and extend the card-head test to match `id="feedoutcome"`.
- docs/how-it-works.md: in the Activity paragraph that names the Role picker, Search box and Window picker, add one clause naming the Outcome picker, its four history-class labels, that it keeps only `run_end` events in that class (dropping every other event type, like `tumwater logs --result`), and that the choice persists like the card's other filters.

**Files touched.** src/ui/gui/gui-client-model.ts, src/ui/gui/gui-client-history.ts, src/ui/gui/gui-client-feed.ts, src/ui/gui/gui-page.ts, test/gui-client-team.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given carried events `run_end` #1 result `changed`, #2 `no_change`, #3 `refused`, #4 `error`, plus a `merged` event and a `run_start`, selecting Problems paints only #4's `run_end` line; Changes only #1, No change only #2, Refused only #3; the `merged` and `run_start` rows appear under none of the four.
- While an outcome is selected, the tally chips list only `run_end` events (the class's count); with All outcomes selected they list every present event type again.
- The outcome choice is restored from `feed-outcome` on reload, and Clear filter returns the picker to All outcomes and the feed to its unfiltered rows.
- The History view's own Changes/No change/Refused/Problems filter still classifies `changed`/`queued` as changes, `no_change`/`skipped`/`user_aborted` as none, `refused` as refused and every other result as problems, and its existing parity test against `history-data.ts`'s `historyClass` still passes.
- The Activity card head ships `#feedoutcome`, and the existing Activity, History and gui-client tests pass with only the new cases and the moved function.

**Do not.** Change the CLI `logs` path, `/api/logs`, the status payload's `eventItems`, `eventFeedItem`, the server, the History filter's labels or table, the type chips' toggle behavior, or the Notable/All choice; add a server endpoint, payload field, CLI flag, config key, event field, report line, status field or doctor row; or touch the waiting entries' files.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
