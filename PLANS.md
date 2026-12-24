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

### Give the Paseo plugin's team panel the abort control the CLI, the dashboard and ACP already carry — `tumwater abort --all`, the GUI's abort-all (POST /api/abort-all) and ACP's `/abort <role…> | all` all drop abort markers through `requestAbortAll` in src/operator/operator-intent.ts, but the plugin's control surface is the one steering surface with no abort: `PaseoControlAction` in src/paseo/paseo-control.ts is `"pause" | "resume" | "wake" | "stop" | "answer"` and the panel's `TEAM_CONTROL_ACTIONS` in paseo-plugin/shared/control.ts mirrors it minus answer plus test-notify (pinned equal by test/paseo-plugin.test.ts's controlActionDriftProblems and test/paseo-plugin-control-schema.test.ts's vocabulary check), so an operator steering from the phone can pause, wake or stop the team but cannot abort a hung or looping run without stopping everything, while `requestAbortAll` already drops one marker per enabled role and the plugin's `runTeamControl` already routes any control action generically through `controlArgs` to `tumwater paseo control --action <a>` — the fix adds an `abort` action to the control surface running `requestAbortAll` (the team-wide twin, matching the panel's team-wide shape), paints an abort row on the panel while the team is running with a label and hint naming that it cancels every running role's current run and the team keeps running, and corrects the two records that describe the panel's controls — docs/cli.md's `tumwater paseo control` row (its `--action pause|resume|wake|stop|answer` clause and the verbatim regex pin at test/docs-cli-paseo.test.ts) and docs/paseo.md's panel sentence — so an operator unsticks a hung team from the panel the same way they do from the CLI or the dashboard (planned 2026-12-23 by the plan role; standalone — no sibling series; ## Planned holds the in-flight drawer-release entry and this one — no file shared with it except docs/cli.md, where this entry edits the `tumwater paseo control` row and that entry edits the Steer-row `--release` clause, disjoint lines; this entry takes src/paseo/paseo-control.ts, paseo-plugin/shared/control.ts, paseo-plugin/server/control.ts, paseo-plugin/client/team-panel.tsx, paseo-plugin/client/logic.ts, docs/cli.md, docs/paseo.md and the paseo-control, cli-paseo, docs-cli-paseo and paseo-plugin-client-logic test files named below; `requestAbortAll`/`requestAbort`/`NO_HARNESS_ERROR` in src/operator/operator-intent.ts, the CLI's control flag parser in src/cli/cli-paseo.ts and the plugin's `runTeamControl`/`controlArgs`/`parseControlAnswer` are untouched — only the action list, the one new result branch, the panel row and the two doc rows change; no new module, no POLICY_SCANS registration, no src/operator edit; re-read the control switch, the two action lists, the drift pin's expected computation, CONTROL_ROWS, panelActions and the docs rows at implementation time because main moves)

**Goal.** An operator steering from the Paseo plugin can abort the team's hung or looping runs from the team panel, the control the CLI (`tumwater abort --all`), the dashboard (Roles card abort-all) and ACP (`/abort <role…> | all`) already carry: the panel gains an abort row while the team is running, invoking it runs `tumwater paseo control --action abort`, which cancels every running role's current run — the team keeps running — and answers with `requestAbortAll`'s own sentence. Before: the panel offers pause/resume/wake/stop/test-notify and no abort, so an operator must stop the whole team or leave the plugin to unstick a hung run. The abort core is unchanged — `requestAbortAll` already exists and the plugin's control RPC already routes actions generically.

**Approach.** (1) src/paseo/paseo-control.ts: add `"abort"` to `PaseoControlAction` and `PASEO_CONTROL_ACTIONS` after `"stop"` and before `"answer"` (the drift pin's expected order then holds), import `requestAbortAll`, add a private `abortResult(root)` that calls it and maps `{ ok: true, message }` to `{ ok: true, message }` and `{ ok: false, error }` to `{ ok: false, message: error }` — the orchestrator-not-running and no-enabled-roles refusals come back as data, never a throw, matching the other actions — and add `case "abort": return abortResult(root);` to `runPaseoControlAction`'s switch. src/cli/cli-paseo.ts needs no edit: its parser reads `PASEO_CONTROL_ACTIONS` and its `else` arm already refuses `--question`/`--decision`/`--expect-title` on every non-answer action, so `abort` is covered. (2) paseo-plugin/shared/control.ts: add `"abort"` to `TEAM_CONTROL_ACTIONS` after `"stop"` and before `"test-notify"`, the position the drift pin's `[...PASEO_CONTROL_ACTIONS.filter(a => a !== "answer"), "test-notify"]` computation expects. (3) paseo-plugin/server/control.ts: add `"abort"` to the `TeamControlAction` union — `controlArgs` already maps it to `["paseo", "control", "--cwd", cwd, "--action", "abort"]` and `parseControlAnswer` already reads the `{ contract, ok, message }` shape, so no other server edit. (4) paseo-plugin/client/logic.ts: widen `panelActions`' return union with `"abort"` and offer it while the team is running (mirroring `stop`'s state gating — it needs only the orchestrator alive), positioned after `stop` and before `test-notify`; paseo-plugin/client/team-panel.tsx: add the `CONTROL_ROWS.abort` entry the `Record<TeamControlAction, …>` forces at compile time — a label, a hint and a button following the "Stop the team" row's precedent, the hint naming that it cancels every running role's current run and the team keeps running. (5) docs/cli.md's `tumwater paseo control` row and docs/paseo.md's panel sentence name the abort action.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts): (1) `runPaseoControlAction(root, "abort", null, null)` over a seeded running team answers `{ ok: true, message: "abort requested for <N> roles — the running team applies each within ~2s" }` — `requestAbortAll`'s own wording, N the seeded enabled-runner count — and one abort marker file per enabled role appears under the state dir; over a checkout with no orchestrator alive it answers `{ ok: false, message }` carrying `NO_HARNESS_ERROR`'s sentence, and over a team with no enabled roles `{ ok: false, message: "no roles are enabled to abort" }`. (2) The drift pin passes: `TEAM_CONTROL_ACTIONS` reads `[pause, resume, wake, stop, abort, test-notify]` and `PASEO_CONTROL_ACTIONS` reads `[pause, resume, wake, stop, abort, answer]`. (3) `tumwater paseo control --contract 1 --cwd <dir> --action abort` answers `{ contract, ok, message }` over a seeded repo; an unknown action's usage message names the full list including abort; `--action abort` carrying `--question` refuses with the "only apply to --action answer" sentence. (4) `panelActions({ state: "running", paused: false })` reads `[pause, wake, stop, abort, test-notify]` and `{ state: "running", paused: true }` reads `[resume, wake, stop, abort, test-notify]`, while `down` and the other states carry no abort; `CONTROL_ROWS` carries an abort entry (the Record type forces it). (5) docs/cli.md's control row names abort in its `--action` clause and the docs-cli-paseo verbatim pin passes on the new clause; docs/paseo.md's panel sentence names it.

**Anchors verified at main 9cd9e0190.** The control surface — `PaseoControlAction`, `PASEO_CONTROL_ACTIONS`, `isPaseoControlAction`, `runPaseoControlAction` and the existing `pauseResult`/`resumeResult`/`wakeResult`/`stopResult`/`answerResult` in src/paseo/paseo-control.ts. The abort core (called as it stands, never edited) — `requestAbortAll`, `requestAbort` and `NO_HARNESS_ERROR` in src/operator/operator-intent.ts. The CLI parser — src/cli/cli-paseo.ts's control flag parse (the `isPaseoControlAction` check and the answer-only flag arm). The plugin — `TEAM_CONTROL_ACTIONS` and `tumwaterControlContract` in paseo-plugin/shared/control.ts; `TeamControlAction`, `controlArgs`, `parseControlAnswer`, `runTeamControl` and `TEST_NOTIFY_SENT` in paseo-plugin/server/control.ts; `CONTROL_ROWS` in paseo-plugin/client/team-panel.tsx; `panelActions` in paseo-plugin/client/logic.ts. The pins — test/paseo-plugin.test.ts's `controlActionList`/`controlActionDriftProblems`; test/paseo-plugin-control-schema.test.ts's `PANEL_ACTIONS` vocabulary check; test/paseo-control.test.ts (the in-process `runPaseoControlAction` arms); test/cli-paseo.test.ts (the control argv arms and the unknown-action usage message); test/paseo-plugin-client-logic.test.ts's three `panelActions` deepEqual pins; test/docs-cli-paseo.test.ts's `--action pause|resume|wake|stop|answer` verbatim regex. The records — docs/cli.md's `tumwater paseo control` row; docs/paseo.md's panel sentence and its ACP `/abort <role…> | all` row, the precedent wording.

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — `requestAbortAll`'s own message, `NO_HARNESS_ERROR`, the marker files dropped, the action lists — never from calling `requestAbortAll` or `panelActions` to compute them. One plausible bug per side the pins must catch: the abort branch mapping the refusal wrong (a not-running abort answering `ok: true`) fails the paseo-control refusal pin, and `abort` added to the src list but not the plugin's — or at a mismatched position — fails the drift pin's order check.

**Independence and dedupe.** Standalone — no sibling series, and no `requires` clause. The only file shared with the in-flight drawer-release entry is docs/cli.md, where this entry edits the `tumwater paseo control` row and that entry edits the Steer-row `--release` clause — disjoint lines, disjoint hunks. `requestAbortAll`/`requestAbort`/`NO_HARNESS_ERROR`, the CLI's control parser and the plugin's `runTeamControl`/`controlArgs`/`parseControlAnswer` are called as they stand: no src/operator edit, no new module, no new scan and no POLICY_SCANS registration. The two action lists and the two schema/vocabulary checks move together because the drift pin pins them equal — one coherent change across src and the plugin package, which the feature role builds in one run. Re-read the control switch, the two lists, the drift pin's expected computation, `CONTROL_ROWS`, `panelActions` and the two doc rows at implementation time because main moves during a filing day.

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
