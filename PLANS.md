# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo model picker, part 2/3: a pick in Paseo's own model picker is saved to `tumwater.json`, with the choices from Paseo's model lists (requires part 1/3 landed) (reported by the user 2026-12-26)

**Needs review 2026-12-27 by feature: too large for one run.** It bundles at least four separate changes: the `tumwater paseo set-model` subcommand (contract, config lock, validator refusals, round-trip tests); the plugin's model-list fetch, handle and `paseo provider models` fallback, and the backend mapping; the ACP `discover`/`config`/`configure` transformer with the pre-`config` re-send guard and the `thought_level` option; and the docs. Each needs its own tests, and the plugin side cannot be checked against the SDK without `npm run paseo-plugin:check` installing it over the network. Split it into a CLI-writer part and a plugin-picker part before claiming.

**Goal.** With the plugin installed, the model picker of a Tumwater agent lists the models Paseo knows for the backends tumwater can run, and a pick sets the team's default tier in `tumwater.json`. The running team applies it through the normal live reload.

**Decisions (from the user, 2026-12-26).** Paseo's backend and model lists are the source of the choices; tumwater builds no list of its own. The picker sets `model.default`; `small`, `strong` and per-role overrides keep their values (part 3/3 edits those).

**Approach.**
1. A new subcommand, `tumwater paseo set-model --contract 1 --cwd <dir> --backend <id> --model <id> [--thinking <level>]`, writes `model.default` as `{ backend, model, thinking? }` through `writeConfigMutation`, under the config lock and with `validateConfig` deciding. A string `model` becomes a map, as `config set model.<tier>` already does. A refusal (for example a legacy top-level `provider`) is answered with the validator's message and writes nothing.
2. The plugin fetches the lists with `paseo.providers.listModels(<id>)` through the handle index.server.ts already saves from hooks and handlers (`paseoHandle`). ACP transformers are not handed that handle, but they run in the same process. Before the first hook or handler call there is no handle; use `paseo provider models <id> --json` then.
3. Map Paseo's `pi`, `claude`, `codex` and `opencode` to the tumwater backend of the same name. Leave out `omp`, which tumwater has no backend for, and custom Paseo providers, whose environment and login tumwater would not use. A provider that is disabled or fails to list adds nothing and must not break the picker.
4. An ACP transformer beside the card one: `discover` and `config` replace the one-entry list with the full one, labelled like `Claude · Opus 5.6`, with each model's thinking levels limited to `THINKING_LEVELS`. The current model stays listed when Paseo does not know it. Values use part 1/3's `<backend>:<model>` form.
5. `configure` handles the `model` and `thinking` targets: run `set-model`, then `context.apply(change)`, so tumwater answers the option list at the new value and Paseo's copy follows. For `thinking`, tumwater also has to advertise a `thought_level` option.

**The trap to design for.** Paseo re-sends the agent's saved model on every open and resume, and fills a new agent's form with the last model used for the provider, even in another project. Saving those would silently undo a change made in the CLI or the dashboard. Paseo applies saved values before it emits `session.opened`, and first calls a transformer's `config` hook right after (read at v0.22.4). So a `configure` call for a session whose `config` hook has not run yet is a re-send: answer it as handled and write nothing. Part 1/3's rule that the ACP request itself never writes stays, so clients without the plugin cannot trigger this either.

**Do not** set `acpOptions.perModelThinkingOptions`: Paseo would select every model in turn while it discovers the list.

**Acceptance.**
- `set-model` round-trips: after a write, `configForRole` for a default-tier role resolves to the picked backend, model and thinking, for each of the four backends, from a string `model`, from a map, and from no `model`. `small` and `strong` entries are unchanged.
- A re-send before the session's first `config` call leaves `tumwater.json` byte-identical; the same pick after it is saved.
- A failed write shows its message in Paseo and leaves the picker on the current model.
- Pure logic lives under paseo-plugin/shared/ so the root suite tests it, as the card and status mapping do. `npm run paseo-plugin:check` passes against the pinned SDK 0.18.2, whose transformer already has `discover`, `configure` and `config`.
- docs/paseo.md and paseo-plugin/OVERVIEW.md describe the picker, say that it changes the whole team, and list the backends covered.
- Live check, a hand step for the operator: pick a model in Paseo and see `tumwater.json` change; change the model with the CLI, reopen the agent, and see the CLI's value kept.

### Paseo model picker, part 3/3: set each tier's and each role's backend, model and thinking from the plugin's Team panel (requires part 2/3 landed) (reported by the user 2026-12-26)

**Goal.** The Team panel gets a Models section that shows and edits what the native picker cannot: the `small`, `default` and `strong` tiers and the per-role overrides, with separate Backend, Model and Thinking choices.

**Approach.**
1. The panel uses part 2/3's lists and backend mapping, so both places offer the same choices.
2. `tumwater paseo set-model` gains `--tier <small|default|strong>` (default `default`), `--role <id>`, and `--clear`, which removes that tier's or role's override. Role writes go through `setRoleModelFields`, the dashboard role drawer's own writer; tier writes share part 2/3's.
3. The panel needs the current values. Serve them from the CLI under the contract (either in the `tumwater paseo status` row or by a read subcommand; choose the one that keeps the polled status small), with each value marked as set here or inherited and from where. The plugin decides none of this (plans/paseo-plugin.md P1).
4. A plugin RPC carries the edit; the panel refetches after it and shows a refusal's message.
5. Changing Backend clears Model until one is chosen, so a backend is never saved with another backend's model id.

**Acceptance.**
- Setting and clearing a tier and a role each round-trip through `configForRole`; clearing the last override leaves no empty object in `tumwater.json`.
- An inherited value reads as inherited. Editing `default` changes what an inheriting tier shows and leaves an explicit one alone.
- A model that Paseo does not list still shows as the current value.
- An unknown role, tier or thinking level is refused with the CLI's own message and writes nothing.
- The section works on a phone-width layout and in a dark theme. docs/paseo.md and paseo-plugin/OVERVIEW.md describe it.

### Give ACP `/status` the `--role <id>[,<id>...]` narrowing the CLI's `tumwater status --role` already carries — `/status --role feature,qa` answers the status reply with its `Roles:` count taken over the listed roles only, followed by one line per listed role showing that role's current state label, while the header, spend, inbox, questions, merge-queue, wakes, stop and `Last merges:` lines stay team-wide as the CLI's scoped header does — today `statusHandler` in src/acp/acp-team-commands.ts drops every word after `/status`, so `/status --role feature` silently answers the whole team's counts and an operator in Paseo cannot see what one role is doing, while the CLI scopes the same snapshot through `scopeSnapshotToRoles` (src/status/status-data.ts) after `parseRoleListScope` (src/cli/cli-args.ts) (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the waiting `/answer` lines-kept entry, the pending `/inbox --role` narrowing, the waiting `/plan`/`/bug` `--done` view and the Paseo model picker series: this entry takes only the `status` COMMANDS row's inputHint/description in src/acp/acp-commands.ts, `statusHandler` and `statusText` in src/acp/acp-team-commands.ts, the `/status` docs row in docs/paseo.md, the `/help` status-row pin and new `/status` tests in test/acp-commands.test.ts — disjoint lines from the answer, inbox, plan, bug, questions and reviews rows and handlers; re-read `statusHandler`, `statusText`, the `/wake` `--role` parse, the `status` COMMANDS row, the `/status` docs row and the `/help` pins at implementation time because main moves)

**Goal.** Every other ACP read that the CLI scopes by role already takes `--role` (`/wake --list`, `/questions`, `/reviews`, and `/inbox` once its pending entry merges). `/status` is the exception, and it does not even refuse the flag. `HANDLERS.status` is `statusHandler`, which ignores `rest`, so `/status --role feature`, `/status nonsense` and `/status` all print the same reply. This entry makes `/status --role <ids>` answer the scoped view and makes a stray word refuse, as the other commands do.

**Approach.**
1. `statusHandler` (src/acp/acp-team-commands.ts) parses `rest`:
   - Empty `rest` keeps today's reply byte for byte.
   - Exactly `--role <value>` parses the value with `parseRoleListFlag(["--role", value], deps.knownRoleIds(ctx.root))` under `withCliWording(ctx.root, …)`, the way `wakeHandler`'s `--role` arm already does. Unknown ids and an empty value therefore refuse with the CLI's own `unknownRoleMessage`/`ROLE_VALUE_ERROR` wording.
   - `--role` with no value answers the same `--role needs role ids: \`--role <id>[,<id>...]\`` sentence `/wake` uses. Reuse `WAKE_ROLE_VALUE_SENTENCE`, renamed to a neutral `ROLE_VALUE_SENTENCE`, rather than writing a copy.
   - Any other word, or a repeated `--role`, refuses with `` status takes nothing, or `--role <id>[,<id>...]` ``. No status read happens before a refusal.
2. A scoped call reads `deps.readStatus(ctx.root)` once and narrows it with `scopeSnapshotToRoles(snap, roles)` (already exported from src/status/status-data.ts, and the scoping `tumwater status --role` uses: a base id keeps its instances).
3. `statusText` gains an optional second parameter, the role-line renderer. When it is present, the role lines go directly after the `Roles: N of M running.` line, where N and M count the scoped rows. Each line reads `  <role>: <phase>`, in the snapshot's row order. `<phase>` is the label `roleRowCells(snap, root, row).phase` (src/ui/status-model.ts) computes, which is the state label the CLI table and the dashboard render for that row. Pass the unscoped snapshot's gates (it is the same object spread, so `paused`, `pausedRunners` and `mergeQueue` carry over). When the listed ids keep no row (for example, a known role that is disabled), the reply replaces the role lines with the one line `  none of the listed roles is enabled (<ids joined with ", ">).` The `Roles:` line then reads `Roles: 0 of 0 running.`
4. Change the `status` COMMANDS row's `inputHint` from `""` to `[--role <id>[,<id>...]]` and append `, narrowed to the listed roles by --role` to its description. Update the `/status` row in docs/paseo.md the same way.

**Files.** src/acp/acp-team-commands.ts, src/acp/acp-commands.ts (COMMANDS row only), docs/paseo.md, test/acp-commands.test.ts.

**Acceptance.**
- `/status` with no argument returns exactly the reply the existing `/status renders the snapshot's own figures` test pins.
- Fixture: a snapshot whose rows are `feature` (running), `feature-2` (idle) and `qa` (idle). `/status --role feature` answers `Roles: 1 of 2 running.` followed by a line for `feature` and a line for `feature-2`, and no `qa` line. The spend, inbox, questions, merge-queue, wakes and `Last merges:` lines are identical to the unscoped reply's. Use a `tmpdir()` root from test/fixtures/repo-fixtures.ts so the phase read has a real directory.
- `/status --role qa,feature-2` answers `Roles: 0 of 2 running.` with exactly those two role lines, in snapshot row order.
- `/status --role nosuch` answers the CLI's unknown-role sentence naming `nosuch`. `/status --role` answers the role-value sentence. `/status extra` and `/status --role qa --role feature` answer `` status takes nothing, or `--role <id>[,<id>...]` ``. None of the four calls `readStatus`: the fake's `calls` log stays empty.
- A known id with no enabled row answers `Roles: 0 of 0 running.` and the `none of the listed roles is enabled (<id>).` line.
- `/help` lists `/status [--role <id>[,<id>...]]`, and the help pin is updated. docs/paseo.md's `/status` row names `--role`.
- `/wake --list --role` keeps its existing replies after the sentence constant is renamed: the existing `/wake` tests pass unchanged.

### Give ACP a `/backlog` command — the cross-kind view the CLI's `tumwater backlog [--ready] [--held] [--grep <text>] [--done]` and the dashboard's backlog view already carry — `/backlog --ready` answers the planned features, open bugs and open questions in one reply, where Paseo today needs `/plan --list`, `/bug --list` and `/questions` as three separate turns (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the `/status --role` entry, the `/start for <duration>` entry and the Paseo model picker series: this entry adds a new `backlog` COMMANDS row, `HANDLERS` arm and `TeamControlDeps` member, a new handler in src/acp/acp-backlog-commands.ts and a new seam in src/cli/cli-query-commands.ts, and touches none of the `status`/`start` handlers or rows those entries edit; re-read `cmdBacklog`, `runBacklogDone`, `renderBacklogListText` and the ACP fakes at implementation time because main moves)

**Goal.** An operator steering from Paseo wants the one picture of what is waiting — every planned feature, open bug and open question, with holds and `[working on it: …]` marks — that `tumwater backlog` prints and the dashboard's backlog view shows. ACP offers no `/backlog`: `runAcpCommand` answers its closest-command suggestion. The operator has to send `/plan --list`, `/bug --list` and `/questions` separately, and none of the three shows holds beside bodies the way the combined view does. After this change `/backlog` answers the CLI's own prose for the same flags.

**Approach.**
1. src/cli/cli-query-commands.ts — hoist `cmdBacklog`'s two closures to module-level functions that `cmdBacklog` keeps calling, so its output stays byte-identical. They are `readBacklog`, which reads, positions, greps and applies `--ready`/`--held`, and `renderBacklogText`, which renders the Markdown plus the `_(<n> held|unheld … hidden; run \`tumwater backlog\` to see them)_` note. Also hoist `runBacklogDone`'s `build` to a module-level function returning the prose or the JSON document. Add one exported `renderBacklogOverviewText(root: string, flags: readonly string[]): string`, the ACP seam, shaped like `renderBacklogListText` in src/cli/cli-backlog-view.ts. It parses `flags` with the same `parseGrepFlag(…, grepValueError("backlog"))` and `flagValue(…, "-n")`, then runs `cmdBacklog`'s four rival `fail` sentences in the same order. It refuses `--json` with `--json answers a data document — the ACP backlog reply is one prose snapshot` and `-f`/`--follow` with `-f/--follow repaints a live view — the ACP backlog reply is one prose snapshot`. Any other leftover word refuses with `/backlog takes --grep <text>, --ready, --held, or --done [-n <count>]`. Otherwise it returns the same text `cmdBacklog` prints for those flags: the active view, or the done view's prose with `-n` capped by `parseCountFlag("-n", …, BACKLOG_MAX_LISTED)`. The hidden-entries note keeps the CLI wording verbatim, the precedent `renderBacklogListText`'s own `tumwater plan --list` note set. Like `renderBacklogListText`, the seam does not call `refuseTeamWorkspace`.
2. src/acp/acp-commands.ts — add a required `TeamControlDeps` member `backlogOverview: (root: string, flags: readonly string[]) => string`, documented like `listBacklog`, and wire it to `renderBacklogOverviewText`. Add a COMMANDS row after `bug`: `{ name: "backlog", inputHint: "[--grep <text>] [--ready | --held] | --done [-n <count>] [--grep <text>]", description: "show the planned features, open bugs and open questions in one view, or the newest finished plans and bugs with --done" }`. Add a `backlog` arm to `HANDLERS`. The uninitialized session's offer (`availableCommandNames`) needs no change because it lists only help, init and status.
3. src/acp/acp-backlog-commands.ts — export `backlogHandler: CommandHandler`, which answers `withCliWording(ctx.root, () => deps.backlogOverview(ctx.root, rest))`. It is read-only, files nothing and wakes nothing. Add a doc comment naming the seam.
4. docs/paseo.md — add the `/backlog …` row to the command table after `/bug`, matching the COMMANDS row (test/docs-paseo.test.ts's "names every command the table registers" checks it).

**Files.** src/cli/cli-query-commands.ts, src/acp/acp-commands.ts, src/acp/acp-backlog-commands.ts, docs/paseo.md, test/acp-backlog-commands.test.ts (handler tests over the fake, plus seam tests over a fixture repo), test/acp-commands.test.ts (its fake deps gain the member, and the `/help` pin gains the row). Grep test/ for other full `TeamControlDeps` fakes; `listBacklog` appears only in those two files today.

**Acceptance.**
- `/backlog` in an initialized session calls `backlogOverview` once with no flags and answers its text unchanged. `/backlog --ready --grep budget` passes `["--ready", "--grep", "budget"]`. A refusal the dep throws comes back as the reply's error wording, and the handler records nothing.
- Seam, over a fixture repo with one held and one ready plan, one open bug and one open question: the seam's text with no flags equals what `tumwater backlog` prints for that repo, minus the trailing newline. The same holds for `--ready`, `--held`, `--grep <text>` and `--done -n 1`. The expected text is captured from the CLI command itself (the backlog-render tests' harness), not built by calling the seam twice.
- The seam's `--ready` text ends with `_(1 held entry hidden; run \`tumwater backlog\` to see them)_`.
- Refusals, each naming its rule and reading nothing past the parse: `--ready --held` answers the mutually-exclusive sentence. `--done --ready` answers `--ready needs the active list (finished entries carry no holds)`. `-n 2` without `--done` answers `-n needs --done (it limits the finished entries listed)`. `--grep` with no value answers the backlog grep-value sentence. `--json` and `--follow` answer the two snapshot sentences above, and `extra` answers the `/backlog takes …` sentence.
- `tumwater backlog` with each of its flag sets prints the same bytes as before the hoist. The existing test/backlog-render.test.ts `backlog` tests pass unchanged.
- `/help` in an initialized session lists the `/backlog` row, and docs/paseo.md's table names `/backlog`. An uninitialized session still offers only help, init and status.

**Anchors verified at main c48f3069b.** `cmdBacklog`, `runBacklogDone` and `DONE_FLAG` in src/cli/cli-query-commands.ts. `renderBacklogListText`, `renderFinishedSection` and `BACKLOG_MAX_LISTED` in src/cli/cli-backlog-view.ts. `renderBacklogMarkdown` in src/backlog/backlog-render.ts. `TeamControlDeps.listBacklog`, `COMMANDS`, `HANDLERS` and `availableCommandNames` in src/acp/acp-commands.ts. `fileBacklogHandler` in src/acp/acp-backlog-commands.ts. `withCliWording` in src/acp/acp-command-shared.ts. The docs/paseo.md command table.

### The director's pin leads the merge drain while its inbox holds a prompt — today a queued director change waits behind every older pin, and the director's next prompt waits for it, so the user's work sits behind the team's (planned 2026-12-27 by the director role; requested by the user: "While there's anything sitting in the director's inbox, the director role should take priority over all others"; standalone — no sibling series; takes only `pinCandidatesOrdered` in src/merge/merge-drain.ts, its tests in test/merge-drain.test.ts and the two docs/how-it-works.md bullets named below — disjoint from the ACP `/status --role`, ACP `/start for` and Paseo model picker entries; re-read `pinCandidatesOrdered`, `inboxSize` and the drain-order test at implementation time because main moves)

**Goal.** The user asked that the director take priority over every other role while its inbox holds anything. The permit side already does: `roleTier` gives the director `OPERATOR_TIER` (−3), below `MERGE_TIER` (−2) and `VERIFY_TIER` (−1), so `fairOrder` and the team `Semaphore` hand it the next freed permit ahead of every waiter, the maintenance floor included (docs/how-it-works.md: "The director runs your prompts ahead of every role"). The gap is the merge drain. `drainMerge` starts one gate-then-merge task for the first candidate `pinCandidatesOrdered` returns, and that order is pin age alone. A director pin waits behind every older feature, bugfix and maintenance pin, each a full gate and review. Meanwhile skip.ts's `ownPinDraining` hold (`isEligible` in src/scheduling/scheduling.ts) keeps the director's next queued prompt waiting until that pin settles. On 2026-11-22 the director waited 3 h behind the queue (the comment on the test "the drain merges the oldest pin first, not the first role in runner order"). The fix: while the director's inbox holds a deliverable prompt, the director's own authored pin goes first in the drain. In-flight merge tasks still finish; the drain stays single-flight (INV-G6).

**Approach.**
1. src/merge/merge-drain.ts — in `pinCandidatesOrdered`, after the existing date sort (and on the single-candidate early return too, where it is a no-op), move the director's authored candidate (`reviewFix === undefined && candidate.runner.role === DIRECTOR_ROLE`, `DIRECTOR_ROLE` from src/roles/roles.ts) to the front when `inboxSize(ctx.root, DIRECTOR_ROLE) > 0` (`inboxSize` from src/inbox/inbox.ts — the deliverable count skip.ts reads, so a prompt deferred by a not-before marker does not count). Every other candidate keeps its date order. With an empty director inbox the order does not change. Keep it in one small named helper (for example `directorFirstWhenPrompted(root, candidates)`), kept unexported per L1. Update the `drainMerge` and `pinCandidatesOrdered` doc comments to name the rule.
2. The rule covers the director's authored pin only. A reviewer-fix pin keeps its date order whoever authored the reviewed change, because the director's queued prompt is held only by its own pin (`ownPinDraining`). Every later gate stays as it is: `startHeld`, `pinnedRetrySha`'s conflict limit, `pinClaimWithdrawn`. A director pin that `startHeld` turns away falls through to the next candidate exactly as today.
3. docs/how-it-works.md — in the **Gate then merge.** bullet, keep the quoted phrase "oldest eligible kept pin, by its commit's date" intact, since test/docs-how-it-works-merge-pipeline.test.ts quotes it. Add one sentence: while the director's inbox holds a prompt, the director's own pin goes first. In the "The director runs your prompts ahead of every role" bullet, extend the sentence about waiting for its own last change: that change goes first in the merge drain while a prompt waits, so the wait is at most the merge task already in flight plus its own gate.

**Files.** src/merge/merge-drain.ts, test/merge-drain.test.ts, docs/how-it-works.md. No src/scheduling, semaphore or inbox change.

**Acceptance.**
- Build the new test in test/merge-drain.test.ts on the existing `pinAged`/`makePipeline`/`runnersFor` helpers, the same way as "the drain merges the oldest pin first, not the first role in runner order". Pin `alpha` oldest and `director` newest, queue one prompt in the director's inbox with `enqueueRolePrompt`, and one `drainMergeQueue` leaves `pipeline.merge?.roles` equal to `["director"]`. Abort and await the task as that test does.
- The same pins with an empty director inbox start `alpha`, the oldest. Pin this in its own test, so swapping the inbox condition fails one of the two.
- With only a not-yet-due prompt in the director's inbox (a not-before marker in the future), the drain starts `alpha`.
- The existing "the drain merges the oldest pin first, not the first role in runner order" test passes unchanged, along with the reviewer-fix ordering tests and test/docs-how-it-works-merge-pipeline.test.ts.
- docs/how-it-works.md states the director-first rule in both bullets named above. The change touches no docs/invariants.md entry: grep the "Gate" and "Provider concurrency" sections for a drain-order claim first, and update one in the same commit if it exists.

### Give ACP a `/report` command — the usage report the CLI's `tumwater report [--days N] [--role <id>[,<id>...]] [--failures]` already prints — `/report --days 7` answers the Markdown usage report for the last seven days, where Paseo today answers `/report` with a closest-command suggestion and an operator steering from Paseo cannot see spend, runs or failures without a terminal (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the waiting `/backlog` entry, the `/status --role` entry, the director-pin merge-drain entry and the Paseo model picker series: this entry adds a `report` COMMANDS row, `HANDLERS` arm and `TeamControlDeps` member placed after the `reviews` ones, plus a new src/acp/acp-report-command.ts, and touches none of the rows, arms or handlers those entries edit; re-read `COMMANDS`, `HANDLERS` and the test fakes at implementation time because main moves)

**Goal.** The usage report is how an operator checks what the team costs and how it is going: tokens, runs, cost and commits per day, plus the held wall-clock, and with `--failures` the failure digest. The CLI (`tumwater report`) and the dashboard (`/api/report`) both show it. ACP has no `/report`, so `runAcpCommand` answers its closest-command suggestion. After this change `/report` answers the same Markdown the CLI prints for the same `--days`, `--role` and `--failures` flags. The rival shapes `--since`/`--until`, `--json` and `-f/--follow` stay CLI-only, the same way `/reviews` leaves `--json` and `-f/--follow` to the CLI.

**Approach.**
1. src/acp/acp-commands.ts — add a required `TeamControlDeps` member `usageReport: (root: string, days: number, roles: readonly string[] | null, failures: boolean) => string`. Document it the way `listPostReviews` is documented. Wire it in `defaultTeamControlDeps` to the CLI's own renders over the CLI's own collectors: `renderFailureMarkdown(collectFailureReport(root, days, roles ?? undefined))` when `failures` is set, else `renderReportMarkdown(collectReport(root, days, roles ?? undefined))`. These are the same calls `dayReportShape` in src/report/report.ts makes. Add a COMMANDS row after `reviews`: `{ name: "report", inputHint: "[--days <n>] [--role <id>[,<id>...]] [--failures]", description: "the usage report — tokens, runs, cost and commits per day over the last 14 days or --days <n>, narrowed by --role, or the failure digest with --failures" }`. Add a `report: reportHandler` arm to `HANDLERS` after `reviews`. `availableCommandNames` needs no change: an uninitialized session still offers only help, init and status.
2. src/acp/acp-report-command.ts (new) — export `reportHandler: CommandHandler`, shaped like `reviewsHandler` in src/acp/acp-review-commands.ts. Inside `withCliWording(ctx.root, …)`, walk the words once. `--days` and `--role` each consume the next word as their value, `--failures` is bare, and a repeated flag refuses through `rejectRepeatFlag`. Any other word refuses with `report takes --days <n>, --role <id>[,<id>...] and --failures — --since, --until, --json and -f/--follow stay on the CLI's tumwater report`. That covers `--since 2h`, `--json`, `-f`, `--follow` and stray prose. The days value is `parseCountFlag("--days", value, REPORT_MAX_DAYS)` when given and `REPORT_DEFAULT_DAYS` otherwise (both constants in src/events/event-window.ts), so a bad or missing value refuses with the CLI's own wording. Roles come from `parseRoleListFlag(rest, deps.knownRoleIds(ctx.root))`. The handler then answers `deps.usageReport(ctx.root, days, roles, failures)` unchanged. It is read-only: it writes nothing and wakes no role. Keep the usage constant and the token walk unexported (L1).
3. docs/paseo.md — add the `/report …` row to the command table after `/reviews`, matching the COMMANDS row, so test/docs-paseo.test.ts's "docs/paseo.md names every command the table registers" holds. The operator guide (src/operator/operator-guide.ts `GUIDE_BODY`) needs a line only if it already lists the ACP commands by name; grep it first.

**Files.** src/acp/acp-commands.ts, src/acp/acp-report-command.ts (new), docs/paseo.md, test/acp-report-command.test.ts (new: handler tests over a fake dep, plus seam tests over a fixture repo), test/acp-commands.test.ts (its fake deps gain the member, and the `/help` pin "/help lists the offered commands with their argument shapes" gains the row). Grep test/ for every other full `TeamControlDeps` fake (test/acp-backlog-commands.test.ts builds one today) and give each the member.

**Acceptance.**
- `/report` in an initialized session calls `usageReport` once with days 14, roles null and failures false, and answers its text unchanged. `/report --days 7 --role feature,qa --failures` calls it with 7, `["feature", "qa"]` and true. The same flags in another order call it with the same arguments.
- Refusals call no dep and answer the CLI's wording: `--days 0` gives `parseCountFlag`'s `--days needs a positive integer` sentence and `--days 91` its `--days must be between 1 and 90` sentence, `--days` with no value gives `--days needs a value`, `--role nosuch` gives the unknown-role sentence, and `--days 3 --days 4` gives `--days may only be given once`. `--since 2h`, `--json`, `-f` and `extra` each answer the `report takes …` sentence above.
- Seam, over a fixture repo (temp dir from test/fixtures/repo-fixtures.ts, per L2) holding a few run records: the default dep's text for days 3 equals what `tumwater report --days 3` prints for that repo, minus the trailing newline. The same holds for `--role <one role>` and for `--failures`. Capture the expected text from the CLI command itself through the existing CLI harness the report tests use, never by calling the seam twice.
- `/help` in an initialized session lists the `/report` row with its argument shape, an uninitialized session's offer is still exactly help, init and status, and docs/paseo.md's table names `/report`.
- `tumwater report` output is unchanged: the existing report tests pass untouched, since this entry edits nothing under src/report/ or src/failure/.

**Anchors verified at main a6fc66b09.** `TeamControlDeps`, `defaultTeamControlDeps`, `COMMANDS`, `HANDLERS` and `availableCommandNames` in src/acp/acp-commands.ts. `reviewsHandler` and `validateReviewFilterTokens` in src/acp/acp-review-commands.ts. `withCliWording` and `CommandHandler` in src/acp/acp-command-shared.ts. `cmdReport` and `dayReportShape` in src/report/report.ts. `collectReport` in src/report/report-data.ts. `renderReportMarkdown` in src/report/report-render.ts. `collectFailureReport` in src/failure/failure-data.ts. `renderFailureMarkdown` in src/failure/failure-render.ts. `REPORT_DEFAULT_DAYS` and `REPORT_MAX_DAYS` in src/events/event-window.ts. `parseCountFlag`, `parseRoleListFlag` and `rejectRepeatFlag` in src/cli/cli-args.ts.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (feature role): PLANS.md's `## Planned` holds the dashboard report/Usage
  payload-to-render entry twice — two byte-identical copies (the second sat directly after
  the failures entry this run moved to `## Done`, so the twins are now adjacent). The twin
  arrived with the bc7268454 merge: the plan run rebuilt PLANS.md from main's tip — which
  carried 4ee93574's report entry — from a base predating it, so the commit re-added a
  heading main already held and the merge kept both (the shape the 2026-12-15 plan note
  below records for 09d53a520). No gate reads for duplicate headings inside PLANS.md:
  live-archive-duplicates compares live sections against PLANS-DONE.md, and the archive
  holds neither copy (the entry is unbuilt), so main stays green while the claim queue
  offers the same entry twice — two feature runs could both build
  test/gui-client-report-payload.test.ts. Recorded for the plan/steward/clean roles per
  their lanes (the ci and plan retirement notes are the precedent: delete the live twin,
  the Needs-review note leaves with the copy). The feature role left both copies untouched
  this run — one entry per run — and built only the failures entry.

- 2026-12-15 (ci role): closed — retired the merge-duplicate `## Planned` copy of the report
  --failures keys-only field-list check: feature 7286eb54 built it and archived the done-stamped
  record in PLANS-DONE.md, but the 5bfac2da rebuild of PLANS.md re-inserted the heading, leaving
  a live twin whose finishedKey matched the archive and reddening
  test/live-archive-duplicates.test.ts at main's tip; feature 0e9f56d8 flagged the copy Needs
  review asking for exactly this retirement. Deleted, not moved to `## Done` (readdedHeadings
  would re-paste the heading into the archive); the Needs-review note leaves with the copy, no
  entry's `requires` clause named it, and no src/test/docs file cites the title, so the archived
  done copy is the record plans-citations resolves against.

- 2026-12-15 (plan role): split Review as a run part 2b/5 into parts 2c/5 (the delegated start:
  the drain still starts each review but runs it on the author runner's `reviewRun` arm, the fix
  landing moves to the renamed pipeline slot, the restart review split goes) and part 2d/5 (the
  scheduling pass starts owed review runs — ownership, priority, holds, the cross-poll claim, the
  VERIFY_TIER permit, the admit bypass — and the drain stops starting reviews) per feature's
  too-large flag on the combined cutover; the flag's atomicity constraint (no intermediate state
  double-runs or starves reviews) keeps 2d/5 behind 2c/5, and parts 3/5 and 4/5's `requires`
  clauses now name part 2d/5, the last part of the cutover. The Needs-review note leaves with the
  split, and the flagged 2b/5 heading goes with it — the halves carry the split body under fresh
  letters: seriesPart's token regex is `[0-9]+[a-z]?` (`2b-i` would parse to no ref), and
  duplicatePlanFinding's part-key arm reads a re-minted label (`2b` again, over new text) as a
  same-part duplicate of the entry still in main's file, so the halves took `2c`/`2d`.
- 2026-12-15 (plan role): closed — retired the stale merge-duplicate `## Planned` copy of the stalled-tool kill docs entry: the feature role flagged it as a plan defect (1eddff5e5) — e7ba1c3a6 built every touch its heading lists, PLANS-DONE.md's `## Done` holds the done-stamped record at its top, and the live copy was re-inserted by 09d53a520 from a pre-move base (another instance of the plan role rebuilding PLANS.md from a main snapshot that main had since moved past), reddening test/live-archive-duplicates.test.ts at main's tip. Deleted-only per the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already carries it, so moving the copy would re-paste the heading); the Needs-review note leaves with the copy, no entry's `requires` clause named it, and plans-citations still resolves against the archived done copy.

- 2026-12-15 (plan role): split Review as a run part 2/5 into parts 2a/5 and 2b/5 per
  feature-2's too-large flag (8c1bfecb): the flagged entry bundled the atomic drain-stop /
  run-start cutover with the new review-run mechanism across 16 src files and five
  subsystems. 2a/5 is the mechanism in isolation (the runner pipeline's review arm,
  `reviewing` on RunnerState, the event kind/commit fields, outcome isolation, the role-card
  label) with the drain still starting every review — no behavior change; 2b/5 is the
  cutover (scheduling ownership/priority/holds, the drain stops starting reviews, the slot
  rename, the restart split) and names 2a/5 as its prerequisite, per the flag's constraint
  that the drain-stop and run-start halves land together. The part tokens stay lettered
  (backlog-parts.ts supports a `2a` token and matches series + token), so the series keeps
  its /5 shape against the archived part 1/5 done record; parts 3/5 and 4/5's `requires`
  clauses now name part 2b/5 (3/5 deletes the `postReview` slot the cutover renames; 4/5's
  `reviewing` state only occurs once review runs start). The Needs-review note is removed
  with this split.

- 2026-12-15 (plan role): closed — retired the merge-duplicate `## Planned` copies of the Review
  as a run series: main carried two copies of each of parts 2/5–5/5, and a part 1/5 copy beside
  its archived done record (e57745b7 built the entry and archived it, moving only its claimed
  copy), whose finishedKey matched the archive's non-retired record and reddened
  test/live-archive-duplicates.test.ts. The second copy of each of parts 2/5–5/5 moved to
  PLANS-DONE.md ## Done with a `retired 2026-12-15 by the plan role` stamp and `duplicate of`
  evidence; the part 1/5 twin is deleted, not moved (the archive already carries its done record
  under the same finishedKey, so moving it would re-paste the heading). Part 2/5's `requires
  Review as a run part 1/5 landed` now resolves against the archived done record.

- 2026-12-15 (plan role): closed — retired the orphaned live copy of the Glossary-table sync
  entry: the feature role built it and merged it (4f907f50e), archiving the done record in
  PLANS-DONE.md ## Done, but its parent (ca15f5372) held the entry twice under `## Planned` — a
  concurrent-merge race — and the feature moved only the claimed copy. The surviving twin was
  byte-identical to the archived record minus the Done stamp, and its finishedKey matched the
  archived heading, so test/live-archive-duplicates.test.ts failed at main's tip. Deleted-only per
  the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already
  carries it, so moving the copy would re-paste the heading); no src/test comment cites the title,
  and plans-citations resolves against the archived done copy.

- 2026-12-15 (clean role): retired the merge-duplicate `## Planned` copy of the glossary-table
  sync plan: feature 4f907f50 built it and archived the done-stamped copy in PLANS-DONE.md, while
  an identical unstamped copy stayed live under `## Planned` (the parent ca15f537 held two copies;
  the feature commit deleted one and archived the other, leaving the first), reddening
  test/live-archive-duplicates.test.ts on main. The live copy is deleted, not moved to `## Done`
  (readdedHeadings would re-paste the heading into the archive); it is byte-identical to the
  archive copy apart from the done stamp, carries no defect note, and no src/test/docs/plans/scripts
  file cites the title, so plans-citations still resolves against the archived copy.

- 2026-12-14 (steward role): closed — retired the merge-duplicate `## Planned` copy of the
  design-doc status-clause scan: wholly built on main (5351d0b6c; test/design-doc-headers.test.ts
  exists) and the done-stamped copy is archived in PLANS-DONE.md. The live copy is deleted, not
  moved to `## Done` (readdedHeadings would re-paste the heading into the archive), and no src/test
  comment cites the title, so plans-citations still resolves. Third instance of the plan role
  re-adding an archived entry from a stale base; the feature's Needs-review note asked for exactly
  this retirement.

- 2026-12-14 (steward role): closed — retired the two merge-duplicate `## Planned` copies, the
  diff and quarantine keys-only field-list checks: both were built and archived done in
  PLANS-DONE.md (8e3304bfc, 25f7a116; the checks live at test/cli-diff.test.ts and
  test/cli-quarantine.test.ts on main), and the diff copy carried feature's Needs review
  plan-defect note asking for retirement. The copies are deleted, not moved to `## Done`:
  readdedHeadings (src/backlog/backlog-structure.ts) flags a merge re-adding a heading the
  archive already carries, so moving them would re-paste the duplicates into PLANS-DONE.md.
  The `_None yet.` placeholder is restored as `## Planned`'s only content; no src/test comment
  cites either title, and plans-citations resolves against PLANS-DONE.md's done copies.

- 2026-12-14 (clean role): closed — the plugin-scoped unused-export candidate was consumed: the
  plan role planned it (922109d57), the feature role extended test/exports.test.ts to paseo-plugin
  server/shared (f029d3d13), and the entry is archived in PLANS-DONE.md ## Done. The note is
  retired with this line in its place so no future run re-proposes built work.

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

- 2026-12-15 (bugfix role): BUGS.md's "A landed reviewer fix is queued for its own post-merge
  review under the original change's summary" closed — `settleMergedReviewerFix` now re-queues a
  landed fix under its own claims (the fix commit's subject and body as the entry's summary and
  body, plus a `repairs` field naming the reviewed commit), `commitReviewerFix` takes its
  subject's first reason from a rejection's findings only, and `buildReviewPrompt`'s preamble
  tells the reviewer a repair is judged against its own claims. Part 3/5's settle step ("queue the
  fix's own review, as `settleMergedReviewerFix` does today") must carry the same rule when it
  re-implements the settle outside the deleted landing path — recorded for the plan role per the
  bug's fix sketch, which names this fold.
- 2026-12-16 (feature role): Built the /api/diff payload-to-render entry — new
  test/gui-client-diff-payload.test.ts, test-only, no src or shared file edited. Two corrections
  to the entry's claims, both verified during the build: (1) the overlaps seed needed a third
  overlap under a subdirectory (qa+bugfix appending to docs/guide.md) because the pin's two
  top-level rows serve no directories, so pendingOverlapDirs is empty and the Folder picker is
  omitted — the acceptance criterion "the Folder picker offering the served directories" is only
  exercisable with a nested path; (2) the drift-check claim that no server pin names the roster's
  `state` is wrong: test/gui-endpoints.test.ts's fresh-repo degradation test asserts
  `r.state === "no-base"` on the served team document, so dropping `state` from collectTeamChanges
  reddens that pin too. The `branch` drift (the criterion's other option) ran as written:
  dropping `branch` from the team collector reddened only the new file while gui-endpoints and
  gui-client-pending stayed green (185/185 across the three suites after restoring).
- 2026-12-16 (feature role): Built the stop-schedule payload-to-render entry — new
  test/gui-client-stop-schedule-payload.test.ts, test-only, no src or existing test edited. One
  correction to the entry's rig claim, verified during the build: the plan's "openPopover
  stand-in" cannot be injected — the shared-operator region in the eight-region chain declares
  openPopover as a function declaration, and a function declaration in the rig's scope shadows
  any injected parameter of the same name (verified with node). What was built instead: the real
  openPopover over a document.createElement stand-in answering { querySelector: () => null } and
  a stopwrap slot stand-in whose appendChild record is the openStopMenu → openPopover("stopwrap")
  call's evidence — the menu-opener arm asserts that record. All six drift checks ran as written
  (client- and server-side renames of inSeconds and cancel, the path string, sendRequestResult's
  message — each confirmed red on the new file and restored byte-identical); for the message
  rename the cancel arm stays green by design — handleStopSchedule's cancel branch sends its own
  sendJson, not sendRequestResult — and with the served-document pin updated to the drifted
  shape the answer-back flash assertion is what reddens.
- 2026-12-19 (clean role): the fakes catalog's pin covers 3 of its 12 modules —
  test/fakes-catalog.test.ts exercises only transient, time and log; process.ts has never been
  pinned there (it rides test/fixtures/doctor-fixtures.ts into the doctor tests), and the model
  shims, gh, command runner, fake-res and session-record are exercised through their consumer
  tests. The confirm-families guidance fragment (landed 05a6ba364) and the catalog test's header
  both claimed the pin covered every module; the clean role reworded both to name what the pin
  covers. For coverage: extending the catalog pin to the remaining nine modules — one contract
  test each, per the fragment's grow-the-family rule — is the open gap; the 2026-10-04 landing
  (8bce70cb1) shipped process.ts unpinned from the start.
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
