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

### `tumwater role <id>`'s Recent runs and the dashboard role drawer name each run's model selector, so an operator inspecting one role sees which primary, per-role override or fallback model a recent run actually used instead of reading it only in `tumwater history`'s Model column or `tumwater-team runs` (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the waiting report `Failed runs by model` entry (src/report/, docs/cli.md's `report` row) and the in-flight dashboard Activity Outcome picker (src/ui/gui/gui-client-model.ts, src/ui/gui/gui-client-history.ts, src/ui/gui/gui-client-feed.ts, src/ui/gui/gui-page.ts, test/gui-client-team.test.ts): none names src/roles/role-view-history.ts, src/roles/role-view-types.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts or test/gui-client-drawer.test.ts, and this entry reads the already-landed `run_start.model` through the shared `runStartModelMap`/`runStartModel` pairing, adds no event field, report fold, history column, status cell, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `role` row, a different row from the report entry's `report` row)

**Goal.** `tumwater role <id>`'s `## Recent runs` bullets name a run's time, result, duration and usage, and the dashboard role drawer's Recent runs rows name its result, detail and usage; neither names the model the run started on. `tumwater history` has a Model column and `tumwater-team runs` names each run's model selector, so a role-scoped view of the same runs is the one place an operator cannot see that a run used a per-role override or a fallback. Add each recent run's model selector between its result and duration, in both surfaces, from the `run_start` the event log already holds.

**Approach.**
- src/roles/role-view-types.ts: add optional `model?: string` to the `recentOutcomes` entry type, documented as the `run_start`-named selector (the same string the history Model column and `tumwater-team runs` print), absent when the start is outside the read window or named no model (the zero-means-absent convention the sibling usage field follows).
- src/roles/role-view-history.ts: import `runStartModelMap` and `runStartModel` from `../events/event-read.js`; after the existing `const events = readEvents(root);`, build `const runModels = runStartModelMap(events);` from that same read (no second log read), and inside the `recentOutcomes` `.map`, look up `const model = runStartModel(ev, runModels);` and spread `...(model !== null ? { model } : {})` into the output object.
- src/roles/role-render.ts: extend `recentOutcomeLine`'s parameter type with `model?: string`, and after the result (before the duration) append `` ` · ${o.model}` `` when it is set, so the bullet reads `<time> · <result> · <model> · <duration> · <usage> — <summary>` and omits the segment when there is no model.
- src/ui/gui/gui-client-drawer.ts: in the Recent runs `<li>`'s existing when span (`#<run> · <age>`), append ` · <model>` when `typeof t.model === "string" && t.model !== ""`, so the drawer row reads `#7 · 2m ago · acme/m1` and keeps the bare `#7 · 2m ago` when the row's model is null.
- test/role-view.test.ts: seed a `run_start` with `model: "acme/m1"` and its paired `run_end`, assert the payload's newest `recentOutcomes` entry has `model: "acme/m1"` and `renderRoleMarkdown` shows it between the result and the duration; add a case whose `run_end` has no start or whose start carries no model and assert the key is absent and the bullet carries no model segment.
- test/gui-client-drawer.test.ts: give the existing `/api/history` fixture row a `model` and assert the painted `drawermeta` names it in the Recent runs row; give a second row `model: null` and assert its label has no model segment.
- docs/cli.md's `tumwater role` row: in the recent-runs clause that currently names "time, result, duration and usage segment", add the model selector between the result and the duration, noting it is omitted when the run's start is outside the read window or named no model.

**Files touched.** src/roles/role-view-types.ts, src/roles/role-view-history.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given the role's newest run ended `changed` and its paired `run_start` named `acme/m1`, `tumwater role feature` prints a Recent runs bullet of the form `<timestamp> · changed · acme/m1 · <duration> · <usage> — <summary>` (the duration and usage segments present only when the run carried them), and `tumwater role feature --json` carries `model: "acme/m1"` on that `recentOutcomes` entry.
- A run whose `run_start` sits outside the read window, or whose `run_start` carried no `model`, prints no model segment between its result and duration, and its `--json` entry has no `model` key, so every existing role-view golden with modelless runs is byte-identical apart from runs whose starts name a model.
- The dashboard role drawer's Recent runs row for that run reads `#<run> · <age> · acme/m1`; a row whose history `model` is null reads `#<run> · <age>` with no trailing model segment.
- The role view's Spend line, usage cell, summary, and every other Recent runs field keep their current text and JSON shape.
- The existing role-view and gui-client-drawer tests pass with only the new cases.

**Do not.** Change `run_start` itself or the `runStartModelMap`/`runStartModel` pairing, the history table or its Model column, `tumwater-team runs`, the status table, any report line, or the dashboard History view; add a CLI flag, config key, endpoint, status field, event field or doctor row; or touch the waiting entries' files.

### `tumwater history --summary`, `tumwater history --summary --by model` and the dashboard Summary/By model tables name each group's median run duration in a `median time` column beside the landed `time` total, so an operator comparing roles or models sees per-run latency instead of only the group's summed wall-clock (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the waiting `tumwater role <id>` model-selector entry (src/roles/, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md's `role` row): neither names src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts or test/gui-client-history.test.ts; it changes the summary table's `renderSummaryTable` column set, not the history listing's `renderRow`/Model column or the run trail header, reads the already-landed `RunRow.durationMs` the `time` column already sums, adds no event field, report line, status cell, CLI flag, config key, endpoint or doctor row, and edits docs/cli.md's `history` row in its `--summary` column clause, a different row from the role entry's `role` row)

**Goal.** `tumwater history --summary` sums each role's run spans in `time` and the `--by model` table does the same per model, so a model that runs twice as often as another always looks slower even when its runs are shorter. The day report's `Run duration median` is a team-wide per-day figure, so no surface answers "which role or model's runs are slow per run?" Add a `median time` column beside `time` in the CLI summary, its `--by model` twin, and the dashboard's Summary and By model tables.

**Approach.**
- src/history/history-data.ts: add optional `medianDurationMs?: number` to `HistorySummaryRow` (and so to `HistoryModelSummaryRow`), documented as the lower median of the group's non-`null` `RunRow.durationMs` spans — the same `lowerMedian` the day report's medians use — set only when at least one contributing row carried a span. Zero is a real span (an instant run prints `0s`); a group whose every row's start sat outside the scanned window leaves the key absent, matching `durationMs`'s own absent-when-untimed rule.
- `tallyRows` in the same file: keep a `Map<string, number[]>` of spans beside `byKey` (and one `number[]` for `total`), push each row's non-null `durationMs` in the existing loop, and after the loop set `medianDurationMs` on each group and the total through `lowerMedian` (import it from ../collections.js beside `compareCodeUnits`). Both groupings call `tallyRows`, so the role and model tables get the median from this one computation; the total's median is over every contributing row, not the mean of the group medians.
- src/history/history-render.ts: add `"median"` to `renderSummaryTable`'s `Col` union and a `{ key: "median", label: "median time", cell: (r) => dashWhenAbsent(r.medianDurationMs === undefined ? undefined : humanSeconds(r.medianDurationMs / 1000)) }` entry directly after `time`, so the header reads `… time  median time  last change` and a group with no timed span prints `—`. The conditional `est. cost` insertion before `time` keeps its key on `time`.
- src/ui/gui/gui-client-history.ts, `summaryTableHtml`: add a `Median time` `<th>` directly after `Time` and a `<td>` using the existing `durCell(r.medianDurationMs)` directly after the `durationMs` cell, and update the comment listing the mirrored column set.
- docs/cli.md, the `tumwater history` row's `--summary` clause: name a per-role and total `median time` column directly after `time`, the lower median of the group's timed run spans (a row whose start sat outside the scanned window is untimed and excluded), a dash when the group had none, and say the `--by model` table carries the same column.
- Tests: test/history-data.test.ts — `summarizeRunRows` over `feature` rows with spans 10s, 20s, 30s, 40s (lower median 20s), a `bugfix` row of 100s, and a `clean` row whose span is `null`: each group's median, the model grouping's median, and the total's median 30s (not the 60s a mean of the two timed group medians would give); `"medianDurationMs" in …` false for the untimed `clean` group and for `summarizeRunRows([]).total`; `renderSummary`'s header order and `—` cell. test/cli-history-result.test.ts — `history --summary --json` carries `medianDurationMs` on a timed role row and omits the key on an untimed one. test/gui-client-history.test.ts — add `Median time` to the header list it asserts and check a row's cell text from its `medianDurationMs`, plus `—` when absent.

**Files touched.** src/history/history-data.ts, src/history/history-render.ts, src/ui/gui/gui-client-history.ts, test/history-data.test.ts, test/cli-history-result.test.ts, test/gui-client-history.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given `tumwater history --summary` rows for `feature` whose paired spans are 10s, 20s, 30s and 40s, `bugfix` at 100s, and a `clean` row whose span is null, the `feature` row's `median time` cell reads `20s`, `bugfix`'s reads `2m`, `clean`'s reads `—`, and the total's reads `30s` (the lower median over all five timed rows).
- The header of both the role and `--by model` tables reads `time` then `median time` then `last change`, and every other column keeps its current label, order and cell text.
- `tumwater history --summary --json` carries `medianDurationMs` on a group with a timed row and omits the key on a group whose rows are all untimed (and on `summarizeRunRows([]).total`); `history --summary --by model --json` carries the same field on each model group.
- The dashboard's Summary and By model tables paint a `Median time` column directly after `Time` with the same cell text and `—`, so the browser and CLI cannot disagree on a group's median.
- The history listing table, its Model column, the run trail header's `peak ctx`/duration cells, and every existing summary test pass with only the new cases added.

**Do not.** Change `RunRow.durationMs` or its pairing, `historyClass`, the `time` sum column, the history listing (`renderRow`) or trail header, the report's per-day medians, the status surfaces or `tumwater-team runs`; add a CLI flag, config key, endpoint, event field, report line, doctor row or dashboard chart; or touch the waiting entries' files.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
