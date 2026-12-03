# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `

_None yet._

## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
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

### The dashboard's Inbox Queued tab gets a read-only View per prompt that opens the message in full, the browser twin of `tumwater prompt --show <n>`, so an operator reads a long steering message without opening the Edit box (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the `tumwater report` held-by-gates entry (src/report/, test/report-*.test.ts, src/cli/cli-help-text.ts, docs/how-it-works.md's spend section) and the dashboard Backlog-tile entry (src/ui/gui/gui-client-team.ts, test/gui-client-team.test.ts, docs/how-it-works.md's dashboard-progress paragraph); this entry takes src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-drawer.ts, src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts and src/gui/gui-server.ts, and edits docs/how-it-works.md's Inbox sentence, a different paragraph; it shares test/gui-client-team.test.ts with the Backlog-tile entry only as separate queued-row cases beside the existing prompt-edit cases, and its renderStats cases are untouched; touches src/gui/gui-admin-endpoints.ts src/gui/gui-endpoints.ts src/gui/gui-server.ts src/ui/gui/gui-client-backlog.ts src/ui/gui/gui-client-drawer.ts test/gui-endpoints.test.ts test/gui-client-team.test.ts test/gui-client-drawer.test.ts docs/how-it-works.md)
**Goal.** The dashboard's Inbox Queued tab lists each queued prompt as its 80-character preview, its role, its age and its length, and the only way to read the whole message is Edit, which loads the body into a textarea with Save and risks an accidental write. `tumwater prompt --show <n>` already reads the Nth message in full, read-only; the browser has no twin. Add a View button per queued row that opens the message in the existing detail drawer, verbatim and read-only, beside the landed View twins for quarantine, issues, reviews and salvage.
**Approach.**
- New GET `/api/prompt-show?role=<id>&file=<name>` in src/gui/gui-admin-endpoints.ts as `handlePromptShow`, beside `handlePromptText`. Validate the role with `rejectBadRole` (absent means `DIRECTOR_ROLE`) and the file with `rejectBadQueueFileName`, exactly as `handlePromptText` does. Find the row with `queuedListRows(root, role, listWideScope(root)).find((r) => r.file === file)`: its `text` is the `--show` text (the `tumwater:not-before` marker stripped, the `[image attached: …]` reference lines kept), and it carries `position`, `role`, `file`, `chars`, `queuedAtMs` and `notBeforeMs`. Send `{ ok: true, prompt: row }`; a vanished file sends the shared `okGone(res)` that `/api/prompt-text` already uses. Export it from src/gui/gui-endpoints.ts and route it in src/gui/gui-server.ts beside `GET /api/prompt-text`.
- src/ui/gui/gui-client-backlog.ts: give each queued row a `qbtn("promptview", "View")` before its Cancel/Edit buttons, so it is addressed by the same `data-file`/`data-role` pair. In the row's `rowAction` handler, a `button.rowaction[data-action='promptview']` arm calls `openPrompt(view.dataset.role, view.dataset.file)` and returns. Edit, Move to top/back and Cancel keep their current arms.
- src/ui/gui/gui-client-drawer.ts: add `drawer = { kind: "prompt", role, file }` support. `openPrompt(role, file)` opens the sheet with the loading body and calls `refreshPrompt()`. `refreshPrompt()` fetches `/api/prompt-show?role=…&file=…`; a `gone` answer paints the empty state "No longer in the inbox" with a sentence saying the role already took it or another operator cancelled it; a stale answer for a drawer that moved or closed is dropped, like `refreshEntry`'s key check. On success it paints `drawerhead` with a `Queued prompt` kicker and an `h2` naming the role and the row's `position`, and `entrybody` with the full `text` in an escaped `<pre class="mono">`. Add a `prompt` arm to `refreshDrawer` so the 1 s poll re-reads it, and extend the module's doc comment to mention the prompt sheet. No new CSS class: `.mono` is the existing pre style.
- docs/how-it-works.md: the Inbox-tab sentence gains one clause saying a row's View opens the message in full, read-only, the browser twin of `tumwater prompt --show <n>`.
**Files touched.** src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-drawer.ts, test/gui-endpoints.test.ts, test/gui-client-team.test.ts, test/gui-client-drawer.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- With a prompt queued for `clean` whose queue file carries a `tumwater:not-before` marker and an `[image attached: …]` line, `GET /api/prompt-show?role=clean&file=<basename>` answers 200 `{ ok: true, prompt: { role: "clean", position, file, text, chars, queuedAtMs, notBeforeMs } }`, where `text` is the queue body with the marker line gone and the image line still present, and `position`/`notBeforeMs` match what `tumwater prompt --list --json` reports for that row; an absent `role` reads the director's queue.
- A file that no longer exists answers 200 `{ ok: true, status: "gone" }`; a name failing `rejectBadQueueFileName`, an unknown role, and an unknown/out-of-scope file follow `/api/prompt-text`'s existing 400 or gone rules, not a new wording.
- The Queued tab paints a View button on the director's and a role's rows, addressed by the same `data-file`/`data-role` pair as Cancel and Edit; clicking it opens the drawer with a header naming that role and the prompt's position and a body carrying the full message text, including a line longer than the 80-character preview and the image reference line; no textarea or Save button appears.
- A prompt dequeued before the fetch shows the drawer's "No longer in the inbox" empty state and no text; clicking another row, or Esc, closes the sheet with no stale text left behind.
- Edit still loads the editable body through `/api/prompt-text` and Save replaces it through `/api/prompt-edit`; Move to top, Move to back and Cancel behave as before, and the Plans, Bugs and Questions tabs render unchanged.
- test/gui-endpoints.test.ts covers the `/api/prompt-show` row, its marker/image text and its gone/400 cases; test/gui-client-team.test.ts covers the View button's address and its handler arm; test/gui-client-drawer.test.ts covers `openPrompt`'s full-text paint, its gone state and its stale-answer drop. All three files pass.
- docs/how-it-works.md's Inbox-tab sentence names View and `tumwater prompt --show <n>` as its CLI twin.
**Do not.** Change `tumwater prompt --show`, `readQueuedPromptBody`, `/api/prompt-text`'s response or the Edit textarea; change the 80-character preview, the queue-file format, the row's age/length/role metadata, the other row actions, or the other backlog tabs; add a status-payload field, config knob or CLI flag; or render the message as Markdown — it is shown verbatim in a pre.

### The dashboard's day Usage view names how long each team-wide gate held new runs, the browser twin of the report's `Held by gates` line (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard Inbox-View entry (src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-drawer.ts, their tests, docs/how-it-works.md's Inbox sentence) and the dashboard GitHub-issues-chart entry (src/ui/gui/gui-client-report-chart.ts, src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); this entry adds no src/report change and no chart helper, and it shares gui-client-report.ts and its test with that chart entry only as one new term before the merge-share paragraph and one new test block, while the chart entry adds a term after `Deferred runs by reason` and a helper in the chart file, so whichever lands second rebases; touches src/ui/gui/gui-client-report.ts test/gui-client-report.test.ts)
**Goal.** The CLI day report prints `**Held by gates:** budget 2h · quiet hours 8h · disk floor 30m · maintenance 1h` when any team-wide gate held new runs in the window, and the dashboard's `--since` window renders that Markdown. The dashboard's day Usage view (the 7/14/30/90-day series view) paints the totals tiles, the merge-share paragraph and the cost-per-commit lines but never the held-by-gates line, so an operator reading the last two weeks in the browser cannot see why the team started fewer runs without switching to the CLI.
**Approach.**
- src/ui/gui/gui-client-report.ts, beside `mergeShareText`: add `heldSpanLabel(ms)` — the browser twin of src/text/duration.ts's `durationLabel` (the largest whole d/h/m unit when one divides it, else the composite `1h30m`/`1m30s` form, else `${ms}ms`) — and `heldByGatesText(t)` returning `""` when `t.heldByGateMs` is absent or holds no positive value, else `Held by gates: <label> <span> · …` in the fixed order budget, quiet hours, disk floor, maintenance, skipping a zero or absent gate, exactly as `heldByGatesLine` in src/report/report-render.ts words it (without the Markdown bold markers, since the paragraph is already plain text).
- In the Usage render chain, insert one term directly after the stats grid (`reportSummary(d)`) and before the merge-share paragraph: `(heldByGatesText(d.totals) ? "<p class='muted held-by-gates'>" + esc(heldByGatesText(d.totals)) + "</p>" : "")`. A role-scoped day report carries no `heldByGateMs` (collectReport omits it for a scope), so its view keeps today's markup. No src/report change: collectReport already puts `heldByGateMs` on `totals`, and `/api/report` returns it.
- No docs edit: docs/how-it-works.md does not enumerate the Usage view's lines or charts.
**Files touched.** src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts.
**Acceptance criteria.**
- `heldByGatesText({heldByGateMs:{maintenance:45000,disk:90000,"quiet-hours":5400000,budget:7200000}})` returns `Held by gates: budget 2h · quiet hours 1h30m · disk floor 1m30s · maintenance 45s`, whatever the object's key order; `heldByGatesText({heldByGateMs:{budget:0}})` and a totals with no `heldByGateMs` return `""`.
- `heldSpanLabel` pins the CLI's forms: 7200000→`2h`, 5400000→`1h30m`, 90000→`1m30s`, 1500→`1500ms`, 86400000→`1d`.
- The Usage render chain paints exactly one `<p class='muted held-by-gates'>` when the day window has a hold, after `reportSummary(d)` and before the `merge-share` paragraph; a day payload with no `heldByGateMs` (including a role-scoped one) paints none, and every existing chart, tile and line renders unchanged.
- test/gui-client-report.test.ts passes with the new wording, order, gating and chain-position cases.
**Do not.** Change src/report/ (the fold, `heldByGatesLine`, its ordering or the since Markdown), `/api/report`'s payload, the Usage view's other tiles, charts or lines, the `--since` Markdown render, or add a docs sentence; format the spans with the page's rounding `humanSeconds` instead of the CLI's exact `durationLabel` forms.

### The dashboard's prompt box keeps each target's unsent draft across a page reload, so a long steering message survives a refresh (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry (test/helpers/cli-harness.ts, test/cli-harness*.test.ts, DEVELOPMENT.md), the dashboard Inbox-View entry (src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-backlog.ts, src/ui/gui/gui-client-drawer.ts, their tests, docs/how-it-works.md's Inbox sentence) and the dashboard day-Usage held-by-gates entry (src/ui/gui/gui-client-report.ts, test/gui-client-report.test.ts); none names src/ui/gui/gui-client-composer.ts, test/gui-client-composer.test.ts or docs/how-it-works.md's `Then the prompt box` sentence, and this entry adds no server endpoint, status field, config key or CLI flag; touches src/ui/gui/gui-client-composer.ts test/gui-client-composer.test.ts docs/how-it-works.md)
**Goal.** The composer keeps one unsent draft per target in memory (`drafts`), but a page reload — a browser refresh, a `tumwater start` restart, a re-opened `--gui` tab — loses every draft, so an operator retypes a long steering message. The page already persists card filters through `store`/`recall` in gui-client.ts under `tumwater-<key>`; give each target's draft the same treatment.
**Approach.**
- In src/ui/gui/gui-client-composer.ts, beside `drafts`, add `draftKey(t)` returning `"draft-" + t` (the key `store`/`recall` prefix with `tumwater-`). Right after `promptInput` is read at script load, hydrate the current target once: `drafts[promptTarget] = recall(draftKey(promptTarget)) || ""; promptInput.value = drafts[promptTarget]; autosize(); updateCount();` — `renderComposer` never writes the box, so without this a reload would paint empty until the operator switched targets.
- `setTarget`: after the existing recall swap sets `drafts[promptTarget]`, `store(draftKey(promptTarget), drafts[promptTarget] || "")`; for the incoming target use `drafts[t] !== undefined ? drafts[t] : (recall(draftKey(t)) || "")`, assign it back to `drafts[t]`, then set the box from it.
- The `promptInput` `input` listener: after `autosize()`/`updateCount()`, when `recallIndex === null` (the box holds the live draft, not a recalled sent prompt) set `drafts[promptTarget] = promptInput.value` and `store(draftKey(promptTarget), promptInput.value)`. The guard keeps a reload from restoring a recalled entry as the draft.
- The submit handler's success path, beside `drafts[target] = ""`: `store(draftKey(target), "")`, so a sent prompt does not come back on reload. A refused send already leaves the box text in place and so leaves the stored draft intact.
- `store`/`recall` already swallow a storage error, so a browser with localStorage disabled keeps the per-target in-memory behavior for the session; no try/catch of its own is needed.
**Files touched.** src/ui/gui/gui-client-composer.ts, test/gui-client-composer.test.ts, docs/how-it-works.md.
**Acceptance criteria.**
- With one fake storage, type `fix the flake` for the director and `retest --watch` for qa; a freshly built composer scope over that same storage paints the director's box with `fix the flake` before any target switch, and selecting qa paints `retest --watch`.
- An accepted send clears only that target's stored draft: a fresh scope paints an empty box for it and still restores the other target's draft; a send the server refuses leaves the box and the stored draft intact, so a fresh scope restores it.
- Browsing sent-prompt recall with Up, then reloading, restores the unsent draft rather than the recalled entry.
- A storage whose `getItem` and `setItem` throw leaves the composer working — typing, switching targets, sending — with drafts kept per target in memory for the session.
- Existing composer tests pass: per-target in-memory drafts, the character counter and autosize, image chips and their send, and Up/Down recall restoring the live draft.
- docs/how-it-works.md's `Then the prompt box` sentence adds that each target's unsent draft is remembered across reloads, like the card filters.
**Do not.** Add a server endpoint, config key, `tumwater.json` setting or CLI flag; persist images, the sent-prompt recall history, or the selected target; change the prompt queue format, the send/refusal behavior, or the character counter; let a recalled entry overwrite the live draft's stored slot; or edit any other docs sentence.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
