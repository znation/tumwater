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

### `tumwater-team status` names the build the team is running and how far main has moved past it, so a run reading its team sees which harness code is live instead of inferring it from the source it just read (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md, and the in-flight lesson-size entry, which takes src/roles/role-notes-write.ts, src/roles/role-view.ts, src/roles/role-view-types.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts, docs/cli.md and docs/how-it-works.md's role-notes paragraph; neither names src/team-cli.ts, test/team-cli.test.ts or docs/invariants.md, and this entry edits docs/how-it-works.md's `tumwater-team` sentence, a different sentence; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md docs/invariants.md)

**Goal.** Every operator surface that names which harness is running goes through `buildBadge`
and `buildLabel` — `tumwater status`'s header, the dashboard sidebar's Version row, `doctor`'s
running line, and `tumwater start`'s banner (INV-A8) — but `tumwater-team status`, the read-only
view a run uses to see its own team, names no build at all. A run that inspects the source on
disk cannot tell whether the harness executing it was compiled from that same commit, and a run
that files a bug or a plan cannot quote the build it saw it on. Add the same build fragment the
status header already carries to the team header, after the quiet-hours window and before main's
check, so a run and an operator read one wording for the build.

**Approach.**
- src/team-cli.ts: import `buildBadge` alongside the other badges it already imports. Add a
  module-private `buildText(snap, now)` beside `mainCheckText`: `buildBadge(snap.build, now)`
  with its leading `, ` stripped (the same composition `mainCheckText` uses for its ` · `), and
  `""` when that leaves nothing, so a stamp-less dist adds no separator. Its doc comment says it
  is the run's twin of `statusHeaderLine`'s build fragment (`buildBadge` is the one home of the
  staleness, update-waiting and restart suffixes).
- `statusLines`' header: put `${buildText(snap, now)}` after `${quiet}` and before
  ` · ${mainCheckText(...)}`. The snapshot already carries `build` only while the orchestrator
  marker says the team is running (`snapshotRunFields` in src/status/status-data.ts), so a
  stopped team's header is byte-identical to today and no extra guard is needed.
- test/team-cli.test.ts: add cases that write an orchestrator marker with
  `writeOrchestratorMarker(root, [], { build })` (the helper already passes `build` through): a
  checkout build `{ sha: "a".repeat(40), builtAt }` makes the first line start
  `team: running · build aaaaaaaa · main check`; a release build with `release: "0.13.1"` names
  `version 0.13.1 (build aaaaaaaa)`; a `stale: true, aheadCommits: 2` build carries
  `— update available (2 commits)`; a running marker with no build prints the header it prints
  today, with no doubled separator. Leave the existing stopped-team header assertion unchanged.
- docs/how-it-works.md: in the `tumwater-team status` parenthetical, after the quiet-hours
  window, name the running build — `build a1b2c3d4`, or `version 0.13.1 (build a1b2c3d4)` for a
  release install — with the same update/staleness/restart suffixes `tumwater status` shows.
- docs/invariants.md: in INV-A8, add `tumwater-team status` to the surfaces the guarantee names,
  `src/team-cli.ts` (`buildText`, `statusLines`) to Binds, and the new test names to Pinned by.

**Acceptance criteria.**
- Given a running team whose orchestrator marker carries `build: { sha: "a".repeat(40),
  builtAt }` and no release, the first line of `tumwater-team status` begins
  `team: running · build aaaaaaaa · main check`.
- Given the same build with `release: "0.13.1"`, the line names
  `version 0.13.1 (build aaaaaaaa)` instead of `build aaaaaaaa`.
- Given a build with `stale: true, aheadCommits: 2`, the line carries
  `— update available (2 commits)` after the stamp.
- A stopped team, and a running team whose marker carries no build stamp, print the same first
  line as today, byte for byte, with no empty separator where the build would ride.
- `tumwater-team runs` output is unchanged, and `tumwater-team status` still writes nothing
  under the team root (the INV-CS2 read-only guarantee).
- test/team-cli.test.ts's existing cases pass beside the new build cases.

**Do not.** Read git or the dist's stamp file directly in src/team-cli.ts (use the snapshot's
`build` only), change `tumwater status` or the dashboard's rendering, add the build to
`tumwater-team runs`, or print the whole 40-character sha.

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

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
