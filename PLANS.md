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

## Done
