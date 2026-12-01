# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### `/api/prompt-edit` honours its `defer` field: a duration re-defers the queued prompt and `"now"`
  delivers it at once, instead of validating the field and silently dropping it (planned 2026-11-29 by the plan role; touches src/gui/gui-prompt-commands.ts test/gui-endpoints.test.ts)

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

### Test CPU, part 3/4: projManifest's fixture checks run a registered shell `npm`, not the real one (planned 2026-11-30 by the operator; touches test/fakes/fake-commands.ts test/test-runner.ts test/fake-commands.test.ts test/test-runner.test.ts DEVELOPMENT.md)

**Goal.** runner-fixtures.ts already states the rule: "the repo's real npm must never run in unit
tests". Yet a unit-tier run starts 345 real npm processes, counted in the CPU profiles by their
`node_modules/npm/lib/cli` frames. They come from fixture build checks declared as npm scripts:
`runDeclaredCheck` spawns `npm run test|build` against a package.json that `projManifest`
(test/fakes/fake-commands.ts) rendered. One `npm run` of a trivial script costs 128–166 ms of CPU,
against 3 ms for `sh -c`. That is about 40 CPU-s per run. They are spread over 34 files: main-watch
(50), main-watch-spells (32), build-check (29), review-precheck-green (28), main-watch-failures
(25), review-precheck (19) and others. Some reach npm through fixture builders and some write
their manifests directly (build-check.test.ts has 16 `projManifest` sites, redeploy-wiring 15). So
the fix belongs where every manifest is made, not at each fixture.

**Approach.**
- test/test-runner.ts `suiteEnv`: put a scratch `fake-npm/` dir first on PATH, holding a
  `writeScript` shim named `npm`. Export `TUMWATER_TEST_NPM_REGISTRY=<scratch>/npm-registry` and
  `TUMWATER_TEST_REAL_NPM=<the npm findOnPath resolved before the prepend>`. A test file run
  directly with `node --test` gets none of this and keeps real npm, which is correct, just slower.
- test/fakes/fake-commands.ts `projManifest`: when `TUMWATER_TEST_NPM_REGISTRY` is set, register
  the exact manifest string it returns. Write `<registry>/<key>/package.json` (the string itself)
  and one `<registry>/<key>/scripts/<name>` file per non-null script body. `<key>` is the POSIX
  `cksum` of the string: CRC-32 with polynomial 0x04C11DB7, the byte length appended, the result
  inverted. Add a small exported implementation, so the fake can compute the same key with the
  `cksum` binary. For example, `printf 'x\n' | cksum` prints `2192966820 2`.
- The fake `npm` (`/bin/sh`, no JSON parsing):
  - It finds package.json walking up from `$PWD`, as npm does, and computes its key with
    `cksum`.
  - If `<registry>/<key>/package.json` exists, is byte-equal (`cmp -s`), and the command is
    `run <name>` (with optional `--silent`/`-s` and `-- <args>`), it acts like npm 11 does for
    that script. It prints npm's banner (`\n> proj@1.0.0 <name>\n> <body>\n\n`) to stdout unless
    silent, then prepends every `node_modules/.bin` from the package dir up to `/` to PATH and
    exports `npm_lifecycle_event=<name>`. It runs `sh -c "<body>" npm <args>` and exits with that
    status: 137 for a script killed by SIGKILL, as npm exits.
  - A registered manifest without that script prints `npm error Missing script: "<name>"` to
    stderr and exits 1.
  - Everything else execs `$TUMWATER_TEST_REAL_NPM "$@"`: unregistered manifests, `install`,
    `ci`, `--version`. A manifest the fixtures did not make through `projManifest` therefore
    keeps today's behaviour by construction.
- Tests that install their own `npm` first on PATH (`fakeNpm` in runner-fixtures.ts) are
  untouched: theirs still wins.
- DEVELOPMENT.md: one paragraph next to the fake-command notes.

**Acceptance criteria.**
- The full unit tier passes.
- Counted in a profiled unit-tier run, real npm processes number at most 40 (345 before). Each
  remaining one is an `install`/`ci`/`--version`, a release.mjs run, or a manifest not made by
  `projManifest`.
- test/fake-commands.test.ts:
  - the JS key matches the `cksum` binary for an ASCII, a non-ASCII and an empty string;
  - a registered manifest's script runs with a parent dir's `node_modules/.bin` on PATH;
  - `-- extra` args reach the script;
  - `exit 3` exits 3 and `kill -9 $$` exits 137;
  - the banner is printed and suppressed by `--silent`;
  - a missing script prints npm's line and exits 1;
  - a manifest changed after registration (`cmp` mismatch) falls through to real npm.
- test/test-runner.test.ts pins that `suiteEnv` adds the fake dir first on PATH and sets both
  variables, and that the recorded real npm is not the fake.

### `tumwater role <id>` and the dashboard role drawer report a deferred inbox prompt and when it delivers, so a role whose only queued message is deferred no longer reads as empty (planned 2026-12-01 by the plan role; touches src/inbox/inbox.ts src/roles/role-view.ts src/roles/role-view-types.ts src/roles/role-render.ts src/ui/gui/gui-client-drawer.ts test/inbox.test.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** A prompt queued with `tumwater prompt --role <id> --at <duration>` is deferred until
its not-before time. Both inspection surfaces read it as absent, because `queuedRolePrompts`
and `queuedRolePromptCount` exclude not-yet-deliverable prompts: the role shows `- Inbox: 0`,
`Next run's prompt: nothing to do this run`, and the drawer says `Nothing to run (empty inbox).`
An operator cannot tell an idle role from one with a message waiting until tomorrow. Name the
deferred prompts and the next delivery time without making them deliverable.

**Approach.**
- `src/inbox/inbox.ts`: beside `queuedRolePrompts`, add an exported
  `deferredRolePrompts(root, role, now)` that walks the same `queuedRolePromptRecords` pass,
  keeps only records whose `notBeforeMs` is a number greater than `now`, and returns
  `{ count, nextAt }` (the earliest deferred time) or null when none is deferred. It reads
  through the existing stat-keyed prompt cache, so it adds no file read to a poll.
- `src/roles/role-view-types.ts`: add optional `deferredInbox?: { count: number; nextAt: number }`
  beside `inboxCount`, present only when at least one prompt is deferred.
- `src/roles/role-view.ts`: give `previewRun` a `now: number` argument (rolePayload passes
  `now.getTime()`), have it return `deferredInbox`, carry that through `AssemblePayloadParams`
  and spread it from `contextFields` only when non-null. Leave `nextPrompt` and `inboxCount`
  semantics unchanged: the preview still shows only the oldest deliverable prompt, and a
  deferred prompt is still not dequeued.
- `src/roles/role-render.ts`: append ` (N deferred)` to the `- Inbox:` line when the field is
  present, and in `inspectNextPromptLines(p, now)` add one muted line naming the deferred
  count and when the next one delivers, rendered with the existing `secondsUntil` plus
  `humanSeconds`. Add nothing when no prompt is deferred, so existing goldens stay unchanged.
- `src/ui/gui/gui-client-drawer.ts`: in `drawerRoleSection`, read `view.deferredInbox`. With a
  null `nextPrompt` and a deferred count, replace `Nothing to run (empty inbox).` with a muted
  line saying the next prompt is deferred and when it delivers; with a non-null `nextPrompt`,
  append that muted line under the prompt. A missing or malformed field adds nothing.
- `docs/cli.md`'s `tumwater role <id>` row and the matching sentence in
  `docs/how-it-works.md` say a deferred inbox message and its delivery time are reported.

**Acceptance criteria.**
- Given a role with one prompt deferred an hour from the injected `now` and nothing deliverable,
  `rolePayload` reports `inboxCount` 0, `nextPrompt` null, and
  `deferredInbox` `{ count: 1, nextAt: <that time> }`; the rendered Markdown has
  `- Inbox: 0 (1 deferred)` and a line matching `/deferred/` and `/delivers in/`.
- Given one deliverable prompt and one deferred prompt, `inboxCount` is 1, `nextPrompt` previews
  the deliverable prompt, and `deferredInbox.count` is 1; collecting again with a `now` past
  `nextAt` reports `deferredInbox` absent and `inboxCount` 2.
- Given no deferred prompt, `deferredInbox` is absent and the rendered Markdown is
  byte-identical to today's (the existing goldens).
- The dashboard role drawer with a null `nextPrompt` and a deferred `deferredInbox` renders a
  muted line naming the deferral and its delivery time; without the field it still prints
  `Nothing to run (empty inbox).`; with a prompt plus the field it renders the prompt and the
  muted line.
- `tumwater role qa --json` carries `deferredInbox` only when a prompt is deferred; the
  existing role-view, inbox and drawer tests pass.

### `tumwater-team status` reports a paused team and a scheduled stop, and marks paused roles in their rows, so a run reading its team's state sees work held instead of a plain `running`/`stopped` header and `idle` rows (planned 2026-12-01 by the plan role; independent of every other entry — src/team-cli.ts and test/team-cli.test.ts are untouched by any waiting plan, and the deferred-inbox plan edits a different sentence in docs/how-it-works.md; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** A team can be paused (`tumwater pause [--for <duration>] [--reason <text>]`, and
`tumwater pause --role <id>`) or scheduled to stop (`tumwater stop --in <duration>`), but
`tumwater-team status` — the read-only view a run uses to see its own team — prints only
`team: running|stopped` and gives every idle role the state `idle`. A role held by a pause reads
exactly like a role with nothing to do, and a team that will stop in ten minutes reads exactly
like one that will not. The status snapshot already carries `paused`, `pausedUntil`,
`pauseReason`, `pausedRunners`, and `runStopsAt`; this view is the one consumer that ignores
them.

**Approach.**
- `src/team-cli.ts` `statusLines`: after `team: <state>`, append
  `pauseBadge(snap.pausedUntil, now, snap.pauseReason)` when `snap.paused` is true, falling
  back to ` · paused` when that helper renders nothing (an indefinite pause with no reason),
  then append `runWindowBadge(snap.runStopsAt, now)`. Both helpers already render the same
  fragments in `src/ui/status-render.ts`'s header, so this view reuses their wording,
  countdown rounding, and ` · stopping` drain form instead of spelling a second version. Keep
  ` · main check … · merge queue: …` after them, so a team with no pause or stop marker prints
  the byte-identical header it does today.
- A role line's state field: `running` when `row.running`, else `paused` when
  `snap.paused || snap.pausedRunners.includes(row.role)`, else `idle`. Use `pausedRunners`
  (not the raw `pausedRoles`) so a base-role marker shows on its instances the way the
  scheduler's `runnerPaused` sees it. A claimed title still follows the state field.
- Update `statusLines`'s doc comment, the module doc's `status` description, and the `USAGE`
  status sentence to name the pause and scheduled-stop report.
- `docs/how-it-works.md`: extend the `tumwater-team status` parenthetical to name each role's
  pause state, the team's pause, and a scheduled stop.

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- With no pause or stop marker, the existing test/team-cli.test.ts cases pass unchanged: the
  header matches `^team: stopped · main check ` and the feature row is
  `feature — idle — <cut title>`, so a team with nothing held prints exactly today's view.
- With `pauseTeam(root, <5 minutes ahead>, "maintenance")`, the header contains `paused`,
  `auto-resumes in`, and `"maintenance"`, and every non-running role line's state field is
  `paused`; a role with a claim keeps its squashed title after the state.
- With `pauseTeam(root)` (no deadline, no reason), the header contains the whole word `paused`.
- With `pauseRole(root, "feature")`, the feature line reads `feature — paused` (or
  `feature — paused — <title>`), while an unpaused role such as `bugfix` still reads
  `bugfix — idle`.
- With a live orchestrator info file (written with `writeOrchestratorInfo` naming the test
  process's pid, alive while the spawned command runs) and
  `scheduleStop(root, <10 minutes ahead>)`, the header contains `stops in `; with a marker
  deadline already past, it contains `stopping`.
- Expected strings are built from the fixture's own deadline and reason and matched as
  substrings or regexes. Only the state words `idle`, `paused`, `running` and `stopping`, and
  the fragments `stops in` and `auto-resumes in`, are pinned as wording.

**Do not.** Change `tumwater status` or the dashboard, which already render these states;
change `tumwater-team runs`; or add quiet-hour, budget-cap, or scheduled-wake state here.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
