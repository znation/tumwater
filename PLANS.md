# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/plan` and `/bug` the `--release <n>` form the CLI's `plan --release <n>`/`bug --release <n>` and the dashboard's drawer Release already carry — `tumwater plan --release <n>` lifts the Refused or Needs-review note from the nth `## Planned` entry over `releaseEntry` (src/backlog/backlog-release.ts), commits PLANS.md on main as `tumwater(operator): Release plan: <title>` and wakes the plan role unless the entry is still held — a still-held release wakes no one and carries `stillHeldNote`, the shape docs/invariants.md's INV-B5 names for every release surface — but ACP's `/plan` and `/bug` carry only filing, `--list` and `--show <n>`: `fileBacklogHandler` falls through every other rest to filing, so `/plan --release 2` files an entry titled "--release 2" today (the merged `--show` entry's criterion says a rest that is not the `--show <n>` form still files) — an operator steering from a phone who reads a held entry in `/plan --list` has no way to lift its hold without leaving the session, while the CLI verb and the dashboard's drawer Release button both lift it today — the fix adds a `--release <n>` arm to `fileBacklogHandler` ahead of the filing fall-through: rest of exactly `--release <n>` answers `deps.releaseBacklog(ctx.root, kind, n)` inside a `withCliWording` wrapper — the core's out-of-range and no-note `fail()` wording becomes the refusal sentence — and every other rest carrying `--release` refuses with one usage sentence naming the form, recording nothing; the dep releases, commits and wakes behind one module-private helper, answering the CLI's own released line (`released <kind> in <file>: <title> (lifted <phrase>)`), appending `stillHeldNote` and waking no one when the entry stays held, and answering a rolled-back sentence and waking no one when the commit fails — one new required `TeamControlDeps` member after `showBacklog`, the plan and bug COMMANDS rows' inputHint and description appending the form, docs/paseo.md's two rows following, and the two ACP test fakes' new member plus the handler, real-core and `/help` pins; the `--expect-title` guard, `--json`, `--top`, `--bottom` and `--edit` verbs stay on the CLI and the dashboard — the guard serves the script surface's stale position, and each further verb is its own entry if its gap proves real (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `/plan`+`/bug` `--retire` entry and the in-flight `/wake` entry — the retire entry's arm, dep member, COMMANDS rows and docs rows sit at the same insertion points this entry touches, adjacent lines a simultaneous merge rebases on the earlier merge, and the dep-placement note below covers either order; the wake entry takes the wake COMMANDS row, `wakeHandler`, the wake docs row and its own dep members, disjoint lines; re-read the handler, the COMMANDS rows, the deps block, the docs rows, the fakes and the /help pin at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/plan --release <n>` lifts the hold on the nth `## Planned` entry as `/plan --list` numbers it — the Refused note when it carries one, else the Needs-review note — with the file committed on main as `tumwater(operator): Release plan: <title>` and the plan role woken unless the entry is still held. The reply is the CLI's own answer: `released plan in PLANS.md: <title> (lifted the Refused notes)` then the wake confirmation, or that line plus `still held …: no role takes it until that clears` when another hold remains (no wake), or the rolled-back sentence when the commit failed (no wake, the file back at its committed state). `/bug --release <n>` is the bug twin over BUGS.md `## Open`, waking the bugfix role. Every rest that is not exactly `--release <n>` and carries no `--release` answers byte-identically to today — the filing, `--list` and `--show` arms included; every rest carrying `--release` that is not the form refuses with the usage sentence and records no dep call.

**Approach.** (1) src/acp/acp-commands.ts gains one new required `TeamControlDeps` member with a doc comment naming its CLI twin: `releaseBacklog: (root: string, kind: "bug" | "plan", n: number) => Promise<string>` (the CLI's `plan|bug --release <n>` write without its `--expect-title` guard). Placement: beside the `retireBacklog` member the waiting `--retire` entry adds when that entry has merged; immediately after `showBacklog` when it has not. `defaultTeamControlDeps` wires it to a new module-private async helper `releaseBacklogText(root, kind, n)`: `const released = releaseEntry(root, kind, n)` (src/backlog/backlog-release.js — the exiting writer; an out-of-range position and an entry with neither note each `fail()` with their own sentence); `const committed = await commitOperatorBacklogEdit(root, released.file, stampedSubject("operator", `Release ${kind}: ${released.title}`))` (both already imported in the file; the subject is `commitBacklogEditOnMain`'s own shape — `tumwater(operator): Release <kind>: <title>`); when `!committed` return `Release rolled back — the commit failed, so ${released.file} is back at HEAD and the release is discarded; redo it with /${kind} --release <n>.` (the filing arm's rolled-back sentence's voice); `const hold = holdAt(root, kind, n)` (src/backlog/backlog-eligibility.js); when `hold !== null` return the released line then `stillHeldNote(hold)`, waking no one; otherwise return the released line then `requestWake(root, [OPERATOR_FILE_KINDS[kind].role])`'s confirmation (both already reachable — `requestWake` is imported; `OPERATOR_FILE_KINDS` joins the imports from ../backlog/backlog-write.js, with `releaseEntry` and `liftedNotePhrase` from ../backlog/backlog-release.js and `holdAt`/`stillHeldNote` from ../backlog/backlog-eligibility.js). The released line is the CLI's verbatim: `released ${kind} in ${released.file}: ${released.title} (lifted ${liftedNotePhrase(released.lifted)})`. (2) `fileBacklogHandler` gains the arm after the `--show` arm and ahead of the filing fall-through: rest exactly `--release <n>` with `positionFromWord(rest[1])` non-null returns `await withCliWording(ctx.root, () => deps.releaseBacklog(ctx.root, kind, number))` — the wrapper turns the core's `fail()` lines into the refusal; every other rest carrying a `--release` token — bare `--release`, `--release x`, `--release 0`, `--release 1 extra`, `--release extra 1` — throws "<kind> --release takes a position on its own — the held entry it lifts: /<kind> --release <n>" in the file's existing `throw new Error` voice, reading and recording nothing. (3) The `plan` and `bug` COMMANDS rows widen: inputHint gains `| --release <n>` inside the flag group and description gains "or release a held one" — the picker and `/help` derive from the table; the names are unchanged, so the offered-names pin does not move. (4) docs/paseo.md — the `/plan` and `/bug` rows (today `| /plan [--list … \| --show <n>] \| <title> + body lines | …`) gain the form in their forms cell and the description clause at its end; re-read the rows at implementation time. No src/backlog, src/cli, src/gui, operator-intent or role-prompt edit — the cores are called as they stand; no docs/invariants.md edit (INV-B5's release clause stays true as written: the ACP form commits `Release <kind>: <title>`, wakes the kind's role unless the entry stays held and reports `stillHeldNote`; the clause's enumeration names the CLI and dashboard surfaces only, as its question-answer sentence names `questions answer` without the ACP `/answer` arm that rides the same core — and the invariants-doc gate's format is untouched); no plans/paseo-acp.md change (the dated audit record stays).

**Files touched.** src/acp/acp-commands.ts (the `releaseBacklog` dep member and its doc comment; `defaultTeamControlDeps`'s wiring; the `releaseBacklogText` helper; the new imports; `fileBacklogHandler`'s arm and usage refusal; the `plan` and `bug` COMMANDS rows' inputHint and description); docs/paseo.md (the two rows); test/acp-commands.test.ts (the fake's new member with a call record, the pins below, and the plan/bug row asserts added to the "/help lists the offered commands with their argument shapes" pin); test/acp-backlog-commands.test.ts (the fake's new member as an unused stub; the real-core pins below).

**Acceptance criteria.** (1) Real-core success (`defaultTeamControlDeps`): a git-initialized root on main — test/fixtures/repo-fixtures.ts's `acpRepo`, or `tmpdir()` + `gitInit` + a seed commit of PLANS.md, because `commitOperatorBacklogEdit` rolls back on a root that is not a git repo or whose branch is not main — whose PLANS.md `## Planned` holds the refused plan entry at position 1 (the seed shape of test/cli-backlog-expect-title.test.ts's refused fixture: a `**Refused 2026-12-05 by bugfix: not reproducible**` line over a body) plus a second plain entry, answers `/plan --release 1` the line `released plan in PLANS.md: <title> (lifted the Refused notes)` then a second line starting `wake requested for feature` (the immediate-wake message's pinned prefix — test/cli-operators.test.ts's `/wake requested for /` match), the committed PLANS.md holds the entry with its Refused line gone, and the marker at `wakeRequestPath(root)` names feature (the reader of that rig's `wakeRoles` helper). The bug twin over a Needs-review-held BUGS.md entry answers the same line with `the Needs review notes` and wakes bugfix. (2) Still held: an entry carrying both a Refused and a Needs-review note — the first release lifts the Refused notes, answers the released line then `still held …: no role takes it until that clears` (`stillHeldNote`'s sentence verbatim), leaves no wake marker, and the entry remains in `## Planned`. (3) Rolled back: a root whose current branch is not main (or test/cli-backlog-ack-rollback.test.ts's failure rig) answers `Release rolled back — the commit failed, so PLANS.md is back at HEAD and the release is discarded; redo it with /plan --release <n>.`, the file reads back at its committed state and no wake marker exists. (4) Core refusals: `/plan --release 9` over the one-entry file answers `releaseEntry`'s out-of-range `fail()` wording (locateEntry's sentence through `withCliWording`) and `/plan --release 1` over an entry carrying neither note answers `plan #1 "<title>" carries no Refused or Needs review note` — each writes nothing and wakes no one. (5) Usage refusals: each of `/plan --release`, `/plan --release x`, `/plan --release 0`, `/plan --release 1 extra` and `/plan --release extra 1` answers the usage sentence and records no dep call. (6) The fake-driven arm records `releaseBacklog:<root>:<kind>:<n>` in `calls` and answers the fake's prose verbatim. (7) The filing, `--list` and `--show` pins pass unedited, `/help` shows the widened plan/bug rows, and docs/paseo.md's two rows name the form.

**Anchors verified at main 2e83002b4.** The handler and its surface — `fileBacklogHandler`'s shipped `--list`/`--show` arms and its filing fall-through (with its `Filing rolled back —` sentence, the release arm's voice's precedent), `positionFromWord` (`parsePositiveInt` — a non-positive or non-number word answers null) and `withCliWording` (the `CliExit`-to-refusal wrapper) in src/acp/acp-commands.ts; the `showBacklog` member of `TeamControlDeps` and its `renderShownBacklogText` wiring; the `commitOperatorEdit` dep (`commitOperatorBacklogEdit`, never throws, false on rollback) and the `stampedSubject` and `requestWake` imports the file already holds. The cores (called as they stand, never edited) — `releaseEntry`, `liftedNotePhrase` and the `liftRefusal` refused-first order in src/backlog/backlog-release.ts; `holdAt`, `stillHeldNote` and `EntryHold` in src/backlog/backlog-eligibility.ts; `OPERATOR_FILE_KINDS` (kind-to-role) in src/backlog/backlog-write.ts; `requestWake`/`requestWakeOutcome`'s immediate `wake requested for <roles> — …` message in src/operator/operator-intent.ts; `wakeRequestPath` in src/paths.ts. The prose contract — `releaseAndAnnounce`'s released line, still-held note and wake-unless-held order and `commitBacklogEditOnMain`'s `Release <command>: <title>` subject in src/cli/cli-backlog.ts; `handleBacklogRelease`'s wake and `not_refused` shapes in src/gui/gui-backlog-commands.ts; INV-B5's release clause in docs/invariants.md. The rigs — `acpRepo`, `gitInit`, `seedCommit`, `commitIn`, `wakeRequestPath` and the refused-fixture seed plus the `wakeRoles` marker reader in test/cli-backlog-expect-title.test.ts and test/fixtures/repo-fixtures.ts; the rollback rig in test/cli-backlog-ack-rollback.test.ts; the wake-message prefix pin in test/cli-operators.test.ts. The pins — test/acp-commands.test.ts's `fakeDeps` (its `showBacklog` record is the pattern) and its "/help lists the offered commands with their argument shapes" pin; test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal (its `showBacklog` stub is the pattern). The records — docs/paseo.md's `/plan` and `/bug` rows.

**Tests.** Every expected value comes from the seed the test wrote or contract wording the surfaces spell out — the CLI's pinned released line, `stillHeldNote`'s sentence, `releaseEntry`'s `fail()` lines, the `wake requested for` prefix — never from calling `releaseEntry`, `holdAt` or the handler to compute them. One plausible bug per side the pins must catch: the `--release` check left behind the filing fall-through (a `--release` rest resolving through `fileBacklogEntry` and filing an entry titled "--release") fails criteria (1) and (5), and the wake fired before the commit check (a rolled-back release that wakes the role) fails criterion (3)'s no-marker assertion.

### Render the dashboard Settings view's two boolean rows — Auto-decide questions (`autoDecide`) and Maintenance mode (`maintenanceMode`) — as checkbox controls instead of freeform text fields, so the operator toggles a box the way the Health card's Problems-only filter is toggled, while Save and Clear keep posting through the same POST /api/config-set / POST /api/config-unset write paths (planned 2026-12-23 by the director role; standalone — no sibling series; the user's 2026-12-23 request, screenshot showing both rows as `false` text fields)

**Goal.** In the dashboard's Settings view, the two boolean-typed keys of `EDITABLE_CONFIG_KEYS` render as `<input type='checkbox'>` controls in the slot the text field holds today — checked when the key resolves to `true`, unchecked otherwise — and Save on those rows posts the boolean the box's checked state holds. Every other settings row, the Clear button, the flash wording and the write path are unchanged.

**Approach.** (1) src/ui/gui/gui-client-settings.ts — add a module-private constant `SETTINGS_BOOLEAN_KEYS = ["autoDecide", "maintenanceMode"]` directly after `SETTINGS_KEYS`, its doc comment naming the source: the boolean-typed members of the config schema (`autoDecide: boolean`, `maintenanceMode: boolean` in src/config/config-schema.ts) among `EDITABLE_CONFIG_KEYS` (src/config/config-editable-keys.ts — these two are its last members), mirrored by hand like `SETTINGS_KEYS` is, and pinned by the settings test. `renderSettings` branches per key: for a key in `SETTINGS_BOOLEAN_KEYS` emit `<input type='checkbox' id='set-<key>'` plus a `checked` attribute when `d[k[0]] === true` (strict true — `false`, `null` and `undefined` all render unchecked, matching today's `settingsFieldValue`, which maps an unset value to empty text the parse reads back as unset/falsey) and no `value` attribute; every other key keeps today's `<input class='field' id='set-<key>' value='…'>` byte-for-byte. The label (`for='set-<key>'`), the Save submit button and the Clear button stay exactly as they are on every row, boolean or not. `saveSetting` gains one branch ahead of the exponent guards: when `SETTINGS_BOOLEAN_KEYS.includes(key)`, read `input.checked` (a checkbox's `.value` is its value attribute, never its state — reading `.value` would post `""` and set garbage) and post `{key: key, value: input.checked === true}`, keeping the same flash wording (`Saved <key>`, `Saved <key> (was unset)`, the already-that-value sentence, `flashError` on a thrown reply) and the `fetchConfigDiff` refetch; the branch returns before the exponent test and the JSON.parse, which exist for the text rows only. `clearSetting`, `settingsFieldValue`, `renderConfigDiff` and every other function in the file are untouched, and no CSS changes: `.settings-row` (src/ui/gui/gui-styles.ts) is a flex row and the Health card already renders a bare checkbox inside one (`data-action='doctor-problems'`), so the control lays out without new styles. (2) test/gui-client-settings.test.ts — replace the two text-field pins (the `boolRow` / maintenance-mode `value='true'` asserts) with checkbox pins and rewrite the two boolean `saveSetting` fakes from `{ value: "true" }` to `{ checked: true }` / `{ checked: false }` bodies; add the unchecked-when-unset and unchecked-when-false pins and the `SETTINGS_BOOLEAN_KEYS` list pin below. (3) Docs: none today names the control type of these rows — docs/cli.md's config row names the keys and the `Agent backends (JSON)` field only (grep verified) — so re-grep at implementation time and edit a doc only if one has started naming the text field; no docs/invariants.md entry covers the settings panel's control markup.

**Acceptance criteria.**
1. `renderSettings` with `{autoDecide: true, maintenanceMode: false}` renders the autoDecide row's input as a checkbox carrying `checked` and the maintenanceMode row's as a checkbox without `checked`, both keeping `id='set-<key>'` and their label markup; with either key `null`/`undefined` that row renders an unchecked checkbox — never a `value=''` text field.
2. Every non-boolean row still renders `<input class='field' id='set-<key>' value='…'>` exactly as today — the existing pins for the provider/model/instances/etc. rows pass untouched.
3. `saveSetting` on a boolean row with a fake input `{checked: true}` posts `{key, value: true}` and with `{checked: false}` (or no `checked` key) posts `{key, value: false}`, flashing the same sentences the text rows flash and refetching the diff card; it never consults the exponent guards or `JSON.parse` for a boolean row.
4. The non-boolean save pins pass untouched: the model string row, the dotted-instances number row, and the exponent refusals on the integer and dollar rows.
5. Clear on a boolean row still posts `{key}` to POST /api/config-unset and refetches settings, and the Notify row keeps its Send-test button.
6. The test pins `SETTINGS_BOOLEAN_KEYS` to exactly `["autoDecide", "maintenanceMode"]` and asserts both members are in `EDITABLE_CONFIG_KEYS` (imported server-side), so a schema boolean added to the editable set without joining the browser list reddens the pin.

**Anchors verified at main c0b43296e.** `renderSettings`, `saveSetting`, `clearSetting` and `settingsFieldValue` in src/ui/gui/gui-client-settings.ts (`SETTINGS_KEYS`'s order and its manual-mirror comment; `saveSetting`'s exponent guards, its `JSON.parse` and its flash sentences; `clearSetting`'s refetch); `EDITABLE_CONFIG_KEYS` in src/config/config-editable-keys.ts ending in `"autoDecide"`, `"maintenanceMode"`; the schema's `autoDecide: boolean` and `maintenanceMode: boolean` as the only boolean-typed editable keys (grep verified — the schema's other booleans — `enabled`, `remote`, `autoRestart` — sit in non-editable sections); the `.settings-row` flex rule and the Health card's in-row checkbox in the same file's `buildSettingsView`; the delegated listeners in src/ui/gui/gui-client-boot.ts key off `form.settings-row`'s dataset and the buttons' `data-action`, never the input's type, so they need no edit; the pins in test/gui-client-settings.test.ts — the two boolean text-field asserts and the two boolean `saveSetting` fakes named above, beside the untouched non-boolean pins; no other test or src file pins the row markup (grep for `set-autoDecide`/`set-maintenanceMode`/`class='field' id='set-` verified).

**Tests.** Every expected value comes from the contract this plan spells — a checked box posts boolean `true`, an unchecked one `false`, unset renders unchecked — never from calling `renderSettings` or `saveSetting` to compute it. One plausible bug per side the pins must catch: a `saveSetting` that still reads `.value` on a checkbox row (posts `""`, the server's per-key validator refuses) fails criterion 3's fakes; a render that emits `checked` for `false` or unset (the box would lie about the stored value) fails criteria 1; a boolean row that keeps the `class='field'` text input fails criteria 1 and 2's shape asserts.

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
