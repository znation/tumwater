# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Add a `tracked-and-ignored` doctor check that flags every file git tracks while an ignore rule covers it — `git ls-files -z -i -c --exclude-standard` — so a runtime artifact that slipped into version control surfaces as a standing doctor row instead of a dirty tree or an accidental re-commit (planned 2026-12-13 by the plan role; `## Planned` otherwise holds nothing — the two entries that were in flight landed as f909023d5 (the docs/feature-doctor.md pin) and eafe2ec4d (the qa QA_FLOWS widening), and neither names src/doctor/, so this entry takes src/doctor/doctor-check-names.ts, src/doctor/doctor-project-checks.ts, src/doctor/doctor.ts and the doctor check tests with no contention; no done entry adds this check — the PLANS-DONE grep for "ls-files" finds the `empty files` deletion program (checkEmptyRootFiles, the zero-byte sibling this mirrors) and init/template prose, never a tracked-but-ignored guard; no living doc enumerates the check set — `tumwater doctor --list-checks`, the help doctor stanza and shell completion all derive their names from DOCTOR_CHECK_NAMES (the constant's doc comment: the argument parser reads the names from it, and test/completion.test.ts derives the expected completion count from it), and docs/feature-doctor.md's "Check families" section lists names by example, so this entry edits no doc; no invariant names the doctor's check set, so no docs/invariants.md edit; anchors verified at eafe2ec4d — DOCTOR_CHECK_NAMES in src/doctor/doctor-check-names.ts (87 names today, `empty files` the sibling row), checkEmptyRootFiles and the CheckOutcome/okOutcome/failOutcome idiom in src/doctor/doctor-project-checks.ts, the doctorSteps table in src/doctor/doctor.ts, and the three tracked strays this guards against — models.json, .note and .role-notes/tumwater/feature.md — recorded for the bugfix role in BUGS.md `## Open` in the same change)

**Goal.** The repo has repeatedly tracked runtime artifacts: `gui.pid` (ignored after a3894e90), a `*.bak` copy (removed and ignored by 4b584abf6), 37 zero-byte files (the `empty files` check guards that class), and today `models.json`, `.note` and `.role-notes/tumwater/feature.md` (BUGS.md `## Open`). Each incident was patched ad-hoc with a .gitignore entry, but nothing detects the next one: an ignored file that stays tracked dirties the tree when a runtime rewrites it (the pi shim writes `models.json` at the worktree root), and the harness's `git add -A` re-commits it on the next change that touches it. A `tracked-and-ignored` row turns the class into a standing warning.

**Approach.** Add the name `tracked-and-ignored` to `DOCTOR_CHECK_NAMES` after `empty files` (the sibling row), implement `checkTrackedAndIgnored(root, seams)` in src/doctor/doctor-project-checks.ts beside `checkEmptyRootFiles`, and add one doctorSteps row in src/doctor/doctor.ts after the `empty files` step. The check mirrors checkEmptyRootFiles's contract: a non-checkout reads ok ("not a git checkout — no tracked files to scan"); a synchronous `spawnSync(resolvedGitBin(), ["ls-files", "-z", "-i", "-c", "--exclude-standard"])` under the same wall-clock timeout bound lists the tracked-but-ignored paths (NUL-split, so non-ASCII names survive); an empty listing reads ok; any path fails, naming up to 8 with the itemize-then-count pattern and a remediation phrase (`git rm --cached <path>` to untrack, or drop the ignore rule — the check names the paths, the operator chooses); a listing that errors fails naming the read error; it never throws. The command and its semantics are verified: `git ls-files -z -i -c --exclude-standard` lists a force-added file matching `*.pid` and nothing on today's tree. Read-only.

**Files touched.** src/doctor/doctor-check-names.ts (one name), src/doctor/doctor-project-checks.ts (the check function), src/doctor/doctor.ts (one doctorSteps row plus the import), and the check's tests in test/doctor-checks.test.ts (the file that already pins the sibling `empty files` check). No doc edit — help, completion and `--list-checks` derive from the constant, and docs/feature-doctor.md's Check-families section lists names by example; no invariants edit; no config key, no new module.

**Acceptance criteria.**

- `tumwater doctor --list-checks` includes `tracked-and-ignored`, `tumwater doctor tracked-and-ignored` is a valid target, and the shell completion for `tumwater doctor ""` offers it — all three derive from the constant, so the name's presence is the criterion.
- In a repo holding a tracked file an ignore rule covers (the test seeds one with `git add -f` beside a `*.pid` rule, the way f23930a82 swept models.json in), `tumwater doctor tracked-and-ignored` fails and names the path, and `tumwater doctor --problems` carries the row; in a repo with none — like today's tree, where the listing is empty — it prints an ok row.
- Outside a git checkout the check reads ok ("not a git checkout — ..."), a wedged git hits the timeout bound and fails naming the deadline, and an unreadable listing fails naming the read error — the checkEmptyRootFiles contract, tested through its seams.
- The report shape `DoctorReport { header, checks, routing, verdict }` and every other row are unchanged; the landed docs-feature-doctor pin still passes (it asserts the doc's quoted names are `DOCTOR_CHECK_NAMES` members — adding a name cannot break it), and test/completion.test.ts's derived count assertion passes with the new name.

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
