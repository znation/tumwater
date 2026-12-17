# tumwater 0.21.0

## Highlights

- Per-role lessons: `LESSONS.md` gains a section per role, and each run reads the all-roles lessons plus its own role's.
- The steward retires a role's lesson only once its promotion into `LESSONS.md` is on main, so a rejected promotion never loses it; its digest counts waiting and promoted lessons.

## Fixes

- `LESSONS.md` refuses role-instance headings such as `## feature-2`, whose lessons no run would ever read.
- The dashboard's Cancel and Retire acts show the same "entry gone" toast as the other drawer acts.

## Build and tests

- Seam tests join the dashboard's remaining acts and served documents to their server handlers.
- New scan: every archived fixed bug carries its validation-gap tag.
- More coverage of the Paseo plugin's SDK wiring and the doctor's long-list tails.
- Stale comments and dead re-exports left by the removed post-merge review drain are gone.
- A Paseo SIGTERM test retries once after a stray signal death from the shared host.

113 files changed, +11354 / −753 over 103 commits since v0.20.0
