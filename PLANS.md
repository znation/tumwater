# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Backlog card's Inbox tab's four queued-prompt buttons' asks to the very handlePromptTop, handlePromptBottom, handlePromptCancel and handlePromptEdit the live server routes to — a new test drives the prompt-arms rig's four POST arms over seeded repo roots (Move to top, Move to back, Cancel, and the open editor's Save), records each posted { path, body }, feeds each recorded body through fakeReq into the handler's real form, asserts the served documents — the 200 move/cancel/edit hits with their served preview or newText, the 200 already_first/already_last no-ops, the 200 { ok, status: "gone" } miss and the 400 bad-name refusal — and answers each served document back into the rig's postJson stand-in, rejecting non-2xx with apiError's wrapper shape, so the real postAction paints the served flash sentence and the Save arm's editor closes over the served document — so a one-sided path, status-field or flash rename reddens this file instead of silently deadening the Inbox row controls (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Inbox-tab prompt-action surface: the client half is pinned in test/gui-client-backlog-prompt-arms.test.ts's arm fires against hand-built served documents, the server half in test/gui-endpoints.test.ts's handler tests and test/gui-server-api.test.ts's live-server routes over self-referential seeds, and the GET /api/prompt-text editor-open join landed in test/gui-client-prompt-text-payload.test.ts — but no test feeds a recorded ask into the handler or the served document back into the rig; a grep of "/api/prompt-bottom", "/api/prompt-top", "/api/prompt-cancel" and "/api/prompt-edit" across test/gui-client-*payload*.test.ts finds the four paths only in that file's header comment, never a fire or a handler feed; test-only — creates test/gui-client-backlog-prompt-actions-payload.test.ts and edits no src or existing test file; shares no file with the waiting Failures-release entry or with the Health-card and revert-join entries the feature role landed today (each creates its own new test file), so the changes merge in any order; re-read the four click arms, the route table's lookup keys and the handlers' seeded-root forms at implementation time because main moves)

**Goal.** The Backlog card's Inbox tab paints each queued row a Move-to-top / Move-to-back / Cancel control set and the open editor row a Save button; the four POST arms — promptbottom, prompttop, promptcancel and prompteditsave in the $("backlog") click delegation — post the row's { role, file } dataset (Save also the trimmed textarea text) and flash the served outcome's line. Both halves are pinned in isolation: test/gui-client-backlog-prompt-arms.test.ts fires the arms against hand-built served documents, and test/gui-endpoints.test.ts plus test/gui-server-api.test.ts drive handlePromptTop/handlePromptBottom/handlePromptCancel/handlePromptEdit over self-referential seeds — but nothing feeds the client's recorded ask into the very handler the route table names, or answers the served document back into the rig. A path-string rename on one side, a `status`/`preview`/`newText` field rename in the handlers' replies, or a dropped flash branch ships green while the button deadens, posts an ask the route table no longer carries, or paints "undefined" where the served sentence belongs. This entry is the join: recorded ask → real handler → served document → painted flash + closed editor.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-backlog-prompt-actions-payload.test.ts builds test/gui-client-backlog-prompt-arms.test.ts's chain — ESC_LINE, clientRegion("click-delegate"), clientRegion("err-message"), clientRegion("format"), clientRegion("labels"), clientRegion("view-model") and GUI_CLIENT_BACKLOG_JS in one new Function scope, recall("backlog") answering "queued", exporting renderBacklog and beginQueuedEdit — but replaces the arms rig's injected postAction stand-in with clientRegion("post-action") plus the stand-ins that region reaches (postJson, showFlash, closeMenus/refresh no-ops), so the real postAction runs: postJson records { path, body } and answers through a per-phase function — resolving 2xx documents and rejecting non-2xx with apiError's wrapper "path failed: HTTP <status> — <error>" (the mirror test/gui-client-restart-payload.test.ts pins), the catch painting "error: " + the sentence through flashError. The fires are the delegation's own arms over synthetic targets (the prompt-arms rig's fire(selector, dataset) shape): promptbottom and prompttop over a queue whose addressed file is neither head nor tail; the same arm re-fired on the file the first move just placed at the tail/head for the no-op; promptcancel over a seeded file and over an absent name; prompteditsave with the editor open (beginQueuedEdit seeds the row and the queuedit stand-in carries the textarea value — "  edited body  " for the posted trim, a whitespace-only value for the empty-text guard arm) and over an absent name for its gone answer. Each recorded body then goes through fakeReq(JSON.stringify(body)) into the very handler the route table names — handlePromptBottom, handlePromptTop, handlePromptCancel, handlePromptEdit (src/gui/gui-prompt-commands.ts, routed as "POST /api/prompt-bottom"/"-top"/"-cancel"/"-edit" in src/gui/gui-routes.ts) — over captureJson on a seeded initializedRepo root (test/fixtures/repo-fixtures.ts) whose roleInboxDir(root, "qa") holds queue files named to pass requireQueueFileName with single-line bodies (the seedPromptFile seeding shape test/gui-endpoints.test.ts writes; roleInboxDir from src/paths.ts) — the movers rename on disk, so each phase seeds its own root or its own names. The served documents answer back into the rig's postJson stand-in and the painted flash and the editor's closed state are asserted; the route-key check mirrors test/gui-client-settings-notify-payload.test.ts's (buildGuiRoutes's Object.hasOwn over "POST " + the recorded path).

**Files touched.** test/gui-client-backlog-prompt-actions-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **Each arm records exactly the ask the route table names.** Firing promptbottom records { path: "/api/prompt-bottom", body: { role: "qa", file: <the row's name> } }; prompttop → "/api/prompt-top" with the same body shape; promptcancel → "/api/prompt-cancel"; prompteditsave with the editor's value "  edited body  " → "/api/prompt-edit" with { role, file, text: "edited body" } — the trim folds the edges; the whitespace-only editor value flashes "error: prompt text is empty" and records no ask. Each recorded path deep-equals a lookup key of buildGuiRoutes's table under the POST method ("POST " + path, Object.hasOwn).

2. **The real handler answers each recorded ask over the seeded root.** Feeding each body through fakeReq: a move of a file that is neither head nor tail answers 200 { ok: true, status: "bottomed"|"topped", preview: <the moved file's preview line> } and the queue's order on disk reads the move; re-firing the arm on the file the move just placed at the tail/head answers 200 { ok: true, status: "already_last"|"already_first" } with no write; cancel on a seeded file answers 200 { ok: true, status: "cancelled", preview: <preview> } and the file is gone from the queue; cancel and edit on an absent name answer 200 { ok: true, status: "gone" } (OK_GONE) with the queue untouched; edit on a seeded file answers 200 { ok: true, status: "edited", oldText: <the seeded body>, newText: "edited body" } and the queue file now carries the new text; a body whose file fails requireQueueFileName answers 400 with the guard's served wording and touches nothing — each expected document hand-written from the handlers' contracts (respondPromptMove's reply builder, handlePromptCancel's and handlePromptEdit's sendJson, OK_GONE in src/gui/gui-http-body.ts), never copied from the code's output.

3. **The served documents answer back into the rig and the painted flash reads them.** Answering each served document through the real postAction: the bottomed/topped fires flash "Moved to the back: <preview>" / "Moved to the front: <preview>"; the no-ops flash "Already last" / "Already first"; the cancelled fire flashes "Cancelled: <preview>"; the gone documents flash the row's taken-it line ("No longer in the inbox — qa already took it" for the qa row's dataset); the edited fire flashes "Edited: edited body" and the panel repaints with the editor closed — no #queuedit textarea, the plain row's buttons back — because the Save arm's endQueuedEdit() runs after postAction resolves. The refusal arm — the recorded body's file mutated to a name failing queueFileNameProblem, served its 400 — rejects through the wrapper shape, flashing "error: /api/prompt-cancel failed: HTTP 400 — <the guard's sentence>" through postAction's catch → flashError; the catch living inside postAction, the Save arm's endQueuedEdit() still runs on that arm too. No bare fallback ever appears in a flash.

4. **A one-sided rename reddens this file.** Renaming any of the four path strings in the blob's arms fails criterion 1's recorded asks and the route-key check; renaming `status`, `preview` or `newText` in the handlers' reply builders degrades the answer-back flash (criterion 3 paints "undefined" or falls to the taken-it line); dropping the Save arm's `.trim()` fails criterion 1's posted text ("  edited body  " posted raw); dropping the empty-text guard fails criterion 1's guard arm (a whitespace-only textarea posts text: ""); dropping the already_first/already_last branch ships the hit sentence over a no-op.

5. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-backlog-prompt-actions-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts; every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the six arms' client-side contracts against hand-built served documents (the landed test/gui-client-backlog-prompt-arms.test.ts — stays); the GET /api/prompt-text editor-open join (the landed test/gui-client-prompt-text-payload.test.ts — stays); the handlers' own seeded-root shapes, 400 guards and the live-server route tests (test/gui-endpoints.test.ts and test/gui-server-api.test.ts — stays); the route table's METHOD-path lookup-key contract (the landed ask-paths join entry — stays); the promptview arm (the drawer's openPrompt — pinned in the prompt-arms test); apiFetch/apiError's internals (the rig's postJson stand-in is a seam — this file pins the wrapper shape reaching the flash, the form test/gui-client-restart-payload.test.ts already mirrors). This file joins the four POST asks and nothing beyond them.

**Anchors verified at main 2512ef4c2.** The arms — src/ui/gui/gui-client-backlog.ts's $("backlog") click delegation: the promptbottom arm's postAction("/api/prompt-bottom", { role, file }, …) with its "bottomed"/"already_last"/promptGoneLine ternary, prompttop's "/api/prompt-top" with its "topped"/"already_first" ternary, promptcancel's "/api/prompt-cancel" with its "cancelled" ternary, prompteditsave's $("queuedit").value.trim() read, "error: prompt text is empty" guard, "/api/prompt-edit" post with the "edited" ternary and endQueuedEdit() close, and promptGoneLine's taken-it line. The handlers — src/gui/gui-prompt-commands.ts's handlePromptCancel/handlePromptEdit/handlePromptTop/handlePromptBottom over the shared promptFileTarget prologue (requireRole/requireQueueFileName, the director the default role) and respondPromptMove's reply builder (preview-bearing status, already_first/already_last, OK_GONE); OK_GONE = { ok: true, status: "gone" } (src/gui/gui-http-body.ts); topQueuedFile/bottomQueuedFile (src/inbox/inbox-top.ts — gone on an absent file, already_first/already_last on the head/tail with no write, the mover renaming on disk); cancelQueuedFile/editQueuedFile's gone answers (src/inbox/inbox-cancel.ts, src/inbox/inbox-edit.ts); promptPreview (src/inbox/inbox.ts). The route keys — src/gui/gui-routes.ts's "POST /api/prompt-cancel", "POST /api/prompt-top", "POST /api/prompt-bottom", "POST /api/prompt-edit". The rig — test/gui-client-backlog-prompt-arms.test.ts's full-blob chain (ESC_LINE + the five regions + GUI_CLIENT_BACKLOG_JS, the captured "backlog" listener, fire(selector, dataset), the queuedit value stand-in); the post-action region (src/ui/gui/gui-client.ts's post-action:start/end — postAction: postJson → showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg) → closeMenus/refresh; catch → flashError) and the err-message region (flashError = "error: " + errMessage(err, String(err))). The family precedents — test/gui-client-settings-notify-payload.test.ts's record/handler/answer-back phases and buildGuiRoutes key check; test/gui-client-restart-payload.test.ts's wrapper mirror; test/gui-endpoints.test.ts's seedPromptFile seeding shape and servePromptTop idiom; test/fakes/fake-res.ts's fakeReq/captureJson; test/helpers/gui-client-scope.ts's clientRegion/ESC_LINE; roleInboxDir (src/paths.ts); initializedRepo/tmpdir (test/fixtures/repo-fixtures.ts).

### Join the Roles card's row Pause, Resume and duration-chooser arms' asks to the very handlePauseRole the live server routes to — a new test drives the row-action rig's pause, resume, timed-pause, standing-pause and chooser-open arms over a seeded repo root, records each posted { path, body }, feeds each recorded body through fakeReq into the handler's real form, asserts the served documents — the 200 pause hit with changed: true and the marker written, the 200 idempotent re-pause with changed: false, the 200 resume hit that lifts the role's marker keys and the 200 re-resume with changed: false, the 200 timed hit carrying until — and answers each served document back into the rig's postJson stand-in, rejecting non-2xx with apiError's wrapper shape, so the real postAction paints the served changed-state's flash sentence — "paused — it starts no new runs" against "was already paused", "resumed" against "was not paused", "paused for 1h" — and the refusal arms' wrapped 400 — so a one-sided path, changed/paused/forSeconds-field or until rename reddens this file instead of silently deadening the Roles row controls (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Roles-row pause surface: the client half is pinned in test/gui-client.test.ts's "a role's controls post explicit states, and an abort needs a confirming second click" rig — rowAction fires against hand-built { ok, changed } answers and pins the ask shapes and flash wording, but never feeds a recorded ask into the handler — and the row surface's click dispatch in test/gui-client-roles-rows.test.ts; the server half in test/gui-operator.test.ts's "POST /api/pause-role writes the per-role marker, is idempotent, and rejects bad bodies", which posts hand-built bodies through the live server over self-referential seeds; the team-pause join entry (test/gui-client-pause-payload.test.ts) scoped handlePauseRole out of its own entry — but no test feeds a recorded ask into the handler or answers the served document back into the rig; a grep of "/api/pause-role" across test/ finds the path only in those two files, never in a *payload* test; test-only — creates test/gui-client-roles-pause-payload.test.ts and edits no src or existing test file; shares no file with the waiting Inbox-prompt-actions entry or with the Salvage-actions entry (each creates its own new test file), so the changes merge in any order; re-read the rowAction arms, the route table's lookup key and handlePauseRole's seeded-root forms at implementation time because main moves)

**Goal.** The Roles card paints each row a Pause button, a Pause-for-duration button that opens the 30m/1h/2h/8h/standing chooser, and a Resume button while the row is paused; rowAction's pause, pause-for and resume arms in src/ui/gui/gui-client-roles.ts's row-actions region post { role, paused, forSeconds? } to "/api/pause-role" and flash the served document's outcome. Both halves are pinned in isolation — the client half against hand-built { ok, changed } answers (test/gui-client.test.ts), the handler half through the live server with hand-built bodies (test/gui-operator.test.ts) — but nothing feeds the client's recorded ask into the very handler the route table names, or answers the served document back into the rig. The `changed` field is the join's risk point: the flash branches ("paused — it starts no new runs" against "was already paused", "resumed" against "was not paused") read it from the served document, and only the real handler's idempotence produces its false — a hand-built answer pins the wording but never the producer. A one-sided path rename, a `paused`/`forSeconds`/`changed`/`until` field rename, or a dropped flash branch ships green while the row controls deaden or paint the wrong state sentence. This entry is the join: recorded ask → real handler → served document → painted flash.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-roles-pause-payload.test.ts builds the rig test/gui-client.test.ts's row-action rig already uses — clientScope (test/helpers/gui-client-scope.ts) over clientRegion("format"), clientRegion("err-message"), clientRegion("post-action") and clientRegion("row-actions") (src/ui/gui/gui-client-roles.ts's row-actions:start/end band), exporting rowAction and rolePauseMenuOpen — injecting the record-and-answer postJson stand-in the family uses (records { path, body } and answers from a mutable serve state — resolving 2xx documents and rejecting non-2xx with apiError's wrapper "path failed: HTTP <status> — <error>", the mirror test/gui-client-restart-payload.test.ts pins, its catch painting "error: " + the sentence through flashError), a showFlash recorder, and the closeMenus/refresh/rerender/setTarget/focusComposer/setTimeout no-ops the existing rig injects, so the real postAction and flashError run. The arms fire rowAction directly — the click dispatch and dataset handoff are test/gui-client-roles-rows.test.ts's, and this file joins the ask-to-handler-to-flash chain, not the listener: pause and resume over role "feature"; pause-for with forSeconds 3600 (the "1h" choice) and 0 (the "standing" choice — timed is forSeconds > 0, so the client posts no forSeconds field); pause-for with no seconds (the chooser opens, no ask recorded). Each recorded body then goes through fakeReq(JSON.stringify(body)) into the very handler the route table names — handlePauseRole (src/gui/gui-team-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as "POST /api/pause-role" in src/gui/gui-routes.ts) — over captureJson on a makeRepo + initProject root (test/fixtures/repo-fixtures.ts, src/init/init.ts) whose seeded config names "feature" (test/gui-operator.test.ts's pause-role seed reads the same root). The pause arms share one root and run in drive order — pause, re-pause, resume, re-resume, timed pause — so the re-pause arm reads the marker the first pause wrote and the resume arms lift it; the marker on disk is read back with readJson(pausedRolesPath(root)) (src/paths.ts, test/helpers/json-read.ts). The served documents answer back into the rig's postJson stand-in — the serve state set per arm and the arm re-fired so the real postAction paints the flash from the served document, asks accumulating in drive order — and the route-key check mirrors the family's (buildGuiRoutes's Object.hasOwn over "POST " + the recorded path). The refusal arms mutate the recorded bodies the way test/gui-client-failures-release-payload.test.ts mutates its hit body: the pause body with `paused` dropped (requirePausedFlag's 400 — gotSuffix(undefined) appends nothing, src/text/text.ts, so the served error is exactly "paused must be a boolean"), the resume body with forSeconds: 60 added (pauseForSecondsMs's 400, "forSeconds only applies when pausing (paused: true)"), and the pause body's role replaced with an unconfigured id (requireRole's 400, `unknown role "nope" (valid ids: ` prefix over the seeded root's catalog list — test/gui-operator.test.ts regex-pins that list starting "feature, bugfix").

**Files touched.** test/gui-client-roles-pause-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **Each arm records exactly the ask the route table names.** rowAction("pause", "feature") records { path: "/api/pause-role", body: { role: "feature", paused: true } }; resume → the same path with paused: false; pause-for with 3600 → { role: "feature", paused: true, forSeconds: 3600 }; pause-for with 0 → { role: "feature", paused: true } with no forSeconds field; pause-for with no seconds records no ask and leaves rolePauseMenuOpen("feature") true. Each recorded path deep-equals a lookup key of buildGuiRoutes's table under the POST method ("POST " + path, Object.hasOwn).

2. **The real handler answers each recorded ask over the seeded root.** Feeding each body through fakeReq, in drive order: the first pause answers 200 { ok: true, changed: true, paused: true } and readJson(pausedRolesPath(root)).roles deep-equals ["feature"]; the re-pause answers 200 { ok: true, changed: false, paused: true } and leaves the one marker entry; the resume answers 200 { ok: true, changed: true, paused: false } and the last removal deletes the marker file; the re-resume answers changed: false; the timed pause answers 200 carrying until within the call's before/after window (≈ t0 + 3_600_000) and the marker carries that until — each expected document hand-written from handlePauseRole's sendJson and the pauseRole/resumeRole return contracts (src/gui/gui-team-commands.ts, src/team/team-state.ts), never copied from the code's output. The refusal bodies answer 400 and write no marker: the body missing `paused` with the served error "paused must be a boolean"; the resume body carrying forSeconds with "forSeconds only applies when pausing (paused: true)"; the unknown role with an error starting `unknown role "nope" (valid ids: `.

3. **The served documents answer back into the rig and the painted flash reads the served changed-state.** Answering each served document through the real postAction: the changed-true pause flashes "feature paused — it starts no new runs"; the changed-false re-pause flashes "feature was already paused"; the changed-true resume flashes "feature resumed"; the changed-false re-resume flashes "feature was not paused"; the timed pause flashes "feature paused for 1h" (humanSeconds(3600), src/text/datetime.ts); the standing choice flashes "feature paused — it starts no new runs". Each refusal's stand-in rejects with the wrapper and postAction's catch paints "error: /api/pause-role failed: HTTP 400 — <the served error sentence>" through flashError. No bare fallback or dropped field ever paints — "undefined" appears in no flash.

4. **A one-sided rename reddens this file.** Renaming the "/api/pause-role" path string in rowAction's chain fails criterion 1's recorded asks and the route-key check; renaming `paused` in the body build or requirePausedFlag's read answers 400 on every ask (criterion 2's hits fail); renaming `forSeconds` posts a deadlineless body and the timed hit's until assertion fails; renaming `changed`, `paused` or `until` in handlePauseRole's sendJson degrades criterion 3's flashes (the changed-false arms paint the changed-true sentences, or "undefined"); dropping the client's changed branch ships "paused — it starts no new runs" over an already-paused row; dropping the timed branch's forSeconds guard posts forSeconds on a standing pause and the handler answers 400 where the operator expected a pause.

5. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-roles-pause-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts; every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the row surface's click dispatch and dataset handoff (test/gui-client-roles-rows.test.ts — stays); the client-side ask shapes and flash wording against hand-built answers (test/gui-client.test.ts's row-action rig — stays); the handler's own marker shapes, idempotence, instance-key lifting and 400 guards over the live server (test/gui-operator.test.ts — stays); the sidebar's team-pause control (test/gui-client-pause-payload.test.ts — stays); the row's wake/wake-cancel/reset-counters/abort/disable arms (each has its own payload coverage or the row-action rig's pin); postAction/flashError/apiError's internals (the rig's postJson stand-in is a seam — this file pins the wrapper shape reaching the flash, the form test/gui-client-restart-payload.test.ts already mirrors). This file joins the pause-role asks and nothing beyond them.

**Anchors verified at main cd7430513.** rowAction's arms and path chain — src/ui/gui/gui-client-roles.ts's row-actions region (row-actions:start): the `pausing || action === "resume" ? "/api/pause-role"` chain, the { role, paused, ...(timed ? { forSeconds } : {}) } body build with timed = pause-for && forSeconds > 0, ROLE_PAUSE_CHOICES [[1800, "30m"], [3600, "1h"], [7200, "2h"], [28800, "8h"], [0, "standing"]], the roleChooser's 10s open, and the flash callback's serverMessage(d) ?? changed-branch wording. The handler — handlePauseRole in src/gui/gui-team-commands.ts over readRoleBody (src/gui/gui-endpoint-common.ts) → requireRole/requirePausedFlag (src/gui/gui-args.ts — requirePausedFlag sends "paused must be a boolean" + gotSuffix; gotSuffix(undefined) = "" in src/text/text.ts) → pauseForSecondsMs ("forSeconds only applies when pausing (paused: true)", the shared boundedSecondsMs rule) → pauseRole/resumeRunnerKeys (src/team/team-state.ts — the marker write, the changed-false idempotence, the base/instance key lifting, the last removal deleting the file) → sendJson 200 { ok, changed, paused, until? }; the "POST /api/pause-role" route key in src/gui/gui-routes.ts. The rig — clientScope/clientRegion (test/helpers/gui-client-scope.ts), the row-action rig's region list and injection set (test/gui-client.test.ts's "a role's controls post explicit states..." test), the post-action region (src/ui/gui/gui-client.ts's post-action:start/end — postAction, flashError, serverMessage) and the format region's human-seconds-fmt band; the record-and-answer postJson stand-in (test/gui-client-failures-release-payload.test.ts's releaseRecorder shape); fakeReq/captureJson (test/fakes/fake-res.ts); makeRepo/initProject (test/fixtures/repo-fixtures.ts, src/init/init.ts); readJson (test/helpers/json-read.ts); pausedRolesPath (src/paths.ts); humanSeconds(3600) = "1h" (src/text/datetime.ts). The family precedents — test/gui-client-pause-payload.test.ts (the team-pause join, whose entry scoped handlePauseRole out), test/gui-client-restart-payload.test.ts's wrapper mirror, test/gui-client-failures-release-payload.test.ts's record/handler/answer-back phases and refusal-body mutation.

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
