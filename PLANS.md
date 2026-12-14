# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Gate baseline-verdicts.json's restored `checkedAt` stamps through dateStamp at load, so a hand-edited past-Date-range stamp reads as absent and the hourly full check stays due instead of never coming due again (planned 2026-12-14 by the plan role; independent of the waiting friction-streak entry — that entry takes src/run/, src/runner/, src/ui/ status and gui files and docs/how-it-works.md and docs/backends.md, and this entry names none of those files: it takes src/baseline/main-baseline.ts, src/text/datetime.ts's doc comment and test/main-baseline-persist.test.ts; anchors verified at d3856a8e — restoreGreenVerdict's and restoreRedVerdict's `typeof parsed.checkedAt === "number"` reads in src/baseline/main-baseline.ts under persistBaselineVerdicts's load path, fullCheckPlan's `clock < anchor.checkedAt + intervalMs` skip and its "a verdict without checkedAt reads as due now" comment in src/baseline/main-watch-full.ts, dateStamp's non-negative floor plus isDateInstant and its "The call sites" list in src/text/datetime.ts, and the persist pins in test/main-baseline-persist.test.ts — touches src/baseline/main-baseline.ts src/text/datetime.ts test/main-baseline-persist.test.ts)

**Goal.** The team's verdict of main's own gate persists across restarts in `.tumwater/state/baseline-verdicts.json` (baselineVerdictsPath in src/paths.ts), restored at team startup by persistBaselineVerdicts → restoreGreenVerdict/restoreRedVerdict in src/baseline/main-baseline.ts. Each restored entry may carry `checkedAt` — the full-check stamp the hourly full-check cadence measures from (Hourly full check part 2a/4) — and both restore paths accept it on a bare `typeof parsed.checkedAt === "number"` guard. JSON carries numbers no writer emits and no `Date` holds: `1e16` parses finite but past Date's ±8.64e15 range (year 318870, `new Date` Invalid), `1e999` parses to Infinity, and negatives pass the guard. A hand edit or corruption that gives a saved verdict `checkedAt: 1e16` restores it with that stamp, and fullCheckPlan in src/baseline/main-watch-full.ts — `if (intervalMs !== 0 && clock < anchor.checkedAt + intervalMs) return { skip: true, … }` — then skips the hourly full check forever: main goes unverified indefinitely after every restart, and the returned `dueAt` reads as a date no clock reaches. It is the failure class the dateStamp hardening wave closed for slots.json, worktree-use.json, runner-state, team-state's markers and model-checks.json — baseline-verdicts.json's load boundary is the one the wave's call-site list (src/text/datetime.ts's dateStamp doc comment) does not yet name.

**Approach.** Route both restore paths' stamp reads through the wave's shared helper and leave the rest of the restore exactly as it is:
- src/baseline/main-baseline.ts: in restoreGreenVerdict and restoreRedVerdict, replace `typeof parsed.checkedAt === "number" ? { checkedAt: parsed.checkedAt } : {}` with a dateStamp read — `const stamp = dateStamp(parsed.checkedAt, undefined);` and carry `{ checkedAt: stamp }` only when stamp is a number — importing dateStamp from ../text/datetime.js (main-baseline.ts does not import that module yet). The fallback is `undefined`, the field's absent form, the safe direction: fullCheckPlan reads a verdict without checkedAt as due now (its own comment), so a corrupt stamp drops the entry back onto the re-check path instead of gating it out of every scheduled full check. The verdict itself — sha, green/red status, inheritedFrom, failingTests, script, failingOffenders — restores exactly as today; only the stamp is dropped. The write path (saveGreens, which stamps `Date.now()`) is unchanged: this is a load-boundary gate, as the wave's siblings are.
- src/text/datetime.ts: add the two call sites to dateStamp's doc comment's "The call sites, by the fallback each passes:" list — main-baseline.ts's restoreGreenVerdict/restoreRedVerdict (a saved verdict's `checkedAt` → undefined, the field absent, so the full check reads as due now rather than never due).
- No docs/invariants.md edit: the invariant that binds `persistBaselineVerdicts`/`baselineCache` pins the red-main excuse behavior, which is unchanged — an entry restored without its stamp still restores its verdict and still excuses its failures; the only behavior change is that a stamp no clock can reach reads as absent. If the implementer finds a pinned guarantee the load change touches, cite it in the same commit.

**Files touched.** src/baseline/main-baseline.ts, src/text/datetime.ts (doc comment only), test/main-baseline-persist.test.ts. No file shared with the waiting friction-streak entry (src/run/, src/runner/, src/ui/, docs/how-it-works.md, docs/backends.md). The fullCheckPlan consumer is not edited: its skip/due comparisons and the existing cadence pins (test/main-watch.test.ts's full-check comments and pins, test/review-precheck-green.test.ts) already cover the missing-stamp due-now path a corrupt stamp now falls onto.

**Acceptance criteria.**
- test/main-baseline-persist.test.ts pins the load boundary beside the existing persist pins: a saved green — and a saved red with its failing tests — whose `checkedAt` is `1e16`, `-1` or `1e999` restores its verdict (status, sha, the red's failing tests) with no `checkedAt` on the restored cache entry, while a stamp at Date's exact max (8.64e15) and an ordinary stamp restore with the value unchanged (the slots-wave pin shape: past-range reads as absent, exact max kept).
- A corrupt-stamp entry then reads through fullCheckPlan as due now, not skipped forever: a saved green carrying `checkedAt: 1e16` under a newer code head does not suppress the hourly full check (the existing cadence pins' shape, over the missing-stamp path they already cover).
- A baseline-verdicts.json with no corrupt stamps loads exactly as today — the in-range stamp path unchanged, so the existing persist and watch pins pass unedited.
- dateStamp's doc comment names the two restore call sites with the fallback each passes, as the wave's siblings' entries do.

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
