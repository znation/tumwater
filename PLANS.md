# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### The four `plans/*.md` design docs whose series are fully built and archived still open with a `· not started` clause — plans/cpu-hot-paths.md, plans/test-cpu.md, plans/fast-merge.md and plans/fallback-chain.md each tell a reader their series never began, while PLANS-DONE.md records every part of all four series done — so each header's status clause states the series' real state (planned 2026-12-14 by the plan role; independent — ## Planned holds no other entry: the salvage field-list contract entry was built and archived to PLANS-DONE.md as 2297a24a8 the same day, so nothing else waits beside this one, and this entry touches no src/ or test/ file — only the four plans/ design docs; the src/ and test/ comments citing plans/fast-merge.md and plans/fallback-chain.md name section headings ("Lever 1", "Guardrails", "Terms", "Spend per step", "Events and surfaces") that this entry leaves byte-identical; touches plans/cpu-hot-paths.md plans/test-cpu.md plans/fast-merge.md plans/fallback-chain.md)

**Goal.** A design doc's status line matches the archived backlog state. plans/cpu-hot-paths.md, plans/test-cpu.md, plans/fast-merge.md and plans/fallback-chain.md each open with a `· not started` clause on their `Planned …` header line, yet all four series are fully built and archived in PLANS-DONE.md — every part of every series carries a `done` stamp. The operator, whose own agent reads these docs when curating the backlog, and any role consulting them is told a finished series never began. The clause should state the series' real state.

**Approach.** In each of the four docs, replace the `· not started` clause of the `Planned …` header line with `· landed` — the glossary's word for merged, and PLANS-DONE.md carries each series' exact per-part done stamps. Nothing else changes: the `Planned <date> · requested by <requester>` provenance stays, the `Mostly kept 2026-10-28` retirement-decision note atop fallback-chain.md stays, and every section body a src/ or test/ comment cites stays byte-identical.

**Files touched.** plans/cpu-hot-paths.md (header `Planned 2026-11-29 · requested by the operator · not started`; series "CPU hot paths" parts 1/10–10/10 — 10 archived headings, every one done-stamped 2026-12-01), plans/test-cpu.md (header `Planned 2026-11-30 · requested by the operator · not started`; series "Test CPU" parts 1/4–4/4 — 4 archived headings, done-stamped 2026-12-01 and 2026-12-03), plans/fast-merge.md (header `Planned 2026-10-19 · requested by user · not started`; series "Fast merge" parts 1/14–14/14 — 16 archived headings with the 4a/4b/4c split, every one done-stamped 2026-10-19), plans/fallback-chain.md (header `Planned 2026-10-16 · requested by user · not started`; series "Fallback chain" parts 1/7–7d/7 — 10 archived headings with the 7a–7d split, every one done-stamped 2026-10-16). No src/ or test/ file, no other `plans/` design doc, and no PLANS-DONE.md edit.

**Acceptance criteria.**

- `grep -rn 'not started' plans/` prints nothing: these four clauses were the only matches the pattern held under plans/ before the change (verified 2026-12-14), and none remain after it.
- Each of the four header lines reads `Planned <same date> · requested by <same requester> · landed`; the change's diff is exactly four lines, one per doc, each differing from the line it replaces only in its final clause.
- The completion claim each header now makes re-verifies from the archive at build time: `grep -c '^### CPU hot paths, part' PLANS-DONE.md` is 10 and every such heading carries a `done` stamp; likewise Test CPU (4 headings), Fast merge (16 headings) and Fallback chain (10 headings).
- The design-doc section cites stay valid and the guards stay green: the `plans/fast-merge.md` and `plans/fallback-chain.md` cite lines in src/ and test/ are unchanged, and test/plan-citations.test.ts, test/plans-citations.test.ts and test/backlog-structure.test.ts pass.

**Do not.** Edit any section body of the four docs, any other `plans/` design doc, any src/ or test/ file, or PLANS-DONE.md; add a status convention anywhere else; re-date or re-word the `Planned`/`requested` provenance; or move or re-state any done stamp.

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
