# Paseo plugin — what the Tumwater agent cannot do over ACP alone

Planned 2026-12-07 · requested by user ("go with all your recommendations") after an operator
session weighed what a Paseo plugin adds on top of plans/paseo-acp.md · audited against main
`8e00c4d0e` · Paseo facts read from the 0.18.2 plugin SDK's own type declarations
(`@getpaseo/plugin`, `@getpaseo/client`, `@getpaseo/protocol` 0.18.2, the version installed here),
the scaffold `paseo plugin init` writes, and the public plugin docs (paseo.sh/docs/plugins, which
describe 0.20) · registry policy from github.com/getpaseo/plugins REVIEW.md.

## Goal

plans/paseo-acp.md makes the team one Paseo agent: a chat that takes prompts and shows the team's
activity while Paseo keeps the `tumwater acp` process running. Its own "Not in v1" list names what
a plugin would add. This plan builds that plugin, and builds it so any tumwater user can install it
from Paseo's plugin registry:

- **An always-on watcher.** Paseo closes an idle ACP agent after an hour; from then on the chat sees
  nothing until the user comes back. A plugin's server code runs whenever the Paseo daemon runs,
  with or without an app connected. It follows the team and pushes a phone notification when the
  team needs a human (a posted question, main red, the budget cap, the team down…), and keeps the
  Tumwater agent's timeline filling while its runtime is closed.
- **Status at a glance.** A badge under each workspace that holds a team, the day's spend against
  `maxDailyCostUsd` in Paseo's Usage view, and Command Center actions (pause, resume, wake, stop,
  open the dashboard) without opening the chat.
- **Real cards.** Merges, runs, the queued prompt, the review gate and questions drawn as their own
  cards, with an inline Answer on a question.
- **Setup without hand edits.** Installing the plugin adds the Tumwater provider with its icon and
  version check, so nobody edits `~/.paseo/config.json`; a new Paseo worktree of a repository whose
  `tumwater.json` is gitignored gets a copy of it.
- **A bridge to the operator's other agents.** Claude Code, Codex or pi agents opened in Paseo on a
  team's repository learn that the team is there and get tools to read its status and file bugs and
  plans; any agent's prompt can attach a run transcript, plan, bug or question.
- **A role picker.** The Tumwater agent's composer gets a "send to" select (director or a role), as
  an ACP config option, so it works in any ACP client, plugin or not.

## Decisions (2026-12-07)

The user accepted the operator session's recommendations as a whole. Recorded here so the parts
need not re-argue them:

| # | Decision |
| --- | --- |
| P1 | **Thin plugin, thick CLI.** Every decision (what is notification-worthy, its wording, a badge's tone, the usage numbers, the system prompt for other agents, a tool's reply) lives in tumwater under `src/paseo/`, compiled and tested by the normal suite, and is served as JSON by a `tumwater paseo` command family. The plugin passes that JSON to Paseo's APIs and decides nothing. The plain ACP agent keeps working without the plugin (plugins off, Zed, older Paseo). |
| P2 | **A separate npm package, `tumwater-paseo`, built from `paseo-plugin/` in this repository.** Not shipped inside the `tumwater` package (its `files` stays `dist/src`…): every tumwater release would otherwise put the whole CLI through registry review again. Listed in the registry from the public GitHub repository, so the listing owner is the repository's owner. |
| P3 | **A versioned contract between the two.** `tumwater paseo` answers only a `--contract <n>` it supports, and every answer carries `contract`. The plugin pins the contract it speaks; a mismatch names which side to update. Versions of the two packages move independently. |
| P4 | **Target Paseo 0.18.2** (`requirements.paseo` `>=0.18.2`, the version installed here). Features the 0.20 docs describe but 0.18.2's SDK lacks wait (see "Later"). |
| P5 | **One opinionated default, no plugin settings screen.** The bridge to other agents is on in every checkout that has a `tumwater.json`; there is no toggle until someone asks for one (PRINCIPLES.md "Ship one opinionated default before adding a knob"). The plugin keeps one host-scoped settings document, but only as its own state (remembered checkouts), never shown. |
| P6 | **The plugin's own dev dependencies are a user decision recorded in PRINCIPLES.md Budgets.** tumwater's own dependency counts do not change: the plugin package's devDependencies (the Paseo plugin SDK and the libraries Paseo supplies at runtime) install only under `paseo-plugin/`, and the published plugin has no runtime dependencies. |
| P7 | **Publishing is the operator's.** The team writes and checks the plugin; `npm publish`, the registry submission and the screenshots are hand steps (below), done only after a tumwater release ships the contract. |

## Paseo facts the design rests on (0.18.2 SDK types unless marked)

1. **Server context.** `server.registerProvider`, `registerUsageSource`, `registerSettings`,
   `handle` (RPCs and subscriptions), `addHook`, `notifications`. There is no Paseo client handle
   at the top level: hook handlers get `{ paseo, signal }` (`PluginHookContext`), RPC handlers
   `{ paseo }` (`PluginHandlerContext`), agent tools `{ agent, paseo, signal }`. Server code runs
   in a daemon subprocess while the plugin is enabled, with no app connected.
2. **ACP adapter.** `runAcpProvider({ id, label, description?, icon?, acpOptions?, transformers?,
   command })` owns the ACP process and maps it to Paseo. `AcpTransformer` offers `sessionOpen`
   (adds fields to `session/new`/`session/load` `_meta`), `notification` (maps an ACP notification
   to `{ type: "timeline", item }`, `commands`, `config` or `notice`), `toolCall`, `command`,
   `config`, `discover`, `configure`. **0.18.2 has no `turnEnd`** (the 0.20 docs' way to fail a
   turn) and no `installation` in the ACP options type; `installation` is a `ProviderRegistration`
   member (docs: Paseo 0.17), added beside the spread `runAcpProvider()` result.
3. **Timeline items.** A provider or a transformer may emit a `{ type: "plugin", id, pluginId,
   kind, version, data }` item; a client `addTimelineRenderer({ kind, version, schema, Component })`
   draws it; reusing an `id` replaces the row. From the daemon, `paseo.agents.ref(id).timeline
   .append({ type: "plugin", id, kind, version, data })` (data ≤ 64 KiB) adds a row to an agent's
   canonical history. An ACP tool call of a non-standard kind reaches the client as a `tool_call`
   item whose `detail` is `{ type: "unknown", input, output }`.
4. **Hooks.** `worktree.create.after` (waits) → `{ worktree: { path, branch, sourceCheckout } }`.
   `agent.open.before` (waits) → `{ request: { agentId, workspaceId, provider, cwd, reason,
   purpose, background, appendSystemPrompt?, tools, env, mcpServers, … } }`, returning a complete
   request.
   `agent.close.after`, `agent.create.after`, `workspace.create.after` (`workspace.cwd`) notify
   only. A waiting hook that throws, returns invalid data or runs over 30 s fails the operation.
5. **Agent tools.** `defineAgentTool({ name, title?, description, input: <zod>, execute(input,
   { agent, paseo, signal }) })` → `{ text?, structuredContent?, isError? }`.
6. **Usage.** `registerUsageSource({ id, label, icon?, provider?, providers?, input,
   discover(scope), fetch(input) })`; a report holds `windows` (`usedPct`, `resetsAt`, …),
   `balances` (`{ id, label, used, remaining, limit, unit: "usd", resetsAt, tone }`) and
   `details`. Fetches share a five-minute cache and a 20 s deadline.
7. **Notifications** (docs: Paseo 0.18). `server.notifications.send({ title ≤ 160, body ≤ 500,
   key?, open?: { type: "agent", agentId } | { type: "workspace", workspaceId } | { type: "screen",
   … }, data? })`. The same `key` within 60 s is dropped; each plugin gets a burst of 10, then one
   per 6 s. Users can mute a plugin's notifications. Sent to the active client, or as a mobile push
   when the user is away.
8. **Client registrations present in 0.18.2:** `addWorkspaceRowBadgeItem`, `addCommandCenterItem`,
   `addHeaderButton`, `addAttachmentSource`, `addTimelineTransformer`, `addTimelineRenderer`,
   `onNotificationOpen`. Client code is React Native (desktop, web, iOS, Android): no DOM, colors
   from `theme.colors`. `navigation.openBrowser` (an in-app browser tab) exists on desktop only.
9. **Persisted state.** `registerSettings(defineSettings({ id, scope: "host", version, schema }))`
   returns a handle with `read()`, `subscribe()` and `save(values, revision)`; values survive daemon
   restarts, plugin reloads and updates.
10. **Packaging.** `paseo plugin init` for 0.18.2 writes devDependencies `@getpaseo/plugin` 0.18.2,
    `@tanstack/react-query` ^5.90.11, `@types/react` ~19.2.0, `react` 19.1.0, `react-native` 0.81.5
    (about 75 MB unpacked), `typescript` ^5.9.3, `zod` ^4.4.3, and a `tsconfig.json` with
    `moduleResolution: "Bundler"` and `jsx: "react-jsx"`. Paseo compiles the TypeScript itself; a
    plugin that imports only the libraries Paseo supplies needs no lockfile to be listed.
11. **Plugins are off by default.** A daemon runs plugins only with `pluginsEnabled: true` in its
    `config.json` (unset on the operator's daemon today).
12. **Registry** (docs and REVIEW.md). Sources: a public npm package or a public GitHub folder.
    The reviewer reads the artifact without running it, checks locks, data access and execution,
    and pins the approved version; npm releases get automatic bump PRs. The listing needs an
    `OVERVIEW.md` (purpose, setup, data access; no install commands — the validator rejects
    `paseo plugin add`, `npm install`, `npm i`) and, for visual plugins, a PNG/JPG/WebP/GIF
    screenshot captured with Paseo in English. Users install with `paseo plugin add owner/slug`.

## Facts about tumwater the design rests on

- **Public and on npm.** github.com/znation/tumwater (MIT) and the npm package `tumwater`
  (0.15.0 at planning). `engines.os` is darwin and linux only.
- **The needs-a-human list exists.** `NOTIFY_EVENT_TYPES` in src/events/event-notify.ts is the
  curated allowlist the `notify` hook pages on (budget warning/pause, role cap, subscription window,
  role streak pause, disk low, main red, remote CI failed, merge failed, restart blocked, question
  posted, entry refused, supervisor exit), with a per-type 60 s gap (`NOTIFY_MIN_GAP_MS`). The
  notifier runs inside the orchestrator on its in-process event feed; `supervisor_exit` is paged by
  the supervisor. The plugin's watcher applies the same list to `log/events.jsonl` instead.
- **Status is already a JSON snapshot.** `tumwater status --json` is a `StatusSnapshot`
  (src/status/status-types.ts): liveness, `paused`, `pausedRoles`, `questions`, the budget's
  `spentUsd`/`capUsd`, roles. The dashboard's team alerts (src/ui/team-alerts.ts and siblings) read
  the same snapshot.
- **The ACP feed already classifies events** (src/acp/acp-feed.ts, part 4b of the ACP series):
  team state changes, merges, problem run ends, director runs, by `feed` level.
- **The dashboard records no address.** `tumwater gui` and `tumwater start --gui` bind 127.0.0.1 by
  default (`--port`, `--all-interfaces`, `--token`); nothing writes the bound port where another
  process can read it.
- **The suite sees only `src/` and `test/`.** tsconfig.json includes `src/**/*.ts` and
  `test/**/*.ts`; eslint's type-aware block applies to the same globs; the test runner runs the
  compiled `dist/test`. A `paseo-plugin/` folder is outside all three, so its TypeScript is checked
  only by its own `tsconfig.json`.
- **Team worktrees have no node_modules of their own**; they resolve from the primary checkout's
  root `node_modules`. A nested `paseo-plugin/node_modules` is per checkout and gitignored (the
  root `.gitignore`'s `node_modules` matches at any depth).

## Design

### Shape

```
Paseo daemon ─┬─ provider "tumwater" (runAcpProvider) ──stdio ACP── tumwater acp (plans/paseo-acp.md)
              │      transformers: sessionOpen asks for cards; notification → plugin timeline items
              └─ plugin server (paseo-plugin/index.server.ts)
                     ├─ execs `tumwater paseo <cmd> --contract 1 …` → JSON (status, control, context,
                     │   tool, search, worktree-created)
                     └─ spawns one `tumwater paseo watch --contract 1 --cwd <checkout>` per watched
                         checkout → JSON lines → notifications.send / timeline.append
Paseo app (desktop, phone, web) ── plugin client (paseo-plugin/index.client.tsx): badges, card
                     renderers, Command Center items, header button, attachment source; calls
                     plugin RPCs, never `tumwater` itself
```

### The contract: `tumwater paseo`

`src/paseo/paseo-contract.ts` exports `PASEO_CONTRACT = 1` (the newest) and the list of contracts
this build answers. Every subcommand requires `--contract <n>`, prints exactly one JSON value on
stdout (`watch` prints one per line), and carries `"contract": n` in it. An unsupported contract
exits 2 with `{ "error": "contract", "asked": n, "supported": [1], "tumwaterVersion": "…" }`. A
checkout argument (`--cwd <dir>`, repeatable where a list makes sense) resolves to its git
toplevel the way `tumwater acp` does; a directory with no `tumwater.json` answers `state: "none"`
rather than an error. Nothing here exits through `fail()` with prose: errors are JSON with an
`error` code and a `message` sentence the plugin shows as is.

| Subcommand | Answers | Used by |
| --- | --- | --- |
| `status [--cwd <dir>]…` | `{ contract, tumwaterVersion, checkouts: [{ cwd, toplevel, state, elsewhere?, branch, paused, questions, mainRed, budget: { spentUsd, capUsd, resetsAt }, dashboardUrl, badges: [{ icon, label, tone, accessibilityLabel }], usage: { planLabel?, windows, balances, details } }] }`. `state` is `none`, `uninitialized`, `running`, `restarting`, `elsewhere` or `down` (teamLiveness plus the init check). With no `--cwd` it is the handshake: `{ contract, tumwaterVersion, checkouts: [] }`. | handshake, badges, usage, header button |
| `watch --cwd <dir> [--since <iso>]` | Long-lived. One JSON line per event: `{ contract, cwd, kind: "notify", type, title, body, key, ts }` for `NOTIFY_EVENT_TYPES` events and the test event, `{ contract, cwd, kind: "card", card }` for the timeline rows of part 8, `{ contract, cwd, kind: "cursor", ts }` at most once a minute. Starts at the log's end, or replays from `--since` (24 h at most, then a summary line). Applies the per-type 60 s gap. Exits 0 when stdin closes, on SIGTERM, and when the checkout's `tumwater.json` disappears. | watcher |
| `test-notify --cwd <dir>` | Appends one `paseo_notify_test` event to the checkout's events log; `watch` turns it into a notification. `{ contract, appended: true }` | Command Center "Send a test notification", hand steps |
| `set-model --cwd <dir> --backend <id> --model <id> [--thinking <level>]` | Sets `model.default` to `{ backend, model, thinking? }` in the checkout's `tumwater.json` through the config writer; a refusal writes nothing. `{ contract, ok, message }` | Paseo model picker (part 2/3) |
| `control --cwd <dir> --action pause\|resume\|wake\|stop\|answer [--question <n> --decision <text>]` | Runs the same cores as `tumwater pause`, `resume`, `wake all`, `stop`, `questions answer`; `{ contract, ok, message }` | Command Center items, question card |
| `context --cwd <dir> --provider <id>` | `{ contract, systemPrompt }`, `null` when the checkout has no `tumwater.json` or the provider is tumwater itself | `agent.open.before` |
| `tool <name> --cwd <dir> --input <json>` | `{ contract, text, isError }` for the agent tools (below) | agent tools |
| `search --query <text> [--cwd <dir>]…` | `{ contract, items: [{ id, identifier, title, subtitle, url, text, resourceType }] }` across the given checkouts (runs, plans, bugs, questions), at most 10 items, each `text` capped at 64 KiB with a truncation note | attachment source |
| `worktree-created --source <dir> --worktree <dir>` | Copies `tumwater.json` from the source checkout into the new worktree when the worktree lacks it and git ignores it there; `{ contract, copied: ["tumwater.json"] }` or `{ contract, copied: [], reason }` | `worktree.create.after` |

Each subcommand's payload builder is a pure function in `src/paseo/` over the snapshot or events
it reads, tested directly; the CLI file only parses flags and prints.

### Which checkouts the plugin watches

The plugin keeps one host-scoped settings document, `checkouts` (version 1): a list of `{ cwd,
workspaceId?, tumwaterAgentIds: string[], lastTs? }`. It adds a checkout's toplevel when
`agent.open.before` or `workspace.create.after` reports a `cwd` whose `tumwater paseo status` state
is not `none`, records the agent id when the provider is `tumwater`, and records `lastTs` from the
watcher's `cursor` lines. At plugin start it reads the document and watches every remembered
checkout whose state is `running`, `restarting` or `down` (a down team's events log still gets
`supervisor_exit`). A checkout whose state turns `none` is dropped. No checkout is ever discovered
by scanning the disk.

### The watcher

One `tumwater paseo watch --contract 1 --cwd <checkout> --since <lastTs>` child per watched
checkout, started with the plugin SDK's `spawnProcess` and stdin piped, so the child exits with the
plugin (its stdin closes) as well as on the cleanup's `terminateProcess`. A child that exits is
restarted after 5 s, doubling to 5 min while it keeps failing; its stderr goes to the plugin log.
Each `notify` line becomes `server.notifications.send({ title, body, key, open })` with `open` the
checkout's most recent Tumwater agent (`{ type: "agent", agentId }`), else its workspace, else
none. Paseo's own 60 s key dedupe and rate limit sit behind tumwater's per-type gap.

### Cards

`tumwater acp` keeps its standard ACP output for every client. A client that asks for cards gets
them instead: when `session/new` or `session/load` carries `_meta["tumwater.cards"] === 1`, the
session sends each card as an ACP extension notification, method `_tumwater/card`, params
`{ sessionId, card: { id, kind, version, data } }`, in place of the generic `tool_call` /
`tool_call_update` it would otherwise send for that item. (ACP requires clients to ignore unknown
`_`-prefixed notifications, and only a client that asked gets them.) The plugin's `sessionOpen`
transformer adds the `_meta` field; its `notification` transformer turns `_tumwater/card` into a
`{ type: "timeline", item: { type: "plugin", id, pluginId, kind, version, data } }` update.

| Kind (version 1) | `data` | Drawn as |
| --- | --- | --- |
| `tumwater-prompt` | state (queued, taken, requeued, withdrawn, done), position, role, `(source, run)` once taken | the prompt's progress in its own turn |
| `tumwater-run` | source, run, state, result, summary, costUsd, durationMs, error | one run, updated in place |
| `tumwater-review` | verdict, first reasons | the collapsed review gate |
| `tumwater-merge` | sha, role, summary, ts | a merged change |
| `tumwater-team` | state (running, paused, stopped, restarted onto a new build, down, budget cap) and its sentence | team state changes |
| `tumwater-question` | number, title, asker, answered | an open question with an inline Answer field |

A question card's Answer calls the plugin RPC `tumwater.answer({ cwd, question, decision })` →
`tumwater paseo control --action answer`; the card shows the reply and turns answered when the
next card update says so. Card ids are the ACP card ids the session already uses (for example
`run:<source>#<run>@<run_start ts>`), so a card the watcher appended while the agent was closed
(part 8) and the live one are the same row.

### The timeline while the agent is closed

The watcher also emits `card` lines for the `merges` feed level (team state, merges, problem run
ends, new questions). The plugin appends each to every remembered Tumwater agent of that checkout
whose runtime is closed: closed from its `agent.close.after`, live again at its `agent.open.before`.
Appending needs a `paseo` handle, which 0.18.2 gives only inside hook and handler calls; the plugin
keeps the one from the most recent call. Before one exists (a daemon restart with no agent opened
since), cards are not appended and notifications still go out. Part 9 of the ACP series still
sends its catch-up message on reattach; the appended rows are the detail behind it.

### Other agents in the same repository

For an `agent.open.before` whose provider is not `tumwater`, whose `background` is false and whose
checkout's state is not `none`, the hook appends the `systemPrompt` from `tumwater paseo context`
and four tools, each running `tumwater paseo tool`:

| Tool | Input | Does |
| --- | --- | --- |
| `tumwater_status` | — | The team's state, branch, roles running, today's spend, open questions, last merges, in a few lines |
| `tumwater_questions` | — | The open questions, numbered, read-only: answering is the human's |
| `tumwater_file_bug` | `symptom`, `details?` | Files a BUGS.md entry as `tumwater bug` does and wakes bugfix |
| `tumwater_file_plan` | `title`, `body` | Files a PLANS.md entry as `tumwater plan` does |

The system prompt says, in a few sentences built by `src/paseo/`: a tumwater team works in this
repository and merges into `<branch>`; its role branches (`tumwater/*`), `refs/tumwater/*` and
`.tumwater/` belong to it; a commit of the agent's own reaches the team's branch with `tumwater
land` (the team's merge lock), never a direct merge or push; file work for the team with the tools
(or `tumwater bug` / `tumwater plan`); questions in QUESTIONS.md are the human's to answer. The
hook must answer within 30 s:
`context` reads only the checkout's config and liveness. No answer tool and no prompt-the-director
tool: those stay the human's (the Tumwater agent, the question card, `/answer`).

### Attachments

`addAttachmentSource({ id: "tumwater", title: "Tumwater", icon, search })` with the plugin RPC
`tumwater.search({ query })` → `tumwater paseo search` over every remembered checkout. A run
attaches its transcript (`tumwater logs --transcript` text), a plan or bug its entry
(`--show`), a question its text. `url` is the entry's GitHub URL when the checkout has a GitHub
remote, else a `file://` URL of the backlog file or run log.

### Status at a glance

- **Workspace badges.** One `addWorkspaceRowBadgeItem`; every row's component shares one React
  Query (`refetchInterval` 10 s) of the RPC `tumwater.status({ cwds })`, which runs one `tumwater
  paseo status` for all workspaces' directories. A row whose checkout has state `none` renders
  nothing; otherwise it renders the `badges` tumwater computed (team state, red main, open
  questions, spend tone).
- **Usage.** `registerUsageSource({ id: "tumwater", label: "Tumwater", provider: "tumwater",
  … })`: global discovery lists one account per remembered checkout with a team (input `{ cwd }`),
  session discovery the session's own checkout; `fetch` returns that checkout's `usage`: a `usd`
  balance "Today's spend" (used, limit = the cap, resets at the local day's end, tone from the
  same 80% threshold as `budget_warning`) and, when the team runs claude jobs, the subscription
  window as a window.
- **Team panel.** A workspace panel (part 5b/13, `addWorkspacePanel`, id `tumwater-team`): a React
  surface where the SDK's capabilities actually meet the design — the status query, `useToast`
  feedback for every action, a `Modal` confirmation for Stop, and `navigation.openBrowser` (on
  `PluginNavigableHostProps`, which `PluginPanelProps` extends). Rows: Pause team, Resume team,
  Wake all roles, Stop team, Send a test notification, each through the RPC `tumwater.control`
  (which runs `tumwater paseo control` or `tumwater paseo test-notify`); a workspace with state
  `none` shows one line instead, because Command Center items have no visibility gate. One
  workspace-context Command Center item, "Tumwater team", opens the panel
  (`context.openPanel`).
- **Open the dashboard.** The panel's dashboard row, shown only when `navigation.openBrowser`
  exists and the workspace's `dashboardUrl` is set, opens it in a workspace browser tab. tumwater
  records the dashboard's bound address in `.tumwater/state/gui.json` while it listens (removed on
  close; part 5a/13), and `status` reports `dashboardUrl` only for a loopback bind without a token
  (a token never goes in a URL), on the host the daemon runs on.

### Setup

- **Provider.** `index.server.ts` registers `{ ...runAcpProvider({ id: "tumwater", label:
  "Tumwater", description, icon: "assets/provider.svg", command: ["tumwater", "acp"],
  transformers }), installation }` with `installation.installUrl` and `updateUrl` pointing at the
  README's Install section on GitHub, `inspect` running `tumwater --version`, and
  `checkForUpdates` reading `npm view tumwater version --json` (unknown when npm is missing). There
  is no `update` member: the plugin never installs software. The provider id is `tumwater`, the
  same id plans/paseo-acp.md's hand-written config entry uses; docs/paseo.md tells the user to
  remove that entry when installing the plugin.
- **Handshake.** At start the plugin runs `tumwater paseo status --contract 1`. Not installed,
  too old (no `paseo` command) or an unsupported contract: it logs the reason, skips the watcher,
  badges and hooks, and the provider's installation section says what to update.
- **Worktrees.** `worktree.create.after` runs `tumwater paseo worktree-created --source
  <sourceCheckout> --worktree <path>`; a failure is logged and never fails the worktree (the hook
  catches everything and returns). `/init --copy` (ACP D10) stays for worktrees created before.

### The role picker (tumwater side, every ACP client)

`tumwater acp` adds a second session config option beside `feed`: `send to`, a select of
`director` and the enabled roles, default `director`, kept per session. A plain-text prompt goes to
the selected role's queue as `/prompt <role>` does (ACP part 8). The option's choices follow
`tumwater.json` live (`config_option_update` when roles change).

## Building it in this repository

```
paseo-plugin/
  paseo-plugin.json   id "tumwater", name "Tumwater", description, icon?, media, requirements.paseo ">=0.18.2"
  package.json        name "tumwater-paseo", version 0.1.0, repository { url: znation/tumwater, directory: "paseo-plugin" },
                      files, scripts.typecheck, devDependencies exactly as `paseo plugin init` 0.18.2 writes them
  package-lock.json   for `npm ci` of the dev dependencies only
  tsconfig.json       the scaffold's
  OVERVIEW.md         the registry listing (part 13)
  index.server.ts  index.client.tsx
  server/  client/  shared/   (client/web.ts only if a web-only helper is ever needed)
  assets/provider.svg
```

- **Imports.** Relative imports carry a `.js` extension like the rest of the repository (the
  bundler resolves them), server code never imports `client/` or React, client code never imports
  `server/` or `node:`, every code module lives in `client/`, `server/` or `shared/`.
- **`npm run paseo-plugin:check`** (root script, `scripts/paseo-plugin-check.mjs`): installs the
  plugin's dev dependencies with `npm ci --ignore-scripts --prefix paseo-plugin` when its
  `node_modules` is missing or older than its lock, runs `tsc -p paseo-plugin`, and runs the
  cross-platform audit (no `document.`, `window.`, `localStorage`, `navigator.`, HTML tags,
  `className=` or `onClick=` under `client/` outside `client/web.ts`). It needs the network on
  first use, so it is not part of `npm test`; the CI test job runs it on every push and pull
  request, and a role building a plugin part runs it, with the part's acceptance naming it.
- **test/paseo-plugin.test.ts** (in the normal suite, no SDK needed): reads the plugin's files as
  text and checks the manifest (`id`, `requirements.paseo`), that `package.json` `files` covers
  every entry, directory and declared asset, the import boundaries above, the audit above, that
  `shared/contract.ts`'s contract equals `PASEO_CONTRACT`, that the agent tool names equal
  `src/paseo/`'s list, and (from part 13) that OVERVIEW.md contains none of the commands the
  registry validator rejects.
- **Lint and compile scope.** eslint.config.js ignores `paseo-plugin/**`; tsconfig.json keeps its
  `src`/`test` include. The plugin's logic is glue by P1, so the type check plus the static test is
  its verification; everything with a decision in it is under `src/paseo/` and tested there. The
  refinement (2026-12-14): the client's decision logic now lives in `paseo-plugin/client/logic.ts`
  — pure, import-free, structural types only — and is imported and tested by the main suite
  (test/paseo-plugin-client-logic.test.ts, compiled into the program the way the plugin's server
  modules already are); the JSX components stay verified by the plugin's typecheck and the static
  audit alone.

## Publishing (P2, P3, P7)

- The plugin and tumwater version independently. A plugin release pins the contract it speaks;
  a tumwater release keeps answering every contract it lists until a release note retires one.
- The recurring steps live in DEVELOPMENT.md "The Paseo plugin", part of every release cut.
- Order: a tumwater release that ships `tumwater paseo` contract 1 → `npm publish` of
  `tumwater-paseo` from `paseo-plugin/` → the registry submission naming that npm version.
- The listing (part 13): OVERVIEW.md covers what the plugin does, setup (tumwater installed on the
  daemon host and on its PATH, a `tumwater.json`, model provider accounts, macOS or Linux, Paseo
  0.18.2 or later, plugins enabled on the daemon), what it reads (`.tumwater/` and the backlog
  files), what it runs (`tumwater`, which runs coding agents that change the repository and send
  prompts to the configured model providers; `npm view` for the update check), that it adds
  instructions and tools to other agents opened on a team's repository, and its limits. One
  sentence description. Screenshots are the operator's hand step.

## Not in v1

- **A native team screen** (roles, runs, merge queue, inbox in React Native). The dashboard already
  shows this; the header button opens it on desktop. A phone-first screen is its own plan once the
  plugin is in daily use.
- **Failing a turn on a failed run.** 0.18.2's ACP adapter has no `turnEnd`; when the operator moves
  to a Paseo whose SDK has it, a one-part follow-up adds it and raises `requirements.paseo`.
- **Manual usage refresh, `retryAt`** (Paseo 0.19). **A settings screen** (P5). **Windows**
  (tumwater is darwin/linux). **Answering questions or prompting the director from other agents.**

## Risks and open items

- **The `notification` transformer and extension methods.** The 0.18.2 types say a `notification`
  transformer sees `{ method, params }` and may return a timeline update; whether Paseo passes an
  unknown `_tumwater/card` method to it is checked at HP2. If it does not, the cards fall back to
  the client route: the ACP card stays a `tool_call` of kind `other` with the card in `rawInput`
  only when `_meta["tumwater.cards"]` was asked, and an `addTimelineTransformer` on `tool_call`
  items whose `detail.input.tumwater` is set replaces it.
- **A kept `paseo` handle.** Part 8 relies on a hook's `paseo` handle staying usable after the call
  returns; HP2 checks an append to a closed agent minutes later. If it does not, part 8 appends only
  from within hook calls (an `agent.open.before` replays the gap) and says so in docs/paseo.md.
- **The provider id.** A hand-written `agents.providers.tumwater` entry and the plugin's provider
  share an id; HP1 checks what Paseo does with both and whether agents created from the entry keep
  working under the plugin.
- **The daemon's PATH.** A daemon started by the desktop app may not see npm's global bin
  directory; the handshake's "not installed" message names the PATH it searched, and HP3 checks a
  clean account.
- **Load.** One watcher per watched checkout, each a long-lived `tumwater` process following one
  file; badges and usage cost one `tumwater paseo status` per 10 s while an app shows the sidebar.
  The process-creation cost on macOS (see the CPU profile notes) is why `status` takes many
  checkouts in one call.

## Hand steps (the operator; the team cannot drive Paseo or publish)

- **HP1 (after part 2).** Enable plugins on the daemon (`pluginsEnabled: true`; plugins are
  trusted, unsandboxed code), remove any hand-written `agents.providers.tumwater` entry, then
  `paseo plugin install /Users/zach/tumwater/paseo-plugin` and `paseo plugin ls` (running, no
  error). Open a Tumwater agent from the plugin's provider; check its icon and the provider's
  installation section (version, update check).
- **HP2 (after parts 4, 7 and 8).** On the phone: Send a test notification and tap it; a real
  `question_posted`; the badges and Usage card; a question answered from its card; close the app
  for over an hour and check the appended rows; a Claude Code agent on the repository lists the
  tumwater tools and files a bug.
- **HP3 (release).** Cut the tumwater release that ships contract 1; capture English screenshots
  into `paseo-plugin/assets/` and list them in `media`; `npm publish` `tumwater-paseo`; install
  `npm:tumwater-paseo@<version>` on a clean daemon and check it reaches `running`; submit the
  registry form (github.com/getpaseo/plugins) naming the npm package; answer the review.

## Series

Thirteen parts — two split into lettered subparts (5a/5b, 11a/11b) — "Paseo plugin i/13" in
PLANS.md. Parts 1–5 and 9–11 need none of the ACP series'
remaining parts; parts 6 and 12 change `src/acp/` and wait for the ACP series' last code parts;
part 13 waits for ACP part 10/10's docs/paseo.md.

| Part | What | Requires |
| --- | --- | --- |
| 1 | `tumwater paseo` contract, `status`, `control` | — |
| 2 | `paseo-plugin/` package, provider with installation, handshake, `paseo-plugin:check`, static test | 1 |
| 3 | `watch` and `test-notify`; the plugin's checkout registry and phone notifications | 1, 2 |
| 4 | Workspace badges and the Usage source | 1, 2, 3 |
| 5a | `gui.json` bind record; `dashboardUrl` in `tumwater paseo status` | 1, 2, 4 |
| 5b | Team panel: control actions with toast feedback, dashboard button; a Command Center item opens the panel | 5a |
| 6 | `tumwater acp` cards for a client that asks (`_tumwater/card`) | ACP 7/10, 8/10, 9/10 |
| 7 | The plugin's card transformers and renderers, inline answer | 2, 5a, 5b, 6 |
| 8 | Watcher `card` lines appended to closed Tumwater agents | 3, 7 |
| 9 | Worktree `tumwater.json` copy | 2 |
| 10 | Other agents: `context`, `tool`, the `agent.open.before` bridge | 3 |
| 11a | `tumwater paseo search` — the search subsystem and CLI subcommand | 3 |
| 11b | Attachment source: `search` wired through the plugin | 11a |
| 12 | The `send to` role picker in `tumwater acp` | 6 |
| 13 | OVERVIEW.md, docs/paseo.md plugin section, README | 3, 4, 5, 7, 8, 9, 10, 11, 12, ACP 10/10 |
