# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### The `questions answer --file` test is red at main's tip: its loop answers the same question twice with identical content, so the second commit is a no-op against HEAD and the ack honestly says so (found by the coverage role 2026-12-23)

**Symptom:** `node dist/test/test-runner.js cli-questions-strictness` fails on "questions answer
--file keeps the decision's lines, in either flag position": the final `--json` ack deepEqual
receives `{ answered: 1, question: "Cap the spend?", decision: "- keep A…", committed: false }`
where it expects no `committed` key. Deterministic — red standalone, under
`npm run test:coverage`, and in a standalone repro built from the compiled fixtures
(`makeRepo` + `initProject` + the test's exact call sequence); a single-call repro on a fresh
repo passes.

**Repro:** the test's loop re-seeds QUESTIONS.md to the open state and answers question 1 with
the same `--file` decision on each of its two flag-position iterations. The answer stamp is
date-only (src/backlog/backlog-question-answer.ts:453, `**Answered ${formatDate(new Date())} by
the user:**`), so iteration 2's answered file is byte-identical to iteration 1's already
committed state; `git commit --only -- QUESTIONS.md` (commitOperatorBacklogEdit →
commitOnlyArgs, src/backlog/backlog-commit.ts) exits nonzero on "nothing to commit", `gitTry`
reads null, and the ack carries `committed: false` (src/cli/cli-question-commands.ts:86) with
the rollback warning on stderr — iteration 2's stderr reads "the QUESTIONS.md write was rolled
back — the commit failed". The loop's asserts (exit code + markdown) never surface it; the
final deepEqual is the first place the ack shape is checked.

**Cause:** the test sequence, not the code — the ack's `committed: false` is the
rollback-observability contract working as designed (BUGS-FIXED 2026-12-23: before that fix the
ack printed the success object over a failed commit, and this test passed on the bug). The
fixture must make every answer commit non-no-op: commit the re-seed before answering (advancing
HEAD to the open state so the answer differs from it), keeping the final `--json` call's
decision the MULTI text it pins.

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
