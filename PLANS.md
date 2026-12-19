# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin the History card's remembered view state to the write side of the store-and-restore round trip its four unpinned listeners implement — the four view-state listeners of src/ui/gui/gui-client-history.ts's buildHistoryView whose stored value no test asserts (the `$("histrole")` change listener's `histRole = ev.target.value; store("hist-role", histRole)` — the Role picker's chosen value, a listener no test has ever fired; the `$("histgrep")` change listener's `histGrep = ev.target.value.trim(); store("hist-grep", histGrep)` — the Search box's trimmed text, likewise never fired; the `$("histcount")` change listener's two-branch stores — `store("hist-n", String(histCount))` on the count branch and `store("hist-since", histSinceKey)` on both — never fired; and the `$("histsum")` click listener's `store("hist-mode", histMode)` — the Table/Summary/By model toggle, never fired; the hist-role fallback's "" re-persist and the drill-down's `store("hist-mode", "table")` are already pinned in test/gui-client-history.test.ts) — to the remember-across-reload contract the write side implements: a new test builds the history view in the By model test's Function rig with a recording store and fires the four listeners, each arm asserting the stored pair and the ask or repaint it produces (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's History-card view-state surface: the landed Backlog card entry pinned its twin's setters and scope-build reads in test/gui-client-backlog-prefs.test.ts, the Activity card's write-side entry landed with its test/gui-client-feed-prefs.test.ts, and this entry takes the History card's four controls from the same family — a test/ grep for a histrole listener fire finds none (the file's only histrole line is the fallback test's picker stand-in), the stored-assert grep for hist-role finds the fallback's ["hist-role", ""] pair only, no source-text regex pins the hist-role, hist-n or hist-since stores and no test fires any of the four listeners, the store("hist-grep") and store("hist-mode", histMode) references in test/ are source-text regexes that pin those two store lines' presence in the asset while nothing fires the listeners holding them, the histcount and histsum toolbar tests assert the card's markup and the asset's text only, and the only fired hist-mode store assert, ["hist-mode", "table"], comes from the #histbody drill-down listener, a different control — so dropping the hist-role or histcount store call resets that control's scope on every reload with every suite green, an unwired listener or a store relocated out of the listener's path leaves the grep's and mode's source-text regexes green while the control forgets on every reload, dropping the grep's .trim() remembers text the box never showed and asks /api/history for it with encoded spaces, and a count-branch change that writes hist-since "100" (or a window branch that writes hist-n) remembers a value the select never offers; this entry's test file is new (test/gui-client-history-prefs.test.ts), edits no src and no existing test file, and shares no file with the landed Backlog card entry's test, the Activity card entry's test, the history, history-payload or history-run-payload tests or the viewer-prefs test)

**Goal.** The History card remembers the viewer's Role pick, Search text, Runs-to-show count or trailing window, and Table/Summary/By model mode across reloads: each control's listener stores its value as it fires (`hist-role`, `hist-grep`, `hist-n`, `hist-since`, `hist-mode`), and the region's scope-build lines read those keys back when the view builds. The wrappers that do the storage are pinned (the landed viewer-prefs entry) and the read side is pinned — the toolbar's recalled-and-persisted asserts, the persisted run-count normalization, and the persisted By model and Summary reload tests — and two write paths are pinned: the hist-role fallback's "" re-persist ("fetchHistory drops and re-persists a role scope the team no longer lists") and the drill-down's mode write ("clicking a By model button fetches that model's table; the chip clears it"). But the four controls' write paths assert no stored pair: the histrole change listener is never fired (the file's only histrole line is the fallback test's picker stand-in), the histgrep trim-and-store is pinned only by a source-text regex matching the asset's own text, the histcount two-branch stores are never fired, and the histsum mode store is never fired — the fired ["hist-mode", "table"] assert comes from the #histbody drill-down listener, a different control. A one-sided change ships green: a dropped `store("hist-role", histRole)` loses the Role scope on every reload, an untrimmed store remembers "  boom  " and asks `/api/history` for `grep=%20%20boom%20%20`, a window branch that also writes hist-n remembers a count the trailing window ignores, and an unwired mode-toggle listener — its store line still in the asset, matching the source-text regex — reopens the table view on every reload despite the mode button.

**Approach.** One new test file, no src edit, one rig copied from the "clicking a By model button fetches that model's table; the chip clears it" rig in test/gui-client-history.test.ts: the el(id) stand-in map registering each control's listeners by id and type, buildOnce returning true on its first call so buildHistoryView wires the listeners a single time, the `stored` pair recorder and `paths` ask recorder, the FakeElement/closest and clickClosest injections for the data-histsum fire, and the region code over ESC_LINE, CAPITALIZE_LINE, TIMESPAN_LINE, clientRegion("report-role"), GUI_CLIENT_HISTORY_JS and GUI_CLIENT_HISTORY_DETAIL_JS, returning the handles the arms need (fetchHistory and the el map). Each arm calls fetchHistory() once to wire the view — lastStatus null, so syncHistoryRoles no-ops — with the recording getJson serving the arm's payload, then fires the registered listener directly: the three picker/box change listeners with { target: { value } } events, the histsum click with a FakeElement whose closest answers "button[data-histsum]" with the dataset. The listeners call fetchHistory() with no argument — the unthrottled path, the 4-second gate riding only the poll's throttled call — so every arm's ask is recorded. The recall side needs no rig of its own: the region's scope-build reads run in every build, which is why the seeding tests pin them.

**Acceptance criteria.** Four arms, each an observable outcome:

1. **The Role pick is remembered.** Firing the registered histrole change listener with target.value "qa" records ("hist-role", "qa") and records the ask "/api/history?n=50&role=qa&summary=1" — the default count shape with the role composed, summary=1 riding every ask.
2. **The Search text is remembered trimmed, and the ask carries the trimmed text.** Firing the registered histgrep change listener with target.value "  boom  " records ("hist-grep", "boom") and the ask "/api/history?n=50&grep=boom&summary=1" — the stored and asked text is one trimmed value; the untrimmed twin would store the spaces and ask grep=%20%20boom%20%20 (encodeURIComponent leaves them).
3. **The count picker remembers its branch: a run count stores the count and clears the window key; a trailing window stores the window key and never writes the count.** Firing the registered histcount change listener with target.value "100" records ("hist-n", "100") then ("hist-since", "") and the ask "/api/history?n=100&summary=1"; a later fire with target.value "1h" records ("hist-since", "1h") with no second hist-n write and the ask "/api/history?sinceMs=3600000&summary=1" — the window key's milliseconds, the window `tumwater history --since 1h` asks for.
4. **The mode toggle is remembered.** Firing the registered histsum click listener with a target whose closest answers "button[data-histsum]" with dataset { histsum: "summary" } over a payload carrying rows and a server summary records ("hist-mode", "summary"), repaints the histbody stand-in's innerHTML to the Summary view's header row (the histSummaryHtml test's header set), and records no further ask — the summary rides the same fetch, the toggle swaps only the body.

A one-sided change reddens this file: dropping any of the four store calls or unwiring any of the four listeners fails its arm's recorded pair — no test fires any of the four listeners, and the grep's and mode's store lines carry only source-text presence pins a dead-but-present line still satisfies; dropping the grep's .trim() fails arm 2's recorded value and asked URL; moving the hist-n write into the window branch (or the hist-since write out of the count branch) fails arm 3's recorded sequence; a listener that stops fetching fails arms 1–3's ask asserts; and a toggle that refetches on mode fails arm 4's no-new-ask assert.

**Out of scope** (pinned elsewhere, or left as it is): the recall side's seeds and normalizations (the toolbar's recalled-and-persisted asserts, "fetchHistory normalizes a persisted run count the toolbar does not offer", "fetchHistory keeps the server's modelSummary and a persisted By model mode survives a reload", "fetchHistory rides the server summary and a persisted Summary mode survives a reload" — stay); the hist-role fallback's "" re-persist ("fetchHistory drops and re-persists a role scope the team no longer lists" — stays); the drill-down's store("hist-mode", "table") ("clicking a By model button fetches that model's table; the chip clears it" — stays); the source-text regexes (stay — they pin the asset text and the toolbar markup, and this entry adds the firing pins beside them); the 4-second fetchHistory throttle (its own five tests — stays); historyQuery's shapes ("historyQuery picks the count or trailing-window shape and composes the role", "fetchHistory appends the encoded grep only when a pattern is set", "historyQuery appends an encoded model after grep and before summary"); stepping ("historyQuery steps a window back by its own length with untilMs", "histCanStepEarlier stops at the server's sinceMs cap"); the histfilter outcome chips and histModel/histStep (view state, never stored — the source comments say so, and no store call exists to pin); the store/recall wrapper bodies (the landed viewer-prefs entry); and the Backlog and Activity cards' twin surfaces (the landed Backlog entry's test and the Activity entry's test — different cards, assets and keys).

**Independence and dedupe.** Standalone — creates test/gui-client-history-prefs.test.ts and edits no src and no existing test file: the landed Backlog card entry created test/gui-client-backlog-prefs.test.ts, the Activity card's write-side entry created test/gui-client-feed-prefs.test.ts (landed), and the history, history-payload, history-run-payload, logs-payload, viewer-prefs and team tests are untouched — the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. Greps at main 340df120e (the cited test and src files byte-identical there and at 8558edd6e, the worktree base), each classified: `histrole` across test/ finds one line — the fallback test's picker stand-in, not a listener fire; the stored-assert grep for hist-role across test/ finds the fallback's ["hist-role", ""] pair only; `store("hist-grep` across test/ finds the source-text regex inside "the History toolbar carries the search field, recalled and persisted" and no fire; `store("hist-mode` finds that test's source-text regex and the drill-down test's fired ["hist-mode", "table"] assert — the histsum listener has no fire; `histcount` and `histsum` across test/ find the two toolbar tests' markup and source-text asserts only; "remembered view state" across PLANS-DONE.md and PLANS.md finds the Backlog card entry's heading and independence line and the Activity card entry's heading — no History-card twin; `gui-client-history-prefs` across PLANS-DONE.md, PLANS.md and test/ finds no line, and the test/ listing finds no gui-client-history-prefs file.

**Anchors verified at main 340df120e.** The four listeners — src/ui/gui/gui-client-history.ts's GUI_CLIENT_HISTORY_JS, buildHistoryView: the `$("histrole")` change listener (`histRole = ev.target.value; store("hist-role", histRole); fetchHistory();`), the `$("histgrep")` change listener (`histGrep = ev.target.value.trim(); store("hist-grep", histGrep); fetchHistory();`), the `$("histcount")` change listener (the `if (HIST_WINDOWS[v])` window branch setting histSinceKey, the else branch setting `histSinceKey = ""; histCount = Number(v) || 50; store("hist-n", String(histCount));`, then `store("hist-since", histSinceKey); histStep = 0; fetchHistory();`), the `$("histsum")` click listener (clickClosest "button[data-histsum]" then `histMode = b.dataset.histsum; store("hist-mode", histMode); renderHistory();`) — each registering at the view's first build; the ask each fire makes — `historyQuery(histCount, histRole, histSinceKey, histGrep, histModel, histStep)`: the count shape "/api/history?n=" + count, the window shape "/api/history?sinceMs=" + w[0] (HIST_WINDOWS "1h" → 3_600_000), role and grep appended only when chosen through encodeURIComponent, "&summary=1" always; fetchHistory's throttle (`if (throttled && Date.now() - histFetchedAt < 4000) return;` — the listeners' no-argument calls never throttle) and its build/sync/getJson/renderHistory sequence; the summary's render gate (`histSummary = d && d.summary && Array.isArray(d.summary.roles) ? d.summary : null` — the arm-4 payload must carry summary.roles for the Summary view to paint); the recall reads — `let histRole = recall("hist-role") || "";`, the HIST_COUNTS normalization of recall("hist-n"), `recall("hist-grep") || ""`, `recall("hist-since") || ""`, the hist-mode guard `m === "summary" || m === "models" ? m : "table"` — all before buildHistoryView, so every rig that loads the region runs them; the rig precedent — test/gui-client-history.test.ts's "clicking a By model button fetches that model's table; the chip clears it" (el(id) stand-in map, buildOnce true-once, FakeElement/closest and clickClosest injections, stored and paths recorders) and "fetchHistory drops and re-persists a role scope the team no longer lists" (the select stand-in); the summary payload's shape — the histSummaryHtml test's roles rows and total; the toolbar markup — buildHistoryView's head HTML (#histrole select, #histgrep input, #histcount select over HIST_COUNTS plus histWindowOptions(), the #histsum seg's data-histsum buttons).

### Pin the Roles card's Search box view state to the store-and-restore round trip its input listener and recall seed implement — the `$("rolesgrep")` input listener in src/ui/gui/gui-client-roles.ts's unregioned glue band (`roleGrep = ev.target.value; store("roles-grep", roleGrep); rerender();` — the raw typed text, no trim, never fired by any test) and the load-time recall seed (`roleGrep = recall("roles-grep") || ""; $("rolesgrep").value = roleGrep;`) — to the remember-across-reload contract they implement: a new test runs the whole GUI_CLIENT_ROLES_JS blob in a Function rig with recording stand-ins and fires the registered input listener, each arm asserting the stored pair, the repaint call, the raw-text shape, or the seeded box value (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's Roles-card view-state surface: the landed Backlog card entry pinned its twin's setters and scope-build reads in test/gui-client-backlog-prefs.test.ts, the Activity card's write-side entry pinned its twin's listeners in test/gui-client-feed-prefs.test.ts, the in-flight History card entry takes test/gui-client-history-prefs.test.ts, and this entry takes the Roles card's Search box — a test/ grep for rolesgrep and for roles-grep finds zero lines, the box-adding entry's tests pinned roleTableRows' filtering only, the card-actions entry's out-of-scope line leaves "the rolerows/rolesgrep listeners (the rest of the unregioned band)" for later, the rerender entry's anchors name the handler only as a rerender caller, so a dropped store("roles-grep", …) or a dropped rerender() ships green while the box forgets on every reload or the table stops narrowing as the operator types; this entry's test file is new (test/gui-client-roles-prefs.test.ts), edits no src and no existing test file, and shares no file with the card-actions payload test, the roles test, the three card-prefs tests or the viewer-prefs test)

**Goal.** The Roles card's Search box remembers the operator's text across reloads: the input listener stores the typed text raw under "roles-grep" and calls rerender() — the repaint that re-filters the grouped table from the last status, renderRoles reading roleGrep through roleTableRows' trimmed, case-insensitive id-or-label match — and at script load recall("roles-grep") seeds both the internal roleGrep and the box's value. The filter's row-narrowing is pinned (test/gui-client-roles.test.ts's roleTableRows cases — the empty needle, `feat`, the `#2` label match, the `zzz` no-match row, the empty-team row) and the store/recall wrapper bodies are pinned (the landed viewer-prefs entry), but no test fires the listener or asserts the stored pair: the glue sits between roles-table:end and card-actions:start, outside every named region clientScope extracts, and the roles test runs regions only through pure helpers. A one-sided change ships green: a dropped store("roles-grep", …) loses the text on every reload with the stored value orphaned, a dropped rerender() leaves the table unfiltered until the next poll's renderTeam repaints it, an added .trim() remembers text the box never showed, and a dropped recall seed or value write reopens the card unfiltered and the box empty despite the remembered text.

**Approach.** One new test file, no src edit: test/gui-client-roles-prefs.test.ts imports GUI_CLIENT_ROLES_JS (the module's only export — the blob the served script concatenates) and runs the whole blob in `new Function("$", "recall", "store", "rerender", "onClick", code)`. The blob's load-time references are exactly those five (verified: the three `confirmSlot(rerender)` slot constructions, the `$("rolerows")`, `$("rolesgrep")`, `$("resetall")` and `$("wakeall")` listener registrations, the `recall("roles-grep")` seed, and the wake-later region's `onClick` registration; the Abort-all IIFE's `$("roles-title") && …parentElement` guard short-circuits before `document.getElementById` when $ answers nothing for "roles-title", so document is never reached — every other symbol — rowAction, renderRoles, roleTableRows, patchRoles, openWakeLaterMenu, wakeLater, the slot arrows — sits in function bodies no load-time statement reaches). The $ stand-in is an el(id) map handing each id a stand-in that records its addEventListener handlers by (id, type) and carries a settable value; the recall stand-in answers from a seeded map and records its keys; the store stand-in records pairs; the rerender stand-in counts calls; the onClick stand-in is a recorder. The rig is built twice — once with the recall seed map empty (the write arms, the box seeded "") and once seeded with "roles-grep": "qa" (the recall arm) — and each write arm fires the captured ("rolesgrep", "input") handler directly with a { target: { value } } event. No region slicing: the glue is unregioned, so the whole blob is the rig's code — the themetoggle test's new-Function-over-blob-code-with-stand-ins shape at blob scale, with the History test's el(id) listener-map and stored-recorder recorders.

**Acceptance criteria.** Three arms, each an observable outcome:

1. **The typed text is stored and the table repaints.** Firing the captured rolesgrep input listener with target.value "feature" records the store pair ("roles-grep", "feature") and exactly one rerender call — the repaint that re-filters the grouped table from the last status.
2. **The remembered text is raw, and every fire repaints — no gate.** Firing with target.value " feat " records ("roles-grep", " feat ") — the raw text, no trim (roleTableRows trims the needle itself, pinned by the existing cases) — and a second fire records a second rerender call: two fires, two repaints, the listener carries no debounce or throttle.
3. **The reload recalls the box.** A rig loaded with recall answering "qa" for "roles-grep" leaves the rolesgrep stand-in's value "qa" — the box shows the remembered text; a rig loaded with nothing remembered leaves it "" — the `|| ""` fallback.

A one-sided change reddens this file: dropping the store call fails arms 1–2's recorded pair — no test asserts it today; dropping the rerender() call fails arms 1–2's call counts; adding a trim to the listener fails arm 2's raw value; dropping `$("rolesgrep").value = roleGrep` or the recall read fails arm 3's seeded value; renaming the listener's id away from "rolesgrep" — the rig's lookup hard-codes it against the page box's id — or the stored key away from "roles-grep" fails the arms' recorded keys and the recall arm's seeded lookup.

**Out of scope** (pinned elsewhere, or left as it is): roleTableRows' filtering, group counts and no-match/empty-team rows (test/gui-client-roles.test.ts's cases — stay); the store/recall wrapper bodies (the landed viewer-prefs entry); the rerender() repaint chain itself (the landed rerender entry — its anchors name the rolesgrep handler as a caller, not a pinned behavior); the `$("resetall")`/`$("wakeall")` card-header listeners (the landed card-actions entry's test drives them); the `$("rolerows")` row-click listener and the Abort-all IIFE (the rest of the unregioned band — no test fires them and this entry does not); the roles-grep markup in src/ui/gui/gui-page.ts (the static shell's box, its sr-only "Search roles" label); the poll's repaint of the table with the same roleGrep (renderRoles reads it on every poll — the box is never rewritten by the poll); the Backlog, Activity and History cards' twin surfaces (their landed and in-flight entries); and the histfilter chips and histModel/histStep (view state, never stored — the History entry's out-of-scope line).

**Independence and dedupe.** Standalone — creates test/gui-client-roles-prefs.test.ts and edits no src and no existing test file: the landed Activity entry created test/gui-client-feed-prefs.test.ts, the landed Backlog entry test/gui-client-backlog-prefs.test.ts, the in-flight History entry test/gui-client-history-prefs.test.ts, and the landed card-actions entry created test/gui-client-card-actions-payload.test.ts — the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes. Greps at main 63978f050 (the worktree base), each classified: `rolesgrep` across test/ finds zero lines and `roles-grep` across test/ finds zero lines; `roles-grep`/`rolesgrep` across PLANS.md finds no line; across PLANS-DONE.md finds three entries — the box-adding entry (done 2026-12-01, whose test cases pin roleTableRows' filtering only; its Approach's description of the glue is the unpinned wiring), the rerender entry (its anchors list the rolesgrep input handler among rerender's callers — no store assert), and the card-actions entry (done 2026-12-16, whose out-of-scope line explicitly leaves "the rolerows/rolesgrep listeners (the rest of the unregioned band)" uncarried); `remembered view state` across PLANS-DONE.md finds the Activity and Backlog entries' headings and independence lines only — no Roles-card twin; `gui-client-roles-prefs` across PLANS.md, PLANS-DONE.md and test/ finds no line.

**Anchors verified at main 63978f050.** The glue — src/ui/gui/gui-client-roles.ts's GUI_CLIENT_ROLES_JS, the unregioned band between `// roles-table:end` and `// card-actions:start`: `roleGrep = recall("roles-grep") || "";` (occurs once), `$("rolesgrep").value = roleGrep;`, `$("rolesgrep").addEventListener("input", (ev) => { roleGrep = ev.target.value; store("roles-grep", roleGrep); rerender(); });` — `store("roles-grep", roleGrep)` occurs once, the event type is "input" (not "change"), no trim, no throttle; `let roleGrep = "";` inside the roles-table region beside roleKeys; the blob's load-time reference surface — `confirmSlot(rerender)` three times (the abort, abort-all and disable slots), the `$("rolerows")`, `$("rolesgrep")`, `$("resetall")` and `$("wakeall")` registrations, the wake-later region's `onClick` registration, the Abort-all IIFE guarded by `$("roles-title") && $("roles-title").parentElement` returning before `document.getElementById` when $ answers nothing — everything else in function bodies; the box's markup — src/ui/gui/gui-page.ts's Roles card header, `id="rolesgrep"` occurring once; the filter's trim — roleTableRows' `needle ? needle.trim().toLowerCase() : ""` and its no-match row's `esc(needle.trim())`, pinned by test/gui-client-roles.test.ts's "roleTableRows narrows to id-or-label match, case-insensitively, and drops empty groups" and "roleTableRows shows a no-match row for an unmatched needle and an empty-team row for no roles"; rerender — src/ui/gui/gui-client-boot.ts's `function rerender()`, repainting the active view from lastStatus (the team view's renderTeam → renderRoles reading roleGrep through roleTableRows); the rig shapes — test/gui-client-boot-themetoggle.test.ts's new-Function-over-blob-code-with-stand-ins rig and test/gui-client-history.test.ts's el(id) listener-map, stored-recorder rig.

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
