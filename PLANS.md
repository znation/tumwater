# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/config.md's key-table "What it does" cells' numeric claims — the `review` row's `timeoutSeconds` default 900 and free-reviewer floor 3600, the `githubIssues` row's scan-interval floor 15, its at-most-500 scan cap and its 50 most-recent closed-upstream records, the `logMaxBytes` row's 16 MiB event-log rotation and five kept generations, and the `instances` row's `feature` … `feature-10` at 5 instances — to the code constants that emit them, in a new test/docs-config-table-claims.test.ts, and correct any cell the measurement finds drifted (planned 2026-12-12 by the plan role; no other entry contends for any file this entry touches — the one waiting entry (the docs/cli.md "Scripting the writes" ack-fields pin) takes docs/cli.md and a new test/docs-cli-scripting.test.ts, and main's `## Planned` holds no other entry; no done entry pins these cells — the done how-it-works pins (PLANS-DONE's "Pin docs/how-it-works.md's 'Scheduling' section's prose claims" and "The numeric defaults docs/how-it-works.md quotes are pinned to the code constants") pin the same figures against docs/how-it-works.md, a separate doc surface with its own test files, the done config.md entries remove notify-table rows, and test/config-doc.test.ts pins only table structure — row order against `TOP_LEVEL_KEYS`/`ROLE_ENTRY_KEYS`/`NOTIFY_EVENT_TYPES`, non-empty cells, and literal Default cells against `defaultConfig()` — never the "What it does" cells, while test/docs-config-prose.test.ts pins the opening paragraph and the 1–8 instance range, which this entry does not re-pin; anchors src/config/config-views.ts `REVIEW_TIMEOUT_S`/`FALLBACK_REVIEW_TIMEOUT_S`, src/config/config-validation.ts's `SCAN_INTERVAL_MINUTES` rule, src/github/issue-scan.ts `ISSUES_PER_PAGE`/`MAX_ISSUE_PAGES` (private consts — this entry exports them), src/github/github-issues-state.ts `ISSUE_ROW_LIST_MAX`, src/events/events.ts `EVENTS_MAX_BYTES`/`EVENTS_KEEP`, src/roles/runner-ids.ts `runnerIds`/`runnerCount`'s `RUNNERS_PER_INSTANCE` doubling, test/helpers/doc-claims.ts `collapsedDocText`/`quotedClaim`, and test/docs-config-per-role-gates.test.ts's `configRow` row-lookup precedent; touches the new test/docs-config-table-claims.test.ts, at most the two `export` keywords in src/github/issue-scan.ts, and docs/config.md's four cells only where a claim measures as drifted)

**Goal.** docs/config.md's two key tables are the operator's map of every setting, and four rows
carry numeric promises the code can break silently: the `review` row promises `timeoutSeconds`
default 900 and a floor of 3600 while the reviewer's own model is free; the `githubIssues` row
promises a scan-interval floor of 15 minutes, a scan of at most 500 issues, and retention of the
50 most-recent closed-upstream records; the `logMaxBytes` row promises the harness event log
rotates at a fixed 16 MiB and keeps five generations; the `instances` row promises runner ids
`feature` … `feature-10` at 5 instances ("twice as many"). test/config-doc.test.ts pins the
tables' structure and Default cells, but nothing compares these "What it does" figures to the
constants that emit them, so a retuned constant leaves the reference quoting the old figure.

**Approach.** Add test/docs-config-table-claims.test.ts following the established doc-pin pattern
(test/docs-config-prose.test.ts's `collapsedDocText` + `quotedClaim` extraction and
test/docs-config-per-role-gates.test.ts's `configRow` row lookup), with four pin groups:
1. `review` row: extract the cell's "default 900" and "at least 3600" figures and assert they
equal `REVIEW_TIMEOUT_S` and `FALLBACK_REVIEW_TIMEOUT_S` (src/config/config-views.ts).
2. `githubIssues` row: assert the cell's "at least 15" against `validateConfig` behavior — a
config with `githubIssues.scanIntervalMinutes` 15 loads and 14 is refused with a message naming
"at least 15" (the `SCAN_INTERVAL_MINUTES` rule in src/config/config-validation.ts; no export
needed); export `ISSUES_PER_PAGE` and `MAX_ISSUE_PAGES` from src/github/issue-scan.ts
(`const` → `export const`, no behavior change) and assert their product equals the cell's 500;
assert `ISSUE_ROW_LIST_MAX` equals the cell's 50.
3. `logMaxBytes` row: assert `EVENTS_MAX_BYTES / (1024 * 1024)` is 16 with the cell quoting
"16 MiB", and `EVENTS_KEEP` is 5 with the cell quoting "five rotated generations".
4. `instances` row: build a config from `defaultConfig()` with `roles.feature.instances` 5 and
assert `runnerIds()` yields exactly the 10 feature ids `feature`, `feature-2` … `feature-10`,
matching the cell's "`feature` … `feature-10` at 5" and the 2× `RUNNERS_PER_INSTANCE` doubling
`runnerCount` applies.
Out of scope, deliberately: the role-table `minRunIntervalSeconds` row's `planBacklogFull`
scheduling prose (behavior pinned by test/scheduling.test.ts), the notify table's "When it
fires" prose, and the `review` row's load/diff stretch behavior. All four rows measured accurate
at planning time (2026-12-12, main b09991174), so the expected outcome is a green pin with no
doc edit; a cell that measures as drifted is corrected to the constant.

**Files touched.** New test/docs-config-table-claims.test.ts; at most the two `export` keywords
in src/github/issue-scan.ts; docs/config.md's four cells only where a claim measures as drifted.

**Acceptance criteria.**
- The new test file passes against main's tip with docs/config.md unedited.
- The pins bite: changing `EVENTS_KEEP` 5→6 fails the logMaxBytes pin by name; changing
`REVIEW_TIMEOUT_S` fails the review pin; changing `ISSUE_ROW_LIST_MAX` fails the githubIssues
pin; the instances pin fails when the runner ids at `instances: 5` no longer end at
`feature-10`. The implementer confirms each mutation locally and restores it.
- `validateConfig` accepts `githubIssues.scanIntervalMinutes` 15 and refuses 14 with a message
naming "at least 15" — the test asserts both halves.
- test/config-doc.test.ts's and test/docs-config-prose.test.ts's existing cases pass unedited.
- Any src/ change is limited to the two exports — no behavior change, no printed output change —
and docs/invariants.md is untouched (the change adds a doc-parity test, it changes no
guarantee).

### Pin docs/how-it-works.md's "Interruptions" section's machine-checkable claims — the two salvage-directory paths, the `maintenance_start`/`maintenance_done` event pair, the 60 s review-error first wait, the doctor `salvage patches` row with its `salvage-patches` alert and the "at the next prune pass" wording, and the merge-conflict drop limit the section states — to the code that emits them, in a new test/docs-how-it-works-interruptions.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting entries take docs/cli.md and a new test/docs-cli-scripting.test.ts (feature d095e1d, in flight) and docs/config.md's key-table cells and a new test/docs-config-table-claims.test.ts (plan branch a4212e4) respectively, and main's `## Planned` holds no other entry; no done entry pins this section — test/docs-how-it-works.test.ts pins numeric claims across the doc's other sections (its "maintenance permit floor" case is the Scheduling section's figure) and test/docs-how-it-works-scheduling.test.ts slices only the Scheduling section, and the PLANS-DONE grep hits for "Interruptions" are a done director-clause doc edit and the done scheduling pin's byte-identical acceptance line, never a pin test; the grep for `HOLD_BASE_MS` and `salvage/pending` in PLANS-DONE finds only behavior-split and doctor-behavior entries, no doc pin; anchors verified at cb4ab9f6 — `salvageDir`/`salvagePendingDir` (src/paths.ts), the `maintenance_start`/`maintenance_done` keys (src/events/event-labels.ts), `HOLD_BASE_MS = 60_000` (src/team/team-hold.ts, reached through `reviewBackoffMs`/`escalatedHoldMs` in src/merge/merge-post-review-drain.ts), `checkSalvagePatches` and its `at the next prune pass` half-second rule (src/doctor/doctor-salvage.ts), the `salvage-patches` alert key (src/ui/team-alerts.ts), and `MERGE_CONFLICT_LIMIT = 2` (src/runner/runner-leftover.ts, consumed in src/scheduling/skip.ts) against the section's "last three merges" drop sentence — the implementer measures the count's increment semantics and corrects whichever side drifted, the code being the contract; touches a new test/docs-how-it-works-interruptions.test.ts and docs/how-it-works.md's Interruptions section only where a claim measures as drifted)

**Goal.** The "Interruptions" section of docs/how-it-works.md is the operator's spec for what
crash recovery leaves on disk and in the feed: where salvaged edits live, which event codes the
maintenance pass logs, how long a review error waits before its retry, which doctor row and alert
name the kept patches, and when a commit keeps losing merge conflicts and is dropped. Operators
and scripts read these — the salvage directories are paths on disk, the event codes appear in
`tumwater logs` feeds — and nothing today ties the section's claims to the code that emits them:
no test slices this section (test/docs-how-it-works.test.ts pins the doc's numeric claims across
its other sections, test/docs-how-it-works-scheduling.test.ts the Scheduling section only), and
the behavior tests (test/doctor-checks.test.ts's `checkSalvagePatches` cases, the salvage and
merge-queue suites) pin the code without ever reading the doc. A renamed salvage directory, a
re-thresholded review-error wait, or a moved conflict-drop limit can leave this section promising
what the code no longer does.

**Approach.** New test/docs-how-it-works-interruptions.test.ts following
test/docs-how-it-works.test.ts's pattern: read docs/how-it-works.md, slice the section from its
`## Interruptions` heading to the next `##` heading (guarding that the slice is non-empty so a
moved heading fails the file, not silently passes), and assert each machine-checkable claim below
against the code that emits it, importing the constant or calling the function — no re-derived
literals:

1. The section's salvage paths `.tumwater/salvage/pending/<role>/` and `.tumwater/salvage/` are
   what `salvagePendingDir`/`salvageDir` (src/paths.ts) build under a fixture root — compare the
   functions' output tails, so the assertion bites on a changed join or directory name.
2. The `maintenance_start`/`maintenance_done` codes the section names are keys of the event
   vocabulary (src/events/event-labels.ts).
3. "a review error waits 60 s first" equals `HOLD_BASE_MS` (src/team/team-hold.ts) expressed in
   seconds — the base the review-error retry path (`reviewBackoffMs` → `escalatedHoldMs`,
   src/merge/merge-post-review-drain.ts) holds at escalation 0.
4. The doctor row name "salvage patches" and the alert key `salvage-patches` exist: call
   `checkSalvagePatches` (src/doctor/doctor-salvage.ts) as test/doctor-checks.test.ts does — the
   empty-root `ok` detail and a deadline within the half-second window producing the
   `at the next prune pass` wording the section quotes — and the `salvage-patches` key names the
   standing alert (src/ui/team-alerts.ts).
5. The drop-limit sentence: measure how many conflict-hit merges `MERGE_CONFLICT_LIMIT`
   (src/runner/runner-leftover.ts) and its consumption in src/scheduling/skip.ts's
   `mergeConflicts?.count` check take to drop a commit, then assert the doc's sentence names that
   number. The section currently says "last three merges" while the constant is 2 — if the
   measurement confirms the drift, the doc's number is corrected to the shipped behavior; if the
   count semantics make the doc right, the test pins the doc to the measured semantics instead.

Each case names its claim in the assertion message so a failure points at the sentence and the
constant. No src logic change: every cited symbol is already exported (verified).

**Files touched.** A new test/docs-how-it-works-interruptions.test.ts (its header comment names
the pinned claims and the anchors above); docs/how-it-works.md's "## Interruptions" section only
where a claim measures as drifted — expected at minimum the drop-limit number if the measurement
confirms the `MERGE_CONFLICT_LIMIT` drift. No src file's logic changes.

**Acceptance criteria.**
- test/docs-how-it-works-interruptions.test.ts passes on the tree, and each case fails naming its
  claim when the cited code or the doc's sentence changes by one: `HOLD_BASE_MS` moving off
  60_000, the salvage join changing, an event key renamed, `checkSalvagePatches`' wording changing,
  or the doc's "60 s"/path/row-name sentences reworded each trip the matching case; moving or
  deleting the `## Interruptions` heading trips the slice guard.
- The drop-limit case asserts the doc's sentence against the measured `MERGE_CONFLICT_LIMIT`
  behavior, and docs/how-it-works.md carries the corrected number where the measurement found the
  doc drifted.
- docs/how-it-works.md changes only inside the "## Interruptions" section, and only where a claim
  measures as drifted; every other section of the file is byte-identical.
- No src file's logic changes; the project's check is green.

### Subtract the dead strike-cap plumbing — nothing increments `unreviewFailures` and nothing sets `GateResult.discarded`, so remove the two unreachable `gate.discarded` branches and the `discarded: true` result variant in src/merge/merge-core.ts, the never-written `discarded` field on `GateResult` in src/review/review.ts, the never-incremented `unreviewFailures` field with its reset and heal lines, and the comments that still promise a three-strike discard, as a behavior-identical cleanup (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting entries take docs/config.md's key-table cells plus a new test/docs-config-table-claims.test.ts and docs/how-it-works.md's Interruptions section plus a new test/docs-how-it-works-interruptions.test.ts, and the one unmerged plan branch takes docs/how-it-works.md's merge-pipeline section plus a new test/docs-how-it-works-merge-pipeline.test.ts; this entry touches no doc's body text and no new test file, and docs/invariants.md's only strike-cap mention is inside the already-retired struck-through INV-I1 block, so no invariant needs updating; the unmerged merge-pipeline pin deliberately rewords docs/how-it-works.md's "up to three strikes" sentence while leaving this plumbing in place and recording it as a cleanup candidate — this entry is that cleanup, and because it removes only unreachable code, the reworded sentence stays true whether this lands first or second; no done entry removed this plumbing — the PLANS-DONE grep hits for "strike" and "discarded" are prompt_discarded, conflict-handback and self-check-revert entries, none touching `GateResult.discarded` or `unreviewFailures`; anchors verified at 87baa9c — `unreviewFailures` is declared in src/runner/runner-state-types.ts, reset once in src/review/review.ts's `reject` closure and healed in src/runner/runner-state-load.ts, and the grep for any increment (`unreviewFailures++`, `unreviewFailures +=`, `unreviewFailures =` non-zero) across src finds none; `discarded?: boolean` on `GateResult` (src/review/review.ts) is never assigned — the only `discarded: true` assignment in src is the return inside merge-core.ts's own unreachable branch, and the grep for `.discarded` reads finds only merge-core.ts's two `if (gate.discarded)` guards, in `settleGateVerdict` and in the conflict re-review closure of `rebasePinThenReview`; the gate producers src/review/review.ts (`reviewPinnedChange`), src/review/review-precheck.ts and src/review/gate-result.ts construct no `discarded`; no test exercises either branch — the test-dir grep for `discarded` near merge-core symbols finds only abort/conflict cases; stale-comment sites measured: src/merge/merge-queue.ts's "governs the strike cap" line, src/runner/runner-state-types.ts's "Past the limit the leftover is discarded" doc, src/runner/runner-state-load.ts's "guard count (mergeConflicts, unreviewFailures)" comment, src/build/build-check.ts and src/build/build-check-scoped.ts's "3-strike discard" comments, src/config/config-schema.ts's "no strike" clause, src/run/run-outcome.ts's two strike mentions, and src/merge/merge-core.ts's own doc comments; touches src/merge/merge-core.ts, src/review/review.ts, src/runner/runner-state-types.ts, src/runner/runner-state-load.ts, the comment-only files above, and the four test files whose assertions name the removed field: test/review-precheck-verdict.test.ts, test/review-precheck-closed.test.ts, test/review.test.ts, test/runner-state.test.ts)

**Goal.** The pre-merge model reviewer was deleted long ago: today's gate is the deterministic
build-check plus pre-check, and its `GateResult` can be `approved`, `exempt`, `rejected`,
`aborted` or `failed` — never `discarded`. The strike-cap plumbing built around a discard that
the gate can no longer emit is dead: `GateResult.discarded` is declared with a doc comment and
never assigned, so merge-core's two `if (gate.discarded)` guards (the strike-cap discard in
`settleGateVerdict` and the conflict re-review's discard arm) are unreachable, the
`discarded?: true` on the settle result variant is never read, and `RunnerState.unreviewFailures`
is declared, reset on every reject and healed on load, but never incremented — the "up to three
strikes" counter can only ever be 0. Dead bookkeeping plus comments promising behavior the code
cannot emit misleads every reader, and the pending merge-pipeline doc pin records this removal as
the follow-up cleanup.

**Approach.** Pure subtraction, no behavior change, in one pass:
1. src/review/review.ts: delete the `discarded?: boolean` field and its doc comment from
   `GateResult`; delete the `state.unreviewFailures = 0;` line in the `reject` closure (the
   surrounding comment's "reset the failure count" clause goes with it; `recordReview` and the
   reject bookkeeping stay).
2. src/merge/merge-core.ts: in `settleGateVerdict`, delete the `if (gate.discarded)` block so a
   `failed` verdict always keeps the pin and returns `{ kind: "result", result: "review_error" }`;
   in the conflict re-review closure, delete its `if (gate.discarded)` arm so a failed re-review
   always returns `{ verdict: "retry" }`; drop `discarded?: true` from the result variant and the
   strike-cap mentions in this file's doc comments (the `mergeApprovedChange` doc and the
   `settleGateVerdict` doc keep describing failed-keeps-the-pin, which is now the whole truth).
3. src/runner/runner-state-types.ts: delete the `unreviewFailures?: number` field and its doc
   comment; src/runner/runner-state-load.ts: delete the `healOptionalNumber(s,
   "unreviewFailures")` line and amend the `healNumber` doc comment to drop it from the guard-count
   example. An old persisted state file carrying the key still loads — the loader reads named
   fields, extra keys are ignored — so no migration is needed.
4. Comment-only corrections at the measured stale sites (src/merge/merge-queue.ts, src/build/build-check.ts,
   src/build/build-check-scoped.ts, src/config/config-schema.ts, src/run/run-outcome.ts): reword
   each strike mention to describe what the code does — a failed gate verdict keeps the pin for
   the next re-merge. No logic in those files changes.
5. Update the four named test files: drop or reword the assertions that name `unreviewFailures`
   or a strike reset, keeping every other assertion in those files untouched. No test exercised
   either discard branch, so no test's scenario changes.
Out of scope, deliberately: docs/how-it-works.md's "up to three strikes" sentence — the waiting
merge-pipeline pin owns that rewording, and this entry edits no doc body text; `POST_REVIEW_FAILURE_LIMIT`
(src/review/post-merge-review.ts), the live post-landing review failure cap, stays as it is.

**Files touched.** src/merge/merge-core.ts, src/review/review.ts, src/runner/runner-state-types.ts,
src/runner/runner-state-load.ts, src/merge/merge-queue.ts, src/build/build-check.ts,
src/build/build-check-scoped.ts, src/config/config-schema.ts, src/run/run-outcome.ts, and the four
named test files. No new file, no doc file, no exported API change.

**Acceptance criteria.**
- A grep of src/ and test/ for `unreviewFailures` finds nothing, and for `gate.discarded` or
  `discarded: true` in src/merge and src/review finds nothing; `tsc` is clean, so no dangling
  reference remains anywhere the compiler can see.
- Behavior is unchanged where it was live: a pinned change whose gate verdict is `failed` still
  keeps its pin and reports `review_error` (the under-cap path this cleanup leaves standing), and
  a `rejected` verdict still discards the pin — the project's existing merge and review tests pass
  without any scenario edited except the four files' removed-field assertions.
- The comments this entry rewords no longer promise a strike cap, a discarded commit, or a
  three-strike limit anywhere in src; a reader of merge-core's `settleGateVerdict` sees exactly
  the shipped behavior: rejected discards, failed keeps the pin, aborted fails closed.
- The project's check is green, and docs/invariants.md is untouched — its only strike-cap mention
  sits inside the retired INV-I1 block.

### Pin docs/how-it-works.md's "The merge pipeline" section's machine-checkable claims — the `mergeApprovedChange` name, the dedicated `_merge` workspace, the `VERIFY_TIER`/`MERGE_TIER` permits, the bugfix prompt's flake list "in the last 24 h", the drain's "oldest eligible kept pin, by its commit's date" order, the `check.gateCommand` off-by-default rule, and the "Errors keep the commit for re-review, up to three strikes" sentence — to the code that emits them, in a new test/docs-how-it-works-merge-pipeline.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for a file's edits — the two waiting entries take docs/config.md's key-table cells and a new test/docs-config-table-claims.test.ts, and docs/how-it-works.md's Interruptions section and a new test/docs-how-it-works-interruptions.test.ts, the latter sharing only the doc file and editing a different section, so a later merge rebases; no done entry pins this section — the done how-it-works pins cover the numeric defaults family (maxConcurrentChecks, permit floor, diskReclaimGB, worktreeIdleReclaimHours, the 4-hour restart cooldown, the daily-cap default), the Updates section's quoted status strings, the Scheduling section, and test/docs-how-it-works.test.ts's check.timeoutSeconds/review.timeoutSeconds cases, and the file's "24 h" hits are the doctor `workspaces` row and the scheduling claim-idle sentences, never this section's flake list; the grep for `mergeApprovedChange`, `_merge`, `VERIFY_TIER`, `KNOWN_FLAKE`, `gateCommand` and "strike" across test/docs-how-it-works.test.ts and test/docs-how-it-works-scheduling.test.ts prints no case over this section's prose; anchors verified at 87baa9c — `mergeApprovedChange` exported (src/merge/merge-core.ts), `mergeWorktreePath` joining `worktreesDir(root)` with `_merge` (src/paths.ts), `VERIFY_TIER = -1` and `MERGE_TIER = VERIFY_TIER - 1` exported (src/merge/merge-author.ts), `KNOWN_FLAKE_WINDOW_MS = DAY_MS` (src/review/known-flakes.ts) read by `flakeCounts` in the run prompt (src/run/run-prompt.ts), `oldestPinFirst` sorting pins by `pinCommitDates` age with unreadable dates last (src/merge/merge-drain.ts), and `gateCommand` optional in `CHECK_KEYS` (src/config/config-schema.ts) and absent from `defaultConfig` (src/config/config.ts); measured drift the implementer re-checks before correcting — the section's "Errors keep the commit for re-review, up to three strikes" sentence promises a pre-merge strike cap the code no longer has: `unreviewFailures` occurs six times in src and nothing increments it (review.ts's reject closure only resets it, runner-state-load.ts only heals it), no path ever sets `GateResult.discarded` true (the pre-merge model reviewer's modules were deleted; `reviewAttempt` now ends at the deterministic diff rules plus the build pre-check), so the strike-cap discard branch in merge-core.ts's `settleGateVerdict` is dead and the doc sentence describes behavior the code cannot emit — the implementer confirms the measurement, then corrects the sentence to describe the shipped behavior (a failed gate verdict's `review_error` keeps the pin for the next re-merge; the failure-count cap the doc may still name is the post-landing review's `POST_REVIEW_FAILURE_LIMIT = 3` in src/review/post-merge-review.ts if the sentence keeps any number), and leaves the dead `discarded` plumbing in place — deleting it is a separate cleanup change, recorded in the run's summary, not this one; touches a new test/docs-how-it-works-merge-pipeline.test.ts and docs/how-it-works.md's "The merge pipeline" section only where a claim measures as drifted)

**Goal.** docs/how-it-works.md's "The merge pipeline" section (the Run-ended-by-pin intro, the
Rebase/Check/Gate/Merge/Gate-then-merge bullets, and the strikes-and-abort closing paragraph)
states machine-checkable claims no test reads: it names `mergeApprovedChange` and the `_merge`
workspace, says the gate holds a `VERIFY_TIER` permit "ahead of any waiting run" and the conflict
resolver one at `MERGE_TIER`, says the bugfix prompt lists flake-excused checks "in the last 24 h",
says the drain merges "the oldest eligible kept pin, by its commit's date", says `check.gateCommand`
"is off by default", and promises "Errors keep the commit for re-review, up to three strikes".

**Approach.** Add one new test file, test/docs-how-it-works-merge-pipeline.test.ts, following the
done doc-pin family's pattern (test/helpers/doc-claims.ts's `collapsedDocText`/`quotedClaim`, and
test/docs-how-it-works.test.ts's `pinned()`-style cases): slice the section between its `## The merge
pipeline` heading and the next `##`, then pin each claim to its anchor — the section's `mergeApprovedChange`
mention against the exported function in src/merge/merge-core.ts; the `_merge` workspace name against
`mergeWorktreePath`'s joined suffix in src/paths.ts; the `VERIFY_TIER`/`MERGE_TIER` ordering sentence
against the two exported constants in src/merge/merge-author.ts (`MERGE_TIER` is one below
`VERIFY_TIER`, both below the pool's positive tiers, so "ahead of any waiting run" holds); the
"last 24 h" flake window against `KNOWN_FLAKE_WINDOW_MS` equal to `DAY_MS` in src/review/known-flakes.ts;
the drain order against `oldestPinFirst`'s age sort over `pinCommitDates` in src/merge/merge-drain.ts;
and the `check.gateCommand` off-by-default claim against `gateCommand` being optional in `CHECK_KEYS`
and absent from `defaultConfig()`. Then handle the strikes sentence as a measured drift: confirm that
no src path increments `unreviewFailures` and no path constructs `GateResult.discarded: true` (the
grep evidence is in the heading), and correct the sentence to describe the shipped behavior — a failed
verdict's `review_error` keeps the pin for the next re-merge — keeping any number the sentence keeps
tied to the post-landing review's `POST_REVIEW_FAILURE_LIMIT = 3` if the corrected wording still quotes
one. Do not delete the dead `discarded` plumbing (GateResult's field, merge-core's branches, the
stale comments in review.ts/merge-queue.ts); name it in the run summary as a cleanup candidate for a
later change.

**Files touched.**
- New test/docs-how-it-works-merge-pipeline.test.ts.
- docs/how-it-works.md's "The merge pipeline" section only where a claim measures as drifted (the
  strikes sentence is the expected one); every other section of the file byte-identical.

**Acceptance criteria.**
- The new test file, run offline, passes: each pinned case reads the doc's section text and the
  exported anchor and fails if the doc's claim or the anchor's value drifts (e.g. changing
  `KNOWN_FLAKE_WINDOW_MS` away from a day, or renaming `mergeApprovedChange`, fails its case).
- The section no longer promises "up to three strikes" as pre-merge behavior; the corrected sentence
  matches what `settleGateVerdict`'s live branches do — an under-cap `review_error` keeps the pin —
  and a test case pins the corrected sentence's wording (it is operator-visible contract text).
- The strikes-sentence measurement is reproducible: `grep -rn "unreviewFailures" src/` shows no
  increment, and no `discarded: true` is constructed anywhere in src.
- No src logic changes; the dead `discarded` field and its readers stay in place.
- docs/how-it-works.md outside the "The merge pipeline" section is byte-identical, and the project's
  check is green.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
