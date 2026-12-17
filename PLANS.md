# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the boot blob's keydown shortcuts — GUI_CLIENT_BOOT_JS's `const typing` guard plus its `document.addEventListener("keydown", …)` statement (the Escape arm's `openMenu` → `closeMenus()` branch, the `drawer && !typing(ev.target)` → `closeDrawer()` branch, and the `/` arm's `!typing(ev.target) && !ev.metaKey && !ev.ctrlKey && !ev.altKey` guard into `ev.preventDefault()` + `focusComposer()`) — to the calls they drive: a new test extracts the two statements from the boot blob the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, rebuilds the handler per open-menu/drawer state with document / Element / openMenu / closeMenus / drawer / closeDrawer / focusComposer stand-ins, and fires synthetic keydown events — pinning the menu-before-drawer Escape ordering, the drawer close behind the typing guard, the Escape path's inertness while typing or with nothing open, the `/` focus with its modifier guard, and the typing() instanceof guard in both directions (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, keyboard half: the waiting viewnav and themetoggle entries and the three landed boot-family entries each name "the keydown shortcuts" an out-of-scope future candidate this entry takes; no test pins this listener at all — a test/ grep for "const typing", "focusComposer" and "Escape" finds no file outside test/gui-client-composer.test.ts, whose keydown fires are the composer's own promptInput handler in gui-client-composer.ts — so unlike the settings delegates (source-regex pinned in test/gui-client-settings.test.ts) this statement has neither a firing test nor a source pin; this pair sits after the click delegates, before the themetoggle statement, outside the blob's only marked region (view-routing:start/end) — so deleting it leaves Escape and "/" dead on the painted page, inverting the Escape branch order closes the drawer instead of the open menu, dropping `!typing(ev.target)` closes the drawer or focuses the composer out from under a half-typed prompt, and dropping the modifier guard turns Cmd+/ Ctrl+/ Alt+/ into composer focuses — with every suite green)

**Goal.** Close the keyboard-shortcut seam: the dashboard's two global shortcuts — Escape closing the open menu or drawer, "/" focusing the director's composer — live entirely in GUI_CLIENT_BOOT_JS's `const typing` guard plus its `document.addEventListener("keydown", …)` statement, and the blob's own header comment promises "the keyboard shortcuts (Escape closes the drawer, \"/\" focuses the composer)". No test pins either statement — they fire nowhere and their text is matched nowhere — so a one-sided change deadens a shortcut, closes the wrong surface, or steals a half-typed prompt with every suite green. This entry creates one test that extracts the statements from the served blob and fires synthetic keydown events through the captured handler.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-keydown.test.ts. The rig follows the family's extraction precedent (test/gui-client-backlog-file-payload.test.ts's UNCOMMITTED_TAIL): extract from GUI_CLIENT_BOOT_JS with a regex anchored on the unique `const typing = (el) =>` line (`const typing` occurs exactly once in the blob; `typing(` occurs twice — both inside the handler), closing non-greedily at the first `\n  });` (the handler body's lines are indented four spaces and its close sits at two, so the match captures the typing guard and the whole listener and nothing more); assert the extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig. Unlike the themetoggle entry's rig the handler reads two mutable states — `openMenu` and `drawer` — as bare free variables, so code = the extracted statements run through new Function with injected stand-ins and a makeHandler({ openMenu, drawer }) helper that rebuilds per arm state (extraction runs once; the build asserts document.addEventListener captured exactly one handler, under "keydown"): document (a stub recording its handler and type), Element (the rig's own stub class — typing()'s guard checks `el instanceof Element`, so synthetic targets must be instances of it), openMenu (a truthy stand-in or null per arm), closeMenus and closeDrawer and focusComposer (recorders pushing their call counts), drawer (a truthy stand-in or null per arm). The handler body reaches nothing else: typing()'s real guard over the stub target's closest, ev.key, ev.target, the modifier flags and ev.preventDefault. Each test fires the captured handler with { key, target, metaKey, ctrlKey, altKey, preventDefault }; the target's closest("input, textarea, select, [contenteditable]") answers a field stub or null per arm.

**Arms (seven).**
1. **Escape closes the open menu before the drawer.** openMenu truthy and drawer truthy — closeMenus recorded exactly once, closeDrawer never: the menu branch's `return` runs first, so an open menu swallows the Escape even with the drawer also open.
2. **Escape closes the open drawer when no menu is open.** openMenu null, drawer truthy, target outside every field — closeDrawer recorded exactly once, closeMenus never.
3. **Escape is inert while typing or with nothing open.** Two fires: drawer truthy with the target's closest answering a field stub — neither recorder called (the `!typing(ev.target)` guard holds); then openMenu null and drawer null with an ordinary target — neither recorder called and no throw (the `drawer &&` guard holds, and the Escape path never calls preventDefault — the recorder pin covers it).
4. **"/" focuses the composer.** Target outside every field, metaKey/ctrlKey/altKey all false — preventDefault called exactly once and focusComposer recorded exactly once, in that order.
5. **"/" is blocked while typing or under any modifier.** Four fires: target inside a field; metaKey true; ctrlKey true; altKey true — each: preventDefault never called and focusComposer never called.
6. **A non-Element target takes the not-typing path.** ev.target is a plain object that is not an Element instance — typing()'s instanceof guard answers false both ways: Escape with drawer truthy records closeDrawer once (the drawer closes), and "/" records preventDefault once plus focusComposer once (the guard dropped or inverted, `el.closest` would throw on the plain object).
7. **Other keys do nothing.** Fires "a" and "Enter" with menu and drawer both open — no recorder called, preventDefault never called: neither arm's key match runs.

**Files touched.** A new test/gui-client-boot-keydown.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The seven arms above, each an observable outcome: the recorder counts and the preventDefault count deep-equal the arms' stated values after each captured-handler fire. A one-sided change reddens this file: deleting or renaming either statement fails the extraction assert; swapping the openMenu and drawer branches makes arm 1 record closeDrawer once while the menu is open; dropping `!typing(ev.target)` from the Escape condition makes arm 3's first fire record closeDrawer once (the drawer closes under a half-typed prompt); dropping the `drawer &&` guard makes arm 3's second fire record closeDrawer once with nothing open; dropping any one of the three modifier guards reddens arm 5's matching fire; dropping preventDefault or focusComposer reddens arm 4; inverting or dropping typing()'s `el instanceof Element &&` guard makes arm 6 throw on the plain-object target; changing either key string ("Escape", "/") reddens the matching arm. typing()'s closest selector strings, the composer's own promptInput keydown handling (Enter/Escape/ArrowUp — test/gui-client-composer.test.ts), the menu's and drawer's own open/close behavior, focusComposer's focus path and the drawer variable's writers are separate surfaces this entry leaves for later.

**Out of scope** (pinned in isolation, future candidates): the themetoggle click listener (the waiting themetoggle entry's surface), the viewnav tab re-click (the waiting viewnav entry's surface), the poll loop (refresh, pollLoop, getJson and pollSignal — timers plus a fetch stand-in, the biggest remaining rig), route() and the hashchange listener (the view-routing region — test/gui-client-boot.test.ts), openMenu's and closeMenus's own behavior (src/ui/gui/gui-client.ts), drawer's writers and closeDrawer (src/ui/gui/gui-client-drawer.ts), focusComposer's own focus and scroll path (src/ui/gui/gui-client-composer.ts), the composer's own promptInput keydown handling (test/gui-client-composer.test.ts) and the composer's "/"-hint markup if any (src/ui/gui/gui-page.ts).

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the waiting viewnav entry (test/gui-client-boot-viewnav.test.ts — the tab re-click listener) and of the waiting themetoggle entry (test/gui-client-boot-themetoggle.test.ts — the theme toggle): different statements of the same blob and different test files, no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. The waiting viewnav and themetoggle entries and the three landed boot-family entries (boot-dispatch, boot-delegates, boot-submit — each naming "the keyboard shortcuts" an out-of-scope future candidate) all name this seam. A PLANS-DONE grep for "keydown", "typing", "Escape", "focusComposer", "boot-keydown" and "keyboard shortcuts" classifies every hit: none concerns this listener — the hits are the build entry that removed the two one-time armAudio listeners (pointerdown and keydown — a since-removed listener, not this one; the blob's remaining `addEventListener("keydown"` occurs once), the composer's ArrowUp/ArrowDown history entry (promptInput's own keydown in gui-client-composer.ts), three landed boot-family entries' out-of-scope lists naming the keyboard shortcuts a future candidate, and "typing" in prose and text-input senses; the test/ listing finds no gui-client-boot-keydown file and no test file pinning the listener.

**Anchors verified at main 09930bb48.** The statements in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — `const typing = (el) => el instanceof Element && el.closest("input, textarea, select, [contenteditable]") !== null;` and the `document.addEventListener("keydown", (ev) => { … })` whose body is the Escape arm (`if (openMenu) { closeMenus(); return; }` then `if (drawer && !typing(ev.target)) { closeDrawer(); return; }`) and the `/` arm (`if (ev.key === "/" && !typing(ev.target) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { ev.preventDefault(); focusComposer(); }`) — sitting after the click delegates and before the themetoggle statement, outside the blob's only marked region (view-routing:start at its views section, view-routing:end after route()); the uniqueness counts (`const typing` ×1, `addEventListener("keydown"` ×1, `keydown` ×1, `openMenu` ×1, `closeMenus` ×1, `closeDrawer` ×1 and `focusComposer` ×1 in the blob, so every injection anchor is unique; `Escape` ×2 — the doc comment and the handler's key test); openMenu's declaration and closeMenus (src/ui/gui/gui-client.ts — `let openMenu = null;` and `function closeMenus()`); drawer's declaration and closeDrawer (src/ui/gui/gui-client-drawer.ts — `let drawer = null;` and `function closeDrawer()`); focusComposer (src/ui/gui/gui-client-composer.ts); the blob header comment naming "the keyboard shortcuts (Escape closes the drawer, \"/\" focuses the composer)"; the composer's own promptInput keydown handler and its pins (src/ui/gui/gui-client-composer.ts, test/gui-client-composer.test.ts — a different surface); the zero-pin fact (test/ greps for "const typing", "focusComposer" and "Escape" find no file outside test/gui-client-composer.test.ts); and the UNCOMMITTED_TAIL extraction and new Function rig pattern (test/gui-client-backlog-file-payload.test.ts).

### Join the boot blob's poll refresh — GUI_CLIENT_BOOT_JS's `async function refresh()` statement (the guarded `getJson("/api/status", pollSignal())` fetch, the offline catch arm, the serverBuildSha record-and-reload branch, the per-view render dispatch, the lastEventKey refetch signal and the trailing `await refreshDrawer()`) — to the calls they drive: a new test extracts the statement from the boot blob the way test/gui-client-boot-themetoggle.test.ts extracts the themetoggle listener, rebuilds it in a new Function scope that declares the blob's five state lets and injects the fetch-and-render stand-ins, and fires refresh over scripted frames — pinning the good-frame paint and build record, the per-view dispatch, the offline arm's keep-the-last-good-frame replay, the stale-build reload, the event-tail refetch signal and the render-throw log that still refetches the drawer (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, poll-refresh half: the viewnav entry names "the poll loop (refresh, pollLoop, getJson and pollSignal)" an out-of-scope future candidate this entry takes, and the pollLoop and pollSignal halves already carry firing pins in test/gui.test.ts, so this entry takes the refresh statement alone; no test fires this statement — a test/ grep for "refresh()" finds only two comments, the pollLoop test's stub and the queued-editor prose — and its behavior is otherwise covered only indirectly: the pollLoop reschedule pin runs a stubbed refresh, the nine renderers are pinned one by one with hand-built literals, and test/gui-client-payload.test.ts's header comment describes this statement's render-throw log without pinning it — so deleting the statement or one of its arms freezes the dashboard on its first frame or paints broken frames over a dead server, with every suite green)

**Goal.** Close the poll-refresh seam: refresh() is the dashboard's liveness heart — the one-second chain the module doc promises ("the one-second /api/status poll that renders every view and reloads the page when the serving build moves") runs this statement per tick, and every view's paint, the offline alert's keep-the-last-good-frame replay, the stale-build reload and the event-driven refetch signal hang off it. Its two neighbors are pinned: pollLoop's reschedule chain ("the poll chain survives a rejected refresh — pollLoop always reschedules", test/gui.test.ts, runs pollLoop's own body against a rejecting refresh) and pollSignal's 15 s bound ("the dashboard's periodic fetches ride a bounded wait — pollSignal bounds the poll", the same file) — but refresh()'s own body fires nowhere and its text is matched nowhere (the test/gui.test.ts source-shape regexes pin only the `let lastStatus = null;` declaration line and the `lastStatus = d;` … `location.reload()` text span, never their behavior), so a one-sided change — dropping the offline arm, inverting the sha comparison, skipping the drawer refetch — freezes or corrupts the page with every suite green. This entry creates one test that extracts the statement from the served blob and fires it over scripted frames.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-refresh.test.ts. The rig follows the themetoggle entry's extraction pattern (test/gui-client-boot-themetoggle.test.ts lifts one statement out of GUI_CLIENT_BOOT_JS into a new Function scope): extract the statement with a regex anchored on its unique opener `async function refresh() {` (occurs once in the blob), closing non-greedily at the first `\n  }` — every block inside the body is indented four or more spaces, so the match lands on the statement's own close (verified against the blob: the extracted statement runs from the opener to `await refreshDrawer();` followed by the two-space close, and carries exactly one two-space close); assert the extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig the way clientRegion throws on a missing region. The statement sits outside the blob's only marked region (view-routing:start/end), so clientRegion cannot extract it — the rig regexes GUI_CLIENT_BOOT_JS directly, as the themetoggle and the viewnav and keydown entries' rigs do.

**The rig's state point.** refresh reads and writes five free state variables — lastStatus, offline, serverBuildSha and activeView (the blob's shared state, the `let` block in src/ui/gui/gui-client.ts) and lastEventKey (declared in the blob's own poll region) — and they must persist across calls: the offline arm replays the previous frame's lastStatus, the build-sha branch compares against the first frame's record, and the refetch signal compares against the previous frame's key. Function parameters cannot carry that persistence — a new Function parameter is re-bound from its argument on every call, resetting the state between frames — so the build declares the five as `let`s in the new Function body scope above the extracted statement (the same scope the statement runs in, so its reads and assignments land there), passes the statement's fourteen free functions and objects as parameters, and returns { refresh, state: () => ({ lastStatus, offline, serverBuildSha, activeView, lastEventKey }), setView: (v) => { activeView = v; } } — all rig code outside the extracted text. The extraction runs once; each arm builds its own rig.

**The stand-ins.** getJson: a queue of frame responders — each call shifts the next promise-or-rejection factory and records { path, signal }. pollSignal: returns the build's marker object and records each call. renderSidebar, renderAlerts, renderComposer, renderTeam, renderPendingQueue, renderPendingReviews, syncHistoryRoles, syncReportRoles: per-name recorders capturing the frame argument (the nine helpers' real bodies live in the spliced-in sections — gui-client-team.ts, gui-client-pending.ts, gui-client-pending-table.ts, gui-client-history.ts, gui-client-report.ts, gui-client-composer.ts — and stay pinned in isolation). onNewEvents: a recorder (the real one's throttled refetches stay out of scope). refreshDrawer: an async recorder. console: records error arguments. location: records reloads.

**Arms (six).**
1. **A good frame paints the open view and records the build.** activeView "team" (the rig's default); the frame { serverBuildSha: "sha-a", eventItems: [{ ts: 1, type: "merge", source: "x" }] } — getJson called once with "/api/status" and the pollSignal marker; renderSidebar, renderAlerts, renderComposer and renderTeam each called once with the frame; renderPendingQueue, renderPendingReviews, syncHistoryRoles and syncReportRoles never called; refreshDrawer awaited once; onNewEvents never called (the first frame records its tail without refetching); state reads lastStatus the frame, serverBuildSha "sha-a" and lastEventKey "1:merge:x" (the last item's ts:type:source join).
2. **The render dispatch follows activeView.** setView("pending") → renderPendingQueue and renderPendingReviews called with the frame, renderTeam not; setView("history") → syncHistoryRoles called; setView("usage") and setView("failures") → syncReportRoles called; renderSidebar, renderAlerts and renderComposer called on every view's frame.
3. **A rejected fetch keeps the last good frame.** refresh #1 answers the frame d1; refresh #2's getJson rejects — renderSidebar and renderAlerts each called with d1 (the stored frame, not null), renderComposer and renderTeam not called on that refresh, refreshDrawer not called, state reads lastStatus still d1 and offline true: the catch arm's three calls and its early return, the blob's "a failed poll keeps the last good frame and says so" contract.
4. **A newer serving build reloads before painting.** One rig, four frames: { serverBuildSha: null } paints and records nothing (the `if (d.serverBuildSha)` guard); { serverBuildSha: "sha-a" } records and paints (the null-then-record branch); "sha-a" again paints with no reload (the equality branch); { serverBuildSha: "sha-b" } calls location.reload once and calls no renderer on that refresh (the mismatch branch — reload before painting).
5. **A changed event tail refetches the views events move.** Frame 1's tail key records silently; frame 2's different tail (a different ts/type/source on the last item) fires onNewEvents exactly once; frame 3 repeating frame 2's tail fires nothing more (the `key !== lastEventKey` equality guard); lastEventKey tracks the last item's ts:type:source each frame.
6. **A throwing renderer is logged and the drawer still refetches.** refresh #1 good; on refresh #2 renderSidebar's stand-in throws — console.error receives "tumwater: render failed" and the error, renderAlerts and renderTeam are not called on that refresh, refreshDrawer is still awaited once (the await sits outside the render try/catch), the call resolves rather than rejects, and state reads lastStatus the frame (stored before the render try).

**Files touched.** A new test/gui-client-boot-refresh.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The six arms above, each an observable outcome: the stand-in call logs and the state accessor deep-equal the arms' stated values for the painted page format the dashboard serves. A one-sided change reddens this file: deleting or renaming the statement fails the extraction assert; dropping the catch arm's `offline = true` shows false in arm 3's state, and dropping its renderSidebar(lastStatus)/renderAlerts(lastStatus) pair or its early return makes arm 3 replay null or paint over the dead server; inverting or dropping the sha mismatch branch reddens arm 4 (a stale frame paints, or a same-build frame reloads); dropping the null-record guard reddens arm 4's first two frames; dropping the `lastEventKey !== null` first-frame guard reddens arm 5 (the first frame fires onNewEvents); dropping the `key !== lastEventKey` guard reddens arm 5's third frame; dropping the render try/catch reddens arm 6 (refresh rejects and refreshDrawer never runs); dropping the trailing `await refreshDrawer()` reddens arms 1 and 6 (the drawer recorder stays at zero); renaming the "/api/status" path reddens the getJson record's path pin. The renderers' own behavior, pollLoop's reschedule and pollSignal's bound stay pinned where they are pinned today (the gui-client-*.test.ts files and test/gui.test.ts), so this file pins only the statement's seam.

**Out of scope** (pinned in isolation, future candidates): the pollLoop reschedule chain and the pollSignal bound (both already carry firing pins in test/gui.test.ts), getJson's own guards (the non-JSON-body refusal pinned just above those two tests in test/gui.test.ts), the nine render/sync helpers' bodies (pinned one by one with hand-built literals and against the real statusPayload by test/gui-client-payload.test.ts), onNewEvents's own throttled refetches (refreshToday, fetchHistory, fetchReport, loadRoleRuns — the team surface), refreshDrawer's body (the drawer family), rerender()'s lastStatus replay, the blob's boot tail (composerHint, attachReportTip, route, refreshToday(true), pollLoop() — the view-routing run pins route()), and the source-shape pins in test/gui.test.ts (the declaration and reload regexes) — those stay; this file joins a firing seam beneath them.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the in-flight keydown entry (plan 5b5b9b0, whose build creates test/gui-client-boot-keydown.test.ts — a different statement of the same blob) and of the viewnav feature branch (cd97137, which removes its own entry and creates test/gui-client-boot-viewnav.test.ts): different statements, different test files, no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "boot-refresh", "pollLoop" and "refresh()" classifies every hit: boot-refresh finds 0 entries; the "refresh()" hits are the prompt-text seam entry and one build instruction naming refresh an injected stand-in or a flash-and-refresh arm, plus six TUI-pane build entries for the removed TUI's own refresh() — none fires the boot blob's statement; the "pollLoop" hits are the boot-family entries' out-of-scope lists naming the poll loop a future candidate and the names-guard build entries keeping `pollLoop` in the vocabulary allowlist — none fires this statement. The test/ listing finds no gui-client-boot-refresh file.

**Anchors verified at main 72565b4d.** The statement in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — `async function refresh()` occurs once in the blob, sitting after the themetoggle listener and the "// ---- the poll ----" region (rerender, lastEventKey, onNewEvents) and before pollLoop, outside the blob's only marked region (view-routing:start/end — clientRegion cannot extract it); the extraction's close anchor verified by simulation against the blob (one two-space close, the statement's own, ending `await refreshDrawer();`); the five state lets — lastStatus, serverBuildSha, offline, activeView in src/ui/gui/gui-client.ts's shared state block, lastEventKey in the blob's poll region; the fourteen free identifiers the body reaches — getJson and pollSignal (src/ui/gui/gui-client.ts), the nine render/sync helpers (gui-client-team.ts, gui-client-pending.ts, gui-client-pending-table.ts, gui-client-history.ts, gui-client-report.ts, gui-client-composer.ts), onNewEvents (the same poll region), refreshDrawer (src/ui/gui/gui-client-drawer.ts), console and location (globals); the "tumwater: render failed" console.error and the "a failed poll keeps the last good frame and says so" comment (the same statement); the existing firing pins and source-shape pins in test/gui.test.ts; and the themetoggle single-statement extraction precedent (test/gui-client-boot-themetoggle.test.ts).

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
