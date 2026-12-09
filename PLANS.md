# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Pin docs/backends.md's "How the config points at it" section's shipped claims — the `provider/id[:thinking]` selector parse with its ambient-thinking rule, the `pi default` marker that shows only when `tumwater.json` resolves no model, the once-under-the-table shared-model status line, the tier borrow order, the first-usable-step rule with the failure breaker's demotion, the priced step object's per-step cap and the claude `--max-budget-usd` lowering, and the legacy `provider`/`fallbackModel` keys — to the code they cite, in a new test/docs-backends-config.test.ts (planned 2026-12-08 by the plan role; independent of the pending Image-input entry, which takes the section below this one, test/docs-backends-image-input.test.ts and four src comments — this entry touches docs/backends.md only in "How the config points at it" and adds one new test file, no src edits; no waiting, pending or done entry pins this section's prose — test/docs-budget-badge.test.ts pins only the section's budget-badge quote and usage-window fragments, test/docs-model-defaults.test.ts the claude/codex tier-default sentences in other sections, and test/docs-commands.test.ts nothing here — the section's claims verified present in code this run: `parseModelSelector` treats a trailing `:x` as a thinking level only when `x` is in THINKING_LEVELS and the ambient `thinking` config covers a suffix-less id (src/config/config-model-selector.ts), `BORROW_ORDER` is small→[small, default, strong], default→[default, strong, small], strong→[strong, default] (src/config/config-fallbacks.ts), the status row appends ", pi default" when `modelFromPi` (src/ui/status-render.ts `roleModelLabel`) and the role page prints `<agent> default` via `backendDefaultLabel` (src/agent/backend-traits.ts), `sharedRoleModel` emits a "model (every role): " line under the table (src/ui/status-render.ts), the usable predicate admits only a zero-cost pi/opencode pair or a subscription account that the running orchestrator's breaker has not demoted (src/status/status-budget.ts), claude runs push `--max-budget-usd` from `opts.maxBudgetUsd` (src/agent/claude/claude-args.ts `claudeArgs`), and `provider`/`fallbackModel` remain in the schema's key lists (src/config/config-schema.ts); excluded as not pinnable here: the budget-badge quote and usage-window fragments (docs-budget-badge.test.ts), and the "Notes for local fallbacks" bullets — `thinking_budget`/`thinkingTokenBudgetField` appear nowhere in src/ (grep), they describe pi's own models.json compat behavior, external to this repo; anchors src/config/config-model-selector.ts `parseModelSelector`/`formatModelSelector`/`THINKING_LEVELS`, src/config/config-fallbacks.ts `BORROW_ORDER`/`resolveTierFallbacks`, src/status/status-budget.ts, src/ui/status-render.ts `roleModelLabel`/`sharedRoleModel`, src/roles/role-render.ts `backendDefault`, src/agent/backend-traits.ts `backendDefaultLabel`, src/agent/claude/claude-args.ts `claudeArgs`, src/config/config-schema.ts, src/pi/pi-models.ts `teamModelsFree`; touches test/docs-backends-config.test.ts and docs/backends.md only where a claim disagrees)

**Goal.** The operator guide's account of how `tumwater.json` picks models — the selector format, the pi-default marker, the borrow order, the usable-step and priced-step rules, the legacy keys — is quoted nowhere in tests: a rename of a key, an edit to `BORROW_ORDER`, a loosened free-ness rule, or a dropped status line cannot leave the doc describing a resolution the code does not perform.

**Approach.** New test/docs-backends-config.test.ts, one `test(...)` per pinned claim below, each derived from the code's contract, following test/docs-backends-guards.test.ts's pattern (read docs/backends.md, slice the "## How the config points at it" section up to the next `##`, assert the prose against imported code). The slice stops at the next `##`, so the pinned prose excludes the budget-badge quote, the usage-window fragments and the "Notes for local fallbacks" bullets, which are pinned elsewhere or describe pi's external behavior and stay untouched. Where the doc and the code disagree, the doc changes to the code's rule and the test pins the corrected sentence; no other doc edit. No src behavior change.

**Pinned claims.**
  - the selector shape: `parseModelSelector("omlx/a:high")` returns `{ model: "omlx/a", thinking: "high" }` ("high" is in `THINKING_LEVELS`), a trailing `:x` outside `THINKING_LEVELS` is not read as a level, and a suffix-less selector with an ambient `thinking` picks that level up — the doc's "one `provider/id[:thinking]` model id; `thinking` sets the level for any model id without a `:level` suffix"; `formatModelSelector` round-trips both forms; the doc's example JSON keys (`model`, `fallback` string and tier-map forms) all parse through the schema's exported key lists.
  - the `pi default` marker: a pi role whose model resolves from pi's own saved default renders its row marked "pi default" on both the status surface (`roleModelLabel`'s `", pi default"` for `modelFromPi`) and the role page (`backendDefaultLabel("pi")` prints "pi default"; "claude default" for a claude-backend role, matching the Claude section's own sentence), and the marker is absent when `tumwater.json` names a model — the doc's "marked `pi default` … only appears when `tumwater.json` resolves no model at all".
  - the shared-model line: when every role runs the same model, the status render appends a "model (every role): <model>" line under the table (`sharedRoleModel` + the `lines.push` in the render function that calls it) — the doc's "`tumwater status` names it once under the table"; per-role rows carry no model suffix while the shared line shows.
  - the borrow order: `BORROW_ORDER.small` is `["small", "default", "strong"]`, `.default` `["default", "strong", "small"]`, `.strong` `["strong", "default"]`, and no entry of `.strong` is `"small"` — the doc's "small → default → strong; default → strong → small; strong → default and never small".
  - the usable-step rule: the predicate that picks a tier's fallback pair admits a zero-cost pi/opencode pair or a subscription-billed account only while the running orchestrator's breaker has not demoted the pair, and refuses a priced pair and a demoted one — the doc's "the first one that is free and that the failure breaker has not demoted" and "Only a pair that is free on its own backend is accepted as a fallback … refused and the team pauses instead".
  - the priced step cap: a fallback step may be an object `{ "model": …, "maxDailyCostUsd": N }` (the schema's `FallbackStep` type accepts both forms), and a claude run's argv carries `--max-budget-usd` with the resolved budget (`claudeArgs` pushes the flag from `opts.maxBudgetUsd`) — the doc's step-object example and "For an API-billed Claude step, a run's `--max-budget-usd` is also lowered to what is left of the step's cap"; the implementer anchors the lowering computation where `maxBudgetUsd` is resolved for a step (grep `maxBudgetUsd` in src/runner/ and src/agent/) and pins the doc sentence to it.
  - the legacy keys: `provider` and `fallbackModel` still appear in the schema's key lists (src/config/config-schema.ts's exported known/legacy key arrays), so the doc's "The legacy `provider` key and `fallbackModel` object still parse for existing configs" holds; the doc keeps its note that tumwater writes the id forms.

**Acceptance criteria.**
- test/docs-backends-config.test.ts passes on the tree, and each case fails when the doc's sentence or the cited code changes by one: a `BORROW_ORDER.strong` entry gaining `"small"`, `roleModelLabel` dropping the `", pi default"` suffix, the usable predicate admitting a priced pair, `--max-budget-usd` leaving `claudeArgs`, or `fallbackModel` leaving the schema's key lists each trips the matching case.
- docs/backends.md changes only in claims the cases measure as drifted; the budget-badge quote, the usage-window fragments and both "Notes for local fallbacks" bullets are byte-identical.
- The project's check is green; no src logic edited — one new test file and doc corrections only.

### Pin docs/how-it-works.md's "Scheduling" section's prose claims — the `worktreeSlots` default `maxConcurrent + 1`, the `instances(feature) + 1` plan target (4 at the default), the 1–8 instance range and default 3, the twice-as-many runners, the `feature #2` / `feature-1` display and pause keys, the 24 h claim-idle release, the `no free entry` settle and the `woke (leftover)` wake text — to the code they cite, in a new test/docs-how-it-works-scheduling.test.ts (planned 2026-12-08 by the plan role; independent of the waiting image-input and config-points entries, which take docs/backends.md and their own new test files; no waiting, pending or done entry pins this section's prose — test/docs-how-it-works.test.ts pins only its quoted numeric constants, and the wait-event thresholds and 10-minute warn totals it already pins are not re-pinned here; anchors src/config/config.ts `slotCount`/`defaultConfig`, src/scheduling/claims.ts `planBacklogTarget`/`CLAIM_IDLE_MAX_MS`, src/roles/runner-ids.ts `DEFAULT_INSTANCES`/`runnerIds`/`instancePauseKey`, src/roles/role-labels.ts `roleLabel`, src/config/config-validation-roles.ts `INSTANCE_COUNT`, src/events/event-format-run.ts `runEventMessage`, src/scheduling/scheduling.ts's `"leftover"` wake reason, src/doctor/doctor-check-names.ts `DOCTOR_CHECK_NAMES`, and the `"no free entry"` literal in src/scheduling/admit.ts; touches a new test/docs-how-it-works-scheduling.test.ts and docs/how-it-works.md only where a case measures a claim as drifted)

**Goal.** The operator guide's Scheduling section states how instances, workspaces and the plan
backlog target behave, and nothing reads its prose: a retune of the instance range, the plan
target formula, the runner-id shape or the pause-key rule cannot leave the doc describing a
schedule the scheduler no longer builds.

**Approach.** New test/docs-how-it-works-scheduling.test.ts, one `test(...)` per pinned claim,
following test/docs-how-it-works.test.ts's pattern (read docs/how-it-works.md, extract the quoted
claim with a named regex so a moved sentence fails pointing at itself, and compare against the
imported code's answer — never by recomputing the expected value from the code under test). Where
the doc and the code disagree, the doc changes to the code's rule and the test pins the corrected
sentence. No src behavior change; no re-pin of the numeric constants test/docs-how-it-works.test.ts
already holds (the 30 s wait-event thresholds, the 10-minute warn totals, `maxConcurrentChecks`,
`maintenanceFloorCount`).

**Pinned claims.**
  - the pool default: the doc's "default `maxConcurrent` + 1" for `worktreeSlots` equals
    `slotCount(defaultConfig())` minus `defaultConfig().maxConcurrent`, and an explicit
    `worktreeSlots` wins over the formula (`slotCount({ maxConcurrent: 6, worktreeSlots: 4 })`
    is 4).
  - the plan target: `planBacklogTarget(defaultConfig())` is 4 — the doc's "`instances(feature) + 1`
    eligible plans ahead (4 at the default)" — and with `roles.feature.instances` set to 1 it is 2.
  - the instance range and default: `DEFAULT_INSTANCES` is 3 (the doc's "default 3"), and a config
    loading `roles.feature.instances: 0` or `: 9` is refused while `: 1` and `: 8` load (the
    doc's "1–8").
  - twice the runners: with the default config, `runnerIds` holds `feature` and `feature-2` …
    `feature-6` (six ids for three instances), and with `instances: 1` only the bare `feature` —
    the doc's "above 1 tumwater keeps up to twice as many runners".
  - the display and pause keys: `roleLabel("feature-2")` is "feature #2" (the doc's "shown as
    `feature #2`") and `instancePauseKey(defaultConfig(), "feature")` is "feature-1" while
    `instances: 1` keeps the bare id (the doc's "instance 1's pause shows as `feature-1`").
  - the claim-idle release: `CLAIM_IDLE_MAX_MS` is 24 h (the doc's "sits idle past 24 h" and
    "has sat idle past `CLAIM_IDLE_MAX_MS`").
  - the wake and settle texts: `runEventMessage` on a wake event whose reason is "leftover"
    renders "woke (leftover)" (the doc's "wakes as `woke (leftover)`"), and the `"no free entry"`
    settle literal the doc quotes is present in src/scheduling/admit.ts (source-scan assertion,
    since the settle string is inline there).
  - the doctor row names: `DOCTOR_CHECK_NAMES` holds "workspaces" and "parallel instances"
    (the doc's quoted row names), and the "workspaces" row's stale-pin clause is one day
    (`PIN_STALE_MS` in src/doctor/doctor-contention-checks.ts equals `DAY_MS`; export the constant
    if the test needs it).

**Acceptance criteria.**
- test/docs-how-it-works-scheduling.test.ts passes on the tree, and each case fails when the doc's
  sentence or the cited code changes by one: `DEFAULT_INSTANCES` moving to 4, `slotCount` dropping
  the `+ 1`, `RUNNERS_PER_INSTANCE` moving, `instancePauseKey` returning the bare id at the
  default, `CLAIM_IDLE_MAX_MS` moving off a day, or `runEventMessage` changing its wake format
  each trips the matching case; a moved or reworded doc sentence trips its case's regex assertion.
- docs/how-it-works.md changes only in claims the cases measure as drifted; the merge-pipeline,
  spend and interruptions sections are byte-identical.
- The project's check is green; no src logic edited — one new test file (plus at most one
  `export` keyword on `PIN_STALE_MS`) and doc corrections only.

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
