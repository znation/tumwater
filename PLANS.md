# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### A live planned-twin merge repair — the third pass of the merge-lock repair family: under the lock, between `rebaseOntoMain` and the fast-forward, drop from PLANS.md's `## Planned` the copies of a heading main's tip already holds that a stale-base merge replayed — the live half of the 2026-12-15 stale-base duplicate class whose archive half `dropReaddedArchiveCopies` (INV-DJ1) repairs at merge time and whose live half the pending live-planned-duplicates scan detects only after main moves, so today the twin lands and a role retires it by hand — grouping by the one identity `duplicatePlannedEntries` uses, the entry key and the series part label, so a twin the merge would land is repaired before main moves and the claim queue never offers the same entry twice (planned 2026-12-19 by the plan role; standalone — no sibling series; creates src/merge/merge-readded-planned.ts and test/merge-readded-planned.test.ts and edits src/merge/merge-to-main.ts (the third in-lock call, after `dropStrayPlaceholders`), src/merge/merge-repair.ts (its doc comment's "Two call sites" line becomes three), test/merge-to-main.test.ts and docs/invariants.md (a new `## ` section and the next free INV id after INV-DK1, appended at the file's end — INV-DK1 is the last entry at main 91ef9842e; re-read the tail at implementation time, because the pending live-planned-duplicates feature edits INV-DB1's enumeration mid-file and main moves during a filing day); the class is proven, not hypothetical: this file's 2026-12-15 notes record two live-twin incidents (the report entry filed twice byte-identical, the Review-as-run series' parts filed twice) and the steward's note records a third plan-role stale-base re-add on the archive side, the bug the operator filed the same day and INV-DJ1's repair fixes; the scan entry's own body names this gap verbatim ("the in-lock repair (`dropReaddedArchiveCopies`) covers the archives only"); the machinery exists and is shared — `repairFromMergeDiff`/`amendRepairedFile` (src/merge/merge-repair.ts) own the diff read, the plan seam and the amend-and-restore tail, and src/merge/merge-stray-placeholders.ts is the live-file precedent (own module, `addedLineRanges` imported from the archive module, the `readRegularTextOrNull` lstat gate of INV-G3, "a failed repair never blocks a merge"); the identity is the scan's exactly — `entryKey`, `seriesPart` and `partKey` in src/backlog/backlog-parts.ts, the two identity functions `duplicatePlannedEntries` (src/backlog/backlog-structure.ts) pushes each entry into, over the fence-aware `actionableEntryRanges(md, "Planned")` walk (src/backlog/backlog-index-data.ts) whose bare section titles the FINISHED_ARCHIVES rows use; PLANS.md's `## Done` and BUGS.md stay out of scope — the archive repair covers the finished sections, the scan covers `## Planned`, and no live-vs-live duplicate incident is recorded for the others; independent of both waiting entries — the scan is test-only and this repair is src-only, sharing nothing but the docs/invariants.md appends, and the fakes-catalog entry shares no file at all))

**Needs review 2026-12-19 by feature: plan defect — the entry's whole deliverable is already on main (69ab9ada4): src/merge/merge-readded-planned.ts and test/merge-readded-planned.test.ts, the third in-lock call in src/merge/merge-to-main.ts after dropStrayPlaceholders, the merge-repair.ts doc-comment update, the INV-DL1 section of docs/invariants.md and the two call-site arms of test/merge-to-main.test.ts are all merged, and the entry stands at the top of PLANS-DONE.md's ## Done with its done stamp — every file the heading lists has landed, so there is nothing left to build and no step of the approach is other than a no-op. The live copy under ## Planned is a stale re-insertion: 786c49b28 (the bug-duplicate-scan plan) re-synced PLANS.md from e19ef8193, a tip before the move, and the already-moved heading replayed back into ## Planned — the plan role should retire the live copy, deleted-only (the merge-duplicate shape: a move would re-paste the heading PLANS-DONE.md already carries). No gate reddens the pair today, and the reason is measured: the filing's heading ends paren-unbalanced ("at all))", balance -1) while the moved record was normalized to balance 0, so the two finishedKeys differ by that one character — computed from the compiled finishedKey with FINISHED_PLAN_RE on both headings — and live-archive-duplicates passes with the twin present; the in-lock repair's had-before rule reads main's tip PLANS.md only, which held the heading zero times under ## Planned at 786c49b28's merge. The harm stays live until the copy is retired: the claim queue offers the entry and a role claiming it rebuilds work main already holds.**

**Goal.** The twin class the archive repair already closes for finished history, closed for the live queue: a role branch authored on a base behind main can replay a `## Planned` heading main's tip already holds — the plan run's rebuild copied PLANS.md from a newer tip than its git base, the 2026-12-15 incident's shape — git applies the pasted block as its own hunk with no conflict, every diff rule judges the change against the base it was authored on, and the merge keeps both copies: the claim queue offers the same entry twice, two feature instances can build the same file, and today the response is manual — the notes record the plan, steward and clean retirements these merges forced, and the pending scan will redden main's full check once it lands. The repair makes the merge itself refuse to land the twin: the replayed copy is dropped from the tree under the lock and the head amended, so main fast-forwards to a clean `## Planned` and the scan has nothing to find.

**Approach.** One new module in the merge-stray-placeholders.ts shape — the family's live-file precedent — plus one call site. `dropReaddedPlannedCopies(wt, mainTip)` reads the rebased tree's PLANS.md through `readRegularTextOrNull` (lstat, never follow — INV-G3, the gate both existing repairs use), reads main's tip text with `fileContentAt`, and when the tree holds a `## Planned` heading more often than main's tip does — restricted to headings main already holds at least once, the had-before rule INV-DJ1 applies, so a new entry or a new part of a running series is never dropped — hands the landing diff (main tip → HEAD) to `repairFromMergeDiff`, which drops, in file order and at most the surplus per identity, the entry blocks whose lines the diff's added ranges overlap (`addedLineRanges`, the archive module's exported numbering) and amends the head with `--allow-empty`, restoring the tree when any step throws. The grouping is the scan's exactly, not a third identity: each `## Planned` entry is keyed by `entryKey(title)` (stamp-removed, whitespace-collapsed, lowercased) and, for a series title, by `partKey(seriesPart(title))` — the two identity spaces `duplicatePlannedEntries` pushes each entry into — so a byte-identical re-add, a re-add under a drifted stamp, and two copies sharing one part label under different titles (the 11-03 split-while-unmerged shape) all group; a dropped block decrements the surplus of every identity it belongs to, mirroring the archive repair's one-block-at-a-time spend. The pure seam `repairReaddedPlannedCopies(headText, mainText, added)` returns the repaired text and the dropped headings' titles, or null — `repairStrayPlaceholders`' export shape, so the unit tests drive it without a repo. The call site joins the lock's repair section in src/merge/merge-to-main.ts after `dropStrayPlaceholders`, with a comment mirroring the two above it; src/merge/merge-repair.ts's doc comment names the third call site. The INV joins the family: a new `## ` section and the next free INV id at docs/invariants.md's end — Guarantee/Binds/Pinned-by in the three-field shape test/invariants-doc.test.ts gates, the Pinned-by titles the new tests carry verbatim.

**Files touched.** src/merge/merge-readded-planned.ts (new), test/merge-readded-planned.test.ts (new), src/merge/merge-to-main.ts, src/merge/merge-repair.ts (doc comment), test/merge-to-main.test.ts, docs/invariants.md.

**Acceptance criteria.**
- Merging a role branch authored on a base behind main whose replay re-adds a `## Planned` heading main's tip already holds — byte-identical, or the same entry key under a drifted stamp — lands main with the heading exactly once: main's copy stays, the replayed copy is dropped, and the head is amended (`--allow-empty`, so a branch whose whole content was the pasted copy fast-forwards as an empty commit instead of stranding the branch).
- Merging a branch that adds a genuinely new `## Planned` entry main never held — a new entry key, or a new part of a series main already holds — lands every entry intact: the had-before rule drops nothing.
- Two copies sharing one series part label under different titles (the split-while-unmerged shape): the copy the landing diff replayed drops, keyed by the part label, exactly as the scan groups it.
- A duplicate the landing diff does not reach — damage main already holds — stays for the scan and the main watch's red-main hand-off, and the merge proceeds: the repair only ever drops what this change's diff added.
- A repair that cannot complete (git could not produce the diff, the amend failed) restores the tree and the merge proceeds exactly as before — a failed repair never blocks a mergeable change.
- A PLANS.md missing from the tree or a symlink at the path reads as absent (INV-G3) and nothing is dropped.
- The repair runs under the merge lock on every merge, the conflict path's second attempt included, as the third call after `dropStrayPlaceholders`; test/merge-to-main.test.ts carries the call-site arms mirroring INV-DJ1's — "a stale-based change that re-adds a planned entry heading main holds merges with the replayed copy dropped" and "a change that adds a new planned entry main never held merges with every entry intact" — and test/merge-readded-planned.test.ts carries the pure-seam arms whose titles the new INV's Pinned-by line quotes verbatim: "the repair drops the replayed copy of a planned heading main holds and keeps main's copy", "a re-add under a drifted stamp groups by the entry key and drops", "two copies sharing one series part label under different titles group by the label and the replayed copy drops", "a duplicate the landing diff does not reach stays for the main watch", and "a symlinked PLANS.md reads as absent — the planned-twin repair never follows it out of the worktree".
- The repair's groups are `duplicatePlannedEntries`' groups exactly: a pair the scan fails on, the repair drops the replayed copy of, and a pair it does not group, the repair never touches — both read `entryKey`/`seriesPart`/`partKey`, so no third identity can drift in.

### Extend the live duplicate gate to BUGS.md `## Open`: a new registered policy scan fails when `## Open` holds two or more bugs sharing one entry key or one series part label — the bugs-side twin of the live-planned-duplicates scan, closing the one corner of the duplicate family no layer guards: the claim queue reads BUGS.md `## Open` by the same identity it reads PLANS.md `## Planned` (roleSection maps every bugfix instance to `{ file: "BUGS.md", section: "Open" }`, and the group's eligible list walks it through actionableEntryRangesFor and entryKey), so a twin lands green and stays for a role to retire by hand — two entries sharing one bug-series part label under different titles carry two distinct claim keys the group hold cannot tie together, so two bugfix instances can claim and build the same fix at once (the split-while-unmerged shape, real for bugs: BUGS-FIXED.md's `## Fixed` holds 25 `part i/n` headings), and a same-key twin's second copy is offered again the moment the first is archived and its claim releases, so the next instance rebuilds landed work — yet staging's duplicatePlanFinding and the write door's same-title rule read PLANS.md only, the write door's BUGS arm runs refiledFixedBugFinding and strayPlaceholderFinding only, the merge-lock repair passes cover the finished archives and stray placeholders and — with the waiting entry — `## Planned`, and the scan family's live-vs-live read covers PLANS.md only (planned 2026-12-19 by the plan role; standalone — no sibling series; creates test/live-bug-duplicates.test.ts and edits src/backlog/backlog-structure.ts — one new exported sibling of duplicatePlannedEntries, the same two identity spaces (entryKey; seriesPart → partKey) over the same fence-aware sectionBodyLines walk with "Open" instead of "Planned" — test/backlog-structure.test.ts (the finder's unit pins, mirroring duplicatePlannedEntries'), test/affected-tests.ts (POLICY_SCANS), test/affected-tests.test.ts (the pin's scans array) and docs/invariants.md (INV-DB1's enumeration); independent of the one waiting entry — the planned-twin repair takes src/merge/merge-readded-planned.ts, src/merge/merge-to-main.ts, src/merge/merge-repair.ts and test/merge-to-main.test.ts, and this entry shares only docs/invariants.md with it, where the repair appends a new `## ` section at the file's end and this entry edits INV-DB1's enumeration mid-file, disjoint hunks — and the implementer re-reads the three registration files and INV-DB1's current enumeration at implementation time because main moves during a filing day; the scan entry's own body records the deferral this entry answers — "BUGS.md `## Open` stays out of scope — no live-vs-live duplicate incident is recorded for it, no identity function reads its section, and operator filings pass the write door's staging findings, so a follow-up can extend the scan if the class appears there" — and each clause is answered here: this entry is the follow-up; the identity functions read every section generically (sectionBodyLines and actionableEntryRanges take the section title, and the claim allocator already walks BUGS.md `## Open` through them); and the write door's BUGS arm carries no same-title rule, so an operator filing that appends a second copy of an open bug (`tumwater bug`, the dashboard's backlog-file endpoint, ACP `/bug` — all through appendEntryLocked) passes unrefused there too; the class needs no recorded incident to be live — parallel filings run on every bugfix/qa/selfcheck branch that carries a BUGS.md hunk (the charters say "no duplicate filings" — guidance no gate reads), stale-base merges replay BUGS headings the way they replayed the 2026-12-15 planned twins, and the `## Planned` scan itself merged before its class produced a second occurrence — the family gates the shape, not the next occurrence; PLANS.md's `## Done`, BUGS.md's `## Fixed` and QUESTIONS.md stay out of scope — `## Done` and `## Fixed` are transient staging sections the archive flow moves at merge time and the write door's refiledFixedBugFinding and live-archive-duplicates guard against the archives, no live-vs-live incident is recorded for QUESTIONS.md, and a bugfix-prompt consumer of the finder stays out of scope until the scan shows filings are the source; grep evidence at main e19ef8193, each classified: "live-bug-duplicates", "duplicateOpenBug" and "bugDuplicateFindings" find zero lines repo-wide beyond this entry; the three duplicate-scan files are distinct corners — test/live-planned-duplicates.test.ts reads PLANS.md `## Planned`, test/live-archive-duplicates.test.ts pairs live `## Planned`/`## Open` against PLANS-DONE.md/BUGS-FIXED.md's finished records (live-vs-archive, not live-vs-live), test/archive-heading-duplicates.test.ts reads the two finished archives only — and no scan reads BUGS.md `## Open` for live-vs-live duplicates; BUGS.md `## Open` holds no entries at the re-sync tip, so the scan is green on the tree it joins))

**Goal.** The duplicate family closed every corner except one. For PLANS.md `## Planned` the family now guards at every layer: staging's duplicatePlanFinding, the write door's duplicatePlanFinding plus its write-door-only same-title rule, the live-planned-duplicates scan at the merge gate, and the waiting in-lock repair. For the finished archives: dropReaddedArchiveCopies, archive-heading-duplicates, live-archive-duplicates and refiledFixedBugFinding. BUGS.md `## Open` has none of the live-vs-live guards — its staging arm and the write door's BUGS arm run only the archive-comparison findings — so the one file the three bugfix instances claim from can hold a twin no gate reads. The harm is the family's own, in the bugs file's shape: the claim group's free list excludes held entry keys, so a part-label twin — two entries under different titles sharing one series part label, the shape the 11-03 split landed and bug series still produce — carries two distinct keys neither instance's hold ties together, and two bugfix instances build the same fix at once; a same-key twin's second copy is offered again the moment the first is archived, so the next instance rebuilds landed work; and in every shape the twin lands green on main, the backlog index shows the bug twice to every reader, and the response stays manual — the retirements the 2026-12-15 notes record for plans, on the bugs file. The scan makes the gate the detector for this corner too: any tree whose `## Open` holds a duplicate group fails, so a twin reddens main's full check within the hour instead of waiting for a role to notice.

**Approach.** One new exported finder beside its sibling, and one new scan in the shape the family uses — no existing behavior moves. `duplicateOpenBugEntries(md)` in src/backlog/backlog-structure.ts mirrors duplicatePlannedEntries line for line — the same group map and push over the two identity spaces, entryKey(title) and, for a series title, partKey(seriesPart(title)), over sectionBodyLines(md, "Open") (src/backlog/backlog-md.ts) instead of "Planned" — so a byte-identical re-add, a re-add under a drifted stamp, and two copies sharing one bug-series part label under different titles all group, and a `### ` line quoted inside a fenced block stays body text. The identity functions are file-agnostic already: entryKey/seriesPart/partKey (src/backlog/backlog-parts.ts) read the heading line alone, and the claim allocator walks `## Open` through the same walk — the finder is the family's identity applied to the bugs section, not a new identity. test/live-bug-duplicates.test.ts follows test/live-planned-duplicates.test.ts exactly — a POLICY_TITLE constant ("no two `## Open` bugs share one entry key or series part label"), one pure findings function over planted markdown (the stale twin under two stamps, the fenced copy, the part-label pair under different titles, a drifted pair that shares neither, an empty and a placeholder section), one aggregate live-tree assertion reading BUGS.md through repoRoot/fileUnder, and the policyOffenderLine contract line. Registration joins the set in the same change: the name enters POLICY_SCANS in test/affected-tests.ts and the pin's scans array in test/affected-tests.test.ts, and INV-DB1's enumeration in docs/invariants.md gains the scan's name — the implementer re-reads both lists and the enumeration at implementation time, because the waiting repair entry appends a new INV section at docs/invariants.md's end and main moves during a filing day. The finder's export joins test/exports.test.ts's user set through the scan and the unit pins, so the exports filter stays green.

**Files touched.** src/backlog/backlog-structure.ts, test/live-bug-duplicates.test.ts (new), test/backlog-structure.test.ts, test/affected-tests.ts, test/affected-tests.test.ts, docs/invariants.md.

**Acceptance criteria.**
- A tree whose BUGS.md `## Open` holds two entries whose stamp-removed titles match — the stale-base twin, the same bug filed twice by two roles — fails the scan; its offender line names BUGS.md, the section, the shared key and both copies' heading texts, and the test run exits non-zero.
- A tree whose `## Open` holds two entries sharing one bug-series part label under different titles fails the scan, keyed by the part label — the split-while-unmerged shape applied to bugs.
- A tree with distinct entries, a duplicate heading quoted inside a fenced block, or an empty/placeholder section passes — the fence and placeholder shapes fire nothing.
- An entry under `## Fixed` or `## Verified` that shares a key with a `## Open` entry passes — the scan reads `## Open` only.
- The live BUGS.md passes the scan at the change's merge: `## Open` holds no entries, so the scan is green on the tree it joins.
- The scan is registered in all three places — POLICY_SCANS, the pin's scans array, INV-DB1's enumeration — and the pin test's budget-survival assertions cover the new name, so a code change's budgeted gate runs the scan even when the budget would crowd it out.
- The scan's groups are the finder's groups exactly: test/backlog-structure.test.ts pins the finder directly — a same-key pair groups, a part-label pair groups under the label, a drifted pair does not group, a fenced copy does not — and duplicatePlannedEntries and its consumers (the plan prompt's duplicate block, its own pins) are untouched.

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

## Done
