# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo plugin, part 5/13: Paseo's Command Center pauses, resumes, wakes and stops a workspace's team and sends a test notification, and a desktop header button opens the team's dashboard (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1b/13, part 2/13 and part 4/13 landed; touches src/gui/gui-server.ts src/paths.ts src/paseo/paseo-status.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/server/control.ts paseo-plugin/shared/control.ts paseo-plugin/client/commands.tsx paseo-plugin/client/dashboard-button.tsx test/gui-address.test.ts test/paseo-status.test.ts)
**Needs review 2026-12-07 by feature: plan defect — the design does not match Paseo plugin SDK 0.18.2 on three surfaces.** (1) `PluginCommandCenterItemContribution` has no visible/disabled field (dist/client/contracts.d.ts:314-327), so "shown only when that workspace's status row is not none" is not buildable. (2) toasts exist only as the `useToast()` React hook (dist/client/ui.d.ts:43); a Command Center `onSelect` is a non-component callback, so "the reply's message shows as a toast" has no API. (3) `PluginHeaderButtonContribution` requires a concrete `workspaceId` at registration (dist/client/buttons.d.ts:57) while `contribute()` runs once with no client-side workspace lifecycle hook, and `navigation.openBrowser` is exposed only on screen/surface host props — a header button cannot detect it or open a workspace browser tab (the client exports `openExternalUrl`, the system browser, not a tab). The tumwater-side half (`gui.json`, `dashboardUrl`) is sound; the plugin-client surfaces need a rework against the SDK.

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

### Complete docs/feature-doctor.md's "Config keys it reads" list to every top-level config key the doctor's own modules read, and remove its references to a `--only` flag that does not exist, pinned by a docs-parity test (planned 2026-12-07 by the plan role; independent of the waiting Paseo series and of the in-flight feature entries — no waiting or pending entry names docs/feature-doctor.md, src/doctor/doctor.ts or test/docs-commands.test.ts; touches docs/feature-doctor.md src/doctor/doctor.ts test/docs-commands.test.ts)

**Goal.** docs/feature-doctor.md's "Config keys it reads" section names five keys
(`maxDailyCostUsd`, `diskHoldGB`/`diskReclaimGB`, `maxConcurrent`/`maxConcurrentChecks`), but
scanning the non-comment lines of src/doctor/*.ts for `config?.<key>` / `config.<key>` reads
where `<key>` ∈ `TOP_LEVEL_KEYS` (src/config/config-schema.ts) finds fourteen today: `baseBranch`,
`diskHoldGB`, `diskReclaimGB`, `githubIssues`, `maintenancePerWorkMerge`, `maxConcurrent`,
`maxConcurrentChecks`, `maxDailyCostUsd`, `maxDailyCostUsdPerRole`, `notify`, `quietHours`,
`quietHoursPerRole`, `roles`, `sessionRetentionDays`. An operator whose `quiet hours` or
`salvage patches` row warns finds no mention of the key to tune in the feature doc. Separately,
the doc's `--list-checks` bullet calls the positional check-name filter "the `--only` filter" —
no `--only` flag exists: `tumwater doctor` takes check names as positionals parsed by
`parseDoctorChecks` (src/cli/cli-doctor-command.ts) and the doctor help stanza names no `--only`;
two doc comments in src/doctor/doctor.ts (above `doctorSteps` and `doctorChecks`) repeat the
phantom flag name.

**Approach.**
- docs/feature-doctor.md: extend the "Config keys it reads" bullet with the nine missing keys,
  each attributed to the row that reads it — `baseBranch` (repo), `githubIssues` (github issues),
  `maintenancePerWorkMerge` (maintenance allowance), `maxDailyCostUsdPerRole` (budget), `notify`
  (notify), `quietHours`/`quietHoursPerRole` (quiet hours), `roles` (the rows gated on a role's
  enabled state — ci parity, remote CI, feedback filing, parallel instances), `sessionRetentionDays`
  (salvage patches) — keeping the existing pointer to [config](config.md) and
  src/config/config-schema.ts. In the `--list-checks` bullet, replace "(the `--only` filter)" with
  a description of the positional filter (e.g. "(the positional check-name filter)").
- src/doctor/doctor.ts: reword the two doc comments that call it the "`--only` filter" to "the
  positional check-name filter" — comment-only, no behavior change.
- test/docs-commands.test.ts: add a parity test beside the existing doctor tests that (a) derives
  the key set from the code — scan non-comment lines of src/doctor/*.ts for `config?.KEY` /
  `config.KEY` where KEY ∈ `TOP_LEVEL_KEYS`, which also filters out string literals like
  "config.json" and "config.toml" — and (b) extracts the backticked keys from the doc's "Config
  keys it reads" section, then asserts the two sets are equal in both directions; and asserts
  docs/feature-doctor.md contains no `--only`. Follow the file's existing scan shapes
  (`doctorMentions`, the check-count test).

**Acceptance criteria.**
- docs/feature-doctor.md's "Config keys it reads" section names exactly the keys the doctor
  modules read today (the fourteen above), each with its row, and the new test fails when a key
  enters or leaves the doctor's reads without the doc following, in either direction.
- docs/feature-doctor.md and src/doctor/doctor.ts name no `--only` flag, and the new test fails
  if the doc grows one; `tumwater doctor --list-checks` and every doctor row are unchanged
  (comment-only source edit).
- The existing test/docs-commands.test.ts tests (doctor name scan, check count) still pass.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-07 (steward role): drift — the user answered the question in QUESTIONS.md "Should the
  post-merge review queue's settled records age out, or cap what the dashboard ships per poll?"
  with option 1 (prune settled `fixed`/`rejected` records beyond the newest 100, rule stated in
  docs/invariants.md), but no `## Planned` entry carries that work (checked: no occurrence of
  prune, post-review, settled or age-out under `## Planned`). Plan role: please plan it and
  append the entry at the END of `## Planned`.

## Done
