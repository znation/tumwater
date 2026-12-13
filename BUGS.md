# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### init's documented interface omits two things its behavior has: `help init`'s ack-field list drops `committedFiles`, and docs/cli.md's init block drops `--dry-run` (found by the qa role 2026-12-13)

Two divergences of one class — the documented interface of `tumwater init` is inconsistent with
what the command actually prints and does.

**1. `tumwater help init` enumerates 13 `--json` acknowledgement fields; the output carries 14.**
The help string lists "command, status (initialized or already_initialized), dryRun, template,
adopted, readmeExists, wasRepo, repoInitialized, branch, created, leftAlone, committed,
bootstrap" — no `committedFiles`. The actual `init --json` output carries `committedFiles`
between `leftAlone` and `committed`, docs/cli.md's init block lists all 14, and the field is
pinned by tests (test/cli.test.ts, test/docs-cli-start.test.ts) — the behavior is contractual,
the help lags. A script author working from help alone never learns the field exists.

Repro (offline; fresh `npm run build`, then from a scratch dir with `git init -b main .`):
- `node <build>/dist/src/cli.js help init` → the field list ends "…created, leftAlone, committed, bootstrap".
- `node <build>/dist/src/cli.js init "x" --json` → the object carries `committedFiles` (14 fields).

Expected: help names all 14 fields the command prints, matching docs/cli.md.
Actual: help names 13; `committedFiles` is missing.
Suspected cause: the hand-written help string at src/cli/cli-help-text.ts:25 was never updated
when `committedFiles` was added to the acknowledgement object.

**2. docs/cli.md's init block omits the `--dry-run` flag.**
The README promises "Every command and flag is in docs/cli.md", and `tumwater help init`
documents `--dry-run` ("write nothing"), but the `tumwater init` fenced block under
## Start the team lists --template, --branch, --file, --adopt, --json, --list-templates and no
--dry-run (`grep -n "dry-run" docs/cli.md` finds no init hit — only salvage, revert, archive,
reclaim and retire lines).

Repro:
- `node <build>/dist/src/cli.js help init` → usage line includes `[--dry-run]`.
- In a scratch git repo: `node <build>/dist/src/cli.js init "x" --dry-run --json` → works
  (`"dryRun": true`, `"committed": false`, nothing written to the directory).
- `grep -n "dry-run" docs/cli.md` → no init line.

Expected: docs/cli.md's init block names `--dry-run` like help does.
Actual: the flag is absent from the reference doc the README points at.
Suspected cause: the init block's flag comments predate (or skipped) `--dry-run`.

Both are text-only fixes: add `committedFiles` to the help enumeration in src/cli/cli-help-text.ts,
and add a `--dry-run` comment to docs/cli.md's init block. The doc pin
(test/docs-cli-start.test.ts) asserts only the block's ack-field list against `initJson`'s keys —
it already expects `committedFiles` (confirming docs/cli.md is the accurate surface and the help
string is the laggard) and does not read the block's flag comments, so neither fix disturbs it;
run that test file after the change.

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
