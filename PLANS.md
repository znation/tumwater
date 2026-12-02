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

### `tumwater-notes show` prints the note's UTF-8 byte size against the 4 KB cap before the note, so a run reading back its own note sees how full it stands instead of discovering the cap from a refused write (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md, and the `tumwater doctor --grep` entry, which takes src/cli/cli-doctor-command.ts, src/cli/cli-help-text.ts, src/ui/gui/gui-client-settings.ts, src/ui/gui/gui-client-boot.ts, test/doctor.test.ts, test/gui-client-settings.test.ts and docs/cli.md; neither names src/notes-cli.ts or test/notes-cli.test.ts, and this entry edits docs/how-it-works.md's role-notes paragraph, which neither names; touches src/notes-cli.ts test/notes-cli.test.ts docs/how-it-works.md)

**Goal.** The run prompt, `tumwater role <id>` and the dashboard's role drawer all name a note's
byte size against the 4 KB cap, and `tumwater-notes show` already prints the lessons-store usage
line between the lessons and the note. But `show` — the command a run uses to read its own note
back — prints the note text alone, so the one view a run has of its note hides how much room is
left. Print the note's UTF-8 byte size, against the same cap, between the lessons section and the
note.

**Approach.**
- src/notes-cli.ts: import `ROLE_NOTES_MAX_BYTES` from `./roles/role-notes-write.js` beside the
existing `ROLE_LESSONS_MAX_*` imports.
- `cmdShow`: after `readNote()` succeeds and after `writeLessonsSection(lessons.text,
  lessons.usage)`, when `note !== ""` write `note: ${Buffer.byteLength(note, "utf8")} of
  ${ROLE_NOTES_MAX_BYTES} bytes\n` followed by a blank separator line `\n`; then emit
  `stripTerminalControls(note)` exactly as today. A missing or empty note keeps printing no note
  usage line, so `show` with no note still prints only the lessons section (and nothing when
  there is no lessons store either). The usage line is generated text, not model-authored, so it
  is not stripped; the note's existing control stripping is unchanged, and the byte count is
  measured on the raw note text (the same figure `write` announces and the role surfaces show).
- Update the module header, the `readNote` comment and the `USAGE` line to say `show` prints the
  lessons, the lessons usage line, the note's usage line, then the note (nothing when there is
  none).
- docs/how-it-works.md: in the role-notes paragraph's sentence about `tumwater-notes show`,
  add that it also prints `note: N of 4096 bytes` before the note when one exists.

**Files touched.** src/notes-cli.ts, test/notes-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a note file holding exactly `Note body.\n` (11 UTF-8 bytes) and no lessons store,
  `show` exits 0 and prints exactly `note: 11 of 4096 bytes\n\nNote body.\n`.
- Given a lessons store holding two lessons and that same note, `show` prints the two lesson
  lines, the `lessons store: 2 of 12 lessons, <B> of 2048 bytes` line, a blank line, then
  `note: 11 of 4096 bytes`, a blank line, then `Note body.\n`, where `<B>` is that store text's
  UTF-8 byte length as the existing test computes it.
- Given a note holding `é\n` (3 UTF-8 bytes), the usage line reads `note: 3 of 4096 bytes`.
- A missing or empty note with a lessons store prints the lessons section and no `note:` line;
  with neither store nor note, `show` prints nothing and exits 0 (both unchanged).
- A note holding terminal controls still emits no C0/C1/DEL control bytes, and `show` still
  writes neither file: both remain byte-identical after every case.
- `test/notes-cli.test.ts` passes, with its existing "write saves stdin and show prints it
  back" and "show with a note but no lessons store" expectations updated to the new usage line,
  and `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change `readNote`/`readLessonsText` read or truncation rules, the 4 KB / lesson caps,
`write`, `clear`, the `lesson` subcommands, the lessons-store usage wording, or the note text
`show` emits (still the whole stripped note). Do not touch the run prompt, `tumwater role`, the
dashboard drawer, or any other surface already naming the note's size.

### The dashboard's Questions tab gets the same Role picker the Inbox tab carries, keeping only the open and recently answered questions whose heading's `(asked by <role> …)` clause names one role (a base id includes its instances), the browser twin of the landed `tumwater questions --role`, so an operator reading a long outbox sees one role's decisions without scanning every question (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; the `tumwater doctor --grep` entry, which takes src/cli/cli-doctor-command.ts, src/cli/cli-help-text.ts, src/ui/gui/gui-client-settings.ts, src/ui/gui/gui-client-boot.ts, test/doctor.test.ts, test/gui-client-settings.test.ts and docs/cli.md's doctor row; and the `tumwater-notes show` entry, which takes src/notes-cli.ts, test/notes-cli.test.ts and docs/how-it-works.md's role-notes paragraph. None names src/ui/status-payload.ts, src/ui/gui/gui-client-backlog.ts, test/status-payload.test.ts or test/gui-client-team.test.ts; this entry edits docs/cli.md's questions row, not the doctor row, and docs/how-it-works.md's Questions-tab sentence, not the role-notes paragraph; touches src/ui/status-payload.ts src/ui/gui/gui-client-backlog.ts test/status-payload.test.ts test/gui-client-team.test.ts docs/how-it-works.md docs/cli.md)

**Goal.** `tumwater questions` and `tumwater questions --answered` now take `--role <id>[,<id>...]`
and keep only the questions whose heading's `(asked by <role> …)` clause names a listed role, a
base id taking its instances. The dashboard's Questions tab still lists every open question and
the five newest answered ones with no role scope, even though its Inbox tab already has a Role
picker (`#backlogrole`) beside the Search box. Extend that same picker to the Questions tab so the
browser can read one role's questions, open and answered, without scanning the outbox.

**Approach.**
- src/ui/status-payload.ts: import `questionAsker` beside `questionFilingDate` from
  `../backlog/backlog-question-answer.js`. In `backlogFields`, bind the answered summaries once
  (`const answered = answeredQuestionSummaries(root, DASHBOARD_ANSWERED_QUESTIONS);`) and add two
  arrays parallel to the existing lists: `questionRoles: questions.map((t) => questionAsker(t))`
  (null for a heading with no clause) and
  `answeredQuestionRoles: answered.map((a) => questionAsker(a.title))`. Leave `questions`,
  `answeredQuestions`, `questionAges` and the other payload fields unchanged.
- src/ui/gui/gui-client-backlog.ts: keep the existing `backlogRole` state and `backlog-role`
  storage key. In `renderBacklog`:
  - Make the picker visible on the Questions tab as well as Inbox (`roleTabs = key === "queued" ||
    key === "questions"`), still hidden on Plans and Bugs.
  - For Questions, build `presentBases` from the non-null `d.questionRoles` entries in open-question
    order, then the non-null `d.answeredQuestionRoles` entries, mapping each through `baseRole` and
    keeping first appearance, so `feature` and `feature-2` share one Feature option. Fill
    `#backlogrole` with `All roles` plus those bases for both tabs, and keep `activeRole` empty
    when the remembered role is not present.
  - In the open-row map, when `key === "questions"` and `activeRole` is set, drop the row before the
    search test when `d.questionRoles[i]` is null or `baseRole(asker) !== activeRole`; otherwise
    keep it. The row's `data-index` stays the unfiltered Questions-tab position, so its Answer
    button still addresses the same question.
  - In the answered-row map, apply the same base-role test from `d.answeredQuestionRoles[i]`
    before the search test; an unanswered/absent role is excluded by any role scope.
  - Treat a Questions role scope like the Inbox one for the empty state (`roleActive` also true for
    Questions), so a selected role with no matching rows shows `Nothing matches this search and
    role` and the `Clear the search box or pick All roles …` hint.
- test/gui-client-team.test.ts: update the Inbox picker test that asserts the wrapper is hidden off
  the Inbox tab, so it instead asserts visible on Questions and hidden on Plans/Bugs. Add cases
  driven by payloads with open questions asked by `director` and `feature-2` and an answered
  question asked by `plan`: the options are `All roles`, Director, Feature, Plan; choosing Feature
  keeps only the `feature-2` open question and the `feature`-scoped answered row; All roles restores
  both lists; a question with no asker clause survives All roles but is excluded under a role; and
  the role scope composes with the Search box and the empty-state wording.
- test/status-payload.test.ts: a test over a QUESTIONS.md with open questions asked by `director`
  and (no clause), and an answered question asked by `plan`, asserts `questionRoles` equals
  `["director", null]` and `answeredQuestionRoles` equals `["plan"]`, each parallel to its list.
- docs/how-it-works.md: after the Inbox-tab Role picker sentence, say the Questions tab carries the
  same Role picker, keeping the questions whose heading's `(asked by …)` clause names one role (a
  base id includes its instances) and narrowing the Answered recently rows the same way, the
  browser twin of `tumwater questions --role`.
- docs/cli.md: in the questions row's `--role` sentence, name the dashboard Questions tab's Role
  picker as the same role scope, as the Inbox entry does for `prompt --list --role`.

**Files touched.** src/ui/status-payload.ts, src/ui/gui/gui-client-backlog.ts,
test/status-payload.test.ts, test/gui-client-team.test.ts, docs/how-it-works.md, docs/cli.md.

**Acceptance criteria.**
- Given a payload whose `questions` are `[director question, unasked question]` with
  `questionRoles: ["director", null]` and an answered list with
  `answeredQuestionRoles: ["plan"]`, the Questions tab's Role picker offers `All roles`, Director
  and Plan, in that order.
- Given open questions asked by `director` and `feature-2`, choosing Feature paints only the
  `feature-2` question, and choosing Director paints only the director question; choosing All roles
  paints both again. The Answer buttons still carry each row's original unfiltered index.
- Given an answered question asked by `plan`, choosing Plan keeps it under Answered recently;
  choosing Director drops it.
- A question whose heading has no `(asked by …)` clause shows under All roles and is dropped once
  any role is selected.
- The Questions picker composes with the Search box: a selected role plus a non-matching search
  shows `Nothing matches this search and role` and the `Clear the search box or pick All roles`
  hint; with no role selected the existing search-only wording is unchanged.
- The picker wrapper is visible on Inbox and Questions and hidden on Plans and Bugs, and the
  selected base role survives a repaint through the remembered `backlog-role` value.
- test/gui-client-team.test.ts and test/status-payload.test.ts pass, and
  `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change `questionAsker`'s parsing, the CLI's `questions --role` behavior or help text,
`--show`/`questions answer` numbering, the `questions`, `answeredQuestions` or `questionAges`
payload contents or order, the other tabs' pickers, or the Search matching rule. Do not add a role to the `--json` question payload or change `answeredQuestionSummaries`'s
return shape.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
