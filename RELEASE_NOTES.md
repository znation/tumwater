# tumwater 0.24.0

## Highlights

- Pick the team's model and thinking level in Paseo's own model picker; the pick is saved to `tumwater.json` and changes the whole team.
- Paseo shows the team's real model name instead of "Default".
- New Paseo slash commands that answer what the CLI prints:
  - `/backlog` shows plans, bugs and questions in one view.
  - `/report` shows usage and the failure digest.
  - `/history` lists completed runs.
  - `/doctor` runs the health report.
- Existing Paseo commands do more:
  - `/plan` and `/bug` cancel, reorder and edit entries, and list finished ones.
  - `/inbox` filters the queue and edits a prompt in place.
  - `/status` narrows by role and shows scheduled wakes and stops.
  - `/wake` lists and cancels by role, or cancels everything.
  - `/start for <duration>`, `/stop --cancel` and `/pause --reason`.
  - `/questions` and `/reviews` take more filters.
  - `/answer` keeps every line of a multi-line decision.
- Paseo plugin: tumwater-paseo 0.3.0, with the model picker.

## CLI

- `tumwater paseo set-model` sets the team's default model.

## Behavior changes

- With `maxConcurrent` 1, maintenance roles get a regular turn instead of waiting behind work runs indefinitely.
- The director's change merges first while a prompt waits in its inbox.

## Fixes

- Browsing Paseo's model and mode lists no longer starts a stopped team.
- Reopening a Tumwater agent in Paseo no longer stops or pauses a running team.
- A closed Tumwater agent can be reopened in Paseo.
- Paseo's config picks are no longer all rejected.
- The dashboard's access token is no longer visible to agent runs.
- Backlog writes no longer follow a symlinked backlog file out of the repository.
- A bug or plan you file is no longer worked twice.
- A rejected change keeps its backlog entry, and its original commit message, when it is revised.
- A run that fast-forwards to main no longer folds main's commits into its own.
- A finished change is no longer rejected for a stray backlog placeholder the merge would have removed.
- Bugs filed just above a moved section heading are no longer read as fixed.
- A review fix that main already holds counts as repaired, not as a failed merge.
- A failed wake after a filing is a warning, not an error.
- Doctor judges provider contention only since `maxConcurrent` last changed, and no longer flags a running role's claim.
- Paseo commands refuse mistyped and repeated flags the way the CLI does.

## Build and tests

- The Paseo commands are split into one module per command family.
- More tests pin edge cases in flag parsing, write guards and run counting.
- Shared helpers replace duplicated code across the CLI and Paseo commands.

201 files changed, +10655 / −1999 over 172 commits since v0.23.0
