# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the position-keyed prompt verbs a seen-identity guard — `tumwater prompt --cancel <n>`, `--top <n>`, `--bottom <n>` and `--edit <n>` (all three `--edit` forms) each take an optional `--expect-id <id>` flag carrying the prompt's stable id, the last uncovered member of the seen-identity guard family (questions answer merged 2026-12-22; the backlog verbs' parts 1/2 and 2/2 merged 2026-12-22 and 2026-12-23; reviews/quarantine/salvage merged 2026-12-23) — while the inbox is the most volatile position-keyed list the team has: every role run consumes a prompt (oldest-first dequeue), `--at`-scheduled prompts arrive between the operator's read and write, and `--top`/`--bottom` reorder the queue, so a position the operator's agent read at `--list` can hold another prompt by the time a verb runs — `--edit` replacing the wrong prompt's body (the family's only wrong-content write — silent, recoverable only by another edit), `--cancel` retracting the wrong instruction, `--top`/`--bottom` reordering the wrong prompt's delivery — and the writers print what they touched only after the write has landed; the identity exists and the writers already compute it — every queue file is born with the stable `tumwater:prompt-id <id>` marker (Paseo ACP part 3/10) and `cancelRolePrompt`, `movePromptToTop`/`movePromptToBottom` and `editRolePrompt` already resolve it through `promptIdFor` (src/inbox/inbox.ts — the marker, else the file stem for an older build's file) for their events, and `prompt --list --json` already prints the same `queuedListRows` rows the prose renders — but no verb checks the id and no surface shows it, the id being plumbing the list strips by design; the fix threads an optional expected id from the four shells through to the writers, the comparison riding the read each writer already performs (no new race window; a file gone by write time keeps today's `gone`/miss wording under `takeQueuedFile`'s race policy), a mismatch failing with `listChangedSentence`'s shared sentence naming the prompt now at the position and writing nothing, and `QueuedListRow` carrying the id so `prompt --list --json` shows it (the prose row unchanged — the plumbing stays stripped); no dashboard change (its inbox Edit is file-addressed already, `QueuedListRow.file`'s own policy) and no `tumwater guide` edit (the guide names the verbs, not every flag — the clause rides the help text and docs rows as the family's entries do) (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the one waiting entry — it shares no file with it: that entry takes src/operator/operator-guide.ts and test/operator-guide.test.ts, this takes the four inbox modules, the prompt stanzas of src/cli/cli-help-text.ts and the prompt rows of docs/cli.md, neither of which the waiting entry touches, so the two merge in either order; touches src/inbox/inbox.ts src/inbox/inbox-cancel.ts src/inbox/inbox-top.ts src/inbox/inbox-edit.ts src/inbox/prompt-commands.ts src/cli/cli-help-text.ts docs/cli.md test/inbox.test.ts test/inbox-cancel.test.ts test/inbox-top.test.ts test/inbox-edit.test.ts test/prompt-commands.test.ts test/cli-prompt-queue.test.ts test/docs-cli-steer-prompt.test.ts)

**Goal.** The four position-keyed prompt verbs refuse a write or reorder whose position now holds a different prompt, when the caller passes the id it read — the wrong-prompt cancel, reorder and body-replacement the guard family's other surfaces refuse — and `prompt --list --json` shows the id the guard takes.

**Approach (the flag on the four shells, the compare on the reads the writers already make).**

- src/inbox/inbox.ts: `QueuedListRow` gains `promptId: string`, computed in `queuedListRows` through `promptIdFor(e.text, e.file)` — the record's raw text (markers included) and basename are both already in hand there; `renderQueuedList` ignores the field (the prose row's bytes are unchanged), and `prompt --list --json`'s `{ prompts: [...] }` payload carries it additively (the one payload, two shapes — `promptListFrame` and `runPromptList` in src/inbox/prompt-commands.ts).
- src/inbox/prompt-commands.ts: the four position modes' scans (`--cancel`, `--top`, `--bottom`, `--edit` — the typed-text, `--file` and bare `$EDITOR` forms alike) pick up the optional `--expect-id <id>` and thread it into the writer call; an empty value refuses naming the fix; a second occurrence or a missing value fails the branch's usage wording; the flag on a non-position mode (`--list`, `--show`, enqueue) refuses naming the flag and writes nothing. The shell turns a moved outcome into `fail(listChangedSentence("prompt", position, currentId))` — exit 1, the sentence, nothing written, in prose and `--json` mode alike (a refusal is a refusal).
- The writers compare where they already read: `cancelRolePrompt`/`cancelListedPrompt` (src/inbox/inbox-cancel.ts), `movePromptToTop`/`movePromptToBottom` (src/inbox/inbox-top.ts) and `editRolePrompt`/`editListedPrompt` (src/inbox/inbox-edit.ts) each already resolve the position (`queuedFileAtPosition`, or `resolveListedQueue` to the role writer) and read the file, computing `promptIdFor(text, file)` for their event — the compare rides that same read: a mismatch returns a moved outcome carrying the position's current id (the module's outcome idiom beside `gone`/`ambiguous`/`missing`) and writes nothing. The `$EDITOR` edit form opens the editor first and refuses at the write when the queue moved during the session — the buffer discarded, nothing written, the sentence saying so.
- src/cli/cli-help-text.ts + docs/cli.md: the four verb lines' clauses gain the flag's sentence; test/docs-cli-steer-prompt.test.ts's row regexes follow.

**Acceptance criteria.**

- `tumwater prompt --edit 2 --expect-id <the id --list --json shows at another position> "new text"` exits 1 with `prompt 2 is now <current id> — the list changed since you read it; nothing changed`, every queue file byte-identical and no event logged; the same call with position 2's own id edits that prompt exactly as today — the typed-text, `--file` and bare `$EDITOR` forms alike, and `--at` composition unchanged.
- `--cancel`, `--top` and `--bottom` refuse the same way on a mismatch — nothing retracted, moved or evented — and behave byte-as-today without the flag; a position the queue no longer holds (the prompt consumed between read and write) keeps today's `gone`/miss wording with or without the flag (`takeQueuedFile`'s race policy untouched).
- `prompt --list --json` carries `promptId` on every row — the marker's id for a file this build wrote, the stem for an older build's file (the `promptIdFor` fallback) — while the prose list's bytes are unchanged and the dashboard's inbox payload is untouched.
- An empty `--expect-id` value refuses naming the fix; the flag on `--list`, `--show` or enqueue refuses naming the flag and writes nothing.
- The writer pins extend per verb — mismatch, match, absent — over the existing rigs in test/inbox-cancel.test.ts, test/inbox-top.test.ts and test/inbox-edit.test.ts, and the CLI pins land in test/prompt-commands.test.ts and test/cli-prompt-queue.test.ts; the row-field pins (marker id and stem fallback) land in test/inbox.test.ts. No new src export joins (the guard rides the existing exported functions), so the exports filter stays green.

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs — the worktree dist is stale at slot setup), then `node scripts/check-permit.mjs node dist/test/test-runner.js <the test names above>` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates plans-citations). The four modes' scan bodies, the writers' read points and the list payload's row shape are re-read at implementation time because main moves during a filing day.

### Make the budgeted gate run the registered policy scans that read a changed data file — a PLANS.md, BUGS.md, BUGS-FIXED.md, PLANS-DONE.md, QUESTIONS.md, `plans/` design-doc or docs/glossary.md edit selects none of the twelve scans that police those files today, so a duplicate heading, a stray placeholder, a malformed stamp, a missing final newline, a stale design-doc header or a drifted glossary table merges green on exactly the changes that could violate it and only the main watch's after-the-fact full check reddens main — while the code arm is already covered: `selectAffected`'s `codeChanged` path fires all twenty-two `POLICY_SCANS` at distance 0 for any src/test change, but no data-file arm exists: the live scans locate the tree through `repoRoot` (test/helpers/repo-root.ts) rather than naming a file through a `new URL` literal, so no dependency edge reaches them from the data files they read, and only `backlog-structure.test.ts` is reached at all (its `new URL("../../PLANS.md", import.meta.url)` literal edges PLANS.md) — measured against the compiled graph at ea0d8f7bc: `selectAffected(["PLANS.md"])` returns 7 tests and zero policy scans, `["BUGS.md"]` 6 and zero, `["QUESTIONS.md"]` 5 and zero, `["plans/agent-backends.md"]` 5 and zero, `["docs/glossary.md"]` 5 and zero, and `["docs/invariants.md"]` reaches only `invariants-doc` through its URL literal — and INV-DB1's Guarantee codifies the hole ("A scan with no distance (the change mapped to no code, so no new offender is possible) is ranked like every other test and not force-kept") beside the pin arm "(including that a doc change reaches no scan)", while the 2026-11-19 finding (a raw-`os.tmpdir()` offender merged and left main red) and the 2026-12-19 registration fix established the rule the data arm breaks — the scans are the only tests that catch a new policy offender, so a change that adds one must fail the gate that merges it — and the paths through a malformed backlog edit are open: every role's backlog edit (plan, bugfix and steward runs) and the operator's primary steering path (their own agent editing PLANS.md and BUGS.md, landed through `tumwater land`) go through direct file edits the write door does not guard, so the merge gate's scans are their only detector, and the merge-time in-lock check runs the same budgeted gate command (`check.mergeCommand` falls back to `gateCommand`) (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the two waiting entries — it shares no file with either: the expect-id guard entry takes the four inbox modules, the prompt stanzas of src/cli/cli-help-text.ts and the prompt rows of docs/cli.md, the page-operator entry takes src/events/event-notify.ts, docs/config.md and test/event-notify.test.ts, this takes test/affected-tests.ts, test/affected-tests.test.ts and docs/invariants.md's INV-DB1 fields only, so the three merge in either order; re-read `selectAffected`'s seed loop, the scanner-injection block and INV-DB1's current text at implementation time because main moves during a filing day; touches test/affected-tests.ts test/affected-tests.test.ts docs/invariants.md)

**Goal.** A change whose files are data files the registered policy scans read as data — the live backlog files, the two archives, the `plans/` design docs, docs/glossary.md, docs/invariants.md — now selects each scan that reads the changed file at distance 0, force-kept by the budget like the code arm's, so a malformed backlog edit fails the authoring gate and the merge-time in-lock check instead of merging and leaving the main watch to redden main after the fact.

**Approach (a data-file map beside the code arm, in the selector itself).**

- test/affected-tests.ts: a new `POLICY_SCAN_DATA` — a readonly map from each data-reading policy scan's test id to the repo-relative data files it reads, exact paths or trailing-`/` directory prefixes — encoding the read sets measured from each scan's own file reads at this filing: `"PLANS.md"` → live-planned-duplicates, live-archive-duplicates (the plans pair), stray-placeholders, backlog-stamps, final-newline; `"BUGS.md"` → live-bug-duplicates, live-archive-duplicates (the bugs pair), fixed-validation-gaps, stray-placeholders, backlog-stamps, final-newline; `"PLANS-DONE.md"` → archive-heading-duplicates, design-doc-headers, live-archive-duplicates, final-newline; `"BUGS-FIXED.md"` → archive-heading-duplicates, fixed-validation-gaps, live-archive-duplicates, final-newline; `"QUESTIONS.md"` → live-questions-duplicates, stray-placeholders, final-newline; `"plans/"` → design-doc-headers, glossary-table-sync, final-newline; `"docs/glossary.md"` → glossary-table-sync, final-newline; `"docs/invariants.md"` → invariants-doc, final-newline; `""` (the whole tree) → final-newline (its read set is every tracked file, `git ls-files`). The implementer verifies each scan's actual read set from its code before encoding — the lists above come from the scans' headers and file reads at this filing, and `unlanded-series-claims` stays out as a code-only reader (it scans src/ and test/ comments, the code arm's) — and every key must be a `POLICY_SCANS` member. In `selectAffected`, a changed file inside a scan's data set (exact match or under the prefix) visits that scan at distance 0 beside the existing `codeChanged` injection — the code arm is unchanged: any src/test change still fires all twenty-two at 0, and the ten code-only readers (comment-width, exports, retired-names, vocabulary, runtime-deps, timing-bound, qa-menu-completeness, repo-fixtures, help-brace-list-readers, unlanded-series-claims) stay on that arm alone. The `""` entry gives final-newline its faithful reach: any changed file, including a lint-only one, can drop a final newline, and the scan is cheap (the set's measured 0.1–5 s band).
- test/affected-tests.test.ts: pins in the family's shape — over the real compiled graph, a change set of only `"PLANS.md"` selects live-planned-duplicates, live-archive-duplicates, stray-placeholders, backlog-stamps and final-newline, and no policy scan outside the map's PLANS.md readers; `"plans/<name>.md"` selects design-doc-headers and glossary-table-sync; `"docs/glossary.md"` selects glossary-table-sync; `"BUGS-FIXED.md"` selects fixed-validation-gaps and archive-heading-duplicates; a code change still fires every policy scan at distance 0 (the existing arm preserved); an unrelated doc (`"README.md"`) still selects no policy scan — the existing pin's "(including that a doc change reaches no scan)" arm updated to exactly this split; and a registration-consistency case: every `POLICY_SCAN_DATA` key is a `POLICY_SCANS` member, beside the existing real-tree pin whose comment accepts the set as the one registration.
- docs/invariants.md INV-DB1: the Guarantee gains the data arm — the scans rank at distance 0 for any change to the data files they read as well as any src/test change — correcting the "the change mapped to no code, so no new offender is possible" clause to name the data-file arm, the heading's "for any code change" extended to match, and the three field labels, cited paths and every **Pinned by.** quoted title kept verbatim so test/invariants-doc.test.ts stays green.
- Nothing else: no src change, no test-runner.ts edit (the selection flows through the existing `affectedTestFiles` path), no new scan and no `POLICY_SCANS` membership change, no docs/cli.md or README row (no command or flag changes), no write-door or merge-repair edit (the scans stay the detector — the repair family's shapes are the merge lock's, this is the gate's), and no guide or steering-doc edit.

**Acceptance criteria.**

- Over the real compiled graph, `selectAffected` of a change set holding only `"PLANS.md"` includes every policy scan whose data set contains PLANS.md — today none; after, live-planned-duplicates, live-archive-duplicates, stray-placeholders, backlog-stamps and final-newline — and the same for each of the other data files with the scan lists above, pinned in test/affected-tests.test.ts.
- A planted duplicate `## Planned` heading in a PLANS.md-only change reddens the authoring gate: the gate command run over a scratch checkout carrying that edit alone fails on live-planned-duplicates (the selection pin plus the scan's own planted-fixture arm), where today it passes green — and the same shape for a stray placeholder in a BUGS.md-only edit (stray-placeholders) and a final-newline-less docs/glossary.md edit (final-newline).
- A code change still fires all twenty-two policy scans at distance 0 (the existing pins green, arms preserved), and an unrelated doc change still selects no policy scan.
- Every `POLICY_SCAN_DATA` key is a registered `POLICY_SCANS` member; the real-tree budget pin passes over the real compiled graph.
- The invariants-doc gate is green over the INV-DB1 edit — labels, cited paths and verbatim Pinned-by titles intact.

**Verify:** rebuild (node scripts/tsc.mjs, then scripts/stamp-build.mjs — the worktree dist is stale at slot setup), then `node scripts/check-permit.mjs node dist/test/test-runner.js affected-tests invariants-doc final-newline live-planned-duplicates stray-placeholders backlog-stamps` from the built tree — confirm its "running N file(s)" line names every file passed — plus the backlog gate files for this filing's PLANS.md edit (backlog-stamps backlog-structure stray-placeholders live-planned-duplicates live-bug-duplicates live-archive-duplicates). A scratch `selectAffected` measurement over the built graph (as this filing's) is the quick pre-gate check: each data-file change set must name its scans before the suite runs.

### Page the operator on the two silent stops: a post-merge review dropped at its failure limit, and the GitHub-issues mirror going dark (planned 2026-12-23 by the plan role; standalone — no sibling series; independent of the prompt-verbs `--expect-id` entry now under ## Planned, which takes src/inbox/*, src/cli/cli-help-text.ts, docs/cli.md and the inbox/prompt tests — none of which is src/events/event-notify.ts or docs/config.md; anchors verified at c81ca50e9 and unchanged at 336397ba9 — NOTIFY_EVENT_TYPES in src/events/event-notify.ts (the fourteen-member list; review_dropped and github_issues_unavailable absent, and the header comment enumerating the logging sites), the review_dropped formatter ("review dropped for <sha> after repeated failures: <reason> (commit stays on main unreviewed)") in src/events/event-format-review.ts, the drop path src/review/post-merge-review-settle.ts settlePostReviewOutcome/fileDroppedReview over POST_REVIEW_FAILURE_LIMIT (src/review/post-merge-review.ts), the mirror-outage path src/github/issue-scan.ts polled by src/orchestrator/orchestrator-poll.ts, the literal pin and the per-type spawn cases in test/event-notify.test.ts, docs/config.md's Notify events table and its data-driven in-order pin in test/config-doc.test.ts, and the merged budget_fallback paging precedent whose shape this entry copies)

**Goal.** The `notify` hook pages the operator on the states that hold the team or need a human —
but two silent stops are log-only. `review_dropped` fires when a post-merge review gives up at
POST_REVIEW_FAILURE_LIMIT and its commit stays on main unreviewed: the review safety net is gone
on a change that already merged, and the operator hears of it only if they run `tumwater logs` or
`tumwater report` (which counts dropped reviews per role). `github_issues_unavailable` fires once
per outage when the issues scan finds gh missing, logged out or unable to list after it was usable:
the mirror the README headlines ("reads the repo's open issues hourly and closes the ones a
finished entry fixed") has stopped, and fixing it is a human act (a `gh` login) that nothing pages
for. Both events are logged by the orchestrator's own process, both are already deduplicated at
their log sites (one per drop, one per outage), and both fit the allowlist's stated character —
a hold, a failure, or a state only a human can clear.

**Approach.** Copy the merged budget_fallback paging precedent — "Page the operator when the
budget cap is reached and the team switches to its cost-free fallback" in PLANS-DONE.md — no new
plumbing:

1. Add `"review_dropped"` to NOTIFY_EVENT_TYPES in src/events/event-notify.ts directly after
   `"merge_failed"` (the same merge/review family) and `"github_issues_unavailable"` directly
   after `"entry_refused"`, before `"supervisor_exit"` (which stays last — it is paged from the
   supervisor process, not the orchestrator), each with a per-line comment naming the state.
2. Extend the header comment's logging-site enumeration with the two new loggers: src/review/
   post-merge-review-settle.ts (reached from the runner's settlePostReviewOutcome and the merge
   drain's fileDroppedReview) and src/github/issue-scan.ts (polled by src/orchestrator/
   orchestrator-poll.ts). Both are inside subscribeEvents' scope, so the notifier, the Paseo
   watcher's line set (isPaseoNotifyWorthy) and the shared per-type gap gate pick the types up
   with no further edit.
3. Update test/event-notify.test.ts's literal deepEqual pin to the new list in order, and add one
   spawn case in the file's existing per-type pattern (the recording command that appends
   `TYPE|ROLE|MESSAGE`) proving a review_dropped event spawns the hook once with
   TUMWATER_EVENT_TYPE=review_dropped and TUMWATER_EVENT_MESSAGE the formatter's line.
4. docs/config.md's Notify events table gains a `review_dropped` row after the `merge_failed` row
   and a `github_issues_unavailable` row after the `entry_refused` row — the array's order is the
   table's order (test/config-doc.test.ts is data-driven over both and needs no edit).

No change to docs/invariants.md (INV-A13 binds the file's symbols, never the member list — as
the budget_fallback precedent stated), to docs/how-it-works.md (its notify claims name the budget
types, which stay on the list), to `tumwater notify --test` (still sends `merge_failed`), or to
the report fold (review_dropped counts there independently; github_issues_unavailable is
deliberately absent from the report fold, per report-usage-fold.ts's own comment).

**Files touched.** src/events/event-notify.ts docs/config.md test/event-notify.test.ts

**Acceptance criteria.**

1. NOTIFY_EVENT_TYPES contains `review_dropped` directly after `merge_failed` and
   `github_issues_unavailable` directly after `entry_refused`, before `supervisor_exit`; the
   literal pin in test/event-notify.test.ts deep-equals the new fourteen-plus-two list in that
   order and passes.
2. docs/config.md's Notify events table lists every NOTIFY_EVENT_TYPES entry in order — the
   data-driven pin in test/config-doc.test.ts passes without editing it — and each new row is two
   cells with both cells non-empty.
3. A `review_dropped` event appended to the event log spawns the configured notify command once
   with TUMWATER_EVENT_TYPE=review_dropped and TUMWATER_EVENT_MESSAGE the formatter's rendered
   line ("review dropped for <sha> after repeated failures: …"), subject to the shared once-a-
   minute per-type gap — pinned by the new spawn case in test/event-notify.test.ts.
4. `tumwater paseo watch` pages both new types (its line set is the allowlist plus
   `paseo_notify_test`) — the dynamic pins in test/paseo-watch.test.ts pass without editing.
5. The change touches exactly the three files named above (git diff), `tumwater notify --test`
   still sends `merge_failed`, and docs/invariants.md and docs/how-it-works.md are unedited.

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
