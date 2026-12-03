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

### `tumwater report` and `tumwater report --since` count each role's cut-off runs — the runs truncated at the model's context ceiling — so an operator sees which role's long sessions are losing work to the ceiling without asking for the failure digest (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the stale-refusal self-heal entry (src/backlog/backlog-self-heal.ts, src/orchestrator/orchestrator-poll.ts, test/backlog-self-heal.test.ts, docs/how-it-works.md), the backlog section-splice guard entry (src/backlog/backlog-structure.ts, test/backlog-structure.test.ts) and the dashboard compactions-charts entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); none names src/report/, test/report*.test.ts or docs/cli.md's report row, and this entry adds no dashboard chart, flag, config key, endpoint, event type or status field; touches src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-data.test.ts test/report-usage-fold.test.ts test/report.test.ts docs/cli.md)
**Goal.** A run truncated at the model's context ceiling ends `no_change` with `run_end.cutOff: true`, and `src/failure/failure-time-spend.ts` already ranks that cause by agent-hours — but only in the failure digest (`tumwater report --failures`). The day report and `--since` report never mention it, and `tumwater status` shows only a role's current consecutive streak, so an operator reading the ordinary usage report cannot see which role kept losing runs (and tokens) to the ceiling over a day or a window. Add one ranked line beside the other run-outcome lines, as the compactions lines already are.
**Approach.**
- `src/report/report-usage-fold.ts`: add `cutOffRunsByRole: Record<string, number>` to `UsageFold` beside `refusalsByRole` (a comment naming `run_end.cutOff` and that the failure digest's loss ranking is the other reader of the same field), initialize it `{}` in the accumulator factory beside `refusalsByRole: {}`, and in `foldRunOutcomes` add `if (ev.cutOff === true) addTo(target.cutOffRunsByRole, role, 1);` beside the refusal rule. Never subtract from `runsByRole`; do not touch `failedRunsByRole`.
- `src/report/report-types.ts`: `ReportDay` gains the optional `cutOffRunsByRole?: Record<string, number>` beside `refusalsByRole` (absent when the day has none, so an older or clean day keeps its exact shape); `SinceReport` gains the matching optional field beside `refusalsByRole`.
- `src/report/report-data.ts`: `applyTeamDay` sets it through `setMapIfNonempty(day, "cutOffRunsByRole", fold.cutOffRunsByRole)` beside the refusals line, and the role-scoped path adds the same `setMapIfNonempty(day, "cutOffRunsByRole", narrowToRole(fold.cutOffRunsByRole, bases))` beside its refusals line.
- `src/report/report-since-data.ts`: add `"cutOffRunsByRole"` to the `Partial` name list in `sinceRoleMaps` and return `...nonemptyObj<SinceReport>("cutOffRunsByRole", scopedByRole(acc.cutOffRunsByRole, bases))` beside the compactions/dropped-review entries.
- `src/report/report-render.ts` `pushReportFrictionLines`: after the `Failed runs by role` line, `pushPresentRankedLine(lines, "Cut-off runs by role", rankedBy(data.series, "cutOffRunsByRole"));` — zero-means-absent like the compaction lines, so a day with none prints no line rather than a `-`.
- `src/report/report-since-render.ts` `pushSinceFrictionLines`: the same call with `rankedRoleMap(data.cutOffRunsByRole ?? {})` directly after its failed-runs line.
- `docs/cli.md`: in the `tumwater report` row, add one clause after the refusals clause: cut-off runs tallied as `Cut-off runs by role` (each `run_end` whose `cutOff` is true — a run truncated at its model's context ceiling — counted per role; a day or window with none prints no line).
**Files touched.** src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, test/report-data.test.ts, test/report-usage-fold.test.ts, test/report.test.ts, docs/cli.md.
**Acceptance criteria.**
- Given a day whose `run_end` events are `{ role: "feature", result: "no_change", cutOff: true }`, `{ role: "bugfix", result: "no_change" }` (no `cutOff`) and `{ role: "clean", result: "no_change", cutOff: false }`, the collected day carries `cutOffRunsByRole: { feature: 1 }` and the rendered day report prints `**Cut-off runs by role:** feature — 1`.
- Given two cut-off `feature` runs and one cut-off `clean` run on one day, the line reads `**Cut-off runs by role:** feature — 2 · clean — 1` (count descending, then role name).
- A day with no cut-off run carries no `cutOffRunsByRole` key in `--json` and prints no `Cut-off runs by role` line; the same holds for a `--since` window, whose `--json` carries the field only when it has a cut-off run.
- A `--since` window over those events prints the same line in the same position (after `Failed runs by role` and before `Image reroutes by role`) and its JSON carries `cutOffRunsByRole`; `--role feature` narrows it to `{ feature: 2 }`, folding instances to the base role.
- A cut-off run still counts once in `runsByRole` and leaves `failedRunsByRole`, `refusalsByRole`, `compactionsByRole`, the failure digest and every existing report assertion unchanged; a role-scoped day or window whose sole cut-off role is outside the scope carries no key and prints no line.
**Do not.** Add a dashboard chart or touch src/ui/gui; change src/failure/ or its loss-cause ranking; add a flag, config key, endpoint, event field, status field or event type; print a `-` line when nothing was cut off; count a cut-off run as failed or as a refusal; or reorder the report's existing lines.

### The orchestrator queues one ci run a few minutes after the remote-tracking base ref moves, so a push's hosted-CI verdict is read without waiting for the ci role's two-hour clock (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard compactions-charts entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts) and the report cut-off-runs entry (src/report/, test/report*.test.ts, docs/cli.md); none names src/observer/remote-ci.ts, src/observer/remote-ci-watch.ts, src/orchestrator/orchestrator-poll.ts, test/remote-ci.test.ts, test/remote-ci-watch.test.ts or docs/invariants.md, and this entry adds no config key, CLI flag, report line, dashboard surface or GitHub client; touches src/observer/remote-ci.ts src/observer/remote-ci-watch.ts src/orchestrator/orchestrator-poll.ts test/remote-ci.test.ts test/remote-ci-watch.test.ts docs/invariants.md)
**Goal.** `tumwater report`'s remote-CI path lets the ci role read GitHub Actions' verdict on the pushed commit, but the harness only asks ci on its own clock (`roles.ci.minRunIntervalSeconds`, two hours by default). A `git push` updates the local `refs/remotes/<remote>/<base>` ref immediately, so a red push can sit unread for up to two hours even while the team is idle. Watch that ref on the poll (throttled, no network, no GitHub client) and queue one ci wake a few minutes after it moves, once per new sha, so the role's own clock remains the fallback for a push the harness was not running to see (plans/remote-ci.md's deliberately-out-of-scope note names exactly this later plan).
**Approach.**
- `src/observer/remote-ci.ts`: split the body `githubTarget` already has into a module-private `resolveGitHubTarget(root, config): Promise<{ repo: string; branch: string; remote: string } | null>`, where `remote` is the resolved `branch.<branch>.remote` (default `origin`). `githubTarget` returns `{ repo, branch }` from it, keeping its exact current contract, and `remoteCiTarget` returns the full `{ repo, branch, remote }`. No extra git spawn: `resolveGitHubTarget` does the one `git config -z --get-regexp` read and keeps the same null-on-anything-odd contract. `renderRemoteCiBlock`'s `{ repo; branch }` parameter and `remoteCiBlockFor` accept the wider object structurally, so they are untouched.
- New `src/observer/remote-ci-watch.ts`: `REMOTE_CI_REF_POLL_MS = 60_000`, `REMOTE_CI_WAKE_DELAY_MS = 3 * 60_000`, `export interface RemoteCiRefWatch { polledAt: number; seenSha?: string }`.
  - `export function remoteRefWake(prevSeen: string | undefined, refSha: string, checkedSha: string | undefined): { seen: string; wake: boolean }` is the pure decision. With no `prevSeen`, seed to `checkedSha ?? refSha` and wake only when that seed differs from `refSha` (a push that landed while the team was down, already recorded in the ledger as the older sha); with `refSha === prevSeen`, no wake; otherwise advance to `refSha` and wake unless `refSha === checkedSha` (ci already recorded this sha).
  - `export async function pollRemoteCiRef(root, config, state: RemoteCiRefWatch, deps: { now?: number; readRef?: (ref: string) => Promise<string | null>; wake?: (root: string, roles: string[], inMs?: number) => string } = {}): Promise<boolean>` stamps `state.polledAt = now` before any await (the pollOrphanReap stamp-first shape) and returns false inside the throttle. It then returns false when `runnerEnabled(config, "ci")` is false, `remoteCiTarget` is null, or the ref read returns a falsy sha. With a sha it reads the ledger (`readRemoteCi`) and uses `entry.repo === target.repo ? entry.sha : undefined` as `checkedSha`, runs `remoteRefWake`, stores `seen`, and on a wake calls the injected `wake` (default `requestWake` from src/operator/operator-intent.ts) with `[root, ["ci"], REMOTE_CI_WAKE_DELAY_MS]` in a try/catch so a failed marker write never ends the poll. The default `readRef` is `(ref) => refSha(root, ref)` from src/git/git.ts, so a files-backend ref read is a file read, not a spawn.
- `src/orchestrator/orchestrator-poll.ts`: `PollState` gains `remoteCiRef: RemoteCiRefWatch`; `newPollState` sets `remoteCiRef: { polledAt: 0 }` (no `seenSha`). Import `pollRemoteCiRef` and call `await pollRemoteCiRef(root, liveConfig, state.remoteCiRef);` in `pollRequestsAndWatch` directly after `pollGithubIssues`, so the same poll consumes any due wake and a slow ref read stays serialized with the other throttled passes.
- `docs/invariants.md`: add `### INV-BW6: one ci wake per moved remote-tracking base ref` after INV-BW5, with the Guarantee (one scheduled wake per new sha observed on `refs/remotes/<remote>/<base>`, throttled, no wake when ci is off/remote absent/ref unread; the ledger's recorded sha suppresses a wake for a sha already checked; the ref read is local and never a fetch), Binds (`src/observer/remote-ci-watch.ts`'s `pollRemoteCiRef`/`remoteRefWake`, `src/orchestrator/orchestrator-poll.ts`'s call), and Pinned by the new test file's cases.
**Files touched.** src/observer/remote-ci.ts, src/observer/remote-ci-watch.ts (new), src/orchestrator/orchestrator-poll.ts, test/remote-ci.test.ts, test/remote-ci-watch.test.ts (new), docs/invariants.md.
**Acceptance criteria.**
- A fresh watch with an empty ledger and an existing `refs/remotes/origin/main` writes no scheduled-wake file on its first due call and leaves `seenSha` at that ref's sha; a second due call at the same sha still writes none.
- After the ref advances from sha A to sha B, one due call writes exactly one file under `scheduledWakeDir(root)` whose JSON names roles `["ci"]` and `notBeforeMs` equal to that call's `now + 180_000`; the next due call at B writes no second file.
- When the ledger holds a record for the same repo with sha B and `seenSha` is A, a due call writes no wake and advances `seenSha` to B. A ledger record for a different repo is ignored, so the same ref move still wakes.
- With `roles.ci.remote: false`, with `roles.ci.enabled: false`, with no workflow file or no GitHub remote, and with no `refs/remotes/<remote>/<branch>` ref, a due call writes no wake and does not throw.
- Two calls 59_999 ms apart read the ref once (an injected `readRef` is called once); a third call at 60_000 ms reads it again.
- `remoteCiTarget` on a fixture whose `origin` is `https://github.com/znation/tumwater.git` returns `{ repo: "znation/tumwater", branch: "main", remote: "origin" }`, and with `branch.main.remote = upstream` it returns `remote: "upstream"`; `githubTarget` on the same fixtures still returns exactly `{ repo, branch }`, so its existing assertions pass unchanged.
- `newPollState().remoteCiRef` is `{ polledAt: 0 }` with no `seenSha`.
**Do not.** Add a fetch, a network call, a GitHub client, a config key or CLI flag; wake any role but `ci`; touch the remote-CI ledger's record shape or `recordRemoteCi`; change the ci prompt, its Remote CI block or its two-hour interval; or add a dashboard/status surface for the wake.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
