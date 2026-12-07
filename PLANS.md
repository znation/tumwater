# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo plugin, part 1/13: `tumwater paseo status` and `tumwater paseo control` answer versioned JSON for the Paseo plugin — each checkout's team state, badges, usage and dashboard address, and the pause, resume, wake, stop and answer actions (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "The contract: `tumwater paseo`" and "Status at a glance"; touches src/paseo/paseo-contract.ts src/paseo/paseo-status.ts src/paseo/paseo-control.ts src/cli/cli-paseo.ts src/cli.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/paseo-status.test.ts test/paseo-control.test.ts test/cli-paseo.test.ts)

**Goal.** P1 and P3 of plans/paseo-plugin.md: the plugin decides nothing, so tumwater serves
everything it shows as JSON under a contract both sides pin. This part opens the command family
with the handshake, the per-checkout status the badges, usage meter and dashboard button read, and
the actions the Command Center and question cards run.

**Approach.**
- New `src/paseo/paseo-contract.ts`: `PASEO_CONTRACT = 1`, `SUPPORTED_PASEO_CONTRACTS = [1]`, and
  the shared flag check: a missing or unsupported `--contract` prints `{ "error": "contract",
  "asked", "supported", "tumwaterVersion" }` and exits 2. Every answer carries `contract`; errors
  are `{ contract, error, message }` JSON, never prose through `fail()`.
- New `src/paseo/paseo-status.ts`: a pure builder from a checkout's `StatusSnapshot`
  (src/status/status-data.ts `snapshot`), `teamLiveness` and the init check to the row in the
  plan's table — `state` (`none`, `uninitialized`, `running`, `restarting`, `elsewhere`, `down`),
  `elsewhere` `{ checkout, branch }`, `branch`, `paused`, `questions`, `mainRed` (the reading the
  dashboard's red-main alert uses), `budget { spentUsd, capUsd, resetsAt }`, `dashboardUrl` (null
  until part 5/13), `badges` and `usage`. Badges: one for the team state (tone `success` running,
  `warning` paused or restarting, `danger` down, `muted` elsewhere), one for red main (`danger`),
  one for open questions (`info`, the count), one for spend (`muted` below the 80% `budget_warning`
  threshold, `warning` from it, `danger` at the cap), each with an icon (a Lucide name) and an
  `accessibilityLabel`.
  Usage: a `usd` balance "Today's spend" (used, limit = cap, `resetsAt` = the end of the local day)
  and, when the team runs claude jobs and a subscription window is known, that window as a window
  with `usedPct` and `resetsAt`. A directory with no `tumwater.json` → `state: "none"` and nothing
  else read.
- New `src/paseo/paseo-control.ts`: `pause`, `resume`, `wake` (all roles), `stop` and `answer`
  (`--question <n> --decision <text>`) over the cores the dashboard uses (`pauseTeam`,
  `resumeTeam`, `requestWake`, the stop signal path `cmdStop` uses, `tryAnswerQuestion` +
  `wakeQuestionAsker`), answering `{ contract, ok, message }` with the same sentences the CLI
  prints.
  None may call a core that exits the process.
- New `src/cli/cli-paseo.ts` + the `paseo` dispatch row in src/cli.ts (lazily imported like `acp`;
  no ready-repo gate, since `status` answers `none` for any directory): `tumwater paseo status
  --contract <n> [--cwd <dir>]…` (no `--cwd` = the handshake `{ contract, tumwaterVersion,
  checkouts: [] }`) and `tumwater paseo control --contract <n> --cwd <dir> --action <a> …`. Flag
  specs, help text, docs/cli.md row (one line saying it is the Paseo plugin's interface).

**Acceptance criteria.**
- test/paseo-status.test.ts over temp checkouts: a directory with no `tumwater.json` answers
  `none`; an initialized checkout with no team answers `down`; a fake running orchestrator answers
  `running`; a lease held by another checkout answers `elsewhere` naming it; the paused marker sets
  `paused` and the paused badge; spend at 79%, 80% and 100% of the cap gives the spend badge
  tones `muted`, `warning`, `danger`; the usage balance's `used`/`limit` equal the snapshot's
  spend and cap.
- test/paseo-control.test.ts: each action changes the same marker or request file as its CLI
  command and answers `ok: true`; `answer` on a question number that does not exist answers
  `ok: false` with the core's sentence; `stop` with no team running answers `ok: false`.
- test/cli-paseo.test.ts: stdout is exactly one JSON value for each subcommand; `--contract 2`
  and a missing `--contract` exit 2 with the `contract` error; several `--cwd` give one row each in
  order.

### Paseo plugin, part 2/13: the `paseo-plugin/` package registers Tumwater as a Paseo provider with its version check and a contract handshake, and the suite checks its files without the Paseo SDK (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Setup" and "Building it in this repository"; requires Paseo plugin part 1/13 landed; touches paseo-plugin/paseo-plugin.json paseo-plugin/package.json paseo-plugin/package-lock.json paseo-plugin/tsconfig.json paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/tumwater-cli.ts paseo-plugin/server/provider.ts paseo-plugin/shared/contract.ts paseo-plugin/assets/provider.svg scripts/paseo-plugin-check.mjs package.json eslint.config.js test/paseo-plugin.test.ts)

**Goal.** P2, P3, P6: a separate package, `tumwater-paseo`, that installing in Paseo turns into the
Tumwater provider — no hand edit of `~/.paseo/config.json` — with its icon and an installation
section, and that refuses cleanly when tumwater is missing or speaks another contract.

**Approach.**
- `paseo-plugin/` from `paseo plugin init` (Paseo 0.18.2): `paseo-plugin.json` `{ "id":
  "tumwater", "name": "Tumwater", "description", "requirements": { "paseo": ">=0.18.2" },
  "media": [] }`; `package.json` `name` `tumwater-paseo`, `version` `0.1.0`, `description`,
  `license` MIT, `repository { type: git, url: git+https://github.com/znation/tumwater.git,
  directory: paseo-plugin }`, the scaffold's `files` (plus `assets/`), `scripts.typecheck`, and
  exactly the scaffold's devDependencies (`@getpaseo/plugin` 0.18.2, `@tanstack/react-query`,
  `@types/react`, `react`, `react-native`, `typescript`, `zod`), no dependencies; its lock; the
  scaffold's tsconfig. Remove the scaffold's greeting files.
- `shared/contract.ts`: `TUMWATER_CONTRACT = 1`. `server/tumwater-cli.ts`: the one helper that runs
  `tumwater paseo <cmd> --contract 1 …` with the SDK's `execCommand` (an argv array, never a
  shell string), parses stdout as JSON, and returns `{ ok: true, value }` or `{ ok: false,
  message }` for a missing binary, a non-zero exit (the JSON `message` when there is one) or bad
  JSON. Relative imports carry `.js`.
- `server/provider.ts`: `{ ...runAcpProvider({ id: "tumwater", label: "Tumwater", description,
  icon: "assets/provider.svg", command: ["tumwater", "acp"] }), installation }` with `installUrl`
  and `updateUrl` → the README's Install section on GitHub, `inspect` → `tumwater --version`,
  `checkForUpdates` → `npm view tumwater version --json` (`unknown` when npm fails); no `update`.
  `index.server.ts` registers it, then runs the handshake (`status` with no `--cwd`); on failure it
  logs one line naming the reason and what to update, and registers nothing else (later parts gate
  their registrations on the handshake). `index.client.tsx` registers nothing yet.
- `assets/provider.svg`: a simple neutral mark per Paseo's SVG icon rules (no scripts, no external
  references), in tumwater's teal accent; nothing that reads as another product's logo.
- Root: `npm run paseo-plugin:check` → `scripts/paseo-plugin-check.mjs` (`npm ci --ignore-scripts
  --prefix paseo-plugin` when `paseo-plugin/node_modules` is missing or older than its lock, then
  the plugin's `typecheck`, then the cross-platform audit of plans/paseo-plugin.md);
  eslint.config.js ignores `paseo-plugin/**`; PRINCIPLES.md's Budgets already records P6.
- test/paseo-plugin.test.ts (no SDK): manifest `id` and `requirements.paseo`; `files` covers every
  entry, `client/`, `server/`, `shared/` and `assets/`; no code module outside `client/`,
  `server/`, `shared/` and the two entries; server files import no `client/`, `react` or
  `react-native`; client files import no `server/` or `node:`; the DOM audit; `TUMWATER_CONTRACT`
  equals `PASEO_CONTRACT`; no `package.json` `dependencies`.

**Acceptance criteria.**
- `npm run paseo-plugin:check` passes in the role's worktree (it installs the plugin's dev
  dependencies on first use), and its audit fails on a planted `document.title` in a client file
  (shown in the test or by a scratch run reported in the summary).
- test/paseo-plugin.test.ts passes and fails, in its own fixture cases, on a client file importing
  `node:fs`, a server file importing `react`, a module at the package root, and a contract mismatch.
- `npm test` is unchanged in scope: tsconfig.json still includes only `src` and `test`.
- Hand step HP1 in plans/paseo-plugin.md is the operator's live check once this part lands.

### Paseo plugin, part 3/13: the plugin follows each remembered team checkout and pushes a Paseo notification whenever the team needs a human, through `tumwater paseo watch` and a `test-notify` path that checks the whole route (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Which checkouts the plugin watches" and "The watcher"; requires Paseo plugin part 1/13 and part 2/13 landed; touches src/paseo/paseo-watch.ts src/paseo/paseo-notify-line.ts src/events/event-notify.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/index.server.ts paseo-plugin/server/checkouts.ts paseo-plugin/server/watchers.ts paseo-plugin/shared/settings.ts test/paseo-watch.test.ts test/paseo-plugin.test.ts)

**Goal.** The plan's main gain: the phone hears about a posted question, a red main, the budget
cap or the team going down even while Paseo has the Tumwater agent closed and no app is open.

**Approach.**
- New `src/paseo/paseo-notify-line.ts`: a pure map from a `HarnessEvent` whose type is in
  `NOTIFY_EVENT_TYPES` (src/events/event-notify.ts), or `paseo_notify_test`, to `{ type, title,
  body, key }`: title `Tumwater · <project>: <what>` (≤ 160 chars), body the line `tumwater logs`
  renders for it (`formatEvent`), cut to 500 chars on a word boundary, key `<type>:<toplevel
  hash>:<ts>`. Move the per-type gap (`NOTIFY_MIN_GAP_MS`, newest held event plus the count) into
  a pure helper the orchestrator's notifier and this watcher both call, so the two cannot drift.
- New `src/paseo/paseo-watch.ts` + `tumwater paseo watch --contract <n> --cwd <dir> [--since
  <iso>]`: follows the checkout's events log with `followFile` from its end (or replays events
  newer than `--since`, at most 24 h back and at most 20 lines, then one summary line naming the
  rest), writes one JSON line per notify-worthy event and a `{ kind: "cursor", ts }` line at most
  once a minute, and exits 0 on stdin EOF, SIGTERM, or the checkout's `tumwater.json` going away.
  `tumwater paseo test-notify --contract <n> --cwd <dir>` appends one `paseo_notify_test` event.
- Plugin: `shared/settings.ts` defines the host-scoped `checkouts` document (version 1, `{ cwd,
  workspaceId?, tumwaterAgentIds, lastTs? }[]`, default `[]`). `server/checkouts.ts` adds a
  checkout from `agent.open.before` (never awaiting anything slow, returning `undefined` so the
  request is unchanged) and `workspace.create.after` when `tumwater paseo status` says its state is
  not `none`, records Tumwater agent ids, and drops checkouts whose state turns `none`.
  `server/watchers.ts` keeps one `spawnProcess` child per watched checkout (stdin piped), restarts
  it 5 s → 5 min on repeated failure, records each `cursor` as `lastTs`, sends each `notify` line
  with `server.notifications.send` (`open`: the checkout's latest Tumwater agent, else its
  workspace), and stops every child in the plugin's cleanup with `terminateProcess`.

**Acceptance criteria.**
- test/paseo-watch.test.ts: each `NOTIFY_EVENT_TYPES` event appended to a temp events log yields
  one `notify` line with a title ≤ 160 and body ≤ 500 chars; a non-listed event yields none; two
  `merge_failed` within the gap yield one line now and one held line carrying the count, exactly as
  the orchestrator's notifier pages them; `--since` replays only newer events and caps at 20 plus a
  summary; closing stdin ends the process with code 0; `test-notify` makes the running watcher emit
  a `paseo_notify_test` line.
- The orchestrator's notify tests still pass unchanged (the gap helper moved, its behavior did not).
- `npm run paseo-plugin:check` and test/paseo-plugin.test.ts pass.

### Paseo plugin, part 4/13: each Paseo workspace holding a team shows its team state, red main, open questions and spend as row badges, and Paseo's Usage view shows the day's spend against the cap (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1/13, part 2/13 and part 3/13 landed; touches paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/status.ts paseo-plugin/server/usage.ts paseo-plugin/shared/status.ts paseo-plugin/client/badges.tsx test/paseo-plugin.test.ts)

**Goal.** See every team's state from Paseo's sidebar and its spend in the Usage view, without
opening a chat.

**Approach.**
- `shared/status.ts`: the RPC `tumwater.status` (`defineRpc`, input `{ cwds: string[] }`, output
  the rows of `tumwater paseo status`, schema mirroring part 1/13's JSON).
- `server/status.ts`: one `tumwater paseo status` call for all the cwds asked, through
  `server/tumwater-cli.ts`.
- `client/badges.tsx` + `addWorkspaceRowBadgeItem({ id: "tumwater", title: "Tumwater", icon,
  Component })`: each row reads its workspace's directory (`useWorkspace`), all rows share one
  React Query keyed on the set of directories (`refetchInterval` 10 s), a row with state `none`
  renders `null`, otherwise one `WorkspaceRowBadge` per `badges` entry as tumwater sent it.
  React Native only; colors from `theme.colors`.
- `server/usage.ts` + `registerUsageSource({ id: "tumwater", label: "Tumwater", provider:
  "tumwater", providers: ["tumwater"], input: z.object({ cwd: z.string() }) })`: global discovery
  → one account per remembered checkout (part 3/13's document) with a team; session discovery →
  the session's own checkout; `fetch` → that row's `usage` as an `available` report, or
  `unavailable`/`error` with tumwater's message.

**Acceptance criteria.**
- `npm run paseo-plugin:check` passes (the badge component passes the DOM audit).
- test/paseo-plugin.test.ts: the `tumwater.status` output schema's keys equal the keys
  src/paseo/paseo-status.ts emits (read from a part 1/13 fixture), so the two cannot drift.
- Hand step HP2 covers the live look on desktop and phone.

### Paseo plugin, part 5/13: Paseo's Command Center pauses, resumes, wakes and stops a workspace's team and sends a test notification, and a desktop header button opens the team's dashboard (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1/13, part 2/13 and part 4/13 landed; touches src/gui/gui-server.ts src/paths.ts src/paseo/paseo-status.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/control.ts paseo-plugin/shared/control.ts paseo-plugin/client/commands.tsx paseo-plugin/client/dashboard-button.tsx test/gui-address.test.ts test/paseo-status.test.ts)

**Goal.** The team's controls from anywhere in Paseo (Cmd+K), and the existing dashboard one click
away on desktop.

**Approach.**
- tumwater: the dashboard server writes `.tumwater/state/gui.json` `{ host, port, token: boolean,
  pid }` once it listens and removes it when it closes (a stale file whose pid is gone reads as no
  dashboard). `paseo-status.ts` sets `dashboardUrl` to `http://127.0.0.1:<port>/` only for a
  loopback bind without a token; otherwise `null`.
- Plugin: `shared/control.ts` RPC `tumwater.control({ cwd, action })` → `tumwater paseo control`
  (part 1/13) or, for `test-notify`, `tumwater paseo test-notify`. `client/commands.tsx`:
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

### Paseo plugin, part 6/13: `tumwater acp` sends its cards as structured `_tumwater/card` notifications to a client that asks for them, and keeps its standard tool cards for every other client (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Cards"; requires Paseo ACP part 7/10, part 8/10 and part 9/10 landed; touches src/acp/acp-cards.ts src/acp/acp-feed.ts src/acp/acp-turn.ts src/acp/acp-run-stream.ts src/acp/acp-server.ts src/acp/acp-session-open.ts test/acp-cards.test.ts)

**Goal.** Let the plugin draw merges, runs, the queued prompt, the review gate, team state and
questions as their own cards, from structured data rather than titles, without changing what a
plain ACP client sees.

**Approach.**
- New `src/acp/acp-cards.ts`: the card builders for the kinds in plans/paseo-plugin.md's table
  (`tumwater-prompt`, `tumwater-run`, `tumwater-review`, `tumwater-merge`, `tumwater-team`,
  `tumwater-question`, all version 1), each `{ id, kind, version, data }` with `id` equal to the
  `toolCallId` the session already uses for the same item, and the emitter that sends ACP
  extension notification `_tumwater/card` `{ sessionId, card }`.
- `session/new` and `session/load` record `_meta["tumwater.cards"] === 1` on the session. When set,
  every place that sends a `tool_call`/`tool_call_update` for one of those items (the feed, the
  prompt turn, the run stream's gate card, question announcements) sends the card instead; agent
  message chunks, thoughts and the run stream's own tool calls are unchanged. When not set, output
  is byte-identical to today's.

**Acceptance criteria.**
- test/acp-cards.test.ts: a session opened with the `_meta` flag gets `_tumwater/card` frames, and
  no `tool_call` frames, for a merge, a problem run end, a queued → taken → done prompt, a gate
  segment and a new question, each with the documented `data` and a stable `id` across updates;
  the same script without the flag produces exactly the frames it produced before this part
  (snapshot of the existing tests' frames).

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

### Paseo plugin, part 8/13: while Paseo has a Tumwater agent closed, the plugin keeps appending the team's merges, failed runs, state changes and new questions to that agent's timeline (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "The timeline while the agent is closed"; requires Paseo plugin part 3/13 and part 7/13 landed; touches src/paseo/paseo-watch.ts src/acp/acp-feed.ts src/acp/acp-cards.ts paseo-plugin/server/watchers.ts paseo-plugin/server/checkouts.ts paseo-plugin/index.server.ts test/paseo-watch.test.ts)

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

### Paseo plugin, part 9/13: a new Paseo worktree of a repository whose `tumwater.json` is gitignored gets a copy of it from the checkout it was made from (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Setup"; requires Paseo plugin part 2/13 landed; touches src/paseo/paseo-worktree.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/index.server.ts paseo-plugin/server/worktree.ts test/paseo-worktree.test.ts)

**Goal.** ACP D10's `/init --copy` and the `.worktreeinclude` advice become unnecessary for
worktrees Paseo creates once the plugin is installed.

**Approach.**
- New `src/paseo/paseo-worktree.ts` + `tumwater paseo worktree-created --contract <n> --source
  <dir> --worktree <dir>`: copies `tumwater.json` from the source checkout's toplevel when the
  source has one, the worktree has none, and `git check-ignore` says it is ignored in the
  worktree; answers `{ contract, copied }` or `{ contract, copied: [], reason }` (`no-config`,
  `exists`, `tracked`). Never overwrites.
- Plugin `server/worktree.ts`: `addHook("worktree.create.after", …)` runs it with the payload's
  `worktree.sourceCheckout` and `worktree.path`, logs a failure, and never throws (a failed copy
  must not fail Paseo's worktree).

**Acceptance criteria.**
- test/paseo-worktree.test.ts with real git worktrees in a temp repository: an ignored config is
  copied; a tracked one, an existing one and a source with none are each left alone with their
  `reason`; the copy's bytes equal the source's.
- `npm run paseo-plugin:check` passes.

### Paseo plugin, part 10/13: Claude Code, Codex and other agents opened in Paseo on a team's repository are told the team is there and get tools to read its status and questions and to file bugs and plans (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Other agents in the same repository"; requires Paseo plugin part 3/13 landed; touches src/paseo/paseo-context.ts src/paseo/paseo-tools.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/server/checkouts.ts paseo-plugin/server/agent-tools.ts paseo-plugin/index.server.ts test/paseo-context.test.ts test/paseo-tools.test.ts test/paseo-plugin.test.ts)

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

### Paseo plugin, part 11/13: any Paseo agent's prompt can attach a tumwater run transcript, plan, bug or question found by search (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Attachments"; requires Paseo plugin part 3/13 landed; touches src/paseo/paseo-search.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/shared/attachments.ts paseo-plugin/server/attachments.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx test/paseo-search.test.ts)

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

### Paseo plugin, part 12/13: the Tumwater agent's composer offers a "send to" picker, so a plain message goes to the director or to the role picked, in any ACP client (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "The role picker"; requires Paseo plugin part 6/13 landed; touches src/acp/acp-session-open.ts src/acp/acp-server.ts src/acp/acp-turn.ts src/acp/acp-config-options.ts test/acp-send-to.test.ts)

**Goal.** Picking a role from a list on the phone instead of typing `/prompt <role> …`.

**Approach.**
- New `src/acp/acp-config-options.ts` holding both session config options: the existing `feed`
  select (moved, unchanged) and `send to`, a select of `director` and the enabled roles from
  `tumwater.json`, default `director`, kept per session (and in part 9/10's session state).
- A plain-text prompt goes to the selected role's queue through the same path `/prompt <role>`
  uses (part 8/10); `/prompt <role>` still overrides for one message. A role disabled or removed
  while selected falls back to `director` with one agent message, and `config_option_update`
  re-sends the choices whenever the enabled roles change.

**Acceptance criteria.**
- test/acp-send-to.test.ts: `session/new` advertises both options; `session/set_config_option`
  to a role then a plain message queues it for that role and the turn follows that role's run;
  disabling the role sends a `config_option_update` and the next message goes to the director;
  `feed` behaves exactly as before.

### Paseo plugin, part 13/13: the plugin's registry listing (OVERVIEW.md), docs/paseo.md's plugin section and the README tell a tumwater user how to install and use it (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Publishing (P2, P3, P7)" and "Hand steps"; requires Paseo plugin part 3/13, part 4/13, part 5/13, part 7/13, part 8/13, part 9/13, part 10/13, part 11/13, part 12/13 and Paseo ACP part 10/10 landed; touches paseo-plugin/OVERVIEW.md paseo-plugin/package.json paseo-plugin/paseo-plugin.json docs/paseo.md README.md test/paseo-plugin.test.ts)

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

### `tumwater logs --start-log` reads the detached team's start log — the raw stdout/stderr a backgrounded `tumwater start` appends to `.tumwater/log/start.log` — verbatim, follows it, and filters it with `--grep`, and the detach confirmation points at the follow command (planned 2026-12-06 by the plan role; independent of the waiting Paseo ACP parts (src/acp/) — part 4a's opening message reads the log's tail inside the ACP session, not through any CLI view — and of the two team-lease status entries (src/status/, src/ui/status-render.ts, src/ui/team-alert-tail.ts, src/ui/team-alerts.ts, src/ui/status-payload.ts): none names src/cli/cli-log-commands.ts, the `logs` flag specs, the `logs` help stanza, or the detach confirmation; touches src/cli/cli-log-commands.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts src/cli/cli-start.ts docs/cli.md test/cli-logs-start-log.test.ts test/start-detach.test.ts) — done 2026-12-07 by the feature role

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
