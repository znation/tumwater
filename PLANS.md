# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### The dashboard's Flake quarantine card gets a View per row that opens the entry in full — the
  whole test path, the whole filed-bug heading, the recurrence line and the kept failing output —
  the browser twin of `tumwater quarantine --show <n>` (planned 2026-11-29 by the plan role; touches src/gui/gui-quarantine-commands.ts src/gui/gui-endpoint-commands.ts src/gui/gui-server.ts src/ui/gui/gui-client-report.ts test/gui-report.test.ts test/gui-client-report.test.ts docs/how-it-works.md)

**Goal.** The Failures view's Flake quarantine card (`quarantineCardHtml`, src/ui/gui/gui-client-report.ts)
offers a Release button per test, but the only text beside it is the `quarantineViewRows` detail
(src/review/quarantine-render.ts): ages, flake count and a filed-bug heading `squash`ed to 80
characters. It never shows the failing output the quarantine kept (`QuarantineEntry.tail`) or the
`recurred` line. So the operator decides to release a test without seeing why the gate excuses it.
Reading that means leaving the browser for `tumwater quarantine --show <n>`, which prints
`renderQuarantineDetail`. The issues and salvage cards already have this twin (`GET /api/issues-show`,
`GET /api/salvage-show` plus a per-row View); this plan gives the quarantine card the same. It is
independent of the Post-merge reviews View entry above (different card, handler and test files).

**Approach.**
- Server: add `handleQuarantineShow(q, res, root)` to src/gui/gui-quarantine-commands.ts beside
  `handleQuarantineRelease`, export it through the src/gui/gui-endpoint-commands.ts barrel, and route
  it as `"GET /api/quarantine-show"` in `gui-server.ts`'s route table (query read via
  `target.searchParams`). Address the entry by test name, `?test=<path>`, the key
  `/api/quarantine-release` already takes, not by position: a release or an auto-release when a
  bug closes renumbers the list under an open card. A missing or empty `test` answers 400 (`badRequest`,
  the release handler's wording). Find the test in `quarantineRows(loadQuarantine(root))` for its
  `position`, then the entry with `quarantineEntryAt` at that position, and answer 200
  `{ position, test, text: renderQuarantineDetail(entry, position, Date.now()) }` — the CLI's own text,
  so wording cannot drift. A name not in the quarantine answers 200
  `{ ok: false, message: "not in the flake quarantine: <test>" }` (the release handler's miss
  sentence). The read writes nothing (an absent quarantine.json stays absent) and needs no ready repo.
- Client, inside the `report-quarantine` block of gui-client-report.ts: in `quarantineCardHtml` give
  each row a `View` button (`data-action='quarantine-view' data-test='<test>'`) beside Release, and
  under the open row render `quarantineDetailHtml(body)`: `<pre class='mono'>` with the escaped
  `text`, or `<div class='empty'>` with an error line. Keep the open state at module level as
  `{ test, body }`, modelled on `issueViewClick`/`issuesViewHtml` (src/ui/gui/gui-client-settings.ts):
  one row open at a time, a second click on the open row collapses it without fetching, and the
  fetched body is kept so a Failures re-render (`fetchView` → `render` → `quarantineCardHtml`) paints
  it again without refetching. When the rows no longer hold the open test (it was released), drop the
  open state on that render. Add `quarantineViewClick(btn, get, repaint)` with injected seams, as
  `quarantineReleaseClick` has, and wire it in `windowView`'s existing delegated click listener
  next to the `quarantine-release` branch. Have `repaint` re-run `fetchView`: this view keeps no last
  payload, and the digest refetch is cheap. An ok:false reply shows its `message`, and a transport
  failure shows `errMessage(err)` (src/ui/gui/gui-client.ts).
- docs/how-it-works.md: in the Failures view sentence that names the Release button, add the View
  and `GET /api/quarantine-show` as the browser twin of `tumwater quarantine --show <n>`.

**Acceptance criteria.**
- With a quarantine.json holding one entry with a `tail`, a `recurred: true` flag and a bug heading
  over 80 characters, `GET /api/quarantine-show?test=<that test>` answers 200 with `position` 1,
  the test, and a `text` containing the whole bug heading (unsquashed), the recurrence line,
  `failing output:` and the tail verbatim.
- With two entries, the second-oldest by `firstSeen` answers `position` 2.
- `?test=` for a name not quarantined answers 200 `{ ok: false }` with a message naming that test;
  a request with no `test` answers 400; neither creates or changes quarantine.json.
- `quarantineCardHtml` renders a `quarantine-view` button per row carrying that row's test, and with
  an open `{ test, body: { text } }` it renders the escaped text in a `<pre>` under that row only.
- Driving `quarantineViewClick` with a stub `get`: the first click fetches once with the test
  URI-encoded in the query and opens the row. A second click on the same row closes it without
  another fetch. A click on another row opens that row and closes the first. A stub `get` that
  throws, or answers ok:false, leaves the row open showing the error line.
- Rendering the card with rows that no longer include the open test clears the open state.
- The existing Release tests in test/gui-report.test.ts and test/gui-client-report.test.ts still pass.

**Do not:** add `tail` to `/api/failures` or to `QuarantineViewRow` (the detail is the on-demand
read). Don't change `renderQuarantineDetail`'s text, and don't add a CLI flag.

### `tumwater role <id> --retire-lesson L<n>` drops one lesson from a role's store, so the
  over-cap lessons warning names a remedy the operator can run instead of the run-only
  `tumwater-notes` shim or wiping the whole store (planned 2026-11-29 by the plan role; touches src/cli/cli-role-command.ts src/cli/cli-help-text.ts src/doctor/doctor-role-notes.ts docs/cli.md docs/how-it-works.md test/cli-operators-role.test.ts test/help.test.ts test/doctor-checks.test.ts test/team-alerts.test.ts)

**Goal.** When a role's lessons store outgrows its caps, the doctor `role notes` row's lessons
clause (`checkRoleNotes`, src/doctor/doctor-role-notes.ts) and the amber `role-lessons-over-cap`
alert that carries that same sentence tell the operator a role's lesson add "will now be refused
until one is retired (tumwater role <id> --clear-lessons, or retire a lesson with tumwater-notes
lesson retire)". Neither remedy fits. `tumwater-notes` (src/notes-cli.ts) works only inside a run:
it finds the store through `TUMWATER_NOTES_PATH`, which tumwater sets only for the agent's
environment. `--clear-lessons` wipes every lesson, including the good ones. Steering a role means
retiring the one lesson that has proved wrong. `retireRoleLesson` (src/roles/role-notes-write.ts)
already does that atomically and keeps the next-id counter, so this plan adds the operator-side
flag beside `--clear-lessons` and points the warning at it. A dashboard Retire button is a
possible later twin; it is not part of this entry.

**Approach.**
- src/cli/cli-role-command.ts: add `RETIRE_LESSON_SPEC = { names: ["--retire-lesson"], value: true,
  valueName: "L<n>" }` beside `CLEAR_LESSONS_SPEC`. Add it to `cmdRole`'s `rejectUnknownArgs` list
  and to the needs-a-value guard's flag list. In `parseTextWriteFlags`, make `--retire-lesson`
  count as the same `lessons` write kind as `--clear-lessons`. That way it is refused alongside
  every other write kind by the existing "writes cannot share one invocation" rule. `--clear-lessons`
  and `--retire-lesson` together are refused with "not both", as `rejectSetAndClear` already does
  for `--notes-file`/`--clear-notes`. Extend `writeLessons` to take the id: a director id is still
  refused with "the director has no lessons". An unknown role is still refused through
  `requireKnownRole`. The value must be exactly `L` followed by a positive integer; any other value
  is refused with a message that names the expected shape. A well-formed id the store does not hold
  is refused with a message that names the id and says `tumwater role <id>` lists the stored lessons.
  Neither refusal writes. Catch `retireRoleLesson`'s own error rather than surfacing it, because it
  names the run-side shim. On success the prose line is `<role>: <id> retired`, and `--json` prints
  `{ command:"role", action:"retire", role, key:"lessons", status:"retired", value:<id> }`.
- src/cli/cli-help-text.ts: add a `tumwater role <id> --retire-lesson L<n> [--json]` usage line and
  prose beside the `--clear-lessons` stanza. In docs/cli.md's `Watch one role` row, change "the
  seven write forms" to eight and name `--retire-lesson L<n>` beside `--clear-lessons`.
- src/doctor/doctor-role-notes.ts: change the lessons clause's parenthetical to name the operator
  command first: `(tumwater role <id> --retire-lesson L<n>, or --clear-lessons to empty the store)`.
  The alert detail is that sentence whole (`pushDoctorTwinAlert`), so it follows automatically.
- docs/how-it-works.md: in the paragraph that names `--clear-lessons`, add that `--retire-lesson L<n>`
  drops one lesson and that its id is never reused.

**Acceptance criteria.**
- Given a `feature` lessons store holding L1 and L2 with next id L3, `tumwater role feature
  --retire-lesson L1` exits 0 and prints `feature: L1 retired`. `tumwater role feature` then shows
  L2 but not L1. A later `tumwater-notes lesson add` in that store (run with `TUMWATER_NOTES_PATH` set
  to the role's note path) gets id L3.
- The same with `--json` prints one object with `action:"retire"`, `key:"lessons"`,
  `status:"retired"` and `value:"L1"`.
- `--retire-lesson L9` on that store exits 1 with a message naming L9 and `tumwater role`, and the
  file's bytes are unchanged. `--retire-lesson 1`, `--retire-lesson l1` and `--retire-lesson L0`
  each exit 1 naming the `L<n>` shape, with no write. A bare `--retire-lesson` followed by `--json`
  exits 1 with the needs-a-value message.
- `role director --retire-lesson L1` exits 1 with "the director has no lessons". `--retire-lesson L1
  --clear-lessons` and `--retire-lesson L1 --clear-notes` each exit 1 without a write. `-f` with
  `--retire-lesson` is refused like the other write forms.
- `tumwater help` lists the `--retire-lesson L<n>` usage line, which test/help.test.ts pins.
- A store past the caps makes the doctor `role notes` warn sentence (and the `role-lessons-over-cap`
  alert's detail) contain `tumwater role <id> --retire-lesson L<n>` and no longer contain
  `tumwater-notes lesson retire`. The test/team-alerts.test.ts and test/doctor-checks.test.ts
  assertions on the remedy are updated to the new text.

**Do not:** change `retireRoleLesson`, `clearRoleLessons` or the run-side `tumwater-notes lesson`
commands and their run-prompt wording; add a dashboard control or `/api` endpoint; add a
replace-a-lesson operator flag.

## Done
