# tumwater 0.16.0

## Highlights

- `tumwater acp` runs and steers the team from Paseo or any ACP client: prompts, slash
  commands, a mode picker, a live activity feed and a catch-up on reconnect.
- A Paseo plugin (`paseo-plugin/`, the separate `tumwater-paseo` package): team badges,
  timeline cards, notifications, usage and search.
- `tumwater start --detach` runs the team in the background.
- One team per repository; status and the dashboard say where it is running.
- Mirrored GitHub issues go back in the queue when edited or commented on, and queuing one
  wakes the director.
- Claude and Codex runs get the guard against pattern-matched process kills.

## CLI

- `tumwater paseo status|control|watch|search` answer versioned JSON for the plugin.
- `tumwater logs --start-log` reads the detached team's output.
- `tumwater issues --scan` runs one GitHub mirror scan on demand.
- `tumwater report` shows time held by provider-failure holds.
- Question JSON rows name the role that asked.

## Fixes

- A run-start `git clean` that cannot delete a file no longer blocks every role (GitHub
  issue #8); `tumwater doctor` names such files.
- Salvage patches no longer capture build output (GitHub issue #9).
- An issue closed on GitHub leaves its note on the backlog entry still mirroring it.
- The unanswered-request warning covers Claude, OpenCode and Codex runs.
- oMLX memory-pressure aborts trip the team-wide provider hold.
- Lessons pasted with their `L<n>` label are stored without it.
- The dashboard's permit, check and workspace badges no longer render empty icons.
- The post-merge review queue keeps only the newest 100 settled records.
- Sturdier handling of torn or hand-edited state files and concurrent review-queue writes.
- Doc corrections, including the retired model-failure fallback.

## Build and tests

- 22 new tests pin the docs' claims to the code.
- Eligible CLI tests run in-process; the compile no longer uses `--incremental`.
- Several flaky follow and gate tests fixed; a dead suite-rerun tripwire removed.
- CI checks the Paseo plugin.

510 files changed, +44164 / −6631 over 487 commits since v0.15.0
