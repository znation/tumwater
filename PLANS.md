# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the keys-only field-list check to the `retire` command's `--json` acknowledgement family: deepEqual the two brace lists helpTopic("retire") carries — the dry run's `{role, dryRun: true, wouldRemove, skipped, objections}` and the committed run's `{role, removed, skipped}` — against the measured acks' keys in insertion order (planned 2026-12-14 by the plan role; independent — test/operator-retire.test.ts is the only file this entry touches and no stanza, src or docs amendment is needed because both lists are accurate today — the keys-only family's landed entries (init/questions in test/help.test.ts, bug/plan in test/backlog-write-list.test.ts, backlog in test/backlog-render.test.ts, history summary in test/cli-history-result.test.ts, prompt in test/prompt-commands.test.ts, role in test/cli-operators-role.test.ts, notify --test in test/notify-test.test.ts, operator acks in test/cli-operator-commands.test.ts, diff in test/cli-diff.test.ts, reviews in test/cli-reviews.test.ts, quarantine in test/cli-quarantine.test.ts, logs in test/cli-logs.test.ts) each took their own file and topic, and a PLANS-DONE grep of the keys-only headings for "wouldRemove", "removed, skipped" and "retire --role" finds no finished plan extending the check to the retire acks — the done role entry's --retire-lesson mentions are the role command's lesson lists, not this topic — the done operator-acks entry took reset-counters, abort, restart, pause, resume and stop in test/cli-operator-commands.test.ts and never the retire topic, and the done docs/cli.md Control-the-roles row-pin part 2/2 (test/docs-cli-control-actions.test.ts) reads the docs rows' prose, never the help topic's brace lists — anchors verified at 2199c2bff — the two brace lists in helpTopic("retire") measured via dist in stanza order: `{role, dryRun: true, wouldRemove, skipped, objections}` from the stanza's "on a dry run" clause and `{role, removed, skipped}` from its "otherwise" clause — the `dryRun: true` token's leading identifier is `dryRun`, the parse's colon strip covering it — with no other `{…}` span in the joined topic — the ack emitters cmdRetire's dry-run `sayJson({ role, dryRun: true, wouldRemove, skipped, objections })` and committed `sayJson({ role, removed, skipped })` in src/cli/cli-retire-command.ts, helpTopic in src/cli/cli-help.ts joining the single `tumwater retire` stanza, oneLine in test/helpers/oracles.ts, assertFieldListDrift in test/helpers/field-list-drift.ts, and test/operator-retire.test.ts's initializedWorktree + disableRole + setRef merge-ref seeding, its cli import from ./helpers/cli-harness.js, its existing helpTopic import from ../src/cli/cli-help.js, and the field-level deepEquals the family complements today ("retire removes a disabled role's worktree, branch, and merge ref" with its payload.removed and payload.skipped deepEquals and "retire --dry-run previews the removal and changes nothing" with its dryRun, wouldRemove, skipped and objections deepEquals))

**Goal.** The retire command's two `--json` acks — the dry-run preview and the committed removal — are the contract a script reads when it steers leftover-role cleanup, but no test ties the help's brace lists to the objects the command emits: a payload key added without the help's list growing ships silent today. The keys-only family pins init/questions, bug/plan, backlog, history summary, prompt, role, notify --test, the operator acks, diff, reviews, quarantine and logs; the retire topic's two lists are clean today while the wake and reclaim topics' lists carry conditional keys and ellipses (`roles?`, the scheduled form's added `inMs`/`atMs`, a leading `…`) that a stanza amendment would precede, so retire is the next clean surface. Both lists are accurate today — read against cmdRetire's literal construction — so the change is the missing tie alone, not a wording amendment.

**Approach.** In test/operator-retire.test.ts, beside the existing `--json` tests, add a keys-only check importing oneLine (./helpers/oracles.js) — the file already imports helpTopic (../src/cli/cli-help.js). helpTopic("retire") joins the single `tumwater retire` stanza and carries exactly two brace lists — the dry run's `{role, dryRun: true, wouldRemove, skipped, objections}` and the committed run's `{role, removed, skipped}` — and no other `{…}` span. Parse the lists out of the flattened topic with a regex matching `{…}` spans; assert.ok the regex finds exactly two lists (a stanza rewording that breaks the extraction fails loudly, never passing silently, the way the family's other checks do); strip each comma-separated token to its leading identifier before a `:`, a quote or whitespace — `dryRun: true` normalizing to `dryRun`. Measure the acks through the CLI on the file's existing fixtures — an initializedWorktree root with disableRole(root, "improve") and the merge-ref setRef the removal test seeds: `cli(root, "retire", "--role", "improve", "--dry-run", "--json")` (the dry-run ack) and `cli(root, "retire", "--role", "improve", "--json")` (the committed ack). DeepEqual each list against Object.keys of its measured ack in insertion order, in stanza order — the dry-run list against the dry-run ack, the committed list against the committed ack. A differing key fails through the family's shared drift check: import assertFieldListDrift from ./helpers/field-list-drift.js (the helper 071c71698 factored the family's per-file drift assertions into) and call it with the ack's subject and source phrasing, the way the family's converted checks do. No src behavior change: cmdRetire's two sayJson literals are untouched and both `--json` outputs stay byte-identical.

**Files touched.** test/operator-retire.test.ts only (the check and its oneLine and assertFieldListDrift imports — the helpTopic import already exists). No stanza or src change — both lists are accurate today — no docs/cli.md edit (the done Control-the-roles row pin reads the docs rows' prose, never the help topic's brace lists), and no docs/invariants.md edit: a test-only pin changes no guarantee — no invariants section pins the retire `--json` acks' top-level keys.

**Acceptance criteria.**

- A new check in test/operator-retire.test.ts fails when an ack's keys and the help topic's lists diverge: given the fixture repo, the dry-run ack's Object.keys deepEqual the stanza's `{role, dryRun: true, wouldRemove, skipped, objections}` list in insertion order and the committed ack's deepEqual `{role, removed, skipped}` — each list parsed from helpTopic("retire"), the two extractions matched in stanza order.
- A stanza rewording that leaves fewer than two brace lists in the topic fails the check loudly (assert.ok on the extraction count) rather than passing silently.
- The change adds no stanza, src or docs edit: the `tumwater retire` stanza, docs/cli.md and the file's existing `--json` tests are untouched, and a key added to either ack without its list growing fails the check naming the extra key — the feature run simulates the drift once (a temporary extra key), sees the failure, and reverts it, leaving the source byte-identical.
- test/operator-retire.test.ts passes through the project's runner offline, and the gate's affected-tests mapping picks up the change.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-14 (steward role): closed — retired the two merge-duplicate `## Planned` copies, the
  diff and quarantine keys-only field-list checks: both were built and archived done in
  PLANS-DONE.md (8e3304bfc, 25f7a116; the checks live at test/cli-diff.test.ts and
  test/cli-quarantine.test.ts on main), and the diff copy carried feature's Needs review
  plan-defect note asking for retirement. The copies are deleted, not moved to `## Done`:
  readdedHeadings (src/backlog/backlog-structure.ts) flags a merge re-adding a heading the
  archive already carries, so moving them would re-paste the duplicates into PLANS-DONE.md.
  The `_None yet.` placeholder is restored as `## Planned`'s only content; no src/test comment
  cites either title, and plans-citations resolves against PLANS-DONE.md's done copies.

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
