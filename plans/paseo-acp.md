# Paseo ACP — run and steer the team from Paseo over the Agent Client Protocol

Planned 2026-12-06 · requested by user, decisions from an interview the same day · audited against
main `f56ef5e0b` · Paseo facts read from Paseo 0.18.2 (installed app) and its source
(github.com/getpaseo/paseo, `packages/server/src/server/agent/providers/acp-agent.ts`,
`docs/agent-lifecycle.md`) · ACP v1 spec (agentclientprotocol.com/protocol/v1).

## Goal

Open a "Tumwater" agent in Paseo, on the desktop, the phone app or the web, and have it be the
team for that repo: it starts the team if none is running, shows what the team does, takes
director and role prompts, and pauses, resumes, wakes and stops the team, files plans and bugs,
and answers questions. Paseo already runs the operator's own agents (Claude Code, Codex, pi);
this puts the team beside them in the same UI, reachable from anywhere Paseo is.

Paseo adds third-party agents over ACP: an agent is a program that speaks newline-delimited
JSON-RPC 2.0 on stdin/stdout, and a provider entry in `~/.paseo/config.json` names its command:

```json
{
  "agents": {
    "providers": {
      "tumwater": { "extends": "acp", "label": "Tumwater", "command": ["tumwater", "acp"] }
    }
  }
}
```

So the whole feature is one new command, `tumwater acp`, plus that config entry. No Paseo plugin,
no new runtime dependency (tumwater has none today; the ACP subset below is small enough to
hand-roll, the way the claude, codex and opencode stream parsers are).

"AGP" in the request is ACP: Paseo has no other agent protocol (checked the app bundle, its docs
index and its source). An 11-22 session assessed both ACP directions (tumwater as an ACP client
driving agents, and tumwater as an ACP agent); this plan is the second, motivated by Paseo rather
than Zed.

## Decisions (interview, 2026-12-06)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Protocol | ACP v1, the version Paseo 0.18.2 speaks (`@agentclientprotocol/sdk` 0.17.1). |
| D2 | What one Paseo agent stands for | The whole team for the checkout at the session's `cwd`. Not one role, not roles as child sessions. |
| D3 | When a prompt's turn ends | When the run that reads the prompt ends. The turn stays open while the prompt is queued and while that run works, streams the run, and ends with its result. Paseo's finish notification then means "the director has acted". |
| D4 | Who runs the team | Paseo does: opening a Tumwater agent starts the team when none is running in the repository. |
| D5 | Paseo's idle cleanup | The team outlives the `tumwater acp` process. Paseo ends an idle ACP process after an hour (below); the team keeps running, and the next prompt reattaches. `/stop` stops the team; archiving the Paseo agent does not, since tumwater cannot tell an archive from an idle collection. |
| D6 | A team already running in the repo | Attach to it, exactly as if Paseo had started it. |
| D7 | v1 scope | All four groups: live activity feed; team controls (pause/resume/stop/wake, status and spend); backlog and questions (`/plan`, `/bug`, `/questions`, `/answer`); role prompts and image attachments. |
| D8 | Who builds it | The team, from the "Paseo ACP i/n" series in PLANS.md. |

D9–D12 were first drafted without asking; the user reviewed them the same day and changed three:

- **D9. Any checkout works, one team per repository.** A session in a linked worktree (a Paseo
  "worktree" workspace) or on any branch runs the team in that checkout, merging into that
  checkout's branch, exactly as in the main checkout. tumwater has no need of the main checkout:
  `baseBranch` defaults to whatever the team's checkout has checked out, and
  `currentBranchFromHeadFile` already reads a linked worktree's branch. What is repository-wide is
  the role branches (`tumwater/<role>`) and the pins under `refs/tumwater/`, so two teams in two
  checkouts of one repository would fight over them. Hence the only error: a session opened at a
  checkout other than the one where the repository's team is running is refused, naming that
  checkout and its branch. (Today nothing stops a second team in another checkout:
  `assertNoRunningOrchestrator` reads only its own checkout. Part 2's repository-wide lease fixes
  that for `tumwater start` too.)
- **D10. No `tumwater.json`: the session offers `/init`.** It opens without a team and offers
  `/init <brief>` and `/init --adopt` (an existing codebase), and in a linked worktree whose main
  checkout has a `tumwater.json`, `/init --copy` to copy that config (tumwater's own repo
  gitignores `tumwater.json`, so a fresh Paseo worktree of it has none; Paseo's `.worktreeinclude`
  is the standing alternative). The team starts once init succeeds.
- **D11. Cancel never aborts a run** (kept). Cancelling a turn withdraws the prompt if it is still
  queued. If a run has already taken it, cancel stops the turn without aborting the run (the
  director's run does more than this one prompt), and says so; `/abort <role>` is the explicit way.
- **D12. The mode picker is the team's power switch: `running`, `paused`, `stopped`.** Picking
  `stopped` stops the team now (in-flight runs are aborted and resume at the next start), `running`
  starts it or resumes it, `paused` pauses it. Picking `paused` while stopped is refused ("pick
  running to start it"). `/start`, `/stop`, `/pause` and `/resume` do the same as commands.

## How Paseo drives an ACP agent (the facts the design rests on)

All read from Paseo 0.18.2's source unless marked.

1. **One process per Paseo agent.** Paseo spawns the provider's `command`, sends `initialize`, then
   `session/new` with the workspace directory as `cwd` (and its MCP servers, which tumwater
   ignores). Two Paseo agents on one repo are two `tumwater acp` processes; both must attach to the
   same team.
2. **Updates between turns are shown.** `sessionUpdate` translates every `session/update` for the
   session into timeline events whether or not a prompt is in flight (`acp-agent.ts`
   `sessionUpdate` → `translateSessionUpdate` → `pushEvent`, no turn gate). So the activity feed
   can stream while no turn is open. *Not yet seen in the UI*: part 1 confirms the cards render.
3. **Idle collection after one hour, for every ACP agent.** Paseo releases an idle runtime after
   one hour with no foreground turn, permission request, queued message or running client
   terminal (`docs/agent-lifecycle.md` "Runtime residency"; `AcpAgent.canStopRuntime`). Collection
   needs a persistence handle, and Paseo builds one for every ACP session whether or not the agent
   can resume (`describePersistence`). Host setting `agents.idleRuntimeCleanup: false` turns it off
   for every provider. Hence D5.
4. **Cancel has a deadline.** If the agent does not answer `session/cancel` in time, Paseo stops the
   process ("Stopped unresponsive … process after cancel timed out"). `tumwater acp` must answer a
   cancel at once, never after a slow cleanup.
5. **Reload closes and reopens.** Changing provider settings or refreshing an agent closes the
   runtime and opens it again (`session/load` when `loadSession` is advertised, else a new
   session). Paseo keeps its own timeline and does not re-read provider history when it already
   has one.
6. **Slash commands are prompt text.** Commands the agent lists in `available_commands_update` show
   in Paseo's composer; choosing one sends `/name args` as an ordinary `session/prompt` text block
   (ACP "Running commands"; Paseo's `toACPContentBlocks`).
7. **Images pass through** as ACP `image` blocks (base64 `data`, `mimeType`) when the agent
   advertises `promptCapabilities.image`. Other attachments arrive as text.
8. **Modes and config options are rendered.** `current_mode_update`, `config_option_update`,
   `session_info_update` (title) and `usage_update` are all handled.
9. **Tool-call cards.** A tool call of kind `execute`, `read`, `edit`, `search` or `fetch` gets a
   standard card; any other kind shows its raw input/output or text content. Statuses `pending`,
   `in_progress`, `completed`, `failed`.
10. **Protocol version.** Paseo 0.18.2 negotiates ACP protocol version 1. Reconnecting an existing
    session uses `session/load` when the agent advertises `loadSession`, otherwise
    `unstable_resumeSession` when it advertises `sessionCapabilities.resume` (resume never replays
    history). **Confirmed 2026-12-07 against Paseo 0.18.2's bundled source** (`app.asar`): the
    client method is `agent.unstable_resumeSession`, which sends the wire method
    `session/resume` (`schema.AGENT_METHODS.session_resume`) with params `{sessionId, cwd,
    mcpServers?}`; the capability it checks is `agentCapabilities.sessionCapabilities.resume`, and
    the response is read like `session/new`'s (`modes`, `configOptions`, `models`). Tumwater also
    advertises `loadSession` and accepts `session/load` (same handler and response shape as
    `session/resume`), because Paseo's plugin adapter (v0.18.2 and v0.22.4) reopens a closed agent
    through `session/load` and refuses when `loadSession` is false. Neither method replays history:
    the agent keeps no replayable history ("No history replay", part 9).

## Facts about tumwater the design rests on

From a survey of main `f56ef5e0b`. Paths are under the repo's `.tumwater/`.

- **Running-team detection** is `state/orchestrator.json` (`readOrchestratorInfo`) plus a pid
  probe (`orchestratorAlive`). The pid is the orchestrator *generation's*, not the supervisor's.
  The file is removed on every stop **including a self-redeploy**, so between the old generation
  exiting and the new one reaching `publishRunStart` a live supervisor looks like no team at all.
  A second `tumwater start` in that gap makes the respawning generation fail
  `assertNoRunningOrchestrator` and the supervisor exit: attach-or-start must see the gap.
- **Running from any checkout already works, but nothing enforces one team per repository.** The
  team merges into `baseBranch`, which defaults to whatever the team's own checkout has checked out
  (`targetBranch`), and `currentBranchFromHeadFile` reads a linked worktree's `gitdir:` pointer
  (role worktrees rely on it). State lives under the checkout's own `.tumwater/` (gitignored), so a
  team in another checkout has its own history, inbox and spend ledger. The role branches
  (`branchName(role)` = `tumwater/<role>`) and the pins under `refs/tumwater/` live in the shared
  git dir (`commonGitDir`), and `assertNoRunningOrchestrator` checks only its own checkout's
  `orchestrator.json`, so a second team started in another checkout of the same repository is not
  refused today and would collide with the first on those refs.
- **No detached start exists.** `tumwater start` needs no TTY and prints one line per event to
  stdout. `main()` exits on EPIPE, so a team whose stdout is a pipe to `tumwater acp` dies on the
  first event after acp exits. Only the supervised generation arms a parent-death watch
  (`TUMWATER_SUPERVISED` + `TUMWATER_SUPERVISOR_PID`); the top-level supervisor arms none and
  survives its launcher. `childEnv` copies the whole environment, so a launcher must strip those
  two variables.
- **The dashboard already controls a team it did not start**, through files only. Its non-exiting
  cores are the ones acp reuses: `pauseTeam`/`resumeTeam`/`pauseRole`/`resumeRole`
  (team-state.ts), `requestWake`, `requestScheduledStop`, `requestAbort`,
  `submitRolePromptAndWake` (operator-intent.ts), `fileEntryWithBody` + `commitOperatorBacklogEdit`
  (the dashboard's `handleBacklogFile` sequence), `questionListPayload` + `tryAnswerQuestion` +
  `wakeQuestionAsker`, `snapshot` (status-data.ts). Immediate stop is a SIGTERM to the generation
  (`cmdStop`); there is no request file for it. Functions that call `fail()` (`fileBug`,
  `filePlan`, `answerQuestion`, …) exit the process and must not be called from acp.
- **The director is exempt from a team pause**, so a director prompt is read even while the team is
  paused. A SIGTERM aborts in-flight runs (the director's prompt is re-queued, a role's session
  resumes at the next start); it does not finish them, whatever the stop banner says.
- **Events** are `log/events.jsonl` (`HarnessEvent {ts, source, type, …}`, rotated at 16 MB),
  tailed with `followFile` (rotation-safe) seeded by `readEventsTailWithEnd`. A run is
  `(source, run)`: `run_start {run}` … `run_end {run, result, summary, error, durationMs,
  costUsd?}`. Merges are `merge_queued` → `merged` / `merge_failed`; problems are
  `PROBLEM_RESULTS` plus `user_aborted`; team state is `team_paused`/`team_resumed`,
  `role_paused`/`role_resumed` (logged by the poll, not the command), `orchestrator_start`,
  `orchestrator_stop {cause}`, `supervisor_exit`.
- **A prompt has no identity after it is queued.** `prompt_enqueued` and `prompt_taken
  {source, run}` carry only an 80-character preview. A run that ends unfulfilled re-queues the
  prompt as a new file with no event; a user abort of the director drops it; `prompt --top` renames
  it. Linking "my prompt" to "the run that read it" needs a stable id (part 3).
- **Live run output** is the runner's `log/<runnerId>.pi.jsonl`, in pi's event vocabulary for every
  backend (`agent-backend.ts` `StreamTranslator`): `message_update`/`message_end` (text, thinking,
  tool calls), `tool_execution_start`/`_update`/`_end`, and a `tumwater_run {kind: author|gate, ts}`
  marker per run segment, correlated to `run_start`/`run_end` by time (`readRunTranscript`).

## Design

### Shape

`tumwater acp` is a thin, long-lived process: an ACP endpoint plus an observer that steers the team
through the same files the dashboard uses. It never runs roles itself. When a session opens and no
team is running, it launches one with `tumwater start --detach` (part 2) and attaches to it. The
team is an ordinary detached `tumwater start`: it outlives the acp process, self-redeploys as
usual, and is visible to `tumwater status`, the dashboard and every other acp process.

```
Paseo daemon ──stdio (ACP v1)── tumwater acp ──files── .tumwater/ ──files── tumwater start (detached)
   (phone, desktop, web)          one per Paseo agent     inbox, markers,       supervisor + generations
                                                          events.jsonl, *.pi.jsonl
```

### Process discipline

- stdout carries only JSON-RPC: one message per line. A guard installed first thing replaces
  `process.stdout.write` so any stray write (a `say()` deep in a core) goes to stderr instead, and a
  test asserts every stdout line of a scripted session parses. Diagnostics go to stderr, which Paseo
  logs.
- stdin EOF or EPIPE on stdout ends the process promptly (exit 0). Nothing it started depends on it.
- `session/cancel` is answered at once (fact 4). Long work never runs on the request path; replies
  are written as soon as the request is decided.
- Paseo may spawn several acp processes for one repo; each attaches independently. Writes go through
  the cores' own locks and atomic renames, as the dashboard's do.

### Opening a session

`session/new {cwd}`:

1. Resolve `cwd` to its git toplevel, a linked worktree as readily as the main checkout (D9). A
   directory that is not a git repository, or a toplevel with no `tumwater.json`, opens an
   *uninitialized* session (D10): no team, and a first message offering `/init <brief>`,
   `/init --adopt`, and `/init --copy` when this is a linked worktree whose main checkout has a
   `tumwater.json`.
2. Read team liveness for this checkout (part 2): `running`, `restarting` (a live supervisor
   between generations), `elsewhere` (the repository's team runs in another checkout) or `down`.
   `down` → launch `tumwater start --detach` here and wait up to 60 s for `running`; `running` or
   `restarting` → attach (D6); `elsewhere` → refuse with a JSON-RPC error whose message is the
   sentence the user sees: "This repository's team is running in <checkout> on <branch>. Open the
   Tumwater agent there, or stop that team first (`tumwater stop` in that checkout)." (D9). A launch
   that fails or times out still opens the session, with the start log's last lines in the first
   message and "pick running or /start to retry".
3. Answer with a fresh `sessionId` (`tw-<random>`), `modes` (D12: `running`, `paused`, `stopped`,
   current from liveness and the pause marker), a `feed` config option (below), then send
   `session_info_update` (title `Tumwater · <project>`, plus ` · <branch>` when the checkout is not
   on the repository's default branch), `available_commands_update`, and one agent message: what it
   attached to or started, the branch the team merges into, today's spend against the cap, roles
   running, open questions, and "send a message to prompt the director; /help lists commands".
4. Start the feed from the events log's current end.

A team starts only from `session/new`, `/init`, `/start`, or picking the `running` mode. A prompt or
a reattach (part 9) never starts one: a team the user stopped stays stopped until they start it.

### The prompt turn (D3)

Plain text (no leading `/`) is a director prompt. `/prompt <role> <text>` is the same turn for one
role's queue (part 8). One turn follows one prompt:

| Team or prompt event | What the session shows | Turn |
| --- | --- | --- |
| Submitted (`submitRolePromptAndWake`, which wakes the role) | Tool card "Queued for the director · position N", `pending`. If the team is `down`: the same card plus "the team is stopped; pick running or /start to start it". | stays open (ends at once when `down`) |
| Over the length cap, images refused, unknown role | Agent message with the core's own wording; nothing queued | `end_turn` |
| `prompt_taken {promptId}` by `(source, run)` | Card → `in_progress` "Director run R is reading it"; from here the run streams | open |
| The run's author segment in `<source>.pi.jsonl` | Assistant text → `agent_message_chunk`; thinking → `agent_thought_chunk`; each tool call → its own `tool_call` card (`bash` → `execute`, read → `read`, edit/write → `edit`, grep/find/ls → `search`, else `other`) updated through `tool_call_update` | open |
| A gate or review segment of the same run | One collapsed card "Review gate" with its verdict | open |
| `run_end {source, run}` | Card → `completed` (or `failed` for a problem result); final agent message: result, summary, cost, and for `queued` "queued for merge as `<sha>` — the merge shows in the feed" | `end_turn` |
| `prompt_requeued {promptId}` (run aborted, failed unfulfilled, team restarted) | Card back to `pending` with the reason | open |
| `prompt_discarded {promptId}` (user abort) or `prompt_cancelled {promptId}` from elsewhere | Agent message naming who dropped it | `end_turn` |
| `supervisor_exit`, or `orchestrator_stop` whose cause is not `restart` (the team goes down mid-turn) | Agent message "the team is stopped; pick running or /start to start it" — the same wording a down-at-submit turn sends; the prompt stays queued for the next start | `end_turn` |
| `orchestrator_stop` cause `restart` | Nothing: the supervisor respawns the generation that reads the queued prompt (a restart that then fails logs a `supervisor_exit`, answered above) | open |
| `session/cancel` before it is taken | Withdraw the queue file by id (`cancelQueuedFile`), card `failed` "withdrawn" | `cancelled` |
| `session/cancel` after it is taken | Stop streaming; message "the run continues; /abort director stops it" (D11) | `cancelled` |

ACP has no failed stop reason, so a failed run ends `end_turn` with the failure stated. Paseo queues
a second prompt sent during a turn by default, which keeps one prompt per turn.

The session remembers its pending prompt ids (part 9's state file), so a turn lost to a killed acp
process is reported at the next reattach.

### The activity feed (between turns)

Tool cards and short agent messages for team events, at the level the `feed` select option sets
(`session/set_config_option`, kept per session):

| Level | Shows |
| --- | --- |
| `quiet` | Team state (paused, resumed, stopped, started, restarted onto a new build, supervisor exit), budget cap hit, new open questions |
| `merges` (default) | `quiet` plus each merge (`merged`: commit, summary, role), each problem run end (result, role, error), and each director run (one compact card with its summary) |
| `all` | `merges` plus every run as one card that goes `in_progress` at `run_start` and completes at `run_end` |

Cards are keyed `run:<source>#<run>@<run_start ts>` (run numbers reset with `reset-counters`), so a
run's card updates in place. Events the session's own turn is already showing are not repeated.
A burst cap (at most 20 feed cards per 10 s, then one "N more events — /status" message) keeps a
busy hour from flooding the phone.

### Commands (`available_commands_update`)

| Command | Does | Core |
| --- | --- | --- |
| `/help` | Lists the commands and the plain-text-is-a-director-prompt rule | — |
| `/status` | Team liveness, roles running/sleeping/paused, today's spend vs cap, inbox, open questions, merge queue depth, last merges | `snapshot` |
| `/init <brief>`, `/init --adopt`, `/init --copy` | In an uninitialized session only (D10): initializes the checkout (a new brief, adopting an existing codebase, or copying the main checkout's `tumwater.json` into this linked worktree), then starts the team | `initProject` (throws, never exits), part 2 |
| `/start` | Starts the team when it is down (same as picking `running`) | part 2 |
| `/stop [in <duration>]` | Stops now (same as picking `stopped`; SIGTERM: in-flight runs are aborted and resumed at the next start — said in the reply) or at a time | `cmdStop`'s signal path, `requestScheduledStop` |
| `/pause [<role>] [for <duration>]`, `/resume [<role>]` | Team or one role | `pauseTeam`, `pauseRole`, `resumeTeam`, `resumeRole` |
| `/wake <role…>\|all` | Wakes roles now | `requestWake` |
| `/abort <role>` | Aborts that role's current run | `requestAbort` |
| `/prompt <role> <text>` | A role prompt turn (part 8) | `submitRolePromptAndWake` |
| `/plan <title>` + body lines, `/bug <title>` + body lines | Files, commits and wakes, as the dashboard does | lifted `handleBacklogFile` sequence (part 7) |
| `/questions`, `/answer <n> <decision>` | Lists open questions; records an answer and wakes the asker | `questionListPayload`, `tryAnswerQuestion`, `wakeQuestionAsker` |

A command finishes in its own turn with `end_turn` and a short reply, except `/prompt`, which is a
prompt turn. Arguments are parsed with the same shapes the CLI accepts (durations, role ids with
typo suggestions). Mode changes (`session/set_mode`, D12): `stopped` stops the team now, `running`
starts it when down and resumes it when paused, `paused` pauses it and is refused while the team is
stopped. The session sends `current_mode_update` whenever liveness or the pause marker changes,
whoever changed it. An uninitialized session offers only `/help`, `/init` and `/status`, and no
modes until init succeeds.

### Reattach after idle cleanup (part 9)

The acp process keeps `state/acp/<sessionId>.json`: `cwd`, the events cursor (byte offset and last
`ts`), the feed level, and pending prompt ids. It advertises the reconnect capabilities Paseo uses
(`loadSession` and `sessionCapabilities.resume`, fact 10). On reconnect — `session/load` from
Paseo's plugin adapter, or `session/resume` from other clients — it reloads that file, sends one
catch-up message for the gap ("while
Paseo was away: 41 runs, 9 merges, 2 failed runs, 1 new question; your prompt '…' was read by
director run 812: done"), and resumes the feed. While Paseo has the runtime collected, the feed
does not flow; an operator who wants it always live sets `agents.idleRuntimeCleanup: false` on
the Paseo host, at the cost of keeping every Paseo agent resident. State files older than 30 days
are pruned at session open.

### Setup

```json
{ "agents": { "providers": { "tumwater": { "extends": "acp", "label": "Tumwater", "command": ["tumwater", "acp"] } } } }
```

in `~/.paseo/config.json` on the host that runs the team, then `paseo reload`. Create a Paseo
workspace on the repo, local or worktree (D9), and start a Tumwater agent there. In a worktree
workspace the team merges into that worktree's branch; when the repository gitignores
`tumwater.json`, list it in Paseo's `.worktreeinclude` or use `/init --copy`. docs/paseo.md (part 10)
carries this, the commands, the idle-cleanup note and the one-team-per-repository refusal.

### Trust

A prompt or command from Paseo carries the same authority as the dashboard's director prompt box.
Paseo authenticates its own clients (local socket, SSH, or its end-to-end encrypted relay); tumwater
adds nothing on top. `tumwater acp` only acts on the checkout at the session's `cwd`.

## Not in v1

- A Paseo provider plugin (custom timeline cards, spend in Paseo's usage meter, an idle-cleanup
  veto, an install check). Worth it once the plain ACP agent is in daily use.
- Roles as their own sessions (ACP subagents are v2; Paseo speaks v1), and `session/list` import of
  past runs.
- QUESTIONS.md as ACP permission prompts or elicitation: questions are free-form decisions that can
  wait days, not allow/deny prompts, and Paseo 0.18.2's ACP client has no elicitation.
- Paseo's model picker (no `models`): the team's models stay in `tumwater.json`.
- Zed, JetBrains and other ACP clients: nothing here is Paseo-specific on the wire, but only Paseo is
  tested.

## Risks and open items

- **Feed rendering between turns** (fact 2) is read from Paseo's source, not seen. Hand step H1 checks
  it on part 1; if Paseo hides between-turn cards, the feed falls back to the catch-up message at the
  start of each turn plus `/status`.
- **Paseo changes.** The facts above are from 0.18.2. docs/paseo.md names the version tested, and
  the opt-in smoke (part 10) is the regression check.
- **Long turns.** A director prompt can wait minutes for its run, longer when the director is busy.
  The turn stays open by design (D3); Paseo's queueing keeps later prompts in order.
- **Two teams.** Part 2's repository-wide lease closes both the redeploy gap and the
  second-checkout gap, for `tumwater start` as well as for acp.
- **State is per checkout.** A team started in another checkout of the repository begins with that
  checkout's own (possibly empty) history and inbox, and its daily spend counts from that checkout's
  own events, so moving the team between checkouts on one day can exceed `maxDailyCostUsd` in total.
  Acceptable for v1; a repository-wide spend ledger would be its own plan.

## Hand steps (the operator; the team cannot drive Paseo)

- **H1 (after part 1).** Add the provider entry, `paseo reload`, create a Tumwater agent on a scratch
  repo; confirm the ready message, `/help`, and that the between-turn test message part 1 sends
  renders in the desktop and phone apps. Record the Paseo version in docs/paseo.md.
- **H2 (after part 5).** On tumwater's own repo: open an agent with the team down (it starts), send a
  director prompt, watch it queue, stream and end; cancel one while queued and one mid-run.
- **H3 (after part 10).** The whole walk-through from the phone: feed levels, pausing, stopping and
  starting through the mode picker, `/plan`, `/answer`, an image prompt, an hour idle (runtime
  collected) and the catch-up message. Then a Paseo worktree workspace on a scratch repo: `/init
  --copy`, the team merging into the worktree's branch, and a second agent on the main checkout
  refused while that team runs.

## Series

Ten parts, "Paseo ACP i/10" in PLANS.md. Parts 1, 2 and 3 are independent of each other; 5 and 6
can run side by side after 4; 7, 8 and 9 after their own prerequisites.

| Part | What | Requires |
| --- | --- | --- |
| 1 | `tumwater acp`: JSON-RPC transport, stdout guard, `initialize`, `session/new` in any checkout (uninitialized sessions included), `/help`, cancel | — |
| 2 | `tumwater start --detach`, the repository-wide team lease, `teamLiveness` (running / restarting / elsewhere / down) | — |
| 3 | Stable prompt ids through enqueue, take, requeue, top/bottom, cancel and discard, carried on every prompt event | — |
| 4 | Session open: attach, start, or the one-team refusal; title, modes reflected, the activity feed and its `feed` option | 1, 2 |
| 5 | Director prompt turns and run streaming (D3, D11) | 3, 4 |
| 6 | Team controls: `session/set_mode` (running / paused / stopped), `/init`, `/status`, `/start`, `/stop`, `/pause`, `/resume`, `/wake`, `/abort` | 4 |
| 7 | `/plan`, `/bug`, `/questions`, `/answer`, over a backlog-file core shared with the dashboard | 6 |
| 8 | `/prompt <role>` turns and image attachments | 5, 6 |
| 9 | Reattach: reconnect capability, per-session state, catch-up message | 5 |
| 10 | docs/paseo.md, README, opt-in `npm run smoke:paseo` | 7, 8, 9 |
