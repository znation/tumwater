# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo ACP, part 4a/10: opening a Tumwater session in Paseo attaches to the checkout's team, starts one, or refuses when the repository's team runs in another checkout, and the opened session announces its modes, title, and the team's today (planned 2026-12-06 by the operator at the user's direction; split from part 4/10 2026-12-06 by the plan role; design in plans/paseo-acp.md "Opening a session"; requires Paseo ACP part 1/10 and part 2b/10 landed; touches src/acp/acp-server.ts src/acp/acp-session-open.ts src/acp/acp-updates.ts test/acp-session-open.test.ts)

**Goal.** One Paseo agent is the whole team (D2): opening it starts the team when none runs in the
repository (D4), attaches when this checkout's runs (D6), refuses when another checkout's runs
(D9), and the opened session announces itself — the mode picker part 6 will drive, a title, and one
message describing the team as it stands.

**Approach.**
- `acp-session-open.ts`: for an initialized checkout (an uninitialized one opens as part 1 left it,
  with no team and no modes), `teamLiveness` → `"down"` calls part 2b's `startTeamDetached` and
  waits for `"running"` (60 s); `"running"`/`"restarting"` attach; `"elsewhere"` answers a JSON-RPC
  error with plans/paseo-acp.md's sentence naming that checkout and its branch (D9). A failed
  launch still opens the session; its first message carries the start log's last lines and the
  `/start` hint (part 6 adds `/start`; until then "run `tumwater start --detach`"). The response
  adds `modes` `{currentModeId, availableModes: running, paused, stopped}` read from liveness and
  the team pause marker (D12; `session/set_mode` arrives in part 6 and answers "not yet supported"
  until then) and
  `configOptions` with one `select` option `feed` (`quiet`, `merges` default, `all`), so part 4b's
  level switching has something to switch. After the
  response: `session_info_update` with title `Tumwater · <project name>` (plus ` · <branch>` off the
  repository's default branch), then one agent message — started or attached (with the supervisor
  pid and the branch the team merges into), today's spend against the cap, roles running, open
  questions, "send a message to prompt the director (coming soon); /help lists commands".
- `acp-updates.ts`: the small builders for `session/update` payloads (agent message, tool call,
  tool call update, mode, config, session info) so this part and the later ones share one
  vocabulary; part 4b builds on it.
- If a helper under src/ui/ is the natural reuse, add src/acp/ to the command layer in DEVELOPMENT.md's
  layout rule and test/layering.test.ts in this part; otherwise read src/events/ and src/status/.

**Acceptance criteria.**
- test/acp-session-open.test.ts (in-process server, fixture records, the launcher injected): down →
  the launcher is called once and the session opens with "started"; running and restarting → no
  launch, "attached"; elsewhere → a JSON-RPC error naming the other checkout and its branch, and no
  launch; a failing launcher → the session still opens with the log tail; an uninitialized
  checkout → no launch and no modes; the modes' current id follows liveness and the pause marker; the title update and the one message are sent after the
  response.
- **Do not** queue prompts, run commands other than `/help`, tail the events feed (part 4b does
  that), or add reattach here.

### Paseo ACP, part 4b/10: an open session shows the team's activity between prompts at a `feed` level the user picks, from team state changes to per-run cards (planned 2026-12-06 by the operator at the user's direction; split from part 4/10 2026-12-06 by the plan role; design in plans/paseo-acp.md "The activity feed"; requires Paseo ACP part 4a/10 landed; touches src/acp/acp-server.ts src/acp/acp-feed.ts test/acp-feed.test.ts)

**Goal.** From the moment the session opens, the team's merges, failures and state changes show up
in the Paseo timeline as they happen, whether or not a prompt is in flight, at a level the user
picks.

**Approach.**
- `acp-feed.ts`: tails `events.jsonl` from its end at open (`readEventsTailWithEnd` +
  `followFile`, which handles rotation) and maps events to updates by level per plans/paseo-acp.md
  "The activity feed": team state (`team_paused`/`resumed`, `role_paused`/`resumed`,
  `orchestrator_start`/`stop` with `cause: restart` as "restarted onto a new build",
  `supervisor_exit`), budget cap hit, new open questions; at `merges`, `merged` and problem
  `run_end`s and director runs as compact cards; at `all`, every run as one card keyed
  `run:<source>#<run>@<run_start ts>` that goes `in_progress` → `completed`/`failed`. A burst cap
  (20 cards per 10 s, then one "N more events — /status" message). A liveness or pause-marker change,
  whoever made it, sends `current_mode_update` through part 4a's builders. The feed attaches to
  the server at session open and switches through part 4a's `configOptions` and mode vocabulary.
- `session/set_config_option` for `feed` switches level and answers the updated options.

**Acceptance criteria.**
- test/acp-feed.test.ts (in-process server, events appended to a fixture `events.jsonl`): each
  level shows exactly the events listed; a run's card updates in place; rotation mid-tail loses
  nothing; the burst cap folds the excess into one message; a pause marker written by another
  process sends `current_mode_update`; `session/set_config_option` changes the level live.
- **Do not** replay history — the tail starts at the end of `events.jsonl` at open — and do not
  queue prompts or run commands here.

### Paseo ACP, part 5/10: a message typed in Paseo becomes a director prompt whose turn stays open while it is queued and while the director's run that reads it works, streams that run, and ends with its result (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "The prompt turn"; requires Paseo ACP part 3/10 and part 4b/10 landed; touches src/acp/acp-turn.ts src/acp/acp-run-stream.ts src/acp/acp-server.ts src/acp/acp-feed.ts test/acp-turn.test.ts test/acp-run-stream.test.ts)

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
- The feed (part 4b) skips the director run card and prompt events this session's own turn is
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

### Paseo ACP, part 6/10: team controls from Paseo — the mode picker runs, pauses and stops the team, and `/init`, `/status`, `/start`, `/stop`, `/pause`, `/resume`, `/wake` and `/abort` work as slash commands (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Commands"; requires Paseo ACP part 4b/10 landed; touches src/acp/acp-commands.ts src/acp/acp-server.ts src/operator/operator-intent.ts src/cli/cli-operator-commands.ts test/acp-commands.test.ts)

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
  "the team is stopped; pick running to start it" while down. Part 4b's watch sends the
  `current_mode_update`.
- `/init <brief>`, `/init --adopt` and `/init --copy`, offered only in an uninitialized session
  (D10): `initProject` (it throws, never exits; its message is the reply on failure) with the brief
  or `adopt`; `--copy` copies the main checkout's `tumwater.json` (the first `git worktree list
  --porcelain` entry) into this linked worktree, offered only when that file exists. On success the
  session becomes initialized, starts the team as part 4a does (the elsewhere refusal becomes the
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
- New open questions already appear in the feed (part 4b); its card says "/answer <n> <decision>".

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
  for a new agent), re-run part 4a's liveness read (the elsewhere refusal included) without ever starting a team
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

### The `tumwater status` header reads the repository's team lease, so it says where the team is when this checkout shows nothing — running in another checkout, or restarting onto a new build — instead of the dim `not running — start with `tumwater start`` line that `tumwater start` then refuses (planned 2026-12-06 by the plan role; independent of the waiting Paseo ACP parts (src/acp/) and of Pattern-kill guard part 2/2 (src/agent/codex/): it names none of their files, and the finished part 2a/10 entry explicitly left `tumwater status` unchanged, which is this entry's work; touches src/status/status-data.ts src/status/status-types.ts src/ui/status-render.ts test/status-header.test.ts docs/cli.md)

**Goal.** `teamLiveness` (src/team/team-liveness.ts) already distinguishes `running`,
`restarting`, `elsewhere` and `down`, but only `tumwater start` and the supervisor read it.
`snapshot()` (src/status/status-data.ts) computes `running` from this checkout's live
orchestrator info alone, so from any checkout whose local team is down but whose repository's
team runs in another checkout, `headerRunningSpans` (src/ui/status-render.ts) prints the dim
`not running — start with `tumwater start`` line — advice that `tumwater start` immediately
refuses with the elsewhere sentence. The same gap covers the `restarting` state (a live lease
names this checkout between self-redeploy generations, orchestrator.json gone).

**Approach.** Compute one `teamLiveness(root)` reading per snapshot poll (it reads two small
files, beside the orchestrator-info read the snapshot already makes) and carry a small
liveness fragment on `StatusSnapshot` (src/status/status-types.ts) beside today's
`running`/`pid` fields, present when the local orchestrator read is not running. Extend
`headerRunningSpans` for the three non-running readings: `elsewhere` prints
`elsewhereRefusal`'s sentence, `restarting` prints `restartingRefusal`'s — both existing
single-home sentences, so the status line cannot drift from the refusals it predicts — and
`down` keeps today's line byte-identical. The dashboard, doctor and `tumwater start`'s own
readings stay unchanged; the snapshot field is additive and rides `tumwater status --json`
as one new key beside the existing running/pid keys.

**Acceptance criteria.**

- From a fixture checkout holding a live team lease that names another checkout, with no live
  local orchestrator: `tumwater status` prints `this repository's team is already running in
  <root> on <branch> (pid <n>) — stop it there first` where the dim line printed, and
  `tumwater start` in the same checkout still refuses with that same sentence.
- From a fixture checkout holding a live lease that names this checkout with no live local
  orchestrator: the header prints the restarting sentence `a team is restarting onto a new
  build (supervisor pid <n>) — wait for the respawn, or stop the team before starting
  another`.
- With no live lease and no live local orchestrator, the header is unchanged:
  `not running — start with `tumwater start``; with a live local orchestrator it is unchanged:
  `running (pid …)` with the build badge.
- test/status-header.test.ts pins the three non-running readings from fixture lease records the
  way test/team-liveness.test.ts builds them, and the running/down readings keep their existing
  assertions green.

### `tumwater logs --start-log` reads the detached team's start log — the raw stdout/stderr a backgrounded `tumwater start` appends to `.tumwater/log/start.log` — verbatim, follows it, and filters it with `--grep`, and the detach confirmation points at the follow command (planned 2026-12-06 by the plan role; independent of the waiting Paseo ACP parts (src/acp/) — part 4a's opening message reads the log's tail inside the ACP session, not through any CLI view — and of the two team-lease status entries (src/status/, src/ui/status-render.ts, src/ui/team-alert-tail.ts, src/ui/team-alerts.ts, src/ui/status-payload.ts): none names src/cli/cli-log-commands.ts, the `logs` flag specs, the `logs` help stanza, or the detach confirmation; touches src/cli/cli-log-commands.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts src/cli/cli-start.ts docs/cli.md test/cli-logs-start-log.test.ts test/start-detach.test.ts)

**Goal.** `tumwater start --detach` appends the team's raw output to `.tumwater/log/start.log`
(one dated header line per launch, rotated to `start.log.1` past 16 MiB), and a failed launch
prints the last 20 lines — but once the team starts, nothing in tumwater reads that log again:
the only `startLogPath` caller is `cli-start.ts` itself (the launcher and its failure tail), and
`tumwater logs` reads only the event log. An operator whose detached team misbehaves after boot
has no command to see what the process is printing; they must find the file and tail it by hand.

**Approach.** Add a `--start-log` view mode to `cmdLogs` (src/cli/cli-log-commands.ts), shaped on
the `--transcript` rival-view precedent in the same module: read `startLogPath(root)` and print
its lines verbatim — no event formatting, no feed shaping (INV-A3 in docs/invariants.md pins the
event feed's grep, `eventMatchesGrep`, which this view does not use; the doc changes nothing).
It composes with `-f/--follow` through `followUntilParentGone` (src/follow.ts, which already
tolerates a missing file) and with `--grep <text>` as a case-insensitive line filter. Every other
logs flag fails beside it through the module's existing `failRivalShapes` pattern, naming both
flags and saying the view is the detached team's raw start log, not the event log; `--transcript`
beside `--start-log` is refused the same way. `reportDetachedStart` (src/cli/cli-start.ts) gains
one trailing clause on its started line naming the follow command; the `--json` acknowledgement
object keeps its exact keys. The flag joins the `logs` stanza's flag specs (src/cli/cli-flag-specs.ts,
beside `LOGS_TRANSCRIPT_FLAG`) so the dispatcher's vocabulary gate accepts it, and a stanza line
joins the `logs` entry in src/cli/cli-help-text.ts (completion derives from stanza prose). The
start log rotates to `start.log.1` past 16 MiB; the view reads only the current log — the archive
is out of scope. docs/cli.md's `logs` row gains the mode.

**Acceptance criteria.**

- From a fixture checkout whose `.tumwater/log/start.log` holds known lines, `tumwater logs
  --start-log` prints those lines verbatim — file content, no header, no event shaping.
- `tumwater logs --start-log --grep deploy` keeps only the lines containing `deploy`,
  case-insensitively, in file order.
- `tumwater logs --start-log -f` prints lines appended after it starts and ends on Ctrl+C or its
  parent's exit, through the existing `FollowSeams` the other follow views test with.
- With no start log the command prints `no start log — the team has not been started with
  --detach in this checkout` and exits 0; with `-f` it begins anyway and prints lines once the
  file appears.
- `tumwater logs --start-log --role feature` exits 1 with a message naming both flags; the same
  refusal covers `--result`, `--type`, `-n`, `--since`, `--until`, `--count`, `--notable`,
  `--json`, `--prompt`, and `--transcript <id>` beside `--start-log`.
- The `tumwater start --detach` started confirmation reads `team started in the background (pid
  <n>); output in .tumwater/log/start.log — follow it with `tumwater logs --start-log -f``; the
  `--json` acknowledgement object is unchanged.
- test/cli-logs-start-log.test.ts pins the verbatim print, the grep filter, the follow stream, the
  missing-log line, and one rival refusal; test/start-detach.test.ts gains the confirmation line;
  `tumwater help` lists the new stanza line and bash/zsh/fish completion offers `--start-log`
  under `logs` (test/completion.test.ts).

### The dashboard's `stopped` alert banner reads the repository's team lease, so when this checkout shows nothing it says where the team is — running in another checkout, or restarting onto a new build — using the same refusal sentence, instead of the `tumwater is not running — start it with `tumwater start`` advice (with its `Copy the command` button) that `tumwater start` then refuses (planned 2026-12-06 by the plan role; independent of the waiting Paseo ACP parts (src/acp/) and of the in-flight `tumwater status` header entry, which touches src/status/ and src/ui/status-render.ts and prints the header line — this entry names none of those files, prints the alert banner instead, and that entry's approach explicitly leaves the dashboard's readings unchanged; reads the existing teamLiveness, not any new snapshot field; touches src/ui/team-alert-tail.ts src/ui/team-alerts.ts src/ui/status-payload.ts test/team-alert-tail.test.ts test/team-alerts.test.ts)

**Goal.** `pushStoppedAlert` (src/ui/team-alert-tail.ts) fires whenever `snap.running` is false
and prints `tumwater is not running — start it with `tumwater start`` plus a `Copy the command`
action — from the checkout whose local team is down even when the repository's team runs in
another checkout or is restarting onto a new build. `teamLiveness` (src/team/team-liveness.ts)
already distinguishes `running`, `restarting`, `elsewhere` and `down` and owns the two refusal
sentences, but only `tumwater start` and the supervisor read it; the alert banner — the
dashboard's banners and the `tumwater status` attention lines, both from `alerts` in
statusPayload — still carries the advice `tumwater start` immediately refuses with the elsewhere
sentence. This is the banner's twin of the in-flight status-header entry's header line: the two
entries touch disjoint files and print disjoint surfaces.

**Approach.** Read one `teamLiveness(root)` per status payload beside the snapshot read
statusPayload already makes (it reads two small files), and pass the reading as a new input to
`teamAlerts` (src/ui/team-alerts.ts) into `buildTailAlerts`, widening `TailAlertsInput`
(src/ui/team-alert-tail.ts). Branch `pushStoppedAlert` on it: `elsewhere` raises one gray alert
keyed on the lease state whose title is `elsewhereRefusal`'s sentence — the same single home the
start refusal prints, so the banner cannot drift from what `tumwater start` says — with a detail
naming that the team runs in another checkout and no `actions` (the copy button has nothing to
copy here); `restarting` does the same with `restartingRefusal`'s sentence; `down` or a `running`
reading keeps today's stopped banner byte-identical. The GUI renders `TeamAlert` generically and
stays unchanged, and docs/invariants.md pins no tail-alert guarantee (grep finds no
`team-alert-tail`/`buildTailAlerts`/stopped-banner section), so no invariants edit.

**Acceptance criteria.**

- From a fixture checkout holding a live team lease that names another checkout, with no live
  local orchestrator: the status payload's `alerts` include one gray alert whose title is
  `elsewhereRefusal`'s sentence — the sentence `tumwater start` in that checkout refuses with —
  and include no stopped banner and no `Copy the command` action.
- From a fixture holding a live lease that names this checkout with no live local orchestrator:
  the raised alert's title is `restartingRefusal`'s sentence, and no stopped banner.
- With no live lease and no local orchestrator the alert list is unchanged: the one gray `stopped`
  banner `tumwater is not running — start it with `tumwater start`` with its copy action; with a
  live local orchestrator no stopped banner raises, as today.
- test/team-alert-tail.test.ts pins the two lease readings from fixture lease records the way
  test/team-liveness.test.ts builds them, beside its existing stopped/orphan tests, and
  test/team-alerts.test.ts's "a healthy team raises nothing; a stopped one says how to start it"
  stays green unchanged.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
