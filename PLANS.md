# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Pin docs/feature-doctor.md's machine-checkable claims — the "Check families" section's example check names (each of the ~40 names the section lists by example must be a real `DOCTOR_CHECK_NAMES` member, so a renamed or removed check breaks the test instead of silently stale-ing the doc) and the `DoctorReport { header, checks, routing, verdict }` shape `runDoctor` composes from the ordered `doctorSteps` table — to the code that emits them, in a new test/docs-feature-doctor.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/cli.md's "Read a kept patch" row plus new test/docs-cli-salvage.test.ts and test/docs-cli-salvage-mutate.test.ts, and docs/how-it-works.md's "The backlog files" section plus a new test/docs-how-it-works-backlog-files.test.ts, so this entry takes docs/feature-doctor.md and a new test/docs-feature-doctor.test.ts and shares no file with any waiting change; no done entry pins this doc — the PLANS-DONE grep for "feature-doctor" finds only the feature entries that added its prose, never a parity test, and the test-dir grep for "Check families" and for a feature-doctor parity pin finds none; the only test reading this doc is test/docs-commands.test.ts, which pins the claimed check count, the "Config keys it reads" list and the `--only` absence but never the Check-families check names or the DoctorReport shape — its doctor-check-name scan catches only names quoted right after `doctor`, and the Check-families section lists its names in bullets — and test/doctor.test.ts, test/cli-doctor-follow.test.ts and the repair-flag tests pin the command's behavior without reading the doc, a grep for `feature-doctor` across them finding none — so this entry reads the doc and measures each claim against the emitting code, the family's pattern; anchors verified at aa3b1bebb — `DOCTOR_CHECK_NAMES` (87 entries) in src/doctor/doctor-check-names.ts, the `DoctorReport` interface in src/doctor/doctor-checks.ts, `runDoctor` and the private `doctorSteps` table in src/doctor/doctor.ts, `renderDoctor`/`renderDoctorProblems` in src/doctor/doctor-render.ts, and the existing partial pin in test/docs-commands.test.ts)

**Goal.** docs/feature-doctor.md is the one living (non-banner) doc surface left without a comprehensive pin. It is the operator's guide to the audit command, and its "Check families" section names roughly forty example check names while its Summary claims the `DoctorReport` shape — but neither has ever been measured against the code that emits them. test/docs-commands.test.ts pins only the check count, the config-key list and the `--only` absence, and the doctor behavior tests pin the command without reading the doc, so a renamed or removed check, or a changed report shape, would stale the doc silently.

**Approach.** Add test/docs-feature-doctor.test.ts following the pattern test/docs-cli-questions.test.ts and test/docs-backends-codex.test.ts use: read docs/feature-doctor.md, slice the "Check families" section and the Summary's report-shape sentence, and measure each machine-checkable claim against the code that emits it. Every backticked check name in the "Check families" bullets must be a member of `DOCTOR_CHECK_NAMES` — the section names them by example rather than enumerating, so a name the code does not hold is drift — and the Summary's `DoctorReport { header, checks, routing, verdict }` claim must match the `DoctorReport` interface's own fields. Every expected value is derived from the code's own exports (`DOCTOR_CHECK_NAMES`, the `DoctorReport` interface), never from what the command printed. Correct any claim the measurement finds drifted — the code being the contract — in the doc's body text only. Do not re-pin the check count, the config-key list or the `--only` absence test/docs-commands.test.ts already pins, and do not measure the exit-code, problems-only or repair-flag-refusal behavior the doctor behavior tests already assert.

**Files touched.** A new test/docs-feature-doctor.test.ts; docs/feature-doctor.md only where a claim measures as drifted. Every emitter the doc names is already exported (`DOCTOR_CHECK_NAMES` in src/doctor/doctor-check-names.ts, the `DoctorReport` interface in src/doctor/doctor-checks.ts, `runDoctor` in src/doctor/doctor.ts), so no export keyword is expected; add at most one only if a measurement finds a private seam the test needs. No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test -- docs-feature-doctor.test.ts` passes offline: every "Check families" example check name the doc lists is asserted to be a `DOCTOR_CHECK_NAMES` member, and the Summary's report-shape claim is asserted against the `DoctorReport` interface — renaming or removing a check the doc names, or changing the report's field set, makes this test fail, naming the doc's claim.
- Every expected value comes from the code's own exports (`DOCTOR_CHECK_NAMES`, the `DoctorReport` interface), never from what the command printed.
- The test does not re-pin the check count, the config-key list or the `--only` absence test/docs-commands.test.ts already pins, and does not re-assert the exit-code, problems-only or repair-flag-refusal behavior the doctor behavior tests already cover.
- docs/feature-doctor.md changes only in drifted claims on this doc; every other doc file, every other row of docs/cli.md, and docs/invariants.md (no invariant names the doctor feature doc) are untouched, and the entry adds a pin test only.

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
