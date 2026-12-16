# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the sidebar's wake controls' /api/wake and /api/wake-cancel POSTs to the very handleWake and handleWakeCancel the live server routes to: a new test drives the wake-later menu rig's captured click listener and the row-actions rig's rowAction through six arms — the menu's 30-minute choice (a synthetic target whose closest("[data-wakein]") answers wakein "1800"), the menu's Cancel scheduled wakes (closest("[data-wakecancel]")), the bugfix row's wake-in choice, its wake-cancel, the same cancel repeated over no pending wake, and the feature row's Wake-now — deep-equals each recorded ask against { path: "/api/wake", body: { inSeconds } }, { path: "/api/wake", body: { role, inSeconds } }, { path: "/api/wake", body: { role } }, { path: "/api/wake-cancel", body: { role } } and { path: "/api/wake-cancel", body: {} } — feeds each recorded body through fakeReq(JSON.stringify(body)) into handleWake/handleWakeCancel over captureJson over a makeRepo+initProject root carrying no orchestrator marker (the not-live arm, no state-file seed), asserts the scheduling the client's asks produced lands on disk — readScheduledWakes(root) carrying one file per schedule arm with notBeforeMs − at exactly the posted seconds (1_800_000 for the menu choice, 3_600_000 for the row's wake-in) and the posted roles (every configured role id for the menu's all-roles ask, ["bugfix"] for the row's), readJson(wakeRequestPath(root)) carrying { at, roles: ["feature"] } for Wake-now — the cancels emptying the wake directory — and the served 200 documents deep-equal { ok: true, message: "wake scheduled for bugfix — wakes in 1h — tumwater is not running — the next `tumwater start` applies it after the deadline" } for the row's wake-in, { ok: true, message: "wake requested for feature — takes effect on the next `tumwater start` (tumwater is not running)" } for Wake-now, { ok: true, message: "cancelled 1 scheduled wake" } for the menu's cancel, { ok: true, message: "cancelled 1 scheduled wake for bugfix" } and { ok: true, message: "no scheduled wake pending for bugfix" } for the row's cancels — the menu's all-roles schedule message shape-asserted the way test/gui-operator.test.ts's all-roles pin compares (it starts "wake scheduled for ", carries "— wakes in 30m — tumwater is not running — the next `tumwater start` applies it after the deadline" and the selfcheck/feedback disabled-role note, its marker's roles deep-equal Object.keys(loadConfig(root).roles)) — then answers the served documents back into the rigs' postJson and asserts the painted flashes read the served messages verbatim — the client's fallbacks ("wake scheduled in 30m", "scheduled wakes cancelled", "bugfix: scheduled wake cancelled", "feature: done") never appearing — so a one-sided shape change reddens this file instead of silently degrading the wake path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's wake POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset POST pair, the composer entry's build joined the composer's /api/prompt and /api/prompt-role POSTs (merged as e09af1818), the backlog-file entry (test/gui-client-backlog-file-payload.test.ts), the brief entry (test/gui-client-settings-brief-write-payload.test.ts), the in-flight budget entry (feature-2, test/gui-client-budget-payload.test.ts), the in-flight pause entry (feature, test/gui-client-pause-payload.test.ts) and the pending stop-schedule entry (plan 7b4849a, test/gui-client-stop-schedule-payload.test.ts) join the Backlog card's New form, the Brief card, the budget badge, the pause control and the stop-later control — but the sidebar's wake controls, the dashboard's door to ending a role's sleep now or in the future, have no such join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client.test.ts — "Wake later opens a four-choice menu and a choice posts inSeconds" deep-equals the recorded asks { path: "/api/wake", body: { inSeconds: 3600 } } and { path: "/api/wake-cancel", body: {} } against a hand-built { ok: true } reply, and "a role's controls post explicit states, and an abort needs a confirming second click" cycles hand-built replies through rowAction's wake/wake-cancel/wake-in arms and pins the fallback flash "docs: scheduled wake cancelled" — never feeds a recorded ask into the handler — while the served side is pinned self-referentially in test/gui-operator.test.ts's "POST /api/wake writes the same state as `tumwater wake` and rejects bad bodies", "POST /api/wake with inSeconds schedules the wake like `tumwater wake --in`" and "POST /api/wake-cancel drops scheduled wakes like `tumwater wake --cancel`", which post hand-built bodies through the live server and deep-equal the served documents against their own seeds — plus test/gui-args.test.ts's allowMissing {} default, test/gui-server-transport.test.ts's 413 oversized wake body and the CLI wake pins in test/cli-operator-commands.test.ts — so renaming `inSeconds` in wakeLater's body build or in wakeInSecondsMs's boundedSecondsMs read posts a body the handler reads as an immediate wake — the scheduled marker never written, the "wakes in" message never served — with both suites green; renaming `role` in rowAction's wake/wake-cancel body build or in requireRole's body read turns a row's role-scoped ask into an all-roles one, cancelling every role's wakes when the row named one; renaming the "/api/wake" or "/api/wake-cancel" path strings in wakeLater/rowAction's postAction leaves the recorded asks and the route table (src/gui/gui-routes.ts) disagreeing; renaming `message` in handleWake/handleWakeCancel's sendJson degrades every flash to the client's fallback wording — the gui-operator pins deep-equal the served documents against their own seeds and move with the rename; a PLANS-DONE grep for "wake-payload", "gui-client-wake", "wake-later", "row-actions" and "wakeall" finds no entry at all, and a broader grep for "wake" hits only entries mentioning wakes in passing — the wake help-topic stanza entry (done 2026-12-14, the help-list tie), the backlog-file entry's wake-queue assertions and the CLI operator-acks entries — none a POST join; handleWake's 400 arms (readRoleBody's malformed/oversized/invalid-role, boundedSecondsMs's inSeconds guards over 0, -5, "30" and the 90-day cap), handleWakeCancel's 400 arm, the role-scoped cancel's rewrite branch for a multi-role wake, the wake-in chooser's open/close interactions, the roles-table row and drawer wake button markup, the $("wakeall") Wake all listener (outside every marked region clientScope extracts and driven by no test today — its {} ask's handler side is pinned by the gui-operator pin and test/gui-args.test.ts), requestWakeOutcome's live-team arm and offline state-file writes, consumeWakeRequest's team-side marker consumption (test/orchestrator.e2e.test.ts) and postAction's flashError catch stay pinned in isolation and out of scope; independent of the in-flight budget entry (whose build creates test/gui-client-budget-payload.test.ts), of the in-flight pause entry (whose build creates test/gui-client-pause-payload.test.ts) and of the pending stop-schedule entry (whose build creates test/gui-client-stop-schedule-payload.test.ts) — this entry creates test/gui-client-wake-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main f038a517 — WAKE_LATER_CHOICES [[1800, "In 30 minutes"], [3600, "In 1 hour"], [7200, "In 2 hours"], [28800, "In 8 hours"]], openWakeLaterMenu's openPopover("wakelaterwrap", …) menu with its data-wakein buttons and the data-wakecancel='1' item, wakeLater's postAction("/api/wake", { inSeconds }, (d) => serverMessage(d) ?? "wake scheduled in " + humanSeconds(inSeconds)) and the onClick handler (#wakelater toggling the menu, [data-wakecancel] posting postAction("/api/wake-cancel", {}, …), [data-wakein] calling wakeLater(Number(choice.dataset.wakein))) in src/ui/gui/gui-client-roles.ts's wake-later region; rowAction in the row-actions region's wake-cancel/wake/wake-in path selection, its body build (wakeIn ? { role, inSeconds: forSeconds } : { role }) and its okMsg callback (serverMessage(d) ?? role + ": scheduled wake cancelled" for wake-cancel, serverMessage(d) ?? role + ": done" for wake, serverMessage(d) with a "wakes in " + humanSeconds(forSeconds) fallback for wake-in); handleWake's readRoleBody('{"role": "feature"}', root, allowMissing) → wakeInSecondsMs → boundedSecondsMs(res, body, "inSeconds") → sendJson 200 { ok: true, message: requestWake(root, role === undefined ? configuredRoleIds(root) : [role], inMs) } and handleWakeCancel's readRoleBody → sendJson 200 { ok: true, message: cancelWakes(root, read.role === undefined ? undefined : [read.role]) } (src/gui/gui-team-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as "POST /api/wake" and "POST /api/wake-cancel" in src/gui/gui-routes.ts); readRoleBody's readPostBody + requireRole pairing (src/gui/gui-endpoint-common.ts); requestWakeOutcome's deferred arm (ensureDir(scheduledWakeDir(root)), writeJsonAtomic of a `${now}-${process.pid}-${random}.json` file { at: now, roles, notBeforeMs: now + inMs }, the message "wake scheduled for " + roles.join(", ") + " — wakes in " + durationLabel(inMs) + " — tumwater is not running — the next `tumwater start` applies it after the deadline" + disabledWakeNote) and immediate arm (writeJsonAtomic(wakeRequestPath(root), { at, roles }), "wake requested for " + roles.join(", ") + " — takes effect on the next `tumwater start` (tumwater is not running)" via applyClause's not-live form + disabledWakeNote), markerApplyNote's orchestratorAlive liveness read and disabledOf/disabledWakeNote (src/operator/operator-intent.ts; src/config/config.ts's defaultConfig sets roles.selfcheck and roles.feedback enabled: false, so an all-roles wake carries their disabled note); cancelWakesOutcome's "cancelled " + plural(n, "scheduled wake") + forRole / noWakePending "no scheduled wake pending" + forRole messages and cancelScheduledWakes's pending-file removal (src/operator/operator-requests.ts); wakeRequestPath = tumwaterDir(root)/wake.json and scheduledWakeDir = tumwaterDir(root)/wakes (src/paths.ts); configuredRoleIds = Object.keys(config.roles) (src/gui/gui-args.ts); durationLabel(1_800_000) = "30m" and durationLabel(3_600_000) = "1h" (src/text/duration.ts); plural(1, "scheduled wake") = "1 scheduled wake" (src/text/phrases.ts); the wake-later rig — clientScope over ["format", "err-message", "post-action", "wake-later"] with its $/$$/iconStub/openMenu-null/openPopover/onClick/closeMenus/postJson/showFlash/refresh injection set and hit() synthetic targets (test/gui-client.test.ts's "Wake later opens a four-choice menu" pin); the row-actions rig — clientScope over ["format", "err-message", "post-action", "row-actions"] with its closeMenus/postJson/showFlash/refresh/rerender/setTarget/focusComposer/setTimeout injection set and the rowAction name export (test/gui-client.test.ts's "a role's controls post explicit states" pin); clientScope/clientRegion/ESC_LINE/iconStub (test/helpers/gui-client-scope.ts); fakeReq/captureJson (test/fakes/fake-res.ts); makeRepo/initProject (test/fixtures/repo-fixtures.ts, src/init/init.ts); readJson/readScheduledWakes (test/helpers/json-read.ts); loadConfig (src/config/config.ts); and the recorded-ask→handler→answer-back pattern of the landed backlog-file entry (test/gui-client-backlog-file-payload.test.ts)))

**Goal.** The sidebar's wake controls are the operator's door to ending a role's sleep: the
Wake later menu schedules a wake for every role (its choices post `inSeconds`) or cancels the
pending scheduled wakes, and the roles-table rows wake one role now (`wake`), schedule one role
(`wake-in`) or cancel one role's wakes (`wake-cancel`). The client side is pinned against a
hand-built reply (test/gui-client.test.ts), the served side against hand-built bodies over a
live server (test/gui-operator.test.ts's three wake pins), but no test feeds the body a wake
control actually posts into handleWake or handleWakeCancel — a field renamed on either side
leaves every suite green while a wake schedules as an immediate wake, a row-scoped cancel
becomes an all-roles cancel, or the flashes degrade to the client's fallback wording.

**Approach.**
- Rigs: the two clientScope rigs test/gui-client.test.ts already builds — the wake-later rig
  (regions ["format", "err-message", "post-action", "wake-later"], its click listener captured
  through the onClick stand-in and hit() synthetic targets) and the row-actions rig (regions
  ["format", "err-message", "post-action", "row-actions"], rowAction exported) — each with its
  injection set, and a postJson that records { path, body } and answers from the served document
  the test sets per arm (the landed backlog-file entry's answer-back pattern: record the ask,
  feed it to the handler, answer the served document back so the painted flash reads it).
- Drive, in this order (a cancel drops the marker an earlier arm wrote): the menu's
  [data-wakein] target with dataset wakein "1800"; the menu's [data-wakecancel] target; the row
  rig's rowAction("wake-in", "bugfix", 3600); rowAction("wake-cancel", "bugfix"); the same
  cancel again; rowAction("wake", "feature").
- Serve: feed each recorded body through fakeReq(JSON.stringify(body)) into handleWake /
  handleWakeCancel (imported from src/gui/gui-endpoint-commands.js) over captureJson over a
  makeRepo + initProject root with no orchestrator marker — requestWakeOutcome's not-live arm
  runs and needs no state-file seed — asserting the served 200 document and the on-disk state:
  readScheduledWakes(root) for the schedule arms (one file per arm, notBeforeMs − at exactly the
  posted seconds, the roles the ask scoped) and readJson(wakeRequestPath(root)) for Wake-now;
  readScheduledWakes(root) empty after each cancel.
- Answer-back: set each rig's served document to the served 200 and drive that arm again — the
  showFlash recorder reads the served message verbatim (serverMessage(d) = d.message), never the
  client's fallback.
- Drift checks during the build, each confirmed and restored: rename `inSeconds` in wakeLater's
  body build or in wakeInSecondsMs's boundedSecondsMs read and update the gui-operator pin the
  way a one-sided change would — the recorded-ask and served-message assertions must redden;
  rename `role` in rowAction's wake/wake-cancel body build or in requireRole's body read — the
  role-scoped served-message assertions must redden; rename the "/api/wake" or "/api/wake-cancel"
  path string in wakeLater/rowAction's postAction — the recorded-path assertion must redden;
  rename `message` in handleWake/handleWakeCancel's sendJson — the flash assertions must redden
  (the fallback wording appears).

**Files touched.** test/gui-client-wake-payload.test.ts (new) — the only file; no src change
and no existing test edited.

**Acceptance criteria.**
- The recorded asks deep-equal exactly { path: "/api/wake", body: { inSeconds: 1800 } } off the
  menu's 30-minute choice, { path: "/api/wake-cancel", body: {} } off the menu's Cancel,
  { path: "/api/wake", body: { role: "bugfix", inSeconds: 3600 } } off the row's wake-in,
  { path: "/api/wake-cancel", body: { role: "bugfix" } } off the row's wake-cancel (asked twice)
  and { path: "/api/wake", body: { role: "feature" } } off Wake-now.
- Feeding each recorded body through fakeReq into handleWake/handleWakeCancel over captureJson
  serves 200 { ok: true, message: "wake scheduled for bugfix — wakes in 1h — tumwater is not
  running — the next `tumwater start` applies it after the deadline" }, 200 { ok: true, message:
  "wake requested for feature — takes effect on the next `tumwater start` (tumwater is not
  running)" }, 200 { ok: true, message: "cancelled 1 scheduled wake" }, 200 { ok: true, message:
  "cancelled 1 scheduled wake for bugfix" } and 200 { ok: true, message: "no scheduled wake
  pending for bugfix" } in the drive's order; the menu's all-roles schedule serves a message
  starting "wake scheduled for ", carrying "— wakes in 30m — tumwater is not running — the next
  `tumwater start` applies it after the deadline" and naming selfcheck and feedback as disabled,
  and its marker's roles deep-equal Object.keys(loadConfig(root).roles).
- The on-disk state follows each ask: readScheduledWakes(root) carries one file per schedule
  arm with notBeforeMs − at exactly 1_800_000 (menu) and 3_600_000 (row) and the posted roles;
  readJson(wakeRequestPath(root)) carries roles ["feature"] after Wake-now; readScheduledWakes
  (root) is empty after each cancel.
- The showFlash recorder reads the served documents' own messages verbatim — the client's
  fallbacks ("wake scheduled in 30m", "scheduled wakes cancelled", "bugfix: scheduled wake
  cancelled", "feature: done") appear on no arm.
- Renaming `inSeconds` in wakeLater's body build or in wakeInSecondsMs's read, `role` in
  rowAction's body build or in requireRole's read, the "/api/wake" or "/api/wake-cancel" path
  strings, or `message` in handleWake/handleWakeCancel's sendJson — updating the existing pins
  the way a one-sided change would — reddens this file.
- The existing pins stay green: test/gui-client.test.ts's wake-later and role-control tests,
  test/gui-operator.test.ts's three wake pins, test/gui-args.test.ts's allowMissing default,
  test/gui-server-transport.test.ts's 413 pin, test/docs-cli-control-holds.test.ts's route
  regexes and test/gui-client-drawer.test.ts's markup regexes are untouched — the change's diff
  is the one new test file plus this PLANS.md entry.
- tsc clean and the project's declared check passes.
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

### Join the role drawer's six config-editor POSTs — the daily cap, min-run-interval, parallel-instances, standing-instructions, quiet-hours and model-overrides editors — to the very handleRoleCap, handleRoleInterval, handleRoleInstances, handleRoleInstructions, handleRoleQuietHours and handleRoleModel the live server routes to: a new test drives one run-act rig (the region chain and injection set test/gui-client-boot.test.ts's six editor pins build) through each save arm — cap-save on role "clean" with the field "2", then the same editor repeated for the unchanged arm, interval-save on "bugfix" with "300" and then the same editor's empty-input clear, instances-save on "feature" with "3", instructions-save on "clean" with the textarea "new text", quiet-save on "bugfix" with "23:00-07:00", and model-save on "feature" with the provider/thinking/backend boxes empty and the model box "gpt-5" — recording { path: "/api/role-cap", body: { role: "clean", maxDailyCostUsd: 2 } }, { path: "/api/role-interval", body: { role: "bugfix", minRunIntervalSeconds: 300 } }, { path: "/api/role-interval", body: { role: "bugfix", minRunIntervalSeconds: null } }, { path: "/api/role-instances", body: { role: "feature", instances: 3 } }, { path: "/api/role-instructions", body: { role: "clean", text: "new text" } }, { path: "/api/role-quiet-hours", body: { role: "bugfix", window: "23:00-07:00" } } and { path: "/api/role-model", body: { role: "feature", provider: "", model: "gpt-5", thinking: "", backend: "" } } — feeds each recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a tmpdir root seeded the way test/gui-endpoints.test.ts's role-editor pins seed it, asserts the write the client's ask produced lands on disk — readJson(configPath(root)) carrying maxDailyCostUsdPerRole.clean === 2, roles.bugfix.minRunIntervalSeconds === 300 then the dotted key gone after the clear, roles.feature.instances === 3, roles.clean.instructions === "new text", quietHoursPerRole.bugfix === "23:00-07:00" and roles.feature deep-equal { model: "gpt-5" } — and the served 200 documents deep-equal { ok: true, role: "clean", maxDailyCostUsd: 2 } for the cap, the repeated ask's document carrying unchanged: true, "bugfix: min run interval set to 300s" then "bugfix: min run interval cleared" for the interval pair, "feature: instances set to 3", "clean: instructions saved (8 chars)", "bugfix: quiet hours set to 23:00-07:00" and "feature: model updated" for the rest — then answers the served documents back into the rig's postAction and asserts the painted flashes read the served messages verbatim, the cap arm's flashing "Daily cap set to $2" then "Daily cap unchanged" off the served unchanged flag, the client's fallbacks ("Min run interval updated", "Instances updated", "Instructions updated", "Quiet hours updated", "Model overrides updated") never appearing — so a one-sided shape change reddens this file instead of silently degrading the drawer's config path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's role-config POST surface: the landed config-write, composer, brief, backlog-file joins plus the budget (merged 53d390af) and pause (merged dc72bb7d) joins feed their clients' recorded asks into the handlers the browser posts to, the in-flight stop-schedule entry (test/gui-client-stop-schedule-payload.test.ts) and the pending wake entry (plan 21fc907, test/gui-client-wake-payload.test.ts) join the stop-later and wake controls — but the role drawer's six config editors, the dashboard's door to the per-role runtime knobs, have no such join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-boot.test.ts — "cap-edit opens the cap editor, cap-save posts the parsed cap, cap-discard closes it, and an invalid field posts nothing", "interval-edit opens the editor, interval-save posts the interval (empty input posts null), interval-discard posts nothing", "instances-edit opens the editor, instances-save posts the count (empty input posts null), instances-discard posts nothing", "instructions-edit opens the editor, instructions-save posts the textarea, instructions-discard posts nothing", "quiet-edit seeds the editor from the own window, quiet-save posts it, quiet-discard posts nothing" and "model-edit seeds the editor from the raw overrides, model-save posts the trimmed set, model-discard posts nothing" — deep-equal the recorded asks against hand-built replies (the instructions pin answering a hand-built { message: "clean: instructions saved (8 chars)" }, the cap pin hand-building { unchanged: true } for its no-op arm) while never feeding a recorded ask into a handler; the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleRoleCap writes the role's cap through setConfigKey and answers 200", "handleRoleInterval writes the role's override through setConfigKey and answers 200", "handleRoleInstances writes the role's count through setConfigKey and answers 200", "handleRoleInstructions writes the base role's override through setConfigKey and answers 200", "handleRoleQuietHours writes the role's own window through setConfigKey and answers 200" and "handleRoleModel writes the triple through setRoleModelFields and answers 200" pins plus their instance-id and refusal siblings, which post hand-built bodies through the serveRoleCap/serveRoleInterval/serveRoleInstances/serveRoleInstructions/serveRoleQuietHours/serveRoleModel helpers and deep-equal the served documents against their own seeds — so renaming `maxDailyCostUsd` in cap-save's body build or in handleRoleCap's body read posts a body the handler answers 400 "maxDailyCostUsd required" on every cap save, the per-role cap never written — the boot pin's hand-built reply and the endpoints pin's hand-built body both move with a one-sided rename and every suite stays green; renaming `minRunIntervalSeconds`, `instances`, `text`, `window` or the model body's `provider`/`model`/`thinking`/`backend` on either side 400s that editor's every save the same way (the model's four-field build degrading to 400 "provider, model, thinking or backend required"); renaming the "/api/role-cap", "/api/role-interval", "/api/role-instances", "/api/role-instructions", "/api/role-quiet-hours" or "/api/role-model" path strings in the save arms' postAction calls leaves the recorded asks and the route table (src/gui/gui-routes.ts) disagreeing; renaming `message` in any of the five message-serving handlers' sendJson (or `message` in serverMessage's read) degrades every flash of that editor to the client's fallback wording — the endpoints pins deep-equal the served documents against their own seeds and the boot pins answer hand-built literals, so both move with the rename; dropping `unchanged` from unchangedFlag's spread into handleRoleCap's 200 leaves the no-op cap save flashing "Daily cap set to $2" where the operator should see "Daily cap unchanged" — the boot pin passes its own { unchanged: true } literal and moves with the rename; a PLANS-DONE grep for "role-config-payload", "gui-client-role-config", "role-cap seam" and the six handleRole* names as seam joins finds no entry — the hits are the handleRole* build entries, the config-write join's prose naming "the role drawer's role-* controls" a future candidate, and the control-roles doc-pin series, none a POST join; the run-act region's role-notes/role-lessons/role-lesson-retire POSTs (handleRoleNotes/handleRoleLessons/handleRoleLessonRetire in src/gui/gui-operator-commands.ts — the notes/lessons store, not config keys, client-pinned in test/gui-client-boot.test.ts), the role-enable/role-disable pair (setRoleEnabled in src/gui/gui-config-commands.ts; the Settings card's Enable button client-pinned in test/gui-client-settings.test.ts's "enableRole posts /api/role-enable, flashes the server's message, and refetches", the drawer's two-click Disable in src/ui/gui/gui-client-drawer.ts), every 400/413 arm (the cap's and quiet-hours' director refusals, unknown-role, malformed and oversized bodies, the instances role restriction, the model at-least-one-field refusal, baseRoleOf's instance-id mapping arms), the *-edit open/discard acts, editor seeding and typedNumberValue/capFieldValue's guard wording (test/gui-client-boot.test.ts, test/gui-client.test.ts) and the CLI's `tumwater role <id>` write pins stay pinned in isolation and out of scope; independent of the in-flight stop-schedule entry (whose build creates test/gui-client-stop-schedule-payload.test.ts) and of the pending wake entry (whose build creates test/gui-client-wake-payload.test.ts) — this entry creates test/gui-client-role-config-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main ca41f117 — the run-act region's cap-save arm ($("capeditinput") + capFieldValue + postAction("/api/role-cap", { role: arg, maxDailyCostUsd: value }, okMsg with d.unchanged → "Daily cap unchanged", value > 0 → "Daily cap set to " + fmtCap(value), else "Daily cap removed")), interval-save and instances-save arms (typedNumberValue's badInput/shape guards, `typed === "" ? null : Number(typed)`, postAction with settingDone's "Min run interval updated"/"Instances updated" fallbacks), instructions-save ($("instructionsedittext")), quiet-save ($("quieteditinput")) and model-save (the four trimmed modeledit* boxes) in src/ui/gui/gui-client-run-act.ts, with settingDone (resetEditing + loadDrawerRole(arg) + serverMessage(d) ?? fallback) and typedNumberValue inside the region; serverMessage (d && typeof d.message === "string" ? d.message : null) in src/ui/gui/gui-client.ts; handleRoleCap (director refusal, checkDailyBudgetUsd over "maxDailyCostUsdPerRole." + baseRoleOf(role), setConfigKey, 200 { ok, role: base, maxDailyCostUsd, ...unchangedFlag(result) }), handleRoleInterval (checkMinRunInterval over `roles.${base}.minRunIntervalSeconds`, writeRoleJsonKey with the "${base}: min run interval set to ${v}s" set message and configUnchangedFlash's "is already ${v}s, so tumwater.json was not written" no-op), handleRoleInstances (writeRoleJsonKey, "${base}: instances set to ${v}"), handleRoleInstructions (requireStringField's text, writeRoleJsonKey over `roles.${base}.instructions`, "${base}: instructions saved (${String(v).length} chars)"), handleRoleQuietHours (director refusal, requireStringField's window, writeRoleJsonKey over `quietHoursPerRole.${base}`, "${base}: quiet hours set to ${v}"), handleRoleModel (requireStringField per present field, trim, at-least-one gate, setRoleModelFields, "${base}: model updated" or the unchanged wording) and the shared writeRoleJsonKey (null/blank → unsetConfigKey → "${base}: ${noun} cleared" or configClearedNoopFlash's "is not set in tumwater.json, so nothing was cleared", else setConfigKey of JSON.stringify(raw)) in src/gui/gui-config-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/role-cap", "POST /api/role-interval", "POST /api/role-instances", "POST /api/role-instructions", "POST /api/role-quiet-hours" and "POST /api/role-model" in src/gui/gui-routes.ts; readRoleFieldBody's readPostBody + requireRoleField pairing (accepts instance ids, defers the unknown-role check to validateConfig) in src/gui/gui-endpoint-common.ts; setRoleModelFields's knownRoleIdsCached guard, ""-clears-existing-field and unchanged no-op arms in src/config/config-write-whole.ts; baseRoleOf (src/roles/runner-ids.ts); configUnchangedFlash/configClearedNoopFlash (src/text/phrases.ts); the run-act rig — clientScope over ["run-act"] with the ["runAct"] name and its per-arm injection set ($ input stubs, the editor close objects, loadDrawerRole/showFlash recorders, the posts-recording postAction that answers a mutable served-document reply through the arm's done callback, and the capFieldValue/fmtCap stands the cap arm's operator-blob guards need) — and the DEFAULT_INSTANCES import pattern of test/gui-client-boot.test.ts's six editor pins; clientScope/clientRegion (test/helpers/gui-client-scope.ts); the tmpdir seed + writeJsonFile(configPath(root), …) + serveRole* + readJson(configPath(root)) pattern of test/gui-endpoints.test.ts's role-editor pins; tmpdir (test/fixtures/repo-fixtures.ts), writeJsonFile (src/files/json-files.ts), configPath (src/paths.ts), readJson (test/helpers/json-read.ts), fakeReq/captureJson (test/fakes/fake-res.ts); and the recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts)))

**Goal.** The role drawer's six config editors are the operator's door to the per-role runtime
knobs: a save posts { role, <field> } to its POST /api/role-* route, the handler writes the
dotted config key through the CLI's own setConfigKey/unsetConfigKey path, and the served 200's
message (or, for the cap, the client's wording keyed on the served `unchanged` flag) flashes
verbatim. The client side is pinned only against hand-built replies (test/gui-client-boot.test.ts),
the served side only against hand-built bodies (test/gui-endpoints.test.ts), but no test feeds the
body a save arm actually posts into the handler it routes to — a field renamed on either side
leaves every suite green while the editor 400s on every save or the flashes lie about what was
written.

**Approach.**
- Rig: the run-act rig test/gui-client-boot.test.ts builds — clientScope over ["run-act"] handing
  back runAct — with the save arms' injection set: `$` stubs per editor input id (capeditinput,
  intervaleditinput, instanceseditinput, instructionsedittext, quieteditinput, the four
  modeledit* boxes), the six editor close objects, loadDrawerRole and showFlash recorders, a
  postAction that records { path, body } and answers a mutable `reply` through the arm's done
  callback (recording the returned string as the flash), and the capFieldValue/fmtCap stands the
  cap arm's operator-blob guards need. The save arms read no drawerRole; the *-edit acts that seed
  the editors stay out of scope.
- Two passes per arm: the first records the ask (reply ignored), the recorded body is fed through
  fakeReq(JSON.stringify(body)) into the handler the route table names — handleRoleCap,
  handleRoleInterval, handleRoleInstances, handleRoleInstructions, handleRoleQuietHours,
  handleRoleModel from src/gui/gui-endpoint-commands.js — over captureJson on a tmpdir root seeded
  writeJsonFile(configPath(root), …) the way test/gui-endpoints.test.ts seeds it (the cap root
  { maxDailyCostUsd: 25 }, the model root { roles: { feature: { model: "old-model" } } }, the
  others {}), the on-disk write is read back through readJson(configPath(root)), and the served
  document is set as `reply` for a second pass that asserts the painted flash.
- The interval clear arm runs against the same root after the set arm, so the dotted key is
  present and the served message is the "cleared" wording, not the not-set no-op.
- Arms and expected documents exactly as the heading lists them; the cap's repeat arm re-posts the
  same value the first write landed, so setConfigKey answers unchanged and the handler's 200
  carries unchanged: true.

**Files touched.** test/gui-client-role-config-payload.test.ts (new) — no existing file edited, no
src behavior changes.

**Acceptance criteria.**
- The new file runs offline under the project's declared check (node:test over the fake shim) and
  passes; tsc is clean.
- The rig records exactly the eight asks the heading lists, path and body deep-equal, in order;
  each fed body answers 200 from the very handler with the heading's document.
- readJson(configPath(root)) shows each write landed as the heading lists — including the
  interval clear removing the dotted key and the model write leaving roles.feature deep-equal
  { model: "gpt-5" } (the "" fields leaving no other key behind).
- The answered-back flashes read the served messages verbatim; the cap arm flashes "Daily cap set
  to $2" then "Daily cap unchanged"; the five fallback wordings never appear.
- One plausible bug fails this file: swapping `minRunIntervalSeconds`/`instances`/`text`/`window`/
  `maxDailyCostUsd` on either side makes the fed ask 400 ("… required") where the set arm expects
  200, and dropping `unchanged` from the cap repeat's served document leaves the no-op save
  flashing the set wording instead of "Daily cap unchanged".
- If the seam reveals drift on arrival, the drifting side is fixed in the same change and the
  commit body names the side fixed.

### Join the role-enable/role-disable pair — the Settings card's Disabled-roles Enable button and the drawer's two-click Disable — to the very handleRoleEnable and handleRoleDisable the live server routes to: a new test drives the settings rig's enableRole and the row-actions rig's rowAction through three arms — the Enable of the disabled improve role, the same Enable repeated once the first write landed (the unchanged arm), and the drawer's two-click Disable of the enabled clean role (the first click arming and posting nothing) — deep-equals each recorded ask against { path: "/api/role-enable", body: { role: "improve" } } twice and { path: "/api/role-disable", body: { role: "clean" } } once, feeds each recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a tmpdir root seeded writeJsonFile(configPath(root), { roles: { improve: { enabled: false }, clean: { enabled: true } } }), asserts the enabled flips land on disk — readJson(configPath(root)) carrying roles.improve.enabled === true and roles.clean.enabled === false — and the served 200 documents deep-equal { ok: true, role: "improve", message: "improve: enabled" }, { ok: true, role: "improve", message: "improve: already enabled" } and { ok: true, role: "clean", message: "clean: disabled" } — then answers the served documents back into the rigs' postJson and asserts the painted flashes read the served messages verbatim — the Enable arm flashing "improve: enabled" then "improve: already enabled" and the Disable arm "clean: disabled" — the Enable arm's refetch counter reading one per call (the card refetches so the enabled role drops off), the closeDrawer recorder firing once on the Disable arm, and the client's fallback ("clean: done") never appearing — so a one-sided shape change reddens this file instead of silently degrading the toggle path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's role-toggle POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the brief, backlog-file, budget, pause and stop-schedule entries joined their controls, the in-flight wake entry (plan 21fc907, test/gui-client-wake-payload.test.ts) and the waiting role-config entry (plan c108b34, merged to main and awaiting its feature run, test/gui-client-role-config-payload.test.ts) join the wake controls and the six config editors — but the role-enable/role-disable pair, the dashboard's door to turning a role off and back on, has no such join; the role-config entry's parenthetical names this pair a future candidate and scopes its six editors' join out, and this entry is that candidate; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-settings.test.ts's "enableRole posts /api/role-enable, flashes the server's message, and refetches", which deep-equals the recorded ask { path: "/api/role-enable", body: { role: "improve" } } and the flash "improve: enabled" against a hand-built { ok: true, message: "improve: enabled" } reply and never feeds the ask into the handler, while test/docs-cli-control-actions.test.ts's "the row actions' disable and reset-counters reach the CLI's routes" cycles rowAction("disable", "clean")'s two clicks through actionsRig's postAction stub answering { ok: true, message: "done" }, and its "The Settings card lists every disabled role with Enable and a two-click Retire" records the Enable ask through settingsRig's postJson against a "done" reply — both answering hand-built documents; the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleRoleEnable writes roles.<role>.enabled true and answers 200" and "handleRoleDisable writes roles.<role>.enabled false and answers 200" pins plus their instance-id, director and refusal siblings, which post hand-built bodies through the serveRoleEnable/serveRoleDisable helpers and deep-equal the served documents against their own seeds — so renaming `role` in enableRole's postSetting body build or rowAction's disable body build (or in readRoleFieldBody's role read) posts a body the handler answers 400 "role required" on — the enabled key never written, the Enable arm's flash collapsing to undefined where the message should be and the Disable arm falling to its "clean: done" fallback — with every suite green, since the client pins answer hand-built replies and the endpoints pins post hand-built bodies; renaming the "/api/role-enable" or "/api/role-disable" path strings in enableRole's postSetting call or rowAction's path ternary leaves the recorded asks and the route table (src/gui/gui-routes.ts's "POST /api/role-enable"/"POST /api/role-disable") disagreeing; renaming `message` in setRoleEnabled's sendJson (or `message` in serverMessage's read) degrades every flash to the fallback or undefined — the endpoints pins deep-equal against their own seeds and the client pins answer hand-built literals, so both move with the rename; and no test joins the repeat arm either — the unchanged wording is pinned only self-referentially, in test/gui-endpoints.test.ts's director arm ("director: already enabled"), never off the client's own repeated ask; a PLANS-DONE grep for "role-enable-payload", "gui-client-enable-disable" and "enable-disable seam" prints zero hits, and the pair's handleRoleEnable/handleRoleDisable names find no seam join — the hits are the role-disable endpoint's build entry (it adds handleRoleDisable and the POST /api/role-disable route) and the dashboard no-change-wording entry (it adds the `${base}: already enabled/disabled` unchanged wording and its endpoint assertions, not a join); the broader role-enable/role-disable path hits are the docs/cli.md doc-pin part 3/4, the cmdRole split, the TUI splits that list tui-editor-role-enabled.ts and the Disabled-roles card entry (which scopes the Enable/Retire POSTs out as the docs-cli-control-actions and gui-client-settings tests' surface) — none a POST join; setRoleEnabled's 400 arms (readRoleFieldBody's malformed/non-object/413-oversized bodies, the missing/blank/non-string "role required" answer, the unknown-role refusal through validateConfig, the director-disable refusal "the director cannot be disabled"), baseRoleOf's instance-id mapping (feature-2 → feature), the director arm, the drawer's Disable button markup and its director skip and the card's renderRetirable paint (the source-text pins of test/docs-cli-control-actions.test.ts), the two-click arm/disarm timing (confirmSlot's 5s auto-disarm), the /api/retire POST (the retire card's surface), postSetting's throw arm (flashError's "error: …" wording, pinned in test/gui-client-settings.test.ts's enableRole pin) and the CLI's `tumwater role <id> --enable/--disable` pins stay pinned in isolation and out of scope; independent of the in-flight wake entry (whose build creates test/gui-client-wake-payload.test.ts) and of the waiting role-config entry (whose build creates test/gui-client-role-config-payload.test.ts) — this entry creates test/gui-client-enable-disable-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main c108b34b — enableRole (postSetting("/api/role-enable", { role: role }, fetchRetirable, (d) => d.message)) and postSetting (showFlash(news ? news(d) : …) then refetch even on failure) in the settings-cards region of src/ui/gui/gui-client-settings-cards.ts; rowAction's disable arm (the first click confirmDisableSlot.arm(role) posting nothing, the second disarming and postAction("/api/role-disable", { role }, done reading closeDrawer() + serverMessage(d) ?? role + ": done")) in the row-actions region of src/ui/gui/gui-client-roles.ts, the button built by the drawer's two-click Disable in src/ui/gui/gui-client-drawer.ts; postAction (showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg), closeMenus, refresh; flashError on throw) and serverMessage (d && typeof d.message === "string" ? d.message : null) in the post-action region of src/ui/gui/gui-client.ts, clientScope prepending SERVER_MESSAGE_LINE; setRoleEnabled (readRoleFieldBody over the '{"role": "selfcheck"}' body discipline, baseRoleOf, the director-disable refusal, setConfigKey(root, `roles.${base}.enabled`, enabled ? "true" : "false"), 200 { ok: true, role: base, message: `${base}: ${state}` or the unchanged `${base}: already ${state}` }) with handleRoleEnable/handleRoleDisable in src/gui/gui-config-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/role-enable" and "POST /api/role-disable" in src/gui/gui-routes.ts; the settings rig pattern of test/gui-client-settings.test.ts's enableRole pin (settingsScope over SETTINGS_REGIONS = ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with the $ stubs for settings-view/retirecard/settingscard/doctorbody/briefcard, the getJson refetch counter, the postJson recorder and the showFlash recorder); the row-actions rig pattern of test/gui-client.test.ts's "a role's controls post explicit states, and an abort needs a confirming second click" (clientScope over ["format", "err-message", "post-action", "row-actions"] with the closeMenus/showFlash/refresh/rerender/setTarget/focusComposer/setTimeout stands) plus the closeDrawer recorder actionsRig injects (test/docs-cli-control-actions.test.ts); clientScope/clientRegion (test/helpers/gui-client-scope.ts); the tmpdir seed + writeJsonFile(configPath(root), …) + fakeReq/captureJson + readJson(configPath(root)) pattern of test/gui-endpoints.test.ts's role-editor pins (handleRoleEnable/handleRoleDisable imported from src/gui/gui-endpoint-commands.js there); tmpdir (test/fixtures/repo-fixtures.ts), fakeReq/captureJson (test/fakes/fake-res.ts), readJson (test/helpers/json-read.ts), configPath (src/paths.ts), writeJsonFile (src/files/json-files.ts); and the recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts)))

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
