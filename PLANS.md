# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Paseo plugin, part 11a/13: `tumwater paseo search` finds a team's runs, backlog entries and open questions by query and answers the search contract, the CLI half of the attachment feature (planned 2026-12-07 by the plan role, splitting the operator's part 11/13 which the feature role returned too large for one run; design in plans/paseo-plugin.md "The contract" search row and "Attachments"; independent of the series' other waiting parts — part 11b/13 builds the plugin side on top of this one; touches src/paseo/paseo-search.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md test/paseo-search.test.ts)

**Goal.** "Why did bugfix run 812 fail?" answerable from a query: one command, any checkout,
one JSON value the plugin (part 11b/13) and a human can both use.

**Approach.**
- New `src/paseo/paseo-search.ts`: pure payload builder per the contract table in
  plans/paseo-plugin.md — `tumwater paseo search --contract <n> --query <text> [--cwd <dir>]…`
  answers `{ contract, items }`, items `{ id, identifier, title, subtitle, url, text,
  resourceType }`, at most 10, each `text` cut at 64 KiB with a truncation note. Matching:
  runs by `<role> <run>` or words in the run's summary (the events log read the way
  `src/paseo/paseo-watch.ts` reads it — `eventsLogPath` from src/paths.ts, `parseEventLine`
  from src/events/event-read.ts); `## Planned`/`## Open` entries and open questions by number
  or words. A run's `text` is its transcript as `tumwater logs --transcript` renders it
  (`createTranscriptRenderer` in src/ui/transcript.ts over `readRunTranscript` in
  src/ui/transcript-run.ts); an entry's `text` is what `--show` prints; a question's is its
  text. `url`: the item's GitHub URL when the checkout's remote is on github.com (the remote
  forms src/observer/remote-ci.ts `githubRepoOf` already parses), else a `file://` URL of the
  backlog file or run log.
- `src/cli/cli-paseo.ts`: the `search` subcommand in `cmdPaseo`'s dispatch with a flag parser
  shaped like the existing `parseWatchFlags` (`--contract` required, `--query` required, one or
  more `--cwd`); unsupported contract answers the standard contract error, no prose through
  `fail()`. Flag spec in src/cli/cli-flag-specs.ts next to the other `paseo` rows, help stanza
  in src/cli/cli-help-text.ts, the subcommand documented in docs/cli.md.

**Acceptance criteria.**
- test/paseo-search.test.ts over a temp checkout with fixture runs and backlog entries: a query
  `bugfix 812` returns that run whose `text` is its transcript; a word finds the planned entry
  containing it; a query by question number returns the open question's text; more than 10
  matches return exactly 10 items; a 100 KiB transcript comes back cut at 64 KiB with the
  truncation note; every `url` parses as a URL (`file://` without a GitHub remote, a github.com
  URL with one); a `--cwd` with no `tumwater.json` contributes no items and is not an error.
- `tumwater paseo search` with a bad contract answers the same JSON contract error the other
  paseo subcommands answer, and `tumwater help` lists the subcommand with its flags.

### Paseo plugin, part 11b/13: any Paseo agent's prompt can attach a tumwater run transcript, plan, bug or question found by search — the plugin's attachment source over `tumwater paseo search` (planned 2026-12-07 by the plan role, splitting the operator's part 11/13 which the feature role returned too large for one run; design in plans/paseo-plugin.md "Attachments"; requires Paseo plugin part 11a/13 landed; sibling 11a/13 is its prerequisite; touches paseo-plugin/shared/attachments.ts paseo-plugin/server/attachments.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx test/paseo-plugin.test.ts)

**Goal.** "Why did bugfix run 812 fail?" asked of any agent with that run attached, from the phone
as well as the desk.

**Approach.**
- `paseo-plugin/shared/attachments.ts`: the `tumwater.search` RPC contract and the attachment
  source descriptor — `addAttachmentSource({ id: "tumwater", title: "Tumwater", icon,
  pickerTitle, searchPlaceholder, search })` per the 0.18.2 client registrations listed in
  plans/paseo-plugin.md "Paseo facts" item 8.
- `paseo-plugin/server/attachments.ts`: the server handler runs `tumwater paseo search`
  (through `runTumwaterPaseo` in paseo-plugin/server/tumwater-cli.ts) over every remembered
  checkout in `createCheckoutRegistry` (paseo-plugin/server/checkouts.ts) and merges the items
  under the 10-item cap; a checkout whose search fails is skipped, never fails the whole search.
- Wiring in `paseo-plugin/index.server.ts` (register the RPC handler and the attachment source)
  and `paseo-plugin/index.client.tsx` (the source's search calls the RPC), following how parts
  3b and 10 registered their server/client pieces.

**Acceptance criteria.**
- test/paseo-plugin.test.ts: the plugin registers an attachment source with id `tumwater`; the
  `tumwater.search` handler with a stubbed CLI over two remembered checkouts returns the merged
  items in one payload capped at 10; a checkout whose `search` exits nonzero contributes no items
  and the search still answers.
- `npm run paseo-plugin:check` passes.

### Paseo plugin, part 13/13: the plugin's registry listing (OVERVIEW.md), docs/paseo.md's plugin section and the README tell a tumwater user how to install and use it (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Publishing (P2, P3, P7)" and "Hand steps"; requires Paseo plugin part 3a/13, part 3b/13, part 4/13, part 5/13, part 7/13, part 8/13, part 9/13, part 10/13, part 11a/13, part 11b/13, part 12/13 and Paseo ACP part 10/10 landed; touches paseo-plugin/OVERVIEW.md paseo-plugin/package.json paseo-plugin/paseo-plugin.json docs/paseo.md README.md test/paseo-plugin.test.ts)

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

### Retire the removed model-failure fallback from the user docs: the feature's two design docs go, how-it-works.md, backends.md and the README stop describing a failing role switching to the fallback on provider-class errors, and a docs guard keeps the removed vocabulary out (planned 2026-12-07 by the plan role; the per-role model-failure episode was removed from main on 2026-10-27 — the `model_fallback_*` event vocabulary in commit f1f9de677 and the runner machinery and `fallbacksByRole` report series before it, the Subtract series; `grep -rn 'model_fallback_started' src/` prints nothing today — yet the docs still describe it as live behavior; independent in file of every other `## Planned` entry; touches docs/how-it-works.md docs/backends.md README.md docs/feature-model-fallback.md docs/implementation-model-fallback.md test/docs-model-fallback-retired.test.ts)

**Goal.** Every doc describes only the fallback that exists — the budget gate's free tier with
priced capped steps and the failure breaker — and never a per-role health-triggered episode that
the code no longer runs.

**Approach.**
- Delete `docs/feature-model-fallback.md` and `docs/implementation-model-fallback.md`: both
  describe the removed per-role state machine (three consecutive provider-class failures → the
  tier's resolved `fallback` → probe → `model_fallback_started`/`model_fallback_ended`), which no
  longer exists. No other doc links to either file (`grep -rn 'model-fallback' docs/ README.md`
  finds no link before this change).
- `docs/how-it-works.md`: drop the "Model failure fallback is separate from the budget gate
  above…" bullet (the one starting there and ending "…its start, and the tripping reason."). The
  budget-gate bullets around it stay, including the pinned "a cool-down of 5 minutes doubling to
  at most 30" sentence in the budget section — do not touch that sentence or the pinned figures
  test/docs-how-it-works.test.ts reads.
- `docs/backends.md`: rewrite the paragraph starting "`fallback` names the free model roles switch
  to when the primary cannot carry the work" so it names only the cap trigger — delete the
  "and while a role's tier primary keeps failing with provider-class errors (model failure
  fallback, described in how-it-works.md)" clause and the "covers a primary that is down" claim.
  The tier-map, list and step-object paragraphs below it are accurate and stay.
- `README.md` **Backends** paragraph: replace "with a `fallback` that a failing role switches
  to" with wording that names what the fallback is today — the free model (or capped paid steps)
  the team switches to when `maxDailyCostUsd` is reached, pointing at docs/backends.md. The brief
  block between the tumwater:prompt markers is not touched.
- New `test/docs-model-fallback-retired.test.ts`: assert the two doc files are absent, and that
  README.md and docs/*.md contain none of `Model failure fallback`, `model_fallback_started`,
  `model_fallback_ended`, or `on fallback model (primary failing)` — the strings the retired
  feature's prose carried, so reintroducing any of them fails the test naming the file and line.

**Acceptance criteria.**
- `grep -rn 'Model failure fallback\|model_fallback_started\|model_fallback_ended\|on fallback model' README.md docs/` prints nothing.
- docs/feature-model-fallback.md and docs/implementation-model-fallback.md do not exist, and
  test/docs-model-fallback-retired.test.ts fails if either is recreated or any of the four
  phrases reappears in README.md or docs/*.md.
- The docs tests pass with the change: docs-links.test.ts (no dead links out),
  docs-how-it-works.test.ts (its pinned figures unaffected), and the project's check green.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
