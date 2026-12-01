# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### The dashboard role drawer reports its lessons store's count and byte usage under the Lessons heading (planned 2026-12-01 by the plan role; touches src/ui/gui/gui-client-drawer.ts test/gui-client-drawer.test.ts docs/how-it-works.md)

**Goal.** `tumwater role <id>` and the run prompt both name how full a role's lessons store
stands, but the dashboard's role drawer still paints only the lesson rows, so an operator
watching the team cannot see that a role's next `tumwater-notes lesson add` is about to be
refused without opening the CLI. Show the same figures in the drawer's Lessons section, read
from the same `lessonsUsage` field the role view already returns, so the drawer, the CLI and
the run prompt read one number.

**Approach.**
- src/ui/gui/gui-client-drawer.ts: import `ROLE_LESSONS_MAX_COUNT` and
  `ROLE_LESSONS_MAX_BYTES` from `../../roles/role-notes-write.js`, and inject them into the
  client script as build-time constants next to `let drawer = null` (the same interpolation
  `gui-client-composer.ts` uses for its prompt caps), so the rendered caps cannot drift from
  the ones `role-render.ts` prints.
- In `drawerRoleSection`, after `const lessons = …`, read `view.lessonsUsage` only when it is
  an object whose `lessons` and `bytes` are finite, non-negative integers. When the Lessons
  section is painted and that usage holds at least one lesson, append one muted line after the
  lesson rows (not in the section head, which keeps the Clear button): `<p class='muted'
  style='font-size:13px'>Lessons store: N of 12 lessons, B of 2048 bytes</p>` with the caps
  from the injected constants and `N`/`B` exactly as the payload reports them. The client
  never recomputes the byte count.
- A missing or malformed `lessonsUsage`, a null `lessons`, or a zero-lesson usage adds no
  line, so a lesson-less or older role payload paints the drawer exactly as today.
- docs/how-it-works.md: in the paragraph on notes and lessons, beside the sentence that
  `tumwater role <id>` shows the same two figures as the run prompt, add that the dashboard's
  role drawer shows them under its Lessons heading too.

**Files touched:** src/ui/gui/gui-client-drawer.ts, test/gui-client-drawer.test.ts,
docs/how-it-works.md.

**Acceptance criteria.**
- Given `/api/role?role=feature` returning `lessons` for L1 and L2 with
  `lessonsUsage: { lessons: 2, bytes: 137 }`, the painted `drawerrole` HTML holds both lesson
  rows followed by one line whose text is `Lessons store: 2 of 12 lessons, 137 of 2048
  bytes`, where 12 and 2048 are `ROLE_LESSONS_MAX_COUNT` / `ROLE_LESSONS_MAX_BYTES`.
- Given the same lessons with no `lessonsUsage`, a null `lessons`, `lessonsUsage: { lessons:
  0, bytes: 0 }`, or a usage whose `bytes` is a string or `NaN`, the drawer paints no usage
  line and does not throw.
- test/gui-client-drawer.test.ts's existing Lessons-section test still passes with its
  no-usage payload, and the new cases assert the line's exact text against the imported caps.
- `node scripts/tsc.mjs --incremental` and `test/gui-client-drawer.test.ts` pass.

**Do not:** change `rolePayload`, `RoleViewPayload`, `inspectLessonsLines`, the run prompt or
`notes-cli.ts`; add a server route or endpoint; recompute the byte figure in the browser.


## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
