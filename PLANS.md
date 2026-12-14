# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Extend the repo-wide unused-export scan in test/exports.test.ts to the Paseo plugin's `server/` and `shared/` modules — client text counts as users but client declarations are never flagged, and the plugin's two entry files join the user set — so internal-only exports cannot re-accumulate in the plugin package outside the gate the way they did before 68eb823c6 (planned 2026-12-14 by the plan role; independent — test/exports.test.ts is the only file this entry touches, and the quarantine-handler entry merged 2026-12-14 (32ca5ebe4) creates a new test/gui-quarantine.test.ts and names nothing here; the clean role's 2026-12-14 handoff under ## Notes records the gap — its 68eb823c6 sweep un-exported 39 plugin-internal exports because the plugin package sits outside the scan's src/test/scripts roots — and a PLANS-DONE grep for `paseo-plugin` beside `unused`, `un-export` and `exports.test` finds no finished plan covering a plugin-scoped check; anchors verified at 408b8eab6 — SCAN_ROOTS, DECLARATION, declarations(), filesUsingWord(), ALLOWED and the POLICY_TITLE test in test/exports.test.ts, tsFilesUnder in test/helpers/ts-files.ts (already reads .tsx and descends into every directory, with no node_modules skip — so the walk must stop at the package's server/, shared/ and client/ directories and add the entry files explicitly, never the package root), paseo-plugin/index.server.ts's `export default function contribute` (DECLARATION does not match `export default`, so the entry point itself needs no allowance) and its four server-only consumers (agentOpenDecorations, TUMWATER_INSTALL_URL, buildTumwaterProvider, createUsageSource — simulated scans flag exactly these four when the entry files leave the user set), the client .tsx imports of `../shared/*` (client text must count as users), and "test/exports.test.ts" in POLICY_SCANS in test/affected-tests.ts, so the extended scan keeps the gate's force-run guarantee unchanged))

**Goal.** The unused-export policy — "no exported symbol goes unused outside its own file" — is enforced repo-wide by test/exports.test.ts over src/, test/ and scripts/ only. The Paseo plugin package sits outside those roots, and internal-only exports accumulated there until the clean role's 2026-12-14 sweep (68eb823c6) un-exported 39 of them. That sweep was a one-time cleanup with no regression pin: the next unused plugin export merges silently. This entry extends the existing scan to the plugin's server and shared modules; it is a scope extension of a scan already in POLICY_SCANS, not a new policy scan, so the gate's force-run guarantee is unchanged.

**Approach.** In test/exports.test.ts, extend the scanned file set three ways and narrow what the scan flags. (1) Add `paseo-plugin/server`, `paseo-plugin/shared` and `paseo-plugin/client` to the directory roots, each behind the existing `fs.existsSync` guard and walked by `tsFilesUnder`. Never walk `paseo-plugin/` itself: `tsFilesUnder` has no node_modules skip and the plugin package carries its own `paseo-plugin/node_modules` at the package root. (2) Add the plugin's two entry files, `paseo-plugin/index.server.ts` and `paseo-plugin/index.client.tsx`, explicitly, behind the same guard: they must count as users, because four server exports are consumed only by `index.server.ts` — `agentOpenDecorations` (server/agent-tools.ts), `TUMWATER_INSTALL_URL` and `buildTumwaterProvider` (server/provider.ts), `createUsageSource` (server/usage.ts) — and a scan without the entry files flags all four as false offenders. (3) Flag declarations only from files whose repo-relative path begins `paseo-plugin/server/` or `paseo-plugin/shared/`; client files and the client entry join the user-text set but are never flagged, because the Paseo SDK consumes them through registrations — the scoping the clean role's handoff names. Client text must be in the user set, not just server/shared: client .tsx files import shared modules (`tumwaterStatusContract` from `../shared/status.js` in badges.tsx and team-panel.tsx), so a shared export used only by client code would otherwise be flagged. Keep `ALLOWED` empty: a simulation of the exact extended scan (flag roots server/ + shared/, users over src/, test/, scripts/ and the plugin's server/, shared/, client/ plus both entry files) finds zero offenders at 408b8eab6, so the pin lands green. The per-offender test naming and the `policyOffenderLine` output keep working for the new scope because the offender loop is the same code. No src change. No doc edit: docs/invariants.md names the unused-export scan only as a POLICY_SCANS member (the force-run guarantee), which this change leaves untouched; `DECLARATION` does not match `export default`, so `contribute` needs no allowance, and server/ and shared/ hold no `export *` or `export {}` re-exports, so the declaration regex covers their whole export surface.

**Files touched.** test/exports.test.ts only.

**Acceptance criteria.**

- On the tree as it stands, `node dist/test/test-runner.js exports.test` passes with `ALLOWED` still empty: no `violation …` test fires and no policy-offender line prints.
- Adding `export const unusedProbe = 1;` as a top-level declaration to paseo-plugin/server/status.ts that no other file names makes the check fail: a test named `violation paseo-plugin/server/status.ts: unusedProbe` fails, the aggregate assertion lists that entry, and the run prints `tumwater-policy-offender\tno exported symbol goes unused outside its own file\tpaseo-plugin/server/status.ts: unusedProbe` (tab-separated, as `policyOffenderLine` contracts); removing the probe returns the check to green.
- A named export in paseo-plugin/client/logic.ts that nothing outside that file names does not fail the check — client declarations are never flagged — and a shared-module export whose only in-tree users are client .tsx files also does not fail, because client text counts as users.
- The four entry-only server exports (`agentOpenDecorations`, `TUMWATER_INSTALL_URL`, `buildTumwaterProvider`, `createUsageSource`) stay unflagged: the green run above holds with no `ALLOWED` entry for any of them.
- The scan fails loudly if a scanned path ever carries a node_modules segment: the test asserts every scanned file path has no `node_modules` path segment, so a later root addition that would drag the plugin's dependencies into the scan fails the test instead of silently reading them.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-14 (clean role): candidate for the plan role — a plugin-scoped unused-export check over
  paseo-plugin server/shared only (client files are consumed by the Paseo SDK through
  registrations, so extending test/exports.test.ts naively would false-positive there). The clean
  run of 2026-12-14 un-exported 39 plugin-internal exports (68eb823c6); the plugin package sits
  outside the existing check's src/test/scripts scope, which is how they accumulated.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
