# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/how-it-works.md's "Prompts" section's role-notes/lessons machine-checkable claims — the two notes paths, the two standing alert keys `role-notes-truncated`/`role-lessons-over-cap`, the two `tumwater status --json` array fields, the doctor `role notes` row, and the `task: N of 4096 chars` prefill wording — to the code that emits them, in a new test/docs-how-it-works-prompts.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the in-flight Subtract entry takes src/merge, src/review, src/runner files, comment-only edits elsewhere, and four behavior test files; the pending Interruptions pin (feature-2 branch) takes a new test/docs-how-it-works-interruptions.test.ts and docs/how-it-works.md's Interruptions section only; no done entry pins this section's claims — the done 2026-12-07 numeric pin in test/docs-how-it-works.test.ts covers the cap FIGURES (4 KB note, 12 lessons, 300 bytes, 2 KB store) this entry deliberately leaves out, test/docs-commands.test.ts covers command and doctor-row names generally but not `role notes`, and the PLANS-DONE grep for `roleNotesOverCap`, `state/notes` and `4096 bytes` finds behavior and dashboard entries, never a doc pin; anchors verified at 927ed703 — `roleNotesPath`/`roleLessonsPath` (src/paths.ts), the alert keys in the standing doctor-twins list (src/ui/team-alert-standings.ts), `"role notes"` in src/doctor/doctor-check-names.ts wired to `checkRoleNotes` (src/doctor/doctor.ts, src/doctor/doctor-role-notes.ts), `roleNotesOverCap`/`roleLessonsOverCap` on the payload type (src/status/status-types.ts) emitted in src/ui/status-payload.ts, and the `task: <n> of <cap> chars` line built from `CUSTOM_TASK_MAX_CHARS` (src/config/config-schema.ts) in src/roles/role-render.ts; touches a new test/docs-how-it-works-prompts.test.ts and docs/how-it-works.md's Prompts section only where a claim measures as drifted)

**Goal.** The "Prompts" section of docs/how-it-works.md is the operator's map of where a role's
notes and lessons live and how their over-cap state surfaces: two paths on disk, two standing
amber alert keys, two `tumwater status --json` array fields, a `tumwater doctor` row name, and the
`task: N of 4096 chars` usage line custom roles see. Scripts read the JSON fields and the alert
keys; operators read the paths and row name. Nothing today ties these to the code that emits them:
no test slices the section, the behavior tests (test/status-role-notes.test.ts, test/role-lessons.
test.ts, test/notes-cli.test.ts, test/team-alerts.test.ts) pin the code without reading the doc,
and the done numeric pin covers only the cap figures, not these names. A moved notes directory, a
renamed alert key, or a renamed status field can leave the section naming what no longer exists.

**Approach.** New test/docs-how-it-works-prompts.test.ts following
test/docs-how-it-works-merge-pipeline.test.ts's pattern: read docs/how-it-works.md, slice the
section from its `## Prompts` heading to the next `##` heading (guarding that the slice is
non-empty so a moved heading fails the file, not silently passes), and assert each machine-checkable
claim below against the code that emits it, importing the constant or function — no re-derived
literals:

1. The paths `.tumwater/state/notes/<role>.md` and `.tumwater/state/notes/lessons/<role>.md` the
   section names are what `roleNotesPath`/`roleLessonsPath` (src/paths.ts) build under a fixture
   root — compare the joined tails, so a changed directory name or join fails.
2. The alert keys `role-notes-truncated` and `role-lessons-over-cap` the section quotes are
   entries of the standing doctor-twins key list (src/ui/team-alert-standings.ts).
3. The doctor row name "role notes" exists as a check name (src/doctor/doctor-check-names.ts) and
   is wired in src/doctor/doctor.ts to `checkRoleNotes` (src/doctor/doctor-role-notes.ts).
4. The status fields `roleNotesOverCap` and `roleLessonsOverCap` are fields of the status payload
   type (src/status/status-types.ts) and the payload emits them (src/ui/status-payload.ts); the
   section's `{ role, bytes, lessons }` shape describes the lessons entries the reader returns —
   measure the shape against the type and correct whichever side drifted, the code being the
   contract.
5. The `task: N of 4096 chars` line the section quotes is the form src/roles/role-render.ts
   builds, and the section's "4096-character prefill cap" equals `CUSTOM_TASK_MAX_CHARS`
   (src/config/config-schema.ts) — assert the doc's figure against the imported constant.

Out of scope, deliberately: the cap figures (4 KB note cap, 12 lessons, 300 bytes each, 2 KB
store) — the done 2026-12-07 numeric pin in test/docs-how-it-works.test.ts already pins them;
the `tumwater-notes` example output lines, `tumwater principles`, and the `tumwater-team`
behavior the section describes — their own CLI test files pin them; and docs/how-it-works.md's
"More controls" section (including its `principles: N of 4000 chars` line) — a separate surface,
not this entry's.

**Files touched.** A new test/docs-how-it-works-prompts.test.ts, and docs/how-it-works.md's
Prompts section only where a claim measures as drifted. No src file changes unless a measurement
shows a doc claim the code cannot back.

**Acceptance criteria.**
- Running the project's check passes the new file: every claim the section states about the notes
  paths, the two alert keys, the doctor row, the two status fields, and the task-prefill wording
  matches what the code emits today, with any drifted claim corrected in the doc to the code's
  current wording.
- The test bites on renames: changing a path builder's directory name, an alert key, the check
  name, a payload field, or `CUSTOM_TASK_MAX_CHARS`'s value fails this file — the assertions read
  the doc's text and compare against the imported constant or function output, never a pasted
  literal.
- docs/invariants.md is untouched — the entry changes no guarantee, only adds a pin test — and no
  src logic changes.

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
