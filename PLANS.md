# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin paseo-plugin/OVERVIEW.md's machine-checkable claims — the registry listing's four-tool pair and its read-only/file descriptions, the dashboard panel's four verbs and its question Answer button, the `Paseo 0.18.2 or later` floor, the workspace-row state words, the notification-trigger list and the `npm view` update check — to the code that emits them, in a new test/paseo-plugin-overview.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; standalone — no sibling series, independent of the in-flight Audit 6/6 and Steer 4c/4 pins so feature can run it alongside them; no done entry pins this surface — the done "Paseo plugin, part 13/13" entry wrote the listing and its existence/files/install-command pins only, and test/paseo-plugin.test.ts pins the manifest floor, the contract schemas, the registered tool names and the control actions against the code but never reads OVERVIEW.md's own claims, while the family siblings pin other surfaces — test/docs-cli-paseo.test.ts the docs/cli.md Paseo row's own "four tools" claim and test/docs-paseo.test.ts docs/paseo.md; anchors verified at f2c538cfc — PASEO_AGENT_TOOLS in src/paseo/paseo-tools.ts, PASEO_CONTROL_ACTIONS in src/paseo/paseo-control.ts, the manifest's requirements.paseo in paseo-plugin/paseo-plugin.json, buildStatusRow's badges over PaseoStatusFacts (the stateBadge/badgesFor labels) in src/paseo/paseo-status.ts, NOTIFY_EVENT_TYPES in src/events/event-notify.ts with the TITLE_WHAT phrases in src/paseo/paseo-notify-line.ts, and the `npm view tumwater version --json` argv in paseo-plugin/shared/provider-update.ts behind server/provider.ts)

**Goal.** Make paseo-plugin/OVERVIEW.md — the listing the Paseo registry shows every user — machine-checked against the code that emits each of its claims, so a changed tool list, control verb, Paseo floor, badge label, page-worthy event kind or update-check command breaks a test instead of silently stale-ing the registry listing.

**Approach.** As the family's doc pins: read OVERVIEW.md, slice each claim, and measure it through the emitter, with the test holding the claim→emitter correspondence (one doc phrase per item) so the doc is checked against the emitter's list and the emitter's list against the doc both ways. The tool case measures the doc's "four tools" count and descriptions against PASEO_AGENT_TOOLS's names and order; the verbs case against PASEO_CONTROL_ACTIONS (the doc's four panel verbs plus its Answer-button sentence equal the full action list); the floor case against the manifest's requirements.paseo; the workspace-row case runs buildStatusRow over fixture PaseoStatusFacts for a running, a paused, a down and an open-questions checkout and asserts the doc's row sentence names exactly the badge labels the built row emits — reading stateBadge/badgesFor, the emitted labels are `team running`, `team paused`, `team down` and `N open questions`, so the doc's running/paused/stopped/questions waiting is expected to measure as drifted and be corrected doc-side; the notify case asserts every NOTIFY_EVENT_TYPES kind (plus the notify-test type, as isPaseoNotifyWorthy accepts it) is covered by the doc's trigger wording — reading the allowlist, the doc's four triggers (question, budget, disk, down) leave seven kinds uncovered (the role-streak and role-cap pauses, main-red-hold, remote-CI-failed, merge-failed, restart-blocked and merged-refusal pages), so that sentence is expected to be corrected doc-side to name each family; the update-check case asserts the doc's `npm view` claim equals provider-update.ts's argv and its "never installs or updates itself" claim matches the provider exposing no update member. Every expected value derives from the fixture's own facts or the emitter's exported list, never from the emitter's rendered output. Correct drift doc-side and name it; do not re-pin what test/paseo-plugin.test.ts already checks (existence, files coverage, install-command ban, manifest floor, tool registration, control actions) or the behavior tests.

**Files touched.** A new test/paseo-plugin-overview.test.ts; paseo-plugin/OVERVIEW.md only where a claim measures as drifted. No behavior change; no src edit expected.

**Acceptance criteria.**

- `node --test test/paseo-plugin-overview.test.ts` passes; every case is named for the claim it pins, and the file's header comment names the emitters it measured.
- The tool case asserts the doc names four tools, the count equals PASEO_AGENT_TOOLS.length, and the four descriptions correspond one-to-one, in order, with the exported tool names (status read, questions read, file a bug, file a plan); a doc that renames, adds or drops a tool fails the case.
- The verbs case asserts the doc's four panel verbs plus its Answer-button sentence together equal PASEO_CONTROL_ACTIONS; a renamed or added action the doc does not carry fails the case.
- The floor case asserts the doc's "Paseo <version> or later" equals the manifest's requirements.paseo floor; a manifest bump that leaves the doc stale fails the case.
- The row-words case asserts the workspace-row sentence names exactly the badge labels buildStatusRow emits for the fixture states, and any doc word the measurement finds drifted is corrected doc-side and named.
- The notify case's correspondence map's keys equal NOTIFY_EVENT_TYPES plus the notify-test type, so a new page-worthy kind fails until the corrected doc's trigger sentence covers it; each kind's family is named by the corrected sentence.
- The update-check case asserts the doc's `npm view` claim equals the argv provider-update.ts runs and the doc's "never installs or updates itself" claim matches the provider's member set (no update member).
- Changing any pinned emitter-side value — a tool name, control action, manifest floor, badge label, notify kind or update argv — fails a named case; OVERVIEW.md changes only where a claim measured as drifted, and the run summary names each drift found and corrected.
- test/paseo-plugin.test.ts stays green — the new file re-pins none of its checks.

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
