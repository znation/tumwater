# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the post-action band's unfired catch arm and close tail — `postAction`'s `catch (err) { flashError(err); return; }` path and its success tail's `closeMenus(); refresh();` pair in src/ui/gui/gui-client.ts's post-action region — to the POST-and-toast contract they implement: a new test runs the real err-message and post-action regions in one Function scope over a postJson that can reject and records flash text and call order, then fires postAction directly — asserting a rejected POST paints flashError's "error: <reason>" flash and returns without closing or refreshing, the string okMsg paints its literal, the function okMsg paints the served document's message or its fallback including postJson's null answer, and every success flashes, closes the menus, and refreshes in that order (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's core-feedback surface: postAction is the one POST-and-toast step every team and operator control shares — the card-actions region's Wake all/Reset counters listeners, the wake-later region's choice and cancel arms, the row-actions region's wake/pause-role/abort arms, and the backlog and pending regions' Inbox row and review controls all reach it — yet no test has ever run its catch arm: every rig that loads the real post-action region (test/gui-client-wake-payload.test.ts, test/gui-client-budget-keydown-save.test.ts, test/gui-client-pause-payload.test.ts, test/gui-client-abort-all-payload.test.ts, test/gui-client-card-actions-payload.test.ts and test/gui-client.test.ts's wake-later, rowAction and pause/stop rigs) injects a postJson that always resolves, and no test asserts the success tail: those rigs inject closeMenus and refresh as no-ops, and the only two that record them assert nothing their calls move — test/gui-client.test.ts's wake-later rig asserts closes.length, but the wake-later arm calls closeMenus() itself before postAction (src/ui/gui/gui-client-roles.ts's wake-later region), so the assert passes with postAction's tail dropped, and the rowAction rigs' refresh record is never read — so dropping the try/catch, replacing flashError with a raw showFlash, dropping the typeof-okMsg dispatch, dropping closeMenus() or refresh(), or swapping their order would ship green while a failed POST goes unreported across every control, a menu stacks atop the next one, or the page stays stale until the next poll; this entry's test file is new (test/gui-client-post-action.test.ts), edits no src and no existing test file, and shares no file with the menu-registry entry (merged to main 2285328b7 during this run) — its new test file is test/gui-client-menu-registry.test.ts and its src edit is a comment-only gui-client.ts marker pair this entry does not touch))

**Goal.** postAction is the dashboard's one POST-and-toast step: fire one POST, paint the outcome in the flash bar, close any open popover, and repaint. Its two unfired parts are the failure path — a rejected postJson must paint flashError's "error: <reason>" line and return without closing or refreshing — and the success tail — after the flash, closeMenus() then refresh(), in that order. A new test pins both through the real region bodies.

**Anchors verified at main 711d02a6, unchanged at dc2524b1e (the diff of every named file between the two is empty).** The post-action region (src/ui/gui/gui-client.ts, markers `// post-action:start` … `// post-action:end`, inside CORE_JS): `async function postAction(path, body, okMsg)` whose body is `let d; try { d = await postJson(path, body); } catch (err) { flashError(err); return; } showFlash(typeof okMsg === "function" ? okMsg(d) : okMsg); closeMenus(); refresh();`. The err-message region below it: `errMessage(err, fallback)` = `err && err.message ? err.message : fallback` and `flashError(err)` = `showFlash("error: " + errMessage(err, String(err)))`. postJson sits just above the region and answers null when the server's reply is not JSON (its own `try { return await r.json(); } catch { return null; }`), so a function okMsg can receive null. The callers — the card-actions region's `$("wakeall")`/`$("resetall")` listeners pass function okMsgs (`(d) => serverMessage(d) ?? "…"`), the wake-later region's choice arm runs `closeMenus(); return postAction("/api/wake", …)`, and the row-actions, backlog and pending regions pass both forms. The rig pieces — clientScope/clientRegion (test/helpers/gui-client-scope.ts, which prepends ESC_LINE and the serverMessage const line beside the requested regions and returns the named declarations), and the record-and-answer postJson and showFlash-recorder conventions (test/gui-client-wake-payload.test.ts, test/gui-client-card-actions-payload.test.ts).

**Approach.** One new test file, no src edit: test/gui-client-post-action.test.ts calls clientScope(["err-message", "post-action"], ["postAction"], inject) — the real flashError and the real postAction in one scope — with postJson a controllable stand-in the test arms per drive with either a served document or a rejection, showFlash a recorder that also pushes "flash" into one shared order log, and closeMenus/refresh recorders pushing "close"/"refresh" into the same log. The scope's postAction is fired directly per drive (the region's own declaration; clientScope's names return it), each drive awaiting the call so the rejection settles inside the test. Five tests: the Error rejection, the non-Error rejection, the string-okMsg success, the function-okMsg success in both its served-message and null-answer arms, and the success order.

**Acceptance criteria.**
1. Given a postJson that rejects with Error("server said no"), the drive's postAction call resolves (no unhandled rejection), the flash recorder holds exactly ["error: server said no"], and the order log holds only ["flash"] — neither closeMenus nor refresh ran.
2. Given a postJson that rejects with the string "boom", the flash recorder holds exactly ["error: boom"] — the throw is named through String(err), not read for a .message.
3. Given a postJson that resolves { message: "ignored" } and a string okMsg "Team paused", the flash recorder holds exactly ["Team paused"] — the served document feeds no flash field on this path.
4. Given the function okMsg `(d) => serverMessage(d) ?? "every role woken"`: a postJson resolving { message: "woken" } flashes "woken"; a postJson resolving null — the answer postJson's JSON-parse catch returns — flashes "every role woken".
5. Given any success drive, the order log holds ["flash", "close", "refresh"] in that order — the flash first, one closeMenus call, one refresh call, in the region's order.

**A plausible bug this pins.** Dropping the try/catch turns criterion 1's rejection into an unhandled rejection — the drive's await rejects and no flash is painted. Replacing flashError(err) with showFlash(String(err)) fails criterion 1 ("error: Error: server said no"). Dropping the typeof-okMsg dispatch and always painting okMsg as a string fails criterion 4 (the flash carries the function's source text). Dropping closeMenus() or refresh() fails criterion 5's log; swapping their order fails criterion 5's sequence.

**Out of scope** (pinned elsewhere, or left as it is): showFlash's body and its timer arms (the landed show-flash entry); flashError's and errMessage's own bodies (loaded as the real region by test/gui-client-settings-brief-write-payload.test.ts over a showFlash recorder); the okMsg string and function paths through the real listeners (test/gui-client-pause-payload.test.ts's setTeamPause drives and test/gui-client-card-actions-payload.test.ts's wakeall/resetall drives — criteria 3–4 re-pin them one level up, at postAction itself, over the same contract); postJson's body (apiFetch and its JSON-parse catch — criterion 4 seeds the null answer directly); the wake-later arm's own closeMenus() call (test/gui-client.test.ts's wake-later pin); the closeMenus body, openPopover and the pointerdown listener (the menu-registry entry, merged 2285328b7 — a different band, a different new test file); and the post-action region's single-homing comment's shadowing scenario (a structural fact about splices, not a runtime behavior a test can fire).

**Independence and dedupe.** Standalone — creates test/gui-client-post-action.test.ts and edits no src and no existing test file. Greps at main 711d02a6, each classified: a test/ grep for the postJson injections of the six files that load the post-action region finds resolving stand-ins only (wake-payload's two rigs, budget-keydown-save, pause-payload's three rigs, abort-all-payload, card-actions-payload, and gui-client.test.ts's wake-later, rowAction and pause/stop rigs); a PLANS-DONE.md grep for "post-action" finds no entry pinning the region's catch arm or close tail — the landed show-flash entry's out-of-scope line leaves the okMsg line to "the payload seams' record-and-answer rigs", and the history-arms entry that landed today records "postAction's throw arm (apiFetch's flashError path)" under its out-of-scope line as a recorded future candidate, which this entry picks up; the menu-registry entry (merged to main 2285328b7 during this run) names the pointerdown band between show-flash:end and copy-text:start, not the post-action region, and its new test file (test/gui-client-menu-registry.test.ts) differs from this entry's; its out-of-scope line leaves "postAction's closeMenus call" to the post-action region's rigs — the very rigs this entry's anchors verify assert nothing the call moves — so the gap is this entry's, not a duplicate of that entry. No `requires` clause names this entry.

### Join the dashboard client's ask paths to the route table's METHOD-path lookup-key contract they implement — every quoted `"/api/…"` ask literal the served script (GUI_CLIENT_JS) names, plus the two open-prefix concatenations that build a path from a token, in src/ui/gui/gui-client*.ts — to the `METHOD path` keys src/gui/gui-routes.ts's buildGuiRoutes stores and src/gui/gui-server.ts's startGui looks them up on by `${req.method} ${pathname}`: a new test imports the served script and the route table, extracts every quoted ask literal, both builders' concatenation shapes and their token call sites, and every direct getJson/postJson/postSetting/postAction call site, then asserts each resolves to a table key under the method its call shape uses — the literal set, the builder tokens and the method shapes each an observable outcome (planned 2026-12-19 by the plan role; standalone — no sibling series; the payload-to-render family's server-side surface: the route table is the one place the server's whole surface is keyed — buildGuiRoutes holds 82 `METHOD path` keys over 80 path names (/api/brief and /api/retire each hold a GET and a POST key) — and the client side agrees with it today: the script quotes 75 of those path names with literals, every one a table key, while the two open-prefix builders — `"/api/" + resource` (reportEndpoint) and `"/api/salvage-" + action` (salvageClick) — build the other three API paths the table holds but no literal names (/api/failures, /api/salvage-apply, /api/salvage-drop); yet no test ties the two sets together: buildGuiRoutes is imported by exactly one client-side test — the landed pending-review-writes rig, whose four fires drive the two writes (post-review-accept, post-review-requeue) through the very handlers the table names and state the contract in their own comments ("the ask's path is the table's \"POST <path>\" lookup key, so a rename on either side … reddens here") — and elsewhere a path is pinned only where a rig happens to deep-equal a recorded ask or a server test happens to fire it (the composer rigs' "/api/prompt" and "/api/prompt-role" deep-equals, the settings rig's "/api/config-set", "/api/config-unset" and "/api/notify-test" deep-equals, test/gui.test.ts's HTTP fires of "/api/prompt"), so a rename of any ask those piecemeal pins miss — on either side — ships green while the dashboard's control 404s at runtime: the client's payload rigs inject postJson/getJson and never see the table, and the server tests fire only the paths they already know; this entry's test file is new (test/gui-routes-contract.test.ts), edits no src and no existing test file, and shares no file with the in-flight menu-registry entry's test file or the pending post-action entry's test file))

**Goal.** The client asks by path — getJson(path) for a GET, postJson/postSetting/postAction for a POST — and the server dispatches on `guiRoutes[`${req.method ?? ""} ${pathname ?? ""}`]`, answering a miss with a plain-text 404. The two sides agree today by hand: 75 of the table's 80 path names carry a client ask literal, and the two open-prefix builders resolve to the three API keys no literal names. The contract — every ask the served script names resolves to a table key under the method its call shape uses — is tested for exactly one pair of writes (the pending-review-writes rig's fire); everywhere else a path is pinned only where a rig happens to record it, and no test compares the client's ask set with the table's key set. With no set-check, a renamed ask on either side 404s the page's control at runtime with every suite green.

**Approach.** One new test file, no src edit: test/gui-routes-contract.test.ts — static analysis in-process, no server, no DOM, no directory: import GUI_CLIENT_JS from src/ui/gui/gui-client.js (the served script — the same import test/helpers/gui-client-scope.ts builds its regions from) and buildGuiRoutes from src/gui/gui-routes.js with any root string (the table is closures over root; no criterion runs a handler, so nothing reads the directory). Three extracts over the served text: (A) every quoted `"/api/…"` literal — regex `/"\/api\/[A-Za-z0-9/_-]*/g`, quotes stripped, the character class already stopping at the query — deduped; (B) the two open-prefix shapes — the exact served strings `"/api/" + resource` (reportEndpoint's sinceMs and days branches, src/ui/gui/gui-client-report-views.ts) and `"/api/salvage-" + action` (salvageClick, src/ui/gui/gui-client-settings-cards.ts) — with the token call sites `reportEndpoint("<token>"` and `salvageClick("<token>"` extracted by regex; (C) the direct-literal call shapes — regex `/(getJson|postJson|postSetting|postAction)\(\s*"(\/api\/[A-Za-z0-9/_-]*)/g`. Every assertion failure names the offending literal or shape. The extracts' shapes are verified against the source today: the quoted-literal grep across src/ui/gui/*.ts — the region files whose text the served script concatenates — finds 77 distinct values, the 75 path names all table keys plus the two open prefixes; the builder shapes count 2 and 1; the token sites report/failures and apply/drop, one each (the report builder's result reaches getJson through the view options' `getJson(o.endpoint(days, role, sinceMs, step))` call, and salvageClick posts through postSetting, which calls postJson).

**Files touched.** New: test/gui-routes-contract.test.ts. No src edit, no existing test file edit.

**Acceptance criteria.** Surfaces, each an observable outcome:

1. **Every quoted ask literal in the served script resolves to a table key.** Each distinct `"/api/…"` literal (query stripped) is a GET or POST key of buildGuiRoutes' table — the two open prefixes `"/api/"` and `"/api/salvage-"` excepted, which criterion 2 resolves — and a failure names the offending literal. Renaming an ask literal or the key it names (the client's `"/api/backlog-match"` or the table's `"GET /api/backlog-match"`) reddens this.
2. **The two open-prefix builders still build real keys.** The served text still holds `"/api/" + resource` exactly twice (reportEndpoint's two branches) and `"/api/salvage-" + action` exactly once (salvageClick); the tokens the script passes at their call sites — reportEndpoint("report") and reportEndpoint("failures"), salvageClick("apply") and salvageClick("drop") — name the keys "GET /api/report", "GET /api/failures", "POST /api/salvage-apply" and "POST /api/salvage-drop"; each builder's token set is non-empty. Rewriting either builder to whole paths without leaving its token call sites, or renaming a key those tokens build, reddens this.
3. **Direct-literal asks carry the method the table registered.** Every getJson("/api/…") call site in the served text has a "GET /api/…" key, and every postJson, postSetting and postAction call site with a quoted literal path has a "POST /api/…" key; the extract is non-empty. Moving an ask between methods without the table following — e.g. a control's postJson onto a path the table holds only as GET — reddens this.
4. **The change adds one test file and edits nothing else** (git diff shows the new file alone); the suite runs offline against the fake pi shim as before — the test reads the served script and builds the table in-process, starting no server and touching no directory.

A one-sided change reddens this file: dropping or renaming a table key while the client keeps its literal reddens criteria 1 and 3; renaming a client literal while the table keeps its key reddens criteria 1 and 3; dropping a builder's concatenation so the served text no longer quotes the open prefix reddens criterion 2's count; dropping a token call site reddens criterion 2's non-emptiness; moving an ask to a method whose key the table lacks reddens criterion 3. The existing pins stay untouched: the pending-review-writes rig's fires, the composer and settings rigs' recorded asks, and gui.test.ts's HTTP fires all live in other files.

**Out of scope** (pinned elsewhere, or left as it is): the server handlers' behavior and served documents (the landed gui-endpoints, gui-server-api, gui-server-lifecycle and gui-server-transport tests — stay); the dispatch 404/500 answers (the wrong-method 404 fires in gui-endpoints.test.ts — stay); the client ask behavior — what each served document paints (the payload-to-render family's rigs — stay); the two post-review writes' end-to-end fire (the pending-review-writes rig — stays; this entry is the static whole-surface set-check, that one the dynamic two-write fire); the CLI-side control actions (the docs-cli tests — stay); the page's own HTML (src/ui/gui/gui-page.ts — stays).

**Independence and dedupe.** Standalone — one new test file, no src edit, no existing test edit; the only shared point with any concurrent change is the END-of-##-Planned append the merge resolver takes (the in-flight menu-registry entry sits ahead of this tail, and the pending post-action entry appends after it). A grep for "gui-routes-contract" across PLANS.md, PLANS-DONE.md, test/, src/ and docs/ finds zero lines — the file name collides with nothing. Greps at main dc2524b1e, each classified: `buildGuiRoutes` across test/ finds seven files — the server-side fires (test/gui.test.ts, gui-server-lifecycle, gui-server-transport, cli-gui, docs-cli-audit-doctor-repairs, fixtures/gui-fixtures) and the one client-side join, the pending-review-writes rig — no test extracts the client's ask paths against the table's keys; PLANS-DONE.md's "route table"/"ask path" hits sit in the history-toolbar, drawer and poll-refresh entries' recorded-ask asserts — no set-check. The in-flight menu-registry entry's src edit is two comment lines in gui-client.ts's menu-registry band and its test file is new; the pending post-action entry's test file is new — neither shares a file with this entry, which edits nothing.

**Anchors verified at main dc2524b1e.** The table — src/gui/gui-routes.ts's buildGuiRoutes: the 82 `"METHOD path"` keys (servePage for "GET /" and "GET /index.html"; "/api/brief" and "/api/retire" each under GET and POST), each handler a closure over root. The dispatch — src/gui/gui-server.ts's startGui request listener: `const route = guiRoutes[`${req.method ?? ""} ${pathname ?? ""}`]` and the plain-text `not found: <path>` 404. The served script — src/ui/gui/gui-client.ts's GUI_CLIENT_JS (the region-constant concatenation test/helpers/gui-client-scope.ts imports); the ask functions — getJson and postJson and postAction in gui-client.ts (postAction and postSetting both post through postJson; postSetting lives in gui-client-settings-cards.ts). The builders — src/ui/gui/gui-client-report-views.ts's reportEndpoint (`"/api/" + resource` ×2, the sinceMs and days branches, consumed by `getJson(o.endpoint(days, role, sinceMs, step))`, with reportEndpoint("report") and reportEndpoint("failures") one call site each) and gui-client-settings-cards.ts's salvageClick (`"/api/salvage-" + action` ×1, with salvageClick("apply") and salvageClick("drop") one call site each). The counts — the quoted-literal extraction over src/ui/gui/*.ts: 77 distinct values, 75 path names all table keys, the two open prefixes the only exceptions; the table: 82 keys, 80 path names.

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
