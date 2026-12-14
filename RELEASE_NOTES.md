# tumwater 0.18.0

## Highlights

- `tumwater report` ranks high-friction runs by role.
- The dashboard gets a matching "High-friction runs by role" chart.

## Fixes

- `diff --overlaps` expands collapsed untracked directories before comparing.
- Resume arms from a persisted running flag only for a run that never ended.
- `doctor` history phrases no longer produce a NaN day key.
- `doctor`'s read-only status no longer takes the lock.
- `slots.json` slot directories are contained to the worktrees folder at read.
- Run-state, `slots.json` and worktree-use date stamps are validated at load.

## Build and tests

- New tests pin the claims in `docs/cli.md`, `docs/steering.md` and `OVERVIEW.md`.

115 files changed, +14539 / −876 over 86 commits since v0.17.1
