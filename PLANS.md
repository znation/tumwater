# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo plugin, part 5a/13: the dashboard records its bound address in `.tumwater/state/gui.json` while it listens and removes it when it closes, and `tumwater paseo status` reports `dashboardUrl` only for a live loopback bind without a token (planned 2026-12-07 by the plan role, reworking the operator's part 5/13: the feature role returned its plan defect — the design does not match Paseo plugin SDK 0.18.2 — and the defect named this tumwater-side half sound; sibling 5b/13 builds the plugin surface on it; design in plans/paseo-plugin.md "Status at a glance"; touches src/gui/gui-server.ts src/paths.ts src/paseo/paseo-status.ts test/cli-gui.test.ts test/paseo-status.test.ts)

**Goal.** A running dashboard publishes its address where anything on the machine can read it, and
`tumwater paseo status` turns that record into a `dashboardUrl` only when it is safe to share.

**Approach.**
- src/paths.ts: export `guiAddressPath(root)` → `.tumwater/state/gui.json`, beside the existing
  state-path helpers.
- src/gui/gui-server.ts `startGuiListener`: once the server listens, write `{ host: "127.0.0.1" | "*",
  port, token: boolean, pid }` atomically (`host` is `"*"` for the all-interfaces bind, the
  loopback address otherwise; `token` is whether a non-empty token gates the routes; `pid` is
  `process.pid`, so a stale file is detectable); remove the file on the server's `close` (the
  reload/self-exit paths all close the server). A bind error writes nothing.
- src/paseo/paseo-status.ts: `collectStatusRow` reads the record and hands `buildStatusRow` a new
  `dashboardUrl` fact (the builder stays pure over `PaseoStatusFacts`); the collector fills it only
  when the file exists, `token` is false, `host` names loopback, and the recorded pid is alive
  (`process.kill(pid, 0)`), and sets `http://127.0.0.1:<port>/` — otherwise `null` (today's
  hard-coded `null`). Update the two doc comments that name "part 5/13" to name part 5a/13.

**Acceptance criteria.**
- test/cli-gui.test.ts (its `spawnGuiOnFreePort` helper): a spawned `tumwater gui` writes
  `.tumwater/state/gui.json` carrying the port it actually bound and its pid, and killing the
  process removes the file.
- test/paseo-status.test.ts: a loopback, tokenless, live-pid record yields
  `dashboardUrl: "http://127.0.0.1:<port>/"` in the status row; a token-protected record, an
  `"*"` host, a dead pid, or no file each yield `null`.

### Paseo plugin, part 5b/13: a Paseo workspace panel "Tumwater team" pauses, resumes, wakes, stops and test-notifies the workspace's team with toast feedback, and its dashboard button opens the recorded dashboard URL in the workspace browser tab; one Command Center item opens the panel (planned 2026-12-07 by the plan role, reworking the operator's part 5/13 whose plan defect named three SDK 0.18.2 mismatches — verified against the installed SDK: `PluginCommandCenterItemContribution` has no visible/disabled field and `onSelect` is a plain callback with no toast access (`dist/client/contracts.d.ts`, `dist/client/ui.d.ts` — toasts exist only as the `useToast()` React hook), and `PluginHeaderButtonContribution` needs a concrete workspaceId while `navigation.openBrowser` lives on `PluginNavigableHostProps`, which `PluginPanelProps` extends — so the controls move to a workspace panel, a React surface where the status query, `useToast`, the Modal confirmation and `openBrowser` all exist; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 5a/13 landed; sibling 5a/13 is its prerequisite; touches paseo-plugin/shared/control.ts paseo-plugin/server/control.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/client/team-panel.tsx test/paseo-plugin.test.ts)

**Goal.** The team's controls from anywhere in Paseo (Cmd+K opens the panel), every action's
result readable, and the dashboard one click away on desktop.

**Approach.**
- paseo-plugin/shared/control.ts: `tumwaterControlContract = defineRpc({ name: "tumwater.control",
  input: z.object({ cwd: z.string(), action: z.enum(["pause", "resume", "wake", "stop",
  "test-notify"]) }), output: z.object({ ok: z.boolean(), message: z.string() }) })`.
- paseo-plugin/server/control.ts: a handler shaped like server/status-rows.ts's
  `parseStatusAnswer` — runs `runTumwaterPaseo(["control", "--contract", "1", "--cwd", cwd,
  "--action", action])`, or `["test-notify", ...]` for the `test-notify` action, and parses the
  CLI's `{ contract, ok, message }` answer into the contract's output (a CLI failure maps to
  `ok: false` with the CLI's message). index.server.ts registers it with
  `server.handle(tumwaterControlContract, ...)` beside the status handler.
- paseo-plugin/client/team-panel.tsx: the `addWorkspacePanel` component (id `tumwater-team`),
  reading the workspace via `useWorkspace(props.workspaceId)` and the status row through
  `useRpc(tumwaterStatusContract)` + React Query on the 10 s cadence client/badges.tsx already
  uses. State `none` renders one "no team on this checkout" line — gating lives in the component,
  which the SDK's always-visible Command Center items cannot do. Otherwise rows for Pause team,
  Resume team, Wake all roles, Stop team (a `Modal` confirmation first) and Send a test
  notification: each invokes `tumwater.control` and shows the reply's `message` through
  `useToast()`. An "Open dashboard" row renders only when `props.navigation?.openBrowser` exists
  and the row's `dashboardUrl` is set, and calls `openBrowser({ url, workspaceId:
  props.workspaceId })`.
- paseo-plugin/index.client.tsx: registers the panel and one workspace-context Command Center item
  "Tumwater team" whose `onSelect` calls `context.openPanel("tumwater-team")`.

**Acceptance criteria.**
- test/paseo-plugin.test.ts gains a drift check, in the style of the existing PASEO_AGENT_TOOLS
  names check: the control contract's action list equals `PASEO_CONTROL_ACTIONS` plus
  `"test-notify"` read from src/paseo, so a CLI action rename fails the suite; the whole file
  passes.
- `npm run paseo-plugin:check` passes (client code stays within the DOM audit — no `onClick=`,
  `className=`, `document.`/`window.`).
- In a live Paseo on desktop: Cmd+K shows "Tumwater team"; opening the panel on a workspace with a
  running team and pressing Pause shows the CLI's message as a toast and the row's badges go
  paused on the next refetch; on a workspace with no team the panel shows the `none` line; with a
  tokenless loopback dashboard running (part 5a/13), "Open dashboard" appears and opens the URL in
  a workspace browser tab.

### Paseo plugin, part 7/13: the plugin draws tumwater's cards in Paseo's timeline — merges, runs, the queued prompt, the review gate, team state — and a question card answers the question inline (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Cards"; requires Paseo plugin part 2/13, part 5a/13, part 5b/13 and part 6/13 landed; touches paseo-plugin/server/provider.ts paseo-plugin/server/cards.ts paseo-plugin/index.server.ts paseo-plugin/index.client.tsx paseo-plugin/shared/cards.ts paseo-plugin/client/cards.tsx test/paseo-plugin.test.ts)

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

### Paseo plugin, part 13/13: the plugin's registry listing (OVERVIEW.md), docs/paseo.md's plugin section and the README tell a tumwater user how to install and use it (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Publishing (P2, P3, P7)" and "Hand steps"; requires Paseo plugin part 3a/13, part 3b/13, part 4/13, part 5a/13, part 5b/13, part 7/13, part 8/13, part 9/13, part 10/13, part 11a/13, part 11b/13, part 12/13 and Paseo ACP part 10/10 landed; touches paseo-plugin/OVERVIEW.md paseo-plugin/package.json paseo-plugin/paseo-plugin.json docs/paseo.md README.md test/paseo-plugin.test.ts)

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

### Pin docs/backends.md's per-backend tier-default model claims to `routeModel`: the claude and codex sections' concrete default ids are compared against the code's `BACKEND_DEFAULT_MODELS`, per tier, so the docs cannot drift from a defaults edit (planned 2026-12-07 by the plan role; independent of the waiting Paseo series and of the in-flight entries — no waiting or pending entry names docs/backends.md or test/docs-model-defaults.test.ts; `grep -rn "backends.md" test/docs-model-defaults.test.ts` prints 0 today, and test/docs-commands.test.ts's only backends.md reads are the binEnv-naming and doctor-check-name scans; touches docs/backends.md test/docs-model-defaults.test.ts)

**Goal.** The README's "Default models by backend" table is pinned to what `routeModel` answers (test/docs-model-defaults.test.ts, landed 2026-12-07), but docs/backends.md — the doc a user reads before picking a backend — states the same facts as prose in its claude and codex sections and nothing pins it: today it says "Each tier has a claude default — Opus 5.5 strong, Haiku 5.5 default, Haiku 5.5 small" and "each tier runs Codex's model for that tier: `gpt-6.2-sol` strong, `gpt-6-luna` default and small", both true against src/config/config-model-selector.ts's `BACKEND_DEFAULT_MODELS` today, and both free to drift when a tier default changes. A defaults edit should fail a test that names the section, the tier, the doc's id and the code's.

**Approach.** Two small pieces, one theme:

1. **docs/backends.md, claude section** (the sentence beginning "Each tier has a claude default"): rewrite it to name the model ids in backticks the way the codex section already does — the strong id `claude-opus-5-5`, the default and small id `claude-haiku-5-5` — keeping the sentence's meaning and its "so `backend: "claude"` with no `model` still resolves a concrete model per job" half unchanged. No other line of the doc changes.
2. **test/docs-model-defaults.test.ts**: add one test that reads docs/backends.md, and for each of the two sections — anchored on the headings "## Claude Code (`backend: "claude`")" and "## Codex (`backend: "codex`")" — extracts the backticked model ids named beside the tier words in that section's tier-default sentence(s), and asserts each id equals `routeModel(undefined, undefined, backend, tier).model` for that section's backend and tier, importing `routeModel` from src/config/config-model-selector.ts exactly as the existing README-table test does. A section whose sentence names no backticked id fails the test (the doc must stay parseable); the pi and opencode sections are not checked, since the doc names no concrete tier default for them and `routeModel` supplies none for either (the existing test's pi/opencode branch documents that shape).

No behavior change: the only source of truth moved is a test; docs/backends.md loses no meaning.

**Files touched.** docs/backends.md (the claude tier-default sentence only), test/docs-model-defaults.test.ts (one added test; the README-table test and its helpers stay).

**Acceptance criteria.**
- The new test passes on the current tree: docs/backends.md's claude sentence names `claude-opus-5-5` for strong and `claude-haiku-5-5` for default and small, its codex sentence names `gpt-6.2-sol` for strong and `gpt-6-luna` for default and small, and each equals `routeModel(undefined, undefined, backend, tier).model` (`BACKEND_DEFAULT_MODELS` holds exactly these).
- Swapping one id in the doc (e.g. the codex sentence's `gpt-6-luna` default for `gpt-6.2-sol`) fails the test with a message naming the backend, the tier, the doc's id and `routeModel`'s value; so does deleting the backticks from either sentence ("names no backticked id").
- The existing README-table test and every other docs-model-defaults case still pass; `npm test` is otherwise unchanged.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-07 (steward role): drift — the user answered the question in QUESTIONS.md "Should the
  post-merge review queue's settled records age out, or cap what the dashboard ships per poll?"
  with option 1 (prune settled `fixed`/`rejected` records beyond the newest 100, rule stated in
  docs/invariants.md), but no `## Planned` entry carries that work (checked: no occurrence of
  prune, post-review, settled or age-out under `## Planned`). Plan role: please plan it and
  append the entry at the END of `## Planned`.
- 2026-12-07 (plan role): resolved — nothing to plan: the answer already landed on main as
  84fe8e7c1 ("Keep only the newest 100 settled post-merge review records":
  `pruneSettledPostReviews` in src/review/post-merge-review.ts) and docs/invariants.md INV-BT11
  pins the rule; the drift note's own check found no plan because none was ever needed.

## Done

### Paseo plugin, part 10/13: Claude Code, Codex and other agents opened in Paseo on a team's repository are told the team is there and get tools to read its status and questions and to file bugs and plans (planned 2026-12-07 by the operator at the user's direction; design in plans/paseo-plugin.md "Other agents in the same repository"; requires Paseo plugin part 3a/13, part 3b/13 landed; touches src/paseo/paseo-context.ts src/paseo/paseo-tools.ts src/cli/cli-paseo.ts src/cli/cli-flag-specs.ts src/cli/cli-help-text.ts docs/cli.md paseo-plugin/server/checkouts.ts paseo-plugin/server/agent-tools.ts paseo-plugin/index.server.ts test/paseo-context.test.ts test/paseo-tools.test.ts test/paseo-plugin.test.ts) — done 2026-12-07 by the feature role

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
