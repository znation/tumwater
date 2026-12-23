# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the ACP `/inbox` the `cancel <role> <n>` retraction form — the command that lists every role's queued prompts learns to retract one of them: `/inbox cancel feature 2` removes the second prompt queued for feature — the per-role numbering the `/inbox` sections already print — over the CLI's own role-scoped `prompt --cancel <n> --role <id>` core, so a Paseo agent that queued a prompt (`/prompt`) and read the queue (`/inbox`) can retract a stale or wrong instruction without leaving the session, where today the only retraction surfaces are the CLI and the dashboard's Inbox tab — the merged `/inbox` entry deferred the position verbs as "a later entry if the gap proves real", and the gap is real: the ACP surface already carries the team's other writes (`/answer`, `/stop`, `/pause`, `/wake`, `/abort`) and `/prompt` can enqueue, but retraction has no ACP form, so a director agent or the operator's phone-side agent steering the team falls back to a shell the surface exists to avoid (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `/plan`/`/bug --list` and `/questions --show` entries but takes different lines of each — the inbox COMMANDS row, `inboxHandler` and the `TeamControlDeps` member — so the three merge in either order and a later merger rebases on the earlier's insertion lines; re-read the COMMANDS table, the /help pin and the docs/paseo.md command table at implementation time because main moves)

**Goal.** A session over ACP can enqueue (`/prompt <role> <text>`) and list (`/inbox`) the team's prompt queue, but nothing retracts a queued prompt: `tumwater prompt --cancel <n> --role <id>` and the dashboard's Inbox tab are the only retraction surfaces, and a Paseo agent that reads the `/inbox` list, sees a stale or wrong prompt, and wants it gone must leave the session. Add `/inbox cancel <role> <n>`: the role-scoped retraction over the CLI's own core, addressed by the per-role numbering the listing shows.

Role-scoped, not list-wide: `/inbox`'s sections each number from 1, so a list-wide position 1 is held by every role with a queued prompt — the CLI's list-wide resolution answers ambiguity there ("position N is in more than one role's inbox … — name one with --role <id>"), a form with no ACP escape hatch. The role word plus the per-role position is the addressing the listing actually shows, and exactly what `prompt --cancel <n> --role <id>` takes.

**Approach.**
- **src/acp/acp-commands.ts**:
  - The COMMANDS `inbox` row widens: inputHint "" → `[cancel <role> <n>]`, description "list the prompts queued for every role" → "list the prompts queued for every role, or cancel one". The picker and `/help` derive from the table, so both carry the new shape without further edits; the name is unchanged, so the offered-names pin does not move.
  - A required `TeamControlDeps` member `cancelInboxAt: (root: string, role: string, position: number) => string`, documented as the CLI's role-scoped `prompt --cancel <n> --role <id>` without `--expect-id`: it answers the outcome prose and throws the CLI's own sentences. `defaultTeamControlDeps()` wires it to a module-private helper calling `cancelRolePrompt(root, role, position)` (src/inbox/inbox-cancel.ts — already exported; the module itself is unchanged) and mapping the `CancelOutcome`: `{status:"cancelled", text}` answers `cancelled: <promptPreview(text)>` — the CLI's scoped prose line, `sayPromptOutcome` with labelRole false, the preview via `promptPreview` (src/inbox/inbox.ts, already exported); `{status:"gone"}` answers `prompt <n> is no longer in the inbox — <roleLabel(role)> already took it` — `sayPromptGone`'s sentence verbatim (`roleLabel`, src/roles/role-labels.ts, already exported). No `moved` mapping: `moved` arises only under an `--expect-id` guard, which this surface does not carry (see the race note). The helper stays unexported — no user outside src/acp/acp-commands.ts.
  - `inboxHandler` gains the branch, parsed like `answerHandler`: empty rest → `deps.listInbox(ctx.root)` verbatim (today's reply, unchanged); a rest of exactly `cancel <role> <n>` — shape checked first: anything else (no `cancel` word, a missing role or position, a position that is not a positive integer) answers the usage Error `/inbox cancel takes a role and a prompt number: /inbox cancel <role> <n>`; then the role resolves through the existing `resolveRoleWord` (the CLI's unknown-role wording — the same resolution `/prompt`, `/wake` and `/abort` make); then `deps.cancelInboxAt(ctx.root, role, position)` is the reply. A throw from the core propagates as the session's error wording — an out-of-range position answers `queuedFileAtPosition`'s own sentence `no prompt at position <n> for <role> (<k> in the inbox) — valid: 1-<k>`, the sentence the CLI's scoped cancel fails with.
- **docs/paseo.md** — the `/inbox` command-table row follows the description: `| `/inbox` | list the prompts queued for every role, or cancel one |`.
- **Tests**:
  - test/acp-commands.test.ts — the fakeDeps literal (the `listInbox` member's home) gains `cancelInboxAt`, recording its call; handler pins: empty rest still answers the list prose verbatim (the existing pin, unedited); `/inbox cancel feature 2` calls the member with ("feature", 2) and answers its string; the usage refusals — `/inbox cancel`, `/inbox cancel feature`, `/inbox cancel feature x`, `/inbox cancel feature 0`, `/inbox bogus` — each answer the usage Error and record no cancel call; an unknown role answers `resolveRoleWord`'s wording; the `/help` pin's regex `/\/inbox — list the prompts queued for every role/` updates to the new description; the offered-names deepEqual stays unedited (names only). A default-deps wiring pin, the `/inbox` entry's seam shape: a fixture repo (tmpdir via test/fixtures/repo-fixtures.ts) with two prompts queued for one role, the handler path through `defaultTeamControlDeps()` cancels the second — the reply `cancelled: <preview of the second prompt's text>`, one queue file left, the first untouched — plus a gone pin on the same fixture: the first prompt's queue file replaced by a dangling symlink (the fixture test/prompt-commands.test.ts's edit-gone pins use — `listQueueFiles` does not stat, so the symlink holds the position while the take's read sees ENOENT) answers `prompt 1 is no longer in the inbox — <the role's label> already took it` with nothing removed.
  - test/acp-backlog-commands.test.ts — the file's full `TeamControlDeps` literal gains the member; its existing pins pass unchanged.

**Race and scope policy.** The form carries no seen-identity guard, mirroring the CLI's own default `prompt --cancel <n> --role <id>` without `--expect-id`: the prompt's id is plumbing the list strips by design (the merged guard entry's contract — the prose row is the only shape an ACP agent sees, and the `/inbox` reply stays byte-identical to the CLI's list prose), so an ACP agent has no id to present. The reply names what it removed — the preview — so a shifted-target retraction is visible at once and re-queueable via `/prompt`; the gone outcome covers the concurrent-dequeue race (a run consuming the prompt between the read and the cancel) under the CLI's own `takeQueuedFile` policy. An id-carrying read form for ACP — the surface change a guard would ride on — is a separate entry, not this one. The other position verbs (`--top`/`--bottom`/`--edit`, with their guards) stay deferred: cancel is the retraction the steering loop closes, and each further verb is its own entry if its gap proves real.

**Files touched.** src/acp/acp-commands.ts (COMMANDS row, `TeamControlDeps.cancelInboxAt`, `defaultTeamControlDeps` wiring and the private outcome-mapping helper, the `inboxHandler` branch), docs/paseo.md (the command-table row), test/acp-commands.test.ts (fakeDeps member, handler pins, the `/help` regex, the default-deps wiring pins), test/acp-backlog-commands.test.ts (the deps literal's new member).

**Acceptance criteria.**
1. An initialized ACP session over a fixture queue holding two prompts for `feature` and one for `director`: `/inbox cancel feature 2` removes the second feature prompt's queue file — one feature queue file remains, holding the first prompt's text — and the reply is `cancelled: <one-line preview of the removed prompt's text>`; the same queue state through `tumwater prompt --cancel 2 --role feature` prints the same line (the one-core contract — the pin asserts the reply text, written out by hand from the fixture's own prompt text).
2. A position past that role's queue answers the CLI's own miss sentence verbatim — `no prompt at position 3 for feature (2 in the inbox) — valid: 1-2` for a two-prompt feature queue — with every queue file unchanged.
3. A prompt whose queue file vanished before the take (the dangling-symlink fixture) answers `prompt 1 is no longer in the inbox — <the role's label> already took it` and removes nothing else — the gone outcome, `sayPromptGone`'s sentence verbatim.
4. The usage refusals — `/inbox cancel`, `/inbox cancel <role>`, `/inbox cancel <role> x`, `/inbox cancel <role> 0`, `/inbox <anything else>` — each answer `/inbox cancel takes a role and a prompt number: /inbox cancel <role> <n>` and change no file; an unknown role word answers the CLI's unknown-role wording, removing nothing.
5. Empty-rest `/inbox` still answers the rendered whole-team queue byte-identically (the existing pins in test/acp-commands.test.ts pass unedited), and the cancel path commits nothing and wakes no role (no `commitOperatorEdit` or `fileBacklogEntry` in the fake's call record).
6. The command table advertises the form: `/help`'s listing and the `availableCommands` update's inputHint show `[cancel <role> <n>]` for `/inbox`, and docs/paseo.md's table carries the new row; test/docs-paseo.test.ts's coverage pin stays green without an edit to that test.
7. The change compiles and the touched tests pass: `node scripts/tsc.mjs` clean, then the project's check over test/acp-commands.test.ts, test/acp-backlog-commands.test.ts and test/docs-paseo.test.ts green.

### Give the ACP `/plan` and `/bug` the `--show <n>` viewing mode — the two filing commands that learned to show the queue now learn to show one entry in full: `/plan --show <n>` and `/bug --show <n>` answer with the nth active entry rendered by the CLI's own `--show` renderer — the stamp-stripped heading, a blank line, the whole body — so a Paseo agent steering the backlog can read what an entry actually says instead of deciding from the title the list carries (planned 2026-12-23 by the plan role; standalone — no sibling series; read-only — the `--json` form, `--show <n> --done` finished viewing and the cancel/retire/position verbs stay on the CLI and dashboard; shares src/acp/acp-commands.ts, docs/paseo.md and the ACP test files with the in-flight /questions --show entry but takes different lines of each — fileBacklogHandler and the plan/bug COMMANDS rows against questionsHandler and the questions row — so the two merge in either order and the second merger rebases on the first's insertion lines; touches src/cli/cli-backlog-view.ts src/acp/acp-commands.ts docs/paseo.md test/backlog-write-list.test.ts test/acp-backlog-commands.test.ts test/acp-commands.test.ts; re-read the COMMANDS table, the TeamControlDeps interface and the docs/paseo.md command table at implementation time because main moves)

**Goal.** An ACP session can file (`/plan <title> + body lines`) and list the queue (`/plan --list`, merged), but the list carries only each entry's title with its hold and claim marks — the body never reaches the agent, so a steering decision reads blind or by leaving ACP for the file. The CLI closes exactly this gap with `tumwater plan --show <n>` and `tumwater bug --show <n>`, which print one entry in full. Give both ACP commands the same viewing mode: `/plan --show <n>` answers with the nth active entry rendered by the CLI's own show renderer — the stamp-stripped heading text, a blank line, the whole body with its indentation kept — the same lines `tumwater plan --show <n>` prints for the same repo state, at the position `/plan --list` numbers and the CLI's `--show`/`--edit`/`--cancel` consume.

**Approach.** The read and the renderer are both already exported and shared — the change adds one seam helper, one deps member and one handler branch:

- **The contract already exists.** `showEntry` (src/backlog/backlog-write.ts, exported) is the CLI's `--show` read — the stamp-stripped title and the body with its indentation kept, read from the raw lines, not the trimmed `BacklogEntry.body` — and `renderShownEntry` (src/cli/cli-backlog-view.ts, exported) is the CLI's show prose: `body === "" ? title : `${title}\n\n${body}``. The CLI's `showAndAnnounce` answers `renderShownEntry(showEntry(...))`; the ACP reply answers the same pair.
- **src/cli/cli-backlog-view.ts** gains one exported seam beside `renderShownEntry` — `renderShownBacklogText(root, command, n)`: it pre-checks the position with the non-exiting `findEntry` (exported, src/backlog/backlog-write.ts — `undefined` past the active list) over `readTextIfExists` (exported, src/files/files.ts) of the command's file, because `showEntry`'s `locateEntry` answers an out-of-range position through terminal.ts's `fail()`, which exits — a session process must never reach it; a found position answers `renderShownEntry(showEntry(root, command, n))`, the CLI's own lines; a past-the-end position answers `No <sectionNoun> at position <n> — /<command> --list lists the numbers.` (`sectionNoun`, already imported there, gives "planned feature" / "open bug"). One renderer, so the ACP reply cannot drift from the CLI's `--show` on numbering, stamps or indentation.
- **TeamControlDeps** gains one required member `showBacklog: (root: string, kind: "bug" | "plan", n: number) => string`, wired to `renderShownBacklogText` in `defaultTeamControlDeps` beside `listBacklog` — the `--list` entry's shape. The two full deps literals update in the same change: test/acp-commands.test.ts's `fakeDeps` and test/acp-backlog-commands.test.ts's `fakeDeps` (the latter gains a `show` fixture field, the calls entry reading `showBacklog:<root>:<kind>:<n>`); test/docs-cli-acp.test.ts and test/docs-paseo.test.ts stub deps with `as unknown as TeamControlDeps` and stay unedited.
- **src/acp/acp-commands.ts** — `fileBacklogHandler` branches on `--show` beside its `--list` branch: rest of exactly `--show <n>` (n a positive integer, the `answerHandler` parse shape) answers `deps.showBacklog(ctx.root, kind, n)`; any other rest after `--show` — missing number, non-integer, 0 or negative, a trailing word, a second `--show` — refuses with a usage `Error` in the `--list` branch's shape, `` `${kind} --show takes a position: /${kind} --show <n>` ``, recording nothing. The filing path is untouched: any rest that is not `--list` or `--show` files as today, so the `--anything-else` pin stays green.
- The COMMANDS rows' `inputHint` goes `[--list] | <title> + body lines` → `[--list | --show <n>] | <title> + body lines` and each `description` gains `, or --show one in full` (plan: `file a plan under PLANS.md ## Planned, or --list the queue, or --show one in full`; bug parallel). No test pins these texts — the row appears in the source row and docs/paseo.md only (grep), test/acp-commands.test.ts's `/help` pin regexes the `/stop` and `/inbox` rows and its offered-names pin names only — both stay green without edits.
- **docs/paseo.md** — the `/plan` and `/bug` rows follow the rows, in the table's escaped-pipe shape.
- **test/backlog-write-list.test.ts** — seam tests beside the `renderActiveListText` block pin `renderShownBacklogText` against a fixture: the CLI's `--show` lines (heading, blank line, body), the empty-body title-alone branch, and the not-found sentence for a past-the-end position and for an empty or missing section; the block's comment calls `renderActiveListText` "the one export the ACP handler answers through" — the wording widens in the same change to name both seams. The new export's users outside its own file are acp-commands.ts (src) and these tests, so the exports filter stays green.

**Files touched.** src/cli/cli-backlog-view.ts (the `renderShownBacklogText` seam), src/acp/acp-commands.ts (the `TeamControlDeps` member, its wiring, the `fileBacklogHandler` `--show` branch, the plan/bug COMMANDS rows), docs/paseo.md (the two rows), test/backlog-write-list.test.ts (the seam pins and the widened comment), test/acp-backlog-commands.test.ts (the `fakeDeps` `show` field and the `--show` pins), test/acp-commands.test.ts (the `fakeDeps` literal).

**Acceptance criteria.**

1. An initialized session's `availableCommands` update names `/plan` and `/bug` with inputHint `[--list | --show <n>] | <title> + body lines` and the description `file a plan under PLANS.md ## Planned, or --list the queue, or --show one in full` (bug parallel), and `/help`'s listing carries them with that description; the offered-names pin and test/docs-paseo.test.ts's coverage pin pass unedited (no command name changes).
2. Given a fixture holding two planned entries, `/plan --show 2`'s reply is the second entry in full — its stamp-stripped heading text, a blank line, then its whole body with its indentation kept — the text written out by hand in the pin from the fixture's file content, and the same fixture through `tumwater plan --show 2` prints the same lines (the one-renderer contract, pinned beside the `renderActiveListText` seam tests).
3. An entry whose body is empty shows its heading alone — the renderer's empty-body branch, not a separate ACP wording.
4. `/plan --show 3` with two planned, and `/bug --show 1` with none open, both answer `No planned feature at position 3 — /plan --list lists the numbers.` and `No open bug at position 1 — /bug --list lists the numbers.` — the `sectionNoun` vocabulary, the empty-section case included; nothing is recorded, committed or woken, and the session process survives the call (no `fail()` exit).
5. A rest that is not exactly the `--show <n>` form — missing number, non-integer, 0 or negative, a trailing word, a second `--show` — refuses with the usage sentence naming `/<kind> --show <n>` and records nothing; bare `/plan --list` lists exactly as today and `/plan --anything-else` still files, their existing pins green without edits.
6. The number means the same thing on all three forms: given a fixture, the entry `/plan --show 2` shows is the entry the fixture's second numbered line in `/plan --list`'s prose carries by title, and the entry `tumwater plan --show 2` prints.
7. docs/paseo.md's `/plan` and `/bug` rows carry the new inputHint and description, matching the source rows.
8. The only `TeamControlDeps` change is the one `showBacklog` member, its default wiring and the two test literals; the CLI's plan/bug commands, the dashboard and the filing flow are untouched (grep-clean), and no new dependency joins.
9. The change compiles and the touched tests pass: `node scripts/tsc.mjs` clean, then the project's check over test/backlog-write-list.test.ts, test/acp-backlog-commands.test.ts and test/acp-commands.test.ts green.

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
