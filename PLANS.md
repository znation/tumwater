# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Feed the Team view's three report-driven tiles the /api/report?days=1 document handleReport serves: a new test seeds a temp repo's event log with today's runs — one changed feature run_end carrying tokens, costUsd, promptTokens, cacheReadTokens, preEditPromptTokens and notionalCostUsd, one errored bugfix run_end, one merged commit and one merge_failed — plus a Done and a Fixed heading dated today, serves GET /api/report?days=1 through handleReport over captureJson, paints the stats region over the served document through the statsScope chain (regions ["format", "view-model", "stats"] exposing renderStats with the today/paintPanel/icon stand-ins test/gui-client-payload.test.ts's statsScope already uses) and a minimal status payload, and asserts the three report-driven tiles carry the served figures at their slots — Merged today at the served commits with the served featuresDone/bugsFixed counts, work/maintenance split and merge-failure suffix, Runs today at the served runs with the served output tokens, prompt-share parenthetical and both cost figures, Failed today at the served failed count with its percent-of-runs sub — so a one-sided shape change reddens this file instead of silently degrading the Team view (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's stats-surface remainder: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage, test/gui-client-report-payload.test.ts), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the waiting settings-config entry joins the two config GETs, and the Team view's stats region — the only other consumer of a served document — still reads its second endpoint through a hand-built literal: renderStats (src/ui/gui/gui-client-team.ts's stats region) reads today.totals.*, set by refreshToday's getJson("/api/report?days=1"), and the tiles' report-side figures are pinned only through the TODAY literal test/gui-client-payload.test.ts's statsScope injects — the landed statusPayload entry joined the payload's own figures (roles, backlog counts) and the Usage entry joined the same served document into the Usage view, but no test joins the served days=1 document into the stats tiles, so renaming a totals field the tiles read (say failedRuns) in collectReport's totals fold or handleReport's sendJson and updating the pins that name it leaves "Merged today", "Runs today" and "Failed today" painting "—"/"counting…" with every suite green; a PLANS-DONE grep for entries feeding a report document into the Team stats tiles finds only those two — the statusPayload entry's tiles-equal-the-payload-figures claim and the Usage entry's view — neither joins the served document here; independent of the unmerged settings-config entry, whose branch creates test/gui-client-settings-payload.test.ts and edits no existing file — this entry creates test/gui-client-team-stats-payload.test.ts and edits no existing file, no file overlap, and no src behavior changes in either; anchors verified at main a8c8bdfb — refreshToday's getJson("/api/report?days=1") and renderStats's today.totals reads (failedRuns, mergeFailed, commits, featuresDone, bugsFixed, runs, tokensOut, promptTokens, cacheReadTokens, preEditPromptTokens, costUsd, notionalCostUsd) inside the stats region's markers, and the workSplit/agree/plural/fmtTokens/fmtUsd reads they lean on (src/ui/gui/gui-client-team.ts; workSplit and friends in src/ui/gui/gui-client.ts's format region), handleReport's sendJson(collectReport(root, windowDays(q), scope.roles)) day-document arm (src/gui/gui-report-endpoints.ts, routed as GET /api/report in src/gui/gui-routes.ts), collectReport's totals fold and its conditional mergeFailed/notionalCostUsd arms (src/report/report-data.ts, merged from the per-day folds in src/report/report-fold.ts, merge_failed the event that feeds it per src/events/event-format-merge.ts), statsScope's region chain, TODAY literal and its hand-built-literal test (test/gui-client-payload.test.ts), the seedRepo/serveReport pattern — today's event lines, dated Done/Fixed headings, captureJson over the handler, a getJson stand-in for the region's fetch — and its derive-from-seed assertions (test/gui-client-report-payload.test.ts), captureJson (test/fakes/fake-res.ts), writeLogLines/eventsLogPath (test/fixtures/log-fixtures.ts), makeRepo/initProject/writeBacklogFile (test/fixtures/repo-fixtures.ts), dayKey/todayTs/atLocalTs (test/helpers/oracles.ts))

**Goal.** The Team view's "Merged today", "Runs today" and "Failed today" tiles read the
/api/report?days=1 totals, but no test joins the document handleReport actually serves into
their render: the tiles' only report-side pin runs on a hand-built TODAY literal, so a
one-sided rename of a totals field degrades the dashboard with every suite green. The join
gives the served document a render-side contract beside the Usage view's, the family's
sixth-plus-one.

**Approach.**
- Seed a temp repo (makeRepo/initProject) whose today event log carries, per the sibling
  Usage seam's seedRepo pattern: one feature run_end (result changed) with tokens, costUsd,
  promptTokens, cacheReadTokens, preEditPromptTokens and notionalCostUsd, one bugfix run_end
  (result error), one merged commit event, one merge_failed event, and PLANS.md/BUGS.md
  Done/Fixed headings dated today. Every expected figure derives from the seed's own lines
  and headings — the commits count, the runs and tokens sums, the failed count, the
  featuresDone/bugsFixed counts, the merge-failure count — never from what the handler
  printed.
- Serve GET /api/report?days=1 through handleReport(new URLSearchParams("days=1"), res, root)
  over captureJson, asserting 200 and a totals object carrying those seeded counts (the
  sibling's serveReport pattern).
- Paint the stats region over the served document: clientScope over the regions
  ["format", "view-model", "stats"] exposing renderStats with the today/paintPanel/icon
  stand-ins statsScope uses — the served document as today — and a minimal status payload (a
  small roles list with phase labels, running true, plans/bugs/questions counts), then assert
  the painted panel: Merged today's value carries the served commits with agree() wording and
  its sub the served featuresDone/bugsFixed counts, the work/maintenance split and the
  "1 merge failure" suffix; Runs today's value the served runs and its sub the served output
  tokens, the cached/pre-edit share parenthetical and the cost and estimated-figures;
  Failed today's value the served failed count and its sub the percent of served runs.
- Drift check in the family's shape: temporarily rename one totals field the tiles read
  (e.g. failedRuns) in collectReport's totals and update the pins that name it the way a
  one-sided change would, observe this file redden — the tiles falling back to
  "—"/"counting…" — while test/gui-client-payload.test.ts's hand-built-literal pin stays
  green (it injects its own literal and never reads collectReport), then restore; record both
  observations in the run's claims.

**Files touched.** test/gui-client-team-stats-payload.test.ts (new). No src file and no
existing test file is edited, and no src behavior changes.

**Acceptance criteria.**

- GET /api/report?days=1 served through handleReport over the seeded repo answers 200 with a
  totals object carrying the seeded counts: the merged event's commit, the run_end lines'
  runs and token sums, the errored run's failed count, the merge_failed event's count, and the
  dated headings' featuresDone/bugsFixed.
- The stats panel painted over that served document carries the figures at their tile slots —
  Merged today, Runs today and Failed today's values and subs each read the served totals,
  every expected value derived from the seed's own inputs.
- A totals field the tiles read renamed or dropped in the served document reddens this file —
  observed during the build via a temporary failedRuns rename (the tiles fall back to
  "—"/"counting…"), with test/gui-client-payload.test.ts's hand-built-literal pin green
  through the same rename — then restored.
- tsc clean and the project's declared check passes; the change's diff is the one new test
  file.

### Feed the Settings view's served GET documents into its render regions: a new test seeds a temp repo's tumwater.json with three non-default values (maxDailyCostUsd 12.5 against its default 50, maxConcurrent 2 against its default 6, quietHours "23:00-07:00" against its default off) and leaves every other curated key unset, serves GET /api/config and GET /api/config-diff through handleConfig and handleConfigDiff over captureJson, paints both through the view's real fetch path — fetchSettings and fetchConfigDiff through the settings-view region with the getJson stand-in dispatching on path to the served documents and a per-card $ stub — and asserts the panel's rows carry the served values at their field slots (the seeded three at theirs, the default-null keys' fields empty, the two instance rows at the resolved DEFAULT_INSTANCES rather than an empty box) and the Changed-from-defaults card lists exactly the served entries — each key in its code span and its JSON value in its mono span, in the document's order — so a one-sided shape change reddens this file instead of silently degrading the Settings panel (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's config surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, and the Settings view's two config GETs have no such join; the two halves are each pinned in isolation and no test joins them: test/gui-endpoints.test.ts pins the served shapes — "handleConfig returns exactly the curated keys, resolved values with null for unset" documenting maxDailyCostUsd's default 50, maxConcurrent's default 6 and the unset instance keys' DEFAULT_INSTANCES resolution, and "handleConfigDiff lists only the non-default settings, in order, as key and value" — while test/gui-client-settings.test.ts pins renderSettings/renderConfigDiff/fetchSettings/fetchConfigDiff against hand-built literals, so renaming `entries` in handleConfigDiff's sendJson and updating the endpoint pin the way a one-sided change would leaves the card painting "Every setting is at its built-in default." for every repo with both suites green; a PLANS-DONE grep for "settings-payload" and for payload-to-render entries feeding a config document finds none; two seam remainders stay separate candidates, out of scope here: the view's cards half (src/ui/gui/gui-client-settings-cards.ts against the other Settings GETs — handleDoctor, handleBrief, handlePrinciples and handleRetireList in src/gui/gui-admin-endpoints.ts beside the issues and salvage reads) and the Team view's stats region, which joins /api/report?days=1 through the hand-built TODAY literal in test/gui-client-payload.test.ts's statsScope rather than the served document (src/ui/gui/gui-client-team.ts's refreshToday); independent of the waiting brief keys-only entry, which takes src/cli/cli-help-text.ts and test/cli-brief-command.test.ts — this entry creates test/gui-client-settings-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main aab1a0e1 — handleConfig's EDITABLE_CONFIG_KEYS loop and settingsValue's instance-key resolution through configuredInstances, handleConfigDiff's nonDefaultConfigEntries fold into { entries: [{ key, value }] } and loadSettingsConfig's 500 arm (src/gui/gui-admin-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/config and GET /api/config-diff in src/gui/gui-routes.ts), EDITABLE_CONFIG_KEYS's thirteen keys (src/config/config-editable-keys.ts), renderSettings's d[key] reads with settingsFieldValue's null→empty and object→compact-JSON arms and its id='set-<key>' field slots, renderConfigDiff's d.entries reads with its 200-character cut and the "Every setting is at its built-in default." empty state, fetchSettings/fetchConfigDiff's getJson("/api/config")/getJson("/api/config-diff") and their $("settingscard")/$("configdiffcard") paints (src/ui/gui/gui-client-settings.ts), the settingsScope region chain ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with its name list and the per-card els pattern (test/gui-client-settings.test.ts), captureJson (test/fakes/fake-res.ts), writeJsonFile/configPath/tmpdir (src/files/json-files.ts, src/paths.ts, test/fixtures/repo-fixtures.ts), DEFAULT_INSTANCES (src/roles/runner-ids.ts), and the serve-then-paint pattern whose assertions read the seed's own values (test/gui-client-failures-payload.test.ts))

**Goal.** The dashboard's Settings view is the payload-to-render family's last unserved config
surface: the curated config panel (GET /api/config) and the Changed-from-defaults card
(GET /api/config-diff) are each pinned in isolation — the endpoint test pins the served shapes,
the render test pins the renderers against hand-built literals — and no test feeds a served
document into the render path, so a one-sided shape change degrades the painted panel with both
suites green. The seam entry gives the join its drift check.

**Approach.**
- New test test/gui-client-settings-payload.test.ts (the family's `<view>-payload` naming).
- Seed: tmpdir() plus writeJsonFile(configPath(root), { maxDailyCostUsd: 12.5, maxConcurrent: 2,
  quietHours: "23:00-07:00" }) — the three values differ from the built-in defaults the endpoint
  test documents (50, 6, off), every other curated key stays unset, so the served diff is exactly
  the three seeded keys. No initProject: loadConfigSafe reads the file against built-in defaults,
  the same shape test/gui-endpoints.test.ts's handleConfigDiff seeds use.
- Serve: captureJson((res) => handleConfig(res, root)) for the Record and
  captureJson((res) => handleConfigDiff(res, root)) for the { entries } document.
- Paint: the settingsScope chain test/gui-client-settings.test.ts builds — clientScope over the
  regions ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with the
  same name list — injecting a getJson that dispatches on path to the two served documents and
  records the paths it was asked for, and a $ stub keyed by id over settings-view/settingscard/
  configdiffcard (the file's fetchSettings render test's els pattern) so each card's painted
  innerHTML is readable after the fetch runs.
- Assert — the panel: after fetchSettings(), the settingscard HTML carries
  id='set-maxDailyCostUsd' value='12.5', id='set-maxConcurrent' value='2' and
  id='set-quietHours' value='23:00-07:00' at their field slots; the keys the endpoint test
  documents as default-null when unset (provider, fallback, notify, worktreeSlots, check) render
  empty fields; both instance rows render the served DEFAULT_INSTANCES imported from
  src/roles/runner-ids.ts, not an empty box. Assert — the card: after fetchConfigDiff(), the
  configdiffcard HTML lists exactly the served entries — each entry's key in its <code> and
  JSON.stringify(value) in its mono span, in the document's order — and not the "Every setting is
  at its built-in default." empty state; the recorded getJson paths are /api/config and
  /api/config-diff. Every painted value traces to the seed's own inputs; the served document's
  entries are the join the card must follow, and the served values are the seed's, never read
  back to compute an expectation.
- Name the plausible bug: a render-side read that misses the served shape — renderConfigDiff
  reading a renamed field, or a row reading a wrapped value — paints the empty state or empty
  fields where the assertions expect the seeded values, and a $ stub handing every card the same
  element would let a wrong-card paint pass; the per-id stubs keep the two cards' assertions
  independent.

**Files touched.** test/gui-client-settings-payload.test.ts (new). No src change: the handlers,
the render module and the existing pins are untouched, and the two existing suites stay green
untouched.

**Acceptance criteria.**

- The new test passes: the served GET /api/config painted through fetchSettings shows the seeded
  12.5 / 2 / "23:00-07:00" at their row fields, the default-null keys' fields empty and both
  instance rows at DEFAULT_INSTANCES; the served GET /api/config-diff painted through
  fetchConfigDiff lists exactly the three seeded keys with their JSON values in the served order,
  with no empty-state line.
- The drift the entry exists for reddens it: temporarily rename `entries` in handleConfigDiff's
  sendJson (updating test/gui-endpoints.test.ts's pin the same way, the one-sided-change shape
  this entry guards) and see the card assertions redden on the empty state; likewise rename a
  field the panel rows read and see the row assertions redden — both observed during the build,
  then restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the Settings view's Brief and Principles cards the /api/brief and /api/principles documents handleBrief and handlePrinciples serve: a new test seeds a temp repo's brief block and writes a PRINCIPLES.md with distinctive markup-flavored text, serves both documents through handleBrief and handlePrinciples over captureJson, paints the two cards through the view's real fetch paths — fetchBrief and fetchPrinciples through the settings-view/settings-cards region chain with the getJson stand-in dispatching on path to the served documents and a per-card $ stub — and asserts the painted cards carry the served figures at their slots — the seeded brief prompt inside the brief-text textarea, both cards' usage lines at the served chars and maxChars, the served principles text inside its esc'd pre — so a one-sided shape change reddens this file instead of silently degrading the Settings cards (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's settings text surface: the six entries that landed — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the waiting settings-config entry joins the two config GETs, and the unmerged Team stats entry joins /api/report?days=1 into the stats tiles, but the Settings view's two read-only text cards have no such join; the two cards are each pinned in isolation and no test joins them: test/gui-endpoints.test.ts pins the served shapes — "GET /api/brief serves the brief file and prompt; a repo without a prompt block is a 404" documenting the { file: "README.md", prompt, chars, maxChars } read form and "GET /api/principles serves the file whole, over any cap, and 404s without the file" documenting the { file: "PRINCIPLES.md", text, chars, maxChars } form — while test/gui-client-settings.test.ts pins fetchBrief/fetchPrinciples against hand-built literals ({ file: "README.md", prompt: "a <b> & c", chars: 21, maxChars: 4096 } and { file: "PRINCIPLES.md", text: "a <b> & c", chars: 9, maxChars: 4000 }), so renaming `text` in handlePrinciples's sendJson and updating the endpoint pin the way a one-sided change would leaves the Principles card painting an undefined usage line and an undefined pre with both suites green; a PLANS-DONE grep for "settings-text-payload" and for payload-to-render entries feeding a brief or principles document finds none, and a grep of test/ finds handleBrief/handlePrinciples named in no file outside test/gui-endpoints.test.ts; the cards half's other groups stay separate future candidates — the Health card's doctor report (runDoctor's full report), the Disabled-roles card (previewRetire's git state and the armed retire confirm), the Salvaged and issues cards (filter and open state, their show endpoints) — each with setup this entry leaves out; independent of the waiting settings-config entry, whose branch creates test/gui-client-settings-payload.test.ts, of the unmerged Team stats entry, whose branch creates test/gui-client-team-stats-payload.test.ts, and of the in-flight issues/salvage reads — this entry creates test/gui-client-settings-text-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main a59c9859 — handleBrief's readBrief→sendJson { file, prompt, chars: prompt.length, maxChars: BRIEF_TEXT_MAX_CHARS } and handlePrinciples's readRegularTextOrNull→sendJson { file, text (trimmed), chars: text.length, maxChars: PRINCIPLES_MAX_CHARS } with their 404 arms (src/gui/gui-admin-endpoints.ts, routed as GET /api/brief and GET /api/principles in src/gui/gui-routes.ts), readBrief's marker scan and BRIEF_TEXT_MAX_CHARS = 4096 (src/brief/brief.ts), PRINCIPLES_MAX_CHARS = 4000 (src/prompt/principles.ts), fetchBrief's brief-form paint and its $("brief-usage")/$("brief-text") input-listener tail and fetchPrinciples's read-only pre/usage paint (src/ui/gui/gui-client-settings-cards.ts's settings-cards region), the settingsScope chain ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with its name list and the per-card els pattern (test/gui-client-settings.test.ts), clientScope/clientRegion (test/helpers/gui-client-scope.ts), captureJson (test/fakes/fake-res.ts), initializedRepo's "A test project." brief seed (test/fixtures/repo-fixtures.ts), and the serve-then-paint pattern whose assertions read the served document's own values (test/gui-client-failures-payload.test.ts))

**Goal.** The dashboard's Settings view Brief card (GET /api/brief) and Principles card
(GET /api/principles) are the payload-to-render family's remaining unserved text surface: each
is pinned in isolation — the endpoint test pins the served shape, the render test pins the fetch
path against hand-built literals — and no test feeds a served document into the render path, so
a one-sided shape change degrades the painted cards with both suites green. The seam entry gives
the join its drift check.

**Approach.**
- New test test/gui-client-settings-text-payload.test.ts (the family's view-and-surface payload
  naming; the config surface's entry takes test/gui-client-settings-payload.test.ts, this takes
  the two text cards).
- Seed: repo = await initializedRepo() — its README.md carries the "A test project." brief block,
  so handleBrief serves the fixture's own prompt; fs.writeFileSync(path.join(repo,
  "PRINCIPLES.md"), "# Principles\n\n- Keep it small. <b> & bold\n") — the trimmed text is the
  distinctive, markup-flavored text the served document must carry esc'd. No commit: handlePrinciples
  reads the file straight (readRegularTextOrNull), not through git.
- Serve: captureJson((res) => handleBrief(res, repo)) and captureJson((res) =>
  handlePrinciples(res, repo)) — the two documents, at 200, in the shapes the endpoint tests
  document.
- Paint: clientScope over the regions ["panel-build", "err-message", "settings-view",
  "settings-cards", "format"] with the same name list test/gui-client-settings.test.ts's
  settingsScope uses — injecting a getJson that dispatches on path to the two served documents
  and records the paths it was asked for, the same errorPanel stand-in, and a $ stub keyed by id
  over settings-view/briefcard/brief-text/brief-usage/principlescard (the file's card render
  tests' els pattern) so each card's painted innerHTML is readable after the fetch runs.
- Assert — the Brief card: after fetchBrief(), the briefcard HTML carries the served file name in
  its settings-key span, the seeded prompt "A test project." inside the id='brief-text' textarea
  (esc'd), and the usage line at the served chars and maxChars (the seed string's own length 15
  and the documented 4096 cap the endpoint pin names); firing the textarea's recorded input
  listener after setting its value rewrites the usage line from the textarea's own length over
  the served maxChars. Assert — the Principles card: after fetchPrinciples(), the principlescard
  HTML carries the served file name, the usage line at the served chars and maxChars (the seeded
  text's own trimmed length and the documented 4000 cap), the "Only the director and steward edit
  this file." rule line, and the served text inside <pre class='principles-text'> with the seeded
  markup characters esc'd — not raw — and no textarea, button or form. The recorded getJson paths
  are /api/brief and /api/principles. Every painted value traces to the seed's own inputs or the
  served document's own fields; the served documents are the join the cards must follow, and no
  expectation is read back from the renderers.
- Name the plausible bug: a render-side read that misses the served shape — fetchPrinciples
  reading a renamed `text`, or fetchBrief a renamed `prompt` — paints "undefined" where the
  assertions expect the seeded values; a $ stub handing every card the same element would let a
  wrong-card paint pass; the per-id stubs keep the two cards' assertions independent.

**Files touched.** test/gui-client-settings-text-payload.test.ts (new). No src change: the
handlers, the render module and the existing pins are untouched, and the two existing suites stay
green untouched.

**Acceptance criteria.**

- The new test passes: the served GET /api/brief painted through fetchBrief shows the seeded
  "A test project." prompt in its textarea and the usage line at the served chars/maxChars; the
  served GET /api/principles painted through fetchPrinciples shows the seeded text esc'd in its
  pre and the usage line at the served chars/maxChars; the recorded getJson paths are /api/brief
  and /api/principles.
- The drift the entry exists for reddens it: temporarily rename `text` in handlePrinciples's
  sendJson (updating test/gui-endpoints.test.ts's principles pin the same way, the one-sided-change
  shape this entry guards) and see the usage/pre assertions redden on undefined; likewise rename
  `prompt` in handleBrief's sendJson and see the brief textarea assertion redden — both observed
  during the build, then restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the Settings view's Health card the /api/doctor document handleDoctor serves: a new test seeds a temp repo, serves GET /api/doctor through handleDoctor over captureJson — the handler's real form, the default runDoctor, whose served shape the live-server pin keeps honest — parses the served DoctorReport, paints the Health card through the view's real fetch path, fetchDoctor through the settings-view/settings-cards region chain with the getJson stand-in returning the parsed served document for /api/doctor and a per-id $ stub for settings-view and doctorbody, and asserts the painted card carries the served figures at their slots — the served header inside the card's opening paragraph, one settings-row per served check with its level's tone pill (t-green for ok, t-amber for warn, t-red for fail), the served level text, the check name inside strong and the served detail, the served verdict inside the closing paragraph — then toggleDoctorProblems(true) repaints from the cached served report, hiding the served ok rows and appending the hidden-count line at the served ok count — so a one-sided shape change reddens this file instead of silently degrading the Health card (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Health-card surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the waiting settings-config entry joins the two config GETs, the unmerged Team stats entry joins /api/report?days=1 into the stats tiles, and the pending brief/principles entry joins /api/brief and /api/principles into the two read-only text cards, but the Settings view's Health card — the third read-only card — has no such join; the two halves are each pinned in isolation and no test joins them: test/gui-endpoints.test.ts pins the served side — "handleDoctor answers the run's DoctorReport and passes it the root" documenting that the handler sends run's DoctorReport whole and passes the root through, and "the live server routes GET /api/doctor to the doctor report" asserting the served shape's types (header and verdict strings, a checks array of name/level/detail rows with level in ok/warn/fail) — while the card side is pinned against hand-built literals — test/gui-client-settings.test.ts (renderDoctorReport's esc and tone map and hidden-count line, fetchDoctor's paint and its error panel, toggleDoctorProblems' cached repaint) and test/docs-cli-audit-doctor-repairs.test.ts's Audit-row Settings-view test, whose fetchDoctor paint runs over its own `seeded` literal with the served document never passing through handleDoctor — so renaming `checks` in renderDoctorReport's reads and updating the literal pins the way a one-sided change would leaves the Health card painting no rows and an undefined header and verdict with the pinning suites green — and renaming a field runDoctor's report carries while updating the live pin leaves the real served document without the field the card reads, the card painting "undefined" where the served figures belong; a PLANS-DONE grep for a Health-card doctor payload join finds none — the doctor hits are the keys-only family's doctor stanza (the help brace list) and the docs-cli-audit parts pinning docs/cli.md's Audit-row claims about the Health card's repair buttons, none of which feed a served document into the card's paint — the audit test's rig injects its literal at getJson, so no document handleDoctor serves reaches any paint in test/; the entry serves the handler's real form because the injected run is the endpoint pin's own instrument — a synthetic report through it pins the pass-through but not the wire shape the real runDoctor answers, while the real form's served document is what the production card paints, every assertion reading that document's own fields; the live-server pin already runs the real runDoctor over a temp root on every suite run, so the real form is hermetic and this entry seeds a repo the same way; the Health card's remaining interactions stay pinned in isolation and out of scope — the grep box (setDoctorGrep) and the error-panel path are the literal pins in test/gui-client-settings.test.ts, and the card's repair buttons (kill orphans, drop broken pins, retire leftovers, commit backlog, archive backlog, re-sync install) are the docs-cli-audit parts' surface — and the cards half's other groups stay separate future candidates, the Disabled-roles card (partially joined: test/docs-cli-control-actions.test.ts's "the Settings card lists every disabled role with Enable and a two-click Retire" serves handleRetireList's document into renderRetirable but asserts only the buttons, leaving fetchRetirable's fetch path and the row-content spans unpinned) and the Salvaged and issues cards (filter and open state, their show endpoints); independent of the waiting settings-config entry, whose branch creates test/gui-client-settings-payload.test.ts, of the unmerged Team stats entry, whose branch creates test/gui-client-team-stats-payload.test.ts, and of the pending brief/principles entry, whose branch creates test/gui-client-settings-text-payload.test.ts — this entry creates test/gui-client-settings-health-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 30f7502c — handleDoctor's injected-run parameter with its "run exists so tests can skip the host probes" comment and its sendJson(res, 200, await run(root)) (src/gui/gui-admin-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/doctor in src/gui/gui-routes.ts), the DoctorReport interface's header/checks/routing/verdict with its check rows' { name } & CheckOutcome (src/doctor/doctor-checks.ts) and CheckOutcome's { level: "ok" | "warn" | "fail", detail } (src/doctor/doctor-outcome.ts), renderDoctorReport's d.header/d.checks/d.verdict reads, its tone map { ok: "green", warn: "amber", fail: "red" }, its esc of level/name/detail and its plural(hidden, "ok check") hidden line, fetchDoctor's getJson("/api/doctor") → $("doctorbody") paint with its lastDoctor cache, and toggleDoctorProblems' cached repaint (src/ui/gui/gui-client-settings-cards.ts's settings-cards region), plural in the format region (src/ui/gui/gui-client.ts), the settingsScope chain ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with its name list and the per-card els pattern (test/gui-client-settings.test.ts), clientScope/clientRegion (test/helpers/gui-client-scope.ts), captureJson's { captured, data } (test/fakes/fake-res.ts), initializedRepo and tmpdir (test/fixtures/repo-fixtures.ts), the two endpoint pins and the live-server routing pin (test/gui-endpoints.test.ts), the Audit-row Settings-view test's literal pins (test/docs-cli-audit-doctor-repairs.test.ts), and the serve-then-paint pattern whose assertions read the served document's own values (test/gui-client-failures-payload.test.ts))

**Goal.** The dashboard's Settings view Health card (GET /api/doctor) is the payload-to-render
family's remaining unserved read-only card: the endpoint tests pin the served shape, the render
tests pin fetchDoctor/renderDoctorReport/toggleDoctorProblems against hand-built literals, and no
test feeds a served document into the card's fetch path, so a one-sided shape change degrades the
painted card with both suites green. The seam entry gives the join its drift check.

**Approach.**
- New test test/gui-client-settings-health-payload.test.ts (the family's view-and-surface payload
  naming; the config surface's entry takes test/gui-client-settings-payload.test.ts, the text
  cards' takes test/gui-client-settings-text-payload.test.ts, this takes the Health card).
- Seed: repo = await initializedRepo() — a real repo so the handler's default runDoctor answers
  over a repo with init state, the same hermeticity the live-server pin's temp root already
  proves. No event-log or config seeding: the served document is whatever the host answers.
- Serve: captureJson((res) => handleDoctor(res, repo)) — the handler's real form, no injected run:
  the injected run is the endpoint pin's own instrument and a synthetic report through it would pin
  the pass-through but not the wire shape the real runDoctor answers. Parse the served document from
  captureJson's data and shape-sanity it the way the live pin does — header and verdict strings, a
  checks array whose rows carry name/level/detail with level in ok/warn/fail — so a field the real
  report stops carrying reddens this file even when the live pin is updated the same way.
- Paint: clientScope over the regions ["panel-build", "err-message", "settings-view",
  "settings-cards", "format"] with the same name list test/gui-client-settings.test.ts's
  settingsScope uses — injecting a getJson that dispatches on path, returning the parsed served
  document for "/api/doctor" and recording the paths it was asked for, the same errorPanel
  stand-in, and a $ stub keyed by id over settings-view and doctorbody (the file's doctor tests'
  els pattern) so the card's painted innerHTML is readable after the fetch runs.
- Assert — after fetchDoctor(): doctorbody carries the served header inside its opening <p>, one
  settings-row per served check with the level's tone pill class (ok rows t-green, warn t-amber,
  fail t-red), the served level text, the check name inside <strong> and the served detail, and the
  served verdict inside the closing <p>; every painted value is the served document's own field,
  read back from the parsed document — never a second literal and never a value computed by the
  renderer. Then toggleDoctorProblems(true) repaints from the cached served report: every served ok
  row is gone, the served warn and fail rows stay, and — when the served report carries at least one
  ok check, the normal case the node-version and git-binary checks answer on every host — the
  hidden-count line names the served ok count (assert the body carries "<okCount> ok check",
  matching the format region's plural in both the singular and plural forms) while the served ok
  check's name no longer appears. The recorded getJson path is /api/doctor.
- Name the plausible bug: a render-side read that misses the served shape — renderDoctorReport
  reading a renamed `checks`, `header` or `verdict` — paints "undefined" or no rows where the
  assertions expect the served values; a server-side rename the live pin follows leaves the served
  document without the field the card reads, which the shape-sanity arm catches; toggleDoctorProblems
  repainting from anything but the cached served document (a fresh fetch or an empty literal) loses
  the served rows or the served hidden count; the per-id $ stubs keep the card's paint readable
  alone.

**Files touched.** test/gui-client-settings-health-payload.test.ts (new). No src change: the
handler, the render module and the existing pins are untouched, and the existing suites stay green
untouched.

**Acceptance criteria.**

- The new test passes: the served GET /api/doctor document painted through fetchDoctor shows the
  served header, one row per served check at its level's tone pill with the served level text, name
  and detail, and the served verdict; toggleDoctorProblems(true) hides the served ok rows, keeps the
  served warn and fail rows and appends the hidden-count line at the served ok count; the recorded
  getJson path is /api/doctor.
- The drift the entry exists for reddens it: temporarily rename `checks` in renderDoctorReport's
  reads (the one-sided-change shape this entry guards — the endpoint and live pins untouched, since
  the served shape did not change) and see the row assertions redden on the served check names
  vanishing; likewise rename `header` and see the opening-paragraph assertion redden on "undefined"
  — both observed during the build, then restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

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
