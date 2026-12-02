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



### `tumwater-team status` names the configured quiet-hours window in its header — `quiet 23:00-07:00`, or `quiet until 07:00` while it holds — so a run reading its team sees why idle roles start no new runs instead of reading a bare `running` header (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the `tumwater role <id>` instructions-length entry, which takes src/roles/role-render.ts, src/ui/gui/gui-client-drawer-config.ts, src/ui/gui/gui-client-drawer.ts, test/role-view.test.ts, test/gui-client-drawer.test.ts and docs/cli.md's role row, and the `tumwater principles` entry, which takes src/cli/cli-principles-command.ts, src/cli.ts, src/cli/cli-help-text.ts, test/cli-principles-command.test.ts, docs/cli.md's new row and docs/how-it-works.md's Prompts paragraph; this entry takes none of those files and edits a different docs/how-it-works.md paragraph; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `tumwater-team status` already names the two team-wide holds an operator sets from
outside — a team pause (`paused`, with its countdown and reason) and a scheduled stop — but
not the third: a configured `quietHours` window, during which the gate starts no new role
runs. Both surfaces that show the team header do not agree today: `tumwater status` renders
`quietBadge` (`· quiet 23:00-07:00` standing, `· quiet until 07:00` while the hold is on),
while `tumwater-team status` omits it entirely. A run that reads `tumwater-team status` to see
why its colleagues are idle sees only `team: running · main check …` and has to infer the
schedule. Add the same fragment to the team view's header, from the same snapshot fields and
the same badge helper, so the two headers cannot disagree.

**Approach.**
- src/team-cli.ts: import `quietBadge` from `./ui/badges.js` (the same helper
  `src/ui/status-render.ts` uses) and, in `statusLines`, compute
  `const quiet = quietBadge(snap.quietHours, snap.inQuietHours);`. Insert `${quiet}` in the
  header between `${stop}` and the ` · ${mainCheckText(...)}` segment, so a configured window
  reads `team: running · quiet 23:00-07:00 · main check …` and an active one reads
  `team: running · quiet until 07:00 · main check …`. With quiet hours off (the default),
  `quietBadge` returns `""`, so the header is byte-identical to today. Update the
  `statusLines` doc comment to list the quiet-hours fragment with the pause and stop markers.
- test/team-cli.test.ts: two new cases against `fixtureTeam()`-style initialized roots whose
  `tumwater.json` sets `quietHours`. Derive each window from the test's own local clock, never
  from the code under test: for the standing case use a same-day window starting 90 minutes
  from now and ending 150 minutes later, and assert the header carries
  `quiet <start>-<end>` (formatted `HH:MM` by the test's own pad helper); for the active case
  use a window starting 30 minutes before now and ending 30 minutes after, and assert it
  carries `quiet until <end>`. Both windows are far from their boundaries, so a test that runs
  across a minute tick still lands inside/outside as intended. Leave the existing header
  assertion (`/^team: stopped · main check not run yet/`) unchanged — it pins the unset
  header.
- docs/how-it-works.md's `tumwater-team` paragraph: beside "the team's pause and a scheduled
  stop", name the configured quiet-hours window and the two readings (`quiet 23:00-07:00`
  standing, `quiet until 07:00` while it holds), the same words `tumwater status` shows.

**Acceptance criteria.**
- On an initialized repo with `"quietHours": "23:00-07:00"` and the local clock outside the
  window, `tumwater-team status`'s first line contains ` · quiet 23:00-07:00 · ` between the
  team state and main's check; with the local clock inside the window it contains
  ` · quiet until 07:00 · ` there instead.
- With no `quietHours` in `tumwater.json`, the first line is unchanged from today's output
  (`team: <state> · main check …`), with no extra separator.
- The role lines, merge-queue lines, `tumwater-team runs` view, 4 KB bound and read-only rule
  are unchanged; the command still never writes under `<root>/.tumwater`.
- `test/team-cli.test.ts` passes with the new cases, and `node scripts/tsc.mjs --incremental`
  passes.

**Do not.** Change `quietBadge`, `quietHoursStatus`, the quiet-hours gate or its events, the
`tumwater status` header, per-role quiet hours (`quietHoursPerRole`), or add quiet-hours
fields to `tumwater-team runs`.

### The dashboard's Settings view gains a read-only Principles card showing PRINCIPLES.md and its `principles: N of 4000 chars` usage line, the browser twin of `tumwater principles`, so an operator editing the brief sees how full the principles stand without leaving the dashboard (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, and the `tumwater-team status` quiet-hours entry, which takes src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` paragraph; this entry edits a different docs/how-it-works.md paragraph, the Settings one, and takes none of those code files; touches src/gui/gui-admin-endpoints.ts src/gui/gui-endpoints.ts src/gui/gui-server.ts src/ui/gui/gui-client-settings.ts test/gui-endpoints.test.ts test/gui-client-settings.test.ts docs/how-it-works.md)

**Goal.** `tumwater principles` (landed 2026-12-02) prints PRINCIPLES.md and its
`principles: N of 4000 chars` usage line, and the Settings view already shows the brief with
its own usage line in `#briefcard`. PRINCIPLES.md has no dashboard read surface at all: an
operator who edits the brief in Settings must open a terminal or run `tumwater doctor` to see
how full the principles stand. Add a read-only Principles card beside the Brief card, backed by
an `/api/principles` endpoint that serves the same `{ file, text, chars, maxChars }` object
`tumwater principles --json` prints. PRINCIPLES.md stays edited only by the director and
steward, so the card has no textarea and no Save button; it names that rule in the card.

**Approach.**
- src/gui/gui-admin-endpoints.ts: add `handlePrinciples(res, root)`, modelled on `handleBrief`
  and the CLI command's reader rather than `readPrinciples` (which truncates): read
  `path.join(root, "PRINCIPLES.md")` with `readRegularTextOrNull`, trim it, and answer 200 with
  `{ file: "PRINCIPLES.md", text, chars: text.length, maxChars: PRINCIPLES_MAX_CHARS }`. A null
  read answers 404 `{ error: "no PRINCIPLES.md found — run tumwater init first" }`, the CLI's
  wording. Import `PRINCIPLES_MAX_CHARS` from `../prompt/principles.js` so the card and the cap
  cannot disagree.
- src/gui/gui-endpoints.ts: export `handlePrinciples` from the `gui-admin-endpoints` line, and
  name it in that file's header comment where `handleBrief` is named.
- src/gui/gui-server.ts: import `handlePrinciples` and add
  `"GET /api/principles": (_req, res) => handlePrinciples(res, root),` beside the
  `GET /api/brief` route.
- src/ui/gui/gui-client-settings.ts: add `<div class='card' id='principlescard'><div
  class='empty'>Loading…</div></div>` after `#briefcard` in the Settings view markup. Add
  `async function fetchPrinciples()` beside `fetchBrief`: on success render
  `<strong>Principles</strong> <span class='settings-key'>PRINCIPLES.md</span>`, a
  `<div class='settings-key' id='principles-usage'>N of 4000 chars</div>`, and the escaped
  whole text in a read-only `<pre class='principles-text'>`; on a fetch error render
  `errorPanel("Principles could not load", err, "empty")`. Include one line under the usage:
  `Only the director and steward edit this file.` The card is not a form. Call
  `fetchPrinciples()` wherever the Settings open path already calls `fetchBrief()`.
- test/gui-endpoints.test.ts: beside the `/api/brief` case, assert the initialized repo's
  `/api/principles` body against the file read directly (file, trimmed text, its length, 4000),
  assert a repo without PRINCIPLES.md answers 404 with the CLI sentence, and assert an
  over-cap file (4001 non-whitespace characters) still returns the whole text and
  `chars: 4001`.
- test/gui-client-settings.test.ts: extend the `SettingsFns` interface with
  `fetchPrinciples(): Promise<void>` and add a case beside the Brief card's: with a stubbed
  `getJson` returning `{ file, text: "a <b> & c", chars, maxChars: 4000 }`, `fetchPrinciples()`
  fills `#principlescard` with the escaped text, `id='principles-usage'` carrying
  `N of 4000 chars`, and no `<textarea>` or `Save` button; a rejected fetch renders
  `Principles could not load`. Keep the existing Brief card expectations unchanged.
- docs/how-it-works.md's Settings paragraph (the one naming the curated config rows, the Health
  check card and the GitHub issues card): one sentence that the view's read-only Principles card
  shows `PRINCIPLES.md` with its `principles: N of 4000 chars` usage line, and only the director
  and steward edit that file.

**Acceptance criteria.**
- On an initialized repo whose PRINCIPLES.md is exactly `# Principles\n\n- Keep it small.\n`,
  `GET /api/principles` answers 200 with `{ file: "PRINCIPLES.md", text: "# Principles\n\n- Keep
  it small.", chars: 30, maxChars: 4000 }`.
- On a repo with no PRINCIPLES.md, `GET /api/principles` answers 404 with error containing
  `no PRINCIPLES.md found — run tumwater init first`.
- A PRINCIPLES.md holding 4001 non-whitespace characters comes back whole with `chars: 4001` and
  no truncation marker.
- Opening the Settings view runs `fetchPrinciples()`: `#principlescard` shows `Principles`,
  `PRINCIPLES.md`, `<chars> of 4000 chars`, the whole text escaped exactly as `esc()` escapes
  it, and `Only the director and steward edit this file.`, with no editor control and no Save.
- A failed principles fetch renders the card's error panel, and the Brief card, config rows,
  Health check card and issues card are unchanged.
- `test/gui-endpoints.test.ts`, `test/gui-client-settings.test.ts` and the client-script tests
  that include the Settings view pass, and `node scripts/tsc.mjs --incremental` passes.

**Do not.** Add a write/edit path for PRINCIPLES.md in the dashboard, change
`PRINCIPLES_MAX_CHARS`, `readPrinciples`, `principlesOverCap` or the doctor `principles` row,
change `tumwater principles` or the brief endpoint/card, or add a CLI flag.

### `tumwater-notes lesson list` and `tumwater-notes show` name each lesson's own text size in UTF-8 bytes against the 300-byte per-lesson cap, so a role at the 12-lesson / 2 KB store cap sees which lesson to retire instead of guessing (planned 2026-12-02 by the plan role; independent of the waiting Test CPU part 2/4 entry, which takes test/helpers/cli-harness.ts, test/cli-harness.test.ts, test/cli-harness-parity.test.ts and DEVELOPMENT.md, the `tumwater-team status` quiet-hours entry, which takes src/team-cli.ts, test/team-cli.test.ts and docs/how-it-works.md's `tumwater-team` paragraph, and the Settings Principles card entry, which takes src/gui/gui-admin-endpoints.ts, src/gui/gui-endpoints.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-settings.ts, test/gui-endpoints.test.ts, test/gui-client-settings.test.ts and docs/how-it-works.md's Settings paragraph; this entry takes none of those files and edits docs/how-it-works.md's role-notes paragraph; touches src/roles/role-notes-write.ts src/notes-cli.ts test/role-lessons.test.ts test/notes-cli.test.ts docs/how-it-works.md)

**Goal.** A role's lessons store is capped at 12 lessons, 2048 bytes for the whole file and
300 bytes for one lesson's text. `tumwater-notes lesson list` and `tumwater-notes show` print
each lesson's canonical line and one store-wide usage line, so a role at or past a cap sees how
full the store stands but not which lesson to retire. Add each lesson's own text size to both
listings, measured in UTF-8 bytes against the 300-byte per-lesson cap — the same number
`validateRoleLesson` checks — so a run choosing a lesson to replace or retire can see which
ones are large. The store file, the run prompt's `<role-lessons>` block, `tumwater role <id>`
and the dashboard role drawer keep their exact current shape; this is a listing change for the
notes command only.

**Approach.**
- src/roles/role-notes-write.ts: add `export function roleLessonListLine(l: RoleLesson): string`
  returning `` `${roleLessonLine(l)} (${Buffer.byteLength(l.text, "utf8")} bytes)` ``. Its doc
  comment says it is the display-only listing form the notes command uses: it keeps
  `roleLessonLine`'s canonical line as its prefix, and its number is the lesson text's own
  UTF-8 bytes (the per-lesson cap's unit), not the rendered line or the store total. Leave
  `roleLessonLine`, `roleLessonsText`, `renderRoleLessons` and `parseRoleLessons` untouched, so
  the stored file and the prompt/role-view renderings cannot drift.
- src/notes-cli.ts: import `roleLessonListLine`; render `show`'s lessons section with
  `store.lessons.map(roleLessonListLine).join("\n") + "\n"` in `readLessonsText`, and write
  `roleLessonListLine(l)` in `lessonList`'s loop. Update both functions' doc comments to say a
  listed lesson also names its own text size. The usage line, terminal-control stripping and
  empty-store behavior stay as they are.
- test/role-lessons.test.ts: one case for `roleLessonListLine`, worked out from the format: a
  lesson `{ id: "L2", date: "2026-11-13", text: "a durable lesson" }` renders
  `- L2 (2026-11-13): a durable lesson (16 bytes)`, and the same lesson with text `café`
  (4 characters, 5 UTF-8 bytes) renders `(5 bytes)`.
- test/notes-cli.test.ts: update the two exact-output `lesson list`/`show` expectations to
  carry `(5 bytes)` for `first` and `(6 bytes)` for `second`, keep their store-usage lines as
  they are, and assert the lessons file on disk still holds the unsized canonical lines. Add a
  list case whose lesson text is `café` and assert `(5 bytes)`.
- docs/how-it-works.md's role-notes paragraph: in the sentence describing `lesson list` and
  `show`, say each listed lesson also names its own text's UTF-8 byte size against the
  300-byte per-lesson cap, so a role at the store cap can pick the lesson to retire.

**Acceptance criteria.**
- Given the store `<!-- next: L3 -->\n- L1 (2026-11-13): first\n- L2 (2026-11-14): second\n`,
  `tumwater-notes lesson list` prints `- L1 (2026-11-13): first (5 bytes)\n- L2 (2026-11-14):
  second (6 bytes)\n` followed by the unchanged store usage line.
- `tumwater-notes show` prints those same two sized lines before the same usage line, then a
  blank line and the note as today.
- A lesson whose text is `café` lists `(5 bytes)`, not `(4 bytes)`.
- A lesson-less store still prints nothing from `lesson list`, and `show` with no lessons
  store and no note still prints nothing.
- The lessons file on disk after `lesson add`/`replace` still holds the canonical
  `- L<n> (YYYY-MM-DD): <text>` lines with no size suffix, and the run prompt's
  `<role-lessons>` block, `tumwater role <id>`'s Lessons section and the dashboard role
  drawer are unchanged.
- `test/notes-cli.test.ts` and `test/role-lessons.test.ts` pass, and
  `node scripts/tsc.mjs --incremental` passes.

**Do not.** Change `roleLessonLine`, `roleLessonsText`, `renderRoleLessons`, `parseRoleLessons`,
`validateRoleLesson`, the 300-byte/2048-byte/12-lesson caps, the store file format, the run
prompt, `tumwater role <id>`, the dashboard role drawer, the doctor `role notes` row, the
status payload's `roleLessonsOverCap`, or add a `--json` flag or any other option.

## Objections


- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
