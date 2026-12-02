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

### `tumwater-notes lesson list` and `tumwater-notes show` name each lesson's own text size in UTF-8 bytes against the 300-byte per-lesson cap, so a role at the 12-lesson / 2 KB store cap sees which lesson to retire instead of guessing (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the `tumwater-team status` quiet-hours entry, which takes src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` paragraph, and the Settings Principles card entry, which takes src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-settings.ts, test/gui-endpoints.test.ts, test/gui-client-settings.test.ts and docs/how-it-works.md's Settings paragraph; this entry takes none of those files and edits docs/how-it-works.md's role-notes paragraph; touches src/roles/role-notes-write.ts src/notes-cli.ts test/role-lessons.test.ts test/notes-cli.test.ts docs/how-it-works.md)

**Goal.** A role's lessons store is capped at 12 lessons, 2048 bytes for the whole file and
300 bytes for one lesson's text. `tumwater-notes lesson list` and `tumwater-notes show` print
each lesson's canonical line and one store-wide usage line, so a role at or past a cap sees how
full the store stands but not which lesson to retire. Add each lesson's own text size to both
listings, measured in UTF-8 bytes against the 300-byte per-lesson cap — the same number
`validateRoleLesson` checks — so a run choosing a lesson to replace or retire can see which
ones are large. The store file, the run prompt's `<role-lessons>` block, `tumwater role <id>`
and the dashboard role drawer keep their exact current shape; this is a listing change for the
notes command only.

**Approach.**
- src/roles/role-notes-write.ts: add `export function roleLessonListLine(l: RoleLesson): string`
  returning `` `${roleLessonLine(l)} (${Buffer.byteLength(l.text, "utf8")} bytes)` ``. Its doc
  comment says it is the display-only listing form the notes command uses: it keeps
  `roleLessonLine`'s canonical line as its prefix, and its number is the lesson text's own
  UTF-8 bytes (the per-lesson cap's unit), not the rendered line or the store total. Leave
  `roleLessonLine`, `roleLessonsText`, `renderRoleLessons` and `parseRoleLessons` untouched, so
  the stored file and the prompt/role-view renderings cannot drift.
- src/notes-cli.ts: import `roleLessonListLine`; render `show`'s lessons section with
  `store.lessons.map(roleLessonListLine).join("\n") + "\n"` in `readLessonsText`, and write
  `roleLessonListLine(l)` in `lessonList`'s loop. Update both functions' doc comments to say a
  listed lesson also names its own text size. The usage line, terminal-control stripping and
  empty-store behavior stay as they are.
- test/role-lessons.test.ts: one case for `roleLessonListLine`, worked out from the format: a
  lesson `{ id: "L2", date: "2026-11-13", text: "a durable lesson" }` renders
  `- L2 (2026-11-13): a durable lesson (16 bytes)`, and the same lesson with text `café`
  (4 characters, 5 UTF-8 bytes) renders `(5 bytes)`.
- test/notes-cli.test.ts: update the two exact-output `lesson list`/`show` expectations to
  carry `(5 bytes)` for `first` and `(6 bytes)` for `second`, keep their store-usage lines as
  they are, and assert the lessons file on disk still holds the unsized canonical lines. Add a
  list case whose lesson text is `café` and assert `(5 bytes)`.
- docs/how-it-works.md's role-notes paragraph: in the sentence describing `lesson list` and
  `show`, say each listed lesson also names its own text's UTF-8 byte size against the
  300-byte per-lesson cap, so a role at the store cap can pick the lesson to retire.

**Acceptance criteria.**
- Given the store `<!-- next: L3 -->\n- L1 (2026-11-13): first\n- L2 (2026-11-14): second\n`,
  `tumwater-notes lesson list` prints `- L1 (2026-11-13): first (5 bytes)\n- L2 (2026-11-14):
  second (6 bytes)\n` followed by the unchanged store usage line.
- `tumwater-notes show` prints those same two sized lines before the same usage line, then a
  blank line and the note as today.
- A lesson whose text is `café` lists `(5 bytes)`, not `(4 bytes)`.
- A lesson-less store still prints nothing from `lesson list`, and `show` with no lessons
  store and no note still prints nothing.
- The lessons file on disk after `lesson add`/`replace` still holds the canonical
  `- L<n> (YYYY-MM-DD): <text>` lines with no size suffix, and the run prompt's
  `<role-lessons>` block, `tumwater role <id>`'s Lessons section and the dashboard role
  drawer are unchanged.
- `test/notes-cli.test.ts` and `test/role-lessons.test.ts` pass, and
  `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change `roleLessonLine`, `roleLessonsText`, `renderRoleLessons`, `parseRoleLessons`,
`validateRoleLesson`, the 300-byte/2048-byte/12-lesson caps, the store file format, the run
prompt, `tumwater role <id>`, the dashboard role drawer, the doctor `role notes` row, the
status payload's `roleLessonsOverCap`, or add a `--json` flag or any other option.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
