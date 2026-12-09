# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Wake the director when the issues mirror queues an issue prompt, so mirroring starts at the first eligible poll instead of waiting out the self-requeue interval clock (planned 2026-12-08 by the director role from a user request; independent of the two in-flight docs-pinning entries — no shared files)

User request 2026-12-08: the GUI banner "GitHub issues are waiting to be mirrored" tells the
operator the team is waiting; instead of telling, kick the director off immediately once an
issue prompt is queued.

Goal: when `queueOneIssue` (src/github/issue-scan.ts) submits the composed issue prompt with
`submitRolePrompt`, the director runs at the first poll it is eligible — no deferral to the
clock a just-ended run scheduled.

Why it waits today: the mirror prompt is stamped when the orchestrator enqueues it, which is
often while a director run is in flight. After that run ends, every deliverable prompt is
stamped at or before `lastRunEndedAt`, so `skipRunner`'s `allDeliverablesPredateLastRun`
(src/scheduling/skip.ts) sets `inboxSelfRequeued`, and `directorGate`'s
`inboxSelfRequeued` arm (src/scheduling/scheduling.ts) defers the inbox to
`dueOnMinInterval` — `now >= s.nextRunAt`, where `nextRunAt` is whatever the just-ended run's
outcome scheduled (a min-interval or an advanced backoff step, possibly minutes out). The
self-requeue gate exists to stop a director's own `requeueUnfulfilled` prompt re-firing at the
~2 s poll cadence; a mirror prompt the orchestrator queued is not that case, but it is
classified as it.

Approach: in `queueOneIssue`, immediately after `submitRolePrompt`, request a director wake via
the existing operator-intent seam `requestWake(root, [DIRECTOR_ROLE])` (src/operator/operator-
intent.ts — the same call `submitRolePromptAndWake` composes). The wake marker is consumed
within the same poll (`consumeWakeRequest` runs after `pollGithubIssues` in
src/orchestrator/orchestrator-poll.ts): `RoleRunner.wake` applies `clearBackoff` (backoff 0,
`nextRunAt = now`, `wokenAt = now`, src/scheduling/backoff.ts), so `dueOnMinInterval` admits the
prompt on the very next eligibility check even under `inboxSelfRequeued`. When a director run is
in flight, the marker is consumed mid-run and `restoreMidRunWake` (src/scheduling/backoff.ts,
called by the run's end-save in src/run/run-apply.ts) re-applies the demand after
`applyRunOutcome` re-stamps `lastRunEndedAt` — so the mirror prompt runs at the first poll after
the run ends. Offline (no team running), `requestWakeOutcome`'s offline arm clears the state
file's backoff the same way.

Constraints the plan holds:
- The one-issue-prompt-at-a-time queue (decision 5) is unchanged: `nextIssuePrompt` still
  returns null while a queued prompt opens `GitHub issue #`; the second waiting issue is
  offered — and woken — on a later poll once the first settles.
- The `ownPinDraining` hold (src/scheduling/skip.ts) stands: a wake does not admit a
  promptless recovery run while the director's own change drains; the drain ends first, then
  the inbox arm runs.
- The wake event's wording stays: `applyWakeMarker` logs `reason: "operator"` for every wake;
  this run accepts that for mirror wakes rather than widening the reason vocabulary.
- src/ui/team-alert-status.ts (the banner) is untouched — the banner stays true until the
  director actually starts mirroring; it just stops describing a long wait.

Files touched: src/github/issue-scan.ts (`queueOneIssue` and the `pollGithubIssues` doc
comment's "offer the next unmirrored issue" sentence, to name the wake); test/github-issue-
queue.test.ts (or a new focused test file if that suite's shape does not fit); docs/invariants.md
only if the GitHub issues mirror section's pinned statements (the INV-DE block) disagree with
the wake — extend rather than reword if so.

Acceptance criteria:
- After `queueOneIssue` enqueues an issue, a wake request for the director is on disk (or,
  offline, the director's state carries `wokenAt`/cleared backoff): a test that enqueues via
  `queueOneIssue` against a fake config and asserts the wake lands.
- A scheduling-level test pins the behavior change: with an inbox prompt stamped at or before
  `lastRunEndedAt` (`inboxSelfRequeued` true) and the wake applied (`nextRunAt` now),
  `isEligible` returns `{ run: true, reason: "inbox" }`; without the wake it still defers to
  `dueOnMinInterval` (the self-requeue hot-loop guard itself is unchanged).
- A test pins the mid-run case: a wake consumed while `wokenAt > lastRunStartedAt` is restored
  by `restoreMidRunWake` at the run's end-save so the mirror prompt is due next poll; a cut-off
  outcome's `resumePending` still does not restore (already pinned behavior, not regressed).
- `nextIssuePrompt`'s one-prompt rule and the declined/fixed/hold gates are unedited; their
  existing tests pass unchanged.
- The project's check (`npm run test`) is green.

### Re-route an issue the mirror already mirrored when its GitHub copy changes afterwards — an edit or a new comment sets the issue back in the queue instead of leaving the mirroring entry stale (planned 2026-12-08 by the director role from a user request; independent of the in-flight wake and docs-pinning entries — no shared files beyond the GitHub-mirror tests)

User request 2026-12-08: "Do GitHub issues that are mirrored take into account edits after the
fact, or further comments/replies on the issue? They should." Today they do not: once a
`### ` heading carries `mirrors GitHub issue #<n>`, `nextIssuePrompt`
(src/github/issue-queue.ts) skips the issue on every poll (`if (mirrors.has(row.number) &&
!isReopened(ledger, row)) continue;`), so a later edit or comment on the GitHub issue never
reaches the director and the mirroring entry can drift silently from what the thread now says.
The only change signals that exist today are `isDeclinedHold` (a declined issue offered again
once its `updatedAt` differs) and `isReopened` (tied to a `closed` record). A mirrored issue has
neither.

Goal: the scan records, per mirrored issue, the `updatedAt` it was mirrored at; a later `updatedAt`
change on GitHub's copy (which covers a body/title edit and a new comment alike — GitHub bumps
`updated_at` on both) makes the issue due again in the queue, with a prompt that says the thread
moved since mirroring so the director updates the existing entry in place rather than mirroring
the issue a second time.

Approach:
- Ledger (src/github/github-issues-state.ts): add an optional field
  `mirrored?: Record<string, { updatedAt: string; at: number }>` — the issue's `updatedAt` as of
  the scan that first observed it mirrored, and when that scan ran. Add a predicate
  `isMirroredChanged(ledger, row)`: the row is mirrored, a `mirrored` record exists for it, and
  `record.updatedAt !== row.updatedAt` (exact string equality, the same comparison rule
  `isDeclinedHold` uses — a mismatch fails open toward offering, never toward hiding). Absent
  record or equal strings: not changed. Also read the predicate in `githubIssuesSummary` so a
  changed-mirrored issue counts in the `unmirrored` fold the banner and status read (the fold's
  doc comment names the new condition).
- Scan (src/github/issue-scan.ts, `scanGithubIssues`): inside the ledger rewrite, for each listed
  open trusted row that is mirrored, write `mirrored[<n>] = { updatedAt: row.updatedAt, at: now }
  ` only when no record exists yet or the existing record's `updatedAt` equals the row's previous
  one from `previous` — i.e. the baseline moves forward only while the issue is quiet, so an edit
  that lands before the scan sees the mirror still baselines at the edited state rather than
  silently absorbing silent drift. A row whose `updatedAt` differs from the recorded baseline is
  left alone: the record stays at the mirrored state until the queue re-offers and the director's
  next run merges an updated entry, at which point the quiet scan re-baselines. Drop the record
  when the issue leaves the open list (it rides the same spot as the `closedRows` reopen filter).
- Queue (src/github/issue-queue.ts, `nextIssuePrompt`): the mirror skip becomes
  `if (mirrors.has(row.number) && !isReopened(ledger, row) && !isMirroredChanged(ledger, row))
  continue;` — the changed-mirrored issue then falls through the existing queued-hold, declined
  and fixed gates untouched (a `fixedIn` record still settles it permanently, and the 24 h hold
  still applies to a re-offer that already happened). In `composePrompt`, when
  `isMirroredChanged` holds, extend the preamble: `... and its backlog entry mirrors it, but the
  issue was edited or commented on afterwards (<updatedAt>)` — and the fixed ask already routes
  "if an existing entry already covers it, add that phrase to the entry instead", which is the
  right instruction for this case; no ask change needed.
- `queueOneIssue` is unedited: its `queued[<n>]` record (with the `updatedAt` it saw) already
  governs the re-offer hold, and `restoreIssueTimedHold`'s double-mirror guard stands — the
  re-offer only fires after the baseline scan observed the merged mirror.

Edge cases the plan holds:
- A `mirrored` record for an issue that stops being mirrored (entry retired) simply stops being
  read — `mirrors.has` is false — and the record drops with the row when it leaves the open list.
- Untrusted issues keep never being offered (the `row.trusted` gate is ahead of the mirror skip).
- The `retiredOnly` ledger list and the close pass (src/github/issue-close.ts) are unedited.

Files touched: src/github/github-issues-state.ts (`GithubIssuesLedger.mirrored`,
`isMirroredChanged`, the `unmirrored` fold), src/github/issue-scan.ts (`scanGithubIssues` baseline
recording), src/github/issue-queue.ts (`nextIssuePrompt` skip, `composePrompt` preamble),
test/github-issues-state.test.ts, test/github-issue-scan.test.ts, test/github-issue-queue.test.ts
(new cases), docs/steering.md (the mirror paragraph — one added sentence: a mirrored issue whose
GitHub copy is later edited or commented on goes back to the director to update its entry),
docs/invariants.md (extend the INV-DE block's guarantee text with the changed-mirrored re-offer,
and its Binds/Pinned-by lists).

Acceptance criteria:
- State test: `isMirroredChanged` is false with no record, true on a differing `updatedAt`, false
  on an equal one; the `unmirrored` fold counts a changed-mirrored trusted issue and not an
  unchanged one.
- Scan test: a scan that first sees an issue mirrored writes the `mirrored` baseline; a later scan
  with a changed `updatedAt` keeps the baseline; a quiet scan re-baselines after the mismatch has
  been settled; an issue leaving the open list drops its record.
- Queue test: a mirrored issue with a changed baseline is offered again past the mirror skip, while
  an unchanged mirrored issue is still skipped; the composed prompt's preamble names the
  edit/comment; the existing declined/fixed/hold tests pass unchanged.
- docs/invariants.md's INV-DE block and docs/steering.md's mirror paragraph state the new
  behavior.
- The project's check (`npm run test`) is green.

### Pin docs/steering.md's remaining prose claims to the shipped code — the `[blocked: with the director]` marker, `githubIssues.close`'s default-on gate, the issue trust rule, the closed-upstream ledger rows and header count, the dashboard port, and `tumwater land`'s exit-1 refusal (planned 2026-12-08 by the plan role; independent of the two waiting mirror entries — no shared files: it extends test/docs-steering.test.ts, which neither names, and reads docs/steering.md without editing it)

**Goal.** test/docs-steering.test.ts pins the guide's CLI surface (commands, flags, merge-error
strings, `githubIssues` keys), but six prose claims about shipped behaviour go unchecked, and if
any drifts the operator's primary guide misleads silently: the `[blocked: with the director]` hold
marker ("What the director is for"), "`githubIssues.close` is on (the default)" ("Naming the
GitHub issue"), the trust rule ("its author is the repo's owner, a member, or a listed
collaborator, or it carries the configured `githubIssues.mirrorLabel`"), the lost-issue ledger
record ("`tumwater issues` lists those rows last, under a `closed upstream` count in the header,
and ages them by when the mirror last saw them open"), the dashboard address
http://127.0.0.1:7180 ("Day to day"), and `tumwater land` "refusing (exit 1) a code conflict"
("Getting your own edit onto main").

**Approach.** Extend test/docs-steering.test.ts with checks that reuse the file's existing
`collapse` helper and the merge-error test's two-sided pattern: first assert the guide still
quotes the claim (a stale-doc guard naming the removed phrase), then assert the code still holds
it. No src change. Model the port check on test/docs-readme-prose.test.ts, which already imports
`DEFAULT_DASHBOARD_PORT` from src/gui/gui-command.ts.

- Hold marker: assert the guide contains `[blocked: with the director]` and the same literal
  appears in src/backlog/backlog-eligibility.ts (the `hold === "with-director"` branch that
  renders the marker).
- close default: assert the guide states `githubIssues.close` is on "(the default)" and
  src/github/issue-scan.ts still gates closing on `config.githubIssues?.close !== false`
  (source-substring pin, the file's merge-error style).
- Trust rule: import `isTrustedIssue` from src/github/issue-scan.ts and assert its behaviour
  matches the guide's sentence under `authors: "collaborators"`: authorAssociation OWNER, MEMBER
  and COLLABORATOR are trusted; a mirror-label match is trusted even with an unknown association;
  VIEWER or a missing association without the label is not; `authors: "anyone"` trusts every
  issue regardless of label or association.
- Closed-upstream record: import `issueRows`, `issuesHeader` and `renderIssues` from
  src/github/github-issues-render.ts, build a minimal `GithubIssuesLedger` literal (`gh: "ok"`,
  repo/branch/checkedAt, one open row, one `upstreamClosed` row), render it, and assert the
  header contains `, 1 closed upstream`, the lost row's line reads `closed upstream — last seen
  open`, and the lost row lists after the open row.
- Dashboard port: assert the guide's `http://127.0.0.1:7180` equals
  `http://127.0.0.1:${DEFAULT_DASHBOARD_PORT}` with the constant imported.
- land refusal: assert the guide quotes "(exit 1)" for the code-conflict refusal and the chain
  still holds — src/cli/cli-land-command.ts maps `!result.ok` to `fail(...)`, and `fail` in
  src/terminal.ts throws `CliExit(1)` (source-substring pins).

If a check fails against main at implementation time, the guide's sentence no longer describes
shipped behaviour: correct the sentence in docs/steering.md to match the code and pin the
corrected claim — never change src behaviour, and never loosen an assertion to fit drifted code.

**Files touched.** test/docs-steering.test.ts (extended; its header comment gains the new checks).
Imports: src/github/issue-scan.ts (`isTrustedIssue`), src/github/github-issues-render.ts
(`issueRows`, `issuesHeader`, `renderIssues`), src/gui/gui-command.ts (`DEFAULT_DASHBOARD_PORT`).
Source-as-text reads: src/backlog/backlog-eligibility.ts, src/github/issue-scan.ts,
src/cli/cli-land-command.ts, src/terminal.ts. docs/steering.md is expected unchanged unless a
check exposes drift.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and test/docs-steering.test.js passes with the four existing
  checks plus the six new ones.
- Drift is caught by name: setting `DEFAULT_DASHBOARD_PORT` to 7181, removing the `!== false`
  gate, or flipping one trusted association each fails the matching test with a message naming
  the drifted anchor; restoring it passes. The implementer confirms one such mutation locally
  and restores it.
- Deleting any pinned claim from docs/steering.md fails its test through the stale-doc guard,
  naming the deleted phrase.
- The trust and render checks derive their expected values from the guide's sentences and the
  ledger inputs, not from calling the code under test to compute them; no new test spawns a
  process, touches the network, or shells out to `gh`.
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
