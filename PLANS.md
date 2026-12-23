# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Roles card's per-row Stop control's two-click ask to the very handleAbort the live server routes to — a new test drives the row-action rig's abort arm over a seeded repo root (the first click arms the role's confirm slot and posts nothing, the confirming second click posts, and a first click on another role re-arms instead of posting), records the posted { path, body }, feeds the recorded ask through fakeReq into handleAbort's real three-argument form, asserts the served documents — the 409 not-live refusal that writes no marker, the 200 live hit carrying the CLI's confirmation sentence with the { at } marker on disk, the 200 director variant naming the discarded prompt, and the 400 bad-role refusal — and answers each served document back into the rig's postJson stand-in, rejecting non-2xx with apiError's wrapper shape, so the real postAction paints the served message as the flash and the marker read-back shows the abort request — so a one-sided path, role-field, message-field or disarm rename reddens this file instead of silently deadening the row's Stop control (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Roles-row abort surface: the client half is pinned in test/gui-client.test.ts's "a role's controls post explicit states, and an abort needs a confirming second click" rig — rowAction fires against hand-built { ok, message } answers and pins the ask shape, the per-role arming, the disarm-on-fire and the "error: …" flashes, but never feeds a recorded ask into the handler — the row button's own two-click wiring in test/docs-cli-control-actions.test.ts, the served side in test/gui-operator.test.ts's "POST /api/abort writes the marker for a live team, answers 409 when not, 400 for bad roles" over a live server with hand-built bodies, the endpoint's transport reach in test/gui-server-transport.test.ts's endpoint loop, and the abort-all twin's seam join in test/gui-client-abort-all-payload.test.ts, which scopes handleAbortAll and leaves the per-row abort out — but no test feeds a recorded ask into the handler or answers the served document back into the rig; a grep of "/api/abort" across test/ at main d8b0bbaa6 finds the path only in those four files, never in a *payload* test; test-only — creates test/gui-client-roles-abort-payload.test.ts and edits no src or existing test file; shares no file with the waiting Inbox-prompt-actions entry or the Roles-row-pause entry (each creates its own new test file), so the changes merge in any order; re-read the abort arm's per-role confirm-slot arming, the route table's lookup key and handleAbort's seeded-root forms — including the writeOrchestratorMarker live-team seed and the director message variant — at implementation time because main moves)

**Goal.** The Roles card paints each row a Stop control whose first click arms a per-role confirm slot (the button turns to "Stop?") and whose confirming second click posts { role } to /api/abort and flashes the served outcome. Both halves are pinned in isolation: test/gui-client.test.ts fires the arm against hand-built answers — including a hand-thrown "HTTP 409 — no harness is running" Error — test/gui-operator.test.ts drives the handler over a live server with hand-built bodies, and test/gui-client-abort-all-payload.test.ts joins only the abort-all twin — but nothing feeds the row's recorded ask into the very handler the route table names (handleAbort, "POST /api/abort" in src/gui/gui-routes.ts), or answers the served document back into the rig. A path-string rename in rowAction's ternary path builder, a `role`-field rename in the handler's body read, a `message`-field rename in the 200 sentence, or a dropped disarm-on-fire ships green while the Stop control deadens, posts an ask the handler answers 400 on, or paints the wrong flash. This entry is the join: recorded ask → real handler → served document → painted flash + marker on disk.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-roles-abort-payload.test.ts builds the row-actions rig the abort-all payload test mirrors — clientScope over ["format", "err-message", "post-action", "row-actions"] exporting rowAction and abortConfirming (the same export test/gui-client.test.ts's row-action rig already reads from this region) — with a record-and-answer postJson stand-in (the postRecorder shape of test/helpers/gui-client-scope.ts extended with a per-phase mutable serve state: a 2xx document resolves, a non-2xx document rejects with an Error carrying apiError's wrapper shape — the live apiError at src/ui/gui/gui-client.ts builds "path failed: HTTP <status> — <the body's error sentence>", the mirror test/gui-client-restart-payload.test.ts pins) plus closeMenus/refresh/rerender/setTarget/focusComposer no-ops. The arm fires rowAction directly (the button's click wiring is pinned elsewhere): the first click on "feature" arms without posting and leaves abortConfirming("qa") false (per-role keying); a first click on "qa" re-arms instead of posting; the confirming second click on "feature" records { path: "/api/abort", body: { role: "feature" } } and disarms. The recorded ask then goes through fakeReq(JSON.stringify(body)) into handleAbort's real three-argument form (imported from src/gui/gui-endpoint-commands.js's re-export, routed as "POST /api/abort" in src/gui/gui-routes.ts) over captureJson on a seeded root — makeRepo + initProject (test/fixtures/repo-fixtures.ts); the live-team arms seed writeOrchestratorMarker (test/fixtures/log-fixtures.ts), the not-live arm seeds no marker. The refusal arms mutate the recorded body: { role: "bogus" } and {} served through the same handler. The served documents answer back into the rig's postJson stand-in, and the painted flash and the marker read-back (readJson(abortRequestPath(root, role)), src/paths.ts) are asserted; the route-key check mirrors the family's (buildGuiRoutes's Object.hasOwn over "POST " + the recorded path).

**Files touched.** test/gui-client-roles-abort-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **The arm records exactly the ask the route table names.** The first abort click on a role records no ask and leaves abortConfirming(role) true while a different role stays unconfirmed; a first click on the second role arms it without posting; the confirming second click records { path: "/api/abort", body: { role: "feature" } } and leaves abortConfirming("feature") false. The recorded path deep-equals a lookup key of buildGuiRoutes's table under the POST method ("POST " + path, Object.hasOwn).

2. **The real handler answers each recorded ask over the seeded root.** Feeding the recorded body through fakeReq: with no orchestrator marker the root serves 409 { error: "tumwater is not running — start it with `tumwater start` first" } and abortRequestPath(root, "feature") does not exist; with writeOrchestratorMarker the root serves 200 { ok: true, message: "abort requested for feature — the running team applies it within ~2s" } and readJson(abortRequestPath(root, "feature")).at is greater than 0; the director-role ask serves a 200 whose message matches /prompt will be discarded/; the mutated { role: "bogus" } and {} bodies serve 400 whose error names the accepted ids and write no marker — each expected document hand-written from the handler's contract (handleAbort in src/gui/gui-operator-commands.ts over the requestAbort core in src/operator/operator-intent.ts, whose 409/400 texts test/gui-operator.test.ts's live-server pin already quotes), never copied from the code's output.

3. **The served documents answer back into the rig and the painted flash reads them.** Answering the 200 document through the real postAction flashes the served message verbatim ("abort requested for feature — the running team applies it within ~2s"); answering the 409 document rejects through the wrapper shape and flashes "error: /api/abort failed: HTTP 409 — tumwater is not running — start it with `tumwater start` first" through postAction's catch → flashError; the marker read-back after the live arm shows the request on disk. No bare fallback ("feature: done") ever appears where the served message belongs.

4. **A one-sided rename reddens this file.** Renaming "/api/abort" in rowAction's path ternary fails criterion 1's recorded ask and the route-key check; renaming `role` in the handler's body read turns every Stop click into a 400 (criterion 2); renaming `message` in the 200 sentence degrades the answer-back flash to the "feature: done" fallback (criterion 3); dropping the disarm-on-fire leaves the slot armed for a click that posts nothing new; dropping the per-role keying lets one role's arming fire another's.

5. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-roles-abort-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts; every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the abort arm's client-side contract against hand-built answers (the landed test/gui-client.test.ts rig — stays); the row button's two-click wiring and the Abort all twin's ask shape (the landed test/docs-cli-control-actions.test.ts — stays); the handler's live-server shapes, 400 guards and malformed-body arm (test/gui-operator.test.ts — stays); the abort-all join (the landed test/gui-client-abort-all-payload.test.ts — stays); the row's pause/resume asks (the waiting Roles-row-pause entry — stays); apiFetch/apiError's internals (the rig's postJson stand-in is a seam — this file pins the wrapper shape reaching the flash, the form test/gui-client-restart-payload.test.ts already mirrors). This file joins the row's abort ask and nothing beyond it.

**Anchors verified at main d8b0bbaa6.** The arm — src/ui/gui/gui-client-roles.ts's row-actions region (row-actions:start): abortConfirming's per-role confirmAbortSlot.armed(role) read, the first-click `action === "abort" && !abortConfirming(role)` arm branch, the path ternary's `action === "abort" ? "/api/abort"` arm, the `{ role }` body build (the pausing/resume/wake branches excluded), the disarm before the post, postAction's flash callback (serverMessage(d) ?? role + ": done" for the abort arm), and the row's "Stop?" button's confirming branch. The handler — src/gui/gui-operator-commands.ts's handleAbort(req, res, root), re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/abort" in src/gui/gui-routes.ts; the 409 "tumwater is not running — start it with `tumwater start` first" not-live refusal writing no marker, the 200 "abort requested for feature — the running team applies it within ~2s" with the { at } marker at abortRequestPath, the director variant's /prompt will be discarded/ message, and the 400 naming the valid ids — as test/gui-operator.test.ts's "POST /api/abort writes the marker for a live team, answers 409 when not, 400 for bad roles" pins them. abortRequestPath (src/paths.ts); writeOrchestratorMarker (test/fixtures/log-fixtures.ts); apiError's wrapper (src/ui/gui/gui-client.ts's CORE_JS — "path failed: HTTP <status> — <error sentence>"); the rig idioms — clientScope/postRecorder (test/helpers/gui-client-scope.ts), fakeReq/captureJson (test/fakes/fake-res.ts), makeRepo/tmpdir (test/fixtures/repo-fixtures.ts), readJson (test/helpers/json-read.ts), and the abort-all payload test's rowScope mirror (test/gui-client-abort-all-payload.test.ts).

### Join the Roles card's per-row "Reset counters" control's ask to the very handleResetCounters the live server routes to — a new test drives the row-action rig's reset-counters arm over a seeded repo root, records the posted { path, body }, feeds the recorded ask through fakeReq into handleResetCounters's real three-argument form, asserts the served documents — the 200 scoped hit that zeroes only the named role's counters and writes the { at, roles } marker, and the 400 bad-role refusal that leaves the counters untouched — and answers each served document back into the rig's postJson stand-in, rejecting non-2xx with apiError's wrapper shape, so the real postAction paints the served message as the flash and the counter and marker read-back show the scoped reset — so a one-sided path, role-field or message rename reddens this file instead of silently deadening the row's Reset counters control (planned 2026-12-23 by the plan role; standalone — no sibling series; the payload-to-render family's Roles-row reset-counters surface: the client half is pinned in test/gui-client.test.ts's row-action rig — rowAction("reset-counters", "feature") fires against a hand-built { ok, message } stand-in answer and pins the ask shape { path, body: { role } } and the flash, but never feeds a recorded ask into the handler; the card-header `$("resetall")` listener's all-roles `{}` body join landed in test/gui-client-card-actions-payload.test.ts, which scopes the per-role row arm out; the served side in test/gui-operator.test.ts's "POST /api/reset-counters zeroes counters like `tumwater reset-counters` and rejects bad bodies" over a live server with hand-built bodies; but no test feeds a recorded row ask into handleResetCounters or answers the served document back into the rig; a grep of "/api/reset-counters" across test/gui-client-*payload*.test.ts finds the path only in card-actions-payload's all-roles arm, never a per-role row fire or handler feed; test-only — creates test/gui-client-roles-reset-counters-payload.test.ts and edits no src or existing test file; shares no file with the waiting Roles-row-abort entry (each creates its own new test file), so the changes merge in any order; re-read the reset-counters row arm's one-click path, the route table's lookup key, and handleResetCounters's seeded-root forms — including requestResetCounters's offline zeroing and marker write — at implementation time because main moves)

**Goal.** The Roles card paints each row a "Reset counters" button (src/ui/gui/gui-client-drawer.ts's role drawer, btn("reset-counters", "refresh", "Reset counters")); rowAction's reset-counters arm in src/ui/gui/gui-client-roles.ts's row-actions region posts { role } to "/api/reset-counters" — one click, no confirm slot, unlike the row's abort and disable arms — and flashes the served document's message. Both halves are pinned in isolation — the client half against a hand-built { ok, message } answer (test/gui-client.test.ts's row-action rig), the all-roles `{}` body join through the card header's resetall listener (test/gui-client-card-actions-payload.test.ts), the handler half through the live server with hand-built bodies (test/gui-operator.test.ts) — but nothing feeds the per-role row's recorded ask into the very handler the route table names, or answers the served document back into the rig. The `role` field is the join's risk point: handleResetCounters reads read.role and, when it is undefined, defaults to every configured role (configuredRoleIds) — so a body that drops or renames `role` zeroes the whole team and names every role in the flash, where the row's one-role reset must zero and name exactly one. A one-sided path rename, a `role`-field rename, or a message-field rename ships green while the row control deadens or zeroes the wrong scope. This entry is the join: recorded ask → real handler → served document → painted flash, with the counter and marker read-back proving the scope.

**Approach.** One new test file, no src or existing-test edit: test/gui-client-roles-reset-counters-payload.test.ts builds the rig test/gui-client.test.ts's row-action rig already uses — clientScope (test/helpers/gui-client-scope.ts) over clientRegion("format"), clientRegion("err-message"), clientRegion("post-action") and clientRegion("row-actions") (src/ui/gui/gui-client-roles.ts's row-actions:start/end band), exporting rowAction — injecting the record-and-answer postJson stand-in the family uses (records { path, body } and answers from a mutable serve state — resolving 2xx documents and rejecting non-2xx with apiError's wrapper "path failed: HTTP <status> — <error>", the mirror test/gui-client-restart-payload.test.ts pins, its catch painting "error: " + the sentence through flashError), a showFlash recorder, and the closeMenus/refresh/rerender/setTarget/focusComposer/setTimeout no-ops the existing rig injects, so the real postAction and flashError run. The arm fires rowAction("reset-counters", "feature") directly — the click dispatch and dataset handoff are test/gui-client-roles-rows.test.ts's, and this file joins the ask-to-handler-to-flash chain, not the listener. The recorded body goes through fakeReq(JSON.stringify(body)) into the very handler the route table names — handleResetCounters (src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as "POST /api/reset-counters" in src/gui/gui-routes.ts) — over captureJson on a makeRepo + initProject root (test/fixtures/repo-fixtures.ts, src/init/init.ts) whose seeded config names "feature" and "bugfix". The root seeds two roles' runner state with runs > 0 (freshRunnerState/saveRunnerState/loadRunnerState, the seed test/gui-operator.test.ts's reset-counters test uses) so the scope is observable: resetting "feature" must zero feature and leave bugfix untouched. The served document answers back into the rig's postJson stand-in — the serve state set per arm and the arm re-fired so the real postAction paints the flash from the served document — and the route-key check mirrors the family's (buildGuiRoutes's Object.hasOwn over "POST " + the recorded path). The on-disk effects read back with loadRunnerState(root, "feature").runs (zeroed) and readJson(resetRequestPath(root)) (src/paths.ts, test/helpers/json-read.ts — the { at, roles } marker). The refusal arm mutates the recorded body the way test/gui-client-failures-release-payload.test.ts mutates its hit body: the body's role replaced with an unconfigured id (readRoleBody → requireRole's 400, the `unknown role "nope" (valid ids: ` prefix over the seeded root's catalog — src/gui/gui-args.ts, test/gui-operator.test.ts regex-pins that list starting "feature, bugfix").

**Files touched.** test/gui-client-roles-reset-counters-payload.test.ts (new — the only file; no src, no existing test, no docs).

**Acceptance criteria.**

1. **The arm records exactly the ask the route table names.** rowAction("reset-counters", "feature") records { path: "/api/reset-counters", body: { role: "feature" } } — one ask, one click, no confirm slot arming. The recorded path deep-equals a lookup key of buildGuiRoutes's table under the POST method ("POST " + path, Object.hasOwn).

2. **The real handler answers the recorded ask over the seeded root.** Feeding the body through fakeReq, the reset answers 200 { ok: true, message: "counters reset for feature — takes effect on the next `tumwater start` (tumwater is not running)" } — the offline applyClause wording (src/operator/operator-intent.ts's requestResetCounters/applyClause, no orchestrator marker on the seeded root); loadRunnerState(root, "feature").runs is 0 and loadRunnerState(root, "bugfix").runs is unchanged from its seeded value (the scope proof — a `role`-field rename to the all-roles default would zero both and name both); readJson(resetRequestPath(root)) carries an at within the call's before/after window and roles deep-equals ["feature"] — each expected document hand-written from handleResetCounters's sendJson and requestResetCounters's return contract, never copied from the code's output. The refusal body — the recorded body with role replaced by "nope" — answers 400 whose served error starts `unknown role "nope" (valid ids: ` and leaves both roles' runs untouched.

3. **The served document answers back into the rig and the painted flash reads it.** Answering the 200 document through the real postAction flashes the served message verbatim — "counters reset for feature — takes effect on the next `tumwater start` (tumwater is not running)" — never the row's ": done" fallback. Answering the 400 document through the rig's rejecting stand-in, postAction's catch paints "error: /api/reset-counters failed: HTTP 400 — <the served error sentence>" through flashError. No bare fallback or dropped field ever paints — "undefined" appears in no flash.

4. **A one-sided rename reddens this file.** Renaming the "/api/reset-counters" path string in rowAction's chain fails criterion 1's recorded ask and the route-key check; renaming `role` in the body build or handleResetCounters's read posts an idless body that the handler reads as the all-roles default — criterion 2's bugfix-untouched assertion fails and the flash names every role; renaming `message` in handleResetCounters's sendJson degrades criterion 3's flash to the ": done" fallback or "undefined"; dropping the offline zeroing or the marker write fails criterion 2's loadRunnerState/resetRequestPath read-back.

5. The change compiles and the test passes: `node scripts/tsc.mjs` clean (TS 7, unpiped), then stamp-build and the project's check over test/gui-client-roles-reset-counters-payload.test.ts green; the file's temp dirs come from tmpdir() in test/fixtures/repo-fixtures.ts; every comment line stays within 100 code points (the comment-width gate).

**Out of scope** (pinned elsewhere, or left as it is): the row surface's click dispatch and dataset handoff (test/gui-client-roles-rows.test.ts — stays); the client-side ask shape and flash wording against a hand-built answer (test/gui-client.test.ts's row-action rig — stays); the card-header resetall/wakeall all-roles `{}` listeners (test/gui-client-card-actions-payload.test.ts — stays); the handler's own all-roles default, id validation and malformed-body guards over the live server (test/gui-operator.test.ts — stays); the row's pause/resume asks (the landed test/gui-client-roles-pause-payload.test.ts — stays), the abort arm (the waiting Roles-row-abort entry — stays), and the disable/wake/wake-cancel arms (the landed test/gui-client-enable-disable-payload.test.ts and test/gui-client-wake-payload.test.ts — stay); postAction/flashError/apiError's internals (the rig's postJson stand-in is a seam — this file pins the wrapper shape reaching the flash, the form test/gui-client-restart-payload.test.ts already mirrors). This file joins the per-role reset-counters ask and nothing beyond it.

**Anchors verified at main 8a0e36f1e.** rowAction's reset-counters arm — src/ui/gui/gui-client-roles.ts's row-actions region (row-actions:start/end): the path ternary's `action === "reset-counters" ? "/api/reset-counters"` arm, the body build's `{ role }` else-branch (reset-counters is neither pausing/resume nor wakeIn), and the flash callback's `serverMessage(d) ?? …` default (reset-counters names no special branch, so the served message paints verbatim). The handler — handleResetCounters in src/gui/gui-operator-commands.ts over readRoleBody (src/gui/gui-endpoint-common.ts, allowMissing true → read.role undefined defaults to configuredRoleIds) → requestResetCounters (src/operator/operator-intent.ts — the offline zeroCounters/saveRunnerState write, the writeJsonAtomic resetRequestPath marker { at, roles }, the `counters reset for <roles> — <applyClause>` return; applyClause's offline branch "takes effect on the next `tumwater start` (tumwater is not running)"); resetRequestPath (src/paths.ts — tumwaterDir(root)/reset-counters.json); the "POST /api/reset-counters" route key in src/gui/gui-routes.ts. The rig — clientScope/clientRegion/postRecorder (test/helpers/gui-client-scope.ts), the row-action rig's region list and injection set (test/gui-client.test.ts's "a role's controls post explicit states..." test, which exports rowAction over ["format", "err-message", "post-action", "row-actions"]), the post-action region (src/ui/gui/gui-client.ts's post-action:start/end — postAction, flashError, serverMessage) and apiError's wrapper (src/ui/gui/gui-client.ts — `path + " failed: HTTP " + r.status + " — " + detail`); fakeReq/captureJson (test/fakes/fake-res.ts); makeRepo/initProject (test/fixtures/repo-fixtures.ts, src/init/init.ts); freshRunnerState/saveRunnerState/loadRunnerState (test/gui-operator.test.ts's reset-counters seed); readJson (test/helpers/json-read.ts); requireRole's `unknown role <id> (valid ids: …)` 400 (src/gui/gui-args.ts). The family precedents — test/gui-client-card-actions-payload.test.ts (the all-roles resetall join, whose serveResetCounters feeds handleResetCounters through fakeReq), test/gui-client-restart-payload.test.ts's wrapper mirror and refusal flash, test/gui-client-failures-release-payload.test.ts's record/handler/answer-back phases and refusal-body mutation.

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
