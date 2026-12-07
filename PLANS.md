# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### `tumwater report` prices the provider-failure holds in a `**Held by provider holds:**` line beside the gate and role-cap lines, and `--json`'s totals carry `heldByProviderMs`, so a storm day's held wall-clock is attributed per provider instead of vanishing (planned 2026-12-07 by the plan role; independent of the waiting Paseo ACP parts 5/10–10/10 — it names none of their src/acp/, src/cli/cli-start.ts, src/cli/cli-start-supervisor.ts, src/operator/, src/backlog/, src/gui/gui-backlog-commands.ts files, and the only file the series shares with it is docs/cli.md, at the `report` row while part 10/10 edits the `acp` row, so whichever lands second rebases on a different row; it changes no guarantee docs/invariants.md pins — `grep -n 'heldByGate\|Held by gates\|heldByRoleCap\|report-holds' docs/invariants.md` prints only INV-A5's markdown-table cite of src/report/report-render.ts, no INV binds the held lines or report-holds.ts — so no invariants.md edit; touches src/report/report-holds.ts src/report/report-fold.ts src/report/report-types.ts src/report/report-data.ts src/report/report-since-data.ts src/report/report-render.ts src/ui/gui/gui-client-report.ts src/cli/cli-help-text.ts docs/cli.md test/report-holds.test.ts test/report-data.test.ts test/report-scope.test.ts test/gui-client-report.test.ts)

**Goal.** `tumwater report` already names the window's held wall-clock by the four team-wide gates
(`**Held by gates:** budget 2h · quiet hours 8h · …`) and by each role's own daily cap
(`**Held by role caps:** feature 2h · …`), but the provider-failure hold — the cross-role storm hold
src/team/team-hold.ts raises and src/team/team-polls.ts logs as `rate_limit_hold`/`rate_limit_resumed`,
which stops every role on the held provider from starting new runs — is priced nowhere. A day on which
a provider storm held the team (the 2026-09-21 hold ran 16:00 to past 23:30) reports zero held
time for it, so an operator reading the report after a storm sees the gates but not the storm that
dominated the day. The doctor's `provider waits` row and the status `providerHolds` badge name a
*standing* hold; neither is the historical, windowed figure the report is for.

**Approach.** Mirror the landed `roleCapHeldMs`/`heldByRoleCapsLine`/`heldByRoleCapsText` pattern
exactly — a keyed spell fold, a ranked render line, a totals field, and the dashboard twin — with the
provider hold's opener/closer pair instead of the role cap's.

- `src/report/report-holds.ts`: add `providerHoldMs(events, fromMs, toMs): Record<string, number>`
  beside `roleCapHeldMs`, with the same spell rules (an opener while a spell is open keeps the earlier
  start; a closer with an open start adds `ts - start`; a closer with no opener is ignored; a spell
  still open at `toMs` adds `toMs - start`; events whose `ts` is not a number or lies outside
  `[fromMs, toMs)` are ignored; only keys whose summed ms is above 0 are returned). Opener
  `rate_limit_hold`, closer `rate_limit_resumed`. Key each spell by the provider the event names
  (`e.provider` when a non-blank string), else by the fixed label `"default"` for the provider-less
  hold `pollTeamHold` writes for pi's default — the same absent-provider case `providerAt`/`providerScope`
  (src/events/event-format-fragments.ts) already special-cases. No midnight clamp: unlike a role cap,
  a provider hold does not reset at local midnight, so a spell runs to its closer or to `toMs`.
- `src/report/report-fold.ts`: add `rate_limit_hold`/`rate_limit_resumed` to the retained hold-event
  types beside `ROLE_CAP_TYPES` (the `entry.holdEvents.push` predicate at the `GATE_OPENER_TYPES` /
  `GATE_CLOSER_TYPES` / `ROLE_CAP_TYPES` check), so the day collector's `holdEvents` trace carries
  them; the `--since` collector reads `raw.events` whole and needs no retention change.
- `src/report/report-types.ts`: add `heldByProviderMs?: Record<string, number>` to `ReportTotals`
  beside `heldByRoleCapMs`, documented as each provider's held wall-clock under the team-wide failure
  hold in ms, team-only (a scoped report omits it, like `heldByGateMs`) because a provider hold stops
  the roles on a provider, not a base role, so it is not attributable to a scoped role.
- `src/report/report-data.ts`: fold `providerHoldMs(foldEntry.holdEvents, fromMs, now)` into the day
  totals inside the `bases === undefined` branch beside `heldByGateMs`, carrying the key only when
  non-empty (the same `Object.keys(...).length > 0` idiom).
- `src/report/report-since-data.ts`: fold `providerHoldMs(raw.events, cutoff, end)` into
  `sinceTotals` inside the same `bases === undefined` branch beside `heldByGateMs`, non-empty-only.
- `src/report/report-render.ts`: add `heldByProviderHoldsLine(t)` beside `heldByRoleCapsLine` — the
  same ranking (held ms descending, then provider ascending), the same omission predicate
  (absent/empty/all-zero renders nothing), and the same `spanLabel` spans — rendering
  `**Held by provider holds:** default 2h · deepinfra 30m`; push it in `pushReportSummary` directly
  after `roleCapsLine`.
- `src/ui/gui/gui-client-report.ts`: add `heldByProviderHoldsText(t)` beside `heldByRoleCapsText` —
  the same ranking, omission predicate and `heldSpanLabel` spans, in the CLI's wording without the
  Markdown bold (`Held by provider holds: …`) — and render it in the Usage view's held paragraph
  directly after the `held-by-role-caps` paragraph, reusing the `muted` shape.
- `src/cli/cli-help-text.ts` and `docs/cli.md`: the `report` day and `--since` stanzas/rows name the
  new line beside the gate and role-cap holds and state that `--json`'s totals carry
  `heldByProviderMs` only when non-empty; team-only, so a scoped report omits it.

**Acceptance criteria.**
- test/report-holds.test.ts: `providerHoldMs` prices a closed provider-hold spell's elapsed span; two
  spells at one provider in the window sum; a second opener while the spell is open keeps the earlier
  start; a closer with no opener is ignored; a pair wholly outside the window adds nothing; an opener
  before the window with a closer inside contributes nothing; a spell still open at `toMs` counts to
  `toMs`; two providers' holds are attributed to their own keys and a provider-less hold to `default`;
  a torn event with no numeric `ts` is ignored.
- test/report-data.test.ts: `collectReport` and `collectReportSince` carry `heldByProviderMs` keyed by
  provider for a fixture log holding one `rate_limit_hold`/`rate_limit_resumed` pair (the same
  fixture shape the `heldByGateMs` case uses); a role-scoped day/`--since` report omits the key; a
  hold-free window omits it.
- test/report-scope.test.ts: the day and `--since` Markdown carry `**Held by provider holds:** …`
  directly after `**Held by role caps:**` when a provider held inside the window, the line is absent
  when none did, and a scoped report omits it (the held-by-gates omission assertion's sibling).
- test/gui-client-report.test.ts: the Usage view renders `Held by provider holds: …` after the
  role-caps paragraph for totals carrying `heldByProviderMs`, and renders nothing for totals that do
  not — the existing `heldByRoleCapsText` cases pass unchanged.
- `tumwater report --json`'s `totals` carries `heldByProviderMs` only when a provider held; the day
  and `--since` shapes match.

**Do not.** Change `gateHeldMs`, `roleCapHeldMs`, `GATE_HOLD_PAIRS`, the existing held lines' wording,
order or omission predicate, the doctor's `provider waits` row, the status `providerHolds` badge, the
`rate_limit_hold`/`rate_limit_resumed` event shapes, or src/team/team-hold.ts; add a config key, CLI
flag, endpoint, event field or doctor row; make `heldByProviderMs` scope-aware; or edit
`docs/invariants.md` (no INV binds the held lines).

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
