# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### `tumwater acp` rejects every config-option pick from Paseo: `session/set_config_option` reads `optionId`, but ACP clients send `configId` (reported by the user 2026-12-26)

**Symptom.** Picking a value for `feed` or `send to` in Paseo fails with `unknown config option: undefined`. `handleSessionSetConfigOption` (src/acp/acp-server-handlers.ts) reads `args.optionId`. ACP's `session/set_config_option` request names the option in `configId`, and that is what Paseo sends: its plugin ACP shim calls `setSessionConfigOption({ sessionId, configId, value })` (packages/plugin/src/server/acp-internal/connection.ts, read at v0.18.2 and v0.22.4).

**Reproduce.** Over `runningTeamServerRig` (test/helpers/acp-client.ts), open a session on an initialized checkout and send `session/set_config_option` with `{ sessionId, configId: "feed", value: "quiet" }`: it is rejected with `unknown config option: undefined`. The same request with `optionId` is accepted. Reproduced 2026-12-26.

**Why the suite is green.** test/acp-send-to.test.ts, test/acp-feed.test.ts and test/acp-reattach.test.ts all send `optionId`, the handler's own wrong name, so they pin the bug. The expected field name comes from the ACP schema, not from the handler.

**Likely second effect (read from Paseo's source, not seen).** Paseo saves the option values a session reports and sends them again when the agent reopens (`applyInitialConfig` in the same shim file). A rejected request there throws, so reopening a Tumwater agent probably fails too. Cover it: after `session/resume`, a `set_config_option` for each advertised option at its reported value is accepted.

**Fix.** Read `args.configId`. Move the tests to `configId`; no `optionId` alias is needed, because no ACP client sends it. Keep the unknown-option refusal naming the id it was sent.

### Paseo starts a stopped team just by reading Tumwater's model and mode list: `tumwater acp` launches the team on every `session/new`, including Paseo's discovery session (reported by the user 2026-12-26)

**Symptom.** A team the operator stopped starts again without anyone opening a Tumwater agent. To read a provider's models and modes, Paseo starts `tumwater acp`, sends `session/new` for the folder, reads the answer and closes the process. `openTeamSession` (src/acp/acp-session-open.ts) launches the team whenever `readLiveness` says `down`, so that short discovery session starts a real team that outlives it.

**Reproduce (done 2026-12-26: Paseo 0.22.4, tumwater 0.22.0, plugin 0.1.2).** In a git repository with a committed `tumwater.json` and no running team, call the Paseo SDK's `client.providers.refresh({ cwd: <repo>, providers: ["tumwater"] })`. Within about 2 s `.tumwater/` appears and `.tumwater/log/start.log` records `tumwater start --detach`. No agent was created.

**When it happens.** Paseo caches the list and shares it between folders, so an ordinary look at the New Agent form does not trigger it: reading the list and the per-folder snapshot started nothing in the same test. From Paseo's source, it re-reads the list on a manual refresh and on the first read after the `tumwater` executable changes, so after every update. The session is opened in whichever folder asked.

**This gets worse with "Paseo model picker, part 1/3".** That part needs a list per folder, so every stopped project would be started when its list is first read. Fix this bug first.

**Fix.** Keep D4 (plans/paseo-acp.md): opening a Tumwater agent starts the team. A discovery session must not. Two facts to use, read from Paseo's plugin ACP shim at v0.22.4:
- Discovery sends `session/new` with only `cwd` and `mcpServers: []`, then closes the process. It never sends a prompt or a mode change.
- A real open through the plugin carries the `_meta` that the plugin's `sessionOpen` hook adds (`tumwater.cards` today); discovery carries none. A plain ACP provider entry without the plugin sends no `_meta` either way, so `_meta` alone cannot decide there.

Suggested: answer `session/new` without launching, then launch only once the session proves to be real (the plugin's `_meta`, a prompt or mode change, or the process still being connected after a short grace period). Send the greeting and a mode update when the launch settles. The answer to discovery still has to carry the modes and options.

**Tests.** `session/new` without `_meta`, followed by the client closing, never calls `launchTeam`. A real open launches exactly once, both with the plugin's `_meta` and without it. An already running team is attached to as today. The `elsewhere` refusal is unchanged.

### The gate rejects a finished feature change for a stray `_None yet._` beside a plan filed while the change waited: the placeholder repair runs only in the merge lock, after the gate has already judged the rebased tree (reported by the user 2026-12-26)

**Symptom.** On 2026-12-26 all five gate rejections were the same check: "no live backlog section holds the empty-section placeholder beside entries" (test/stray-placeholders.test.ts). None was about the change's code. The same check caused 10 of the 16 rejections on 2026-12-23, and it has recurred on most active days since 2026-12-16. Each rejection costs a revision run and a second wait in the merge queue; the four revision runs finished on 2026-12-26 took 25 minutes of model time.

**Reproduce.** The rejected heads are cd7b38d0f, 0c2dad2b9, 2b4fa161b, 7c98c8d05 and 3d2afb962. For cd7b38d0f: the authored commit 2d3d04ffb took the only `## Planned` entry and left the placeholder, as `backlogMoveGuidance` step d (src/roles/role-guidance.ts) tells it to. The plan role then merged a0ca2146a, which added an entry. The gate's rebase produced cd7b38d0f, whose `## Planned` holds one entry and the placeholder, and the gate rejected it. As a test: queue a change that empties `## Planned` to the placeholder, merge a plan that adds an entry to main, then run the gate on the queued change.

**Cause.** `syncPinToMain` (src/merge/merge-core.ts) rebases the pin onto main before the gate and runs no backlog repair. `runBacklogRepairs` (src/merge/merge-backlog-repairs.ts), whose `dropStrayPlaceholders` pass handles this shape, is called only from `tryMerge` in src/merge/merge-to-main.ts and from `tumwater land`, both after the gate. The staging finding `strayPlaceholderFinding` cannot catch it, because the section really is empty when the change is staged. Since d06deb289 (2026-12-23) a PLANS.md edit always selects this scan at distance 0.

**Fix direction.** Run the backlog repairs after a clean rebase in `syncPinToMain`, before the ref and the request take the synced head, so the gate judges the tree that would merge. Keep the in-lock call: main can move again between the gate and the merge. `repairStrayPlaceholders`, given each of the five rejected heads and its diff against its parent, removes the placeholder from all five. A repair that cannot complete must leave the rebased tree as it was. Test the queued-change case above, and that a placeholder in a section the change did not touch is still left alone.

### A revision run can commit the whole change under a message that describes only the revision, so main's history misnames the feature and the post-merge review rejects it (reported by the user 2026-12-26)

**Symptom.** Two features merged on 2026-12-26 with a placeholder deletion as their subject. c0e771856, "Remove stray `_None yet._` placeholder from PLANS.md `## Planned`", is the ACP `/questions --answered` narrowing: 8 files, 236 insertions. b5b13c0c8, "Delete stale `_None yet._` placeholder beside PLANS.md Planned entries", is the ACP `/reviews` filters: 8 files, 276 insertions. The post-merge review rejected c0e771856 only because the message did not match the diff, and said the code and tests "appear internally coherent". It rejected 5eaea68b1 for a related reason: the subject was right, but the WHY and the Objection 1 line claimed a placeholder deletion that the diff does not show.

**Reproduce.** Read `git show --stat c0e771856` beside its rejected original, `git log -1 2b4fa161b`, whose subject is "Give ACP `/questions --answered` `-n`, `--grep` and `--role` narrowing". As a test: run a revision whose reply has a SUMMARY and WHY about the objection's fix only, and read the commit message.

**Cause.** `buildRevisionNote` (src/prompt/gate-notes.ts) asks the author to "Rewrite the closing block so it describes the WHOLE change as it now stands", but nothing enforces it. The run's own SUMMARY, WHY, RISK and VERIFIED lines become the commit message (src/run/run-stage.ts, src/run/commit-message.ts), and the rejected commit's message is not consulted. The Objection lines add a second mismatch: they describe a change relative to the rejected diff, while the post-merge reviewer sees only the squashed diff against main, where a line the first round added and the revision removed never appears.

**Fix direction.** Do not rely on the author for this. Carry the rejected commit's summary and WHY into the revision's commit, and add the revision's own lines as notes, as `appendSelfCheckNotes` already does for the self-check's follow-up turn (the same defect, fixed 2026-10-21). A revision that really changes the purpose needs a way to say so. Also tell the post-merge reviewer that Objection lines are relative to the rejected diff, so a fix that is absent from the squashed diff is not a false claim. Test that a revision reply describing only its fix still commits under the original subject, and that the Objection lines are kept.

### A change rejected after its author was assigned the next entry loses its claim: the revision runs under the wrong entry and a sibling instance is handed the same work (reported by the user 2026-12-26)

**Symptom.** On 2026-12-26 feature-2 spent 27.5 minutes building the ACP `--top`/`--bottom` forms that feature was already revising, and the duplicate was dropped as withdrawn. The same thing happened on 2026-12-23 with the ACP `/questions --answered` view: feature's change was rejected at 21:19:38, feature-2 was assigned that entry at 21:19:40, and feature's own revision was the one dropped, at 21:55:48.

**Reproduce.** From .tumwater/log/events.jsonl.1 (rotated 2026-12-26 22:01), 2026-12-26:

- 08:33:10 feature queues the `--top`/`--bottom` change and its claim is released as queued.
- 08:39:56 feature is assigned the next entry, `--edit`.
- 09:33:25 the gate rejects the queued change, and feature starts the revision while its claim still names `--edit`.
- 09:33:26 feature-2 is assigned `--top`/`--bottom`.
- 09:40:39 feature's self-check reports "this run is assigned one backlog entry but moved a different one". The merged commit 5eaea68b1 carries `--edit` in its Claim trailer, and at 09:40:41 the `--edit` claim is released as queued although no change for it exists.
- 11:20:55 feature-2's finished change is dropped as withdrawn.

As a test: two instances, one with a queued change for entry A and a claim on entry B; reject A, poll, and check that no sibling is assigned A.

**Cause.** While the change is queued, `collectClaimGroups` (src/scheduling/scope.ts) holds its entry through `queuedMergeClaims`. The rejection deletes the merge ref, so that hold ends. `recordRejectedChange` (src/merge/merge-core.ts) sets `state.revision` but does not touch `state.claim`, which now names a different entry. `heldKeys` (src/scheduling/claims.ts) reads only `state.claim`. The group hold in `releaseClaims` does not help, because it covers only a busy runner with no claim at all.

**Possible further effect, from reading the code and not seen in the logs.** `recordRejectedChange` passes `state.claim` to `holdEntryAfterExhaustion`, so a revision chain that runs out in this state would put the hold on the wrong plan.

**Fix direction.** When a rejection starts a revision, set the runner's claim back to the entry the rejected change moved, which the queued change's own claim record names. Release the newer claim, which has no work behind it yet, so a sibling can take it. If a run on the newer entry is already in flight when the rejection arrives, keep that claim and hold the rejected entry through the pending revision instead. Test both cases, and that the revision raises no `assignedMovedFinding`.

### A post-merge fix whose content main already holds is counted as a failed merge: the log says it "could not merge (changed); the pin stays for the next poll", but the pin is gone and `tumwater reviews` says the fix merged (reported by the user 2026-12-26)

**Symptom.** Two cases: the fix of fb479ce6 (2026-12-23 21:12) and the fix of ebe3f486 (2026-12-26 02:09). Each logged the warning above. Both entries in .tumwater/state/post-review.json now carry a counted failure with `lastFailure: "fix did not merge: changed"`, and a `fixed` sha that is not on main (756c7e217 and 43f0ff41e). `postReviewStatusLabel` prints such an entry as "fixed — the repair … already merged on main". No work was found lost: 43f0ff41e's BUGS.md edit is identical to 9dcf3f39c, which had already merged, and for fb479ce6 the bugfix role had merged its own fix of the same defect (688cec083) seven minutes earlier.

**Reproduce.** Pin a reviewer's fix at its review-fix ref, merge a commit with the same diff to main, then let the merge drain take the pin.

**Cause.** The rebase drops the fix as already applied, so the head equals main's tip and the fast-forward moves nothing. `tryMerge` (src/merge/merge-to-main.ts) then returns "changed" but deliberately logs no `merged` event, which leaves `mergedCommit` undefined. `settleReviewFixOutcome` (src/merge/merge-drain.ts) treats "changed" without a `mergedCommit` as a plain failed merge: it counts a failure, warns, and keeps the entry's `fixed` sha. But `mergeApprovedChangeIn` (src/merge/merge-core.ts) has already deleted the pin's ref, as it does for every "changed" result, so no later poll can retry it.

**Fix direction.** Give "changed" with no `mergedCommit` its own arm in `settleReviewFixOutcome`: settle the entry as repaired by what main already holds, count no failure, log no "could not merge" warning, and do not record or print the unmerged sha as merged. There is no new commit, so queue no review of the fix. Test that the entry settles with no failure and no warning, and that an ordinary failed fix merge still counts one.

### Opening a Tumwater agent in Paseo applies the mode Paseo remembered, so it can stop or pause a running team; a closed agent cannot be reopened at all, which hides most of this today (reported by the user 2026-12-26)

**Symptom 1: a remembered mode changes the team.** The mode picker is the team's power switch (plans/paseo-acp.md D12), but Paseo treats a mode as an agent setting: it saves the mode and sends it again whenever the session opens. Tumwater obeys it as if the operator had just picked it. Seen 2026-12-26, with Paseo's published plugin adapter (`@getpaseo/plugin` 0.22.4) driving `tumwater acp` in a throwaway repository:

| Session | Saved mode | Team before | Result |
| --- | --- | --- | --- |
| new agent, tumwater 0.22.0 | `stopped` | running | the team is stopped |
| reopened, patched copy (below) | `stopped` | running | the team is stopped |
| reopened, patched copy | `paused` | running | the team is paused |
| reopened, patched copy | `paused` | stopped | the agent fails to open: "the team is stopped; pick running to start it" |

So: stop the team in Paseo, start it later from the CLI, open the agent again, and the team stops. For new agents, Paseo's source shows the form filling in the last mode used with the provider; that step was read, not seen.

**Symptom 2: a closed agent cannot be reopened.** With the plugin, `paseo agent reload <id>` and `paseo send <id> …` on a closed Tumwater agent both fail with `Provider does not support session.persistence` (seen with Paseo 0.22.4, tumwater 0.22.0, plugin 0.1.2). Paseo's plugin adapter only offers that when the agent advertises `loadSession`, and it reopens with `session/load`. `agentCapabilities()` in src/acp/acp-server-handlers.ts advertises `loadSession: false` and `sessionCapabilities.resume`, which that adapter never uses (v0.18.2 and v0.22.4). docs/paseo.md "Idle cleanup and catching up" promises a reconnect that does not happen.

**Fix both together.** Fixing symptom 2 alone exposes every row of the table.
1. Advertise `loadSession: true` and serve `session/load` through the `session/resume` handler; keep `session/resume` for other clients. The patched copy did exactly this, plus the `configId` fix, and reopening worked. Check that the catch-up message still shows once and that Paseo keeps the earlier timeline.
2. Reopening also needs the open `configId` bug fixed: without it the reopen fails with `unknown config option: undefined`, because Paseo re-sends `feed` and `send to` first (seen).
3. Ignore a re-sent mode. In the plugin, an ACP transformer can tell the two apart: every re-sent value reaches `configure` before the session's first `config` call, and a real pick comes after it (order seen with the 0.22.4 adapter). Answer the early ones `"handled"` and send nothing to tumwater; the agent then shows the team's actual mode. "Paseo model picker, part 2/3" needs the same rule for models, so build it once and share it.

**Tests.** Opening or reopening with a saved `stopped`, `paused` or `running` leaves the team as it was, whether running, paused or stopped, and the reported mode is the team's own. A pick made after the open still works. `session/load` answers like `session/resume`. The early-or-real rule lives under paseo-plugin/shared/ so the root suite covers it.

## Fixed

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
