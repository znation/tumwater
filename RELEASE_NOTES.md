# tumwater 0.15.0

## Highlights

- Prompt tokens, the input side of a run, now show up wherever output tokens already did.
  Each place also gives the share served from cache and the share sent before the run's first
  edit. `tumwater status` has a `prompt` column, and `status --json` carries `prompt`,
  `cacheRead` and `promptLabel`. `tumwater report` and `--since` put them on the `**Totals:**`
  line and add `Prompt tokens by model`. `tumwater history` puts them in each run's Usage cell,
  and `history --summary` adds `prompt tok`, `cached` and `pre-edit` columns. They also appear
  on `tumwater logs` `run_end` lines, `tumwater-team runs` lines, a role's Spend line, and the
  failure digest's new `Prompt tokens by model` section. The dashboard shows them in the role
  drawer, the `Runs today` tile, a Usage `Prompt tokens` tile, charts of prompt and cached
  prompt tokens by model, and charts of pre-edit prompt tokens by role and by model.
- Failing runs are easier to spot. `tumwater report`'s `**Totals:**` line counts error-class
  failed runs, and a new `Failed runs by model` line sits beside `Failed runs by role`. The
  `--since` comparison line names both windows' failed runs and merge failures. On the
  dashboard, the team view gains a `Failed today` tile, and the `Merged today` tile names the
  day's merge failures. The Usage view adds a `Failed runs` tile and a `Failed runs by model`
  chart.
- Runs that lost their work are marked instead of reading as a plain `no change`. A run whose
  change the pre-queue self-check reverted is marked in `tumwater history` (listing and trail
  header), `tumwater-team runs`, `tumwater logs` and the dashboard History table. A run cut off
  at its model's context limit now gets the ` (cut off)` marker in `tumwater-team runs` and
  `tumwater logs` too, as it already did in `tumwater history`. `tumwater status`, the
  dashboard's role rows and `tumwater-team status` show a ` · self-check reverted ×N` streak.
  `tumwater report` and `--since` count self-check-reverted runs by role and by model, and
  cut-off runs by model. `history --summary` gets `cut off` and `self-check reverted` columns,
  and the dashboard Usage view charts the new counts. `tumwater doctor` gets `cut-off streaks`
  and `self-check reverts` checks that warn about a role whose runs keep ending this way.
- Subscription runs show what they drew from the plan instead of reading as free `$0.00` runs.
  Their estimated API-equivalent spend now appears in `history --summary` (`est. cost`), the
  per-run Usage cells of `tumwater history`, `tumwater role <id>` and the event feed, and
  `tumwater-team runs`. It also appears in the `--since` comparison line, the failure digest,
  and the dashboard's `Runs today` tile. A run's trail header names its billing as
  `subscription` or `API`.
- Session compactions are broken down further. `history --summary` gains `compactions` and
  `checkpoint compactions` columns. `tumwater report` adds `Compactions by model` and
  `Checkpoint compactions by model`. A run's trail header and its `run_end` feed line name its
  compactions, and the dashboard Usage view charts both new by-model counts.
- `tumwater logs --result merged|none|refused|problems[,...]` keeps only `run_end` events in
  those outcome classes, matching `tumwater history --result`. The dashboard Activity feed has
  a matching Outcome picker.

## CLI

- `tumwater report --failures` adds a `**Top loss causes by spend:**` ranking next to the
  by-time one, so a costly cause that falls outside the time top 5 still shows. Its `Time and
  spend by outcome` cells name each cell's median run duration.
- `tumwater history --summary` (and `--by model`, and the dashboard's Summary/By model tables)
  adds a `median time` column.
- `tumwater report` and `--since` show how long each role's own daily cap held its runs
  (`Held by role caps`). The dashboard's day Usage view shows the same.
- `tumwater role <id>`'s Recent runs, and the role drawer, name each run's model selector and
  its usage.
- `tumwater status`'s header has a backlog badge (ready, plan, bug and held counts).
  `tumwater-team status`'s header names the ready and held counts. Each `tumwater backlog
  --json` plan and bug row names its own hold and the role working on it.
- `tumwater-team status` names a pending scheduled wake. `tumwater guide` points agents at
  the combined `tumwater backlog` read.

## Fixes

- Measured spans in `tumwater report` (`Held by gates`, `Held by role caps`, `Main red`) and
  the failure digest's medians are rounded to the whole second. Before, a real hold could
  print as raw milliseconds, such as `budget 7200001ms` or `30525071ms`. The dashboard's held
  lines round the same way.
- `tumwater report --since … --until …` compared against a prior window of the wrong length.
  It now uses the bounded window's own length.
- `Held by gates` no longer counts a team running on the budget fallback model as held until
  the next resume or midnight.
- A remote ref move after a restart queued two ci wakes a few minutes apart. It now queues one.
- An operator command naming an unknown role printed a second `tumwater: cli exit 1` line.
- The dashboard's review search could attach a body match to the wrong entry after the
  post-review queue shifted.
- Flaky-test quarantine matches test names that nest parentheses correctly when it checks
  whether BUGS.md already has an entry for the test.
- `tumwater-team status`'s `last:` fragment shows the plain no-change streak, not only the
  cut-off streak.
- A wedged `$EDITOR` (for `brief`, `config`, `prompt`, plan/bug and answer edits) is killed
  after 15 minutes with its own timeout error. `tumwater-notes` refuses a failed stdin read or
  a flag-shaped `--file` path cleanly.
- Hand-edited `slots.json` role ids that are not valid ids (such as `../x`) are ignored rather
  than joined into paths. The refusal self-heal's rollback write is atomic.
- Each poll does less serial git work: merge pins and scope reads run concurrently, answered
  questions are read from the file's tail, and concurrent reads of the same pending diff share
  one git call.

## Build and tests

- Flaky tests fixed: the `roleCaps` snapshot test and the held-by-gates report test each read
  one clock, and the review-precheck-watch failure now names its cause.
- `gui-gates`/`gui-routes`, `report-usage-types` and `failure-prompt-stats` are split out.
  The `history --summary` columns come from one ordered table, and the report tests share
  fixtures.

203 files changed, +10098 / −1664 over 328 commits since v0.14.0
