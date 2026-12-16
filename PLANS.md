# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Roles card header's Abort all button's two-click ask to the very handleAbortAll the live server routes POST /api/abort-all to: a new test drives the row-actions rig's rowAction through the button's two-click contract — the first click arming and posting nothing, the second firing — deep-equals the one recorded ask across the two clicks against { path: "/api/abort-all", body: {} }, feeds the recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a makeRepo+initProject root seeded writeOrchestratorMarker (the fixture's default pid is the test process's own, alive under requestAbortAll's orchestratorAlive liveness gate), asserts the client's ask produced the all-runner effects on disk — one abortRequestPath(root, id) marker per id in runnerIds(loadConfig(root)), each carrying an at riding the serve call's clock, and no marker at the two default-disabled roles' paths (selfcheck, feedback) — deep-equals the served 200 document against { ok: true, message } with the message derived from the seed's own enabled-id list (the count token equals the marker count, in plural form "N roles", starting "abort requested for " and ending " — the running team applies each within ~2s"), then answers the served document back into a second rig's postJson and asserts the painted flash deep-equals the served message — the bare fallback "abort requested for every running role" never the flash — so a one-sided shape change reddens this file instead of silently degrading the Abort all path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Abort all POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries (all in PLANS-DONE.md ## Done) joined their controls, the in-flight enable-disable entry (test/gui-client-enable-disable-payload.test.ts) and the in-flight notes/lessons entry (feature-2, test/gui-client-notes-lessons-payload.test.ts) join the role-toggle pair and the notes/lessons editors, and the pending card-actions entry (plan ad8c188, test/gui-client-card-actions-payload.test.ts) joins the Roles card header's Wake all and Reset counters buttons — but the header's third button, Abort all, has no such join, and the card-actions entry's out-of-scope list names "the abort-all button's IIFE wiring" — this entry is that scoped-out surface's POST join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client.test.ts's "the Roles card's Abort all button renders, arms on the first click, and posts /api/abort-all on the second" pin, which drives scope.rowAction("abort-all", "all") over a postJson stand-in answering a hand-built { ok: true, message: "abort requested for 4 roles — the running team applies each within ~2s" } — a count literal no handler computes — and deep-equals the recorded ask, but never feeds it into the handler; the served side is pinned over a live server in test/gui.test.ts's "gui /api/abort-all writes one marker per enabled runner and 409s without a live team" pin (200 arm: status, a count regex, one marker's at; 409 arm: /tumwater is not running/), and the route table's text is pinned in test/docs-cli-control-actions.test.ts's "the dashboard's reclaim, restart, abort-all, reset, and retire routes reach the CLI's cores" pin — so renaming "/api/abort-all" in rowAction's postAction call leaves the recorded ask and the route table (src/gui/gui-routes.ts's "POST /api/abort-all") disagreeing with every suite green; renaming `message` in serverMessage's read or the fallback string degrades the flash with every suite green — the client pin answers a hand-built literal that moves with a `message` rename, the live pin reads the served document's own fields, and no test reads the button's flash off the client's own ask; a PLANS-DONE grep for "abort-all" finds 6 hits, none a seam join — the docs-cli.md "Control the roles" table-pin part 2/2's heading (its body lists the CLI's abort routes, feeding no client ask into a handler) and the `tumwater abort --all` build entry's body (its heading "`tumwater abort --all` stops every running role's run in one command, the team-wide twin of the per-role abort and the dashboard's Abort all button" adds requestAbortAll, handleAbortAll, the route, the button and the two pins this entry joins — the build, not the join); the header-inserting IIFE wiring (outside every marked region, between the wakeall listener and wake-later:start), the rolesAbortAllButton markup and title pins, the per-key disarm pin, handleAbortAll's not-live 409 arm (its served { error } shape and the client's apiFetch/apiError + flashError throw path — pinned self-referentially in the live pin's 409 arm and for /api/abort's throw in test/gui-client.test.ts's abort pin), the stale-role body (handleAbortAll reads no body, "a stale `role` field from another request changes nothing"), and the CLI's `tumwater abort --all` pins stay pinned in isolation and out of scope; independent of the in-flight enable-disable entry, of the in-flight notes/lessons entry and of the pending card-actions entry — this entry creates test/gui-client-abort-all-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main c8fdfd6e — the row-actions region of src/ui/gui/gui-client-roles.ts (between row-actions:start and row-actions:end): rowAction's abort-all branch — the first click arms confirmAbortAllSlot (key "all") and posts nothing, the second within the 5 s slot disarms and awaits postAction("/api/abort-all", {}, (d) => (serverMessage(d) ?? "abort requested for every running role")) — plus the rolesAbortAllButton markup builder; handleAbortAll (sendRequestResult(res, requestAbortAll(root)) — reads no body) in src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/abort-all" in src/gui/gui-routes.ts; requestAbortAll's liveness gate (orchestratorAlive over the marker's pid — pidAlive — else NO_HARNESS_ERROR "tumwater is not running — start it with `tumwater start` first"), its no-enabled-roles refusal, its one writeJsonAtomic(abortRequestPath(root, id), { at }) per runnerIds(config) id, and its 200 message `abort requested for ${plural(ids.length, "role", "roles")} — the running team applies each within ~2s` (src/operator/operator-intent.ts); sendRequestResult's 200 { ok: true, message } / 409 { error } mapping (src/gui/gui-endpoint-common.ts); plural's `${n} ${n === 1 ? one : many}` form (src/text/phrases.ts); runnerIds (src/roles/runner-ids.ts), loadConfig (src/config/config.ts), abortRequestPath (src/paths.ts); writeOrchestratorMarker (test/fixtures/log-fixtures.ts — pid defaults to process.pid, alive under pidAlive); the rig pattern of test/gui-client-wake-payload.test.ts's rowScope (clientScope over ["format", "err-message", "post-action", "row-actions"] with names ["rowAction"] and the closeMenus/postJson/showFlash/refresh/rerender/setTarget/focusComposer/setTimeout injection set, the postJson stand-in recording { path, body } and answering from the state.doc the test sets per arm — the answer-back rig setting state.doc to the served document and asserting the flashes read it verbatim), the serve pattern of its serveWake (captureJson((res) => handleWake(fakeReq(JSON.stringify(body)), res, root))), the makeRepo/initProject seed of its wakeRoot, and the two-pass recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts); and the derived-message oracle the seed gives — ids = runnerIds(loadConfig(root)) over the default config, which disables selfcheck and feedback (the wake payload test's wakeRoot comment))

### Join the failed-model-check banner's `Re-check now` act — the run-act region's `act === "model-check"` branch's postAction("/api/model-check", {}, …) — to the very handleModelCheck the live server routes POST /api/model-check to: a new test drives scope.runAct("model-check", "") over a rig whose postAction stand-in records the ask, deep-equals it against { path: "/api/model-check", body: {} }, feeds the recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a makeRepo+initProject root seeded writeOrchestratorMarker (the fixture's default pid is the test process's own, alive under requestModelCheck's markerApplyNote liveness gate), asserts the client's ask dropped the one-shot marker — readJson(modelCheckRequestPath(root)) carrying an at bracketed by the Date.now() values around the serve call — deep-equals the served 200 document against { ok: true, message: "model check requested — the running team probes every failed pair within ~2s" }, the fixed sentence requestModelCheck itself returns, then answers the served document back into a second rig's postAction stand-in and asserts the painted flash deep-equals the served message — the bare fallback "model check requested" never the flash — so a one-sided shape change reddens this file instead of silently degrading the Re-check now path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's model-check surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries (all in PLANS-DONE.md ## Done) joined their controls, the enable-disable and notes/lessons entries (merged to main 2026-12-16) and the in-flight card-actions entry (test/gui-client-card-actions-payload.test.ts) joined theirs, and the pending abort-all entry (plan 558aca8, test/gui-client-abort-all-payload.test.ts) joins the Roles card header's Abort all button — but the failed-model-check banner's `Re-check now` button, the dashboard's door to forcing the probe without waiting out the back-off, has no such join: the pins each cover a different half and no test joins them — the client side is pinned in test/gui-client-boot.test.ts's "model-check posts one re-check request and flashes the server's message, or its error on 409" pin, which drives scope.runAct("model-check", "") over a hand-built reply literal ({ message: "model check requested — the running team probes every failed pair within ~2s" }) and deep-equals the recorded ["/api/model-check", {}] ask, but never feeds it into the handler; the served side is pinned self-referentially in test/gui-operator.test.ts's "POST /api/model-check writes the marker for a live team, answers 409 when not, 400/413 for bad bodies" pin over a live server, which posts hand-built bodies and deep-equals the served document against its own seed; and no test reads the button's flash off the client's own ask — so renaming "/api/model-check" in the run-act branch's postAction call leaves the recorded ask and the route table (src/gui/gui-routes.ts's "POST /api/model-check") disagreeing with every suite green, and renaming or rewording `message` in handleModelCheck's serve path degrades the flash with every suite green, the client pin answering a hand-built literal that moves with the rename and the live pin reading the served document's own fields; a PLANS-DONE grep for "model-check" finds the re-check build entries — part 2/2's heading ("Model-check re-check, part 2/2: The dashboard's failed-model-check warning gains a `Re-check now` button…", which adds the alert action, handleModelCheck, the route and both pins this entry joins — the build, not the join) and the plans/model-check.md series entries for the orchestrator consumer — none a seam join, and no gui-client-model-check-payload test exists; the run-act region itself (// run-act:start … // run-act:end in src/ui/gui/gui-client-run-act.ts) is already a marked region clientScope extracts — gui-client-boot.test.ts's rig drives it today — so this entry creates test/gui-client-model-check-payload.test.ts and edits no existing file, and no src behavior changes; the 409 arm's client throw path (the boot pin's "error: /api/model-check failed: HTTP 409 — tumwater is not running — start it with `tumwater start` first" flash, pinned self-referentially), the teamAlerts pushModelCheckAlert action pin (test/team-alert-status.test.ts's [{ label: "Re-check now", act: "model-check" }] deep-equal), the orchestrator's marker consumer and the CLI's `tumwater model-check` pins stay pinned in isolation and out of scope; independent of the in-flight card-actions entry (which edits src/ui/gui/gui-client-roles.ts) and of the pending abort-all entry (which creates its own test file) — anchors verified at main c2b542ca — the run-act region's model-check branch in src/ui/gui/gui-client-run-act.ts (act === "model-check" → postAction("/api/model-check", {}, (d) => serverMessage(d) ?? "model check requested")); handleModelCheck (readPostBody → sendRequestResult(res, requestModelCheck(root))) in src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/model-check" in src/gui/gui-routes.ts; requestModelCheck's liveness gate (markerApplyNote(root).live, which is orchestratorAlive(root), else NO_HARNESS_ERROR "tumwater is not running — start it with `tumwater start` first"), its one writeJsonAtomic(modelCheckRequestPath(root), { at }) and its fixed 200 message "model check requested — the running team probes every failed pair within ~2s" (src/operator/operator-intent.ts); modelCheckRequestPath (src/paths.ts); sendRequestResult's 200 { ok: true, message } mapping (src/gui/gui-endpoint-common.ts); writeOrchestratorMarker's pid default (test/fixtures/log-fixtures.ts — pid: opts.pid ?? process.pid, alive under orchestratorAlive); the rig pattern of gui-client-boot.test.ts's model-check pin (clientScope(["run-act"], ["runAct"], stands) with the showFlash/postAction injection set) and the two-pass recorded-ask→handler→answer-back pattern of the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts); fakeReq/captureJson (test/fakes/fake-res.ts); makeRepo/initProject (test/fixtures/repo-fixtures.ts, src/init/init.ts); readJson (test/helpers/json-read.ts); and the Date.now() bracketing the marker's at of test/gui-client-wake-payload.test.ts's marker arms)

**Goal.** The failed-model-check banner's `Re-check now` button is the operator's one-click door to
forcing the running team to re-probe every failed model pair instead of waiting out the
back-off: the run-act dispatcher posts {} to /api/model-check, the handler drops the one-shot
marker a running team consumes within one poll, and the served 200's fixed message flashes
verbatim. The client side is pinned against a hand-built reply literal and the served side
against its own seed; no test feeds the button's recorded ask into the very handler the route
table names. A renamed path string, a reworded served message, or a degraded fallback leaves
every suite green while the Re-check now path silently dies or lies about what it did.

**Approach.**
- New test only: test/gui-client-model-check-payload.test.ts. No src edits — the run-act region
  is already extracted by clientScope, and handleModelCheck is already the handler the route
  table names.
- Pass 1 (record): a rig of clientScope(["run-act"], ["runAct"], stands) — the boot pin's chain —
  whose postAction stand-in records { path, body } and answers from a state doc the test sets per
  arm; drive scope.runAct("model-check", "") and deep-equal the recorded ask against
  { path: "/api/model-check", body: {} }.
- Pass 2 (serve): over a makeRepo+initProject root seeded writeOrchestratorMarker(root, [])
  (the fixture's default pid is the test process's own, so orchestratorAlive is true), run
  captureJson((res) => handleModelCheck(fakeReq(JSON.stringify(recordedBody)), res, root));
  bracket the call with Date.now() and assert readJson(modelCheckRequestPath(root)) carries an
  at inside the bracket; deep-equal the served document against
  { ok: true, message: "model check requested — the running team probes every failed pair within ~2s" }.
- Pass 3 (answer-back): set the rig's state doc to the served document, drive runAct again, and
  deep-equal the painted flash against the served message; assert it is not the bare fallback
  "model check requested" (the fallback lacks the served "— the running team probes…" tail, so a
  rig answering the fallback string would fail this assertion).
- Plausible bug this catches: a rig answering its own hand-built literal instead of the served
  document would pass the flash assertion while the handler's real message drifts — pass 2's
  deep-equal against the served document is what ties the two halves together.

**Files touched.** test/gui-client-model-check-payload.test.ts (new). No other file edited.

**Acceptance criteria.**
- The project's test runner runs the new file offline against the fake pi shim on PATH and it
  passes; no test spawns a child process or calls a real model.
- The rig records exactly one ask for runAct("model-check", ""), deep-equal to
  { path: "/api/model-check", body: {} }.
- After the serve, modelCheckRequestPath(root) exists and its JSON's at is a number between the
  two Date.now() values bracketing the handleModelCheck call.
- The served document deep-equals { ok: true, message: "model check requested — the running team
  probes every failed pair within ~2s" } — the sentence quoted verbatim from requestModelCheck's
  own return, which is the contract the flash must show.
- The answer-back rig's flash deep-equals the served document's message and is not the fallback
  "model check requested".
- git status after the run shows the new test file as the only change.

### Join the build-stale alert's `Restart` act — the run-act region's `act === "restart"` branch's postAction("/api/restart", {}, …) — to the very handleRestart the live server routes POST /api/restart to: a new test drives scope.runAct("restart", "") over a rig whose postAction stand-in records the ask, deep-equals it against { path: "/api/restart", body: {} }, feeds the recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over three roots — the live arm a makeRepo() root seeded with an orchestrator state file whose pid is the test process's own (alive under orchestratorAlive — the seedTeam(root, build) pattern of test/gui-endpoints.test.ts, build { sha, builtAt: 1, stale: true, aheadCommits: 3 }) and asserts the client's ask dropped the restart marker — readJson(restartRequestPath(root)) carrying an at bracketed by the Date.now() values around the serve call — and deep-equals the served 200 document against { ok: true, message: "restart requested — the running team applies it within ~2s (the restart cooldown is waived; a blocked restart still blocks)" }, the exact sentence requestRestart returns while a live team's published build is stale; the fresh-build arm the same root reseeded with { stale: false } — deep-equals the served 409 document against { error: "no update is waiting — tumwater is current with main" } and asserts no marker sits at restartRequestPath(root), the staleness gate's refusal; the not-live arm a bare makeRepo() root with no orchestrator state file — deep-equals the served 200 document against { ok: true, message: "restart requested — takes effect on the next `tumwater start` (tumwater is not running)" } and asserts a marker sits at restartRequestPath(root) (the not-live press writes harmlessly, the marker waiting for the next start's first poll, gui-endpoints.test.ts's "the marker waits for the next run's first poll" pin) — then answers each served document back into the rig's postAction stand-in and asserts the painted flashes deep-equal the served documents' own message or error — the bare fallback "Restart requested — tumwater applies it within one poll" never the success flash, the 409 flash mirroring the boot pin's "error: /api/restart failed: HTTP 409 — <error>" form — so a one-sided shape change reddens this file instead of silently degrading the Restart path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's restart surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries (all in PLANS-DONE.md ## Done) joined their controls, the enable-disable and notes/lessons entries (merged to main 2026-12-16) joined theirs, the merged card-actions entry (test/gui-client-card-actions-payload.test.ts) joined the Wake all / Reset counters pair, and the pending model-check entry (test/gui-client-model-check-payload.test.ts) and the waiting abort-all entry (test/gui-client-abort-all-payload.test.ts) join the banner's `Re-check now` act and the Roles card header's Abort all button — but the build-stale alert's `Restart` button, the dashboard's door to forcing the redeploy onto an update without waiting out the stale build's own path, has no such join: the pins each cover a different half and no test joins them — the client's ask is pinned by no recorded ask anywhere — the only "/api/restart" hits across test/ are the two live-server pins in test/gui-endpoints.test.ts (the dispatch arm's fetch and the other-methods refusal), the button's rendering is pinned (the data-act='restart' row in test/gui-client-payload.test.ts's stale-build alerts pin and test/gui-client-sidebar.test.ts) but no test drives runAct("restart", "") over a rig that records the ask, and no test feeds any recorded ask into handleRestart; the served side is pinned self-referentially in test/gui-endpoints.test.ts's three handleRestart pins ("handleRestart writes the marker and replies ok while the running build is stale" and its fresh-build and no-team siblings), which seed their own build state and regex-match the served message against /restart requested/, /cooldown is waived/ and /blocked restart still blocks/ — no test reads the button's flash off the client's own ask, so renaming "/api/restart" in the run-act branch's postAction call leaves the recorded ask and the route table (src/gui/gui-routes.ts's "POST /api/restart") disagreeing with every suite green, and rewording requestRestart's staleness-gate error or its two applyClause arms degrades the flash or the 409 with every suite green — the served pins read the served document's own fields and move with the rename; a PLANS-DONE grep for "restart" finds no seam join — the hits are the review-as-run series (the restart review split its parts remove and the run-timing arms), the keys-only family's restart --json ack brace list (test/cli-operator-commands.test.ts), the operator --json ack build entry, the auto-restart cooldown build entries and the glossary-sync entry's "restarted onto when idle" cell — none feeding a recorded client ask into a handler, and no gui-client-restart-payload test exists (the test/ payload-file listing finds none); the run-act region itself (// run-act:start … // run-act:end in src/ui/gui/gui-client-run-act.ts) is already a marked region clientScope extracts — gui-client-boot.test.ts's model-check rig drives it today — so this entry creates test/gui-client-restart-payload.test.ts and edits no existing file, and no src behavior changes; the malformed-body 400/413 arms (readPostBody's shared front half, pinned for the /api/wake family), the docs-cli-control-actions source-regex pin, the CLI's `tumwater restart` pins and its --json {command, status:"requested"} ack (the cli surface of requestRestart), the restart marker's consumer half (the redeployer's cooldown waiver) and postAction's throw arm (flashError) stay pinned in isolation and out of scope; independent of the waiting abort-all entry (which creates its own test file) and of the pending model-check entry (which creates its own test file) — this entry creates test/gui-client-restart-payload.test.ts and edits no existing file; anchors verified at main 1070efe9 — the run-act region's restart branch in src/ui/gui/gui-client-run-act.ts (act === "restart" → postAction("/api/restart", {}, (d) => serverMessage(d) ?? "Restart requested — tumwater applies it within one poll")); handleRestart (readPostBody → sendRequestResult(res, requestRestart(root))) in src/gui/gui-operator-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/restart" in src/gui/gui-routes.ts; requestRestart's staleness gate (readOrchestratorInfo(root)?.build with stale !== true → { ok: false, error: "no update is waiting — tumwater is current with main" }, no marker written) and its live arm (writeJsonAtomic(restartRequestPath(root), { at: Date.now() }) then "restart requested — " + applyClause(live, when, "applies it") + (live ? " (the restart cooldown is waived; a blocked restart still blocks)" : "")) and not-live arm (marker written, applyClause's not-live form "takes effect on the next `tumwater start` (tumwater is not running)") in src/operator/operator-intent.ts; markerApplyNote's live/when (" within ~2s" while alive, orchestratorAlive) and applyClause's live form "the running team <verb><when>" (src/operator/operator-intent.ts); sendRequestResult's 200 { ok: true, message } / 409 { error } mapping (src/gui/gui-endpoint-common.ts); restartRequestPath and orchestratorStatePath (src/paths.ts); the seedTeam pattern of test/gui-endpoints.test.ts (writeFileDeep(orchestratorStatePath(root), JSON.stringify({ pid: process.pid, ...(build ? { build } : {}) })) with build { sha: "a".repeat(40), builtAt: 1, stale: true, aheadCommits: 3 }); the rig pattern of test/gui-client-boot.test.ts's model-check pin (clientScope(["run-act"], ["runAct"], stands) with the showFlash/postAction stand-in injection set, the 409 flash's "error: <path> failed: HTTP 409 — <error>" form); the serve pattern of test/gui-endpoints.test.ts's serveRestart (captureJson((res) => handleRestart(fakeReq(body), res, root))); makeRepo (test/fixtures/repo-fixtures.ts); readJson (test/helpers/json-read.ts); fakeReq/captureJson (test/fakes/fake-res.ts); and the Date.now() bracketing the marker's at of the landed entries' marker arms)

**Goal.** The build-stale alert's `Restart` button is the operator's one-click door to forcing
the redeploy onto the update: the run-act dispatcher posts {} to /api/restart, the handler
consults the running team's published build for staleness, writes the restart marker when a
restart is meaningful, and serves the 200 confirmation (or the 409 no-update refusal) the flash
must show. The served side is pinned against its own seed with regexes; no test feeds the
button's recorded ask into the very handler the route table names, and no test reads the flash
off a served document. A renamed path string, a reworded confirmation, or a flipped staleness
gate leaves every suite green while the Restart path silently dies or lies.

**Approach.**
- New test only: test/gui-client-restart-payload.test.ts. No src edits — the run-act region is
  already extracted by clientScope, and handleRestart is already the handler the route table
  names.
- Pass 1 (record): a rig of clientScope(["run-act"], ["runAct"], stands) — the boot pin's chain —
  whose postAction stand-in records { path, body } and answers from a state doc the test sets per
  arm; drive scope.runAct("restart", "") and deep-equal the recorded ask against
  { path: "/api/restart", body: {} }.
- Pass 2 (serve, three arms): over makeRepo() roots, run
captureJson((res) => handleRestart(fakeReq(JSON.stringify(recordedBody)), res, root));
  bracket the live call with Date.now() and assert readJson(restartRequestPath(root)) carries an
  at inside the bracket. Arm 1 (live + stale): seed orchestratorStatePath via the seedTeam
  pattern with { pid: process.pid, build: { sha, builtAt: 1, stale: true, aheadCommits: 3 } };
  deep-equal the served document against { ok: true, message: "restart requested — the running
  team applies it within ~2s (the restart cooldown is waived; a blocked restart still blocks)" }.
  Arm 2 (fresh build): reseed the build with { stale: false }; deep-equal the served document
  against { error: "no update is waiting — tumwater is current with main" } at status 409 and
  assert no marker exists at restartRequestPath(root). Arm 3 (not-live): a bare makeRepo() root
  with no orchestrator state file; deep-equal the served document against { ok: true, message:
  "restart requested — takes effect on the next `tumwater start` (tumwater is not running)" } and
  assert the marker was written.
- Pass 3 (answer-back): set the rig's state doc to each served document, drive runAct again, and
  deep-equal the painted flash against the served message (arms 1 and 3) or the served error in
  the boot pin's "error: /api/restart failed: HTTP 409 — <error>" form (arm 2); assert the
  success flashes are not the bare fallback "Restart requested — tumwater applies it within one
  poll".
- Plausible bug this catches: a rig answering its own hand-built literal instead of the served
  document would pass the flash assertion while the handler's real message drifts — pass 2's
  deep-equals against the served documents are what tie the two halves together; a staleness
  gate inverted (writing the marker on a fresh build, or refusing on a stale one) fails arms 1–2
  together.

**Files touched.** test/gui-client-restart-payload.test.ts (new). No other file edited.

**Acceptance criteria.**
- The project's test runner runs the new file offline against the fake pi shim on PATH and it
  passes; no test spawns a child process or calls a real model.
- The rig records exactly one ask for runAct("restart", ""), deep-equal to
  { path: "/api/restart", body: {} }.
- After the live+stale serve, restartRequestPath(root) exists and its JSON's at is a number
  between the two Date.now() values bracketing the serve call; the served 200 document
deep-equals { ok: true, message: "restart requested — the running team applies it within ~2s
  (the restart cooldown is waived; a blocked restart still blocks)" }.
- The fresh-build serve answers 409 with { error: "no update is waiting — tumwater is current
  with main" } and writes no marker.
- The not-live serve answers 200 with { ok: true, message: "restart requested — takes effect on
  the next `tumwater start` (tumwater is not running)" } and writes the marker.
- Each answer-back flash deep-equals the served document's own message or error and is never the
  bare fallback "Restart requested — tumwater applies it within one poll".
- git status after the run shows the new test file as the only change.

### Join the dashboard disk row's `Reclaim` act — the run-act region's `act === "reclaim"` branch's postAction("/api/reclaim", {}, …) — to the very handleReclaim the live server routes POST /api/reclaim to: a new test drives scope.runAct("reclaim", "") over a rig whose postAction stand-in records the ask, deep-equals it against { path: "/api/reclaim", body: {} }, feeds the recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over two roots — the live arm a makeRepo() root seeded with an orchestrator state file whose pid is the test process's own (alive under orchestratorAlive — the seed test/gui-endpoints.test.ts's seedTeam(root, null) writes), asserts the client's ask dropped the one-shot marker — readJson(reclaimRequestPath(root)) carrying an at bracketed by the Date.now() values around the serve call — and deep-equals the served 200 document against { ok: true, message: "reclaim requested — the running team reclaims idle worktrees within ~2s" }, the exact sentence runManualReclaim returns when live (requestReclaim's "reclaim requested — " + applyClause(live, when, "reclaims idle worktrees") with markerApplyNote's when " within ~2s" while the team is alive); the not-live arm a bare makeRepo() root with no worktree to reclaim, deep-equals the served 200 document against { ok: true, message: "nothing to reclaim" } and asserts no marker sits at reclaimRequestPath(root) — then answers each served document back into the rig's postAction stand-in and asserts the painted flashes deep-equal the served messages — the bare fallback "Reclaim requested" never the flash on either arm, neither flash a hand-built literal but the served document's own message — so a one-sided shape change reddens this file instead of silently degrading the Reclaim path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's disk-row POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries (all in PLANS-DONE.md ## Done) joined their controls, the enable-disable and notes/lessons entries (merged to main 2026-12-16) and the in-flight card-actions entry (test/gui-client-card-actions-payload.test.ts) joined theirs, the pending model-check entry (test/gui-client-model-check-payload.test.ts) and the waiting abort-all entry (test/gui-client-abort-all-payload.test.ts) join the banner's `Re-check now` act and the Roles card header's Abort all button — but the disk row's `Reclaim` button, the dashboard's door to freeing idle build outputs on demand, has no such join; the pins each cover a different half and no test joins them: the client's ask is pinned by no recorded ask anywhere — a grep for "/api/reclaim" across test/ finds one hit, the source-text regex (the `message: await runManualReclaim\(root\)` match) in test/docs-cli-control-actions.test.ts's "the dashboard's reclaim, restart, abort-all, reset, and retire routes reach the CLI's cores" pin — the button's rendering is pinned (the data-act='reclaim' row in test/gui-client-payload.test.ts's disk-row pin and test/gui-client-sidebar.test.ts's held/below-threshold statuschips pins) but no test drives runAct("reclaim", "") over a rig that records the ask, and no test feeds any recorded ask into handleReclaim; the served side is pinned self-referentially in test/gui-endpoints.test.ts's three handleReclaim pins ("handleReclaim with no worktrees answers nothing to reclaim", "handleReclaim with a live team drops the reclaim marker", "handleReclaim rejects a malformed body with 400 and writes no marker"), which post hand-built bodies and deep-equal or regex-match the served document against their own seeds — so renaming "/api/reclaim" in the run-act branch's postAction call leaves the recorded ask and the route table (src/gui/gui-routes.ts's "POST /api/reclaim") disagreeing with every suite green, since no test drives the act with a recorded ask; renaming or rewording `message` in runManualReclaimOutcome's two arms degrades the flash with every suite green — the served pins read the served document's own fields and move with the rename, and no test reads either button's flash off the client's own ask; a PLANS-DONE grep for "reclaim" finds no seam join — the hits are the keys-only family's help brace-list entries (the reclaim stanza's --json lists), the disk-floor.md build series entries (the reclaim marker core and its consumers) and the docs-cli row pins — none feeding a recorded client ask into a handler, and no gui-client-reclaim-payload test exists (the test/ payload-file listing finds none); the run-act region itself (// run-act:start … // run-act:end in src/ui/gui/gui-client-run-act.ts) is already a marked region clientScope extracts — test/gui-client-boot.test.ts's model-check rig drives it today — so this entry creates test/gui-client-reclaim-payload.test.ts and edits no existing file, and no src behavior changes; the malformed-body 400 arm (already pinned in gui-endpoints), the stale-build distinction (handleReclaim reads no build; requestRestart's staleness consult does not apply), the reclaimButton rendering pins, the docs-cli source-regex pin, the CLI's `tumwater reclaim` pins and its --json ReclaimAck payloads (the cli surface of runManualReclaimOutcome), the pressure-reclaim consumer half (src/team/team-reclaim.ts) and postAction's throw arm (flashError) stay pinned in isolation and out of scope; independent of the in-flight card-actions entry (which edits src/ui/gui/gui-client-roles.ts), of the pending model-check entry (which creates its own test file) and of the waiting abort-all entry (which creates its own test file) — this entry creates test/gui-client-reclaim-payload.test.ts and edits no existing file; anchors verified at main 542e98f3 — the run-act region's reclaim branch in src/ui/gui/gui-client-run-act.ts (act === "reclaim" → postAction("/api/reclaim", {}, (d) => serverMessage(d) ?? "Reclaim requested")); handleReclaim (readPostBody → sendJson(res, 200, { ok: true, message: await runManualReclaim(root) })) in src/gui/gui-operator-commands.ts, routed as "POST /api/reclaim" in src/gui/gui-routes.ts; runManualReclaim/runManualReclaimOutcome's live arm (requestReclaim's one writeJsonAtomic(reclaimRequestPath(root), { at: Date.now() }) and its "reclaim requested — " + applyClause(live, when, "reclaims idle worktrees") message) and not-live arm (reclaimPass(root, "manual", { reclaimGB: 0 }) → null → "nothing to reclaim") in src/operator/operator-intent.ts; markerApplyNote's live/when (" within ~2s" while alive) and applyClause's live form "the running team <verb><when>" (src/operator/operator-intent.ts); reclaimRequestPath (tumwaterDir(root)/reclaim.json) in src/paths.ts; the seedTeam pattern (writeFileDeep(orchestratorStatePath(root), JSON.stringify({ pid: process.pid }))) of test/gui-endpoints.test.ts, alive under orchestratorAlive; the rig pattern of test/gui-client-boot.test.ts's model-check pin (clientScope(["run-act"], ["runAct"], stands) with the showFlash/postAction stand-in injection set); the serve pattern of test/gui-endpoints.test.ts's handleReclaim pins (captureJson((res) => handleReclaim(fakeReq("{}"), res, root))); makeRepo (test/fixtures/repo-fixtures.ts); readJson (test/helpers/json-read.ts); fakeReq/captureJson (test/fakes/fake-res.ts); and the Date.now() bracketing the marker's at of test/gui-client-wake-payload.test.ts's marker arms)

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
