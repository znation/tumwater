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

### Join the composer's prompt-send POSTs to the very handlePrompt and handlePromptRole the live server routes to: a new test drives the composerScope rig's form submit for the three asks the client actually makes — the director's { text }, the role's { role, text } and the images arm's { text, images: [{ name, dataBase64 }] } — asserts each recorded ask's exact path and body, feeds each recorded body through fakeReq(JSON.stringify(body)) into handlePrompt and handlePromptRole over captureJson, and asserts the queue file the client's ask produced lands on disk — queuedRolePrompts(root, "director")/queuedRolePrompts(root, <role>) carrying the trimmed text, the images arm's queue file carrying the [image attached: …] reference line beside the saved <stem>-<n>.<ext> sibling, the role arm's wake marker naming just that role — and the served 200 documents answer { ok: true } (the role arm's carrying its wake message) — so a one-sided shape change reddens this file instead of silently degrading the composer's send path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's composer-send POST surface: the landed config-write entry (this file's first entry) joined the Settings view's config-set/config-unset POST pair, and this entry is the POST family's second join — the composer's; the landed seam entries and the in-flight logs entry are GET joins or status-slice joins, none feeds a recorded client POST ask into the handler the browser posts to; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-composer.test.ts — "the composer's submit queues for the director or one role through the CLI's endpoints" deep-equals the recorded ask against { path: "/api/prompt-role", body: { role: "qa", text: "retest --watch" } } and { path: "/api/prompt", body: { text: "too long" } } while the images test deep-equals { text: "see screenshot", images: [{ name: "p.png", dataBase64: "QUJD" }] } over the rig's FileReader stand-in ("data:image/png;base64,QUJD" whose prefix readImageAsBase64 strips), and the served side is pinned self-referentially over the live server in test/gui.test.ts — "gui /api/prompt and /api/prompt-role" text/malformed/length guards, the defer test and "gui /api/prompt and /api/prompt-role save attached images beside the queued prompt and reject bad ones" (which read the queue back through the same inbox helpers) — plus test/gui-operator.test.ts's in-process handlePrompt defer pin — so renaming `text` in requirePromptText's parse (src/gui/gui-args.ts) and updating the gui.test pins the way a one-sided change would leaves the composer posting { text } into a handler reading undefined, answering 400 "text required" on every submit — the operator's prompts never queue — with both suites green; renaming the "/api/prompt" or "/api/prompt-role" path string sendPrompt posts to leaves the recorded ask and the route table disagreeing; renaming `role` in readRoleBody's requireRole call leaves the role arm answering 400 over every role submit; and renaming `dataBase64` in promptImagesProblem's { name, dataBase64 } check leaves the images arm answering 400 "images must be an array of { name, dataBase64 }" over every attachment; a PLANS-DONE grep for "composer" finds no payload-seam entry — the hits are the docs-backends image-input doc pin and the subtract series' display-surface removals, both naming src/ui/gui/gui-client-composer.ts for other reasons — and the landed config-write entry's body names "the composer's /api/prompt and /api/prompt-role posts" a future candidate this entry takes; the composer's remaining surfaces stay pinned in isolation and out of scope — the drop/paste attachment guards, the send-guard one-shot gate, the draft/recall storage arms and the non-Error catch flash are literal-pin surfaces, and the brief card's saveBrief POST, the budget and role-cap editors, the role drawer's role-* controls, the backlog-card New form's /api/backlog-file POST and the pause/wake controls are separate POST surfaces; independent of the in-flight logs-seam entry (whose build creates test/gui-client-logs-payload.test.ts) — this entry creates test/gui-client-composer-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main d627d6f36 — sendPrompt's postJson("/api/prompt", { text } | { text, images }) director arm and postJson("/api/prompt-role", { role: target, ...body }) role arm with the client-built confirmation strings and the ignored postJson result (src/ui/gui/gui-client-composer.ts's composer-send region, the submit listener's showFlash(await sendPrompt(...)) and its flashError catch, the readImageAsBase64 prefix strip); handlePrompt's readPostBody → checkedPromptFields (requirePromptText's body.text read, checkedPromptImages → promptImagesProblem's { name, dataBase64 } validation, checkedPromptDefer) → submitPrompt → enqueueRolePrompt write and its sendJson 200 { ok: true }, handlePromptRole's readRoleBody body.role read, promptImageGate, submitRolePromptAndWake write and its 200 { ok: true, message } (src/gui/gui-prompt-commands.ts, routed as POST /api/prompt and POST /api/prompt-role in src/gui/gui-routes.ts); the composerScope rig — ESC_LINE + format/labels/err-message regions + the GUI_CLIENT_COMPOSER_JS blob over new Function with the $/showFlash/refresh/postJson/Element/clickClosest/FileReader/store/recall stand-ins, the posts recorder and the "data:image/png;base64,QUJD" FileReader (test/gui-client-composer.test.ts); queuedRolePrompts (src/inbox/inbox.ts), savePromptImages' <stem>-<n>.<ext> siblings and imageReferenceLines' [image attached: …] shape (src/inbox/inbox-attachments.ts, src/inbox/inbox-submit.ts's submitPromptWithImages decorate hook), wakeRequestPath (src/paths.ts); fakeReq/captureJson (test/fakes/fake-res.ts), makeRepo/initProject (test/fixtures/repo-fixtures.ts), and the live-server queue-read pattern (queuedRolePrompts/queuedRolePromptEntries + readJson(wakeRequestPath(repo)).roles) of test/gui-operator.test.ts))

**Goal.** The dashboard's composer queues the operator's next prompt: the director target posts
`{ text }` (plus `{ images: [{ name, dataBase64 }] }` when attachments ride along) to
POST /api/prompt, a role target posts `{ role, text }` to POST /api/prompt-role, and the served
200's `{ ok }`/`message` ride back through postJson (the client's flash wording is built
client-side — sendPrompt ignores the served document — but a non-200 throws into the flashError
catch). The client side is pinned against deep-equalled recorded asks (test/gui-client-composer.
test.ts), the served side against live-server pins (test/gui.test.ts, test/gui-operator.test.ts),
but no test feeds the body the composer actually posts into the handler the live server routes to
— a field rename on either side leaves every suite green while every submit answers 400 and the
operator's prompts never queue. This entry is the composer-send POST seam pin, sibling to the
landed config-write entry (the POST family's first join).

**Approach.**
- New test test/gui-client-composer-payload.test.ts (test-only; creates the file, edits none).
- Request-direction recording: rebuild the composerScope rig of test/gui-client-composer.test.ts
  in the new file — the same ESC_LINE + format/labels/err-message + GUI_CLIENT_COMPOSER_JS
  blob over new Function with the stand-ins — driving three submits: the director target (text
  "ship the seam"), the qa target (text "retest --watch") and the images arm (drop/paste one
  accepted image through the rig's FileReader stand-in, then submit — the recorded body carries
  images: [{ name, dataBase64: "QUJD" }]). Assert each recorded ask: path exactly
  "/api/prompt" or "/api/prompt-role" and body exactly the coerced object above.
- Handler-direction join: seed makeRepo() + initProject(root, …); feed each recorded body —
  JSON.stringify'd through fakeReq — into handlePrompt / handlePromptRole over captureJson. The
  director arm serves 200 { ok: true }; the role arm serves 200 { ok: true, message } carrying the
  wake message; assert the queue files the asks produced: queuedRolePrompts(root, "director") and
  queuedRolePrompts(root, "qa") carry the trimmed posted text, the images arm's director queue
  file carries the [image attached: …] reference line with the saved <stem>-<n>.<ext> sibling
  present beside it (the paths savePromptImages returned), and the role arm's wake marker
  readJson(wakeRequestPath(root)).roles names just "qa".
- Drift checks during the build, each confirmed and restored: rename `text` in requirePromptText's
  parse and update the gui.test pin the way a one-sided change would — this file's recorded-ask →
  handler drives must redden on the 400 and the missing queue file; rename the "/api/prompt-role"
  path string in sendPrompt and update the client pin — the recorded-path assertion must redden;
  rename `dataBase64` in promptImagesProblem's check and update the gui.test images pin — the
  images arm's drive must redden on the 400.
- Scope kept out: the brief card's saveBrief POST, the budget and role-cap editors, the role
  drawer's role-* controls, the backlog-card New form's /api/backlog-file POST and the pause/wake
  controls — separate POST surfaces; the composer's drop/paste guards, send-guard gate, draft
  storage arms and catch flash stay the literal pins' subject.

**Files touched.** test/gui-client-composer-payload.test.ts (the new join) and this PLANS.md
entry.

**Acceptance criteria.**
- The new test passes offline: given the seeded repo, each recorded composer ask — the exact path
  and body the rig recorded — fed through the real handlePrompt/handlePromptRole answers 200 and
  the queue file the ask produced exists on disk carrying the posted text (the images arm's
  queue file carrying the image reference line beside its saved sibling, the role arm's wake
  marker naming just that role).
- The recorded asks' paths equal exactly "/api/prompt" and "/api/prompt-role", and the role and
  images arms' bodies equal exactly { role, text } and { text, images: [{ name, dataBase64: "QUJD" }] }.
- The served documents answer { ok: true } (the role arm's carrying its message), read from the
  handlers' own sendJson.
- The drifts the entry exists for redden it: the `text` parse rename with the gui.test pin updated
  the way a one-sided change would, the role path-string rename, and the `dataBase64` rename —
  each confirmed during the build and restored.
- The existing pins stay green: test/gui-client-composer.test.ts's recorded-ask literals and
  test/gui.test.ts's /api/prompt and /api/prompt-role pins are untouched — the change's diff is
  the one new test file plus this PLANS.md entry.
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
