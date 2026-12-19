# tumwater 0.21.2

## Behavior changes

- The director now takes a team slot like every other role: its runs count toward
  `maxConcurrent`, and the dashboard lists a running director as an ordinary working row under
  In progress. On a full team a message to the director waits for the next run to finish — ahead
  of every other queued run.

# tumwater 0.21.1

## Fixes

- The merge repairs a stray `_None yet._` placeholder left beside a new backlog entry before main moves, so it no longer reddens main.
- `history` usage shows the trail form as `(<n> | --last)`, since one of the two is required.
- A malformed issues ledger no longer breaks the GitHub issue mirror; the next scan rewrites it.
- Symlink guards: the project brief, the merge repairs' backlog reads and the claimed entry's prompt reads never follow a symlink out of the checkout.
- A hand-edited run state naming a file other than the backlogs reads as no claim.

## Build and tests

- Firing-seam tests pin the dashboard's boot, drawer, History and Usage listeners and throttles.
- The Paseo plugin's cards and team panel run under the client test rig.
- Shared helpers replace several duplicated reads and parses; nested ternary ladders are flattened.

98 files changed, +6738 / −448 over 82 commits since v0.21.0
