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

### `tumwater status` names each role group's spend against its own daily cap below the table, so an operator sees how close a `maxDailyCostUsdPerRole` role is to its hold without opening that role's view (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the two `tumwater-team status` entries (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md); none of them names src/status/, src/ui/status-render.ts, src/ui/status-payload.ts or docs/cli.md, and this entry adds no field those entries read; touches src/status/status-types.ts src/status/status-budget.ts src/status/status-data.ts src/ui/status-render.ts src/ui/status-payload.ts test/status-data-budget.test.ts test/status-render.test.ts test/status-payload.test.ts docs/cli.md)
**Goal.** `tumwater status`'s role table names each role's `today` spend and its header names the team's spend against `maxDailyCostUsd`, but neither names a role's own `maxDailyCostUsdPerRole` cap. `tumwater role <id>` and the dashboard's role drawer already print today's spend of the cap and whether it holds, so reading a capped team from `tumwater status` means opening each role in turn. Print the same standing under the table: one line per capped role group, naming today's spend, the cap, whether it holds now, the instances sharing it and any forecast, so an operator or a run reading `tumwater status` sees which role is near its cap before it is held.
**Approach.**
- `collectBudget` (src/status/status-budget.ts) already calls `roleCapVerdicts` once to build `capPaused`. Replace the `capPausedRoleIds` helper with one that returns both `capPaused` and `roleCaps` from that same verdict map: for each base whose `cfg.maxDailyCostUsdPerRole[base]` is a finite number above 0, emit `{ base, capUsd, spentUsd: verdict.spentUsd, over: verdict.over, roleIds: verdict.roleIds, capHitAt: verdict.over ? null : projectCapHit({ spentUsd: verdict.spentUsd, capUsd }, now) }`, in the order the role rows appear. The director's group never appears (`roleCapVerdicts` drops it) and an unset or zero cap emits nothing.
- Add `roleCaps?: RoleCapStanding[]` to `StatusSnapshot` (src/status/status-types.ts), present only when at least one group has a cap, so a team with no per-role caps keeps today's snapshot and JSON shape. `snapshotForStatus` (src/status/status-data.ts) copies the `collectBudget` result through. `scopeSnapshotToRoles` keeps only the caps whose base still has a shown role row, and omits the field when none remain, so `status --role clean` does not list another role's cap.
- `renderStatusSpans` (src/ui/status-render.ts) appends one dim line per entry after the table's totals row and before the existing `model (every role)`/`* custom role` footnotes: `daily cap (<role>): $<spent> of $<cap> spent today (<not holding|holding now — no new runs until local midnight>)`, then ` · shared by <roleIds joined ", ">` when more than one instance shares it, then ` · ~cap at HH:MM` when `capHitAt` is non-null. Role name through `roleLabel`, money through `usd`, clock through `clockHm` (src/text/datetime.ts, the helper `budgetBadge` already uses for its own `~cap at`). A snapshot with no `roleCaps` prints no line, leaving the table byte-identical.
- `budgetAndPauseFields` (src/ui/status-payload.ts) includes `roleCaps: snap.roleCaps` (omitted when undefined), so `tumwater status --json` carries the same facts a script would otherwise scrape from the table.
- docs/cli.md's `tumwater status` row gains a clause naming the footnote line, its shared and forecast suffixes, its holding wording and the `roleCaps` JSON field.
**Files touched.** src/status/status-types.ts, src/status/status-budget.ts, src/status/status-data.ts, src/ui/status-render.ts, src/ui/status-payload.ts, test/status-data-budget.test.ts, test/status-render.test.ts, test/status-payload.test.ts, docs/cli.md.
**Acceptance criteria.**
- With `maxDailyCostUsdPerRole: { clean: 10 }` and a today-stamped clean runner state at `dayCostUsd: 3`, `tumwater status` prints `daily cap (clean): $3.00 of $10.00 spent today (not holding)`; a snapshot carrying a non-null `capHitAt` for that entry ends the same line with ` · ~cap at <HH:MM>`, and a null one adds no forecast.
- With `feature: 10` and feature-1 and feature-2 each at $3.00 today, exactly one line reads `daily cap (feature): $6.00 of $10.00 spent today (not holding) · shared by feature-1, feature-2`; no line names a single instance as its own cap, and an uncapped role gets no line.
- A group over its cap reads `(holding now — no new runs until local midnight)` and carries no `~cap at` suffix.
- A team with no `maxDailyCostUsdPerRole` prints exactly today's table, and `tumwater status --json` has no `roleCaps` key; with a cap set, that JSON carries `roleCaps` entries holding `base`, `capUsd`, `spentUsd`, `over`, `roleIds` and `capHitAt` (`null` when no forecast stands).
- `tumwater status --role clean` prints only clean's cap line, and the header, the `today`/`cost` cells, the totals row and every existing no-cap table assertion are unchanged.
- test/status-data-budget.test.ts, test/status-render.test.ts and test/status-payload.test.ts pass, including a new data case proving `capHitAt` is `projectCapHit`'s result for the same spend and cap.
**Do not.** Change `roleCapVerdicts`, `rolePhase`, `budgetBadge`, the header, the role-table columns or the `today`/`cost` cells; add a flag or config key; print a line for the director or for an uncapped group; or add a dashboard role-table twin (the role drawer already shows the cap).

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
