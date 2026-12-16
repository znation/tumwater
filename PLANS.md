# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Feed the Settings view's Salvaged patches card the /api/salvage document handleSalvageList serves: a new test seeds a temp repo's `.tumwater/salvage/` through `seedSalvage` with two distinctly-named patches of distinct bodies, serves GET /api/salvage through handleSalvageList over captureJson — the handler's real form, its live-config retention window read per request — paints the card through the view's real fetch path, fetchSalvage through the settings-view/settings-cards region chain with the getJson stand-in dispatching on path to the served document and a per-card $ stub, and asserts the painted card carries the served rows at their slots — the "Salvaged patches" header row, one settings-row per served patch with its served position and file inside strong and the served document's own size and prune strings inside its saved span, and its View/Apply/Drop buttons carrying the served positions as data-position — then setSalvageFilter with text matching only the first patch re-serves through handleSalvageList at the `?q=` path the stand-in dispatches on and repaints with the "Showing 1 of 2 patches matching this filter." span and the surviving row's whole-list position, and a second repo with no salvage dir serves { patches: [], total: 0 } and paints the card's empty state — so a one-sided shape change reddens this file instead of silently degrading the Salvaged patches card (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Salvaged-card surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the landed settings-config and brief/principles entries join the config GETs and the two read-only text cards, the waiting Health-card entry joins /api/doctor, the pending retire-card entry joins /api/retire, and the merged Team stats entry joins /api/report?days=1 into the stats tiles, but the Salvaged patches card's fetch path has no such join; the three pins each cover a different half and no test joins them: test/gui-salvage.test.ts pins the served side — "GET /api/salvage lists the kept patches oldest first with size, skipping pending and non-patch files" documenting the { patches: [{ position, file, savedAt, bytes, size, prune }], total } form with pending/<role>/ and notes.txt kept out — while the card side is pinned against hand-built literals: test/gui-client-settings.test.ts's "fetchSalvage loads GET /api/salvage and paints the card; a failure renders the error panel" and its renderSalvage/setSalvageFilter/salvageApplyClick/salvageDropClick literal pins run renderSalvage and fetchSalvage over literals whose getJson returns a hardcoded list, and fetchSalvage's request path is pinned only as the literal string "/api/salvage" plus its ?q= encodings — so renaming `patches` or `total` in handleSalvageList's sendJson and updating the endpoint pin the way a one-sided change would leaves the card painting its `d.patches || []` fallback — "no salvaged workspace patches are kept for you" — for every repo with kept patches, with both suites green; a PLANS-DONE grep for "Salvaged" and "salvagecard" finds the salvage-row doc pins (docs-cli-salvage parts 1/2 and 2/2 measure the CLI row and the card's claims against docs/cli.md, never feeding a served document into the card's paint), the card-building and prune-clause feature entries, and none joining a served document; the waiting Health-card entry's parenthetical names "the Salvaged and issues cards (filter and open state, their show endpoints)" as future candidates; the card's remaining interactions stay pinned in isolation and out of scope — the View click's /api/salvage-show read and the two-click Apply/Drop POSTs are the gui-client-settings and docs-cli-salvage-mutate tests' surface, the open-body splice (salvageViewHtml over /api/salvage-show's stat/patch) needs a served show document this entry leaves out, and the error-panel path stays a literal pin; independent of the waiting Health-card entry, whose branch creates test/gui-client-settings-health-payload.test.ts, and of the pending retire-card entry, whose branch creates test/gui-client-settings-retire-payload.test.ts — this entry creates test/gui-client-settings-salvage-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 5f383a53 — handleSalvageList's liveConfig(root).sessionRetentionDays read, collectSalvagePatches walk, grepSalvagePatches filter and sendJson { patches, total: full.length } with per-row position/file/savedAt/bytes/size(formatBytes)/prune(prunePhrase) (src/gui/gui-salvage-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as GET /api/salvage with its searchParams in src/gui/gui-routes.ts), grepSalvagePatches (src/status/status-salvage.ts), renderSalvage's d.patches reads with its position/file strong, its "saved " + fmtAgo + size + prune span, its View/Hide, Apply/Confirm apply and Drop/Confirm drop buttons keyed on "<action>:" + position, its filter's "Showing <kept> of <total> patches matching this filter." span and its "no salvaged workspace patches are kept for you" empty state, and fetchSalvage's buildSettingsView → getJson("/api/salvage" + ?q=) → lastSalvage → $("salvagecard") paint with its stale-open-slot drop, plus setSalvageFilter's repaint-then-refetch (src/ui/gui/gui-client-settings-cards.ts's settings-cards region), fmtAgo (src/ui/gui/gui-client.ts), the settingsScope chain ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with its inject-override rig ($, getJson, errorPanel, confirmSlot) (test/gui-client-settings.test.ts), clientScope/clientRegion (test/helpers/gui-client-scope.ts), captureJson's { captured, data } (test/fakes/fake-res.ts), seedSalvage/seedSalvagePair with their pending/<role>/x.patch and notes.txt exclusions (test/fixtures/salvage-fixtures.ts), the served-side pins (test/gui-salvage.test.ts), and the serve-then-paint pattern whose assertions read the served document's own values (test/gui-client-failures-payload.test.ts, test/gui-client-settings-payload.test.ts))

**Goal.** Join the Settings view's Salvaged patches card to the document handleSalvageList actually serves, the way the landed seam entries joined the Usage/Failures/History/Pending surfaces and the waiting Health/retire entries join their cards, so a one-sided rename of the served shape (`patches`, `total`, a row's `size` or `prune`) or of the card's reads reddens a test instead of silently degrading the card to its empty state.

**Approach.** Create test/gui-client-settings-salvage-payload.test.ts following the serve-then-paint pattern of test/gui-client-failures-payload.test.ts and test/gui-client-settings-payload.test.ts: seed a temp repo (test/fixtures/repo-fixtures.ts) and its `.tumwater/salvage/` with seedSalvage's two named patches carrying distinct bodies (test/fixtures/salvage-fixtures.ts — its pending/<role>/ and notes.txt exclusions come along), serve GET /api/salvage through handleSalvageList over captureJson, then paint through the view's real fetch path: build the settings scope over the ["panel-build", "err-message", "settings-view", "settings-cards", "format"] chain (test/gui-client-settings.test.ts's rig) with a getJson stand-in that dispatches on the request path — "/api/salvage" and its "?q=" forms — to handleSalvageList over the seeded repo, a per-id $ stub, and errorPanel/confirmSlot stand-ins, and call fetchSalvage (and setSalvageFilter for the filtered scenario). Every painted assertion reads the served document's own fields (position, file, size, prune, total) — values derived from the fixture's own seed, never recomputed by calling the code under test.

**Files touched.** New test file only: test/gui-client-settings-salvage-payload.test.ts. No src file changes; no existing test file edits.

**Acceptance criteria.**
- The new file passes under the project's declared check; tsc stays clean; the change's diff is the one new test file plus this PLANS.md entry.
- Unfiltered scenario: the painted card carries the "Salvaged patches" header row, one settings-row per served patch with the served position and file inside its strong, the served document's own size and prune strings inside its saved span (the prune clause phrased from the fixture's ages and the default 7-day window, as test/gui-salvage.test.ts's served pin documents), and View/Apply/Drop buttons whose data-position equals the served positions; the pending patch and notes.txt the fixture seeds appear nowhere.
- Filtered scenario: setSalvageFilter with text matching only the first patch's body re-serves at the "/api/salvage?q=" path the stand-in dispatches on, and the repaint carries the "Showing 1 of 2 patches matching this filter." span with the surviving row at its whole-list position.
- Empty scenario: a repo with no salvage dir serves { patches: [], total: 0 } and the painted card reads "no salvaged workspace patches are kept for you".
- One-sided-change shape (observed during the build and restored, recorded in the run's claims): renaming `patches` in handleSalvageList's sendJson with test/gui-salvage.test.ts's literal updated reddens this file's row assertions, and renaming the card's `total` read reddens its filter span — the endpoint and literal pins stay green either way.

### Feed the Settings view's Disabled-roles card the /api/retire document handleRetireList serves: a new test seeds a temp repo with the improve role disabled — its worktree and branch left as leftovers — beside the default-disabled clean selfcheck role, serves the document through handleRetireList over captureJson, paints it through the view's real fetch path — fetchRetirable through the settings-view/settings-cards region chain with the getJson stand-in dispatching on path to the served document and a per-card $ stub — and asserts the painted card carries the served rows at their slots — the "Disabled roles" header row, improve's row at the served role name with its served phrases inside the "would remove" span, its Enable button and its two-click Retire button, the clean selfcheck row at the served "no leftovers to remove" span with its Enable button and no Retire button — and a second repo with nothing disabled serves { roles: [] } and paints the card's empty state — so a one-sided shape change reddens this file instead of silently degrading the Disabled-roles card (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's Disabled-roles-card surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the pending settings-config and brief/principles entries join the two config GETs and the two read-only text cards, the waiting Health-card entry joins /api/doctor, and the merged Team stats entry joins /api/report?days=1 into the stats tiles, but the Disabled-roles card's fetch path has no such join; the three pins each cover a different half and no test joins them: test/gui-retire.test.ts pins the served side — "GET /api/retire lists every disabled role and omits enabled roles" documenting the { roles: [{ role, wouldRemove, phrases, objections }] } form with the leftover role's wouldRemove worktree+branch and its phrases' "the branch (tumwater/improve)" and the clean fixture role's empty wouldRemove/phrases — while the card side is pinned against hand-built literals: test/gui-client-settings.test.ts's "renderRetirable renders an Enable button for every row, a Retire button only for the leftover row, and esc's ids" runs renderRetirable directly over { role: "a&b", phrases: ["the branch (<x>)"] }-shaped literals, and test/docs-cli-control-actions.test.ts's "the Settings card lists every disabled role with Enable and a two-click Retire" serves handleRetireList's real document but calls scope.renderRetirable(data, () => false) directly — its rig's getJson is a hardcoded `{ roles: [] }` that ignores the path — asserting only the Enable/Retire buttons and the POST routes, with the route itself pinned as source text; fetchRetirable is behaviorally pinned nowhere: a grep of test/ finds it only in the settingsScope type's signature and the boot-JS source-text regex, so renaming the getJson("/api/retire") path string, the $("retirecard") paint target, or the lastRetirable cache in fetchRetirable leaves every suite green while the live card never paints; on the served side, renaming `roles` in handleRetireList's sendJson and updating the endpoint pin the way a one-sided change would leaves the card painting "No role is disabled." for every repo with disabled roles — renderRetirable's `d.roles || []` fallback — with both suites green; a PLANS-DONE grep for "Disabled-roles" and "retirecard" finds only the old plan that built the card's fetch/paint functions, none feeding a served document into the card's paint; the waiting entries each scope this card out as a separate future candidate — the waiting Health-card entry's parenthetical names "the Disabled-roles card (partially joined: test/docs-cli-control-actions.test.ts's … asserts only the buttons, leaving fetchRetirable's fetch path and the row-content spans unpinned)"; the card's remaining interactions stay pinned in isolation and out of scope: the Enable/Retire two-click POSTs are the docs-cli-control-actions and gui-client-settings tests' surface, the objections row's render is the gui-client-settings literal pin's blocked-row arm and seeding a served objection needs a rails-state fixture (a dirty worktree or an ahead-of-main branch — src/operator/operator-retire.ts's objections rails) this entry leaves out, gui-retire's fixtures answering objections: [], and the card's error-panel path stays a literal pin; independent of the pending settings-config and brief/principles entries, whose branches create test/gui-client-settings-payload.test.ts and test/gui-client-settings-text-payload.test.ts, and of the waiting Health-card entry, whose branch creates test/gui-client-settings-health-payload.test.ts — this entry creates test/gui-client-settings-retire-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main b7295ebe — handleRetireList's knownRoleIds filter (non-director, runnerEnabled-false) with its per-role previewRetire wouldRemove/phrases (artifactPhrase)/objections and sendJson { roles } (src/gui/gui-admin-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/retire in src/gui/gui-routes.ts), previewRetire's objections rails (src/operator/operator-retire.ts), renderRetirable's d.roles reads with its hasLeftovers wouldRemove.length gate, its "would remove " + phrases joined ", " and "no leftovers to remove" spans, its objections-plus---force row, its "Disabled roles" header row and its "No role is disabled." empty state, and fetchRetirable's buildSettingsView → getJson("/api/retire") → lastRetirable → $("retirecard") paint (src/ui/gui/gui-client-settings-cards.ts's settings-cards region), the settingsScope chain ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with its name list including fetchRetirable and its inject-override rig ($, getJson, errorPanel, confirmSlot) (test/gui-client-settings.test.ts), captureJson (test/fakes/fake-res.ts), initializedWorktree/writeConfig (test/fixtures/repo-fixtures.ts), disableRole (test/helpers/disable-role.ts), and the serve-then-paint pattern whose assertions read the seed's own values (test/gui-client-failures-payload.test.ts and its siblings))

**Acceptance criteria.**

- The new test passes: given a seeded repo with improve disabled (its served wouldRemove carries
  worktree and branch, its served phrases include "the branch (tumwater/improve)") and selfcheck
  disabled-clean, the served GET /api/retire document painted through fetchRetirable shows the
  "Disabled roles" header row, improve's row with the served role name, its served phrases joined
  by ", " inside the "would remove" span, its Enable button and its Retire button, and selfcheck's
  row with the "no leftovers to remove" span, its Enable button and no Retire button; the
  dispatching stand-in records the requested getJson path /api/retire; given a repo with selfcheck
  and feedback re-enabled, the served document is { roles: [] } and the painted card shows
  "No role is disabled.".
- The drift the entry exists for reddens it: temporarily rename the "/api/retire" path string in
  fetchRetirable's getJson call (the one-sided-change shape this entry guards — the served shape
  and the render pins untouched, since neither the handler nor the card changed) and see the
  dispatching stand-in miss the path so the card never carries the served rows; likewise rename
  `roles` in handleRetireList's sendJson — a mutation that also reddens the endpoint pin, the
  join's point being that this file reddens alongside it — and see both row assertions redden on
  the fallback empty state painting over the served rows — both observed during the build, then
  restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the Settings view's GitHub-issues card the /api/issues and /api/issues-show documents handleIssuesList and handleIssuesShow serve: a new test seeds a temp repo's mirror ledger at githubIssuesPath — open #4 trusted and mirrored, #7 untrusted and not mirrored, one row tumwater closed (#2) — serves both documents through handleIssuesList and handleIssuesShow over captureJson (the handlers' real forms, the ledger-file read alone, no gh and no write), paints the card through the view's real fetch path, fetchIssues through the settings-view/settings-cards region chain with the getJson stand-in dispatching on path and query to the served documents and a per-card $ stub, and asserts the painted card carries the served rows at their slots — the served repo, branch and counts inside the header span, one settings-row per served issue with its served position and number and its served title inside the strong, #7's row at the served "not mirrored" and "untrusted" spans, its View button carrying the served position as data-position — then issueViewClick on the served first row opens that slot with handleIssuesShow's served text verbatim inside it and a second click collapses it without a second show read, and setIssuesFilter with a grep matching only the first served row re-serves through handleIssuesList at the "?q=" path issuesFilterPath encodes and repaints with the "Showing 1 of 3 issues matching this filter." span — the denominator the served openCount plus closedCount plus upstreamClosedCount — and the surviving row's whole-list position, and a second repo with no ledger serves { read: false, empty: true } and paints the card's "the GitHub issues mirror has not been read yet" empty state — so a one-sided shape change reddens this file instead of silently degrading the GitHub-issues card (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's issues-card surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the landed settings-config and brief/principles entries join the config GETs and the two read-only text cards, the waiting Health-card entry joins /api/doctor, the retire-card entry joins /api/retire, the pending Salvaged entry joins /api/salvage, and the merged Team stats entry joins /api/report?days=1 into the stats tiles, but the GitHub-issues card's fetch path has no such join — this is the cards half's last surface; the pins each cover a different half and no test joins them: test/gui-issues.test.ts pins the served side — "GET /api/issues answers the whole mirror with its ledger counts and ascending positions" documenting the positioned issues with the ledger's openCount/closedCount/upstreamClosedCount (INV-DE3), the ?q= and ?state= narrowing, and the show hit { position, number, title, text } and miss { ok: false, message } — while the card side is pinned against the hand-built ISSUES_DOC literal: test/gui-client-settings.test.ts's renderIssues count/row/gate/empty tests and its issueViewClick fetches-once/two-click tests run over literals whose getJson returns a hardcoded document, and fetchIssues's request path is pinned only as the boot-JS source-text regex and the settingsScope signature — so renaming `issues` in handleIssuesList's sendJson and updating the endpoint pin the way a one-sided change would leaves the card painting its `d.issues || []` fallback — "no issues to show" — for every repo with a mirror, and renaming `text` in handleIssuesShow's sendJson leaves the open row's slot painting the served detail's absence, with both suites green; a PLANS-DONE grep for "issues-payload", "settings-issues" and payload joins feeding the issues card finds none — the issues-card hits are the card-building entries (the search-box/state-picker entry and the fixed-span entry) and the keys-only issues stanza (the help brace list), none feeding a served document into the card's paint; the card's remaining interactions stay pinned in isolation and out of scope — the error-panel path, the gh-gated row and its reason span, the state=lost row and the state picker are the served pin's and the literal pins' surfaces, and the open-body renumber guard (issuesSlotOpen's number check against a scan between the two reads) needs a moving-ledger fixture this entry leaves out — the entry seeds the ledger through writeFileDeep at githubIssuesPath exactly the way test/gui-issues.test.ts's seedLedger does, so the served document is the real readGithubIssues answer over the seeded file, every assertion reading that document's own fields; independent of the waiting Health-card entry, whose branch creates test/gui-client-settings-health-payload.test.ts, of the retire-card entry, whose branch creates test/gui-client-settings-retire-payload.test.ts, and of the pending Salvaged-card entry, whose branch creates test/gui-client-settings-salvage-payload.test.ts — this entry creates test/gui-client-settings-issues-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main d38f492a — handleIssuesList's readGithubIssues guard with its noLedgerBody { read: false, empty: true, zero counts, issues: [] }, its issuesHeader/issueRows/grepIssueRows/stateIssueRows filter order and sendJson { ...issuesJson(kept, header), openCount, closedCount, upstreamClosedCount, empty: false } with per-row whole-list position (src/gui/gui-issues-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts, routed as GET /api/issues and GET /api/issues-show with their searchParams in src/gui/gui-routes.ts), handleIssuesShow's intQuery positive-position rule, issueAtPosition's miss { ok: false, message } and hit { position, number, title, text: renderIssueDetail(...) } with mirrorsAtTip, readGithubIssues and githubIssuesPath (src/github/github-issues-state.ts, src/paths.ts), renderIssues's d.issues reads with its position/number strong, its http(s)-only link gate, its mirrored/trusted and issueAgeSpan segments, its issues-view button keyed on data-position, its issuesViewHtml(open.body) splice, its "Showing <kept> of <openCount+closedCount+upstreamClosedCount> issues matching this filter." span, its "the GitHub issues mirror has not been read yet", "no issues match this filter" and "no issues to show" arms, issuesFilterPath's state=/q= encoding, and fetchIssues/paintIssues/setIssuesFilter/issueViewClick/issuesSlotOpen/issuesRowAtPosition over the shared rowViewClick with its "/api/issues-show" + "?position=" read and its makeSlot number guard (src/ui/gui/gui-client-settings-cards.ts's settings-cards region), fmtAgo, plural, detailBodyHtml and clientErrorMessage (src/ui/gui/gui-client.ts), the settingsScope chain ["panel-build", "err-message", "settings-view", "settings-cards", "format"] with its name list including renderIssues/fetchIssues/setIssuesFilter/currentIssuesFilter/issueViewClick/paintIssues and its inject-override rig ($, getJson, errorPanel) (test/gui-client-settings.test.ts), clientScope/clientRegion (test/helpers/gui-client-scope.ts), captureJson's { captured, data } (test/fakes/fake-res.ts), makeRepo and tmpdir (test/fixtures/repo-fixtures.ts), writeFileDeep (test/helpers/write-file-deep.ts), the served-side pins with their seedLedger/seedLostLedger ledger shape (test/gui-issues.test.ts), the ISSUES_DOC literal pins (test/gui-client-settings.test.ts), and the serve-then-paint pattern whose assertions read the served document's own values (test/gui-client-failures-payload.test.ts, test/gui-client-settings-payload.test.ts))

**Goal.** The dashboard's Settings view GitHub-issues card (GET /api/issues, GET
/api/issues-show) is the payload-to-render family's last unserved card: the endpoint tests pin the
served shapes over a seeded ledger, the render tests pin renderIssues/issueViewClick against the
hand-built ISSUES_DOC literal, and no test feeds a served document into the card's fetch path, so
a one-sided shape change degrades the painted card with both suites green. The seam entry gives the
join its drift check.

**Approach.**
- New test test/gui-client-settings-issues-payload.test.ts (the family's view-and-surface payload
  naming; the issues card takes the issues slot beside the config, text, Health, retire and
  salvage payload files).
- Seed: repo = makeRepo() over tmpdir, then writeFileDeep(githubIssuesPath(repo),
  JSON.stringify(ledger)) with the test/gui-issues.test.ts seedLedger shape — repo "znation/proj",
  branch "main", gh "ok", open rows #4 "Fourth" (trusted, mirrored) and #7 "Seventh"
  (untrusted, not mirrored), closedRows #2 "Second" with its closed record — distinctive titles so
  the grep filter matches exactly one row. The served document is the real readGithubIssues
  answer over that file; no gh and no write anywhere.
- Serve: captureJson((res) => handleIssuesList(q, res, root)) and
  captureJson((res) => handleIssuesShow(q, res, root)) — the handlers' real forms, no injected
  read. Parse both served documents from captureJson's data; the assertions read their own fields.
- Paint rig: settingsScope with the getJson stand-in dispatching on path and query — "/api/issues"
  to the parsed list document, any "?q="/"?state=" variant re-served through handleIssuesList with
  those searchParams, "/api/issues-show?position=<n>" to handleIssuesShow's served document — and
  per-card $ stubs for settings-view and issuescard, recording each requested path.
- Assertions: the painted card carries the served header span's repo/branch and counts, one row
  per served issue at its served position/number/title, #7's row at the served "not mirrored" and
  "untrusted" spans, View buttons at the served positions; issueViewClick("1") opens the slot with
  the served show document's text inside (escaped) and a second click collapses it with no second
  show read recorded; setIssuesFilter({ grep: "Fourth" }) re-serves at the encoded "?q=" path and
  repaints with the served kept count over the served counts' sum in the "Showing … issues matching
  this filter." span and the surviving row at its whole-list position; a second repo with no ledger
  serves { read: false, empty: true } and paints "the GitHub issues mirror has not been read yet".
- Drift check during the build: temporarily rename `issues` in handleIssuesList's sendJson and see
  this file redden on the fallback empty state painting over the served rows, and rename `text` in
  handleIssuesShow's sendJson and see the open-slot assertion redden — both mutations also redden
  the endpoint pin, the join's point being that this file reddens alongside it — then restore both
  and record the observation in the run's claims.

**Files touched.** test/gui-client-settings-issues-payload.test.ts (the new join) and this
PLANS.md entry. No src change, no shared fixture edit — the ledger seed is written inline the way
test/gui-issues.test.ts writes its own. No docs/invariants.md edit: the entry adds a test-only pin,
no guarantee moves (INV-DE3's whole-mirror counts and INV-DE6's position rule stay pinned where
they are).

**Acceptance criteria.**

- The new test passes: given the seeded ledger, the served GET /api/issues document painted through
  fetchIssues shows the header span carrying the served repo, branch and counts, one settings-row
  per served issue with its served position and number and served title inside the strong, #7's row
  at the served "not mirrored" and "untrusted" spans, and its View button carrying the served
  position as data-position; issueViewClick on the served first row opens that slot with
  handleIssuesShow's served text verbatim inside it and a second click collapses it with no second
  show read recorded by the stand-in; setIssuesFilter with the grep matching only the first served
  row re-serves through handleIssuesList at the "?q=" path the stand-in dispatches on and repaints
  with the "Showing 1 of 3 issues matching this filter." span and the surviving row's whole-list
  position; a repo with no ledger serves { read: false, empty: true } and paints "the GitHub issues
  mirror has not been read yet".
- The drift the entry exists for reddens it: the two sendJson renames above redden this file while
  the pinning suites stay as they are — both observed during the build, then restored, recorded in
  the run's claims.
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
