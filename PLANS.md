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

### `tumwater brief` and the dashboard's Brief card print the brief's length against its 4096-char cap, so an operator editing the brief sees how full it stands instead of discovering the cap from a refused save (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; touches src/brief/brief.ts src/cli/cli-brief-command.ts src/cli/cli-help-text.ts src/gui/gui-admin-endpoints.ts src/ui/gui/gui-client-settings.ts test/cli-brief-command.test.ts test/gui-endpoints.test.ts test/gui-client-settings.test.ts docs/cli.md)

**Goal.** The brief is capped at `BRIEF_TEXT_MAX_CHARS` (4096) and a write over it is refused
with `the new brief is N chars — shorten it to at most 4096: …`. But both read surfaces —
`tumwater brief` and the dashboard's Settings Brief card — show the text alone, so the operator
learns the cap only from a refused save. Print the brief's length against the same cap on both
reads, measured the same way the refusal measures it (`prompt.length`).

**Approach.**
- src/brief/brief.ts: `renderBrief` becomes `${brief.file}\nbrief: ${brief.prompt.length} of
  ${BRIEF_TEXT_MAX_CHARS} chars\n${brief.prompt}` (the constant is in this module). Update its
  doc comment to name the file, the usage line, then the text.
- src/cli/cli-brief-command.ts: import `BRIEF_TEXT_MAX_CHARS`; in the read form (`fileIdx < 0 &&
  !edit`), the `--json` object gains `chars: brief.prompt.length` and `maxChars:
  BRIEF_TEXT_MAX_CHARS` beside `file` and `prompt`. The `--file`/`--edit` JSON shapes stay
  `{ file, changed, committed }`.
- src/cli/cli-help-text.ts: the `tumwater brief [--json]` stanza says the read form prints the
  brief's length against the 4096-char cap and that `--json` carries `chars`/`maxChars`.
- src/gui/gui-admin-endpoints.ts: `handleBrief`'s 200 body gains `chars: brief.prompt.length` and
  `maxChars: BRIEF_TEXT_MAX_CHARS`; import the constant.
- src/ui/gui/gui-client-settings.ts: `fetchBrief` renders the textarea followed by `<div
  class='settings-key' id='brief-usage'>N of 4096 chars</div>` (`N` from `d.chars`, the cap from
  `d.maxChars`), then attaches an `input` listener to `#brief-text` that rewrites `#brief-usage`
  from `textarea.value.length` and the same cap, so an unsaved edit shows its length. The
  listener is attached once per card paint (the card is rebuilt on each open), like
  `gui-client-composer.ts`'s `updateCount`.
- docs/cli.md: extend the `tumwater brief [--json]` row with the usage line and the
  `chars`/`maxChars` JSON pair, and say the dashboard's Brief card shows the same count and
  updates as you type.
- Tests: test/cli-brief-command.test.ts's read-form deep-equal gains `chars`/`maxChars`;
  test/gui-endpoints.test.ts's `GET /api/brief` deep-equal gains them too; test/gui-client-settings.test.ts's
  fake `/api/brief` payload gains them and its fake DOM gains `brief-text` (with
  `addEventListener`) and `brief-usage` (with `textContent`), so the test can fire `input`.

**Acceptance criteria.**
- Given a brief whose prompt is exactly `Build a better thing.` (21 chars), `tumwater brief`
  exits 0 and prints the three lines `README.md`, `brief: 21 of 4096 chars`, `Build a better
  thing.` in that order.
- `tumwater brief --json` prints `{ file: "README.md", prompt: "Build a better thing.", chars:
  21, maxChars: 4096 }`; the existing deep-equal expectation in test/cli-brief-command.test.ts
  is updated to it.
- A prompt holding `é` (one UTF-16 code unit) prints `brief: 1 of 4096 chars`; a prompt holding
  one astral emoji (two UTF-16 code units) prints `brief: 2 of 4096 chars` — the same `.length`
  the over-cap refusal names, so the read and the refusal cannot disagree.
- `GET /api/brief` answers `{ file, prompt, chars, maxChars }` for the same brief; a repo with no
  prompt block still 404s.
- The dashboard Brief card renders the textarea followed by `21 of 4096 chars`, and firing the
  textarea's `input` after setting its value to 22 characters rewrites it to `22 of 4096 chars`
  without a save.
- An over-cap `tumwater brief --file` still refuses with the existing `the new brief is N chars —
  shorten it to at most 4096` message, and the `--file`/`--edit` JSON shapes are unchanged.
- test/cli-brief-command.test.ts, test/gui-endpoints.test.ts and
  test/gui-client-settings.test.ts pass, and `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change the cap or the `.length` measure, the refusal wording, the write paths
(`editBriefText`, `replaceBriefText`, `commitOperatorBacklogEdit`), the brief's read/truncation
rules, the `no-brief`/`brief-truncated` alerts, the textarea's rows/escaping, or the
`--file`/`--edit` JSON shapes.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
