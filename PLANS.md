# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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

### Drop the unreachable `subscription_window_warning` notify entry — deleted from the `HarnessEvent` union by Subtract 5u/6 but still pinned in `NOTIFY_EVENT_TYPES`, Paseo's `TITLE_WHAT`, docs/config.md's Notify-events table and test/event-notify.test.ts's literal allowlist — and bind the allowlist to the event union with `as const satisfies readonly HarnessEvent["type"][]` so a dead entry can no longer compile (planned 2026-12-09 by the plan role; independent of the two waiting pins, which take docs/glossary.md + test/docs-glossary-older-names.test.ts and docs/backends.md + test/docs-backends-claude.test.ts — this entry touches src/events/event-notify.ts, src/paseo/paseo-notify-line.ts, docs/config.md and test/event-notify.test.ts, none of which either waiting entry names; no waiting, pending or done entry removes this entry — the done Subtract 5u/6 pin (PLANS-DONE, done 2026-10-28) deleted the event type and its `pollClaudeWindowWarning` emitter but left the allowlist entry, the Paseo title, the doc row and the test pin behind, and `grep -c subscription_window_warning src/events/events.ts` prints 0 at main's tip while the four pins still carry it; anchors src/events/event-notify.ts `NOTIFY_EVENT_TYPES`, src/events/events.ts's `HarnessEvent` union, src/paseo/paseo-notify-line.ts `TITLE_WHAT`/`isPaseoNotifyWorthy`, test/event-notify.test.ts's "NOTIFY_EVENT_TYPES and NOTIFY_MIN_GAP_MS stay pinned" case, test/config-doc.test.ts's "the notify events table lists every NOTIFY_EVENT_TYPES entry in order" case, and the existing `satisfies` precedent src/report/report-holds.ts; touches src/events/event-notify.ts, src/paseo/paseo-notify-line.ts, docs/config.md and test/event-notify.test.ts — src/events/event-legacy.ts's permanent backend-tag rewrite for old rotated logs stays)

**Goal.** docs/config.md's Notify-events table tells operators that a `subscription_window_warning`
page fires when "the claude.ai subscription window first reported a warning" — but no code can log
that event. Subtract part 5u/6 (done 2026-10-28) deleted the `subscription_window_warning` member
from the `HarnessEvent` union and its `pollClaudeWindowWarning` emitter, so the notifier's
`NOTIFY_EVENT_TYPES.includes(event.type)` check can never match it: the page is unreachable and the
doc row promises an operator a page that never comes. The dead entry survived in four places
because nothing ties the allowlist to the union — `NOTIFY_EVENT_TYPES` in src/events/event-notify.ts,
`TITLE_WHAT` in src/paseo/paseo-notify-line.ts, the docs/config.md table row, and the literal pin in
test/event-notify.test.ts. This plan removes the entry from all four and makes the allowlist a
compile-checked subset of the event union, so the next deleted event type fails the build instead of
shipping a phantom page.

**Approach.**
- src/events/event-notify.ts: delete the `"subscription_window_warning"` entry and its comment from
  `NOTIFY_EVENT_TYPES`, and annotate the array `as const satisfies readonly HarnessEvent["type"][]`
  (`HarnessEvent` is already type-imported there; the same idiom already guards
  src/report/report-holds.ts's `HOLD_PAIRS`). `satisfies` does not change the inferred element type,
  so `NotifyEventType` and the `includes(event.type as NotifyEventType)` call are unchanged. All 14
  remaining entries are verified `HarnessEvent` union members, so the annotation compiles as-is.
- src/paseo/paseo-notify-line.ts: delete the `subscription_window_warning` key from `TITLE_WHAT` —
  `isPaseoNotifyWorthy` reads the allowlist, and `paseoNotifyLine`'s `?? event.type` fallback means a
  missing key is harmless, but the dead phrase should not remain.
- docs/config.md: delete the `subscription_window_warning` row from the Notify events table.
  test/config-doc.test.ts's order case compares the table against `NOTIFY_EVENT_TYPES`, so the row
  and the entry leave together.
- test/event-notify.test.ts: delete the entry from the literal allowlist pin. The sibling case
  "claude window events each spawn the notify command..." logs `subscription_window_limited`, which
  stays — that type is still a union member with a formatter, a label and a legacy mapping.
- Leave src/events/event-legacy.ts's `subscription-window-backend` rewrite alone: its comment states
  it is kept permanently because old rotated logs still carry the name.
- The `subscription_window_limited`/`subscription_window_reset` entries stay: they remain
  `HarnessEvent` members rendered from legacy logs, so the guard accepts them. Whether their emitters
  are still live, and whether docs/config.md's `subscription_window_limited` row ("every claude job
  is held until it resets") still matches docs/backends.md's "a rejected window does not hold the
  backend", is a separate liveness trace this plan does not open.
- docs/invariants.md is unchanged: INV-A13 binds `NOTIFY_EVENT_TYPES` for the burst-paging rule, and
  that guarantee is untouched — the Binds line names the symbol generically.

**Files touched.** src/events/event-notify.ts, src/paseo/paseo-notify-line.ts, docs/config.md,
test/event-notify.test.ts.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and the project's check (`npm run test`) passes.
- The guard bites: re-adding `"subscription_window_warning"` (or any string that is not a
  `HarnessEvent` member) to `NOTIFY_EVENT_TYPES` fails `node scripts/tsc.mjs` with a type error
  naming the array; restoring it passes. The implementer confirms this mutation locally and restores.
- `grep -rn subscription_window_warning src/events/event-notify.ts src/paseo/paseo-notify-line.ts
  docs/config.md test/event-notify.test.ts` prints nothing; the only surviving mention in src is
  event-legacy.ts's permanent rewrite.
- test/config-doc.test.ts's "the notify events table lists every NOTIFY_EVENT_TYPES entry in order"
  passes with the row and the entry removed together, and fails if either side is removed alone — the
  order case compares the two lists.
- test/event-notify.test.ts's literal-pin case passes with the 14-entry list; test/paseo-watch.test.ts's
  cases that iterate `NOTIFY_EVENT_TYPES` pass unchanged, adapting to the shorter list.
- No event the code still logs loses its page: the remaining 14 entries are unchanged and in order.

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
