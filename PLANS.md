# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Tracked lessons, part 1/2: LESSONS.md gains one section per role beside the all-roles lessons, and a run's `<team-lessons>` block carries the all-roles lessons plus its own role's section, provenance tags removed (planned 2026-12-16 by the operator at the user's direction; design in plans/tracked-lessons.md "The decision" and "Shared design"; touches src/roles/role-notes-write.ts src/run/run-prompt.ts src/prompt/prompt.ts docs/how-it-works.md docs/invariants.md test/role-lessons.test.ts test/run-prompt.test.ts test/protected-edits.test.ts)

**Goal.** LESSONS.md can hold a lesson that only one role needs, so every lesson that lasts can
live in git and pass review. Today a role's lessons exist only in gitignored state: 124 of 193
are older than 3 days, unreviewed, without history, and lost with `.tumwater/`.

**Approach.**
- Extend the LESSONS.md parser and `validateLessonsFile` (src/roles/role-notes-write.ts) to the
  sectioned format in the design: lessons before the first `## ` heading are the all-roles
  lessons; `## <base role id>` opens a section; each heading appears at most once; a blank line
  may precede a heading and nowhere else; one next-id marker for the file, ids unique file-wide
  and increasing within a section. The role store's own parser stays as it is: headings and tags
  are LESSONS.md-only.
- Apply the caps per section, the all-roles lessons included: 12 lessons, 300 bytes per lesson,
  2 KB rendered. Each refusal names the section (`LESSONS.md's feature section holds 13 lessons
  …`). The gate (src/review/protected-edits.ts) already calls `validateLessonsFile`, so it needs
  no change of its own.
- Parse the optional provenance tag ` [from <store> L<n>, …]` at a lesson's end. It does not
  count toward the 300-byte cap or the rendered section's 2 KB. Export the parsed tags for part
  2's digest.
- `readTeamLessons` (src/run/run-prompt.ts) renders the all-roles lessons, then the run's
  base-role section (`baseRoleOf`) under a `For the <base> role:` line, with tags removed; the
  director gets the all-roles lessons and `## director`. Truncate per section with the existing
  visible marker. Omit the block when both halves are empty.
- Reword `teamLessonsBlock`'s lead (src/prompt/prompt.ts): LESSONS.md holds the team's settled
  lessons, the steward promotes them from each role's own store, and no other role edits it.
- Update docs/how-it-works.md's LESSONS.md paragraph and INV-G7's guarantee in
  docs/invariants.md for sections and per-section caps.

**Acceptance criteria.**
- A file with no headings parses as today: every lesson is an all-roles lesson.
- role-lessons tests: a sectioned file round-trips; a duplicate heading, a repeated id across
  sections, a blank line inside a section, and a 13-lesson section are each refused with the
  section named; a 290-byte lesson with a 40-byte tag passes the per-lesson cap.
- run-prompt tests: a `feature-2` run's block carries the all-roles lessons and `## feature`,
  never `## plan`, and no `[from` text; a director run carries `## director`; a file whose only
  section is `## plan` gives a feature run no block.
- protected-edits: a steward LESSONS.md edit with an over-cap section is refused naming the
  section.

### Tracked lessons, part 2/2: the steward promotes every lasting lesson into LESSONS.md with a provenance tag, and retires a store copy only once its promotion is on main (planned 2026-12-16 by the operator at the user's direction; design in plans/tracked-lessons.md "The decision" and "Shared design"; requires Tracked lessons part 1/2 landed; touches src/run/run-prompt.ts src/roles/role-catalog.ts docs/how-it-works.md test/run-prompt.test.ts test/prompt-steward.test.ts)

**Goal.** Every lesson that outlasts the 3-day guard reaches git through a reviewed steward
change. No lesson is lost when that change is rejected. Today the steward retires a store copy in
the same run that writes its shared home, so a rejected LESSONS.md change loses the lesson from
both places.

**Approach.**
- The steward's lessons digest (`lessonsDigestLine`, src/run/run-prompt.ts) gains two counts:
  waiting (store lessons dated more than 3 days ago that no LESSONS.md tag names) and promoted
  (store lessons a LESSONS.md tag names, to retire now). Read the tags from the repo root's
  LESSONS.md through part 1's parser. A missing or malformed file reads zero tags and never
  fails the run.
- Rewrite the steward's grooming move in src/roles/role-catalog.ts:
  - A lesson two or more stores hold goes to the cheapest home in the shipped order.
  - A lesson only one store holds, past the guard and still true, goes to its role's
    LESSONS.md section. An episodic or untrue lesson is retired instead.
  - Every promotion ends with the `[from <store> L<n>, …]` tag.
  - Never retire a store copy in the run that promotes it. Retire only copies a tag on main
    names. Keep a copy whose home is a PLANS.md or BUGS.md fix until that entry is done.
  - Groom a full section the way a full store is groomed.
  - A run that only retires copies still ends with the nothing-to-do sentinel. A run that
    promotes leaves a LESSONS.md diff and merges like any steward change.
- Update docs/how-it-works.md's grooming paragraph to match.

**Acceptance criteria.**
- run-prompt test: two planted stores, one holding a 5-day-old lesson that LESSONS.md tags and
  one holding an untagged 5-day-old lesson and a 1-day-old lesson, give a digest line with
  `1 waiting` and `1 promoted`.
- prompt-steward test: the `find` text names the one-store rule, the tag, and the
  retire-only-after-merge rule, and no longer tells the steward to retire copies in the
  promoting run.
- How we'll know (plans/tracked-lessons.md): a week after merge, store lessons older than
  7 days are near zero and LESSONS.md's history shows promotions.

### Feed the History view's run drill-down card the /api/run document handleRun serves: a new test seeds a temp repo — initProject's own HEAD commit on main pinned by a merge_queued event of a feature run that ends changed, a newer paired run ending error (the problems class), a run that pinned no commit, and a pi log line inside the changed run's span — serves the numbered document, its ?patch=1 and ?transcript=1 documents, and the role-less ?last=1&result=problems document through handleRun over captureJson, paints the row drill-down through the view's real fetch path — fetchHistory loading the served /api/history rows, then toggleHistDetail into fetchHistDetail through the history-detail + history region chain with the getJson stand-in dispatching on the full query to the served documents and a per-element $ stub — and asserts the painted card carries the served document's own values — the served text's first line inside the card's head div, the served text's remaining lines inside the trail pre, the served stat inside the hist-detail-stat pre, the Show patch button at the served hasCommit and the Revert button at the served revertSha — then toggleHistPatch fetches runApiUrl's "&patch=1" query and paints the served patch text inside the hist-detail-patch pre, toggleHistTranscript fetches "&transcript=1" and paints the served transcript text inside the hist-detail-transcript pre, and openHistNewest fetches exactly /api/run?last=1&result=problems and paints the pinned card at the served role#run under its "Newest failure of any role" head — and the no-commit run's card carries the served "(no commit: this run sent nothing to merge)" stat and no patch or Revert button — so a one-sided shape change reddens this file instead of silently degrading the run drill-down (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's run-drilldown surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage) and Team stats (/api/report?days=1) entries joined the Settings cards and tiles, the landed History entry joined /api/history's list document into the History table and its Summary/By model folds, and the two waiting entries join /api/retire and /api/issues — but the History view's drill-down card fetch path has no such join; the pins each cover a different half and no test joins them: test/gui-endpoints.test.ts pins the served side structurally — "handleRun serves one run's collector payload plus its pre-rendered text", "handleRun ?last serves the newest run, narrowed by result and model", "handleRun ?last with no role serves the newest run of any role", "handleRun's stat names a pinned commit that is not in the repository" and "handleRun's error cases: role and run 400s, a missed run 404" — while test/run-detail.test.ts pins the collector and renderer the document is built from (readRunDetail/renderRunDetail, the CLI's --stat/--patch/--transcript payloads), and the card side is pinned against hand-built literals in test/gui-client-history.test.ts: its drill-down toggle/cache test, "a failed detail fetch renders the server's message in the card, not a stuck loading state", "the fetched run detail keeps the server's stat, and an older server's missing stat is not an error", "a malformed run-detail payload errors naming the endpoint, the run, and the likely cause", the Show patch/Show transcript/Show prompts toggle tests, "the drill-down's revert button previews, then reverts, through /api/revert" and the three Newest failure tests run over literals whose getJson returns a hardcoded document — so renaming the "/api/run?role=" path string in fetchHistDetail's getJson call or the query shape runApiUrl builds leaves the stand-in miss the ask and the card never paints the served trail, renaming `text` in runPayload's return and updating the endpoint pin the way a one-sided change would leaves the card painting its "answered … without a text field" error div over every run, dropping `stat` leaves the stat pre gone, dropping `hasCommit` or `revertSha` leaves the Show patch or Revert button gone, and renaming `patch` or `transcript` leaves fetchRunField throwing "answered … without a patch field" / "… without a transcript field" on the Show buttons, with every suite green; a PLANS-DONE grep for "api/run" finds only handleRun's split entries, the Newest-failure feature build, the stat-field add, the reverted-culprit and landing-latency field adds and the docs-parity rows — none feeding a served /api/run document into the card's paint; the card's remaining interactions stay pinned in isolation and out of scope — the prompts toggle and transcript grep (toggleHistTranscriptPrompts/searchHistTranscript), the revert POST flow (histRevertStep), the loading/error/404 states and the served side's own structure are the literal pins' and gui-endpoints.test.ts's surfaces; the entry seeds the repo the way test/run-detail.test.ts's "run --stat appends the pinned commit's per-file summary" test does — makeRepo over gitInit -b main with a test identity, initProject establishing the repo's own commit (README.md in its tree), the commit's sha read from git rev-parse HEAD and pinned into the run's merge_queued event — so the served stat and patch are the real git show answers over the fixture's own commit, resolveRevertTarget's answer for it is its full sha (the primary checkout sits on main, targetBranch's fallback is the checked-out branch, and the commit is main's HEAD, hence merged), and the served transcript is readRunTranscript's answer over a pi log seeded with writeLogLines at piLogPath(root, "feature") from test/fixtures/pi-events.ts's agentStart/userLine/assistantBlocks at timestamps inside the run's [startTs, endTs] span; independent of the in-flight Tracked lessons series, of the waiting retire-card entry, whose branch creates test/gui-client-settings-retire-payload.test.ts, and of the waiting issues-card entry, whose branch creates test/gui-client-settings-issues-payload.test.ts — this entry creates test/gui-client-history-run-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 36e87e63 — handleRun's runSelector/numberedRunSelector/lastRunSelector with its 400s (result/model need last, last rivals run) and runPayload's { ...detail, text: renderRunDetail(detail), stat: await runDetailStat, revertSha: resolveRevertTarget's full or null, hasCommit: runCommitSha(detail) !== null, flag-gated patch/transcript } (src/gui/gui-history-endpoints.ts, re-exported from src/gui/gui-endpoints.ts, routed as GET /api/run in src/gui/gui-routes.ts), RunDetail's fields and runCommitSha's first merge_queued/merge_done commit and runMergedSha's mergedSha-first rule (src/history/run-detail-data.ts), runCommitShow's "(no commit: this run sent nothing to merge)" and "(commit … is not in this repository)" texts with runDetailStat/runDetailPatch/runTranscriptLines (src/history/run-detail-render.ts), newestRunRow's class narrowing and historyClass's error-to-problems fallback (src/history/run-detail.ts, src/history/history-data.ts), resolveRevertTarget's on-base-branch/resolves/merged gates and targetBranch's configured ?? checkedOut ?? "main" (src/operator/operator-revert.ts, src/git/git.ts), readRunTranscript's in-window segments through formatTranscript (src/ui/transcript-run.ts), the history-detail region's histDetailKey/histDetailOk (text, typeof-guarded stat and revertSha, hasCommit === true)/openHistNewest (its text-and-role guard, the served role#run cache key)/closeHistNewest/histNewestHtml/histDetailCardHtml (head = the text's first line, trail pre, stat pre, the hasCommit-gated histPatchHtml, the always-present transcript scaffold, the revertSha-gated histRevertHtml)/toggleHistDetail/fetchHistDetail/runApiUrl/fetchRunField/toggleHistDetailField/toggleHistPatch/toggleHistTranscript (src/ui/gui/gui-client-history-detail.ts), the historyViewScope rig — ESC_LINE plus clientRegion(format/labels/view-model/err-message/panel-build/history-detail) plus GUI_CLIENT_HISTORY_JS in one Function scope over the key list recall/store/$/icon/lastStatus/markActive/errorPanel/getJson, painting els["histbody"].innerHTML (test/gui-client-history-payload.test.ts), captureJson's { captured, data } (test/fakes/fake-res.ts), clientRegion (test/helpers/gui-client-scope.ts), makeRepo/gitInit/initProject/writeEvents/writeLogLines and the pi-events helpers (test/fixtures/repo-fixtures.ts, src/init/init.ts, test/fixtures/log-fixtures.ts, test/fixtures/pi-events.ts), piLogPath (src/paths.ts), the handleRun served pins (test/gui-endpoints.test.ts) and the literal card pins (test/gui-client-history.test.ts))

**Goal.** The dashboard's History view run drill-down card (GET /api/run) shows one run's
collector — the served text (renderRunDetail's pre-rendered trail), its stat, its patch and
transcript add-ons, its revert control — painted by the browser's own fetch path. The served shape
is pinned structurally (test/gui-endpoints.test.ts), the collector and renderer are pinned on the
CLI side (test/run-detail.test.ts), and the card's behavior is pinned against hand-built literals
(test/gui-client-history.test.ts), but no test joins a served /api/run document into the card's
paint — a field or query rename on either side leaves every suite green while the live card
silently degrades. This entry is the drill-down's seam pin, sibling to
test/gui-client-history-payload.test.ts, which joins /api/history's list document.

**Approach.**
- New test test/gui-client-history-run-payload.test.ts (the family's view-and-surface payload-to-render join; creates the file, edits none).
- Seed: repo = makeRepo(); await initProject(repo, "run payload"); the repo's own commit sha from `git rev-parse HEAD` (the precedent test/run-detail.test.ts's --stat test). writeEvents with: a feature run pair (run_start/run_end, result "changed", tokens, costUsd, summary) plus a merge_queued event inside the run carrying commit: sha; a newer paired bugfix run ending result "error" (historyClass's problems class, the Newest failure document); a third paired run that pinned no commit (result "no_change", no merge event). writeLogLines(piLogPath(repo, "feature"), …) seeds the pi log with agentStart/userLine/assistantBlocks lines at timestamps inside the changed run's [startTs, endTs] span, so readRunTranscript keeps them.
- Serve: captureJson((res) => handleRun(new URLSearchParams(query), res, root)) for each ask — "?role=feature&run=N", the same with "&patch=1" and "&transcript=1", "?last=1&result=problems", and handleHistory's "?n=50" for the rows — asserting 200 and reading each served document's own fields (the text's head/trail split, stat, hasCommit, revertSha, patch, transcript, the last document's role and run).
- Paint rig: the historyViewScope shape of test/gui-client-history-payload.test.ts — ESC_LINE plus clientRegion(format, labels, view-model, err-message, panel-build, history-detail) plus GUI_CLIENT_HISTORY_JS in one Function scope over the key list (recall, store, $, icon, lastStatus, markActive, errorPanel, getJson), with the getJson stand-in dispatching on the full query string to the served documents and recording the asks, the $ stub per element, and renderHistory painting els["histbody"].innerHTML.
- Assertions: fetchHistory loads the served rows; toggleHistDetail(role, run) paints the card with the served text's first line in the head div, the served text's remaining lines in the trail pre, the served stat in the hist-detail-stat pre, the Show patch button (served hasCommit true) and the Revert button (served revertSha the fixture's full commit sha); toggleHistPatch fetches runApiUrl's "&patch=1" ask and paints the served patch text in the hist-detail-patch pre; toggleHistTranscript fetches "&transcript=1" and paints the served transcript text (the seeded pi log's rendering) in the hist-detail-transcript pre; openHistNewest's sole ask is "/api/run?last=1&result=problems" and the pinned card carries the "Newest failure of any role" head and the served last document's own text under histDetails' served role#run key; the no-commit run's card carries the served "(no commit: this run sent nothing to merge)" stat and no patch or Revert button.
- Drift check during the build: temporarily rename `text` in runPayload's return (and the endpoint pin's read) and see the card paint the "without a text field" error div instead of the trail; rename the "/api/run?role=" path string in fetchHistDetail's getJson call and see the stand-in miss the ask; rename `hasCommit` and see the Show patch button vanish — each observed then restored, recorded in the run's claims.

**Files touched.** test/gui-client-history-run-payload.test.ts (the new join) and this PLANS.md entry. No src change, so no docs/invariants.md guarantee moves.

**Acceptance criteria.**

- The new test passes: given the seeded repo, the served GET /api/run documents painted through
  the view's real fetch path show the drill-down card with the served text's first line as its
  head, the served text's remaining lines in the trail, the served stat in the stat pre, the Show
  patch and Revert buttons at the served hasCommit and revertSha; the patch and transcript toggles
  paint the served patch and transcript text at runApiUrl's "&patch=1" and "&transcript=1" asks;
  openHistNewest asks exactly "/api/run?last=1&result=problems" and paints the pinned card at the
  served role#run under its "Newest failure of any role" head; the no-commit run's card carries the
  served "(no commit: this run sent nothing to merge)" stat and neither button.
- The drift the entry exists for reddens it: the `text`, path-string and `hasCommit` renames above
  redden this file while the served-side and literal pins stay as they are — both observed during
  the build, then restored, recorded in the run's claims.
- tsc clean and the project's declared check passes; the change's diff is the one new test file
  plus this PLANS.md entry.

### Feed the role drawer's Live transcript and the queued-prompt viewer the served /api/transcript and /api/prompt-show documents: a new test seeds a temp repo — a pi log at piLogPath(root, "feature") carrying an agent start, a user line and an assistant reply with a tool call whose text carries the grep word — and a clean role's queue file at roleInboxDir(root, "clean") — serves the bare ?role=feature&n=200 document, its &prompt=1 and &grep= forms and a no-log role's empty document through handleTranscript over captureJson, plus the seeded file's document and the shared gone document through handlePromptShow, paints the role drawer's transcript through the real fetch path — openRole into refreshTranscript over the drawerScope rig chain with the getJson stand-in dispatching on the full query to the served documents and a per-element $ stub — and asserts the painted transcript pre carries the served document's own lines — the served "── " separator line inside its l-sep span, the served "→ " tool line inside its l-tool span, the served assistant line escaped and plain — then toggleTranscriptPrompts fetches the "&prompt=1" query and paints the served prompt-carrying lines, setTranscriptGrep fetches the "&grep=" query and paints the served narrowed lines, and the no-log document paints the section's "No transcript yet — it fills in once this role's next run starts." sentence — then openPrompt fetches exactly /api/prompt-show?role=clean&file=c.md and paints the served role#position in the drawerhead and the served text inside the entrybody pre — and the served gone document paints the viewer's "No longer in the inbox" state with no position head — so a one-sided shape change reddens this file instead of silently degrading the drawer's two text viewers (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's drawer-text surface: the six landed seam entries — statusPayload (test/gui-client-payload.test.ts), /api/report (Usage), /api/failures (Failures), /api/history (History), /api/diff (Pending) and /api/diff?role (drawer's Pending change section, test/gui-client-drawer-payload.test.ts) — each joined a served document into its view's render regions, the landed settings-config, brief/principles, Health (/api/doctor), Salvaged (/api/salvage), Team stats (/api/report?days=1), Disabled-roles (/api/retire) and issues (/api/issues) entries joined the Settings cards and tiles, the landed History entry joined /api/history's list document into the History table, and the run drill-down entry (merged to ## Planned, build pending) joins /api/run's documents into the drill-down card — but the drawer's two text viewers have no such join; the pins each cover a different half and no test joins them: the served side is pinned in test/gui.test.ts's "gui /api/transcript serves rendered lines and validates role/n" (a live server over a seeded pi log, the rendered-line shapes, prompt=1 and grep=) and test/gui-endpoints.test.ts's "handlePromptShow serves a queue file's full text, with marker stripped and image lines kept, and gone/400 guards" (the { ok, prompt } row and the gone body), while the client side is pinned against hand-built literals in test/gui-client-drawer.test.ts — "the role drawer paints a working role's actions, metrics, runs, and transcript with the real formatters", "transcriptHtml classifies run separators, tool calls, thinking, and warnings, escaping each line", "the prompt drawer paints the full message read-only, and drops stale answers" and "the prompt drawer shows the no-longer-in-the-inbox empty state" — so renaming `lines` in handleTranscript's sendJson and updating the endpoint pin the way a one-sided change would leaves the drawer painting its empty sentence over every log, renaming the path string or the query shape refreshTranscript's getJson builds leaves the stand-in miss the ask and the pre never paints, renaming `prompt` in handlePromptShow's sendJson leaves the viewer painting "No longer in the inbox" over every queued prompt, and dropping `position` or `text` from the served row leaves the head without its "#n" or the pre empty, with every suite green; a PLANS-DONE grep for "api/transcript" finds the transcript-search feature builds ("Transcript search in the dashboard" parts 1/2 and 2/2), the logs --transcript entries and the handleTranscript split entries, and a grep for "prompt-show" finds the handlePromptShow split and the prompt drawer's build entries — none feeding a served /api/transcript or /api/prompt-show document into a render region; the drawer's remaining unjoined fetch surfaces stay pinned in isolation and out of scope — the notes panel and the Configuration section read the same /api/role payload (drawerRoleSection's notes/lessons/noteSavedAt/noteBytes/nextPrompt/deferredInbox reads and drawerConfigHtml's rows, src/ui/gui/gui-client-drawer-config.ts) and the Recent runs list reads /api/history?n=8&role's rows (drawerRuns), each a separate future candidate — as do the transcript's stale-answer guard, the atBottom scroll-pin arithmetic and the error paths, the literal pins' surfaces; independent of the in-flight Tracked lessons series and of the waiting run drill-down entry, whose feature build creates test/gui-client-history-run-payload.test.ts — this entry creates test/gui-client-drawer-text-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main ca8a19b39 — handleTranscript's requireRole/intQuery(n, default 50)/lowercased grep/`prompt` presence flag and its sendJson { lines: readTranscript(root, role, n, { includePrompts, grep }) } (src/gui/gui-history-endpoints.ts, routed as GET /api/transcript in src/gui/gui-routes.ts), readTranscript's no-log [] answer and rendered lines (src/ui/transcript.ts), handlePromptShow's queuedPromptTarget + queuedListRows file match and its sendJson { ok: true, prompt: row } with okGone's { ok: true, status: "gone" } (src/gui/gui-admin-endpoints.ts, src/gui/gui-http-body.ts, src/inbox/inbox.ts's QueuedListRow { role, position, chars, file, text, queuedAtMs, notBeforeMs }), openRole's unconditional loadRoleRuns/loadDrawerChange/loadDrawerRole/refreshTranscript loads, refreshTranscript's "?role=…&n=200" + "&prompt=1" + "&grep=" build, transcriptHtml's classification (── l-sep, → l-tool, · l-think, ⚠ l-warn, else escaped plain), its empty and grep-no-match sentences, toggleTranscriptPrompts/setTranscriptGrep, refreshPrompt's stale-key guard and its head/body/gone paints, and the loadDrawerSection contract (src/ui/gui/gui-client-drawer.ts), the drawerScope/openDrawer/drawerEnv rig whose getJson stand-in dispatches on the exact URL and whose defaults answer /api/transcript with { lines: [] } and /api/history with { rows: [] } (test/gui-client-drawer-payload.test.ts), captureJson (test/fakes/fake-res.ts), ESC_LINE/clientRegion/iconStub (test/helpers/gui-client-scope.ts), makeRepo/initProject/writeLogLines/piLogPath and the pi-events log helpers (test/fixtures/repo-fixtures.ts, src/init/init.ts, test/fixtures/log-fixtures.ts, src/paths.ts, test/fixtures/pi-events.ts), the seedPromptFile inbox-file pattern (test/gui-endpoints.test.ts), and the served-side pins (test/gui.test.ts, test/gui-endpoints.test.ts) beside the literal card pins (test/gui-client-drawer.test.ts))

**Goal.** The drawer's two read-only text viewers — the role drawer's Live transcript and the
queued-prompt viewer — each have their halves pinned apart: the served documents by live-server
and endpoint pins, the client by hand-built literals. No test joins a served document into
either viewer's paint, so a field renamed on one side reddens nothing while the live drawer
degrades silently.

**Approach.**
- New test file test/gui-client-drawer-text-payload.test.ts, test-only; no src or existing test
  file edited.
- Seed: makeRepo over initProject; writeLogLines at piLogPath(root, "feature") with the pi-events
  helpers' agent-start, user and assistant-with-tool-call lines — the assistant text carries the
  grep word — the seed shape of test/gui.test.ts's /api/transcript pin; a queue file at
  roleInboxDir(root, "clean") in seedPromptFile's pattern of test/gui-endpoints.test.ts.
- Serve: handleTranscript over the bare, &prompt=1 and &grep= queries the client builds, plus a
  no-log role's empty document; handlePromptShow over the seeded file and over a missing file for
  the gone document; captureJson hands back each parsed document.
- Paint: mirror test/gui-client-drawer-payload.test.ts's drawerScope/drawerEnv rig (ESC_LINE plus
  the format/labels/view-model/pending-table regions and the three drawer blobs in one Function
  scope), the getJson stand-in dispatching on the full URL to the served documents and jsonCalls
  recording every ask; openRole("feature") into refreshTranscript, toggleTranscriptPrompts and
  setTranscriptGrep; openPrompt("clean", "c.md") into refreshPrompt.
- Every assertion reads a value the served document carries, never a literal copied from the
  fixture.

**Acceptance criteria.**
- After openRole settles, the drawer fetched exactly "/api/transcript?role=feature&n=200" and the
  transcript panel carries the served document's own lines: the served "── " line inside its
  l-sep span, the served "→ " line inside its l-tool span, the served assistant line escaped and
  plain, each asserted against the served document's own line array.
- toggleTranscriptPrompts fetches exactly the "&prompt=1" form and repaints with the served
  prompt-carrying lines; setTranscriptGrep fetches exactly the "&grep=thing" form and repaints
  with the served narrowed lines; the no-log document paints "No transcript yet — it fills in
  once this role's next run starts.", and the grep-no-match served empty document paints the
  section's "No transcript entries match" sentence naming the search text.
- openPrompt fetched exactly "/api/prompt-show?role=clean&file=c.md"; the drawerhead carries the
  served role and its served "#1" position, and the entrybody pre carries the served prompt text
  escaped as served.
- The served gone document paints the viewer's gone state — "No longer in the inbox" and the
  role's "already took it" line — with no position in the head.
- The drift the entry exists for reddens it: the `lines` rename above, with the endpoint pin
  updated the way a one-sided change would, and the client-side query-shape rename each redden this
  file while the served-side and literal pins stay as they are — observed during the build, then
  restored, recorded in the run's claims.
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
