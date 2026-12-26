# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/stop` the `--cancel` form the CLI's `tumwater stop --cancel`, the dashboard's Cancel badge and the TUI's Ctrl+Q already carry — `tumwater stop --cancel` drops the scheduled stop marker through `cancelScheduledStopMessage` (src/operator/operator-intent.ts: `scheduled stop cancelled` when the marker was there, `no stop scheduled` when not, needing no live team), the dashboard posts `{"cancel":true}` to `/api/stop-schedule` (src/gui/gui-operator-commands.ts's `handleStopSchedule`) and the TUI's Ctrl+Q cancels a scheduled stop over the same message (src/tui — `stopLaterToggle`), but ACP's `/stop` carries only the immediate stop and `in <duration>`: `stopHandler` (src/acp/acp-commands.ts) throws `stop takes no arguments beyond \`in <duration>\`` on `--cancel`, so an operator steering from a phone who ran `/stop in 2h` and then changed their mind has no way to drop the timer without stopping the team immediately — the fix adds a `--cancel` arm to `stopHandler` ahead of the timed arm: the rest exactly `--cancel` answers `deps.cancelScheduledStop(ctx.root)` — the CLI/dashboard/TUI message verbatim, no `withCliWording` wrapper needed because the core never fails — and every other rest carrying `--cancel` refuses with one usage sentence, changing nothing — one new required `TeamControlDeps` member after `scheduleStop` wired in `defaultTeamControlDeps` to `cancelScheduledStopMessage`, the `stop` COMMANDS row's inputHint and description widening to the form, docs/paseo.md's `/stop` row following, and both ACP test fakes gaining the member plus the handler pins and the `/help` stop-row assert (planned 2026-12-26 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and test/acp-commands.test.ts with the pending `--cancel` backlog entry (its `/plan`/`/bug` rows, handler and `/help` assert) and the pending stop-deadline entry (its `statusText`, status row, `/status` docs row and `/help` status assert) — adjacent lines a simultaneous merge rebases on the earlier merge; re-read `stopHandler`, the `stop` COMMANDS row, the docs row, both test fakes and the `/help` assert at implementation time because main moves)

**Goal.** From a Paseo session, `/stop --cancel` drops a scheduled stop marker wherever the team is — running or stopped — answering `scheduled stop cancelled` when a marker stood and `no stop scheduled` when none did, exactly as `tumwater stop --cancel` and the dashboard's Cancel badge do. The marker file `scheduledStopPath(root)` is gone after the first reply and no orchestrator is signalled. Bare `/stop`, `/stop in <duration>` and `/stop` with a bad duration answer byte-identically to today; every other rest carrying `--cancel` refuses with the usage sentence and changes nothing.

**Approach.** (1) src/acp/acp-commands.ts — one new required `TeamControlDeps` member after `scheduleStop`, with a doc comment naming its CLI twin: `cancelScheduledStop: (root: string) => string` — the `tumwater stop --cancel` confirmation without `--json` (`cancelScheduledStopMessage`, needing no live team). `defaultTeamControlDeps` wires it to `cancelScheduledStopMessage`; the import block gains `cancelScheduledStopMessage` from ../operator/operator-intent.js (already importing `requestScheduledStop`, `stopTeamNow` there). `stopHandler` gains the arm before the timed arm: `if (rest.length === 1 && rest[0] === "--cancel") return deps.cancelScheduledStop(ctx.root);` and its fall-through throw changes to `throw new Error("stop takes `in <duration>` or `--cancel` on its own");` — so `--cancel 1`, `--cancel extra`, `--cancel in 30m`, `in 30m --cancel` and a lone `--cancel` beside words all refuse without calling any dep. The doc comment above `stopHandler` names the three shapes. (2) The `stop` COMMANDS row becomes inputHint `[in <duration> | --cancel]` and description `stop the team now, or at a time, or drop the scheduled stop`. (3) docs/paseo.md — the `/stop` row becomes `| \`/stop [in <duration> | --cancel]\` | stop the team now, or at a time, or drop the scheduled stop |`. (4) test/acp-commands.test.ts — `fakeDeps` gains `cancelScheduledStop: (root) => { calls.push(\`cancelScheduledStop:${root}\`); return "scheduled stop cancelled"; }`; test/acp-backlog-commands.test.ts's `fakeDeps` gains the same member (unused, throwing as its siblings do, or recording the call). Add a handler pin: `/stop --cancel` over `fakeDeps` answers the dep's string and records `cancelScheduledStop:/repo`; `/stop --cancel` over a `tmpdir()` root with `defaultTeamControlDeps()` after `scheduleStop(root, Date.now() + 60_000)` (src/team/team-state.ts) answers `scheduled stop cancelled` and `scheduledStopAt(root)` is undefined, then a second `/stop --cancel` answers `no stop scheduled`. Widen the malformed-shapes test's `/stop` loop to include `--cancel 1`, `--cancel extra`, `--cancel in 30m`, `in 30m --cancel` and match `/stop takes \`in <duration>\` or \`--cancel\` on its own/`; keep the existing bare/`in` pins. Update the `/help` stop-row assert to `/stop \[in <duration> \| --cancel\] — stop the team now, or at a time, or drop the scheduled stop`. No CLI file, no dashboard file, no TUI file, no operator-intent edit (the core already exists), no status-data/status-types edit, no src/paseo/paseo-tools.ts edit (the agent-facing tool has no stop-schedule control), no plugin, no role prompt, no docs/cli.md change (the CLI's `stop --cancel` is already documented there), no docs/invariants.md edit (no INV entry enumerates ACP `/stop`'s forms, grep verified), no plans/paseo-acp.md change (dated audit record); src/operator/operator-guide.ts carries no ACP `/stop` clause (grep verified).

**Acceptance criteria.**

1. Over `fakeDeps`, `/stop --cancel` returns the dep's answer and records exactly `cancelScheduledStop:/repo`; no `stopNow` or `scheduleStop` call.
2. Over a temp repo with a scheduled stop seeded by `scheduleStop(root, Date.now() + 60_000)` and `defaultTeamControlDeps()`, `/stop --cancel` returns `scheduled stop cancelled` and `scheduledStopAt(root)` is undefined; a second `/stop --cancel` returns `no stop scheduled`.
3. `/stop --cancel` needs no running team: the same reply comes over a root with no orchestrator info.
4. `/stop --cancel 1`, `/stop --cancel extra`, `/stop --cancel in 30m`, `/stop in 30m --cancel` and `/stop feature --cancel` each reject with `stop takes \`in <duration>\` or \`--cancel\` on its own`, calling no dep and leaving a seeded marker in place.
5. Bare `/stop`, `/stop in 30m` and `/stop in 999` keep their existing replies and refusals.
6. `/help` lists the stop row as `/stop [in <duration> | --cancel] — stop the team now, or at a time, or drop the scheduled stop`, and docs/paseo.md's `/stop` row carries the same shape and description.

**Anchors verified at main 298672d1.** `stopHandler` (src/acp/acp-commands.ts) handling bare stop and `in <duration>` with `stop takes no arguments beyond \`in <duration>\``; `TeamControlDeps`' `stopNow` and `scheduleStop` members and `defaultTeamControlDeps`' wiring (`stopTeamNow`, `requestScheduledStop`); `cancelScheduledStopMessage(root)` in src/operator/operator-intent.ts (`"scheduled stop cancelled"` / `"no stop scheduled"`, calling `cancelScheduledStop` in src/team/team-state.ts); `scheduleStop(root, untilMs)` and `scheduledStopAt(root)` in src/team/team-state.ts; `cmdStop`'s `--cancel` branch and `handleStopSchedule`'s `body.cancel === true` branch calling the same message; the TUI's `stopLaterToggle` calling it; `COMMANDS`' `stop` row and `helpText`; docs/paseo.md's `/stop` row; test/acp-commands.test.ts's `fakeDeps`, `/stop answers each outcome and schedules \`in <duration>\``, `/stop with a bad duration answers the CLI's wording and schedules nothing`, `/stop and /pause refuse malformed argument shapes with their usage sentences, changing nothing`, and `/help lists the offered commands with their argument shapes`; test/acp-backlog-commands.test.ts's `fakeDeps` (second `TeamControlDeps` literal); `tmpdir` from test/fixtures/repo-fixtures.ts and the `tmpdir("acp-wake-in-")` + `defaultTeamControlDeps()` pattern.

**Tests.** Every expected value comes from the contract wording the surfaces spell out — `cancelScheduledStopMessage`'s two sentences and the usage sentence — never from calling the handler to compute it. One plausible bug per side the pins must catch: wiring `cancelScheduledStop` to `stopNow` or leaving the member unwired in `defaultTeamControlDeps` fails criterion 2's marker-gone assertion or returns the wrong sentence; accepting `--cancel` with trailing words (`rest.includes("--cancel")` instead of the exact form) fails criterion 4 and drops the seeded marker; forgetting the new required member in test/acp-backlog-commands.test.ts's literal fails the typecheck.

### Give ACP `/wake --list` and `/wake --cancel <n>` the `--role <id>[,<id>...]` scope the CLI's `tumwater wake --list --role`/`--cancel --role` already carry — `tumwater wake --list --role <id>[,<id>...]` lists only the pending scheduled wakes naming any of the listed roles, numbered 1.. within that scoped list and earliest-first, the empty wording naming the scope (`no scheduled wake pending for qa`), and `wake --cancel <n> --role <id>[,<id>...]` drops the Nth wake of that same scoped list (or the named roles' share with a bare `--cancel`), each over `listWakes`/`renderWakeList`/`cancelWakeAt` in src/operator/operator-intent.ts — but ACP's `/wake --list` and `/wake --cancel <n>` take no role scope: `wakeHandler`'s `--list`/`--cancel` arm accepts only the exact two forms, so `/wake --list --role qa` answers the usage sentence, and an operator steering from a phone who scheduled wakes for several roles cannot see or drop one role's share without leaving the session, while the CLI's `tumwater wake --list --role`/`--cancel --role` and the dashboard's role drawer both can — the merged `/wake --list`/`--cancel` entry explicitly deferred the `--role`-scoped list and cancel to a later entry if the gap proved real, and it has — the fix widens the two existing `TeamControlDeps` members in place to take an optional `roles` list, wires them to the cores' existing `roles` parameter, and lets `wakeHandler` scan the `--list`/`--cancel` arm for one optional `--role <id>[,<id>...]` beside either form (any flag order), parsing the value through the `/questions` arm's `parseRoleListFlag` inside `withCliWording` — an unknown id answers the CLI's `unknown role: <id>` wording — and refusing a repeat `--role`, a missing value, leftover words, a bare `--cancel` and every other malformed rest with the widened usage sentence, recording nothing; the wake COMMANDS row, docs/paseo.md's `/wake` row, both ACP test fakes' wake literals, the `/help` wake-row pin and new real-core scoped list/cancel pins follow; bare `--cancel` drop-all and `--expect-id` stay on the CLI and the dashboard, deferred as their own entry if the gap proves real (planned 2026-12-26 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `/plan`/`/bug --cancel` entry and the pending `/stop --cancel` entry, but touches different lines of each: the wake COMMANDS row, `wakeHandler`'s `--list`/`--cancel` arm, the `TeamControlDeps` wake members and their `defaultTeamControlDeps` wiring, the `/wake` docs row, the `/help` wake-row assert and the wake fake literals; re-read those spots at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/wake --list --role qa` lists only the pending scheduled wakes naming qa — numbered 1.. within that scoped list, each the `in <duration> — <roles>` fragment, `no scheduled wake pending for qa` when none — and `/wake --cancel 2 --role qa` drops the 2nd wake of that same scoped list, answering the CLI's `cancelled scheduled wake 2 (in <duration> — <roles>)` confirmation or its scoped miss `no scheduled wake at position 2 for qa (0 scheduled wakes pending)` — over the same `listWakes`/`renderWakeList`/`cancelWakeAt` cores the CLI's `wake --list --role` and `wake --cancel <n> --role` ride. Every rest carrying neither `--list` nor `--cancel` answers byte-identically to today.

**Approach.** (1) src/acp/acp-commands.ts — widen two existing required `TeamControlDeps` members in place (no new member): `listScheduledWakes: (root: string, roles?: string[]) => string` wired in `defaultTeamControlDeps` to `(root, roles) => wakeListText(root, roles)` with `wakeListText(root, roles?)` returning `renderWakeList(listWakes(root, roles, now), now, roles)` from one `Date.now()` read, and `cancelScheduledWake: (root: string, position: number, roles?: string[]) => string` wired to `(root, position, roles) => cancelWakeAt(root, position, roles)`. `wakeHandler`'s `--list`/`--cancel` arm becomes a scan over `rest` accepting `--list` or `--cancel <n>` optionally with one `--role <value>` in either order: `--role`'s value parses through `parseRoleListFlag(["--role", value ?? ""], deps.knownRoleIds(ctx.root))` inside `withCliWording` (the `/questions` `--role` arm's exact pattern; a repeat refused via `rejectRepeatFlag`, a missing value refused with a sentence naming `--role <id>[,<id>...]`), and any leftover word, a bare `--cancel`, a non-position `--cancel` value, or any other `--list`/`--cancel` rest refuses with the widened `WAKE_FORMS_SENTENCE` — keep the existing prefix ``wake takes `--list` or `--cancel <n>` on its own`` and add the `--role <id>[,<id>...]` clause so the existing refusal pin regex still matches — reading and recording nothing. The fire/schedule arms, `all`-alone and trailing-`in` parses are untouched. (2) The `wake` COMMANDS row widens its inputHint to `[--list | --cancel <n>] [--role <id>[,<id>...]] | <role…> | all [in <duration>]` and its description to "wake roles now, or at a time, or list the pending scheduled wakes or drop one, narrowed by role"; docs/paseo.md's `/wake` row follows verbatim. (3) Tests: test/acp-commands.test.ts's `fakeDeps` records the optional roles on `listScheduledWakes` and `cancelScheduledWake` (`listScheduledWakes:<roles or ->`), its `/help` wake-row pin updates to the widened row, and its refusal loop gains the new malformed rests; test/acp-backlog-commands.test.ts's `TeamControlDeps` literal and its real-core `/wake --list`/`--cancel` section gain scoped pins. No CLI shell, no operator-intent/operator-requests edit (the cores already take `roles`), no dashboard/plugin/role-prompt file, no plans/paseo-acp.md change (the dated audit record stays), no docs/cli.md edit (its `Control the roles` row already documents the CLI's `--role` scope), no docs/invariants.md edit (INV-A6 pins the renderers' numbering/wording, which the ACP read reuses unchanged); bare `--cancel` drop-all / role-share and `--expect-id` stay on the CLI and the dashboard.

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) seeded through `requestWake(root, roles, inMs)` — feature at `2 * 3600_000`, director at `4 * 3600_000`, qa at `6 * 3600_000` — and a fake-driven deps literal whose calls carry the roles argument:

1. Real-core list: `/wake --list --role feature` answers `1. in 2h — feature`; `/wake --role feature --list` answers the same; `/wake --list --role qa` answers `1. in 6h — qa`; `/wake --list --role clean` over a root with no wake naming clean answers `no scheduled wake pending for clean`; `/wake --list --role feature,qa` answers the scoped list numbering both wakes 1 and 2 in deadline order; `/wake --list` with no `--role` answers the whole-team list unchanged.
2. Real-core cancel: `/wake --cancel 1 --role director` drops director's wake answering `cancelled scheduled wake 1 (in 4h — director)`, leaving feature's and qa's marker files; `/wake --cancel 2 --role qa` answers `no scheduled wake at position 2 for qa (1 scheduled wake pending)` and removes nothing; `/wake --cancel 2 --role feature,qa` over the seed drops qa's wake answering `cancelled scheduled wake 2 (in 6h — qa)` and leaves feature's.
3. Fake-driven arm records the roles argument: `/wake --list --role feature` records `listScheduledWakes:feature` and answers the fake's prose verbatim; `/wake --cancel 2 --role feature,qa` records `cancelScheduledWake:2:feature,qa` and answers the fake's prose verbatim; an unscoped call records `listScheduledWakes:-` / `cancelScheduledWake:2:-`.
4. Refusals record no dep call: each of `/wake --list extra`, `/wake --list --role`, `/wake --cancel`, `/wake --cancel x`, `/wake --cancel 0`, `/wake --cancel 1 2`, `/wake feature --list`, `/wake all --cancel`, `/wake --list --role qa --role clean` (repeat) and `/wake --list --role qa extra` refuses with the usage sentence (or the missing-value sentence for bare `--role`), and `/wake --list --role nope` answers the CLI's `/unknown role: nope/` wording with no dep call.
5. Existing fire/schedule pins pass unedited, `/help` shows the wake row with the widened inputHint and description, and docs/paseo.md's `/wake` row names the form.

**Anchors verified at main edecf5555.** `wakeHandler`'s `--list`/`--cancel` arm and `WAKE_FORMS_SENTENCE`, `wakeListText`, the `TeamControlDeps` `listScheduledWakes`/`cancelScheduledWake` members and their `defaultTeamControlDeps` wiring, `withCliWording`, `positionFromWord`, `parseRoleListFlag`/`rejectRepeatFlag` imports, the `/questions` `--role` scan arm, and the `wake` COMMANDS row in src/acp/acp-commands.ts; `listWakes`, `renderWakeList`, `cancelWakeAt` (optional `roles`) and `cancelWakeAtOutcome`'s scoped miss `no scheduled wake at position ${position}${roles ? ` for ${roles.join(", ")}` : ""} (${plural(pending, "scheduled wake")} pending)` in src/operator/operator-intent.ts; `cmdWake`/`wakeList`/`wakeCancel` and `namedRoleList` in src/cli/cli-operator-commands.ts; docs/paseo.md's `/wake` row; test/acp-commands.test.ts's `fakeDeps` wake literals, its `/help` wake-row pin and its `/wake` refusal loop; test/acp-backlog-commands.test.ts's `TeamControlDeps` literal and its real-core `/wake --list`/`--cancel` section; the scoped pins in test/operator-intent.test.ts (`renderWakeList([], now, ["qa"])`, `listWakes(root, ["feature"], now)`, the scoped miss `no scheduled wake at position 2 for qa (0 scheduled wakes pending)`).

**Tests.** Every expected value comes from a seed the test wrote or contract wording the CLI's own pinned surfaces spell out — `renderWakeList`'s `no scheduled wake pending for qa`, `cancelWakeAt`'s hit row fragment and scoped miss, `parseRoleListFlag`'s unknown-role wording — never from calling the handler to compute them. One plausible bug per side the pins must catch: passing `roles` to `listScheduledWakes` but not to `cancelScheduledWake` fails criterion 2's scoped positional drop (position 2 of `feature,qa` is qa's wake, not director's); parsing `--role` outside `withCliWording` fails criterion 4's unknown-role wording; a scan that silently takes the last of two `--role` flags fails criterion 4's repeat refusal; and a scoped miss that forgets `roles` fails criterion 2's `for qa` clause.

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
