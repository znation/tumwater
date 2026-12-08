# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Pin docs/backends.md's "Image input (claims, reroute)" section's shipped claims — the claude-always-true rule, the pi `models.json` `input`-list read with its saved `pi --list-models` fallback, the reroute borrow order, the role/status surfaces, the `models for each tier` and `image input` doctor rows and the submit gate's refusal/notice — to the code they cite, in a new test/docs-backends-image-input.test.ts, and correct the two claims this run measured as drifted (planned 2026-12-08 by the plan role; independent of the waiting how-it-works figures entry, which takes test/docs-how-it-works.test.ts, src/doctor/doctor-contention-checks.ts and docs/how-it-works.md; no waiting, pending or done entry pins this section — the four landed docs-backends pin tests cover the codex guards, the OpenCode section, the claude tool guards and the per-run-cap/stalled-tool paragraphs, and PLANS-DONE's image-input feature series (parts 1-5/5, done 2026-10-15/16) wrote the section without a pin test; drift 1: the doc says "the image-capability lookup reads `models.json` only", but `seamImageInput` falls back to `piListedImageInput` for a pair models.json does not define — PLANS-DONE "Pi built-in image capability, part 2/2" (done 2026-10-20) updated plans/image-input.md and the code comments, not this doc; drift 2: the doc still claims a blue/amber "images team alert", but no `key: "images"` alert exists (`grep -rn 'key: "images"' src/` prints nothing; src/ui/team-alert-tail.ts pushes only the stopped and orphans arms) — Subtract part 1d/6 (done 2026-10-28) moved the verdict to the doctor's `image input` row; anchors src/agent/image-input.ts `seamImageInput`, src/pi/pi-models.ts `piModelImageInput`, src/pi/pi-listed-models.ts `piListedImageInput`, src/agent/claude/claude-backend.ts `claudeBackend.imageInput`, src/config/config-fallbacks.ts `BORROW_ORDER`, src/doctor/doctor-check-names.ts `DOCTOR_CHECK_NAMES`, src/doctor/doctor-model-checks.ts `checkImageInput`, src/roles/role-render.ts `imageLine`, src/ui/status-payload.ts `imageInput`/`imageReroute` keys, src/inbox/inbox-submit.ts `imagePromptGuidance`; touches docs/backends.md, a new test/docs-backends-image-input.test.ts, and four stale comments naming the dead images alert — src/ui/status-payload.ts, src/ui/gui/gui-client-composer.ts, src/inbox/inbox-submit.ts and src/roles/role-render.ts)

**Goal.** The operator guide's only account of image capability and rerouting has drifted from
the code in two places this run measured, and no test reads the section: a retune of the
capability rule, the borrow order or the doctor rows cannot leave the doc describing a lookup
that reads one file or a team alert that no longer exists.

**Approach.**
- Correct the two drifted claims in docs/backends.md's "Image input (claims, reroute)" section:
  - the pi bullet: `seamImageInput` (src/agent/image-input.ts) answers a pi pair from
    `piModelImageInput` (src/pi/pi-models.ts — the def's `input` list, `"image"` present means
    capable, absent means text-only, a missing def is null) and falls back to `piListedImageInput`
    (src/pi/pi-listed-models.ts — the images column of the last saved `pi --list-models` output,
    which the doctor saves). Replace "A pair missing from `models.json` is *unknown*, not assumed
    capable (… the image-capability lookup reads `models.json` only)" with the two-source rule: a
    pair `models.json` does not define reads the saved listing; a pair in neither source is
    *unknown*, not assumed capable. Keep the `models for each tier` clause (still true:
    `DOCTOR_CHECK_NAMES` holds that name).
  - the surfaces sentence: no images team alert exists (`grep -rn 'key: "images"' src/` prints
    nothing; src/ui/team-alert-tail.ts pushes only the stopped and orphans arms — Subtract part
    1d/6 moved the verdict to the doctor). Replace "the images team alert is blue when every
    text-only role has a target ("reruns on …") or amber when some role has none" with the doctor's
    `image input` row: `checkImageInput` (src/doctor/doctor-model-checks.ts) warns when a text-only
    role has no reroute target — a run that reads an image fails and attachments to that role are
    refused — and is otherwise ok, naming the tier image prompts rerun on. Keep the role-page and
    `status --json` claims (verified live: `renderRoleMarkdown` prints `- Images: no — reruns on
    <target>` via `imageLine`, and `statusPayload` carries the `imageInput`/`imageReroute` keys);
    attribute the "reruns on …" quote to those surfaces and note the team verdict needs doctor.
- Fix the four stale comments that name the dead alert — comment-only edits: src/ui/status-payload.ts's
  role-row comment ("the GUI's images alert and composer notice read them"),
  src/ui/gui/gui-client-composer.ts's image-note comment ("the same facts the images alert and the
  submit gate use"), src/inbox/inbox-submit.ts's `imagePromptGuidance` doc ("so the gate cannot
  disagree with what `tumwater role` or the images alert claim") and src/roles/role-render.ts's
  `imageLine` doc ("so `tumwater role <id>` explains the team alert without running doctor") — name
  the live readers instead (the role drawer's images line in src/ui/gui/gui-client-drawer-config.ts,
  the composer notice, the submit gate, and the doctor's `image input` row, which shares
  `roleImageInfo`).
- New test/docs-backends-image-input.test.ts following test/docs-backends-guards.test.ts's pattern
  (read docs/backends.md, slice the "## Image input" section, assert the prose against imported
  code), one `test(...)` per claim:
  - the section cites `seamImageInput` and `src/agent/image-input.ts`, and the module exports it;
  - the claude claim: `claudeBackend.imageInput()` (src/agent/claude/claude-backend.ts) returns
    `true`;
  - the pi claim: `piModelImageInput` on a def with `"image"` in `input` → `true`, without →
    `false`, missing def → `null`;
  - the corrected fallback claim: `seamImageInput` answers from the listed column for a pair the
    provider map does not define, and returns `null` when the pair is in neither; the doc sentence
    names both `models.json` and `pi --list-models`;
  - the doctor rows: `DOCTOR_CHECK_NAMES` contains `"models for each tier"` and `"image input"`,
    and the corrected sentence names the `image input` row while the section no longer matches
    `/team alert/`;
  - the borrow order: `BORROW_ORDER.strong` (src/config/config-fallbacks.ts) excludes `"small"`,
    and small's order after itself is default then strong — the doc's "small → default → strong"
    and "a strong job never drops to small";
  - the role surface: `renderRoleMarkdown` for a text-only role with a reroute target prints
    `- Images: no — reruns on <target>` (fixture per test/role-view.test.ts's `rolePayload`
    pattern), matching the doc's quoted "reruns on …";
  - the submit gate: `imagePromptGuidance` (src/inbox/inbox-submit.ts) on a fixture root where the
    target role reads no images and no configured model can → a refusal naming the fix ("declare
    image input on a vision model in pi's models.json, or point a tier at one"); with a reroute
    target → a notice saying where the prompt runs.
- Each regex tolerates the section's line wraps; no other doc edit.

**Acceptance criteria.**
- test/docs-backends-image-input.test.ts passes on the corrected tree, and each case fails when the
  doc's sentence or the cited code changes by one (a renamed doctor row, a flipped claude hook, a
  `"small"` added to `BORROW_ORDER.strong`, or a removed `piListedImageInput` fallback trips the
  matching case).
- docs/backends.md changes only in the two disagreed claims; the rest of the section is
  byte-identical.
- `grep -rn "images alert\|explains the team alert" src/` prints nothing after the comment fixes.
- The project's check is green; no behavior change — docs, comments and a new test only, no src
  logic edited.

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
