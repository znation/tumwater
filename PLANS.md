# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo plugin, part 5a/13: the dashboard records its bound address in `.tumwater/state/gui.json` while it listens and removes it when it closes, and `tumwater paseo status` reports `dashboardUrl` only for a live loopback bind without a token (planned 2026-12-07 by the plan role, reworking the operator's part 5/13: the feature role returned its plan defect — the design does not match Paseo plugin SDK 0.18.2 — and the defect named this tumwater-side half sound; sibling 5b/13 builds the plugin surface on it; design in plans/paseo-plugin.md "Status at a glance"; requires Paseo plugin part 1b/13, part 2/13 and part 4/13 landed; touches src/gui/gui-server.ts src/paths.ts src/paseo/paseo-status.ts test/cli-gui.test.ts test/paseo-status.test.ts)

**Needs review 2026-12-07 by feature: plan defect — the deliverable already exists on main**: commit 5cd9a64d implemented this entry (guiAddressPath in src/paths.ts, the bind-record write/removal in src/gui/gui-server.ts, readDashboardUrl in src/paseo/paseo-status.ts, and both acceptance tests in test/cli-gui.test.ts and test/paseo-status.test.ts) and already moved the entry to PLANS-DONE.md ("Paseo plugin, part 5a/13 …" under ## Done, stamped done 2026-12-07 by the feature role); the plan-split merge 28090cdb9 re-added this copy to ## Planned from a pre-implementation base, duplicating it. Nothing here is left to build — retire this duplicate.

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

### Correct the per-role daily cap's described behavior in docs/feature-per-role-spending.md and docs/implementation-per-role-spending.md — the pause event is `role_cap_paused` (with `role_cap_warning` at 80%), the hold lifts at local midnight or a live config edit that raises/removes the cap, never via `tumwater resume --role` — and pin both docs' event names in a test (planned 2026-12-07 by the plan role; independent of the waiting Paseo series — no waiting or pending entry names these two docs; verified drift: both docs claim the cap pause logs a `role_paused` event and that an explicit `tumwater resume --role <id>` clears the hold early, but src/gates/role-cap-gates.ts emits `role_cap_paused` (in NOTIFY_EVENT_TYPES, src/events/event-notify.ts) and its doc states the verdict is stateless — no marker is written, "the lift is a config edit or midnight", and `resume --role` lifts only the operator's own pause marker (src/cli/cli-operator-commands.ts `resumeRole`); docs/how-it-works.md's "Spend and pausing" section already describes the shipped behavior correctly and is the wording model; touches docs/feature-per-role-spending.md docs/implementation-per-role-spending.md and a new test/docs-per-role-spending.test.ts)

**Goal.** An operator reading the per-role-spending docs learns the truth: when a role's own
spend reaches its `maxDailyCostUsdPerRole` cap, the role logs `role_cap_paused` (after a
`role_cap_warning` at 80%), starts no new runs until local midnight or a live config edit
raises or removes the cap — and `tumwater resume --role <id>` will NOT lift the hold, because
the cap gate writes no pause marker.

**Approach.**
- docs/feature-per-role-spending.md: in the "Budget gates" bullet and the "Constraints and
  notes" pause bullet, replace the `role_paused` claim with `role_cap_paused` (mentioning
  `role_cap_warning` at 80% as the advance signal) and replace "an explicit `tumwater resume
  --role <id>` also clears it early" with the shipped lift conditions (local midnight, or a
  live config edit raising/removing the cap; `resume --role` lifts only an operator pause).
- docs/implementation-per-role-spending.md: same correction in Stage 3 steps 2-3 — the event
  name and the clearing path — keeping the doc's stage-plan shape.
- New test/docs-per-role-spending.test.ts (node:test, following the standalone docs-pin shape
  of test/docs-project-templates.test.ts): read both docs and assert (a) each names
  `role_cap_paused` in backticks, (b) neither backtick-names `role_paused` (a whole-token
  regex, so `role_cap_paused` does not match it), and (c) `role_cap_paused` is a member of
  the imported NOTIFY_EVENT_TYPES, so the pin fails if the event is renamed or removed.
  No source change.

**Acceptance criteria.**
- Both docs describe the cap pause as logging `role_cap_paused` (with the `role_cap_warning`
  80% signal), lifted at local midnight or by a live config edit, and neither claims
  `tumwater resume --role` clears the hold; the test fails if either doc reintroduces a
  backticked `role_paused` claim or drops the `role_cap_paused` name.
- The new test passes, and passes against a deliberately reintroduced `role_paused` mention
  (one plausible regression: an editor restoring the old wording — the whole-token regex and
  the NOTIFY_EVENT_TYPES membership check each catch one side of it).
- No src/ file and no other doc changes; docs/how-it-works.md is untouched (already correct).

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
