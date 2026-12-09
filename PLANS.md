# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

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
