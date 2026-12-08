# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo plugin, part 3a/13: `tumwater paseo watch` follows a checkout's events log and prints one JSON line per notify-worthy event, and `tumwater paseo test-notify` appends a test event, so the CLI side of the notify route can be checked end to end (planned 2026-12-07 by the plan role, splitting part 3/13 after the feature run held it too large for one run; design in plans/paseo-plugin.md "Which checkouts the plugin watches" and "The watcher"; requires Paseo plugin part 1a/13 and part 2/13 landed; touches src/paseo/paseo-watch.ts src/paseo/paseo-notify-line.ts src/events/event-notify.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/paseo-watch.test.ts)

**Goal.** Everything the plugin-side part 3b/13 needs from the CLI: a per-checkout command that
turns the events log into notify lines, plus a test event proving the path. A human at the CLI can
run `tumwater paseo watch` directly and see exactly what Paseo would be told.

**Approach.**
- New `src/paseo/paseo-notify-line.ts`: a pure map from a `HarnessEvent` whose type is in
  `NOTIFY_EVENT_TYPES` (src/events/event-notify.ts), or `paseo_notify_test`, to `{ type, title,
  body, key }`: title `Tumwater · <project>: <what>` (≤ 160 chars), body the line `tumwater logs`
  renders for it (`formatEvent`), cut to 500 chars on a word boundary, key `<type>:<toplevel
  hash>:<ts>`. `paseo_notify_test` joins the HarnessEvent union but not `NOTIFY_EVENT_TYPES`, so
  the orchestrator's notifier allowlist does not change.
- Move the per-type gap (`NOTIFY_MIN_GAP_MS`, newest held event plus the count) out of
  `newNotifier` (src/events/event-notify.ts) into a pure helper the orchestrator's notifier and
  this watcher both call, so the two cannot drift; the notifier's behavior does not change.
- New `src/paseo/paseo-watch.ts` plus two `tumwater paseo` subcommands (dispatch in
  src/cli/cli-paseo.ts, flags in src/cli/cli-flag-specs.ts, help in src/cli/cli-help-text.ts, a
  docs/cli.md row each): `watch --contract <n> --cwd <dir> [--since <iso>]` follows the checkout's
  events log with `followFile` (src/follow.ts) from its end — or, with `--since`, replays events
  newer than it, at most 24 h back and at most 20 lines, then one summary line naming the rest —
  prints one JSON line per notify-worthy event and a `{ kind: "cursor", ts }` line at most once a
  minute, and exits 0 on stdin EOF, SIGTERM, or the checkout's `tumwater.json` going away.
  `test-notify --contract <n> --cwd <dir>` appends one `paseo_notify_test` event and exits 0.

**Acceptance criteria.**
- test/paseo-watch.test.ts: each `NOTIFY_EVENT_TYPES` event appended to a temp events log yields
  one `notify` line with a title ≤ 160 and body ≤ 500 chars; a non-listed event yields none; two
  `merge_failed` within the gap yield one line now and one held line carrying the count, exactly as
  the orchestrator's notifier pages them; `--since` replays only newer events and caps at 20 plus a
  summary; closing stdin ends watch with code 0; `test-notify` makes a running watcher emit a
  `paseo_notify_test` line.
- test/event-notify.test.ts passes unchanged: the gap helper moved, its behavior did not.

### Paseo plugin, part 3b/13: the plugin remembers each team checkout, runs one `tumwater paseo watch` child per it, and sends every notify line it reads as a Paseo notification (planned 2026-12-07 by the plan role, splitting part 3/13 after the feature run held it too large for one run; design in plans/paseo-plugin.md "Which checkouts the plugin watches" and "The watcher"; requires "Paseo plugin, part 3a/13 landed"; touches paseo-plugin/index.server.ts paseo-plugin/server/checkouts.ts paseo-plugin/server/watchers.ts paseo-plugin/shared/settings.ts test/paseo-plugin.test.ts)

**Goal.** Part 3's main gain: the phone hears about a posted question, a red main, the budget cap
or the team going down even while Paseo has the Tumwater agent closed and no app is open. It keeps
the hand-offs part 8/13 expects in `paseo-watch.ts` (landed by 3a), `watchers.ts` and
`checkouts.ts`.

**Approach.**
- `paseo-plugin/shared/settings.ts` defines the host-scoped `checkouts` document (version 1,
  `{ cwd, workspaceId?, tumwaterAgentIds, lastTs? }[]`, default `[]`).
- `paseo-plugin/server/checkouts.ts` adds a checkout from `agent.open.before` (never awaiting
  anything slow, returning `undefined` so the request is unchanged) and `workspace.create.after`
  when `tumwater paseo status` says its state is not `none`, records Tumwater agent ids, and drops
  checkouts whose state turns `none`. At plugin start it watches every remembered checkout whose
  state is `running`, `restarting` or `down` (a down team's events log still gets
  `supervisor_exit`). No checkout is ever discovered by scanning the disk.
- `paseo-plugin/server/watchers.ts` keeps one `spawnProcess` child of `tumwater paseo watch
  --contract 1 --cwd <checkout> --since <lastTs>` per watched checkout (stdin piped), restarts it
  5 s doubling to 5 min on repeated failure with the child's stderr going to the plugin log,
  records each `cursor` line as `lastTs`, sends each `notify` line with
  `server.notifications.send` (`open`: the checkout's latest Tumwater agent, else its workspace,
  else none), and stops every child in the plugin's cleanup with `terminateProcess`.
- `paseo-plugin/index.server.ts` wires the hooks and the watcher into the plugin's lifecycle.

**Acceptance criteria.**
- test/paseo-plugin.test.ts: opening a tumwater-provider agent in a team checkout records the
  checkout and spawns one watch child for it; a `notify` line the fake child prints reaches
  `server.notifications.send` with the checkout's latest Tumwater agent as `open`; a `cursor` line
  updates `lastTs` in the settings document; a checkout whose state turns `none` is dropped and its
  child stopped; plugin cleanup terminates every watch child.
- `npm run paseo-plugin:check` passes.

### Paseo plugin, part 4/13: each Paseo workspace holding a team shows its team state, red main, open questions and spend as row badges, and Paseo's Usage view shows the day's spend against the cap (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1a/13, part 2/13, part 3a/13 and part 3b/13 landed; touches paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/status.ts paseo-plugin/server/usage.ts paseo-plugin/shared/status.ts paseo-plugin/client/badges.tsx test/paseo-plugin.test.ts)

**Goal.** See every team's state from Paseo's sidebar and its spend in the Usage view, without
opening a chat.

**Approach.**
- `shared/status.ts`: the RPC `tumwater.status` (`defineRpc`, input `{ cwds: string[] }`, output
  the rows of `tumwater paseo status`, schema mirroring part 1a/13's JSON).
- `server/status.ts`: one `tumwater paseo status` call for all the cwds asked, through
  `server/tumwater-cli.ts`.
- `client/badges.tsx` + `addWorkspaceRowBadgeItem({ id: "tumwater", title: "Tumwater", icon,
  Component })`: each row reads its workspace's directory (`useWorkspace`), all rows share one
  React Query keyed on the set of directories (`refetchInterval` 10 s), a row with state `none`
  renders `null`, otherwise one `WorkspaceRowBadge` per `badges` entry as tumwater sent it.
  React Native only; colors from `theme.colors`.
- `server/usage.ts` + `registerUsageSource({ id: "tumwater", label: "Tumwater", provider:
  "tumwater", providers: ["tumwater"], input: z.object({ cwd: z.string() }) })`: global discovery
  → one account per remembered checkout (part 3b/13's document) with a team; session discovery →
  the session's own checkout; `fetch` → that row's `usage` as an `available` report, or
  `unavailable`/`error` with tumwater's message.

**Acceptance criteria.**
- `npm run paseo-plugin:check` passes (the badge component passes the DOM audit).
- test/paseo-plugin.test.ts: the `tumwater.status` output schema's keys equal the keys
  src/paseo/paseo-status.ts emits (read from a part 1a/13 fixture), so the two cannot drift.
- Hand step HP2 covers the live look on desktop and phone.

### Paseo plugin, part 5/13: Paseo's Command Center pauses, resumes, wakes and stops a workspace's team and sends a test notification, and a desktop header button opens the team's dashboard (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1b/13, part 2/13 and part 4/13 landed; touches src/gui/gui-server.ts src/paths.ts src/paseo/paseo-status.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/control.ts paseo-plugin/shared/control.ts paseo-plugin/client/commands.tsx paseo-plugin/client/dashboard-button.tsx test/gui-address.test.ts test/paseo-status.test.ts)

**Goal.** The team's controls from anywhere in Paseo (Cmd+K), and the existing dashboard one click
away on desktop.

**Approach.**
- tumwater: the dashboard server writes `.tumwater/state/gui.json` `{ host, port, token: boolean,
  pid }` once it listens and removes it when it closes (a stale file whose pid is gone reads as no
  dashboard). `paseo-status.ts` sets `dashboardUrl` to `http://127.0.0.1:<port>/` only for a
  loopback bind without a token; otherwise `null`.
- Plugin: `shared/control.ts` RPC `tumwater.control({ cwd, action })` → `tumwater paseo control`
  (part 1b/13) or, for `test-notify`, `tumwater paseo test-notify`. `client/commands.tsx`:
  workspace-context Command Center items Pause team, Resume team, Wake all roles, Stop team (its
  own confirmation step first), Send a test notification, each shown only when that workspace's
  status row is not `none`; the reply's `message` shows as a toast. `client/dashboard-button.tsx`:
  `addHeaderButton` shown when `navigation.openBrowser` exists and the workspace's `dashboardUrl` is
  set; it opens that URL in a workspace browser tab.

**Acceptance criteria.**
- test/gui-address.test.ts: starting the dashboard on port 0 writes `gui.json` with the bound port;
  closing it removes the file; a token-protected or all-interfaces bind gives `dashboardUrl: null`
  in `paseo status` (test/paseo-status.test.ts).
- `npm run paseo-plugin:check` passes; test/paseo-plugin.test.ts passes.

### Paseo plugin, part 7/13: the plugin draws tumwater's cards in Paseo's timeline — merges, runs, the queued prompt, the review gate, team state — and a question card answers the question inline (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Cards"; requires Paseo plugin part 2/13, part 5/13 and part 6/13 landed; touches paseo-plugin/server/provider.ts paseo-plugin/server/cards.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/shared/cards.ts paseo-plugin/client/cards.tsx test/paseo-plugin.test.ts)

**Goal.** Cards that read like tumwater's dashboard instead of generic tool rows, and a question
answered where it appears.

**Approach.**
- `server/cards.ts`: an `AcpTransformer` whose `sessionOpen` returns `metadata: {
  "tumwater.cards": 1 }` and whose `notification` maps `_tumwater/card` params to `{ type:
  "timeline", item: { type: "plugin", id, pluginId: "tumwater", kind, version, data } }` (anything
  else → `null`); added to the provider's `transformers`.
- `shared/cards.ts`: one zod schema per kind, mirroring part 6/13's `data`. `client/cards.tsx`: one
  `addTimelineRenderer` per kind (React Native, `theme.colors`, compact on phones); the question
  card has a `TextInput` and an Answer button calling the RPC `tumwater.answer({ cwd, question,
  decision })` (→ `tumwater paseo control --action answer`), shows the reply, and disables itself
  once the card's data says answered.
- If HP2 finds Paseo does not pass `_tumwater/card` to the `notification` transformer, the fallback
  in plans/paseo-plugin.md "Risks" replaces it; this part ships the transformer route.

**Acceptance criteria.**
- test/paseo-plugin.test.ts: each kind's schema in `shared/cards.ts` accepts the `data` part
  6/13's builders produce (fixtures written by part 6/13's tests) and rejects a missing field.
- `npm run paseo-plugin:check` passes.

### Paseo plugin, part 8/13: while Paseo has a Tumwater agent closed, the plugin keeps appending the team's merges, failed runs, state changes and new questions to that agent's timeline (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "The timeline while the agent is closed"; requires Paseo plugin part 3a/13, part 3b/13 and part 7/13 landed; touches src/paseo/paseo-watch.ts src/acp/acp-feed.ts src/acp/acp-cards.ts paseo-plugin/server/watchers.ts paseo-plugin/server/checkouts.ts paseo-plugin/index.server.ts test/paseo-watch.test.ts)

**Goal.** Coming back to the Tumwater agent after an hour shows what happened as cards in place,
not only part 9/10's catch-up summary.

**Approach.**
- `paseo watch` also emits `{ kind: "card", card }` lines for the `merges` feed level: the same
  classification `startActivityFeed` uses (factor it so both call one function) and the same card
  builders and ids as part 6/13.
- Plugin: track each remembered Tumwater agent as live (its `agent.open.before`) or closed (its
  `agent.close.after`); keep the `paseo` handle from the most recent hook or handler call; append
  each `card` line to every closed Tumwater agent of that checkout with
  `paseo.agents.ref(id).timeline.append({ type: "plugin", id, kind, version, data })`. With no
  handle yet, skip appends (notifications still go out).

**Acceptance criteria.**
- test/paseo-watch.test.ts: a merge, a problem run end, a team pause and a posted question each
  yield one `card` line whose card equals the card an ACP session with the cards flag sends for the
  same event (same `id`, `kind`, `data`); a successful non-director run end yields none.
- `npm run paseo-plugin:check` passes. HP2 checks an append to a closed agent minutes after the
  handle was taken.

### Paseo plugin, part 10/13: Claude Code, Codex and other agents opened in Paseo on a team's repository are told the team is there and get tools to read its status and questions and to file bugs and plans (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Other agents in the same repository"; requires Paseo plugin part 3a/13, part 3b/13 landed; touches src/paseo/paseo-context.ts src/paseo/paseo-tools.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/server/checkouts.ts paseo-plugin/server/agent-tools.ts paseo-plugin/index.server.ts test/paseo-context.test.ts test/paseo-tools.test.ts test/paseo-plugin.test.ts)

**Goal.** The operator's own agents stop colliding with the team (role branches, `refs/tumwater`,
direct merges) and can hand it work, from any Paseo client.

**Approach.**
- New `src/paseo/paseo-context.ts` + `tumwater paseo context --contract <n> --cwd <dir> --provider
  <id>`: `{ contract, systemPrompt }`, `null` for `none` or provider `tumwater`; the text is the
  plan's few sentences, naming the team's branch and the `tumwater land` command. Reads only the
  config and liveness (the hook has 30 s).
- New `src/paseo/paseo-tools.ts` + `tumwater paseo tool <name> --contract <n> --cwd <dir> --input
  <json>`: `tumwater_status`, `tumwater_questions` (read-only), `tumwater_file_bug` (`symptom`,
  `details?`), `tumwater_file_plan` (`title`, `body`) over the cores `tumwater bug`/`tumwater plan`
  use (the non-exiting ones), answering `{ contract, text, isError }`. `PASEO_AGENT_TOOLS` lists
  the names.
- Plugin `server/agent-tools.ts`: the four `defineAgentTool`s (zod inputs, descriptions written for
  an agent) whose `execute` runs `tumwater paseo tool`; `server/checkouts.ts`'s `agent.open.before`
  returns the request with `appendSystemPrompt` and `tools` added for a non-`tumwater`,
  non-background agent whose checkout's state is not `none`, else `undefined`.

**Acceptance criteria.**
- test/paseo-context.test.ts: `none` and provider `tumwater` give `null`; an initialized checkout
  gives a prompt naming its branch, `tumwater land`, and the tool names.
- test/paseo-tools.test.ts: `tumwater_file_bug` and `tumwater_file_plan` add the entry exactly as
  the CLI commands do (same file bytes for the same input); bad input JSON answers `isError: true`
  with a sentence; `tumwater_questions` lists open questions and changes nothing.
- test/paseo-plugin.test.ts: the plugin's tool names equal `PASEO_AGENT_TOOLS`.

### Paseo plugin, part 11/13: any Paseo agent's prompt can attach a tumwater run transcript, plan, bug or question found by search (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Attachments"; requires Paseo plugin part 3a/13, part 3b/13 landed; touches src/paseo/paseo-search.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/shared/attachments.ts paseo-plugin/server/attachments.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx test/paseo-search.test.ts)

**Goal.** "Why did bugfix run 812 fail?" asked of any agent with that run attached, from the phone
as well as the desk.

**Approach.**
- New `src/paseo/paseo-search.ts` + `tumwater paseo search --contract <n> --query <text> [--cwd
  <dir>]…`: matches runs (`<role> <run>` or text in the run's summary), `## Planned`/`## Open`
  entries and open questions by number or words; at most 10 items `{ id, identifier, title,
  subtitle, url, text, resourceType }`; `text` is the full snapshot (a run's transcript as `tumwater
  logs --transcript` renders it, an entry as `--show` prints it, a question's text), cut at 64 KiB
  with a note; `url` the GitHub URL when the checkout has a GitHub remote, else a `file://` URL.
- Plugin: `shared/attachments.ts` (`defineRpc` `tumwater.search` + `defineAttachmentSource({ id:
  "tumwater", title: "Tumwater", icon, pickerTitle, searchPlaceholder, search })`); the server
  handler searches every remembered checkout.

**Acceptance criteria.**
- test/paseo-search.test.ts over a temp checkout with fixture runs and backlog entries: a role +
  run number finds that run with its transcript text; a word finds the plan containing it; results
  cap at 10; a 100 KiB transcript is cut at 64 KiB with the note; every `url` parses as a URL.
- `npm run paseo-plugin:check` passes.

### Paseo plugin, part 13/13: the plugin's registry listing (OVERVIEW.md), docs/paseo.md's plugin section and the README tell a tumwater user how to install and use it (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Publishing (P2, P3, P7)" and "Hand steps"; requires Paseo plugin part 3a/13, part 3b/13, part 4/13, part 5/13, part 7/13, part 8/13, part 9/13, part 10/13, part 11/13, part 12/13 and Paseo ACP part 10/10 landed; touches paseo-plugin/OVERVIEW.md paseo-plugin/package.json paseo-plugin/paseo-plugin.json docs/paseo.md README.md test/paseo-plugin.test.ts)

**Goal.** Everything the registry reviewer and a new user need, written by the team, so the
operator's hand steps are only the screenshots, the publish and the submission.

**Approach.**
- `paseo-plugin/OVERVIEW.md` per the registry rules: what it does; setup (tumwater installed on the
  daemon host and on its PATH, a `tumwater.json`, model provider accounts, macOS or Linux, Paseo
  0.18.2 or later, plugins enabled on the daemon); capabilities; data access and execution (reads
  `.tumwater/` and the backlog files; runs `tumwater`, which runs coding agents that change the
  repository and send prompts to the configured model providers; `npm view` for the update check;
  adds instructions and tools to other agents opened on a team's repository); limits. Plain
  sentences, sentence case, no install commands, no badges or changelog.
- `paseo-plugin.json` and `package.json`: final `description` (one sentence) and `files` (OVERVIEW,
  assets); `media` left for HP3.
- docs/paseo.md: a "The Tumwater plugin" section (what it adds over the plain provider entry,
  enabling plugins, installing it from the registry or from a checkout's `paseo-plugin/`,
  removing the hand-written provider entry, the contract handshake's messages, the notifications
  and how to mute them in Paseo); README: one line under the Paseo mention.
- test/paseo-plugin.test.ts: OVERVIEW.md exists, is in `files`, and contains none of `paseo plugin
  add`, `npm install`, `npm i `.

**Acceptance criteria.**
- The docs tests (docs links, commands) pass with the new section; test/paseo-plugin.test.ts
  passes and fails on an OVERVIEW.md containing `npm install`.
- Hand step HP3 in plans/paseo-plugin.md (release, screenshots, publish, registry) is the
  operator's.

### Split runAcpServer's handleRequest switch into a per-method handler module (planned 2026-12-07 by the organize role, which measured the shape and held it too large for one run; touches src/acp/acp-server.ts, new src/acp/acp-server-handlers.ts)

**Goal.** Give `tumwater acp`'s server a readable seam: today `runAcpServer`
(src/acp/acp-server.ts:195-665) is one ~470-line closure factory, and inside it
`handleRequest` (lines 324-612) is a ~290-line switch over the seven RPC methods with
`session/prompt` alone at ~100 lines (lines 501-601). The handler bodies close over
mutable state (`sessions`, `inPrompt`, `pendingCancels`), the resolved dependencies, and
the `server`'s `sendNotification`, so no method is nameable or testable on its own, and
every change to one method's behavior lands as an edit inside the same giant closure.
The cost is concrete: recent feature work (Paseo plugin parts 6/10 and 12/13, PLANS-DONE.md)
kept landing in this one function.

**Approach.**
- New `src/acp/acp-server-handlers.ts` exporting an `AcpServerCtx` interface — the
  resolved dependencies (resolveToplevel, readBranch, hasConfig, newSessionId, version,
  sessionOpen, controls), the mutable state (sessions, inPrompt, pendingCancels), and a
  `send(sessionId, update)` path wrapping `server.sendNotification` — plus the seven
  hoisted methods `handleInitialize`, `handleSessionNew`, `handleSessionResume`,
  `handleSessionSetConfigOption`, `handleSessionSetMode`, `handleSessionPrompt`,
  `handleSessionCancel`, each a module function taking `(ctx, args)` and returning the
  same value or throwing the same `RpcError` as today's case.
- Move the seven helper closures (sendUpdatesAfterResponse, commandContext, syncFromContext,
  sessionCardSink, sessionConfigOptions, attachFeed, startSessionTurn; lines 215-323)
  into the same module as module functions taking the ctx; wherever a body calls
  `server.sendNotification` directly, route it through `ctx.send`.
- `session/prompt`'s slash-command and attachment steps (the `/prompt <role>` resolution,
  the image-on-command refusal, the availability re-announce) hoist into named helpers
  beside `handleSessionPrompt`, keeping the case's own flow legible.
- `src/acp/acp-server.ts` keeps `agentInfo`/`agentCapabilities` and the module constants,
  and `runAcpServer` shrinks to wiring: resolve deps, build state and ctx, dispatch
  `handleRequest`/`handleNotify` to the handler module, and return the server. Dependency
  direction: acp-server.ts imports acp-server-handlers.ts, never the reverse (or the two
  modules cycle).

**Acceptance criteria.**
- The project's check passes; every existing test/acp-*.test.ts passes unchanged — this is
  a move, not a behavior change, and the tests drive the server over stdio.
- test/exports.test.ts passes: acp-server-handlers.ts exports only what
  acp-server.ts and the tests import.
- No function in src/acp/ exceeds ~80 lines after the move, and `grep -rn handleRequest`
  over source, tests and docs finds no stale reference.

### docs/backends.md's Codex section names the backend binary override the code ships — `backends.codex.bin` and the one-run `TUMWATER_CODEX_BIN` — the way the Claude and OpenCode sections already do, and a docs test pins every registered backend's `binEnv` variable into the docs (planned 2026-12-07 by the plan role; touches docs/backends.md test/docs-commands.test.ts)

**Goal.** A codex user reading docs/backends.md learns the same way the claude and opencode
sections teach it: `backends.codex.bin` overrides the binary, `TUMWATER_CODEX_BIN` overrides it
for one run, `backends.codex.args` appends extra argv — and a future backend that grows a
`binEnv` cannot ship an undocumented override the way codex's did.

**Approach.**
- docs/backends.md, in the `## Codex (`backend: "codex"`)` section beside the configDir
  paragraph: one sentence mirroring the claude section's line-132 shape — `backends.codex.bin`
  overrides the binary (`TUMWATER_CODEX_BIN` overrides it for one run), and
  `backends.codex.args` appends extra argv. Both keys are already valid config
  (`CODEX_BACKEND_KEYS` in src/config/config-schema.ts is `BACKEND_KEYS` plus `configDir`, and
  `BACKEND_KEYS` is `["bin", "args"]`), and both are honored at run time: `codexBackend.binEnv`
  is `"TUMWATER_CODEX_BIN"` (src/agent/codex/codex-backend.ts) and `codexArgs` receives
  `resolvedBackendConfig(run.config, "codex").args`.
- test/docs-commands.test.ts: a new test that imports the four registered backends
  (`piBackend`, `claudeBackend`, `opencodeBackend`, `codexBackend`), reads each one's `binEnv`,
  and asserts every variable name appears in the concatenation of docs/backends.md and
  docs/config.md — the two docs that carry the override vocabulary (pi's is documented in
  config.md's `agentBin` row, the other three belong to backends.md). The test's expected values
  come from the backends' own `binEnv` fields, not from literals, so the scan cannot pass on a
  doc that stopped naming one.

**Files touched.** docs/backends.md, test/docs-commands.test.ts.

**Acceptance criteria.**
- `grep TUMWATER_CODEX_BIN docs/backends.md` finds the new sentence in the Codex section.
- The new test fails when a registered backend's `binEnv` variable is named in no doc (removing
  the codex sentence reddens it) and passes with the sentence present; the existing
  docs-commands tests (doctor check names, links) still pass.
- No source change: this is a docs-and-test change only.

### Split runAcpServer's handleRequest switch into a per-method handler module (planned 2026-12-07 by the organize role, which measured the shape and held it too large for one run; touches src/acp/acp-server.ts, new src/acp/acp-server-handlers.ts)

**Goal.** Give `tumwater acp`'s server a readable seam: today `runAcpServer`
(src/acp/acp-server.ts:195-665) is one ~470-line closure factory, and inside it
`handleRequest` (lines 324-612) is a ~290-line switch over the seven RPC methods with
`session/prompt` alone at ~100 lines (lines 501-601). The handler bodies close over
mutable state (`sessions`, `inPrompt`, `pendingCancels`), the resolved dependencies, and
the `server`'s `sendNotification`, so no method is nameable or testable on its own, and
every change to one method's behavior lands as an edit inside the same giant closure.
The cost is concrete: recent feature work (Paseo plugin parts 6/10 and 12/13, PLANS-DONE.md)
kept landing in this one function.

**Approach.**
- New `src/acp/acp-server-handlers.ts` exporting an `AcpServerCtx` interface — the
  resolved dependencies (resolveToplevel, readBranch, hasConfig, newSessionId, version,
  sessionOpen, controls), the mutable state (sessions, inPrompt, pendingCancels), and a
  `send(sessionId, update)` path wrapping `server.sendNotification` — plus the seven
  hoisted methods `handleInitialize`, `handleSessionNew`, `handleSessionResume`,
  `handleSessionSetConfigOption`, `handleSessionSetMode`, `handleSessionPrompt`,
  `handleSessionCancel`, each a module function taking `(ctx, args)` and returning the
  same value or throwing the same `RpcError` as today's case.
- Move the seven helper closures (sendUpdatesAfterResponse, commandContext, syncFromContext,
  sessionCardSink, sessionConfigOptions, attachFeed, startSessionTurn; lines 215-323)
  into the same module as module functions taking the ctx; wherever a body calls
  `server.sendNotification` directly, route it through `ctx.send`.
- `session/prompt`'s slash-command and attachment steps (the `/prompt <role>` resolution,
  the image-on-command refusal, the availability re-announce) hoist into named helpers
  beside `handleSessionPrompt`, keeping the case's own flow legible.
- `src/acp/acp-server.ts` keeps `agentInfo`/`agentCapabilities` and the module constants,
  and `runAcpServer` shrinks to wiring: resolve deps, build state and ctx, dispatch
  `handleRequest`/`handleNotify` to the handler module, and return the server. Dependency
  direction: acp-server.ts imports acp-server-handlers.ts, never the reverse (or the two
  modules cycle).

**Acceptance criteria.**
- The project's check passes; every existing test/acp-*.test.ts passes unchanged — this is
  a move, not a behavior change, and the tests drive the server over stdio.
- test/exports.test.ts passes: acp-server-handlers.ts exports only what
  acp-server.ts and the tests import.
- No function in src/acp/ exceeds ~80 lines after the move, and `grep -rn handleRequest`
  over source, tests and docs finds no stale reference.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
