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
