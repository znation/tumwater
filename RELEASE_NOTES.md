# tumwater 0.15.0

## Highlights

- Prompt-token counts, with cached and pre-edit shares, in status, report, history, logs and
  the dashboard.
- Failed runs and merge failures counted in the report and on the dashboard.
- Runs reverted by the self-check or cut off at the context limit are marked and counted, and
  `tumwater doctor` warns about streaks of them.
- Estimated spend for subscription runs wherever cost is shown.
- Session compactions broken down by model and per run.
- Filter `tumwater logs` and the dashboard feed by run outcome.

## CLI

- `tumwater report --failures` ranks loss causes by spend and shows median run times.
- `tumwater history --summary` shows a median run time per role or model.
- `tumwater report` shows how long each role's daily cap held it.
- Role views name each recent run's model and usage.
- Backlog counts in the `tumwater status` and `tumwater-team status` headers.
- `tumwater-team status` names a pending scheduled wake.

## Fixes

- Report durations no longer print as raw milliseconds.
- Bounded `tumwater report --since` windows compare against a prior window of the right length.
- Time on the budget fallback model no longer counts as held by the budget gate.
- A remote ref move after a restart queues one ci wake, not two.
- An unknown role name no longer prints a second exit line.
- The dashboard's review search no longer matches the wrong entry after the queue shifts.
- Flaky-test quarantine handles test names with nested parentheses.
- `tumwater-team status` shows the plain no-change streak.
- A wedged editor times out after 15 minutes.
- Stricter checks on hand-edited slot records and `tumwater-notes` input.
- Less serial git work per poll.

## Build and tests

- Two clock-dependent flaky tests fixed; several modules split.

203 files changed, +10098 / −1664 over 328 commits since v0.14.0
