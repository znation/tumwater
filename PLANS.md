# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet.

### Extend the keys-only field-list check to the `diff` command's `--json` payloads: deepEqual the three brace lists helpTopic("diff") carries — the plain stanza's and the `--role` comma-list's `{mainBranch, roles}` and the `--overlaps` stanza's `{mainBranch, state, overlaps}` — against the measured payloads' top-level keys in insertion order (planned 2026-12-14 by the plan role; independent — test/cli-diff.test.ts is the only file this entry touches and no stanza, src or docs amendment is needed because all three lists are accurate today — the keys-only family's landed entries (init/questions in test/help.test.ts, bug/plan in test/backlog-write-list.test.ts, backlog in test/backlog-render.test.ts, history summary in test/cli-history-result.test.ts, prompt in test/prompt-commands.test.ts, role in test/cli-operators-role.test.ts, notify --test in test/notify-test.test.ts) each took their own file and topic, the waiting operator-commands entry takes test/cli-operator-commands.test.ts and the abort/pause/resume/stop stanzas, a PLANS-DONE grep of the keys-only headings for "diff", "overlaps" and "mainBranch" finds no finished plan extending the check to the diff payloads — the done docs/cli.md diff row-pin (test/docs-cli-diff.test.ts) reads the row's flag spellings and the help stanza's flag names, never the brace lists — anchors verified at 77cf6b1c1 — collectTeamChanges, collectRoleChanges and collectChangeOverlaps in src/change/change-data.ts (TeamChangeView, RoleChangesView and ChangeOverlapsView, each built as a {mainBranch, …} literal in that order, the no-base overlaps branch carrying the same three keys), the three `tumwater diff` stanzas in src/cli/cli-help-text.ts, helpTopic in src/cli/cli-help.ts joining them in source order, oneLine in test/helpers/oracles.ts, and test/cli-diff.test.ts's seededFeatureRepo fixture, its cli import and the whole-object --json deepEquals in "team diff --json prints the roster: one entry per known role, no patch fields", "diff --role list --json prints one per-role payload per listed role" and "diff --overlaps names each file two roles' pending changes touch" the check measures beside)

**Goal.** The `diff` command's three brace lists are the contract a script reads when it takes the pending-change view as data — the team roster, the per-role comma list and the overlaps — but no test ties them to the payloads the collectors actually emit. The file's whole-object deepEquals pin the payload values, yet nothing compares the help's lists to the emitted top-level keys, the drift class the init/questions, bug/plan, backlog, history-summary, prompt, role and notify keys-only checks were built to stop: a top-level key added to or renamed in a diff payload without the stanza's list growing ships silent on the help side. All three lists are accurate today — read against collectTeamChanges', collectRoleChanges' and collectChangeOverlaps' literal construction — so the change is the missing tie alone, not a wording amendment. The single-role `--role <id>` form is deliberately out of scope: its stanza carries no brace list ("the collector's payload"), its keys are pinned by the existing whole-payload test, and naming them would be a stanza amendment — a separate entry.

**Approach.** In test/cli-diff.test.ts, beside the existing `--json` tests, add a keys-only check importing helpTopic (../src/cli/cli-help.js) and adding oneLine to the file's existing ./helpers/oracles.js import, the way the family's other checks do. helpTopic("diff") joins the three `tumwater diff` stanzas in source order, so oneLine(helpTopic("diff")!) carries exactly three brace lists — the plain stanza's `{mainBranch, roles}`, the `--role` stanza's `(--json: {mainBranch, roles})` and the `--overlaps` stanza's `{mainBranch, state, overlaps}` — and no other `{…}` span. Measure the three payloads through the CLI on the file's existing fixtures: `cli(repo, "diff", "--json")` (the roster), `cli(repo, "diff", "--role", "feature,clean", "--json")` (the comma list) and `cli(repo, "diff", "--overlaps", "--json")` (the shared-widget.md seed the overlaps test builds). Parse the brace lists out of the flattened topic with a regex matching `{…}` spans; assert.ok the regex finds exactly three lists (a stanza rewording that breaks the extraction fails loudly, never passing silently, the way the bug/plan entry's check fails on a reworded stanza), strip each comma-separated key's whitespace, and deepEqual each list against Object.keys of the measured payload in insertion order, in stanza order: the plain list against the roster payload, the `--role` list against the comma-list payload, the overlaps list against the overlaps payload. A differing key fails with the init check's drift-message shape naming the surface whose list moved.

**Files touched.** test/cli-diff.test.ts only. No stanza or src change — all three lists are accurate today — no docs/cli.md edit (the row already describes the same two shapes in prose, and test/docs-cli-diff.test.ts reads the row's flag spellings and the stanza's flag names, never the brace lists), no docs/invariants.md edit (a test-only pin changes no guarantee — no invariants section cites the diff `--json` payload shapes).

**Acceptance criteria.**

- A new check in test/cli-diff.test.ts fails when a measured payload's keys and the help topic's lists diverge: given the fixture repo, `diff --json`'s payload Object.keys deepEqual the plain stanza's `{mainBranch, roles}` list in insertion order, `diff --role feature,clean --json`'s deepEqual the `--role` stanza's list, and `diff --overlaps --json`'s deepEqual `{mainBranch, state, overlaps}` — each list parsed from helpTopic("diff"), the three extractions matched in stanza order.
- A stanza rewording that leaves fewer than three brace lists in the topic fails the check loudly (assert.ok on the extraction count) rather than passing silently.
- The change adds no stanza, src or docs edit: the three `tumwater diff` stanzas, docs/cli.md and the file's existing `--json` tests are untouched, and a top-level key added to a diff payload without its list growing fails the check naming the extra key.
- test/cli-diff.test.ts passes through the project's runner offline, and the gate's affected-tests mapping picks up the change.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-14 (clean role): closed — the plugin-scoped unused-export candidate was consumed: the
  plan role planned it (922109d57), the feature role extended test/exports.test.ts to paseo-plugin
  server/shared (f029d3d13), and the entry is archived in PLANS-DONE.md ## Done. The note is
  retired with this line in its place so no future run re-proposes built work.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
