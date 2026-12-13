# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/cli.md's "Watch one role" table row's machine-checkable claims — the eight write forms (`--clear-notes`/`--notes-file <path>`, `--clear-lessons`/`--retire-lesson L<n>`, `--clear-instructions`/`--instructions-file <path>`, `--enable`/`--disable`) with their `{ command:"role", action, role, key, status, value|oldValue }` acknowledgement and its key/status/oldValue rules, the `instructions: N of 4096 chars` and `task: N of 4096 chars` block lines, the Spend line's `prompt tokens (…% cached · …% pre-edit)` shape with its clamped shares, the recent-runs usage segment with its ` · $0.42 est.` subscription suffix, and the `-f/--follow` refusals — to the code that emits them, in a new test/docs-cli-role.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/how-it-works.md's Configuration section and docs/backends.md's Codex section, each with its own new test file, and the just-merged cli.md pin took the Start-the-team fenced block plus a new test/docs-cli-start.test.ts, so this entry shares no file with any waiting change; no done entry pins this row — the PLANS-DONE grep for "Watch one role" finds eight past doc-edit entries that added or corrected prose on this row (the drawer-edit clause, the instructions-cap line, the held-entry clause, the notes clause, the view-shows clause, the `--clear-lessons` prose, the follow clause), none a parity test, and the test-dir grep for `Watch one role` finds no test file; test/cli-doc.test.ts pins the command names, hidden aliases, numeric caps and long-flag set doc-wide against `tumwater help`, and test/docs-cli-scripting.test.ts pins the "Scripting the writes" section's ack fields — neither reads this row's claims; anchors verified at c9caae8a — the write-form flag specs are the SPEC constants at the top of src/cli/cli-role-command.ts (`RETIRE_LESSON_SPEC`, `INSTRUCTIONS_FILE_SPEC` and their siblings), the ack object is built in the private `writeRoleConfigKey` there (a set prints `{ command:"role", action:"set", role, key, status:"set"|"unchanged", value }`, a clear `status:"cleared"` with `oldValue` or `status:"not_set"` without, and the doc comment at the function names the same shapes), the cap lines are src/roles/role-render.ts's `## Instructions override` and `## Find text` builders emitting `instructions: ${text.length} of ${ROLE_INSTRUCTIONS_MAX_CHARS} chars` and `task: ${p.find.length} of ${CUSTOM_TASK_MAX_CHARS} chars` from src/config/config-schema.ts's exported 4096 constants, the Spend line is role-render.ts's spend construction (` · ${compactTokens(u.promptTokens)} prompt tokens` plus `% cached`/`% pre-edit` parts each clamped with `Math.min(x, promptTokens)`), the recent-runs usage sums are src/roles/role-view-history.ts's `runEnds.reduce` over the run ends with the bullet render in role-render.ts, and the follow refusals are `cmdRole`'s follow path in cli-role-command.ts, whose flag-scan comment names the refused spellings; the dashboard-drawer live-count claim's only anchor found is a comment in src/ui/gui/gui-client-drawer.ts — the implementer verifies whether the drawer receives the cap from the payload and, where no machine-checkable anchor exists, corrects the sentence doc-side rather than dropping it)

**Goal.** docs/cli.md's "Watch one role" row is the only spec of `tumwater role`'s scripting
contract — the eight write forms, their acknowledgement object, the standing view's usage/Spend
shapes and the two char caps — and none of it is pinned against the code that emits them, so any
of it can drift silently. test/cli-doc.test.ts covers the command/flag/cap inventory help↔doc;
the row's behavior claims have never been checked against the emitting code.

**Approach.** New test/docs-cli-role.test.ts following test/docs-cli-start.test.ts's pattern:
read docs/cli.md, find the table row whose first cell is `Watch one role` (one very long line),
and assert the row's claims against the importing code — the write-form spec set, the ack
construction, `renderRoleMarkdown`'s cap lines and Spend line, the usage-segment render, and the
follow refusals. Where the row and the code disagree, the row changes to the code's rule and the
test pins the corrected sentence. No src behavior change; the implementer verifies each anchor
above before pinning it. Scope: this entry pins the row's scripting contract and the
cap/usage/Spend shapes below; the row's remaining standing-view claims (the held backlog entry
and its age, the next run's assembled prompt, the `--at` deferred count and delivery time, the
schedule line) are not pinned here — they live in the role-view payload builders
(src/roles/role-view-payload.ts's `assemblePayload` and its per-concern builders) and a follow-up
plan run can pin them as a sibling row-slice entry once this one lands.

**Claims to pin.**
- The row's eight write forms are exactly the write forms `tumwater role` accepts with `[--json]`
  — the flag-spec set in src/cli/cli-role-command.ts — with no form missing from or added to the
  row (the flag spellings themselves stay test/cli-doc.test.ts's help↔doc job; this case pins the
  row's form set against the code's spec set).
- The ack literal `{ command:"role", action, role, key, status, value|oldValue }`: a set prints
  `action:"set"` with `status:"set"` or `"unchanged"` and `value`; a clear prints
  `action:"clear"` with `status:"cleared"` and `oldValue`, or `status:"not_set"` and no `oldValue`
  when the key was never held; `key` is `notes` for a note and `roles.<base>.instructions` or
  `roles.<base>.enabled` for a config write; `role` is the base id for a config-backed write and
  the role id for a note; a notes clear never carries `oldValue`. The construction is private
  (`writeRoleConfigKey`) — the implementer factors the object construction into an exported pure
  helper, or pins through the seam test/cli-operators-role.test.ts already drives; no behavior
  change either way.
- The `## Instructions override` block names `instructions: N of 4096 chars` and a custom role's
  `## Find text` block names `task: N of 4096 chars` — the two exported 4096 constants in
  src/config/config-schema.ts and the two role-render.ts builders that emit the lines.
- The Spend line names the summed prompt total with cache-then-pre-edit shares — the doc's
  `80.0k prompt tokens (50% cached · 25% pre-edit)` shape — the shares clamped to the prompt
  total, before the notional suffix; pin against `renderRoleMarkdown` with a crafted payload
  (the shape and the clamp, not the doc's example numbers).
- Each recent-runs bullet carries the run's time, result, model selector, duration and usage
  segment — output, prompt with its cache-read and pre-edit shares, and cost — between the
  duration and the summary; a subscription run's API-equivalent is appended as ` · $0.42 est.`
  after any real cost; a run with no usage is left out of the segment; the model selector is
  omitted when the run's start is outside the read window or named no model — against
  role-view-history.ts's usage sums and role-render.ts's bullet render.
- `-f/--follow` refuses `--json` and every write flag because the live form is read-only —
  against `cmdRole`'s follow path and the refusal wording it prints.
- The dashboard claims (the role drawer's instructions editor shows the same count and updates it
  as you type; the Find text row shows the same count) have no anchor beyond a comment in
  gui-client-drawer.ts: the implementer verifies whether the drawer receives the cap from the
  payload, and where no machine-checkable anchor exists, corrects the sentence doc-side to what
  the dashboard does rather than dropping it.

**Files touched.** A new test/docs-cli-role.test.ts; docs/cli.md's Watch-one-role row only where
a claim measures as drifted; at most the factoring of the ack-object construction into an
exported helper in src/cli/cli-role-command.ts. No behavior change, so no behavior test moves.

**Acceptance criteria.**
- `npm test -- docs-cli-role.test.ts` passes offline: every claim above is asserted against the
  importing code, and a renamed write flag, ack field, status value, cap constant or Spend-line
  shape makes a named case fail.
- The row's claims that measure as drifted are corrected in the row's own prose; the rest of
  docs/cli.md, every other doc and docs/invariants.md are untouched.
- The two done cli.md pins keep their territory: test/cli-doc.test.ts's command/flag/cap scan and
  test/docs-cli-scripting.test.ts's Scripting-section pin are not re-pinned or modified here.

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
