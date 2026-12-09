# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Wake the director when the issues mirror queues an issue prompt, so mirroring starts at the first eligible poll instead of waiting out the self-requeue interval clock (planned 2026-12-08 by the director role from a user request; independent of the two in-flight docs-pinning entries — no shared files)
**Needs review 2026-12-09 by feature: plan defect — deliverable already on main: d15f4049 (feature-2 run #1083, same claim key) added `requestWake(root, [DIRECTOR_ROLE])` after `submitRolePrompt` in `queueOneIssue` (src/github/issue-scan.ts), the wake-on-disk test (test/github-issue-queue.test.ts), and the self-requeued-admits test (test/scheduling.test.ts); the mid-run restore case was already pinned in test/backoff.test.ts. The entry still sits under ## Planned — the plan role should retire or restate it.**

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

### Pin docs/paseo.md's `send to` picker paragraph and idle catch-up paragraph — quote the stale-choice fallback sentence and the empty-gap catch-up message verbatim, and pin both quotes to the exported code — the two docs/paseo.md prose claims the 2026-12-08 body-claims pin left paraphrased (planned 2026-12-09 by the plan role; independent of the two in-flight entries — it extends test/docs-paseo.test.ts, which neither names, and touches docs/paseo.md only to add the two verbatim quotes)

**Goal.** docs/paseo.md describes two shipped behaviours only in paraphrase, so a change to the
sentences the operator actually sees cannot fail anything: "Talking to the team" says a role that
"stops being enabled" means "the message follows the director and one message says so" without
quoting the sentence, and "Idle cleanup and catching up" says "If nothing happened, the message
says so" without quoting what it says. The behaviors are pinned (test/acp-send-to.test.ts pins
the fallback sentence is what a stale choice earns; test/acp-reattach.test.ts pins
"While the agent was closed, nothing changed in the team." as the empty-gap catch-up), but the
doc's text is never read against them.

**Approach.** Two small doc edits, then two checks in test/docs-paseo.test.ts following the
file's existing quote-and-compare pattern (the elsewhereRefusal and startLogPath tests):

1. In docs/paseo.md's "Talking to the team" section, extend the stale-choice sentence to quote
   the fallback verbatim with a `<role>` placeholder: the sentence `sendToFallbackMessage`
   returns is "<role> is no longer enabled — plain messages go to the director until you pick
   another role.", so the doc quotes that shape. New check: extract the doc's quoted template,
   substitute `<role>` with a sentinel, and assert it equals `sendToFallbackMessage(sentinel)`
   exactly. Also assert the doc still says the director is the default, by comparing against
   `sendToConfigOptions()`'s default `currentValue` (which is `DIRECTOR_ROLE`) and that
   `sendToRoleIds`'s first choice is the director.
2. In docs/paseo.md's "Idle cleanup and catching up" section, replace "If nothing happened, the
   message says so" with a verbatim quote of the empty-gap message
   "While the agent was closed, nothing changed in the team.". New check: build the catch-up
   from a fixture root (tmpdir from test/fixtures/repo-fixtures.js, an empty events log via
   `eventsLogPath`, a saved `AcpSessionState` whose cursor sits at the log's end and no pending
   prompts) and assert `buildCatchUp`'s message equals the doc's quoted sentence exactly — the
   expected value derived from the doc's quote, not from calling the code to compute it.

If a check fails against main at implementation time, the doc's paraphrase no longer describes
shipped behaviour: correct the doc sentence to the code's and pin the corrected claim — never
change src behaviour.

**Files touched.** docs/paseo.md (the two quoted sentences only), test/docs-paseo.test.ts
(extended; its header comment gains the new checks). Imports: src/acp/acp-config-options.ts
(`sendToFallbackMessage`, `sendToConfigOptions`, `SEND_TO_OPTION_ID`), src/roles/roles.ts
(`DIRECTOR_ROLE`), src/acp/acp-catch-up.ts (`buildCatchUp`), src/paths.ts (`eventsLogPath`),
test/fixtures/repo-fixtures.js (`tmpdir`). No other test or source file changes.

**Acceptance criteria.**
- `node scripts/tsc.mjs` is green and test/docs-paseo.test.js passes with its existing checks
  plus the two new ones.
- Drift is caught by name: changing `sendToFallbackMessage`'s wording (e.g. dropping "plain
  messages") or `buildCatchUp`'s empty-gap sentence (e.g. "nothing changed.") each fails the
  matching test with a message naming the drifted anchor; restoring it passes. The implementer
  confirms one such mutation locally and restores it.
- Deleting either quoted sentence from docs/paseo.md fails its test, naming the missing quote.
- The new checks read no network, spawn no process, and shell out to nothing; the catch-up check
  writes only inside its tmpdir fixture.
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
