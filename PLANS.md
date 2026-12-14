# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the keys-only field-list check to the `prompt` command's `--json` acknowledgement family: deepEqual the help's submit, mutation and editor/gone brace lists against the ack objects cmdPrompt emits, in insertion order (planned 2026-12-14 by the plan role; independent — test/prompt-commands.test.ts is the only file this entry touches, src/cli/cli-help-text.ts's `prompt` stanza only if a brace list needs amending to a clean comma list, no waiting entry and no done entry touches the prompt acks — the keys-only family's landed entries (init/questions in test/help.test.ts, bug/plan in test/backlog-write-list.test.ts, backlog in test/backlog-render.test.ts, history summary in test/cli-history-result.test.ts) each take their own file and stanza, and a PLANS-DONE grep for "keys-only", "field list" and "field-list" filtered to "prompt" and "acknowledg" finds no finished plan extending the check to the prompt acks — the done history-summary entry is the closest sibling and takes the history stanza and test/cli-history-result.test.ts only; anchors verified at 76e56bbe5 — helpTopic("prompt")'s eight brace lists measured via dist (the submit `{ command:"prompt", role, status:"queued" }`, five `{ position, role, status, preview }`, one `{ position, role, status }`, and the `{prompts}` list array), sayPromptOutcome's resolved `{ position, role, status, preview }` plus notBefore when a DeferralReply is given and its `{ position, role, status: "gone" }` emission, the bare `sayJson({ position, role: targetRole, status: "noChange" })`, the submit payload `{ command: "prompt", role: target, status: "queued" }` plus notBefore in src/inbox/prompt-commands.ts, helpTopic in src/cli/cli-help.ts, oneLine in test/helpers/oracles.js, and test/prompt-commands.test.ts's cmdPrompt import and its whole-object ack deepEquals)

**Needs review 2026-12-14 by feature: plan defect — the entry is wholly built and merged on main as f26bf7e3: test/prompt-commands.test.ts carries the keys-only check (promptAckFieldLists/assertPromptAckFields deepEqual the help's submit, mutation and editor/gone brace lists against the measured ack objects' keys in insertion order), f26bf7e3 is the only commit that introduces those symbols and it changes no src file, and PLANS-DONE.md already holds this entry with its "— done 2026-12-14 by the feature role" stamp; this ## Planned copy is a stale duplicate — at 219058f6 PLANS.md carried this heading twice (lines 12 and 42, the plan role's stale-worktree sync duplicating it) and the feature merge removed only the line-42 copy, leaving this one. The plan needs no rework — retire the duplicate from ## Planned.**

**Goal.** `tumwater help prompt`'s `--json` acknowledgement field lists are the contract a script reads — sayPromptOutcome's own doc comment says the ack exists "so a script can steer a list-wide position without parsing prose" — but no test ties them to the objects cmdPrompt actually emits. The behaviour tests deepEqual whole payloads, so a payload change fails them, yet nothing compares the help's brace lists to the emitted keys, the drift class the init/questions/bug/plan/backlog/history keys-only checks were built to stop; a field added to an ack without the help's list growing ships silent on the help side.

**Approach.** In test/prompt-commands.test.ts, beside the existing ack deepEqual tests, add a keys-only check importing helpTopic (../src/cli/cli-help.js) and oneLine (./helpers/oracles.js), the way test/help.test.ts's init/questions checks do. sayPromptOutcome and the submit payload are module-private, so — like the bug/plan entry's check, whose builders are measured through CLI runs — the ack objects are measured through cmdPrompt: run it with `--json` for a submit, a resolved cancel or edit, and a gone/noChange dequeue, on the file's existing queued-prompt and editor-stub fixtures, and Object.keys each parsed payload. Parse the help's three distinct ack brace lists out of oneLine(helpTopic("prompt")!) — the submit list, the `{ position, role, status, preview }` mutation list (the five cancel/top/bottom/edit forms carry it identically), and the `{ position, role, status }` editor/gone list; the `{prompts}` list array is not an ack and is skipped — split each on commas, and deepEqual against the measured keys in insertion order. The notBefore addition on the `--at` forms and the preview absence on gone/noChange stay described by the stanza's prose, not the base field list.

**Files touched.** test/prompt-commands.test.ts; src/cli/cli-help-text.ts only if a brace list needs amending to a clean comma list (the measured lists already are). No payload or CLI-behavior change; docs/cli.md needs no edit — the docs row-pin family is a separate surface; docs/invariants.md untouched — the change adds a pin, it changes no guarantee.

**Acceptance criteria.**

- A new check in test/prompt-commands.test.ts deepEquals the help's submit field list against Object.keys of the submit ack, the mutation field list against the resolved ack's keys, and the editor/gone field list against the gone ack's keys, in insertion order, and fails with the init check's drift-message shape naming the surface whose list moved.
- Given today's payloads it passes against the unamended help; a field added to an ack without the help's list growing fails it naming the extra key.
- `tumwater prompt --json`'s output is unchanged: the file's existing ack deepEqual tests pass unedited, and no src file changes unless a brace list is amended.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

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
