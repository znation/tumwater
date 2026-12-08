# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Pin docs/steering.md's CLI claims to the code: every command the guide names has a help stanza, its flags exist in `tumwater help`, its quoted merge-error strings match the code, and its githubIssues config keys are real (planned 2026-12-07 by the plan role; independent of the Paseo series and of the pending template-ids entry; touches a new test/docs-steering.test.ts reading HELP/helpStanzas from src/cli/cli-help.ts, src/cli/cli-help-text.ts, src/merge/merge-git.ts and GITHUB_ISSUES_KEYS from src/config/config-schema.ts)

**Goal.** docs/steering.md is the operator's primary guide, and it names commands, flags and error
strings the CLI must actually have. Today nothing checks that: a renamed command or flag, or a
changed merge-error message, leaves the guide silently wrong. A docs-parity test makes the guide
fail the build when it drifts, the way test/cli-doc.test.ts already pins docs/cli.md.

**Approach.** New test file test/docs-steering.test.ts, modeled on test/cli-doc.test.ts (reads
the doc with fs, imports `HELP` and `helpStanzas` from src/cli/cli-help.js):
- Commands: extract every backticked `tumwater <word>` occurrence in docs/steering.md
  (regex `` /`tumwater ([a-z][a-z-]*)/g ``), dedupe, and assert each word is a command named by
  `helpStanzas(HELP)` — the doc currently names start, guide, prompt, questions, init, status,
  history, backlog, doctor, issues, plan, bug, land, logs and help, all with stanzas.
- Flags: extract every backticked long flag (`` /`(--[a-z][a-z-]*)/g `` — currently `--role`,
  `--top`, `--bottom`, `--retire`) and assert each appears in the whitespace-collapsed `HELP`
  text, the same collapsed-text search test/cli-doc.test.ts uses for numeric caps.
- Error strings: the guide quotes `main moved outside the merge lock` and `fast-forward failed:`
  (the "Do not git merge" section); read src/merge/merge-git.ts as text and assert each quoted
  string appears verbatim in it (the code builds them as template literals beginning with exactly
  those prefixes).
- Config keys: extract the backticked `githubIssues.<key>` mentions in the guide (currently
  `scanIntervalMinutes`, `mirrorLabel`, `close`) and assert each is in `GITHUB_ISSUES_KEYS`
  exported by src/config/config-schema.ts.
No source change; tests only.

**Files touched.** test/docs-steering.test.ts (new).

**Acceptance criteria.**
- The new test file passes against the current tree: all four assertions above hold with the
doc's present commands, flags, error strings and keys (verified by reading the doc and the code
when planning).
- Each assertion fails on its own drift: a doc naming a command with no help stanza (e.g. adding
  `tumwater frobnicate` to the guide), a flag absent from HELP, an error-string edit in
  src/merge/merge-git.ts, or a `githubIssues.<key>` renamed out of GITHUB_ISSUES_KEYS each
  produces a failing test — the expected values are read from the doc/code contract, never
  computed by calling the code under test.
- The test names what drifted in its assertion message (the missing command, flag, string or key).

### Pin docs/feature-project-templates.md's listed template ids to the code catalog, and correct the "five good defaults" count the doc states (planned 2026-12-07 by the plan role; independent of the Paseo series; touches docs/feature-project-templates.md and a new test/docs-project-templates.test.ts reading templateIds() from src/init/init-templates.ts)

**Goal.** A template id shipped in `src/init/init-templates.ts` cannot miss from the feature doc
that describes the catalog, and the doc stops stating a count that contradicts the ids it lists
itself: today the doc's rationale says "five good defaults" while it lists four ids and the code
ships four (`blank`, `python-cli`, `node-cli`, `static-site` — pinned by test/init-templates.test.ts).

**Approach.**
- New `test/docs-project-templates.test.ts`: import `templateIds` from
  `src/init/init-templates.ts`, read `docs/feature-project-templates.md`, and extract the ids the
  doc lists in its "Templates shipped at launch" bullet list (each bullet reads
  `` `<id>` `` — a `` /\s*-\s+`([a-z-]+)`/ `` style match inside that section is enough).
  Assert the listed id set equals `templateIds()` exactly: a code id missing from the doc fails,
  and a doc id the code does not ship fails too.
- `docs/feature-project-templates.md`: change "five good defaults" to "four good defaults" in the
  Rationale section so the stated count matches the listed and shipped ids.

**Files touched.** docs/feature-project-templates.md; test/docs-project-templates.test.ts (new).
No source change — `src/init/init-templates.ts` is read, not edited.

**Acceptance criteria.**
- The new test passes on the tree as it stands (the doc's four listed ids equal
  `templateIds()` after the count-word fix).
- The test fails when a template id is added to `INIT_TEMPLATES` without the doc listing it, and
  fails when the doc lists an id the code does not ship — one id dropped from either side is
  caught.
- docs/feature-project-templates.md no longer names a template count that contradicts its own
  list.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
