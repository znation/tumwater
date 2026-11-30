# Test CPU: the suite's own process costs, and four cuts

Planned 2026-11-30 · requested by the operator · not started

## Goal

The [CPU hot paths](cpu-hot-paths.md) series cuts what the code under test costs. This series cuts
what the tests themselves cost. The team runs the suite all day (the merge gate, the hourly full
check, the `ci` role), so this CPU is the team's CPU too. The work is four PLANS.md entries,
"Test CPU, part 1/4" through "part 4/4".

## What the tests spend

The numbers come from the same 2026-11-29 measurements as cpu-hot-paths.md: a unit-tier run costs
1,073 CPU-s; the spawn census logged 44,210 spawns; 3,453 CPU profiles. Of the spawns, 9,828 were
started by test code itself, and many of the ones src started were driven by test fixtures.

| Cost | Per unit-tier run | Unit cost on the team's host |
| --- | --- | --- |
| `tumwater` CLI child processes (test/helpers/cli-harness.ts `cli`/`runCli`/`cliWithEnv`/`spawnCli`) | 2,159 starts | `--help` 235 ms CPU today, 146 ms after hot paths 1–2; bare `node -e 0` 73–145 ms |
| Real `npm run <script>` in fixture build checks | 345 npm processes (counted in the profiles) | 128–166 ms CPU, against 3 ms for `sh -c` |
| `initializedRepo` running `initProject` per test | 455 calls (plus ~300 other fixture-side inits) | ~40 ms CPU with its 6 git spawns, against ~6 ms to copy an initialized template |
| makeRepo template copy + per-worker temp-root removal | ~1,400 copies | 4.6 ms copy, 2.9 ms removal per repo |
| Fixture `mainSha`/`headSha` (`git rev-parse`) | 1,166 spawns | ~8 ms each |

The CLI children dominate. Their profiles put 79% of their sampled CPU in the module loader. What
is left after hot paths 1–2 is mostly node's own bootstrap, which no import trimming can remove.
Only not starting a process removes it.

## The four cuts

| Part | Cut | Est. saving per unit-tier run |
| --- | --- | --- |
| 1/4 | src: the CLI runs as a function as well as a process. `runCli(argv, io)` returns an exit code instead of exiting, output goes to a per-call sink, and process-lifetime caches reset per call | enables 2/4 |
| 2/4 | test harness: `cli()`/`runCli()` run eligible commands in-process, with a parity guard and a child-mode switch | about 230 CPU-s (~21%) after hot paths 1–2; about 400 before |
| 3/4 | fixture build checks run a suite-wide shell `npm` that serves only the manifests `projManifest` registered (keyed by their POSIX `cksum`) and execs the real npm for everything else | about 40 CPU-s (~4%) |
| 4/4 | `initializedRepo` copies a per-worker initialized template and gives the copy its own commit SHA | about 15 CPU-s, more as other fixture inits adopt it |

### Why in-process is safe enough to try, and what makes it hard

Every command's output already funnels through src/terminal.ts (`say`, `sayJson`, `fail`), and
`fail` is the one exit (`process.stderr.write` then `process.exit(1)`). cli.ts reads `process.cwd()`
in exactly one place (`main`'s root resolution). Nothing imports dist/src/cli.js as a module; it
only runs as an entry point. The hard parts are process-lifetime state, which a fresh child never
had to think about:

- **Exit.** `fail()` must end the command without ending the worker. Inside an in-process call it
  throws a sentinel that the runner catches. A command body's own `try { … } catch {}` could
  swallow that sentinel, so the parity guard in part 2/4 has to catch it.
- **Output.** About a dozen src files write `process.stdout`/`process.stderr` directly, most of
  them long-running paths (start, follow, gui). Every write on an eligible command's path must go
  through terminal.ts's sink. An AsyncLocalStorage scope keeps two concurrent calls (a test's
  `Promise.all`) apart.
- **Caches.** Stat-keyed caches (src/files/stat-cache.ts: dev, ino, mtimeMs, size) behave the
  same in a long-lived process, which is what the orchestrator already is. Time-throttled and
  resolve-once caches do not. They are `orphanCache` (ui/alert-feeds.ts, 60 s),
  `status-install.ts`'s drift cache, `issue-scan.ts`'s `targetCache`, `build-check-poll.ts`'s
  `buildCheckCache`, and `git-run.ts`'s `resolvedGit` (resolved once per process from PATH). A
  fresh process starts them empty, so the in-process runner must too.
- **PATH fakes.** Tests put fake git, npm and agents first on PATH. A child sees them at spawn,
  but the in-process `resolvedGit` may already be pinned to the real git. Part 2/4 runs a call
  in-process only while PATH equals the worker's import-time PATH; otherwise it uses a child.
- **Leftover work.** A child's timers and fire-and-forget promises die with it. In-process they
  outlive the call. The parity guard compares `process.getActiveResourcesInfo()` before and after
  each call.

### Considered and set aside

- **Reading fixture refs from files instead of `git rev-parse`** (1,166 spawns, ~9 CPU-s). The
  only ref reader worth reusing is src's own `refShaFromFiles`. That would make the merge tests'
  "did main move" oracle depend on the code under test, which the 2026-11-02 test-oracle audit
  warned against.
- **Cheaper makeRepo copies.** `fs.cpSync` with `COPYFILE_FICLONE` measured the same as a plain
  copy (4.6 ms), and `cp -cR` only moves the cost into a child process.
- **The V8 compile cache for npm or the CLI.** It fills up but saves nothing: npm 128 ms either
  way.
- **Fake agents.** They are already `/bin/sh` scripts through the committed script shim. Only the
  codex app-server fake starts node (68 starts).

## Re-measuring

Use cpu-hot-paths.md's appendix: the spawn census (count `cmd === "node"` rows whose argv holds
`dist/src/cli.js`, and `cmd === "npm"` rows) and the CPU profiles. A real npm shows up as a
profile whose frames include `node_modules/npm/lib/cli`; a fake npm leaves no profile. The clean
baseline is one uninstrumented `node dist/test/test-runner.js` under `/usr/bin/time`.
