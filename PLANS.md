# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the payload↔help field-list contract to the `salvage` command's `--json` shapes: tie the list row's keys to the field list helpTopic("salvage") enumerates, amend the stanza's --show and --drop clauses to name every key their objects carry (mirrored into docs/cli.md's row and its two pin regexes), and match the four ack shapes' stanza enumerations to their already-pinned payloads — the last --json surface the keys-only family's guarantee does not cover (planned 2026-12-14 by the plan role; independent — the five files this entry touches (src/cli/cli-help-text.ts's salvage stanza, test/cli-salvage.test.ts, docs/cli.md's salvage row, test/docs-cli-salvage.test.ts, test/docs-cli-salvage-mutate.test.ts) are shared with no other waiting or recently merged change: ## Planned holds no other entry (the future-stamp audit built and archived as 2f9968eb7 the same day, taking src/runner/runner-state-load.ts, src/git/slots-state.ts, test/runner-state.test.ts, test/worktree-pool.test.ts and docs/invariants.md — none named here), the wake keys-only entry (merged 53485f261) took cli-help-text.ts's wake topic and the high-friction series (merged today) took docs/cli.md's history and Check-state rows, both disjoint from the salvage stanza and row, and a PLANS-DONE grep for "salvage" beside "keys-only", "field list" and "field-list" finds no finished plan extending the contract to salvage's payloads — the done docs-cli-salvage row-pin family (parts 1/2 and 2/2, done 2026-12-13) pins docs/cli.md's row against the code, never the help topic's enumerations, and this entry moves their two regexes with the row's amended wording) — anchors verified at 6234b386a — the stanza, emitter, helpTopic, test and docs-row anchors unchanged through main e849a27f8, and INV-SV1's section in docs/invariants.md unchanged there (the file's only change between those tips is the future-stamp entry's INV-B2 amendment) — the salvage stanza in src/cli/cli-help-text.ts ("each with position, file, savedAt, bytes and prune", "prints that patch's object with the diffstat as stat (null when it is not a valid diff) and the exact patch text", "(or that object with --json)", "(or { applied: { position, file } } with --json)", "--json prints { dryRun: true, position, file, applies }"), the row type and the five sayJson shapes in src/cli/cli-salvage-command.ts (cmdSalvage's { patches: rows }, cmdSalvageShow's { position, file, savedAt, bytes, stat, patch }, cmdSalvageDrop's { dropped: { position, file } }, cmdSalvageApply's { applied: { position, file } }, the dry-run branch's { dryRun: true, position, file, applies }), helpTopic in src/cli/cli-help.ts joining the single salvage stanza, test/cli-salvage.test.ts's field-level row test ("salvage --json serves the positioned patches oldest first"), its empty-case deepEqual ({ patches: [] }), its --show sorted-key-set deepEqual ("--show --json gains no prune key") and its three whole-object ack deepEquals, docs/cli.md's "Read a kept patch" row and its two pin regexes (test/docs-cli-salvage.test.ts's --show claim test, test/docs-cli-salvage-mutate.test.ts's --drop claim test), and INV-SV1 in docs/invariants.md pinning the --show guarantee this entry leaves untouched)

**Goal.** The keys-only family's guarantee — a help field list deepEqualed against the emitted payload's keys, so a field added without its help list fails the suite — covers every command's `--json` payloads except `salvage`'s. Salvage's stanza describes its five shapes in prose and nested braces: the row clause enumerates "position, file, savedAt, bytes and prune", the --show clause names only stat and patch of the object's six keys, and --drop's ack is "that object" with no keys named. The payloads themselves are safe — the --drop/--apply/--dry-run acks are whole-object deepEqual pins and the --show object's key set is pinned in test/cli-salvage.test.ts — but the list row's keys are asserted field-by-field (a sixth row key passes every test), and nothing ties the stanza's enumerations to any payload: the docs-cli-salvage row-pin family reads docs/cli.md's row against the code, never the help topic. The family's flat `\{[^{}]*\}` brace-list parse is why salvage stayed outside it; this entry adapts the mechanism to the shapes — an exact-text topic match against the stanza's enumerations plus the row keys deepEqualed — so no stanza rewrite beyond naming the two under-described objects' keys and no parser extension is needed.

**Approach.** Measure first: the five sayJson shapes in src/cli/cli-salvage-command.ts — the row { position, file, savedAt, bytes, prune } (the row type), cmdSalvageShow's { position, file, savedAt, bytes, stat, patch }, cmdSalvageDrop's { dropped: { position, file } }, cmdSalvageApply's { applied: { position, file } }, and the dry-run branch's { dryRun: true, position, file, applies } — against helpTopic("salvage")'s enumerations; the row, apply and dry-run clauses already match, the --show and --drop clauses under-name. Amend src/cli/cli-help-text.ts's salvage stanza: the --show clause names all six keys, and the --drop clause carries { dropped: { position, file } } in place of "that object". Mirror both amendments into docs/cli.md's salvage row (its backtick style). In test/cli-salvage.test.ts, a new test deepEquals each seeded row's insertion-order keys against the list the topic's "each with … and prune" clause carries, and pins the four ack shapes' enumerations ({ dropped: … }, { applied: … }, { dryRun: true, position, file, applies }, the amended --show clause) against helpTopic("salvage") with exact-text matches, tying them to the existing whole-object and key-set deepEquals. Move the two docs-pin regexes with the row's amended wording: test/docs-cli-salvage.test.ts's --show claim test and test/docs-cli-salvage-mutate.test.ts's --drop claim test — the issues keys-only entry moved its pin regex with the row's wording the same way.

**Files touched.** src/cli/cli-help-text.ts (the salvage stanza's --show and --drop clauses), docs/cli.md (the salvage row's same two clauses), test/cli-salvage.test.ts (the row-keys pin and the four topic matches), test/docs-cli-salvage.test.ts and test/docs-cli-salvage-mutate.test.ts (their two regexes). No emitter change: the payloads, the status snapshot's salvagePatches shape ({ position, file, savedAt, bytes }, no prune — the row type's doc comment names why the deadline lives in the command), the dashboard's Salvage card and INV-SV1's --show guarantee are untouched; docs/invariants.md unchanged (no guarantee changes — the invariants-doc test confirms).

**Acceptance criteria.**

- `tumwater salvage --json`'s seeded rows deepEqual their insertion-order keys against the field list helpTopic("salvage")'s "each with position, file, savedAt, bytes and prune" clause carries — [position, file, savedAt, bytes, prune]; a row key added or dropped without the clause updated fails the new test, and a clause edit without the payload change fails it too.
- The --show object keeps its sorted key-set deepEqual ("--show --json gains no prune key") and both --show field tests pass unchanged; the topic's --show clause names position, file, savedAt, bytes, stat and patch.
- The --drop, --apply and --dry-run acks keep their whole-object deepEquals ({ dropped: { position: 2, file: "b.patch" } }, { applied: { position: 1, file: "a.patch" } }, { dryRun: true, position: 1, file: "a.patch", applies }); the topic carries { dropped: { position, file } } in place of "that object", and the three enumerations match the topic exactly.
- docs/cli.md's salvage row carries the same amended --show and --drop clauses, and the two docs-pin tests pass with their regexes moved to the new wording.
- The stanza's row, --apply and --dry-run clauses are unchanged (measured to match the emitter), and no payload, command output or other topic changes.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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

## Done
