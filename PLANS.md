# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/cli.md's "Scripting the writes" section's ack-object field claims — the section's eleven write bullets' `--json` acknowledgement fields (object literals like `{ file, title, stamp }` and the `hold`, `workingOn`, `released`, `reason`, `retiredOn`, `changed`, `wouldRemove`, `skipped`, `objections`, `accepted`, `queued`, `since` and `released: { position, test }` modifiers the bullets name) — to the field sets the emitting code actually prints, in a new test/docs-cli-scripting.test.ts, and correct any bullet the measurement finds drifted (planned 2026-12-12 by the plan role; no other entry contends for any file this entry touches — main's `## Planned` held `_None yet._` at this writing, the entry merged earlier today (the never-emitted `subscription_window_limited` live-pin removal, feature commit e1aec91f1) took src/events/event-notify.ts, src/paseo/paseo-notify-line.ts, docs/config.md and test/event-notify.test.ts, none of which this entry names, and no waiting, pending or done entry pins this doc section — test/cli-doc.test.ts pins docs/cli.md's command names, hidden aliases, numeric caps and long flags against `tumwater help` only, the backlog-write CLI tests pin individual ack payloads without reading the doc (test/backlog-write-cancel.test.ts's "tumwater bug --cancel --json prints {file, title} and removes the entry" case), and a grep of PLANS-DONE.md finds no ack-field pin; anchors src/cli/cli-backlog.ts's ack constructions and their payload doc comments (`--json` payload {file, title, retiredOn, reason?}), src/cli/cli-retire-command.ts's preview/remove inventory ack (`wouldRemove`/`skipped`/`objections`), src/cli/cli-review-commands.ts's `sayJson({ accepted: { role, commit, summary } })` and the --requeue-dropped queued/skipped ack, src/cli/cli-query-commands.ts's quarantine --release released ack, and the existing docs/cli.md pin test/cli-doc.test.ts; touches a new test/docs-cli-scripting.test.ts and docs/cli.md's Scripting-the-writes bullets only where a claim measures as drifted)

**Goal.** The eleven bullets of docs/cli.md's "Scripting the writes" section are the only spec of
what each write command's `--json` acknowledgement object prints — the doc's own words: "so a script
can read the result as data instead of parsing the text" — and operator scripts parse those objects.
Nothing today ties the field lists the bullets claim to the code that emits them:
test/cli-doc.test.ts pins the doc's command names, hidden aliases, numeric caps and long flags
against `tumwater help`, and the backlog-write CLI tests pin individual ack payloads without ever
reading the doc, but a field rename or drop in an ack constructor can leave the bullets promising
scripts fields the code no longer prints. This plan pins each bullet's claimed field set to the field
set the emitting code actually prints, so doc-side drift fails a test instead of breaking a script.

**Approach.**
- Measure first, per bullet: read the emitting code — the ack constructions in
  src/cli/cli-backlog.ts (whose doc comments name payloads, e.g. "`--json` payload {file, title,
  retiredOn, reason?}"), src/cli/cli-retire-command.ts's preview/remove inventory ack,
  src/cli/cli-review-commands.ts's `sayJson({ accepted: { role, commit, summary } })` and the
  --requeue-dropped queued/skipped ack, and src/cli/cli-query-commands.ts's quarantine --release
  released ack — and cross-check each against the existing CLI tests that pin the printed keys
  (test/backlog-write-cancel.test.ts's "tumwater bug --cancel --json prints {file, title} and removes
  the entry" case and its siblings).
- Where a bullet's claimed fields and the code disagree, the code wins: correct the bullet in
  docs/cli.md (a doc-only edit). The printed JSON never changes — no file under src/ is touched.
- New test/docs-cli-scripting.test.ts: read docs/cli.md from its "## Scripting the writes" heading
  to end of file (the doc's last section), and pin, per bullet, the exact backtick-quoted object
  literals and extra-field tokens the section claims — the verbatim-quote pattern the docs/backends
  and docs/paseo pins use — against the verified contract the measurement established. A bullet that
  names a field the emitting code does not print, or omits one it does print, fails the pin naming
  the bullet and the field.
- The prompt forms' ack fields (`{ position, role, status, preview }`) are claimed in the table of
  the section above, not in these bullets, and stay out of this pin — that prose is too tangled to
  quote cleanly and is not this entry's surface.
- docs/invariants.md is unchanged: no guarantee moves (the pin is doc- and test-side), and no INV
  section binds this doc section.

**Files touched.** A new test/docs-cli-scripting.test.ts and docs/cli.md's Scripting-the-writes
bullets only where a claim measures as drifted.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and the project's check (`npm run test`) passes.
- The new test passes on the tree: every bullet in "## Scripting the writes" lists exactly the ack
  field set its command's `--json` path prints, each field verified against the emitting code or a
  CLI test that pins the printed output.
- The pin bites: editing any bullet's object literal to add, drop or rename a field fails the test
  naming that bullet and the field; restoring it passes. The implementer confirms this mutation
  locally and restores it.
- Where the measurement found the doc drifted, docs/cli.md carries the corrected field list, and no
  file under src/ changed — so no printed output changed.
- test/cli-doc.test.ts's existing cases pass unedited — the command/flag/cap pins are untouched.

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
