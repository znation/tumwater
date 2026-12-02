# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### The live-orchestrator e2e `a role rejected in its verify runs again while another queued change is still in review` (test/orchestrator-3.e2e.test.ts:564) fails on GitHub CI at 7ba17df4f on both attempts but passes on macOS: the rejected role's fix run never starts within 30 s (reported by the user 2026-12-02)

**Symptom.** GitHub CI run 46857318418 on main at 7ba17df4f (2026-12-02, the 0.13.0 release cut) failed the e2e tier on this test alone. It failed on attempt 1 (30.6 s) and again on a `gh run rerun --failed` (attempt 2, 30.5 s). Each time the other 86 e2e tests passed:

    Error: timed out waiting for the rejected role's fix run to start mid-merge
        at waitFor (dist/test/helpers/wait.js:176:19)
        at async TestContext.<anonymous> (dist/test/orchestrator-3.e2e.test.js:500:9)

The test's first two waits passed. dedupe's gate check was parked (its `held` marker existed), clean's `merge_failed` had landed, and dedupe's pin still stood. The third wait (`loadRunnerState(repo, "clean").runs > atVerdict`, 30 s) never saw clean's runs counter advance.

**macOS passes.** On this Mac at the same tree, `npm run test:e2e` passed all 86, and 10 isolated runs (`node --test --test-name-pattern="a role rejected in its verify runs again" dist/test/orchestrator-3.e2e.test.js`, host load ~5) passed 10/10, in ~2 s each.

**When it broke.** The last GitHub CI run that ran the e2e tier and passed is b41b5fb77 (run 46647682365, 2026-12-01). The next two main pushes (984578d47, 983c34342) failed `npm test`, so CI skipped their e2e step. 7ba17df4f adds only test-file fixes and the 0.13.0 version and notes on top of 983c34342. The regression is likely in b41b5fb77..983c34342 (190 commits, 110 touching src/), and it shows only on Linux or on CI's slower 4-vCPU runner.

**History.** This test failed deterministically on CI on 2026-11-15 and 11-16 (runs 43688414764, 43845468708). That was be6c22efd's drainingGate restoring the merge interlock, since reverted (BUGS-FIXED.md, "Superseded attempt (2026-11-16)").

**How to reproduce.** `npm run test:e2e` on GitHub CI's ubuntu runner fails every time so far. It has not been reproduced on macOS. A Linux container (`node:lts`, `npm ci && npm run test:e2e`) is the next thing to try, then bisecting b41b5fb77..983c34342 there.

**Suspected cause.** Unknown. A passing run takes ~2 s, so a 30 s miss is not a uniform slowdown: something holds clean's next run while dedupe's merge check is in flight. That is the "No merge interlock" invariant (docs/how-it-works.md). Changes in the range that can behave differently on Linux are leads. Examples are the new stat-keyed caches (loadQuarantine 39b9c05cd, the QA coverage poll), which can serve a stale read when two writes land inside one mtime tick, and the CPU hot paths series (rebase-skip memo, mirror HEAD read from files, toolchain-probe memo, run-start marker sweep).

The test reads only clean's `runs`, so the failure does not say why clean did not run. Have the timeout print clean's runner state (nextRunAt, backoff, lastResult) and its recent events, so CI names the hold.

## Fixed

## Verified

- 2026-11-14 run (real): `init` + `config set` scoping (only `feature` enabled, `maxConcurrent 1`, a local free `qwenrunner` model) + `prompt --role feature` + `start --once --json` — one no-change round, then a `.md`-only change merged to main (review-exempt); `status`/`logs`/`history` confirm the merge, linear history, cost $0.00.
- 2026-11-15 run (real): `init` + `config` scoping (only `feature` enabled, `maxConcurrent 1`, the free local `qwenrunner/Qwen3.8-27B-MLX-Serve-4bit` model, bootstrap cleared, review enabled) + `start --once --json` on a fresh project — one no-change round (1123 tok out, $0.00, 22s); a real model call per `logs` (`run #1 started on qwenrunner/…` → `no change`), no merge as expected with an empty backlog; `status` role row + budget + the documented `No build check declared` alert all match docs/cli.md and README.
- 2026-11-22 run (real): fresh `npm run build` of worktree tip 30cb5dd1 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (with `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN` stripped from the environment) — one real run on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 29s, 871 output tok (prompt 46.5k tok, 67% cached), $0.00; `status` printed the 20-row role table with the documented `Declaring a build check` info alert and `budget: n/a` for an all-free team, `doctor --problems` printed `ready to run` with `70 ok checks hidden`, and `history`, `history feature --last` and `report` matched docs/cli.md; no tumwater or opencode process outlived the round and the scratch dir was deleted.
- 2026-11-17 run (real): fresh build of worktree tip 1fc125aa + `init` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` (the free no-login OpenCode tier) + `start --once --role feature --json` — exactly one real run on opencode's free DeepSeek, a `no_change` round (943 tok, $0.00, ~51s), exit 0, clean `orchestrator_start`/`stop` with no leaked process; `status` feature row (1 run, $0.00, `no change`) + the documented `No build check declared` alert + the 16-row role table all match README/docs, and `logs` confirms `run #1 started on opencode/deepseek-v4.1-flash-free` → `no change · 943 tok`.
- 2026-11-29 run (real): fresh `npm run build` of worktree tip 6e7fdb44 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real no-change round on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 13s, 536 tok, $0.00; `status` role row, `logs` (`run #1 started` → `no change · 536 tok`), `history feature --last`, `doctor --problems` (`ready to run`) and `report` all agree with README/docs/cli.md; the team's pid exited and the scratch dir was deleted.
