# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the History view's fetchHistory error path to its error-panel contract — GUI_CLIENT_HISTORY_JS's `async function fetchHistory(throttled)` catch arm (the `$("histbody").innerHTML = errorPanel("History unavailable", err);` write and the `return;` after it) — to the failure behavior it implements: a new test builds the served history blob in one new Function scope whose `$` returns a recording element for histbody and whose errorPanel stand-in records its arguments, and fires fetchHistory across the rejected-ask arms — the panel write carrying the exact title and the identical Error with the promise resolving and no table repaint over it, and the rejected ask arming the 4-second window for later throttled calls (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's history surface, error-path half: the landed fetchHistory throttle entry's out-of-scope line leaves "the error path — the catch's `errorPanel("History unavailable", err)` — pinned nowhere … needing a $ stub that returns an element, which historyFetchScope deliberately lacks per its doc comment, a future candidate", and this entry takes it; the fetchView entry (plan bfcc74d, merged as f8e4d362b during this run) takes the Usage panel's 60-second gate and creates its own new test file test/gui-client-report-throttle.test.ts, editing no history test file)

**Goal.** fetchHistory's failure half is the History view's dead-server contract: when the awaited getJson(historyQuery(...)) rejects, the catch arm writes the standard error panel straight into #histbody and returns — the only user-visible difference between a dead server and a pane stuck on "Loading…". The arm is pinned nowhere: a grep of test/ for "History unavailable" finds no file, and no test fires fetchHistory with a rejecting getJson — the file's rejecting getJson stand-ins drive fetchHistDetail's card, the patch, transcript and prompts drill-down fetches and openHistNewest's miss, each a different function's own catch, each pinned by its own test ("a failed detail fetch renders the server's message in the card, not a stuck loading state" and "a Newest failure miss renders the server's message instead of a stuck loading state" among them). The landed fetchHistory throttle entry's out-of-scope line leaves the error path a future candidate, and this entry takes it. Unpinned regressions: dropping or unwinding the catch rejects the promise unhandled and leaves the pane stuck on "Loading…"; dropping the `return;` runs renderHistory(), whose final `body.innerHTML = …` write repaints the table html over the error panel; rewording the title or passing anything but the identical Error loses the panel's identity; moving the `histFetchedAt = Date.now();` stamp past the await leaves a dead server to be re-asked on every event poll.

**Approach.** Test-only; no src edits. One file touched: test/gui-client-history.test.ts. A new sibling rig — historyErrorScope — beside historyFetchScope: the same code assembly (ESC_LINE, CAPITALIZE_LINE and TIMESPAN_LINE prepended to GUI_CLIENT_HISTORY_JS and GUI_CLIENT_HISTORY_DETAIL_JS in one new Function, the same ten injected keys) with three stand-in differences: `$` returns one shared recording element for "histbody" and undefined for every other id — buildOnce stays false so buildHistoryView returns before any DOM touch, and lastStatus stays null so syncHistoryRoles returns on its `if (!d) return;` guard, so the pre-try path touches nothing observable; the errorPanel stand-in records each call's arguments and returns a sentinel string; and getJson records the ask's path and returns Promise.reject(the arm's Error). The rig hands back fetchHistory, the errorPanel call log and the histbody element. historyFetchScope itself stays untouched — its doc comment scopes its observables to the recorded /api/history asks, and its existing arms keep passing unchanged.

**The arms.**

1. **A rejected ask paints the panel, resolves, and leaves no repaint.** fetchHistory(false) on a scope whose getJson rejects Error("boom"): exactly one ask recorded, at the fresh toolbar's default URL "/api/history?n=50&summary=1"; the errorPanel log carries one call whose arguments are "History unavailable" and the identical boom Error instance; the call's promise resolves — the catch's `return;` (a dropped catch rejects it unhandled); and the histbody element's innerHTML deep-equals the sentinel the errorPanel stand-in returned — one pair of assertions covering both the write and the held-off renderHistory, whose final `body.innerHTML = …` write would otherwise land a table repaint (the empty rows of a never-successful scope) over the panel, and whose stand-in-free helpers would reject the call instead of painting.
2. **A rejected ask still arms the throttle window.** A seeded clock at the file's THROTTLE_BASE and a getJson that rejects every call: fetchHistory(true) records one ask; fetchHistory(true) at base+3999 records nothing — the failed call stamped histFetchedAt before the await, so the event-driven retry inside the window is suppressed, and a stamp moved past the await or dropped leaves the dead server re-asked on every poll; fetchHistory(true) at base+4000 records the second ask — the same strict boundary the success path's landed arms pin.

**Acceptance criteria.** The two arms above, each an observable outcome: the recorded ask paths, the errorPanel call log, the promise's settle state and the histbody element's innerHTML deep-equal the arms' stated values. A one-sided change reddens this file: dropping or unwinding the catch arm reddens arm 1's resolves assertion (the rejection propagates) and its panel assertions; dropping the `return;` reddens arm 1's innerHTML pin — renderHistory's final write repaints the table html over the sentinel — or, if the rig's stand-ins throw first, its resolves assertion; rewording the title or passing anything but the identical Error reddens arm 1's log pin; writing the panel to any element but histbody, or the stand-in's return to anything but the element's innerHTML, reddens the element pin; moving the stamp past the await or into a branch the rejection skips reddens arm 2's second assertion, the in-window call recording a second ask.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the gate pair and the stamp's success-path placement (the landed throttle entry's five arms in this file), the real errorPanel's markup — the src/ui/gui/gui-client.ts page primitive this rig stubs, whose own surface stays where it is — openHistNewest's miss and the drill-down's detail, patch, transcript and prompts fetch catches (their own tests in this file), the query shape, payload parse and the Summary and Models modes (the historyQuery pins and test/gui-client-history-payload.test.ts and test/gui-client-history-run-payload.test.ts), the boot blob's onNewEvents dispatch's fetchHistory(true) flag (the landed dispatch entry's rig records it as a stand-in), and the sibling throttle bodies — refreshToday's gate landed as test/gui-client-team-refresh.test.ts, loadRoleRuns pinned by test/gui-client-drawer.test.ts's throttle test, the usage panel's gate pinned by the fetchView entry (plan bfcc74d, merged as f8e4d362b during this run) — those stay; this file joins a firing seam beneath them.

**Independence and dedupe.** Standalone — edits one existing test file and no src; independent of the fetchView entry (plan bfcc74d, merged as f8e4d362b during this run: a new file test/gui-client-report-throttle.test.ts over the Usage view's 60-second gate — different view, different file; both entries append at the END of ## Planned, which the merge resolver stacks), and no src behavior changes. A PLANS-DONE grep for "History unavailable" finds two matching lines, both inside the landed fetchHistory throttle entry (### heading at line 8): its out-of-scope line leaving the error path a future candidate and its anchors line naming the catch's errorPanel call — the candidate this entry takes. A grep for "fetchHistory" finds forty matching lines, classified by enclosing heading: nine inside the landed throttle entry, eight inside "Join the boot blob's onNewEvents dispatch" (its rig records fetchHistory(true) as a stand-in), five inside "Feed the dashboard's real /api/history output into its History view's render regions" (the payload seam's resolving-getJson drive), and eighteen across eleven entries that mention fetchHistory's call sites or dispatcher as context — the By model summary drill (3), the Newest failure button (3), the By model summary mode (2), the past-windows step buttons (2), the run drill-down card (2), the refreshToday throttle (1), the revert button (1), the Show patch button (1), the transcript search (1), the poll refresh (1) and the rerender replay (1) — no entry fires the catch arm, and no finished plan covers it.

**Anchors verified at main f8e4d362b** (the worktree explored at 315a937ef; the only change between the two tips is the fetchView entry's PLANS.md append — a git diff over src, test and PLANS-DONE.md between them is empty — so every anchor below holds at f8e4d362b). The catch arm in src/ui/gui/gui-client-history.ts's `async function fetchHistory(throttled)` — the `$("histbody").innerHTML = errorPanel("History unavailable", err);` write and the `return;` after it, the blob's only errorPanel call (the name occurs once in the two lifted blobs, at that line, outside gui-client.ts's definition) — with `let histFetchedAt = 0;` and the stamp before buildHistoryView(), syncHistoryRoles(lastStatus) and the awaited getJson(historyQuery(...)); renderHistory()'s `const body = $("histbody"); if (!body) return;` opener and its final `body.innerHTML = historyNoteHtml(...) + ...` write; buildHistoryView's `if (!buildOnce("history", ...)) return;` early return and syncHistoryRoles's `if (!d) return;` guard; the real errorPanel(title, err, cls) in src/ui/gui/gui-client.ts returning the escaped title and errMessage markup; the historyFetchScope rig in test/gui-client-history.test.ts (the ten injected keys — recall, store, buildOnce, $, icon, lastStatus, markActive, errorPanel, getJson, Date — `$` as `() => undefined` and errorPanel as `(title: string) => title`, THROTTLE_BASE = 10_000, and the six rejecting getJson stand-ins driving fetchHistDetail, the drill-down fetches and openHistNewest rather than fetchHistory, every fetchHistory call site sitting at or before the By model test); and the greps — "History unavailable" once in src/ui/gui/gui-client-history.ts and zero times in test/, the two PLANS-DONE hits above and the forty-line fetchHistory classification.

### Pin the Usage view's fetchView throttle to its 60-second gate contract — GUI_CLIENT_REPORT_VIEWS_JS's windowView factory `async function fetchView(throttled)` gate pair (the `if (throttled && Date.now() - fetchedAt < 60000) return;` guard and the `fetchedAt = Date.now();` stamp that runs before the quarantine disarm, the panel rebuild and the awaited endpoint GET) — to the throttle behavior it implements: a new test builds the served report-view chain in one new Function scope whose keys are the quarantine test's stand-ins plus a fake-clock Date parameter, and fires the fetchReport delegate across the fresh-boot first call, the in-window suppression, the strict +60000 boundary, the unforced bypass term and the stamp anchoring (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, throttle-body sub-family, usage half: the on-main onNewEvents dispatch entry's out-of-scope line names "fetchReport's delegation to the Usage panel's 60-second gate (src/ui/gui/gui-client-report-views.ts)" a named future candidate, the landed refreshToday entry's heading leaves "the usage fetch" body a future candidate, and the waiting fetchHistory entry (unmerged at planning time) takes the fetchHistory callee's body and records the usage gate as only indirectly pinned — this entry takes the usage callee's gate, the last of the four onNewEvents callees' bodies without a direct firing seam: refreshToday landed as test/gui-client-team-refresh.test.ts, fetchHistory waits on the pending entry, loadRoleRuns is pinned by test/gui-client-drawer.test.ts's "loadRoleRuns throttles repeat polls to one fetch per 5 s unless forced, and skips when closed" — no test fires the gate's window: the only fetchReport(true) call in test/ is test/gui-client-report.test.ts's quarantine-arm test, which fires it on the real clock milliseconds after a first fetch and pins only that the suppressed refetch returns before any rebuild (the armed Release label survives), the step and render tests fire fetchReport() unforced, and no test/ file mentions 60000 or fetchedAt for the gate — so moving the stamp above the gate self-suppresses every event-driven refetch (the diff is always 0, the Usage panel goes stale forever on events), and widening or narrowing the window, flipping the strict less-than, or making the gate unconditional each leave the suite green)

**Goal.** fetchView is the Usage and Failures views' single fetch path, and the Usage panel's event-driven refetch runs through its throttle: the boot blob's onNewEvents dispatch fires fetchReport(true) when the view is Usage (src/ui/gui/gui-client-boot.ts's `if (activeView === "usage") fetchReport(true);`), the delegate `function fetchReport(throttled) { return usage.fetch(throttled); }` passes the flag to the windowView factory's fetchView, and the gate `if (throttled && Date.now() - fetchedAt < 60000) return;` subjects only the event-driven flag to the 60-second window while `fetchedAt = Date.now();` stamps before the disarm, the rebuild and the awaited GET. The view-routing switch and every internal call site (the day/since/step/role pickers, the Refresh button, the quarantine card's repaint callback) call fetchView() unforced, so the unforced term is the user's path. The gate's early-return side effect is pinned — test/gui-client-report.test.ts's "the Failures release arm is throttle-safe and clears on a new arm or a click elsewhere" fires fetchReport(true) on the real clock milliseconds after a first fetch and asserts the armed Release label survives — but the window itself is pinned nowhere: that test passes under any positive window, no test fires at the +60000 boundary, and the stamp's position is unpinned — moving it above the gate makes every throttled call self-suppress (the diff is always 0), which freezes the Usage panel on events with every suite green. This entry builds the served chain with a fake clock and fires the gate across five arms.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-report-throttle.test.ts. The rig follows the served-chain pattern the report tests use (test/gui-client-report.test.ts's quarantine test builds [ESC_LINE, clientRegion("panel-build"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS] in one new Function with injected stand-ins and returns { fetchReport, fetchFailures }): build the same chain in one new Function whose keys are the quarantine test's inject set plus a "Date" parameter — a fake clock `{ now: () => clock }` over a mutable clock the arm advances by hand, shadowing the global exactly the way test/gui-client-team-refresh.test.ts shadows Date — and return { fetchReport }. The shadow reaches exactly the contract: the chain's only Date reads are the gate and the stamp (a grep of the three report blobs finds Date.now() only on gui-client-report-views.ts's two gate lines; gui-client-report.ts and gui-client-report-chart.ts hold no Date use at all, the panel-build region (src/ui/gui/gui-client.ts's buildOnce) is Date-free, and ESC_LINE is the script's pure esc line). The inject set: byId elements for the eight view ids the chain builds and wires at scope build (report, failures, usagebody, failbody, usagewindow, failwindow, usagerole, failrole — the chain constructs both windowView configs and calls wireClicks on both at build time), noop markActive/recall/store, lastStatus null, a getJson recorder pushing the ask's path and resolving a { markdown } document so the render path succeeds, errorPanel errorPanelDiv, a clickClosest stand-in, renderMarkdown identityMarkdown, icon iconStub, the reportFormatStubs spread, workSplit and postAction — the same stand-ins the quarantine test builds, with the Date key added. The default toolbar (noopRecall answers null) yields days 14 and no since window, so every ask is "/api/report?days=14". Each arm builds the scope with a seeded clock at epoch scale (the team-refresh rig's pattern, so the `let fetchedAt = 0` zero start never fakes a window) and fires fetchReport — the delegate, so the flag pass-through is exercised with the arms.

**Arms (five).** The observables are the recorded ask paths and the Usage body's painted innerHTML.
1. **A fresh scope's first throttled call fetches.** fetchReport(true) at the base records exactly one ask — "/api/report?days=14" — the fresh-boot contract the real clock gives the page. An unconditional gate (any throttled call returns) or the stamp moved above the gate (the diff is always 0) records zero asks and reddens this arm.
2. **The in-window throttled call is suppressed, with the fetch path's side effects unreached.** fetchReport(true) at the base records the ask; fetchReport(true) at base+59999 records nothing, and the Usage body's innerHTML is still the first render's markup — no Loading… repaint, no re-render past the gate.
3. **The window is strict: the call at exactly +60000 fetches.** The same sequence with the second call at base+60000 records two asks — flipping `<` to `<=` reddens this arm alone, and moving the window off 60000 reddens this arm or arm 2 (the pair straddles the boundary).
4. **The unforced term short-circuits the gate and stamps regardless.** fetchReport() at the base and at base+1 record two asks (the unforced call never throttles — the user's picker and Refresh path); fetchReport(true) at base+2 records nothing — the unforced pair armed the window. Dropping `throttled &&` reddens the back-to-back pair.
5. **Suppression does not re-stamp.** The calls at the base (fetch), base+59999 (suppress) and base+60001 (fetch) record three asks — the window stays anchored at the last real fetch; stamping inside the suppress return slides the window and reddens this arm.

**Files touched.** A new test/gui-client-report-throttle.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** Each arm an observable outcome: the recorded ask paths array deep-equals the sequence the arm states, and arm 2's body innerHTML is byte-identical after the suppressed call. A one-sided change reddens this file: moving the stamp above the gate reddens arms 1, 3 and 5 (every throttled call self-suppresses — the first records zero asks); making the gate unconditional reddens arm 1; deleting the stamp leaves fetchedAt at its zero start so no call ever suppresses and arms 2, 4 and 5's suppression expectations fail (the suppressed call fetches); flipping `<` to `<=` reddens arm 3; moving 60000 to any other value reddens arm 2 or arm 3; dropping `throttled &&` reddens arm 4's back-to-back pair (the second unforced call suppresses). The existing pins stay untouched: the quarantine test's early-return-no-disarm pin, the step tests' unforced click-driven refetches, and the render/payload tests' served-document asserts all live in other files.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the gate's early-return side effect on the armed quarantine button (pinned by test/gui-client-report.test.ts's "the Failures release arm is throttle-safe and clears on a new arm or a click elsewhere"), the unforced bypass's user-facing path (test/gui-report.test.ts's step tests fire unforced click-driven refetches within the window and pin their asks), the Usage render and served-document joins (test/gui-client-report-payload.test.ts's runUsage and the test/gui-report.test.ts render tests), the Failures view's unforced fetch path and its quarantine card (test/gui-client-failures-payload.test.ts and the report tests), the dispatcher's fetchReport(true) flag and its view guard (the waiting onNewEvents entry's arms), switchView's view-switch refetch (test/gui-client-boot.test.ts records it), the sibling throttle bodies — refreshToday's 20-second gate (landed: test/gui-client-team-refresh.test.ts), fetchHistory's 4-second gate (the waiting fetchHistory entry), loadRoleRuns's 5-second gate and open-role guard (pinned: test/gui-client-drawer.test.ts) — those stay; this file joins a firing seam beneath them.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the waiting onNewEvents entry (a new test file over the boot blob; this file fires the report-view chain, a different asset) and of the waiting fetchHistory entry (test/gui-client-history.test.ts, the history asset); the only shared point with any waiting change is the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "fetchReport" at main's tip finds seven matching lines and classifies every one: the refreshToday entry's heading (its dedupe parenthetical leaves "the usage fetch" body a future candidate), the rerender entry's out-of-scope line (leaving onNewEvents's four throttled refetches, fetchReport(true) named, a future candidate), the refresh entry's out-of-scope line (likewise), and the four Usage render seams — the /api/report payload entry's heading and approach line ("call fetchReport() and assert against the painted innerHTML"), the prompt-tokens tile entry's test line ("the `fetchReport` seam with `reportFormatStubs`") and the notional-spend entry's acceptance line ("running `fetchReport` with injected stand-ins") — none fires the gate's throttled arm or mentions its window; the pending fetchHistory entry's out-of-scope line names the usage gate "indirectly" pinned by the quarantine test and leaves it, this entry takes it directly. The test/ grep for "fetchReport(true)" finds one call (test/gui-client-report.test.ts's quarantine test), and the grep for "60000" or "fetchedAt" across the report test files finds fourteen matching lines and classifies every one: the quarantine test's comment prose ("Usage fetches first so its fetchedAt is set"), and thirteen persisted since-window pins in test/gui-report.test.ts and test/gui-client-report-payload.test.ts — the 3600000/21600000 window constants and the stepped-window assertions that carry them, whose decimal text contains the digits — no gate pin.

**Anchors verified at main a5edc1c83.** The gate and stamp — `let fetchedAt = 0;` and `async function fetchView(throttled) { if (throttled && Date.now() - fetchedAt < 60000) return; fetchedAt = Date.now();` inside the windowView factory (src/ui/gui/gui-client-report-views.ts), the disarm comment above the rebuild ("Only a fetch that actually rebuilds does this: a throttled fetch that returns early above must not clear a button the user has armed"), the factory's return `{ fetch: fetchView, wireClicks, syncRoles }`, the usage config (panelId "report", defaultDays 14, errorTitle "Usage report unavailable") and the delegate `function fetchReport(throttled) { return usage.fetch(throttled); }`; the callers — gui-client-boot.ts's view-routing `if (v === "usage") fetchReport();` and onNewEvents's `if (activeView === "usage") fetchReport(true);` (the only flagged call in src/ui/gui/); the existing pins — the quarantine test's build and two fires (test/gui-client-report.test.ts), the step tests' unforced click refetches (test/gui-report.test.ts), the payload rig's runUsage (test/gui-client-report-payload.test.ts); and the chain-safety grep — Date.now() only on the two gate lines across the three report blobs, no Date in gui-client-report.ts, gui-client-report-chart.ts or the panel-build region.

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
