# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Page the operator when a provider-failure hold stops a provider's roles: add `rate_limit_hold` to the notify allowlist (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the pending `wake --cancel` `--expect-id` entry, which takes src/operator/*, src/cli/*, docs/cli.md and the wake tests — none of which is src/events/event-notify.ts or docs/config.md, so the two merge in either order; anchors verified at 9210db0ec, main's tip)

**Goal.** The `notify` hook pages the states that hold the team or need a human — but one hold that
stops role starts is log-only. `rate_limit_hold` fires when several roles' runs end on the same
provider failure kind within a short window (429s, or a connection/timeout/5xx/model-load backend
failure, src/team/team-hold.ts): the roles on that provider start no new runs until the hold
re-opens (the director is exempt — the formatter's line says so). A dead provider, an expired key
or a used-up subscription window holds those roles for the whole spell, and the operator hears of it
only by pulling: the report folds the hold into its after-the-fact `Held by provider holds` line
(report-holds.ts/providerHoldMs), the doctor audits standing holds (`checkProviderHolds` in
src/doctor/doctor-holds.ts), and neither push channel — the notify hook's allowlist nor the Paseo
watcher's line set, which derives from it — carries the type. The list's own exclusions mark the
criterion: `lesson_groomed` is deliberately off because grooming "is routine curation, not a hold
or a failure", and `budget_resumed`/`role_cap_resumed`/`subscription_window_reset` are pinned
absent in test/event-notify.test.ts because the pager pages stops, not resumptions — while
`rate_limit_hold` is a hold and a failure at once, the closest sibling being the merged
`budget_fallback` precedent (roles keep running on the fallback, yet the page fires). The event is
already deduplicated at its log site — src/team/team-polls.ts logs one per quiet→held crossing —
carries kind, roles, holdMs and escalation (provider when one is configured), and renders through
`resourceEventMessage`'s rate-limit arm ("waiting: provider limit …" or "waiting: backend failing
…", naming the hit roles, the provider scope and the hold's length), so the page needs no new
plumbing.

**Approach.** Copy the merged page-operator precedent — "Page the operator on the two silent stops"
in PLANS-DONE.md — no new plumbing:

1. Add `"rate_limit_hold"` to NOTIFY_EVENT_TYPES in src/events/event-notify.ts directly after
   `"disk_low"` (the two "new work is held" resource holds read as a pair; `"main_red_hold"` and
   the rest shift down), with a per-line comment naming the state in the family's voice — e.g.
   `// provider-failure hold — that provider's roles start no new runs until it re-opens` (the
   array's trailing comments sit on code lines, which the comment-width gate exempts).
2. No header edit: the header's logging-site enumeration already names src/team/team-polls.ts —
   this type's logger — so with the addition that citation resolves to an allowlisted type (it is
   the enumeration's only named logger with no allowlisted type today).
3. Update test/event-notify.test.ts's literal deepEqual pin to the new seventeen-member list in
   order, and add one spawn case in the file's existing per-type pattern (the recording command
   that appends `TYPE|ROLE|MESSAGE`) proving a `rate_limit_hold` event spawns the hook once with
   TUMWATER_EVENT_TYPE=rate_limit_hold and TUMWATER_EVENT_MESSAGE the formatter's rendered line.
4. docs/config.md's Notify events table gains a `rate_limit_hold` row between the `disk_low` and
   `main_red_hold` rows — the array's order is the table's order (test/config-doc.test.ts is
   data-driven over both and needs no edit).

No change to docs/invariants.md (INV-A13 binds the gap rule and the burst wording, never the member
list — as the budget_fallback and review_dropped precedents stated), to `tumwater notify --test`
(still sends `merge_failed`), or to the report fold (provider-holdMs counts there independently —
report-fold.ts's RATE_LIMIT_TYPES keeps the pair retained).

**Files touched.** src/events/event-notify.ts docs/config.md test/event-notify.test.ts

**Acceptance criteria.**

1. NOTIFY_EVENT_TYPES contains `rate_limit_hold` directly after `disk_low` and before
   `main_red_hold`; the literal pin in test/event-notify.test.ts deep-equals the new
   seventeen-member list in that order and passes.
2. docs/config.md's Notify events table lists every NOTIFY_EVENT_TYPES entry in order — the
   data-driven pin in test/config-doc.test.ts passes without editing it — and the new row sits
   between the `disk_low` and `main_red_hold` rows with both cells non-empty.
3. A `rate_limit_hold` event appended to the event log spawns the configured notify command once
   with TUMWATER_EVENT_TYPE=rate_limit_hold and TUMWATER_EVENT_MESSAGE the formatter's rendered
   line (the `waiting: provider limit …` or `waiting: backend failing …` rendering, naming the hit
   roles and the hold's length), subject to the shared once-a-minute per-type gap — pinned by the
   new spawn case in test/event-notify.test.ts.
4. `tumwater paseo watch` pages the new type (its line set is the allowlist plus
   `paseo_notify_test`) — the dynamic pins in test/paseo-watch.test.ts pass without editing.
5. The change touches exactly the three files named above (git diff); `tumwater notify --test` still
   sends `merge_failed`; docs/invariants.md and docs/how-it-works.md are unedited.

**Out of scope** (settled elsewhere, or left as it is): `rate_limit_resumed` and the other lift
events stay off the list — the pager pages stops, not resumptions, and the test file's absent-pins
for `budget_resumed`/`role_cap_resumed`/`subscription_window_reset` carry the convention;
`maintenance_quota_hold` and the quiet-hours pair stay off (routine governance the report names —
the maintenance allowance in its held-wall-clock gate list — not a failure);
`quiet_hours_started`/`team_paused`/`role_paused` stay off (operator-set, not silent); the
model-check hold stays warning-only (plans/model-check.md "Surfaces" settled it, with the doctor row
and status's `modelChecks` carrying it); and no escalation gating is added — every
`rate_limit_hold` pages, the shared gap gate bounding bursts and the escalating hold ladder
lengthening relapse episodes, one opinionated default before a knob.

### Give `tumwater wake --cancel <n>` the seen-identity guard the family's last position-keyed write lacks — an optional `--expect-id <wakeId>` carrying the wake's marker-file stem, so a cancel whose position now holds another scheduled wake refuses with the family's shared list-changed sentence naming the wake now there, removing and rewriting nothing, instead of dropping the wrong one — the prompt-verbs entry (merged 2026-12-23) closed the inbox's four verbs and the backlog verbs, the answer surfaces, reviews, quarantine, salvage and the Paseo question card closed the same days, leaving the pending-wake list the only position-keyed destructive write the family does not cover: `wake --list` numbers the wakes earliest-deadline-first under the call's `--role` scope and `wake --cancel <n>` drops the Nth (`cancelWakeAtOutcome` → `cancelScheduledWakeAt`, src/operator/operator-requests.ts, removing `scoped[position - 1]`), but between the operator's read and the cancel the list shifts the same way the inbox does — a wake that comes due is consumed by the orchestrator's poll (`consumeWakeRequest` applies due markers, one file each), and new wakes arrive from the dashboard's "Wake later" menu or another terminal's `wake --in` — so position n can hold another wake by write time, and the cancel drops it: the role the caller meant keeps waiting, the dropped role's wake is gone, and the confirmation prints the row it dropped (`cancelled scheduled wake 2 (in 2h — feature, qa)`) only after the write has happened, so the wrong target is seen after, never before; the identity exists and the writer already holds it — every scheduled wake is one marker file named `<now>-<pid>-<random hex>.json` under `scheduledWakeDir` (src/paths.ts), written once and never renamed (a role-scoped cancel rewrites its contents in place), and `cancelScheduledWakeAt` resolves the target's `file` at the position before removing it — the same file-stem identity class `promptIdFor` gives prompts and the merged prompt guard compares — while `wake --list --json` rows carry only `{position, roles, atMs}` (`listWakes` in src/operator/operator-intent.ts, via `pendingScheduledWakes`, which strips the file `pendingWakeMarkers` already returns) and no surface shows the stem; the fix carries the stem as the row's `wakeId` (`wake --list --json` shows it, the prose row unchanged — the plumbing stays stripped, the prompt entry's own shape), threads an optional expected id from the cancel shell through `cancelWakeAtOutcome` to `cancelScheduledWakeAt`'s existing target resolution (no new race window — the comparison rides the read the writer already performs), and a mismatch answers a `moved` outcome the shell fails with `listChangedSentence`'s shared sentence — "wake <n> is now <the wake now at the position, by its own `in <duration> — <roles>` fragment> — the list changed since you read it; nothing changed" — removing or rewriting no marker file and printing no JSON under `--json` (the wake section's own rule: "every refusal keeps its wording and prints no JSON"); a position past the (scoped) list keeps today's `not_found` wording even with the flag, the flag on any other wake form refuses with a usage sentence naming `wake --cancel <n>`, and the dashboard, ACP and `tumwater paseo control` wake surfaces are unchanged (they cancel by role or wake immediately — no position-keyed wake write exists on them) and `tumwater guide` is unchanged (the guide names the verbs, not every flag — the family's entries do the same) (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of every entry now on main — the prompt-verbs, page-operator and budgeted-gate entries all merged during this filing day and none takes a file this entry takes: this takes the wake modules and the wake stanza of src/cli/cli-help-text.ts and the wake line of docs/cli.md, the prompt entry's help and docs edits rode the prompt stanza and prompt rows, so the shared files meet at different lines only, as the questions/backlog row pairs did; re-read the wake stanza and the wake line at implementation time because main moves during a filing day; touches src/operator/operator-requests.ts src/operator/operator-intent.ts src/cli/cli-operator-commands.ts src/cli/cli-flag-specs.ts src/cli/cli-marker-commands.ts src/cli/cli-help-text.ts docs/cli.md test/cli-wake-expect-id.test.ts test/cli-operator-commands.test.ts test/docs-cli-control-holds.test.ts test/cli-arg-strictness.test.ts)

**Goal.** `tumwater wake --cancel <n>` — the seen-identity family's last position-keyed destructive write — refuses a cancel whose position now holds another scheduled wake instead of dropping the wrong one, and `wake --list --json` shows each wake's stable id so a caller can carry it from the read to the write.

**Approach (the flag on the cancel shell, the compare on the read the writer already makes).**

- src/operator/operator-requests.ts: `pendingScheduledWakes` carries the marker file's stem (basename without `.json`) beside `{roles, atMs}` — `pendingWakeMarkers` already returns the `file`, the display twin strips it. `cancelScheduledWakeAt` gains an optional `expectedId`: when one is passed and the target wake's stem differs, it answers a `moved` outcome carrying the wake now at the position (its roles and deadline) and removes or rewrites nothing; a position past the (scoped) list keeps today's miss outcome.
- src/operator/operator-intent.ts: `listWakes` rows gain `wakeId` (the stem; the writer there names each file `<now>-<pid>-<random hex>.json`); `renderWakeList` is unchanged — the prose row stays `in <duration> — <roles>`. `cancelWakeAtOutcome` threads the optional expected id and maps `moved` to the refusal the shell prints.
- src/cli/cli-flag-specs.ts + src/cli/cli-marker-commands.ts: an `--expect-id <wakeId>` FlagSpec beside `WAKE_CANCEL_FLAG`, added to wake's row in `runMarkerCommand`'s `perCommandFlags` — the gate, the help listing and shell completion (which derives from the help text) then agree on the flag.
- src/cli/cli-operator-commands.ts: `wakeCancel`'s position form scans the flag and threads it; on `moved` it fails with `listChangedSentence("wake", n, <the wake's row fragment>)` — exit 1, no JSON; the flag on a bare `--cancel`, `--in`, `--list` or the immediate form refuses with `--expect-id only applies to wake --cancel <n>` (the paseo-control usage-refusal shape) and changes nothing.
- src/cli/cli-help-text.ts + docs/cli.md: the wake stanza's `--json` row list gains `wakeId` and the `--cancel <n>` clause gains the flag's sentence; the docs row's `{position, roles, atMs}` claim gains the field.
- Tests: a new test/cli-wake-expect-id.test.ts in the family's shape (test/cli-backlog-expect-title.test.ts) over the existing wake rigs (`requestWake`/`readScheduledWakes`); the wake topic's brace-list pin and the wake-row pins in test/cli-operator-commands.test.ts, the docs-row pin in test/docs-cli-control-holds.test.ts ("wake --list [--role] [--json] prints {position, roles, atMs}") and wake's valid-flags row in test/cli-arg-strictness.test.ts carry the new field and flag.

**Acceptance criteria.**

- `tumwater wake --in 45m` then `tumwater wake --list --json`: each row carries `wakeId` beside `position`, `roles` and `atMs`, equal to its marker file's stem; the prose `wake --list` output is byte-identical to today.
- `tumwater wake --cancel 2 --expect-id <the wakeId --list --json shows at 2>` cancels that wake exactly as today — the same confirmation line, the same ack payload, the marker file removed.
- With the position's wake replaced between read and write (the earlier wake comes due and the poll consumes it, or a new wake is scheduled ahead of it), `--cancel <n> --expect-id <the stale id>` exits 1 with the family's list-changed sentence naming the wake now at the position by its `in <duration> — <roles>` fragment, removes and rewrites no marker file, and prints no JSON under `--json`.
- `--expect-id` on a position past the (scoped) list keeps today's `not_found` wording; on a bare `--cancel`, `--in`, `--list` or the immediate form it refuses with the usage sentence and changes nothing.
- The `--role`-scoped position form checks the identity within the scoped list — the position `wake --list --role X` shows — with the same refusal shape.
- The dashboard, ACP and `tumwater paseo control` wake surfaces and `tumwater guide` are unchanged; `renderWakeList`'s pinned numbering and empty-case wording are unchanged.

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs — the worktree dist is stale at slot setup), then node scripts/check-permit.mjs node dist/test/test-runner.js over the new and amended test files (bare names, never titles); the mutation check is the mismatch arm — disabling the stem compare in `cancelScheduledWakeAt` must redden the new guard test, restore green; run the check after the last edit, backlog files included.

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
