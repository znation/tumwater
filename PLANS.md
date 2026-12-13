# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/how-it-works.md's "More controls" gh-spawn claim — that in `src/` `gh` is spawned at one site (`src/github/gh.ts`) and that only the named surfaces hold a `ghRunner` — with a new src-scan test that measures both halves, and correct the sentence's holder list to add `tumwater issues --scan`, the surface the measurement finds holding a runner the list omits (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the in-flight Subtract entry takes src/merge, src/review, src/runner files, comment-only edits elsewhere and four behavior test files; the waiting Prompts pin takes docs/how-it-works.md's Prompts section plus a new test/docs-how-it-works-prompts.test.ts; this entry takes docs/how-it-works.md's More controls section's one gh-spawn sentence plus a new test/docs-how-it-works-gh-spawn.test.ts, and touches no src file; no done entry pins this claim — the PLANS-DONE grep for "spawned at one site", "one site" near `gh.ts`, and "never calls `gh`" finds the GUI issues-card entry (pins the browser card's reads, a different paragraph, no spawn scan) and the upstream-close entry's "Do not" clause, and the test-dir grep for `github/gh` finds only behavior-test imports, never a tree scan; anchors verified at 890726829 — the sentence sits in the dashboard GitHub-issues-card paragraph of docs/how-it-works.md's "More controls" section (one occurrence of "spawned at one site"), the only literal-`gh` spawn call in src is `boundedProbe("gh", …)` inside `ghRunner`'s body (src/github/gh.ts; the other boundedProbe callers pass resolved bin variables, and no src file outside gh.ts matches a spawn-family call with a "gh" program literal), the value-import holders of `ghRunner` from `github/gh.js` are exactly src/github/issue-scan.ts (`scanGithubIssues`'s `run: GhRunner = ghRunner(envPath())` default, feeding the hourly scan and the `closeFixedIssues` close pass), src/cli/cli-query-commands.ts (the `--scan` arm's explicit `ghRunner(envPath())`), src/doctor/doctor.ts (the `github issues` row's wiring), src/doctor/doctor-activity-checks.ts (`checkGithubIssues`'s default) and src/doctor/doctor-model-checks.ts (`checkFeedbackFiling`'s `probe` default), and src/github/issue-close.ts imports only `type GhRunner`, receiving its runner from the scan — a type import, not a holder; the docs sentence's "only" list names the hourly scan, its close pass and the two doctor rows but omits `tumwater issues --scan`)

**Goal.** docs/how-it-works.md's "More controls" section claims the dashboard's GitHub issues card
"never calls `gh` — in `src/`, `gh` is spawned at one site (`src/github/gh.ts`) and only the hourly
scan, the close pass it runs, and the doctor's `github issues` and `feedback filing` rows hold a
runner." Neither half is pinned today: test/github-gh-runner.test.ts pins the default runner's
behavior (PATH resolution, verbatim args, environment) but not where gh is spawned, and no test or
done entry scans the tree for gh spawn sites. The measurement also finds the sentence drifted:
`tumwater issues --scan` (src/cli/cli-query-commands.ts) builds its own `ghRunner(envPath())` and
runs `scanGithubIssues`, so it holds a runner the "only" list omits — the kind of silent drift a
doc pin exists to catch.

**Approach.** Add test/docs-how-it-works-gh-spawn.test.ts with two tests, both measuring the tree
rather than pasting history:

1. Walk every `.ts` file under `src/` (a small recursive `fs.readdirSync` walk; the repo has no
   existing tree-walk helper to reuse) and find process-spawn calls whose program argument is the
   literal `"gh"` — a regex over the spawn-family call heads that carry a literal program in src
   (`spawn`, `spawnSync`, `execFile`, `execFileSync`, `boundedProbe`), since the doctor's other
   probes pass resolved bin variables and are not gh sites. Assert the only matching file is
   `src/github/gh.ts`.
2. Scan the same tree for files whose import of `github/gh.js` includes the value `ghRunner` (not
   type-only imports — `src/github/issue-close.ts` imports `type GhRunner` and receives its runner
   from the scan, so it is not a holder), and assert the holder set equals the five measured files:
   `src/github/issue-scan.ts`, `src/cli/cli-query-commands.ts`, `src/doctor/doctor.ts`,
   `src/doctor/doctor-activity-checks.ts`, `src/doctor/doctor-model-checks.ts`. Then read
   docs/how-it-works.md and assert the gh-spawn sentence names every holder surface, including
   `tumwater issues --scan` — a new holder or a reworded surface fails the test and forces the doc
   to follow.

Then correct the sentence in docs/how-it-works.md's "More controls" section so its holder list
reads: the hourly scan, the close pass it runs, the doctor's `github issues` and `feedback filing`
rows, and `tumwater issues --scan`. Change no wording elsewhere in the sentence — the
"spawned at one site" clause stays exactly as measured true.

**Files touched.** docs/how-it-works.md (the one gh-spawn sentence in "More controls") and the new
test/docs-how-it-works-gh-spawn.test.ts. No src file changes, so no behavior test moves and no
invariant is edited: docs/invariants.md's only `gh.ts` cite is INV-A10's `ghUnreadableSentence`
remedy-wording bind, unrelated to this claim.

**Acceptance criteria.**

- The new test passes on the tree as it stands after the doc sentence is corrected: the walk finds
  exactly one file under `src/` with a literal-`gh` spawn-family call — `src/github/gh.ts` — and
  exactly the five named files value-import `ghRunner`, and the doc sentence names all five
  surfaces including `tumwater issues --scan`.
- The test fails, naming the offender, on either drift: a second src file that spawns `"gh"`
  directly, or a new value-import of `ghRunner` whose surface the doc sentence does not name.
  (An off-by-one in the walk — e.g. forgetting gh.ts's own match or a swapped "only file" branch —
  fails criterion one's exact-set assertion.)
- `npm run build` stays green and the existing suites are untouched: test/github-gh-runner.test.ts
  and every other test keep passing unedited, because no src file changes.
- docs/how-it-works.md's gh-spawn sentence lists the hourly scan, its close pass, the doctor's
  `github issues` and `feedback filing` rows, and `tumwater issues --scan`, and keeps the "spawned
  at one site (`src/github/gh.ts`)" clause verbatim.

### Pin docs/how-it-works.md's "Spend and pausing" section's eleven feed-event names, its three notify-page claims, its two doctor row names and the model-check store path to the code that emits them, in a new test/docs-how-it-works-spend.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the in-flight Subtract entry takes src/merge, src/review, src/runner files, comment-only edits elsewhere and four behavior test files; the in-flight Prompts pin takes docs/how-it-works.md's Prompts section plus a new test/docs-how-it-works-prompts.test.ts; the pending gh-spawn plan branch takes docs/how-it-works.md's More controls section plus a new test/docs-how-it-works-gh-spawn.test.ts; this entry takes docs/how-it-works.md's Spend and pausing section plus a new test/docs-how-it-works-spend.test.ts, so it shares only the doc file with the two doc pins and edits a different section; no done entry pins this section's names — the done numeric-defaults pins cover the section's FIGURES (daily-cap 50, 80% warning, 10-run streak, diskReclaimGB, worktreeIdleReclaimHours, fallback cool-down) which this entry deliberately leaves out, test/docs-per-role-spending.test.ts pins `role_cap_paused`/`role_cap_warning` against docs/feature-per-role-spending.md (a different doc surface), test/config-doc.test.ts pins the notify table's row order against NOTIFY_EVENT_TYPES (docs/config.md, not this doc), and the PLANS-DONE grep for the spend section's event names finds the report-holds feature and event-format modules, never a how-it-works doc pin; anchors verified at 823770f8 — the eleven names `budget_warning`, `role_cap_warning`, `budget_handback`, `quiet_hours_started`, `quiet_hours_ended`, `disk_low`, `disk_ok`, `disk_reclaim`, `role_streak_paused`, `model_check_passed`, `model_check_busy` all appear in the section's backticks and each has a src emitter (budget_warning and budget_handback in src/gates/budget-gates.ts, role_cap_warning in src/gates/role-cap-gates.ts, quiet_hours_started/ended in src/scheduling/quiet-hours.ts, disk_low/disk_ok in src/gates/disk-gates.ts, disk_reclaim in src/team/team-reclaim.ts, role_streak_paused in src/gates/streak-gates.ts, model_check_passed/busy in src/model-check/model-check-gate.ts); the section's three notify-page claims name budget_warning, role_cap_warning and disk_low, all three members of NOTIFY_EVENT_TYPES (src/events/event-notify.ts) while the other eight quoted names are described as feed events without a page claim; the doctor rows `model check` and `over-cap model` are members of DOCTOR_CHECK_NAMES (src/doctor/doctor-check-names.ts); the store path `.tumwater/state/model-checks.json` is what modelChecksPath (src/paths.ts) joins under the tumwater dir)

**Goal.** The "Spend and pausing" section is the operator's map of every gate that can hold the
 team: eleven crossing event names it quotes feed-wise (`budget_warning`, `role_cap_warning`,
`budget_handback`, `quiet_hours_started`, `quiet_hours_ended`, `disk_low`, `disk_ok`,
`disk_reclaim`, `role_streak_paused`, `model_check_passed`, `model_check_busy`), three of them as
the events a configured `notify` command pages on, two `tumwater doctor` row names (`model check`,
`over-cap model`) and the `.tumwater/state/model-checks.json` verdict store. Operators page on
those event names and read those rows; scripts match the feed on them. Nothing today ties the
section's names to the code that emits them: no test slices the section, the behavior tests pin
the gates without reading the doc, test/config-doc.test.ts pins the notify table in
docs/config.md, and test/docs-per-role-spending.test.ts pins `role_cap_paused`/`role_cap_warning`
against docs/feature-per-role-spending.md — a different doc surface. A renamed event type, a
moved notify membership, a renamed doctor row or a moved store path leaves the section naming
what no longer exists.

**Approach.** New test/docs-how-it-works-spend.test.ts following
test/docs-how-it-works-merge-pipeline.test.ts's pattern: read docs/how-it-works.md, slice the
section from its `## Spend and pausing` heading to the next `##` heading (guarding the slice is
non-empty so a moved heading fails the file, not silently passes), and assert each claim below —
the code is the contract; a drifted doc claim gets corrected to the code's current wording:

1. Each of the eleven event names the section quotes is a member of `HarnessEvent`'s `type`
   union — read src/events/events.ts's source and match the quoted name against the union's
   literal `| "name"` arms (the union is the single home of the feed's vocabulary; the type is
   erased at runtime, so the source text is the only machine-checkable surface), and each name
   still appears in the section's backticks, so a rename on either side fails the file.
2. The section's three page claims hold: `budget_warning`, `role_cap_warning` and `disk_low` are
   each a member of `NOTIFY_EVENT_TYPES` (imported from src/events/event-notify.ts) — the three
   names the section says a configured notify command pages on. The section's other quoted names
   make no page claim, so no negative membership is asserted.
3. The doctor row names the section quotes, "model check" and "over-cap model", are members of
   `DOCTOR_CHECK_NAMES` (imported from src/doctor/doctor-check-names.ts).
4. The store path `.tumwater/state/model-checks.json` is what `modelChecksPath` (src/paths.ts)
   builds under a fixture root — compare the joined tail, so a changed directory name or join
   fails.

Out of scope, deliberately: the section's figures ($50 cap, the fixed 80% warning, the
10-run streak, `diskHoldGB` 10, the 5 GB hysteresis, `diskReclaimGB` 40,
`worktreeIdleReclaimHours` 24, the fallback cool-down and the model-check re-probe intervals) —
the done numeric-defaults pins in test/docs-how-it-works.test.ts already pin that family;
the `HH:MM-HH:MM` window format and the `waiting: model check` status string — their own
behavior tests pin them; docs/config.md's notify table and docs/feature-per-role-spending.md —
already pinned elsewhere. No src logic changes: the event names, the notify list, the row names
and the path builder are all already exported.

**Files touched.** A new test/docs-how-it-works-spend.test.ts, and docs/how-it-works.md's Spend
and pausing section only where a claim measures as drifted. No src file changes.

**Acceptance criteria.**
- Running the project's check passes the new file: the section's eleven event names, its three
  notify-page claims, its two doctor row names and its model-check store path all match what the
code emits today, with any drifted claim corrected in the doc to the code's current wording.
- The test bites on renames: dropping one of the eleven names from `HarnessEvent`'s type union,
  removing `disk_low` (or either warning) from `NOTIFY_EVENT_TYPES`, renaming a `DOCTOR_CHECK_NAMES`
  row, or changing `modelChecksPath`'s directory fails this file — the assertions read the doc's
  text and the imported constant or source text, never a pasted literal.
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
