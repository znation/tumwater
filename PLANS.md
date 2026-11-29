# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### The dashboard's plan/bug drawer gets a Move to bottom button, the browser twin of
    `tumwater plan|bug --bottom <n>`, so an operator can defer an entry from the dashboard
    without cancelling or retiring it (planned 2026-11-29 by the plan role)

**Goal.** `tumwater plan|bug --bottom <n>` landed 2026-11-29 (PLANS-DONE.md), but the dashboard
drawer reorders only one way: it offers Move to top (`/api/backlog-top`) and no way to send an
entry to the back of its queue. Every other backlog write has a dashboard twin (cancel, edit,
file, release, retire, top); `grep -rn "backlog-bottom\|entry-bottom\|tryMoveEntryToBottom" src
test docs` prints nothing today.

**Approach.**
- src/backlog/backlog-release.ts: add `tryMoveEntryToBottom(root, kind, n, expectedTitle)`,
  the bottom twin of `tryMoveEntryToTop`: `withLocatedEntry` with the title check, answering
  `{ status: "already_last", title }` when `n` equals `entryCount` of the section (no write),
  else `spliceEntryToBottom` + `writeTextAtomic` and `{ status: "moved_to_bottom", file, title }`.
  Widen `MoveEntryOutcome` (or add a sibling `MoveEntryToBottomOutcome` type) with those two
  arms; `gone`/`moved` come from `withLocatedEntry` as for top.
- src/gui/gui-backlog-commands.ts: add `handleBacklogBottom`, modelled on `handleBacklogTop`
  (same body shape, `checkedEntryTarget`, `outcomeOrBadRequest`). On `moved_to_bottom` commit
  with `commitOperatorBacklogEdit(root, file, stampedSubject("operator", \`Defer ${kind}:
  ${title}\`))` — the CLI's `bottomAndAnnounce` subject — and answer 200 `{ ok: true, status:
  "moved_to_bottom", file, title, committed }`; no `heldNote` and no wake, as the CLI prints no
  hold note. `already_last` answers 200 `{ ok: true, status: "already_last", title }`; `gone`
  and `moved` answer `okGone`. Re-export it from src/gui/gui-endpoint-commands.ts beside
  `handleBacklogTop`, and route `"POST /api/backlog-bottom"` in src/gui/gui-server.ts beside
  `/api/backlog-top`.
- src/ui/gui/gui-client-drawer.ts: next to the `entry-top` button, render a `Move to bottom`
  button (`data-act='entry-bottom'`, same `data-arg` key) on every open plan or bug entry except
  the last of its list (`index < ((lastStatus && lastStatus[file]) || []).length - 1`), with a
  hover title saying it moves the entry to the end of PLANS.md/BUGS.md so other entries are
  taken first.
- src/ui/gui/gui-client-boot.ts: an `entry-bottom` arm mirroring `entry-top`, posting
  `/api/backlog-bottom` with `{ kind, position: index + 1, title }`; on `moved_to_bottom` toast
  "Moved “<title>” to the bottom of <file>" plus `uncommittedTail(d)`; `already_last` toasts
  "That entry is already last — refreshed"; otherwise the removed-or-moved toast.
- docs/cli.md: in the plan/bug row's dashboard clause, add that the drawer's Move to bottom
  does what `--bottom` does. docs/invariants.md: name `tryMoveEntryToBottom` in INV-AT2's
  Guarantee/Binds/Pinned-by and `handleBacklogBottom` (`Defer <kind>: <title>`, wakes no role)
  in the backlog-commit paragraph that names `handleBacklogTop`.

**Files touched.** src/backlog/backlog-release.ts, src/gui/gui-backlog-commands.ts,
src/gui/gui-endpoint-commands.ts, src/gui/gui-server.ts, src/ui/gui/gui-client-drawer.ts,
src/ui/gui/gui-client-boot.ts, docs/cli.md, docs/invariants.md, test/backlog-write-top.test.ts,
test/gui-endpoints.test.ts, test/gui-client-drawer.test.ts, test/gui-client-boot.test.ts.

**Acceptance criteria.**
- Given a section of entries a, b, c, `tryMoveEntryToBottom(root, "plan", 1, "a")` leaves
  PLANS.md byte-identical to what `moveEntryToBottom(root, "plan", 1)` leaves on a copy of the
  same file, and returns `{ status: "moved_to_bottom", file: "PLANS.md", title: "a" }`.
- A wrong title answers `moved`, an out-of-range position `gone`, and the last position
  `already_last`; each leaves the file's bytes unchanged.
- POST `/api/backlog-bottom` with `{ kind: "bug", position: 1, title }` moves that bug to the end
  of BUGS.md's `## Open`, commits it as `tumwater(operator): Defer bug: <title>`, and wakes no
  role; a missing kind/position/title answers 400 and writes nothing.
- The entry drawer of an open plan that is not last shows a `data-act='entry-bottom'` button; the
  last plan's drawer and the drawers of done, fixed and question entries show none.
- Clicking it posts `/api/backlog-bottom` with the drawer's kind, 1-based position and title, and
  the toast names the entry and its file.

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

## Done
