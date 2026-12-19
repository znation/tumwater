# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Backlog card's local row controls — the `$("backlog")` click delegation's seriestoggle, backlognew, backlognewcancel and `.backloglink` arms in src/ui/gui/gui-client-backlog.ts's GUI_CLIENT_BACKLOG_JS unregioned band after `// backlog:end` — to the repaint-and-handoff contracts they implement: a new test reuses the file-payload rig's Function scope over GUI_CLIENT_BACKLOG_JS with a recording paintPanel, a consult-recording target.closest and a toggleEntry stand-in, then fires each arm — asserting a series toggle's expand/collapse repaint, the New form's kind-specific paint, the cancel's close, and the entry-open handoff's number-typed index, with each arm's early return keeping the click from consulting later selectors (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Backlog-card delegation surface: the landed file-payload entry fires the listener only at the backlognewsave selector — its rig's closest answers null for seriestoggle/backlognew/backlognewcancel — and paints the form by calling beginBacklogNew directly; the landed team tests pin the same paints by markup regex and toggle via direct scope.toggleBacklogSeries/beginBacklogNew calls; the landed backlog-prefs entry pins the five view-state listeners; a test/ grep for backloglink finds one markup-regex line (gui-client-team.test.ts) and no fire, so dropping the seriestoggle arm's dataset handoff, either New-form arm's return, or the `.backloglink` arm's Number( ships green while the card's rows deaden — series never expand, the New form never opens or closes from a click, entry rows open the drawer with a string index; this entry's test file is new (test/gui-client-backlog-rows.test.ts), edits no src and no existing test file, and shares no file with the waiting History-toolbar entry's test, the backlog team/prefs/file-payload/edit-payload tests or the drawer tests)

**Goal.** The Backlog card's row surface — blocked-series expansion, the New plan / File a bug form's open and cancel, and the entry rows that open the drawer — hangs off the one `$("backlog")` click listener, and no test fires those four arms. Pin them by firing: each arm's dataset handoff, its repaint, and its early return.

**Approach.** One new test file, no src edit. The rig is test/gui-client-backlog-file-payload.test.ts's shape: `new Function` over the esc line, the click-delegate/err-message/format/labels/view-model regions, the uncommitted-tail line and GUI_CLIENT_BACKLOG_JS, returning the scope's renderBacklog, with the same stand-ins (the `$` el map capturing the "backlog" element's click listener, Element, recall seeding the "plans" tab, getJson, showFlash, refresh, a paintPanel recorder, icon, openEntryKey, store, lastStatus, postAction). The real clickClosest from the click-delegate region runs against `ev.target.closest`, so each fire passes a fake ev whose target.closest answers one selector and records every selector consulted — the file-payload rig's clickSave idiom extended with a consult recorder. The toggleEntry stand-in records its arguments: src/ui/gui/gui-client-drawer-entry.ts's, outside the blob, injected like the roles-rows entry's toggleRole. The four fires:
- seriestoggle: render a status payload with plans/planHolds/planBlocked/planSeries (the team test's "S" slot shape), fire at `button[data-action='seriestoggle']` with `{ dataset: { series: "S" } }`; assert the painted panel gains the series's part rows in order, and a second fire removes them.
- backlognew: fire at `button[data-action='backlognew']` with `{ dataset: { kind } }`; assert the painted form carries `input#backlognew` with the kind's placeholder ("Plan title" / "Bug symptom"), `textarea#backlognewbody`, and Save/Cancel buttons carrying `data-kind`.
- backlognewcancel: open the form via the backlognew fire, then fire at `button[data-action='backlognewcancel']`; assert `input#backlognew` is gone and the tab's "New plan"/"File a bug" button returns.
- `.backloglink`: fire at a target whose closest answers `".backloglink"` with `{ dataset: { file: "plans", index: "2" } }`; assert toggleEntry called once with `("plans", 2)` and the index `typeof "number"`.
Order contract: each fire's recorded consult sequence stops at the matched selector — no later selector consulted, no other arm's recorder invoked. A dropped early return falls through to the prompt arms and then `.backloglink`, so the series fire would trip the toggleEntry recorder; a dropped `Number(` passes the string "2".

**Files touched.** New: test/gui-client-backlog-rows.test.ts. No src edit; no existing test file edit.

**Acceptance criteria.**
1. Given a Plans-tab status with one blocked series "S" (two blocked parts), firing the captured listener at the seriestoggle selector repaints the backlog panel with the series's part rows (data-index '2' then '3' after the series row); firing again removes them.
2. Firing at the backlognew selector with dataset kind "plan" repaints with `input#backlognew` (placeholder 'Plan title'), `textarea#backlognewbody`, and Save and Cancel buttons carrying `data-kind='plan'`; kind "bug" paints placeholder 'Bug symptom'.
3. With the form open, firing at the backlognewcancel selector repaints without `input#backlognew` and with the tab's "New plan"/"File a bug" button back.
4. Firing at a `.backloglink` target with dataset `{ file: "plans", index: "2" }` calls the toggleEntry stand-in exactly once with `("plans", 2)`, the index a number.
5. Each fire records exactly one consulted selector — the matched arm's — and invokes no other arm's recorder: a dropped return, a reordered arm, a dropped dataset handoff, or a dropped `Number(` reddens one of these five.
6. The change adds one test file and edits nothing else (git diff shows the new file alone); the suite runs offline against the fake pi shim as before.

**Out of scope** (pinned elsewhere, or left as it is): the backlognewsave arm's ask and flash (the landed file-payload entry's fires pin them; this rig stays green beside them); the seven prompt-inbox arms (promptbottom/prompttop/promptcancel/promptview/promptedit/prompteditsave/prompteditcancel — the Queued tab's prompt rows, a separate surface for a later entry); the five view-state listeners (the landed backlog-prefs entry); the paint side (the team tests' markup regexes stay); toggleEntry's own body (gui-client-drawer-entry.ts's tests).

**Independence and dedupe.** Standalone — creates test/gui-client-backlog-rows.test.ts and edits no src and no existing test file: the waiting History-toolbar entry creates test/gui-client-history-toolbar.test.ts (a different card and file), and the landed backlog team/prefs/file-payload/edit-payload and drawer tests are untouched — the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. Greps at main 3c1f1d7eb, each classified: `backloglink` across test/ finds one line — gui-client-team.test.ts's markup regex, not a fire; `seriestoggle` across test/ finds gui-client-team.test.ts's markup and order asserts (paint side, toggled by direct scope calls) and the file-payload rig's null-answer comment; `beginBacklogNew` across test/ finds the file-payload rig's direct paint calls and the team test's scope type list; PLANS-DONE.md heading greps for backlog find the prefs, file-payload, edit-payload, drawer-entry and drawer-delegates entries — no twin fires the listener's local arms.

**Anchors verified at main 3c1f1d7eb.** The listener — src/ui/gui/gui-client-backlog.ts's GUI_CLIENT_BACKLOG_JS, the `$("backlog")` addEventListener("click", …) after the `// backlog:end` marker, arms in order: seriestoggle (`toggleBacklogSeries(ser.dataset.series); return;`), backlognew (`beginBacklogNew(fresh.dataset.kind); return;`), backlognewcancel (`endBacklogNew(); return;`), backlognewsave, the seven prompt arms, then `.backloglink` (`toggleEntry(entry.dataset.file, Number(entry.dataset.index))`); the handlers are function declarations in the same blob over `backlogNew`/`backlogNewPainted`/`openSeries` state (beginBacklogNew/endBacklogNew/toggleBacklogSeries each repaint via renderBacklog(backlogStatus)); the series paint reads `d.planSeries` with `planBlocked` marks — the series row button carries `data-series`, part rows follow while `openSeries.has(name)`; toggleEntry lives in src/ui/gui/gui-client-drawer-entry.ts, outside the blob; clickClosest is the real click-delegate region function in src/ui/gui/gui-client.ts.

### Join the History card's toolbar click listeners — the $("histfilter") outcome-chip delegation, the $("histearlier")/$("histlater") window-stepping pair and the $("histrefresh") Refresh button of src/ui/gui/gui-client-history.ts's buildHistoryView unregioned band — to the repaint-and-refetch contracts they implement: a new test rebuilds the history view in the History-prefs rig's Function scope with a recording markActive and a FakeElement whose closest answers button[data-hist], then fires each listener — each arm asserting the chip's histFilter repaint, a stepped window's ask, or the Refresh refetch (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's History-card toolbar surface: the landed History-prefs entry pinned the four store()-writing view-state listeners (histrole, histgrep, histcount, histsum) in test/gui-client-history-prefs.test.ts, and its out-of-scope line explicitly left "the histfilter outcome chips and histModel/histStep (view state, never stored — the source comments say so, and no store call exists to pin)" and "Stepping" (where only historyQuery's pure-function shape "historyQuery steps a window back by its own length with untilMs" and histCanStepEarlier's cap are pinned) to this entry; the $("histmodel") clear chip is already covered by the landed drill-down's "clicking a By model button fetches that model's table; the chip clears it" pin and the $("histnewest") button by test/docs-cli-history-listing.test.ts's listener-text regex — neither is re-planned here — but a test/ grep for histfilter and for histrefresh finds zero lines and the histearlier/histlater ids appear only in test/gui-client-history.test.ts's markup regex (id='histstep'…id='histearlier'…id='histlater'), so no test fires any of the three listeners — dropping the histfilter listener, its histFilter assignment or its renderHistory call, swapping the stepping pair's += and -=, dropping either stepping listener's histStep mutation or its fetchHistory call, dropping the histlater clamp, or dropping the histrefresh listener ships green while the History card's outcome chips, window stepping and Refresh button deaden, misfire, or step the window negative; this entry's test file is new (test/gui-client-history-toolbar.test.ts), edits no src and no existing test file)

**Goal.** The History card's toolbar carries, beside the four view-state controls the History-prefs entry pins, three un-pinned click listeners in the same buildHistoryView band: the $("histfilter") outcome-chip delegation (clickClosest(ev, "button[data-hist]") found → histFilter = b.dataset.hist; renderHistory() — the All/Changes/No change/Refused/Problems chips repaint the table under the picked filter and refetch nothing), the $("histearlier")/$("histlater") window-stepping pair (histStep += 1 and histStep = Math.max(0, histStep - 1), each then fetchHistory() — stepping the trailing window back or forward one length and refetching, Later clamped at zero), and the $("histrefresh") Refresh button (fetchHistory() — a plain refetch). histFilter and histStep are view state the source comments mark as never stored (no store call sits in either listener), so the History-prefs entry scoped them out; historyQuery's step encoding and histCanStepEarlier's cap are pinned as pure functions, but no test fires the listeners that mutate histFilter/histStep and drive the repaint or the refetch. Every toolbar fetchHistory() call is no-argument, so the 4-second throttle (guarded by `if (throttled && …)`) never engages and each fire records its ask.

**Approach.** One new test file, no src edit: test/gui-client-history-toolbar.test.ts rebuilds the history view in the History-prefs rig (test/gui-client-history-prefs.test.ts's historyPrefsScope) — the served script's real shared-region stack (ESC_LINE plus the format, labels, view-model, err-message, click-delegate and panel-build regions) over GUI_CLIENT_HISTORY_JS and GUI_CLIENT_HISTORY_DETAIL_JS in one Function scope, the el(id) stand-in map registering each control's listeners by id:type, the paths (getJson ask) and pairs (store) recorders, and the fire(id, type, ev) helper — with two adjustments this entry's arms need: the markActive injection becomes a recorder (capturing each (el, key, value) call) instead of noopMarkActive, so the histfilter chip's histFilter is observable through renderHistory's markActive($("histfilter"), "hist", histFilter) call; and the FakeElement's closest answers "button[data-hist]" (the chip-delegation selector) with a fake button carrying dataset.hist, beside the "button[data-histsum" prefix the prefs rig answers — clickClosest (the real click-delegate region) reaches it through ev.target instanceof Element. Each test opens with `await rig.scope.fetchHistory()` (buildHistoryView registers the toolbar listeners and the opening fetch records the default ask), then fires the listener under test. The stepping arms set the trailing window first by firing the real $("histcount") change listener with a window value ("1h"), which the History-prefs test already exercises — histSinceKey="1h" puts historyQuery's step into the ask path (sinceMs=(step+1)*w[0]&untilMs=step*w[0] for step>0, sinceMs=w[0] at step 0), making each histStep mutation observable through the recorded path.

**Acceptance criteria.** Arms, each an observable outcome:

1. **An outcome chip re-filters the repaint and refetches nothing.** Firing the histfilter click listener with a chip whose data-hist is "changes" records a markActive call with key "hist" and value "changes" — the picked filter reaches renderHistory — and leaves the ask count unchanged (the chip repaints only; the listener calls renderHistory, not fetchHistory).
2. **A click off a chip repaints nothing.** Firing the histfilter listener with an event whose closest answers no button records no further markActive "hist" call — the `if (!b) return;` guard short-circuits before the assignment and the repaint.
3. **Earlier steps the window back one length and refetches.** With the 1h window set, firing histearlier twice records the second ask as /api/history?sinceMs=10800000&untilMs=7200000&summary=1 — histStep advanced 0→1→2, each window length 3600000 ms.
4. **Later steps the window forward and clamps at zero.** With the window set and histStep at 1 (one histearlier behind it), firing histlater records /api/history?sinceMs=3600000&summary=1 — the step-0 shape, no untilMs; a second histlater fire (histStep already 0) records the same step-0 shape, and a following histearlier then records /api/history?sinceMs=7200000&untilMs=3600000&summary=1 (step 1) — the Math.max(0, …) clamp held histStep at 0, where an unclamped -1 would make that last Earlier ask the step-0 shape instead.
5. **Refresh refetches the current scope.** Firing histrefresh records one more ask at the current toolbar's path — the opening /api/history?n=50&summary=1 before any window or filter change — the Refresh button refetches what the toolbar already asks.

A one-sided change reddens this file: dropping the histfilter listener or its `histFilter = b.dataset.hist` fails arm 1 (markActive stays "all"); dropping renderHistory fails arm 1's repaint; dropping the `if (!b) return;` guard fails arm 2; swapping the stepping pair's `+=` and `-=` fails arms 3–4's direction; dropping either stepping listener's histStep mutation fails arms 3–4 (the ask stays the step-0 shape); dropping a stepping listener's fetchHistory() fails arms 3–4's recorded ask; dropping the histlater `Math.max(0, …)` clamp fails arm 4's clamp evidence (the unclamped -1's next Earlier asks the step-0 shape); dropping the histrefresh listener or its fetchHistory() fails arm 5.

**Out of scope** (pinned elsewhere, or left as it is): the four store()-writing view-state listeners (the landed History-prefs entry's test/gui-client-history-prefs.test.ts — stays); historyQuery's count/window/role/grep/model shapes and histCanStepEarlier's cap (the landed unit pins "historyQuery picks the count or trailing-window shape and composes the role", "historyQuery steps a window back by its own length with untilMs" and "histCanStepEarlier stops at the server's sinceMs cap" — stay); the 4-second fetchHistory throttle (its own tests — stays); the $("histmodel") clear chip (the landed drill-down's "the chip clears it" pin — stays); the $("histnewest") button (test/docs-cli-history-listing.test.ts's source-text regex — stays); the $("histbody") drill-down delegation (data-histmodel, data-rundetail, data-hist-revert, data-hist-patch, data-hist-transcript — the landed By model and drill-down pins); the toolbar's markup and the store/recall wrapper bodies (the landed toolbar-markup asserts and the viewer-prefs entry); and the Backlog, Activity and Roles cards' twin toolbars (their landed entries — different cards, assets and keys).

**Independence and dedupe.** Standalone — creates test/gui-client-history-toolbar.test.ts and edits no src and no existing test file; the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes, and the new test file name collides with nothing (a grep for "gui-client-history-toolbar" across PLANS.md, PLANS-DONE.md, test/ and src/ finds no line). Greps at main 32fc5f4f3, each classified by enclosing heading: `histfilter` across test/ finds zero lines; `histrefresh` across test/ finds zero lines; `histearlier`/`histlater` across test/ find only test/gui-client-history.test.ts's markup regex (the id='histstep' button span, not a fire); the $("histmodel") clear chip's landed "the chip clears it" pin and the $("histnewest") listener-text regex are named out of scope above, neither re-planned; the landed History-prefs entry's out-of-scope line names "the histfilter outcome chips and histModel/histStep … no store call exists to pin" and "Stepping" as left, and this entry takes them; the payload-to-render family's Backlog, Activity and Roles toolbar entries pin different cards' toolbars, and the landed abort-all-wiring entry (test/gui-client-abort-all-wiring.test.ts) pins the Roles card header — a different card and band.

**Anchors verified at main 32fc5f4f3.** The listeners — src/ui/gui/gui-client-history.ts's GUI_CLIENT_HISTORY_JS, all inside buildHistoryView's unregioned band before the `// history-table:start` marker: `$("histfilter").addEventListener("click", (ev) => { const b = clickClosest(ev, "button[data-hist]"); if (!b) return; histFilter = b.dataset.hist; renderHistory(); });`, `$("histearlier").addEventListener("click", () => { histStep += 1; fetchHistory(); });`, `$("histlater").addEventListener("click", () => { histStep = Math.max(0, histStep - 1); fetchHistory(); });`, `$("histrefresh").addEventListener("click", () => fetchHistory());`; the state they mutate — `let histFilter = "all";` and `let histStep = 0; // view state, not persisted` (module lets, recalled from nothing); HIST_FILTERS (["all","All"],["changes","Changes"],["none","No change"],["refused","Refused"],["problems","Problems"]) and the chip markup buildHistoryView paints (`data-hist='" + f[0] + "'`); HIST_WINDOWS ({"1h":[3_600_000,…],"6h":[21_600_000,…],"1d":[86_400_000,…],"7d":[604_800_000,…]}); historyQuery's step encoding (`w && step > 0 ? "/api/history?sinceMs=" + (step + 1) * w[0] + "&untilMs=" + step * w[0] : w ? "/api/history?sinceMs=" + w[0] : null`, then role/grep/model appended when set and "&summary=1" always); renderHistory's markActive($("histfilter"), "hist", histFilter) and its `$("histearlier").disabled`/`$("histlater").disabled = histStep === 0`; the no-argument fetchHistory (`async function fetchHistory(throttled)` whose `if (throttled && Date.now() - histFetchedAt < 4000) return;` never fires on a no-arg call); and the rig shapes — test/gui-client-history-prefs.test.ts's historyPrefsScope (real shared-region stack, el(id) listener map, paths/pairs recorders, fire helper, FakeElement answering "button[data-histsum") and its exercised histcount window-branch fire, and test/gui-client-history.test.ts's By model rig whose closest stand-in answers "button[data-histmodel" (the drill-down chip, a different selector from this entry's "button[data-hist]").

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

### Pin the Roles card header's Abort all button's insert-on-load wiring — the unregioned-band IIFE in src/ui/gui/gui-client-roles.ts between card-actions:end and wake-later:start that inserts rolesAbortAllButton() into the card head and binds the inserted button's click to rowAction("abort-all", "all") — to the one-insert-and-arm contract it implements: a new test runs the whole GUI_CLIENT_ROLES_JS blob in a Function rig whose $ answers "roles-title" with a parentElement carrying an insertAdjacentHTML recorder and whose document.getElementById stand-in answers the post-insert lookup, then fires the click listener the IIFE registered on the inserted button, each arm asserting the one header insert, the click's armed-then-posting ask, or a guard's silence (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Roles-card header surface: the landed abort-all-payload entry (test/gui-client-abort-all-payload.test.ts) joined the button's two-click ask to handleAbortAll and scoped out "the header-inserting IIFE wiring", the landed card-actions entry (test/gui-client-card-actions-payload.test.ts) pinned the resetall/wakeall listeners and scoped out "the abort-all button's IIFE wiring and the rolerows/rolesgrep listeners (the rest of the unregioned band)", the landed roles-prefs entry pinned the rolesgrep listener, and the landed rolerows entry (test/gui-client-roles-rows.test.ts) fired the $("rolerows") tbody listener — a different site — with a rig whose $ has no parentElement so this IIFE's guard short-circuits there too, leaving it the band's last piece; test/gui-client.test.ts's "the Roles card's Abort all button renders, arms on the first click, and posts /api/abort-all on the second" pin drives rowAction("abort-all", "all") and rolesAbortAllButton()'s markup directly, but no test fires the IIFE that inserts the button and binds its click — so dropping the insertAdjacentHTML, dropping the click bind, dropping ev.preventDefault(), changing rowAction's args, or dropping either guard arm ships green while the button never appears, appears dead, double-inserts, or posts the wrong ask; this entry's test file is new (test/gui-client-roles-abortall-head.test.ts), edits no src and no existing test file) — done 2026-12-19 by the coverage role

**Goal.** At script load the IIFE inserts rolesAbortAllButton()'s markup into the Roles card head (the head holding Reset counters / Wake later / Wake all, reached through $("roles-title").parentElement), then binds the inserted #abortall button's click to ev.preventDefault() followed by rowAction("abort-all", "all") — the two-click ask the abort-all-payload entry pins rowAction driving directly. The insert is guarded twice: it skips when the header is absent ($("roles-title") has no parentElement) and when #abortall already exists (document.getElementById("abortall") answers an element), so a re-render never doubles the button. The button's markup, rowAction's arm-then-post logic and the server handler are each pinned in isolation, but the wiring joining a painted header's click to that rowAction call is fired by no test.

**Approach.** One new test file, no src edit: test/gui-client-roles-abortall-head.test.ts imports GUI_CLIENT_ROLES_JS and runs the whole blob in `new Function("$", "recall", "store", "rerender", "onClick", "document", "icon", "postAction", code)`. The blob's load-time references are the roles-prefs rig's five plus the three the IIFE's guard-passing path and the abort-all click reach — icon, document and postAction; every other symbol sits in function bodies no load-time statement or the abort-all click reaches. The $ stand-in is an el(id) map whose "roles-title" entry carries a parentElement exposing an insertAdjacentHTML(position, html) recorder that also registers the inserted #abortall element, so the IIFE's post-insert document.getElementById("abortall") finds an element whose addEventListener records the click handler; the document stand-in's getElementById answers from that element map (null before the insert, the button after); icon returns a stand-in svg string; postAction records { path, body } and resolves {} without invoking the okMsg callback (serverMessage stays unreached). Each fire arm invokes the captured ("abortall", "click") handler with an event carrying a preventDefault recorder. This is the roles-prefs new-Function-over-the-blob rig extended with the three stand-ins the IIFE needs; the same blob loads under the roles-prefs rig because there $ answers "roles-title" with no parentElement and the `!head` guard short-circuits before document/icon.

**Acceptance criteria.** Four arms, each an observable outcome:

1. **The button is inserted into the header once.** Running the blob with a header stand-in records exactly one insertAdjacentHTML call with position "beforeend" whose html is the Abort all button — carrying id='abortall', data-action='abort-all' and the "Abort all" label — and registers the inserted button's click listener exactly once.
2. **The click drives rowAction("abort-all", "all").** Firing the captured abortall click listener with a preventDefault recorder calls preventDefault on the fire; the first fire posts nothing (the arm) and the second posts exactly { path: "/api/abort-all", body: {} }.
3. **A missing header skips the insert.** A rig whose $ answers "roles-title" with no parentElement records zero insertAdjacentHTML calls — the `!head` guard returns before the insert.
4. **An existing button skips the insert.** A rig whose document.getElementById("abortall") already answers an element records zero insertAdjacentHTML calls — the second guard returns before the insert, so a re-render never doubles the button.

A one-sided change reddens this file: dropping head.insertAdjacentHTML fails arm 1; dropping the click-listener bind fails arm 2's fire (zero captured listeners); dropping ev.preventDefault() fails arm 2's preventDefault count; changing rowAction's "abort-all" or "all" fails arm 2's posted ask; dropping the `!head` guard fails arm 3; dropping the `document.getElementById("abortall")` guard fails arm 4.

**Out of scope** (pinned elsewhere): rolesAbortAllButton()'s markup and title (test/gui-client.test.ts and test/docs-cli-control-actions.test.ts's regex — stay); rowAction's abort-all arm-then-post logic and per-key arming (test/gui-client.test.ts and test/gui-client-abort-all-payload.test.ts's rowScope — stay); the served POST /api/abort-all handler and its 409 arm (test/gui-client-abort-all-payload.test.ts and test/gui.test.ts — stay); the $("rolerows") tbody listener (landed rolerows entry), the $("rolesgrep") listener (landed roles-prefs entry), the $("resetall")/$("wakeall") listeners (landed card-actions entry); and postAction's flash rendering (the payload entry's answer-back arm).

**Independence and dedupe.** Standalone — creates test/gui-client-roles-abortall-head.test.ts and edits no src and no existing test file; the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. Greps at main ea5c122f4, each classified: `insertAdjacentHTML`/`beforeend` across test/ finds test/docs-cli-control-actions.test.ts only (the button-HTML regex, not the insert); `roles-title` across test/ finds test/gui.test.ts's GUI_PAGE heading regex and test/gui-client-roles-prefs.test.ts's comment naming the IIFE's short-circuit — no test fires the insert; `gui-client-abort-all-wiring` across PLANS.md, PLANS-DONE.md, test/ and src/ finds no line; a PLANS-DONE.md grep for "abort-all" finds the abort-all-payload entry (out-of-scope: "the header-inserting IIFE wiring … out of scope") and the card-actions entry (out-of-scope: "the abort-all button's IIFE wiring … out of scope") — both name this surface as deferred, neither carries it.

**Anchors verified at main ea5c122f4.** The IIFE — src/ui/gui/gui-client-roles.ts's GUI_CLIENT_ROLES_JS, the unregioned band between `// card-actions:end` and `// wake-later:start`: `const head = $("roles-title") && $("roles-title").parentElement;` then `if (!head || document.getElementById("abortall")) return;` then `head.insertAdjacentHTML("beforeend", rolesAbortAllButton());` then `document.getElementById("abortall").addEventListener("click", (ev) => { ev.preventDefault(); rowAction("abort-all", "all"); });` (each occurs once); rolesAbortAllButton (the button markup builder, id='abortall', data-action='abort-all', "Abort all", icon("stop")); rowAction's abort-all branch (first click arms confirmAbortAllSlot key "all" and returns, second disarms and awaits postAction("/api/abort-all", {}, …)); the external helpers the rig supplies — icon, serverMessage, postAction in src/ui/gui/gui-client.ts (setTarget/focusComposer in src/ui/gui/gui-client-composer.ts, unreached by these arms); confirmSlot defined in the blob's row-actions region; the rig shapes — test/gui-client-roles-prefs.test.ts's new-Function-over-the-whole-blob rig (whose $ carries no parentElement, short-circuiting this IIFE) and test/gui-client-roles-rows.test.ts's el(id) listener-map rig (same short-circuit).
