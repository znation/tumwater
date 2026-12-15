# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Repair the stale references to the removed `tumwater queue` command: the Pending view's two file comments and two test comments still name `tumwater queue --role` as a command a reader can run, and plans/terminology.md's glossary table still defines "merge queue" by the command — the command went with Subtract part 3d/7 (912dd8441, done 2026-11-08) and its reviewer fix (c4b8bd13c) repaired the docs, glossary and invariants references but not these — rewrite the six sites to drop the comparison or name the command as removed, keeping the information each carried (planned 2026-12-15 by the plan role; independent — the entry takes src/ui/gui/gui-client-pending.ts, src/ui/gui/gui-client-pending-table.ts, test/gui-client-pending.test.ts, test/doctor-backlog.test.ts and plans/terminology.md's glossary row, and ## Planned's other entries take none of those files: the config keys-only check takes src/cli/cli-help-text.ts and test/cli-config-commands.test.ts only, and the stray-placeholder scan takes PLANS.md's placeholder line, src/stage/stage-backlog-checks.ts, test/stray-placeholders.test.ts, test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md's INV-DB1 parenthetical — and the unmerged changes around them name none of the five files this entry takes: feature 5555b83's retirement flag concerns the archived live-archive-duplicates copy and 396f023's stray-placeholder entry is the one named above; a PLANS-DONE grep for "stale reference", "stale comment" and "tumwater queue" finds no finished plan repairing these sites — the closest precedent is the done docs-backends image-input pin (2026-12-08), which repaired four stale comments naming the dead images alert beside its pins, and the queue removal's reviewer fix c4b8bd13c names docs/how-it-works.md, docs/glossary.md and docs/invariants.md only — anchors verified at main abbf3f51a — the six sites: the Merge queue card sentence in src/ui/gui/gui-client-pending.ts's file doc comment ("(the `tumwater queue --role` twin the command left behind)"), the pendingQueueHtml comment in src/ui/gui/gui-client-pending-table.ts ("a read display only, since tumwater queue's cancel/top controls left" and "(the tumwater queue --role twin)"), the card test's comment in test/gui-client-pending.test.ts ("painted in execution order like `tumwater queue`"), the checkStaleQueuedMerges comment in test/doctor-backlog.test.ts ("the header badge counts it and `tumwater queue` ages it"), and the "merge queue" row of plans/terminology.md's glossary table ("Commits waiting to merge, in order (`tumwater queue`)", while the generated docs/glossary.md row already carries no parenthetical))

**Goal.** `tumwater queue` listed the merge queue and steered it (`--cancel`, `--top`); Subtract part 3d/7 removed the command (done 2026-11-08, 912dd8441), and the merge queue lives on as the dashboard Pending view's Merge queue card, `tumwater-team status`'s queue lines and `tumwater status`'s badge — `tumwater help` and docs/cli.md name no queue command. The removal's reviewer fix (c4b8bd13c) repaired the stale references it found in docs/how-it-works.md, docs/glossary.md and docs/invariants.md, but six sites still name the command as one that exists: the Pending view's file doc comment calls the Merge queue card's Role picker "the `tumwater queue --role` twin the command left behind", the card builder's comment repeats "the tumwater queue --role twin" and says the card is "a read display only, since tumwater queue's cancel/top controls left", the card test's comment paints the card "in execution order like `tumwater queue`", the doctor's stale-queue check comment says "the header badge counts it and `tumwater queue` ages it", and plans/terminology.md's glossary table — the source docs/glossary.md is generated from — still defines "merge queue" by the command while the generated docs/glossary.md row already carries no parenthetical. A reader or role following any of these greps for a command that is not there.

**Approach.** Comment-and-doc-text repairs, one per site, keeping the information each carried. (1) src/ui/gui/gui-client-pending.ts's file doc comment (the Merge queue card sentence): rewrite the "(the `tumwater queue --role` twin the command left behind)" parenthetical to name the command as removed, or drop it — the Role picker's behavior description ("keeps only the chosen role's waiting merges under their whole-queue positions") stays. (2) src/ui/gui/gui-client-pending-table.ts's pendingQueueHtml comment ("a read display only, since tumwater queue's cancel/top controls left"): mark the command as removed — "since the removed `tumwater queue` command's cancel/top controls left" or equivalent. (3) The same file's Role picker sentence ("(the tumwater queue --role twin)"): the treatment (1) gives. (4) test/gui-client-pending.test.ts's Merge queue card comment ("painted in execution order like `tumwater queue`"): drop the comparison — the sentence keeps "painted in execution order … from a pure function of the payload and a fixed `now` so the ages are pinned". (5) test/doctor-backlog.test.ts's checkStaleQueuedMerges comment ("the header badge counts it and `tumwater queue` ages it, but nothing calls it out"): drop the stale clause or name a current aging surface — the dashboard's Merge queue card ages each queued merge and `tumwater-team status`'s queue lines name each wait — keeping "but nothing calls it out" as the check's rationale. (6) plans/terminology.md's "merge queue" glossary row: drop the "(`tumwater queue`)" parenthetical so the meaning cell reads "Commits waiting to merge, in order", matching docs/glossary.md's row; the Term and Replaces columns stay. Sites that stay, and why: src/events/events.ts's `merge_cancelled`/`merge_topped` comments name "the departed `tumwater queue --cancel`/`--top`" (past tense — the events' provenance), src/merge/merge-slot.ts's "after the `tumwater queue` command left" (past tense), src/roles/role-catalog.ts's "tumwater queues it as one director prompt" (the verb, not the command), and plans/subtract.md's split table (the historical record of the series that removed the command). The two pending-table comments sit inside GUI_CLIENT_PENDING_TABLE_JS's `// pending-table:start` … `pending-table:end` region — comment text only; the markers and the extracted JS stay intact, so test/gui-client-pending.test.ts's clientScope regions keep resolving. No scan joins this change: the retired-names scan reads identifiers only ("string literals and comments are never scanned" — test/retired-names.test.ts's own header) and the vocabulary scan owns user-visible literals, so neither sees a comment naming a removed command; six sites is one cluster the removal wave missed, not a recurring theme a registry-driven scan would justify.

**Files touched.** src/ui/gui/gui-client-pending.ts (the file doc comment), src/ui/gui/gui-client-pending-table.ts (two comments inside the pending-table region), test/gui-client-pending.test.ts (one comment), test/doctor-backlog.test.ts (one comment), plans/terminology.md (the glossary row's meaning cell). Comment and doc text only: no code line changes, no behavior change, no new test, no docs/cli.md or docs/invariants.md edit (no guarantee changes), no affected-tests registration.

**Acceptance criteria.**

- `grep -rn "tumwater queue" src/ test/ plans/ docs/` returns only the kept sites — src/events/events.ts's two "departed" comments, src/merge/merge-slot.ts's past-tense mention, src/roles/role-catalog.ts's verb usage and plans/subtract.md's split-table row — and prints nothing under docs/: no mention presents the command as one that exists today.
- `node dist/test/test-runner.js gui-client-pending doctor-backlog` is green with the two test files' comment lines the only edits, and the Merge queue card's builders' code is untouched.
- plans/terminology.md's "merge queue" row's meaning cell reads "Commits waiting to merge, in order" with the command gone from it, docs/glossary.md is unchanged, and test/vocabulary.test.ts and test/retired-names.test.ts stay green over the file.
- test/comment-width.test.ts passes: every rewritten comment line stays within 100 columns, including the two inside the String.raw region.
- The build's typecheck passes and no file outside the five named changes differs.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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

## Done
