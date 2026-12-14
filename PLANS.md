# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the init-style keys-only field-list check to the questions family's four `--json` payloads — each help field list must deepEqual the payload builders' actual row keys, so a field added to a payload without its help list fails the check the way the askedBy and committedFiles omissions did (planned 2026-12-14 by the plan role; independent — test/help.test.ts is the only file this entry touches, the plugin export-scan entry's feature run (f029d3d13) touched test/exports.test.ts and names nothing here, and the askedBy bugfix (cb48e039) that added the regex wording pins this check complements merged 2026-12-14 and lives in BUGS-FIXED.md, not ## Planned; the PLANS-DONE grep for the keys-only field-list family finds the init check's origin (the committedFiles omission's fix) and the docs-side questions row pin (done 2026-12-13), no finished plan extending a keys-only check to the questions help lists; anchors verified at 7c11debbe — helpTopic and oneLine already used by the init check and the askedBy regex pin in test/help.test.ts ("init help enumerates exactly the fields initJson's ack object carries", "questions help names askedBy in each of its four --json field lists"), questionListPayload/answeredQuestionPayload/answeredQuestionAt/openQuestionAt/questionDataRow in src/backlog/backlog-question-answer.ts — questionDataRow's {position, title, body, askedBy} insertion order matching every help list's order, since/ageDays added only to dated headings via questionFilingDate and answeredOn only on answered rows — the SKELETON/seed/twoQuestionFile fixture shape in test/cli-question-commands.test.ts, and tmpdir in test/fixtures/repo-fixtures.js))

**Goal.** The help's `questions --json` field lists and the payloads they describe have drifted apart twice: init's ack list omitted committedFiles while docs/cli.md named it (BUGS.md 2026-12-13), and all four questions field lists omitted askedBy while every payload carried it (fixed 2026-12-14). The init fix left a keys-only check — test/help.test.ts compares the help topic's field list against Object.keys(initJson(...)) — but the questions family is pinned only by the bugfix's regex wording matches, which keep passing when a payload gains a field the help never names; the docs side has its own keys check (test/docs-cli-questions.test.ts's "the --json rows carry exactly the fields the row names, since/ageDays only when the heading is stamped"), yet nothing compares the help's lists to the builders' actual row keys. This entry extends the init pattern to the questions family: a field added to any of the four payloads without its help list fails the check instead of shipping silent.

**Approach.** In test/help.test.ts, beside the init keys check, add one test that seeds a temp QUESTIONS.md and compares each of the four help field lists to the corresponding builder's row keys. Fixture: a small QUESTIONS.md in the SKELETON shape test/cli-question-commands.test.ts's seed/twoQuestionFile writes, holding one undated open question, one dated open question at position 2 (heading "(asked by feature-2 2026-12-10)" shape — questionFilingDate reads the stamp from the asker clause, so that row is the only shape carrying since/ageDays), and one answered question whose body carries a "**Answered <date> by …" stamp; written with writeTextAtomic (src/files/files.js) as the questions tests do, in a tmpdir() root. The four comparisons parse each list out of oneLine(helpTopic("questions")) the way the init check parses its topic — the askedBy pin's regexes quote the four exact wordings — and deepEqual each against the builder's keys in the builder's insertion order, which matches every help list's order: (1) the list topic's "position, title, body, askedBy" against an undated questionListPayload(root).questions row's keys; (2) the --answered topic's "{questions, older}" against Object.keys(answeredQuestionPayload(root)) and its "position, title, body, askedBy, answeredOn" against the answered row's keys; (3) the --show --answered topic's "{position, title, body, askedBy, answeredOn}" against answeredQuestionAt(root, 1)'s keys; (4) the --show topic's "{position, title, body, askedBy, since, ageDays}" against openQuestionAt(root, 2)'s keys for the dated fixture entry. The builders import from ../src/backlog/backlog-question-answer.js. The bugfix's regex test stays as-is — it pins the wording, this check pins the correspondence. No src change, no help-text change (all four lists match today's payloads under the fixture choices above), no docs change; docs/invariants.md is untouched — the change adds a pin, it changes no guarantee.

**Files touched.** test/help.test.ts only.

**Acceptance criteria.**

- On the tree as it stands, `node dist/test/test-runner.js help.test` passes with the new test green: all four parsed field lists deepEqual their builders' row keys — the undated row's [position, title, body, askedBy] for the list topic, [questions, older] plus the answered row's five keys for the --answered topic, the same five keys for --show --answered, and the dated row's [position, title, body, askedBy, since, ageDays] for --show.
- Adding a field to a payload row without naming it in the help fails the new test: a temporary `simulatedField: 1` in questionDataRow's returned object — the one home every row shape spreads — fails all four comparisons with the init check's message shape ("help …'s field list drifted from …'s keys — help says [...], code returns [...]") naming simulatedField; removing it returns the run to green. (The docs-side pin failing on the same probe is expected collateral; this criterion claims only the new test's failure.)
- The dated fixture entry's position is observable: it sits at 2 behind an undated entry, so a check reading position 1 where the --show comparison needs the dated row fails on the missing since/ageDays keys rather than passing on a wrong row.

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
