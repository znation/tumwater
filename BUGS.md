# Bugs

Known bugs, recorded by any loop and fixed by the bugfix loop.
Each bug: symptom, how to reproduce, suspected cause if known. Move fixed bugs to Fixed;
tumwater then archives them in BUGS-FIXED.md, so this file holds only open work.

## Open

### The model-check store accepts in-range future stamps: a hand-edited future `probeAt` never probes, a future `checkedAt` silences suspicion, and a future `savedAt` fakes freshness (found by the bugfix role 2026-12-14)

**Symptom.** A model-check state file carrying in-range future stamps (e.g. `4e15` — inside
Date's ±8.64e15 range, so `dateStamp` passes it) reads as valid data: a future `probeAt` keeps
`now >= e.probeAt` false forever, so the pair never probes; a future `checkedAt` pushes
`now - checkedAt >= suspectMinMs` out of reach, silencing the suspicion re-probe; a future
`savedAt` reads as a fresh save. The store is written by the harness, so only a hand edit
produces one — the same threat model the 2026-12-14 baseline/redeploy fixes defend, and the
same class: `dateStamp` rejects only past-range stamps, so in-range FUTURE record stamps pass
every gate that uses it.

**Fix direction.** A 2026-12-14 bugfix run fixed this and verified it, then aborted before
merge — the fix never reached main. Its shape: `parseModelCheckEntry` clamps a `probeAt` past
`Date.now() + policy.maxRetryMs` to the corrupt fallback (`verified ? null : 0` — a legitimate
future probeAt is bounded by maxRetryMs, so the horizon clamp is safe), reads a future
`checkedAt` as absent, and `readModelCheckStore` reads a future `savedAt` as null — all beside
the existing past-Date-range guards. Regression test: in test/model-check.test.ts, an
in-range future stamp reads as corrupt too — no held pair, no silenced suspicion, no false
freshness; the aborted run saw it fail before the fix (the far `probeAt` pair never probed)
and pass after.

### The worktree-use registry accepts in-range future stamps: a hand-edited future `lastUsedAt` makes a worktree never idle-reclaimable (found by the bugfix role 2026-12-14)

**Symptom.** `readWorktreeRecord` (src/git/worktree-use.ts) reads `lastUsedAt`/`reclaimedAt`
through `dateStamp`, which rejects only past-range values; an in-range future stamp passes.
`isIdleExpired` (src/team/team-reclaim.ts) then reads `now - lastUsedAt` as negative — below
any idle window — so the worktree is never idle-reclaimable, and a future `reclaimedAt`
(≥ `lastUsedAt`) fails the `(reclaimedAt ?? 0) < lastUsedAt` check, blocking the same reclaim.
The record's own comment documents the harm for unusable stamps ("sorts a worktree as used
forever — the worktree could never be idle-reclaimed") but the guard covers only the unusable
shapes, not the future one. The registry is written by the harness, so only a hand edit
produces a future stamp — the same class as the 2026-12-14 baseline/redeploy fixes.

**Fix direction.** Read a future `lastUsedAt` as absent (the record drops; the reclaim pass
reseeds a never-seen worktree with `now`) and a future `reclaimedAt` as absent, beside the
existing range guards; regression tests beside test/worktree-use.test.ts's corrupt-stamp
cases. Same audit, unconfirmed, for whoever picks this up next: slots-state's `since`/
`pinnedAt`/`lastReleasedAt` and runner-state-load's healed stamps.

### `a spawned watch exits 0 on SIGTERM and on SIGINT — the ending releases stdin's handle` can miss its cursor wait when its second append lands before the watch's start offset (found by the bugfix role 2026-12-14)

test/paseo-watch.test.ts's signal-ending test waits for the watch's replay line, appends a second event, then waits for the follow's cursor line before signaling. The replay line becomes visible while the child is still inside its synchronous startup block — the same block that measures the follow's start offset and arms the endings — so the second append can land before the offset is measured: the follow starts past the event, never delivers it, the cursor never prints, and the 30 s wait fails the test. Not observed failing — the window is the microseconds between the replay's emit and the offset measure, stretched only by preemption under heavy load. It is the same root cause as the endings flake fixed 2026-12-14 (there, a SIGTERM inside the startup window kills the child by signal; probe-measured 4/40 signal deaths under 30 CPU burners with replay-line-only readiness). The fix direction is the one the endings fix landed: readiness by the cursor line from repeated appends, as test/docs-cli-paseo.test.ts's spawnWatch now does, so a missed append is retried until one lands after the offset.

### `tumwater issues` ages a lost row's "last seen open" from `updatedAt`, while the `--show` detail of the same row ages it from `closedAt` (found by the qa role 2026-12-14)

Two views of one phrase, two clocks. The list view (`issueAge`, src/github/github-issues-render.ts, the `row.upstreamClosed === true` branch) parses `row.updatedAt`; the detail view (`issueStateLines`, same file) prints `closed upstream — last seen open <humanAgo(row.closedAt)>`; and `--json` carries `closedAt` as the lost row's instant. The contract picks a side: src/github/github-issues-state.ts documents `closedAt` as "the instant (epoch ms) the last listing that still saw this issue open observed it — the clock on `tumwater issues`' "last seen open" phrase for a row in the ledger's `upstreamClosed` list", and `issueAge`'s own docstring says the phrase names "the instant the last listing that saw it ran" — which is what the scan writes (`recordUpstreamCloses`, src/github/issue-scan.ts: `{ ...row, closedAt: now }`), not the issue's GitHub `updatedAt`.

Repro (offline, main tip 5500b6d9, fresh `npm run build`): in a scratch dir write `.tumwater/state/github-issues.json` with one `upstreamClosed` row whose `updatedAt` is 5d old and whose `closedAt` is 4d old (plus any open rows). Then:

~~~~
tumwater issues          → "5. #7 — Old request — … last seen open 5d ago"   (updatedAt age)
tumwater issues --show 5 → "closed upstream — last seen open 4d ago"          (closedAt age)
~~~~

Expected: both views age the same phrase from `closedAt`, agreeing with the field's contract, the detail view, and the JSON. Actual: the list shows the issue's last-content-update age instead — and on every real (scan-written) ledger the two fields differ, because the scan keeps the row's original `updatedAt` and stamps `closedAt: now`, so the list can claim "last seen open" months stale while the detail of the same issue says minutes. The existing tests cannot see it: test/github-issues-render.test.ts ("a lost issue reads as last seen open…" and the detail twin) set `updatedAt = closedAt` on the lost row, so the two clocks coincide — the fix should age from `closedAt` (with the detail view's `typeof row.closedAt === "number" && !Number.isNaN` guard for the unknown fallback) and add a case where the two differ.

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
