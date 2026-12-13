# tumwater 0.17.0

## Highlights

- `tumwater doctor` warns when pi sends a local reasoning model no thinking cap.
- Assigned feature and bugfix runs get a goal-first charter and shorter rules.

## Fixes

- Diff truncation and the ACP line buffer cap in UTF-8 bytes, not string code units.
- A failed write of the check-declaration attempt record reports instead of ending the poll.
- An unreadable worktree config source answers "no config" instead of failing the run.
- The opencode backend's spawn timeouts end in SIGKILL, so none can hang.
- Session-ledger stamps reject Infinity.
- The suite's fake npm registry is written atomically, so a concurrent fake npm never runs an empty script.
- Dead strike-cap and `subscription_window_*` plumbing removed.

## Build and tests

- New tests pin the claims in `docs/how-it-works.md`, `docs/cli.md` and the merge-pipeline docs.
- `doctor-project-checks.ts` split; the dashboard's success-message guard shared.

105 files changed, +4545 / −783 over 54 commits since v0.16.0
