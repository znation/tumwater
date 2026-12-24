# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the `tumwater_status` Paseo agent tool the roles-running count and the last merges plans/paseo-plugin.md's tool table promises — the tool another provider's agent calls when the plugin opens it on a team's checkout answers the team's state, branch, open questions and today's spend from the `snapshotForStatus` the dashboards read, but the spec's `tumwater_status` row promises "The team's state, branch, roles running, today's spend, open questions, last merges, in a few lines" — and the tool never made the two promised reads: the agent cannot see how many roles are actually running (the ACP `/status` line already prints `Roles: <n> of <m> running.` from the snapshot's own `roles` rows, which the tool already holds), nor what the team last merged (every merge appends a `merged` event — carrying `commit` and `summary` — through `logEventBestEffort` in src/merge/merge-to-main.ts, and the Failures view already renders those events as `<shortSha> — <summary>` lines), so an agent deciding whether to file work sees the money and the branch but neither the team's working state nor its recent output — the fix adds a `Roles: <running> of <total> running.` line after the Branch line, counting the snapshot roles' `running` flags with the ACP statusText's exact wording and comparison, and a `Last merges:` section over the shared `readEvents` tail scan at the 2000-event tail the merged-owner lookup `mergingRoleOf` uses, listing the newest three merged events newest-first as `<shortSha(commit)> — <summary>` lines in the Failures view's merged-row shape, or the single line `Last merges: none yet.` when the log holds no merged event — so an agent reads the team's working state and recent merges in the same few lines as its spend (planned 2026-12-23 by the plan role; standalone — no sibling series, and the only entry `## Planned` holds right now; no docs, help or guide edit — docs/cli.md's "Point other agents at the team" row documents the four tools' `{contract, text, isError}` shape and never the status tool's content lines, the operator guide never names the tool, and the spec table this entry fulfils needs no correction; the ACP `/status` surface's own spec row's "last merges" phrase stays with that surface and is out of scope here; re-read statusText, the snapshot's roles rows and the tool test at implementation time because main moves)

**Goal.** `tumwater_status` is one of the four agent tools the Paseo plugin hands an agent another provider opens on a team's checkout (plans/paseo-plugin.md's "Other agents in the same repository"): it answers the team's state, branch, open questions and today's spend, so the agent can read whether the team is up and what it costs. The spec's table row for the tool promises two more reads it never made — "roles running" and "last merges" — so the agent cannot see how many roles are actually working, nor what the team last merged: it decides whether to file work without knowing whether the team is busy or what it just landed, and the operator's phone-side agent sees the same gap. The tool gains both reads from data it already stands on: the snapshot's `roles` rows (the same rows the ACP `/status` line counts) and the `merged` events the merge path writes to the event log (the same events the Failures view lists).

**Approach.** One function's text grows; no new module and no edit outside src/paseo and its test. (1) `statusText` in src/paseo/paseo-tools.ts gains a Roles line after the Branch line: `Roles: <running> of <total> running.`, where `<running>` counts the `snap.roles` rows whose `running` flag is `true` and `<total>` is `snap.roles.length` — the same count, the same `=== true` comparison and the same wording the ACP `statusText` prints (src/acp/acp-commands.ts), always printed, zero included (a fresh init reads `Roles: 0 of <n> running.`; `running` is optional on `RunnerState`, so an unset flag reads as not running). (2) The same function gains a last-merges read: `readEvents(root, 2000)` from src/events/event-read.ts — the stat-cached backwards tail scan; 2000 is the tail size `mergingRoleOf` reads for merged-owner lookups, the family's precedent for finding recent `merged` events (its `MERGED_EVENT_TAIL` const is module-private; the tool spells the literal with a comment naming the precedent, no export needed) — filtered to the events whose `type` is `"merged"` and whose `commit` is a string, reversed newest-first (the same reverse `mergingRoleOf` applies to the same tail; the log's file order is log order, so equal `ts` stamps keep the log's order without a sort), and cut to the newest three; when at least one survives, the text gains a `Last merges:` line followed by one `<shortSha(commit)> — <summary>` line per merge — `shortSha` from src/text/format.ts, the 8-character abbreviation the Failures view's merged rows use, and the `summary` string the merge path's `logEventBestEffort` always writes — and when none survives, the single line `Last merges: none yet.` (3) The line order otherwise stands: Team state, Branch, Roles, Open questions, Today's spend, Last merges. No other surface changes — the ACP `/status`, the dashboards and `tumwater status` keep their own renders, and the tool's `{contract, text, isError}` contract is unchanged: only its text grows. No src/events, src/status, src/failure or src/runner edit — every read the tool adds is a call into an existing export.

**Files touched.** src/paseo/paseo-tools.ts (the `statusText` function, plus the `readEvents` and `shortSha` imports); test/paseo-tools.test.ts (the `tumwater_status` test's new arms). No docs, help-text, guide or spec edit, and no other test file — the two pins that read the tool's text assert inclusion only (test/paseo-tools.test.ts's `Team state:` arm and test/docs-cli-paseo.test.ts's `/Team state:/` match), so they stay green unchanged.

**Acceptance criteria.** Given an initialized repo (initializedRepo, test/fixtures/repo-fixtures.ts): (1) with no seeded runs, `runPaseoTool("tumwater_status", root, undefined)` answers `isError: false` with a line matching `Roles: 0 of <n> running.` — n the snapshot's enabled-role row count — and the line `Last merges: none yet.`; (2) with one role's RunnerState seeded through `freshRunnerState` + `saveRunnerState` (src/runner/runner-state.ts, the shape test/merge-slot.test.ts seeds) carrying `running: true`, the Roles line reads `Roles: 1 of <n> running.` — the running count exact, the total the seeded catalog's; (3) with four `merged` events logged through `logEvent` (src/events/events.ts) in a known order — `{source: "feature", type: "merged", commit: <40-hex sha>, summary: <text>}` — the text carries a `Last merges:` line followed by the three newest-logged merges' `<first-8-chars> — <summary>` lines, the newest-logged first, and not the oldest-logged one; (4) the existing answer's facts stand — the Team state, Branch and Today's spend lines still print, and the not-a-checkout and bad-input arms are untouched.

**Anchors verified at main e526e01b2.** The tool — `statusText`, `PASEO_AGENT_TOOLS` and `runPaseoTool` in src/paseo/paseo-tools.ts (its `snapshotForStatus` and `usd` imports already ride the file); the snapshot — `snapshotForStatus` in src/status/status-data.ts and `StatusSnapshot.roles: StatusRoleRow[]` in src/status/status-types.ts (the `InboxSnapshotFields` extension `StatusSnapshot` now carries is inbox-only and leaves `roles` intact), `RunnerState.running?: boolean` in src/runner/runner-state-types.ts; the ACP precedent — `statusText`'s `Roles: ${running} of ${s.roles.length} running.` line and its `r.running === true` filter in src/acp/acp-commands.ts; the event read — `readEvents` and `mergingRoleOf`'s 2000-event `MERGED_EVENT_TAIL` in src/events/event-read.ts, `logEvent` and the `merged` event's "carries commit and summary" shape in src/events/events.ts, the merge path's `logEventBestEffort(ctx.root, { source, type: "merged", commit, summary })` in src/merge/merge-to-main.ts; the merge-row render — `pushMergedSection`'s `- ${shortSha(c.commit)} — ${c.summary}` lines in src/failure/failure-render.ts and `shortSha`'s 8-character slice in src/text/format.ts; the seeding shape — `freshRunnerState`/`saveRunnerState` (imported by test/merge-slot.test.ts) and `initializedRepo` in test/fixtures/repo-fixtures.ts; the pins — the `tumwater_status answers the snapshot's facts` test in test/paseo-tools.test.ts and the `/Team state:/` match in test/docs-cli-paseo.test.ts's tool arm; the spec row — plans/paseo-plugin.md's "Other agents in the same repository" table's `tumwater_status` row.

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
