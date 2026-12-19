# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the Activity card's remembered view state to the write side of the store-and-restore round trip its four unpinned listeners implement — the four view-state listeners of src/ui/gui/gui-client-feed.ts's activity region whose stored value no test asserts (the `$("feedfilter")` click listener's `feedFilter = b.dataset.filter; store("feed", feedFilter)` — the Notable/All choice, a listener no test has ever fired; the `$("feedrole")` change listener's `feedRole = ev.target.value; store("feed-role", feedRole)` — the Role picker's chosen value, likewise never fired; the `$("feedwindow")` change listener's `feedWindow = feedWindowOf(ev.target.value); feedStep = 0; store("feed-window", feedWindow)` — the Window select's chosen value; and the `$("feedgrep")` input listener's `feedText = ev.target.value.trim(); store("feed-grep", feedText)` — the Search box's trimmed text; the setFeedType and feedoutcome writes, the clear path's five "" stores and the six scope-build recall reads are already pinned in test/gui-client-team.test.ts) — to the remember-across-reload contract the write side implements: a new test builds the activity region in the feed rig's clientScope chain with a recording store and fires the four listeners, each arm asserting the stored pair and the repaint or ask it produces (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Activity-card view-state surface: the landed viewer-prefs entry pins the store/recall wrapper bodies and their "tumwater-" prefix without pinning a call site, the landed logs-payload entry's out-of-scope line leaves "the Notable/All cull, the type-chip toggle and clear, the Outcome picker, the ◀ Earlier / Later ▶ stepping, the 250 ms debounce and the stale-answer guard" to their own pins, and this entry takes the four controls' write paths from that line — a test/ grep for feedfilter finds no line, the feedrole's only test reference is the card head's id="feedrole" markup assert, the assertion grep for stores["feed"] (exact), stores["feed-role"], stores["feed-window"] and stores["feed-grep"] finds the clear path's three "" asserts (test/gui-client-team.test.ts's "clearing the filter resets the type chip too" and "Clear filter resets the window") and no chosen-value assert, the feedwindow and feedgrep fires ("a stale search response never paints over a newer filter" and the stepScope window tests) assert only their fetch paths, and the source-text regexes at "the Activity filter persists its choices and the page ships the controls in the card head" match GUI_CLIENT_FEED_JS's text, which clearFeedFilter's own store calls satisfy even with the listeners' calls dropped — so dropping any of the four store calls resets that control's scope on every reload, dropping the grep's .trim() asks /api/logs for text with spaces the filter never applied, and dropping the window listener's feedWindowOf guard stores a value the select never offers, each with every suite green; this entry's test file is new (test/gui-client-feed-prefs.test.ts), edits no src, and shares no file with the landed Backlog card entry's test (test/gui-client-backlog-prefs.test.ts), the logs-payload test or the viewer-prefs test)

**Goal.** The Activity card remembers the viewer's Notable/All choice, Role pick, Window select and Search text across reloads: each control's listener stores its value under a viewer-preferences key as it fires (`feed`, `feed-role`, `feed-window`, `feed-grep`), and the region's scope-build lines read those keys back when the page builds. The wrappers that do the storage are pinned (the landed viewer-prefs entry) and the read side is pinned — every feed rig seeds the recall answers and the region honors them, including the "a recalled unknown window falls back to Recent" guard arm — and the setFeedType and Outcome picker writes are pinned (the type-chip and outcome-picker tests assert their stored pairs), but the four controls' write paths assert no stored pair: the feedfilter and feedrole listeners are never fired in any test, the feedwindow and feedgrep fires assert their fetch paths and the clear path's "" stores but never the chosen value, and the source-text regexes match the asset's text, which clearFeedFilter's own calls satisfy. A one-sided change ships green: a dropped `store("feed-role", feedRole)` loses the Role scope on every reload, an untrimmed store asks `/api/logs` for text with spaces the box never showed, and a dropped guard stores a value the Window select never offers.

**Approach.** One new test file, no src edit, one rig: a feedScope-style chain — clientScope(["format", "labels", "view-model", "click-delegate", "activity", "report-role", "err-message"], ["renderFeed"], inject) from test/helpers/gui-client-scope.ts, the same region list and stand-ins as test/gui-client-team.test.ts's feedScope, with its `stores` recorder, its `$` stand-in registering each control's listener by id and type, and its fire(id, type, ev) helper. The feedfilter click is fired with the type-chip test's Element stand-in (closest answering "button[data-filter]" with the dataset), the three picker/box listeners with { target: { value } } events; lastStatus is set per arm from the arm's payload so each fire repaints the feed panel, and the grep arm's getJson records the debounced ask. The four listeners register at scope build — the region's own addEventListener calls — so the rig fires exactly the code the page ships, and the recall side needs no rig of its own: the region's scope-build reads run in every feedScope fire, which is why the seeding tests pin them.

**Acceptance criteria.** Four arms, each an observable outcome:

1. **The Notable/All choice is remembered.** Firing the registered feedfilter click listener with a target whose closest answers "button[data-filter]" with dataset { filter: "all" } over a payload carrying one run_start row and one merged row records stores["feed"] "all" and repaints the feed panel carrying the run_start row; a later fire with dataset { filter: "notable" } records ("feed", "notable") and repaints with the run_start row culled and the merged row kept — the routine-event cull the "a Notable-only cull keeps the notable wording, not the filter empty state" test already characterizes, now reached through the control's own listener.
2. **The Role pick is remembered.** Firing the registered feedrole change listener with target.value "qa" over a payload carrying a qa row and a feature row records stores["feed-role"] "qa" and repaints with the feed narrowed to the qa row — the same narrowing the recall-seeded test "the Activity feed narrows to one role when its Role picker is set" pins, now through the picker's write path.
3. **The Window choice is remembered, guarded.** Firing the registered feedwindow change listener with target.value "3600000" records stores["feed-window"] "3600000"; a fire with target.value "999" — a value the select never offers — records stores["feed-window"] "" — the setter twin of the pinned recall guard, storing the cleared value the feedWindowOf guard resolves.
4. **The Search text is remembered trimmed, and the ask carries the trimmed text.** Firing the registered feedgrep input listener with target.value "  boom  " records stores["feed-grep"] "boom" and, once the 250 ms debounce settles, records the ask "/api/logs?grep=boom" — the stored, recalled and asked text is one trimmed value, the spaced twin of the unspaced fire "a stale search response never paints over a newer filter" pins.

A one-sided change reddens this file: dropping any of the four store calls fails its arm's recorded pair — the feedfilter and feedrole listeners have no other firing pin at all; dropping the grep's .trim() fails arm 4's recorded value and asked URL (encodeURIComponent leaves the spaces); dropping the window listener's feedWindowOf guard fails arm 3's cleared store; and a listener that stops repainting fails arms 1–2's panel asserts.

**Out of scope** (pinned elsewhere, or left as it is): the store/recall wrapper bodies, the "tumwater-" prefix and the best-effort catch (the landed viewer-prefs entry, test/gui-client-viewer-prefs.test.ts); the setFeedType and Outcome picker writes, the clear path's five "" stores and the toggle-off chip arm (test/gui-client-team.test.ts — stays); the recall side's seeding arms and the unknown-window recall guard (the feedScope/stepScope seeds and "a recalled unknown window falls back to Recent"); the fetch URLs, the 250 ms debounce, the stale-answer guard, the ◀ Earlier / Later ▶ stepping and the FEED_MAX_ROWS cap (the landed logs-payload entry's file and test/gui-client-team.test.ts's step tests); the source-text persists-its-choices test (stays — it also pins the GUI_PAGE card head's control markup, and this entry adds the firing pins beside it); feedStep's reset (view state, never stored); and the Backlog card's twin surface (the landed Backlog card entry — test/gui-client-backlog-prefs.test.ts, built with its six-arm test).

**Independence and dedupe.** Standalone — creates test/gui-client-feed-prefs.test.ts and edits no src and no existing test file: the landed Backlog card entry (59a8003bb) created test/gui-client-backlog-prefs.test.ts (a different card, asset and keys), the landed logs-payload entry created test/gui-client-logs-payload.test.ts, and the viewer-prefs and team tests are untouched — the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. Greps at main 69ee1a21a, each classified: `feedfilter` across test/ finds no line; `feedrole` across test/ finds one — the card head's `id="feedrole"` markup assert inside the persists-its-choices test, not a listener fire; the exact-key assertion grep for stores["feed"] across test/ finds no line and stores["feed-role"], stores["feed-window"] and stores["feed-grep"] find the clear path's three "" asserts only; the fires of the window and grep listeners assert fetch paths ("/api/logs?grep=first", "/api/logs?grep=second", "/api/logs?sinceMs=21600000") with no stores assert beside them; "view-state" and "remembered view state" across PLANS-DONE.md find four lines — the landed Backlog card entry's heading and its independence line (a different card, keys and test file) and two createPendingPane-split lines whose "review-state filter" substring matches — no Activity-card twin; `gui-client-feed-prefs` across PLANS-DONE.md, PLANS.md and test/ finds no line, and the test/ listing finds no gui-client-feed-prefs file.

**Anchors verified at main 69ee1a21a.** The four listeners — src/ui/gui/gui-client-feed.ts's GUI_CLIENT_FEED_JS, activity region: the `$("feedfilter")` click listener (`feedFilter = b.dataset.filter; store("feed", feedFilter);` after the clickClosest "button[data-filter]" guard), the `$("feedrole")` change listener (`feedRole = ev.target.value; store("feed-role", feedRole);`), the `$("feedwindow")` change listener (`feedWindow = feedWindowOf(ev.target.value); feedStep = 0; store("feed-window", feedWindow);` — FEED_WINDOWS and feedWindowOf above it), the `$("feedgrep")` input listener (`feedText = ev.target.value.trim(); store("feed-grep", feedText);`) — each registering at scope build; the repaint each calls (`if (lastStatus) renderFeed(lastStatus)`); the cull and narrowing renderFeed applies (`feedFilter === "all" ? items : items.filter((it) => eventKind(it) !== "routine")`, the source/needle local filter); the fetch arm's grep param (`params.push("grep=" + encodeURIComponent(feedText))` in feedLogsQuery's build, under the feedQueryKey guard); the recall reads — the region's scope-build lines `feedOutcomeOf(recall("feed-outcome") || "")`, `feedWindowOf(recall("feed-window") || "")`, `recall("feed") === "all" ? "all" : "notable"`, `recall("feed-role") || ""`, `recall("feed-type") || ""`, `recall("feed-grep") || ""` — inside the `// activity:start` marker, so every rig that loads the region runs them; the rig precedent — test/gui-client-team.test.ts's feedScope (clientScope over the seven-region chain with its stores recorder, $ stand-in and fire helper), the type-chip test's Element stand-in (closest answering the button selector with the dataset), test/helpers/gui-client-scope.ts's clientScope and clientRegion over GUI_CLIENT_JS; the card head — src/ui/gui/gui-page.ts's #feedfilter seg with its data-filter="notable"/"all" buttons.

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
