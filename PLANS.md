# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the fakes catalog's pin from its three pinned shapes to the nine modules it skips — test/fakes-catalog.test.ts gains one contract test each for the four model shims (fake-pi, fake-claude, fake-opencode, fake-codex), the gh fake, the command-runner helpers, the response-capture fake, the process probe and the session-record builder, closing the gap the 2026-12-19 clean note records: since the 2026-10-04 landing the pin has covered only the transient-failure, clock and event-log shapes, process.ts shipped unpinned from the start, and the other eight ride their consumer tests, so a contract change in any of them reddens only the consumers that happen to notice it — each new test pins the shape the module's own doc comment promises under the gating tier's no-live-host discipline, and the two texts that describe the pin's coverage are corrected in the same change: the catalog test's header, which says the other modules ride the suite's tests instead, and the one CONFIRM_FAMILIES_GUIDANCE sentence the bugfix charters embed verbatim (planned 2026-12-19 by the plan role; standalone — no sibling series; edits test/fakes-catalog.test.ts and one sentence of src/roles/role-guidance.ts and nothing else — no test file edits: test/role-guidance.test.ts pins the guidance by reference — both bugfix charters embed the constant, and the pins assert the neighbors the reworded sentence keeps ("test/fakes/", "tmpdir()", "RACE_COLLISION_STAMP", the three race reproducer names) and the "test/fakes-catalog.test.ts" path itself — and no POLICY_SCANS/INV-DB1 registration applies: the catalog pin is a contract test over one file, not a repo-wide policy scan; the gap's record is the 2026-12-19 clean note under PLANS.md ## Notes, and a grep of PLANS-DONE.md finds no finished entry extending the pin past its three shapes — the confirm-families entry that landed the guidance constant shipped it describing the three shapes, and the file read at main 91ef9842e holds five tests over transient, time and log))

**Goal.** The fakes catalog's pin has covered 3 of its 12 modules since the 2026-10-04 landing: test/fakes-catalog.test.ts pins the transient-failure script and texts, the fake clock and sleep recorder, and the event-log builders, while the four model shims, gh, the command-runner helpers, the response-capture fake, the process probe and the session-record builder ride their consumer tests — process.ts shipped unpinned from the start. The clean role's 2026-12-19 note under ## Notes records the extension as the open gap, and the grow-the-family rule in CONFIRM_FAMILIES_GUIDANCE ("extend that family's pin in the same change") is the standard it applies. Today a contract change in an unpinned module — a renamed recorded field, a changed page shape, a broken symlink pairing — reddens only whichever consumer happens to exercise that shape, or nothing at all.

**Approach.** Test-side extension plus two coverage-claim corrections — no behavior change, no new fake. One contract test per unpinned module, each pinning the shape the module's own doc comment promises, under the discipline INV-F1 holds of the gating tier (no network, no model call, no real spawned process beyond the sh script runs the existing pin already uses, no real clock; temp dirs via repo-fixtures' tmpdir()):
- fake-pi.ts — the prompt contract: the prompt arrives on stdin and is appended to the positional args, so a fake matches or records it as its last argument (the BUGS.md 2026-10-18 shape), and logFlagsTo appends one `run:<flags>` line per run.
- fake-claude.ts — the replay creates the run's transcript at the path the adapter's resumableSession check reads (the `$HOME/.claude/projects/<slug>/<id>.jsonl` mirror), and `extraScript`'s shell lines run before the replay.
- fake-opencode.ts — `session export` serves the run ledger (opts.cannedExport for a known id, exit 1 for an unknown one; opts.failExport fails a known id too), and `session delete` is a no-op.
- fake-codex.ts — a scripted run replays its stream and names its thread ids in ledgerFile, and the app-server arm answers initialize and hooks/list from the `-c` argument.
- fake-gh.ts — `gh api` answers page n of the given pages and an empty list past the last, apiFail fails every api call, version:false fails `gh --version`, and every invocation is recorded in calls.
- fake-commands.ts — writeScript's symlink pairing (the file executes the body; a rewrite through writeScript replaces it cleanly instead of writing through the link), projManifest's manifest shape, and the block delimiter readRunBlocks splits on.
- fake-res.ts — captureJson: the handler's writeHead/end capture parses as the JSON the handler sent, carrying the handler's status and content-type.
- process.ts — fakeProbe answers the scripted rows, cwds, runMarkers and port count and records every cwd lookup in asked, and noProcesses answers the empty host.
- session-record.ts — record()'s field defaults and override application.
The catalog test's header comment is rewritten to name what the pin now covers (every added or edited comment line within 100 code points), and the CONFIRM_FAMILIES_GUIDANCE sentence that names the pin's coverage — "pins its clock, transient-failure and event-log shapes, and the suite's own tests exercise the rest" — is reworded to describe the extended pin. The reword keeps every identifier the role-guidance pins assert: "test/fakes/", "tmpdir()", "RACE_COLLISION_STAMP", holdChildUnderSaturation, slowFirstCallShim, collisionPinnedCommit and the "test/fakes-catalog.test.ts" path itself; the first five live in the two untouched bullets.

**Files touched.** test/fakes-catalog.test.ts, src/roles/role-guidance.ts (the one CONFIRM_FAMILIES_GUIDANCE sentence).

**Acceptance criteria.**
- Every one of the twelve test/fakes/ modules has at least one direct contract test in test/fakes-catalog.test.ts, and each test's name promises the shape its body asserts — every expected value taken from the module's doc comment or a format another program reads, never from running the code under test and copying the output.
- A one-sided drift reddens the pin: renaming a fake's recorded field, changing writeScript's pairing, or dropping gh's empty-list-past-last-page answer each fails a named test in test/fakes-catalog.test.ts — the implementer runs one such drift check per module family and restores byte-identical.
- test/role-guidance.test.ts passes without edits: the charters embed the constant by reference, no pin asserts the reworded phrase (a grep of test/ finds it only in src/roles/role-guidance.ts), and the guidance still names every identifier the pins assert, with the composed bugfix prompt carrying the constant on both run shapes.
- The catalog test's header and the guidance sentence describe the same coverage the file provides; neither claims more than the pin holds.
- The new tests hold no listener, spawn no live-host probe, and read no real clock, so INV-F1's gating-tier guard stays green.
- The two touched files' tests pass through the project's test runner with the change on the tree.

### A live planned-twin merge repair — the third pass of the merge-lock repair family: under the lock, between `rebaseOntoMain` and the fast-forward, drop from PLANS.md's `## Planned` the copies of a heading main's tip already holds that a stale-base merge replayed — the live half of the 2026-12-15 stale-base duplicate class whose archive half `dropReaddedArchiveCopies` (INV-DJ1) repairs at merge time and whose live half the pending live-planned-duplicates scan detects only after main moves, so today the twin lands and a role retires it by hand — grouping by the one identity `duplicatePlannedEntries` uses, the entry key and the series part label, so a twin the merge would land is repaired before main moves and the claim queue never offers the same entry twice (planned 2026-12-19 by the plan role; standalone — no sibling series; creates src/merge/merge-readded-planned.ts and test/merge-readded-planned.test.ts and edits src/merge/merge-to-main.ts (the third in-lock call, after `dropStrayPlaceholders`), src/merge/merge-repair.ts (its doc comment's "Two call sites" line becomes three), test/merge-to-main.test.ts and docs/invariants.md (a new `## ` section and the next free INV id after INV-DK1, appended at the file's end — INV-DK1 is the last entry at main 91ef9842e; re-read the tail at implementation time, because the pending live-planned-duplicates feature edits INV-DB1's enumeration mid-file and main moves during a filing day); the class is proven, not hypothetical: this file's 2026-12-15 notes record two live-twin incidents (the report entry filed twice byte-identical, the Review-as-run series' parts filed twice) and the steward's note records a third plan-role stale-base re-add on the archive side, the bug the operator filed the same day and INV-DJ1's repair fixes; the scan entry's own body names this gap verbatim ("the in-lock repair (`dropReaddedArchiveCopies`) covers the archives only"); the machinery exists and is shared — `repairFromMergeDiff`/`amendRepairedFile` (src/merge/merge-repair.ts) own the diff read, the plan seam and the amend-and-restore tail, and src/merge/merge-stray-placeholders.ts is the live-file precedent (own module, `addedLineRanges` imported from the archive module, the `readRegularTextOrNull` lstat gate of INV-G3, "a failed repair never blocks a merge"); the identity is the scan's exactly — `entryKey`, `seriesPart` and `partKey` in src/backlog/backlog-parts.ts, the two identity functions `duplicatePlannedEntries` (src/backlog/backlog-structure.ts) pushes each entry into, over the fence-aware `actionableEntryRanges(md, "Planned")` walk (src/backlog/backlog-index-data.ts) whose bare section titles the FINISHED_ARCHIVES rows use; PLANS.md's `## Done` and BUGS.md stay out of scope — the archive repair covers the finished sections, the scan covers `## Planned`, and no live-vs-live duplicate incident is recorded for the others; independent of both waiting entries — the scan is test-only and this repair is src-only, sharing nothing but the docs/invariants.md appends, and the fakes-catalog entry shares no file at all))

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
