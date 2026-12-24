# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/questions` the answered-questions view the CLI and the dashboard already carry — `tumwater questions --answered` lists the answered questions newest-first through `answeredQuestionList`'s own prose (src/backlog/backlog-question-answer.ts, positions the `--show <n> --answered` detail consumes) and `tumwater questions --show <n> --answered` renders one in full through `renderShownQuestion`, while the dashboard's Questions tab paints an "Answered recently" section from `answeredQuestionSummaries` (src/ui/gui/gui-client-backlog.ts) — but ACP's `/questions` lists only `## Open`: a grep for `answered` across src/acp/ finds no answered read, the handler's `readOpenQuestions` dep is the open payload only, and the done `/questions --show` entry scoped answered viewing out as "a later entry if the gap proves real" — so an operator on the phone can answer a question but cannot see what the team already decided without leaving the session, while `/questions --answered` and `/questions --show <n> --answered` could answer the CLI's own prose through two new deps — the fix adds an `--answered` arm to `questionsHandler` ahead of the shipped scan (a rest carrying `--answered` never reaches the open-list or filter parse): rest exactly `--answered` answers `deps.listAnsweredQuestions(ctx.root)` (wired in `defaultTeamControlDeps` as `answeredQuestionList(root, answeredQuestionCount(root))` — the whole section, so the CLI-only `-n` shows-more tail never appears in the phone reply — the CLI's prose verbatim, the `no answered questions` empty line included), rest exactly `--show <n> --answered` answers `deps.showAnsweredQuestion(ctx.root, n)` (`answeredQuestionAt` + `renderShownQuestion`, null past the end) or the family past-the-end sentence `No answered question at position <n> — /questions --answered lists the numbers.`, and every other rest carrying `--answered` refuses with one usage sentence naming the two forms, recording nothing — two new required `TeamControlDeps` members after `readOpenQuestions`, the questions COMMANDS row's inputHint and description appending to the merged `/questions --grep/--role` filters entry's shipped forms, and docs/paseo.md's `/questions` row following; the CLI's `--grep`/`--role`/`-n`/`--json`/`-f` forms on the answered list stay on the CLI and the dashboard (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and test/acp-backlog-commands.test.ts with the merged `/reviews` entry — now on main, its `reviewsHandler`, its two deps and its two fake members already shipped — and takes different lines of each: the `--answered` arms of `questionsHandler` and this entry's two deps after `readOpenQuestions` land beside the reviews code; the two new required members break only the full-literal fakes in test/acp-commands.test.ts and test/acp-backlog-commands.test.ts (the docs-paseo and docs-cli-acp stub fakes cast `as unknown as TeamControlDeps`), which already carry the reviews entry's two members; the COMMANDS row and the docs `/questions` row append onto lines the merged filters entry shipped — re-read the handler, the row, the docs row and the fakes at implementation time because main moves)

**Goal.** From a Paseo session on an initialized checkout, `/questions --answered` answers the CLI's `tumwater questions --answered` list prose for the root's QUESTIONS.md — the answered questions newest-first (the file appends, so file order reversed), numbered by the positions `/questions --show <n> --answered` consumes, each line the title and the collapsed `**Answered …` decision line — and answers `no answered questions` when the file's `## Answered` section holds none. `/questions --show <n> --answered` answers that position's question in full through the CLI's own renderer (heading text, a blank line, the whole body), and a past-the-end position answers `No answered question at position <n> — /questions --answered lists the numbers.` Every rest carrying `--answered` that is not exactly one of the two forms refuses with the usage sentence naming them and records no dep call. The open forms — `/questions`, `/questions --show <n>`, the merged filters entry's `--grep`/`--role` arms, `/answer` — answer byte-identically to today: the answered positions are a separate newest-first numbering and `/answer` keeps consuming the open list's numbers.

**Approach.** (1) src/acp/acp-commands.ts — two new required `TeamControlDeps` members after `readOpenQuestions`, each with a doc comment naming its CLI twin: `listAnsweredQuestions: (root: string) => string` (the CLI's `questions --answered` list prose) and `showAnsweredQuestion: (root: string, n: number) => string | null` (the nth newest answered question rendered by `renderShownQuestion`, null past the end). `defaultTeamControlDeps` wires them as inline arrows — `listAnsweredQuestions: (root) => answeredQuestionList(root, answeredQuestionCount(root))` (the whole section, so the CLI's `-n <count>` shows-more tail, a flag ACP does not carry, never appears in the phone reply) and `showAnsweredQuestion: (root, n) => { const a = answeredQuestionAt(root, n); return a === null ? null : renderShownQuestion(a); }` — importing `answeredQuestionAt`, `answeredQuestionCount` and `answeredQuestionList` beside the file's existing `renderShownQuestion` and `questionListPayload` imports. `questionsHandler` gains the `--answered` arm ahead of the shipped scan: rest exactly `--answered` returns `deps.listAnsweredQuestions(ctx.root)` verbatim; rest exactly `--show <n> --answered` (`positionFromWord` over `rest[1]`, the length-3 shape) returns `deps.showAnsweredQuestion(ctx.root, number)`, or the past-the-end sentence when it answers null, or the usage sentence when the number does not parse; every other rest carrying `--answered` throws "questions --answered takes no other words: /questions --answered lists the answered questions newest-first, /questions --show <n> --answered shows one in full" in the file's existing `throw new Error` voice, reading and recording nothing. The open `--show <n>` arm, the filter parse, `answerHandler` and `statusText`'s open-questions count are untouched. (2) The `questions` COMMANDS row appends to the shipped forms: the inputHint becomes `[--show <n>] | [--grep <text>] [--role <id>[,<id>...]] | --answered` and the description becomes `list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first (--show <n> --answered shows one in full)` — re-read the row at implementation time because main moves. (3) docs/paseo.md — the `/questions` row (today `| /questions [--show <n> \| --grep <text> \| --role <id>[,<id>...]] | list the open questions (the two filters compose and keep the unfiltered numbers), or show one in full |`) gains `--answered` in its forms cell beside the shipped alternatives and the same description clause at its end; re-read the row at implementation time. No CLI shell, no `answeredQuestionList`/`answeredQuestionAt`/`renderShownQuestion` edit, no plugin file, no role prompt and no plans/paseo-acp.md change (the dated audit record stays); the CLI's `--grep`/`--role`/`-n`/`--json`/`-f` forms on the answered list stay on the CLI and the dashboard — filters on the answered view are a later entry if the gap proves real, the scope cut the done `/questions --show` entry's own deferral names.

**Files touched.** src/acp/acp-commands.ts (the two `TeamControlDeps` members and their doc comments; `defaultTeamControlDeps`'s two wirings and three imports; `questionsHandler`'s `--answered` arm and usage refusal; the `questions` COMMANDS row's inputHint and description); docs/paseo.md (the `/questions` row); test/acp-backlog-commands.test.ts (the fake's two new members, their overrides and call records; the new pins below, the real-core arm among them); test/acp-commands.test.ts (the fake's two new members as unused stubs — no pin change; its offered-names deepEqual lists command names only and no new name arrives, so it stays green).

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) holding a hand-written QUESTIONS.md — `## Open` with one undated open question titled "Open one", `## Answered` with two entries appended in file order, "Why did the build switch?" carrying `**Answered 2026-12-01 by the user:** the first decision` and "Which port does the dev server take?" carrying `**Answered 2026-12-02 by the user:** port 7331`, each decision short enough that the CLI's 100-code-point preview cap (`BODY_PREVIEW_MAX`) keeps it whole: (1) the real-core arm (`defaultTeamControlDeps`) — `/questions --answered` answers exactly "answered questions in QUESTIONS.md, newest first:" then "1. Which port does the dev server take? — Answered 2026-12-02 by the user: port 7331" then "2. Why did the build switch? — Answered 2026-12-01 by the user: the first decision" (the file's last entry newest-first; the preview the stamp line with its `**` markup stripped and whitespace collapsed, per `answerPreview`'s documented rule), with no `-n` tail line; a root whose `## Answered` section holds no entries answers `no answered questions` verbatim. (2) `/questions --show 1 --answered` answers "Which port does the dev server take?", a blank line, then that entry's whole body verbatim; `/questions --show 2 --answered` the older entry's; `/questions --show 3 --answered` answers "No answered question at position 3 — /questions --answered lists the numbers.". (3) The two numberings stay separate: over the same root `/questions --show 1` answers the open question's full text, bare `/questions` lists only "Open one", and `/answer 1 do it` still consumes the open list's number 1 (its existing pins pass untouched). (4) The fake-driven arm records `listAnsweredQuestions` and `showAnsweredQuestion:<n>` in `calls` and answers the fake's prose verbatim; a fake whose `showAnsweredQuestion` answers null yields the past-the-end sentence. (5) Each of `/questions --answered extra`, `/questions --show 1 --answered extra`, `/questions --answered --grep stale` and `/questions --show --answered` refuses with the usage sentence and records no answered-dep call. (6) The existing open and filter pins — list, empty, `--show`, `--grep`/`--role`, the refusal list and `/answer` — pass without edits, `/help` shows the questions row with the appended inputHint and description, and docs/paseo.md's `/questions` row names the answered form.

**Anchors verified at main 4fc241de9.** The handler and its surface — `questionsHandler` (with the merged filters entry's scan), `answerHandler`, the widened `readOpenQuestions` member of `TeamControlDeps` and its `questionListPayload` wiring, `defaultTeamControlDeps`, the `questions` COMMANDS row (inputHint `[--show <n>] | [--grep <text>] [--role <id>[,<id>...]]`) and `positionFromWord` in src/acp/acp-commands.ts; a grep for `answered` there finds only the answer-outcome status and an unrelated comment — no answered read. The answered core (called as it stands, never edited) — `answeredQuestionList`, `answeredQuestionAt`, `answeredQuestionCount`, `answeredQuestionsNewestFirst` (file-reversed positions), `answerPreview`, `BODY_PREVIEW_MAX` and `renderShownQuestion` in src/backlog/backlog-question-answer.ts; the CLI's prose contract in `sayAnsweredQuestions`/`sayShownQuestion` in src/cli/cli-question-commands.ts; the dashboard's "Answered recently" section in src/ui/gui/gui-client-backlog.ts. The pins — test/acp-backlog-commands.test.ts's `fakeDeps` (its `readOpenQuestions` record and override fields are the pattern) and its questions list/empty/`--show`/filter/refusal pins; test/acp-commands.test.ts's `fakeDeps` and its offered-names deepEqual (names only); test/docs-paseo.test.ts and test/docs-cli-acp.test.ts (name-presence checks; their stub fakes cast `as unknown as TeamControlDeps`, so the two new required members touch only the two full-literal fakes). The records — docs/paseo.md's `/questions` row; docs/invariants.md holds no ACP `/questions` pin (grep verified).

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the CLI's list header and empty line, `answerPreview`'s documented strip rule, the handler's pinned sentences — never from calling `answeredQuestionList` or the handler to compute them. One plausible bug per side the pins must catch: an `--answered` arm wired behind the filter parse (a `/questions --answered --grep x` answering the filters entry's open-list refusal instead of the usage sentence) fails pin (5), and a detail read numbering from the open list (position 1 resolving through `readOpenQuestions`) fails pin (3)'s separate-numbering arms.

### Give the ACP `/inbox` the `top <role> <n>` and `bottom <role> <n>` reorder forms the CLI's `prompt --top`/`--bottom` and the dashboard's Inbox tab already carry — `tumwater prompt --top <n> --role <id>` moves a queued prompt to the head of its role's queue over `movePromptToTop` (src/inbox/inbox-top.ts, the `prompt_topped` event and the text and attachments carried byte-for-byte to the new stem included) and `--bottom` to its back over `movePromptToBottom`, each answering `topped: <preview>` or `moved to the back: <preview>` through `sayReorderOutcome`'s role-scoped line — the dequeue race's gone answer and the already-first/already-last refusals included — while the dashboard's Inbox tab carries the same two moves as per-row buttons (src/gui/gui-prompt-commands.ts's handlePromptTop/handlePromptBottom over the file-addressed twins) — but ACP's `/inbox` carries only the list and the merged `cancel <role> <n>` retraction: `inboxHandler` refuses every rest but `cancel <role> <n>`, and the cancel entry's race note deferred the position verbs as "each further verb is its own entry if its gap proves real" — and the gap is real for reordering: a director agent or the operator's phone-side agent that queued prompts (`/prompt`), read the queue (`/inbox`) and retracted one (`/inbox cancel`) has no way to say "this prompt should run next" or "drop this to the back" without leaving the session, while `/inbox top <role> <n>` and `/inbox bottom <role> <n>` could answer the CLI's own reorder cores through two new deps — the fix widens `inboxHandler` to the three position verbs (rest exactly `top <role> <n>` or `bottom <role> <n>` — the same three-word shape, `positionFromWord` parse and `resolveRoleWord` resolution `cancel` already uses — answers `deps.topInboxAt`/`deps.bottomInboxAt`, and every other rest refuses with one usage sentence naming the three forms, recording nothing): two new required `TeamControlDeps` members after `cancelInboxAt`, wired in `defaultTeamControlDeps` to module-private helpers mirroring `cancelInboxAt`'s — `movePromptToTop`/`movePromptToBottom` called without the `--expect-id` guard the list strips by design, `topped`/`bottomed` answering the CLI's `sayReorderOutcome` labelRole-false line with the core's own preview, the dequeue race's `gone` answering `sayPromptGone`'s sentence through one private gone-line helper the cancel mapping shares, the core's out-of-range, already-first and already-last throws propagating as the session's error wording — and the inbox COMMANDS row, docs/paseo.md's `/inbox` row and the two ACP test fakes following; the usage sentence replaces the cancel-only one for every malformed rest, so the cancel entry's two refusal pins update to it and nothing else about `cancel` moves; the `--edit` verb, the `--expect-id` guards and the list-wide (no-`--role`) resolution stay on the CLI and the dashboard (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `/questions --answered` entry but takes different lines of each — the inbox COMMANDS row, `inboxHandler`, the two deps after `cancelInboxAt` and the inbox fake members versus the questions row, `questionsHandler`'s `--answered` arms, the deps after `readOpenQuestions` and the questions fake members — so the two merge in either order and a later merger rebases on the earlier's insertion lines; within the two test files' fake literals the inbox members land beside `cancelInboxAt` and the questions members beside `readOpenQuestions`, different lines of the same literal; the refusal-pin updates land in test/acp-commands.test.ts, which the waiting entry touches only for its questions fake members; re-read the handler, the COMMANDS row, the docs row, the deps, the fakes and the refusal pins at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/inbox top <role> <n>` moves the nth prompt queued for `<role>` to the head of that role's queue — the prompt the role dequeues next — and `/inbox bottom <role> <n>` to its back, each answering the CLI's own role-scoped reorder line (`topped: <preview>` or `moved to the back: <preview>`, the moved prompt's one-line preview the core computes), the dequeue race's `prompt <n> is no longer in the inbox — <role label> already took it`, and the core's own already-first (`prompt 1 for feature is already first`), already-last (`prompt 2 for feature is already last`) and out-of-range (`no prompt at position 5 for feature (2 in the inbox) — valid: 1-2`) throws as the session's error wording. Every rest that is not the empty list, `cancel <role> <n>`, `top <role> <n>` or `bottom <role> <n>` refuses with the usage sentence naming the three forms and records no dep call. The list arm answers byte-identically to today, and `/inbox cancel` keeps its behavior — only the sentence its malformed rests refuse with joins the one the whole command uses.

**Approach.** (1) src/acp/acp-commands.ts — two new required `TeamControlDeps` members after `cancelInboxAt`, each with a doc comment naming its CLI twin: `topInboxAt: (root: string, role: string, position: number) => string` (the CLI's role-scoped `prompt --top <n> --role <id>` without `--expect-id`) and `bottomInboxAt` (the `--bottom` twin). `defaultTeamControlDeps` wires them beside `cancelInboxAt` to two new module-private helpers mirroring `cancelInboxAt`'s shape: `topInboxAt(root, role, position)` calls `movePromptToTop(root, role, position)` and maps `{status:"topped", preview}` to the `topped: <preview>` line (sayReorderOutcome's labelRole-false shape — the verb "topped" and the core's own preview, no re-preview), `{status:"gone"}` to the shared gone line, and throws on `moved` ("the top core answered moved without an --expect-id guard" — unreachable, the guard rides no ACP form); `bottomInboxAt` mirrors with `movePromptToBottom` and the `moved to the back: <preview>` line. The core's throws propagate untouched: out-of-range is `queuedFileAtPosition`'s sentence (src/inbox/inbox.ts), already-first and already-last are movePromptToTop/movePromptToBottom's own. The gone sentence moves into one module-private helper (`inboxGoneLine(position, role)`) the three verbs' mappings share — `cancelInboxAt`'s gone branch calls it, its output unchanged. `inboxHandler` widens: empty rest → `deps.listInbox(ctx.root)` verbatim (unchanged); a rest of exactly three words whose first is `cancel`, `top` or `bottom` and whose third parses through `positionFromWord` → `resolveRoleWord`, then the matching dep (cancel → `deps.cancelInboxAt`, top → `deps.topInboxAt`, bottom → `deps.bottomInboxAt`); every other rest throws "/inbox takes cancel, top or bottom: /inbox cancel <role> <n>, /inbox top <role> <n> or /inbox bottom <role> <n>" reading and recording nothing. Imports gain `movePromptToTop` and `movePromptToBottom` from `../inbox/inbox-top.js` beside the existing inbox-cancel import. (2) The `inbox` COMMANDS row widens: inputHint `[cancel <role> <n>]` → `[cancel <role> <n> | top <role> <n> | bottom <role> <n>]` and description "list the prompts queued for every role, or cancel one" → "list the prompts queued for every role, or cancel one, or move one to the front or back" — the picker and `/help` derive from the table, so both carry the new shape without further edits; the name is unchanged, so the offered-names pin does not move. (3) docs/paseo.md — the `/inbox` row (today `| /inbox [cancel <role> <n>] | list the prompts queued for every role, or cancel one |`) gains the two forms in its forms cell and the same description clause at its end; re-read the row at implementation time. No CLI shell, no inbox-top/inbox/inbox-cancel/inbox-edit module edit, no dashboard file, no plugin file, no role prompt and no plans/paseo-acp.md change (the dated audit record stays — its command table carries no `/inbox` row at all, a lag the living docs already outgrow); the `--edit` verb, the `--expect-id` guards, the list-wide no-`--role` resolution and the `--json`/`--follow` forms stay on the CLI and the dashboard — edit is its own entry if its gap proves real, the cancel entry's race note's own rule.

**Files touched.** src/acp/acp-commands.ts (the two `TeamControlDeps` members and their doc comments; `defaultTeamControlDeps`'s two wirings and the new import; `inboxGoneLine`, the two reorder helpers, `cancelInboxAt`'s gone branch and `inboxHandler`'s widened dispatch; the `inbox` COMMANDS row's inputHint and description); docs/paseo.md (the `/inbox` row); test/acp-commands.test.ts (the fake's two new members, the new pins below, the `/help` row pin's update and the two refusal pins' sentence update); test/acp-backlog-commands.test.ts (the fake's two new members as unused stubs — no pin change; the file carries no `/inbox` pins).

**Acceptance criteria.** Given the file's own `queueRoot` fixture (tmpdir() plus the default config) with two prompts enqueued for `feature` in file order, "first" then "second" (`enqueueRolePrompt`, the list pin's own seeding): (1) the real-core arm (`defaultTeamControlDeps`) — `/inbox top feature 2` answers `topped: second` and flips the queue: the file now heading feature's queue holds "second"'s text and the other holds "first"'s (read through the queue files' texts, or through `/inbox`'s rendered list showing feature's section `1. second` then `2. first`); `/inbox bottom feature 1` on the flipped queue answers `moved to the back: first` and restores the original order. (2) The no-op and miss throws answer the CLI's own sentences with every queue file unchanged: `/inbox top feature 1` → `prompt 1 for feature is already first`; `/inbox bottom feature 2` → `prompt 2 for feature is already last`; `/inbox top feature 5` → `no prompt at position 5 for feature (2 in the inbox) — valid: 1-2`. (3) The gone race — feature's second prompt's queue file replaced by a dangling symlink (the cancel entry's wiring pin's fixture technique) — answers `prompt 2 is no longer in the inbox — feature already took it` and removes nothing else. (4) The fake-driven arm records `topInboxAt:feature:2` and `bottomInboxAt:feature:2` in `calls` and answers the fake's prose verbatim; the calls record commits and wakes nothing. (5) Each of `/inbox top`, `/inbox top feature`, `/inbox top feature x`, `/inbox bottom`, `/inbox bottom feature 2 extra`, `/inbox cancel feature x`, `/inbox bogus` and a 400-digit position answers `/inbox takes cancel, top or bottom: /inbox cancel <role> <n>, /inbox top <role> <n> or /inbox bottom <role> <n>` and records no dep call; `/inbox top nosuchrole 1` answers `resolveRoleWord`'s unknown-role wording and moves nothing. (6) The list arm is byte-identical — `/inbox` on the same fixture answers the rendered whole-team queue (the existing pins pass unedited), `/inbox cancel feature 2` still answers the fake's cancel prose (its member and call record unchanged), `/help` shows the inbox row with the widened inputHint and description, and docs/paseo.md's `/inbox` row names the three forms.

**Anchors verified at main 688cec083** (re-synced after main moved mid-run: the four newer commits — the post-review dedupe/coverage pair, the plugin readme and a bugfix — touched the reviews area and none of the inbox anchors below). The handler and its surface — `inboxHandler`'s shipped cancel-only dispatch, `cancelInboxAt`'s gone branch, the `listInbox`/`cancelInboxAt` members of `TeamControlDeps`, `defaultTeamControlDeps`'s `cancelInboxAt` wiring, `resolveRoleWord`, `positionFromWord` and the `inbox` COMMANDS row (inputHint `[cancel <role> <n>]`) in src/acp/acp-commands.ts. The reorder cores (called as they stand, never edited) — `movePromptToTop`, `movePromptToBottom` and their already-first/already-last throws in src/inbox/inbox-top.ts; `queuedFileAtPosition`'s out-of-range sentence in src/inbox/inbox.ts; the CLI's prose contract — `sayReorderOutcome`'s labelRole-false line (the "topped" and "moved to the back" verbs), `sayPromptGone`'s sentence and `runPromptReorder`'s throw propagation in src/inbox/prompt-commands.ts; the dashboard's twins — `handlePromptTop`/`handlePromptBottom` in src/gui/gui-prompt-commands.ts. The pins — test/acp-commands.test.ts's `fakeDeps` (its `cancelInboxAt` record is the pattern), the `queueRoot`/`enqueueRolePrompt`/`queuedFiles` fixture and the list pins, the cancel outcome/refusal/overflow pins and the `/help` row regex; test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal. The records — docs/paseo.md's `/inbox` row; docs/invariants.md holds no ACP `/inbox` pin (grep verified) and test/docs-paseo.test.ts pins only the table's row pattern and name coverage, not row text.

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the CLI's reorder verbs, `sayPromptGone`'s sentence, the cores' own already-first/already-last and out-of-range throws — never from calling `movePromptToTop` or the handler to compute them. One plausible bug per side the pins must catch: a `top`/`bottom` arm left falling through to the usage refusal instead of dispatching fails pin (1), and the two new deps swapped (top answering the bottom core's line) fails pin (1)'s `topped:` versus `moved to the back:` wording.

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
