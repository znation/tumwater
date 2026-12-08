# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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
