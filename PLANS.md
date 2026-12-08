# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned
_None yet._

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

### Pin docs/backends.md's OpenCode section's shipped claims — the six permission denials with `read` never denied, every operator MCP server disabled (never added), the `2.0.32` version floor with the `brew install opencode` doctor hint, the shared session database at `.tumwater/opencode/opencode.db`, the spill dir under `~/.local/share/opencode/shell/<root commit>/`, and the free-tier refusal classified as a provider failure that moves the job to its fallback — to the code they cite, in a new test/docs-backends-opencode.test.ts (planned 2026-12-08 by the plan role; independent of the waiting codex-guards and custom-roles entries, which pin the backends.md codex section and docs/feature-custom-roles.md — no waiting, pending or done entry pins the OpenCode section's prose: test/docs-model-defaults.test.ts explicitly skips the opencode section and test/docs-commands.test.ts pins only the `binEnv` variables; anchors src/agent/opencode/opencode-config.ts `opencodeConfigContent` (its `permissions` denials and `mcp.servers` disabled entries), src/agent/opencode/opencode-backend.ts `OPENCODE_MIN_VERSION`/`opencodeSpillDir`/`classifyOpencodeExit`, src/paths.ts `opencodeDbPath`, src/doctor/doctor-model-checks.ts `minVersionOutcome` + src/doctor/doctor-checks.ts's opencode row hint; touches test/docs-backends-opencode.test.ts and docs/backends.md only where a claim disagrees)

**Goal.** docs/backends.md's "## OpenCode (`backend: "opencode"`)" section states shipped
facts no doc-parity test guards: the injected config denies `execute`, `subagent`,
`webfetch`, `websearch`, `question` and `skill` and never denies `read`; every operator MCP
server is disabled (tumwater adds none of its own); the team targets OpenCode **2.0.32 or
later** and `tumwater doctor` fails an older binary naming `brew install opencode`; all
sessions share one database per team root at `.tumwater/opencode/opencode.db`; spill files
land under `~/.local/share/opencode/shell/<root commit>/`; and a free-tier refusal
(`FreeTierError`) is treated as a provider failure that moves the job to its tier's
`fallback`, never a config error. Verified against the code this run: the doc's denials
match `DENIED_PERMISSIONS` in opencode-config.ts; `OPENCODE_MIN_VERSION` is `"2.0.32"`;
the doctor row's hint is `"run \`brew install opencode\`"`; `opencodeDbPath` joins
`tumwaterDir(root)` with `opencode/opencode.db`; `opencodeSpillDir` joins the homedir with
`.local/share/opencode/shell/<root commit>`; `classifyOpencodeExit` returns
`transientBackend` on `/FreeTierError/i` and `configError` only on `Model unavailable|Variant
unavailable`. The doc half is a no-op; the deliverable is the pins.

**Approach.** New test/docs-backends-opencode.test.ts (node:test; follow the
read-and-compare pattern of test/docs-backends-tool-guards.test.ts, including its
`paragraph(lead)` helper for pulling a doc paragraph by its bold lead). Cases:
- Read docs/backends.md; extract the section from its `## OpenCode` heading to the next
  `## ` heading.
- Denials: the section's sentence naming the denied tools lists exactly the actions in the
  `permissions` array of `JSON.parse(opencodeConfigContent(...))` (imported from
  src/agent/opencode/opencode-config.ts, called with a fixture `cwd` from
  test/fixtures/repo-fixtures.ts `tmpdir`, empty `operatorMcpNames`), and the section states
  `read` is never denied while the parsed config contains no `read` denial. A renamed or
  added denial fails the case.
- MCP: for a fixture with `operatorMcpNames: ["funes", "tumwater"]`, every parsed
  `mcp.servers` entry is `{ disabled: true }` and no entry is an addition — pinning the
  "disables every operator MCP server" and "adds no MCP server for notes" claims.
- Version floor: the section's quoted `2.0.32` equals `OPENCODE_MIN_VERSION` from
  src/agent/opencode/opencode-backend.ts; and the doctor row's upgrade hint is `brew install
  opencode` (assert the hint string the section quotes appears in the opencode row's
  `minVersionOutcome` call site's arguments — or, if simpler, that `OPENCODE_MIN_VERSION`
  plus the doctor's hint constant match the doc's sentence; the failing case is a floor or
  hint change).
- Database path: the section's `.tumwater/opencode/opencode.db` equals the tail of
  `opencodeDbPath(<fixture root>)` from src/paths.ts; moving the database fails the case.
- Spill dir: the section's `~/.local/share/opencode/shell/<root commit>/` shape matches
  `opencodeSpillDir`'s construction — assert against a fixture git repo created with
  test/fixtures/repo-fixtures.ts `gitRunner` that the returned path ends with
  `.local/share/opencode/shell/<root commit>`; an empty-string return (no root commit) is
  acceptable for a non-git fixture and the case must use a real repo.
- Free-tier rule: the section's claim that a free-tier refusal moves the job to its
  fallback is pinned structurally to `classifyOpencodeExit`'s behavior: import it through
  `opencodeBackend.classifyExit` and assert a nonzero exit whose stderr contains
  `FreeTierError` classifies as a backend failure (transient) and not a config error, and
  that a `Model unavailable` stderr classifies as the config error — mirroring what
  test/opencode-run.test.ts already tests behaviorally, so the doc sentence cannot drift
  from it.
Where a doc sentence disagrees with code, fix the sentence in the same run.

**Files touched.** test/docs-backends-opencode.test.ts (new); docs/backends.md only where
a claim disagrees.

**Acceptance criteria.**
- The new test passes on the current tree; renaming a denial action, changing
  `OPENCODE_MIN_VERSION`, moving `opencodeDbPath` or `opencodeSpillDir`, flipping the
  `FreeTierError` classification, or rewording the doctor's `brew install opencode` hint
  fails its case with a message naming the doc claim and both sides.
- No source behavior changes: src/ is untouched unless `DENIED_PERMISSIONS` must be
  exported for the test (preferred alternative: parse `opencodeConfigContent`'s output, as
  the approach above does, keeping src/ byte-unchanged).
- The project's check is green; docs/backends.md is byte-unchanged unless a claim disagrees.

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
