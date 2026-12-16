# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the Settings view's config-save and config-clear POSTs both ways: the body the client's saveSetting and clearSetting actually record through the settingsScope rig into the very handleConfigSet and handleConfigUnset the live server routes to, and the documents those handlers serve answered back into the flash path: a new test seeds a temp repo's config file the way test/gui-endpoints.test.ts's config pins do — tmpdir() plus writeJsonFile(configPath(root), …) — drives saveSetting for the string key model, the numeric row maxDailyCostUsd and the dotted key roles.feature.instances, and clearSetting for model, each through the settingsScope rig's postJson recorder, feeds each recorded ask's exact body through fakeReq(JSON.stringify(body)) into handleConfigSet and handleConfigUnset over captureJson, and asserts the write the client's ask produced lands on disk — readJson(configPath(root)) carrying the coerced value (the string model as "gpt-5", the numeric row as the number 12.5, the dotted key as instances 3 under roles.feature) and the unset removing the key — then answers each served document back into a second rig's postJson and asserts the painted flash reads the served document's own fields — the unchanged repeat's served flag flashing "model is already that value — nothing saved" and the served unset document's oldValue flashing "Unset model (was \"old-model\")" — so a one-sided shape change reddens this file instead of silently degrading the Settings view's write path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's config-write surface: the eighteen landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer), the settings-config GETs (/api/config and /api/config-diff, test/gui-client-settings-payload.test.ts), brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire), issues (/api/issues), run drill-down (/api/run), drawer-text (/api/transcript, /api/prompt-show), entry-drawer (/api/backlog?file=&index=), drawer-role (/api/role), post-merge-reviews (/api/reviews-match, /api/post-review-show) and the in-flight backlog-match and prompt-text entries plus the pending Activity logs entry — each joined a served GET document into its view's render regions — but the Settings view's config-write POST pair has no such join; the pins each cover a different half and no test joins them: the client side is pinned in test/gui-client-settings.test.ts — "saveSetting posts the row's key and value and flashes the outcome" deep-equals the recorded ask against { path: "/api/config-set", body: { key: "model", value: "gpt-5" } }, { key: "roles.feature.instances", value: 3 } and { key: "maxDailyCostUsd", value: 12.5 } while answering each with a hand-built { ok, key, value, oldValue } literal (the unchanged arm a hand-built unchanged: true), and "clearSetting posts the row's key to /api/config-unset, flashes the retraction, and refetches" deep-equals { path: "/api/config-unset", body: { key: "model" } } over a hand-built reply — while the served side is pinned in test/gui-endpoints.test.ts's serveConfigSet/serveConfigUnset helpers (handleConfigSet/handleConfigUnset over fakeReq and captureJson, the served document deep-equalled against its own seed, the on-disk write read through readJson(configPath(root)), the dotted roles.feature.instances arm and the byte-identical refusal arms) — so renaming `value` in handleConfigSet's parse (body.value to body.val) and updating the endpoint pin the way a one-sided change would leaves the Settings view posting { key, value } into a handler reading undefined, answering 400 "value required for model" so every Save flashes an error and writes nothing with both suites green; renaming `oldValue` in handleConfigUnset's sendJson and updating the endpoint pin leaves the retraction flash reading the served document's missing field and degrading to the "Nothing to unset" wording over every retraction; renaming the unchanged flag handleConfigSet spreads leaves the no-op wording arm painting "Saved model" where the operator should see "already that value — nothing saved"; and renaming the "/api/config-set" or "/api/config-unset" path string saveSetting/clearSetting post to leaves the recorded ask and the live server's route table disagreeing, each with every suite green; a PLANS-DONE grep for "config-write", "saveSetting", "clearSetting", "recorded ask" and "posted body" finds no seam entry — the hits are the CLI keys-only config-ack help entry and the docs-cli-configure doc pin (test/docs-cli-configure.test.ts measures docs/cli.md's Configure row against the CLI acks and the route handlers in-process, never feeding a recorded client ask into the handler the browser posts to), and the eighteen gui-client-*-payload.test.ts seam files are all GET joins; the remaining POST surfaces stay pinned in isolation and out of scope — the composer's /api/prompt and /api/prompt-role posts, the brief card's saveBrief POST, the budget and role-cap editors, the role drawer's role-* controls, the backlog-card New form's /api/backlog-file POST and the pause/wake controls are separate POST surfaces, future candidates; independent of the in-flight backlog-match entry (whose build creates test/gui-client-backlog-match-payload.test.ts), of the in-flight prompt-text entry (whose build creates test/gui-client-prompt-text-payload.test.ts) and of the pending logs-seam entry (whose build creates test/gui-client-logs-payload.test.ts) — this entry creates test/gui-client-settings-config-write-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 312db962f — saveSetting's form.dataset.key read, exponent-shape guards, JSON.parse-or-literal value build, postJson("/api/config-set", { key, value }) ask and its d.unchanged / d.oldValue === null flash split with the fetchConfigDiff refetch, and clearSetting's postJson("/api/config-unset", { key }) ask with its d.oldValue !== undefined retraction split and fetchSettings refetch (src/ui/gui/gui-client-settings.ts's settings-view region, the POST helper postJson in src/ui/gui/gui-client.ts); handleConfigSet's readPostBody body read, requireConfigKey gate (src/gui/gui-args.ts, the EDITABLE_CONFIG_KEYS list in src/config/config-editable-keys.ts), body.value === undefined 400 "value required for <key>", setConfigKey(root, key, JSON.stringify(body.value)) write and its sendJson 200 { ok, key, value, oldValue, ...unchangedFlag(result) } (src/gui/gui-config-commands.ts, unchangedFlag in the same file, SetConfigKeyResult's unchanged?: true in src/config/config-write.ts), handleConfigUnset's unsetConfigKey write and its 200 { ok, key, oldValue } with the omitted-undefined oldValue, both routed as POST /api/config-set and POST /api/config-unset in src/gui/gui-routes.ts; the settingsScope rig — clientScope over the panel-build/err-message/settings-view/settings-cards/format regions with the saveSetting/clearSetting names and the confirmSlot, $, getJson ({ entries: [] }) and errorPanel defaults — and the posts-recording postJson injection of its saveSetting/clearSetting/testNotify tests (test/gui-client-settings.test.ts), clientScope (test/helpers/gui-client-scope.ts); fakeReq(body: string) and captureJson (test/fakes/fake-res.ts), tmpdir and writeBacklogFile/makeRepo (test/fixtures/repo-fixtures.ts), readJson (test/helpers/json-read.ts), writeJsonFile (src/files/json-files.js), configPath (src/paths.ts), and the serveConfigSet/serveConfigUnset + readJson(configPath(root)) on-disk pattern and the tmpdir seed of test/gui-endpoints.test.ts's "handleConfigSet round-trips: set, then GET shows the new value and the file holds it" and "handleConfigSet writes the run-concurrency knobs and refuses a type-invalid value byte-identically" pins))

**Goal.** The dashboard's Settings view writes the team's config: each row's Save posts the row's
key and the field's value to POST /api/config-set, each row's Clear posts the key to
POST /api/config-unset, and the served response's `oldValue` and `unchanged` fields pick the flash
wording the operator reads. The client side is pinned against deep-equalled recorded asks and
hand-built reply literals (test/gui-client-settings.test.ts), the served side against self-referential
handler pins (test/gui-endpoints.test.ts), but no test feeds the body the client actually posts into
the handler the live server routes to — a field rename on either side leaves every suite green while
the Settings view's Save answers 400 into a flash the operator cannot act on or the retraction flash
degrades to "Nothing to unset" over every real retraction. This entry is the config-write pair's seam
pin, the POST-side sibling of the landed settings-config GET entry.

**Approach.**
- New test test/gui-client-settings-config-write-payload.test.ts (the family's first POST-side join;
  creates the file, edits none).
- Seeds: tmpdir() roots with writeJsonFile(configPath(root), …) exactly as the endpoint pins seed —
  one root holding { model: "old-model" } for the string round-trip and the clear round-trip, one
  holding { model: "gpt-5" } for the unchanged repeat, and fresh roots for the numeric and dotted
  writes (the endpoint pins prove maxDailyCostUsd 12.5 and roles.feature.instances 3 are accepted
  values).
- Request-direction join, per drive: build the settingsScope rig of test/gui-client-settings.test.ts
  with a postJson stand-in recording { path, body } and a showFlash recorder, drive saveSetting with
  the row's form ({ dataset: { key }, querySelector: () => ({ value: <input text> }) }) — the string
  row model ("gpt-5"), the numeric row maxDailyCostUsd ("12.50" posting the number 12.5), the dotted
  row roles.feature.instances ("3" posting the number 3) — assert the recorded ask's path equals
  exactly "/api/config-set" and its body equals the coerced { key, value }, then feed that recorded
  body — JSON.stringify'd through fakeReq — into handleConfigSet over captureJson; assert the served
  200 document's own key/value/oldValue fields and that readJson(configPath(root)) carries the
  written value (model "gpt-5"; maxDailyCostUsd the number 12.5; roles.feature.instances 3 under the
  roles map), the write the client's ask produced.
- Unchanged repeat: seed { model: "gpt-5" }, record the same ask, serve it through handleConfigSet —
  the served document carries the unchanged flag the write path reports for a same-value write — then
  a second rig whose postJson answers that served document flashes "model is already that value —
  nothing saved", read from the served document's own field.
- Clear round-trip: record clearSetting's ask for model ({ path: "/api/config-unset", body: { key:
  "model" } }), feed it through handleConfigUnset over captureJson — assert the served 200 document's
  oldValue is the value the file held ("old-model") — assert readJson(configPath(root)) no longer
  carries model, and a rig answering the served document flashes "Unset model (was \"old-model\")".
- Drift checks during the build, each confirmed and restored: rename `value` in handleConfigSet's
  parse and update the endpoint pin's request bodies the way a one-sided change would — this file's
  request-direction drives must redden on the 400 and the missing write; rename `oldValue` in
  handleConfigUnset's sendJson and update the endpoint pin — the clear flash arm must redden; rename
  the "/api/config-set" path string in saveSetting and update the client pin — the recorded-path
  assertion must redden.
- Scope kept out: the composer's /api/prompt and /api/prompt-role posts, the brief card's saveBrief
  POST, the budget and role-cap editors, the role drawer's role-* controls, the backlog-card New
  form's /api/backlog-file POST and the pause/wake controls — separate POST surfaces; the two config
  GETs stay the landed settings-config entry's.

**Files touched.** test/gui-client-settings-config-write-payload.test.ts (the new join) and this
PLANS.md entry.

**Acceptance criteria.**
- The new test passes: given the seeded config files, each recorded client ask — the exact path and
  body saveSetting/clearSetting post — fed through the real handleConfigSet/handleConfigUnset answers
  200 and the config file on disk carries the coerced value the client posted (the string model as
  "gpt-5", the numeric row as the number 12.5, the dotted key as instances 3 under roles.feature),
  and the clear removes the key.
- The served documents answered back into the flash path paint their own wording: the unchanged
  repeat's served flag paints "model is already that value — nothing saved", and the served unset
  document's oldValue paints "Unset model (was \"old-model\")" — each read from the served document's
  own fields, never a hand-built reply.
- The recorded asks' paths equal exactly "/api/config-set" and "/api/config-unset".
- The drifts the entry exists for redden it: the `value` parse rename with the endpoint pin updated
  the way a one-sided change would, the unset `oldValue` response rename, and the client path-string
  rename — each confirmed during the build and restored.
- The existing pins stay green: test/gui-client-settings.test.ts's saveSetting/clearSetting literal
  pins and test/gui-endpoints.test.ts's handleConfigSet/handleConfigUnset pins are untouched — the
  change's diff is the one new test file plus this PLANS.md entry.
- tsc clean and the project's declared check passes.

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
