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

### The dashboard's day Usage view names how long each team-wide gate held new runs, the browser twin of the report's `Held by gates` line (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard Inbox-View entry (src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-drawer.ts, their tests, docs/how-it-works.md's Inbox sentence) and the dashboard GitHub-issues-chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); this entry adds no src/report change and no chart helper, and it shares gui-client-report.ts and its test with that chart entry only as one new term before the merge-share paragraph and one new test block, while the chart entry adds a term after `Deferred runs by reason` and a helper in the chart file, so whichever lands second rebases; touches src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)
**Goal.** The CLI day report prints `**Held by gates:** budget 2h · quiet hours 8h · disk floor 30m · maintenance 1h` when any team-wide gate held new runs in the window, and the dashboard's `--since` window renders that Markdown. The dashboard's day Usage view (the 7/14/30/90-day series view) paints the totals tiles, the merge-share paragraph and the cost-per-commit lines but never the held-by-gates line, so an operator reading the last two weeks in the browser cannot see why the team started fewer runs without switching to the CLI.
**Approach.**
- src/ui/gui/gui-client-report.ts, beside `mergeShareText`: add `heldSpanLabel(ms)` — the browser twin of src/text/duration.ts's `durationLabel` (the largest whole d/h/m unit when one divides it, else the composite `1h30m`/`1m30s` form, else `${ms}ms`) — and `heldByGatesText(t)` returning `""` when `t.heldByGateMs` is absent or holds no positive value, else `Held by gates: <label> <span> · …` in the fixed order budget, quiet hours, disk floor, maintenance, skipping a zero or absent gate, exactly as `heldByGatesLine` in src/report/report-render.ts words it (without the Markdown bold markers, since the paragraph is already plain text).
- In the Usage render chain, insert one term directly after the stats grid (`reportSummary(d)`) and before the merge-share paragraph: `(heldByGatesText(d.totals) ? "<p class='muted held-by-gates'>" + esc(heldByGatesText(d.totals)) + "</p>" : "")`. A role-scoped day report carries no `heldByGateMs` (collectReport omits it for a scope), so its view keeps today's markup. No src/report change: collectReport already puts `heldByGateMs` on `totals`, and `/api/report` returns it.
- No docs edit: docs/how-it-works.md does not enumerate the Usage view's lines or charts.
**Files touched.** src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.
**Acceptance criteria.**
- `heldByGatesText({heldByGateMs:{maintenance:45000,disk:90000,"quiet-hours":5400000,budget:7200000}})` returns `Held by gates: budget 2h · quiet hours 1h30m · disk floor 1m30s · maintenance 45s`, whatever the object's key order; `heldByGatesText({heldByGateMs:{budget:0}})` and a totals with no `heldByGateMs` return `""`.
- `heldSpanLabel` pins the CLI's forms: 7200000→`2h`, 5400000→`1h30m`, 90000→`1m30s`, 1500→`1500ms`, 86400000→`1d`.
- The Usage render chain paints exactly one `<p class='muted held-by-gates'>` when the day window has a hold, after `reportSummary(d)` and before the `merge-share` paragraph; a day payload with no `heldByGateMs` (including a role-scoped one) paints none, and every existing chart, tile and line renders unchanged.
- test/gui-client-report.test.ts passes with the new wording, order, gating and chain-position cases.
**Do not.** Change src/report/ (the fold, `heldByGatesLine`, its ordering or the since Markdown), `/api/report`'s payload, the Usage view's other tiles, charts or lines, the `--since` Markdown render, or add a docs sentence; format the spans with the page's rounding `humanSeconds` instead of the CLI's exact `durationLabel` forms.

### A refused plan or bug whose own note names a prerequisite that has since landed releases itself on the next poll, so an entry the operator already unblocked by landing the dependency becomes claimable again without anyone finding and releasing it (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard held-by-gates entry (src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts) and the dashboard draft-persistence entry (src/ui/gui/gui-client-composer.ts, test/gui-client-composer.test.ts, docs/how-it-works.md's `Then the prompt box` sentence); none names src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts or docs/how-it-works.md's `Retiring and refusing` paragraph; this entry adds no CLI flag, config key, endpoint, event type, status field or alert; touches src/backlog/backlog-self-heal.ts src/orchestrator/orchestrator-poll.ts test/backlog-self-heal.test.ts docs/how-it-works.md)
**Goal.** A `**Refused …**` note is reserved for a decision the operator must make, and the 2026-11-15 decision made the alert an indigo Question (landed). But a refusal whose stated objection is a *prerequisite that has not landed* is not the operator's judgment at all once that prerequisite lands: `tumwater doctor`'s `refusals` row already reports it as `no longer planned, so the refusal may be stale`, and still no role takes the entry and the alert keeps asking. The user's 2026-11-15 answer asked for the hybrid — surface genuine refusals, self-heal the mechanically-stale ones — and the landed indigo-alert plan deliberately deferred this half. Close it: the running team lifts such a note itself, so the entry becomes claimable on the next poll and the alert clears without a person reading a stale question.
**Approach.**
- New src/backlog/backlog-self-heal.ts: `REFUSAL_HEAL_INTERVAL_MS` (5 minutes; an opinionated default, no config key) and `releaseStaleRefusals(root): Promise<{ file: "PLANS.md" | "BUGS.md"; title: string }[]>`, best-effort (a read, write or commit failure returns what it already released and never throws). It reads `plannedPlanEntries(root)` / `openBugEntries(root)` once, builds `plannedPartKeys(planned)` once, and judges each entry whose `refusalNote(body)` is non-null:
  - `prerequisitesMerged(entry.title, parts)` must return a non-empty ref list (every `requires … landed` ref in the heading has left `## Planned`).
  - The note's own text must name a part (`/\bpart\s+\d+[a-z]?\/\d+\b/i`) and speak of a prerequisite (`/\b(?:prerequisit|requires?|landed)\b/i`); a note holding a part token only for an unrelated reason, or naming no prerequisite, is left.
  - Every ref `prerequisitesMerged` returned must have a non-retired `## Done` entry: `mergedPrerequisiteRanges(root, entry.title)` (already the shared landed rule — live `## Done` then PLANS-DONE.md, retired copies skipped) must return as many entries as the ref list. A prerequisite that was retired or cancelled, never built, is not landed, so the note stays.
  - Release with the existing `tryReleaseEntry(root, kind, position, entry.title)` (position = the entry's 1-based place in its array; the title check makes a shifted list answer `gone`/`moved` and write nothing). After the loop, `commitOperatorBacklogEdit(root, file, stampedSubject("operator", "Release stale refusals"))` once per changed file, the same commit every operator backlog write makes, so the primary checkout stays clean and the worktrees see the lift.
- src/orchestrator/orchestrator-poll.ts: add `lastRefusalHealAt: number` to `PollState` and `newPollState` (0, so the first poll heals), an exported `pollRefusalHeal(root, state, heal = releaseStaleRefusals)` mirroring `pollOrphanReap` (stamp before the await so a slow read cannot overlap the next poll), and one `await pollRefusalHeal(root, state)` in `pollRequestsAndWatch` beside `pollOrphanReap`, before the gates and scheduling so a lifted entry is claimable in the same poll.
- docs/how-it-works.md, the `Retiring and refusing` paragraph: after the `Refused` note sentence, say a refusal whose own note names a `part N/M` prerequisite that has since landed lifts itself on the next poll (any other refusal waits for a person).
**Files touched.** src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- In a temp repo whose PLANS.md `## Planned` holds `### Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)` with a body line `**Refused 2026-12-01 by feature: prerequisite part 1/2 has not landed**`, and whose `## Done` holds `### Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role`, `releaseStaleRefusals(root)` returns that one `{ file: "PLANS.md", title }` and the Refused line is gone from PLANS.md; `backlogHolds(root).plans` no longer reads `refused` for that entry.
- The same file with `Garden part 1/2` still under `## Planned`, or with its Done copy stamped `retired`, is returned unchanged by `releaseStaleRefusals` (byte-identical file, empty result).
- An entry whose refusal reads `**Refused 2026-12-01 by feature: too large for one run**` is left in place even when its heading's `requires` clause is satisfied, because the note names no prerequisite.
- A BUGS.md `## Open` entry with the same heading clause and note shape releases and its note is gone; a BUGS.md entry with the same clause but a note naming no prerequisite stays.
- When the repo is a checkout on its base branch, the release lands as one commit whose `git show --name-only` lists PLANS.md and leaves `git status --porcelain` clean; a repo that cannot commit (no git, or off the base branch) still writes the lift and returns it.
- `pollRefusalHeal` heals on its first call, stamps `state.lastRefusalHealAt`, skips a second call before `REFUSAL_HEAL_INTERVAL_MS` elapsed (an injected counting heal shows one call), and heals again once `state.lastRefusalHealAt -= 2 * REFUSAL_HEAL_INTERVAL_MS`.
- docs/how-it-works.md's `Retiring and refusing` paragraph states the self-heal and keeps saying a genuine refusal waits for a person.
**Do not.** Lift a refusal whose note names no prerequisite (a product or design objection, a too-large note, a Needs-review note are all untouched); treat a retired or cancelled prerequisite as landed; change the Refused note format, `plan|bug --release`, the doctor `refusals` row's wording, the indigo refused alert, the `entry_refused` event or any `## Done` entry; add a config key, CLI flag, event type or alert; or touch the files the waiting entries own.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
