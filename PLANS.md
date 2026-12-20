# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Add a fourth in-lock merge repair that drops a live backlog heading the archive already holds as finished, so a stale-base replay of finished work never lands: the three repair passes' had-before rule counts a key against main's `## Planned` (or the archive's own copies), so an entry main moved into PLANS-DONE.md between the branch base and the merge counts zero and the replay reads as new work — measured, surplusOverMain returns an empty surplus for exactly that pair while the same input fires when main still holds the key — and the replay lands as the 786c49b2 shape: a stray in the claim queue that a feature instance claimed mid-run and began rebuilding landed work, reddening test/live-archive-duplicates.test.ts only after main moves — duplicatePlanFinding's archive arm refuses the shape at staging and the scan guards after the fact, but both are blind to the concurrent-merge race the scan's own record documents (design-doc-headers, 2026-12-14: landed beside its done record and sat as the first claim-queue entry) — this pass closes the family's last corner: a fourth repair under the merge lock, between `rebaseOntoMain` and the fast-forward, pairing each live section against its archive exactly as the scan does — PLANS.md `## Planned` against PLANS-DONE.md `## Done` under FINISHED_PLAN_RE, BUGS.md `## Open` against BUGS-FIXED.md `## Fixed` under FIXED_DATE_RE — dropping the live blocks whose finishedKey a non-retired archive record holds and the landing diff shows as added, so main's own copies are never touched and a genuinely new entry is never dropped (planned 2026-12-20 by the plan role; standalone — no sibling series; creates src/merge/merge-readded-finished.ts — `dropReaddedFinishedCopies(wt, mainTip)` plus the pure seam `repairReaddedFinishedCopies(liveText, archiveText, dateRe, added)` in the shape `repairReaddedPlannedCopies` uses, reusing the family's shared steps — `repairFromMergeDiff` and `removeBlocks` in merge-repair.ts, `addedLineRanges` in merge-readded-archives.ts — and the scan's identity helpers with no new identity: `finishedKey` in stage-backlog-checks.ts, FINISHED_PLAN_RE / FIXED_DATE_RE / isRetiredTitle in backlog.ts, `parseEntryDetails` in backlog-md.ts and `actionableEntryRanges` in backlog-index-data.ts, so the match is the archive arm's finished identity exactly and no part-key space joins — editing src/merge/merge-to-main.ts — the call site after `dropReaddedPlannedCopies` in the lock's repair section, the comment mirroring the three above it — editing src/merge/merge-repair.ts — `repairFromMergeDiff`'s doc comment names the four call sites, correcting the two names it lists to the current exports the way a6b51f6c corrected a stale count — creating test/merge-readded-finished.test.ts — the pure-seam pins in the shape test/merge-readded-planned.test.ts uses — editing test/merge-to-main.test.ts — the stale-base integration pins mirroring the archive repair's — editing docs/invariants.md — a new `## ` section at the file's end taking the next free INV prefix, the three-field shape test/invariants-doc.test.ts gates, Pinned-by quoting the new tests' titles verbatim — and nothing else: no POLICY_SCANS registration because no new scan joins and the scan stays the backstop, the staging findings stay untouched (they refuse the shape at staging time; this pass catches what a race lets through), and no edit to src/backlog, src/stage or the scan tests — independent of the stripEntryStamp stamp fix merged during this run's filing (7f29f5fc0 — src/backlog/backlog-md.ts, test/backlog-structure.test.ts, test/live-planned-duplicates.test.ts), sharing no file with it and no dependency: both read the archive's finished identity through the same helpers, so the landed nesting-aware stamp fix sharpens this pass's exactness with no coordination — a single merge-behavior change with no step depending on it, so it merges under the build that predates it and the first merge that exercises the pass is a later one — re-read surplusOverMain, the lock's repair section, the scan's pairing and the three registration-adjacent doc comments at implementation time because main moves during a filing day)
- A stale-based change whose rebased PLANS.md holds a `## Planned` heading whose finishedKey matches a non-retired `## Done` record in main's tip PLANS-DONE.md, the heading's lines among the landing diff's added ranges: main fast-forwards to a tree whose `## Planned` holds no such heading and whose PLANS-DONE.md record is intact — the stray never enters the claim queue and the scan has nothing to find. Pinned in test/merge-to-main.test.ts.
- The BUGS pair fires symmetrically: a re-filed bug under `## Open` whose finishedKey matches a non-retired `## Fixed` record in main's tip BUGS-FIXED.md drops the same way at merge. Pinned in test/merge-to-main.test.ts.
- A live heading whose only archive twin carries a retired stamp stays — a re-plan of retired work is a reconsideration, the rule duplicatePlanFinding's archive arm and the scan apply — and a replay under a drifted done date still matches and drops, because finishedKey strips the completion stamp (the 786c49b2 stamp-drift variant). Both pinned in test/merge-readded-finished.test.ts.
- A heading the archive never held is new work and merges intact, and a live heading the landing diff does not show as added stays for the main watch — this pass repairs only what the change's own diff pastes — both pinned in test/merge-readded-finished.test.ts.
- A symlinked live queue file reads as absent (INV-G3, the guard both existing repairs use), an archive missing from main's tip fires nothing, and a repair that cannot complete restores the tree and lets the merge proceed as before — the scan backstops a landed stray — mirroring INV-DJ1's failure guarantee. Pinned in test/merge-readded-finished.test.ts.
- docs/invariants.md gains the new section and INV in the gated three-field shape and test/invariants-doc.test.ts passes against it, and the real tree passes both duplicate scans at the change's merge: `## Planned` holds this entry only and `## Open` is empty, so both live-vs-archive pairs are green on the tree it joins.

### Colour the dashboard's three patch views — the salvage card's View slot, the drawer's committed-change and dirty-tree diffs, the History detail's pinned-run patch — with palette line classes, so an operator reads a kept patch, a role's unmerged change and a run's patch as a diff instead of plain monospace text: the landed salvage-View dashboard entry recorded the gap verbatim under **Not covered (follow-ups)** — "The View slot is plain monospace text, not a syntax- or diff-coloured rendering" (verified at PLANS-DONE.md at main 88a1073b; its search half has since landed as the card's ?q= filter and search box, so the colouring is that entry's one remaining line) — and the same plain shape serves at the drawer's `diffPre` (src/ui/gui/gui-client-drawer.ts — the committed-change and dirty-tree arms, its one helper whose comment records the former copy-paste into both) and the History detail's `histPatchHtml` (src/ui/gui/gui-client-history-detail.ts), every site escaping the text into a `<pre class='mono …'>` with no line classification — the fix is one helper in the client bundle's format region (src/ui/gui/gui-client.ts's FORMAT_JS, the home of `plural`/`fmtAgo`/`detailBodyHtml`/`clientErrorMessage`; the whole client is one joined scope — `GUI_CLIENT_JS` joins CORE_JS, FORMAT_JS and the drawer, settings-cards and history-detail regions in that order, and every call site runs after the bundle evaluates, so a const arrow there resolves at all three) that takes a patch text, splits it into lines, escapes each with the existing `esc`, and wraps a leading-`+` line (not `+++`) in a span the stylesheet colours with the palette's `--green`, a leading-`-` line (not `---`) with `--red`, a leading-`@@` line with `--text-3`, leaving context lines, `+++`/`---` file headers and `\ No newline` lines plain; the three call sites swap their inner `esc` for the helper and keep their own pre classes, and the new `.diff-add`/`.diff-del`/`.diff-hunk` rules read the same palette variables the `.t-green`/`.t-red` token classes already read, so both palettes colour the lines with no new colour definitions — and nothing else: the transcript and diffstat pres stay plain (neither is a diff), no new region and no server or route change, no docs/cli.md or README row (no command or flag changes), and no docs/invariants.md edit (the guarantee is the client's own rendering and the tests pin it; no cross-file contract joins) — the two pins that assert a site's plain shape are updated to the coloured shape in the same change: verified at main 88a1073b, test/gui-client-history-run-payload.test.ts's `"<pre class='mono hist-detail-patch'>" + esc(patched.patch ?? "") + "</pre>"` assertion and test/gui-client-history.test.ts's `/hist-detail-patch'>\+a &lt; b/` match, while test/gui-client-drawer-payload.test.ts's diffPre pin and test/gui-client-settings.test.ts's renderSalvage/salvageViewClick pins are read the same way at implementation time and gain the coloured arm where they assert the plain contiguous shape — independent of both waiting entries: the fourth-pass repair takes src/merge/merge-readded-finished.ts, src/merge/merge-to-main.ts, src/merge/merge-repair.ts, docs/invariants.md's end-of-file append and test/merge-*.test.ts, the land-arm entry takes src/operator/operator-land.ts, test/operator-land.test.ts, docs/invariants.md's mid-file hunks, docs/steering.md and docs/cli.md, and this entry takes the five src/ui/gui files and its four test files only, sharing no file with either — re-read the three call sites, the format region's neighbours and the four test pins at implementation time because main moves during a filing day (planned 2026-12-20 by the plan role; standalone — no sibling series; touches src/ui/gui/gui-client.ts src/ui/gui/gui-client-drawer.ts src/ui/gui/gui-client-settings-cards.ts src/ui/gui/gui-client-history-detail.ts src/ui/gui/gui-styles.ts test/gui-client-settings.test.ts test/gui-client-drawer-payload.test.ts test/gui-client-history-run-payload.test.ts test/gui-client-history.test.ts)

- Given a patch body holding `+++ b/src/x.ts`, `@@ -1 +1,2 @@`, `+added line`, `-removed line` and a context line, each of the three views renders it the same way — the salvage card's open View slot, the drawer's committed-change and dirty-tree diff, the History detail's open patch: the `+` line inside a span the stylesheet colours with the palette green, the `-` line with the palette red, the `@@` line with the muted text colour, the context and file-header lines unclassed, and every line's text escaped exactly as the plain shape escapes it today. Pinned at each surface's test file: test/gui-client-settings.test.ts, test/gui-client-drawer-payload.test.ts, test/gui-client-history-run-payload.test.ts.
- A patch body with no diff markers renders with no span wrapping — the pre's content is the escaped text as today — and the error, loading and empty arms around the three views are untouched.
- The new stylesheet rules carry no literal colour: they read the palette variables the `.t-green`/`.t-red` token classes already read, so the dark palette (the prefers-color-scheme dark block and the explicit data-theme one) colours the lines with the same rules.
- The helper is defined once in the format region and the three sites call it — the drawer's diffPre keeps its trailing-newline trim and its own pre class, and no second copy of the classification enters the bundle (the drawer's own comment records the former copy-paste; this change must not recreate it).
- The two plain-shape pins named in the entry's heading are updated to the coloured shape in the same change, and the drawer's and salvage card's pins gain the coloured arm where they assert the plain contiguous shape; the whole-list position contract (a filtered row keeps the number `--show`, `--apply` and `--drop` address), the View/Apply/Drop two-click arms, the salvage-grep filter and its "Showing N of M" span, and the two-click confirm slots all pass unedited.
- The real tree passes the backlog structure, stamp and duplicate checks at the change's merge: `## Planned` holds this entry beside the two waiting merge-repair entries with no shared key, `## Open` is empty, and no live heading repeats an archive heading.

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js gui-client-settings gui-client-drawer-payload gui-client-history-run-payload gui-client-history` from the built tree, plus the backlog gate files for this filing's PLANS.md edit.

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
