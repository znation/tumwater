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

### `tumwater doctor` takes `--grep <text>` to keep only the checks whose name contains the text, and the dashboard's Health check card gets a Search box that does the same, so an operator can audit one family of checks (codex, backlog, merge, stale) without naming each one (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; touches src/cli/cli-doctor-command.ts src/cli/cli-help-text.ts src/ui/gui/gui-client-settings.ts src/ui/gui/gui-client-boot.ts test/doctor.test.ts test/gui-client-settings.test.ts docs/cli.md)

**Goal.** `DOCTOR_CHECK_NAMES` (src/doctor/doctor-check-names.ts) holds 83 row names, and
`tumwater doctor <check>...` accepts only exact names (case-insensitively). The Health check
card lists every row and offers only Problems only. Add a name filter to both: `--grep <text>`
keeps the checks whose name contains the text, case-insensitively, and the card's Search box
keeps the same rows. It composes with check names (the intersection), `--problems`, `--json`,
`-f/--follow` and the repair flags.

**Approach.**
- src/cli/cli-doctor-command.ts:
  - Add `const DOCTOR_GREP_VALUE_ERROR = "tumwater doctor --grep needs a pattern";` and a local
    value-less gate spec `const DOCTOR_GREP_FLAG = { names: ["--grep"] };`. The spec is value-less
    on purpose: the pattern token is removed before the gate runs (next bullet), so a valued spec
    would let `valueClaim` swallow the next flag (`--grep codex --json` would hide `--json`).
  - In `cmdDoctor`, replace the opening `peelPositionals(args)` with:
    `const { rest: noGrepValue, pattern: grepRaw } = parseGrepFlag(args, DOCTOR_GREP_VALUE_ERROR);`
    then `const { positionals: checkNames, rest: doctorFlags } = peelPositionals(noGrepValue);`,
    and add `DOCTOR_GREP_FLAG` to the `rejectUnknownArgs` spec list. Import `parseGrepFlag` from
    src/cli/cli-args.ts beside `peelPositionals`. This order keeps the pattern out of `checkNames`
    (`--grep codex` must not read `codex` as a check name) and lets the gate refuse a repeated
    `--grep` with the shared `may only be given once` wording (the value is already gone, so the
    second spelling is not consumed as a value). A flag-shaped pattern (`--grep --json`) is the
    pattern, exactly as `logs --grep` treats it.
  - `grepLower = grepRaw === null ? null : grepRaw.toLowerCase()`. Add a module helper
    `grepDoctorChecks(needle)` returning `DOCTOR_CHECK_NAMES.filter((n) => n.toLowerCase().includes(needle))`.
  - `runDoctorListChecks(args, checkNames, grepLower)`: keep the check-name and rival-flag
    refusals; print the matching names in array order (or `{ checks: [...] }` with `--json`). When
    a filter matches nothing, text prints `no doctor check names match "<text>"` and exits 0;
    `--json` prints `{ checks: [] }`.
  - The run path: after `parseDoctorChecks(checkNames)`, when `grepLower !== null` narrow it to
    the intersection with `grepDoctorChecks(grepLower)` (or the matched names alone when no check
    names were given). When the narrowed list is empty, `fail(\`no doctor check names match "<text>"\`)`
    before any check runs — an empty `only` would otherwise run zero checks and report `ready to run`.
    Pass the narrowed list to `runDoctorFollow` and `runDoctorOnce` unchanged; the exit-code and
    `--problems` contracts then cover only the kept checks.
- src/cli/cli-help-text.ts: add `[--grep <text>]` to the doctor usage line and one prose sentence
  saying it keeps the checks whose name contains the text, case-insensitively, composing with
  check names, `--problems`, `--json`, `-f/--follow` and the repair flags, and with `--list-checks`.
- docs/cli.md: extend the `tumwater doctor` row's usage and prose the same way, naming the
  Health check card's Search box as the browser twin.
- src/ui/gui/gui-client-settings.ts:
  - `renderDoctorReport(d, problems, grep)`: lowercase and trim `grep`; keep the checks whose
    `name` contains it before the Problems only filter. `hidden` stays `all.length - checks.length`;
    when `hidden > 0` the hidden line reads `plural(hidden, "ok check") + " hidden"` only when
    Problems only is on with no search, and `plural(hidden, "check") + " hidden"` when a search is
    active. When a search is active and no row is kept, append
    `<p class='empty'>no checks match "<text>"</p>` (escaped). No search and no Problems only
    stays byte-identical.
  - Add `let doctorGrep = "";` and `setDoctorGrep(text)`, which stores the trimmed text and, when
    `lastDoctor !== null`, repaints `#doctorbody` through `renderDoctorReport(lastDoctor,
    doctorProblems, doctorGrep)` without refetching. `fetchDoctor` and `toggleDoctorProblems` pass
    `doctorGrep` through so a repaint never drops the search.
  - In `buildSettingsView`'s `#doctorcard` head, beside the Problems only checkbox, add
    `<label><span class='sr-only'>Search checks</span><input class='field' data-action='doctor-grep'
    type='search' placeholder='Search checks…' autocomplete='off'></label>`.
- src/ui/gui/gui-client-boot.ts: in the existing document `change` listener, add
  `const docGrep = clickClosest(ev, "input[data-action='doctor-grep']"); if (docGrep) setDoctorGrep(docGrep.value);`
  — the Enter/blur trigger the salvage and issues search boxes use, not per-keystroke.

**Files touched.** src/cli/cli-doctor-command.ts, src/cli/cli-help-text.ts,
src/ui/gui/gui-client-settings.ts, src/ui/gui/gui-client-boot.ts, test/doctor.test.ts,
test/gui-client-settings.test.ts, docs/cli.md.

**Acceptance criteria.**
- `tumwater doctor --list-checks --grep "codex version"` prints `codex version` and no other
  name; `--grep codex --list-checks --json` prints a `checks` array whose entries all contain
  `codex` and that includes `codex login`; a filter matching nothing prints
  `no doctor check names match "zzz"` (or `{ checks: [] }` with `--json`) and exits 0.
- `tumwater doctor --grep "salvage patches" --json` runs only the `salvage patches` check: the
  `checks` array holds that one name, and the verdict/exit code cover only it.
- `tumwater doctor --grep zzz` exits 1 with `no doctor check names match "zzz"` and runs no
  check; `tumwater doctor --grep` fails with `tumwater doctor --grep needs a pattern`;
  `--grep a --grep b` fails with the shared `may only be given once` wording.
- `tumwater doctor orphans --grep orphans --json` runs `orphans` (the intersection);
  `tumwater doctor --grep codex --problems` and `-f/--follow` accept the flag and keep the same
  filtering.
- `tumwater help doctor` and docs/cli.md's doctor row show `--grep` and describe the name match
  and its composition.
- The Health card's Search box keeps the rows whose name contains the text; typing `codex`
  leaves the codex rows and no other; a search matching nothing paints
  `no checks match "zzz"`; clearing it restores every row; Problems only and the search compose,
  and the hidden line counts what either filter cut.

**Do not.** Change `DOCTOR_CHECK_NAMES`, any check's own row text or level, the `--list-checks`
refusal list, the exit-code contract, the `--json` report shape, the `/api/doctor` payload, or
the doctor checks themselves; make `--grep` match a check's detail or the report header; or add
server-side filtering to `/api/doctor` (the card filters the fetched rows, as Problems only
already does).

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
