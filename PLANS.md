# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the entry drawer's Cancel and Retire acts — the run-act region's `act === "entry-cancel"` and `act === "entry-retire"` branches' two-click-armed postEntryAction("/api/backlog-cancel", …) and postEntryAction("/api/backlog-retire", …) — to the very handleBacklogCancel and handleBacklogRetire the live server routes POST /api/backlog-cancel and POST /api/backlog-retire to: a new test drives scope.runAct("entry-cancel", "plans:0") and scope.runAct("entry-retire", "plans:1") twice each over a rig whose arm stand-ins record the armed (key, title) and answer armed(key, title) only on a key-and-title match (mirroring confirmSlot's contract, which the boot pins' boolean stand-in cannot exercise) and whose postAction stand-in records the ask and answers the served document, deep-equaling the first click's recorded ask against nothing (arming posts nothing) and the second click's against { path: "/api/backlog-cancel", body: { kind: "plan", position: 1, title: "p1 (planned 2026-12-16 by plan)" } } — the position the 0-based row +1, the title the row carries with its stamp — feeds each recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a tmpdir root seeded writeBacklogFile, asserts the client's ask produced the move on disk — cancel: PLANS.md losing "### p1" with ## Done gaining no record (cancel keeps none); retire: "### A (planned 2026-12-16 by the plan role)" staying under ## Planned while ## Done carries "### B (planned 2026-12-16 by the plan role, retired <today> by the user)\n\n**Retired <today> by the user**\n\nbody beta" with today = formatDate(new Date()), the same oracle test/gui-endpoints.test.ts's retire pins use — woke no role (queuedTexts empty for feature, bugfix and director), and deep-equals the served 200 documents against the handlers' own shapes — cancel { ok: true, status: "cancelled", file: "PLANS.md", title: "p1 (planned 2026-12-16 by plan)", committed: false } (the tmpdir root is not a repo, so committed false), retire { ok: true, status: "retired", file: "PLANS.md", title: "B", retiredOn: today, committed: false } (the served title the stamp-stripped one) — then answers each served document back into the rig's postAction stand-in and asserts the painted flashes deep-equal "Deleted “p1 (planned 2026-12-16 by plan)” from PLANS.md (no record kept), but NOT committed to main (uncommitted in the checkout)" and "Closed “B (planned 2026-12-16 by the plan role)” without building it — kept in PLANS.md under Done as retired, but NOT committed to main (uncommitted in the checkout)" — the captured title with its stamp in the flash, the real uncommittedTail's tail off the served committed false, never the boot pin's empty-string stub — plus the sibling arms off the same rig shape: a bugs:1 cancel over a seeded BUGS.md ## Open serving { ok: true, status: "cancelled", file: "BUGS.md", … } and painting the BUGS.md wording; a claimed-entry cancel (the workingNote pin's seed — saveRunnerState(root, { ...loadRunnerState(root, "feature-2"), claim: { file: "PLANS.md", key: entryKey("p1"), title: "p1", at: 1, source: "assigned" } }) serving a document whose workingNote matches /tumwater abort --role feature-2/ and painting " — " + the served workingNote verbatim, an unclaimed entry's document carrying no workingNote key; a series-part cancel seeding the two-part series fixture under ## Planned that test/gui-endpoints.test.ts's "handleBacklogCancel adds releasedNote naming the planned part that required the cancelled one" pin seeds — a first part with a sibling entry whose title holds a hold clause naming the first part, both titles restamped today — the first part's cancel serving a releasedNote matching /plan #1 required it/ and naming the sibling's title, and painting " — " + the served releasedNote; a bugs:0 retire moving "### b1 (found by qa 2026-12-16)" to ## Fixed under the same retired-record shape and painting "Closed “b1 (found by qa 2026-12-16)” without fixing it — kept in BUGS.md under Fixed as retired" + the served tail; a stale-title cancel and a stale-title retire each serving { ok: true, status: "gone" }, leaving the file byte-identical and painting "That entry was already removed or moved — refreshed"; and a title-shift re-arm — click plans:1 arms under the row's title, the rig's lastStatus row changes underneath, the second click re-arms and posts nothing, a third click posts the new title — pinning that each branch hands the freshly resolved title into its armed check, the confirmSlot title-shift contract a shifted list must not fire the confirm on whatever entry now sits at the position — and firing disarms: after the cancel posts, the next click on the same position only re-arms — so a one-sided shape change reddens this file instead of silently degrading the entry drawer's two destructive acts (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's entry-drawer POST surface: the landed config-write, composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries joined their controls, the enable-disable and notes/lessons entries and the card-actions, restart, reclaim, model-check and abort-all entries (merged 2026-12-16) joined theirs, the landed drawer-entry entry (test/gui-client-drawer-entry-payload.test.ts) joined the entry drawer's GET viewer and scoped the six drawer POST flows out as future candidates, the in-flight Save entry (test/gui-client-backlog-edit-payload.test.ts) joins entry-edit-save and the pending entry-actions trio entry (test/gui-client-entry-actions-payload.test.ts) joins the release/top/bottom trio — but the drawer's armed cancel and retire pair, the two acts that delete an entry with no record and close one as retired, have no such join: no test feeds a recorded client ask into handleBacklogCancel or handleBacklogRetire or reads either flash off a served document, so a one-sided shape change degrades the pair with every suite green; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-boot.test.ts's "entry-cancel arms on the first click and posts the cancel on the second", "entry-retire arms on the first click and posts the retire on the second", "entry-retire posts kind: bug for the Bugs tab and toasts the not-fixed close" and "entry-retire toasts a retired plan and the gone refusal, closing the drawer" pins, which drive scope.runAct over arm stand-ins that ignore the title argument, record asks or answer hand-built reply literals with an empty-string uncommittedTail stub, and never invoke the handler; the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleBacklogCancel removes the entry, answers gone for a stale title, 400s bad input, wakes nobody", "handleBacklogCancel adds workingNote only when a role holds the entry's claim", "handleBacklogCancel adds releasedNote naming the planned part that required the cancelled one", "handleBacklogRetire retires the middle plan, keeps every other byte, answers gone for stale/out-of-range, 400s bad input, and wakes nobody" and "handleBacklogRetire retires a title-matched bug to ## Fixed and refuses stale/out-of-range with gone" pins over tmpdir seeds, which post hand-built bodies and deep-equal the served document against their own seeds without reading a flash off the client's own ask; test/docs-cli-steer-backlog-drawer.test.ts records the ["/api/backlog-cancel", …] and ["/api/backlog-retire", …] asks over a drawer stand-in for the docs measurement, never into the handler; and no test feeds a recorded client ask into either handler or reads either flash off a served document — so renaming "/api/backlog-cancel" or "/api/backlog-retire" in the branches' postEntryAction calls leaves the recorded asks and the route table (src/gui/gui-routes.ts's "POST /api/backlog-cancel" and "POST /api/backlog-retire") disagreeing with every suite green; renaming `kind`, `position` or `title` in postEntryAction's body build or in the handlers' checkedEntryTarget reads posts a body the handler reads differently with every suite green; renaming `status`, `file`, `title`, `committed`, `workingNote`, `releasedNote` or `retiredOn` in either handler's sendJson degrades the flash with every suite green — the boot pins answer hand-built literals that move with the rename and the live pins read the served document's own fields; dropping the title argument from the branches' entryCancelArmed(arg, title)/entryRetireArmed(arg, title) checks makes a shifted list fire the confirm on whatever entry now sits at the position, and every boot pin stays green because their stand-ins ignore the title; a PLANS-DONE grep for "backlog-cancel" and "backlog-retire" finds only the build entries that created the routes and their workingNote/releasedNote notes and the docs-steer-backlog-drawer docs pin — no seam join; a grep for "entry-cancel" and "entry-retire" finds the same build entries and the boot wording pins this entry joins — no cancel/retire payload test file exists (the test/ payload-file listing finds none); the 400 guards (checkedEntryTarget's kind/position/title checks — pinned in gui-endpoints over hand-built bodies), postAction's throw arm (apiFetch's non-2xx flashError path), confirmSlot's 5-second timeout disarm (the timer path), the drawer's button markup and refreshEntry repaint (src/ui/gui/gui-client-drawer-entry.ts), the CLI `tumwater plan|bug --cancel|--retire` pins, the docs-steer-backlog-drawer docs measurement and the answer-record act (which commits QUESTIONS.md and wakes the asker — heavier) stay pinned in isolation and out of scope; independent of the in-flight Save entry (test/gui-client-backlog-edit-payload.test.ts) and of the pending entry-actions trio entry (test/gui-client-entry-actions-payload.test.ts) — this entry creates test/gui-client-entry-cancel-retire-payload.test.ts and edits no existing file, and no src behavior changes; after this entry, the in-flight Save entry and the pending trio entry merge, every one of the six drawer POST flows the drawer-entry entry scoped out has a seam join; anchors verified at main ea1fdba5 — the run-act region's entry-cancel and entry-retire branches in src/ui/gui/gui-client-run-act.ts (between // run-act:start and // run-act:end): each resolves target = entryTarget(arg) (returning on null), reads { file, title }, checks entryCancelArmed(arg, title)/entryRetireArmed(arg, title) and arms via armEntryCancel(arg, title)/armEntryRetire(arg, title) then returns on the first click, and on the second click disarms (disarmEntryCancel/disarmEntryRetire) and posts via postEntryAction("/api/backlog-cancel"|"/api/backlog-retire", target, done); postEntryAction posts { kind: kindOf(target.file), position: target.index + 1, title: target.title }; the cancel callback closes the drawer and words d.status === "cancelled" as "Deleted “" + splitTitle(title).title + "” from " + entryFile(file) + " (no record kept)" + uncommittedTail(d) + (d.workingNote ? " — " + d.workingNote : "") + (d.releasedNote ? " — " + d.releasedNote : ""), else "That entry was already removed or moved — refreshed"; the retire callback words d.status === "retired" as "Closed “" + splitTitle(title).title + "” without " + (kindOf(file) === "bug" ? "fixing it — kept in " + entryFile(file) + " under Fixed" : "building it — kept in " + entryFile(file) + " under Done") + " as retired" + uncommittedTail(d), else the same gone toast; kindOf, entryFile, entryTarget, postEntryAction and the gone toast are in-region helpers (the cancel branch's fallback literal; the release/top/bottom branches share an ENTRY_GONE_TOAST constant with the same text); handleBacklogCancel (readPostBody → checkedEntryTarget → allLiveClaims → tryCancelEntry → cancelledClaimNote + releasedPartsNote(plansReleasedBy(…)) → commitOperatorBacklogEdit → sendJson 200 { ok: true, status: "cancelled", file, title, committed, workingNote?, releasedNote? } / okGone) and handleBacklogRetire (→ tryRetireBug/tryRetirePlan → commit → sendJson 200 { ok: true, status: "retired", file, title, retiredOn, committed } / okGone) in src/gui/gui-backlog-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/backlog-cancel" and "POST /api/backlog-retire" in src/gui/gui-routes.ts; the arming helpers entryCancel/entryRetire = confirmSlot(refreshEntry) with armed(id, title) matching only when the recorded title matches (src/ui/gui/gui-client-drawer-entry.ts over confirmSlot in src/ui/gui/gui-client-roles.ts); cancelledClaimNote (src/backlog/backlog-eligibility.ts — "<role> is still working on it — its run goes on; `tumwater abort --role <runner>` stops it"), plansReleasedBy/releasedPartsNote (src/backlog/backlog-parts.ts — "plan #<n> required it and no longer waits on it: <titles> — cancel what cannot stand alone with `tumwater plan --cancel <n>`") and entryKey (src/backlog/backlog-parts.ts); the retired-record disk shape pinned by test/gui-endpoints.test.ts's retire pins with today = formatDate(new Date()) (src/text/datetime.ts); the rig pattern of test/gui-client-boot.test.ts's entry-cancel/entry-retire pins (clientScope(["run-act"], ["runAct"], stands over lastStatus rows, arm/disarm, closeDrawer, postAction, splitTitle and uncommittedTail injection); the postAction record-and-answer shape of test/gui-client-backlog-file-payload.test.ts (records { path, body }, answers from the served map while calling the client's done callback into the showFlash recorder); the real uncommittedTail extraction from GUI_CLIENT_BOOT_JS (src/ui/gui/gui-client-boot.ts) — /^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m — the sibling entries evaluate into a function and inject it, keeping the tail the boot region's own; splitTitle injected as the identity stand-in (t) => ({ title: t }) both boot pins use — the served titles carry stamps or bare titles as pinned above; the claimed-entry seed of test/gui-endpoints.test.ts's workingNote pin (saveRunnerState/loadRunnerState from src/runner/runner-state.ts and src/runner/runner-state-load.ts); tmpdir/writeBacklogFile's { heading, body } section seed (test/fixtures/repo-fixtures.ts); fakeReq/captureJson (test/fakes/fake-res.ts); queuedTexts (test/helpers/queued-prompts.ts); clientRegion (test/helpers/gui-client-scope.ts); and the served-document oracle the seeds give — the gui-endpoints pins' own shapes and the disk oracles above — values a seed wrote, a served document's own field, or contract wording the client or handler spells out, never recomputed through the code under test)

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
