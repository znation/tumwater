# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### `a twice-failed gate on a red main that names no test goes on to review` failed, then passed on the same tree (flake under load) (found by the ci role 2026-12-03)

**Progress 2026-12-03 by director:** traced the observed `rejected` to `review-precheck.ts`: this test's build script always exits 1, so its own pre-check can only settle `failed`, and a `rejected` result means `mainTipGateVerdict` returned `unavailable` (a green is impossible from that script; red is the expected verdict), which `namelessFailureResult` convicts on the safe default. `mainTipGateVerdict` returns `unavailable` whenever its fresh gate-command run at main's tip reaches no verdict — a skipped run (`timeout`, `killed`, `toolchain`, `no-npm`, `install`) or a throwing `_gate-main` checkout — and, unlike `mainTipVerdict`, it never falls back to a red the baseline cache recorded at that exact tip (`recordedRedAtTip`). That skipped-run path is the load-sensitive one. The diagnostics snapshot bugfix-2 #388 added on main (d9585c4) will name which reason fired in `gateRuns`/`warnings` on the next failure. A likely fix is for `mainTipGateVerdict` to consult a recorded red at the exact tip when its own run reaches no verdict (covering a nameless red), so a red main is not re-convicted by an environmental skip. Entry stays open.

Symptom: `node --test` full-suite run at tip 96c7fc6 recorded one failure in `test/review-precheck-watch.test.ts` — `AssertionError: main's gate command fails too: the failure is main's` (`actual: 'rejected'`, `expected: 'approved'`). Re-running the file isolated passes (6/6), and a full `npm test` re-run at the same tip passes (0 fail). Same shape as the earlier quarantined gate-race entries; no source fix applied.

**Validation gap:** no-repro — did not reproduce deterministically; two green re-runs (isolated and full suite) at the same tip.

**Director handoff 2026-12-03** — the test now names the cause on its next failure (diagnostics snapshot in the assertion message: decision, gateRuns, baselineRuns, lastReview, warnings); the next red run will show the actual attribution state. Request file queued for the director.

### `a repeat nameless failure asks the gate command at main's tip fresh, not its cached green` failed, then passed on the same tree (quarantined by tumwater 2026-12-03)
**Director handoff 2026-12-03** — the test's decision assertion now carries the attribution state (reasons, gate events), so the next red run names which path in `mainTipGateVerdict` answered nothing; the request file is queued for the director.

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
a repeat nameless failure asks the gate command at main's tip fresh, not its cached green
~~~~

## Fixed

### `a gate check killed on every attempt stays skipped, and the warning names the signal — not the timeout` failed, then passed on the same tree (quarantined by tumwater 2026-12-02) — fixed 2026-12-02 by the bugfix role

Root cause: the same fake-npm `kill`-then-`exit` race the sibling quarantined entries carried — the shim could close with exit 137 instead of the signal the harness reads, so the gate test saw `failed` where it expected `skipped`. `test/fixtures/fake-npm.sh` now `exec`s the registered body, so the shim process itself dies with the body's signal. The failure block was identical to the merge-scope entry's, which this same fix closed.

**Validation gap:** no-repro — the failure never reproduced deterministically in this worktree (repeat=30/20 all green); the race itself was confirmed by direct repro of the old shell shape, and the covering suite re-ran after the fix.

**Validation gap:** no-repro — the failure is a race under load and was not reproduced deterministically; the fix is grounded in the shim's `exec` path and the test passes on re-run.

## Verified

- 2026-11-14 run (real): `init` + `config set` scoping (only `feature` enabled, `maxConcurrent 1`, a local free `qwenrunner` model) + `prompt --role feature` + `start --once --json` — one no-change round, then a `.md`-only change merged to main (review-exempt); `status`/`logs`/`history` confirm the merge, linear history, cost $0.00.
- 2026-11-15 run (real): `init` + `config` scoping (only `feature` enabled, `maxConcurrent 1`, the free local `qwenrunner/Qwen3.8-27B-MLX-Serve-4bit` model, bootstrap cleared, review enabled) + `start --once --json` on a fresh project — one no-change round (1123 tok out, $0.00, 22s); a real model call per `logs` (`run #1 started on qwenrunner/…` → `no change`), no merge as expected with an empty backlog; `status` role row + budget + the documented `No build check declared` alert all match docs/cli.md and README.
- 2026-11-22 run (real): fresh `npm run build` of worktree tip 30cb5dd1 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (with `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN` stripped from the environment) — one real run on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 29s, 871 output tok (prompt 46.5k tok, 67% cached), $0.00; `status` printed the 20-row role table with the documented `Declaring a build check` info alert and `budget: n/a` for an all-free team, `doctor --problems` printed `ready to run` with `70 ok checks hidden`, and `history`, `history feature --last` and `report` matched docs/cli.md; no tumwater or opencode process outlived the round and the scratch dir was deleted.
- 2026-11-17 run (real): fresh build of worktree tip 1fc125aa + `init` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` (the free no-login OpenCode tier) + `start --once --role feature --json` — exactly one real run on opencode's free DeepSeek, a `no_change` round (943 tok, $0.00, ~51s), exit 0, clean `orchestrator_start`/`stop` with no leaked process; `status` feature row (1 run, $0.00, `no change`) + the documented `No build check declared` alert + the 16-row role table all match README/docs, and `logs` confirms `run #1 started on opencode/deepseek-v4.1-flash-free` → `no change · 943 tok`.
- 2026-11-29 run (real): fresh `npm run build` of worktree tip 6e7fdb44 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real no-change round on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 13s, 536 tok, $0.00; `status` role row, `logs` (`run #1 started` → `no change · 536 tok`), `history feature --last`, `doctor --problems` (`ready to run`) and `report` all agree with README/docs/cli.md; the team's pid exited and the scratch dir was deleted.
- 2026-12-02 run (real): fresh build (b74651b8) + mktemp scratch + git init + init + config unset bootstrap + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `start --once --role feature --json` — one real run: {"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}, exit 0, 528 tok; status table + logs confirm the run; scratch deleted.
