# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/wake --cancel` the bare drop-all and `--role`-scoped drop-all the CLI's `tumwater wake --cancel` and `tumwater wake --cancel --role <ids>` already carry — `tumwater wake --cancel` drops every pending scheduled wake and answers `cancelled <n> scheduled wake(s)`, or `no scheduled wake pending` when none is pending, and `tumwater wake --cancel --role feature,qa` drops only the named roles' share and answers `cancelled <n> scheduled wake(s) for feature, qa` (or `no scheduled wake pending for feature, qa`); `tumwater wake --cancel [<n>]`'s value is optional, so a following `--role` is read as the next flag, not as a position — but ACP's `/wake --cancel` requires a position: `wakeHandler` parses `--cancel` only when the next token is a positive integer and otherwise refuses with `WAKE_FORMS_SENTENCE` (`wake takes `--list` or `--cancel <n>` on its own, optionally narrowed by `--role <id>[,<id>...]` …`), so `/wake --cancel` and `/wake --cancel --role feature` refuse today while `/wake --cancel 2 --role feature` drops one wake — an operator steering from a phone who sees the pending wakes in `/status` or `/wake --list` cannot drop them all or drop one role's share without cancelling them one position at a time, and the merged `/wake --list`/`--cancel` `--role` scope entry left bare drop-all as the one CLI wake-cancel form ACP still lacks — the fix adds one required `TeamControlDeps` member `cancelAllScheduledWakes: (root: string, roles?: string[]) => string` after `cancelScheduledWake`, wired in `defaultTeamControlDeps` beside `cancelScheduledWake` to `cancelWakes` imported from `../operator/operator-intent.js` (the CLI's own drop-all core: every pending wake, or the named roles' share, returning the CLI's confirmation wording verbatim), and changes `wakeHandler`'s `--cancel` arm so the position token is claimed only when the following token exists and does not start with `-` (the rule `optionalFlagValue` applies in the CLI, src/cli/cli-args.ts): a claimed token that is not a positive integer (`--cancel x`, `--cancel 0`) refuses with `WAKE_FORMS_SENTENCE` as today, an unclaimed token (`--cancel`, `--cancel --role …`, `--cancel --role feature,qa`, `--cancel --list`) leaves the position null, and after the loop `position !== null` calls `deps.cancelScheduledWake(ctx.root, position, roles)` while `position === null` calls `deps.cancelAllScheduledWakes(ctx.root, roles)` — `/wake --list` keeps `deps.listScheduledWakes(ctx.root, roles)` and `--list` beside `--cancel` still refuses; the `WAKE_FORMS_SENTENCE` literal and the wake COMMANDS row's inputHint change `--cancel <n>` to `--cancel [<n>]` and the description reads "or list the pending scheduled wakes or drop one or all, narrowed by role", docs/paseo.md's `/wake` row follows verbatim, and the two ACP test fakes gain `cancelAllScheduledWakes` beside `cancelScheduledWake` (recording `cancelAllScheduledWakes:<roles or ->`) plus handler, refusal and real-core pins and the updated `/help` wake-row pin; `--expect-id` and `--json` stay on the CLI (ACP has neither guard nor JSON replies), deferred as their own entry if the gap proves real (planned 2026-12-26 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and both ACP test files with the waiting `/plan`/`/bug --edit` entry and the pending `/plan`/`/bug --top`/`--bottom` plan, but edits the wake COMMANDS row, `wakeHandler`, the wake dep members and wiring, the `/wake` docs row, the `/help` wake-row pin and the wake fake members — disjoint from their plan/bug rows, `fileBacklogHandler`, backlog dep members and plan/bug fake members; re-read `wakeHandler`, the wake COMMANDS row, the wake dep block, the docs row, the fakes and the `/help` pin at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout with scheduled wakes pending, `/wake --cancel` drops every pending scheduled wake and answers the CLI's `cancelWakes` confirmation (`cancelled 2 scheduled wakes`, or `no scheduled wake pending` when none is pending); `/wake --cancel --role feature,qa` drops only wakes naming any of those roles and answers `cancelled 1 scheduled wake for feature, qa` (or `no scheduled wake pending for feature, qa`); `/wake --cancel 2` and `/wake --cancel 2 --role feature` keep dropping one wake by position as today; `/wake --cancel x`, `/wake --cancel 0`, `/wake --cancel 1 2`, `/wake --cancel --list` and a repeat or missing `--role` refuse with the existing wake usage wording and record no dep call; `/wake --list` is unchanged.

**Approach.** (1) src/acp/acp-commands.ts — import `cancelWakes` from `../operator/operator-intent.js` beside `cancelWakeAt`; add the required `cancelAllScheduledWakes` member to `TeamControlDeps` after `cancelScheduledWake` with a doc comment naming the CLI twin (`cancelWakes`, src/operator/operator-intent.ts) and its wording, and wire it in `defaultTeamControlDeps` beside `cancelScheduledWake` to `(root, roles) => cancelWakes(root, roles)`. In `wakeHandler`'s `--list`/`--cancel` branch, on `--cancel` set `cancel = true`, read `next = rest[i + 1]`, and only claim it as the position when `next !== undefined && !next.startsWith("-")`: parse it with `positionFromWord`; when null throw `WAKE_FORMS_SENTENCE`, else set `position` and `i++`. When unclaimed leave `position` null and do not advance. After the loop, keep `if (list) return deps.listScheduledWakes(ctx.root, roles)`, then return `position !== null ? deps.cancelScheduledWake(ctx.root, position, roles) : deps.cancelAllScheduledWakes(ctx.root, roles)`. Update `WAKE_FORMS_SENTENCE` to say `--cancel [<n>]`. Update the wake COMMANDS row's inputHint and description; update docs/paseo.md's `/wake` row to match. (2) Tests: test/acp-commands.test.ts's `fakeDeps` adds `cancelAllScheduledWakes: (_root, roles) => { calls.push(`cancelAllScheduledWakes:${roles ? roles.join(",") : "-"}`); return "cancelled scheduled wakes"; }`; its `/help` wake-row pin updates; the existing refusal list drops `/wake --cancel` (now valid) and keeps `/wake --cancel x`, `/wake --cancel 0`, `/wake --cancel 1 2`; add pins for `/wake --cancel` recording `cancelAllScheduledWakes:-`, `/wake --cancel --role feature,qa` recording `cancelAllScheduledWakes:feature,qa`, `/wake --cancel --role feature --cancel 2` refusing, and `/wake --cancel --role` refusing with `WAKE_ROLE_VALUE_SENTENCE` and no call; test/acp-backlog-commands.test.ts's `TeamControlDeps` literal gains the member beside `cancelScheduledWake` and its real-core section pins bare `/wake --cancel` over seeded wakes (all markers removed, `cancelled 2 scheduled wakes`, then `no scheduled wake pending`), `/wake --cancel --role feature,qa` (only the named roles' wakes removed, scoped wording), and a `--role`-scoped bare cancel on an empty scope (`no scheduled wake pending for clean`).

**Acceptance criteria.**
1. Over a seeded repo with two pending scheduled wakes (feature at 2h, director at 4h), `/wake --cancel` answers `cancelled 2 scheduled wakes` and `wakeFiles(root)` is empty.
2. On the same seed, `/wake --cancel --role feature` answers `cancelled 1 scheduled wake for feature` and only the director wake remains.
3. On a repo with no wakes, `/wake --cancel` answers `no scheduled wake pending`, and `/wake --cancel --role clean` answers `no scheduled wake pending for clean`.
4. `/wake --cancel 1` still drops the first listed wake and answers `cancelled scheduled wake 1 (in 2h — feature)`; `/wake --cancel 2 --role feature,qa` still calls the positional core with that scope.
5. `/wake --cancel x`, `/wake --cancel 0`, `/wake --cancel 1 2`, `/wake --cancel --list`, `/wake --list --cancel`, `/wake --list --role qa --role clean`, `/wake --list --role` and `/wake --cancel --role` refuse with the existing wake usage sentences (the `--cancel [<n>]` forms sentence, or the `--role needs role ids: --role <id>[,<id>...]` sentence) and record no dep call.
6. `/help` lists the wake row as `/wake [--list | --cancel [<n>]] [--role <id>[,<id>...]] | <role…> | all [in <duration>] — wake roles now, or at a time, or list the pending scheduled wakes or drop one or all, narrowed by role`, and docs/paseo.md's `/wake` row carries the same shape and description.

**Anchors verified at main f4d77f61.** `wakeHandler`'s `--list`/`--cancel` branch and `WAKE_FORMS_SENTENCE`/`WAKE_ROLE_VALUE_SENTENCE`, `TeamControlDeps`' `cancelScheduledWake` member and `defaultTeamControlDeps` wiring, the wake COMMANDS row and docs/paseo.md `/wake` row, `cancelWakes` and `cancelWakesOutcome` in src/operator/operator-intent.ts, `optionalFlagValue` in src/cli/cli-args.ts, and the wake pins in test/acp-commands.test.ts and test/acp-backlog-commands.test.ts.

### Give ACP `/inbox` the `edit <role> <n> <text...>` in-place rewrite the CLI's `tumwater prompt --edit <n> <text...> --role <id>` and the dashboard's Inbox row edit already carry — `/inbox edit feature 2 new text` rewrites the 2nd queued prompt for feature in place, keeping its queue position, wait time, any `--at` deferral and its attached-image reference lines, and answers `edited: <preview>` (the CLI's role-scoped prose); body lines below the command line append further lines to the replacement text, and body lines alone are the replacement when the inline words are empty — a role-scoped prompt rewrite over `editRolePrompt` (src/inbox/inbox-edit.ts), where a concurrent dequeue answers `prompt <n> is no longer in the inbox — <role> already took it`, an out-of-range position throws the core's `no prompt at position <n> for <role> (<k> in the inbox) — valid: …` sentence, an over-cap text throws the core's length sentence, and an unknown role answers the CLI's unknown-role wording — but ACP's `/inbox` carries only the list and `cancel`/`top`/`bottom <role> <n>`, and `inboxHandler` refuses every other rest with its usage sentence, so an operator on the phone who reads a wrong prompt in `/inbox` must cancel it and `/prompt` a fresh one (losing its position, wait time and deferral) or leave the session, while the CLI's `prompt --edit` and the dashboard's Inbox row edit rewrite in place — the inbox's edit verb is the one prompt-queue write the ACP surface lacks beside cancel, top and bottom — the fix adds one required `TeamControlDeps` member `editInboxAt: (root: string, role: string, position: number, text: string) => string` after `bottomInboxAt`, wired in `defaultTeamControlDeps` beside `bottomInboxAt` to the exported `editInboxAt` helper in src/acp/acp-inbox-commands.ts (the sibling of `cancelInboxAt`/`topInboxAt`/`bottomInboxAt`): call `editRolePrompt(root, role, position, text)` (no `--expect-id` guard), map `{ status: "edited", newText }` to `edited: ${promptPreview(newText)}` and `{ status: "gone" }` to the existing `inboxGoneLine(position, role)`, and throw on `moved` as the siblings do (unreachable without the guard); extend `inboxHandler` with an `edit` arm that requires `rest.length >= 3` and a non-null `positionFromWord(rest[2])`, resolves the role through `resolveRoleWord`, builds the replacement text from `rest.slice(3).join(" ").trim()` plus any `bodyLines` appended as lines (body lines alone when the inline words are empty), and refuses an empty replacement or any other shape with the widened usage sentence `/inbox takes cancel, top, bottom or edit: /inbox cancel <role> <n>, /inbox top <role> <n>, /inbox bottom <role> <n> or /inbox edit <role> <n> <text...>` before resolving the role or calling any dep; the `inbox` COMMANDS row's inputHint becomes `[cancel <role> <n> | top <role> <n> | bottom <role> <n> | edit <role> <n> <text...>]` and its description appends `, or edit one's text in place`, and docs/paseo.md's `/inbox` row follows verbatim; the `--file <path>`, bare-editor, `--at`, `--attach`, `--expect-id` and `--json` forms stay on the CLI and the dashboard — ACP has no file/stdin, editor/TTY, flag-parsing or JSON reply surface — deferred as their own entries if those gaps prove real (planned 2026-12-26 by the plan role; standalone — no sibling series; independent of the waiting `/plan`/`/bug --top`/`--bottom`, `/plan`/`/bug --edit` and `/wake --cancel` drop-all entries: this entry takes only the inbox COMMANDS row, the `inboxHandler` edit arm, the `editInboxAt` dep and its wiring in src/acp/acp-commands.ts, the `/inbox` docs row, the `/help` inbox-row pin and the inbox fake members beside `bottomInboxAt` — disjoint lines from those entries' plan/bug and wake rows, handlers, deps and pins; re-read `inboxHandler`, the inbox COMMANDS row, the dep block, the docs row, the `/help` pin and both ACP fakes at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/inbox edit feature 2 corrected text` rewrites the 2nd prompt queued for feature in place and answers `edited: corrected text`, leaving its position, age, deferral marker and image reference lines as they were; `/inbox edit feature 2` with body lines below the command line writes those lines as the prompt's text; a prompt the role already took answers the gone sentence; an out-of-range position, an over-cap text or an unknown role answers the core's or CLI's own refusal; every malformed rest refuses with the usage sentence and touches no queue file.

**Approach.** (1) src/acp/acp-inbox-commands.ts — import `editRolePrompt` from `../inbox/inbox-edit.js` beside the cancel/top imports, and export `editInboxAt(root, role, position, text)` mirroring `cancelInboxAt`/`topInboxAt`/`bottomInboxAt`: call `editRolePrompt(root, role, position, text)`, return `edited: ${promptPreview(outcome.newText)}` for `edited`, `inboxGoneLine(position, role)` for `gone`, throw for `moved`; extend `inboxHandler`'s shape check to admit `verb === "edit"` with `rest.length >= 3` and a non-null position, compose the replacement text (`inline = rest.slice(3).join(" ").trim()`, `body = bodyLines.join("\n")`, inline and body joined by a newline when both are non-empty, body alone when inline is empty), refuse an empty composed text with the same usage sentence, resolve the role through `resolveRoleWord`, and answer `deps.editInboxAt(ctx.root, role, position, text)`; update the module header comment to name the edit verb. (2) src/acp/acp-commands.ts — import `editInboxAt` from `./acp-inbox-commands.js` beside `bottomInboxAt`; add the required `editInboxAt` member after `bottomInboxAt` in `TeamControlDeps` with a doc comment naming the CLI twin and the no-`--expect-id` position; wire it in `defaultTeamControlDeps` beside `bottomInboxAt`; update the `inbox` COMMANDS row's inputHint and description as above. (3) docs/paseo.md — update the `/inbox` row's inputHint and description verbatim. (4) Tests — test/acp-commands.test.ts's `fakeDeps` gains `editInboxAt: (_root, role, position, text) => { calls.push(`editInboxAt:${role}:${position}:${text}`); return "edited: the queued prompt"; }` beside `bottomInboxAt`; the `/help` inbox-row pin, the `/inbox refuses every rest...` refusal list and usage regex, and the overflow-position usage regex gain the edit form and the widened sentence; add fake-driven pins for `/inbox edit feature 2 new text` (records `editInboxAt:feature:2:new text`) and body lines (`/inbox edit feature 2\nline one\nline two` records `editInboxAt:feature:2:line one\nline two`), an unknown-role refusal recording no call, and real-core pins over `queueRoot()` seeds: edit answers `edited: rewritten` with the queue file read back holding `rewritten` and position unchanged, a multi-line body edit keeps both lines, an out-of-range position throws `no prompt at position 3 for feature (2 in the inbox) — valid: 1-2`, a dangling-symlink queue file answers the gone sentence and removes nothing, and an over-cap text throws the length sentence and leaves the file unchanged; test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal gains `editInboxAt` beside `bottomInboxAt`.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) with two prompts queued for feature through `enqueueRolePrompt`:

1. Real-core edit: `/inbox edit feature 2 rewritten text` answers `edited: rewritten text`; the second queue file reads `rewritten text` with its filename and order unchanged, and the CLI's `cmdPrompt(root, ["--edit", "2", "rewritten text", "--role", "feature"])` prints the same `edited: rewritten text` line over the same starting queue.
2. Body lines: `/inbox edit feature 1\nfirst line\nsecond line` answers `edited: first line\nsecond line` (the core's preview of the multi-line text) and the written file reads `first line\nsecond line` verbatim; the fake-driven call records `editInboxAt:feature:1:first line\nsecond line`.
3. Deferral and attachments kept: editing a prompt carrying a not-before marker and an `[image attached: …]` line keeps both beside the new text, as `editRolePrompt` carries them.
4. Refusals record no dep call: each of `/inbox edit`, `/inbox edit feature`, `/inbox edit feature x text`, `/inbox edit feature 0 text`, `/inbox edit feature 2`, `/inbox edit feature 2   ` refuses with `/inbox takes cancel, top, bottom or edit: \/inbox cancel <role> <n>, \/inbox top <role> <n>, \/inbox bottom <role> <n> or \/inbox edit <role> <n> <text...>/` and leaves every queue file unchanged; `/inbox edit nope 1 text` answers `/unknown role: nope/` and records no call.
5. Core outcomes: an out-of-range position throws `no prompt at position 3 for feature (2 in the inbox) — valid: 1-2`; a dangling-symlink queue file answers `prompt 2 is no longer in the inbox — feature already took it` and removes nothing; an over-cap replacement throws the CLI's length sentence and leaves the file unchanged.
6. Surface text: `/help` shows `/inbox [cancel <role> <n> | top <role> <n> | bottom <role> <n> | edit <role> <n> <text...>] — list the prompts queued for every role, or cancel one, or move one to the front or back, or edit one's text in place`, and docs/paseo.md's `/inbox` row carries the same shape and description.

**Anchors verified at main 920fde0a8.** `inboxHandler` and the `cancelInboxAt`/`topInboxAt`/`bottomInboxAt` helpers in src/acp/acp-inbox-commands.ts; `inboxGoneLine`, `resolveRoleWord`, `positionFromWord` in src/acp/acp-command-shared.ts; the `TeamControlDeps` inbox members and `defaultTeamControlDeps` wiring plus the `inbox` COMMANDS row in src/acp/acp-commands.ts; `editRolePrompt` and `EditOutcome` in src/inbox/inbox-edit.ts; `promptPreview` in src/inbox/inbox.ts; `roleLabel` in src/roles/role-labels.ts; `queuedFiles`/`enqueueRolePrompt`/`roleInboxDir` in src/inbox/inbox.ts and src/paths.ts; the `/inbox` row in docs/paseo.md; test/acp-commands.test.ts's `fakeDeps`, `queueRoot`, inbox pins, `/help` pin and refusal tests; test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal; docs/invariants.md's INV-AH entries bind the file-addressed queue guards and the CLI's edit core, which this entry calls unchanged — no invariant edit.

**Tests.** Every expected value comes from a seeded queue file or CLI contract wording (`edited: <preview>`, the gone sentence, `queuedFileAtPosition`'s miss sentence, the widened usage sentence) — never from calling the handler to compute it. One plausible bug per side the pins must catch: calling `cancelInboxAt` or editing by the wrong role fails criterion 1; dropping body lines fails criterion 2; stripping the deferral marker fails criterion 3; resolving the role before refusing an empty replacement fails criterion 4; returning `edited` on a `gone` outcome fails criterion 5; leaving the inbox COMMANDS row or docs row unwidened fails criterion 6.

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
