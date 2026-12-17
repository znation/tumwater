# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the boot region's viewnav tab re-click listener — GUI_CLIENT_BOOT_JS's `$("viewnav").addEventListener("click", …)` statement (the `clickClosest(ev, "a.tab")` lookup, the `a && a.getAttribute("href") === location.hash` guard, and the `ev.preventDefault()` + `switchView(location.hash.slice(1))` pair) — to the calls they drive: a new test extracts the statement from the boot blob the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, runs it over ESC_LINE plus the click-delegate region with a $ stand-in that captures the nav's click handler, plus location/switchView/Element injections, and fires synthetic clicks — pinning the re-click handoff (preventDefault plus switchView on the hash without its `#`), the different-tab pass-through, the no-anchor inert click, and the click-delegate region's non-Element no-op (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, viewnav half: the in-flight boot-submit and boot-delegates entries both name "the viewnav tab click" an out-of-scope future candidate this entry takes; no test pins this listener at all — a test/ grep for "viewnav" and "a.tab" finds no file, so unlike the settings delegates (source-regex pinned in test/gui-client-settings.test.ts) and the dispatcher (named a future candidate by the landed answer-draft entry) this statement has neither a firing test nor even a source pin; the five test files importing GUI_CLIENT_BOOT_JS extract UNCOMMITTED_TAIL alone or match its source regex, and test/gui-client-boot.test.ts runs only the view-routing and run-act regions via clientScope — this statement sits after view-routing:end — and its behavior is otherwise covered only indirectly: route()'s hashchange switch is pinned by the view-routing run's direct route() calls, and the tabs' markup by test/gui.test.ts's GUI_PAGE pin — so deleting the statement kills the re-click refetch silently (a same-hash anchor fires no hashchange, so nothing calls switchView), dropping the `a &&` guard throws on any nav click that is not on an anchor, dropping the href comparison dead-ends every other tab (preventDefault stops the hash from changing, so route() never runs), and dropping `.slice(1)` hands switchView "#settings" — no VIEWS key — which falls back to the Team view with every suite green)

**Goal.** Close the tab re-click seam: the dashboard's view tabs are plain `#fragment` links, and GUI_CLIENT_BOOT_JS's `$("viewnav").addEventListener("click", …)` statement is the half of the contract that makes re-clicking the open tab work — the blob's own route() comment promises "re-clicking the open tab refetches its data", and a same-hash anchor fires no hashchange, so without this listener the open tab's refetch never happens; clicking a different tab must fall through to the browser's native navigation, which route() (the view-routing region) then handles. No test pins the statement at all — it fires nowhere and its text is matched nowhere — so a one-sided change deadens the view nav's re-click half, or dead-ends every other tab, with every suite green. This entry creates one test that extracts the statement from the served blob and fires synthetic clicks through it.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-viewnav.test.ts. The rig follows the boot-dispatch entry's extraction pattern and test/gui-client-backlog-file-payload.test.ts's UNCOMMITTED_TAIL precedent: extract the statement from GUI_CLIENT_BOOT_JS with a regex anchored on its unique body line `const a = clickClosest(ev, "a.tab");` (`a.tab` occurs exactly once in the blob) — the match extends back to the opener immediately preceding it, `$("viewnav").addEventListener("click", (ev) => {` (also unique — `viewnav` occurs once) — and closes non-greedily at the first `\n  });` (the body's two lines are indented four spaces, so the non-greedy match lands on the statement's own close); assert the extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig the way clientRegion throws on a missing region. code = [ESC_LINE, clientRegion("click-delegate"), the extracted statement].join("\n") run through new Function with injected free variables: $ (a stand-in whose per-id element record's addEventListener captures the handler — the build asserts it captured exactly one handler, under "click", for "viewnav", so the rig runs exactly the extracted statement), location (a stand-in whose hash each test sets, the statement reading it twice — the guard's comparison and switchView's argument), switchView (a recorder pushing its argument), and Element (the rig's own stub class — the real clickClosest checks ev.target instanceof Element, so synthetic targets must be instances of it). The handler body reaches nothing else: clickClosest (the click-delegate region's real function over the stub target's closest), the anchor stub's getAttribute, ev.preventDefault, and the switchView recorder. Each test fires the captured handler with { target, preventDefault }; the target's closest("a.tab") answers an anchor stub (or null) and everything else answers null.

**Arms (four).**
1. **Re-clicking the open tab refetches it.** location.hash "#settings"; the target's closest("a.tab") answers an anchor stub whose getAttribute("href") answers "#settings" — preventDefault called once and switchView recorded exactly once with "settings", the hash without its `#` — the refetch half of the blob's "re-clicking the open tab refetches its data" comment (switchView's per-view fetches are pinned by the view-routing run).
2. **A different tab passes through.** location.hash "#history"; the anchor's getAttribute("href") answers "#team" — no preventDefault and switchView never called: the browser navigates, hashchange fires, and route() (pinned by test/gui-client-boot.test.ts's view-routing run) does the switch; the listener's guard keeps it off that path.
3. **Inert nav click.** The target's closest("a.tab") answers null — a click on the nav's own padding or a non-anchor child — the `a &&` guard holds: no preventDefault, no switchView call, and no throw (the guard dropped, `a.getAttribute` would throw on null).
4. **Non-Element target.** ev.target is a plain object that is not an Element instance — the real clickClosest's instanceof guard answers null — the handler is a no-op and does not throw.

**Files touched.** A new test/gui-client-boot-viewnav.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The four arms above, each an observable outcome: the captured-handler log and the preventDefault/switchView counts deep-equal the arms' stated values for the painted tab format the page serves — six `<a href="#<view>" id="tab-<view>" class="tab">` links inside `<nav class="side-nav" id="viewnav">` (src/ui/gui/gui-page.ts), pinned by test/gui.test.ts's `href="#team" id="tab-team"` and id/href pair pins. A one-sided change reddens this file: deleting or renaming the statement fails the extraction assert; dropping the `a &&` guard makes arm 3 throw on the null anchor; inverting or dropping the href comparison reddens arm 2 (a different-tab click would preventDefault, the hash would never change, and route() would never run — every other tab dead-ends); dropping `.slice(1)` makes arm 1 record "#settings", which switchView's VIEWS lookup cannot resolve and which the real page falls back to the Team view; renaming the switchView call or its single argument reddens the recorder pin. switchView's own behavior (tab active/aria-current toggles, the per-view fetches) stays pinned by test/gui-client-boot.test.ts's view-routing run and the tabs' markup by test/gui.test.ts, so this file pins only the listener's seam.

**Out of scope** (pinned in isolation, future candidates): the themetoggle click listener (the blob's `$("themetoggle")` statement — the data-theme flip, the matchMedia fallback and store("theme") — the same rig pattern could join it later), the keydown shortcuts (Escape closing the menu and drawer, "/" focusing the composer, behind the typing() guard), the poll loop (refresh, pollLoop, getJson and pollSignal), route() and the hashchange listener (the view-routing region — test/gui-client-boot.test.ts), switchView's own behavior, onClick's own guard (arm 4 covers the instanceof guard through clickClosest), and the nav's markup itself (src/ui/gui/gui-page.ts, pinned by test/gui.test.ts).

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the in-flight boot-dispatch entry (test/gui-client-boot-dispatch.test.ts — the dispatcher statement), of the in-flight boot-submit entry (test/gui-client-boot-submit.test.ts — the two submit listeners) and of the in-flight boot-delegates entry (test/gui-client-boot-delegates.test.ts — the click and change delegates): different statements of the same blob and different test files, no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. The in-flight submit and delegates entries both name "the viewnav tab click" an out-of-scope future candidate this entry takes. A PLANS-DONE grep for "viewnav", "a.tab", "re-click", "themetoggle" and "boot-viewnav" classifies every hit: none concerns this listener — the hits are a "pre-click paint" line about a served qa row preview, two wireClicks/data-step report entries and one build instruction naming clickClosest in the report region — and the test/ listing finds no gui-client-boot-viewnav file.

**Anchors verified at main 3eee07f9f.** The statement in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — `$("viewnav").addEventListener("click", (ev) => { const a = clickClosest(ev, "a.tab"); if (a && a.getAttribute("href") === location.hash) { ev.preventDefault(); switchView(location.hash.slice(1)); } });` — sitting between view-routing:end and the two submit listeners; the uniqueness counts (`viewnav` ×1 and `a.tab` ×1 in the blob, so both the opener and the body-line anchor are unique; the four `addEventListener("click"` openers in the blob are this statement, the two document delegates and the themetoggle); clickClosest's instanceof-Element guard and closest narrowing (the click-delegate region, src/ui/gui/gui-client.ts); switchView and route()'s "re-clicking the open tab refetches its data" comment (the view-routing region, the same blob); the tabs' markup and the nav element (src/ui/gui/gui-page.ts — `<nav class="side-nav" id="viewnav">` and the six `tab-<view>` anchors) and its pins (test/gui.test.ts's `href="#team" id="tab-team"` assert and id/href pair loop); the view-routing run that calls route() directly and never fires a hashchange (test/gui-client-boot.test.ts — a grep for "hashchange" in that file finds none); the UNCOMMITTED_TAIL extraction and new Function rig pattern (test/gui-client-backlog-file-payload.test.ts); and clientRegion/ESC_LINE (test/helpers/gui-client-scope.ts).

### Join the boot blob's themetoggle click listener — GUI_CLIENT_BOOT_JS's `$("themetoggle").addEventListener("click", …)` statement (the `data-theme` attribute read with its `matchMedia("(prefers-color-scheme: dark)")` fallback, the `current === "dark" ? "light" : "dark"` flip, the `setAttribute("data-theme", next)` write and the `store("theme", next)` persist) — to the calls it drives: a new test extracts the statement from the boot blob the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, runs it with $ / document / matchMedia / store stand-ins, and fires the captured click handler — pinning both flip directions, the system-preference fallback and its verbatim query, the attribute write and the store handoff (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, theme half: the in-flight boot-submit and boot-delegates entries and the waiting viewnav entry each name "the themetoggle click" an out-of-scope future candidate this entry takes; no test pins this listener at all — a test/ grep for "themetoggle", "data-theme", "prefers-color-scheme" and "tumwater-theme" finds no file, so unlike the settings delegates (source-regex pinned in test/gui-client-settings.test.ts) this statement has neither a firing test nor a source pin; the five test files importing GUI_CLIENT_BOOT_JS extract UNCOMMITTED_TAIL alone or match its source regex, test/gui-client-boot.test.ts runs only the view-routing and run-act regions via clientScope, and the landed boot-dispatch entry fires only the dispatcher statement — this statement sits after the keydown listener, outside every marked region — so deleting it leaves the painted theme button listening for nothing, inverting the ternary deadens the toggle (each theme flips to itself), dropping the matchMedia fallback makes every unset-theme toggle land on dark regardless of the system preference, and dropping store("theme") breaks the round trip with the page's pre-paint script — the choice reverts on every reload — with every suite green)

**Goal.** Close the theme-toggle seam: the dashboard paints one `#themetoggle` button (src/ui/gui/gui-page.ts's "Switch between light and dark" icon button), and GUI_CLIENT_BOOT_JS's `$("themetoggle")` click listener is its whole behavior — read the current theme (the `data-theme` attribute, falling back to the system `prefers-color-scheme` when unset), flip it, write `data-theme` on `document.documentElement`, and persist the choice through `store("theme", …)` so the page's pre-paint script re-applies it on the next load. The boot blob's own header comment promises "the theme toggle", and no test pins the statement at all — it fires nowhere and its text is matched nowhere — so a one-sided change deadens the toggle, ignores the system preference, or loses the choice across reloads with every suite green. This entry creates one test that extracts the statement from the served blob and fires the captured handler through it.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-themetoggle.test.ts. The rig follows the family's extraction precedent (test/gui-client-backlog-file-payload.test.ts's UNCOMMITTED_TAIL): extract the statement from GUI_CLIENT_BOOT_JS with a regex anchored on its unique opener `$("themetoggle").addEventListener("click", () => {` (`themetoggle` occurs exactly once in the blob) closing non-greedily at the first `\n  });` (the body's lines are indented four spaces, so the non-greedy match lands on the statement's own close); assert the extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig. Unlike the viewnav entry's rig this statement needs no marked region and no ev plumbing — the handler takes no argument and reaches only four free variables — so code = the extracted statement, run through new Function with injected stand-ins: $ (a stand-in whose element record's addEventListener captures the handler — the build asserts it captured exactly one handler, under "click", for "themetoggle"), document (a stub whose documentElement records getAttribute/setAttribute over a per-key map the test seeds), matchMedia (a stub returning { matches } from a test-set value and recording its query string), and store (a recorder pushing its arguments). Each test fires the captured handler and reads the attribute map, the matchMedia log and the store log.

**Arms (five).**
1. **Light flips to dark and persists.** data-theme seeded "light" — after the click, setAttribute recorded ("data-theme", "dark"), store recorded exactly ("theme", "dark"), and matchMedia never called (the `||` short-circuit: a set attribute never consults the system).
2. **Dark flips to light.** data-theme seeded "dark" — setAttribute ("data-theme", "light"), store ("theme", "light").
3. **Unset theme follows the system dark.** No data-theme; matchMedia answers matches true — the fallback resolves current to "dark", so the click writes "light" and store ("theme", "light"); the matchMedia log's query is verbatim "(prefers-color-scheme: dark)".
4. **Unset theme follows the system light.** No data-theme; matches false — writes "dark", store ("theme", "dark").
5. **Any non-dark value flips to dark.** data-theme seeded "solarized" — the ternary's else arm: writes "dark", store ("theme", "dark") — only the exact string "dark" means light.

**Files touched.** A new test/gui-client-boot-themetoggle.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The five arms above, each an observable outcome: the attribute map, the matchMedia log and the store log deep-equal the arms' stated values after the captured handler fires. A one-sided change reddens this file: deleting or renaming the statement fails the extraction assert; inverting the ternary makes arms 1 and 2 record the same value written back (each theme flips to itself, the toggle deadens); dropping the `||` matchMedia fallback makes arms 3 and 4 record "dark" regardless of the system answer (current "" is not "dark", so next is always "dark"); rewording the matchMedia query reddens arm 3's verbatim pin; dropping the setAttribute write or writing anything but next reddens the attribute pin in every arm; dropping the store call, renaming its key, or passing anything but next reddens the store pin in every arm. store's and recall's own localStorage wrappers — the "tumwater-" prefix and the best-effort try/catch (src/ui/gui/gui-client.ts's DOM_JS region) and the pre-paint script's read side (src/ui/gui/gui-page.ts's inline head script) are separate surfaces this entry leaves for later.

**Out of scope** (pinned in isolation, future candidates): the keydown shortcuts (Escape closing the menu and drawer, "/" focusing the composer, behind the typing() guard), the poll loop (refresh, pollLoop, getJson and pollSignal), store's and recall's localStorage wrappers (src/ui/gui/gui-client.ts's DOM_JS region), the pre-paint script's read side (src/ui/gui/gui-page.ts's inline head script), the themetoggle button's own markup (src/ui/gui/gui-page.ts — a test/ grep for "light and dark" finds no pin) and the data-theme CSS rules (src/ui/gui/gui-styles.ts's palette blocks and the theme-sun/theme-moon icon swaps).

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the in-flight boot-submit entry (test/gui-client-boot-submit.test.ts — the two submit listeners), of the in-flight boot-delegates entry (test/gui-client-boot-delegates.test.ts — the click and change delegates) and of the waiting viewnav entry (test/gui-client-boot-viewnav.test.ts — the tab re-click listener): different statements of the same blob and different test files, no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. The in-flight submit and delegates entries and the viewnav entry all name "the themetoggle click" an out-of-scope future candidate this entry takes, and the landed boot-dispatch entry names "the keyboard shortcuts and theme toggle" the same. A PLANS-DONE grep for "themetoggle", "theme toggle", "data-theme", "matchMedia", "prefers-color-scheme" and "boot-themetoggle" classifies every hit: none concerns this listener — the single relevant hit is the boot-dispatch entry's out-of-scope list naming the theme toggle a future candidate, and the rest are the word "theme" in unrelated senses (scan themes, the kde-macos8.6-theme team, a prompt-instructions entry's "add dark mode" example); the test/ listing finds no gui-client-boot-themetoggle file and no test file pinning the listener.

**Anchors verified at main f7512111b.** The statement in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — `$("themetoggle").addEventListener("click", () => { const root = document.documentElement; const current = root.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); const next = current === "dark" ? "light" : "dark"; root.setAttribute("data-theme", next); store("theme", next); });` — sitting after the keydown listener and before the "// ---- the poll ----" comment, outside every marked region (the blob's only markers are view-routing:start/end); the uniqueness counts (`themetoggle` ×1, `store("theme"` ×1 and `matchMedia` ×1 in the blob, so the opener, the body-line and the query anchors are each unique; the four `addEventListener("click"` openers in the blob are the viewnav statement, the two document delegates and this one); store's definition and its "tumwater-" + key write (src/ui/gui/gui-client.ts's DOM_JS region — outside the boot blob, so the rig injects a recorder rather than a region); the pre-paint script that reads localStorage "tumwater-theme" and writes data-theme on load (src/ui/gui/gui-page.ts's inline head script); the button's markup (src/ui/gui/gui-page.ts — `<button type="button" class="icon-btn" id="themetoggle" title="Switch between light and dark" …>`); the data-theme CSS the attribute drives (src/ui/gui/gui-styles.ts — the shared DARK_TOKENS under `:root:not([data-theme="light"])` and `:root[data-theme="dark"]` and the theme-sun/theme-moon swaps); the blob header comment naming "the theme toggle" (src/ui/gui/gui-client-boot.ts's doc comment); the zero-pin fact (test/ greps for "themetoggle", "data-theme", "prefers-color-scheme", "tumwater-theme" and "light and dark" find no file); and the UNCOMMITTED_TAIL extraction and new Function rig pattern (test/gui-client-backlog-file-payload.test.ts).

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
