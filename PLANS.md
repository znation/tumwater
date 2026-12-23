# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give the ACP session the inbox view — `/inbox` lists every role's queued prompts as the prose `tumwater prompt --list` prints, so a Paseo agent can see what is waiting instead of only the count `/status` carries (planned 2026-12-23 by the plan role; standalone — no sibling series, the only entry under ## Planned; read-only — the position verbs stay on the CLI and dashboard; touches src/acp/acp-commands.ts src/inbox/prompt-commands.ts docs/paseo.md test/acp-commands.test.ts test/acp-backlog-commands.test.ts; re-read the COMMANDS table, the offered-names pin and the docs/paseo.md command table at implementation time because main moves)

**Goal.** A session over ACP can enqueue a prompt (`/prompt <role> <text>`) and see that the inbox holds N prompts (`/status`'s `Inbox: N prompts queued.`), but nothing lets it read what is actually queued — the CLI (`tumwater prompt --list`) and the dashboard's Inbox tab can, a Paseo agent cannot. Add `/inbox`: a read-only command whose reply is the whole team's queue rendered through the inbox's own renderer, byte-identical to the prose `tumwater prompt --list` prints for the same queue state — the director's section first, then each catalog role's, each prompt numbered from 1 with its `queued <age>` (or `delivers in <duration>`) suffix and its `[N of 4096 chars]` size bracket.

**Approach.** One shared read, one handler, no new surface logic:

- **src/inbox/prompt-commands.ts** — export `renderWholeInbox(root: string): string`, a one-line wrapper over the module's private `promptListFrame`: `promptListFrame(root, [], null, knownRoleIdsCached(root))`. That is exactly the CLI's unscoped `prompt --list` path — no `--role`, no `--grep` — so it returns `renderQueuedList(rows, Date.now(), DIRECTOR_PROMPT_MAX_CHARS)` when prompts are queued and the CLI's own empty-inbox line `every inbox is empty` when none are. The id set is the cached, never-throwing `knownRoleIdsCached(root)` the list mode uses, so a transiently broken `tumwater.json` cannot take `/inbox` down (the same resilience `prompt --list` carries). The single renderer and single empty string mean the ACP reply cannot drift from the CLI's on order, numbering, the age/countdown wording or the size bracket.
- **src/acp/acp-commands.ts** —
  - a `COMMANDS` row after `prompt`: `{ name: "inbox", inputHint: "", description: "list the prompts queued for every role" }`. The picker's order is the table's order and `/help` derives from the table, so the row lands in both without further edits.
  - a required `TeamControlDeps` member `listInbox: (root: string) => string`, documented as the CLI's unscoped `prompt --list` prose; `defaultTeamControlDeps()` wires it to `renderWholeInbox`. The ACP server builds its controls by spreading `defaultTeamControlDeps()` (src/acp/acp-server.ts), so the member needs no server-side wiring.
  - `inboxHandler: CommandHandler` returning `deps.listInbox(ctx.root)` verbatim — the reply is the core's prose, empty case included, so the handler adds no wording of its own.
  - a `HANDLERS` entry `inbox: inboxHandler` after `prompt`. `/inbox` is a command turn like `/questions`: only `/prompt` texts are intercepted by `parsePromptCommand`, so no server change is needed for `/inbox` to route to the handler.
  - Availability needs no change: `availableCommandNames` already offers every table row but `/init` in an initialized session (and `/start` only while the team is down), so `/inbox` is offered whenever the session is initialized and the team's liveness is irrelevant — the queue files exist on disk whether or not the team runs.
- **docs/paseo.md** — a command-table row after `/prompt`: ``| `/inbox` | list the prompts queued for every role |``. test/docs-paseo.test.ts reads the source `COMMANDS` rows and pins that the doc names every registered command, so the row and the doc line together keep that pin green with no test edit.
- **Read-only scope.** `/inbox` lists; it does not cancel, move or edit. The position verbs (`--cancel`/`--top`/`--bottom`/`--edit`, with their `--expect-id` guards) stay on the CLI and the dashboard's Inbox tab; adding them to ACP is a later entry if the gap proves real.

**Files touched.** src/acp/acp-commands.ts (COMMANDS row, `TeamControlDeps.listInbox`, `defaultTeamControlDeps` wiring, `inboxHandler`, HANDLERS entry), src/inbox/prompt-commands.ts (the `renderWholeInbox` export), docs/paseo.md (the command-table row), test/acp-commands.test.ts (the fakeDeps member, the offered-names pin, the handler pins), test/acp-backlog-commands.test.ts (the deps literal's new member).

**Acceptance criteria.**

1. An initialized ACP session's `availableCommands` update names `/inbox` between `/prompt` and `/plan` (the table order), and `/help`'s listing carries `/inbox` with its description; an uninitialized session still offers only `/help`, `/init` and `/status`.
2. Given a fixture queue holding two director prompts (one deferred with a not-before marker) and one feature prompt, `/inbox`'s reply is the rendered list: a `director:` section with two numbered lines — the deferred one carrying `delivers in <duration>` instead of `queued <age>` — then a `feature:` section with one line, each ending `[N of 4096 chars]`; the same fixture through `tumwater prompt --list` prints the same lines (the one-renderer contract — the ACP pin asserts the handler's reply text, written out by hand from the row fields).
3. An empty inbox replies exactly `every inbox is empty` — the CLI's own whole-inbox empty line, not a separate ACP wording.
4. `defaultTeamControlDeps().listInbox` reads the real queue: a pin wires the default deps against a fixture repo with one queued prompt and asserts the handler's reply carries it (the default-wiring seam the existing `defaultTeamControlDeps()` member pins use).
5. docs/paseo.md's command table carries the `/inbox` row and test/docs-paseo.test.ts's coverage pin is green without an edit to that test.
6. No change to the position verbs, the CLI's prompt command or the dashboard: `src/inbox/inbox-cancel.ts`, `inbox-top.ts`, `inbox-edit.ts`, `src/cli/cli-operator-commands.ts` and the GUI's prompt arms are untouched (grep-clean), and no new dependency joins.
7. The change compiles and the touched tests pass: `node scripts/tsc.mjs` clean, then the project's check over test/acp-commands.test.ts, test/acp-backlog-commands.test.ts and test/docs-paseo.test.ts green.

### Give the ACP `/plan` and `/bug` the `--list` viewing mode — the two filing commands learn to show the queue: `/plan --list` and `/bug --list` answer with the active-list prose `tumwater plan --list` and `tumwater bug --list` print, so a Paseo agent can read the backlog it steers — what feature and bugfix will pick up next, what a hold keeps from being picked, what a role is working on — instead of only adding to it (planned 2026-12-23 by the plan role; standalone — no sibling series; read-only — the filing, cancel, retire and position verbs stay on the CLI and dashboard; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting /inbox entry but takes different lines of each, so the two merge in either order and the second merger rebases on the first's insertion lines; touches src/cli/cli-backlog-view.ts src/acp/acp-commands.ts docs/paseo.md test/backlog-write-list.test.ts test/acp-backlog-commands.test.ts test/acp-commands.test.ts; re-read the COMMANDS table, the offered-names pin and the docs/paseo.md command table at implementation time because main moves)

**Goal.** A session over ACP files a plan (`/plan <title>` + body lines) or a bug (`/bug <title>`), answers questions, and — with the waiting /inbox entry — can see the prompt queue, but it cannot read the backlog itself: the queue the team works from, which the README's steering method 1 has the operator's agent curating. The CLI shows it (`tumwater plan --list`, `tumwater bug --list`: entries numbered from 1 with their eligibility-hold marks, `[working on it: …]` claim marks, age suffixes, a bug's recurrence-wait tail, a series' blocked parts grouped into one line); a Paseo agent steering alongside the team cannot. Give both commands a `--list` mode: the bare form answers with the CLI's own active-list prose for the same repo state, verbatim — the one-renderer contract the /inbox entry set for the inbox — while the filing path stays exactly as it is.

**Approach.** One new export over the CLI list module's private pipeline, one deps member, one handler branch:

- **src/cli/cli-backlog-view.ts** — export `renderActiveListText(root: string, command: "bug" | "plan"): string`: it fixes the per-command values src/cli.ts's command specs pass to `listAndAnnounce` (`"bug"` → fileName `BUGS.md`, sectionTitle `Open`; `"plan"` → `PLANS.md`, `Planned`) and drives the module's private pipeline unfiltered — `activeListView(root, bugSection, sectionTitle, null, false, false)`, then `activeListEmptyLine(view, command) ?? activeListProse(view, fileName, command, bugSection)`. The private phases stay private (L1: the export needs its ACP consumer, which it has); the export is the one seam both surfaces render through, so the ACP reply cannot drift from the CLI's on numbering, hold marks, claim marks, age suffixes or blocked-series grouping.
- **src/acp/acp-commands.ts** —
  - a required `TeamControlDeps` member `listBacklog: (root: string, kind: "bug" | "plan") => string`, documented as the CLI's active-list prose; `defaultTeamControlDeps()` wires it to `renderActiveListText`. The ACP server builds its controls by spreading the defaults (src/acp/acp-server.ts), so the member needs no server-side wiring.
  - `fileBacklogHandler` grows a viewing branch ahead of the filing path: when `rest[0] === "--list"`, the bare invocation returns `deps.listBacklog(ctx.root, kind)` verbatim; any word after it refuses with the handler family's usage-error shape (a thrown `Error` the reply carries — the `/answer` shape-error pattern) naming that the list takes no arguments and how to file. Any other first word keeps today's filing path untouched, so `/plan --anything` still files an entry titled `--anything`.
  - the COMMANDS rows for plan and bug grow their inputHint to `[--list] | <title> + body lines` and gain a clause naming the list mode — the plan row reading `file a plan under PLANS.md ## Planned, or --list the queue`, the bug row the same with `a bug under BUGS.md ## Open` — so `/help` and the `availableCommands` update advertise the mode. No new command name joins, so the offered-names pin does not move; no test pins the description texts (grep: docs/paseo.md's two rows are the only mirror).
- **docs/paseo.md** — the two command-table rows (`/plan <title> + body lines`, `/bug <title> + body lines`) gain the `--list` mode in both the form and the description columns, keeping the `/plan` and `/bug` names test/docs-paseo.test.ts's coverage pin reads.
- plans/paseo-acp.md stays untouched — the v1-scope design record no test reads (only doc comments cite it), and the waiting /inbox entry sets the same precedent.

**Files touched.** src/cli/cli-backlog-view.ts (the `renderActiveListText` export), src/acp/acp-commands.ts (COMMANDS rows, `TeamControlDeps.listBacklog`, `defaultTeamControlDeps` wiring, `fileBacklogHandler`'s viewing branch), docs/paseo.md (the two command-table rows), test/backlog-write-list.test.ts (the renderer pins), test/acp-backlog-commands.test.ts (the deps literal's new member, the handler pins), test/acp-commands.test.ts (the fakeDeps literal's new member — the two full `TeamControlDeps` literals break at compile on a new required member, the known command-add mechanic).

**Acceptance criteria.**

1. Given a fixture PLANS.md holding two planned entries — one held by a `requires … landed` parenthetical, one claimed by a running role — `/plan --list` in an ACP session answers with the CLI's active-list prose for the same file: `planned features in PLANS.md:` followed by two numbered lines carrying their hold and `[working on it: …]` marks and age suffixes — the same lines `tumwater plan --list` prints for the same fixture (the one-renderer contract — the ACP pin asserts the handler's reply text, written out by hand from the row fields; the renderer pin in test/backlog-write-list.test.ts asserts `renderActiveListText`'s text against the same fixture). An empty PLANS.md answers exactly `no planned features` and an empty BUGS.md exactly `no open bugs` — the CLI's own empty lines, not separate ACP wordings.
2. `/bug --list` lists the open bugs the same way, an awaiting-recurrence bug's line carrying its `(closes in N d unless it recurs)` (or `(closes now unless it recurs)`) tail as the CLI's list prints it.
3. `/plan --list extra` refuses with a usage sentence naming that the list takes no arguments and how to file, and the fake's call record shows neither `listBacklog` nor `fileBacklogEntry` ran.
4. Filing is unchanged: `/plan <title>` + body lines and `/bug <title>` still file, commit and wake as before — the existing pins in test/acp-backlog-commands.test.ts pass unedited — and `/plan --anything-else` still files an entry titled `--anything-else`.
5. The list path is read-only and team-independent: it commits nothing and wakes no role (no `commitOperatorEdit` or `fileBacklogEntry` in the fake's call record), and it answers in a session whose team is down (the mode reads files, never team state).
6. The command table advertises the mode: `/help`'s listing and the `availableCommands` update's inputHint show `[--list] | <title> + body lines` for both rows, and docs/paseo.md's table names the mode; test/docs-paseo.test.ts's coverage pin stays green without an edit to that test.
7. The change compiles and the touched tests pass: `node scripts/tsc.mjs` clean, then the project's check over test/backlog-write-list.test.ts, test/acp-backlog-commands.test.ts, test/acp-commands.test.ts and test/docs-paseo.test.ts green.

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
