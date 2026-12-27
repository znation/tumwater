# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo model picker, part 3/3: set each tier's and each role's backend, model and thinking from the plugin's Team panel (requires part 2/3 landed) (reported by the user 2026-12-26)

**Goal.** The Team panel gets a Models section that shows and edits what the native picker cannot: the `small`, `default` and `strong` tiers and the per-role overrides, with separate Backend, Model and Thinking choices.

**Approach.**
1. The panel uses part 2b/3's lists and backend mapping, so both places offer the same choices.
2. `tumwater paseo set-model` gains `--tier <small|default|strong>` (default `default`), `--role <id>`, and `--clear`, which removes that tier's or role's override. Role writes go through `setRoleModelFields`, the dashboard role drawer's own writer; tier writes share part 2a/3's.
3. The panel needs the current values. Serve them from the CLI under the contract (either in the `tumwater paseo status` row or by a read subcommand; choose the one that keeps the polled status small), with each value marked as set here or inherited and from where. The plugin decides none of this (plans/paseo-plugin.md P1).
4. A plugin RPC carries the edit; the panel refetches after it and shows a refusal's message.
5. Changing Backend clears Model until one is chosen, so a backend is never saved with another backend's model id.

**Acceptance.**
- Setting and clearing a tier and a role each round-trip through `configForRole`; clearing the last override leaves no empty object in `tumwater.json`.
- An inherited value reads as inherited. Editing `default` changes what an inheriting tier shows and leaves an explicit one alone.
- A model that Paseo does not list still shows as the current value.
- An unknown role, tier or thinking level is refused with the CLI's own message and writes nothing.
- The section works on a phone-width layout and in a dark theme. docs/paseo.md and paseo-plugin/OVERVIEW.md describe it.

### Give ACP `/report` the trailing window the CLI's `tumwater report --since <duration> [--until <duration>]` already carries — `/report --since 6h` answers the windowed totals report and `/report --failures --since 2d --until 1d` the windowed failure digest, where `/report` today refuses `--since` with "stay on the CLI's tumwater report" (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the Paseo model picker series, which touches src/paseo, paseo-plugin/ and tumwater.json writes, and of the landed `/doctor` change, which added a `doctor` COMMANDS row and handler module: this entry edits only src/acp/acp-report-command.ts, one new `TeamControlDeps` member beside `usageReport`, the `/report` rows in COMMANDS and docs/paseo.md, and the test fakes; re-read `COMMANDS` and the fakes at implementation time because main moves)

**Goal.** The CLI's `tumwater report --since <d>` totals a trailing window (at most 7 days, `REPORT_SINCE_MAX_MS` in src/events/event-window.ts) instead of whole local days, and `--until <d>` bounds the window's end; with `--failures` it prints the windowed failure digest. The dashboard has the same window (`/api/report?sinceMs=&untilMs=`). ACP `/report` (src/acp/acp-report-command.ts `reportHandler`, merged 2026-12-27) takes only `--days`, `--role` and `--failures`, and its `REPORT_USAGE` sentence sends `--since`/`--until` to a terminal. After this change `/report` answers the same Markdown the CLI prints for `--since`/`--until`, combined with `--role` and `--failures`. `--json` and `-f/--follow` stay CLI-only.

**Approach.**
1. src/acp/acp-commands.ts — add a required `TeamControlDeps` member `usageReportSince: (root: string, sinceMs: number, untilMs: number | null, roles: readonly string[] | null, failures: boolean) => string`, documented beside `usageReport`. Wire it in `defaultTeamControlDeps` to the same calls `sinceReportShape` in src/report/report.ts makes: `renderFailureMarkdown(collectFailureReportSince(root, sinceMs, roles ?? undefined, untilMs ?? undefined))` when `failures` is set, else `renderSinceReportMarkdown(collectReportSince(root, sinceMs, roles ?? undefined, untilMs ?? undefined))`. Change the `report` COMMANDS row's `inputHint` to `[--days <n> | --since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--failures]` and extend its description with "or a trailing window with --since/--until".
2. src/acp/acp-report-command.ts — in `reportHandler`'s word loop, accept `--since` and `--until` once each (`rejectRepeatFlag`, the same as the existing flags), each skipping its value word. After the loop, call `parseSinceUntilFlags(rest, "report", REPORT_SINCE_MAX_MS)` (src/cli/cli-args.ts). This gives the CLI's own wording for a missing or malformed duration, an over-cap value, `--until requires --since`, and an `--until` not shorter than `--since`. When `sinceMs` is non-null: if `--days` was seen, refuse with `failRivalShapes("report --since", "--days", "--days counts whole local days; --since totals a trailing window")`, the exact call `sinceReportShape` makes. Otherwise return `deps.usageReportSince(...)`. Do all of this inside the existing `withCliWording` wrapper so `fail` becomes the thrown answer, as the current refusals already do. Narrow `REPORT_USAGE` to "report takes --days <n>, --since <duration>, --until <duration>, --role <id>[,<id>...] and --failures — --json and -f/--follow stay on the CLI's tumwater report". Update the module and handler doc comments to match.
3. docs/paseo.md — update the `/report …` table row to match the new COMMANDS `inputHint` and description, so test/docs-paseo.test.ts's table pin holds.
4. Tests — add `usageReportSince` to every `TeamControlDeps` fake that spells out members: test/acp-commands.test.ts, test/acp-backlog-commands.test.ts, test/acp-report-command.test.ts, and any other file `node scripts/tsc.mjs` names. Add cases to test/acp-report-command.test.ts.

**Files.** src/acp/acp-report-command.ts, src/acp/acp-commands.ts, docs/paseo.md, test/acp-report-command.test.ts, plus the test fakes the compiler names.

**Acceptance.**
- `/report --since 6h` calls `usageReportSince` once with 6 h in ms, untilMs null, roles null and failures false, answers its text unchanged, and does not call `usageReport`. `/report --failures --role feature,qa --since 2d --until 1d` calls it with 2 d in ms, 1 d in ms, `["feature", "qa"]` and true. The same flags in another order give the same call.
- `/report --days 3` and plain `/report` still call `usageReport` exactly as before, never `usageReportSince`.
- Each of these refuses with the CLI's own wording for the same arguments, and calls no dep. The test matches it with a regex, the way the existing "/report refusals call no dep and answer the CLI's own wording" test does; that test's `/report --since 2h` usage-sentence case is removed, because the window is now accepted: `/report --since 8d` (over the cap), `/report --since abc`, `/report --since` (no value), `/report --until 1h` (no --since), `/report --since 1h --until 2h`, `/report --since 1h --days 3`, and `/report --since 1h --since 2h` (repeat). `/report --json` still refuses with the usage sentence, which no longer says `--since` stays on the CLI.
- Against a real repo with a fixture events log, `/report --since 6h`, `/report --since 6h --role feature` and `/report --since 6h --failures` each equal `tumwater report` with the same flags, minus the trailing newline. Both sides are rendered from "now" at slightly different moments, so the test normalizes ISO timestamps in the trailing-window line (for example by replacing `\d{4}-\d{2}-\d{2}T[\d:.]+Z` with a placeholder) before comparing, and states why in a comment.
- `/help` shows the new `/report` input hint, and docs/paseo.md's row matches it.

### Give ACP a `/logs` command — the event-log feed the CLI's `tumwater logs [-n <count>] [--since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--grep <text>] [--type <eventType>[,<eventType>...]] [--result <class>[,<class>...]] [--notable] [--count]` already prints — `/logs -n 20 --role feature` answers the newest feature events in the CLI's rendered line form, `/logs --since 2h --result problems` the windowed problem rows, `/logs --grep merge_failed --count` the tally, and `/logs --since 6h` the sparse-window note when the log does not reach back, where Paseo today answers `/logs` with a closest-command suggestion and an operator steering from Paseo cannot read what the team logged without a terminal (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the in-flight `/history` and `/report --since`/`--until` entries and the Paseo model picker series: this entry adds a `logs` COMMANDS row, `HANDLERS` arm, `TeamControlDeps` member `logsReport` and new src/acp/acp-logs-command.ts placed after the existing `doctor` rows, arms and members, adds one exported `renderLogsText` to src/cli/cli-log-commands.ts, adds the `/logs` row to docs/paseo.md after `/doctor`, and edits the test fakes — disjoint lines from the `/history` and `/report` rows, handlers, deps and fake additions, so they merge in any order; re-read `COMMANDS`, `HANDLERS`, `TeamControlDeps`, `defaultTeamControlDeps`, the `/history`/`/report`/`/doctor` rows in docs/paseo.md, src/cli.ts's `cmdLogsCase` spec list and the test fakes at implementation time because main moves)

**Goal.** The CLI (`tumwater logs`, event-log view) prints one rendered line per harness event, newest tail or bounded past window, filtered by role, text, exact type, outcome class and notable-only, or tallied with `--count`, with the CLI's own empty-match prose and sparse-window note. ACP has no `/logs`, so `runAcpCommand` answers its closest-command suggestion. After this change `/logs` answers the same non-JSON text the CLI prints for the same arguments. `--json`, `-f`/`--follow`, `--transcript`, `--prompt` and `--start-log` stay CLI-only, the same way `/history` leaves `--json` and `-f`/`--follow` to the CLI.

**Approach.**
1. src/cli/cli-log-commands.ts — add one exported function `renderLogsText(root: string, args: string[]): string`. To keep every wording rule in one home, first turn the existing `say*` print helpers for the one-shot event-log views (`sayEventLine`, `sayTally`, `sayLogsWindow` and its `sayLogsWindowNoMatch` prose, `sayLogsTail` and `sayTailEmptyNote`/`sayLogsTailNoMatch`, and the sparse-window note) into line-producing helpers that return `string[]`, and have `cmdLogs`/`sayLogsTail`/`sayLogsWindow` print those lines through `say` unchanged. `renderLogsText` then parses with the module's existing `parseLogsFeed` and `parseSinceUntilFlags`, reads with `readEventsTailWithEnd` or `readEventsSince` exactly as the two views do, and returns the joined lines (empty string when there are none) with no trailing newline. It is the one-shot non-JSON, non-follow path only: callers refuse `-f`/`--follow` first.
2. src/acp/acp-commands.ts — add a required `TeamControlDeps` member `logsReport: (root: string, args: readonly string[]) => string`, documented beside `historyReport`/`doctorReport`. Wire it in `defaultTeamControlDeps` to `renderLogsText` (imported from `../cli/cli-log-commands.js`). Add a COMMANDS row after `doctor`: `{ name: "logs", inputHint: "[-n <count>] [--since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--grep <text>] [--type <eventType>[,<eventType>...]] [--result <class>[,<class>...]] [--notable] [--count]", description: "the team's event log — the newest events or a bounded past window, filtered by role, text, type, result class or notable-only, or tallied with --count" }`. Add a `logs: logsHandler` arm to `HANDLERS` after `doctor`. `availableCommandNames` needs no change.
3. src/acp/acp-logs-command.ts (new) — export `logsHandler: CommandHandler` shaped like `reportHandler`/`historyHandler`. Keep `LOGS_USAGE` unexported: `logs takes -n <count>, --since <duration>, --until <duration>, --role <id>[,<id>...], --grep <text>, --type <eventType>[,<eventType>...], --result <class>[,<class>...], --notable and --count — --json, -f/--follow, --transcript, --prompt and --start-log stay on the CLI's tumwater logs`. Inside `withCliWording(ctx.root, …)`: walk `rest` skipping each value-taking flag's next word (`-n`, `--since`, `--until`, `--role`, `--grep`, `--type`, `--result`) so a flag-shaped value such as `--grep --json` is a pattern, not a refused flag; at any other word equal to `--json`, `-f`, `--follow`, `--transcript`, `--prompt` or `--start-log`, throw `new Error(LOGS_USAGE)`. Then call `rejectUnknownArgs("logs", rest, [N_FLAG, sinceFlagSpec("logs --since"), untilFlagSpec("logs --until"), grepFlagSpec(GREP_VALUE_ERROR), typeFlagSpec(TYPE_VALUE_ERROR), resultFlagSpec(RESULT_VALUE_ERROR), ROLE_FLAG, COUNT_FLAG, NOTABLE_FLAG])` from `src/cli/cli-flag-specs.js`, with `GREP_VALUE_ERROR`, `TYPE_VALUE_ERROR` and `RESULT_VALUE_ERROR` imported from `../cli/cli-log-commands.js` — the same list `cmdLogsCase` in src/cli.ts carries, minus the refused flags. Return `deps.logsReport(ctx.root, rest)` unchanged. It is read-only: it writes nothing and wakes no role.
4. docs/paseo.md — add the `/logs …` row to the command table after `/doctor`, matching the COMMANDS row with its table pipes escaped, so `test/docs-paseo.test.ts`'s "docs/paseo.md names every command the table registers" holds. The operator guide (`src/operator/operator-guide.ts` `GUIDE_BODY`) does not list ACP commands by name, so it needs no change.
5. Tests — add `logsReport` to every `TeamControlDeps` fake that spells out members: test/acp-commands.test.ts and any other file `node scripts/tsc.mjs` names. Add test/acp-logs-command.test.ts: drive `logsHandler` with a recording dep for accepted flags and orderings, refusals that call no dep, and a real-repo parity check seeding `makeRepo()` + `writeEvents` in test/fixtures/log-fixtures.ts, capturing `cmdLogs`'s stdout through `runInCliIo` (the pattern the existing CLI-output tests use) and comparing it with `renderLogsText` for `-n`, `--role`, `--grep`, `--type`, `--result`, `--notable`, `--count`, `--since` and `--since --until`, minus the trailing newline.

**Files.** src/cli/cli-log-commands.ts, src/acp/acp-logs-command.ts (new), src/acp/acp-commands.ts, docs/paseo.md, test/acp-logs-command.test.ts (new), plus the test fakes the compiler names.

**Acceptance.**
- `/logs -n 20`, `/logs -n 5 --role feature`, `/logs --grep merge_failed`, `/logs --type run_end`, `/logs --result problems`, `/logs --notable`, `/logs --count` and `/logs --since 6h` each answer `tumwater logs` with the same arguments minus the trailing newline, against a fixture event log; the same flags in another order give the same text.
- `--count` answers the CLI's tally lines; `--since` answers rows oldest-first and prints the sparse-window note when the log does not reach back; a filter that matches nothing answers the CLI's no-match prose, and an unfiltered empty `-n` view answers the empty string.
- `/logs --json`, `/logs -f`, `/logs --follow`, `/logs --transcript feature`, `/logs --prompt` and `/logs --start-log` each refuse with the usage sentence and call no dep; a flag-shaped value after `--grep`/`--type`/`--result` is treated as a value, not a refused flag.
- Unknown flags, repeated flags, missing values, `-n` beside `--since`, and `--since`/`--until` window errors (missing value, malformed duration, over the cap, `--until` without `--since`, `--until` not shorter than `--since`) refuse with the CLI's own wording for the same arguments and call no dep.
- `/help` shows the new `/logs` input hint, and docs/paseo.md's row matches it.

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
