# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Review as a run, part 2/5: the author's runner reviews its own merged commit in a run of kind `review`, and its role card shows `reviewing <sha>` (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "What a review run is", "When a review run starts" and "What the UI gains"; requires Review as a run part 1/5 landed; touches src/runner/runner-run.ts src/runner/runner.ts src/runner/runner-state-types.ts src/orchestrator/orchestrator-launch.ts src/orchestrator/orchestrator-poll.ts src/scheduling/scheduling.ts src/scheduling/skip.ts src/scheduling/scope.ts src/run/run-apply.ts src/run/run-timing.ts src/merge/merge-drain.ts src/merge/merge-post-review-drain.ts src/merge/merge-pipeline.ts src/events/events.ts src/ui/status-model.ts docs/how-it-works.md test/post-merge-review-permit.test.ts test/scheduling.test.ts test/orchestrator-launch.test.ts test/status-model.test.ts test/run-timing.test.ts)

**Goal.** Make post-merge review a visible run of the role that wrote the commit, instead of a
side task in the merge pipeline. This is the user's ask: the role card, runs list, logs and abort
all see a review because it is a run.

**Approach.**
- **Scheduling.** A runner that is due and owns a reviewable entry runs that review next, ahead
  of new work and regardless of its min-run gap. "Owns" means the entry's author runner id when
  it exists and is enabled, else any enabled instance of its base role, else any enabled
  non-director role. "Reviewable" means `unreviewed` and not held by `reviewHeldNow` (the
  reviewer's provider hold or model check). When reviews are held, the runner authors instead.
  A review run is held by `runStartHeld` (restart, disk) like any run, but not by the operator
  pause or the budget cap, matching today's drain. Its permit waits at `VERIFY_TIER`. Two runners
  never take the same entry.
- **The run.** Lease a slot as any run does, check C out detached in it, and call part 1's
  `reviewMergedCommit` there. Log `run_start` and `run_end` with `kind: "review"` and `commit`
  (document both fields in events.ts's comments), keeping the review events as they are. Set
  `RunnerState.phase = "review"` and a new `RunnerState.reviewing = <sha>` for the run's
  duration, and clear both when it ends, aborted included. The aborted case keeps the entry's
  `resume` (INV-BT9).
- **Outcome.** Settle through part 1's settle with the pipeline's hooks. For now a `fixed` outcome
  still lands through `mergeReviewerFix`, started as a pipeline task in the existing
  `p.postReview` slot (renamed for what it now holds: one reviewer-fix landing). A review run
  leaves `lastRunEndedAt`, every streak, the yield ring, `lastResult` and `lastSummary` alone.
- **The drain.** `drainPostReviews` stops starting reviews. Delete `startPostReview`'s review half
  and `admitPostReview`. run-timing.ts's restart split stops treating reviews separately; a review
  run waits or aborts at a restart as any run does.
- **The role card.** status-model.ts's existing `phase === "review"` branch now fires, and its
  label reads `reviewing <short sha>` when `reviewing` is set. Update docs/how-it-works.md's review
  paragraph in "The merge pipeline" to say who runs a review.

**Acceptance criteria.**
- A test with two merged entries by two different roles starts both reviews concurrently, each on
  its author's runner, each logging `run_start`/`run_end` with `kind: "review"`.
- A test shows that while the reviewer hold is on, a runner owning a review entry starts an
  authoring run instead, and starts the review once the hold lifts.
- A test shows an entry whose author runner is disabled is reviewed by another instance of its
  base role, and by another role when none is enabled.
- A test shows a review run leaves `lastRunEndedAt`, `lastResult` and the streaks unchanged.
- status-model renders `reviewing <short sha>` for a running runner whose state has
  `phase: "review"` and `reviewing` set.
- A user-paused role still runs its owed review, and an operator abort of that role stops it,
  with the entry kept with `resume`.

### Review as a run, part 3/5: a reviewer's fix lands as an ordinary pinned change of its runner, and the reviewer-fix landing path and the pipeline's review slot are deleted (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "What goes away"; requires Review as a run part 2/5 landed; touches src/merge/merge-pins.ts src/merge/merge-drain.ts src/merge/merge-pipeline.ts src/merge/merge-post-review-fix.ts src/merge/merge-post-review-drain.ts src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/paths.ts docs/invariants.md test/merge-pins.test.ts test/merge-drain.test.ts test/post-merge-review.test.ts)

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

### Review as a run, part 4/5: the Post-merge reviews card and `tumwater reviews` show which entry is being reviewed, by which runner, for how long (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "What the UI gains"; requires Review as a run part 2/5 landed; touches src/ui/status-payload.ts src/ui/gui/gui-client-pending-table.ts src/review/post-merge-review-render.ts src/cli/cli-review-commands.ts src/cli/cli-help-text.ts docs/cli.md test/status-payload.test.ts test/gui-client-pending.test.ts test/post-merge-review-render.test.ts test/cli-reviews.test.ts)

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

### Repair the two present-tense `queue -f` precedent citations in src/cli/cli-query-commands.ts: cmdQuarantine's doc comment and its frame-read comment still cite the `queue -f` command as a living precedent, and the command went with Subtract part 3d/7, 912dd8441, done 2026-11-08 — the done 2026-12-15 queue-rows entry left these four sites (two here, two in cli-review-commands.ts, a file Review as a run part 4/5's touches list names) to a later change; rewrite both here to the established past-tense "departed" form (planned 2026-12-15 by the plan role; independent — the entry takes src/cli/cli-query-commands.ts only, a file no Review as a run part's touches list names and no waiting entry takes, and no test reads the comment text: a grep of src test docs plans scripts finds "queue -f" in exactly these two comments and the two cli-review-commands.ts ones)

**Goal.** `tumwater queue` listed the merge queue and steered it; Subtract part 3d/7 removed the
command (done 2026-11-08, 912dd8441). Two comments in src/cli/cli-query-commands.ts still cite it
in the present tense as the precedent for `tumwater quarantine -f`'s behavior: cmdQuarantine's doc
comment says the follow's parent-exit rule is "the same rule `queue -f` uses", and its frame-read
comment says each frame re-reads the quarantine file "the same per-frame read `queue -f` uses". A
reader meets a command that is not there, and the done 2026-12-15 queue-rows entry (which deleted
the two stale rename-table rows) left these citations to a later change on purpose.

**Approach.** Rewrite both comments to the past-tense "departed" form the codebase already uses
for removed commands — src/cli/cli-review-commands.ts's "Parsed the way the departed `queue
--cancel` was" line and src/events/events.ts's departed comments are the precedent. The doc
comment's parenthetical becomes "(the same rule the departed `queue -f` used)" and the frame-read
comment's clause becomes "the same per-frame read the departed `queue -f` used". Comment text
only: no code line, no behavior, no test change. The two parallel citations in
src/cli/cli-review-commands.ts stay with that file's owner: part 4/5's touches list names it, and
this entry stays free of every waiting entry's files.

**Files touched.** src/cli/cli-query-commands.ts (cmdQuarantine's doc comment and its frame-read
comment). No test change, no docs/invariants.md edit (no guarantee changes), no new scan — the
done queue-rows entry's reasoning stands: these are the removal waves' missed sites, not a
recurring theme a registry-driven scan would justify.

**Acceptance criteria.**

- `grep -n "queue -f" src/cli/cli-query-commands.ts` prints exactly two lines, both reading
"departed `queue -f` used"; no present-tense citation remains.
- The change's diff shows exactly the two comment hunks and no file outside
src/cli/cli-query-commands.ts differs; the build's typecheck passes.
- test/vocabulary.test.ts and test/retired-names.test.ts stay green over the file, and
test/cli-quarantine.test.ts is unchanged and green — no test reads the comment text.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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
