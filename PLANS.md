# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the post-action band's unfired catch arm and close tail — `postAction`'s `catch (err) { flashError(err); return; }` path and its success tail's `closeMenus(); refresh();` pair in src/ui/gui/gui-client.ts's post-action region — to the POST-and-toast contract they implement: a new test runs the real err-message and post-action regions in one Function scope over a postJson that can reject and records flash text and call order, then fires postAction directly — asserting a rejected POST paints flashError's "error: <reason>" flash and returns without closing or refreshing, the string okMsg paints its literal, the function okMsg paints the served document's message or its fallback including postJson's null answer, and every success flashes, closes the menus, and refreshes in that order (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's core-feedback surface: postAction is the one POST-and-toast step every team and operator control shares — the card-actions region's Wake all/Reset counters listeners, the wake-later region's choice and cancel arms, the row-actions region's wake/pause-role/abort arms, and the backlog and pending regions' Inbox row and review controls all reach it — yet no test has ever run its catch arm: every rig that loads the real post-action region (test/gui-client-wake-payload.test.ts, test/gui-client-budget-keydown-save.test.ts, test/gui-client-pause-payload.test.ts, test/gui-client-abort-all-payload.test.ts, test/gui-client-card-actions-payload.test.ts and test/gui-client.test.ts's wake-later, rowAction and pause/stop rigs) injects a postJson that always resolves, and no test asserts the success tail: those rigs inject closeMenus and refresh as no-ops, and the only two that record them assert nothing their calls move — test/gui-client.test.ts's wake-later rig asserts closes.length, but the wake-later arm calls closeMenus() itself before postAction (src/ui/gui/gui-client-roles.ts's wake-later region), so the assert passes with postAction's tail dropped, and the rowAction rigs' refresh record is never read — so dropping the try/catch, replacing flashError with a raw showFlash, dropping the typeof-okMsg dispatch, dropping closeMenus() or refresh(), or swapping their order would ship green while a failed POST goes unreported across every control, a menu stacks atop the next one, or the page stays stale until the next poll; this entry's test file is new (test/gui-client-post-action.test.ts), edits no src and no existing test file, and shares no file with the menu-registry entry (merged to main 2285328b7 during this run) — its new test file is test/gui-client-menu-registry.test.ts and its src edit is a comment-only gui-client.ts marker pair this entry does not touch))

**Goal.** postAction is the dashboard's one POST-and-toast step: fire one POST, paint the outcome in the flash bar, close any open popover, and repaint. Its two unfired parts are the failure path — a rejected postJson must paint flashError's "error: <reason>" line and return without closing or refreshing — and the success tail — after the flash, closeMenus() then refresh(), in that order. A new test pins both through the real region bodies.

**Anchors verified at main 711d02a6, unchanged at dc2524b1e (the diff of every named file between the two is empty).** The post-action region (src/ui/gui/gui-client.ts, markers `// post-action:start` … `// post-action:end`, inside CORE_JS): `async function postAction(path, body, okMsg)` whose body is `let d; try { d = await postJson(path, body); } catch (err) { flashError(err); return; } showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg); closeMenus(); refresh();`. The err-message region below it: `errMessage(err, fallback)` = `err && err.message ? err.message : fallback` and `flashError(err)` = `showFlash("error: " + errMessage(err, String(err)))`. postJson sits just above the region and answers null when the server's reply is not JSON (its own `try { return await r.json(); } catch { return null; }`), so a function okMsg can receive null. The callers — the card-actions region's `$("wakeall")`/`$("resetall")` listeners pass function okMsgs (`(d) => serverMessage(d) ?? "…"`), the wake-later region's choice arm runs `closeMenus(); return postAction("/api/wake", …)`, and the row-actions, backlog and pending regions pass both forms. The rig pieces — clientScope/clientRegion (test/helpers/gui-client-scope.ts, which prepends ESC_LINE and the serverMessage const line beside the requested regions and returns the named declarations), and the record-and-answer postJson and showFlash-recorder conventions (test/gui-client-wake-payload.test.ts, test/gui-client-card-actions-payload.test.ts).

**Approach.** One new test file, no src edit: test/gui-client-post-action.test.ts calls clientScope(["err-message", "post-action"], ["postAction"], inject) — the real flashError and the real postAction in one scope — with postJson a controllable stand-in the test arms per drive with either a served document or a rejection, showFlash a recorder that also pushes "flash" into one shared order log, and closeMenus/refresh recorders pushing "close"/"refresh" into the same log. The scope's postAction is fired directly per drive (the region's own declaration; clientScope's names return it), each drive awaiting the call so the rejection settles inside the test. Five tests: the Error rejection, the non-Error rejection, the string-okMsg success, the function-okMsg success in both its served-message and null-answer arms, and the success order.

**Acceptance criteria.**
1. Given a postJson that rejects with Error("server said no"), the drive's postAction call resolves (no unhandled rejection), the flash recorder holds exactly ["error: server said no"], and the order log holds only ["flash"] — neither closeMenus nor refresh ran.
2. Given a postJson that rejects with the string "boom", the flash recorder holds exactly ["error: boom"] — the throw is named through String(err), not read for a .message.
3. Given a postJson that resolves { message: "ignored" } and a string okMsg "Team paused", the flash recorder holds exactly ["Team paused"] — the served document feeds no flash field on this path.
4. Given the function okMsg `(d) => serverMessage(d) ?? "every role woken"`: a postJson resolving { message: "woken" } flashes "woken"; a postJson resolving null — the answer postJson's JSON-parse catch returns — flashes "every role woken".
5. Given any success drive, the order log holds ["flash", "close", "refresh"] in that order — the flash first, one closeMenus call, one refresh call, in the region's order.

**A plausible bug this pins.** Dropping the try/catch turns criterion 1's rejection into an unhandled rejection — the drive's await rejects and no flash is painted. Replacing flashError(err) with showFlash(String(err)) fails criterion 1 ("error: Error: server said no"). Dropping the typeof-okMsg dispatch and always painting okMsg as a string fails criterion 4 (the flash carries the function's source text). Dropping closeMenus() or refresh() fails criterion 5's log; swapping their order fails criterion 5's sequence.

**Out of scope** (pinned elsewhere, or left as it is): showFlash's body and its timer arms (the landed show-flash entry); flashError's and errMessage's own bodies (loaded as the real region by test/gui-client-settings-brief-write-payload.test.ts over a showFlash recorder); the okMsg string and function paths through the real listeners (test/gui-client-pause-payload.test.ts's setTeamPause drives and test/gui-client-card-actions-payload.test.ts's wakeall/resetall drives — criteria 3–4 re-pin them one level up, at postAction itself, over the same contract); postJson's body (apiFetch and its JSON-parse catch — criterion 4 seeds the null answer directly); the wake-later arm's own closeMenus() call (test/gui-client.test.ts's wake-later pin); the closeMenus body, openPopover and the pointerdown listener (the menu-registry entry, merged 2285328b7 — a different band, a different new test file); and the post-action region's single-homing comment's shadowing scenario (a structural fact about splices, not a runtime behavior a test can fire).

**Independence and dedupe.** Standalone — creates test/gui-client-post-action.test.ts and edits no src and no existing test file. Greps at main 711d02a6, each classified: a test/ grep for the postJson injections of the six files that load the post-action region finds resolving stand-ins only (wake-payload's two rigs, budget-keydown-save, pause-payload's three rigs, abort-all-payload, card-actions-payload, and gui-client.test.ts's wake-later, rowAction and pause/stop rigs); a PLANS-DONE.md grep for "post-action" finds no entry pinning the region's catch arm or close tail — the landed show-flash entry's out-of-scope line leaves the okMsg line to "the payload seams' record-and-answer rigs", and the history-arms entry that landed today records "postAction's throw arm (apiFetch's flashError path)" under its out-of-scope line as a recorded future candidate, which this entry picks up; the menu-registry entry (merged to main 2285328b7 during this run) names the pointerdown band between show-flash:end and copy-text:start, not the post-action region, and its new test file (test/gui-client-menu-registry.test.ts) differs from this entry's; its out-of-scope line leaves "postAction's closeMenus call" to the post-action region's rigs — the very rigs this entry's anchors verify assert nothing the call moves — so the gap is this entry's, not a duplicate of that entry. No `requires` clause names this entry.

### Join the core's menu-registry band — the openMenu/closeMenus/pointerdown block between show-flash:end and copy-text:start in src/ui/gui/gui-client.ts — to the outside-click close contract it implements: wrap the band in a menu-registry marker pair (comment-only) and add a test that runs the band and the operator's shared-operator region in one Function scope with a listener-recording document stand-in, opens popovers through the real openPopover, then fires the pointerdown listener at outside, inside, non-Node and repeat targets — asserting the capture-phase registration, the outside click's remove/lastPaint-clear/onClosed tail and its close-once silence, the inside and non-Node silences, the fresh rig's no-menu silence, and the registry's one-open-menu close of the first popover (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's core band the landed show-flash and copy-text entries each left unmarked: the one-open-menu registry is the page's only popover machinery — the budget editor and the pause menu open through openPopover (src/ui/gui/gui-client-operator.ts's shared-operator region, which calls closeMenus first, then assigns openMenu = { root: wrap, close: … }), and the registry's pointerdown listener — `openMenu && ev.target instanceof Node && !openMenu.root.contains(ev.target)` → closeMenus(), capture true — is the only outside-click close beside the Escape branch — yet no test has ever run the band: a test/ grep for pointerdown finds zero lines (the only PLANS-DONE.md hits name the since-removed armAudio pointerdown listener and the show-flash entry's "block between the pairs" landmark), every rig that reaches closeMenus or openPopover injects them as stand-ins or takes them through a chain that never calls them (the wake-later, pause, budget and roles rigs' injections; the pause-payload rig's clientScope chain defines openPopover without returning or reaching it; the stop-schedule rig's openStopMenu fire runs the real openPopover but pins only its open path — that rig injects closeMenus as a no-op and never closes the menu), and the landed boot-keydown entry's Escape fire injects openMenu and closeMenus as state and recorder — so the real closeMenus body, the pointerdown listener and its three guards, and openPopover's close tail have never run, and dropping the listener, retyping its event, dropping its capture flag, the instanceof-Node guard, the root.contains check, closeMenus's no-menu guard, or openPopover's closeMenus()-first would ship green while the popovers never close on an outside click, close on an inside click, or stack one atop another; this entry's src change is two comment lines (the marker pair) and its test file is new (test/gui-client-menu-registry.test.ts), edits no existing test file, and shares no file with the in-flight history-arms entry's new test file or the pending pending-controls entry's new test file))

**Goal.** The core's menu-registry band is the page's one-open-menu registry: `let openMenu = null`, closeMenus's guard-and-close (`if (!openMenu) return;` then `m.close()`), and the capture-phase pointerdown listener that closes the open menu when a click lands outside its root. The opener is openPopover (the operator's shared-operator region): it calls closeMenus() first, builds the popover into the slot's wrap, and assigns `openMenu = { root: wrap, close: () => { pop.remove(); delete lastPaint[wrapId]; opts.onClosed(); } }` — so the registry's close path is the popover's removal, the slot's paint-cache drop and the opener's onClosed. The landed pins cover the paths beside the band — the boot dispatcher's onClick statement and its Element guard (boot-dispatch joins the dispatcher statement to the real onClick, asserts its one registered click handler, and fires a non-Element target through it), the Escape branch's menu-before-drawer order (boot-keydown — openMenu and closeMenus injected as state and recorder), and the menu close on a choice (the wake-later, pause and budget rigs — openPopover/closeMenus injected as stand-ins) — but the band itself has never run in any rig: the pointerdown listener is registered by no test (zero test/ hits), the real closeMenus body has never executed (every fire reaches an injected recorder — the stop-schedule rig injects it as a no-op), and the real openPopover runs only in the stop-schedule rig's openStopMenu fire, which pins its open path — the popover built into the slot — while its close tail has never run. Drop the pointerdown listener, retype its event, drop its capture flag, the instanceof-Node guard, the root.contains check, closeMenus's no-menu guard, or openPopover's closeMenus()-first, and the suite stays green while the budget-editor and pause-menu popovers never close on an outside click, close on an inside click, or stack one atop another.

**Approach.** One src edit — comment-only: wrap the band between `// show-flash:end` and `// copy-text:start` (the "// At most one popover (budget editor, pause menu) is open; a click outside it or Esc closes it." comment, `let openMenu = null;`, closeMenus and the pointerdown listener) in a `// menu-registry:start` / `// menu-registry:end` marker pair, following the show-flash and copy-text precedent for the segment's unmarked bands — the show-flash entry's independence line already names this block as the band between the pairs. One new test file, no other src edit: test/gui-client-menu-registry.test.ts builds one new Function in the boot-delegates rig idiom over ESC_LINE + clientRegion("click-delegate") + clientRegion("menu-registry") + clientRegion("shared-operator") — GUI_CLIENT_JS concatenates GUI_CLIENT_OPERATOR_JS, so clientRegion reaches openPopover's region exactly as the pause-payload rig's chain does — returning { openPopover, peekMenu: () => openMenu } (the peek closure over the reassigned `let`, which the shorthand-returning clientScope cannot observe; the click-delegate region rides the chain so the scope matches the served script's order, though no criterion fires through it). Injections: document records addEventListener's type, fn and capture flag and its createElement hands back pop stand-ins (className/setAttribute/innerHTML as plain setters, remove() a recorder); a NodeStub class, the fake targets being its instances; $ answering a per-test wrap stand-in (appendChild a recorder, contains over a test-held inside-node set); lastPaint a {} the test seeds with the slot's key. openPopover needs nothing further — its whole close path is the stand-ins' recorders.

**Files touched.** Edit: src/ui/gui/gui-client.ts — two comment lines (the menu-registry marker pair around the existing band). New: test/gui-client-menu-registry.test.ts. No existing test file edit.

**Acceptance criteria.** Surfaces, each an observable outcome:

1. **The pointerdown listener registers once, on document, in capture phase.** The rig's capture holds exactly one pointerdown listener, registered with the capture flag true — retyping the event or dropping the flag reddens this.
2. **An outside click closes the open popover exactly once.** With openPopover("slotA", …) having appended popA to wrapA and lastPaint seeded with slotA, firing the pointerdown listener at an outside target (a NodeStub instance wrapA's contains answers false for) records popA's remove(), deletes lastPaint's slotA key, runs the onClosed recorder once, and peekMenu() reads null; a second outside fire records nothing further — closeMenus's `if (!openMenu) return` guard.
3. **An inside click leaves the menu open.** Firing at a target wrapA's contains answers true for records no remove and no onClosed, and peekMenu() still reads the registration — a following outside fire closes it.
4. **A non-Node target leaves the menu open.** Firing at a plain object (not a NodeStub instance) records nothing — the `ev.target instanceof Node` guard.
5. **The registry holds one menu: opening a second closes the first.** openPopover("slotA", …) then openPopover("slotB", …) records slotA's pop remove and slotA's onClosed once each at the second call — openPopover's own closeMenus() first — and peekMenu() reads the second registration.
6. **A fresh rig's first pointerdown fire is silent.** With no menu opened, firing at an outside target records no remove and no onClosed and throws nothing — closeMenus's no-menu guard before any close runs.
7. **The change adds two comment lines and one test file and edits nothing else** (git diff shows the marker pair and the new file alone); the suite runs offline against the fake pi shim as before.

A one-sided change reddens this file: dropping the pointerdown listener or retyping its event fails criterion 1's capture; dropping its capture flag fails criterion 1's recorded flag; dropping the instanceof-Node guard fails criterion 4 (a plain-object target closes the menu); dropping the root.contains check fails criterion 3 (an inside fire closes the menu); dropping closeMenus's no-menu guard fails criterion 6 (the fire throws on the null menu) and criterion 2's second fire (a second close path runs); dropping openPopover's close tail fails criterion 2's remove/lastPaint/onClosed asserts; dropping openPopover's closeMenus() first fails criterion 5 (two registrations stack, slotA never closes).

**Out of scope** (pinned elsewhere, or left as it is): the boot dispatcher's onClick statement, its registered click listener and the instanceof-Element guard behind the non-Element fire (the landed boot-dispatch entry — stays); the Escape branch's menu-before-drawer order and the typing guard (the landed boot-keydown entry — stays, with closeMenus injected as a recorder); the menu close on a choice and the wake/pause/budget payloads' posts (the landed wake-later, pause and budget entries — stay, with openPopover/closeMenus injected); clickClosest's narrowing (the in-flight history-arms entry fires the arms' guards through it — stays); postAction's closeMenus call (the post-action region's rigs — stay); the popovers' own markup, cap validation and POST bodies (the landed cap-editor-open and pause pins — stays), the stop menu's open path — openStopMenu's build of the popover into the slot (test/gui-client-stop-schedule-payload.test.ts's openStopMenu fire — stays); the role pause/wake menus' and the drawer's own close paths (the same registry and the landed drawer entries — stay); onClick's per-call registration multiplicity across the page's five call sites — no test registers more than one handler — left as it is.

**Independence and dedupe.** Standalone — the src change is two comment lines in a band no other change touches, and the test file is new; the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes (the in-flight history-arms entry's append region and the pending pending-controls entry's edit region are both ahead of this tail). A grep for "menu-registry" and "gui-client-menu-registry" across PLANS.md, PLANS-DONE.md, test/, src/ and docs/ finds zero lines outside this entry's own text — the hits are this entry's heading, approach, files-touched and this line naming the region and file it coins — so neither name collides with an existing file, region or entry. Greps at main 667c8327, each classified: `pointerdown` across test/ finds zero lines — the only PLANS-DONE.md hits are the boot-keydown entry's independence line naming the since-removed armAudio pointerdown listener ("a since-removed listener, not this one") and the show-flash entry's independence line naming "the segment's openMenu/closeMenus/pointerdown block between the pairs" as the copyText entry's neighbor — neither pins the listener; `closeMenus` across test/ finds the ten rigs' injected recorders (test/gui-client.test.ts, gui-client-wake-payload, gui-client-pause-payload, gui-client-budget-payload, gui-client-budget-keydown-save, gui-client-card-actions-payload, gui-client-abort-all-payload, gui-client-enable-disable-payload, gui-client-stop-schedule-payload, docs-cli-control-actions) and the boot-keydown rig's state injection — no fire of the real body; `openPopover` across test/ finds six files — the injected stand-ins (budget-editor-open's recorder, docs-cli-control-actions's focus stub, card-actions-payload's no-op, the two wake-later rigs' `() => {}`), the pause-payload chain's shared-operator region definition, and the stop-schedule rig's openStopMenu fire, which runs the served openPopover for its open-path assert only (its own comment: "no stand-in can shadow it") while injecting closeMenus as a no-op — the close tail runs in no test; `openMenu` across test/ finds seven files' state injections (gui-client.test.ts, gui-client-wake-payload, gui-client-pause-payload, gui-client-budget-payload, gui-client-card-actions-payload, gui-client-stop-schedule-payload) and the boot-keydown rig's seeded state — no fire of the registry; PLANS.md's two Planned entries name the Pending and History cards' card-level surfaces only, and no pending-plans change adds or edits a core-band entry. The landed show-flash entry's marker pair sits directly above this band and the copy-text entry's directly below — comment-only, no hunk overlap with either landed test file.

**Anchors verified at main 667c8327.** The band — src/ui/gui/gui-client.ts between `// show-flash:end` and `// copy-text:start`: the popover comment, `let openMenu = null; // { root, close }`, `function closeMenus() { if (!openMenu) return; const m = openMenu; openMenu = null; m.close(); }`, and `document.addEventListener("pointerdown", (ev) => { if (openMenu && ev.target instanceof Node && !openMenu.root.contains(ev.target)) closeMenus(); }, true);`. The opener — src/ui/gui/gui-client-operator.ts's shared-operator region: openPopover calls closeMenus(), takes $(wrapId), builds the pop via document.createElement, sets className/role/label/html, appendChild's it into the wrap, and assigns `openMenu = { root: wrap, close: () => { pop.remove(); delete lastPaint[wrapId]; opts.onClosed(); } }`. The rig shapes — test/gui-client-boot-delegates.test.ts's buildRig (the listener-recording document stand-in and the capture-count asserts), test/helpers/gui-client-scope.ts's clientRegion/ESC_LINE (GUI_CLIENT_JS's concatenation reaches shared-operator — test/gui-client-pause-payload.test.ts's chain runs it today), and test/gui-client-boot-keydown.test.ts's state-injected closeMenus recorder.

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
