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

### `tumwater doctor`'s `stale plans` row names planned entries that have waited 14 or more days for a feature run, so a stuck queue is visible without reading `plan --list` (planned 2026-12-01 by the plan role; independent of every waiting entry — none touches src/doctor/ or test/doctor*.ts, and the team-status entry edits docs/how-it-works.md's `tumwater-team status` sentence while this one edits the doctor-row sentence below it; touches src/doctor/doctor-backlog.ts src/doctor/doctor-backlog-plans.ts src/doctor/doctor.ts src/doctor/doctor-check-names.ts test/doctor-backlog.test.ts test/doctor.test.ts docs/feature-doctor.md docs/how-it-works.md)

**Goal.** `tumwater plan --list` shows each waiting plan's age, but only when the operator
asks. `tumwater doctor` warns on stale questions (7 days) and stale bugs (3 days), yet a planned
entry free for the feature role can sit for weeks while the doctor reports every row ok:
feature disabled, feature failing, or a queue long enough that the entry never reaches a
runner. Add the sibling `stale plans` row: a planned entry with no hold, no live claim, and a
filing stamp at least 14 days old is named with the plan-role position `plan --list` prints and
the same `--top`/`--cancel` remedies the stale-bugs row gives.

**Approach.**
- `src/doctor/doctor-backlog.ts`: beside `STALE_BUG_DAYS`, add `export const STALE_PLAN_DAYS = 14`
  documented as an opinionated default with no knob, long enough that a plan waiting behind the
  queue's head or a part in flight does not warn.
- `src/doctor/doctor-backlog-plans.ts`: add `checkStalePlans(root)`, in the shape of
  `checkStaleBugs` (`doctor-backlog-bugs.ts`). `readBacklogChecked(root, "PLANS.md")` supplies
  the no-file outcome; read `plannedPlanEntries(root)` and `backlogInProgress(root).plans`
  (import `backlogInProgress` and `entryHoldAgainst` from `../backlog/backlog-eligibility.js`,
  `plannedPartKeys` from `../backlog/backlog-parts.js`; add `ageInDays` and `filingDate` to the
  `../backlog/backlog.js` import). Build `plannedPartKeys(planned)` once, as `checkHeldBugs`
  does. For each planned entry, skip it when `entryHoldAgainst(entry, parts) !== null` (a
  Refused or Needs-review note, or an unmerged prerequisite) or its parallel claim is non-null
  (a role is on it); skip an undated heading;
  collect `{ position: index + 1, title, days: ageInDays(stamp) }` when `days >=
  STALE_PLAN_DAYS`. Warn once, naming the first as `PLANS.md plan #<position> "<title>" has
  waited <days> d for a run`, the rest through `andMore` as `#<position> "<title>"`, and the
  remedy `check that the feature role is enabled and not failing, move it up with \`tumwater
  plan --top <position>\`, or retract it with \`tumwater plan --cancel <position>\``. The ok row
  reads `no planned plan free for the feature role has waited more than 14 days for a run`.
- `src/doctor/doctor.ts`: register `{ name: "stale plans", run: () => checkStalePlans(root) }`
  directly after the `stale bugs` row.
- `src/doctor/doctor-check-names.ts`: add `"stale plans"` at the same position in
  `DOCTOR_CHECK_NAMES`.
- `test/doctor-backlog.test.ts`: add cases beside the stale-bug ones (the file's
  `daysAgoStamp`/`stampAge` helpers already exist): one stale plan warns with its position,
  title and whole-day age; several warn once with the `andMore` tail; fresh, undated, Refused,
  Needs-review, prerequisite-held, claimed and Done entries all read ok; a missing PLANS.md
  reads `no PLANS.md — nothing to verify`. A claimed plan is built with `freshRunnerState` +
  `saveRunnerState` (imported from `../src/runner/runner-state.js`, as
  test/doctor-checks.test.ts does) carrying a claim whose `key` is the entry's title.
- `test/doctor.test.ts`: add `"stale plans"` to the hard-coded expected row-name list after
  `"stale bugs"`.
- `docs/feature-doctor.md`'s Backlog health list and `docs/how-it-works.md`'s doctor-row
  sentence: name the new row.

**Files touched.** src/doctor/doctor-backlog.ts, src/doctor/doctor-backlog-plans.ts,
src/doctor/doctor.ts, src/doctor/doctor-check-names.ts, test/doctor-backlog.test.ts,
test/doctor.test.ts, docs/feature-doctor.md, docs/how-it-works.md.

**Acceptance criteria.**
- Given PLANS.md with one `## Planned` entry stamped 15 days ago and no note, claim or
  `requires` clause, `tumwater doctor stale plans` prints one warn row whose detail begins
  `PLANS.md plan #1 "<title>" has waited <n> d for a run`, with `<n>` the whole days the
  `plan --list` age suffix shows, and ends with the `plan --top 1` and `plan --cancel 1`
  remedy.
- With two such entries the row names the first and adds `(and 1 more: #2 "<title>")`; with
  only fresh (13-day), undated, Refused, Needs-review, prerequisite-held, claimed or Done
  entries the row reads ok with `no planned plan free for the feature role has waited more than
  14 days for a run`; a missing PLANS.md reads `no PLANS.md — nothing to verify`.
- `tumwater doctor --list-checks` and shell completion include `stale plans` between `stale
  bugs` and `held bugs`, and the full report lists the row in that position.
- Existing doctor tests pass unchanged except the two updated expected-name lists; the new
  cases pass.

**Do not.** Warn on a plan held by a note or an unmerged prerequisite, or on one a role
currently claims; change `plan --list`, the stale-bug or stale-question thresholds, or any
existing doctor row's wording or order; add a flag or a dashboard alert.

### `tumwater history <role> <n>` names the landed commit's post-merge review state when the review queue still holds it, so an operator reading a run's trail sees a review pending, failing, rejected, or fixed without checking `tumwater reviews` by hand (planned 2026-12-01 by the plan role; independent of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the report entry takes src/report/ and test/report*, and the doctor entry takes src/doctor/ and test/doctor*; none names src/history/, test/run-detail*.ts, or docs/cli.md's history row, while the report entry edits that file's report row; touches src/history/run-detail-data.ts src/history/run-detail-render.ts test/run-detail-data.test.ts test/run-detail.test.ts docs/cli.md)

**Goal.** `tumwater history <role> <n>`'s summary header names the run's result, the pinned
commit, `merged as` when a rebase changed the sha, and any operator revert. The post-merge
review of the landed commit happens after the run, under the reviewer role, so it is not in the
run's trail. When the landed commit still sits in `.tumwater/state/post-review.json`, name its
state in the same header, so an operator reading one run sees a turned-back or stuck review
without cross-checking `tumwater reviews`. The dashboard's run drill-down renders the same
header through `renderRunDetail`, so it shows the same cell.

**Approach.**
- `src/history/run-detail-data.ts`: import `readPostReviews` from
  `../review/post-merge-review.js` and `postReviewState`, `type PostReviewState` from
  `../review/post-merge-review-render.js`. Add an optional `postReview` to `RunDetail`:
  `{ state: PostReviewState; failures: number; reasons: string[]; fixed: string | null }`,
  documented as the live queue entry's state for the run's landed sha and absent when the queue
  holds no entry for it.
- In `detailFrom`, after `detail.reverted = revertedOf(detail, all)`, set
  `detail.postReview = postReviewOf(root, detail)`.
- `postReviewOf(root, d)`: target = `d.mergedSha ?? runCommitSha(d)`; return undefined when the
  target is null. Find `readPostReviews(root).find((e) => e.commit === target)`; when none,
  return undefined; else return
  `{ state: postReviewState(entry), failures: entry.failures ?? 0, reasons: entry.rejected ?? [], fixed: entry.fixed ?? null }`.
  `readPostReviews` is stat-cached and degrades a missing or torn `post-review.json` to `[]`.
- `src/history/run-detail-render.ts`: add a `postReviewCell(d)` helper and push its cell last in
  `runHeaderSuffixCells` (after the revert cell). Wording: `waiting` →
  `post-merge review pending`; `failing` →
  `post-merge review failing (${plural(failures, "failed review run")})`; `rejected` →
  `post-merge review rejected` plus ` — ${firstReason(reasons)}` when `reasons` is non-empty;
  `fixed` → `post-merge review fixed as ${shortSha(fixed)}`. Import `firstReason` and `plural`
  from `../text/phrases.js`; `shortSha` is already imported.
- `docs/cli.md`'s history row: add a sentence naming the new header cell, its four states, and
  that it is absent when the queue holds no entry for the landed commit.

**Files touched.** src/history/run-detail-data.ts, src/history/run-detail-render.ts,
test/run-detail-data.test.ts, test/run-detail.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a run whose landed sha matches a queue entry with no `failures`, `rejected` or `fixed`,
  the header's first line ends with `· post-merge review pending`.
- Given `failures: 2`, it ends with `· post-merge review failing (2 failed review runs)`;
  `failures: 1` reads `(1 failed review run)`.
- Given `rejected: ["a.test.ts fails", "b.test.ts fails"]`, it ends with
  `· post-merge review rejected — a.test.ts fails`; `rejected: []` reads
  `· post-merge review rejected`.
- Given `fixed: "<40-hex sha>"`, it ends with `· post-merge review fixed as <first 7 chars>`.
- Given no matching queue entry, or a missing or torn `post-review.json`, the header's first line
  is byte-identical to today's and the `--json` payload has no `postReview` key.
- `tumwater history <role> <n> --json` carries `postReview` `{ state, failures, reasons, fixed }`
  for a matched entry; GET `/api/run`'s `text` carries the same header cell.
- test/run-detail-data.test.ts covers the matched, absent and torn-queue cases;
  test/run-detail.test.ts pins each of the four header cells and the no-entry unchanged header.

**Do not.** Read or change the review queue's file format, the drain, or `tumwater reviews`; add
a clock or live countdown to the render; show a cell for a pre-merge review or for a commit with
no queue entry; change the run trail's event lines.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
