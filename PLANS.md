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
