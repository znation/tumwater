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

### The dashboard's Backlog progress tile names how many open entries are ready and how many are held, so an operator sees whether an idle team actually has claimable work instead of only a total that counts blocked parts (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the `tumwater report` held-by-gates entry (src/report/, test/report-*.test.ts, src/cli/cli-help-text.ts, docs/how-it-works.md's spend section); neither names src/ui/gui/gui-client-team.ts or test/gui-client-team.test.ts, and this entry adds no status snapshot field, CLI output, `/api/status` key or config knob; it edits docs/how-it-works.md's dashboard-progress paragraph, a different paragraph from the report entry's spend section; touches src/ui/gui/gui-client-team.ts test/gui-client-team.test.ts docs/how-it-works.md)
**Goal.** The dashboard's today's-progress Backlog tile shows one number — every open plan and bug — but many of those entries carry a hold (a refused or needs-review note, a waiting prerequisite, a recurrence wait), so an operator looking at a 12-entry backlog beside an idle team cannot tell whether 12 entries are claimable or none are. The Backlog card's Ready only and Held only toggles already answer this per row, but the progress tile above them does not. Name the claimable and held counts on the tile, counting the same way the card's Ready toggle does.
**Approach.**
- `renderStats` in src/ui/gui/gui-client-team.ts already reads `d.plans`, `d.bugs`, `d.questions` and the payload's index-parallel `d.planBlocked`/`d.bugBlocked` booleans (src/ui/status-payload.ts's backlog fields). Count `held` as the `true` entries across the two parallel arrays; a missing array, or one shorter than its titles, contributes no held rows for the missing entries, so a payload from a server that predates those fields counts every row ready.
- Keep the tile's value exactly `String(plans + bugs) + " <small>open</small>"`. Prefix the sub line with `plural(ready, "ready") + " · "` and, only when `held > 0`, append `" · " + held + " held"` before the existing questions clause; leave the existing `plural(plans, "plan") + " · " + plural(bugs, "bug")` text in place between them. `plural` is the same helper the line already uses, so `1 ready` and `0 ready` read correctly.
- docs/how-it-works.md's dashboard paragraph (the "today's progress" clause) gains one sentence saying the Backlog tile names how many open entries are ready and how many are held.
**Acceptance criteria.**
- With plans A, B, C and `planBlocked: [false, true, false]`, bugs D, E and `bugBlocked: [true, false]`, and one question, the Backlog tile's value reads `5 <small>open</small>` and its sub reads `3 ready · 3 plans · 2 bugs · 2 held · 1 question`.
- With every open entry blocked, the sub starts `0 ready` and names the held count; with no entry blocked, the sub carries no `held` segment (for example `2 ready · 1 plan · 1 bug`).
- A payload without `planBlocked`/`bugBlocked`, or with shorter arrays than the title lists, counts the rows it does not mark as ready; a payload with no plans or bugs reads `0 <small>open</small>` and a sub starting `0 ready`.
- The In flight, Merged today and Runs today tiles are unchanged, and test/gui-client-team.test.ts passes with cases pinning the three outcomes above.
**Do not.** Change the Backlog card's tabs, its Ready only/Held only toggles, row order, series folding or row actions; change the tile value's open count; add a status snapshot field, CLI output, `/api/status` key, config knob or second backlog reader; or count a held entry from anything but the payload's `planBlocked`/`bugBlocked` booleans.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
