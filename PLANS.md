# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Pin the six remaining quoted defaults in docs/how-it-works.md — `maxConcurrentChecks` (2), the maintenance permit floor (2 at the default `maxConcurrent` of 6), `diskReclaimGB` (40), `worktreeIdleReclaimHours` (24), the self-redeploy restart cooldown (4 hours) and the dashboard's daily-cap default (50) — to the code constants they cite, in test/docs-how-it-works.test.ts (planned 2026-12-07 by the plan role; independent of the waiting Paseo series — no waiting or pending entry touches this doc or test; extends the landed docs-parity pattern from PLANS-DONE "The numeric defaults docs/how-it-works.md quotes are pinned"; verified: every figure currently agrees with code, so the docs half is a no-op and the deliverable is the six new `pinned()` cases; anchors src/config/config.ts `defaultConfig` (`maxConcurrentChecks`, `maxConcurrent`, `diskReclaimGB`, `worktreeIdleReclaimHours`, `maxDailyCostUsd`), src/concurrency/semaphore.ts `maintenanceFloorCount`, src/redeploy/redeploy-policy.ts `RESTART_COOLDOWN_MS`, src/text/datetime.ts `HOUR_MS`; touches test/docs-how-it-works.test.ts and docs/how-it-works.md only where a quoted figure disagrees)

**Goal.** A retune of any of these six defaults cannot leave the operator guide stale: the
existing test already pins the timeouts, quarantine figures, fallback cool-down and note caps;
these six quoted figures are the remaining unpinned ones with an exported constant to cite.

**Approach.**
- One new `test(...)` case per figure in test/docs-how-it-works.test.ts, using the file's
  existing `pinned()` helper (doc regex + constant comparison):
  - `\`maxConcurrentChecks\` (default 2)` vs `defaultConfig().maxConcurrentChecks`.
  - The maintenance permit floor sentence "so 2 at the default 6": capture both figures with
    `/so (\d+) at the default (\d+)/` and assert 2 === `maintenanceFloorCount(cap)` and
    6 === `defaultConfig().maxConcurrent` (import `maintenanceFloorCount` from
    src/concurrency/semaphore.ts).
  - `\`diskReclaimGB\` (default 40; 0 disables)` vs `defaultConfig().diskReclaimGB`.
  - `\`worktreeIdleReclaimHours\` (default 24; 0 disables)` vs
    `defaultConfig().worktreeIdleReclaimHours`.
  - "restarts, at most once every 4 hours" vs `RESTART_COOLDOWN_MS / HOUR_MS` (imports from
    src/redeploy/redeploy-policy.ts and src/text/datetime.ts).
  - "unsetting the daily spend cap restores the default 50" vs
    `defaultConfig().maxDailyCostUsd`.
- Each regex must match the prose exactly as it stands today (all six sentences verified
  present); no doc edit unless a figure disagrees with its constant.

**Acceptance criteria.**
- test/docs-how-it-works.test.ts passes on the current tree, and each new case fails when the
doc's figure or the cited constant changes by one (off-by-one in either side trips
`pinned()`'s string comparison).
- The project's check is green; docs/how-it-works.md is byte-unchanged unless a quoted figure
  disagrees with its constant, in which case the doc is corrected to the constant.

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
