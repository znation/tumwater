# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Extend the keys-only field-list check to the `reclaim` command's `--json` payloads: deepEqual the two brace lists helpTopic("reclaim") carries — the dry run's `{ dryRun, idleReclaimHours, candidates }` and the real pass's `{command:"reclaim", status:...}` with the reclaimed variant's conditional `worktrees, freedGB, freeGB, durationMs` — against the measured payloads' keys in insertion order (planned 2026-12-14 by the plan role; independent — src/cli/cli-help-text.ts's reclaim stanza and test/cli-operator-commands.test.ts are the only files this entry touches and no other entry contends for either — ## Planned holds no other entry (the retire keys-only check built and archived as 0b277e0f1 the same day this entry was planned), and the keys-only family's landed entries (init/questions in test/help.test.ts, bug/plan in test/backlog-write-list.test.ts, backlog in test/backlog-render.test.ts, history summary in test/cli-history-result.test.ts, prompt in test/prompt-commands.test.ts, role in test/cli-operators-role.test.ts, notify --test in test/notify-test.test.ts, the six operator topics in test/cli-operator-commands.test.ts, diff in test/cli-diff.test.ts, reviews in test/cli-reviews.test.ts, quarantine in test/cli-quarantine.test.ts, logs in test/cli-logs.test.ts, retire in test/operator-retire.test.ts) each took their own file and topic — the done operator-acks entry took reset-counters, abort, restart, pause, resume and stop in test/cli-operator-commands.test.ts and never the reclaim topic — and a PLANS-DONE grep of the keys-only headings for "reclaim" finds no finished plan extending the check to the reclaim payloads — the done docs/cli.md Control-the-roles row-pin part 2/2 (test/docs-cli-control-actions.test.ts) reads the docs row's prose, which already names both reclaim payloads correctly, never the help topic's brace lists — anchors verified at 0b277e0f1, every anchor file unchanged since ff24f6deb — the one brace list today's helpTopic("reclaim") carries, inside the single `tumwater reclaim` stanza in src/cli/cli-help-text.ts: `{command:"reclaim", status:...}`, with the dry-run document's keys named nowhere in help — the emitters cmdReclaim's dry-run `sayJson({ dryRun: true, idleReclaimHours: idleHours, candidates })` and real-pass `sayJson(outcome.payload)` in src/cli/cli-operator-commands.ts, and the ReclaimAck literals `{command:"reclaim", status:"requested"}`, `{command:"reclaim", status:"nothing_to_reclaim"}` and the six-key `{command:"reclaim", status:"reclaimed", worktrees, freedGB, freeGB, durationMs}` in that order, built by runManualReclaimOutcome in src/operator/operator-intent.ts — the two amended lists verified by parsing the prescribed stanza text with the operator file's parseOperatorHelpList algorithm replicated in a scratch node run: the dry-run keys deepEqual the dry-run emitter's literal keys, the base list [command, status] deepEqual the requested and nothing_to_reclaim acks' keys, and the annotation-extended list deepEqual the reclaimed literal's six keys in insertion order — helpTopic in src/cli/cli-help.ts joining the single reclaim stanza, oneLine in test/helpers/oracles.ts, assertFieldListDrift in test/helpers/field-list-drift.ts, the operator file's operatorHelpLists/parseOperatorHelpList/operatorItemKey/assertOperatorAckFields helpers (the abort/stop conditional-annotation shape this entry's stanza amendment copies), its makeRepo/seedReclaimWorktree/markLive seeds and its seven existing reclaim tests, and test/help.test.ts's reclaim topic test whose synopsis and three-status assertions the amendment preserves)

**Goal.** The `reclaim` command's `--json` contract has three shapes — the dry-run document `{dryRun, idleReclaimHours, candidates}` (one row per idle candidate), the real pass's `requested` and `nothing_to_reclaim` acks `{command:"reclaim", status:...}`, and the `reclaimed` ack carrying `worktrees`, `freedGB`, `freeGB` and `durationMs` — but the help stanza names only the real pass's base list: the dry-run document's keys appear nowhere in help, and the reclaimed variant's four keys ride prose the family's parse never reads. docs/cli.md's Control-the-roles row already describes both payloads correctly (pinned by the done row-pin), so the help topic is the laggard surface, and nothing ties any help list to the emitted keys — the drift class the family's landed checks stop: a top-level key added to a reclaim payload without the stanza's list growing ships silent on the help side. The payload values stay pinned elsewhere — the operator file's whole-object `--json` deepEquals and test/cli-operators.test.ts's end-to-end dry-run and reclaimed pins — so the change is the missing tie plus the stanza's missing dry-run list, not a re-pinning of values.

**Approach.** Two parts, one entry. First amend the `tumwater reclaim` stanza in src/cli/cli-help-text.ts, splitting its `--json` clause into the two forms and leaving the synopsis line untouched. The dry-run clause gains the document's list — `cleans nothing (--json prints one { dryRun, idleReclaimHours, candidates } document, candidates one row per idle candidate)` — the row's keys staying unlisted per the family's row-list precedent (the operator entry skipped pause's and resume's `{role, status}` rows; reclaim's candidate rows stay pinned by test/cli-operators.test.ts's candidate tests and the docs row). The real pass's clause keeps `{command:"reclaim", status:...}` and the three-status prose, extended with the reclaimed variant's four keys as conditional annotations in the operator file's established shape — `worktrees (worktrees only for status "reclaimed")`, and likewise `freedGB`, `freeGB` and `durationMs`, each annotation's leading word the key it marks conditional — the abort entry's `roles (roles only for scope "roles")` pattern. The amended stanza body, in full:

```
  tumwater reclaim [--dry-run] [--json]
                                 Reclaim gitignored build outputs from every
                                 workspace; --dry-run lists each candidate with its idle age
                                 and ignored-path count and cleans nothing (--json prints one
                                 { dryRun, idleReclaimHours, candidates } document, candidates
                                 one row per idle candidate); --json on the real pass prints one
                                 {command:"reclaim", status:..., worktrees (worktrees only for
                                 status "reclaimed"), freedGB (freedGB only for status
                                 "reclaimed"), freeGB (freeGB only for status "reclaimed"),
                                 durationMs (durationMs only for status "reclaimed")}
                                 acknowledgement instead of the prose: "requested" (a live team
                                 does the cleaning), "reclaimed" (worktrees, freedGB, freeGB,
                                 durationMs), or "nothing_to_reclaim"
```

Then add one keys-only check to test/cli-operator-commands.test.ts beside the landed six-topics check, reusing that section's helpers as-is: `operatorHelpLists("reclaim", 2)` (its assert.ok fails loudly on a count other than two — a stanza rewording that breaks the extraction fails here, never passing silently), `parseOperatorHelpList`/`operatorItemKey` and `assertOperatorAckFields` (the shared assertFieldListDrift drift message naming the topic). helpTopic("reclaim") joins the single reclaim stanza, so `oneLine(helpTopic("reclaim")!)` carries exactly the two amended lists in clause order. Measure the payloads through cmdReclaim on the file's existing seeds, each on a fresh makeRepo root: the dry-run document via `cmdReclaim(root, ["--dry-run", "--json"])` on the seedReclaimWorktree seed the dry-run test uses; the base ack list (its keys minus the conditional annotations, the abort/stop pattern) against the `requested` ack from `cmdReclaim(root, ["--json"])` on a markLive root — the live-team seed the requests test uses — and against the `nothing_to_reclaim` ack from `cmdReclaim(root, ["--json"])` on a bare repo with no worktrees, the shape the file's no-worktrees test exercises; and the annotation-extended list (all six keys, the full-list comparison) against the `reclaimed` ack from `cmdReclaim(root, ["--json"])` on the seedReclaimWorktree seed with no live team — the in-process pass the file's cleaning test runs. DeepEqual each list against Object.keys of its measured payload in the emitters' insertion order, in stanza order. A differing key fails with the drift message naming reclaim and the surface whose list moved. No src behavior change: cmdReclaim's two sayJson sites and runManualReclaimOutcome's ReclaimAck literals are untouched and every `--json` output stays byte-identical.

**Files touched.** src/cli/cli-help-text.ts (the `tumwater reclaim` stanza's `--json` clauses) and test/cli-operator-commands.test.ts (the check and its four measurements). No docs/cli.md edit — the row already names both payloads and is pinned by the done row-pin — no docs/invariants.md edit: the amendment changes help prose, not a behavior guarantee (INV-A4 binds the config stanza's example list, not reclaim), and the check is a test-only pin. No test/cli-operators.test.ts edit — its dry-run and reclaimed value pins measure the other file's seam and stay untouched.

**Acceptance criteria.**

- The amended `tumwater reclaim` stanza carries exactly two brace lists — the dry run's `{ dryRun, idleReclaimHours, candidates }` and the real pass's `{command:"reclaim", status:..., worktrees (worktrees only for status "reclaimed"), freedGB (freedGB only for status "reclaimed"), freeGB (freeGB only for status "reclaimed"), durationMs (durationMs only for status "reclaimed")}` — keeps naming the three statuses, and leaves the synopsis line `tumwater reclaim [--dry-run] [--json]` unchanged.
- A new check in test/cli-operator-commands.test.ts deepEquals the dry-run list against the measured `--dry-run --json` document's keys, the base list against the measured `requested` and `nothing_to_reclaim` acks' keys, and the annotation-extended list against the measured `reclaimed` ack's keys — all in the emitters' insertion order — and fails with the assertFieldListDrift drift message naming reclaim.
- Given today's payloads and the amended stanza it passes; a top-level key added to any of the three shapes without its list growing fails it naming the extra key — the feature run simulates the drift once (a temporary extra key), sees the failure, and reverts it, leaving the source byte-identical.
- A stanza rewording that leaves a brace-list count other than two in the topic fails the check loudly (operatorHelpLists' assert.ok) rather than passing silently.
- The commands' `--json` output is unchanged: the file's seven existing reclaim tests ("cmdReclaim with no team cleans ignored files in-process", "cmdReclaim --dry-run lists candidates and deletes nothing", "cmdReclaim with a live team drops the reclaim marker instead of cleaning", "cmdReclaim on a repo with no worktrees reports nothing to reclaim in both modes", "cmdReclaim --dry-run reports plural paths, pending resumes and fresh worktrees", "cmdReclaim --json with no worktrees reports nothing_to_reclaim as exactly two fields" and "cmdReclaim --json with a live team requests the marker and leaves the worktree for the team") pass unedited, help.test.ts's "reclaim help shows [--dry-run] [--json] and the three acknowledgement statuses" passes against the amended stanza, and no file outside the two named changes.
- test/cli-operator-commands.test.ts passes through the project's runner offline, and the gate's affected-tests mapping picks up the change.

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
