# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the dashboard script's per-viewer preference wrappers to the tumwater- prefix and the best-effort storage contract they implement — the DOM_JS segment of src/ui/gui/gui-client.ts's `function store(key, value)` + `function recall(key)` (outside any marked region — the segment's markers are click-delegate, panel-build, err-message, show-flash and copy-text, and the pair sits between err-message:end and the show-flash pair the landed flash-bar entry added) — to the contract they implement: wrap both functions and their "Per-viewer preferences" comment in their own `// viewer-prefs:start`/`// viewer-prefs:end` marker pair and add test/gui-client-viewer-prefs.test.ts, which runs clientScope(["viewer-prefs"], ["store", "recall"], …) over a rig injecting a recording localStorage stand-in and fires all four arms — the store arm (store("theme", "dark") records exactly one setItem with ("tumwater-theme", "dark") and returns without throwing), the recall arm (recall("backlog") over a getItem answering "plans" records exactly one getItem with "tumwater-backlog" and returns "plans"), the store-swallow arm (a setItem that throws leaves store("theme", "light") returning normally), and the recall-swallow arm (a getItem that throws returns strict null) (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's preference-persistence surface: the landed themetoggle entry names "store's and recall's own localStorage wrappers — the 'tumwater-' prefix and the best-effort try/catch (src/ui/gui/gui-client.ts's DOM_JS region)" an out-of-scope future candidate this entry takes, leaving the pre-paint script's read side (src/ui/gui/gui-page.ts's inline head script — a different file and a different extraction rig) for later; no test pins the real bodies — the composer rig's "The real store/recall wrap the underlying localStorage in try/catch" comment stands over its own re-implementation (test/gui-client-composer.test.ts's local store/recall consts, injected as stand-ins, with a throwing "storage unavailable" variant of the injected storage), the themetoggle and boot rigs inject a store recorder, and a localStorage grep across test/ finds exactly one hit outside the composer test — test/paseo-plugin.test.ts's DOM-audit rule forbidding localStorage in the plugin's client code, a different surface — so dropping the "tumwater-" prefix writes bare keys the pre-paint head script never reads (it reads "tumwater-theme" verbatim, so the saved theme — and every per-viewer preference — is lost on reload), dropping either try/catch turns disabled storage (private mode, quota) into a throw at scope build (gui-client-backlog.ts's `let backlogTab = recall("backlog") || "";` runs while the backlog region builds, killing the whole dashboard build), and swapping setItem/getItem corrupts both directions; this entry's src change is two comment lines and its test file is new — the waiting viewscroll entry (unmerged branch 46a2adc) is test-only (creates test/gui-client-boot-viewscroll.test.ts, edits no src) and shares no file, and the pair sits above the landed show-flash pair with no logic between, the diffs' hunks disjoint)

**Goal.** store and recall are the dashboard's whole preference-persistence layer: every per-viewer setting the page remembers across reloads passes through them — the theme (the boot blob's themetoggle persists it with store("theme", next)), the backlog card's tab/grep/ready/held/role (read at scope build and written on every control change), the feed's outcome/window/filter/role/type/grep, and the composer's per-target drafts. Their contract is two behaviors: the "tumwater-" key prefix that namespaces every key on the origin — the page's inline pre-paint head script (src/ui/gui/gui-page.ts) reads localStorage.getItem("tumwater-theme") verbatim to paint the saved theme before first paint — and best-effort storage: a storage that throws (private mode, disabled, quota) never reaches the caller, store returning normally and recall returning null. Nothing pins the real bodies: every rig that touches them injects a stand-in — the composer test's own re-implementation, the themetoggle entry's store recorder, the report/team/history seams' noopRecall/noopStore (test/helpers/gui-client-scope.ts) — so a dropped prefix, a dropped try/catch or a swapped setItem/getItem reaches every viewer with every suite green.

**Approach.** Two comment lines in src plus one new test file.
1. src/ui/gui/gui-client.ts — wrap the "// Per-viewer preferences (theme, open backlog tab, filters): best effort, never required." comment, `function store(key, value) { … }` and `function recall(key) { … }` (DOM_JS, between // err-message:end and the // show-flash:start pair) in a `// viewer-prefs:start` … `// viewer-prefs:end` marker pair: comment-only, no logic change, the same convention the segment's click-delegate, panel-build, err-message, show-flash and copy-text regions use. No test enumerates the marker set (the only :start/:end hits in test/ are the retired-names helper's retired-name-ok family, a different marker family — the show-flash entry verified this), so the new pair changes no existing rig.
2. test/gui-client-viewer-prefs.test.ts — `clientScope(["viewer-prefs"], ["store", "recall"], { localStorage: <recorder> })` over test/helpers/gui-client-scope.ts's clientScope, which prepends the script's own esc/serverMessage lines and binds the injected keys as the rig function's parameters: the injected localStorage shadows the global the two bodies reach for. The recorder: setItem pushes [key, value] onto a writes array; getItem pushes the key onto a reads array and answers from a value the arm sets, or throws on the swallow arms. Four arms, each a test():
   - store arm — store("theme", "dark") (themetoggle's call): writes holds exactly one entry deep-equal ["tumwater-theme", "dark"], and the call returns without throwing.
   - recall arm — getItem answering "plans": recall("backlog") (the backlog region's scope-build read) returns "plans", and reads holds exactly one entry "tumwater-backlog".
   - store-swallow arm — setItem throwing Error("storage unavailable"): store("theme", "light") returns normally — the throw does not escape (the test failing on the thrown error is this arm's red).
   - recall-swallow arm — getItem throwing: recall("theme") returns null — strict null, not undefined (assert/strict distinguishes them; the body's catch returns null).
   Expected values are the contract's own literals — the prefixed keys, the stored value, null — never computed by calling the code. A plausible bug the criteria catch: a dropped "tumwater-" prefix — the store arm records ["theme", "dark"] and the recall arm reads "backlog", both red; a dropped store try/catch — the swallow arm's throw escapes and fails the test.

**Files touched.** src/ui/gui/gui-client.ts (two marker-comment lines inside DOM_JS around the Per-viewer preferences comment and the store/recall pair — comment-only); test/gui-client-viewer-prefs.test.ts (new).

**Acceptance criteria.**
- Given a rig injecting a recording localStorage stand-in, firing store("theme", "dark") records exactly one setItem with ("tumwater-theme", "dark") and the call returns without throwing.
- Given the same rig shape with getItem answering "plans", firing recall("backlog") returns "plans" and records exactly one getItem with "tumwater-backlog".
- Given a setItem that throws, store("theme", "light") returns normally — no exception escapes to the caller.
- Given a getItem that throws, recall("theme") returns null (strict null, not undefined).
- The served script's logic is unchanged: the change's diff of src/ui/gui/gui-client.ts carries only the two added marker-comment lines.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the call sites that drive store/recall — the themetoggle listener's store("theme", next) handoff (the landed themetoggle entry pins it through its own store recorder), the backlog region's scope-build recall block and its tab/ready/held writes, the feed region's recall reads and filter writes, and the composer's draftKey persistence (whose rig injects its own stand-ins) — each family pins its own wiring through the injected stand-in this entry leaves unpinned; the pre-paint head script's read side (src/ui/gui/gui-page.ts's inline script — the themetoggle entry's other deferred half, a different file and rig, recorded as a future candidate); the semantics of each key's values (what "1"/"" mean to the backlog region's ready/held flags is that region's contract, not the wrapper's); real localStorage — the rig records and throws by hand, no browser-emulation library (the suite runs offline on node built-ins).

**Independence and dedupe.** Standalone — the test file is new and the src change is two comment lines; the waiting viewscroll entry (unmerged branch 46a2adc) is test-only (creates test/gui-client-boot-viewscroll.test.ts, edits no src), so the two changes share no file, and the only shared point with it is the END-of-##-Planned append the merge resolver takes. Greps at main ab654a527, each classified: "viewer-prefs" across src/ and test/ finds no line (the region name is free); a localStorage grep across test/ finds exactly one hit outside test/gui-client-composer.test.ts — test/paseo-plugin.test.ts's audit rule forbidding \blocalStorage\b in the plugin's client code, a different surface — and the composer test's hits are its own re-implementation (its local store/recall consts injected as stand-ins, with the throwing "storage unavailable" storage variant), not the served bodies; "tumwater-theme" across test/ finds only test/gui-client-boot-themetoggle.test.ts's doc comment (the landed entry's zero-pin narration) — no test reads or writes the prefixed key; the store(/recall( call sites in src/ui/gui/ sit in gui-client-backlog.ts, gui-client-feed.ts, gui-client-composer.ts and gui-client-boot.ts, every rig reaching them injecting stand-ins (noopRecall/noopStore among them); and PLANS-DONE.md's localStorage hits are the themetoggle entry's deferral (this entry's provenance), a sound-preference record's in-memory note and the plugin's audit — no finished plan or fixed bug pins the wrappers' bodies.

**Anchors verified at main ab654a527.** store's and recall's bodies in src/ui/gui/gui-client.ts's DOM_JS (const DOM_JS = String.raw): the "// Per-viewer preferences (theme, open backlog tab, filters): best effort, never required." comment over `function store(key, value) { try { localStorage.setItem("tumwater-" + key, value); } catch { /* storage unavailable */ } }` and `function recall(key) { try { return localStorage.getItem("tumwater-" + key); } catch { return null; } }` — between // err-message:end and the // show-flash:start pair, outside every marked region (the file's :start/:end grep puts DOM_JS's markers at click-delegate, panel-build, err-message, show-flash and copy-text only); the prefix's verbatim consumer — src/ui/gui/gui-page.ts's inline head script `<script>try{var t=localStorage.getItem("tumwater-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch{}</script>`; the call sites — gui-client-backlog.ts's `let backlogTab = recall("backlog") || "";` at scope build plus its seven store writes, gui-client-boot.ts's `store("theme", next);`, gui-client-feed.ts's six recall reads and eleven store sites, gui-client-composer.ts's draftKey persistence; the rig's pieces — clientScope/clientRegion (test/helpers/gui-client-scope.ts), the landed show-flash entry's marker-pair-plus-test precedent (ab654a527 — two comment lines plus a new test file), the themetoggle entry's deferral naming this surface (PLANS-DONE.md's "store's and recall's own localStorage wrappers … separate surfaces this entry leaves for later"), and the no-marker-enumeration and no-real-body-pin facts above.

### Subtract the semaphore's age bound: tier ≥ 1 waiters stop being promoted to tier 0 after two hours (planned 2026-12-19 by the operator; measured in side-session-notes semaphore-overlap-findings.md; independent of the waiting Director counts series, whose parts 1/6–6/6 do not touch src/concurrency/semaphore.ts — part 1/6 states "the semaphore needs no change"; touches src/concurrency/semaphore.ts test/semaphore.test.ts)

**Goal.** The team semaphore carries three anti-starvation rules: the work reserve, the maintenance
floor and the two-hour age bound (`effectiveTier`). A replay of the real `Semaphore` over the
live `events.jsonl` (2026-11-12 to 12-17: 6,899 runs, 4,688 `provider_wait` events, 112 orchestrator
generations) shows the age bound changes nothing the floor does not already cover:
- It decided about 2% of admissions (156–169 of 7,933 across four demand assumptions), against
  about 15% for the floor.
- Removing it moves tier-0 and tier ≥ 1 mean waits by 0.4 minute or less, and the worst tier ≥ 1 wait
  is 312 minutes with it and without it. It does not bound the tail.
- With the floor in place the share of tier ≥ 1 waits over 2 h is 11.8% without the bound and 12.6%
  with it. With the reserve alone it raises that share (14.1% to 14.9%).
- Its clock is per process: waiters are dropped at every restart (median 4.2 h between restarts,
  10th percentile 1.5 h), so a wait must survive two hours inside one process to be promoted.
The floor bounds a maintenance wait by the next release, which is the guarantee the age bound was
meant to give. Remove the age bound and leave the floor and the reserve as they are.

**Approach.**
- src/concurrency/semaphore.ts: delete `DEFAULT_STARVE_MS`, the `starveMs` option and field, and
  `effectiveTier`; every caller (`enqueue`, `canLeaseAtOnce`, `nextGrantAheadOf`, `snapshot`) reads
  `waiter.tier` directly. Queue order becomes tier, then FIFO. Keep `now` and `since`:
  `floorWaiter` picks the longest-parked waiter by `since`, and `snapshot` reports `waitingMs`.
  `snapshot().waiting[].tier` is now the tier the waiter asked for. Update the doc comments that
  describe the age bound (the `Waiter.since` note, `reserveFor`, `drive`, `grantAheadOf`,
  `enqueue`), and the "age bound included" note in the floor comments.
- test/semaphore.test.ts: delete the "Age bound" block (the cases that pass `starveMs`, from the
  "Age bound" heading through the aged-lease-waiter-before-resume case). Keep every case that
  passes `now` for the floor or the snapshot's `waitingMs`. Where a floor case relied on aging,
  rewrite it to hold without it.
- Leave src/doctor/doctor-contention-checks.ts alone: it reads `permits.waiting` as
  `{ tier, waitingMs }`, which the snapshot still provides.

**Acceptance criteria.**
- `grep -rn "starveMs\|effectiveTier\|DEFAULT_STARVE_MS" src test docs` finds nothing.
- Given a semaphore at capacity with a tier-1 waiter parked for any length of time, a fresh tier-0
  arrival still queues ahead of it, and with the floor at 0 the tier-1 waiter is granted only when
  no tier-0 waiter is parked.
- With the floor at 1 and maintenance holding no permit, the longest-parked tier ≥ 1 waiter takes
  the next freed permit ahead of tier-0 waiters and the reserve, as before.
- `snapshot().waiting` reports each waiter's own tier and `waitingMs`.
- The merged change's note records the replay figures above (age bound: about 2% of admissions,
  zero net effect on mean, p99 and maximum waits).

**Out of scope.** The reserve and the floor stay: they are mirror images that mostly cancel (all
three together land within about 2.5 minutes of a plain tier queue), but removing the reserve
deletes `workReserveCount` and its idle-runner counting in src/scheduling/claims.ts, a separate and
larger decision. The director's `OPERATOR_TIER` (Director counts 1/6) needs no change.

### Director counts, part 1/6: the director takes a team permit at the front of the line, so `maxConcurrent` caps every run (planned 2026-12-19 by the operator; design in plans/director-counts.md "Decision" and "What stays special, and why"; touches src/orchestrator/orchestrator-launch.ts src/orchestrator/orchestrator.ts src/orchestrator/orchestrator-poll.ts src/run/run-timing.ts src/redeploy/redeployer.ts src/redeploy/redeploy-policy.ts src/roles/roles.ts src/roles/role-render.ts src/scheduling/scheduling.ts src/runner/runner.ts and their tests; amended 2026-12-19 by the operator: the director's tier moved into roleTier, folding in fairOrder's director clause)

**Goal.** The director's runs stop bypassing the team semaphore: each takes a permit like every
other run, at a new tier ahead of every other waiter, so `running N of M` counts it and never
reads N above M. The director keeps its gate exemptions and its "a restart waits it out" rule;
those are keyed to a property, not a second in-flight bucket.

**Approach.**
- src/roles/roles.ts: `export const OPERATOR_TIER = -3;`, documented as the director's admission
  tier, one below src/merge/merge-author.ts's `MERGE_TIER` (−2): it leads merges, verify runs and
  every role. It lives in roles.ts because merge-author.ts imports the runner (a cycle the other
  way); a test pins `OPERATOR_TIER < MERGE_TIER`. `roleTier` returns it for the director, so the
  director's tier has one home: fairOrder (src/scheduling/scheduling.ts) drops its
  "the director always leads" clause, and role-render.ts's `Priority:` line gains a
  "first in line (your messages)" arm for it. The semaphore needs no change, because a
  negative-tier queue head already takes the next freed permit ahead of the work reserve and the
  maintenance floor (`nextGrantAheadOf`).
- src/orchestrator/orchestrator-launch.ts: delete `usesSlot`, the bare arm of `runUnderPermit` and
  the no-op director admission. Every run sets `parkedSince`, takes
  `semaphore.acquireLease(runTier(runner))` and logs `provider_wait` past the threshold. The
  default `runTier` already falls through to `roleTier`, which now gives the director
  `OPERATOR_TIER`. Rename `rolePermitHolders` to
  `permitHolders` (the director joins it). Merge `roleInFlight` and `directorInFlight` into one
  `inFlight` set here, in orchestrator.ts, orchestrator-poll.ts and run-timing.ts's
  `drainInFlightWork`.
- src/runner/runner.ts: a read-only `resumes` property, false for the director (it never
  resumes). The duration ring samples only `resumes` runs, as it samples only role runs now.
- src/redeploy/redeployer.ts and redeploy-policy.ts: `InFlightCounts` becomes
  `{ abortable, waitedOut }`, counted from `permitHolders` by `resumes`. The drain holds
  `finishing` with no time cap while `waitedOut > 0`, exactly as for `directorInFlight > 0` today.
- src/orchestrator/orchestrator-poll.ts: `directorBusy` reads the director runner's
  `state.running`, which also covers a parked director. The restart abort fires on
  `permitHolders.size > 0` as before; it is only ever reached once `waitedOut` is 0.
- The permit-time `startHeld` gate and every scheduling-time director exemption stay as they are.

**Acceptance criteria.**
- Given `maxConcurrent` 2 with two role runs holding permits, a `MERGE_TIER` waiter and a tier-0
  role waiter parked, an inbox prompt parks the director. The first release starts the director,
  not the merge or the role, and the semaphore snapshot reads 2 of 2 throughout.
- Given a free permit, an inbox prompt starts the director in the same poll and logs no
  `provider_wait`.
- A redeploy drain with only the director in flight holds `finishing` past the drain window and
  never aborts it; with only role runs in flight past the window it aborts them.
- The check-declaration and principles-consolidation requesters see the director busy while its
  run is parked and while it is in flight.
- `fairOrder` puts the director ahead of a work role and a maintenance role with no clause naming
  the director, and `roleTier("director")` is `OPERATOR_TIER`.
- No `directorInFlight` identifier remains in src.

**Out of scope.** Every UI change (part 2/6) and the docs (part 3/6). The director's own worktree,
gate exemptions and inbox stay as they are.

### Director counts, part 2/6: the running director is a plain `working` row under In progress, with no Director section (planned 2026-12-19 by the operator; design in plans/director-counts.md; requires Director counts part 1/6 landed; touches src/ui/status-model.ts src/ui/status-payload.ts src/ui/team-alert-status.ts src/ui/gui/gui-client-model.ts src/ui/gui/gui-client-team.ts src/ui/gui/gui-client-roles.ts src/ui/gui/gui-client-drawer.ts src/ui/gui/gui-client.ts and their tests)

**Goal.** With the director holding a permit, the dashboards stop setting it apart: the badge,
the table rows and the table header's `N in flight` all count the same runs.

**Approach.**
- src/ui/status-model.ts: the running director goes through the same `workingDetail` path as
  every role, with no `director working` label. `ROLE_RANK_RULES` drops its rank −1 rule, and the
  `isActivePhase`/`roleRank` docs lose the director paragraphs. A parked director renders
  `waiting to start …` from `parkedSince` like any parked run.
- src/ui/gui/gui-client-model.ts: `ROLE_GROUPS` drops `["Director", -1]`, and the phase map drops
  its `director working` → `Working (director)` arm.
- src/ui/team-alert-status.ts: the stuck filter is `l.inFlight && STALL_RE.test(l.phase)`.
- src/ui/status-payload.ts, gui-client.ts, gui-client-roles.ts, gui-client-drawer.ts: drop the
  comments explaining why the running set and `inFlight` differ for the director.
- src/ui/gui/gui-client-team.ts: the permits tooltip reads "Runs at once out of the team limit
  (maxConcurrent), the director included. A run waits to start when the team is at its limit; a
  message to the director goes first in line."

**Acceptance criteria.**
- Given the director and three role runs in flight on cap 4, the status payload's four rows carry
  `inFlight: true`, the permits badge reads ` · running 4 of 4`, and the GUI table puts all four
  under **In progress**, with a header reading `4 in flight` and no **Director** section.
- Given a parked director, its row's phase starts `waiting to start` and carries `inFlight: false`.
- Given a running director whose phase carries a stall marker, the stuck alert names it.
- No `director working` literal remains in src.

**Out of scope.** Showing a parked run's place in the queue. The idle director's
`ready for messages` label stays.

### Director counts, part 3/6: docs and wording say the director counts toward `maxConcurrent` (planned 2026-12-19 by the operator; design in plans/director-counts.md; requires Director counts part 2/6 landed; touches src/config/config-schema.ts README.md docs/backends.md RELEASE_NOTES.md and the src comments citing BUGS.md 2026-10-06 for the director's exemption)

**Goal.** Nothing written still describes the director as running outside the cap.

**Approach.**
- src/config/config-schema.ts: the `maxConcurrent` doc comment drops "Only the director's own runs
  sit outside it", and says the director's runs count and go first in line.
- docs/backends.md: the local-server sizing advice ("minus one for the director", the
  "+ the director's bypass" arithmetic) becomes: `maxConcurrent` is the most model clients the team
  opens, the director included.
- README.md: wherever the cap is described, the director is included.
- RELEASE_NOTES.md: under the next release, a behavior change: the director now takes a team slot,
  so on a full team a message to it waits for the next run to finish, ahead of every other run.
- Every remaining src comment citing BUGS.md 2026-10-06 for the director's exemption from the cap
  is removed or rewritten.

**Acceptance criteria.**
- A grep of src, README.md and docs for "bypasses maxConcurrent", "outside the maxConcurrent cap",
  "director's bypass" and "minus one for the director" finds nothing.
- RELEASE_NOTES.md's next-release section names the change.

**Out of scope.** Any code change.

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
- src/git/worktree.ts: delete `ensureWorktree`, which has no other caller. Keep what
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
- No `ensureWorktree` identifier remains in src.

**Out of scope.** Resuming a director run (it still never resumes).

### Director counts, part 5/6: the director's eligibility runs through the same gate chain as every role (planned 2026-12-19 by the operator; design in plans/director-counts.md "Follow-on simplifications"; requires Director counts part 1/6 landed; touches src/scheduling/scheduling.ts src/scheduling/skip.ts src/runner/runner.ts and their tests)

**Goal.** `isEligible` (src/scheduling/scheduling.ts) sends the director to its own `directorGate`.
Every other role goes through `resumeGate ?? inboxGate ?? gapGate ?? scheduledGate`, and
`directorGate` is mostly `inboxGate` again (the self-requeued clock is identical). Its two real
differences become inputs and a property, so there is one chain.

**Approach.**
- The director's two extra holds move into the shared chain as option-driven arms that any role
  could use. Their inputs are still computed in skip.ts, only for the director as today:
  - `ownPinDraining` holds the inbox inside `inboxGate`;
  - `leftoverPending` becomes a `leftoverGate` placed after `inboxGate`, due on the min-interval
    clock.
- A read-only `RoleRunner.scheduled` property (false for the director: it has no find prompt) makes
  `gapGate` and `scheduledGate` decline, so a promptless director is never due on a clock, and
  never on `startup` or `main moved`.
- `resumeGate` never fires for the director (its `resumePending` is never set), so nothing there
  changes.
- Delete `directorGate` and the `runner.role === DIRECTOR_ROLE` branch in `isEligible`. The option
  docs drop "Reaches only the director arm".

**Acceptance criteria.**
- The existing director eligibility cases keep their verdicts: a fresh inbox prompt is due as
  `inbox`; a self-requeued inbox waits for `nextRunAt`; `ownPinDraining` holds the inbox;
  `leftoverPending` is due on `nextRunAt` as `leftover`; an empty inbox with nothing leftover is
  not due.
- A never-run director with an empty inbox is not due (no `startup` run), and a main move does not
  wake it.
- No `directorGate` identifier remains, and `isEligible` names no role.

**Out of scope.** The gate exemptions (pause, quiet hours, budget, holds) in skip.ts, which stay
the director's on purpose.

### Director counts, part 6/6: the director's queue moves to `inbox/director/` like every role's, retiring the root-queue wrappers (planned 2026-12-19 by the operator; design in plans/director-counts.md "Follow-on simplifications"; standalone: no requires; touches src/paths.ts src/inbox/inbox.ts src/run/run-prompt.ts src/runner/runner-run.ts src/prompt/director-slot.ts src/github/issue-scan.ts and their tests)

**Goal.** `roleInboxDir` (src/paths.ts) keeps the director's queue at the inbox root "so existing
inboxes stay readable", and every other role gets a subdirectory. That costs a special case
there plus five director-only wrappers in src/inbox/inbox.ts (`enqueuePrompt`,
`dequeuePromptEntry`, `dequeuePrompt`, `queuedPrompts`, `peekPrompt`) and their seven call sites
in src.

**Approach.**
- `roleInboxDir` returns `path.join(inboxDir(root), role)` for every role.
- A migration in src/inbox/inbox.ts moves every root-level queued `.md` file, with its same-stem
  attachment siblings, into `inbox/director/`, keeping file names and so queue order. It is cheap,
  idempotent and race-safe through `takeQueuedFile`'s rename policy. It runs at orchestrator
  startup and on every poll before the queue counts are read, so a prompt an older installed CLI
  still drops at the root is picked up on the next poll instead of being stranded.
- Delete the five wrappers. Their call sites use the per-role functions with `DIRECTOR_ROLE`:
  run-prompt.ts, runner-run.ts's peek (which then needs no role branch), director-slot.ts and
  issue-scan.ts. `inboxSize`'s `role` parameter loses its director default.

**Acceptance criteria.**
- Given two prompts and one attachment at the inbox root, one poll leaves them under
  `inbox/director/` with the same names and order, and the next director run takes the older
  prompt first.
- A prompt written to the inbox root after startup is under `inbox/director/` after the next poll.
- `tumwater prompt` (no `--role`), `prompt --list`, `--cancel`, `--edit` and `--top` act on
  `inbox/director/`.
- None of the five wrapper names remains exported from src/inbox/inbox.ts, and `roleInboxDir`
  names no role.

**Out of scope.** The prompt file format and the not-before markers.

### Pin the run-act region's act "view" branch and the view-routing region's pendingDoctorScroll consumption to the Open Health check round-trip they implement — gui-client-run-act.ts's `if (act === "view")` branch (the band control's `pendingDoctorScroll = true` for arg "settings", `location.hash = arg` for every arg) and gui-client-boot.ts's switchView consumption arm (`pendingDoctorScroll && v === "settings" && $("doctorcard")` — reset the flag, one scrollIntoView({ behavior: "smooth", block: "start" }) on #doctorcard) — to the round-trip they implement: a new test loads the served script's view-routing and run-act regions into one clientScope and fires the control through them — the health-check arm (runAct("view", "settings") records location.hash "settings", the route() that follows shows the Settings pane, records each of its seven fetchers once and records exactly one scrollIntoView with the smooth/start options on #doctorcard), the consumed-once arm (a second settings route records no further scroll), the other-views arm (runAct("view", "history") then route() fetches history and records no scroll anywhere), and the plain-settings arm (switchView("settings") with no band control behind it records no scroll) (planned 2026-12-17 by the plan role; standalone — no sibling series; the payload-to-render family's boot-blob surface, the view branch the landed delegation entry scoped out: its out-of-scope note named `act === "view"`'s `pendingDoctorScroll = true` assignment "boot-region state a run-act-only rig cannot observe (clientScope binds injected keys as parameters, and the assignment rebinds the parameter unobservably)" — this entry answers that obstacle by not injecting the flag at all: both regions load into one scope, where the view-routing region's own `let pendingDoctorScroll` is shared state runAct assigns and switchView reads, the two regions' top-level declarations are disjoint and the run-act region's only load-time statement is a string const — test-only, creates test/gui-client-boot-viewscroll.test.ts, edits no src (both regions are already marked) and shares no file with the just-landed showFlash or cap-editor entries)

**Goal.** The team band's "Open Health check" control (src/ui/gui/gui-client-team.ts's Doctor control — `data-act='view' data-arg='settings'`) is the one band control whose act is not a plain delegation: runAct's view branch sets boot-region state (`pendingDoctorScroll = true`) before writing `location.hash`, and switchView's consumption arm turns that flag into the one scroll that brings #doctorcard (the Settings view's Health card, painted by buildSettingsView inside fetchSettings) into view — then resets it, so a normal Settings tab visit never moves the page. The landed delegation entry pinned the four plain-delegation branches (role/close/budget/copy) and scoped this branch out because a run-act-only rig cannot observe the flag — clientScope binds injected keys as the rig function's parameters, so injecting `pendingDoctorScroll` would make runAct's assignment rebind a parameter the assertions never see. The control's round-trip is therefore unpinned: dropping `pendingDoctorScroll = true` leaves the control navigating to Settings without scrolling; dropping the flag reset scrolls on every later Settings visit; dropping the `v === "settings"` condition scrolls the History view too; changing the scroll options object changes how the card lands.

**Approach.** One new test file, no src change.
1. test/gui-client-boot-viewscroll.test.ts — `clientScope(["view-routing", "run-act"], ["runAct", "switchView", "route"], inject)` over test/helpers/gui-client-scope.ts's clientScope, which concatenates the two marked regions into one function scope after the script's own esc/serverMessage lines: the view-routing region's `let pendingDoctorScroll = false;` is then shared scope state — runAct's assignment writes it and switchView's guard reads it — answering the delegation entry's unobservable-parameter obstacle without injecting the flag. The two regions' top-level declarations are disjoint (view-routing: VIEWS, pendingDoctorScroll, switchView, routed, route; run-act: entryRef, entryTitleAt, entryTarget, ENTRY_GONE_TOAST, kindOf, entryFile, pickupRole, postEntryAction, typedNumberValue, runAct), so the combined scope has no duplicate-declaration collision, and the run-act region's only load-time statement is the string const ENTRY_GONE_TOAST — evaluating the scope calls no un-injected name. The rig follows test/gui-client-boot.test.ts's bootScope pattern: fakeEl elements for the six view sections and six tabs (hidden, classList.toggle, setAttribute/removeAttribute records), a doctorcard element whose scrollIntoView pushes its options onto a scroll log, $ answering all of them by id, a `location` stand-in `{ hash: "" }`, `openRoleId: () => null`, and recorders for every fetcher switchView fires — renderTeam, fetchHistory, fetchReport, fetchFailures, fetchPending, fetchSettings, fetchDoctor, fetchSalvage, fetchRetirable, fetchBrief, fetchPrinciples, fetchIssues. Four arms — arms 1 and 2 on one rig fired in sequence, arms 3 and 4 on fresh rigs:
   - health-check arm — runAct("view", "settings"): location.hash reads "settings"; then route() (the hashchange the real page receives — the view-routing region's route() reads location.hash.slice(1), tolerates a malformed escape, and dispatches a non-role fragment to switchView): settings-view hidden=false, tab-settings carries aria-current "page", each of the seven settings fetchers recorded exactly once, and doctorcard's scroll log holds exactly one entry, { behavior: "smooth", block: "start" }.
   - consumed-once arm — on the same rig, route() again: the scroll log still holds exactly one entry — the flag reset, so a second Settings visit never moves the page.
   - other-views arm — fresh rig: runAct("view", "history") records location.hash "history"; route() records fetchHistory once and the scroll log stays empty — the flag is set only for arg "settings".
   - plain-settings arm — fresh rig: switchView("settings") with no runAct("view", "settings") behind it records no scroll — only the band control sets the flag.
   Expected values are the body's own literals — the hash strings, the fetcher names, the scroll options — never computed by calling the code. A plausible bug the criteria catch: a dropped `pendingDoctorScroll = true` — arm 1's scroll log is empty and its count assert reddens.

**Files touched.** test/gui-client-boot-viewscroll.test.ts (new). No src file: the run-act and view-routing regions are already marked, so the rig needs no marker pair.

**Acceptance criteria.**
- Given a rig over the view-routing and run-act regions with $ over pre-built section, tab and doctorcard elements and recorders for the view fetchers, firing runAct("view", "settings") then route() leaves settings-view hidden=false with tab-settings marked aria-current, records each of the seven settings fetchers exactly once, and records exactly one scrollIntoView on doctorcard with options { behavior: "smooth", block: "start" }; location.hash reads "settings" after the runAct fire.
- Given the same rig with route() fired a second time, the scroll log still holds exactly one entry — the flag is consumed once and a later Settings visit never scrolls.
- Given a fresh rig, firing runAct("view", "history") then route() records fetchHistory and leaves every element's scroll log empty.
- Given a fresh rig, calling switchView("settings") with no runAct("view", "settings") behind it leaves every element's scroll log empty.
- The served script's logic is unchanged: the change's diff carries no src file at all.

**Out of scope** (pinned elsewhere, or recorded as future candidates): the viewnav re-click listener and the dispatcher that feeds runAct (test/gui-client-boot-viewnav.test.ts, test/gui-client-boot-dispatch.test.ts); route()'s role/<role> and legacy #loop/#fleet branches and its malformed-escape guard (test/gui-client-boot.test.ts); the four plain-delegation branches (test/gui-client-run-act-delegates.test.ts); switchView's section/tab toggling and fetch dispatch for the non-settings views (test/gui-client-boot.test.ts's switchView tests); the backlog branch's own `$("backlogcard").scrollIntoView` (gui-client-run-act.ts — test/gui-client-boot.test.ts's refused-banner test fires it behind a recording-less stub; a future candidate to record its options the way this entry records the doctorcard's); the band control's painted markup (test/gui-client-team.test.ts's paint asserts); and the doctorcard's own content (test/gui-client-settings.test.ts).

**Independence and dedupe.** Standalone — the test file is new and the change edits no src: no waiting or in-flight change touches it (## Planned holds only this entry). The landed showFlash entry (done 2026-12-17 by the feature role) edited src/ui/gui/gui-client.ts (two marker-comment lines around flashTimer/showFlash in DOM_JS) and created test/gui-client-show-flash.test.ts — shares no file with this entry, and its marker pair does not perturb this rig, which slices the view-routing and run-act regions by name out of GUI_CLIENT_JS via clientRegion. The landed cap-editor entry (done 2026-12-17 by the feature role) created test/gui-client-budget-editor-open.test.ts and edited no src — no shared file; the landed delegation entry created test/gui-client-run-act-delegates.test.ts — same. Greps at main ab654a527, each classified: "pendingDoctorScroll" across test/ finds no line (its src hits are gui-client-run-act.ts's assignment and gui-client-boot.ts's declaration and guard); across PLANS-DONE.md it finds exactly one line — the landed delegation entry's out-of-scope note scoping `act === "view"` out as the rig obstacle this entry answers — no finished plan pins the branch; `runAct("view"` across test/ finds no line; "scrollIntoView" across test/ finds three files, none pinning this branch — test/gui-client-composer.test.ts and test/gui-client-composer-payload.test.ts (the composer's own #promptform scroll) and test/gui-client-boot.test.ts's refused-banner rig (a `scrollIntoView: () => {}` stub behind runAct("backlog", …), recording nothing); the "doctorcard" hits in PLANS-DONE.md are the landed Doctor-control entry's heading, approach and files-touched lines (gui-client-team.ts's painted control, gui-client-boot.ts's scroll, test/gui-client-team.test.ts) — the implementation this entry pins, its test surface the band's painted control only — plus stale settings-card plan bodies (the doctorcard's own header buttons, salvagecard and retirecard paints); no finished entry pins the flag round-trip.

**Anchors verified at main ab654a527.** The run-act region's view branch in src/ui/gui/gui-client-run-act.ts (the region's markers `// run-act:start` … `// run-act:end`): `if (act === "view") { if (arg === "settings") pendingDoctorScroll = true; location.hash = arg; return; }` with the branch's own comment naming the band's "Open Health check" control and the scroll request; the view-routing region in src/ui/gui/gui-client-boot.ts (markers `// view-routing:start` … `// view-routing:end`): `let pendingDoctorScroll = false;`, switchView's consumption arm `if (pendingDoctorScroll && v === "settings" && $("doctorcard")) { pendingDoctorScroll = false; $("doctorcard").scrollIntoView({ behavior: "smooth", block: "start" }); }` and the comment "Only that control sets the flag, so a normal Settings tab never moves", switchView's settings line `fetchSettings(); fetchDoctor(); fetchSalvage(); fetchRetirable(); fetchBrief(); fetchPrinciples(); fetchIssues();`, and route()'s fragment dispatch; the control's paint (`data-act='view' data-arg='settings'`, src/ui/gui/gui-client-team.ts's alert-actions band); the doctorcard's id (src/ui/gui/gui-client-settings.ts's buildSettingsView `id='doctorcard'`); the rig's pieces — clientScope/clientRegion (test/helpers/gui-client-scope.ts: regions concatenated in one new Function scope, injected keys bound as parameters, esc/serverMessage lines prepended), bootScope's fakeEl element pattern and its element list (test/gui-client-boot.test.ts); the disjoint top-level declarations of the two regions (enumerated from both files' region bodies); and the run-act region's single load-time statement (the ENTRY_GONE_TOAST string const — every other top-level line is a function declaration).

### No-decision mode, part 1/3: the `autoDecide` top-level config key — browser-editable from the Settings card, persisted in tumwater.json — records the no-decision mode the team runs against (planned 2026-12-19 by the director role; mirrors GitHub issue #10; standalone — no requires; touches src/config/config-schema.ts src/config/config.ts src/config/config-validation.ts src/config/config-write.ts src/config/config-editable-keys.ts src/ui/gui/gui-client-settings.ts tumwater.example.json docs/config.md and their tests)

**Goal.** GitHub issue #10 asks for a no-decision mode: a setting, persisted in the config and
editable from the UI, under which the director picks the choice for every question that would
surface to the user. This part builds the setting only — the new top-level boolean `autoDecide`
(default `false`, so the question flow is unchanged until parts 2/3 and 3/3 land): it validates,
defaults, rides the dashboard Settings card (Save posts to POST /api/config-set and the value
persists in tumwater.json, live while the team runs), and is documented. No behavior change ships
in this part.

**Approach.**
- src/config/config-schema.ts: `autoDecide: boolean;` in the TumwaterConfig type beside
  `autoRestart`, and `"autoDecide"` in TOP_LEVEL_KEYS beside `"autoRestart"` (the docs table's
  order follows the schema's order).
- src/config/config.ts: the defaults object gains `autoDecide: false` beside `autoRestart: true`.
- src/config/config-validation.ts: `checkBoolean(r, "", "autoDecide");` beside autoRestart's
  check.
- src/config/config-write.ts: the per-key validator for `autoDecide` accepts the boolean
  `true`/`false` — the Settings row's field text JSON.parses to a boolean in the browser
  (gui-client-settings.ts's `JSON.parse(input.value)` on Save) and handleConfigSet re-encodes it —
  and refuses anything else with the existing per-key error shape.
- src/config/config-editable-keys.ts: `"autoDecide"` appended to EDITABLE_CONFIG_KEYS after
  `"check"`.
- src/ui/gui/gui-client-settings.ts: `["autoDecide", "Auto-decide questions"]` appended to
  SETTINGS_KEYS in the same position (the settings test pins the browser copy's keys and order to
  the server constant). The row's text field renders `String(v)` — "true"/"false" — and the
  JSON.parse round-trip is exact, so no client logic beyond the row changes.
- tumwater.example.json: `"autoDecide": false` beside `"autoRestart": true`.
- docs/config.md: a table row for `autoDecide` (test/config-doc.test.ts fails a missing or stale
  row against the schema keys), saying what the mode does and pointing at the director's
  no-decision behavior (parts 2/3 and 3/3).

**Acceptance criteria.**
- An unset config resolves `autoDecide` to `false`; a file setting `true`/`false` loads, and a
  non-boolean value fails validation naming the key.
- GET /api/config serves the key (the served-key-set pin covers it), and POST /api/config-set
  with the boolean `true` then `false` round-trips through setConfigKey and the whole-candidate
  validateConfig; a string value like `"yes"` is a 400 naming the key.
- The settings test's key/order pin holds with the new row in both lists, and the rendered row's
  value round-trips: "true" in the field saves boolean true and reloads as "true".
- `tumwater config get autoDecide` reflects the file; the docs table row exists and matches the
  schema.

**Out of scope.** The director's no-decision behavior (part 2/3) and the question-posting wake
(part 3/3): with the key on and those unlanded, nothing behaves differently yet.

### No-decision mode, part 2/3: the director's prompt carries a no-decision-mode block — it sweeps QUESTIONS.md `## Open` and answers every open question itself, and never parks a new question for the user (planned 2026-12-19 by the director role; mirrors GitHub issue #10; requires part 1/3 landed; touches src/prompt/prompt.ts src/run/run-prompt.ts README.md docs/steering.md and their tests)

**Goal.** When `autoDecide` is true, every director run carries a standing instruction to decide
instead of surface: (1) at run start it reads QUESTIONS.md's `## Open` and answers each open
question — picking the choice that moves the work forward, normally the asker's recommendation —
recording the decision by moving the entry to `## Answered` in the shape `tryAnswerQuestion`
(src/backlog/backlog-question-answer.ts) writes, the decision text naming the chosen choice and
that the director decided under no-decision mode, stamped with today's date; then it routes the
follow-on work the answer implies per its routing rules. (2) It never appends a new question to
`## Open`: a fork the "When to ask" rule would surface is decided by the director, the decision
recorded where the work lives (a note on the routed entry, or PRINCIPLES.md when it is standing
guidance), and the follow-on routed. Roles keep posting questions as usual — only the director's
prompt changes; askers read the answer at their next run (the QUESTIONS.md skeleton already tells
roles to check `## Answered` each run).

**Approach.**
- src/run/run-prompt.ts: the `buildDirectorPrompt` call passes the live config's `autoDecide` as
  a new trailing argument (the config is already in scope at the call).
- src/prompt/prompt.ts: `buildDirectorPrompt` gains a trailing optional `noDecisionMode?: boolean`;
  omitted or false builds the prompt exactly as today. When true, a "No-decision mode is on" block
  is pushed after the routing-rules part and before `commonRules` (the reply contract stays last).
  The block states the three instructions above and the recording shape: the `## Answered` entry
  keeps the question's title and body, adds the decision in tryAnswerQuestion's dated-decision
  shape, and says the director decided under no-decision mode so a later operator can tell
  auto-made decisions from operator ones.
- README.md's "Answering questions" bullet and docs/steering.md's question-flow passage each gain
  one clause naming `autoDecide` — the mode is opt-in and recorded, the team stays steered by
  default.

**Acceptance criteria.**
- buildDirectorPrompt with noDecisionMode true carries the block; with it omitted or false the
  built prompt carries no "No-decision mode" text (a pin test on both arms).
- The block names all three instructions: sweep and answer every open `## Open` question; record
  the decision in the `## Answered` entry in the tryAnswerQuestion shape with the no-decision-mode
  attribution and today's date; never append a new question and record the decided fork where the
  work lives.
- The director run built through src/run/run-prompt.ts with `autoDecide: true` in the config
  carries the block, and with the key unset or false does not.

**Out of scope.** The wake seam (part 3/3): until it lands, role-posted questions wait for the
director's next run (an operator prompt or queued request) rather than prompting one. The CLI/GUI
answer paths and `wakeQuestionAsker` are untouched.

### No-decision mode, part 3/3: a role run that leaves QUESTIONS.md with more open questions than main's copy queues one director prompt to answer them, so no-decision mode never waits for an operator prompt (planned 2026-12-19 by the director role; mirrors GitHub issue #10; requires part 1/3 landed; touches src/run/run-verdict.ts a new src/inbox/no-decision-sweep.ts and their tests)

**Goal.** The director runs on inbox demand, so a question a role posts would wait for the next
operator prompt. With `autoDecide` on, when a finished role run's worktree QUESTIONS.md holds more
`## Open` questions than main's copy, the harness queues exactly one director prompt — fixed
framing naming the new questions' titles and telling the director to pick each question's choice
and record it — through the same injectable queue seam `applyDirectorRequest` uses
(src/inbox/director-request.ts's `QueueFn`/`submitRolePrompt`), so the director answers it on its
next run. The existing director routing rule ("an answer to an open question: move that entry …
to ## Answered … and apply or route any follow-on work") plus the queued prompt's own framing
carry the mechanics, so this part works with or without part 2/3's standing block.

**Approach.**
- New src/inbox/no-decision-sweep.ts:
  `queueSweepIfQuestionsAdded(root, wt, mainBranch, config, queue = submitRolePrompt)` — null when
  `autoDecide` is not true; otherwise count the open questions in the worktree's QUESTIONS.md and
  in main's copy (`git show <mainBranch>:QUESTIONS.md` through src/git/git-run.ts/git-diff.ts —
  the harness owns git; an unreadable or missing main copy counts 0), both through one fence-aware
  `## Open` heading count. Add the content-based counter beside src/backlog/backlog.ts's
  `sectionEntries`-based `openQuestionEntries`, reusing backlog-md.ts's fence-aware heading helpers
  so the count matches the readers exactly. Count higher → compose the fixed-framing prompt (titles
  list, ellipsized per director-request.ts's `fitBody`/`DIRECTOR_PROMPT_MAX_CHARS` pattern with the
  visible over-cap note) and queue it; return whether it queued.
- src/run/run-verdict.ts: call it from the verdict path beside `consumeDirectorRequest` (before
  every staging path), gated on `ctx.config?.autoDecide === true` and
  `ctx.role !== DIRECTOR_ROLE`; a warning on a queue failure follows consumeDirectorRequest's
  `ctx.warn` shape and never blocks staging.
- Loop safety: the director's answer run only moves entries out of `## Open`, so its own worktree
  count never exceeds main's and it never re-triggers; the role exclusion additionally keeps a
  director run that files a question (an operator asking the director to record one) from waking
  the director for its own entry — the director's next-run sweep answers it under part 2/3. A
  queued prompt is fresh demand (not self-requeued), so the director's inbox gate runs it
  immediately, subject to min-run-interval.

**Acceptance criteria.**
- With `autoDecide` unset or false, a run that adds an open question queues nothing.
- With `autoDecide` true, a non-director run whose worktree QUESTIONS.md holds one more open
  question than main's queues exactly one director prompt naming that question's title; equal or
  lower counts queue nothing (including a director-role run, which never queues even when its diff
  adds a question).
- The composed prompt stays under DIRECTOR_PROMPT_MAX_CHARS (a many-titles body truncates with the
  visible over-cap note).
- The queue seam is injectable: unit tests drive it with a fake queue (the director-request.ts test
  pattern), including the missing-main-file and unreadable-worktree-file arms; a verdict-level test
  drives resolveRunVerdict with the flag on and off.

**Out of scope.** No change to the CLI/GUI answer paths, `wakeQuestionAsker`, or the QUESTIONS.md
skeleton; no retry loop when the director fails to answer a queued question (the
min-run-interval/backoff machinery already gates its runs, and the next question-posting run or
the director's own sweep retriggers the answer).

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
