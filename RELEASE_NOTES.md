# tumwater 0.14.0

## Highlights

- Text that goes into every run's prompt now shows how full it is against its cap. This covers
  `tumwater brief` and the Brief card, the standing instructions in `tumwater role <id>` and the
  drawer editor, and a custom role's task. Queued prompts show it in `tumwater prompt --list`
  and the Inbox tab. The role note shows it in `tumwater-notes show`, and the drawer's notes
  editor counts it live as you type. Each lesson's byte size appears in `tumwater-notes lesson
  list`/`show`, `tumwater role <id>` and the role drawer.
- New `tumwater principles [--json]` prints PRINCIPLES.md with its usage against the
  4000-character cap. The dashboard Settings view has a read-only Principles card that shows
  the same thing.
- `tumwater-team status` says why work is or is not happening. Its header names the running
  build and how far main has moved past it, today's spend against the daily cap, the
  quiet-hours window, and a new project's bootstrap progress. An idle role's line names the
  gate holding it (its own daily cap, quiet hours, the budget pause, the disk floor or the
  maintenance allowance) and when it next runs, and `cut off ×N` when its recent runs keep
  hitting the context limit. `tumwater-team runs` shows each run's model and how long it took.
- `tumwater report` and `tumwater report --since` show how long each team-wide gate held new
  runs (`Held by gates`). They also count cut-off runs by role: runs that hit the model's
  context limit before finishing. `--since` and the dashboard's window report compare totals
  with the equal-length window before. The dashboard's day Usage view gets the Held-by-gates
  line, plus charts of compactions (with the checkpoint share), cut-off runs and GitHub-issue
  mirror outcomes.
- The team clears more of its own blocks. A refused plan or bug whose note names a `part N/M`
  prerequisite releases itself on the next poll once that part lands. After the
  remote-tracking base ref moves, one ci run is queued about 3 minutes later. A push's
  hosted-CI result is then read without waiting out ci's two-hour interval. A backlog merge
  that splices text into a `## ` section heading is rejected.
- Dashboard: the prompt box keeps each target's unsent draft across page reloads. Each Inbox
  Queued row has a read-only View, like `tumwater prompt --show <n>`. The Questions tab has a
  Role picker, and the Health check card has a Search box. The Backlog tile shows how many
  open entries are ready and how many are held, and the Pending view shows how long each
  unmerged commit has waited.

## CLI

- `tumwater doctor --grep <text>` keeps only the checks whose name contains the text. Its
  `github issues` row warns about an open plan or bug that still mirrors an issue closed on
  GitHub.
- `tumwater status` shows each role group's spend against its own daily cap below the table,
  and `--json` carries `roleCaps`.
- `tumwater diff` shows each unmerged commit's committer age.
- `tumwater bug --list` shows how many days a held bug has left in its wait for a
  recurrence.
- `tumwater backlog --json` rows carry the `since`/`ageDays` pair that the per-list `--json`
  outputs already carry.

## Fixes

- `tumwater config set` refuses an exponent spelling such as `4e1` for plain-number keys and
  `check.fullIntervalMinutes`. Before, it silently wrote `40`.
- The Inbox tab and the status snapshot measure a deferred prompt without its not-before
  marker, so the length matches `tumwater prompt --list`.
- The dashboard server drops a client that stalls while sending headers after 30 s, not after
  Node's 5-minute default.
- Prompt image attachments and a run's git config file are written atomically, so a kill
  mid-write cannot leave a truncated file.
- A whole-file config write that is not a JSON object is refused with its type named (`got an
  array`), matching the config validator.
- Each poll does less work. The lessons size check is cached, waiting refs' diffs run
  concurrently, and the main check reads the branch head once instead of twice.

## Build and tests

- Flaky tests fixed: the signal-kill check tests (the fake `npm` now runs its body directly),
  `tumwater diff` stdout comparisons that differed only in relative ages, and the `roleCaps`
  snapshot test, which read the clock twice.
- `role-view.ts` is split into smaller modules.

205 files changed, +8303 / −2022 over 211 commits since v0.13.0
