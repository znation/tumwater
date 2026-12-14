# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Extend the keys-only field-list check to the `backlog` stanza: amend its `--json` field list to name the per-row `hold`/`inProgress` on plan and bug rows, `askedBy` on question rows and the top-level `holds` key the positioned payload carries, and deepEqual each list against the builders' row keys (planned 2026-12-14 by the plan role; independent — src/cli/cli-help-text.ts's `tumwater backlog` stanza and test/backlog-render.test.ts are the only files this entry touches, the waiting bug/plan keys-only entry takes the `bug --list`/`plan --list` stanzas and test/backlog-write-list.test.ts only — the two entries share cli-help-text.ts in distinct stanzas, so whichever lands second rebases there — the questions and init keys checks (done 2026-12-14, 46715b16d) take test/help.test.ts only, the docs/cli.md row-pin family is a separate surface this entry does not touch, and a PLANS-DONE grep for "keys-only", "field list" and "field-list" finds no finished plan extending the check to the backlog stanza — the done 2026-12-02 entry added the stanza's since/ageDays wording and the done 2026-12-03 entry added the rows' hold/inProgress keys, each editing the stanza or the row builders without a keys check; anchors verified at 606dff66b — positionBacklog, its planRow/questionRow builders and the PositionedEntry type in src/backlog/backlog-render.ts, questionDataRow and questionAsker in src/backlog/backlog-question-answer.ts, the `backlog` stanza in src/cli/cli-help-text.ts and helpTopic in src/cli/cli-help.ts, the "tumwater backlog --json prints the three entry arrays the Markdown view renders" test with its bare-directory {plans, bugs, questions, holds, inProgress} deepEqual, the "positionBacklog adds since/ageDays from each heading's filing stamp" and "positionBacklog puts each plan/bug row's own hold and inProgress on the row" tests in test/backlog-render.test.ts, the init and questions keys checks' parse-and-deepEqual pattern in test/help.test.ts, and oneLine in test/helpers/oracles.js))

**Goal.** The `backlog` stanza's `--json` field list and the positioned payload behind it have drifted: the stanza says each row carries "position, title and body, plus — on a row whose heading carries a filing stamp — since and ageDays", but `positionBacklog`'s plan/bug rows also carry per-row `hold` and `inProgress`, question rows carry `askedBy`, and the document carries a top-level `holds` key the stanza never names — it describes `inProgress` only as "a key parallel to the arrays". The row keys landed 2026-12-03 ("positionBacklog puts each plan/bug row's own hold and inProgress on the row") without the stanza growing, the exact drift class the init and questions keys-only checks were built to stop; today nothing compares the stanza's lists to the builders' keys — test/backlog-render.test.ts deepEquals only the three extracted row keys and the empty-document shape, so a fourth row key or a renamed top-level key ships silent on the help side.

**Approach.** (1) Amend the `backlog` stanza in src/cli/cli-help-text.ts into parseable comma lists in the builders' insertion order: the plan/bug row list "position, title, body, hold, inProgress" followed by the existing conditional clause for since/ageDays; the question row list "position, title, body, askedBy" with the same conditional pair; and the document's top-level keys "plans, bugs, questions, holds, inProgress" where the stanza names the three arrays and the parallel `inProgress` key today. The rest of the stanza (--ready/--held/--grep, the working-on mark, position addressing, the follow refusal) stays unchanged. No test pins the current wording — a grep for "the same pair the entry's own list prints" and "three entry arrays" over test/ finds only the backlog-render test titles, not stanza-text regexes — and docs/invariants.md names no guarantee over the `--json` field list (a grep for "backlog" over it finds the file-entry and commit sections only). (2) Add the keys-only check to test/backlog-render.test.ts, beside the positionBacklog tests, importing helpTopic from ../src/cli/cli-help.js and oneLine from ./helpers/oracles.js the way test/help.test.ts's init/questions checks do. Parse each list out of oneLine(helpTopic("backlog")!) with regexes quoting the amended wording, split on commas, and deepEqual against the builders' keys in insertion order: Object.keys of a positioned plan row and question row built from inline fixtures the way the "positionBacklog adds since/ageDays from each heading's filing stamp" test builds them — an undated entry, a dated plan heading carrying a filing stamp, and a question entry with an `(asked by …)` clause — with holds/inProgress passed so the plan/bug row carries both keys, and the positioned view's own keys for the top-level list. Unlike the bug/plan entry's check, whose builders are module-private and measured through CLI runs, positionBacklog and questionDataRow are exported, so this check compares against the builders directly like the init/questions checks do.

**Files touched.** src/cli/cli-help-text.ts (the `tumwater backlog` stanza only); test/backlog-render.test.ts. No payload or CLI-behavior change; docs/cli.md needs no edit — the docs row-pin family is a separate surface; docs/invariants.md untouched — the change adds a pin and completes the help wording, it changes no guarantee.

**Acceptance criteria.**

- `tumwater help backlog`'s stanza enumerates, for the `--json` rows, every key the positioned payload carries: plan/bug rows position, title, body, hold, inProgress plus since/ageDays on a heading with a filing stamp; question rows position, title, body, askedBy plus the pair on a dated heading; and the document's plans, bugs, questions, holds and inProgress keys — with every other clause of the stanza unchanged.
- A new check in test/backlog-render.test.ts deepEquals each parsed list against Object.keys of the corresponding builder row or the positioned view, in insertion order, and fails with the init check's drift-message shape naming the surface whose list moved — given today's payload it passes against the amended stanza; a row key added to positionBacklog without the stanza growing fails it naming the extra key.
- `tumwater backlog --json`'s output is unchanged: the file's existing tests — the three-arrays test, the bare-directory document deepEqual, the positionBacklog row and since/ageDays tests — pass unedited, and no src file outside cli-help-text.ts changes.
- The amended stanza stays parseable by the generic help-topic checks in test/help.test.ts, and both touched test files pass through the project's runner.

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
