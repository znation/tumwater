# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo ACP, part 2b/10: `tumwater start --detach` launches the team in the background with its output in a log file (planned 2026-12-06 by the operator at the user's direction; split from part 2/10 2026-12-06 by the plan role; design in plans/paseo-acp.md "Opening a session"; requires Paseo ACP part 2a/10 landed; touches src/cli/cli-start.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/start-detach.test.ts)

**Needs review 2026-12-06 by feature: plan defect — deliverable already on main**: the same plan is stamped done in PLANS-DONE.md (its `### ` heading carries "— done 2026-12-06 by the feature role"), and main has the implementation: `startTeamDetached` exported from src/cli/cli-start.ts, `--detach` handling, test/start-detach.test.ts, merged through 6588d3a2 and earlier. This entry is a stale duplicate; the plan role should retire it.

**Goal.** `tumwater acp` must start a team that outlives it (plans/paseo-acp.md D4/D5), and a
terminal operator can too: today there is no detached start, and a team whose stdout is a pipe
exits on EPIPE when the reader goes. `teamLiveness` (part 2a) answers whether a team runs, where.

**Approach.**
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
- The flag spans the CLI's usual sites: FlagSpec in src/cli/cli-flag-specs.ts, `cmdStart`'s
  unknown-arg rejection, the HELP stanza and usage line in src/cli/cli-help-text.ts, a docs/cli.md
  row saying `--detach` runs the team in the background and `tumwater stop` stops it.

**Acceptance criteria.**
- test/start-detach.test.ts, on the fake backend the existing start tests use: `start --detach`
  exits 0 while the team keeps running after the launcher is gone; the team's pid is not in the
  launcher's process group; events keep arriving in `events.jsonl` and `log/start.log` grows;
  `tumwater stop` stops it and removes the lease and `orchestrator.json`; a second `start --detach` while it runs
  refuses; `start --detach --once` refuses; `start --detach` with the team up refuses with the
  liveness wording; `--json` prints the object.
- In a linked worktree of the test repository: `start --detach` there runs a team whose state is
  under that worktree's `.tumwater/` and whose lease names that worktree and its branch, and
  `start` in the main checkout meanwhile refuses with the elsewhere sentence.
- `test/start-detach.test.ts` or the help test pins that the `start` stanza's usage line lists
  `[--detach]` and docs/cli.md has its row.
- **Do not** change `tumwater status`, the dashboard, or doctor's readings of team liveness here.

### Paseo ACP, part 4/10: opening a Tumwater session in Paseo attaches to the checkout's team, starts one, or refuses when the repository's team runs in another checkout, and the session shows the team's activity between prompts at a `feed` level the user picks (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Opening a session" and "The activity feed"; requires Paseo ACP part 1/10 and part 2b/10 landed; touches src/acp/acp-server.ts src/acp/acp-session-open.ts src/acp/acp-feed.ts src/acp/acp-updates.ts test/acp-session-open.test.ts test/acp-feed.test.ts)

**Needs review 2026-12-06 by feature: too large for one run** — four source modules (session-open, feed with three levels plus burst cap, updates builders, server wiring), two new test suites, and reads across the design doc, team-liveness, pause marker, events tailing, spend and roles-questions surfaces exceed one feature run; the plan role may want to split acp-feed.ts (the activity feed) from acp-session-open.ts (the open/attach flow).

**Needs review 2026-12-06 by feature: too large for one run** — three new modules (session-open
attach/start/refuse + modes + first message; the live events feed with per-level mapping, keyed run
cards, burst cap and liveness/pause watching; the update builders), server wiring, and two
integration test files; candidates for splitting: the session-open half vs the feed half.

**Goal.** One Paseo agent is the whole team (D2): opening it starts the team when none runs in the
repository (D4), attaches when this checkout's runs (D6), refuses when another checkout's runs
(D9), and from then on the team's merges, failures and state changes show
up in the Paseo timeline as they happen, whether or not a prompt is in flight.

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

### Pattern-kill guard beyond pi, part 1/2: the pattern-kill rule moves to a shared module and every claude run carries it as a PreToolUse hook on Bash (planned 2026-12-06 by the plan role; independent of the waiting Paseo ACP series — it touches the agent backends, the pi kill-guard extension and docs only; touches src/agent/kill-guard.ts src/pi-extension/kill-guard.ts src/agent/claude/claude-kill-guard.ts src/agent/claude/claude-kill-guard-hook.ts src/agent/claude/claude-args.ts docs/invariants.md docs/backends.md test/kill-guard.test.ts test/claude-kill-guard.test.ts)

**Goal.** The no-pattern-kill rule (KILL_BY_PID_RULE, src/prompt/prompt.ts) has a tool-layer net on
pi only (INV-KG1): a claude run can still answer a timed-out check with `pkill -f test-runner` and
take down the team's own in-flight checks — the exact incident the kill guard was built for
(src/pi-extension/kill-guard.ts's header records the 2026-10-28 `ps aux | grep test-runner | xargs
kill` case). The write guard already reaches every backend from one shared rule
(src/agent/write-guard.ts); the kill guard gets the same shape, starting with claude.

**Approach.** Move `patternKillRefusal` and `PATTERN_KILL_REFUSAL` from
src/pi-extension/kill-guard.ts into a new src/agent/kill-guard.ts (the rule alone, no pi types);
src/pi-extension/kill-guard.ts keeps `guardKillToolCall` and the default export and imports the
rule, so pi's behavior and test/kill-guard.test.ts are unchanged (the pi-extension write guard
already imports its rule from src/agent/write-guard.ts — the same staging precedent). For claude: a
new src/agent/claude/claude-kill-guard.ts computes the refusal from a PreToolUse payload
(`tool_name` "Bash", `tool_input.command` through `patternKillRefusal`), and a new
claude-kill-guard-hook.ts entry point runs it through the existing `runGuardHook`
(src/agent/write-guard.ts) — no worktree argument, the rule reads only the command.
claude-args.ts's single `--settings` value becomes one JSON object whose `hooks.PreToolUse` array
holds two groups: the existing "Edit|Write" write-guard group unchanged, and a new "Bash" group
running the compiled claude-kill-guard-hook.js with this process's node (`nodeFallbackExec`,
HOOK_TIMEOUT_SECONDS), built beside the write guard's group in claude-write-guard.ts. Claude allows
the Bash tool (claude-args.ts's `--tools`), and hooks run under bypassPermissions too (the write
guard's verified finding), so the deny decision reaches the model as the tool's error.

**Files touched.** src/agent/kill-guard.ts (new), src/pi-extension/kill-guard.ts, src/agent/claude/claude-kill-guard.ts (new), src/agent/claude/claude-kill-guard-hook.ts (new), src/agent/claude/claude-write-guard.ts, src/agent/claude/claude-args.ts, docs/invariants.md, docs/backends.md, test/kill-guard.test.ts, test/claude-kill-guard.test.ts (new).

**Acceptance criteria.**
- A claude run's `--settings` value parses as one object whose `hooks.PreToolUse` array holds the
  unchanged "Edit|Write" group and a "Bash" group whose command runs the compiled
  claude-kill-guard-hook.js — pinned by a test reading claude-args's output.
- A PreToolUse payload for Bash whose command is `pkill -f "dist/test/test-runner.js"` is denied
  with exactly PATTERN_KILL_REFUSAL as the `permissionDecisionReason`; `kill $! 123`, a bare
  `ps aux` read, and any non-Bash tool print nothing, and a payload too broken to read fails open
  (no denial), as the write guard's hook does today.
- `patternKillRefusal` and `PATTERN_KILL_REFUSAL` are defined in src/agent/kill-guard.ts and
  imported by src/pi-extension/kill-guard.ts; test/kill-guard.test.ts passes with no behavior
  change to the pi extension.
- docs/invariants.md: INV-KG1's Binds names src/agent/kill-guard.ts and the pi adapter, and a new
  section pins the claude Bash hook citing its tests; test/invariants-doc.test.ts passes.
  docs/backends.md's claude section names the kill guard beside the write guard.

### Pattern-kill guard beyond pi, part 2/2: every codex run carries the guard as a trusted PreToolUse hook on Bash, with one trust lookup per hook definition (planned 2026-12-06 by the plan role; requires Pattern-kill guard beyond pi part 1/2 landed; touches src/agent/codex/codex-kill-guard.ts src/agent/codex/codex-kill-guard-hook.ts src/agent/codex/codex-write-guard.ts src/agent/codex/codex-hook-trust.ts src/agent/codex/codex-backend.ts docs/invariants.md docs/backends.md test/codex-kill-guard.test.ts test/codex-write-guard.test.ts)

**Goal.** Codex reports shell calls as `Bash` (plans/codex-write-guard.md finding 6) and runs a
session-flag hook only when it is trusted by a hash codex itself reports; today its only hooked
tool is `apply_patch`, so a codex run can pattern-kill unguarded. This part gives the codex
backend the same Bash kill guard the claude half carries, through the trust machinery that
already exists.

**Approach.** A new src/agent/codex/codex-kill-guard.ts defines the second PreToolUse definition
(matcher `^Bash$`, command running the compiled codex-kill-guard-hook.js, whose payload reads
`tool_name` "Bash" and `tool_input.command` through `patternKillRefusal`, printed through
`runGuardHook`). The session-flag layer must carry ONE `hooks.PreToolUse` value whose inline array
holds both the `apply_patch` and the `Bash` groups — codex is last-wins on the same key (the
reserved-prefix comment in codex-args.ts), so the two groups cannot ride two `-c` values:
`codexHookArg` in codex-write-guard.ts gains a definitions list (defaulting to today's single
definition), and `codexHookTrustArg` gains a trusts list emitting one
`hooks.state={key={trusted_hash=…},…}` table. codex-hook-trust.ts's `hooks/list` lookup already
matches on the definition's exact `command`, so it resolves per definition; codex-backend.ts's
prepare resolves a trust for each definition (the existing per-(home, definition) cache carries
both entries) and the invocation passes the hook and trust values together or neither, never
`--dangerously-bypass-hook-trust` — INV-CW6's discipline extended to both definitions. A failed
lookup leaves the run unguarded with the existing warning. OpenCode is deliberately not in this
series: its permission `evaluate` hook is verified only for file-write actions, and whether it
fires for shell commands needs a live check the offline suite cannot pin — a later plan can add it.

**Files touched.** src/agent/codex/codex-kill-guard.ts (new), src/agent/codex/codex-kill-guard-hook.ts (new), src/agent/codex/codex-write-guard.ts, src/agent/codex/codex-hook-trust.ts, src/agent/codex/codex-backend.ts, docs/invariants.md, docs/backends.md, test/codex-kill-guard.test.ts (new), test/codex-write-guard.test.ts.

**Acceptance criteria.**
- A codex run's argv carries one `-c` `hooks.PreToolUse` value whose inline array holds both the
  `apply_patch` and `Bash` matcher groups, and one `-c` `hooks.state` value trusting both
  definitions — pinned by tests beside codex-write-guard.test.ts's.
- A PreToolUse payload for Bash whose command is `pkill -f npm` is denied with exactly
  PATTERN_KILL_REFUSAL; an `apply_patch` payload and any non-Bash payload print nothing from the
  kill hook, and a payload too broken to read fails open.
- The trust lookup resolves both hooks from a `hooks/list` reply whose commands match the two
  definitions, caches per codex version and definition as today, and a timeout, a miss, or a
  flooded reply leaves no child behind and neither `-c` value in the argv.
- docs/invariants.md gains a section pinning the codex half citing its tests and stating the
  together-or-neither rule covers both definitions; test/invariants-doc.test.ts passes.
  docs/backends.md's codex section names the guard.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
