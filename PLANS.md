# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the write door's same-title rule to BUGS.md `## Open`, so a filing or edit that would add a second copy of an open bug sharing one entry key refuses at the door with the PLANS arm's sentence shape — closing the gap the bug-duplicate scan entry recorded verbatim inside its own scope: "the write door's BUGS arm carries no same-title rule, so an operator filing that appends a second copy of an open bug (`tumwater bug`, the dashboard's backlog-file endpoint, ACP `/bug` — all through appendEntryLocked) passes unrefused there too" (PLANS-DONE.md, done 2026-12-19 by the feature role — that entry closed the live-vs-live corner with the registered scan and left the door's BUGS arm open): `writeDoorFinding`'s BUGS arm (src/backlog/backlog-write.ts) runs `refiledFixedBugFinding` and `strayPlaceholderFinding` only, while the PLANS arm ends with the write-door-only `sameTitleRefusal(base, head)` — stamp-insensitive `entryKey` counts of the file's current text (base) versus the candidate (head), refusing when the candidate holds a key the base held less often, so it fires only on the copy the write adds — and a same-key bug twin filed through `tumwater bug` (cli-backlog.ts), the dashboard's New-bug form or ACP `/bug` (backlog-file-entry.ts's fileBacklogEntry), or produced by a title rewrite through the edit door (backlog-write-edit.ts's tryEditEntry, which runs writeDoorFinding on every edit), lands and the live-bug-duplicates scan reddens main only after — the fix generalizes `sameTitleRefusal` to take the file name and section title and calls it in both arms ("PLANS.md", "Planned" with its behavior unchanged; "BUGS.md", "Open" new), keeping the first-finding-wins order (the BUGS arm becomes `refiledFixedBugFinding ?? strayPlaceholderFinding ?? sameTitleRefusal`) and the rule that a pre-existing duplicate the write leaves untouched never refuses — and nothing else: no staging edit (the rule is write-door-only by its own comment's design — staging and test/stage-check.test.ts stay untouched), no new scan and no POLICY_SCANS registration (live-bug-duplicates is the merge-gate backstop and stays the detector for the part-label corner the door's key rule does not read), the quarantine's locked append (`appendBugEntryLocked`, writeDoor=false — a system writer's filing must land whatever the door would say) untouched, no docs edit (the rule is code-only — `grep -rn "same-title" docs/` prints 0 — and docs/invariants.md names no write-door invariant — `grep -n "writeDoor\|write door" docs/invariants.md` prints 0), and no src/backlog/backlog-structure.ts edit (the door's rule is base-vs-head counts, not the scan's whole-document group finder) — independent of both waiting entries (the dashboard colouring entry takes the five src/ui/gui files and its four test files; the land-arm entry takes src/operator/operator-land.ts, test/operator-land.test.ts and docs/invariants.md's INV-DM1 fields; this entry takes src/backlog/backlog-write.ts and test/backlog-write-checks.test.ts only — no shared file), re-read `writeDoorFinding`, `sameTitleRefusal` and the test file's existing pins at implementation time because main moves during a filing day (planned 2026-12-20 by the plan role; standalone — no sibling series; touches src/backlog/backlog-write.ts test/backlog-write-checks.test.ts)

- Given BUGS.md `## Open` holds one bug and a filing — `tumwater bug --file`, the dashboard's backlog-file endpoint or ACP `/bug`, all through appendOperatorEntry → appendEntryLocked's write door — appends a second bug whose title folds to the same entryKey under a different stamp, the write refuses with a sentence naming BUGS.md, the existing bug's title and `## Open`, BUGS.md is unchanged on disk, and no role is woken. Pinned at test/backlog-write-checks.test.ts — "the door refuses the bug copy a filing adds, naming the bug BUGS.md already holds" and the fileBug end-to-end twin of the filePlan pin — "fileBug refuses a same-title refile: BUGS.md is unchanged and no role is woken".
- A brand-new bug filing, and a filing that leaves a pre-existing duplicate untouched, both pass the door — the base-vs-head count rule, mirroring the PLANS arm's existing pass pin.
- An edit through the edit door that would rewrite one open bug's title into a second copy of another's refuses and writes nothing; a plain body edit passes — tryEditEntry's door pins gain the bug arm.
- The PLANS arm's behavior is unchanged: the existing same-title pins ("the same-title rule refuses the copy a filing adds, naming the entry PLANS.md already holds", the pass pin, and the filePlan end-to-end pin) pass unedited, and the quarantine's locked append still lands a same-titled filing whatever the door would say.
- The real tree passes the backlog structure, stamp and duplicate checks at the change's merge: `## Planned` holds this entry beside the two waiting entries with no shared key, `## Open` is empty, and no live heading repeats an archive heading.

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js backlog-write-checks` from the built tree, plus the backlog gate files for this filing's PLANS.md edit.

### Extend the live duplicate gate to QUESTIONS.md `## Open`: a new registered policy scan fails when `## Open` holds two or more questions sharing one entry key or one series part label — the questions-side twin of the live-bug-duplicates scan, closing the last ungated live-vs-live corner of the duplicate family: every role's charter (the shared block at src/prompt/prompt.ts) says "Append a question to QUESTIONS.md under ## Open" and "do not re-ask an open one" — guidance no gate reads — so a run that hits a fork another run already posted carries a QUESTIONS.md `## Open` hunk, a stale-base merge replays the heading the way the 2026-12-15 planned twins were replayed, and no layer refuses it: the merge-lock repair family covers FINISHED_PAIRS (PLANS.md ↔ PLANS-DONE.md, BUGS.md ↔ BUGS-FIXED.md) and questions archive in-file at `## Answered`, the write door guards the two backlog files only, no ask command or ACP path exists for questions (the ask side is a direct file edit through the ordinary commit/merge flow), and the scan family's live-vs-live read covers `## Planned` and BUGS.md `## Open` only — and the answer flow is position-keyed, so the damage is concrete: src/merge/merge-questions.ts's `question_posted` event records each new question's `position` as "the `<n>` `tumwater questions answer` takes now", so two open copies of one fork get answered twice — once by the operator and once by the director's no-decision sweep, which answers every open question itself — recording two decisions for one fork while the fork still reads open after the first answer, and `tumwater questions` lists the fork twice — the deferral the bug-duplicate scan entry recorded verbatim inside its own scope: "PLANS.md's `## Done`, BUGS.md's `## Fixed` and QUESTIONS.md stay out of scope — … no live-vs-live incident is recorded for QUESTIONS.md" (PLANS-DONE.md, done 2026-12-19 by the feature role), answered the way that entry answered its own: the class needs no recorded incident to be live — parallel runs posting questions run on every branch that carries a QUESTIONS.md hunk, and the bugs scan itself merged before its class produced a second occurrence — the family gates the shape, not the next occurrence — and the fix is one new exported sibling of `duplicateOpenBugEntries` plus the scan: `duplicateOpenQuestions(md)` returns `duplicateSectionEntries(md, "Open")` — the same fence-aware walk and the same two identity spaces (`entryKey`; `seriesPart` → `partKey`), the walk being file-agnostic, so the questions section joins it with no new identity; the asked-by stamp already folds (ENTRY_STAMP_VERBS in src/backlog/backlog-md.ts names "asked", so `stripEntryStamp` removes the trailing "(asked by …)" and a re-add under a drifted asker or date groups — the archive's own stamps are inconsistent, "asked by plan 2026-10-12" beside "asked by the plan role 2026-10-19", and fold identically) — and nothing else: no repair pass (the merge-lock family's pairs are the two backlog archives; a replayed question reddens the gate and the author fixes it, the scan-first rhythm the bugs corner keeps), no write-door edit (questions have no door), no POLICY_SCANS entry beyond the one registration, no docs/cli.md or README row (no command or flag changes), no src/merge/merge-questions.ts edit (the event's position record is the harm's evidence, not a contract to change), no staging edit (staging's duplicatePlanFinding reads PLANS.md only — the write-door entry's own measurement), and no src/backlog/backlog-write.ts edit (the waiting entry's file) — independent of the one waiting entry (the write-door entry takes src/backlog/backlog-write.ts and test/backlog-write-checks.test.ts only, edits no docs and no src/backlog/backlog-structure.ts; this entry takes src/backlog/backlog-structure.ts, test/live-questions-duplicates.test.ts (new), test/backlog-structure.test.ts, test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md's INV-DB1 parenthetical — no shared file), re-read `duplicateSectionEntries`, `duplicateOpenBugEntries`, INV-DB1's current parenthetical and the live-bug-duplicates pins at implementation time because main moves during a filing day (planned 2026-12-20 by the plan role; standalone — no sibling series; touches src/backlog/backlog-structure.ts test/live-questions-duplicates.test.ts test/backlog-structure.test.ts test/affected-tests.ts test/affected-tests.test.ts docs/invariants.md)

- Given a tree whose QUESTIONS.md `## Open` holds two `### ` questions whose titles fold to one entryKey under different asked-by stamps, the registered scan fails with one policy-offender line under POLICY_TITLE "no two `## Open` questions share one entry key or series part label" naming QUESTIONS.md, `## Open`, the shared key and both copies' heading texts — the sentence shape the live-bug-duplicates scan keeps — and the same tree passes with one copy removed. Pinned at test/live-questions-duplicates.test.ts, mirroring the bug scan's pins: "two ## Open questions sharing one stamp-removed title fire, naming the file, the section, the shared key and both copies' heading texts", the part-label twin under different titles, "distinct ## Open questions fire nothing", the fenced-block quotation pass, "an entry under ## Answered sharing the open entry's key fires nothing", the empty-`## Open` pass and "the scan's groups are duplicateOpenQuestions' groups exactly".
- The scan is green on the tree it joins: QUESTIONS.md `## Open` holds `_None yet._` at the re-sync tip, the live assertion reads the file through repoRoot/fileUnder and passes with no edit to QUESTIONS.md, and each offender's file and section names distinguish its line from the two backlog scans'.
- The finder's unit pins at test/backlog-structure.test.ts group a stamp-drifted pair and a part-label pair and leave distinct questions and fenced quotations ungrouped, mirroring `duplicateOpenBugEntries`'s pins; the new export has a user outside its file (the scan test imports it), so the exports gate passes.
- The registration joins in the same change: POLICY_SCANS (test/affected-tests.ts) holds "test/live-questions-duplicates.test.ts", test/affected-tests.test.ts's scans list names it and its pin passes, and docs/invariants.md's INV-DB1 parenthetical names the questions scan with the entry's three field labels intact and no new Pinned-by (the registration is pinned by the affected-tests cases — the stray-placeholder entry's precedent), the invariants-doc gate green over the edit.
- The real tree passes the backlog structure, stamp and duplicate checks at the change's merge: `## Planned` holds this entry beside the write-door entry with no shared key, and no live heading repeats an archive heading.

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js live-questions-duplicates backlog-structure affected-tests invariants-doc exports` from the built tree, plus the backlog gate files for this filing's PLANS.md edit.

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
