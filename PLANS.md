# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet.

### Give the dashboard entry drawer the release control its CLI twin already carries for a Needs-review-held entry — `tumwater plan|bug --release <n>` lifts a Refused or a Needs-review note (docs/cli.md's `--release` clause; `liftRefusal` in src/backlog/backlog-release.ts drops the entry's Refused notes first and its Needs-review notes when it carries none — an awaiting-recurrence bug's bugfix wait being a Needs-review line), but the drawer's release button renders only for a Refused entry: `handleBacklog`'s payload carries `refused` and nothing else hold-shaped (src/gui/gui-backlog-endpoints.ts), and the drawer paints "Clear refusal and retry" only when `d.refused` is true (src/ui/gui/gui-client-drawer-entry.ts) — so a plan parked by the feature role's too-large or convergence note, or a bug waiting for its next failure, shows its hold note in the drawer body with no control that lifts it, and the operator must leave the dashboard to run the CLI verb, while the merged plan that built the "Waiting for the next failure" hold scoped the drawer's Release button out as its own plan later — the fix gives the entry payload the hold a release would lift, paints the release button for a Needs-review-held entry beside the refused one with a label and hover tip naming the effect and who acts next, words the release toast from the `lifted` kind the server already returns (the endpoint's lift, wake and held-note behavior is untouched — it already lifts both note kinds), and corrects the docs/cli.md Steer-row clause and its verbatim pin, so an operator steering from the dashboard lifts a parked entry the same way they lift a refused one (planned 2026-12-23 by the plan role; standalone — no sibling series; ## Planned holds no other entry — the ACP `/status` Last merges entry merged during this run's planning and the placeholder returned; no file shared with that entry's built change — src/acp/acp-commands.ts, docs/paseo.md, plans/paseo-acp.md and the ACP tests — this entry takes src/backlog/backlog-release.ts, src/gui/gui-backlog-endpoints.ts, src/ui/gui/gui-client-drawer-entry.ts, src/ui/gui/gui-client-run-act.ts, docs/cli.md and the gui, drawer, run-act, boot and docs-cli test files named below; the release endpoint, its routes, the CLI's release verbs and every role prompt are untouched — only the entry payload, the button's render condition and the two toast arms change; re-read liftRefusal, the payload, the button line, the toast arms, the deepEqual pins and the docs clause at implementation time because main moves)

**Goal.** An operator steering from the dashboard can lift every hold `tumwater plan|bug --release <n>` lifts, from the entry drawer itself: the drawer's release control appears for a Refused entry exactly as today, and now also for an entry parked by a Needs-review note — the feature role's too-large or convergence hold, a final-round rejection, or a bug's wait for its next failure — with a label and hover tip naming the effect and who acts next, and a success toast naming the note kind the release removed. Before: the button renders only for a Refused entry, a parked entry's drawer shows the note with no control, and the operator has to leave the dashboard to run the CLI. The release endpoint's behavior is unchanged — it already lifts both note kinds, returns `lifted`, sends `heldNote` when another hold remains, and wakes the pickup role only when none does.

**Approach.** The endpoint is untouched; the payload, the button and the toasts widen. (1) src/backlog/backlog-release.ts gains one export beside `liftRefusal`: `liftableHoldOf(body: string): LiftableHold | null` — the kind a release would lift from a body, the refused-first order `liftRefusal`'s splice applies, reading `refusalNote` and `needsReviewNote` (both exported from src/backlog/backlog-eligibility.ts; `liftRefusal` keeps its line-based splice unchanged, and the helper's doc comment names it as the order's precedent). (2) `handleBacklog` in src/gui/gui-backlog-endpoints.ts adds `liftableHold: liftableHoldOf(entry.body)` beside `refused`, which stays — an existing contract field the payload pins read. (3) `refreshEntry` in src/ui/gui/gui-client-drawer-entry.ts paints the release button when the payload says a release would lift something: a `refused` payload keeps today's button, label "Clear refusal and retry" and `releaseTip` verbatim; a `liftableHold === "needs-review"` payload paints the twin at the same `data-act='entry-release'` key — label "Clear the hold and retry", and a tip in `releaseTip`'s shape: "A Needs-review note parks this <noun> (see the note below), so no role will pick it up. This removes the note so <feature|bugfix> takes it again." The questions/done/fixed/answered arms keep painting no release button, and a blockedBy- or with-director-held entry (no note line) keeps painting none. (4) The `entry-release` arm in src/ui/gui/gui-client-run-act.ts reads the `lifted` kind the server already returns: the `released` toast keeps today's sentence when `lifted` is `"refused"` or absent — the boot pins' stand-in answers carry no `lifted`, so the default keeps them green — and reads "Cleared the Needs-review hold on \"<title>\" in <FILE> — <role> will take it again" for `"needs-review"`, the `heldNote` and `uncommittedTail` tails unchanged; the `not_refused` toast reads "That entry carries no Refused or Needs-review note — refreshed". (5) docs/cli.md's Steer-row clause "the dashboard's plan/bug drawer offers the same release on a refused entry" names the refused or Needs-review-held entry, and test/docs-cli-steer-backlog-drawer.test.ts's verbatim quote of it follows. No route, handler, CLI or role-prompt change: handleBacklogRelease's lift, wake and `not_refused` shapes are exactly today's.

**Files touched.** src/backlog/backlog-release.ts (`liftableHoldOf`); src/gui/gui-backlog-endpoints.ts (the payload field and the import); src/ui/gui/gui-client-drawer-entry.ts (the button's render condition, the needs-review label and tip); src/ui/gui/gui-client-run-act.ts (the two toast arms); docs/cli.md (the Steer-row drawer clause); test/gui.test.ts (the three `/api/backlog` deepEqual pins gain `liftableHold`); test/gui-client-drawer-entry-payload.test.ts (its payload type gains the field; a needs-review-held seed arm paints the button, the plain arm's no-button pin stays); test/gui-client-drawer.test.ts (the "the entry drawer offers Clear refusal and retry only on a refused entry" pin widens to the refused-or-needs-review shape and gains a needs-review arm); test/gui-client-entry-actions-payload.test.ts (a `lifted: "needs-review"` arm joins "entry-release's recorded asks drive handleBacklogRelease across the refused, still-held, not_refused and gone arms"; the not_refused toast pin follows the new wording); test/gui-client-boot.test.ts (only the toast-wording pin, if the absent-`lifted` default leaves the post-shape and held-note pins untouched); test/docs-cli-steer-backlog-drawer.test.ts (the quoted clause). No change to the release endpoint, its routes, the CLI verbs or the role prompts.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) seeded as below: (1) `liftableHoldOf` answers `"refused"` for a body carrying both a Refused line and a Needs-review line (the refused-first order), `"needs-review"` for a Needs-review line alone — a bugfix wait included — and `null` for a body carrying neither; a body mentioning the words mid-line answers `null` (the line-prefix rule). (2) `handleBacklog` over that root answers the needs-review-held plan and the awaiting-recurrence bug with `liftableHold: "needs-review"` and `refused: false`, a refused entry with `liftableHold: "refused"`, and an eligible entry with `liftableHold: null` — the existing deepEqual pins updated to the added field, their `refused` values unchanged. (3) The drawer on the needs-review-held plan paints `data-act='entry-release'` with the label "Clear the hold and retry" and a tip naming the note and the role that takes it again; on the refused entry today's button, label and tip paint verbatim; on an eligible entry, on a blockedBy-held entry and on the questions/done/fixed/answered arms no release button paints (the existing doesNotMatch pins, the new blockedBy arm). (4) Clicking the drawer's release on the needs-review-held entry posts `/api/backlog-release` with the same `{ kind, position, title }` body the refused arm posts, the served release removes the note line, wakes the pickup role (the existing wake pin) and the painted toast reads "Cleared the Needs-review hold on …" naming the file; a served `lifted: "refused"` or absent answer keeps today's "Cleared the refusal …" sentence; a still-held answer still names the hold in place of the role; the `not_refused` toast names both note kinds. (5) docs/cli.md's Steer row names the drawer's release on a refused or Needs-review-held entry, and the docs-cli-steer-backlog-drawer quote test passes on the new clause.

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the note-line shapes role-guidance.ts's Needs-review prefix and the bugfix wait's wording define, the label, tip and toast strings this entry adds, and the served payload's fields — never from calling `liftableHoldOf` or the client's own render to compute them. One plausible bug per side the pins must catch: the drawer's render condition inverted (a needs-review payload paints no button) fails the drawer's paint pin, and the `lifted` branch flipped (a needs-review release toasted as a refusal) fails the entry-actions toast pin.

**Anchors verified at main 92b550183.** The release core — `liftRefusal`'s refused-first order, the `LiftableHold` type, `tryReleaseEntry`'s `lifted` extra and `liftedNotePhrase` in src/backlog/backlog-release.ts; `handleBacklogRelease`'s released/not_refused arms, `respondBacklogWrite`'s `heldNote` and the hold-null wake in src/gui/gui-backlog-commands.ts. The note readers — `refusalNote`, `needsReviewNote`, `isNeedsReviewNoteLine`, `entryHoldAgainst`'s needs-review and awaiting-recurrence arms, `holdMark` and `stillHeldNote` in src/backlog/backlog-eligibility.ts. The surfaces — `handleBacklog`'s `{ title, body, refused }` sendJson and its `refusalNote` import in src/gui/gui-backlog-endpoints.ts; `refreshEntry`'s `releaseTip` const and the `d.refused` button line in src/ui/gui/gui-client-drawer-entry.ts; the `entry-release` arm's three toast branches in src/ui/gui/gui-client-run-act.ts. The pins — test/gui.test.ts's three `/api/backlog` deepEqual pins and its `refused: true` assertion; test/gui-client-drawer-entry-payload.test.ts's payload type, refused/plain seeds and button-paint arms; test/gui-client-drawer.test.ts's "the entry drawer offers Clear refusal and retry only on a refused entry"; test/gui-client-entry-actions-payload.test.ts's "entry-release's recorded asks drive handleBacklogRelease across the refused, still-held, not_refused and gone arms"; test/gui-client-boot.test.ts's "entry-release posts the release at once for plans and bugs" and the held-toast cases; test/docs-cli-steer-backlog-drawer.test.ts's quoted-clause pin. The record — docs/cli.md's Steer-row `--release` clause and its dashboard-drawer sentence; the merged "Waiting for the next failure" plan's Done record in PLANS-DONE.md, whose Out-of-scope line names the drawer's Release button as its own plan later.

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
