# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Extend the keys-only field-list check to `history --summary --json`: deepEqual the two brace lists the `tumwater help history` stanza carries — `{ roles, total }` (the SUMMARY_JSON_KEYS constant) and `{ models, total }` (hardcoded beside it) — against the measured summary payloads' top-level keys in insertion order (planned 2026-12-14 by the plan role; independent — test/cli-history-result.test.ts is the only file this entry touches besides PLANS.md itself, and the change is the one new check: the bug/plan keys-only entry landed 2026-12-14 (82b259bd6) taking the `bug --list`/`plan --list` stanzas and test/backlog-write-list.test.ts, the backlog-stanza entry is claimed in flight taking the `backlog` stanza and test/backlog-render.test.ts and moving its own PLANS.md entry from the section's middle while this entry appends at its end, the questions/init keys checks (done 2026-12-14, 46715b16d) take test/help.test.ts only, and a PLANS-DONE grep for "keys-only", "field list", "field-list", "SUMMARY_JSON_KEYS" and "summarizeRunRows" finds the docs/cli.md row/bullet pin family — the Watch run history row's parts 1/2–2/2 (done 2026-12-13) pin the row's clauses, never the stanza's summary brace lists — the report-chart seed lists and the four family entries, none of which reads the history summary envelope — while the done entries that grew the summary rows (medianDurationMs, preEditPromptTokens, checkpointCompactions) edited the row cells and the stanza's columns without a keys check against the envelope; anchors verified at 82b259bd6 — the SUMMARY_JSON_KEYS constant and the history stanza's "with --json, ${SUMMARY_JSON_KEYS}" and "of by role; with --json, { models, total }" phrases in src/cli/cli-help-text.ts (82b259bd6's two hunks sit at the bug/plan stanzas' source lines, the history stanza untouched), the two and only brace lists in helpTopic("history")'s 65 lines with /with --json, \{[^}]*\}/ matching exactly them in role-then-model order (measured via dist), sayHistory's `sayJson(summary ? (byModel ? summarizeRunRowsByModel(rows) : summarizeRunRows(rows)) : { rows })` emission and its `rows.length > 0` summary guard in src/history/history.ts, summarizeRunRows' `{ roles, total }` and summarizeRunRowsByModel's `{ models, total }` returns in src/history/history-data.ts, helpTopic in src/cli/cli-help.ts, oneLine in test/helpers/oracles.js and cli in test/helpers/cli-harness.js (both already imported by the target file), seededHistoryRepo in test/fixtures/history-fixtures.js, and the "history --summary tallies each role's outcomes over the rows the table would print" test's `cli(repo, "history", "--summary", "--json")` and `cli(repo, "history", "--summary", "--by", "model", "--json")` runs and its `{ roles: unknown[]; total: unknown }` envelope cast with its whole-object payload.total deepEqual in test/cli-history-result.test.ts)

**Goal.** `tumwater help history`'s stanza enumerates its summary `--json` payloads' exact top-level keys — "with --json, { roles, total }" for the role grouping (via the SUMMARY_JSON_KEYS constant) and "with --json, { models, total }" for `--by model` — but nothing ties those lists to the payloads: the file that pins the summary's behavior casts the envelope to `{ roles: unknown[]; total: unknown }`, deepEquals the `total` row as a whole and asserts per-row fields, and never enumerates the envelope's keys. A top-level key added to or renamed in summarizeRunRows/summarizeRunRowsByModel (src/history/history-data.ts) passes every test today and leaves the help's lists silently stale — the drift class the questions-family keys check guards after `askedBy` actually drifted out of its four field lists (fixed 2026-12-14), and the class the init/questions, bug/plan and backlog keys checks now pin. Both lists are accurate today — the builders return exactly those keys and sayHistory emits the builder's output directly through sayJson — so the change is the missing tie alone, not a wording amendment.

**Approach.** Add one keys-only check to test/cli-history-result.test.ts, beside the "history --summary tallies each role's outcomes over the rows the table would print" test. Measure both payloads through the CLI the way that test already does — `cli(repo, "history", "--summary", "--json")` and `cli(repo, "history", "--summary", "--by", "model", "--json")` against `seededHistoryRepo()` (a seeded, non-empty log is required: on an empty log `--summary --json` answers `{ rows: [] }`, sayHistory's `rows.length > 0` guard, src/history/history.ts) — parse both brace lists out of `oneLine(helpTopic("history")!)` with a regex anchored on the "with --json, { … }" phrase (the topic's two and only brace lists, in role-then-model order — measured via dist), split each on commas, and deepEqual it against Object.keys of the measured payload in insertion order, with the init check's drift-message shape naming the surface whose list moved; zero regex matches fails the check loudly (assert.ok) rather than passing silently, the way the bug/plan entry's check (82b259bd6) fails on a reworded stanza. Add the helpTopic import from ../src/cli/cli-help.js; oneLine and the file's fixtures are already imported. No stanza-text edit — both lists are accurate today — and no src change.

**Files touched.** test/cli-history-result.test.ts only. No src change, no docs/cli.md edit (the Watch run history row-pin family reads the row's clauses, not the stanza's brace lists, and the stanza wording is unchanged), no docs/invariants.md edit (a test-only pin changes no guarantee — its `history` mentions bind handleLogs and the runRows collector, neither touched).

**Acceptance criteria.**

- The new check passes today: the role-grouped payload's top-level keys deepEqual the stanza's first list ("roles, total") in insertion order, and the `--by model` payload's keys deepEqual the second ("models, total"), both measured through `cli()` against `seededHistoryRepo()`.
- The check fails on envelope drift: a top-level key added to summarizeRunRows' or summarizeRunRowsByModel's returned object without the stanza's list growing fails the check, its message naming the surface and the differing keys — the feature run simulates the drift once (a temporary third key), sees the failure, and reverts it, leaving the source byte-identical.
- The check's parse is the one stated: the "with --json, { … }" regex over oneLine(helpTopic("history")!) matches exactly two lists in order, and a stanza rewording that breaks the anchor fails the check loudly instead of matching nothing.
- The file's existing pins stay green unedited — the summary tallies test with its whole-object `payload.total` deepEqual and its `--by model` median pins — and every src file is unchanged: the run's diff touches test/cli-history-result.test.ts and PLANS.md only.
- test/cli-history-result.test.ts passes through the project's runner offline, and the gate's affected-tests mapping picks up the change.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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

## Done
