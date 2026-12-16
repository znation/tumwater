# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Review as a run, part 3/5: a reviewer's fix lands as an ordinary pinned change of its runner, and the reviewer-fix landing path and the pipeline's review slot are deleted (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "What goes away"; requires Review as a run part 2d/5 landed; touches src/merge/merge-pins.ts src/merge/merge-drain.ts src/merge/merge-pipeline.ts src/merge/merge-post-review-fix.ts src/merge/merge-post-review-drain.ts src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/paths.ts docs/invariants.md test/merge-pins.test.ts test/merge-drain.test.ts test/post-merge-review.test.ts)

**Goal.** Delete the second copy of the merge path. A reviewer's fix should get the same pin
sync, gate pre-check, merge, merged-tree check and conflict resolution as any role's change,
instead of the bespoke landing in src/merge/merge-post-review-fix.ts.

**Approach.**
- The review run commits the fix in its slot as `commitReviewerFix` does today and leaves it at
  `refs/tumwater/review-fix/<sha>`. The merge drain lists those refs as pins beside
  `refs/tumwater/merge/<role>`, attributed to the runner that made the fix, ordered by commit date
  with the rest. A runner may hold one authored pin and one review-fix pin at once.
- On `merged`, settle the entry `fixed` with the landed sha and queue the fix's own review, as
  `settleMergedReviewerFix` does today. On a gate rejection, keep the entry open with its
  `finding`, count one failure (filing at `POST_REVIEW_FAILURE_LIMIT`), and delete the ref, so a
  fresh review run tries again (INV-BT8's guarantee on the ordinary path). A pin whose entry was
  accepted or dropped meanwhile is dropped unmerged.
- Delete `mergeReviewerFix` and its phases, `MergePipeline.postReview`, `InFlightMerge.review`,
  `postReviewWorktreePath` and its housekeeping, and the drain module if nothing is left in it.
  Keep the review-fix ref name.
- Rewrite INV-BT8 and INV-BT10 in docs/invariants.md to bind the ordinary gate and merge path.

**Acceptance criteria.**
- A test lands a review run's fix through the ordinary merge drain while the same runner's own
  authored change is pinned, and both merge.
- A test shows a fix rejected by the gate pre-check leaves its entry open with `finding` and
  `failures: 1`, no review-fix ref, and the entry reviewable again.
- `grep -rn "postReviewWorktreePath\|mergeReviewerFix\|p\.postReview" src` prints nothing.
- docs/invariants.md's INV-BT8 and INV-BT10 name only code that exists on the tree they merge
  into.

### Review as a run, part 4/5: the Post-merge reviews card and `tumwater reviews` show which entry is being reviewed, by which runner, for how long (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "What the UI gains"; requires Review as a run part 2d/5 landed; touches src/ui/status-payload.ts src/ui/gui/gui-client-pending-table.ts src/review/post-merge-review-render.ts src/cli/cli-review-commands.ts src/cli/cli-help-text.ts docs/cli.md test/status-payload.test.ts test/gui-client-pending.test.ts test/post-merge-review-render.test.ts test/cli-reviews.test.ts)

**Goal.** The card and the CLI distinguish a review that is running from one that is waiting.
Today their states are waiting, failing, rejected and fixed, because the in-flight review was in
no payload.

**Approach.**
- Add a `reviewing` state, derived from the runners' state (`running` with `phase: "review"` and
  `reviewing: <sha>`), not from the queue file. status-payload.ts adds the runner id and start
  time to each entry under review.
- `postReviewState` and its browser twin rank `reviewing` above `failing` and `waiting`, and
  below `fixed` and `rejected`, which never run. The status label reads `[reviewing — <runner>
  <elapsed>]`. `POST_REVIEW_STATES` and the card's state picker gain `reviewing` in the same
  order.
- `tumwater reviews --status reviewing` filters to it. Document the state in the reviews help
  topic and docs/cli.md.

**Acceptance criteria.**
- The server's `postReviewState` and the browser twin agree on every state in the existing
  pinned-together test, with a `reviewing` case added.
- A status payload test with one runner reviewing entry A and entry B queued shows A as reviewing,
  with its runner and start time, and B as waiting.
- `tumwater reviews --status reviewing --json` lists only the entry under review.

### Review as a run, part 5/5: retire the post-merge review's own transient backoff for the reviewer's team hold, and move the docs and invariants to the run (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "Risks and how the parts handle them"; requires Review as a run part 3/5 landed; touches src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/review/post-merge-review-render.ts src/ui/gui/gui-client-pending-table.ts docs/invariants.md docs/how-it-works.md test/post-merge-review.test.ts)

**Goal.** One backoff for a reviewer whose provider is failing: the team hold that the reviewer's
failed run already stamps. Since part 2 gates review runs on `reviewHeldNow`, the per-entry clock
is redundant.

**Approach.**
- Delete `notBeforeMs`, `consecutiveTransientFailures` and `reviewBackoffMs`. `unreviewed` stops
  reading the clock. The transient arm keeps the entry queued, uncounted and unfiled (INV-BT5)
  and records `lastFailure`.
- `parsePostReview` ignores the two retired fields on read, so the next write drops them from an
  older file.
- Rewrite INV-BT5, INV-BT6, INV-BT7 and INV-BT9 to bind where the behavior now lives (the
  reviewer hold, the review run's fold, the run's abort path). Retire or merge any INV-BT entry
  whose binding no longer exists. Re-read docs/how-it-works.md's review and restart paragraphs
  for any remaining mention of a review slot or a review that a restart stops separately.

**Acceptance criteria.**
- A test shows a transient-failed review is not re-run while the reviewer hold is on and is
  re-run once it lifts, with `failures` unchanged.
- A queue file carrying `notBeforeMs` and `consecutiveTransientFailures` reads cleanly and is
  rewritten without them.
- `grep -rn "notBeforeMs\|consecutiveTransientFailures\|reviewBackoffMs" src docs` prints only
  the parse-tolerance line and its comment.
- plans/review-as-run.md's header block gains `· landed` after its audit clause.

### Feed the dashboard's real statusPayload output into its browser render regions: a new test seeds a fixture repo, builds the payload statusPayload emits, runs the sidebar, alerts, stats, roles-table, backlog and activity regions over it through clientScope with the fake-DOM stand-ins the gui-client-*.test.ts files already build, and asserts the painted elements carry the payload's own values — so a field the page reads renamed or dropped in src/ui/status-payload.ts reddens a test instead of silently degrading the dashboard (planned 2026-12-15 by the plan role; standalone — no sibling series; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui and their tests — part 4/5's two src/ui touches are src/ui/status-payload.ts and src/ui/gui/gui-client-pending-table.ts, files this entry reads through but never edits, and the entry adds one new test file editing none — and of the queue siblings, the archive entry takes test/backlog-archive.test.ts and the archive stanza while the revert/land sibling merged as 6919893be during this entry's planning, so no waiting entry shares a file with this one; a PLANS-DONE grep for "render region", "payload contract" and "clientScope" finds no finished plan feeding the real payload into a render region — the keys-only family pins help stanzas to CLI --json payloads, the docs-pin family pins docs/cli.md rows to code, test/gui-client.test.ts pins the view-model's rule copies against hand-built payloads, and test/gui.test.ts pins the served /api/status document to the CLI's statusPayload output — none joins the payload to the page's render path; anchors verified at main 89495badf and unchanged at the rebuild base — statusPayload's signature (src/ui/status-payload.ts), the sidebar, alerts and stats regions and their field reads — renderSidebar's d.disk.holdGB, renderAlerts's d.build.stale and pageAlerts(d, offline), renderStats's figures — (src/ui/gui/gui-client-team.ts), the roles-table region's renderRoles (src/ui/gui/gui-client-roles.ts), the backlog region's renderBacklog (src/ui/gui/gui-client-backlog.ts), the activity region's renderFeed (src/ui/gui/gui-client-feed.ts), clientScope/clientRegion/sidebarScope and the iconStub stand-in (test/helpers/gui-client-scope.ts), the hand-built-payload pattern the sibling region tests use (test/gui-client-team.test.ts's renderStats seeds and test/gui-client-boot.test.ts's stubbed refresh with `{ roles: [] }`), the eventItems-only statusPayload read (test/gui-endpoints.test.ts), the served-document-identity pin (test/gui.test.ts), the fixture seeding a payload test uses — makeRepo, initProject, writeEvents, writeBacklogFile and freshRunnerState/saveRunnerState as test/status-payload.test.ts's fixtures use them (test/fixtures/repo-fixtures.ts, test/fixtures/log-fixtures.ts, src/runner/runner-state.ts) — and rolePhase's phase labels (src/ui/status-model.ts))

**Goal.** The dashboard's two halves are each tested but never joined. The server side —
statusPayload (src/ui/status-payload.ts) — is pinned by test/status-payload.test.ts and
test/status-data.test.ts, and test/gui.test.ts pins the served /api/status document to exactly
that payload plus the server's own build field. The browser side — the render regions that read
the payload (renderSidebar, renderAlerts and renderStats in src/ui/gui/gui-client-team.ts's
sidebar, alerts and stats regions, renderRoles in src/ui/gui/gui-client-roles.ts's roles-table
region, renderBacklog in src/ui/gui/gui-client-backlog.ts's backlog region, renderFeed in
src/ui/gui/gui-client-feed.ts's activity region) — is exercised region by region by the
gui-client-*.test.ts files through test/helpers/gui-client-scope.ts's clientScope, always with
hand-built payload literals. No test feeds the real payload into a render region:
test/gui-client-boot.test.ts's poll path runs with the render functions stubbed and a hand-built
`{ roles: [] }`, and test/gui-endpoints.test.ts reads statusPayload only to pin the eventItems
projection. So a top-level or row field the page reads — a role row's fields, d.running,
d.paused, d.build.stale, d.disk.holdGB, d.alerts, d.eventItems — renamed or dropped in
status-payload.ts keeps every test green while the dashboard silently degrades: boot's own render
t try/catch logs "tumwater: render failed" and keeps the last good frame, so the user sees stale
or missing panels and nothing in the suite reddens. The brief names the dashboard the team's
observability surface; this entry is the GUI analogue of the keys-only family's contract pins —
one seam, measured from both sides.

**Approach.** One new test file, test/gui-client-payload.test.ts (node:test and
node:assert/strict, offline, no real model).
- **The seed.** A fixture repo seeded the way test/status-payload.test.ts's own fixtures do —
  makeRepo and initProject from test/fixtures/repo-fixtures.ts, runner state written through
  src/runner/runner-state.ts's freshRunnerState/saveRunnerState, events through
  test/fixtures/log-fixtures.ts's writeEvents, backlog entries through writeBacklogFile — with a
  live team carrying roles in distinct phases, at least one standing alert condition, one
  finished and one open backlog entry, and a few events of distinct kinds.
- **The run.** Build the real payload once (`const d = await statusPayload(repo, now)`), then
  run the sidebar, alerts, stats, roles-table, backlog and activity regions through clientScope
  with `d` as the payload and the fake-DOM stand-ins the sibling gui-client-*.test.ts files
  already build for those regions (clientScope's inject, iconStub, the sidebarScope pattern).
  renderTeam itself sits outside the marked regions and dispatches to the four region functions
  (renderStats, renderRoles, renderBacklog, renderFeed); the test reaches its inputs through
  those functions rather than adding a region marker.
- **The assertions.** Observable outcomes read from the payload's own values: one role row per
  payload role whose phase label equals what src/ui/status-model.ts's rolePhase computes for that
  row; one alert element per payload alert keyed by its key; one feed row per eventItem naming its
  type; the backlog region's rows and the stats region's tiles equal to the payload's figures.
  Every assertion reads a named payload field, so renaming or dropping that field in
  status-payload.ts fails the test — the drift guard is field-derived assertions, not a snapshot.
- **Drift handling.** No src change is planned: the regions' field reads spot-checked at planning
  (renderTeam's d.roles/d.running/d.paused, renderSidebar's d.disk.holdGB, renderAlerts's
  d.build.stale) match keys the payload carries. If the implementer's first run surfaces a real
  mismatch, the fix goes to the drifting side — the payload field or the render region — in the
  same change, and the commit body names the field and the side.

**Files touched.** test/gui-client-payload.test.ts (new). No src, docs or fixture file changes
expected; a seeding helper grows only if the existing fixture helpers do not cover a condition the
test needs, and only under test/. No docs/invariants.md edit: the entry adds no product guarantee
— it pins existing behavior harder — and the new file joins the gate's test discovery through
dist/test like every test file, with no POLICY_SCANS membership (it is not a repo-wide scan).

**Acceptance criteria.**
- The new test runs green offline through the project's build and check: given the seeded fixture
  repo, the real statusPayload output renders through the sidebar, alerts, stats, roles-table,
  backlog and activity regions without a thrown error, and the painted elements carry the
  payload's own values — one role row per payload role with the phase label rolePhase computes
  for it, an alert element per payload alert by key, a feed row per eventItem by type, and the
  backlog region's rows and the stats region's tiles equal to the payload's figures.
- Renaming any payload field the regions read (say `running`) in src/ui/status-payload.ts fails
  the new test — a row or figure reads undefined and its assertion fails — where today every test
  stays green.
- No existing test is edited and no src behavior changes: the gui-client-*.test.ts,
  status-payload, status-data and gui suites pass untouched alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the field and the side fixed.

### Feed the dashboard's real /api/history output into its History view's render regions: a new test seeds a fixture history repo, serves the document handleHistory emits through captureJson, runs the History view's fetch path and the history-table and history-summary regions over it through clientScope with the fetch stand-in returning that served document, and asserts the painted table rows, summary rows and window note carry the document's own values — so a field the page reads renamed or dropped on RunRow or in the endpoint's summary fold reddens a test instead of silently degrading the History view (planned 2026-12-15 by the plan role; standalone — no sibling series; sibling of the in-flight dashboard payload-to-render entry, which takes test/gui-client-payload.test.ts (new) and joins statusPayload into the sidebar, alerts, stats, roles-table, backlog and activity regions — this entry takes a different new test file joining handleHistory's served document into the History view, and edits no shared file; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui/status-payload.ts and src/ui/gui/gui-client-pending-table.ts — files this entry never touches; the server side is pinned in-process and the browser side with hand-built payloads, and no test joins them: test/gui-endpoints.test.ts drives handleHistory over fixture repos but its pins are structural — its rows type is Parameters<typeof summarizeRunRows>[0] and its summary assertions deepEqual the shared collector's own output — and test/cli-history.test.ts's --json pin deepEquals readRunRows' output against itself, so a renamed RunRow field reddens neither; test/gui-client-history.test.ts runs the view module on hand-built fetch payloads, and a PLANS-DONE grep for "render region", "payload contract" and "gui-client-history" finds no finished plan feeding a served history document into a render region; anchors verified at main 85b6de68 — handleHistory's count shape (rows + the additive summary/modelSummary fold) and window shape (rows, covered, note) with historySummaryFields (src/gui/gui-history-endpoints.ts), RunRow, summarizeRunRows, summarizeRunRowsByModel, historyClass, readRunRows and readRunRowsSince (src/history/history-data.ts), fetchHistory's field reads — d.rows, d.summary.roles, d.modelSummary.models, d.note — and historyTableHtml/summaryTableHtml's row-cell reads inside the history-table and history-summary region markers (src/ui/gui/gui-client-history.ts), captureJson and fakeReq (test/fakes/fake-res.ts), seededHistoryRepo and seedWindowedHistory (test/fixtures/history-fixtures.ts), writeEvents (test/fixtures/log-fixtures.ts), clientScope/clientRegion/iconStub and the view-module evaluation pattern test/gui-client-history.test.ts uses (test/helpers/gui-client-scope.ts), and SPARSE_WINDOW_NOTE (src/events/event-window.ts))

**Goal.** The dashboard's History view is the browser's run-history observability surface, and its
two halves are each tested but never joined. The server side — handleHistory
(src/gui/gui-history-endpoints.ts) — serves RunRow objects read through readRunRows/readRunRowsSince
plus the additive summary and modelSummary folds; test/gui-endpoints.test.ts pins the served
document in-process, but its assertions are structural: the rows type is
`Parameters<typeof summarizeRunRows>[0]` and the summary is deepEqual'd against the shared
collector's own output, and test/cli-history.test.ts's `--json` pin deepEquals readRunRows' output
against itself — a RunRow field renamed in src/history/history-data.ts keeps both green. The
browser side — fetchHistory and the history-table and history-summary regions in
src/ui/gui/gui-client-history.ts — is exercised by test/gui-client-history.test.ts through
clientScope, always with hand-built payload literals. So a field the page reads — a row's `role`,
`run`, `result`, `model`, `durationMs` or its usage figures, the summary's `roles` entries — renamed
or dropped keeps every test green while the History view silently degrades: fetchHistory's guards
turn a renamed field into a silent fallback (`d && Array.isArray(d.rows)` empties the table, `d.summary
&& Array.isArray(d.summary.roles)` nulls the summary so the toggle falls back to the table), and the
row cells read the fields by name, so the user sees an empty table, missing rows or dash cells and
nothing in the suite reddens. This entry is the GUI analogue of the keys-only family's contract pins
and the sibling of the queued dashboard payload-to-render entry: one seam, measured from both sides.

**Approach.** One new test file, test/gui-client-history-payload.test.ts (node:test and
node:assert/strict, offline, no real model).
- **The seed.** seededHistoryRepo() from test/fixtures/history-fixtures.ts — the feature role's
  paired run #7 with usage, the clean role's usage-less run #3, and the bugfix role's run #9 whose
  run_start was never logged (its duration renders as an em dash) — for the count shape, and
  seedWindowedHistory for the window shape, both through writeEvents (test/fixtures/log-fixtures.ts).
- **The serve.** Build the served documents the way test/gui-endpoints.test.ts does: captureJson
  from test/fakes/fake-res.ts around handleHistory (imported from src/gui/gui-endpoints.js) over
  the seeded repo — "?n=50&summary=1" for the count-plus-summary shape, and a "?sinceMs=…" ask with
  "&summary=1" over seedWindowedHistory for the window shape carrying covered and note.
- **The run.** Evaluate GUI_CLIENT_HISTORY_JS through clientScope the way
  test/gui-client-history.test.ts evaluates the view module — the ESC_LINE, CAPITALIZE_LINE and
  TIMESPAN_LINE stand-ins, iconStub, clientRegion("history-table") and
  clientRegion("history-summary") — with the fetch stand-in returning the served document for the
  ask historyQuery builds, then drive fetchHistory and the Summary and Models modes.
- **The assertions.** Observable outcomes read from the served document's own values: one painted
  table row per served row naming that row's role label, "#run" number, model cell, duration cell
  (the em dash for the start-missing row) and usage figures derived from that row's own tokens and
  costUsd; the summary table's rows equal to the served summary.roles entries' own figures and the
  models rows to the served modelSummary.models entries; the window shape's note carrying the
  served covered/note. Every assertion reads a named field of the served document, so a rename or
  drop in RunRow or in the endpoint's fold fails the test — the drift guard is field-derived
  assertions, not a snapshot.
- **Drift handling.** No src change is planned: the row-cell reads spot-checked at planning
  (historyTableHtml's r.role/r.run/r.model/r.durationMs and the usage cells, summaryTableHtml's
  summary.roles entries) match keys the served RunRow carries. If the implementer's first run
  surfaces a real mismatch, the fix goes to the drifting side — the row field or the render region —
  in the same change, and the commit body names the field and the side.

**Files touched.** test/gui-client-history-payload.test.ts (new). No src, docs or fixture file
changes expected; a seeding helper grows only if the existing fixture helpers do not cover a
condition the test needs, and only under test/. No docs/invariants.md edit: the entry adds no
product guarantee — it pins existing behavior harder — and the new file joins the gate's test
discovery through dist/test like every test file, with no POLICY_SCANS membership (it is not a
repo-wide scan).

**Acceptance criteria.**
- The new test runs green offline through the project's build and check: given the seeded fixture
  repo, the document handleHistory serves renders through the History view's table, summary and
  models paths without a thrown error, and the painted elements carry the served document's own
  values — one table row per served row with that row's role, run, model, duration and usage
  figures, summary and model rows equal to the served summary.roles and modelSummary.models
  entries, and the window shape's note equal to the served note.
- Renaming or dropping any field the view reads (say `durationMs` on RunRow in
  src/history/history-data.ts, or `roles` in the endpoint's summary fold in
  src/gui/gui-history-endpoints.ts) fails the new test — a cell or row reads undefined and its
  assertion fails — where today no test reddens: the CLI --json pin deepEquals readRunRows' output
  against itself, the endpoint pin's rows type is structural and its summary assertions deepEqual the
  shared collector's own output, and the client pin's payloads are hand-built.
- No existing test is edited and no src behavior changes: the gui-client-history, gui-endpoints,
  history-data and cli-history suites pass untouched alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the field and the side fixed.


## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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

## Done
