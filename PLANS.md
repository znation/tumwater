# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Backlog card's New form /api/backlog-file POST to the very handleBacklogFile the live server routes to, and the document that handler serves answered back into the Filed flash: a new test runs the full GUI_CLIENT_BACKLOG_JS blob over the new-Function rig of test/gui-client-prompt-text-payload.test.ts — the ESC_LINE, click-delegate, err-message, format, labels and view-model regions plus the $ stand-in that captures the panel's registered "backlog" click listener — extended with the two stand-ins the save arm reaches: a postAction that records { path, body } and answers from the served documents while calling the client's okMsg callback into the showFlash recorder (the real postAction's shape — apiFetch throws on a non-2xx, so the stand-in carries no error arm), and the real uncommittedTail extracted from GUI_CLIENT_BOOT_JS's source text the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE, so the tail wording stays the boot region's own — the test renders the gui-client-team New form test's status literal, drives beginBacklogNew for the plan and bug kinds, sets the #backlognew input and #backlognewbody textarea stand-ins' values, fires the registered listener with a target whose closest answers the Save button's selector with the dataset kind the form painted, deep-equals each recorded ask against { path: "/api/backlog-file", body: { kind, title, body } } — the title the client's trim, the body the textarea's raw value — feeds each recorded body through fakeReq(JSON.stringify(body)) into handleBacklogFile over captureJson over a tmpdir root seeded with writeBacklogFile, and asserts the filing the client's ask produced lands on disk — PLANS.md carrying the "### <title> (reported by the user" heading with the core-normalized body and BUGS.md the bug's, the wake queues carrying planWakeText/bugWakeText through queuedTexts for the roles the filings wake — and the served 200 documents deep-equal { ok: true, file, title, committed: false } — then answers the served documents back into the rig's postAction and asserts the painted flashes read the served documents' own fields — "Filed: <served title>" carrying uncommittedTail's ", but NOT committed to main (uncommitted in the checkout)" off the served committed false and dropping the tail off the same document spread with committed true — plus the empty-title guard recording no ask — so a one-sided shape change reddens this file instead of silently degrading the card's filing path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's backlog-file POST surface: the landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer), the settings-config GETs (/api/config and /api/config-diff), brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues), run drill-down (/api/run), drawer-text (/api/transcript, /api/prompt-show), entry-drawer (/api/backlog?file=&index=), drawer-role (/api/role), post-merge-reviews (/api/reviews-match, /api/post-review-show), backlog-match (/api/backlog-match) and prompt-text (/api/prompt-text) — each joined a served GET document into its view's render regions, the in-flight config-write entry joins the Settings view's config-set/config-unset POST pair and the pending composer entry joins the composer's /api/prompt and /api/prompt-role POSTs — but the Backlog card's New form POST, the dashboard's filing door for plans and bugs, has no such join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-team.test.ts — "the Plans and Bugs tabs offer a New form that survives polls and drops on a tab switch" drives beginBacklogNew and asserts the painted input/textarea/Save markup plus a source regex over the blob (/body: bodyBox \? bodyBox\.value : ""/), never recording the ask — while the served side is pinned self-referentially in test/gui-endpoints.test.ts's serveBacklogFile tests — "handleBacklogFile files a bug or plan and wakes its role, and 400s bad input untouched" and "handleBacklogFile files an optional normalized body and 400s a bad one untouched", the served documents deep-equalled against their own seeds and the wake queues read through queuedTexts — the commit surface in test/backlog-commit.test.ts's "POST /api/backlog-file commits the entry on main", and test/docs-cli-steer-backlog-drawer.test.ts's "the New form files an entry with an optional markdown body and wakes its role", which measures the handler over hand-built bodies ({ kind: "bug", title: "  crash   on start ", body: "Steps.\n1. go\n" }), never a recorded client ask — so renaming `title` in handleBacklogFile's sendJson and updating the gui-endpoints pin the way a one-sided change would leaves the Filed flash reading "Filed: undefined" over every filing with both suites green; renaming `kind` in the client's ask build (freshSave.dataset.kind) or in checkedBacklogKind's body read leaves the handler answering 400 over every New-form filing; renaming `title` or `body` in the client's reads (input.value, bodyBox.value) posts undefined into a handler reading undefined and files empty-titled or bodyless entries; renaming the "/api/backlog-file" path string leaves the recorded ask and the route table disagreeing; and renaming `committed` in the served document or in uncommittedTail's d.committed === false read degrades the tail over an uncommitted filing — each with every suite green; a PLANS-DONE grep for "backlog-file-payload", "gui-client-backlog-file" and "Filed:" finds no seam entry — the hits are the staging-findings write-door entry (the handler's checks, not the join), the drawer docs pin family (doc-row measurements over hand-built bodies) and the prompt-text entry, whose body names "the New form's /api/backlog-file POST" a literal-pin surface, and the in-flight config-write entry, whose body names it a future candidate this entry takes; the handler's 400 guards, postAction's shared error arm (apiFetch's throw) and the drawer's backlog-edit/cancel/retire/top/bottom POSTs stay pinned in isolation and out of scope; independent of the in-flight config-write entry (whose build creates test/gui-client-settings-config-write-payload.test.ts), of the in-flight logs entry (whose build creates test/gui-client-logs-payload.test.ts) and of the pending composer entry (whose build creates test/gui-client-composer-payload.test.ts) — this entry creates test/gui-client-backlog-file-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main d627d6f36 — the save arm in src/ui/gui/gui-client-backlog.ts (beginBacklogNew/endBacklogNew and the $("backlog") click listener's backlognewsave branch: input.value.trim()'s empty-title return, bodyBox.value, postAction("/api/backlog-file", { kind: freshSave.dataset.kind, title, body }, (d) => "Filed: " + d.title + uncommittedTail(d)), renderBacklog's backlogStatus assignment the beginBacklogNew repaint reads); uncommittedTail in src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS; postAction in src/ui/gui/gui-client.ts's post-action region over apiFetch's !r.ok throw and its showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg); handleBacklogFile's readPostBody, checkedBacklogKind, fileBacklogEntry and its sendJson 200 { ok, file, title, committed } (src/gui/gui-backlog-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as POST /api/backlog-file in src/gui/gui-routes.ts); the prompt-text rig's full-blob new-Function scope, click-listener capture and showFlash/refresh recorders (test/gui-client-prompt-text-payload.test.ts); the New form pins (test/gui-client-team.test.ts); the serveBacklogFile seed and tmpdir/writeBacklogFile (test/gui-endpoints.test.ts, test/fixtures/repo-fixtures.ts); the live commit pin (test/backlog-commit.test.ts); fakeReq/captureJson (test/fakes/fake-res.ts); queuedTexts (test/helpers/queued-prompts.ts) and bugWakeText/planWakeText (src/backlog/backlog-write.ts))

**Goal.** Join the Backlog card's New form — the Plans/Bugs tabs' Save control, the dashboard's door for filing plans and bugs without the CLI — to the very handleBacklogFile the live server routes POST /api/backlog-file to, and the document that handler serves back into the Filed flash, so a field renamed on either side reddens a test instead of the filing path degrading silently.

**Approach.**
- Rig: the full GUI_CLIENT_BACKLOG_JS blob over the prompt-text rig's new-Function scope (ESC_LINE plus the click-delegate, err-message, format, labels and view-model regions), with the prompt-text rig's stand-in set — the $ that captures the "backlog" click registration, ElementStub, recall, getJson answering {}, paintPanel/icon/openEntryKey/store/lastStatus — plus three additions: a postAction stand-in recording { path, body } and answering from a served-documents map while calling okMsg(d) into the showFlash recorder (the real postAction's shape; no error arm — apiFetch's throw is the shared core's, pinned elsewhere); the real uncommittedTail, its function text extracted from GUI_CLIENT_BOOT_JS's source the way gui-client-scope.ts extracts SERVER_MESSAGE_LINE and run in the blob's scope; and $ stubs carrying .value for #backlognew and #backlognewbody.
- Drive: renderBacklog the gui-client-team New form test's status literal (which sets the blob's backlogStatus the beginBacklogNew repaint reads), beginBacklogNew("plan") — the repaint painting the form the assertions read — set the input's value "  add z " and the textarea's value, fire the captured listener with a target whose closest answers "button[data-action='backlognewsave']" with { dataset: { kind: "plan" } } and null for the seriestoggle/backlognew/backlognewcancel selectors, and deep-equal the recorded ask.
- Serve: feed the recorded body through fakeReq(JSON.stringify(body)) into handleBacklogFile over captureJson over a tmpdir root seeded with writeBacklogFile for both files (the gui-endpoints seed) — assert the served 200 document's fields, the on-disk heading and normalized body, and the wake queue.
- Bug arm: the same drive with beginBacklogNew("bug") and the values "  crash   on start " / "Steps.\n1. go" — the ask's kind, the served file "BUGS.md", the bug's filing under ## Open and the bugfix wake.
- Flash arms: answer the rig's postAction with the served document — the flash reads "Filed: <served title>" carrying the tail — then with the same document spread with committed true — the flash drops the tail.
- Empty-title guard: the input's value "" (or whitespace only) records no ask and flashes nothing.
- Drift checks during the build, each confirmed and restored: rename `title` in handleBacklogFile's sendJson and update the gui-endpoints pin the way a one-sided change would — the flash and served-document assertions must redden; rename `kind` in the client's ask build and update the team test's source regex — the recorded-ask assertion must redden; rename the "/api/backlog-file" path string and update the drawer docs pin — the recorded-path assertion must redden; rename `committed` in the served document — the tail arm must redden.

**Files touched.** test/gui-client-backlog-file-payload.test.ts (new) — the only file; no src change and no existing test edited.

**Acceptance criteria.**
- The recorded asks deep-equal exactly { path: "/api/backlog-file", body: { kind: "plan", title: "add z", body: <the textarea's raw value> } } and { path: "/api/backlog-file", body: { kind: "bug", title: "crash on start", body: "Steps.\n1. go" } } — the kind the button the form painted carries, the title the client's trim.
- Feeding each recorded body through fakeReq into handleBacklogFile serves 200 { ok: true, file: "PLANS.md", title: "add z", committed: false } and { ok: true, file: "BUGS.md", title: "crash on start", committed: false }; the temp root's PLANS.md carries "### add z (reported by the user" with the core-normalized body, BUGS.md carries "### crash on start (reported by the user" with its body; queuedTexts(root, "feature") and queuedTexts(root, "bugfix") carry planWakeText/bugWakeText naming the entry.
- The showFlash recorder reads "Filed: add z, but NOT committed to main (uncommitted in the checkout)" off the served committed false, and "Filed: add z" with no tail off the same document spread with committed true.
- An empty or whitespace-only #backlognew value records no ask and flashes nothing.
- Renaming `title` in handleBacklogFile's sendJson, `kind`/`title`/`body` in the client's ask build, the "/api/backlog-file" path string, or `committed` in the served document or uncommittedTail's read — updating the existing pins the way a one-sided change would — reddens this file.
- No existing test is edited and no src behavior changes: the gui-endpoints, gui-client-team, backlog-commit and docs-cli-steer-backlog-drawer suites pass untouched alongside the new file.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the commit body names the side fixed.

### Join the dashboard's budget badge editor saveBudget POST to the very handleBudget the live server routes to: a new test drives the operatorScope rig's saveBudget with the cap input's value, deep-equals each recorded ask { path: "/api/budget", body: { maxDailyCostUsd } }, feeds each recorded body through fakeReq(JSON.stringify(body)) into handleBudget over captureJson over an initialized temp repo, asserts the cap write the client's ask produced lands on disk — readJson(configPath(root)) carrying the posted number, the repeat's served document carrying unchanged: true with the config file's bytes unmoved — and the served 200 documents deep-equal { ok: true, maxDailyCostUsd: 25 } and, for the same cap served again, { ok: true, maxDailyCostUsd: 25, unchanged: true } — then answers the served documents back into the rig's postJson and asserts the painted flashes read the served documents' own fields — "Daily cap set to $25" off the changed document, "Daily cap is already $25 — nothing saved" off the same document spread unchanged true, "Daily cap removed" off the served zero-cap document and "Daily cap is already removed — nothing saved" off it spread unchanged true — so a one-sided shape change reddens this file instead of silently degrading the badge editor's save path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's budget-editor POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset POST pair, the in-flight composer entry's build joined the composer's /api/prompt and /api/prompt-role POSTs (merged as e09af1818), the in-flight backlog-file entry (test/gui-client-backlog-file-payload.test.ts) and the in-flight brief entry (test/gui-client-settings-brief-write-payload.test.ts) join the Backlog card's New form and Brief card POSTs — both of those name "the budget and role-cap editors" a future candidate this entry takes — but the sidebar's spend-badge cap editor, the dashboard's door to the daily cost cap, has no such join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client.test.ts — "the cap editor refuses text the browser rejected instead of silently removing the cap" deep-equals the recorded asks against { path: "/api/budget", body: { maxDailyCostUsd: 0 } } and { maxDailyCostUsd: 25 } and pins the capFieldValue rejection flashes, and "the cap editor says when the cap it saved is the one already set" cycles a hand-built { ok: true, unchanged: true } reply through the unchanged wording — never feeds a recorded ask into the handler — while the served side is pinned self-referentially in test/gui-operator.test.ts's "POST /api/budget persists a valid cap and rejects invalid bodies without touching the file", which posts hand-built bodies ({ maxDailyCostUsd: 25 }, 12.34, 0, the 1e24 guard) through the live server and deep-equals the served documents against its own seeds — plus test/config-budget.test.ts's pin of the shared setDailyBudgetUsd setter and test/gui-endpoints.test.ts's /api/budget 1e24 guard — so renaming `maxDailyCostUsd` in handleBudget's body read (src/gui/gui-config-commands.ts) and updating the gui-operator pin the way a one-sided change would leaves the editor posting { maxDailyCostUsd } into a handler reading undefined, answering 400 "maxDailyCostUsd required" on every save with the cap never changing — with both suites green; renaming the "/api/budget" path string in saveBudget's postAction leaves the recorded ask and the route table (src/gui/gui-routes.ts) disagreeing; renaming `unchanged` in unchangedFlag's spread and updating the gui-operator pin degrades the flashes — the repeat paints "Daily cap set to $25" over an unchanged cap instead of the "already — nothing saved" wording; renaming `maxDailyCostUsd` in handleBudget's sendJson reddens the served-document assertion — each with every suite green; a PLANS-DONE grep for "budget" finds no payload-seam entry — the hits are the config-write and composer entries naming the budget and role-cap editors future candidates, the config-budget setter pin and the budget-key validation entries, none a POST join; handleBudget's 400 guards (a missing maxDailyCostUsd, checkDailyBudgetUsd refusals), its 413 oversize arm, its 500 write-failure arm, capFieldValue's badInput/plain-decimal/MAX_SAFE_INTEGER rejection flashes and postAction's flashError catch stay pinned in isolation (test/gui-operator.test.ts, test/gui-client.test.ts) and out of scope; independent of the in-flight backlog-file entry (whose build creates test/gui-client-backlog-file-payload.test.ts) and of the in-flight brief entry (whose build creates test/gui-client-settings-brief-write-payload.test.ts) — this entry creates test/gui-client-budget-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 6e8c9297 — saveBudget/capFieldValue/parseBudgetField/openBudgetEditor in src/ui/gui/gui-client-operator.ts's budget-edit region (GUI_CLIENT_OPERATOR_JS): capFieldValue's badInput guard returning undefined, postAction("/api/budget", { maxDailyCostUsd: value }, (d) => d && d.unchanged ? "Daily cap is already " + (value > 0 ? fmtCap(value) : "removed") + " — nothing saved" : value > 0 ? "Daily cap set to " + fmtCap(value) : "Daily cap removed"); postAction in src/ui/gui/gui-client.ts's post-action region — postJson then showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg), closeMenus, refresh — and fmtCap in its format region; handleBudget's readPostBody('{"maxDailyCostUsd": 25}') → body.maxDailyCostUsd undefined 400 "maxDailyCostUsd required" → checkDailyBudgetUsd → setDailyBudgetUsd → sendJson 200 { ok: true, maxDailyCostUsd, ...unchangedFlag(result) } (src/gui/gui-config-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as "POST /api/budget" in src/gui/gui-routes.ts); readPostBody (src/gui/gui-endpoint-common.ts); setDailyBudgetUsd's writeConfigMutation and its cfg.maxDailyCostUsd === value unchanged-no-write arm (src/config/config-write-whole.ts); checkDailyBudgetUsd (src/config/config-keys.ts); defaultConfig's maxDailyCostUsd 50 the temp repo starts at (src/config/config.ts); the operatorScope rig — clientScope over the ["format", "err-message", "post-action", "click-delegate", "shared-operator", "budget-edit", "pause-control", "stop-control"] chain with its document/$/paintPanel/lastPaint/icon/postJson/showFlash/closeMenus/refresh/openMenu/lastStatus injection set (test/gui-client.test.ts), clientScope/clientRegion/byId/iconStub (test/helpers/gui-client-scope.ts); makeRepo/initProject and readJson/configPath (test/fixtures/repo-fixtures.ts, src/paths.ts, test/helpers/json-read.ts); fakeReq/captureJson (test/fakes/fake-res.ts); and the recorded-ask→handler→answer-back pattern of the landed config-write entry))

**Goal.** The sidebar's spend badge is the operator's door to the daily cost cap: saveBudget
posts the cap input's parsed number to POST /api/budget, and the served 200's presence or
absence of `unchanged` builds the flash ("Daily cap set to $25", "Daily cap removed", and the
"already … — nothing saved" pair). The client side is pinned against a hand-built reply
(test/gui-client.test.ts), the served side against hand-built bodies over a live server
(test/gui-operator.test.ts), but no test feeds the body saveBudget actually posts into
handleBudget — a field renamed on either side leaves every suite green while the cap editor
400s on every save or the flashes lie about an unchanged cap.

**Approach.**
- Rig: the operatorScope rig test/gui-client.test.ts builds — clientScope over the
  ["format", "err-message", "post-action", "click-delegate", "shared-operator", "budget-edit",
  "pause-control", "stop-control"] chain (so the real postAction runs over the injected
  postJson) — narrowed to the parseBudgetField/capFieldValue/saveBudget names, with the same
  injection set: a document stand-in, $ via byId over an els map, paintPanel/lastPaint,
  iconStub, closeMenus/refresh recorders, openMenu null, lastStatus null, and a postJson that
  records { path, body } and answers from a served-document the test sets per arm.
- Drive: els.budgetinput = { value: "25", validity: { badInput: false } }; await
  scope.saveBudget() — the capFieldValue guard passes and postAction records the ask.
- Serve: feed the recorded body through fakeReq(JSON.stringify(body)) into handleBudget
  (imported from src/gui/gui-endpoint-commands.js) over captureJson over a makeRepo +
  initProject root (its defaultConfig carries maxDailyCostUsd 50, so 25 is a change) —
  assert the served 200 document and the on-disk write.
- Repeat: the same ask again over a fresh repo — the served document carries unchanged: true
  and the config file's bytes are unmoved.
- Clear arm: els.budgetinput value "" — capFieldValue reads it as no cap, the ask carries
  { maxDailyCostUsd: 0 }, the served document and on-disk 0 follow, and the repeat says so.
- Answer-back: set the rig's served document to each served 200 (and its unchanged-true
  spread) and drive saveBudget again — the showFlash recorder reads the wording the okMsg
  callback builds from the served document's own fields.
- Drift checks during the build, each confirmed and restored: rename `maxDailyCostUsd` in
  handleBudget's body read and update the gui-operator pin the way a one-sided change would —
  the recorded-ask and served-document assertions must redden; rename the "/api/budget" path
  string in saveBudget's postAction — the recorded-path assertion must redden; rename
  `unchanged` in unchangedFlag's spread and update the gui-operator pin — the unchanged-arm
  flash assertion must redden.

**Files touched.** test/gui-client-budget-payload.test.ts (new) — the only file; no src change
and no existing test edited.

**Acceptance criteria.**
- The recorded asks deep-equal exactly { path: "/api/budget", body: { maxDailyCostUsd: 25 } },
  the same ask repeated, { path: "/api/budget", body: { maxDailyCostUsd: 0 } } off the cleared
  field, and { path: "/api/budget", body: { maxDailyCostUsd: 12.34 } } off a fractional value —
  the numbers the cap input's parsed value carries.
- Feeding each recorded body through fakeReq into handleBudget over captureJson serves 200
  { ok: true, maxDailyCostUsd: 25 } and { ok: true, maxDailyCostUsd: 12.34 } with no `unchanged`
  key, and 200 { ok: true, maxDailyCostUsd: 0 } for the clear; readJson(configPath(root))
  carries the posted number in each case.
- The same cap served a second time answers 200 { ok: true, maxDailyCostUsd: 25, unchanged:
  true } and leaves the config file's bytes identical.
- The showFlash recorder reads "Daily cap set to $25", "Daily cap set to $12.34", "Daily cap
  removed", "Daily cap is already $25 — nothing saved" and "Daily cap is already removed —
  nothing saved" off the served documents and their unchanged-true spreads — each flash built
  from the served document's own fields, not a hand-built reply.
- Renaming `maxDailyCostUsd` in handleBudget's body read or sendJson, the "/api/budget" path
  string in saveBudget's postAction, or `unchanged` in unchangedFlag's spread — updating the
  existing pins the way a one-sided change would — reddens this file.
- The existing pins stay green: test/gui-client.test.ts's cap-editor literals, test/
  gui-operator.test.ts's POST /api/budget pin and test/config-budget.test.ts's setter pin are
  untouched — the change's diff is the one new test file plus this PLANS.md entry.
- tsc clean and the project's declared check passes.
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
