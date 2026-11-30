# CPU hot paths: where tumwater's CPU goes, and the ten biggest cuts

Planned 2026-11-29 · requested by the operator · not started

## Goal

The operator sees tumwater use a lot of CPU while the team runs. This plan measures where that CPU
goes in the code under test and cuts the ten largest costs. The work is split into ten PLANS.md
entries, "CPU hot paths, part 1/10" through "part 10/10". All of them are independent except
part 2/10, which requires part 1/10.

The short answer: tumwater's own JavaScript is cheap. Its CPU goes to **starting processes**: every
`tumwater` command that loads the CLI's large static import graph, and the git, `sysctl` and `ps`
children the harness spawns for answers it already has or could read from files. The team runs the
test suite all day (the merge gate, the hourly full check, the `ci` role), so the suite's CPU is
the team's CPU too, and every cut below shows up in both.

## How it was measured

All numbers come from the worktree at 0.12.1 (87e57830a) on the team's host (M5 Max, macOS 27.2,
node 26.13.1). The host was shared with other sessions' suites (load average 16–31), so treat
wall-clock numbers as rough. CPU counts and spawn counts are reliable.

- **CPU profiles.** The unit tier was run with
  `NODE_OPTIONS="--cpu-prof --cpu-prof-dir=<dir> --cpu-prof-interval=1000"`, which profiles every
  node process the suite starts. That produced 3,453 profiles, aggregated by process kind and by
  the innermost `dist/src` frame on each sample. The e2e tier was profiled the same way.
- **Spawn census.** A `NODE_OPTIONS=--import` preload (appendix) logged every child process with
  its argv, cwd and `dist/src` call chain, for one full unit-tier run: 44,210 spawns.
- **Clean baseline.** One full unit-tier run with no instrumentation: 8,853 tests,
  **1,073 CPU-s** (664 user + 409 sys), 273 s wall. Sys time is 38% of the total, which is the
  signature of process creation.
- **Idle team.** A scratch project, paused, run with `tumwater start --for 60s` with every agent
  binary pointed at `/usr/bin/false`.
- **Dashboard poll.** `statusPayload` run in-process 30 times against the real repo's
  `.tumwater` (2.7 GB of logs).
- **Unit costs**, from 20–40 repeated calls on the host: a git spawn costs about 8 ms of CPU
  (5 ms floor); `sysctl` about 4 ms, the same for one key as for two; `ps -wwE -U <uid>` 24–46 ms
  (about 330 KB of output here); `ps -U <uid> -o pid=,etime=` 12 ms; `ps -wwE -p <pids>` 4 ms;
  `top -l 1` 190 ms; `lsof` 50 ms.

## Where the CPU goes

| Process kind (unit tier) | Processes | Sampled CPU | Main cost |
| --- | --- | --- | --- |
| CLI children (`node dist/src/cli.js …`) | 2,165 | 349 s | 79% under the module loader |
| Test workers | 599 | 461 s | 205 s in spawn calls, 57 s module loading |
| Tooling (eslint, tsc) | 372 | 48 s | not tumwater code |

Spawns per unit-tier run: git 35,022 (about 27,000 started from `src`), `sysctl` 3,948, node
2,477, `ps` 694, `sh` 622, fake agents 440, npm 364, `lsof` 97, `top` 46.

Pure-JS `src` self time is about 3% of sampled CPU. No tumwater function is a JavaScript hot spot.

## Ruled out (measured, not worth a plan)

- **An idle team.** A paused orchestrator used 1.8 CPU-s in 61 s, about 3% of one core including
  startup. That is 47 spawns in 120 s and about 7 ms of CPU per 2 s poll.
- **The dashboard poll.** A warm `/api/status` costs about 4.5 ms of CPU on the real repo (the
  first poll 140–225 ms), so an open tab is under 1% of a core.
- **The V8 compile cache** (`NODE_COMPILE_CACHE`). It populated, but CLI startup CPU did not move.
  The cost is resolving, linking and evaluating modules, not compiling them. Only loading fewer
  modules helps (parts 1–2).
- **Stream line-splitting** in agent-stream.ts and pi-stream.ts. Re-scanning a growing line costs
  487 ms for a 16 MiB line, but the longest line in the team's real agent logs is 2.1 MB, about
  5 ms.
- **A general sha-keyed cache of git reads.** Only 9% of `git show <sha>:<path>` reads repeat
  inside one process.
- **`git status`** costs about 10 ms on the real repo, and a spawn's stdin pipe adds about 0.4 ms in
  the parent whatever its stdio shape.
- **`top` and `lsof` in the orphan scan and launchservicesd watch.** They are costly per call but
  run every 15 minutes, or every 60 s while the dashboard is open. A pid-filtered `top` is no
  cheaper.
- **`withSyncLock`'s profile time.** It is `Atomics.wait`, a sleep, not CPU.

## The ten cuts

The savings are estimated per full unit-tier run against the 1,073 CPU-s baseline. Parts 1–2 were
validated with an A/B: a scratch copy of `dist/` with both import edges cut.

| Part | Bottleneck | Evidence | Est. saving per suite | Effect on a running team |
| --- | --- | --- | --- | --- |
| 1/10 | The CLI's repo gate imports startup-gates.ts, which imports agent-run.ts for its side effect | 34 of `tumwater --help`'s 141 modules | Together with 2/10: about 190 CPU-s (18%); measured 235 → 146 ms per CLI start, 141 → 59 modules | Every `tumwater` command the operator or their agent runs |
| 2/10 | One constant, `PAUSE_FOR_MAX_MS`, pulls operator-intent.ts into flag parsing | Another 48 modules (inbox, question answers, runner state) | (with 1/10) | Same; also `doctor`, whose closure it dominates |
| 3/10 | The committer identity costs two `git config` spawns per commit, rebase or cherry-pick | 4,793 spawns; 2 of the 3 spawns of a backlog commit | about 19 CPU-s | One spawn fewer on every harness commit and rebase |
| 4/10 | Host-sleep samples cost two `sysctl` spawns each, taken twice at every agent run's start and twice per build check | 3,948 spawns, the second most-spawned binary | about 12 CPU-s, plus the parent's spawn cost | 4 → 1 `sysctl` per run start |
| 5/10 | The end-of-run marker sweep lists every same-user process with its environment | 660 `ps -wwE` (24–46 ms each, about 330 KB parsed) | about 8 CPU-s | Every agent run's exit |
| 6/10 | `tumwater init`'s seed commit probes the index with a spawn | 1,394 spawns | about 11 CPU-s | `tumwater init` |
| 7/10 | Every build check re-probes `git --version` | 528 spawns, 480 of them exact repeats, through the xcrun shim on macOS | about 8 CPU-s | Every gate, watch and full check |
| 8/10 | A rebase repeats when neither the branch nor main has moved | 188 of 355 rebases repeat exactly, 3 spawns each | about 4 CPU-s | Re-syncs of queued changes |
| 9/10 | The main watch's `headOf` always spawns `git rev-parse HEAD` | 302 spawns, though `refShaFromFiles` answers it | about 2 CPU-s | Every main-watch pass |
| 10/10 | `githubTarget` makes two `git config --get` spawns per lookup | 468 spawns, 138 exact repeats | about 2 CPU-s | The issue scan, `tumwater issues`, doctor |

All ten together: about 255 CPU-s, roughly a quarter of a unit-tier run. Each part's PLANS.md entry
carries its own acceptance criteria. The census and profile recipes below re-measure any of them.

## Not in this series

The rest of the suite's CPU is in the tests themselves, not the code under test. Tests start 2,165
CLI children and call `initProject` about 1,400 times. `makeRepo` copies a template repo per test,
and fixtures declare npm checks (364 `npm run` spawns at about 150 ms each). Cutting those is the
[Test CPU](test-cpu.md) series, in the vein of the 2026-09-25 and 2026-10-12 suite passes.

Two smaller ideas were set aside. `tumwater-team`'s 134-module closure is mostly needed by its
real subcommands, and the team's runs call it a few dozen times a day. Skipping the second
`git clean -fd` in a run's setup saves one spawn per run, but that phase interleaves salvage
restore and leftover recovery, so it is not worth the risk.

## Appendix: re-measuring

**Spawn census.** Save this as `spawnlog.mjs` outside the repo. Run the suite with
`SPAWN_LOG_DIR=<empty dir> NODE_OPTIONS="--import=<abs path>/spawnlog.mjs" node dist/test/test-runner.js`,
then count the JSON lines by `cmd`, `a` (argv) and `chain[0]`.

```js
import cp from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const out = process.env.SPAWN_LOG_DIR;
if (out) {
  const file = `${out}/${process.pid}.jsonl`;
  Error.stackTraceLimit = 60;
  const chain = () => {
    const frames = [];
    for (const line of (new Error().stack ?? "").split("\n").slice(3)) {
      const m = line.match(/at (?:async )?(?:(\S+) \()?.*dist\/(src\/[^:]+):(\d+)/);
      if (!m || /^src\/(git\/git-run|process\/process|process\/process-group)\.js$/.test(m[2])) continue;
      frames.push(`${m[1] ?? "(anon)"} ${m[2]}:${m[3]}`);
      if (frames.length >= 3) break;
    }
    return frames;
  };
  const log = (kind, cmd, args, cwd) => {
    try {
      fs.appendFileSync(file, JSON.stringify({ kind, cmd: String(cmd).split("/").pop(), a: args.map(String), cwd, chain: chain() }) + "\n");
    } catch {}
  };
  const spawn = cp.ChildProcess.prototype.spawn;
  cp.ChildProcess.prototype.spawn = function (opts) {
    log("async", opts?.file, (opts?.args ?? []).slice(1), opts?.cwd);
    return spawn.call(this, opts);
  };
  for (const name of ["spawnSync", "execFileSync", "execSync"]) {
    const orig = cp[name];
    cp[name] = function (cmd, args, ...rest) {
      log(name, cmd, Array.isArray(args) ? args : [], (Array.isArray(args) ? rest[0] : args)?.cwd);
      return orig.call(this, cmd, args, ...rest);
    };
  }
  syncBuiltinESMExports();
}
```

**CPU profiles.** Run the suite with
`NODE_OPTIONS="--cpu-prof --cpu-prof-dir=<empty dir> --cpu-prof-interval=1000" node dist/test/test-runner.js`.
Then, per profile, attribute each sample's `timeDeltas` entry to the innermost `callFrame` whose
`url` contains `/dist/src/`. A process whose frames include a `dist/test/*.test.js` url is a test
worker; one that includes `dist/src/cli.js` is a CLI child. Expect the three compileStaged tests to
time out under the profiler. One e2e file (orchestrator-3) hung under it and had to be killed.

**Module count of a CLI start.** Save this as `modcount.mjs` and run
`node --import <abs path>/modcount.mjs dist/src/cli.js --help`:

```js
import { registerHooks } from "node:module";
const seen = new Set();
registerHooks({ load(url, ctx, next) { if (url.includes("/dist/src/")) seen.add(url); return next(url, ctx); } });
process.on("exit", () => process.stderr.write(`${seen.size} src modules\n`));
```

**CPU per CLI start.** Interleave base and changed builds in separate frozen trees, for example
`for i in $(seq 25); do node <tree>/dist/src/cli.js --help >/dev/null; done` under `/usr/bin/time`,
four rounds each. Never build into the tree being measured.
