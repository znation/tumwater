# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/paseo.md's `send to` picker paragraph and idle catch-up paragraph — quote the stale-choice fallback sentence and the empty-gap catch-up message verbatim, and pin both quotes to the exported code — the two docs/paseo.md prose claims the 2026-12-08 body-claims pin left paraphrased (planned 2026-12-09 by the plan role; independent of the two in-flight entries — it extends test/docs-paseo.test.ts, which neither names, and touches docs/paseo.md only to add the two verbatim quotes)
**Needs review 2026-12-09 by feature: plan defect — deliverable already on main: 5cbd368e (feature-3 run #134, same claim key) quoted both sentences verbatim in docs/paseo.md (the `<role> is no longer enabled — plain messages go to the director until you pick another role.` fallback and the "While the agent was closed, nothing changed in the team." empty-gap message) and extended test/docs-paseo.test.ts with the two quote-and-compare checks (sendToFallbackMessage sentinel substitution and buildCatchUp empty-gap message from a tmpdir fixture); PLANS-DONE.md line 145 already holds the same entry stamped "done 2026-12-09 by the feature role". The unstamped copy still sits under ## Planned — the plan role should retire or restate it.**

**Goal.** docs/paseo.md describes two shipped behaviours only in paraphrase, so a change to the
sentences the operator actually sees cannot fail anything: "Talking to the team" says a role that
"stops being enabled" means "the message follows the director and one message says so" without
quoting the sentence, and "Idle cleanup and catching up" says "If nothing happened, the message
says so" without quoting what it says. The behaviors are pinned (test/acp-send-to.test.ts pins
the fallback sentence is what a stale choice earns; test/acp-reattach.test.ts pins
"While the agent was closed, nothing changed in the team." as the empty-gap catch-up), but the
doc's text is never read against them.

**Approach.** Two small doc edits, then two checks in test/docs-paseo.test.ts following the
file's existing quote-and-compare pattern (the elsewhereRefusal and startLogPath tests):

1. In docs/paseo.md's "Talking to the team" section, extend the stale-choice sentence to quote
   the fallback verbatim with a `<role>` placeholder: the sentence `sendToFallbackMessage`
   returns is "<role> is no longer enabled — plain messages go to the director until you pick
   another role.", so the doc quotes that shape. New check: extract the doc's quoted template,
   substitute `<role>` with a sentinel, and assert it equals `sendToFallbackMessage(sentinel)`
   exactly. Also assert the doc still says the director is the default, by comparing against
   `sendToConfigOptions()`'s default `currentValue` (which is `DIRECTOR_ROLE`) and that
   `sendToRoleIds`'s first choice is the director.
2. In docs/paseo.md's "Idle cleanup and catching up" section, replace "If nothing happened, the
   message says so" with a verbatim quote of the empty-gap message
   "While the agent was closed, nothing changed in the team.". New check: build the catch-up
   from a fixture root (tmpdir from test/fixtures/repo-fixtures.js, an empty events log via
   `eventsLogPath`, a saved `AcpSessionState` whose cursor sits at the log's end and no pending
   prompts) and assert `buildCatchUp`'s message equals the doc's quoted sentence exactly — the
   expected value derived from the doc's quote, not from calling the code to compute it.

If a check fails against main at implementation time, the doc's paraphrase no longer describes
shipped behaviour: correct the doc sentence to the code's and pin the corrected claim — never
change src behaviour.

**Files touched.** docs/paseo.md (the two quoted sentences only), test/docs-paseo.test.ts
(extended; its header comment gains the new checks). Imports: src/acp/acp-config-options.ts
(`sendToFallbackMessage`, `sendToConfigOptions`, `SEND_TO_OPTION_ID`), src/roles/roles.ts
(`DIRECTOR_ROLE`), src/acp/acp-catch-up.ts (`buildCatchUp`), src/paths.ts (`eventsLogPath`),
test/fixtures/repo-fixtures.js (`tmpdir`). No other test or source file changes.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and test/docs-paseo.test.js passes with its existing checks
  plus the two new ones.
- Drift is caught by name: changing `sendToFallbackMessage`'s wording (e.g. dropping "plain
  messages") or `buildCatchUp`'s empty-gap sentence (e.g. "nothing changed.") each fails the
  matching test with a message naming the drifted anchor; restoring it passes. The implementer
  confirms one such mutation locally and restores it.
- Deleting either quoted sentence from docs/paseo.md fails its test, naming the missing quote.
- The new checks read no network, spawn no process, and shell out to nothing; the catch-up check
  writes only inside its tmpdir fixture.
- The project's check (`npm run test`) is green.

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
