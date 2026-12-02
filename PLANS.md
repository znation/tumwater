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

### `tumwater-team status` names today's spend against the daily cap in its header, so a run reading its team sees the budget standing before it spends more instead of only the dashboards and `tumwater status` carrying it (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `tumwater report --since` comparison entry (src/report/, test/report-scope.test.ts, test/report-data.test.ts, docs/cli.md's `report` row, src/cli/cli-help-text.ts); neither names src/team-cli.ts, test/team-cli.test.ts or docs/how-it-works.md's `tumwater-team` sentence, and this entry changes no status snapshot, config key or badge; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)
**Goal.** A run already sees its team's claims, main's check and the merge queue through
`tumwater-team status`, but not the money state: `tumwater status` and both dashboards render
`budgetBadge` from the same `StatusSnapshot.budget`, while the team view's header never shows it,
so a run burns tokens without seeing that the team is near `maxDailyCostUsd` or that no cap is set.
Add the same badge fragment to the team header: `budget: $12.34/$50 today` while capped,
`budget: $0.00 today · no cap` when disabled, and `budget: n/a` for an all-free team.
**Approach.**
- `statusLines` (src/team-cli.ts) already builds the header from `snap` and strips the leading
  ` · ` from `buildBadge` in `buildText`. Add a `budgetText(snap, now)` beside it that calls
  `budgetBadge(snap.budget, snap.chain, snap.subscriptionWindows, snap.subscriptionOnly, now)`
  and strips the same leading separator, so the team view and `tumwater status` cannot drift on
  the cap wording, forecast, fallback or subscription-window text.
- Splice the fragment into the header between the build/bootstrap fragments and the main check,
  matching the relative order `tumwater status` uses (budget before the new-project bootstrap):
  `team: <state> … <build> · budget: … · bootstrap: … · <main check> · merge queue: N`.
- It is unconditional, like the badge on `tumwater status` (an all-free team reads `n/a`); no
  new flag, config key or snapshot field.
- docs/how-it-works.md's `tumwater-team status` parenthetical gains the budget fragment beside
  the build and bootstrap fragments it already lists.
- Update test/team-cli.test.ts's existing header assertions that anchor on the fragment that now
  follows the new one, and add a case seeding a capped day.
**Acceptance criteria.**
- With `maxDailyCostUsd: 50` in `tumwater.json` and a runner state carrying today's `dayStamp`
  and `dayCostUsd: 12.34`, `tumwater-team status`'s header reads
  `team: stopped · budget: $12.34/$50 today · bootstrap: 0/5 plans done · main check not run yet · merge queue: 1`
  while the fixture's one queued merge stands (plus the badge's own `~cap at …` suffix only
  when the badge computes a forecast).
- The badge's other states surface unchanged: `budget: $0.00 today · no cap` with no cap and
  `budget: n/a` for an all-free team; this plan adds no badge behavior of its own.
- Every existing team-cli assertion about the header, role lines, queued lines, 4,096-byte cut
  and read-only guarantee passes after its header regex is updated; no other view or line changes.
**Do not.** Change `budgetBadge` or `src/status/`, add a flag or config knob, hide the fragment
  when spend is zero, or move the existing build/bootstrap/main-check/merge-queue fragments.

### `tumwater-team status` names the gate holding each idle role — its own daily cap, its own quiet hours, the team's budget pause, the disk floor, or the maintenance allowance — instead of a plain `idle`, so a run reading its team sees why a sibling starts no work (planned 2026-12-02 by the plan role; independent in deliverable of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; it shares src/team-cli.ts and the docs/how-it-works.md status sentence with the waiting team-status budget entry, which adds the header's `budget:` fragment there while this entry edits only `statusLines`' role lines and that sentence's role-hold clause, so whichever of the two lands second rebases; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)
**Goal.** A run already reads its team's state through `tumwater-team status`, but a role that
is not running reads only `idle`. The snapshot the view already loads carries the scheduler's own
holds — `capPaused`, `roleQuietPaused`, `budgetPausedRoles`, `disk`, and `maintenanceQuota` — and
`tumwater status` and both dashboards render their labels through `rolePhase`, while the team
view ignores them. A sibling held by its own daily cap, its own quiet hours, the team budget, the
disk floor or the maintenance allowance therefore looks like a role with nothing to do. Name the
hold in that role's state cell, using the same labels the operator's status table shows.
**Approach.**
- In `statusLines` (src/team-cli.ts), keep the existing state choice (`running`, `paused`,
  `idle`). When it resolves to `idle` and the team is running, call `rolePhase`
  (src/ui/status-model.ts) with no live progress and no merge cell, the snapshot's
  `budgetPausedRoles`, `capPaused`, `roleQuietPaused[row.role]`, `disk?.held === true`, and a
  maintenance label built from `snap.maintenanceQuota` when it holds this role. Adopt the result
  only when it is one of that ladder's gate labels — `waiting: daily cap spent`,
  `quiet until <end>`, `waiting: budget spent`, `waiting: low disk`, or
  `waiting: maintenance allowance used <used>/<allowance>` — so a stopped team, an unheld role
  and any other phase keep today's `idle` byte-for-byte.
- Pass `false` for the bootstrap gate and no restart hold: the header already carries the
  bootstrap's progress and the build badge carries a restart hold, so this entry neither repeats
  them nor changes the header. Pass no user-pause flag because the existing `paused` state is
  checked first.
- A held row keeps its claim field and last outcome exactly as today, but drops the `next run`
  suffix: a gate that blocks the next start makes a sleeping countdown misleading. An unheld
  `idle` row keeps its last outcome and next run unchanged.
- docs/how-it-works.md's `tumwater-team status` sentence gains the role-hold clause: an idle role
  names the gate holding it (its own daily cap or quiet hours, the team budget pause, the disk
  floor, or the maintenance allowance), while bootstrap progress and restart holds stay in the
  header.
**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- With `maxDailyCostUsdPerRole.clean` below `spentRunnerState("clean", …)`'s today spend, the
  team view's clean line reads `clean — waiting: daily cap spent — <its last outcome>` and carries
  no `next run:` suffix; an unheld role's line in the same fixture still reads `bugfix — idle`
  (plus its last outcome and next run when it has them).
- With `quietHoursPerRole.clean` covering the current local time, its line reads
  `clean — quiet until <HH:MM> — <its last outcome>`, the same end time `tumwater status` shows.
- A stopped team still prints every non-running role as `idle`, a running role still reads
  `running`, an operator-paused role still reads `paused`, and a bootstrap-held role still reads
  `idle` (the header's `bootstrap: … plans done` fragment is unchanged).
- The header, queued lines, claim and last-outcome fields, 4,096-byte cut, refusals and the
  read-only guarantee are unchanged; test/team-cli.test.ts passes with only the new hold cases
  and any header line unaffected.
**Do not.** Change `rolePhase`, src/ui/status-model.ts, the header fragments or `budgetBadge`;
  add a flag, config key, JSON form or dashboard twin; show bootstrap or restart holds on role
  lines; or reword a role line the gates do not hold.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
