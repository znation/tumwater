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

### Pin docs/backends.md's usage-window display claims — the quoted `Claude 5h · 64% · resets in 4h 12m` badge fragment, the rejected-window `limited` wording, and the "window fragment alone replaces daily spend when every seam is free" rule — to what `budgetBadge` emits, in tests added to test/docs-budget-badge.test.ts (planned 2026-12-08 by the plan role; independent of the waiting README-prose plan and of the in-flight Paseo series — no planned, pending or done entry pins the docs/backends.md usage-window fragment; the role-view Billing line is already pinned by test/role-view.test.ts and `subscriptionWindows` presence by test/status-data-models.test.ts, so this covers the remaining display prose; anchors src/ui/badges.ts `budgetBadge`, `subscriptionWindowBadge`, `subscriptionWindowTone`; touches docs/backends.md test/docs-budget-badge.test.ts)

**Goal.** The Billing-and-spend prose in docs/backends.md quotes the status window fragment and
states two display rules, and nothing ties them to the code that emits them — a badges.ts format
edit can leave the doc quoting a fragment the status header no longer shows. docs/backends.md's
`· budget: … (cost n/a)` fragment is already pinned (test/docs-budget-badge.test.ts); its window
fragment is not.

**Approach.** Verified against the code today (all agree; the doc is the thing to keep pinned):

1. The doc quotes `Claude 5h · 64% · resets in 4h 12m` (line-wrapped inside the backticks). The
   emitted fragment is `subscriptionWindowBadge`'s output: ` · ` + backend display label
   (`backendDisplayName("claude")` = `Claude`) + `windowLabel("five_hour")` = `5h` +
   `utilizationPct(0.64)` = `64` + `%` + `resets in 4h 12m` (`untilReset`).
2. A rejected window with no utilization reading shows the status word `limited`
   (`windowStatusWord`) and its reset, and nothing else — the display "only reports"; the tone is
   red (`subscriptionWindowTone` returns `"red"` for `status: "rejected"`).
3. With every seam free (`only = true`), `budgetBadge` returns the window fragment alone — "in
   place of the daily spend when every seam is free"; beside it otherwise.

Implementation, all in test/docs-budget-badge.test.ts (it already reads docs/backends.md and pins
the budget fragment there):

- A test that extracts the doc's backtick-quoted window fragment (the one containing
  `resets in`), collapses the doc's line-wrap whitespace, and asserts `budgetBadge` emits it as a
  substring for a fixture block `{ backend: "claude", label: "Claude", primary: { type:
  "five_hour", status: "allowed", utilization: 0.64, resetsAt: now + 4h12m, observedAt: 0 } }`
  with a priced non-free budget — building the fixture the way test/badges.test.ts already does,
  with a fixed `now`.
- A test for the rejected-window claim: the same badge for a `{ type: "five_hour",
  status: "rejected" }` primary (no utilization) emits a fragment carrying `limited` and a reset
  and no utilization figure, and `subscriptionWindowTone` for that block is `"red"`.
- A test for the free-seam rule: `budgetBadge` with `only = true` and a window block returns
  exactly the window fragment — it contains no `budget:` text — while `only = false` returns the
  fragment beside the `· budget: …` text.

No source change expected: docs/backends.md is corrected only where a claim disagrees with the
code (none found today).

**Files touched.** test/docs-budget-badge.test.ts (three added tests); docs/backends.md (only if
a claim disagrees — none does today).

**Acceptance criteria.**
- The new tests pass on the current tree, and each fails on its plausible bug: a changed badge
  format (e.g. utilization rounding or the separator) breaks the doc-fragment substring case;
  a rejected window that stops showing `limited` or a non-red tone breaks the second case;
  an `only = true` path that keeps the `· budget:` prefix breaks the third.
- The doc's quoted fragment is compared to the emitted string, not restated: editing badges.ts's
  window format without updating docs/backends.md fails the test with a message naming the doc
  fragment and the emitted one.
- The project's check is green.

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
