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

### `tumwater-notes lesson list` reports the store's live lesson count and byte size (planned 2026-12-01 by the plan role; touches src/notes-cli.ts test/notes-cli.test.ts docs/how-it-works.md)

**Goal.** A run that wants to add a lesson can see how much room its store has before composing
one, but today only the run prompt's `<role-lessons>` lead carries the figure; the
`tumwater-notes lesson list` command the refusal messages point at prints only the stored lines.
A role that runs it, or an operator debugging a shim invocation, still has to pipe through
`wc -c` to learn whether another lesson fits. Print the same live figure after the lessons, from
the same `roleLessonUsage` the prompt uses, so the two cannot disagree.

**Approach.**
- src/notes-cli.ts `lessonList`: read the whole store (`readRoleLessons(lp)` already returns
  `{ nextId, lessons }`), print the lesson lines exactly as today, then, when the store holds at
  least one lesson, print one usage line built from `roleLessonUsage(store.lessons, store.nextId)`
  and `ROLE_LESSONS_MAX_COUNT` / `ROLE_LESSONS_MAX_BYTES` (imported from
  `./roles/role-notes-write.js`): `lessons store: N of 12 lessons, B of 2048 bytes`. Keep an
  empty or missing store printing nothing, so today's empty-output contract is unchanged. Update
  the module doc comment's `lesson list` line and the function's doc comment.
- No change to `show`, `add`, `replace`, `retire`, the JSON surfaces, or the run prompt.
- docs/how-it-works.md: add the count and byte clause to the sentence about the
  `tumwater-notes lesson` commands, so the docs match what the command prints.

**Files touched:** src/notes-cli.ts, test/notes-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- For a store whose text is the marker line `<!-- next: L3 -->` then the two lesson lines
  `- L1 (2026-11-13): first` and `- L2 (2026-11-14): second`, each ending in a newline,
  `tumwater-notes lesson list` exits 0, prints the two lesson lines in file order, then exactly
  `lessons store: 2 of 12 lessons, <B> of 2048 bytes\n`, where `<B>` is the UTF-8 byte length of
  that store text (marker and trailing newline included).
- A store holding 12 lessons prints `12 of 12`; an empty or missing store still prints nothing
  and exits 0.
- `lesson list` given an extra id still refuses with the usage text and exit 1; `show` on a
  store with lessons prints the same lessons-then-note bytes as today (its existing test stays
  green).
- `node scripts/tsc.mjs --incremental` and `test/notes-cli.test.ts` pass.


### `tumwater role <id>` reports its lessons store's count and byte usage under the Lessons section (planned 2026-12-01 by the plan role; touches src/roles/role-view.ts src/roles/role-view-types.ts src/roles/role-render.ts test/role-view.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** `tumwater role <id>` shows a role's lessons verbatim, but not how full that store is.
The run prompt's `<role-lessons>` lead already names the count and bytes against the caps
(`roleLessonUsage` in src/roles/role-notes-write.ts, reported by `run-prompt.ts`), and
`tumwater doctor`'s `role notes` row warns only once a store is already over them. An operator
inspecting a role therefore cannot see that its next `lesson add` is about to be refused without
counting the lines or piping a file through `wc -c`. Show the same figures on the operator
surface, from the same parsed store, so the role view, the run prompt and a refusal cannot
disagree.

**Approach.**
- src/roles/role-view.ts: have `roleLessons` keep the parsed store it already reads instead of
  discarding it. Return `{ text: string; usage: RoleLessonUsage } | null` — `text` is
  `roleLessonsText(store.lessons)` as today and `usage` is `roleLessonUsage(store.lessons,
  store.nextId)` (imported from `./role-notes-write.js`). `notesAndWindowsOf` returns
  `lessons` (the text) and `lessonsUsage` (the figures) beside it; `contextFields` adds
  `lessonsUsage` to the payload only when it is non-null, so a lesson-less role's `--json`
  document gains no key and stays as it is. `assemblePayload`'s key order is unchanged apart
  from the added field.
- src/roles/role-view-types.ts: add the optional `lessonsUsage?: { lessons: number; bytes:
  number }` field beside `lessons`, documented as the same count and whole-file byte figure
  `roleLessonUsage` reports (marker line included), present exactly when `lessons` is non-null
  and absent for the director, which has no lessons.
- src/roles/role-render.ts: `inspectLessonsLines` appends one italic line after the closing
  fence, built from `p.lessonsUsage` and the imported `ROLE_LESSONS_MAX_COUNT` /
  `ROLE_LESSONS_MAX_BYTES`: `_Lessons store: N of 12 lessons, B of 2048 bytes._`. A role with
  no lessons (`p.lessons === null`) still gets no section and no line.
- docs/cli.md: in the `Watch one role` row's description of what the view shows, add the
  lessons store's count and byte usage beside the lessons. docs/how-it-works.md: in the
  paragraph that explains a run sees how full its own lessons store stands, add that
  `tumwater role <id>` shows the same two figures, so the operator and the run read one
  number.

**Files touched:** src/roles/role-view.ts, src/roles/role-view-types.ts,
src/roles/role-render.ts, test/role-view.test.ts, docs/cli.md, docs/how-it-works.md.

**Acceptance criteria.**
- Given a `feature` store whose text is the marker line `<!-- next: L3 -->` then `- L1
  (2026-11-12): first` and `- L2 (2026-11-13): second`, each line ending in a newline,
  `tumwater role feature` prints the Lessons fence as today, then exactly `_Lessons store: 2
  of 12 lessons, <B> of 2048 bytes._`, where `<B>` is the UTF-8 byte length of that store text
  (marker and trailing newline included). `tumwater role feature --json` carries
  `"lessonsUsage": {"lessons": 2, "bytes": <B>}`.
- A role with no lessons file, and the director, render no Lessons section and no usage line;
  their `--json` object has no `lessonsUsage` key.
- A corrupted lessons file (a lesson line with no next-id marker) still degrades to no Lessons
  section, no usage field and exit 0, never a throw.
- A store holding 12 lessons prints `12 of 12 lessons`; a hand-edited store whose rendered
  bytes exceed 2048 prints the actual byte figure, not a clamped one.
- `node scripts/tsc.mjs --incremental` and `test/role-view.test.ts` pass.

**Do not:** change `roleLessonsText`, `roleLessonUsage`, `readRoleLessons` or the run prompt;
change the Lessons section's rendered lesson text; add a dashboard drawer change (the drawer
keeps ignoring the extra payload field).

## Done
