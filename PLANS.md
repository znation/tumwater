# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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
