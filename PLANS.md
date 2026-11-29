# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### The dashboard Inbox rows get a Move to back button, the browser twin of
    `tumwater prompt --bottom <n>` (part 2/2) (planned 2026-11-29 by the plan role; "requires part 1/2 landed")

**Goal.** The dashboard's queued-prompt rows offer Cancel, Edit and Move to top
(`data-action='prompttop'`, posting `/api/prompt-top` → `handlePromptTop` →
`topQueuedFile`), but no move-to-back. Once part 1/2 lands `movePromptToBottom`, add the
file-addressed twin so the browser can defer a queued message.

**Approach.**
- src/inbox/inbox-top.ts: add
  `export function bottomQueuedFile(root, role, name): FileBottomOutcome`, the mirror of
  `topQueuedFile`. It runs `assertQueueFileName`, answers `gone` when the file is not in
  `queuedFiles`, answers `already_last` when it is the last file (no write), and otherwise makes
  part 1/2's `highestStampName` move through `moveFileToStem`. Export
  `FileBottomOutcome = BottomOutcome | { status: "already_last" }`.
- src/gui/gui-prompt-commands.ts: add `handlePromptBottom`, modeled on `handlePromptTop`
  (`readPostBody`, `promptFileTarget`, 400 on a bad name). It answers
  `{ ok, status: "bottomed", preview }`, `{ ok, status: "already_last" }` or `OK_GONE`.
  src/gui/gui-server.ts: route `"POST /api/prompt-bottom"`.
- src/ui/gui/gui-client-backlog.ts: in the queued row render, add
  `qbtn("promptbottom", "Move to back")` on every row except its role's last queued message,
  computed the same way the row's Move to top condition is. In the click handler, post
  `/api/prompt-bottom` with `{ role, file }`. The flash reads
  `Moved to the back: <preview>`, `Already last`, or the same no-longer-in-the-inbox line Move to
  top uses.
- docs/cli.md and docs/how-it-works.md: add Move to back to the sentences that describe the Inbox
  tab's Move to top.

**Files touched.** src/inbox/inbox-top.ts, src/gui/gui-prompt-commands.ts, src/gui/gui-server.ts,
src/ui/gui/gui-client-backlog.ts, docs/cli.md, docs/how-it-works.md, test/inbox-top.test.ts,
test/gui-server-api.test.ts, test/gui-client-team.test.ts.

**Acceptance criteria.**
- With director messages a.md, b.md and c.md queued, POST `/api/prompt-bottom`
  `{ role: "director", file: <a's basename> }` answers `status: "bottomed"` and leaves the queue
  ordered b, c, a, with one `prompt_bottomed` event. Posting c's basename answers `already_last`
  and changes nothing. Posting a vanished name answers `gone`. A name failing the queue-file guard
  answers 400 with nothing touched.
- The rendered Inbox list carries a `data-action='promptbottom'` button on each role's non-last
  rows and none on each role's last row (test/gui-client-team.test.ts, mirroring its `prompttop`
  cases).
- The client bundle posts `"/api/prompt-bottom"` from a
  `button.rowaction[data-action='promptbottom']` click.

### The dashboard's Post-merge reviews card gets a Requeue dropped control, the browser twin of
    `tumwater reviews --requeue-dropped --since <day>`, so an operator can put dropped reviews
    back in the queue without a shell (planned 2026-11-29 by the plan role; independent of every
    other Planned entry)

**Goal.** The post-merge review drain still drops a review after `POST_REVIEW_FAILURE_LIMIT`
failed runs (`review_dropped` in src/merge/merge-post-review-drain.ts), and the commit stays on
main unreviewed. `tumwater reviews --requeue-dropped --since <YYYY-MM-DD>` puts those back
(`requeueDroppedReviews`, src/review/post-merge-review-requeue.ts). The dashboard's Pending view
already twins the list (`postReviewsHtml`), `--show` (GET `/api/post-review-show`) and `--accept`
(POST `/api/post-review-accept`) in src/ui/gui/gui-client-pending.ts, but has no requeue:
`grep -rn "requeue" src/gui src/ui/gui` prints nothing today.

**Approach.**
- src/review/post-merge-review-requeue.ts: move `isCalendarDay` here from
  src/cli/cli-review-commands.ts and export it; the CLI imports it, its behavior unchanged.
- src/gui/gui-operator-commands.ts: add `handlePostReviewRequeue(req, res, root)` beside
  `handlePostReviewAccept`, re-exported from src/gui/gui-endpoint-commands.ts. It reads the body
  with `readPostBody` (example `{"since":"YYYY-MM-DD"}`). A `since` that is not a string passing
  `isCalendarDay` is a 400 `{ error }` naming the YYYY-MM-DD shape, and writes nothing. Otherwise
  it resolves main the way src/change/change-data.ts does
  (`targetBranch(loadConfigSafe(root).config?.baseBranch, await currentBranch(root))`), calls
  `requeueDroppedReviews(root, since, mainBranch)`, and answers 200 with the result object's
  `since`, `queued` and `skipped` fields plus `ok: true` and a `message` reading
  `queued <n> dropped post-merge reviews from <day> — skipped <a> already queued, <b> not on
  main, <c> unresolved`.
- src/gui/gui-server.ts: route `"POST /api/post-review-requeue"` beside
  `"POST /api/post-review-accept"`.
- src/ui/gui/gui-client-pending.ts: `postReviewsHtml` renders, in the card head of BOTH its
  empty and non-empty branches (a queue emptied by drops is exactly when this is needed), a
  `<input type='date' id='pendingrequeuesince'>` and a
  `<button data-requeue>Requeue dropped</button>`. The date's value comes from a new trailing
  parameter, so the card's every-poll `innerHTML` repaint keeps what the operator picked: a
  module variable `pendingRequeueSince`, set by a `change` listener on `pendingreviews`, and
  defaulting to the local date 7 days before now (one opinionated window; the field changes it).
  The `pendingreviews` click listener handles `[data-requeue]` with
  `postAction("/api/post-review-requeue", { since: pendingRequeueSince }, …)` showing the
  server's `message`, then `fetchPending()`. One click, no arm: a requeue only adds reviews the
  log says were dropped, and a second click queues nothing new.
- docs/cli.md: the `--requeue-dropped` bullet gains one sentence naming the dashboard twin.
  docs/how-it-works.md: the sentence naming `POST /api/post-review-accept` gains the requeue
  route beside it.

**Files.** src/review/post-merge-review-requeue.ts, src/cli/cli-review-commands.ts,
src/gui/gui-operator-commands.ts, src/gui/gui-endpoint-commands.ts, src/gui/gui-server.ts,
src/ui/gui/gui-client-pending.ts, docs/cli.md, docs/how-it-works.md,
test/gui-post-review-accept.test.ts (or a new test/gui-post-review-requeue.test.ts),
test/gui-client-pending.test.ts.

**Acceptance criteria.**
- In a repo whose event log holds a `review_dropped` event (today, role `clean`) for a commit on
  main that post-review.json does not hold, POST `/api/post-review-requeue {"since": <today>}`
  answers 200 with `queued` 1, and post-review.json then holds that commit under role `clean`
  with the event's summary. Posting it again answers `queued` 0 and `skipped.alreadyQueued` 1,
  and the file still holds that commit once (fixtures in the style of
  test/cli-reviews-requeue.test.ts).
- A drop for a commit not on main answers `queued` 0 and `skipped.notOnMain` 1, writing nothing.
- A body with no `since`, `"since": "2026-02-30"`, or `"since": "yesterday"` answers 400 and
  leaves post-review.json byte-for-byte as it was.
- `tumwater reviews --requeue-dropped --since 2026-02-30` still fails naming the YYYY-MM-DD shape
  (test/cli-reviews-requeue.test.ts stays green).
- `postReviewsHtml` renders the Requeue dropped button and a date input holding the passed
  `since` value, both for an empty entry list and for a non-empty one; the value is escaped.
- With no operator change, the date input holds the local calendar day 7 days before the
  render's now.

## Done
