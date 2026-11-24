# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Team context, part 1/2: every run and director prompt carries a `<team>` block: the enabled roles with one line each on what they own, and how work moves between them (planned 2026-11-23 by the operator; touches src/roles/role-catalog.ts src/roles/roles.ts src/prompt/team-map.ts src/prompt/prompt.ts src/run/run-prompt.ts docs/how-it-works.md docs/invariants.md test/prompt-team-map.test.ts test/prompt-roles.test.ts)

**Goal.** A role knows its own charter and almost nothing about the team around it. Every run
prompt opens with one sentence, `You are the "<id>" role (<title>) on this project's tumwater team
— tumwater runs a team of AI roles that develop the project.` (`runIdentityBlocks` in
src/prompt/prompt.ts), and the reviewer and resolver openers in src/prompt/gate-prompts.ts repeat
it. No prompt lists the other roles or what they do. The only other roles a run hears of are the
handoffs its own `find` text spells out. Six built-in charters (coverage, clean, dedupe, perf,
robustness, improve) name no other role at all. Yet improve's charter asks for an improvement
"that none of the other roles would obviously make", and the shared rules route plan defects
"back to the plan role". Only the director prompt gestures at the team, with one sentence:
"Other specialist roles continuously implement planned features from PLANS.md and fix bugs from
BUGS.md." So a role cannot tell what is out of its lane, or who picks up what it records.
That leads to overlapping work and to refusals where a handoff belongs. Give every run and the
director one short, generated map of the team and of the channels work moves through. It should
also state plainly which levers a run has: only `tumwater-notes` is put on its PATH
(src/agent/agent-spawn.ts). Part 2/2 adds a read-only `tumwater-team` command and names it in this
block's lever line. (Amended 2026-11-24 by the operator: numbered as part 1/2 of the Team context
series, and the lever line no longer says a run cannot run tumwater commands.)

**Approach.**

- src/roles/role-catalog.ts: add a required `duty: string` to `Role`. It is one line of at most
  80 characters naming what the role owns, written for the other roles to read. Set these verbatim:
  - feature: `implements one planned entry from PLANS.md ## Planned per run`
  - bugfix: `fixes one open bug from BUGS.md ## Open per run`
  - plan: `writes and splits plans in PLANS.md; reworks or retires defective ones`
  - readme: `keeps the project brief and README accurate against what merged`
  - organize: `restructures oversized or tangled modules`
  - coverage: `adds focused tests where coverage has real gaps`
  - clean: `sweeps one kind of uncleanliness tree-wide; repairs misfiled backlog entries`
  - dedupe: `factors duplicated logic into shared helpers`
  - perf: `implements clear, measured performance wins`
  - qa: `uses the product as a first-time user; files what breaks in BUGS.md`
  - ci: `runs the CI workflow's full jobs on main's tip and repairs what fails`
  - selfcheck: `files tumwater bugs in BUGS.md from the team's own failure digest`
  - feedback: `files tumwater bugs upstream as GitHub issues`
  - security: `finds and fixes reachable security weaknesses`
  - robustness: `makes failure paths behave: crashes mid-write, bad input, hung processes`
  - improve: `makes one improvement no other role owns: errors, types, ergonomics`
  - steward: `curates records: retires stale entries, merges duplicates, tunes PRINCIPLES.md`
- src/roles/roles.ts: `customRole(name, task)` sets `duty` to the task's first sentence, cut
  with `squash(…, 80)` from src/text/text.ts.
- New src/prompt/team-map.ts:
  `export function teamMapBlock(roster: readonly TeamMember[], selfId: string): string`, where
  `TeamMember` is `{ role: Role; instances: number }`. It renders one `<team>…</team>` block:
  - The lead line: `The team you work on — tumwater schedules these roles, runs the merge gate,
    and does every git operation:`
  - Two fixed rows first. `director — routes the user's requests into PLANS.md, BUGS.md,
    PRINCIPLES.md and QUESTIONS.md`. `reviewer — judges every change before it merges and
    again after; a rejection goes back to the author role with its reasons`.
  - Then one `- <id> — <duty>` row per roster member, in roster order.
  - A member with `instances > 1` gets ` (<n> instances in parallel)` after its id.
  - The row whose id equals `selfId` gets ` (you)` after its id; for the director, that is the
    fixed director row.
  - Then a `How work moves between roles:` list, verbatim:
    - `Work worth building: a plan under PLANS.md ## Planned. The plan role writes plans and the
      feature role builds them.`
    - `A defect: a bug under BUGS.md ## Open, stamped with the role that found it. The bugfix role
      fixes it.`
    - `A plan that cannot be built as written: its plan-defect note, for the plan role to rework
      or retire.`
    - `A decision only the user can make: QUESTIONS.md ## Open. The user answers through the
      director.`
    - `An entry that would harm the project: a Refused note. Only the user, through the director,
      clears it.`
    - `Work in another role's lane: record it for that role in the file above. Do not do it in
      this run.`
    - `Your levers are these files and tumwater-notes. You cannot pause, prompt or configure
      another role.`
  - The function is pure and takes no config, so tests pin it from literal rosters.
- src/run/run-prompt.ts: build the roster once per prompt. Take `enabledRoleIds(config)` minus
  `DIRECTOR_ROLE`, resolve each id the way `resolveRoleForPrompt` does (catalog first, then
  `customRoles`), and take `instances` from `config.roles[id]?.instances ?? 1`. An id that does
  not resolve is skipped, never thrown on: the map is context, not a gate. Pass
  `teamMapBlock(roster, baseRoleOf(role))` as a new optional `teamMap?: string` on
  `RunPromptInput`. For the director, pass `teamMapBlock(roster, DIRECTOR_ROLE)` as a new
  trailing optional `teamMap` parameter of `buildDirectorPrompt`.
- src/prompt/prompt.ts: `runIdentityBlocks` puts `teamMap` directly after the identity line,
  before `sharedPreamble`, when it is given. `buildDirectorPrompt` drops the "Other specialist
  roles continuously implement…" sentence when `teamMap` is given and puts the block right after
  its identity paragraph. When `teamMap` is omitted, both prompts stay byte-identical to today,
  so existing prompt tests do not move.
- docs/how-it-works.md `## Prompts`: one paragraph naming the `<team>` block: what it lists
  (enabled roles, their duties, instance counts) and that it carries the handoff channels.
- docs/invariants.md: a new invariant in the prompt family. A run's `<team>` block lists exactly
  the enabled roles, in `config.roles` order, plus director and reviewer. A disabled role never
  appears. Name the new test file in its **Pinned by** list.

**Acceptance criteria.**

- `teamMapBlock` with the 17 built-ins (instances 1) and `selfId` `"feature"` renders the two
  fixed rows, then 17 role rows in catalog order. Only the feature row carries ` (you)`. The
  rendered block is at most 3,200 bytes, which the test pins, so a long duty fails a test instead
  of silently growing every prompt.
- Every catalog role's `duty` is non-empty, has no newline and is at most 80 characters (a test
  over `ROLES`).
- A roster entry with `instances: 3` renders `- feature (3 instances in parallel) — …`.
  With `selfId` `"director"`, the director row carries ` (you)` and no role row does.
- A custom role `{ name: "docs", task: "Keep the examples/ directory current. Run them." }`
  renders `- docs — Keep the examples/ directory current.`
- In run-prompt.ts, a config with `roles.perf.enabled: false` leaves `perf` out of a feature
  run's `<team>` block. A feature-2 run's block marks `feature` as `(you)`. The director's prompt
  carries the block and no longer contains `Other specialist roles continuously implement`.
- `buildRunPrompt` and `buildDirectorPrompt` without `teamMap` are byte-identical to today:
  the existing prompt tests pass unchanged.
- The block sits between the identity line and the worktree preamble in a run prompt, so a
  `prompt-roles.test.ts` case can find `You are the "feature" role` before `<team>`, and `<team>`
  before `You work in a dedicated git worktree`.

**Do not:**
- Change any role's `find` text, `title`, tier or scope.
- Put the `tumwater` CLI on a run's PATH, or list `tumwater` commands in the block.
- Add the block to the reviewer, resolver or build-fix prompts in src/prompt/gate-prompts.ts.
- Read the event log, state files or live status into the block: it is derived from config and
  the catalog alone.
- Add a config key to turn it off.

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

### `tumwater prompt --edit <n> --at <duration>` re-defers a queued prompt in place, and `--at now`
  delivers it at once, instead of making the operator cancel and re-queue it (planned 2026-11-23 by
  the plan role; independent of every other entry — no `## Planned` entry or unmerged change takes
  these files, and it adds no clause to a surface the post-review plans edit; touches
  src/cli/cli-command-args.ts src/inbox/inbox-edit.ts src/inbox/prompt-commands.ts
  src/cli/cli-help-text.ts docs/cli.md test/cli-command-args.test.ts test/prompt-commands.test.ts
  test/inbox-edit.test.ts test/help.test.ts)

**Goal.** `--at <duration>` is the only way to defer a prompt, and `assertPromptQueueOnlyFlags`
(src/cli/cli-command-args.ts) refuses it beside every queue verb: `refuseQueueOnlyFlag("--at",
scan.atFlag >= 0)` fires for `--edit` unconditionally, while `--file` and `--attach` there are
exempted with `&& scan.editFlag < 0`. So an operator who queued `--at 2h` and changes their mind
must `--cancel <n>` and re-enqueue: the re-queued prompt lands at the **back** of its role's queue
with a fresh enqueue stamp, and its `--attach` images must be re-read. `prompt --edit` already
carries the marker over unchanged — `editPromptAtFile` writes
`(deferral !== null ? notBeforeMarker(deferral) : "") + composed` after `const deferral =
notBeforeMs(oldFileText)` (src/inbox/inbox-edit.ts) — so the writer is one argument away from
*replacing* it. `grep -rn "re-defer\|redefer\|edit --at" PLANS-DONE.md BUGS-FIXED.md PLANS.md`
finds no entry that plans or shipped this; the two `--at`-in-edit assertions that exist
(test/cli-command-args.test.ts, `parsePromptArgs --edit refuses the sibling modes and --at` and
the `--edit … --file … --at` case) pin today's `--at only queues a prompt` refusal.

**Approach (one rule: `--at` on an edit replaces the deferral; `--at now` removes it).**

- src/cli/cli-command-args.ts:
  - `assertPromptQueueOnlyFlags`: `--at` moves to the `--file`/`--attach` shape,
    `refuseQueueOnlyFlag("--at", scan.atFlag >= 0 && scan.editFlag < 0)`, and the helper's doc
    comment's "`--file` and `--at` have nothing to mean in the read-only and destructive modes"
    sentence names `--edit` as the mode that accepts all three. `--list`, `--show`, `--cancel` and
    `--top` still refuse `--at` with the same wording.
  - `parsePromptDeferral`: accept the sentinel `now` before `parseDurationFlag` — when
    `args[atFlag + 1] === "now"` set `atDelayMs = 0`, else today's
    `parseDurationFlag("--at", …)` + `failOverDurationCap("--at", atDelayMs, PAUSE_FOR_MAX_MS)`.
    `0` means "deliver at once". Its doc comment's "an edit keeps the target prompt's existing
    deferral … so a --at alongside it has nothing to mean" is replaced by the new rule. A bare
    `--at` still fails `--at needs a value` and a bad value `--at needs a duration like 45s, 90m,
    1h30m, or 2d`; `now` bypasses both because it is checked before the parse.
  - `PromptArgs`: the `edit` member gains `atDelayMs: number | null` (the `enqueue` member keeps
    its own). `editPromptArgs` claims the pair in all three of its token accounting sites — add
    `...f.atClaim` to the `--file` branch's `failStrayArg`, to the preceding-token `continue`
    condition, and to the typed-text `textTokens` skip loop — so `--at 5m` never becomes
    replacement text and a token outside a claimed pair is still refused as
    `unexpected argument … — with --edit the replacement text comes after the position`.
- src/inbox/inbox-edit.ts: add `export type PromptDeferralEdit = { mode: "keep" } | { mode: "deliver" } | { mode: "defer"; atMs: number }`
  and a trailing optional parameter `deferral?: PromptDeferralEdit` (default `{ mode: "keep" }`) to
  `editPromptAtFile`, `editRolePrompt`, `editQueuedFile` and `editListedPrompt`. In
  `editPromptAtFile` the carried value becomes
  `const carried = deferral === undefined || deferral.mode === "keep" ? notBeforeMs(oldFileText) : deferral.mode === "deliver" ? null : deferral.atMs;`
  feeding the existing `(carried !== null ? notBeforeMarker(carried) : "") + composed` write, so
  the marker stays the writer's own shape and the image-reference and cap logic are untouched.
  `src/gui/gui-prompt-commands.ts`'s `/api/prompt-edit` handler keeps its five-argument
  `editQueuedFile` call, so the dashboard's edit keeps carrying the deferral over unchanged.
- src/inbox/prompt-commands.ts: `runPromptEdit`, `editTypedQueuedPrompt` and `editBareQueuedPrompt`
  take the parsed `atDelayMs: number | null`, map it to the writer's choice
  (`null` → `keep`, `0` → `deliver`, `> 0` → `{ mode: "defer", atMs: Date.now() + atDelayMs }` —
  the same `Date.now() + atDelayMs` `runPromptSubmit` uses), and pass it to `editQueuedFile`,
  `editRolePrompt` and `editListedPrompt`. In `editBareQueuedPrompt` the unchanged-buffer no-op
  guard becomes `after.trim() === body.trim() && images === undefined && atDelayMs === null`, so
  bare `--edit <n> --at 2h` opens the editor and a saved buffer that only re-defers still writes.
  `runPromptSubmit` treats a `0` delay as no deferral (`dueMs` stays `undefined`), so enqueue
  `--at now` queues deliverable and prints today's plain `added to … inbox` line.
- The reply, so the operator sees the new time: `sayPromptOutcome` gains an optional trailing
  `notBefore?: number | null` (the epoch ms the prompt will deliver at, or `null` for cleared).
  When present, the prose line appends ` — delivers in ${durationLabel(atDelayMs)}` for a set
  deferral or ` — delivers now` for a cleared one after the `edited: <preview>` text, and `--json`
  adds `notBefore` (the epoch ms, or `null`) to the same `{ position, role, status, preview }`
  object. Absent the argument, the cancel/top/deferral-less-edit replies stay byte-identical, and
  the `gone` and `noChange` branches print nothing extra.
- Docs and help, same commit: the three `tumwater prompt --edit …` stanzas in
  src/cli/cli-help-text.ts add `[--at <duration>]` to the usage line and one prose clause naming
  the replacement rule, the `now` sentinel and the 90d cap;
  docs/cli.md's `Steer the project` row — the one long table row carrying the whole
  `tumwater prompt --edit …` description, beside its existing `capped at 90d` for `--at` — gains
  the matching clause (the `cli-doc` cap scan searches the whole row, so the bound need not be
  repeated).

**Files touched:** src/cli/cli-command-args.ts, src/inbox/inbox-edit.ts, src/inbox/prompt-commands.ts,
src/cli/cli-help-text.ts, docs/cli.md, test/cli-command-args.test.ts, test/prompt-commands.test.ts,
test/inbox-edit.test.ts, test/help.test.ts.

**Acceptance criteria.**

- `parsePromptArgs(["--edit", "1", "new text", "--at", "5m"])` returns
  `{ mode: "edit", role: null, position: 1, text: "new text", attachPaths: [], atDelayMs: 300000, json: false }`
  — the `--at 5m` pair is claimed, never part of `text` — and
  `parsePromptArgs(["--edit", "1", "--at", "now"])` returns `atDelayMs: 0`. Every existing
  `deepEqual` on an edit-mode return in test/cli-command-args.test.ts gains `atDelayMs: null` and
  still passes; `--list`, `--cancel`, `--top` and `--show` with `--at 1h` still exit 1 with
  `--at only queues a prompt` (test/cli-prompt-strictness.test.ts's `--top` and `--show` loops
  unchanged).
- `tumwater prompt --edit 1 "new text" --at 2h` against a queue holding one prompt defers by two
  hours: `tumwater prompt --list --json` for that role reports the entry's `notBeforeMs` ≈ two
  hours ahead (a fresh value, not the one the entry carried), and the entry keeps the same
  position, the same queue-file name (hence the same enqueue stamp), and — when it carried an
  image — the same `[image attached: …]` line.
- stdout of that command matches `/^edited: new text — delivers in 2h$/` (the no-`--role` form
  prefixes `(role):` as today), and `--json` prints
  `{ position, role, status: "edited", preview, notBefore }` with `notBefore` the delivery time.
- An entry with a pending deferral edited with `--at now` comes back marker-free:
  `notBeforeMs(queue-file text)` is `null`, `--list` shows that row's `(queued <age> ago)` age
  suffix again instead of `(delivers in …)`, and a `--json` edit reply carries `notBefore: null`.
  With no `--at` at all, `test/prompt-commands.test.ts`'s "prompt --edit keeps a pending --at
  deferral: same countdown, not doubled or dropped" and test/inbox-edit.test.ts's
  "editRolePrompt carries a pending --at deferral over — same not-before time, new content, no
  doubled marker" pass unedited.
- Bare `tumwater prompt --edit 1 --at now` with an editor whose buffer is untouched writes the
  queue file marker-free and prints the `edited:` line, not `prompt 1 unchanged`; with a `--at`
  absent and an untouched buffer it still prints `prompt 1 unchanged` and writes nothing.
- `--at 91d` and `--at 0m` with `--edit` fail with today's messages (`--at is capped at 90d (got
  91d)` / `--at needs a duration like 45s, 90m, 1h30m, or 2d`), a bare `--at` fails `--at needs a
  value`, and in each case the queue file is byte-identical afterwards.
- `tumwater prompt --at now "text"` enqueues deliverable: `notBeforeMs` of the new file is `null`
  and stdout is today's `added to the director's inbox` (no `delivers in 0s`).
- `editQueuedFile(root, role, file, text)` and `editListedPrompt(root, scope, position, text)`
  called with four/five arguments behave exactly as today, so `/api/prompt-edit`'s response and
  test/gui-prompt-commands coverage gain no field.
- `tumwater help prompt` shows `[--at <duration>]` on each `--edit` form, and the `cli-doc`,
  `docs-commands`, `backlog-structure` and `stage` checks stay green with the docs/cli.md clause.

**Do not:** change `notBeforeMarker`/`notBeforeMs`/`stripNotBeforeMarker` or the marker's shape;
add an endpoint, dashboard control or `/api/prompt-edit` body field; let `--top` keep a deferral
that `--at` did not set; accept `--at` with `--list`, `--show`, `--cancel` or `--top`; add a
`--no-at`/`--clear` flag; print a `delivers in 0s` confirmation anywhere.

## Done
