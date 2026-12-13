# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/how-it-works.md's "Configuration" section's machine-checkable claims — the `config_changed` event, the `config get`/`set`/`unset`/`edit` verbs with `$VISUAL`/`$EDITOR` and `--file <path>`, the `tumwater.example.json` seeding, the standing `config-problem` alert and the `configProblem` status field, the dashboard `custom` tag, the lock/validate/atomic-write path every config write shares, and the backend binary resolution order (`TUMWATER_<ID>_BIN`, then `backends.<id>.bin` with pi's legacy `agentBin`, then the default) — to the code that emits them, in a new test/docs-how-it-works-configuration.test.ts, measure the "~2 s" apply figure against the real runtime config-reload path and correct the sentence to what the measurement finds, and correct any other claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the one unmerged plan branch takes docs/how-it-works.md's Setup and A run sections plus a new test/docs-how-it-works-setup-run.test.ts, so this entry shares only the doc file and edits a different section, and no done entry pins this section — the done config pins (test/config-doc.test.ts, test/docs-config-prose.test.ts, test/docs-config-table-claims.test.ts) all read docs/config.md, never this doc's Configuration section, and the test-dir grep for `config_changed`, `config-problem` and `configProblem` finds no doc-pin test file; anchors verified at 7786e6304 — `config_changed` is emitted by src/events/event-format-config.ts's `config_changed` case and named in event-labels.ts, the CLI verbs and their usage wording are the `CONFIG_USAGE` string and `editInEditor`/`--file` handling in src/cli/cli-config-commands.ts (`setConfigKey`/`unsetConfigKey` from src/config/config-write.js), the seeding names come from `EXAMPLE_CONFIG_BASENAME = "tumwater.example.json"` and `exampleConfigPath` (src/paths.ts) with the seeding concern in src/config/config-example.ts, the `config-problem` alert key is built in src/ui/team-alert-standings.ts and the `configProblem` status field is declared in src/status/status-types.ts and emitted in src/ui/status-payload.ts from src/status/status-data.ts, the dashboard `custom` tag is the `class='tag'` span in src/ui/gui/gui-client-roles.ts, every config write shares the validated atomic write in src/config/config-write-core.ts (`set`, `unset`, and whole-file `edit` via src/config/config-write-whole.ts), and the resolution order is src/agent/backend-bin.ts's `binEnv`/`configKey`/default-binary chain; the section's "~2 s" apply figure is documented only in prose comments (src/config/config-write-core.ts's "readers poll tumwater.json every ~2 s") with no exported constant found by this run's grep — the implementer measures the actual reload path and either pins the figure or corrects the sentence)

**Goal.** Make docs/how-it-works.md's "Configuration" section's quoted names and behavior promises
machine-checked, the way the Scheduling, Spend, Prompts, Interruptions, merge-pipeline and
Setup/A-run section pins did, so a rename or a dropped alert breaks a test instead of drifting the doc.

**Approach.** Add test/docs-how-it-works-configuration.test.ts following
test/docs-how-it-works-spend.test.ts's pattern: read docs/how-it-works.md, slice the section between
its `## Configuration` heading and the next `##`, and use test/helpers/doc-claims.ts's
`collapsedDocText`/`quotedClaim` to extract each quoted claim, then assert it against the exporting
code — `config_changed` as an emitted event type, the `config get`/`set`/`unset`/`edit` verb names
against `CONFIG_USAGE` in src/cli/cli-config-commands.ts, `tumwater.example.json` against
`EXAMPLE_CONFIG_BASENAME` (src/paths.ts), `config-problem` against the alert key built in
src/ui/team-alert-standings.ts, `configProblem` against src/status/status-types.ts, the `custom` tag
string against src/ui/gui/gui-client-roles.ts, and the binary-resolution order against the
`binEnv`/`configKey`/default chain in src/agent/backend-bin.ts. Separately, measure the "~2 s" apply
claim: find the actual runtime path that picks up a tumwater.json edit (no exported constant matched
this run's grep — the figure lives only in config-write-core.ts's comments), then pin the figure
against whatever mechanism implements it or correct the sentence to describe the shipped behavior.
Correct any other claim the measurement finds drifted, in the doc's body text only.

**Files touched.** A new test/docs-how-it-works-configuration.test.ts; docs/how-it-works.md's
Configuration section only where a claim measures as drifted; at most an `export` keyword on a
private constant the test needs. No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test` passes with the new test file: each quoted claim in the Configuration section matches
  the code that emits it, and a renamed event, alert key, status field, CLI verb, or example-file
  name makes this test fail.
- The backend binary resolution sentence matches src/agent/backend-bin.ts's actual order, and the
  `config-problem`/`configProblem` pair matches the alert key and status field the code builds.
- The "~2 s" figure is either pinned against the mechanism the measurement finds or the sentence
  describes the shipped reload behavior; the doc no longer promises a figure the code cannot honor.
- docs/how-it-works.md outside the Configuration section is byte-identical to before the change.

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
