# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the boot blob's two document submit listeners — GUI_CLIENT_BOOT_JS's two `document.addEventListener("submit", …)` statements (the settings-row listener's `clickClosest(ev, "form.settings-row")` → `saveSetting(form)` and the brief listener's `clickClosest(ev, "form.brief-form")` → `saveBrief(form)`, each behind its `if (form)` guard and its `ev.preventDefault()`) — to the calls they drive: a new test extracts each statement from the boot blob the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, runs them over ESC_LINE plus the click-delegate region with a document stand-in that captures the two submit handlers and saveSetting/saveBrief recorders, and fires synthetic submits — pinning the form handoff, the no-cross-route guards, preventDefault on matched submits only, and the click-delegate region's non-Element no-op (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's boot-delegate surface, submit half: the pending Settings-card delegates entry takes the blob's two document click listeners and its change listener and names "the two document submit listeners (form.settings-row → saveSetting and form.brief-form → saveBrief — the same rig pattern could join them later)" a future candidate this entry takes; the wiring is source-regex pinned but never fired — test/gui-client-settings.test.ts's "a submit on form.brief-form routes to saveBrief, and the settings listener is scoped to form.settings-row" assert.matches the clickClosest→saveX(form) order in the blob text and never runs a handler, pinning neither the "submit" event type, the `if (form)` guard, nor preventDefault; the five test files importing GUI_CLIENT_BOOT_JS extract UNCOMMITTED_TAIL alone (test/gui-client-backlog-file-payload.test.ts, test/gui-client-backlog-edit-payload.test.ts, test/gui-client-entry-actions-payload.test.ts, test/gui-client-entry-cancel-retire-payload.test.ts) or match its source regex (test/gui-client-settings.test.ts), test/gui-client-boot.test.ts runs only the view-routing and run-act regions via clientScope — the submit statements sit outside both marked regions — and the only test/ submit fires are the composer blob's own form-level listener in test/gui-client-composer.test.ts and test/gui-client-composer-payload.test.ts — so dropping the `if (form)` guard cross-routes every submit into saveSetting(null) and saveBrief(null), dropping preventDefault lets the page navigate on every Save, and re-typing or merging the two listeners deadens the Settings rows' and the Brief card's Save buttons with every suite green)

**Goal.** Close the boot blob's submit seam: the dashboard's two document-level submit listeners — GUI_CLIENT_BOOT_JS's `document.addEventListener("submit", …)` statements — route a painted form's submit to its save function: the settings-row listener calls saveSetting(form) (the config rows' one delegated save, gui-client-settings), the brief listener calls saveBrief(form) (the Brief card's own form class, so the settings listener never routes it), each behind an `if (form)` guard and an `ev.preventDefault()` that keeps the browser from navigating on a plain-form Save. Only the wiring text is pinned: test/gui-client-settings.test.ts's source-regex test assert.matches the clickClosest→saveX(form) order and never fires a handler, and saveSetting's and saveBrief's own behavior is pinned by driving the functions directly (the landed config-write and brief-write entries' rigs) — the document-level delegate seam between a painted form and those functions is fired by nobody. This entry creates one test that extracts both statements from the served blob and fires synthetic submits through them.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-submit.test.ts. The rig follows the boot-dispatch entry's extraction pattern and test/gui-client-backlog-file-payload.test.ts's UNCOMMITTED_TAIL precedent: extract each statement from GUI_CLIENT_BOOT_JS with a regex anchored on its unique first body line — `const form = clickClosest(ev, "form.settings-row");` for the settings listener and `const form = clickClosest(ev, "form.brief-form");` for the brief listener (each string occurs exactly once in the blob; the bare `document.addEventListener("submit", (ev) => {` openers are not unique — submit occurs twice — so the anchor is the body line and the match extends back to the opener immediately preceding it) — closing non-greedily at the first `\n  });` (no line inside either body starts with two spaces followed by `});`, so the non-greedy match lands on the statement's own close); assert each extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig the way clientRegion throws on a missing region. code = [ESC_LINE, clientRegion("click-delegate"), the two extracted statements].join("\n") run through new Function with injected free variables: document (a stand-in whose addEventListener records handlers by type — each build asserts it captured exactly two handlers, both under "submit", so the rig runs exactly the two extracted statements and pins their event type), Element (the rig's own stub class — the real clickClosest checks ev.target instanceof Element, so synthetic targets must be instances of it), and saveSetting and saveBrief recorders pushing their arguments into a per-name log. The handler bodies reach nothing else: clickClosest (the click-delegate region's real function over the stub targets' closest), ev.preventDefault, and the two recorders. Each test fires a recorded handler with { target, preventDefault }; the target's closest(selector) answers from a per-test selector→answer map and everything else answers null.

**Arms (four).**
1. **Settings-row submit saves the row's form.** Fire the settings listener's recorded handler with a target whose closest("form.settings-row") answers a form stub — saveSetting recorded exactly once with that stub, preventDefault called once, saveBrief's log empty.
2. **Brief-form submit saves the brief's form.** Fire the brief listener's recorded handler with a target whose closest("form.brief-form") answers a form stub — saveBrief recorded exactly once with that stub, preventDefault once, saveSetting's log empty.
3. **The listeners never cross-route.** Fire the settings handler over a brief-only target (closest("form.settings-row") answering null while closest("form.brief-form") answers a stub), and the brief handler over a settings-only target — no recorder call and no preventDefault in either run: the `if (form)` guards keep each listener off the other's form class (the brief listener's own comment: "its own form class, so the settings listener above never routes it to saveSetting").
4. **Inert submit and non-Element target.** Fire both handlers over a target whose closest answers null for both selectors — no recorder call, no preventDefault; then over a plain object that is not an Element instance (the click-delegate region's instanceof guard) — the handlers are no-ops on both recorders and do not throw.

**Files touched.** A new test/gui-client-boot-submit.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The four arms above, each an observable outcome: the build's captured-handler log and the preventDefault/recorder counts deep-equal the arms' stated values for the form classes the painted Settings view uses (`<form class='settings-row'>` rows and the Brief card's `<form class='brief-form'>`, pinned by test/gui-client-settings.test.ts's paint pins). A one-sided change reddens this file: dropping either `if (form)` guard makes arm 3 record saveSetting(null) or saveBrief(null) with preventDefault called; dropping either preventDefault reddens arms 1–2; re-typing a listener away from "submit" or merging the two into one handler reddens the build's exactly-two-submit-capture assert; renaming the saveSetting/saveBrief calls or the selector strings fails the extraction asserts or the recorder pins; dropping the clickClosest instanceof guard makes arm 4 throw on the non-Element target. The save functions' own behavior stays pinned by their own entries (the config-write and brief-write payload entries drive saveSetting/clearSetting and saveBrief as scope functions; test/gui-client-settings.test.ts pins their literal flashes), so delegate and function pin each side of the seam.

**Out of scope** (pinned in isolation, future candidates): saveSetting's own behavior (the exponent and JSON-or-literal arms, the config-set/config-unset POST pair and its flash — the landed config-write entry and test/gui-client-settings.test.ts's literal pins), saveBrief's own POST (the landed brief-write entry, test/gui-client-settings-brief-write-payload.test.ts, and the gui-endpoints POST /api/brief pin), clearSetting and the Clear click listener plus the cards click and change listeners (the pending Settings-card delegates entry's test/gui-client-boot-delegates.test.ts), the data-act/data-open dispatcher statement (the in-flight boot-dispatch entry's test/gui-client-boot-dispatch.test.ts), the viewnav tab click, the themetoggle click, the keyboard shortcuts and the poll loop (same blob, outside the two statements), onClick's own text-node guard in isolation (arm 4 covers the instanceof guard through these handlers), and the forms' markup itself.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the in-flight boot-dispatch entry (test/gui-client-boot-dispatch.test.ts — a different statement of the same blob), of the pending Settings-card delegates entry (test/gui-client-boot-delegates.test.ts — the blob's click and change listeners), and of the in-flight picker-change entry (test/gui-client-pending-picker-change.test.ts — a different view); no shared file, no src edit. A PLANS-DONE grep for "saveSetting", "saveBrief", "brief-form", "settings-row", "submit listener" and "document.addEventListener" classifies every hit: the stop-schedule POST join (the stop-control region's own onClick handler, not the boot blob), the config-write and brief-write payload entries and the unchanged-flash entry (drive saveSetting/clearSetting/saveBrief as scope functions — function-level pins, never through the boot blob's delegates), the composer prompt-send POST join and the composer defer removal (the composer-send blob's own form-level submit listener — a different blob), the issues/doctor/salvage/brief/principles card payload entries and the salvagecard build and two render entries (their "settings-row" hits are painted markup rows, not listeners), and one old test-plan line naming a saveSetting case in test/gui-client-settings.test.ts; none fires the boot blob's document submit delegates. A grep for "gui-client-boot-submit" and "boot-submit" finds nothing, and the test/ listing finds no such file.

**Anchors verified at main 2f97218e.** The two statements in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — the settings-row listener (`const form = clickClosest(ev, "form.settings-row"); if (form) { ev.preventDefault(); saveSetting(form); }`) and the brief listener (`const form = clickClosest(ev, "form.brief-form"); if (form) { ev.preventDefault(); saveBrief(form); }`); the opener counts (`document.addEventListener("submit", (ev) => {` ×2) and the anchor uniqueness (`clickClosest(ev, "form.settings-row")` and `clickClosest(ev, "form.brief-form")` ×1 each; `form.settings-row` ×2 in the blob — the submit listener and the Clear listener's `btn.closest("form.settings-row")`); clickClosest's instanceof-Element guard (the click-delegate region, src/ui/gui/gui-client.ts — `const t = ev.target instanceof Element ? ev.target : null; return t ? t.closest(selector) : null;`); saveSetting (src/ui/gui/gui-client-settings.ts's settings region) and saveBrief (src/ui/gui/gui-client-settings-cards.ts's settings-cards region — postJson("/api/brief", { prompt })); the source-regex pin (test/gui-client-settings.test.ts's "a submit on form.brief-form routes to saveBrief, and the settings listener is scoped to form.settings-row" and its `<form class='settings-row'>` count and brief-form paint pins); the five GUI_CLIENT_BOOT_JS importers' extraction-only or regex-match use and test/gui-client-boot.test.ts's clientScope over the view-routing and run-act regions; the UNCOMMITTED_TAIL extraction and new Function rig pattern (test/gui-client-backlog-file-payload.test.ts); and clientRegion/ESC_LINE (test/helpers/gui-client-scope.ts).

### Join the boot region's Settings-card document delegates — GUI_CLIENT_BOOT_JS's two `document.addEventListener("click", …)` statements (the Clear-row listener's `button[data-action='unset']` → `clearSetting(form)` behind its `btn.closest("form.settings-row")` null guard, and the cards listener's fourteen `button[data-action='…']` branches → fetchDoctor(), killOrphansClick(), dropBrokenPinsClick(), commitBacklogClick(), resyncInstallClick(), retireLeftoversClick(), archiveBacklogClick(), testNotify(), confirmRetire(retire.dataset.role), enableRole(enable.dataset.role), issueViewClick(issView.dataset.position), salvageApplyClick(salApply.dataset.position), salvageDropClick(salDrop.dataset.position), salvageViewClick(salView.dataset.position)) and its one `document.addEventListener("change", …)` statement (doctor-problems → toggleDoctorProblems(box.checked), doctor-grep → setDoctorGrep(docGrep.value), salvage-grep → setSalvageFilter(grep.value.trim()), issues-state → setIssuesFilter({ state: issState.value, grep: currentIssuesFilter().grep }), issues-grep → setIssuesFilter({ state: currentIssuesFilter().state, grep: issGrep.value.trim() })) — to the calls they drive: a new test extracts each of the three statements from the boot blob the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, runs them over ESC_LINE plus the click-delegate region (the real clickClosest) with a document stand-in that captures the listeners by type and a recorder for every function called, and fires synthetic events — pinning each button's recorder-and-argument handoff including the dataset.role and dataset.position reads, the Clear row's no-form guard, preventDefault on matched clicks only, and the change listener's raw doctor-grep, trimmed salvage-grep and filter-composition arms (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's boot-delegate surface: the boot-dispatch entry already in ## Planned names "the boot blob's Settings/doctor/salvage/issues document-level click and change handlers (source-regex pinned in test/gui-client-settings.test.ts)" out of scope as a future candidate, and this entry takes it; no test fires these delegates — the five test files importing GUI_CLIENT_BOOT_JS extract only its uncommittedTail function text or match its source regex (test/gui-client-settings.test.ts's assert.match pins name retire, salvage-apply, salvage-drop, salvage-view, salvage-grep, issues-view, doctor-rerun, doctor-grep and unset as source text), test/gui-client-boot.test.ts runs only the view-routing and run-act regions via clientScope — the document listener statements sit outside the marked regions — and the settings payload seams (test/gui-client-settings-issues-payload.test.ts, test/gui-client-settings-salvage-payload.test.ts) drive fetchIssues, setIssuesFilter, issueViewClick and setSalvageFilter as scope functions directly — so deleting a branch, dropping preventDefault, breaking a dataset read, or dropping the trim or a composition read deadens the Settings cards' buttons and filters with every suite green)

**Goal.** Close the Settings-cards delegate seam: the dashboard's Settings view routes its card controls through three document-level listeners in the boot blob — one click listener for the config rows' Clear buttons, one click listener for the fourteen Health/Salvage/issues card buttons, and one change listener for the five filter controls — each resolving the event target with the shared clickClosest and calling one settings function with the row's dataset or the control's value. No test fires them: the source-regex pins match the blob's text and the payload seams call the card functions directly, so a one-sided change deadens the cards' buttons and filters with every suite green. This entry creates one test that extracts the three listener statements from the served blob and fires synthetic events through them.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-delegates.test.ts. The rig follows the boot-dispatch entry's extraction pattern and test/gui-client-backlog-file-payload.test.ts's UNCOMMITTED_TAIL precedent: extract each statement from GUI_CLIENT_BOOT_JS with a regex anchored on the unique first line of its body — `button[data-action='unset']` for the Clear click listener, `button[data-action='doctor-rerun']` for the cards click listener, `input[data-action='doctor-problems']` for the change listener (each string occurs exactly once in the blob; the bare `document.addEventListener("<type>", (ev) => {` openers are not unique — click and submit each occur twice — so the anchor is the body line and the match extends back to the opener immediately preceding it) — closing non-greedily at the first `\n  });` (no line inside any of the three bodies starts with two spaces followed by `});`, so the non-greedy match lands on the statement's own close); assert each extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig the way clientRegion throws on a missing region. code = [ESC_LINE, clientRegion("click-delegate"), the three extracted statements].join("\n") run through new Function with injected free variables: document (a stand-in whose addEventListener records handlers by type — each build asserts it captured exactly two click handlers and one change handler, so the rig runs exactly the three extracted statements), Element (the rig's own stub class — the real clickClosest checks ev.target instanceof Element, so synthetic targets must be instances of it), and one recorder per called function (fetchDoctor, killOrphansClick, dropBrokenPinsClick, commitBacklogClick, resyncInstallClick, retireLeftoversClick, archiveBacklogClick, testNotify, confirmRetire, enableRole, issueViewClick, salvageApplyClick, salvageDropClick, salvageViewClick, clearSetting, toggleDoctorProblems, setDoctorGrep, setSalvageFilter, setIssuesFilter) plus currentIssuesFilter (a stub the composition arms seed) — each recording its arguments into a per-name log. The handler bodies reach nothing else: clickClosest (the click-delegate region's real function over the stub targets' closest), ev.preventDefault, and the recorders. Each test fires a recorded handler with { target, preventDefault }; the target's closest(selector) answers from a per-test selector→answer map (stubs carrying the dataset/value/checked fields the branch reads, and their own closest answering further selectors) and everything else answers null.

**Arms (eight).**
1. **Cards listener, every button.** For each of the fourteen `button[data-action='…']` selectors, fire the cards click handler with a target whose closest answers a stub for that selector alone — the eight no-argument buttons (doctor-rerun, doctor-kill-orphans, doctor-drop-broken-pins, doctor-commit-backlog, doctor-resync-install, doctor-retire-leftovers, doctor-archive-backlog, notify-test) record their own function called once with no arguments; retire records confirmRetire("feature") and enable records enableRole("feature") from dataset.role "feature"; issues-view, salvage-apply, salvage-drop and salvage-view record their click function with dataset.position "3". Each fire is a fresh event: exactly one recorder call, preventDefault once, the other thirteen recorders empty.
2. **Clear click, with and without its form.** The Clear-row listener's target answers closest("button[data-action='unset']") with a stub whose own closest("form.settings-row") answers a form stub — clearSetting records that form once and preventDefault once; a second run whose stub's closest("form.settings-row") answers null records nothing and never preventDefaults (the no-form guard).
3. **Cards listener, inert click.** A target whose closest answers null for every selector — no recorder call, no preventDefault.
4. **Non-Element target.** A target that is not an Element instance — the real clickClosest's instanceof guard makes the cards handler a no-op: no recorder call, no preventDefault.
5. **Problems-only checkbox.** Fire the change handler with a target answering closest("input[data-action='doctor-problems']") with { checked: true } — toggleDoctorProblems records true.
6. **Doctor grep stays raw.** closest("input[data-action='doctor-grep']") answering { value: "  pin  " } — setDoctorGrep records "  pin  " verbatim; the change listener never trims this one.
7. **Salvage grep trims.** closest("input[data-action='salvage-grep']") answering { value: "  patch  " } — setSalvageFilter records "patch".
8. **Issues filters compose.** With currentIssuesFilter seeded to { state: "all", grep: "kept" }, closest("select[data-action='issues-state']") answering { value: "open" } records setIssuesFilter({ state: "open", grep: "kept" }) — the pick keeps the search text; with currentIssuesFilter seeded to { state: "open", grep: "kept" }, closest("input[data-action='issues-grep']") answering { value: "  word  " } records setIssuesFilter({ state: "open", grep: "word" }) — the search keeps the pick and trims.

**Files touched.** A new test/gui-client-boot-delegates.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The eight arms above, each an observable outcome: the recorded calls and preventDefault counts deep-equal the arms' stated values for the painted data-action formats the cards' builders use (test/gui-client-settings.test.ts's row pins name data-action='salvage-apply' data-position='1' and the two-click confirm forms). A one-sided change reddens this file: deleting or renaming a branch's selector fails the extraction assert or the arm records nothing; dropping preventDefault reddens arms 1–2; breaking confirmRetire's/enableRole's dataset.role reads or the three position reads records undefined; dropping the Clear listener's closest("form.settings-row") guard reddens arm 2's second run; dropping the change listener's .trim() reddens arms 7–8 while arm 6 stays green; swapping the composition reads (state from the grep arm, grep from the state arm) reddens arm 8. The cards' paint stays pinned by test/gui-client-settings.test.ts's builder pins and the settings payload seams' served-document pins, and the card functions' own behavior stays pinned by those same files — this file pins only the delegates' routing.

**Out of scope** (pinned in isolation, future candidates): the two document submit listeners (form.settings-row → saveSetting and form.brief-form → saveBrief — the same rig pattern could join them later), the data-act/data-open dispatcher statement (the boot-dispatch entry's test/gui-client-boot-dispatch.test.ts), the viewnav tab click, the themetoggle click, the keyboard shortcuts and the poll loop (same blob, outside the three statements), the card functions' own behavior (src/ui/gui/gui-client-settings-cards.ts's fetchDoctor, setDoctorGrep, toggleDoctorProblems, setSalvageFilter, the three salvage clicks, enableRole, confirmRetire, killOrphansClick, dropBrokenPinsClick, commitBacklogClick, resyncInstallClick, retireLeftoversClick, archiveBacklogClick, currentIssuesFilter, setIssuesFilter, issueViewClick and src/ui/gui/gui-client-settings.ts's saveSetting, clearSetting, testNotify — test/gui-client-settings.test.ts's literal pins and the settings payload seams' served-document pins), onClick's own guard (the click-delegate region), and the cards' markup.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the boot-dispatch entry (its build creates test/gui-client-boot-dispatch.test.ts, a different statement of the same blob) and of the in-flight picker-change entry (test/gui-client-pending-picker-change.test.ts — different view, different rig); no shared file, no src edit. A PLANS-DONE grep for "document-level", "delegated" and "document.addEventListener" classifies every hit: the stop-schedule POST join (the stop-control region's own onClick handler in src/ui/gui/gui-client-operator.ts, not the boot blob), the composer POST join (the composer-send blob's submit listener), the drawer-payload entry's done notes ("document-level assertions" = served-document field reads), the salvage-view feature build (which wires salvage-view into this very cards listener — a build instruction, never a fire), and a composer change instruction (the promptform submit listener); none fires the boot blob's document click/change delegates. A grep for "gui-client-boot-delegates" and "boot-delegates" finds nothing, and the test/ listing finds no such file.

**Anchors verified at main 49e3d542b.** The three statements in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — the Clear click listener (`const btn = clickClosest(ev, "button[data-action='unset']"); const form = btn ? btn.closest("form.settings-row") : null; if (form) { ev.preventDefault(); clearSetting(form); }`), the cards click listener (fourteen `if (clickClosest(ev, "button[data-action='…']"))` branches, the last four reading dataset.role or dataset.position), and the change listener (five branches, currentIssuesFilter() read in both issues arms); the opener counts (`document.addEventListener("click", (ev) => {` ×2, `"submit"` ×2, `"change"` ×1) and the anchor uniqueness (`button[data-action='unset']`, `button[data-action='doctor-rerun']`, `input[data-action='doctor-problems']` ×1 each; `form.settings-row` ×2 — the submit listener and the Clear listener's closest call); clickClosest and onClick (the click-delegate region, src/ui/gui/gui-client.ts — clickClosest's instanceof-Element guard and closest narrowing); the UNCOMMITTED_TAIL extraction and new Function rig pattern (test/gui-client-backlog-file-payload.test.ts); clientRegion/ESC_LINE (test/helpers/gui-client-scope.ts); the card functions' homes (src/ui/gui/gui-client-settings-cards.ts and src/ui/gui/gui-client-settings.ts); and the pins that cover the cards' halves without firing the delegates (test/gui-client-settings.test.ts's source-regex pins, test/gui-client-settings-issues-payload.test.ts and test/gui-client-settings-salvage-payload.test.ts).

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
