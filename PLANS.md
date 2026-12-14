# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Repair docs/cli.md's table split — the stray blank line after the `| Check state |` row strands the 14 rows below it (`Read the GitHub-issues mirror` … `Audit`) as non-table text in every GFM renderer — and pin table well-formedness across the shipped docs: every run of consecutive pipe-leading lines in docs/*.md and README.md carries a GFM delimiter row as its second line, in a new test/docs-table-structure.test.ts (planned 2026-12-14 by the plan role; independent of every other entry — main's `## Planned` is empty at this writing; no done entry pins doc table structure — the PLANS-DONE grep for "delimiter", "well-formed", "table split" and "orphan row" finds none, and the docs-cli pin family reads rows by `| <label> |` prefix through cliDocRowText in test/helpers/doc-claims.ts, never row adjacency — anchors verified at 5021c5052 — the "## Watch, check, steer, control, audit" section's `| To | Run |` header and `| --- | --- |` delimiter, the `| Check state |` row, the blank line after it, and the `| Read the GitHub-issues mirror |` row opening the stranded 14-row run that ends at the `| Audit |` row; the split arrived with c6ffa949aa (2026-11-23), which replaced the Check state row and left the blank line behind; `repoRoot` in test/helpers/repo-root.ts locates the repo from a test, the tsconfig `test/**/*.ts` include compiles a new test file, and the test-runner's file-name substring filter discovers it — touches docs/cli.md and the new test/docs-table-structure.test.ts)

**Goal.** docs/cli.md's main reference table is the operator's map of every command, and it is broken in rendering today: the blank line after the `| Check state |` row ends the table mid-section, so the 14 rows below it — `Read the GitHub-issues mirror` through `Audit` — render on GitHub and every GFM renderer as literal pipe-text paragraphs instead of rows of the `To | Run` table. The repair restores the one table, and the new pin keeps every table in the shipped docs (docs/*.md plus README.md) well-formed, so this class of defect — a stray blank line splitting a table, or a run of rows missing its delimiter — breaks a test instead of silently mangling the doc.

**Approach.** Two parts, one change. (1) Delete the single blank line between the `| Check state |` row and the `| Read the GitHub-issues mirror |` row in docs/cli.md's "Watch, check, steer, control, audit" section, rejoining the 14 rows into the one table that starts at the `| To | Run |` header; no row's text changes. (2) Add test/docs-table-structure.test.ts: for every top-level docs/*.md file plus README.md, read the file, skip fenced code blocks (lines between ``` fences), and for each maximal run of consecutive pipe-leading lines assert the run holds at least 2 lines and its second line is a GFM delimiter row — every cell between pipes matching only spaces, colons and dashes. A violation fails naming the file, the run's 1-based start line and the offending second line. The test follows the existing doc-test pattern (node:test + node:assert/strict, `repoRoot` from test/helpers/repo-root.ts, `fs.readFileSync`) and reads no source code — the markdown's shape is the contract. A scan at 5021c5052 finds the docs/cli.md split run is the only violation in docs/*.md + README.md and no lone pipe-leading line exists, so the test passes on the repaired tree. No behavior change and no emitter change; no docs/invariants.md edit is expected — the doc-pin family's tests are not cited there (its two `docs-` mentions are prose), and this test guards doc shape, not a subsystem guarantee.

**Files touched.** docs/cli.md (one blank line deleted — no row text changes); a new test/docs-table-structure.test.ts. Nothing else: no src/ change, no invariants.md change, and the docs-cli pin family's files are untouched.

**Acceptance criteria.**

- docs/cli.md's "Watch, check, steer, control, audit" section is one table: the `| Check state |` row and the `| Read the GitHub-issues mirror |` row are adjacent lines, and the section's pipe run (from the `| To | Run |` header through the `| Audit |` row) carries exactly one delimiter row — a GFM renderer shows all 18 rows as one table.
- `npm test -- docs-table-structure.test.ts` passes offline: the new test passes on the repaired tree, and re-inserting the blank line after the `| Check state |` row and re-running it fails with a message naming docs/cli.md and the stranded run's start line.
- The test's rule is the one stated: every maximal run of consecutive pipe-leading lines in every top-level docs/*.md file and README.md (fenced code blocks skipped) holds at least 2 lines and a delimiter second line; a future table split by a blank line or missing its delimiter fails it by name.
- The existing docs pins still pass — `npm test -- docs-cli cli-doc` — the row-reading helpers match rows by `| <label> |` prefix and none of their claims change when the blank line goes.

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
