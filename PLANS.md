# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Add a repo-wide policy scan that fails when a live backlog entry re-lists one the archive already holds: a new `## Planned` entry in PLANS.md (or `## Open` in BUGS.md) whose stamp-insensitive finished identity — `finishedKey` with FINISHED_PLAN_RE / FIXED_DATE_RE, the identity `duplicatePlanFinding`'s archive arm and `refiledFixedBugFinding` use — matches a non-retired `## Done` record in PLANS-DONE.md (or `## Fixed` record in BUGS-FIXED.md), reddening the budgeted gate and main's full check — the staging guards compare one change against the archive at staging time, so a duplicate that lands by a concurrent-merge race survives on main until a role happens to notice, the way the design-doc-headers copy landed beside its archived done record on 2026-12-14 (the third merge-duplicate copy cleaned that day, after the steward's diff and quarantine pair) — green on the tree this entry merges into, the same-day retirement having moved the only live duplicate under `## Done` with its retired stamp (planned 2026-12-14 by the plan role; independent — the entry takes test/live-archive-duplicates.test.ts (new), test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md's INV-DB1 parenthetical, and ## Planned holds no other entry: the waiting design-doc-headers duplicate retires in the plan role's same-day commit (the move takes PLANS.md and PLANS-DONE.md only), and the merged changes around it touch no file this entry takes — 5351d0b6c's design-doc scan took the same two registration files and INV-DB1 and is archived, and 211ca7678's no-cap advisory takes src/ui/team-alert-status.ts, src/ui/team-alerts.ts, docs/cli.md, docs/how-it-works.md and its three test files — so no waiting or pending change contends for any file; anchors verified at main 211ca7678 — finishedKey, finishedDuplicateFindings, duplicatePlanFinding's archive arm (the 2026-11-23 incident it documents) and refiledFixedBugFinding (the 2026-11-22 incident) in src/stage/stage-backlog-checks.ts, parseEntryDetails, finishedTitle and stripEntryStamp in src/backlog/backlog-md.ts, FINISHED_PLAN_RE, FIXED_DATE_RE and isRetiredTitle in src/backlog/backlog.ts, POLICY_SCANS and isPolicyScan in test/affected-tests.ts, the pin scans list in test/affected-tests.test.ts ("A scan added to test/ joins this list and POLICY_SCANS together"), policyOffenderLine and POLICY_OFFENDER_PREFIX in src/build/policy-offenders.ts, the policy-scan shape precedent test/design-doc-headers.test.ts (5351d0b6c), the pure-helper-plus-planted-markdown fixture pattern in test/plan-citations.test.ts, repoRoot in test/helpers/repo-root.ts, and INV-DB1's seven-name parenthetical "(comment width, the design-doc status scan, unused exports, the invariants register's citation honesty, the test temp-dir guard, retired names, plain-terms vocabulary)" in docs/invariants.md — and a scratch scan of main's tip 211ca7678 over the dist helpers keys every live entry against its archive: exactly one plan duplicate (the design-doc-headers merge-duplicate copy, retired the same day) and zero bug duplicates, BUGS.md ## Open holding no entry — so the scan is green on the tree it merges into and needs no exemption list))

**Goal.** A finished entry re-listed as live work is handed back out: a feature run claims it and spends itself on work already done — the 2026-11-23 incident (a plan re-added under `## Planned` a plan another run had merged and archived) and the 2026-11-22 incident (a selfcheck re-filed under `## Open` a bug fixed and archived 100 minutes earlier) both did. The guards those incidents produced are staging findings — `duplicatePlanFinding`'s archive arm, `refiledFixedBugFinding` and `finishedDuplicateFindings` in src/stage/stage-backlog-checks.ts each compare one change's head against the archive at staging time, and none compares the live tree after merges land. A duplicate that enters main by a concurrent-merge race — two runs syncing PLANS.md while a sibling archives the same entry — passes every staging check and survives until a role happens to notice: on 2026-12-14 the design-doc-headers entry landed beside its archived done record (the plan role's rebuild synced main at 2b74cf223 while feature's archive move merged in the same window), a feature run had to flag it as a plan defect, and it sat on main as the first entry in the claim queue — the third merge-duplicate copy cleaned that day. This entry closes the gap: a repo-wide policy scan that reads the four backlog files and fails whenever a live section re-lists an entry the archive holds, so the next duplicate reddens the budgeted gate and main's full check within the hour — found and fixed by re-running only the failures, the fast-merge design's promise — instead of waiting for a chance discovery.

**Approach.** A new test/live-archive-duplicates.test.ts in the policy-scan shape the family uses — a POLICY_TITLE constant, one aggregate assertion, and one `policyOffenderLine(POLICY_TITLE, offender)` line per finding (the shape test/design-doc-headers.test.ts, test/retired-names.test.ts and test/vocabulary.test.ts follow) — with the mechanics below. (1) A pure helper over the four file texts, for each pair — PLANS.md's `## Planned` against PLANS-DONE.md's `## Done`, BUGS.md's `## Open` against BUGS-FIXED.md's `## Fixed`: parse the live section with parseEntryDetails, key each live entry with finishedKey (FINISHED_PLAN_RE for the plan pair, FIXED_DATE_RE for the bug pair — finishedTitle strips the `(planned …)`/`(found …)` parentheticals and the done/fixed/retired stamps, so the two copies' differing stamps do not hide the duplicate; the identity duplicatePlanFinding's archive arm and refiledFixedBugFinding already use), skip archive entries whose title carries a retired stamp (isRetiredTitle — a retired plan was never built, so re-planning it is a reconsideration, the rule the archive arm applies), and report every live entry whose key the non-retired archive holds, naming the live entry and the archive record. (2) A real-tree case: read PLANS.md, PLANS-DONE.md, BUGS.md and BUGS-FIXED.md through repoRoot and run the helper; green on the tree this entry merges into — the 2026-12-14 retirement moved the only live duplicate (the design-doc-headers copy) under `## Done` with its retired stamp, and a scratch scan of main's tip 211ca7678 over the dist helpers found exactly that one plan duplicate and zero bug duplicates. (3) Fixture cases over planted markdown (the pure-helper pattern test/plan-citations.test.ts uses): a `## Planned` entry sharing its finished identity with a `## Done` record under a different stamp fires, naming both; the same live entry with a different title fires nothing; a live entry whose archive twin carries a retired stamp fires nothing; a `### <Series>, part i/n` entry live under `## Planned` whose sibling part is archived fires nothing (each part keys differently); the BUGS pair fires for an `## Open` entry keyed like a `## Fixed` record and stays silent over an empty `## Open`. (4) Register the scan in POLICY_SCANS in test/affected-tests.ts and in test/affected-tests.test.ts's pin scans list — 5351d0b6c's design-doc-headers registration is the same-day precedent, the new scan joining both in one change. (5) Amend docs/invariants.md INV-DB1's guarantee parenthetical — the exhaustive seven-name list — to name the live-vs-archive duplicate scan; no new Pinned-by (the registration is already pinned by the affected-tests cases) and no Binds change (no symbol moves). The new file uses current team vocabulary (team, role, run, merge) so test/vocabulary.test.ts stays green over it.

**Files touched.** test/live-archive-duplicates.test.ts (new), test/affected-tests.ts, test/affected-tests.test.ts, docs/invariants.md (INV-DB1's parenthetical only). No src/ change. No PLANS.md, PLANS-DONE.md, BUGS.md or BUGS-FIXED.md edit — the scan reads them, never writes. No docs/cli.md or docs/how-it-works.md edit (no CLI surface; the merged no-cap advisory owns those rows now).

**Acceptance criteria.**

- `node dist/test/test-runner.js live-archive-duplicates` is green on the tree this entry merges into: the scan reads the four backlog files and finds no live entry whose finished identity the non-retired archive holds.
- A planted `## Planned` entry whose finished identity matches a `## Done` record under a different stamp fails the scan: the aggregate assertion names the live entry and the archive record, and the run prints one tab-delimited `tumwater-policy-offender`-prefixed line for it (policyOffenderLine's shape). The same fixture reading a different title, and a live entry whose archive twin carries a retired stamp, each report nothing.
- The pair and series boundaries hold in the fixtures: a `## Open` entry keyed like a `## Fixed` record fires and an empty `## Open` reports nothing, and a `### <Series>, part i/n` entry whose sibling part is archived reports nothing.
- The budgeted gate force-runs the scan: POLICY_SCANS names test/live-archive-duplicates.test.ts, test/affected-tests.test.ts's pin scans list names it too, and "the real tree's registered policy scans survive a budget that fits only one file" passes with the new scan — distance 0 for a change to src/ or test/ code, never left for main's full check.
- docs/invariants.md INV-DB1's parenthetical names the live-vs-archive duplicate scan, and test/invariants-doc.test.ts's citation-honesty cases pass against the amended text.
- A duplicate that lands by a concurrent-merge race reddens a gate instead of surviving to a chance discovery: the fixture cases pin the firing direction over planted markdown, and the real-tree case keeps main green today — the next re-listing fails the budgeted gate that merges its change, or main's full check within the hour if none follows.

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
