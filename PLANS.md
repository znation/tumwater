# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the keys-only field-list check to the bug/plan family's four `--json` payloads, amending the two `--list` stanzas' field lists to name the conditional `since`/`ageDays` and, on bugs, `waitClosesInDays` keys their rows carry (planned 2026-12-14 by the plan role; independent — src/cli/cli-help-text.ts's `tumwater bug --list` and `tumwater plan --list` stanzas and test/backlog-write-list.test.ts are the only files this entry touches, the questions-family keys-only entry (merged and implemented 2026-12-14, 46715b16d) takes test/help.test.ts only and the plugin export-scan entry's feature run (f029d3d13) touched test/exports.test.ts, and a PLANS-DONE grep for "keys-only", "field list" and "field-list" finds the docs/cli.md row/bullet pin family and the report-chart seed lists — none of which read cli-help-text.ts's bug/plan --list stanzas — while the done 2026-12-02 backlog-stanza entry edited the `backlog` stanza and docs/cli.md's backlog row, never these two; anchors verified at 46715b16d — activeListJson (the private `--json` body: position, title, body, hold, inProgress plus conditional since/ageDays via filingDate and waitClosesInDays via recurrenceWaitDaysLeft), renderFinishedList ({entries, older} with completedOn rows) and showAndAnnounce's --done branch in src/cli/cli-backlog-view.ts, showEntry in src/backlog/backlog-write.ts (returns exactly {position, title, body, hold}), helpTopic in src/cli/cli-help.ts, the two --list stanzas and the `backlog` stanza's flattened "the same pair the entry's own list prints" phrase (it wraps across two source lines) in src/cli/cli-help-text.ts, entryHold's awaiting-recurrence-is-a-bug rule in src/backlog/backlog-eligibility.ts, the init keys-only check's parse pattern in test/help.test.ts ("init help enumerates exactly the fields initJson's ack object carries", beside the questions-family keys check 46715b16d added), and test/backlog-write-list.test.ts's fixtures — the awaiting-recurrence bug seeds, the "plan --list --done lists the newest done plans, and bug --list --done an empty Fixed" test with its completedOn row, and the "bug --list names the recurrence wait's days left, and --json carries waitClosesInDays only for it" test — with makeRepo/cli from test/fixtures/repo-fixtures.js and test/helpers/cli-harness.js))

**Goal.** `tumwater help bug`'s and `tumwater help plan`'s `--list` stanzas enumerate their `--json` row as "position, title, body, hold, inProgress", but `activeListJson` (src/cli/cli-backlog-view.ts) also puts `since`/`ageDays` on a row whose heading carries a filing stamp and `waitClosesInDays` on an awaiting-recurrence bug — keys test/backlog-age.test.ts and test/backlog-write-list.test.ts's recurrence test already pin as present on these payloads, and the adjacent `backlog` stanza calls them "the same pair the entry's own list prints". Nothing ties the help's field lists to the payload keys, so a list stays silently stale when a payload gains a field — the drift class the init keys-only check (and, on main since 2026-12-14, the questions-family check) guards. The family's other three lists match their payloads today — showEntry, showAndAnnounce's `--done` branch and renderFinishedList were each read against "{position, title, body, hold}", "{position, title, body, completedOn}" and "{entries, older}" plus its rows — but nothing pins that either.

**Approach.** (1) Amend the two `--list` stanzas in src/cli/cli-help-text.ts, keeping the "the {entries} array — … — as data" shape and extending the flat list in the row's insertion order: the bug stanza to position, title, body, hold, inProgress, since, ageDays, waitClosesInDays and the plan stanza to the same minus waitClosesInDays (entryHold yields awaiting-recurrence only for bugs, src/backlog/backlog-eligibility.ts), each followed by a condition clause after the list naming when the conditional keys appear ("since and ageDays only on a heading that carries a filing stamp; waitClosesInDays only on an awaiting-recurrence bug"), wording patterned on the `backlog` stanza's "plus — on a row whose heading carries a filing stamp — since and ageDays". No test pins the current wording — test/help.test.ts's field-list regexes name the questions family only. (2) Add the keys-only checks to test/backlog-write-list.test.ts, the file that already drives all four payload shapes through `cli()` against fixture repos — the row builders are module-private, so the check measures payloads through CLI runs, unlike the init/questions checks in test/help.test.ts, which compare against exported builders. Parse each list from helpTopic("bug")/helpTopic("plan") on the flattened topic text — the comma list between "the {entries} array — " and " — as data" for `--list`, the brace list after "prints " for `--show`/`--show --done`, the brace list plus the "each entry with …" row list for `--list --done` — and deepEqual it against Object.keys of the measured payload: a dated bug carrying an awaiting-recurrence wait note (the file's existing recurrence seed shape) gives the all-fields bug row, a dated plan gives the plan row, and an undated entry gives the base five.

**Files touched.** src/cli/cli-help-text.ts (the `tumwater bug --list` and `tumwater plan --list` stanzas only); test/backlog-write-list.test.ts. No payload or prose change; docs/cli.md needs no edit — its Steer row already names `waitClosesInDays` and `inProgress` for these payloads (measured 2026-12-14).

**Acceptance criteria.**

- `tumwater help bug`'s and `tumwater help plan`'s `--list` stanzas enumerate, between "the {entries} array — " and " — as data", position, title, body, hold, inProgress, since, ageDays, waitClosesInDays (bug) and the same minus waitClosesInDays (plan), each followed by the condition clause; every other stanza and every other clause of the two stanzas is unchanged.
- A new check in test/backlog-write-list.test.ts fails when a measured payload's keys and the help topic's field list diverge: given the fixture repo, the dated awaiting-recurrence bug's `bug --list --json` row's Object.keys deepEqual the bug topic's `--list` list — all eight, in insertion order — an undated entry's row deepEquals the base five, the dated plan's `plan --list --json` row deepEquals the plan topic's list, `--list --done --json` measures {entries, older} at top level with its rows deepEqual to the "each entry with" list, `--show --json` deepEquals {position, title, body, hold} and `--show --done --json` deepEquals {position, title, body, completedOn} — for both commands, each list parsed from its own helpTopic.
- The check fails on the pre-amendment help text, naming the missing keys, so the stanza amendment and the check land together; and on a tree where a payload gains a field without its help list growing, the same deepEqual fails naming the extra key.
- The file's existing pins stay green unedited — the recurrence waitClosesInDays test and test/backlog-age.test.ts's since/ageDays pins — and the numbered prose lists and every payload shape are unchanged.
- test/backlog-write-list.test.ts and the help-topic tests pass through the project's runner; the gate's affected-tests mapping picks up the change through cli-help-text.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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

## Done
