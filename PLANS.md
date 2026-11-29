# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### The dashboard's Post-merge reviews card gets a View per row that opens the entry in full — the
  whole summary, the commit body, every rejection reason and the last failure — the browser twin of
  `tumwater reviews --show <n>` (planned 2026-11-29 by the plan role; touches src/gui/gui-operator-commands.ts src/gui/gui-server.ts src/ui/gui/gui-client-pending.ts test/gui-post-review-accept.test.ts test/gui-client-pending.test.ts docs/how-it-works.md)

**Goal.** A post-merge review the reviewer turned back stays on main with its reasons, and the
operator decides whether to Accept it. On the dashboard the only view of that entry is one
`clamp1` row in `postReviewsHtml` (src/ui/gui/gui-client-pending.ts): the summary is clipped and the
browser `postReviewStatusLabel` squashes the last failure to 80 characters. `statusPayload`
(src/ui/status-payload.ts) also drops each entry's `body` before the page ever sees it. So the Accept
button sits beside text the operator cannot read in full. Reading it means leaving the browser for
`tumwater reviews --show <n>`, which prints `renderPostReviewDetail`
(src/review/post-merge-review-render.ts). The GitHub issues and salvage cards already have this
twin (`GET /api/issues-show`, `GET /api/salvage-show` plus a per-row View in
src/ui/gui/gui-client-settings.ts). This plan gives the review card the same.

**Approach.**
- Server: add `handlePostReviewShow(q, res, root)` to src/gui/gui-operator-commands.ts, beside
  `handlePostReviewAccept`, and route it as `"GET /api/post-review-show"` in `gui-server.ts`'s route
  table. Address the entry by commit, `?sha=<commit>`, as `acceptPostReviewBySha` does, not by
  position: the card is repainted from every status poll and the queue drains under it, so a
  position read when the operator clicks could point at a different commit. Validate the query value
  with the same hex check the POST handlers use (`requireSha` in src/gui/gui-args.ts; a
  missing or non-hex value is a 400). Find the entry in `readPostReviews(root)` with `sameSha`,
  take its 1-based index as `position`, and answer 200
  `{ position, commit, text: renderPostReviewDetail(entry, position, Date.now()) }`. A commit no
  entry matches (it already left the queue) answers 200 `{ ok: false, message }`, the shape
  `/api/issues-show` uses for a read it refuses. The message names the short commit and says it is no
  longer in the post-merge review queue. The read writes nothing and needs no ready repo, like the CLI.
- Client: in `postReviewsHtml`, give each row a `View` button (`data-reviewview='<commit>'`) beside
  the Accept button. Under the open row, render `<pre class='mono'>` with the escaped `text`, or an
  `<div class='empty'>` with the server's message, or the transport error read through
  `errMessage` (src/ui/gui/gui-client.ts, which the card already uses for its diff reads). Model the open state on `issueViewClick` and `issuesViewHtml`: a module-level
  `{ commit, body }`, one row open at a time, a second click on the open row collapses it without
  refetching, and the fetched text is kept so the poll-driven `renderPendingReviews` repaint never
  refetches. When a payload no longer holds the open commit, drop the open state on that repaint.
  Wire the click in the card's existing delegated listener (the one that reads `[data-accept]`).
- docs/how-it-works.md: in the Post-merge reviews card paragraph, name the View and
  `GET /api/post-review-show` as the browser twin of `tumwater reviews --show <n>`.

**Acceptance criteria.**
- With a post-review.json holding two entries, where the second has a multi-line `body`, two
  rejection reasons each longer than 60 characters, and a 200-character `lastFailure`,
  `GET /api/post-review-show?sha=<second commit's first 7 hex>` answers 200 with `position: 2`, the
  full commit, and a `text` that contains the whole body, both reasons unsquashed and the whole
  last failure. That `text` equals the `tumwater reviews --show 2` output for the same file.
- An unknown full-length hex sha answers 200 `{ ok: false, message }`, and the message contains the
  short commit. A missing `sha` and `sha=zzz` each answer 400. None of these requests changes
  post-review.json (its bytes are the same before and after).
- In the card: every row carries a View. Clicking View on row 2 fetches exactly
  `/api/post-review-show?sha=<row 2's commit>` and shows its text in a `<pre>` under row 2, with
  `<`/`&` in a reason escaped. Clicking it again collapses the row with no second fetch. Clicking
  View on row 1 while row 2 is open closes row 2 and opens row 1. A repaint from a fresh status
  payload that still holds the open commit keeps the detail open with no refetch, and one that no
  longer holds it shows no detail.
- An `{ ok: false, message }` reply or a thrown fetch error keeps the row open and shows that
  message in an `empty` div.
- The existing Accept, Role picker and State picker tests in test/gui-client-pending.test.ts pass
  unchanged.

**Tests.** test/gui-post-review-accept.test.ts: the server cases above, against the same fixture
helpers its accept tests use. test/gui-client-pending.test.ts: the card cases, in the style of the
`issueViewClick` tests in test/gui-client-settings.test.ts (a stubbed `getJson` that records the
paths it fetched).

**Do not:** add `body` to the status payload (it stays dropped there; the detail is the on-demand
read). Don't add a CLI flag, and don't change `renderPostReviewDetail`'s text or the row's
existing brackets.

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
