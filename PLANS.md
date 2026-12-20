# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the qa rotation's menu a completeness gate, and add the read-only `quarantine` surface both December widenings missed — `quarantine` joins `QA_FLOWS` in the repo-free lead group, and a new registered policy scan fails any dispatched command token that sits in neither the menu nor a recorded-reason exclusion (planned 2026-12-19 by the plan role; standalone — `## Planned` holds no other entry, so no waiting entry contends for any file this entry touches; the done 2026-12-13 and 2026-12-14 widenings took src/observer/qa-coverage.ts and test/qa-coverage.test.ts and are archived, and no PLANS-DONE entry names a menu-completeness scan or test/qa-menu-completeness.test.ts — a repo-wide grep for "qa-menu-completeness" finds zero lines; the registration files test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md last moved with 81e16bd5c's runtime-deps/timing-bound registration, whose names sort later in both lists than this entry's slot, and the implementer re-reads all three at implementation time because main moves; no living doc enumerates the menu — the 2026-12-14 done entry's grep for "Flow coverage" and "never exercised" across docs and README found none, so no doc edit))

**Goal.** The qa role's rotation universe is `QA_FLOWS` — the fixed menu `renderCoverageBlock` renders and the qa prompt's "exercise the flow at the top of that list" reads; a name outside it can never be suggested, exercised, or recorded. The two December widenings (done 2026-12-13: the twelve README-named read-only commands; done 2026-12-14: help, version, brief, config, principles — "so the rotation's universe covers every read-only inspection surface") were maintained by hand enumeration, and `tumwater quarantine` — documented in docs/cli.md's Check-state row and Scripting section, read-only in its list form (its read refuses the team workspace but needs no ready repo and prints "flake quarantine is empty" in any directory; merged 2026-10-23 in 562658f04) — sat outside the universe through both, one read-only surface the rotation can never suggest. The gap is the maintenance shape: no mechanical check ties the command table to the menu, so the next missed surface is guaranteed. This entry adds the missed surface and the gate that classifies every command token.

**Approach.**
1. Add `"quarantine"` to `QA_FLOWS` in src/observer/qa-coverage.ts between `"version"` and `"doctor"` — the repo-free lead group: its list read needs no repo and reads one small JSON file, so cheapest-first puts it with `help` and `version`; update the array's doc comment's "the two repo-free names (`help`, `version`) lead" to "the three repo-free names (`help`, `version`, `quarantine`) lead". No logic change: `coverageRows`, `renderCoverageBlock`, `recordFlow`, `readQaCoverage`, `newestExercise` and `qaCoverageStalled` keep their code, so the consumers — `tumwater role qa`'s ledger section, the status badge, the dashboard's team card and the doctor `qa coverage` row — change only in the rows they render. No role-catalog edit: the qa prompt reads the coverage block, which renders from the menu.
2. New test/qa-menu-completeness.test.ts — a repo-wide policy scan in the shape of the family: it imports `DISPATCHED_COMMAND_TOKENS` from src/cli.js (the import test/help.test.ts already makes — cli.ts's main() is process-entry-guarded) and `QA_FLOWS` from src/observer/qa-coverage.js, and holds an `EXCLUDED` map of 18 word tokens to their recorded reasons: `start` (alias of the menu's `run` flow — COMMAND_HANDLERS routes both tokens to startCaseRow), `tick` (the hidden retired-name alias of history's trail form), `acp` (an interactive ACP JSON-RPC session, not a CLI flow — the acp test family and smoke:paseo cover it), `paseo` (a subcommand surface needing --contract — test/cli-paseo.test.ts and smoke:paseo cover it), `notify` (runs the configured notify hook — a diagnostic that spawns the operator's hook, not a read-only surface), `archive` (moves finished entries and commits — a writer), `bug` and `plan` (backlog writers — the operator's steering path; qa's charter files bugs by editing BUGS.md), `wake`/`abort`/`pause`/`resume`/`stop`/`restart`/`reclaim` (team-operation controls — markers or actions on a running team, meaningless on a scratch checkout), and `retire`/`revert`/`land` (team-operation controls needing merged history or role state). Three tests: (a) every non-flag dispatched token (tokens not starting with "-", the split test/help.test.ts's flagTokens already draws) is in QA_FLOWS or the map, failing with the token's name and the fix it owes — add it to the menu or exclude it with a reason; (b) the map holds no stale key (every key a live non-flag token) and no key that QA_FLOWS now menus; (c) every menu name is a live non-flag token or the qualified `run (real)` variant of the `run` token. Flag-shaped aliases (`--version`, `-v`, `--help`, `-h`) stay out of both sides — help.test.ts pins their discoverability, and they alias menued commands.
3. Registration triple (INV-DB1 binds a new repo-wide policy scan to join POLICY_SCANS): add "test/qa-menu-completeness.test.ts" to POLICY_SCANS in test/affected-tests.ts and to the real-tree pin's scans array in test/affected-tests.test.ts, each in the alphabetical slot between "test/live-archive-duplicates.test.ts" and "test/repo-fixtures.test.ts" (the runtime-deps and timing-bound names 81e16bd5c registered sort later in both lists), and extend INV-DB1's Guarantee enumeration in docs/invariants.md with "the qa menu-completeness scan" appended after "plain-terms vocabulary" — leaving the entry's field labels, cited paths and verbatim Pinned-by titles untouched so test/invariants-doc.test.ts stays green. Re-read all three files at implementation time: main moves mid-flight and 81e16bd5c moved them last.
4. Update test/qa-coverage.test.ts's menu pin ("QA_FLOWS mirrors the qa menu, cheapest-first, with the expensive real run last") to the 26-name list with "quarantine" between "version" and "doctor". The never-exercised render pin iterates QA_FLOWS dynamically — no edit. No doc edit: no living doc enumerates the menu.

**Files touched.** src/observer/qa-coverage.ts (`QA_FLOWS` + doc comment), test/qa-coverage.test.ts (menu pin), test/qa-menu-completeness.test.ts (new scan), test/affected-tests.ts (POLICY_SCANS), test/affected-tests.test.ts (pin array), docs/invariants.md (INV-DB1 enumeration). No src behavior change; no new export (`QA_FLOWS` and `DISPATCHED_COMMAND_TOKENS` are both already exported with test users — the exports scan stays green).

**Acceptance criteria.**
1. `QA_FLOWS` equals, in this order: init, status, logs, help, version, quarantine, doctor, report, history, diff, reviews, backlog, questions, issues, salvage, role, guide, completion, brief, config, principles, prompt, reset-counters, gui, run, run (real) — the menu pin's deepEqual passes, and the doc comment names three repo-free leads.
2. The scan passes at the tree's tip: every non-flag COMMAND_HANDLERS token (43 today: 47 table keys minus the four flag-shaped aliases) is menued or map-excluded — 25 menued plus the 18 recorded reasons — every map key is a live non-flag token, no map key is menued, and every menu name is a live non-flag token or `run (real)`.
3. The scan's red direction, verified on a scratch copy: adding a word token to COMMAND_HANDLERS (e.g. `deploy`) with no menu or map classification fails the scan naming the token and the fix it owes; removing a map key whose token is still dispatched fails test (b); restoring the table returns it green.
4. Registration holds: "test/qa-menu-completeness.test.ts" is in POLICY_SCANS and in the pin's scans array, the real-tree pin test passes at the tip (each named scan survives a budget that fits only one file over the real compiled graph), and INV-DB1's enumeration names the qa menu-completeness scan with test/invariants-doc.test.ts green (labels, citations and Pinned-by titles untouched).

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
