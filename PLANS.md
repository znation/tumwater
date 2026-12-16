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

### Feed the dashboard's real /api/report output into its Usage view's render regions: a new test seeds a fixture repo with an event log and dated backlog headings, serves the documents handleReport emits through captureJson in the team day form, the role-scoped day form and the trailing-window markdown form, runs the Usage view's fetch path and the report-summary, report-totals and report-chart regions over each served document through clientScope with the fetch stand-in returning it, and asserts the painted stat tiles, totals paragraphs, chart blocks and scope/window notes carry the documents' own values — so a field the page reads renamed or dropped on ReportData or ReportTotals reddens a test instead of silently degrading the Usage view (planned 2026-12-15 by the plan role; standalone — no sibling series; sibling of the in-flight dashboard history payload-to-render entry, which takes test/gui-client-history-payload.test.ts (new), and of the merged dashboard statusPayload entry, which took test/gui-client-payload.test.ts — this entry takes a different new test file joining handleReport's served documents into the Usage view, and edits no shared file; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui/gui/gui-client-pending-table.ts and their tests — files this entry never touches; the server side is pinned twice but neither pin joins the served document to the browser: test/gui-report.test.ts's in-process /api/report fetch deepEquals the served JSON against collectReport's own output for the same root/days, and test/gui-endpoints.test.ts's "handleReport serves seeded usage as JSON" pins a hand-written structural slice (series date/tokensOut/commits/featuresDone/costByRole and the totals fields it types) — fields the Usage render reads that neither pin names (the promptTokensByRole/cacheReadTokensByRole/preEditPromptTokensByRole/failedRunsByRole series maps, heldByGateMs/heldByRoleCapMs/heldByProviderMs, notionalCostUsd, mergeRuns, from/to/coversFullWindow, role, and the since form's markdown fold) can be renamed or dropped with both pins green while fetchReport's render path degrades silently; the browser side runs on hand-built literals — test/gui-report.test.ts's sparse-window and scoped-render tests and test/gui-client-report.test.ts's region tests feed mkReport/hand-written report objects to fetchReport — and a PLANS-DONE grep of "handleReport" beside "render region" and "payload-to-render" finds no finished plan feeding a served report document into the Usage view's render regions; anchors verified at main 24eae27ab — handleReport's day form (sendJson of collectReport(root, windowDays(q), scope.roles)) and since form (sendJson of { markdown: renderSinceReportMarkdown(collectReportSince(…)) }) (src/gui/gui-report-endpoints.ts), ReportData and ReportTotals (src/report/report-types.ts), collectReport's return literal (src/report/report-data.ts), the Usage view's field reads — reportSummary's d.totals/d.days/d.series map loop, heldByGatesText/heldByRoleCapsText/heldByProviderHoldsText over d.totals.heldByGateMs/heldByRoleCapMs/heldByProviderMs, reportTileList/reportTotalsParagraphs/reportScopeNotes over d.role/d.from/d.to/d.coversFullWindow/d.markdown and the chart builders' series reads (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-client-report-views.ts, src/ui/gui/gui-client-report-chart.ts), captureJson and fakeRes (test/fakes/fake-res.ts), the serveReport captureJson pattern and its seeded-usage seed (test/gui-endpoints.test.ts), the atNoon/dayKey oracles, the writeLogLines seed and the full region chain with its stand-ins the sparse-window test uses (test/gui-report.test.ts, test/helpers/oracles.ts, test/fixtures/log-fixtures.ts, test/fixtures/repo-fixtures.ts), reportFormatStubs/workSplit/identityMarkdown/errorPanelDiv/byId and clientScope/clientRegion (test/helpers/gui-client-scope.ts), and writeBacklogFile (test/fixtures/repo-fixtures.ts))

**Goal.** Close the last unjoined GUI payload seam of the family: prove the Usage tab paints the
document /api/report actually serves, so a renamed or dropped ReportData/ReportTotals field the
page reads reddens a test instead of silently degrading the view.

**Approach.**
- New test file test/gui-client-report-payload.test.ts, test-only. Seed one fixture repo the whole
  file shares: makeRepo + initProject, writeLogLines of run_end events across two roles with
  explicit atNoon timestamps and tokens/costUsd figures, plus merged events carrying commits, and
  dated `## Done` PLANS.md and `## Fixed` BUGS.md headings so the featuresDone/bugsFixed tallies
  have values (the seed shape test/gui-report.test.ts's "gui /api/report serves collectReport's
  JSON" and test/gui-endpoints.test.ts's serveReport use).
- Serve three documents from the same repo through captureJson((res) =>
  handleReport(new URLSearchParams(query), res, repo)): "?days=1" (team day form),
  "?days=1&role=feature" (scoped day form), "?sinceMs=86400000" (trailing-window markdown form).
- For each day-form document, evaluate the chain the existing Usage render tests use (ESC_LINE,
  panel-build, GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS)
  through clientScope with the same stand-ins those tests build (byId elements for
  report/usagebody/usagewindow, reportFormatStubs, workSplit, renderMarkdown: identityMarkdown,
  icon: iconStub, errorPanel: errorPanelDiv, the noop store/recall/markActive stand-ins), with
  getJson returning the served document; call fetchReport() and assert against the painted
  innerHTML.
- Every assertion expects the seed's own figures — the seeded token and cost sums, the role names,
  the commit count, the featuresDone/bugsFixed counts, the document's from → to day keys — never a
  value read back from the served document at assert time.

**Acceptance criteria.**
- `node --test dist/test/gui-client-report-payload.test.js` passes on a clean tree, and each
  served form reddens a distinct assertion: the team document's tiles and chart blocks carry the
  seeded figures and role names; the scoped document paints the six-tile class, the role-scope
  caveat naming the scoped role, and no merge-share paragraph; the since document takes the
  markdown branch — the painted card carries the served markdown's own totals text (the identity
  renderMarkdown stand-in passes it through), and the served markdown itself carries the seeded
  figures the window's arithmetic produces.
- The window note carries the document's own from → to day keys, with the sparse-window caveat
  present exactly when the seeded log's oldest event lies inside the window, per ReportData's
  coversFullWindow contract.
- Mutation check: temporarily renaming one field the render reads in collectReport's return literal
  (e.g. totals.tokensOut) or dropping one series map the chart builders read (e.g.
  promptTokensByRole) reddens this file, and restoring it greens it again — the drift the entry
  exists to catch.
- The change touches only the new test file and PLANS.md: no src, docs or shared test fixture
  edits, and the existing gui-report, gui-client-report and gui-endpoints suites pass untouched
  alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the field and the side fixed.

### Feed the dashboard's real /api/failures output into its Failures view's render regions: a new test seeds a fixture repo with an event log and a quarantine file, serves the documents handleFailures emits through captureJson in the team day form, the role-scoped day form, the trailing-window form and an empty-window form, runs the Failures view's fetch path over each served document with the getJson stand-in returning it, and asserts the painted digest article and flake-quarantine card — rows, warning and evidence lines — carry the documents' own values, including the since form's quarantine card, which no existing pin covers, so a form of the endpoint forgetting the quarantine fold or a field the card reads renamed or dropped reddens a test instead of silently degrading the Failures view (planned 2026-12-15 by the plan role; standalone — no sibling series; sibling of the in-flight dashboard history payload-to-render entry, which takes test/gui-client-history-payload.test.ts (new), of the waiting dashboard report payload-to-render entry, which takes test/gui-client-report-payload.test.ts (new), and of the merged statusPayload entry, which took test/gui-client-payload.test.ts — this entry takes a different new test file joining handleFailures' served documents into the Failures view, and edits no shared file; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui/gui/gui-client-pending-table.ts and their tests — files this entry never touches, and it reads src/review/quarantine-render.ts and src/review/known-flakes.ts without editing them; the two halves are each pinned but no test joins them: test/gui-report.test.ts's in-process /api/failures fetch deepEquals the served day-form markdown against renderFailureMarkdown(collectFailureReport(...))'s own output for the same root/days and deepEquals the day-form quarantine rows against one exact literal, but its WINDOW_DAY_CASES loop asserts markdown alone, so the since form's quarantine fold is unpinned — dropping `quarantine` from handleFailures' since branch keeps every test green while the browser's since path paints no card; the browser side runs on hand-built literals — test/gui-client-report.test.ts's region and release-arm tests feed hand-written { markdown, quarantine } blobs to fetchFailures — and a PLANS-DONE grep for "render region" and "payload-to-render" finds no finished plan feeding a served failures document into a render region; anchors verified at main 7a45d1e8 — handleFailures and its day/since sendJson branches with reportScope, untilMsQuery and windowDays (src/gui/gui-report-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/failures in src/gui/gui-routes.ts), the failures windowView's render — d.markdown with its leading-heading strip through renderMarkdown, and quarantineCardHtml over d.quarantine reading q.warning, q.rows[].test/.detail/.bug — and reportEndpoint's ?days=/?sinceMs= URL shape (src/ui/gui/gui-client-report-views.ts), QuarantineViewRow, quarantineViewRows and quarantineRows (src/review/quarantine-render.ts), QuarantineEntry, loadQuarantine and quarantinePath (src/review/known-flakes.ts, src/paths.ts), renderFailureMarkdown's header/window/role/evidence lines (src/failure/failure-render.ts), captureJson and fakeRes (test/fakes/fake-res.ts), the day-form digest seed and the quarantine-file seed with their writeLogLines/atNoon and writeFileDeep patterns (test/gui-report.test.ts), and the view-module evaluation chain and stand-in injection the release-arm test uses — ESC_LINE, clientRegion("panel-build"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS, els for report/failures/usagebody/failbody/usagewindow/failwindow/usagerole/failrole, getJson, renderMarkdown=identityMarkdown, reportFormatStubs/workSplit/errorPanelDiv/byId/noopStore/noopMarkActive/noopRecall and postAction stand-ins (test/gui-client-report.test.ts, test/helpers/gui-client-scope.ts, src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts))

**Goal.** The dashboard's Failures view is the browser's failure-digest and flake-quarantine
surface, and its two halves are each tested but never joined. The server side — handleFailures
(src/gui/gui-report-endpoints.ts) — serves `{ markdown, quarantine: { warning, rows } }` in a day
form, a role-scoped day form and a trailing-window (since) form. test/gui-report.test.ts pins the
day form's markdown by deepEqual against the collector's own render output and pins the day-form
quarantine rows against one exact literal — but its WINDOW_DAY_CASES loop asserts markdown alone,
so the since form's quarantine fold has no pin: dropping `quarantine` from the since branch's
sendJson keeps every test green while the browser's since path silently paints no quarantine card.
The browser side — the failures windowView's render and quarantineCardHtml
(src/ui/gui/gui-client-report-views.ts) — is exercised by test/gui-client-report.test.ts only
through hand-written payload literals. No test feeds a served failures document into the Failures
view's render path.

**Approach.** One new test file, test/gui-client-failures-payload.test.ts (node:test and
node:assert/strict, offline, no real model).
- **The seed.** makeRepo + initProject, a writeLogLines event log with the day-form digest test's
  seed (a feature run_end changed with tokens and costUsd, a bugfix run_end error, a merged event,
  all at atNoon offsets), and a quarantine file seeded through writeFileDeep(quarantinePath(repo),
  …) with two entries — one 5d old with count 2 and no filed bug (old enough for
  quarantineWarning to fire), one 1h old — in the `{ tests: [...] }` shape loadQuarantine reads.
- **The serve.** captureJson from test/fakes/fake-res.ts around
  handleFailures(new URLSearchParams(q), res, repo) for four asks: "?days=14" (team day form),
  "?days=14&role=feature" (scoped day form), "?sinceMs=86400000" (trailing-window form — the shape
  whose quarantine fold no pin covers), and "?days=1" over a second repo with no events
  (the empty-window form, whose digest carries the "no events in the last …" evidence line).
- **The run.** Evaluate the view chain the release-arm test evaluates — ESC_LINE,
  clientRegion("panel-build"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS,
  GUI_CLIENT_REPORT_VIEWS_JS — with the els it builds for
  report/failures/usagebody/failbody/usagewindow/failwindow/usagerole/failrole, renderMarkdown =
  identityMarkdown, the reportFormatStubs/workSplit/errorPanelDiv/byId/noopStore/noopMarkActive/
  noopRecall/iconStub and postAction stand-ins, and a getJson stand-in that returns the served
  document for any /api/failures URL; drive fetchFailures() once per served document (the
  stand-in swapped or the module rebuilt per document) and read els.failbody.innerHTML.
- **The assertions.** Observable outcomes read from each served document's own values: the day-form
  failbody carries the digest article with the served markdown's own window line and outcome
  figures (derived from the seed's events) and not the stripped leading "# tumwater failure
  digest" heading; the quarantine card carries "<h2>Flake quarantine</h2>", the served warning
  text, and one <li> per served row naming that row's test path and the served detail string; the
  scoped form's failbody carries the served "role: feature" line and none of the excluded role's
  figures; the since form's failbody carries both its served digest lines and its quarantine card
  with the served rows — the join the server pins miss; the empty-window form's failbody carries
  the served "no events in the last …" evidence line through the digest branch. Every assertion
  reads a named field of the served document, so a rename or drop fails the test — the drift guard
  is field-derived assertions, not a snapshot.
- **Drift handling.** No src change is planned: the card's row reads (r.test/r.detail/r.bug,
  q.warning, q.rows) and the render's d.markdown spot-checked at planning match the served
  document's keys. If the implementer's first run surfaces a real mismatch, the fix goes to the
  drifting side — the endpoint's fold or the render region — in the same change, and the commit
  body names the field and the side.

**Files touched.** test/gui-client-failures-payload.test.ts (new). No src, docs or fixture file
changes expected; a seeding helper grows only if the existing fixture helpers do not cover a
condition the test needs, and only under test/. No docs/invariants.md edit: the entry adds no
product guarantee — it pins existing behavior harder — and the new file joins the gate's test
discovery through dist/test like every test file, with no POLICY_SCANS membership (it is not a
repo-wide scan).

**Acceptance criteria.**
- The new test runs green offline through the project's build and check: given the seeded fixture
  repo and quarantine file, each of the four documents handleFailures serves renders through the
  Failures view's fetch path without a thrown error, and the painted failbody carries the served
  document's own values — the digest article's window and outcome lines, the card's warning and
  one row per served quarantine row with that row's test path and detail text, the scoped form's
  role line, and the since form's digest and quarantine card.
- The since-form case reddens when handleFailures' since branch drops or renames the quarantine
  fold — verifiable during implementation by temporarily removing `quarantine` from that sendJson
  and observing only the new file redden — where today no pin covers it: test/gui-report.test.ts's
  quarantine pin fetches the day form only, and its WINDOW_DAY_CASES loop asserts markdown alone.
- No existing test is edited and no src behavior changes: the gui-report, gui-client-report and
  gui-endpoints suites pass untouched alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the field and the side fixed.

### Feed the dashboard's real /api/report output into its Usage view's render regions: a new test seeds a fixture repo with an event log and dated backlog headings, serves the documents handleReport emits through captureJson in the team day form, the role-scoped day form and the trailing-window markdown form, runs the Usage view's fetch path and the report-summary, report-totals and report-chart regions over each served document through clientScope with the fetch stand-in returning it, and asserts the painted stat tiles, totals paragraphs, chart blocks and scope/window notes carry the documents' own values — so a field the page reads renamed or dropped on ReportData or ReportTotals reddens a test instead of silently degrading the Usage view (planned 2026-12-15 by the plan role; standalone — no sibling series; sibling of the in-flight dashboard history payload-to-render entry, which takes test/gui-client-history-payload.test.ts (new), and of the merged dashboard statusPayload entry, which took test/gui-client-payload.test.ts — this entry takes a different new test file joining handleReport's served documents into the Usage view, and edits no shared file; independent of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui/gui/gui-client-pending-table.ts and their tests — files this entry never touches; the server side is pinned twice but neither pin joins the served document to the browser: test/gui-report.test.ts's in-process /api/report fetch deepEquals the served JSON against collectReport's own output for the same root/days, and test/gui-endpoints.test.ts's "handleReport serves seeded usage as JSON" pins a hand-written structural slice (series date/tokensOut/commits/featuresDone/costByRole and the totals fields it types) — fields the Usage render reads that neither pin names (the promptTokensByRole/cacheReadTokensByRole/preEditPromptTokensByRole/failedRunsByRole series maps, heldByGateMs/heldByRoleCapMs/heldByProviderMs, notionalCostUsd, mergeRuns, from/to/coversFullWindow, role, and the since form's markdown fold) can be renamed or dropped with both pins green while fetchReport's render path degrades silently; the browser side runs on hand-built literals — test/gui-report.test.ts's sparse-window and scoped-render tests and test/gui-client-report.test.ts's region tests feed mkReport/hand-written report objects to fetchReport — and a PLANS-DONE grep of "handleReport" beside "render region" and "payload-to-render" finds no finished plan feeding a served report document into the Usage view's render regions; anchors verified at main 24eae27ab — handleReport's day form (sendJson of collectReport(root, windowDays(q), scope.roles)) and since form (sendJson of { markdown: renderSinceReportMarkdown(collectReportSince(…)) }) (src/gui/gui-report-endpoints.ts), ReportData and ReportTotals (src/report/report-types.ts), collectReport's return literal (src/report/report-data.ts), the Usage view's field reads — reportSummary's d.totals/d.days/d.series map loop, heldByGatesText/heldByRoleCapsText/heldByProviderHoldsText over d.totals.heldByGateMs/heldByRoleCapMs/heldByProviderMs, reportTileList/reportTotalsParagraphs/reportScopeNotes over d.role/d.from/d.to/d.coversFullWindow/d.markdown and the chart builders' series reads (src/ui/gui/gui-client-report.ts, src/ui/gui/gui-client-report-views.ts, src/ui/gui/gui-client-report-chart.ts), captureJson and fakeRes (test/fakes/fake-res.ts), the serveReport captureJson pattern and its seeded-usage seed (test/gui-endpoints.test.ts), the atNoon/dayKey oracles, the writeLogLines seed and the full region chain with its stand-ins the sparse-window test uses (test/gui-report.test.ts, test/helpers/oracles.ts, test/fixtures/log-fixtures.ts, test/fixtures/repo-fixtures.ts), reportFormatStubs/workSplit/identityMarkdown/errorPanelDiv/byId and clientScope/clientRegion (test/helpers/gui-client-scope.ts), and writeBacklogFile (test/fixtures/repo-fixtures.ts))

**Goal.** Close the last unjoined GUI payload seam of the family: prove the Usage tab paints the
document /api/report actually serves, so a renamed or dropped ReportData/ReportTotals field the
page reads reddens a test instead of silently degrading the view.

**Approach.**
- New test file test/gui-client-report-payload.test.ts, test-only. Seed one fixture repo the whole
  file shares: makeRepo + initProject, writeLogLines of run_end events across two roles with
  explicit atNoon timestamps and tokens/costUsd figures, plus merged events carrying commits, and
  dated `## Done` PLANS.md and `## Fixed` BUGS.md headings so the featuresDone/bugsFixed tallies
  have values (the seed shape test/gui-report.test.ts's "gui /api/report serves collectReport's
  JSON" and test/gui-endpoints.test.ts's serveReport use).
- Serve three documents from the same repo through captureJson((res) =>
  handleReport(new URLSearchParams(query), res, repo)): "?days=1" (team day form),
  "?days=1&role=feature" (scoped day form), "?sinceMs=86400000" (trailing-window markdown form).
- For each day-form document, evaluate the chain the existing Usage render tests use (ESC_LINE,
  panel-build, GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS, GUI_CLIENT_REPORT_VIEWS_JS)
  through clientScope with the same stand-ins those tests build (byId elements for
  report/usagebody/usagewindow, reportFormatStubs, workSplit, renderMarkdown: identityMarkdown,
  icon: iconStub, errorPanel: errorPanelDiv, the noop store/recall/markActive stand-ins), with
  getJson returning the served document; call fetchReport() and assert against the painted
  innerHTML.
- Every assertion expects the seed's own figures — the seeded token and cost sums, the role names,
  the commit count, the featuresDone/bugsFixed counts, the document's from → to day keys — never a
  value read back from the served document at assert time.

**Acceptance criteria.**
- `node --test dist/test/gui-client-report-payload.test.js` passes on a clean tree, and each
  served form reddens a distinct assertion: the team document's tiles and chart blocks carry the
  seeded figures and role names; the scoped document paints the six-tile class, the role-scope
  caveat naming the scoped role, and no merge-share paragraph; the since document takes the
  markdown branch — the painted card carries the served markdown's own totals text (the identity
  renderMarkdown stand-in passes it through), and the served markdown itself carries the seeded
  figures the window's arithmetic produces.
- The window note carries the document's own from → to day keys, with the sparse-window caveat
  present exactly when the seeded log's oldest event lies inside the window, per ReportData's
  coversFullWindow contract.
- Mutation check: temporarily renaming one field the render reads in collectReport's return literal
  (e.g. totals.tokensOut) or dropping one series map the chart builders read (e.g.
  promptTokensByRole) reddens this file, and restoring it greens it again — the drift the entry
  exists to catch.
- The change touches only the new test file and PLANS.md: no src, docs or shared test fixture
  edits, and the existing gui-report, gui-client-report and gui-endpoints suites pass untouched
  alongside the new file.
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
