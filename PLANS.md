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

### `tumwater-team status`'s queued lines name each waiting merge's whole-queue position and wait, and the change currently on the merge path, so a run reading its team can tell a stuck merge from a full queue (planned 2026-12-01 by the plan role; independent of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the ci-parity entry takes src/roles/, src/ui/gui/gui-client-drawer.ts and their tests, and neither names src/team-cli.ts or test/team-cli.test.ts; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status` (src/team-cli.ts) prints the header's `merge queue: <depth>`
and then one `queued: <role> — <summary>` line per waiting merge. It names neither how long
each change has waited nor which change is currently merging, while the dashboard's Merge queue
card prints both (its `queueEntryLineHtml`). A run reading its team therefore cannot tell a
queue of fresh entries from one stuck behind a long merge. Give each queued line its
whole-queue position, its wait, and — for the change the merge marker holds — the same
`merging <elapsed> · <stage>` label the dashboard uses.

**Approach.**
- In src/team-cli.ts, import `queueEntryMergeLabel` from `../merge/merge-slot.js` and
  `humanSince` from `../text/datetime.js` (`humanAgo` is already imported from there).
- In `statusLines`, build the queued lines from `snap.mergeQueue.entries ?? []` with the
  entry's index: `queued <i+1>/<entries.length>: <role> — <displayText(summary)>`, then
  ` · waiting <humanSince(enqueuedAt, now)>` when `enqueuedAt` is a finite number, then
  ` · <queueEntryMergeLabel(e.sha, snap.mergeQueue.inFlight, now)>` when that label is
  non-empty. The header's `merge queue: <depth>` and every role line stay as they are.
- Update the file's docblock and the `USAGE` status line to say a queued line names its
  position, wait and (while merging) the live merge stage.
- docs/how-it-works.md's `tumwater-team` sentence (the `tumwater-team status` parenthetical
  near the run-reads-the-team paragraph) says the queued lines name their position, wait and
  the merging change's stage.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- With two queued merges (the first enqueued ten minutes ago, the second one minute ago), the
  two lines read `queued 1/2: <role> — <summary> · waiting 10m` and
  `queued 2/2: <role> — <summary> · waiting 1m`, in enqueue order, and the header still ends
  `merge queue: 2`.
- With a live orchestrator info file and a merge marker naming the first entry's sha
  (`writeMergeMarker` with a `changes` record in `merging`, `startedAt` ten minutes before the
  run, stage `build-check`), the first line ends ` · merging 10m · checking` and the second
  line contains no `merging`; a marker naming a sha that is not queued leaves every line
  without `merging`.
- The existing status test's queued-line assertion is updated to the new shape; the role
  lines, the header's main-check text, the 4,096-byte cap and the read-only guarantee (no file
  under the team root's `.tumwater` changes) still pass unchanged.

**Do not.** Change the dashboard, the status snapshot, `queueEntryMergeLabel`, or the header's
`depth` semantics; add a flag or subcommand; write anything under the team root.

### `tumwater issues --show <n>` and the dashboard issue view name the backlog entry that mirrors the issue, so an operator reading why an issue was left alone sees which plan or bug carries it instead of only `mirrored` (planned 2026-12-01 by the plan role; independent in files of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the ci-parity entry takes src/roles/, src/ui/gui/gui-client-drawer.ts and their tests, and the team-status entry takes src/team-cli.ts and test/team-cli.test.ts; this one takes none of those and edits different docs/cli.md rows and docs/how-it-works.md sentences; the read surface has no `mirrored by` line today — `grep -rn "mirrored by" src` names only a comment in src/github/issue-queue.ts and the issue-close comment; touches src/github/github-issues-render.ts src/cli/cli-query-commands.ts src/gui/gui-issues-commands.ts test/github-issues-render.test.ts test/cli-issues.test.ts test/gui-issues.test.ts docs/cli.md docs/how-it-works.md docs/invariants.md)

**Goal.** `tumwater issues --show <n>` and `GET /api/issues-show?position=<n>` say a row is
`mirrored`, and when every mirroring entry is retired they say so, but neither names the entry
itself. An operator asking why issue #7 was left alone can see that some backlog heading carries
`mirrors GitHub issue #7` only by grepping four files. Name each mirroring entry — its backlog
file, its section and its heading — in the issue detail on both read front ends, and carry the
same entries in the detail's `--json` row, so the answer is in the read that already exists.

**Approach.**
- In `src/github/github-issues-render.ts`, import the `MirrorEntry` type from
  `./issue-mirrors.js` (type-only) and add an optional `mirrors?: MirrorEntry[]` to `IssueRow`,
  documented as the entries whose `### ` heading mirrors this issue, read at the ledger's branch
  tip.
- Extend `renderIssueDetail(row, position, now, mirrors: readonly MirrorEntry[] = [])`: after
  `issueStateLines` and before the body excerpt, print one `  mirrored by <file> (<section>):
  <heading>` line per entry, in the order `mirrorStates` returns them (the four-file order
  BUGS.md, PLANS.md, BUGS-FIXED.md, PLANS-DONE.md, then `MIRROR_SECTIONS` order). A retired
  entry is named like any other; its heading already carries the retired stamp.
- In `cmdIssuesShow` (`src/cli/cli-query-commands.ts`), read the ledger once, resolve the row
  with `issueAtPosition`, and when `row.mirrored` is true read
  `await mirrorsAtTip(root, ledger.branch)` and pick `.get(row.number) ?? []`; pass that array to
  `renderIssueDetail` and, with `--json`, spread it into the row as `mirrors` only when
  non-empty.
- In `handleIssuesShow` (`src/gui/gui-issues-commands.ts`), make the handler async and do the
  same read for the ledger's row, so its `text` is `renderIssueDetail`'s output verbatim with
  the same lines. `handleIssuesList`, the list rows, and the header counts stay untouched; the
  list request still reads only the ledger.
- Update the issue-detail sentence in docs/cli.md's `tumwater issues` row and the dashboard
  `GitHub issues` card sentence in docs/how-it-works.md to say the detail names each mirroring
  entry (file, section, heading) from the backlog at the ledger's branch tip. Update
  docs/invariants.md's INV-DE6 guarantee, Binds and Pinned by to record that the detail read now
  also reads the four backlog files through `mirrorsAtTip` and still calls no `gh` and writes
  nothing; the numbering, count and state-filter guarantees are unchanged.

**Files touched.** src/github/github-issues-render.ts, src/cli/cli-query-commands.ts,
src/gui/gui-issues-commands.ts, test/github-issues-render.test.ts, test/cli-issues.test.ts,
test/gui-issues.test.ts, docs/cli.md, docs/how-it-works.md, docs/invariants.md.

**Acceptance criteria.**
- Given a repo whose branch tip has `BUGS.md` `## Open` heading `### Heap OOM (mirrors GitHub
  issue #7)` and `PLANS-DONE.md` `## Done` heading `### Ship the fix (mirrors GitHub issue #7) —
  done …`, and a ledger whose issue #7 sits at position 2 with `mirrored: true`, `tumwater
  issues --show 2` prints `  mirrored by BUGS.md (Open): Heap OOM (mirrors GitHub issue #7)` and
  `  mirrored by PLANS-DONE.md (Done): Ship the fix (mirrors GitHub issue #7) — done …` before
  the body excerpt.
- A `## Open` body paragraph that merely quotes `mirrors GitHub issue #7`, with no `### `
  heading carrying the phrase, adds no `mirrored by` line; an issue whose ledger row has
  `mirrored: false`, even beside a mirroring heading at the tip, adds none.
- `tumwater issues --show 2 --json` carries `mirrors` as that two-entry array of `{ file,
  section, heading, retired }` (`retired: true` for a heading carrying a retired stamp); an
  issue with no named entry carries no `mirrors` key.
- `GET /api/issues-show?position=2` answers `text` containing the same two `mirrored by` lines,
  and its `text` remains `renderIssueDetail`'s output verbatim; the list endpoint's rows, counts
  and state filter are byte-identical to before.
- Existing render, CLI issues and GUI issues tests pass, with the direct `handleIssuesShow`
  test calls awaiting the now-async handler.

**Do not.** Change the issue list rows, the header counts, the position numbering, the state
filter or the ledger; add a reader of the phrase outside `mirroredNumbersOf`/`mirrorStates`; call
`gh`; write any file; or add a mirror line for a row the ledger does not mark `mirrored`.

### `tumwater report` and `tumwater report --since` tally the post-merge reviews dropped without a verdict, by role, so an operator sees the commits left unreviewed instead of finding them only in the event log (planned 2026-12-01 by the plan role; independent in src of every waiting entry — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the team-status entry takes src/team-cli.ts and test/team-cli.test.ts, and the issue-detail entry takes src/github/github-issues-render.ts, src/cli/cli-query-commands.ts, src/gui/gui-issues-commands.ts and their tests; none names src/report/ or test/report*; its docs edits land in docs/cli.md's report row and docs/invariants.md's INV-R5, different lines from the waiting issue entry's issues row and INV-DE6; touches src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-usage-fold.test.ts test/report.test.ts docs/cli.md docs/invariants.md)

**Goal.** The post-merge review drain drops an entry after `POST_REVIEW_FAILURE_LIMIT`
verdict-less runs and logs one `review_dropped` event (`src/merge/merge-post-review-drain.ts`),
whose `source` is the role whose commit it was; that commit stays on main unreviewed.
`tumwater reviews --requeue-dropped` can put those back, and `tumwater reviews --show` can read
one, but the usage report never says how many the team dropped or which role's changes went
unreviewed. The report already ranks `Post-merge rejections by role` (the afterMerge subset of
`review_rejected`) and `Refusals by role`; add the missing sibling: a per-role tally of
`review_dropped` events, in the day report and the `--since` report, carried in their `--json`
and narrowed like every other role map by a role-scoped report.

**Approach.**
- `src/report/report-usage-fold.ts`: add `droppedReviewsByRole: Record<string, number>` to
  `UsageFold` (documented as `review_dropped` events per source role) and to `zeroUsageFold()`
  as `{}`; add `else if (ev.type === "review_dropped") foldReviewDropped(target, ev);` to
  `foldUsageEvent`, the fold being `addTo(target.droppedReviewsByRole, eventRole(ev), 1)`.
- `src/report/report-types.ts`: add optional `droppedReviewsByRole?: Record<string, number>`
  to `ReportDay` and to `SinceReport`, documented zero-means-absent like the sibling maps.
- `src/report/report-data.ts`: in `applyTeamDay` and the role-scoped day path, add
  `setMapIfNonempty(day, "droppedReviewsByRole", fold.droppedReviewsByRole)` and its
  `narrowToRole(fold.droppedReviewsByRole, bases)` twin.
- `src/report/report-since-data.ts`: add the optional field to `sinceRoleMaps`' `Partial`
  group and return
  `...nonemptyObj<SinceReport>("droppedReviewsByRole", scopedByRole(acc.droppedReviewsByRole, bases))`.
- `src/report/report-render.ts`'s `pushReportFrictionLines`: directly after the
  `Post-merge rejections by role` line, add
  `pushPresentRankedLine(lines, "Dropped post-merge reviews by role", rankedBy(data.series, "droppedReviewsByRole"));`
  — present-only, so a drop-free report prints no new line and keeps today's exact output.
- `src/report/report-since-render.ts`'s `pushSinceFrictionLines`: the same line from
  `rankedRoleMap(data.droppedReviewsByRole ?? {})`, directly after its post-merge rejection line.
- `docs/cli.md`'s `tumwater report` row: add the `Dropped post-merge reviews by role` line to the
  enumerated report lines, naming `review_dropped` as its source and the zero-means-absent rule.
  `docs/invariants.md` INV-R5's Guarantee: one sentence saying each `review_dropped` folds into
  `droppedReviewsByRole` by its source role through the one `foldUsageEvent`, absent when none.

**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts,
src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts,
src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report.test.ts,
docs/cli.md, docs/invariants.md.

**Acceptance criteria.**
- Given a day whose events include two `review_dropped` events with `source: "feature"` and one
  with `source: "bugfix"`, the rendered day report contains exactly
  `**Dropped post-merge reviews by role:** feature — 2 · bugfix — 1` in the friction block after
  `Post-merge rejections by role`; the same day with no `review_dropped` event prints no such
  line and its output is unchanged from today's.
- A `--since` report over the same events renders the same line, ranking equal counts by role
  name (`bugfix` before `feature`); a role-scoped day report (`tumwater report --role feature`)
  counts only `feature`'s drops in the same line, and a role-scoped `--since` report does too.
- `tumwater report --json`'s day objects and `--since --json`'s document carry
  `droppedReviewsByRole` with `{"feature":2,"bugfix":1}` for that window; a drop-free report's
  JSON is byte-identical to today's (no key).
- `test/report-usage-fold.test.ts`: `foldUsageEvent` on one `review_dropped` increments
  `droppedReviewsByRole` for its source and leaves `zeroUsageFold().droppedReviewsByRole` empty
  when no drop was folded; an `review_failed`, `review_verdict` or `review_rejected` event
  changes it not at all.
- Existing report, report-scope, report-data and follow tests pass unchanged (the line and key
  are zero-absent), with the new drop cases added to test/report.test.ts.

**Do not.** Count `review_failed`, `review_rejected` or `review_verdict` events as drops; change
`merge-post-review-drain.ts`, `reviews --requeue-dropped`, the failure digest or any existing
report line's wording or order; add a flag; print the line or the JSON key on a drop-free report.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
