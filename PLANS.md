# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/how-it-works.md's "Configuration" section's machine-checkable claims — the `config_changed` event, the `config get`/`set`/`unset`/`edit` verbs with `$VISUAL`/`$EDITOR` and `--file <path>`, the `tumwater.example.json` seeding, the standing `config-problem` alert and the `configProblem` status field, the dashboard `custom` tag, the lock/validate/atomic-write path every config write shares, and the backend binary resolution order (`TUMWATER_<ID>_BIN`, then `backends.<id>.bin` with pi's legacy `agentBin`, then the default) — to the code that emits them, in a new test/docs-how-it-works-configuration.test.ts, measure the "~2 s" apply figure against the real runtime config-reload path and correct the sentence to what the measurement finds, and correct any other claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the one unmerged plan branch takes docs/how-it-works.md's Setup and A run sections plus a new test/docs-how-it-works-setup-run.test.ts, so this entry shares only the doc file and edits a different section, and no done entry pins this section — the done config pins (test/config-doc.test.ts, test/docs-config-prose.test.ts, test/docs-config-table-claims.test.ts) all read docs/config.md, never this doc's Configuration section, and the test-dir grep for `config_changed`, `config-problem` and `configProblem` finds no doc-pin test file; anchors verified at 7786e6304 — `config_changed` is emitted by src/events/event-format-config.ts's `config_changed` case and named in event-labels.ts, the CLI verbs and their usage wording are the `CONFIG_USAGE` string and `editInEditor`/`--file` handling in src/cli/cli-config-commands.ts (`setConfigKey`/`unsetConfigKey` from src/config/config-write.js), the seeding names come from `EXAMPLE_CONFIG_BASENAME = "tumwater.example.json"` and `exampleConfigPath` (src/paths.ts) with the seeding concern in src/config/config-example.ts, the `config-problem` alert key is built in src/ui/team-alert-standings.ts and the `configProblem` status field is declared in src/status/status-types.ts and emitted in src/ui/status-payload.ts from src/status/status-data.ts, the dashboard `custom` tag is the `class='tag'` span in src/ui/gui/gui-client-roles.ts, every config write shares the validated atomic write in src/config/config-write-core.ts (`set`, `unset`, and whole-file `edit` via src/config/config-write-whole.ts), and the resolution order is src/agent/backend-bin.ts's `binEnv`/`configKey`/default-binary chain; the section's "~2 s" apply figure is documented only in prose comments (src/config/config-write-core.ts's "readers poll tumwater.json every ~2 s") with no exported constant found by this run's grep — the implementer measures the actual reload path and either pins the figure or corrects the sentence)

**Goal.** Make docs/how-it-works.md's "Configuration" section's quoted names and behavior promises
machine-checked, the way the Scheduling, Spend, Prompts, Interruptions, merge-pipeline and
Setup/A-run section pins did, so a rename or a dropped alert breaks a test instead of drifting the doc.

**Approach.** Add test/docs-how-it-works-configuration.test.ts following
test/docs-how-it-works-spend.test.ts's pattern: read docs/how-it-works.md, slice the section between
its `## Configuration` heading and the next `##`, and use test/helpers/doc-claims.ts's
`collapsedDocText`/`quotedClaim` to extract each quoted claim, then assert it against the exporting
code — `config_changed` as an emitted event type, the `config get`/`set`/`unset`/`edit` verb names
against `CONFIG_USAGE` in src/cli/cli-config-commands.ts, `tumwater.example.json` against
`EXAMPLE_CONFIG_BASENAME` (src/paths.ts), `config-problem` against the alert key built in
src/ui/team-alert-standings.ts, `configProblem` against src/status/status-types.ts, the `custom` tag
string against src/ui/gui/gui-client-roles.ts, and the binary-resolution order against the
`binEnv`/`configKey`/default chain in src/agent/backend-bin.ts. Separately, measure the "~2 s" apply
claim: find the actual runtime path that picks up a tumwater.json edit (no exported constant matched
this run's grep — the figure lives only in config-write-core.ts's comments), then pin the figure
against whatever mechanism implements it or correct the sentence to describe the shipped behavior.
Correct any other claim the measurement finds drifted, in the doc's body text only.

**Files touched.** A new test/docs-how-it-works-configuration.test.ts; docs/how-it-works.md's
Configuration section only where a claim measures as drifted; at most an `export` keyword on a
private constant the test needs. No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test` passes with the new test file: each quoted claim in the Configuration section matches
  the code that emits it, and a renamed event, alert key, status field, CLI verb, or example-file
  name makes this test fail.
- The backend binary resolution sentence matches src/agent/backend-bin.ts's actual order, and the
  `config-problem`/`configProblem` pair matches the alert key and status field the code builds.
- The "~2 s" figure is either pinned against the mechanism the measurement finds or the sentence
  describes the shipped reload behavior; the doc no longer promises a figure the code cannot honor.
- docs/how-it-works.md outside the Configuration section is byte-identical to before the change.

### Pin docs/how-it-works.md's "More controls" section's standing-alert-band claims — the eight standing doctor-twin alert keys it lists (`no-check`, `no-brief`, `brief-truncated`, `role-notes-truncated`, `role-lessons-over-cap`, `salvage-patches`, `instance-pool`, `config-problem`), the `teamAlerts`-in-`src/ui/team-alerts.ts` entry-point claim, and the "`tumwater status` renders the same set" claim — to the code that emits them, in a new test/docs-how-it-works-more-controls.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the one waiting `## Planned` entry takes docs/how-it-works.md's Configuration section plus a new test/docs-how-it-works-configuration.test.ts and the just-landed Setup/A-run pin took the Setup and A run sections plus a new test/docs-how-it-works-setup-run.test.ts, so this entry shares only the doc file and edits the More controls section, and no done entry pins this section's alert list — the landed test/docs-how-it-works-gh-spawn.test.ts slices the same section but pins only the two `gh` claims (the single spawn site src/github/gh.ts and the runner-holding surfaces), the landed Prompts-section pin covers `role-notes-truncated`/`role-lessons-over-cap` against the Prompts section's own sentence and the landed Interruptions-section pin covers `salvage-patches` against the Interruptions section's, the test-dir grep at main's tip for the eight-key list against the More controls slice finds no pin, test/docs-commands.test.ts checks backticked doctor row names against DOCTOR_CHECK_NAMES but never the alert keys, and the PLANS-DONE grep for a More-controls alert-key pin finds only the gh-spawn entry and a done mirror-family doc edit; anchors verified at 3ad7b0589 — the sentence "the standing doctor twins `no-check`, `no-brief`, `brief-truncated`, `role-notes-truncated`, `role-lessons-over-cap`, `salvage-patches`, `instance-pool` and `config-problem` (`teamAlerts` in `src/ui/team-alerts.ts` and its per-domain builders; `tumwater status` renders the same set)" sits in the More controls slice (docs/how-it-works.md, byte-identical between 3679fb8b8 and 3ad7b0589), `buildStandingAlerts` is exported from src/ui/team-alert-standings.ts and its emission-order comment names the same eight keys in the same order (the keys include `no-check` via `pushDoctorTwinAlert`, `instance-pool` and `config-problem` as its own arms), `teamAlerts` is exported at src/ui/team-alerts.ts and its own doc comment lists "the eight standing doctor twins" with the same eight names, src/ui/status-payload.ts imports `teamAlerts` from ./team-alerts.js, and test/docs-how-it-works-interruptions.test.ts already calls `buildStandingAlerts` with an object-literal fixture — `StandingAlertsInput` is module-private — the pattern this entry's fixture follows)

**Goal.** Make docs/how-it-works.md's "More controls" alert-band sentence machine-checked — the
list of standing alert keys the dashboard band carries, and the two code locations it names — so a
renamed, added, or dropped standing alert key breaks a test instead of drifting the doc.

**Approach.** Add test/docs-how-it-works-more-controls.test.ts following the
section-slice pattern test/docs-how-it-works-gh-spawn.test.ts and
test/docs-how-it-works-interruptions.test.ts use: read
docs/how-it-works.md, slice the section between its `## More controls` heading and the next `##`,
and extract the backticked alert-key list that follows "the standing doctor twins". Compare it
both ways against the keys `buildStandingAlerts` (src/ui/team-alert-standings.ts) emits given a
fixture that drives every standing arm to fire — pass an object literal as the interruptions test
does, since `StandingAlertsInput` is module-private — so each doc-named key is emitted and no
emitted key is missing from the doc's list. Pin the two location claims at source level: that
src/ui/team-alerts.ts exports `teamAlerts` and routes the standing alerts through
`buildStandingAlerts`, and that src/ui/status-payload.ts imports `teamAlerts` from ./team-alerts.js
(the "`tumwater status` renders the same set" path). Correct any claim the measurement finds
drifted, in the doc's body text only. Do not re-pin the doctor row names test/docs-commands.test.ts
already checks against DOCTOR_CHECK_NAMES, or the per-key pins the Prompts and Interruptions
section slices hold.

**Files touched.** A new test/docs-how-it-works-more-controls.test.ts; docs/how-it-works.md's
More controls section only where a claim measures as drifted; at most an `export` keyword on a
private symbol the test needs. No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test` passes with the new test file: the eight keys the More controls section lists are
  exactly the standing keys `buildStandingAlerts` emits for a fired-every-arm fixture, and a
  renamed, added, or removed standing alert key makes this test fail, naming the doc list.
- The `teamAlerts` location sentence and the "`tumwater status` renders the same set" claim match
  src/ui/team-alerts.ts and src/ui/status-payload.ts as they stand, or the sentence is corrected
  to what the measurement finds.
- The gh-spawn sentence and every other sentence in the section are byte-identical to before the
  change, and docs/how-it-works.md outside the More controls section is byte-identical.
- docs/invariants.md is untouched — the entry adds a pin test only — and no src logic changes.

### Pin docs/cli.md's "Start the team" fenced block's `tumwater init --json` claims — the fourteen-field acknowledgement list (command, status `initialized`/`already_initialized`, dryRun, template, adopted, readmeExists, wasRepo, repoInitialized, branch, created, leftAlone, committedFiles, committed, bootstrap), the `--list-templates --json` templates-array shape, the seeded `"bootstrap": {"untilPlansDone": 5}` figure, and the four template ids (`blank`, `python-cli`, `node-cli`, `static-site`) — to the code that emits them, in a new test/docs-cli-start.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries both read docs/how-it-works.md and add new test/docs-how-it-works-*.test.ts files, and no done entry pins this block — the done init `--json` feature entry touched the docs/cli.md line but no docs-parity test reads the ack-field claim, the done docs-cli-scripting pin slices only the "Scripting the writes" section, and the done docs-project-templates pin reads the template ids against docs/feature-project-templates.md, never this doc surface, so the id claim is re-pinned here per-surface; anchors verified at 0181cd399 — the block's ack list matches exactly the fourteen keys the private `initJson` function in src/cli/cli-init.ts returns, `--list-templates --json` is cli-init.ts's `sayJson({ command: "init", status: "templates", templates: templateCatalog() })` line, the four ids are the `id` fields of the template records behind `templateCatalog()` in src/init/init-templates.ts, the seeded bootstrap figure is the private `BOOTSTRAP_PLANS = 5` const in src/init/init.ts consumed at its `seed.bootstrap = { untilPlansDone: BOOTSTRAP_PLANS }` line, and test/cli.test.ts's `InitJson` interface mirrors the same fourteen fields but pins the payload's behavior and never reads the doc)

**Goal.** Make docs/cli.md's "Start the team" block's `tumwater init --json` claims machine-checked,
the way the "Scripting the writes" ack-field pin did, so a renamed or added ack field, a new
bundled template, or a changed seeded bootstrap figure breaks a test instead of drifting the doc.

**Approach.** Add test/docs-cli-start.test.ts following the ack-field pin pattern
test/docs-cli-scripting.test.ts uses: read docs/cli.md, slice the block between its
`## Start the team` heading and the next `##`, and extract the backtick-quoted field list that
follows "one acknowledgement object (". Compare it both ways against the keys of the object
`initJson` (src/cli/cli-init.ts) returns for a stub result fixture — export that function for
the test. In the same block, compare the parenthetical template-id list against
`templateCatalog()`'s ids (src/init/init-templates.ts) in both directions, and pin the seeded
`"bootstrap": {"untilPlansDone": 5}` figure against the exported `BOOTSTRAP_PLANS` const
(src/init/init.ts). Assert the `--list-templates --json` claim at source level: cli-init.ts's
`--json` branch prints `{ command: "init", status: "templates", templates: templateCatalog() }`,
a templates array. Correct any claim the measurement finds drifted, in the doc's body text only.
Do not re-pin the command names, long flags, or numeric caps test/cli-doc.test.ts already checks,
the ack fields test/docs-cli-scripting.test.ts pins in the other section, or the behavior payloads
test/cli.test.ts and test/init.test.ts already assert.

**Files touched.** A new test/docs-cli-start.test.ts; docs/cli.md's Start-the-team block only where
a claim measures as drifted; at most two `export` keywords (`initJson` in src/cli/cli-init.ts,
`BOOTSTRAP_PLANS` in src/init/init.ts). No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test` passes with the new test file: the fourteen fields the block's ack list names are
  exactly the keys `initJson` returns for the fixture, and a renamed, added, or removed ack field
  makes this test fail, naming the doc list.
- The block's four template ids are exactly `templateCatalog()`'s ids, and adding or removing a
  bundled template makes this test fail; the `"untilPlansDone": 5` figure equals the exported
  `BOOTSTRAP_PLANS`, and changing that constant makes this test fail.
- The `--list-templates --json` sentence matches cli-init.ts's templates-array emission, or the
  sentence is corrected to what the measurement finds.
- docs/cli.md outside the Start-the-team block is byte-identical, and docs/invariants.md is
  untouched — the entry adds a pin test only.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-08 (steward role): closed — the 2026-12-07 drift thread resolved on 2026-12-07: the
  answered pruning question's work was already on main as 84fe8e7c1 (`pruneSettledPostReviews`
  in src/review/post-merge-review.ts; docs/invariants.md INV-BT11 pins the rule), so no plan
  was ever needed. The drift and resolution notes are retired with this line in their place;
  the stale `_None yet._` placeholder under `## Planned` (left over from the seeded template,
  stale since the first plan landed) is removed in the same change.

## Done
