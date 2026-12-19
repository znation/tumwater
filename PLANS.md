# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the Backlog card's remembered view state to the store-and-restore round trip its setters and scope-build reads implement — the three view-state setters of src/ui/gui/gui-client-backlog.ts whose stored value no test asserts (setBacklogTab's `store("backlog", tab)`, setBacklogRole's `store("backlog-role", backlogRole)` over the trimmed value, setBacklogGrep's `store("backlog-grep", backlogGrep)` over the trimmed value — the Ready/Held pair's stores, checked state and mutual-exclusion clears are already pinned in test/gui-client-team.test.ts) and the asset's five scope-build recall lines (`let backlogTab = recall("backlog") || "";` and its four siblings, all sitting before the `// backlog:start` marker, the only reads of the five keys) — to the remember-across-reload contract they implement: a new test builds the backlog region in the team rig's chain with a recording store and fires the three setters, and lifts the head block into one Function scope with a recording recall over seeded and null answers (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Backlog-card view-state surface: the landed viewer-prefs entry pins the store/recall wrapper bodies and their "tumwater-" prefix and names "the backlog card's tab and filters" among the settings passing through them, without pinning a call site; the landed match-payload entry's served-document runs fire setBacklogTab and setBacklogGrep against a `store: noopStore` injection, and the landed run-act navigation entry's out-of-scope line attributes "setBacklogTab's real body — the backlogTab variable, store("backlog", tab) and the repaint" to the team rig's backlogScope and those runs — the runs execute the body and the repaint is asserted, but no assertion anywhere covers the stored pairs: a test/ grep for stores["backlog"], stores["backlog-grep"] and stores["backlog-role"] finds no line at main 2e28ac76a, the landed run-act test injects setBacklogTab as a call recorder loading only the run-act region, and the only firing-adjacent pin is test/docs-cli-steer-prompt.test.ts's source-text inclusion of `store("backlog-role", backlogRole);` — so dropping store("backlog", tab) resets the card to its default tab on every reload, storing the untrimmed Role or Search text remembers a value the picker and box never showed, and a changed `=== "1"` or `|| ""` read breaks the restore for every remembered choice, each with every suite green; this entry's test file is new (test/gui-client-backlog-prefs.test.ts), edits no src, and shares no file with the landed run-act entry's test (test/gui-client-run-act-backlog-nav.test.ts), the viewer-prefs test or the match-payload test)

**Goal.** The Backlog card remembers the viewer's tab, Role pick and Search text across reloads: each setter stores its value under a viewer-preferences key as it fires, and the region asset's scope-build lines read the five keys back when the page builds (`backlog`, `backlog-grep`, `backlog-ready`, `backlog-held`, `backlog-role`). The wrappers that do the storage are pinned (the landed viewer-prefs entry) and the Ready/Held pair's stores are pinned (test/gui-client-team.test.ts), but the tab and Search writes have no assertion anywhere, the Role write has only a source-text inclusion pin, and the five restore lines run in no rig — they sit outside the `// backlog:start`/`// backlog:end` markers, and every rig injects the state lets directly. A one-sided change ships green: a dropped `store("backlog", tab)` loses the remembered tab on every reload, an untrimmed store remembers a value the box never showed, and a flipped `=== "1"` or `|| ""` read mis-restores every remembered choice.

**Approach.** One new test file, no src edit, two rigs. Rig A (write side): the team rig's backlogScope chain — clientScope(["format", "labels", "view-model", "backlog"], ["setBacklogTab", "setBacklogRole", "setBacklogGrep"], inject) from test/gui-client-team.test.ts — with its inject set minus the paint asserts, `store` swapped from noopStore to a pair recorder and `lastStatus` left unset so the setters store without repainting (setBacklogGrep's fetchBacklogMatch still runs; the rig's getJson recorder answers `{}` as the team rig's does). Rig B (restore side): lift the head block out of GUI_CLIENT_BACKLOG_JS — the asset text from its `String.raw` opener to the `// backlog:start` marker, the themetoggle and boot-blob rigs' extract precedent — assert the lift is non-empty and carries all five `recall(` lines, and run it in one new Function scope with a recording recall stand-in, returning the five state lets. The head block reaches no free variable but `recall` (its `let backlogBodyHits = null;` line is inert), and the region marker keeps the interpolation'd `INBOX_PROMPT_MAX` line out of the lift.

**Acceptance criteria.** Six arms, each an observable outcome:

1. **A tab switch is remembered.** Firing setBacklogTab("bugs") records exactly one store pair — ("backlog", "bugs") — and stores no other key.
2. **A Role pick is remembered trimmed.** setBacklogRole(" qa ") records ("backlog-role", "qa"); a later empty pick, setBacklogRole("  "), records ("backlog-role", "") — the cleared picker is what the reload restores.
3. **A Search text is remembered trimmed.** setBacklogGrep(" hold ") records ("backlog-grep", "hold") — its /api/backlog-match ask stays pinned by test/gui-client-team.test.ts's "setBacklogGrep asks /api/backlog-match for the trimmed text".
4. **Load restores each remembered choice.** The lifted head block over a recording recall seeded to answer "bugs", "hold", "1", "0" and "qa" for the five keys reads exactly those five keys, once each in the block's order ("backlog", "backlog-grep", "backlog-ready", "backlog-held", "backlog-role"), and produces backlogTab "bugs", backlogGrep "hold", backlogReady true, backlogHeld false, backlogRole "qa" — the two toggles resolve through `=== "1"`, so "0" is false.
5. **Null answers fall back.** The same block over a recall answering null for every key produces "" for the tab, Search and Role keys and false for both toggles — the page's own `|| ""` and `=== "1"` semantics on a first visit.
6. **The lift is anchored.** A rename or reformat that loses any of the five head lines leaves the lifted block short of it and the rig's per-line assert reddens (the themetoggle rig's missing-statement shape).

A one-sided change reddens this file: dropping `store("backlog", tab)` fails arm 1; storing the untrimmed role or grep fails arm 2–3's recorded values; changing a recall key, the `=== "1"` comparison or the `|| ""` fallback fails arms 4–5; losing a head line fails arm 6.

**Out of scope** (pinned elsewhere, or left as it is): the store/recall wrapper bodies, the "tumwater-" prefix and the best-effort catch (the landed viewer-prefs entry, test/gui-client-viewer-prefs.test.ts); the Ready/Held stores, checked state, mutual-exclusion clears and hidden-off-tab behavior (test/gui-client-team.test.ts's "the Ready only and Held only toggles are mutually exclusive, hidden off Plans/Bugs, and each is remembered"); setBacklogGrep's trim, fetch URL and stale-needle guard (test/gui-client-team.test.ts and the landed match-payload entry, test/gui-client-backlog-match-payload.test.ts); the tab-switch repaint and the open-editor and New-form closes (test/gui-client-team.test.ts's "switching tabs abandons an open Queued editor" and its New-form arm); the role key's source-text inclusion pin (test/docs-cli-steer-prompt.test.ts — stays, this entry adds the firing pin beside it); beginQueuedEdit's direct `backlogTab = "queued"` assignment, which stores nothing today (an existing behavior this entry neither changes nor claims); the theme round trip (the landed pre-paint, themetoggle and viewer-prefs entries); and the run-act region's setBacklogTab calls, which the landed run-act entry's test records as a stand-in without loading the backlog region.

**Independence and dedupe.** Standalone — creates test/gui-client-backlog-prefs.test.ts and edits no src: the landed run-act entry created test/gui-client-run-act-backlog-nav.test.ts (injecting setBacklogTab as a call recorder, loading only the run-act region) and edited no src, the landed pre-paint entry created test/gui-page-pre-paint-theme.test.ts, and the landed viewer-prefs and match-payload tests are untouched — the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. Greps at main 2e28ac76a, each classified: `store("backlog` across test/ finds one line — test/docs-cli-steer-prompt.test.ts's `GUI_CLIENT_BACKLOG_JS.includes('store("backlog-role", backlogRole);')` inclusion check (the role key's source-text pin; no firing assert); the assertion grep for stores["backlog"], stores["backlog-grep"] and stores["backlog-role"] across test/ finds no line; the match-payload rig injects `store: noopStore` (its setBacklogTab/setBacklogGrep fires execute the real bodies against a recorder that asserts nothing) and the team rig's `stores` recorder asserts only the backlog-ready/backlog-held pairs; `gui-client-backlog-prefs`, "remembered view state" and "view-state" across PLANS-DONE.md and PLANS.md find no finished or planned entry covering the setters' stored values; the viewer-prefs entry's header names "the backlog card's tab and filters" as settings passing through the wrappers and pins the wrapper bodies only; the test/ listing finds no gui-client-backlog-prefs file.

**Anchors verified at main 2e28ac76a.** The setters — src/ui/gui/gui-client-backlog.ts's GUI_CLIENT_BACKLOG_JS: setBacklogTab (`backlogTab = tab; store("backlog", tab);` then the queuedEdit/backlogNew resets and the `if (lastStatus) renderBacklog(lastStatus)` repaint), setBacklogRole (`backlogRole = String(role || "").trim(); store("backlog-role", backlogRole);`), setBacklogGrep (`backlogGrep = text.trim(); store("backlog-grep", backlogGrep);` then the repaint and fetchBacklogMatch()) — each occurring once in the file; the restore lines — the asset's head between the `String.raw` opener and `// backlog:start`: `let backlogTab = recall("backlog") || "";`, `let backlogGrep = recall("backlog-grep") || "";`, `let backlogReady = recall("backlog-ready") === "1";`, `let backlogHeld = recall("backlog-held") === "1";`, `let backlogBodyHits = null;` and `let backlogRole = recall("backlog-role") || "";` (the region markers at `// backlog:start` / `// backlog:end`); the rig precedents — test/gui-client-team.test.ts's backlogScope (clientScope(["format", "labels", "view-model", "backlog"], names, inject) with its getJson/paintPanel/$/store injections and its `stores` recorder test), test/helpers/gui-client-scope.ts's clientScope (injected keys bound as new Function parameters; marked regions sliced by name), and the extract-plus-new-Function stand-in pattern of test/gui-client-boot-themetoggle.test.ts; the wrapper pin — test/gui-client-viewer-prefs.test.ts's four arms; the served-document precedent — test/gui-client-backlog-match-payload.test.ts's `store: noopStore` injection.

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
