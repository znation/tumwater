# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Add a third on-demand doctor warn row for the backlog-corruption family the waiting entry scoped out — `duplicate open questions` (a new `checkDuplicateOpenQuestions` in src/doctor/doctor-backlog-bugs.ts beside `checkStaleQuestions`, reading the exported `duplicateOpenQuestions` from src/backlog/backlog-structure.ts — the same identity the registered live-questions-duplicates scan reads) — so `tumwater doctor` names a hand-edited or replayed QUESTIONS.md `## Open` twin the way it already names duplicated `##` headings, unarchived finished entries, stalled entries and stale questions, instead of leaving the shape to the scan's gate pass and the main watch's full check on main's tip: the waiting doctor warn-rows entry opened the bugs corner with exactly this gap — `tumwater land`'s fast-forward arm "never runs a model or a check: the operator's commit is trusted" (src/operator/operator-land.ts's header), so a twin introduced by the operator's own hand-edited commit lands untouched — and deferred this corner verbatim: "a doctor twin for that corner is a later entry if the gap proves real"; this entry is that later entry, and the gap is measured, not suspected: the scan's own header records the harm — "the answer flow is position-keyed … so two open copies of one fork get answered twice, once by the operator and once by the director's no-decision sweep, recording two decisions for one fork while `tumwater questions` lists the fork twice" (test/live-questions-duplicates.test.ts) — and records the corner's surface: "no repair pass, the scan-first rhythm the bugs corner keeps"; `duplicateOpenQuestions` has no src consumer outside its defining module (`grep -rn "duplicateOpenQuestions" src/` prints only src/backlog/backlog-structure.ts) and no role prompt block reads it — the plan role's every-run `<duplicate-plans>` block reads PLANS.md `## Planned` only (src/run/run-prompt.ts's `collectDuplicatePlansBlock`) — so the doctor row is the only on-demand surface for the shape, and the `stale questions` row names age, never duplication (planned 2026-12-20 by the plan role; standalone — no sibling series; semantically independent of the one waiting entry — its two checks land in src/doctor/doctor-backlog-plans.ts, this row's check in src/doctor/doctor-backlog-bugs.ts, a file that entry never touches — but the registration files are shared, so whichever merges second rebases on the other's insertion lines: src/doctor/doctor-check-names.ts's name array, src/doctor/doctor.ts's steps list, test/doctor.test.ts's report-name deepEqual, and test/doctor-backlog.test.ts at a region separate from that entry's pins; and docs/feature-doctor.md's count sentence is gated — test/docs-commands.test.ts's "runs N named checks" pin deepEquals DOCTOR_CHECK_NAMES.length — so whichever entry adds names second bumps it: the waiting entry's "no docs edit" claim verified docs/cli.md and docs/invariants.md but not that pin, so its implementer is gate-forced to bump it there, and this entry bumps it by one from whatever main claims at implementation time and adds the row name to the same file's Backlog health bullet; touches src/doctor/doctor-backlog-bugs.ts src/doctor/doctor-check-names.ts src/doctor/doctor.ts docs/feature-doctor.md test/doctor-backlog.test.ts test/doctor.test.ts)

**Goal.** Give `tumwater doctor` a third warn row in the backlog-corruption family — the QUESTIONS.md `## Open` twin the waiting entry deferred — so the operator, or their own agent running doctor in the edit worktree before it lands, gets the signal on demand with the step named, instead of after the scan's gate pass or the main watch reddens main's tip.

**Approach (one warn row, the exported detector the scan already reads, no new identity).**

- `src/doctor/doctor-backlog-bugs.ts`: add `checkDuplicateOpenQuestions(root)` beside `checkStaleQuestions` — `readBacklogChecked(root, "QUESTIONS.md")`, then `duplicateOpenQuestions(md)` (imported from src/backlog/backlog-structure.ts, the same export the registered scan's findings call); a warn names QUESTIONS.md, `## Open`, the first group's titles in file order (`quoteHeading` each — a `DuplicateGroup`'s `titles` are the heading texts, first = the file-order survivor) and the step (retire the extra copy — the copy the file-order survivor is not; the registered scan fails any tree the twin sits on, so the row names it on demand instead of after a gate), `andMore` for further groups; ok when the list is empty, the row's ok sentence naming the clean state (the `checkStaleQuestions` ok shape). Warn-only and the `readBacklogChecked` prologue exactly as `checkStaleQuestions` (missing file → its "no QUESTIONS.md — nothing to verify" ok outcome returned as-is; unreadable → the shared read-error warn). The `DuplicateGroup` type stays unexported — the row reads the function's result, it never names the type (the exports rule: no export without a user outside its own file).
- `src/doctor/doctor-check-names.ts`: add `"duplicate open questions"` immediately after `"stale questions"` — the two questions rows adjacent, report order — so `tumwater doctor <name>`, `--grep` and the shell completion resolve it.
- `src/doctor/doctor.ts`: register the row in the steps list immediately after `{ name: "stale questions", run: () => checkStaleQuestions(root) }`, importing `checkDuplicateOpenQuestions` beside `checkStaleQuestions` from "./doctor-backlog-bugs.js".
- `docs/feature-doctor.md`: bump the count sentence ("runs N named checks") by one from what main claims at implementation time — the gated pin — and add `duplicate open questions` to the Backlog health bullet beside `stale questions`.
- Nothing else: no POLICY_SCANS registration (a doctor row is not a scan — the scan and its test stay the merge-gate detector for the corner, the settled scan-first rhythm the bugs corner keeps); no src/backlog edit (the detector is read as exported); no src/merge edit (the repair family stays team-merge and replay-arm); no docs/cli.md or docs/invariants.md edit (both print 0 for the family's row names — `grep -n "backlog headings\|stale questions" docs/cli.md docs/invariants.md` printed nothing at this filing — and no INV pins a doctor warn row); no GUI or steering-doc edit (doctor is a CLI surface; the row is discoverable through the report, `--list-checks` and `--grep`).

**Files touched.** src/doctor/doctor-backlog-bugs.ts src/doctor/doctor-check-names.ts src/doctor/doctor.ts docs/feature-doctor.md test/doctor-backlog.test.ts test/doctor.test.ts

**Acceptance criteria.**

- Given a repo whose QUESTIONS.md `## Open` holds two questions sharing one entry key under different "(asked by …)" stamps, `tumwater doctor` prints a `duplicate open questions` warn row naming QUESTIONS.md, `## Open`, both titles in file order and the retire-the-extra-copy step; a pair of series copies sharing one part label under different titles warns the same way; a repo whose `## Open` holds one question, or two under distinct keys and part labels, prints the row's ok sentence. Pinned in test/doctor-backlog.test.ts beside the `checkStaleQuestions` pins (the `tmpdir()` rig).
- A missing QUESTIONS.md returns the shared `readBacklogChecked` missing outcome from the row as-is, and a sectionless or `## Answered`-only file reads ok — the `checkStaleQuestions` precedent, pinned.
- The row is warn, never fail — the module's warn-only rule — and an unreadable QUESTIONS.md returns the shared read-error outcome from the row, pinned.
- `tumwater doctor "duplicate open questions"` runs the named row, the name appears in `--list-checks` beside `stale questions` (the DOCTOR_CHECK_NAMES-driven output), and test/doctor.test.ts's report-name deepEqual pin gains the name at the registration position and passes — the fixture repo carries no QUESTIONS.md, so the row reads ok in the report's all-ok sweep.
- docs/feature-doctor.md's count sentence equals DOCTOR_CHECK_NAMES.length at the merge (test/docs-commands.test.ts's pin passes) and the Backlog health bullet names the row.
- The real tree passes at the change's merge: on a clean checkout the row prints its ok sentence (this repo's QUESTIONS.md `## Open` holds `_None yet._`, no `### ` entry — re-checked at implementation time), and the doctor test files pass.

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js doctor-backlog doctor` from the built tree — confirm its "running N file(s)" line names test/doctor-backlog.test.ts and test/doctor.test.ts — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations docs-commands exports) and the exports filter (the one new export has users in src/doctor/doctor.ts and test/doctor-backlog.test.ts). Re-read the steps list, DOCTOR_CHECK_NAMES order, the `checkStaleQuestions` pins and the feature-doctor count sentence at implementation time because main moves during a filing day — and if the waiting doctor warn-rows entry merges first, its two names, its count bump and its steps-list rows are already in the files this entry touches.

### Give the three position-keyed answer surfaces without a seen-title guard — `tumwater questions answer <n> "<decision>"`, its `--file <path>` and lone `-` stdin form, and `tumwater paseo control --action answer` — an optional `--expect-title <title>` flag threaded into `tryAnswerQuestion`'s existing `expectedTitle` parameter, so an answer whose position now holds another question refuses with the shared `moved` sentence instead of recording the decision on the wrong fork: the guard already sits in the answer core (`tryAnswerQuestion`'s `expectedTitle`, the `moved` outcome, `answerRefusalMessage`'s `question <n> is now "<title>" — the list changed while you edited; nothing changed`) and three surfaces already enforce it — the bare editor form (`answerFromEditor` passes the title it read itself), the dashboard's question drawer (`handleQuestionAnswer` passes the request's title) and ACP's `/answer` (`recordQuestionAnswer`'s expectedTitle — "expecting the title the list showed so a list that moved since `/questions` refuses", src/acp/acp-commands.ts) — while the inline form, `--file`, stdin and `paseo control` answer position `n` whatever it now holds, and the confirmation line `answered question <n>: <title> — moved to ## Answered` prints the wrong title only after the write has landed: the wrong fork closes with the operator's decision, the wrong asker's role wakes and the fork the caller meant stays open. The window is real on every answering surface — the `## Open` list shifts whenever any surface answers an earlier entry (the dashboard, the editor form, ACP, the Paseo question card, the director's no-decision sweep while `autoDecide` is on) — and the README's steering method 3 is `tumwater questions answer <n> "<text>"`, "records your answer and wakes the role that asked", run by the operator's own agent (the primary steering path) from the list it read. Control's own header claims the parity the flag closes — "commit QUESTIONS.md the way `tumwater questions answer` and ACP's `/answer` do" (src/paseo/paseo-control.ts's answerResult) — while ACP's `/answer` carries the title and control's does not (planned 2026-12-20 by the plan role; standalone — no sibling series; independent of the waiting questions doctor-row entry, which takes src/doctor/doctor-backlog-bugs.ts, src/doctor/doctor-check-names.ts, src/doctor/doctor.ts, docs/feature-doctor.md, test/doctor-backlog.test.ts and test/doctor.test.ts and none of this entry's files; touches src/cli/cli-question-commands.ts src/cli/cli-paseo.ts src/paseo/paseo-control.ts src/cli/cli-help-text.ts docs/cli.md test/cli-question-commands.test.ts test/cli-questions-strictness.test.ts test/paseo-control.test.ts test/docs-cli-questions.test.ts test/docs-cli-paseo.test.ts)

**Goal.** Give the answer surfaces that lack the guard the seen-title guard the editor form, the dashboard and ACP's `/answer` already carry, so a caller that saw the list can pin its answer to the question it saw: a `--expect-title` mismatch refuses with the shared `moved` sentence and writes nothing, while the flag stays optional — every existing caller, script and the Paseo plugin's current argv works unchanged.

**Approach (one optional flag on the three unguarded surfaces, the core guard they already reach, no new mechanism).**

- src/cli/cli-question-commands.ts: add an `--expect-title <title>` arm to the questions scan beside the `--file` arm (the same `rejectRepeatFlag` + value shape; an empty value refuses naming the fix, the `--grep` precedent), valid on the three unguarded answer flows: the inline `answer <n> "<decision>"` (`answerFromDecision` → `answerQuestion`), `--file <path>` (`answerFromFile`) and the lone `-` stdin decision. `answerQuestion`/`answerQuestionFromText` gain the optional expected-title parameter and pass it to `tryAnswerQuestion`'s existing `expectedTitle`; the editor flow keeps passing the title it read itself and refuses the flag (it checks its own — the "only applies" sentence names the decision and `--file` forms). The listing forms (`questions`, `--show`, `--answered`) refuse it with the file's existing "only applies to questions answer" shape.
- src/cli/cli-paseo.ts + src/paseo/paseo-control.ts: `--expect-title <title>` joins the answer action's `--question`/`--decision` pair — the "--question and --decision only apply to --action answer" refusal gains the name — and `runPaseoControlAction` gains the optional expected-title parameter `answerResult` passes to `tryAnswerQuestion`; a mismatch answers `ok: false` with the same `answerRefusalMessage` moved sentence the other surfaces return as data. No flag, today's behavior — the plugin's current argv is valid before and after.
- The refusal sentence stays byte-identical: `question <n> is now "<title>" — the list changed while you edited; nothing changed` is the shared contract `answerRefusalMessage`'s header names ("both surfaces say the same thing"), pinned across the CLI, dashboard and control suites — the inline form's operator gets the sentence the editor form's does.
- src/cli/cli-help-text.ts: `[--expect-title <title>]` on the inline and `--file` answer usage lines (the bare editor line stays without it) and on the `paseo control` stanza's answer flag pair.
- docs/cli.md: the "Answer open questions" row's answer-form sentence and the "Answer the Paseo plugin" row's control sentence name the flag, the title it compares (the entry's title as `tumwater questions` lists it) and the refusal it buys; test/docs-cli-questions.test.ts and test/docs-cli-paseo.test.ts pin the new claim the way they pin the rest of those rows.
- Nothing else: no `tryAnswerQuestion` core change (the `moved` arm, the lock and the in-lock title comparison are as the editor entry landed them); no change to the answered confirmation line or the `--json` payload; no change to the guarded surfaces (editor, dashboard, ACP `/answer`); the no-decision sweep's prompt-driven answering is the director's own bookkeeping and stays out; the Paseo plugin's question card passing the title it displays (paseo-plugin/server/control.ts's `controlArgs` and client/cards.tsx's answer request) is the follow-up entry once this flag merges — the plugin is its own package and its argv is valid before and after, so nothing breaks in between (out of scope here, recorded so the follow-up is not re-planned).

**Files touched.** src/cli/cli-question-commands.ts src/cli/cli-paseo.ts src/paseo/paseo-control.ts src/cli/cli-help-text.ts docs/cli.md test/cli-question-commands.test.ts test/cli-questions-strictness.test.ts test/paseo-control.test.ts test/docs-cli-questions.test.ts test/docs-cli-paseo.test.ts

**Acceptance criteria.**

- Given QUESTIONS.md with two open questions, `tumwater questions answer 1 "ship it" --expect-title "<the second question's title>"` exits 1 with `question 1 is now "<the first question's title>" — the list changed while you edited; nothing changed`, QUESTIONS.md stays byte-identical and no operator commit lands; the same command with the matching title answers question 1 — moved to ## Answered with the dated decision, committed as `tumwater(operator): Answer question: <title>`. Pinned in test/cli-question-commands.test.ts.
- The `--file <path>` and lone-`-` stdin forms carry the same two arms — mismatch refuses with the same sentence and leaves the file untouched, match answers with the decision's lines kept — pinned in test/cli-question-commands.test.ts.
- `--expect-title` on a listing form (`questions`, `--show`, `--answered`) or on the bare editor form refuses with an "only applies" sentence and writes nothing; an empty value refuses naming the fix; the editor form's own moved guard, the dashboard's and ACP's guards behave exactly as before — their existing tests pass unchanged, and test/cli-questions-strictness.test.ts gains the refusal cases.
- `tumwater paseo control --contract <n> --cwd <dir> --action answer --question 1 --decision "ship it" --expect-title "<the other question's title>"` answers `ok: false` with the moved sentence and leaves QUESTIONS.md untouched; with the matching title it answers `ok: true` with the answered sentence; without the flag it behaves as today — pinned in test/paseo-control.test.ts.
- `tumwater help` shows the flag on the two answer forms and the control stanza; the completion spec's `questions` subcommand list stays `["answer"]` (test/completion.test.ts); docs-commands passes (the flag adds no command name).
- The real tree passes at the change's merge: the questions, paseo-control and docs-cli suites green, and a clean checkout's `tumwater questions answer 1 "x"` (no flag) behaves as today.

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js cli-question-commands cli-questions-strictness paseo-control docs-cli-questions docs-cli-paseo completion docs-commands exports` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations). The flag parse, the scan's `--file` arm and the answer flows' signatures are re-read at implementation time because main moves during a filing day — and the waiting questions doctor-row entry takes no file this entry touches, so the two merge in either order.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (feature role): PLANS.md's `## Planned` holds the dashboard report/Usage
  payload-to-render entry twice — two byte-identical copies (the second sat directly after
  the failures entry this run moved to `## Done`, so the twins are now adjacent). The twin
  arrived with the bc7268454 merge: the plan run rebuilt PLANS.md from main's tip — which
  carried 4ee93574's report entry — from a base predating it, so the commit re-added a
  heading main already held and the merge kept both (the shape the 2026-12-15 plan note
  below records for 09d53a520). No gate reads for duplicate headings inside PLANS.md:
  live-archive-duplicates compares live sections against PLANS-DONE.md, and the archive
  holds neither copy (the entry is unbuilt), so main stays green while the claim queue
  offers the same entry twice — two feature runs could both build
  test/gui-client-report-payload.test.ts. Recorded for the plan/steward/clean roles per
  their lanes (the ci and plan retirement notes are the precedent: delete the live twin,
  the Needs-review note leaves with the copy). The feature role left both copies untouched
  this run — one entry per run — and built only the failures entry.

- 2026-12-15 (ci role): closed — retired the merge-duplicate `## Planned` copy of the report
  --failures keys-only field-list check: feature 7286eb54 built it and archived the done-stamped
  record in PLANS-DONE.md, but the 5bfac2da rebuild of PLANS.md re-inserted the heading, leaving
  a live twin whose finishedKey matched the archive and reddening
  test/live-archive-duplicates.test.ts at main's tip; feature 0e9f56d8 flagged the copy Needs
  review asking for exactly this retirement. Deleted, not moved to `## Done` (readdedHeadings
  would re-paste the heading into the archive); the Needs-review note leaves with the copy, no
  entry's `requires` clause named it, and no src/test/docs file cites the title, so the archived
  done copy is the record plans-citations resolves against.

- 2026-12-15 (plan role): split Review as a run part 2b/5 into parts 2c/5 (the delegated start:
  the drain still starts each review but runs it on the author runner's `reviewRun` arm, the fix
  landing moves to the renamed pipeline slot, the restart review split goes) and part 2d/5 (the
  scheduling pass starts owed review runs — ownership, priority, holds, the cross-poll claim, the
  VERIFY_TIER permit, the admit bypass — and the drain stops starting reviews) per feature's
  too-large flag on the combined cutover; the flag's atomicity constraint (no intermediate state
  double-runs or starves reviews) keeps 2d/5 behind 2c/5, and parts 3/5 and 4/5's `requires`
  clauses now name part 2d/5, the last part of the cutover. The Needs-review note leaves with the
  split, and the flagged 2b/5 heading goes with it — the halves carry the split body under fresh
  letters: seriesPart's token regex is `[0-9]+[a-z]?` (`2b-i` would parse to no ref), and
  duplicatePlanFinding's part-key arm reads a re-minted label (`2b` again, over new text) as a
  same-part duplicate of the entry still in main's file, so the halves took `2c`/`2d`.
- 2026-12-15 (plan role): closed — retired the stale merge-duplicate `## Planned` copy of the stalled-tool kill docs entry: the feature role flagged it as a plan defect (1eddff5e5) — e7ba1c3a6 built every touch its heading lists, PLANS-DONE.md's `## Done` holds the done-stamped record at its top, and the live copy was re-inserted by 09d53a520 from a pre-move base (another instance of the plan role rebuilding PLANS.md from a main snapshot that main had since moved past), reddening test/live-archive-duplicates.test.ts at main's tip. Deleted-only per the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already carries it, so moving the copy would re-paste the heading); the Needs-review note leaves with the copy, no entry's `requires` clause named it, and plans-citations still resolves against the archived done copy.

- 2026-12-15 (plan role): split Review as a run part 2/5 into parts 2a/5 and 2b/5 per
  feature-2's too-large flag (8c1bfecb): the flagged entry bundled the atomic drain-stop /
  run-start cutover with the new review-run mechanism across 16 src files and five
  subsystems. 2a/5 is the mechanism in isolation (the runner pipeline's review arm,
  `reviewing` on RunnerState, the event kind/commit fields, outcome isolation, the role-card
  label) with the drain still starting every review — no behavior change; 2b/5 is the
  cutover (scheduling ownership/priority/holds, the drain stops starting reviews, the slot
  rename, the restart split) and names 2a/5 as its prerequisite, per the flag's constraint
  that the drain-stop and run-start halves land together. The part tokens stay lettered
  (backlog-parts.ts supports a `2a` token and matches series + token), so the series keeps
  its /5 shape against the archived part 1/5 done record; parts 3/5 and 4/5's `requires`
  clauses now name part 2b/5 (3/5 deletes the `postReview` slot the cutover renames; 4/5's
  `reviewing` state only occurs once review runs start). The Needs-review note is removed
  with this split.

- 2026-12-15 (plan role): closed — retired the merge-duplicate `## Planned` copies of the Review
  as a run series: main carried two copies of each of parts 2/5–5/5, and a part 1/5 copy beside
  its archived done record (e57745b7 built the entry and archived it, moving only its claimed
  copy), whose finishedKey matched the archive's non-retired record and reddened
  test/live-archive-duplicates.test.ts. The second copy of each of parts 2/5–5/5 moved to
  PLANS-DONE.md ## Done with a `retired 2026-12-15 by the plan role` stamp and `duplicate of`
  evidence; the part 1/5 twin is deleted, not moved (the archive already carries its done record
  under the same finishedKey, so moving it would re-paste the heading). Part 2/5's `requires
  Review as a run part 1/5 landed` now resolves against the archived done record.

- 2026-12-15 (plan role): closed — retired the orphaned live copy of the Glossary-table sync
  entry: the feature role built it and merged it (4f907f50e), archiving the done record in
  PLANS-DONE.md ## Done, but its parent (ca15f5372) held the entry twice under `## Planned` — a
  concurrent-merge race — and the feature moved only the claimed copy. The surviving twin was
  byte-identical to the archived record minus the Done stamp, and its finishedKey matched the
  archived heading, so test/live-archive-duplicates.test.ts failed at main's tip. Deleted-only per
  the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already
  carries it, so moving the copy would re-paste the heading); no src/test comment cites the title,
  and plans-citations resolves against the archived done copy.

- 2026-12-15 (clean role): retired the merge-duplicate `## Planned` copy of the glossary-table
  sync plan: feature 4f907f50 built it and archived the done-stamped copy in PLANS-DONE.md, while
  an identical unstamped copy stayed live under `## Planned` (the parent ca15f537 held two copies;
  the feature commit deleted one and archived the other, leaving the first), reddening
  test/live-archive-duplicates.test.ts on main. The live copy is deleted, not moved to `## Done`
  (readdedHeadings would re-paste the heading into the archive); it is byte-identical to the
  archive copy apart from the done stamp, carries no defect note, and no src/test/docs/plans/scripts
  file cites the title, so plans-citations still resolves against the archived copy.

- 2026-12-14 (steward role): closed — retired the merge-duplicate `## Planned` copy of the
  design-doc status-clause scan: wholly built on main (5351d0b6c; test/design-doc-headers.test.ts
  exists) and the done-stamped copy is archived in PLANS-DONE.md. The live copy is deleted, not
  moved to `## Done` (readdedHeadings would re-paste the heading into the archive), and no src/test
  comment cites the title, so plans-citations still resolves. Third instance of the plan role
  re-adding an archived entry from a stale base; the feature's Needs-review note asked for exactly
  this retirement.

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

- 2026-12-15 (bugfix role): BUGS.md's "A landed reviewer fix is queued for its own post-merge
  review under the original change's summary" closed — `settleMergedReviewerFix` now re-queues a
  landed fix under its own claims (the fix commit's subject and body as the entry's summary and
  body, plus a `repairs` field naming the reviewed commit), `commitReviewerFix` takes its
  subject's first reason from a rejection's findings only, and `buildReviewPrompt`'s preamble
  tells the reviewer a repair is judged against its own claims. Part 3/5's settle step ("queue the
  fix's own review, as `settleMergedReviewerFix` does today") must carry the same rule when it
  re-implements the settle outside the deleted landing path — recorded for the plan role per the
  bug's fix sketch, which names this fold.
- 2026-12-16 (feature role): Built the /api/diff payload-to-render entry — new
  test/gui-client-diff-payload.test.ts, test-only, no src or shared file edited. Two corrections
  to the entry's claims, both verified during the build: (1) the overlaps seed needed a third
  overlap under a subdirectory (qa+bugfix appending to docs/guide.md) because the pin's two
  top-level rows serve no directories, so pendingOverlapDirs is empty and the Folder picker is
  omitted — the acceptance criterion "the Folder picker offering the served directories" is only
  exercisable with a nested path; (2) the drift-check claim that no server pin names the roster's
  `state` is wrong: test/gui-endpoints.test.ts's fresh-repo degradation test asserts
  `r.state === "no-base"` on the served team document, so dropping `state` from collectTeamChanges
  reddens that pin too. The `branch` drift (the criterion's other option) ran as written:
  dropping `branch` from the team collector reddened only the new file while gui-endpoints and
  gui-client-pending stayed green (185/185 across the three suites after restoring).
- 2026-12-16 (feature role): Built the stop-schedule payload-to-render entry — new
  test/gui-client-stop-schedule-payload.test.ts, test-only, no src or existing test edited. One
  correction to the entry's rig claim, verified during the build: the plan's "openPopover
  stand-in" cannot be injected — the shared-operator region in the eight-region chain declares
  openPopover as a function declaration, and a function declaration in the rig's scope shadows
  any injected parameter of the same name (verified with node). What was built instead: the real
  openPopover over a document.createElement stand-in answering { querySelector: () => null } and
  a stopwrap slot stand-in whose appendChild record is the openStopMenu → openPopover("stopwrap")
  call's evidence — the menu-opener arm asserts that record. All six drift checks ran as written
  (client- and server-side renames of inSeconds and cancel, the path string, sendRequestResult's
  message — each confirmed red on the new file and restored byte-identical); for the message
  rename the cancel arm stays green by design — handleStopSchedule's cancel branch sends its own
  sendJson, not sendRequestResult — and with the served-document pin updated to the drifted
  shape the answer-back flash assertion is what reddens.
- 2026-12-19 (clean role): the fakes catalog's pin covers 3 of its 12 modules —
  test/fakes-catalog.test.ts exercises only transient, time and log; process.ts has never been
  pinned there (it rides test/fixtures/doctor-fixtures.ts into the doctor tests), and the model
  shims, gh, command runner, fake-res and session-record are exercised through their consumer
  tests. The confirm-families guidance fragment (landed 05a6ba364) and the catalog test's header
  both claimed the pin covered every module; the clean role reworded both to name what the pin
  covers. For coverage: extending the catalog pin to the remaining nine modules — one contract
  test each, per the fragment's grow-the-family rule — is the open gap; the 2026-10-04 landing
  (8bce70cb1) shipped process.ts unpinned from the start.
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
