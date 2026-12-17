# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the run-act region's four plain-delegation branches — the `act === "role"`, `act === "close"`, `act === "budget"` and `act === "copy"` arms (each a one-line delegation — openRole(arg), closeDrawer(), openBudgetEditor(), copyText(arg) — the budget arm reading no arg) — to the calls they drive: a new test fires scope.runAct across the four acts and an unknown act over a recorder-injecting run-act rig, each fire recording exactly its one delegate call with its exact arg and touching no other (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's run-act delegation surface: the family has joined every POSTing and draft act — restart, reclaim, model-check, the entry acts, the six config editors, notes/lessons, mention, answer and answer-record — and the click-to-act dispatch itself (the landed dispatch entry, test/gui-client-boot-dispatch.test.ts), but the region's plain-delegation branches have no pin: a test/ grep for `runAct("role"`, `runAct("close"`, `runAct("budget"` and `runAct("copy"` finds no file, and a test/ grep for openBudgetEditor and copyText finds no line — so renaming a branch's act string deadens its painted button (the alert-actions shell's role/budget/copy buttons and the drawer-head close button) with every suite green, and each branch's one-call wiring is unpinned — this entry creates test/gui-client-run-act-delegates.test.ts and shares no file with the waiting Discard entry's)

**Goal.** The four branches are the dispatcher's plain doors: the team alerts' action buttons — act "role" from src/ui/team-alert-shared.ts's Open-<role> actions, act "budget" from src/ui/team-alert-status.ts's cap advisories, act "copy" from src/ui/team-alert-tail.ts's Copy-the-command action — all paint through src/ui/gui/gui-client-team.ts's alert-actions button shell (`data-act='" + esc(x.act) + "'`), and the drawer-head's close button (`data-act="close"` in src/ui/gui/gui-page.ts's page markup) arrives the same way; every one reaches the run-act region only through the boot dispatcher's `runAct(act.dataset.act, act.dataset.arg || "")` (src/ui/gui/gui-client-boot.ts). Each branch then delegates in one line and returns: role to openRole(arg) (src/ui/gui/gui-client-drawer.ts), close to closeDrawer() (the same file), budget to openBudgetEditor() (src/ui/gui/gui-client-operator.ts — the arm reads no arg, the alert actions carry none), copy to copyText(arg) (src/ui/gui/gui-client.ts — the clipboard write and its flash live in the core region, outside this entry). Nothing pins the wiring: no test fires these four acts, and openBudgetEditor and copyText have zero test/ mentions, so renaming or dropping a branch's act string, or rewiring it to the wrong delegate, deadens the painted button — the alert goes inert, the drawer's X stops closing — with every suite green. The region's fall-through for an unknown act is likewise unpinned: the chain ends without a default arm, and a regression that grew one (or made an earlier arm match loosely) would start answering acts nothing paints.

**Approach.** Test-only; one new file, test/gui-client-run-act-delegates.test.ts, on the boot pin's chain the restart/reclaim payload-seam files use: clientScope(["run-act"], ["runAct"], inject) from test/helpers/gui-client-scope.ts, injecting four recorders — openRole, closeDrawer, openBudgetEditor and copyText, each pushing its args into a per-name array. The fired branches reach nothing else: the region's other arms resolve their own free identifiers only when executed, and the four fired arms call only their delegate. Each test fires scope.runAct(act, arg) directly — the family's seam point — over the rig built once per test.

**Arms (five).**
1. **role.** runAct("role", "ci") — the arg the Open-<role> alert action's data-arg carries: openRole recorded once with "ci", the other three recorders empty.
2. **close.** runAct("close", "") — the drawer-head button's dispatcher-fed empty arg: closeDrawer recorded once, the others empty.
3. **budget.** runAct("budget", "plans:0") — a foreign arg over the act the cap advisories paint without one: openBudgetEditor recorded once (the arm reads no arg, so the foreign arg still opens the editor), the others empty.
4. **copy.** runAct("copy", "tumwater start") — the Copy-the-command action's arg: copyText recorded exactly once with "tumwater start", the others empty.
5. **An unknown act.** runAct("no-such-act", ""): all four recorders empty — the region falls through its chain and calls nothing, the no-default contract.

**Files touched.** test/gui-client-run-act-delegates.test.ts — one new file; no src, no shared-helper edit, no existing test's assertions change.

**Acceptance criteria.** Each arm an observable outcome: arms 1–4's fires record exactly their one delegate call — role with "ci", copy with "tumwater start", close and budget with no recorded arg — and leave the other three recorders empty; arm 5's fire records nothing at all. A one-sided change reddens this file: renaming or dropping a branch's act string makes its fire record nothing (runAct falls through the chain to the end); rewiring copy to copyText("") or to another delegate reddens arm 4's recording; growing a second call on any of the four arms reddens the others-empty assertion (the rig's recorders are the arms' whole reach); and growing a default arm or a loose earlier match reddens arm 5.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the four delegates' own bodies — openRole's drawer load and open-role guard (test/gui-client-drawer.test.ts's role-open path drives it through toggleRole), closeDrawer's reset (the drawer's scrim and close fires in the same file), openBudgetEditor's editor and the saveBudget POST it leads to (the landed budget-badge entry, whose rig drives the save side), and copyText's clipboard write, its "Copied: " / "The command is: " flashes and their navigator.clipboard stand-in (the core region, unpinned by name today — a future candidate); the `act === "resume"` branch — a src/ grep finds no data-act='resume' paint anywhere (the sidebar's Resume is #pausebadge, driven by the sidebar pause control's own listener — the landed sidebar-pause entry — and the role drawer's and role-row Resume buttons are rowactions), so the branch has no caller and stays unpinned as a dead-branch note for the clean role; the `act === "view"` branch — its `pendingDoctorScroll = true` assignment is boot-region state a run-act-only rig cannot observe (clientScope binds injected keys as parameters, and the assignment rebinds the parameter unobservably), and its location.hash half is the viewnav and switchView territory (test/gui-client-boot-viewnav.test.ts, test/gui-client-boot.test.ts); the dispatcher that feeds these branches (the landed click-to-act dispatch entry, test/gui-client-boot-dispatch.test.ts), the alert-actions shell's paint and the team tiles' feeds (the landed team-surface pins), the drawer-head close button's markup (gui-page.ts's page primitive, pinned by the page markup tests), and the server-side alert builders' action lists (test/team-alert-shared.test.ts, test/team-alert-status.test.ts, test/team-alert-tail.test.ts) — those stay; this file joins the delegation half beneath them.

**Independence and dedupe.** Standalone — creates one new test file and edits no src, no shared helper; independent of the waiting Discard entry (test/gui-client-backlog-edit-payload.test.ts — a different file, a different act surface: the edit form's silent close vs the dispatcher's plain doors), the only shared point with it being the END-of-##-Planned append the merge resolver takes. Greps at main 1c66ce3ee, each classified: `runAct("role"`, `runAct("close"`, `runAct("budget"` and `runAct("copy"` across test/ find no file — the near hits are the server-side alert builders' `{ act: "role" … }` literals in test/team-alert-shared.test.ts, test/team-alert-status.test.ts and test/team-alert-tail.test.ts (the builders' own action lists, not client act fires) and test/gui-client-boot-dispatch.test.ts's dispatcher fires of "mention"/"answer-record" (the dispatcher entry, not these branches); "openBudgetEditor" and "copyText" across test/ find no line; "setTeamPause(false)" across test/ finds two lines — test/gui-client.test.ts's operator-region rig's direct drive of the setTeamPause function and test/gui-client-pause-payload.test.ts's narrowed copy of that rig — both direct function fires, neither the runAct resume arm; a PLANS-DONE.md grep for `act === "role"`, `act === "close"`, `act === "budget"` and `act === "copy"` finds the glossary-rename note's "loop"→"role" mention and no entry pinning or firing these branches; no test file named for the run-act delegates exists (ls test/ finds no gui-client-run-act-delegates file).

**Anchors verified at main 1c66ce3ee.** The four branches in src/ui/gui/gui-client-run-act.ts's GUI_CLIENT_RUN_ACT_JS between // run-act:start and // run-act:end — `if (act === "role") { openRole(arg); return; }`, `if (act === "close") { closeDrawer(); return; }`, `if (act === "budget") { openBudgetEditor(); return; }`, `if (act === "copy") { copyText(arg); return; }` — the region's first four arms ahead of restart/reclaim/model-check, with the sibling `act === "resume"` arm (`setTeamPause(false)`) between budget and copy; the delegates' definitions — closeDrawer and openRole in src/ui/gui/gui-client-drawer.ts, openBudgetEditor in src/ui/gui/gui-client-operator.ts, copyText in src/ui/gui/gui-client.ts (`navigator.clipboard.writeText` beside its two flashes); the painted sources — src/ui/gui/gui-client-team.ts's alert-actions shell (`data-act='" + esc(x.act) + "' data-arg='" + esc(x.arg || "") + "'`) over the server alerts' act "role" (src/ui/team-alert-shared.ts), "budget" (src/ui/team-alert-status.ts) and "copy" (src/ui/team-alert-tail.ts), and the drawer-head close button (`data-act="close" title="Close (Esc)"`) in src/ui/gui/gui-page.ts; the boot dispatcher's `runAct(act.dataset.act, act.dataset.arg || "")` (src/ui/gui/gui-client-boot.ts); the rig — clientScope's region-and-injection build (test/helpers/gui-client-scope.ts) and the restart payload-seam file's boot-pin chain (test/gui-client-restart-payload.test.ts); and the resume branch's missing paint source — `grep -rn "'resume'" src/ui/gui/` finding only the rowaction buttons (gui-client-drawer.ts, gui-client-roles.ts) and the sidebar's #pausebadge control (gui-client-operator.ts).

### Pin the entry drawer's Discard act to the stop-and-refetch contract it implements — the run-act region's `act === "entry-edit-discard"` branch (the unconditional `stopEntryEdit(); refreshEntry(); return;` triple — the region's only refreshEntry reference — which reads no arg, unlike the entry-edit-save branch beside it that matches `entryEditing.key === arg` and returns on undefined) — to the closing behavior it implements: extend test/gui-client-backlog-edit-payload.test.ts with a discard rig beside editRig and fire runAct("entry-edit-discard", …) across the painted button's empty arg and a foreign key — each fire recording one stop then one refresh and asking and flashing nothing (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's entry-drawer act surface, discard half: the landed open edit-draft entry's out-of-scope line leaves "the discard act's run-act branch — stopEntryEdit plus a refresh fire, which no test fires yet, a separate run-act candidate" a named future candidate and this entry takes it — its built test pins only the Discard button's paint (test/gui-client-drawer-entry-edit.test.ts's form-markup assertion), the landed Save-act entry took the form's POST in the very file this entry extends, and the landed error-arm entry took the catch in test/gui-client-drawer-entry-payload.test.ts — this entry extends test/gui-client-backlog-edit-payload.test.ts, which no waiting or in-flight change touches)

**Goal.** The Discard button is the edit form's silent close: the run-act region's entry-edit-discard branch stops the draft (stopEntryEdit() — the drawer-entry region's one-line `entryEditing = null`) and refetches (refreshEntry()), and with the draft cleared the entry's normal view repaints where the form was. The branch reads no arg — the painted button carries no data-arg (the Save button beside it carries data-arg='file:index'), so the boot dispatcher's `act.dataset.arg || ""` fallback feeds the empty string on every real click — and posts nothing and flashes nothing. Nothing pins the branch: a test/ grep for "entry-edit-discard" finds one line at main 57a70eddd — the open edit-draft entry's form-markup paint assertion — and no test fires the act; every stopEntryEdit hit across test/ is a no-op injection beside a save-side pin (classified in Independence and dedupe below). Unpinned regressions: dropping the branch silences the button with every suite green; growing a key guard or a target resolution on the branch deadens the real click, whose arg is always ""; turning the act into a posted or flashed close asks the server where the contract is a silent local close; and the recorded stop-then-refresh order is the branch's written contract, pinned here so a reordering reddens the fire even though the live repaint settles the same either way.

**Approach.** Test-only; no src, no shared helper, and no existing test's assertions change. One file extended: test/gui-client-backlog-edit-payload.test.ts — the landed Save-act entry's file, the edit form's act surface — with a discardRig beside editRig: clientScope(["run-act"], ["runAct"], inject) from test/helpers/gui-client-scope.ts, injecting stopEntryEdit and refreshEntry as one shared order recorder (each pushes "stop" or "refresh" into a calls array), postAction as a path-recording stand-in, showFlash as a message recorder, and entryEditing seeded as { key: "plans:0", title: … } so a regression that grows a key guard reads the seeded draft and fails to match. The run-act region references refreshEntry only through this branch and the region's top level is declarations, so the injection set is the branch's whole reach — no lastStatus, $ or splitTitle stand-in is needed, and a discard that grew a box read or a flash call would throw on the undeclared identifier or record nothing, reddening the fires. Each test fires scope.runAct("entry-edit-discard", arg) directly — the family's seam point.

**Arms (two).**
1. **The painted button's empty arg.** scope.runAct("entry-edit-discard", "") — the arg the dispatcher's `|| ""` fallback feeds for the button's missing data-arg — over the seeded draft: calls deep-equal ["stop", "refresh"], asks empty, flashes empty.
2. **A foreign key closes the open draft the same way.** scope.runAct("entry-edit-discard", "bugs:1") over the draft keyed "plans:0": the same ["stop", "refresh"], asks and flashes empty — the branch reads no arg, so a stale or mismatched arg still closes the open draft (the form exists only over the open draft).

**Files touched.** test/gui-client-backlog-edit-payload.test.ts — one extended file; no src, no shared helper, no existing test's assertions change.

**Acceptance criteria.** Each arm an observable outcome: arm 1's fire records exactly one stop then one refresh — the stop recorded before the refresh, the branch's written order — with no recorded ask and no flash; arm 2's fire records the same pair whatever the arg. A one-sided change reddens this file: dropping the branch makes both fires record no calls (runAct falls through its chain to the end); swapping the pair inverts the recorded order; growing a key guard (`entryEditing.key === arg`) or a target resolution deadens the empty-arg fire and records nothing; adding a postAction or showFlash call records an ask or a flash; the save act's ask-side pins in this file stay green throughout — the discard rig injects its own recorders and edits none of editRig's.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the form's paint and open-and-hold lifecycle (the landed open edit-draft entry, test/gui-client-drawer-entry-edit.test.ts — its arm 1 pins the Discard button's data-act paint and its out-of-scope line scopes this branch out), the Save act's POST and its captured-title and blank-title guards (the landed Save-act entry, this file's own editRig), refreshEntry's own body — the served-document paints and the first-load error arm (the landed error-arm entry, test/gui-client-drawer-entry-payload.test.ts) and the normal-view repaint under a cleared draft (the open edit-draft entry's reopen arm) — stopEntryEdit's one-line body (the drawer-entry region), the dispatcher's `act.dataset.arg || ""` fallback (the landed dispatcher entry, test/gui-client-boot-dispatch.test.ts), the boot pins' entry-edit stand-in fires (test/gui-client-boot.test.ts), the role drawer's note/cap/quiet/instructions Discard buttons (test/gui-client-drawer.test.ts's own fires), closeDrawer's entryEditing reset (the drawer's close path), and the real refreshEntry repaint over the drawer rig — those stay; this file joins the act-firing seam beneath them.

**Independence and dedupe.** Standalone — extends one existing test file and edits no src, no shared helper; no waiting or in-flight change touches the file (PLANS.md ## Planned holds this entry alone after the append), the only shared point with any other entry being the END-of-##-Planned append the merge resolver takes. Greps at main 57a70eddd, each classified: "entry-edit-discard" across PLANS-DONE.md finds five matching lines, all inside the landed open edit-draft entry (### heading at line 8): its Goal (the renaming-would-deaden prose), its arm 1 (the paint assertion), its acceptance line (the renaming redden), its out-of-scope line (naming "the discard act's run-act branch — stopEntryEdit plus a refresh fire, which no test fires yet, a separate run-act candidate" — the candidate this entry takes) and its independence line (its own pre-build grep) — the namings and the paint pin, never an act fire. Across test/ it finds one line — the open edit-draft test's form-markup assertion (the paint side) — and no file fires the act. Across src/ it finds exactly two lines — the branch (src/ui/gui/gui-client-run-act.ts) and the painted button (src/ui/gui/gui-client-drawer-entry.ts). "stopEntryEdit" across test/ finds six lines across three files: the Save rig's doc comment and its no-op injection (test/gui-client-backlog-edit-payload.test.ts — this file, editRig injecting the no-op because the save branch's success callback is the branch's only caller and the rig drives the ask side), the boot pins' two no-op injections (test/gui-client-boot.test.ts's "entry-edit starts the form; entry-edit-save posts the edit unless the title is blank" and "entry-edit-save words an edited, unchanged and gone reply"), and the steer docs rig's two no-op injections (test/docs-cli-steer-backlog-drawer.test.ts's "the drawer's edit-save posts the typed title and body with the title captured when editing began") — all save-side stand-ins, none fires the discard branch. "refreshEntry" across test/ finds twenty lines across four files: the boot pin's no-op injection (test/gui-client-boot.test.ts), the drawer rig's DrawerScope type line (test/gui-client-drawer.test.ts), the open edit-draft entry's file (test/gui-client-drawer-entry-edit.test.ts — nine lines, its doc comment and open-path drive over the drawerScope rig, driving toggleEntry → startEntryEdit → refreshEntry directly, never through the act dispatcher) and the error-arm entry's file (test/gui-client-drawer-entry-payload.test.ts — nine lines, its doc comment and catch-arm fires) — none fires this branch through runAct.

**Anchors verified at main 57a70eddd.** The branch in src/ui/gui/gui-client-run-act.ts's GUI_CLIENT_RUN_ACT_JS between // run-act:start and // run-act:end — `if (act === "entry-edit-discard") { stopEntryEdit(); refreshEntry(); return; }` — the region's only refreshEntry reference (a grep of the region file finds the arm's single call), with the sibling entry-edit-save branch's captured-title guard (`entryEditing && entryEditing.key === arg` … `if (title === undefined) return;`) and the note-discard branch beside it (`stopNoteEdit(); return;` — the role drawer's close, no refetch); the painted button in src/ui/gui/gui-client-drawer-entry.ts's refreshEntry entryEditing branch — `data-act='entry-edit-discard'>Discard</button>` without data-arg, the Save button's `data-arg='" + esc(file + ":" + index) + "'` beside it — and stopEntryEdit's one-line body (`entryEditing = null`) and refreshEntry's entryEditing branch (the key match, the painted guard, the normal-view repaint under a cleared draft); the boot dispatcher's `runAct(act.dataset.act, act.dataset.arg || "")` (src/ui/gui/gui-client-boot.ts); the rig — test/gui-client-backlog-edit-payload.test.ts's editRig and its postAction record-and-answer shape, clientScope's region-and-injection build (test/helpers/gui-client-scope.ts); and the landed open edit-draft entry's paint pin (test/gui-client-drawer-entry-edit.test.ts's form-markup assertion).

### Pin the dashboard script's copyText clipboard-and-flash contract to the two flash messages it implements — the DOM_JS segment of src/ui/gui/gui-client.ts's `async function copyText(text)` (outside any marked region today — the segment's marked regions are click-delegate, panel-build and err-message — and its only caller is the run-act region's `act === "copy"` branch `copyText(arg)`) — to the outcome contract it implements: wrap copyText in its own `// copy-text:start`/`// copy-text:end` marker pair and add test/gui-client-copy-text.test.ts, which runs clientScope(["copy-text"], ["copyText"], …) over a rig injecting a showFlash recorder and a navigator stand-in and fires all three arms — a resolving clipboard write, a rejecting write, and the missing-clipboard LAN case — each fire recording exactly one flash: "Copied: <text>" when the write resolves, "The command is: <text>" when it fails, with the write receiving the exact fired text (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's core-clipboard surface: the stopped-team banner's "Copy the command" button is the dashboard's one clipboard act — src/ui/team-alert-tail.ts emits `{ label: "Copy the command", act: "copy", arg: "tumwater start" }`, painted through the alert-actions shell — its action shape is pinned by test/team-alert-tail.test.ts's actions deepEqual, the click-to-act dispatch is the landed dispatch entry, and the waiting run-act delegation entry pins only that the copy branch calls copyText(arg) over a recorder; the body has no pin: a test/ grep for copyText, clipboard, "Copied" and "The command is" finds no line, so a renamed flash string or a dropped catch reaches every dashboard viewer with every suite green — and the fallback arm is the common one for a LAN viewer, the `gui --all-interfaces` network case the README names, where a non-localhost origin has no navigator.clipboard; this entry's src change is two comment lines and its test file is new — the in-flight Discard entry extends test/gui-client-backlog-edit-payload.test.ts and the waiting delegation entry creates test/gui-client-run-act-delegates.test.ts, neither sharing a file with this entry)

**Goal.** The dashboard's one clipboard action must report its outcome honestly in the flash bar: the copied text under "Copied: " when the browser's clipboard write succeeds, and the command itself spelled out under "The command is: " when the write fails or the clipboard API is absent — the fallback wording a LAN viewer (a non-localhost origin under `gui --all-interfaces`, where navigator.clipboard does not exist) sees on every copy. No test fires copyText today.

**Approach.** Two comment lines in src plus one new test file.
1. src/ui/gui/gui-client.ts — wrap the copyText function in DOM_JS with a `// copy-text:start` … `// copy-text:end` marker pair: comment-only, no logic change, the same convention the segment's click-delegate, panel-build and err-message regions use.
2. test/gui-client-copy-text.test.ts — `clientScope(["copy-text"], ["copyText"], { showFlash: (m) => flashes.push(m), navigator: … })` over test/helpers/gui-client-scope.ts's clientScope, which binds the injected keys as the scope's free variables: the real showFlash stays out of scope (the family's recorder convention — no $ stand-in, no real flash timer left pending), and copyText's body reaches only navigator and showFlash. Three awaited fires of `copyText("tumwater start")` — the stopped banner's own arg:
   - resolving arm — navigator.clipboard.writeText records its argument and resolves: exactly one flash "Copied: tumwater start", the write called exactly once with "tumwater start";
   - rejecting arm — writeText rejects (Error("not allowed")): the awaited call resolves without throwing (the catch swallows) and yields exactly one flash "The command is: tumwater start";
   - missing-clipboard arm — a navigator stand-in with no clipboard property: the TypeError from `navigator.clipboard.writeText` is caught inside the async function and yields exactly one flash "The command is: tumwater start" — the absent API surfaces as the fallback wording, not a rejected promise or a blank flash.
   Expected strings are the contract's own literals from copyText's two showFlash calls ("Copied: " / "The command is: " plus the fired text — the wording is the operator-visible contract and the fallback's whole purpose), never computed by calling the code. A plausible bug the criteria catch: a swapped arm (the success wording painted on a rejected write) — each fire pins its exact string, so the two failure fires and the success fire cannot share a message.

**Files touched.** src/ui/gui/gui-client.ts (two marker-comment lines inside DOM_JS around copyText — comment-only); test/gui-client-copy-text.test.ts (new).

**Acceptance criteria.**
- Given a rig whose navigator.clipboard.writeText resolves, awaiting the rig's copyText("tumwater start") yields exactly one recorded flash message "Copied: tumwater start", and the rig's writeText recorded exactly one call with "tumwater start".
- Given a writeText that rejects, the awaited copyText resolves without throwing and yields exactly one flash "The command is: tumwater start".
- Given a navigator stand-in with no clipboard property, the awaited copyText yields exactly one flash "The command is: tumwater start" — the missing API reaches the operator as the fallback wording, not a rejection or a blank flash.
- The served script's logic is unchanged: the change's diff of src/ui/gui/gui-client.ts carries only the two added marker-comment lines.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the run-act "copy" branch's one-call delegation (the waiting run-act delegation entry, test/gui-client-run-act-delegates.test.ts — which injects copyText as a recorder and never runs the body); the painted button and its action shape (test/team-alert-tail.test.ts's stopped-banner actions deepEqual); the click-to-act dispatch (the landed dispatch entry, test/gui-client-boot-dispatch.test.ts); showFlash's own body — the flash element paint, the /^error/ class split and the 3500/7000ms clear timers (this rig injects showFlash as a recorder per the family's convention; a real-showFlash pin needs a $ stand-in and timer injection and stays a separate candidate); the server side of the copy action beyond its emitted shape (team-alert-tail.ts's stopped banner).

**Independence and dedupe.** Standalone — the src change is two comment lines and the test file is new; no waiting or in-flight change touches either file (the in-flight Discard entry extends test/gui-client-backlog-edit-payload.test.ts; the waiting run-act delegation entry creates test/gui-client-run-act-delegates.test.ts and edits no src; the only shared point with any other entry being the END-of-##-Planned append the merge resolver takes). Greps at main d9541d71a, each classified: "copyText" across test/ finds no line; across src/ finds exactly two — the definition (src/ui/gui/gui-client.ts, DOM_JS) and the run-act copy branch's call (src/ui/gui/gui-client-run-act.ts); "clipboard" across test/ finds no line (the one src-adjacent hit is test/paseo-plugin.test.ts's static audit entry forbidding `navigator.` under paseo-plugin/client/, a different surface); "Copied" and "The command is" across test/ find no line — in src/ the phrase exists only inside copyText's two flash strings. Across PLANS-DONE.md and BUGS-FIXED.md, "copyText|clipboard|Copied" finds zero lines in PLANS-DONE.md and two lines in BUGS-FIXED.md, both inside the one record "Model-written tick summaries and error text reached the operator's terminal unsanitized…" (### heading at line 7379): the heading itself and its Symptom line (line 7381) — both about terminal escape sequences (OSC 52 clipboard writes) on the CLI/TUI output path, not the dashboard's browser clipboard; no finished plan or fixed bug covers this surface.

**Anchors verified at main d9541d71a.** The copyText body in src/ui/gui/gui-client.ts's DOM_JS (const DOM_JS = String.raw at line 328; the function after // err-message:end and before the segment's trailing lastStatus declarations, outside every marked region — the segment's only markers are click-delegate, panel-build, err-message, and no test enumerates the marker set, so adding the copy-text pair changes no existing rig); the run-act copy branch `if (act === "copy") { copyText(arg); return; }` (src/ui/gui/gui-client-run-act.ts, the region's only copyText reference); the emission — src/ui/team-alert-tail.ts's stopped banner actions `[{ label: "Copy the command", act: "copy", arg: "tumwater start" }]` — and its pin (test/team-alert-tail.test.ts's `assert.deepEqual(alerts[0]?.actions, …)`); the alert-actions paint (src/ui/gui/gui-client-team.ts's `a.actions.map` button line); the rig — test/helpers/gui-client-scope.ts's clientScope/clientRegion (markers `// <name>:start`/`// <name>:end`; injected keys bound as new Function parameters, so an injected showFlash is not shadowed by the segment's own declaration when only the copy-text slice runs).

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
