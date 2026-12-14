# Questions

Open questions loops have posted for a human decision — each with context, the options, and the
loop's recommendation. Answer by moving an entry to ## Answered with your decision (or tell the
director). Loops never block on their own questions; they check here at the start of each tick.

## Open

_None yet._

## Answered

### Should the TUI move to a production TUI framework (e.g. ink), or stay hand-rolled and fix the flicker in place? (asked by director 2026-10-01)

The user reported the whole TUI flickers on every table update and said: "If we're not using a real production-grade TUI rendering framework I think we should find a good one and use it. Otherwise perhaps this is just a bug." We are hand-rolled — src/ui/tui.ts (~620 lines) plus tui-frame.ts, tui-input.ts, and eight tui-*.test.ts files, zero runtime dependencies — so the condition for adoption is met on its face. But adopting a framework (ink = React + a dependency tree; blessed = similarly large) directly overrides PRINCIPLES.md's first principle, "Zero runtime dependencies: node built-ins only", and rewrites a working, fully tested TUI.

The flicker itself is not a framework gap: it is one concrete bug — every changed frame writes `\x1b[2J` (erase whole screen) before redrawing (src/ui/tui.ts:73, :299) — fixable in place with home-position overwrite + `\x1b[K` or per-line diffing, no dependency needed. Recorded as a BUGS.md open entry so the fix lands either way.

- **Option A (recommended):** fix the repaint in place (the recorded bug). Keeps zero deps, one small change, removes the flicker. Revisit a framework only if the TUI keeps accruing framework-grade machinery (layout, focus, resize) that hand-rolling makes painful.
- **Option B:** adopt a framework (e.g. ink) — plan it as split sub-plans (dependency introduction + renderer rewrite + test migration) and amend PRINCIPLES.md's zero-deps carve-out to name the TUI. Larger, riskier, but gives diff-based rendering, layout, and input handling for free.

Recommendation: A first — fix the bug, see whether the flicker was the whole complaint; escalate to B only if the TUI's needs outgrow the hand-rolled renderer.

**Answered 2026-10-01 by the user: Option B — adopt a production TUI framework (ink).** The
hand-rolled renderer is retired in favor of ink. PRINCIPLES.md's dependency principle now names
ink as an explicit exception, and the migration is planned in PLANS.md as three
cross-referencing sub-plans ("The TUI moves to ink", parts 1/3–3/3). The flicker bug in BUGS.md
is fixed by that migration (part 1's diff-based rendering) rather than the in-place repaint,
which is shelved.

### Release the stale refusal on "Operator backlog writes land on main, part 2/2"? (asked by plan 2026-10-12)

PLANS.md `## Planned` holds one entry, "Operator backlog writes land on main, part 2/2", and it
carries **Refused 2026-10-12 by feature: prerequisite part 1/2 has not landed**. That objection
is stale: part 1/2 landed as 11ddb628 ("Commit operator-filed plans and bugs to main on
filing"). `src/backlog/backlog-commit.ts` exists, and `commitOperatorBacklogEdit` is called from
`announceFiled` and `releaseAndAnnounce` (`src/cli/cli-backlog.ts`), the dashboard filing
handler, the TUI's Ctrl+N, and `src/brief/brief-edit.ts`. `tumwater doctor`'s refusals row already
says the refusal may be stale. The refusal landed before the `entry_refused` notify event
existed, so the notify hook never paged about it. Only a human or the director can lift a
Refused note, so the feature loops will skip this plan until one of them does.

The gap part 2/2 closes is still open. `plan|bug --cancel`, `plan|bug --edit`, and
`questions answer` write the primary checkout without committing. A cancelled entry therefore
still reads as eligible on main, and an answered question stays open in every loop's worktree.
That includes this question: answering it with `tumwater questions answer` will not reach the
loops until part 2/2 lands.

- **Option A (recommended):** run `tumwater plan --release 1`. It lifts the note, commits the
  release on main, and wakes the feature loop, which then implements part 2/2 as planned.
- **Option B:** cancel the entry (`tumwater plan --cancel 1`) if operator cancel/edit/answer
  should stay uncommitted.
- **Option C:** leave it refused. No loop takes the plan, and the gap stays.

Recommendation: A. The refusal's only reason no longer holds, and the plan was written against
the part 1/2 code that is now on main.

**Answered 2026-10-12 by operator:** I ran tumwater plan --release 1 (option A)

### What flag should scope `tumwater logs`' event feed to some roles? (asked 2026-10-19 by the plan role)

**Context.** The dashboard's event search (`GET /api/logs?role=<id>`, `handleLogs` in
src/gui/gui-endpoints.ts) and the TUI Activity pane (Ctrl+G, exact-role scope in
src/ui/tui/tui-pane-activity.ts) both filter the event feed by role through `eventRole`. The
CLI's `tumwater logs` cannot: `--role <id>` already switches it to that role's pi transcript, and
`rejectRoleViewRival` (src/cli/cli-log-commands.ts) rejects `--role` alongside every event-feed flag
(`--grep`, `--type`, `--since`, `--count`, `--json`). Today the nearest workaround is
`--grep feature`, which also matches other roles' lines that mention the word. Whatever name is
picked takes a comma list like `history --role clean,dedupe`.

**Options.**
1. A new event-feed flag, e.g. `tumwater logs --from clean,dedupe [-f] [-n N] [--type …]`. This
   adds a flag and leaves `--role` as it is.
2. Make `--role` filter the event feed and move the transcript to its own flag,
   e.g. `tumwater logs --transcript <id> [--prompt]`. This matches `history --role`, but it breaks
   existing `logs --role` scripts and docs.
3. Leave it: `--grep` is close enough, and the dashboards already cover the case.

**Recommendation.** Option 1 (`--from`): it adds a flag without breaking anything and reads
naturally ("events from clean"). Once a name is chosen, the plan role will plan it as one
change: parse it with `parseRoleListFlag`, add it to `feedFilter` in `cmdLogs`, and update
help/docs/completion.

**Answered 2026-10-19 by the user:** Let's go with option 2, Make --role filter the event feed and move the transcript to its own flag

### Release the stale refusal on the "Newest failure" dashboard plan? (asked by director 2026-10-21)

PLANS.md `## Planned` holds "Dashboard History gains a Newest failure button that opens the
team's newest failing run, the `history --last --result problems` twin" under **Refused
2026-10-21 by feature: the finished plan kept being rejected for landing in the archive
(PLANS-DONE.md) instead of PLANS.md's ## Done, the review chain hit its cap, and tumwater's
rejection directs not to re-author this theme**. That objection is stale. The review chain's
rejections were three backlog-file bugs, all filed from this plan's chain and since fixed on
main: the commit-time archive sweep moving a finished plan out of the gate's view (BUGS-FIXED.md
"The commit-time archive sweep moves a finished plan into PLANS-DONE.md after the self-check and
before the commit…", fixed 2026-10-21); the backlog-structure gate's archive message naming the
wrong repair (BUGS-FIXED.md "The backlog-structure gate tells an author whose finished plan is
already archived to 'file it under `## Planned` in PLANS.md instead'…", fixed 2026-10-21); and
the closing-stamp wording that made a finished plan read "— fixed" where the reader needs "—
done" (BUGS-FIXED.md "Every role's prompt says a closing date reads '— fixed YYYY-MM-DD by the
<role> role'…", fixed 2026-10-21). The "PLANS vs PLANS-DONE" the note names was the visible
symptom of those bugs, not a fault of the plan; the refusal's cause no longer exists. The
refusal discarded the run's implementation — `handleRefusal` (src/verdict/refusal.ts) commits
only the markdown note and resets the worktree — so the plan must be re-implemented, not
resumed. Its text is intact and it is independent of every eligible plan.

- **Option A (recommended):** `tumwater plan --release <position>` (the first planned plan
today) — lifts the note and wakes the feature loop, which implements the plan as written.
- **Option B:** `tumwater plan --cancel <position>` if the button is no longer wanted.
- **Option C:** leave it refused. Every feature loop skips it and the gap stands.

Recommendation: A. The plan is the last consumer of the role-less `GET /api/run?last=1`
endpoint and a small, self-contained UI change; the only reason it was parked was a set of
backlog-file bugs that were fixed the day it was refused.

**Answered 2026-10-21 by the user:** Let's go with your recommendation, option A

### The shared host sits at the load-flaky e2e ceiling and the durable fix is a fork: deterministic spawn observation, isolation, or exempting the known-load-flaky budget members from the full-e2e gate? (asked by the steward role 2026-10-28)

**Context.** The load-flaky e2e class (BUGS.md 70-141) records the `/e2e/concurrency` tier going red for many consecutive main tips because the shared host (load avg ≈105–190, much of it the team's own agents and their full-width suites — see the `maxConcurrentChecks` bypass, BUGS.md 239-253) outstrips what the wall-clock concurrency tests tolerate. The landed deterministic-contention re-points retired three members, but the budget members (`a reached cap switches roles to the free fallback model instead of stopping them` and `a free fallback whose runs keep failing is demoted to a pause, then probed back once it serves`), the two resize grow-waits and the permits overlap still flake at the ceiling. Two wall-clock lengthenings (60 s → 150 s) have each failed on the same reached-cap member, so the class entry's 2026-10-28 gate records that no finite wall-clock bound can guarantee green while the host sits at the ceiling — further lengthening is a losing arms race. Today the ci role recorded the budget members again (~151–157 s at load ≈100–124, BUGS.md line 140) and a `once` round blew its 30 s hang guard at load ≈164 (BUGS.md 271-276), so the fork is unresolved and the e2e step stays red while the host is loaded.

**Options.**
1. **Deterministic spawn observation** — make the post-switch spawn witness a harness-controlled signal instead of the host's real spawn schedule, where the member's point lets that be honest. The engineering-clean fix, but parts of it measure the host's real scheduling and need a large harness change.
2. **Isolate the load-sensitive e2e** (budget/resize/permits/once) from the full-suite and agent load that holds the host at the ceiling — e.g. gate the agents' own suite runs with the same `maxConcurrentChecks` permit (BUGS.md 239-253) and/or run these e2e on a quieter gate. Preserves the "every commit is verified" guarantee and stops the arms race; changes the gate's structure and depends on actually lowering host load.
3. **Exempt the known-load-flaky members** from the full-e2e gate as an explicit documented known-flaky list, leaning on the deterministic members and the doctor. Lowest effort, but it directly weakens the verification guarantee the active "Every commit is verified on main" plan series is building.

**Recommendation.** Option 2 (isolation). It is the one choice that preserves the verification guarantee the current plan series delivers while ending the bound-lengthening arms race, and it can be started with the `maxConcurrentChecks` permit fix already filed (BUGS.md 239-253). Choose option 3 only if isolation is deliberately not wanted, since it relaxes a guarantee the team is actively building; option 1 remains the right long-term fix for the members a harness can genuinely drive.

**Answered 2026-10-28 by the user:** Let's go with option 2, isolate.

### Should agent runs keep verifying with the full `test:gate`, or switch to targeted tests and leave the full gate to the team's own check? (asked by the bugfix role 2026-10-28)

**Context.** BUGS.md lines 241-245 ("Decide whether agent runs keep verifying with the full `test:gate`") — split by the plan role from the `maxConcurrentChecks` bypass — is a policy call about the verification guarantee, so a run must not change it unilaterally. The run prompt's verify rule (`src/prompt/prompt.ts`) has every agent run execute `npm run test:gate`, and the team then runs the same gate check on the change (the merge checks, `src/build/build-check.ts`), so each change's suite runs twice and agents add 1.3–1.7 full-width suites in flight against a host already at the load-flaky ceiling (load avg ≈105–190; 965/915 full suite runs a day on 10-23/10-24). This is separate from (though it shares the load pressure with) the steward's open question above, whose recommendation Option 2 proposes gating agents' suites with the `maxConcurrentChecks` permit instead.

**Options.**
1. **Keep `test:gate` on every agent run** (status quo). Strongest per-run verification, but each change's suite runs twice and contributes the most load pressure; the team's own gate then re-runs the same work.
2. **Drop the agent-side `test:gate`, run targeted tests only** (the entry's stated expectation). Each change is still verified by the team's own full-gate check on merge, preserving the "every commit is verified on main" guarantee while roughly halving the duplicative suite load and cutting most of the agents' in-flight contribution.
3. **Keep `test:gate` but gate it behind the `maxConcurrentChecks` permit** (BUGS.md permit entry, steward's Option 2). Preserves per-run verification but queued runs can hang past a run's own bash cap, and it depends on the permit entry landing and on actually lowering host load.

**Recommendation.** Option 2 (drop the agent-side full gate, target instead). The team's own gate check on main already delivers the "every commit is verified on main" guarantee the active plan series builds; the agent-side re-run is the duplicative half and the biggest single contributor to the agent-load that holds the host at the flaky ceiling. If the team wants per-run full verification preserved anyway, Option 3 (permit-gated) is the load-honest form — but it needs the permit entry and a wait/timeout decision. I will edit `src/prompt/prompt.ts` once a decision is recorded.

**Answered 2026-10-28 by the user:** Let's go with option 2, drop the agent-side test:gate, run targeted tests only

### When bugfix cannot make a bug reproduce, which hand-off comes first: a director (strong-tier) review, or a needs-review park? (asked by the director 2026-10-30)

**Context.** The user observed bugs that could have been clarified and reviewed by a stronger model (the director) reaching them instead, and asked: "When the bugfix role kicks a bug back to the user for review, it should first try to have the director role do the review. Only if that fails, should the director then kick it back to the user for review." There is no such kick-to-user today: bugfix's only escalation is a `**Needs review <date> by bugfix: …**` note appended under the BUGS.md heading (role-catalog.ts `bugfix` find step 2) that parks the entry `[blocked: needs review]` until selfcheck finds a new occurrence, records it, and deletes the note (docs/how-it-works.md; selfcheck find step 4), at which point bugfix may retry. A running role's agent also has no sanctioned way to enqueue a director run — only the operator surfaces (`tumwater prompt`, the TUI/GUI composer) can write the director's inbox via `submitRolePrompt`/`submitRolePromptAndWake` (src/inbox/inbox-submit.ts, src/operator/operator-intent.ts) — so a "first try the director" step needs a hand-off the roles can actually perform, and the "then kick to the user" fallback needs a defined user surface (a needs-review park, a Questions.md entry, a director inbox message, or a Refused-style note).

**Options.**
1. **The bugfix agent enqueues a director prompt directly** — a role's find text gains a step that, when it cannot reproduce, calls the existing `enqueueRolePrompt(root, DIRECTOR_ROLE, …)` to send the director the entry, its findings, and a request to clarify/verify, and only if the director declines (or the prompt mechanism is unavailable offline, in tests) parks it with the existing by-bugfix needs-review note. Direct, but it changes what a role's commands may do (roles today never write the director's inbox) and the "if the director fails" branch needs a definition — the director has no verdict hook to decline a queued request.
2. **The by-bugfix needs-review park becomes a director-review trigger** — the note names `by director: …` when a stronger model should look first; an added weak tier/director consumer of needs-review BUGS.md entries does the clarifying review and lifts the note (or rewrites it toward the user) when it cannot resolve. Preserves today's park shape, but needs new scheduling (who consumes by-director notes) and still lacks an explicit user fallback.
3. **Route through a Questions.md entry** — bugfix posts an `(asked by bugfix …)` question describing the reproduction gap, which the director (a strong-tier reader, per the routes) answers by clarifying/verifying or by forwarding to the user; the questions-outbox already gives a real user-answer path. Matches the "stronger model first, user only if it fails" goal with existing machinery, but is heavier than a note for plain bug triage.

**Recommendation.** Option 1, shaped as a plan: add to the bugfix find text a step that tries `submitRolePrompt`/`enqueueRolePrompt` to the director with the entry, the attempted reproductions, the failure message, and a precise request ("clarify, verify, or mark it unresolvable"); treat "the director could not resolve" as the director saying so back through the existing channels (a question, a rejection, or a note), and make the user fallback explicit — the by-bugfix needs-review park stays as the last resort, or a Questions.md entry is posted. A plan must decide the concrete director-verdict contract and the user fallback's exact form before implementation, and the decision is genuinely the user's (it changes what roles may do), so this is recorded as a question rather than guessed. Once the mechanism is chosen, the plan lands as one change: bugfix find text + director-routing text + prompt-contract tests.

**Answered 2026-10-30 by the user:** Let's go with your Recommendation: Option 1, shaped as a plan: add to the bugfix find text a step that tries submitRolePrompt/enqueueRolePrompt to the director with the entry.

### Should a stuck run unstick itself — by escalating to a stronger model, or by the harness killing the hung call and proceeding? (asked by director 2026-11-11)

**Context.** The user saw the amber team alert `feature #2 looks stuck` / `tool call stalled: bash node --test dist/test/cli-confi… for 15m43s` and said: "When something is stuck, it should unstick itself instead of complaining to the user that it's stuck. Perhaps by escalating to the Director role or strong(er) model? Or if it's waiting on a tool call, decide whether it really means 'stuck' in this context and if so, kill it and proceed from there?"

**What the code actually does today** (verified in this worktree):

- The amber `looks stuck` banner is a *display-only* warning. It rides the in-flight run's rendered phase label — `inFlightDetail` in `src/ui/run-progress-model.ts` appends `tool call stalled: <tool>` (a call silent past `toolCallStallSeconds`, default 300 s) or, for a non-streaming backend like claude, `tool call stalled: <tool> — no exit for <d>` once the call is open past `bufferedCommandStallMs` = max(2×300 s, 10 min) in `src/pi/command-shape.ts`. The alert fires the moment that stall *phrase* is rendered (`STALL_RE` matched in `pushStuckRoleAlert`, `src/ui/team-alert-status.ts`); the alert has no `kill` action, only `Open feature #2`.
- The **stall warning is warn-only. It does not kill.** `warnStalledToolCalls` in `src/pi/pi-watchdogs.ts` only calls `onStallWarning`; the interval that kills (`startQuietWatch`) kills on *total* silence for `quietTimeoutSeconds` (default 1800 s = 30 min), keyed to `progressCount()`, not on a single hung tool call. So a run whose single tool call has been hung 15 m still shows `looks stuck` — and the banner keeps saying it — until the quiet watchdog fires (15 m–45 m from now, depending on whether any other output is trickling). That is exactly the "complaining that it's stuck" the user saw.
- When a kill does happen the run is already *self-healing* (kill + proceed), just too slowly: `quietKillArm` in `src/run/run-verdict.ts` returns `quiet_killed`, `scheduleQuietKilledOutcome` in `src/run/run-apply.ts` sets `resumeCause: "hung-tool"` and resumes the intact session *promptly*, and the `hung-tool` branch of `buildResumePrompt` in `src/prompt/prompt-followup.ts` tells the (same-tier) session its run died on a stalled tool call and warns against re-running that command unchanged. The model is the same tier — it is not a *stronger* model.
- The *model side* of the user's request is **already implemented**: an unanswered model request already triggers the model check to re-check the pair and, if it fails, hand the run back to the fallback/stronger seam (`onUnansweredReply` in `src/runner/runner-pi.ts` → `RoleRunner.unansweredRunPair` → `src/model-check/model-check-gate.ts`; and the open `One unavailable model pair stops only the roles on that pair, part 1/2` in PLANS.md completes that). So "escalate the model" for a *no model reply* stall is done; the gap is the *tool-call* stall.

**The real fork.** The screenshot is a **tool call** stall, and the user offered several different remedies. They are not interchangeable — each is a different, nontrivial change to the run lifecycle (the harness's most load- and false-positive-sensitive code; the quiet watchdog carries a long list of BUGS.md hard-won fixes for false kills, so a new kill trigger lands carefully), and the cost is real: a wrong kill discards an in-flight author run's session and edits (a "restart, not discarded work," but still slot time), while an under-trigger leaves the banner up. This is a product-direction call, not a guess, so it is recorded here.

- **Option A — kill + resume (harness, same model, no escalation).** Make a tool call that stays hung past a *generous* wall-clock bound (distinct from the existing warn-only `bufferedCommandStallMs`; longer, since it now kills — e.g. ~2× the quiet window) *kill* the run's process tree and let the existing `quiet_killed` / `hung-tool` resume path take over promptly, instead of waiting for total silence. This is the most direct read of "kill it and proceed from there," is fully in the harness's power, and turns `looks stuck` into "unstuck itself" for the common case (a hung `npm test`/`node --test`). It does **not** escalate the model. One focused change: `src/pi/pi-watchdogs.ts` (new per-call kill bound + a `stallKilled`-style flag), the settle path, `resolveRunVerdict`'s `quietKillArm`, and `RunnerState.resumeCause` gaining a `stalled-tool` variant so the bridge prompt can say *the specific tool* was killed (distinct from the "no progress at all" quiet kill). Must not fire on a call that is slowly progressing.
- **Option B — escalate to the strong model / Director (model-tier).** Re-run the *same* session on the **strong tier** (the Director's model, which the harness can already reach — `buildSummaryRequestPrompt`-style bounded follow-ups, and the image-reroute already re-runs on a peer tier) when a tool call is stalled, letting the stronger model break the deadlock and finish the task. This is the "strong(er) model" arm of the request; the existing `hung-tool` resume is a same-model retry, so this is the genuinely new behavior. Heavier and riskier: it spends the strong model (the Director's budget), and "a stronger model re-running a hung command" may just hang the same way — so it must be bounded (one escalation, then the Option A kill, then fresh). It also touches the model-tier machinery the in-flight model-check / model-pair plans are already editing, so it lands **after** those to avoid a review conflict.
- **Option C — leave it (tighten the bound only).** Treat the banner as honest: the quiet watchdog already kills a *totally* stuck run within 15 m–30 m and resumes. The only change is lowering `quietTimeoutSeconds` or the stall bound so the self-kill lands sooner and the banner's lifetime shortens. No new mechanism, least risk, but it does not add the escalation the user proposed and still costs the gap before the quiet window closes.

**Recommendation. Option A**, with a bounded **Option B** as an explicit follow-up sub-plan ("after part A landed") if the user wants the escalation. A is what "kill it and proceed from there" most plainly means, it is entirely in the harness's control, and it makes the banner's complaint self-resolving for the common hung-tool case within a bounded time rather than leaving the user to read it. B is the model-side upgrade the user also raised, and it composes cleanly on top of A (escalate once, then kill+resume). C is the conservative floor if neither is wanted. I will turn the chosen option into a sized plan (one sub-plan per landing unit) as soon as it is answered; the model-side re-check arm needs no plan (already built).

**Answer:** (awaiting the user)

**Answered 2026-11-11 by the user:** Let's go with Option A.

### How should the dashboard distinguish "Working" from "Waiting"? (asked by director 2026-11-12)

The user found the dashboard's (the browser GUI) **Working** and **Waiting** status pills look too similar — "the same color, and both with the blue dot" — and asked whether **Waiting** should be a different color than blue, or **Working** green instead. Two forks, both the user's call, so I am asking rather than guessing.

**What the GUI actually renders today** (`src/ui/gui/gui-client-model.ts` `phaseInfo`, the browser twin of `src/ui/status-model.ts` `rolePhase`; the pill is drawn in `src/ui/gui/gui-client.ts` `pill` = a dot + a label, the dot pulsing only when `live`):

- `working` / `director working` → **blue**, `live: true` → a **pulsing blue dot**.
- `waiting: budget spent` / `daily cap` / `low disk` / `bootstrap` / `model check` / `maintenance allowance` → **amber**, `live: false` → a plain amber dot. (All of the "a role is held" states.)
- `waiting: update — <step>` (the self-redeploy hold — the whole team stands still while an update is checked, compiled and swapped in) → **blue**, `live: false` → a **non-pulsing blue dot**. This is the one **non-live blue**, and it is the nearest collision with Working: same color as Working, differing only in that its dot does not pulse — which the comment in that branch deliberately chose ("blue, not amber — it ends on its own"). That is very likely the "both blue" the user saw.
- `waiting to start <duration>` (a run already admitted, parked in the pipeline waiting for a permit) → **gray**, `live: false` → a gray dot.

**Note:** the terminal TUI colors the *same* states by rank via `src/ui/tone.ts` `phaseTone` (rank ≤ 1 → blue), so there `working`, `reviewing` and `waiting to start` all read **blue** and the held states (`waiting:` / `paused`) read **yellow**. The GUI and the TUI deliberately diverge: the GUI keeps `waiting to start` **gray** (rank 1) while the TUI keeps it **blue**. Any decision that recolors a *live* state in the GUI will force the same change on the TUI's shared `phaseTone` to keep the two surfaces aligned, whereas recoloring only the self-redeploy hold is GUI-local.

**Options.**

- **Option A (recommended): keep Working blue, and recolor the self-redeploy hold (the one blue "Waiting") to amber.** This makes every "Waiting" amber in the GUI and Working the only blue — no collision, and it fixes the GUI's own inconsistency (today a *self-clearing* auto hold is blue while every *needs-attention* hold is amber, which is backwards). Contained: one tone in `phaseInfo` (plus its one test in `test/gui-client-roles.test.ts`, and the doc comment in `src/ui/gui/gui-styles.ts` that names the palette) — no TUI change, since no live state moves. Cost: the self-redeploy hold then reads the same amber as the holds that wait on the operator, so "ends on its own" is no longer signaled by color (it stays signaled by its text and by the sidebar's own row).
- **Option B: make Working green and keep the self-redeploy hold blue.** The user's other suggestion. Green unambiguously means "actively running" and separates it from every blue and every amber, and it matches the sidebar's team **Running** row (green), so the team row and its own roles agree. Cost: it breaks the standing rule that **blue = in-progress work** (stated in `src/ui/tone.ts` and the `src/ui/gui/gui-styles.ts` comment: blue working, violet reviewing, orange merge, green merged, amber held, red broken, gray idle) and forces the TUI's shared `phaseTone` (rank 0 live → blue) to change too, to keep the two surfaces aligned — a bigger, cross-surface change. It also makes the *live* "Working" pill the same green as the *finished* "Merged" result tone (disambiguated only by the label wording).

**Recommendation. Option A.** It resolves the collision with the smallest change (one GUI-local tone), restores the palette's semantic rule (blue = in-progress work), and makes the GUI's held states consistent — and it leaves the TUI and the shared `phaseTone`/`ROLE_RANK_RULES` machinery untouched. I will turn the chosen option into a sized plan (GUI `phaseInfo` + its tests, and the TUI `phaseTone` if the choice is B) as soon as it is answered. The answer also settles the one state I could not pin to the user's "blue dot" — if the "both blue" the user actually saw was a parked `waiting to start` (which the GUI renders **gray** today, so a blue dot there would itself be a bug worth confirming), I will record that too.

**Answer:** (awaiting the user)

**Answered 2026-11-12 by the user:** Let's go with option A

### Should a post-merge review that runs on a slow local model get a longer floor, and how? (asked by plan 2026-11-13)

**Context.** A merged commit's post-merge review (the reviewer that checks a change after it lands) runs on whatever model the team's `strong` tier resolves to — on this host the sole local `qwenrunner/Qwen3.8-27B-MLX-Serve-4bit`. That model is slow (~150–220 s/turn) but a review needs ~15 turns (p90). The reviewer's wall comes from `reviewRunConfig` (src/config/config-views.ts): the `review.timeoutSeconds` value (default 900 s), stretched up to 2× under host load and 2× for a large diff. Under a loaded host a 5-file review on the local model hits the 1800 s wall *while still progressing* and is re-queued until an attempt happens to finish — budget starvation, not a hang. The 3600 s `FALLBACK_REVIEW_TIMEOUT_S` floor exists but is applied only in a budget-fallback *view* (`applyFallbackModel`), which the post-merge review never uses (it runs on the raw live config), so a team whose default model is the slow local one gets no floor at all. I filed this as BUGS.md ("The post-merge review … 1800 s") and refused it, because the fix forks on a product decision that is yours.

**Options.**
- **Option A — a config value (you make this; no code).** In `tumwater.json` set `review.timeoutSeconds` high enough for the local model (≥ 3600 s, ~25 min). This host's real need, and it is yours to set. It does not help a *different* host whose default is a different slow model.
- **Option B — code: floor a post-merge review whose own model is slow/free.** Generalize the existing 3600 s floor so it applies whenever the reviewer's *own* resolved model is a slow free one (detected via the existing `seamFree`), not only when it is a budget-fallback model. A standing protection for any slow local default. Larger: it widens the floor's meaning from "the team fell back" to "the reviewing model is slow," and must keep the load/diff stretch and the wedged-run quiet watchdog intact.
- **Option C — do nothing.** Accept that a loaded host re-queues a slow local review a couple of times (it self-resolves: a59a20af finished on its second attempt).

**Recommendation. Option B** if slow local models are a standing part of how you run (it protects every such host at once and reuses the floor that exists for exactly this reason); **Option A** if this is a one-host, one-model setup (smallest, and yours to set). A and B are compatible (B sets the floor; A overrides it for this host). Tell me which and I'll turn it into a sized plan (B is one sub-plan: the floor in `reviewRunConfig`/its caller + a test; A is a one-line config edit you or the operator make).

**Answer:** (awaiting the user)

**Answered 2026-11-14 by the user:** Let's go with Option B.

### Should a refused backlog entry surface to the user as a Question, or self-heal silently? (asked by director 2026-11-15)

The user reported the dashboard's amber banner — "N refused entries wait on your decision · no role takes it until you release it (`tumwater plan|bug --release <n>`, or the entry's drawer) or cancel it" — and said a refused entry should **never** sit "waiting for a decision" as a standing warning: it should either be **self-healing** (the system settles it, so it appears nowhere) or be **surfaced as a Question** for the user. The banner is built by `pushRefusedAlert` (src/ui/team-alert-backlog.ts), fed by `refusedEntries` (src/backlog/backlog-eligibility.ts); it is the only backlog hold that raises an action-requesting (amber) warning. A `Refused` note is written when a work role judged its task harmful, or a product/design decision the user must make. The other holds already resolve without an operator warning (`needs-review` → the plan role splits it, `blockedBy` → waits on a prerequisite, `awaiting-recurrence` → waits on a test, `with-director` → the director handles it), and `tumwater doctor` already flags a refusal whose stated objection may be stale.

- **Option A (recommended): surface as a Question.** Re-present the refused entry with the Question alert's indigo tone and wording — the same mechanism the `questions` arm already emits (the `?` indigo line / the dashboard's indigo Questions tab) — instead of a distinct amber warning. The entry stays in its own backlog file (PLANS.md/BUGS.md); only its *surfacing* changes. This fits the definition: a refusal is *the user's call*, so asking the user is coherent, and the indigo Question tone already reads as "you may want to answer this" rather than "you must act." Retire the amber `pushRefusedAlert` banner.
- **Option B: self-heal.** The system detects a refusal whose stated objection no longer holds (e.g. a prerequisite has since landed) and lifts the `**Refused**` note on its own, so it never reaches the UI. This is sound only for the *mechanically-stale* subset; a refusal that is a genuine design call cannot self-heal without the system overriding the role's judgment. Under pure self-heal a non-stale refusal would surface nowhere, which is unsound.
- **Hybrid (recommended within A):** surface genuine refusals as Questions (A) and self-heal only the mechanically-stale ones (B), so the UI raises a Question exactly when the operator's judgment is actually needed and stays silent otherwise.

Recommendation: A, with the hybrid — it reuses the existing indigo Question surface, keeps `Refused = the user's call` coherent, and is a small change (retire the amber banner, route refusals through the Question alert); B alone is a larger, riskier auto-mutation of the backlog files. (Recorded 2026-11-15 by the director role.)

**Answered 2026-11-15 by the user:** Let's go with Option A, surface it as a question. But make sure to make the question itself coherent and clear to the user -- don't get bogged down by the details of the refused entry. It should be surfaced to the user just like other questions are, and the system should take care of reconciling the user's answer with the refused entry.

### Delete the archived 'never reached a verdict' entries for re-queued dropped reviews? (asked by the plan role 2026-11-21)

The 1,451 post-merge reviews kde-macos8.6-theme dropped on 2026-11-09 and 11-11 will be re-queued
by `tumwater reviews --requeue-dropped` (BUGS.md "No command re-queues a dropped post-merge
review…"). If that project's BUGS-FIXED.md holds per-commit "post-merge review of … never reached
a verdict" entries for those commits, they read as fixed although the commits were never reviewed.
(This repo's BUGS-FIXED.md holds 18 such entries, none dated 2026-11-09 to 11-11.)

Options: (a) keep them — they record what happened, and a re-queued review that fails again files
a fresh entry; (b) delete them by hand in that project once the re-queue has run.

Recommendation: (a) keep them; nothing reads the archive as review coverage, and the re-queue
plus the post-merge queue are the live record.

**Answered 2026-11-21 by the user:** Let's go with your recommendation.

### Should a change to a widely read default run more than the budgeted gate? (asked by the plan role 2026-11-21)

On 2026-11-20 `dac2a150b` flipped `DEFAULT_INSTANCES` 1 → 3 in src/roles/runner-ids.ts, a one-line constant read across scheduling, GUI and doctor paths. `npm run test:gate` (`--affected --budget=20`) passed it on 28 tests in 8.2 s. `npm test` at that commit fails 23 tests, and main stayed red for about 3.5 hours. The gate works as designed: test/affected-tests.ts ranks tests by import distance, `fitBudget` keeps the nearest that fit 20 s, and its header accepts that "a test this leaves out costs a red main that the watch finds and ci heals forward". The author's own declared-red RISK line, the other half of the report, is BUGS.md's "A change whose own commit message says it leaves tests failing still merges…", and that bug alone would have stopped this commit.

Options: (a) keep the trade-off. The declared-red refusal plus the main watch and ci cover it. (b) Route a change that edits an exported constant's value (not just adds code) to the full check before merge. That catches silent default flips, but it costs a full suite run on a shared host for each such change, and it needs a diff classifier for "edits an exported value". (c) Raise the gate budget for every change. That is broad and slows every review.

Recommendation: (a), revisited if a merge with no declared-red line reds main the same way again.

**Answered 2026-11-21 by the user:** Let's go with your recommendation.

### Should the post-merge review queue's settled records age out, or cap what the dashboard ships per poll? (asked by perf 2026-12-06)

Measured on the live repo 2026-12-06: `.tumwater/state/post-review.json` holds 514 pending
entries (531 KB), of which 434 are settled records (`fixed` or `rejected`, terminal — the drain
never re-reviews them) with the oldest 24 days old. The queue grows by one entry per merged
commit and nothing ever removes a settled `fixed`/`rejected` one (approvals clear their entry),
and the 1-second `/api/status` poll ships the
whole list: `postReviews` is 176 KB of the 233 KB status payload — 75.6% — and the dashboard's
Pending view rebuilds all 514 rows' HTML on every poll. Both cost grow linearly with the
project's lifetime. Nothing functional needs the full list per poll: the drain and
`tumwater reviews` read the file directly (stat-cached); only the dashboard card and
`tumwater status --json` consumers ride the payload. Per-poll cost today is small (statusPayload
measures ~2.3 ms total), so this is a trajectory question, not an emergency.

Options:

1. **Age out settled records** (recommend): drop `fixed`/`rejected` entries older than some age
   (or keep the newest N) from the file itself, a prune pass per poll or per merge. The card and
   `tumwater reviews` then show only recent history; the drain is unaffected (it re-reviews by
   commit, and settled entries only need to stay long enough to not be re-reviewed — a merge
   settling and its review are minutes apart, not days). Cost: old settled records leave the
   dashboard's view.
2. **Cap only what the payload ships**: keep the file whole, but carry the newest N entries plus
   a total count, and rework the card's head to show "N of total". Cost: the card can no longer
   filter across full history client-side; a small feature change in gui-client-pending.ts.
3. **Leave it**: accept the linear growth; revisit if/when the poll or the card measurably hurts.
   At the current merge rate the payload roughly quadruples within a year.

Recommendation: option 1, pruned at the newest-100-settled threshold, with the rule stated in
docs/invariants.md — it keeps every consumer's current shape, bounds all three costs at once,
and the settled records it removes are months older than any re-review risk.

**Answered 2026-12-07 by the user:** Let's go with option 1 (your recommendation).

### Should the Paseo plugin's client components — the last product surface the test suite never executes — get tests, and at what dependency cost? (asked by the plan role 2026-12-13)

The plugin's client entry and its three components under `paseo-plugin/client/` — `index.client.tsx` (58 lines), `badges.tsx` (54), `cards.tsx` (223) and `team-panel.tsx` (125), 460 lines — draw the timeline cards (including QuestionCard's stateful Answer field), the workspace-row badges and the team panel's controls. The main suite never executes them: they sit outside the `src`/`test` tsconfig include, and no test file imports anything under `paseo-plugin/client/`. What covers them today:

- the plugin's own typecheck (`tsc --noEmit`, `jsx: react-jsx`) via `npm run paseo-plugin:check`, which the CI test job runs on every push,
- the static cross-platform audit (no `document.`, `window.`, `localStorage`, `navigator.`, HTML tags, `className=` or `onClick=` under `client/`) in `scripts/paseo-plugin-check.mjs`, kept in step with `test/paseo-plugin.test.ts`,
- `test/paseo-plugin.test.ts`'s import-boundary, contract and tool-name checks, and the main suite's pins of the data the components render — the `shared/status.ts` row schema against the keys `src/paseo/` emits, the card-map, and the server modules the suite imports,
- the opt-in live check `npm run smoke:paseo`.

The design settled a policy once — `plans/paseo-plugin.md` "Lint and compile scope": "The plugin's logic is glue by P1, so the type check plus the static test is its verification; everything with a decision in it is under `src/paseo/` and tested there" (P1: the plugin "passes that JSON to Paseo's APIs and decides nothing"). What the components themselves decide is thin but real: the card label maps (`queued (#N)`, `in_progress` → `running`, a null verdict → `reviewing…`, MergeCard's 8-char sha), QuestionCard's answer guard and RPC arguments (`{ cwd, question, decision }`, disabled once answered, busy or workspace-less), the badge row lookup (a `cwd` or `toplevel` match; state `none` draws no badge), and the panel's row order with its Modal-confirmed Stop. A wiring regression there passes typecheck and audit and is seen only by someone using the plugin's UI.

- **Option A (recommended):** keep the settled glue policy — no new tests; the answer becomes the recorded decision and the niche stops re-surfacing in plan runs. The data beneath is decided and tested, the audit prevents platform mistakes, and the components have shipped since 2026-12-08.
- **Option B:** extract the components' pure decision logic — the label maps, the badge row lookup, the answer guard — into plain `.ts` modules under `paseo-plugin/` that the main suite imports and tests with node:test (precedent: `test/paseo-plugin.test.ts` already imports `paseo-plugin/server/control.ts`). No new dependency, a small change; the JSX stays typecheck-and-audit only.
- **Option C:** add a render-test toolchain to `paseo-plugin` (a React test renderer or testing-library, plus its preset) and render-test the components. The strongest coverage, but the new dev dependency is the user's call under PRINCIPLES.md — the plugin's dev-dep carve-out (user decision, 2026-12-07) covers the Paseo SDK and the libraries Paseo supplies at runtime, not test tooling — and it is heavy test infrastructure for 460 lines of glue.

Recommendation: A — the design named this trade, and nothing has bitten; take B if cheap regression safety on the label maps and the answer guard is wanted; C only if a render-level regression actually lands a bug.

**Answered 2026-12-14 by the user:** Let's go with Option B.
