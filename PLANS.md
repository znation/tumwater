# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the sidebar badge's cap-editor open act to the dialog it builds and the badge slot it owns — the budget-edit region's `openBudgetEditor()` (reads no arg — the spend badge's click toggle, the run-act region's act "budget" branch and the cap advisories' "Raise the cap"/"Set a cap" actions all reach it) — to the open contract it implements: a new test fires it over a rig injecting openPopover as a recorder and loading the served script's real renderBudgetBadge — across the three guard arms (no lastStatus, a lastStatus with no budget block, a free team), each recording no dialog and no input focus, and the two prefill arms (a capped team, an uncapped team), each recording one dialog popover for the budgetwrap slot with the cap input pre-filled from the budget block and the fallback-versus-pause hint arm, one focus({ preventScroll: true }) and one select per open — then fires the recorded onClosed to watch the editor's slot hold release: renderBudgetBadge paints nothing while the editor is open and repaints the spend card after the close (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's cap-editor open surface: the landed budget-badge entry pinned the saveBudget POST side in test/gui-client-budget-payload.test.ts and named openBudgetEditor only as an anchor, the in-flight delegation entry pins only that act "budget" delegates to openBudgetEditor() over a recorder and scopes the editor's own body out, and a test/ grep for openBudgetEditor finds no line — so the guard, the prefill, the focus and the slot hold are unpinned: dropping `budgetEditing = true` lets the next status poll repaint the badge slot over the open popover, and dropping the onClosed reset leaves the badge click toggling to closeMenus forever with the badge never repainting — this entry creates test/gui-client-budget-editor-open.test.ts, edits no src (the budget-edit region is already marked) and shares no file with the waiting or in-flight changes)

**Goal.** openBudgetEditor is the cap editor's open act: the sidebar spend badge (#budgetbadge, painted by budgetCardHtml through renderBudgetBadge), the run-act region's act "budget" branch (src/ui/gui/gui-client-run-act.ts — the cap advisories' "Raise the cap" actions twice and the no-cap advisory's "Set a cap", src/ui/team-alert-status.ts) and the badge's own click toggle (src/ui/gui/gui-client-operator.ts's onClick — open when not editing, closeMenus while editing) all funnel into it. What the act does: guards on the payload's budget block (`lastStatus && lastStatus.budget`; `!b || b.free` returns — a free team's badge paints the "Free models" card and carries no editor), opens the dialog popover into the budgetwrap slot pre-filled with the current cap (`capUsd > 0 ? String(capUsd) : ""` — empty for no cap, placeholder 'no cap') and a hint naming the day's spend through fmtUsd and the fallback-versus-pause consequence, sets `budgetEditing = true` — the flag renderBudgetBadge's early return reads, so the open editor owns the slot until save or cancel — focuses and selects the cap input, and registers onClosed, which clears the flag and repaints the badge. Nothing pins the open side: a test/ grep for openBudgetEditor finds no line (the landed budget-badge entry pins the saveBudget POST and the capFieldValue rejections; test/gui-client.test.ts pins the badge's painted markup by regex), so the guard, the prefill, the focus and the slot hold are unpinned. Unpinned regressions: dropping a guard arm opens the dialog over a team that has no cap editor to open, or over a missing budget block; dropping the prefill ternary shows a stale or wrong cap; swapping the hint's ternary tells a free-fallback team the roles pause; dropping `budgetEditing = true` lets the next status poll repaint the badge slot over the open popover; and dropping the onClosed reset leaves the badge click toggling to closeMenus forever with renderBudgetBadge early-returning — the badge dead after the first close.

**Approach.** Test-only; one new file, test/gui-client-budget-editor-open.test.ts. One rig per arm: clientScope(["format", "budget-edit"], ["openBudgetEditor", "renderBudgetBadge"], inject) from test/helpers/gui-client-scope.ts — the format region for fmtUsd (the hint's money) and the budget-edit region for the act plus the real renderBudgetBadge/budgetCardHtml chain; openPopover injected as a recorder pushing { wrapId, opts } (the real openPopover's mechanics are the shared-operator region's own contract — the stop-schedule entry's openStopMenu arm drives it for the stop menu — so this rig records the call instead); $ as byId(els) with els.budgetinput a { focus, select } recorder; document as { addEventListener: () => {} } (the region's keydown registration); onClick as a recorder (the region's budgetbadge click registration is captured, not fired — the toggle stays a future candidate); paintPanel as a paint recorder; icon as iconStub; lastStatus as the arm's payload. clientScope prepends esc and serverMessage. The guard arms reach nothing past the guard (no $, no openPopover); the open arms reach openPopover, budgetEditing, $ and the input's two calls; the repaint assertion reads the real renderBudgetBadge's early return — windowLinesHtml(undefined, …) falls through to chainLinesHtml(undefined), which returns "", so the card html needs no subscription stand-ins.

**Arms (five).**
1. **No lastStatus.** lastStatus = null — openBudgetEditor() records no openPopover call and no focus or select.
2. **No budget block.** lastStatus = { teamAlerts: [] } — the same: a payload with no budget block opens nothing.
3. **A free team.** lastStatus = { budget: { capUsd: 0, spentUsd: 3.2, free: true } } — the same: the free team's badge is the "Free models" card with no editor, so the open act opens nothing.
4. **A capped team opens the dialog and owns the slot.** lastStatus = { budget: { capUsd: 50, spentUsd: 12.5, fallback: true, free: false } } — openPopover recorded once with wrapId "budgetwrap" and opts role "dialog", label "Daily spend cap", html carrying the cap input's value='50', placeholder 'no cap', "Spent today: $12.50" and the fallback arm's "switch to the free fallback model"; els.budgetinput's focus recorded once deep-equal { preventScroll: true } and select once; scope.renderBudgetBadge(lastStatus) while open records no paint; firing the recorded opts.onClosed() then records exactly one paintPanel("budgetwrap", …) whose html is the spend card (matching /id='budgetbadge'/), and a further renderBudgetBadge fire paints again — the flag cleared.
5. **An uncapped team's prefill is empty and the hint names pause.** lastStatus = { budget: { capUsd: 0, spentUsd: 0, fallback: false, free: false } } — openPopover recorded with html carrying value='' (the no-cap prefill), "Spent today: $0.00" and the non-fallback arm's "At the cap the roles pause until midnight"; focus and select recorded once each.

**Files touched.** test/gui-client-budget-editor-open.test.ts — one new file; no src (the budget-edit region is already marked — no marker pair to add), no shared-helper edit, no existing test's assertions change.

**Acceptance criteria.** Each arm an observable outcome: arms 1–3's fires record nothing — no openPopover call, no focus, no select — the guard contract. Arms 4–5's fires record exactly one openPopover call with wrapId "budgetwrap", role "dialog" and label "Daily spend cap", the html's value prefill ('50' capped, '' uncapped) and hint arms (the fallback team's "switch to the free fallback model", the uncapped team's "pause"), and exactly one focus deep-equal { preventScroll: true } plus one select. Arm 4's slot hold: renderBudgetBadge records no paint while the editor is open, and firing the recorded onClosed records exactly one budgetwrap repaint carrying the spend card's id='budgetbadge' — a second renderBudgetBadge fire paints again. A one-sided change reddens this file: dropping or loosening the guard (`!b || b.free` → `!b`, or `!b.free`) reddens arms 1–3 — the dialog opens where nothing should, and the inverted free check opens the editor on the free team; dropping the prefill ternary's `b.capUsd > 0` test empties the capped arm's value; swapping the hint ternary's arms reddens arms 4–5's hint text; dropping `budgetEditing = true`, or renderBudgetBadge's early return, paints the badge slot over the open editor and reddens arm 4's while-open no-paint; dropping the onClosed reset leaves renderBudgetBadge early-returning after the close and reddens the repaint records; renaming the wrapId "budgetwrap" — the slot the page's badge card paints into — mismatches arms 4–5's recorded wrapId. The save-side pins stay green throughout: this file injects its own rig and edits none of them.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the saveBudget POST, its "Daily cap set to"/"already — nothing saved"/"removed" wording and capFieldValue's badInput and plain-decimal rejection flashes (the landed budget-badge entry, test/gui-client-budget-payload.test.ts, and test/gui-client.test.ts's cap-editor pins); the badge's painted markup — the budgetbadge button, the Free models card, the no-cap and subscription-only cards (test/gui-client.test.ts's budgetCardHtml regex pins); the budgetbadge click toggle (open on the first click, closeMenus while editing — the region's top-level onClick registration, captured by this rig's recorder and not fired) and the Enter-keydown save handler (the region's document.addEventListener registration) — future candidates, the toggle the natural twin of this entry; the real openPopover's popover mechanics — the popover element, the slot's appendChild, the registered menu's close (the shared-operator region, which test/gui-client-stop-schedule-payload.test.ts's openStopMenu arm drives for the stop menu — this entry injects openPopover as a recorder); the act "budget" run-act delegation (the in-flight delegation entry, test/gui-client-run-act-delegates.test.ts); the cap advisories' server-side action lists and the "Set a cap"/"Raise the cap" paint (test/team-alert-status.test.ts, the no-cap advisory's landed entry); and handleBudget's server side (test/gui-operator.test.ts and the landed budget entry's handler pins) — those stay; this file joins the open-side seam beneath them.

**Independence and dedupe.** Standalone — creates one new test file and edits no src, no shared helper; no waiting or in-flight change touches the file: the in-flight delegation entry creates test/gui-client-run-act-delegates.test.ts, the waiting Discard entry extends test/gui-client-backlog-edit-payload.test.ts, and the pending copyText entry creates test/gui-client-copy-text.test.ts and edits src/ui/gui/gui-client.ts — the only shared point with any of them being the END-of-##-Planned append the merge resolver takes. Greps at main b352d0bf6, each classified: "openBudgetEditor" across test/ finds no line. Across PLANS-DONE.md it finds four lines, all inside two entries: the landed budget entry's ### heading ("Join the dashboard's budget badge editor saveBudget POST to the very handleBudget the live server routes to …" — openBudgetEditor named in its anchor list, the entry pinning the saveBudget POST side) and the no-cap advisory entry (### "Give a billable team with no daily cap a standing blue advisory …" — its heading, approach prose and acceptance line naming the act "budget" → openBudgetEditor mapping and the "Set a cap" action, server-side, never the editor's open behavior). Across PLANS.md ## Planned the only hits are the in-flight delegation entry's own lines — arm 3 fires runAct("budget", "plans:0") over an openBudgetEditor recorder, and its out-of-scope line scopes "openBudgetEditor's editor and the saveBudget POST it leads to" out, naming the landed budget-badge entry (whose rig drives the save side — the open side is this entry's). "budgetbadge" across test/ finds five lines, all test/gui-client.test.ts's budgetCardHtml paint regexes (the free, no-cap, subscription-only, capped and mixed card arms). "budgetinput" across test/ finds only the capFieldValue/saveBudget fires' input-value records (test/gui-client.test.ts's cap-editor pins and test/gui-client-budget-payload.test.ts's ask arms) — no open fire. The pending copyText entry covers copyText's clipboard-and-flash contract only; a PLANS-DONE grep for "cap editor open", "budget-editor-open" and "budgetwrap slot" finds no seam entry.

**Anchors verified at main b352d0bf6.** openBudgetEditor in src/ui/gui/gui-client-operator.ts's GUI_CLIENT_OPERATOR_JS between // budget-edit:start and // budget-edit:end — `const b = lastStatus && lastStatus.budget; if (!b || b.free) return; openPopover("budgetwrap", { role: "dialog", label: "Daily spend cap", html: <label>/<input value prefill>/<hint>/<Cancel/Save>, onClosed: () => { budgetEditing = false; renderBudgetBadge(lastStatus); } }); budgetEditing = true; const input = $("budgetinput"); input.focus({ preventScroll: true }); input.select();` — with the region's `let budgetEditing = false;`, renderBudgetBadge's `if (budgetEditing) return;` guard and `paintPanel("budgetwrap", b ? budgetCardHtml(...) : "")`, budgetCardHtml/windowLinesHtml/chainLinesHtml in the same region (windowLinesHtml(undefined) falls to chainLinesHtml(undefined), which returns ""), and the region's top-level budgetbadge click toggle (`if (budgetEditing) closeMenus(); else openBudgetEditor();`) and Enter-keydown registration (both captured, not fired, by this rig's onClick recorder); the three callers — the run-act region's `if (act === "budget") { openBudgetEditor(); return; }` (src/ui/gui/gui-client-run-act.ts), the badge click (src/ui/gui/gui-client-operator.ts's onClick) and the cap advisories' act "budget" actions (src/ui/team-alert-status.ts's two "Raise the cap" and one "Set a cap" actions, painted through src/ui/gui/gui-client-team.ts's alert-actions shell); openPopover's real body in the same file's // shared-operator:start/end region (this rig injects a recorder instead); fmtUsd ("$" + n.toFixed(2)) in src/ui/gui/gui-client.ts's format region; and the rig's pieces — clientScope/byId/iconStub (test/helpers/gui-client-scope.ts), the landed budget-payload file's region chain and injection set (test/gui-client-budget-payload.test.ts), and the stop-schedule entry's openStopMenu real-openPopover evidence pattern (test/gui-client-stop-schedule-payload.test.ts).

### Pin the dashboard script's flash bar to the show-and-clear contract showFlash implements — the DOM_JS segment of src/ui/gui/gui-client.ts's `let flashTimer` + `function showFlash(msg)` (outside any marked region — the segment's marked regions are click-delegate, panel-build and err-message, and showFlash sits between err-message:end and the segment's trailing popover block) — to the contract it implements: wrap flashTimer and showFlash in their own `// show-flash:start`/`// show-flash:end` marker pair and add test/gui-client-show-flash.test.ts, which runs clientScope(["show-flash"], ["showFlash"], …) over a rig injecting $ over a flash element record and setTimeout/clearTimeout recorders and fires all three arms — the plain arm (a "Copied: …" message paints textContent, className "toast" and one timer at 3500 ms whose callback empties textContent), the error arm (an "error: …" message paints className "toast error" and one timer at 7000 ms), and the replacement arm (a second flash before the first timer fires records clearTimeout against the first timer's handle, leaves the element carrying the second message, and schedules a fresh timer) (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's core-feedback surface: showFlash is the dashboard's one feedback channel — the err-message region's flashError paints every catch's "error: " prefix through it, the post-action region's okMsg line every write reply through it, and copyText's two wording arms through it — yet no test pins the body: the 112 test/ lines mentioning showFlash are all injected stand-ins, recorder definitions, new Function parameters or comments, so a swapped delay ternary gives error messages a 3.5 s window and plain ones 7 s, a dropped clearTimeout leaves the first flash's stale timer wiping a second message 3.5 s in, and a flipped className ternary leaves the error path's red styling — or a plain flash's red styling — unpinned; this entry's src change is two comment lines and its test file is new — the in-flight copyText entry adds its copy-text marker pair around copyText, ~8 lines below showFlash with the segment's openMenu/closeMenus/pointerdown block between the pairs, comment-only, no hunk overlap, and lands first in the queue; the waiting cap-editor entry is test-only and shares no file)

**Goal.** showFlash is the dashboard's one feedback channel, and its three behaviors are the flash bar's contract: paint the message into the #flash element's textContent; give it the "toast error" class only when the message starts with "error" (the prefix the err-message region's flashError adds to every catch flash — the body tests `/^error/`); and schedule the clear — 3500 ms for a plain message, 7000 ms for an error — disarming the previously pending clear first, so a second flash replaces the first's timer instead of inheriting it. Nothing pins any of it: every test that touches showFlash injects it as a recorder or stand-in (the payload seams' `showFlash: (m) => flashes.push(m)` sets, test/gui-client-team.test.ts's new Function parameter, test/helpers/gui-run-act-scope.ts's recorder), and no test asserts the class split, the two delays or the replacement. Unpinned regressions: dropping `clearTimeout(flashTimer)` leaves the first flash's timer live and wipes a second message 3.5 s after the first flash; swapping `error ? 7000 : 3500` gives error messages a 3.5 s window and plain ones 7 s; flipping the `"toast" + (error ? " error" : "")` ternary paints the err-message path's flash without its error styling, or a plain flash in red.

**Approach.** Two comment lines in src plus one new test file.
1. src/ui/gui/gui-client.ts — wrap `let flashTimer = null;` and `function showFlash(msg) { … }` (DOM_JS, between // err-message:end and the segment's "At most one popover" comment) in a `// show-flash:start` … `// show-flash:end` marker pair: comment-only, no logic change, the same convention the segment's click-delegate, panel-build and err-message regions use. No test enumerates the marker set (the only :start/:end hits in test/ are the retired-names helper's retired-name-ok family, a different marker family), so the new pair changes no existing rig; if the in-flight copyText entry's copy-text pair has merged by implementation time it sits ~8 lines below, around copyText — the pairs do not overlap.
2. test/gui-client-show-flash.test.ts — `clientScope(["show-flash"], ["showFlash"], { $: byId({ flash: flashEl }), setTimeout: …, clearTimeout: … })` over test/helpers/gui-client-scope.ts's clientScope, which prepends the script's own esc/serverMessage lines and binds the injected keys as the rig function's parameters: the injected $, setTimeout and clearTimeout shadow the globals showFlash's body reaches for, and `let flashTimer` stays in-region state. The recorders: setTimeout(fn, ms) pushes { fn, ms } onto a timers array and returns the record as the handle; clearTimeout(h) pushes h onto a cleared array; flashEl = { textContent: "", className: "" }; byId from the same helper answers the flash element. Three arms — the replacement arm on one rig fired twice, the other two on fresh rigs:
   - plain arm — showFlash("Copied: tumwater start") (copyText's success wording): flashEl.textContent "Copied: tumwater start", className "toast", exactly one timer at 3500 ms; firing that timer's fn empties textContent.
   - error arm — showFlash("error: boom") (flashError's prefix): textContent "error: boom", className "toast error", exactly one timer at 7000 ms.
   - replacement arm — showFlash("Copied: one") then showFlash("Copied: two") with no timer fired between: cleared holds the first fire's timer handle exactly once, timers holds two entries both at 3500 ms, textContent reads "Copied: two", and firing the second timer's fn empties textContent.
   Expected values are the body's own literals — the two class strings, the two delays, the fired messages — never computed by calling the code. A plausible bug the criteria catch: a swapped delay ternary — the plain arm records 7000 ms and the error arm 3500 ms, both fires red.

**Files touched.** src/ui/gui/gui-client.ts (two marker-comment lines inside DOM_JS around the flashTimer declaration and showFlash — comment-only); test/gui-client-show-flash.test.ts (new).

**Acceptance criteria.**
- Given a rig with $ over a flash element record and setTimeout/clearTimeout recorders, firing showFlash("Copied: tumwater start") leaves the element's textContent "Copied: tumwater start" and className "toast", records exactly one timer at 3500 ms, and firing that timer's callback empties textContent.
- Given the same rig shape, firing showFlash("error: boom") leaves className "toast error" and records exactly one timer at 7000 ms.
- Given one rig fired twice with no timer fired between ("Copied: one" then "Copied: two"), the cleared recorder holds the first fire's timer handle exactly once, the timers recorder holds two entries both at 3500 ms, textContent reads "Copied: two", and firing the second timer's callback empties textContent.
- The served script's logic is unchanged: the change's diff of src/ui/gui/gui-client.ts carries only the two added marker-comment lines.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the flash sources that call showFlash — the err-message region's flashError (its real body is already loaded by test/gui-client-settings-brief-write-payload.test.ts over a showFlash recorder) and the post-action region's okMsg line (the payload seams' record-and-answer rigs) — each family pins its own ask and wording through the recorder this entry leaves as the rig's stand-in; copyText's two wording arms (the in-flight copyText entry, whose rig injects showFlash as a recorder); the #flash element's markup in the page shell (GUI_PAGE — painted HTML, asserted elsewhere); real-clock behavior — the rig records timers and fires their callbacks by hand, no fake-timer library (the suite runs offline on node built-ins); the budgetbadge click toggle and the Enter-keydown save (the waiting cap-editor entry names the toggle its natural twin); and the flash bar's CSS (a style sheet, not the client script).

**Independence and dedupe.** Standalone — the test file is new and the src change is two comment lines; no waiting or in-flight change touches either file's logic: the in-flight copyText entry creates test/gui-client-copy-text.test.ts and adds its copy-text comment pair around copyText ~8 lines below showFlash (the segment's openMenu/closeMenus/pointerdown block lies between the pairs — the diffs' hunks do not overlap, and the queue order lands copyText first, claimed by feature-2), and the waiting cap-editor entry is test-only (creates test/gui-client-budget-editor-open.test.ts, edits no src); the only shared point with any of them is the END-of-##-Planned append the merge resolver takes. Greps at main c6fe23a9f, each classified: "showFlash" across test/ finds 112 lines — every one an injected stand-in, recorder definition, new Function parameter or a comment/doc mention (e.g. test/gui-client-team.test.ts's new Function parameter list, the payload seams' `showFlash: (m: string) => void flashes.push(m)` injections, test/helpers/gui-run-act-scope.ts's recorder, test/gui-client-settings-brief-write-payload.test.ts's doc comment naming the convention), and no line fires or asserts showFlash's body; "flashTimer" across test/ finds no line; the 3500/7000 delays across test/ find no pinning line (the hits are unrelated: test/docs-cli-history-trail.test.ts's segment counts, test/runner-4.test.ts's comment, test/pi.test.ts's head -c 70000, test/inbox-prompt-id.test.ts's timestamps); across PLANS-DONE.md and BUGS-FIXED.md, "showFlash|show-flash|flashTimer" finds no finished plan or fixed bug covering the flash bar's own contract — the PLANS-DONE hits name showFlash only as the recorder the postAction-shaped rigs inject, and BUGS-FIXED.md's single showFlash hit is the duplicate-postAction-declaration record's cause line (fixed) — about postAction's call shape, not showFlash's body; the "toast" hits in both archives are the Paseo plugin's React toasts and the CLI's own toast lines — different surfaces.

**Anchors verified at main c6fe23a9f.** showFlash's body in src/ui/gui/gui-client.ts's DOM_JS (const DOM_JS = String.raw): `let flashTimer = null; function showFlash(msg) { const f = $("flash"); const error = /^error/.test(msg); f.textContent = msg; f.className = "toast" + (error ? " error" : ""); clearTimeout(flashTimer); flashTimer = setTimeout(() => { f.textContent = ""; }, error ? 7000 : 3500); }` — between // err-message:end and the segment's "At most one popover (budget editor, pause menu)" comment, outside every marked region (DOM_JS's only markers are click-delegate, panel-build and err-message — the file's :start/:end grep; the post-action and format-family pairs belong to CORE_JS and FORMAT_JS); the flash sources — the err-message region's flashError (`showFlash("error: " + errMessage(err, String(err)))`) and the post-action region's `showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg)` (CORE_JS); copyText's two showFlash calls ("Copied: " / "The command is: ") ~8 lines below; and the rig's pieces — clientScope/clientRegion/byId (test/helpers/gui-client-scope.ts), the payload seams' recorder convention (test/gui-client-wake-payload.test.ts's `showFlash: (m: string) => void flashes.push(m)`), and the no-marker-enumeration fact (the only :start/:end test hits are test/helpers/legacy-files.ts and test/retired-names.test.ts's retired-name-ok family, a different marker family).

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
