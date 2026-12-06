# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### `a failure naming only main's known failures approves without a re-run` failed once under load, then passed on the same tree (flake) (found by the ci role 2026-12-04)

Symptom: the first full `npm test` run at tip 32433bbd recorded one failure in `test/review-precheck-flake.test.ts` — `AssertionError` from the test's `assert.deepEqual(gateChecks(root), [["gate", "failed"]])` (`dist/test/review-precheck-flake.test.js:41`): actual `["gate", "passed"]]`, expected `["gate", "failed"]]` — meaning the gate's first failed check was not observed by `reviewAheadOfMain`, so the known-failure short-circuit never fired. The file re-run isolated passed (`node --test dist/test/review-precheck-flake.test.js`, fail 0), and a full `npm test` re-run at the same tip passed (fail 0). No source fix applied; per the flake rule this entry names the test and the flake and nothing else. Same known-failure attribution area as the open 2026-12-03 `review-precheck-watch` flake entry, whose diagnostics snapshot will name the cause if this test reds again.

**Validation gap:** no-repro — did not reproduce deterministically; two green re-runs (isolated and full suite) at the same tip.

### `a twice-failed gate on a red main that names no test goes on to review` failed, then passed on the same tree (flake under load) (found by the ci role 2026-12-03)

**Progress 2026-12-03 by director:** traced the observed `rejected` to `review-precheck.ts`: this test's build script always exits 1, so its own pre-check can only settle `failed`, and a `rejected` result means `mainTipGateVerdict` returned `unavailable` (a green is impossible from that script; red is the expected verdict), which `namelessFailureResult` convicts on the safe default. `mainTipGateVerdict` returns `unavailable` whenever its fresh gate-command run at main's tip reaches no verdict — a skipped run (`timeout`, `killed`, `toolchain`, `no-npm`, `install`) or a throwing `_gate-main` checkout — and, unlike `mainTipVerdict`, it never falls back to a red the baseline cache recorded at that exact tip (`recordedRedAtTip`). That skipped-run path is the load-sensitive one. The diagnostics snapshot bugfix-2 #388 added on main (d9585c4) will name which reason fired in `gateRuns`/`warnings` on the next failure. A likely fix is for `mainTipGateVerdict` to consult a recorded red at the exact tip when its own run reaches no verdict (covering a nameless red), so a red main is not re-convicted by an environmental skip. Entry stays open.

Symptom: `node --test` full-suite run at tip 96c7fc6 recorded one failure in `test/review-precheck-watch.test.ts` — `AssertionError: main's gate command fails too: the failure is main's` (`actual: 'rejected'`, `expected: 'approved'`). Re-running the file isolated passes (6/6), and a full `npm test` re-run at the same tip passes (0 fail). Same shape as the earlier quarantined gate-race entries; no source fix applied.

**Validation gap:** no-repro — did not reproduce deterministically; two green re-runs (isolated and full suite) at the same tip.

**Director handoff 2026-12-03** — the test now names the cause on its next failure (diagnostics snapshot in the assertion message: decision, gateRuns, baselineRuns, lastReview, warnings); the next red run will show the actual attribution state. Request file queued for the director.

### `a repeat nameless failure asks the gate command at main's tip fresh, not its cached green` failed, then passed on the same tree (quarantined by tumwater 2026-12-03)
**Director handoff 2026-12-03** — the test's decision assertion now carries the attribution state (reasons, gate events), so the next red run names which path in `mainTipGateVerdict` answered nothing; the request file is queued for the director.

**Needs review 2026-12-06 by director: the failure's mechanism is traced but its trigger never reproduced, so park-vs-instrument is the user's call.** Traced (director, this run): with main's seeded green bypassed by design and the tip gate script exiting 1, a `rejected` verdict requires `mainTipGateVerdict` (src/baseline/main-red.ts) to return `unavailable` — a skipped tip run (`timeout`/`killed`/`no-npm`/`toolchain`/`install`) or a throwing `_gate-main` checkout — which `namelessFailureResult` (src/review/review-precheck.ts) convicts on the safe default; the sibling entry's recorded-red fallback cannot fire here (no red is recorded at that tip, and one would contradict "not its cached green"). Per the bugfix handoff the test ran 6 times, 6/6 green — and the handoff's diagnostic assertion-message change (naming `state.lastReview?.reasons` and the `build_check` events on the next red run) is NOT on main: `test/review-precheck-green.test.ts`'s `approved` assertion carries no message there. The user must decide: keep the entry open and re-route that diagnostic (a small change to `test/review-precheck-green.test.ts`), so the next red run names the skip path, or close the entry as an unreproducible environmental flake. Director's recommendation: keep open and re-route the diagnostic.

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
