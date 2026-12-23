# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give `tumwater plan --list` and `tumwater bug --list` an `--older-than <days>` filter that keeps only the waiting entries whose filing stamp ages to at least that many days — the two lists already number each waiting entry and tail its line with the entry's age (` · since <date> (<N>d)`, the `entryAgeSuffix` render, and the `since`/`ageDays` pair `--json` carries), but nothing narrows a list to the entries that have waited longest, so an operator sweeping a stale backlog (the README's steering method 1) reads every row's age by hand or guesses a date for `--grep` the stamp's prose does not expose — the flag parses a non-negative integer in the shared `parseListArgs` scan beside `--grep`/`-n` (mirroring `parseCountArg`'s `rejectFlagLookingValue`/`gotSuffix` idioms from src/cli/cli-args.ts, admitting 0 where `parseCountFlag` starts at 1), narrows the active list in `activeListView` beside the existing `--grep`/`--ready`/`--held` filters (keeping an entry whose `filingDate`/`ageInDays` read from src/backlog/backlog.ts reaches the bound, and keeping an undated entry — it carries no age to fail the bound and a stale sweep must not hide undated work), is refused beside `--done` in `refuseListDoneRivals` exactly as `--ready`/`--held` are (finished entries carry no waiting age), and composes with `--grep`/`--ready`/`--held` — so `tumwater plan --list --ready --older-than 14` prints only the ready plans waiting two weeks or more in the unfiltered list's file order, and a one-sided flag rename or a dropped age read reddens this instead of silently listing every entry (planned 2026-12-23 by the plan role; standalone — no sibling series, and the only entry `## Planned` holds right now; the age functions `filingDate`/`ageInDays`/`entryAgeSuffix` already live in src/backlog/backlog.ts and are already imported by cli-backlog-view.ts, so no src/backlog edit; the `backlog` unified command reads through a separate path and is out of scope; re-read the list flag scan, the active-list filter, the done-rival refusal, the plan/bug --list help lines and the docs row's pin at implementation time because main moves)

**Goal.** `tumwater plan --list` and `tumwater bug --list` number each waiting entry and tail its prose line with the entry's age — the ` · since <date> (<N>d)` suffix `entryAgeSuffix` renders from the heading's filing stamp — and the `--json` form carries the same `since`/`ageDays` pair. The age is shown but not filterable: an operator sweeping a stale backlog (the README's steering method 1 — the operator's own agent curating PLANS.md and BUGS.md) must read every row's age by hand, or guess a date string for `--grep` that the stamp's prose format does not expose. The `--older-than <days>` flag narrows either list to the entries that have waited at least `<days>` days, so the stale ones — the ones needing attention or retirement — surface without manual age arithmetic.

**Approach.** One flag on the two active-list commands, no new source module and no src/backlog edit (`filingDate`, `ageInDays` and `entryAgeSuffix` are already exported from src/backlog/backlog.ts and already imported by cli-backlog-view.ts). (1) The `ListArgs` interface gains an `olderThan: number | null` field. (2) `parseListArgs` gains an `--older-than` branch beside its `--grep` and `-n` branches: a new `parseOlderThanArg` helper mirroring `parseCountArg`'s shape — `rejectRepeatFlag`, the `rejectFlagLookingValue` guard, a non-negative-integer parse, and `gotSuffix`/`decimalSlipClause` on failure — failing with `--older-than needs a non-negative integer` on a malformed value; unlike `parseCountFlag` (src/cli/cli-args.ts) it admits 0 and carries no upper bound. (3) `activeListView` narrows the numbered entries by age beside its existing `--grep`/`--ready`/`--held` filters: an entry is kept when `filingDate(entry.title)` is null (undated — kept, it carries no age to fail the bound, and a stale sweep must not hide undated work) or `ageInDays(filingDate(entry.title)) >= olderThan`; the age narrowing runs before the holds narrows so `--ready`/`--held` apply to the aged set, and the `kept`/`hidden` counts the prose and `--json` renderers already read reflect it. (4) `refuseListDoneRivals` refuses `--older-than` beside `--done` with the active-list wording its `--ready`/`--held` rivals use. (5) The `plan --list` and `bug --list` help lines in src/cli/cli-help-text.ts gain `[--older-than <days>]`, and docs/cli.md's "Steer the project" row's filing-and-list segment gains the flag's clause. The `backlog` unified command reads through a separate path and is untouched.

**Files touched.** src/cli/cli-backlog-view.ts (ListArgs, parseListArgs + the new parseOlderThanArg, activeListView, refuseListDoneRivals); src/cli/cli-help-text.ts (the plan/bug --list active-list help lines); docs/cli.md (the Steer-row list segment); test/backlog-age.test.ts (the flag's parse, the age boundary, the undated-entry rule, the --done refusal, the --grep/--ready composition and the --json honoring — the file already imports the cli harness and the age functions); test/docs-cli-steer-backlog-list.test.ts (the docs pin's matching assertion). No src/backlog edit.

**Acceptance criteria.** Given a seeded repo root (makeRepo + initProject, test/fixtures/repo-fixtures.ts) whose PLANS.md `## Planned` holds three dated entries — stamped today, 10 days ago and 30 days ago — plus one undated entry: (1) `tumwater plan --list --older-than 14` prints the 30-day entry and the undated entry, each under its whole-list position, in the unfiltered list's file order, and prints neither the today nor the 10-day entry; (2) `tumwater plan --list --older-than 0` prints all four (every age reads >= 0, and the undated entry is kept); (3) `tumwater plan --list --older-than 5` prints the 10-day, 30-day and undated entries; (4) `tumwater plan --list --ready --older-than 14` composes the two narrows — only the ready entries that are also aged >= 14 or undated; (5) `tumwater plan --list --older-than abc` and `tumwater plan --list --older-than -1` each fail with `--older-than needs a non-negative integer` and print no list; (6) `tumwater plan --list --done --older-than 14` fails with `refuseListDoneRivals`'s active-list refusal wording; (7) `tumwater plan --list --older-than 14 --json`'s `entries` array holds only the kept entries, each dated one still carrying its `since`/`ageDays` pair.

**Anchors verified at main adc75199d.** The flag scan and shell — `parseListArgs`, `parseCountArg`, `parseGrepArg`, `LIST_BOOLEAN_FLAGS`, the `ListArgs` interface, `listAndAnnounce`, `activeListView`, `activeListProse`, `activeListJson`, `refuseListDoneRivals`, `refuseListHoldRival` in src/cli/cli-backlog-view.ts; the value-flag wording idioms — `parseCountFlag`, `rejectFlagLookingValue`, `parsePositiveInt`, `gotSuffix`, `decimalSlipClause` in src/cli/cli-args.ts; the age functions — `filingDate`, `ageInDays`, `entryAgeSuffix` in src/backlog/backlog.ts (already imported by cli-backlog-view.ts); the help lines — `tumwater plan --list [-f/--follow] [--ready] [--held] [--grep <text>] [--json]` and the `bug --list` analogue in src/cli/cli-help-text.ts; the docs row — docs/cli.md's "Steer the project" table's filing-and-list segment, pinned by test/docs-cli-steer-backlog-list.test.ts; the test home — test/backlog-age.test.ts (imports `cli` from test/helpers/cli-harness.js and the age functions).

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (feature role): PLANS.md's `## Planned` holds the dashboard report/Usage
  payload-to-render entry twice — two byte-identical copies (the second sat directly after
  the failures entry this run moved to `## Done`, so the twins are now adjacent). The twin
  arrived with the bc7268454 merge: the plan run rebuilt PLANS.md from main's tip — which
  carried 4ee93574's report entry — from a base predating it, so the commit re-added a
  heading main already held and the merge kept both (the shape the 2026-12-15 plan note
  below records for 09d53a520). No gate reads for duplicate headings inside PLANS.md:
  live-archive-duplicates compares live sections against PLANS-DONE.md, and the archive
  holds neither copy (the entry is unbuilt), so main stays green while the claim queue
  offers the same entry twice — two feature runs could both build
  test/gui-client-report-payload.test.ts. Recorded for the plan/steward/clean roles per
  their lanes (the ci and plan retirement notes are the precedent: delete the live twin,
  the Needs-review note leaves with the copy). The feature role left both copies untouched
  this run — one entry per run — and built only the failures entry.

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

- 2026-12-15 (bugfix role): BUGS.md's "A landed reviewer fix is queued for its own post-merge
  review under the original change's summary" closed — `settleMergedReviewerFix` now re-queues a
  landed fix under its own claims (the fix commit's subject and body as the entry's summary and
  body, plus a `repairs` field naming the reviewed commit), `commitReviewerFix` takes its
  subject's first reason from a rejection's findings only, and `buildReviewPrompt`'s preamble
  tells the reviewer a repair is judged against its own claims. Part 3/5's settle step ("queue the
  fix's own review, as `settleMergedReviewerFix` does today") must carry the same rule when it
  re-implements the settle outside the deleted landing path — recorded for the plan role per the
  bug's fix sketch, which names this fold.
- 2026-12-16 (feature role): Built the /api/diff payload-to-render entry — new
  test/gui-client-diff-payload.test.ts, test-only, no src or shared file edited. Two corrections
  to the entry's claims, both verified during the build: (1) the overlaps seed needed a third
  overlap under a subdirectory (qa+bugfix appending to docs/guide.md) because the pin's two
  top-level rows serve no directories, so pendingOverlapDirs is empty and the Folder picker is
  omitted — the acceptance criterion "the Folder picker offering the served directories" is only
  exercisable with a nested path; (2) the drift-check claim that no server pin names the roster's
  `state` is wrong: test/gui-endpoints.test.ts's fresh-repo degradation test asserts
  `r.state === "no-base"` on the served team document, so dropping `state` from collectTeamChanges
  reddens that pin too. The `branch` drift (the criterion's other option) ran as written:
  dropping `branch` from the team collector reddened only the new file while gui-endpoints and
  gui-client-pending stayed green (185/185 across the three suites after restoring).
- 2026-12-16 (feature role): Built the stop-schedule payload-to-render entry — new
  test/gui-client-stop-schedule-payload.test.ts, test-only, no src or existing test edited. One
  correction to the entry's rig claim, verified during the build: the plan's "openPopover
  stand-in" cannot be injected — the shared-operator region in the eight-region chain declares
  openPopover as a function declaration, and a function declaration in the rig's scope shadows
  any injected parameter of the same name (verified with node). What was built instead: the real
  openPopover over a document.createElement stand-in answering { querySelector: () => null } and
  a stopwrap slot stand-in whose appendChild record is the openStopMenu → openPopover("stopwrap")
  call's evidence — the menu-opener arm asserts that record. All six drift checks ran as written
  (client- and server-side renames of inSeconds and cancel, the path string, sendRequestResult's
  message — each confirmed red on the new file and restored byte-identical); for the message
  rename the cancel arm stays green by design — handleStopSchedule's cancel branch sends its own
  sendJson, not sendRequestResult — and with the served-document pin updated to the drifted
  shape the answer-back flash assertion is what reddens.
- 2026-12-19 (clean role): the fakes catalog's pin covers 3 of its 12 modules —
  test/fakes-catalog.test.ts exercises only transient, time and log; process.ts has never been
  pinned there (it rides test/fixtures/doctor-fixtures.ts into the doctor tests), and the model
  shims, gh, command runner, fake-res and session-record are exercised through their consumer
  tests. The confirm-families guidance fragment (landed 05a6ba364) and the catalog test's header
  both claimed the pin covered every module; the clean role reworded both to name what the pin
  covers. For coverage: extending the catalog pin to the remaining nine modules — one contract
  test each, per the fragment's grow-the-family rule — is the open gap; the 2026-10-04 landing
  (8bce70cb1) shipped process.ts unpinned from the start.
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
