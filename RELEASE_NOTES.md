# tumwater 0.19.1

## Highlights

- A standing blue advisory when a billable team has no daily budget cap.

## Fixes

- Future stamps are rejected or ignored at more read sites: runner state, slots state, event stamps, worktree use, the auto-restart cooldown and the model-check store.
- `issues` ages lost rows' "last seen open" from the close time.
- Flaky tests fixed: spawned-watch readiness and the `doctor -f` follow test.

## CLI

- Help's `--json` field lists are pinned to the emitted keys for `wake`, `issues`, `reclaim`, `retire`, `logs`, `quarantine`, `reviews`, `diff` and `salvage`.

## Build and tests

- New scans for design-doc status clauses and for live-versus-archive duplicate backlog entries.
- Many shared helpers replace hand-rolled duplicates, with no behavior change.

158 files changed, +3727 / −934 over 103 commits since v0.19.0
