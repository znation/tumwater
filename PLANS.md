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

### Pin docs/backends.md's per-run-cap and stalled-tool-call claims — the `--max-budget-usd` cap's config keys, the "twice `toolCallStallSeconds`, at least 10 minutes" buffered threshold, and the claude-always-buffered rule — to the code they cite, in a new test/docs-backends-guards.test.ts (planned 2026-12-08 by the plan role; independent of the waiting README-prose entry and of the pending docs/backends budget-badge plan, which pins other backends.md claims; no waiting, pending or done entry pins these two paragraphs; anchors src/pi/command-shape.ts `stallThresholdMs`, src/config/config.ts `defaultConfig` `toolCallStallSeconds`, src/config/config-schema.ts `TOP_LEVEL_KEYS`, src/agent/claude/claude-args.ts `claudeArgs`; touches test/docs-backends-guards.test.ts and docs/backends.md only where a claim disagrees)

**Goal.** docs/backends.md's "**Per-run cap.**" and "**Stalled tool calls.**" paragraphs state
facts the code owns — the cap's config keys, its `--max-budget-usd` flag, the buffered stall
threshold "at least 10 minutes, twice `toolCallStallSeconds`", and claude's every-call-buffered
rule — and nothing pins the prose. The behavior is already tested (test/runner-pi-claude.test.ts
pins the team/role/step cap and the subscription and director exemptions; test/run-resume.test.ts
pins the "budget-capped" resume cause; test/command-shape.test.ts pins the threshold formulas),
but a rename or a default change leaves the doc quoting a dead fact. All claims agree with the
code today, so the doc half is a no-op and the deliverable is the pins.

**Approach.** New test/docs-backends-guards.test.ts (node:test; follow test/docs-model-defaults.test.ts's
read-and-locate pattern, anchoring each paragraph on its bold lead "**Per-run cap.**" and
"**Stalled tool calls.**" in docs/backends.md). Two cases:
- Per-run cap: every bare backticked identifier in the paragraph (`maxDailyCostUsd`,
  `maxDailyCostUsdPerRole`) is a member of `TOP_LEVEL_KEYS` from src/config/config-schema.ts —
  a config-key rename fails the case; and the paragraph's quoted flag `--max-budget-usd` is
  present in `claudeArgs({ ... minimal opts, maxBudgetUsd: 1 }).args` from
  src/agent/claude/claude-args.ts — a flag rename fails the case.
- Stalled tool calls: the paragraph's numbers hold against the code — with
  `defaultConfig().toolCallStallSeconds` (300) from src/config/config.ts, `stallThresholdMs`
  from src/pi/command-shape.ts answers 600_000 for a claude open call at that default (twice the
  default = 600_000, tying the 10-minute floor), and a claude call with a live (non-buffered)
  command shape is still judged by the buffered threshold (claude never streams content), so the
  "every open claude tool call" sentence stays true. If the default or the formula changes, the
  case fails and the sentence must change with it.

**Files touched.** test/docs-backends-guards.test.ts (new; the only file unless a claim
disagrees), docs/backends.md (the two paragraphs, only where a claim disagrees).

**Acceptance criteria.**
- The new test passes on the current tree: both paragraphs' quoted keys, flag, and threshold
  numbers equal what `TOP_LEVEL_KEYS`, `claudeArgs` and `stallThresholdMs` answer today.
- Flipping any one cited fact fails its case with a message naming the paragraph and both
  values: renaming `maxDailyCostUsdPerRole` in `TOP_LEVEL_KEYS` and its config field, changing
  the flag string in claude-args.ts, or changing the `toolCallStallSeconds` default away from 300
  (which breaks "twice ... = at least 10 minutes").
- No source change unless a claim disagrees; the project's check is green.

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
