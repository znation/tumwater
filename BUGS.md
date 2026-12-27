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

### A queued filing prompt starts a `bugfix` or `feature` run for an entry already claimed or closed (reported by the user 2026-12-27)

Split 2026-12-27 by the plan role from the parked "A bug filed with `tumwater bug` is worked twice" bug, which the bugfix role found too large for one run. The other half is "A recurring stage self-check finding is deduped by its quoted entry title, so a revert for each new entry files a new bug". They share no file and can land in either order.

**Symptom.** A bug filed with `tumwater bug` queues a "fix it" prompt for `bugfix` (`bugWakeText`, src/backlog/backlog-write.ts); a plan filed with `tumwater plan` queues one for `feature` (`planWakeText`). Doctor's `self-check reverts` row reads "bugfix: 2 consecutive runs reverted by the pre-queue self-check": both runs did what their prompt asked, on an entry a sibling already held. Seen 2026-12-26 and 12-27:

- 21:57 to 22:08: seven bugs are filed with `tumwater bug`. Each filing lists the entry and queues a "fix it" prompt for `bugfix`.
- 23:06:19: bugfix-2 is assigned the `set_config_option` entry and bugfix-3 the "Paseo starts a stopped team" entry.
- 00:17:54: bugfix run 2651 takes the queued prompt for the `set_config_option` entry; it is reverted at 00:19:35.
- 00:30:30: bugfix run 2653 takes the queued prompt for the "Paseo starts a stopped team" entry; it finishes the fix, and the self-check reverts everything at 00:34:29.

At 00:42 five prompts were still queued: three named bugs already fixed on main, and one named a bug whose fix was waiting to merge.

**Reproduce.** Two bugfix instances, entry A open and claimed by bugfix-2, and a queued filing prompt for A in bugfix's inbox. Poll, and check that no run starts for that prompt.

**Cause.** `claimGroupAdmission` (src/scheduling/admit.ts) assigns no claim to a run admitted for `inbox`; it only refreshes `heldElsewhere`. The prompt (`bugWakeText`, src/backlog/backlog-write.ts) tells the run to fix the entry, while the run's held-entries note says to leave it alone. When the run follows the prompt, `heldMovedFinding` (src/stage/stage-backlog-checks.ts) reverts it. Nothing drops a filing prompt once its entry is claimed or closed.

**Fix direction.** Tie a filing prompt to its entry. If the entry is free when the prompt would start a run, give that run the claim. If a sibling holds it, or it is no longer open, drop the prompt with an event instead of starting a run. `planWakeText` queues the same kind of prompt for `feature`, so check that path too.

**Tests.** Root-suite test over the scheduling poll with two instances: a filing prompt whose entry a sibling holds starts no run and is dropped with an event; a prompt for a free entry gives the run the claim; a prompt for an entry no longer open is dropped. The existing scheduling tests still pass.

### A recurring stage self-check finding is deduped by its quoted entry title, so a revert for each new entry files a new bug (reported by the user 2026-12-27)

Split 2026-12-27 by the plan role from the parked "A bug filed with `tumwater bug` is worked twice" bug, which the bugfix role found too large for one run. This is the revert-ledger half; the other half is "A queued filing prompt starts a `bugfix` or `feature` run for an entry already claimed or closed".

**Symptom.** The doctor row says to "fix the finding the run's filed bug names", but no bug was filed. `routeRevertedFindings` (src/run/run-stage.ts) files a bug only when the same finding text recurs, and the finding that a prompt run worked on a held entry quotes the entry's title (`heldMovedFinding`), so each entry reads as a new finding.

**Cause.** `recordRevertedFindings` (src/run/self-check-reverts.ts) keys each revert on `revertKey(finding)`, which keeps the whole finding text, including the quoted entry title, so reverts across different entries never match.

**Fix direction.** Match the recurring-revert ledger on the kind of finding, not the quoted title, so reverts across different entries count as one recurrence and reuse the filed bug. Keep the quoted title in the bug body, not in the dedupe key.

**Tests.** Two reverts of `heldMovedFinding` findings quoting different entry titles file one bug, and a third reuses it; two different finding kinds do not count as one recurrence.

### With `maxConcurrent` 1, maintenance roles starve behind work runs: the maintenance floor is 0 at that cap (reported by the user 2026-12-27)

Split 2026-12-27 by the plan role from the parked "With `maxConcurrent` 1, maintenance roles can wait indefinitely behind work runs" bug, which the bugfix role found too large for one run. This part is the cap-1 fairness rule. The next part, "A parked maintenance waiter's place is discarded on auto-restart", builds on it and should land after it; "The `ci parity` doctor row does not name waiting for a run slot as a possible stall cause" is independent.

**Symptom.** Doctor reports `ci parity` as "stale and stalled" and `remote CI` as not recorded in over 3 days. Part of that gap is the team being stopped from 2026-12-24 00:33 to 12-26 01:45. After it came back, `ci` was enabled, not paused and due, but could not get a run slot.

**Reproduce.** From .tumwater/log/events.jsonl and events.jsonl.1. The cap was 1 until 2026-12-26 22:01, then 2, then 5 from 12-27 00:16.

- `ci` started no run between 12-26 02:07 and 12-27 00:19.
- Its `provider_wait` events in that time are 45, 253, 256, 248, 259 and 260 minutes.
- No maintenance role started a run between 09:55 and 22:01 on 12-26.
- Maintenance runs resumed at 22:01, when the cap went to 2 and the floor became 1.

As a test: a semaphore with capacity 1 and the floor `maintenanceFloorCount(1)` gives, one tier-1 waiter parked, and a new tier-0 waiter arriving before each release. The tier-1 waiter is never granted.

**Cause.** `maintenanceFloorCount` (src/concurrency/semaphore.ts) returns 0 at cap 1, so tier order alone decides, and a tier-0 arrival always goes first. The two-hour age bound was removed on 2026-12-19 because "the floor already bounds a maintenance wait by the next release"; that does not hold at cap 1.

**Fix direction.** Give maintenance a bounded share at cap 1, for example the next free slot after a set number of work runs in a row, so back-to-back maintenance waiters cannot starve work either. Correct the `Waiter` doc comment in src/concurrency/semaphore.ts, which claims the floor bounds a maintenance wait.

**Tests.** A semaphore test at capacity 1: with one tier-1 waiter parked and a new tier-0 waiter arriving before each release, the tier-1 waiter is granted within the bounded share; back-to-back maintenance waiters do not starve tier-0 work. The existing floor tests pass.

### A parked maintenance waiter's place is discarded on auto-restart (reported by the user 2026-12-27)

Split 2026-12-27 by the plan role from the parked "With `maxConcurrent` 1, maintenance roles can wait indefinitely behind work runs" bug, which the bugfix role found too large for one run. Fix this after "With `maxConcurrent` 1, maintenance roles starve behind work runs", whose share rule this persists across restarts.

**Symptom.** Every `provider_wait` of `ci` from 12-26 02:07 to 12-27 00:19 (45, 253, 256, 248, 259 and 260 minutes) ended at an auto-restart, not at a run. The wait queue and its park stamps live in one process (`Semaphore`, src/concurrency/semaphore.ts), and auto-restarts come about every four hours, so each restart discarded the waiter's place.

**Fix direction.** Make the wait's start or the cap-1 bounded-share count survive an auto-restart (new orchestrator state; `new Semaphore` is constructed in src/orchestrator/orchestrator.ts), so a restart does not reset a maintenance waiter's place.

**Tests.** A parked maintenance waiter (or the share count) recorded before a restart is still honored after it and is granted within the bounded share.

### The `ci parity` doctor row does not name waiting for a run slot as a possible stall cause (reported by the user 2026-12-27)

Split 2026-12-27 by the plan role from the parked "With `maxConcurrent` 1, maintenance roles can wait indefinitely behind work runs" bug, which the bugfix role found too large for one run. Independent of its siblings.

**Symptom.** `checkCiParity` (src/doctor/doctor-activity-checks.ts) warns "so the ci role is disabled, paused, or unable to record" for a stall that was really `ci` waiting for a run slot behind work runs.

**Fix direction.** Add waiting for a run slot as a possible cause in the stalled `ci parity` warn text. Update the pinned wording in test/doctor-checks.test.ts and test/docs-cli-audit-doctor-checks.test.ts (the latter matches the row's full prefix) and any doctor doc naming that cause.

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
