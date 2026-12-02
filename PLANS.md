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

### The dashboard's Inbox tab names each queued prompt's length against the 4096-character prefill cap, the browser twin of `tumwater prompt --list`, so an operator choosing which steering message to trim sees how much of the next run's prefill it spends instead of only its 80-character preview (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md, and the `tumwater role <id>` task-length entry, which takes src/roles/role-render.ts, src/ui/gui/gui-client-drawer-config.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row; neither names the files below, and this entry edits docs/how-it-works.md's Inbox-tab sentence, a different paragraph; touches src/inbox/inbox.ts src/status/status-inbox.ts src/status/status-types.ts src/status/status-data.ts src/ui/status-payload.ts src/ui/gui/gui-client-model.ts src/ui/gui/gui-client-backlog.ts test/status-inbox.test.ts test/status-data-inbox.test.ts test/status-payload.test.ts test/gui-client-team.test.ts test/fixtures/status-fixtures.ts docs/how-it-works.md)

**Goal.** `tumwater prompt --list` now prints each queued steering prompt's length as
`[N of 4096 chars]` (`DIRECTOR_PROMPT_MAX_CHARS`, measured in UTF-16 code units), but the
dashboard's Inbox tab still shows only the 80-character preview, its role, and its age or
delivery countdown. Add the same length against the cap to each Inbox row's metadata, so an
operator deciding which queued message to trim can see the cost from the page instead of
rerunning the CLI.

**Approach.**
- src/inbox/inbox.ts: `QueuedPromptEntry` gains `chars: number`, and `queuedRolePromptEntries`
  fills it from the full cached text (`e.text.length`, before `promptPreview` truncates), the
  same measurement `promptLengthProblem` and `prompt --list` use. Update its doc comment.
- src/status/status-inbox.ts: `InboxCollectResult` gains `inboxChars: number[]`, returned as
  `queued.map((e) => e.chars)` in parallel with `inboxPrompts`; the per-role entries carry the
  new field through unchanged.
- src/status/status-types.ts: `StatusSnapshot` gains `inboxChars: number[]` beside
  `inboxNotBefore` (one comment naming its parallel order and unit), and the
  `roleInboxPrompts` entry shape gains `chars: number`.
- src/status/status-data.ts: destructure `inboxChars` from `collectInboxes` and pass it through
  `snapshotInboxFields`.
- src/ui/status-payload.ts: `inboxFields` forwards `inboxChars`; `roleInboxPrompts` already
  rides whole, so its entries' `chars` needs no extra field.
- src/ui/gui/gui-client-model.ts: `queuedPrompts` copies `chars` onto every row — the director's
  from `(d.inboxChars || [])[i] ?? null`, each role's from `e.chars ?? null`.
- src/ui/gui/gui-client-backlog.ts: import `DIRECTOR_PROMPT_MAX_CHARS` and interpolate it as
  `INBOX_PROMPT_MAX` (the composer already owns `PROMPT_MAX` in the shared browser scope, so a
  second `PROMPT_MAX` would collide). When a row's `chars` is a finite number, append
  ` · N of 4096 chars` to the end of its `li-meta` span, after the existing role/age or
  delivery-countdown text; otherwise render the meta exactly as today. Keep the new suffix
  outside the search text, like the existing age metadata.
- docs/how-it-works.md: the Inbox-tab sentence ("lists each queued prompt and how long it has
  waited") also names the prompt's length against the 4096-character prefill cap.

**Acceptance criteria.**
- Given a queued director prompt `hello` (5 UTF-16 units), `/api/status` (and
  `tumwater status --json`) carries `inboxChars: [5]` parallel to `inboxPrompts`, and the
  Inbox tab's row metadata ends with ` · 5 of 4096 chars`.
- Given a queued prompt `café` for role `clean`, `roleInboxPrompts.clean[0].chars` is `4` (not
  `5` bytes), and that role's Inbox row metadata ends with ` · 4 of 4096 chars`.
- A deferred prompt keeps its `delivers in <duration>` text and appends the same suffix after
  it; a hand-placed queue file with no enqueue stamp keeps its row and gains the suffix.
- A row whose payload has no `chars` (an older document or a fixture that omits it) renders
  exactly the markup it renders today, with no suffix.
- `tumwater status --json` gains only the `inboxChars` array and each role-inbox entry's
  `chars`; every existing key keeps its value, and no CLI text output changes.
- The existing status-inbox, status-data-inbox, status-payload and dashboard backlog tests pass
  after their expected `roleInboxPrompts` objects gain `chars`, plus new cases for a director
  row, a role row, a deferred row, and a row with no `chars`.

### `tumwater role <id>` and the dashboard role drawer name each lesson's own text size in UTF-8 bytes beside the line's Retire, so an operator curating a full lessons store sees which lesson to drop without switching to `tumwater-notes lesson list` (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md, and the Inbox-size entry, which takes src/inbox/, src/status/status-inbox.ts, src/status/status-types.ts, src/status/status-data.ts, src/ui/status-payload.ts, src/ui/gui/gui-client-model.ts, src/ui/gui/gui-client-backlog.ts, test/status-*.test.ts, test/gui-client-team.test.ts, test/fixtures/status-fixtures.ts and docs/how-it-works.md's Inbox sentence; neither names the files below, and this entry edits docs/how-it-works.md's role-notes paragraph rather than its Inbox sentence; touches src/roles/role-notes-write.ts src/roles/role-view.ts src/roles/role-view-types.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** `tumwater-notes lesson list` and `tumwater-notes show` now print each lesson as
`- L1 (2026-11-13): text (N bytes)` through `roleLessonListLine`, but `tumwater role <id>` and
the dashboard role drawer still render the canonical line without a size. Those are the two
surfaces that carry the per-lesson Retire, so an operator deciding which lesson to drop sees
only the store total and must run the notes command to compare lessons. Show the same per-line
UTF-8 byte size there, measured on the lesson's text (the per-lesson cap's unit), not on the
rendered line.

**Approach.**
- src/roles/role-view.ts: in `roleLessons`, render the store's lessons with
  `store.lessons.map(roleLessonListLine).join("\n")` (import `roleLessonListLine` from
  role-notes-write.ts) instead of `roleLessonsText`. Extend its doc comment to say each line now
  names its own text's UTF-8 byte size, the same lines `tumwater-notes lesson list` prints. The
  `lessonsUsage` figure keeps coming from `roleLessonUsage` and stays unchanged.
- src/roles/role-notes-write.ts: correct the doc comments that become stale — `roleLessonsText`
  is now the run prompt's canonical form only, and `roleLessonListLine` is the listing form the
  notes commands and the role view share. Do not change either function's output; only comments.
- src/roles/role-view-types.ts: extend the `lessons` field's doc comment to say each line ends
  with its text's UTF-8 byte count, the figure `tumwater-notes lesson list` and the dashboard
  drawer show beside the Retire.
- docs/how-it-works.md: in the role-notes paragraph that says `tumwater role <id>` and the
  dashboard drawer show the lessons store's two figures, add that each listed lesson also names
  its own text size in UTF-8 bytes, as `tumwater-notes lesson list` does.
- docs/cli.md: in the `tumwater role <id>` row, extend the lessons clause to say each lesson
  line names its own text size in UTF-8 bytes, beside the store's count and byte usage.
- test/role-view.test.ts: update the two `p.lessons` expectations to the sized lines (e.g.
  `- L1 (2026-11-12): first lesson (12 bytes)`), and add a case whose lesson text is `café`
  (4 characters, 5 UTF-8 bytes) asserting the line ends `(5 bytes)`, not `(4 bytes)`.
- test/gui-client-drawer.test.ts: give the Lessons-section fixtures sized lines and assert the
  painted row text carries `(12 bytes)` while `data-arg='feature:L1'` still arms L1's Retire.

**Acceptance criteria.**
- Given a feature lessons file with `- L1 (2026-11-12): first lesson` (the text `first lesson`
  is 12 UTF-8 bytes), `tumwater role feature` prints `- L1 (2026-11-12): first lesson (12 bytes)`
  under `## Lessons`, and `/api/role?role=feature` returns the same string in `lessons`.
- Given a lesson whose text is `café` (4 characters, 5 UTF-8 bytes), both surfaces render it
  ending `(5 bytes)`, and a `roleLessonUsage` store total is unchanged.
- The dashboard role drawer paints that sized lesson line as its row text and keeps the row's
  two-click Retire keyed to the lesson id, so the size does not break the Retire.
- A role's stored lessons file and its next-run `<role-lessons>` prompt block keep today's
  unsized canonical lines byte for byte; only the two operator listings gain the suffix.
- The role-view and drawer tests pass after their expected lines gain sizes, plus the new
  `café` case.

**Do not.** Add the size to the stored lessons file or to `roleLessonsText` (the run prompt's
canonical block), count the rendered line or the store total instead of the lesson text, or
change the 300-byte per-lesson cap.


## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
