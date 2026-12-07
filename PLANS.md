# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo plugin, part 1a/13: `tumwater paseo status` answers versioned JSON for the Paseo plugin — each checkout's team state, badges, usage and dashboard address (planned 2026-12-07 by the operator at the user's direction, split 2026-12-07 by the plan role from part 1/13 which was too large for one run; design in plans/paseo-plugin.md "The contract: `tumwater paseo`" and "Status at a glance"; touches src/paseo/paseo-contract.ts src/paseo/paseo-status.ts src/cli/cli-paseo.ts src/cli.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/paseo-status.test.ts test/cli-paseo.test.ts)

**Goal.** P1 and the status half of P3 of plans/paseo-plugin.md: the plugin decides nothing, so
tumwater serves everything it shows as JSON under a contract both sides pin. This part opens the
command family with the handshake and the per-checkout status the badges, usage meter and
dashboard button read. An exploring run already mapped the cores (`snapshot`/`teamLiveness`,
`BUDGET_WARNING_FRACTION`, `repoToplevel`, `packageVersion`): write the modules against them
directly, not re-explore.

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
- New `src/cli/cli-paseo.ts` + the `paseo` dispatch row in src/cli.ts (lazily imported like `acp`;
  no ready-repo gate, since `status` answers `none` for any directory): `tumwater paseo status
  --contract <n> [--cwd <dir>]…` (no `--cwd` = the handshake `{ contract, tumwaterVersion,
  checkouts: [] }`). Flag specs, help text, docs/cli.md row (one line saying it is the Paseo
  plugin's interface). Part 1b/13 adds the `control` subcommand to the same file.

**Acceptance criteria.**
- test/paseo-status.test.ts over temp checkouts: a directory with no `tumwater.json` answers
  `none`; an initialized checkout with no team answers `down`; a fake running orchestrator answers
  `running`; a lease held by another checkout answers `elsewhere` naming it; the paused marker sets
  `paused` and the paused badge; spend at 79%, 80% and 100% of the cap gives the spend badge
  tones `muted`, `warning`, `danger`; the usage balance's `used`/`limit` equal the snapshot's
  spend and cap.
- test/cli-paseo.test.ts: stdout is exactly one JSON value for `status`; `--contract 2`
  and a missing `--contract` exit 2 with the `contract` error; several `--cwd` give one row each in
  order.

### Paseo plugin, part 1b/13: `tumwater paseo control` runs the pause, resume, wake, stop and answer actions over the contract and answers `{ contract, ok, message }` JSON (planned 2026-12-07 by the operator at the user's direction, split 2026-12-07 by the plan role from part 1/13; requires Paseo plugin part 1a/13 landed; design in plans/paseo-plugin.md "The contract: `tumwater paseo`"; touches src/paseo/paseo-control.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/paseo-control.test.ts test/cli-paseo.test.ts)

**Goal.** The actions half of P3 of plans/paseo-plugin.md: the pause, resume, wake, stop and
answer controls the Command Center and question cards run, served as JSON over the contract
part 1a/13 opened. An exploring run already mapped the cores (`pauseTeam`, `resumeTeam`,
`requestWake`, the stop signal path `cmdStop` uses, `tryAnswerQuestion` + `wakeQuestionAsker`):
write against them directly, not re-explore.

**Approach.**
- New `src/paseo/paseo-control.ts`: `pause`, `resume`, `wake` (all roles), `stop` and `answer`
  (`--question <n> --decision <text>`) over the cores the dashboard uses (`pauseTeam`,
  `resumeTeam`, `requestWake`, the stop signal path `cmdStop` uses, `tryAnswerQuestion` +
  `wakeQuestionAsker`), answering `{ contract, ok, message }` with the same sentences the CLI
  prints.
  None may call a core that exits the process.
- `tumwater paseo control --contract <n> --cwd <dir> --action <a> …` in the cli-paseo.ts part
  1a/13 created: flag specs, help text, and the docs/cli.md row extended.

**Acceptance criteria.**
- test/paseo-control.test.ts: each action changes the same marker or request file as its CLI
  command and answers `ok: true`; `answer` on a question number that does not exist answers
  `ok: false` with the core's sentence; `stop` with no team running answers `ok: false`.
- test/cli-paseo.test.ts: `control` prints exactly one JSON value; a bad or missing `--action`
  answers the contract's `{ contract, error, message }` error JSON and exits non-zero.

### Paseo plugin, part 2/13: the `paseo-plugin/` package registers Tumwater as a Paseo provider with its version check and a contract handshake, and the suite checks its files without the Paseo SDK (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Setup" and "Building it in this repository"; requires Paseo plugin part 1a/13 landed; touches paseo-plugin/paseo-plugin.json paseo-plugin/package.json paseo-plugin/package-lock.json paseo-plugin/tsconfig.json paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/tumwater-cli.ts paseo-plugin/server/provider.ts paseo-plugin/shared/contract.ts paseo-plugin/assets/provider.svg scripts/paseo-plugin-check.mjs package.json eslint.config.js test/paseo-plugin.test.ts)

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

### Paseo plugin, part 3/13: the plugin follows each remembered team checkout and pushes a Paseo notification whenever the team needs a human, through `tumwater paseo watch` and a `test-notify` path that checks the whole route (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Which checkouts the plugin watches" and "The watcher"; requires Paseo plugin part 1a/13 and part 2/13 landed; touches src/paseo/paseo-watch.ts src/paseo/paseo-notify-line.ts src/events/event-notify.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/index.server.ts paseo-plugin/server/checkouts.ts paseo-plugin/server/watchers.ts paseo-plugin/shared/settings.ts test/paseo-watch.test.ts test/paseo-plugin.test.ts)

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

### Paseo plugin, part 4/13: each Paseo workspace holding a team shows its team state, red main, open questions and spend as row badges, and Paseo's Usage view shows the day's spend against the cap (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1a/13, part 2/13 and part 3/13 landed; touches paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/status.ts paseo-plugin/server/usage.ts paseo-plugin/shared/status.ts paseo-plugin/client/badges.tsx test/paseo-plugin.test.ts)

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
  → one account per remembered checkout (part 3/13's document) with a team; session discovery →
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

### The README's "Default models by backend" table is pinned to what `routeModel` answers — a docs-parity test compares every backend row's three tier cells against the code's defaults, and the two default-less backends against supplying none (planned 2026-12-07 by the plan role; anchors README.md "Default models by backend" table and src/config/config-model-selector.ts `routeModel`/`BACKEND_DEFAULT_MODELS`; touches test/docs-model-defaults.test.ts)

**Goal.** The README's tier-default table and the code that applies those defaults cannot drift:
when `routeModel` starts answering a different model for a backend tier — or a backend gains tier
defaults it the table does not show — the suite fails and names the cell.

**Approach.**
- New `test/docs-model-defaults.test.ts`, following test/docs-links.test.ts's repo-root pattern
  (`fileURLToPath(new URL("../../", import.meta.url))`): read README.md and extract the markdown
  table under the `**Default models by backend:**` paragraph (header `| backend | small | default |
  strong |`).
- For the `claude` and `codex` rows: parse the backtick-quoted model id from each of the three tier
  cells and assert it equals `routeModel(undefined, undefined, <backend>, <tier>).model` — the same
  exported function the config resolution uses, so the test pins README against the code path,
  not a copy of the table.
- For the `pi` and `opencode` rows: assert `routeModel(undefined, undefined, <backend>, <tier>).model`
  is `undefined` and that all three cells in the row carry no backtick-quoted id — pinning the
  README's claim that these two backends supply no tier defaults of their own.
- Failure messages name the backend, the tier, the README cell text and the `routeModel` value.

**Files touched.** test/docs-model-defaults.test.ts (new). README.md and
src/config/config-model-selector.ts are expected untouched — the table matches the code today
(`claude`: haiku-5-5/haiku-5-5/opus-5-5; `codex`: gpt-6-luna/gpt-6-luna/gpt-6.2-sol); if the test
exposes a mismatch, fix whichever side the design records support.

**Acceptance criteria.**
- After the build, `node dist/test/test-runner.js docs-model-defaults` passes on this tree.
- Editing any claude or codex table cell to a different model id fails the test with a message
  naming that backend, that tier, the README value and the `routeModel` value; adding a backtick id
  to a pi or opencode cell likewise fails it.
- The test pins only the README↔code parity; the existing routeModel behavior tests in
  test/config-model-selector.test.ts stay as they are.

### The budget badge quoted in docs/backends.md carries the label `budgetBadge` actually emits — the stale `fallback:` wording becomes `over-cap model:`, and a docs-parity test pins the quoted fragment against `budgetBadge`'s output (planned 2026-12-07 by the plan role; anchors docs/backends.md "How the config points at it" badge quote, src/ui/badges.ts `budgetBadge`/`fallbackDisplayPair`; touches docs/backends.md test/docs-budget-badge.test.ts)

**Goal.** The one budget-badge fragment the docs quote cannot drift from the badge the header
prints: a rename or reformat of `budgetBadge`'s over-cap wording fails the suite and names the
docs file.

**Approach.**
- docs/backends.md ("How the config points at it", the `teamModelsFree()` paragraph): the quoted
  badge `· budget: $10.02/$10 today · fallback: <model> (cost n/a)` is the pre-rename wording —
  `budgetBadge` (src/ui/badges.ts) has emitted ` · over-cap model: <pair> (cost n/a)` for the
  engaged fallback since commit 2f98d385b ("Use glossary wording in status table, header badges and
  alerts"), and docs/glossary.md already records "over-cap model" as the current term (its
  "budget fallback" row lists `over-cap model`). Change the quoted fragment to
  `· budget: $10.02/$10 today · over-cap model: <model> (cost n/a)`.
- New `test/docs-budget-badge.test.ts` (node:test): read docs/backends.md, extract the backtick-
  quoted fragment that starts `· budget:` and ends `(cost n/a)`, and assert it equals the output of
  `budgetBadge({ spentUsd: 10.02, capUsd: 10, capHitAt: null, free: false, fallback: { model: "<model>" } })`
  with the badge's leading ` · ` separator removed — the fixture's display pair renders as
  `<model>` via `fallbackDisplayPair`, the cap stays bare (`$10`) because whole-dollar caps do, and
  the expected strings come from the badge's own documented formatting rules, not from running the
  code. A missing or second `· budget:` fragment in the doc fails with the file named.
- Failure message names the docs line and both the quoted and the emitted fragment, so a future
  badge rename points straight at the stale quote.

**Files touched.** docs/backends.md, test/docs-budget-badge.test.ts (new). src/ui/badges.ts and
the existing badge behavior tests in test/badges.test.ts are untouched — this pins the docs to the
badge as it stands.

**Acceptance criteria.**
- After the build, `node dist/test/test-runner.js docs-budget-badge` passes on this tree.
- Changing the quoted label back to `fallback: <model>` (or rewording `budgetBadge`'s over-cap
  fragment without updating the doc) fails the test with a message naming docs/backends.md, the
  quoted fragment and the emitted one.
- docs/backends.md is the only doc that quotes a `· budget:` badge fragment today (grep of
  README.md and docs/*.md), so the test scans only that file; if a second quoting doc appears, the
  implementer extends the scan rather than dropping the check.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
