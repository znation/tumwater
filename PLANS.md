# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Tie the `plans/*.md` design docs' status clauses to the archive: a new repo-wide scan fails a doc whose header block still claims `· not started` while PLANS-DONE.md records archived parts of that doc's series — the four docs whose stale clauses the merged design-docs-status entry (2ac165a46) rewrote to `· landed` prove the class is real, and the scan makes a recurrence redden the gate that merges the archive, green on the tree today with zero `not started` docs (planned 2026-12-14 by the plan role; independent — the entry takes test/design-doc-headers.test.ts (new), test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md's INV-DB1 parenthetical, sharing no file with a waiting or merged change: the design-docs-status entry is built and archived (2ac165a46) and its four docs are read here, never edited; anchors verified at f93b7cccc — the four header blocks (plans/cpu-hot-paths.md, plans/test-cpu.md, plans/fast-merge.md, plans/fallback-chain.md) each read `· landed` inside the lines between their H1 and their first `## ` heading, and a scratch scan of main's tip over all 52 plans/*.md finds zero `· not started` header blocks and all four series labels still recorded as `### <series>, part` headings in PLANS-DONE.md; POLICY_SCANS and isPolicyScan in test/affected-tests.ts, SCANS_TREE there matching readdirSync so the new file ranks as a scanner, the pin's scans list in test/affected-tests.test.ts ("A scan added to test/ joins this list and POLICY_SCANS together"), policyOffenderLine and POLICY_OFFENDER_PREFIX in src/build/policy-offenders.ts, the offender-line print shape in test/retired-names.test.ts and test/vocabulary.test.ts, the pure-helper-plus-planted-markdown fixture pattern in test/plan-citations.test.ts, repoRoot in test/helpers/repo-root.ts, the registration precedent c865e0f3c (the invariants-register scan joined POLICY_SCANS and the pin in one change), and INV-DB1's exhaustive six-name parenthetical "(comment width, unused exports, the invariants register's citation honesty, the test temp-dir guard, retired names, plain-terms vocabulary)" in docs/invariants.md — no test reads a design doc's status clause today (a grep of `not started` across test/ finds only merge-pipeline, merge-slot and worktree prose), and a PLANS-DONE grep for "design doc" finds only doc retirements and plain-terms rewrites, so no done entry covers a guard))

**Needs review 2026-12-14 by feature: plan defect — the entry is wholly done on main and this ## Planned copy is a merge duplicate.** Commit 5351d0b6c ("Add the design-doc status-clause scan; move the plan entry to Done") built everything the entry promises — test/design-doc-headers.test.ts (new, 8/8 green over this tree at tip 3756dbad2), the POLICY_SCANS registration in test/affected-tests.ts, the pin's scans list in test/affected-tests.test.ts, and the INV-DB1 parenthetical in docs/invariants.md — and the done-stamped copy sits at PLANS-DONE.md line 8. The plan role's run b1be819a1 edited PLANS.md from a base that predated 5351d0b6c and re-added this entry under ## Planned while adding its own blue no-cap advisory entry. Retire this duplicate; the plan role owns the backlog fix.

**Goal.** A design doc's status clause goes stale silently when its series completes: nothing updates the doc when its last part archives. The four docs carried a false "never began" claim for weeks to months after their series fully built and archived — fast-merge.md since 2026-10-19, fallback-chain.md since 2026-10-16 — until a one-off plan-role audit found them, and the merged design-docs-status entry (2ac165a46) fixed the four clauses by hand. This entry is the guard against recurrence: a repo-wide policy scan that fails when any plans/*.md header block claims `· not started` while PLANS-DONE.md records archived parts of that doc's series, so a series that completes without its doc's clause updated reddens the gate that merges the archive. The scan is green on the tree today — zero `not started` docs at f93b7cccc — and needs no exemption list.

**Approach.** A new test/design-doc-headers.test.ts in the policy-scan shape the family uses — a POLICY_TITLE constant, one aggregate assertion, and one `policyOffenderLine(POLICY_TITLE, offender)` line per finding (the shape test/retired-names.test.ts and test/vocabulary.test.ts follow) — with the mechanics below, each verified against the real tree at f93b7cccc. (1) Read every plans/*.md with fs.readdirSync (SCANS_TREE's pattern, so the dep graph ranks the file as a scanner); a doc's header block is the lines between its H1 (`# `) and its first `## ` heading, and a header block containing `· not started` is a candidate. (2) Derive the series label from the H1 title by cutting at the first `: ` or ` — `; the four current docs' titles are all `Title: description`, and the cuts — "CPU hot paths", "Test CPU", "Fast merge", "Fallback chain" — equal the series labels PLANS-DONE.md records in its `### <series>, part` headings exactly. A candidate is stale when PLANS-DONE.md contains `### <label>, part`; any archived part falsifies the claim, so a partially built series fails too. (3) Fixture cases over planted markdown (the pure-helper pattern test/plan-citations.test.ts uses): a stale doc (header `· not started`, series archived) is reported naming doc and series; the same doc reading `· landed` reports nothing; a `· not started` doc whose series has no archived parts reports nothing; both cut forms (`Title: desc` and `Title — desc`) resolve; a `· not started` below the first `## ` heading fires nothing. (4) Register the scan in POLICY_SCANS in test/affected-tests.ts and in test/affected-tests.test.ts's pin scans list — c865e0f3c is the precedent, the invariants-register scan joining both in one change. (5) Amend docs/invariants.md INV-DB1's guarantee parenthetical — the exhaustive six-name list — to name the design-doc status scan; no new Pinned-by (the registration is already pinned by the affected-tests cases) and no Binds change (no symbol moves). The new file uses current team vocabulary (team, role, run, merge) so test/vocabulary.test.ts stays green over it.

**Files touched.** test/design-doc-headers.test.ts (new), test/affected-tests.ts, test/affected-tests.test.ts, docs/invariants.md (INV-DB1's parenthetical only). No src/ change. No plans/*.md or PLANS-DONE.md edit — the scan reads them, never writes; the four docs' clause fix belongs to the merged design-docs-status entry. No docs/cli.md edit (no CLI surface) and no docs/config.md edit (no setting).

**Acceptance criteria.**

- `node dist/test/test-runner.js design-doc-headers` is green on the tree this entry merges into: the scan reads every plans/*.md, finds no header block claiming `· not started`, and reports no offender.
- A planted fixture doc whose H1 cuts to a series label PLANS-DONE.md records parts for, and whose header block says `· not started`, fails the scan: the aggregate assertion names the doc and the series, and the run prints one tab-delimited `tumwater-policy-offender`-prefixed line for it (policyOffenderLine's shape). The same fixture reading `· landed`, and a `· not started` doc whose series the archive records no parts for, each report nothing.
- The header-block boundary holds in the fixtures: a `· not started` mention below a doc's first `## ` heading fires nothing, and a doc whose clause sits inside its header block (the fallback-chain.md shape — the clause between the H1 and `## Goal`) fires.
- The budgeted gate force-runs the scan: POLICY_SCANS names test/design-doc-headers.test.ts, test/affected-tests.test.ts's pin scans list names it too, and "the real tree's registered policy scans survive a budget that fits only one file" passes with the new scan — distance 0 for a change to src/ or test/ code, never left for main's full check.
- docs/invariants.md INV-DB1's parenthetical names the design-doc status scan, and test/invariants-doc.test.ts's citation-honesty cases pass against the amended text.
- A series completing without its doc's clause updated reddens the gate that merges the archive: the next `### <series>, part` heading in PLANS-DONE.md turns the doc's stale `· not started` into a reported offender — the fixture cases pin that direction over planted markdown.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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
