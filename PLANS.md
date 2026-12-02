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

### The dashboard's Roles card gets a Search box that narrows the grouped table to the roles whose id or label contains the text, so an operator finds one role without scanning every group (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md; the role-claim entry takes src/roles/role-view-types.ts, src/roles/role-view.ts, src/roles/role-render.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row; the Usage model-charts entry takes src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts and test/gui-client-report.test.ts; the Post-merge reviews search entry takes src/gui/gui-operator-commands.ts, src/gui/gui-endpoint-commands.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-pending.ts, test/gui-post-review-accept.test.ts, test/gui-client-pending.test.ts and docs/cli.md's reviews row; none names src/ui/gui/gui-page.ts, src/ui/gui/gui-client-roles.ts, test/gui-client-roles.test.ts or docs/how-it-works.md; touches src/ui/gui/gui-page.ts src/ui/gui/gui-client-roles.ts test/gui-client-roles.test.ts docs/how-it-works.md)

**Goal.** The Roles card is the one long dashboard table with no text filter: it groups about
thirty role rows by state and offers per-row controls, but an operator looking for one role — or
for every instance of one — scans each group. Add a Search box to the card header that keeps only
the roles whose id or displayed label contains the text, case-insensitively, and keeps the group
headers and their counts in step with the kept rows. The filter is remembered across reloads like
the other card searches and is never touched by the one-second status poll.

**Approach.**
- src/ui/gui/gui-page.ts: in the Roles card's `<header class="card-head">` (the one holding
  `roles-title`, Reset counters, Wake later and Wake all), add
  `<label class="roles-grep"><span class="sr-only">Search roles</span><input class="field"
  id="rolesgrep" type="search" placeholder="Search roles…" autocomplete="off"></label>` before the
  Reset counters button. It lives in the static shell, so no poll rewrites it.
- src/ui/gui/gui-client-roles.ts:
  - Inside the `roles-table` region, add `let roleGrep = "";` beside `roleKeys`.
  - Extract the row assembly from `renderRoles` into
    `function roleTableRows(d, needle, selected)`: it runs today's `sortRoles`/`ROLE_GROUPS`
    bucketing, but skips a role whose `` `${l.role} ${roleLabel(l.role)}` `` lowercased does not
    include the trimmed lowercased `needle`, and emits a group header only when that group kept
    at least one row, with the kept count. When `d.roles` is non-empty but every group is empty,
    return one group-styled row whose single cell reads `No roles match "<needle>"` (escaped);
    when `d.roles` is empty, keep today's `No roles are enabled in tumwater.json` row.
    `renderRoles(d)` becomes the `rolestable` class toggle plus
    `patchRoles(roleTableRows(d, roleGrep, openRoleId()))`.
  - After the region (beside the existing `$("rolerows")` listener), initialise
    `roleGrep = recall("roles-grep") || ""`, set `$("rolesgrep").value = roleGrep`, and on the
    input's `input` event set `roleGrep = ev.target.value`, `store("roles-grep", roleGrep)` and
    call `rerender()`. A changed needle changes `patchRoles`' key string and repaints; an
    unchanged one keeps the cell-by-cell patching (a working row's elapsed time keeps ticking).
- test/gui-client-roles.test.ts: add `roleTableRows` to the scope's returned names and its
  interface. Add cases: an empty needle yields every role under today's groups with full counts;
  `feat` keeps feature, feature-2 and feature-3 (case-insensitively) under their own state groups
  and drops qa, clean and any group left empty; `#2` keeps feature-2 through its displayed label;
  `zzz` yields the single `No roles match "zzz"` row; an empty `roles` list yields
  `No roles are enabled in tumwater.json`.
- docs/how-it-works.md: in the Team-view paragraph that describes "the roles grouped by what they
  are doing", add that the Roles card's Search box narrows the rows to the roles whose id or
  label contains the text, case-insensitively, that the group counts follow the kept rows, and
  that the filter is remembered across reloads.

**Files touched.** src/ui/gui/gui-page.ts, src/ui/gui/gui-client-roles.ts,
  test/gui-client-roles.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given the Roles card shows feature, feature-2, qa and clean, typing `feat` leaves only the
  feature rows under their state groups; each header counts only its kept rows, and the qa and
  clean rows and any group left empty disappear.
- Given `zzz`, the table shows `No roles match "zzz"` and no group headers; a team with no enabled
  roles still shows `No roles are enabled in tumwater.json`.
- The search is case-insensitive and matches the label shown in the row (so `#2` keeps
  feature #2) as well as the role id.
- The text is still in the box after a reload, and a status poll while a role works leaves the
  box's text and focus alone and keeps the kept rows' live cells patching.
- `tumwater status` output is unchanged.

**Do not.** Change the role ordering, group names or membership rules, the role rows' cells or
  actions, the role drawer, `tumwater status`, or add a route, a CLI flag, a new poll or a timer.

### The dashboard's Flake quarantine card gets a Search box matching `tumwater quarantine --grep`, so an operator finds one quarantined test by its path or filed-bug heading without scanning the whole card (planned 2026-12-01 by the plan role; independent of the waiting entries — the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, the Post-merge reviews search entry takes src/gui/gui-operator-commands.ts, src/gui/gui-endpoint-commands.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-pending.ts and their tests, and the Roles search entry takes src/ui/gui/gui-page.ts, src/ui/gui/gui-client-roles.ts, test/gui-client-roles.test.ts and a different sentence in docs/how-it-works.md (its Team-view paragraph; this entry edits the Failures-view sentence); none names src/review/quarantine-render.ts, src/ui/gui/gui-client-report.ts, test/quarantine-render.test.ts or test/gui-client-report.test.ts; touches src/review/quarantine-render.ts src/ui/gui/gui-client-report.ts test/quarantine-render.test.ts test/gui-client-report.test.ts docs/how-it-works.md)

**Goal.** The Failures view's Flake quarantine card (`quarantineCardHtml` in
src/ui/gui/gui-client-report.ts) paints one row per quarantined test with View and Release
buttons but offers no text filter, while `tumwater quarantine --grep <text>` already keeps only
the entries whose test path or filed-bug heading contains the text, case-insensitively. Add a
Search box to the card that applies that same match in the browser, so a long quarantine can be
narrowed to one test. Clearing the box restores every row, and an empty quarantine still renders
no card.

**Approach.**
- src/review/quarantine-render.ts: add `bug: string` to `QuarantineViewRow` (the entry's filed-bug
  heading, `""` when none) and set it from `r.bug` in `quarantineViewRows`. The card needs the
  unsquashed heading to match the way `grepQuarantineRows` does; `detail` keeps its 80-character
  squash, so it cannot carry the match. This is the only server-side change: the field rides the
  existing `/api/failures` `quarantine.rows` payload (src/gui/gui-report-endpoints.ts passes the
  rows through unchanged).
- src/ui/gui/gui-client-report.ts, inside the `report-quarantine` block: add
  `let quarantineGrep = "";` beside `quarantineOpen`. Add `function setQuarantineGrep(text)` that
  stores `String(text || "").trim()` in `quarantineGrep`; it returns nothing and does not fetch.
  In `quarantineCardHtml(q)`, keep the existing empty-list early return (an empty quarantine still
  renders nothing) and the open-row reset against the whole `rows` list, then build the kept list:
  an empty `quarantineGrep` keeps every row, otherwise a row is kept when
  `r.test.toLowerCase()` or `String(r.bug || "").toLowerCase()` contains the lowercased
  `quarantineGrep`. Render the card header, then a controls row with
  `<label><span class='sr-only'>Search</span><input class='field' data-action='quarantine-grep'
  type='search' placeholder='Search quarantine…' autocomplete='off' value='<escaped
  quarantineGrep>'></label>`, then either the kept rows' `<ul>` or, when the whole list is
  non-empty and the kept list is empty, `<p class='empty'>no quarantined tests match
  "<escaped quarantineGrep>"</p>`. The open-row detail renders only for a kept row; filtering a
  row out does not clear `quarantineOpen`, so clearing the search restores its open detail.
- src/ui/gui/gui-client-report.ts, inside `wireClicks`: add a `change` listener (the trigger the
  Settings issues search uses: Enter or blur) for `input[data-action='quarantine-grep']` that calls
  `setQuarantineGrep(input.value)` and then `fetchView()`. A `change` trigger means the box is not
  re-rendered mid-typing, and the value painted after the refetch is the kept state.
- test/quarantine-render.test.ts: in the `quarantineViewRows positions and details each entry`
  case, assert `view[0]!.bug` is the filed heading and `view[1]!.bug` is `""`; add a case with a
  filed-bug heading over 80 characters showing `bug` is the whole heading while `detail` stays
  squashed.
- test/gui-client-report.test.ts: add `quarantineCardHtml` and `setQuarantineGrep` to a scope's
  returned names and interface. Add cases: with two rows whose tests are `test/a.test.ts` and
  `test/b.test.ts`, and b's `bug` `"A hidden zebra flake"`, `setQuarantineGrep("ZEBRA")` then
  `quarantineCardHtml` keeps only b's row and its Release button; `setQuarantineGrep("test/A")`
  keeps only a (case-insensitively); `setQuarantineGrep("nope")` yields the
  `no quarantined tests match "nope"` line and no row buttons; `setQuarantineGrep("  ")` restores
  every row; an empty `rows` list still returns `""` whatever the text.
- docs/how-it-works.md: in the sentence naming the Failures view's flake quarantine ("the Failures
  view lists the current flake quarantine below the digest…"), add that the card's Search box
  keeps only the entries whose test path or filed-bug heading contains the text,
  case-insensitively, as `tumwater quarantine --grep` does, and that a search matching none shows
  `no quarantined tests match "<text>"`.

**Files touched.** src/review/quarantine-render.ts, src/ui/gui/gui-client-report.ts,
  test/quarantine-render.test.ts, test/gui-client-report.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- Given a quarantine holding `test/a.test.ts` (unfiled) and `test/b.test.ts` filed under `A hidden
  zebra flake`, typing `zebra` in the card's Search box and pressing Enter leaves only b's row and
  its View and Release buttons; clearing the box restores both rows.
- The match is case-insensitive and covers the test path as well as the filed-bug heading, so
  `TEST/A` keeps a and `ZEBRA` keeps b; a filed-bug heading longer than 80 characters still matches
  on text past the card's squashed `detail`.
- A search matching nothing shows `no quarantined tests match "<text>"` with the box still holding
  the text, and a search of only whitespace shows every row again.
- An empty quarantine still renders no card, and `tumwater quarantine --grep` output is unchanged.

**Do not.** Change the quarantine rows' View or Release behaviour, `quarantineRows`,
  `grepQuarantineRows`, `quarantineViewRows`' `detail` text or ordering, `/api/failures`' digest
  Markdown, `/api/quarantine-show`, or the CLI `quarantine` flags; add a route, a server-side
  filter, a poll or a timer; or persist the search across reloads.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
