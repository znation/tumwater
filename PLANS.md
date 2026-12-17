# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the boot blob's onNewEvents dispatch — GUI_CLIENT_BOOT_JS's `function onNewEvents()` statement (the unforced `refreshToday(false)` and `loadRoleRuns(false)` calls, the `activeView === "history"` and `activeView === "usage"` guard arms, and the forced `fetchHistory(true)` and `fetchReport(true)` refetches they drive) — to the event refetches they fire: a new test extracts the statement from the blob the way test/gui-client-boot-refresh.test.ts extracts the refresh statement, rebuilds it in a new Function scope that declares the blob's activeView let seeded per firing and injects the four refetch recorders, and fires over the Team, History, Usage and Failures views — pinning the unforced pair every event fires, the forced history and report refetches behind their exact view guards, the call order, and the statement as the blob's pure synchronous fan-out that fetches nothing itself (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, onNewEvents half: the landed refresh entry's out-of-scope list names "onNewEvents's own throttled refetches (refreshToday, fetchHistory, fetchReport, loadRoleRuns — the team surface)" a future candidate, the landed boot-tail entry leaves "onNewEvents's throttled refetches," and the landed rerender entry's out-of-scope line scopes them out as "the same out-of-scope list's other half, the team surface, unpinned by name today" — this entry takes the dispatch statement those phrases leave, and the four callees' own throttle bodies stay a named future candidate; no test fires the statement — a test/ grep for "onNewEvents" at main's tip finds only test/gui-client-boot-refresh.test.ts, which pins its call site (refresh's event-tail guard, "A changed event tail refetches the views events move") with the real one stubbed as a recorder, and test/gui-client-boot-tail.test.ts's two mentions are comment-only, while the nearest pins are the callees' view-switch siblings — switchView's fetchHistory/fetchReport recorders in test/gui-client-boot.test.ts record the view-routing region's refetch without arguments, never this statement — so dropping a call leaves a panel stale after new events, flipping a flag hands the callee the wrong gate, and breaking a view guard refetches the wrong view's source, with every suite green)

**Goal.** onNewEvents() is the event-driven refetch dispatcher: refresh()'s render tail records the last event item's ts:type:source key and, when a poll brings a different tail, calls onNewEvents() exactly once (the guard pinned in test/gui-client-boot-refresh.test.ts). The statement's comment states the contract — "New events are what move the numbers the other panels show (today's merges, the History rows, the open role's recent runs), so they refetch on that signal, each throttled" — and the body is that contract: today's stats and the open role's recent runs refetch unforced, each callee's own throttle gate deciding whether the fetch runs, and the active view's own source refetches with the throttled flag when the view is History or Usage. No test fires the body: the refresh seam test stubs it as a recorder and pins only the call site, the tail file's mentions are comments, and switchView's pins in test/gui-client-boot.test.ts record the view-routing region's fetchHistory/fetchReport refetch, a different statement. So dropping a call leaves a panel stale after new events with every suite green, flipping a force/throttled flag hands the callee the wrong gate — an unthrottled refetch on every poll, or a refetch that never lands — and breaking a view guard refetches the wrong view's source. This entry creates one test that extracts onNewEvents from the served blob and fires it over seeded views.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-boot-newevents.test.ts. The rig follows the refresh seam's extraction pattern (test/gui-client-boot-refresh.test.ts lifts one statement out of GUI_CLIENT_BOOT_JS into a new Function scope; the landed rerender feature's rig the same): extract the statement with the regex `/function onNewEvents\(\) \{[\s\S]*?\n  \}/` — the opener `function onNewEvents()` occurs exactly once in the blob (the name occurs twice: the definition and refresh's single call site) — verified against the blob: the match is exactly the six-line statement, 183 characters, and the non-greedy close lands on the statement's own two-space close because the body holds no nested close. Assert the match is non-empty before building, so a rename or deletion reddens the rig the way clientRegion throws on a missing region. Firing: a build helper takes the activeView seed and returns a fire closure — the extracted text becomes the body of a new Function whose four parameters are the four called names, refreshToday, fetchHistory, fetchReport and loadRoleRuns, each a recorder pushing [name, flag] into one shared call log, and whose body declares `let activeView = <seed>` above the statement and returns onNewEvents() — the seeded-states pattern the rerender rig uses. The statement holds no await and the recorders return undefined, so firing completes synchronously.

**Arms (four).**
1. **The Team view's event refetch is the unforced pair, in order.** With activeView "team" — and, in the same arm, "failures", the guards' exact-match siblings — firing records exactly [["refreshToday", false], ["loadRoleRuns", false]]: refreshToday first, loadRoleRuns last, both unforced, so each callee's own gate decides — refreshToday's 20-second window and todayLoading guard (src/ui/gui/gui-client-team.ts), loadRoleRuns's 5-second drawerRunsAt window and open-role guard (src/ui/gui/gui-client-drawer.ts) — and fetchHistory and fetchReport stay silent.
2. **The History view adds the forced history refetch.** With activeView "history", firing records [["refreshToday", false], ["fetchHistory", true], ["loadRoleRuns", false]] — fetchHistory sits between the pair, flagged true, the flag that subjects it to its 4-second histFetchedAt gate (src/ui/gui/gui-client-history.ts).
3. **The Usage view adds the forced report refetch.** With activeView "usage", firing records [["refreshToday", false], ["fetchReport", true], ["loadRoleRuns", false]] — fetchReport's true flag reaches the Usage panel's 60-second fetchedAt gate through usage.fetch (the windowView factory's fetchView in src/ui/gui/gui-client-report-views.ts, whose comment names the throttling "Usage's event-driven refetch").
4. **The dispatcher is a pure synchronous fan-out.** The fired body names no identifier beyond the four recorders and activeView — it calls no getJson, awaits nothing, and holds no state of its own: every fetch is a callee's own — and the definition is the blob's only one, its single call site being refresh()'s `key !== lastEventKey` event-tail guard, which test/gui-client-boot-refresh.test.ts already pins; this file pins only the statement's body.

**Files touched.** A new test/gui-client-boot-newevents.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** All four arms, each an observable outcome: the stand-in call log deep-equals the sequence each arm states for the painted page format the dashboard serves. A one-sided change reddens this file: deleting or renaming the statement fails the extraction assert (the non-empty check); swapping refreshToday(false) for refreshToday(true) fails arms 1-3's logged flags — the only other pin of a refreshToday flag is the boot tail's, the blob's forced refreshToday(true) call in test/gui-client-boot-tail.test.ts, a different statement; flipping fetchHistory(true) to false fails arm 2 and fetchReport(true) to false fails arm 3 — switchView's pins record their callees without arguments, so the dispatcher's flags are pinned nowhere else; dropping either view guard (making its fetch unconditional) fails arm 1 (the extra refetch appears in the pair-only log) and inverting a guard's comparison to !== fails arms 2-3 (the flagged refetch leaves its view and appears in the Team-view log); reordering loadRoleRuns ahead of refreshToday fails arms 1-3's order; adding a fifth call or any unbound name fails arms 1-3 (the four-parameter scope throws on it) and arm 4's name list; adding `await` to any call makes the non-async Function body a syntax error and reddens every arm. The call site stays pinned in test/gui-client-boot-refresh.test.ts and the view-switch refetches in test/gui-client-boot.test.ts, so this file pins only the statement's seam.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the four callees' own throttle bodies — refreshToday's 20-second gate and todayLoading guard (src/ui/gui/gui-client-team.ts), fetchHistory's 4-second histFetchedAt gate (src/ui/gui/gui-client-history.ts), fetchReport's delegation to the Usage panel's 60-second gate (src/ui/gui/gui-client-report-views.ts), loadRoleRuns's 5-second drawerRunsAt gate and open-role guard (src/ui/gui/gui-client-drawer.ts) — no test fires their bodies (a test/ grep for "histFetchedAt" and "drawerRunsAt" finds no file, and the refreshToday, todayLoading and todayAt names appear only in test/gui-client-boot-tail.test.ts's comment prose about the boot flag), the team surface, a future candidate this entry's sibling phrases leave; the dispatcher's call site and refresh's event-tail key guard (pinned in test/gui-client-boot-refresh.test.ts), switchView's view-switch refetches (pinned in test/gui-client-boot.test.ts), rerender()'s lastStatus replay (the landed rerender entry's firing seam, test/gui-client-boot-rerender.test.ts), the blob's boot tail (landed: test/gui-client-boot-tail.test.ts), pollLoop's reschedule chain and pollSignal's bound (firing pins in test/gui.test.ts), and the blob's click/change delegates (test/gui-client-boot-delegates.test.ts) — those stay; this file joins a firing seam beneath them.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the landed rerender feature (test/gui-client-boot-rerender.test.ts — a different statement of the same blob) and of the refresh, tail and keydown seams (different statements, different files): no src edit, the only shared point being the END-of-##-Planned append the merge resolver takes. A PLANS-DONE grep for "onNewEvents" at main's tip finds twelve matching lines and classifies every one: the landed rerender entry's three (its heading's dedupe parenthetical and its Out-of-scope line both leaving onNewEvents's throttled refetches, the four calls named, and its Anchors line naming lastEventKey/onNewEvents the poll region's position), the landed boot-tail entry's three (its arm 1 flag-contract prose naming onNewEvents's refreshToday(false) as the unforced sibling, its Out-of-scope line leaving "onNewEvents's throttled refetches," and its Anchors line naming the unforced call site an anchor), and the landed refresh entry's six (its stand-ins line stubbing onNewEvents as a recorder, arms 1 and 5's call-site pins, its acceptance criteria's guard-reddening list, its out-of-scope line naming the four callees' bodies the team surface, and its anchors line) — none fires the dispatcher's body or pins its four flags. The test/ listing at main's tip finds no gui-client-boot-newevents file.

**Anchors verified at main 9d59d02ed.** The statement in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS — the six-line `function onNewEvents()` body, the opener occurring exactly once in the 13487-character blob (the name twice: definition and call site), the extraction regex's match verified by node simulation against the source (183 characters; src/ui/gui/ identical between this worktree's tip and main), the rig simulation fired over four seeded views (Team and Failures: the unforced pair; History and Usage: the pair plus the forced refetch between them); the comment above the statement naming the refetch contract; refresh()'s `if (lastEventKey !== null && key !== lastEventKey) onNewEvents();` guard; the four callees and their gates — refreshToday's `if (todayLoading || (!force && Date.now() - todayAt < 20000)) return;` with its `let todayAt = 0;` and `let todayLoading = false;` (src/ui/gui/gui-client-team.ts), fetchHistory's `if (throttled && Date.now() - histFetchedAt < 4000) return;` (src/ui/gui/gui-client-history.ts), fetchReport delegating to usage.fetch's `if (throttled && Date.now() - fetchedAt < 60000) return;` with the "Usage's event-driven refetch" comment (src/ui/gui/gui-client-report-views.ts), loadRoleRuns's `if (!role || (!force && Date.now() - drawerRunsAt < 5000)) return;` (src/ui/gui/gui-client-drawer.ts); the existing pins — the refresh seam test's call-site pin and recorder, switchView's argumentless fetchHistory/fetchReport recorders in test/gui-client-boot.test.ts, the tail file's comment-only mentions; and the extraction precedent (test/gui-client-boot-refresh.test.ts's GUI_CLIENT_BOOT_JS import and regex lift).

### Pin the team view's refreshToday throttle to its gate contract — the GUI_CLIENT_TEAM_JS `let today = null;` block (the `todayLoading || (!force && Date.now() - todayAt < 20000)` guard, the `today = await getJson("/api/report?days=1", pollSignal())` fetch with its `todayAt = Date.now()` stamp, the catch that keeps the last numbers, and the `lastStatus && activeView === "team"` repaint) — to the throttle behavior it implements: a new test lifts the block out of GUI_CLIENT_TEAM_JS the way the boot-blob rigs lift statements — the block sits in the asset's unnamed today's-progress area between the alerts:end and stats:start markers, so the rig regexes the asset directly — rebuilds it in a new Function scope that shadows Date as a fake-clock parameter and injects a getJson recorder, a pollSignal recorder, lastStatus, activeView and a renderStats recorder, and fires it across the window, the force flag, the in-flight guard, the repaint guards and the rejection path (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's team surface, refreshToday half: the landed boot-tail entry's out-of-scope list names "refreshToday's own throttle body (the 20-second gate and its todayLoading guard — unpinned by name today, the team surface)" a future candidate this entry takes, the landed refresh entry's out-of-scope list names "onNewEvents's own throttled refetches (refreshToday, fetchHistory, fetchReport, loadRoleRuns — the team surface)" likewise, and the onNewEvents dispatch entry now on main keeps "the four callees' own throttle bodies" as its named future candidate — this entry takes the refreshToday callee's body, leaving fetchHistory, the usage fetch and loadRoleRuns bodies future candidates; no test fires the body — a test/ grep for "refreshToday", "todayAt" and "todayLoading" finds only test/gui-client-boot-tail.test.ts's comment prose, a test/ grep for "/api/report?days=1" finds the server-side window-default pins in test/gui-report.test.ts and the two stats-region feeds (test/gui-client-team-stats-payload.test.ts, test/gui-client-payload.test.ts), and neither names the region rig's getJson stand-in a refreshToday body — so flipping the window's strict less-than, dropping the force term, dropping the todayLoading term, widening the repaint's view guard or stamping todayAt before the await each leaves the suite green while the dashboard refetches in a loop, stalls a rejected day's retry, or repaints the wrong view)

**Goal.** Give the team view's day-stats refetcher a firing seam: refreshToday is the only
fetch in the blob family whose gate contract — the 20-second window, the force bypass, the
in-flight guard, the view-guarded repaint and the reject-and-keep path — no test executes, and
the two callers the contract serves (onNewEvents's unforced `refreshToday(false)` and the boot
tail's forced `refreshToday(true)`) are pinned only as recorded calls, never as behavior.

**Approach.** Test-only; no src edits. One new test file, test/gui-client-team-refresh.test.ts.
The rig: the block is not inside a marked region — test/helpers/gui-client-scope.ts's clientScope
runs named regions of GUI_CLIENT_JS only, and the block sits between the alerts:end and
stats:start markers — so the test imports GUI_CLIENT_TEAM_JS from src/ui/gui/gui-client-team.ts
and lifts the block with a regex anchored on its unique opener `let today = null;` running to
the first two-space-indented closing brace (`/let today = null;[\s\S]*?\n  \}/` — verified
against the asset: the opener occurs exactly once and the match is 449 characters ending at
refreshToday's close `renderStats(lastStatus);\n  }`); assert the match non-empty before
building, the way test/gui-client-boot-tail.test.ts does, so a rename or deletion reddens the
rig instead of silently testing nothing. The rebuild: new Function whose six parameters are
getJson, pollSignal, Date, lastStatus, activeView and renderStats — Date is a fake clock
`{ now: () => clock }` over a mutable clock the test advances, shadowing the global so the
body's two Date.now() reads resolve to the rig's clock — the blob's state lets lastStatus and
activeView enter as parameters seeded per scope, and the body ends
`return { refreshToday, peek: () => ({ today, todayAt, todayLoading }) };` so the test observes
the three lets directly; renderStats stays a recorder (the render helpers' real bodies stay
pinned where they are pinned today).

**Arms.** Each an observable outcome of firing the extracted block:

1. **The first unforced fetch stamps the window.** A fresh scope (epoch-scale clock, todayAt
   starting 0) firing refreshToday(false) calls getJson exactly once with "/api/report?days=1"
   and pollSignal()'s signal; once the call resolves, peek shows today equal to the resolved
   payload, todayAt equal to the clock value at resolve, and todayLoading false. The zero-start
   todayAt is the blob's fresh-boot contract: at any epoch-scale clock the first unforced call
   passes the window gate.
2. **The window suppresses, then passes at exactly 20 seconds.** A second unforced call at
   clock +19999 adds no getJson call (the counter stays 1); an unforced call at clock +20000
   refetches (counter 2, todayAt restamped to +20000) — the gate is the strict `< 20000`, so the
   boundary is inclusive.
3. **The force flag bypasses the window.** A forced call one millisecond inside the window
   refetches immediately (the counter increments) — the flag answers the boot fetch and the
   event-driven sibling alike.
4. **The in-flight guard swallows concurrent callers.** With the first call's getJson promise
   held unresolved, a second unforced call and a third forced call each return without a getJson
   call (the counter stays 1); once the held promise resolves, the next call proceeds. The
   todayLoading term blocks both the unforced and the forced caller.
5. **The repaint's exact guards.** A successful fetch in a scope seeded with lastStatus and
   activeView "team" calls renderStats once with that lastStatus; the same fetch in a scope
   seeded activeView "history", or with lastStatus null, calls it zero times.
6. **The rejection path keeps the last numbers.** A getJson that rejects leaves peek.today at
   its previous value and peek.todayAt at its previous stamp — so the next unforced call
   refetches immediately, the stamp never having moved — resets todayLoading to false, and still
   calls renderStats: the repaint runs after the catch.

**Acceptance criteria.** The six arms, each as stated: the call counter and the peek values at
each firing point are the observable outcomes, and the boundary arms are the exact +19999 and
+20000 clock steps. A one-sided change reddens this file: flipping the gate's `<` to `<=`
reddens arm 2's +20000 step; dropping the force term reddens arm 3; dropping the todayLoading
term reddens arm 4's two swallowed calls; changing the repaint's `activeView === "team"` to a
truthiness check reddens arm 5's history scope; moving the repaint inside the try reddens arm
6's renderStats count; stamping todayAt before the await reddens arm 6's unstamped-todayAt
observation and arm 2's restamp value. The callers keep their own pins — the boot-tail seam's
force-flag record (test/gui-client-boot-tail.test.ts) and the onNewEvents dispatch
entry's recorder (its build, test/gui-client-boot-newevents.test.ts) — so this file pins only
the body's behavior.

**Files touched.** One new file, test/gui-client-team-refresh.test.ts; no src or existing test
edited.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of
the onNewEvents dispatch entry now on main (a different statement of a different asset: that entry
regexes GUI_CLIENT_BOOT_JS's dispatch statement and records its four refetch calls, this entry
regexes GUI_CLIENT_TEAM_JS's refreshToday block and executes its body — no file overlap, and
the two builds would create different test files). A PLANS-DONE
grep for "refreshToday" classifies every hit: the boot-tail entry (quotes the throttle line as
its force-flag anchor and scopes "refreshToday's own throttle body (the 20-second gate and its
todayLoading guard — unpinned by name today, the team surface)" out as the future candidate this
entry takes), the refresh entry (its out-of-scope list names the team surface), and the
settings-config and team-stats entries (each names the getJson endpoint as an anchor; the
team-stats rig paints the stats region over a hand-built getJson stand-in and never fires
refreshToday, whose block lies outside the stats region's markers). A test/ grep for
"refreshToday", "todayAt" and "todayLoading" finds only test/gui-client-boot-tail.test.ts's
comment prose; a test/ grep for "/api/report?days=1" finds test/gui-report.test.ts's
server-side window-default pins and the two stats-region feeds — no file fires the body. The
test/ listing finds no gui-client-team-refresh file.

**Anchors verified at main 77b3cd831.** The block text in src/ui/gui/gui-client-team.ts — the
opener occurs once, the extraction regex's 449-character match ends at refreshToday's closing
brace, and the rebuild with all six arms was simulated by node against the real source before
planning (the +19999/+20000 boundary, the force bypass, the in-flight guard, the rejection's
kept payload and unstamped todayAt with its repaint, and the view and lastStatus repaint
guards); the block's placement between the alerts:end and stats:start markers (no region of its
own, hence the direct-regex rig — clientScope runs named regions of GUI_CLIENT_JS only);
refreshToday's two callers in src/ui/gui/gui-client-boot.ts (onNewEvents's `refreshToday(false)`
in the poll region, the boot tail's `refreshToday(true)`); the extraction precedents
(test/gui-client-boot-tail.test.ts's direct blob regex with its non-empty assert, test/gui-client-boot-refresh.test.ts's
statement lift); and the existing pins — the boot-tail seam's force-flag record and the stats
region's today.totals reads (test/gui-client-team-stats-payload.test.ts).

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
