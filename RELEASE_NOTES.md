# tumwater 0.20.0

## Highlights

- Review as a run: a merged change's post-merge review now runs as its author role's own run, visible on the role card, runs list and logs, and a reviewer's fix lands as an ordinary pinned change.
- Shared lessons: a tracked `LESSONS.md` rides into every run and director prompt, and the steward grooms every role's lessons into it.
- Every policy scan prints how to fix its offenders, not only the rule.

## Fixes

- The supervisor escalates its abort to SIGKILL, so a child that traps SIGTERM no longer wedges `tumwater start`.
- A crashed review run no longer leaves a ghost "reviewing" label behind.
- A landed reviewer fix is reviewed against its own claims, not the original change's.
- The declared-red detector ignores a fix-up reply that quotes a retracted declaration.
- A reverted change's self-check findings go to its plan, not a BUGS.md entry per finding.
- The merge gate checks a change's backlog diff against the rebased result, so stale-based changes stop re-adding archived entries; the archives' existing duplicates are retired.
- `tumwater plan` and `tumwater bug` refuse a filing that would trip the merge gate's backlog checks.
- `tumwater brief` names the branch its commit landed on instead of always claiming main.
- The zsh completion script works on a plain zsh without compinit.

## CLI

- The Post-merge reviews card and `tumwater reviews` show the review in progress, its runner and elapsed time.
- `tumwater-notes lessons --all` and `lesson retire|replace --role` let the steward read and groom other roles' lessons, guarded by a 3-day freshness rule and per-store locks.
- Help's `--json` field lists now cover `doctor`, `start`, `report`, `archive`, `revert`, `land`, `brief` and the config acks.

## Build and tests

- New scans: final newline on every tracked file, stray backlog placeholders, archive duplicate headings.
- Seam tests feed each dashboard view's real served documents into its render code.
- Many shared helpers replace hand-rolled duplicates, with no behavior change.

376 files changed, +16743 / −4705 over 209 commits since v0.19.1
