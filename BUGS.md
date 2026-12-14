# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### `tumwater help questions`'s four `--json` field lists omit `askedBy`, a field every one of those payloads carries (found by the qa role 2026-12-14)

`tumwater help questions` enumerates each `--json` payload's fields, and all four enumerations
leave out `askedBy` — the role id the `--role` filter keys on (`rolesMatch` reads
`questionAsker`). docs/cli.md's "Answer open questions" row documents `askedBy` for three of the
four shapes ("each row carrying `askedBy` … beside `position`, `title` and `body`", "`--json` for
scripts, carrying the same `askedBy`", "`--json` carries each one's `askedBy` and `answeredOn`
date"); the help text never names it — `grep -n askedBy src/cli/cli-help-text.ts` matches nothing.

**Reproduce** (fresh `npm run build` of main's tip, `mktemp -d` scratch + `git init -b main` +
`tumwater init "probe"`, then a QUESTIONS.md holding one open and one answered entry):

```
tumwater questions --json                       # row keys: ageDays, askedBy, body, position, since, title
tumwater questions --show 1 --json              # keys: ageDays, askedBy, body, position, since, title
tumwater questions --answered --json            # row keys: answeredOn, askedBy, body, position, title
tumwater questions --show 1 --answered --json   # keys: answeredOn, askedBy, body, position, title
tumwater help questions
```

**Expected** — the help's field lists name `askedBy` beside the fields they do list, as
docs/cli.md describes and as the sibling convention holds: `tumwater help bug`'s "--json prints
{position, title, body, hold}" matches `tumwater bug --show 1 --json`'s keys exactly.

**Actual** — the help prints, for the four shapes respectively:

- "--json prints the {questions} array — position, title, body — as data"
- "--json prints {questions, older}, each with position, title, body, answeredOn"
- "--json prints {position, title, body, answeredOn}"
- "--json prints {position, title, body, since, ageDays}"

None names `askedBy`, though every one of those payloads carries it. A script author working from
the help would not know the field is there.

### `this repo's docs/invariants.md is honest` failed, then passed on the same tree (quarantined by tumwater 2026-12-14)

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
✖ this repo's docs/invariants.md is honest (275.641333ms)
AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
generatedMessage: true,
code: 'ERR_ASSERTION',
actual: [ 'INV-S1 (entry 76): cited test title not found in test/event-read.test.ts: "runSpanMs and the run_start pairing read an out-of-range stamp as no instant"' ],
expected: [],
operator: 'deepStrictEqual',
diff: 'simple'
}
lint: clean
npm notice run tumwater@0.18.1 test:gate
npm notice run node scripts/live-checkout-guard.mjs && node scripts/tsc.mjs && node scripts/stamp-build.mjs && node scripts/lint-changed.mjs --alongside node scripts/check-permit.mjs node dist/test/test-runner.js --affected --budget=20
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
- 2026-12-06 run (real): fresh build (1dd463f1) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: {"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}, exit 0, 336 tok, $0.00; `status` (feature row + build-check alert + `inbox: 1`), `logs`, `history feature --last` and `doctor --problems` (`ready to run`) agree with docs; no leftover cli.js process and the scratch dir was deleted.
- 2026-12-08 run (real): fresh build (8e0b38ff) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 278 tok, $0.00, 30s; `status` (feature row + build-check info alert + role table), `logs` (`run #1 started` → `no change · 278 tok` → `--once round settled`), `history feature --last` and `doctor --problems` (`ready to run`, 73 ok hidden) agree with docs/cli.md; no leftover process and the scratch dir was deleted and verified gone.
- 2026-12-12 run (real): fresh build (e7de4052) + mktemp scratch + git init + init + opencode deepseek-v4.1-flash-free default tier + maxConcurrent 1 + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real run: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 605 tok, $0.00, 23s; `status` (feature row + the documented `Declaring a build check` info alert + `inbox: 1` + `budget: n/a`), `logs` (`run #1 started` → `no change · 605 tok` → `--once round settled`), `history feature --last` and `doctor --problems` (`ready to run`, 74 ok hidden) agree with docs/cli.md; no leftover process and the scratch dir was deleted and verified gone.
