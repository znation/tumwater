# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the dashboard server's dispatch-miss answer — the plain-text 404 src/gui/gui-server.ts's startGui answers when the route-table lookup finds no `METHOD path` key — to the contract its own comment states: name the offending target, JSON.stringify-quoted, on every miss shape: a new test fires the real local server and asserts each miss's status, content-type and exact body — `not found: "/nope"` for an unknown path, `not found: "/api/salvage"` for a POST to the GET-only /api/salvage route, naming the path so the operator's flash for a 404ed control keeps the only hint that the path exists and the method failed, and `not found: "http://["` for a raw-socket target the URL parser rejected — the req.url fallback, quoted — then a well-formed GET /api/status answering 200 after all three (planned 2026-12-19 by the plan role; standalone — no sibling series; the dispatch layer's answer surface, complementing the waiting route-contract entry's key-set bind: the route lookup answers every request whose ask the table does not key — a stale client, a renamed route, a probe at a non-/api path — and the miss branch's comment states the whole contract: "name the offending target, JSON.stringify-quoted like every sibling error-answer", plain text rather than sendJson's {error} on purpose because the answer also serves non-/api requests and the client's apiError reads a plain-text 404 body as a bare message, `pathname` null only for a target the URL parser rejected so the body falls back to the raw url, and "a known path with a wrong method lands here too" — yet no test has ever read the body past its prefix: test/gui-server-transport.test.ts's malformed-target test matches only /not found/ and never the quoted target, the content-type or the fallback's value, test/gui-salvage.test.ts's wrong-method fire pins only the 404 status, and a test/ grep for `not found:` finds zero hits — so dropping the JSON.stringify quotes, answering the miss with sendJson's {error} shape, falling back to "/" instead of the raw url, or answering a wrong-method miss without naming the path would ship green while the operator's flash for a 404ed control — "<path> failed: HTTP 404 — not found: \"<target>\"" through the apiError that test/gui.test.ts pins over hand-built bodies — loses the path name that is the only diagnostic; this entry's test file is new (test/gui-server-miss.test.ts), edits no src and no existing test file, and shares no file with the waiting route-contract entry's new test file))

**Goal.** When a request matches no route-table key, the server answers one plain-text 404 whose body names the offending target — the only diagnostic the operator (and the dashboard's flash, through apiError) gets when a control 404s. The miss branch serves three shapes — an unknown path, a known path under the wrong method, a target the URL parser rejected — each naming its target through the same `JSON.stringify(pathname ?? req.url ?? "/")`. A new test fires the real server for all three and pins status, content-type and exact body, then the keeps-serving guard.

**Anchors verified at main 5713b1f78.** The dispatch callback (src/gui/gui-server.ts, startGui's http.createServer listener): `const target = parseRequestTarget(req); const pathname = target?.pathname ?? null;`, the lookup `guiRoutes[`${req.method ?? ""} ${pathname ?? ""}`]`, and the miss branch `res.writeHead(404, { "content-type": "text/plain" }); res.end(`not found: ${JSON.stringify(pathname ?? req.url ?? "/")}`);` under the comment stating the convention. parseRequestTarget (src/gui/gui-gates.ts): `new URL(req.url ?? "", "http://localhost")`, null when the parse throws. The table holds `"GET /api/salvage"` as the sole key for that path (src/gui/gui-routes.ts's buildGuiRoutes), so a POST to it misses. The rig pieces — startLocalGui (test/fixtures/gui-fixtures.ts: startGui on port 0, base URL), makeRepo (test/fixtures/repo-fixtures.ts, over tmpdir) and initProject (src/init/init.js) — the transport test's own seed; the raw-socket fire idiom for a parser-rejected target (test/gui-server-transport.test.ts's "gui answers 404, not 500, for a request target the URL parser rejects" test: net.connect, the `GET http://[ HTTP/1.1` request line, the response collected off the socket).

**Approach.** One new test file, no src edit: test/gui-server-miss.test.ts seeds a temp repo (makeRepo + initProject), starts startLocalGui, and fires each miss shape against the real server — fetch for the unknown path and the wrong-method POST, the transport test's raw-socket idiom for the malformed target — asserting each answer's status, content-type and exact body, then a GET /api/status as the keeps-serving guard. Each expected body is the fire's own target quoted by JSON.stringify, computed from the request the test sends — never from the code under test.

**Acceptance criteria.**
1. Given a GET to an unknown path (/nope), the answer is status 404, content-type text/plain, and body exactly `not found: "/nope"` — the target named, JSON-quoted.
2. Given a POST to /api/salvage, a GET-only route, the answer is status 404, content-type text/plain, and body exactly `not found: "/api/salvage"` — a wrong-method miss names the path: the operator's hint the path exists and the method failed.
3. Given a raw-socket `GET http://[` target the URL parser rejects, the answer is status 404 and body exactly `not found: "http://["` — the req.url fallback, quoted: the pathname-null branch names the raw target, not "/".
4. Given all three misses answered, a following GET /api/status answers 200 — the miss branch answers the bad request only; the server keeps routing.

**A plausible bug this pins.** Replacing JSON.stringify(pathname ?? req.url ?? "/") with the bare pathname fails criteria 1–3 (unquoted bodies). Answering the miss with sendJson(res, 404, { error: … }) fails criteria 1–2's content-type and body pins — the JSON shape the comment refuses. Falling back to "/" instead of req.url fails criterion 3 (body `not found: "/"`). Answering a wrong-method miss without naming the path fails criterion 2.

**Out of scope** (pinned elsewhere, or left as it is): the gate answers before the lookup — 403 cross-origin and rebinding, 401 token, 400 and 413 bodies (test/gui-server-transport.test.ts); the 500 catch and its JSON body (the same file's "gui answers JSON 500 when a handler throws unexpectedly and keeps serving"); the client's apiError reading a plain-text body as a bare detail (test/gui.test.ts's "apiError renders the operator-facing message for every error-body shape" — body-shape-agnostic; criterion 1's body is what it receives from a real miss); the route table's key set against the client's ask literals (the waiting route-contract entry, test/gui-routes-contract.test.ts); query-string handling of routed asks (the salvage tests' ?q= pins).

**Independence and dedupe.** Standalone — creates test/gui-server-miss.test.ts and edits no src and no existing test file. Greps at main 5713b1f78, each classified: `not found:` across test/ finds zero hits — the only miss pins are the transport test's /not found/ prefix match on a parser-rejected target and the salvage test's wrong-method status pin, both above; a 404 content-type assert across test/ finds none (the transport test's text/plain hits are request headers on the origin-gate fires); PLANS-DONE.md's "not found:" finds no entry pinning the miss body — the landed startGui split (2026-11-08) records the 404 body as a region it left unchanged, never a test of it; the waiting route-contract entry is static — extracted literals against table keys, no server fire — and its new test file differs from this entry's. A grep for "gui-server-miss" across PLANS.md, PLANS-DONE.md, test/, src/ and docs/ finds zero lines — the file name collides with nothing. No `requires` clause names this entry.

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
