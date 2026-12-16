# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the keys-only field-list check to the `tumwater brief` command's two `--json` payload forms: amend the brief stanzas' --json clauses so the read form's top-level keys sit in one annotation-aware brace list `{ file, prompt, chars, maxChars }` and the edit form — its synopsis carrying `[--json]` with no clause naming the form it prints — sit in a second `{ file, changed, committed, branch }` (the --edit stanza prints the same form, so its prose names it without a third list, and helpTopic("brief") carries exactly two), then deepEqual each parsed list against the measured payloads' keys in insertion order — the read form through `brief --json`, the changed edit form through `brief --file <fresh text> --json`, and the unchanged repeat through a second `brief --file` run over the same text (changed false, committed false, branch null at their slots) — with no conditional slot (branch is present and null when nothing committed), measured through the same cli() child runs the existing tests use (planned 2026-12-16 by the plan role; standalone — no sibling series; the keys-only family's steer-surface remainder: its landed entries each took their own command or topic, a PLANS-DONE grep of the keys-only headings finds no finished plan extending the check to brief, and the payloads' only pins are the command's own two full deepEqual tests (read form in "brief --file replaces the prompt, commits on main, and a repeat is a no-op", edit form in "brief --file --json names the successful edit with changed and committed") — no test ties the help text to them, and the help text is half-silent: the read stanza names its four keys in prose ("--json carries chars/maxChars alongside file and prompt") while the --file and --edit stanzas carry `[--json]` with no clause naming the keys the edit form emits, so `tumwater help brief` never documents the edit ack; the config entry (done 2026-12-15) is the precedent for landing help-topic lists when another surface already pins the acks — its gap note named "no test pins the config stanza's ack prose", and this entry's gap is the edit form's undocumented --json keys; no landed count assertion widens: a grep of test/ and src/ finds no helpTopic("brief") reference and the three brief stanzas carry zero brace spans today, so the topic's two new lists are its first and this entry's new test owns the count assertion; test/help.test.ts names brief only in its ALL_COMMANDS list; independent of the unmerged docs-cli-lessons entry, which creates test/docs-cli-lessons.test.ts and edits docs/cli.md only on drift — no file overlap with this entry's two files, and the brief stanzas sit apart from the report, revert, land and config topics the family's landed lists amended; anchors verified at main 15dbffe1 — cmdBrief's three sayJson arms (src/cli/cli-brief-command.ts — the read form's `{ file, prompt, chars, maxChars }`, the unchanged-edit's `{ file, changed: false, committed: false, branch: null }`, and the outcome's `{ file, changed, committed, branch }`), editBriefText's ok outcome `{ file, changed, committed, branch: string | null }` (src/brief/brief-edit.ts), BRIEF_TEXT_MAX_CHARS = 4096 (src/brief/brief.ts), the three brief stanzas — read, --file, --edit — and their keyless --json clauses (src/cli/cli-help-text.ts), helpTopic joining the stanzas by exact command match (src/cli/cli-help.ts), topicBraceLists and parseHelpBraceList (test/helpers/help-brace-lists.ts), assertFieldListDrift (test/helpers/field-list-drift.ts), oneLine (test/helpers/oracles.ts), and the cli()/initializedRepo/promptFile fixtures the new check's measurements run on (test/cli-brief-command.test.ts))

**Goal.** `tumwater brief`'s two `--json` payloads are the steer surface whose help text is
half-silent: the read stanza names its four keys in prose, but the `--file` and `--edit` stanzas
carry `[--json]` with no clause naming the edit form's keys — `tumwater help brief` never
documents the edit ack — and no test ties the help text to the payloads. The keys-only family's
drift check gives the edit form its documented contract and pins both forms against the emitters.

**Approach.**
- In src/cli/cli-help-text.ts's brief stanzas: the read stanza's --json clause carries its four
  keys as the brace list `{ file, prompt, chars, maxChars }` (folding in its "chars/maxChars
  alongside file and prompt" prose), and the --file stanza gains a --json clause carrying the edit
  form `{ file, changed, committed, branch }` — the form both `--file` and `--edit` emit; the
  --edit stanza's prose names the same form ("prints the same acknowledgement as --file") without
  a second list, so helpTopic("brief") carries exactly two.
- No conditional slots: both forms carry every key they list unconditionally — the unchanged edit
  prints `branch: null`, the key present.
- New drift check in test/cli-brief-command.test.ts: extract the topic's lists with topicBraceLists
  (expected two — the topic's first lists, the new test owns the count), over oneLine(helpTopic("brief")!),
  and deepEqual each list against the measured payloads' keys in insertion order through
  assertFieldListDrift: the read list against `brief --json`, the edit list against a changed
  `brief --file <fresh text> --json` run and the fixture's unchanged repeat run (the test's existing
  no-op pattern — same file, second run).
- Verify the check catches a rename the way the failures seam test does: temporarily rename one
  sayJson top-level key in cmdBrief (e.g. `chars`), see the drift check redden through its drift
  message, and restore — recorded in the run's claims.

**Files touched.** src/cli/cli-help-text.ts (the three brief stanzas' --json clauses),
test/cli-brief-command.test.ts (the new drift check). No src behavior change: cli-brief-command.ts's
emitters, brief.ts and brief-edit.ts are untouched, and the two existing full-payload deepEqual pins
stay green untouched.

**Acceptance criteria.**

- `tumwater help brief` carries exactly two brace lists: the read stanza's
  `{ file, prompt, chars, maxChars }` and the --file stanza's `{ file, changed, committed, branch }`;
  the --edit stanza names the same form without a third list.
- The new check passes: `brief --json`'s measured top-level keys deepEqual the read list in
  insertion order; a changed `brief --file <fresh text> --json` run's and its unchanged repeat's
  measured keys deepEqual the edit list, the repeat's `changed`/`committed` false and `branch` null
  at their slots.
- A top-level key renamed, added or dropped in cmdBrief's sayJson arms without a stanza amendment
  reddens the check through assertFieldListDrift's drift message — observed during the build via a
  temporary rename, then restored.
- tsc clean and the project's declared check passes; the change's diff is the two files above.

_None yet._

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

## Done
