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

### `tumwater report` and `tumwater report --since` name how long each team-wide gate held new runs in the window — the budget cap, quiet hours, the disk floor and the maintenance allowance — so an operator sees why the team started fewer runs instead of only the runs that happened (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater-team status` budget-header entry (src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md) and the `tumwater status` per-role-cap entry (src/status/, src/ui/status-render.ts, src/ui/status-payload.ts, docs/cli.md); none of them names src/report/ or src/cli/cli-help-text.ts's `report` stanza, and this entry adds no status snapshot field, config key or team-view line; touches src/report/report-holds.ts src/report/report-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/cli/cli-help-text.ts test/report-holds.test.ts test/report-data.test.ts test/report-scope.test.ts docs/how-it-works.md)
**Goal.** A window report says how many runs, tokens and commits the team produced, and `--since` compares those totals with the equal-length window before. Neither says how much of the window the team was deliberately held: while `budget_paused`, `quiet_hours_started`, `disk_low` or `maintenance_quota_hold` stands, roles start no new runs, so a low run count can mean a team that was idle and a team that was gated look the same. The event log already records each hold and its lift — `budget_paused`/`budget_resumed`, `quiet_hours_started`/`quiet_hours_ended`, `disk_low`/`disk_ok`, `maintenance_quota_hold`/`maintenance_quota_resumed` — and the report already sums main's own red spells from the same kind of pair. Sum these gates the same way and name them on the report.
**Approach.**
- New `src/report/report-holds.ts`, pure over an event list like `report-main-red.ts`: `export type GateId = "budget" | "quiet-hours" | "disk" | "maintenance"`, a const `GATE_HOLD_PAIRS` naming each opener type, its closer type and its `GateId`, and `export function gateHeldMs(events: readonly HarnessEvent[], fromMs: number, toMs: number): Partial<Record<GateId, number>>`. Keep one open start per gate over events whose `ts` is a number in `[fromMs, toMs)`, in log order: an opener while that gate is already open keeps the earlier start (a repeated pause does not reset the clock), a closer with an open start adds `ts - start`, a closer with no opener is ignored, and a spell still open at `toMs` adds `toMs - start`. Return only gates whose summed ms is above 0, so a hold-free window returns `{}` and every existing report shape stays byte-identical.
- `src/report/report-fold.ts`: add `holdEvents: HarnessEvent[]` to `ReportFoldEntry` beside `redEvents`, initialized `[]` in the full-read entry and appended in `foldEventInto` when the event's type is in `GATE_HOLD_PAIRS` (both openers and closers), so the day collector reads gate spells from the one memoized window read instead of a second log read. The append path already routes every line through `foldEventInto`, so the incremental fold grows it too.
- `src/report/report-types.ts`: add `heldByGateMs?: Partial<Record<GateId, number>>` to `ReportTotals` (its doc comment: each team-wide gate's held wall-clock in the window, team-only, absent when no gate held). `DayTotals` and `SinceReport.totals` inherit it.
- `src/report/report-data.ts`'s `collectReport`: after `foldSeriesTotals`, when `bases === undefined` call `gateHeldMs(foldEntry.holdEvents, dayAt(days - 1, now).getTime(), now.getTime())` — the same start `applyMainRedToSeries` uses — and spread the result into the returned `totals` only when it has entries. A role-scoped report omits it.
- `src/report/report-since-data.ts`'s `collectReportSince`: compute the same over `raw.events` and `[cutoff, end)` (the window `mainRedMs` already uses), and spread it into `totals` only for the team scope and only when non-empty. A hold whose opener lies before `cutoff` is not counted, the rule `report-main-red.ts` already documents for a spell open before the window; state that rule in the file's comment.
- `src/report/report-render.ts`: in `pushReportSummary`, after `priorLine` and before the merge-share line, push one line when `t.heldByGateMs` has entries: `**Held by gates:** budget 2h · quiet hours 8h · disk floor 30m · maintenance 1h`, in that fixed order, skipping each gate at 0 and formatting each span with `durationLabel`. Both the day render and the `--since` render call this helper, so the two shapes cannot drift.
- `src/cli/cli-help-text.ts`: the `report` stanza's prose names the line and its four gates (in both the day and `--since` forms). `docs/how-it-works.md`'s **Spend and pausing** section gains one sentence saying the day report and `--since` name the window's held wall-clock by gate.
**Files touched.** src/report/report-holds.ts, src/report/report-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/cli/cli-help-text.ts, test/report-holds.test.ts, test/report-data.test.ts, test/report-scope.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- `gateHeldMs` over events `budget_paused` at t0 and `budget_resumed` at t0+2h returns `{ budget: 7200000 }`; two budget spells in the window sum; a second `budget_paused` while open leaves the total measured from the first; a `budget_resumed` with no earlier opener, and any pair outside `[fromMs, toMs)`, add nothing; a `disk_low` with no `disk_ok` inside the window counts from its opener to `toMs`.
- An events fixture with one 2 h budget spell and one 30 min disk spell in the reported window makes `tumwater report` print `**Held by gates:** budget 2h · disk floor 30m` (no quiet-hours or maintenance segment) and `tumwater report --json` carry `totals.heldByGateMs` equal to `{ budget: 7200000, disk: 1800000 }`; the same report over a window with no gate events prints the pre-change output byte-for-byte and carries no `heldByGateMs` key.
- `tumwater report --since 1d` over the same events prints the same line and carries the same `heldByGateMs` on its `totals`; a hold whose opener is before the cutoff and whose lift is inside the window contributes nothing.
- A role-scoped report (`tumwater report --role clean`, and `--since --role clean`) prints no `Held by gates` line and its `--json` has no `heldByGateMs`, even when a budget hold stands in the window.
- The prior-window comparison, the totals line, the merge-share and notional lines, and the series table are unchanged; `tumwater report --json` gains only this totals key.
- test/report-holds.test.ts (new), test/report-data.test.ts and test/report-scope.test.ts pass, with the new cases named for the pair rules above; no existing assertion changes except a whole-object totals assertion that gains the absent-or-present key.
**Do not.** Include per-role caps (`role_cap_paused`/`role_cap_resumed`), model-check, rate-limit or subscription-window holds, `maintenance_quota_hold`'s bootstrap/maintenance variants, or an operator pause: they are per-role or not one of the four team-wide gates, and per-role caps are a follow-up. Add a per-day series field, a dashboard chart or line, a new event type, a `report` flag, or a second log read. Change `report-main-red.ts`, `priorTotals`, or the events the harness emits.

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
