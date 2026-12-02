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

### `tumwater questions` and `tumwater questions --answered` take `--role <id>[,<id>...]`, keeping only the questions whose heading's `(asked by <role> …)` clause names a listed role (a base id includes its instances), so an operator reading a long outbox sees one role's decisions without grepping the asker prose (planned 2026-12-02 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; the `tumwater-team status` main-check entry takes src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` paragraph; and the Inbox Role-picker entry takes src/ui/gui/gui-page.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-labels.ts, test/gui-client-team.test.ts, test/gui-client-labels.test.ts, docs/how-it-works.md's Inbox sentence and docs/cli.md's prompt row; none names src/cli/cli-question-commands.ts, src/backlog/backlog-question-answer.ts, src/cli/cli-help-text.ts's questions stanza, test/cli-question-commands.test.ts, test/cli-questions-list.test.ts or docs/cli.md's questions row; touches src/cli/cli-question-commands.ts src/backlog/backlog-question-answer.ts src/cli/cli-help-text.ts test/cli-question-commands.test.ts test/cli-questions-list.test.ts docs/cli.md)

**Goal.** `tumwater questions` and `tumwater questions --answered` list every question in QUESTIONS.md, narrowing only by `--grep` text. The asker is already parsed from each heading's `(asked by <role> …)` clause by `questionAsker` (src/backlog/backlog-question-answer.ts), and every other role-scoped list (`logs`, `history`, `reviews`, `status`, `prompt --list`) takes `--role`, where a base id includes its instances. Add the same scope to both questions list forms, so an operator can read the questions one role asked without matching `asked by` in the body or scanning the whole outbox.

**Approach.**
- src/backlog/backlog-question-answer.ts: add an optional `roles` scope (a readonly string array) to `openQuestionList`, `questionListPayload`, `answeredQuestionList`, `answeredQuestionPayload` and the private `answeredQuestionsNewestFirst`. A question is kept when `roles` is absent, or when `questionAsker(title)` is non-null and `roleInScope(asker, roles)` is true (import `roleInScope` from src/roles/runner-ids.ts). A heading with no `asked by` clause is excluded by any role scope. Role and `--grep` compose with AND, and each keeps the unfiltered position numbering the grep filter already keeps (open: file order; answered: newest-first).
- Keep the existing empty/header wording for a grep-only filter. For a role scope, use `for role "<ids>"` (the comma-joined validated ids in one pair of quotes) after the noun: `no open questions for role "qa"`, `no answered questions for role "qa"`; with both filters, `no open questions match "<text>" for role "qa"` and `no answered questions match "<text>" for role "qa"`. The answered header becomes `answered questions in QUESTIONS.md for role "qa", newest first:` (or `matching "<text>" for role "qa", newest first:`), and the `older` count and `-n` limit count only role-matching entries.
- src/cli/cli-question-commands.ts: add `roles` to `QuestionsInvocation`/`QuestionsScan`. In `readPreNumberFlag`, add a `--role` branch beside `--grep`: it is valid only before the question's number positional (after it, the token is decision prose, exactly as `--json` already is), refuses a repeat, and resolves its value through the shared `parseRoleListFlag` with `knownRoleIdsCached(root)` so an unknown id fails with the same wording as the other list commands. Add `--role` to `readAnywhereFlag`'s `rejectEqualsForm` list and unknown-flag spellings. Pass the resolved roles to `openQuestionList`, `questionListPayload`, `answeredQuestionList`, `answeredQuestionPayload`, and both `followView` closures. In `sayShownQuestion`, refuse `--role` with `--role does not apply to --show`; in `runQuestionsAnswer`, refuse it with `--role only applies to listing questions`.
- src/cli/cli-help-text.ts: add `[--role <id>[,<id>...]]` to both questions usage lines and one prose sentence naming the asker clause, the base-id-includes-instances rule, and that it composes with `--grep`, `-n` and `-f`.
- docs/cli.md: extend the `tumwater questions` row's usage and prose the same way, naming the heading's `(asked by …)` clause as the matched field.

**Files touched.** src/cli/cli-question-commands.ts, src/backlog/backlog-question-answer.ts, src/cli/cli-help-text.ts, test/cli-question-commands.test.ts, test/cli-questions-list.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given open questions headed `(asked by director …)` and `(asked by bugfix …)`, `tumwater questions --role bugfix` prints only the bugfix question, under its unfiltered position `2.`, and prints no director line; `--role director` prints only the director question under `1.`.
- Given an open question headed `(asked by feature-2 …)`, `tumwater questions --role feature` prints it, and `--role feature,plan` keeps both feature-2's and plan's questions; a question with no `asked by` clause is absent from every role-filtered list.
- `tumwater questions --role bugfix --grep backend` keeps only questions whose heading or body matches `backend` and whose asker is bugfix; `--json` prints the same kept entries with their original positions, titles and bodies.
- `tumwater questions --answered --role bugfix -n 1` prints the newest answered bugfix question with its unfiltered newest-first number, its header names the role, and any `older` count/line counts only role-matching questions; `--json` carries only role-matching entries and an `older` count of role-matching entries left out.
- A role filter with no match prints the role-specific empty line above; the existing grep-only empty lines and headers are unchanged; `-f/--follow` with `--role` repaints the filtered list.
- `--role` is refused with `--show` and with the answer form, a repeated `--role` is refused, `--role --json` is refused as a flag-looking value, and an unknown role id fails with the shared unknown-role wording.
- The help text and docs/cli.md show `--role` on both list forms and describe the asker match.

**Do not.** Change `questionAsker`, `questionFilingDate`, `--show` or `questions answer` numbering, the answer-and-wake behavior, the `--grep` matching rule, or the dashboard's Questions tab; add a role field to the `--json` payload; or make `--role` apply after the question number positional.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
