# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo ACP, part 1/10: `tumwater acp` speaks ACP v1 on stdin/stdout — the JSON-RPC transport, a stdout guard, `initialize`, `session/new` in any checkout with an init hint for an uninitialized one, `/help` and cancel (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md; touches src/acp/acp-rpc.ts src/acp/acp-server.ts src/acp/acp-command.ts src/cli.ts src/cli/cli-help-text.ts src/cli/cli-flag-specs.ts docs/cli.md DEVELOPMENT.md test/acp-rpc.test.ts test/acp-server.test.ts test/helpers/acp-client.ts)

**Goal.** The skeleton every later part builds on: a `tumwater acp` command that Paseo can spawn as
an ACP agent (plans/paseo-acp.md, "How Paseo drives an ACP agent"). After this part, a Paseo agent
configured with `"command": ["tumwater", "acp"]` opens in any checkout, answers `/help`, and says
when the checkout is not initialized yet. It does not touch the team yet.

**Approach.**
- New `src/acp/` directory, added to DEVELOPMENT.md's layout list in one line ("the `tumwater acp`
  command: an Agent Client Protocol endpoint that Paseo spawns; it steers the team through the same
  files the dashboard uses").
- `acp-rpc.ts`: newline-delimited JSON-RPC 2.0 over a Readable/Writable pair. Requests, responses,
  notifications and errors; a malformed line answers `-32700` and the reader keeps going; an
  unknown method answers `-32601`; ids are echoed exactly. No dependency: hand-rolled, like the
  backend stream parsers. Requests the agent sends (none yet) get their own id space.
- `acp-server.ts`: the method table over that transport, taking injected streams, a clock and the
  repo resolver, so tests drive it in-process. `initialize` answers protocol version 1 with
  `agentCapabilities` `{ loadSession: false, promptCapabilities: { image: false, audio: false,
  embeddedContext: false } }`, `agentInfo` `{ name: "tumwater", version }` and no auth methods.
  `session/new {cwd}` resolves `cwd` to its git toplevel — a linked worktree (a Paseo worktree
  workspace) exactly like the main checkout (plans/paseo-acp.md D9) — answers a fresh
  `tw-<random hex>` session id, and sends one `agent_message_chunk` notification *after* the
  response: "Tumwater ACP is connected to <project> (<branch>). The team controls arrive in later
  releases; /help lists what works now." (this message is also hand step H1's between-turn render
  check). A directory that is not a git repository, or a toplevel with no `tumwater.json`, still
  opens; its message says the checkout is not initialized and to run `tumwater init` there for now
  (`/init` in the session arrives in part 6 — D10). Keep the initialized state on the session for
  later parts.
  `session/prompt` answers `/help` (the command list, here only `/help`) and any other text with a
  one-line "not yet supported" reply, each as an `agent_message_chunk`, then `{stopReason:
  "end_turn"}`. `session/cancel` (a notification) makes the in-flight prompt, if any, answer
  `{stopReason: "cancelled"}` at once.
- `acp-command.ts`: `cmdAcp` installs the stdout guard first (replace `process.stdout.write` so only
  the transport's writer reaches fd 1; anything else is redirected to stderr), then runs the server
  on `process.stdin`/`process.stdout`. stdin end or an EPIPE on stdout exits 0. Takes no flags
  (`--help` only).
- Register `acp` in `COMMAND_HANDLERS` (lazy import), add its HELP stanza and its docs/cli.md row
  ("speak the Agent Client Protocol on stdin/stdout for Paseo; see docs/paseo.md" — the doc itself
  lands in part 10, so link plans/paseo-acp.md until then).
- test/helpers/acp-client.ts: a scripted client (send request, await response by id, collect
  notifications) usable over in-process streams and over a spawned `tumwater acp`.

**Acceptance criteria.**
- In-process tests: `initialize` → version 1 and the capabilities above; `session/new` on an
  initialized repo, and on a linked worktree of it, answers a session id and then exactly one agent
  message naming the checkout's branch; on an uninitialized checkout and on a non-git directory it
  opens with the not-initialized message; `/help` and other text end `end_turn`; a cancel during a prompt ends it `cancelled`; a
  malformed line gets `-32700` and the next valid request still answers; an unknown method gets
  `-32601`.
- One spawned test: a scripted session against `node dist/src/cli.js acp` where every stdout line
  parses as JSON-RPC (a core that `say()`s must not break this — the test triggers one stray
  stdout write through a seam), and closing stdin exits 0 within 2 s.
- `tumwater help acp` prints the stanza; test/cli-doc.test.ts passes with the new row.
- **Do not** start, attach to or read the team, add `session/load`, modes or config options here.

### Paseo ACP, part 2/10: `tumwater start --detach` launches the team in the background with its output in a log file, a repository-wide team lease closes the self-redeploy and second-checkout gaps, and `teamLiveness` reads running, restarting, elsewhere or down (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Facts about tumwater" and "Opening a session"; touches src/cli/cli-start.ts src/cli/cli-start-supervisor.ts src/process/supervisor.ts src/paths.ts src/team/team-liveness.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/start-detach.test.ts test/team-liveness.test.ts)

**Goal.** `tumwater acp` must start a team that outlives it (plans/paseo-acp.md D4/D5), and must
not mistake a team in the middle of a self-redeploy, or a team running in another checkout of the
same repository, for no team (D9: any checkout may run the team, one team per repository). Today
there is no detached start; a team whose stdout is a pipe exits on EPIPE when the reader goes;
`orchestrator.json` is removed during a self-redeploy, so a second `tumwater start` in that gap
kills the respawning generation (it fails `assertNoRunningOrchestrator` and the supervisor exits);
and `assertNoRunningOrchestrator` reads only its own checkout, so a second team can start in
another worktree of the repository and collide with the first on the shared `tumwater/<role>`
branches and `refs/tumwater/` pins. All three fixes help a plain terminal user too.

**Approach.**
- The team lease: `tumwater-team.json` `{root, branch, supervisorPid, startedAt}` in the
  repository's shared git dir (`commonGitDir(root)`), so every checkout of the repository reads the
  same one. `superviseStartCommand` takes it when the supervisor starts (refusing when a live lease
  names another checkout) and removes it on every exit path of the supervisor (normal end,
  crash-loop give up, signal). A lease whose pid is dead is stale and taken over. Path helper in
  paths.ts.
- New `src/team/team-liveness.ts` `teamLiveness(root)` → `{state, root?, branch?, pid?}`:
  `"elsewhere"` when a live lease names another checkout; else `"running"` when this checkout's
  `orchestrator.json` pid is alive (which also covers a team started by a build that predates the
  lease); else `"restarting"` when a live lease names this checkout; else `"down"`. Non-throwing,
  stat-cached like `readOrchestratorInfo`.
- `assertNoRunningOrchestrator` also refuses on `"elsewhere"` ("this repository's team is already
  running in <root> on <branch> (pid N) — stop it there first") and on `"restarting"` ("a team is
  restarting onto a new build (supervisor pid N) …"), except inside a supervised generation whose
  `expectedSupervisorPid()` equals the lease's pid (the respawn must not refuse itself).
- `tumwater start --detach`: refuses when `teamLiveness` is not `"down"`; refuses `--once`;
  combines with `--gui`, `--port`, `--all-interfaces`, `--token`, `--for`, `--role`. It spawns
  `process.execPath <cli> start <the same flags minus --detach>` with `detached: true`, stdin
  ignored, stdout and stderr appended to `log/start.log` (a dated header line per launch; rotate to
  `start.log.1` past 16 MB), `TUMWATER_SUPERVISED` and `TUMWATER_SUPERVISOR_PID` removed from the
  child's environment, `--token`'s value passed through the dashboard token environment variable
  rather than argv, and the child unref'd. It then waits up to 60 s for `teamLiveness` to read
  `"running"`, printing `team started in the background (pid N); output in .tumwater/log/start.log`
  and exiting 0, or the log's last 20 lines and exiting 1 if the child exited or the wait ran out.
  `--json` prints one acknowledgement object `{command: "start", status: "started"|"failed",
  pid?, log}`. Export the launch as a function (`startTeamDetached(root, flags)` returning that
  outcome) so part 4 calls it in-process.
- HELP stanza and docs/cli.md: the `--detach` flag and that `tumwater stop` stops a detached team.

**Acceptance criteria.**
- test/team-liveness.test.ts: running / restarting / elsewhere / down from fixture records with
  live and dead pids, including a stale lease and a lease naming another linked worktree of the same
  repository.
- test/start-detach.test.ts, on the fake backend the existing start tests use: `start --detach`
  exits 0 while the team keeps running after the launcher is gone; the team's pid is not in the
  launcher's process group; events keep arriving in `events.jsonl` and `log/start.log` grows;
  `tumwater stop` stops it and removes the lease and `orchestrator.json`; a second `start --detach` while it runs
  refuses; `start --detach --once` refuses; `--json` prints the object.
- In a linked worktree of the test repository: `start --detach` there runs a team whose state is
  under that worktree's `.tumwater/` and whose lease names that worktree and its branch, and
  `start` in the main checkout meanwhile refuses with the elsewhere sentence.
- A unit test pins the respawn exemption: a supervised generation with the matching supervisor pid
  passes `assertNoRunningOrchestrator` while the lease is live; an unsupervised start refuses.
- **Do not** change `tumwater status`, the dashboard, or doctor's readings of team liveness here.

### Paseo ACP, part 3/10: every queued prompt keeps one stable id from enqueue through take, re-queue, top/bottom and cancel, and every prompt event carries it, so an observer can follow "my prompt" to the run that read it (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "The prompt turn"; touches src/inbox/inbox.ts src/inbox/inbox-submit.ts src/inbox/pending-prompt.ts src/inbox/inbox-top.ts src/inbox/inbox-cancel.ts src/inbox/prompt-not-before.ts src/runner/runner.ts src/runner/runner-recovery.ts src/operator/operator-intent.ts src/events/event-format-inbox.ts src/events/event-labels.ts test/inbox-prompt-id.test.ts)

**Goal.** A Paseo turn stays open until the run that reads its prompt ends (plans/paseo-acp.md D3).
Today nothing links a queued prompt to that run except an 80-character preview: `prompt_enqueued`
and `prompt_taken` carry no id, a run that ends unfulfilled re-queues the prompt as a new file with
no event, a user abort of the director drops it silently, and `prompt --top`/`--bottom` rename the
file. Give each prompt an identity that survives all of these.

**Approach.**
- The id is the first queue file's stem (`<epochMs>-<seq6>-<pid>`), written into the queue file as
  a marker line in the not-before marker's style (prompt-not-before.ts owns that vocabulary: compose,
  parse, strip) and stripped wherever the not-before marker is stripped, so a run, a preview, the
  dashboard and `prompt --list` never show it. A file without the marker (queued by an older
  build) uses its own stem.
- Re-queues keep the id: `requeueUnfulfilled` / `requeueForResume` / `enqueueCarryingImages` copy
  the marker and log `prompt_requeued {source: role, promptId, run, reason}`. A user abort that
  discards the director's prompt logs `prompt_discarded {source, promptId, run, reason}`.
- `prompt_enqueued`, `prompt_taken`, `prompt_cancelled`, `prompt_edited`, `prompt_topped` and
  `prompt_bottomed` gain `promptId`. Top/bottom keep the marker through the rename.
- `submitRolePrompt`, `submitPrompt` and `submitRolePromptAndWake` make the id available to callers
  (part 5 needs it); a cancel by id (`cancelQueuedPrompt(root, role, promptId)`) joins the
  position- and file-addressed cancels in inbox-cancel.ts.
- Register the two new event types wherever the event vocabulary is enumerated (event-labels.ts,
  event-format-inbox.ts — the existing vocabulary tests name every place) with one-line formats:
  `prompt re-queued for <role> after run N (<reason>)`, `prompt for <role> dropped (<reason>)`.

**Acceptance criteria.**
- test/inbox-prompt-id.test.ts: one id is seen on `prompt_enqueued`, `prompt_taken`, and on
  `prompt_requeued` after an unfulfilled run, on the next `prompt_taken` of the re-queued copy, on
  `prompt_topped` after `--top`, and on `prompt_cancelled` for a cancel by id; a discarded director
  prompt logs `prompt_discarded` with it; the marker never appears in the text a run receives, in
  `prompt --list`, in previews or in `/api/status`'s inbox prompts.
- A queue file without the marker is taken with its stem as the id.
- Every existing inbox, prompt and runner test passes unchanged.
- **Do not** change prompt ordering, deferral, or what a run's prompt says.

### Paseo ACP, part 4/10: opening a Tumwater session in Paseo attaches to the checkout's team, starts one, or refuses when the repository's team runs in another checkout, and the session shows the team's activity between prompts at a `feed` level the user picks (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Opening a session" and "The activity feed"; requires Paseo ACP part 1/10 and part 2/10 landed; touches src/acp/acp-server.ts src/acp/acp-session-open.ts src/acp/acp-feed.ts src/acp/acp-updates.ts test/acp-session-open.test.ts test/acp-feed.test.ts)

**Goal.** One Paseo agent is the whole team (D2): opening it starts the team when none runs in the
repository (D4), attaches when this checkout's runs (D6), refuses when another checkout's runs
(D9), and from then on the team's merges, failures and state changes show
up in the Paseo timeline as they happen, whether or not a prompt is in flight.

**Approach.**
- `acp-session-open.ts`: for an initialized checkout (an uninitialized one opens as part 1 left it,
  with no team and no modes), `teamLiveness` → `"down"` calls part 2's `startTeamDetached` and
  waits for `"running"` (60 s); `"running"`/`"restarting"` attach; `"elsewhere"` answers a JSON-RPC
  error with plans/paseo-acp.md's sentence naming that checkout and its branch (D9). A failed
  launch still opens the session; its first message carries the start log's last lines and the
  `/start` hint (part 6 adds `/start`; until then "run `tumwater start --detach`"). The response
  adds `modes` `{currentModeId, availableModes: running, paused, stopped}` read from liveness and
  the team pause marker (D12; `session/set_mode` arrives in part 6 and answers "not yet supported"
  until then) and
  `configOptions` with one `select` option `feed` (`quiet`, `merges` default, `all`). After the
  response: `session_info_update` with title `Tumwater · <project name>` (plus ` · <branch>` off the
  repository's default branch), then one agent message — started or attached (with the supervisor
  pid and the branch the team merges into), today's spend against the cap, roles running, open
  questions, "send a message to prompt the director (coming soon); /help lists commands".
- `acp-feed.ts`: tails `events.jsonl` from its end at open (`readEventsTailWithEnd` +
  `followFile`, which handles rotation) and maps events to updates by level per plans/paseo-acp.md
  "The activity feed": team state (`team_paused`/`resumed`, `role_paused`/`resumed`,
  `orchestrator_start`/`stop` with `cause: restart` as "restarted onto a new build",
  `supervisor_exit`), budget cap hit, new open questions; at `merges`, `merged` and problem
  `run_end`s and director runs as compact cards; at `all`, every run as one card keyed
  `run:<source>#<run>@<run_start ts>` that goes `in_progress` → `completed`/`failed`. A burst cap
  (20 cards per 10 s, then one "N more events — /status" message). A liveness or pause-marker change,
  whoever made it, sends `current_mode_update`. `session/set_config_option` for `feed` switches level and
  answers the updated options.
- `acp-updates.ts`: the small builders for `session/update` payloads (agent message, tool call,
  tool call update, mode, config, session info) so later parts share one vocabulary.
- If a helper under src/ui/ is the natural reuse, add src/acp/ to the command layer in DEVELOPMENT.md's
  layout rule and test/layering.test.ts in this part; otherwise read src/events/ and src/status/.

**Acceptance criteria.**
- test/acp-session-open.test.ts (in-process server, fixture records, the launcher injected): down →
  the launcher is called once and the session opens with "started"; running and restarting → no
  launch, "attached"; elsewhere → a JSON-RPC error naming the other checkout and its branch, and no
  launch; a failing launcher → the session still opens with the log tail; an uninitialized
  checkout → no launch and no modes; the modes' current id follows liveness and the pause marker; the title update and the one message are sent after the
  response.
- test/acp-feed.test.ts (events appended to a fixture `events.jsonl`): each level shows exactly the
  events listed; a run's card updates in place; rotation mid-tail loses nothing; the burst cap
  folds the excess into one message; a pause marker written by another process sends
  `current_mode_update`; `session/set_config_option` changes the level live.
- **Do not** queue prompts, run commands other than `/help`, or add reattach here.

### Paseo ACP, part 5/10: a message typed in Paseo becomes a director prompt whose turn stays open while it is queued and while the director's run that reads it works, streams that run, and ends with its result (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "The prompt turn"; requires Paseo ACP part 3/10 and part 4/10 landed; touches src/acp/acp-turn.ts src/acp/acp-run-stream.ts src/acp/acp-server.ts src/acp/acp-feed.ts test/acp-turn.test.ts test/acp-run-stream.test.ts)

**Goal.** D3 and D11: chatting with the Tumwater agent prompts the director, and Paseo's "agent
finished" notification fires when the director has acted on it.

**Approach.**
- `acp-turn.ts`: plain text (no leading `/`) → `submitRolePromptAndWake(root, director, text)`,
  keeping part 3's prompt id. A length-cap or other submit refusal answers an agent message with the
  core's wording and `end_turn`, queuing nothing. Then follow the id through the events tail, per the
  table in plans/paseo-acp.md "The prompt turn": a `tool_call` card "Queued for the director ·
  position N" (`pending`); `prompt_taken {promptId}` → card `in_progress` naming `(source, run)` and
  start streaming; `run_end` for that `(source, run)` → card `completed`/`failed`, final message
  (result, summary, cost; for `queued`, the commit sha and "the merge shows in the feed"),
  `end_turn`; `prompt_requeued` → card back to `pending` with the reason, keep waiting;
  `prompt_discarded` or a `prompt_cancelled` from elsewhere → message naming it, `end_turn`. With
  the team `down`, queue it, say "the team is stopped; pick running or /start to start it", `end_turn`.
- `session/cancel`: before `prompt_taken`, withdraw it with part 3's cancel by id, card `failed`
  "withdrawn", answer `cancelled`; after, stop streaming, message "the run continues; /abort director
  stops it", answer `cancelled`. Both answer immediately (Paseo kills an agent that answers a cancel
  late).
- `acp-run-stream.ts`: tails `log/<source>.pi.jsonl` from the `prompt_taken` time and translates the
  run's author segment (pi's vocabulary, every backend): assistant text → `agent_message_chunk`;
  thinking → `agent_thought_chunk`; each tool call → `tool_call` with kind `execute` for bash,
  `read`, `edit` for edit/write, `search` for grep/find/ls, else `other`, then `tool_call_update`
  with status and output from `tool_execution_end`. A `tumwater_run {kind: "gate"}` segment becomes
  one collapsed "Review gate" card with its verdict. Stops at the matching `run_end`.
- The feed (part 4) skips the director run card and prompt events this session's own turn is
  showing.

**Acceptance criteria.**
- test/acp-turn.test.ts with simulated events and pi lines: queued → taken → streamed → ended
  emits the card states and messages above and answers `end_turn` exactly once; a re-queue keeps the
  turn open and the next take resumes; discard, cancel-from-elsewhere and team-down end it with
  their messages; cancel before take removes the queue file and answers `cancelled`; cancel after
  take answers `cancelled` without writing an abort request; an over-cap prompt queues nothing;
  another session's prompt taken by the same director run is not mistaken for this one.
- test/acp-run-stream.test.ts: pi-vocabulary fixtures from each backend's translator map to the
  updates above; a gate segment folds to one card; output after the run's `run_end` is not shown.
- Hand step H2 in plans/paseo-acp.md is the operator's live check.

### Paseo ACP, part 6/10: team controls from Paseo — the mode picker runs, pauses and stops the team, and `/init`, `/status`, `/start`, `/stop`, `/pause`, `/resume`, `/wake` and `/abort` work as slash commands (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Commands"; requires Paseo ACP part 4/10 landed; touches src/acp/acp-commands.ts src/acp/acp-server.ts src/operator/operator-intent.ts src/cli/cli-operator-commands.ts test/acp-commands.test.ts)

**Goal.** Everything the dashboard's controls do, from the phone (D7 "team controls", D12), plus
initializing a checkout from an uninitialized session (D10).

**Approach.**
- `acp-commands.ts`: a command table (name, input hint, handler) that also produces
  `available_commands_update` (sent at session open and whenever the table's availability changes,
  e.g. `/start` only while the team is down). A prompt starting with `/` and a known name runs the
  handler, replies with one agent message and `end_turn`; an unknown `/name` replies with a typo
  suggestion. Arguments use the CLI's own parsers (durations, role ids with suggestions).
- Commands, each over the dashboard's non-exiting core: `/status` (`snapshot`: liveness, roles,
  spend vs cap, inbox, open questions, last merges), `/start` (`startTeamDetached`), `/stop` and
  `/stop in <duration>` (`requestScheduledStop`), `/pause [<role>] [for <duration>]` and
  `/resume [<role>]` (`pauseTeam`, `pauseRole`, `resumeTeam`, `resumeRole`), `/wake <role…>|all`
  (`requestWake`), `/abort <role>` (`requestAbort`). Immediate stop is a SIGTERM to the generation
  today, inside `cmdStop`, which `fail()`s: lift that into a non-exiting `stopTeamNow(root)` in
  operator-intent.ts returning `signalled`/`gone`/`not running`, and have `cmdStop` call it. The
  `/stop` reply says in-flight runs are aborted and resumed at the next start.
- `session/set_mode` (D12), answered at once: `stopped` → `stopTeamNow`; `running` →
  `startTeamDetached` when down, `resumeTeam` when paused; `paused` → `pauseTeam`, refused with
  "the team is stopped; pick running to start it" while down. Part 4's watch sends the
  `current_mode_update`.
- `/init <brief>`, `/init --adopt` and `/init --copy`, offered only in an uninitialized session
  (D10): `initProject` (it throws, never exits; its message is the reply on failure) with the brief
  or `adopt`; `--copy` copies the main checkout's `tumwater.json` (the first `git worktree list
  --porcelain` entry) into this linked worktree, offered only when that file exists. On success the
  session becomes initialized, starts the team as part 4 does (the elsewhere refusal becomes the
  reply), and sends the modes and the full command list.
- `/help` lists the table.

**Acceptance criteria.**
- test/acp-commands.test.ts: each command calls its core with the parsed arguments (cores injected)
  and replies once; bad arguments reply with the CLI's wording and change nothing; `/start` is
  offered only while the team is down; `session/set_mode` maps `stopped` to `stopTeamNow`, `running`
  to a launch when down and a resume when paused, and `paused` to the pause marker, refused while
  down; `/init` with a brief, with `--adopt` and with `--copy` initializes a fixture checkout and
  then starts the team, an `initProject` error is the reply, `/init` is not offered once
  initialized, and `--copy` is not offered without a main-checkout config;
  `/stop` with no team replies "not running".
- `tumwater stop`'s existing tests pass on `stopTeamNow`.

### Paseo ACP, part 7/10: `/plan` and `/bug` file backlog entries and `/questions` and `/answer` handle open questions from Paseo, over a backlog-file core the dashboard now shares (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Commands"; requires Paseo ACP part 6/10 landed; touches src/backlog/backlog-file-entry.ts src/gui/gui-backlog-commands.ts src/acp/acp-commands.ts test/backlog-file-entry.test.ts test/acp-backlog-commands.test.ts)

**Goal.** D7 "backlog and questions": file a plan or a bug and answer the team's questions from
Paseo, with the same commit and wake the dashboard does.

**Approach.**
- Lift `handleBacklogFile`'s sequence (gui-backlog-commands.ts: `normalizeEntryBody`,
  `bodyStructureProblem`, `fileEntryWithBody`, `commitOperatorBacklogEdit`, wake the owning role)
  into `src/backlog/backlog-file-entry.ts` returning an outcome (filed with file/title/stamp, or the
  problem sentence). The dashboard's handler becomes HTTP glue over it; its tests pass unchanged.
- `/plan <title>` and `/bug <title>`: the first line after the command is the title, later lines the
  body. Reply with the filed heading and stamp, or the problem.
- `/questions`: `questionListPayload` numbered with age; `/answer <n> <decision>`:
  `tryAnswerQuestion` (with the listed title as the expected title, so a list that moved refuses),
  commit, `wakeQuestionAsker`. Never call the CLI's `fail()`-based `fileBug`, `filePlan` or
  `answerQuestion`.
- New open questions already appear in the feed (part 4); its card says "/answer <n> <decision>".

**Acceptance criteria.**
- test/backlog-file-entry.test.ts: the lifted core files, commits and wakes exactly as the dashboard
  did, and returns each problem sentence the dashboard returned.
- test/acp-backlog-commands.test.ts: `/plan` and `/bug` with and without a body file and commit;
  an empty title replies with the problem; `/questions` lists; `/answer` records, commits and wakes
  the asker; answering a stale number refuses.
- The dashboard's backlog tests pass unchanged.

### Paseo ACP, part 8/10: `/prompt <role> <text>` sends a role prompt whose turn follows that role's run, and images attached in Paseo reach the prompted role (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "The prompt turn"; requires Paseo ACP part 5/10 and part 6/10 landed; touches src/acp/acp-turn.ts src/acp/acp-commands.ts src/acp/acp-images.ts src/acp/acp-server.ts test/acp-role-prompt.test.ts test/acp-images.test.ts)

**Goal.** D7 "role prompts and images".

**Approach.**
- `/prompt <role> <text>` runs part 5's turn against that role's queue: `submitRolePromptAndWake`
  with the role, the same card states, and streaming from the runner that took it (`prompt_taken`'s
  `source`, e.g. `feature-2`, read from that runner's `pi.jsonl`). Unknown role → suggestion,
  nothing queued.
- `initialize` advertises `promptCapabilities.image: true`. `acp-images.ts` turns ACP `image`
  blocks (`data` base64, `mimeType`) into `PromptImageInput` (`name` from the mime type's
  extension), checks `promptImagesProblem` and `imagePromptGuidance(root, role)` first, and replies
  with their refusal or notice wording; a refusal queues nothing. Images on a plain message go to the
  director; on `/prompt`, to that role. Images on any other command are refused with a sentence.

**Acceptance criteria.**
- test/acp-role-prompt.test.ts: a role prompt is queued for that role and its turn ends at that
  runner's `run_end`, streaming from the runner named in `prompt_taken`; unknown role queues nothing.
- test/acp-images.test.ts: png/jpeg blocks are attached to the queued prompt; a fifth image, an
  oversize image, an unsupported type, and a role whose model cannot read images (with no reroute)
  each refuse with the inbox's own sentence and queue nothing; a reroute notice is passed on.

### Paseo ACP, part 9/10: after Paseo closes an idle Tumwater agent, the next prompt reconnects to the same session and opens with one catch-up message covering what the team did meanwhile and what became of pending prompts (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Reattach after idle cleanup"; requires Paseo ACP part 5/10 landed; touches src/acp/acp-session-state.ts src/acp/acp-catch-up.ts src/acp/acp-server.ts src/acp/acp-feed.ts src/paths.ts test/acp-reattach.test.ts)

**Goal.** D5: Paseo ends an idle ACP process after an hour, the team keeps running, and returning to
the agent should feel continuous.

**Approach.**
- `acp-session-state.ts`: `state/acp/<sessionId>.json` `{cwd, cursor: {offset, ts}, feed,
  pendingPrompts: [{promptId, role, preview}]}`, written atomically when the cursor advances (at most
  every 5 s), on feed changes and on prompt start/end. Files older than 30 days are pruned at
  session open.
- First confirm, against Paseo 0.18.2's source (`acp-agent.ts` `resumeSession`), the capability and
  wire method it uses to reconnect when `loadSession` is false (`sessionCapabilities.resume` →
  `unstable_resumeSession`); write the method name into plans/paseo-acp.md fact 10. Advertise that
  capability and implement the method: reload the state file (unknown id → JSON-RPC error asking
  for a new agent), re-run part 4's liveness read (the elsewhere refusal included) without ever starting a team
  (plans/paseo-acp.md: only `session/new` starts one), answer, then send one catch-up message
  (`acp-catch-up.ts`): counts of runs, merges, problem runs and new questions since the cursor
  (including rotated logs), team state changes, and for each pending prompt what happened to it (read
  by `(source, run)` with its result, still queued at position N, re-queued, dropped). Then resume
  the feed from the cursor's end of the gap.
- No history replay (Paseo keeps its own timeline).

**Acceptance criteria.**
- test/acp-reattach.test.ts: a session that saw some events, then a new server instance resuming
  it, gets one catch-up message whose counts match the events appended in between (also across a
  rotation); a pending prompt taken and ended in the gap is reported with its result, one still
  queued with its position; the feed continues from the gap's end with no duplicate cards; a team
  that went down in the gap is reported and not started; an unknown session id errors.
- plans/paseo-acp.md fact 10 names the verified method.

### Paseo ACP, part 10/10: docs/paseo.md explains setting up and using the Tumwater agent in Paseo, the README mentions it, and an opt-in `npm run smoke:paseo` drives a real session (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Setup"; requires Paseo ACP part 7/10, part 8/10 and part 9/10 landed; touches docs/paseo.md README.md docs/cli.md docs/steering.md scripts/smoke-paseo.mjs package.json test/docs-paseo.test.ts)

**Goal.** Someone with Paseo installed can set it up from the docs alone, and there is a live check
outside `npm test` that catches a Paseo or protocol regression.

**Approach.**
- docs/paseo.md: the `~/.paseo/config.json` provider entry and `paseo reload`; a Paseo workspace on the
  repo, local or worktree (a worktree's team merges into its branch; `.worktreeinclude` or
  `/init --copy` when `tumwater.json` is gitignored); what opening an agent does (start, attach, or
  the one-team-per-repository refusal);
  plain messages are director prompts and the turn ends when the director's run does; every slash
  command; the mode picker; feed levels; the one-hour idle cleanup, what the team does meanwhile, the
  catch-up message, and `agents.idleRuntimeCleanup: false` with its cost; the per-checkout state note (plans/paseo-acp.md "Risks"); the Paseo
  version tested; how to read `log/start.log`.
- README "How you work with tumwater": one sentence that Paseo can run and steer the team
  (docs/paseo.md). docs/steering.md: one line pointing at it beside the dashboard. docs/cli.md's
  `acp` row links docs/paseo.md instead of the plan.
- `scripts/smoke-paseo.mjs` + `"smoke:paseo"`: in a throwaway repo initialized on the opencode free
  tier (as smoke:opencode does), drive `tumwater acp` with the scripted client: open (the team starts
  detached), `/status`, a director prompt ("Reply with the word ready and change nothing"), wait for
  `end_turn` (10-minute cap), `/stop`, and assert the update shapes on the way. When the `paseo` CLI
  is on PATH and a `tumwater` provider is configured, also run `paseo run --provider tumwater
  "/status"` and check it answers. Not part of `npm test`; a short paragraph in README's smoke list.

**Acceptance criteria.**
- test/docs-links.test.ts and test/cli-doc.test.ts pass; docs/paseo.md names every command part 6, 7
  and 8 registered (test/docs-paseo.test.ts reads the command table and checks each name appears).
- `npm run smoke:paseo` passes on the operator's machine (hand step H3 in plans/paseo-acp.md is the
  phone walk-through).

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

### `tumwater report` and `tumwater report --since` name each start model's error-class runs as `Failed runs by model`, the model twin of `Failed runs by role`, so a mixed-provider team sees which exact selector's runs are failing instead of only which role's (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md) and the landed `tumwater logs --result` entry (src/cli.ts, src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, test/cli-logs-type.test.ts, test/help.test.ts); it reads the same `run_end.result` and `run_start.model` pairing the landed model lines already fold, adds no event field, failure-digest change, dashboard chart, CLI flag, config key or endpoint, and edits docs/cli.md's `report` row in its model-lines clause, a different clause from that row's `--failures` digest clause; touches src/report/report-usage-types.ts src/report/report-usage-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/report/report-since-render.ts test/report-usage-fold.test.ts test/report-data.test.ts test/report.test.ts docs/cli.md)

**Goal.** Both `tumwater report` and `tumwater report --since` already break runs, tokens, prompt tokens, cost, estimated spend, cut-off runs, self-check-reverted runs, compactions and checkpoint compactions down by the model each run started on, and they print `Failed runs by role`; the failure digest already prints `Failed runs by model`. The day and `--since` reports have no model twin of their own failure line, so on a team mixing providers, per-role overrides and fallbacks an operator sees which role failed but not which exact selector's runs failed. Add `Failed runs by model` beside `Runs by model` in both reports, counting the same error-class `run_end` results `Failed runs by role` counts (`OUTCOME_CLASS[result] === "error"`), each attributed to the model its `run_start` named.

**Approach.**
- src/report/report-usage-types.ts: add `failedRunsByModel: Record<string, number>` to `UsageFold` beside `failedRunsByRole`, documented as its model twin (each error-class run attributed to the model its `run_start` named; a start-less or model-less run still counts in `failedRunsByRole`; team-only; never subtracted from anything). Initialize it to `{}` in `zeroUsageFold` (src/report/report-usage-fold.ts) beside `failedRunsByRole: {}`.
- src/report/report-usage-fold.ts, `foldRunModelAttribution`'s `model !== null` branch: after the cut-off/self-check additions, add `if (OUTCOME_CLASS[ev.result as RunResult] === "error") addTo(target.failedRunsByModel, model, 1);`, reusing the same `OUTCOME_CLASS` test `foldRunOutcomes` uses so the role and model failure lines cannot drift on what counts as failed. `OUTCOME_CLASS` and `RunResult` are already imported there.
- src/report/report-types.ts: add optional `failedRunsByModel?: Record<string, number>` to `ReportDay` beside `cutOffRunsByModel` (team-only, absent when the day has none — zero means absent, so a day with no modelled failure keeps its exact shape), and required `failedRunsByModel: Record<string, number>` to `SinceReport` beside `cutOffRunsByModel` (always present, empty when none, team-only).
- src/report/report-data.ts, `applyTeamDay`: in the model block beside `setMapIfNonempty(day, "cutOffRunsByModel", …)`, add `setMapIfNonempty(day, "failedRunsByModel", fold.failedRunsByModel)`. Leave `applyRoleDay` unchanged, like every other model map: a role-scoped day carries no model attribution.
- src/report/report-since-data.ts, `sinceRoleMaps`: add `"failedRunsByModel"` to the `SinceReport` Pick union beside `"cutOffRunsByModel"`, and in the return add `failedRunsByModel: scopedByRole(acc.failedRunsByModel, bases)` beside `cutOffRunsByModel`. A model never maps to a role, so a scoped window carries an empty map, matching the other model maps.
- src/report/report-render.ts, `pushReportProviderLines`'s `data.role === undefined` block: directly after the `pushPresentRankedLine(..., "Runs by model", ...)` call and before `Tokens by model`, add `pushPresentRankedLine(lines, "Failed runs by model", rankedBy(data.series, "failedRunsByModel"))`, with a comment naming it the error-class subset of the runs line (team report only, zero means absent).
- src/report/report-since-render.ts, `pushSinceProviderModelLines`'s `data.role === undefined` block: the same call with `rankedRoleMap(data.failedRunsByModel)`, in the same position after `Runs by model`.
- docs/cli.md, the `tumwater report` row's model-lines clause: after the `Runs by model` sentence, add one sentence for `Failed runs by model` — each `run_start`-named selector's error-class `run_end` runs, counted by the same rule as `Failed runs by role`, ranked count descending then selector ascending, team report only, zero meaning absent, so a window with no modelled failure prints no line.
- Tests: test/report-usage-fold.test.ts gains a case beside the failed-run fold cases asserting `failedRunsByModel` pairs each error-class run with its own start's model, skips a model-less or start-less error-class run (which still lands in `failedRunsByRole`), and leaves the map empty for a `changed` run. test/report-data.test.ts extends the existing `collectReport and collectReportSince tally run_start per model` test: give its `end` helper a result parameter, make one modelled run end `error`, and assert the day's `failedRunsByModel`, the `--since` map, the day and `--since` render lines, a day with no modelled failure omitting the key and line, and a role-scoped day/`--since` omitting both. test/report.test.ts adds `failedRunsByModel: {}` to each existing `SinceReport` literal fixture (the render helpers' zero-window fixtures) so they still typecheck.

**Files touched.** src/report/report-usage-types.ts, src/report/report-usage-fold.ts, src/report/report-types.ts, src/report/report-data.ts, src/report/report-since-data.ts, src/report/report-render.ts, src/report/report-since-render.ts, test/report-usage-fold.test.ts, test/report-data.test.ts, test/report.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a day where run 1 starts on `acme/m1` and ends `error`, run 2 starts on `acme/m1` and ends `changed`, run 3 starts on `acme/m2` and ends `merge_conflict`, and run 4 ends `error` after a start that named no model, `tumwater report --days 1` prints `**Failed runs by model:** acme/m1 — 1 · acme/m2 — 1` directly after `**Runs by model:**` and before `**Tokens by model:**`; run 4 contributes no model entry but still appears in `**Failed runs by role:**`.
- With `acme/m2` carrying two error-class runs and `acme/m1` one, the line reads `acme/m2 — 2 · acme/m1 — 1` (count descending, then selector ascending); two selectors with equal counts rank by selector ascending.
- A day or `--since` window whose only error-class runs named no start model prints no `Failed runs by model` line, and a window with no error-class run prints none either, so every existing report whose runs all succeeded is byte-identical apart from the new line appearing only when it has an entry.
- `tumwater report --json --days N` carries `failedRunsByModel` on a day's series entry when that day had a modelled failure and omits the key on a day without one; `tumwater report --since … --json` always carries a `failedRunsByModel` map (empty when none), matching the other model maps.
- `tumwater report --role feature` and `tumwater report --since … --role feature` print no `Failed runs by model` line, and the scoped `--since --json` carries `failedRunsByModel` as an empty map.
- The failure digest's own `**Failed runs by model:**` line keeps its current text, ranking and position; the day and `--since` line uses the same `model — n` bullet-and-` · `-join shape as the other `by model` lines.
- The existing report, `--since`, `--json` and role-scoped tests pass with only the new cases and the added fixture field.

**Do not.** Change `failedRunsByRole`, the failure digest's `Failed runs by model` line, `OUTCOME_CLASS`, or how `run_start.model` is paired; add a dashboard chart, event field, CLI flag, config key or endpoint; or touch the waiting Test CPU entry's files or docs/cli.md's `--failures` digest clause.

### The dashboard Activity feed's Outcome picker keeps only `run_end` events in one history outcome class, the browser twin of the CLI's `logs --result`, so an operator watching failures in the browser can drop routine events without switching to a terminal filter (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the landed `tumwater logs --result` entry (src/cli.ts, src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, docs/cli.md, test/cli-logs-type.test.ts, test/help.test.ts) — that entry's Do not excludes the dashboard and it names none of this entry's files — and the waiting report `Failed runs by model` entry (src/report/, docs/cli.md's report row): it reuses the browser `historyClass` the History filter already applies, moves that one function to the shared view-model region so both cards call it, adds no server endpoint, payload field, CLI flag, config key, event field, report line or doctor row, and touches src/ui/gui/gui-client-model.ts src/ui/gui/gui-client-history.ts src/ui/gui/gui-client-feed.ts src/ui/gui/gui-page.ts test/gui-client-team.test.ts docs/how-it-works.md)

**Goal.** The browser's History view already narrows runs to the outcome classes Changes, No change, Refused and Problems with a segmented control over the rows it fetched, but the Activity feed cannot: its only narrowing is Notable/All, a Role picker, Search, a Window picker and one-type tally chips, so an operator watching a bad window in the browser cannot drop the routine events and follow only the `run_end` events whose result falls in one history class. Add an Outcome picker to the Activity card head that keeps only `run_end` events in the chosen class, using the same class buckets and labels the History filter applies, and drops every other event type while it is set.

**Approach.**
- src/ui/gui/gui-client-model.ts, the `// view-model:start` region: move `historyClass(result)` here verbatim from src/ui/gui/gui-client-history.ts's history-table region. Give it a doc comment naming both callers (the History filter and the Activity Outcome picker) and that it is the browser copy of src/history/history-data.ts's canonical rule. src/ui/gui/gui-client-history.ts: delete its local copy; `historyTableHtml` keeps calling it through the shared script scope. test/gui-client-history.test.ts already scopes the `view-model` region in `HISTORY_REGIONS`, so its existing `historyClass` parity test keeps finding it.
- src/ui/gui/gui-page.ts, the Activity card head: add `<label><span class='sr-only'>Outcome</span><select class="field" id="feedoutcome"></select></label>` directly after `#feedrole` and before `#feedwindow`.
- src/ui/gui/gui-client-feed.ts: add `const FEED_OUTCOMES = [["", "All outcomes"], ["changes", "Changes"], ["none", "No change"], ["refused", "Refused"], ["problems", "Problems"]];` and a `feedOutcomeOf(v)` normalizer like `feedWindowOf`, then `let feedOutcome = feedOutcomeOf(recall("feed-outcome") || "");` beside `feedType`. In `renderFeed`, after the existing `preType` rows (which already carry the carried window or the server slice, narrowed by Notable/All, role and Search), derive `const preOutcome = feedOutcome ? preType.filter((it) => it.type === "run_end" && historyClass(it.result) === feedOutcome) : preType;` and take `shown` and `tallyChips` from `preOutcome` instead of `preType`, so the chips list only the surviving `run_end` events while an outcome is set. Include `feedOutcome` beside `feedType` in the empty-state filter condition and the Clear-filter message choice.
- src/ui/gui/gui-client-feed.ts: populate `$("feedoutcome")` from `FEED_OUTCOMES` and set its value from `feedOutcome`, beside the `feedwindow` population; add a `change` listener that assigns `feedOutcomeOf(ev.target.value)`, stores `feed-outcome`, and repaints via `renderFeed(lastStatus)`. In `clearFeedFilter`, reset `feedOutcome = ""`, store an empty `feed-outcome`, and clear the select's value beside the other controls.
- test/gui-client-team.test.ts: add one `feedScope` case seeding carried `eventItems` with `run_end` rows for results `changed`, `no_change`, `refused` and `error` plus a `merged` event and a `run_start`, recalled with `{"feed-outcome": "problems"}`; assert the feed paints only the error `run_end`, and repeat for `changes`, `none` and `refused` with recalled outcomes. Assert the tally chips show only `run_end` while an outcome is set. Add a change case asserting the select's change stores `feed-outcome` and repaints, and extend the card-head test to match `id="feedoutcome"`.
- docs/how-it-works.md: in the Activity paragraph that names the Role picker, Search box and Window picker, add one clause naming the Outcome picker, its four history-class labels, that it keeps only `run_end` events in that class (dropping every other event type, like `tumwater logs --result`), and that the choice persists like the card's other filters.

**Files touched.** src/ui/gui/gui-client-model.ts, src/ui/gui/gui-client-history.ts, src/ui/gui/gui-client-feed.ts, src/ui/gui/gui-page.ts, test/gui-client-team.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given carried events `run_end` #1 result `changed`, #2 `no_change`, #3 `refused`, #4 `error`, plus a `merged` event and a `run_start`, selecting Problems paints only #4's `run_end` line; Changes only #1, No change only #2, Refused only #3; the `merged` and `run_start` rows appear under none of the four.
- While an outcome is selected, the tally chips list only `run_end` events (the class's count); with All outcomes selected they list every present event type again.
- The outcome choice is restored from `feed-outcome` on reload, and Clear filter returns the picker to All outcomes and the feed to its unfiltered rows.
- The History view's own Changes/No change/Refused/Problems filter still classifies `changed`/`queued` as changes, `no_change`/`skipped`/`user_aborted` as none, `refused` as refused and every other result as problems, and its existing parity test against `history-data.ts`'s `historyClass` still passes.
- The Activity card head ships `#feedoutcome`, and the existing Activity, History and gui-client tests pass with only the new cases and the moved function.

**Do not.** Change the CLI `logs` path, `/api/logs`, the status payload's `eventItems`, `eventFeedItem`, the server, the History filter's labels or table, the type chips' toggle behavior, or the Notable/All choice; add a server endpoint, payload field, CLI flag, config key, event field, report line, status field or doctor row; or touch the waiting entries' files.

### Every CLI JSON question row names the role that asked it (`askedBy`), the asker `/api/status` already carries as `questionRoles` and `tumwater questions --role` already filters by, so a script scoping questions to one role need not re-parse the heading (planned 2026-12-03 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the retired `tumwater logs --result` entry (src/cli/cli-log-commands.ts, src/cli/cli-help-text.ts, test/cli-logs-type.test.ts, test/help.test.ts) and the pending guide-orientation branch (src/operator/operator-guide.ts, test/operator-guide.test.ts, docs/steering.md): none names src/backlog/backlog-question-answer.ts, src/backlog/backlog-render.ts, test/cli-questions-list.test.ts or test/backlog-render.test.ts, and this entry edits docs/cli.md's `questions` and `backlog` rows; it reuses the landed `questionAsker` parser, adds no flag, config key, endpoint, doctor row or GUI change, and leaves every plan and bug row's shape alone)

**Goal.** `tumwater questions --json`, `tumwater questions --answered --json`, `tumwater questions --show <n> --json` (open and answered), and the `questions` array of `tumwater backlog --json` each print rows with `position`, `title`, `body` and, when the heading is stamped, `since`/`ageDays` — but never the asking role. `/api/status` already exposes `questionRoles` as a parallel array, and `tumwater questions --role <id>` already scopes by it through `questionAsker`, so the dashboard and the CLI filter agree; a script reading the CLI JSON must still re-parse `(asked by …)` out of the title and mis-associates the parallel array after filtering. Put the asker on the row itself.

**Approach.**
- src/backlog/backlog-question-answer.ts: import nothing new — `questionAsker` already lives here. In `questionListPayload`, add `askedBy: string | null` to the row type and set `askedBy: questionAsker(entry.title)` in the builder (always present, `null` when the heading has no clause). `openQuestionAt` inherits the row type, so `questions --show <n> --json` gets it for free. In `answeredQuestionPayload`, add `askedBy: questionAsker(e.title)` to each row the same way, and in `answeredQuestionAt` add `askedBy: questionAsker(e.title)` to its returned object so `--show <n> --answered --json` matches. Leave `answeredQuestionSummaries` (the dashboard's compact form) untouched.
- src/backlog/backlog-render.ts: `PositionedEntry` gains `askedBy?: string | null`, documented as present only on a question row. `positionBacklog`'s `questionRow` builds it with `askedBy: questionAsker(e.title)`; `planRow` does not set it, so plan and bug rows keep exactly their current keys. `grepBacklog`/`readyBacklog`/`heldBacklog` already pick whole rows, so a kept question keeps its `askedBy`.
- docs/cli.md, the `questions` row: after the `--json` sentence, state that each open and answered question row carries `askedBy` — the role id from the heading's `(asked by <role> …)` clause, or `null` when it has none — the same value `/api/status`'s `questionRoles` and `--role` use. The `backlog` row: state that each `questions` row carries `askedBy` too, while plan and bug rows do not.
- Tests: test/cli-questions-list.test.ts — extend the existing `--json` assertions so an open question headed `(asked by plan 2026-10-12)` yields `askedBy: "plan"` and one without the clause yields `askedBy: null`, and an answered question yields its asker; add a `--json --show` assertion for the asker. test/backlog-render.test.ts, the `positionBacklog` test: assert the question row's `askedBy` (`"director"` for the stamped question, `null` for the undated one) and that plan/bug rows do not carry the key; assert a `grepBacklog`-kept question keeps it.

**Files touched.** src/backlog/backlog-question-answer.ts, src/backlog/backlog-render.ts, test/cli-questions-list.test.ts, test/backlog-render.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given QUESTIONS.md `## Open` holding `### Ship X? (asked by plan 2026-10-12)` and `### No asker here`, `tumwater questions --json` prints `askedBy: "plan"` on the first row and `askedBy: null` on the second; `tumwater questions --show 1 --json` carries the same `askedBy`.
- Given an answered question whose heading names `(asked by bugfix …)`, `tumwater questions --answered --json` and `tumwater questions --show 1 --answered --json` both print `askedBy: "bugfix"`, alongside their current `answeredOn`.
- Given a QUESTIONS.md open question headed `(asked by director 2026-10-01)` and one with no clause, `tumwater backlog --json` prints `askedBy: "director"` and `askedBy: null` on those two question rows; after `--grep` keeps one, its row still carries the asker and its unfiltered `position`.
- Plan and bug rows in `tumwater backlog --json` and `plan|bug --list --json` carry exactly their current keys, with no `askedBy`.
- The prose output of `tumwater questions`, `tumwater questions --answered`, `--show`, `tumwater backlog` and its `--grep`/`--ready`/`--held` forms is unchanged, as are `/api/status`, the dashboard Questions tab and the asker-wake behavior.

**Do not.** Change `questionAsker`'s regex or wording rules, `questionFilingDate`, the `--role` filter, `/api/status`'s `questionRoles`, the prose renderers, `answeredQuestionSummaries`, or any plan/bug row shape; add a flag, config key, endpoint, doctor row, GUI surface or event field.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
