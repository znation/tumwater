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

### `tumwater-team status` names a pending scheduled wake, so a run reading its team knows why a role's `next run` countdown may be cut short (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md); it shares src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md with the waiting `tumwater-team runs` model-selector entry (`runLine`) and the `tumwater-team status` cut-off-streak entry (`lastOutcomeText`), but touches only `statusLines`'s header template plus one new case beside the scheduled-stop header case, adds no role-line fragment, and changes no import beyond adding `wakeBadge` to the existing `./ui/badges.js` line; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status`'s header names a paused team, a scheduled stop, a configured quiet-hours window, the running build, the daily budget, bootstrap progress, main's check and the merge queue. `tumwater status`'s own header additionally names a pending scheduled wake as ` · wake scheduled in 3m (ci)` (`wakeBadge` in src/ui/badges.ts), and the dashboard role rows name each role's own ` · wake in 3m`. The run-facing team view shows nothing about a pending wake, so an idle sibling's `next run: 10m` reads as its earliest possible start even when an operator's `tumwater wake --in 3m --role ci` will start it sooner — and a run cannot see that a wake is about to fire at all. `wakeBadge`'s own doc comment states the gap: a scheduled wake is otherwise invisible between the CLI writing it and the consumer applying it.

**Approach.**
- src/team-cli.ts: add `wakeBadge` to the existing named import from `./ui/badges.js`. In `statusLines`, build `const wake = wakeBadge(snap.scheduledWake, now);` beside the `pause`/`stop`/`quiet` locals, and interpolate `${pause}${wake}${stop}${quiet}` in the header template. `wakeBadge` already carries its leading ` · `, renders `(roles.join(", "))` with the marker's own role ids, and returns `""` when no wake stands or its deadline is at or before `now`, so a team with no pending wake keeps today's header byte-identical. Placing it directly after `pause` matches `tumwater status`'s `headerScheduleSpans` order (pause, wake, quiet).
- Update `statusLines`'s doc comment (the clause naming the header's pause and scheduled-stop fragments), the module doc's `status` subcommand description, and the `USAGE` `status` sentence to name a pending scheduled wake beside the pause and scheduled-stop markers.
- docs/how-it-works.md: in the `tumwater-team` paragraph's `tumwater-team status` parenthetical, in the header list that currently reads "the team's pause and a scheduled stop", also name a pending scheduled wake, with the sample `wake scheduled in 3m (ci)`.
- No change to `StatusSnapshot`, `status-data.ts`, `wakeBadge`, the role lines, the `runs` view, or any flag: `scheduledWake` already rides the status poll and `status --json`, and the header alone names the wake's roles.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- With a scheduled-wake marker under `scheduledWakeDir(root)` (the `wake --in` file: `{ at, roles: ["ci"], notBeforeMs: now + 3 * 60_000 }`, the shape `operator-requests.test.ts` writes), `tumwater-team status`'s first line matches `^team: \w+ · wake scheduled in .* \(ci\) · ` and still ends `· main check … · merge queue: N`.
- With no wake marker, and with a marker whose `notBeforeMs` is already past (or absent — the immediate reading), the header is byte-identical to today's: the existing exact-header assertions (bootstrap, budget, quiet-hours, timed/indefinite pause, scheduled-stop) pass unchanged.
- With a team pause and a pending wake together, the header reads the pause fragment first, then the wake fragment, then any scheduled-stop and quiet-hours fragments.
- The wake fragment is the snapshot's own: the same `scheduledWake` prints the same ` · wake scheduled in … (<roles>)` text `tumwater status` prints; the 4,096-byte cut and every role and queued line are unchanged.
- test/team-cli.test.ts adds one case beside `status header names a scheduled stop: stops in <duration> while live, stopping once past`; no existing assertion changes.

**Do not.** Add `wakeBadge` to role lines or a second wake wording; change `wakeBadge`, `StatusSnapshot`, `status-data.ts`, `tumwater status`, the dashboard, the `runs` view or the 4 KB bound; or add a flag, config key, event or status field.

### `tumwater report` and `tumwater report --since` count each model selector's cut-off runs, so an operator sees which model's context window is truncating runs instead of only which role's long sessions hit it (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `tumwater-team status` pending-wake entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md); neither names src/report/ or docs/cli.md's report row, and this entry adds no CLI flag, config key, status field, event type, dashboard surface or team-view line; touches src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-usage-fold.test.ts test/report.test.ts docs/cli.md)

**Goal.** `tumwater report` and `tumwater report --since` already print `Cut-off runs by role` — each `run_end` whose `cutOff` is true, a run truncated at its model's context ceiling. A cut-off is a property of the model's window as much as the role's session length, and the report already attributes runs, tokens and spend to the model each `run_start` named (`Runs by model`, `Tokens by model`, `Cost by model`, `Estimated by model`). It never attributes the cut-offs themselves, so an operator reading `Cut-off runs by role: feature — 4` cannot tell whether one role's sessions outgrew a large window or a small-window model is failing across roles. Add a team-only `Cut-off runs by model` line beside the other model lines, in both the day and `--since` reports, using the same `run_start` pairing.

**Approach.**
- src/report/report-usage-fold.ts: `UsageFold` gains `cutOffRunsByModel: Record<string, number>` (a doc comment beside the other model maps: each cut-off run attributed to the model its `run_start` named, team-only, never subtracted from `cutOffRunsByRole`), and `zeroUsageFold` seeds it `{}`. In `foldRunModelAttribution`, inside the existing `if (runModels !== undefined)` and `if (model !== null)` branches, add `if (ev.cutOff === true) addTo(target.cutOffRunsByModel, model, 1)` — unconditional on tokens/cost, since one cut-off run is one count even when it reported no usage. A run whose start is absent or named no model adds no model entry but still counts in `cutOffRunsByRole`.
- src/report/report-types.ts: `ReportDay` gains optional `cutOffRunsByModel?: Record<string, number>` (absent when the day has none, like `tokensByModel`); `SinceReport` gains required `cutOffRunsByModel: Record<string, number>` (always present, empty when none, like `runsByModel`). Both doc comments name the `run_start` attribution and the team-only rule.
- src/report/report-data.ts: in the team day builder beside `setMapIfNonempty(day, "tokensByModel", …)`, add `setMapIfNonempty(day, "cutOffRunsByModel", fold.cutOffRunsByModel)`. Do not add it to the role-scoped day builder (the model maps are team-only there).
- src/report/report-since-data.ts: in the always-present model group beside `tokensByModel: scopedByRole(acc.tokensByModel, bases)`, add `cutOffRunsByModel: scopedByRole(acc.cutOffRunsByModel, bases)`.
- src/report/report-render.ts: in `pushReportProviderLines`'s team-gated model block, after `pushCostAndNotionalLines` (`Cost by model` / `Estimated by model`), add `pushPresentRankedLine(lines, "Cut-off runs by model", rankedBy(data.series, "cutOffRunsByModel"))` — zero-means-absent, so a window with no cut-off run prints no line.
- src/report/report-since-render.ts: in `pushSinceProviderModelLines`'s team-gated block, after the same `pushCostAndNotionalLines` call, add `pushPresentRankedLine(lines, "Cut-off runs by model", rankedRoleMap(data.cutOffRunsByModel))`.
- docs/cli.md: in the `tumwater report` row, after the `Cost by model` / `Estimated by model` clause, add that each cut-off run is also tallied as `Cut-off runs by model` (each `run_end` whose `cutOff` is true attributed to the model its `run_start` named; team report only, zero meaning absent, so a window with no cut-off run prints no line).
- No dashboard change: the Usage view's cut-off chart is keyed by role; a model twin is a separate plan.

**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a day whose `run_start` names `acme/m1` for `feature #1` and whose `run_end` carries `cutOff: true`, `tumwater report --days 1` prints `**Cut-off runs by model:** acme/m1 — 1` after the `**Estimated by model:**` line, and its `--json` day series carries `cutOffRunsByModel: { "acme/m1": 1 }`.
- The same events under `tumwater report --since 6h` print the same line in the same position, and its `--json` carries `cutOffRunsByModel: { "acme/m1": 1 }` at the top level.
- Two models' cut-off runs rank by count descending then selector ascending, the same order and `—` formatting as `Runs by model`.
- A cut-off run whose `run_start` sits outside the read window, or named no model, still counts in `Cut-off runs by role` but adds no `Cut-off runs by model` entry; a non-cut-off run adds none either.
- A cut-off-free day prints no `Cut-off runs by model` line and its day JSON omits the key; a cut-off-free `--since` window prints no line and its JSON carries `cutOffRunsByModel: {}` (the always-present rule its model siblings follow).
- A role-scoped report (`--role feature`) prints no `Cut-off runs by model` line, its day series omits the key, and its `--since` JSON carries an empty map; every existing report line, its order, and the role-scoped `Cut-off runs by role` line are unchanged.
- test/report-usage-fold.test.ts adds a case folding a `run_end` with `cutOff: true` against a `runModels` map (one paired model, one unpaired run, one non-cut-off run); test/report.test.ts extends the cut-off case with the model line in the day and `--since` renders, their JSON, the ordering, and the scoped/quiet absences.
- docs/cli.md's `tumwater report` row names `Cut-off runs by model`.

**Do not.** Add a dashboard chart, card or endpoint; change `Cut-off runs by role`, `runStartModel`, `runStartModelMap`, `applyRunStartModel`, the failure digest, `tumwater history`, any flag, config key, event field or status field; or reorder the existing model lines beyond inserting the new line after `Estimated by model`.

### `tumwater-team runs` marks a run the model cut off at its context ceiling with the same ` (cut off)` suffix `tumwater history` appends, so a run reading its team sees which recent run lost work to the ceiling instead of only the status view's claim-less `cut off ×N` streak (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `tumwater report` per-model cut-off entry (src/report/, test/report*.test.ts, docs/cli.md); it shares src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md with the waiting `tumwater-team status` pending-wake entry, but touches only `runLine`, the `runs` USAGE sentence and the runs-view docs sentence plus one new test case and no existing assertion, while that entry touches `statusLines`, the `status` USAGE sentence and the status-view docs sentence; it adds no import, event field, status field or flag; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)
**Goal.** `tumwater history` marks a run truncated at its model's context ceiling with a ` (cut off)` suffix on its result cell (`no change (cut off)`, src/history/history-data.ts's `runRowCells`), and `tumwater-team status` reports each claim-less role's consecutive `cut off ×N` streak. `tumwater-team runs` reads the same `RunRow`s (`readRunRows`) but `runLine` prints `row.result` alone, so a sibling's cut-off run among recent runs is indistinguishable from an ordinary no-op — exactly the ambiguity `runLine`'s sibling fragments (model, duration) were added to remove, and a gap the status view cannot cover for a role that holds a claim.
**Approach.**
- src/team-cli.ts: in `runLine`, add `const cutOff = row.cutOff === true ? " (cut off)" : "";` and interpolate it directly after the result: `${row.result}${cutOff}${model}${span}`. `RunRow.cutOff` is already true-only from the `run_end`'s flag, so a run whose end carried none keeps today's exact line. Update `runLine`'s doc comment (the result clause names the `(cut off)` suffix on a ceiling-truncated run) and both the module doc's `runs` subcommand description and the `runs` USAGE sentence to say a run names ` (cut off)` when its `run_end` was truncated at the model's ceiling.
- No change to `runRows`, `readRunRows`, `RunRow`, `runRowCells`, the result text itself, or the status view.
- docs/how-it-works.md: in the `tumwater-team` paragraph's `tumwater-team runs` parenthetical, after the result clause, say a run truncated at its model's context ceiling carries ` (cut off)`, the same suffix `tumwater history`'s result cell appends.
**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- Given a `run_end` with `result: "no_change"` and `cutOff: true`, `tumwater-team runs` prints `<stamp> feature #1 no_change (cut off) — <detail>` (with ` · <model>` and ` · <duration>` in their today slots when the fixture carries them), the suffix sitting between the result and the model fragment.
- A cut-off run with `result: "changed"` prints `changed (cut off)`; a run whose `run_end` carries no `cutOff` prints its result bare, byte-identical to today.
- Every existing `tumwater-team runs` case passes unchanged — the exact-line duration, model, role-filter, newest-first, `-n` and 4 KB assertions all still hold — because only the true-only suffix is added.
- test/team-cli.test.ts adds one case beside `runs names each run's model selector between the result and the duration`: one cut-off `no_change` run and one ordinary no-change run, asserting both exact lines.
- docs/how-it-works.md's `tumwater-team runs` parenthetical and the USAGE `runs` sentence name the ` (cut off)` suffix.
**Do not.** Rename or relabel the result text, change `runRowCells`/`runRowLine`, the history table, `tumwater status`, the status view's `last:` fragment or streak, the dashboard, `RunRow`/`readRunRows`, the 4 KB bound, or add a flag, JSON form, event field, config key or import.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
