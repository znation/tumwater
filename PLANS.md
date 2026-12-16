# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Join the entry drawer's Release, Move to top and Move to bottom acts — the run-act region's three postEntryAction branches — to the very handleBacklogRelease, handleBacklogTop and handleBacklogBottom the route table names: a new test feeds each recorded ask into its handler over a seeded tmpdir root and reads the painted flash off the served document (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's drawer-POST surface: the landed config-write, composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries joined their controls, the enable-disable and notes/lessons entries and the card-actions, restart, reclaim, model-check and abort-all entries (merged 2026-12-16) joined theirs, the landed drawer-entry entry joined the entry drawer's GET viewer and scoped the six drawer POST flows out as future candidates, and the pending entry-drawer Save entry (test/gui-client-backlog-edit-payload.test.ts) joins entry-edit-save — but the drawer's Release, Move to top and Move to bottom acts, the single-click reorder-and-release trio, have no such join: no test feeds a recorded client ask into handleBacklogRelease, handleBacklogTop or handleBacklogBottom or reads a flash off a served document, so a one-sided shape change degrades the trio with every suite green)

**Goal.** Close the trio's seam: today the client's ask and the served handler are each pinned in isolation against hand-built data, and nothing joins them. test/gui-client-boot.test.ts's entry-release/entry-top/entry-bottom pins record the `postEntryAction` asks against a postAction stand-in and answer hand-built reply literals (and pin the held-vs-role wording self-referentially); test/gui-endpoints.test.ts's handleBacklogRelease/Top/Bottom pins post hand-built bodies over tmpdir seeds and deep-equal the served document against their own seeds. Renaming "/api/backlog-release", "/api/backlog-top" or "/api/backlog-bottom" in the run-act branches leaves the recorded ask and the route table (src/gui/gui-routes.ts's "POST /api/backlog-release"/-top/-bottom) disagreeing with every suite green; renaming `status`, `title`, `committed`, `lifted` or `heldNote` in the handlers' serve paths degrades the flash with every suite green; renaming `kind`, `position` or `title` in postEntryAction's body build posts the wrong field into the trio with every suite green.

**Approach.** One new test file, test/gui-client-entry-actions-payload.test.ts, one rig for all acts, mirroring test/gui-client-boot.test.ts's entry-release pin: `clientScope(["run-act"], ["runAct"], stands)` over the marked run-act region of src/ui/gui/gui-client-run-act.ts, with `lastStatus` rows so `entryTarget(arg)` resolves the row's file/index/title, `closeDrawer` and `showFlash` recorders, the `splitTitle` identity stand-in `(t) => ({ title: t })` both boot pins use, and the `postAction` record-and-answer stand-in of test/gui-client-backlog-file-payload.test.ts — records `{ path, body }`, answers from a served map, and calls the client's done callback so the act's flash lands in the showFlash recorder. The real `uncommittedTail` is injected, never the boot pin's empty-string stub: the sibling test extracts the function text from GUI_CLIENT_BOOT_JS (src/ui/gui/gui-client-boot.ts) with /^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m and evaluates it into a function.

Each arm drives `scope.runAct(<act>, "plans:<row>")`, deep-equals the recorded ask against `{ path, body: { kind, position, title } }` — position the 0-based row +1, the title the row carries — feeds the recorded body through `fakeReq(JSON.stringify(body))` into the very handler the route table names (handleBacklogRelease/handleBacklogTop/handleBacklogBottom in src/gui/gui-backlog-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts) over captureJson on a tmpdir root seeded with writeBacklogFile's `{ heading, body }` sections (test/fixtures/repo-fixtures.ts), deep-equals the served 200 document, asserts the disk and the wake file, then answers the served document back into the stand-in and deep-equals the painted flash. The tmpdir root is not a repo, so every served document carries `committed: false` and the flash carries the real uncommittedTail's tail ", but NOT committed to main (uncommitted in the checkout)". Seeds and expectations are values the seed wrote or the handler served — never recomputed through the code under test.

**Arms (eight).**
1. entry-release on a Refused-not-held plan (seed `### p1` carrying "**Refused 2026-12-16 by feature: too big**"): ask deep-equals `{ path: "/api/backlog-release", body: { kind: "plan", position: 1, title: "p1" } }`; served deep-equals `{ ok: true, status: "released", file: "PLANS.md", title: "p1", committed: false, lifted: "refused" }`; PLANS.md no longer carries "Refused"; wakeRequestPath(root) (src/paths.ts) exists and matches /feature/; flash deep-equals "Cleared the refusal on “p1” in PLANS.md — feature will try it again, but NOT committed to main (uncommitted in the checkout)".
2. entry-release still-held: seed ## Planned with `### Drain series, part 1/2: a` and `### Drain series, part 2/2: b (planned 2026-12-16; requires part 1/2 landed)` carrying a Refused note (the gui-endpoints held-pin's shape, dates today); act on the b row; served `status: "released"` with `heldNote` matching /^still held \[blocked: requires Drain series 1\/2\]/; no wake file; the flash embeds the served heldNote in the " — " segment instead of the pickup-role phrase.
3. entry-release not_refused (plain `### p2` entry): served deep-equals `{ ok: true, status: "not_refused", title: "p2" }`; PLANS.md still carries the entry as seeded; no wake file; flash deep-equals "That entry carries no Refused note — refreshed".
4. entry-release gone (stale title "other"): served deep-equals `{ ok: true, status: "gone" }` (OK_GONE); PLANS.md untouched; flash deep-equals ENTRY_GONE_TOAST "That entry was removed or moved — refreshed".
5. entry-top moved_to_top (seed `### p1` and `### p2` under ## Planned; act on the p2 row): ask `{ path: "/api/backlog-top", body: { kind: "plan", position: 2, title: "p2" } }`; served deep-equals `{ ok: true, status: "moved_to_top", file: "PLANS.md", title: "p2", committed: false }`; no wake file; PLANS.md now carries p2's heading before p1's; flash deep-equals "Moved “p2” to the top of PLANS.md — feature takes it next, but NOT committed to main (uncommitted in the checkout)".
6. entry-top already_first (act on the p1 row): served deep-equals `{ ok: true, status: "already_first", title: "p1" }`; PLANS.md unchanged; flash deep-equals "That entry is already first — refreshed".
7. entry-bottom moved_to_bottom (act on the p1 row): ask `{ path: "/api/backlog-bottom", body: { kind: "plan", position: 1, title: "p1" } }`; served deep-equals `{ ok: true, status: "moved_to_bottom", file: "PLANS.md", title: "p1", committed: false }` — the deep-equal pins that no `heldNote` key rides the deferral; no wake file; p1's heading now last under ## Planned; flash deep-equals "Moved “p1” to the bottom of PLANS.md, but NOT committed to main (uncommitted in the checkout)".
8. entry-bottom already_last (act on the p2 row of the same seed): served deep-equals `{ ok: true, status: "already_last", title: "p2" }`; PLANS.md unchanged; flash deep-equals "That entry is already last — refreshed".

**Files touched.** A new test/gui-client-entry-actions-payload.test.ts; no existing file edited, no src behavior changes.

**Acceptance criteria.** The eight arms above, each an observable outcome: the recorded ask, the served document, the disk file, the wake file and the painted flash as stated. The new file passes under the project's test runner offline. A one-sided change reddens it: renaming a route path in the run-act branches disagrees with the recorded asks; renaming a served field degrades a deep-equal or the flash wording; renaming a body field in postEntryAction posts the wrong field — each with the boot and gui-endpoints pins still green.

**Out of scope** (pinned in isolation, future candidates): the two-click arming state machine and title-shift re-arm of entry-cancel and entry-retire (test/gui-client-boot.test.ts's entry-cancel/entry-retire pins over post stand-ins — the armed pair is the trio's sibling candidate); the entry-edit-save ask (the pending standalone entry creates test/gui-client-backlog-edit-payload.test.ts); answer-record (/api/question-answer); the 400 guards (checkedEntryTarget, outcomeOrBadRequest — gui-endpoints pins over hand-built bodies); the gone/moved arms of top and bottom beyond the shared ENTRY_GONE_TOAST constant (the boot pins word them per act over literals); postAction's throw arm (apiFetch's flashError path); the CLI `tumwater plan|bug --release/--top/--bottom` pins; the test/docs-cli-steer-backlog-drawer.test.ts docs measurement; the heldNote and already_* wording pins in test/gui-client-boot.test.ts over hand-built literals; the handler pins in test/gui-endpoints.test.ts over hand-built bodies.

**Independence and dedupe.** Standalone — creates one new file and edits none; independent of the pending Save entry (different act, handler and file) and of the four landed seam tests merged 2026-12-16 (restart, reclaim, model-check, abort-all). A PLANS-DONE grep for "backlog-release", "backlog-top", "backlog-bottom", "entry-release", "entry-top", "entry-bottom", "Move to top" and "Move to bottom" finds: the landed drawer-entry GET seam entry, which names entry-release/entry-top/entry-bottom among the six drawer POST flows it scopes out (not a join); the docs-cli-steer-backlog-drawer part 4b entry, which words docs/cli.md's claims about these buttons against the emitting code (a docs pin, a different deliverable); the docs-how-it-works backlog-files entry, which names backlog-release.ts and tryReleaseEntry only as anchors of the archive-lifecycle section; and the queued-prompt rows' Move to top/back entries plus a `--bottom` quote — a different surface (queue rows, not backlog-drawer entries). No entry joins a recorded entry-action ask into handleBacklogRelease, handleBacklogTop or handleBacklogBottom, and no gui-client-entry-actions test file exists (test/ listing finds none).

**Anchors verified at main ba2eb7c5.** The run-act region (src/ui/gui/gui-client-run-act.ts, between // run-act:start and // run-act:end): entryRef and entryTarget in-region helpers; ENTRY_GONE_TOAST, kindOf, entryFile, pickupRole and postEntryAction (posts `{ kind: kindOf(target.file), position: target.index + 1, title: target.title }`); the entry-release, entry-top and entry-bottom branches and their flash wording (read in full this run); the entry-cancel/entry-retire branches' arming (out of scope). handleBacklogRelease (released → respondBacklogWrite with lifted, then requestWake(root, [OPERATOR_FILE_KINDS[kind].role]) only when the re-read hold is null; not_refused → `{ ok, status, title }`; else okGone), handleBacklogTop (moved_to_top → respondBacklogWrite at position 1 as "Prioritize", no wake; already_first → `{ ok, status, title }`; else okGone) and handleBacklogBottom (moved_to_bottom → inline "Defer" commit, `{ ok, status, file, title, committed }` with no heldNote; already_last; else okGone) in src/gui/gui-backlog-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed in src/gui/gui-routes.ts; respondBacklogWrite's 200 `{ ok, status, file, title, ...extra, committed, heldNote? }`; OK_GONE `{ ok: true, status: "gone" }` in src/gui/gui-http-body.ts; stillHeldNote's "still held …" text and ReleaseEntryOutcome/MoveEntryOutcome/MoveEntryToBottomOutcome in src/backlog/backlog-eligibility.ts and src/backlog/backlog-release.ts; wakeRequestPath in src/paths.ts; queuedTexts in test/helpers/queued-prompts.ts; the gui-endpoints release/top/bottom pins (seeds, served shapes, wake assertions) and the boot entry-release/top/bottom pins (rig shape) in test/gui-endpoints.test.ts and test/gui-client-boot.test.ts; the sibling's uncommittedTail extraction in test/gui-client-backlog-file-payload.test.ts; fakeReq/captureJson in test/fakes/fake-res.ts; writeBacklogFile in test/fixtures/repo-fixtures.ts.

### Join the entry drawer's Save act — the run-act region's `act === "entry-edit-save"` branch's postAction("/api/backlog-edit", …) — to the very handleBacklogEdit the live server routes POST /api/backlog-edit to: a new test drives scope.runAct("entry-edit-save", "plans:0") over a rig whose postAction stand-in records the ask, deep-equals it against { path: "/api/backlog-edit", body: { kind: "plan", position: 1, title: "p1 (planned 2026-12-16 by plan)", newTitle: "p2", newBody: "l1\n\nl2" } } — the position the 0-based row +1, the title the edit captured at start, the trimmed title box, the raw body box — feeds the recorded body through fakeReq(JSON.stringify(body)) into the very handler the route table names over captureJson over a tmpdir root seeded writeBacklogFile with that entry under ## Planned, asserts the client's ask rewrote the entry on disk — PLANS.md carrying "### p2 (planned 2026-12-16 by plan)\n\nl1\n\nl2", the splice keeping the entry's original stamp — woke no role (queuedTexts empty for feature, bugfix and director), and deep-equals the served 200 document against { ok: true, status: "edited", file: "PLANS.md", title: "p2", committed: false } (the tmpdir root is not a repo, so committed false), then answers the served document back into the rig's postAction stand-in and asserts the painted flash deep-equals "Edited “p2” in PLANS.md, but NOT committed to main (uncommitted in the checkout)" — the real uncommittedTail's tail off the served committed false, never the boot pin's empty-string stub — plus the three sibling arms off the same rig and seed: a held entry whose newBody keeps its "**Refused 2026-10-01 by feature: too big**" note serving a document carrying heldNote matching /^still held \[blocked: refused\]/ and painting " — " + the served heldNote into the flash, an unchanged save (the entry's own title and body) serving { ok: true, status: "unchanged", file: "PLANS.md", title: "p1" } and leaving PLANS.md byte-identical while painting "No change to “p1” in PLANS.md was not written", and a stale-title save serving { ok: true, status: "gone" }, leaving the file untouched and painting ENTRY_GONE_TOAST's "That entry was removed or moved — refreshed" — so a one-sided shape change reddens this file instead of silently degrading the entry drawer's Save path (planned 2026-12-16 by the plan role; standalone — no sibling series; the payload-to-render family's entry-drawer POST surface: the landed config-write entry (test/gui-client-settings-config-write-payload.test.ts) joined the Settings view's config-set/config-unset pair, the composer, backlog-file, brief, budget, pause, stop-schedule, wake and role-config entries (all in PLANS-DONE.md ## Done) joined their controls, the enable-disable and notes/lessons entries (merged to main 2026-12-16) and the in-flight card-actions entry (test/gui-client-card-actions-payload.test.ts) joined theirs, the landed drawer-entry entry (test/gui-client-drawer-entry-payload.test.ts) joined the entry drawer's GET viewer and scoped the six drawer POST flows out as future candidates, and the pending model-check and abort-all entries plus the in-flight restart and reclaim entries join the banner's `Re-check now` act, the Roles card header's Abort all button and the build-stale alert's `Restart` and disk row's `Reclaim` acts — but the entry drawer's Save act, the dashboard's door to rewriting an open plan or bug in place, has no such join, and the drawer-entry entry's out-of-scope list names "entry-edit" among the six POST flows; the pins each cover a different half and no test joins them: the client's ask is pinned in test/gui-client-boot.test.ts's "entry-edit starts the form; entry-edit-save posts the edit unless the title is blank" pin, which drives scope.runAct("entry-edit-save", "plans:1") over a postAction stand-in that records the [path, body] ask but never invokes the done callback, and the same file's "entry-edit-save words an edited, unchanged and gone reply" pin fires the captured callback over hand-built reply literals ({ status: "edited", title: "B", committed: true } and siblings) with an empty-string uncommittedTail stub, pinning the wording self-referentially; the served side is pinned self-referentially in test/gui-endpoints.test.ts's "handleBacklogEdit rewrites the entry, answers gone for a stale title, 400s bad input, wakes nobody" and "handleBacklogEdit names a hold that survives the edit" pins over tmpdir seeds, which post hand-built bodies and deep-equal the served document against their own seeds; and no test feeds a recorded client ask into handleBacklogEdit or reads the Save flash off a served document — so renaming "/api/backlog-edit" in the run-act branch's postAction call leaves the recorded ask and the route table (src/gui/gui-routes.ts's "POST /api/backlog-edit") disagreeing with every suite green; renaming `status`, `title`, `committed` or `heldNote` in handleBacklogEdit's serve path degrades the flash with every suite green — the boot wording pin answers hand-built literals that move with the rename, the live pins read the served document's own fields, and no test reads the flash off the client's own ask; renaming `kind`, `position`, `title`, `newTitle` or `newBody` in the client's ask build or in the handler's body reads posts the wrong field into the edit with every suite green; a PLANS-DONE grep for "backlog-edit" finds 2 hits — the landed backlog-file seam entry's body, which names "the drawer's backlog-edit/cancel/retire/top/bottom POSTs" pinned in isolation and out of scope, and a docs-changes bullet quoting docs/invariants.md's backlog-edits release sentence — neither a seam join; a grep for "entry-edit-save" finds the two build entries that own the wording this entry joins — the heldNote toast entry ("`tumwater plan|bug --edit`, the TUI's Ctrl+E and the dashboard drawer's Save say when the edited entry is still held", whose body details the callback's heldNote segment and a gui-client-boot.test.ts pin calling the captured callback over a hand-built literal) and the unchanged-arm entry ("Backlog edits, part 2/2: the TUI and dashboard entry edits say when a save changed nothing") — and no gui-client-backlog-edit-payload test exists (the test/ payload-file listing finds none); the 400 guards (checkedEntryTarget's kind/position/title checks, the newTitle and newBody validations, bodyStructureProblem — pinned in gui-endpoints over hand-built bodies), the captured-title shift contract and the blank-title "Write a title first" guard (the boot pins' own subject), postAction's throw arm (apiFetch's non-2xx flashError path), the other five drawer POSTs (entry-cancel, entry-retire, entry-release, entry-top, entry-bottom through postEntryAction — future candidates the drawer-entry entry scopes out), the answer-record and mention actions, the CLI's `tumwater plan|bug --edit` pins, the docs-cli-steer-backlog-drawer docs measurement and the edit form's open/close lifecycle (startEntryEdit/stopEntryEdit/closeDrawer — the rig's recorders) stay pinned in isolation and out of scope; independent of the in-flight restart entry (test/gui-client-restart-payload.test.ts), of the in-flight reclaim entry (test/gui-client-reclaim-payload.test.ts), of the pending model-check entry (test/gui-client-model-check-payload.test.ts) and of the pending abort-all entry (test/gui-client-abort-all-payload.test.ts) — this entry creates test/gui-client-backlog-edit-payload.test.ts and edits no existing file, and no src behavior changes; anchors verified at main 71857bec — the run-act region's entry-edit-save branch in src/ui/gui/gui-client-run-act.ts (between // run-act:start and // run-act:end): entryRef parses the "plans:0" arg, the captured title reads entryEditing (entryEditing.key === arg ? entryEditing.title : undefined, returning on undefined), $("entryedittitle")/$("entryeditbody") carry the form's values, the blank-title guard flashes "Write a title first", and postAction("/api/backlog-edit", { kind: kindOf(file), position: index + 1, title, newTitle, newBody: bodyBox ? bodyBox.value : "" }, done) runs stopEntryEdit() and closeDrawer() then returns the edited wording "Edited “" + splitTitle(d.title).title + "” in " + entryFile(file) + (d.heldNote ? " — " + d.heldNote : "") + uncommittedTail(d), the unchanged wording "No change to “" + splitTitle(d.title).title + "” — " + entryFile(file) + " was not written", or ENTRY_GONE_TOAST "That entry was removed or moved — refreshed"; kindOf, entryFile, entryRef and ENTRY_GONE_TOAST are in-region helpers; handleBacklogEdit (readPostBody → checkedEntryTarget → the newTitle/newBody and bodyStructureProblem guards → tryEditEntry → respondBacklogWrite(res, root, kind, position, outcome, "Edit", "edited") / an unchanged sendJson / a refused badRequest / okGone) in src/gui/gui-backlog-commands.ts, re-exported from src/gui/gui-endpoint-commands.ts and routed as "POST /api/backlog-edit" in src/gui/gui-routes.ts; tryEditEntry's stripEntryStamp(collapseWhitespace(rawTitle)) title and CRLF-normalized trimmed body, its EditEntryOutcome's edited/unchanged/gone/moved/refused arms and the splice re-adding the entry's original stamp (src/backlog/backlog-write-edit.ts); respondBacklogWrite's 200 { ok: true, status, file, title, committed, heldNote? } with commitOperatorBacklogEdit answering false on a tmpdir root and heldNote via stillHeldNote(holdAt(...)) when the entry stays held (src/gui/gui-backlog-commands.ts); uncommittedTail's d.committed === false → ", but NOT committed to main (uncommitted in the checkout)" (src/ui/gui/gui-client-boot.ts's GUI_CLIENT_BOOT_JS) and the sibling test/gui-client-backlog-file-payload.test.ts's extraction of the real function text from GUI_CLIENT_BOOT_JS's source (/^\s*function uncommittedTail\(d\) \{[\s\S]*?\n\s*\}/m) — the new test evaluates that text into a function and injects it, keeping the tail the boot region's own; splitTitle's stamp split (src/ui/gui/gui-client-model.ts's view-model region) injected as the identity stand-in (t) => ({ title: t }) both boot pins use — the served titles carry no stamp; the rig pattern of test/gui-client-boot.test.ts's entry-edit pins (clientScope(["run-act"], ["runAct"], stands with the lastStatus, entryEditing, $ box, stopEntryEdit/closeDrawer, showFlash and splitTitle injection set — test/gui-client-boot.test.ts's rig drives the marked run-act region today) with the postAction stand-in's record-and-answer shape of test/gui-client-backlog-file-payload.test.ts (records { path, body }, answers from the served map while calling the client's okMsg callback into the showFlash recorder); the serve pattern of test/gui-endpoints.test.ts's handleBacklogEdit pins (captureJson((res) => handleBacklogEdit(fakeReq(JSON.stringify(body)), res, root))); fakeReq/captureJson (test/fakes/fake-res.ts); tmpdir/writeBacklogFile's { heading, body } section seed (test/fixtures/repo-fixtures.ts); queuedTexts (test/helpers/queued-prompts.ts); clientRegion (test/helpers/gui-client-scope.ts); and the served-document oracle the seed gives — the gui-endpoints pins' own shapes ({ ok: true, status: "edited", file: "PLANS.md", title: "p2", committed: false }, the unchanged and gone shapes, heldNote matching /^still held \[blocked: refused\]/) and the disk oracle "### p2 (planned 2026-12-16 by plan)\n\nl1\n\nl2" — values the seed wrote or the handler served, never recomputed through the code under test)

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
