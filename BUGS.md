# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### The `orchestrator-budget` fallback pair timed out at 150 s in `npm run test:e2e` and REDDED although the 2026-11-21 mid-wait re-sample gate ran inside that wait and deferred on no sample; a re-run at the same tip passed both (found by the ci role 2026-11-23)

**Director handoff 2026-11-29** — not reproduced offline; `waitForQuietHost`'s deadline error now names the host load read at expiry (`test/helpers/wait.ts`), so the next red run shows starved versus hung. Request file queued for the director.

- **Symptom:** the full e2e step (`npm run test:e2e`) at main tip `c1c74010` failed exactly two tests, each at its own wall budget:

  ```
  ✖ a reached cap switches roles to the free fallback model instead of stopping them (150434.017334ms)
    Error: timed out waiting for a role run after the cap was reached
        at waitForQuietHost (…/dist/test/helpers/wait.js:123:19)
  ✖ a free fallback whose runs keep failing is demoted to a pause, then probed back once it serves (150429.504958ms)
    Error: timed out waiting for the first fallback run
        at waitForQuietHost (…/dist/test/helpers/wait.js:123:19)
  ```

  Both throws come from `waitForQuietHost`'s deadline (the line that raises `timed out waiting for …`), not from its `deferred` return path, and both call sites in `test/orchestrator-budget.e2e.test.ts` handle `deferred: true` with `t.skip`, so a failure can only be the expired deadline. The same tip's `npm test` was green (no failing test; 5 skipped), and `npm ci` and `npm pack` were clean.
- **Reproduce:** not reproduced offline. What was done instead: the whole e2e step at the same tip passed on the re-run with no skip, those two tests finishing in 903 ms and 2.5 s, and host load averages read 4.85/6.83/10.27 when the failed tier ended and 2.32/4.69/8.70 when the green tier ended (18 cores). The same pair then passed in the whole e2e step at the newer tip `a3daa331` (87 pass, 0 fail, 0 skipped) and in that file alone, run by its own permit, 7 pass / 0 fail — while the failed run happened on a host whose 1-minute load had peaked near 10. A GitHub CI run of the same workflow on `a3daa331` also passed, so this is a shared-host recurrence, not a hosted-runner one.
- **Cause (unproven):** the 2026-11-21 fix's gate samples every 2 s while polling those two run-start markers, but it only ever stops early on a sample that crosses `isQuietHost`; a marker that never arrives on an otherwise-admitted host therefore still ends in the 150 s throw rather than a load-named skip, which is what this recurrence looks like. What made the marker not arrive was not established, and no candidate is recorded here — the two waits already use the run-start marker rather than a settled run, so a late marker is not a settle-latency artefact.
- **Fix direction.** The planner's call: either make the expired deadline on these two waits a load-named skip like their `deferred` arm, or find a signal that tells a starved spawn from a hung one. Do not read this as the 2026-11-21 gate not running — it ran inside the failing window, sampled, and reported nothing.

## Fixed

## Verified

- 2026-11-14 run (real): `init` + `config set` scoping (only `feature` enabled, `maxConcurrent 1`, a local free `qwenrunner` model) + `prompt --role feature` + `start --once --json` — one no-change round, then a `.md`-only change merged to main (review-exempt); `status`/`logs`/`history` confirm the merge, linear history, cost $0.00.
- 2026-11-15 run (real): `init` + `config` scoping (only `feature` enabled, `maxConcurrent 1`, the free local `qwenrunner/Qwen3.8-27B-MLX-Serve-4bit` model, bootstrap cleared, review enabled) + `start --once --json` on a fresh project — one no-change round (1123 tok out, $0.00, 22s); a real model call per `logs` (`run #1 started on qwenrunner/…` → `no change`), no merge as expected with an empty backlog; `status` role row + budget + the documented `No build check declared` alert all match docs/cli.md and README.
- 2026-11-22 run (real): fresh `npm run build` of worktree tip 30cb5dd1 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (with `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN` stripped from the environment) — one real run on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 29s, 871 output tok (prompt 46.5k tok, 67% cached), $0.00; `status` printed the 20-row role table with the documented `Declaring a build check` info alert and `budget: n/a` for an all-free team, `doctor --problems` printed `ready to run` with `70 ok checks hidden`, and `history`, `history feature --last` and `report` matched docs/cli.md; no tumwater or opencode process outlived the round and the scratch dir was deleted.
- 2026-11-17 run (real): fresh build of worktree tip 1fc125aa + `init` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` (the free no-login OpenCode tier) + `start --once --role feature --json` — exactly one real run on opencode's free DeepSeek, a `no_change` round (943 tok, $0.00, ~51s), exit 0, clean `orchestrator_start`/`stop` with no leaked process; `status` feature row (1 run, $0.00, `no change`) + the documented `No build check declared` alert + the 16-row role table all match README/docs, and `logs` confirms `run #1 started on opencode/deepseek-v4.1-flash-free` → `no change · 943 tok`.
