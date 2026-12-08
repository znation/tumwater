# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Pin docs/glossary.md's Status-words table's quoted display fragments — the words the dashboard, status table and event feed actually print — to the code that emits them, in a new test/docs-glossary-status-words.test.ts, and correct the three quotes this run found disagreeing (planned 2026-12-08 by the plan role; independent of the waiting backends.md and custom-roles doc-parity entries, which pin other docs; no waiting, pending or done entry pins the glossary's Status-words quotes — test/prompt-older-names.test.ts pins the prompts' older-name phrasing, test/event-labels.test.ts pins the labels' behavior, and neither reads docs/glossary.md; anchors src/events/event-labels.ts `RUN_RESULT_LABELS`/`EVENT_LABELS`, src/ui/status-model.ts, src/ui/badges.ts, src/ui/gui/gui-client-roles.ts, src/doctor/doctor-render.ts, src/roles/role-render.ts, src/cli/cli-help-text.ts; touches test/docs-glossary-status-words.test.ts and docs/glossary.md only where a quote disagrees)

**Goal.** docs/glossary.md's "## Status words" table maps the words tumwater shows operators to
what they mean, and many rows quote the display text in parentheses. None of those quotes is
pinned: the quotes can drift from the code that prints them and nothing fails. This run found
three already-disagreeing quotes (each verified against src this run): the `stalled` row quotes
`"Stalled, resumed"` but the label is lowercase `"stalled, resumed"` (`quiet_killed` in
src/events/event-labels.ts `RUN_RESULT_LABELS`); the `update available` row quotes
`"Update available (3 commits behind)"` but every emitted string is lowercase
`update available (…)`, e.g. badges.ts's ` — update available (${commitsBehindPhrase(...)})`;
and the `finishing up` row's term appears nowhere in src — the code phrase is
`"finishes current work, then stops"` (src/ui/gui/gui-client-team.ts and
src/cli/cli-operator-commands.ts). The deliverable is the pins plus those three corrections.

**Approach.** New test/docs-glossary-status-words.test.ts (node:test; follow the verbatim-quote
pattern of test/docs-steering.test.ts's merge-error test: read the doc, read the named src file,
assert the doc's quoted fragment appears in the source). Read docs/glossary.md; take the
"## Status words" table (from its `## ` heading to the next `## `). Cases, each a doc-fragment
versus its src anchor verified to agree on the current tree (the implementer re-checks each
before pinning, and fixes the doc quote when it disagrees):
- Result-word rows: `waiting to merge`, `stopped by you`, `interrupted`, `stalled` — the quoted
  fragments equal the labels of `RUN_RESULT_LABELS` entries `queued`, `user_aborted`, `aborted`,
  `quiet_killed` in src/events/event-labels.ts (import the map; compare case-sensitively, so the
  `stalled` row's capital-S quote fails until the doc is corrected to `stalled, resumed`).
- `main's check is failing` equals `EVENT_LABELS.main_red_hold` in the same file.
- `update available`: the doc's quoted fragment's lowercased text appears as a substring of
  src/ui/badges.ts (its `update available (${commitsBehindPhrase(...)})` template) — the doc
  quote is corrected to the lowercase emitted form.
- `update waiting`: the doc's quoted example's prefix `update waiting: main is ` appears verbatim
  in src/ui/badges.ts (its `update waiting: main is ${...} ahead` template).
- `model jobs`: the doc's backticked `job · model · backend` appears verbatim in
  src/doctor/doctor-render.ts's `routing: job · model · backend` line.
- `priority`: the doc's quoted `Priority: work` fragment appears in src/roles/role-render.ts
  (its `Priority: ${p.tier === 0 ? "work" : ...}` line contains the literal `Priority: ` and
  `"work"`).
- `sleeping`: the doc's quoted `sleeping — next check in ` prefix appears in
  src/ui/gui/gui-client-roles.ts, and `Wake sleeping roles` appears in src/cli/cli-help-text.ts.
- `idle: every role instance is busy`: src/ui/status-model.ts's cell template contains the
  literal halves `idle: every ` and ` instance is busy` around its role interpolation.
- `waiting to start`: src/ui/status-model.ts contains the literal `waiting to start ` prefix.
- `finishing up`: the row's Meaning quotes the code phrase `finishes current work, then stops`
  (corrected from prose that matches nothing); the test asserts that phrase appears in
  src/ui/gui/gui-client-team.ts.
Where a doc quote disagrees with code, correct the quote in docs/glossary.md in the same run —
the doc is the record of what operators see, and the code is what they see.

**Files touched.** test/docs-glossary-status-words.test.ts (new); docs/glossary.md only where a
quote disagrees (confirmed candidates this run: the `stalled`, `update available` and
`finishing up` rows).

**Acceptance criteria.**
- The new test passes on the current tree once the three corrected quotes are in place; on the
  pre-correction tree the `stalled` case fails naming `"Stalled, resumed"` versus
  `"stalled, resumed"`.
- Changing `RUN_RESULT_LABELS.quiet_killed`, `EVENT_LABELS.main_red_hold`, the badges.ts
  `update waiting:` phrase, doctor-render.ts's `job · model · backend` header, role-render.ts's
  `Priority:` line, or gui-client-team.ts's `finishes current work, then stops` phrase fails the
  corresponding case with a message naming the doc row and both strings.
- No source behavior changes: src/ is untouched; the project's check is green; docs/glossary.md
  changes only in the disagreeing quotes.

### Pin docs/paseo.md's body claims — the activity-feed levels (`quiet`/`merges`/`all` with `merges` the default), the burst cap (more than 20 updates per 10 seconds folding into one "N more events — /status" message), the mode picker (`running`/`paused`/`stopped`), the command-availability rule (uninitialized offers `/help` `/init` `/status`; initialized offers everything but `/init`, `/start` only while down), the one-team-per-repository refusal sentence, the `tumwater paseo status --contract 1` handshake, and the `.tumwater/log/start.log` path — to the exported code they cite, in test/docs-paseo.test.ts (planned 2026-12-08 by the plan role; independent of the waiting custom-roles and glossary Status-words entries, which pin other docs; no waiting, pending or done entry pins these docs/paseo.md body claims — test/docs-paseo.test.ts pins only the command-table names and the Paseo version, and test/acp-feed.test.ts, test/acp-commands.test.ts, test/acp-session-open.test.ts and test/team-liveness.test.ts pin the behaviors but never read the doc; anchors src/acp/acp-config-options.ts `feedConfigOptions`, src/acp/acp-feed.ts `FEED_BURST_MAX`/`FEED_BURST_WINDOW_MS`, src/acp/acp-session-open.ts `AGENT_MODES`, src/acp/acp-commands.ts `availableCommandNames`, src/team/team-liveness.ts `elsewhereRefusal`, paseo-plugin/shared/contract.ts `TUMWATER_CONTRACT`, src/paths.ts `startLogPath`; touches test/docs-paseo.test.ts and docs/paseo.md only where a claim disagrees)

**Goal.** docs/paseo.md's body states seven factual claims about the shipped ACP/plugin behavior
that no doc-parity test guards: the feed levels and default ("The activity feed" section), the
burst cap figures and fold message, the mode picker's three ids ("Talking to the team"), the
command-availability rule ("Commands"), the quoted one-team refusal sentence ("What opening an
agent does"), the handshake command `tumwater paseo status --contract 1` ("The Tumwater plugin"),
and the start-log path `.tumwater/log/start.log` ("When something looks wrong"). All seven
verified to agree with code this run, so the doc half is a no-op and the deliverable is the pins.

**Approach.** Extend test/docs-paseo.test.ts (it already reads docs/paseo.md as text; add cases
importing the exported symbols, following the docs-per-role-spending pattern — compare the doc's
quoted fragment against the code's own value, never a copy of it):
- Feed levels: the doc's three level names and its "(`merges` (the default)" claim match
  `feedConfigOptions()`' option values and its `currentValue` default (acp-config-options.ts).
- Burst cap: the doc's "more than 20 updates per 10 seconds" figures equal `FEED_BURST_MAX` and
  `FEED_BURST_WINDOW_MS / 1000` (acp-feed.ts — export the two constants if not already exported),
  and the doc's quoted "N more events — /status" fragment matches the fold message acp-feed.ts
  emits.
- Modes: the doc's `running`/`paused`/`stopped` ids equal `AGENT_MODES`' ids in order
  (acp-session-open.ts).
- Availability: the doc's offer rule matches `availableCommandNames` for the three states — call
  it with a stub `TeamControlDeps` whose `readLiveness` returns down/up and assert the offered
  lists equal what the doc sentence says (uninitialized → `["help","init","status"]`; initialized
  down → all but `init`; initialized up → all but `init` and `start`).
- Refusal sentence: the doc's quoted template equals `elsewhereRefusal`'s output shape — call it
  with `{ root, branch, pid }` sentinels and compare against the doc's `<root>`/`<branch>`/`<n>`
  placeholders substituted (team-liveness.ts).
- Handshake: the doc's `tumwater paseo status --contract 1` names contract `TUMWATER_CONTRACT`
  (paseo-plugin/shared/contract.ts) and the `status` subcommand `status-rows.ts`' argv uses.
- Start log: the doc's `.tumwater/log/start.log` path equals `startLogPath("<root>")`'s tail
  (paths.ts, `STATE_DIR`).

**Files touched.** test/docs-paseo.test.ts (extended; src/acp/acp-feed.ts only to export
`FEED_BURST_MAX`/`FEED_BURST_WINDOW_MS` if they are not exported today), docs/paseo.md only where
a claim disagrees.

**Acceptance criteria.**
- The extended test passes on the current tree: all seven claims match the code today.
- Changing `FEED_BURST_MAX`, the feed default in `feedConfigOptions`, `AGENT_MODES`' ids,
  `availableCommandNames`' offer rule, `elsewhereRefusal`'s sentence, `TUMWATER_CONTRACT`, or
  `startLogPath` fails the corresponding case with a message naming the doc claim and both values.
- No source behavior changes: the project's check is green; docs/paseo.md is byte-unchanged unless
  a quoted claim disagrees, and any edit is limited to the disagreeing fragment.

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
