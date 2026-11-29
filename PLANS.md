# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater prompt --bottom <n>` moves the Nth queued inbox message to the back of its role's
    inbox, so an operator can defer a less urgent steering message behind the rest without
    cancelling and re-sending it (part 1/2) (planned 2026-11-29 by the plan role)

**Goal.** A role takes one inbox message per run, oldest queue-file name first
(`dequeueRolePromptEntry` in src/inbox/inbox.ts), so inbox order is what the role works on next.
`tumwater prompt --top <n>` (src/inbox/inbox-top.ts `movePromptToTop`) puts one message first,
and `tumwater plan|bug --bottom <n>` (src/backlog/backlog-release.ts `moveEntryToBottom`) defers a
backlog entry, but the inbox has no move-to-back. An operator who queued several messages and
finds one less urgent today must `--cancel` it and send it again, losing its attachments and its
`--at` deferral unless they re-type them. Add `tumwater prompt --bottom <n>`, the reverse of
`--top`. `grep -rn "prompt --bottom\|movePromptToBottom\|prompt_bottomed" src test docs PLANS.md
PLANS-DONE.md` printed nothing before this entry. Part 2/2 adds the dashboard twin.

**Approach.**
- src/files/file-queue.ts: add `highestStampName(stamps, dir, ext)`, the mirror of
  `lowestStampName`: start at `max(Date.now(), max(stamps) + 1)` (just `Date.now()` for an empty
  list), and step the stamp up while a file with that `queueFileName(stamp, 0, ext)` exists.
  The stamp is never below now, so a message enqueued in a later millisecond still sorts after
  the moved one. A same-millisecond enqueue may sort either way, and either order is acceptable.
- src/inbox/inbox-top.ts: generalize the private `moveFileToTop` into
  `moveFileToStem(root, role, file, newFile, type)`. It keeps the read, the
  `movePromptImages`/`stripVanishedImageReferences` carry, the undo-on-failure path and the
  event, and logs `type` (`"prompt_topped"` or `"prompt_bottomed"`). `moveFileToTop` becomes the
  `lowestStampName` caller. Add
  `export type BottomOutcome = { status: "bottomed"; preview: string } | { status: "gone" }` and
  `export function movePromptToBottom(root, role, position)`. It resolves the file through
  `queuedFileAtPosition` (same out-of-range error), throws
  `prompt <n> for <role label> is already last` when `position` equals the queue length, and
  otherwise moves the file to the `highestStampName` stem. Update the module doc comment to say
  it holds both reorders.
- src/events/events.ts: add `"prompt_bottomed"` beside `prompt_topped`, with a comment naming
  `tumwater prompt --bottom`. Also add it to every table keyed by the event type:
  src/events/event-labels.ts (`"message moved to back"`), src/events/event-format.ts's
  `inboxEventMessage` row, src/events/event-format-inbox.ts (case renders
  `inbox message moved to the back: <preview>`, routine and not a warning), and
  src/failure/failure-state-change.ts (`null`, like `prompt_topped`). The compiler names any
  exhaustive table that is missed.
- src/cli/cli-command-args.ts: add an `--bottom <n>` flag spec beside `--top`, a
  `{ mode: "bottom"; … }` `PromptArgs` arm, a `bottomFlag` in the flag scan, and a
  `bottomPromptArgs` built on `positionOnlyPromptArgs`. Add the `--bottom` exclusion pairs with
  `--list`, `--cancel`, `--edit`, `--top` and `--show` to `PROMPT_MODE_EXCLUSIONS`, and include
  `--bottom` in the queue-only-flag refusal beside `--top`. Update the table's doc count.
- src/inbox/prompt-commands.ts: add `runPromptBottom` and `sayBottomOutcome`, mirroring
  `runPromptTop`/`sayTopOutcome`: list-wide resolution through `resolveListedRole` when there is
  no `--role`. The prose is `moved to the back[ (<role>)]: <preview>`. `--json` prints
  `{ position, role, status: "bottomed", preview }`. `gone` uses the shared gone wording.
  Dispatch `parsed.mode === "bottom"` in `cmdPrompt`.
- src/cli/cli-help-text.ts: add a `tumwater prompt --bottom <n> [--json]` usage line and prose
  after `--top`. docs/cli.md: add `--bottom <n>` to the `prompt --top` sentence (status
  `bottomed`).

**Files touched.** src/files/file-queue.ts, src/inbox/inbox-top.ts, src/inbox/prompt-commands.ts,
src/cli/cli-command-args.ts, src/cli/cli-help-text.ts, src/events/events.ts,
src/events/event-labels.ts, src/events/event-format.ts, src/events/event-format-inbox.ts,
src/failure/failure-state-change.ts, docs/cli.md, test/inbox-top.test.ts,
test/cli-prompt-queue.test.ts, test/cli-prompt-strictness.test.ts, test/help.test.ts.

**Acceptance criteria.**
- With director messages a, b, c queued in that order, `tumwater prompt --bottom 1` leaves
  `tumwater prompt --list` showing b, c, a. Message a's text is byte-identical, including a
  `tumwater:not-before` marker it carried, and its image attachments are listed under the new
  stem. One `prompt_bottomed` event previewing a is logged, and
  `tumwater logs --type prompt_bottomed` shows `inbox message moved to the back: a…`.
- `--bottom 3` on that three-message queue fails with `already last`. `--bottom 4` fails with the
  same `no prompt at position 4` error `--top 4` gives. Neither renames a file or logs an event.
- When the file vanishes between resolution and the move, the outcome is `gone` with no event
  (test/inbox-top.test.ts, as for `--top`).
- A message enqueued at least one millisecond after the move is listed after the moved message.
  The test makes that wait explicit, so it never depends on how a same-millisecond tie sorts.
- `--bottom <n> --json` prints `{ position, role, status: "bottomed", preview }`. Without
  `--role`, a position resolves list-wide as `--top` does.
- `prompt --bottom 2 --top 1`, `--bottom 2 --list`, `--bottom 2 --at 1h` and `--bottom 2 extra`
  each fail with no change (test/cli-prompt-strictness.test.ts).
- `tumwater help prompt` matches `/prompt --bottom <n>/` (test/help.test.ts).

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

### The dashboard's Settings view gets a "Changed from defaults" card, the browser twin of
    `tumwater config --diff`, so an operator sees every setting this repo overrides without a
    shell (planned 2026-11-29 by the plan role; independent of every other Planned entry)

**Goal.** `tumwater config --diff` prints only the resolved settings that differ from the
built-in defaults (`nonDefaultConfigEntries`, src/config/config.ts). The dashboard has no twin.
Its Settings panel (GET `/api/config`, `handleConfig` in src/gui/gui-admin-endpoints.ts) serves
only `EDITABLE_CONFIG_KEYS`, with no default-or-changed mark. So a changed `roles.<id>` entry,
`customRoles`, `githubIssues`, or any other non-curated key stays invisible from the browser.
`grep -rn "config-diff\|nonDefaultConfigEntries" src/gui src/ui/gui` prints nothing today.
tumwater.json has no secret-bearing field (`TumwaterConfig` in src/config/config-schema.ts holds
no token or key), and `notify` is already served by `/api/config`. Serving the non-default subset
therefore exposes nothing new to a `--all-interfaces` dashboard behind its `--token`.

**Approach.**
- src/gui/gui-admin-endpoints.ts: add `handleConfigDiff(res, root)` beside `handleConfig`. It uses
  the same `loadConfigSafe` load and the same 500 `{ error }` on a broken or invalid tumwater.json.
  It answers 200 with `{ entries: [{ key, value }, ...] }` from `nonDefaultConfigEntries(config)`,
  in that function's order (sorted top-level keys, then `roles.<id>`). An array, not an object,
  so the client keeps the order. Read-only.
- src/gui/gui-server.ts: route `"GET /api/config-diff": (_req, res) => handleConfigDiff(res, root)`
  beside `"GET /api/config"`.
- src/ui/gui/gui-client-settings.ts: `buildSettingsView` adds
  `<div class='card' id='configdiffcard'>` directly after `settingscard`. Add
  `renderConfigDiff(d)`, a module-private render: a header row reading "Changed from defaults",
  with a hint naming `tumwater config --diff`, then one row per entry showing the key and its
  value as `JSON.stringify(value)`. Both pass through `esc`. A value longer than 200 characters
  is cut to 200 plus "…", so a whole `roles.<id>` object cannot flood the card. An empty
  `entries` renders the sentence "Every setting is at its built-in default." Add
  `fetchConfigDiff()`, called from `fetchSettings` after the panel paints. On a failed GET it
  paints `errorPanel("Changed settings could not load", err, "card empty")` into the card, so a
  failure there never blanks the editable panel. A Save or Clear on the panel refetches the card,
  so a value saved at its default leaves the list. No polling: the card refreshes when the tab
  opens, matching the panel.
- docs/cli.md: the `Configure` row's `--diff` clause gains one sentence naming the dashboard
  twin, the Settings "Changed from defaults" card, read through GET `/api/config-diff`.

**Files.** src/gui/gui-admin-endpoints.ts, src/gui/gui-server.ts,
src/ui/gui/gui-client-settings.ts, docs/cli.md, test/gui-endpoints.test.ts,
test/gui-client-settings.test.ts.

**Acceptance criteria.**
- In a repo whose tumwater.json sets only `maxDailyCostUsd: 7` and `roles.docs.enabled: false`,
  GET `/api/config-diff` answers 200 with exactly two entries. The first is `maxDailyCostUsd`
  with value 7. The second is `roles.docs`, a value whose `enabled` is false. These are the
  same keys `tumwater config --diff` prints for that file.
- In a repo with no tumwater.json overrides, it answers `{ entries: [] }`.
- With a malformed tumwater.json it answers 500 with the same `error` text GET `/api/config`
  answers for that file.
- `renderConfigDiff` with two entries renders both keys and their JSON values, with
  `<script>` in a value escaped. With an empty list it renders "Every setting is at its built-in
  default." A 500-character string value renders cut to 200 characters plus "…".
- `fetchSettings` fills `configdiffcard` from GET `/api/config-diff`. When that GET rejects,
  the card shows "Changed settings could not load" and `settingscard` still holds the editable
  rows (test/gui-client-settings.test.ts, in the style of its existing `fetchSettings` case).
- After a successful Save or Clear on a settings row, the client fetches `/api/config-diff`
  again.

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
