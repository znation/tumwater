# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/pause --reason <text>` the operator pause note the CLI's `tumwater pause --reason <text>` and the dashboard's pause-with-reason control already carry — `/pause --reason "deploy freeze"` pauses the team and stores `deploy freeze` as the standing pause's reason, which the pause marker, `status` and the dashboard's pause badge already render through the marker's own `reason` field, and `/pause for 10m --reason "deploy freeze"` stores both the deadline and the reason; a per-role pause with `--reason` refuses with the CLI's own sentence, a missing, empty, flag-shaped or repeated reason refuses with the CLI's wording before any marker write, and the reasonless `/pause` forms keep today's replies and calls — but ACP's `/pause` carries only the role list and `for <duration>`, and `pauseHandler` passes no reason to `pauseEveryone`, so an operator on the phone who pauses the team for a deploy freeze or maintenance window can neither say why on the pause marker nor see that why on `status` or the dashboard, while the CLI's `pause --reason` and the dashboard's pause control carry it — the pause note is the one team-control field the ACP surface lacks — the fix widens `TeamControlDeps.pauseEveryone` to `(root: string, untilMs?: number, reason?: string) => boolean` with its doc comment naming the optional one-line reason, wired unchanged to `pauseTeam` in `defaultTeamControlDeps` (`pauseTeam` already accepts and normalizes the reason); in `pauseHandler` (src/acp/acp-team-commands.ts), scan `rest` for `--reason` before the existing `for`/role split, inside `withCliWording`: reject a repeat through `rejectRepeatFlag`, refuse a missing or whitespace-only value with `REASON_VALUE_ERROR` (`pause --reason needs a reason`), refuse a flag-shaped value through `rejectFlagLookingValue("pause --reason", raw)`, normalize the text through `normalizePauseReason` (whitespace runs fold to one line, ends trim, capped at `PAUSE_REASON_MAX`), and remove the flag and its value from the words handed to the `for`/role parse; if role words remain beside a reason, fail with the CLI's sentence `pause --reason states why the whole team is paused — a per-role pause carries no reason (drop --role, or run bare \`tumwater pause --reason <text>\`)` before resolving any role or calling any dep; pass the normalized reason to `deps.pauseEveryone(ctx.root, timed?.untilMs, reason)`; the changed team-pause reply appends `pauseReasonSuffix(reason)` after `Paused the team` — reason-bearing `Paused the team — "deploy freeze".` bare and `Paused the team for 10m — "deploy freeze" — it resumes automatically.` timed — while the reasonless reply and the already-paused reply stay unchanged, so an already-paused no-op keeps the standing marker's reason as it is (a timed pause still overwrites deadline and reason through `pauseTeam`); the `pause` COMMANDS row's inputHint becomes `[<role…>] [for <duration>] [--reason <text>]` and its description becomes `pause the team or the named roles, with --reason <text> stating why the whole team is paused`, and docs/paseo.md's `/pause` row follows verbatim; the `--json` form and `--role` flag stay on the CLI — ACP has no JSON reply surface and spells roles as words — deferred as their own entries if those gaps prove real (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the pending `/questions --answered` narrowing entry, which takes the questions COMMANDS row, the `questionsHandler` answered arm, `listAnsweredQuestions` and its wiring, the `cli-question-commands.ts` export, the `/questions` docs row, the `/help` questions pin and the ACP fakes' questions members — this entry takes the pause COMMANDS row, `pauseHandler`, the `pauseEveryone` dep signature and doc comment, the `/pause` docs row, the `/help` pause pin and the ACP fakes' pause members, disjoint lines; re-read `pauseHandler`, the pause COMMANDS row, the dep block, the `/pause` docs row, the `/help` pin and both ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/pause --reason "deploy freeze"` pauses the team, stores `deploy freeze` in the pause marker's `reason`, and answers `Paused the team — "deploy freeze".`; `/pause for 10m --reason "deploy freeze"` (in either word order) stores both the deadline and the reason and answers `Paused the team for 10m — "deploy freeze" — it resumes automatically.`; the reason is folded to one line and capped at `PAUSE_REASON_MAX` before both the marker write and the reply; a per-role pause with `--reason` refuses with the CLI's sentence and writes nothing; a missing, empty, flag-shaped or repeated reason refuses with the CLI's wording and writes nothing; the reasonless `/pause` forms keep today's replies and calls.

**Approach.** (1) src/acp/acp-commands.ts — widen `pauseEveryone` to `(root: string, untilMs?: number, reason?: string) => boolean` and extend its doc comment to name the optional one-line reason; `defaultTeamControlDeps`'s `pauseEveryone: pauseTeam` wiring stays as is because `pauseTeam` already takes `reason`; update the `pause` COMMANDS row's inputHint and description as above. (2) src/acp/acp-team-commands.ts — import `rejectFlagLookingValue` and `rejectRepeatFlag` from `../cli/cli-args.js`, `REASON_VALUE_ERROR` from `../cli/cli-flag-specs.js`, `normalizePauseReason` from `../team/team-state.js` and `pauseReasonSuffix` from `../text/phrases.js`; add a module-private helper that scans and removes the `--reason` pair inside `withCliWording` (repeat refused, missing/empty refused with `REASON_VALUE_ERROR`, flag-looking value refused through `rejectFlagLookingValue`, text normalized through `normalizePauseReason`), call it at the top of `pauseHandler`, run the existing `for`/role split on the remaining words, fail the per-role-plus-reason combination with the CLI's sentence before role resolution, pass the reason to `deps.pauseEveryone`, and build the reason-bearing changed reply as `Paused the team${timed === null ? "" : ` for ${durationLabel(timed.ms)}`}${pauseReasonSuffix(reason)}${timed === null ? "" : " — it resumes automatically."}.` while leaving the reasonless and already-paused replies unchanged. (3) docs/paseo.md — update the `/pause` row verbatim to the COMMANDS row. (4) Tests — test/acp-commands.test.ts's `fakeDeps` `pauseEveryone` takes the third argument and records it without breaking the existing timed assertion (keep the reasonless call string as today and append the reason only when present, or split the recorded string on `:`), add fake-driven pins for the reason-bearing bare and timed replies and call arguments, real-core pins over a tmpdir repo with `initProject` and `defaultTeamControlDeps` reading `pausedPath(root)` back for the stored reason and deadline, refusal pins for missing/empty/flag-shaped/repeated reason and per-role-plus-reason (each recording no dep call and leaving `pausedPath` absent), an already-paused pin showing the standing reason survives a bare no-op pause, and a `/help` pause-row pin; test/docs-paseo.test.ts stays green because the docs row follows the table.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) initialized with `initProject` and driven through `runAcpCommand` over `defaultTeamControlDeps`:

1. `/pause --reason "deploy freeze"` answers `Paused the team — "deploy freeze".` and `pausedPath(root)` holds `reason: "deploy freeze"` beside `at`; the status snapshot's `pauseReason` reads `deploy freeze` through the existing marker read.
2. `/pause for 10m --reason "deploy freeze"` and `/pause --reason "deploy freeze" for 10m` each answer `Paused the team for 10m — "deploy freeze" — it resumes automatically.` and the marker holds a deadline about 10 minutes ahead plus `reason: "deploy freeze"`.
3. `/pause --reason "  deploy\n\tfreeze  "` answers `Paused the team — "deploy freeze".` and the marker's reason is the folded one-line `deploy freeze`; a reason over 200 characters stores and quotes the same truncated, ellipsis-marked line `normalizePauseReason` returns.
4. Refusals record no dep call and leave `pausedPath` absent: `/pause --reason`, `/pause --reason ""` and `/pause --reason "   "` refuse with `pause --reason needs a reason`; `/pause --reason --json` refuses with `pause --reason needs a value (the next token "--json" is a flag, not a value)`; `/pause --reason a --reason b` refuses with `--reason may only be given once`; `/pause feature --reason x` and `/pause feature for 10m --reason x` refuse with `pause --reason states why the whole team is paused — a per-role pause carries no reason (drop --role, or run bare \`tumwater pause --reason <text>\`)`.
5. A standing marker holding `reason: "old"` answers `The team is already paused.` to `/pause --reason "new"` and still holds `old`; `/pause for 10m --reason "new"` overwrites the marker with the new deadline and `new`.
6. The reasonless forms keep today's behavior: `/pause` answers `Paused the team.`, `/pause feature` answers `Paused feature — it starts no new runs.`, and `/pause for 10m` passes the deadline with no reason argument; `/help` shows `/pause [<role…>] [for <duration>] [--reason <text>] — pause the team or the named roles, with --reason <text> stating why the whole team is paused`, and docs/paseo.md's `/pause` row carries the same shape and description.

**Anchors verified at main c417ebb70.** `pauseHandler` and the `/pause` reply construction in src/acp/acp-team-commands.ts; `TeamControlDeps.pauseEveryone`, `defaultTeamControlDeps`'s wiring and the `pause` COMMANDS row in src/acp/acp-commands.ts; `pauseTeam`, `normalizePauseReason` and `PAUSE_REASON_MAX` in src/team/team-state.ts; `pauseReasonSuffix` in src/text/phrases.ts; `REASON_VALUE_ERROR` in src/cli/cli-flag-specs.ts; `rejectFlagLookingValue` and `rejectRepeatFlag` in src/cli/cli-args.ts; `pausedPath` in src/paths.ts; `pauseReason` in src/status/status-data.ts; the `/pause` row in docs/paseo.md; test/acp-commands.test.ts's `fakeDeps`, pause pins, `/help` pin and real-core pause pins; docs/invariants.md's pause guarantees bind the marker writers and the instance-1 key, which this entry calls unchanged — no invariant edit.

**Tests.** Every expected value comes from the CLI's own contract wording (`pause --reason needs a reason`, `rejectFlagLookingValue`'s sentence, `--reason may only be given once`, the per-role refusal sentence, `pauseReasonSuffix`'s quoting) or from a seeded marker — never from calling the handler to compute it. One plausible bug per side the pins must catch: skipping `normalizePauseReason` before the reply fails criterion 3; refusing per-role-plus-reason after resolving roles fails criterion 4's no-call record; dropping the reason on the timed path fails criterion 2; writing the marker on an already-paused bare no-op fails criterion 5; widening the COMMANDS or docs row without the `/help` pin fails criterion 6.

### Give ACP `/questions --answered` the `-n <count>`, `--grep <text>` and `--role <id>[,<id>...]` narrowing the CLI's `tumwater questions --answered` already carries — `/questions --answered -n 2 --grep budget --role bugfix` lists the newest two answered questions matching the text and asker, under their unfiltered newest-first numbers with the CLI's `(<older> older; -n <count> shows more)` tail, and a bare `/questions --answered` shows the CLI's default 10 instead of the whole answered section — the CLI's `tumwater questions --answered [-n <count>] [--grep <text>] [--role <id>[,<id>...]]` accepts all three (src/cli/cli-question-commands.ts, cap `QUESTIONS_MAX_LISTED` = 100000, default count 10, `-n` refused without `--answered`) and the answered list core `answeredQuestionList(root, count, pattern, roles)` already filters and tails — but ACP's `/questions` answered arm only accepts bare `--answered` and `--show <n> --answered`, and `questionsHandler` refuses every other rest carrying `--answered` with its usage sentence, so an operator on the phone reviewing answered questions can neither page the newest few nor narrow a long answered history by text or asker, while the CLI and the dashboard's Questions tab carry the Role picker — the answered-list narrowing is the one questions read form the ACP surface lacks — the fix widens `TeamControlDeps.listAnsweredQuestions` in src/acp/acp-commands.ts to `(root: string, count: number, pattern?: string, roles?: readonly string[]) => string` wired in `defaultTeamControlDeps` to `answeredQuestionList(root, count, pattern, roles)` (dropping the now-unused `answeredQuestionCount` import and its comment's "CLI-only `-n` tail" claim), exports `QUESTIONS_MAX_LISTED` from src/cli/cli-question-commands.ts for src/acp/acp-question-commands.ts to import beside `parseCountFlag`/`parseRoleListFlag`/`rejectRepeatFlag`, and rewrites the `carriesQuestionFlag(rest, "--answered")` arm: exactly `--show <n> --answered` keeps its existing detail behavior unchanged; every other such rest scans its tokens inside `withCliWording`, accepting `--answered` once and the optional `-n <count>` (through `parseCountFlag("-n", value, QUESTIONS_MAX_LISTED)`), `--grep <text>` (repeat refused through `rejectRepeatFlag`, missing or empty text refused with `--grep needs text: /questions --grep <text>`) and `--role <id>[,<id>...]` (repeat refused through `rejectRepeatFlag`, parsed through `parseRoleListFlag` against `deps.knownRoleIds`), all in any order and composing, then answers `deps.listAnsweredQuestions(ctx.root, count ?? 10, pattern, roles)`; any other word refuses with the widened answered usage sentence `/questions --answered takes -n <count>, --grep <text> or --role <id>[,<id>...] — the filters compose — and --show <n> --answered shows one in full` before calling any dep; an open-form rest carrying `-n` as a flag without `--answered` refuses with the CLI's `-n needs --answered (it limits the answered questions listed)` before the open scan; the `questions` COMMANDS row's inputHint becomes `[--show <n>] | [--grep <text>] [--role <id>[,<id>...]] | --answered [-n <count>] [--grep <text>] [--role <id>[,<id>...]]` and its description becomes `list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first, narrowed by --grep or --role with -n <count> (--show <n> --answered shows one in full)`, and docs/paseo.md's `/questions` row follows verbatim with its table pipes escaped; `--json` and `-f/--follow` stay on the CLI — ACP has no JSON reply or follow surface — deferred as their own entries if those gaps prove real (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the in-flight `/inbox edit` entry: this entry takes only the `questions` COMMANDS row, the `questionsHandler` answered arm and `-n` guard, the `listAnsweredQuestions` dep and its wiring in src/acp/acp-commands.ts, the `QUESTIONS_MAX_LISTED` export in src/cli/cli-question-commands.ts, the `/questions` docs row, the `/help` questions-row pin and the questions fake members — disjoint lines from the inbox row, handler, dep and fakes; re-read `questionsHandler`, the `questions` COMMANDS row, the dep block, the docs row, the `/help` pin and both ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/questions --answered -n 2 --grep budget --role bugfix` lists the newest two answered questions whose heading or body contains `budget` and whose heading's asker clause names bugfix, numbered by their unfiltered newest-first positions and ending with the CLI's `(<older> older; -n <count> shows more)` tail when more matches exist; bare `/questions --answered` shows the newest 10 with the CLI's tail; `/questions --show <n> --answered` still shows one in full; a bad count, duplicate flag, unknown role, `-n` without `--answered` or any other rest refuses with the CLI's or the answered-arm's sentence and reads nothing.

**Approach.** (1) src/cli/cli-question-commands.ts — export `QUESTIONS_MAX_LISTED` (currently module-private) with its existing comment, so the ACP answered scan caps `-n` at the CLI's 100000. (2) src/acp/acp-commands.ts — widen the required `listAnsweredQuestions` member and its doc comment as above; wire `(root, count, pattern, roles) => answeredQuestionList(root, count, pattern, roles)` in `defaultTeamControlDeps`; remove `answeredQuestionCount` from the backlog-question-answer import if unused; update the `questions` COMMANDS row's inputHint and description as above. (3) src/acp/acp-question-commands.ts — import `parseCountFlag` beside `parseRoleListFlag`/`rejectRepeatFlag` from `../cli/cli-args.js` and `QUESTIONS_MAX_LISTED` from `../cli/cli-question-commands.js`; replace `QUESTIONS_ANSWERED_USAGE_SENTENCE` with the widened sentence above; rewrite the answered branch's scan as described (keep `--show <n> --answered` exact-form check ahead of the scan; use `rejectRepeatFlag` for `--answered` as well so a doubled flag refuses with the CLI's "may only be given once" wording); add the `-n`-without-`--answered` guard after the answered branch and before the open filter/show branches. (4) docs/paseo.md — update the `/questions` row's inputHint and description verbatim from the COMMANDS row, escaping table pipes. (5) Tests — test/acp-commands.test.ts's `fakeDeps` `listAnsweredQuestions` callback widens to `(_root, count, pattern, roles)` and records `listAnsweredQuestions:${count}:${pattern ?? "-"}:${roles ? roles.join(",") : "-"}`; test/acp-backlog-commands.test.ts's `fakeDeps` widens the same way and its existing call assertion updates; update the `/help` questions-row pin and the answered refusal list/regex (the `--answered --grep stale` line leaves the refusal list because it now filters); add fake-driven pins for `/questions --answered -n 2 --grep budget --role bugfix` (records `listAnsweredQuestions:2:budget:bugfix`), bare `--answered` (records count 10), a bad `-n` and unknown role refusing before any dep call, duplicate flags refusing with the CLI's "may only be given once", and `-n` without `--answered` refusing with the CLI's sentence; add real-core pins over a tmpdir QUESTIONS.md seed holding 12 answered entries (varied titles, bodies, asker clauses): bare `--answered` returns the newest 10 with `(2 older; -n <count> shows more)`, `-n 2` returns the newest two with `(10 older; -n <count> shows more)`, `--grep` matches case-insensitively under unfiltered newest-first numbers, `--role bugfix` keeps only bugfix-asked entries with unfiltered numbers, the two filters compose with `-n`, the miss lines are the CLI's (`no answered questions match "zzz"`, `no answered questions for role "plan"`), and `-n 100001` throws `-n must be between 1 and 100000 (got "100001")`; keep the existing `--show <n> --answered` pins unchanged.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) whose QUESTIONS.md holds answered entries with dated answer lines and asker clauses, and the fake deps:

1. Default list: `/questions --answered` answers `answeredQuestionList(root, 10, undefined, undefined)` — the newest 10 under unfiltered newest-first numbers, with `(<older> older; -n <count> shows more)` when more than 10 exist.
2. `-n <count>`: `/questions --answered -n 2` answers the newest two with the CLI's tail for the remaining matches; `/questions --answered -n 100001` refuses `-n must be between 1 and 100000 (got "100001")` and calls no dep.
3. Filters compose: `/questions --answered --grep budget --role bugfix -n 2` keeps only entries matching `budget` case-insensitively and whose asker clause names bugfix, numbered by their unfiltered newest-first positions, at most two, with the tail for the rest; each filter alone works in any flag order.
4. Filter misses use the CLI's lines: `/questions --answered --grep zzz` answers `no answered questions match "zzz"`, `/questions --answered --role plan` answers `no answered questions for role "plan"`.
5. Refusals call no dep: `/questions --answered extra`, `/questions --answered --show 1`, `/questions --show 1 --answered extra`, `/questions --show --answered`, `/questions --show x --answered` refuse with `/questions --answered takes -n <count>, --grep <text> or --role <id>[,<id>...] — the filters compose — and --show <n> --answered shows one in full`; `/questions --answered --answered` and repeated `-n`/`--grep`/`--role` refuse with the CLI's `may only be given once` wording; `/questions --answered --role nope` answers the CLI's unknown-role wording; `/questions -n 2` answers `-n needs --answered (it limits the answered questions listed)`; `/questions --answered --grep` answers `--grep needs text: /questions --grep <text>`.
6. Detail unchanged: `/questions --show <n> --answered` still answers the nth newest answered question in full and the past-the-end sentence at position past the end.
7. Surface text: `/help` shows `/questions [--show <n>] | [--grep <text>] [--role <id>[,<id>...]] | --answered [-n <count>] [--grep <text>] [--role <id>[,<id>...]] — list the open questions — narrowed by --grep or --role — or show one in full, or list the answered questions newest-first, narrowed by --grep or --role with -n <count> (--show <n> --answered shows one in full)`, and docs/paseo.md's `/questions` row carries the same shape and description with escaped pipes.

**Anchors verified at main 4cb4c6d50.** `questionsHandler`, `carriesQuestionFlag`, `QUESTIONS_FORMS_SENTENCE`, `QUESTIONS_ANSWERED_USAGE_SENTENCE` in src/acp/acp-question-commands.ts; the `questions` COMMANDS row, the `TeamControlDeps` `listAnsweredQuestions` member and `defaultTeamControlDeps` wiring in src/acp/acp-commands.ts; `parseCountFlag`, `parseRoleListFlag`, `rejectRepeatFlag` in src/cli/cli-args.ts; `QUESTIONS_MAX_LISTED`, the `-n` parse (`parseCountFlag("-n", args[++i], QUESTIONS_MAX_LISTED)`), the `-n needs --answered` guard and `sayAnsweredQuestions` in src/cli/cli-question-commands.ts; `answeredQuestionList`, `answeredQuestionPayload`, `answeredQuestionsNewestFirst`, `answeredQuestionAt`, `answeredQuestionCount`, `rolesMatch`, `entryMatches` and `rolesLabel` in src/backlog/backlog-question-answer.ts; the `/questions` row in docs/paseo.md; test/acp-backlog-commands.test.ts's `fakeDeps`, answered seed, answered pins, refusal pins and `/help` questions-row pin; test/acp-commands.test.ts's `fakeDeps`; test/cli-questions-list.test.ts's answered list, cap, grep and role pins; docs/invariants.md holds no ACP `/questions` pin (grep verified).

**Tests.** Every expected value comes from a seeded QUESTIONS.md or the CLI's contract wording (`answeredQuestionList`'s headers, miss lines and tail; `parseCountFlag`'s cap sentence; `rejectRepeatFlag`'s "may only be given once"; the handler's usage sentence) — never from calling the handler or list core to compute it. One plausible bug per side the pins must catch: passing `answeredQuestionCount(root)` as the count fails criterion 1's tail over 12 entries; calling the dep before validating the scan fails criterion 5's no-dep-call assertion; applying `--grep` or `--role` against open questions instead of answered ones fails criterion 3; dropping `withCliWording` around `parseRoleListFlag`/`parseCountFlag` turns their CLI sentences into raw errors and fails criterion 2/5; letting `--answered` be detected as a `--grep` value fails the open-filter behavior; leaving the COMMANDS or docs row unwidened fails criterion 7.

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
