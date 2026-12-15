# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet.

### Extend the keys-only field-list check to the `wake` command's `--json` payloads: deepEqual the four acknowledgement brace lists helpTopic("wake") carries against the measured payloads' keys in insertion order — the immediate/scheduled list gains the conditional `inMs` and `atMs` annotations in place of the "scheduled form adds" prose, the bare-cancel, `--cancel <n>` hit and miss lists convert their `roles?` markers to conditional annotations, and the miss list's leading `{…` becomes its full head (planned 2026-12-14 by the plan role; independent — the wake stanza in src/cli/cli-help-text.ts and test/cli-operator-commands.test.ts are the only files this entry touches and ## Planned holds no other entry (the reclaim and issues keys-only checks built and archived as e8441081f and 7273b0133 the same day this entry was planned, the issues build shifting the wake stanza's line numbers but not its text), and the keys-only family's landed entries (init/questions in test/help.test.ts, bug/plan in test/backlog-write-list.test.ts, backlog in test/backlog-render.test.ts, history summary in test/cli-history-result.test.ts, prompt in test/prompt-commands.test.ts, role in test/cli-operators-role.test.ts, notify --test in test/notify-test.test.ts, the six operator topics in test/cli-operator-commands.test.ts, diff in test/cli-diff.test.ts, reviews in test/cli-reviews.test.ts, quarantine in test/cli-quarantine.test.ts, logs in test/cli-logs.test.ts, retire in test/operator-retire.test.ts, reclaim in test/cli-operator-commands.test.ts, issues in test/cli-issues.test.ts) each took their own file and topic — the operator-acks entry took reset-counters, abort, restart, pause, resume and stop in test/cli-operator-commands.test.ts and never the wake topic — and a PLANS-DONE grep of the keys-only headings for "wake" finds no finished plan extending the check to the wake payloads (the done retire entry's goal text names the wake topic's `roles?` markers, the scheduled form's added inMs/atMs prose and the leading `…` as shapes a stanza amendment would precede, and took retire as the clean surface first) — anchors verified at 7273b0133, the wake stanza byte-identical from 13770241e through 7273b0133 and the test file's parse helpers and wake seeds untouched by the reclaim and issues builds — the five brace lists today's helpTopic("wake") carries, inside the single `tumwater wake` stanza in src/cli/cli-help-text.ts: the `--list` row list `{position, roles, atMs}` and the four acknowledgement lists, three of them carrying shapes the family's parse reads wrong today — `roles?` reduces to the literal key `roles?` and the miss list's leading `{…` reduces to the key `…` — with no test calling operatorHelpLists("wake") or helpTopic("wake") anywhere in test/ (test/help.test.ts's wake topic test only asserts topic resolution and the usage line), so nothing fails on the shapes today — the emitters in src/operator/operator-intent.ts: requestWakeOutcome's `{ command: "wake", status: "requested", roles, live, disabled }` and its scheduled literal `{ command: "wake", status: "scheduled", roles, inMs, atMs, live, disabled }` (inMs and atMs between roles and live — the scheduled form's insertion order), cancelWakesOutcome's `{ command: "wake", status: ..., count: n }` with `payload.roles = roles` appended last when the call is role-scoped, and cancelWakeAtOutcome's hit literal `{ command: "wake", status: "cancelled", position, wakeRoles: wake.roles, atMs: wake.atMs, pending, ...(roles ? { roles } : {}) }` and miss literal `{ command: "wake", status: "not_found", position, pending, ...(roles ? { roles } : {}) }` — cmdWake's wakeRequest/wakeCancel/wakeList fork in src/cli/cli-operator-commands.ts, wakeList emitting the row list as a JSON array (the row list skipped per the pause/resume row-list precedent) — the amended clause verified by parsing the prescribed stanza text with the operator file's parseOperatorHelpList/oneLine/operatorItemKey algorithms replicated in a scratch node run: exactly five lists, the row list unchanged, the request/scheduled list's annotation-stripped base [command, status, roles, live, disabled] deepEqual the immediate ack's keys and its full list the scheduled literal's seven keys in insertion order, and the three conditional lists' bases deepEqual the unscoped cancel, hit and miss payloads' keys with their full lists adding `roles` last — helpTopic in src/cli/cli-help.ts joining the single wake stanza, oneLine in test/helpers/oracles.ts, assertFieldListDrift in test/helpers/field-list-drift.ts, the operator file's operatorHelpLists/parseOperatorHelpList/operatorItemKey/assertOperatorAckFields helpers, its abort/stop conditional-annotation pattern (base = list.keys minus conditional), its operatorTopLevelLists row-list-skip pattern, its tmpdir/expectOk/requestWake seeds and its existing wake tests — docs/cli.md's Control-the-roles row quotes the wake ack prose and is pinned by test/docs-cli-control-holds.test.ts's row regexes, but the entry leaves docs/cli.md untouched: the row names the base list, the scheduled form's added inMs/atMs and the cancel/hit/miss keys accurately, without claiming key positions or the conditional roles key's exhaustiveness, so the row pin stays green against the amended help topic)

**Goal.** The `wake` command's `--json` contract carries four acknowledgement shapes — the immediate `requested` and scheduled `scheduled` acks, the bare `--cancel`'s `cancelled`/`no_scheduled_wake` ack, and the `--cancel <n>` hit and miss acks — plus the `--list` row document, and the help stanza names them in shapes the family's parse cannot read: the three `roles?` markers reduce to the literal key `roles?`, the miss list's leading `{…` reduces to the key `…`, and the scheduled form's added `inMs`/`atMs` ride prose the parse never reads — while no check has ever tied the wake topic's lists to the emitted keys (no test calls operatorHelpLists("wake")), so a top-level key added to any wake payload ships silent on the help side. The payload values stay pinned elsewhere — the operator file's whole-object deepEquals (the bare-cancel repeat's exact `{ command: "wake", status: "no_scheduled_wake", count: 0 }`, the hit's `wakeRoles`, the miss's absent `wakeRoles`/`atMs`) and test/operator-intent.test.ts's outcome pins — so the change is the missing tie plus the stanza's unparseable shapes, not a re-pinning of values.

**Approach.** Two parts, one entry. First amend the wake stanza's `--json` tail in src/cli/cli-help-text.ts, leaving the synopsis line and all prose through "instead of the prose line:" untouched: the request/scheduled list keeps its `status:"requested" | "scheduled"` union and gains `inMs (inMs only when the form is scheduled)` and `atMs (atMs only when the form is scheduled)` — the operator file's established annotation shape, each annotation's leading word the key it marks conditional — replacing the "— the scheduled form adds inMs and atMs —" prose; the bare-cancel, hit and miss lists convert `roles?` to `roles (roles only when the call named roles)`; the miss list's `{…` becomes `{command:"wake"`. The amended clause, in full (hard-wrapped to the stanza's continuation indent in the file; oneLine collapses the wrapping before the parse):

```
line: {command:"wake", status:"requested" | "scheduled",
roles, inMs (inMs only when the form is scheduled), atMs (atMs
only when the form is scheduled), live, disabled} — or
{command:"wake", status:"cancelled" | "no_scheduled_wake",
count, roles (roles only when the call named roles)} for a bare
--cancel, and {command:"wake", status:"cancelled", position,
wakeRoles, atMs, pending, roles (roles only when the call
named roles)} / {command:"wake", status:"not_found", position,
pending, roles (roles only when the call named roles)} for
--cancel <n>
```

The row list `{position, roles, atMs}` stays as-is — wakeList emits the rows as a JSON array (the operator entry skipped pause's and resume's `{role, status}` rows; wake's rows stay pinned by the file's `--list` tests).

Second, add one keys-only check to test/cli-operator-commands.test.ts beside the reclaim topic's check: "the wake topic's help field lists deepEqual the --json payloads cmdWake emits". It calls operatorHelpLists("wake", 5), skips the one row list (keys [position, roles, atMs], no conditional) with a loud absence assert (the operatorTopLevelLists pattern), and measures the four ack lists in-process — the file's wake tests run cmdWake in-process on tmpdir roots (the reclaim check's cli() child runs exist because those arms spawn git; wake's arms write only marker and state files) — base = list.keys minus conditional (the abort/stop pattern), each shape on its own tmpdir seed through assertOperatorAckFields: the immediate ack from `cmdWake(root, ["--json"])`; the scheduled ack from `cmdWake(root, ["--in", "2h", "--json"])`; the bare-cancel base from a fresh root's `cmdWake(root, ["--cancel", "--json"])` (the `no_scheduled_wake` shape) and its extension from a `requestWake(root, ["clean"], 3_600_000)`-seeded root's `cmdWake(root, ["--cancel", "--role", "clean", "--json"])`; the hit base/extension from `cmdWake(root, ["--cancel", "1", "--json"])` and `cmdWake(root, ["--cancel", "1", "--role", "clean", "--json"])` on seeded roots; the miss base/extension from `cmdWake(root, ["--cancel", "9", "--json"])` and `cmdWake(root, ["--cancel", "9", "--role", "clean", "--json"])` — position 9 past the seeded list. No new imports: requestWake, tmpdir, expectOk, cmdWake and the file's parse helpers are already imported or defined there.

**Files touched.** src/cli/cli-help-text.ts (the wake stanza's `--json` tail), test/cli-operator-commands.test.ts (the new check).

- The amended stanza carries exactly five brace lists — the row list then the four acknowledgement lists — whose annotation-stripped bases deepEqual [command, status, roles, live, disabled], [command, status, count], [command, status, position, wakeRoles, atMs, pending] and [command, status, position, pending], and whose full lists deepEqual the measured payloads' keys in the emitters' insertion order (inMs and atMs between roles and live on the scheduled form; roles last on the three conditional lists) — and the synopsis line `tumwater wake [--role <id>[,<id>...]] [--in <dur> [--json] | --cancel [<n>] [--json] | --list [--json]]` unchanged.
- The new check passes on today's payloads; a top-level key added to any of the four ack shapes without its list growing fails it naming the extra key — the feature run simulates the drift once (a temporary extra key in one payload literal), sees the failure, and reverts it, leaving the source byte-identical.
- A stanza rewording that leaves a brace-list count other than five, or loses the row list, fails the check loudly (operatorHelpLists' assert.ok and the row-list absence assert) rather than passing silently.
- The commands' `--json` output is unchanged: the file's existing wake tests pass unedited (including the bare-cancel repeat's exact ack, the hit's `wakeRoles` and the miss's absent `wakeRoles`/`atMs`), test/help.test.ts's wake topic resolution passes against the amended stanza, test/docs-cli-control-holds.test.ts's row pins pass against the untouched docs/cli.md row, and no file outside the two named changes.
- test/cli-operator-commands.test.ts and test/help.test.ts pass through the project's runner offline, and the gate's affected-tests mapping picks up the change.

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
