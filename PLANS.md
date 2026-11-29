# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Team context, part 2/2: runs get a read-only `tumwater-team` command that shows what each role is working on, main's check, the merge queue, and recent runs (planned 2026-11-24 by the operator; requires Team context part 1/2 landed; touches src/team-cli.ts src/agent/notes-shim.ts src/prompt/team-map.ts package.json docs/how-it-works.md docs/invariants.md test/team-cli.test.ts test/notes-shim.test.ts test/prompt-team-map.test.ts)

**Goal.** Part 1/2 tells a run who is on the team. A run still cannot see what the team is
doing right now: which entry each role holds, whether main's full check is red, or what waits
in the merge queue. So a role can start on something another role is already changing, or
chase a red main the ci role is already healing.

A run has no way to look. The installed `tumwater` CLI refuses inside a role's worktree:
`refuseTeamWorkspace` (src/cli/cli-repo-gate.ts) prints `teamWorkspaceMessage`'s "this is a
tumwater workspace of the team at <root>, not a project — run tumwater from <root>". The run
rules forbid `cd` to the root. In the 7 days of `.tumwater/sessions` transcripts before
2026-11-24, about 95 of 51,397 bash calls ran tumwater's CLI. Nearly all were qa running this
repo's own build as the product it tests (`node dist/src/cli.js help`, `… logs`). The few
`tumwater backlog`/`report` matches outside qa were grep patterns, not calls. No run used the
CLI to see its own team.

The CLI's views are also the wrong size for a model's context. Measured 2026-11-24 on this
repo: `tumwater status` is 14,016 bytes for 22 roles (mostly column padding), `tumwater
reviews` 40,683 and `tumwater backlog` 35,411. Add a small read-only command, reached the way
`tumwater-notes` is, that prints compact, bounded text.

**Approach.**

- New `src/team-cli.ts`, the third bin entry: `"tumwater-team": "dist/src/team-cli.js"` in
  package.json, beside `tumwater-notes`. Its root comes only from the `TUMWATER_TEAM_ROOT`
  environment variable, never from an argument or the cwd, the way notes-cli.ts reads
  `TUMWATER_NOTES_PATH`. It has two subcommands and no flags beyond those listed:
  - `tumwater-team status` reads `snapshotForStatus(root)` (src/status/status-data.ts) and prints:
    - A header line: `team: running|stopped`, then the main check state from `mainCheck`
      (green or red, the sha, the age), then `merge queue: <depth>`.
    - One line per role row: `<id> — <state> — <claimed entry title>`. Squash the title to 100
      characters with `squash` (src/text/text.ts). A row with no claim drops the third field.
    - One line per `mergeQueue.entries` item: `queued: <role> — <summary squashed to 100>`.
  - `tumwater-team runs [--role <id>] [--limit <n>]` reads `readRunRows(root, n, role)`
    (src/history/history-data.ts). The default `n` is 10 and the cap is 30. It prints one line
    per run: `<YYYY-MM-DD HH:MM> <id> #<run> <result> — <summary squashed to 100>`.
  - Both views end their output at 4,096 bytes. Past that, they cut at a line boundary and add
    `… (<k> more lines)`.
  - Anything else, including no subcommand, prints usage to stderr and exits 2. An unknown
    role or a non-numeric `--limit` exits 1 with one line naming it. A missing
    `TUMWATER_TEAM_ROOT` exits 1 with `tumwater-team: no team root (TUMWATER_TEAM_ROOT is
    unset)`.
  - There is no `--json` and no write verb: pause, resume, prompt, role and config stay
    operator-only.
- src/agent/notes-shim.ts: `ensureNotesShim(root)` also writes `<root>/.tumwater/bin/tumwater-team`.
  It uses the same atomic write-when-different, mode 0755 and `nodeFallbackExec`. Its body sets
  `TUMWATER_TEAM_ROOT=${shellQuote(root)}` (src/agent/write-guard.ts) before the exec of
  `dist/src/team-cli.js`. The shim lives under the team's own root, so baking the root into it
  gives every backend the same value with no change to agent-spawn.ts or the backends' env.
  Rename nothing; a failure to write either shim keeps today's single warning.
- src/prompt/team-map.ts: replace part 1/2's lever line with:
  `Your levers are these files and tumwater-notes. To see what the team is doing, run
  tumwater-team status (each role's current entry, main's check, the merge queue) or
  tumwater-team runs (recent runs and their results); both only read. You cannot pause, prompt
  or configure another role.` Raise the block's pinned byte cap by exactly what this line adds
  over the old one, and say so in the test.
- docs/how-it-works.md `## Prompts`: next to the `tumwater-notes` sentence, one sentence naming
  `tumwater-team`, its two views, its 4 KB bound, and that it never writes.
- docs/invariants.md: a new invariant beside the notes-cli one. `tumwater-team` never writes
  under `<root>/.tumwater`, reads its root only from `TUMWATER_TEAM_ROOT`, and bounds each view
  at 4,096 bytes. Name the new tests in **Pinned by**.

**Acceptance criteria.**

- test/team-cli.test.ts runs the built `dist/src/team-cli.js` as a child against a fixture root.
  The fixture has three role state files, one holding a claim with a 140-character title, and
  one queued merge entry. `status` prints the header, one line per role in `runnerIds` order
  with the claimed title cut to 100 characters, and the `queued:` line. Expected strings are
  built from the fixture's own values, never pasted from output.
- `runs --role feature --limit 2` on a fixture event log with five feature runs and three
  bugfix runs prints exactly the two newest feature runs, newest first. `--limit 31` exits 1.
- A fixture whose `status` output would pass 4,096 bytes (60 roles with long claims) prints at
  most 4,096 bytes, ending `… (<k> more lines)`, where `<k>` counts the dropped lines.
- After `status` and `runs`, a recursive listing of `<root>/.tumwater` with each file's size and
  mtime is identical to the one taken before.
- With `TUMWATER_TEAM_ROOT` unset, the command exits 1 with the one-line message. Run from a
  role worktree's cwd with the variable set, it reads the team root, not the worktree.
- test/notes-shim.test.ts: `ensureNotesShim` writes both shims with mode 0755. The
  `tumwater-team` shim execs `team-cli.js` with the root baked in (a root containing a `'` and a
  space round-trips). A second call with nothing changed leaves both files' mtimes unchanged.
- test/prompt-team-map.test.ts: the lever line names `tumwater-team status` and `tumwater-team
  runs`, and the block stays under its updated pinned cap.
- The packaging test sees the `tumwater-team` bin entry, and `npm pack --dry-run` lists
  `dist/src/team-cli.js`.

**Do not:**
- Add any subcommand or flag that writes, queues a prompt, or changes a role's state.
- Make the installed `tumwater` CLI work inside a role worktree, or relax `refuseTeamWorkspace`.
- Put the full `tumwater` CLI on a run's PATH.
- Add a `--json` form.
- Add `tumwater-team` to the reviewer, resolver or build-fix prompts.

### `/api/prompt-edit` honours its `defer` field: a duration re-defers the queued prompt and `"now"`
  delivers it at once, instead of validating the field and silently dropping it (planned 2026-11-29 by the plan role; touches src/gui/gui-prompt-commands.ts test/gui-endpoints.test.ts)

**Goal.** `handlePromptEdit` (src/gui/gui-prompt-commands.ts) reads its body through
`checkedPromptFields`, so `{"role":"qa","file":"q.md","text":"x","defer":"2h"}` is validated by
`checkedPromptDefer` (a bad `defer` already answers 400), then the computed `fields.notBeforeMs`
is thrown away: `editQueuedFile(root, target.role, target.file, fields.text, fields.images)` passes
no deferral, the edit answers 200 `edited`, and the prompt keeps its old delivery time. The
endpoint accepts a field and then ignores it. The CLI got the behaviour on 2026-11-29 (`prompt
--edit <n> --at <duration|now>`, PLANS-DONE.md; `PromptDeferralEdit` in src/inbox/inbox-edit.ts,
`editDeferral` in src/inbox/prompt-commands.ts). That plan left the `/api/prompt-edit` body field
out of scope. This entry gives the endpoint the same behaviour, so the file-addressed twin cannot
drift from the position-addressed one.

**Approach (one rule, the CLI's: a `defer` on an edit replaces the deferral; `"now"` removes it;
no `defer` keeps it).**
- In `handlePromptEdit`, before `checkedPromptFields`: when `body.defer === "now"` (that exact
  string, matching the CLI's `args[atFlag + 1] === "now"` sentinel in src/cli/cli-command-args.ts),
  the deferral edit is `{ mode: "deliver" }`. Pass `checkedPromptFields` a copy of the body without
  `defer`, so `checkedPromptDefer` never sees `"now"`. Otherwise call it as today: a number in
  `fields.notBeforeMs` becomes `{ mode: "defer", atMs: fields.notBeforeMs }`, and `undefined`
  passes no deferral (the `keep` default).
- Pass that deferral as `editQueuedFile`'s sixth argument. `editQueuedFile` already accepts it,
  and the marker write lives in `editPromptAtFile`.
- When the body carried `defer` and the outcome is `edited`, add `notBefore` to the 200 response:
  the epoch ms for a duration, `null` for `"now"`. That is the field the CLI's `prompt --edit --json`
  reply already carries. A body without `defer` gets today's response shape, unchanged.
- Update `handlePromptEdit`'s doc comment to name the `defer` rule. Leave `/api/prompt` and
  `/api/prompt-role` alone: `"now"` there stays the existing 400, because a new prompt with no
  `defer` already delivers at once.

**Files touched.** src/gui/gui-prompt-commands.ts; test/gui-endpoints.test.ts (a new test beside
"handlePromptEdit rewrites the named file, leaving a sibling intact, with gone and the guards",
reusing `seedPromptFile`/`servePromptEdit` and `notBeforeMarker`/`notBeforeMs` from
src/inbox/prompt-not-before.ts to seed and read the marker).

**Acceptance criteria.**
- Seed `q.md` as `notBeforeMarker(T) + "old"`, T one hour ahead. POST
  `{role:"qa", file:"q.md", text:"new", defer:"2h"}`. The answer is 200 `edited`, and
  `notBeforeMs` of the file's new text is about `Date.now() + 2h` (within the test's clock window,
  not T). The body below the marker is `new`, and the response's `notBefore` equals that value.
- The same seed with `defer:"now"` answers 200 `edited` with `notBefore: null`. The file is exactly
  `new` with no not-before marker, so the queued-row listing shows no `delivers in`.
- The same seed with no `defer` keeps the marker at exactly T (today's carry-over), and the
  response has no `notBefore` key.
- A marker-free `q.md` edited with `defer:"90m"` gains a marker about 90 minutes ahead.
- `defer:"soon"`, `defer:"NOW"`, `defer:0`, and a duration over the 90d cap each answer 400 with
  the existing `checkedPromptDefer` wording, and the file's bytes are unchanged.
- A vanished file with `defer:"2h"` still answers 200 `{ ok: true, status: "gone" }`.
- `/api/prompt` with `defer:"now"` still answers 400. The existing "the prompt endpoints defer a
  prompt by duration and reject bad defer fields" test (test/gui-operator.test.ts) passes unedited.

**Do not:** add a dashboard control (the client's `prompteditsave` post keeps sending no `defer`);
change `checkedPromptDefer`'s grammar or wording, `PromptDeferralEdit`, or the marker's shape;
accept `"now"` on `/api/prompt` or `/api/prompt-role`.

### The GitHub mirror's scan-age "stall" warning is retired: the dashboard banner, the `status` alert and the doctor warn no longer fire because the last scan is old (planned 2026-11-29 by the director role from an operator request; independent of every other entry — no `## Planned` entry takes these files; touches src/github/github-issues-state.ts src/doctor/doctor-project-checks.ts src/status/status-data.ts src/status/status-types.ts src/ui/team-alert-status.ts src/ui/team-alerts.ts docs/invariants.md docs/config.md test/github-issue-scan.test.ts test/doctor-checks.test.ts test/status-data.test.ts test/team-alert-status.test.ts test/team-alerts.test.ts)

**Goal.** On 2026-11-29 the operator came back from a 5-day break, started the team, and the
dashboard raised the amber `github-scan-stalled` banner: "GitHub mirror — the last scan checked
znation/tumwater 5d ago, over 3 days ago, so tumwater is not mirroring its open issues". The
operator's verdict: (1) the warning is not actionable, and every warning must be actionable
(PRINCIPLES.md: raise a UI warning only for what the operator must act on); (2) tumwater should
always try to mirror, and an old last scan must never read as a reason it stopped.

The banner was also wrong. The scan runs from every orchestrator poll (`pollGithubIssues` in
src/github/issue-scan.ts, called by `orchestrator-poll.ts`). It runs `FIRST_ISSUE_SCAN_DELAY_MS`
(60 s) after the team starts and then once per `scanIntervalMinutes`. Nothing gates it on the
ledger's age, and `grep -rn STALE_MS src/github` finds no consumer outside
github-issues-state.ts. The ledger read by this run showed a successful scan about a minute old,
so the banner fired in the window between the team starting and its first scan. An old
`checkedAt` only ever means the team was not running, and that is not a fault. A team that is
running with a hung poll loop is already reported by the poll-stall alert ("a stalled poll loop
raises an amber alert…", test/team-alert-status.test.ts). So the scan-age signal has no case left
where the operator has something to do. Delete it; don't re-word it.

**Approach.** Delete the whole stall family. Add no replacement signal, no knob and no new
threshold.
- src/github/github-issues-state.ts: delete `GITHUB_ISSUES_STALE_MS`, `githubScanStalled` and
  `githubScanStalledSentence`, plus their doc comments. Drop imports that become unused
  (`humanAgo`, `DAY_MS`) only if nothing else in the file uses them.
- src/doctor/doctor-project-checks.ts `checkGithubIssues`: remove the stall warn branch and its
  imports. After the `gh` readiness warns, the row is always ok: `gh ready — tumwater mirrors
  <repo>'s open issues`, plus the existing upstream-close clause when `countUpstreamClosed > 0`.
  Rewrite the doc comment so it no longer describes a stall half.
- src/status/status-types.ts: delete the `githubScanStall` field from `StatusSnapshot`.
  src/status/status-data.ts: stop computing it in `githubIssuesForPoll` (keep `githubIssues`
  unchanged) and drop the import.
- src/ui/team-alert-status.ts: delete `pushGithubScanStallAlert` and its call in
  `buildGithubScanAlerts`. Narrow the `snap` Pick to `"githubIssues"` and fix the doc comment,
  which currently lists "the amber scan-stall banner". src/ui/team-alerts.ts: drop
  `"githubScanStall"` from its Pick union.
- docs/invariants.md: delete INV-DE1 and retitle the section so it no longer claims a scan-stall
  home. Keep the INV-DE ids that follow, as invariants.md's numbering convention requires. In the
  INV-DG text (the upstream-close section), remove the "a stalled mirror reports its loss once"
  clause: the ok row now always carries the count. docs/config.md, `githubIssues` row: delete the
  sentence "A scan that has not written the ledger for over 3 days is a stall …" through the end
  of that clause.
- Tests: delete the stall-only tests listed in INV-DE1's "Pinned by" (github-issue-scan,
  doctor-checks, status-data, team-alert-status) and test/team-alerts.test.ts "the scan-stall
  banner rides the scan alerts, after the backlog ones". Rewrite doctor-checks "a stalled mirror
  reports its loss once — the warn carries no upstream-close clause" into one that asserts the
  opposite: a ledger with `checkedAt` 4 days old and one `upstreamClosed` row is level `ok`, and
  its detail carries the upstream-close clause. Remove the `GITHUB_ISSUES_STALE_MS` imports and
  uses from the remaining tests.

**Acceptance criteria.**
- `grep -rn "githubScanStall\|githubScanStalled\|github-scan-stalled\|GITHUB_ISSUES_STALE_MS\|not mirroring its open issues" src test docs`
  prints nothing.
- `checkGithubIssues` with ready `gh` and a ledger whose `checkedAt` is 30 days old returns level
  `ok` with detail `gh ready — tumwater mirrors <repo>'s open issues` (a new doctor-checks test).
  With a missing or logged-out `gh` it still returns today's `ghUnreadableSentence` warn.
- `buildGithubScanAlerts` on a summary whose `checkedAt` is 30 days old raises no amber alert. The
  gray `github-error`, blue `github-mirror` and blue `github-upstream-closes` banners keep their
  existing tests.
- `pollGithubIssues` and the scan clock are untouched (`git diff --stat` shows no change to
  src/github/issue-scan.ts), and `npm run test` is green.

**Do not:** add a replacement age-based warning, info line, threshold or config key. Don't change
the scan interval, `FIRST_ISSUE_SCAN_DELAY_MS`, or when the scan runs. Don't touch
`ciParityStalled`/`remoteCiStalled`, which are separate signals with their own operator actions.
Don't remove the poll-stall alert.

## Done
