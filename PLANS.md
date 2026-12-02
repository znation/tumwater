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

### `tumwater-team status` tells the same main-check story as the status header — a cleared red, the next full check's due time, and a green whose tip main has moved past — so a run reading its team does not take a stale green for current main (planned 2026-12-02 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; the Flake quarantine search entry takes src/review/quarantine-render.ts, src/ui/gui/gui-client-report.ts, test/quarantine-render.test.ts and test/gui-client-report.test.ts; neither names src/team-cli.ts or test/team-cli.test.ts, and this entry edits a different sentence in docs/how-it-works.md (the `tumwater-team` paragraph; the quarantine entry edits the Failures-view sentence); touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status`'s header reads its main check through `mainCheckText`
(src/team-cli.ts), which only knows the check's status word, covered sha and age. The status
header's badge (`mainCheckBadge`, src/ui/badges.ts) knows more from the same snapshot: a red
cleared while its confirming full run is still settling, when the next full check is due, and
whether a green was taken on a head main has since moved past (`tipAdvanced`). So a run reading
its own team can see `main check green <sha>, 2m ago` for a stale or cleared green that
`tumwater status` already flags, and cannot tell when main will next be checked. Make the team
view tell the same story, keeping its red failing-test detail.

**Approach.**
- src/team-cli.ts: import `mainCheckBadge` beside `pauseBadge` and `runWindowBadge`. Replace
  `mainCheckText`'s body with a thin composition: with no check it still returns
  `main check not run yet`; otherwise `mainCheckBadge(check, now)` with its leading `" · "`
  stripped supplies the verdict, covered sha, age, `next in …`/`due now`, `tip advanced`, and
  `cleared at <sha> · full check running` wording. For a failed check that carries
  `red.failingTests`, append the existing ` · failing: a; b; c (+N more)` fragment (the same
  first-three-and-overflow rule, each name through `displayText`) after the badge text, so the
  red detail is unchanged. Keep the `MainCheckStatus` type import and the rest of `statusLines`
  untouched.
- test/team-cli.test.ts: update the existing red and green header assertions from
  `main check red <sha7>,` / `main check green` to the shared badge wording
  (`full check red at <sha7>`, `full check green at <sha7>`), and keep the red failing-name
  assertions. Add cases: a passed check with a `merged` event after it naming a commit other
  than main's tip renders `tip advanced`; a passed check whose `checkedAt` is older than the
  configured full-check interval renders `due now`, and a fresh one renders `next in …`; a
  `main_check` event carrying `cleared: true` renders `cleared at <sha7> · full check running`
  and no `green`; a red check with no `main_culprit` still renders the verdict with no
  `failing:` text.
- docs/how-it-works.md: in the `tumwater-team` paragraph (the sentence naming `status`'s views),
  say its main-check field carries the same verdict, age, next-due, tip-advanced and cleared
  wording as `tumwater status`, and still names its first failing tests when red.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a passed check whose covered head is no longer main's tip, `tumwater-team status`'s
  header contains `tip advanced`; given a fresh green it does not.
- Given a green whose next full check is due in the future, the header contains
  `next in <duration>`; once that time has passed it contains `due now`.
- Given a red that cleared while its confirming full run has not settled, the header contains
  `cleared at <sha7> · full check running` and does not call that head `green`.
- Given a red check with a `main_culprit`, the header still names its first three failing tests
  and `(+N more)` after the verdict; the verdict, covered sha and age wording is identical to
  the one `tumwater status` shows for the same snapshot.
- With no check the header still says `main check not run yet`; the 4,096-byte cap and every
  other `tumwater-team status` line are unchanged, and `tumwater-team runs` is unchanged.

**Do not.** Change `mainCheckBadge`, `mainCheckForPoll` or `tumwater status`; add a
`tumwater-team` flag, subcommand or `--json` form; change the red failing-name cut, the
merge-queue lines or the role lines; or alter `tumwater-team runs`.

### The dashboard's Inbox tab gets a Role picker that narrows the queued messages to one role (a base id includes its instances), the browser twin of `tumwater prompt --list --role`, so an operator reading a long inbox sees one role's queue without scanning every section (planned 2026-12-02 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness*.test.ts and DEVELOPMENT.md; the `tumwater-team status` main-check entry takes src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` paragraph; neither names src/ui/gui/gui-page.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-labels.ts, test/gui-client-team.test.ts, test/gui-client-labels.test.ts, docs/cli.md's prompt row or this entry's Inbox sentence in docs/how-it-works.md; touches src/ui/gui/gui-page.ts src/ui/gui/gui-client-backlog.ts src/ui/gui/gui-client-labels.ts test/gui-client-team.test.ts test/gui-client-labels.test.ts docs/how-it-works.md docs/cli.md)

**Goal.** The dashboard's Inbox tab lists every queued prompt grouped by role (director first, then each role id) and offers a Search box, but no way to keep one role's messages. `tumwater prompt --list --role <id>[,<id>...]` does exactly that, and a base id takes its instances too (`--role feature` also shows `feature-2`). Add the same role scope to the Inbox tab as a Role picker beside the Search box, remembered across reloads like the Search text and the Ready/Held toggles, so an operator reading a long inbox does not scan every role's section.

**Approach.**
- src/ui/gui/gui-page.ts: in the backlog card header, after `backlogheldwrap`, add a hidden wrapper label and select: `<label id="backlogrolewrap" hidden><span class="sr-only">Role</span><select class="field" id="backlogrole"><option value="">All roles</option></select></label>`. It is static markup like `backloggrep`; the poll repaints only the list.
- src/ui/gui/gui-client-labels.ts: add `baseRole(id)` beside `roleLabel`, using the existing `INSTANCE_ID` regex (`m ? m[1] : id`), the browser twin of `baseRoleOf` in src/roles/runner-ids.ts. Export it through the labels region so later client modules can use it.
- src/ui/gui/gui-client-backlog.ts:
  - Add `let backlogRole = recall("backlog-role") || "";` and `setBacklogRole(role)`, which trims the value, stores it under `backlog-role` (an empty value stores `""`), and repaints from `backlogStatus` like `setBacklogGrep`.
  - In `renderBacklog`'s queued branch, derive the distinct base roles of `list`'s rows in their existing order (`baseRole(q.role)`), so `feature` and `feature-2` share one option. Paint `#backlogrole` options as `All roles` plus one option per present base, labeled with `roleLabel(base)` and valued by the base id, and set its value to the active base. Set `$("backlogrolewrap").hidden = key !== "queued"`; hide it on every other tab.
  - Compute `const activeRole = backlogRole && presentBases.includes(backlogRole) ? backlogRole : "";` — a selected role whose queue has emptied falls back to All roles on the next poll instead of leaving a hidden empty filter. Do not clear the remembered value in that case; another poll that queues for it again restores the filter.
  - Keep the existing full-queue bookkeeping (`paintedFirst` for Move to top, `lastOfRole` for Move to back) before any row is dropped, so a filtered view never changes which row is that role's first or last. After that bookkeeping, drop a queued row when `activeRole` is set and `baseRole(q.role) !== activeRole`; then apply the existing `hit(...)`/`queuedHit(q)` search test. The open in-place editor keeps its existing precedence and paints even when the role filter would hide its row.
  - When the search and role filter together paint nothing, replace the search-only empty text with one that names both: `Nothing matches this search and role` / `Clear the search box or pick All roles to see every entry.` Keep the plain `Nothing matches this search` text when no role is active.
  - At load, beside the `backloggrep` wiring, set `$("backlogrole").value = backlogRole` and add a `change` listener calling `setBacklogRole(ev.target.value)`.
- test/gui-client-team.test.ts: extend `backlogScope` with `backlogRole: ""`, expose `setBacklogRole`, and let the `$` stub record `innerHTML` so the test can read the painted options. Add a case with queued director `a.md`, qa `q1.md`/`q2.md` and `feature-2` `f.md`.
- test/gui-client-labels.test.ts: extend the twin test to `baseRole` over `feature-2`, `bugfix-10`, `feature-1`, `nightly`, `nightly-2`, `director` and a few catalog ids, against `baseRoleOf`.
- docs/how-it-works.md: in the Inbox-tab sentence, add that a Role picker beside the Search box keeps one role's messages (a base id includes its instances), is the browser twin of `tumwater prompt --list --role`, and is remembered across reloads.
- docs/cli.md: in the `tumwater prompt --list` clause, after the `--role` sentence, name the dashboard Inbox tab's Role picker as the same role scope.

**Files touched.** src/ui/gui/gui-page.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-labels.ts, test/gui-client-team.test.ts, test/gui-client-labels.test.ts, docs/how-it-works.md, docs/cli.md.

**Acceptance criteria.**
- Given queued messages for director, qa and feature-2, the Inbox paints all three with All roles selected and offers All roles, Director, Qa and Feature. Choosing qa paints only qa's two rows; choosing Feature paints feature-2's row (the base-id scope); choosing Director paints only the director's rows.
- The picker is visible on the Inbox tab and hidden on Questions, Plans and Bugs; its options are All roles plus one entry per base role with queued messages, labeled by `roleLabel`, and the selected value survives a reload through the remembered `backlog-role`.
- When the selected role's last message leaves the queue, the next poll paints every remaining role again (All roles), not an empty filtered list.
- With qa's `q1.md`/`q2.md` queued, the qa-filtered view keeps `q1.md` without Move to top and `q2.md` with it, and `q1.md` with Move to back and `q2.md` without it; a feature-2 row keeps its own last-row rule even while another role is selected. Every button still addresses its queue file and role, never a list position.
- Search and the role picker compose; a search that matches nothing in the chosen role paints `Nothing matches this search and role` and the hint names both clearing the search and picking All roles; with no role chosen the existing `Nothing matches this search` wording is unchanged.
- The existing backlog and label tests pass unchanged, and the dashboard's `baseRole` answers exactly as the server's `baseRoleOf` for every tested id.

**Do not.** Change the CLI's `--role` parsing or `prompt --list` output; change the status payload or add a role field to it; change the Search box's matching rules, the Ready only/Held only toggles, or the other backlog tabs; or alter the queued-row Cancel/Edit/Move buttons' addresses or arm behavior.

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
