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

## Done
