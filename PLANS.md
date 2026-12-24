# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/reviews` the `--accept <n> [--expect-commit <sha>]` form the CLI's `tumwater reviews --accept` and the dashboard's Post-merge reviews card already carry — `tumwater reviews --accept <n>` removes the Nth queued post-merge review as deliberately accepted unreviewed over the `acceptPostReview` core (src/review/post-merge-review-accept.ts), an optional `--expect-commit <sha>` pinning that position to the commit the list printed (the CLI's list-changed refusal included), while the dashboard's Post-merge reviews card carries the same move through `handlePostReviewAccept` (src/gui/gui-operator-commands.ts) — but ACP's `/reviews` is read-only: the merged `/reviews` entry scoped the `--accept` write out as staying on the CLI and the dashboard, and `reviewsHandler` refuses every rest but `--show <n>` with the usage sentence — so an operator steering from a phone who sees in `/reviews` a merged commit turned back with its review runs failing (`[N failed review runs]`) or a rejection standing (`[rejected — <reasons>]`) has no way to clear that entry as accepted without leaving the session, while `/reviews --accept <n>` could answer the CLI's own accepted line through one new dep — the fix adds an `--accept` arm to `reviewsHandler` before the trailing throw: rest exactly `--accept <n>` answers `deps.acceptPostReview(ctx.root, n, undefined)` (the whole-queue position the list prints — the CLI refuses `--role`/`--status`/`--grep` on accept for the same reason), rest exactly `--accept <n> --expect-commit <sha>` answers `deps.acceptPostReview(ctx.root, n, sha)` (the list row already prints the 8-character short sha the guard takes, so unlike the inbox's stripped id the ACP agent has an identity to present), and every other rest carrying `--accept` refuses with one usage sentence naming the three forms, recording nothing — one new required `TeamControlDeps` member after `showPostReview` (the accepted line on success, the CLI's out-of-range, list-changed and already-merged sentences thrown), the reviews COMMANDS row's inputHint and description appending to the shipped forms, docs/paseo.md's `/reviews` row following, and the merged entry's usage-sentence and `/help` row pins updating to the widened sentence; the ready-repo gate (`requireReadyRepo`) stays in the CLI like the session's other writes, and the `--role`/`--status`/`--grep` filters, `-f/--follow`, `--json`, `--requeue-dropped` and the sha-addressed dashboard twin stay on the CLI and the dashboard (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the merged `/inbox` top/bottom entry and the waiting `/questions --answered` entry but takes different lines of each — the reviews COMMANDS row, `reviewsHandler`'s `--accept` arm and widened trailing throw, the dep after `showPostReview` and its wiring versus the inbox row, `inboxHandler`, the deps after `cancelInboxAt` and the questions row, `questionsHandler`'s `--answered` arms, the deps after `readOpenQuestions` — so the three merge in either order and a later merger rebases on the earlier's insertion lines; within the two test files' fake literals the accept member lands after `showPostReview`, a different line from the cancel- and questions-adjacent members; the refusal-loop and `/help` row pin updates land in test/acp-commands.test.ts's reviews section, which the waiting entry touches only for its questions fake members; re-read the handler, the row, the docs row, the dep and the fakes at implementation time because main moves)

**Goal.** From a Paseo session on an initialized checkout, `/reviews --accept <n>` answers the CLI's accepted line for the queue's nth entry — `accepted post-merge review entry <n> unreviewed: <role label> <8-character short sha> — <summary>` — and removes that entry from the queue file, so the next `/reviews` lists the queue without it; `/reviews --accept <n> --expect-commit <sha>` answers the same line when the position still holds the commit the list printed, and answers the CLI's list-changed refusal (`post-merge review <n> is now <role label> <short sha> — the list changed since you read it; nothing changed`) writing nothing when the queue moved under it. A past-the-end position answers `no post-merge review at position <n> (post-merge review queue holds <depth>) — valid: 1-<depth>`, and an entry whose repair already merged answers `post-merge review <n> already merged its fix on main — nothing to accept`. Every rest carrying `--accept` that is not exactly one of the two forms refuses with the usage sentence naming the three forms and records no dep call. The read forms — bare `/reviews` and `/reviews --show <n>` — answer byte-identically to today.

**Approach.** (1) src/acp/acp-commands.ts — one new required `TeamControlDeps` member after `showPostReview`, with a doc comment naming its CLI twin: `acceptPostReview: (root: string, n: number, expectCommit?: string) => string` — the CLI's accepted line on success, the CLI's three refusal sentences thrown (out-of-range naming the depth and its valid-range tail, the guard's list-changed sentence, the settled entry's already-merged sentence). `defaultTeamControlDeps` wires it as an inline arrow over the core `acceptPostReview` imported from src/review/post-merge-review-accept.js under an alias (the member name carrying the CLI's verb), mapping the four `AcceptPostReviewOutcome` arms with `roleLabel` and `shortSha` (both already imported) and `validPositionRange`/`listChangedSentence` (new imports from src/text/phrases.js) — the same four sentences `cmdReviewsAccept` (src/cli/cli-review-commands.ts) fails with, verbatim. `reviewsHandler` gains the `--accept` arm before the trailing throw: rest exactly `--accept <n>` (`positionFromWord` over `rest[1]`, the length-2 shape) answers `deps.acceptPostReview(ctx.root, number, undefined)`; rest exactly `--accept <n> --expect-commit <sha>` (the length-4 shape, `rest[2] === "--expect-commit"`, the sha any word — the core compares it against the entry's commit) answers `deps.acceptPostReview(ctx.root, number, rest[3])`; every other rest carrying `--accept` throws the usage sentence "reviews takes --show <n>, --accept <n> or nothing — /reviews lists the queue, /reviews --show <n> shows one entry in full, /reviews --accept <n> accepts one unreviewed" in the file's existing `throw new Error` voice, reading and recording nothing — and the trailing throw for every other malformed rest becomes that sentence, replacing today's two-form one. The `--show` arm, its number-specific refusal, the list/show deps and every other handler stay untouched. No ready-repo gate: the CLI's `requireReadyRepo` stays in the CLI shells, mirroring the session's other writes (`/answer`, `/plan`, `/inbox cancel` never call it — a grep of src/acp/ finds none) with the queue write staying lock-held like the drain's (src/review/post-merge-review.ts's lock comment). (2) The `reviews` COMMANDS row appends to the shipped forms: the inputHint becomes `[--show <n>] | --accept <n> [--expect-commit <sha>]` and the description becomes `list the post-merge review queue, show one entry in full, or accept one unreviewed` — re-read the row at implementation time because main moves. (3) docs/paseo.md — the `/reviews` row (today `| /reviews [--show <n>] | list the post-merge review queue, or show one entry in full |`) gains `--accept <n> [--expect-commit <sha>]` in its forms cell and the accept clause at its description's end, following the row's existing cell style; re-read the row at implementation time. No CLI shell, no `acceptPostReview`/`acceptPostReviewBySha` edit, no plugin file, no role prompt, no docs/cli.md change (it carries no ACP command table) and no plans/paseo-acp.md change (the dated audit record stays); the `--role`/`--status`/`--grep` filters, `-f/--follow`, `--json`, `--requeue-dropped` and the sha-addressed dashboard twin stay on the CLI and the dashboard.

**Files touched.** src/acp/acp-commands.ts (the `acceptPostReview` `TeamControlDeps` member and its doc comment; `defaultTeamControlDeps`'s wiring, the aliased core import and the `validPositionRange`/`listChangedSentence` imports; `reviewsHandler`'s `--accept` arm and the widened trailing usage throw; the `reviews` COMMANDS row's inputHint and description); docs/paseo.md (the `/reviews` row); test/acp-commands.test.ts (the fake's new member, the real-core accept pins, the fake-arm pin, the usage-loop and `/help` row pin updates); test/acp-backlog-commands.test.ts (the fake's new member as an unused stub after `showPostReview` — no pin change there).

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) whose queue file (`postReviewPath`, src/paths.ts) holds, in order, entry 1 `{ commit: "aaaaaaaa11111111111111111111111111111111", role: "feature", summary: "ship the fix", rejected: ["the gate failed"] }` and entry 2 `{ commit: "bbbbbbbb22222222222222222222222222222222", role: "qa", summary: "wait for the drain" }`: (1) the real-core arm (`defaultTeamControlDeps`) — `/reviews --accept 1` answers exactly "accepted post-merge review entry 1 unreviewed: feature aaaaaaaa — ship the fix"; the queue file then holds entry 2 alone, and the next `/reviews` lists the qa entry at position 1. (2) The guard — over the same seed `/reviews --accept 1 --expect-commit aaaaaaaa11111111111111111111111111111111` answers the same accepted line and removes the entry; `/reviews --accept 1 --expect-commit bbbbbbbbb22222222222222222222222222222222` errors "post-merge review 1 is now feature aaaaaaaa — the list changed since you read it; nothing changed" and the queue file still holds both entries. (3) `/reviews --accept 3` over the two-entry seed errors "no post-merge review at position 3 (post-merge review queue holds 2) — valid: 1-2" and writes nothing. (4) A seed whose first entry carries `fixed: "cccccccc33333333333333333333333333333333"` (its repair already merged) answers `/reviews --accept 1` with "post-merge review 1 already merged its fix on main — nothing to accept" and leaves the queue unchanged. (5) Each of `/reviews --accept`, `/reviews --accept 0`, `/reviews --accept x`, `/reviews --accept 1 extra`, `/reviews --accept 1 --expect-commit` and `/reviews --accept 1 --role feature` over the fake deps errors with the usage sentence "reviews takes --show <n>, --accept <n> or nothing — /reviews lists the queue, /reviews --show <n> shows one entry in full, /reviews --accept <n> accepts one unreviewed" and records no dep call. (6) The fake-driven arm — the fake's `acceptPostReview` records `acceptPostReview:1` for `/reviews --accept 1` and `acceptPostReview:2:bbbbbbbb22222222222222222222222222222222` for the guarded form, answering its fixed sentence verbatim. (7) The merged entry's pins update where the sentence moves and nowhere else: its "refuses every other word" usage loop drops its `/reviews --accept 1` entry (now the accepted arm) and expects the new sentence, its `/help` row pin becomes the appended row, and its `--show`-specific refusal loop passes untouched (`/reviews --show 1 extra` keeps its own sentence); the availability pins stay — no new command name arrives and `/reviews` keeps riding the queue file, not the team's liveness. (8) `/help` lists `/reviews [--show <n>] | --accept <n> [--expect-commit <sha>]` — list the post-merge review queue, show one entry in full, or accept one unreviewed, and docs/paseo.md's `/reviews` row names the accept form; the CLI's reviews behavior, the dashboard's Post-merge reviews card, `acceptPostReviewBySha` and the status payload's postReviews field are unchanged — their existing tests pass untouched.

**Anchors verified at main bd9ff257c** (re-synced after main moved mid-run: the two newer commits — the inbox-reorder plan merge and an ACP state-file security fix — touched PLANS.md, src/acp/acp-session-state.ts and test/acp-reattach.test.ts; src/acp/acp-commands.ts is unchanged between 688cec083 and bd9ff257c). The handler and its surface — `reviewsHandler` (the shipped `--show` arm and the two-form trailing throw), the `reviews` COMMANDS row (inputHint `[--show <n>]`), `TeamControlDeps`'s tail members `listPostReviews`/`showPostReview`, `defaultTeamControlDeps`'s `showPostReview` wiring, `positionFromWord` and the existing `roleLabel`/`shortSha` imports in src/acp/acp-commands.ts. The accept core (called as it stands, never edited) — `acceptPostReview(root, position, expectCommit?)` and `AcceptPostReviewOutcome` (`accepted`/`out-of-range`/`settled`/`identity-mismatch`; `fixed?: string` marks a settled entry) in src/review/post-merge-review-accept.ts; the CLI's four sentences in `cmdReviewsAccept` in src/cli/cli-review-commands.ts; `validPositionRange`'s ` — valid: 1-N` tail and `listChangedSentence`'s `<subject> <pos> is now <current> — the list changed since you read it; nothing changed` shape in src/text/phrases.ts; `roleLabel` (src/roles/role-labels.ts) and `shortSha` (src/text/format.ts); `requireReadyRepo` lives only in the CLI shells (src/cli/cli-repo-gate.ts — no src/acp/ call, grep verified); the dashboard's `handlePostReviewAccept` over `acceptPostReviewBySha` in src/gui/gui-operator-commands.ts. The pins — test/acp-commands.test.ts's `fakeDeps` (its `listPostReviews`/`showPostReview` stubs are the pattern), the `reviewQueueRoot` fixture (`postReviewPath` + `writeJsonFile` seed), the list/empty/`--show`/reviewing pins, the `--show`-specific refusal loop, the usage-sentence loop, the `/help` row regex and the two availability pins; test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal (its `showPostReview` stub is the insertion point). The records — docs/paseo.md's `/reviews` row; docs/cli.md carries no ACP command table and test/docs-cli-acp.test.ts names no reviews row (grep verified); src/operator/operator-guide.ts carries no reviews clause (grep verified — no guide churn); docs/invariants.md holds no ACP `/reviews` pin (grep verified).

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the CLI's accepted line, `validPositionRange`'s documented tail, `listChangedSentence`'s documented shape, the settled sentence, the handler's pinned usage sentence — never from calling `acceptPostReview` or the handler to compute them. One plausible bug per side the pins must catch: a guarded rest read as a plain `--accept <n>` (the sha word dropped, a stale position accepted instead of refused) fails pin (2)'s mismatch arm, and a settled entry answered with the accepted line instead of the already-merged sentence fails pin (4).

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
