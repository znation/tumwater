# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo ACP, part 5a/10: a message typed in Paseo becomes a director prompt whose turn stays open while it is queued and while the director's run that reads it works, and ends with that run's result (planned 2026-12-06 by the operator at the user's direction; split from part 5/10 2026-12-07 by the plan role; design in plans/paseo-acp.md "The prompt turn"; requires Paseo ACP part 3/10 and part 4b/10 landed; touches src/acp/acp-turn.ts src/acp/acp-server.ts src/acp/acp-feed.ts test/acp-turn.test.ts test/acp-server.test.ts)

**Goal.** D3 and D11: chatting with the Tumwater agent prompts the director, and Paseo's "agent
finished" notification fires when the director has acted on it. This part follows the prompt
through its lifecycle events; part 5b/10 streams the run's own output inside the open turn.

**Approach.**
- New `src/acp/acp-turn.ts`: plain text (no leading `/`) → `submitRolePromptAndWake(root,
  "director", text, undefined, undefined, idOut)` (src/operator/operator-intent.ts), keeping the
  prompt id it reports. A length-cap or other submit refusal answers an agent message with the
  core's wording and `end_turn`, queuing nothing. Then follow `eventsLogPath(root)` from its end at
  submit, with `followFile` and `parseEventLine` as `startActivityFeed` does, per the table in
  plans/paseo-acp.md "The prompt turn": a `tool_call` card "Queued for the director · position N"
  (`pending`); `prompt_taken` with this `promptId` → card `in_progress` naming `(source, run)`;
  `run_end` for that `(source, run)` → card `completed` (`failed` for a problem result), one final
  agent message (result, summary, cost; for `queued`, the commit sha and "the merge shows in the
  feed"), `end_turn`; `prompt_requeued` for this id → card back to `pending` with the reason, keep
  waiting; `prompt_discarded` or a `prompt_cancelled` from elsewhere for this id → message naming
  it, `end_turn`. With the team `down` (`teamLiveness`), queue it, say "the team is stopped; pick
  running or /start to start it", `end_turn`.
- Expose the turn's hooks for part 5b: a `taken(source, run, takenAtMs)` and `ended()` callback
  point the turn calls, defaulting to no-ops, so 5b plugs streaming in without reshaping the turn.
- `session/cancel` (`cancelSession` in src/acp/acp-server.ts): before `prompt_taken`, withdraw the
  queue file with `cancelQueuedFile` (src/inbox/inbox-cancel.ts), card `failed` "withdrawn", answer
  `cancelled`; after, message "the run continues; /abort director stops it", answer `cancelled`,
  writing no abort request. Both answer at once (Paseo kills an agent that answers a cancel late).
- src/acp/acp-server.ts: the `session/prompt` case keeps `/help` and replaces the
  `NOT_SUPPORTED_TEXT` reply for plain text with the turn (other `/` commands keep the refusal
  until part 6/10); the part-1 `Turn` record gives way to the run-following turn; an uninitialized
  session keeps its existing reply. HELP_TEXT drops "Plain-text prompts … arrive in later releases".
- src/acp/acp-feed.ts: `startActivityFeed` gains a skip hook (e.g. `isOwnTurn(ev)`) so the feed
  does not repeat the director run card or prompt events this session's own open turn is showing.

**Acceptance criteria.**
- test/acp-turn.test.ts, with events appended to a temp checkout's events log: queued → taken →
  `run_end` emits the pending, in_progress and completed card states and the final message, and
  answers `end_turn` exactly once; a `prompt_requeued` keeps the turn open and the next take
  resumes it; discard, cancel-from-elsewhere and team-down each end it with their message; cancel
  before take removes the queue file and answers `cancelled`; cancel after take answers `cancelled`
  and writes no abort request; an over-cap prompt queues nothing and answers `end_turn`; another
  prompt id taken by the same director run is not mistaken for this one.
- While a session's turn is open on a director run, that session's feed at level `merges` sends no
  card for that run; another session's feed still does (test in acp-turn or acp-server tests).
- Plain text in an initialized session no longer answers "Not yet supported"; `/help` still answers
  with the help text.

### Paseo ACP, part 5b/10: the director run that reads a Paseo prompt streams into the open turn — its text, thinking, tool calls, and one collapsed review-gate card (planned 2026-12-06 by the operator at the user's direction; split from part 5/10 2026-12-07 by the plan role; design in plans/paseo-acp.md "The prompt turn"; requires Paseo ACP part 5a/10 landed; touches src/acp/acp-run-stream.ts src/acp/acp-turn.ts test/acp-run-stream.test.ts test/acp-turn.test.ts)

**Goal.** D3: while the director works on the user's prompt, Paseo shows what it is doing, as a
local coding agent would, between part 5a/10's `in_progress` card and its final message.

**Approach.**
- New `src/acp/acp-run-stream.ts`: started from part 5a's `taken(source, run, takenAtMs)` hook,
  follows `log/<source>.pi.jsonl` (`followFile`, src/files/tail.ts) from the take and translates the
  run's author segment — pi's vocabulary, which every backend's translator emits: assistant text →
  `agent_message_chunk`; thinking → `agent_thought_chunk`; each tool call → `tool_call` with kind
  `execute` for bash, `read`, `edit` for edit/write, `search` for grep/find/ls, else `other`, then
  `tool_call_update` with status and output from `tool_execution_end`. A `tumwater_run {kind:
  "gate"}` segment becomes one collapsed "Review gate" card with its verdict. Builders come from
  src/acp/acp-updates.ts.
- src/acp/acp-turn.ts: the `ended()` hook (the matching `run_end`) and a cancel after take stop the
  stream, so nothing after either reaches the session.

**Acceptance criteria.**
- test/acp-run-stream.test.ts: pi-vocabulary fixture lines (assistant text, thinking, a bash call,
  an edit call, a grep call, an unknown tool) map to the update kinds and tool kinds above, each
  tool card closing with its status; a gate segment folds to exactly one "Review gate" card carrying
  its verdict; lines written after the run's `run_end` are not sent.
- test/acp-turn.test.ts: a turn taken by a run whose pi log gets lines streams them between the
  `in_progress` card and the final message; after a cancel past the take, further pi lines send
  nothing.
- Hand step H2 in plans/paseo-acp.md is the operator's live check, once this part lands.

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

### Paseo ACP, part 8/10: `/prompt <role> <text>` sends a role prompt whose turn follows that role's run, and images attached in Paseo reach the prompted role (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "The prompt turn"; requires Paseo ACP part 5b/10 and part 6/10 landed; touches src/acp/acp-turn.ts src/acp/acp-commands.ts src/acp/acp-images.ts src/acp/acp-server.ts test/acp-role-prompt.test.ts test/acp-images.test.ts)

**Goal.** D7 "role prompts and images".

**Approach.**
- `/prompt <role> <text>` runs part 5a's turn (with part 5b's streaming) against that role's queue: `submitRolePromptAndWake`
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

### Paseo ACP, part 9/10: after Paseo closes an idle Tumwater agent, the next prompt reconnects to the same session and opens with one catch-up message covering what the team did meanwhile and what became of pending prompts (planned 2026-12-06 by the operator at the user's direction; design in plans/paseo-acp.md "Reattach after idle cleanup"; requires Paseo ACP part 5a/10 landed; touches src/acp/acp-session-state.ts src/acp/acp-catch-up.ts src/acp/acp-server.ts src/acp/acp-feed.ts src/paths.ts test/acp-reattach.test.ts)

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

### The claude, opencode and codex translators emit canonical `message_start`/`message_update` lines at their wire's request boundaries, so the unanswered-model-request signal — the stall warning, the model-check mid-run wait and the dashboard's live wait flag — works on every backend, not only pi (planned 2026-12-07 by the plan role; independent of the waiting ACP parts 5/10 and 6/10 and of the provider-hold report entry — it names none of their src/acp/, src/gui/gui-backlog-commands.ts or src/report/ files and shares no touched file with either; touches src/agent/claude/claude-stream.ts src/agent/codex/codex-stream.ts src/agent/opencode/opencode-stream.ts src/pi/pi-watchdogs.ts plans/model-check.md docs/config.md test/claude-stream.test.ts test/opencode-stream.test.ts test/codex-stream.test.ts test/pi-parser.test.ts)

**Goal.** The `PendingReply` fold (`foldPendingReply`, src/pi/pi-event-line.ts) only ever sees a
`message_start` from pi itself: the claude, opencode and codex translators emit canonical
`message_end` lines but no `message_start` or `message_update`, so `PiStreamParser.pendingReply`
stays undefined on those backends. Three consumers therefore go silent there — the watchdog's
`model request unanswered` warning (src/pi/pi-watchdogs.ts's `pendingReply` dep and
`onUnansweredReply`), the model-check mid-run wait (plans/model-check.md's "The mid-run wait is
pi-only" bullet), and the dashboards' live unanswered flag (src/ui/progress-data.ts) — while the
run-end pair (`endedBeforeAnyReply` via `producedAssistantContent`) already works everywhere. The
fix is translator-side only: the parser folds the translators' canonical lines for every backend
(src/agent/agent-spawn.ts builds one `PiStreamParser` per run), so each translator emitting the
two canonical lines at the moments its backend's wire shows a request going out and the model
starting to answer lights all three consumers up, with no watchdog, gate or runner change.

**Approach.** The shared contract stays as is: `message_start` (assistant role) opens a window,
a content-bearing `message_update` — a non-blank `assistantMessageEvent.delta`, what
`messageUpdateHasContent` reads — or a non-failed assistant `message_end` closes it. A window
left open when the run settles is already cleared by the settle path (`onUnansweredReply` false),
so nothing needs a dangling-window guard. Per backend, the boundary that opens the window is the
point the backend hands its previous results back and sends the next request, so tool-execution
time never counts as unanswered wait:

- claude (`claudeTranslator`): emit `message_start` in the `handleUser` arm after the
tool-result lines — claude returns the results there, and the next request goes out from there —
and at `agent_start` in the `handleSystem` `init` arm for the first request. Emit one
content-bearing `message_update` on the first assistant event of a new `message.id` in
`handleAssistant` (the delta is that block's text or thinking, or a non-blank stand-in when the
first block carries neither). When the translator knows the resolved model id, carry it as
`message.model`; omitting it leaves the target empty and the default stall threshold applies.
- opencode (`opencodeTranslator`): `handleStepStart` emits `message_start` — each `step_start` is
one request's stream — and `handleText`/`handleReasoning` emit the content-bearing
`message_update` on the first non-blank part while a window is open. The gap between a
`step_finish` and the next `step_start` (tool run, results handed back) sits outside any window.
- codex (`codexTranslator`): emit `message_start` when a tracked tool item (`command_execution` or
`file_change`, the `openCalls` map) completes — its result is handed back and the next request
goes out — and at `agent_start` in the `thread.started` arm for the first request; emit the
content-bearing `message_update` on the next `agent_message` item's first content. A command that
never completes opens no window, so a hung tool is the stalled-tool-call path's business, not
this signal's.

Docs and comments in the same commit: plans/model-check.md's "The mid-run wait is pi-only" bullet
becomes the per-backend boundary statement; docs/config.md's `toolCallStallSeconds` row drops its
"(pi)" qualifier on the model-request clause; src/pi/pi-watchdogs.ts's `pendingReply` dep comment
no longer says the other backends' translators emit no `message_start`.

**Acceptance criteria.**
- test/claude-stream.test.ts: a wire run of an assistant `tool_use` message, a `user`
tool-result event, and a next assistant message emits one `message_start` directly after the
tool-result line and one content-bearing `message_update` on the first assistant event of the new
`message.id`; a stream ending after the tool-result leaves the `message_start` with no closing
update or end; a `message_end` with `stopReason: "error"` does not close an open window.
- test/opencode-stream.test.ts: a `step_start` emits `message_start`; the first non-blank text
part emits one content-bearing `message_update`, later parts emit none; a stream ending after
`step_start` leaves the window open.
- test/codex-stream.test.ts: a completed `command_execution` item emits `message_start`; the next
`agent_message` item's first content emits one content-bearing `message_update`; a command item
that never completes emits no `message_start`.
- test/pi-parser.test.ts: feeding the claude translator's emitted lines through
`PiStreamParser` opens `pendingReply` (since, attempts) and fires `onAnswered` once at the
content-bearing update; a content-free `message_update` before it does not close the window.
- The warning wording, the thresholds (`toolCallStallSeconds`, `unansweredStallSeconds`),
`foldPendingReply`, `PiStreamParser`, src/pi/pi-watchdogs.ts's timers, the model-check gate
(a run is handed back only when its pair failed its check, src/model-check/model-check-gate.ts's
`this.failed(pair)` guard), every event shape, and the run-end pair path are unchanged.

**Do not.** Change `foldPendingReply`, the parser, the watchdog timers, the model-check gate or
any runner wiring; add a config key, CLI flag, endpoint or event field; emit `message_start`
anywhere on pi's own path; or edit docs/invariants.md (INV-A9 pins the quiet watch's awake-time
semantics, which this does not change).

### The mirror's own loss note lands on the stranded backlog entry itself: when GitHub closes an issue upstream while an entry mirroring it stays open in `## Planned` or `## Open`, the running team writes one dated line under that heading — "GitHub closed issue #<n> upstream while this entry was open — retire the entry or reopen the issue" — and removes the numbers GitHub lists open again, so the operator steering the backlog sees why the entry is stranded where they are already reading, beside the doctor's standing warning (planned 2026-12-07 by the plan role; the named follow-up of plans/github-issues.md "Not in scope"; independent of the waiting Paseo ACP parts 5/10–10/10 and of the in-flight translators entry — it names none of their src/acp/, src/agent/, src/pi/ files and shares no touched file with either, amends docs/invariants.md's INV-DG2 wording and adds INV-DG3, which no waiting entry edits; touches src/backlog/mirror-upstream-note.ts src/orchestrator/orchestrator-poll.ts docs/invariants.md plans/github-issues.md test/mirror-upstream-note.test.ts)

**Goal.** A lost issue is already counted on the doctor's `github issues` row and the alert band
(INV-DG2), and one `github_issue_upstream_closed` event names it in the log — but the stranded
entry in PLANS.md or BUGS.md itself says nothing, so an operator (or their agent) curating the
backlog meets an entry mirroring a dead issue with no hint of why the doctor keeps warning about
it. This is the follow-up plans/github-issues.md "Not in scope" already names: note "closed
upstream" on the entry.

**Approach.** A new best-effort module, `src/backlog/mirror-upstream-note.ts`, exporting
`noteUpstreamClosedMirrors(root)` in the shape `releaseStaleRefusals` sets (src/backlog/backlog-self-heal.ts):
never throws, returns what it noted, writes through `commitOperatorBacklogEdit` with
`stampedSubject("operator", "Note upstream-closed issues on stranded mirrors")`, and restores the
file's prior content when the commit cannot land. One pass:
- Read the ledger with `readGithubIssues`; a null ledger or an absent/empty/hand-edited
  non-list `upstreamClosed` does nothing (the same screening `countUpstreamClosed` applies).
- Walk the open sections with the same readers the doctor's stranded check uses —
  `plannedPlanEntries` and `openBugEntries` (src/backlog/backlog.ts) — and match headings with
  `mirroredNumbersOf` (src/github/issue-mirrors.ts), so an entry is stranded exactly when the
  doctor calls it stranded.
- Note: an stranded entry whose body holds no mirror-note line yet gains one as the first body
  line, directly under the heading: `**Mirror note <YYYY-MM-DD>: GitHub closed <issues #1, #9>
  upstream while this entry was open — retire the entry or reopen the issue.**` — the numbers are
  the entry's mirrored numbers that the ledger's `upstreamClosed` list holds, and the wording is
  the doctor row's own remedy sentence. An entry that already carries a mirror-note line is left
  as is: one note per entry, stamped the day it was written.
- Lift: when a note line lists numbers the ledger no longer holds in `upstreamClosed` — the issue
  reopened, the only listing evidence — the line is rewritten with the still-lost numbers, keeping
  its original date, or removed when none remain, so a reopened entry never carries advice to
  retire it.
- A file whose entries changed is committed once; both files independently.

The orchestrator drives it like the refusal heal: `PollState` gains `lastMirrorNoteAt` (init 0 in
`newPollState`), and `pollMirrorNote(root, state, note)` in src/orchestrator/orchestrator-poll.ts
mirrors `pollRefusalHeal` — stamped before the await, `note` injectable for tests, same
`REFUSAL_HEAL_INTERVAL_MS` gate — called from the poll step directly after `pollRefusalHeal`.

Docs in the same commit: docs/invariants.md amends INV-DG2's guarantee where it calls the doctor
row "the sole reader of the backlog files for it" — the row stays the sole *standing surface* and
the sole count source; the note module is a writer onto the stranded entry, reading the same
ledger, raising no count, banner or wording of its own — and adds INV-DG3 pinning the note
guarantee (one dated line, inserted and lifted by the rules above, committed through
`commitOperatorBacklogEdit`, lifted on reopen) with its **Pinned by.** naming the new test titles.
plans/github-issues.md's "Not in scope" bullet about the follow-up states the note now exists.

**Acceptance criteria.**
- test/mirror-upstream-note.test.ts (the fixtures/backlog-self-heal.test.ts pattern: `makeRepo`,
  real git commits, a fixture ledger under `.tumwater/`):
  - an open plan entry mirroring a lost issue gains the one note line under its heading naming the
    issue, and the file is committed on the base branch;
  - a second pass adds no second line and commits nothing;
  - an entry mirroring a non-lost issue, and an entry in `## Done`, are untouched;
  - a null ledger, an absent list and a hand-edited non-list change nothing and commit nothing;
  - an issue the ledger lists open again has its number dropped from the line with the original
    date kept, and the line is removed when no listed number is lost anymore;
  - a failed commit restores the file's prior content;
  - `newPollState` starts `lastMirrorNoteAt` at 0, and `pollMirrorNote` calls the injected note
    function once inside one interval and not again inside it.
- The doctor's stranded-warning tests (test/doctor-checks.test.ts) pass unchanged: the row's count,
  wording and warn rule do not move.
- `recordUpstreamCloses` and the ledger's write path are unchanged: the scan still records losses
  exactly as INV-DG1 pins.

**Do not.** Add a config key, CLI flag, event type, doctor row, alert or payload field; touch
`recordUpstreamCloses`, the ledger shape, or the doctor's stranded check; note entries in any
finished section; or run the note pass from `tumwater issues --scan` — the team's poll is the one
path, and a stopped team's stranded entries stay the doctor's to name.

### A lesson piped to `tumwater-notes lesson add`/`replace` with its rendered `L<n> (YYYY-MM-DD): ` label in front is stored without that label, and the next write of a store drops the labels earlier writes kept, so a lesson's line no longer reads `- L5 (2026-12-03): L5 (2026-12-01): …` (planned 2026-12-07 by the plan role)

**Goal.** A run sees its lessons as `- L<n> (YYYY-MM-DD): <text>` lines (`roleLessonLine`,
src/roles/role-notes-write.ts) and, when it amends one with `tumwater-notes lesson replace L<n>`,
it often pipes back the line it was shown. `validateRoleLesson` accepts that text, so the stored
text keeps the old label: the store then renders `- L5 (2026-12-03): L5 (2026-12-01): …`. On
2026-12-07, 41 stored lessons across at least 10 roles' stores under `.tumwater/state/notes/lessons/`
began with such a label (grep `^- L[0-9]+ \([0-9-]+\): -? ?L[0-9]+ \(`). Each label is about 18
bytes of a 2048-byte store and repeats a date the line already carries in its stamp, and a store
that is full by bytes refuses the next lesson.

**Approach.**
- src/roles/role-notes-write.ts: add an exported pure `stripLessonLabel(text: string): string`.
  It removes every leading copy of an optional `- ` followed by `L<digits> (YYYY-MM-DD): `, so a
  label pasted twice goes too, then trims. It leaves text unchanged when it does not start with
  that shape, for example `L5 is wrong because…` or a label in the middle of the text.
- `addRoleLesson` and `replaceRoleLesson` pass the incoming text through `stripLessonLabel`
  before `validateRoleLesson`. A text that is only a label is then empty and gets the existing
  empty-lesson refusal, and the per-lesson byte cap measures the stripped text.
- `writeRoleLessons`, the one write path that add, replace, retire and clear all use, maps every
  lesson's text through `stripLessonLabel` before rendering and before the whole-file byte check.
  A store with old labels therefore heals on its next write of any kind. It keeps each lesson's
  id and its outer date; the inner label's date is dropped. A lesson whose text would be empty
  after stripping keeps its text, so a heal never deletes a lesson.
- `parseRoleLessons` and the read paths are unchanged: a read never rewrites the file.

**Files.** src/roles/role-notes-write.ts; test/role-lessons.test.ts; test/notes-cli.test.ts (one
end-to-end case through the real `lesson replace` command).

**Acceptance criteria.**
- `stripLessonLabel` returns `"keep X"` for `"L5 (2026-12-01): keep X"`,
  `"- L5 (2026-12-01): keep X"` and `"L5 (2026-12-03): L5 (2026-12-01): keep X"`. It returns
  `"L5 is wrong because Y"` unchanged, and leaves a mid-text `L2 (2026-11-01): ` in place.
- `replaceRoleLesson(path, "L1", "L1 (2026-11-30): new text", "2026-12-07")` stores the line
  `- L1 (2026-12-07): new text`. `addRoleLesson` with `"L9 (2026-11-30): new text"` stores the
  text `new text` under the store's next id, not L9.
- add or replace with only a label (`"L3 (2026-12-01): "`) is refused with the empty-lesson
  error, and the file is unchanged.
- A store file written by hand with `- L2 (2026-12-03): L2 (2026-12-01): old` reads back with
  that text unchanged (a read does not heal). After `retireRoleLesson` of another id, the file
  holds `- L2 (2026-12-03): old`. The next-id marker and the other lessons' ids and dates stay the
  same.
- A replace that fits only once the store's old labels are stripped is accepted. Its error-free
  write leaves a file at most 2048 bytes. For example, a 12-lesson store at 2040 bytes, three of
  whose lessons carry labels, takes a replace that adds 30 bytes.
- `tumwater-notes lesson replace L1` with `- L1 (2026-12-01): piped text` on stdin exits 0, prints
  `L1 replaced`, and a following `lesson list` shows `- L1 (<today>): piped text (10 bytes)`.
- The existing test/role-lessons.test.ts and test/notes-cli.test.ts cases pass unchanged.

**Do not.** Change the stored line format, the caps, `parseRoleLessons`, the prompt wording, or
the role notes (`validateRoleNote`) path; add a CLI flag or a doctor row; or rewrite any store
on read.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
