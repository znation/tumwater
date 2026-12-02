# tumwater 0.13.0

## Highlights

- The dashboard's Roles, Post-merge reviews and Flake quarantine cards each have a Search box.
  Roles narrows the grouped table by id or label. The other two match what `tumwater reviews
  --grep` and `tumwater quarantine --grep` match. The Inbox tab has a Role picker that narrows
  queued messages to one role, like `tumwater prompt --list --role`.
- The Usage view charts output tokens, real spend and estimated spend for each model selector,
  so a mixed-provider team sees which exact model used the tokens and money. It also charts
  each day's dropped post-merge reviews by role.
- Stale work is easier to spot. `tumwater status`, the dashboard roles table,
  `tumwater-team status`, `tumwater role <id>` and the role drawer show how long a role has held
  its claimed entry. The dashboard's Plans, Bugs and Questions rows show how long each entry
  has waited.
- `tumwater` commands start faster and the team spends less CPU on bookkeeping. A command no
  longer loads the agent backends to check the repo is ready. The committer identity,
  host-sleep sample and `githubTarget` each take one spawn. The `git --version` probe runs once
  per ten minutes, and the main watch reads a mirror's HEAD from files. A rebase is skipped when
  nothing has moved, and the end-of-run sweep reads only processes started during the run.

## CLI

- `tumwater-team status` reports a paused team, a scheduled stop and paused roles. Its header
  uses the same main-check badge as `tumwater status`, so it shows a cleared red, the next full
  check's due time, and a green that main has since moved past. When main is red it names the
  failing tests. Queued merges show their queue position and wait, along with the change being
  merged now. A role holding no claim shows its last run's outcome.
- `tumwater-team runs` takes its count as `-n <n>`, like every other list. It refuses a
  repeated, missing or flag-shaped `--role`/`-n` value, and suggests the closest role name for a
  typo.
- `tumwater role <id>` and the role drawer report the lessons store's count and bytes, the
  note's bytes against its 4 KB cap, a deferred inbox prompt and when it is delivered, and (for
  `ci`) the parity ledger.
- A run's prompt names its note's size against the 4 KB cap. `tumwater-notes show` and
  `tumwater-notes lesson list` print the lessons store's usage. A refused `lesson add`,
  `replace` or `retire` names the store's usage and suggests the closest lesson id for a typo.
- `tumwater questions` and `tumwater questions --answered` take `--role` to list one role's
  questions.
- `tumwater history <role> <n>` names the post-merge review state of the commit the run merged.
- `tumwater doctor` has a `stale plans` row for planned entries that have waited 14 days or more.
- `tumwater report` and `tumwater report --since` count the post-merge reviews dropped without
  a verdict, by role.
- `tumwater issues --show <n>` and the dashboard issue view name the backlog entry that mirrors
  the issue. An issue the director reported fixed reads `fixed` on list rows and no longer
  counts as waiting.

## Fixes

- A maintenance role whose change is rejected while another of its runs is finding nothing to
  do now runs its fix right away. Before, it waited for unrelated work to merge, for up to
  3 hours.
- The `<team>` block in run prompts counts the default 3 feature and bugfix instances, not 1.
- `tumwater run` no longer runs out of JavaScript heap ~12 s after startup on a repo with large
  build output (GitHub issue #6). The code index skips `target/`, `__pycache__`, `.next` and
  `.nuxt` trees, and any file over 1 MiB.
- Quarantine files one BUGS.md entry per flaky test, not one per parametrized variant (GitHub
  issue #7), including tests with nested parameter groups.
- The dashboard's pulsing live dots no longer keep Safari's GPU process at 70–120% CPU.
- The GitHub-issues Settings card links an issue's url only if it starts with http(s). A
  hand-edited `javascript:` url in the issues ledger can no longer become a clickable link.
- The false-fix guard accepts an attribution-only edit of an already-Fixed entry whose heading
  ends `— fixed <date> by the <role> role`.
- The orphaned-process alert reads "1 orphaned process is" for a single orphan.

## Build and tests

- The gate runs ~33% faster and the unit suite ~21% faster. The suite runs two workers per
  core, gate lint type-checks only the changed files, and three repo-wide policy scans are
  cheaper.
- Tests spawn fewer processes. Fixture checks use a fake `npm`, and `initializedRepo` copies an
  initialized template instead of initializing each repo. The CLI can also run as a function,
  the groundwork for running tests' CLI commands without a child process.
- Two flaky tests are fixed: team-cli's queued-line test and the `spawnReadyChild` victim
  fixture.

277 files changed, +10172 / −1592 over 230 commits since v0.12.0
