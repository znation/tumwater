# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the entry drawer's mention act — the run-act region's `act === "mention"` branch's entryTarget(arg) → draftForDirector("About “" + splitTitle(target.title).title + "”: ") call — to the very draft text the drawer's "Ask the director about this" button's `data-arg` feeds through the view-model region's real splitTitle: a new test drives scope.runAct("mention", …) over the boot pins' run-act rig extended with the real view-model region, seeding lastStatus with a stamped and an unstamped title and recording the draft handed to a draftForDirector stand-in, pinning the stamp strip, the curly-quote wording and the stale-index skip (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's entry-drawer act surface: the landed cancel/retire entry (test/gui-client-entry-cancel-retire-payload.test.ts), the landed Release/Move-to-top/Move-to-bottom entry, the landed Save entry (test/gui-client-backlog-edit-payload.test.ts) and the landed answer-record entry (test/gui-client-question-answer-payload.test.ts) each joined a run-act region act to the handler the route table names — but the mention act, the drawer's "Ask the director about this" button, is the family's named holdout: the answer-record entry's out-of-scope list names "the mention act" and the entry-actions trio entry's names "the answer-record and mention actions" as future candidates, and no entry has taken it — the button's paint is pinned in test/gui-client-drawer.test.ts's entrybody pins (data-act='mention' data-arg='plans:1', its absence on the read-only and answered drawers), draftForDirector's own behavior is pinned in isolation in test/gui-client-composer.test.ts ("draftForDirector puts text in the box and leaves the cursor at its end"), the boot pins drive the cancel/retire/edit arms over an identity splitTitle stand-in and never fire mention — the test/ grep for "mention" finds only the drawer paint pins — and no test feeds the act's "file:index" arg through entryTarget's lastStatus lookup and the real splitTitle into the draft wording, so renaming the branch's draftForDirector call, changing the "About “" or "”: " wording or the curly quotes, breaking entryTarget's null guard or entryTitleAt's lastStatus read, or breaking the agreement between the drawer's painted data-arg format and entryRef's parse deadens the button with every suite green)

**Goal.** Close the mention act's seam: the dashboard's entry drawer offers "Ask the director about this" on an open entry (the run-act region's mention branch resolves the button's "file:index" arg against the last polled status and drafts "About “<title>”: " for the director), the halves are each unpinned or pinned in isolation and no test joins them, so a one-sided shape change deadens the act with every suite green. This entry creates one test that drives the act branch over a rig carrying the real splitTitle and records the draft the branch hands draftForDirector.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-drawer-mention.test.ts: clientScope(["run-act", "view-model"], ["runAct"], inject) from test/helpers/gui-client-scope.ts — the boot pins' run-act region chain extended with the view-model region (src/ui/gui/gui-client-model.ts) so the branch calls the real splitTitle, whose ENTRY_STAMP_RE interpolates src/backlog/backlog-md.ts's ENTRY_STAMP_META_SOURCE (`\s*\(((?:planned|reported|found|…)\b[^)]*)\)\s*$`, case-insensitive) into the blob — with the boot pins' identity splitTitle stand-in NOT injected (it would pin the wrong wording: the draft must carry the stamp-stripped title). The inject set: lastStatus (the seeded per-file title lists), draftForDirector (a local recorder pushing the text it receives — the branch's only side effect), and the runActPosts() rig's postAction (test/helpers/gui-run-act-scope.ts) so the zero-POST assertion reads its asks. The two regions' top-level declarations are disjoint at main 0e259478f (run-act: entryRef, entryTitleAt, entryTarget, ENTRY_GONE_TOAST, kindOf, entryFile, pickupRole, postEntryAction, typedNumberValue, runAct; view-model: phaseInfo, STALL, RESULT_TONES, resultInfo, PROBLEM_RESULTS, ROUTINE_BUILD_RESULTS, resultWhy, ROLE_RANK_RULES, roleRank, sortRoles, ROLE_GROUPS, OFFLINE_ALERT, pageAlerts, ALERT_ICONS, NEEDS_YOU, needsYou, ROUTINE_EVENTS, PROBLEM_EVENTS, eventKind, ENTRY_STAMP_RE, splitTitle), so the combined scope builds; each test fires scope.runAct("mention", arg) directly — the family's seam point (the cancel/retire, Save and answer-record entries drive runAct the same way).

**Arms (three).**
1. **Stamped plan title.** lastStatus { plans: ["A", "B (planned 2026-12-16 by plan role)"] }; runAct("mention", "plans:1") — entryRef parses "plans:1" to file "plans", index 1 (Number-coerced), entryTitleAt reads lastStatus.plans[1], splitTitle strips the stamp (the regex's leading \s* lands the match on the space before the parenthesis, so the sliced title is "B" with no trailing space) — the recorded draft deep-equals `About “B”: ` (U+201C and U+201D), recorded exactly once, and the postAction rig's asks stay empty (the act posts nothing).
2. **Unstamped bug title.** lastStatus { bugs: ["C"] }; runAct("mention", "bugs:0") — the splitTitle no-match arm (meta "") through the act: the recorded draft deep-equals `About “C”: `.
3. **Stale index.** runAct("mention", "plans:7") over a two-entry plans list — entryTarget answers null (the boot pins' stale-arm idiom for entry-cancel) and the branch skips: the draft recorder stays empty and the asks stay empty.

**Files touched.** A new test/gui-client-drawer-mention.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The three arms above, each an observable outcome: the recorded draft deep-equals the exact wording off the seeded title — stamp stripped through the real splitTitle for the stamped arm, verbatim for the unstamped arm; the stale-index arm records no draft; the postAction rig records no ask on any arm. A one-sided change reddens this file: renaming draftForDirector in the mention branch or the composer's export leaves the recorder uncalled; changing the "About “/”: " wording or either curly quote changes the recorded draft; removing entryTarget's null guard or entryTitleAt's lastStatus read turns the stale arm into a draft over an undefined title (a thrown TypeError reddens the test); renaming the branch or its entryTarget call leaves runAct unhandled for "mention"; a paint-side data-arg format change reddens test/gui-client-drawer.test.ts's entrybody pin against this entry's "plans:1"/"bugs:0" literals, so the two together pin the painted-arg ↔ parsed-arg agreement.

**Out of scope** (pinned in isolation, future candidates): the button's paint and its read-only/answered absence (test/gui-client-drawer.test.ts's entrybody pins), draftForDirector's own behavior (test/gui-client-composer.test.ts and test/gui-client-composer-payload.test.ts — setTarget("director"), the box value, the cursor at the end, autosize/updateCount/focusComposer), the click → runAct data-act dispatch (the family drives scope.runAct directly), the sibling "answer" act's draft prefill (the run-act region's `act === "answer"` branch's "Answer to the open question “…”: " wording — a PLANS-DONE and test/ grep for "Answer to the open question" finds no pin, a future candidate of its own), the drawer-entry entry's remaining scoped-out flows, and the docs measurements.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the in-flight Post-merge reviews card writes entry (test/gui-client-pending-review-writes-payload.test.ts, the Pending view) and of the pending Overlapping-files drill-down entry (test/gui-client-pending-overlap-payload.test.ts, the Pending view) — different surface (the run-act region vs the Pending view), no shared file. A PLANS-DONE grep for "mention act" classifies every hit: the answer-record entry's out-of-scope list (names "the mention act" a future candidate), the entry-actions trio entry's list (names "the answer-record and mention actions"), and the drawer-entry entry's out-of-scope list (names "the questions answer/mention actions" among the drawer's flows) — no entry joins the act; a grep for "gui-client-mention", "mention-payload" and "drawer-mention" finds nothing, and the test/ listing finds no such file.

**Anchors verified at main 0e259478f.** The mention branch (src/ui/gui/gui-client-run-act.ts's run-act region): `if (act === "mention") { const target = entryTarget(arg); if (target !== null) draftForDirector("About “" + splitTitle(target.title).title + "”: "); return; }`; entryTarget/entryRef/entryTitleAt (same region — entryRef splits "file:index" and Number-coerces the index, entryTitleAt reads (lastStatus && lastStatus[file] || [])[index], entryTarget answers null on undefined); splitTitle + ENTRY_STAMP_RE (the view-model region, src/ui/gui/gui-client-model.ts; ENTRY_STAMP_META_SOURCE in src/backlog/backlog-md.ts, JSON-string-interpolated into the blob at module load); draftForDirector (src/ui/gui/gui-client-composer.ts — setTarget("director"), recallIndex/recallDraft reset, promptInput.value = text, cursor to the end); the drawer button's paint (src/ui/gui/gui-client-drawer-entry.ts's data-act='mention' data-arg=esc(key) "Ask the director about this" button); the paint pins (test/gui-client-drawer.test.ts's paintedFor("entrybody") matches /data-act='mention' data-arg='plans:1'/ and the two absence pins); the boot-pin run-act rig pattern (test/gui-client-boot.test.ts — clientScope(["run-act"], ["runAct"], { lastStatus, identity splitTitle, postAction recorder }) with the stale plans:7 arm); clientScope/clientRegion (test/helpers/gui-client-scope.ts); the runActPosts record-and-answer rig (test/helpers/gui-run-act-scope.ts); and the disjoint top-level declarations of the two regions above)

### Join the Pending view's three picker change listeners — buildPendingView's `$("pendingqueue")`, `$("pendingreviews")` and `$("pendingoverlaps")` `change` listeners' state sets and repaint calls — to the client-side repaints they drive: a new test fires each card's recorded change handler over a rig that runs the pending view's chain and asserts the repainted card HTML keeps only the picked role's or state's rows, stores the requeue-since pick into the next requeue ask without repainting, and closes an open overlap detail under the narrowed list (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Pending-picker surface: the landed builder entries added these listeners but pinned only the HTML — the landed reviews-writes entry's out-of-scope list names "the Role/State pickers and the requeue-since date input's change listeners" a future candidate, and the landed drill-down entry's rig fires only the overlaps card's click listener — and no test fires a change event on any of the three cards: a test/ grep for the six picker ids (pendingqueuerole, pendingreviewrole, pendingreviewstate, pendingrequeuesince, pendingoverlaprole, pendingoverlapdir) finds only builder-markup pins in test/gui-client-pending.test.ts and test/gui-client-diff-payload.test.ts, and the only test/ change fires are the Feed view's feedwindow/feedoutcome in test/gui-client-team.test.ts — so dropping a repaint call, dropping `pendingOverlapOpen = null`, breaking a state set, or renaming a picker id deadens the pickers with every suite green)

**Goal.** Close the Pending view's picker-change seams: buildPendingView registers a `change` listener on each of the three cards (the queue card's Role picker, the reviews card's Role and State pickers and requeue-since date, the overlaps card's Role and Folder pickers), and each sets a client state variable and repaints the card from the polled status payload or the overlaps document already held — no fetch of its own. Only the builders are pinned: no test fires these listeners, so a one-sided change deadens the pickers with every suite green. This entry creates one test that fires each card's recorded change handler and reads the repainted card HTML and the recorded asks.

**Approach.** Test-only; no src edits. New file test/gui-client-pending-picker-change.test.ts:
1. Rig — the landed writes rig's chain (test/gui-client-pending-review-writes-payload.test.ts): ESC_LINE plus the format, labels, err-message and pending-table regions and the whole GUI_CLIENT_PENDING_JS blob (src/ui/gui/gui-client-pending.ts) in one new Function scope; stand-in elements that record every listener addEventListener registers, so each card's change handler is captured by type (exactly one per card); the buildOnce stand-in that registers listeners once; the clickClosest, postAction, confirmSlot, errorPanel, icon and recall stand-ins and the $ stand-in over the card elements; a getJson stand-in dispatching on the URL — {} for the "/api/diff" roster, a seeded overlaps document at "/api/diff?overlaps=1", seeded path-scoped change documents at "/api/diff?role=<id>&path=<path>"; lastStatus, the overlaps document and the scoped documents seeded per rig. clientRegion/ESC_LINE/byId/iconStub/errorPanelDiv/noopStore come from test/helpers/gui-client-scope.ts. fetchPending builds the view and fires the overlaps fetch unawaited, so each test awaits the first paint (a settle, as the drill-down rig does) before firing.
2. Each arm fires the card's recorded change handler with a fake event { target: { id: "<picker id>", value: "<pick>" } } and reads the card stand-in's innerHTML (and, on the requeue-since arm, the recorded asks).

**Arms.**
1. **Queue role filter.** lastStatus.mergeQueue { depth: 2, entries: [feature, clean] } shaped the way test/gui-client-pending.test.ts's pendingQueueHtml seeds name entries; fire pendingqueuerole "clean" — the card keeps only clean's line under its whole-queue position (the line names position 2), drops feature's line, and the id='pendingqueuerole' picker marks clean selected.
2. **Queue stale-role prune.** Fire pendingqueuerole "ghost" (a role no entry names) — renderPendingQueue prunes to All roles: both lines repaint, no selection.
3. **Reviews role filter.** lastStatus.postReviews shaped the way REVIEW_ENTRIES names three roles (feature waiting, clean failing, docs rejected); fire pendingreviewrole "clean" — the one clean row under "post-merge reviews (1 of 3):".
4. **Reviews state filter.** The same seed; fire pendingreviewstate "rejected" — the one rejected row under the same head form.
5. **Requeue-since pick stores, no repaint.** Fire pendingrequeuesince "2026-12-09" — the card's innerHTML is byte-identical (the input already shows the pick); then fire the card's recorded click handler with the requeue button (clickClosest answers "[data-requeue]") — the postAction stand-in records exactly one ask whose body deep-equals { since: "2026-12-09" } (pendingRequeueSince, read by requeueSinceNow) under path "/api/post-review-requeue".
6. **Overlaps role and folder filters.** The overlaps document at "/api/diff?overlaps=1" seeds { overlaps: [{ path: "src/a.ts", roles: ["feature", "clean"] }, { path: "docs/b.md", roles: ["feature", "docs"] }] }; fire pendingoverlaprole "clean" — only the src/a.ts line (still naming both holders); then fire pendingoverlapdir "docs" on top — the two filters compose, no line matches, and the card paints "No overlapping file matches the filters".
7. **Overlaps pick closes the open detail.** On the same seed, fire the overlaps card's recorded click handler with a [data-overlap] element carrying dataset.overlap "0" and let the rig's scoped documents settle — the overlap-detail markup paints under the row; fire pendingoverlaprole "clean" — the detail markup is gone and the narrowed list stands (pendingOverlapOpen = null).

**Files touched.** A new test/gui-client-pending-picker-change.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.**
- Given lastStatus.mergeQueue { depth: 2, entries: [feature, clean] }, firing the pendingqueue card's recorded change handler with target { id: "pendingqueuerole", value: "clean" } repaints the card's innerHTML keeping only clean's line under its whole-queue position (the line names position 2) and marking clean selected; firing value "ghost" repaints both lines with no selection — the prune branch.
- Given three postReviews rows naming feature (waiting), clean (failing) and docs (rejected), firing pendingreviewrole "clean" repaints to the one clean row under "post-merge reviews (1 of 3):", and firing pendingreviewstate "rejected" repaints to the one rejected row under the same head form.
- Firing pendingrequeuesince with value "2026-12-09" leaves the reviews card's innerHTML byte-identical, and the next requeue click records exactly one ask deep-equal to { path: "/api/post-review-requeue", body: { since: "2026-12-09" } }.
- Given the seeded overlaps document, firing pendingoverlaprole "clean" repaints to the src/a.ts line alone (naming both holders); firing pendingoverlapdir "docs" on top paints "No overlapping file matches the filters" — the two filters compose.
- With one overlap row's detail open through the card's click handler over the rig's scoped documents, firing pendingoverlaprole "clean" removes the overlap-detail markup and keeps the narrowed list.
- The new file passes on its own and the full gate stays green; no existing test file changes.

**Out of scope** (pinned in isolation, future candidates): the builders' own filtering and markup (test/gui-client-pending.test.ts's builder pins and test/gui-client-diff-payload.test.ts's paint pins), the cards' write POST paths and reads (the landed reviews-writes and review-payload entries), the drill-down's scoped-fetch mechanism and its stale-drop guard (the landed drill-down entry), renderPendingReviews's focus guard on the requeue-since input (test/gui-client-pending.test.ts's "renderPendingReviews leaves the card alone while the Requeue date input has focus"), the pickers' markup itself, the 1s poll cadence, and the reviews grep path.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the pending mention-act entry (test/gui-client-drawer-mention.test.ts) and of the pending answer-act entry (test/gui-client-answer-draft.test.ts) — different views, different new files, no shared rig. A PLANS-DONE grep for "change listeners" finds exactly one hit — the landed reviews-writes entry's out-of-scope list naming "the Role/State pickers and the requeue-since date input's change listeners" a future candidate — and the builder entries that added the reviews role/state arms pinned only the HTML builders; no finished entry drives these listeners.

**Anchors verified at main 4b9a31794.** The three change listeners in buildPendingView (src/ui/gui/gui-client-pending.ts): $("pendingqueue")'s pendingqueuerole arm sets pendingQueueRole and repaints renderPendingQueue(lastStatus); $("pendingreviews")'s pendingreviewrole/pendingreviewstate arms set the state and repaint renderPendingReviews(lastStatus), and its pendingrequeuesince arm sets pendingRequeueSince with no repaint; $("pendingoverlaps")'s pendingoverlaprole/pendingoverlapdir arms set the state, null pendingOverlapOpen, and repaint paintPendingOverlaps. renderPendingQueue (gui-client-pending.ts — prunes pendingQueueRole through presentRoles, innerHTML = pendingQueueHtml(status.mergeQueue, Date.now(), status.mergeQueueLabels, pendingQueueRole)); pendingQueueHtml (gui-client-pending-table.ts — role-filtered lines at whole-queue positions through queueEntryLineHtml(e, i + 1), rolePickerSelect "pendingqueuerole"); renderPendingReviews, requeueSinceNow and pendingRequeueSince (gui-client-pending-table.ts — the activeElement focus guard, the role/state prunes, postReviewsHtml's "(kept of total)" head, POST_REVIEW_STATE_ORDER); the requeue click arm posting /api/post-review-requeue { since: requeueSinceNow() } (gui-client-pending.ts); pendingOverlapsHtml (gui-client-pending-table.ts — the role and folder filters compose, the "No overlapping file matches the filters" empty state, the overlap-detail markup under the open row); togglePendingOverlap's "/api/diff?role=<id>&path=<path>" scoped fetch; the writes rig's chain and stand-ins (test/gui-client-pending-review-writes-payload.test.ts); the drill-down rig's scoped-document idiom (test/gui-client-pending-overlap-payload.test.ts); and the builder seeds (test/gui-client-pending.test.ts's pendingQueueHtml/postReviewsHtml blocks and REVIEW_ENTRIES).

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
