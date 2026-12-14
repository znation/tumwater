# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Widen the qa role's flow-coverage menu to the five read-only commands docs/cli.md documents that the menu still lacks — `help`, `version`, `brief`, `config` and `principles` — so the rotation's universe covers every read-only inspection surface, with the two repo-free names (`help`, `version`) cheapest-first at the read-only block's head (planned 2026-12-14 by the plan role; independent — `## Planned` holds nothing else, so no entry contends for the files; the done 2026-12-13 widening added the README-named read-only commands and left these five out because README's Usage section does not name them, and the PLANS-DONE grep for `QA_FLOWS` finds no other menu widening, so no entry covers this; no living doc enumerates the menu — the grep for "run (real)" and "Flow coverage" across docs/ and README finds none — so the change is code plus its pin test; anchors verified at c2bf81816 — `QA_FLOWS`, `coverageRows` and `renderCoverageBlock` in src/observer/qa-coverage.ts, the menu pin test ("QA_FLOWS mirrors the qa menu, cheapest-first, with the expensive real run last") and the never-exercised render pin in test/qa-coverage.test.ts, and a COMMAND_HANDLERS dispatch row for each added name in src/cli.ts: version (`versionCaseRow`), help (`helpCaseRow`), brief (`cmdBrief` via cli-brief-command.ts), config (`cmdConfigCase` via cli-config-commands.ts), principles (`cmdPrinciples` via cli-principles-command.ts))

**Goal.** The qa role is the team's only user-perspective bug finder, and its rotation's universe is `QA_FLOWS` — the fixed menu `renderCoverageBlock` renders and the qa prompt's "exercise the flow at the top of that list" reads. A name outside the universe can never be suggested, never exercised, never recorded. The 2026-12-13 widening added the twelve README-named read-only commands, but five read-only commands docs/cli.md documents still sit outside the universe: `help` and `version` (pure text, needing no repo at all) and `brief`, `config` and `principles` (each reads one surface — the brief and its usage line, the effective config and `--diff`, PRINCIPLES.md). They are surfaces a first-time user meets, and the menu is the only place the rotation can suggest them.

**Approach.** Add the five names to `QA_FLOWS` in src/observer/qa-coverage.ts: `help` and `version` immediately after `logs` and before `doctor` — the only two in the menu that need no repo, so cheapest-first puts them at the read-only inspection block's head — and `brief`, `config`, `principles` immediately after `completion` and before `prompt`, the read-only block's tail, keeping the existing twelve read-only names' relative order. Update the array's doc comment to match. Change no logic: `coverageRows`, `renderCoverageBlock`, `recordFlow`, `readQaCoverage`, `newestExercise` and `qaCoverageStalled` keep their code, so the consumers — `tumwater role qa`'s ledger section, the status badge, the dashboard's team card and the doctor `qa coverage` row — change only in the rows they render. Update test/qa-coverage.test.ts's menu pin and its never-exercised render pin to the 25-name list. No doc edit: no living doc enumerates the menu. No docs/invariants.md edit: the invariants bind `recordFlow` and `qaCoverageStalled`/`newestExercise`, none of which changes. No qa-prompt edit: the prompt reads the coverage block, which renders from the menu.

**Files touched.** src/observer/qa-coverage.ts (`QA_FLOWS` and its doc comment) and test/qa-coverage.test.ts (the menu pin and the never-exercised render pin). No new module, no export change, no consumer edit.

**Acceptance criteria.**

- `QA_FLOWS` equals, in this order: init, status, logs, help, version, doctor, report, history, diff, reviews, backlog, questions, issues, salvage, role, guide, completion, brief, config, principles, prompt, reset-counters, gui, run, run (real) — the existing twenty names keep their relative order, `run (real)` stays last, and the five new names sit where the Approach places them.
- test/qa-coverage.test.ts passes offline with its menu pin updated to that list; on an empty ledger `renderCoverageBlock` renders `  help — never exercised` and `  version — never exercised` directly after the `logs` line, and `  brief — never exercised`, `  config — never exercised` and `  principles — never exercised` after the `completion` line and before the `prompt` line, in menu order.
- Each added name is a real dispatch token: `tumwater help`, `tumwater version`, `tumwater brief`, `tumwater config` and `tumwater principles` each reach a COMMAND_HANDLERS row in src/cli.ts, so a recorded `FLOW: help — passed` names a command the CLI answers.
- Consumers change only in the rows they render: a ledger whose recorded flows are unchanged reads and renders exactly as before (no migration), and the doctor `qa coverage` row and the status badge keep reading the ledger's newest exercise rather than the menu, so they keep their verdicts.
- test/prompt-roles.test.ts holds without edits: its qa-prompt pin checks the `FLOW: <name> — passed` template form, not menu membership, and names no flow the menu loses.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-14 (clean role): candidate for the plan role — a plugin-scoped unused-export check over
  paseo-plugin server/shared only (client files are consumed by the Paseo SDK through
  registrations, so extending test/exports.test.ts naively would false-positive there). The clean
  run of 2026-12-14 un-exported 39 plugin-internal exports (68eb823c6); the plugin package sits
  outside the existing check's src/test/scripts scope, which is how they accumulated.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
