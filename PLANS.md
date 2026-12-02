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

### `tumwater role <id>` and the dashboard role drawer's instructions editor report the standing instructions' length against the 4096-char cap, so an operator editing them sees how full they stand instead of discovering the cap from a refused save (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which touches only test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md; touches src/roles/role-render.ts src/ui/gui/gui-client-drawer-config.ts src/ui/gui/gui-client-drawer.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md)

**Goal.** `roles.<base>.instructions` is capped at `ROLE_INSTRUCTIONS_MAX_CHARS` (4096) by
`config-validation-roles.ts`'s `checkPromptLength`, and a refused save names the cap, but the two
read surfaces hide it: `tumwater role <id>` renders the override as a bare fenced block, and the
role drawer's editor seeds a textarea with no count. Show the same
`instructions: N of 4096 chars` on both, measured the way the cap is measured (`text.length`,
UTF-16 code units), so an operator writing a long override sees the room left before Save. The
drawer's count updates as the operator types.

**Approach.**
- src/roles/role-render.ts: import `ROLE_INSTRUCTIONS_MAX_CHARS` from
  `../config/config-schema.js` (config-schema imports only `json-object.js` at runtime, so no
  cycle). Replace `...fencedOrNone("Instructions override", p.instructions)` in
  `renderRoleMarkdown` with a dedicated local helper, e.g. `instructionsSection(text)`, leaving
  `fencedOrNone` untouched for the Find text and Next run's prompt blocks. With a non-null,
  non-blank text it returns `## Instructions override`, a blank line,
  `instructions: <text.length> of <ROLE_INSTRUCTIONS_MAX_CHARS> chars`, a blank line, then the
  fenced block built with `fenceFor` exactly as `fencedOrNone` builds it today (display still
  trims trailing newlines; the count is on the raw stored text). Null or blank keeps today's
  `## Instructions override` / `_(none)_` pair and prints no usage line.
- src/ui/gui/gui-client-drawer-config.ts: import the same constant. Inside the `String.raw`
  template add `const INSTRUCTIONS_MAX = ${ROLE_INSTRUCTIONS_MAX_CHARS};` and a function
  declaration `function instructionsUsageText(text) { return text.length + " of " + INSTRUCTIONS_MAX + " chars"; }`.
  In `drawerConfigHtml`'s `instEditing` branch, between the `#instructionsedittext` textarea and
  `saveDiscard("instructions")`, render
  `<div class='settings-key' id='instructions-usage'>` + `instructionsUsageText(instructionsEditing.text)` + `</div>`.
  The read-only clamped row stays unchanged.
- src/ui/gui/gui-client-drawer.ts: extend the existing delegated
  `$("drawer").addEventListener("input", ...)` (today only `transcriptgrep`) with a branch: when
  `ev.target.id === "instructionsedittext"`, set `#instructions-usage`'s `textContent` to
  `instructionsUsageText(ev.target.value)` when that element exists. The helper is a function
  declaration in the drawer-config region spliced after this region into the same script, so it
  is in scope for the listener; no second listener is added.
- docs/cli.md: in the Watch one role row, say the `## Instructions override` block names
  `instructions: N of 4096 chars` and that the dashboard drawer's editor shows the same count and
  updates as you type.
- Tests: test/role-view.test.ts's `renderRoleMarkdown renders the payload's sections` case gains
  the usage line between the heading and the fence (the fixture text `Be terse.\nThen terser.`
  is 22 units); the unset case's `_(none)_` expectation stays. test/gui-client-drawer.test.ts's
  `the instructions row always renders and its editor prefills the override` case asserts the
  usage div after the textarea (`Stay small.\nBe terse.` is 21 units), then calls the drawer
  element's `input` listener with `{ target: { id: "instructionsedittext", value: "Stay small.\nBe terser." } }`
  and asserts `#instructions-usage` reads `22 of 4096 chars`.

**Acceptance criteria.**
- Given `roles.feature.instructions` set to `Be terse.\nThen terser.` (22 UTF-16 units),
  `tumwater role feature` prints, in order, `## Instructions override`, a blank line,
  `instructions: 22 of 4096 chars`, a blank line, then the fenced `Be terse.\nThen terser.`
  block.
- An instructions override of one astral emoji prints `instructions: 2 of 4096 chars`, the same
  `.length` the over-cap refusal counts.
- A role with no instructions override still prints `## Instructions override` followed by
  `_(none)_`, with no `instructions:` line.
- `tumwater role feature --json` keeps today's shape (no new keys); the override string is
  already carried there.
- Opening the drawer's instructions editor for `Stay small.\nBe terse.` renders the textarea
  followed by `<div class='settings-key' id='instructions-usage'>21 of 4096 chars</div>`, and
  firing the drawer's input listener for a textarea holding `Stay small.\nBe terser.` rewrites
  it to `22 of 4096 chars`. The read-only clamped row and the Save/Discard controls are
  unchanged.
- test/role-view.test.ts and test/gui-client-drawer.test.ts pass with those expectations, and
  `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change the cap or its validation, the refusal wording, the write confirmations
(`instructions saved (N chars)`), the stored text or its trailing-newline trimming, the fenced
block's escaping, the `_(none — the director is driven by its inbox, not by instructions)_`
find-text note, the drawer's read-only Instructions row, or any `--json` shape.

### `tumwater principles [--json]` prints PRINCIPLES.md and its `principles: N of 4000 chars` usage line, the read twin of `tumwater brief`, so an operator or the director editing the principles sees how full the file stands against the prompt cap instead of discovering it from a doctor warning or a run's truncated `<principles>` block (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, and the `tumwater role <id>` instructions-length entry, which takes src/roles/role-render.ts, src/ui/gui/gui-client-drawer-config.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row; this entry takes none of those code files and edits docs/cli.md at a new table row; touches src/cli/cli-principles-command.ts src/cli.ts src/cli/cli-help-text.ts test/cli-principles-command.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** `PRINCIPLES.md` is the one prompt-injected text with no read command. Every run's
`<principles>` block is capped at `PRINCIPLES_MAX_CHARS` (4000) by
`src/prompt/principles.ts`'s `readPrinciples`, and over the cap the tail is cut with a
truncation marker. `tumwater doctor`'s `principles` row names the count only when the file is
already over the cap, and nothing shows the count while there is still room. `tumwater brief`
already prints its own `brief: N of 4096 chars` line; this entry gives the principles the same
plain read surface: the file's text and its count against the cap.

**Approach.**
- New `src/cli/cli-principles-command.ts` exporting `cmdPrinciples(root, args)`. It
  `rejectUnknownArgs("principles", args, [JSON_FLAG])`, then reads
  `path.join(root, "PRINCIPLES.md")` with `readRegularTextOrNull` from `../files/files.js`.
  `null` (missing, unreadable or a symlink out of the tree, the same predicate doctor's row
  uses) fails with `no PRINCIPLES.md found — run tumwater init first`, mirroring
  `cmdBrief`'s missing-brief message; no ready-repo gate (read-only, like `backlog`).
  Otherwise trim the text, and print exactly three parts: `PRINCIPLES.md`, then
  `principles: <chars> of <PRINCIPLES_MAX_CHARS> chars` where `<chars>` is the trimmed
  `text.length`, then the trimmed text. The file is printed whole, never truncated — the
  usage line is the only signal that it exceeds the cap. `--json` prints
  `{ file: "PRINCIPLES.md", text, chars, maxChars }`, `text` trimmed and `chars` its length,
  `maxChars` the imported constant. Use the same `PRINCIPLES_MAX_CHARS` import as doctor's
  row so the two cannot disagree.
- `src/cli.ts`: one `principles:` entry in the command table, a lazy dynamic import of
  `./cli/cli-principles-command.js` beside `brief:`.
- `src/cli/cli-help-text.ts`: a `tumwater principles [--json]` stanza beside the `brief`
  stanzas, saying it prints the file and its character count against the prompt cap.
- `docs/cli.md`: a new `| Read the principles |` table row (a new line, not an edit to the
  role or check-state rows): `tumwater principles [--json]` prints `PRINCIPLES.md` and
  `principles: N of 4000 chars` before the text; `--json` prints `file`/`text`/`chars`/
  `maxChars`; a missing file fails with `no PRINCIPLES.md found — run tumwater init first`.
- `docs/how-it-works.md`'s Prompts paragraph: one sentence that `tumwater principles` prints
  the same count `tumwater doctor`'s row warns on.
- New `test/cli-principles-command.test.ts`, modelled on `test/cli-brief-command.test.ts`
  (`initializedRepo`, `cli`), computing every expected count from its fixture text.

**Acceptance criteria.**
- On an initialized repo whose PRINCIPLES.md holds `# Principles\n\n- Keep it small.\n` (30
  trimmed characters), `tumwater principles` exits 0 and its stdout is exactly
  `PRINCIPLES.md\nprinciples: 30 of 4000 chars\n# Principles\n\n- Keep it small.`; that same
  call with `--json` prints `{ file: "PRINCIPLES.md", text: "# Principles\n\n- Keep it
  small.", chars: 30, maxChars: 4000 }`.
- A file over the cap (write 4001 non-whitespace characters plus a trailing newline) prints
  the whole file and `principles: 4001 of 4000 chars`, exiting 0 — no truncation.
- A repo with no PRINCIPLES.md exits non-zero with stderr containing
  `no PRINCIPLES.md found — run tumwater init first`, and prints no JSON even with `--json`.
- `tumwater principles --grep x` and `tumwater principles extra` are refused as unknown
  arguments; the command writes no file and commits nothing (`assertClean`).
- `tumwater help principles` exits 0 and its usage names `[--json]`; `test/cli-help.test.ts`,
  `test/cli-doc.test.ts` and `test/cli-principles-command.test.ts` pass, and
  `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change `PRINCIPLES_MAX_CHARS`, `readPrinciples`, the truncation marker, the doctor
row's wording, the `<principles>` prompt block, the automatic consolidation prompt, or add an
edit/write form to this command — PRINCIPLES.md stays edited only by the director and steward,
through their own tools.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
