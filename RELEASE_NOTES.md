# tumwater 0.22.0

## Highlights

- Maintenance mode (`maintenanceMode`): holds feature-role runs and steers the plan role away from new user-facing features.
- No-decision mode (`autoDecide`): the director answers every open question itself instead of parking it for the operator.
- The director counts toward `maxConcurrent`: it takes a pooled worktree slot and runs first in line on a full team.
- The dashboard's patch views are coloured as diffs.
- Paseo plugin: tumwater-paseo 0.1.4.

## Behavior changes

- `tumwater land` runs the merge's backlog repairs before it fast-forwards, so a stale-base hand commit no longer re-adds finished, duplicate or placeholder entries.
- The merge also drops a replayed `## Planned` twin of an entry main already holds.
- The GitHub issue mirror reads trusted issues' comments itself and keeps only trusted authors'.
- The director's queue moved into `inbox/director/`; root-level prompts are migrated on startup.
- The provider semaphore drops its age bound; the maintenance floor already bounds waits.

## Fixes

- `questions answer <n> -` reads the decision from stdin instead of recording a literal `-`.
- The director's row shows a per-role pause or error streak like every other role.
- Gated commands run from inside a role worktree are refused again, instead of acting on that worktree.
- Migrated prompt image references are rebased line by line, so body text is left alone.
- No-decision mode no longer misses a question asked in the same run another was answered.
- Editing a project's `.pi/settings.json` refreshes the pi default model in a running dashboard.
- A misspelled `backends.<id>` key is refused at validation instead of silently ignored.
- Symlink guards on the prompt queue, the one-shot worktree request files and the no-decision sweep's QUESTIONS.md read.
- Clearer errors for a blocked image preflight, a failed check config request and a failed branch move in `land`.
- Status skips the finished-plan archive parse once bootstrap is over.

## Build and tests

- New policy scans gate duplicate backlog entries, unreadable filing stamps, runtime dependencies and the QA command menu.
- Firing-seam tests pin the dashboard's Backlog, History, Roles, Activity and Pending card controls.
- Shared race-fixture reproducers for no-repro bugs.
- Shared helpers replace duplicated test setup across many suites.

361 files changed, +18232 / −2673 over 279 commits since v0.21.1
