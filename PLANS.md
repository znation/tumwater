# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Health card's six repair-action buttons' asks to the very handleKillOrphans, handleDropBrokenPins, handleRetireLeftovers, handleArchiveBacklog, handleCommitBacklog and handleResyncInstall the live server routes to — a new test drives the settings rig's six click arms (killOrphansClick, dropBrokenPinsClick, retireLeftoversClick, archiveBacklogClick, commitBacklogClick and resyncInstallClick in src/ui/gui/gui-client-settings-cards.ts), records each posted { path, body }, feeds each recorded body through fakeReq into the handler's real form over a seeded root, asserts the served { ok, message } document, and answers it back into the rig's postJson stand-in so the painted flash reads the served message — so a one-sided path, field or flash rename reddens this file instead of silently deadening a repair button (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Health-card action surface: the client half is pinned in test/gui-client-settings.test.ts's six click-arm tests against hand-built postJson replies, the server half in test/gui-endpoints.test.ts's six handler tests over injected hand-built reports, and the GET /api/doctor render join landed in test/gui-client-settings-health-payload.test.ts — but no test feeds a recorded ask into the handler or the served document back into the rig; test-only — creates test/gui-client-health-actions-payload.test.ts and edits no src or existing test file; shares no file with either waiting entry (the ACP --show entry takes src/cli/cli-backlog-view.ts, src/acp/acp-commands.ts, docs/paseo.md and three ACP test files; the wording entry takes src/terminal.ts, src/ui/gui/gui-client-boot.ts, src/ui/gui/gui-client-run-act.ts and eight pin test files), so the changes merge in any order; re-read the six click arms, the route table's lookup keys and the handlers' seeded-root forms at implementation time because main moves)

**Goal.** The Settings view's Health card carries six repair buttons — four two-click confirm arms (Kill orphans, Drop broken pins, Retire leftovers, Archive backlog) behind `postConfirmedHealthAction`, and two single-click arms (Commit backlog, Re-sync install) behind `singleHealthClick` — each posting `{}` to the route its CLI twin runs (`tumwater doctor --kill-orphans` / `--drop-broken-pins` / `--retire-leftovers`, `tumwater archive`, `tumwater doctor --commit-backlog` / `--resync-install`), flashing the served message and re-running the card's checks. Both halves are pinned in isolation: test/gui-client-settings.test.ts fires the six click functions against a recording postJson stand-in answering hand-built replies, and test/gui-endpoints.test.ts drives the six handlers with injected hand-built reports — but nothing feeds the client's recorded ask into the very handler the route table names, or answers the served document back into the rig. A path-string rename on one side, a `message`/`ok` field rename in `sendJson`, or a dropped news arm ships green while the button deadens, posts an ask the route table no longer carries, or paints "undefined" where the served line belongs. This entry is the join: recorded ask → real handler → served document → painted flash.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-health-actions-payload.test.ts builds the same settingsScope chain test/gui-client-settings.test.ts builds (SETTINGS_REGIONS plus settingsStands over clientScope, exporting the six click functions and the paint twins — test/helpers/gui-client-scope.ts), with three stand-ins injected: a postJson recorder pushing { path, body } and answering from a served-document map, a getJson recorder answering "/api/doctor" from the seeded doctor document (fetchDoctor's refetch), and a showFlash recorder. Each fire is the click function itself — the two-click arms twice (the first call arms the slot and records nothing; the second disarms, repaints, flashes the action line and posts), the single-click arms once. Each recorded body then goes through fakeReq(JSON.stringify(body)) into the very handler the route table names — handleKillOrphans, handleDropBrokenPins, handleRetireLeftovers, handleArchiveBacklog, handleCommitBacklog, handleResyncInstall (src/gui/gui-operator-commands.ts, routed as POST /api/kill-orphans and the five /api/doctor-* keys in src/gui/gui-routes.ts) — over captureJson on a seeded temp root whose real forms answer their nothing-to-do/skip sentences deterministically: the initializedRepo fixture (test/fixtures/repo-fixtures.ts) with no top-level package-lock.json project (resyncRootInstall's syncInstall finds no drift, returns null, and npm is never invoked), no worktree processes under the unique temp root's spellings (findOrphans matches none, so no signal is sent), no broken pins, no disabled roles' leftovers, clean backlog files, and empty ## Done/## Fixed sections. The served document answers back into the rig's postJson stand-in, and the painted flash is asserted.

**Files touched.** test/gui-client-health-actions-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **Each arm records exactly the ask the route table names.** Firing killOrphansClick twice records nothing on the first call and exactly { path: "/api/kill-orphans", body: {} } on the second; dropBrokenPinsClick twice → { path: "/api/doctor-drop-broken-pins", body: {} }; retireLeftoversClick twice → { path: "/api/doctor-retire-leftovers", body: {} }; archiveBacklogClick twice → { path: "/api/doctor-archive-backlog", body: {} }; commitBacklogClick once → { path: "/api/doctor-commit-backlog", body: {} }; resyncInstallClick once → { path: "/api/doctor-resync-install", body: {} } — each path deep-equals the route table's lookup key and each body deep-equals {}.
2. **The real handler answers the recorded ask with the seeded root's own sentence.** Feeding each recorded body through fakeReq into the handler's default form over the seeded root answers 200 { ok: true, message: … } — kill "no orphaned processes to kill" (orphanKillLines' empty-report line, src/doctor/doctor-orphans.ts), archive NOTHING_TO_ARCHIVE_MESSAGE (src/backlog/backlog-archive.ts), resync the no-drift sentence for attempted:false/pinned:false (rootInstallResyncLines, src/build/dep-install.ts), commit the nothing-to-commit skip sentence (backlogCommitMessage), drop and retire the empty-report renders (brokenPinDropLines; leftoverRetireLines' empty join — src/doctor/doctor-contention-checks.ts) — each expected sentence hand-written from the renderer's contract, not copied from the code's output, and ok:true for all six.
3. **The painted flash reads the served document.** Answering each served document back into the rig's postJson stand-in, the two-click arms flash the action line first ("Killing orphaned processes…", "Dropping broken pins…", "Retiring every disabled role's leftovers…", "Archiving the finished backlog entries…") then the outcome line; the single-click arms flash their action line ("Committing the uncommitted backlog/brief files…", "Re-syncing the root install…") then the outcome. The default news arm paints d.message on ok:true; serving one drifted ok:false document (e.g. a kill report with a failed row) paints "error: " + the message. retireLeftovers' news override paints "no leftover roles to retire" when the served message is empty.
4. **The refetch is recorded, and no second POST rides it.** After each action the rig's getJson records "/api/doctor" (fetchDoctor re-runs the card's checks), and the recorded posts stay at one per fire.
5. **A one-sided rename reddens this file.** Renaming any of the six path strings in the click arms' postSetting/singleHealthClick calls fails criterion 1's recorded asks; renaming `message` or `ok` in the handlers' sendJson degrades the answer-back flash (criterion 3 reads "undefined" or the fallback); dropping the retire-leftovers news override's empty-message fallback fails criterion 3's none-left flash; dropping the slot.armed check posts on the first click and fails criterion 1's ask count.
6. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-health-actions-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts; every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the GET /api/doctor render join (the landed test/gui-client-settings-health-payload.test.ts — stays); the client-side arming, paint and flashError contracts (test/gui-client-settings.test.ts's six click-arm tests — stays); the handlers' injected-report shapes and 400 malformed-body arms (test/gui-endpoints.test.ts's six handler tests — stays); the route table's METHOD-path lookup-key contract (the landed ask-paths join entry — stays); the CLI twins' pins (test/docs-cli-audit-doctor-repairs.test.ts — stays). This file joins the six POST asks and nothing beyond them.

**Anchors verified at main 3b1905528.** The six click arms — src/ui/gui/gui-client-settings-cards.ts's killOrphansClick/dropBrokenPinsClick/retireLeftoversClick/archiveBacklogClick (postConfirmedHealthAction over confirmSlot's armed/arm/disarm, with the action lines above) and commitBacklogClick/resyncInstallClick (singleHealthClick); postSetting's news contract (the default `(d.ok ? "" : "error: ") + d.message`, the retire-leftovers override `(d) => (d.ok ? "" : "error: ") + (d.message || "no leftover roles to retire")`) and its unconditional `await refetch()` (fetchDoctor). The handlers — src/gui/gui-operator-commands.ts's handleKillOrphans/handleDropBrokenPins/handleRetireLeftovers/handleResyncInstall over runLinesAction (readPostBody with the "{}" default, answering `{ ok, message: lines.join("; ") }`), and handleCommitBacklog/handleArchiveBacklog's bespoke sendJson; the default actions killOrphans/dropBrokenPins/retireLeftovers/commitUncommittedBacklog/archiveFinishedOnMain/resyncRootInstall are injectable, but the route table names the three-argument form. The route keys — src/gui/gui-routes.ts's "POST /api/kill-orphans", "POST /api/doctor-drop-broken-pins", "POST /api/doctor-retire-leftovers", "POST /api/doctor-archive-backlog", "POST /api/doctor-commit-backlog", "POST /api/doctor-resync-install". The rig — test/helpers/gui-client-scope.ts's SETTINGS_REGIONS/clientScope/settingsStands; test/gui-client-settings.test.ts's settingsScope (the SettingsFns export list carrying the six click functions and the paint twins); test/gui-client-settings-health-payload.test.ts's chain-over-SETTINGS_REGIONS and served-document pattern. The hermeticity anchors — orphanKillLines' empty-report line "no orphaned processes to kill" and findOrphans' root-spelling filter (src/doctor/doctor-orphans.ts); NOTHING_TO_ARCHIVE_MESSAGE (src/backlog/backlog-archive.ts); rootInstallResyncLines' attempted:false arm and syncInstall's null return when installDrift is empty (src/build/dep-install.ts); dropBrokenPins/retireLeftovers' empty-report shapes (src/doctor/doctor-contention-checks.ts).

### Join the History drill-down's "Revert this change…" button's preview-then-revert asks to the very handleRevert the live server routes to — a new test drives the drill-down rig's previewHistRevert and runHistRevert arms over seeded repo roots, records each posted { path, body }, feeds each recorded body through fakeReq into handleRevert's real form, asserts the served document — the 200 { ok, preview }, the 200 { ok, headSha, beforeSha, subject, message } and the 409 refusal — and answers each served document back into the rig's postJson stand-in so the painted card sub-state reads the served preview, the served "main is now …" line and the served refusal — so a one-sided path, preview-field or message rename reddens this file instead of silently deadening the Revert button (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's History drill-down revert surface: the client half is pinned in test/gui-client-history.test.ts's "the drill-down's revert button previews, then reverts, through /api/revert" test against hand-built postJson replies, the server half in test/gui-revert.test.ts's handler tests over seeded repos, and no test feeds a recorded ask into the handler or the served document back into the rig — a grep of "/api/revert" across test/gui-client-*payload*.test.ts finds zero lines; test-only — creates test/gui-client-history-revert-payload.test.ts and edits no src or existing test file; shares no file with either waiting entry (the Health-card entry takes test/gui-client-health-actions-payload.test.ts; the waiting Notify-row entry takes test/gui-client-settings-notify-payload.test.ts), so the changes merge in any order; re-read the revert control, the route table's lookup key and the handler's seeded-root forms at implementation time because main moves)

**Goal.** The History view's drill-down card carries the revert control under a card whose run's change is on main (a non-null revertSha): a "Revert this change…" button whose two steps post `{ sha, dryRun: true }` and then `{ sha }` to `/api/revert` — the same cores `tumwater revert <sha> [--dry-run]` calls — and paint the served document as a sub-state: the preview (subject, paths, the applies/conflict/dirty line, and a Revert button only when the preview applies on a clean checkout), the served message once done, or the served refusal. Both halves are pinned in isolation: test/gui-client-history.test.ts fires previewHistRevert/runHistRevert against a recording postJson stand-in answering hand-built replies, and test/gui-revert.test.ts drives handleRevert with fakeReq over seeded repos — but nothing feeds the client's recorded ask into the very handler the route table names, or answers the served document back into the rig. A path-string rename on one side, a preview-field rename (`subject`, `paths`, `head`, `primary`, `applies`, `dirty`), or a `message`/`headSha`/`beforeSha` rename in handleRevert's sendJson ships green while the button deadens, paints "undefined" where the served line belongs, or offers a Revert button the served preview would not back. This entry is the join: recorded ask → real handler → served document → painted sub-state.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-history-revert-payload.test.ts builds the same rig test/gui-client-history.test.ts's revert test builds — clientScope over the six History regions that file's local HISTORY_REGIONS list carries ("format", "labels", "view-model", "err-message", "history-detail", "history-table"; the list is local to that file, so the new file declares the identical one), exporting histDetails, histDetailCardHtml, previewHistRevert and runHistRevert, with iconStub, a renderHistory no-op and a postJson stand-in that records { path, body } and answers from a served-document map: a served 2xx document resolves, and a served non-2xx rejects with an Error carrying apiError's wrapper shape — path + " failed: HTTP " + status + " — " + the served body's error sentence — because the live postJson resolves only 2xx and apiFetch throws apiError over the rest. Each card is an histDetails entry `{ state: "ok", text, revertSha }` and each fire is the arm itself. The served roots: makeRepo + seedCommit(repo, "file.txt", "content\n", "first work commit") with sha = headSha(repo) — the hermetic seeding test/gui-revert.test.ts uses; the unstamped subject keeps revertFollowUp's null arm, so the served message carries no redo tail — and the refusal root seeds a side-branch commit and returns to the base branch, so its sha is off main. Each recorded body goes through fakeReq(JSON.stringify(body)) into handleRevert — imported from the src/gui/gui-endpoint-commands.js barrel test/gui-revert.test.ts imports, routed as "POST /api/revert" in src/gui/gui-routes.ts — over captureJson, and the served document answers back into the rig's stand-in with the painted card asserted.

**Files touched.** test/gui-client-history-revert-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **Each step records exactly the ask the route table names.** Firing previewHistRevert records exactly `{ path: "/api/revert", body: { sha, dryRun: true } }` and runHistRevert records `{ path: "/api/revert", body: { sha } }` — the path deep-equals the route table's "POST /api/revert" lookup key, the bodies deep-equal histRevertStep's two forms (the dry-run step carries `dryRun: true`, the revert step carries no `dryRun` field), and no ask is recorded before a fire.
2. **The real handler answers each recorded ask from the seeded root's own state.** Feeding the recorded bodies through fakeReq into handleRevert's default form over captureJson: the preview ask answers 200 `{ ok: true, preview }` whose preview carries the seeded commit's own shape — the full sha, subject "first work commit", paths ["file.txt"], head the pre-revert HEAD, the root's primary branch, applies true, dirty false — with nothing written (HEAD unmoved and `git status --porcelain` empty, the pins test/gui-revert.test.ts's dry-run test holds); the revert ask answers 200 `{ ok: true, headSha, beforeSha, subject, message }` with beforeSha the seeded sha, headSha the moved HEAD, subject "first work commit", and message exactly "main is now <the new HEAD's eight-hex short form>" (revertFollowUp's null arm for the unstamped subject), and the root's last commit subject reads "tumwater(operator): Revert <the seeded sha's short form>".
3. **The painted sub-state reads the served documents.** Answering the served preview document back into the rig's postJson stand-in, the card reads "would revert <the seeded sha's short form> first work commit", lists file.txt, reads "applies cleanly on <the primary branch> (HEAD <the short form>); nothing was written" and carries a data-hist-revert-go Revert button; answering the served done document back, the card's sub-state div reads the served message sentence and no revert button remains.
4. **The served refusal paints through the live throw path.** On a card whose revertSha is the side-branch commit's sha, previewHistRevert records the dry-run ask and the handler answers 409 `{ error }` matching /is not on /; the stand-in rejects with the Error the live postJson path throws — apiError's wrapper over that status and body — and the painted card's err div reads the thrown message: it contains the served error sentence and "HTTP 409", and the fallback "the revert failed" never appears (errMessage prefers err.message).
5. **A one-sided rename reddens this file.** Renaming "/api/revert" in histRevertStep's postJson call fails criterion 1's recorded ask; renaming `preview`, `subject`, `paths`, `applies` or `dirty` in histRevertHtml's preview arm, or the done arm's `message` read, degrades criterion 3's paint (an "undefined" fragment or a dropped button); renaming `headSha`, `beforeSha` or `message` in handleRevert's sendJson degrades criterion 2's document or criterion 3's done paint; dropping histRevertStep's `!d.ok` guard lets a drifted ok:false document paint as done.
6. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-history-revert-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts; every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the handler's 400 malformed-body arms and the refusal core's own wording (test/gui-revert.test.ts — stays); the client-side arming, the previewing/reverting transient states, the conflict and dirty preview paints and the hand-built `{ error }` reply (test/gui-client-history.test.ts's revert test — stays); the revert cores' pins (test/operator-revert.test.ts — stays); the /api/run document's revertSha field shape (test/gui-client-history-run-payload.test.ts — stays). This file joins the two POST asks and the documents they answer, and nothing beyond them.

**Anchors verified at main 86e6db6d7.** The revert control — src/ui/gui/gui-client-history-detail.ts's histRevertHtml (the button, the previewing/reverting/done/error sub-states, the preview arm's "would revert …" line, the conflict/dirty/applies lines, the data-hist-revert-go button), histRevertStep (the two post forms, the `!d || d.error || !d.ok` error guard, the preview/done stores, the catch's errMessage(err, "the revert failed")), previewHistRevert/runHistRevert. The handler — src/gui/gui-operator-commands.ts's handleRevert (readShaBody, the dryRun boolean check, previewRevert's 200 `{ ok, preview }` / 409 `{ error }`, revertMergedCommit's 200 `{ ok, headSha, beforeSha, subject, message }` with revertFollowUp's tail, the 409 refusals), re-exported from the src/gui/gui-endpoint-commands.js barrel; the route key "POST /api/revert" in src/gui/gui-routes.ts. The cores — src/operator/operator-revert.ts's previewRevert (the merge-tree preview, the dirty check), revertFollowUp (the stamped-role tail, null for an unstamped subject), revertMergedCommit (the primary-worktree lock, the dirty fail-closed, the "tumwater(operator): Revert <short>" stamp). The live post contract — src/ui/gui/gui-client.ts's apiFetch (throws apiError over !r.ok), apiError (path + " failed: HTTP " + status + " — " + the served error string), postJson (resolves the 2xx JSON body, null when none), errMessage (err.message over the fallback). The rig — test/gui-client-history.test.ts's clientScope-over-HISTORY_REGIONS revert test and its clientScope/iconStub imports from test/helpers/gui-client-scope.ts; the seeding and capture pins — test/gui-revert.test.ts's makeRepo/seedCommit/headSha/sh and captureJson/fakeReq from test/fakes/fake-res.js.

### Join the Failures view's flake-quarantine card's "Release" button's ask to the very handleQuarantineRelease the live server routes to — a new test drives the Failures rig's Release-button arm (first click arms, the confirming second click posts), records the posted { path, body }, feeds the recorded body through fakeReq into the handler's real form over a seeded root, asserts the served documents — the 200 release hit, the 200 not-in-quarantine miss and the 400 bad-body refusal — and answers each served document back into the rig's postJson stand-in, rejecting non-2xx with apiError's wrapper shape, so the real postAction paints the served sentence as the flash and the post-release refetch reads the released row gone — so a one-sided path, message-field or flash-form rename reddens this file instead of silently deadening the Release button (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Failures-view Release surface: the arm/disarm label contract is pinned in test/gui-client-report.test.ts's release-arm test against an injected postAction stand-in, the GET /api/failures render join in test/gui-client-failures-payload.test.ts, and the handler's seeded-root shapes and live-server route in test/gui-quarantine.test.ts — but no test feeds a recorded ask into the handler or answers the served document back into the rig; test-only — creates test/gui-client-failures-release-payload.test.ts and edits no src or existing test file; shares no file with the waiting Health-card and revert-join entries (each creates its own new test file), so the changes merge in any order; re-read the Release arm, the route table's lookup key, handleQuarantineRelease's forms and the Failures rig's chain at implementation time because main moves)

**Goal.** The Failures view's flake-quarantine card renders one "Release" button per quarantined test (`data-action='quarantine-release' data-test='<path>'`, src/ui/gui/gui-client-report-views.ts's report-quarantine region). The card's click branch in wireClicks runs quarantineReleaseClick: the first click arms (the label reads "Click again to release"), the confirming second click posts `{ test }` to /api/quarantine-release — the route whose CLI twin is `tumwater quarantine --release <n>` — with the flash pick `(d) => d && d.message`, then refetches so the released row disappears. Both halves are pinned in isolation: test/gui-client-report.test.ts's release-arm test fires the arm/disarm/confirm flow against an injected postAction stand-in answering `{ message: "ok" }`, test/gui-client-failures-payload.test.ts joins the GET /api/failures document to the painted card, and test/gui-quarantine.test.ts drives handleQuarantineRelease over a seeded root (including its live-server route test) — but nothing feeds the client's recorded ask into the very handler the route table names, or answers the served document back into the rig. A path rename on one side, a `test`/`message`/`ok` field rename, or a dropped served sentence ships green while the button deadens or paints "undefined" where the served sentence belongs. This entry is the join: recorded ask → real handler → served document → painted flash + repainted card.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-failures-release-payload.test.ts builds the Failures chain test/gui-client-report.test.ts builds — ESC_LINE, clientRegion("panel-build"), GUI_CLIENT_REPORT_CHART_JS, GUI_CLIENT_REPORT_JS and GUI_CLIENT_REPORT_VIEWS_JS in one function scope (test/helpers/gui-client-scope.ts's ESC_LINE/clientRegion) — but prepends clientRegion("err-message") and clientRegion("post-action") so the real postAction and flashError run inside the chain, and swaps the report rig's injected postAction stand-in for the stand-ins those regions reach: postJson and showFlash recorders in the postRecorder shape of test/helpers/gui-client-scope.ts (postJson records { path, body } and answers from the served-document map — resolving 2xx documents and rejecting non-2xx with apiError's wrapper "path failed: HTTP <status> — <error>", the mirror test/gui-client-restart-payload.test.ts pins) plus closeMenus/refresh no-ops, over the report rig's remaining injection set (document/$ via byId, getJson, clickClosest, errorPanel, renderMarkdown, icon, reportFormatStubs, workSplit, markActive, recall, store, lastStatus). The getJson stand-in routes "/api/failures" through the real handleFailures(new URLSearchParams(query), res, root) over captureJson on one seeded root — quarantine.json seeded at quarantinePath(root) with the { tests: [...] } shape via writeFileDeep (test/gui-client-failures-payload.test.ts's quarantineSeed pattern: test/A.test.ts five days old with count 2, test/B.test.ts one hour old) — so the confirming click's refetch repaints from the handler's own writes. The click is the report rig's: a fake failures element capturing the click handler, clickClosest handing back the row's Release button stand-in; the first click arms and records nothing, the confirming second click posts. Each recorded body then goes through fakeReq(JSON.stringify(body)) into the very handler the route table names — handleQuarantineRelease (src/gui/gui-quarantine-commands.ts, routed as "POST /api/quarantine-release" in src/gui/gui-routes.ts) — over captureJson in three arms: the hit, as recorded; the miss, with the button's dataset carrying a test the store does not name; and the refusal, with the recorded body's test field removed (the client cannot post an empty test — quarantineReleaseClick disarms on an empty dataset.test — so this arm documents the mutation the handler's 400 guard reads, the one test/gui-quarantine.test.ts pins directly). The served documents answer back into the rig's postJson stand-in and the painted flash and repainted card are asserted.

**Files touched.** test/gui-client-failures-release-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **The confirming click records exactly the ask the route table names.** The first click on the row's Release button arms it (textContent "Click again to release") and records nothing; the confirming second click records exactly { path: "/api/quarantine-release", body: { test: "test/A.test.ts" } } — one POST — and the recorded path deep-equals the route table's "POST /api/quarantine-release" lookup key under the POST method the call shape uses.
2. **The real handler answers each arm over the seeded root.** Feeding each body through fakeReq into handleQuarantineRelease answers: the recorded hit 200 { ok: true, message: "released quarantined test: test/A.test.ts — the gate no longer excuses it" } and the store afterwards names only test/B.test.ts; the miss 200 { ok: false, message: "not in the flake quarantine: test/Ghost.ts" } with the store still naming exactly the seeded tests; the refusal 400 { error: "a quarantined test name is required" } with the store untouched — each expected sentence hand-written from the handler's sendJson/badRequest contract, not copied from the code's output.
3. **The painted flash reads the served document.** Answering each served document back into the rig's postJson stand-in through the real postAction, the hit arm flashes "released quarantined test: test/A.test.ts — the gate no longer excuses it" verbatim, the miss arm flashes "not in the flake quarantine: test/Ghost.ts" verbatim (the 200 ok:false answer rides the success branch — the pick is d && d.message — so no "error: " prefix), and the refusal's wrapper-shaped rejection flashes "error: /api/quarantine-release failed: HTTP 400 — a quarantined test name is required" through postAction's catch → flashError. No bare fallback ever appears in a flash.
4. **The released row disappears from the repainted card.** After the hit arm's post resolves, the confirming click's refetch serves /api/failures through the real handleFailures over the mutated root and the painted Flake quarantine card lists test/B.test.ts but no longer test/A.test.ts; after the miss arm both seeded rows remain.
5. **A one-sided rename reddens this file.** Renaming the path string in wireClicks' postAction call fails criterion 1's recorded-ask equality; renaming `test` in the posted body or `message`/`ok` in handleQuarantineRelease's sendJson degrades the answer-back flash to "undefined" (criterion 2's deepEqual and criterion 3's verbatim flashes both fail); renaming the data-action selector the rig's clickClosest stand-in matches fails criterion 1's ask (the stand-in then hands back nothing and the button never arms); a row-list field the served document drops paints "undefined" in the card's rows.
6. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-failures-release-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts (makeRepo); every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the arm/disarm label and confirm flow (test/gui-client-report.test.ts's release-arm test — stays); the GET /api/failures render join including the card's painted rows and warning (test/gui-client-failures-payload.test.ts — stays); the handler's seeded-root shapes, its 400 arms and the live-server route test (test/gui-quarantine.test.ts — stays); the ask-path-to-route-key static contract (test/gui-routes-contract.test.ts — stays); apiFetch/apiError's internals (the rig's postJson stand-in is a seam — this file pins the wrapper shape reaching the flash, the form test/gui-client-restart-payload.test.ts already mirrors). This file joins the Release button's ask and nothing beyond it.

**Anchors verified at main 26236a90e.** The client — src/ui/gui/gui-client-report-views.ts: wireClicks' release branch (clickClosest "[data-action='quarantine-release']" → quarantineReleaseClick(rel, (test) => postAction("/api/quarantine-release", { test }, (d) => d && d.message), fetchView)), quarantineReleaseClick's arm/confirm/disarm contract ("Click again to release" / "Release", post then refetch, "disarmed" when dataset.test is empty), disarmQuarantineRelease, and the card's button markup (data-action='quarantine-release' data-test=…). The core — src/ui/gui/gui-client.ts's post-action region (postAction: postJson → showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg) → closeMenus/refresh; catch → flashError) and err-message region (flashError = "error: " + errMessage(err, String(err)); errMessage declared inside the region). The handler — src/gui/gui-quarantine-commands.ts's handleQuarantineRelease (readPostBody with the "{}" default, test === "" → badRequest's 400 { error: "a quarantined test name is required" }, releaseQuarantinedTest → 200 { ok, message } with "released quarantined test: <test> — the gate no longer excuses it" / "not in the flake quarantine: <test>"); releaseQuarantinedTest's store-lock removal in src/review/known-flakes.ts. The route key — src/gui/gui-routes.ts's "POST /api/quarantine-release" → handleQuarantineRelease(req, res, root). The refetch document — handleFailures(q: URLSearchParams, res, root) in src/gui/gui-report-endpoints.ts reading the same root's quarantine store. The rig precedents — test/gui-client-report.test.ts's Failures rig (byId elements, the captured failures click handler, clickClosest stand-in, buttons record); test/gui-client-pause-payload.test.ts's pauseScope (the post-action + err-message regions with closeMenus/refresh no-ops and per-phase postJson/showFlash); test/gui-client-restart-payload.test.ts's wrapper mirror ("error: /api/restart failed: HTTP 409 — <error>"); test/gui-client-failures-payload.test.ts's quarantineSeed shape and handleFailures serve idiom; test/fakes/fake-res.ts's fakeReq/captureJson; test/helpers/gui-client-scope.ts's clientRegion/ESC_LINE/byId/reportFormatStubs/iconStub/errorPanelDiv/identityMarkdown/noop stand-ins and postRecorder.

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
