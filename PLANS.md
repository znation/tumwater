# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Join the boot blob's rerender replay — GUI_CLIENT_BOOT_JS's `function rerender()` statement (the `if (!lastStatus) return;` guard, the Team and Pending view dispatch arms, and the `drawer && drawer.kind === "role"` replay arm) — to the repaints they drive: a new test extracts the statement from the boot blob the way test/gui-client-boot-refresh.test.ts extracts the refresh statement, rebuilds it in a new Function scope that declares the blob's three state lets (lastStatus and activeView from the shared block, drawer from the drawer region) and injects the four renderer recorders, and fires rerender over seeded states — pinning the no-data no-op, the per-view dispatch, the role-drawer replay behind its kind guard, and the drawer arm's independence from the active view (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, rerender half: the waiting boot-tail entry's out-of-scope list names "rerender()'s lastStatus replay and onNewEvents's throttled refetches" future candidates and this entry takes the rerender half, leaving onNewEvents's throttled refetches; the landed refresh entry pinned the refresh statement's frame paint but scoped rerender out, and no test fires rerender's body — eight test files name rerender and every one passes a stand-in or defines its own helper: `{ rerender: () => {} }` in test/gui-client-roles.test.ts and the five payload/control rigs, a call recorder in test/gui-client.test.ts, and test/paseo-plugin-client-cards.test.ts's own local rerender(data) helper for the plugin client — so inverting the !lastStatus guard paints over a dead frame, dropping a dispatch arm leaves a view stale after a roles interaction, and breaking the drawer's kind guard repaints the role drawer over an entry or prompt drawer, with every suite green)

**Goal.** rerender() is the dashboard's replay repaint: the roles surface holds it as its repaint callback — src/ui/gui/gui-client-roles.ts hands it to the three confirmSlot factories (abort, abort-all, disable) and calls it directly when pause-for/wake-in opens the role chooser and when the roles grep input changes the filter — while every other repaint path goes through refresh()'s own render dispatch. Its contract is small: replay the last good frame (lastStatus) into whichever view is active and, when a role drawer is open, into that drawer — and never refetch. No test fires it: the roles and payload rigs stub it, the refresh seam test extracts refresh alone, and the four renderers are pinned one by one with hand-built literals. So an inverted !lastStatus guard calls the renderers with null before the boot's first frame lands, a dropped pending dispatch arm leaves the Pending view stale after a roles interaction, and a broken drawer kind guard repaints the role drawer over an entry or prompt drawer — with every suite green. This entry creates one test that extracts rerender from the served blob and fires it over seeded states.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-rerender.test.ts. The rig follows the refresh seam's extraction pattern (test/gui-client-boot-refresh.test.ts lifts one statement out of GUI_CLIENT_BOOT_JS into a new Function scope): extract the function with the regex `/function rerender\(\) \{[\s\S]*?\n  \}/` — the opener `function rerender()` occurs exactly once in the blob and the body holds no nested two-space close, so the non-greedy match lands on the statement's own close (verified against the built blob: the match is exactly the seven-line function, 315 characters, carrying all seven of the statement's free names) — and assert the match is non-empty before building, so a rename or deletion that loses the anchor reddens the rig the way the refresh rig's assert does. The statement's free names are the blob's three state lets — lastStatus and activeView (src/ui/gui/gui-client.ts's shared block), drawer (src/ui/gui/gui-client-drawer.ts) — declared in the new Function scope as lets above the extracted body (the refresh rig's pattern: a new Function parameter re-binds on every call and could not carry state across fires), and the four renderers it calls — renderTeam (src/ui/gui/gui-client-team.ts), renderPendingQueue (src/ui/gui/gui-client-pending.ts), renderPendingReviews (src/ui/gui/gui-client-pending-table.ts), renderRoleDrawer (src/ui/gui/gui-client-drawer.ts) — as parameters, each a recorder pushing its name and the status object it received. rerender holds no await and the recorders return undefined, so firing completes synchronously; the rig injects no fetch stand-in, because rerender replays the last good frame and the test asserts each renderer receives the seeded object by identity.

**Arms (five).**
1. **No data, no paint.** With lastStatus null — the page's state before the boot's first frame lands — firing rerender records zero renderer calls: the `if (!lastStatus) return;` guard holds.
2. **The Team view replays into renderTeam alone.** With lastStatus seeded to a marker object and activeView "team", firing records exactly [["renderTeam", marker]] — renderPendingQueue, renderPendingReviews and renderRoleDrawer stay silent.
3. **The Pending view replays into both pending renderers.** With activeView "pending", firing records renderPendingQueue and renderPendingReviews, each receiving the seeded marker, and neither renderTeam nor renderRoleDrawer — the two pending panels repaint together.
4. **An open role drawer replays into renderRoleDrawer.** With drawer { kind: "role", role: "feature" } and activeView "team", firing records renderRoleDrawer with the seeded marker in addition to renderTeam — the roles interactions' repaint reaches the open drawer.
5. **The drawer arm is gated on kind and independent of the view.** With drawer null, or { kind: "entry", file: "PLANS.md", index: 1 } or { kind: "prompt", role: "feature", file: "PLANS.md" }, renderRoleDrawer stays silent; with activeView "history" and a role drawer open, renderRoleDrawer still records — the drawer arm replays whatever the active view is.

**Files touched.** A new test/gui-client-boot-rerender.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** All five arms, each an observable outcome: the rig's call log deep-equals what each arm states — zero calls with no lastStatus; [["renderTeam", marker]] on the Team view; the two pending renderers each holding the marker on the Pending view; renderRoleDrawer joining renderTeam on an open role drawer; and renderRoleDrawer silent behind a null, entry or prompt drawer while the history view still replays into it. Each renderer's recorded status is the seeded object by identity, so a replay that copied or refetched fails. A one-sided change reddens this file: deleting the !lastStatus guard or inverting it fails arm 1 (the renderers record with null); dropping either pending dispatch arm fails arm 3's pair; dropping the drawer arm fails arm 4; inverting the drawer kind guard fails arm 5 (an entry drawer would repaint the role drawer); renaming `function rerender()` loses the extraction anchor and fails the non-empty assert; renaming a call inside the body fails the fired arm (the scope throws on the unbound name). The four renderers' own behavior stays pinned where it is pinned today, so this file pins only the replay's seam — which renderer receives the last good frame under which view and drawer state.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the refresh statement's frame paint, build record and render-throw log (the landed refresh entry's firing seam, test/gui-client-boot-refresh.test.ts), onNewEvents's throttled refetches — refreshToday(false), fetchHistory(true), fetchReport(true), loadRoleRuns(false) (the same out-of-scope list's other half, the team surface, unpinned by name today), the blob's five boot-tail calls (the waiting boot-tail entry's surface), the four renderers' own markup and filtering (their own pins and builders), the roles region's own callers of rerender (test/gui-client-roles.test.ts drives the factory with a stand-in), and the blob's remaining document delegates — those stay; this file joins a firing seam beneath them.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the waiting boot-tail entry (test/gui-client-boot-tail.test.ts — the blob's five terminal calls, a different statement) and of the landed refresh and keydown features (test/gui-client-boot-refresh.test.ts, test/gui-client-boot-keydown.test.ts — different statements of the same blob): different statements, different test files, no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "rerender" at main's tip finds ten matching lines and classifies every one: the landed refresh entry's Out-of-scope line and Anchors line (naming rerender()'s lastStatus replay a future candidate and rerender a poll-region anchor — the gap this entry fills, not a pin), three payload entries' headings (abort-all, enable/disable and wake — their rigs' injection sets list rerender as a stand-in), the Roles-search build entry's instruction (its built code calls rerender()), three TUI build entries for the removed TUI's own inkApp.rerender, and one confirmSlot build instruction — none fires the blob's statement; a grep for "lastStatus replay" finds only the refresh entry's out-of-scope line and "boot-rerender" finds nothing. The test/ listing finds no gui-client-boot-rerender file.

**Anchors verified at main 5279800f5.** The statement in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — `function rerender()` occurs exactly once in the 13487-character blob, in the "// ---- the poll ----" region between the themetoggle listener and lastEventKey/onNewEvents, outside the blob's only marked region (view-routing:start/end); the extraction regex's match verified by simulation against the built blob (the seven-line function, its own two-space close); the three state lets — lastStatus and activeView in src/ui/gui/gui-client.ts's shared block, drawer in src/ui/gui/gui-client-drawer.ts; the four renderers and their homes (src/ui/gui/gui-client-team.ts, gui-client-pending.ts, gui-client-pending-table.ts, gui-client-drawer.ts); the roles surface's callers — confirmSlot(rerender) for the abort, abort-all and disable slots, the roleChooser pause-for/wake-in path and the rolesgrep input handler in src/ui/gui/gui-client-roles.ts; the stand-in passes in the eight test files naming rerender; and the refresh rig's extraction and new Function patterns (test/gui-client-boot-refresh.test.ts), whose arm expectations this entry's rig was simulated against before planning.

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

## Done
