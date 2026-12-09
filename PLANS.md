# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/how-it-works.md's "Updates" section's quoted build-status strings — `update available`, `update waiting` and `restart blocked` — to the strings `buildBadge` actually emits, and correct the two capitalized quotes this run measured as drifted (planned 2026-12-09 by the plan role; independent of the docs/paseo pin, retired as already landed, which touches docs/paseo.md and test/docs-paseo.test.ts, which neither this entry nor its test touches; no waiting, pending or done entry pins this section's quoted status strings — test/docs-how-it-works.test.ts pins only that doc's numeric constants, test/docs-how-it-works-scheduling.test.ts only its Scheduling section, and the done glossary Status-words pin (PLANS-DONE, done 2026-12-08) covers docs/glossary.md's table, not this prose; anchors src/ui/badges.ts `buildBadge` (its `update available (${commitsBehindPhrase(build.aheadCommits)})`, `update waiting: main is ${...} ahead at` and `; restart blocked: ${build.restartBlocked}` templates), src/doctor/doctor.ts's pid line (same lowercase words); touches docs/how-it-works.md's Updates section and test/docs-how-it-works.test.ts only)

**Goal.** docs/how-it-works.md's "Updates" section quotes the operator-visible build status in a
 casing no surface renders: "shows `Update available`" (twice) and "shows `restart BLOCKED`, with
 the reason", but every emitted string is lowercase — `buildBadge` (src/ui/badges.ts) emits
 ` — update available (3 commits behind)`, ` — update waiting: main is N commits ahead at …`, and
 `; restart blocked: <reason>`, and doctor's pid line uses the same lowercase words. Nothing reads
 the doc's quotes against the code: test/docs-how-it-works.test.ts pins only the section's numeric
 constants (its `pinned()` figure checks) and the Scheduling section has its own test, so a casing
 or wording change to these three strings cannot fail anything, and the doc as written would send
 an operator searching the status line for a capital the code never prints.

**Approach.** Fix the doc's two capitalized quotes to the lowercase strings the code emits
 (`update available`, `restart blocked`; the section's existing `update waiting` quote already
 agrees), then extend test/docs-how-it-works.test.ts with string checks following its existing
 pattern — the doc is already read into `docText` — comparing each quoted status string to what
 `buildBadge` emits, building the fixtures the way test/badges.test.ts already does:

1. Extract the backtick-quoted status strings from the doc's "Updates" section (the section runs
   from `## Updates` to the next `##` heading), and assert each of `update available`,
   `update waiting` and `restart blocked` appears there in exactly the lowercase form the code
   emits — a capitalized `Update available` or `restart BLOCKED` in the prose fails the check,
   naming the drifted quote.
2. Assert the doc's quoted `update waiting` prefix is the prefix `buildBadge` emits for a
   `waitingForCheck` fixture (`update waiting: main is ` + ahead-count + ` ahead at `), and the
   doc's `update available` claim is the fragment `buildBadge` emits for a `stale` fixture
   (`update available (` + behind-count phrase + `)`) — comparing against strings built from the
   fixture inputs, not by restating the code's template.

If a check fails against main at implementation time in a way this run's reading does not
predict, the doc quote is right and the code drifted: correct the code's emitted string and its
doc comments to the doc — never weaken the check to match a changed string.

**Files touched.** docs/how-it-works.md (the Updates section's quoted status strings only),
test/docs-how-it-works.test.ts (extended; its header comment gains the new string checks). No
source file changes and no new exports needed — `buildBadge` is already exported. No other test
or doc file changes.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and test/docs-how-it-works.test.js passes with its existing
  figure checks plus the new string checks.
- Drift is caught by name: restoring `Update available` or `restart BLOCKED` in the doc (or
  re-capitalizing `buildBadge`'s `update available` template in src/ui/badges.ts) each fails the
  matching check with a message naming the drifted quote or template; restoring the fix passes.
  The implementer confirms one such mutation locally and restores it.
- Deleting any of the three quoted strings from the doc fails its check, naming the missing quote.
- The new checks read no network, spawn no process, and shell out to nothing.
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
