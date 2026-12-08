# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### `a failure naming only main's known failures approves without a re-run` failed once under load, then passed on the same tree (flake) (found by the ci role 2026-12-04)
**Needs review 2026-12-06 by director: park as an unreproducible environmental flake, or keep open so the next red run names the cause — recommendation: keep open.** Traced (director, this run): the bugfix handoff's mis-dispatch theory needs a refinement — test/fixtures/fake-npm.sh execs a registered body only when `cmp -s` confirms the discovered manifest is byte-identical to the registered one, so a cksum collision cannot dispatch to a different manifest; a lone `["gate","passed"]` event with an approved decision instead requires the check to have exec'd SOME registered exit-0 body — the fixture root's `build: "exit 0"` or either fixture's `test:rerun: "true"` (test/fixtures/precheck-attr-fixtures.ts registers both) — a cwd/PWD or script-name resolution issue inside the suite-env fake-npm path, not the pre-check logic. The staged diagnostics (script, durationMs, failingTests, warnings, quarantine store) name exactly that on the next red run, but they are not on main until the bugfix run merges; bugfix's 8 suite-env re-runs were green. The user must decide: keep the entry open pending that red run, or close it as an environmental flake the team cannot force.

**Director handoff 2026-12-06** — the test's assertions now carry the attribution state (result decision path, full gate events with script/durationMs/failingTests, warnings, quarantine store), so the next red run names which path produced the lone `passed` event; the test could not be reproduced in 8 suite-env runs (fake-npm registry, as the flaked run used). Request file queued for the director.

Symptom: the first full `npm test` run at tip 32433bbd recorded one failure in `test/review-precheck-flake.test.ts` — `AssertionError` from the test's `assert.deepEqual(gateChecks(root), [["gate", "failed"]])` (`dist/test/review-precheck-flake.test.js:41`): actual `["gate", "passed"]]`, expected `["gate", "failed"]]` — meaning the gate's first failed check was not observed by `reviewAheadOfMain`, so the known-failure short-circuit never fired. The file re-run isolated passed (`node --test dist/test/review-precheck-flake.test.js`, fail 0), and a full `npm test` re-run at the same tip passed (fail 0). No source fix applied; per the flake rule this entry names the test and the flake and nothing else. Same known-failure attribution area as the open 2026-12-03 `review-precheck-watch` flake entry, whose diagnostics snapshot will name the cause if this test reds again.

**Validation gap:** no-repro — did not reproduce deterministically; two green re-runs (isolated and full suite) at the same tip.

### `a repeat nameless failure asks the gate command at main's tip fresh, not its cached green` failed, then passed on the same tree (quarantined by tumwater 2026-12-03)
**Director handoff 2026-12-03** — the test's decision assertion now carries the attribution state (reasons, gate events), so the next red run names which path in `mainTipGateVerdict` answered nothing; the request file is queued for the director.

**Needs review 2026-12-06 by director: the failure's mechanism is traced but its trigger never reproduced, so park-vs-instrument is the user's call.** Traced (director, this run): with main's seeded green bypassed by design and the tip gate script exiting 1, a `rejected` verdict requires `mainTipGateVerdict` (src/baseline/main-red.ts) to return `unavailable` — a skipped tip run (`timeout`/`killed`/`no-npm`/`toolchain`/`install`) or a throwing `_gate-main` checkout — which `namelessFailureResult` (src/review/review-precheck.ts) convicts on the safe default; the sibling entry's recorded-red fallback cannot fire here (no red is recorded at that tip, and one would contradict "not its cached green"). Per the bugfix handoff the test ran 6 times, 6/6 green — and the handoff's diagnostic assertion-message change (naming `state.lastReview?.reasons` and the `build_check` events on the next red run) is NOT on main: `test/review-precheck-green.test.ts`'s `approved` assertion carries no message there. The user must decide: keep the entry open and re-route that diagnostic (a small change to `test/review-precheck-green.test.ts`), so the next red run names the skip path, or close the entry as an unreproducible environmental flake. Director's recommendation: keep open and re-route the diagnostic.

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
a repeat nameless failure asks the gate command at main's tip fresh, not its cached green
~~~~

### the dashboard's permit, check and workspace badge rows render empty icons — `icon("gauge")` has no `ICON_PATHS` key (found by the plan role 2026-12-08)

Symptom: with a team running (a permit snapshot, a check in flight, or a full workspace pool), the
Team view's blue `permitsBadge` / `checksBadge` / `workspacesBadge` rows in the sidebar show their
label text but no icon glyph — an empty `<svg class='i'>`.

Reproduce: serve the dashboard (`tumwater gui`), open the Team view while `maxConcurrent` slots are
in use, and inspect the permits row's icon element — the SVG is empty. The three call sites are
`src/ui/gui/gui-client-team.ts`'s `permitsBadge`, `checksBadge` and `workspacesBadge` row builders,
each `icon("gauge")`.

Suspected cause: `gauge` was never added to `ICON_PATHS` in `src/ui/gui/gui-icons.ts` — the
browser script's `icon(name)` helper (`src/ui/gui/gui-client.ts`, `DOM_JS`) looks the name up in
the embedded `ICONS` map and falls back to `""` for an unknown name, so a missing key renders
silently. The server-side `iconSvg(name)` takes `keyof typeof ICON_PATHS`, so a typo'd name is a
compile error there, but the browser-side lookups live in template-literal JS where TypeScript
checks nothing — the same unchecked-dynamic-lookup gap the module's own header comment describes.
No test covers icon coverage: `grep` of every `icon("…")` literal in `src/ui/gui/*.ts` against
`ICON_PATHS`' keys yields exactly one missing name, `gauge`; the `ALERT_ICONS` values in
`src/ui/gui/gui-client-model.ts` all resolve.

Fix shape: add a `gauge` glyph (a 24×24 stroke-style dial, consistent with the existing set) to
`ICON_PATHS`, and add a drift guard — a test that extracts every `icon("name")` literal from the
browser-script sources (`src/ui/gui/gui-client*.ts`) and asserts each name is an `ICON_PATHS` key,
so the next untyped call-site typo fails a test instead of rendering empty.

**Validation gap:** no automated repro — the empty icon was found by static cross-check of call
sites against `ICON_PATHS` keys, not by a failing test (none exists yet).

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
- 2026-12-06 run (real): fresh build (1dd463f1) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: {"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}, exit 0, 336 tok, $0.00; `status` (feature row + build-check alert + `inbox: 1`), `logs`, `history feature --last` and `doctor --problems` (`ready to run`) agree with docs; no leftover cli.js process and the scratch dir was deleted.
- 2026-12-08 run (real): fresh build (8e0b38ff) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 278 tok, $0.00, 30s; `status` (feature row + build-check info alert + role table), `logs` (`run #1 started` → `no change · 278 tok` → `--once round settled`), `history feature --last` and `doctor --problems` (`ready to run`, 73 ok hidden) agree with docs/cli.md; no leftover process and the scratch dir was deleted and verified gone.
