# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Expect-title guard for the position-keyed backlog verbs, part 2/2: give the family's destructive verbs — `tumwater plan|bug --cancel <n>`, `--retire <n>` and `--edit <n>` (both the `$EDITOR` and `--file <path>` forms) — the same optional `--expect-title <title>` part 1/2 adds to the steering family, against the three writes whose wrong-target landing costs the most: `--edit` replaces the wrong entry's body and commits it (the family's only wrong-content write — silent, and recoverable only by another edit), `--retire` stamps the wrong entry retired and moves it to the kind's finished section, and `--cancel` cancels the wrong entry's claim and prints `cancelledClaimNote` for it — while the shells commit before they print the title they touched and the writers take a position alone: `cancelBug`/`cancelPlan` (src/backlog/backlog-write.ts — the `cancel` callback `cancelAndAnnounce` receives), `retireBug`/`retirePlan` (src/backlog/backlog-write-retire.ts — the `retire` callback), and `editBug`/`editPlan` plus `editBugFromText`/`editPlanFromText` (src/backlog/backlog-write-edit.ts — the `edit` and `editText` callbacks behind the two `--edit` forms) — beside which the dashboard's `tryCancelEntry` (src/backlog/backlog-write.ts) and `tryEditEntry` (src/backlog/backlog-write-edit.ts) already carry `expectedTitle` through `withLocatedEntry`; the fix reuses part 1/2's extended `parsePositionAndGate` scan, its shared sentence helper and the `BacklogCommandSpec` callback threading, and nothing else: no writer logic changes beyond the compare, no dashboard outcome shape changes, no guard on the text forms (`bug "<text>"`/`plan "<text>"` take no position and so cannot drift), and no `tumwater guide` edit (the guide names the verbs, not every flag — the clause rides the help text and docs rows as in part 1/2) (planned 2026-12-20 by the plan role; "requires part 1/2 landed"; serialized behind part 1/2 by that hold — the two parts share src/cli/cli-backlog.ts, src/cli.ts, src/backlog/backlog-write.ts, src/cli/cli-help-text.ts, docs/cli.md, test/docs-cli-steer-backlog-mutate.test.ts and test/cli-backlog-expect-title.test.ts, and the hold makes the merge sequential, never concurrent; touches src/cli/cli-backlog.ts src/cli.ts src/backlog/backlog-write.ts src/backlog/backlog-write-retire.ts src/backlog/backlog-write-edit.ts src/cli/cli-help-text.ts docs/cli.md test/docs-cli-steer-backlog-mutate.test.ts test/cli-backlog-expect-title.test.ts)

**Goal.** The destructive position verbs refuse a write whose position now holds another entry, when the caller passes the title it read — the wrong-entry retire, cancel and body-replacement the steering family's part 1/2 guards against in the reorder and release verbs, guarded here.

**Approach (the same flag on the three shells, the same compare in the five writers, part 1/2's mechanism reused).**

- src/cli/cli-backlog.ts: `cancelAndAnnounce` and `retireAndAnnounce` pick the flag up from part 1/2's extended `parsePositionAndGate` (their shells already run it — `--retire` peels `--reason` first, as today); `editAndAnnounce`'s own scan (the `--edit` position, the optional `--file`, `--json`, the tolerated `--help`/`-h`) gains the flag beside them; all three pass it into the spec callbacks.
- src/cli.ts: the `BacklogCommandSpec` callbacks `cancel`, `retire`, `edit` and `editText` take an optional expected title; `cmdBugCase`/`cmdPlanCase` thread it into `cancelBug`/`cancelPlan`, `retireBug`/`retirePlan`, `editBug`/`editPlan` and `editBugFromText`/`editPlanFromText`.
- The writers compare under the locks they already hold — `cancelBug`/`cancelPlan` and `retireBug`/`retirePlan` after `readEntryLines` locates the entry, before the claim-cancel note and the retired-stamp move; `editBug`/`editPlan` and the two `edit…FromText` forms before the body splice — a mismatch fails with part 1/2's shared sentence helper and writes nothing, so no commit and no wake follows. The `$EDITOR` form opens the editor first and refuses at the write when the list moved during the session: the operator's buffer is discarded and the file stands untouched — the sentence says so ("nothing changed").
- src/cli/cli-help-text.ts + docs/cli.md: the `--cancel`, `--retire` and `--edit` lines gain the flag's clause; test/docs-cli-steer-backlog-mutate.test.ts's row regexes follow.

**Acceptance criteria.**

- `tumwater plan --edit 1 --expect-title "<another entry's title>" --file <path>` exits non-zero with exactly the shared sentence, leaves PLANS.md byte-identical, commits nothing and wakes no role; the same call with the title `tumwater plan --list` shows at 1 edits that entry exactly as today.
- `tumwater bug --cancel 2 --expect-title "<mismatch>"` refuses with the sentence, leaves the entry open with its claim untouched and prints no `cancelledClaimNote`; `tumwater bug --retire 2 --expect-title "<mismatch>"` refuses with the sentence, stamps nothing retired and moves nothing.
- Each verb's match arm and flag-absent arm behave byte-as-today; the writer-core pins in test/backlog-write-cancel.test.ts, test/backlog-write-retire.test.ts and test/backlog-write-edit.test.ts stay green untouched (the new parameter is optional and defaults to today's behavior).
- test/cli-backlog-expect-title.test.ts's pins extend to the three verbs — mismatch, match, absent per verb — over the existing rig.
- The dashboard's `tryCancelEntry`/`tryEditEntry` pins stay green; their `moved`/`gone` shapes are unchanged.

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js cli-backlog-expect-title docs-cli-steer-backlog-mutate backlog-write-cancel backlog-write-retire backlog-write-edit exports` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations). The `--retire` peel order, the edit shell's scan and the five writers' bodies are re-read at implementation time because main moves during a filing day.

### Give the unified `tumwater backlog` view the finished-entries twin its per-kind siblings carry — `--done` (with `-n <count>` and `--grep <text>` composing, `-f/--follow` repainting it, `--json` printing both kinds' payloads) — so the one backlog surface docs/steering.md names for a cross-kind snapshot ("`tumwater backlog` (one list of the plans, bugs and open questions)") answers "what has the team finished" the way `plan|bug --list --done` already does per kind: today `cmdBacklog` (src/cli/cli-query-commands.ts) filters the active backlog alone and its `--json` payload — the GUI's `/api/backlog` source — carries no finished rows, so the archives' thousands of `### ` records in PLANS-DONE.md and BUGS-FIXED.md reach the operator only by grepping the files or by the dashboard's five-newest cards, while the readers and the exact prose/JSON contract already exist per kind — `donePlanEntries`/`fixedBugEntries` (src/backlog/backlog.ts, newest first, live `## Done`/`## Fixed` leftovers included) behind `renderFinishedList` (src/cli/cli-backlog-view.ts), whose header, row, older and empty lines and `{ entries: [{position, title, body, completedOn}], older }` payload this entry mirrors across both kinds in one view; the flag rides the help line and the Check state row's backlog clause as the family's flags do, `--ready`/`--held` refuse beside it with the siblings' sentences, and nothing else changes (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the one waiting entry and of the budgets entry — this entry takes src/cli/cli-query-commands.ts, the `tumwater backlog` line of src/cli/cli-help-text.ts and the Check state row's backlog clause of docs/cli.md, while the waiting entry takes the `--cancel`/`--retire`/`--edit` verb lines of those same two shared files and the budgets entry takes scripts/ and package.json, so whichever merges second rebases on the other's insertion lines and no src or test file overlaps; touches src/cli/cli-query-commands.ts src/cli/cli-help-text.ts docs/cli.md test/backlog-render.test.ts test/docs-cli-logs-backlog.test.ts test/cli-backlog-follow.test.ts)

**Goal.** One command, one finished view: `tumwater backlog --done` lists the newest done plans and fixed bugs from the two archives in two labeled sections — the cross-kind twin of `plan|bug --list --done`, on the command steering.md points operators at.

**Approach (the sibling's contract mirrored across both kinds in the merged view).**

- src/cli/cli-query-commands.ts's `cmdBacklog`: add `--done` to `rejectUnknownArgs`'s spec list beside `N_FLAG` (the exported `-n <count>` spec src/cli/cli-flag-specs.ts already shares with logs and history); gate the rivals in the sibling's order and with its sentences — `-n` without `--done` fails `-n needs --done (it limits the finished entries listed)`, `--ready`/`--held` with `--done` fail `--ready needs the active list (finished entries carry no holds)` and its `--held` twin; a new finished branch reads `donePlanEntries(root)` and `fixedBugEntries(root)` uncapped, numbers each list 1-based before filtering, applies `entryMatches` under those unfiltered numbers, and caps each section at `count ?? 10` with the sibling's `(N older; -n M shows more)` tail.
- Text: a `done plans in PLANS-DONE.md, newest first:` section, then a `fixed bugs in BUGS-FIXED.md, newest first:` section (the active view's plans-then-bugs order), each row `N. <title>`, each header gaining `matching "<text>"` under `--grep`, each empty section printing the sibling's `no done plans` / `no fixed bugs` line (the `no <what> match "<text>"` variant under `--grep`).
- `--json`: one document `{ donePlans: { entries, older }, fixedBugs: { entries, older } }`, each `entries` row exactly the sibling's `{ position, title, body, completedOn }` via `completionDate` with `DONE_DATE_RE`/`FIXED_DATE_RE`; the active payload and its keys stay byte-identical when `--done` is absent, so the GUI's `/api/backlog` source is untouched.
- `-f/--follow` with `--done` repaints both sections per frame through the existing `followView`, re-reading per frame as `renderFinishedList`'s contract allows; the existing follow gate still refuses `--json` beside `-f`.
- src/cli/cli-help-text.ts's `tumwater backlog` line and docs/cli.md's Check state row's backlog clause gain the flag's clause; the docs pins follow.

**Acceptance criteria.**

- `tumwater backlog --done` in a repo with archived entries prints the two labeled sections newest first, rows `1. <title>` numbered within each section, ten rows per section by default and `(N older; -n M shows more)` when more match; an empty archive section prints `no done plans` / `no fixed bugs`.
- `tumwater backlog --done --grep <text>` keeps heading-or-body matches under unfiltered numbers in both sections, headers read `matching "<text>"`, and an empty section prints its `no <what> match "<text>"` line; `-n <count>` caps each section; `-n` alone fails with the sibling's sentence; `--ready --done` and `--held --done` fail with the siblings' sentences.
- `tumwater backlog --done --json` prints the two-key document with the sibling's row shape and `completedOn` dates; `tumwater backlog --done -f` repaints both sections and ends with its parent; `tumwater backlog --done -f --json` fails with the existing follow refusal.
- The active view is unchanged: `tumwater backlog`, `--ready`, `--held`, `--grep`, `-f` and `--json` output byte-identical to today with `--done` absent (test/backlog-render.test.ts's existing pins stay green untouched).
- test/backlog-render.test.ts gains the `--done` pins (both sections, grep, `-n`, the three rival refusals, the json document, the follow repaint); test/docs-cli-logs-backlog.test.ts's Check state row pins carry the new clause; test/cli-backlog-follow.test.ts pins follow-over-done.
- The help line and the Check state row carry the clause, so `tumwater help` and docs/cli.md agree.

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js backlog-render docs-cli-logs-backlog cli-backlog-follow exports` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations). The `N_FLAG` wiring and the follow gate's exact wording are re-read at implementation time because main moves during a filing day.

### Give the Budgets measurement a reproducible home — `node scripts/budgets.mjs` prints from the tree it runs in every figure the PRINCIPLES.md Budgets block records — the src/ and test/ file and line counts, the three module-size band counts and the largest src file, the runtime and dev dependency counts of package.json and paseo-plugin/package.json, the landed split-large-function plan count, and the tip the figures were measured from — while today the steward takes them by hand (`wc -l` and `find`, the recipe the Budgets note itself names) and the hand count drifts from a reproducible one: a plain `grep -c 'is split into' PLANS-DONE.md` reads 291 where the block's rule — `## Done` `### ` headings carrying the phrase — reads 289, and the bands, the two packages' deps and the tip each need their own command, so every re-measurement (the block re-measures about every 200 commits — 211 at the last steward pass) re-derives six figures by hand, and a transcription slip between the measurement and the block is invisible until the next comparison. The script is the measurement's single home — an optional root (default cwd), `*.ts` under src/ and test/ counted with `wc -l` semantics so the figures match the steward's past ones, the bands as strict exceedances with the largest file named, both package.json files parsed for their dep counts (the plugin's line only when its package.json exists), the split count by the heading rule, the tip best-effort ("unknown" without git, the stamp-build precedent) — node built-ins only, read-only, exit 0; an offline test spawns it against a tmpdir fixture and pins every figure from the fixture's inputs, including that a body mention of the phrase never counts, so the 291-vs-289 rule is pinned as a regression; `npm run budgets` runs the same script (inert to the compile-scripts and runtime-deps policy pins) (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of every waiting entry — it takes scripts/budgets.mjs, one new test file and the package.json scripts map, shares no file with the waiting expect-title series or with the queue-verb and plugin-card entries merged 2026-12-23 (cli-help-text.ts and docs/cli.md untouched: the script is not a CLI command, and those docs pin CLI commands only), and PRINCIPLES.md stays out of the change — the steward names the script in the Budgets note's own re-measurement pass; touches scripts/budgets.mjs test/budgets-script.test.ts package.json)

**Goal.** Make the Budgets block's figures — the steward's measure of the codebase — reproducible by one command instead of six hand recipes, so every re-measurement states the same numbers the repo holds and a transcription slip between the measurement and the block cannot hide.

**Approach (one read-only script, one offline test, one npm alias):**

- scripts/budgets.mjs: an ESM script in the scripts/ convention (header comment, runs from the package root) taking an optional positional root (default `process.cwd()`) and printing labeled lines: the tip (`git -C <root> rev-parse --short HEAD`, reading "unknown" when git or HEAD is unavailable — the stamp-build precedent), `src: <files> files / <lines> lines` and the same for test/, the three band counts with the largest src file's path and count, `deps: <r> runtime / <d> dev` for the root package and the same for paseo-plugin/package.json when that file exists, and the split count. Counting: `*.ts` walked recursively under src/ and test/ (a missing directory reads 0 files / 0 lines), lines by newline count (`wc -l` semantics — the steward's own tool, so the figures match his past ones), bands as strict exceedance (>600 / >700 / >800 — a file of exactly 600 sits outside the band), largest-file ties breaking lexicographically so the naming is deterministic, deps by `Object.keys` of each package.json's `dependencies`/`devDependencies` (0 when the key is absent), and the split count by counting PLANS-DONE.md's lines matching `^### ` that contain "is split into" — the Budgets block's own rule, so the 291-vs-289 body-mention gap never returns. Node built-ins only, nothing written, exit 0.
- test/budgets-script.test.ts: spawns `node scripts/budgets.mjs <root>` through `process.execPath` (child_process) against a fixture root built in a tmpdir() fixture (test/fixtures/repo-fixtures.ts — a raw mkdtempSync fails the leak scan): a few src/ and test/ `*.ts` files with known line counts (one exactly 600 lines to pin the strict edge, one over each band threshold), a package.json with known deps, a paseo-plugin/package.json with known deps, and a PLANS-DONE.md holding one `### ` heading carrying "is split into" plus one body line carrying the phrase — pinning the split count at 1, every count and line figure from the fixture's inputs, the band edges, the largest-file naming, both dep lines, and the tip line ("unknown" in a non-git fixture root, the fixture's sha in a git one).
- package.json: a `"budgets": "node scripts/budgets.mjs"` scripts alias — inert to test/package-compile-scripts.test.ts (which reads only scripts containing scripts/tsc.mjs) and test/runtime-deps.test.ts (which scans src/ import specifiers).
- Nothing else: no src/ edit, no docs/cli.md or cli-help-text.ts row (the script is not a CLI command — those docs pin CLI commands), no PRINCIPLES.md edit (read-only to this change; the steward names the script in the Budgets note's own re-measurement pass).

**Files touched.** scripts/budgets.mjs test/budgets-script.test.ts package.json

**Acceptance criteria.**

- Given the repo root, `node scripts/budgets.mjs` and `npm run budgets` print the tip short sha (or "unknown" without git), the src and test file/line counts, the three band counts and the largest src file, both packages' runtime/dev counts, and the split count — each figure equal to an independent `find`/`wc -l`/`grep` count of the same tree (the figures move with every merge; verify against the tree the change lands on, not a recorded snapshot).
- Given a fixture whose PLANS-DONE.md holds one `### ` heading carrying "is split into" and one body line carrying it, the split count reads 1 — a body mention never increments.
- Given a fixture src file of exactly 600 lines, it sits outside the `>600` band (strict exceedance), and a file of 601 sits inside it.
- Given a fixture root without git, the tip line reads "unknown" and the script still exits 0; given one without paseo-plugin/package.json, no plugin dep line prints.
- The new test passes offline (no model call) through the project's test runner, and package.json's `dependencies` stay empty (no dependency added).

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js budgets-script package-compile-scripts runtime-deps`, and run `node scripts/budgets.mjs` at the repo root once to confirm its figures match an independent count of the same tree.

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
