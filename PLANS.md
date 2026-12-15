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

### Extend the keys-only field-list check to `tumwater archive`'s `--json` payload: amend the archive stanza's --json clause so the payload's top-level keys sit in one annotation-aware brace list — `{ dryRun (dryRun only on the --dry-run form), archived, commit, moved }` — then deepEqual the parsed list against the measured payloads' keys in insertion order, the dry-run forms (nothing to move and moves held) against the list as written and the real forms (nothing to move and archived) against the list minus the dryRun slot, with a fixture carrying one finished plan entry and one already-archived duplicate showing moved's rows carrying file, archive, titles and dropped on both the dry-run and the real form (planned 2026-12-15 by the plan role; standalone — no sibling series; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui and their tests — this entry takes the archive stanza of src/cli/cli-help-text.ts and test/backlog-archive.test.ts only, part 4/5's one cli-help-text.ts touch is the reviews topic's prose, not the archive topic, and parts 3/5–5/5 are blocked behind 2d/5 anyway; of the keys-only family's landed siblings, the backlog-stanza entry (done and archived 2026-12-15) took the `tumwater backlog` stanza — a different stanza in the same help file — while the archive stanza is its own topic today and this entry's list is its first brace list, so no landed count assertion widens; a PLANS-DONE grep of the keys-only headings finds no finished plan extending the check to the archive --json payload, the family's smallest unlanded command document at four top-level keys; the family's remaining merge-adjacent pair (revert/land, whose payloads docs/cli.md's Steer row already describes in prose) is a later-entry candidate outside this entry; anchors verified at main 076978a8 — cmdArchive's four sayJson arms and its doc comment's `{ archived, commit, moved }` contract (src/cli/cli-backlog.ts — previewArchiveOnMain's nothing/skipped/moved statuses, archiveFinishedOnMain's outcome arms, NOTHING_TO_ARCHIVE_MESSAGE, describeArchivedFile and shortSha over the commit sha), the ArchivedFile interface `{ file, archive, titles, dropped }` (src/backlog/backlog-archive.ts), the archive stanza's synopsis already carrying `[--json]` and its --json clause's keyless "prints what moved and the commit as data" prose (src/cli/cli-help-text.ts — no synopsis changes), helpTopic joining the single archive stanza by exact command match (src/cli/cli-help.ts), test/backlog-archive.test.ts's fixtures that build a repo with finished entries and run archiveFinishedOnMain on main, the expectOk/expectFailAsync exit-capture helpers (test/helpers/exit-capture.ts), readJson (test/helpers/json-read.ts) and parseHelpBraceList (test/helpers/help-brace-lists.ts) as test/cli-operator-commands.test.ts's operator-acks section drives commands it imports directly from src, test/help.test.ts's ALL_COMMANDS list carrying archive with no topic-specific pin the amendment touches, and test/docs-cli-steer-backlog-archive.test.ts pinning docs/cli.md's prose and never the help text)

**Goal.** `tumwater archive --json`'s payload — the four-key document scripts consume on both
the dry-run and the real form — gains the keys-only family's drift check: the help topic's
archive description names every top-level payload key in one annotation-aware brace list, and a
test deepEquales that list against the keys cmdArchive actually emits on each reachable form, so
a key added, removed or renamed without its help listing fails the check the way the family's
other topics do.

**Approach.**
- **The list.** Amend the archive stanza's `--json` clause in src/cli/cli-help-text.ts: replace
  the keyless "prints what moved and the commit as data" prose with the brace list
  `{ dryRun (dryRun only on the --dry-run form), archived, commit, moved }` and, outside the
  list, name commit's value (the full sha when a real archive committed, null on the dry-run and
  nothing-to-move forms) and moved's per-row fields bare — file, archive, titles and dropped
  (the live file, the archive file, the headings that moved, and the entries dropped because the
  archive already held them) — no nested brace list, so the topic keeps exactly one.
- **The test.** One new "--json" section in test/backlog-archive.test.ts driving cmdArchive
  (imported from src/cli/cli-backlog.js) with the file's repo fixtures and the exit-capture and
  parse helpers test/cli-operator-commands.test.ts uses: the dry-run with nothing to move prints
  `{ dryRun: true, archived: false, commit: null, moved: [] }`; the dry-run with moves prints the
  same four keys with moved rows carrying file, archive, titles and dropped; the real
  nothing-to-move form prints `{ archived: false, commit: null, moved: [] }`; and the real
  archived form prints `{ archived: true, commit: <the full sha>, moved: rows }`.
- **The deepEqual.** One test parses parseHelpBraceList(helpTopic("archive")) — asserting the
  topic carries exactly one brace list — and deepEquales the parsed keys against each arm's
  measured payload keys in insertion order: the dry-run arms against the list as written, the
  real arms against the list minus dryRun.
- **Docs.** None: docs/cli.md's archive prose stays keyless (the family's landed entries left the
  docs rows keyless), and test/docs-cli-steer-backlog-archive.test.ts pins that prose, never the
  help text.

**Acceptance criteria.**
- `tumwater help archive`'s stanza carries exactly one brace list — `{ dryRun (dryRun only on
  the --dry-run form), archived, commit, moved }` — and its prose names commit's full-sha-or-null
  value and moved's file/archive/titles/dropped row fields without a second brace list; the
  synopsis line is unchanged.
- The four JSON arms' measured top-level keys deepEqual the parsed list — the dry-run arms as
  written, the real arms minus dryRun — in insertion order; the real archived arm's commit is a
  full sha string and its moved rows carry file, archive, titles and dropped.
- No src behavior changes beyond the help text: cmdArchive, previewArchiveOnMain and
  archiveFinishedOnMain are untouched, so no archive or commit behavior can shift.
- test/help.test.ts's ALL_COMMANDS coverage, test/docs-cli-steer-backlog-archive.test.ts and
  test/backlog-archive.test.ts's existing archive tests pass unchanged beside the new section.

### Extend the keys-only field-list check to the `revert` and `land` commands' `--json` payloads: amend each command's stanza --json clause so its two document forms' top-level keys sit in one annotation-aware brace list each — revert's preview `{ dryRun: true, run, sha, subject, paths, head, primary, applies, dirty }` and revert's ack `{ dryRun: false, run, subject, headSha, beforeSha, followUp }`, land's preview `{ dryRun: true, commits, paths, replay, applies }` and land's ack `{ dryRun: false, steered, beforeSha, headSha, replayed, commits, refNote }` — each list in its emitter's own insertion order and with no conditional slot (every form carries every key it lists unconditionally), then deepEqual each parsed list against the measured payloads' keys in insertion order, one list per form, measured through the same cli() child runs the existing tests use (planned 2026-12-15 by the plan role; standalone — no sibling series; its one shared surface with queue siblings is src/cli/cli-help-text.ts, which the --since entry amends for the report stanza and the archive entry amends for the archive stanza — different topics from the revert and land stanzas this entry amends, so no hunk overlap; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui and their tests — part 4/5's one cli-help-text.ts touch is the reviews topic's prose, not the revert/land topics, and parts 3/5–5/5 are blocked behind 2d/5 anyway; this entry changes no src behavior — the two command modules' sayJson emitters are untouched — only the two help stanzas and two CLI test files; no landed count assertion widens: a grep of test/ and src/ finds no reference to helpTopic("revert") or helpTopic("land") on main and both topics carry zero brace lists today — each command's --json clause is keyless prose — so each topic's two new lists are its first and this entry's new tests own the count assertions; test/help.test.ts names revert and land only in its ALL_COMMANDS list and its retired-name guard reads the whole HELP text, not the topics; a PLANS-DONE grep of the keys-only headings finds no finished plan extending the check to the revert or land payloads — the family's landed entries each took their own command or topic, and the family's remaining unlanded documents are the archive payload and the --since totals, both already planned and in the feature queue; anchors verified at main 076978a8 — sayRevertPreview's sayJson({ dryRun: true, run, sha, subject, paths, head, primary, applies, dirty }) and sayRevertOutcome's sayJson({ dryRun: false, run, subject, headSha, beforeSha, followUp }) (src/cli/cli-revert-command.ts — the file's only two sayJson arms, run carrying the role/run pair the ref resolved from or null), saySteerPreview's sayJson({ dryRun: true, commits, paths, replay, applies }) and saySteerOutcome's sayJson({ dryRun: false, steered, beforeSha, headSha, replayed, commits, refNote }) (src/cli/cli-land-command.ts — the file's only two sayJson arms, each commits row a sha/subject object), the `tumwater revert` and `tumwater land` stanzas' keyless --json clauses — "--json prints the preview or the new head as data" and "--json prints that preview or the merged head as data" — and zero brace spans (src/cli/cli-help-text.ts — both synopses already carry `[--json]`, so no synopsis changes), helpTopic joining each single stanza by exact command match (src/cli/cli-help.ts), test/cli-operators-revert.test.ts's "revert --dry-run --json prints the preview as data and writes nothing" and "revert --json prints the new head as data" tests with their initProject/makeRepo/commitIn seeds and cli() child-run measurement, test/cli-land-command.test.ts's rootWithFeat fixture and its "land --dry-run --json lists the commits, their paths, and a plain fast-forward" and "land --json names the before and after heads, and says the checked-out branch was left in place" tests, parseHelpBraceList in test/helpers/help-brace-lists.ts (its leading-identifier parse covers the `dryRun: true`/`dryRun: false` tokens), assertFieldListDrift in test/helpers/field-list-drift.ts, oneLine in test/helpers/oracles.ts, and docs/cli.md's Steer row — which already names both commands' payload keys in prose accurately (the revert row's preview sha/subject/paths/head/primary/applies/dirty and ack headSha/beforeSha/subject/followUp "each with `dryRun` and the `run` it was resolved from, or `null`"; the land row's dryRun/steered/beforeSha/headSha/replayed/commits/refNote) — so no docs amendment)

**Goal.** `tumwater revert --json` and `tumwater land --json` are how a script reads a revert
preview and ack and a land preview and ack — the two operator Steer documents whose keys are
named nowhere in the help — and they gain the keys-only family's drift check: each topic's
help text names every top-level key of both its document forms in brace lists, and a test
deequales those lists against the keys the command actually emits, so a key added, removed or
renamed in either emitter without its help list growing fails the check the way the family's
other topics do.

**Approach.**
- **The lists.** Amend the two stanzas' --json clauses in src/cli/cli-help-text.ts with the
  four brace lists above — two per topic, one per document form, in clause order, the retire
  family's two-list shape (the forms differ structurally: the preview carries
  sha/paths/head/primary/applies/dirty or commits/paths/replay/applies, the ack carries
  headSha/beforeSha/followUp or steered/beforeSha/headSha/replayed/commits/refNote). No
  conditional groups: every key in each list rides unconditionally in that form. Keep the
  topics' text free of nested braces — `run` and `commits` ride bare in the lists, their row
  shapes (the role/run pair or null; each commit a sha/subject pair) named in the clause's
  prose after the lists — the /\{[^{}]*\}/ parse would capture a nested span as a list of its
  own (the quarantine entry's lesson), and each topic must carry exactly the four lists this
  entry adds.
- **The tests.** One new test per file beside the existing "--json" tests, each building the
  file's existing fixture and measuring both forms through the same cli() calls the existing
  tests use — the revert test on the initProject/commitIn seed its dry-run test builds
  (`revert <sha> --dry-run --json` for the preview, `revert <sha> --json` for the ack; the
  sha form's preview carries run: null — the key rides regardless of value, and the preview
  list is arm-invariant across the clean and conflict arms), the land test on its rootWithFeat
  seed (`land feat --dry-run --json` and `land feat --json`) — flattening the topic with
  oneLine, parsing every brace list helpTopic("revert")/helpTopic("land") carries, asserting
  exactly two lists per topic (assert.ok fails loudly on any other count rather than passing
  silently), and assertFieldListDrift each list against Object.keys of its measured payload in
  insertion order — 9 and 7 keys for revert, 5 and 7 for land. Both commands spawn git, so all
  measurement stays in cli() child runs, the reclaim entry's scope-limit lesson.
- **Docs.** None: docs/cli.md's Steer row already names both commands' payload keys in prose
  accurately; test/help.test.ts names revert and land only in ALL_COMMANDS.

**Acceptance criteria.**
- `tumwater help revert`'s description names all nine preview keys and all seven ack keys in
  two brace lists in the emitters' insertion order, and `tumwater help land` likewise — five
  preview and seven ack keys — with no other brace span in either topic.
- The two new tests pass: each topic's measured preview and ack payloads deepEqual their lists
  — revert 9/7, land 5/7 — and the four existing payload tests ("revert --dry-run --json
  prints the preview as data and writes nothing", "revert --json prints the new head as data",
  "land --dry-run --json lists the commits, their paths, and a plain fast-forward", "land
  --json names the before and after heads, and says the checked-out branch was left in place")
  keep passing beside them with every `--json` output byte-identical — no src change.
- Removing any one key from either sayJson pair in src/cli/cli-revert-command.ts or
  src/cli/cli-land-command.ts — or adding one without its list — reddens the new test with the
  family's drift message naming the topic and the form whose list moved.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (ci role): closed — retired the merge-duplicate `## Planned` copy of the report
  --failures keys-only field-list check: feature 7286eb54 built it and archived the done-stamped
  record in PLANS-DONE.md, but the 5bfac2da rebuild of PLANS.md re-inserted the heading, leaving
  a live twin whose finishedKey matched the archive and reddening
  test/live-archive-duplicates.test.ts at main's tip; feature 0e9f56d8 flagged the copy Needs
  review asking for exactly this retirement. Deleted, not moved to `## Done` (readdedHeadings
  would re-paste the heading into the archive); the Needs-review note leaves with the copy, no
  entry's `requires` clause named it, and no src/test/docs file cites the title, so the archived
  done copy is the record plans-citations resolves against.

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
