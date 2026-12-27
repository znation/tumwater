# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Paseo model picker, part 2a/3: `tumwater paseo set-model` writes the team's default model to `tumwater.json` (reported by the user 2026-12-26)

**Split 2026-12-27 by the plan role** from the parked part 2/3, which the feature role found too large for one run. Part 2a/3 is the CLI writer. Part 2b/3 lists Paseo's models in the picker. Part 2/3 saves a pick through this writer. 2a and 2b share no file and can merge in either order.

**Goal.** The plugin needs one contract command that sets the team's default tier, so it never edits `tumwater.json` itself (plans/paseo-plugin.md P1).

**Decisions (from the user, 2026-12-26).** A pick sets `model.default`. `small`, `strong` and per-role overrides keep their values (part 3/3 edits those).

**Approach.**
1. Add a `set-model` branch to `cmdPaseo` (src/cli/cli-paseo.ts): `tumwater paseo set-model --contract 1 --cwd <dir> --backend <id> --model <id> [--thinking <level>]`. Parse it with the shared paseo flag preamble, as the other subcommands do. It prints one JSON value, as every `tumwater paseo` subcommand does: success, or the refusal's message.
2. The write goes through `writeConfigMutation` (src/config/config-write-core.ts), so it is under the config lock and `validateConfig` decides. It sets `model.default` to `{ backend, model, thinking? }`. If `model` is a string, it becomes a map first, the same way `config set model.<tier>` does it. Leaving out `--thinking` removes any `thinking` the old default entry had.
3. A refusal writes nothing and reports the validator's message. Examples: an unknown backend, a thinking level outside `THINKING_LEVELS` (src/config/config-schema.ts), or a legacy top-level `provider`.
4. Add the subcommand to the `tumwater paseo` help in src/cli/cli-help-text.ts, to its docs/cli.md row, and to the contract list in plans/paseo-plugin.md.

**Acceptance.**
- After a write, `configForRole` for a default-tier role gives the picked backend, model and thinking. This holds for each of `pi`, `claude`, `codex` and `opencode`, starting from a string `model`, from a map, and from no `model` at all. A `small` or `strong` entry that was there before is left as it was.
- An unknown backend, a bad thinking level, a missing `--model`, and a config the validator rejects each print the refusal and leave `tumwater.json` byte-identical.
- A wrong `--contract` is refused, as for the other subcommands.
- Tests run offline in the root suite, with temp dirs from test/fixtures/repo-fixtures.ts.

### Paseo model picker, part 2b/3: the picker of a Tumwater agent lists the models Paseo knows for tumwater's backends (reported by the user 2026-12-26)

**Split 2026-12-27 by the plan role** from the parked part 2/3. This part only shows the list. Picks are still not saved: `session/set_config_option` for `model` answers the current options and writes nothing (`handleSessionSetConfigOption` in src/acp/acp-server-handlers.ts, part 1/3's rule), so a pick snaps back until part 2/3 merges. No file is shared with part 2a/3.

**Goal.** Paseo's own backend and model lists supply the picker's choices. tumwater builds no list of its own (user decision, 2026-12-26).

**Approach.**
1. Put the pure logic in a new module, paseo-plugin/shared/model-picker.ts, with no SDK or zod imports, like shared/card-map.ts:
   - The backend mapping: Paseo's `pi`, `claude`, `codex` and `opencode` map to the tumwater backend of the same name. `omp` (tumwater has no backend for it) and custom Paseo providers (tumwater would not use their environment or login) are left out.
   - The labels, such as `Claude · Opus 5.6`.
   - The values, in part 1/3's `<backend>:<model>` form (`modelValue`, src/acp/acp-model-option.ts).
   - Each model's thinking levels, limited to tumwater's levels. The plugin cannot import src/, so the module keeps its own copy, and a root test checks that the copy equals `THINKING_LEVELS`.
   - The merge: the list as fetched, plus the current option's value when Paseo does not know that model.
2. Fetch the lists in a server module, paseo-plugin/server/model-lists.ts. Use `paseo.providers.listModels(<id>)` through the handle index.server.ts saves (`paseoHandle`). ACP transformers are not given that handle, but they run in the same process. Before the first hook or handler call there is no handle, so run `paseo provider models <id> --json` instead. If a provider is disabled or fails to list, it adds nothing, and the picker still shows the rest.
3. Add a transformer beside `createCardTransformer` and add it to `transformers` in `buildTumwaterProvider` (paseo-plugin/server/provider.ts). Its `discover` and `config` hooks replace the one-entry `model` option with the full list. Leave `configure` alone.
4. **Do not** set `acpOptions.perModelThinkingOptions`: Paseo would select every model in turn while it discovers the list.

**Acceptance.**
- Root-suite tests on the shared module:
  - The four providers map to their backends, and `omp` and a custom provider add nothing.
  - A failed or empty provider list leaves the others in place.
  - A current model Paseo does not list stays in the result.
  - Values match part 1/3's form.
  - Thinking levels outside tumwater's set are dropped.
  - The plugin's copy of the levels equals `THINKING_LEVELS`.
- `npm run paseo-plugin:check` passes against the pinned SDK, whose transformer has `discover` and `config`. The SDK installs over the network into paseo-plugin/ only. If the run cannot install it, say so in VERIFIED rather than claiming the check.

### Paseo model picker, part 2/3: a pick in Paseo's model picker is saved to `tumwater.json`, and a re-sent model is ignored (requires parts 2a/3 and 2b/3 landed) (reported by the user 2026-12-26)

**Split 2026-12-27 by the plan role** from the parked part 2/3. It wires part 2b/3's transformer to part 2a/3's writer.

**Goal.** With the plugin installed, picking a model in a Tumwater agent's picker sets the team's default tier. The running team applies it through the normal live reload.

**The trap to design for.** Paseo re-sends the agent's saved model on every open and resume. It also fills a new agent's form with the last model used for the provider, even in another project. Saving those would silently undo a change made in the CLI or the dashboard. Paseo applies saved values before it emits `session.opened`, then calls a transformer's `config` hook for the first time (read at v0.22.4). So a `configure` call for a session whose `config` hook has not run yet is a re-send: answer it as handled and write nothing. The BUGS.md mode bug ("Opening a Tumwater agent in Paseo applies the mode Paseo remembered…") needs the same early-or-real rule for the mode. Whichever of the two merges first puts the rule under paseo-plugin/shared/, taking any option id and keeping a record per session. The other one reuses it. Part 1/3's rule that the ACP request itself never writes stays, so a client without the plugin cannot trigger a write.

**Approach.**
1. Add a `configure` hook to part 2b/3's transformer. For the `model` target after the session's first `config` call, run `tumwater paseo set-model` with the picked value's backend and model (through `runTumwaterPaseo`, paseo-plugin/server/tumwater-cli.ts), then `context.apply(change)`. tumwater then answers the option list at the new value, and Paseo's copy follows.
2. For the `thinking` target, tumwater advertises a `thought_level` select option beside `model` in `modelConfigOptions` (src/acp/acp-model-option.ts). Its value is the default tier's thinking, and its choices are the levels part 2b/3 keeps for the current model. Setting it over ACP answers the current options and writes nothing, as `model` does. Through the plugin, it runs `set-model` with the current backend and model and the new level.
3. If `set-model` refuses, the plugin shows its message in Paseo, and the picker stays on the current model.

**Acceptance.**
- A `model` or `thinking` re-send before the session's first `config` call leaves `tumwater.json` byte-identical. The same pick after that call is saved. One session's `config` call does not let another session's early re-send through.
- A refused write shows its message, and the picker stays on the current value.
- `session/new` lists `thought_level` with the default tier's thinking. Setting either option over plain ACP writes nothing.
- docs/paseo.md "The model name" and paseo-plugin/OVERVIEW.md describe the picker, say that it changes the whole team, and list the backends covered.
- Live check, a hand step for the operator: pick a model in Paseo and see `tumwater.json` change. Then change the model with the CLI, reopen the agent, and see that the CLI's value is kept.

### Paseo model picker, part 3/3: set each tier's and each role's backend, model and thinking from the plugin's Team panel (requires part 2/3 landed) (reported by the user 2026-12-26)

**Goal.** The Team panel gets a Models section that shows and edits what the native picker cannot: the `small`, `default` and `strong` tiers and the per-role overrides, with separate Backend, Model and Thinking choices.

**Approach.**
1. The panel uses part 2b/3's lists and backend mapping, so both places offer the same choices.
2. `tumwater paseo set-model` gains `--tier <small|default|strong>` (default `default`), `--role <id>`, and `--clear`, which removes that tier's or role's override. Role writes go through `setRoleModelFields`, the dashboard role drawer's own writer; tier writes share part 2a/3's.
3. The panel needs the current values. Serve them from the CLI under the contract (either in the `tumwater paseo status` row or by a read subcommand; choose the one that keeps the polled status small), with each value marked as set here or inherited and from where. The plugin decides none of this (plans/paseo-plugin.md P1).
4. A plugin RPC carries the edit; the panel refetches after it and shows a refusal's message.
5. Changing Backend clears Model until one is chosen, so a backend is never saved with another backend's model id.

**Acceptance.**
- Setting and clearing a tier and a role each round-trip through `configForRole`; clearing the last override leaves no empty object in `tumwater.json`.
- An inherited value reads as inherited. Editing `default` changes what an inheriting tier shows and leaves an explicit one alone.
- A model that Paseo does not list still shows as the current value.
- An unknown role, tier or thinking level is refused with the CLI's own message and writes nothing.
- The section works on a phone-width layout and in a dark theme. docs/paseo.md and paseo-plugin/OVERVIEW.md describe it.

### Give ACP `/report` the trailing window the CLI's `tumwater report --since <duration> [--until <duration>]` already carries — `/report --since 6h` answers the windowed totals report and `/report --failures --since 2d --until 1d` the windowed failure digest, where `/report` today refuses `--since` with "stay on the CLI's tumwater report" (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the Paseo model picker series, which touches src/paseo, paseo-plugin/ and tumwater.json writes, and of the pending `/doctor` plan, which adds a new `doctor` COMMANDS row and handler module: this entry edits only src/acp/acp-report-command.ts, one new `TeamControlDeps` member beside `usageReport`, the `/report` rows in COMMANDS and docs/paseo.md, and the test fakes; re-read `COMMANDS` and the fakes at implementation time because main moves)

**Goal.** The CLI's `tumwater report --since <d>` totals a trailing window (at most 7 days, `REPORT_SINCE_MAX_MS` in src/events/event-window.ts) instead of whole local days, and `--until <d>` bounds the window's end; with `--failures` it prints the windowed failure digest. The dashboard has the same window (`/api/report?sinceMs=&untilMs=`). ACP `/report` (src/acp/acp-report-command.ts `reportHandler`, merged 2026-12-27) takes only `--days`, `--role` and `--failures`, and its `REPORT_USAGE` sentence sends `--since`/`--until` to a terminal. After this change `/report` answers the same Markdown the CLI prints for `--since`/`--until`, combined with `--role` and `--failures`. `--json` and `-f/--follow` stay CLI-only.

**Approach.**
1. src/acp/acp-commands.ts — add a required `TeamControlDeps` member `usageReportSince: (root: string, sinceMs: number, untilMs: number | null, roles: readonly string[] | null, failures: boolean) => string`, documented beside `usageReport`. Wire it in `defaultTeamControlDeps` to the same calls `sinceReportShape` in src/report/report.ts makes: `renderFailureMarkdown(collectFailureReportSince(root, sinceMs, roles ?? undefined, untilMs ?? undefined))` when `failures` is set, else `renderSinceReportMarkdown(collectReportSince(root, sinceMs, roles ?? undefined, untilMs ?? undefined))`. Change the `report` COMMANDS row's `inputHint` to `[--days <n> | --since <duration> [--until <duration>]] [--role <id>[,<id>...]] [--failures]` and extend its description with "or a trailing window with --since/--until".
2. src/acp/acp-report-command.ts — in `reportHandler`'s word loop, accept `--since` and `--until` once each (`rejectRepeatFlag`, the same as the existing flags), each skipping its value word. After the loop, call `parseSinceUntilFlags(rest, "report", REPORT_SINCE_MAX_MS)` (src/cli/cli-args.ts). This gives the CLI's own wording for a missing or malformed duration, an over-cap value, `--until requires --since`, and an `--until` not shorter than `--since`. When `sinceMs` is non-null: if `--days` was seen, refuse with `failRivalShapes("report --since", "--days", "--days counts whole local days; --since totals a trailing window")`, the exact call `sinceReportShape` makes. Otherwise return `deps.usageReportSince(...)`. Do all of this inside the existing `withCliWording` wrapper so `fail` becomes the thrown answer, as the current refusals already do. Narrow `REPORT_USAGE` to "report takes --days <n>, --since <duration>, --until <duration>, --role <id>[,<id>...] and --failures — --json and -f/--follow stay on the CLI's tumwater report". Update the module and handler doc comments to match.
3. docs/paseo.md — update the `/report …` table row to match the new COMMANDS `inputHint` and description, so test/docs-paseo.test.ts's table pin holds.
4. Tests — add `usageReportSince` to every `TeamControlDeps` fake that spells out members: test/acp-commands.test.ts, test/acp-backlog-commands.test.ts, test/acp-report-command.test.ts, and any other file `node scripts/tsc.mjs` names. Add cases to test/acp-report-command.test.ts.

**Files.** src/acp/acp-report-command.ts, src/acp/acp-commands.ts, docs/paseo.md, test/acp-report-command.test.ts, plus the test fakes the compiler names.

**Acceptance.**
- `/report --since 6h` calls `usageReportSince` once with 6 h in ms, untilMs null, roles null and failures false, answers its text unchanged, and does not call `usageReport`. `/report --failures --role feature,qa --since 2d --until 1d` calls it with 2 d in ms, 1 d in ms, `["feature", "qa"]` and true. The same flags in another order give the same call.
- `/report --days 3` and plain `/report` still call `usageReport` exactly as before, never `usageReportSince`.
- Each of these refuses with the CLI's own wording for the same arguments, and calls no dep. The test matches it with a regex, the way the existing "/report refusals call no dep and answer the CLI's own wording" test does; that test's `/report --since 2h` usage-sentence case is removed, because the window is now accepted: `/report --since 8d` (over the cap), `/report --since abc`, `/report --since` (no value), `/report --until 1h` (no --since), `/report --since 1h --until 2h`, `/report --since 1h --days 3`, and `/report --since 1h --since 2h` (repeat). `/report --json` still refuses with the usage sentence, which no longer says `--since` stays on the CLI.
- Against a real repo with a fixture events log, `/report --since 6h`, `/report --since 6h --role feature` and `/report --since 6h --failures` each equal `tumwater report` with the same flags, minus the trailing newline. Both sides are rendered from "now" at slightly different moments, so the test normalizes ISO timestamps in the trailing-window line (for example by replacing `\d{4}-\d{2}-\d{2}T[\d:.]+Z` with a placeholder) before comparing, and states why in a comment.
- `/help` shows the new `/report` input hint, and docs/paseo.md's row matches it.

### Give ACP a `/doctor` command — the health report the CLI's `tumwater doctor [<check>...] [--problems]` already prints — `/doctor provider contention` or `/doctor --problems` answers the same check rows, routing table and verdict, where Paseo today answers `/doctor` with a closest-command suggestion and docs/paseo.md sends an operator to a terminal to run `tumwater doctor` (planned 2026-12-27 by the plan role; standalone — no sibling series; independent of the waiting `/report` entry, the director-pin merge-drain entry and the Paseo model picker series: this entry adds a `doctor` COMMANDS row, `HANDLERS` arm and `TeamControlDeps` member placed after the last of the existing rows, plus a new src/acp/acp-doctor-command.ts, and edits none of the rows, arms or handlers those entries touch — if `/report` merges first, place the new row, arm and member after its ones; re-read `COMMANDS`, `HANDLERS` and the test fakes at implementation time because main moves)

**Goal.** `tumwater doctor` is how an operator checks a stuck or misbehaving team: the install, the config, provider contention, repeated failures, backend auth and the backlog's shape. The CLI and the dashboard's Health card (`GET /api/doctor`, src/gui/gui-admin-endpoints.ts) both show it. ACP has no `/doctor`, so `runAcpCommand` answers its closest-command suggestion. After this change, `/doctor` answers the same text the CLI prints for the same check names and `--problems`. The repair flags (`--kill-orphans`, `--commit-backlog`, `--resync-install`, `--drop-broken-pins`, `--retire-leftovers`), `--list-checks`, `--grep`, `--json` and `-f/--follow` stay CLI-only. ACP's command is read-only, the same way `/reviews` leaves `--json` and `-f/--follow` to the CLI.

**Approach.**
1. src/acp/acp-commands.ts — add a required `TeamControlDeps` member `doctorReport: (root: string, only: readonly DoctorCheckName[] | undefined, problems: boolean) => Promise<string>`. Document it the way `listPostReviews` is documented. Wire it in `defaultTeamControlDeps` to `runDoctor(root, undefined, undefined, only)` (src/doctor/doctor.ts). Render the report through `renderDoctorProblems` when `problems` is set, else through `renderDoctor` (src/doctor/doctor-render.ts). These are the calls `runDoctorOnce` in src/cli/cli-doctor-command.ts makes. Import the doctor modules dynamically inside the member, the way `runDoctorOnce` does, so opening a session does not load every check module. Add a COMMANDS row: `{ name: "doctor", inputHint: "[<check>...] [--problems]", description: "the health report — every check, or only the named ones, with the routing table and verdict, or only the warn and fail rows with --problems" }`. Add a `doctor: doctorHandler` arm to `HANDLERS`. `availableCommandNames` needs no change: an uninitialized session still offers only help, init and status.
2. src/acp/acp-doctor-command.ts (new) — export `doctorHandler: CommandHandler`. ACP splits a command's first line on whitespace (`runAcpCommand`), but several check names hold a space (`node binary`, `main's check`, `provider contention`). So the handler matches names against the words greedily. Drop `--problems`, which may appear anywhere. Then, at each word, take the longest `DOCTOR_CHECK_NAMES` entry (src/doctor/doctor-check-names.ts) whose space-split words equal the next words case-insensitively: `node binary` resolves to `node binary`, and a bare `node` resolves to `node`. Deduplicate the names in the order given, the way `parseDoctorChecks` does in the CLI. A word that starts no name refuses with `unknown check "<word>"<typoSuffix(word, DOCTOR_CHECK_NAMES)> — /doctor with no check names lists every check by name`, using `typoSuffix` from src/text/suggest.ts. Any other word starting with `-` refuses with `doctor takes check names and --problems — the repair flags, --list-checks, --grep, --json and -f/--follow stay on the CLI's tumwater doctor`. A repeated `--problems` refuses with `--problems may only be given once`. The handler then answers `deps.doctorReport(ctx.root, names.length === 0 ? undefined : names, problems)` unchanged. A fail row is part of the reply, not a thrown error: the CLI's exit code has no ACP counterpart. Keep the matcher and the sentences unexported (L1).
3. docs/paseo.md — add the `/doctor …` row to the command table after the last command row, matching the COMMANDS row, so test/docs-paseo.test.ts's "docs/paseo.md names every command the table registers" holds. Its "`tumwater doctor` in the checkout checks the install itself" sentence gains that `/doctor` answers the same report from the session. Grep the operator guide (src/operator/operator-guide.ts `GUIDE_BODY`) for its ACP command list, and add `/doctor` only if one exists.

**Files.** src/acp/acp-commands.ts, src/acp/acp-doctor-command.ts (new), docs/paseo.md, test/acp-doctor-command.test.ts (new: handler tests over a fake dep, plus one seam test over a fixture repo), test/acp-commands.test.ts (its fake deps gain the member, and the `/help` pin "/help lists the offered commands with their argument shapes" gains the row). Grep test/ for every other full `TeamControlDeps` fake (test/acp-backlog-commands.test.ts builds one today) and give each the member.

**Acceptance.**
- `/doctor` in an initialized session calls `doctorReport` once with only undefined and problems false, and answers its text unchanged. `/doctor --problems` calls it with undefined and true.
- `/doctor provider contention init` calls it with `["provider contention", "init"]`. `/doctor NODE binary node` calls it with `["node binary", "node"]`. `/doctor init --problems init` calls it with `["init"]` and true.
- Refusals call no dep. `/doctor contention` answers the `unknown check "contention"` sentence. `/doctor provder contention` answers the sentence for `provder` with its closest-check hint. `--kill-orphans`, `--json`, `-f`, `--list-checks` and `--grep x` each answer the `doctor takes …` sentence. `--problems --problems` answers the repeat sentence.
- Seam, over a fixture repo (temp dir from test/fixtures/repo-fixtures.ts, per L2): the default dep's text for only `["init", "brief"]`, problems false, equals what `tumwater doctor init brief` prints for that repo, minus the trailing newline. The same holds for problems true and `tumwater doctor init brief --problems`. Capture the expected text from the CLI command itself through the existing CLI harness the doctor tests use, never by calling the seam twice. Name only checks that read the repo, never the host's process table, disk or backends.
- `/help` in an initialized session lists the `/doctor` row with its argument shape. An uninitialized session's offer is still exactly help, init and status. docs/paseo.md's table names `/doctor`.
- `tumwater doctor` output is unchanged: the existing doctor tests pass untouched, since this entry edits nothing under src/doctor/ or src/cli/.

**Anchors verified at main 65740705f.** `TeamControlDeps`, `defaultTeamControlDeps`, `COMMANDS`, `HANDLERS`, `availableCommandNames` and `runAcpCommand` (the whitespace split) in src/acp/acp-commands.ts. `reviewsHandler` in src/acp/acp-review-commands.ts. `CommandHandler` and `withCliWording` in src/acp/acp-command-shared.ts. `cmdDoctor`, `parseDoctorChecks` and `runDoctorOnce` in src/cli/cli-doctor-command.ts. `runDoctor` in src/doctor/doctor.ts. `renderDoctor` and `renderDoctorProblems` in src/doctor/doctor-render.ts. `DOCTOR_CHECK_NAMES` and `DoctorCheckName` in src/doctor/doctor-check-names.ts. `typoSuffix` in src/text/suggest.ts.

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
