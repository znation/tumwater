# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Failures view's flake-quarantine card's per-row View button's ask to the very handleQuarantineShow the live server routes to — a new test drives the report-view rig's View arm over a seeded repo root (the first click on a row fetches its detail and opens it under the row, a second click on the open row collapses it without fetching, and a first click on another row closes the open one and opens that), records the fetched URL, feeds it through fakeReq into handleQuarantineShow's real three-argument form, asserts the served documents — the 200 hit carrying renderQuarantineDetail's text with the served position and test, and the 200 ok:false miss naming the absent test — and answers each served document back into the rig's getJson stand-in, so the real quarantineViewClick paints the served detail text as the opened row's body and the miss as its error line — so a one-sided path, query-field, served-field or ok/message rename reddens this file instead of silently deadening the row's View control (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Failures-view quarantine-read surface: the client half is pinned in test/gui-client-report.test.ts's quarantineCardHtml and release-arm tests — the card renders a View button per row and the release arm drives postAction against stand-ins, but the View arm's fetch is never fed into a handler — the GET render join in test/gui-client-failures-payload.test.ts joins /api/failures to the view's fetch path, the POST twin's seam join in test/gui-client-failures-release-payload.test.ts joins /api/quarantine-release to handleQuarantineRelease, the handler's seeded-root shapes in test/gui-quarantine.test.ts, and the route's static existence in test/docs-cli-reviews-quarantine.test.ts — but no test feeds the View button's recorded fetch into handleQuarantineShow or answers the served document back into the rig; a grep of "/api/quarantine-show" across test/*payload*.test.ts finds no match — the only gui route without a payload-join test — and across test/ at main 02074e4a5 finds the path only in docs-cli-reviews-quarantine, gui-client-report, gui-report, quarantine-render and gui-quarantine, never in a *payload* test; test-only — creates test/gui-client-quarantine-view-payload.test.ts and edits no src or existing test file; shares no file with the reset-counters and abort payload-join entries (each creates its own new test file), so the changes merge in any order; re-read the View arm's per-row fetch, the shared detailBodyHtml renderer's text/error read, handleQuarantineShow's seeded-root forms and the report-view rig's getJson injection at implementation time because main moves)

**Goal.** The Failures view's flake-quarantine card paints each row a View button whose first click fetches the row's detail from GET /api/quarantine-show?test=<path> and opens it under the row, and whose second click on the open row collapses it without fetching; the fetched body is kept in module state so a repaint paints it again without a second read. Both halves are pinned in isolation — test/gui-client-report.test.ts renders the card and drives the release arm against stand-ins, test/gui-client-failures-payload.test.ts joins the view's /api/failures fetch to handleFailures, test/gui-client-failures-release-payload.test.ts joins the Release button's POST to handleQuarantineRelease, and test/gui-quarantine.test.ts pins the handlers' seeded-root shapes — but nothing feeds the View button's recorded fetch into the very handler the route table names (handleQuarantineShow, "GET /api/quarantine-show" in src/gui/gui-routes.ts), or answers the served document back into the rig. A path-string rename in the arm's fetch URL, a `test`-query-field rename in the handler's read, a `text`-field rename in the served hit, or an `ok`/`message` rename in the served miss ships green while the View control deadens, opens an empty row, or paints "undefined" where the served detail belongs. This entry is the join: recorded fetch URL → real handler → served document → painted detail.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-quarantine-view-payload.test.ts mirrors test/gui-client-failures-release-payload.test.ts's rig — the report-view module chain (GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS, GUI_CLIENT_REPORT_CHART_JS) plus the core region defining the shared detailBodyHtml renderer (src/ui/gui/gui-client.ts: it paints body.text in a `<pre class='mono'>` on a hit and body.error in an empty-state div otherwise, so the rig includes the real renderer, not a stand-in) — with a record-and-answer getJson stand-in (the getJson injection the failures-payload test uses, extended to record the fetched path and resolve with a per-phase mutable serve document). The rig drives the View button's click through the card's click delegation (the `[data-action='quarantine-view']` branch in gui-client-report-views.ts's wireClicks region, which calls quarantineViewClick with `(path) => getJson(path)` and fetchView as the repaint) against a seeded root (the quarantineSeed shape the failures-payload test uses: test/A.test.ts old enough to quarantine, in the { tests: [...] } shape loadQuarantine reads, written via writeFileDeep at quarantinePath). The recorded URL is fed through fakeReq into handleQuarantineShow's real three-argument form (q, res, root — imported from the gui-endpoint-commands barrel) over the same seeded root, and each served document is answered back into the getJson stand-in so the real quarantineViewClick paints it. The handler's three contract sentences are hand-written from its sendJson/badRequest calls, never copied from a response the code under test produced.

**Acceptance.** Given the seeded root with test/A.test.ts quarantined: (1) the first View click on that row records exactly one fetch to "/api/quarantine-show?test=test%2FA.test.ts" (the encoded test path) and posts nothing; feeding that URL through fakeReq into handleQuarantineShow serves 200 { position, test, text }; answering the served document into the rig opens the row and the opened row's `<pre class='mono'>` block holds the served `text` (renderQuarantineDetail's output) verbatim — so renaming the arm's path, the `test` query field, or the served `text` field reddens this file. (2) A second View click on the open row collapses it (the detail block is gone after the repaint) and records no second fetch. (3) A View click on a second quarantined row closes the first and opens the second (one row open at a time), recording one fetch for the newly opened row. (4) A View click whose served answer is the miss document 200 { ok: false, message: "not in the flake quarantine: <test>" } opens the row and the empty-state block holds the served miss message — so renaming the served `ok` or `message` field reddens this file. (5) The handler's 400 (missing/empty `test`) arm stays pinned in test/gui-quarantine.test.ts — the client arm disarms on an empty `data-test` before fetching, so the join does not feed a 400 ask.

**Anchors verified at main 02074e4a5.** The arm — quarantineViewClick and the `[data-action='quarantine-view']` click branch in src/ui/gui/gui-client-report-views.ts (the card's quarantineCardHtml renders the View button per row); the shared renderer — detailBodyHtml in src/ui/gui/gui-client.ts (reads body.text / body.error); the handler — handleQuarantineShow(q, res, root) in src/gui/gui-quarantine-commands.ts (barrelled into src/gui/gui-endpoint-commands.ts, routed as "GET /api/quarantine-show" in src/gui/gui-routes.ts), reading q.get("test"), loadQuarantine/quarantineRows/quarantineEntryAt/renderQuarantineDetail from src/review; the route's lookup key in src/gui/gui-routes.ts; the rig idioms — clientRegion/reportFormatStubs/identityMarkdown/errorPanelDiv/noopClickClosest/noopStore/noopMarkActive/byId (test/helpers/gui-client-scope.ts), captureJson/fakeReq (test/fakes/fake-res.ts), makeRepo (test/fixtures/repo-fixtures.ts), writeFileDeep (test/helpers/write-file-deep.ts), quarantinePath (src/paths.ts), loadQuarantine (src/review/known-flakes.ts) — and the release twin's rig (test/gui-client-failures-release-payload.test.ts) and the failures GET render join's getJson injection (test/gui-client-failures-payload.test.ts) as the shapes to mirror.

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
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
