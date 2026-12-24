# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the ACP `/plan --list` and `/bug --list` the CLI list scan's read-only filters — `--grep <text>`, `--ready`, `--held` and `--older-than <days>` — so the fourth steering surface's queue view narrows like the terminal's: the dashboard's backlog card carries a grep search, a role picker and ready/held tabs, and the CLI's list shells scan their filters through `parseListArgs` in src/cli/cli-backlog-view.ts (including the `--older-than` that landed the same day), but the ACP handler refuses every word after `--list` with "takes no arguments" and its one rendering seam `renderActiveListText` — the export its doc comment names "the one seam the ACP `/plan --list` and `/bug --list` replies render through" — is pinned to the unfiltered `activeListView` call (null grep, null olderThan, no hold flags), so an operator on the phone or web sees the whole queue unfiltered and must leave Paseo to sweep a stale backlog with the CLI, while `/plan --list --grep stale --older-than 14` could answer the terminal's exact text through the same seam — the fix gives `renderActiveListText` an optional flags argument that runs the CLI's own `parseListArgs` scan (every value and repeat refusal keeps the CLI's wording), refuses the forms a one-shot prose reply cannot honour (`--done`, whose finished entries render through a separate builder, and `-f/--follow` and `--json`, each with a sentence naming the snapshot), refuses leftover words with a usage sentence naming the four filters, applies the scan's existing private rivals (`refuseListDoneRivals`'s "-n needs --done" wording and `refuseListHoldRival`'s mutual exclusion), and filters through the same private `activeListView`/`activeListEmptyLine`/`activeListProse` the unfiltered path already uses, and the ACP `fileBacklogHandler`'s `--list` arm passes `rest.slice(1)` through this file's existing `withCliWording` helper — whose `CliExit`-to-sentence conversion `resolveRoleWord` already proves — so the phone reply is the CLI's prose by construction (planned 2026-12-23 by the plan role; standalone — no sibling series and no dependency on the unmerged plugin abort-control entry `## Planned` also carries once it merges: that entry takes the plugin's control surface and docs/paseo.md's panel sentence, this takes src/cli/cli-backlog-view.ts, src/acp/acp-commands.ts and docs/paseo.md's command-table rows — no shared file but docs/paseo.md and no shared hunk within it; the CLI's own list shells, the `--show` arm, the filing arm and every plugin file are untouched — re-read the scan, the refusal helpers, the seam, the dep wiring, the handler arm, the two test files' fakes and the docs rows at implementation time because main moves)

**Goal.** From a Paseo session on an initialized checkout, `/plan --list` and `/bug --list` answer the CLI's filtered active-list prose: `--grep <text>` keeps the entries whose heading or body contains it under the unfiltered list's numbering, `--ready`/`--held` keep the eligible and held rows, `--older-than <days>` keeps the entries whose filing stamp ages to at least that many days and keeps undated entries — the CLI's bound rule — and the filters compose. Every refusal keeps the wording it already has: a bad filter value or a repeat refuses with the CLI's own sentence, and a word that is not a filter still refuses — with a usage sentence that now names the four filters. `/plan --list` with no filters answers byte-identically to today, and the `--show <n>` arm, the filing arm and the CLI's own list behavior are unchanged.

**Approach.** (1) src/cli/cli-backlog-view.ts — widen the exported `renderActiveListText(root, command, flags?: readonly string[])`: an absent or empty `flags` keeps today's unfiltered render byte-identical (no caller passes flags except the new ACP arm); with flags, run the file's private `parseListArgs(flags, command)` — the same scan the CLI shells use, so the `--grep`/`--older-than` value rules, the repeat guards and the `fail()` wording are the CLI's own — then refuse, in order: `--done` ("--done lists the finished entries — <command> --list answers the active queue"); `refuseListDoneRivals` (so a bare `-n` keeps the CLI's "-n needs --done (it limits the finished entries listed)" sentence); `refuseListHoldRival` (its mutual-exclusion sentence); `--json` and `-f/--follow` individually (each a sentence naming that the ACP reply is one prose snapshot, not a live or data view); then a non-empty `parsed.rest` (the usage sentence naming `--grep`, `--ready`, `--held` and `--older-than` and pointing at the filing form). With the scan clean, render through the same private `activeListView(root, bugSection, sectionTitle, grep, olderThan, ready, held)`, `activeListEmptyLine` and `activeListProse` the unfiltered path uses, so the filtered reply keeps the CLI's numbering, hold marks, claim marks, age suffixes and blocked-series grouping. (2) src/acp/acp-commands.ts — widen `TeamControlDeps.listBacklog` to `(root: string, kind: "bug" | "plan", flags: readonly string[]) => string` (the deps factory's wiring keeps pointing at `renderActiveListText`, which now takes the flags); the `fileBacklogHandler`'s `--list` arm drops its `rest.length > 1` refusal and returns `withCliWording(root, () => deps.listBacklog(ctx.root, kind, rest.slice(1)))` — the `runInCliIo` capture turns the scan's `CliExit` into the CLI sentence as the reply, the conversion `resolveRoleWord` already ships; update the arm's doc comment and the `plan`/`bug` COMMANDS `inputHint`s to "[--list [--grep <text> | --ready | --held | --older-than <days>] | --show <n>] | <title> + body lines" so `/help` and the composer placeholder show the shape. (3) docs/paseo.md — the `/plan` and `/bug` command-table rows name the filters ("or --list the queue, taking --grep, --ready, --held and --older-than, or --show one in full"). No CLI shell, `--show` arm, filing arm, plugin file or role prompt changes; the plans/paseo-acp.md command table stays as its dated audit record.

**Files touched.** src/cli/cli-backlog-view.ts (`renderActiveListText`'s optional flags argument and the refusal order); src/acp/acp-commands.ts (the `listBacklog` dep type, the `--list` arm, the arm's doc comment, the two `inputHint`s); docs/paseo.md (the two command rows); test/backlog-write-list.test.ts (beside the three existing `renderActiveListText` pins: a `--grep` seed arm keeping matching rows under unfiltered numbers, an `--older-than` arm keeping a dated entry at or above the bound and an undated one, a `--ready`/`--held` arm pair, and the refusal pins — a bare `-n`'s CLI sentence, `--ready --held`'s exclusion sentence, `--done`/`--json`/`-f`'s new sentences, and a leftover word's usage sentence); test/acp-backlog-commands.test.ts (the fake's `listBacklog` record carries the flag tokens; `/plan --list --grep stale` passes them through and answers the fake's prose; the two "a word after it refuses" pins become a leftover-word pin with the new usage sentence, joined by real-seam refusal arms — a valueless `--grep`, `--done`, `--json` and `-f` — driving the real `renderActiveListText` through `runAcpCommand` and asserting the CLI's or new sentence as the refusal with the call record empty).

**Acceptance criteria.** Given a seeded repo with one held plan dated 30 days ago, one eligible plan dated today, and one undated bug: (1) `/plan --list --grep stale` answers the exact text `tumwater plan --list --grep stale` prints for the same repo state — same numbering, marks and age suffixes — pinned by driving the real seam at both levels. (2) `/bug --list --older-than 14` answers only the dated bug at 30 days and keeps the undated one; `/plan --list --ready` keeps only the held plan; `--ready --held` refuses with the CLI's mutual-exclusion sentence. (3) `/plan --list --grep` (no value) refuses with the CLI's own value sentence — the `withCliWording` conversion, not a crash — and nothing is filed, committed or woken (the call record proves it). (4) `/plan --list extra` refuses with the usage sentence naming the four filters. (5) `/plan --list --done`, `--json` and `-f` refuse with the sentences naming the active queue and the one-shot prose reply. (6) `/plan --list` with no filters answers byte-identically to today — the two existing verbatim pins pass unchanged. (7) `/help` shows `/plan` and `/bug` with the filter shape, and docs/paseo.md's two rows name the filters. (8) The CLI's own list behavior is unchanged — the existing `renderActiveListText` unfiltered pins and the CLI list tests pass untouched.

### Give ACP `/questions` the CLI list scan's two read-only filters — `--grep <text>` and `--role <id>[,<id>...]` — so the phone-side queue view narrows like the terminal's: `tumwater questions --grep`/`--role` narrow the open list through `questionListPayload`'s own `filterOpen` (src/backlog/backlog-question-answer.ts — kept rows keep their unfiltered file-order numbering, `--role` matches the heading's `(asked by …)` asker clause and `--grep` the heading or body), but the ACP handler refuses every word after `/questions` except `--show <n>` and its `readOpenQuestions` dep is pinned to the unfiltered `questionListPayload(root)` call, so an operator on the phone or web sees every open question unfiltered and must leave Paseo to narrow a long question list with the CLI, while `/questions --grep stale --role qa` could answer the CLI's kept rows through the same payload — the fix parses `--grep <text>` and `--role <id>[,<id>...]` in `questionsHandler` inside the file's `withCliWording` scope (a valueless `--grep` refuses with its own sentence, a flag-shaped token stays filter text as the CLI's value-scored-filter rule keeps, a repeat refuses with the CLI's "may only be given once" wording, and `--role`'s value parses through the CLI's own `parseRoleListFlag` against `deps.knownRoleIds`, so an unknown id or an empty list answers the CLI's sentence), passes the parsed pattern and roles through the widened `readOpenQuestions` dep — `questionListPayload` already takes both, so kept rows arrive under their unfiltered numbers and `/answer <n>` keeps consuming the same numbers — renders them in the handler's existing line shape, answers a pinned empty-filter sentence when the filters keep nothing, and refuses `--show` mixed with either filter and any leftover word with a usage sentence naming the three forms (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and test/acp-backlog-commands.test.ts with the in-flight `/plan`/`/bug --list` filters entry `## Planned` also carries, but takes different lines of each — `questionsHandler`, the `readOpenQuestions` dep and the `questions` COMMANDS row versus the `fileBacklogHandler` `--list` arm, the `listBacklog` dep and the `plan`/`bug` rows, and the questions pins versus the backlog-list pins within the test file — so the two merge in either order and a later merger rebases on the earlier's insertion lines; docs/paseo.md's `/questions` row versus that entry's `/plan`/`/bug` rows, disjoint lines; no CLI shell, `questionListPayload`/`filterOpen`/`rolesMatch` or plugin file change, no new module and no POLICY_SCANS registration; re-read the handler, the dep, the COMMANDS row, the fake's call records, the refusal pin list and the docs row at implementation time because main moves)

**Goal.** From a Paseo session on an initialized checkout, `/questions --grep <text>` keeps the open questions whose heading or body contains it, `/questions --role <id>[,<id>...]` keeps the ones whose `(asked by …)` clause names a listed role (a base id takes its instances; a heading with no asker clause is excluded by any role scope), and the two compose — the kept rows render in the handler's existing line shape under their unfiltered file-order numbers, so `/answer <n>` keeps consuming the number the unfiltered list showed. When the filters keep nothing, the answer is the pinned empty-filter sentence; `/questions` with no filters, `/questions --show <n>` and `/answer` are unchanged and answer byte-identically to today. Every refusal reads and records nothing — no `readOpenQuestions` call is recorded.

**Approach.** (1) src/acp/acp-commands.ts — widen the `TeamControlDeps.readOpenQuestions` member to `(root: string, pattern?: string, roles?: readonly string[]) => ReturnType<typeof questionListPayload>` (the production wiring `readOpenQuestions: questionListPayload` already accepts both optional params; `answerHandler`'s and the `--show` arm's unfiltered call sites compile unchanged — the params are optional — and the doc comment names the filters). Widen `questionsHandler`'s scan: when `--grep` or `--role` appears in rest, run the parse-and-render inside the file's `withCliWording(ctx.root, …)` scope so every `fail()`-based refusal answers the CLI's sentence — each filter consumes the next word as its value, an absent value refusing (`--grep` with "--grep needs text: /questions --grep <text>"; `--role` hands the empty value to `parseRoleListFlag`, whose `ROLE_VALUE_ERROR` — "--role needs a role id (e.g. `--role feature`)" — is the CLI's own), a flag-shaped `--grep` token stays filter text (the value-scored-filter rule `takeValuedFlag`'s doc names, so `--grep --role qa` keeps `--role` as pattern text and then refuses the leftover `qa`), a repeat refuses through `rejectRepeatFlag` ("--grep may only be given once"), and `--role`'s value parses through `parseRoleListFlag(["--role", value], deps.knownRoleIds(root))` (the flag-looking-value guard, the empty-piece refusal and the unknown-role sentence are the CLI's own — the conversion `resolveRoleWord` already proves); the kept rows render through the handler's existing line builder over the payload's `questions` — `position` is already the unfiltered index `filterOpen` assigns, so numbering survives the filter with no extra code — closing with the same answer form, and an empty kept list answers "No open questions match — /questions without filters lists the whole queue.". Outside the scope, two new refusals in the handler's existing `throw new Error` voice: `--show` with `--grep`/`--role` ("--show answers one question in full — --grep and --role narrow the list; pick one form") and a leftover word ("/questions takes --show <n>, --grep <text> or --role <id>[,<id>...] — the two filters compose"). The `--show <n>` arm, `answerHandler` and `statusText`'s open-questions count are untouched. (2) The `questions` COMMANDS row: inputHint `[--show <n>] | [--grep <text>] [--role <id>[,<id>...]]` and description "list the open questions — narrowed by --grep or --role — or show one in full", so `/help` shows the shape. (3) docs/paseo.md — the `/questions` row becomes `| /questions [--show <n> | --grep <text> | --role <id>[,<id>...]] | list the open questions (the two filters compose and keep the unfiltered numbers), or show one in full |`. No CLI shell, no `questionListPayload`/`filterOpen`/`rolesMatch` edit, no plugin file or role prompt change; the plans/paseo-acp.md command table stays as its dated audit record.

**Files touched.** src/acp/acp-commands.ts (the `readOpenQuestions` dep type and doc comment; `questionsHandler`'s scan, the filtered render and the two new refusals; the `questions` COMMANDS row's inputHint and description); docs/paseo.md (the `/questions` row); test/acp-backlog-commands.test.ts (the fake's `readOpenQuestions` call record and the new arms below). test/acp-commands.test.ts needs no edit — its fake's `readOpenQuestions: () => …` is assignable to the widened member and its `/help` pin does not quote the questions row.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) seeded with three open questions — Q1 asked by `feature` with no "stale" anywhere, Q2 asked by `qa` with "stale" in its body, Q3 with no asker clause and "stale" in its heading: (1) the real-payload arm — a deps override wiring `readOpenQuestions` to the real `questionListPayload` — `/questions --grep stale` answers the Q2 and Q3 rows under their unfiltered numbers (Q2 keeps number 2, not 1), `/questions --role qa` answers only Q2, `/questions --role qa --grep stale` answers their intersection, and `/questions --role feature` answers Q1 and excludes Q3's asker-less heading (the CLI's rolesMatch rule). (2) The fake-driven arm — `/questions --grep stale --role qa` records the call carrying both the pattern and the role ids and answers the fake's kept rows under the payload positions the fake seeded (positions 2 and 5 render as "2." and "5." lines), closing with the answer form; `/questions --grep nothing` over a fake that keeps nothing answers "No open questions match — /questions without filters lists the whole queue.", while bare `/questions` over the same fake keeps today's "No open questions — the team files one when it needs your decision." (3) The refusal arms each reject with their sentence and record no `readOpenQuestions` call: a valueless `--grep`, `--grep` twice, `--role nosuchrole` (the CLI's unknown-role sentence over the fake's known ids), `--show 1 --grep x` (the pick-one-form sentence) and `/questions whatever` (the usage sentence — the existing pin list's "/questions whatever" arm moves here from the --show sentence; the `--show`, `--show x`, `--show 0`, `--show -1`, `--show 1 extra` and `--show 1 --show 1` arms keep the --show sentence). (4) `/questions --show 2` and `/answer 2 do it` answer byte-identically to today (the existing pins pass untouched), `/help` shows the questions row with the new inputHint and description, and docs/paseo.md's `/questions` row names the filters.

**Anchors verified at main 686adb909.** The handler and its surface — `questionsHandler`, `answerHandler`, the `readOpenQuestions` member of `TeamControlDeps` and its `questionListPayload` wiring, the `questions` COMMANDS row, `withCliWording` and `resolveRoleWord` in src/acp/acp-commands.ts. The filter core (called as it stands, never edited) — `questionListPayload`, `filterOpen`, `rolesMatch`, `questionAsker` and `ROLE_VALUE_ERROR`'s home in src/backlog/backlog-question-answer.ts and src/cli/cli-args.ts (`parseRoleListFlag`, `rejectRepeatFlag`, `rejectFlagLookingValue`). The pins — test/acp-backlog-commands.test.ts's `fakeDeps` (its `knownRoleIds`, its `readOpenQuestions` call record and its `questions` override), the questions list/empty/`--show` pins and the refusal list whose "/questions whatever" arm moves; test/acp-commands.test.ts's `/help` pin and command-name deepEqual (unchanged by the row's inputHint/description); test/docs-paseo.test.ts's name-presence check (the row keeps naming `/questions`). The records — docs/paseo.md's `/questions` row; the plans/paseo-acp.md command table stays a dated audit record.

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the CLI's `ROLE_VALUE_ERROR`, unknown-role and repeat sentences, the handler's pinned refusals and the fake's seeded positions — never from calling `questionListPayload` or the handler to compute them. One plausible bug per side the pins must catch: a filtered render renumbering from 1 (the kept row's position recomputed instead of read from the payload) fails the unfiltered-numbering pin, and a filter parsing `--role`'s value outside the `withCliWording` scope (an unknown role escaping as a raw `CliExit` instead of the CLI sentence) fails the `--role nosuchrole` refusal pin.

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
