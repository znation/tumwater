# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the ACP `/status` answer the `Last merges:` section plans/paseo-acp.md's command table promises — the table's `/status` row promises "Team liveness, roles running/sleeping/paused, today's spend vs cap, inbox, open questions, last merges" and the part that built the table named the same reads in its approach, but `statusText` in src/acp/acp-commands.ts never made the last read: an ACP client operator asking `/status` — the command docs/paseo.md documents and the Paseo smoke check drives — sees the team's liveness, the running-role count, today's spend, the inbox, the open questions and the merge queue's depth, but not what the team last merged, and the row's phrase has stayed unfulfilled since the part merged while the `tumwater_status` tool entry added the same read to the Paseo agent tool surface and its plan explicitly scoped the ACP surface out of its reach — the fix appends, after the `Merge queue:` line, a `Last merges:` section over the shared `readEvents` tail scan at the 2000-event tail the merged-owner lookup `mergingRoleOf` uses, listing the newest three `merged` events newest-first as `<shortSha(commit)> — <summary>` lines — the shape the tool's merged rows print — or the single line `Last merges: none yet.` when the log holds no merged event, and corrects the three records that describe the surface: the COMMANDS table's `status` row and docs/paseo.md's `/status` row, which name neither the merge queue nor last merges, and plans/paseo-acp.md's row, which never named the merge-queue line the surface shipped — so an ACP client reads the team's recent merges in the same answer as its liveness and spend (planned 2026-12-23 by the plan role; standalone — no sibling series; no file shared with the merged `tumwater_status` tool's files — src/paseo/paseo-tools.ts and test/paseo-tools.test.ts — this entry takes src/acp/acp-commands.ts, test/acp-commands.test.ts, test/acp-server.test.ts, docs/paseo.md and plans/paseo-acp.md; the two surfaces now answer the same read shape from their own code, and a shared helper, if one is wanted, is the dedupe role's call; `statusText` stays pure — the section is the handler's append, so its direct unit shapes are untouched — and the event read rides no deps seam, so the command tests' recorded calls stay readStatus-only; re-read statusText, the COMMANDS row, the two whole-reply pins, the tool's last-merges read and the spec row at implementation time because main moves)

**Goal.** The ACP command table's `/status` row (plans/paseo-acp.md) promises the answer carries "last merges", and the part that built the table — the done "Paseo ACP, part 6b/10" record's approach — named the same reads, but the shipped `statusText` never made that read and instead shipped the merge-queue-depth line no record names. An ACP client operator asking `/status` — the command docs/paseo.md documents and the Paseo smoke check drives — cannot see what the team last merged: the answer shows liveness, roles, spend, inbox, questions and the depth of the waiting queue, but not the team's recent output. The `tumwater_status` tool entry — merged — added the same read to the Paseo agent tool surface, and its plan explicitly left the `/status` row's "last merges" phrase to this surface — this entry is that follow-up: the ACP answer gains a `Last merges:` section in the same shape, and the three records that describe the surface are corrected to describe it.

**Approach.** The handler appends; `statusText` stays pure. (1) `statusHandler` in src/acp/acp-commands.ts appends, after `statusText(await deps.readStatus(ctx.root))`, the section a new module-private named helper returns: `readEvents(ctx.root, 2000)` from src/events/event-read.ts — the 2000-event tail `mergingRoleOf` reads for merged-owner lookups (its `MERGED_EVENT_TAIL` const is module-private; the helper spells the literal with a comment naming the precedent, no export needed — the rule the tool's merged comment spells) — reversed newest-first, filtered to the events whose `type` is `"merged"` and whose `commit` is a string, and cut to the newest three — the same reverse, filter and cut the merged `tumwater_status` tool's last-merges read applies (src/paseo/paseo-tools.ts's `statusText`, whose comment names the same precedent; the log's file order is log order, so the reverse keeps equal `ts` stamps in the log's order, as the tool's and the lookup's do); when at least one survives the text gains a `Last merges:` line followed by one `<shortSha(commit)> — <summary>` line per merge — `shortSha` from src/text/format.ts, the 8-character abbreviation the Failures view's merged rows use — and when none survives, the single line `Last merges: none yet.`. The line order: the section is last, after `Merge queue:` — the spec row's order ends with last merges. (2) The event read rides no deps seam: `readEvents` is a pure (root, limit) read, the handler calls it directly, `fakeDeps` records only `readStatus`, and a root whose events log is missing or unreadable scans to `[]` — `readEvents`'s own guard — and answers `none yet.`, which is also what the existing fake-root pin answers. (3) The three records: the COMMANDS table's `status` row `description` in src/acp/acp-commands.ts — the string `helpText` and the composer's `available_commands_update` render, today "team liveness, roles, spend, inbox, open questions" — names the merge queue and last merges; docs/paseo.md's `/status` table row, which carries the same wording today, does the same; and plans/paseo-acp.md's `/status` row names the merge-queue depth beside last merges, so the record describes what the surface answers. No other surface changes: the dashboard's Merge queue card, `tumwater status`'s header and the Paseo plugin's own status keep their renders, the ACP turn's JSON-RPC shape is unchanged — only the answer's text grows — and no other command's reply changes.

**Files touched.** src/acp/acp-commands.ts (the `statusHandler`, the new private helper, the `readEvents` and `shortSha` imports, the COMMANDS table's `status` row description); test/acp-commands.test.ts (the `/status renders the snapshot's own figures` arm's expected reply gains the trailing line, plus new arms seeding merged events); test/acp-server.test.ts (the `/status` chunk's expected array gains the trailing line); docs/paseo.md (the `/status` row); plans/paseo-acp.md (the `/status` row). No help-text file, operator-guide or docs/cli.md edit — docs/cli.md's `acp` row documents the surface's transport and feed, never `/status`'s answer content, the operator guide never names the command, and `/help`'s text derives from the COMMANDS row this entry updates, so it follows automatically.

**Acceptance criteria.** Given an initialized repo (initializedRepo, test/fixtures/repo-fixtures.ts): (1) with no merged events logged, an ACP `/status` answer — driven through `runAcpCommand("/status", ...)` over fake deps whose root holds no events log — ends with the line `Last merges: none yet.` after the `Merge queue:` line, and the six existing lines print unchanged — the existing whole-reply deep-equal updated to the seven-line shape, and the recorded calls still exactly `["readStatus:/repo"]`, the event read riding no seam; (2) with merged events logged through `logEvent` (src/events/events.ts) in a known order — `{source: "feature", type: "merged", commit: <40-hex sha>, summary: <text>}` — the answer carries a `Last merges:` line followed by the three newest-logged merges' `<first-8-chars> — <summary>` lines, the newest-logged first and not the oldest-logged one; (3) the direct `statusText` unit shapes — down, capless, free and singular — pass unchanged: `statusText`'s signature and output are untouched; (4) the `/help` reply's `/status` line names the merge queue and last merges — the line derives from the updated COMMANDS description — and the existing availableCommands pins, which check names, stay green; (5) docs/paseo.md's `/status` row names the merge queue and last merges, and plans/paseo-acp.md's `/status` row names the merge-queue depth beside last merges.

**Anchors verified at main f4cdc4364.** The command surface — `statusHandler`, `statusText`, the COMMANDS table's `status` row and `helpText` in src/acp/acp-commands.ts; the implemented precedent — the merged `tumwater_status` tool's last-merges read in src/paseo/paseo-tools.ts's `statusText` (the reverse-filter-slice shape, the `Last merges:` lines and the 2000-event tail comment); the event read — `readEvents`'s missing-log guard and `mergingRoleOf`'s 2000-event `MERGED_EVENT_TAIL` in src/events/event-read.ts, `logEvent` and the `merged` event's "carries commit and summary" comment in src/events/events.ts; the merge-row render — `pushMergedSection`'s `${shortSha(c.commit)} — ${c.summary}` lines in src/failure/failure-render.ts and `shortSha`'s 8-character slice in src/text/format.ts; the pins — the `/status renders the snapshot's own figures` and `statusText keeps the down, capless, free and singular shapes distinct` tests in test/acp-commands.test.ts, the `/status` chunk's array in test/acp-server.test.ts, the name-only availableCommands checks in both, and test/docs-paseo.test.ts's name-only command-table check; the records — plans/paseo-acp.md's command-table `/status` row and docs/paseo.md's `/status` row; the fixtures — `initializedRepo` and `acpRepo` in test/fixtures/repo-fixtures.ts; the part record — the done "Paseo ACP, part 6b/10" record in PLANS-DONE.md, whose approach named last merges among `/status`'s reads.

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
- 2026-12-19 (clean role): the fakes catalog's pin covers 3 of its 12 modules —
  test/fakes-catalog.test.ts exercises only transient, time and log; process.ts has never been
  pinned there (it rides test/fixtures/doctor-fixtures.ts into the doctor tests), and the model
  shims, gh, command runner, fake-res and session-record are exercised through their consumer
  tests. The confirm-families guidance fragment (landed 05a6ba364) and the catalog test's header
  both claimed the pin covered every module; the clean role reworded both to name what the pin
  covers. For coverage: extending the catalog pin to the remaining nine modules — one contract
  test each, per the fragment's grow-the-family rule — is the open gap; the 2026-10-04 landing
  (8bce70cb1) shipped process.ts unpinned from the start.
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
