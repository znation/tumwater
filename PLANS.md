# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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
