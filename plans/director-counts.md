# The director counts — one team total, the director included

Planned 2026-12-19 · requested by user ("It's confusing to the user to see 'running 5/5' and then
see 6 roles 'working' in the table next to it, one of which is the director … Maybe it shouldn't be
special. Let's design a simplification to both the UI and the code, where possible, by making
director act like just another role.") · audited against main `0c8b3fb81` · filed.
Decided 2026-12-19: the director waits at the front of the line (the user's pick over running one
over the cap). Shared design for the `Director counts N/6` entries (parts 4–6 added the same day).

## The problem

`maxConcurrent` caps every run but the director's. The director takes no team permit
(`usesSlot = runner.role !== DIRECTOR_ROLE`, src/orchestrator/orchestrator-launch.ts), so a busy
team shows `running 4 of 4` in the header while five rows are live in the table. BUGS.md
2026-10-06 kept the arithmetic honest by moving the running director out of the count: its phase
is `director working`, not `working`, so `isActivePhase` skips it; `ROLE_RANK_RULES` gives it rank
−1; the GUI groups it under its own **Director** section above **In progress**. The numbers add up
if you know the rule. Nobody looking at the dashboard knows the rule, and the table header's own
`N in flight` (the live set, director included) still disagrees with the badge.

That one exemption carries special cases through the core as well:

| Where | What the director does differently |
|---|---|
| orchestrator-launch.ts | no `acquireLease`, no `parkedSince`, no permit-holder entry, separate `directorInFlight` bucket, no duration sample |
| orchestrator.ts / orchestrator-poll.ts / run-timing.ts | the two buckets are threaded through the poll context, the shutdown drain, and the automatic-prompt seams (`directorBusy: ctx.directorInFlight.size > 0`) |
| redeployer.ts | `InFlightCounts` splits `roleInFlight` / `directorInFlight`; the drain waits out the director, aborts role runs |
| status-model.ts | `director working` label, rank −1 |
| gui-client-model.ts | the **Director** table section |
| team-alert-status.ts | the stuck alert accepts `director working` beside `inFlight`, or a stalled director goes unalerted |
| status-payload.ts, gui-client-roles.ts, gui-client-drawer.ts | comments and a second "running set" because `inFlight` excludes the director |
| docs/backends.md | "`maxConcurrent` at the server's slots minus one for the director" |

About 15 src files cite BUGS.md 2026-10-06 to explain one of these.

## What the data says

The live team's run events (`.tumwater/log/events.jsonl`, the 35 days to 2026-12-17) show how often
the director would compete for a slot if it had to take one:

- 1,440 director runs, of which 1,340 were `skipped` in seconds (the 11-22/23 inbox hot loop,
  since fixed). That leaves **100 real director runs**: 94 `queued` (67 of them leftover-work
  recoveries) and 6 `no_change`. The 33 that ran longer than 5 s had a median of **25 min**.
- At nearly every real director start, **3 role runs were already in flight**.
- If the director had to wait for a free slot under today's cap of 4, **11 of the 100** would
  have waited: median 43 s, worst 24 min. At a cap of 3, 95 of 100 would have waited, median
  11 min.

So the director is idle about 98% of the time, but when it does run, the team is usually full.

## Decision: the director holds a permit and waits at the front of the line

The director's runs take a team permit like every other run, so they count in `running N of M`,
render as plain `working`, and sit in **In progress** with everyone else. The cap is never
exceeded: `running N of M` never shows N above M, and `maxConcurrent` is the most model clients
the team ever has open.

One admission rule stays the director's: **front of the line.** It acquires its lease at a new
`OPERATOR_TIER` (−3, in src/roles/roles.ts; src/merge/merge-author.ts has `VERIFY_TIER` −1 and
`MERGE_TIER` −2). The semaphore already orders parked waiters by tier and hands a freed permit to
a negative-tier queue head ahead of the work reserve and the maintenance floor, so no semaphore
change is needed: the director takes the next permit any run releases, ahead of merges, verify
runs and every role. It runs single-flight, so at most one director waiter is ever parked.

On a full team, a message to the director waits for the next run to finish. Going by the data
above, that's about 1 message in 9 at today's cap of 4, typically under a minute, and at worst
one long role run (24 min observed). While it waits, the director's row reads `waiting to start`
like any parked run, and the wait is logged as a `provider_wait` event, so `tumwater doctor`'s
contention rows show how long your messages actually wait. If those waits turn out to hurt,
running one over the cap (below) is the fallback, and it builds on this design unchanged.

### Alternatives considered

- **Never wait: run one over the cap** (`acquireLease` with an overdraw flag; the next released
  permit repays it). The message always starts at once, but the header can read `running 5 of 4`
  and peak model clients stays `maxConcurrent + 1`. Set aside by the user in favor of a cap that
  always holds.
- **Reserve one of the N slots for the director.** The count is exact and never goes over, but
  the reserved slot sits empty about 98% of the time: a quarter of a 4-slot team's throughput.
  Rejected.
- **Keep the bypass and only relabel it** (for example `running 4 of 4 + director`). This changes
  the UI alone and keeps two counts and the special section. That's the confusion the request is
  about, so it's rejected.
- **Pre-empt a maintenance run to make room.** No run can be paused mid-model-call. Rejected.

## What stays special, and why

These are about the director being the operator's own channel, not about slots. Each is kept,
and where it's cheap, keyed to the reason instead of the role id:

- **Inbox target and composer default.** This is what the director is.
- **Front of the line** (`OPERATOR_TIER`), above.
- **Gate exemptions** (team pause, quiet hours, budget and per-role caps, provider and failure
  holds except the subscription window, bootstrap). Pausing the team stops autonomous work, not
  your conversation with it. The UI already says "the director keeps running your messages"
  wherever a gate is shown. Unchanged. On a paused team the director still needs a free permit,
  but nothing new takes one, so it gets the first that frees.
- **A restart waits it out.** The director never resumes, so the redeployer can't abort it.
  `InFlightCounts` becomes `{ abortable, waitedOut }`, split by a `RoleRunner.resumes` property
  (false for the director) rather than by bucket.
- **Its own worktree: no longer.** The first draft kept it, saying the director reads its
  config-request file at a fixed path. That was wrong: `applyConfigRequest` reads the run's own
  worktree (`ctx.wt`). Part 4/6 moves the director onto the pool.
- **`ready for messages` idle label.** This is an idle state like `sleeping`, not a category.
  Unchanged.

## Parts

### Director counts 1/6 — the director takes a lease at the front of the line

Add `OPERATOR_TIER` (−3, one below `MERGE_TIER`) in src/roles/roles.ts, which merge-author.ts
can't host without an import cycle. `roleTier` returns it for the director, so the default
`runTier` needs no director case and fairOrder's "the director always leads" clause goes. In
orchestrator-launch.ts, delete `usesSlot` and `runUnderPermit`'s bare arm: every run, the
director's included, parks with `parkedSince`, takes `semaphore.acquireLease(runTier(runner))`, and
logs `provider_wait` past the threshold. The director joins `rolePermitHolders` (rename it `permitHolders`). Merge `roleInFlight` and `directorInFlight`
into one `inFlight` set through orchestrator.ts, orchestrator-poll.ts and run-timing.ts's
`drainInFlightWork`. Add `RoleRunner.resumes` (false for the director). The duration ring samples
only `resumes` runs, as now. The redeployer reads `{ abortable, waitedOut }` counted from
`permitHolders` by `resumes`, and the restart, and with it the abort of every runner on
`roleSignal` (the director's too), still comes only once `waitedOut` is 0. `directorBusy` reads
the director runner's `state.running`, which covers a parked director too. The permit-time
`startHeld` gate keeps its director exemptions unchanged.

Acceptance:
- With `maxConcurrent` 2, two role runs holding permits, a `MERGE_TIER` waiter and a tier-0 role
  waiter parked, an inbox prompt parks the director. The first release starts the director, not
  the merge or the role, and the semaphore snapshot reads 2 of 2 throughout.
- With a free permit, an inbox prompt starts the director in the same poll and logs no
  `provider_wait`.
- A redeploy drain with only the director in flight holds `finishing` with no time cap. With only
  role runs in flight past the window, it aborts them. The director is never aborted.
- The two automatic director requesters (check declaration, principles consolidation) see the
  director busy while its run is parked or in flight.

### Director counts 2/6 — the director is a plain row (requires part 1/6)

In status-model.ts, the running director renders through `workingDetail` like every role (no
`director working`). `ROLE_RANK_RULES` loses rank −1, gui-client-model.ts's `ROLE_GROUPS` loses
**Director**, and its phase map loses the `Working (director)` arm. team-alert-status.ts's stuck
filter is `l.inFlight` alone. `inFlight` and the GUI's live set now agree for every row but a
parked waiter, so drop the comments explaining the gap. The permits tooltip (gui-client-team.ts)
becomes: "Runs at once out of the team limit (maxConcurrent), the director included. A run waits
to start when the team is at its limit; a message to the director goes first in line."
(status-render.ts has no director branch of its own; it reads the same phase.)

Acceptance:
- With the director and three role runs in flight on cap 4, the payload's four rows carry
  `inFlight: true`, the permits badge reads `running 4 of 4`, and the table header reads
  `4 in flight`. The GUI table shows them all under **In progress** and has no **Director**
  section.
- A parked director's row reads `waiting to start` and carries `inFlight: false`.
- A stalled director run raises the stuck alert through `inFlight`.

### Director counts 3/6 — docs and wording (requires part 2/6)

The `maxConcurrent` doc comment in config-schema.ts ("Only the director's own runs sit outside
it"), README.md, docs/backends.md (the "minus one for the director" sizing advice goes:
`maxConcurrent` is now the most clients the team opens, director included), RELEASE_NOTES.md (a
behavior change: the director now counts and can wait for a slot), and the BUGS.md 2026-10-06
citations in src that explain the removed exemption.

## Risks

- **A message can wait.** About 1 in 9 on today's cap, usually under a minute, at worst one role
  run's remainder. The `provider_wait` events measure it; the overdraw alternative is the fix if
  it hurts.
- **A director run takes one of the N slots for its length.** Median 25 min, a few times a day.
  This is the intended trade, since the cap now means what it says.
- **Merges wait behind the director.** At most one release's worth, once per director run.

## Follow-on simplifications

Once the director holds a slot, three more of its special cases have no reason left. Each is
its own part, filed the same day:

- **4/6, a pooled worktree** (requires 1/6). The pool has `maxConcurrent + 1` slots and the
  director now holds one of the `maxConcurrent` permits, so it fits. This removes
  `ensureWorktree` (its only caller is the director), the director arm of `runOncePhase`, and
  the director exclusions in `retireLegacyRoleWorktrees` (which then retires the old checkout at
  startup) and in doctor's `leftoverWorktreeDirs`. A run that never resumes never pins its slot.
- **5/6, one eligibility chain** (requires 1/6). `directorGate` is mostly `inboxGate` again. Its
  own-pin-draining hold and leftover arm become option-driven arms of the shared chain, and a
  `RoleRunner.scheduled` property (false for the director) keeps the clock gates from firing.
- **6/6, `inbox/director/`** (standalone). The director's queue leaves the inbox root, which
  retires `roleInboxDir`'s special case and five director-only wrappers in inbox.ts. A migration
  moves root-level prompts every poll, so an older CLI still writing to the root is not stranded.

Considered and not filed:
- **Resuming a director run like any role's.** This would retire "a restart waits it out", but a
  restart would then cut your message's run off mid-way. It's a behavior change for the user to
  decide.
- **Moving the director into the `ROLES` catalog** (121 `DIRECTOR_ROLE` references in 53 files).
  Parts 4–6 shrink that first.

## Out of scope

Moving the director into the `ROLES` catalog. Resuming director runs. Showing a parked run's place
in line.
