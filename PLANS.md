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

## Done
