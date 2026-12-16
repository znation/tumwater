# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Feed the role drawer's Live transcript and the queued-prompt viewer the served /api/transcript and /api/prompt-show documents: a new test seeds a temp repo — a pi log at piLogPath(root, "feature") carrying an agent start, a user line and an assistant reply with a tool call whose text carries the grep word — and a clean role's queue file at roleInboxDir(root, "clean") — serves the bare ?role=feature&n=200 document, its &prompt=1 and &grep= forms and a no-log role's empty document through handleTranscript over captureJson, plus the seeded file's document and the shared gone document through handlePromptShow, paints the role drawer's transcript through the real fetch path — openRole into refreshTranscript over the drawerScope rig chain with the getJson stand-in dispatching on the full query to the served documents and a per-element $ stub — and asserts the painted transcript pre carries the served document's own lines — the served "── " separator line inside its l-sep span, the served "→ " tool line inside its l-tool span, the served assistant line escaped and plain — then toggleTranscriptPrompts fetches the "&prompt=1" query and paints the served prompt-carrying lines, setTranscriptGrep fetches the "&grep=" query and paints the served narrowed lines, and the no-log document paints the section's "No transcript yet — it fills in once this role's next run starts." sentence — then openPrompt fetches exactly /api/prompt-show?role=clean&file=c.md and paints the served role#position in the drawerhead and the served text inside the entrybody pre — and the served gone document paints the viewer's "No longer in the inbox" state with no position head — so a one-sided shape change reddens this file instead of silently degrading the drawer's two text viewers (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's drawer-text surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer's Pending change section, test/gui-client-drawer-payload.test.ts) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire) and issues (/api/issues) entries joined the Settings cards and tiles, the landed History entry joined /api/history's list document into the History table, and the landed run drill-down entry joined /api/run's documents into the drill-down card — but the drawer's two text viewers have no such join; the pins each cover a different half and no test joins them: the served side is pinned in test/gui.test.ts's "gui /api/transcript serves rendered lines and validates role/n" (a live server over a seeded pi log, the rendered-line shapes, prompt=1 and grep=) and test/gui-endpoints.test.ts's "handlePromptShow serves a queue file's full text, with marker stripped and image lines kept, and gone/400 guards" (the { ok, prompt } row and the gone body), while the client side is pinned against hand-built literals in test/gui-client-drawer.test.ts — "the role drawer paints a working role's actions, metrics, runs, and transcript with the real formatters", "transcriptHtml classifies run separators, tool calls, thinking, and warnings, escaping each line", "the prompt drawer paints the full message read-only, and drops stale answers" and "the prompt drawer shows the no-longer-in-the-inbox empty state" — so renaming `lines` in handleTranscript's sendJson and updating the endpoint pin the way a one-sided change would leaves the drawer painting its empty sentence over every log, renaming the path string or the query shape refreshTranscript's getJson builds leaves the stand-in miss the ask and the pre never paints, renaming `prompt` in handlePromptShow's sendJson leaves the viewer painting "No longer in the inbox" over every queued prompt, and dropping `position` or `text` from the served row leaves the head without its "#n" or the pre empty, with every suite green; a PLANS-DONE grep for "api/transcript" finds the transcript-search feature builds ("Transcript search in the dashboard" parts 1/2 and 2/2), the logs --transcript entries and the handleTranscript split entries, and a grep for "prompt-show" finds the handlePromptShow split and the prompt drawer's build entries — none feeding a served /api/transcript or /api/prompt-show document into a render region; the drawer's remaining unjoined fetch surfaces stay pinned in isolation and out of scope — the notes panel and the Configuration section read the same /api/role payload (drawerRoleSection's notes/lessons/noteSavedAt/noteBytes/nextPrompt/deferredInbox reads and drawerConfigHtml's rows, src/ui/gui/gui-client-drawer-config.ts) and the Recent runs list reads /api/history?n=8&role's rows (drawerRuns), each a separate future candidate — as do the transcript's stale-answer guard, the atBottom scroll-pin arithmetic and the error paths, the literal pins' surfaces; independent of the in-flight Tracked lessons series and of the landed run drill-down entry, whose feature build created test/gui-client-history-run-payload.test.ts — this entry creates test/gui-client-drawer-text-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main ca8a19b39 — handleTranscript's requireRole/intQuery(n, default 50)/lowercased grep/`prompt` presence flag and its sendJson { lines: readTranscript(root, role, n, { includePrompts, grep }) } (src/gui/gui-history-endpoints.ts, routed as GET /api/transcript in src/gui/gui-routes.ts), readTranscript's no-log [] answer and rendered lines (src/ui/transcript.ts), handlePromptShow's queuedPromptTarget + queuedListRows file match and its sendJson { ok: true, prompt: row } with okGone's { ok: true, status: "gone" } (src/gui/gui-admin-endpoints.ts, src/gui/gui-http-body.ts, src/inbox/inbox.ts's QueuedListRow { role, position, chars, file, text, queuedAtMs, notBeforeMs }), openRole's unconditional loadRoleRuns/loadDrawerChange/loadDrawerRole/refreshTranscript loads, refreshTranscript's "?role=…&n=200" + "&prompt=1" + "&grep=" build, transcriptHtml's classification (── l-sep, → l-tool, · l-think, ⚠ l-warn, else escaped plain), its empty and grep-no-match sentences, toggleTranscriptPrompts/setTranscriptGrep, refreshPrompt's stale-key guard and its head/body/gone paints, and the loadDrawerSection contract (src/ui/gui/gui-client-drawer.ts), the drawerScope/openDrawer/drawerEnv rig whose getJson stand-in dispatches on the exact URL and whose defaults answer /api/transcript with { lines: [] } and /api/history with { rows: [] } (test/gui-client-drawer-payload.test.ts), captureJson (test/fakes/fake-res.ts), ESC_LINE/clientRegion/iconStub (test/helpers/gui-client-scope.ts), makeRepo/initProject/writeLogLines/piLogPath and the pi-events log helpers (test/fixtures/repo-fixtures.ts, src/init/init.ts, test/fixtures/log-fixtures.ts, src/paths.ts, test/fixtures/pi-events.ts), the seedPromptFile inbox-file pattern (test/gui-endpoints.test.ts), and the served-side pins (test/gui.test.ts, test/gui-endpoints.test.ts) beside the literal card pins (test/gui-client-drawer.test.ts))

**Goal.** The drawer's two read-only text viewers — the role drawer's Live transcript and the
queued-prompt viewer — each have their halves pinned apart: the served documents by live-server
and endpoint pins, the client by hand-built literals. No test joins a served document into
either viewer's paint, so a field renamed on one side reddens nothing while the live drawer
degrades silently.

**Approach.**
- New test file test/gui-client-drawer-text-payload.test.ts, test-only; no src or existing test
  file edited.
- Seed: makeRepo over initProject; writeLogLines at piLogPath(root, "feature") with the pi-events
  helpers' agent-start, user and assistant-with-tool-call lines — the assistant text carries the
  grep word — the seed shape of test/gui.test.ts's /api/transcript pin; a queue file at
  roleInboxDir(root, "clean") in seedPromptFile's pattern of test/gui-endpoints.test.ts.
- Serve: handleTranscript over the bare, &prompt=1 and &grep= queries the client builds, plus a
  no-log role's empty document; handlePromptShow over the seeded file and over a missing file for
  the gone document; captureJson hands back each parsed document.
- Paint: mirror test/gui-client-drawer-payload.test.ts's drawerScope/drawerEnv rig (ESC_LINE plus
  the format/labels/view-model/pending-table regions and the three drawer blobs in one Function
  scope), the getJson stand-in dispatching on the full URL to the served documents and jsonCalls
  recording every ask; openRole("feature") into refreshTranscript, toggleTranscriptPrompts and
  setTranscriptGrep; openPrompt("clean", "c.md") into refreshPrompt.
- Every assertion reads a value the served document carries, never a literal copied from the
  fixture.

**Acceptance criteria.**
- After openRole settles, the drawer fetched exactly "/api/transcript?role=feature&n=200" and the
  transcript panel carries the served document's own lines: the served "── " line inside its
  l-sep span, the served "→ " line inside its l-tool span, the served assistant line escaped and
  plain, each asserted against the served document's own line array.
- toggleTranscriptPrompts fetches exactly the "&prompt=1" form and repaints with the served
  prompt-carrying lines; setTranscriptGrep fetches exactly the "&grep=thing" form and repaints
  with the served narrowed lines; the no-log document paints "No transcript yet — it fills in
  once this role's next run starts.", and the grep-no-match served empty document paints the
  section's "No transcript entries match" sentence naming the search text.
- openPrompt fetched exactly "/api/prompt-show?role=clean&file=c.md"; the drawerhead carries the
  served role and its served "#1" position, and the entrybody pre carries the served prompt text
  escaped as served.
- The served gone document paints the viewer's gone state — "No longer in the inbox" and the
  role's "already took it" line — with no position in the head.
- The drift the entry exists for reddens it: the `lines` rename above, with the endpoint pin
  updated the way a one-sided change would, and the client-side query-shape rename each redden this
  file while the served-side and literal pins stay as they are — observed during the build, then
  restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the role drawer's Notes panel and the Configuration section the /api/role document handleRole serves: a new test seeds a temp repo — the clean role's notes file at roleNotesPath carrying distinctive multi-line text, its lessons store at roleLessonsPath with two bullet lines in the store's "- L<id> (…)" format, one deliverable and one notBeforeMarker-deferred prompt file in its inbox, and one clean run_end event carrying tokens and cost — serves the bare ?role=clean document through handleRole over captureJson, paints the drawer's #drawerrole panel through its real fetch path — openRole into loadDrawerRole over the drawerScope/drawerEnv/openDrawer rig of test/gui-client-drawer-payload.test.ts with the getJson stand-in dispatching the exact URL "/api/role?role=clean" to the served document — and asserts the painted panel carries the served document's own values — the served notes text escaped inside the Notes pre with the served byte figure in its "Note: N of … bytes" line, the two served lesson lines under the Lessons head with the served count and bytes in the "Lessons store: … lessons, … bytes" line, the served next-prompt text inside the "Next run's prompt" details, the served deferred count in its "1 deferred — the next one delivers in …" line, and the Configuration section's "Queued prompts" row at the served inbox count, its "Spend" row at the served cost and token figures, its always-present "Model overrides" row at the "no overrides" body and its always-present "Daily cap" row — so a one-sided shape change reddens this file instead of silently degrading the drawer's notes and configuration surfaces (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's drawer-notes surface: the landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (the drawer's Pending change section, test/gui-client-drawer-payload.test.ts) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire) and issues (/api/issues) entries joined the Settings cards and tiles, the landed History entry joined /api/history's list document into the History table, and the in-flight run drill-down entry joins /api/run's documents into the drill-down card — but the drawer's notes panel and its Configuration section have no such join; the pins each cover a different half and no test joins them: test/gui-endpoints.test.ts's "handleRole serves a role's notes and next prompt, refusing a missing or unknown role" pins the served side self-referentially — it compares the served notes and nextPrompt against rolePayload's own collection for the same root, so a field rename moves both sides together and stays green — and names only those two fields beside the 400 guards, while the drawer reads a far richer view (drawerRoleSection's notes/noteSavedAt/noteBytes/lessons/lessonsUsage/nextPrompt/deferredInbox/claim/flowCoverage/filings/ciParity/recentOutcomes reads and drawerConfigHtml's rows) and the client side is pinned against hand-built literals in test/gui-client-drawer.test.ts — the stale-note, noteBytes-string and two-role notes tests each feed a hand-written "/api/role?role=clean" response object — so renaming `notes` in rolePayload's assembly and updating the endpoint pin the way a one-sided change would leaves the panel painting "No notes yet." over every seeded note, renaming `lessons` or `lessonsUsage` leaves the Lessons section and its store line gone, renaming `deferredInbox` leaves the deferred line gone, renaming `inboxCount` or `usage` leaves the Queued prompts row or the Spend row gone with every suite green, and renaming the "/api/role?role=" path string loadDrawerRole builds leaves the stand-in miss the ask and the panel stuck in its Loading… arm; a PLANS-DONE grep for "served /api/role" and "gui-client-drawer-role" finds 0, and the "rolePayload" and "drawerConfigHtml" hits are behavior-build entries (the claim line, the deferredInbox read, the noteBytes read, the lessonsUsage line, the drawerConfigHtml instructions-edit rows) — none feeding a served document into a render region; the drawer's remaining unjoined surfaces stay pinned in isolation and out of scope — the notes/lessons editors and their POST flows (note-edit/note-save/note-clear, lesson-clear/lesson-retire and the seven inline config editors' open rows), the stale-answer guard, the error arm ("Notes and prompt unavailable") and the empty arms ("No notes yet.", "Nothing to run (empty inbox).") are the literal pins' surfaces, the claim line and the flowCoverage/filings/ciParity/recentOutcomes ledgers are guarded reads the literal pins cover, and the Recent runs list reads /api/history?n=8&role — the same /api/history document the landed History entry already joins, so its `rows` field is already seam-pinned — as are the transcript and queued-prompt viewers the pending drawer-text entry takes; independent of the in-flight Tracked lessons series (its parts take the role-notes/run-prompt/prompt src modules and docs, no test-file overlap), of the in-flight run drill-down entry, whose build creates test/gui-client-history-run-payload.test.ts, and of the pending drawer-text entry (plan a343510), whose build creates test/gui-client-drawer-text-payload.test.ts and names this entry's two regions a future candidate — this entry creates test/gui-client-drawer-role-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main a67b2b779 — handleRole's requireRole + sendJson(200, rolePayload(root, role)) (src/gui/gui-history-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/role in src/gui/gui-routes.ts), rolePayload's notes/noteSavedAt/noteBytes/lessons/lessonsUsage (notesAndWindowsOf), nextPrompt/deferredInbox (previewRun's assembleRunPrompt preview beside deferredRolePrompts — a deferred prompt is never embedded in the preview, src/roles/role-view-preview.ts), inboxCount (queuedRolePromptCount = deliverablePromptCount, src/inbox/inbox.ts), usage (historyOf's run_end fold), and the overrides/piDefault/backend/modelTier fields (src/roles/role-view.ts), openRole's unconditional loadRoleRuns/loadDrawerChange/loadDrawerRole/refreshTranscript loads, loadDrawerSection's { role, state: "ok", view: d } wrap with its "Notes and prompt unavailable" fallback, loadDrawerRole's "/api/role?role=" + encodeURIComponent(role) build, and drawerRoleSection's claim/Lessons/Notes/disclosure/ledger paints with lessonRowHtml's "- L<id> (" line regex (src/ui/gui/gui-client-drawer.ts), drawerConfigHtml's always-shown "Model overrides" and "Daily cap" rows and its inboxCount-gated "Queued prompts" and usage-gated "Spend" rows (src/ui/gui/gui-client-drawer-config.ts), the drawerScope region chain (ESC_LINE + format/labels/view-model/pending-table regions + GUI_CLIENT_DRAWER_JS + GUI_CLIENT_DRAWER_ENTRY_JS + GUI_CLIENT_DRAWER_CONFIG_JS) with drawerEnv's getJson dispatching on the exact URL and defaulting unmatched asks to {} and openDrawer's paintedFor (test/gui-client-drawer-payload.test.ts), captureJson (test/fakes/fake-res.ts), the handleRole seed's roleNotesPath + writeFileDeep pattern and seedPromptFile's notBeforeMarker deferral seed (test/gui-endpoints.test.ts, test/helpers/write-file-deep.ts, src/paths.ts, src/inbox/prompt-not-before.ts), parseRoleLessonsText's bullet-line store format (src/roles/role-notes-write.ts), and makeRepo/initProject/writeEvents (test/fixtures/repo-fixtures.ts))

**Goal.** The dashboard's role drawer (GET /api/role) paints the open role's Notes panel — its
claim line, lessons, notes, next-run prompt and observer ledgers — and the Configuration section
built from the same rolePayload document. The served side is pinned self-referentially over only
notes and nextPrompt (test/gui-endpoints.test.ts), the drawer side against hand-built literals
(test/gui-client-drawer.test.ts), but no test joins a served /api/role document into the drawer's
paint — a field rename on either side leaves every suite green while the live drawer silently
degrades. This entry is the notes-panel-and-Configuration-section's seam pin, sibling to
test/gui-client-drawer-payload.test.ts (the drawer's Pending change section) and the pending
drawer-text entry (the drawer's transcript and prompt viewers).

**Approach.**
- New test test/gui-client-drawer-role-payload.test.ts (the family's drawer-and-surface
  payload-to-render join; creates the file, edits none).
- Seed: makeRepo(); await initProject(repo, "role payload"); the clean role's notes file at
  roleNotesPath(root, "clean") carrying distinctive multi-line text (the handleRole pin's
  writeFileDeep seed); its lessons store at roleLessonsPath(root, "clean") with two bullet lines
  in the store's "- L<id> (…)" format (the format parseRoleLessonsText reads and lessonRowHtml's
  line regex expects); one deliverable prompt and one notBeforeMarker(Date.now() + 60_000)
  deferred prompt in the role's inbox via seedPromptFile (the gui-endpoints.test.ts deferral
  seed) — so the served document carries inboxCount 1 and deferredInbox { count: 1, nextAt };
  one clean run_end event carrying tokens and costUsd via writeEvents so the served usage is
  non-zero and the Spend row renders (the all-zero-usage payload omits the row).
- Serve: captureJson((res) => handleRole(new URLSearchParams("?role=clean"), res, root)) —
  assert 200 and read the document's own values: the notes text, its byte figure, the two lesson
  lines, the lessons usage, a non-null nextPrompt (previewRun's assembleRunPrompt answers the
  seeded role's charter prompt — the handleRole pin's own nextPrompt assertion is the precedent),
  the deferred count, the inbox count, and the usage figures.
- Paint rig: the drawerScope/drawerEnv/openDrawer shape of test/gui-client-drawer-payload.test.ts
  — getJson dispatches the exact URL "/api/role?role=clean" to the served document (unmatched
  asks default to {}, so the drawer's other three unconditional loads stay in their loading arms,
  which the assertions ignore); openRole("clean") triggers loadDrawerRole, and loadDrawerSection's
  { role, state: "ok", view } wrap feeds drawerRoleSection's ok arm; the #drawerrole panel is read
  from paintedFor (either renderRoleDrawer arm paints #drawerrole through drawerRoleSection — the
  precedent's { roles: [] } status arm included).
- Assertions, each reading the served document's own value: the served notes text escaped inside
  the Notes pre and the served byte figure in its "Note: N of … bytes" line; both served lesson
  lines under the Lessons head and the served count and bytes in the "Lessons store: … lessons,
  … bytes" line; the served next-prompt text inside the "Next run's prompt" details' pre; the
  served deferred count in its "1 deferred — the next one delivers in …" line; and the
  Configuration section's "Queued prompts" row at the served inbox count, its "Spend" row at the
  served cost and token figures, its always-present "Model overrides" row at the "no overrides"
  body, and its always-present "Daily cap" row.
- Drift check during the build: temporarily rename `notes` in rolePayload's assembly (and the
  endpoint pin's read) and see the panel paint "No notes yet." over the seeded note; rename the
  "/api/role?role=" path string in loadDrawerRole and see the stand-in miss the ask and the panel
  stay in its Loading… arm; restore both and record the observations in the run's claims.
- Scope kept out: the notes/lessons editors and their POST flows, the stale-answer guard, the
  error and empty arms, the claim line and the flowCoverage/filings/ciParity/recentOutcomes
  ledgers (guarded reads the literal pins cover), and the Recent runs list (/api/history?n=8&role
  — the same document the History view's seam entry already joins).

**Files touched.** test/gui-client-drawer-role-payload.test.ts (the new join) and this PLANS.md
entry. No src change, so no docs/invariants.md guarantee moves.

**Acceptance criteria.**

- The new test passes: given the seeded repo, the served GET /api/role document painted through
  the drawer's real fetch path shows the Notes panel with the served notes text in its pre, the
  served byte figure in its Note line, the two served lesson lines under the Lessons head with the
  served store usage line, the served next prompt inside the disclosure, the served deferred count
  in the deferred line, and the Configuration section with the served inbox count in its "Queued
  prompts" row, the served cost and token figures in its "Spend" row, the "no overrides"
  Model-overrides body and the Daily cap row.
- The drift the entry exists for reddens it: the `notes` rename and the path-string rename above
  redden this file while the served-side and literal pins stay as they are — both observed during
  the build, then restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the dashboard's entry drawer the served /api/backlog?file=&index= document handleBacklog serves: a new test seeds a temp repo — PLANS.md via writeBacklogFile with a "(planned 2026-09-30 by plan role)"-stamped two-entry ## Planned carrying a multi-line goal body and a bare-heading second entry plus a ## Done entry, and BUGS.md with a plain and a refused ("**Refused 2026-12-16 by feature: x**") ## Open bug — serves the plans index-0, done index-0 and refused-bug (bugs index-1) documents through handleBacklog over captureJson, paints the entry drawer through its real fetch path — toggleEntry over the drawerScope/drawerEnv/openDrawer rig of test/gui-client-drawer-payload.test.ts with the getJson stand-in dispatching the exact "/api/backlog?file=plans&index=0" URL to the served document — and asserts the painted drawer carries the served documents' own values — the drawerhead's "Planned feature" kicker with the served stamp meta and the served title, the entrybody's served body inside the md wrapper with its mention/edit/retire/cancel buttons at data-arg 'plans:0' — then the refused bug's served refused:true painting its entry-release button and the non-refused plan painting none, and the done document painting its "Done plan" kicker and served body with no action buttons — so a one-sided shape change reddens this file instead of silently degrading the drawer's entry viewer (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's backlog-entry-drawer surface: the landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (the drawer's Pending change section, test/gui-client-drawer-payload.test.ts) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues) and run drill-down (/api/run) entries joined the Settings cards, tiles and the History drill-down card, and the in-flight drawer-text (/api/transcript, /api/prompt-show) and drawer-role (/api/role) entries join the drawer's viewers, notes and Configuration — but the entry drawer's own GET has no such join; the pins each cover a different half and no test joins them: the served side is pinned in test/gui.test.ts's "gui /api/backlog serves an entry's title and body and validates file/index" (a live server over a seeded backlog asserting the { title, body, refused } document self-referentially against the seed's own entries, plus the heldForOperator-key test) and the client side against hand-written literals in test/gui-client-drawer.test.ts — "a stale backlog response for a since-replaced entry is ignored", "the entry drawer offers Clear refusal and retry only on a refused entry", "a done plan or fixed bug entry opens read-only with its kind and body" and the Move-to-top/Move-to-bottom/Close-without-building tests each answer a "/api/backlog?file=…&index=…" ask with a test-built { title, body, refused } object — so renaming `body` in handleBacklog's sendJson and updating the endpoint pin the way a one-sided change would leaves the drawer painting "No details for this entry." over every seeded body, renaming `refused` leaves the refused entry's release button gone while the suite stays green, renaming `title` leaves the drawerhead's h2 empty under its kicker, and renaming the "/api/backlog?file=" path string refreshEntry builds leaves the stand-in miss the ask and the drawer never paints the served document, with every suite green; a PLANS-DONE grep for "drawer-entry-payload" and "served /api/backlog" finds 0, and the "gui-client-drawer-entry" hits are the docs-cli-steer-backlog-drawer action pin and the heldForOperator drawer extension — both over literal answers, none feeding a served document into the drawer's paint; the drawer's remaining surfaces stay pinned in isolation and out of scope — the six POST flows (entry-cancel, entry-retire, entry-release, entry-top, entry-bottom, entry-edit and the questions answer/mention actions), the stale-answer guard (the literal pins' own subject), the first-load error arm ("Could not load this entry"), the open edit draft, the heldForOperator response shape, the Search box's /api/backlog-match ask and the prompt editor's /api/prompt-text ask (gui-client-backlog.ts, separate future candidates), and the markdown rendering itself (the rig's renderMarkdown stand-in; the markdown region has its own tests); independent of the in-flight drawer-text entry (whose build creates test/gui-client-drawer-text-payload.test.ts), of the in-flight drawer-role entry (whose build creates test/gui-client-drawer-role-payload.test.ts) and of the pending post-merge-reviews entry (whose build creates test/gui-client-pending-review-payload.test.ts) — this entry creates test/gui-client-drawer-entry-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 48c94d61e — handleBacklog's BACKLOG_FILE_READERS dispatch (plans/bugs/questions/done/fixed/answered, answered reversed), intQuery's non-negative index, the out-of-range 400 and its sendJson { title, body, refused: refusalNote(entry.body) !== null } (src/gui/gui-backlog-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/backlog in src/gui/gui-routes.ts), plannedPlanEntries/donePlanEntries/openBugEntries and refusalNote (src/backlog/backlog.ts, src/backlog/backlog-eligibility.ts), refreshEntry's "/api/backlog?file=" + encodeURIComponent(file) + "&index=" + encodeURIComponent(index) build, splitTitle(d.title)'s kicker/meta split over ENTRY_KINDS's "Planned feature"/"Open bug"/"Done plan" labels, d.refused's entry-release button, index>0's entry-top and lastStatus-gated entry-bottom, the done/fixed/answered no-action arm and d.body's renderMarkdown-or-"No details for this entry." split, openEntry/toggleEntry/openEntryKey (src/ui/gui/gui-client-drawer-entry.ts), splitTitle (src/ui/gui/gui-client-model.ts's view-model region), the drawerScope region chain (ESC_LINE + format/labels/view-model/pending-table + GUI_CLIENT_DRAWER_JS + GUI_CLIENT_DRAWER_ENTRY_JS + GUI_CLIENT_DRAWER_CONFIG_JS) with drawerEnv's getJson dispatching on the exact URL, renderMarkdown/confirmSlot/icon/errorPanel stand-ins and openDrawer's paintedFor/jsonCalls (test/gui-client-drawer-payload.test.ts), captureJson (test/fakes/fake-res.ts), writeBacklogFile's { heading, body } section seed (test/fixtures/repo-fixtures.ts, the seed shape of test/gui.test.ts's /api/backlog pin and test/backlog-file-entry.test.ts), makeRepo/initProject (test/fixtures/repo-fixtures.ts, src/init/init.ts))

**Goal.** The dashboard's entry drawer — the panel that opens on any backlog row — paints the one
entry GET /api/backlog?file=&index= serves: the title split into its kind kicker and stamp meta,
the full body as Markdown, and the refused flag's release button. The served document is pinned
self-referentially (test/gui.test.ts's live-server pin) and the drawer against hand-built
literals (test/gui-client-drawer.test.ts), but no test joins a served document into the drawer's
paint — a field renamed on either side leaves every suite green while the live drawer silently
degrades. This entry is the backlog-entry-drawer's seam pin, sibling to
test/gui-client-drawer-payload.test.ts (the drawer's Pending change section) and the in-flight
drawer-text and drawer-role entries.

**Approach.**
- New test file test/gui-client-drawer-entry-payload.test.ts, test-only; no src or existing test
  file edited.
- Seed: makeRepo(); await initProject(root, "drawer entry payload"); writeBacklogFile over
  PLANS.md — ## Planned with a "### Seeded plan (planned 2026-09-30 by plan role)" entry whose
  body carries a distinctive multi-line goal text, a second bare-heading entry, and ## Done with
  one entry — and BUGS.md with a plain and a refused ("**Refused 2026-12-16 by feature: x**")
  ## Open bug (the refused one second, so bugs index-1 addresses it — openBugEntries keeps file
  order), the seed shape of test/gui.test.ts's own /api/backlog pin.
- Serve: captureJson((res) => handleBacklog(new URLSearchParams("file=plans&index=0"), res, root))
  and the same for "file=done&index=0" and "file=bugs&index=1" (the refused bug) — assert 200 and read each
  document's own values (title, body, refused).
- Paint rig: the drawerScope/drawerEnv/openDrawer shape of test/gui-client-drawer-payload.test.ts
  — the getJson stand-in dispatching the exact URLs refreshEntry builds ("/api/backlog?file=…
  &index=…") to the served documents, the rig's renderMarkdown/confirmSlot/icon/errorPanel
  stand-ins and paintedFor/jsonCalls recorders; toggleEntry("plans", 0), toggleEntry("done", 0)
  and toggleEntry("bugs", 1) each run refreshEntry's real fetch-and-paint path (flush settles it).
- Every assertion reads a value the served document carries, never a literal copied from the
  seed.
- Drift check during the build: temporarily rename `body` in handleBacklog's sendJson (and the
  gui.test.ts pin's read, the way a one-sided change would) and see the entrybody paint "No
  details for this entry." over the seeded body; rename the "/api/backlog?file=" path string in
  refreshEntry and see the stand-in miss the ask and the head/body never carry the served values;
  restore both and record the observations in the run's claims.
- Scope kept out: the entry's POST flows (cancel, retire, release, top, bottom, edit, the
  questions answer and mention actions), the stale-answer guard, the first-load error arm, the
  open edit draft, the heldForOperator shape, the Search box's /api/backlog-match ask and the
  prompt editor's /api/prompt-text ask, and the markdown rendering itself.

**Files touched.** test/gui-client-drawer-entry-payload.test.ts (the new join) and this PLANS.md
entry. No src change, so no docs/invariants.md guarantee moves.

**Acceptance criteria.**

- The new test passes: given the seeded repo, the served GET /api/backlog documents painted
  through the entry drawer's real fetch path show — for the served plans document: the fetched
  URL exactly "/api/backlog?file=plans&index=0", the drawerhead's kicker at "Planned feature"
  with the served stamp meta ("planned 2026-09-30 by plan role" — splitTitle strips the parens)
  and the served title, and the
  entrybody carrying the served body's own text inside the md wrapper with the mention,
  edit, retire and cancel buttons at data-arg 'plans:0'; for the served refused bug:
  refused:true painting its "Clear refusal and retry" button while the non-refused plans
  document paints none; for the served done document: the "Done plan" kicker, the served body,
  and no action buttons.
- The drift the entry exists for reddens it: the `body` rename above, with the endpoint pin
  updated the way a one-sided change would, and the path-string rename each redden this file
  while the served-side and literal pins stay as they are — observed during the build, then
  restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the dashboard's Post-merge reviews card the served /api/reviews-match and /api/post-review-show documents handleReviewsMatch and handlePostReviewShow serve: a new test seeds a temp repo — a post-review queue at postReviewPath(root) of two entries with distinct 40-hex commits, the first carrying a verdict body that holds the grep word while no field of its row shows it — serves the ?grep= document and each row's ?sha= document through handleReviewsMatch and handlePostReviewShow over captureJson, paints the card through its real fetch path — the reviewViewScope rig shape of test/gui-client-pending.test.ts (clientScope over the err-message/format/labels/pending-table regions with the getJson stand-in dispatching on the exact URL to the served documents, lastStatus carrying the seeded queue's entries as its postReviews list, and a per-element $ stub) — with setPendingReviewGrep on the body word and reviewViewClick on each row's commit — and asserts the painted card carries the served documents' own values — the body-only row kept at the served "post-merge reviews (1 of 2):" count over the filtered-out other row, at its served role label, short sha and summary — then the opened row's button at Hide and its pre at the served detail text escaped — and the second row's View at its served text — so a one-sided shape change reddens this file instead of silently degrading the card's body-match filter and detail viewer (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's post-merge-reviews-card surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues) and run drill-down (/api/run) entries joined the Settings cards, tiles and the History drill-down card — but the Post-merge reviews card's two GETs have no such join; the pins each cover a different half and no test joins them: test/gui-post-review-accept.test.ts's handler pins serve the documents self-referentially — "GET /api/reviews-match?grep answers the ascending indexes of entries whose body matches" over the seeded queue's own entries and "GET /api/post-review-show?sha answers 200 with the entry's position, commit and whole detail text" against renderPostReviewDetail's own answer — while the card side is pinned against hand-built literals in test/gui-client-pending.test.ts: its setPendingReviewGrep test answers the ask with a hardcoded { indexes: [] } and asserts only the stored key and the fetched path, and its reviewViewClick tests answer with a test-built { position, commit, text } object and assert the open/collapse and error arms over it — so renaming `indexes` in handleReviewsMatch's sendJson and updating the endpoint pin the way a one-sided change would leaves the card filtering out every body-only match (reviewHit's bodyHits branch keeps nothing), renaming `commits` leaves the body match unverified against the queue it was read from, renaming `text` in handlePostReviewShow's sendJson leaves the opened row's pre empty over every detail (open.body = { text: d.text } reads undefined), and renaming the "/api/reviews-match?grep=" or "/api/post-review-show?sha=" path strings leaves the stand-in miss the ask and the card never paints the served answer, with every suite green; a PLANS-DONE grep for "gui-client-pending-review" finds 0, and the "reviews-match"/"post-review-show" hits are the index-endpoint and browser-twin build entries — none feeding a served document into the card's paint; the card's remaining surfaces stay pinned in isolation and out of scope — the stale-answer commit-mismatch fallback in fetchPendingReviewMatch (the serverCommits guard's status-poll-behind case), the ok:false and transport-error arms of reviewViewClick (the literal pins cover them), the shown-field match path (reviewHit's own field list, pinned by the endpoint pin's "matches case-insensitively across the fields" test), the Requeue controls and their POST, the two-click Accept POST, the role and state pickers, and the card's row source (/api/status's postReviews list — the statusPayload document the family's first entry already joins into the sidebar, stats, roles-table, backlog and activity regions, though not this card); independent of the in-flight drawer-text entry (whose build creates test/gui-client-drawer-text-payload.test.ts), of the waiting drawer-role entry (whose build creates test/gui-client-drawer-role-payload.test.ts) and of the Tracked lessons series (src run/roles modules and docs) — this entry creates test/gui-client-pending-review-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 3b8b32d8 — handleReviewsMatch's requireGrep + readPostReviews + postReviewMatchesGrep field list (role, roleLabel, commit, summary, body, rejected, finding, lastFailure) and its sendJson { indexes, commits } (src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as GET /api/reviews-match in src/gui/gui-routes.ts), handlePostReviewShow's requireSha prefix match and its sendJson { position, commit, text: renderPostReviewDetail(entry, index + 1, Date.now()) } with its { ok: false, message } and 400 arms, PostReview's fields and the { pending: [...] } queue file at postReviewPath (src/review/post-merge-review.ts, src/paths.ts), renderPostReviewDetail's "post-merge review N: role shortSha — summary" head with its Body/finding/rejected lines (src/review/post-merge-review-render.ts), the client's fetchPendingReviewMatch's "/api/reviews-match?grep=" build with its indexes/commits reads and stale-needle drop, reviewHit's bodyHits branch (needle equality + index membership + commit agreement), setPendingReviewGrep's trim/store/fetch, reviewViewClick's collapse-and-open flow with open.body = { text: d.text } and postReviewDetailHtml's null-Loading/text/error split through detailBodyHtml (src/ui/gui/gui-client-pending-table.ts's pending-table region), the reviewViewScope rig with its clientScope regions ["err-message", "format", "labels", "pending-table"] and injected $/getJson/lastStatus/reviewAcceptSlot/noopStore (test/gui-client-pending.test.ts), clientScope/noopStore (test/helpers/gui-client-scope.ts), captureJson (test/fakes/fake-res.ts), makeRepo (test/fixtures/repo-fixtures.ts), writeFileDeep and the seed(root, entries) queue-write pattern (test/helpers/write-file-deep.ts, test/gui-post-review-accept.test.ts))

**Goal.** The Pending view's Post-merge reviews card has two served reads with no join: the
Search box's body-match filter reads /api/reviews-match's { indexes, commits } and each row's View
reads /api/post-review-show's { position, commit, text }. The served shapes are pinned
self-referentially over the seeded queue (test/gui-post-review-accept.test.ts) and the card against
hand-built literals (test/gui-client-pending.test.ts), but no test joins a served document into the
card's paint — a field renamed on either side leaves every suite green while the live card silently
degrades: a body-only match vanishing under the filter, or the opened row's detail pre empty over
every row.

**Approach.**
- New test file test/gui-client-pending-review-payload.test.ts, test-only; no src or existing test
  file edited.
- Seed: makeRepo(); two entries written through writeFileDeep at postReviewPath(root) in the
  seed(root, entries) shape of test/gui-post-review-accept.test.ts ({ pending: [...] }): entry A —
  role improve, a first 40-hex commit, a summary whose words the grep never touches, and a body
  carrying the grep word ZEBRA; entry B — role clean, a second 40-hex commit, summary "rework the
  docs", no body. Neither row's shown fields (role label, commit, summary, status bracket) carry
  the word, so the only match is the body's.
- Serve: handleReviewsMatch over ?grep=ZEBRA → 200 with the served indexes and commits (assert the
  served document's own values); handlePostReviewShow over each entry's full sha → 200 with the
  served position, commit and text — the served text is renderPostReviewDetail's own answer over
  the seeded entry, and the assertions read it from the served document, never re-render it;
  captureJson hands back each parsed document.
- Paint: the reviewViewScope rig shape of test/gui-client-pending.test.ts — clientScope over the
  err-message/format/labels/pending-table regions exporting setPendingReviewGrep,
  fetchPendingReviewMatch, reviewViewClick and renderPendingReviews, the getJson stand-in
  dispatching the exact URLs "/api/reviews-match?grep=ZEBRA" and "/api/post-review-show?sha=<commit>"
  to the served documents (unmatched asks default to {}), lastStatus carrying the seeded queue's
  two entries as its postReviews list, reviewAcceptSlot/noopStore/$ stubs as the precedent; card()
  reads the #pendingreviews element.
- Drive: setPendingReviewGrep("ZEBRA") settles through fetchPendingReviewMatch into
  renderPendingReviews' served-match repaint; reviewViewClick(A) and reviewViewClick(B) each fetch
  their row's detail once.
- Every assertion reads a value the served document carries, never a literal copied from the
  fixture.

**Files touched.** test/gui-client-pending-review-payload.test.ts (the new join) and this PLANS.md
entry. No src change, so no docs/invariants.md guarantee moves.

**Acceptance criteria.**

- After setPendingReviewGrep("ZEBRA") settles, the card fetched exactly "/api/reviews-match?grep=ZEBRA"
  and keeps exactly the body-matched row — entry A's row at the served role label, served short
  sha and served summary — over the served "post-merge reviews (1 of 2):" count, with entry B's row
  filtered out: the body-only match survives because only the served indexes/commits document names
  it, and the served commits array is what verifies the match against the queue.
- reviewViewClick(A) fetched exactly "/api/post-review-show?sha=" + A and the opened row's button
  reads Hide with its pre carrying the served detail text escaped as served — the served document's
  own text compared against the pre's content; reviewViewClick(B) likewise at its served text, one
  row open at a time.
- The drift the entry exists for reddens it: the `indexes` rename in handleReviewsMatch's sendJson
  and the `text` rename in handlePostReviewShow's sendJson above, each with its endpoint pin
  updated the way a one-sided change would, redden this file while the handler and literal pins stay
  as they are — observed during the build, then restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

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

## Done
