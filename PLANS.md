# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Expect-title guard for the position-keyed backlog verbs, part 1/2: give `tumwater plan|bug --top <n>`, `--bottom <n>` and `--release <n>` an optional `--expect-title <title>` flag, so a position write whose located heading is no longer the title the caller read refuses with the family's shared sentence instead of moving, deferring or releasing whatever now sits at position n — the steering verbs the operator's own agent uses most (the README's steering method 1 and `tumwater guide`'s verb bullet "`--top <n>`, `--bottom <n>`, `--release <n>` — `tumwater bug` takes the same verbs") address a position after `tumwater plan --list`/`tumwater bug --list` numbered the open section, and between that read and the write a role merge can land — the team files, retires and archives entries through the same write door and lock — shifting the section's file order, so the verb lands on the wrong entry: `--top` puts another entry at the head of the claim queue (reordering what feature takes next), `--bottom` defers another entry past the section, `--release` lifts another entry's hold and wakes its role — and every shell commits before it prints the title it touched (`commitBacklogEditOnMain` then the confirmation line), so the wrong target is seen after the write, never before; the guard already sits on the dashboard side of the very writers this part takes — `tryReleaseEntry`, `tryMoveEntryToTop` and `tryMoveEntryToBottom` (src/backlog/backlog-release.ts) carry `expectedTitle` through `withLocatedEntry` (src/backlog/backlog-write.ts) and answer `moved` as data — while the CLI exit writers `releaseEntry`, `moveEntryToTop` and `moveEntryToBottom` take a position alone and write whatever it locates; the answer-guard entry filed the same day establishes the pattern for the question surfaces (an optional `--expect-title` threaded into the existing `expectedTitle` guard, the shared refusal sentence "question <n> is now \"<title>\" — the list changed while you edited; nothing changed"), and this part is the backlog twin whose scan extension, sentence helper and spec threading the destructive family's part 2/2 (`--cancel`, `--retire`, `--edit`) reuses (planned 2026-12-20 by the plan role; standalone — no sibling hold on this entry; independent of the one waiting entry — it takes src/cli/cli-question-commands.ts, src/cli/cli-paseo.ts, src/paseo/paseo-control.ts, the questions stanzas of src/cli/cli-help-text.ts and the questions rows of docs/cli.md, this part takes the backlog-verb lines of those two shared files and three src files the waiting entry never touches, so the two merge in either order; touches src/cli/cli-backlog.ts src/backlog/backlog-release.ts src/backlog/backlog-write.ts src/cli.ts src/cli/cli-help-text.ts docs/cli.md test/docs-cli-steer-backlog-mutate.test.ts test/cli-backlog-expect-title.test.ts)

**Goal.** The three steering position verbs refuse a write whose position now holds another entry, when the caller passes the title it read, instead of landing on whatever the shifted list put at that position.

**Approach (one optional flag on the three verbs, the title compare the dashboard cores already run, no new mechanism).**

- src/cli/cli-backlog.ts: extend `parsePositionAndGate` — the shared parse shell the five position verbs run — to scan an optional `--expect-title <title>` beside the position flag and `--json` (the valued-flag shape the `--reason` peel uses: a missing, empty or flag-looking value fails with the flag's own missing-value wording, a repeat is refused), and pass it from `topAndAnnounce`, `bottomAndAnnounce` and `releaseAndAnnounce` into the spec callbacks. The `--cancel`, `--retire` and `--edit` shells share the same scan; until part 2/2 merges the flag is refused on them by `rejectUnknownArgs`' empty valid-flag list, exactly as every unknown token is today.
- src/cli.ts: the `BacklogCommandSpec` callbacks `top`, `bottom` and `release` take an optional expected title, and `cmdBugCase`/`cmdPlanCase` thread it into `moveEntryToTop`, `moveEntryToBottom` and `releaseEntry`.
- src/backlog/backlog-release.ts: the three exit writers take the optional expected title and, under the lock they already hold, compare the located `entry.title` after `readEntryLines` — a mismatch fails with the shared sentence and writes nothing, so the shells commit nothing (they commit only what a writer returns).
- src/backlog/backlog-write.ts: one exported helper beside `withLocatedEntry` formats the family's sentence — `entry #<n> is now "<title>" — the list changed since you read it; nothing changed` — the backlog sibling of the answer guard's sentence (src/backlog/backlog-question-answer.ts) that part 2/2 reuses; the dashboard `moved`/`gone` outcome shapes are untouched.
- src/cli/cli-help-text.ts + docs/cli.md: the `--top`, `--bottom` and `--release` lines gain the flag's clause, and test/docs-cli-steer-backlog-mutate.test.ts's row regexes follow the amended rows.

**Acceptance criteria.**

- `tumwater bug --top 2 --expect-title "<another entry's title>"` exits non-zero with exactly the shared sentence, leaves BUGS.md byte-identical, commits nothing on main and wakes no role.
- The same call with the title `tumwater bug --list` shows at position 2 moves that entry exactly as today — section head, confirmation line, commit subject — and the `--bottom` and `--release` twins behave the same on mismatch and on match (a mismatched `--release` lifts no note and wakes no role).
- With the flag absent, all three verbs behave byte-as-today; the existing pins stay green.
- `--expect-title` with no value, an empty value or repeated fails naming the flag, the way the `--reason` shell's wording does.
- The new test file test/cli-backlog-expect-title.test.ts pins the sentence helper directly (importing it from src/backlog/backlog-write.js — a test file counts as the export's user, so the exports filter stays green until part 2/2's src callers join it) and each verb's three arms: mismatch refuses with the sentence and writes nothing, match proceeds, absent behaves as today.
- test/docs-cli-steer-backlog-mutate.test.ts's row pins pass against the amended docs/cli.md rows, and the dashboard's `try…` cores' `moved`/`already_first`/`already_last`/`gone` pins stay green.

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js cli-backlog-expect-title docs-cli-steer-backlog-mutate backlog-release-holds exports` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations). The scan's flag vocabulary, the spec callbacks and the three writers' bodies are re-read at implementation time because main moves during a filing day.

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

### Give the position-keyed queue verbs a seen-identity guard — `tumwater reviews --accept <n>`, `tumwater quarantine --release <n>` and `tumwater salvage --drop <n>` / `--apply <n>` each act on the list position the operator read and print what they touched only after the write has landed, while the lists they number shift under the read: the review queue's `pruneSettledPostReviews` drops the oldest settled records from the file on each write (src/review/post-merge-review.ts) and a second accept or a `--requeue-dropped` moves the rest, the flake quarantine evicts its oldest by `lastSeen` once `QUARANTINE_MAX` (100) is full whenever a run files a new flake (src/review/known-flakes.ts), and the salvage list ages patches out through the daily `sessionRetentionDays` prune (src/orchestrator/retention.ts) — so `--accept <n>` can settle the wrong commit unreviewed (terminal — `--requeue-dropped` restores dropped reviews, never accepted ones, and a settled entry is never re-reviewed, so the wrong commit stays on main unreviewed and the one the operator meant keeps waiting), `--release <n>` can excuse the wrong flaky test back into the gate, and `--apply <n>` / `--drop <n>` can write the wrong patch into the checkout or delete the wrong saved patch — while each list row already prints the identity that would pin it (the role and 8-char short sha beside the summary, the test name, the patch file) and no verb checks it: the wrong target is named in the confirmation line only after the write has landed. These are the operator's steering verbs — the doctor's at-risk post-review row's advice names `reviews --accept` ("accept the commit unreviewed deliberately") and `quarantine --release` is the manual twin of the auto-release — run by the operator's own agent (the README's first steering method) from the list it read. The guard is the backlog family's shape: an optional flag carrying the identity the list showed, a mismatch refusing with a sentence naming what now sits at the position and writing nothing, the flag absent keeping today's behavior byte-identical (the questions answer entry — merged 2026-12-22 — and the waiting expect-title series file the same pattern for the answer and backlog verbs; this entry covers the queue family) (planned 2026-12-22 by the plan role; standalone — no sibling series; independent of the waiting expect-title series — it shares only src/cli/cli-help-text.ts and docs/cli.md with those two entries, in the reviews/quarantine/salvage stanzas and rows they do not edit, and takes none of their files (cli-backlog.ts, cli.ts, backlog-release.ts, backlog-write.ts, backlog-write-retire.ts, backlog-write-edit.ts); the questions answer entry merged 2026-12-22 and took none of these files beyond the shared help text and docs rows; touches src/cli/cli-review-commands.ts src/review/post-merge-review-accept.ts src/cli/cli-query-commands.ts src/cli/cli-salvage-command.ts src/cli/cli-help-text.ts docs/cli.md test/cli-reviews.test.ts test/cli-quarantine.test.ts test/cli-salvage.test.ts test/docs-cli-reviews-quarantine.test.ts test/docs-cli-salvage.test.ts test/docs-cli-salvage-mutate.test.ts)

**Goal.** Give the three queue verbs the seen-identity guard the backlog family is filing, so an operator — or their agent — that read a list can pin its write to the entry it saw: a mismatch refuses with a sentence naming what now sits at the position and writes nothing, while the flag stays optional — every existing caller, script and the dashboard's current argv works unchanged.

**Approach (one optional identity flag on each of the three destructive verbs, the comparison beside the write each shell already makes, no new mechanism).**

- src/cli/cli-review-commands.ts + src/review/post-merge-review-accept.ts: `cmdReviewsAccept` scans an optional `--expect-commit <sha>` out of the args before its strict gate (at most once with a value; a missing value or a second occurrence fails the branch's usage wording; an empty value refuses naming the fix, the `--grep` precedent) and passes it to `acceptPostReview(root, position, expectedCommit?)`. The core gains the optional parameter and an `identity-mismatch` arm on `AcceptPostReviewOutcome` (carrying the resolved entry's role, commit and summary), comparing case-insensitively whether the entry's full commit starts with the flag value — between its `readPostReviews` read and its `removeAcceptedEntry` settle, so the entry settled is the entry verified (a shell-side pre-read would race the drain's settled prune and could settle a different entry than the one checked); the check runs after the out-of-range arm and before the `settled` arm. The CLI fails on `identity-mismatch` with `post-merge review <n> is now <roleLabel> <shortSha> — the list changed since you read it; nothing changed` — the row's own vocabulary, role and 8-char short sha, so the sentence names what now holds the position. The prefix rule is what makes the pin usable from both surfaces the list feeds: the row prints the 8-char short sha and `reviews --json` carries the full commit; `sameSha` stays the dashboard sha twin's exact comparator (`acceptPostReviewBySha` takes no expected parameter and is unchanged).
- src/cli/cli-query-commands.ts: `cmdQuarantineRelease` scans an optional `--expect-test <test>` beside its position scan and compares it, after resolving `rows[position - 1]` and before `releaseQuarantinedTest`, against the row's `test` string exactly (the operator copies the name the row prints); a mismatch fails with `quarantined test <n> is now "<test>" — the list changed since you read it; nothing changed` and writes nothing. The core is unchanged — `releaseQuarantinedTest` is keyed by test name, so the compare is gap-free.
- src/cli/cli-salvage-command.ts: `cmdSalvageDrop` and `cmdSalvageApply` each scan an optional `--expect-file <path>` and compare it, after `patchAtOrDie` resolves the row and before `dropSalvagePatch` / the apply, against the row's `file` string exactly; a mismatch fails with `salvage patch <n> is now <file> — the list changed since you read it; nothing changed` and writes nothing. On `--apply` the compare precedes the `--dry-run` preview too — a drifted position refuses the preview as well, since the dry-run would answer about the wrong patch. Both cores are unchanged (`dropSalvagePatch` is keyed by file).
- The shared refusal tail is the family's: `— the list changed since you read it; nothing changed`, each sentence naming its position and what now sits there in the row's own vocabulary. A refusal is a prose failure with no JSON (the existing writes contract), and a match keeps today's confirmation line and `--json` shape byte-identical.
- src/cli/cli-help-text.ts: `[--expect-commit <sha>]` on the reviews stanza's `--accept` usage, `[--expect-test <test>]` on the quarantine line's `--release`, `[--expect-file <path>]` on the salvage line's `--drop` and `--apply`; completion derives the flags from the help stanzas, and test/completion.test.ts's pins name individual flags, not exhaustive sets — it re-runs green.
- docs/cli.md: the reviews row's `--accept` sentence, the quarantine row's `--release` sentence and the salvage row's `--drop`/`--apply` sentence name the flag, the identity it compares (the row's short sha / test name / patch file) and the refusal it buys; test/docs-cli-reviews-quarantine.test.ts, test/docs-cli-salvage.test.ts and test/docs-cli-salvage-mutate.test.ts pin the new claims the way they pin the rest of those rows. The "Scripting the writes" bullets keep their shapes — a refusal prints no JSON either way.
- Nothing else: the list and read-only forms (`reviews --show`, `quarantine --show`, `salvage --show`, the bare lists, `reviews --requeue-dropped`) never scan the flag, so the branches' existing unknown-flag gates name it — the family's "only applies" shape comes free. The browser twins stay unguarded here — the dashboard's accept resolves by commit (`acceptPostReviewBySha`) and the salvage dashboard handlers keep their position resolution (src/gui/gui-salvage-commands.ts); no core signature changes beyond `acceptPostReview`'s optional parameter, and `tumwater issues --show` is read-only.

**Files touched.** src/cli/cli-review-commands.ts src/review/post-merge-review-accept.ts src/cli/cli-query-commands.ts src/cli/cli-salvage-command.ts src/cli/cli-help-text.ts docs/cli.md test/cli-reviews.test.ts test/cli-quarantine.test.ts test/cli-salvage.test.ts test/docs-cli-reviews-quarantine.test.ts test/docs-cli-salvage.test.ts test/docs-cli-salvage-mutate.test.ts

**Acceptance criteria.**

- Given a review queue with two pending entries, `tumwater reviews --accept 1 --expect-commit <the second entry's commit, or an 8-char prefix of it, any case>` exits 1 with `post-merge review 1 is now <roleLabel> <shortSha> — the list changed since you read it; nothing changed`, post-review.json stays byte-identical (entry 1 still pending) and no warning event lands; the same command with entry 1's own commit — full or short, any case — accepts entry 1 with today's confirmation line and warning, and without the flag accepts as today. The out-of-range and `settled` refusals keep their wording. Pinned in test/cli-reviews.test.ts.
- Given a quarantine with two entries, `tumwater quarantine --release 1 --expect-test "<the second entry's test>"` exits 1 with `quarantined test 1 is now "<the first entry's test>" — the list changed since you read it; nothing changed` and quarantine.json stays byte-identical; with the matching name the release proceeds as today. Pinned in test/cli-quarantine.test.ts.
- Given two kept salvage patches, `tumwater salvage --drop 1 --expect-file "<the other patch's file>"` exits 1 with `salvage patch 1 is now <the first patch's file> — the list changed since you read it; nothing changed` and both patch files still exist; with the matching file the drop proceeds. `tumwater salvage --apply 1 --expect-file "<the other patch's file>"` refuses the same way with the checkout untouched, with and without `--dry-run` (the mismatched dry-run prints no "would apply" line); with the matching file the apply — or the preview — proceeds as today. Pinned in test/cli-salvage.test.ts.
- An empty expect value refuses naming the fix; a second occurrence or a missing value fails the branch's usage wording; the flag on a list or read-only form (`reviews --show`, `quarantine --show`, `salvage --show`, the bare lists, `reviews --requeue-dropped`) refuses naming the flag and writes nothing — the branches' existing gates, unchanged.
- `tumwater help` shows the flag on the three verbs' usage lines and the completion script offers them (test/completion.test.ts green); the docs rows and their pins name the flag and the identity it compares.
- The real tree passes at the change's merge: the cli-reviews, cli-quarantine, cli-salvage and docs-cli suites green, and a clean checkout's `tumwater reviews --accept 1` (no flag) behaves as today.

Verify: rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs), then `node scripts/check-permit.mjs node dist/test/test-runner.js cli-reviews cli-quarantine cli-salvage docs-cli-reviews-quarantine docs-cli-salvage docs-cli-salvage-mutate completion exports` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations). The three shells' scan helpers and the salvage row's `file` spelling are re-read at implementation time because main moves during a filing day — and the waiting expect-title series takes no file this entry touches beyond the shared help text and docs rows, so the entries merge in any order.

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
