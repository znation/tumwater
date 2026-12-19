# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Pending card's unfired control wiring — the $("pendingrefresh") click listener, the $("pendingreviewgrep") input listener and its load-time seed line, and the $("pendingreviews") click delegation's [data-reviewview] arm in src/ui/gui/gui-client-pending.ts's buildPendingView — to the refetch, route-and-remember and row-open contracts they implement: a new test reuses the writes-payload rig's Function scope over the whole GUI_CLIENT_PENDING_JS with a per-element listener-capturing $, a recording store, a URL-dispatching getJson recorder and a keyed recall stand-in, then fires each surface — asserting the Refresh button's two roster asks and the roster card's repaint off the served document, the remembered-text seed's paint into the box, the Search box's trimmed-value route and the /api/reviews-match ask it draws (and the empty-text no-ask), and the View arm's /api/post-review-show ask, its return stopping the delegation before the requeue check, and the row's Hide paint with the served detail text (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Pending-card control surface: the landed writes-payload entry fires the $("pendingreviews") click delegation but its rig's closest always answers "[data-reviewview]": null, so the View arm never fires; the landed picker-change entry fires the three cards' change listeners and the overlaps card's click but never a pendingrefresh or pendingreviewgrep listener; and a test/ grep for pendingrefresh and pendingreviewgrep finds only the three rigs' pre-created element lists — test/gui-client-diff-payload.test.ts, test/gui-client-pending-picker-change.test.ts, test/gui-client-pending-review-writes-payload.test.ts — never a fire, while test/gui-client-pending.test.ts pins setPendingReviewGrep and reviewViewClick by direct scope calls — so dropping the Refresh listener, the Search box's listener or seed line, retyping either event, or dropping the View arm's selector, attribute read or `if (v) return` ships green while the Refresh button, the search box or the review rows' View buttons deaden; this entry's test file is new (test/gui-client-pending-controls.test.ts), edits no src and no existing test file, and shares no file with the Backlog card's sibling entries — backlog-prompt-arms (in flight at planning time; merged mid-run as a00abbe2, its new test/gui-client-backlog-prompt-arms.test.ts) and backlog-controls (in flight) — or with the landed pending, picker-change, writes-payload, review-payload and diff-payload tests))

**Goal.** buildPendingView registers seven listeners across the Pending view's four cards, and the landed pins cover all but the control surfaces: the reviews card's click delegation's requeue and accept arms (the landed writes-payload entry — its rig's closest always answers "[data-reviewview]": null), the three cards' change listeners (the landed picker-change entry), and the cards' read paths (test/gui-client-pending.test.ts and the landed diff-payload and review-payload entries). What stays unfired is the Pending view's own controls: the $("pendingrefresh") Refresh button's click listener (`() => fetchPending()` — the refetch of both roster reads), the $("pendingreviewgrep") Search box's input listener (`setPendingReviewGrep(ev.target.value)`) with its load-time seed line (`$("pendingreviewgrep").value = pendingReviewGrep;` off the blob-top `recall("pending-review-grep")` read), and the $("pendingreviews") click delegation's first arm (`clickClosest(e, "[data-reviewview]")` → `reviewViewClick(v.getAttribute("data-reviewview"))` — every review row's View button). The setter bodies (setPendingReviewGrep, fetchPendingReviewMatch) and reviewViewClick's state machine are pinned by direct calls; the wiring that routes a click or a keystroke into them is not. Drop any of the four surfaces — or retype its event, misread its target field, or drop the View arm's `if (v) return` — and every suite stays green while the Refresh button, the search box or the review rows' View buttons deaden.

**Approach.** One new test file, no src edit: test/gui-client-pending-controls.test.ts reuses test/gui-client-pending-review-writes-payload.test.ts's writesRig chain — ESC_LINE plus the format, labels, err-message and pending-table regions and the whole GUI_CLIENT_PENDING_JS in one new Function scope — with five adjustments: (1) store is a recording stand-in in place of noopStore, collecting the stored key/value pairs; (2) recall is keyed — it answers the remembered grep for the "pending-review-grep" key — so the rig factory takes the remembered text and the file builds a rig with none and one with "hold me"; (3) getJson dispatches on the URL and records each ask — "/api/diff" to a served roster document (a seeded role row carrying the branch text feat-x), "/api/diff?overlaps=1" to {}, "/api/reviews-match?grep=…" to a served { indexes: [] } match document, "/api/post-review-show?sha=…" to a served { text } detail document; (4) clickClosest keeps the writes rig's ev.closest shape, and the View fire answers "[data-reviewview]" with a fake button whose getAttribute reads the commit and "[data-requeue]" with an inert button; (5) the rig exposes the per-element listener capture (the writes rig's els[id].listeners records) so each surface's one registered listener is fired directly, and lastStatus is a seeded review-status payload carrying two entries with distinct 40-hex commits (a feature and a docs row) so the reviews card's repaints keep their rows. Setup calls scope.fetchPending() once — the buildOnce stand-in builds the view and registers the listeners exactly once.

**Files touched.** New: test/gui-client-pending-controls.test.ts. No src edit; no existing test file edit.

**Acceptance criteria.** Surfaces, each an observable outcome:

1. **The load-time seed paints the remembered text into the Search box.** With the rig built recalling "hold me" for "pending-review-grep", after setup's fetchPending the box element's value reads "hold me"; with no remembered text it reads "".
2. **The Refresh button refetches both roster reads.** Firing the captured "pendingrefresh" click listener records two further getJson asks — "/api/diff?overlaps=1" then "/api/diff" — and repaints the pendingbody card off the served roster document: the Loading… placeholder is gone and the card carries the seeded role row's branch text feat-x.
3. **The Search box routes its text, trimmed, and asks the match endpoint.** With the remembered-text rig, firing the captured "pendingreviewgrep" input listener at a target whose value is "  lion  " records store("pending-review-grep", "lion") — the setter's trim — and one further getJson ask "/api/reviews-match?grep=lion". Firing at "   " records store("pending-review-grep", "") and no further reviews-match ask — the setter's empty-text guard.
4. **The View arm opens the row, fetches its detail once, and stops the delegation.** Firing the captured "pendingreviews" click listener with closest answering "[data-reviewview]" with a commit button and "[data-requeue]" with an inert button records exactly one ask — "/api/post-review-show?sha=<seeded commit>" — and no /api/post-review-requeue or /api/post-review-accept ask (the arm's `return` keeps the click from consulting the later selectors), and after settling the pendingreviews card paints that row's button as Hide with the served detail text escaped inside the row's `<pre class='mono'>` detail slot.
5. **Each registration sits on its own element and event type.** The rig's capture shows pendingrefresh carries exactly one click listener and pendingreviewgrep exactly one input listener — retyping either (the Refresh button's click to mousedown, say) leaves that capture empty and reddens this file.
6. **The change adds one test file and edits nothing else** (git diff shows the new file alone); the suite runs offline against the fake pi shim as before.

A one-sided change reddens this file: dropping the Refresh listener or its fetchPending() call fails criterion 2's recorded asks; dropping the seed line or the blob-top `recall("pending-review-grep")` read fails criterion 1 (the box keeps its empty value); dropping the Search box's input listener or retyping its input event fails criterion 3's capture and fire; reading the wrong target field fails the stored value; dropping the setter's trim fails criterion 3's "lion" ("  lion  " stored raw); dropping fetchPendingReviewMatch's empty-text guard fails criterion 3's whitespace fire (an ask for the empty needle); dropping the View arm, its "[data-reviewview]" selector or its `getAttribute("data-reviewview")` read fails criterion 4's recorded ask (a dropped arm lets the click fall through to the null-answer checks — no ask; a misread attribute hands reviewViewClick null, whose ask carries sha=null); dropping the arm's `if (v) return` fails criterion 4's no-requeue-ask assert (the inert requeue button answers and posts).

**Out of scope** (pinned elsewhere, or left as it is): the reviews card's change listener's three picker arms — Role, State and the requeue-since date (the landed picker-change entry — stays); the click delegation's requeue and accept arms and the no-match fall-through (the landed writes-payload entry — stays; its rig's "[data-reviewview]": null answer stays); the queue and overlaps cards' listeners (the same entry — stays); setPendingReviewGrep's, fetchPendingReviewMatch's and reviewViewClick's bodies — the trimmed store pair, the empty-text guard, the stale-answer drop, the open/collapse/replace state machine and its error arms (the landed test/gui-client-pending.test.ts direct-call pins and the review-payload entry — stays); the cards' read paths — fetchPending, fetchPendingOverlaps, pendingTableHtml and the served roster document's paint (the landed diff-payload entry — stays); the server half of /api/reviews-match and /api/post-review-show (the landed review-payload and endpoint pins — stays); and the reviews card's row markup and the View/Hide button rules (test/gui-client-pending.test.ts's paint regexes — stays).

**Independence and dedupe.** Standalone — creates test/gui-client-pending-controls.test.ts and edits no src and no existing test file; the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. A grep for "gui-client-pending-controls" and "pending-controls" across PLANS.md, PLANS-DONE.md, test/, src/ and docs/ finds zero lines, so the file name collides with nothing. Greps at main cefc592d, each classified: `pendingrefresh` across test/ finds three lines — the pre-created element lists in the diff-payload, picker-change and writes-payload rigs' factories — no fire; `pendingreviewgrep` across test/ finds the same three lines — no fire — and `setPendingReviewGrep` finds only test/gui-client-pending.test.ts's direct scope calls; `data-reviewview` across test/ finds the paint-side markup regexes in test/gui-client-pending.test.ts and test/gui-client-pending-review-payload.test.ts and the two rigs' "[data-reviewview]": null answers (writes-payload's cardClick, picker-change's requeue-since test) — never a fire of the arm; no other PLANS.md entry names pendingrefresh or pendingreviewgrep (at main cefc592d the section held only the two Backlog-card entries), and PLANS-DONE.md's hits sit in the writes-payload entry's rig description and its out-of-scope list — which names "the row View (reviewViewClick)" a future candidate this entry takes at the wiring level — and in the build entries that added the search box and the View button, which pin their markup and source text, not a firing pin. The Backlog card's sibling entries — backlog-prompt-arms (merged mid-run as a00abbe2) and backlog-controls (in flight) — take the Backlog card's surfaces in test/gui-client-backlog-prompt-arms.test.ts and test/gui-client-backlog-controls.test.ts — a different card, different files — so the cards' surfaces are taken without overlap.

**Anchors verified at main cefc592d.** The four surfaces — src/ui/gui/gui-client-pending.ts's buildPendingView: `$("pendingrefresh").addEventListener("click", () => fetchPending());`; the seed-and-listener pair `$("pendingreviewgrep").value = pendingReviewGrep;` + `$("pendingreviewgrep").addEventListener("input", (ev) => setPendingReviewGrep(ev.target.value));`; and the click delegation's first arm `const v = clickClosest(e, "[data-reviewview]"); if (v) return reviewViewClick(v.getAttribute("data-reviewview"));` before the requeue and accept arms. The blob-top reads — `let pendingReviewGrep = recall("pending-review-grep") || "";` and `const reviewAcceptSlot = confirmSlot(() => renderPendingReviews(lastStatus));` (confirmSlot the roles splice's factory, src/ui/gui/gui-client-roles.ts — a rig stand-in as the writes rig injects). fetchPending — buildPendingView(), fetchPendingOverlaps() (getJson "/api/diff?overlaps=1"), getJson "/api/diff", then renderPending (pendingbody's innerHTML = pendingTableHtml(pendingTeam)), renderPendingQueue(lastStatus) and renderPendingReviews(lastStatus). The pending-table region's bodies — setPendingReviewGrep (trim, store("pending-review-grep"), renderPendingReviews, fetchPendingReviewMatch), fetchPendingReviewMatch's `if (!pendingReviewGrep) { pendingReviewMatch = null; return; }` guard and its "/api/reviews-match?grep=" + encodeURIComponent ask with the stale-needle drop, reviewViewClick's collapse-or-open with "/api/post-review-show?sha=" + encodeURIComponent(commit) and open.body = { text: d.text }, renderPendingReviews' postReviewsHtml paint (the row's `data-reviewview='<commit>'` button at Hide/View and postReviewDetailHtml's null-Loading detail), and postReviewDetailHtml → the format region's detailBodyHtml (`<pre class='mono'>` + esc(body.text)). pendingTableHtml's roles row reads (roleLabel, branch, state, ahead, dirty). The rig shapes — test/gui-client-pending-review-writes-payload.test.ts's writesRig (the chain, standInEl's dataset/innerHTML/value/listeners records, buildOnce, clickClosest over ev.closest, postAction/confirmSlot stand-ins), test/gui-client-pending-picker-change.test.ts's pickerRig (the URL-dispatching getJson), and clientRegion/ESC_LINE/iconStub/errorPanelDiv/noopStore (test/helpers/gui-client-scope.ts).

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
