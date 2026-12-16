# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Shared lessons, part 2/4: a tracked LESSONS.md rides into every run and director prompt as a `<team-lessons>` block, and only the steward and director may edit it (planned 2026-12-15 by the operator at the user's direction; design in plans/shared-lessons.md "Shared design"; touches src/prompt/prompt.ts src/run/run-prompt.ts src/review/protected-edits.ts src/roles/role-notes-write.ts src/paths.ts docs/how-it-works.md docs/invariants.md test/run-prompt.test.ts test/protected-edits.test.ts)

**Goal.** One home for a lesson every role needs, read by all of them, with history and review.
Today a role's lessons live in untracked state and reach only that role.

**Approach.**
- LESSONS.md sits at the repo root. It uses the role store's format and caps (`<!-- next:
  L<n> -->`, then `- L<n> (YYYY-MM-DD): text`; 12 lessons, 300 bytes each, 2,048 bytes in all)
  and `parseRoleLessons` reads it.
- `assembleRunPrompt` and the director prompt read it from the root, as they read
  PRINCIPLES.md, and render a `<team-lessons>` block just before `<role-lessons>`, with a lead
  line saying the steward keeps it. A missing or empty file renders no block. A file that does
  not parse renders no block and logs a warning once per process.
- protected-edits.ts refuses a LESSONS.md change from any role but the steward and director,
  with the same wording as the PRINCIPLES.md rule, and refuses a LESSONS.md that does not parse
  or is over a cap, naming the cap.
- `tumwater init` does not create the file. Document the block in docs/how-it-works.md's notes
  section, and add the edit rule to docs/invariants.md beside the PRINCIPLES.md one.

**Acceptance criteria.**
- A run-prompt test with a two-lesson LESSONS.md shows `<team-lessons>` before `<role-lessons>`
  in both a run prompt and a director prompt, and no block when the file is missing.
- protected-edits tests: a feature-role LESSONS.md edit is refused, a steward edit passes, a
  steward edit with 13 lessons is refused naming the 12-lesson cap.

### Shared lessons, part 4/4: the steward grooms the lessons — promotes a lesson two roles hold, removes the copies, prunes the rest — from a one-line digest in its prompt (planned 2026-12-15 by the operator at the user's direction; design in plans/shared-lessons.md "The decision" and "Shared design"; requires Shared lessons part 2/4 and Shared lessons part 3/4 landed; touches src/roles/role-catalog.ts src/prompt/prompt.ts src/run/run-prompt.ts docs/how-it-works.md test/prompt-steward.test.ts test/run-prompt.test.ts)

**Goal.** The steward keeps every lesson in one place and keeps the stores below their caps.
Today 8 of 25 stores are at the cap, and six lessons each live in two to six stores.

**Approach.**
- The steward's prompt carries one line: stores at their cap out of all stores, lessons held,
  and the date of the last `lesson_groomed` event, or "never". It does not carry the stores
  themselves (about 46 KB here); the steward reads them with `tumwater-notes lessons --all`.
- Add a grooming move to the steward's `find` list:
  - A lesson held by two or more stores goes to the cheapest home that ends the need to learn
    it, in order: a PLANS.md or BUGS.md entry to fix the cause, a PLANS.md entry to put the fix
    in the failing check's message, a LESSONS.md lesson, or the stores as they are. Then retire
    the copies.
  - Merge near-duplicates within one store, retire a lesson main has made untrue, and correct a
    lesson that cites the wrong id.
  - A run whose only move is grooming reports what it changed and ends with the nothing-to-do
    sentinel, since the stores are untracked and leave no diff.
- State in the steward's guidance that LESSONS.md is the steward's, like PRINCIPLES.md, and
  that roles never write to it.

**Acceptance criteria.**
- A prompt-steward test with three planted stores, two at the cap, shows the digest line with
  `2 of 3 stores at cap`, and no store's lesson text in the prompt.
- The steward's `find` text names the four homes in order and the two-or-more-stores rule.
- docs/how-it-works.md's notes section describes LESSONS.md, the steward's grooming, and the
  3-day guard.

### Review as a run, part 5/5: retire the post-merge review's own transient backoff for the reviewer's team hold, and move the docs and invariants to the run (planned 2026-12-15 by the operator at the user's direction; design in plans/review-as-run.md "How a review ends" and "Risks and how the parts handle them"; requires Review as a run part 3/5 landed; touches src/review/post-merge-review.ts src/review/post-merge-review-settle.ts src/review/post-merge-review-render.ts src/ui/gui/gui-client-pending-table.ts docs/invariants.md docs/how-it-works.md test/post-merge-review.test.ts)

**Goal.** One backoff for a reviewer whose provider is failing: the team hold that the reviewer's
failed run already stamps. Since part 2 gates review runs on `reviewHeldNow`, the per-entry clock
is redundant.

**Approach.**
- Delete `notBeforeMs`, `consecutiveTransientFailures` and `reviewBackoffMs`. `unreviewed` stops
  reading the clock. The transient arm keeps the entry queued, uncounted and unfiled (INV-BT5)
  and records `lastFailure`.
- `parsePostReview` ignores the two retired fields on read, so the next write drops them from an
  older file.
- Rewrite INV-BT5, INV-BT6, INV-BT7 and INV-BT9 to bind where the behavior now lives (the
  reviewer hold, the review run's fold, the run's abort path). Retire or merge any INV-BT entry
  whose binding no longer exists. Re-read docs/how-it-works.md's review and restart paragraphs
  for any remaining mention of a review slot or a review that a restart stops separately.

**Acceptance criteria.**
- A test shows a transient-failed review is not re-run while the reviewer hold is on and is
  re-run once it lifts, with `failures` unchanged.
- A queue file carrying `notBeforeMs` and `consecutiveTransientFailures` reads cleanly and is
  rewritten without them.
- `grep -rn "notBeforeMs\|consecutiveTransientFailures\|reviewBackoffMs" src docs` prints only
  the parse-tolerance line and its comment.
- plans/review-as-run.md's header block gains `· landed` after its audit clause.

### Feed the dashboard's real /api/diff output into its Pending view's render regions: a new test seeds a fixture repo with worktrees whose roles carry unmerged commits and dirty files and two roles sharing a path, serves the documents handleDiff emits through captureJson in the team-roster form and the overlaps form, runs the Pending view's fetch path and the pendingbody and pendingoverlaps render regions over each served document through clientScope with the getJson stand-in returning it, and asserts the painted roster rows and overlaps panel carry the documents' own values — so a field the page reads renamed or dropped on the team or overlaps document reddens a test instead of silently degrading the Pending view (planned 2026-12-15 by the plan role; standalone — no sibling series; sibling of the merged dashboard statusPayload entry, which took test/gui-client-payload.test.ts, of the merged history entry, which took test/gui-client-history-payload.test.ts, of the merged failures entry, which took test/gui-client-failures-payload.test.ts, and of the in-flight report entry, which takes test/gui-client-report-payload.test.ts (new) — this entry takes a different new test file joining handleDiff's served documents into the Pending view, and edits no shared file; independent of the Shared lessons series, whose parts take the policy-scan modules, the director prompt and LESSONS.md, and of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui/gui/gui-client-pending-table.ts and their tests — this entry edits no src file and no existing test file, so no hunk of it overlaps either series; the server side is pinned but no pin joins the served document to the browser: test/gui-endpoints.test.ts's serveDiff tests deepEquals the served team document against collectTeamChanges's own output for the same root and name only the ahead/commits[].sha/.subject/dirtyFiles slice of the roster, and deepEquals the ?overlaps=1 document against collectChangeOverlaps with its exact [{ path, roles }] rows — fields the Pending render reads that no server pin names (the roster's branch, state and mainBranch, and the overlaps document's state and mainBranch) can be renamed or dropped in change-data.ts's collectors with every server pin green while the Pending view paints undefined where the document carries a value; the browser side runs on hand-built literals — test/gui-client-pending.test.ts feeds hand-written team and overlap objects to pendingTableHtml and pendingOverlapsHtml — and a PLANS-DONE grep of "api/diff" beside "render region" and "payload-to-render" finds no finished plan feeding a served diff document into a render region; anchors verified at main face62c43 — handleDiff routing the no-param, ?overlaps and ?role forms onto handleDiffTeam/handleDiffOverlaps/handleDiffRole over change-data.ts's collectTeamChanges/collectChangeOverlaps/collectRoleChange (src/gui/gui-backlog-endpoints.ts), the team document's mainBranch and roles[].role/.branch/.state/.ahead/.commits/.dirtyFiles reads in pendingTableHtml/pendingStateHtml/pendingAheadHtml/pendingDirtyHtml and the overlaps document's overlaps[].path/.roles and state/mainBranch reads in pendingOverlapsHtml/pendingOverlapHolders/pendingOverlapDirs (src/ui/gui/gui-client-pending-table.ts), fetchPending's getJson("/api/diff") into renderPending's $("pendingbody").innerHTML = pendingTableHtml(pendingTeam) and fetchPendingOverlaps's getJson("/api/diff?overlaps=1") into paintPendingOverlaps's $("pendingoverlaps").innerHTML (src/ui/gui/gui-client-pending.ts, with lastStatus a boot-scope stand-in the chain injects — src/ui/gui/gui-client-boot.ts), captureJson and the serveDiff seed pattern with its ensureWorktree worktrees (test/gui-endpoints.test.ts), the new-Function chain evaluation with getJson/els stand-ins and the temporary-edit drift check the failures seam test uses (test/gui-client-failures-payload.test.ts), clientScope and the pending module's markers (test/gui-client-pending.test.ts, test/helpers/gui-client-scope.ts), and makeRepo/initProject/commitIn/ensureWorktree (test/fixtures/repo-fixtures.ts and the fixtures test/gui-endpoints.test.ts seeds with))

**Goal.** The Pending view is the dashboard's unmerged-work surface, and its two load-time reads are each
pinned but never joined. The server half — handleDiff (src/gui/gui-backlog-endpoints.ts) — serves the team
roster (collectTeamChanges) and the overlaps document (collectChangeOverlaps), and test/gui-endpoints.test.ts
pins both against the collectors' own output. The browser half — fetchPending into pendingTableHtml and
fetchPendingOverlaps into pendingOverlapsHtml (src/ui/gui/gui-client-pending.ts,
src/ui/gui/gui-client-pending-table.ts) — is tested only with hand-written literals
(test/gui-client-pending.test.ts). A field the renders read renamed or dropped on the served document —
`branch`, `state` or `mainBranch` on the roster, `state` or `mainBranch` on the overlaps document, none named
by the server pins' slices — leaves every existing test green while the Pending tab paints undefined where the
document carries a value, because boot's render try/catch only logs and keeps the last good frame. This is
the GUI payload-seam family's next member: statusPayload, history and failures are joined, report is in flight.

**Approach.** One new test file, test/gui-client-diff-payload.test.ts — test-only, no src, docs or
shared-fixture edits. Seed two fixture repos with the server pins' own patterns: the team-roster pin's
(makeRepo + initProject + commitIn, then ensureWorktree(root, "feature", "main") with a worktree commit and
an uncommitted append, so the served roster carries a role with ahead ≥ 1, a commits row whose subject is the
seeded one, and a dirtyFiles list naming the appended file) and the overlaps pin's three-worktree seed
(feature/qa/bugfix appending to shared notes.txt and solo.md, so the served overlaps document carries two
overlap rows). Serve each document through captureJson((res) => handleDiff(new URLSearchParams(query), res,
root)) — the serveDiff pattern of test/gui-endpoints.test.ts. Evaluate the Pending view's chain the failures
seam test does — new Function over the GUI_CLIENT_PENDING_JS blob and the pending-table markers' helpers,
with the els stand-ins the module's cards address (pendingbody, pendingoverlaps, pendingqueue, pendingreviews,
pendingrefresh), getJson returning the team document for "/api/diff" and the overlaps document for
"/api/diff?overlaps=1", and the boot-scope stand-ins lastStatus, recall, errMessage and errorPanel — return
fetchPending and await it per served document. Assert the painted $("pendingbody") carries the served
roster's own values — each role's label, branch text, state wording, ahead count, commit subject, dirty count
and file-list title — and $("pendingoverlaps") carries the served overlaps' own values: the Role picker's
holders, the Folder picker's directories and each path row naming its served roles. Every assertion reads a
seed constant, never a value read back from the served document. The per-role ?role&path document belongs to
the drawer's surface (test/gui-client-drawer.test.ts) and stays out of this entry; a drawer seam, if wanted,
is a sibling entry.

**Files touched.** test/gui-client-diff-payload.test.ts (new). The existing gui-endpoints,
gui-client-pending, gui-report and gui-client-report suites pass untouched alongside the new file; no shared
file is edited.

**Acceptance criteria.**
- Given the seeded team fixture, the served team document through the view's fetch path paints a roster row
  carrying the document's own values: the seeded role's branch name, the state wording its served state earns
  ("pending" for the ready role carrying a commit and a dirty file), the ahead count and the commit subject
  the collector measured, and the dirty count with the seeded file's name in the title.
- Given the seeded overlaps fixture, the served overlaps document paints the Overlapping files card with the
  Role picker offering exactly the served holders, the Folder picker offering the served directories, and one
  row per served overlap path naming its served roles.
- Drift check: temporarily renaming a field the renders read but no existing pin names (the roster's `state`
  or `branch`, or the overlaps document's `mainBranch`) in change-data.ts's collectors reddens this file's
  assertions while test/gui-endpoints.test.ts and test/gui-client-pending.test.ts stay green; restoring it
  greens the file again.
- The change is test-only: tsc clean, the new file passes with the repo's declared check, and no src module,
  docs file or existing test file is edited.

### Feed the dashboard's real /api/diff?role output into the role drawer's Pending change section: a new test seeds a fixture repo with a role worktree carrying unmerged commits and dirty files, serves the documents handleDiff's ?role, ?role&path and ?stat=1&role forms emit through captureJson, runs the drawer's Pending change fetch and paint path over each served document and asserts the painted section carries the documents' own values — so a field the section reads renamed or dropped on the per-role document reddens a test instead of silently degrading the drawer (planned 2026-12-16 by the plan role; standalone — no sibling series; sibling of the in-flight dashboard /api/diff Pending-view entry, which takes test/gui-client-diff-payload.test.ts and named this drawer surface its possible sibling, and of the merged statusPayload, history, failures and report seam entries, which each took their own new test file — this entry takes a different new test file, test/gui-client-drawer-payload.test.ts, joining handleDiff's per-role documents into the role drawer's Pending change section, and edits no shared file; independent of the Shared lessons series, whose parts take the policy-scan modules, the director prompt and LESSONS.md, and of the Review as a run series, whose parts take src/merge, src/run, src/review, src/scheduling, src/orchestrator, src/ui/gui/gui-client-pending-table.ts and their tests — this entry edits no src file and no existing test file, so no hunk of it overlaps either series; the server side's pins are self-referential and name only some of the section's fields: test/gui-endpoints.test.ts's handleDiff ?role tests deepEquals the served document against collectRoleChange's own output for the same root — a collector rename moves both sides together and stays green — and name only state, branch, diff, path, dirtyFiles and commits.length, while the section's drawerChangeHtml and the shared commitRowsHtml read view.mainBranch, view.ahead, view.commits[].sha/.subject/.committedAt and view.uncommittedDiff with no pin naming them, so those fields can be renamed or dropped in change-data.ts's collectRoleChange with every server pin green while the drawer paints undefined where the document carries a value; the browser side runs on hand-built literals — test/gui-client-drawer.test.ts feeds hand-written response objects to its "/api/diff?role=..." entries — and a PLANS-DONE grep of "gui-client-drawer-payload" finds 0 and the five "drawerChangeHtml" mentions are behavior prose (the stat text, the path-scoped view, overlapDetailHtml), never a seam test joining a served document to a render region; anchors verified at main da0a7417 — handleDiff routing the ?role, ?role&path and ?stat=1&role forms onto handleDiffRole over change-data.ts's collectRoleChange with its RoleChangeView shape (state "absent"|"no-base"|"ready", branch, mainBranch, ahead, commits, diff, dirtyFiles, uncommittedDiff, path) (src/gui/gui-backlog-endpoints.ts, src/change/change-data.ts), the Pending change section's reads in drawerChangeHtml/drawerChangeSection/loadDrawerChange/toggleDrawerChangeStat (src/ui/gui/gui-client-drawer.ts), commitRowsHtml's sha/subject/committedAt reads and mainBranchMissingPhrase (src/ui/gui/gui-client.ts), the drawerScope harness's region construction and exposed names (test/gui-client-drawer.test.ts, test/helpers/gui-client-scope.ts), captureJson and the serveDiff seed pattern with its ensureWorktree worktrees (test/gui-endpoints.test.ts), and makeRepo/initProject/commitIn/ensureWorktree (test/fixtures/repo-fixtures.ts))

**Goal.** The role drawer's Pending change section is the dashboard's per-role unmerged-work surface, and
its load-time read is pinned but never joined. The server half — handleDiff's ?role, ?role&path and
?stat=1&role forms (src/gui/gui-backlog-endpoints.ts) — serves collectRoleChange's RoleChangeView, and
test/gui-endpoints.test.ts pins the served document only against the collector's own output for the same
root (a self-referential deepEquals: a collector rename moves both sides together and stays green) plus a
named slice (state, branch, diff, path, dirtyFiles, commits.length). The browser half — the Pending change
section's drawerChangeHtml/drawerChangeSection over the fetched view (src/ui/gui/gui-client-drawer.ts) — is
tested only with hand-written literals (test/gui-client-drawer.test.ts's responses map). A field the
section reads renamed or dropped on the served document — mainBranch, ahead, commits[].sha/.subject/.committedAt
or uncommittedDiff, none named by any pin — leaves every existing test green while the drawer paints
undefined where the document carries a value. This is the GUI payload-seam family's next member after the
Pending view's diff entry: statusPayload, history, failures and report are merged or in flight, the
Pending view's entry is in flight by feature-3, and this entry joins the section's own documents.

**Approach.** One new test file, test/gui-client-drawer-payload.test.ts — test-only, no src, docs or
shared-fixture edits. Seed fixture repos with the server pins' own patterns (makeRepo + initProject +
commitIn, then ensureWorktree): the ready seed gives the feature worktree a committed feature.md and an
uncommitted notes.txt append, so the served ?role=feature document carries state "ready", the worktree's
branch, ahead ≥ 1, a commit whose subject is the seeded one, a diff naming the committed file, dirtyFiles
naming the appended file and an uncommittedDiff; the absent seed leaves the role without a worktree
(state "absent") and the no-base seed points the team off a main branch that does not exist (state
"no-base"). Serve each document through captureJson((res) => handleDiff(new URLSearchParams(query), res,
root)) — the serveDiff pattern of test/gui-endpoints.test.ts: "?role=feature", "?role=feature&path=notes.txt",
"?stat=1&role=feature" and the two degraded roots. Evaluate the drawer chain the way test/gui-client-drawer.test.ts's
drawerScope does — ESC_LINE plus the format, labels, view-model and pending-table regions plus the three
drawer blobs in one function scope — with getJson returning the served documents by URL, then drive the
section's consumption paths: the fetch path through the scope's openRole/loadDrawerChange/toggleDrawerChangeStat
over the served URLs, and the scope-exposed pure drawerChangeHtml(view) over the served path-scoped and
degraded documents. Every assertion reads a field the served document carries and the fixture's own git
state, never a hand-written literal copied into the test, and the documents are served, never computed by
calling collectRoleChange in the test.

**Files touched.** test/gui-client-drawer-payload.test.ts (new). No src module, docs file or existing test
file is edited — the family's new-file pattern holds.

**Acceptance criteria.**

- Given the seeded ready fixture, the section painted from the served ?role document names the served
  branch and main branch with the served ahead count in its note, carries one commit row per served commit
  with that commit's sha and subject (and its relative time when the document carries committedAt), paints
  the served diff text in its diff pre, and paints the "Uncommitted: <files>" line and the served
  uncommittedDiff pre from the document's dirty state.
- The served ?stat=1&role document paints its stat text through the section's diff pre under the stat
  toggle, and the served ?role&path document paints the scoped wording — "limited to <path>" when the
  document carries work, the "No pending change to <path>" sentence when its state is ready with no
  commits or dirty files.
- The served absent and no-base documents paint the no-workspace sentence and the main-branch-missing
  sentence carrying the document's own mainBranch.
- Drift check: temporarily renaming a field the section reads but no existing pin names (the document's
  mainBranch, ahead, commits[].subject or uncommittedDiff) in change-data.ts's collectRoleChange reddens
  this file's assertions while test/gui-endpoints.test.ts's self-referential deepEquals and
  test/gui-client-drawer.test.ts's literals stay green; restoring it greens the file again.
- The change is test-only: tsc clean, the new file passes with the repo's declared check, and no src
  module, docs file or existing test file is edited.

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

## Done
