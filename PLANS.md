# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the role-enable/role-disable pair — the Settings card's Disabled-roles Enable button and the drawer's two-click Disable — to the very handleRoleEnable and handleRoleDisable the live server routes to: a new test drives the settings rig's enableRole and the row-actions rig's rowAction through three arms — the Enable of the disabled improve role, the same Enable repeated once the first write landed (the unchanged arm), and the drawer's two-click Disable of the enabled clean role (the first click arming and posting nothing) — deep-equals each recorded ask against { path: "/api/role-enable", body: { role: "improve" } } twice and { path: "/api/role-disable", body: { role: "clean" } } once, feeds each recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a tmpdir root seeded writeJsonFile(configPath(root), { roles: { improve: { enabled: false }, clean: { enabled: true } } }), asserts the enabled flips land on disk — readJson(configPath(root)) carrying roles.improve.enabled === true and roles.clean.enabled === false — and the served 200 documents deep-equal { ok: true, role: "improve", message: "improve: enabled" }, { ok: true, role: "improve", message: "improve: already enabled" } and { ok: true, role: "clean", message: "clean: disabled" } — then answers the served documents back into the rigs' postJson and asserts the painted flashes read the served messages verbatim — the Enable arm flashing "improve: enabled" then "improve: already enabled" and the Disable arm "clean: disabled" — the Enable arm's refetch counter reading one per call (the card refetches so the enabled role drops off), the closeDrawer recorder firing once on the Disable arm, and the client's fallback ("clean: done") never appearing — so a one-sided shape change reddens this file instead of silently degrading the toggle path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's role-toggle POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the brief, backlog-file, budget, pause and stop-schedule entries joined their controls, the in-flight wake entry (plan 21fc907, test/gui-client-wake-payload.test.ts) and the role-config entry (plan c108b34, merged and built 2026-12-16, test/gui-client-role-config-payload.test.ts) join the wake controls and the six config editors — but the role-enable/role-disable pair, the dashboard's door to turning a role off and back on, has no such join; the role-config entry's parenthetical names this pair a future candidate and scopes its six editors' join out, and this entry is that candidate; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-settings.test.ts's "enableRole posts /api/role-enable, flashes the server's message, and refetches", which deep-equals the recorded ask { path: "/api/role-enable", body: { role: "improve" } } and the flash "improve: enabled" against a hand-built { ok: true, message: "improve: enabled" } reply and never feeds the ask into the handler, while test/docs-cli-control-actions.test.ts's "the row actions' disable and reset-counters reach the CLI's routes" cycles rowAction("disable", "clean")'s two clicks through actionsRig's postAction stub answering { ok: true, message: "done" }, and its "The Settings card lists every disabled role with Enable and a two-click Retire" records the Enable ask through settingsRig's postJson against a "done" reply — both answering hand-built documents; the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleRoleEnable writes roles.<role>.enabled true and answers 200" and "handleRoleDisable writes roles.<role>.enabled false and answers 200" pins plus their instance-id, director and refusal siblings, which post hand-built bodies through the serveRoleEnable/serveRoleDisable helpers and deep-equal the served documents against their own seeds — so renaming `role` in enableRole's postSetting body build or rowAction's disable body build (or in readRoleFieldBody's role read) posts a body the handler answers 400 "role required" on — the enabled key never written, the Enable arm's flash collapsing to undefined where the message should be and the Disable arm falling to its "clean: done" fallback — with every suite green, since the client pins answer hand-built replies and the endpoints pins post hand-built bodies; renaming the "/api/role-enable" or "/api/role-disable" path strings in enableRole's postSetting call or rowAction's path ternary leaves the recorded asks and the route table (src/gui/gui-routes.ts's "POST /api/role-enable"/"POST /api/role-disable") disagreeing; renaming `message` in setRoleEnabled's sendJson (or `message` in serverMessage's read) degrades every flash to the fallback or undefined — the endpoints pins deep-equal against their own seeds and the client pins answer hand-built literals, so both move with the rename; and no test joins the repeat arm either — the unchanged wording is pinned only self-referentially, in test/gui-endpoints.test.ts's director arm ("director: already enabled"), never off the client's own repeated ask; a PLANS-DONE grep for "role-enable-payload", "gui-client-enable-disable" and "enable-disable seam" prints zero hits, and the pair's handleRoleEnable/handleRoleDisable names find no seam join — the hits are the role-disable endpoint's build entry (it adds handleRoleDisable and the POST /api/role-disable route) and the dashboard no-change-wording entry (it adds the `${base}: already enabled/disabled` unchanged wording and its endpoint assertions, not a join); the broader role-enable/role-disable path hits are the docs/cli.md doc-pin part 3/4, the cmdRole split, the TUI splits that list tui-editor-role-enabled.ts and the Disabled-roles card entry (which scopes the Enable/Retire POSTs out as the docs-cli-control-actions and gui-client-settings tests' surface) — none a POST join; setRoleEnabled's 400 arms (readRoleFieldBody's malformed/non-object/413-oversized bodies, the missing/blank/non-string "role required" answer, the unknown-role refusal through validateConfig, the director-disable refusal "the director cannot be disabled"), baseRoleOf's instance-id mapping (feature-2 → feature), the director arm, the drawer's Disable button markup and its director skip and the card's renderRetirable paint (the source-text pins of test/docs-cli-control-actions.test.ts), the two-click arm/disarm timing (confirmSlot's 5s auto-disarm), the /api/retire POST (the retire card's surface), postSetting's throw arm (flashError's "error: …" wording, pinned in test/gui-client-settings.test.ts's enableRole pin) and the CLI's `tumwater role <id> --enable/--disable` pins stay pinned in isolation and out of scope; independent of the in-flight wake entry (whose build creates test/gui-client-wake-payload.test.ts) and of the role-config entry (whose build created test/gui-client-role-config-payload.test.ts, merged 2026-12-16) — this entry creates test/gui-client-enable-disable-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main c108b34b — enableRole (postSetting("/api/role-enable", { role: role }, fetchRetirable, (d) => d.message)) and postSetting (showFlash(news ? news(d) : …) then refetch even on failure) in the settings-cards region of src/ui/gui/gui-client-settings-cards.ts; rowAction's disable arm (the first click confirmDisableSlot.arm(role) posting nothing, the second disarming and postAction("/api/role-disable", { role }, done reading closeDrawer() + serverMessage(d) ?? role + ": done")) in the row-actions region of src/ui/gui/gui-client-roles.ts, the button built by the drawer's two-click Disable in src/ui/gui/gui-client-drawer.ts; postAction (showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg), closeMenus, refresh; flashError on throw) and serverMessage (d && typeof d.message === "string" ? d.message : null) in the post-action region of src/ui/gui/gui-client.ts, clientScope prepending SERVER_MESSAGE_LINE; setRoleEnabled (readRoleFieldBody over the '{"role": "selfcheck"}' body discipline, baseRoleOf, the director-disable refusal, setConfigKey(root, `roles.${base}.enabled`, enabled ? "true" : "false"), 200 { ok: true, role: base, message: `${base}: ${state}` or the unchanged `${base}: already ${state}` }) with handleRoleEnable/handleRoleDisable in src/gui/gui-config-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/role-enable" and "POST /api/role-disable" in src/gui/gui-routes.ts; the settings rig pattern of test/gui-client-settings.test.ts's enableRole pin (settingsScope over SETTINGS_REGIONS = ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with the $ stubs for settings-view/retirecard/settingscard/doctorbody/briefcard, the getJson refetch counter, the postJson recorder and the showFlash recorder); the row-actions rig pattern of test/gui-client.test.ts's "a role's controls post explicit states, and an abort needs a confirming second click" (clientScope over ["format", "err-message", "post-action", "row-actions"] with the closeMenus/showFlash/refresh/rerender/setTarget/focusComposer/setTimeout stands) plus the closeDrawer recorder actionsRig injects (test/docs-cli-control-actions.test.ts); clientScope/clientRegion (test/helpers/gui-client-scope.ts); the tmpdir seed + writeJsonFile(configPath(root), …) + fakeReq/captureJson + readJson(configPath(root)) pattern of test/gui-endpoints.test.ts's role-editor pins (handleRoleEnable/handleRoleDisable imported from src/gui/gui-endpoint-commands.js there); tmpdir (test/fixtures/repo-fixtures.ts), fakeReq/captureJson (test/fakes/fake-res.ts), readJson (test/helpers/json-read.ts), configPath (src/paths.ts), writeJsonFile (src/files/json-files.ts); and the recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts)))

**Goal.** The role-enable/role-disable pair is the operator's door to turning a role off and back
on: the Settings card's Disabled-roles Enable button and the drawer's two-click Disable each post
{ role } to their POST route, setRoleEnabled writes roles.<base>.enabled through the CLI's own
setConfigKey, and the served 200's message flashes verbatim. The client side is pinned only against
hand-built replies and the served side only against hand-built bodies, but no test feeds the body a
control actually posts into the handler it routes to — a field renamed on either side leaves every
suite green while the toggle 400s on every click or the flashes lie about what was written.

**Approach.**
- Enable arm: the settings rig test/gui-client-settings.test.ts's enableRole pin builds —
  clientScope over SETTINGS_REGIONS handing back enableRole — with the $ stubs per card id, a
  getJson that counts refetches and answers { roles: [] }, a postJson that records { path, body }
  and answers a mutable served document, and a showFlash recorder.
- Disable arm: the row-actions rig test/gui-client.test.ts's role-controls pin builds — clientScope
  over ["format", "err-message", "post-action", "row-actions"] handing back rowAction — with that
  pin's stands plus the closeDrawer recorder the disable arm's done callback calls; drive
  rowAction("clean", "disable") twice, the first click arming and posting nothing.
- Handler side: a tmpdir root seeded writeJsonFile(configPath(root), { roles: { improve: {
  enabled: false }, clean: { enabled: true } } }); each recorded body fed through
  fakeReq(JSON.stringify(body)) into handleRoleEnable/handleRoleDisable from
  src/gui/gui-endpoint-commands.js over captureJson; the on-disk write read back through
  readJson(configPath(root)); the served document answered back into the rig for the flash pass.
- The repeat Enable arm runs against the same root after the first write landed, so setConfigKey
  answers unchanged and the served message is the "already enabled" wording.
- Arms and expected documents exactly as the heading lists them.

**Files touched.** test/gui-client-enable-disable-payload.test.ts (new) — no existing file edited,
no src behavior changes.

**Acceptance criteria.**
- The new file runs offline under the project's declared check (node:test over the fake shim) and
  passes; tsc is clean.
- The rigs record exactly the three asks the heading lists, path and body deep-equal, in order;
  each fed body answers 200 from the very handler with the heading's document.
- readJson(configPath(root)) shows roles.improve.enabled === true and roles.clean.enabled === false
  after the arms run.
- The answered-back flashes read the served messages verbatim — "improve: enabled", "improve:
  already enabled", "clean: disabled"; the Disable arm's fallback "clean: done" never appears, the
  Enable arm's refetch counter reads one per call, and the closeDrawer recorder fires once on the
  Disable arm.
- One plausible bug fails this file: renaming `role` on either side makes the fed ask 400 ("role
  required") where the set arm expects 200, and serving the repeat arm the set wording instead of
  the document the handler actually serves leaves the flash reading "improve: enabled" where the
  contract is "improve: already enabled".
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

### Join the role drawer's notes and lessons editors' POSTs — the notes editor's Save and its two-click Clear, the Lessons section's two-click Clear, and each lesson's two-click Retire — to the very handleRoleNotes, handleRoleLessons and handleRoleLessonRetire the live server routes to: a new test drives the run-act rig's runAct through four arms — the note-save carrying the textarea's text, the note-clear's second click, the lesson-clear's second click, and the lesson-retire's second click on "feature:L2" (each first click arming and posting nothing) — deep-equals each recorded ask against { path: "/api/role-notes", body: { role: "feature", text: "new\ntext" } }, { path: "/api/role-notes", body: { role: "feature", text: "" } }, { path: "/api/role-lessons", body: { role: "feature" } } and { path: "/api/role-lesson-retire", body: { role: "feature", id: "L2" } } — feeds each recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a tmpdir root seeded saveRoleNote(roleNotesPath(root, "feature"), "old note") and addRoleLesson for "first lesson" (2026-11-21) and "second lesson" (2026-11-22), asserts the client's asks produced the effects on disk — readFileSync(roleNotesPath(root, "feature")) carrying "new\ntext" for the save arm and "" for the clear arm, the lessons file starting "<!-- next: L3 -->\n" with no lesson text for the lesson-clear arm and keeping "first lesson" while losing "second lesson" for the retire arm, the note untouched by both lesson arms — and the served 200 documents deep-equal { ok: true, message: "notes saved (8 bytes)" }, { ok: true, message: "notes cleared" }, { ok: true, message: "lessons cleared" } and { ok: true, message: "L2 retired" } — then answers the served documents back into the rigs' postAction stand and asserts the painted flashes read the served messages verbatim — the note arms flashing "notes saved (8 bytes)" and "notes cleared", the lesson-clear arm flashing the served lowercase "lessons cleared" and not the fallback's capitalized "Lessons cleared", the retire arm's done callback reloading through loadDrawerRole with the parsed "feature" and not the raw "feature:L2" arg — the fallbacks ("Notes updated", "Lessons cleared") never appearing — so a one-sided shape change reddens this file instead of silently degrading the notes/lessons path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's notes/lessons POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, stop-schedule, pause and budget entries (all in PLANS-DONE.md ## Done) joined their controls, the in-flight wake entry (feature, test/gui-client-wake-payload.test.ts), the in-flight role-config entry (feature-2, test/gui-client-role-config-payload.test.ts) and the waiting enable-disable entry (test/gui-client-enable-disable-payload.test.ts) join the wake controls, the six config editors and the role-toggle pair — and the role-config entry's out-of-scope list names "the run-act region's role-notes/role-lessons/role-lesson-retire POSTs (handleRoleNotes/handleRoleLessons/handleRoleLessonRetire in src/gui/gui-operator-commands.ts — the notes/lessons store, not config keys, client-pinned in test/gui-client-boot.test.ts)", and this entry is that join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-boot.test.ts — "note-save posts the textarea, note-clear needs a second click, note-discard posts nothing" and "lesson-retire arms on the first click and posts the role and id on the second" deep-equal the recorded asks against hand-built replies and never feed a recorded ask into the handler, the note pin's reply carrying "notebook saved (8 bytes)" — wording the handler never serves, saveRoleNote answering "notes saved (8 bytes)" — while the lesson-clear arm's two-click clear is driven by no client test at all (its button markup is pinned in test/gui-client-drawer.test.ts); the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleRoleNotes writes, clears, and rejects bad input without touching the note", "handleRoleLessons clears the lessons store, keeps the note and the next-id counter" and "handleRoleLessonRetire drops one lesson, keeps the next-id counter and the note" pins, which post hand-built bodies and deep-equal the served documents against their own seeds — so renaming `text` in the note arms' body build or in handleRoleNotes's requireStringField read posts a body the handler answers 400 "text must be a string" on — the note never written, the flash collapsing to the "Notes updated" fallback — with every suite green; renaming `id` in the lesson-retire body build or in handleRoleLessonRetire's id read answers 400 "the lesson id must look like L<n>" where the arm expects 200 and the store keeps the lesson; renaming the "/api/role-notes", "/api/role-lessons" or "/api/role-lesson-retire" path strings in the arms' postAction calls leaves the recorded asks and the route table (src/gui/gui-routes.ts) disagreeing; renaming `message` in the handlers' sendJson (or `message` in serverMessage's read) degrades every flash to the fallback wording — the boot pins answer hand-built literals (one already diverging from the served wording) and the endpoints pins deep-equal against their own seeds, so both move with the rename; the lesson-clear arm's flash is pinned nowhere — its fallback "Lessons cleared" and the served "lessons cleared" differ only in case and no test reads either off the client's own ask; a PLANS-DONE grep for "notes-lessons-payload", "gui-client-notes-lessons" and "run-act-payload" finds zero hits, and the surface's other hits are the lesson-retire build entry (it adds the lesson-retire arm, handleRoleLessonRetire, the route and the boot pin) and the landed drawer-role entry (test/gui-client-drawer-role-payload.test.ts), whose parenthetical explicitly scopes out "the notes/lessons editors and their POST flows (note-edit/note-save/note-clear, lesson-clear/lesson-retire …)" — none feeding a recorded ask into the handler; note-edit/note-discard (the editor's open/discard, pinned in test/gui-client-boot.test.ts), the handlers' 400 arms (the director refusals, the non-string text, the over-cap note, the malformed id, the unheld id's 409, the corrupted-store 400s), the drawer markup pins, the note-edit byte badge, the seven inline config editors' open rows (the role-config entry's surface), the $("wakeall") listener (outside every marked region) and the CLI's `tumwater role <id>` write pins stay pinned in isolation and out of scope; independent of the in-flight wake entry (whose build creates test/gui-client-wake-payload.test.ts), of the in-flight role-config entry (whose build creates test/gui-client-role-config-payload.test.ts) and of the waiting enable-disable entry (whose build creates test/gui-client-enable-disable-payload.test.ts) — this entry creates test/gui-client-notes-lessons-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 8dab7b40b — the run-act region's four arms in src/ui/gui/gui-client-run-act.ts: note-save/note-clear sharing postAction("/api/role-notes", { role: arg, text }, settingDone(() => { noteEdit.close(); }, "Notes updated")) with the text read from $("noteedittext").value on save and "" on the clear's second click (noteClearArmed/armNoteClear/disarmNoteClear), lesson-clear's postAction("/api/role-lessons", { role: arg }, settingDone(() => {}, "Lessons cleared")) behind lessonsClearArmed/armLessonsClear/disarmLessonsClear, lesson-retire's "role:id" arg split and postAction("/api/role-lesson-retire", { role, id }, (d) => { loadDrawerRole(role); return serverMessage(d) ?? id + " retired"; }) behind lessonRetireArmed/armLessonRetire/disarmLessonRetire, and settingDone's (resetEditing, fallback) => (d) => { resetEditing(); loadDrawerRole(arg); return serverMessage(d) ?? fallback } shape; handleRoleNotes (readRoleBody, the director 400, requireStringField's text, saveRoleNote over roleNotesPath, 200 { ok: true, message }), handleRoleLessons (clearRoleLessons over roleLessonsPath, 200 { ok: true, message: "lessons cleared" }) and handleRoleLessonRetire (the /^L[1-9]\d*$/ id guard, the unheld id's 409, retireRoleLesson, 200 { ok: true, message: `${id} retired` }) in src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/role-notes", "POST /api/role-lessons" and "POST /api/role-lesson-retire" in src/gui/gui-routes.ts; saveRoleNote's `text === "" ? "notes cleared" : "notes saved (N bytes)"` return and addRoleLesson/clearRoleLessons/retireRoleLesson (src/roles/role-notes-write.ts); roleNotesPath/roleLessonsPath (src/paths.ts); the run-act rig pattern of test/gui-client-boot.test.ts's two pins (clientScope(["run-act"], ["runAct"], stands with the arm/disarm stands, the loadDrawerRole recorder, the noteEdit { close } stand, the $ stub for noteedittext and the postAction stand recording [path, body] and calling done(reply) — its done-call shape the answer-back stand extends), clientScope prepending ESC_LINE and SERVER_MESSAGE_LINE (test/helpers/gui-client-scope.ts); the tmpdir + addRoleLesson ×2 + saveRoleNote seed and the fakeReq/captureJson serve pattern of test/gui-endpoints.test.ts's three pins; fakeReq/captureJson (test/fakes/fake-res.ts), tmpdir (test/fixtures/repo-fixtures.ts); and the two-pass recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts))

**Goal.** The drawer's notes editor and lessons controls are the operator's door to a role's
notes and lessons: Save posts { role, text } to /api/role-notes, the notes Clear posts the same
route with empty text, the lessons Clear posts { role } to /api/role-lessons, and a lesson's
Retire posts { role, id } to /api/role-lesson-retire — each handler calling the same
saveRoleNote/clearRoleLessons/retireRoleLesson cores the CLI calls, and the served 200's message
flashing verbatim. The client side is pinned only against hand-built replies — one of which
("notebook saved (8 bytes)") carries wording the handler never serves — and the served side only
against hand-built bodies, but no test feeds the body a control actually posts into the handler
it routes to; a field renamed on either side leaves every suite green while the notes/lessons path
silently degrades — every Save answering 400 and writing nothing, or the flashes lying about what
was written — and the lesson-clear arm's flash is pinned nowhere at all.

**Approach.**
- Rig per arm: clientScope(["run-act"], ["runAct"], stands) — the test/gui-client-boot.test.ts
  rig — with the $ stub for noteedittext carrying the typed text, the noteEdit { close }
  recorder, the arm/disarm stands for the note-clear, lessons-clear and lesson-retire slots
  (armed keys in a Set), the loadDrawerRole recorder, and the postAction stand recording
  [path, body] and calling done(reply).
- Pass 1 per arm: drive runAct (two clicks for the clears and the retire; the first click
  arming and posting nothing), record the ask, deep-equal path and body; the rig's postAction
  answers {} so this half asserts the ask, not the flash.
- Handler side: a per-arm tmpdir root seeded saveRoleNote(roleNotesPath(root, "feature"),
  "old note") and addRoleLesson for "first lesson" (2026-11-21) and "second lesson"
  (2026-11-22); each recorded body fed through fakeReq(JSON.stringify(body)) into
  handleRoleNotes/handleRoleLessons/handleRoleLessonRetire from
  src/gui/gui-endpoint-commands.js over captureJson; the notes file read back through
  fs.readFileSync and the lessons file's text asserted as a whole.
- Pass 2 per arm: re-drive the arm on a second rig whose postAction stand answers the served
  document, reading the flashed string from the done callback's return — the served message
  verbatim, never the fallback.
- Arms and expected documents exactly as the heading lists them.

**Files touched.** test/gui-client-notes-lessons-payload.test.ts (new) — no existing file edited,
no src behavior changes.

**Acceptance criteria.**
- The new file runs offline under the project's declared check (node:test over the fake shim) and
  passes; tsc is clean.
- The rigs record exactly the four asks the heading lists, path and body deep-equal, in order;
  each fed body answers 200 from the very handler with the heading's document.
- readFileSync(roleNotesPath(root, "feature")) shows "new\ntext" after the save arm and "" after
  the clear arm; the lessons file starts "<!-- next: L3 -->\n" with no lesson text after the
  lesson-clear arm, and keeps "first lesson" while losing "second lesson" after the retire arm;
  the seeded note survives both lesson arms.
- The flashed strings read the served messages verbatim — "notes saved (8 bytes)", "notes
  cleared", the lowercase "lessons cleared" — and the fallbacks "Notes updated" and capitalized
  "Lessons cleared" never appear; the retire arm's loadDrawerRole recorder reads "feature" (the
  parsed role), not "feature:L2".
- One plausible bug fails this file: renaming `text` on either side makes the fed ask 400 ("text
  must be a string") where the save arm expects 200, and answering the note arms with a hand-built
  "notebook saved" literal instead of the served document leaves the flash reading wording the
  handler never serves where the contract is "notes saved (8 bytes)".
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

### Join the Roles card header's Wake all and Reset counters buttons — the $("wakeall") and $("resetall") click listeners, the Roles card's two all-roles POST controls, sitting outside every marked region clientScope extracts — to the very handleWake and handleResetCounters the live server routes to: wrap the two listeners in a new comment-only card-actions region and a new test drives them through two arms — the Wake all click and the Reset counters click — deep-equals each recorded ask against { path: "/api/wake", body: {} } and { path: "/api/reset-counters", body: {} }, feeds each recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a makeRepo+initProject root seeded freshRunnerState("feature") with runs 7 (the not-live arm, the wake arm served first), asserts the client's asks produced the all-roles effects on disk — readJson(wakeRequestPath(root)) carrying { at, roles } with roles deep-equal Object.keys(loadConfig(root).roles) and at riding the call's clock for the Wake all arm, readJson(resetRequestPath(root)) carrying { at, roles } with the same all-roles list and loadRunnerState(root, "feature").runs === 0 for the Reset counters arm — and the served 200 documents' messages shape-asserted the way test/gui-client-wake-payload.test.ts's all-roles arms assert them — the wake message starting "wake requested for " and carrying "takes effect on the next `tumwater start` (tumwater is not running)" plus a disabled-role note naming selfcheck and feedback, the reset message starting "counters reset for " and carrying the same not-running clause — then answers the served documents back into the rig's postJson and asserts the painted flashes deep-equal the served messages — the bare fallbacks "every role woken" and "counters reset" never the whole flash, both lacking the served "for <roles>" tail and not-running clause — so a one-sided shape change reddens this file instead of silently degrading the card-header path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's card-header POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries (all in PLANS-DONE.md ## Done) joined their controls, the in-flight enable-disable entry (feature-3's branch, test/gui-client-enable-disable-payload.test.ts) and the waiting notes/lessons entry (merged to main 2026-12-16, awaiting its feature run, test/gui-client-notes-lessons-payload.test.ts) join the role-toggle pair and the notes/lessons editors — but the Roles card header's two all-roles buttons, the dashboard's door to waking every role now or zeroing every role's counters in one click, have no such join; the wake entry's parenthetical explicitly scopes the $("wakeall") listener out — "outside every marked region clientScope extracts and driven by no test today" — and no entry joins the $("resetall") button's ask either; the pins each cover a different half and no test joins them: the wakeall button is driven by no test anywhere — a grep for "wakeall" across test/ finds zero hits — its handler side pinned self-referentially in test/gui-operator.test.ts's "POST /api/wake writes the same state as `tumwater wake` and rejects bad bodies" pin, which posts a hand-built {} body over the live server and deep-equals the served document against its own seed, with the all-roles default pinned in test/gui-args.test.ts's configuredRoleIds pin, while the resetall button's client side is pinned only by source-text regexes in test/docs-cli-control-actions.test.ts (the $("resetall").addEventListener("click", () => match and its postAction("/api/reset-counters" match, beside the drawer's role-scoped rowAction("reset-counters", "dedupe") ask — a different control), its handler side self-referentially in test/gui-operator.test.ts's "POST /api/reset-counters zeroes counters like `tumwater reset-counters` and rejects bad bodies" pin, which posts hand-built { role: "feature" } and {} bodies, deep-equals the served document against requestResetCounters' own return value and the zeroing against its own seed — so renaming "/api/wake" or "/api/reset-counters" in either listener's postAction call leaves the recorded asks and the route table (src/gui/gui-routes.ts's "POST /api/wake"/"POST /api/reset-counters") disagreeing with every suite green, since no test drives either button; renaming the $() id in a listener ("wakeall"/"resetall") away from the page button's id in src/ui/gui/gui-page.ts — or the button's id away from the listener — breaks the wiring silently, the docs-cli pin naming resetall's listener text but not the button's id and wakeall's pinned nowhere; and renaming the fallback strings or the okMsg callback shape degrades the flashes with every suite green — the served side's pins deep-equal against their own seeds and move with a `message` rename, and no test reads either button's flash; a PLANS-DONE grep for "wakeall", "resetall" and "card-actions" finds no seam entry — "wakeall"'s single hit is the landed wake entry's out-of-scope list naming it, "resetall" and "card-actions" find nothing, and the broader "Wake all" hits are the paseo-plugin team-panel entry's own Wake all roles row and the roles-grep entry's card-header description — none feeding a recorded ask into a handler; the abort-all button's IIFE wiring and the rolerows/rolesgrep listeners (the rest of the unregioned band), handleResetCounters's 400 arms (the bogus-role refusal, the malformed body), handleWake's 400 arms (already scoped out by the wake entry), the button markup and title pins (src/ui/gui/gui-page.ts), the disabledWakeNote wording in full (shape-asserted as the wake entry's all-roles arm does), the CLI's wake/reset-counters pins and postAction's throw arm (flashError) stay pinned in isolation and out of scope; independent of the in-flight enable-disable entry (whose build creates test/gui-client-enable-disable-payload.test.ts) and of the waiting notes/lessons entry (whose build creates test/gui-client-notes-lessons-payload.test.ts) — this entry creates test/gui-client-card-actions-payload.test.ts and edits src/ui/gui/gui-client-roles.ts by adding two comment-only region markers (`// card-actions:start` / `// card-actions:end`) around the two listeners — no behavior change, no existing region's text touched (the markers sit between roles-table:end and wake-later:start), and no src behavior changes; anchors verified at main c8fdfd6e4 — the two listeners in the unregioned band between roles-table:end and wake-later:start in src/ui/gui/gui-client-roles.ts: $("resetall").addEventListener("click", () => postAction("/api/reset-counters", {}, (d) => (serverMessage(d) ?? "counters reset"))) and $("wakeall").addEventListener("click", () => postAction("/api/wake", {}, (d) => (serverMessage(d) ?? "every role woken"))); the buttons in the Roles card header of src/ui/gui/gui-page.ts (id="resetall", "Reset counters"; id="wakeall", "Wake all"); postAction (post-action region of src/ui/gui/gui-client.ts — postJson, showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg), closeMenus, refresh; flashError on throw) and serverMessage (clientScope prepends SERVER_MESSAGE_LINE); handleWake (readRoleBody(..., root, true) → wakeInSecondsMs → 200 { ok: true, message: requestWake(root, role === undefined ? configuredRoleIds(root) : [role], inMs) }) in src/gui/gui-team-commands.ts and handleResetCounters (readRoleBody → 200 { ok: true, message: requestResetCounters(root, role === undefined ? configuredRoleIds(root) : [read.role]) }) in src/gui/gui-operator-commands.ts, both re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/wake" and "POST /api/reset-counters" in src/gui/gui-routes.ts; requestWakeOutcome's immediate arm (writeJsonAtomic(wakeRequestPath(root), { at, roles }); "wake requested for " + roles.join(", ") + " — " + applyClause + disabledNote) and requestResetCounters (the offline zero-write reaching only ids with an existing state file through offlineWriteTargets, writeJsonAtomic(resetRequestPath(root), { at, roles }); "counters reset for " + roles.join(", ") + " — " + applyClause) in src/operator/operator-intent.ts, applyClause's not-live form "takes effect on the next `tumwater start` (tumwater is not running)" and disabledWakeNote's "; <ids> are disabled, so the wake only ends their sleep — they won't run until you enable them with tumwater config set roles.<id>.enabled true" form; wakeRequestPath (tumwaterDir(root)/wake.json) and resetRequestPath (tumwaterDir(root)/reset-counters.json) in src/paths.ts; configuredRoleIds = Object.keys(config.roles) (src/gui/gui-args.ts), the default config disabling selfcheck and feedback (the wake payload test's wakeRoot comment); the rig pattern of test/gui-client-wake-payload.test.ts's wakeLaterScope (clientScope over ["format", "err-message", "post-action", <region>] with the $/$$/iconStub/openMenu/openPopover/onClick/closeMenus/postJson/showFlash/refresh injection set and the macrotask fire — the new rig's $ handing back per-id stubs recording the click handler, and the region exporting no declarations, so names is []); the serve pattern of the same file's serveWake (captureJson((res) => handleWake(fakeReq(JSON.stringify(body)), res, root))); the seed pattern of test/gui-operator.test.ts's reset pin (freshRunnerState/saveRunnerState from src/runner/runner-state.js, loadRunnerState from src/runner/runner-state-load.js); makeRepo/initProject (test/fixtures/repo-fixtures.ts, src/init/init.ts); readJson (test/helpers/json-read.ts); fakeReq/captureJson (test/fakes/fake-res.ts); and the two-pass recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts))

**Goal.** The Roles card header's two buttons are the operator's one-click door to waking every
role now (Wake all) and zeroing every role's counters (Reset counters): Wake all posts {} to
/api/wake, Reset counters posts {} to /api/reset-counters, each handler expanding {} to every
configured role (configuredRoleIds) and the served 200's message flashing verbatim. Both
listeners sit outside every marked region clientScope extracts, and no test drives either
button: Wake all is driven by no test anywhere, Reset counters only by a source-text regex —
while the served side is pinned self-referentially against hand-built bodies. A renamed path
string in either listener, a listener/page id mismatch, or a degraded fallback leaves every
suite green while the card-header buttons silently die or lie about what they did.

**Approach.**
- src/ui/gui/gui-client-roles.ts: wrap the two listeners in `// card-actions:start` …
  `// card-actions:end` comment-only markers — the band between roles-table:end and
  wake-later:start; no behavior change, no existing region's text touched.
- Rig: clientScope(["format", "err-message", "post-action", "card-actions"], [], stands) — the
  wake payload test's wakeLaterScope chain — with the $ stub handing back per-id stubs that
  record the click handler (keyed "resetall"/"wakeall"), the postJson stand recording
  { path, body } and answering state.doc, and the showFlash/refresh/closeMenus recorders;
  firing a button's handler with one macrotask lets the postJson → showFlash chain reach the
  painted flash.
- Pass 1 per arm: fire the arm's recorded listener, deep-equal the recorded ask against the
  heading's { path, body }; serve the recorded body through fakeReq(JSON.stringify(body)) into
  the very handler the route table names over captureJson over one makeRepo+initProject root
  seeded freshRunnerState("feature") with runs 7 (wake arm first, reset arm second); assert the
  markers and the zeroing as the heading lists.
- Pass 2 per arm: set the rig's state.doc to the served document, re-fire the arm, and assert
  the flashed string deep-equals the served message — the bare fallbacks never the whole flash.

**Files touched.** src/ui/gui/gui-client-roles.ts (two comment-only region markers — no behavior
change) and test/gui-client-card-actions-payload.test.ts (new). No existing test edited.

**Acceptance criteria.**
- The new file runs offline under the project's declared check (node:test over the fake shim) and
  passes; tsc is clean; the existing region tests stay green (the markers change no region's
  text).
- The rig records exactly the two asks the heading lists, path and body deep-equal; each fed body
  answers 200 from the very handler.
- After the wake arm: readJson(wakeRequestPath(root)) carries { at, roles } with roles deep-equal
  Object.keys(loadConfig(root).roles), at between the call's clocks, and the served message starts
  "wake requested for " and carries the not-running clause plus a disabled-role note naming
  selfcheck and feedback. After the reset arm: readJson(resetRequestPath(root)) carries { at,
  roles } with the same all-roles list, and loadRunnerState(root, "feature").runs reads 0.
- The flashed strings deep-equal the served messages — the wake flash carries the served
  all-roles wording, never the bare "every role woken", and the reset flash carries the served
  "counters reset for …" wording, never the bare "counters reset".
- One plausible bug fails this file: renaming "/api/wake" in the wakeall listener's postAction
  call records an ask whose path no route serves, where the deep-equal expects "/api/wake"; and
  answering the reset arm with a hand-built "counters reset" literal instead of the served
  document leaves the flash reading the bare fallback where the contract is the served
  "counters reset for <roles> — takes effect on the next `tumwater start` (tumwater is not
  running)".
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

## Done
