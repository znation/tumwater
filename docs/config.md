# Settings

Settings live in `tumwater.json`: enabled roles, model (either one model id or a map of tiers
`small`/`default`/`strong` — omitted tiers inherit `default`; per-tier `fallback` overrides may
name a model or `"pause"`, and a role's `model` may name a tier; see
[plans/model-tiers.md](../plans/model-tiers.md)),
run intervals and timeouts (`minRunIntervalSeconds`, `runTimeoutSeconds`), the merge batch size
(`mergeBatchMax`), per-role `instances` (`feature` and `bugfix` may each run 1–8 parallel instances, every one
with its own branch and state; default 3), the daily spend cap
(`maxDailyCostUsd`, with optional per-role caps `maxDailyCostUsdPerRole` — a role over its own
cap starts no new runs until the next local day or a live edit), a
`maintenancePerWorkMerge` ratio (default 2; a rolling 24 h allowance of that many
code-maintenance merges per feature/bugfix/director merge, plus a floor of 12 — when the
window reaches it the scheduler holds the enabled maintenance roles until it rolls under, and a
fresh `tumwater wake <role>` or an inbox message for one admits a single run anyway), a nightly
`quietHours` window (e.g. `"23:00-07:00"` local time) during
which roles start no new runs (the director is exempt), with optional per-role windows
`quietHoursPerRole` — a role inside its own window starts no new runs, whether or not the
team-wide window covers now — a
`diskHoldGB` free-space floor (default 10; when the volume
holding the worktrees drops below it, no new work starts until free space recovers 5 GB above it;
0 disables), a `diskReclaimGB` pressure-reclaim threshold (default 40; below it idle worktrees
drop their gitignored build outputs before the hold engages; 0 disables), and a
`worktreeIdleReclaimHours` window (default 24; an hourly pass drops a worktree's gitignored build
outputs once it has sat unused that long, whatever the free space; 0 disables), a
`worktreeSlots` count of workspaces shared by role runs and merge checks (default
`maxConcurrent` + 1; a value below `maxConcurrent` with an instance role's `instances` above 1 — the default 3 included — raises the standing amber `instance-pool` alert) — your own
`customRoles`, and an
optional `notify` shell command run when the team needs a human (a budget pause, the
cap-reached switch to the cost-free fallback, a budget warning
at 80% of the cap while the gate is still open, a role's own cap warning or cap pause, low disk
space holding new work, a repeated-failure pause, main's check failing, a failed merge, a blocked restart, a posted question, a blocked backlog entry, the
team going down — the command gets
`TUMWATER_EVENT_TYPE` (the type names are in the Notify events table below), `TUMWATER_EVENT_SOURCE`, and `TUMWATER_EVENT_MESSAGE` in its environment;
verify it with `tumwater notify --test`; a hook that exits nonzero logs a warning and raises a standing dashboard alert while a failed page is within the last day).
Edits apply live while the team runs. `tumwater.json` is strict JSON: no comments, no trailing
comma before a closing brace or bracket. A file that uses either is refused, and the refusal names
which one it found and where (a broken `tumwater.example.json` is reported the same way). A config
file written before the settings were renamed still
loads, and `tumwater doctor` names each older key with its new name.
From the terminal, `tumwater config` prints the effective config as JSON, `tumwater config get
<key>` reads one resolved value, `tumwater config set <key> <value>` writes one top-level
key, and `tumwater config unset <key>` removes one — the inverse of `set`, so a value reverts
to its default or disappears from its map or section (the confirmation names what the key now
resolves to, and says so when the file never held it); dotted keys
(`maxDailyCostUsdPerRole.feature 1.5`, `roles.qa.model x`, `review.model x`, `bootstrap.untilPlansDone 3`, `githubIssues.enabled false`) merge one entry into the
existing map, role entry or section, while bare keys replace the whole value. `roles` always merges the built-in
catalog per entry at load, so a bare `config set roles` replaces the file's section but cannot
disable a role by omission — disable one with `tumwater config set roles.<id>.enabled false`.

## Every setting

`tumwater config` prints the effective values, and `tumwater config get|set|unset <key>` reads or writes them. One row per top-level key of `tumwater.json`, in the order the schema lists them; `test/config-doc.test.ts` fails when a row is missing or stale. Defaults are what a file with no entry for the key gets.

| Key | Default | What it does |
| --- | --- | --- |
| `provider` | none | The pi provider name; unset leaves pi's own default. |
| `model` | none | The model for runs: one selector `provider/id[:thinking]`, or a map of tiers `small`/`default`/`strong` whose entries may be selector objects `{ "backend", "model", "thinking" }`; unset leaves pi's own default. |
| `thinking` | none | The pi thinking level; unset leaves pi's own default. |
| `backend` | `"pi"` | The default backend for every selector that names none: `"pi"`, `"claude"`, `"opencode"` or `"codex"`; a tier entry, role, review or fallback step names its own beside its `model`. A model id never names a backend: `claude/<id>`, `opencode/<id>` (under pi) and a bare `claude-…` id under pi fail the load, each message naming the `backend` edit, and a top-level `agent` key is an unknown key naming `backend`. See [backends.md](backends.md). |
| `baseBranch` | none | The branch the team merges into and bases every role's worktree on; unset targets whichever branch the primary checkout has checked out, and an explicit value must exist. |
| `agentBin` | none | The agent binary to spawn (`TUMWATER_PI_BIN` overrides it for one invocation); unset means `pi`, and a value with a path separator is resolved to an absolute path. |
| `backends` | `{}` | Per-backend overrides of the binary (`bin`), extra arguments (`args`), and, for claude and codex, a team config dir (`configDir`), keyed by `pi`, `claude`, `opencode` or `codex`; see [backends.md](backends.md). `backends.claude.configDir` becomes `CLAUDE_CONFIG_DIR` for every claude process, so team transcripts and login live outside `~/.claude` (keeps a personal `funes` hook from indexing the team; it needs a one-time `claude auth login` in that dir). `backends.codex.configDir` is the Codex home (`CODEX_HOME`) — one `CODEX_HOME=<dir> codex login` seeds it. `backends.opencode.bin` names the OpenCode CLI (`TUMWATER_OPENCODE_BIN` overrides it for one invocation), and `backends.opencode.args` appends extra argv. An opencode passthrough arg is appended last and a positional value would be joined into OpenCode's message, so pass flag values as `--flag=value`. |
| `check` | none | The project's own verification command (`command`, optional cheaper `gateCommand`, optional `mergeCommand` (a cheaper check inside the merge lock; defaults to `gateCommand` when unset, and `""` keeps the full check in the lock; the main watch then runs the full check on main after the merge and a red reverts the change), optional `rerunCommand` (re-runs only named tests: the harness appends one quoted `<file>#<name>` per failing test; the main watch confirms a red and the gate checks whether its failures are main's with it instead of a second full check; unset, an npm project with a `test:rerun` script uses `npm run test:rerun --`, and `""` is off), `fullIntervalMinutes` (whole minutes between the main watch's full checks on main's latest tip, default 60; the watch runs the full check at most once per interval, only while a code commit the newest full verdict does not cover sits on main, and `0` restores one full run per new code head; every new head still gets the diff rules), `cwd`, `timeoutSeconds`); unset detects an npm script at the nearest installed root. Editable from the dashboard Settings card as `Declared check (JSON)`. A role may also declare `check.command` through the staged config request (`.tumwater-config-request.json`, see `tumwater prompt`): the config request accepts only `customRoles` and `check.command` — never `gateCommand`/`mergeCommand`/`timeoutSeconds`, so a role can declare a check but not turn the gates off — and a declared command is run green in the worktree before it is written. When no check is declared and the team is running, the orchestrator queues the director one automatic request to declare one (the same two routes — a `test`/`typecheck`/`build` npm script, or `check.command`); the plan and feature roles are never asked to plan or build the declaration. |
| `piArgs` | `[]` | Extra arguments passed straight to pi; a flag the team sets itself is rejected. Team pi runs pass `--no-extensions` and re-enable only pi's built-ins (`llama.cpp`, `codemode`, `tool-search`) explicitly, so pi's auto-discovery — installed packages, `~/.pi/agent/extensions`, a target repo's own `.pi/extensions`, and the `mcp.json` server built-in — can never put an operator MCP server into a team run; `tumwater doctor`'s "pi extensions" row names what is being skipped. |
| `maxConcurrent` | `6` | The most model runs in flight at once across all roles, merges included — the director's runs count too, and a message to the director waits at the front of the line. |
| `mergeBatchMax` | `3` | The most approved changes stacked into one merge and one shared check; 1 merges every change on its own. |
| `maxConcurrentChecks` | `2` | The most runs of the project's check in flight at once across the whole team (editable from the dashboard Settings card as `Max concurrent checks`). |
| `worktreeSlots` | none | How many shared workspaces role runs and merge checks lease; unset means `maxConcurrent` + 1. A value below `maxConcurrent` with an instance role's `instances` above 1 raises the standing amber `instance-pool` alert. |
| `minRunIntervalSeconds` | `20` | The minimum seconds between two runs of the same role, even when woken early. |
| `runTimeoutSeconds` | `14400` | The hard cap on one run, in seconds (four hours). |
| `quietTimeoutSeconds` | `3600` | Kill a run that emits no output for this many seconds, and kill a run whose one open tool call has had no content-bearing update for twice this window — even while the run as a whole keeps making progress; 0 disables both kills. |
| `toolCallStallSeconds` | `300` | Warn — this threshold never kills — when one tool call has been open this many seconds with no output, or a model request has gone this long with no reply; 0 disables the warning. The kill for a hung call binds to `quietTimeoutSeconds` doubled, not this window. |
| `unansweredStallSeconds` | — | Per-model override (seconds) for the unanswered-model-request warning, keyed by `<provider>/<model>` (e.g. `"qwenrunner/Qwen3.8-27B-MLX-Serve-4bit": 1800`): a listed model's request waits this long instead of `toolCallStallSeconds` before the warning fires, so a slow local model's long prefill of a large context is not named as a hang while a cloud model stays on the short default. 0 disables the warning for that model; an unlisted model uses `toolCallStallSeconds`. Only the unanswered-request warning reads it, never the stalled-tool-call warning or the quiet kill. |
| `logMaxBytes` | `16777216` | Rotate each role's pi transcript log when it exceeds this many bytes (16 MiB). The harness event log is separate: it rotates at a fixed 16 MiB and keeps five rotated generations, so a by-hand audit still sees months. |
| `sessionRetentionDays` | `7` | Delete session files older than this many days — at orchestrator start, once a day while the team runs, and at once whenever you change this window. The pass covers each role's pi session files and session ledgers, the full-output files kept for oversized tool results, the salvaged workspace patches, and the expired OpenCode and Codex sessions named by each backend's ledger (0 disables). Kept salvage patches report their deadline against this window on `tumwater doctor` and `tumwater status`, which say outright that such patches are never pruned when it is `0`. The blocking pass writes a progress marker and logs a `maintenance_start`/`maintenance_done` pair per half that has work. |
| `maxDailyCostUsd` | `50` | The daily spend cap in USD; once reached, roles start no new runs until local midnight or a live edit; 0 disables. |
| `maxDailyCostUsdPerRole` | none | Per-role daily caps in USD, keyed by role id; 0 disables that role's cap and an absent role is uncapped. The director is exempt from per-role caps. A key must name a known role id (built-in or `customRoles`): a key naming an unknown role id fails config validation with an error naming the key and id, so a typo never silently disables the cap. |
| `maintenancePerWorkMerge` | `2` | Code-maintenance merges allowed per feature, bugfix or director merge in a rolling 24 h window, on top of a floor of 12. |
| `quietHours` | none | A daily local-time window `"HH:MM-HH:MM"` in which roles start no new runs; empty or unset means off. |
| `quietHoursPerRole` | none | Per-role quiet-hours windows, keyed by role id; a role is held when either its own window or `quietHours` covers now. The director is exempt from per-role windows. A key must name a known role id (built-in or `customRoles`): a key naming an unknown role id fails config validation with an error naming the key and id, so a typo never silently disables the window. |
| `diskHoldGB` | `10` | The free-space floor in GB for the volume holding the worktrees; below it no new work starts; 0 disables. |
| `diskReclaimGB` | `40` | Below this many GB free, idle worktrees drop their gitignored build outputs before the hold engages; 0 disables. |
| `worktreeIdleReclaimHours` | `24` | Hours a worktree may sit unused before its gitignored build outputs are dropped; 0 disables. |
| `notify` | none | A shell command run when the team needs a human; empty or unset disables. |
| `fallback` | none | The budget fallback as one selector, a step object `{ "backend", "model", "thinking", "maxDailyCostUsd" }`, a list of those, or a map by tier (values may be `"pause"`); see [backends.md](backends.md). |
| `fallbackModel` | none | The free model roles switch to when `maxDailyCostUsd` is reached, as `provider`/`model`/`thinking`; mutually exclusive with `fallback`. |
| `thrashTurns` | `40` | A run is flagged high-friction only when it used more than this many assistant turns and ran longer than `thrashMinutes`. |
| `thrashMinutes` | `30` | The wall-clock minutes half of the high-friction test; see `thrashTurns`. |
| `idleBackoff` | `{"initialSeconds":120,"factor":2,"maxSeconds":3600}` | How long a role sleeps after an unproductive run — one that changed nothing, or declined to run (`skipped`): the first sleep, the multiplier for each further such run, and the ceiling. A director that declines to run is exempt and stays on its minimum interval. |
| `autoRestart` | `true` | Rebuild and restart onto new code when main's build inputs move past the running build and main is green; off, the dashboards only flag the stale build. |
| `autoDecide` | `false` | No-decision mode (mirrors GitHub issue #10): when on, the director decides every question that would surface to the user instead of parking it for you — answering the open questions and deciding the forks the ask rules would raise. The key validates and persists from the Settings card; the director sweeps QUESTIONS.md `## Open` and answers every open question itself, never parking a new question for you, and a role run that leaves QUESTIONS.md with an open question main's copy does not carry queues one director prompt to answer them, so the mode never waits for an operator prompt. |
| `maintenanceMode` | `false` | Maintenance mode (GitHub issue #11): on, the plan role plans internal-facing work or improvements to existing features only — its prompt carries a maintenance-mode block and never writes a new plan for a new user-facing feature — and the scheduling poll declines every feature-role start with a recorded `maintenance-mode` skip reason, its dashboard cell reading `idle: maintenance mode is on — feature work waits`, while bugfix, plan, the director and the maintenance roles keep running; in-flight feature runs finish and planned entries wait until the mode turns off; off, everything runs as usual. Not the `maintenancePerWorkMerge` code-maintenance allowance, which meters maintenance merges per feature merge instead. |
| `bootstrap` | none | Set by `tumwater init` on a new project: `untilPlansDone` holds the maintenance roles until that many plans are Done; removing it ends bootstrap early. |
| `review` | `{"enabled":true,"exemptPaths":["*.md","docs/**"]}` | The adversarial review (`enabled`, `exemptPaths`, `provider`, `model`, `thinking`, `timeoutSeconds`). `timeoutSeconds` (default 900; at least 3600 while the reviewer's own model is a free one, since a slower free model needs as many turns) is the reviewer run's wall-clock budget, stretched under a starved host by the load-to-cores ratio and with the reviewed diff's size (each capped at double, the product never above the run's budget) so a progressing review of a large diff is not killed by load or diff it does not control; a wedged one is still killed by the quiet watchdog within the bounded wall. Every merged commit is reviewed after landing (part 3d/3) unless review is disabled or the diff is exempt; a rejection keeps the commit on main with the reviewer's reasons. Everything deterministic stays fail-closed before merge for every role — the build pre-check and the three findings a later commit cannot repair (a brief-block edit, a protected edit, a secret leak); a conflict marker, a false-fix claim and a broken backlog structure are repairable by a later commit, so the gate no longer rejects them and the main watch reports each on main's tip. A rejection answers with the reviewer's own fix when the review carries one (Forward, never back) — the main baseline watcher and fast-merge's "a red main stops nobody" carry that churn. |
| `githubIssues` | `{"enabled":true,"close":true,"scanIntervalMinutes":60,"authors":"collaborators","mirrorLabel":"tumwater"}` | The GitHub issues mirror (plans/github-issues.md): `enabled` turns it and its `github issues` doctor row off; `close` lets a finished mirrored entry close its issue (with `close` off, an issue a director reports fixed is still named `fixed` by the issues read and is no longer counted as waiting); `scanIntervalMinutes` is the clock between scans, a whole number of at least 15; `authors` is `collaborators` (the repo's collaborators' issues only) or `anyone`; `mirrorLabel` is the label that marks an issue as backed by a maintainer, non-empty with no comma — tumwater reads it and never writes labels. All five parts are live: the scan lists the open issues hourly with a paginated `gh api` (at most 500), trusted ones are mirrored into the backlog through the director (the scan reads each trusted issue's thread itself — at most 20 threads a scan, the newest 300 comments each — and keeps only comments a maintainer stands behind: a maintainer association, the issue's reporter, or any author when `authors` is `"anyone"`; the kept comments are fenced into the director prompt, which is told never to read the raw thread, and an issue whose thread read is still owed is not queued), a finished mirrored entry closes its issue with `gh issue close`, and `tumwater issues` reads the ledger file alone. Each scan that returns a complete listing also records the issues the previous scan held open that GitHub no longer lists — closed, deleted or converted upstream, never by tumwater — keeping the 50 most recent in the same ledger, listed last by `tumwater issues` with a `closed upstream` count in the header and a `last seen open <ago>` age in place of any close date; those records are never mirrored, never counted as unmirrored, and close nothing; such an issue also stops holding the fixes-waiting-for-a-push count, so no surface keeps promising a push that would close it. When any issue sits in that state, its count also rides that row's detail — an `ok` row while no open plan or bug still mirrors the lost issue, a `warn` naming the stranded entry when one does — and a `github-upstream-closes` dashboard banner, blue because it asks nothing of the operator, so it never counts in the page's needs-you tally — both surfaces speak the one sentence over the one ledger count. |
| `customRoles` | `[]` | Your own roles; each is merged into `roles` as enabled at load. |
| `roles` | the built-in catalog | Per-role entries merged over the built-in catalog; the fields are in the next table. |

The fields of a `roles.<id>` entry:

| Key | Default | What it does |
| --- | --- | --- |
| `enabled` | `true` (`false` for selfcheck and feedback) | Whether the role runs. `feedback` and `selfcheck` are alternatives: selfcheck files tumwater bugs into the local BUGS.md on the tumwater repo itself (dogfood), while `feedback` files them as GitHub issues on znation/tumwater from any other install that opts in; that role files nothing upstream until `roles.feedback.enabled` is true (the GitHub-issues mirror is separate — it is on by default under `githubIssues`). |
| `instructions` | none | Extra instructions appended to this role's prompt. The director's entry is honored like any role's (its notes stay unset, the `role` command's `--clear-notes` refusal). |
| `provider` | none | A provider override for this role; unset uses the top-level value. |
| `model` | none | A model override for this role: a selector, or a tier name from the top-level `model` map; a value one or two letters off a tier name (in any case) is rejected as a misspelled tier; unset uses the role's catalog tier. |
| `backend` | none | The backend (`pi`, `claude`, `opencode`, `codex`) that runs this role's `model`; the id passes to it as written. Alone, it inherits the tier's model only when that tier already routes to the same backend, otherwise the backend's tier default applies. `tumwater role <id> --backend` writes this field (`--clear-backend` clears it). See [backends.md](backends.md). |
| `thinking` | none | A thinking-level override for this role; unset uses the top-level value. |
| `minRunIntervalSeconds` | `3600` for plan and organize, `1800` for readme, `7200` for qa, ci, selfcheck and feedback, `21600` for steward, otherwise the top-level value | The minimum seconds between two runs of this role, overriding the top-level value. While PLANS.md's `## Planned` still has planning room (`planBacklogFull` false — below the plan role's eligible-plan target, or holding a plan that needs review), the plan role schedules with a zero gap instead, so a productive plan run reruns on the next poll and an unproductive one drops to the idle backoff; once the target is met the plan role defers (`plans-full`) and this interval applies. |
| `instances` | `3` | How many runs of the role may write code at once, 1–8; accepted only for feature and bugfix. Editable from the dashboard Settings card as `Feature role instances` (`roles.feature.instances`) and `Bugfix role instances` (`roles.bugfix.instances`); `maxConcurrent` still caps every run. An idle extra costs nothing: an instance with no unclaimed eligible entry is skipped without a run, and a feature instance with no eligible plan at all stands down, so extra instances spend only when there is queued work for them — set `1` to keep one runner per role. Above 1, tumwater keeps up to twice as many runners (`feature` … `feature-10` at 5), so a runner waiting on its change does not hold a place. When `worktreeSlots` sits below `maxConcurrent`, an instance count above 1 — the default included — raises the standing amber `instance-pool` alert. |
| `remote` | on when detectable | Whether the `ci` role reads the hosted CI's verdict on the pushed main; accepted only for `ci`. `false` stops the ci role checking GitHub Actions and drops the `REMOTE:` line; absent means on whenever detection finds a GitHub remote and a `.github/workflows` file (plans/remote-ci.md). |

Model backends (OpenAI-compatible endpoints, the `claude` backend, and fallbacks) are covered in
[backends.md](backends.md).

A Claude model beside models from other providers on pi is a selector object with the backend
named: `"strong": { "backend": "claude", "model": "claude-opus-5-5" }` runs on the claude CLI's
included usage, while `anthropic/claude-…` stays on pi (see
[plans/agent-backends.md §3](../plans/agent-backends.md)). A fallback step takes the same keys
(`{ "backend", "model", "thinking", "maxDailyCostUsd" }`).

## Notify events

The `notify` command receives one of these values as `TUMWATER_EVENT_TYPE`; each type pages at most once a minute; an event that minute held back is sent when the minute ends (the newest one, with a count of the others), and `tumwater notify --test` sends `merge_failed`.

| Event | When it fires |
| --- | --- |
| `budget_warning` | Daily spend crossed 80% of the cap and the gate is still open: time to raise the cap or fix the fallback before the pause. The event names up to three roles that spent the most today. |
| `role_cap_warning` | One role's own daily spend crossed 80% of its cap and it is still running: time to raise the cap before the pause. |
| `budget_paused` | The spend cap is hit with no usable free fallback, so the roles are stopped; the message names the lift paths (raise or remove `maxDailyCostUsd`, or wait for the local day to roll over); like `budget_warning` it carries `topRoles`, the roles spending most today, omitted when none did. |
| `budget_fallback` | The spend cap is hit and a usable cost-free fallback is configured, so the roles keep running on it and subscription runs accrue as notional spend outside the cap; the message names the model the team switched to, and like `budget_paused` it carries `topRoles`, omitted when none spent. |
| `role_streak_paused` | The repeated-failure breaker paused a role; the message names the streak and its last error. |
| `role_cap_paused` | A role reached its own daily cost cap and stops starting runs. |
| `disk_low` | Free space on the worktrees volume dropped below `diskHoldGB`, so new work is held. |
| `rate_limit_hold` | Several roles' runs ended on the same provider-failure kind — 429s, or a connection/timeout/5xx backend failure — within a short window, so the roles on that provider start no new runs until the hold re-opens; the director keeps running. One page per quiet→held crossing; the message names the kind, the hit roles, the provider scope and the hold's length. |
| `main_red_hold` | Main's own check is failing; a code role keeps authoring on top of it. When the check names its failing tests, the message names the first and says changes that add no new failures still merge; otherwise it says a change whose own check fails is kept until main moves. Either way the `ci` healer is handed the red. |
| `remote_ci_failed` | GitHub Actions failed on a pushed main the `ci` role cannot see from this machine (plans/remote-ci.md): the message names the failed commit and its GitHub URL, and the `ci` role reproduces it and fixes or files it. One page per commit turning failed; re-recording the same failed commit pages nothing. |
| `merge_failed` | A merge finished without landing its change; the message names the change's summary and why the merge failed: the review's first reason, or the check, block or error that stopped it. |
| `review_dropped` | A post-merge review gave up at the failure limit, so its commit stays on main unreviewed — the review safety net is gone on a change that already merged; the message names the commit and the last failure's reason. |
| `restart_blocked` | The restart onto the new main is blocked, and the team is stuck behind it. |
| `question_posted` | A merge added a new entry under `## Open` in QUESTIONS.md; only a human can answer it; the message names the question's number and the `tumwater questions answer` command. |
| `entry_refused` | A refusal note landed, so the entry is held until a human or the director releases it; the message names the held entry. |
| `github_issues_unavailable` | The issues mirror went dark: the scan found `gh` missing, logged out or unable to list the issues after it was usable, and fixing it is a human act (a `gh` login); one page per outage, the message naming the repo and the reason. |
| `supervisor_exit` | The supervisor gave up and the team is down; the supervisor runs the hook itself. |
