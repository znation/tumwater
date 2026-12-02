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

### The dashboard role drawer's notes editor names the draft's UTF-8 byte size against the 4 KB cap as the operator types, so a note edited past `ROLE_NOTES_MAX_BYTES` is seen before Save refuses it (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; it overlaps the in-flight lesson-size entry only in test/gui-client-drawer.test.ts and docs/cli.md's role row / docs/how-it-works.md's role-notes paragraph, where that entry edits the Lessons-section case, the lessons clause of the role row and the lesson sentences, while this entry edits the Notes-section case and adds a notes-editor sentence; it takes no src/roles or src/notes-cli file; touches src/ui/gui/gui-client-drawer.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** The role drawer already names a saved note's byte size against the 4 KB cap
(`Note: 31 of 4096 bytes`, beside the read-only note), and the instructions editor beside it
shows `N of 4096 chars` and updates it as the operator types. The notes editor shows no count
at all: once Edit opens, the usage line disappears, so an operator replacing a long note learns
it is over the cap only when Save is refused. Add the same live usage line to the notes editor,
measured on the draft text in UTF-8 bytes (the unit `ROLE_NOTES_MAX_BYTES` caps) and updated on
input, so the size is visible before the save.

**Approach.**
- src/ui/gui/gui-client-drawer.ts: add a browser-scope `noteUsageText(text)` helper beside the
  other drawer helpers (near `diffPre`): `Note: <bytes> of <ROLE_NOTES_MAX_BYTES> bytes`, where
  bytes is `new TextEncoder().encode(String(text)).length` (the browser twin of the server's
  `Buffer.byteLength(note, "utf8")`). Its doc comment says it measures the draft, and is the
  live twin of the read-only line's server `noteBytes` figure.
- `drawerRoleSection`'s editing arm (the `noteEditing` branch that builds `#noteedittext` and
  Save/Discard): append `<div class='settings-key' id='note-usage'>` with
  `noteUsageText(noteEditing.text)` after the textarea and before the Save row, mirroring the
  instructions editor's `#instructions-usage` placement. The non-editing arm keeps today's
  read-only `Note: <noteBytes> of <ROLE_NOTES_MAX_BYTES> bytes` line unchanged, and keeps
  rendering nothing for a missing or malformed `noteBytes`.
- The drawer's existing `input` listener (the one that rewrites `#instructions-usage`): add a
  branch for `ev.target.id === "noteedittext"` that writes `noteUsageText(ev.target.value)` into
  `#note-usage`'s `textContent` when present. Update only that element, never re-render the
  drawer, so the cursor and selection stay put.
- test/gui-client-drawer.test.ts: extend "the drawer's Notes section offers Edit and Clear with
  a note..." (or add a case beside it): open Edit for a `first note` payload, assert the editor
  carries `<div class='settings-key' id='note-usage'>Note: 10 of 4096 bytes</div>`, dispatch an
  `input` event on `noteedittext` with `café` (4 characters, 5 UTF-8 bytes), assert
  `#note-usage` reads `Note: 5 of 4096 bytes`, and assert the textarea still holds the typed
  text (the input listener did not repaint). Keep the existing "Note: 31 of 4096 bytes"
  read-only case unchanged.
- docs/how-it-works.md: in the role-notes paragraph that already says the drawer names the
  note's byte size beside the note, add that its notes editor shows the draft's byte size
  against the same 4 KB cap and updates it as you type, like the instructions editor.
- docs/cli.md's `Watch one role` row: in the clause that says the dashboard role drawer edits or
  clears the notes the same way, add that the notes editor shows the draft's byte size against
  the 4 KB cap as you type.

**Acceptance criteria.**
- Given a role with a note and the drawer's Edit opened, the editor shows
  `Note: <N> of 4096 bytes` for that note's current text, where N is its UTF-8 byte length, in
  the same position the instructions editor puts `#instructions-usage`.
- Given the editor open, typing `café` (4 characters, 5 UTF-8 bytes) rewrites the line to
  `Note: 5 of 4096 bytes`, not `4`, and the textarea keeps the typed text (no repaint closes or
  resets the edit).
- Typing past 4096 bytes rewrites the count to the over-cap figure; Save keeps its existing
  refusal wording and behavior (this entry changes no save path).
- Outside the editor, the read-only `Note: 31 of 4096 bytes` line beside a saved note is
  unchanged, and a payload with `notes: null` or no/malformed `noteBytes` still shows no usage
  line.
- test/gui-client-drawer.test.ts's existing notes, lessons, instructions and note-byte cases
  pass beside the new assertions.

**Do not.** Change `ROLE_NOTES_MAX_BYTES`, the role payload's `noteBytes`, or the note write
path; count UTF-16 characters instead of UTF-8 bytes; repaint the whole drawer on each
keystroke; or add a live count to the read-only note (the server figure stays its source).

### `tumwater-team status` names the new-project bootstrap's progress in its header — `bootstrap: 2/5 plans done` — so a run reading its team sees maintenance roles held on purpose instead of idle for no stated reason (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md, and the dashboard notes-editor entry, which takes src/ui/gui/gui-client-drawer.ts, test/gui-client-drawer.test.ts, docs/cli.md and docs/how-it-works.md's role-notes paragraph; the header already carries the running build's `buildText` fragment from the recent build-header entry, and this adds the bootstrap fragment beside it; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater status` and the dashboard name the new-project bootstrap while it holds
maintenance roles (`bootstrap: 2/5 plans done`, `bootstrapBadge` in src/ui/badges.ts), but
`tumwater-team status` — the read-only view a run uses to see its own team — does not. A run on
a fresh project sees those roles idle and cannot tell a deliberate bootstrap hold from a
stalled or disabled team, so its header should carry the same fragment the status header
shows, after the running build and before main's check.

**Approach.**
- src/team-cli.ts: import `bootstrapBadge` beside `buildBadge`/`mainCheckBadge` from
  `./ui/badges.js`. In `statusLines` the header's build fragment is already
  `${build ? ` · ${build}` : ""}` between `${quiet}` and ` · ${mainCheckText(...)}`; insert
  `${bootstrapBadge(snap.bootstrap)}` immediately after that build fragment and before the
  main-check separator. The badge already carries its leading ` · ` and returns `""` when
  `snap.bootstrap` is undefined (no configured bootstrap, or the latch has completed it), so a
  project without an active bootstrap prints today's header byte for byte, with no doubled
  separator. The snapshot's `bootstrap` (filled by `bootstrapStatus` in
  src/status/status-data.ts) is present only while the hold is active.
- Use the badge's own wording rather than a new one, so `tumwater status`, the dashboard sidebar
  and `tumwater-team status` name bootstrap progress identically. Do not add role-row hold
  labels in this change.
- Update the module docblock's `status` subcommand description and the `USAGE` status line to
  say the header names bootstrap progress while the hold is active.
- test/team-cli.test.ts: `fixtureTeam` calls `initProject` on a fresh root, so its config
  carries `bootstrap: { untilPlansDone: 5 }` and PLANS.md has no done plans. Update the first
  test's header assertion to `^team: stopped · bootstrap: 0/5 plans done · main check not run
  yet`, and keep its `merge queue: 1` suffix assertion. Add a test that appends two `### `
  headings under PLANS.md's `## Done` and asserts the header reads
  `bootstrap: 2/5 plans done`. Add a test that removes the `bootstrap` key from the fixture's
  loaded config and writes it back (`loadConfig`, `delete cfg.bootstrap`, `writeConfig`) and
  asserts the first line is `team: stopped · main check not run yet` with no `bootstrap:`
  substring — today's output.
- docs/how-it-works.md: in the `tumwater-team status` parenthetical, after the running build
  and before main's check, name the new-project bootstrap's progress
  (`bootstrap: 2/5 plans done`) while it holds maintenance roles.

**Acceptance criteria.**
- Given a fresh initialized project with `bootstrap.untilPlansDone` 5 and no done plans, the
  first line of `tumwater-team status` begins
  `team: stopped · bootstrap: 0/5 plans done · main check not run yet`, and the
  `merge queue:` suffix still ends the line.
- After two plan headings are added under PLANS.md's `## Done`, the same line names
  `bootstrap: 2/5 plans done`.
- Given a config with no `bootstrap` key (or a completed latch), the first line carries no
  `bootstrap:` text and is byte-identical to today's first line.
- `tumwater-team runs` output is unchanged, and `tumwater-team status` still writes nothing
  under the team root (the INV-CS2 read-only guarantee).
- test/team-cli.test.ts's existing header, pause, quiet-hours, main-check, run and read-only
  cases pass beside the new bootstrap cases.

**Do not.** Change the bootstrap gate, its latch, `bootstrapBadge`, `tumwater status` or the
  dashboard; add a role-row hold label; read `tumwater.json` or the latch directly in
  src/team-cli.ts (use the snapshot's `bootstrap`); or print the bootstrap fragment while the
  hold is inactive.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
