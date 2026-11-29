# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### `tumwater plan|bug --bottom <n>` moves the Nth open entry to the back of its queue, so an
    operator can defer an entry without cancelling or retiring it (planned 2026-11-29 by the plan role)

**Goal.** Reordering is one of the four steering moves (PRINCIPLES.md: "writes, sharpens,
reorders, and retires"), but the CLI reorders only one way: `--top <n>` pulls an entry to the head
of `## Planned`/`## Open`. To say "not now" today an operator must `--top` every other entry, hand
edit the file (and commit it themselves), or `--cancel`/`--retire` work they still want. `--bottom
<n>` is the `--top` mirror: move the Nth entry (as `--list` numbers it) to the back of its section,
committed on main under the team's lock, so `assignNext` (src/scheduling/claims.ts) reaches it last.

**Approach.**
- src/backlog/backlog-release.ts: add `moveEntryToBottom(root, kind, n)` beside `moveEntryToTop`,
  the same shape (`withPrimaryWorktreeLock`, `readEntryLines`, `writeTextAtomic`, returns
  `{ file, title }`). It fails with `` `${kind} #${n} "<title>" is already last` `` when n is the
  section's last entry (find the last one with `findEntry` from src/backlog/backlog-write.ts on
  increasing positions until it returns undefined); an out-of-range n fails with `readEntryLines`'
  existing wording. Its splice helper (`spliceEntryToBottom`, the `spliceEntryToTop` twin) cuts the
  entry, then re-inserts it after the section's last entry, separated by one blank line, keeping
  the blank line before the next `## ` heading and the file's trailing newline exactly as it was.
  No `try…` (dashboard) variant: the dashboard twin is a separate plan.
- src/cli/cli-backlog.ts: add `bottomAndAnnounce` beside `topAndAnnounce` (parse with
  `scanPositionArgs(args, "--bottom", "--bottom 2")`, `rejectUnknownArgs`, `requirePositionFlag`,
  `requireReadyRepo`, commit with subject `Defer <command>: <title>` via
  `commitOperatorBacklogEdit`, no wake). It prints `moved <command> to the bottom of <file>:
  <title>` or `--json` `{ file, title }`; it does not print a held note (a deferred held entry
  needs no release prompt). Share code with `topAndAnnounce` only where it stays readable.
- src/cli.ts: `BacklogCommandSpec` gains `bottom`; `runBacklogCommand` routes `modeNamed(args,
  "--bottom")` to `bottomAndAnnounce` right after the `--top` branch; `cmdBugCase`/`cmdPlanCase`
  pass `moveEntryToBottom(root, "bug"|"plan", n)`.
- src/cli/cli-help.ts: add `--bottom` to the `bug` and `plan` flag lists beside `--top`.
- src/cli/cli-help-text.ts: a `tumwater bug --bottom <n> [--json]` and a `tumwater plan --bottom
  <n> [--json]` usage block under each `--top` block, worded as its mirror ("…to the end of
  PLANS.md ## Planned, so feature claims it last; commit it on main; no wake; --json prints
  {file, title}").
- docs/cli.md: a `--bottom <n> --json` line beside the `--top <n> --json` line;
  src/operator/operator-guide.ts and docs/steering.md: name `--bottom <n>` beside `--top <n>` in
  their lists of write commands.

**Files touched.** src/backlog/backlog-release.ts, src/cli/cli-backlog.ts, src/cli.ts,
src/cli/cli-help.ts, src/cli/cli-help-text.ts, src/operator/operator-guide.ts, docs/cli.md,
docs/steering.md, test/backlog-write-top.test.ts, test/backlog-commit.test.ts, plus whichever of
test/help.test.ts / test/completion.test.ts pin the `--top` flag lists.

**Acceptance criteria.**
- Given a `## Planned` of A, B, C followed by `## Done`, `tumwater plan --bottom 1` leaves the
  section as B, C, A — A's lines byte for byte, one blank line between entries and before
  `## Done`, `## Done` untouched — commits PLANS.md on main with a subject ending `Defer plan: A`,
  and prints `moved plan to the bottom of PLANS.md: A`; `--json` prints `{"file":"PLANS.md",
  "title":"A"}`. The same holds for `tumwater bug --bottom <n>` on BUGS.md `## Open`.
- A middle entry (`--bottom 2` of A, B, C) gives A, C, B.
- When the section is the file's last content, the move keeps the file's trailing newline (present
  iff it was before) and doubles no blank line.
- An entry whose body holds a Refused note and a fenced ` ### ` line moves whole.
- `--bottom 3` of three entries fails naming `is already last`; `--bottom 9`, a bare `--bottom`,
  and `--bottom 2 extra` fail; each leaves the file byte-identical and makes no commit.
- `tumwater help` lists `tumwater plan --bottom <n>` and `tumwater bug --bottom <n>`, and shell completion offers
  `--bottom` for `plan` and `bug`.

**Do not:** add a dashboard control or `/api` endpoint; add a move-to-position (`--move <n> <m>`)
form; change `--top`'s behaviour or output.

**Do not:** change `retireRoleLesson`, `handleRoleLessons` or the role view's `lessons` field shape;
add a CLI flag (the entry above carries it); add a lesson edit or replace control.
## Done
