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

### Pin docs/backends.md's "Codex (`backend: "codex"`)" section's machine-checkable claims — the `backends.codex.bin`/`args`/`configDir` rules with the `TUMWATER_CODEX_BIN` one-run override, the `CODEX_HOME` team-home default `<root>/.tumwater/codex-home` and the `codex home` doctor row's two outcomes, the subscription-only billing refusal and the `OPENAI_API_KEY`/`CODEX_API_KEY` scrub, the `Codex 5h`/`Codex 7d` window display on the badge and spend card, resume via `codex exec resume <id>` with retention pruning via `codex delete --force <id>`, and the disabled sandbox/sub-agents/tool surface — to the code that emits them, in a new test/docs-backends-codex.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/how-it-works.md's Configuration section and docs/cli.md's Start-the-team block, each with its own new test/docs-how-it-works-configuration.test.ts / test/docs-cli-start.test.ts, and the just-merged More-controls pin took docs/how-it-works.md plus test/docs-how-it-works-more-controls.test.ts, so this entry shares no file with any waiting or pending change; no done entry pins this section's non-guard claims — the landed test/docs-backends-codex-guards.test.ts pins only the "**The write guard.**" and "**The kill guard.**" paragraphs, the landed test/docs-model-defaults.test.ts pins only this section's tier-default sentence (`gpt-6.2-sol` strong, `gpt-6-luna` default and small), the landed test/docs-budget-badge.test.ts pins only the config section's budget-badge quote and its own comment states it does not pin this section's `Codex 5h · 37% …` fragment, and test/docs-commands.test.ts pins only the binEnv variables — the PLANS-DONE grep for a whole-Codex-section pin finds only the codex-guards entry; anchors verified at e2b18ea0b — the disabled surface and reserved-flag set are in src/agent/codex/codex-args.ts (`--dangerously-bypass-approvals-and-sandbox`, `agents.enabled=false`, `HARNESS_CODEX_FLAGS`/`HARNESS_CODEX_CONFIG_KEYS`/`isHarnessCodexConfigKey`, and `codexArgs`'s refusal of a passthrough arg that repeats a harness flag), the team home is `codexHomeDir(root)` = `<root>/.tumwater/codex-home` with `codexHome` resolving `configDir` (src/agent/codex/codex-catalog.ts), the `codex home` doctor row is in DOCTOR_CHECK_NAMES (src/doctor/doctor-check-names.ts) with the `~/.codex` warnOutcome and the `(unset backends.codex.configDir defaults to the team home)` okOutcome plus the `codex login status` probe in src/doctor/doctor-codex-checks.ts, the API-key refusal is `codexApiKeyRefusalMessage(home)` (src/agent/codex/codex-account.ts), the env scrub is `codexEnv`'s `OPENAI_API_KEY`/`CODEX_API_KEY` filter (src/agent/codex/codex-env.ts), resume is `findRollout`/`THREAD_ID_RE` (src/agent/codex/codex-rollout.ts) consumed by src/agent/codex/codex-backend.ts's continue rule, retention pruning is the `codex delete --force <id>` pass in src/agent/session-ledger.ts, the badge window format is src/ui/badges.ts's `· Codex 5h · <pct>% · resets in <when>` template with `windowLabel` from src/agent/subscription-account.ts feeding the spend card's `Codex 7d` line in src/roles/role-render.ts, and the no-`codex/<id>`-spelling rule is documented in src/config/config-model-selector.ts's selector comment)

**Goal.** docs/backends.md's "## Codex" section is the largest backend section with no parity pin: its guards paragraph pair is pinned by test/docs-backends-codex-guards.test.ts and its tier-default sentence by test/docs-model-defaults.test.ts, but the bin/args/configDir rules, the team-home default, the doctor row, the billing refusal, the env scrub, the window display, the resume/prune rule and the disabled surface have never been pinned against the code that emits them, so any of them can drift silently.

**Approach.** New test/docs-backends-codex.test.ts, one `test(...)` per pinned claim below, following test/docs-backends-claude.test.ts's pattern: read docs/backends.md, slice the "## Codex (`backend: "codex"`)" section with the shared `backendsSection` loader from test/helpers/backends-doc.ts (heading prefix `## Codex (`), and assert the prose against the imported code. The slice includes the two guard paragraphs and the tier-default sentence, but the test pins only the claims listed below and leaves those already-pinned sentences to their existing tests. Where the doc and the code disagree, the doc changes to the code's rule and the test pins the corrected sentence; no other doc edit. No src behavior change. The implementer verifies each anchor above before pinning it and measures rather than assumes — in particular what `parseModelSelector` actually does with a whole `codex/<id>` id, which the section claims parses to a dropped provider.

**Claims to pin.**
- `backends.codex.bin` overrides the binary and `TUMWATER_CODEX_BIN` overrides it for one run; `backends.codex.args` appends extra argv after tumwater's own flags; a flag tumwater sets itself is a load error rather than a silent override (the `HARNESS_CODEX_FLAGS`/`appendPassthroughArgs` refusal).
- `backends.codex.configDir` becomes `CODEX_HOME` for every codex process; unset, it defaults to `<root>/.tumwater/codex-home` shared by every worktree (`codexHomeDir`), and only a config naming `~/.codex` still reaches the operator's home.
- Doctor's `codex home` row warns when the resolved home is the user's own `~/.codex` and otherwise reports the team home including `(unset backends.codex.configDir defaults to the team home)`.
- Subscription billing only: an API-key login is refused with the `codexApiKeyRefusalMessage` wording; `OPENAI_API_KEY` and `CODEX_API_KEY` are scrubbed from runs (`codexEnv`); the doctor/startup probe is `codex login status`.
- With every codex job on a subscription, the badge shows `Codex 5h · <n>% · resets in <when>` and the spend card the `Codex 7d` line — the shapes, not the doc's example numbers.
- A suspended run resumes with `codex exec resume <id>` from the newest resumable ledger record of this run's kind on this cwd; a missing rollout means "not resumable" and the handoff path takes over; retention pruning runs `codex delete --force <id>` per expired codex session.
- Codex runs carry `--dangerously-bypass-approvals-and-sandbox`, `agents.enabled=false`, and the disabled tools the section lists (plugins, apps, goals, image generation, browser and computer use, web search) — the doc's list matches `codexArgs`'s config keys.
- There is no `codex/<id>` spelling: the bare model id is the contract, and the doc's sentence matches what `parseModelSelector` does with a whole `codex/<id>`.

**Files touched.** A new test/docs-backends-codex.test.ts, and docs/backends.md's "## Codex" section only where a claim measures as drifted.

**Acceptance criteria.**
- `npm test -- docs-backends-codex.test.ts` passes offline: every claim above is asserted against the imported code, and the two guard paragraphs and the tier-default sentence stay covered by their existing tests without being re-pinned.
- Changing any pinned figure, flag, path, message or doctor outcome in the code makes this test fail; e.g. renaming `codexHomeDir`'s path or dropping the `CODEX_API_KEY` scrub from `codexEnv` breaks a named case.
- docs/backends.md changes only in claims the cases measure as drifted; the rest of the file, every other doc and docs/invariants.md are untouched.

### Pin docs/cli.md's "Watch one role" table row's machine-checkable claims — the eight write forms (`--clear-notes`/`--notes-file <path>`, `--clear-lessons`/`--retire-lesson L<n>`, `--clear-instructions`/`--instructions-file <path>`, `--enable`/`--disable`) with their `{ command:"role", action, role, key, status, value|oldValue }` acknowledgement and its key/status/oldValue rules, the `instructions: N of 4096 chars` and `task: N of 4096 chars` block lines, the Spend line's `prompt tokens (…% cached · …% pre-edit)` shape with its clamped shares, the recent-runs usage segment with its ` · $0.42 est.` subscription suffix, and the `-f/--follow` refusals — to the code that emits them, in a new test/docs-cli-role.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/how-it-works.md's Configuration section and docs/backends.md's Codex section, each with its own new test file, and the just-merged cli.md pin took the Start-the-team fenced block plus a new test/docs-cli-start.test.ts, so this entry shares no file with any waiting change; no done entry pins this row — the PLANS-DONE grep for "Watch one role" finds eight past doc-edit entries that added or corrected prose on this row (the drawer-edit clause, the instructions-cap line, the held-entry clause, the notes clause, the view-shows clause, the `--clear-lessons` prose, the follow clause), none a parity test, and the test-dir grep for `Watch one role` finds no test file; test/cli-doc.test.ts pins the command names, hidden aliases, numeric caps and long-flag set doc-wide against `tumwater help`, and test/docs-cli-scripting.test.ts pins the "Scripting the writes" section's ack fields — neither reads this row's claims; anchors verified at c9caae8a — the write-form flag specs are the SPEC constants at the top of src/cli/cli-role-command.ts (`RETIRE_LESSON_SPEC`, `INSTRUCTIONS_FILE_SPEC` and their siblings), the ack object is built in the private `writeRoleConfigKey` there (a set prints `{ command:"role", action:"set", role, key, status:"set"|"unchanged", value }`, a clear `status:"cleared"` with `oldValue` or `status:"not_set"` without, and the doc comment at the function names the same shapes), the cap lines are src/roles/role-render.ts's `## Instructions override` and `## Find text` builders emitting `instructions: ${text.length} of ${ROLE_INSTRUCTIONS_MAX_CHARS} chars` and `task: ${p.find.length} of ${CUSTOM_TASK_MAX_CHARS} chars` from src/config/config-schema.ts's exported 4096 constants, the Spend line is role-render.ts's spend construction (` · ${compactTokens(u.promptTokens)} prompt tokens` plus `% cached`/`% pre-edit` parts each clamped with `Math.min(x, promptTokens)`), the recent-runs usage sums are src/roles/role-view-history.ts's `runEnds.reduce` over the run ends with the bullet render in role-render.ts, and the follow refusals are `cmdRole`'s follow path in cli-role-command.ts, whose flag-scan comment names the refused spellings; the dashboard-drawer live-count claim's only anchor found is a comment in src/ui/gui/gui-client-drawer.ts — the implementer verifies whether the drawer receives the cap from the payload and, where no machine-checkable anchor exists, corrects the sentence doc-side rather than dropping it)

**Goal.** docs/cli.md's "Watch one role" row is the only spec of `tumwater role`'s scripting
contract — the eight write forms, their acknowledgement object, the standing view's usage/Spend
shapes and the two char caps — and none of it is pinned against the code that emits them, so any
of it can drift silently. test/cli-doc.test.ts covers the command/flag/cap inventory help↔doc;
the row's behavior claims have never been checked against the emitting code.

**Approach.** New test/docs-cli-role.test.ts following test/docs-cli-start.test.ts's pattern:
read docs/cli.md, find the table row whose first cell is `Watch one role` (one very long line),
and assert the row's claims against the importing code — the write-form spec set, the ack
construction, `renderRoleMarkdown`'s cap lines and Spend line, the usage-segment render, and the
follow refusals. Where the row and the code disagree, the row changes to the code's rule and the
test pins the corrected sentence. No src behavior change; the implementer verifies each anchor
above before pinning it. Scope: this entry pins the row's scripting contract and the
cap/usage/Spend shapes below; the row's remaining standing-view claims (the held backlog entry
and its age, the next run's assembled prompt, the `--at` deferred count and delivery time, the
schedule line) are not pinned here — they live in the role-view payload builders
(src/roles/role-view-payload.ts's `assemblePayload` and its per-concern builders) and a follow-up
plan run can pin them as a sibling row-slice entry once this one lands.

**Claims to pin.**
- The row's eight write forms are exactly the write forms `tumwater role` accepts with `[--json]`
  — the flag-spec set in src/cli/cli-role-command.ts — with no form missing from or added to the
  row (the flag spellings themselves stay test/cli-doc.test.ts's help↔doc job; this case pins the
  row's form set against the code's spec set).
- The ack literal `{ command:"role", action, role, key, status, value|oldValue }`: a set prints
  `action:"set"` with `status:"set"` or `"unchanged"` and `value`; a clear prints
  `action:"clear"` with `status:"cleared"` and `oldValue`, or `status:"not_set"` and no `oldValue`
  when the key was never held; `key` is `notes` for a note and `roles.<base>.instructions` or
  `roles.<base>.enabled` for a config write; `role` is the base id for a config-backed write and
  the role id for a note; a notes clear never carries `oldValue`. The construction is private
  (`writeRoleConfigKey`) — the implementer factors the object construction into an exported pure
  helper, or pins through the seam test/cli-operators-role.test.ts already drives; no behavior
  change either way.
- The `## Instructions override` block names `instructions: N of 4096 chars` and a custom role's
  `## Find text` block names `task: N of 4096 chars` — the two exported 4096 constants in
  src/config/config-schema.ts and the two role-render.ts builders that emit the lines.
- The Spend line names the summed prompt total with cache-then-pre-edit shares — the doc's
  `80.0k prompt tokens (50% cached · 25% pre-edit)` shape — the shares clamped to the prompt
  total, before the notional suffix; pin against `renderRoleMarkdown` with a crafted payload
  (the shape and the clamp, not the doc's example numbers).
- Each recent-runs bullet carries the run's time, result, model selector, duration and usage
  segment — output, prompt with its cache-read and pre-edit shares, and cost — between the
  duration and the summary; a subscription run's API-equivalent is appended as ` · $0.42 est.`
  after any real cost; a run with no usage is left out of the segment; the model selector is
  omitted when the run's start is outside the read window or named no model — against
  role-view-history.ts's usage sums and role-render.ts's bullet render.
- `-f/--follow` refuses `--json` and every write flag because the live form is read-only —
  against `cmdRole`'s follow path and the refusal wording it prints.
- The dashboard claims (the role drawer's instructions editor shows the same count and updates it
  as you type; the Find text row shows the same count) have no anchor beyond a comment in
  gui-client-drawer.ts: the implementer verifies whether the drawer receives the cap from the
  payload, and where no machine-checkable anchor exists, corrects the sentence doc-side to what
  the dashboard does rather than dropping it.

**Files touched.** A new test/docs-cli-role.test.ts; docs/cli.md's Watch-one-role row only where
a claim measures as drifted; at most the factoring of the ack-object construction into an
exported helper in src/cli/cli-role-command.ts. No behavior change, so no behavior test moves.

**Acceptance criteria.**
- `npm test -- docs-cli-role.test.ts` passes offline: every claim above is asserted against the
  importing code, and a renamed write flag, ack field, status value, cap constant or Spend-line
  shape makes a named case fail.
- The row's claims that measure as drifted are corrected in the row's own prose; the rest of
  docs/cli.md, every other doc and docs/invariants.md are untouched.
- The two done cli.md pins keep their territory: test/cli-doc.test.ts's command/flag/cap scan and
  test/docs-cli-scripting.test.ts's Scripting-section pin are not re-pinned or modified here.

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
