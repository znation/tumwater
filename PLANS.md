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

### `tumwater-notes show` prints the lessons-store usage line between the lessons and the note, so a run reading its own store sees how full it stands (planned 2026-12-01 by the plan role; touches src/notes-cli.ts test/notes-cli.test.ts docs/how-it-works.md)

**Goal.** The run prompt, `tumwater role <id>`, the dashboard drawer and `tumwater-notes lesson
list` all name a lessons store's live lesson count and byte usage against its caps, and the
pending refusal plan adds the same line to a refused whole-store write. `tumwater-notes show` —
the command a run uses to read back the lessons it keeps, and the operator's fuller view of a
store — still prints only the lesson lines and the note, so the one view that shows the whole
store hides whether another lesson fits. Print the same
`lessons store: N of 12 lessons, B of 2048 bytes` line after the lessons and before the blank
line that separates them from the note.

**Approach.**
- src/notes-cli.ts `readLessonsText`: return the rendered lesson text together with
  `roleLessonUsage(store.lessons, store.nextId)` when the store holds at least one lesson, and no
  usage for an empty store. Keep the existing `readTextIfExists`/`parseRoleLessonsText` read, so a
  malformed or unreadable lessons file still throws and `cmdShow` still refuses with `could not
  read the lessons: <error>` and exit 1.
- `cmdShow` and `writeLessonsSection`: write the terminal-control-stripped lesson lines exactly
  as today, then, when the store holds at least one lesson, the usage line built from
  `ROLE_LESSONS_MAX_COUNT` and `ROLE_LESSONS_MAX_BYTES` with the same wording and spelling
  `lessonList` uses, then the blank separator and the note as today. An empty or missing store
  still prints no lessons section and no usage line. The usage line is generated text, not
  model-authored, so it needs no stripping; keep the stripping of the lesson text unchanged.
- Update the module and helper doc comments that say `show` prints the lessons then the note so
  they name the usage line, and add `show` to docs/how-it-works.md's sentence about the
  `tumwater-notes lesson` commands that print the live count and bytes.

**Files touched:** src/notes-cli.ts, test/notes-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a lessons file holding exactly the text `<!-- next: L3 -->\n- L1 (2026-11-13): first\n- L2
  (2026-11-14): second\n` and a note `Note body.\n`, `show` exits 0 and prints exactly the two
  lesson lines in file order, then `lessons store: 2 of 12 lessons, <B> of 2048 bytes\n`, then a
  blank line, then `Note body.\n`, where `<B>` is the UTF-8 byte length of that store text
  (marker and trailing newline included).
- With the same lessons and no note, `show` prints the lessons and usage line, then the same
  separating blank line it has always left (no stale note text appears).
- With a missing or empty lessons store, `show` prints only the note and no `lessons store:` line;
  with neither store nor note it prints nothing and exits 0.
- `show` never writes: after every case the lessons file and note file are byte-identical to
  their pre-run contents.
- `tumwater-notes lesson list` output, the run-prompt line, the role-view line, the dashboard
  drawer line and every refusal wording are unchanged.
- `node scripts/tsc.mjs --incremental` and `test/notes-cli.test.ts` pass.

**Do not:** change `roleLessonUsage`, `roleLessonsText`, `roleLessonLine`, the caps, `add`,
`replace`, `retire`, `lessonList`, the note read/write path, the stripping rules or the usage
wordings on any other surface; add a CLI flag, a `--json` field or a dashboard change.

### `tumwater role <id>` and the dashboard role drawer report the note's byte usage against its 4 KB cap, so an operator editing a note sees how much room is left (planned 2026-12-01 by the plan role; touches src/roles/role-view.ts src/roles/role-view-types.ts src/roles/role-render.ts src/ui/gui/gui-client-drawer.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** A role's note is capped at `ROLE_NOTES_MAX_BYTES` (4096 bytes): `tumwater-notes write`
and `saveRoleNote` refuse a longer note, and `tumwater status` warns only once a hand-edited note
grows past the read bound. The operator surfaces show the note text and when it was last saved,
but not how many bytes it holds, so an operator editing or clearing a note cannot tell how close
it stands to the refusal. Report the note's byte usage under the Notes section in `tumwater role
<id>` and in the dashboard role drawer, the same way the Lessons section already reports its
store's byte usage.

**Approach.**
- src/roles/role-view.ts "roleNoteAndSavedAt": return the note's UTF-8 byte length as
  `noteBytes`, `null` exactly when the note is `null` (missing, empty or whitespace-only), using
  `Buffer.byteLength(note, "utf8")` on the same text the payload carries. The director's early
  return also carries `noteBytes: null`. Thread the value through "notesAndWindowsOf"'s return
  type, `AssemblePayloadParams`, "contextFields" and "rolePayload"'s destructure/argument list.
- src/roles/role-view-types.ts: add `noteBytes: number | null` beside `noteSavedAt`, documented as
  the byte length of the note text the payload carries and null exactly when `notes` is null.
- src/roles/role-render.ts "inspectNotesLines": after the fenced note and before the existing
  `_Last saved …_` line, when `p.noteBytes !== null`, add
  `_Note: <noteBytes> of ${ROLE_NOTES_MAX_BYTES} bytes._` (import `ROLE_NOTES_MAX_BYTES` from
  "./role-notes-write.js"). A note-less role and the director render no new line, so their
  Notes section stays byte-identical to today.
- src/ui/gui/gui-client-drawer.ts "drawerRoleSection": read `view.noteBytes` as a non-negative
  integer and, when the drawer is showing a saved note (not the edit textarea), add one muted
  line `Note: <noteBytes> of ${ROLE_NOTES_MAX_BYTES} bytes` beside the existing "Last saved"
  line. A missing or malformed field, a note-less role, and the director add nothing, so those
  drawers stay as today.
- docs/cli.md's "Watch one role" row: in the clause naming the role's notes, say it reports the
  note's byte usage against the 4 KB cap. docs/how-it-works.md's role-notes paragraph: add one
  clause that `tumwater role <id>` and the dashboard drawer name the note's byte size against the
  cap, beside the existing lessons-usage sentence.

**Files touched:** src/roles/role-view.ts, src/roles/role-view-types.ts,
src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts,
test/gui-client-drawer.test.ts, docs/cli.md, docs/how-it-works.md.

**Acceptance criteria.**
- Given a feature note file holding exactly `the scheduler lives in team.ts\n` (31 UTF-8 bytes),
  `rolePayload(dir, "feature", …).noteBytes` is 31 and `renderRoleMarkdown` contains
  `_Note: 31 of 4096 bytes._` after the fenced note and before its `_Last saved …_` line.
- Given a note holding a two-byte character (for example `é\n`, 3 UTF-8 bytes), `noteBytes` is 3
  and the rendered usage line reads `_Note: 3 of 4096 bytes._`, so the figure is bytes, not
  characters.
- With an empty, whitespace-only or missing note, and for the director, `noteBytes` is null and
  the render contains no `Note:` usage line; the existing placeholder and no-note drawer output
  are unchanged.
- The dashboard drawer given a role payload with `notes` and `noteBytes: 31` renders
  `Note: 31 of 4096 bytes`; given `notes: null` or a payload without `noteBytes`, it renders no
  such line and keeps its current placeholder and "Last saved" behavior.
- `tumwater role <id> --json` carries the `noteBytes` field with the same value the text render
  uses; the note file is never written or modified by either surface.
- `node scripts/tsc.mjs --incremental`, `test/role-view.test.ts` and
  `test/gui-client-drawer.test.ts` pass.

**Do not:** change the note read/write path, `ROLE_NOTES_MAX_BYTES`, `validateRoleNote`,
`saveRoleNote`, the doctor `role notes` row or its status alert, the lessons fields or usage
lines, `tumwater-notes` output, or add a CLI flag or a new status field.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
