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

### The dashboard Usage view charts each day's dropped post-merge reviews by role, the browser twin of the report's `Dropped post-merge reviews by role` line, so an operator sees which role's commits went unreviewed over a window without reading the terminal report (planned 2026-12-01 by the plan role; independent of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the history entry takes src/history/, test/run-detail*.ts and docs/cli.md's history row, and the GitHub-issues `fixedIn` entry takes src/github/, src/ui/gui/gui-client-settings.ts and docs/cli.md's issues row; none names src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts or test/gui-client-report.test.ts; touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)

**Goal.** The day report and the `--since` report print `Dropped post-merge reviews by role`
from the day series' `droppedReviewsByRole` map (the `review_dropped` events per source role,
landed 2026-12-01). The dashboard Usage view charts every sibling friction map — Rejections,
Post-merge rejections, Revisions, Refusals, Image reroutes, Failed runs, Merge failures — but has
no chart for drops, so a window whose commits were dropped without a verdict shows that only in
the terminal. Add the chart, reading the same day-series field, so the browser and `tumwater
report` name the same drops.

**Approach.**
- `src/ui/gui/gui-client-report-chart.ts`, directly after `chartPostMergeRejectionsByRole`: add
  `function chartDroppedReviewsByRole(data) { return roleStackChart(data, "droppedReviewsByRole", (n) => plural(n, "dropped review"), countAxis, true); }`,
  with a short comment naming the CLI line it twins and saying a drop is a review the drain stopped
  without a verdict, not a rejection.
- `reportRoleOrder` in the same file: add `"droppedReviewsByRole"` to its seed-field list (the
  second array). A drop's source role can have no run, cost or rejection inside the window (the
  commit predates it), so without seeding that role is absent from the chart and its legend while
  the CLI line still names it; seeding gives it a zero row, exactly as a role that only rejected
  gets one today.
- `src/ui/gui/gui-client-report.ts`: add `const DROPPED_REVIEWS_TIP = "Post-merge reviews the drain stopped after too many failed runs without a verdict, by the role whose commit was left unreviewed. tumwater reviews --requeue-dropped can put them back.";`
  beside `POST_MERGE_REJECTIONS_TIP`. Keep it one plain string with no backticks: this file is one
  `String.raw` template, so a backtick would end it.
- In the Usage render chain, directly after the `Post-merge rejections by role` term and before
  `Revisions by role`, add
  `(seriesHasAny(d, "droppedReviewsByRole") ? block("Dropped post-merge reviews by role", chartDroppedReviewsByRole(d), undefined, DROPPED_REVIEWS_TIP) : "") +`.
- `test/gui-client-report.test.ts`: add a chart test beside the Post-merge rejections one and a
  chain test beside its chain test; update the existing tipped-call total assertion from 2 to 3 and
  its comment to name the three review-friction charts, since a third chart now passes a tip.

**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts,
test/gui-client-report.test.ts.

**Acceptance criteria.**
- Given a two-day series whose first day carries `droppedReviewsByRole: { feature: 2, bugfix: 1 }`,
  whose second carries `{ qa: 1 }`, and whose `runsByRole` names only `feature`, the chart draws
  three segments: titles `2026-09-01 · feature: 2 dropped reviews`,
  `2026-09-01 · bugfix: 1 dropped review` and `2026-09-02 · qa: 1 dropped review`, with `qa`
  present in the legend (a role that only dropped a review still earns its row and color).
- The chart's legend is byte-identical to `chartRunsByRole`'s legend for the same series.
- Given a series with no `droppedReviewsByRole` on any day, the chart renders no segments; an
  empty map on a day contributes none.
- The Usage render chain carries exactly one
  `seriesHasAny(d, "droppedReviewsByRole") ? block("Dropped post-merge reviews by role", chartDroppedReviewsByRole(d), undefined, DROPPED_REVIEWS_TIP) : ""`
  term, positioned after the Post-merge rejections by role term and before the Revisions by role
  term; a drop-free report renders no card with that title, and a report with drops renders it with
  the tip on its title.
- `test/gui-client-report.test.ts`'s tipped-call total reads 3, and every other existing
  assertion in the file passes unchanged.

**Do not.** Change `report-data.ts`, `report-usage-fold.ts`, `report-render.ts`, the
`review_dropped` event or its fold; change the CLI report line's wording, order or zero-absent
rule; add a flag, endpoint or `--json` key; add a tooltip to any chart other than the new one;
chart a zeroed role-scoped map as if it were team-wide.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
