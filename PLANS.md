# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/reviews` the `--role <id>[,<id>...]`, `--status <state>[,<state>...]` and `--grep <text>` filters the CLI's `tumwater reviews` and the dashboard's Pending view already carry — `/reviews --role feature` lists only feature's post-merge reviews, `/reviews --status rejected` only the rejected ones, `/reviews --grep crlf` only entries whose role, commit, summary, body, rejection reason, finding or last failure contains the text case-insensitively, and the three compose in any order under the whole queue's positions with the CLI's header (`post-merge review queue (<kept> of <total>, --role <ids> --status <states> --grep <text>):`, active clauses in that fixed order, `--role <ids>` alone when only role is given) and miss lines (`no post-merge reviews matching <filter> (post-merge review queue holds <total>)`, or `no post-merge reviews for <ids> (…)` for a role-only miss, and `post-merge review queue empty` for an empty queue) — but ACP's `/reviews` accepts only bare, `--show <n>` and `--accept <n>`, and `reviewsHandler` refuses `--grep`, `--status` and `--role` with its usage sentence, while the CLI's `cmdReviews` scopes the queue through `scopePostReviews` and `renderPostReviews` and the dashboard's Pending view already filters — the review-queue filters are the one reviews read form the ACP surface lacks — the fix extracts the CLI's filtering core into an exported `scopePostReviewEntries(entries, roles, states, pattern)` in src/review/post-merge-review-render.ts (the exact predicate and filter-text construction `cmdReviews`'s `readScoped` holds today, returning `{ entries, scope }` with the unscoped fast path and `roles ?? []` grep/status scope preserved) and has `cmdReviews`'s `readScoped` delegate to it so the CLI output stays byte-identical; exports `parseReviewStatusList` and `REVIEWS_STATUS_VALUE_ERROR` from src/cli/cli-review-commands.ts for the ACP handler to validate `--status` against `POST_REVIEW_STATES` with the CLI's wording; widens `TeamControlDeps.listPostReviews` in src/acp/acp-commands.ts to `(root: string, roles?: readonly string[], states?: readonly PostReviewState[], pattern?: string) => string` with its doc comment naming the optional filters and wires it in `defaultTeamControlDeps` to `renderPostReviews(entries, scope, Date.now())` over `scopePostReviewEntries(readAnnotatedPostReviews(root), roles ?? null, states ?? null, pattern ?? null)`; rewrites `reviewsHandler` in src/acp/acp-review-commands.ts so bare `/reviews` still calls `deps.listPostReviews(ctx.root)`, `--show` first keeps its exact behavior and refusal, `--accept` first keeps its exact behavior, and any other rest scans its tokens inside `withCliWording(ctx.root, …)` — a module-private walk rejects a repeated `--role`/`--status`/`--grep` through `rejectRepeatFlag` while skipping each flag's following token as its value (so a flag-shaped `--grep` value is text, not a rival flag), refuses any unconsumed token with the widened usage sentence `reviews takes --show <n>, --accept <n> [--expect-commit <sha>], or the filters --role <id>[,<id>...], --status <state>[,<state>...] and --grep <text> — /reviews lists the queue, /reviews --show <n> shows one entry in full, /reviews --accept <n> accepts one unreviewed` before calling any dep, then parses with `parseGrepFlag(rest, grepValueError("reviews"))`, `parseRoleListFlag(grepRest, deps.knownRoleIds(ctx.root))` and `parseStatusFlag(grepRest, REVIEWS_STATUS_VALUE_ERROR)` followed by `parseReviewStatusList(statusRaw)` (the grep parser's value token removed before the role and status scans so a flag-shaped grep value is never read as a rival flag, the CLI's order and wording), and answers `deps.listPostReviews(ctx.root)` when no filter is active or `deps.listPostReviews(ctx.root, roles ?? undefined, states ?? undefined, pattern ?? undefined)` otherwise; the `reviews` COMMANDS row's inputHint becomes `[--show <n>] | --accept <n> [--expect-commit <sha>] | [--role <id>[,<id>...]] [--status <state>[,<state>...]] [--grep <text>]` and its description becomes `list the post-merge review queue — narrowed by --role, --status or --grep — show one entry in full, or accept one unreviewed`, and docs/paseo.md's `/reviews` row follows verbatim with its table pipes escaped; `-f/--follow`, `--json` and `--requeue-dropped --since <day>` stay on the CLI — ACP has no JSON reply, follow or requeue surface — deferred as their own entries if those gaps prove real (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the in-flight `/pause --reason` and pending `/questions --answered` narrowing entries: this entry takes only the reviews COMMANDS row, `listPostReviews` and its wiring, `reviewsHandler`, the `parseReviewStatusList` export in src/cli/cli-review-commands.ts, the shared `scopePostReviewEntries` helper and `readScoped` delegation in src/review/post-merge-review-render.ts and src/cli/cli-review-commands.ts, the `/reviews` docs row, the `/help` reviews-row pin and the test/acp-commands.test.ts reviews fake and pins — disjoint lines from the pause row/handler/dep and the questions row/handler/dep, and test/acp-backlog-commands.test.ts's `listPostReviews` fake stays callable with no filters; re-read `reviewsHandler`, the reviews COMMANDS row, `listPostReviews` wiring, `cmdReviews`'s `readScoped`, `renderPostReviews`'s scope rendering, the `/reviews` docs row, the `/help` pin and both ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/reviews` with filters answers the CLI's scoped list over the real queue read: `/reviews --role feature` keeps only feature's entries under their whole-queue numbers and header `post-merge review queue (<kept> of <total>, --role feature):`; `/reviews --status rejected` and `/reviews --grep crlf` likewise name `--status rejected` and `--grep crlf`; `/reviews --grep stale --role feature --status rejected` equals `/reviews --role feature --status rejected --grep stale`, naming the active clauses in the fixed order `--role <ids> --status <states> --grep <text>`. A role-only miss answers `no post-merge reviews for feature (post-merge review queue holds <total>)`; a filter miss answers `no post-merge reviews matching --grep zzz (post-merge review queue holds <total>)`; an empty queue with filters answers `post-merge review queue empty`. Bare `/reviews`, `/reviews --show <n>` and `/reviews --accept <n>` keep today's replies and calls. Unknown roles, unknown states, missing/empty values, repeated flags and stray words refuse before any dep call with the CLI's wording or the widened usage sentence.

**Approach.** (1) src/review/post-merge-review-render.ts — add exported `scopePostReviewEntries(entries, roles, states, pattern)` holding `cmdReviews`'s existing filter predicate (`roleInScope`, `postReviewState` membership, `postReviewMatchesGrep`), the unscoped fast path when roles/states/pattern are all absent, the role-only `scopePostReviews(whole, roles, keep)` path and the `filterText` join in the order `--role <ids>`, `--status <states>`, `--grep <text>` with `roles ?? []` for any status/grep clause. (2) src/cli/cli-review-commands.ts — export `REVIEWS_STATUS_VALUE_ERROR` and `parseReviewStatusList`; make `readScoped` call `scopePostReviewEntries(readAnnotatedPostReviews(root), roles, states, pattern)`; remove the now-unused local `keep`/`filterText` construction and imports if they become unused. (3) src/acp/acp-commands.ts — import `type PostReviewState` from `../review/post-merge-review-render.js` and `scopePostReviewEntries`; widen `listPostReviews` and its doc comment; update the `defaultTeamControlDeps` arrow; update the `reviews` COMMANDS row's inputHint and description. (4) src/acp/acp-review-commands.ts — import `rejectRepeatFlag` from `../cli/cli-args.js`, `grepValueError` from `../cli/cli-flag-specs.js`, `parseGrepFlag`, `parseRoleListFlag`, `parseStatusFlag` from `../cli/cli-args.js`, and `parseReviewStatusList`, `REVIEWS_STATUS_VALUE_ERROR` from `../cli/cli-review-commands.js`; add the token walk and filter arm described in the heading, keeping `--show`/`--accept` first-word routing and refusals unchanged. (5) docs/paseo.md — update the `/reviews` row verbatim to the COMMANDS row with escaped pipes. (6) Tests — test/acp-commands.test.ts: update the reviews fake's `listPostReviews` to accept the optional filters and record them; extend `reviewQueueRoot` or add a seed with a third entry carrying a hidden `body` match and a `failing` state (`failures: 1`) so role, status, grep, composition, whole-queue numbers, role-only and filter miss lines and the empty-queue line are pinned over `defaultTeamControlDeps`; update `/reviews refuses every other word` so `--grep stale` is no longer a refusal and the usage-sentence regex matches the widened sentence (keeping `/reviews --json`, `/reviews -f`, `/reviews whatever` and `/reviews --accept 1 --role feature` as refusals); add refusal pins for unknown role, unknown state, missing/empty `--grep`/`--status`/`--role`, repeated flags, stray tokens and `--grep --role` searching the literal text; update the `/help` reviews-row pin to the widened row; test/docs-paseo.test.ts stays green.

**Files touched.** src/review/post-merge-review-render.ts; src/cli/cli-review-commands.ts; src/acp/acp-commands.ts; src/acp/acp-review-commands.ts; docs/paseo.md; test/acp-commands.test.ts (and test/acp-backlog-commands.test.ts only if the fake's signature needs the optional parameters).

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) whose post-review.json holds entries covering a rejected feature entry (reason `the gate failed`, summary `ship the fix`), a waiting qa entry, and a failing entry whose summary does not mention `crlf` but whose body does, and the fake deps:

1. Unfiltered `/reviews` is byte-identical to today (`post-merge review queue (<n> entries):` and each entry line).
2. `/reviews --role feature` answers only feature's entries under their whole-queue numbers with header `post-merge review queue (1 of 3, --role feature):`; `/reviews --status rejected` answers the rejected entry with `--status rejected`; `/reviews --grep crlf` answers the body-matching entry with `--grep crlf`; `/reviews --grep CRLF` answers the same entry.
3. Composition in any order: `/reviews --grep stale --role feature --status rejected` answers the same text as `/reviews --role feature --status rejected --grep stale`, with the header naming `--role feature --status rejected --grep stale` in that fixed order; a role-only header names `--role feature`.
4. Miss lines: `/reviews --role director` answers `no post-merge reviews for director (post-merge review queue holds 3)`; `/reviews --grep zzz` answers `no post-merge reviews matching --grep zzz (post-merge review queue holds 3)`; `/reviews --grep zzz --role feature` names both clauses in the no-match line; a missing or empty queue with filters answers `post-merge review queue empty`.
5. Refusals call no dep and write nothing: `/reviews --role nope` answers the CLI's unknown-role wording; `/reviews --status bogus` answers the CLI's accepted-state list wording; `/reviews --grep` and `/reviews --grep ""` answer `reviews --grep needs text (usage: tumwater reviews --grep <text>)`; `/reviews --status` answers `reviews --status needs a value`; `/reviews --role` answers the role parser's wording; `/reviews --role feature --role qa`, `/reviews --status rejected --status waiting` and `/reviews --grep a --grep b` answer `<flag> may only be given once`; `/reviews --json`, `/reviews -f`, `/reviews whatever`, `/reviews --role feature extra` and `/reviews --accept 1 --role feature` answer the widened usage sentence.
6. Flag-shaped grep value: `/reviews --grep --role` searches for the literal text `--role` (no role filter), matching the CLI's `parseGrepFlag` behavior.
7. `--show` and `--accept` unchanged: `/reviews --show <n>` answers the nth entry in full and its past-the-end sentence; `/reviews --show` refusals keep `reviews --show takes a review number: /reviews --show <n>`; `/reviews --accept <n> [--expect-commit <sha>]` answers the fake's accepted line with the recorded position and guard.
8. Surface text: `/help` shows `/reviews [--show <n>] | --accept <n> [--expect-commit <sha>] | [--role <id>[,<id>...]] [--status <state>[,<state>...]] [--grep <text>] — list the post-merge review queue — narrowed by --role, --status or --grep — show one entry in full, or accept one unreviewed`, and docs/paseo.md's `/reviews` row carries the same shape and description with escaped pipes.
9. CLI unchanged: test/cli-reviews.test.ts stays green over the extracted `scopePostReviewEntries` helper, and the fake dep call for bare `/reviews` records no filter arguments.

**Anchors verified at main f4d23abcf.** `reviewsHandler` in src/acp/acp-review-commands.ts; `TeamControlDeps.listPostReviews`, `defaultTeamControlDeps`'s `listPostReviews`/`showPostReview`/`acceptPostReview` arrows and the `reviews` COMMANDS row in src/acp/acp-commands.ts; `cmdReviews`, `readScoped`, `REVIEWS_STATUS_VALUE_ERROR`, `REVIEWS_GREP_VALUE_ERROR`, `parseReviewStatusList` and the `rejectUnknownArgs` vocabulary in src/cli/cli-review-commands.ts; `parseGrepFlag`, `parseRoleListFlag`, `parseStatusFlag` and `rejectRepeatFlag` in src/cli/cli-args.ts; `grepValueError` in src/cli/cli-flag-specs.ts; `POST_REVIEW_STATES`, `postReviewState`, `postReviewMatchesGrep`, `scopePostReviews`, `renderPostReviews` and `renderPostReviewDetail` in src/review/post-merge-review-render.ts; `readAnnotatedPostReviews` in src/review/post-merge-review.ts; `roleInScope` in src/roles/runner-ids.ts; `knownRoleIds` on `TeamControlDeps` in src/acp/acp-commands.ts; the `/reviews` row in docs/paseo.md; test/acp-commands.test.ts's `fakeDeps`, `reviewQueueRoot`, the `/reviews` pins and the `/help` reviews-row pin; test/acp-backlog-commands.test.ts's `listPostReviews` fake; test/cli-reviews.test.ts's filter pins; docs/invariants.md's post-merge-review section binds `readPostReviews`/`writePostReviews`/`addPostReview`/`reviewMergedCommit`/`acceptPostReview`, which this read-only filter leaves unchanged — no invariant edit; src/operator/operator-guide.ts holds no `/reviews` clause (grep verified).

**Tests.** Every expected value comes from a seeded post-review.json or the CLI's contract wording (`renderPostReviews`'s scoped header and miss lines; `parseReviewStatusList`'s state list; `rejectRepeatFlag`'s `may only be given once`; `grepValueError("reviews")`; the handler's usage sentence) — never from calling the handler or the scope helper to compute it. One plausible bug per side the pins must catch: skipping the value token in the repeat walk fails the `/reviews --grep --role` literal-text pin; applying filters after numbering loses the whole-queue positions in criterion 2; naming clauses in argument order instead of `--role`/`--status`/`--grep` fails criterion 3's reversed-order equality; validating roles against `allRoleIds()` instead of `deps.knownRoleIds(ctx.root)` fails a configured-role refusal pin; removing the grep value token only after the role scan makes `--grep --role` fail as an unknown role; leaving the COMMANDS or docs row unwidened fails criterion 8; changing the unscoped path's `scope` from undefined fails criterion 1.

### Give ACP `/inbox` the `--grep <text>` narrowing the CLI's `tumwater prompt --list --grep <text>` already carries — `/inbox --grep budget` lists only the queued prompts whose text contains `budget` case-insensitively, grouped under their roles' sections with each row's unfiltered per-role position, age/countdown suffix and size bracket, byte-identical to the CLI's `tumwater prompt --list --grep budget` over the same queue; a pattern keeping nothing answers `no queued prompt matches "<text>"` and an empty queue answers `every inbox is empty` — the CLI's `tumwater prompt --list --grep <text>` filters the list-wide rows through `queuedRowsMatching` (src/inbox/inbox.ts) inside `promptListFrame` (src/inbox/prompt-commands.ts), and `renderWholeInbox(root)` — the one function `defaultTeamControlDeps` wires to `TeamControlDeps.listInbox` — already calls that frame with no `--role` and no `--grep`, but ACP's `/inbox` accepts only bare, `cancel`/`top`/`bottom <role> <n>` and `edit <role> <n> <text...>`, and `inboxHandler` refuses every other rest with its usage sentence, so an operator on the phone reading a long multi-role queue cannot narrow it to one prompt's text, while the CLI's `prompt --list --grep` and the dashboard's Inbox filter carry it — the list narrowing is the one prompt-queue read form the ACP surface lacks — the fix widens `renderWholeInbox(root: string, pattern: string | null = null)` to pass `pattern` into `promptListFrame` in place of the hard-coded `null` (its doc comment names the grep-narrowed view and the same no-match/empty lines), widens `TeamControlDeps.listInbox` in src/acp/acp-commands.ts to `(root: string, pattern?: string) => string` with its doc comment naming the optional grep pattern while `defaultTeamControlDeps` keeps wiring `renderWholeInbox` unchanged, exports `PROMPT_GREP_VALUE_ERROR` from src/cli/cli-command-args.ts for src/acp/acp-inbox-commands.ts to import beside `parseGrepFlag` and `rejectRepeatFlag` from `../cli/cli-args.js`, and adds a grep arm to `inboxHandler` ahead of the verb dispatch: a rest starting `--grep` parses through `parseGrepFlag(rest, PROMPT_GREP_VALUE_ERROR)` — missing or empty value refuses with the CLI's `--grep needs text (usage: tumwater prompt --list --grep <text>)`, a flag-shaped value such as `--role` stays the literal pattern — then refuses any remainder carrying another `--grep` through `rejectRepeatFlag` (`--grep may only be given once`) and any other remainder with the widened usage sentence `/inbox takes --grep <text>, cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text...>`, and otherwise answers `deps.listInbox(ctx.root, pattern ?? undefined)`; every other rest keeps the existing verb dispatch and refusal sentence; the `inbox` COMMANDS row's inputHint becomes `[--grep <text> | cancel <role> <n> | top <role> <n> | bottom <role> <n> | edit <role> <n> <text...>]` and its description becomes `list the prompts queued for every role — narrowed by --grep — or cancel one, or move one to the front or back, or edit one's text in place`, and docs/paseo.md's `/inbox` row follows verbatim with its table pipes escaped; `--role` filtering, `--follow`, `--show <n>` and `--json` stay on the CLI — ACP has no role-flag, follow or JSON reply surface — deferred as their own entries if those gaps prove real (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the pending `/questions --answered` narrowing and in-flight `/reviews` filter entries: this entry takes only the inbox COMMANDS row, the `inboxHandler` grep arm and usage sentence, the `listInbox` dep signature and doc comment, `renderWholeInbox`'s optional pattern, the `PROMPT_GREP_VALUE_ERROR` export in src/cli/cli-command-args.ts, the `/inbox` docs row, the `/help` inbox-row pin and the inbox fake's `listInbox` member — disjoint lines from the questions and reviews rows, handlers, deps and pins; re-read `inboxHandler`, the inbox COMMANDS row, `listInbox` wiring, `renderWholeInbox`, the `/inbox` docs row, the `/help` pin and both ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/inbox --grep budget` answers the queued prompts whose text contains `budget` (case-insensitively), grouped under their role sections with each kept row's unfiltered per-role position, age or countdown suffix and size bracket, exactly as `tumwater prompt --list --grep budget` prints over the same queue; a pattern keeping nothing answers `no queued prompt matches "<text>"`; an empty queue answers `every inbox is empty`; a flag-shaped pattern stays literal text; a missing or empty pattern, a repeated `--grep`, or any other rest refuses with the CLI's or the handler's sentence and calls no dep; bare `/inbox` and every verb reply stay unchanged.

**Approach.** (1) src/inbox/prompt-commands.ts — widen exported `renderWholeInbox` to `(root: string, pattern: string | null = null)` and pass `pattern` as the third `promptListFrame` argument instead of `null`; update its doc comment to name the grep-narrowed list and the shared no-match/empty lines. (2) src/cli/cli-command-args.ts — export `PROMPT_GREP_VALUE_ERROR` (currently module-private) with its existing wording and comment. (3) src/acp/acp-commands.ts — widen the required `listInbox` member to `(root: string, pattern?: string) => string` and its doc comment; keep `listInbox: renderWholeInbox` in `defaultTeamControlDeps`; update the `inbox` COMMANDS row's inputHint and description as above. (4) src/acp/acp-inbox-commands.ts — import `parseGrepFlag`, `rejectRepeatFlag` from `../cli/cli-args.js` and `PROMPT_GREP_VALUE_ERROR` from `../cli/cli-command-args.js`; update the module header comment; widen the handler's `usage` sentence; add the `--grep` arm before the verb destructure as described. (5) docs/paseo.md — update the `/inbox` row verbatim, escaping table pipes. (6) Tests — test/acp-commands.test.ts's `fakeDeps` `listInbox` callback widens to `(root, pattern)` and records `listInbox:${root}:${pattern ?? "-"}`; update the existing `/inbox answers the core's prose verbatim` call assertion and the `/help` inbox-row pin; update the `/inbox refuses every rest...` and `/inbox edit refusals...` usage regexes and add `/inbox --grep a extra`, `/inbox --grep a cancel feature 1` and `/inbox --grep a --role qa` to the refusal list; add fake-driven pins for `/inbox --grep budget` (records `listInbox:/repo:budget` and answers the fake prose) and `/inbox --grep --role` (records the literal pattern `--role`), plus refusals recording no dep call for `/inbox --grep`, `/inbox --grep ""` (the CLI's `--grep needs text` sentence) and `/inbox --grep a --grep b` (`--grep may only be given once`); add real-core pins over `queueRoot()` seeds: grep keeps only matching rows under their unfiltered positions and sections and equals the CLI `cmdPrompt(root, ["--list", "--grep", "budget"])` output, uppercase `BUDGET` matches the same rows, a pattern keeping nothing answers `no queued prompt matches "zzz"`, an empty queue answers `every inbox is empty`, and a flag-shaped pattern matches literal text; test/acp-backlog-commands.test.ts's `listInbox` fake stays assignable with its one-parameter shape (its body throws unused).

**Acceptance criteria.** Given a tmpdir root (`tmpdir()`, test/fixtures/repo-fixtures.ts) seeded via `enqueueRolePrompt` with director prompts `re-check coverage` then `budget review`, feature prompts `ship the fix` then `budget fix`, and fake deps:

1. Real-core grep: `/inbox --grep budget` answers the CLI's `prompt --list --grep budget` text byte-for-byte over the same seed — `director:` section with row `2. budget review` (unfiltered position 2, its age suffix and size bracket) and `feature:` section with row `2. budget fix`, `re-check coverage` and `ship the fix` absent.
2. Case-insensitive: `/inbox --grep BUDGET` answers the same text as `/inbox --grep budget`.
3. Miss and empty: `/inbox --grep zzz` over the seeded root answers `no queued prompt matches "zzz"`; `/inbox --grep budget` over an empty `queueRoot()` answers `every inbox is empty`.
4. Flag-shaped pattern: `/inbox --grep --role` over a seed holding one prompt containing `--role` and one not answers only the matching row; fake-driven it records `listInbox:/repo:--role`.
5. Bare `/inbox` unchanged: fake-driven `/inbox` records `listInbox:/repo:-` and answers the fake prose; real-core bare `/inbox` still renders the whole queue (existing pins pass unedited), and cancel/top/bottom/edit pins pass unchanged.
6. Refusals call no dep and write nothing: `/inbox --grep` and `/inbox --grep ""` answer `--grep needs text (usage: tumwater prompt --list --grep <text>)`; `/inbox --grep a --grep b` answers `--grep may only be given once`; `/inbox --grep a extra`, `/inbox --grep a cancel feature 1`, `/inbox --grep a --role qa` and every existing malformed verb rest answer `/inbox takes --grep <text>, cancel <role> <n>, top <role> <n>, bottom <role> <n> or edit <role> <n> <text...>`.
7. Surface text: `/help` shows `/inbox [--grep <text> | cancel <role> <n> | top <role> <n> | bottom <role> <n> | edit <role> <n> <text...>] — list the prompts queued for every role — narrowed by --grep — or cancel one, or move one to the front or back, or edit one's text in place`, and docs/paseo.md's `/inbox` row carries the same shape and description with escaped pipes.
8. CLI unchanged: `cmdPrompt(root, ["--list", "--grep", "budget"])` prints the same filtered text as criterion 1 and the existing prompt CLI pins stay green.

**Anchors verified at main 432f6350f.** `inboxHandler`, `inboxGoneLine` and `positionFromWord`/`resolveRoleWord` in src/acp/acp-inbox-commands.ts; `TeamControlDeps.listInbox`, `defaultTeamControlDeps`'s `listInbox: renderWholeInbox` wiring, `knownRoleIds`, the `inbox` COMMANDS row and the `/help` row rendering in src/acp/acp-commands.ts; `renderWholeInbox`, `promptListFrame`, `scopedListRows` and `queuedRowsMatching` in src/inbox/prompt-commands.ts and src/inbox/inbox.ts; `parseGrepFlag` and `rejectRepeatFlag` in src/cli/cli-args.ts; `PROMPT_GREP_VALUE_ERROR` in src/cli/cli-command-args.ts; `cmdPrompt`'s `--list` branch in src/inbox/prompt-commands.ts; the `/inbox` row in docs/paseo.md; test/acp-commands.test.ts's `fakeDeps`, `queueRoot`, `enqueueRolePrompt`, the `/inbox` pins and the `/help` inbox-row pin; test/acp-backlog-commands.test.ts's `listInbox` fake; docs/invariants.md holds no ACP `/inbox` pin (grep verified), and src/operator/operator-guide.ts's only inbox clause is `tumwater prompt --list` (line 140, grep verified), which this ACP-only read change leaves unchanged.

**Tests.** Every expected value comes from a seeded queue or the CLI's contract wording (`queuedRowsMatching`'s case-insensitive substring filter, `renderQueuedList`'s per-role sections and unfiltered positions, `promptListFrame`'s `no queued prompt matches "<grep>"` and `every inbox is empty` lines, `PROMPT_GREP_VALUE_ERROR`, `rejectRepeatFlag`'s `may only be given once`, the handler's usage sentence) — never by calling the handler or `renderWholeInbox` to compute it. One plausible bug per side the pins must catch: passing the pattern as `listRoles` or dropping it before `promptListFrame` fails criterion 1/2; renumbering kept rows from 1 fails criterion 1's position-2 rows; treating a flag-shaped value as a rival flag fails criterion 4; throwing the old usage sentence fails criterion 6; failing to export `PROMPT_GREP_VALUE_ERROR` or using `grepValueError("prompt")` fails criterion 6's exact wording; forgetting to update the COMMANDS or docs row fails criterion 7.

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
