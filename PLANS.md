# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Test CPU, part 2/4: the test harness runs eligible CLI commands in-process, behind a parity guard and a child-mode switch (planned 2026-11-30 by the operator; requires Test CPU part 1/4 landed; touches test/helpers/cli-harness.ts test/cli-harness.test.ts test/cli-harness-parity.test.ts DEVELOPMENT.md)

**Goal.** Use part 1/4's `runCli` for the bulk of the suite's 2,159 CLI starts.
test/helpers/cli-harness.ts's `cli()` (1,694 call sites) and `runCli()` (168) make up most of
them. The commands are mostly read and backlog commands: `role` 249, `plan` 169, `prompt` 167,
`history` 152, `report` 152, `logs` 141, `bug` 103, `questions` 83, `issues` 78, `reviews` 73,
`diff` 69, `salvage` 62. Expected saving: about 230 CPU-s per unit-tier run after CPU hot paths
1–2, about 400 CPU-s before (plans/test-cpu.md).

**Approach.**
- `cliWithEnv(cwd, env, args)` (and so `cli`/`runCli`) runs in-process through
  `runCli(args, { cwd, out, err })` when *all* of these hold:
  - `env` adds or overrides nothing (`cli`/`runCli` pass `{}`).
  - `process.env.PATH` equals the PATH this worker started with (captured at import), so no fake
    git, npm or agent sits first on PATH.
  - `args[0]` is on an explicit allowlist in cli-harness.ts. It starts with the read and backlog
    commands above and excludes `start`, `run`, `tick`, `gui`, `restart`, `stop`, any `--follow`
    form, every `--edit` form (it launches an editor), and every command part 1/4's docblock
    lists as changing process-wide state.
  - `TUMWATER_TEST_CLI` is not `child`. Setting `TUMWATER_TEST_CLI=child` sends every call to a
    child, for bisecting a failure that might come from in-process mode.
- Otherwise the call spawns exactly as today. `spawnCli` (streaming) always spawns.
- In-process results keep the `CliResult` shape: `code`, plus `stdout`/`stderr` assembled from
  the sink. A `CliExit` sentinel caught by anything other than `runCli` must fail loudly. If a
  command resolves while `io.err` holds a `fail` line but the code is 0, throw in the harness
  with the command named: that is a swallowed sentinel.
- New test/cli-harness-parity.test.ts. On one initialized repo with a few plans, bugs, questions
  and history rows, run every allowlisted command form the suite uses, at least one each with and
  without `--json`, both ways (child, then in-process). Assert identical code, stdout and stderr,
  and that `process.getActiveResourcesInfo()` has no more entries after the in-process call than
  before. This file always runs both modes, whatever `TUMWATER_TEST_CLI` says.
- DEVELOPMENT.md: one paragraph on the two modes, the allowlist rule (add a command only with a
  parity case), and `TUMWATER_TEST_CLI=child`.

**Acceptance criteria.**
- The full unit tier passes in both modes: default, and `TUMWATER_TEST_CLI=child npm run
  test:rerun`.
- test/cli-harness-parity.test.ts covers every allowlisted command and passes.
- A spawn census of the default run (cpu-hot-paths.md appendix) counts at most 500 `node …
  dist/src/cli.js` children (2,159 before). An uninstrumented run's user+sys CPU drops by at
  least 150 CPU-s from the same build in child mode, interleaved over two runs per mode.
- test/cli-harness.test.ts's existing cases pass, plus new ones: a call with an env override
  spawns; a call with a fake dir prepended to PATH spawns; `gui` spawns.

### `tumwater role <id>` and the dashboard role drawer name the backlog entry the role currently holds and how long it has held it, so inspecting a role shows its claim without consulting the status table (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md; the dashboard claim-age entry takes src/ui/status-payload.ts, src/ui/gui/gui-client-roles.ts, test/status-payload.test.ts, test/gui-client-roles.test.ts and docs/how-it-works.md's parallel-instances sentence; the `tumwater status` claim-age entry takes src/ui/status-model.ts, src/ui/status-render.ts, test/status-model.test.ts and test/status-render.test.ts; none names src/roles/role-view.ts, src/roles/role-view-types.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts or docs/cli.md's role row; touches src/roles/role-view-types.ts src/roles/role-view.ts src/roles/role-render.ts src/ui/gui/gui-client-drawer.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md)

**Goal.** `RoleViewPayload` is the one shape behind `tumwater role <id>`, its `--json`
document and the dashboard role drawer. It reports identity, model, notes, schedule and the next
run's assembled prompt, but not the backlog entry the role currently holds, even though
`previewRun` already loads the `state.claim` that carries it. The status table and
`tumwater-team status` show the claim; an operator inspecting one role should not have to look
elsewhere. Add the claim to the payload and render it in both surfaces, with the same `at`
stamp and age guard the other claim surfaces use.

**Approach.**
- src/roles/role-view-types.ts: add
  `claim?: { title: string; file: "PLANS.md" | "BUGS.md"; at: number }` beside the schedule
  fields. Its doc comment says it is present only when the role holds a claim, names the entry's
  document, and that `at` is the assignment stamp (`0` after the foreign-stamp heal in
  `healNestedRecords`).
- src/roles/role-view.ts: `previewRun` already returns `state`, so add
  `claim: RunnerState["claim"]` to `AssemblePayloadParams`, pass `claim: state.claim` from
  `rolePayload`, and add a `claimFields(p)` builder returning
  `claim ? { claim: { title: claim.title, file: claim.file, at: claim.at } } : {}`. Spread it
  after `scheduleFields` in `assemblePayload` and name it in that function's builder-list
  doc comment.
- src/roles/role-render.ts: add `claimLine(p, now)` returning `[]` when `p.claim` is absent and
  otherwise `- Claim: "<title>" (<file>, held <humanAgo(at, now)>)`, dropping the
  `, held …` clause when `at` is not finite or is `0`. Append it after `scheduleLine(p, now)`
  and before `recentRunsSection(p)` in `renderRoleMarkdown`.
- src/ui/gui/gui-client-drawer.ts: in `drawerRoleSection`, read `view.claim` with the same
  guards (string `title`/`file`, finite `at`), and prepend a muted claim line to the role
  section's `body`: `Claim: "<title>" (<file>, held <fmtAgo(at)>)`, dropping the `, held …`
  clause for a `0`/non-finite stamp. A missing or malformed claim adds nothing, so a claim-less
  drawer stays as today.
- docs/cli.md's role row (the `Watch one role` line): add the held entry and its age to the
  list of what one role's standing reports.
- test/role-view.test.ts: add a test that saves a `freshRunnerState("feature")` carrying
  `claim: { file: "PLANS.md", key: "plan-a", title: "Plan A", at: NOW - 2 * 60 * 60_000,
  source: "assigned" }`, asserts `rolePayload(dir, "feature", NO_MODELS, new Date(NOW)).claim`
  equals that title/file/at, and asserts `renderRoleMarkdown(payload, NOW)` contains
  `- Claim: "Plan A" (PLANS.md, held 2h ago)`. Add a `at: 0` case asserting
  `- Claim: "Plan A" (PLANS.md)` and no `held`; assert a claim-less role has no `claim` key
  and no `- Claim:` line.
- test/gui-client-drawer.test.ts: add a drawer test whose `/api/role?role=clean` response
  carries `claim: { title: "Plan A", file: "PLANS.md", at: Date.now() - 2 * 60 * 60_000 }` and
  assert the painted role section matches `Claim: "Plan A" (PLANS.md, held 2h ago)`; assert a
  payload with no claim paints no `Claim:` line.

**Files touched.** src/roles/role-view-types.ts, src/roles/role-view.ts,
src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts,
test/gui-client-drawer.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given a runner state whose claim is on PLANS.md, titled `Plan A`, stamped two hours before
  `tumwater role feature` renders, the output contains
  `- Claim: "Plan A" (PLANS.md, held 2h ago)` and the `--json` payload's `claim` is
  `{ title: "Plan A", file: "PLANS.md", at: <that stamp> }`.
- Given the same claim with `at: 0` (the healed foreign-stamp value), the line reads
  `- Claim: "Plan A" (PLANS.md)` with no `held` text.
- Given a role with no claim, the payload carries no `claim` key and the render carries no
  `- Claim:` line, so its document is unchanged from today's.
- Given the drawer's `/api/role` payload carries that two-hour claim, the role section shows
  `Claim: "Plan A" (PLANS.md, held 2h ago)`; a payload with no claim, or a malformed one,
  shows no claim line.
- The existing role-view and drawer tests pass.

**Do not.** Change the claim store, assignment, release or `CLAIM_IDLE_MAX_MS`; change the
status table, `tumwater-team status` or src/ui/status-payload.ts (in flight); add a CLI flag,
route or card; take the claim from the drawer's status payload (it comes from `/api/role`);
change the next-run prompt or its preview.

### The dashboard's Usage view charts each model selector's output tokens, real spend and estimated spend, the browser twin of the report's `Tokens by model`, `Cost by model` and `Estimated by model` lines, so a mixed-provider team sees which exact selector burned the window's tokens and money (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, and the role-claim entry takes src/roles/role-view-types.ts, src/roles/role-view.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row; neither names src/ui/gui/gui-client-report.ts, src/ui/gui/gui-client-report-chart.ts or test/gui-client-report.test.ts; touches src/ui/gui/gui-client-report-chart.ts src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)

**Goal.** The day report ranks each model selector's runs (`Runs by model`), output
  tokens (`Tokens by model`), real spend (`Cost by model`) and API-equivalent subscription
  spend (`Estimated by model`). The dashboard Usage view charts only `Runs by model`; its
  tokens and spend charts are keyed by role, provider and backend, so a team mixing
  providers cannot see in the browser which exact selector spent the window's tokens or
  money. Add the three model-keyed charts beside `Runs by model`, team-only like the report
  lines.

**Approach.**
- src/ui/gui/gui-client-report-chart.ts: add three functions beside `chartRunsByModel`, each
  `stackChart(data, reportModelOrder(data), <field>, …)` so they share the model order,
  palette, sparse empty slots and legend shape with the runs chart:
  - `chartTokensByModel`: field `tokensByModel`, `(n) => fmtTokens(num(n)) + " output tokens"`,
  `tokenAxis`, integer true.
  - `chartCostByModel`: field `costByModel`, `fmtUsd`, `usdAxis`, false.
  - `chartNotionalByModel`: field `notionalByModel`, `fmtUsd`, `usdAxis`, false.
  - `reportModelOrder` keeps reading `runsByModel`: the report folds every model's tokens and
  spend from a run whose `run_start` named that model, so every model in the three maps has a
  positive `runsByModel` count and the shared order covers them.
- src/ui/gui/gui-client-report.ts: in the Usage render chain, immediately after the
  `Runs by model` term, add three team-only gated blocks in that order — `Tokens by model`
  with `chartTokensByModel`, `Cost by model` with `chartCostByModel`, and
  `Estimated spend by model` with `chartNotionalByModel` — each gated
  `!d.role && seriesHasAny(d, "<field>")`. Use the dashboard's existing
  "Estimated spend by …" wording for the notional chart.
- test/gui-client-report.test.ts: extend the Runs by model area with two cases:
  - a chart case seeding `tokensByModel`, `costByModel` and `notionalByModel` over two days,
  asserting `reportModelOrder`'s order and each chart's segment `<title>` values derived from
  the seeded numbers, and that `seriesHasAny` is false for each field on a model-free series;
  - a chain case asserting each gated term appears exactly once, after the `Runs by model`
  term and in the order above, with the `!d.role &&` guard.

**Acceptance criteria.**
- Given a two-day team report whose days carry `tokensByModel`, `costByModel` and
  `notionalByModel`, the Usage view renders `Tokens by model`, `Cost by model` and
  `Estimated spend by model` cards, each stacked in `reportModelOrder` order with one segment
  per (day, model) that has a positive value.
- Given a day with an empty or absent model map, that chart draws no segment for the day; given
  a report where no day carries the map, the card is not rendered at all.
- Given a role-scoped report, none of the three model cards renders, like `Runs by model`.
- Given a series with `runsByModel` but none of the three maps, the Runs by model card renders
  and the three new cards do not.
- The existing dashboard report tests still pass.

**Do not.** Change the report data, its JSON payload or the CLI report text (the fields and
  lines already exist); change `reportModelOrder` or the Runs by model chart; add a provider
  or backend chart; add an endpoint, card type or CLI flag; edit docs, since the Usage view's
  chart list is not enumerated there.

### The dashboard's Post-merge reviews card gets a Search box matching `tumwater reviews --grep`, the browser twin of the queue's text filter, so an operator finds a review by role, summary, rejection reason or verdict body without scanning every row (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md; the role-claim entry takes src/roles/role-view-types.ts, src/roles/role-view.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row; the Usage model-charts entry takes src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts and test/gui-client-report.test.ts; none names src/gui/gui-operator-commands.ts, src/gui/gui-endpoint-commands.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-pending.ts, test/gui-client-pending.test.ts or test/gui-post-review-accept.test.ts, and this entry edits docs/cli.md's reviews row; touches src/gui/gui-operator-commands.ts src/gui/gui-endpoint-commands.ts src/gui/gui-server.ts src/ui/gui/gui-client-pending.ts test/gui-post-review-accept.test.ts test/gui-client-pending.test.ts docs/cli.md)

**Goal.** The Pending view's Post-merge reviews card renders the queue from `/api/status`'s
`postReviews`, which deliberately omits each entry's verdict `body`, and offers Role and State
pickers but no text search. `tumwater reviews --grep <text>` already searches the role, role
label, commit, summary, body, rejection reasons, kept finding and last failure. Add a Search box
to the Pending view's static toolbar (the shape the backlog card's Search box uses) and a
`/api/reviews-match?grep=` index endpoint (the shape `/api/backlog-match` uses), so the card can
find a body-only match without bodies riding the 1-second status poll. The search composes with
the Role and State pickers, and clearing it restores every row.

**Approach.**
- src/gui/gui-operator-commands.ts: add `handleReviewsMatch(q, res, root)` beside
  `handlePostReviewShow`. Trim `q.get("grep")`; a missing or blank value answers
  `badRequest(res, "grep required")`. Read `readPostReviews(root)` and send
  `{ indexes }`: the ascending 0-based indexes of the entries `postReviewMatchesGrep(entry,
  needle)` keeps. The list is the same one `/api/status` projects into `postReviews`, so an index
  addresses the card's entries. Import `postReviewMatchesGrep` from
  `../review/post-merge-review-render.js`, and name the new read in the module doc comment.
- src/gui/gui-endpoint-commands.ts: export `handleReviewsMatch` from
  gui-operator-commands beside `handlePostReviewShow`.
- src/gui/gui-server.ts: import `handleReviewsMatch` and route
  `"GET /api/reviews-match"` to `handleReviewsMatch(target.searchParams, res, root)`.
- src/ui/gui/gui-client-pending.ts: add `pendingReviewGrep = recall("pending-review-grep") ||
  ""` and `pendingReviewMatch = null` (the last `{ needle, indexes }` answer). Add
  `fetchPendingReviewMatch()`: on an empty text it clears the match and repaints; otherwise it
  GETs `/api/reviews-match?grep=<trimmed>`, drops an answer whose needle no longer matches
  `pendingReviewGrep`, stores `{ needle, indexes }` and repaints. Add
  `setPendingReviewGrep(text)` that trims, stores `pending-review-grep`, repaints and fetches.
  In `buildPendingView`, add the labelled search input `id='pendingreviewgrep'` with placeholder
  `Search post-merge reviews…` to the static toolbar, set its value from `pendingReviewGrep`,
  and wire its `input` event to `setPendingReviewGrep`.
- `postReviewsHtml(entries, armed, role, state, now, open, since, grep = "", bodyHits = null)`:
  keep each entry's original index while filtering; keep a row only when the Role and State
  pickers keep it and `reviewHit(e, i)` holds, where an empty grep is a hit, otherwise the hit is
  the lowercased grep in the row's displayed fields (role, role label, commit, summary, status
  label, finding note) or `bodyHits` carries the current grep and its `indexes` includes `i`.
  Include the grep in the queue-head's `kept of total` condition. `renderPendingReviews` passes
  `pendingReviewGrep` and `pendingReviewMatch`.
- test/gui-post-review-accept.test.ts: add handler tests for `/api/reviews-match`: a body-only
  match returns that entry's index, matching is case-insensitive, blank and missing `grep` answer
  400, and the indexes address the same entries `statusPayload(root).postReviews` carries.
- test/gui-client-pending.test.ts: extend `reviewViewScope` with `pendingReviewGrep` and
  `pendingReviewMatch` overrides. Add tests for a summary match, a body match through
  `bodyHits`, a stale needle ignored, composition with Role and State, clearing restoring every
  row and the unscoped count, and `setPendingReviewGrep` fetching the trimmed text (and not
  fetching on an empty value).
- docs/cli.md's `tumwater reviews` row: name the card's Search box, the fields it matches, and
  that the verdict body is matched through `/api/reviews-match` rather than carried on
  `/api/status`.

**Files touched.** src/gui/gui-operator-commands.ts, src/gui/gui-endpoint-commands.ts,
  src/gui/gui-server.ts, src/ui/gui/gui-client-pending.ts, test/gui-post-review-accept.test.ts,
  test/gui-client-pending.test.ts, docs/cli.md.

**Acceptance criteria.**
- Given two queued reviews summarized `add x` and `fix y`, typing `fix` in the Pending view's
  Search box leaves the `fix y` row and the queue head reads `post-merge reviews (1 of 2)`;
  clearing the box restores both rows and the unscoped count.
- Given a review whose verdict `body` (not its summary) contains `zebra`, searching `zebra`
  keeps that row because `/api/reviews-match` returns its index; `/api/status` still carries no
  `body`.
- Given Role `clean` and text `fix`, only a clean review matching `fix` shows, and the head
  counts kept rows of the whole queue.
- Given a search matching no entry, the card shows `No post-merge review matches the filters`;
  an answer for an older text never filters the current text.
- `GET /api/reviews-match?grep=ZEBRA` answers `{ indexes: [...] }` for exactly the entries
  `tumwater reviews --grep ZEBRA` keeps, ascending and aligned to `/api/status`'s
  `postReviews`; a missing or blank `grep` answers 400.
- `tumwater reviews --grep` output is unchanged.

**Do not.** Carry `body` on `/api/status`; change `postReviewMatchesGrep`, `readPostReviews`,
  the queue file format, Accept, View or Requeue, the Role and State pickers, or the CLI
  `reviews` flags; add a timer or a new card; renumber or address entries by search position
  (the card addresses by commit).

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
