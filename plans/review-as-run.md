# Review as a run — the author role reviews its merged commit in a run of its own

Planned 2026-12-15 · requested by user ("Why does reviewing after merge happen near-invisibly in
the UI? Could we simplify and streamline both the logic here, as well as improve the UI
consistency, by making it run as part of the role's run instead?") · audited against main
`0a3178606` · landed. Shared design for the five `Review as a run N/5` entries in PLANS.md.
It extends [reviewer-as-role.md](reviewer-as-role.md) (review moved after the merge) and
[post-merge-fix-forward.md](post-merge-fix-forward.md) (the reviewer fixes rather than reverts);
it changes who runs a review and how its fix lands, not what a review judges.

## The problem

Post-merge review is now the team's only model review: since 919489e3e (2026-10-29) the pre-merge
gate is a build pre-check, and every merged change whose diff is not exempt gets queued
(`postReviewDue`, src/merge/merge-drain.ts). It does not belong to any role. The merge pipeline
runs it as a side task: `drainPostReviews` (src/merge/merge-post-review-drain.ts) starts one
review at a time in the pipeline's `p.postReview` slot, in a shared worktree of its own
(`postReviewWorktreePath`), and settles it there. That placement is why the UI barely shows it:

- **The role card never says "reviewing".** status-model.ts's `phase === "review"` branch (and
  status-render.ts's twin) still exists, but nothing has set `phase = "review"` since 919489e3e
  deleted the pre-merge reviewer run. The drain never touches the author's runner state.
- **The Post-merge reviews card cannot tell running from waiting.** status-payload.ts sends only
  the queue file (`readPostReviews`); the in-flight `p.postReview` is in no payload, so the card's
  states are waiting, failing, rejected and fixed — never "reviewing now", nor by whom.
- **It is not a run.** It logs no `run_start` or `run_end`, so the runs list, history and run
  counts never show it. Its `review_start`/`review_verdict` events are in `ROUTINE_EVENTS`
  (src/ui/tone.ts), so the feed dims them. Its cost reaches the author through `foldMergeUsage`
  (INV-BT7) as a merge-style charge, not as a run of its own.
- **It shares the author's role log while the author runs something else.** That concurrency is
  what produced the 2026-11-04 "bugfix looks stuck · no agent output 4h" false stall: the review
  rotated the live run's log.

The volume has grown past the single slot. From events.jsonl (`afterMerge: true` verdicts, summed
`durationMs`):

| day | reviews | rejected | mean min | slot busy h |
|---|---|---|---|---|
| 2026-12-07 | 246 | 23 | 3.9 | 16.1 |
| 2026-12-08 | 109 | 3 | 7.0 | 12.7 |
| 2026-12-14 | 167 | 5 | 4.7 | 13.2 |

On 2026-12-13/14, 17 and 24 `tumwater(reviewer): Fix` commits landed against 212 and 256 merges.
For comparison, an authoring run's median is 7.9 min (p90 30.9 min, 743 runs since 2026-12-13).

The machinery is also larger than its job, because it rebuilds the role path beside the role path:

- Its own scheduler: the slot, `parked`, `admitPostReview`'s stale-at-grant checks, and the
  restart split in run-timing.ts that stops reviews separately from runs.
- Its own worktree, held by `useWorktree` across review and fix landing.
- Its own transient backoff (`notBeforeMs`, `consecutiveTransientFailures`, `reviewBackoffMs`),
  beside the team hold that the same failures already stamp through the author's fold.
- Its own fix landing (src/merge/merge-post-review-fix.ts, 536 lines): pin sync, pre-check,
  merge run, merged-tree re-verify and conflict re-check. The merge drain already does each of
  these for every role's pinned change.

## The decision

**A post-merge review is a run of the role that authored the commit: a run of kind `review`.**
The queue file stays the durable record (`tumwater reviews`, accept, requeue and the card all keep
reading it). What changes is who runs an entry: the author's runner, through the ordinary launch
path, instead of the pipeline's drain.

A review run is not the tail of the authoring run. The authoring run ends at `queued`, and the
merge happens later and asynchronously, so the run that reviews commit C is the author's next run
after C merges.

### What a review run is

- **Same review, new home.** It uses the reviewer's seam (`reviewConfig`/`reviewRunConfig`, with
  the diff-size and slow-free budget stretch), the reviewer prompt (`buildReviewPrompt(...,
  afterMerge)`) and a fresh session (`reviewRunSessionDir(root, role, "post-<sha>")`), continued
  only when the entry carries `resume`. It never uses the role's own prompt, model or authoring
  session; the review stays as independent of the author as it is today.
- **In the runner's own leased slot.** It checks out C detached in the slot the worktree pool
  leases it, so the reviewer reads the tree it judges, as today. The shared post-review worktree
  goes away.
- **A real run.** It logs `run_start`/`run_end` with `kind: "review"` and `commit`, beside the
  existing `review_start`/`review_verdict`/`review_rejected` events (the report folds and the
  churn row keep reading those). While it runs, `RunnerState.phase = "review"` and
  `RunnerState.reviewing = <sha>`. That revives the dead role-card branch, which already reads the
  `"gate"` progress accumulator, the one a reviewer run writes.
- **Not an authoring outcome.** It leaves `lastRunEndedAt`, the no-change/skipped/error streaks,
  the yield ring, `lastResult` and `lastSummary` untouched, so a review neither pushes back the
  role's next authoring run nor reads as one in the "last result" cell. Its spend is charged as
  today: the reviewer's final run is folded with `foldMergeUsage` (INV-BT7), now recorded under a
  run.

### When a review run starts

- **Owed work first, never a block.** When a runner is due and owns a reviewable entry
  (`unreviewed`, and its review not held), its next run is that review, ahead of new work and
  regardless of the min-run gap, as a wake is. When reviews are held (the reviewer's provider
  hold or the reviewer pair's model check, both read today through `reviewHeldNow`), the runner
  authors instead. A reviewer outage must not stop the team; that was the 10-21 `reviewHeld` storm
  reviewer-as-role.md removed.
- **The same holds as today's drain, and no others.** A restart or disk hold stops new review runs
  (`runStartHeld`), and the reviewer hold parks them. The operator pause and the budget cap do not
  hold today's drain, and they keep not holding review runs: a review finishes committed work, as
  a merge does. A paused role's card then honestly shows "reviewing".
- **Ahead in the permit queue.** A review run waits for its permit at `VERIFY_TIER`, as the
  drain's task does, so reviews are not starved behind a busy team (the 2026-11-05 healer
  starvation).
- **Who runs it.** The entry's author runner id when it exists and is enabled. Otherwise any
  enabled instance of its base role. Otherwise any enabled non-director role, since the review's
  seam and prompt do not depend on which role runs it. A review never waits for the operator to
  re-enable a role (self-healing by default, 2026-10-22).
- **How many at once.** One per runner, under the team's `maxConcurrent`. That replaces the
  one-at-a-time slot. No new concurrency knob: if parallel reviews overload a local reviewer seam,
  the first remedy is the reviewer's own model choice, and a cap can be planned from evidence.

### How a review ends

The verdict arms keep today's meanings (`settlePostReviewOutcome`): `approve` clears the entry,
`reject` keeps it with its reasons, `exhausted` clears it at `REVISION_BACKSTOP`, a transient
failure keeps it uncounted and unfiled (INV-BT5), a content failure counts toward
`POST_REVIEW_FAILURE_LIMIT` and files at the limit, and an abort keeps it with `resume` (INV-BT9).
Two arms move:

- **A fix lands as an ordinary pinned change.** The run commits the repair in its slot exactly
  as `commitReviewerFix` does (subject `tumwater(reviewer): Fix <sha> — …`, `Revision:` trailer),
  and pins it at its existing `refs/tumwater/review-fix/<sha>` ref. The merge drain lists that ref
  as a pin beside `refs/tumwater/merge/<role>`, authored by the runner, so the fix gets the same
  pin sync, gate pre-check, merge, merged-tree check and conflict resolution as every other
  change. A runner can hold one authored pin and one review-fix pin at once, so a fix never waits
  behind the author's next change. When it merges, the entry settles `fixed` and the fix is queued
  for its own review, as today. When the gate rejects it, the entry stays open with its `finding`
  and a counted failure, and a fresh review run tries again (INV-BT8's "keeps the review open",
  now on the ordinary path).
- **A transient failure is held by the team hold, not a per-entry clock.** The reviewer's failed
  run already stamps the reviewer seam's team hold through the fold. With review runs gated on
  `reviewHeldNow`, that hold is the backoff, and `notBeforeMs`, `consecutiveTransientFailures` and
  `reviewBackoffMs` retire (INV-BT6 moves to the hold).

### What goes away

`drainPostReviews`, `startPostReview`, `admitPostReview`, `MergePipeline.postReview`,
`InFlightMerge.review`, the review half of run-timing.ts's restart split, `postReviewWorktreePath`
and its housekeeping, `mergeReviewerFix` and its five phases (`syncReviewerFixPin`,
`precheckReviewerFix`, `mergeReviewerFixCommit`, `runFixMergePi`, `checkMergedTreeAfterRebase`,
`recheckFixResolution`), and the review backoff fields. `fileDroppedReview` moves to src/review/.
The queue file, `reviewMergedCommit`'s body, the verdict parsing, the revision backstop, accept and
requeue stay.

### What the UI gains

- The role card shows `reviewing <short sha>` with the reviewer's live progress, as it did for
  the pre-merge reviewer.
- Runs list, history and `tumwater logs` show review runs as runs, labeled `review <short sha>`.
  `tumwater abort --role <id>` stops one as it stops any run.
- The Post-merge reviews card gains a `reviewing` state naming the runner and elapsed time, and
  `tumwater reviews --status` gains the same state.
- The role log has one writer at a time again, so a review can no longer rotate a live run's log.

## Risks and how the parts handle them

- **Roles author less.** A review costs its author about 4–5 minutes per merged change, roughly
  half a median run. Today that time is spent anyway, serially and behind a 13–16 h/day queue.
  Moving it onto the author spreads it across the team and paces a role whose merges keep needing
  fixes, the pattern the `post-merge churn` doctor row reports.
- **More concurrent reviewer calls.** Bounded by `maxConcurrent`, and the reviewer hold still
  parks every review run when its provider pushes back.
- **Two pins per runner.** Part 3 is the one part that touches the merge drain's pin listing.
  Merge order stays by commit date, and a review-fix pin is dropped when its entry is settled
  (accepted) meanwhile, as a withdrawn claim's pin is.
- **Old files.** `parsePostReview` keeps tolerating `notBeforeMs`/`consecutiveTransientFailures`
  on read and drops them on the next write; a leftover `refs/tumwater/review-fix/*` ref whose
  entry is pending is picked up as a pin rather than reaped.

## Order

1. **Executor takes its worktree from its caller.** A refactor with no behavior change, so the
   drain and the run can share one review body.
2. **Review runs.** Scheduling, run kind, runner state and role card. The drain stops starting
   reviews; a fix still lands through `mergeReviewerFix` in the pipeline slot for now.
3. **The fix lands as an ordinary pin.** Delete the fix-landing machinery and the slot.
4. **The Post-merge reviews card and `tumwater reviews` show `reviewing`.**
5. **Retire the review backoff for the team hold, and move the docs and invariants.**

Parts 3 and 4 each require part 2 and are independent of each other; part 5 requires part 3.
