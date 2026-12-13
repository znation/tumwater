# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

### Drop the never-emitted `subscription_window_limited` from the live paging pins — the `NOTIFY_EVENT_TYPES` entry, Paseo's `TITLE_WHAT` key and docs/config.md's Notify-events row, whose comment and row still promise the provider-wide hold Subtract 5u/6 removed — and reword the events.ts union comments for the two window types as legacy-render-only (planned 2026-12-09 by the plan role; no waiting or pending entry contends for any file this entry touches — ## Planned holds no other entry, the three the pre-restart backlog index listed having all merged, and the done subscription_window_warning pin (PLANS-DONE) already merged its removal of the `subscription_window_warning` row, entry and Paseo title from these same files, explicitly deferring this trace as "a separate liveness trace this plan does not open", so this entry builds directly on main's merged state; anchors src/events/event-notify.ts `NOTIFY_EVENT_TYPES`, src/paseo/paseo-notify-line.ts `TITLE_WHAT`/`isPaseoNotifyWorthy`, src/events/events.ts's `HarnessEvent` union, src/events/event-legacy.ts's permanent `claude_window_*` rename map and `subscription-window-backend` pass (both stay), test/event-notify.test.ts's "NOTIFY_EVENT_TYPES and NOTIFY_MIN_GAP_MS stay pinned to the planned allowlist and gap", "claude window events each spawn the notify command with the rendered line" and "non-allowlisted events spawn nothing, and an absent or empty notify disables the hook" cases, test/config-doc.test.ts's "the notify events table lists every NOTIFY_EVENT_TYPES entry in order" case, test/paseo-watch.test.ts's "the notify-worthy set is the allowlist plus the test event, and nothing else" and "each NOTIFY_EVENT_TYPES event yields one notify line within the title and body bounds" cases, and docs/invariants.md INV-A13, which binds `NOTIFY_EVENT_TYPES` generically and whose burst-paging guarantee is untouched; touches src/events/event-notify.ts, src/paseo/paseo-notify-line.ts, src/events/events.ts (comments only), docs/config.md and test/event-notify.test.ts)

**Goal.** docs/config.md's Notify-events table tells operators that a `subscription_window_limited`
event means "The subscription window was rejected, so every claude job is held until it resets",
and the `NOTIFY_EVENT_TYPES` entry's comment calls it "the subscription team's binding stop". Both
claims are dead: no code logs the event any more. Subtract part 5u/6 removed the subscription-window
hold observations and their crossing events with their last reader (src/team/team-polls.ts's comment
says so, and docs/invariants.md INV-BG4 guarantees "No subscription-window hold is produced on a
real poll"), and a rejected window today ends its run, keeps the worktree and arms the resume
(src/run/run-verdict.ts's `subscriptionRejectedArm` → `abortWithResume`) without logging any window
event — a grep for the two type names across src/ finds only the vocabulary files (union,
formatters, labels, legacy map, allowlist, digest arms, Paseo title) and tests, no `logEvent` or
`logEventBestEffort` call. So the allowlist entry can never fire, the doc row promises a hold the
code no longer places (docs/backends.md: "a rejected window does not hold the backend"), and the
Paseo title repeats the false claim. The done subscription_window_warning pin removed exactly this
class of zombie for the heads-up event and deferred this trace; this plan finishes it.

The two types stay `HarnessEvent` members on purpose: old rotated logs still carry them (and the
old `claude_window_limited`/`claude_window_reset` names via event-legacy.ts's permanent rename map
and `subscription-window-backend` pass), and the formatters, labels and failure-digest arms render
those logs. This plan removes the live paging pins and corrects the comments; the rendering
vocabulary is untouched.

**Approach.**
- src/events/event-notify.ts: delete the `"subscription_window_limited"` entry and its comment from
  `NOTIFY_EVENT_TYPES` (14 → 13 entries; the `as const satisfies readonly HarnessEvent["type"][]`
  guard stays and still compiles — every remaining entry is a union member).
- src/paseo/paseo-notify-line.ts: delete the `subscription_window_limited` key from `TITLE_WHAT` —
  `isPaseoNotifyWorthy` gates on the allowlist, so the key is unreachable once the entry is gone.
- docs/config.md: delete the `subscription_window_limited` row from the Notify events table.
- src/events/events.ts (comments only): reword the `subscription_window_limited` and
  `subscription_window_reset` union comments — no live code logs either since Subtract part 5u/6;
  they remain members so old rotated logs (via event-legacy's permanent `claude_window_*` rename)
  still render; a rejected window holds nothing (docs/backends.md, INV-BG4). Keep each comment's
  carried-fields note (backend, windowType, resetsAt, tiers) as the legacy log shape.
- test/event-notify.test.ts: remove `"subscription_window_limited"` from the literal allowlist pin;
  reword the `subscription_window_reset` absence assertion's reason (its "the limited page is the
  actionable one" clause names a page that no longer exists); delete the "claude window events each
  spawn the notify command with the rendered line" case and add `subscription_window_limited` to the
  "non-allowlisted events spawn nothing, and an absent or empty notify disables the hook" case's
  logged events (it already logs `subscription_window_reset`), so the never-pages contract is
  asserted. The deleted case's per-type-throttle-independence coverage is already carried by "the
  throttle suppresses same-type events within the gap, per type".

**What stays.** The `HarnessEvent` union members, event-format-resource.ts's arms, event-labels.ts,
event-legacy.ts's rename map and backend pass, and failure-state-change.ts's arms — the historical
rendering path for old rotated logs. `subscription_window_reset` was never allowlisted and never had
a Paseo title; only its union comment changes.

**Files touched.** src/events/event-notify.ts, src/paseo/paseo-notify-line.ts, src/events/events.ts,
docs/config.md, test/event-notify.test.ts.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and the project's check (`npm run test`) passes; the 13 remaining
  allowlist entries are unchanged and in order.
- `grep -n subscription_window_limited src/events/event-notify.ts src/paseo/paseo-notify-line.ts
  docs/config.md` prints nothing.
- test/config-doc.test.ts's "the notify events table lists every NOTIFY_EVENT_TYPES entry in order"
  passes with the row and the entry removed together, and fails if either side is removed alone —
  the order case compares the two lists.
- test/event-notify.test.ts's literal-pin case passes with the 13-entry list, and no case expects a
  page for `subscription_window_limited`: a logged event of that type spawns nothing, asserted in
  the non-allowlisted case.
- test/paseo-watch.test.ts's two `NOTIFY_EVENT_TYPES`-iterating cases pass unedited, adapting to the
  shorter list.
- The legacy-rendering path is untouched: the two types remain `HarnessEvent` members with their
  formatters, labels, legacy mappings and digest arms, and test/event-legacy.test.ts,
  test/event-format-team.test.ts and test/failure-state-change.test.ts pass unedited.
- The events.ts union comments for the two types no longer describe a provider-wide hold; they name
  the legacy-render-only status (no emitter since Subtract part 5u/6; old rotated logs carry the
  names via event-legacy's permanent rewrite).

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
