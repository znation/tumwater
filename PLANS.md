# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP's `/pause`, `/resume` and `/abort` the role lists the CLI's marker commands take — and `/abort` the `all` form `/wake` already carries (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the pending `/wake in <duration>` entry — both take src/acp/acp-commands.ts, test/acp-commands.test.ts and docs/paseo.md, but at disjoint hunks: that entry's wake row, `wakeHandler` and `wakeRoles` dep, this entry's three rows, the three handlers and one new dep — the shared files meet only at adjacent table and dep lines, so the two rebase in either order; anchors verified at bc6b1ea8f, main's tip; touches src/acp/acp-commands.ts test/acp-commands.test.ts test/acp-backlog-commands.test.ts docs/paseo.md)

**Goal.** The CLI's marker commands take role lists — `pause --role <id>[,<id>...]`,
`resume --role <id>[,<id>...]` and `abort --role <id>[,<id>...]` or `--all` (cmdAbort,
src/cli/cli-operator-commands.ts: one marker write per role; `--all` rides operator-intent's
`requestAbortAll`, one marker per enabled runner) — and the dashboard offers per-role pause and
abort arms plus an Abort all button, but ACP's three sibling handlers each take exactly one role:
`pauseHandler` throws "pause takes one role" on more than one role word, `resumeHandler` throws
"resume takes one role" past one, and `abortHandler` throws "abort takes one role id" unless the
rest is exactly one word — while `/wake` on the same surface already takes `<role…>|all`. A Paseo
agent steering the team — "pause feature and bugfix while I review", "abort the stuck runs of
director and qa" — can do the first two only by repeating the command per role, and has no
whole-team abort at all: the nearest ACP form, `/stop`, stops the team instead of killing in-flight
runs and letting them back off. The cores already exist — the `pauseOneRole`, `resumeOneRole` and
`abortRole` deps over pauseRole/resumeRole/requestAbort, and `requestAbortAll` exported for the
whole team — the gap is the three handler forms and the one missing dep, not the product's ability
to abort many roles.

**Approach.** Widen the three handlers to role lists mirroring `/wake`'s form and the CLI's
semantics: resolve every role word through `resolveRoleWord` before any marker write (the
`wakeHandler` Promise.all shape), then loop the per-role cores.

- `/pause [<role…>] [for <duration>]`: keep the `for`-index parse; `pauseOneRole` per role with
  the same parsed deadline; no role words keeps the team-wide `pauseEveryone` path and today's
  answer. The reply names every resolved role and its outcome (paused vs already paused),
  carrying the same `for <duration> — it resumes automatically.` clause when timed.
- `/resume [<role…>]`: `resumeOneRole` per role; the no-arg team-wide answers are unchanged. The
  reply names each role and whether its pause was lifted.
- `/abort <role…>|all`: `all` calls a new `abortAllRoles: (root: string) => RequestResult` dep —
  added to `TeamControlDeps` and wired in `defaultTeamControlDeps` to operator-intent's
  `requestAbortAll`, in the same import block that carries `requestAbort` — answering its message
  or its error; otherwise `abortRole` per role in order, the first refused result's error being
  the reply (cmdAbort's fail-fast order), else one summary naming the aborted roles. Bare
  `/abort` refuses with a usage sentence naming role ids or `all`, the shape of `wakeHandler`'s
  "wake needs role ids or `all`".
- Neither `/pause` nor `/resume` gains an `all` keyword — their team-wide form is the no-arg
  command, as on the CLI, where `--all` exists only on `abort`.
- Update the three COMMANDS rows' `inputHint`/`description` (`/pause [<role…>] [for <duration>]`,
  `/resume [<role…>]`, `/abort <role…> | all`) and the matching docs/paseo.md table rows.

**Acceptance criteria.**

1. `/pause feature bugfix` records a `pauseOneRole` call for each named role with no deadline and
   returns a reply naming both; `/pause feature bugfix for 30m` hands both calls the deadline
   parsed from `30m` and the reply carries the timed clause; `/pause` with no role words still
   takes the team-wide path and answers exactly as today.
2. An unknown role word refuses before any write: `/pause feature bogusrole` answers
   `resolveRoleWord`'s existing unknown-role wording and records no `pauseOneRole` call — the same
   holds for `/resume` and `/abort` lists.
3. `/resume feature bugfix` records `resumeOneRole` for each named role and names both in the
   reply; the no-arg `/resume` answers "The team runs again." / "The team was not paused."
   unchanged.
4. `/abort feature bugfix` records `abortRole` for each role in order and returns a reply naming
   the aborted roles; when one role's core refuses, the reply is that refusal's error and the
   earlier role's marker write stands (the CLI's order); bare `/abort` refuses with the usage
   sentence above.
5. `/abort all` calls `abortAllRoles` and answers its message, or its error when refused; the
   production wiring names `requestAbortAll`, so a live team gets one abort marker per enabled
   role in one request — the CLI `abort --all` behavior.
6. The existing pins hold: test/acp-commands.test.ts's "/pause pauses the team, one role, or both
   timed", "/pause with an unknown role answers the CLI's wording and pauses nothing", "/resume
   lifts the team marker or one role" and "/abort aborts one role; a refused core's error is the
   reply" pass unchanged — the single-role and team-wide behavior is this change's baseline, not
   its rewrite.
7. The three COMMANDS rows and docs/paseo.md's matching rows state the new forms; test/
   docs-paseo.test.ts's "docs/paseo.md names every command the table registers" still passes — no
   command name changes.

**Out of scope** (already carries the capability, or another entry owns it): no CLI or dashboard
change — `cmdAbort`'s `--role` list and `--all`, `pause`/`resume`'s `--role` lists and the
dashboard's per-role and Abort all arms exist; no `/wake` change (the pending entry owns that row,
handler and dep); no `tumwater guide` or docs/cli.md edit — a grep finds no `/abort`, `/pause` or
`/resume` in src/operator/operator-guide.ts, the guide naming CLI verbs, not ACP forms; no
plans/paseo-acp.md edit — the historical design record, which test/docs-paseo.test.ts never reads
(it reads docs/paseo.md and the source table).

**Independence and dedupe.** Standalone — no sibling series, and no `requires` clause names this
surface. Greps at bc6b1ea8f, each classified: a PLANS-DONE.md grep for "abort" finds only the
dashboard abort-all GUI records (the abort-all-payload and abort-all-wiring entries, done
2026-12-19, both scoping the GUI surfaces), none taking the ACP command table; a repo grep for
"takes one role" finds only src/acp/acp-commands.ts's three throws, no doc, plan or test naming
them; `abortAllRoles` finds zero lines, so the new dep name collides with nothing; the
pending-plans block's one entry is the `/wake in <duration>` plan, whose wake row, `wakeHandler`
and `wakeRoles` dep this entry does not touch. test/acp-backlog-commands.test.ts's full
`TeamControlDeps` fake gains the one new member (a compile-level addition, no behavior change);
the docs-cli-acp and docs-paseo stubs cast through `as unknown as TeamControlDeps`, and the
redeploy family's `fakeDeps` belongs to `RedeployDeps` — neither breaks.

### Give the ACP `/wake` the `in <duration>` scheduled form its sibling `/stop` in the same command table already carries — a Paseo agent, or the operator through Paseo, can schedule a role's wake for a time instead of only waking it now, over `requestWake`'s existing `inMs`, the marker and the scheduled confirmation the CLI's `wake --in` and the dashboard's Wake-later menu already produce, widening the `wakeRoles` control dependency to carry the duration (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the in-flight `wake --cancel --expect-id` entry, which takes the wake modules and the wake CLI/help/docs surfaces — this entry takes src/acp/acp-commands.ts, test/acp-commands.test.ts and docs/paseo.md's `/wake` row, none of which that entry touches; anchors verified at main's tip 8a7ac7bd5)

**Goal.** The ACP `/wake <role…>|all` — the slash command a Paseo agent or the operator through Paseo runs to end a role's sleep — wakes roles immediately only, while the ACP `/stop [in <duration>]` in the same command table schedules the stop for later, and the CLI's `wake --in <duration>` and the dashboard's "Wake later…" menu both schedule a wake. A Paseo agent that wants a role to wake at a time, not now, therefore has no surface for it and must drop to the CLI. The core already carries the whole capability: `requestWake(root, roles, inMs?)` (src/operator/operator-intent.ts) writes the scheduled marker when `inMs` is positive and returns the scheduled confirmation ("wake scheduled for … — wakes in …") verbatim, and the ACP's own `/stop` arm already parses a duration the same way — `parseDurationFlag`, `failOverDurationCap` and `PAUSE_FOR_MAX_MS` are imported in src/acp/acp-commands.ts. The fix adds the `in <duration>` suffix to the `/wake` arm and widens the `wakeRoles` control dependency to carry it.

**Approach.** Mirror the `/stop` arm's duration handling in `wakeHandler` (src/acp/acp-commands.ts): when the argument list ends in `in <duration>` — a trailing `in` token plus one duration token; a role id is never `in` and `all` is the whole-team keyword, so the suffix is unambiguous — parse it with `parseDurationFlag("wake in", …)` and cap it with `failOverDurationCap("wake in", …, PAUSE_FOR_MAX_MS)` exactly as the `/stop` arm does (through the file's `withCliWording`), resolve the leading role words (or `all`) as today, and pass the duration to the wake dependency. Widen `TeamControlDeps.wakeRoles` from `(root, roles) => string` to `(root, roles, inMs?) => string` and wire `defaultTeamControlDeps` to `requestWake` itself — whose signature already matches — so the immediate arm is unchanged and the scheduled arm rides the same core. No new marker logic and no new confirmation wording: `requestWakeOutcome`'s scheduled message is what the arm answers. docs/paseo.md's `/wake` row gains the `in <duration>` form beside "wake roles now".

**Files touched.** src/acp/acp-commands.ts test/acp-commands.test.ts docs/paseo.md

**Acceptance criteria.**
- Given a Paseo session, `/wake feature in 45m` answers the scheduled-wake confirmation `tumwater wake --in 45m --role feature` prints ("wake scheduled for feature — wakes in 45m — …"), and a scheduled wake marker for feature exists on disk with its deadline 45 minutes after the call.
- `/wake feature` and `/wake all` with no duration answer the immediate confirmation and the roles' wakes take effect at once — the existing `/wake` pins stay green.
- `/wake feature in 0`, `in -5`, `in abc` and `in 100d` each refuse with the CLI's duration or 90-day-cap wording and leave the pending-wake set unchanged.
- docs/paseo.md's `/wake` row names the `in <duration>` form beside "wake roles now".

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs — the worktree dist is stale at slot setup), then node scripts/check-permit.mjs node dist/test/test-runner.js over the backlog structure tests (backlog-structure backlog-stamps live-archive-duplicates live-bug-duplicates live-planned-duplicates merge-stray-placeholders plans-citations stray-placeholders); the mutation check is the duration arm — dropping the `inMs` pass in `wakeHandler` must redden the new scheduled pin, restore green; run the check after the last edit, backlog files included.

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
