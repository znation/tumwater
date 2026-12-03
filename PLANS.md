# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Test CPU, part 2/4: the test harness runs eligible CLI commands in-process, behind a parity guard and a child-mode switch (planned 2026-11-30 by the operator; requires Test CPU part 1/4 landed; touches test/helpers/cli-harness.ts test/cli-harness.test.ts test/cli-harness-parity.test.ts DEVELOPMENT.md)
**Goal.** Use part 1/4's `runCli` for the bulk of the suite's 2,159 CLI starts.
test/helpers/cli-harness.ts's `cli()` (1,694 call sites) and `runCli()` (168) make up most of
them. The commands are mostly read and backlog commands: `role` 249, `plan` 169, `prompt` 167,
`history` 152, `report` 152, `logs` 141, `bug` 103, `questions` 83, `issues` 78, `reviews` 73,
`diff` 69, `salvage` 62. Expected saving: about 230 CPU-s per unit-tier run after CPU hot paths
1–2, about 400 CPU-s before (plans/test-cpu.md).
**Approach.**
- `cliWithEnv(cwd, env, args)` (and so `cli`/`runCli`) runs in-process through
  `runCli(args, { cwd, out, err })` when *all* of these hold:
  - `env` adds or overrides nothing (`cli`/`runCli` pass `{}`).
  - `process.env.PATH` equals the PATH this worker started with (captured at import), so no fake
    git, npm or agent sits first on PATH.
  - `args[0]` is on an explicit allowlist in cli-harness.ts. It starts with the read and backlog
    commands above and excludes `start`, `run`, `tick`, `gui`, `restart`, `stop`, any `--follow`
    form, every `--edit` form (it launches an editor), and every command part 1/4's docblock
    lists as changing process-wide state.
  - `TUMWATER_TEST_CLI` is not `child`. Setting `TUMWATER_TEST_CLI=child` sends every call to a
    child, for bisecting a failure that might come from in-process mode.
- Otherwise the call spawns exactly as today. `spawnCli` (streaming) always spawns.
- In-process results keep the `CliResult` shape: `code`, plus `stdout`/`stderr` assembled from
  the sink. A `CliExit` sentinel caught by anything other than `runCli` must fail loudly. If a
  command resolves while `io.err` holds a `fail` line but the code is 0, throw in the harness
  with the command named: that is a swallowed sentinel.
- New test/cli-harness-parity.test.ts. On one initialized repo with a few plans, bugs, questions
  and history rows, run every allowlisted command form the suite uses, at least one each with and
  without `--json`, both ways (child, then in-process). Assert identical code, stdout and stderr,
  and that `process.getActiveResourcesInfo()` has no more entries after the in-process call than
  before. This file always runs both modes, whatever `TUMWATER_TEST_CLI` says.
- DEVELOPMENT.md: one paragraph on the two modes, the allowlist rule (add a command only with a
  parity case), and `TUMWATER_TEST_CLI=child`.
**Acceptance criteria.**
- The full unit tier passes in both modes: default, and `TUMWATER_TEST_CLI=child npm run
  test:rerun`.
- test/cli-harness-parity.test.ts covers every allowlisted command and passes.
- A spawn census of the default run (cpu-hot-paths.md appendix) counts at most 500 `node …
  dist/src/cli.js` children (2,159 before). An uninstrumented run's user+sys CPU drops by at
  least 150 CPU-s from the same build in child mode, interleaved over two runs per mode.
- test/cli-harness.test.ts's existing cases pass, plus new ones: a call with an env override
  spawns; a call with a fake dir prepended to PATH spawns; `gui` spawns.

### A refused plan or bug whose own note names a prerequisite that has since landed releases itself on the next poll, so an entry the operator already unblocked by landing the dependency becomes claimable again without anyone finding and releasing it (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard held-by-gates entry (src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts) and the dashboard draft-persistence entry (src/ui/gui/gui-client-composer.ts, test/gui-client-composer.test.ts, docs/how-it-works.md's `Then the prompt box` sentence); none names src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts or docs/how-it-works.md's `Retiring and refusing` paragraph; this entry adds no CLI flag, config key, endpoint, event type, status field or alert; touches src/backlog/backlog-self-heal.ts src/orchestrator/orchestrator-poll.ts test/backlog-self-heal.test.ts docs/how-it-works.md)
**Goal.** A `**Refused …**` note is reserved for a decision the operator must make, and the 2026-11-15 decision made the alert an indigo Question (landed). But a refusal whose stated objection is a *prerequisite that has not landed* is not the operator's judgment at all once that prerequisite lands: `tumwater doctor`'s `refusals` row already reports it as `no longer planned, so the refusal may be stale`, and still no role takes the entry and the alert keeps asking. The user's 2026-11-15 answer asked for the hybrid — surface genuine refusals, self-heal the mechanically-stale ones — and the landed indigo-alert plan deliberately deferred this half. Close it: the running team lifts such a note itself, so the entry becomes claimable on the next poll and the alert clears without a person reading a stale question.
**Approach.**
- New src/backlog/backlog-self-heal.ts: `REFUSAL_HEAL_INTERVAL_MS` (5 minutes; an opinionated default, no config key) and `releaseStaleRefusals(root): Promise<{ file: "PLANS.md" | "BUGS.md"; title: string }[]>`, best-effort (a read, write or commit failure returns what it already released and never throws). It reads `plannedPlanEntries(root)` / `openBugEntries(root)` once, builds `plannedPartKeys(planned)` once, and judges each entry whose `refusalNote(body)` is non-null:
  - `prerequisitesMerged(entry.title, parts)` must return a non-empty ref list (every `requires … landed` ref in the heading has left `## Planned`).
  - The note's own text must name a part (`/\bpart\s+\d+[a-z]?\/\d+\b/i`) and speak of a prerequisite (`/\b(?:prerequisit|requires?|landed)\b/i`); a note holding a part token only for an unrelated reason, or naming no prerequisite, is left.
  - Every ref `prerequisitesMerged` returned must have a non-retired `## Done` entry: `mergedPrerequisiteRanges(root, entry.title)` (already the shared landed rule — live `## Done` then PLANS-DONE.md, retired copies skipped) must return as many entries as the ref list. A prerequisite that was retired or cancelled, never built, is not landed, so the note stays.
  - Release with the existing `tryReleaseEntry(root, kind, position, entry.title)` (position = the entry's 1-based place in its array; the title check makes a shifted list answer `gone`/`moved` and write nothing). After the loop, `commitOperatorBacklogEdit(root, file, stampedSubject("operator", "Release stale refusals"))` once per changed file, the same commit every operator backlog write makes, so the primary checkout stays clean and the worktrees see the lift.
- src/orchestrator/orchestrator-poll.ts: add `lastRefusalHealAt: number` to `PollState` and `newPollState` (0, so the first poll heals), an exported `pollRefusalHeal(root, state, heal = releaseStaleRefusals)` mirroring `pollOrphanReap` (stamp before the await so a slow read cannot overlap the next poll), and one `await pollRefusalHeal(root, state)` in `pollRequestsAndWatch` beside `pollOrphanReap`, before the gates and scheduling so a lifted entry is claimable in the same poll.
- docs/how-it-works.md, the `Retiring and refusing` paragraph: after the `Refused` note sentence, say a refusal whose own note names a `part N/M` prerequisite that has since landed lifts itself on the next poll (any other refusal waits for a person).
**Files touched.** src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- In a temp repo whose PLANS.md `## Planned` holds `### Garden, part 2/2: Hierarchical Light (planned 2026-12-01 by the plan role; requires Garden part 1/2 landed)` with a body line `**Refused 2026-12-01 by feature: prerequisite part 1/2 has not landed**`, and whose `## Done` holds `### Garden, part 1/2: Soil (planned 2026-11-30 by the plan role) — done 2026-12-01 by the feature role`, `releaseStaleRefusals(root)` returns that one `{ file: "PLANS.md", title }` and the Refused line is gone from PLANS.md; `backlogHolds(root).plans` no longer reads `refused` for that entry.
- The same file with `Garden part 1/2` still under `## Planned`, or with its Done copy stamped `retired`, is returned unchanged by `releaseStaleRefusals` (byte-identical file, empty result).
- An entry whose refusal reads `**Refused 2026-12-01 by feature: too large for one run**` is left in place even when its heading's `requires` clause is satisfied, because the note names no prerequisite.
- A BUGS.md `## Open` entry with the same heading clause and note shape releases and its note is gone; a BUGS.md entry with the same clause but a note naming no prerequisite stays.
- When the repo is a checkout on its base branch, the release lands as one commit whose `git show --name-only` lists PLANS.md and leaves `git status --porcelain` clean; a repo that cannot commit (no git, or off the base branch) still writes the lift and returns it.
- `pollRefusalHeal` heals on its first call, stamps `state.lastRefusalHealAt`, skips a second call before `REFUSAL_HEAL_INTERVAL_MS` elapsed (an injected counting heal shows one call), and heals again once `state.lastRefusalHealAt -= 2 * REFUSAL_HEAL_INTERVAL_MS`.
- docs/how-it-works.md's `Retiring and refusing` paragraph states the self-heal and keeps saying a genuine refusal waits for a person.
**Do not.** Lift a refusal whose note names no prerequisite (a product or design objection, a too-large note, a Needs-review note are all untouched); treat a retired or cancelled prerequisite as landed; change the Refused note format, `plan|bug --release`, the doctor `refusals` row's wording, the indigo refused alert, the `entry_refused` event or any `## Done` entry; add a config key, CLI flag, event type or alert; or touch the files the waiting entries own.

### A backlog merge that splices text into a `## ` section heading is rejected by the structure check, so a damaged intro or entry cannot reach main (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard held-by-gates entry (src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts), the dashboard draft-persistence entry (src/ui/gui/gui-client-composer.ts, test/gui-client-composer.test.ts, docs/how-it-works.md) and the pending stale-refusal self-heal entry (src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts, docs/how-it-works.md); none names src/backlog/backlog-structure.ts or test/backlog-structure.test.ts; this entry adds no new CLI flag, config key, endpoint, event type, status field or docs sentence; touches src/backlog/backlog-structure.ts test/backlog-structure.test.ts)
**Goal.** A role closing a plan by hand once replaced the tail of PLANS.md's intro paragraph with a `_None yet._` placeholder and a new line starting `## Planned`), and bugfix…` (feature commit bdd4546bf). `backlogStructureReason` did not reject it: the damaged line is a real `## ` heading whose title is not exactly a known section, and the existing rules allow ADDING an unknown section (a project may grow `## Notes`). Every reader then took `## Planned`), and bugfix…` as a section, so the rest of the intro vanished from the operator's view. Reject a newly added `## ` heading whose title begins with one of the file's known section names but is not exactly that name — the shape a splice or a truncated heading edit leaves — while still allowing a genuinely new section name.
**Approach.**
- src/backlog/backlog-structure.ts: add `splicedSectionReason(file, headCounts, baseCounts)` beside `duplicateSectionReason`. For each `[title, count]` of `headCounts` that `baseCounts` does not carry, find a name in `KNOWN_SECTIONS[file]` (empty list for an unknown file) with `title.startsWith(name) && title !== name`; return `${file} adds the "## ${title}" heading — it starts with the known section "${name}" but is not that section, so entries under it are invisible to every section reader; restore the line to prose or give the heading a title of its own`. First match in `KNOWN_SECTIONS` order, as the existing rules take the first title.
- In `backlogStructureReason`'s reason chain, call `splicedSectionReason(file, headCounts, baseCounts)` after `duplicateSectionReason` and before `droppedSectionReason`; its comment above the function gets one sentence for this rule, next to the unknown-heading extension note.
- No docs edit: docs/invariants.md does not pin this check.
**Acceptance criteria.**
- `backlogStructureReason` returns a defined reason for a PLANS.md head that adds `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).` where the base had only `## Planned` and `## Done`; the reason starts with `PLANS.md adds the "## Planned` and contains `starts with the known section "Planned"`.
- A head that adds `## Notes` (a genuinely new section) to a base carrying only `## Planned` and `## Done` returns no structural reason, and a later deletion of that `## Notes` section still passes as before.
- A base that already carries a spliced heading passes an unrelated edit unchanged (the rule fires only on a newly added title), matching the existing duplicate-heading base rule.
- test/backlog-structure.test.ts passes with those cases beside the existing `backlogStructureReason` tests, and its existing heading-set, fenced-block and symlink cases are unchanged.
**Do not.** Reject every unknown `## ` heading (a project may grow `## Notes`), re-check headings inside fenced blocks, change `KNOWN_SECTIONS`' contents, or edit PLANS.md's intro as part of the implementation.

### The dashboard Usage view charts each day's session compactions by role, including the checkpoint-driven share, the browser twin of the report's `Compactions by role` and `Checkpoint compactions by role` lines (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the stale-refusal self-heal entry (src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts, docs/how-it-works.md) and the backlog section-splice entry (src/backlog/backlog-structure.ts, test/backlog-structure.test.ts); none names src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts or test/gui-client-report.test.ts; this entry adds no report-side fold, endpoint, status field, config key, CLI flag or docs sentence; touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)
**Goal.** `tumwater report` and `tumwater report --since` print `Compactions by role` (how many times each role's session was rewritten mid-run) and `Checkpoint compactions by role` (the share the operator's own checkpoints drove), each from the day series' `compactionsByRole` and `checkpointCompactionsByRole` maps. The dashboard Usage view already charts every other per-role tally the report prints — runs, tokens, spend, and the full review/failure friction set — but no compaction chart, so a window whose context churn spiked shows that only in the terminal. Add both charts from the same day-series fields, so the browser and `tumwater report` name the same rewrites.
**Approach.**
- `src/ui/gui/gui-client-report-chart.ts`, directly after `chartRefusalsByRole`: add `function chartCompactionsByRole(data) { return roleStackChart(data, "compactionsByRole", (n) => plural(n, "compaction"), countAxis, true); }` and `function chartCheckpointCompactionsByRole(data) { return roleStackChart(data, "checkpointCompactionsByRole", (n) => plural(n, "checkpoint compaction"), countAxis, true); }`, each with a short comment naming the CLI line it twins (a checkpoint-driven compaction is a subset of the total, so the two charts read as a pair, as the report's two lines do).
- `reportRoleOrder` in the same file: add `"compactionsByRole"` and `"checkpointCompactionsByRole"` to its seed-field list (the second array). The report prints a role whose only row in the window is a compaction (`rankedBy` reads the map directly), so without seeding that role would be absent from the chart and its legend; seeding gives it a zero runs row, exactly as the dropped-review chart seeds its source role.
- `src/ui/gui/gui-client-report.ts`: in the Usage render chain, directly after the `Refusals by role` term and before `Image reroutes by role`, add `(seriesHasAny(d, "compactionsByRole") ? block("Compactions by role", chartCompactionsByRole(d)) : "") +` and `(seriesHasAny(d, "checkpointCompactionsByRole") ? block("Checkpoint compactions by role", chartCheckpointCompactionsByRole(d)) : "") +`, mirroring the report's order (refusals, compactions, checkpoint compactions, failures) and its zero-means-absent rule. No tip: the report prints no explanation for either line.
- `test/gui-client-report.test.ts`: add a chart test beside the Dropped-reviews one and a second for the checkpoint chart, plus a chain test beside the Dropped-reviews chain test. The existing tipped-call total stays 3 (neither new chart passes a fourth argument).
**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.
**Acceptance criteria.**
- Given a two-day series whose first day carries `compactionsByRole: { feature: 2, bugfix: 1 }` and whose second carries `{ qa: 1 }`, with `runsByRole` naming only `feature`, the chart draws three segments titled `2026-09-01 · feature: 2 compactions`, `2026-09-01 · bugfix: 1 compaction` and `2026-09-02 · qa: 1 compaction`, and its legend before the closing `</div>` is byte-identical to `chartRunsByRole`'s legend for the same series.
- Given a series whose only compaction map is `{ feature: 0 }` on one day, the chart renders no segments and `seriesHasAny(d, "compactionsByRole")` is false; the same holds for `checkpointCompactionsByRole` and its chart.
- Given a day with `runsByRole: {}` and `compactionsByRole: { clean: 1 }`, `reportRoleOrder` lists `clean` (a zero-total row), and the chart draws its segment — a role that only compacted keeps its row and color.
- The Usage render chain carries exactly one `seriesHasAny(d, "compactionsByRole") ? block("Compactions by role", chartCompactionsByRole(d)) : ""` term and exactly one checkpoint term, the first positioned after `Refusals by role` and before `Image reroutes by role`, the checkpoint term directly after it; a report with no compactions renders neither card, and one with compactions renders both.
- `test/gui-client-report.test.ts`'s tipped-call total still reads 3, and every other existing assertion in the file passes unchanged.
**Do not.** Change `report-data.ts`, `report-usage-fold.ts`, `report-render.ts`, the `run_end` compaction/checkpointCompactions fields or their fold; change the CLI lines' wording, order or zero-absent rule; add a flag, endpoint, `--json` key, status field or docs sentence; chart a zeroed map as if it were data; add a tooltip to either new chart; or reorder the charts already in the chain.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
