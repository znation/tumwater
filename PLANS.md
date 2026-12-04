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

### `tumwater logs` takes `--result merged|none|refused|problems[,...]` to keep only `run_end` events in those outcome classes, the feed twin of `tumwater history --result`, so an operator can watch failures as they land (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and of the landed failure-digest spend ranking; it reuses history-data's `HISTORY_RESULT_CLASSES`/`historyClass`, history's `parseHistoryResultList` and cli-flag-specs' `resultFlagSpec`, adds no event field, config key, endpoint, GUI surface or doctor row; touches src/cli.ts src/cli/cli-log-commands.ts src/cli/cli-help-text.ts docs/cli.md test/cli-logs-type.test.ts test/help.test.ts)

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


### `tumwater status`'s header names the backlog's ready, plan, bug and held counts beside its questions badge, the same fragment the dashboard's Backlog tile and `tumwater-team status`'s header already print, so an operator watching the resting team sees whether the idle backlog has claimable work (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting `tumwater backlog --json` hold/claim entry (src/backlog/backlog-render.ts, test/backlog-render.test.ts, docs/cli.md's `backlog` row) and the waiting guide-orientation entry (src/operator/operator-guide.ts, test/operator-guide.test.ts, docs/steering.md): none names src/ui/badges.ts, src/ui/status-render.ts, test/badges.test.ts, test/status-header.test.ts or docs/how-it-works.md; it reads the already-landed `backlogHolds` that `/api/status`'s `planBlocked`/`bugBlocked`, the dashboard's Backlog tile and `tumwater-team status`'s header already use, adds no hold rule, snapshot field, `/api/status` payload key, CLI output, `--json` key, CLI flag, config key, endpoint or doctor row, and leaves `tumwater-team status` and the dashboard untouched)

**Goal.** An operator's `tumwater status` header already carries the merge queue, inbox and open-question badges, but never the PLANS.md/BUGS.md counts. The dashboard's Backlog tile reads `3 ready · 3 plans · 2 bugs · 2 held`, and `tumwater-team status`'s header now carries the same fragment, so a run reading its team sees the queue; the operator running `tumwater status` does not. Add the same fragment to the operator header, after the questions badge.

**Approach.**
- src/ui/badges.ts, beside `mergeBadge`: add `export function backlogBadge(counts: { plans: number; bugs: number; held: number }): string` returning `""` when `counts.plans + counts.bugs === 0`, else `` ` · backlog: ${counts.plans + counts.bugs - counts.held} ready · ${plural(counts.plans, "plan")} · ${plural(counts.bugs, "bug")}` `` with ` · ${counts.held} held` appended only when `counts.held > 0` — the exact wording and order the dashboard's Backlog tile sub-line and `tumwater-team status`'s `backlogText` use. Import `plural` from `../text/phrases.js`.
- src/ui/status-render.ts: import `backlogBadge` from `./badges.js` and `backlogHolds` from `../backlog/backlog-eligibility.js`. Change `headerWorkAndSpendSpans(snap, now)` to `headerWorkAndSpendSpans(root, snap, now)`, and in it read `const holds = backlogHolds(root); const held = holds.plans.filter((h) => h !== null).length + holds.bugs.filter((h) => h !== null).length;`, then append `...badgeSpans(backlogBadge({ plans: holds.plans.length, bugs: holds.bugs.length, held }), "blue")` directly after the `snap.questions` badge and before the budget badge. Update `statusHeaderLine`'s call to pass `root`. A root with no PLANS.md/BUGS.md entries keeps the header byte-identical (the badge is empty), so every existing header assertion holds.
- test/badges.test.ts, beside the `mergeBadge` case: `backlogBadge({ plans: 0, bugs: 0, held: 0 })` is `""`; `{ plans: 3, bugs: 2, held: 0 }` is `" · backlog: 5 ready · 3 plans · 2 bugs"`; `{ plans: 3, bugs: 2, held: 2 }` is `" · backlog: 3 ready · 3 plans · 2 bugs · 2 held"`.
- test/status-header.test.ts: a case builds a root with `tmpdir()`, then `writeBacklogFile` (test/fixtures/repo-fixtures.ts) seeds PLANS.md `## Planned` with three entries (one carrying a `**Refused …**` line) and BUGS.md `## Open` with two (one carrying a `**Needs review …**` line); `renderStatus(root, snapshotWith([{ role: "clean" }]))`'s header contains ` · backlog: 3 ready · 3 plans · 2 bugs · 2 held` after the questions badge and before ` · budget:`. A second root with the same five entries all eligible reads ` · backlog: 5 ready · 3 plans · 2 bugs` with no `held` segment. An empty `tmpdir()` header carries no `backlog:` segment and is unchanged from today.
- docs/how-it-works.md, the `tumwater-team status` header clause that names "the backlog's ready, plan, bug and (when any is held) held counts, in the same wording as the dashboard's Backlog tile sub-line": add that the operator's `tumwater status` header carries that same fragment after its questions badge.

**Files touched.** src/ui/badges.ts, src/ui/status-render.ts, test/badges.test.ts, test/status-header.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given PLANS.md `## Planned` holding three entries (one refused) and BUGS.md `## Open` holding two (one needs-review), `tumwater status`'s header contains ` · backlog: 3 ready · 3 plans · 2 bugs · 2 held` between the questions badge and the budget badge.
- With the same five entries all eligible, the header contains ` · backlog: 5 ready · 3 plans · 2 bugs` and no `held` segment.
- A root whose PLANS.md and BUGS.md hold no planned/open entries prints no `backlog:` segment, and its header is exactly what it renders today.
- The merge queue, inbox, questions, budget, capacity, health and schedule badges, every role row and every attention line keep their current text and order; `tumwater status --json`, `tumwater-team status` and the dashboard are unchanged.

**Do not.** Add a snapshot field, `/api/status` payload key or `--json` key, change `backlogHolds` or the hold rule, change the dashboard or `tumwater-team status`, add a flag, config key, endpoint, doctor row or new formatter, or touch src/backlog/, src/status/ or docs other than docs/how-it-works.md.

### Every CLI JSON question row names the role that asked it (`askedBy`), the asker `/api/status` already carries as `questionRoles` and `tumwater questions --role` already filters by, so a script scoping questions to one role need not re-parse the heading (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting `tumwater logs --result` entry (src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, test/cli-logs-type.test.ts, test/help.test.ts) and the pending guide-orientation branch (src/operator/operator-guide.ts, test/operator-guide.test.ts, docs/steering.md): none names src/backlog/backlog-question-answer.ts, src/backlog/backlog-render.ts, test/cli-questions-list.test.ts or test/backlog-render.test.ts, and this entry edits docs/cli.md's `questions` and `backlog` rows; it reuses the landed `questionAsker` parser, adds no flag, config key, endpoint, doctor row or GUI change, and leaves every plan and bug row's shape alone)

**Goal.** `tumwater questions --json`, `tumwater questions --answered --json`, `tumwater questions --show <n> --json` (open and answered), and the `questions` array of `tumwater backlog --json` each print rows with `position`, `title`, `body` and, when the heading is stamped, `since`/`ageDays` — but never the asking role. `/api/status` already exposes `questionRoles` as a parallel array, and `tumwater questions --role <id>` already scopes by it through `questionAsker`, so the dashboard and the CLI filter agree; a script reading the CLI JSON must still re-parse `(asked by …)` out of the title and mis-associates the parallel array after filtering. Put the asker on the row itself.

**Approach.**
- src/backlog/backlog-question-answer.ts: import nothing new — `questionAsker` already lives here. In `questionListPayload`, add `askedBy: string | null` to the row type and set `askedBy: questionAsker(entry.title)` in the builder (always present, `null` when the heading has no clause). `openQuestionAt` inherits the row type, so `questions --show <n> --json` gets it for free. In `answeredQuestionPayload`, add `askedBy: questionAsker(e.title)` to each row the same way, and in `answeredQuestionAt` add `askedBy: questionAsker(e.title)` to its returned object so `--show <n> --answered --json` matches. Leave `answeredQuestionSummaries` (the dashboard's compact form) untouched.
- src/backlog/backlog-render.ts: `PositionedEntry` gains `askedBy?: string | null`, documented as present only on a question row. `positionBacklog`'s `questionRow` builds it with `askedBy: questionAsker(e.title)`; `planRow` does not set it, so plan and bug rows keep exactly their current keys. `grepBacklog`/`readyBacklog`/`heldBacklog` already pick whole rows, so a kept question keeps its `askedBy`.
- docs/cli.md, the `questions` row: after the `--json` sentence, state that each open and answered question row carries `askedBy` — the role id from the heading's `(asked by <role> …)` clause, or `null` when it has none — the same value `/api/status`'s `questionRoles` and `--role` use. The `backlog` row: state that each `questions` row carries `askedBy` too, while plan and bug rows do not.
- Tests: test/cli-questions-list.test.ts — extend the existing `--json` assertions so an open question headed `(asked by plan 2026-10-12)` yields `askedBy: "plan"` and one without the clause yields `askedBy: null`, and an answered question yields its asker; add a `--json --show` assertion for the asker. test/backlog-render.test.ts, the `positionBacklog` test: assert the question row's `askedBy` (`"director"` for the stamped question, `null` for the undated one) and that plan/bug rows do not carry the key; assert a `grepBacklog`-kept question keeps it.

**Files touched.** src/backlog/backlog-question-answer.ts, src/backlog/backlog-render.ts, test/cli-questions-list.test.ts, test/backlog-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given QUESTIONS.md `## Open` holding `### Ship X? (asked by plan 2026-10-12)` and `### No asker here`, `tumwater questions --json` prints `askedBy: "plan"` on the first row and `askedBy: null` on the second; `tumwater questions --show 1 --json` carries the same `askedBy`.
- Given an answered question whose heading names `(asked by bugfix …)`, `tumwater questions --answered --json` and `tumwater questions --show 1 --answered --json` both print `askedBy: "bugfix"`, alongside their current `answeredOn`.
- Given a QUESTIONS.md open question headed `(asked by director 2026-10-01)` and one with no clause, `tumwater backlog --json` prints `askedBy: "director"` and `askedBy: null` on those two question rows; after `--grep` keeps one, its row still carries the asker and its unfiltered `position`.
- Plan and bug rows in `tumwater backlog --json` and `plan|bug --list --json` carry exactly their current keys, with no `askedBy`.
- The prose output of `tumwater questions`, `tumwater questions --answered`, `--show`, `tumwater backlog` and its `--grep`/`--ready`/`--held` forms is unchanged, as are `/api/status`, the dashboard Questions tab and the asker-wake behavior.

**Do not.** Change `questionAsker`'s regex or wording rules, `questionFilingDate`, the `--role` filter, `/api/status`'s `questionRoles`, the prose renderers, `answeredQuestionSummaries`, or any plan/bug row shape; add a flag, config key, endpoint, doctor row, GUI surface or event field.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
