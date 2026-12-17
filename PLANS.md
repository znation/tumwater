# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Join the boot region's click-to-act dispatch — GUI_CLIENT_BOOT_JS's delegated `onClick((t, ev) => …)` statement's `t.closest("[data-act]")` → `runAct(act.dataset.act, act.dataset.arg || "")` call and its `[data-open]` sibling branch (the `!t.closest("#rolerows")` / `!t.closest("[data-rundetail]")` guards → `toggleRole(open.dataset.open)`) — to the calls they drive: a new test extracts the dispatcher statement from the boot blob the way test/gui-client-backlog-file-payload.test.ts extracts UNCOMMITTED_TAIL, runs it over ESC_LINE plus the click-delegate region with a document stand-in that captures the click handler and runAct/toggleRole recorders, and fires synthetic clicks — pinning the act/arg handoff including the `|| ""` fallback, the data-act-over-data-open precedence, the drawer expansion, and both drill-down exclusions (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's dispatcher surface: every landed act entry — cancel/retire, Save, Release/Move-to-top/Move-to-bottom, answer-record and the answer-draft entry — drives scope.runAct directly, and the landed answer-draft entry's out-of-scope list names "the run-act dispatcher's data-act click wiring" a future candidate; no test fires the dispatcher — a test/ grep for closest("[data-act]") finds only test/gui-client-composer.test.ts's painted link.dataset.act pin, the five test files importing GUI_CLIENT_BOOT_JS extract UNCOMMITTED_TAIL alone and never run the blob's top level, and the data-open expansion's #rolerows/[data-rundetail] exclusions are fired by nobody — so deleting the dispatcher statement, dropping the `|| ""` fallback, dropping preventDefault, breaking the data-act precedence return, or dropping either exclusion deadens the page's whole act surface with every suite green)

**Goal.** Close the dispatcher's seam: the dashboard's one delegated click bridge — GUI_CLIENT_BOOT_JS's `onClick((t, ev) => { const act = t.closest("[data-act]"); … })` statement — turns every painted `data-act` button into a runAct(act, arg) call (with the `|| ""` fallback when the attribute carries no arg) and, for clicks with no data-act ancestor, expands a `[data-open]` row into its drawer via toggleRole(open.dataset.open), skipping role rows (#rolerows) and history drill-down buttons ([data-rundetail]) whose own handlers own the click; no test fires it — every act entry in the family drives scope.runAct directly — so a one-sided shape change deadens the page's buttons and row drawers with every suite green. This entry creates one test that extracts the dispatcher statement from the served blob and fires synthetic clicks through it.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-dispatch.test.ts. The rig follows test/gui-client-backlog-file-payload.test.ts's boot-blob pattern: extract the dispatcher statement from GUI_CLIENT_BOOT_JS with a regex anchored on its unique `onClick((t, ev) => {` opening (the boot blob carries exactly one onClick call — a grep of src/ui/gui/gui-client-boot.ts finds one) and closing at the first `\n  });` (no line inside the handler's body starts with two spaces followed by `});`, so the non-greedy match lands on the statement's own close); assert the extraction is non-empty before building, so a rename or reformat that loses the match reddens the rig the way clientRegion throws on a missing region. code = [ESC_LINE, clientRegion("click-delegate"), extracted].join("\n") run through new Function with four injected free variables: document (a stand-in whose addEventListener records the click handler the click-delegate region's onClick registers), Element (the rig's own stub class — the guard the handler checks against, so synthetic targets must be instances of it), runAct and toggleRole (local recorders pushing their arguments). The handler body reaches nothing else: t.closest, ev.preventDefault, the two recorders. Each test fires the recorded handler with { target, preventDefault }, the target's closest(selector) answering from a per-test selector→answer map.

**Arms (six).**
1. **Act with arg.** A target whose closest("[data-act]") answers { dataset: { act: "mention", arg: "plans:1" } } and whose closest("[data-open]") answers null — runAct recorded exactly once with ("mention", "plans:1"), preventDefault called once, toggleRole never called.
2. **Act without arg.** A target whose data-act dataset carries act but no arg — runAct recorded with ("answer-record", "") — the `|| ""` fallback.
3. **Act beats open.** A target matching both closest("[data-act]") and closest("[data-open]") — runAct receives the act, toggleRole stays empty, preventDefault called exactly once (the branch's return).
4. **Open expands the drawer.** No data-act match; closest("[data-open]") answers { dataset: { open: "feature" } } with closest("#rolerows") and closest("[data-rundetail]") answering null — toggleRole recorded once with "feature", preventDefault once, runAct empty.
5. **Drill-down exclusions.** The same data-open click with closest("#rolerows") answering a stub (a roster row's own drill-down), and in a second run closest("[data-rundetail]") answering a stub (a history row's expansion button) — toggleRole and runAct stay empty and preventDefault is never called in either run.
6. **Inert click.** Neither closest matches — no recorder call and no preventDefault; and a target that is not an Element instance (the click-delegate region's instanceof guard) — the handler is a no-op on both recorders.

**Files touched.** A new test/gui-client-boot-dispatch.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The six arms above, each an observable outcome: the recorded runAct/toggleRole calls and preventDefault counts deep-equal the arms' stated values for the painted act/arg formats the family's own entries use ("mention"/"plans:1", "answer-record"/no arg). A one-sided change reddens this file: deleting or renaming the dispatcher statement fails the extraction assert; dropping the `|| ""` fallback makes arm 2 record undefined instead of ""; dropping the branch's return makes arm 3 call toggleRole; dropping either exclusion guard makes arm 5 expand the drawer; dropping preventDefault reddens arms 1–4; renaming the dataset.act/dataset.arg reads or runAct's arity fails the recorder pins; dropping the instanceof guard fails arm 6. The painted data-act/data-open surfaces stay pinned by their own entries' paint pins (test/gui-client-drawer.test.ts's entrybody pins, test/gui-client-pending.test.ts's data-open row pins), so paint and dispatch pin each side of the seam.

**Out of scope** (pinned in isolation, future candidates): runAct's own act branches (the family drives scope.runAct directly — the landed cancel/retire, Save, Release/Move-to-top/Move-to-bottom, answer-record and answer-draft entries, and the in-flight mention-act entry), the boot blob's Settings/doctor/salvage/issues document-level click and change handlers (source-regex pinned in test/gui-client-settings.test.ts), the keyboard shortcuts and theme toggle (same blob, outside the dispatcher statement), toggleRole's drawer behavior (test/gui-client-drawer.test.ts), onClick's own text-node guard in isolation (arm 6 covers it through this dispatcher), and the data-action row buttons' own handlers (test/gui-client-backlog-file-payload.test.ts fires them).

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the in-flight mention-act entry (test/gui-client-drawer-mention.test.ts) and of the pending picker-change entry (test/gui-client-pending-picker-change.test.ts) — different rig, no shared file, no src edit. A PLANS-DONE grep for "dispatcher" classifies every hit: the answer-draft entry's Goal and Out-of-scope (names "the run-act dispatcher's data-act click wiring" a future candidate — the gap this entry fills, not a pin of it), two run-act-region entries' prose (the dispatcher posts {} to /api/restart and /api/model-check — the runAct region's POST paths, a different surface), and the docs-cli-configure entry (cmdConfig's CLI dispatcher — unrelated); a grep for "gui-client-boot-dispatch" and "boot-dispatch" finds nothing, and the test/ listing finds no such file.

**Anchors verified at main a78e9f38.** The dispatcher statement (src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS, the single onClick call: `const act = t.closest("[data-act]"); if (act) { ev.preventDefault(); runAct(act.dataset.act, act.dataset.arg || ""); return; }` then `const open = t.closest("[data-open]"); if (open && !t.closest("#rolerows") && !t.closest("[data-rundetail]")) { ev.preventDefault(); toggleRole(open.dataset.open); }`); onClick and clickClosest (the click-delegate region, src/ui/gui/gui-client.ts — onClick registers on document and skips non-Element targets); runAct (the run-act region, src/ui/gui/gui-client-run-act.ts); toggleRole (src/ui/gui/gui-client-drawer.ts); the UNCOMMITTED_TAIL extraction and new Function rig pattern (test/gui-client-backlog-file-payload.test.ts); clientRegion/ESC_LINE (test/helpers/gui-client-scope.ts); and the data-open paint pins (test/gui-client-pending.test.ts's roster rows, test/gui-client-history.test.ts's data-rundetail row pins).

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
