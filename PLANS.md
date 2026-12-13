# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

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
