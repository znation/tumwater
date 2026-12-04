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

### `tumwater guide`'s `## Orient first` list and docs/steering.md's Day to day step send an agent to `tumwater plan --list`, `tumwater bug --list` and `tumwater questions` as three calls where the combined `tumwater backlog` already prints the plans, bugs and open questions with the same per-list numbering and the same working-on and held marks, so orienting names the one command that shows the whole queue (planned 2026-12-03 by the plan role; independent of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; the `tumwater backlog --json` hold/claim entry takes src/backlog/backlog-render.ts, test/backlog-render.test.ts and docs/cli.md's `backlog` row; none names src/operator/operator-guide.ts, test/operator-guide.test.ts or docs/steering.md; touches src/operator/operator-guide.ts test/operator-guide.test.ts docs/steering.md)

**Goal.** An interactive agent told to run `tumwater guide` learns the combined `tumwater backlog` as its backlog read: one command that prints every open plan, bug and question, each under the number its own list uses (so `plan --show <n>`, `bug --show <n>` and `questions answer <n>` take it) and each marked `[working on it: …]` or `[blocked: …]`, with `--ready` keeping only what a role could claim and `--held` its inverse. The same one-command orientation appears in docs/steering.md's Day to day steps. The agent no longer has to run three commands to see the same queue, and no longer has to guess which per-list call owns an entry.

**Approach.**
- src/operator/operator-guide.ts, `GUIDE_BODY`'s `## Orient first` section: replace the `tumwater plan --list` / `tumwater bug --list` bullet and the separate `tumwater questions` bullet with one bullet for `tumwater backlog`, saying it lists plans, bugs and open questions in one document under the numbers their own lists use, marked working-on or held, and that `--ready` keeps the claimable entries and `--held` the parked ones. Leave the `status`, `history --result problems`, `doctor` and `issues` bullets as they are, and keep the section's 100-column wrap (the guide body's existing width test covers every section).
- docs/steering.md, Day to day step 3: replace `tumwater plan --list`, `tumwater bug --list` and `tumwater questions` with `tumwater backlog` (one list of the plans, bugs and open questions), leaving `tumwater status`, `tumwater history --result problems`, `tumwater doctor` and `tumwater issues` in the step.
- test/operator-guide.test.ts: add a case that takes the `## Orient first` section from `guideText()` and asserts it carries a line starting `` - `tumwater backlog` — `` that names `--ready` and `--held`, and that the section names none of `` `tumwater plan --list` ``, `` `tumwater bug --list` `` or `` `tumwater questions` ``. Work the expected strings from the command's documented contract in `src/cli/cli-help-text.ts`'s `backlog` stanza, not from the guide's output.

**Files touched.** src/operator/operator-guide.ts, test/operator-guide.test.ts, docs/steering.md.

**Acceptance criteria.**
- Given the repo's guide text, its `## Orient first` section contains a `- `tumwater backlog`` bullet naming `--ready` and `--held`, and contains no `tumwater plan --list`, `tumwater bug --list` or `tumwater questions` bullet.
- The other seven guide sections and the repo-specific `## This project` section print as they do today, and the guide body still has no line wider than 100 columns.
- docs/steering.md's Day to day step 3 names `tumwater backlog` where the three per-list commands were, and keeps its other orienting commands.
- `tumwater guide` still exits 0 and quotes only command words `tumwater help` lists.

**Do not.** Change the `## Orient first` command's flags, the guide's other sections, the `tumwater backlog` command's output, or the wording of docs/cli.md's `backlog` row.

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

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
