# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Correct the rolled-back-write wording the CLI and the dashboard print to what the 2026-10-24 rollback actually did — a failed operator write is restored to HEAD and discarded, yet the CLI's `warnIfUncommitted` still tells the operator to "commit it before the next fast-forward" (the file is clean at HEAD, nothing to commit, the write is gone) and the dashboard's `uncommittedTail` and its answer toast still say "NOT committed to main (uncommitted in the checkout)" (the checkout is clean), so an operator whose write is gone is sent to a step that cannot exist — the open BUGS.md entry (found by the robustness role 2026-12-23) keeps the ACP/Paseo silence and the wake question; this entry owns the wording of the two surfaces that exist today (planned 2026-12-23 by the plan role; standalone — no sibling series; wording-only — the rollback behavior itself, the ACP/Paseo surfaces, the wake question and the `--json` write acks' missing `committed` field stay with the open bug; shares no file with the open bug's ACP/Paseo step (src/acp/acp-commands.ts, src/paseo/*) or with either waiting entry, so the changes merge in any order; touches src/terminal.ts, src/ui/gui/gui-client-boot.ts, src/ui/gui/gui-client-run-act.ts and the eight pin test files; re-read the three wording sites and the pin list at implementation time because main moves)

**Goal.** `commitOperatorBacklogEdit` restores the file to HEAD whenever its commit fails — the operator's write is DISCARDED, not left uncommitted (the 2026-10-24 stuck-primary fix the open BUGS.md entry records; its rollback is pinned by test/backlog-commit.test.ts) — and the `false` return is the only signal. The two operator surfaces still describe the pre-rollback state the wording was written for:

- The CLI's `warnIfUncommitted` (src/terminal.ts, called by every backlog verb through `commitBacklogEditOnMain` in src/cli/cli-backlog.ts and by the answer path in src/cli/cli-question-commands.ts) prints `warning: <file> was written but not committed to main — commit it before the next fast-forward`: after the rollback the file is clean at HEAD, there is nothing to commit, and the write is gone.
- The dashboard's `uncommittedTail` (src/ui/gui/gui-client-boot.ts) appends `, but NOT committed to main (uncommitted in the checkout)` to the file/cancel/retire/release/top/bottom/edit toasts (src/ui/gui/gui-client-backlog.ts and src/ui/gui/gui-client-run-act.ts), and the answer toast carries an inline `(QUESTIONS.md is uncommitted in the checkout)` variant (src/ui/gui/gui-client-run-act.ts).

An operator is told the worktree is dirty when it is clean, and told to commit a file that has nothing to commit — while the write they need is gone. This entry decides the accurate sentence for a rolled-back write and applies it at all three sites, so the wording matches the behavior the rollback made.

**Approach.** One sentence family, three renderings — each names the rollback, the restored state, and the redo:
- **src/terminal.ts** — `warnIfUncommitted`'s line becomes `warning: the <file> write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it`. Its doc comment ("The write itself succeeded, so this warns instead of failing") is rewritten to the rollback semantics: the write is discarded, and this warning is the operator's only signal. The `committed` early-return stays — the warning never fires on a landed commit.
- **src/ui/gui/gui-client-boot.ts** — `uncommittedTail`'s return becomes `, but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it`. The comment above it ("…written to the file but the worktree was left dirty") is updated to the rollback wording. The function's shape (the `d.committed === false` check, the empty-string success arm) is unchanged, so the extraction rig in test/gui-client-backlog-controls.test.ts keeps working without an edit.
- **src/ui/gui/gui-client-run-act.ts** — the answer branch's inline tail becomes `, but the write was rolled back — the commit failed and QUESTIONS.md is back at its committed state; the answer is gone, redo it`, keeping the file name the boot comment says the inline form exists for.
- No behavior change anywhere: the guards, the rollback, the wake and the commit path are untouched — the strings are the whole change.
- **Out of scope, recorded for the open bug:** the ACP/Paseo silence (`/answer`, `/plan`, `/bug`, `paseo control answer` and the two file tools reply plain success on `committed: false`), the wake-for-a-reverted-write question, and the `--json` write acks, whose documented shape (`{ file, title, stamp }`) carries no `committed` field — a script reading the ack sees success. The bug lane owns all three.

**Files touched.** src/terminal.ts (`warnIfUncommitted`'s line and doc comment), src/ui/gui/gui-client-boot.ts (`uncommittedTail` and its comment), src/ui/gui/gui-client-run-act.ts (the answer toast's inline tail), and the eight pin files: test/backlog-commit.test.ts (the stderr regex), test/docs-cli-steer-backlog-list.test.ts (the regex and its now-false title "off the base branch the filing is written but not committed to main" — docs/invariants.md cites test/backlog-commit.test.ts by file path and names no test title in its Pinned-by list, so retitling is safe; suggest "off the base branch the filing is rolled back to its committed state"; keep verbatim any title the invariants gate quotes), test/gui-client-boot.test.ts (the stand-in tail literal and its assertion), test/gui-client-entry-actions-payload.test.ts (the `TAIL` constant), test/gui-client-backlog-file-payload.test.ts (two `Filed:` toast literals), test/gui-client-backlog-edit-payload.test.ts (two `Edited` toast literals), test/gui-client-question-answer-payload.test.ts (the `UNCOMMITTED_TAIL` constant), test/gui-client-entry-cancel-retire-payload.test.ts (the six toast literals across the cancel/retire/release arms).

**Acceptance criteria.**
1. In a repo off its base branch (the arm test/backlog-commit.test.ts already seeds), `tumwater bug "<title>"` leaves the file clean at HEAD (the rollback, unchanged) and stderr carries `warning: the BUGS.md write was rolled back — the commit failed and the file is back at its committed state; the write is gone, redo it` — the string written out by hand here, never "not committed" nor "commit it".
2. The same repo state through the answer path (`tumwater questions answer <n> "<text>"`) carries the same sentence naming QUESTIONS.md.
3. A dashboard toast fired with `{ committed: false }` ends with the `uncommittedTail` sentence — the file-payload pin reads `Filed: add z, but the write was rolled back — the commit failed and the file is back at its committed state; it is gone, redo it` — and the answer toast's tail names QUESTIONS.md and the gone answer; a `{ committed: true }` fire ends with no tail (the existing success-path pins pass unedited).
4. Every pin in the files-touched list asserts the new sentence — hand-written from this entry, not copied from the code's output — and test/gui-client-backlog-controls.test.ts passes unedited (it extracts the function's text, whose signature does not move).
5. The success paths are unchanged: a landed commit prints no warning on stderr and paints no tail on any toast.
6. The change compiles and the touched tests pass: `node scripts/tsc.mjs` clean (TS 7, unpiped), then the project's check over the nine test files green; any comment line added to src stays within 100 code points (the comment-width gate).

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
