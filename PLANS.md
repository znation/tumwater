# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Feed the dashboard's Backlog card Search the served /api/backlog-match document handleBacklogMatch serves: a new test seeds a temp repo — PLANS.md via writeBacklogFile with a ## Planned carrying a title-match entry, a body-only-match entry (the grep word in its body, absent from its title) and a non-match entry, plus a queued director message whose full text carries the word past its 80-character preview — serves the status document statusPayload builds over the same repo (the document GET /api/status sends) and the ?grep= document handleBacklogMatch serves through captureJson, paints the Backlog card through its real fetch path — a backlogScope-style rig over the clientScope chain of test/gui-client-team.test.ts with the getJson stand-in dispatching the exact "/api/backlog-match?grep=zebra" URL fetchBacklogMatch builds to the served match document — and asserts the painted plans tab keeps exactly the rows the two served documents name — the title-match row under the served status document's own title and stamp meta, the body-only-match row under data-index equal to the served match document's own plans index for that entry, the non-match row gone — and the Inbox tab keeps the served queued message whose preview alone lacks the word, then a no-match needle's served empty document paints the tab's "Nothing matches this search" — so a one-sided shape change reddens this file instead of silently degrading the card's Search (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Backlog-Search surface: the landed seam entries — statusPayload (test/gui-client-payload.test.ts, which feeds the real payload into the backlog region's rows but never serves or greps a match document), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (the drawer's Pending change section), the settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues) and run drill-down (/api/run) entries — each joined a served document into its view's render regions, and the in-flight drawer-text (/api/transcript, /api/prompt-show), drawer-role (/api/role), entry-drawer (/api/backlog?file=&index=) and post-merge-reviews (/api/reviews-match, /api/post-review-show) entries join the drawer's viewers and cards — but the Backlog card's Search has no such join; the pins each cover a different half and no test joins them: the served side is pinned in test/gui.test.ts's "gui /api/backlog-match lists the indexes whose heading or body matches" (a live server over a seeded backlog, self-referential against the seed's own entries, plus the blank/absent-grep 400s), while the client side is pinned against hand-built literals in test/gui-client-team.test.ts — "a Backlog Search keeps a row whose body matched on the server", "a Backlog Search keeps an Inbox row whose full text matched on the server", "body hits for an older needle are ignored", "the Backlog Search keeps only matching rows under their original indexes", "the Backlog Search filters the Inbox, Answered and Done sections too", "a Backlog Search with no match paints its own empty state" and "setBacklogGrep asks /api/backlog-match for the trimmed text" (the URL only, against a stub answering {}) — so renaming `plans` or `queued` in handleBacklogMatch's sendJson and updating the endpoint pin the way a one-sided change would leaves backlogBodyHits[file] undefined and the body-only row, the full-text Inbox row and the answered/done rows' body matches drop out of the painted card with every suite green; reordering statusPayload's plans titles away from plannedPlanEntries' file order — the order contract handleBacklog's doc comment states — addresses the wrong row; and renaming the "/api/backlog-match?grep=" path or query fetchBacklogMatch builds leaves the stand-in miss the ask and no body hit ever lands, with every suite green; a PLANS-DONE grep for "backlog-match-payload", "gui-client-backlog" and "served /api/backlog-match" finds no seam entry — the hits are the two feature builds that added Search's body and queued matching (the 2026-10-20 Inbox full-text entry and the Backlog body-match entry), the statusPayload render-region entry (which never serves a match document) and docs-cli pins, and the test-dir grep for handleBacklogMatch finds it only in src — no test serves it into a client rig; the Backlog card's remaining surfaces stay pinned in isolation and out of scope — the prompt editor's /api/prompt-text ask (gui-client-backlog.ts's queuedEdit path, a separate future candidate), the Ready/Held toggles composing with Search, the 5-second refetch cadence, the stale-answer guard and the role picker — literal-pin or timer surfaces, not candidates; independent of the in-flight drawer-text entry (whose build creates test/gui-client-drawer-text-payload.test.ts), of the in-flight drawer-role entry (test/gui-client-drawer-role-payload.test.ts), of the in-flight entry-drawer entry (test/gui-client-drawer-entry-payload.test.ts) and of the pending post-merge-reviews entry (test/gui-client-pending-review-payload.test.ts) — this entry creates test/gui-client-backlog-match-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main ed3cd7704 — handleBacklogMatch's requireGrep (missing/blank grep → 400), BACKLOG_FILE_READERS' insertion order (plans/bugs/questions/done/fixed/answered) and its out[file] = reader(root).flatMap(entryMatches indices), out.queued = queuedListRows(root, null, listWideScope(root)) filtered on full text and mapped to { role, file } director first, and its sendJson 200 (src/gui/gui-backlog-endpoints.ts, routed as GET /api/backlog-match in src/gui/gui-routes.ts); entryMatches's case-insensitive heading-or-body match (src/backlog/backlog.ts); statusPayload(root, now)'s plans titles as plannedPlans' return, in the readers' file order (src/ui/status-payload.ts, served beside serverBuildSha by the inline GET /api/status route); fetchBacklogMatch's "/api/backlog-match?grep=" + encodeURIComponent(needle) build, its stale-needle guard, backlogBodyHits = { needle, ...d } and the 5-second refetch guard; renderBacklog's hit(text, file, i) shown-text-or-body-hit over splitTitle's title+meta+mark, queuedHit's { role, file } match against backlogBodyHits.queued, the queued rows' promptPreview 80-char truncation (PROMPT_PREVIEW_MAX, src/inbox/inbox.ts; queuedPrompts in src/ui/gui/gui-client-model.ts's view-model region) and its "Nothing matches this search" empty state; setBacklogGrep's trim/store/repaint-then-fetch and setBacklogTab; splitTitle (src/ui/gui/gui-client-model.ts); the backlogScope rig's clientScope(["format", "labels", "view-model", "backlog"]) chain with its paintPanel recorder, iconStub, openEntryKey null, $ element stub, noopStore and recording getJson (test/gui-client-team.test.ts), clientScope from test/helpers/gui-client-scope.ts; captureJson (test/fakes/fake-res.ts); makeRepo/initProject/writeBacklogFile's { heading, body } sections (test/fixtures/repo-fixtures.ts), enqueuePrompt (src/inbox/inbox.ts), flushImmediate/sleep (test/helpers/wait.ts); and the served-side pin (test/gui.test.ts) beside the literal card pins (test/gui-client-team.test.ts))

**Goal.** The Backlog card's Search box narrows rows two ways: the shown text each row carries
(splitTitle's title, stamp meta and hold mark) and the server's body matches —
GET /api/backlog-match?grep= answers the ascending per-file indexes whose entry heading or body
contains the text case-insensitively, plus the queued messages whose full text — not only the
80-character preview — contains it, as { role, file }. The card reads both from the same repo:
its rows are the status payload's own title strings, and the match indexes address those rows by
position — the order contract handleBacklog's doc comment states ("index addresses the Nth entry
of that file's section in the same order statusPayload lists its titles"). Each half is pinned —
the served document self-referentially in test/gui.test.ts, the narrowing against hand-built
backlogBodyHits literals in test/gui-client-team.test.ts — but no test joins a served match
document into the card's paint: renaming a key in handleBacklogMatch's sendJson, or reordering
statusPayload's titles away from the readers' file order, leaves every suite green while the
live Search silently drops the rows only a body match can keep. This entry is the Backlog-Search
seam pin, sibling to the landed statusPayload render-region entry (test/gui-client-payload.test.ts
— which feeds the real payload into the backlog region's rows but never serves a match document)
and to the in-flight drawer-text, drawer-role, entry-drawer and post-merge-reviews entries.

**Approach.**
- New test file test/gui-client-backlog-match-payload.test.ts, test-only; no src or existing test
  file edited.
- Seed: makeRepo(); await initProject(root, "backlog match payload"); writeBacklogFile over
  PLANS.md — ## Planned with three stamped entries in order: a title-match entry ("### Zebra
  titled plan (planned 2026-12-16 by the plan role)" with a plain body), a body-only-match entry
  ("### Alpha budget (planned 2026-12-16 by the plan role)" whose body carries the word
  `zebra` and whose title does not) and a non-match entry ("### Charlie"). enqueuePrompt a
  director message whose text carries `zebra` past its 80th character, so the preview alone
  cannot match it.
- Serve both documents over the same repo: `const statusDoc = await statusPayload(root)` (the
  document GET /api/status sends — the same builder test/gui-client-payload.test.ts and
  test/status-payload.test.ts feed their regions; if its first run surfaces a missing seed for a
  field this test reads, add only that seed the way those fixtures do), and
  handleBacklogMatch(new URLSearchParams("grep=zebra"), captureJson(), root) for the served
  match document; a second handleBacklogMatch call over "grep=qqz" serves the no-match
  document.
- Rig: the backlogScope pattern of test/gui-client-team.test.ts — clientScope with the
  ["format", "labels", "view-model", "backlog"] chain and the backlog exports, paintPanel
  recording into a panels map, iconStub, openEntryKey () => null, the $ element stub, noopStore,
  and a getJson stand-in dispatching on the exact URL: "/api/backlog-match?grep=zebra" → the
  served match document, "/api/backlog-match?grep=qqz" → the served no-match document, any
  other path → {} with the path recorded.
- Run: setBacklogTab("plans"), renderBacklog(statusDoc) — the served status document's own three
  titles paint; setBacklogGrep("zebra") repaints and fires fetchBacklogMatch; await
  flushImmediate() so the awaited getJson lands and renderBacklog repaints through the served
  hits; then setBacklogTab("queued") repaints the Inbox tab through the landed hits.
- Assertions, each derived from the served documents' own values rather than recomputed through
  the code under test: the plans tab's painted panel keeps exactly the rows the served match
  document's plans array indexes — the title-match row's li-title carries the served status
  document's own title string's title part and its li-meta the served stamp meta (splitTitle's
  split of the served string), the body-only-match row paints under data-file='plans'
  data-index='<the served match document's own plans index for that entry>' (the served
documents' own agreement, read off both documents), and the non-match entry's title is absent;
  getJson recorded exactly "/api/backlog-match?grep=zebra"; the Inbox tab keeps the served
  queued message's row — its preview lacks the word, so only the served queued key's { role,
  file } match can keep it — and drops the rest; and a fresh rig run through setBacklogGrep("qqz")
  + flush paints "Nothing matches this search" over the served entries, the served empty
  document keeping nothing and no shown text matching.
- No src change is planned: the served-side and client-side anchors above were spot-checked at
  planning. If the implementer's first run surfaces real drift, the fix goes to the drifting
  side — the served document or the render region — in the same change, and the commit body
  names the side.

**Files touched.** test/gui-client-backlog-match-payload.test.ts (new). No src, docs or
existing-test changes expected; a seeding helper grows only if the existing fixture helpers do
not cover the seed, and only under test/. No docs/invariants.md edit: the entry adds no product
guarantee — it pins existing behavior harder — and the new file joins the gate's test discovery
through dist/test like every test file.

**Acceptance criteria.**
- The new test runs green offline through the project's build and check: given the seeded repo,
  the served status document renders the three planned rows, the served "zebra" match document
  narrows the plans tab to exactly the rows the two served documents name — the title-match row
  under the served status document's own title and stamp meta and the body-only-match row under
  data-index equal to the served match document's own plans index for that entry — with the
  non-match row gone and the recorded ask exactly "/api/backlog-match?grep=zebra"; the Inbox tab
  keeps the served queued message whose preview alone lacks the word; and the served no-match
  document paints "Nothing matches this search".
- Renaming any key of handleBacklogMatch's sendJson the client reads (`plans`, `queued`, or a
  queued row's `role`/`file`) fails the new test — the corresponding row drops and its assertion
  fails — where today every test stays green; reordering statusPayload's plans titles away from
  plannedPlanEntries' file order fails the index-pairing assertion; renaming the
  "/api/backlog-match?grep=" path or query fetchBacklogMatch builds fails the recorded-URL
  assertion and the body-only row's presence.
- No existing test is edited and no src behavior changes: the gui, gui-client-team,
  gui-client-payload and status-payload suites pass untouched alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

### Feed the dashboard's Activity card the served /api/logs documents handleLogs serves: a new test seeds a temp repo's event log — two feature events and one off-roster event whose rendered lines carry a grep word, plus a carried-window-only event, every timestamp inside the last hour — serves the status document statusPayload builds over the same repo (the document GET /api/status sends) and the ?grep= and ?sinceMs= documents handleLogs serves through captureJson, paints the Activity card through its real fetch path — a feedScope-style rig over the clientScope chain of test/gui-client-team.test.ts whose getJson stand-in records the ask and dispatches the exact URLs feedLogsQuery builds ("/api/logs?grep=zebra", "/api/logs?sinceMs=3600000") to the served documents — and asserts the painted feed keeps the served slices' own rows newest-first under the served documents' values — each served message painted, the served sparse-window note in the feed-note row, the off-roster source's chip a plain span beside the roster source's data-open button, the tally chips counted over the served slice, and the carried window's non-matching row gone once the slice answers — so a one-sided shape change reddens this file instead of silently degrading the card's server-backed feed (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Activity-feed surface: the landed seam entries — statusPayload (test/gui-client-payload.test.ts, which feeds the real payload into the activity region's carried rows but never serves a /api/logs slice), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role, the settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues, /api/issues-show), run drill-down (/api/run), drawer-text (/api/transcript, /api/prompt-show), drawer-role (/api/role), entry-drawer (/api/backlog?file=&index=) and post-merge-reviews (/api/reviews-match, /api/post-review-show) entries — each joined a served document into its view's render regions — but the Activity card's server-backed slice has no such join; the pins each cover a different half and no test joins them: the served side is pinned in test/gui-endpoints.test.ts's serveLogs tests — "handleLogs serves the matched tail oldest-first as feed items, composing grep and role" (its deepEqual is self-referential: it deep-equals the served events against the same repo's collector projection, the way the test's own comment says), the ?sinceMs/?untilMs window tests and the 400 guards — while the client side is pinned against hand-built literals in test/gui-client-team.test.ts — "an active Search fetches /api/logs and paints a slice beyond the carried window" and its siblings answer with a hand-written { events: [...] } from their own getJson, and every one of them serves a one-event slice, so the slice's newest-first order is unpinned; so renaming `events` in handleLogs's sendJson (both its branches) and updating the endpoint pin the way a one-sided change would leaves fetchFeedSearch's (d && d.events ? d.events : []) reading undefined into [] and the card keeps painting the carried window with every suite green, dropping fetchFeedSearch's .slice().reverse() paints the served oldest-first slice oldest-first, renaming `note` leaves the sparse-window feed-note row un-painted, and renaming the "/api/logs?" path or the grep/role query build leaves a URL-matching stand-in miss the ask — each with every suite green; a PLANS-DONE grep for "served /api/logs", "logs-payload" and "gui-client-activity" finds no seam entry — the hits are the Activity card's feature builds (the 2026-10-17 tally chips, the 2026-10-20 window picker and past-window entries) and docs-cli pins, and the test-dir grep for handleLogs finds it only in test/gui-endpoints.test.ts — no test serves it into a client rig; the card's remaining surfaces stay pinned in isolation and out of scope — the Notable/All cull, the type-chip toggle and clear, the Outcome picker, the ◀ Earlier / Later ▶ stepping, the 250 ms debounce and the stale-answer guard are literal-pin or timer surfaces, not seam candidates; independent of the in-flight backlog-match entry (whose build creates test/gui-client-backlog-match-payload.test.ts) and of the pending prompt-text entry (whose build creates test/gui-client-prompt-text-payload.test.ts) — this entry creates test/gui-client-logs-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main c0fd987a8 — handleLogs's two sendJson 200 branches, the n-form { events } and the window-form { events, covered, note } with SPARSE_WINDOW_NOTE when the log does not reach back that far (src/gui/gui-history-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/logs in src/gui/gui-routes.ts); eventFeedItem's { ts, source, type, result?, message } and eventMatchesGrep — the INV-A3 shared projection statusPayload's eventItems also read (src/events/event-format.ts, src/ui/status-payload.ts); the client's feedLogsQuery ("/api/logs?" + sinceMs/untilMs then grep then role), fetchFeedSearch's d.events reverse and d.note read, renderFeed's d.eventItems carried window, d.roles roster, roles.has(source)'s data-open-button-vs-span chip, tallyChips' per-type counts over the rows in hand and the feed-note row (src/ui/gui/gui-client-feed.ts's activity region, eventKind in src/ui/gui/gui-client-model.ts's view-model region); the feedScope rig — clientScope(["format", "labels", "view-model", "click-delegate", "activity", "report-role", "err-message"], ...) with paintPanel/recall/store/iconStub/$ stand-ins, getJson dispatching on the ask and feedSettle = sleep(320) against the 250 ms debounce (test/gui-client-team.test.ts); captureJson (test/fakes/fake-res.ts); writeEvents' { ts, loop, type, run, result, summary } shape (test/fixtures/log-fixtures.ts); makeRepo (test/fixtures/repo-fixtures.ts); statusPayload's call shape (test/gui-endpoints.test.ts); SPARSE_WINDOW_NOTE (src/events/event-window.ts); sleep (test/helpers/wait.ts))

**Goal.** The Activity card paints two feeds: the carried window (the status payload's
`eventItems`, the last RECENT_EVENTS events) and — once a Search, Role picker or Window select
narrows the card — the server's /api/logs slice, which replaces the carried window once it
answers (`fetchFeedSearch`'s `d.events`, reversed newest-first, plus the window form's `d.note`).
Each half is pinned — the served document self-referentially in test/gui-endpoints.test.ts, the
paint against hand-built one-event slices in test/gui-client-team.test.ts — but no test joins a
served /api/logs document into the card's fetch path: renaming `events` in handleLogs's sendJson
leaves the card silently painting the carried window instead of the slice, dropping the client's
reverse paints the served oldest-first slice oldest-first, and dropping `note` leaves the
sparse-window note row unpinned — each with every suite green. This entry is the Activity-feed
seam pin, sibling to the landed statusPayload render-region entry (test/gui-client-payload.test.ts
— which feeds the real payload into the activity region's carried rows but never serves a
/api/logs slice) and to the in-flight backlog-match and pending prompt-text entries. INV-A3
(docs/invariants.md) is the guarantee the join protects: `eventFeedItem` shapes the rows on both
sides, so the seam asserts the served projection reaches the paint — it adds no second rule.

**Approach.**
- New test file test/gui-client-logs-payload.test.ts, test-only; no src or existing test file
  edited.
- Seed: makeRepo(); await initProject(root, "logs payload"); writeEvents the log with events
  whose timestamps all sit inside the last hour (offsets from Date.now()): two feature events
  carrying the grep word `zebra` in their rendered lines (run_end result changed with summaries
  "zebra one"/"zebra two", the older first), one event whose source `ghost` the seeded team's
  roster does not name and whose line also carries `zebra`, one carried-window-only event (a
  distinctive message without `zebra`) and one further feature event without the word, so the
  window arm serves a row the grep slice does not. If initProject's own bootstrap events land in
  the log, the served documents carry them too — every assertion reads the served documents' own
  values, so extra seeded rows cannot break a pin.
- Serve both documents over the same repo: the status document via statusPayload (the call shape
  test/gui-endpoints.test.ts uses; if its first run surfaces a missing seed for a field this test
  reads, add only that seed the way the sibling fixtures do), the grep document via
  handleLogs(new URLSearchParams("grep=zebra"), captureJson(), root) — three served events,
  oldest-first — and the window document via handleLogs(new URLSearchParams("sinceMs=3600000"),
  captureJson(), root): the log starts inside the window, so covered is false and note is
  SPARSE_WINDOW_NOTE.
- Rig: the feedScope pattern of test/gui-client-team.test.ts rebuilt in the new file —
  clientScope(["format", "labels", "view-model", "click-delegate", "activity", "report-role",
  "err-message"], ["renderFeed", ...]) with paintPanel recording into a panels map, recall/store
  over a map, iconStub, noopMarkActive and the $ element stub — with `lastStatus` set to the
  served status document and a getJson stand-in that records every ask and dispatches on the
  exact URL: "/api/logs?grep=zebra" → the served grep document,
  "/api/logs?sinceMs=3600000" → the served window document, any other ask → { events: [] }.
- Run: two rigs, each recalling `feed: "all"` so the Notable cull cannot mask a served row — one
  recalling `"feed-grep": "zebra"` (the search arm), one recalling `"feed-window":
  "3600000"` (the window arm) — each calling renderFeed(statusDoc) and awaiting the debounce the
  feedSettle = sleep(320) pattern covers.
- Assertions, each derived from the served documents' own values rather than recomputed through
  the client's code: the recorded asks are exactly the two URLs above; the search arm's painted
  feed keeps the three served grep rows newest-first (the served newest ts's message above the
  served oldest ts's), the carried-window-only message is gone once the slice answers, the
  `ghost` row's source chip is a plain span while the `feature` rows' chips are
  `data-open='feature'` buttons — the served status document's own roster deciding — and the
  tally-chip row counts the served slice's own types; the window arm paints the served window
  events and the feed-note row carrying the served note text (SPARSE_WINDOW_NOTE's own string).
- No src change is planned: the served-side and client-side anchors above were spot-checked at
  main c0fd987a8. INV-A3's guarantee is unchanged by a test-only join, so docs/invariants.md is
  not edited; if the build finds the Binds. list should name the new join, that one-line update
  rides in the same commit.

**Files touched.** test/gui-client-logs-payload.test.ts (new). No src, docs or existing test
file; PLANS.md carries this entry only.

**Acceptance criteria.**
- The new test runs green offline through the project's build and check: given the seeded repo,
  the served status document and the served ?grep= document, the Activity card painted through
  the rig shows the served slice's own rows newest-first under their served messages, the
  carried-window-only row gone, the off-roster source's chip a plain span beside the roster
  source's data-open button, and the tally chips counted over the served slice; the recorded ask
  is exactly "/api/logs?grep=zebra".
- Given the served ?sinceMs= document (covered false, note SPARSE_WINDOW_NOTE), the painted card
  shows the served window's events and the feed-note row carrying the served note text, and the
  recorded ask is exactly "/api/logs?sinceMs=3600000".
- Renaming `events` or `note` in handleLogs's sendJson the client reads (updating the
  endpoint pin the way a one-sided change would), dropping fetchFeedSearch's `.slice().reverse()`
  into served order, or renaming the "/api/logs?" path or the query build feedLogsQuery makes
  reddens this file.
- No existing test is edited and no src behavior changes: the gui-endpoints, gui-client-team and
  gui-client-payload suites pass untouched alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

### Feed the dashboard's Backlog card Inbox tab the served /api/prompt-text document handlePromptText serves: a new test seeds a temp repo — the qa role's queue file q.md at roleInboxDir carrying a distinctive plain-text body (the seedPromptFile shape of test/gui-endpoints.test.ts) — serves the status document statusPayload builds over the same repo (the document GET /api/status sends, whose roleInboxPrompts.qa carries the row) and the ?role=qa&file=q.md document handlePromptText serves through captureJson, paints the Backlog card through its real fetch path — the full GUI_CLIENT_BACKLOG_JS blob over the new-Function rig of test/gui-client-team.test.ts's "the queued row's Edit fetch catch flashes a non-Error throw's text, never undefined" test, extended with the format/labels/view-model regions and the renderBacklog/showFlash/refresh/paintPanel stand-ins the painted path reaches, seeding the blob's backlogStatus with the served status document and firing the panel's registered "backlog" click listener on the Edit button's selector with the getJson stand-in dispatching the exact URL "/api/prompt-text?role=qa&file=q.md" to the served document — and asserts the painted Inbox tab keeps the served qa row under its served preview and file/role address, then the click opens the in-place editor: the stand-in recorded the exact ask and the panel carries the served text inside the #queuedit textarea with the Save/Cancel buttons addressed to the served role and file — then the gone arm: the same handler's vanished-file document ({ ok: true, status: "gone" }) paints no textarea and flashes the "already took it" line beside one refresh() call — so a one-sided shape change reddens this file instead of silently degrading the card's prompt editor (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's prompt-editor surface: the landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (the drawer's Pending change section, test/gui-client-drawer-payload.test.ts) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues), run drill-down (/api/run), drawer-text (/api/transcript, /api/prompt-show, test/gui-client-drawer-text-payload.test.ts) and entry-drawer (/api/backlog?file=&index=, test/gui-client-drawer-entry-payload.test.ts) entries joined the Settings cards and tiles, the History drill-down card and the drawer's viewers — but the Backlog card's queued-prompt editor has no such join; the pins each cover a different half and no test joins them: the served side is pinned in test/gui-endpoints.test.ts's "handlePromptText serves a queue file's editable body, with gone and the guards" (self-referential against its own seed — it deep-equals the served { ok, text } and gone { ok, status } documents against the same repo's file and names only those fields beside the 400 guards), while the client side is pinned against a direct call and source regexes in test/gui-client-team.test.ts — "the Queued tab edits a prompt in place, and the poll cannot clobber the editor" calls beginQueuedEdit("qa", "q.md", "new body") directly with a hand-written body, "the queued row's delegated handler carries the edit arms" asserts only the source regex /"\/api\/prompt-text\?role="/ (the URL prefix, never the full query the handler builds), and the catch test drives the click listener with a getJson that throws — so renaming `text` in handlePromptText's sendJson and updating the endpoint pin the way a one-sided change would leaves the editor opening an empty textarea over the real body ((d && d.text) || "" swallows the rename), renaming `status` in OK_GONE leaves the gone arm painting an empty editor where the operator should see the "already took it" flash and a refetch, and renaming the "/api/prompt-text?role=" path string or the role/file query order leaves the stand-in miss the ask and the editor empty, with every suite green; a PLANS-DONE grep for "prompt-text-payload" and "served /api/prompt-text" finds 0 seam entries — the hits are the 2026-10-11 edit-feature build (which added handlePromptText, handlePromptShow and the row's Edit arm) and the landed entry-drawer entry, whose body names "the prompt editor's /api/prompt-text ask" a separate future candidate this entry takes; handlePromptText appears in tests only in test/gui-endpoints.test.ts — no test serves it into a client rig; the card's remaining surfaces stay pinned in isolation and out of scope — the Save POST (/api/prompt-edit), the promptcancel/prompttop/promptbottom arms, the empty-text flash, the non-Error catch arm (the literal pin's own subject), the New form's /api/backlog-file POST, the tab-switch editor abandonment and the Search/role-picker composition are literal-pin or POST surfaces, not seam candidates; independent of the in-flight drawer-role entry (whose branch creates test/gui-client-drawer-role-payload.test.ts), of the pending backlog-match entry (plan 4f13125, whose build creates test/gui-client-backlog-match-payload.test.ts) and of the in-flight post-merge-reviews entry (whose build creates test/gui-client-pending-review-payload.test.ts) — this entry creates test/gui-client-prompt-text-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 8a20fb77b — handlePromptText's queuedPromptTarget (requireRole + requireQueueFileName, the director the default role), readQueuedPromptBody's stripNotBeforeMarker/stripImageReferenceLines/trimEnd read and its sendJson(200, { ok: true, text }) beside okGone's { ok: true, status: "gone" } (src/gui/gui-admin-endpoints.ts, src/inbox/inbox-edit.ts, src/gui/gui-http-body.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/prompt-text in src/gui/gui-routes.ts); the click tail's edit arm — getJson("/api/prompt-text?role=" + encodeURIComponent(edit.dataset.role) + "&file=" + encodeURIComponent(edit.dataset.file)), the d.status === "gone" flash-and-refresh arm and the beginQueuedEdit(role, file, (d && d.text) || "") arm, renderBacklog's queuedEdit branch painting "<textarea id='queuedit' class='queuedit'>" + esc(queuedEdit.text) + the prompteditsave/prompteditcancel buttons, and beginQueuedEdit's backlogTab = "queued" (src/ui/gui/gui-client-backlog.ts, the click registration sitting past the marked backlog region so clientScope's extract never sees it); queuedPrompts's row build over d.inboxPrompts/inboxFiles/inboxQueuedAt/inboxNotBefore/inboxChars and d.roleInboxPrompts (src/ui/gui/gui-client-model.ts's view-model region); statusPayload's async (root, now, scope, modelsPath) shape and collectInboxes's roleInboxPrompts rows { file, preview, queuedAtMs, notBeforeMs, chars } (src/ui/status-payload.ts, src/status/status-inbox.ts); the full-blob new-Function rig (ESC_LINE + click-delegate + err-message regions + GUI_CLIENT_BACKLOG_JS with $/Element/recall/getJson/showFlash stand-ins and the captured "backlog" listener) and the backlogScope injection set (getJson path record, paintPanel recorder, icon, openEntryKey, store, lastStatus, $) with clientScope/ESC_LINE/iconStub/noopStore (test/gui-client-team.test.ts, test/helpers/gui-client-scope.ts), captureJson (test/fakes/fake-res.ts), the seedPromptFile pattern (test/gui-endpoints.test.ts), statusPayload's test call shape (test/gui-client-payload.test.ts, test/docs-cli-status.test.ts), and makeRepo/initProject (test/fixtures/repo-fixtures.ts))

**Goal.** The dashboard's Backlog card's Inbox tab edits a queued prompt in place: the row's Edit
button fetches GET /api/prompt-text, and the served `text` lands in the #queuedit textarea the Save
POST replaces. The served side is pinned self-referentially over `text` and the gone shape
(test/gui-endpoints.test.ts), the client side against a direct beginQueuedEdit call and a source
regex over the URL prefix (test/gui-client-team.test.ts), but no test joins a served
/api/prompt-text document into the click handler's paint — a field rename on either side leaves
every suite green while the live editor opens empty over the real body or misreads gone as
editable text. This entry is the prompt editor's seam pin, sibling to the landed drawer-text entry
(the drawer's read-only viewers) and the pending backlog-match entry (the card's Search).

**Approach.**
- New test test/gui-client-prompt-text-payload.test.ts (the family's surface payload-to-render
  join; creates the file, edits none).
- Seed: makeRepo(); await initProject(root, "prompt text payload"); the qa role's queue file at
  roleInboxDir(root, "qa")/q.md carrying a distinctive plain-text body (the seedPromptFile shape of
  test/gui-endpoints.test.ts — plain text so the textarea's content equals the served text with no
  escape to recompute; the director's inbox stays empty).
- Serve both documents: the status document (await statusPayload(root, Date.now(), null) — the
  document GET /api/status sends; assert its roleInboxPrompts.qa carries the row whose file is
  "q.md" and read its preview from the document) and the edit document
  (captureJson((res) => handlePromptText(new URLSearchParams("?role=qa&file=q.md"), res, root)) —
  assert 200 and read the document's own `text`, never recomputing it through readQueuedPromptBody).
- Paint rig: the full-blob new-Function pattern of the catch test — ESC_LINE + the click-delegate,
  err-message, format, labels and view-model regions + GUI_CLIENT_BACKLOG_JS in one scope, run with
  the backlogScope injection set of test/gui-client-team.test.ts (getJson recording every ask and
  dispatching the exact "/api/prompt-text?role=qa&file=q.md" URL to the served document, unmatched
  asks answering {}; paintPanel recorder; iconStub; openEntryKey () => null; noopStore; the $
  element stub that captures the blob's "backlog" click registration and accepts its grep/role/
  ready/held control bindings) plus showFlash/refresh recorders, returning renderBacklog.
- Drive: call the returned renderBacklog(servedStatus) to seed the blob's backlogStatus and paint
  the served qa row, then fire the captured click listener with the catch test's synthetic target
  whose closest answers the promptedit selector with { dataset: { role: "qa", file: "q.md" } } and
  await it (sleep(0) twice, the drawer-text flush).
- Assert the served values: the recorded ask equals exactly "/api/prompt-text?role=qa&file=q.md";
  the pre-click paint carries the served qa row — its title = the served preview and a
  data-action='promptedit' button at data-file='q.md' data-role='qa'; after the click the panel
  carries "<textarea id='queuedit' class='queuedit'>" + the served text + "</textarea>" with the
  prompteditsave and prompteditcancel buttons at the served file and role.
- Gone arm: a fresh rig whose getJson answers the same-repo missing-file ask with the real
  handler's gone document (handlePromptText over file missing.md — assert 200 { ok: true,
  status: "gone" } from the handler, not a hand-built object); the fired click paints no textarea,
  records a flash matching /No longer in the inbox/ and /already took it/, and calls refresh
  exactly once.
- Drift check during the build: temporarily rename `text` in handlePromptText's sendJson and the
  endpoint pin's deep-equal (the one-sided change this entry exists for), confirm this file
  reddens on the empty textarea, restore; repeat for the gone arm's `status` field and the click
  tail's URL string — each confirmed and restored, then recorded in the run's claims.
- Scope kept out: the Save POST (/api/prompt-edit) and the promptcancel/prompttop/promptbottom
  arms, the empty-text flash, the non-Error catch arm (the literal pin's own subject), the New
  form's /api/backlog-file POST, the tab-switch editor abandonment, and the Search/role-picker
  composition — literal-pin or POST surfaces, not seam candidates.

**Files touched.** test/gui-client-prompt-text-payload.test.ts (the new join) and this PLANS.md
entry.

**Acceptance criteria.**
- The new test passes: given the seeded repo, the served status document painted through the
  blob's renderBacklog keeps the served qa row under its served preview and file/role address,
  and the panel's real click listener's /api/prompt-text ask, answered by the served document,
  opens the #queuedit textarea carrying the served text with Save/Cancel addressed to the served
  role and file.
- The served gone document paints no textarea and flashes the "already took it" line beside
  exactly one refresh() call.
- The drifts the entry exists for redden it: the `text` rename with the endpoint pin updated the
  way a one-sided change would, the gone arm's `status` rename, and the URL path/query-order
  rename — each confirmed during the build and restored.
- The existing pins stay green: test/gui-endpoints.test.ts's handlePromptText pin and
  test/gui-client-team.test.ts's literal edit pins are untouched — the change's diff is the one
  new test file plus this PLANS.md entry.
- tsc clean and the project's declared check passes.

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
