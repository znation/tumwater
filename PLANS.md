# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Sync plans/terminology.md's Glossary table to the shipped docs/glossary.md Terms table row-for-row and pin the two together, so the design doc's table stops carrying drifted definitions — it still defines `approved` by the approved-wait wording the 2026-11-08 gate-verdict redefinition retired from the glossary (reviewer fix 10ffb8c0b), defines `update` by the pre-cooldown "restarted onto when idle" behavior, drops the glossary's `feature #2` example clause from `instance` and phrases `you` differently, and lacks the glossary's `your agent` row — while the section's prose still claims "`docs/glossary.md` is generated from this table" although no generator exists, and the State and git table's merging.json row still names the `"approved"` status `MergeChangeStatus` no longer carries — adopt the shipped Terms table's cells into the design doc's data rows (trailing-period style included, `your agent` appended last, each table's own column header kept), rewrite the claim sentence to name the pin that keeps the two in step, correct the merging.json row's New cell to `"merging" | "done"`, and add a repo-wide policy scan that fails when either table's data rows drift from the other's — term count, order, meaning cell and older-names cell equal row for row — joining POLICY_SCANS in test/affected-tests.ts, the scans list in test/affected-tests.test.ts and INV-DB1's scan parenthetical in docs/invariants.md (planned 2026-12-15 by the plan role; independent — ## Planned holds no other entry: the config keys-only check and the stale-reference repair both merged 2026-12-15 (1bd91b178, 1405fcf72) and the merge queue was empty at planning, so no waiting change takes any file this entry takes — plans/terminology.md, the new test/glossary-table-sync.test.ts, test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md; a PLANS-DONE grep for "table sync", "terms table" and "generated from this table" finds no finished plan syncing the two tables or pinning them together — the closest done work is the queue-row repair (1405fcf72), which repaired the one row the queue removal had left stale, and the glossary pins docs-glossary-older-names and docs-glossary-status-words, which tie the Older-names and Status-words sections to code but never read the Terms table or the design doc — anchors verified at main 376822ddc)

**Goal.** plans/terminology.md's Glossary section says "`docs/glossary.md` is generated from this table, with each term's one-line meaning" — but no generator exists, and the two tables have drifted: `approved` still carries the "waiting for its turn to merge" wording the 2026-11-08 redefinition of approved to a gate verdict retired from the glossary (the reviewer fix 10ffb8c0b rewrote the glossary row; the design doc's row never moved), `update` still predates the restart cooldown, `instance` lacks the glossary's example clause, `you` differs in phrasing, and the glossary's `your agent` row has no counterpart. The State and git table's merging.json row still names `"approved"` as a current status while `MergeChangeStatus` in src/merge/merge-slot.ts is `"merging" | "done"` and the migration regression test rejects a persisted `"approved"` record. Nothing compares the two tables, so the next glossary edit re-drifts the design doc silently — the 2026-11-08 drift happened exactly that way. After this entry the design doc's table matches the shipped Terms table row for row, its prose names the scan that keeps them in step, its merging.json row matches the code, and a repo-wide scan reddens the budgeted gate when either table drifts.

**Approach.** Three parts. (1) Sync the table: rewrite the data rows of plans/terminology.md's Glossary table to docs/glossary.md's Terms table's data cells exactly — every meaning cell adopts the glossary's cell including its trailing period (the four rows that already end in a period inside a closing parenthetical — role, instance, run, merge — stay equal under the same rule), and the `your agent` row is appended last with the glossary's cells. The design doc's `Replaces` column header and the glossary's `Older names` header keep their own names; the scan compares data rows only, never header or delimiter rows. The merge queue row already matches (1405fcf72 repaired it) and stays untouched. Rewrite the section's claim sentence: the shipped `docs/glossary.md` Terms table is the user-facing surface this table mirrors, kept row-for-row in step by the new scan — the "generated from" claim goes, because no generator exists. Correct the State and git table's merging.json row's New cell to read `"merging" \| "done"` (keeping the cell's pipe escapes), matching `MergeChangeStatus`; the row's Old cell stays. (2) Add test/glossary-table-sync.test.ts as a repo-wide policy scan in the stray-placeholders shape: a pure comparator over two tables' rows — same term count, same order, and every meaning and older-names cell byte-equal (no normalization: after the sync the tables are equal as cells) — plus real-file cases that read the "## Glossary" section of plans/terminology.md and the "## Terms" section of docs/glossary.md through repoRoot; offenders emit through reportPolicyOffenders in src/build/policy-offenders.ts, the shared emit loop the policy scans use, so the gate's machine-readable offender lines carry the scan's title; a planted-drift case feeds the comparator a changed meaning cell, a dropped row, a reordered row and a differing older-names cell, each failing by naming the term and both cells. (3) Register the scan in the three sites the other scans hold: POLICY_SCANS in test/affected-tests.ts, the scans list in test/affected-tests.test.ts (the two registrations that must name the same set), and INV-DB1's parenthetical in docs/invariants.md, which lists the repo-wide scans.

**Files touched.** plans/terminology.md (the Glossary section's table and claim sentence; the State and git table's merging.json row), test/glossary-table-sync.test.ts (new), test/affected-tests.ts (POLICY_SCANS), test/affected-tests.test.ts (the scans list), docs/invariants.md (INV-DB1's parenthetical only). docs/glossary.md is not edited — it is the sync's source of truth, and its pins (test/docs-glossary-older-names.test.ts, test/docs-glossary-status-words.test.ts) are untouched. No src change: `MergeChangeStatus` is read, never edited. No other PLANS.md edit beyond this entry.

**Acceptance criteria.**

- `node dist/test/test-runner.js glossary-table-sync` is green on the tree this entry merges into: the two tables hold the same 18 terms in the same order, every row's meaning and older-names cells byte-equal across the two files, and the planted-drift cases fail by naming the term and both cells for a changed meaning cell, a dropped row, a reordered row and a differing older-names cell.
- The design doc's `approved` row reads "Passed the check and review; the merge then rebases it onto main and fast-forwards it." and the phrase "waiting for its turn to merge" appears nowhere in plans/terminology.md; its `update` row names the cooldown behavior; its `your agent` row carries the glossary row's cells.
- The Glossary section's prose no longer claims `docs/glossary.md` is generated from the table and names test/glossary-table-sync.test.ts as the check keeping the two in step; the State and git table's merging.json row's New cell reads `"merging" \| "done"`, matching `MergeChangeStatus` in src/merge/merge-slot.ts, and the row's Old cell is unchanged.
- The scan is registered in all three sites: POLICY_SCANS names test/glossary-table-sync.test.ts, test/affected-tests.test.ts's scans list names it too (that file's pin passes), and INV-DB1's parenthetical lists it; `node dist/test/test-runner.js affected-tests invariants-doc stray-placeholders live-archive-duplicates` stays green.
- No file outside the five named changes: docs/glossary.md, src/ and every other test are unedited, and the queue-row repair's wording in the Glossary table is unchanged.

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
