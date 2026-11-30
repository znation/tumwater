# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### CPU hot paths, part 1/10: a `tumwater` command stops loading the agent backends just to check the repo is ready (planned 2026-11-29 by the operator; touches src/gates/repo-ready.ts src/gates/startup-gates.ts src/cli/cli-repo-gate.ts src/operator/operator-guide.ts src/cli.ts test/startup-gates.test.ts test/cli-startup-imports.test.ts)

**Goal.** Most of tumwater's CPU goes to starting processes (plans/cpu-hot-paths.md). The biggest
single cost is the CLI's own startup: one unit-tier run starts 2,165 `tumwater` processes, and 79%
of their sampled CPU is the module loader. `tumwater --help` loads 141 `dist/src` modules,
although cli.ts's header promises the dispatcher loads only argument parsing, output, the repo gate
and help. The repo gate is what breaks that promise. cli-repo-gate.ts imports `repoNotReady` from
startup-gates.ts. That module imports both backend account seeders and, for its side effect,
agent/agent-run.ts, which registers the pi and claude adapters. That one edge adds 34 modules to
every command. `repoNotReady` itself needs only files.ts, git-run.ts, git.ts, paths.ts and
readiness-gates.ts. Measured on a scratch `dist/` with this edge and part 2/10's edge cut, a CLI
start went from 141 to 59 modules and from about 235 to 146 ms of CPU, with identical output.

**Approach.**
- New src/gates/repo-ready.ts: move `repoNotReady` here unchanged (same checks, same order, same
  messages from readiness-gates.ts). Import only what it uses. It must not import startup-gates.ts,
  any `agent/` module or any config module. Keep the docblock, pointing at the new home.
- src/gates/startup-gates.ts: import `repoNotReady` from repo-ready.ts for `runStartupCheck` and
  stop exporting it. Leave the `import "../agent/agent-run.js"` side-effect registration where it
  is: `tumwater start` and the redeployer still need it.
- src/cli/cli-repo-gate.ts and src/operator/operator-guide.ts import from repo-ready.ts. Update
  the comments that name "startup-gates.ts's repoNotReady".
- src/cli.ts header: replace the stale "compiled all 169 modules every time" sentence with the
  rule the new test pins (no command module, no agent backend, no orchestrator on the dispatcher's
  static path).
- test/startup-gates.test.ts: import `repoNotReady` from repo-ready.ts. Its three cases (ready
  repo, uninitialized, not a repo) keep passing unchanged.
- New test/cli-startup-imports.test.ts: walk the *static* import closure of the compiled
  `dist/src/cli.js`. Read each compiled file and follow `import … from "./x.js"`,
  `export … from` and bare `import "./x.js"` specifiers. Do not follow `import(…)` calls; they
  are the lazy rows. Assert the closure contains no `gates/startup-gates.js`, no
  `agent/agent-run.js` and no `orchestrator/` module, and assert its size is at most 110. On
  failure, name each offending module and the import chain that reached it, so the next author
  sees which edge to cut. Do not use test/affected-tests.ts's `buildDepGraph`: it follows
  dynamic imports on purpose.

**Acceptance criteria.**
- `node --import <hook> dist/src/cli.js --help` loads at most 110 `dist/src` modules (141 before),
  counted with the `registerHooks` load hook in plans/cpu-hot-paths.md's appendix.
- test/cli-startup-imports.test.ts passes, and fails when an `import "../agent/agent-run.js"` line
  is added to cli-repo-gate.ts.
- `tumwater status` in a non-repo, an uninitialized repo, a team workspace and a repo with no
  commits prints the same message and exit code as before. Covered by the moved
  test/startup-gates.test.ts cases plus the existing CLI tests.
- `tumwater start` still refuses an unregistered backend (startup-gates' existing tests).

### CPU hot paths, part 2/10: flag parsing stops importing the operator's intent module for one constant (planned 2026-11-29 by the operator; requires CPU hot paths part 1/10 landed; touches src/operator/pause-cap.ts src/operator/operator-intent.ts src/cli/cli-flag-specs.ts src/cli/cli-command-args.ts test/cli-startup-imports.test.ts)

**Goal.** After part 1/10, the CLI's static closure still holds operator/operator-intent.ts and
the inbox, question-answer, runner-state, reclaim and backoff modules behind it. They are there
because cli-flag-specs.ts and cli-command-args.ts import one constant from it,
`PAUSE_FOR_MAX_MS` (90 days). Cutting the edge drops 48 more modules, from about 107 to 59.
The same edge dominates `tumwater doctor`'s closure (56 of 107 modules in
cli-doctor-command.js's). Part 1/10 and this part together cut about 89 ms of CPU from every CLI
start, about 190 CPU-s (18%) of one unit-tier run (plans/cpu-hot-paths.md).

**Approach.**
- New src/operator/pause-cap.ts holding `PAUSE_FOR_MAX_MS` and its docblock. Its only import is
  `DAY_MS` from src/text/datetime.ts.
- src/operator/operator-intent.ts: import the constant from pause-cap.ts and re-export it, so
  cli-operator-commands.ts, cli-start-summary.ts, the gui command modules and
  test/operator-intent.test.ts keep their imports.
- src/cli/cli-flag-specs.ts and src/cli/cli-command-args.ts import `PAUSE_FOR_MAX_MS` from
  pause-cap.ts.
- test/cli-startup-imports.test.ts: also forbid `operator/operator-intent.js`,
  `inbox/inbox-submit.js` and `backlog/backlog-question-answer.js` in the closure, and lower the
  size bound to 65.

**Acceptance criteria.**
- `tumwater --help` loads at most 65 `dist/src` modules, measured with the appendix's load hook.
- With a build from before part 1/10 and a build after this part, each in its own frozen tree,
  25 interleaved `--help` starts per side over four rounds show at least 60 ms less CPU
  (user+sys) per start on the new side.
- Every `--for`, `--in` and `--at` cap message is unchanged, with the 90-day cap
  (test/operator-intent.test.ts and the CLI duration-cap tests pass untouched).

### CPU hot paths, part 3/10: the committer identity costs one `git config` spawn instead of two (planned 2026-11-29 by the operator; touches src/git/git-run.ts test/commit-identity.test.ts)

**Goal.** `committerIdent` (src/git/git-run.ts) resolves `user.name` and `user.email` with two
`git config` spawns. It runs before every harness commit, rebase, cherry-pick and continue: every
`commitOnlyArgs`, `committerIdentArgs` and `commitAll`. One unit-tier run spawns `git config`
4,793 times, 17% of all src-started git processes. An operator backlog commit spends 2 of its 3
spawns on it. A git spawn costs about 8 ms of CPU on the team's host, so one lookup instead of two
saves about 19 CPU-s per suite and one spawn on every live commit and rebase.

**Approach.**
- Read both keys with one spawn:
  `gitTry(cwd, "config", "-z", "--get-regexp", "^user\\.(name|email)$")`. Without a file option
  git searches every scope and follows `include.path` (so the per-run `GIT_CONFIG_GLOBAL` include
  shim still resolves), the same lookup `git config user.name` does. `-z` prints
  `key\nvalue\0` records. Take the *last* record per key, matching `git config <key>`'s
  last-one-wins answer when a key is set in several scopes. A null result (exit 1, no key set)
  reads as both blank.
- Keep the existing rule: both non-blank → that identity; otherwise `tumwater` /
  `tumwater@localhost` on both sides. Keep the no-process-global-cache contract (resolved per call
  against `cwd`).
- Put the parsing in a small pure function the test can call on literal `-z` output.

**Acceptance criteria.**
- test/commit-identity.test.ts keeps passing: the harness author stays tumwater and the committer
  stays the ambient identity across commit, rebase and continue.
- New cases: a repo-local `user.name` overrides a global one, read through `GIT_CONFIG_GLOBAL`
  pointing at a temp file. A global file that sets only `user.name` falls back to tumwater on both
  sides. A key set twice in one file resolves to the later value. A value with spaces and
  non-ASCII characters round-trips.
- The pure parser is tested on `-z` output with repeated keys and with an empty value.
- A spawn census of the unit tier (plans/cpu-hot-paths.md appendix) counts at most 2,600
  `git config` spawns (4,793 before).

### CPU hot paths, part 4/10: one `sysctl` spawn per host-sleep sample, shared by callers that ask at the same moment (planned 2026-11-29 by the operator; touches src/build/host-sleep.ts test/host-sleep.test.ts)

**Goal.** `sampleSleepClock` (src/build/host-sleep.ts) reads macOS's `kern.waketime` and
`kern.sleeptime` with two `sysctl` spawns. Every agent run takes two samples the moment it starts:
the deadline watch (`armDeadline`) and the quiet watch (`startQuietWatch`) in
src/pi/pi-watchdogs.ts each take one. Every declared build check takes two more, one at the start
and one at the end. A loaded host takes extra samples whenever a quiet-watch timer fires late.
`sysctl` is the second most-spawned binary in a unit-tier run (3,948 spawns), and its parent
spawn cost alone showed up as 16.8 s of sampled time. One `sysctl` with two keys costs the same as
one with one key (about 4 ms).

**Approach.**
- On darwin, read both clocks with one spawn: `sysctl -n kern.waketime kern.sleeptime` prints
  one value line per key, in argument order. Parse each line with the existing
  `sec = …, usec = …` pattern. If the spawn fails or prints fewer than two parseable lines, fall
  back to today's two single-key reads, so a host missing one key still reads the other.
- Coalesce concurrent callers: while a darwin sample is in flight, a new `sampleSleepClock()` call
  returns the same promise. Clear it when the promise settles. Nothing is cached after it
  settles: a sample is always read at or after the moment it was asked for, except for a caller
  that joins an in-flight read. That read started at most one spawn earlier, a few ms. Say so in
  the docblock: the measurement's tolerance (`SLEEP_SPAN_TOLERANCE_MS`) is far larger.
- Linux is unchanged: `/proc/uptime` is a file read.
- Same file: `sampleHostLoad` calls `os.cpus().length` only for the core count, and `os.cpus()`
  builds a per-core model, speed and times table on every call. Use
  `os.availableParallelism()` (node ≥ 18.14, inside the `>=20.3` floor).

**Acceptance criteria.**
- With the `sysctl` exec stubbed through a seam the test can inject: one `sampleSleepClock()` on
  darwin runs exactly one `sysctl` with both keys. Two calls started in the same tick run one
  `sysctl` and resolve to equal samples. A call after the first settles runs a new one. Output
  with only one parseable line falls back to the single-key reads.
- The existing darwin test ("sampleSleepClock reads the macOS sleep clocks") still passes against
  the real `sysctl`.
- A unit-tier spawn census counts at most 1,200 `sysctl` spawns (3,948 before). A census of a
  single agent run in the fake-pi harness shows one `sysctl` at its start (four before).

### CPU hot paths, part 5/10: the end-of-run marker sweep reads environments only of processes started during the run (planned 2026-11-29 by the operator; touches src/process/run-marker.ts src/process/process-table.ts src/agent/agent-settle.ts test/run-marker.test.ts test/process.test.ts)

**Goal.** Every agent run ends with `sweepRunMarker` (src/process/run-marker.ts), and on macOS that
runs `ps -wwE -U <uid> -o pid=,command=`. That prints every same-user process with its whole
launch environment, about 330 KB on the team's host, and the sweep parses all of it in JS to find
the run's `TUMWATER_RUN` mark. It costs 24–46 ms of CPU per run, and a unit-tier run does it 562
times. The orphan scan's `runMarkers(pids)` probe (src/process/process-table.ts) reads the same
full table and then keeps only the pids it asked about (98 more per suite). Only a process started
after the run began can carry the run's fresh mark. A cheap `ps -U <uid> -o pid=,etime=` costs
about 12 ms, and `ps -wwE -p <pids>` for a handful of pids about 4 ms.

**Approach.**
- `sweepRunMarker(marker, startedAtMs?)`: on darwin with `startedAtMs` given, first list
  `ps -U <uid> -o pid=,etime=`. Parse etime's `[[dd-]hh:]mm:ss`. Keep the pids (other than this
  process) whose elapsed time is at most `(now - startedAtMs) / 1000 + 2` seconds. With no
  candidates, return 0 and spawn nothing more. Otherwise read only them:
  `ps -wwE -p <pid,pid,…> -o pid=,command=`, in chunks of at most 200 pids. `ps -p` exits 1
  when a listed pid is gone, but its stdout still holds the rest, so a numeric exit with stdout
  is an answer (the `readLsofCwds` rule). Parse with `pidsMarkedInPs` as today. Without
  `startedAtMs`, or on Linux, behave exactly as now.
- src/agent/agent-settle.ts `settleExit`: pass the run's spawn time. Take it from the settle
  state, or add a `startedAt` field where the run marker is minted.
- src/process/process-table.ts `runMarkers(pids)` on darwin: read `ps -wwE -p <pids>` (same
  chunking and exit rule) instead of the full table.
- Keep the fire-and-forget contract and the never-throws degradation.

**Acceptance criteria.**
- test/run-marker.test.ts "sweepRunMarker signals the marked orphan and spares the unmarked
  neighbor" passes with a start time given and without one.
- New: a marked process started *before* the given start time is not signalled. An etime parser
  test covers `05:07`, `01:02:03` and `2-01:02:03`. A list whose pids all exited before the
  second `ps` reads as zero victims, not an error.
- test/process.test.ts "systemProcessProbe.runMarkers reads a live child's mark and skips vanished
  pids" passes against the `-p` read, and `runMarkers([])` still spawns nothing.
- Measured with the appendix's census on the unit tier: no full-table `ps -wwE -U` remains on
  darwin when a start time is known.

### CPU hot paths, part 6/10: `tumwater init`'s seed commit drops its staged-index probe (planned 2026-11-29 by the operator; touches src/init/init.ts test/init.test.ts)

**Goal.** `commitSeeded` (src/init/init.ts) spends five git spawns on the seed commit: `git add`,
`git diff --cached --quiet` to learn whether anything is staged, two identity `git config` reads
(part 3/10 makes that one) and `git commit`. `isFreshProject` adds a `git ls-files`. One
unit-tier run calls `initProject` about 1,400 times, so the seed path is 30% of all src-started
git spawns. The probe answers a question the commit itself answers: `git commit` with nothing
staged exits 1. Dropping the probe from the common path saves 1,394 spawns, about 11 CPU-s per
suite.

**Approach.**
- After `git add -- <committable>`, run the commit directly through `git(...)` (the throwing
  runner). On a `GitError`: rethrow when `gitCouldNotStart(err)`. Otherwise run the old probe
  (`gitTry(root, "diff", "--cached", "--quiet")`). A non-null result means nothing was staged:
  return `committed = false`, exactly as today. A null result means something was staged and the
  commit really failed: rethrow the original error.
- Keep everything else: the pathspec, the messages ("tumwater: init" / "tumwater: init files"),
  the author/committer args and `isFreshProject`.

**Acceptance criteria.**
- test/init.test.ts passes untouched. That covers a fresh repo's seed commit, re-running init in
  an initialized repo (nothing to commit, `committed: false`), a repo with prior commits and the
  dry run.
- New case: a pre-commit hook that exits 1 makes `initProject` fail with git's error, as before,
  instead of reporting `committed: false`.
- A unit-tier census counts no `diff --cached --quiet` spawn from `commitSeeded` on the
  committing path.

### CPU hot paths, part 7/10: a build check probes `git --version` once per ten minutes, not before every check (planned 2026-11-29 by the operator; touches src/build/build-check.ts test/build-check.test.ts)

**Goal.** `runBuildCheck` (src/build/build-check.ts) calls `probeToolchain` before every check. It
spawns `git --version` by name through PATH, which on macOS is the xcode-select shim (about 10 ms
more than the real binary). The probe exists to catch a git that runs and refuses, such as exit
69 on an invalidated Xcode license, and read the check as a toolchain skip instead of a false red
(BUGS.md 2026-09-15). A unit-tier run probes 528 times, and 480 of those exactly repeat a probe
the same process already passed. A live team probes before every gate, watch and full check.

**Approach.**
- Remember only an `"ok"` answer, per process, for `TOOLCHAIN_OK_TTL_MS = 10 * 60_000`, through
  a module-level `okUntil` timestamp. `"broken"` and `"missing"` are never remembered, so a
  broken toolchain is re-probed on the very next check and recovery is seen at once. A license
  invalidated within the TTL makes the check itself fail, as it would have if git broke
  mid-check. Note that trade-off in the docblock.
- Keep the probe exactly as it is otherwise: by name, through PATH, same timeout, same
  classification.
- Give tests a way to reset the memo or inject a clock, following the module's existing seams.

**Acceptance criteria.**
- With a PATH shim `git` that logs each invocation and then execs the real git, two
  `runBuildCheck` calls inside the TTL log one `--version`, and a call after the TTL logs a
  second.
- When the shim exits 69 on `--version`, the check is skipped as `toolchain` both times. The
  broken answer is not remembered: two checks log two probes.
- The existing build-check tests pass, including the toolchain-skip case.

### CPU hot paths, part 8/10: a rebase whose branch and main have not moved since it last succeeded is skipped (planned 2026-11-29 by the operator; touches src/merge/merge-git.ts test/merge-git.test.ts)

**Goal.** `attemptRebase` (src/merge/merge-git.ts) spawns the identity lookup and `git rebase
<main>` on every call. Re-syncing a queued change's pin (`syncPinToMain`) and merge retries call it
again and again for the same branch onto the same main. In a unit-tier run, 188 of 355 rebases
exactly repeat an earlier rebase in the same process and worktree, and each costs three spawns
(two after part 3/10). If neither HEAD nor main moved since a rebase succeeded, HEAD already
contains main, and a new rebase is a guaranteed no-op.

**Approach.**
- Keep a bounded in-process memo (at most 256 worktrees, oldest evicted), keyed by worktree path,
  holding `{ head, main }`. After an attempt returns `"rebased"`, record the worktree's HEAD sha
  read from files (`refShaFromFiles(wt, "HEAD")`). Also record the main sha read from files
  *before* the rebase spawned, because main may move during it.
- On entry, read both shas from files. If both resolve and match the memo, return `"rebased"`
  without spawning. If both resolve and are equal (HEAD sits on main's tip), also return
  `"rebased"`. Any `undefined` from the files, any mismatch, or any other outcome means the
  normal spawn path. A `"conflict"` or `"other"` outcome clears the worktree's memo entry.
- Export a small predicate (e.g. `rebaseAlreadyCurrent(wt, mainBranch)`) so the test can pin the
  rule without counting spawns.

**Acceptance criteria.**
- In a real repo: after a successful rebase, the predicate is true. It turns false after a new
  commit on main, after a new commit on the branch, and after `git reset` moves HEAD. A second
  `rebaseOntoMain` with nothing moved returns true and leaves HEAD unchanged.
- A branch whose rebase conflicted is never short-circuited on the next attempt.
- The merge tests (test/merge-to-main.test.ts, test/commit-identity.test.ts,
  test/merge-backlog-conflicts.test.ts) pass untouched.

### CPU hot paths, part 9/10: the main watch reads a mirror's HEAD from files instead of spawning `git rev-parse` (planned 2026-11-29 by the operator; touches src/baseline/main-watch-state.ts test/main-watch.test.ts)

**Goal.** src/baseline/main-watch-state.ts has its own `headOf(wt)`, which always spawns
`git rev-parse HEAD`. The rules pass (main-watch-rules.ts) and the full pass (main-watch-full.ts)
call it for their mirrors every pass. git.ts already has a file reader for exactly this,
`refShaFromFiles(dir, "HEAD")`. It follows a detached sha or a plain branch symref, and returns
`undefined` whenever git must decide. git.ts's own `headOf` uses it first. A unit-tier run spawns
302 such `rev-parse HEAD` calls in the `_gate-main` and `_main-full` mirrors.

**Approach.**
- `headOf(wt)` returns `refShaFromFiles(wt, "HEAD")` when it resolves and otherwise falls back to
  today's `gitTry(wt, "rev-parse", "HEAD")`, keeping the `""` answer for an unreadable head.
- Nothing else changes. Both passes keep calling `headOf`.

**Acceptance criteria.**
- New case in the main-watch tests: for a detached mirror at a known sha, and for a mirror on a
  branch, `headOf` returns the same sha as `git rev-parse HEAD`. For a path that is not a
  worktree it still returns `""`.
- The existing main-watch tests pass untouched.
- A unit-tier census counts no `rev-parse HEAD` spawn from main-watch-state.ts's `headOf` (302
  before).

### CPU hot paths, part 10/10: `githubTarget` reads its two git config keys with one spawn (planned 2026-11-29 by the operator; touches src/observer/remote-ci.ts test/remote-ci.test.ts)

**Goal.** `githubTarget` (src/observer/remote-ci.ts) finds the GitHub repo the base branch pushes
to with two spawns: `git config --get branch.<branch>.remote`, then
`git config --get remote.<remote>.url`. Its callers are the issue scan, `tumwater issues`,
`issue-close`, the doctor's GitHub row and the remote-CI observer. A unit-tier run makes 468 of
these spawns, 138 of them exact repeats.

**Approach.**
- One spawn:
  `gitTry(root, "config", "-z", "--get-regexp", "^(branch\\..*\\.remote|remote\\..*\\.url)$")`.
  Parse the `key\nvalue\0` records, taking the last value per key (`--get`'s answer). Then pick
  `branch.<branch>.remote` (default `origin`) and that remote's `url` in JS, comparing the
  case-sensitive branch and remote subsection names exactly. No regex escaping of the branch
  name is needed, because the selection happens in JS.
- A null result (no such keys) reads as no remote, as today. Keep the function's signature and
  the `targetBranch(config.baseBranch, currentBranchFromHeadFile(root))` branch choice.

**Acceptance criteria.**
- test/remote-ci.test.ts's `githubTarget` cases pass untouched: the https, scp and ssh forms, and
  null for a non-GitHub remote, no remote, and a directory that is not a repo.
- New cases: a base branch whose `branch.<name>.remote` names a non-origin remote resolves that
  remote's URL. A branch name containing `.` and `+` resolves its own remote and not a similarly
  named branch's. A remote URL set twice resolves to the later one.
- A unit-tier census counts at most one `git config` spawn per `githubTarget` call.

### Test CPU, part 1/4: the CLI can run as a function, returning an exit code and writing to a per-call sink, as well as a process (planned 2026-11-30 by the operator; requires CPU hot paths part 1/10 landed; touches src/cli.ts src/terminal.ts src/process/process-caches.ts src/ui/alert-feeds.ts src/status/status-install.ts src/github/issue-scan.ts src/build/build-check-poll.ts src/git/git-run.ts test/cli-in-process.test.ts)

**Goal.** The suite starts 2,159 `tumwater` CLI processes per unit-tier run, one per `cli()` call
in test/helpers/cli-harness.ts. Each costs 235 ms of CPU today, and still about 146 ms once CPU
hot paths 1–2 trim the imports. Most of what remains is node's own bootstrap, so only running the
command without a new process removes it (plans/test-cpu.md). That is about 230 CPU-s, roughly a
fifth of a run. This part makes it possible: src/cli.ts can run a command as a function, against
an explicit cwd and output sink, and return its exit code without ending the process. Nothing in
production changes: the `tumwater` binary still runs `main()` exactly as today. Part 2/4 switches
the test harness over.

**Approach.**
- src/cli.ts: export `runCli(argv: string[], io: CliIo): Promise<number>`, where `CliIo` is
  `{ cwd: string; out(text: string): void; err(text: string): void }`. It runs today's `main()`
  body with `argv` in place of `process.argv.slice(2)` and `io.cwd` in place of `process.cwd()`.
  It resolves to the code `fail()` or a command exits with, and to 0 when the command returns.
  It never calls `process.exit`. The module-level `main().catch(…)` runs only when this file is
  the process entry: compare `fs.realpathSync(process.argv[1])` with
  `fileURLToPath(import.meta.url)` (realpaths, since npm's `bin` is a symlink), the way
  test/test-runner.ts guards its own `main()`. The bin's behaviour (exit codes, stdout/stderr
  bytes, `TUMWATER_DEBUG` stacks) is unchanged.
- src/terminal.ts: keep one output boundary. Hold the active `CliIo` in an `AsyncLocalStorage`.
  With none active, every helper writes to `process.stdout`/`process.stderr` exactly as now.
  Inside a `runCli` scope, `writeLine` and the stderr writers go to `io.out`/`io.err`, and
  `fail()` writes its line and throws a `CliExit` (exported, carrying the code) instead of calling
  `process.exit`. The `never` return type still holds.
- Every direct `process.stdout.write`/`process.stderr.write` on the path of a command that part
  2/4 can run in-process goes through terminal.ts. Today that is src/inbox/prompt-commands.ts,
  src/gates/bootstrap-gates.ts and src/events/events.ts's stderr echo, if they are reachable from
  such a command. Long-running paths (start/run, follow, gui, the supervisor) are excluded from
  in-process use and keep their direct writes.
- New src/process/process-caches.ts: `registerProcessCache(reset: () => void)` and
  `resetProcessCaches()`. Each time-throttled or resolve-once module cache registers its reset,
  so a fresh in-process call starts from the same empty state a fresh process does:
  `orphanCache` (src/ui/alert-feeds.ts), the drift cache in src/status/status-install.ts,
  `targetCache` (src/github/issue-scan.ts), `buildCheckCache` (src/build/build-check-poll.ts) and
  `resolvedGit` (src/git/git-run.ts). `runCli` calls `resetProcessCaches()` first.
  Content-keyed and stat-keyed caches need nothing: a long-lived orchestrator already relies on
  them.
- `runCli` must not leave process-wide state changed: `process.exitCode`, `process.title`, cwd,
  `process.env`, and signal or `exit` listeners. A command path that sets any of these
  disqualifies itself from in-process use. List those commands in a docblock beside `runCli`;
  part 2/4's allowlist reads that list.

**Acceptance criteria.**
- New test/cli-in-process.test.ts. `runCli(["--help"], io)` resolves 0 and `io.out` receives
  exactly the bytes `node dist/src/cli.js --help` prints. `runCli(["nosuchcommand"], io)` resolves
  1, and `io.err` holds the `unknown command` line the child prints. Two `runCli` calls started
  together under `Promise.all` keep their outputs apart.
- After a `runCli` call, `process.exitCode`, `process.title`, `process.cwd()`, the
  `process.env` keys and `process.listenerCount("exit")`/`("SIGINT")`/`("SIGTERM")` are unchanged.
- A cache registered with `registerProcessCache` is reset when the next `runCli` starts (pinned
  with a test-registered cache).
- The bin is unchanged: the existing CLI tests (all children today) pass untouched, including
  exit-code and stderr assertions and the `TUMWATER_DEBUG` stack echo.
- test/cli-startup-imports.test.ts (CPU hot paths part 1/10) still passes. `node:async_hooks` is a
  builtin, so the static closure does not grow.

### Test CPU, part 2/4: the test harness runs eligible CLI commands in-process, behind a parity guard and a child-mode switch (planned 2026-11-30 by the operator; requires Test CPU part 1/4 landed; touches test/helpers/cli-harness.ts test/cli-harness.test.ts test/cli-harness-parity.test.ts DEVELOPMENT.md)

**Goal.** Use part 1/4's `runCli` for the bulk of the suite's 2,159 CLI starts.
test/helpers/cli-harness.ts's `cli()` (1,694 call sites) and `runCli()` (168) make up most of
them. The commands are mostly read and backlog commands: `role` 249, `plan` 169, `prompt` 167,
`history` 152, `report` 152, `logs` 141, `bug` 103, `questions` 83, `issues` 78, `reviews` 73,
`diff` 69, `salvage` 62. Expected saving: about 230 CPU-s per unit-tier run after CPU hot paths
1–2, about 400 CPU-s before (plans/test-cpu.md).

**Approach.**
- `cliWithEnv(cwd, env, args)` (and so `cli`/`runCli`) runs in-process through
  `runCli(args, { cwd, out, err })` when *all* of these hold:
  - `env` adds or overrides nothing (`cli`/`runCli` pass `{}`).
  - `process.env.PATH` equals the PATH this worker started with (captured at import), so no fake
    git, npm or agent sits first on PATH.
  - `args[0]` is on an explicit allowlist in cli-harness.ts. It starts with the read and backlog
    commands above and excludes `start`, `run`, `tick`, `gui`, `restart`, `stop`, any `--follow`
    form, every `--edit` form (it launches an editor), and every command part 1/4's docblock
    lists as changing process-wide state.
  - `TUMWATER_TEST_CLI` is not `child`. Setting `TUMWATER_TEST_CLI=child` sends every call to a
    child, for bisecting a failure that might come from in-process mode.
- Otherwise the call spawns exactly as today. `spawnCli` (streaming) always spawns.
- In-process results keep the `CliResult` shape: `code`, plus `stdout`/`stderr` assembled from
  the sink. A `CliExit` sentinel caught by anything other than `runCli` must fail loudly. If a
  command resolves while `io.err` holds a `fail` line but the code is 0, throw in the harness
  with the command named: that is a swallowed sentinel.
- New test/cli-harness-parity.test.ts. On one initialized repo with a few plans, bugs, questions
  and history rows, run every allowlisted command form the suite uses, at least one each with and
  without `--json`, both ways (child, then in-process). Assert identical code, stdout and stderr,
  and that `process.getActiveResourcesInfo()` has no more entries after the in-process call than
  before. This file always runs both modes, whatever `TUMWATER_TEST_CLI` says.
- DEVELOPMENT.md: one paragraph on the two modes, the allowlist rule (add a command only with a
  parity case), and `TUMWATER_TEST_CLI=child`.

**Acceptance criteria.**
- The full unit tier passes in both modes: default, and `TUMWATER_TEST_CLI=child npm run
  test:rerun`.
- test/cli-harness-parity.test.ts covers every allowlisted command and passes.
- A spawn census of the default run (cpu-hot-paths.md appendix) counts at most 500 `node …
  dist/src/cli.js` children (2,159 before). An uninstrumented run's user+sys CPU drops by at
  least 150 CPU-s from the same build in child mode, interleaved over two runs per mode.
- test/cli-harness.test.ts's existing cases pass, plus new ones: a call with an env override
  spawns; a call with a fake dir prepended to PATH spawns; `gui` spawns.

### Test CPU, part 3/4: projManifest's fixture checks run a registered shell `npm`, not the real one (planned 2026-11-30 by the operator; touches test/fakes/fake-commands.ts test/test-runner.ts test/fake-commands.test.ts test/test-runner.test.ts DEVELOPMENT.md)

**Goal.** runner-fixtures.ts already states the rule: "the repo's real npm must never run in unit
tests". Yet a unit-tier run starts 345 real npm processes, counted in the CPU profiles by their
`node_modules/npm/lib/cli` frames. They come from fixture build checks declared as npm scripts:
`runDeclaredCheck` spawns `npm run test|build` against a package.json that `projManifest`
(test/fakes/fake-commands.ts) rendered. One `npm run` of a trivial script costs 128–166 ms of CPU,
against 3 ms for `sh -c`. That is about 40 CPU-s per run. They are spread over 34 files: main-watch
(50), main-watch-spells (32), build-check (29), review-precheck-green (28), main-watch-failures
(25), review-precheck (19) and others. Some reach npm through fixture builders and some write
their manifests directly (build-check.test.ts has 16 `projManifest` sites, redeploy-wiring 15). So
the fix belongs where every manifest is made, not at each fixture.

**Approach.**
- test/test-runner.ts `suiteEnv`: put a scratch `fake-npm/` dir first on PATH, holding a
  `writeScript` shim named `npm`. Export `TUMWATER_TEST_NPM_REGISTRY=<scratch>/npm-registry` and
  `TUMWATER_TEST_REAL_NPM=<the npm findOnPath resolved before the prepend>`. A test file run
  directly with `node --test` gets none of this and keeps real npm, which is correct, just slower.
- test/fakes/fake-commands.ts `projManifest`: when `TUMWATER_TEST_NPM_REGISTRY` is set, register
  the exact manifest string it returns. Write `<registry>/<key>/package.json` (the string itself)
  and one `<registry>/<key>/scripts/<name>` file per non-null script body. `<key>` is the POSIX
  `cksum` of the string: CRC-32 with polynomial 0x04C11DB7, the byte length appended, the result
  inverted. Add a small exported implementation, so the fake can compute the same key with the
  `cksum` binary. For example, `printf 'x\n' | cksum` prints `2192966820 2`.
- The fake `npm` (`/bin/sh`, no JSON parsing):
  - It finds package.json walking up from `$PWD`, as npm does, and computes its key with
    `cksum`.
  - If `<registry>/<key>/package.json` exists, is byte-equal (`cmp -s`), and the command is
    `run <name>` (with optional `--silent`/`-s` and `-- <args>`), it acts like npm 11 does for
    that script. It prints npm's banner (`\n> proj@1.0.0 <name>\n> <body>\n\n`) to stdout unless
    silent, then prepends every `node_modules/.bin` from the package dir up to `/` to PATH and
    exports `npm_lifecycle_event=<name>`. It runs `sh -c "<body>" npm <args>` and exits with that
    status: 137 for a script killed by SIGKILL, as npm exits.
  - A registered manifest without that script prints `npm error Missing script: "<name>"` to
    stderr and exits 1.
  - Everything else execs `$TUMWATER_TEST_REAL_NPM "$@"`: unregistered manifests, `install`,
    `ci`, `--version`. A manifest the fixtures did not make through `projManifest` therefore
    keeps today's behaviour by construction.
- Tests that install their own `npm` first on PATH (`fakeNpm` in runner-fixtures.ts) are
  untouched: theirs still wins.
- DEVELOPMENT.md: one paragraph next to the fake-command notes.

**Acceptance criteria.**
- The full unit tier passes.
- Counted in a profiled unit-tier run, real npm processes number at most 40 (345 before). Each
  remaining one is an `install`/`ci`/`--version`, a release.mjs run, or a manifest not made by
  `projManifest`.
- test/fake-commands.test.ts:
  - the JS key matches the `cksum` binary for an ASCII, a non-ASCII and an empty string;
  - a registered manifest's script runs with a parent dir's `node_modules/.bin` on PATH;
  - `-- extra` args reach the script;
  - `exit 3` exits 3 and `kill -9 $$` exits 137;
  - the banner is printed and suppressed by `--silent`;
  - a missing script prints npm's line and exits 1;
  - a manifest changed after registration (`cmp` mismatch) falls through to real npm.
- test/test-runner.test.ts pins that `suiteEnv` adds the fake dir first on PATH and sets both
  variables, and that the recorded real npm is not the fake.

### Test CPU, part 4/4: `initializedRepo` copies an initialized template instead of running `initProject` per test (planned 2026-11-30 by the operator; touches test/fixtures/repo-fixtures.ts test/repo-fixtures.test.ts)

**Goal.** test/fixtures/repo-fixtures.ts's `initializedRepo()` is `makeRepo()` plus
`initProject(repo, "A test project.")`. A unit-tier run calls it 455 times, and each init costs
about 40 ms of CPU with six git spawns (`git add`, a staged-index probe, two identity reads,
`git commit`, `git ls-files`). Copying an already-initialized template costs about 6 ms. That is
about 15 CPU-s per run, the same move `makeRepo` made for its own template on 2026-10-12.

**Approach.**
- Build a per-process template on first use, as `makeRepoTemplate` does: `makeRepo` into
  `<runRoot>/init-template/project`, then `initProject(…, "A test project.")`, run with the
  worker's import-time environment.
- `initializedRepo()` copies it into `<tmpdir()>/project`. The fixed basename `project` keeps
  every name-derived byte (`projectName(root)` in README.md/TUMWATER.md and the seed commit)
  identical to the template's.
- Give each copy its own HEAD. Module-level state keyed by a main SHA (the baseline verdict cache,
  the red-SHA warning state) must never see two tests share one; runner-fixtures.ts's
  baselineFixture docblock already says so. After the copy, amend the init commit once with a
  per-process counter in `GIT_COMMITTER_DATE`/`GIT_AUTHOR_DATE`, so its SHA is unique. That is
  one spawn, against today's six.
- Before trusting the template, assert once per process that it holds no file containing the
  template's absolute path (initProject writes none today). If one ever does, fall back to the
  per-test `initProject` path and say why in a one-line stderr note.
- Leave the other fixture sites that call `initProject` directly unchanged. They may adopt
  `initializedRepo` later.

**Acceptance criteria.**
- The full unit tier passes.
- New cases in test/repo-fixtures.test.ts: two `initializedRepo()` calls in one process return
  repos with different HEAD SHAs, the same tracked file list, and the same README.md bytes. Each
  copy's `git status --porcelain` is empty. Neither copy holds the template's absolute path.
- A unit-tier spawn census counts at most 120 `initProject` seed commits driven by
  `initializedRepo` (455 before): one template per worker that uses it.

### `tumwater-team runs` takes its count as `-n <n>`, the spelling every `tumwater` list uses,
    instead of its lone `--limit <n>` (planned 2026-11-29 by the plan role)

**Goal.** Every count-bounded `tumwater` view spells its count `-n N`: `history`, `logs`,
`questions --answered`, `plan|bug --list`, each parsed through `parseCountFlag`
(src/cli/cli-args.ts). `tumwater-team runs` is the one exception, at `--limit <n>`. A run that
knows `tumwater history -n 5` and types `tumwater-team runs -n 5` gets exit 2 and the usage
text. One spelling is the opinionated default. Nothing outside the team's own runs calls
`tumwater-team`, so `-n` replaces `--limit` outright and keeps no alias.

**Approach.**
- src/team-cli.ts `cmdRuns`: match `-n` where it matches `--limit` now. Keep its value rules
  (whole number, 1..`RUNS_MAX`, default `RUNS_DEFAULT`) and its exit codes. Its two refusals name
  the new flag: `-n takes a whole number, not <value>` and `-n must be from 1 to 30, not <n>`.
  A `--limit` token falls through to `usageError` (exit 2), and the usage text names `-n`.
- src/team-cli.ts: `USAGE` (`runs [--role <id>] [-n <n>]`), the header comment's subcommand
  table and exit-code line, and `cmdRuns`' doc comment all say `-n`.
- test/team-cli.test.ts: the three `--limit` tests (the role-plus-count rows, the cap of 31, the
  non-number) switch to `-n`. Add a case showing that `runs --limit 2` exits 2 with the usage on
  stderr. test/notes-shim.test.ts: the team-shim spawn's `["runs", "--limit", "1"]` becomes
  `["runs", "-n", "1"]`.
- test/team-cli.test.ts' header comment ("--limit bounds") says `-n` too. `grep -rn -- '--limit'
  docs src/prompt` finds no `tumwater-team` mention, so no doc prose changes.

**Files.** src/team-cli.ts, test/team-cli.test.ts, test/notes-shim.test.ts.

**Acceptance criteria.**
- With a log holding five `feature` runs and three `bugfix` runs, `tumwater-team runs --role
  feature -n 2` exits 0 and prints exactly the two newest `feature` lines, newest first.
- `tumwater-team runs -n 31` exits 1 with stderr naming `-n` and the cap of 30. `tumwater-team runs -n
  many` exits 1 with stderr naming `-n` and the bad value.
- `tumwater-team runs --limit 2` exits 2 and prints the usage, whose `runs` line names `-n <n>`
  and not `--limit`.
- `tumwater-team runs` with no count still prints at most 10 runs.
- `grep -n -- '--limit' src/team-cli.ts test/notes-shim.test.ts` finds nothing, and in
  test/team-cli.test.ts it finds only the new exit-2 test.

## Done
