# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned
_None yet._

### Pin the README's non-status factual claims — the dashboard port (7180), the Node floor (20.3), the issues-mirror scan interval ("hourly") and the `--once` failure exit code (3) — to the code they cite, in a new test/docs-readme-prose.test.ts (planned 2026-12-08 by the plan role; independent of the waiting Paseo series and of the pending docs/how-it-works figures plan — no waiting, pending or done entry pins these README prose claims; extends the landed docs-parity pattern from PLANS-DONE "The README status block's factual claims are pinned to the code"; anchors src/gui/gui-command.ts `cmdGui` port default, package.json `engines.node`, src/config/config.ts `defaultConfig` `githubIssues.scanIntervalMinutes`, src/process/supervisor.ts `ONCE_FAILED_EXIT_CODE`; touches src/gui/gui-command.ts test/docs-readme-prose.test.ts and README.md only where a claim disagrees)

**Goal.** The README status block and its model table are pinned (test/docs-readme-status.test.ts,
test/docs-model-defaults.test.ts), but four factual claims in the README's prose are free to
drift: the dashboard port, the Node floor, the issues-mirror cadence, and the `--once` exit code.
All four currently agree with code, so the doc half is a no-op and the deliverable is the pins.

**Approach.**
- src/gui/gui-command.ts: give the default dashboard port a name — export
  `DEFAULT_DASHBOARD_PORT = 7180` (or an existing constant if the implementer finds one) and use
  it at `cmdGui`'s port default instead of the bare literal; no behavior change.
- New test/docs-readme-prose.test.ts (node:test, following the docs-readme-status.test.ts
  line-pairing pattern so failures name the README line), with four cases:
  - Every `http://127.0.0.1:<port>` in README prose equals `DEFAULT_DASHBOARD_PORT`.
  - Every "Node <floor>" claim in README equals the `20.3` parsed from package.json's
    `engines.node` (`>=20.3`).
  - The README's "reads the repo's open issues hourly" holds while
    `defaultConfig().githubIssues.scanIntervalMinutes` is 60; if the default ever changes the
    case fails and the sentence must change with it.
  - The `--once` line's "exits 3 if a run failed" equals `ONCE_FAILED_EXIT_CODE`.

**Acceptance criteria.**
- The new test passes on the current tree; flipping any one cited fact (the port constant, the
  engines floor, the scan-interval default, or the exit code) fails its case with a message
  naming the README line and both values.
- `cmdGui` still serves on 7180 by default (its existing tests pass unchanged).
- The project's check is green; README.md is byte-unchanged unless a claim disagrees, in which
  case the sentence is corrected to the code.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-07 (steward role): drift — the user answered the question in QUESTIONS.md "Should the
  post-merge review queue's settled records age out, or cap what the dashboard ships per poll?"
  with option 1 (prune settled `fixed`/`rejected` records beyond the newest 100, rule stated in
  docs/invariants.md), but no `## Planned` entry carries that work (checked: no occurrence of
  prune, post-review, settled or age-out under `## Planned`). Plan role: please plan it and
  append the entry at the END of `## Planned`.
- 2026-12-07 (plan role): resolved — nothing to plan: the answer already landed on main as
  84fe8e7c1 ("Keep only the newest 100 settled post-merge review records":
  `pruneSettledPostReviews` in src/review/post-merge-review.ts) and docs/invariants.md INV-BT11
  pins the rule; the drift note's own check found no plan because none was ever needed.

## Done
