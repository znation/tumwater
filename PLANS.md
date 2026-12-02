# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Test CPU, part 2/4: the test harness runs eligible CLI commands in-process, behind a parity guard and a child-mode switch (planned 2026-11-30 by the operator; requires Test CPU part 1/4 landed; touches test/helpers/cli-harness.ts test/cli-harness.test.ts test/cli-harness-parity.test.ts DEVELOPMENT.md)

**Goal.** Use part 1/4's `runCli` for the bulk of the suite's 2,159 CLI starts.
test/helpers/cli-harness.ts's `cli()` (1,694 call sites) and `runCli()` (168) make up most of
them. The commands are mostly read and backlog commands: `role` 249, `plan` 169, `prompt` 167,
`history` 152, `report` 152, `logs` 141, `bug` 103, `questions` 83, `issues` 78, `reviews` 73,
`diff` 69, `salvage` 62. Expected saving: about 230 CPU-s per unit-tier run after CPU hot paths
1–2, about 400 CPU-s before (plans/test-cpu.md).

**Approach.**
- `cliWithEnv(cwd, env, args)` (and so `cli`/`runCli`) runs in-process through
  `runCli(args, { cwd, out, err })` when *all* of these hold:
  - `env` adds or overrides nothing (`cli`/`runCli` pass `{}`).
  - `process.env.PATH` equals the PATH this worker started with (captured at import), so no fake
    git, npm or agent sits first on PATH.
  - `args[0]` is on an explicit allowlist in cli-harness.ts. It starts with the read and backlog
    commands above and excludes `start`, `run`, `tick`, `gui`, `restart`, `stop`, any `--follow`
    form, every `--edit` form (it launches an editor), and every command part 1/4's docblock
    lists as changing process-wide state.
  - `TUMWATER_TEST_CLI` is not `child`. Setting `TUMWATER_TEST_CLI=child` sends every call to a
    child, for bisecting a failure that might come from in-process mode.
- Otherwise the call spawns exactly as today. `spawnCli` (streaming) always spawns.
- In-process results keep the `CliResult` shape: `code`, plus `stdout`/`stderr` assembled from
  the sink. A `CliExit` sentinel caught by anything other than `runCli` must fail loudly. If a
  command resolves while `io.err` holds a `fail` line but the code is 0, throw in the harness
  with the command named: that is a swallowed sentinel.
- New test/cli-harness-parity.test.ts. On one initialized repo with a few plans, bugs, questions
  and history rows, run every allowlisted command form the suite uses, at least one each with and
  without `--json`, both ways (child, then in-process). Assert identical code, stdout and stderr,
  and that `process.getActiveResourcesInfo()` has no more entries after the in-process call than
  before. This file always runs both modes, whatever `TUMWATER_TEST_CLI` says.
- DEVELOPMENT.md: one paragraph on the two modes, the allowlist rule (add a command only with a
  parity case), and `TUMWATER_TEST_CLI=child`.

**Acceptance criteria.**
- The full unit tier passes in both modes: default, and `TUMWATER_TEST_CLI=child npm run
  test:rerun`.
- test/cli-harness-parity.test.ts covers every allowlisted command and passes.
- A spawn census of the default run (cpu-hot-paths.md appendix) counts at most 500 `node …
  dist/src/cli.js` children (2,159 before). An uninstrumented run's user+sys CPU drops by at
  least 150 CPU-s from the same build in child mode, interleaved over two runs per mode.
- test/cli-harness.test.ts's existing cases pass, plus new ones: a call with an env override
  spawns; a call with a fake dir prepended to PATH spawns; `gui` spawns.

### `tumwater role <id>` and the dashboard role drawer report a deferred inbox prompt and when it delivers, so a role whose only queued message is deferred no longer reads as empty (planned 2026-12-01 by the plan role; touches src/inbox/inbox.ts src/roles/role-view.ts src/roles/role-view-types.ts src/roles/role-render.ts src/ui/gui/gui-client-drawer.ts test/inbox.test.ts test/role-view.test.ts test/gui-client-drawer.test.ts docs/cli.md docs/how-it-works.md)

**Goal.** A prompt queued with `tumwater prompt --role <id> --at <duration>` is deferred until
its not-before time. Both inspection surfaces read it as absent, because `queuedRolePrompts`
and `queuedRolePromptCount` exclude not-yet-deliverable prompts: the role shows `- Inbox: 0`,
`Next run's prompt: nothing to do this run`, and the drawer says `Nothing to run (empty inbox).`
An operator cannot tell an idle role from one with a message waiting until tomorrow. Name the
deferred prompts and the next delivery time without making them deliverable.

**Approach.**
- `src/inbox/inbox.ts`: beside `queuedRolePrompts`, add an exported
  `deferredRolePrompts(root, role, now)` that walks the same `queuedRolePromptRecords` pass,
  keeps only records whose `notBeforeMs` is a number greater than `now`, and returns
  `{ count, nextAt }` (the earliest deferred time) or null when none is deferred. It reads
  through the existing stat-keyed prompt cache, so it adds no file read to a poll.
- `src/roles/role-view-types.ts`: add optional `deferredInbox?: { count: number; nextAt: number }`
  beside `inboxCount`, present only when at least one prompt is deferred.
- `src/roles/role-view.ts`: give `previewRun` a `now: number` argument (rolePayload passes
  `now.getTime()`), have it return `deferredInbox`, carry that through `AssemblePayloadParams`
  and spread it from `contextFields` only when non-null. Leave `nextPrompt` and `inboxCount`
  semantics unchanged: the preview still shows only the oldest deliverable prompt, and a
  deferred prompt is still not dequeued.
- `src/roles/role-render.ts`: append ` (N deferred)` to the `- Inbox:` line when the field is
  present, and in `inspectNextPromptLines(p, now)` add one muted line naming the deferred
  count and when the next one delivers, rendered with the existing `secondsUntil` plus
  `humanSeconds`. Add nothing when no prompt is deferred, so existing goldens stay unchanged.
- `src/ui/gui/gui-client-drawer.ts`: in `drawerRoleSection`, read `view.deferredInbox`. With a
  null `nextPrompt` and a deferred count, replace `Nothing to run (empty inbox).` with a muted
  line saying the next prompt is deferred and when it delivers; with a non-null `nextPrompt`,
  append that muted line under the prompt. A missing or malformed field adds nothing.
- `docs/cli.md`'s `tumwater role <id>` row and the matching sentence in
  `docs/how-it-works.md` say a deferred inbox message and its delivery time are reported.

**Acceptance criteria.**
- Given a role with one prompt deferred an hour from the injected `now` and nothing deliverable,
  `rolePayload` reports `inboxCount` 0, `nextPrompt` null, and
  `deferredInbox` `{ count: 1, nextAt: <that time> }`; the rendered Markdown has
  `- Inbox: 0 (1 deferred)` and a line matching `/deferred/` and `/delivers in/`.
- Given one deliverable prompt and one deferred prompt, `inboxCount` is 1, `nextPrompt` previews
  the deliverable prompt, and `deferredInbox.count` is 1; collecting again with a `now` past
  `nextAt` reports `deferredInbox` absent and `inboxCount` 2.
- Given no deferred prompt, `deferredInbox` is absent and the rendered Markdown is
  byte-identical to today's (the existing goldens).
- The dashboard role drawer with a null `nextPrompt` and a deferred `deferredInbox` renders a
  muted line naming the deferral and its delivery time; without the field it still prints
  `Nothing to run (empty inbox).`; with a prompt plus the field it renders the prompt and the
  muted line.
- `tumwater role qa --json` carries `deferredInbox` only when a prompt is deferred; the
  existing role-view, inbox and drawer tests pass.

### `tumwater-team status` names a role's last run outcome and how long ago when the role holds no claim, so a run reading its team sees an idle sibling's latest result without a second `runs` call (planned 2026-12-01 by the plan role; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `statusLines` (src/team-cli.ts) prints a role line as `<id> — <state>` or, when
the role holds a claim, `<id> — <state> — <claim title>`. A role with no claim therefore shows
nothing about what it just did, so a run reading its team cannot tell an idle sibling that just
merged from one whose last run errored or was refused without running `tumwater-team runs`. Put
the last completed outcome on the claim-less line, with its age, while leaving claimed lines
exactly as they read today.

**Approach.**
- Add a module-private `lastOutcomeText(row, now)` in src/team-cli.ts returning
  `last: <label> <ago>` for a row whose runner state carries `lastResult`, and null otherwise.
  The label is `eventTypeLabel(row.lastResult)` from src/events/event-labels.js, so it uses the
  same words as the `tumwater status` result cell (`changed` → `merged`, `no_change` →
  `no change`, `rejected` → `rejected in review`); run it through the existing `displayText` so
  a hand-edited state file cannot inject terminal controls. The age is the existing
  `humanAgo(row.lastRunEndedAt, now)` and is omitted when `lastRunEndedAt` is not a number, so
  the field still renders for an old state file that predates the timestamp.
- In `statusLines`, keep the claim branch unchanged. On the no-claim branch, append
  ` — ${lastOutcomeText(...)}` only when the helper returns a string; otherwise emit today's
  `<id> — <state>` line. A running role with no claim (transient) also takes the last outcome
  when its state carries one.
- Update the module doc comment's description of `status`, the `status` line in `USAGE`, and
  the `tumwater-team status` parenthetical in docs/how-it-works.md to say a claim-less role
  names its last outcome and how long ago.

**Acceptance criteria.**
- Given a fixture role with no claim whose saved state carries `lastResult: "changed"` and a
  `lastRunEndedAt` in the past, its status line matches
  `/^<id> — idle — last: merged .* ago$/`; with `lastResult: "no_change"` it reads
  `last: no change ... ago`; with `lastResult: "rejected"` it reads
  `last: rejected in review ... ago`.
- Given the same role with a `lastResult` but no `lastRunEndedAt`, its line ends
  `last: <label>` with no ` ago` suffix.
- Given a role with no `lastResult` and no claim, its line is exactly `<id> — idle`, and a
  claimed role's line is exactly today's `<id> — <state> — <cut title>` (the existing tests'
  assertions pass unedited).
- A last result whose raw code carries terminal control characters renders them stripped, like
  a claim title, never as escape sequences.
- The existing status tests pass, including the 4,096-byte cut test, and a status view built
  from rows with last outcomes still cuts at a line boundary within the cap.

### `tumwater-team status` names main's failing tests when the check is red, so a run reading its team sees which tests failed instead of only that main is red (planned 2026-12-01 by the plan role; independent of both waiting entries — `grep -c 'src/team-cli.ts' PLANS.md` prints 0, the Test CPU part 2/4 entry takes test/helpers/cli-harness.ts and test/cli-harness*, and the deferred-inbox entry takes src/inbox/, src/roles/ and the drawer; touches src/team-cli.ts test/team-cli.test.ts docs/how-it-works.md)

**Goal.** `mainCheckText` in src/team-cli.ts prints `main check <green|red|skipped> [<short
sha>], <age>`. The status snapshot already carries main's failing tests as
`mainCheck.red.failingTests` whenever a failed check has a `main_culprit` blame (the field
`status-main-check.ts` derives and `status --json` publishes), but this view ignores it, so a
run whose team read says `main check red` cannot tell whether its own tests are the ones that
broke main.

**Approach.**
- `mainCheckText(check, now)` in src/team-cli.ts: keep today's prefix exactly, then when
  `check?.status === "failed"` and `check.red` holds at least one non-empty `failingTests`
  entry, append ` · failing: ` followed by the first three names joined with `; `, each name
  passed through the view's existing `displayText` (the 100-character squash and control strip
  every other field uses), then ` (+N more)` when more than three names remain. Append nothing
  for a green, a skipped check, a red with no `red` detail, or an empty list, so the common
  case stays byte-identical.
- `statusLines` already renders `mainCheckText` in the header; no other source change.
- Update the module doc's `status` description and the `USAGE` status sentence to say a red
  names its first failing tests, and extend the `tumwater-team status` parenthetical in
  docs/how-it-works.md the same way (it already says the view names main's check).

**Files touched.** src/team-cli.ts, test/team-cli.test.ts, docs/how-it-works.md.

**Acceptance criteria.**
- With the fixture shape test/status-polls.test.ts's "mainCheckForPoll carries red detail from
  the main_culprit verdict matching the checked tip" writes — a failed merge-scope `build_check`
  plus a `main_culprit` naming `mainSha(root)` with `failingTests: ["a", "b", "c", "d", "e"]`
  — `tumwater-team status`'s header matches `main check red <first seven chars of that sha>, `
  and contains `failing: a; b; c (+2 more)`; it does not name `d` or `e`.
- With two failing tests the header contains `failing: a; b` and no `more` suffix.
- A failed check with no `main_culprit` (no `red` detail) and a passing or skipped check render
  the header they render today, with no `failing:` text; the existing team-cli cases pass
  unchanged, including the read-only tree-listing case.
- A 200-character test name renders cut to 100 characters ending in `…`, so the header cannot
  grow past the view's existing 4,096-byte cap promise.

**Do not.** Change `tumwater status` or the dashboard (they already carry their own red
rendering), add a flag or a `--json` form to `tumwater-team`, or alter `mainCheckForPoll`'s
red-detail derivation.

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Done
