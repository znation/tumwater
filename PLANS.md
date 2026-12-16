# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the sidebar's scheduled-stop control's postStopSchedule POST to the very handleStopSchedule the live server routes to: a new test drives the operatorScope rig's stop-control surface through the captured click listener — the menu-choice arm (a synthetic target whose closest("[data-stopin]") answers the two-hour choice) recording { path: "/api/stop-schedule", body: { inSeconds: 7200 } } and the Cancel-badge arm (a lastStatus carrying scheduledStopAt, target closest("#stopbadge")) recording { path: "/api/stop-schedule", body: { cancel: true } } — feeds each recorded body through fakeReq(JSON.stringify(body)) into handleStopSchedule over captureJson over a temp repo root seeded with the live-orchestrator info the seedTeam pattern writes (orchestratorStatePath carrying pid: process.pid), asserts the scheduling the client's ask produced lands on disk — readJson(scheduledStopPath(root)) deep-equal { at, until } with at inside the call's before/after window and until inside before+7_200_000/after+7_200_000 — and the served 200 documents deep-equal { ok: true, message: "stop scheduled in 2h — the team finishes current work, then stops; `tumwater stop --cancel` drops it" } for the schedule, { ok: true, message: "scheduled stop cancelled" } for the cancel with the marker file removed and { ok: true, message: "no stop scheduled" } for the cancel over no marker — then answers the served documents back into the rig's postJson and asserts the painted flashes read the served messages verbatim — the scheduled wording, "scheduled stop cancelled" and "no stop scheduled" — so a one-sided shape change reddens this file instead of silently degrading the stop-later path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's stop-schedule POST surface: the landed config-write, composer, brief and backlog-file joins feed their clients' recorded asks into the handlers the browser posts to, the in-flight budget entry (feature-2, test/gui-client-budget-payload.test.ts) and the pending pause entry (plan 952bebe, test/gui-client-pause-payload.test.ts) join the budget badge and the pause control POSTs — but the sidebar's "Stop the team later" control, the dashboard's door to the graceful team stop, has no such join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client.test.ts — "the stop control is empty when stopped, a menu opener when running, and Cancel when scheduled" deep-equals only stopControlHtml's output against hand-built status literals, never recording an ask or driving the click listener — while the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleStopSchedule schedules a stop on a live team and cancel drops it", which posts hand-built bodies through serveStopSchedule and deep-equals the served documents against its own seeds — so renaming `inSeconds` in the menu-choice ask build (postStopSchedule({ inSeconds: Number(choice.dataset.stopin) })) or in wakeInSecondsMs's body read posts a body the handler answers 400 "inSeconds or cancel is required" on every menu choice — the scheduled stop never set — with both suites green; renaming `cancel` in the client's { cancel: true } or in handleStopSchedule's body.cancel read 400s the Cancel badge and the scheduled stop stands past its deadline with the team never stopping; renaming the "/api/stop-schedule" path string in postStopSchedule leaves the recorded ask and the route table (src/gui/gui-routes.ts) disagreeing; renaming `message` in sendRequestResult's 200 sendJson degrades every flash to the fallback "Stop schedule updated" — the gui-endpoints pin deep-equals the served documents against their own seeds and moves with the rename; renaming `scheduledStopAt` in the click handler's lastStatus read makes the Cancel badge open the menu instead of cancelling — the gui-client pin passes its own literal into stopControlHtml and moves with a paint rename; a PLANS-DONE grep for "stop-schedule-payload", "postStopSchedule" and stop-control seam finds no POST join — the hits are the handleStopSchedule build entry, the stop-schedule parity entries and the route-table regex pin in test/docs-cli-control-actions.test.ts, none a seam join; handleStopSchedule's 400 arms (missing, invalid, over-cap or combined inSeconds/cancel), its 409 stopped-team arm, openStopMenu's popover markup and STOP_CHOICES labels, postAction's flashError catch and the per-row wake/abort controls stay pinned in isolation (test/gui-endpoints.test.ts, test/docs-cli-control-actions.test.ts) and out of scope; independent of the in-flight budget entry (whose build creates test/gui-client-budget-payload.test.ts) and of the pending pause entry (whose build creates test/gui-client-pause-payload.test.ts) — this entry creates test/gui-client-stop-schedule-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 361a6024 — STOP_CHOICES [[3600, "In 1 hour"], [7200, "In 2 hours"], [14400, "In 4 hours"], [28800, "In 8 hours"]], stopControlHtml/renderStopControl/openStopMenu/postStopSchedule and the onClick handler (t.closest("#stopbadge") branching on lastStatus.scheduledStopAt to postStopSchedule({ cancel: true }) or openStopMenu, t.closest("[data-stopin]") posting { inSeconds: Number(choice.dataset.stopin) }) in src/ui/gui/gui-client-operator.ts's stop-control region; postAction (postJson then showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg), closeMenus, refresh) and onClick (document.addEventListener("click", …) with its Element instanceof guard) in src/ui/gui/gui-client.ts; serverMessage (d && typeof d.message === "string" ? d.message : null) in the same file; handleStopSchedule's readPostBody → body.cancel === true branch (inSeconds-combined 400 "cancel and inSeconds cannot be combined"; cancelScheduledStopMessage) → wakeInSecondsMs's positive-finite-and-capped rule (400 "inSeconds or cancel is required" when undefined) → requestScheduledStop's orchestratorAlive guard → sendRequestResult 200 { ok: true, message } / 409 { error } (src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as "POST /api/stop-schedule" in src/gui/gui-routes.ts); requestScheduledStop's scheduleStop(root, Date.now() + inMs) and its "stop scheduled in <durationLabel> — the team finishes current work, then stops; `tumwater stop --cancel` drops it" message, cancelScheduledStopMessage's "scheduled stop cancelled"/"no stop scheduled" and RequestResult (src/operator/operator-intent.ts); scheduleStop's writeJsonAtomic marker { at, until }, cancelScheduledStop's removeIfPresent and scheduledStopAt's readMarkerBody+dateStamp read (src/team/team-state.ts); scheduledStopPath = tumwaterDir(root)/stop-at.json (src/paths.ts); durationLabel(7_200_000) = "2h" (src/text/duration.ts); seedTeam's writeFileDeep(orchestratorStatePath(root), { pid: process.pid }) live-team seed and serveStopSchedule pattern (test/gui-endpoints.test.ts); the operatorScope rig — clientScope over the ["format", "err-message", "post-action", "click-delegate", "shared-operator", "budget-edit", "pause-control", "stop-control"] chain with its document/$/paintPanel/lastPaint/icon/postJson/showFlash/closeMenus/refresh/openMenu/lastStatus injection set (test/gui-client.test.ts), clientScope/byId/iconStub (test/helpers/gui-client-scope.ts); the click-listener capture over the document stand-in and the ElementStub synthetic-target pattern of the landed backlog-file entry (test/gui-client-backlog-file-payload.test.ts); makeRepo/tmpdir (test/fixtures/repo-fixtures.ts), readJson (test/helpers/json-read.ts), writeFileDeep (test/helpers/write-file-deep.ts), fakeReq/captureJson (test/fakes/fake-res.ts), and the recorded-ask→handler→answer-back pattern of the landed config-write entry))

**Goal.** The sidebar's "Stop the team later" control is the operator's door to the graceful team
stop: a menu choice posts { inSeconds } to POST /api/stop-schedule, the Cancel badge posts
{ cancel: true }, and the served 200's message flashes verbatim (serverMessage(d) ?? "Stop
schedule updated"). The client side is pinned only as stopControlHtml's output against
hand-built literals (test/gui-client.test.ts), the served side against hand-built bodies over the
handler (test/gui-endpoints.test.ts), but no test feeds the body postStopSchedule actually posts
into handleStopSchedule — a field renamed on either side leaves every suite green while the menu
choice 400s on every schedule, the Cancel badge never drops the marker, or the flashes lie about
what was scheduled.

**Approach.**
- Rig: the operatorScope rig test/gui-client.test.ts builds — clientScope over the same
  eight-region chain (so the real postAction runs over the injected postJson) — narrowed to the
  stop-control surface (stopControlHtml, renderStopControl, openStopMenu, postStopSchedule), with
  the same injection set plus: a document stand-in whose addEventListener captures the click
  listeners, an openPopover stand-in recording its calls and answering { querySelector: () =>
  null }, and a postJson that records { path, body } and answers from a served document the test
  sets per arm. The ElementStub + synthetic-target pattern of the landed backlog-file entry
  drives the captured listeners; the synthetic target's closest answers only the stop-control
  selectors ("#stopbadge", "[data-stopin]"), so the other regions' delegated handlers no-op on
  null.
- Schedule arm (first — the cancel arm drops its marker): lastStatus { running: true } with no
  scheduledStopAt; fire the captured listener with a target whose closest("[data-stopin]")
  answers a stand-in carrying dataset.stopin = "7200" — the recorded ask deep-equals { path:
  "/api/stop-schedule", body: { inSeconds: 7200 } }; feed the body through
  fakeReq(JSON.stringify(body)) into handleStopSchedule over captureJson over a tmpdir root
  seeded with orchestratorStatePath carrying pid: process.pid (the seedTeam pattern —
  requestScheduledStop's orchestratorAlive guard needs the live team) — assert the marker
  (readJson(scheduledStopPath(root)) deep-equal { at, until }, each inside the call's
  before/after windows) and the served document.
- Cancel arm: lastStatus { running: true, scheduledStopAt: <the served until> }; fire the
  listener with a target whose closest("#stopbadge") answers a stand-in — the recorded ask
  deep-equals { cancel: true }; the handler drops the marker (scheduledStopAt undefined, the
  marker file gone) and serves { ok: true, message: "scheduled stop cancelled" }; fire once more
  over no marker — { ok: true, message: "no stop scheduled" }.
- Menu-opener arm: the #stopbadge click over a lastStatus with no scheduledStopAt opens the menu
  (the openPopover stand-in called with "stopwrap") and records no ask — the badge branches on
  the same field the paint reads.
- Painted states: stopControlHtml({ running: true }) paints the "Stop the team later" opener,
  stopControlHtml({ running: true, scheduledStopAt }) the "Cancel scheduled stop" badge, and
  stopControlHtml({ running: false }) and null the empty string — the states the cancel
  branch's lastStatus read keys on.
- Answer-back: set the rig's served document to each served 200 and drive the same asks — the
  showFlash recorder reads the served message verbatim (serverMessage(d) = d.message), never the
  "Stop schedule updated" fallback.
- Drift checks during the build, each confirmed and restored: rename `inSeconds` in the
  menu-choice ask build or in wakeInSecondsMs's body read and update the gui-endpoints pin the
  way a one-sided change would — the recorded-ask and served-document assertions must redden;
  rename `cancel` in the client's ask or in handleStopSchedule's body.cancel read — the
  cancel-arm assertions must redden; rename the "/api/stop-schedule" path string in
  postStopSchedule — the recorded-path assertion must redden; rename `message` in
  sendRequestResult's 200 sendJson — the answer-back flash assertions must redden.

**Files touched.** test/gui-client-stop-schedule-payload.test.ts (new) — the only file; no src
change and no existing test edited.

**Acceptance criteria.**
- The recorded asks deep-equal exactly { path: "/api/stop-schedule", body: { inSeconds: 7200 } }
  from the menu-choice click and { path: "/api/stop-schedule", body: { cancel: true } } from the
  Cancel-badge click; the #stopbadge click over a lastStatus with no scheduledStopAt records no
  ask and calls the openPopover stand-in with "stopwrap".
- Feeding the recorded schedule body through fakeReq into handleStopSchedule over captureJson
  over a live-orchestrator-seeded root serves 200 { ok: true, message: "stop scheduled in 2h —
  the team finishes current work, then stops; `tumwater stop --cancel` drops it" }, and
  readJson(scheduledStopPath(root)) deep-equals { at, until } with `at` inside the call's
  before/after window and `until` inside before+7_200_000/after+7_200_000; scheduledStopAt(root)
  agrees with the served window.
- The recorded cancel body serves 200 { ok: true, message: "scheduled stop cancelled" } with the
  marker file removed (scheduledStopAt(root) undefined), and the cancel over no marker serves
  { ok: true, message: "no stop scheduled" }.
- The showFlash recorder reads the served messages verbatim — the scheduled wording, "scheduled
  stop cancelled", "no stop scheduled" — off the served documents, never the fallback wording.
- stopControlHtml paints "Stop the team later" off { running: true }, "Cancel scheduled stop"
  off { running: true, scheduledStopAt }, and "" off { running: false } and null.
- Renaming `inSeconds` in the menu-choice ask build or wakeInSecondsMs's read, `cancel` in the
  client's ask or handleStopSchedule's body.cancel read, the "/api/stop-schedule" path string in
  postStopSchedule, or `message` in sendRequestResult's 200 document — updating the existing
  pins the way a one-sided change would — reddens this file.
- The existing pins stay green: test/gui-client.test.ts's stop-control literal pin,
  test/gui-endpoints.test.ts's handleStopSchedule tests and test/docs-cli-control-actions.test.ts's
  route-table regex are untouched — the change's diff is the one new test file plus this
  PLANS.md entry.
- tsc clean and the project's declared check passes.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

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

## Done
