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

## Done
