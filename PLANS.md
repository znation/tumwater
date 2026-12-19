# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the dispatch lookup's exact-key match — a GET that merely extends a registered route's pathname (`/api/statusx`, `/api/status/`, `/api/run/extra`) answers the plain-text 404 miss, not the prefix-matching route's payload, while the registered route itself still answers with an unrelated query attached — a new test fires the real local server and pins the match rule src/gui/gui-gates.ts's parseRequestTarget comment states ("Routing compares the exact pathname, never the raw target") (planned 2026-12-19 by the plan role; standalone — no sibling series; the dispatch layer's match surface, complementing the landed dispatch-miss entry: that entry pins how a miss answers — status, content-type and the JSON.stringify-quoted target body across three miss shapes — while this entry pins which requests land on the miss branch at all; of the comment's two recorded matching bugs only the query side was pinned before this entry — test/gui-server-api.test.ts fires /api/history?role=clean, ?n=500 and ?sinceMs=… for 200 handler payloads — while the exact-match side is not: no test fires a path that merely extends a registered route's pathname, a test/ grep for suffix extensions, segment extensions and trailing-slash variants of registered /api paths finds zero hits — re-checked against main 53a72f791, whose new test/gui-server-miss.test.ts fires only /nope, a POST to /api/salvage and GET /api/status — and a lookup that regressed from the exact key `guiRoutes[`${req.method} ${pathname}`]` to prefix matching would route /api/statusx to the status handler's 200 payload and ship green — the failure mode the comment records ("a startsWith on req.url answered ANY path prefixing a route"); this entry's test file is new (test/gui-route-match.test.ts), edits no src and no existing test file, shares no file with the dispatch-miss entry's test file (test/gui-server-miss.test.ts), and asserts status codes only on the miss side — the body shape is the sibling entry's landed contract, so the two share no criterion and neither's outcome bears on the other))

**Goal.** Dispatch is a single exact-key lookup: src/gui/gui-server.ts's startGui request listener reads `guiRoutes[`${req.method ?? ""} ${pathname ?? ""}`]`, and the table's keys are the exact `METHOD path` strings src/gui/gui-routes.ts's buildGuiRoutes stores. src/gui/gui-gates.ts's parseRequestTarget docblock records the two matching bugs this shape fixes — a startsWith on the raw target answered ANY path prefixing a route, and an equality check on the raw target missed query strings on exact routes — and states the fix: "Routing compares the exact pathname, never the raw target." Of the two, only the query side is pinned (test/gui-server-api.test.ts's history fires); the exact-match side is not, so a regression to prefix matching — the bug the comment records — ships green while any path that prefixes a route answers that route's payload.

**Anchors verified at main 53a72f791.** The dispatch — src/gui/gui-server.ts's startGui http.createServer request listener: `const target = parseRequestTarget(req); const pathname = target?.pathname ?? null;` then `const route = guiRoutes[`${req.method ?? ""} ${pathname ?? ""}`];`, the else branch writing the plain-text 404. The table — src/gui/gui-routes.ts's buildGuiRoutes holds "GET /api/status" and "GET /api/run" among its `METHOD path` keys. The comment — src/gui/gui-gates.ts's parseRequestTarget docblock. The existing pins — test/gui-server-api.test.ts's history query fires; test/gui-server-transport.test.ts's GET /api/status 200 fire and its malformed-target 404/401 fires; test/gui-routes-contract.test.ts binds the client's ask literals to the table's keys statically (no server fire, no near-miss path); test/gui-server-miss.test.ts fires /nope, a POST to /api/salvage and GET /api/status for the body contract (no near-miss path). The fixture — test/fixtures/gui-fixtures.ts's startLocalGui, and the seed idiom test/gui-server-api.test.ts's first test uses: makeRepo + initProject + freshRunnerState saved with saveRunnerState, so the status route answers a 200 payload.

**Approach.** One new test file, no src edit: test/gui-route-match.test.ts starts the real local dashboard server in the gui-server-api.test.ts idiom (makeRepo + initProject + the runner-state seed + startLocalGui, fetch fires, server.close() in finally) and asserts status codes only — the miss body shape is the dispatch-miss entry's landed contract, not this entry's.

**Acceptance criteria.**
1. Given a GET to a path that merely extends a registered route's pathname — `/api/statusx` (suffix extension of `/api/status`), `/api/status/` (trailing-slash variant), `/api/run/extra` (segment extension of `/api/run`) — the answer is status 404, not the prefix-matching route's 200 payload; each assertion failure names the offending path. A lookup regressed to prefix matching answers 200 to each of these.
2. Given a GET to a registered route with an unrelated query attached — `/api/status?x=1` — the answer is status 200: the query is not part of the lookup key. A lookup keyed on the raw target with the query included answers 404 here.

**A plausible bug this pins.** Replacing the exact-key lookup with a prefix scan — walking the table's keys and dispatching on the first key whose path prefixes the request pathname — routes `/api/statusx` to the "GET /api/status" handler: criterion 1 fails on all three fires (a 200 status payload where 404 is expected). The inverse mutation — keying the lookup on the raw target including the query — 404s `/api/status?x=1`: criterion 2 fails.

**Out of scope** (pinned elsewhere, or left as it is): the miss body — status, content-type, the JSON.stringify-quoted target — is the landed dispatch-miss entry's contract (test/gui-server-miss.test.ts), and this entry asserts status codes only, sharing no criterion with it; the gates answer before the lookup — the 403 rebinding Host, 401 token and 403 cross-origin answers are pinned by test/gui-server-transport.test.ts and test/gui-token.test.ts; parser-rejected targets are pinned by the transport tests' 404/401 fires; the client's ask literals ↔ table key-set bind is pinned by test/gui-routes-contract.test.ts.

**Independence and dedupe.** Standalone — creates test/gui-route-match.test.ts, edits no src and no existing test file. Grep confirms the capability is absent: no test fires a suffix-extension, segment-extension or trailing-slash variant of a registered /api path (test/ grep for those shapes finds zero hits, re-checked against main's new test/gui-server-miss.test.ts); PLANS-DONE.md's grep for near-miss/prefix/pathname/trailing-slash plans finds no match-rule plan — the hits are the route-contract entry's client-side open-prefix builders (the `"/api/" + resource` and `"/api/salvage-" + action` concatenations — static key checks, no server fire), the dispatch-miss entry's `pathname`-null mention, and unrelated text; the dispatch-miss entry (landed, archived in PLANS-DONE.md) covers the miss's answer body, not the match rule. No requires clause: no file or behavior overlap with any waiting entry.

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

## Done
