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

### The dashboard's Plans, Bugs and Questions rows show how long each entry has waited, the browser twin of the age suffix `tumwater plan --list`, `tumwater bug --list` and `tumwater questions` print, so an operator sees a three-week-old entry in the backlog without running the CLI or the doctor (planned 2026-12-01 by the plan role; independent of the two waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, and the Usage dropped-reviews chart entry takes src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts and test/gui-client-report.test.ts; none names src/backlog/backlog.ts, src/ui/status-payload.ts, src/ui/gui/gui-client-backlog.ts, test/backlog-age.test.ts, test/status-payload.test.ts or test/gui-client-team.test.ts; touches src/backlog/backlog.ts src/ui/status-payload.ts src/ui/gui/gui-client-backlog.ts test/backlog-age.test.ts test/status-payload.test.ts test/gui-client-team.test.ts)

**Goal.** The active list appends an age tail to every dated entry: `tumwater plan --list`
and `tumwater bug --list` through `entryAgeSuffix`, `tumwater questions` through
`questionAgeSuffix`, both worded once by `ageSuffix` in src/backlog/backlog.ts as
` · since <date> (<Nd>|<today>)`. The dashboard's Plans, Bugs and Questions tabs render each
title with its stamp metadata and hold tag from the status payload, but no age, so a plan that
has waited three weeks looks like one filed this morning unless the operator runs the CLI or
`tumwater doctor`'s `stale plans` row. Give each row the same age, from the same parser and
wording.

**Approach.**
- `src/backlog/backlog.ts`: extract `export function ageText(date: string, now: number = Date.now()): string`
  returning `since <date> (<Nd>|<today>)` — the words and the today/Nd choice move into it —
  and make `ageSuffix` return `` ` · ${ageText(date, now)}` `` so every existing caller's output
  stays byte-identical. Update both doc comments to name `ageText` as the one wording home.
- `src/ui/status-payload.ts`: `backlogFields` takes the payload's `now` (the `statusPayload`
  caller already has it and passes it there), hoists `const bugs = openBugs(root)`, and adds
  three index-parallel string arrays beside `plans`/`bugs`/`questions`:
  `planAges: plans.map((t) => stampAgeText(t, now))`, `bugAges: bugs.map((t) => stampAgeText(t, now))`,
  and `questionAges: questions.map((t) => { const date = questionFilingDate(t); return date === null ? "" : ageText(date, now); })`.
  A module-local `stampAgeText(title, now)` returns `""` when `filingDate(title)` is null. Import
  `ageText`/`filingDate` from backlog.js and `questionFilingDate` from backlog-question-answer.js
  (already imported there for `answeredQuestionSummaries`).
- `src/ui/gui/gui-client-backlog.ts`: in `renderBacklog`'s non-queued row builder, pick
  `const ages = key === "plans" ? (d.planAges || []) : key === "bugs" ? (d.bugAges || []) : key === "questions" ? (d.questionAges || []) : [];`
  and, after the stamp-meta and hold spans and before the closing `</button>`, append
  `(ages[i] ? "<span class='li-meta'>" + esc(ages[i]) + "</span>" : "")`. Leave `hit()`
  unchanged (the age never joins the search text) and leave the `list-series` header rows and
  the queued branch untouched.
- Tests: `test/backlog-age.test.ts` pins `ageText`'s two forms and re-asserts `entryAgeSuffix`
  still carries the ` · ` prefix; `test/status-payload.test.ts` pins the three arrays against a
  fixed `now`; `test/gui-client-team.test.ts` pins the rendered span on all three tabs and the
  byte-identical markup when a slot is `""`.

**Files touched.** src/backlog/backlog.ts, src/ui/status-payload.ts,
src/ui/gui/gui-client-backlog.ts, test/backlog-age.test.ts, test/status-payload.test.ts,
test/gui-client-team.test.ts.

**Acceptance criteria.**
- Given PLANS.md with a plan heading ending `(planned 2026-10-10 by plan)` and an undated plan,
  BUGS.md with a bug ending `(reported 2026-10-12)`, and QUESTIONS.md with a question ending
  `(asked by director 2026-10-14)`, `statusPayload(repo, Date.parse("2026-10-15"))` carries
  `planAges: ["since 2026-10-10 (5d)", ""]`, `bugAges: ["since 2026-10-12 (3d)"]` and
  `questionAges: ["since 2026-10-14 (1d)"]`; each array's length equals its entry array's.
- The dashboard's Plans tab renders a dated plan's row with
  `<span class='li-meta'>since 2026-10-10 (5d)</span>` after its stamp-meta and hold spans; a row
  whose payload slot is `""` renders exactly the markup it renders today.
- The Bugs tab renders `since 2026-10-12 (3d)` from `bugAges`, and the Questions tab
  `since 2026-10-14 (1d)` from `questionAges`; the Inbox tab and every series header row gain
  no age span.
- A zero-day entry reads `since 2026-10-10 (today)`, a future-dated entry also reads `(today)`,
  and `entryAgeSuffix`/`questionAgeSuffix` output is unchanged (their existing assertions in
  `test/backlog-age.test.ts` and `test/question-age.test.ts` pass unchanged, with the new
  `ageText` test added beside them).

**Do not.** Change the CLI list output, the doctor's `stale plans` threshold or wording, the
payload's existing `plans`/`bugs`/`questions`/`planHolds`/`planBlocked`/`planSeries` shapes, or
the backlog search matching; add a config knob or a new endpoint; recompute ages in browser
code.

### `tumwater-team status` names how long each role has held its claimed entry, so a run reading its team can tell a fresh claim from one held for hours instead of only seeing the title (planned 2026-12-01 by the plan role; independent of the three waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the backlog-ages entry takes src/backlog/backlog.ts, src/ui/status-payload.ts, src/ui/gui/gui-client-backlog.ts and their tests, and the note-size entry takes src/prompt/prompt.ts, src/run/run-prompt.ts, test/prompt.test.ts, test/run-prompt.test.ts and docs/how-it-works.md's role-notes sentence; none names src/team-cli.ts or test/team-cli.test.ts, and this entry edits docs/how-it-works.md's team-status sentence, a different sentence from the note-size entry's role-notes sentence; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `statusLines` in src/team-cli.ts prints a claimed role's line as `<role> — <state> —
<title>` and a claim-less role's as `<role> — <state> — last: <label> <age>` (or bare). The
claim-less line names its age; the claimed line does not, so a run reading `tumwater-team status`
cannot tell a claim assigned seconds ago from one held for hours. Append the claim's age, from the
claim's own `at` stamp, so the team view answers "how long has this role been on this entry?"
without a second read.

**Approach.**
- src/team-cli.ts: in `statusLines`'s `roles` map, replace the claim branch's one-line return
  with one that appends a suffix when the stamp is usable:
  `if (row.claim) { const held = Number.isFinite(row.claim.at) && row.claim.at > 0 ? ` · claimed ${humanAgo(row.claim.at, now)}` : ""; return `${row.role} — ${state} — ${displayText(row.claim.title)}${held}`; }`.
  `humanAgo` is already imported for `lastOutcomeText`. The `> 0` guard covers the healed corrupt
  stamp: `healNestedRecords` in src/runner/runner-state-load.ts rewrites a foreign `claim.at` to
  0, and "claimed 20395d ago" would be a worse answer than today's bare title. Keep the title's
  `displayText` squash first, so the 100-character cut is unchanged and the age rides after it.
- Update the three doc homes that describe the status view: the module docblock's `status` bullet,
  the `USAGE` `status` string, and `statusLines`'s own doc comment. Each says a claimed role names
  how long it has held the claim, beside the existing claim-less last-outcome age.
- docs/how-it-works.md's `tumwater-team status` sentence: change "each role's claimed entry and
  pause state" to "each role's claimed entry, how long it has held it, and pause state". This is
  the team-status sentence, not the role-notes sentence the waiting note-size entry edits.
- test/team-cli.test.ts: give `fixtureTeam`'s claim `at: Date.now() - 2 * 60 * 60_000` and update
  the first test's exact expected line to `feature — idle — ${cut} · claimed 2h ago`; add a test
  seeding a claim with `at: 0` and assert the line is exactly `feature — idle — a plan` (no
  `claimed` suffix). The 4,096-byte test's line-count math is unchanged; its claims use
  `at: Date.now()` and now carry ` · claimed 0s ago`.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a runner state whose `claim.at` is two hours before `tumwater-team status` runs, the
  role's line is `<role> — <state> — <title cut to 100 characters> · claimed 2h ago`.
- Given a claim whose `at` is `0` (the healed foreign-stamp value), the role's line is exactly
  today's `<role> — <state> — <title>`, with no `claimed` suffix.
- A claim-less role's line is unchanged: `last: <label> <age>` when it carries a last result and
  timestamp, the bare `<role> — <state>` otherwise.
- The status view still ends within 4,096 bytes and the existing "a status view that would pass
  4,096 bytes…" test still passes; `tumwater-team status` still writes nothing under
  `<root>/.tumwater`.
- The existing "status prints the header…" test passes with its expected claimed line carrying
  the new suffix; the new zero-stamp test passes.

**Do not.** Change the claim store, assignment, release or `CLAIM_IDLE_MAX_MS`; change the
last-outcome wording, the queued-line wording, or the 4,096-byte cap; add a CLI flag, subcommand
or status field; touch the dashboard (this is the role-facing command, not a dashboard twin);
change how a corrupt claim is healed.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
