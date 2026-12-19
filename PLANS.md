# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Backlog card's static control listeners — the $("backlogtabs") click delegation and the $("backloggrep"), $("backlogrole"), $("backlogready") and $("backlogheld") listeners of src/ui/gui/gui-client-backlog.ts's GUI_CLIENT_BACKLOG_JS unregioned band after `// backlog:end` — to the route-and-remember contracts they implement: a new test reuses the file-payload rig's Function scope over the whole GUI_CLIENT_BACKLOG_JS with a per-(id, type) listener-capturing $, a recording store, a getJson ask recorder and an injected lastStatus payload, then fires each listener — asserting the tab click's dataset.tab route and its null-closest guard, the Search box's trimmed-value route and the /api/backlog-match ask it draws, the Role picker's value route, and the two toggles' checked route with its mutual-exclusion clear (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Backlog-card static-control surface: the landed backlog-prefs entry pins the three setters' store pairs and the five scope-build recall lines by direct setter calls and scope-build reads in test/gui-client-backlog-prefs.test.ts, the landed team test pins the Ready/Held stores and mutual exclusion and the Role picker's paint by direct scope.setBacklogReady/setBacklogHeld calls and els asserts, and the landed match-payload and payload tests fire setBacklogTab and setBacklogGrep as direct scope calls — but a test/ grep for the five element ids finds no listener fire: backlogtabs finds only the team test's badge markup regex and the payload test's tabs markup read, backloggrep only the docs-cli-steer-prompt source-text inclusion, backlogrole, backlogready and backlogheld only the team test's els asserts after direct setter calls and the Role picker's option/value asserts, and the setBacklogTab references across test/ are direct scope calls, scope-type lists and the run-act and boot recorders that inject setBacklogTab as a stand-in loading the run-act region — never a fire of the blob's listeners, so dropping any of the five addEventListener registrations, retyping an event, reading the wrong target field, or dropping the tab arm's `if (b)` guard ships green while the tab bar, Search box, Role picker or toggles deaden; this entry's test file is new (test/gui-client-backlog-controls.test.ts), edits no src and no existing test file, and shares no file with the pending backlog-rows and backlog-prompt-arms entries' test files — the same band's $("backlog") delegation's arms in different files — or with the landed team, prefs, file-payload, match-payload and payload tests))

**Goal.** The Backlog card's static controls — the Questions/Plans/Bugs/Inbox tab bar, the Search box, the Role picker, the Ready only and Held only toggles — route through five listeners registered in the unregioned band after `// backlog:end`: the $("backlogtabs") click delegation (clickClosest "button[data-tab]" → setBacklogTab(b.dataset.tab), guarded by `if (b)`) and the $("backloggrep") input, $("backlogrole") change, $("backlogready") change and $("backlogheld") change listeners that pass ev.target.value or ev.target.checked into their setters. No test fires any of them: the landed backlog-prefs entry pins the setters' store pairs and the five scope-build recall lines by direct setter calls and scope-build reads, the landed team test pins the Ready/Held stores, the mutual exclusion and the Role picker's paint by direct scope calls and els asserts, and the match-payload and payload tests fire setBacklogTab and setBacklogGrep as direct scope calls. Drop any of the five registrations, retype an event, or read the wrong target field and every suite stays green while the tab bar, Search box, Role picker or toggles deaden — the card's controls stop routing. Pin them by firing: each registration's route, the tab arm's guard, and the observable each fire produces.

**Approach.** One new test file, no src edit: test/gui-client-backlog-controls.test.ts reuses test/gui-client-backlog-file-payload.test.ts's newFormRig stack — ESC_LINE plus the click-delegate, err-message, format, labels and view-model regions, the uncommitted-tail line and the whole GUI_CLIENT_BACKLOG_JS in one new Function scope — with four adjustments: (1) the $ records every registration into a per-(id, type) capture map instead of only the "backlog" click listener — the feedScope `listeners[id + ":" + type]` idiom of test/gui-client-team.test.ts; (2) store is a recording stand-in in place of noopStore, collecting the stored pairs; (3) getJson records each ask's url and resolves {}; (4) lastStatus is injected with the status payload — the concatenated client JS's free variable (src/ui/gui/gui-client.ts's `let lastStatus = null;`) that setBacklogTab's repaint reads — and the setup calls scope.renderBacklog(payload) once so the other setters' backlogStatus repaints have a payload too. The setup payload is the team test's literal shape carrying one plans row and one bugs row. Each fire calls the captured listener with a synthetic ev: the tab click through a target whose closest answers "button[data-tab]" with { dataset: { tab } } (the real clickClosest runs), the others through a target carrying value or checked.

**Files touched.** New: test/gui-client-backlog-controls.test.ts. No src edit; no existing test file edit.

**Acceptance criteria.** Arms, each an observable outcome:

1. **The tab click routes the button's dataset.tab.** With the rig's lastStatus and backlogStatus carrying a status with a plans row and a bugs row, firing the captured "backlogtabs" click listener at a target whose closest answers "button[data-tab]" with { dataset: { tab: "bugs" } } records store("backlog", "bugs") and repaints the "backlogtabs" panel with the bugs button carrying aria-selected='true' and the plans button aria-selected='false', and the "backlog" panel with the bugs row. Firing at a target whose closest answers null for "button[data-tab]" records no store and leaves both panels as they were — the `if (b)` guard.
2. **The Search box routes its text, trimmed, and asks the match endpoint.** Firing the captured "backloggrep" input listener with a target whose value is "  hold me  " records store("backlog-grep", "hold me") — the setter's trim — and records one getJson ask "/api/backlog-match?grep=hold%20me".
3. **The Role picker routes its value.** Firing the captured "backlogrole" change listener with a target whose value is "qa" records store("backlog-role", "qa") and repaints the backlog panel.
4. **The toggles route their checked state, with the mutual-exclusion clear.** Firing the captured "backlogheld" change listener with a target whose checked is true records store("backlog-held", "1") and paints els["backlogheld"].checked true; then firing the captured "backlogready" change listener with checked true records store("backlog-ready", "1") and store("backlog-held", "") — the cleared side un-remembered — and paints els["backlogready"].checked true beside els["backlogheld"].checked false.
5. **Each registration sits on its own element and event type.** The rig's capture map shows exactly one captured listener per control: backlogtabs on click, backloggrep on input, backlogrole on change, backlogready on change, backlogheld on change — dropping a registration or retyping an event (the Search box's "input" to "change", say) leaves that capture empty and reddens this file.
6. **The change adds one test file and edits nothing else** (git diff shows the new file alone); the suite runs offline against the fake pi shim as before.

A one-sided change reddens this file: dropping any of the five addEventListener registrations fails the matching fire's store assert and criterion 5's capture map; retyping the tab bar's click or a toggle's change reddens criterion 5; reading the wrong target field (ev.target.checked on the Search box, say) fails the matching store's value; dropping the tab arm's `if (b)` guard fails criterion 1's null-closest fire.

**Out of scope** (pinned elsewhere, or left as it is): the three setters' bodies — the trimmed store pairs, the mutual-exclusion clears and the repaint guards (the landed backlog-prefs entry, test/gui-client-backlog-prefs.test.ts — stays); the five scope-build recall lines (the same entry — stays); the $("backlog") click delegation's arms (the pending backlog-rows and backlog-prompt-arms entries — stays); the load-time seed lines beside the listeners ($("backloggrep").value = backlogGrep and siblings — left as it is, unpinned; a later entry may take them); the role select's option paint and kept-selection rules (test/gui-client-team.test.ts — stays); the server half of /api/backlog-match (the landed match-payload entry — stays).

**Independence and dedupe.** Standalone — creates test/gui-client-backlog-controls.test.ts and edits no src and no existing test file; the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. A grep for "gui-client-backlog-controls" and "backlog-controls" across PLANS.md, PLANS-DONE.md, test/ and src/ finds zero lines, so the file name collides with nothing. Greps at main 6e212878, each classified by enclosing heading: `backlogtabs` across test/ finds two lines — test/gui-client-team.test.ts's badge markup regex (panels["backlogtabs"]) and test/gui-client-payload.test.ts's tabs markup read — neither a fire; `backloggrep` across test/ finds one line — test/docs-cli-steer-prompt.test.ts's source-text inclusion of the store line — no fire; `backlogrole`, `backlogready` and `backlogheld` across test/ find only test/gui-client-team.test.ts's els asserts after direct scope.setBacklogReady/setBacklogHeld calls and the Role picker's option/value asserts — no fire; `setBacklogTab` across test/ finds direct scope calls (team, prefs, match-payload, payload), scope-type lists and the run-act and boot recorders that inject setBacklogTab as a stand-in loading the run-act region — never a fire of the blob's listener; the per-(id, type) `listeners` map with its fire idiom in test/gui-client-team.test.ts belongs to feedScope, the Activity card's rig over the activity region — it never loads GUI_CLIENT_BACKLOG_JS; PLANS-DONE.md's backlogtabs/backloggrep hits sit in the Search box's build entry ("The dashboard's Backlog card gets a Search box…", done 2026-10-19), which added the listeners and pins their markup and source text, not a firing pin. The pending backlog-rows and backlog-prompt-arms entries take the $("backlog") delegation's arms in test/gui-client-backlog-rows.test.ts and test/gui-client-backlog-prompt-arms.test.ts — disjoint listeners, disjoint files, so three feature runs take the band's surfaces without overlap.

**Anchors verified at main 6e212878.** The five registrations — src/ui/gui/gui-client-backlog.ts's GUI_CLIENT_BACKLOG_JS (the String.raw export at the file's head), the unregioned band after the `// backlog:end` marker: `$("backlogtabs").addEventListener("click", (ev) => { const b = clickClosest(ev, "button[data-tab]"); if (b) setBacklogTab(b.dataset.tab); });`, then the seed-and-listener pairs `$("backloggrep").value = backlogGrep;` + input listener, `$("backlogrole").value = backlogRole;` + change listener, `$("backlogready").checked = backlogReady;` + change listener and `$("backlogheld").checked = backlogHeld;` + change listener, each passing ev.target.value or ev.target.checked into its setter; the `$("backlog")` click delegation follows in the same band. The setters — setBacklogTab (backlogTab = tab; store("backlog", tab); clears queuedEdit/queuedEditPainted/backlogNew/backlogNewPainted; `if (lastStatus) renderBacklog(lastStatus)` — lastStatus the concatenated client JS's free variable, src/ui/gui/gui-client.ts's `let lastStatus = null;`), setBacklogGrep (trim, store("backlog-grep"), repaint, fetchBacklogMatch()), setBacklogRole (trim, store("backlog-role"), repaint), setBacklogReady/setBacklogHeld (the mutual clear, the "1"/"" store pairs, repaint). fetchBacklogMatch's ask — `getJson("/api/backlog-match?grep=" + encodeURIComponent(needle))` over the trimmed backlogGrep, with its stale-answer guard. renderBacklog's paints — `paintPanel("backlogtabs", BACKLOG.map(… aria-selected='" + (k === backlogTab) + "'…))` and the els seeds `$("backlogready").checked = backlogReady;` / `$("backlogheld").checked = backlogHeld;` inside it. The rig shapes — test/gui-client-backlog-file-payload.test.ts's newFormRig (the region stack, the Function parameters including lastStatus and the recall/postAction/showFlash stand-ins), test/gui-client-team.test.ts's status literal and feedScope's `listeners[id + ":" + type]` capture-and-fire idiom, and clientRegion/ESC_LINE/iconStub (test/helpers/gui-client-scope.ts).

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
