# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/status` the pending-wakes line the CLI's `tumwater status` and the dashboard's status payload already carry — the snapshot's own wake fields reach `statusText` and its render drops them: `StatusSnapshot` carries `scheduledWake` (the head) and `scheduledWakes` (every pending scheduled wake, earliest first — src/status/status-types.ts, populated by status-data.ts's `scheduledWakes` read over team-state's pending markers) and `defaultTeamControlDeps` wires `readStatus` to `snapshotForStatus`, so the whole snapshot reaches the render, but `statusText` answers liveness, the role count, spend, inbox, open questions and the merge queue's depth and nothing about wakes — an operator steering from a phone who scheduled a wake (`/wake feature in 2h`) sees no sign of it in `/status` and must run `/wake --list` to learn what is pending and when, while the CLI's `renderStatus` marks every woken role (`roleWakeMarker` beside each role row, `wakeBadge` on the header) and the dashboard's payload ships `scheduledWake`/`scheduledWakes` straight through (src/ui/status-payload.ts) — the fix adds one line to `statusText` after the Merge queue line and before the appended Last merges section: `Scheduled wakes: <n> pending — earliest <roles joined ", "> at <the earliest wake's local HH:MM:SS clock>.` over `formatClock` (src/text/datetime.ts — the project's one clock formatter, its own comment barring call sites re-deriving `formatTime(new Date(ms))`), or `Scheduled wakes: none pending.` when the snapshot carries no pending wakes — the `status` COMMANDS row's description and docs/paseo.md's `/status` row gain "scheduled wakes" in the slot the line renders, and the ACP tests' full-reply deepEqual, a new wakes pin and the `/help` row assert follow — the `tumwater_status` tool's text (src/paseo/paseo-tools.ts's own `statusText`) stays wake-free: it is the leaner agent-facing subset (it carries no Inbox or Merge queue line either) and its verbatim claim covers only the lines it shares with `/status`; the scheduled-stop time and the per-role wake markers stay out — a later entry if their gap proves real (planned 2026-12-24 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and test/acp-commands.test.ts with the waiting `/plan`+`/bug` `--cancel <n>` entry — that entry's `fileBacklogHandler` arm, dep member, plan/bug COMMANDS rows and `/plan`+`/bug` docs rows sit at different lines from this entry's `statusText`, the status COMMANDS row and the `/status` docs row, and the one shared hunk is the `/help` pin test's assertion lines, which a simultaneous merge rebases onto the earlier merge; re-read `statusText`, the COMMANDS row, the docs row and the pins at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/status` answers a scheduled-wakes line between the `Merge queue:` line and the appended Last merges section. A snapshot carrying two pending wakes — feature at the earlier deadline, director and qa at a later one — answers `Scheduled wakes: 2 pending — earliest feature at <HH:MM:SS of the earlier deadline>.`; one pending wake over director and qa answers `Scheduled wakes: 1 pending — earliest director, qa at <HH:MM:SS>.`; a snapshot carrying no pending wakes (the field absent, or present and empty) answers `Scheduled wakes: none pending.` Every other line — the liveness sentence, `Roles:`, the spend line, `Inbox:`, `Open questions:`, `Merge queue:` and the Last merges section — answers byte-identically to today, and the wakes line's position is fixed: after `Merge queue:`, before the Last merges section.

**Approach.** (1) src/acp/acp-commands.ts — `statusText` pushes the wakes line after its `Merge queue:` push: read `s.scheduledWakes`; when it is `undefined` or empty push `Scheduled wakes: none pending.`; otherwise push `Scheduled wakes: ${s.scheduledWakes.length} pending — earliest ${s.scheduledWakes[0].roles.join(", ")} at ${formatClock(s.scheduledWakes[0].atMs)}.` — the array is earliest-first by status-types.ts's own field doc, so its head is the earliest wake and the line needs no second field read; `formatClock` joins the file's imports from `../text/datetime.js` (the file holds no datetime import today; a non-instant stamp reads as the em dash `—` per formatClock's own contract). `statusText` stays a pure render over the snapshot it is handed — no `Date.now()` read and no new `TeamControlDeps` member: `readStatus` already returns the populated snapshot. (2) The `status` COMMANDS row's description widens to "team liveness, roles, spend, inbox, open questions, merge queue, scheduled wakes, last merges" — the picker and `/help` derive from the table; the name is unchanged, so the offered-names pin does not move. (3) docs/paseo.md — the `/status` row (today `| /status | team liveness, roles, spend, inbox, open questions, merge queue, last merges |`) gains "scheduled wakes" in the same slot; re-read the row at implementation time. No src/paseo edit (the `tumwater_status` tool's text stays the leaner agent-facing subset); no src/status, src/operator/operator-intent or src/ui edit (the CLI's wake badge and role markers and the dashboard payload's wake fields already carry the wakes — the gap is this render only); no docs/invariants.md edit (no INV entry pins `statusText`'s lines — the invariants' status pins name the status payload, the event feed and the model rows); no plans/paseo-acp.md change (the dated audit record stays).

**Files touched.** src/acp/acp-commands.ts (`statusText`'s wakes line and the `formatClock` import; the `status` COMMANDS row's description); docs/paseo.md (the `/status` row); test/acp-commands.test.ts (the "/status renders the snapshot's own figures" deepEqual gaining the none-pending line, the new wakes pin, and the `/status` row assert added to the "/help lists the offered commands with their argument shapes" pin).

**Acceptance criteria.** (1) `statusText` over a fixture carrying `scheduledWakes: [{ roles: ["feature"], atMs: T1 }, { roles: ["director", "qa"], atMs: T2 }]` with T1 earlier than T2 answers the line `Scheduled wakes: 2 pending — earliest feature at <clock>.` — the test spells the expected clock from the seeded epoch through the documented local `HH:MM:SS` rule (formatTime's own `pad2(getHours()):pad2(getMinutes()):pad2(getSeconds())` contract, the derivation test/datetime.test.ts's oracle holds), never by calling `formatClock` or `statusText` to compute it. (2) The single-wake shape: one wake over director and qa answers `Scheduled wakes: 1 pending — earliest director, qa at <clock>.` — "pending" carries no plural, and the roles join with `", "` as `wakeRowFragment`'s own fragment does. (3) No pending wakes — the field absent, and separately present-but-empty — each answers `Scheduled wakes: none pending.` in the same position. (4) The full-reply pin: `/status` through the fake deps answers the snapshot fixture's lines with `Scheduled wakes: none pending.` between `Merge queue: 3 changes waiting.` and `Last merges: none yet.`, every other line byte-identical — the existing deepEqual updated for exactly this line. (5) The Last merges tail pins (`slice(-4)`/`slice(-2)` over the reply's last lines) and the substring pins (`/Inbox: 1 prompt queued\.\nOpen questions: 1\.\nMerge queue: 1 change waiting\./`, the down/capless/free shapes) pass unedited — the wakes line sits before the section those pins read. (6) `/help` shows the status row with the widened description, and docs/paseo.md's `/status` row names scheduled wakes.

**Anchors verified at main e30d2467.** The render — `statusText`'s line pushes and its `Merge queue:` line, `statusHandler` appending `lastMergesSection` after `statusText` (the position contract), the `status` COMMANDS row, and `defaultTeamControlDeps`'s `readStatus` wiring, all in src/acp/acp-commands.ts (the file holds no `../text/datetime` import today). The data — `StatusSnapshot`'s `scheduledWake`/`scheduledWakes` fields and the earliest-first doc in src/status/status-types.ts; status-data.ts's builder (the `scheduledWakes(root, now)` read, the head and array assignment). The formatter — `formatClock`/`formatTime` in src/text/datetime.ts (local `HH:MM:SS`, the em dash for a non-instant) and test/datetime.test.ts's oracle pattern. The role-join precedent — `wakeRowFragment`'s `", "` join in src/operator/operator-intent.ts. The sibling surfaces that already carry the wakes — `wakeBadge`/`roleWakeMarker` in src/ui/status-render.ts and the `scheduledWake`/`scheduledWakes` payload fields in src/ui/status-payload.ts; the tool subset's shared-lines comment in src/paseo/paseo-tools.ts. The pins — test/acp-commands.test.ts's `snapshotFixture` (seeds no wake fields today), the "/status renders the snapshot's own figures" deepEqual, the Last merges tail pins, the "/help lists the offered commands with their argument shapes" pin's status-row assert; docs/paseo.md's `/status` row.

**Tests.** Every expected value comes from the seed the test wrote or the contract wording the surfaces spell out — the line's own shape, the `", "` role join, formatTime's documented `HH:MM:SS` rule — never from calling `statusText` or `formatClock` to compute them. One plausible bug per side the pins must catch: the line pushed before `Merge queue:` fails criterion (4)'s order; the earliest wake read as the array's last entry (a newest-first misread the field doc forbids) fails criterion (1)'s "earliest feature" naming with T1 seeded first; and an absent field crashing the render (no `undefined` guard) fails criterion (3)'s absent seed.

### Give ACP `/plan` and `/bug` the `--cancel <n>` form the CLI's `tumwater plan --cancel <n>`/`tumwater bug --cancel <n>` and the dashboard's drawer Cancel already carry — `tumwater plan --cancel <n>` removes the nth `## Planned` entry from the file outright, leaving no record, over `cancelPlan` (src/backlog/backlog-write.ts), committing PLANS.md on main under `tumwater(operator): Cancel plan: <title>` and waking no role — the bug twin removes the nth `## Open` entry over `cancelBug` — each answering `cancelled <kind> in <file>: <title>`, plus `cancelledClaimNote`'s sentence when a live claim names the entry and `releasedPartsNote`'s sentence when the cancelled plan was a part other planned entries required — but ACP's `/plan` and `/bug` carry only filing, `--list` and `--show <n>`: `fileBacklogHandler` falls through every other rest to filing, so `/plan --cancel 2` files an entry titled "--cancel 2" today — an operator steering from a phone who spots a junk filing in `/plan --list` has no way to delete it without leaving the session, while the CLI verb and the dashboard's drawer Cancel both delete today — the fix adds a `--cancel` arm to `fileBacklogHandler` ahead of the filing fall-through: rest of exactly `--cancel <n>` answers `deps.cancelBacklog(ctx.root, kind, n)` inside the `--list` arm's `withCliWording` wrapper — the core's out-of-range `fail()` wording becomes the refusal sentence — a `committed: false` reply answering the rolled-back sentence instead of the cancelled line, and every other rest carrying `--cancel` refusing with one usage sentence naming the form, recording nothing — one new required `TeamControlDeps` member after `showBacklog` (the CLI's cancel write without its `--expect-title` guard, snapshotting the live claims before the removal and computing the released parts after it, as `cancelAndAnnounce` orders them), the plan and bug COMMANDS rows' inputHint and description appending the form, docs/paseo.md's two rows following, and the two ACP test fakes' new member plus the handler, real-core and `/help` pins; the `--expect-title` guard and `--json` stay on the CLI and the dashboard — the guard serves the script surface's stale position — and `--top`/`--bottom`/`--edit` stay deferred as their own entries (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `--retire` entry and the in-flight `--release` entry — the same insertion points: the arm after the `--show` arm, the dep after `showBacklog`, the plan/bug COMMANDS rows, the two docs rows, both test fakes' literals and the `/help` row pin — adjacent lines a simultaneous merge rebases on the earlier merge; re-read the handler, the rows, the deps block, the docs rows, the fakes and the /help pin at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/plan --cancel <n>` removes the nth `## Planned` entry as `/plan --list` numbers it — the entry leaves the file outright, no record in `## Done` — with PLANS.md committed on main as `tumwater(operator): Cancel plan: <title>` and no role woken. The reply is the CLI's own: `cancelled plan in PLANS.md: <title>`, then `cancelledClaimNote`'s sentence (`<role> is still working on it — its run goes on; \`tumwater abort --role <runner>\` stops it`) when a live claim names the entry, then `releasedPartsNote`'s sentence when the cancelled plan was a required part of other planned entries. `/bug --cancel <n>` is the bug twin over BUGS.md `## Open` (never a released note — bugs are no one's prerequisite). Every rest that is not exactly `--cancel <n>` and carries no `--cancel` answers byte-identically to today — the filing, `--list` and `--show` arms included; every rest carrying `--cancel` that is not the form refuses with the usage sentence and records no dep call.

**Approach.** (1) src/acp/acp-commands.ts — one new required `TeamControlDeps` member after `showBacklog`, with a doc comment naming its CLI twin: `cancelBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<{ file: string; title: string; committed: boolean; workingOn: string | null; released: { position: number; title: string }[] }>` — the CLI's `plan --cancel <n>`/`bug --cancel <n>` write without its `--expect-title` guard. `defaultTeamControlDeps` wires it to a new module-private async helper `cancelBacklogOutcome(root, kind, n)` mirroring `cancelAndAnnounce`'s order: snapshot `allLiveClaims(root)` first (the orchestrator may release the claim once the heading leaves), then `kind === "plan" ? cancelPlan(root, n) : cancelBug(root, n)` (the exiting cores, no expectedTitle), then `commitOperatorBacklogEdit(root, removed.file, stampedSubject("operator", \`Cancel ${kind}: ${removed.title}\`))`, then `released = kind === "plan" ? plansReleasedBy(plannedPlanEntries(root), removed.title) : []` computed after the removal, answering `{ file, title, committed, workingOn: claims.get(entryKey(removed.title)) ?? null, released }`. Imports gain `cancelPlan` and `cancelBug` from ../backlog/backlog-write.js, `allLiveClaims` from ../runner/runner-state-load.js, `entryKey`, `plansReleasedBy` and `releasedPartsNote` from ../backlog/backlog-parts.js, `cancelledClaimNote` from ../backlog/backlog-eligibility.js and `plannedPlanEntries` from ../backlog/backlog.js (`commitOperatorBacklogEdit` and `stampedSubject` are already imported). `fileBacklogHandler` gains the arm between the `--show` arm and the filing fall-through — after the `--retire`/`--release` arms if those have landed by implementation time: `rest[0] === "--cancel"` — `positionFromWord(rest[1])` for the position (the `--show` arm's parse; 0 and non-integers answer null), the form accepted only when the rest is exactly `--cancel <n>` (length 2); any other rest — bare `--cancel`, `--cancel 0`, `--cancel x`, `--cancel 1 extra`, `--cancel extra 1`, `--cancel 1 --cancel 2` — throws `${kind} --cancel takes a position: /${kind} --cancel <n>` in the file's existing `throw new Error` voice, reading and recording nothing. The accepted form awaits the dep inside `withCliWording(ctx.root, ...)` — the `--list` arm's wrapper — so the core's out-of-range `fail()` (locateEntry's `no planned feature at position <n> (<count> in PLANS.md)` + `validPositionRange` tail through `sectionNoun`, the bug twin naming the open bug and BUGS.md) becomes the refusal sentence; a `committed: false` reply answers `Cancel rolled back — the commit failed, so ${file} is back at HEAD and the entry stands in its section; redo it with /${kind} --cancel <n>.` (the filing arm's rolled-back sentence's shape), and a landed commit answers `cancelled ${kind} in ${file}: ${title}` with `cancelledClaimNote(workingOn)` and `releasedPartsNote(released)` appended as further lines when non-empty — the CLI's own sentences verbatim, the dashboard's `workingNote`/`releasedNote` carrying the same text. (2) The plan and bug COMMANDS rows' inputHint appends ` | --cancel <n>` inside the mode bracket and each description appends `, or --cancel one as deleted with no record kept` — re-read the rows at implementation time because the release and retire entries widen the same rows. (3) docs/paseo.md — the `/plan` and `/bug` rows follow the same two appends; re-read the rows. No CLI shell, no dashboard file, no `cancelPlan`/`cancelBug`/`commitOperatorBacklogEdit` edit, no plugin file, no role prompt, no plans/paseo-acp.md change (the dated audit record stays); the `--expect-title` guard and `--json` stay on the CLI and the dashboard; `requireReadyRepo` stays in the CLI shells like the session's other writes (grep: no src/acp/ call); no docs/invariants.md edit — INV-B5's family enumeration never listed cancel (the CLI's and the dashboard's cancel predate it, grep verified) and the new surface upholds the guarantee unchanged; docs/steering.md and docs/cli.md name the CLI's verbs, unchanged; src/operator/operator-guide.ts carries no ACP clause (its `--cancel <n>` line is the CLI's backlog-verbs list, grep verified — no guide churn); test/docs-paseo.test.ts's "docs/paseo.md names every command the table registers" pin stays green without an edit (the rows keep their command names).

**Race and scope policy.** The form carries no `--expect-title` guard, mirroring the family's ACP position writes (the retire, release, inbox-cancel and wake-cancel entries all dropped it): the guard serves the script surface's stale position, and the reply names what it removed — the heading — so a shifted-target deletion is visible at once; unlike the inbox's re-queueable prompt a deleted entry is gone, which is the price the family already pays on every ACP write surface, and the CLI's and the dashboard's guarded forms remain for the operator who reads a list and then writes. `--top`/`--bottom`/`--edit` stay deferred: cancel is the deletion the steering loop needs to clear a junk filing, and each further verb is its own entry if its gap proves real.

**Acceptance criteria.** Given a git-backed tmpdir root — `acpRepo()` from test/fixtures/repo-fixtures.ts (`git init -b main`, a `tumwater.json` of `{}`, one seed commit), because `commitOperatorBacklogEdit` rolls back on a root that is not a git repo or whose branch is not main:

1. `/plan --cancel 2` over a PLANS.md `## Planned` holding two plain entries answers `cancelled plan in PLANS.md: <second entry's title>`; the committed PLANS.md holds one entry, `## Done` gains no record, and the root's latest commit subject is `tumwater(operator): Cancel plan: <second entry's title>`. The bug twin over a BUGS.md `## Open` answers `cancelled bug in BUGS.md: <title>` and commits `tumwater(operator): Cancel bug: <title>`.
2. Released parts: a PLANS.md whose position 1 is an `S, part 1/3` entry and whose position 2's heading carries `(requires S part 1/3 landed)` — the seed shape test/backlog-eligibility.test.ts's plansReleasedBy pin uses — `/plan --cancel 1` answers the cancelled line then `releasedPartsNote`'s sentence naming the released part at the post-removal position (the CLI's own numbering, `cancelAndAnnounce` computing `released` after the removal).
3. Claim note: the fake-driven arm with `workingOn: "feature"` answers the cancelled line then `cancelledClaimNote`'s sentence verbatim; the real-core pins carry no extra lines because no claim names the entry.
4. Rolled back: a root whose current branch is not main (`acpRepo("not-main")` or the retire entry's failure rig) answers `Cancel rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --cancel <n>.`, the file reads back at its committed state with the entry still listed, and no wake marker exists.
5. Core refusal: `/plan --cancel 9` over the one-entry file answers `no planned feature at position 9 (1 in PLANS.md)` with `validPositionRange`'s tail (locateEntry's sentence through `withCliWording`) and writes nothing.
6. Usage refusals: each of `/plan --cancel`, `/plan --cancel x`, `/plan --cancel 0`, `/plan --cancel 1 extra` and `/plan --cancel extra 1` answers `plan --cancel takes a position: /plan --cancel <n>` and records no dep call (bug parallel).
7. The fake-driven arm records the call in its file's convention (test/acp-backlog-commands.test.ts's `calls` carrying root) and answers the fake's prose verbatim; the filing, `--list`, `--show` and `--anything-else` pins pass unedited (the new arm takes only rests whose first word is `--cancel`, which no existing pin uses); `/help` lists the widened plan/bug rows carrying `--cancel <n>` — pinned in test/acp-backlog-commands.test.ts beside the questions row pin, widening the retire or release entry's row pin if it has landed by implementation time — and docs/paseo.md's two rows name the form.

**Anchors verified at main c68f5710.** `fileBacklogHandler`'s shipped `--list`/`--show` arms and filing fall-through, `withCliWording`, `positionFromWord`, the `TeamControlDeps` block's `showBacklog` member and its `defaultTeamControlDeps` wiring, and the plan/bug COMMANDS rows in src/acp/acp-commands.ts; `cancelAndAnnounce`'s shipped body — claims snapshot before `cancel`, `commitBacklogEditOnMain` under `Cancel <command>: <title>`, `plansReleasedBy` after the removal — in src/cli/cli-backlog.ts; the exiting cores `cancelPlan`/`cancelBug` over `cancelEntry`/`removeEntry` and `locateEntry`'s `no ${sectionNoun} at position` `fail()` in src/backlog/backlog-write.ts; `allLiveClaims` in src/runner/runner-state-load.ts; `entryKey`, `plansReleasedBy`, `releasedPartsNote` in src/backlog/backlog-parts.ts; `cancelledClaimNote` in src/backlog/backlog-eligibility.ts; `plannedPlanEntries` in src/backlog/backlog.ts; `commitOperatorBacklogEdit` (rolls back on failure, never throws) in src/backlog/backlog-commit.ts and `stampedSubject` in src/run/commit-message.ts, both already imported in acp-commands.ts; the dashboard twin `handleBacklogCancel` (no wake; `workingNote`/`releasedNote` carrying the same helper text) in src/gui/gui-backlog-commands.ts; `acpRepo` in test/fixtures/repo-fixtures.ts; the pins — test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal, its `--show`/filing/`--anything-else` section and its questions-row `/help` pin; test/acp-commands.test.ts's `fakeDeps` and its "/help lists the offered commands with their argument shapes" pin; the plansReleasedBy seed shape in test/backlog-eligibility.test.ts; docs/paseo.md's `/plan` and `/bug` rows; docs/invariants.md's INV-B5 (no ACP backlog-form enumeration, grep verified); src/operator/operator-guide.ts's CLI-verb `--cancel <n>` line (no ACP clause, grep verified).

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — `cancelAndAnnounce`'s `cancelled ${command} in ${file}: ${title}` line, `cancelledClaimNote`'s and `releasedPartsNote`'s literals, `locateEntry`'s `no ${sectionNoun} at position ${n} (${count} in ${fileName})` wording — never from calling `cancelPlan` or the handler to compute them. One plausible bug per side the pins must catch: a claims snapshot taken after the removal (the note goes missing when the orchestrator released the claim as the heading left) fails the helper's order against `cancelAndAnnounce`'s comment and criterion 2's real-core released note; a handler answering the cancelled line on `committed: false` fails criterion 4; the `--cancel` check left behind the filing fall-through's reach (a rest like `--cancel 1 extra` filing an entry titled "--cancel 1 extra") fails criterion 6; `workingOn` and `released` swapped fails criterion 3's note ordering.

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
