# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/cli.md's "Watch one role" table row's machine-checkable claims — the eight write forms (`--clear-notes`/`--notes-file <path>`, `--clear-lessons`/`--retire-lesson L<n>`, `--clear-instructions`/`--instructions-file <path>`, `--enable`/`--disable`) with their `{ command:"role", action, role, key, status, value|oldValue }` acknowledgement and its key/status/oldValue rules, the `instructions: N of 4096 chars` and `task: N of 4096 chars` block lines, the Spend line's `prompt tokens (…% cached · …% pre-edit)` shape with its clamped shares, the recent-runs usage segment with its ` · $0.42 est.` subscription suffix, and the `-f/--follow` refusals — to the code that emits them, in a new test/docs-cli-role.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/how-it-works.md's Configuration section and docs/backends.md's Codex section, each with its own new test file, and the just-merged cli.md pin took the Start-the-team fenced block plus a new test/docs-cli-start.test.ts, so this entry shares no file with any waiting change; no done entry pins this row — the PLANS-DONE grep for "Watch one role" finds eight past doc-edit entries that added or corrected prose on this row (the drawer-edit clause, the instructions-cap line, the held-entry clause, the notes clause, the view-shows clause, the `--clear-lessons` prose, the follow clause), none a parity test, and the test-dir grep for `Watch one role` finds no test file; test/cli-doc.test.ts pins the command names, hidden aliases, numeric caps and long-flag set doc-wide against `tumwater help`, and test/docs-cli-scripting.test.ts pins the "Scripting the writes" section's ack fields — neither reads this row's claims; anchors verified at c9caae8a — the write-form flag specs are the SPEC constants at the top of src/cli/cli-role-command.ts (`RETIRE_LESSON_SPEC`, `INSTRUCTIONS_FILE_SPEC` and their siblings), the ack object is built in the private `writeRoleConfigKey` there (a set prints `{ command:"role", action:"set", role, key, status:"set"|"unchanged", value }`, a clear `status:"cleared"` with `oldValue` or `status:"not_set"` without, and the doc comment at the function names the same shapes), the cap lines are src/roles/role-render.ts's `## Instructions override` and `## Find text` builders emitting `instructions: ${text.length} of ${ROLE_INSTRUCTIONS_MAX_CHARS} chars` and `task: ${p.find.length} of ${CUSTOM_TASK_MAX_CHARS} chars` from src/config/config-schema.ts's exported 4096 constants, the Spend line is role-render.ts's spend construction (` · ${compactTokens(u.promptTokens)} prompt tokens` plus `% cached`/`% pre-edit` parts each clamped with `Math.min(x, promptTokens)`), the recent-runs usage sums are src/roles/role-view-history.ts's `runEnds.reduce` over the run ends with the bullet render in role-render.ts, and the follow refusals are `cmdRole`'s follow path in cli-role-command.ts, whose flag-scan comment names the refused spellings; the dashboard-drawer live-count claim's only anchor found is a comment in src/ui/gui/gui-client-drawer.ts — the implementer verifies whether the drawer receives the cap from the payload and, where no machine-checkable anchor exists, corrects the sentence doc-side rather than dropping it)

**Goal.** docs/cli.md's "Watch one role" row is the only spec of `tumwater role`'s scripting
contract — the eight write forms, their acknowledgement object, the standing view's usage/Spend
shapes and the two char caps — and none of it is pinned against the code that emits them, so any
of it can drift silently. test/cli-doc.test.ts covers the command/flag/cap inventory help↔doc;
the row's behavior claims have never been checked against the emitting code.

**Approach.** New test/docs-cli-role.test.ts following test/docs-cli-start.test.ts's pattern:
read docs/cli.md, find the table row whose first cell is `Watch one role` (one very long line),
and assert the row's claims against the importing code — the write-form spec set, the ack
construction, `renderRoleMarkdown`'s cap lines and Spend line, the usage-segment render, and the
follow refusals. Where the row and the code disagree, the row changes to the code's rule and the
test pins the corrected sentence. No src behavior change; the implementer verifies each anchor
above before pinning it. Scope: this entry pins the row's scripting contract and the
cap/usage/Spend shapes below; the row's remaining standing-view claims (the held backlog entry
and its age, the next run's assembled prompt, the `--at` deferred count and delivery time, the
schedule line) are not pinned here — they live in the role-view payload builders
(src/roles/role-view-payload.ts's `assemblePayload` and its per-concern builders) and a follow-up
plan run can pin them as a sibling row-slice entry once this one lands.

**Claims to pin.**
- The row's eight write forms are exactly the write forms `tumwater role` accepts with `[--json]`
  — the flag-spec set in src/cli/cli-role-command.ts — with no form missing from or added to the
  row (the flag spellings themselves stay test/cli-doc.test.ts's help↔doc job; this case pins the
  row's form set against the code's spec set).
- The ack literal `{ command:"role", action, role, key, status, value|oldValue }`: a set prints
  `action:"set"` with `status:"set"` or `"unchanged"` and `value`; a clear prints
  `action:"clear"` with `status:"cleared"` and `oldValue`, or `status:"not_set"` and no `oldValue`
  when the key was never held; `key` is `notes` for a note and `roles.<base>.instructions` or
  `roles.<base>.enabled` for a config write; `role` is the base id for a config-backed write and
  the role id for a note; a notes clear never carries `oldValue`. The construction is private
  (`writeRoleConfigKey`) — the implementer factors the object construction into an exported pure
  helper, or pins through the seam test/cli-operators-role.test.ts already drives; no behavior
  change either way.
- The `## Instructions override` block names `instructions: N of 4096 chars` and a custom role's
  `## Find text` block names `task: N of 4096 chars` — the two exported 4096 constants in
  src/config/config-schema.ts and the two role-render.ts builders that emit the lines.
- The Spend line names the summed prompt total with cache-then-pre-edit shares — the doc's
  `80.0k prompt tokens (50% cached · 25% pre-edit)` shape — the shares clamped to the prompt
  total, before the notional suffix; pin against `renderRoleMarkdown` with a crafted payload
  (the shape and the clamp, not the doc's example numbers).
- Each recent-runs bullet carries the run's time, result, model selector, duration and usage
  segment — output, prompt with its cache-read and pre-edit shares, and cost — between the
  duration and the summary; a subscription run's API-equivalent is appended as ` · $0.42 est.`
  after any real cost; a run with no usage is left out of the segment; the model selector is
  omitted when the run's start is outside the read window or named no model — against
  role-view-history.ts's usage sums and role-render.ts's bullet render.
- `-f/--follow` refuses `--json` and every write flag because the live form is read-only —
  against `cmdRole`'s follow path and the refusal wording it prints.
- The dashboard claims (the role drawer's instructions editor shows the same count and updates it
  as you type; the Find text row shows the same count) have no anchor beyond a comment in
  gui-client-drawer.ts: the implementer verifies whether the drawer receives the cap from the
  payload, and where no machine-checkable anchor exists, corrects the sentence doc-side to what
  the dashboard does rather than dropping it.

**Files touched.** A new test/docs-cli-role.test.ts; docs/cli.md's Watch-one-role row only where
a claim measures as drifted; at most the factoring of the ack-object construction into an
exported helper in src/cli/cli-role-command.ts. No behavior change, so no behavior test moves.

**Acceptance criteria.**
- `npm test -- docs-cli-role.test.ts` passes offline: every claim above is asserted against the
  importing code, and a renamed write flag, ack field, status value, cap constant or Spend-line
  shape makes a named case fail.
- The row's claims that measure as drifted are corrected in the row's own prose; the rest of
  docs/cli.md, every other doc and docs/invariants.md are untouched.
- The two done cli.md pins keep their territory: test/cli-doc.test.ts's command/flag/cap scan and
  test/docs-cli-scripting.test.ts's Scripting-section pin are not re-pinned or modified here.

### Pin docs/cli.md's "Answer open questions" table row's machine-checkable claims — the `--grep` (case-insensitive, heading-or-body, unfiltered numbers) and `--role` (base id includes its instances) list rules, the `-f/--follow` repaint cadence and its three refusals, the three `questions answer` forms (inline decision, bare `$VISUAL`/`$EDITOR` recording the text above the marker line, `--file`/`-` keeping the decision's lines) with their `tumwater(operator): Answer question: <title>` commit and asker wake, the `--json` row fields (`position`, `title`, `body`, `askedBy`, `since`/`ageDays` when the heading is stamped, `answeredOn` when answered), the `--show`/`--answered`/`-n` forms, and the dashboard Questions tab's five-newest-answered list, drawer answer-keeps-lines and Role-picker scope — to the code that emits them, in a new test/docs-cli-questions.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the sole other `## Planned` entry (the "Watch one role" row pin) takes a different single line of the same docs/cli.md table plus a new test/docs-cli-role.test.ts, the just-merged cli.md pin took the Start-the-team fenced block plus test/docs-cli-start.test.ts, and the just-merged backends pin took docs/backends.md, so two entries editing different lines of the same table cannot conflict at merge; no done entry pins this row — the test-dir grep for "Answer open questions" finds no test file naming the row, and the PLANS-DONE hits are the two feature entries that added the claims the row describes (the `askedBy` row-field entry, done 2026-12-03, and the `--role` flag entry, done 2026-12-02) plus doc-edit prose entries, none a parity test; test/cli-doc.test.ts pins command names and flags doc-wide, test/docs-cli-scripting.test.ts pins the "Scripting the writes" section, and test/cli-questions-list/-follow/-strictness.test.ts, test/cli-question-commands.test.ts, test/questions-answer-editor.test.ts, test/question-age.test.ts and test/question-asker.test.ts pin behavior, never the row's prose; anchors verified at 33416f900 — the list rules are `openQuestionList`/`filterOpen`/`rolesMatch`/`questionAsker` in src/backlog/backlog-question-answer.ts with `roleInScope` in src/roles/runner-ids.ts and `entryMatches` in src/backlog/backlog.ts (lowercases `title\nbody`, kept entries carry their unfiltered position), the follow refusals are `refuseFollowRivals` in src/cli/cli-question-commands.ts (`--json` via `failFollowJsonRival`, `--show`, the answer words) with `followView`/`FOLLOW_VIEW_INTERVAL_MS = 2000`/`followUntilParentGone` in src/follow.ts, the answer forms are `runQuestionsAnswer` dispatching to `answerFromDecision`/`answerFromEditor`/`answerFromFile` in cli-question-commands.ts whose `commitAndReportAnswer` commits the `tumwater(operator): Answer question: <title>` subject via `stampedSubject` and wakes via `wakeQuestionAsker` (src/operator/operator-intent.ts), the editor buffer is `answerEditorBuffer`/`decisionFromEditorBuffer`/`ANSWER_EDITOR_CUT` with `editInEditor` (src/editor.ts spawning $VISUAL/$EDITOR), `--file`/`-` goes through `readPromptFileArg` + `answerQuestionFromText` → `normalizeEntryBody` (src/backlog/backlog-write.ts, keeping inner lines), the JSON rows are `questionDataRow`/`questionListPayload` (with `since`/`ageDays` via `questionFilingDate`) and `answeredQuestionPayload`/`answeredQuestionAt` (with `answeredOn` via `answerDate`) in backlog-question-answer.ts, and the dashboard claims are `DASHBOARD_ANSWERED_QUESTIONS = 5` in src/ui/status-payload.ts feeding `answeredQuestionSummaries`, the "Answered recently" divider and asker filters (open rows via `questionRoles`, answered rows via `answeredQuestionRoles` + `baseRole`) in src/ui/gui/gui-client-backlog.ts, and the drawer's textarea + Record-answer button (src/ui/gui/gui-client-drawer-entry.ts) POSTing `/api/question-answer` (src/gui/gui-routes.ts) to `handleQuestionAnswer` in src/gui/gui-backlog-commands.ts, which keeps the decision's lines through `normalizeEntryBody`, commits the same `Answer question:` subject and wakes the asker)

**Goal.** docs/cli.md's "Answer open questions" row is the only spec of `tumwater questions`' contract — the list/grep/role rules, the follow refusals, the three answer forms and their commit subject, the JSON row fields and the dashboard Questions tab's three claims — and none of it is pinned against the code that emits them. The row's claims landed across many feature entries (the asker field, `--role`, `--answered`, follow, editor and `--file` answers), each with behavior tests but no doc-parity pin, so any of them can drift silently from the row.

**Approach.** New test/docs-cli-questions.test.ts, one `test(...)` per pinned claim below, following the merged test/docs-cli-start.test.ts and test/docs-how-it-works-configuration.test.ts pattern: read docs/cli.md, slice the table row whose first cell is "Answer open questions" (test/helpers/doc-claims.ts for text extraction), and assert the prose against the imported emitters named above. Behavior claims are exercised through the payload builders and list functions against a fixture repo (test/fixtures/repo-fixtures.ts's `makeRepo`) or by calling the pure functions directly (`entryMatches`, `decisionFromEditorBuffer`, `normalizeEntryBody`); the dashboard claims are pinned against `DASHBOARD_ANSWERED_QUESTIONS`, `handleQuestionAnswer` through a fixture repo, and the gui-client-backlog.ts asker filters. Where the doc and the code disagree, the doc changes to the code's rule and the test pins the corrected sentence; no other doc edit. No src behavior change. The implementer verifies each anchor above before pinning it and measures rather than assumes.

**Claims to pin.**
- `tumwater questions` lists the open questions numbered; `--grep <text>` keeps the questions whose heading or body contains the text, case-insensitively, under their unfiltered numbers; `--role <id>[,<id>...]` keeps only the questions whose heading's `(asked by <role> …)` clause names a listed role — a base id includes its instances — composing with `--grep` and `-f`.
- `-f/--follow` repaints the list on a fixed couple-of-seconds cadence until Ctrl+C or the process that started it exits (a backgrounded follow does not outlive its parent), and refuses `--json`, `--show` and the answer form with the CLI's refusal wording.
- `questions answer <n> "decision text"` moves the Nth entry to ## Answered with a dated answer, committed to main as `tumwater(operator): Answer question: <title>`, and wakes the role named in the heading's `(asked by …)` clause; bare `questions answer <n>` opens the question in `$VISUAL`/`$EDITOR` and records the text above the marker line; `--file <path>` (`-` for stdin) records a multiline decision with its inner lines kept — `normalizeEntryBody` trims only trailing whitespace and surrounding blank lines.
- `--json` rows carry `position`, `title`, `body` and `askedBy` (the heading's asker, or `null`), plus `since`/`ageDays` when the heading carries a filing stamp; `--show <n>` prints the Nth open question in full and its `--json` carries the same `askedBy`; `--answered [-n <count>]` lists the newest answered questions with their answer lines, newest first, numbered, and those rows and `--show <n> --answered --json` carry `answeredOn`.
- The dashboard Questions tab lists the 5 newest answered questions with their answer lines, its Role picker applies the asker scope to both the open and "Answered recently" rows, and its question drawer records an answer with its lines kept, as `--file` does.

**Files touched.** A new test/docs-cli-questions.test.ts, and docs/cli.md's "Answer open questions" row only where a claim measures as drifted.

**Acceptance criteria.**
- `npm test -- docs-cli-questions.test.ts` passes offline: every claim above is asserted against the imported code, and the row's prose is unchanged unless a claim measures as drifted.
- Changing any pinned figure, field, subject, refusal wording or cadence constant in the code makes a named case fail; e.g. dropping `askedBy` from `questionDataRow`, changing the `Answer question:` commit subject, or changing `DASHBOARD_ANSWERED_QUESTIONS` from 5 breaks a named case.
- docs/cli.md changes only in drifted claims on this row; the "Watch one role" row, every other row and file, and docs/invariants.md are untouched; the existing behavior tests (test/cli-questions-list/-follow/-strictness.test.ts, test/cli-question-commands.test.ts, test/questions-answer-editor.test.ts) pass unchanged.

### Pin docs/cli.md's "See a role's pending change" table row's machine-checkable claims — the unmerged-commits-with-committer-age-beside-the-subject-and-patch plus staged-and-unstaged-edits view, the `--stat` per-file summary swap, the `--path` filter with its `no pending change to <path> for <id>` miss sentence, the comma-list order and blank-line separator, the `{mainBranch, roles}` json shape with each commit's `committedAt` epoch-ms field, the no-`--role` one-line-per-holding-role roster, the `-f/--follow` repaint cadence, parent-exit and `--json` refusal, and the `--overlaps` shared-file list with its base-id-includes-instances `--role` filter, `--path` scoping and `{mainBranch, state, overlaps}` json — to the code that emits them, in a new test/docs-cli-diff.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/cli.md's "Watch one role" and "Answer open questions" table rows plus new test/docs-cli-role.test.ts and test/docs-cli-questions.test.ts, so this entry takes a third row of the same table and a third new test file, and entries editing different lines of the same table cannot conflict at merge; the just-merged cli.md pins took the Start-the-team fenced block (test/docs-cli-start.test.ts) and the Scripting-the-writes section (test/docs-cli-scripting.test.ts), and no pending change adds or edits a `## Planned` entry; no done entry pins this row — the PLANS-DONE grep for "See a role's pending change" and for a diff-row parity pin finds only the feature entries that added the `--path`/`--overlaps`/`--stat`/`--json` claims and doc-edit prose, never a parity test; test/cli-doc.test.ts pins the command names and flags doc-wide against `tumwater help` and holds no row-specific diff assertion — its grep for `diff` finds none — and test/cli-diff.test.ts and test/cli-diff-follow.test.ts pin the command's behavior without reading the doc, so this entry reads the row and measures each claim against the emitting code, the family's pattern; anchors verified at 798f3fe09 — `cmdDiff` in src/cli/cli-query-commands.ts (the flag set `ROLE_FLAG`/`JSON_FLAG`/`STAT_FLAG`/`OVERLAPS_FLAG`/`DIFF_PATH_FLAG`/`FOLLOW_FLAG` behind `rejectUnknownArgs`, `parseFollowFlag(args, "diff --json")`, `followView` with `FollowViewSeams`, and the comments naming the team-roster and comma-list-order rules), src/change/change-data.ts (`collectTeamChanges`/`collectRoleChanges`/`collectRoleChange`/`collectChangeOverlaps` with the `{ mainBranch, roles }` payload constructions, the staged-and-unstaged `git diff HEAD` patch comment, `parseLog`'s `committedAt = sec * 1000`, `fileOverlaps`, `scopeChangeOverlaps` filtering via `roleInScope` in src/roles/runner-ids.ts with its base-id-takes-instances comment, and `scopeChangeOverlapsToPath`), src/change/change-render.ts (`renderTeamChange`/`renderRoleChange`/`renderRoleChanges`/`renderChangeOverlaps`, the private `ageSuffix` beside the subject, and the `no pending change to ${view.path} for ${view.role}` sentence), src/follow.ts (`FOLLOW_VIEW_INTERVAL_MS = 2000`, `followUntilParentGone`, and `followView`'s parent-death rule the `status -f` and `logs -f` loops share), test/follow.test.ts pinning the helper's seams, and the help twin at src/cli/cli-help-text.ts's diff stanza naming the same flags and both json shapes) — eligible

**Goal.** Make docs/cli.md's "See a role's pending change" row's machine-checkable claims
machine-checked, the way the Start-the-team block pin and the Scripting-the-writes pin did, so a
renamed json field, a reworded miss sentence, a changed overlaps-filter rule or a changed follow
cadence breaks a test instead of drifting the doc.

**Approach.** Add test/docs-cli-diff.test.ts following the pattern test/docs-cli-start.test.ts
uses: read docs/cli.md, slice the "See a role's pending change" row out of the "Watch, check,
steer, control, audit" table, and measure each machine-checkable claim against the code that
emits it, with fixture repos in the shape test/cli-diff.test.ts's fixtures use — every expected
value derived from the fixture's own inputs (the commit's git timestamp times 1000, the staged
and unstaged paths, the role list, the overlap set), never from what the command printed. Claims
to measure: (1) the per-role view names each unmerged commit with its committer age beside the
subject (`ageSuffix` reached through `renderRoleChange`, src/change/change-render.ts) and carries
the patch plus the worktree's staged and unstaged edits (`git diff HEAD`, per
src/change/change-data.ts's patch comment); (2) `--stat` swaps each patch for its per-file
`git diff --stat` summary; (3) `--path` keeps only the commits, patch and uncommitted edits under
that repo-relative file or directory, and a path with nothing pending prints exactly the
`no pending change to ${view.path} for ${view.role}` sentence change-render.ts builds; (4) a
comma list prints each listed role's view in the listed order separated by a blank line; (5)
`--json` is `{mainBranch, roles}` with one payload per listed role, `--stat` applying to every
one, and each commit carrying `committedAt` epoch-ms when its committer time is readable
(`parseLog`'s `sec * 1000`); (6) without `--role`, one line per role holding pending work, and
`--json` prints the roster payload; (7) `-f/--follow` refuses `--json` (`parseFollowFlag(args,
"diff --json")`), repaints on the `FOLLOW_VIEW_INTERVAL_MS = 2000` cadence ("every couple of
seconds") and ends with its parent's death via the `followUntilParentGone`/`followView` rule the
`status -f` and `logs -f` loops share — drive it through the `FollowViewSeams` seams as
test/cli-diff-follow.test.ts and test/follow.test.ts do, never spawning a real process tree; (8)
`--overlaps` lists each file two or more roles' pending changes touch, one line per path naming
those roles, its `--role` keeps only the files a listed role holds via `roleInScope` (src/roles/
runner-ids.ts — a base id includes its instances) while each overlap still names every holder
(`scopeChangeOverlaps`), its `--path` keeps the files at or under that path
(`scopeChangeOverlapsToPath`) and composes with `--role`, and its `--json` is
`{mainBranch, state, overlaps}`. Correct any claim the measurement finds drifted — the code being
the contract — in the doc's body text only. Do not re-pin the command names, flags or caps
test/cli-doc.test.ts checks doc-wide, or the behavior test/cli-diff.test.ts and
test/cli-diff-follow.test.ts already assert.

**Files touched.** A new test/docs-cli-diff.test.ts; docs/cli.md's diff row only where a claim
measures as drifted. Every emitter the row names is already exported (`collectTeamChanges`/
`collectRoleChanges`/`collectRoleChange`/`collectChangeOverlaps`/`fileOverlaps`/
`scopeChangeOverlaps`/`scopeChangeOverlapsToPath` in src/change/change-data.ts, the four `render*`
functions in src/change/change-render.ts, `cmdDiff` in src/cli/cli-query-commands.ts,
`followView`/`FollowViewSeams` in src/follow.ts), so no export keyword is expected; add at most
one only if a measurement finds a private seam the test needs. No behavior change, so no behavior
test moves.

**Acceptance criteria.**

- `npm test -- docs-cli-diff.test.ts` passes offline: every claim the row names is asserted
  against the code — renaming or dropping a json field (`mainBranch`, `roles`, `committedAt`,
  `state`, `overlaps`), rewording the `no pending change to … for …` sentence, changing the
  base-id-includes-instances overlaps rule, or changing the follow cadence or `--json` refusal
  makes this test fail, naming the row's claim.
- Every expected value comes from the fixture's own inputs (the commit timestamp times 1000, the
  staged and unstaged paths, the role list, the overlap set), never from what the command printed.
- The row's flag list (`--role`, `--stat`, `--path`, `--overlaps`, `-f/--follow`, `--json`)
  matches `cmdDiff`'s `rejectUnknownArgs` flag set and src/cli/cli-help-text.ts's diff stanza, or
  the drifted side is corrected.
- docs/cli.md changes only in drifted claims on this row; the "Watch one role" and "Answer open
  questions" rows, every other row and file, and docs/invariants.md are untouched — no invariant
  binds the diff/change surfaces, and the entry adds a pin test only.

### Pin docs/cli.md's "Speak the team to Paseo" table row's machine-checkable claims — ACP v1 on stdin/stdout as one JSON-RPC message per line, opening any checkout (a linked worktree just as readily as the main checkout) and an uninitialized one too with the not-initialized message pointing at `tumwater init`, `/help` listing what works inside a session, the timeline feed's three levels (`quiet` = team state changes and budget/question alerts, `merges` the default = merges, problem runs and director runs, `all` = every run as its own card) switched live through `session/set_config_option`, the `send to` option routing a plain message to the director by default or any role enabled in the checkout's `tumwater.json`, the follow starting at the event log's end with no history replay, a burst of more than 20 updates per 10 s folding into one "N more events — /status" message, taking no flags and needing no ready repo, stdout carrying only JSON-RPC with stray writes redirected to stderr, and closing stdin exiting 0 — to the code that emits them, in a new test/docs-cli-acp.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the three waiting `## Planned` entries take docs/cli.md's "Watch one role", "Answer open questions" and "See a role's pending change" rows plus new test/docs-cli-role.test.ts, test/docs-cli-questions.test.ts and test/docs-cli-diff.test.ts, so this entry takes a fourth row of the same table and a fourth new test file, and entries editing different lines of the same table cannot conflict at merge; no done entry pins this row — the PLANS-DONE grep for "Speak the team to Paseo", "docs-cli-acp" and "acp row" finds no entry; the 14 test/acp-*.test.ts files pin behavior through test/helpers/acp-client.ts without reading docs/cli.md — a grep for `cli.md` across them finds none — test/cli-doc.test.ts holds no acp, feed or send-to assertion, test/docs-paseo.test.ts pins docs/paseo.md not this row, and no invariant names the acp surface — a grep for `acp` in docs/invariants.md finds no line; anchors verified at e3b28fd9c — `runAcp` in src/acp/acp-command.ts (the stdout guard redirecting stray writes to stderr, its "Takes no flags" doc comment, the stdin end/close → `process.exit(0)` path), `rejectUnknownArgs("acp", args, [])` at src/cli.ts's acp dispatch, the `FeedLevel`/`FEED_LEVELS`/`isFeedLevel` types, the burst fold and its frozen-clock seam, and the feed's header comment in src/acp/acp-feed.ts (`FEED_BURST_MAX = 20`, `FEED_BURST_WINDOW_MS = 10_000`, the "N more events — /status" message, the follow seeding at the log's end via src/files/tail.ts's `followFile`), the `feed` select option (`merges` default) and the `SEND_TO_OPTION_ID = "send_to"` picker offering director first then the checkout's enabled roles live in src/acp/acp-config-options.ts, the `session/set_config_option` handler applying either option and the uninitialized-checkout message in src/acp/acp-server-handlers.ts, the `helpText` listing and the uninitialized session's help/init/status offering in src/acp/acp-commands.ts, the linked-worktree commonGitDir resolution in src/acp/acp-session-open.ts, the no-history-replay rule in src/acp/acp-catch-up.ts, the prompt-turn queue routing in src/acp/acp-turn.ts, the JSON-RPC line protocol in src/acp/acp-rpc.ts, and the help twin at src/cli/cli-help-text.ts's acp stanza) — eligible

**Goal.** Make docs/cli.md's "Speak the team to Paseo" row's machine-checkable claims machine-checked, the way the Start-the-team block pin and the diff-row pin did, so a changed feed level, a changed burst cap, a changed send-to routing rule, a removed stdout guard or a changed stdin-exit rule breaks a test instead of drifting the doc.

**Approach.** Add test/docs-cli-acp.test.ts following the pattern test/docs-cli-start.test.ts uses: read docs/cli.md, slice the "Speak the team to Paseo" row out of the "Watch, check, steer, control, audit" table, and measure each machine-checkable claim against the code that emits it — session-level claims driven through the in-process seams test/helpers/acp-client.ts and the acp-* tests use, with fixture checkouts in the shape test/acp-session-open.test.ts's fixtures use — every expected value derived from the fixture's own inputs (the fixture's enabled roles, the event log's own stamps, the frozen burst clock), never from what the server printed. Claims to measure: (1) ACP v1 on stdin/stdout, one JSON-RPC message per line (src/acp/acp-rpc.ts); (2) opens any checkout — a linked worktree resolving through the same commonGitDir path as the main checkout (src/acp/acp-session-open.ts) — and an uninitialized one too, answering the not-initialized message that points at `tumwater init` (src/acp/acp-server-handlers.ts), needing no ready repo; (3) inside a session `/help` lists what works, an uninitialized session offering only help/init/status (src/acp/acp-commands.ts's `helpText` and its offering rule); (4) the timeline feed's levels — team state changes and budget/question alerts at `quiet`, merges, problem runs and director runs at `merges` (the default), every run as its own card at `all` — per `FeedLevel`/`FEED_LEVELS` and the level gating in src/acp/acp-feed.ts, the `feed` select option carrying the same three values with `merges` the default (src/acp/acp-config-options.ts); (5) the `feed` option switches live through `session/set_config_option` (the handler in src/acp/acp-server-handlers.ts applying the option's value); (6) the `send to` option (`SEND_TO_OPTION_ID = "send_to"`) picks whose queue a plain message follows — director first, then any role enabled in the checkout's tumwater.json, the choices following the file live (`sendToRoleIds`) — and the message routes to that role's queue (src/acp/acp-turn.ts's turn inputs, which default to the director); (7) the follow starts at the event log's end with no history replay (src/acp/acp-catch-up.ts's no-replay rule and the feed's header comment); (8) a burst of more than 20 updates per 10 s folds into one "N more events — /status" message — `FEED_BURST_MAX = 20`, `FEED_BURST_WINDOW_MS = 10_000` and the fold message in src/acp/acp-feed.ts, driven through its frozen-clock seam; (9) the command takes no flags — `rejectUnknownArgs("acp", args, [])` at src/cli.ts's acp dispatch — and `--help` is answered by the dispatcher's topic path, not the server (the doc comment at `runAcp`, src/acp/acp-command.ts); (10) stdout carries only JSON-RPC with every stray write redirected to stderr (the guard `runAcp` installs, src/acp/acp-command.ts); (11) closing stdin exits 0 (the stdin end/close → `process.exit(0)` path, src/acp/acp-command.ts). Correct any claim the measurement finds drifted — the code being the contract — in the doc's body text only. Do not re-pin the command names or flags test/cli-doc.test.ts checks doc-wide or the help twin's acp line, or the behavior the 14 test/acp-*.test.ts files already assert (feed delivery, send-to routing, reattach catch-up, cards, images, turn handling).

**Files touched.** A new test/docs-cli-acp.test.ts; docs/cli.md's acp row only where a claim measures as drifted. Every emitter the row names is already exported (`FeedLevel`/`FEED_LEVELS`/`isFeedLevel`/`FEED_BURST_MAX`/`FEED_BURST_WINDOW_MS` in src/acp/acp-feed.ts, the option definitions and `sendToRoleIds` in src/acp/acp-config-options.ts, `helpText` in src/acp/acp-commands.ts, `runAcp` in src/acp/acp-command.ts), so no export keyword is expected; add at most one only if a measurement finds a private seam the test needs. No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test -- docs-cli-acp.test.ts` passes offline: every claim the row names is asserted against the code — renaming or dropping a feed level, changing `FEED_BURST_MAX`/`FEED_BURST_WINDOW_MS`, changing the send-to default or its live-follow rule, removing the stdout guard, or changing the stdin-exit rule makes this test fail, naming the row's claim.
- Every expected value comes from the fixture's own inputs (the fixture checkout's enabled roles, the event log's own stamps, the frozen burst clock), never from what the server printed.
- The row's no-flags claim matches the dispatcher's `rejectUnknownArgs("acp", args, [])` and src/cli/cli-help-text.ts's acp stanza, or the drifted side is corrected.
- docs/cli.md changes only in drifted claims on this row; the "Watch one role", "Answer open questions" and "See a role's pending change" rows, every other row and file, and docs/invariants.md are untouched — no invariant names the acp surface — and the entry adds a pin test only.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
