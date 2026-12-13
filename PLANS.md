# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Pin docs/cli.md's "See a role's pending change" table row's machine-checkable claims — the unmerged-commits-with-committer-age-beside-the-subject-and-patch plus staged-and-unstaged-edits view, the `--stat` per-file summary swap, the `--path` filter with its `no pending change to <path> for <id>` miss sentence, the comma-list order and blank-line separator, the `{mainBranch, roles}` json shape with each commit's `committedAt` epoch-ms field, the no-`--role` one-line-per-holding-role roster, the `-f/--follow` repaint cadence, parent-exit and `--json` refusal, and the `--overlaps` shared-file list with its base-id-includes-instances `--role` filter, `--path` scoping and `{mainBranch, state, overlaps}` json — to the code that emits them, in a new test/docs-cli-diff.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the two waiting `## Planned` entries take docs/cli.md's "Watch one role" and "Answer open questions" table rows plus new test/docs-cli-role.test.ts and test/docs-cli-questions.test.ts, so this entry takes a third row of the same table and a third new test file, and entries editing different lines of the same table cannot conflict at merge; the just-merged cli.md pins took the Start-the-team fenced block (test/docs-cli-start.test.ts) and the Scripting-the-writes section (test/docs-cli-scripting.test.ts), and no pending change adds or edits a `## Planned` entry; no done entry pins this row — the PLANS-DONE grep for "See a role's pending change" and for a diff-row parity pin finds only the feature entries that added the `--path`/`--overlaps`/`--stat`/`--json` claims and doc-edit prose, never a parity test; test/cli-doc.test.ts pins the command names and flags doc-wide against `tumwater help` and holds no row-specific diff assertion — its grep for `diff` finds none — and test/cli-diff.test.ts and test/cli-diff-follow.test.ts pin the command's behavior without reading the doc, so this entry reads the row and measures each claim against the emitting code, the family's pattern; anchors verified at 798f3fe09 — `cmdDiff` in src/cli/cli-query-commands.ts (the flag set `ROLE_FLAG`/`JSON_FLAG`/`STAT_FLAG`/`OVERLAPS_FLAG`/`DIFF_PATH_FLAG`/`FOLLOW_FLAG` behind `rejectUnknownArgs`, `parseFollowFlag(args, "diff --json")`, `followView` with `FollowViewSeams`, and the comments naming the team-roster and comma-list-order rules), src/change/change-data.ts (`collectTeamChanges`/`collectRoleChanges`/`collectRoleChange`/`collectChangeOverlaps` with the `{ mainBranch, roles }` payload constructions, the staged-and-unstaged `git diff HEAD` patch comment, `parseLog`'s `committedAt = sec * 1000`, `fileOverlaps`, `scopeChangeOverlaps` filtering via `roleInScope` in src/roles/runner-ids.ts with its base-id-takes-instances comment, and `scopeChangeOverlapsToPath`), src/change/change-render.ts (`renderTeamChange`/`renderRoleChange`/`renderRoleChanges`/`renderChangeOverlaps`, the private `ageSuffix` beside the subject, and the `no pending change to ${view.path} for ${view.role}` sentence), src/follow.ts (`FOLLOW_VIEW_INTERVAL_MS = 2000`, `followUntilParentGone`, and `followView`'s parent-death rule the `status -f` and `logs -f` loops share), test/follow.test.ts pinning the helper's seams, and the help twin at src/cli/cli-help-text.ts's diff stanza naming the same flags and both json shapes) — eligible

**Goal.** Make docs/cli.md's "See a role's pending change" row's machine-checkable claims
machine-checked, the way the Start-the-team block pin and the Scripting-the-writes pin did, so a
renamed json field, a reworded miss sentence, a changed overlaps-filter rule or a changed follow
cadence breaks a test instead of drifting the doc.

**Approach.** Add test/docs-cli-diff.test.ts following the pattern test/docs-cli-start.test.ts
uses: read docs/cli.md, slice the "See a role's pending change" row out of the "Watch, check,
steer, control, audit" table, and measure each machine-checkable claim against the code that
emits it, with fixture repos in the shape test/cli-diff.test.ts's fixtures use — every expected
value derived from the fixture's own inputs (the commit's git timestamp times 1000, the staged
and unstaged paths, the role list, the overlap set), never from what the command printed. Claims
to measure: (1) the per-role view names each unmerged commit with its committer age beside the
subject (`ageSuffix` reached through `renderRoleChange`, src/change/change-render.ts) and carries
the patch plus the worktree's staged and unstaged edits (`git diff HEAD`, per
src/change/change-data.ts's patch comment); (2) `--stat` swaps each patch for its per-file
`git diff --stat` summary; (3) `--path` keeps only the commits, patch and uncommitted edits under
that repo-relative file or directory, and a path with nothing pending prints exactly the
`no pending change to ${view.path} for ${view.role}` sentence change-render.ts builds; (4) a
comma list prints each listed role's view in the listed order separated by a blank line; (5)
`--json` is `{mainBranch, roles}` with one payload per listed role, `--stat` applying to every
one, and each commit carrying `committedAt` epoch-ms when its committer time is readable
(`parseLog`'s `sec * 1000`); (6) without `--role`, one line per role holding pending work, and
`--json` prints the roster payload; (7) `-f/--follow` refuses `--json` (`parseFollowFlag(args,
"diff --json")`), repaints on the `FOLLOW_VIEW_INTERVAL_MS = 2000` cadence ("every couple of
seconds") and ends with its parent's death via the `followUntilParentGone`/`followView` rule the
`status -f` and `logs -f` loops share — drive it through the `FollowViewSeams` seams as
test/cli-diff-follow.test.ts and test/follow.test.ts do, never spawning a real process tree; (8)
`--overlaps` lists each file two or more roles' pending changes touch, one line per path naming
those roles, its `--role` keeps only the files a listed role holds via `roleInScope` (src/roles/
runner-ids.ts — a base id includes its instances) while each overlap still names every holder
(`scopeChangeOverlaps`), its `--path` keeps the files at or under that path
(`scopeChangeOverlapsToPath`) and composes with `--role`, and its `--json` is
`{mainBranch, state, overlaps}`. Correct any claim the measurement finds drifted — the code being
the contract — in the doc's body text only. Do not re-pin the command names, flags or caps
test/cli-doc.test.ts checks doc-wide, or the behavior test/cli-diff.test.ts and
test/cli-diff-follow.test.ts already assert.

**Files touched.** A new test/docs-cli-diff.test.ts; docs/cli.md's diff row only where a claim
measures as drifted. Every emitter the row names is already exported (`collectTeamChanges`/
`collectRoleChanges`/`collectRoleChange`/`collectChangeOverlaps`/`fileOverlaps`/
`scopeChangeOverlaps`/`scopeChangeOverlapsToPath` in src/change/change-data.ts, the four `render*`
functions in src/change/change-render.ts, `cmdDiff` in src/cli/cli-query-commands.ts,
`followView`/`FollowViewSeams` in src/follow.ts), so no export keyword is expected; add at most
one only if a measurement finds a private seam the test needs. No behavior change, so no behavior
test moves.

**Acceptance criteria.**

- `npm test -- docs-cli-diff.test.ts` passes offline: every claim the row names is asserted
  against the code — renaming or dropping a json field (`mainBranch`, `roles`, `committedAt`,
  `state`, `overlaps`), rewording the `no pending change to … for …` sentence, changing the
  base-id-includes-instances overlaps rule, or changing the follow cadence or `--json` refusal
  makes this test fail, naming the row's claim.
- Every expected value comes from the fixture's own inputs (the commit timestamp times 1000, the
  staged and unstaged paths, the role list, the overlap set), never from what the command printed.
- The row's flag list (`--role`, `--stat`, `--path`, `--overlaps`, `-f/--follow`, `--json`)
  matches `cmdDiff`'s `rejectUnknownArgs` flag set and src/cli/cli-help-text.ts's diff stanza, or
  the drifted side is corrected.
- docs/cli.md changes only in drifted claims on this row; the "Watch one role" and "Answer open
  questions" rows, every other row and file, and docs/invariants.md are untouched — no invariant
  binds the diff/change surfaces, and the entry adds a pin test only.

### Pin docs/cli.md's "Speak the team to Paseo" table row's machine-checkable claims — ACP v1 on stdin/stdout as one JSON-RPC message per line, opening any checkout (a linked worktree just as readily as the main checkout) and an uninitialized one too with the not-initialized message pointing at `tumwater init`, `/help` listing what works inside a session, the timeline feed's three levels (`quiet` = team state changes and budget/question alerts, `merges` the default = merges, problem runs and director runs, `all` = every run as its own card) switched live through `session/set_config_option`, the `send to` option routing a plain message to the director by default or any role enabled in the checkout's `tumwater.json`, the follow starting at the event log's end with no history replay, a burst of more than 20 updates per 10 s folding into one "N more events — /status" message, taking no flags and needing no ready repo, stdout carrying only JSON-RPC with stray writes redirected to stderr, and closing stdin exiting 0 — to the code that emits them, in a new test/docs-cli-acp.test.ts, and correct any claim the measurement finds drifted (planned 2026-12-13 by the plan role; no other entry contends for any file this entry touches — the three waiting `## Planned` entries take docs/cli.md's "Watch one role", "Answer open questions" and "See a role's pending change" rows plus new test/docs-cli-role.test.ts, test/docs-cli-questions.test.ts and test/docs-cli-diff.test.ts, so this entry takes a fourth row of the same table and a fourth new test file, and entries editing different lines of the same table cannot conflict at merge; no done entry pins this row — the PLANS-DONE grep for "Speak the team to Paseo", "docs-cli-acp" and "acp row" finds no entry; the 14 test/acp-*.test.ts files pin behavior through test/helpers/acp-client.ts without reading docs/cli.md — a grep for `cli.md` across them finds none — test/cli-doc.test.ts holds no acp, feed or send-to assertion, test/docs-paseo.test.ts pins docs/paseo.md not this row, and no invariant names the acp surface — a grep for `acp` in docs/invariants.md finds no line; anchors verified at e3b28fd9c — `runAcp` in src/acp/acp-command.ts (the stdout guard redirecting stray writes to stderr, its "Takes no flags" doc comment, the stdin end/close → `process.exit(0)` path), `rejectUnknownArgs("acp", args, [])` at src/cli.ts's acp dispatch, the `FeedLevel`/`FEED_LEVELS`/`isFeedLevel` types, the burst fold and its frozen-clock seam, and the feed's header comment in src/acp/acp-feed.ts (`FEED_BURST_MAX = 20`, `FEED_BURST_WINDOW_MS = 10_000`, the "N more events — /status" message, the follow seeding at the log's end via src/files/tail.ts's `followFile`), the `feed` select option (`merges` default) and the `SEND_TO_OPTION_ID = "send_to"` picker offering director first then the checkout's enabled roles live in src/acp/acp-config-options.ts, the `session/set_config_option` handler applying either option and the uninitialized-checkout message in src/acp/acp-server-handlers.ts, the `helpText` listing and the uninitialized session's help/init/status offering in src/acp/acp-commands.ts, the linked-worktree commonGitDir resolution in src/acp/acp-session-open.ts, the no-history-replay rule in src/acp/acp-catch-up.ts, the prompt-turn queue routing in src/acp/acp-turn.ts, the JSON-RPC line protocol in src/acp/acp-rpc.ts, and the help twin at src/cli/cli-help-text.ts's acp stanza) — eligible

**Goal.** Make docs/cli.md's "Speak the team to Paseo" row's machine-checkable claims machine-checked, the way the Start-the-team block pin and the diff-row pin did, so a changed feed level, a changed burst cap, a changed send-to routing rule, a removed stdout guard or a changed stdin-exit rule breaks a test instead of drifting the doc.

**Approach.** Add test/docs-cli-acp.test.ts following the pattern test/docs-cli-start.test.ts uses: read docs/cli.md, slice the "Speak the team to Paseo" row out of the "Watch, check, steer, control, audit" table, and measure each machine-checkable claim against the code that emits it — session-level claims driven through the in-process seams test/helpers/acp-client.ts and the acp-* tests use, with fixture checkouts in the shape test/acp-session-open.test.ts's fixtures use — every expected value derived from the fixture's own inputs (the fixture's enabled roles, the event log's own stamps, the frozen burst clock), never from what the server printed. Claims to measure: (1) ACP v1 on stdin/stdout, one JSON-RPC message per line (src/acp/acp-rpc.ts); (2) opens any checkout — a linked worktree resolving through the same commonGitDir path as the main checkout (src/acp/acp-session-open.ts) — and an uninitialized one too, answering the not-initialized message that points at `tumwater init` (src/acp/acp-server-handlers.ts), needing no ready repo; (3) inside a session `/help` lists what works, an uninitialized session offering only help/init/status (src/acp/acp-commands.ts's `helpText` and its offering rule); (4) the timeline feed's levels — team state changes and budget/question alerts at `quiet`, merges, problem runs and director runs at `merges` (the default), every run as its own card at `all` — per `FeedLevel`/`FEED_LEVELS` and the level gating in src/acp/acp-feed.ts, the `feed` select option carrying the same three values with `merges` the default (src/acp/acp-config-options.ts); (5) the `feed` option switches live through `session/set_config_option` (the handler in src/acp/acp-server-handlers.ts applying the option's value); (6) the `send to` option (`SEND_TO_OPTION_ID = "send_to"`) picks whose queue a plain message follows — director first, then any role enabled in the checkout's tumwater.json, the choices following the file live (`sendToRoleIds`) — and the message routes to that role's queue (src/acp/acp-turn.ts's turn inputs, which default to the director); (7) the follow starts at the event log's end with no history replay (src/acp/acp-catch-up.ts's no-replay rule and the feed's header comment); (8) a burst of more than 20 updates per 10 s folds into one "N more events — /status" message — `FEED_BURST_MAX = 20`, `FEED_BURST_WINDOW_MS = 10_000` and the fold message in src/acp/acp-feed.ts, driven through its frozen-clock seam; (9) the command takes no flags — `rejectUnknownArgs("acp", args, [])` at src/cli.ts's acp dispatch — and `--help` is answered by the dispatcher's topic path, not the server (the doc comment at `runAcp`, src/acp/acp-command.ts); (10) stdout carries only JSON-RPC with every stray write redirected to stderr (the guard `runAcp` installs, src/acp/acp-command.ts); (11) closing stdin exits 0 (the stdin end/close → `process.exit(0)` path, src/acp/acp-command.ts). Correct any claim the measurement finds drifted — the code being the contract — in the doc's body text only. Do not re-pin the command names or flags test/cli-doc.test.ts checks doc-wide or the help twin's acp line, or the behavior the 14 test/acp-*.test.ts files already assert (feed delivery, send-to routing, reattach catch-up, cards, images, turn handling).

**Files touched.** A new test/docs-cli-acp.test.ts; docs/cli.md's acp row only where a claim measures as drifted. Every emitter the row names is already exported (`FeedLevel`/`FEED_LEVELS`/`isFeedLevel`/`FEED_BURST_MAX`/`FEED_BURST_WINDOW_MS` in src/acp/acp-feed.ts, the option definitions and `sendToRoleIds` in src/acp/acp-config-options.ts, `helpText` in src/acp/acp-commands.ts, `runAcp` in src/acp/acp-command.ts), so no export keyword is expected; add at most one only if a measurement finds a private seam the test needs. No behavior change, so no behavior test moves.

**Acceptance criteria.**

- `npm test -- docs-cli-acp.test.ts` passes offline: every claim the row names is asserted against the code — renaming or dropping a feed level, changing `FEED_BURST_MAX`/`FEED_BURST_WINDOW_MS`, changing the send-to default or its live-follow rule, removing the stdout guard, or changing the stdin-exit rule makes this test fail, naming the row's claim.
- Every expected value comes from the fixture's own inputs (the fixture checkout's enabled roles, the event log's own stamps, the frozen burst clock), never from what the server printed.
- The row's no-flags claim matches the dispatcher's `rejectUnknownArgs("acp", args, [])` and src/cli/cli-help-text.ts's acp stanza, or the drifted side is corrected.
- docs/cli.md changes only in drifted claims on this row; the "Watch one role", "Answer open questions" and "See a role's pending change" rows, every other row and file, and docs/invariants.md are untouched — no invariant names the acp surface — and the entry adds a pin test only.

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
