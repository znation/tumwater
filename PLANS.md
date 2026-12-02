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

### The GitHub-issues read names a director-reported fix on each list row and stops counting it as waiting, so a fixed-but-unclosed issue is visible without opening its detail (planned 2026-12-01 by the plan role; independent of both waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, and the history entry takes src/history/, test/run-detail*.ts and docs/cli.md's history row; this entry takes none of those and edits docs/cli.md's issues row; touches src/github/github-issues-state.ts src/github/issue-queue.ts src/github/github-issues-render.ts src/ui/gui/gui-client-settings.ts test/status-data.test.ts test/github-issues-render.test.ts test/github-issue-queue.test.ts test/gui-client-settings.test.ts docs/cli.md docs/config.md docs/invariants.md)

**Goal.** The mirror's standing blue `github-mirror` banner counts `githubIssuesSummary`'s
`unmirrored` fold, which drops a director-declined issue but not one the director reported fixed
(`fixedIn`). The queue already skips a `fixedIn` issue (`nextIssuePrompt`), so the issue is never
offered again; yet the banner keeps calling it waiting for the director. On an install with
`githubIssues.close: false` the close pass never runs, so the issue stays open on GitHub forever
and the banner never clears; while `close` is on, the same issue is already counted by the
`waitingPush` banner and is double-counted as waiting to be mirrored. The issues read's list row
also says only `not mirrored`, so an operator cannot see a fixed-but-unclosed issue without
opening its `--show` detail. Make a director-reported fix a settled state on both fronts: drop it
from the waiting fold, and name `fixed` on the list row in the CLI and the dashboard card.

**Approach.**
- `src/github/github-issues-state.ts`: add `export function isFixedHold(ledger: GithubIssuesLedger,
  row: GithubIssueRow): boolean` beside `isDeclinedHold`, true exactly when
  `ledger.fixedIn?.[String(row.number)]` is defined, documented as the one gate deciding when a
  director-reported fix settles a row. In `githubIssuesSummary`'s `unmirrored` filter add
  `&& !isFixedHold(ledger, issue)`, and widen the `unmirrored` field's doc comment to "not declined
  and not fixed". Leave `untrusted`, `waitingPush`, `mirrorLabel`, `gh`, `reason` and
  `upstreamClosed` untouched.
- `src/github/issue-queue.ts`: replace `nextIssuePrompt`'s inline `if (ledger.fixedIn?.[key])
  continue;` with `if (isFixedHold(ledger, row)) continue;` and import the predicate, so the queue
  and the fold read one gate. The queue's behavior is unchanged: a `fixedIn` issue is still never
  offered.
- `src/github/github-issues-render.ts`: in `renderIssues`, after the row's
  `mirrored`/`not mirrored` segment and before the age segment, append `, fixed` when the row is
  an open row (`r.wasClosed !== true && r.upstreamClosed !== true`) carrying `r.fixedIn`. The row
  then reads e.g. `1. #2 — Two — trusted, not mirrored, fixed, updated 0s ago`; a row without
  `fixedIn`, and every closed or lost row, keeps today's text.
- `src/ui/gui/gui-client-settings.ts`: in the card's `renderIssues` row, add a `<span>fixed</span>`
  between the mirrored and trusted spans under the same open-row and `r.fixedIn` condition, so the
  card names the same state as the terminal row.
- `docs/invariants.md`: add `### INV-DE9: the mirror counts a director-reported fix as settled, so
  its standing banner clears` after INV-DE8, in the section's **Guarantee.** / **Binds.** /
  **Pinned by.** shape, binding `isFixedHold`, `githubIssuesSummary`'s `unmirrored`,
  `nextIssuePrompt`, and the two row renderers, and naming the tests below.
- `docs/cli.md`'s `tumwater issues` row: say a list row whose issue a director reported fixed names
  `fixed` before its age (`--show` still names the full sha), and that such an issue no longer
  counts as waiting to be mirrored.
- `docs/config.md`'s `githubIssues` row: in the `close` sentence, say that with `close` off an
  issue a director reports fixed is named `fixed` by the issues read and is no longer counted as
  waiting.

**Files touched.** src/github/github-issues-state.ts, src/github/issue-queue.ts,
src/github/github-issues-render.ts, src/ui/gui/gui-client-settings.ts,
test/status-data.test.ts, test/github-issues-render.test.ts, test/github-issue-queue.test.ts,
test/gui-client-settings.test.ts, docs/cli.md, docs/config.md, docs/invariants.md.

**Acceptance criteria.**
- Given a ledger with two trusted unmirrored open issues, one carrying
  `fixedIn: { sha, at }` and one merely queued, `githubIssuesSummary` reads `unmirrored: 1`; the
  status snapshot's `githubIssues.unmirrored` is 1 and the `github-mirror` banner detail reads
  `1 open issue on acme/widgets is waiting for the director to mirror it`. Without the `fixedIn`
  record the same ledger reads `unmirrored: 2` and the banner counts both.
- `tumwater issues` over a ledger whose open issue #2 carries `fixedIn: { sha: "abc1234", at }`
  prints `1. #2 — Two — trusted, not mirrored, fixed, updated <age>`; the same ledger without
  `fixedIn` prints today's row byte-identically, and a closed row or an upstream-lost row keeps
  its current text even when the ledger also holds `fixedIn` for its number.
- The dashboard GitHub-issues card's row for that issue carries `<span>fixed</span>` between its
  mirrored and trusted spans; a row without `fixedIn` has no such span.
- `tumwater issues --show <n>` still prints its existing `fixed by <sha>` line, and
  `tumwater issues --json` is unchanged (its rows already carry `fixedIn`).
- `nextIssuePrompt` still returns null for a `fixedIn` issue; the existing
  "a fixed issue is never offered" case passes unchanged.
- docs/invariants.md's new INV-DE9 names the predicate, the fold, the queue and both row
  renderers, and every test it cites appears in the file it names.

**Do not.** Add a `--fixed` flag or any new state filter; change `close`, the close pass, the
closer's records or the ledger file format; change the header's open/closed/upstream counts; move
a fixed issue to a new list section; mark a row fixed from `waitingPush` alone, or mark a closed
or upstream-lost row fixed; change `--show`'s state lines or `--json`'s fields.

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
