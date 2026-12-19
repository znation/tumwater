# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Director counts, part 4/6: the director's runs lease a pooled worktree slot, and its dedicated `.tumwater/worktrees/director` checkout retires (planned 2026-12-19 by the operator; design in plans/director-counts.md "Follow-on simplifications"; requires Director counts part 1/6 landed; touches src/runner/runner-run.ts src/git/worktree.ts src/git/worktree-pool-startup.ts src/doctor/doctor-contention-checks.ts and their tests)

**Goal.** Since the worktree pool merged, the director is the only role with a checkout of its
own; worktree.ts's `ensureWorktree` says it "serves the director only". Once part 1/6 has the
director holding one of the `maxConcurrent` permits, it fits in the pool, which has
`maxConcurrent + 1` slots (`slotCount`). Its config-request file is no obstacle:
`applyConfigRequest` (src/config/config-request.ts) reads it from the run's own worktree
(`ctx.wt`), as it already does for the feature role's check declaration on a pooled slot.

**Approach.**
- src/runner/runner-run.ts `runOncePhase`: the director's branch keeps only its image-reroute
  clearing. It then runs through `runOnceInLeasePhase` like every role, with no
  `useWorktree(…worktreePath…)` arm. `runWithWorktreePhase`'s `leasedDir` becomes required, and
  its `?? ensureWorktree(…)` fallback goes.
- `slotPinnedForResume` also takes whether the runner resumes (part 1/6's `RoleRunner.resumes`):
  a run that never resumes never pins its slot, because the director's interrupted prompt is
  re-queued fresh and nothing would ever release the pin.
- src/git/worktree.ts: `ensureWorktree` stays as a test-support export — test/ uses it as the
  fixture workhorse for creating a role worktree (42 test files, including test/worktree.test.ts's
  behavior cluster and its serializeSetup coverage), and exports.test.ts accepts it because test
  files count as users. Retire its src-side use: drop the now-unused `ensureWorktree` import from
  src/runner/runner-run.ts and update the function's doc comment, which still says it "serves the
  director only", to say it has no src caller left and exists for the test fixtures. Keep what
  `ensureDetachedWorktree` and the legacy removal share.
- src/git/worktree-pool-startup.ts `retireLegacyRoleWorktrees`: drop the `name !== DIRECTOR_ROLE`
  exclusion. The old `director` checkout then retires at startup like every pre-pool role dir: the
  director is never resumable, so it is removed, and its branch keeps any commit.
- src/doctor/doctor-contention-checks.ts `leftoverWorktreeDirs`: drop the same exclusion, so a
  `director` dir that somehow survives reads as a leftover.

**Acceptance criteria.**
- A director run with an inbox prompt leases a `_slot-<n>` (slots.json shows a `run` lease for
  `director`), authors on `tumwater/director`, consumes a `.tumwater-config-request.json` left at
  that slot's root, and releases the slot detached and unpinned.
- An aborted director run releases its slot unpinned and re-queues its prompt.
- Given a project with a usable `.tumwater/worktrees/director` checkout and a `tumwater/director`
  branch carrying an unmerged commit, startup removes the dir and the branch still carries the
  commit.
- No src file calls `ensureWorktree` anymore (the export itself remains for the test fixtures, and
  its doc comment no longer claims it serves the director).

**Out of scope.** Resuming a director run (it still never resumes).

### Pin the dashboard page's pre-paint theme script to the read side of the tumwater- prefix round trip — the inline `<script>` in the head of src/ui/gui/gui-page.ts's GUI_PAGE (the page's first script block, the only one before the `<style>` tag: `try{var t=localStorage.getItem("tumwater-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch{}`) — to the contract it implements: a new test lifts the script block out of the served page, runs it in one new Function scope with localStorage and document stand-ins, and fires four arms — the saved-dark arm (getItem answering "tumwater-theme" with "dark" records exactly one getItem with "tumwater-theme" and exactly one setAttribute ("data-theme", "dark") on the documentElement stand-in, the script returning without throwing), the saved-light arm (the recorded setAttribute ("data-theme", "light")), the unrecognized-value arm (getItem answering "solarized" records the getItem and zero setAttribute calls — the attribute stays unset, so the page keeps following the system preference and the boot blob's current-theme read still sees empty), and the throwing-storage arm (a getItem that throws leaves the script completing without throwing and recording zero setAttribute calls) (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's theme-persistence read side, the round trip's last unpinned surface: the landed themetoggle entry pins the write side's listener (store("theme", next)) and the landed viewer-prefs entry pins the wrappers' "tumwater-" prefix and best-effort catch, and both name "the pre-paint script's read side (src/ui/gui/gui-page.ts's inline head script)" an out-of-scope future candidate this entry takes — no test pins the script at all, a test/ grep for "tumwater-theme" and "pre-paint" at main 9799483e2 finding only the two entries' header comments and the viewer-prefs rig's write-side assertions (which pin store/recall in gui-client.ts, not this script), so dropping the "tumwater-" prefix reads a bare "theme" key the write side never writes (the saved theme — the themetoggle's persisted choice — is lost on every reload), dropping the guard applies any stored string as data-theme and breaks the two-valued light/dark attribute the gui-styles.ts palette rules (:root:not([data-theme="light"]) and :root[data-theme="dark"]) and gui-client-boot.ts's current-theme read (getAttribute("data-theme") || matchMedia fallback) rely on, dropping the try/catch turns disabled storage (private mode, quota) into a throw during page parse, and writing any attribute but "data-theme" or targeting anything but document.documentElement deadens the re-apply; this entry's test file is new (test/gui-page-pre-paint-theme.test.ts) and edits no src — it shares no file with the landed viewer-prefs entry's test (test/gui-client-viewer-prefs.test.ts), the two pinning the same verbatim "tumwater-theme" string from opposite ends of the round trip, each reddening independently on a one-sided rename)

**Goal.** Close the theme-persistence round trip's read side. The dashboard's saved theme
survives a reload through two halves: the write half — the boot blob's themetoggle listener
calls store("theme", next) and the DOM_JS wrapper prefixes it "tumwater-" on localStorage (the
landed themetoggle and viewer-prefs entries pin both) — and the read half — the page's inline
pre-paint head script reads localStorage.getItem("tumwater-theme") verbatim, guards the value to
"light"/"dark", and writes data-theme on document.documentElement before first paint, so the
saved palette applies with no flash. The read half has no pin: a test/ grep for "tumwater-theme"
and "pre-paint" finds only header comments and the write-side rig's assertions, so a one-sided
change ships green — a dropped prefix reads a key nothing writes (every saved theme lost on
reload), a dropped guard applies any stored string as the theme attribute, a dropped catch turns
disabled storage into a parse-time throw.

**Approach.** One new test file, no src edit. Lift the head script out of GUI_PAGE (the page's
first `<script>…</script>` block — the only script before the `<style>` tag; the template's second
script block inlines GUI_CLIENT_JS near its end), assert the lift is non-empty the way the
themetoggle rig asserts its statement, and run the script body in one
new Function("localStorage", "document", …) scope over two stand-ins: a localStorage stand-in
recording each getItem's key and answering the seeded value (or throwing, in the throwing arm),
and a document stand-in whose documentElement records setAttribute calls (the themetoggle file's
RootStub shape). The script is synchronous and runs to completion on invocation — no handler
capture needed — and the arms fire it and read the two logs.

**Acceptance criteria.** Four arms plus the lift guard, each an observable outcome:

1. **A saved dark theme re-applies.** getItem answers "dark" — the run records exactly one
   getItem, with "tumwater-theme", and exactly one setAttribute, ("data-theme", "dark"), on the
   documentElement stand-in; the script returns without throwing.
2. **A saved light theme re-applies.** getItem answers "light" — the recorded setAttribute is
   ("data-theme", "light").
3. **An unrecognized saved value is not applied.** getItem answers "solarized" — the getItem is
   recorded ("tumwater-theme") and zero setAttribute calls land: the attribute stays unset, so
   the page follows the system preference (gui-styles.ts's prefers-color-scheme block governs)
   and the boot blob's current-theme read still sees no attribute and falls back to matchMedia.
4. **Disabled storage never throws at parse.** getItem throws — the lifted script runs to
   completion without throwing and records zero setAttribute calls; the page still parses.
5. **The lift is anchored.** A rename or reformat that loses the head script's `<script>…</script>`
   block leaves the lifted text empty and the rig's assert reddens (the themetoggle rig's
   missing-statement shape).

A one-sided change reddens this file: dropping or renaming the "tumwater-" prefix fails arms 1–3's
getItem pin; dropping the guard fails arm 3 (a setAttribute with the unrecognized value lands);
dropping the try/catch fails arm 4 (the throw escapes the run); writing "theme" instead of
"data-theme", or targeting document.body instead of document.documentElement, fails arms 1–2's
write pin.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the write side —
store/recall's wrappers and the "tumwater-" prefix (the landed viewer-prefs entry,
test/gui-client-viewer-prefs.test.ts) and the themetoggle listener's store("theme", next)
handoff and current-theme read (the landed themetoggle entry, test/gui-client-boot-themetoggle.test.ts);
the data-theme CSS rules (src/ui/gui/gui-styles.ts's palette blocks and the theme-sun/theme-moon
icon swaps); the themetoggle button's own markup (src/ui/gui/gui-page.ts); real localStorage or
browser emulation — the stand-ins record and throw by hand, the suite stays offline on node
built-ins.

**Independence and dedupe.** Standalone — no requires; test-only (creates
test/gui-page-pre-paint-theme.test.ts, edits no src), so it shares no file with any waiting
entry or the landed themetoggle and viewer-prefs entries' tests; the only shared point with
concurrent merges is the END-of-##-Planned append. A PLANS-DONE.md and PLANS.md grep for
"pre-paint", "head script", "data-theme" and "tumwater-theme" classifies every hit: the landed
themetoggle and viewer-prefs entries name this read side an out-of-scope future candidate ("the
pre-paint script's read side … separate surfaces this entry leaves for later", "recorded as a
future candidate"), and no finished or planned entry pins the script; the test/ listing finds no
gui-page-*.test.ts and no test file running the head script.

**Anchors verified at main 9799483e2.** The script — src/ui/gui/gui-page.ts's GUI_PAGE head,
`<script>try{var t=localStorage.getItem("tumwater-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch{}</script>`
immediately before `<style>${GUI_STYLES}</style>` (the page's two `<script>` blocks: this one and
the GUI_CLIENT_JS inline near the template's end; each quoted fragment occurs exactly once in the
file); the write side — GUI_CLIENT_BOOT_JS's themetoggle listener's store("theme", next) (src/ui/gui/gui-client-boot.ts)
and the DOM_JS wrapper's "tumwater-" prefix (src/ui/gui/gui-client.ts, marked
// viewer-prefs:start/end); the attribute's consumers — src/ui/gui/gui-styles.ts's
`@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) … }` and
`:root[data-theme="dark"] …` blocks, and src/ui/gui/gui-client-boot.ts's
`root.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)")…)` current-theme
read; the rig precedents — test/gui-client-boot-themetoggle.test.ts's extract-plus-new-Function
stand-in pattern (RootStub's setAttribute log) and test/gui-client-viewer-prefs.test.ts's
recording localStorage stand-in; the zero-pin fact above.

### Pin the run-act region's questions/queued/backlog acts to the team-view navigation contract they implement — the `if (act === "questions" || act === "queued" || act === "backlog")` branch of src/ui/gui/gui-client-run-act.ts (navigate with `location.hash = "team"` unless `activeView` is already "team", switch the Backlog card with setBacklogTab — the act's own name for questions/queued, entryRef(arg).file for a backlog arg — land the named row with toggleEntry(file, index) for a backlog arg, and scroll #backlogcard into view exactly once with { behavior: "smooth", block: "start" }) — to the navigation outcome it implements: a new test loads the run-act region into one clientScope and fires five arms — the questions arm from a non-team view (the location stand-in reads "#team", exactly one setBacklogTab with "questions", no toggleEntry call, exactly one scrollIntoView with { behavior: "smooth", block: "start" } on the backlogcard stand-in), the queued arm mirroring it with "queued", the backlog-with-arg arm (runAct("backlog", "bugs:1") — hash "#team", the call log records tab "bugs" then entry "bugs:1", toggleEntry receiving ("bugs", 1), one smooth/start scroll), the backlog-without-arg arm — the Backlog stat tile's shape (hash "#team", zero tab and toggle calls, one smooth/start scroll), and the team-view arm (activeView "team" — the location stand-in stays empty, the tab still switches, one smooth/start scroll) (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's run-act navigation surface: it takes the landed view-scroll entry's out-of-scope note naming this branch's `$("backlogcard").scrollIntoView` "a future candidate to record its options the way this entry records the doctorcard's", and with it the branch's two other unpinned halves — the questions and queued acts, which no test fires (a test/ grep for runAct("questions"), runAct("queued") and the looser runAct(.questions, runAct(.queued finds no line), and the `activeView !== "team"` navigation line, which the one test that fires this branch — test/gui-client-boot.test.ts's refused-banner test — never runs because it injects activeView "team", whose recording-less `$: () => ({ scrollIntoView: () => {} })` stub observes neither the scroll target nor its options (a test/ grep for backlogcard finds no line); the three emitters are server-side and pinned there — test/team-alert-backlog.test.ts's { label: "Answer", act: "questions" } and the team-alert tests' refused-banner { label: "Open backlog", act: "backlog", arg: … } shapes, beside gui-client-team.ts's Backlog stat tile — so a dropped navigation line, a questions/queued act that stops switching tabs, a backlog arg that stops landing its row, or a changed scroll options object reaches every dashboard viewer with every suite green; creates test/gui-client-run-act-backlog-nav.test.ts and edits no src — the run-act region is already marked — and shares no file with the waiting or in-flight entries)

**Goal.** Three dashboard controls route the operator to the Backlog card through one run-act
branch: the questions banner's Answer button (act "questions", src/ui/team-alert-backlog.ts),
the refused banner's Open backlog action (act "backlog" with a file:index arg, src/ui/team-alert-shared.ts),
and the Backlog stat tile (act "backlog" with no arg, src/ui/gui/gui-client-team.ts) — the queued
act is the branch's dispatcher-side sibling of questions ("queued" is one of the card's BACKLOG
tab keys; no src control emits it today). The branch's contract has three halves — navigate to the
team view, switch the card (and land the named row for a backlog arg), scroll #backlogcard into
view once — and only the middle one is partially pinned: test/gui-client-boot.test.ts's
refused-banner test fires the backlog act's arg and no-arg cases but injects `activeView: "team"`
(so the `location.hash = "team"` navigation line never runs) and stubs `$` with a recording-less
`{ scrollIntoView: () => {} }` (so neither the scroll target nor its options is ever observed),
and no test fires the questions or queued acts at all. A dropped navigation line leaves the
operator's tile click silently doing nothing off the team view; a questions/queued act that stops
calling setBacklogTab leaves the card on its old tab; a changed scroll options object changes how
the card lands — each reaching every dashboard viewer with every suite green.

**Approach.** One new test file, no src edit. The rig follows test/gui-client-boot-viewscroll.test.ts:
`clientScope(["run-act"], ["runAct"], inject)` over test/helpers/gui-client-scope.ts, with
entryRef loaded from the region itself — a top-level declaration of the run-act region, so the
"bugs:1" → { file: "bugs", index: 1 } parse is the real code, not an injected stand-in — and the
region's only load-time statement being the ENTRY_GONE_TOAST string const (its remaining top-level
entries are function declarations), so evaluating the scope calls no un-injected name. Inject:
activeView (the arm's value), setBacklogTab and toggleEntry recorders sharing one call log,
`$` answering "backlogcard" with a stand-in whose scrollIntoView pushes its options onto a scroll
log, and a `location` stand-in with the boot-viewscroll file's getter/setter shape — assigning a
bare view name stores it as "#" + the name and reading returns the stored string, so the assert
sees the browser's "#team" rather than a bare "team" a bare-string stand-in would hand it. Five
arms, each firing runAct on a fresh rig.

**Acceptance criteria.** Five arms, each an observable outcome:

1. **The questions act navigates from a non-team view and switches the card.** Given a rig with
   activeView "history" and the recorders, firing runAct("questions", "") leaves the location
   stand-in reading "#team", records exactly one setBacklogTab with "questions", records no
   toggleEntry call, and records exactly one scrollIntoView on the backlogcard stand-in with
   options { behavior: "smooth", block: "start" }.
2. **The queued act mirrors the questions act.** The same fire with "queued" — the location
   stand-in reads "#team", exactly one setBacklogTab with "queued", no toggleEntry call, exactly
   one smooth/start scroll.
3. **The backlog act with a file:index arg navigates, switches to that file's tab and lands the
   row.** runAct("backlog", "bugs:1") from activeView "history" — the location stand-in reads
   "#team", the call log records exactly ["tab bugs", "entry bugs:1"] (toggleEntry receiving
   ("bugs", 1) after setBacklogTab("bugs")), and the scroll log holds exactly one
   { behavior: "smooth", block: "start" }.
4. **The backlog act without an arg navigates and scrolls without touching the card's tab.**
   runAct("backlog", "") from activeView "history" — the location stand-in reads "#team", zero
   tab and toggle calls are recorded, and exactly one smooth/start scroll is recorded (the Backlog
   stat tile's shape).
5. **The team-view arm never writes the hash.** A rig with activeView "team" firing
   runAct("questions", "") — the location stand-in reads "" (no navigation write), exactly one
   setBacklogTab with "questions", no toggleEntry call, exactly one smooth/start scroll.

**Files touched.** test/gui-client-run-act-backlog-nav.test.ts (new). No src file: the run-act
region is already marked (`// run-act:start` / `// run-act:end` in src/ui/gui/gui-client-run-act.ts),
so the rig needs no marker pair.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the refused-banner test's
existing tab/toggle-order pin (test/gui-client-boot.test.ts — stays, shares no file with this
entry); the view branch's pendingDoctorScroll consumption and the doctorcard scroll (the landed
view-scroll entry, test/gui-client-boot-viewscroll.test.ts); the click dispatcher and the viewnav
re-click listener (the landed dispatch and viewnav entries); setBacklogTab's real body — the
backlogTab variable, store("backlog", tab) and the repaint (test/gui-client-team.test.ts's
backlogScope and test/gui-client-backlog-match-payload.test.ts's served-document runs);
toggleEntry's row-opening body; the emitters' action shapes (test/team-alert-backlog.test.ts's
Answer action and the team-alert tests' refused-banner actions — server-side surfaces this rig
does not load); the stat tile's painted markup (test/gui-client-team.test.ts's paint asserts); and
the answer/answer-record acts (test/gui-client-boot.test.ts, test/gui-client-answer-draft.test.ts).

**Independence and dedupe.** Standalone — no requires; test-only, creating one new file and
editing no src. No waiting or in-flight change touches it: ## Planned holds Director counts part
4/6 (src/runner/runner-run.ts, src/git/worktree.ts, src/git/worktree-pool-startup.ts,
src/doctor/doctor-contention-checks.ts and their tests), Maintenance mode part 2/3
(src/scheduling/skip.ts, src/runner/runner-state-types.ts, src/ui/status-model.ts and their
tests), the pending feature-4 change that removes Maintenance mode part 3/3 (src/prompt/prompt.ts
and its tests), and the pre-paint theme entry (creates test/gui-page-pre-paint-theme.test.ts) —
none shares a file with this entry, and its test file shares no name with any gui-client test file
either creates. Greps at main fdc3106b, each classified: runAct("questions"), runAct("queued") and
the looser runAct(.questions, runAct(.queued across test/ find no line; backlogcard across test/
finds no line; across PLANS-DONE.md the hits are the view-scroll entry's out-of-scope note naming
this candidate and three lines of unrelated backlog-card entries (the Search entry's #backlogcard
markup and Search-box lines and a feature entry's #backlogcard header line); location.hash =
"team" across PLANS-DONE.md finds zero lines; questions and queued across
test/gui-client-boot-dispatch.test.ts and test/gui-client-boot-viewnav.test.ts find no line.

**Anchors verified at main fdc3106b.** The branch — src/ui/gui/gui-client-run-act.ts's `if (act ===
"questions" || act === "queued" || act === "backlog")` (the `location.hash = "team"` navigation
guarded by `activeView !== "team"`; setBacklogTab(act) for questions/queued; entryRef(arg) →
setBacklogTab(file) + toggleEntry(file, index) under `act === "backlog" && arg`; the region's only
backlogcard reference, `$("backlogcard").scrollIntoView({ behavior: "smooth", block: "start" })`);
entryRef — the same region's top-level declaration (`arg.split(":")` → { file, index: Number(index) });
the tab keys — src/ui/gui/gui-client-backlog.ts's BACKLOG (questions, plans, bugs, queued) and
setBacklogTab's body; the emitters — src/ui/team-alert-backlog.ts's `{ label: "Answer", act:
"questions" }`, src/ui/team-alert-shared.ts's `{ label: "Open backlog", act: "backlog", arg: ... }`,
and src/ui/gui/gui-client-team.ts's Backlog stat tile (act "backlog", no arg); the rig precedents —
test/helpers/gui-client-scope.ts's clientScope (injected keys bound as new Function parameters)
and test/gui-client-boot-viewscroll.test.ts's location getter/setter stand-in and scrollIntoView
log; the existing partial pin — test/gui-client-boot.test.ts's "the refused banner's backlog
action opens the named file's tab and lands on its row" (injecting activeView "team" and
`$: () => ({ scrollIntoView: () => {} })`).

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
