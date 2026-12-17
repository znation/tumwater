# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the drawer blob's input/click delegate routing to the per-target behavior it implements — GUI_CLIENT_DRAWER_JS's `$("drawer")` listener pair, registered at script-eval time (the `input` arm's three id branches — `transcriptgrep` to setTranscriptGrep(ev.target.value), `noteedittext` to the note-usage textContent write, `instructionsedittext` to the instructions-usage textContent write — and the `click` arm's three clickClosest lookups — `button[data-transcript-prompts]` to toggleTranscriptPrompts() with its `return;`, `button[data-change-stat]` to toggleDrawerChangeStat() with its `return;`, and `button.rowaction` to rowAction(b.dataset.action, b.dataset.role, b.dataset.for === undefined ? undefined : Number(b.dataset.for))) — to the routing behavior they implement: a new test fires the drawer element's registered listeners across the transcriptgrep branch, an unknown target id, the prompts button, the change-stat button, both data-button arms' early returns, and the rowaction dataset mapping with data-for absent and present (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's drawer surface, delegate half: the waiting refreshDrawer entry's out-of-scope line leaves "the drawer's scrim and input/click delegates (the blob's DOM listener wiring)" a named future candidate and this entry takes the input/click half — the scrim half stays pinned where it is, test/gui-client-drawer.test.ts's opening test firing el("scrim").listeners["click"] and asserting the drawer closes back to the team view; the refreshDrawer entry extends test/gui-client-drawer.test.ts and this entry creates a new sibling file, sharing no file with it)

**Goal.** The drawer's two delegate registrations are the drawer's only event entry points: every transcript search, prompts toggle, change-stat toggle and row action the operator types or clicks inside #drawer arrives through the `input`/`click` listeners GUI_CLIENT_DRAWER_JS registers on $("drawer") at script-eval time (src/ui/gui/gui-client-drawer.ts's tail). Their routing is pinned nowhere. The string "transcriptgrep" appears in no test/ file: setTranscriptGrep's own body is pinned by direct scope calls in test/gui-client-drawer.test.ts (the trim, the empty reset and the no-match paint), but nothing fires the branch that routes a transcriptgrep input event to it — dropping or mistyping the id branch leaves the search box dead while its function stays tested. The drawer element's click listener is fired by no test: the only el("drawer").listeners fires in test/ are the noteedittext and instructionsedittext input branches (the same file), and the scrim's click (the opening test). So the three clickClosest lookups' routing, the data-button arms' two early returns, and the rowaction dataset mapping — including the `b.dataset.for === undefined ? undefined : Number(b.dataset.for)` guard, whose naive Number(b.dataset.for) would pass NaN for a button without data-for — are unpinned. Unpinned regressions: dropping or renaming the transcriptgrep branch kills the search box; dropping either `return;` after the prompts or change-stat lookup lets one click fire two handlers (a prompts click would also run rowAction); passing the raw dataset string, or Number(undefined)'s NaN, through to rowAction changes the arguments the row-action handler receives.

**Approach.** Test-only; no src edits. One new test file: test/gui-client-drawer-delegates.test.ts, joining the drawer test family over the shared rig (test/helpers/gui-drawer-scope.ts's drawerEnv + drawerScope, each caller keeping its own typed openDrawer wrapper over them — the pattern the five existing drawer test files follow). Each arm opens the role drawer through the rig with a null lastStatus (openRole skips renderRoleDrawer/renderTeam on a null status, and every delegate path reads openRoleId() only, so no status seed is needed): toggleRole("clean") over workingStatus-shaped state is replaced by drawerEnv({}) with the two overrides below, then flush to let the open's own loads settle, and the arms record the jsonCalls baseline those loads leave (the runs, diff, role and transcript asks the open fires). Two overrides per file: clickClosest — the rig's default is noopClickClosest (always null, so no click arm could ever fire), so the file injects a closure stand-in `(ev, selector)` answering a mutable active-selector variable with a truthy stub and null otherwise, plus a mutable rowaction button stub it answers for "button.rowaction"; and rowAction — the rig's default is a record-less `() => {}`, so the file injects a recorder pushing each call's arguments array. The arms fire t.el("drawer").listeners["input"] / ["click"] directly (the rig's el() records the listeners the blob registered at eval) and assert on the jsonCalls entries new after each fire, paintedFor, the element stand-ins' textContent and the recorder.

**The arms (six).**

1. **The transcriptgrep branch trims and refetches with the grep param.** Open the role drawer; fire the input listener with `{ target: { id: "transcriptgrep", value: "  Leak " } }`; flush: exactly one new ask — "/api/transcript?role=clean&n=200&grep=Leak" — the trim (inside setTranscriptGrep) and the URL assembly both ride the branch; and paintedFor("transcript") matches /No transcript entries match/ and carries the escaped grep — the default { lines: [] } response's no-match muted line. Dropping or renaming the branch records no grep ask and reddens this arm.
2. **An unknown target id routes nowhere.** Fire the input listener with `{ target: { id: "drawerhead", value: "x" } }`: jsonCalls unchanged from the open's baseline, and el("note-usage").textContent and el("instructions-usage").textContent both still "" — a branch matching every id (or matching "drawerhead") reddens this arm. The two usage branches' own writes stay pinned where they are.
3. **The prompts button arm flips the flag, relabels the button and refetches with prompt=1.** Active selector "button[data-transcript-prompts]"; fire the click listener with `{ target: {} }`; flush: one new ask ending "&prompt=1" (the open's ask carries none) and el("transcriptprompts").textContent "Hide prompts". Set the active selector to null and fire again: textContent "Show prompts" and the new ask carries neither prompt=1 nor grep — the flag flip and the relabel both ride the delegate. A stand-in that never answers the selector leaves the flag false and reddens the ask; dropping the textContent write reddens the label pin.
4. **The change-stat arm toggles the stat and refetches /api/diff with stat=1.** Active selector "button[data-change-stat]"; fire the click listener; flush: one new ask "/api/diff?stat=1&role=clean" — the drawerChangeStat flag reaching loadDrawerChange's URL build. Set it back to null and fire again: "/api/diff?role=clean". A click arm that never reaches toggleDrawerChangeStat, or a URL that ignores the flag, reddens this arm; toggleDrawerChangeStat's own direct-call pins (test/gui-client-drawer.test.ts's three-call test) pass under either break.
5. **The rowaction arm maps the dataset: data-for absent to undefined, present to a number.** clickClosest answers null for the two data selectors and the rowaction stub for "button.rowaction"; the recorder sees stub dataset `{ action: "pause", role: "clean" }` (no data-for) recorded as ["pause", "clean", undefined] — undefined, not NaN, the guard's contract — and stub dataset `{ action: "open", role: "clean", for: "3" }` recorded as ["open", "clean", 3] — Number("3"), not the string "3". A bare Number(b.dataset.for) reddens the first record (NaN deep-equals nothing); dropping the Number( reddens the second ("3" is not 3 under strict deep-equal).
6. **Both early returns keep one click from firing two handlers.** The stand-in answers both the active data selector and "button.rowaction" at once. With it "button[data-transcript-prompts]": fire the click listener — the prompts arm fires (its ask recorded) and the rowAction recorder stays empty; set it "button[data-change-stat]" and fire again — the change-stat arm fires and the recorder stays empty again. Dropping either `return;` after its lookup records a rowAction call from the same click and reddens this arm.

**Files touched.** A new test/gui-client-drawer-delegates.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** Each arm an observable outcome: the jsonCalls entries new after each fire deep-equal the arm's stated paths in order, the transcript panel's paint matches the arm's stated pattern, the button stand-in's textContent equals the stated label, and the rowAction recorder's calls deep-equal the arm's stated argument arrays with undefined and 3 strictly. A one-sided change reddens this file as each arm states. The existing pins stay untouched: the scrim click pin, the two usage-branch input fires, the direct-call pins of setTranscriptGrep, toggleTranscriptPrompts and toggleDrawerChangeStat, and the docs tests' source-regex pins all live in other files or on other surfaces.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the scrim click to closeDrawer (pinned: test/gui-client-drawer.test.ts's opening test fires el("scrim").listeners["click"] and asserts openRoleId back to null); the noteedittext and instructionsedittext input branches and their usage-line writes (pinned by the same file's two fires, and source-regex pinned by test/docs-cli-role-reference.test.ts's noteedittext match and test/docs-cli-role.test.ts's instructionsedittext match); setTranscriptGrep's trim/empty/no-match body, toggleTranscriptPrompts's flag and toggleDrawerChangeStat's refetch (each pinned by direct scope calls in test/gui-client-drawer.test.ts); refreshDrawer's kind dispatch (the waiting entry, a different file); rowAction's own behavior and the row-action buttons' markup (the gui-client region and the paint tests); renderRoleDrawer's markup (its own pins — the waiting entry's out-of-scope line leaves it too); the openRole path's own loads, whose asks this file's baseline absorbs; and the boot blob's delegate surface (test/gui-client-boot-delegates.test.ts, a different asset).

**Independence and dedupe.** Standalone — creates one new file and edits none; no src behavior changes; shares no file with any waiting change: the fetchHistory error-path entry extends test/gui-client-history.test.ts, the fetchView entry creates test/gui-client-report-throttle.test.ts, and the waiting refreshDrawer entry extends test/gui-client-drawer.test.ts — this entry's new sibling file is the drawer rig's documented multi-file pattern, and the only shared point with any waiting change is the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "transcriptgrep", "data-transcript-prompts", "data-change-stat" or "button.rowaction" finds thirteen matching lines and classifies every one by its enclosing heading, all build instructions and no seam pin: four inside "GET /api/diff?role=<id>&stat=1 serves the role's diffstat instead of its full patch, and the d..." (the entry that added the change-stat button, its click arm and toggleDrawerChangeStat, its verification steps naming a click or a direct call), three inside "Transcript search in the dashboard, part 2/2: the role drawer's Live transcript gets a search bo..." (the entry that added the grep box and its input branch), two inside "The dashboard role drawer's Live transcript gets a 'Show prompts' toggle..." (the entry that added the prompts button and its click arm), and one each inside the Inbox Queued View entry, the Inbox Move-to-back entry, the instructions-editor entry (the noteedittext branch's build) and the Inbox queue-front entry — none fires a delegate. The test/ grep for "transcriptgrep" finds no file; the grep for el("drawer").listeners finds exactly the two input-branch fires in test/gui-client-drawer.test.ts and no click fire anywhere.

**Anchors verified at main 0eaf544b4.** The delegate pair — src/ui/gui/gui-client-drawer.ts's tail statements: `$("scrim").addEventListener("click", closeDrawer);`, the `$("drawer").addEventListener("input", ...)` listener's three id branches (transcriptgrep to setTranscriptGrep(ev.target.value), noteedittext to the note-usage write through noteUsageText, instructionsedittext to the instructions-usage write through instructionsUsageText) and `$("drawer").addEventListener("click", ...)` listener's three lookups (`button[data-transcript-prompts]` to toggleTranscriptPrompts(); return;, `button[data-change-stat]` to toggleDrawerChangeStat(); return;, `const b = clickClosest(ev, "button.rowaction"); if (b) rowAction(b.dataset.action, b.dataset.role, b.dataset.for === undefined ? undefined : Number(b.dataset.for));`); the callees — setTranscriptGrep's trim and refreshTranscript(true), toggleTranscriptPrompts's flag flip, $("transcriptprompts") relabel and refetch, toggleDrawerChangeStat's flag flip and loadDrawerChange(openRoleId()) with its drawerChangeStat-gated "/api/diff?" + (stat ? "stat=1&" : "") + "role=" build, refreshTranscript's openRoleId guard and its prompt=1/grep= URL assembly and no-match muted line, openRoleId's kind check (the blob's top-level const); the rig — drawerEnv's overrides spreading last (clickClosest's default noopClickClosest, rowAction's default record-less `() => {}`), its jsonCalls/paintedFor/el recorders and el()'s listener map (test/helpers/gui-drawer-scope.ts); and the existing pins — the scrim fire and the two input-branch fires in test/gui-client-drawer.test.ts, the direct-call pins there, and the source-regex pins in test/docs-cli-role.test.ts and test/docs-cli-role-reference.test.ts.

### Pin the dashboard drawer's refreshDrawer dispatch to the per-kind refetch it fires — GUI_CLIENT_DRAWER_JS's `async function refreshDrawer()` statement (the `if (!drawer) return;` guard, the role arm's `if (lastStatus) renderRoleDrawer(lastStatus);` repaint and `await refreshTranscript(false)`, the prompt arm's `await refreshPrompt()`, and the entry arm's `await refreshEntry()`) — to the dispatch behavior it implements: a new test fires refreshDrawer over each open drawer kind through test/gui-client-drawer.test.ts's openDrawer rig — the role drawer refetching exactly its transcript, the prompt drawer exactly its queued prompt, the entry drawer exactly its backlog entry, and the role arm's repaint staying behind the lastStatus guard while its refetch runs without it (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's drawer surface, refreshDrawer half: the landed poll-refresh entry's out-of-scope line leaves "refreshDrawer's body (the drawer family)" a future candidate and this entry takes it; the two waiting entries edit other files — the fetchView entry creates test/gui-client-report-throttle.test.ts and the fetchHistory error-path entry extends test/gui-client-history.test.ts — so this entry's test/gui-client-drawer.test.ts extension shares no file with either)

**Goal.** refreshDrawer is the open drawer's per-poll refetch: refresh()'s render tail awaits it after every poll — the last statement of `async function refresh()` in src/ui/gui/gui-client-boot.ts, past the frame paint's try/catch — so whichever drawer is open re-reads its own source on every poll: the role drawer repaints from the new frame and refetches the transcript, the prompt drawer refetches /api/prompt-show, the entry drawer refetches /api/backlog. The boot-refresh seam test stubs it as a call recorder and pins only the call site, and the one firing pin, test/gui-client-drawer.test.ts's "closing the drawer silences refreshDrawer", fires it after the same row closed the drawer, pinning only the `if (!drawer) return;` guard. No test fires it with a drawer open: the callees' own pins drive each callee directly — this file's prompt-drawer pins fire openPrompt/refreshPrompt, and the payload files fire refreshTranscript and refreshEntry over served documents — never through the dispatch. So dropping a dispatch arm, or routing a kind to the wrong callee, leaves the open drawer stale across polls — the transcript stops updating, the prompt sheet or the entry panel keeps its load-time answer — with every suite green, and each callee's own kind guard (`drawer.kind !== "prompt"` in refreshPrompt, `drawer.kind !== "entry"` in refreshEntry) swallows a mis-routed call without an ask.

**Approach.** Test-only; no src edits. One file touched: test/gui-client-drawer.test.ts, where the openDrawer rig (test/helpers/gui-drawer-scope.ts's drawerEnv) already records every getJson path into jsonCalls and answers them from the responses map, and refreshDrawer already sits in the file's DrawerScope interface. Each arm opens one drawer kind, flushes its load-time fetches, fires scope.refreshDrawer(), flushes, and reads the jsonCalls delta: the open kind's endpoint asked exactly once more, no sibling kind's endpoint asked. openRole's four load-time fetches (loadRoleRuns, loadDrawerChange, loadDrawerRole, refreshTranscript) and openPrompt's and openEntry's own refreshes settle under the file's flush() before each fire, so the delta is the dispatch's alone.

**Arms (four).**
1. **The role drawer refetches its transcript.** toggleRole("clean") over the file's workingStatus() — the in-flight "clean" role the drawer tests already open; flush; fire refreshDrawer(); flush → jsonCalls grew by exactly one and the new ask is "/api/transcript?role=clean&n=200": the role arm's refreshTranscript(false), the open's refreshTranscript(true) transcript ask going from one to two, and no "/api/prompt-show" or "/api/backlog" ask added — the role arm reaches neither sibling callee.
2. **The prompt drawer refetches its queued prompt.** openPrompt("clean", "c.md") — the pair this file's stale-answer pin already uses; flush; fire refreshDrawer(); flush → jsonCalls grew by exactly one and the new ask is "/api/prompt-show?role=clean&file=c.md": the prompt arm's refreshPrompt(), the ask openPrompt's own refreshPrompt() made going from one to two.
3. **The entry drawer refetches its entry.** toggleEntry("questions", 2) with the closed-drawer test's responses seed; flush; fire refreshDrawer(); flush → jsonCalls grew by exactly one and the new ask is "/api/backlog?file=questions&index=2": the entry arm's refreshEntry().
4. **The role arm's repaint guard holds and its refetch does not need it.** A scope with status null (drawerEnv's default): toggleRole("clean"); flush; fire refreshDrawer() → the call resolves — the `if (lastStatus) renderRoleDrawer(lastStatus);` guard skipping the repaint, an unguarded renderRoleDrawer(null) rejecting the fire with its `d.roles` read — and jsonCalls still grew by exactly one transcript ask.

**Files touched.** test/gui-client-drawer.test.ts — the four arms are new test() entries in the same file; no existing test's assertions change, no rig or src file changes.

**Acceptance criteria.** Each arm an observable outcome: the jsonCalls delta the arm states — exactly one new ask, the open kind's endpoint, the query string the drawer's own builders spell. A one-sided change reddens this file: dropping a dispatch arm or routing a kind to the wrong callee reddens that arm alone — the mis-routed callee's own kind guard returns without fetching, so the growth is zero — and arm 1's no-sibling-ask assertion catches a dispatch that fetches twice; dropping the role arm's lastStatus guard reddens arm 4's resolve; renaming refreshDrawer reddens the rig's name lookup at scope build. The call site stays pinned in test/gui-client-boot-refresh.test.ts and each callee's behavior in its own pins, so this file pins only the dispatch's choice.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the call site and refresh's frame paint (test/gui-client-boot-refresh.test.ts, which stubs refreshDrawer as a recorder), the closed-drawer guard (this file's existing pin), the three callees' own bodies and guards — refreshTranscript's paint and scroll-pin (test/gui-client-drawer-text-payload.test.ts's transcript viewer), refreshPrompt's stale-answer and empty-state paths (this file's two prompt-drawer pins and the text-payload file's queued-prompt viewer), refreshEntry's stale guard, edit-form hold and error path (test/gui-client-drawer-entry-payload.test.ts's fetch-path pin) — the drawer's scrim and input/click delegates (the blob's DOM listener wiring), and renderRoleDrawer's markup (its own pins) — those stay; this file joins a firing seam beneath them.

**Independence and dedupe.** Standalone — edits one existing test file and no src; independent of the waiting fetchView entry (a new report-view file) and of the waiting fetchHistory error-path entry (test/gui-client-history.test.ts): different files, no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "refreshDrawer" finds ten matching lines and classifies every one: the landed poll-refresh entry's nine (its heading and approach line, its stand-ins line stubbing refreshDrawer as a call recorder, its arms' call-site fires, its acceptance line, its out-of-scope line leaving "refreshDrawer's body (the drawer family)" a future candidate — the gap this entry fills — and its anchors line), and the Inbox-Queued-tab build entry's one (its instruction naming refreshDrawer the prompt sheet re-reads through — the build that gave the prompt arm its caller, not a firing pin); none fires the dispatch with a drawer open. A test/ grep for "refreshDrawer" finds ten lines across two files — this file's DrawerScope interface line and the closed-drawer pin, and the boot-refresh rig's comment prose, stub and injection — no other file fires it, and the arms extend the file whose rig they drive, so no new file is created.

**Anchors verified at main 7376d55dd.** The statement in src/ui/gui/gui-client-drawer.ts's GUI_CLIENT_DRAWER_JS — `async function refreshDrawer()` with the three-way kind dispatch — and its single caller, src/ui/gui/gui-client-boot.ts's `await refreshDrawer();` as refresh()'s last statement; the three callees and their ask paths — refreshTranscript's "/api/transcript?role=…&n=200" (gui-client-drawer.ts), refreshPrompt's "/api/prompt-show?role=…&file=…" behind its `drawer.kind !== "prompt"` guard, and refreshEntry's "/api/backlog?file=…&index=…" behind its `drawer.kind !== "entry"` guard (gui-client-drawer-entry.ts); the open paths — openRole's four load-time fetches and toggleRole, openPrompt, toggleEntry/openEntry; the rig — test/helpers/gui-drawer-scope.ts's drawerEnv jsonCalls recorder, responses map and flush(), this file's openDrawer wrapper and workingStatus(), and the closed-drawer pin; and the poll-refresh entry's out-of-scope line naming the body a future candidate.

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
