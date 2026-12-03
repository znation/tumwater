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

### The dashboard day Usage view charts each day's cut-off runs by role, the browser twin of the report's `Cut-off runs by role` line (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the remote-tracking ci-ref entry (src/observer/remote-ci.ts, src/observer/remote-ci-watch.ts, src/orchestrator/orchestrator-poll.ts, test/remote-ci.test.ts, test/remote-ci-watch.test.ts, docs/invariants.md); neither names src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts or test/gui-client-report.test.ts, and this entry adds no report-side fold, endpoint, status field, config key or CLI flag; touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)
**Goal.** `tumwater report` and `tumwater report --since` print `Cut-off runs by role` (runs truncated at the model's context ceiling, from each day series' `cutOffRunsByRole`), and the dashboard's since window renders that Markdown. The dashboard's day Usage view (the 7/14/30/90-day series view) charts runs, failures, compactions and every other per-role friction tally the report prints, but no cut-off chart, so an operator reading a multi-day window in the browser cannot see which role kept losing runs (and tokens) to the ceiling without switching to the CLI.
**Approach.**
- `src/ui/gui/gui-client-report-chart.ts`:
  - In `reportRoleOrder`, add `"cutOffRunsByRole"` to its seedFields list directly after `"checkpointCompactionsByRole"`, so a role that only cut off (no run in `runsByRole`) still gets a zero-total row and its own color, as the compaction siblings do.
  - Add `function chartCutOffRunsByRole(data)` directly after `chartFailedRunsByRole`, with a doc comment naming it the browser twin of the report's `Cut-off runs by role` line (the adjacent failed/cut-off pair, as the report prints it) and one line: `return roleStackChart(data, "cutOffRunsByRole", (n) => plural(n, "cut-off run"), countAxis, true);`.
- `src/ui/gui/gui-client-report.ts`: in the Usage render chain, directly after the `Failed runs by role` term and before the `Merged by role` term, insert `(seriesHasAny(d, "cutOffRunsByRole") ? block("Cut-off runs by role", chartCutOffRunsByRole(d)) : "") +`, keeping the report's zero-means-absent rule so a window with none renders no card and older payloads keep today's markup.
- No src/report, server or docs change: `ReportDay.cutOffRunsByRole` already rides the day series `/api/report` returns, and docs/how-it-works.md does not enumerate the Usage view's charts.
**Files touched.** src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.
**Acceptance criteria.**
- Given a two-day series whose first day carries `cutOffRunsByRole: { feature: 2, bugfix: 1 }` and whose second carries `{ qa: 1 }`, `chartCutOffRunsByRole` draws three segments titled `2026-09-01 · feature: 2 cut-off runs`, `2026-09-01 · bugfix: 1 cut-off run` and `2026-09-02 · qa: 1 cut-off run`, and its legend before the closing `</div>` is byte-identical to `chartRunsByRole`'s legend for the same series.
- A series whose only cut-off map is `{ feature: 0 }` renders no segments and `seriesHasAny(d, "cutOffRunsByRole")` is false; a series with a positive cut-off map is true.
- Given a day with `runsByRole: {}` and `cutOffRunsByRole: { clean: 1 }`, `reportRoleOrder` lists `clean` (a zero-total row) and the chart draws its segment — a role that only cut off keeps its row and color.
- The Usage render chain carries exactly one `seriesHasAny(d, "cutOffRunsByRole") ? block("Cut-off runs by role", chartCutOffRunsByRole(d)) : ""` term, positioned after `block("Failed runs by role"` and before `block("Merged by role"`; a report with no cut-off renders neither card, and every existing chart, tile and line renders unchanged.
**Do not.** Change src/report/ or its fold, `/api/report`'s payload, the CLI lines' wording, order or zero-absent rule, or docs; add a flag, endpoint, `--json` key, status field or tooltip; chart a zeroed map as if it were data; or reorder the charts already in the chain.

### `tumwater-team status` names a claim-less idle role's cut-off streak, so a run reading its team can tell a context-ceiling episode from an ordinary no-change run (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the remote-tracking ci-ref entry (src/observer/remote-ci.ts, src/observer/remote-ci-watch.ts, src/orchestrator/orchestrator-poll.ts, test/remote-ci.test.ts, test/remote-ci-watch.test.ts, docs/invariants.md) and the dashboard cut-off-runs chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); none names src/team-cli.ts, test/team-cli.test.ts or docs/how-it-works.md's `tumwater-team` paragraph, and this entry adds no CLI flag, config key, event type, status field, endpoint or dashboard surface; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)
**Goal.** A run truncated at its model's context ceiling ends `no_change` with `run_end.cutOff: true`, so `RunnerState.cutOffStreak` counts the episode while `noChangeStreak` counts the same runs as ordinary no-change ones. `tumwater status`'s resting cell already reads ` · cut off ×N` (via `restingStreakSuffix` in src/ui/status-model.ts, threshold 2), and the dashboard's role rows mirror it. `tumwater-team status` — the compact view a *run* reads to see what its siblings are doing — shows only `last: no change 5m ago` for that same role, so a sibling cannot tell a window-burning cut-off episode from a benign idle run.
**Approach.**
- src/team-cli.ts: widen `lastOutcomeText`'s row parameter with `cutOffStreak?: number` and, after the `last: <label><age>` fragment is built, append ` · cut off ×N` when `(row.cutOffStreak ?? 0) >= 2`, using the same two-or-more threshold and wording as `restingStreakSuffix`. A value of 0, 1, or an absent field appends nothing, so today's line stays byte-identical. The number is not free text, so it crosses no new terminal boundary.
- Both existing call sites (the gate-held branch and the ordinary claim-less branch) already hand `lastOutcomeText` the whole `StatusRoleRow` (`RunnerState` carries `cutOffStreak`), so no caller changes; the suffix rides before the existing ` · next run: …` fragment so an idle role reads `last: no change 5m ago · cut off ×2 · next run: 10m`.
- docs/how-it-works.md: in the `tumwater-team` paragraph, after the sentence naming each claim-less role's `last outcome and how long ago`, add that the line also names ` · cut off ×N` when the role's consecutive cut-off streak stands at two or more (the status table's resting-cell threshold and wording), so a run reading its team sees a context-ceiling episode rather than an ordinary no-change run.
- No `src/ui/status-payload.ts`, `src/status/`, `src/ui/status-model.ts` or GUI change: the field already rides the snapshot, and the status table and role drawer already render the streak.
**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- Given a claim-less idle `feature` row with `lastResult: "no_change"`, `lastRunEndedAt` five minutes ago and `cutOffStreak: 2`, `tumwater-team status` prints exactly `feature — idle — last: no change 5m ago · cut off ×2`.
- With that role also due a next run (`nextRunAt` ten minutes out), the line reads `feature — idle — last: no change 5m ago · cut off ×2 · next run: 10m`; the cut-off fragment sits between the last outcome and the next-run fragment.
- The same row with `cutOffStreak: 1` or `cutOffStreak` absent prints `feature — idle — last: no change 5m ago` (or with only its next-run suffix), exactly as today; a `cutOffStreak: 3` row prints ` · cut off ×3`.
- A running role, a role holding a claim, and a gate-held role with `cutOffStreak: 2` keep every existing fragment and gain the cut-off suffix on their `last:` clause where one is shown; `tumwater-team runs` and every other status line render unchanged.
- test/team-cli.test.ts adds one case beside `a claim-less role names its last outcome and age`, and its existing assertions (including the exact held, quiet-hours and next-run lines) pass unchanged.
**Do not.** Add or change a `no change ×N` suffix, change `rolePhase`/`restingStreakSuffix` or the status table's threshold, add a status-payload field or GUI element, chart or alert, touch the `tumwater-team runs` view or its 4 KB bound, or reorder the existing header and role fragments.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
