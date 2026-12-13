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
