# tumwater 0.12.0

## Highlights

- Runs can now see the rest of the team. Run and director prompts carry a generated `<team>`
  block that maps the enabled roles and who picks up what each one records. A new read-only
  `tumwater-team` command (`tumwater-team status`, `tumwater-team runs`) shows each role's
  claimed entry, main's check, the merge queue and recent runs, capped at 4 KB a view.
- The dashboard's Settings view has a "Changed from defaults" card that lists every config
  value that differs from its default and refreshes after each save or unset.
- More dashboard cards can act without a shell. Post-merge reviews and Flake quarantine rows
  each have a View with the full detail. The post-merge reviews card can requeue dropped
  reviews. The role drawer can retire a single lesson with two clicks. Plan, bug and queued
  prompt rows can be moved to the back.

## CLI

- `tumwater role <id> --retire-lesson L<n>` drops one lesson from a role, so the over-cap
  lessons warning has an operator-side remedy that keeps the good lessons.
- `tumwater plan --bottom <n>`, `tumwater bug --bottom <n>` and `tumwater prompt --bottom <n>`
  defer an entry or a queued prompt to the end, the counterparts of `--top`.
- `tumwater prompt --edit <n> --at <when>` re-defers a queued prompt or sends it now, without
  cancelling it and losing its place or images. `/api/prompt-edit` now honours its `defer` field
  too.
- A base role id in `--role` (for example `feature`) now includes its instances (`feature-2`,
  `feature-3`) in `history`, `diff --overlaps`, `prompt --list` and `tumwater-team runs`,
  matching `logs`, `reviews` and `status`.
- The doctor's `post-merge reviews` row names a review parked by a provider failure, instead of
  reading ok while the drain skips it.
- The GitHub-issues mirror's "not mirroring" scan-age warning is gone. An old scan only meant
  the team was not running.

## Fixes

- A pushed fix closes its GitHub issue within about 5 minutes. The `waitingPush` records are
  re-checked between hourly scans, so the blue "push main" banner no longer lingers.
- GitHub-issues ledger writes are serialized, so a scan that spans a decline or close no
  longer overwrites another writer's record.
- A reviewer-fix merge's tree is verified after its in-lock rebase, before main moves. A
  check made before the rebase could put an unchecked, doubled-line tree on main.
- Model-check surfaces (alert, doctor row, feed warning) name a pi seam with no declared model
  `pi default` instead of `?/?`.
- Fixes from post-merge reviews of 0.11.0 changes: a hand-edited issues ledger with a malformed
  list no longer stops the mirror's scan, a fix commit is recorded as its full sha so it is not
  cited twice, and the unisolated-Codex-home doctor row also matches a non-normalized
  `~/.codex` path.

## Build and tests

- The main-watch fixture-SHA collision flake is fixed. Each baseline fixture gets a unique seed
  commit, so the process-wide verdict cache can't mix up two fixtures built in the same second.
- Runner tests that wait for a run's half-done edit look up the role's worktree on every poll.
  Ten of them read the path before the run leased its slot and timed out at 30 s.
- The `waitForQuietHost` deadline error names the host load, to separate a starved spawn from a
  hung one in the orchestrator-budget e2e flake.
- `backlog-write.ts` is split by verb. Shared helpers replace hand-copied salvage-endpoint and
  queue-stamp code. Stranded imports in 12 files are moved back above their doc comments.
- PRINCIPLES.md is back under its 4,000-character prompt cap, with its Budgets re-measured.

160 files changed, +6613 / −1439 over 75 commits since v0.11.0
