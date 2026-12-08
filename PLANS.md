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
