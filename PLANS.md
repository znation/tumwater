# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the keys-only field-list check to the `notify --test` command's `--json` acknowledgement family: deepEqual the one brace list helpTopic("notify") carries — `{ "command", "status", "exitCode", "timedOut" }` — against the ack object cmdNotify emits, in insertion order (planned 2026-12-14 by the plan role; independent — test/notify-test.test.ts is the only file this entry touches besides PLANS.md itself, and no stanza-text or src change is needed because the list is accurate today — the keys-only family's prompt and role entries merged and built earlier today (f26bf7e3 took test/prompt-commands.test.ts and the prompt stanza, 89f4552a took test/cli-operators-role.test.ts and the role stanza), the family's other landed entries each took their own file (test/help.test.ts, test/backlog-write-list.test.ts, test/backlog-render.test.ts, test/cli-history-result.test.ts), and a PLANS-DONE grep for "keys-only", "field list" and "field-list" filtered to "notify" finds no finished plan extending the check to the notify ack — the done Configure-row doc pin (test/docs-cli-configure.test.ts) and the done notify --test --json feature entry are the closest siblings and take the docs/cli.md row and the ack's own behavior tests, never the help-topic check — anchors verified at 89f4552aa — the notify files byte-identical from 9ea284a37 — the single brace list in helpTopic("notify") measured via dist, the only list the stanza carries and the family's first quoted-key form (`{ "command", "status", "exitCode", "timedOut" }` — comma-separated, each key double-quoted, the check normalizes by stripping the quotes and whitespace, so no stanza amendment is needed), the ack emitter cmdNotify in src/events/notify-test.ts (sayJson({ command: "notify", status: passed-or-failed, exitCode: number-or-null, timedOut: boolean }) — insertion order command, status, exitCode, timedOut; the not_configured branch fails before any JSON, and the timeout outcome carries the same four keys with exitCode null and timedOut true), the whole-object ack deepEquals that behavior-pin the family today ("notify --test --json answers the recorder hook's pass as one object, recording the same event" with { command: "notify", status: "passed", exitCode: 0, timedOut: false }, its failing-chatty-hook twin with exitCode: 3, and its timeout twin with exitCode: null and timedOut: true, all in test/notify-test.test.ts), the file's initializedRepo, cli, setConfigKey and recorderCommand fixtures the check measures through, helpTopic in src/cli/cli-help.ts, and oneLine in test/helpers/oracles.ts imported as ./helpers/oracles.js)

**Goal.** `tumwater help notify`'s `--json` acknowledgement field list is the contract a script reads — cmdNotify's own doc comment says the run "answers as one `{command, status, exitCode, timedOut}` object instead of prose" — but no test ties it to the ack object cmdNotify actually emits. The behaviour tests deepEqual whole payloads, so a payload change fails them, yet nothing compares the help's brace list to the emitted keys, the drift class the init/questions, bug/plan, backlog, history-summary, prompt and role keys-only checks were built to stop; a top-level key added to or renamed in the ack without the help's list growing ships silent on the help side. The notify --test ack is the last small family member still unpinned help-side: its list is accurate today (read against cmdNotify's sayJson call — the four keys in the documented order), and the config set/unset/edit acks are the only family left, described in prose rather than brace lists, so a keys check there needs a stanza amendment first — a separate entry.

**Approach.** In test/notify-test.test.ts, beside the existing ack deepEqual tests, add a keys-only check importing helpTopic (../src/cli/cli-help.js) and oneLine (./helpers/oracles.js), the way the family's other checks do. cmdNotify is the command's own entry, so the ack is measured through the CLI: run `cli(repo, "notify", "--test", "--json")` on the file's existing configured-hook fixture (the recorder hook the pass case seeds with setConfigKey), parse stdout and Object.keys the payload. Parse the stanza's single brace list out of oneLine(helpTopic("notify")!) — the quoted-key form `{ "command", "status", "exitCode", "timedOut" }` — with assert.ok the brace-list regex matches exactly one list (a stanza rewording that breaks the extraction fails loudly, never passing silently), strip each comma-separated key's double quotes and surrounding whitespace, and deepEqual the result against the measured keys in insertion order. The failed and timeout acks carry the same four keys in the same order — the file's whole-object deepEquals already pin them exactly — so one measured ack pins the list; the not_configured refusal emits no JSON and is not an ack. A differing key fails with the init check's drift-message shape naming the surface whose list moved.

**Files touched.** test/notify-test.test.ts only. No src change, no stanza-text edit (the quoted-key form parses as-is once the check normalizes it), docs/cli.md needs no edit — the Configure-row doc pin is a separate surface and already merged — docs/invariants.md untouched: the change adds a pin, it changes no guarantee.

**Acceptance criteria.**

- A new check in test/notify-test.test.ts deepEquals the help's normalized brace list against Object.keys of the measured `notify --test --json` ack in insertion order — command, status, exitCode, timedOut — and fails with the init check's drift-message shape naming the surface whose list moved.
- Given today's payload it passes against the unamended help; a top-level key added to cmdNotify's sayJson object without the help's list growing fails it naming the extra key — the feature run simulates the drift once (a temporary extra key), sees the failure, and reverts it, leaving the source byte-identical.
- The brace-list parse is the one stated: exactly one match or the check fails loudly (assert.ok), a stanza rewording that breaks the extraction fails instead of passing silently, and a normalized list missing a real key fails.
- `tumwater notify --test --json`'s output is unchanged: the file's existing ack deepEqual tests pass unedited, and no src file changes.
- test/notify-test.test.ts passes through the project's runner offline, and the gate's affected-tests mapping picks up the change.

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
