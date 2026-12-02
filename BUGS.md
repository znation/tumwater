# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### `a check killed by an external signal is skipped as killed, naming the signal (regression)` failed, then passed on the same tree (quarantined by tumwater 2026-12-02)

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
✖ a gate check killed on every attempt stays skipped, and the warning names the signal — not the timeout (88.879ms)
AssertionError [ERR_ASSERTION]: the gate stays fail-open on an environmental kill
- 'skipped'
at TestContext.<anonymous> (file:///Users/zach/tumwater/.tumwater/worktrees/_post-review/dist/test/build-check.test.js:355:12)
generatedMessage: false,
code: 'ERR_ASSERTION',
actual: 'failed',
expected: 'skipped',
operator: 'strictEqual',
diff: 'simple'
}
lint: clean
~~~~

### `a gate check killed by an external signal is retried once, and the retry's verdict stands` failed, then passed on the same tree (quarantined by tumwater 2026-12-02)

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
✖ a gate check killed on every attempt stays skipped, and the warning names the signal — not the timeout (88.879ms)
AssertionError [ERR_ASSERTION]: the gate stays fail-open on an environmental kill
- 'skipped'
at TestContext.<anonymous> (file:///Users/zach/tumwater/.tumwater/worktrees/_post-review/dist/test/build-check.test.js:355:12)
generatedMessage: false,
code: 'ERR_ASSERTION',
actual: 'failed',
expected: 'skipped',
operator: 'strictEqual',
diff: 'simple'
}
lint: clean
~~~~

### `a merge-scope check killed by an external signal rejects, naming the signal and real duration` failed, then passed on the same tree (quarantined by tumwater 2026-12-02)

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
✖ a gate check killed on every attempt stays skipped, and the warning names the signal — not the timeout (88.879ms)
AssertionError [ERR_ASSERTION]: the gate stays fail-open on an environmental kill
- 'skipped'
at TestContext.<anonymous> (file:///Users/zach/tumwater/.tumwater/worktrees/_post-review/dist/test/build-check.test.js:355:12)
generatedMessage: false,
code: 'ERR_ASSERTION',
actual: 'failed',
expected: 'skipped',
operator: 'strictEqual',
diff: 'simple'
}
lint: clean
~~~~

### `a gate check killed on every attempt stays skipped, and the warning names the signal — not the timeout` failed, then passed on the same tree (quarantined by tumwater 2026-12-02)

The check failed on this test and then passed on a re-run of the same tree, so tumwater quarantined it: it counts as a known failure until this entry leaves `## Open`. Find why it is unstable and fix it.

~~~~
✖ a gate check killed on every attempt stays skipped, and the warning names the signal — not the timeout (88.879ms)
AssertionError [ERR_ASSERTION]: the gate stays fail-open on an environmental kill
- 'skipped'
at TestContext.<anonymous> (file:///Users/zach/tumwater/.tumwater/worktrees/_post-review/dist/test/build-check.test.js:355:12)
generatedMessage: false,
code: 'ERR_ASSERTION',
actual: 'failed',
expected: 'skipped',
operator: 'strictEqual',
diff: 'simple'
}
lint: clean
~~~~

## Fixed

## Verified

- 2026-11-14 run (real): `init` + `config set` scoping (only `feature` enabled, `maxConcurrent 1`, a local free `qwenrunner` model) + `prompt --role feature` + `start --once --json` — one no-change round, then a `.md`-only change merged to main (review-exempt); `status`/`logs`/`history` confirm the merge, linear history, cost $0.00.
- 2026-11-15 run (real): `init` + `config` scoping (only `feature` enabled, `maxConcurrent 1`, the free local `qwenrunner/Qwen3.8-27B-MLX-Serve-4bit` model, bootstrap cleared, review enabled) + `start --once --json` on a fresh project — one no-change round (1123 tok out, $0.00, 22s); a real model call per `logs` (`run #1 started on qwenrunner/…` → `no change`), no merge as expected with an empty backlog; `status` role row + budget + the documented `No build check declared` alert all match docs/cli.md and README.
- 2026-11-22 run (real): fresh `npm run build` of worktree tip 30cb5dd1 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (with `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN` stripped from the environment) — one real run on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 29s, 871 output tok (prompt 46.5k tok, 67% cached), $0.00; `status` printed the 20-row role table with the documented `Declaring a build check` info alert and `budget: n/a` for an all-free team, `doctor --problems` printed `ready to run` with `70 ok checks hidden`, and `history`, `history feature --last` and `report` matched docs/cli.md; no tumwater or opencode process outlived the round and the scratch dir was deleted.
- 2026-11-17 run (real): fresh build of worktree tip 1fc125aa + `init` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` (the free no-login OpenCode tier) + `start --once --role feature --json` — exactly one real run on opencode's free DeepSeek, a `no_change` round (943 tok, $0.00, ~51s), exit 0, clean `orchestrator_start`/`stop` with no leaked process; `status` feature row (1 run, $0.00, `no change`) + the documented `No build check declared` alert + the 16-row role table all match README/docs, and `logs` confirms `run #1 started on opencode/deepseek-v4.1-flash-free` → `no change · 943 tok`.
- 2026-11-29 run (real): fresh `npm run build` of worktree tip 6e7fdb44 + `init "Build a tiny markdown-to-html converter CLI in Python."` + `config set model {"default":{"backend":"opencode","model":"deepseek-v4.1-flash-free"}}` + `config set maxConcurrent 1` + `config unset bootstrap` + `start --once --role feature --json` (env stripped of `TUMWATER_SUPERVISOR_PID`/`TUMWATER_SUPERVISED`/`TUMWATER_RUN`) — one real no-change round on OpenCode's free DeepSeek tier: `{"runs":1,"outcomes":{"no_change":1},"skipped":[],"failures":[]}`, exit 0, 13s, 536 tok, $0.00; `status` role row, `logs` (`run #1 started` → `no change · 536 tok`), `history feature --last`, `doctor --problems` (`ready to run`) and `report` all agree with README/docs/cli.md; the team's pid exited and the scratch dir was deleted.
