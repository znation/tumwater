# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Review as a run, part 2d/5: the scheduler starts owed review runs and the merge pipeline's drain stops starting reviews (planned 2026-12-15 by the plan role; split from part 2b/5 2026-12-15 by the plan role; design in plans/review-as-run.md "When a review run starts"; requires Review as a run part 2c/5 landed; touches src/scheduling/scheduling.ts src/scheduling/skip.ts src/scheduling/scope.ts src/scheduling/admit.ts src/orchestrator/orchestrator-poll.ts src/orchestrator/orchestrator-scheduling.ts src/orchestrator/orchestrator-launch.ts src/merge/merge-post-review-drain.ts src/merge/merge-pipeline.ts src/runner/runner-state-types.ts docs/invariants.md docs/how-it-works.md test/scheduling.test.ts test/orchestrator-launch.test.ts test/post-merge-review.test.ts test/post-merge-review-permit.test.ts)

**Goal.** Owed reviews start from the scheduling pass instead of the drain: a due runner that owns
a reviewable entry runs that review next, ahead of new work, and `drainPostReviews` stops starting
reviews entirely. This is the second half of the cutover "Review as a run, part 2c/5" began — the
two halves are atomic together (the flag's constraint), and this part is the one that deletes the
drain's review start.

**Approach.**
- **Ownership and priority.** In the scheduling pass (scheduling.ts's `isEligible`/`fairOrder`,
  skip.ts's `skipRunner`, scope.ts's `buildSchedulingScope`), a runner that is due and owns a
  reviewable entry runs that review next, ahead of new work and regardless of its min-run gap.
  "Owns" means the entry's author runner id when it exists and is enabled, else any enabled
  instance of its base role, else any enabled non-director role. "Reviewable" means `unreviewed`
  — the queue's own selection, which keeps honoring the transient backoff clock INV-BT6 pins —
  and not held by `reviewHeldNow` (orchestrator-poll.ts). When reviews are held, the runner
  authors instead.
- **The holds.** A review run is held by `runStartHeld` (restart, disk) like any run, but not by
  the operator pause or the budget cap, matching today's drain.
- **The cross-poll claim.** The scheduling pass records its choice on the runner state at
  selection: a claimed-commit field (new on `RunnerState`, src/runner/runner-state-types.ts) set
  when the pass picks the entry, read by the next poll's selection so no second runner takes it,
  and cleared when the review run begins (`reviewRunPhase`'s `reviewing` supersedes it) or when
  the claim is released — the runner no longer owns the entry, or the hold lifted in favor of
  authoring. `runner.state.reviewing` alone cannot be the claim: it is set only when the run
  begins, after the permit grant, so a review parked at the semaphore would leave its entry
  unclaimed.
- **The reasons and the admit bypass.** `pollRunnerReasons` (orchestrator-scheduling.ts) returns
  a `review` reason for a runner holding a claim, and its binder and return shape carry the
  reviews map; the launch pass (orchestrator-launch.ts) starts the review run through part 2a's
  arm, and the reason bypasses admit.ts's `claimGroupAdmission` (an unclaimed multi-instance
  runner is skipped "no-free-entry" today). The permit waits at `VERIFY_TIER` (merge-author.ts),
  the tier the drain's task rides today.
- **The drain stops.** `drainPostReviews` stops starting reviews; `startPostReview`'s review half
  and `admitPostReview` go. The renamed fix-landing slot from part 2c/5 stays serviced.
- **Invariants.** INV-BT3's **Binds.** in docs/invariants.md drops its `startPostReview` citation
  (its `reviewMergedCommit` citation stays); any other INV-BT **Binds.** citation this part
  deletes moves in the same commit to the code that now holds the behavior. The fuller rewrites
  of INV-BT5/-6/-7/-9 (parts 5/5) and INV-BT8/-10 (part 3/5) stay where the series puts them.
- **Docs.** docs/how-it-works.md's review paragraph: the scheduling pass starts the review run;
  the drain only lands fixes.

**Acceptance criteria.**
- A test with two merged entries by two different roles starts both reviews concurrently, each on
  its author's runner, each logging `run_start`/`run_end` with `kind: "review"`.
- A test shows that while the reviewer hold is on, a runner owning a review entry starts an
  authoring run instead, and starts the review once the hold lifts.
- A test shows an entry whose author runner is disabled is reviewed by another instance of its
  base role, and by another role when none is enabled.
- A test shows a user-paused role still runs its owed review, and an operator abort of that role
  stops it, with the entry kept with `resume`.
- The permit tests follow the review to the run: a review run parks for a busy team's next permit
  ahead of a queued role run, and nothing starts while every permit is busy.
- Two runners never take the same entry: a poll that claims an entry for a busy runner leaves it
  claimed on the next poll — no second runner selects it — and a claim whose review never starts
  is released for the next owner.
- The drain starts no review: a merged entry's review runs on its author's runner, and
  `drainPostReviews` leaves the review queue alone.

### Review as a run, part 3/5: a reviewer's fix lands as an ordinary pinned change of its runner, and the reviewer-fix landing path and the pipeline's review slot are deleted (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "What goes away"; requires Review as a run part 2d/5 landed; touches src/merge/merge-pins.ts src/merge/merge-drain.ts src/merge/merge-pipeline.ts src/merge/merge-post-review-fix.ts src/merge/merge-post-review-drain.ts src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/paths.ts docs/invariants.md test/merge-pins.test.ts test/merge-drain.test.ts test/post-merge-review.test.ts)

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

### Review as a run, part 4/5: the Post-merge reviews card and `tumwater reviews` show which entry is being reviewed, by which runner, for how long (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "What the UI gains"; requires Review as a run part 2d/5 landed; touches src/ui/status-payload.ts src/ui/gui/gui-client-pending-table.ts src/review/post-merge-review-render.ts src/cli/cli-review-commands.ts src/cli/cli-help-text.ts docs/cli.md test/status-payload.test.ts test/gui-client-pending.test.ts test/post-merge-review-render.test.ts test/cli-reviews.test.ts)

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

### Extend the keys-only field-list check to `tumwater report --failures`'s digest `--json` payload: amend the day-form `--failures` stanza so the digest's top-level keys sit in one annotation-aware brace list — `{ days, from, to, sinceMs (sinceMs only on the --since form), fromIso (fromIso only on the --since form), untilMs (untilMs only with --until), toIso (toIso only with --until), role (role only when --role scoped the digest), runs, hasEvents, emptyLog, logState, partial, oldestEventDate, outcomes, failedRunsByModel (failedRunsByModel only on a team digest and non-empty), deltas, timeSpend, lossCauses, lossCausesHidden, lossCausesBySpend, lossCausesBySpendHidden, promptStats, promptStatsByModel (promptStatsByModel only on a team digest and non-empty), errors, warnings, reviewFailures, rejections, postMergeRejections, mergeFailures, merged, mergedTotal, stateChanges, stateChangesTotal }` — the four window-form keys and `role` between `to` and `runs` where assembleFailureReport spreads the window (the trailing collector's window carrying sinceMs, fromIso and, with --until, untilMs and toIso) then the scoped role, and the two model keys between their surrounding sections — then deepEqual the parsed list against the measured payloads' keys in insertion order, the team day digest against the list minus the seven conditional slots, the scoped day digest against the list plus `role` at its slot, the trailing-window digests against the list with sinceMs and fromIso present and untilMs and toIso added under --until, and a fixture carrying one error-class run whose run_start names a model showing failedRunsByModel and promptStatsByModel present on the team digest and absent on the scoped one (planned 2026-12-15 by the plan role; standalone — no sibling series; its one shared surface with a just-landed sibling is the report topic of src/cli/cli-help-text.ts and test/report-cli.test.ts, which the usage-report entry (done and archived 2026-12-15, 02824d6f8 — "Extend the keys-only field-list check to `tumwater report`'s usage-report `--json` payload") took just before: that entry's brace list is the report topic's only one today and its test counts exactly one brace list in helpTopic("report"), while this entry's list makes the topic carry two — this entry's feature run widens that count assertion to two and parses both lists in the same commit, the usage-report test's payload-form deepEquales untouched; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui and their tests — part 4/5's one cli-help-text.ts touch is the reviews topic's prose, not the report topic, and part 4/5 is blocked behind 2d/5 anyway — and of the keys-only family's three just-landed siblings, the doctor, start and usage-report entries (all done and archived 2026-12-15), which took the doctor, start and report --json stanzas and their own test files; a PLANS-DONE grep of the keys-only headings finds no finished plan extending the check to the --failures digest — the family's landed entries (init/questions, bug/plan, backlog, history summary, prompt, role, notify --test, the operator acks, diff, reviews, quarantine, logs, retire, salvage, config, wake, issues, reclaim, doctor, start) each took their own command or topic, and the family's one remaining report document is the --since totals payload (51 top-level keys, 19 conditional), a deliberate later-entry candidate exceeding any list the family has landed — this entry's 34 — while the status payload (65+ keys) is ruled out of the brace-list shape altogether — anchors verified at main 02824d6f8 — assembleFailureReport's return literal and the collectFailureReport/collectFailureReportSince shapes (src/failure/failure-data.ts — the window spread, the role spread gated on bases between the window and runs, failedRunsByModel and promptStatsByModel each gated on the digest being unscoped and non-empty), sinceWindowTiming's slice `{ sinceMs, fromIso, untilMs?, toIso? }` (src/events/event-window.ts), the FailureReportData interface (src/failure/failure-types.ts), the two `tumwater report --failures` stanzas' absent --json clauses and zero brace spans (src/cli/cli-help-text.ts — the --since-form synopsis already carries `[--json]`, so no synopsis changes), the report stanza's --json clause's usage-report brace list `{ days, from, to, role (role only when --role scoped the report), series, totals, coversFullWindow }` — the report topic's only brace list today — and test/report-cli.test.ts's "report --json's help brace list deepEquales both payload forms' keys" test with its exactly-one count assertion ("help report carries … brace lists, expected exactly one") and its parseHelpBraceList import, helpTopic joining the four report stanzas (src/cli/cli-help.ts), test/report-cli.test.ts's "--json" section — the existing "report --failures --json prints the digest's collected data; --since --json stays legal" test's runs/lossCauses spot pins and its makeRepo/writeEvents/runCli fixtures — the failedRunsByModelCounts and promptModelStatsFor readers assembleFailureReport calls for the model keys' presence, parseHelpBraceList in test/helpers/help-brace-lists.ts (one annotation group per conditional key, each group's leading identifier riding `conditional`), assertFieldListDrift in test/helpers/field-list-drift.ts, oneLine in test/helpers/oracles.ts, test/help.test.ts's report topic pins matching only the synopsis lines, and docs/cli.md's Audit row's keyless "tumwater report --json (the --days/--since/--failures reports as JSON, for scripts)")

**Goal.** `tumwater report --failures --json`'s digest — the 34-key FailureReportData scripts
consume — gains the keys-only family's drift check: the help topic's `--failures` description
names every top-level payload key in one annotation-aware brace list, and a test deepEquales
that list against the keys the collector actually emits, so a key added, removed or renamed in
the digest without its help listing fails the check the way the family's other topics do.

**Approach.**
- **The list.** Amend the day-form `tumwater report --failures` stanza's description in
  src/cli/cli-help-text.ts with a `--json` clause carrying the brace list above — one
  annotation group per conditional key (sinceMs, fromIso, untilMs, toIso, role,
  failedRunsByModel, promptStatsByModel), each naming when the key rides, in the shape
  parseHelpBraceList strips. The list's single order serves every form: the trailing collector
  spreads `role` after the window's slice keys, so `role` sits after the four window-form keys
  and before `runs`, matching both the day payload (role right after `to` once the window-form
  keys strip) and the trailing payloads (role after toIso).
- **The test.** One new test in test/report-cli.test.ts beside the existing "--json" test:
  flatten the topic with oneLine, parse both brace lists helpTopic("report") carries, and
  assertFieldListDrift the digest list against each arm's measured keys in insertion order —
  the team day digest (`report --failures --json`) against the list minus the seven conditional
  slots, the scoped day digest (`report --failures --role feature --json`) against the list
  plus `role`, the trailing digests (`report --failures --since 6h --json` and the same with
  `--until 3h`) against the list with the window-form keys present, and a fixture log carrying
  one error-class run whose run_start names a model — the event shape the failedRunsByModelCounts
  and promptModelStatsFor readers expect — showing both model keys present on the team digest
  and absent on the scoped one. The existing test's runs/lossCauses spot pins stay untouched.
- **The count.** The usage-report test on main ("report --json's help brace list deepEquales
  both payload forms' keys") counts exactly one brace list in helpTopic("report") — the
  usage-report entry's; this entry's list makes the topic carry two, so the same test's count
  assertion widens from one to two and parses both lists, the usage-report arms' payload-form
  deepEquales untouched.
- **Docs.** None: docs/cli.md's Audit row is keyless at the top level and its `--failures` row
  describes the Markdown digest; test/help.test.ts's report pins match only the synopsis lines.

**Acceptance criteria.**
- `tumwater help report`'s `--failures` description names all 34 digest top-level keys in one
  brace list — days, from, to, sinceMs, fromIso, untilMs, toIso, role, runs, hasEvents,
  emptyLog, logState, partial, oldestEventDate, outcomes, failedRunsByModel, deltas, timeSpend,
  lossCauses, lossCausesHidden, lossCausesBySpend, lossCausesBySpendHidden, promptStats,
  promptStatsByModel, errors, warnings, reviewFailures, rejections, postMergeRejections,
  mergeFailures, merged, mergedTotal, stateChanges, stateChangesTotal — each of the seven
  conditional keys carrying its own "(key only when …)" group.
- The new test passes: each arm's measured digest payload deepEquales the annotation-stripped
  list at the annotated positions — team day 27 keys, scoped day 28 (role present, model keys
  absent), team `--since` 29 (sinceMs, fromIso present), team `--since --until` 31 (untilMs,
  toIso added), and the failing-run fixture showing failedRunsByModel and promptStatsByModel
  present on the team digest and absent on the scoped one.
- Removing any one key from the digest's return literal in src/failure/failure-data.ts — or
  adding one without the list — reddens the new test with the family's drift message; the
  existing "--failures --json" test keeps passing beside it.
- The report topic's brace lists number two after this change — the usage-report entry's and
  this entry's — and the usage-report test passes with its count assertion reading two and both
  of its payload-form deepEquales still holding.

### Extend the keys-only field-list check to `tumwater report --since`'s trailing-window totals `--json` payload: amend the `tumwater report --since` stanza so the totals payload's top-level keys sit in one annotation-aware brace list — `{ sinceMs, fromIso, untilMs (untilMs only with --until), toIso (toIso only with --until), role (role only when --role scoped the totals), totals, priorTotals (priorTotals only when the retained log covers the equal-length prior window), runsByRole, costByRole, rejectionsByRole, postMergeRejectionsByRole, revisionsByRole, refusalsByRole, cutOffRunsByRole (cutOffRunsByRole only when the window held cut-off runs), selfCheckRevertedRunsByRole (selfCheckRevertedRunsByRole only when non-empty), highFrictionRunsByRole (highFrictionRunsByRole only when non-empty), failedRunsByRole, imageReroutesByRole, compactionsByRole, checkpointCompactionsByRole, tokensByRole, promptTokensByRole (promptTokensByRole only when the window's runs reported prompts), cacheReadTokensByRole (cacheReadTokensByRole only when the window reported cache reads), preEditPromptTokensByRole (preEditPromptTokensByRole only when the window reported pre-edit tokens), commitsByRole, mergedByRole, mergeFailedByRole, mergeFailedByReason, notionalByRole (notionalByRole only when the window's notional spend is non-zero), costByProvider, notionalByProvider, notionalByBackend (notionalByBackend only when the window had notional backend spend), runsByModel, tokensByModel, promptTokensByModel (promptTokensByModel only when the window's modelled runs reported prompts), cacheReadTokensByModel (cacheReadTokensByModel only when the window reported model cache reads), preEditPromptTokensByModel (preEditPromptTokensByModel only when the window reported model pre-edit tokens), costByModel, notionalByModel, cutOffRunsByModel, failedRunsByModel, selfCheckRevertedRunsByModel, compactionsByModel, checkpointCompactionsByModel, deferredByReason (deferredByReason only when the window deferred runs), githubIssuesByOutcome (githubIssuesByOutcome only when the window had issue-mirror outcomes), droppedReviewsByRole (droppedReviewsByRole only when the window dropped reviews), mainRedMs, mainRedByTest (mainRedByTest only when the window's red events named a test), mainRedByCulprit (mainRedByCulprit only when the window's red events blamed a merge), coversFullWindow }` — the window-form keys and `role` right after `fromIso` where collectReportSince spreads the sinceWindowTiming slice and the scoped role, `priorTotals` after `totals` where the prior-window proof lands, and the map keys in sinceRoleMaps' own return order — then deepEqual the parsed list against the measured payloads' keys in insertion order, the team window against the list minus the twenty conditional slots, the scoped window against the list plus `role` at its slot, the `--until` window against the list with untilMs and toIso added, and priorTotals pinned by measurement on both arms of the coverage proof (planned 2026-12-15 by the plan role; standalone — no sibling series; its one shared surface with a queue sibling is the report topic of src/cli/cli-help-text.ts and test/report-cli.test.ts, which the --failures entry (merged as a plan 2026-12-15, 7cfb8dfaa — "Extend the keys-only field-list check to `tumwater report --failures`'s digest `--json` payload" — its feature run not yet executed) shares with this entry: that entry's list will make the topic carry two brace lists and widen the usage-report test's count assertion from one to two, while this entry's list makes the topic carry three — this entry's feature run widens that count assertion by one from whatever helpTopic("report") carries at implementation time (two lists if the --failures feature has run, one if not) and parses the --since list alongside the lists already there, each existing list's payload-form deepEquales untouched; the queue keeps --failures ahead of this entry; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui and their tests — part 4/5's one cli-help-text.ts touch is the reviews topic's prose, not the report topic, and parts 3/5–5/5 are blocked behind 2d/5 anyway; the keys-only family's --since totals payload is the last report document the family designates — the usage-report entry (done and archived 2026-12-15, 02824d6f8) names it a deliberate later-entry candidate exceeding any list the family has landed, while the status payload (65+ keys) is ruled out of the brace-list shape altogether — a PLANS-DONE grep of the keys-only headings finds no finished plan extending the check to the --since totals; anchors verified at main 02824d6f8 — collectReportSince's return literal and sinceRoleMaps' return (src/report/report-since-data.ts — the slice spread, the role spread gated on bases between the slice and totals, priorTotals gated on the prior window's coverage proof, the fourteen nonemptyObj conditionals inside sinceRoleMaps, and the mainRedMs/mainRedByTest/mainRedByCulprit/coversFullWindow tail), the SinceReport interface (src/report/report-types.ts — 51 keys, 20 optional), sinceWindowTiming's slice `{ sinceMs, fromIso, untilMs?, toIso? }` (src/events/event-window.ts), cmdReport's sayJsonOrRender emission of the collector's payload (src/report/report.ts), the `tumwater report --since` stanza's absent --json clause and zero brace spans (src/cli/cli-help-text.ts — its synopsis already carries `[--json]`, so no synopsis changes), the report stanza's --json clause's usage-report brace list `{ days, from, to, role (role only when --role scoped the report), series, totals, coversFullWindow }` — the report topic's first brace list — and test/report-cli.test.ts's "report --json --since prints the window totals with the coverage proof" test with its ago(8 * HOUR)/ago(30 * 60_000) fixture and coversFullWindow pin, its "report --json's help brace list deepEquales both payload forms' keys" test with its exactly-one count assertion and parseHelpBraceList import, helpTopic joining the four report stanzas (src/cli/cli-help.ts), parseHelpBraceList in test/helpers/help-brace-lists.ts (one annotation group per conditional key, each group's leading identifier riding `conditional`), assertFieldListDrift in test/helpers/field-list-drift.ts, oneLine in test/helpers/oracles.ts, test/help.test.ts's report topic pins matching only the synopsis lines, and docs/cli.md's Audit row's keyless top level — its `tumwater report --json` clause naming no payload keys and its --since row describing the rendered comparison and priorTotals in prose)

**Goal.** `tumwater report --since --json`'s totals — the 51-key SinceReport scripts
consume — gains the keys-only family's drift check: the help topic's `--since` description
names every top-level payload key in one annotation-aware brace list, and a test deepEquales
that list against the keys the collector actually emits, so a key added, removed or renamed in
the totals without its help listing fails the check the way the family's other topics do.

**Approach.**
- **The list.** Amend the `tumwater report --since` stanza's description in
  src/cli/cli-help-text.ts with a `--json` clause carrying the brace list above — one
  annotation group per conditional key (the twenty: untilMs, toIso, role, priorTotals,
  cutOffRunsByRole, selfCheckRevertedRunsByRole, highFrictionRunsByRole, promptTokensByRole,
  cacheReadTokensByRole, preEditPromptTokensByRole, notionalByRole, notionalByBackend,
  promptTokensByModel, cacheReadTokensByModel, preEditPromptTokensByModel, deferredByReason,
  githubIssuesByOutcome, droppedReviewsByRole, mainRedByTest, mainRedByCulprit), each naming
  when the key rides, in the shape parseHelpBraceList strips. The list's single order serves
  every form: collectReportSince spreads `role` after the window's slice keys and
  `priorTotals` after `totals`, so one order matches the team window, the scoped window
  (`role` present) and the `--until` window (untilMs and toIso present).
- **The test.** One new test in test/report-cli.test.ts beside the existing "--json" section:
  flatten the topic with oneLine, parse every brace list helpTopic("report") carries, take the
  --since list, and assertFieldListDrift it against each arm's measured keys in insertion order
  — the team window (`report --since 6h --json`) against the list minus the twenty conditional
  slots, the scoped window (`report --role feature --since 6h --json`) against the list plus
  `role`, the `--until` window (`report --since 6h --until 3h --json`) against the list with
  untilMs and toIso added, and priorTotals pinned by measurement on both arms of the coverage
  proof: present on a fixture log whose oldest retained event reaches before the prior window's
  cutoff, absent on a fresh log whose prior window the retention cannot cover. The fixture's
  events carry no prompt, cache-read, pre-edit, notional, deferral, issue-mirror, drop or red
  fields, so the conditional prompt and team-only keys stay absent — measured, not assumed.
- **The count.** The usage-report test on main ("report --json's help brace list deepEquales
  both payload forms' keys") counts exactly one brace list in helpTopic("report"); the --failures
  entry — merged as a plan 7cfb8dfaa, its feature run not yet executed — widens that to two. This entry's list widens it by one more: the same test's
  count assertion widens from whatever the topic carries at implementation time (two → three if
  --failures landed first, one → two if not) and parses the --since list alongside the lists
  already there, each existing list's payload-form deepEquales untouched.
- **Docs.** None: docs/cli.md's Audit row is keyless at the top level and its `--since` row
  describes the rendered comparison and the priorTotals figures in prose; test/help.test.ts's
  report pins match only the synopsis lines.

**Acceptance criteria.**
- `tumwater help report`'s `--since` description names all 51 totals top-level keys in one
  brace list — sinceMs, fromIso, untilMs, toIso, role, totals, priorTotals, runsByRole,
  costByRole, rejectionsByRole, postMergeRejectionsByRole, revisionsByRole, refusalsByRole,
  cutOffRunsByRole, selfCheckRevertedRunsByRole, highFrictionRunsByRole, failedRunsByRole,
  imageReroutesByRole, compactionsByRole, checkpointCompactionsByRole, tokensByRole,
  promptTokensByRole, cacheReadTokensByRole, preEditPromptTokensByRole, commitsByRole,
  mergedByRole, mergeFailedByRole, mergeFailedByReason, notionalByRole, costByProvider,
  notionalByProvider, notionalByBackend, runsByModel, tokensByModel, promptTokensByModel,
  cacheReadTokensByModel, preEditPromptTokensByModel, costByModel, notionalByModel,
  cutOffRunsByModel, failedRunsByModel, selfCheckRevertedRunsByModel, compactionsByModel,
  checkpointCompactionsByModel, deferredByReason, githubIssuesByOutcome, droppedReviewsByRole,
  mainRedMs, mainRedByTest, mainRedByCulprit, coversFullWindow — each of the twenty conditional
  keys carrying its own "(key only when …)" group.
- The new test passes: each arm's measured totals payload deepEquales the annotation-stripped
  list at the annotated positions — team window 31 keys, scoped window 32 (`role` present),
  `--until` window 33 (untilMs and toIso added) — and priorTotals' two arms hold as measured
  (present when the log covers the prior window, absent when it does not).
- Removing any one key from collectReportSince's return literal or sinceRoleMaps in
  src/report/report-since-data.ts — or adding one without the list — reddens the new test with
  the family's drift message; the existing "report --json --since prints the window totals with
  the coverage proof" test keeps passing beside it.
- The usage-report test passes beside it with its count assertion widened to the topic's actual
  brace-list count and every payload-form deepEqual still holding.

### Extend the keys-only field-list check to `tumwater report --failures`'s digest `--json` payload: amend the day-form `--failures` stanza so the digest's top-level keys sit in one annotation-aware brace list — `{ days, from, to, sinceMs (sinceMs only on the --since form), fromIso (fromIso only on the --since form), untilMs (untilMs only with --until), toIso (toIso only with --until), role (role only when --role scoped the digest), runs, hasEvents, emptyLog, logState, partial, oldestEventDate, outcomes, failedRunsByModel (failedRunsByModel only on a team digest and non-empty), deltas, timeSpend, lossCauses, lossCausesHidden, lossCausesBySpend, lossCausesBySpendHidden, promptStats, promptStatsByModel (promptStatsByModel only on a team digest and non-empty), errors, warnings, reviewFailures, rejections, postMergeRejections, mergeFailures, merged, mergedTotal, stateChanges, stateChangesTotal }` — the four window-form keys and `role` between `to` and `runs` where assembleFailureReport spreads the window (the trailing collector's window carrying sinceMs, fromIso and, with --until, untilMs and toIso) then the scoped role, and the two model keys between their surrounding sections — then deepEqual the parsed list against the measured payloads' keys in insertion order, the team day digest against the list minus the seven conditional slots, the scoped day digest against the list plus `role` at its slot, the trailing-window digests against the list with sinceMs and fromIso present and untilMs and toIso added under --until, and a fixture carrying one error-class run whose run_start names a model showing failedRunsByModel and promptStatsByModel present on the team digest and absent on the scoped one (planned 2026-12-15 by the plan role; standalone — no sibling series; its one shared surface with a just-landed sibling is the report topic of src/cli/cli-help-text.ts and test/report-cli.test.ts, which the usage-report entry (done and archived 2026-12-15, 02824d6f8 — "Extend the keys-only field-list check to `tumwater report`'s usage-report `--json` payload") took just before: that entry's brace list is the report topic's only one today and its test counts exactly one brace list in helpTopic("report"), while this entry's list makes the topic carry two — this entry's feature run widens that count assertion to two and parses both lists in the same commit, the usage-report test's payload-form deepEquales untouched; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui and their tests — part 4/5's one cli-help-text.ts touch is the reviews topic's prose, not the report topic, and part 4/5 is blocked behind 2d/5 anyway — and of the keys-only family's three just-landed siblings, the doctor, start and usage-report entries (all done and archived 2026-12-15), which took the doctor, start and report --json stanzas and their own test files; a PLANS-DONE grep of the keys-only headings finds no finished plan extending the check to the --failures digest — the family's landed entries (init/questions, bug/plan, backlog, history summary, prompt, role, notify --test, the operator acks, diff, reviews, quarantine, logs, retire, salvage, config, wake, issues, reclaim, doctor, start) each took their own command or topic, and the family's one remaining report document is the --since totals payload (51 top-level keys, 19 conditional), a deliberate later-entry candidate exceeding any list the family has landed — this entry's 34 — while the status payload (65+ keys) is ruled out of the brace-list shape altogether — anchors verified at main 02824d6f8 — assembleFailureReport's return literal and the collectFailureReport/collectFailureReportSince shapes (src/failure/failure-data.ts — the window spread, the role spread gated on bases between the window and runs, failedRunsByModel and promptStatsByModel each gated on the digest being unscoped and non-empty), sinceWindowTiming's slice `{ sinceMs, fromIso, untilMs?, toIso? }` (src/events/event-window.ts), the FailureReportData interface (src/failure/failure-types.ts), the two `tumwater report --failures` stanzas' absent --json clauses and zero brace spans (src/cli/cli-help-text.ts — the --since-form synopsis already carries `[--json]`, so no synopsis changes), the report stanza's --json clause's usage-report brace list `{ days, from, to, role (role only when --role scoped the report), series, totals, coversFullWindow }` — the report topic's only brace list today — and test/report-cli.test.ts's "report --json's help brace list deepEquales both payload forms' keys" test with its exactly-one count assertion ("help report carries … brace lists, expected exactly one") and its parseHelpBraceList import, helpTopic joining the four report stanzas (src/cli/cli-help.ts), test/report-cli.test.ts's "--json" section — the existing "report --failures --json prints the digest's collected data; --since --json stays legal" test's runs/lossCauses spot pins and its makeRepo/writeEvents/runCli fixtures — the failedRunsByModelCounts and promptModelStatsFor readers assembleFailureReport calls for the model keys' presence, parseHelpBraceList in test/helpers/help-brace-lists.ts (one annotation group per conditional key, each group's leading identifier riding `conditional`), assertFieldListDrift in test/helpers/field-list-drift.ts, oneLine in test/helpers/oracles.ts, test/help.test.ts's report topic pins matching only the synopsis lines, and docs/cli.md's Audit row's keyless "tumwater report --json (the --days/--since/--failures reports as JSON, for scripts)")

**Goal.** `tumwater report --failures --json`'s digest — the 34-key FailureReportData scripts
consume — gains the keys-only family's drift check: the help topic's `--failures` description
names every top-level payload key in one annotation-aware brace list, and a test deepEquales
that list against the keys the collector actually emits, so a key added, removed or renamed in
the digest without its help listing fails the check the way the family's other topics do.

**Approach.**
- **The list.** Amend the day-form `tumwater report --failures` stanza's description in
  src/cli/cli-help-text.ts with a `--json` clause carrying the brace list above — one
  annotation group per conditional key (sinceMs, fromIso, untilMs, toIso, role,
  failedRunsByModel, promptStatsByModel), each naming when the key rides, in the shape
  parseHelpBraceList strips. The list's single order serves every form: the trailing collector
  spreads `role` after the window's slice keys, so `role` sits after the four window-form keys
  and before `runs`, matching both the day payload (role right after `to` once the window-form
  keys strip) and the trailing payloads (role after toIso).
- **The test.** One new test in test/report-cli.test.ts beside the existing "--json" test:
  flatten the topic with oneLine, parse both brace lists helpTopic("report") carries, and
  assertFieldListDrift the digest list against each arm's measured keys in insertion order —
  the team day digest (`report --failures --json`) against the list minus the seven conditional
  slots, the scoped day digest (`report --failures --role feature --json`) against the list
  plus `role`, the trailing digests (`report --failures --since 6h --json` and the same with
  `--until 3h`) against the list with the window-form keys present, and a fixture log carrying
  one error-class run whose run_start names a model — the event shape the failedRunsByModelCounts
  and promptModelStatsFor readers expect — showing both model keys present on the team digest
  and absent on the scoped one. The existing test's runs/lossCauses spot pins stay untouched.
- **The count.** The usage-report test on main ("report --json's help brace list deepEquales
  both payload forms' keys") counts exactly one brace list in helpTopic("report") — the
  usage-report entry's; this entry's list makes the topic carry two, so the same test's count
  assertion widens from one to two and parses both lists, the usage-report arms' payload-form
  deepEquales untouched.
- **Docs.** None: docs/cli.md's Audit row is keyless at the top level and its `--failures` row
  describes the Markdown digest; test/help.test.ts's report pins match only the synopsis lines.

**Acceptance criteria.**
- `tumwater help report`'s `--failures` description names all 34 digest top-level keys in one
  brace list — days, from, to, sinceMs, fromIso, untilMs, toIso, role, runs, hasEvents,
  emptyLog, logState, partial, oldestEventDate, outcomes, failedRunsByModel, deltas, timeSpend,
  lossCauses, lossCausesHidden, lossCausesBySpend, lossCausesBySpendHidden, promptStats,
  promptStatsByModel, errors, warnings, reviewFailures, rejections, postMergeRejections,
  mergeFailures, merged, mergedTotal, stateChanges, stateChangesTotal — each of the seven
  conditional keys carrying its own "(key only when …)" group.
- The new test passes: each arm's measured digest payload deepEquales the annotation-stripped
  list at the annotated positions — team day 27 keys, scoped day 28 (role present, model keys
  absent), team `--since` 29 (sinceMs, fromIso present), team `--since --until` 31 (untilMs,
  toIso added), and the failing-run fixture showing failedRunsByModel and promptStatsByModel
  present on the team digest and absent on the scoped one.
- Removing any one key from the digest's return literal in src/failure/failure-data.ts — or
  adding one without the list — reddens the new test with the family's drift message; the
  existing "--failures --json" test keeps passing beside it.
- The report topic's brace lists number two after this change — the usage-report entry's and
  this entry's — and the usage-report test passes with its count assertion reading two and both
  of its payload-form deepEquales still holding.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (plan role): split Review as a run part 2b/5 into parts 2c/5 (the delegated start:
  the drain still starts each review but runs it on the author runner's `reviewRun` arm, the fix
  landing moves to the renamed pipeline slot, the restart review split goes) and part 2d/5 (the
  scheduling pass starts owed review runs — ownership, priority, holds, the cross-poll claim, the
  VERIFY_TIER permit, the admit bypass — and the drain stops starting reviews) per feature's
  too-large flag on the combined cutover; the flag's atomicity constraint (no intermediate state
  double-runs or starves reviews) keeps 2d/5 behind 2c/5, and parts 3/5 and 4/5's `requires`
  clauses now name part 2d/5, the last part of the cutover. The Needs-review note leaves with the
  split, and the flagged 2b/5 heading goes with it — the halves carry the split body under fresh
  letters: seriesPart's token regex is `[0-9]+[a-z]?` (`2b-i` would parse to no ref), and
  duplicatePlanFinding's part-key arm reads a re-minted label (`2b` again, over new text) as a
  same-part duplicate of the entry still in main's file, so the halves took `2c`/`2d`.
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
