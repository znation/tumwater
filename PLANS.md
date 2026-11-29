# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

_None yet._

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

### The dashboard's Post-merge reviews card gets a View per row that opens the entry in full — the
  whole summary, the commit body, every rejection reason and the last failure — the browser twin of
  `tumwater reviews --show <n>` (planned 2026-11-29 by the plan role; touches src/gui/gui-operator-commands.ts src/gui/gui-server.ts src/ui/gui/gui-client-pending.ts test/gui-post-review-accept.test.ts test/gui-client-pending.test.ts docs/how-it-works.md)

**Goal.** A post-merge review the reviewer turned back stays on main with its reasons, and the
operator decides whether to Accept it. On the dashboard the only view of that entry is one
`clamp1` row in `postReviewsHtml` (src/ui/gui/gui-client-pending.ts): the summary is clipped and the
browser `postReviewStatusLabel` squashes the last failure to 80 characters. `statusPayload`
(src/ui/status-payload.ts) also drops each entry's `body` before the page ever sees it. So the Accept
button sits beside text the operator cannot read in full. Reading it means leaving the browser for
`tumwater reviews --show <n>`, which prints `renderPostReviewDetail`
(src/review/post-merge-review-render.ts). The GitHub issues and salvage cards already have this
twin (`GET /api/issues-show`, `GET /api/salvage-show` plus a per-row View in
src/ui/gui/gui-client-settings.ts). This plan gives the review card the same.

**Approach.**
- Server: add `handlePostReviewShow(q, res, root)` to src/gui/gui-operator-commands.ts, beside
  `handlePostReviewAccept`, and route it as `"GET /api/post-review-show"` in `gui-server.ts`'s route
  table. Address the entry by commit, `?sha=<commit>`, as `acceptPostReviewBySha` does, not by
  position: the card is repainted from every status poll and the queue drains under it, so a
  position read when the operator clicks could point at a different commit. Validate the query value
  with the same hex check the POST handlers use (`requireSha` in src/gui/gui-args.ts; a
  missing or non-hex value is a 400). Find the entry in `readPostReviews(root)` with `sameSha`,
  take its 1-based index as `position`, and answer 200
  `{ position, commit, text: renderPostReviewDetail(entry, position, Date.now()) }`. A commit no
  entry matches (it already left the queue) answers 200 `{ ok: false, message }`, the shape
  `/api/issues-show` uses for a read it refuses. The message names the short commit and says it is no
  longer in the post-merge review queue. The read writes nothing and needs no ready repo, like the CLI.
- Client: in `postReviewsHtml`, give each row a `View` button (`data-reviewview='<commit>'`) beside
  the Accept button. Under the open row, render `<pre class='mono'>` with the escaped `text`, or an
  `<div class='empty'>` with the server's message, or the transport error read through
  `errMessage` (src/ui/gui/gui-client.ts, which the card already uses for its diff reads). Model the open state on `issueViewClick` and `issuesViewHtml`: a module-level
  `{ commit, body }`, one row open at a time, a second click on the open row collapses it without
  refetching, and the fetched text is kept so the poll-driven `renderPendingReviews` repaint never
  refetches. When a payload no longer holds the open commit, drop the open state on that repaint.
  Wire the click in the card's existing delegated listener (the one that reads `[data-accept]`).
- docs/how-it-works.md: in the Post-merge reviews card paragraph, name the View and
  `GET /api/post-review-show` as the browser twin of `tumwater reviews --show <n>`.

**Acceptance criteria.**
- With a post-review.json holding two entries, where the second has a multi-line `body`, two
  rejection reasons each longer than 60 characters, and a 200-character `lastFailure`,
  `GET /api/post-review-show?sha=<second commit's first 7 hex>` answers 200 with `position: 2`, the
  full commit, and a `text` that contains the whole body, both reasons unsquashed and the whole
  last failure. That `text` equals the `tumwater reviews --show 2` output for the same file.
- An unknown full-length hex sha answers 200 `{ ok: false, message }`, and the message contains the
  short commit. A missing `sha` and `sha=zzz` each answer 400. None of these requests changes
  post-review.json (its bytes are the same before and after).
- In the card: every row carries a View. Clicking View on row 2 fetches exactly
  `/api/post-review-show?sha=<row 2's commit>` and shows its text in a `<pre>` under row 2, with
  `<`/`&` in a reason escaped. Clicking it again collapses the row with no second fetch. Clicking
  View on row 1 while row 2 is open closes row 2 and opens row 1. A repaint from a fresh status
  payload that still holds the open commit keeps the detail open with no refetch, and one that no
  longer holds it shows no detail.
- An `{ ok: false, message }` reply or a thrown fetch error keeps the row open and shows that
  message in an `empty` div.
- The existing Accept, Role picker and State picker tests in test/gui-client-pending.test.ts pass
  unchanged.

**Tests.** test/gui-post-review-accept.test.ts: the server cases above, against the same fixture
helpers its accept tests use. test/gui-client-pending.test.ts: the card cases, in the style of the
`issueViewClick` tests in test/gui-client-settings.test.ts (a stubbed `getJson` that records the
paths it fetched).

**Do not:** add `body` to the status payload (it stays dropped there; the detail is the on-demand
read). Don't add a CLI flag, and don't change `renderPostReviewDetail`'s text or the row's
existing brackets.

## Done
