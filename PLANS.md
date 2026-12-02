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

### `tumwater role <id>` and the dashboard role drawer report a custom role's task length against its 4096-character prefill cap under `Find text`, so an operator editing `customRoles[].task` sees how much of every run's prefill it spends instead of discovering the cap only from a refused config load (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, and the unmerged `tumwater prompt --list` size entry, which takes src/inbox/ and the prompt row of docs/cli.md; this entry takes none of those and edits docs/cli.md's role row and docs/how-it-works.md's role-inspection paragraph; touches src/roles/role-render.ts src/ui/gui/gui-client-drawer-config.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** A custom role's `task` is capped at `CUSTOM_TASK_MAX_CHARS` (4096) because it rides into
that role's run prefill (src/config/config-schema.ts). `tumwater role <id>` already prints the
task verbatim as `## Find text`, and the dashboard drawer prints it as a `Find text` row, but
neither names its length, so an operator editing `tumwater.json` learns the cap only when
`validateConfig` refuses the file. Show the same `N of 4096 chars` usage line the
`## Instructions override` section and the drawer's instructions editor already show. The cap
is measured the way validation measures it, in UTF-16 code units (`text.length`).

**Approach.**
- `renderRoleMarkdown` (src/roles/role-render.ts) currently splices `fencedOrNone("Find text",
  p.find, …)`. Add a small `findSection(p)` that, when `p.custom` is true and `p.find` is
  non-blank, emits `## Find text`, a blank line, `task: <p.find.length> of
  ${CUSTOM_TASK_MAX_CHARS} chars`, a blank line, and then the existing fenced verbatim text.
  Every other case (a built-in role, the director's placeholder) keeps `fencedOrNone`'s exact
  output, so no existing rendering changes.
- `drawerConfigHtml` (src/ui/gui/gui-client-drawer-config.ts) renders the Find text row through
  `editableRow`, and when `view.custom` is true and `view.find` is non-empty appends the same
  usage sentence inside that row (a `settings-key` div after the clamped body, as the
  instructions editor's usage line is). Built-in roles and absent find text render the row byte
  for byte as today.
- No payload or `--json` change: `custom` and `find` are already on `RoleViewPayload`, so the
  CLI and the drawer read the same document.
- docs/cli.md's `tumwater role <id>` row and docs/how-it-works.md's role-inspection paragraph
  (the notes/lessons sentence family) name the new usage line beside the existing instructions
  one.

**Acceptance criteria.**
- With `customRoles: [{ name: "greeter", task: "Say hello to the project." }]`, `tumwater role
  greeter` prints, between `## Find text` and its fenced text, the line `task: 25 of 4096 chars`.
- `tumwater role clean` and `tumwater role feature` (built-in find texts) print no such line,
  and the director's `Find text` placeholder is unchanged.
- The dashboard drawer's Configuration section for that custom role shows the same `task: 25 of
  4096 chars` sentence inside its `Find text` row; a built-in role's row is unchanged.
- `tumwater role greeter --json` gains no new key.
- The existing role-view and drawer tests pass, plus new cases for a custom role's line and a
  built-in role's absence of it.

### `tumwater prompt --list` names each queued prompt's length against the 4096-character prefill cap, so an operator choosing which steering message to trim sees how much of the next run's prefill each one spends instead of reading only its 80-character preview (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, and the in-flight lesson-size entry, which takes src/roles/role-notes-write.ts, src/notes-cli.ts, test/role-lessons.test.ts, test/notes-cli.test.ts and docs/how-it-works.md's role-notes paragraph; neither names src/inbox/, test/prompt-commands.test.ts, test/cli-prompt-queue.test.ts, test/cli-prompt-follow.test.ts or docs/cli.md's prompt row; touches src/inbox/inbox.ts src/inbox/prompt-commands.ts test/prompt-commands.test.ts test/cli-prompt-queue.test.ts test/cli-prompt-follow.test.ts docs/cli.md)

**Goal.** Every queued steering prompt is capped at 4096 characters by `DIRECTOR_PROMPT_MAX_CHARS`
(src/inbox/inbox-submit.ts, the same cap as the brief) so it cannot ride into a run's prefill
unbounded. `tumwater prompt --list` prints each prompt's full text and its age or deferral, but
not its length, and the dashboard composer's live counter only sees a prompt while it is being
typed. Add each queued prompt's character count against the cap to the list's prose line and its
`--json` row, so an operator deciding which steering message to trim or split can see its size
without opening each one. The queued text, the queue files, the submit and edit rules, the
`--show` prose, and the dashboard are unchanged; this is a listing change.

**Approach.**
- src/inbox/inbox.ts: `QueuedListRow` gains `chars: number`, documented as
  `text.length` — UTF-16 code units, the unit `promptLengthProblem` caps (not UTF-8 bytes) —
  computed in `queuedListRows`'s `record` from the marker-stripped text it already stores.
- `renderQueuedList(rows, now, maxChars)` gains a third `maxChars` parameter and appends
  `` ` [${p.chars} of ${maxChars} chars]` `` after the existing `queuedAgeSuffix(...)` on each
  numbered line, so an aged line reads `1. first task (queued 2m ago) [10 of 4096 chars]` and an
  unstamped hand-placed line reads `1. hand placed [11 of 4096 chars]`. Empty rows still render
  the empty string.
- src/inbox/prompt-commands.ts: `promptListFrame` passes `DIRECTOR_PROMPT_MAX_CHARS` as the new
  argument (import it from `./inbox-submit.js` beside `imagePromptGuidance`). `--show`'s prose
  header keeps `queuedAgeSuffix` alone; its `--json` row gains `chars` because it prints the same
  `QueuedListRow`.
- test/prompt-commands.test.ts: extend the `queuedListRows`/`renderQueuedList` expectations with
  the bracket and pass the cap; add a direct case pinning a lesson whose text is `café` at
  `[4 of 4096 chars]` (4 UTF-16 units, not 5 bytes).
- test/cli-prompt-queue.test.ts and test/cli-prompt-follow.test.ts: update the list-line regexes
  to end in ` \[\d+ of 4096 chars\]$`, add `chars` to the `--list --json` deep-equal rows, and
  add one case asserting a hand-placed unstamped prompt still gets the bracket.
- docs/cli.md's `tumwater prompt --list` clause: after the wait-time sentence, say each line also
  names the prompt's length against the 4096-character cap.

**Acceptance criteria.**
- Given a queue holding `first task`, `tumwater prompt --list` prints
  `1. first task (queued 2m ago) [10 of 4096 chars]` (the age as that queue file stamps it).
- Given a hand-placed `2026-notes.md` holding `hand placed`, the list prints
  `1. hand placed [11 of 4096 chars]`, with no age suffix.
- Given a deferred prompt holding `later`, the list prints
  `1. later (delivers in 1h) [5 of 4096 chars]`.
- Given a prompt holding `café`, the list prints `[4 of 4096 chars]`, not `[5 of 4096 chars]`.
- `tumwater prompt --list --json` carries `chars` on every row (`10` for `first task`), and
  `tumwater prompt --show <n> --json` carries the same field on the row it prints; `--show`'s
  prose header and text are unchanged.
- `prompt --list -f`'s repainted frames carry the same bracket, and an empty queue still prints
  `every inbox is empty` / `{ prompts: [] }`.
- The updated test/prompt-commands.test.ts, test/cli-prompt-queue.test.ts and
  test/cli-prompt-follow.test.ts pass, and `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change the 4096 cap or its validation, count UTF-8 bytes instead of UTF-16 units,
change `prompt --show`'s prose, add fields to the dashboard's status payload or Inbox rows, or
change the queue file format, `--json` acknowledgements, or the cancel/edit/top/bottom output.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
