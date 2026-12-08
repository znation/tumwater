# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned
_None yet._

### Pin docs/backends.md's "The tool guards." paragraph — the two PreToolUse hook groups on claude's `--settings` (an `Edit|Write` write-guard group and a `Bash` kill-guard group), the three cited rule-home paths, and the shared pi/claude kill-guard rule — to the code they cite, in a new test/docs-backends-tool-guards.test.ts (planned 2026-12-08 by the plan role; independent of the waiting README-prose and backends-guards entries, which pin other docs' prose; no waiting, pending or done entry pins this paragraph — test/write-guard.test.ts and test/claude-args.test.ts pin the hook behavior but not the doc's wording or cited paths; anchors src/agent/claude/claude-write-guard.ts `writeGuardSettings`, src/agent/write-guard.ts, src/agent/kill-guard.ts, src/pi-extension/kill-guard.ts; touches test/docs-backends-tool-guards.test.ts and docs/backends.md only where a claim disagrees)

**Goal.** docs/backends.md's claude section "The tool guards." paragraph makes five factual claims
that no test guards: the settings carry **two** PreToolUse hook groups; the write guard's group
matches `Edit|Write`; the kill guard's group matches `Bash`; the rules live at the three cited
paths (`src/agent/write-guard.ts`, `src/agent/kill-guard.ts`, `src/pi-extension/kill-guard.ts`);
and pi's kill-guard extension carries the same rule as claude's. All five currently agree with
code, so the doc half is a no-op and the deliverable is the pins.

**Approach.** New test/docs-backends-tool-guards.test.ts (node:test, following the
test/docs-budget-badge.test.ts pattern of reading the doc and comparing against code):
- Read the "**The tool guards.**" paragraph of docs/backends.md (from its bold lead to the blank
  line after).
- Case 1 — two groups: `writeGuardSettings(<scratch cwd>)` parses as JSON whose `hooks.PreToolUse`
  has exactly two entries, matchers `"Edit|Write"` (write guard) and `"Bash"` (kill guard), in
  that order; the paragraph names both matchers.
- Case 2 — cited paths exist: every backticked `src/…` path in the paragraph resolves to a file
  on disk relative to the repo root.
- Case 3 — shared rule: src/pi-extension/kill-guard.ts imports `patternKillRefusal` /
  `PATTERN_KILL_REFUSAL` from `../agent/kill-guard.js`, pinning the paragraph's "the same net
  pi's kill-guard extension carries" claim.
- Fail-open is NOT re-pinned here: test/write-guard.test.ts's `runHook(settings, "not json")`
  case already covers "a broken hook lets the call through".

**Acceptance criteria.**
- The new test passes on the current tree; removing one PreToolUse group from
  `writeGuardSettings`, renaming a matcher, moving any cited rule file, or dropping the pi
  extension's import of `src/agent/kill-guard.ts` fails its case with a message naming the
  claim and both sides.
- No source behavior changes: the settings JSON a claude run receives is byte-identical
  (test/claude-args.test.ts passes unchanged).
- The project's check is green; docs/backends.md is byte-unchanged unless a claim disagrees.

### Pin docs/backends.md's codex "The write guard." and "The kill guard." paragraphs — the `apply_patch` PreToolUse hook passed with `-c`, the session-flag trust layer keyed by Codex-self-reported hashes and cached in `codex-hook-trust.json`, the single `hooks.PreToolUse` `-c` value (last-wins), the shared `src/agent/kill-guard.ts` rule, and the "a lookup that fails for either definition leaves the run carrying neither" rule — to the code they cite, in a new test/docs-backends-codex-guards.test.ts (planned 2026-12-08 by the plan role; independent of the waiting backends-guards entry and of the pending claude tool-guards entry, which pins the claude paragraph; no waiting, pending or done entry pins this paragraph — PLANS-DONE "Pattern-kill guard beyond pi, part 2/2" wrote it but no docs-parity test covers it; anchors src/agent/codex/codex-write-guard.ts `codexHookArg`/`HOOK_MATCHER`, src/agent/codex/codex-kill-guard.ts, src/agent/codex/codex-hook-trust.ts, src/agent/codex/codex-backend.ts, src/agent/kill-guard.ts `patternKillRefusal`/`PATTERN_KILL_REFUSAL`, src/paths.ts `codexHookTrustCachePath`; touches test/docs-backends-codex-guards.test.ts and docs/backends.md only where a claim disagrees)

**Goal.** docs/backends.md's codex section carries two paragraphs — "**The write guard.**" and
"**The kill guard.**" — stating facts the code owns: an `apply_patch` PreToolUse hook passed with
`-c`, trust keyed by a hash of the definition that Codex itself reports and cached in
`codex-hook-trust.json`, both definitions riding ONE `hooks.PreToolUse` `-c` value because Codex
is last-wins on the same key, the pattern-kill rule shared in `src/agent/kill-guard.ts`, and a
batch `hooks/list` trust lookup where a failure for either definition leaves the run carrying
neither. Nothing pins this prose: test/codex-write-guard.test.ts, test/codex-kill-guard.test.ts
and test/codex-hook-trust.test.ts pin the behavior, not the doc's claims.

**Approach.** A new test file scans docs/backends.md's codex section (the "## Codex"
section's two paragraphs) and asserts, from the doc text and the code it names:
- the paragraph's cited rule file `src/agent/kill-guard.ts` exists and exports
  `patternKillRefusal` and `PATTERN_KILL_REFUSAL`, and both codex hook modules
  (codex-kill-guard-hook.ts, codex-write-guard-hook.ts) reach the shared rule through it;
- the write guard's matcher is `^apply_patch$` (codex-write-guard.ts `HOOK_MATCHER`)
  and its kill-guard sibling is registered on `Bash`;
- the single-value claim: codex-write-guard.ts's hook-arg builder emits one
  `hooks.PreToolUse=[…]` value listing both definitions (assert the built string contains one
  `hooks.PreToolUse=` key with two matcher groups);
- the trust-cache path claim: the doc's `codex-hook-trust.json` matches
  src/paths.ts's cache-path builder's file name;
- the failure rule: a codex-backend failure-path case (or the existing
  codex-hook-trust.test.ts lookup behavior) shows a failed lookup for either definition leaves
  the run carrying neither guard — pin the doc sentence to that behavior's test name so the
  prose cannot drift from it.
Mirror the shape of the landed docs-parity tests (test/docs-budget-badge.test.ts reads the doc
and compares to code constants). Where a doc sentence disagrees with code, fix the sentence in
the same run.

**Files touched.** test/docs-backends-codex-guards.test.ts (new); docs/backends.md only where a
claim disagrees.

**Acceptance criteria.**
- The new test passes on the current tree; deleting either guard module, renaming
  `HOOK_MATCHER`, splitting the two definitions into two `-c` values, moving
  `patternKillRefusal`, or renaming the trust-cache file fails its case with a message naming
  the claim and both sides.
- No source behavior changes: codex argv is unchanged (test/codex-args.test.ts passes
  unchanged).
- The project's check is green; docs/backends.md is byte-unchanged unless a claim disagrees.

### Pin docs/feature-custom-roles.md's custom-role schema claims — the `name` regex (`^[a-z0-9][a-z0-9_-]{0,31}$`), the `task` 4096-character cap, the two-key-only rule (`CUSTOM_ROLE_KEYS`), and the built-in-collision and uniqueness rules — to the code constants they cite, in a new test/docs-custom-roles.test.ts (planned 2026-12-08 by the plan role; independent of the waiting backends.md guard plans, which pin other docs' prose; no waiting, pending or done entry pins this doc's schema claims — test/config-validation-roles.test.ts pins the validation behavior but not the doc's wording or cited constants; anchors src/config/config-schema.ts `CUSTOM_NAME_RE`, `CUSTOM_TASK_MAX_CHARS`, `CUSTOM_ROLE_KEYS`; touches test/docs-custom-roles.test.ts and docs/feature-custom-roles.md only where a claim disagrees)

**Goal.** docs/feature-custom-roles.md's "Definition" section states four factual claims about
the custom-role schema that no doc-parity test guards: the `name` regex (`^[a-z0-9][a-z0-9_-]{0,31}$`),
the `task` 4096-character cap, the two-key-only rule (only `name` and `task` are allowed on a
`customRoles` entry), and the uniqueness-and-collision rules (a name must not collide with a
built-in role id and must be unique within the list). All four currently agree with code
(`CUSTOM_NAME_RE`, `CUSTOM_TASK_MAX_CHARS`, `CUSTOM_ROLE_KEYS` in src/config/config-schema.ts;
the collision and uniqueness checks in src/config/config-validation-roles.ts), so the doc half
is a no-op and the deliverable is the pins.

**Approach.** New test/docs-custom-roles.test.ts (node:test; follow the
read-and-compare pattern of test/docs-per-role-spending.test.ts):
- Read docs/feature-custom-roles.md.
- Case 1 — name regex: the doc's backticked regex for `name` equals `CUSTOM_NAME_RE.source`
  from src/config/config-schema.ts; a regex change fails the case.
- Case 2 — task cap: the doc's quoted "4096 characters" for `task` equals
  `CUSTOM_TASK_MAX_CHARS` from src/config/config-schema.ts; a cap change fails the case.
- Case 3 — allowed keys: the doc's claim that the schema accepts exactly `name` and `task`
  matches `CUSTOM_ROLE_KEYS` from src/config/config-schema.ts (sorted comparison);
  adding or removing an allowed key fails the case.
- Case 4 — collision and uniqueness: the doc states that a custom-role name must not collide
  with a built-in role id and must be unique within the list; the test verifies that
  `validateCustomRoles` in src/config/config-validation-roles.ts is the function that
  enforces both rules (by checking the function exists and is exported or called from the
  validation chain — a structural pin, not a behavioral one, since the behavior is already
  tested in test/config-validation-roles.test.ts).

**Files touched.** test/docs-custom-roles.test.ts (new; the only file unless a claim
disagrees), docs/feature-custom-roles.md (the "Definition" section, only where a claim
disagrees).

**Acceptance criteria.**
- The new test passes on the current tree: all four claims in the doc match the code
  constants and validation function today.
- Changing `CUSTOM_NAME_RE`, `CUSTOM_TASK_MAX_CHARS`, or `CUSTOM_ROLE_KEYS` in
  config-schema.ts fails the corresponding case with a message naming the doc claim and
  both values.
- No source behavior changes: the validation logic is unchanged; the project's check is green.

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
