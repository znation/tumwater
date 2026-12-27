# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/answer <n> <decision>` the lines-kept multi-line decision the dashboard's question drawer and the CLI's `tumwater questions answer <n> --file <path>` already carry — `/answer 1 line one` with later lines records the decision with its lines kept, normalized and structurally guarded the way `--file` does, while a one-line `/answer <n> <decision>` keeps today's collapsed one-line decision — the CLI's `--file` and editor forms and the dashboard's POST `/api/question-answer` route pass `keepLines` to `tryAnswerQuestion` (src/backlog/backlog-question-answer.ts) behind `normalizeEntryBody` and `bodyStructureProblem` (src/backlog/backlog-write.ts), and ACP's command runner already hands every command its later lines as `bodyLines`, but `answerHandler` in src/acp/acp-question-commands.ts ignores `bodyLines` and joins only the first-line words, so a multi-line `/answer` silently drops every later line and `recordQuestionAnswer` in `TeamControlDeps` cannot ask the core to keep lines — the lines-kept answer is the one answer form the ACP surface lacks (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the pending `/inbox --grep`, `/questions --answered` narrowing and in-flight `/reviews` filter entries: this entry takes only the `answer` COMMANDS row, `answerHandler`, the `recordQuestionAnswer` dep signature and its `defaultTeamControlDeps` wiring, the `/answer` docs row, the `/help` answer-row pin and the `/answer` tests in test/acp-commands.test.ts and test/acp-backlog-commands.test.ts — disjoint lines from the inbox, questions and reviews rows, handlers, deps and pins; re-read `answerHandler`, the `answer` COMMANDS row, `recordQuestionAnswer` wiring, the dashboard's `handleQuestionAnswer` guard, the `/answer` docs row, the `/help` pin and both ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session, `/answer 1 first line` followed by later lines records the decision with all its lines kept in QUESTIONS.md's `## Answered` block (after the dated stamp, a multi-line decision following the stamp after a blank line, exactly as the CLI's `--file` form and the dashboard drawer write it), while a single-line `/answer <n> <decision>` keeps today's collapsed one-line decision and reply byte-for-byte. A blank multi-line decision refuses with the existing shape sentence and a decision carrying a `## `/`### ` heading line outside a fence or leaving a fence open refuses with `answer: <bodyStructureProblem's sentence>` — both before any dep call and with QUESTIONS.md unchanged.

**Approach.** (1) src/acp/acp-commands.ts — widen `TeamControlDeps.recordQuestionAnswer` to `(root: string, n: number, decision: string, expectedTitle: string, keepLines?: boolean) => AnswerOutcome` with its doc comment naming the optional lines-kept path, and pass `keepLines` through in `defaultTeamControlDeps`'s wiring to `tryAnswerQuestion(root, n, decision, expectedTitle, keepLines)`. (2) src/acp/acp-question-commands.ts — in `answerHandler`, build the decision text from the first-line words (`rest.slice(1).join(" ")`) plus `bodyLines` joined with `\n` when `bodyLines.length > 0`; parse the number and refuse an empty decision (trimmed text empty) with the existing `answer takes a question number and a decision: /answer <n> <decision>` sentence; on the multi-line path run `normalizeEntryBody` then `bodyStructureProblem` (imported from `../backlog/backlog-write.js`), throwing the shape sentence when the normalized decision is empty and `answer: ${problem}` when the structure guard finds one, before reading the open questions; then keep the existing listed-title read, refusal for a missing position, `deps.recordQuestionAnswer(ctx.root, number, decision, listed.title, true)` on the multi-line path and the unchanged 4-argument call on the single-line path, with the existing commit/wake/rolled-back/fenced/moved replies unchanged. (3) src/acp/acp-commands.ts — the `answer` COMMANDS row's inputHint becomes `<n> <decision> + later lines` and its description becomes `answer the nth open question, keeping the lines of a multi-line decision`. (4) docs/paseo.md — the `/answer` row follows the COMMANDS row verbatim. (5) Tests — test/acp-commands.test.ts's `fakeDeps` `recordQuestionAnswer` widens to `(_root, n, decision, expectedTitle, keepLines)` and records `recordQuestionAnswer:${n}:${decision}:${expectedTitle}${keepLines ? ":keepLines" : ""}` (existing single-line assertions stay unchanged); add fake-driven pins for a multi-line answer recording the `\n`-joined decision with `:keepLines`, blank multi-line and structurally unsound answers (heading line, unclosed fence) refusing before any dep call, and update the `/help` pin; test/acp-backlog-commands.test.ts widens its `recordQuestionAnswer` fake the same way and adds real-core pins over an `acpRepo` tmpdir QUESTIONS.md seed holding one open question with `defaultTeamControlDeps()`: `/answer 1 first line\nsecond line` moves the block to `## Answered` with both decision lines kept and commits, a single-line `/answer 1 one line` writes the collapsed one-line decision, and a heading-line decision refuses with `answer: the body may not contain a \`## \`/\`### \` heading line outside a code fence` leaving QUESTIONS.md byte-identical.

**Acceptance criteria.** Given the fake deps and a tmpdir `acpRepo` root (test/fixtures/repo-fixtures.ts) whose QUESTIONS.md holds one open question:

1. Multi-line kept: `/answer 1 first line\nsecond line` calls `recordQuestionAnswer` with `first line\nsecond line`, the listed title and `keepLines` true, and the resulting `## Answered` block carries both lines after the stamp.
2. First-line-empty multi-line: `/answer 1\nsecond line` records the decision `second line` (normalized) with `keepLines` true.
3. Single-line unchanged: `/answer 1 keep the current runner` records `keep the current runner` with no `keepLines` argument and today's reply; `/answer`, `/answer x d`, `/answer 1`, `/answer 007 x` and `/answer 99999999999999999999 x` still refuse the shape sentence calling no dep.
4. Blank and unsound refuse before any dep call, QUESTIONS.md unchanged: `/answer 1\n   ` answers the shape sentence; `/answer 1 x\n## heading` answers `answer: the body may not contain a \`## \`/\`### \` heading line outside a code fence`; `/answer 1 x\n\`\`\`\nfence` answers `answer: the body leaves a code fence open`.
5. Surface text: `/help` shows `/answer <n> <decision> + later lines — answer the nth open question, keeping the lines of a multi-line decision`, and docs/paseo.md's `/answer` row carries the same shape and description.
6. Existing replies unchanged: the fenced, moved, missing, rolled-back and no-wake pins for `/answer` pass unedited.

**Anchors verified at main 7ca196f41.** `answerHandler` and the `answer` row in src/acp/acp-question-commands.ts / src/acp/acp-commands.ts; `TeamControlDeps.recordQuestionAnswer` and its `defaultTeamControlDeps` wiring in src/acp/acp-commands.ts; `tryAnswerQuestion`'s `keepLines` parameter and `answerQuestionLocked`'s `normalizeEntryBody`/`collapseWhitespace` branch in src/backlog/backlog-question-answer.ts; `normalizeEntryBody` and `bodyStructureProblem` in src/backlog/backlog-write.ts; `handleQuestionAnswer`'s lines-kept guard in src/gui/gui-backlog-commands.ts; `runAcpCommand`'s `bodyLines` split in src/acp/acp-commands.ts; the `/answer` row in docs/paseo.md; test/acp-commands.test.ts's `fakeDeps`, `recordQuestionAnswer` fake, `/answer` pins and `/help` pins; test/acp-backlog-commands.test.ts's `fakeDeps`, `recordQuestionAnswer` fake, `/answer` pins and `defaultTeamControlDeps` real-core pins; docs/invariants.md has no ACP `/answer` pin (grep verified), and src/operator/operator-guide.ts's only answer clause is `tumwater questions answer <n>` (line 127, grep verified), unchanged by this ACP-only change.

**Tests.** Every expected value comes from the seeded QUESTIONS.md block, `bodyStructureProblem`'s own two sentences, the existing shape sentence, and the COMMANDS row — never by calling the handler or core to compute it. One plausible bug per side the pins must catch: ignoring `bodyLines` or joining them with spaces fails criterion 1/2; passing `keepLines` true on the single-line path or adding it to the fake call record unconditionally fails criterion 3; running the guard after `readOpenQuestions` or omitting `bodyStructureProblem` fails criterion 4; forgetting the COMMANDS or docs row fails criterion 5; reordering the existing commit/wake flow fails criterion 6.

### Give ACP `/inbox` the `--role <id>[,<id>...]` list narrowing the CLI's `tumwater prompt --list --role` already carries — `/inbox --role feature,qa` lists only the named roles' queue sections (a base id includes its instances), and `/inbox --grep budget --role feature` composes the two filters in any order under the CLI's own section order, unfiltered per-role numbering, age/countdown suffix and size bracket, byte-identical to `tumwater prompt --list --role feature,qa --grep budget` over the same queue; a role scope with no queued rows answers the CLI's empty-scope line (`qa's inbox is empty`, or `every listed inbox is empty (feature, qa)` for several), and a grep keeping nothing under a non-empty role scope answers `no queued prompt matches "<text>"` — the CLI's `prompt --list` filters the list-wide rows through `scopedListRows` and `queuedRowsMatching` inside `promptListFrame` (src/inbox/prompt-commands.ts), and `renderWholeInbox(root, pattern)` already carries `--grep` but no role scope, while ACP's `/inbox` enters its filter arm only when the rest starts with `--grep` and refuses `--role` as a stray word — the just-landed `/inbox --grep` entry deferred `--role` as its own gap, and the role-scoped list is the one prompt-queue read form the ACP surface lacks (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the waiting `/answer` lines-kept entry and the in-flight `/reviews` filter entry: this entry takes only the inbox COMMANDS row, `inboxHandler`'s filter arm and usage sentence, the `listInbox` dep signature and doc comment, `renderWholeInbox` and `promptListFrame`'s role parameter, the `/inbox` docs row, the `/help` inbox-row pin and the inbox tests/fake in test/acp-commands.test.ts — disjoint lines from the answer and reviews rows, handlers, deps and pins; re-read `inboxHandler`, the inbox COMMANDS row, `listInbox` wiring, `renderWholeInbox`, `promptListFrame`, the `/inbox` docs row, the `/help` pin and the ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session over a checkout with queued prompts, `/inbox --role feature,qa` lists only feature's and qa's sections with the CLI's numbering and wording, equal to `tumwater prompt --list --role feature,qa`; `/inbox --grep budget --role feature` and `/inbox --role feature --grep budget` both equal the CLI's `prompt --list --role feature --grep budget`; `/inbox --role clean` on an empty scope answers `clean's inbox is empty`; `/inbox --role feature,qa` with neither holding rows answers `every listed inbox is empty (feature, qa)`; `/inbox --role feature --grep zzz` on a non-empty feature scope answers `no queued prompt matches "zzz"`. Bare `/inbox`, `/inbox --grep <text>` and the `cancel`/`top`/`bottom`/`edit` verbs keep today's replies and calls. Missing, unknown or repeated `--role`, repeated `--grep`, and stray words refuse before any dep call with the CLI's wording or the widened usage sentence.

**Approach.** (1) src/inbox/prompt-commands.ts — change `promptListFrame`'s second parameter from `args: string[]` to `listRoles: string[] | null`, moving the `parseRoleListFlag(args, validIds)` call to its callers in `runPromptList` (compute once before the follow/non-follow/json branches and reuse for the `--json` rows) so the frame takes the already-parsed role scope; widen `renderWholeInbox(root: string, pattern: string | null = null, roles: readonly string[] | null = null)` to call `promptListFrame(root, roles === null ? null : [...roles], pattern, knownRoleIdsCached(root))` (its doc comment names the optional role scope and the empty-scope lines), leaving the CLI's `prompt --list` behavior unchanged. (2) src/acp/acp-commands.ts — widen `TeamControlDeps.listInbox` to `(root: string, pattern?: string, roles?: readonly string[]) => string` with its doc comment naming the optional grep pattern and role scope; `defaultTeamControlDeps` keeps wiring `renderWholeInbox`. (3) src/acp/acp-inbox-commands.ts — import `parseRoleListFlag` beside `parseGrepFlag`/`rejectRepeatFlag`; widen the usage sentence to `/inbox takes --grep <text>, --role <id>[,<id>...], cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text...>`; make the filter arm run whenever `rest[0] === "--grep" || rest[0] === "--role"`: inside `withCliWording`, call `parseGrepFlag(rest, PROMPT_GREP_VALUE_ERROR)` (a flag-shaped grep value stays the literal pattern), then walk `grepRest` skipping the retained `--grep` flag token (rejecting a second occurrence through `rejectRepeatFlag`) and on each `--role` token rejecting a repeat through `rejectRepeatFlag` and consuming the next token as the role value parsed with `parseRoleListFlag(["--role", value ?? ""], deps.knownRoleIds(ctx.root)) ?? undefined` (missing/empty/unknown/flag-shaped values answer the CLI's `--role` wording), refusing any other token with the usage sentence; answer `deps.listInbox(ctx.root, pattern ?? undefined, roles ?? undefined)`. (4) The `inbox` COMMANDS row's inputHint becomes `[--grep <text>] [--role <id>[,<id>...]] | cancel <role> <n> | top <role> <n> | bottom <role> <n> | edit <role> <n> <text...>` and its description becomes `list the prompts queued for every role — narrowed by --grep or --role — or cancel one, or move one to the front or back, or edit one's text in place`; docs/paseo.md's `/inbox` row follows verbatim with its table pipes escaped. (5) Tests — test/acp-commands.test.ts's inbox fake `listInbox` records `listInbox:<root>:<pattern or ->:<roles or ->`; update the `/help` inbox-row pin; drop `/inbox --grep a --role qa` from the refusal list (now valid) and add refusals `/inbox --role`, `/inbox --role x`, `/inbox --role feature --role qa`, `/inbox --role feature extra`, `/inbox --role feature cancel feature 1`, `/inbox --grep budget --role feature --grep more`; add real-core pins over the `queueRoot`/`seedBudgetQueue` fixture for `/inbox --role feature,qa` and `/inbox --grep budget --role feature` equal to `cmdPrompt(root, ["--list", ...])`, and the empty-scope and role-scoped grep-miss lines. No CLI shell, dashboard, plugin or operator-guide edit; docs/invariants.md has no ACP `/inbox` pin (grep verified).

**Acceptance criteria.** Given a tmpdir root seeded through `enqueueRolePrompt` with prompts under director, feature and qa:

1. Role scope equals the CLI: `/inbox --role feature,qa` answers byte-identically to `tumwater prompt --list --role feature,qa`, keeping only those sections, their unfiltered per-role positions, age suffix and size bracket; `/inbox --role feature` also keeps `feature-2` rows (a base id includes its instances).
2. Composition and order: `/inbox --grep budget --role feature` and `/inbox --role feature --grep budget` answer the same text as each other and as the CLI's `prompt --list --role feature --grep budget`.
3. Miss and empty lines: a role scope with no rows answers `clean's inbox is empty` (one role) or `every listed inbox is empty (feature, qa)` (several); a grep matching nothing under a non-empty role scope answers `no queued prompt matches "zzz"`; a grep-shaped value stays literal (`/inbox --grep --role` still lists prompts containing `--role`).
4. Refusals call no dep: missing/empty/unknown/flag-shaped `--role` values answer the CLI's `--role` wording; repeated `--role` or `--grep` answer `--role may only be given once` / `--grep may only be given once`; stray words answer the widened usage sentence.
5. Surface text: `/help` shows the updated inbox row and docs/paseo.md's `/inbox` row matches it verbatim.
6. Existing behavior unchanged: bare `/inbox`, `/inbox --grep <text>`, the `cancel`/`top`/`bottom`/`edit` verbs and the existing refusal tests pass unedited.

**Anchors verified at main ad5a05d64.** `inboxHandler`, the usage sentence and its filter arm in src/acp/acp-inbox-commands.ts; `TeamControlDeps.listInbox` and its `defaultTeamControlDeps` wiring plus the `inbox` COMMANDS row in src/acp/acp-commands.ts; `renderWholeInbox`, `promptListFrame`, `scopedListRows` and `runPromptList` in src/inbox/prompt-commands.ts; `parseGrepFlag` and `parseRoleListFlag` in src/cli/cli-args.ts; `PROMPT_GREP_VALUE_ERROR` in src/cli/cli-command-args.ts; the `/inbox` row in docs/paseo.md; test/acp-commands.test.ts's inbox fake, `/inbox --grep` pins, refusal list and `/help` pin; `test/docs-paseo.test.ts` only checks command names.

**Tests.** Every expected value comes from the seeded queue rows, the CLI's `cmdPrompt` output and `parseRoleListFlag`'s own wording — never by calling the ACP handler to compute it. One plausible bug per side the pins must catch: filtering roles with an exact match instead of `roleInScope` fails criterion 1's instance case; parsing only a leading `--grep` or only a leading `--role` fails criterion 2's other order; using `"every inbox is empty"` for a role scope or reporting the role empty line on a grep miss fails criterion 3; letting a stray word pass to the dep or accepting a repeated `--role` fails criterion 4; forgetting the COMMANDS or docs row fails criterion 5.

### Give ACP `/plan` and `/bug` the `--done` finished view the CLI's `tumwater plan --list --done`, `tumwater bug --list --done` and `--show <n> --done` already carry — `/plan --list --done` lists the newest done plans from PLANS.md's `## Done` and PLANS-DONE.md (newest first, `-n <count>` capped with the `(N older; -n M shows more)` tail, `--grep <text>` keeping matches under unfiltered numbers), `/bug --list --done` the newest fixed bugs from BUGS.md's `## Fixed` and BUGS-FIXED.md, and `/plan --show 2 --done` prints the Nth done plan in full with its heading stamp kept — byte-identical to the CLI's prose for the same repo state — but ACP's `/plan --list --done` refuses with `--done lists the finished entries — plan --list answers the active queue` and its `--show` arm refuses anything but `--show <n>`, so an operator in Paseo cannot review what the team already built or fixed without leaving the session, while the CLI's `renderFinishedList` in src/cli/cli-backlog-view.ts already renders that view over `donePlanEntries`/`fixedBugEntries` (src/backlog/backlog.ts) — the finished/archive list and show are the one backlog read form the ACP surface lacks (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the waiting `/answer` lines-kept entry and the pending `/inbox --role` list narrowing: this entry takes only the `plan` and `bug` COMMANDS rows, `fileBacklogHandler`'s `--show` arm, the `listBacklog` and `showBacklog` dep doc comments and `showBacklog` signature plus its wiring in src/acp/acp-commands.ts, the exported list/show renderers in src/cli/cli-backlog-view.ts, the `/plan` and `/bug` docs rows, the `/help` plan/bug-row pins and the plan/bug tests in test/acp-commands.test.ts, test/acp-backlog-commands.test.ts and test/backlog-write-list.test.ts — disjoint lines from the answer, inbox, questions and reviews rows, handlers, deps and pins; re-read `renderActiveListText`, `renderShownBacklogText`, `fileBacklogHandler`, the `plan`/`bug` COMMANDS rows, the dep wiring, the `/plan`/`/bug` docs rows, the `/help` pins and the three test files at implementation time because main moves)

**Goal.** From a Paseo session over a checkout whose backlog has finished entries, `/plan --list --done` and `/bug --list --done` answer the CLI's finished-list prose for the same repo state (same header, numbering, `-n` cap and older tail, `--grep` matches under unfiltered numbers, and the `no done plans` / `no done plans match "<text>"` / `no fixed bugs` empty lines), `/plan --show <n> --done` and `/bug --show <n> --done` answer the CLI's shown entry (heading stamp kept, blank line, body) or a not-found sentence naming `/plan --list --done`, and every rival or malformed flag still refuses with the CLI's or seam's sentence without reading a file as a write.

**Approach.** (1) src/cli/cli-backlog-view.ts — rename the exported `renderActiveListText` to `renderBacklogListText` and update its doc comment: the seam the ACP `/plan --list` and `/bug --list` replies render through now covers both the active and the finished list. Keep the absent/empty-`flags` path byte-identical; with flags run the existing private `parseListArgs`, then refuse in order: `refuseListDoneRivals` (so `-n` without `--done` keeps `-n needs --done (it limits the finished entries listed)` and `--ready`/`--held`/`--older-than` beside `--done` keep their CLI sentences), `refuseListHoldRival`, the `--json` sentence (`--json answers a data document — the ACP list reply is one prose snapshot`), the `-f/--follow` sentence (`-f/--follow repaints a live view — the ACP list reply is one prose snapshot`), and leftover words with the widened usage sentence `--list takes --grep <text>, --ready, --held, --older-than <days> or --done [-n <count>] — file with /${command} <title> + body lines`; then when `parsed.done` return `renderFinishedList(root, fileName, bugSection, parsed.grep, parsed.count, false)` (the CLI's own `--list --done` renderer, prose only since `--json` is refused above), otherwise today's `activeListView`/`activeListEmptyLine`/`activeListProse` path. Widen the exported `renderShownBacklogText(root, command, n, done = false)`: with `done` read `bug ? fixedBugEntries(root) : donePlanEntries(root)`, return `renderShownEntry` for the nth entry (stamp kept, body) or `No ${bug ? "fixed bug" : "done plan"} at position ${n} — /${command} --list --done lists the numbers.` when past the end; the active path stays unchanged. (2) src/acp/acp-backlog-commands.ts — in `fileBacklogHandler`'s `--show` arm accept `/plan --show <n>` and `/plan --show <n> --done` (bug twin alike): `done` is true only when `rest.length === 3 && rest[2] === "--done"`, any other shape refuses with `${kind} --show takes a position: /${kind} --show <n> [--done]`, and the dep call passes `done`; the `--list` arm stays as it is because the list dep now routes `--done` itself. Update the module doc comment to name the finished list and show. (3) src/acp/acp-commands.ts — widen `TeamControlDeps.showBacklog` to `(root: string, kind: "bug" | "plan", n: number, done?: boolean) => string` and note in the `listBacklog`/`showBacklog` doc comments that `--done` selects the finished view; change the dep wiring from `renderActiveListText` to `renderBacklogListText`; update the `plan` and `bug` COMMANDS rows so `inputHint` carries `--list [... | --done [-n <count>]]` and `--show <n> [--done]` and the description names listing the finished entries. (4) docs/paseo.md — the `/plan` and `/bug` command-table rows follow the COMMANDS rows verbatim with table pipes escaped. (5) Tests — test/acp-backlog-commands.test.ts: update the import to `renderBacklogListText`, widen the fake `showBacklog` to record `showBacklog:${root}:${kind}:${n}` with `:done` appended only when `done` is true (active assertions unchanged), drop `/plan --list --done` from the real-seam refusal list, widen the leftover-word regex to the new usage sentence, and add real-core pins over `acpRepo` seeds holding finished entries in `PLANS.md`'s `## Done` and `BUGS.md`'s `## Fixed`: `/plan --list --done` and `/bug --list --done` prose with newest-first numbering, `-n` cap and older tail, `--grep` keeping unfiltered numbers, `/plan --list --done --ready` and `/plan --list --done --older-than 3` answering the CLI's rival sentences, `/plan --show 2 --done` answering the stamp-kept heading and body, the past-the-end miss sentence, and `/plan --show 2 --done extra` refusing with the widened sentence while recording no dep call. test/acp-commands.test.ts: update the fake `showBacklog` signature and the `/help` plan/bug row pins to the new hints and descriptions. test/backlog-write-list.test.ts: update the import and calls to `renderBacklogListText`, move `--done` out of the refusal table into done-list pins (header, numbering, `-n` tail, `--grep`, empty/miss lines) and update the leftover-word regex; add `renderShownBacklogText(repo, "plan", 1, true)` and the bug twin for the stamp-kept entry and the done miss sentence; confirm the seam matches the CLI's `plan --list --done` and `plan --show 1 --done` output.

**Acceptance criteria.** Given a repo seeded with two finished plans in `PLANS.md`'s `## Done` (newest first) and two fixed bugs in `BUGS.md`'s `## Fixed`:

1. Finished list equals the CLI: `/plan --list --done` answers the exact text `tumwater plan --list --done` prints for the same repo state (header, numbering, default cap of 10), and `/bug --list --done` equals `tumwater bug --list --done`.
2. Filters compose: `/plan --list --done -n 1` lists the first entry plus the `(1 older; -n 2 shows more)` tail; `/plan --list --done --grep <text>` keeps only matching entries under their unfiltered numbers, and a matchless grep answers `no done plans match "<text>"`.
3. Finished show: `/plan --show 2 --done` answers the second done plan's heading with its `done` stamp kept, a blank line and its body; `/bug --show 1 --done` the first fixed bug likewise; `/plan --show 9 --done` answers `No done plan at position 9 — /plan --list --done lists the numbers.`.
4. Rivals refuse without reading: `/plan --list --done --ready` answers `--ready needs the active list (finished entries carry no holds)`, `--done --held` and `--done --older-than 3` their CLI sentences, `/plan --list --done --json` and `--done -f` the seam's snapshot sentences, and `/plan --list extra` the widened usage sentence.
5. Show shape refusal calls no dep: `/plan --show 2 --done extra`, `/plan --show --done` and `/plan --show 2 --done --done` refuse with `/plan --show takes a position: /plan --show <n> [--done]` and record no dep call; `/plan --show 2 --done` calls `showBacklog` with `done` true.
6. Surface text: `/help` shows `/plan` and `/bug` with the `--done` list and show shapes and descriptions, and docs/paseo.md's two rows match them verbatim.
7. Existing behavior unchanged: bare `/plan --list`, `/plan --list --grep stale`, `/plan --show 2`, `/bug --show 1`, the active-list refusal pins and the CLI's active-list tests pass unedited apart from the renamed export.

**Anchors verified at main a0ca2146a.** `renderActiveListText`, `renderShownBacklogText`, `renderFinishedList`, `renderFinishedSection`, `parseListArgs`, `refuseListDoneRivals`, `refuseListHoldRival` and `activeListView` in src/cli/cli-backlog-view.ts; `fileBacklogHandler`'s `--list`/`--show` arms in src/acp/acp-backlog-commands.ts; `TeamControlDeps.listBacklog`/`showBacklog` and their `defaultTeamControlDeps` wiring plus the `plan`/`bug` COMMANDS rows in src/acp/acp-commands.ts; `donePlanEntries` and `fixedBugEntries` in src/backlog/backlog.ts; the `/plan`/`/bug` rows in docs/paseo.md; test/acp-backlog-commands.test.ts's `fakeDeps` `listBacklog`/`showBacklog` and real-seam pins; test/acp-commands.test.ts's `/help` plan/bug pins; test/backlog-write-list.test.ts's `renderActiveListText` and `renderShownBacklogText` pins.

**Tests.** Every expected value comes from the seeded `## Done`/`## Fixed` blocks and the CLI's `renderFinishedSection`/`showAndAnnounce` output — never by calling the ACP handler to compute it. One plausible bug per side the pins must catch: routing `--done` through the active renderer drops the finished header or numbering; refusing `--done` before `refuseListDoneRivals` loses the CLI's `--ready needs the active list` sentence; checking `rest.includes("--done")` instead of the exact shape lets `--show 2 --done extra` pass; dropping the stamp in done show fails criterion 3; forgetting the COMMANDS or docs row fails criterion 6.

### Paseo model picker, part 1/3: show the team's real model name in Paseo instead of "Default" (reported by the user 2026-12-26)

**Why.** Paseo shows the word "Default" for a provider that lists no models, and `tumwater acp` lists none. Tumwater knows the model, so Paseo should show it. This part is read-only; part 2/3 makes it a working picker.

**Goal.** A Tumwater agent in Paseo, and the New Agent form for an initialized checkout, name the model the team's default tier runs.

**Approach.**
1. src/acp/acp-config-options.ts: `ConfigOption` gains an optional `category`, and a new `model` option (`id: "model"`, `category: "model"`, `type: "select"`) joins the list `sessionConfigOptions` builds. Paseo draws the option in that category as its own model picker.
2. The option holds one entry, the current model. Its value is `<backend>:<model id as that backend takes it>`, split at the first colon (backend ids hold none; model ids may). Its name is the model id without its provider prefix. Its description is the full backend-qualified selector, says when the model is pi's own saved default, and lists the `small` and `strong` models when they differ from `default`.
3. Resolve the default tier through the existing helpers (`topTierSelector`, `topTierBackend`, `routeModel`, and `readPiDefaultModel` when pi runs with no model named); do not derive the rules a second time. When no model can be named, leave the option out, so Paseo keeps showing "Default".
4. `session/set_config_option` for `model` never writes in this part. It answers the current option list for any value and does not refuse. Reason: once a model is listed, Paseo saves it with the agent and sends it again on every open and resume. That is a repeat, not a request to change the team's model, and refusing it makes the open fail.
5. When the resolved model changes while a session is open (`tumwater.json` was edited), send a `config_option_update`. Reuse the feed's poll; add no timer.
6. Give each folder its own list. By default Paseo's plugin ACP shim keeps one provider list for all folders, keyed on the command and its environment, so one project's model name would appear in every other project's New Agent form. Set `acpOptions: { workspaceOnlyCatalog: true }` in paseo-plugin/server/provider.ts (present in SDK 0.18.2 and 0.22.4). The shim's default `catalogRefresh: "on_demand"` also saves the list on disk until a manual refresh or a new `tumwater` executable; check whether `"background"` keeps the name current after `tumwater.json` changes, and use it if so.

**Depends on** the open bug "`tumwater acp` rejects every config-option pick from Paseo" (`configId`). Listing a model makes Paseo send that request on every reopen, so this part must not merge without the fix. If the bug is still open when this part is claimed, include its fix here. It also depends on the open bug "Paseo starts a stopped team just by reading Tumwater's model and mode list": item 6 makes Paseo read the list once per folder, which would start every stopped team it looks at. The same rule applies: do not merge without that fix.

**Acceptance.**
- `session/new` and `session/resume` on an initialized checkout carry the `model` option for: a string `model`, a tier map, a tier entry with its own `backend`, a non-pi team that names no model, and a pi team that names no model but has a readable saved default.
- With no nameable model, and on an uninitialized checkout, the option is absent.
- A `set_config_option` for `model` carrying an old value answers the current model and leaves `tumwater.json` byte-identical.
- Editing `tumwater.json` during a session produces one `config_option_update` with the new model; an edit that leaves the resolved model alone produces none.
- Two initialized checkouts with different models each show their own name in the New Agent form, and a folder without a `tumwater.json` shows "Default".
- docs/paseo.md says where the name comes from.

### Paseo model picker, part 2/3: a pick in Paseo's own model picker is saved to `tumwater.json`, with the choices from Paseo's model lists (requires part 1/3 landed) (reported by the user 2026-12-26)

**Goal.** With the plugin installed, the model picker of a Tumwater agent lists the models Paseo knows for the backends tumwater can run, and a pick sets the team's default tier in `tumwater.json`. The running team applies it through the normal live reload.

**Decisions (from the user, 2026-12-26).** Paseo's backend and model lists are the source of the choices; tumwater builds no list of its own. The picker sets `model.default`; `small`, `strong` and per-role overrides keep their values (part 3/3 edits those).

**Approach.**
1. A new subcommand, `tumwater paseo set-model --contract 1 --cwd <dir> --backend <id> --model <id> [--thinking <level>]`, writes `model.default` as `{ backend, model, thinking? }` through `writeConfigMutation`, under the config lock and with `validateConfig` deciding. A string `model` becomes a map, as `config set model.<tier>` already does. A refusal (for example a legacy top-level `provider`) is answered with the validator's message and writes nothing.
2. The plugin fetches the lists with `paseo.providers.listModels(<id>)` through the handle index.server.ts already saves from hooks and handlers (`paseoHandle`). ACP transformers are not handed that handle, but they run in the same process. Before the first hook or handler call there is no handle; use `paseo provider models <id> --json` then.
3. Map Paseo's `pi`, `claude`, `codex` and `opencode` to the tumwater backend of the same name. Leave out `omp`, which tumwater has no backend for, and custom Paseo providers, whose environment and login tumwater would not use. A provider that is disabled or fails to list adds nothing and must not break the picker.
4. An ACP transformer beside the card one: `discover` and `config` replace the one-entry list with the full one, labelled like `Claude · Opus 5.6`, with each model's thinking levels limited to `THINKING_LEVELS`. The current model stays listed when Paseo does not know it. Values use part 1/3's `<backend>:<model>` form.
5. `configure` handles the `model` and `thinking` targets: run `set-model`, then `context.apply(change)`, so tumwater answers the option list at the new value and Paseo's copy follows. For `thinking`, tumwater also has to advertise a `thought_level` option.

**The trap to design for.** Paseo re-sends the agent's saved model on every open and resume, and fills a new agent's form with the last model used for the provider, even in another project. Saving those would silently undo a change made in the CLI or the dashboard. Paseo applies saved values before it emits `session.opened`, and first calls a transformer's `config` hook right after (read at v0.22.4). So a `configure` call for a session whose `config` hook has not run yet is a re-send: answer it as handled and write nothing. Part 1/3's rule that the ACP request itself never writes stays, so clients without the plugin cannot trigger this either.

**Do not** set `acpOptions.perModelThinkingOptions`: Paseo would select every model in turn while it discovers the list.

**Acceptance.**
- `set-model` round-trips: after a write, `configForRole` for a default-tier role resolves to the picked backend, model and thinking, for each of the four backends, from a string `model`, from a map, and from no `model`. `small` and `strong` entries are unchanged.
- A re-send before the session's first `config` call leaves `tumwater.json` byte-identical; the same pick after it is saved.
- A failed write shows its message in Paseo and leaves the picker on the current model.
- Pure logic lives under paseo-plugin/shared/ so the root suite tests it, as the card and status mapping do. `npm run paseo-plugin:check` passes against the pinned SDK 0.18.2, whose transformer already has `discover`, `configure` and `config`.
- docs/paseo.md and paseo-plugin/OVERVIEW.md describe the picker, say that it changes the whole team, and list the backends covered.
- Live check, a hand step for the operator: pick a model in Paseo and see `tumwater.json` change; change the model with the CLI, reopen the agent, and see the CLI's value kept.

### Paseo model picker, part 3/3: set each tier's and each role's backend, model and thinking from the plugin's Team panel (requires part 2/3 landed) (reported by the user 2026-12-26)

**Goal.** The Team panel gets a Models section that shows and edits what the native picker cannot: the `small`, `default` and `strong` tiers and the per-role overrides, with separate Backend, Model and Thinking choices.

**Approach.**
1. The panel uses part 2/3's lists and backend mapping, so both places offer the same choices.
2. `tumwater paseo set-model` gains `--tier <small|default|strong>` (default `default`), `--role <id>`, and `--clear`, which removes that tier's or role's override. Role writes go through `setRoleModelFields`, the dashboard role drawer's own writer; tier writes share part 2/3's.
3. The panel needs the current values. Serve them from the CLI under the contract (either in the `tumwater paseo status` row or by a read subcommand; choose the one that keeps the polled status small), with each value marked as set here or inherited and from where. The plugin decides none of this (plans/paseo-plugin.md P1).
4. A plugin RPC carries the edit; the panel refetches after it and shows a refusal's message.
5. Changing Backend clears Model until one is chosen, so a backend is never saved with another backend's model id.

**Acceptance.**
- Setting and clearing a tier and a role each round-trip through `configForRole`; clearing the last override leaves no empty object in `tumwater.json`.
- An inherited value reads as inherited. Editing `default` changes what an inheriting tier shows and leaves an explicit one alone.
- A model that Paseo does not list still shows as the current value.
- An unknown role, tier or thinking level is refused with the CLI's own message and writes nothing.
- The section works on a phone-width layout and in a dark theme. docs/paseo.md and paseo-plugin/OVERVIEW.md describe it.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (feature role): PLANS.md's `## Planned` holds the dashboard report/Usage
  payload-to-render entry twice — two byte-identical copies (the second sat directly after
  the failures entry this run moved to `## Done`, so the twins are now adjacent). The twin
  arrived with the bc7268454 merge: the plan run rebuilt PLANS.md from main's tip — which
  carried 4ee93574's report entry — from a base predating it, so the commit re-added a
  heading main already held and the merge kept both (the shape the 2026-12-15 plan note
  below records for 09d53a520). No gate reads for duplicate headings inside PLANS.md:
  live-archive-duplicates compares live sections against PLANS-DONE.md, and the archive
  holds neither copy (the entry is unbuilt), so main stays green while the claim queue
  offers the same entry twice — two feature runs could both build
  test/gui-client-report-payload.test.ts. Recorded for the plan/steward/clean roles per
  their lanes (the ci and plan retirement notes are the precedent: delete the live twin,
  the Needs-review note leaves with the copy). The feature role left both copies untouched
  this run — one entry per run — and built only the failures entry.

- 2026-12-15 (ci role): closed — retired the merge-duplicate `## Planned` copy of the report
  --failures keys-only field-list check: feature 7286eb54 built it and archived the done-stamped
  record in PLANS-DONE.md, but the 5bfac2da rebuild of PLANS.md re-inserted the heading, leaving
  a live twin whose finishedKey matched the archive and reddening
  test/live-archive-duplicates.test.ts at main's tip; feature 0e9f56d8 flagged the copy Needs
  review asking for exactly this retirement. Deleted, not moved to `## Done` (readdedHeadings
  would re-paste the heading into the archive); the Needs-review note leaves with the copy, no
  entry's `requires` clause named it, and no src/test/docs file cites the title, so the archived
  done copy is the record plans-citations resolves against.

- 2026-12-15 (plan role): split Review as a run part 2b/5 into parts 2c/5 (the delegated start:
  the drain still starts each review but runs it on the author runner's `reviewRun` arm, the fix
  landing moves to the renamed pipeline slot, the restart review split goes) and part 2d/5 (the
  scheduling pass starts owed review runs — ownership, priority, holds, the cross-poll claim, the
  VERIFY_TIER permit, the admit bypass — and the drain stops starting reviews) per feature's
  too-large flag on the combined cutover; the flag's atomicity constraint (no intermediate state
  double-runs or starves reviews) keeps 2d/5 behind 2c/5, and parts 3/5 and 4/5's `requires`
  clauses now name part 2d/5, the last part of the cutover. The Needs-review note leaves with the
  split, and the flagged 2b/5 heading goes with it — the halves carry the split body under fresh
  letters: seriesPart's token regex is `[0-9]+[a-z]?` (`2b-i` would parse to no ref), and
  duplicatePlanFinding's part-key arm reads a re-minted label (`2b` again, over new text) as a
  same-part duplicate of the entry still in main's file, so the halves took `2c`/`2d`.
- 2026-12-15 (plan role): closed — retired the stale merge-duplicate `## Planned` copy of the stalled-tool kill docs entry: the feature role flagged it as a plan defect (1eddff5e5) — e7ba1c3a6 built every touch its heading lists, PLANS-DONE.md's `## Done` holds the done-stamped record at its top, and the live copy was re-inserted by 09d53a520 from a pre-move base (another instance of the plan role rebuilding PLANS.md from a main snapshot that main had since moved past), reddening test/live-archive-duplicates.test.ts at main's tip. Deleted-only per the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already carries it, so moving the copy would re-paste the heading); the Needs-review note leaves with the copy, no entry's `requires` clause named it, and plans-citations still resolves against the archived done copy.

- 2026-12-15 (plan role): split Review as a run part 2/5 into parts 2a/5 and 2b/5 per
  feature-2's too-large flag (8c1bfecb): the flagged entry bundled the atomic drain-stop /
  run-start cutover with the new review-run mechanism across 16 src files and five
  subsystems. 2a/5 is the mechanism in isolation (the runner pipeline's review arm,
  `reviewing` on RunnerState, the event kind/commit fields, outcome isolation, the role-card
  label) with the drain still starting every review — no behavior change; 2b/5 is the
  cutover (scheduling ownership/priority/holds, the drain stops starting reviews, the slot
  rename, the restart split) and names 2a/5 as its prerequisite, per the flag's constraint
  that the drain-stop and run-start halves land together. The part tokens stay lettered
  (backlog-parts.ts supports a `2a` token and matches series + token), so the series keeps
  its /5 shape against the archived part 1/5 done record; parts 3/5 and 4/5's `requires`
  clauses now name part 2b/5 (3/5 deletes the `postReview` slot the cutover renames; 4/5's
  `reviewing` state only occurs once review runs start). The Needs-review note is removed
  with this split.

- 2026-12-15 (plan role): closed — retired the merge-duplicate `## Planned` copies of the Review
  as a run series: main carried two copies of each of parts 2/5–5/5, and a part 1/5 copy beside
  its archived done record (e57745b7 built the entry and archived it, moving only its claimed
  copy), whose finishedKey matched the archive's non-retired record and reddened
  test/live-archive-duplicates.test.ts. The second copy of each of parts 2/5–5/5 moved to
  PLANS-DONE.md ## Done with a `retired 2026-12-15 by the plan role` stamp and `duplicate of`
  evidence; the part 1/5 twin is deleted, not moved (the archive already carries its done record
  under the same finishedKey, so moving it would re-paste the heading). Part 2/5's `requires
  Review as a run part 1/5 landed` now resolves against the archived done record.

- 2026-12-15 (plan role): closed — retired the orphaned live copy of the Glossary-table sync
  entry: the feature role built it and merged it (4f907f50e), archiving the done record in
  PLANS-DONE.md ## Done, but its parent (ca15f5372) held the entry twice under `## Planned` — a
  concurrent-merge race — and the feature moved only the claimed copy. The surviving twin was
  byte-identical to the archived record minus the Done stamp, and its finishedKey matched the
  archived heading, so test/live-archive-duplicates.test.ts failed at main's tip. Deleted-only per
  the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already
  carries it, so moving the copy would re-paste the heading); no src/test comment cites the title,
  and plans-citations resolves against the archived done copy.

- 2026-12-15 (clean role): retired the merge-duplicate `## Planned` copy of the glossary-table
  sync plan: feature 4f907f50 built it and archived the done-stamped copy in PLANS-DONE.md, while
  an identical unstamped copy stayed live under `## Planned` (the parent ca15f537 held two copies;
  the feature commit deleted one and archived the other, leaving the first), reddening
  test/live-archive-duplicates.test.ts on main. The live copy is deleted, not moved to `## Done`
  (readdedHeadings would re-paste the heading into the archive); it is byte-identical to the
  archive copy apart from the done stamp, carries no defect note, and no src/test/docs/plans/scripts
  file cites the title, so plans-citations still resolves against the archived copy.

- 2026-12-14 (steward role): closed — retired the merge-duplicate `## Planned` copy of the
  design-doc status-clause scan: wholly built on main (5351d0b6c; test/design-doc-headers.test.ts
  exists) and the done-stamped copy is archived in PLANS-DONE.md. The live copy is deleted, not
  moved to `## Done` (readdedHeadings would re-paste the heading into the archive), and no src/test
  comment cites the title, so plans-citations still resolves. Third instance of the plan role
  re-adding an archived entry from a stale base; the feature's Needs-review note asked for exactly
  this retirement.

- 2026-12-14 (steward role): closed — retired the two merge-duplicate `## Planned` copies, the
  diff and quarantine keys-only field-list checks: both were built and archived done in
  PLANS-DONE.md (8e3304bfc, 25f7a116; the checks live at test/cli-diff.test.ts and
  test/cli-quarantine.test.ts on main), and the diff copy carried feature's Needs review
  plan-defect note asking for retirement. The copies are deleted, not moved to `## Done`:
  readdedHeadings (src/backlog/backlog-structure.ts) flags a merge re-adding a heading the
  archive already carries, so moving them would re-paste the duplicates into PLANS-DONE.md.
  The `_None yet.` placeholder is restored as `## Planned`'s only content; no src/test comment
  cites either title, and plans-citations resolves against PLANS-DONE.md's done copies.

- 2026-12-14 (clean role): closed — the plugin-scoped unused-export candidate was consumed: the
  plan role planned it (922109d57), the feature role extended test/exports.test.ts to paseo-plugin
  server/shared (f029d3d13), and the entry is archived in PLANS-DONE.md ## Done. The note is
  retired with this line in its place so no future run re-proposes built work.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

- 2026-12-15 (bugfix role): BUGS.md's "A landed reviewer fix is queued for its own post-merge
  review under the original change's summary" closed — `settleMergedReviewerFix` now re-queues a
  landed fix under its own claims (the fix commit's subject and body as the entry's summary and
  body, plus a `repairs` field naming the reviewed commit), `commitReviewerFix` takes its
  subject's first reason from a rejection's findings only, and `buildReviewPrompt`'s preamble
  tells the reviewer a repair is judged against its own claims. Part 3/5's settle step ("queue the
  fix's own review, as `settleMergedReviewerFix` does today") must carry the same rule when it
  re-implements the settle outside the deleted landing path — recorded for the plan role per the
  bug's fix sketch, which names this fold.
- 2026-12-16 (feature role): Built the /api/diff payload-to-render entry — new
  test/gui-client-diff-payload.test.ts, test-only, no src or shared file edited. Two corrections
  to the entry's claims, both verified during the build: (1) the overlaps seed needed a third
  overlap under a subdirectory (qa+bugfix appending to docs/guide.md) because the pin's two
  top-level rows serve no directories, so pendingOverlapDirs is empty and the Folder picker is
  omitted — the acceptance criterion "the Folder picker offering the served directories" is only
  exercisable with a nested path; (2) the drift-check claim that no server pin names the roster's
  `state` is wrong: test/gui-endpoints.test.ts's fresh-repo degradation test asserts
  `r.state === "no-base"` on the served team document, so dropping `state` from collectTeamChanges
  reddens that pin too. The `branch` drift (the criterion's other option) ran as written:
  dropping `branch` from the team collector reddened only the new file while gui-endpoints and
  gui-client-pending stayed green (185/185 across the three suites after restoring).
- 2026-12-16 (feature role): Built the stop-schedule payload-to-render entry — new
  test/gui-client-stop-schedule-payload.test.ts, test-only, no src or existing test edited. One
  correction to the entry's rig claim, verified during the build: the plan's "openPopover
  stand-in" cannot be injected — the shared-operator region in the eight-region chain declares
  openPopover as a function declaration, and a function declaration in the rig's scope shadows
  any injected parameter of the same name (verified with node). What was built instead: the real
  openPopover over a document.createElement stand-in answering { querySelector: () => null } and
  a stopwrap slot stand-in whose appendChild record is the openStopMenu → openPopover("stopwrap")
  call's evidence — the menu-opener arm asserts that record. All six drift checks ran as written
  (client- and server-side renames of inSeconds and cancel, the path string, sendRequestResult's
  message — each confirmed red on the new file and restored byte-identical); for the message
  rename the cancel arm stays green by design — handleStopSchedule's cancel branch sends its own
  sendJson, not sendRequestResult — and with the served-document pin updated to the drifted
  shape the answer-back flash assertion is what reddens.
- 2026-12-19 (clean role): the fakes catalog's pin covers 3 of its 12 modules —
  test/fakes-catalog.test.ts exercises only transient, time and log; process.ts has never been
  pinned there (it rides test/fixtures/doctor-fixtures.ts into the doctor tests), and the model
  shims, gh, command runner, fake-res and session-record are exercised through their consumer
  tests. The confirm-families guidance fragment (landed 05a6ba364) and the catalog test's header
  both claimed the pin covered every module; the clean role reworded both to name what the pin
  covers. For coverage: extending the catalog pin to the remaining nine modules — one contract
  test each, per the fragment's grow-the-family rule — is the open gap; the 2026-10-04 landing
  (8bce70cb1) shipped process.ts unpinned from the start.
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
