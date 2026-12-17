# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the entry drawer's refreshEntry first-load error arm to its error-panel contract — GUI_CLIENT_DRAWER_ENTRY_JS's `async function refreshEntry()` catch arm (the `if (lastPaint.entrybody === undefined) paintPanel("entrybody", errorPanel("Could not load this entry", err));` write and the `return;` after it) — to the failure behavior it implements: a new test extends test/gui-client-drawer-entry-payload.test.ts, overriding the drawer rig's errorPanel with an argument-recording stand-in and its getJson with one that records each ask and rejects with the arm's Error, and fires the entry drawer's real open path across the first-load and already-painted arms — the first load's panel write carrying the exact title and the identical Error with the drawerhead unpainted and the fire resolving, and a rejected refetch over a served entry painting nothing over it (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's drawer-entry surface, error half: the landed drawer-entry entry's out-of-scope line leaves "the first-load error arm ('Could not load this entry')" a named future candidate and this entry takes it, the landed fetchHistory error-path entry (merged as abe8c2cd6) having taken the History view's twin; the waiting refreshDrawer entry extends test/gui-client-drawer.test.ts and pins the dispatch that awaits refreshEntry, not its catch, and the waiting delegates entry creates test/gui-client-drawer-delegates.test.ts — this entry extends test/gui-client-drawer-entry-payload.test.ts and shares no file with either)

**Goal.** refreshEntry is the entry drawer's fetch-and-paint: toggleEntry → openEntry → refreshEntry, and its catch arm carries the whole failure story — the first-load guard (`lastPaint.entrybody === undefined`, the panel never painted) gating an errorPanel("Could not load this entry", err) write into entrybody, then `return;`. openEntry's own first paint is the "Loading…" div, so a dropped catch or a dropped write leaves the drawer on "Loading…" forever; a dropped guard paints the error panel over a served entry on every failed poll (refreshDrawer's entry arm awaits refreshEntry after every poll), and an inverted guard hides the first-load failure; a dropped `return;` falls through into `splitTitle(d.title || "")` on the undefined d — a TypeError that rejects the fire, which openEntry floats unawaited. No test fires a rejected ask through it: "Could not load this entry" appears in no test/ file (a grep finds zero), the rig's errorPanel stand-in takes only the title (test/helpers/gui-drawer-scope.ts's `(title: string) => <err>${title}</err>`) and no drawer test file mentions errorPanel, and the rig's getJson stand-in always resolves — this file's served-document arms, test/gui-client-drawer.test.ts's stale-answer guard and the boot-refresh rig's stub all drive the success or dispatch side, so a one-sided change to the catch reddens nothing.

**Approach.** Test-only; no src, no shared helper, and no existing test's assertions change. One file touched: test/gui-client-drawer-entry-payload.test.ts, whose openDrawer wrapper passes its opts through to drawerEnv, whose overrides replace any injected stand-in per run. The new test overrides two: errorPanel: (title, err) => pushes the [title, err] pair into a local record and returns a sentinel string no paint produces; and getJson: records each asked path and answers the served plans document or throws the arm's Error off a mode flag the test flips. The arms ask for toggleEntry and refreshEntry among the scope names (the file's SCOPE_NAMES pattern) and drive the real open path: toggleEntry("plans", 0) over the seeded repo's plans document this file's serveBacklog already serves, then flush() settles the floating fire.

**Arms (two).**
1. **The first load that fails paints the error panel and nothing else.** The rejecting getJson throughout: toggleEntry("plans", 0); flush → the ask record holds exactly "/api/backlog?file=plans&index=0" (the URL refreshEntry builds — a renamed path string misses it), the errorPanel record deep-equals [["Could not load this entry", boom]] — the exact title and the identical Error object — paintedFor("entrybody") is the sentinel, and paintedFor("drawerhead") is "" — the splitTitle/h2 path never ran. A direct `await scope.refreshEntry()` resolves with the errorPanel record still holding one pair — the second fire takes the guard's false side.
2. **A rejected refetch over a served entry keeps what is shown.** The mode-switching getJson: toggleEntry("plans", 0); flush with the document answering — entrybody painted from the served document's own values; flip the flag; `await scope.refreshEntry()` → resolves, adds no paint for entrybody or drawerhead, and the errorPanel record stays empty — the served entry stays on screen. The flip's await is the resolution pin: a catch that lost its `return;` reads d.title on undefined there and rejects.

**Files touched.** test/gui-client-drawer-entry-payload.test.ts — the two arms are new test() entries in the same file; no existing test's assertions change, the shared rig (test/helpers/gui-drawer-scope.ts) stays untouched — the overrides are per-run, so the five drawer test files keep the rig they have — and no src file changes.

**Acceptance criteria.** Each arm an observable outcome: the ask record, the errorPanel record's exact pair (the title string and the identical Error), the sentinel entrybody paint, the unpainted drawerhead, the resolving awaits, and the zero-growth refetch. A one-sided change reddens this file: dropping the catch's paintPanel (or the whole catch) reddens arm 1 — entrybody keeps openEntry's "Loading…" with the drawerhead still unpainted; dropping the `lastPaint.entrybody === undefined` guard reddens arm 2 — the refetch paints the error panel over the served entry and calls the recorder once; inverting the guard reddens arm 1 — the first load paints nothing; changing the title or passing the message instead of the Error reddens arm 1's deepEqual; dropping the catch's `return;` reddens both arms' resolves — arm 2's await rejects on the splitTitle read, arm 1's floating fire leaves an unhandled rejection; renaming the "/api/backlog?file=" path string reddens arm 1's ask record. The success path stays pinned in this file's served-document arms and the dispatch in the waiting refreshDrawer entry's file, so this file pins only the failure's write and its guard.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the success path's served-document paints (this file's existing arms), the stale-answer guard (test/gui-client-drawer.test.ts), the refreshDrawer dispatch that awaits refreshEntry (the waiting refreshDrawer entry, which extends test/gui-client-drawer.test.ts), the drawer's input/click delegates (the waiting delegates entry, which creates test/gui-client-drawer-delegates.test.ts), the six POST flows (the entry-actions, cancel-retire and edit-save payload entries), the markdown rendering itself (the rig's renderMarkdown stand-in; the markdown region has its own tests), and the drawer-entry entry's out-of-scope line's remaining named candidates — the open edit draft, the heldForOperator response shape, the Search box's /api/backlog-match ask and the prompt editor's /api/prompt-text ask — those stay; this file joins the error half beneath them.

**Independence and dedupe.** Standalone — edits one existing test file and no src, no shared helper; independent of the waiting refreshDrawer entry (test/gui-client-drawer.test.ts) and of the waiting delegates entry (test/gui-client-drawer-delegates.test.ts): different files, the only shared point being the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "Could not load this entry" finds one matching line and classifies it: the landed drawer-entry payload entry's out-of-scope line naming "the first-load error arm ('Could not load this entry')" a future candidate — the naming, not a pin; a test/ grep for the phrase finds no file, and a test/ grep for "refreshEntry" finds three files — this file's served-document arms and its scope interface, test/gui-client-drawer.test.ts's DrawerScope type line, and test/gui-client-boot.test.ts's boot-refresh rig's stub set — none fires a rejected ask, and no drawer test file mentions errorPanel, so the rig's title-only stand-in has never been asked to carry the Error.

**Anchors verified at main abe8c2cd6.** The statement in src/ui/gui/gui-client-drawer-entry.ts's GUI_CLIENT_DRAWER_ENTRY_JS — refreshEntry's kind guard, its "/api/backlog?file=" + encodeURIComponent build, and the catch's `if (lastPaint.entrybody === undefined) paintPanel("entrybody", errorPanel("Could not load this entry", err));` + `return;` — with openEntry's "Loading…" first paint and its unawaited refreshEntry() fire; lastPaint's declaration and paintPanel's update (src/ui/gui/gui-client.ts), closeDrawer's lastPaint.entrybody delete (src/ui/gui/gui-client-drawer.ts), and the real errorPanel(title, err, cls) (src/ui/gui/gui-client.ts); the rig — test/helpers/gui-drawer-scope.ts's drawerEnv overrides, its paintPanel/lastPaint mirror and flush(), this file's openDrawer wrapper, seededRoot and serveBacklog; and the history twin — the landed fetchHistory error-path entry's historyErrorScope in test/gui-client-history.test.ts, whose recording-argument errorPanel stand-in and rejecting getJson this entry mirrors through the drawer rig's overrides.

### Pin the entry drawer's open edit draft to the form's open-and-hold contract — GUI_CLIENT_DRAWER_ENTRY_JS's `startEntryEdit(key, title)` and refreshEntry's `entryEditing` branch (the `entryEditing.key === file + ":" + index` match, the `entryEditing.painted` one-shot guard, and the form's Save/Discard buttons with the `entryedittitle` and `entryeditbody` boxes) — to the lifecycle it implements: a new test creates test/gui-client-drawer-entry-edit.test.ts over the drawer rig, serving the seeded plans document through handleBacklog and driving the blob's real open path — toggleEntry → startEntryEdit → refreshEntry — across the form's served-value paint, a changed document underneath an open draft, a draft keyed to another entry, and a reopen, every read off the served document's own fields (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's drawer-entry surface, edit-draft half: the landed drawer-entry entry's out-of-scope line leaves "the open edit draft" a named future candidate and this entry takes it, the landed Save-act entry ("Join the entry drawer's Save act …") having taken the POST and scoped "the edit form's open/close lifecycle" out, the waiting refreshEntry error-arm entry extends test/gui-client-drawer-entry-payload.test.ts and pins the catch arm, not this branch, and the landed delegates entry (merged as d9248106b) created test/gui-client-drawer-delegates.test.ts — this entry creates test/gui-client-drawer-entry-edit.test.ts and shares no file with the waiting entry's)

**Goal.** startEntryEdit is the drawer's door into in-place editing: the operator's Edit click (the run-act region's "entry-edit" arm, pinned against a recording stand-in in test/gui-client-boot.test.ts's "entry-edit starts the form; entry-edit-save posts the edit unless the title is blank" pin) calls startEntryEdit(arg, target.title), which arms entryEditing — { key, title, painted: false } — and fires refreshEntry; the served entry arrives and the branch paints the edit form once: Save and Discard at the entry's own key, the title box from splitTitle of the served title, the body box from the served body — and the `painted` flag makes every later poll's refreshEntry an early return, so a poll never overwrites the operator's draft (the blob's own comment carries the contract; the save arm's captured-title guard and the server's title check cover an entry that changed underneath at save time). Nothing pins the open side's real path: the boot pin injects a recording startEntryEdit stand-in and never runs the blob's; the landed Save-act entry's rig (test/gui-client-backlog-edit-payload.test.ts) injects entryEditing directly and drives only the save act; "entry-edit-discard" appears in no test file; and no test asserts the form's markup — the entryedittitle/entryeditbody ids, the Save/Discard data-args, the split-title value, or the one-shot guard. A dropped guard lets every poll repaint the form over the draft (in the live DOM the repaint replaces the boxes, wiping whatever the operator typed); a dropped key match paints one entry's draft over another's drawer; a dropped openEntry reset leaves a reopened entry's drawer stuck on the "Loading…" div (the stale entryEditing returns on painted before any paint); renaming either box id on the paint side orphans the save arm's reads; renaming data-act='entry-edit-discard' leaves the Discard button dead against the run-act branch's read. Each reddens nothing today.

**Approach.** Test-only; no src, no shared helper, and no existing test's assertions change. One file created: test/gui-client-drawer-entry-edit.test.ts, following the drawer-entry payload member's shape — its own seededRoot (the same writeBacklogFile seed shape: a "(planned 2026-09-30 by plan role)"-stamped plans entry with a multi-line body) and serveBacklog (handleBacklog over captureJson), an openDrawer wrapper over drawerEnv/drawerScope with per-run overrides, and the scope names toggleEntry, openEntry, startEntryEdit, refreshEntry, openEntryKey, splitTitle and esc. The arms drive the blob's real open path: toggleEntry("plans", 0) over the served plans document, then startEntryEdit("plans:0", the served title as the run-act arm passes the row's title) and flush() settle the floating fire. The title argument feeds only the save arm's captured-title guard (pinned elsewhere); the form reads the fetched document — which is what the arms assert.

**Arms (four).**
1. **The open draft paints the form once, from the served document's own values.** toggleEntry("plans", 0); flush → the entrybody is the normal view (the entry-edit button at plans:0, no form boxes); startEntryEdit("plans:0", the served title); flush → the entrybody carries the form: `data-act='entry-edit-save' data-arg='plans:0'` (Save) and `data-act='entry-edit-discard'` (Discard), an `<input id='entryedittitle'` whose value attribute carries the split served title — scope.splitTitle(doc.title).title, esc'd — and none of its stamp meta, and an `<textarea id='entryeditbody' rows='14'>` carrying the served body — each read off the served document, never a literal copied from the seed.
2. **A changed document underneath never overwrites the open draft.** The same open form, with the rig's getJson overridden to answer the entry's URL with a second document built from the served one with an added body line: `await scope.refreshEntry()` resolves, the override's own record shows the second ask went out, and the entrybody paint is untouched — paintedFor("entrybody") still deep-equals the first form, the painted record holds no new entrybody pair, and the textarea still carries the first document's body, not the second's. (The override matters: the rig's paintPanel dedupes identical html, so an unchanged document cannot observe the guard.)
3. **A draft keyed to another entry never paints over this drawer.** toggleEntry("plans", 0); flush; startEntryEdit("bugs:1", "a foreign title"); flush → the entrybody is the normal plans view (data-act='mention' and data-act='entry-edit' at plans:0, no entryedittitle/entryeditbody/entry-edit-save) — the key match sent the foreign draft's form to the bugs drawer's paint, not this one's.
4. **Reopening an entry clears its draft.** With the form open on plans:0, scope.openEntry("plans", 0); flush → the entrybody is the normal view again — the mention and entry-edit buttons, no form boxes, and not the "Loading…" div — the reset let the fresh fire paint.

**Files touched.** test/gui-client-drawer-entry-edit.test.ts — one new file; no existing test's assertions change, the shared rig (test/helpers/gui-drawer-scope.ts) stays untouched — the overrides are per-run — and no src file changes.

**Acceptance criteria.** Each arm an observable outcome: the form markup at the entry's own data-arg, the title box carrying the split served title with the meta stripped, the body box carrying the served body, the second ask out with the entrybody paint unchanged across it, the normal-view paint under a foreign-keyed draft, and the normal-view — not Loading, not form — paint after a reopen. A one-sided change reddens this file: dropping the `entryEditing.painted` guard (or its early return) reddens arm 2 — the changed document repaints the form with the second body and the painted record grows; dropping the `entryEditing.key === file + ":" + index` match reddens arm 3 — the foreign draft's form paints over the plans drawer; dropping openEntry's `entryEditing = null` reddens arm 4 — the stale entryEditing returns on painted before any paint and the entrybody stays on the "Loading…" div showDrawer painted; renaming `entryedittitle` or `entryeditbody` on the paint side reddens arm 1's box assertions (and the save-side pins redden if the run-act's reads move instead — the same ids on both sides); renaming `data-act='entry-edit-discard'` reddens arm 1's Discard assertion; swapping the title box's `esc(t.title)` for the raw `d.title` reddens arm 1's meta-absent assertion; and the served side stays pinned in test/gui-client-drawer-entry-payload.test.ts, the save act in test/gui-client-backlog-edit-payload.test.ts and the run-act dispatch in the boot pin, so this file pins only the open side's form paint and its two guards.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the run-act dispatch that calls startEntryEdit with the row's title (the boot pin's stand-in subject), the Save act and its captured-title and blank-title guards (the landed Save-act entry), the discard act's run-act branch — stopEntryEdit plus a refresh fire, which no test fires yet, a separate run-act candidate — closeDrawer's entryEditing reset (the drawer's close path), the first-load error arm (the waiting refreshEntry error-arm entry), the input/click delegates (the landed delegates entry, test/gui-client-drawer-delegates.test.ts), the remaining drawer POST flows, and the markdown rendering itself.

**Independence and dedupe.** Standalone — creates one new test file and edits none; independent of the waiting refreshEntry error-arm entry (test/gui-client-drawer-entry-payload.test.ts): different files, the only shared point being the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "startEntryEdit" finds one line and classifies it: the landed Save-act entry's out-of-scope line naming "the edit form's open/close lifecycle (startEntryEdit/stopEntryEdit/closeDrawer — the rig's recorders)" as staying out of scope — the scoping, not a pin; a test/ grep for "startEntryEdit" finds one hit — the boot pin's injected recording stand-in — none runs the blob's startEntryEdit through a real refreshEntry fire; a test/ grep for "entry-edit-discard" finds no file; a test/ grep for "entryeditbody" finds three files — test/gui-client-boot.test.ts, test/gui-client-backlog-edit-payload.test.ts and test/docs-cli-steer-backlog-drawer.test.ts — all save-side $ box stand-ins or rigs, none asserting the form's paint. The out-of-scope line's remaining named candidates are settled elsewhere: the heldForOperator response shape is moot (a src/ grep finds no heldForOperator — the landed drawer series dropped the key), and the Search box's /api/backlog-match ask and the prompt editor's /api/prompt-text ask have their own landed seam entries (test/gui-client-backlog-match-payload.test.ts and test/gui-client-prompt-text-payload.test.ts) — this entry takes the open edit draft.

**Anchors verified at main 731b9b2b6.** startEntryEdit/stopEntryEdit and the entryEditing declaration, openEntry's reset, its "Loading…" first paint and its unawaited refreshEntry fire, and refreshEntry's entryEditing branch — the key match, the painted guard, and the form markup (the Save/Discard buttons' data-act and data-arg, the entryedittitle value's esc(t.title), the entryeditbody's esc(d.body || "")) in src/ui/gui/gui-client-drawer-entry.ts; the run-act region's entry-edit, entry-edit-discard and entry-edit-save arms in src/ui/gui/gui-client-run-act.ts (context only); closeDrawer's entryEditing reset (src/ui/gui/gui-client-drawer.ts, context only); the rig — test/helpers/gui-drawer-scope.ts's drawerEnv (the paintPanel dedupe, its painted/paintedFor/jsonCalls recorders and its overrides), drawerScope's region chain and flush(); the family shape — test/gui-client-drawer-entry-payload.test.ts's seededRoot, serveBacklog and openDrawer wrapper; handleBacklog (src/gui/gui-endpoints.js) over captureJson (test/fakes/fake-res.js); the boot pin "entry-edit starts the form; entry-edit-save posts the edit unless the title is blank" (test/gui-client-boot.test.ts) and the save rig of test/gui-client-backlog-edit-payload.test.ts; makeRepo/initProject/writeBacklogFile (test/fixtures/repo-fixtures.ts).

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
