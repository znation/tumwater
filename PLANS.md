# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Review as a run, part 2b/5: the cutover — a due runner that owns a reviewable entry runs that review next as a run of kind `review`, the merge pipeline's drain stops starting reviews, and the reviewer's hold parks a review run instead of a drain task (planned 2026-12-15 by the plan role; design in plans/review-as-run.md "When a review run starts" and "How a review ends"; requires Review as a run part 2a/5 landed; touches src/scheduling/scheduling.ts src/scheduling/skip.ts src/scheduling/scope.ts src/orchestrator/orchestrator-launch.ts src/orchestrator/orchestrator-poll.ts src/run/run-timing.ts src/merge/merge-drain.ts src/merge/merge-post-review-drain.ts src/merge/merge-pipeline.ts docs/how-it-works.md test/scheduling.test.ts test/orchestrator-launch.test.ts test/run-timing.test.ts test/post-merge-review-permit.test.ts)

**Needs review 2026-12-15 by feature: too large for one run** — the cutover is atomic (the entry's own words: landing the stop alone starves reviews, the start alone double-runs them), and its true surface is larger than its touches list in three ways. (1) Test surface: the drain-stop breaks every test that drives `drainPostReviews` — test/post-merge-review.test.ts (2,019 lines, 63 tests, 48 `drainPostReviews(ctx, p)` call sites in ~30 of them: verdict arms, fix landings, pre-check and merged-tree withholdings, the backstop, dropped-review filings, transient failures) is not in the list and must be re-driven through the review-run path in the same change, because the merge gate runs the full suite and a broken test cannot merge; test/run-timing-edges.test.ts pins the restart review split the entry removes (2 of its 5 tests), and test/merge-pipeline-2.test.ts names `drainPostReviews` as the no-role start gate's reader in its assertions and comments — both unlisted too. (2) Scheduling surface: the "review" reason must bypass admit.ts's claimGroupAdmission (an unclaimed multi-instance runner is skipped "no-free-entry" today), so pollRunnerReasons's binder and return shape (src/orchestrator/orchestrator-scheduling.ts, unlisted) must carry the reviews map; and the plan names no home for the cross-poll review claim — `runner.state.reviewing` is set only when reviewRunPhase begins, after the permit grant, so a review run parked at the semaphore leaves its entry unclaimed and a second runner can claim the same entry on a later poll ("two runners never take the same entry"). (3) docs/invariants.md: INV-BT3, -5, -6, -7 and -9's **Binds.** name `startPostReview`, `drainPostReviews` and the `review: true` task stamp the entry deletes; part 5/5 rewrites -5/-6/-7/-9 and part 3/5 rewrites -8/-10, so the invariants document binds deleted code across the gap, and the invariants-doc gate (which checks cited paths exist — the file survives) stays green while it does. The plan should assign the binding updates. Calibration: the earlier flag (8c1bfecb) split part 2/5 into the mechanism (2a/5, landed as 7b368aed) and this cutover; the cutover alone spans 9 listed src files (~3,400 lines in the touched core: scheduling.ts/skip.ts/scope.ts, orchestrator-launch.ts/orchestrator-poll.ts, run-timing.ts, merge-drain.ts/merge-post-review-drain.ts/merge-pipeline.ts), 7 test files, and 6 integration-level acceptance criteria, threading the team's most bug-scarred machinery — skip.ts's hold order, the launch reserve/park/permit lifecycle, run-timing's restart windows. Suggested split for the plan role, honoring the atomicity constraint: (2b-i) the drain keeps starting reviews but delegates the start to the author runner's `reviewRun` arm — the review becomes a run (role card, runs list, logs and abort see it), the fix landing moves to the renamed pipeline slot, the restart split goes, and the four listed plus three unlisted test files are re-driven; the delegated start must wait for the author runner to be idle (one run per runner), so a review waits for a busy author's next idle poll — strictly better than today, where the drain reviews a role mid-run and can rotate a live run's log (plans/review-as-run.md "What the UI gains"). (2b-ii) the scheduler starts owed review runs — ownership resolution, priority over new work regardless of the min-run gap, exemption from the operator pause and budget cap while `runStartHeld` still holds, VERIFY_TIER permits, exclusivity — and the drain stops starting reviews entirely. Each part is atomic on its own; the plan role may cut it differently — the constraint is that no intermediate state double-runs or starves reviews, and that the test re-drives land with the behavior they cover.

**Goal.** Switch post-merge review from the merge pipeline's drain to the role that wrote the
commit: a review becomes a run of the author's runner, so the role card, runs list, logs and
abort all see it. This is the second half of the split of the original part 2/5 (the feature
role flagged it too large for one run on 2026-12-15), and the drain-stop and run-start halves
land together here — landing the stop alone would starve reviews, the start alone would
double-run them. The mechanism the runs use is "Review as a run, part 2a/5".

**Approach.**
- **Scheduling.** In the scheduling pass (scheduling.ts's `isEligible`/`fairOrder`, skip.ts's
  `skipRunner`, scope.ts's `buildSchedulingScope`), a runner that is due and owns a reviewable
  entry runs that review next, ahead of new work and regardless of its min-run gap. "Owns"
  means the entry's author runner id when it exists and is enabled, else any enabled instance
  of its base role, else any enabled non-director role. "Reviewable" means `unreviewed` and
  not held by `reviewHeldNow` (orchestrator-poll.ts). When reviews are held, the runner
  authors instead. A review run is held by `runStartHeld` (restart, disk) like any run, but
  not by the operator pause or the budget cap, matching today's drain. Two runners never take
  the same entry.
- **The launch.** orchestrator-launch.ts starts the review run through part 2a's mechanism;
  its permit waits at `VERIFY_TIER` (merge-author.ts), the tier the ci role's red-main heal
  prompt already rides.
- **The drain.** `drainPostReviews` (merge-post-review-drain.ts, called from merge-drain.ts)
  stops starting reviews. Delete `startPostReview`'s review half and `admitPostReview`. A
  `fixed` outcome still lands through `mergeReviewerFix`, started as a pipeline task in the
  existing `p.postReview` slot, renamed for what it now holds: one reviewer-fix landing.
- **The restart.** run-timing.ts's restart split stops treating reviews separately
  (`stopReviewsForHandoff` goes); a review run waits or aborts at a restart as any run does.
- **Docs.** Update docs/how-it-works.md's review paragraph in "The merge pipeline" to say who
  runs a review.

**Acceptance criteria.**
- A test with two merged entries by two different roles starts both reviews concurrently, each
  on its author's runner, each logging `run_start`/`run_end` with `kind: "review"`.
- A test shows that while the reviewer hold is on, a runner owning a review entry starts an
  authoring run instead, and starts the review once the hold lifts.
- A test shows an entry whose author runner is disabled is reviewed by another instance of its
  base role, and by another role when none is enabled.
- A test shows a user-paused role still runs its owed review, and an operator abort of that
  role stops it, with the entry kept with `resume`.
- The permit tests follow the review to the run: a review run parks for a busy team's next
  permit ahead of a queued role run, and nothing starts while every permit is busy.
- The drain starts no review: a merged entry's review runs on its author's runner, and
  `drainPostReviews` leaves the queue alone.

### Review as a run, part 3/5: a reviewer's fix lands as an ordinary pinned change of its runner, and the reviewer-fix landing path and the pipeline's review slot are deleted (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "What goes away"; requires Review as a run part 2b/5 landed; touches src/merge/merge-pins.ts src/merge/merge-drain.ts src/merge/merge-pipeline.ts src/merge/merge-post-review-fix.ts src/merge/merge-post-review-drain.ts src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/paths.ts docs/invariants.md test/merge-pins.test.ts test/merge-drain.test.ts test/post-merge-review.test.ts)

**Goal.** Delete the second copy of the merge path. A reviewer's fix should get the same pin
sync, gate pre-check, merge, merged-tree check and conflict resolution as any role's change,
instead of the bespoke landing in src/merge/merge-post-review-fix.ts.

**Approach.**
- The review run commits the fix in its slot as `commitReviewerFix` does today and leaves it at
  `refs/tumwater/review-fix/<sha>`. The merge drain lists those refs as pins beside
  `refs/tumwater/merge/<role>`, attributed to the runner that made the fix, ordered by commit date
  with the rest. A runner may hold one authored pin and one review-fix pin at once.
- On `merged`, settle the entry `fixed` with the landed sha and queue the fix's own review, as
  `settleMergedReviewerFix` does today. On a gate rejection, keep the entry open with its
  `finding`, count one failure (filing at `POST_REVIEW_FAILURE_LIMIT`), and delete the ref, so a
  fresh review run tries again (INV-BT8's guarantee on the ordinary path). A pin whose entry was
  accepted or dropped meanwhile is dropped unmerged.
- Delete `mergeReviewerFix` and its phases, `MergePipeline.postReview`, `InFlightMerge.review`,
  `postReviewWorktreePath` and its housekeeping, and the drain module if nothing is left in it.
  Keep the review-fix ref name.
- Rewrite INV-BT8 and INV-BT10 in docs/invariants.md to bind the ordinary gate and merge path.

**Acceptance criteria.**
- A test lands a review run's fix through the ordinary merge drain while the same runner's own
  authored change is pinned, and both merge.
- A test shows a fix rejected by the gate pre-check leaves its entry open with `finding` and
  `failures: 1`, no review-fix ref, and the entry reviewable again.
- `grep -rn "postReviewWorktreePath\|mergeReviewerFix\|p\.postReview" src` prints nothing.
- docs/invariants.md's INV-BT8 and INV-BT10 name only code that exists on the tree they merge
  into.

### Review as a run, part 4/5: the Post-merge reviews card and `tumwater reviews` show which entry is being reviewed, by which runner, for how long (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "What the UI gains"; requires Review as a run part 2b/5 landed; touches src/ui/status-payload.ts src/ui/gui/gui-client-pending-table.ts src/review/post-merge-review-render.ts src/cli/cli-review-commands.ts src/cli/cli-help-text.ts docs/cli.md test/status-payload.test.ts test/gui-client-pending.test.ts test/post-merge-review-render.test.ts test/cli-reviews.test.ts)

**Goal.** The card and the CLI distinguish a review that is running from one that is waiting.
Today their states are waiting, failing, rejected and fixed, because the in-flight review was in
no payload.

**Approach.**
- Add a `reviewing` state, derived from the runners' state (`running` with `phase: "review"` and
  `reviewing: <sha>`), not from the queue file. status-payload.ts adds the runner id and start
  time to each entry under review.
- `postReviewState` and its browser twin rank `reviewing` above `failing` and `waiting`, and
  below `fixed` and `rejected`, which never run. The status label reads `[reviewing — <runner>
  <elapsed>]`. `POST_REVIEW_STATES` and the card's state picker gain `reviewing` in the same
  order.
- `tumwater reviews --status reviewing` filters to it. Document the state in the reviews help
  topic and docs/cli.md.

**Acceptance criteria.**
- The server's `postReviewState` and the browser twin agree on every state in the existing
  pinned-together test, with a `reviewing` case added.
- A status payload test with one runner reviewing entry A and entry B queued shows A as reviewing,
  with its runner and start time, and B as waiting.
- `tumwater reviews --status reviewing --json` lists only the entry under review.

### Review as a run, part 5/5: retire the post-merge review's own transient backoff for the reviewer's team hold, and move the docs and invariants to the run (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "Risks and how the parts handle them"; requires Review as a run part 3/5 landed; touches src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/review/post-merge-review-render.ts src/ui/gui/gui-client-pending-table.ts docs/invariants.md docs/how-it-works.md test/post-merge-review.test.ts)

**Goal.** One backoff for a reviewer whose provider is failing: the team hold that the reviewer's
failed run already stamps. Since part 2 gates review runs on `reviewHeldNow`, the per-entry clock
is redundant.

**Approach.**
- Delete `notBeforeMs`, `consecutiveTransientFailures` and `reviewBackoffMs`. `unreviewed` stops
  reading the clock. The transient arm keeps the entry queued, uncounted and unfiled (INV-BT5)
  and records `lastFailure`.
- `parsePostReview` ignores the two retired fields on read, so the next write drops them from an
  older file.
- Rewrite INV-BT5, INV-BT6, INV-BT7 and INV-BT9 to bind where the behavior now lives (the
  reviewer hold, the review run's fold, the run's abort path). Retire or merge any INV-BT entry
  whose binding no longer exists. Re-read docs/how-it-works.md's review and restart paragraphs
  for any remaining mention of a review slot or a review that a restart stops separately.

**Acceptance criteria.**
- A test shows a transient-failed review is not re-run while the reviewer hold is on and is
  re-run once it lifts, with `failures` unchanged.
- A queue file carrying `notBeforeMs` and `consecutiveTransientFailures` reads cleanly and is
  rewritten without them.
- `grep -rn "notBeforeMs\|consecutiveTransientFailures\|reviewBackoffMs" src docs` prints only
  the parse-tolerance line and its comment.
- plans/review-as-run.md's header block gains `· landed` after its audit clause.

### Operator backlog writes pass the staging findings at the write door: a plan or bug filed or edited through `tumwater plan`/`tumwater bug` — the CLI's inline and `--file` forms, the dashboard's backlog-file endpoint, an ACP `/plan`/`/bug` — runs the same head-vs-base findings stage-check.ts applies to a role's change (planDependencyFinding, duplicatePlanFinding, finishedDuplicateFindings, refiledFixedBugFinding, strayPlaceholderFinding) against the candidate file text inside the primary-worktree lock, and a filing or edit that would add a finding the file does not already carry refuses before anything is written, committed or woken (planned 2026-12-15 by the plan role; standalone — no sibling series; independent of the Review as a run series (src/runner, src/run, src/merge, src/review, src/events, src/ui) and of the stalled-tool kill docs entry (docs/config.md, docs/how-it-works.md, docs/backends.md, src/pi/, test/pi-watchdogs*); anchors verified at main 7b368aed2 — src/backlog/backlog-write.ts's appendEntryLocked (the read-modify-write that builds the candidate and calls writeTextAtomic under withPrimaryWorktreeLock), appendOperatorEntry (the one home of the operator filing: fileBug, filePlan, fileEntryWithBody), bodyStructureProblem and requireBodyStructurallySound (the existing "writes nothing on a bad body" precedent), src/backlog/backlog-write-edit.ts's spliceInEditedEntry (builds `after`, writeTextAtomic) and tryEditEntry's EditEntryOutcome, src/backlog/backlog-file-entry.ts's fileBacklogEntry and FileEntryOutcome's problem channel (the dashboard and ACP core), src/cli/cli-backlog.ts's fileAndAnnounce, editAndAnnounce and announceFiled (the commit via commitOperatorBacklogEdit, src/backlog/backlog-commit.ts — the operator-write-lands-on-main answer of 2026-10-12), src/stage/stage-backlog-checks.ts's planDependencyFinding(head, base, archivedTitles), duplicatePlanFinding(head, base, pending, current, archive), finishedDuplicateFindings(spec, live, archive), refiledFixedBugFinding(head, base, archive) and strayPlaceholderFinding(file, head, base), src/stage/stage-check.ts as their only caller today, and test/backlog-file-entry.test.ts)

**Needs review 2026-12-15 by feature: plan defect — acceptance criterion 1 (a plan "X" filed into a PLANS.md whose `## Planned` already holds "X" must fail, naming X) is unachievable with the findings reused as-is, and the plan's own constraints forbid the fix. Measured on main 5621129b (npm run build, then the compiled duplicatePlanFinding): with the base holding "### X (planned 2026-11-01 by plan)" and the candidate adding "### X (reported by the user 2026-12-15)", duplicatePlanFinding(head, base, [], base, "") returns undefined — its "Only new entries count" skip (`if (baseKeys.has(entryKey(e.title))) continue;`) drops a second copy of the same title before the known-set and archive arms, and entryKey strips the stamp, so the refile is invisible. The other three PLANS.md findings return undefined for this pair too (finishedDuplicateFindings verified returning []), and filePlan writes and commits the copy — the silent arrival on main this entry exists to prevent. No argument permutation the approach prescribes repairs it: passing base="" to force the known-set hit would flag every entry the file already holds and refuse criterion 3's well-formed filing of "Z" into a file holding two copies of "W". The mechanism does work for the shapes the findings were calibrated on — a series-part-label refile ("S, part 1/2: B" over "S, part 1/2: A") returns the duplicate finding, and criterion 2's refiledFixedBugFinding fires as written (both verified the same way) — so the fix is the plan role's call among: counting copies in duplicatePlanFinding's skip (a finding change that ripples into staging, against "reused, not changed" and "test/stage-check.test.ts needs no edit"), a write-door-only same-title rule (a new sentence, against "no new message vocabulary"), or recasting criterion 1 onto a shape the reused findings catch. The rest of the entry measured consistent and is buildable once this is settled.**

**Goal.** An operator-filed backlog write commits straight to main (commitOperatorBacklogEdit,
the operator's 2026-10-12 answer) and bypasses the staging path: the backlog findings
stage-check.ts applies to a role's change — a filed plan that duplicates a planned one, a bug
re-filed over a fixed one, an entry stranded under `## Planned`, a broken requires clause, a
stray placeholder — run only at staging, never on an operator's filing. A malformed filing
therefore reaches main silently, and the first signal is a later run's gate failure or a
reviewer rejection of an unrelated change; the team's own history is the shape of it (a
merge-duplicate `## Planned` copy the plan role had to retire, a re-filed bug that burned a
bugfix run on work already done). This entry runs the same findings at the write door: a
filing or edit that would add a finding the file does not already carry refuses before
anything is written, with the finding's own sentence.

**Approach.**
- **One check helper.** A function taking the target file's base text (current on disk) and the
  head text (the candidate) runs the stage-backlog-checks findings against the candidate and
  returns the first finding sentence, or undefined: for PLANS.md — planDependencyFinding with
  archivedTitles from PLANS-DONE.md on disk, duplicatePlanFinding with pending=[] (an operator
  filing carries no unmerged-change context), finishedDuplicateFindings with PLANS-DONE.md as
  both archive sides, and strayPlaceholderFinding; for BUGS.md — refiledFixedBugFinding with
  BUGS-FIXED.md as the archive, and strayPlaceholderFinding. The finding functions are reused
  as-is — their sentences already name the existing entry and the repair, so no new message
  vocabulary — and their head-vs-base shape means a finding the file already carries never
  refuses a filing that adds none.
- **The filing hook.** appendEntryLocked builds the candidate text in memory before
  writeTextAtomic under the primary-worktree lock: extract that build into a pure function and
  run the check inside the lock, against the exact candidate the write would commit, refusing
  before the write. Every operator filing shares appendOperatorEntry → appendEntry →
  appendEntryLocked (filePlan, fileBug, fileEntryWithBody — the CLI's inline and `--file`
  forms, the dashboard's backlog-file endpoint, ACP `/plan` and `/bug`), so one hook covers
  every surface. A refusal surfaces through each surface's existing failure channel:
  fileBacklogEntry's problem sentence (the dashboard answers it 400 verbatim), the CLI's
  fail(); no commit and no wake follows a refusal (both follow a successful write).
- **The edit hook.** spliceInEditedEntry builds `after` before writeTextAtomic — the same check
  against (before, after); an edit that would add a finding refuses and writes nothing, through
  tryEditEntry's non-exiting outcome shape for the dashboard and the CLI's fail for `--edit`.
- **Scope.** Plan and bug filing and editing. Cancel, reorder and release
  (backlog-write-retire.ts, cli-backlog's cancel/top/bottom/release) add no entry content and
  are unchanged; the questions answer path (QUESTIONS.md) and the system writers
  (backlog-self-heal, mirror-upstream-note, runner-revision, doctor retire-leftovers, the
  quarantine's locked append) are unchanged.

**Files touched.** src/backlog/backlog-write.ts src/backlog/backlog-write-edit.ts src/backlog/backlog-file-entry.ts src/cli/cli-backlog.ts test/backlog-file-entry.test.ts test/backlog-write-checks.test.ts (new)

**Acceptance criteria.**
- In a repo whose PLANS.md `## Planned` already holds an entry "X", `tumwater plan "X"` fails
  with a sentence naming X, PLANS.md is unchanged on disk, no commit lands (main's tip is the
  pre-filing tip), and the feature role is not woken.
- `tumwater bug "Y"` whose stamp-insensitive identity matches a BUGS-FIXED.md `## Fixed`
  record fails with the re-file finding; BUGS.md is unchanged.
- A well-formed plan filing succeeds when the file already carries an unrelated structural
  finding — filing "Z" into a PLANS.md holding two copies of "W" files Z and commits it: only
  findings the filing itself adds refuse.
- The dashboard's backlog-file POST and an ACP `/plan` answer the same refusal with the finding
  sentence as the problem payload, and the file on disk is byte-unchanged.
- `tumwater plan --edit <n> --file <f>` whose replacement heading carries a done date (the
  stranded shape) fails, and the entry's text on disk is unchanged.
- The existing filing and edit tests pass unchanged (test/backlog-file-entry.test.ts,
  test/backlog-commit.test.ts), and test/stage-check.test.ts needs no edit — the findings are
  reused, not changed.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (plan role): closed — retired the stale merge-duplicate `## Planned` copy of the stalled-tool kill docs entry: the feature role flagged it as a plan defect (1eddff5e5) — e7ba1c3a6 built every touch its heading lists, PLANS-DONE.md's `## Done` holds the done-stamped record at its top, and the live copy was re-inserted by 09d53a520 from a pre-move base (another instance of the plan role rebuilding PLANS.md from a main snapshot that main had since moved past), reddening test/live-archive-duplicates.test.ts at main's tip. Deleted-only per the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already carries it, so moving the copy would re-paste the heading); the Needs-review note leaves with the copy, no entry's `requires` clause named it, and plans-citations still resolves against the archived done copy.

- 2026-12-15 (plan role): split Review as a run part 2/5 into parts 2a/5 and 2b/5 per
  feature-2's too-large flag (8c1bfecb): the flagged entry bundled the atomic drain-stop /
  run-start cutover with the new review-run mechanism across 16 src files and five
  subsystems. 2a/5 is the mechanism in isolation (the runner pipeline's review arm,
  `reviewing` on RunnerState, the event kind/commit fields, outcome isolation, the role-card
  label) with the drain still starting every review — no behavior change; 2b/5 is the
  cutover (scheduling ownership/priority/holds, the drain stops starting reviews, the slot
  rename, the restart split) and names 2a/5 as its prerequisite, per the flag's constraint
  that the drain-stop and run-start halves land together. The part tokens stay lettered
  (backlog-parts.ts supports a `2a` token and matches series + token), so the series keeps
  its /5 shape against the archived part 1/5 done record; parts 3/5 and 4/5's `requires`
  clauses now name part 2b/5 (3/5 deletes the `postReview` slot the cutover renames; 4/5's
  `reviewing` state only occurs once review runs start). The Needs-review note is removed
  with this split.

- 2026-12-15 (plan role): closed — retired the merge-duplicate `## Planned` copies of the Review
  as a run series: main carried two copies of each of parts 2/5–5/5, and a part 1/5 copy beside
  its archived done record (e57745b7 built the entry and archived it, moving only its claimed
  copy), whose finishedKey matched the archive's non-retired record and reddened
  test/live-archive-duplicates.test.ts. The second copy of each of parts 2/5–5/5 moved to
  PLANS-DONE.md ## Done with a `retired 2026-12-15 by the plan role` stamp and `duplicate of`
  evidence; the part 1/5 twin is deleted, not moved (the archive already carries its done record
  under the same finishedKey, so moving it would re-paste the heading). Part 2/5's `requires
  Review as a run part 1/5 landed` now resolves against the archived done record.

- 2026-12-15 (plan role): closed — retired the orphaned live copy of the Glossary-table sync
  entry: the feature role built it and merged it (4f907f50e), archiving the done record in
  PLANS-DONE.md ## Done, but its parent (ca15f5372) held the entry twice under `## Planned` — a
  concurrent-merge race — and the feature moved only the claimed copy. The surviving twin was
  byte-identical to the archived record minus the Done stamp, and its finishedKey matched the
  archived heading, so test/live-archive-duplicates.test.ts failed at main's tip. Deleted-only per
  the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already
  carries it, so moving the copy would re-paste the heading); no src/test comment cites the title,
  and plans-citations resolves against the archived done copy.

- 2026-12-15 (clean role): retired the merge-duplicate `## Planned` copy of the glossary-table
  sync plan: feature 4f907f50 built it and archived the done-stamped copy in PLANS-DONE.md, while
  an identical unstamped copy stayed live under `## Planned` (the parent ca15f537 held two copies;
  the feature commit deleted one and archived the other, leaving the first), reddening
  test/live-archive-duplicates.test.ts on main. The live copy is deleted, not moved to `## Done`
  (readdedHeadings would re-paste the heading into the archive); it is byte-identical to the
  archive copy apart from the done stamp, carries no defect note, and no src/test/docs/plans/scripts
  file cites the title, so plans-citations still resolves against the archived copy.

- 2026-12-14 (steward role): closed — retired the merge-duplicate `## Planned` copy of the
  design-doc status-clause scan: wholly built on main (5351d0b6c; test/design-doc-headers.test.ts
  exists) and the done-stamped copy is archived in PLANS-DONE.md. The live copy is deleted, not
  moved to `## Done` (readdedHeadings would re-paste the heading into the archive), and no src/test
  comment cites the title, so plans-citations still resolves. Third instance of the plan role
  re-adding an archived entry from a stale base; the feature's Needs-review note asked for exactly
  this retirement.

- 2026-12-14 (steward role): closed — retired the two merge-duplicate `## Planned` copies, the
  diff and quarantine keys-only field-list checks: both were built and archived done in
  PLANS-DONE.md (8e3304bfc, 25f7a116; the checks live at test/cli-diff.test.ts and
  test/cli-quarantine.test.ts on main), and the diff copy carried feature's Needs review
  plan-defect note asking for retirement. The copies are deleted, not moved to `## Done`:
  readdedHeadings (src/backlog/backlog-structure.ts) flags a merge re-adding a heading the
  archive already carries, so moving them would re-paste the duplicates into PLANS-DONE.md.
  The `_None yet.` placeholder is restored as `## Planned`'s only content; no src/test comment
  cites either title, and plans-citations resolves against PLANS-DONE.md's done copies.

- 2026-12-14 (clean role): closed — the plugin-scoped unused-export candidate was consumed: the
  plan role planned it (922109d57), the feature role extended test/exports.test.ts to paseo-plugin
  server/shared (f029d3d13), and the entry is archived in PLANS-DONE.md ## Done. The note is
  retired with this line in its place so no future run re-proposes built work.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
