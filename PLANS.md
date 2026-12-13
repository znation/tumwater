# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Widen the qa role's flow-coverage menu to the read-only commands README's Usage section names, so the rotation suggests the product's inspection surfaces instead of eight — add `doctor`, `report`, `history`, `diff`, `reviews`, `backlog`, `questions`, `issues`, `salvage`, `role`, `guide` and `completion` to `QA_FLOWS`, cheapest-first, with `run (real)` last, and correct any name the measurement finds stale (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/cli.md's "Read a kept patch" row plus new test/docs-cli-salvage.test.ts and test/docs-cli-salvage-mutate.test.ts, and docs/feature-doctor.md plus a new test/docs-feature-doctor.test.ts, so this entry takes src/observer/qa-coverage.ts and test/qa-coverage.test.ts and shares no file with either; no done entry widens the menu — the PLANS-DONE grep for `QA_FLOWS` finds the ledger's own extraction into `coverageRows` and the `tui` flow's removal when the TUI went, never an added surface, and the grep for a qa-menu widening or a flow-universe entry finds none; no living doc enumerates the menu — the grep for "Flow coverage" and "never exercised" across docs and README finds none, so the change is code plus its pin test; anchors verified at 43d7c139b — `QA_FLOWS`, `coverageRows` and `renderCoverageBlock` in src/observer/qa-coverage.ts, the menu pin and the never-exercised render pin in test/qa-coverage.test.ts, the qa role's prompt in src/roles/role-catalog.ts, and a COMMAND_HANDLERS dispatch row for each of the twelve added names plus the live `run` alias in src/cli.ts)

**Goal.** The qa role is the team's only user-perspective bug finder. Its prompt says "The README's usage section is your menu of flows" and "exercise the flow at the top of that list" — and that list is the Flow coverage block, which `renderCoverageBlock` renders from `QA_FLOWS`, a fixed eight names (init, status, logs, prompt, reset-counters, gui, run, run (real)) plus any flow already recorded. A name outside the universe can never be suggested, so it can never be exercised, so it is never recorded — the ledger's own chicken-and-egg, in the one place the ledger was built to prevent. README's Usage section offers far more surfaces than eight, and the read-only inspection ones a first-time user meets first — doctor, report, history, diff, reviews, backlog, questions, issues, salvage, role, guide, completion — sit outside the rotation entirely, so the rotation never suggests them and qa's fresh sessions never learn they exist.

**Approach.** Add the twelve names to `QA_FLOWS` in src/observer/qa-coverage.ts, in the read-only block after the existing `status`/`logs` and before the first name that writes or launches (`prompt`), keeping the existing eight's relative order and `run (real)` last. Update test/qa-coverage.test.ts's menu pin and its never-exercised render pin to the new list. Change no logic: `coverageRows`, `renderCoverageBlock`, `recordFlow`, `newestExercise` and `qaCoverageStalled` keep their code, so the consumers — `tumwater role qa`'s ledger section, the status badge, the dashboard's team card and the doctor `qa coverage` row — change only in the rows they render. Keep `run`/`run (real)` rather than renaming them to `start`: the ledger, the qa prompt's `FLOW:` example and BUGS.md's `## Verified` notes already use those names, and `run` is a live dispatch row (`run: startCaseRow`), so a rename would orphan recorded entries for no coverage gain. Correct any name the measurement finds stale — a command token COMMAND_HANDLERS does not carry, or one README's Usage section no longer offers — the code being the contract.

**Files touched.** src/observer/qa-coverage.ts (`QA_FLOWS` and its doc comment) and test/qa-coverage.test.ts (the menu pin and the never-exercised render pin). No new module, no export change, no doc edit: no living doc enumerates the menu, and docs/invariants.md binds only `recordFlow` (INV-BW1) and `qaCoverageStalled`/`newestExercise`, none of which this changes.

**Acceptance criteria.**

- `QA_FLOWS` equals, in this order: init, status, logs, doctor, report, history, diff, reviews, backlog, questions, issues, salvage, role, guide, completion, prompt, reset-counters, gui, run, run (real) — `run (real)` last.
- test/qa-coverage.test.ts passes offline with its menu pin and its never-exercised render pin updated to that list; on an empty ledger `renderCoverageBlock` renders one `  <flow> — never exercised` line for each of the twenty names, never-exercised flows first in menu order (the existing empty-ledger test iterates `QA_FLOWS`, so it passes once the list changes).
- `tumwater role qa` and the dashboard/status surfaces render the same twenty rows in the same order with no consumer code changed, because they read `coverageRows`.
- The doctor `qa coverage` row and the status badge read the ledger's newest exercise, not the menu, so a ledger whose newest exercise is unchanged keeps its verdict.
- A flow recorded under a name outside the menu still renders appended after the menu, so nothing recorded under one of the old eight names is lost — no name is removed.
- test/prompt-roles.test.ts's `init — never exercised` and test/gui-client-drawer.test.ts's `/gui.*never exercised/` hold without edits, because `init` and `gui` stay in the menu.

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
