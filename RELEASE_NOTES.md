# tumwater 0.23.0

## Highlights

- Paseo's slash commands catch up with the CLI:
  - `/plan` and `/bug` list, filter, show, retire and release entries.
  - `/questions` shows, filters and lists answered questions.
  - `/inbox` lists every queued prompt, and cancels or reorders one.
  - `/reviews` lists the post-merge review queue and accepts an entry.
  - `/wake` schedules, lists and cancels wakes.
  - `/pause`, `/resume` and `/abort` take several roles, and `/abort all` aborts every run.
- `/status` and the `tumwater_status` tool show the last merges.
- Seen-identity guards (`--expect-title`, `--expect-id` and siblings): a command by position refuses when the list has moved since you read it.
- Notifications for a provider hold, a dropped post-merge review and an unreachable GitHub issue mirror.
- Dashboard: release an entry held for review from its drawer, and toggle no-decision and maintenance mode with checkboxes.
- Paseo plugin: tumwater-paseo 0.2.0, with an abort control on the team panel and question cards that only answer the question they show.

## CLI

- `tumwater backlog --done`: finished plans and fixed bugs in one view.
- `--older-than <days>` filters `plan --list` and `bug --list` by age.
- Doctor warns about duplicate open bugs, duplicate open questions and stray backlog placeholders.

## Behavior changes

- A backlog write whose commit fails is reported as rolled back everywhere, wakes no role, and carries `committed: false` in `--json`.
- A blank `notify` command is refused at validation.

## Fixes

- Doctor's backlog commit repair no longer discards your uncommitted edit when the commit fails.
- Backlog writes to a file the base branch does not hold are now committed.
- `questions answer --json` wakes the role that asked.
- A failed wake after a recorded answer is a warning, not an error.
- The dashboard's Pause on a role's first instance pauses only that instance.
- The provider-hold alert is back in `tumwater status` and the dashboard.
- `logs -f` and the Paseo feeds survive an error while printing a line.
- The Paseo reattach catch-up no longer skips events when a log rotates mid-read.
- Damaged state and event records no longer print `undefined` in prompts or status.
- The Paseo session file's queued role is screened against path traversal.
- An empty `XDG_CONFIG_HOME` counts as unset.

## Build and tests

- The merge gate runs the policy scans for any data file a change touches, so a malformed backlog edit fails before it merges.
- `npm run budgets` measures the size budgets.
- More dashboard tests join each control to the server handler behind it.
- Shared helpers replace duplicated code across the CLI, Paseo and dashboard.

284 files changed, +16634 / −2023 over 260 commits since v0.22.0
