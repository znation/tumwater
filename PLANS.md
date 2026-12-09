# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/how-it-works.md's "Updates" section's quoted build-status strings — `update available`, `update waiting` and `restart blocked` — to the strings `buildBadge` actually emits, and correct the two capitalized quotes this run measured as drifted (planned 2026-12-09 by the plan role; independent of the docs/paseo pin, retired as already landed, which touches docs/paseo.md and test/docs-paseo.test.ts, which neither this entry nor its test touches; no waiting, pending or done entry pins this section's quoted status strings — test/docs-how-it-works.test.ts pins only that doc's numeric constants, test/docs-how-it-works-scheduling.test.ts only its Scheduling section, and the done glossary Status-words pin (PLANS-DONE, done 2026-12-08) covers docs/glossary.md's table, not this prose; anchors src/ui/badges.ts `buildBadge` (its `update available (${commitsBehindPhrase(build.aheadCommits)})`, `update waiting: main is ${...} ahead at` and `; restart blocked: ${build.restartBlocked}` templates), src/doctor/doctor.ts's pid line (same lowercase words); touches docs/how-it-works.md's Updates section and test/docs-how-it-works.test.ts only)

**Goal.** docs/how-it-works.md's "Updates" section quotes the operator-visible build status in a
 casing no surface renders: "shows `Update available`" (twice) and "shows `restart BLOCKED`, with
 the reason", but every emitted string is lowercase — `buildBadge` (src/ui/badges.ts) emits
 ` — update available (3 commits behind)`, ` — update waiting: main is N commits ahead at …`, and
 `; restart blocked: <reason>`, and doctor's pid line uses the same lowercase words. Nothing reads
 the doc's quotes against the code: test/docs-how-it-works.test.ts pins only the section's numeric
 constants (its `pinned()` figure checks) and the Scheduling section has its own test, so a casing
 or wording change to these three strings cannot fail anything, and the doc as written would send
 an operator searching the status line for a capital the code never prints.

**Approach.** Fix the doc's two capitalized quotes to the lowercase strings the code emits
 (`update available`, `restart blocked`; the section's existing `update waiting` quote already
 agrees), then extend test/docs-how-it-works.test.ts with string checks following its existing
 pattern — the doc is already read into `docText` — comparing each quoted status string to what
 `buildBadge` emits, building the fixtures the way test/badges.test.ts already does:

1. Extract the backtick-quoted status strings from the doc's "Updates" section (the section runs
   from `## Updates` to the next `##` heading), and assert each of `update available`,
   `update waiting` and `restart blocked` appears there in exactly the lowercase form the code
   emits — a capitalized `Update available` or `restart BLOCKED` in the prose fails the check,
   naming the drifted quote.
2. Assert the doc's quoted `update waiting` prefix is the prefix `buildBadge` emits for a
   `waitingForCheck` fixture (`update waiting: main is ` + ahead-count + ` ahead at `), and the
   doc's `update available` claim is the fragment `buildBadge` emits for a `stale` fixture
   (`update available (` + behind-count phrase + `)`) — comparing against strings built from the
   fixture inputs, not by restating the code's template.

If a check fails against main at implementation time in a way this run's reading does not
predict, the doc quote is right and the code drifted: correct the code's emitted string and its
doc comments to the doc — never weaken the check to match a changed string.

**Files touched.** docs/how-it-works.md (the Updates section's quoted status strings only),
test/docs-how-it-works.test.ts (extended; its header comment gains the new string checks). No
source file changes and no new exports needed — `buildBadge` is already exported. No other test
or doc file changes.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and test/docs-how-it-works.test.js passes with its existing
  figure checks plus the new string checks.
- Drift is caught by name: restoring `Update available` or `restart BLOCKED` in the doc (or
  re-capitalizing `buildBadge`'s `update available` template in src/ui/badges.ts) each fails the
  matching check with a message naming the drifted quote or template; restoring the fix passes.
  The implementer confirms one such mutation locally and restores it.
- Deleting any of the three quoted strings from the doc fails its check, naming the missing quote.
- The new checks read no network, spawn no process, and shell out to nothing.
- The project's check (`npm run test`) is green.

### Pin docs/glossary.md's "Older names" section's machine-checkable tables — the Commands hidden aliases, the Config keys renames and their doctor/validation claims, the Role ids legacy map and the Event log legacy names and payload rewrites — to the exported code that keeps the old names working, and correct the `agentBin`/`piArgs` row's "tumwater doctor names the rename" claim this run measured as false (planned 2026-12-09 by the plan role; independent of the waiting how-it-works Updates pin, which takes docs/how-it-works.md and test/docs-how-it-works.test.ts; no waiting, pending or done entry pins these tables — the done glossary Status-words pin (PLANS-DONE, done 2026-12-08) covers only the "## Status words" table, and test/cli-doc.test.ts, test/config-aliases.test.ts, test/legacy-role-ids.test.ts and test/event-legacy.test.ts pin the behavior without reading the doc; anchors src/cli/cli-help.ts `HIDDEN_COMMAND_ALIASES`, src/history/history-data.ts `HISTORY_RESULT_FLAG_NAMES`/`parseHistoryResultClass`, src/config/config-aliases.ts `canonicalConfigKey`/`normalizeConfigKeys`, src/config/config-field-checks.ts `checkKnownKeys` (its retired-`agent` suffix), src/roles/legacy-role-ids.ts `LEGACY_ROLE_IDS`/`canonicalRoleId`, src/events/event-legacy.ts `canonicalEventType`/`normalizeLegacyEvent`, src/events/events.ts `TUMWATER_SOURCE`, src/events/event-notify.ts's `TUMWATER_EVENT_SOURCE`, src/doctor/doctor-checks.ts `checkConfigKeyNames`; touches a new test/docs-glossary-older-names.test.ts and docs/glossary.md's Config keys table's `agentBin`/`piArgs` row only)

**Goal.** docs/glossary.md's "Older names" section is the operator's translation table for every
retired name, and four of its sub-tables state positive acceptance claims ("yes, as a hidden
alias", "yes; `tumwater doctor` names the rename", "yes, old lines are read as new ones") that
the exported code either keeps or does not. Nothing reads the doc against them, so a rename table
that drifts from the code misleads exactly the reader it exists for. This run measured one false
claim: the Config keys table's `agentBin`/`piArgs` row says "tumwater doctor names the rename",
but `checkConfigKeyNames` warns only over `CONFIG_KEY_RENAMES` — which has no agentBin/piArgs
row — and no doctor check names that rename; what the code actually does is read them as the pi
backend's bin/args (`resolvedBackendConfig`) and refuse a file that sets both spellings
(`validateAgentsBlock`'s "keep one" message).

**Approach.** New test/docs-glossary-older-names.test.ts following
test/docs-glossary-status-words.test.ts's pattern (read docs/glossary.md as text; slice each
`### ` sub-table under `## Older names` up to the next heading; parse rows; compare against
imported code). Four cases:

1. **Commands table**: each row whose "Old name still accepted?" cell says "yes, as a hidden
   alias" — `tumwater run`→`tumwater start` and `tumwater tick`→`tumwater history` — equals
   `HIDDEN_COMMAND_ALIASES`'s entries; the `--result changes`→`--result merged` row equals
   `HISTORY_RESULT_FLAG_NAMES.changes`, and `parseHistoryResultClass` maps both spellings to the
   same class.
2. **Config keys table**: for every row, `canonicalConfigKey(old)` equals the row's current name
   (including the `roles.<id>.minTickIntervalSeconds` → `roles.<id>.minRunIntervalSeconds`
   scope); a row may claim "tumwater doctor names the rename" only where
   `canonicalConfigKey(old) !== old` (a tracked rename — `checkConfigKeyNames` warns over
   `CONFIG_KEY_RENAMES`); the `agent` row's "no" claim matches `checkKnownKeys`'s retired-key
   suffix (`— "agent" is retired, write "backend"`); the closing sentence "A config file that
   sets both the older and the current name of a key is refused" matches
   `normalizeConfigKeys`'s problems for a both-set object. Then correct the `agentBin`/`piArgs`
   row: drop the doctor claim; the cell says what the code does — the old names still load as the
   pi backend's bin/args, and a file setting both spellings is refused naming the current one —
   and the case asserts the corrected cell no longer claims doctor names it.
3. **Role ids table**: `dry`→`dedupe` and `telemetry`→`selfcheck` equal `LEGACY_ROLE_IDS`; the
   "id unchanged" rows (`steward`, `readme`) are not keys of it; `canonicalRoleId` maps the old
   ids to the new.
4. **Event log table**: every old event name maps via `canonicalEventType` to the row's current
   name; the payload/field claims hold under `normalizeLegacyEvent` on fixture objects (`tick`→
   `run`; `drainedMs`/`abortedTicks`/`drainWindowMs`→`finishedMs`/`abortedRuns`/`finishWindowMs`;
   `slot_wait.purpose` `tick`/`vet`→`run`/`verify`; `build_check.scope` and
   `conflict_handback.reason` `landing`→`merge`; `loop`→`source`, with `"harness"` becoming
   `TUMWATER_SOURCE` — note an old `claim` line carries both `loop` and `source: "staged"`, and
   the `origin` move is nested under the `loop` check, so that fixture needs `loop` too); the
   `TUMWATER_EVENT_LOOP` row's "no" matches src/events/event-notify.ts setting
   `TUMWATER_EVENT_SOURCE` and no src file naming `TUMWATER_EVENT_LOOP` (source scan).

Out of scope: the Words table (prose mappings, every row "n/a (prose)") and the historical
Script interfaces / State and git / Code identifiers tables (their claims are about records,
not live acceptance). No src behavior changes.

**Files touched.** A new test/docs-glossary-older-names.test.ts; docs/glossary.md's Config keys
table's `agentBin`/`piArgs` row only. Imports: src/cli/cli-help.ts (`HIDDEN_COMMAND_ALIASES`),
src/history/history-data.ts (`HISTORY_RESULT_FLAG_NAMES`, `parseHistoryResultClass`),
src/config/config-aliases.ts (`canonicalConfigKey`, `normalizeConfigKeys`),
src/config/config-field-checks.ts (`checkKnownKeys`), src/roles/legacy-role-ids.ts
(`LEGACY_ROLE_IDS`, `canonicalRoleId`), src/events/event-legacy.ts (`canonicalEventType`,
`normalizeLegacyEvent`), src/events/events.ts (`TUMWATER_SOURCE`). No other test or source file
changes.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and test/docs-glossary-older-names.test.js passes.
- Drift is caught by name: re-pointing `HIDDEN_COMMAND_ALIASES` (e.g. `run`→`"initiate"`),
  dropping `dry` from `LEGACY_ROLE_IDS`, changing a `canonicalEventType` mapping or a
  `normalizeLegacyEvent` rewrite, or regrowing a "doctor names the rename" claim on a row whose
  key is not a tracked rename each fails the matching case with a message naming the doc row and
  the code value; restoring it passes. The implementer confirms one such mutation locally and
  restores it.
- The corrected `agentBin`/`piArgs` row no longer claims doctor names the rename, and the Config
  keys case fails if that claim returns.
- Deleting a pinned row from docs/glossary.md fails its case, naming the missing row.
- The new checks read no network, spawn no process, and shell out to nothing.
- The project's check (`npm run test`) is green.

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
