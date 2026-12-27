# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### Opening a Tumwater agent in Paseo applies the mode Paseo remembered, so it can stop or pause a running team (reported by the user 2026-12-26)

Split 2026-12-27 by the plan role from the parked "mode and reopen" bug. The other half is the next entry, "A closed Tumwater agent cannot be reopened in Paseo". The user asked for both to be fixed together, so fix this one first: the reopen fix lets every reopen send the saved mode again.

**Symptom.** The mode picker is the team's power switch (plans/paseo-acp.md D12), but Paseo treats a mode as an agent setting: it saves the mode and sends it again whenever the session opens. Tumwater obeys it as if the operator had just picked it. Seen 2026-12-26, with Paseo's published plugin adapter (`@getpaseo/plugin` 0.22.4) driving `tumwater acp` in a throwaway repository:

| Session | Saved mode | Team before | Result |
| --- | --- | --- | --- |
| new agent, tumwater 0.22.0 | `stopped` | running | the team is stopped |
| reopened, patched copy (`session/load` enabled) | `stopped` | running | the team is stopped |
| reopened, patched copy | `paused` | running | the team is paused |
| reopened, patched copy | `paused` | stopped | the agent fails to open: "the team is stopped; pick running to start it" |

So: stop the team in Paseo, start it later from the CLI, open the agent again, and the team stops. For new agents, Paseo's source shows the form filling in the last mode used with the provider; that step was read, not seen.

**Fix.** Ignore a re-sent mode in the plugin. Add an ACP transformer next to `createCardTransformer` (paseo-plugin/server/cards.ts) and register it in `transformers` in `buildTumwaterProvider` (paseo-plugin/server/provider.ts). Every re-sent value reaches the transformer's `configure` hook before the session's first `config` call, and a real pick comes after it (order seen with the 0.22.4 adapter). Answer the early ones `"handled"` and send nothing to tumwater; the agent then shows the team's actual mode. Put the early-or-real decision in a pure module under paseo-plugin/shared/, with no SDK or zod imports (as shared/card-map.ts does), so the root suite covers it. "Paseo model picker, part 2/3" needs the same rule for models, so make it take any option, not just the mode.

**Tests.** Root-suite tests drive the shared rule. Opening with a saved `stopped`, `paused` or `running` sends nothing to tumwater, whether the team is running, paused or stopped. A mode pick made after the session's first `config` call is passed on to tumwater. The rule keeps a separate record for each session: one session's first `config` call does not let another session's early re-send through.

### A closed Tumwater agent cannot be reopened in Paseo: tumwater does not advertise `loadSession`, so Paseo refuses with `Provider does not support session.persistence` (reported by the user 2026-12-26)

Split 2026-12-27 by the plan role from the parked "mode and reopen" bug. Fix this after the previous entry, "Opening a Tumwater agent in Paseo applies the mode Paseo remembered": once reopening works, every reopen sends the saved mode again, so this fix alone would let a reopen stop or pause a running team. The open `configId` bug that also blocked reopening is already fixed (BUGS-FIXED.md).

**Symptom.** With the plugin, `paseo agent reload <id>` and `paseo send <id> …` on a closed Tumwater agent both fail with `Provider does not support session.persistence` (seen with Paseo 0.22.4, tumwater 0.22.0, plugin 0.1.2). Paseo's plugin adapter only offers that when the agent advertises `loadSession`, and it reopens with `session/load`. `agentCapabilities()` in src/acp/acp-server-handlers.ts advertises `loadSession: false` and `sessionCapabilities.resume`, which that adapter never uses (v0.18.2 and v0.22.4). docs/paseo.md "Idle cleanup and catching up" promises a reconnect that does not happen.

**Fix.** Advertise `loadSession: true` in `agentCapabilities()`. In `handleRequest`, send `session/load` to the same handler as `session/resume` (`handleSessionResume`). Keep `session/resume` for other clients. A refusal for missing arguments names the method it was sent (`session/load` or `session/resume`). A patched copy that did exactly this, plus the `configId` fix, reopened in Paseo. Update the capability doc comment on `agentCapabilities()` and the "Idle cleanup and catching up" section of docs/paseo.md to describe reopening through `session/load`.

**Tests.** `initialize` advertises `loadSession: true` and still advertises `sessionCapabilities.resume` (test/acp-reattach.test.ts asserts `false` today). `session/load` on a saved session answers like `session/resume`: the same config options and mode, one catch-up message, and no team started. `session/load` with an unknown session id or a missing cwd gets the same refusal `session/resume` gives.

### A bug filed with `tumwater bug` is worked twice: its queued prompt starts a `bugfix` run with no claim while a sibling instance is assigned the same entry, and the self-check then reverts the prompt run's finished work (reported by the user 2026-12-27)

**Symptom.** Doctor's `self-check reverts` row reads "bugfix: 2 consecutive runs reverted by the pre-queue self-check". Both runs did what their prompt asked, on an entry a sibling already held.

**Reproduce.** From .tumwater/log/events.jsonl, 2026-12-26 and 12-27:

- 21:57 to 22:08: seven bugs are filed with `tumwater bug`. Each filing lists the entry and queues a "fix it" prompt for `bugfix`.
- 23:06:19: bugfix-2 is assigned the `set_config_option` entry and bugfix-3 the "Paseo starts a stopped team" entry.
- 00:17:54: bugfix run 2651 takes the queued prompt for the `set_config_option` entry. It is reverted at 00:19:35.
- 00:30:30: bugfix run 2653 takes the queued prompt for the "Paseo starts a stopped team" entry. It finishes the fix (its reply reports 22/22 and 402/402 tests passing), and the self-check has it revert everything at 00:34:29.

At 00:42 five prompts were still queued. Three named bugs already fixed on main, and one named a bug whose fix was waiting to merge.

As a test: two bugfix instances, entry A open and claimed by bugfix-2, and a queued filing prompt for A in bugfix's inbox. Poll, and check that no run starts for that prompt.

**Cause.** `claimGroupAdmission` (src/scheduling/admit.ts) assigns no claim to a run admitted for `inbox`. It only refreshes `heldElsewhere`. The prompt (`bugWakeText`, src/backlog/backlog-write.ts) tells the run to fix the entry, while the run's held-entries note says to leave it alone. When the run follows the prompt, `heldMovedFinding` (src/stage/stage-backlog-checks.ts) reverts it. Nothing drops a filing prompt once its entry is claimed or closed.

**Also.** The doctor row says to "fix the finding the run's filed bug names", but no bug was filed. `routeRevertedFindings` (src/run/run-stage.ts) files one only when the same finding text recurs, and this finding quotes the entry's title, so each entry reads as a new finding.

**Fix direction.** Tie a filing prompt to its entry. If the entry is free when the prompt would start a run, give that run the claim. If a sibling holds it, or it is no longer open, drop the prompt with an event. `planWakeText` queues the same kind of prompt for `feature`, so check that path too. Match the recurring-revert ledger on the kind of finding, not the quoted title.

**Needs review 2026-12-27 by bugfix: too large for one run**

### A `withdrawn` claim release drops a sibling's unrelated pending revision, and doctor's `parallel instances` row asks the operator about a running instance's claim (reported by the user 2026-12-27)

**Split 2026-12-27.** The missing Claim trailer on a queued prompt run's commit is fixed (see "A run started by a queued prompt that staged its own claim" under `## Fixed`). This entry keeps the two parts that remain.

**Symptom.** Doctor's `parallel instances` row says feature's claimed plan "names an entry no longer listed". The plan had merged normally. When the claim was finally released, it took the pending revision of a different plan with it.

**Reproduce.** From .tumwater/log/events.jsonl, 2026-12-27:

- 00:17:54: feature run 3548 starts on a queued prompt.
- 00:21:19: staging records a claim (`origin: staged`) on the ACP `/plan` and `/bug` `--done` plan, which the run finished.
- 00:21:25: the change is queued. No `released … queued` claim event follows. Every other claim whose change was queued that night was released within two seconds.
- 00:25:27: the change merges as 063c184f7. Its message has no `Claim:` line.
- 00:30:13: feature run 3549 starts, also on a queued prompt, and still holds that claim.
- 00:43:04: that run ends and the claim is released as `withdrawn`. The log warns "dropped the rejected change's revision on" the `--done` plan. The dropped revision was cd7b38d0f, whose own trailer names the ACP `/answer` plan. No work was lost this time, because feature-2 had already merged `/answer` as 43e12153b.

As a test: a feature run on a queued prompt moves entry A to Done and its change is queued. Run the next poll with a sibling's pending revision in place, and check that the `withdrawn` release of A leaves that revision alone.

**Cause.** The next prompt is admitted first, and `claimReleaseReason` (src/scheduling/claims.ts) never releases a running instance's claim. Once the run ends, `owesClaimedWork` sees a pending revision and assumes it belongs to the claim, so the release is `withdrawn` and `dropWithdrawnWork` clears the revision. The release is only `withdrawn` because the trailer was missing; with the trailer, the change's own claim is released as `queued` first.

**Possible further effect, from reading the code and not seen in the logs.** `recordStagedClaims` compares the next run's moved entries with the leftover claim, with no check for a user prompt. A next run that correctly moves a different entry would get the "assigned one backlog entry but moved a different one" finding.

**Fix direction.** A `withdrawn` release should drop a revision only when the rejected commit's own `Claim:` trailer names the withdrawn entry. Separately, `staleClaimEntries` (src/scheduling/claim-entries.ts) should not report a running instance's claim as needing the operator, because the scheduler keeps it on purpose and releases it when the run ends.

### With `maxConcurrent` 1, maintenance roles can wait indefinitely behind work runs: the maintenance floor is 0 at that cap, and every auto-restart discards the wait queue. `ci` ran nothing for 22 hours (reported by the user 2026-12-27)

**Symptom.** Doctor reports `ci parity` as "stale and stalled" and `remote CI` as not recorded in over 3 days. Part of that gap is the team being stopped from 2026-12-24 00:33 to 12-26 01:45. After it came back, `ci` was enabled, not paused and due, but could not get a run slot.

**Reproduce.** From .tumwater/log/events.jsonl and events.jsonl.1. The cap was 1 until 2026-12-26 22:01, then 2, then 5 from 12-27 00:16.

- `ci` started no run between 12-26 02:07 and 12-27 00:19.
- Its `provider_wait` events in that time are 45, 253, 256, 248, 259 and 260 minutes. Each ended at an auto-restart, not at a run.
- No maintenance role started a run between 09:55 and 22:01 on 12-26.
- Maintenance runs resumed at 22:01, when the cap went to 2 and the floor became 1.

As a test: a semaphore with capacity 1 and the floor `maintenanceFloorCount(1)` gives, one tier-1 waiter parked, and a new tier-0 waiter arriving before each release. The tier-1 waiter is never granted.

**Cause.** `maintenanceFloorCount` (src/concurrency/semaphore.ts) returns 0 at cap 1, so tier order alone decides, and a tier-0 arrival always goes first. The two-hour age bound was removed on 2026-12-19 because "the floor already bounds a maintenance wait by the next release". That does not hold at cap 1. Putting the bound back would not be enough, because the queue and its park times live in one process and auto-restarts come about every four hours.

**Fix direction.** Give maintenance a bounded share at cap 1, for example the next free slot after a set number of work runs in a row, and make the count or the wait's start survive a restart. Correct the `Waiter` doc comment. The `ci parity` row should also name waiting for a run slot as a possible cause, since "disabled, paused, or unable to record" was wrong here.

**Needs review 2026-12-27 by bugfix: too large for one run.** The fix is two separate changes. (1) A cap-1 fairness rule in src/concurrency/semaphore.ts: `maintenanceFloorCount(1)` returns 0, and a floor of 1 would let back-to-back maintenance waiters starve work, so the bounded-share rule (for example, a work-runs-in-a-row counter) is a design choice for the plan role. (2) Surviving auto-restart: the queue and its park stamps live in one process, so persisting the wait start or the share count means new orchestrator state. The `ci parity` doctor row text is a small third piece. Split along these lines.

### When an agent fast-forwards its worktree to main, tumwater folds main's commits into the run's own commit, so the change carries other roles' edits and the gate rejects it for them (reported by the user 2026-12-27)

**Symptom.** On 2026-12-27 `ci` fixed the red main with a two-file change, and the gate rejected it at 00:33: "LESSONS.md is edited by the ci role". `ci` had not edited LESSONS.md. The steward had, in 3e5f1d509. A second attempt merged at 00:40, so main's fix and the auto-restart that waits on it were held up.

**Reproduce.**

- The resumed `ci` run's worktree was at c0b43296e, 75 commits behind main. The agent ran `git merge --ff-only main`, which brought it to ff1e49d0f.
- 00:27:26: the event log warns "agent made 75 commits during the run; folded into tumwater's commit". All 75 were main's.
- The queued commit 6e8cbe1cc has c0b43296e as its parent and changes 44 files. Against ff1e49d0f it changes two: BUGS.md and test/backlog-stamps.test.ts.
- The self-check raised six findings on that diff. The run's reply puts them down to the worktree mismatch.

The same sequence happened on 2026-12-01: `ci` had 71 commits folded in at 08:12, and 7b8a677cf was rejected at 08:23 for a PRINCIPLES.md edit. That edit was the steward's 3061d59a7.

As a test: a worktree behind main, an agent that fast-forwards to main and then edits one file. The run's commit should have main's tip as its parent and change one file.

**Cause.** `authorRun` (src/runner/runner-run.ts) records HEAD before the agent runs. `foldCommitsSince` (src/git/git.ts) then does `git reset --soft` to that commit, whatever the commits after it are. It does not separate commits the agent made from commits already on main.

**Fix direction.** When HEAD has moved, fold back to the merge base of HEAD and main if that is newer than the recorded base. Commits already on main then stay as history, and only the agent's own work is folded. Count only the agent's commits in the warning. Cover a fast-forward, a real merge commit, and a rebase onto main. The follow-up turns in src/run/run-summary-recovery.ts share this fold.

### Doctor's `provider contention` row blames the current `maxConcurrent` for waits that happened under an older, lower one, so it advises raising a cap that was just raised (reported by the user 2026-12-27)

**Symptom.** On 2026-12-27 at 00:36, 20 minutes after `maxConcurrent` went from 2 to 5, the row read "167 waits for a provider slot in the last 24h, 19259m total, longest 260m (the run cap) — raise maxConcurrent above 5".

**Reproduce.** The `provider_wait` events of the 24 hours before that, split by the cap in force (from the `max_concurrent_changed` events), counted a minute or so later:

| Cap | Waits | Total | Longest |
|---|---|---|---|
| 1 | 126 | 15434 min | 258 min |
| 2 | 19 | 3668 min | 260 min |
| 5 | 24 | 165 min | 16 min |

About 99% of the waiting happened at a cap of 1 or 2. After a raise, the row keeps giving this advice for up to a day.

As a test: a log with long waits, then a `max_concurrent_changed` event that raises the cap, then no waits. The row should not advise raising the new cap.

**Cause.** `providerWaitContention` (src/doctor/doctor-contention-checks.ts) sums every wait in the 24-hour window and prints the live config's cap beside the total.

**Fix direction.** Judge the cap only on waits recorded since it last changed, and say so in the row when that is shorter than the window. The rows that advise raising `maxConcurrentChecks` and `worktreeSlots` sum waits the same way, so check whether they need it too.

### The backlog conflict resolver treats a moved `## ` heading as a deleted entry, so bugs filed just above `## Fixed` land inside it and read as fixed, with no conflict reported (reported by the user 2026-12-27)

**Symptom.** On 2026-12-27 five bugs filed at 00:44:13 were under BUGS.md `## Fixed` at 00:45:01, with no fix and no closing stamp. The team saw them as fixed until 4ad90e874 put them back at 00:48:38. No merge conflict was reported. The post-merge review caught it.

**Reproduce.** Three versions of BUGS.md:

- Base: `## Open` ends with entry A, and `## Fixed` follows with nothing in it.
- Main: five new entries filed after A, just above `## Fixed` (3e11e58df and the four commits before it).
- The change: A is closed by moving the `## Fixed` heading above it (the reviewer fix that merged as 5093df567).

Plain `git merge-file` reports a conflict here. In diff3 form there is one hunk: main's side is the five entries, `## Fixed` and a blank line; the base is `## Fixed` and a blank line; the change's side is empty. Passing that text to `resolveInsertOnlyText` returns a settled file with the five entries under `## Fixed`, the same layout 5093df567 has on main.

**Cause.** `settledLines` (src/merge/merge-backlog-conflicts.ts) has a rule for new entries added above an entry the other side deleted. When one side is empty it calls `entriesAboveBase`, which checks that the added lines open with a `### ` heading and that the base lines follow unchanged. It never checks that the base lines are an entry. Here they are the section heading, which the change moved and did not delete, so the new entries are kept at a spot that is now inside `## Fixed`.

**Reach.** The rule treats both sides alike and applies to every backlog file, so a plan filed just above a `## ` heading that a change moves can land in the wrong section of PLANS.md too. `tumwater land` and the revision rebase use the same resolver.

**Fix direction.** Accept the shape only when the base lines are whole `### ` entries with no `## ` heading among them, reading headings inside a fence as body text. The hunk should then fall through to the entry-by-entry merge, which works by section and should keep the five entries in `## Open` and A in `## Fixed`. Test the case above in both directions, on BUGS.md and PLANS.md, and add the condition to INV-AY1 in docs/invariants.md. As a second guard, the structure check could refuse a change that leaves an entry under `## Fixed` without a closing stamp when main has it under `## Open`.

## Fixed

### main has been red for 77 min on the backlog stamp guard, because the operator's own `tumwater plan` and `tumwater bug` headings carry a stamp the guard does not accept (found by the selfcheck role 2026-12-27) — fixed 2026-12-27 by the ci role

**Symptom.** The failure digest's Fast merge guardrails: "main has had no passing full check for 77 min: red since 1f952543 at 23:08", blamed on 1f952543. Every offender the check names is an operator-filed heading ending `(reported by the user 2026-12-26)`: the PLANS.md ## Planned headings "Paseo model picker, part 1/3", "part 2/3" and "part 3/3" (filed by 64e57f33, 1fceff3b, b1299ff5), and the BUGS.md ## Open headings filed by de7ceb88, 1f952543, ee2e6983, 1f4f89f7, f353e29f, 555fbed8 and b6cf5c76. Each failing line is "every live backlog entry heading carries its section's dated filing stamp".

**Cause (read from the code).** `test/backlog-stamps.test.ts` gates PLANS.md ## Planned on `PLANNED_STAMP_RE` (`(planned YYYY-MM-DD by the <role> role`) and BUGS.md ## Open on `carriesFilingStamp` (found-by, filed-by-tumwater or quarantined-by-tumwater only). `src/backlog/backlog-write.ts` (`operatorStamp`, line 44; `filePlan` and the bug filer, lines 605-618) writes `(reported by the user <date>)` to both sections. So the operator's own write path produces headings the gate rejects, and the gate's remedy line asks for a stamp the writer does not produce. The entries themselves are well formed; the mismatch between writer and gate is the fault.

**Reproduce.** On main's tip, `grep -n '^### ' PLANS.md BUGS.md` shows the headings above. After `node scripts/tsc.mjs`, run the backlog-stamps test file through `scripts/check-permit.mjs` (L3 form, file name). It fails with the seven BUGS.md and three PLANS.md offenders above.

**Fix.** Make the gate accept the operator's `reported by the user <date>` shape in both sections, or make the operator writers emit a shape the gate already reads. Either way, the Paseo entries and every later operator filing must pass, and the gate's `fix:` remedy must name the shape the writers produce. Keep the test that pins the remedy text in step with the change. Do not weaken the check for plan-role and selfcheck stamps.

**Validation gap:** none — the backlog-stamps scan (test/backlog-stamps.test.ts) reproduced it deterministically on main, and the fix in 8adc5fa70 added a test there that the operator's reported-by stamp passes both gates while a dateless one still fails.

## Verified

- 2026-11-14 run (real): `init` + `config set` scoping (only `feature` enabled, `maxConcurrent 1`, a local free `qwenrunner` model) + `prompt --role feature` + `start --once --json` — one no-change round, then a `.md`-only change merged to main (review-exempt); `status`/`logs`/`history` confirm the merge, linear history, cost $0.00.
- 2026-11-15 run (real): `init` + `config` scoping (only `feature` enabled, `maxConcurrent 1`, the free local `qwenrunner/Qwen3.8-27B-MLX-Serve-4bit` model, bootstrap cleared, review enabled) + `start --once --json` on a fresh project — one no-change round (1123 tok out, $0.00, 22s); a real model call per `logs` (`run #1 started on qwenrunner/…` → `no change`), no merge as expected with an empty backlog; `status` role row + budget + the documented `No build check declared` alert all match docs/cli.md and README.
- 2026-11-22 run (real): fresh `npm run build` of worktree tip 30cb5dd1 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (with `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN` stripped from the environment) — one real run on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 29s, 871 output tok (prompt 46.5k tok, 67% cached), $0.00; `status` printed the 20-row role table with the documented `Declaring a build check` info alert and `budget: n/a` for an all-free team, `doctor --problems` printed `ready to run` with `70 ok checks hidden`, and `history`, `history feature --last` and `report` matched docs/cli.md; no tumwater or opencode process outlived the round and the scratch dir was deleted.
- 2026-11-17 run (real): fresh build of worktree tip 1fc125aa + `init` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` (the free no-login OpenCode tier) + `start --once --role feature --json` — exactly one real run on opencode's free DeepSeek, a `no_change` round (943 tok, $0.00, ~51s), exit 0, clean `orchestrator_start`/`stop` with no leaked process; `status` feature row (1 run, $0.00, `no change`) + the documented `No build check declared` alert + the 16-row role table all match README/docs, and `logs` confirms `run #1 started on opencode/deepseek-v4.1-flash-free` → `no change · 943 tok`.
- 2026-11-29 run (real): fresh `npm run build` of worktree tip 6e7fdb44 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real no-change round on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 13s, 536 tok, $0.00; `status` role row, `logs` (`run #1 started` → `no change · 536 tok`), `history feature --last`, `doctor --problems` (`ready to run`) and `report` all agree with README/docs/cli.md; the team's pid exited and the scratch dir was deleted.
- 2026-12-02 run (real): fresh build (b74651b8) + mktemp scratch + git init + init + config unset bootstrap + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `start --once --role feature --json` — one real run: {"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}, exit 0, 528 tok; status table + logs confirm the run; scratch deleted.
- 2026-12-06 run (real): fresh build (1dd463f1) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: {"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}, exit 0, 336 tok, $0.00; `status` (feature row + build-check alert + `inbox: 1`), `logs`, `history feature --last` and `doctor --problems` (`ready to run`) agree with docs; no leftover cli.js process and the scratch dir was deleted.
- 2026-12-08 run (real): fresh build (8e0b38ff) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 278 tok, $0.00, 30s; `status` (feature row + build-check info alert + role table), `logs` (`run #1 started` → `no change · 278 tok` → `--once round settled`), `history feature --last` and `doctor --problems` (`ready to run`, 73 ok hidden) agree with docs/cli.md; no leftover process and the scratch dir was deleted and verified gone.
- 2026-12-12 run (real): fresh build (e7de4052) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 605 tok, $0.00, 23s; `status` (feature row + the documented `Declaring a build check` info alert + `inbox: 1` + `budget: n/a`), `logs` (`run #1 started` → `no change · 605 tok` → `--once round settled`), `history feature --last` and `doctor --problems` (`ready to run`, 74 ok hidden) agree with docs/cli.md; no leftover process and the scratch dir was deleted and verified gone.
- 2026-12-15 run (real): fresh build (5e94d290) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 755 tok, $0.00, 19s; `status` (feature row + the documented `Declaring a build check` info alert + `inbox: 1` + `budget: n/a`), `logs` (`run #1 started` → `no change · 755 tok` → `--once round settled`), `history feature --last` and `doctor --problems` (`ready to run`, 75 ok hidden) agree with docs/cli.md; no leftover process and the scratch dir was deleted and verified gone.
