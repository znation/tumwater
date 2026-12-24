# Backlog

This is the operator's view of what the team is carrying — open, in flight, done, and refused. You
write, sharpen, reorder and retire entries here too, usually through your own agent; the roles that
act on it are plan (adds and retires `## Planned` entries), feature (claims, completes, refuses, and
reports plan defects on `## Planned`), and bugfix (claims, fixes, and refuses `## Open`).
Refusals carry a note so the record shows an entry was
considered and set aside on purpose, and every state change is dated so staleness is visible.

## Planned

### Give ACP `/wake` the `--list` and `--cancel <n>` forms the CLI's `wake --list`/`wake --cancel <n>` and the dashboard's wake-cancel already carry — `tumwater wake --list` prints every pending scheduled wake earliest-first through `renderWakeList`'s numbered lines over `listWakes`'s pending read (the `in <duration> — <roles>` fragment `wakeRowFragment` builds, the `no scheduled wake pending` empty line included) and `tumwater wake --cancel <n>` drops the Nth as that list numbers it over `cancelWakeAt`, answering `cancelled scheduled wake <n> (in <duration> — <roles>)` on a hit and `no scheduled wake at position <n> (N scheduled wake pending)` on a miss — while the dashboard's Wake-later menu and role drawer cancel pending wakes through the same cores (the intent layer's `cancelWakes` names the dashboard's POST /api/wake-cancel) — but ACP's `/wake` is fire-and-schedule only: `wakeHandler` parses role words, `all` and the trailing `in <duration>` and nothing else, so a rest carrying `--list` or `--cancel` refuses today through `resolveRoleWord`'s unknown-role wording — an operator on the phone who scheduled a wake (`/wake feature in 2h`) can neither see it pending nor drop it without leaving the session, while the two forms could answer the CLI's own prose through two new deps — the fix adds the two forms to `wakeHandler` ahead of the timed/words parse: rest exactly `--list` answers `deps.listScheduledWakes(ctx.root)` and rest exactly `--cancel <n>` (`positionFromWord` over the second word) answers `deps.cancelScheduledWake(ctx.root, n)`, and every other rest carrying `--list` or `--cancel` refuses with one usage sentence naming the forms, recording nothing — two new required `TeamControlDeps` members after `wakeRoles`, wired in `defaultTeamControlDeps` to the intent layer's own functions — `renderWakeList` over `listWakes` team-wide through a new module-private helper, and `cancelWakeAt` without the `--expect-id` guard the prose list strips by design (the wake id never appears in the phone reply as the prompt id never appears in `/inbox`, and the CLI's unguarded default carries the same shift window) — and the wake COMMANDS row, docs/paseo.md's `/wake` row and the two ACP test fakes following; the bulk drop-all `wake --cancel` (no `<n>`) and the `--role`-scoped list stay on the CLI and the dashboard — a destructive bulk drop is the one form the phone surface does not carry by default, and role-scoped numbering is a later entry if its gap proves real (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `/reviews --accept` entry but takes different lines of each — the wake COMMANDS row, `wakeHandler`'s two arms, the two deps after `wakeRoles` and the `/wake` docs row versus the reviews row, `reviewsHandler`'s `--accept` arm, the dep after `showPostReview` and the `/reviews` docs row — so the two merge in either order and a later merger rebases on the earlier's insertion lines; within the two test files' fake literals the wake members land beside `wakeRoles`, a different line from the accept member after `showPostReview`; the one shared hunk is the `/help` pin test in test/acp-commands.test.ts, which the reviews entry updates for its reviews row and this entry extends with a wake-row assert — adjacent assertion lines of the same test, a simultaneous merge rebases there; no shipped wake pin moves: the new arms take only rests carrying `--list`/`--cancel`, which no existing pin uses; re-read the handler, the COMMANDS row, the docs row, the deps, the fakes and the /help pin at implementation time because main moves)

**Goal.** From a Paseo session over an initialized checkout, `/wake --list` answers the CLI's `wake --list` prose for the whole team — one numbered line per pending scheduled wake, earliest first, each the `in <duration> — <roles>` fragment, numbered by the positions `/wake --cancel <n>` consumes — and `no scheduled wake pending` when no wake is pending. `/wake --cancel <n>` drops the Nth pending wake as that list numbers it: a hit answers `cancelled scheduled wake <n> (in <duration> — <roles>)` and removes that wake's marker file, a miss answers `no scheduled wake at position <n> (N scheduled wake pending)` with every marker file unchanged. Every rest that is not a role list, `all` or an `in <duration>` form and carries neither `--list` nor `--cancel` answers byte-identically to today; every rest carrying `--list` or `--cancel` that is not exactly one of the two forms refuses with the usage sentence naming them and records no dep call. The fire and schedule arms — `/wake feature`, `/wake all`, `/wake feature in 45m` — answer byte-identically to today.

**Approach.** (1) src/acp/acp-commands.ts — two new required `TeamControlDeps` members after `wakeRoles`, each with a doc comment naming its CLI twin: `listScheduledWakes: (root: string) => string` (the CLI's unscoped `wake --list` prose) and `cancelScheduledWake: (root: string, position: number) => string` (the CLI's `wake --cancel <n>` confirmation). `defaultTeamControlDeps` wires them beside `wakeRoles`: `listScheduledWakes: (root) => wakeListText(root)` over a new module-private helper `wakeListText(root)` = `renderWakeList(listWakes(root, undefined, now), now)` with one `Date.now()` read — the whole team's pendings, no `--role` scope, the `no scheduled wake pending` empty line included — and `cancelScheduledWake: (root, position) => cancelWakeAt(root, position)` (the intent layer's own confirmation: the hit and miss sentences verbatim, `now` defaulting inside; no `expectedId`, so the `moved` outcome is unreachable and the CLI's list-changed refusal never rides the phone form). Imports gain `cancelWakeAt`, `listWakes` and `renderWakeList` from `../operator/operator-intent.js` beside the file's existing `requestWake` import. `wakeHandler` gains the two forms ahead of the timed/words parse: rest exactly `--list` returns `deps.listScheduledWakes(ctx.root)` verbatim; rest exactly `--cancel <n>` with `positionFromWord(rest[1])` non-null returns `deps.cancelScheduledWake(ctx.root, number)` verbatim; every other rest carrying `--list` or `--cancel` — bare `--cancel`, `--cancel 0`, `--cancel x`, `--list extra`, `--cancel 1 extra`, `feature --list`, `all --cancel` — throws "wake takes `--list` or `--cancel <n>` on its own — the pending scheduled wakes — or role ids or `all`, with an optional `in <duration>`" in the file's existing `throw new Error` voice, reading and recording nothing. The role parse, `all` handling, `in <duration>` parse and every existing throw are untouched. (2) The `wake` COMMANDS row widens: inputHint `[--list | --cancel <n>] | <role…> | all [in <duration>]` and description "wake roles now, or at a time, or list the pending scheduled wakes or drop one" — the picker and `/help` derive from the table; the name is unchanged, so the offered-names pin does not move. (3) docs/paseo.md — the `/wake` row (today `| /wake <role…> \| all [in <duration>] | wake roles now, or at a time |`) gains the two forms in its forms cell and the same description clause at its end; re-read the row at implementation time. No CLI shell, no operator-intent/operator-requests/team-state edit, no dashboard file, no plugin file, no role prompt, no plans/paseo-acp.md change (the dated audit record stays — its `/wake` row already lags the shipped surface by omitting `in <duration>`, a lag the living docs outgrow) and no docs/invariants.md edit (INV-A6 pins `numberedList`/`renderWakeList`'s own numbering and empty wording — the ACP read consumes the same renderer, so the guarantee is unchanged and its Binds and Pinned-by lists stay true); the bulk drop-all `wake --cancel`, the `--role`-scoped list and `--expect-id` stay on the CLI and the dashboard.

**Files touched.** src/acp/acp-commands.ts (the two `TeamControlDeps` members and their doc comments; `defaultTeamControlDeps`'s two wirings, `wakeListText` and the three imports; `wakeHandler`'s two arms and usage refusal; the `wake` COMMANDS row's inputHint and description); docs/paseo.md (the `/wake` row); test/acp-commands.test.ts (the fake's two new members with call records, the new pins below, and a `/wake` row assert added to the "/help lists the offered commands with their argument shapes" pin); test/acp-backlog-commands.test.ts (the fake's two new members as unused stubs; the real-core arm pins below).

**Acceptance criteria.** Given a tmpdir root (tmpdir(), test/fixtures/repo-fixtures.ts) seeded through `requestWake(root, roles, inMs)` — the scheduled core the CLI's own rig seeds through (test/cli-wake-expect-id.test.ts's import), marker files read back from `scheduledWakeDir(root)` as that rig's `wakeFiles` does — with a `feature` wake seeded at `2 * 3600_000` first and a `director` wake at `4 * 3600_000` second: (1) the real-core arm (`defaultTeamControlDeps`) — `/wake --list` answers "1. in 2h — feature" then "2. in 4h — director" (numberedList's `N. item` lines over `wakeRowFragment`'s fragment; the stable hour-granular fragment is the CLI's own pinned shape — `cancelled scheduled wake 2 (in 2h — feature, qa)` in test/cli-operator-commands.test.ts — and if the renderer's rule words a seeded deadline differently the pin follows `humanUntil`'s documented rule, never the handler); a root with no pending wake answers `no scheduled wake pending` verbatim. (2) `/wake --cancel 1` answers `cancelled scheduled wake 1 (in 2h — feature)`, the feature marker file is gone from `scheduledWakeDir(root)` and the director wake remains — `/wake --list` afterwards answers "1. in 4h — director". `/wake --cancel 5` over the one-remaining-pending root answers `no scheduled wake at position 5 (1 scheduled wake pending)` — the CLI's own pinned miss shape — and removes nothing. (3) The fake-driven arm records `listScheduledWakes` and `cancelScheduledWake:<n>` in `calls` and answers the fake's prose verbatim; the calls record wakes and commits nothing. (4) Each of `/wake --list extra`, `/wake --cancel`, `/wake --cancel x`, `/wake --cancel 0`, `/wake --cancel 1 2`, `/wake feature --list` and `/wake all --cancel` answers the usage sentence and records no dep call. (5) The fire and schedule pins pass unedited — `/wake director feature`, `/wake all`, `/wake feature in 45m` (call records unchanged), the bare-trailing-`in` and `all`-alone throws, and `/wake feature-1`'s instance-key refusal — `/help` shows the wake row with the widened inputHint and description, and docs/paseo.md's `/wake` row names the two forms.

**Anchors verified at main a5fa4c72b** (re-synced after main moved mid-run: the merged `/questions --answered` and `/inbox` top/bottom entries and the merged `/reviews --accept` plan, the questions-scan coverage pair and the wake-tail guard — the guard changed the `wakeAsker` dep's shape, not the pending-wake functions below). The handler and its surface — `wakeHandler`'s shipped fire/schedule-only dispatch, `resolveRoleWord` (over `parseRoleFlag`) and `positionFromWord` (`parsePositiveInt` — a non-positive or non-number word answers null) in src/acp/acp-commands.ts; the `wakeRoles` member of `TeamControlDeps` and its `requestWake` wiring in `defaultTeamControlDeps`; the `wake` COMMANDS row (inputHint `<role…> | all [in <duration>]`). The intent layer (called as it stands, never edited) — `cancelWakeAt`/`cancelWakeAtOutcome` (the hit and miss sentences), `listWakes`, `renderWakeList`, `wakeRowFragment` and `noWakePending` in src/operator/operator-intent.ts; the cores `cancelScheduledWakeAt`/`pendingScheduledWakes` in src/operator/operator-requests.ts; `scheduledWakeDir` in src/paths.ts; `plural`'s count rule in src/text/phrases.ts. The prose contract — the CLI's hit and miss pins in test/cli-operator-commands.test.ts and test/cli-operators.test.ts, the `requestWake` seeding rig and `wakeFiles` read-back in test/cli-wake-expect-id.test.ts. The pins — test/acp-commands.test.ts's `fakeDeps` (its `wakeRoles` record is the pattern), its wake section pins and the "/help lists the offered commands with their argument shapes" pin; test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal. The records — docs/paseo.md's `/wake` row; docs/invariants.md's INV-A6 pins the renderer only (no ACP wake pin beyond it, grep verified).

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the CLI's pinned hit and miss sentences, `noWakePending`'s literal, numberedList's `N. item` shape — never from calling `cancelWakeAt` or the handler to compute them. One plausible bug per side the pins must catch: the `--list`/`--cancel` check left behind the role parse (a rest resolving through `resolveRoleWord` as an unknown role word before the arm runs) fails pin (1), and the two deps swapped (cancel answering the list prose) fails pin (2)'s hit wording.

### Give ACP `/plan` and `/bug` the `--retire <n> [--reason <text>]` form the CLI's `tumwater plan --retire <n>`/`tumwater bug --retire <n>` and the dashboard's drawer Close-without-building/fixing already carry — `tumwater plan --retire <n> [--reason <text>]` moves the nth `## Planned` entry to `## Done` as a retired record over `retirePlan` (src/backlog/backlog-write-retire.ts), the bug twin moves the nth `## Open` entry to `## Fixed` over `retireBug` — each keeping the body and adding the retired heading stamp and a first `**Retired … by the user[: <reason>]**` audit line, committing the file on main under `tumwater(operator): Retire <kind>: <title>` and answering `retired <kind> in <file>: <title>`, waking no role — but ACP's `/plan` and `/bug` carry only filing, `--list` and `--show <n>`: `fileBacklogHandler` falls through every other rest to filing, so `/plan --retire 2` files an entry titled "--retire 2" today (the merged `--show` entry's criterion 5 says a rest that is not the `--show <n>` form still files) — an operator steering from a phone who reads a stale plan in `/plan --list` has no way to close it without leaving the session, while the form could answer the CLI's own retired line through one new dep — the fix adds a `--retire` arm to `fileBacklogHandler` ahead of the filing fall-through: rest of exactly `--retire <n>` or `--retire <n> --reason <text>` (every word after `--reason` verbatim, joined with spaces, as the reason) answers `deps.retireBacklog(ctx.root, kind, n, reason)` inside the `--list` arm's `withCliWording` wrapper — the core's out-of-range `fail()` wording becomes the refusal sentence — a `committed: false` reply answering the rolled-back sentence instead of the retired line, and every other rest carrying `--retire` refusing with one usage sentence naming the two forms, recording nothing — one new required `TeamControlDeps` member after `showBacklog` (the CLI's retire write without its `--expect-title` guard), the plan and bug COMMANDS rows' inputHint and description appending the form, docs/paseo.md's two rows following, and the two ACP test fakes' new member plus the handler, real-core and `/help` pins; the `--expect-title` guard, `--json` and the `--cancel`/`--top`/`--bottom`/`--release`/`--edit` verbs stay on the CLI and the dashboard — the guard serves the script surface's stale position, and each further verb is its own entry if its gap proves real (planned 2026-12-23 by the plan role; standalone — no sibling series; shares src/acp/acp-commands.ts, docs/paseo.md and the two ACP test files with the waiting `/reviews --accept` entry but takes different lines of each — the plan/bug COMMANDS rows, `fileBacklogHandler`'s `--retire` arm and the dep after `showBacklog` versus the reviews row, `reviewsHandler`'s `--accept` arm and its deps after `showPostReview`; within the two test files' full fake literals the new member lands after `showBacklog`, a different line from that entry's reviews-adjacent members; the new `/help` row pin lands in test/acp-backlog-commands.test.ts beside the questions row pin while that entry's reviews-row assert update lands in test/acp-commands.test.ts — so the two merge in either order and a later merger rebases on the earlier's insertion lines; re-read the handler, the rows, the docs rows and the fakes at implementation time because main moves)

**Goal.** From a Paseo session on an initialized checkout, `/plan --retire <n> [--reason <text>]` moves the nth `## Planned` entry (as `/plan --list` numbers it) to `## Done` as a retired record — closed without being built — the heading gaining its `— retired <today> by the user` stamp and the body keeping its text under a first `**Retired <today> by the user**` line (`: <reason>` appended when a reason is given; the stamp's "by the user" the core's fixed wording, as the CLI's retire prints), PLANS.md committed on main under `tumwater(operator): Retire plan: <title>`, and the reply the CLI's retired line `retired plan in PLANS.md: <title>` — one line, no wake, retiring closing an entry without building it. `/bug --retire <n> [--reason <text>]` is the twin — the nth `## Open` entry to `## Fixed`, subject `tumwater(operator): Retire bug: <title>`, reply `retired bug in BUGS.md: <title>`. A position past the end answers the CLI's own locateEntry refusal — `no planned feature at position <n> (<count> in PLANS.md)` with `validPositionRange`'s ` — valid: 1-N` tail, the bug twin naming the open bug and BUGS.md — and writes nothing. A commit that fails rolls the file back and answers the rolled-back sentence, never the retired line. Every rest carrying `--retire` that is not exactly `--retire <n>` or `--retire <n> --reason <text>` refuses with the usage sentence naming the two forms and records no dep call. Filing (`/plan <title>` + body lines), `--list` with its filters and `--show <n>` answer byte-identically to today.

**Approach.** (1) src/acp/acp-commands.ts — one new required `TeamControlDeps` member after `showBacklog`, with a doc comment naming its CLI twin: `retireBacklog: (root: string, kind: "bug" | "plan", n: number, reason: string | undefined) => Promise<{ file: string; title: string; committed: boolean }>` — the CLI's `plan --retire <n> [--reason <text>]`/`bug --retire` write without its `--expect-title` guard: it moves the nth entry over the kind's exiting writer, commits the file on main, and answers whether the commit landed. `defaultTeamControlDeps` wires it as an inline arrow — `const retired = kind === "plan" ? retirePlan(root, n, reason) : retireBug(root, n, reason)`, then `commitOperatorBacklogEdit(root, retired.file, stampedSubject("operator", \`Retire ${kind}: ${retired.title}\`))`, answering `{ file, title, committed }` — importing `retirePlan` and `retireBug` from ../backlog/backlog-write-retire.js beside the file's imports (`commitOperatorBacklogEdit` and `stampedSubject` are already imported: the `commitOperatorEdit` wiring and the `/answer` handler use them). `fileBacklogHandler` gains the arm between the `--show` arm and the filing fall-through: `rest[0] === "--retire"` — `positionFromWord(rest[1])` for the position (the `--show` arm's parse; 0 and non-integers answer null), the reason shape `rest.length >= 4 && rest[2] === "--reason"` with `rest.slice(3).join(" ")` as the reason (every word after `--reason` verbatim, the audit text — a flag-shaped word in it is text, not a rival flag, the arm owning the whole rest), and the form accepted when the position parses and the rest is exactly `--retire <n>` (length 2) or exactly the `--reason` shape; any other rest — missing or non-positive position, a trailing word, `--reason` with no text, a second `--retire` — throws `${kind} --retire takes a position: /${kind} --retire <n> [--reason <text>]` in the file's existing `throw new Error` voice. The accepted form awaits the dep inside `withCliWording(ctx.root, ...)` — the `--list` arm's wrapper, which the async `stopNow` arm already wraps — so the core's out-of-range `fail()` becomes the refusal sentence; a `committed: false` reply answers `Retire rolled back — the commit failed, so ${file} is back at HEAD and the entry stands in its section; redo it with /${kind} --retire <n>.` (the filing arm's rolled-back sentence's shape), and a landed commit answers `retired ${kind} in ${file}: ${title}` — the CLI's say line verbatim. Body lines are ignored by the arm, as the `--list` and `--show` arms ignore them. (2) The plan and bug COMMANDS rows' inputHint appends the form inside the mode bracket — `[--list [--grep <text> | --ready | --held | --older-than <days>] | --show <n> | --retire <n> [--reason <text>]] | <title> + body lines` — and each description appends: plan `, or --retire one as closed without being built`, bug `, or --retire one as closed without being fixed` — re-read the rows at implementation time because main moves. (3) docs/paseo.md — the `/plan` and `/bug` rows follow the same two appends; re-read the rows. No CLI shell, dashboard file, `retirePlan`/`retireBug`/`commitOperatorBacklogEdit` edit, no plugin file, no role prompt, no plans/paseo-acp.md change (the dated audit record stays); the `--expect-title` guard, `--json` and the `--cancel`/`--top`/`--bottom`/`--release`/`--edit` verbs stay on the CLI and the dashboard; `requireReadyRepo` stays in the CLI shells like the session's other writes (grep: no src/acp/ call); no docs/invariants.md edit — INV-B5's family enumeration never listed retire (the CLI's and the dashboard's retire predate it, grep verified) and the new surface upholds the guarantee unchanged; docs/steering.md and docs/cli.md name the CLI's verbs, unchanged; src/operator/operator-guide.ts carries no ACP clause (grep verified — no guide churn).

**Files touched.** src/acp/acp-commands.ts (the `retireBacklog` member and its wiring, the `--retire` arm, the two COMMANDS rows); docs/paseo.md (the two rows); test/acp-backlog-commands.test.ts (the fake member, the handler pins, the real-core pins, the `/help` row pin); test/acp-commands.test.ts (the fake member only).

**Acceptance criteria.** Given a git-backed tmpdir root (`tmpdir()`, test/fixtures/repo-fixtures.ts — the fixture needs a repo on the base branch for the commit arm; seed it with `git init -b main` and a seed commit the way test/acp-commands.test.ts's `git` helper does) holding PLANS.md with `## Planned` entries one and two and a `## Done` section, and BUGS.md with one `## Open` entry:

1. `/plan --retire 2` answers `retired plan in PLANS.md: <second entry's title>`; PLANS.md's `## Done` holds the retired record — the heading's `— retired <today> by the user` stamp, the body kept, a first `**Retired <today> by the user**` line — `## Planned` holds one entry, and the root's latest commit subject is `tumwater(operator): Retire plan: <second entry's title>` (read it from the fixture's git log).
2. `/bug --retire 1 --reason duplicate of the other` answers `retired bug in BUGS.md: <title>` and the retired record's first body line reads `**Retired <today> by the user: duplicate of the other**` — the reason the whole tail after `--reason`, words included — with the bug's `## Fixed` record and the `tumwater(operator): Retire bug: <title>` commit beside it.
3. `/plan --retire 3` with two planned answers the CLI's locateEntry wording — `no planned feature at position 3 (2 in PLANS.md)` with `validPositionRange`'s tail — and writes nothing; `/bug --retire 2` with one open names the open bug and BUGS.md the same way.
4. A fake whose `retireBacklog` answers `committed: false` makes `/plan --retire 1` answer `Retire rolled back — the commit failed, so PLANS.md is back at HEAD and the entry stands in its section; redo it with /plan --retire <n>.` — the rolled-back sentence, never the retired line.
5. `/plan --retire`, `/plan --retire x`, `/plan --retire 0`, `/plan --retire 1 extra`, `/plan --retire 1 --json`, `/plan --retire 1 --reason` (no text) and `/plan --retire 1 --retire 2` each refuse with `plan --retire takes a position: /plan --retire <n> [--reason <text>]` (bug parallel) and record no dep call; `/plan --retire 2` with body lines below the command line still retires (the arm ignores them, as the `--list` and `--show` arms do).
6. The handler↔dep contract pins (fake): `/plan --retire 2` records the member call with `("plan", 2, undefined)` and answers the fake's string; `/bug --retire 1 --reason duplicate` records `("bug", 1, "duplicate")`.
7. `/help` lists `/plan [--list [--grep <text> | --ready | --held | --older-than <days>] | --show <n> | --retire <n> [--reason <text>]] | <title> + body lines — file a plan under PLANS.md ## Planned, or --list the queue, or --show one in full, or --retire one as closed without being built` (bug parallel), pinned in test/acp-backlog-commands.test.ts as the questions row pin does, and docs/paseo.md's table carries both rows — test/docs-paseo.test.ts's every-command-names pin green without an edit to that file.
8. Filing, `--list` (with its filters) and `--show <n>` answer byte-identically to today — their existing pins pass untouched — and the CLI's retire behavior, the dashboard's drawer Close, the status payload and INV-B5's binds are unchanged (their existing tests pass untouched).

**Anchors verified at main df8fc2f5f.** The handler and its surface — `fileBacklogHandler` (the `--list` arm's `withCliWording` wrapper, the `--show` arm's `positionFromWord` parse and usage throw, the filing fall-through), `positionFromWord` over `parsePositiveInt` (src/text/text.ts — 0 and non-integers null), the `TeamControlDeps` members `fileBacklogEntry`/`listBacklog`/`showBacklog` and their `defaultTeamControlDeps` wiring, the plan and bug COMMANDS rows (inputHint `[--list [...] | --show <n>] | <title> + body lines`), `stampedSubject` and `commitOperatorBacklogEdit` already imported in src/acp/acp-commands.ts, and `runInCliIo` awaiting an async fn (src/terminal.ts — the `stopNow` arm's existing async wrap). The CLI's retire shell — `retireAndAnnounce` in src/cli/cli-backlog.ts (`peelValuedFlag` for `--reason`, `parsePositionAndGate`, the commit through `commitBacklogEditOnMain` under the `Retire <command>: <title>` subject, the prose `retired <command> in <file>: <title>`, no wake) and its wiring at src/cli.ts's `runBacklogCommand` (`retireBug`/`retirePlan` as the `retire` core). The cores — `retirePlan`/`retireBug` (src/backlog/backlog-write-retire.ts — exiting writers over `withPrimaryWorktreeLock`, the stamp and audit-line shape in their doc comments) and the out-of-range wording in `locateEntry` (src/backlog/backlog-write.ts — `no <open bug|planned feature> at position <n> (<count> in <file>)` plus `validPositionRange`'s tail); `sectionNoun`'s two nouns. `commitOperatorBacklogEdit` (src/backlog/backlog-commit.ts — the base-branch commit, the rollback on failure, never throws). The dashboard twin — `tryRetirePlan`/`tryRetireBug` and `RetireEntryOutcome` behind `POST /api/backlog-retire` (src/gui/gui-backlog-commands.ts). The pins — test/acp-backlog-commands.test.ts's full `TeamControlDeps` literal (its `showBacklog` stub's line is the insertion point; it already imports `defaultTeamControlDeps` and `tmpdir`), its filing pins and the `commitOperatorEdit:<file>:<subject>` recording pattern (the `/answer` pin), the questions `/help` row pin, the "Filing rolled back" pin, test/acp-commands.test.ts's full literal and its `git` fixture helper (`git init -b main` + seed commit); test/backlog-write-retire.test.ts pins the cores' record shape; no test mentions `--retire` under src/acp/ (grep verified). The records — docs/paseo.md's `/plan` and `/bug` rows; docs/cli.md and docs/steering.md name the CLI's `--retire` verb, unchanged; docs/invariants.md's INV-B5 enumeration carries no retire family (grep verified); src/operator/operator-guide.ts carries no ACP clause (grep verified).

**Tests.** Every expected value comes from a seed the test wrote or contract wording the surfaces spell out — the CLI's retired line, the locateEntry wording, `validPositionRange`'s documented tail, the rolled-back and usage sentences this plan pins — never from calling `retirePlan` or the handler to compute them. One plausible bug per side the pins must catch: the arm missing from the handler (the rest falls through to filing, an entry titled `--retire 2` files) fails pins (1) and (6); a reason parse that keeps only the first word after `--reason` (the audit line losing `of the other`) fails pin (2); a rolled-back commit answered with the retired line fails pin (4).

## Objections

- 2026-12-01 (ci role): Objection 1 — PRINCIPLES.md is edited by the ci role; only the director and steward roles may edit it. The stale head (513/674 lines, 31/11/2 ceiling, 984) is the current measured state; the rejected edit's stale numbers (507/667, 32/11/3, 961) and the third branch's (509/669) were both rejected. The PRINCIPLES.md edit is reverted in this change; the ci role does not edit PRINCIPLES.md.

## Notes

- 2026-12-15 (feature role): PLANS.md's `## Planned` holds the dashboard report/Usage
  payload-to-render entry twice — two byte-identical copies (the second sat directly after
  the failures entry this run moved to `## Done`, so the twins are now adjacent). The twin
  arrived with the bc7268454 merge: the plan run rebuilt PLANS.md from main's tip — which
  carried 4ee93574's report entry — from a base predating it, so the commit re-added a
  heading main already held and the merge kept both (the shape the 2026-12-15 plan note
  below records for 09d53a520). No gate reads for duplicate headings inside PLANS.md:
  live-archive-duplicates compares live sections against PLANS-DONE.md, and the archive
  holds neither copy (the entry is unbuilt), so main stays green while the claim queue
  offers the same entry twice — two feature runs could both build
  test/gui-client-report-payload.test.ts. Recorded for the plan/steward/clean roles per
  their lanes (the ci and plan retirement notes are the precedent: delete the live twin,
  the Needs-review note leaves with the copy). The feature role left both copies untouched
  this run — one entry per run — and built only the failures entry.

- 2026-12-15 (ci role): closed — retired the merge-duplicate `## Planned` copy of the report
  --failures keys-only field-list check: feature 7286eb54 built it and archived the done-stamped
  record in PLANS-DONE.md, but the 5bfac2da rebuild of PLANS.md re-inserted the heading, leaving
  a live twin whose finishedKey matched the archive and reddening
  test/live-archive-duplicates.test.ts at main's tip; feature 0e9f56d8 flagged the copy Needs
  review asking for exactly this retirement. Deleted, not moved to `## Done` (readdedHeadings
  would re-paste the heading into the archive); the Needs-review note leaves with the copy, no
  entry's `requires` clause named it, and no src/test/docs file cites the title, so the archived
  done copy is the record plans-citations resolves against.

- 2026-12-15 (plan role): split Review as a run part 2b/5 into parts 2c/5 (the delegated start:
  the drain still starts each review but runs it on the author runner's `reviewRun` arm, the fix
  landing moves to the renamed pipeline slot, the restart review split goes) and part 2d/5 (the
  scheduling pass starts owed review runs — ownership, priority, holds, the cross-poll claim, the
  VERIFY_TIER permit, the admit bypass — and the drain stops starting reviews) per feature's
  too-large flag on the combined cutover; the flag's atomicity constraint (no intermediate state
  double-runs or starves reviews) keeps 2d/5 behind 2c/5, and parts 3/5 and 4/5's `requires`
  clauses now name part 2d/5, the last part of the cutover. The Needs-review note leaves with the
  split, and the flagged 2b/5 heading goes with it — the halves carry the split body under fresh
  letters: seriesPart's token regex is `[0-9]+[a-z]?` (`2b-i` would parse to no ref), and
  duplicatePlanFinding's part-key arm reads a re-minted label (`2b` again, over new text) as a
  same-part duplicate of the entry still in main's file, so the halves took `2c`/`2d`.
- 2026-12-15 (plan role): closed — retired the stale merge-duplicate `## Planned` copy of the stalled-tool kill docs entry: the feature role flagged it as a plan defect (1eddff5e5) — e7ba1c3a6 built every touch its heading lists, PLANS-DONE.md's `## Done` holds the done-stamped record at its top, and the live copy was re-inserted by 09d53a520 from a pre-move base (another instance of the plan role rebuilding PLANS.md from a main snapshot that main had since moved past), reddening test/live-archive-duplicates.test.ts at main's tip. Deleted-only per the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already carries it, so moving the copy would re-paste the heading); the Needs-review note leaves with the copy, no entry's `requires` clause named it, and plans-citations still resolves against the archived done copy.

- 2026-12-15 (plan role): split Review as a run part 2/5 into parts 2a/5 and 2b/5 per
  feature-2's too-large flag (8c1bfecb): the flagged entry bundled the atomic drain-stop /
  run-start cutover with the new review-run mechanism across 16 src files and five
  subsystems. 2a/5 is the mechanism in isolation (the runner pipeline's review arm,
  `reviewing` on RunnerState, the event kind/commit fields, outcome isolation, the role-card
  label) with the drain still starting every review — no behavior change; 2b/5 is the
  cutover (scheduling ownership/priority/holds, the drain stops starting reviews, the slot
  rename, the restart split) and names 2a/5 as its prerequisite, per the flag's constraint
  that the drain-stop and run-start halves land together. The part tokens stay lettered
  (backlog-parts.ts supports a `2a` token and matches series + token), so the series keeps
  its /5 shape against the archived part 1/5 done record; parts 3/5 and 4/5's `requires`
  clauses now name part 2b/5 (3/5 deletes the `postReview` slot the cutover renames; 4/5's
  `reviewing` state only occurs once review runs start). The Needs-review note is removed
  with this split.

- 2026-12-15 (plan role): closed — retired the merge-duplicate `## Planned` copies of the Review
  as a run series: main carried two copies of each of parts 2/5–5/5, and a part 1/5 copy beside
  its archived done record (e57745b7 built the entry and archived it, moving only its claimed
  copy), whose finishedKey matched the archive's non-retired record and reddened
  test/live-archive-duplicates.test.ts. The second copy of each of parts 2/5–5/5 moved to
  PLANS-DONE.md ## Done with a `retired 2026-12-15 by the plan role` stamp and `duplicate of`
  evidence; the part 1/5 twin is deleted, not moved (the archive already carries its done record
  under the same finishedKey, so moving it would re-paste the heading). Part 2/5's `requires
  Review as a run part 1/5 landed` now resolves against the archived done record.

- 2026-12-15 (plan role): closed — retired the orphaned live copy of the Glossary-table sync
  entry: the feature role built it and merged it (4f907f50e), archiving the done record in
  PLANS-DONE.md ## Done, but its parent (ca15f5372) held the entry twice under `## Planned` — a
  concurrent-merge race — and the feature moved only the claimed copy. The surviving twin was
  byte-identical to the archived record minus the Done stamp, and its finishedKey matched the
  archived heading, so test/live-archive-duplicates.test.ts failed at main's tip. Deleted-only per
  the merge-duplicate shape (readdedHeadings counts the full heading text and the archive already
  carries it, so moving the copy would re-paste the heading); no src/test comment cites the title,
  and plans-citations resolves against the archived done copy.

- 2026-12-15 (clean role): retired the merge-duplicate `## Planned` copy of the glossary-table
  sync plan: feature 4f907f50 built it and archived the done-stamped copy in PLANS-DONE.md, while
  an identical unstamped copy stayed live under `## Planned` (the parent ca15f537 held two copies;
  the feature commit deleted one and archived the other, leaving the first), reddening
  test/live-archive-duplicates.test.ts on main. The live copy is deleted, not moved to `## Done`
  (readdedHeadings would re-paste the heading into the archive); it is byte-identical to the
  archive copy apart from the done stamp, carries no defect note, and no src/test/docs/plans/scripts
  file cites the title, so plans-citations still resolves against the archived copy.

- 2026-12-14 (steward role): closed — retired the merge-duplicate `## Planned` copy of the
  design-doc status-clause scan: wholly built on main (5351d0b6c; test/design-doc-headers.test.ts
  exists) and the done-stamped copy is archived in PLANS-DONE.md. The live copy is deleted, not
  moved to `## Done` (readdedHeadings would re-paste the heading into the archive), and no src/test
  comment cites the title, so plans-citations still resolves. Third instance of the plan role
  re-adding an archived entry from a stale base; the feature's Needs-review note asked for exactly
  this retirement.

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

- 2026-12-15 (bugfix role): BUGS.md's "A landed reviewer fix is queued for its own post-merge
  review under the original change's summary" closed — `settleMergedReviewerFix` now re-queues a
  landed fix under its own claims (the fix commit's subject and body as the entry's summary and
  body, plus a `repairs` field naming the reviewed commit), `commitReviewerFix` takes its
  subject's first reason from a rejection's findings only, and `buildReviewPrompt`'s preamble
  tells the reviewer a repair is judged against its own claims. Part 3/5's settle step ("queue the
  fix's own review, as `settleMergedReviewerFix` does today") must carry the same rule when it
  re-implements the settle outside the deleted landing path — recorded for the plan role per the
  bug's fix sketch, which names this fold.
- 2026-12-16 (feature role): Built the /api/diff payload-to-render entry — new
  test/gui-client-diff-payload.test.ts, test-only, no src or shared file edited. Two corrections
  to the entry's claims, both verified during the build: (1) the overlaps seed needed a third
  overlap under a subdirectory (qa+bugfix appending to docs/guide.md) because the pin's two
  top-level rows serve no directories, so pendingOverlapDirs is empty and the Folder picker is
  omitted — the acceptance criterion "the Folder picker offering the served directories" is only
  exercisable with a nested path; (2) the drift-check claim that no server pin names the roster's
  `state` is wrong: test/gui-endpoints.test.ts's fresh-repo degradation test asserts
  `r.state === "no-base"` on the served team document, so dropping `state` from collectTeamChanges
  reddens that pin too. The `branch` drift (the criterion's other option) ran as written:
  dropping `branch` from the team collector reddened only the new file while gui-endpoints and
  gui-client-pending stayed green (185/185 across the three suites after restoring).
- 2026-12-16 (feature role): Built the stop-schedule payload-to-render entry — new
  test/gui-client-stop-schedule-payload.test.ts, test-only, no src or existing test edited. One
  correction to the entry's rig claim, verified during the build: the plan's "openPopover
  stand-in" cannot be injected — the shared-operator region in the eight-region chain declares
  openPopover as a function declaration, and a function declaration in the rig's scope shadows
  any injected parameter of the same name (verified with node). What was built instead: the real
  openPopover over a document.createElement stand-in answering { querySelector: () => null } and
  a stopwrap slot stand-in whose appendChild record is the openStopMenu → openPopover("stopwrap")
  call's evidence — the menu-opener arm asserts that record. All six drift checks ran as written
  (client- and server-side renames of inSeconds and cancel, the path string, sendRequestResult's
  message — each confirmed red on the new file and restored byte-identical); for the message
  rename the cancel arm stays green by design — handleStopSchedule's cancel branch sends its own
  sendJson, not sendRequestResult — and with the served-document pin updated to the drifted
  shape the answer-back flash assertion is what reddens.
- 2026-12-19 (clean role): the fakes catalog's pin covers 3 of its 12 modules —
  test/fakes-catalog.test.ts exercises only transient, time and log; process.ts has never been
  pinned there (it rides test/fixtures/doctor-fixtures.ts into the doctor tests), and the model
  shims, gh, command runner, fake-res and session-record are exercised through their consumer
  tests. The confirm-families guidance fragment (landed 05a6ba364) and the catalog test's header
  both claimed the pin covered every module; the clean role reworded both to name what the pin
  covers. For coverage: extending the catalog pin to the remaining nine modules — one contract
  test each, per the fragment's grow-the-family rule — is the open gap; the 2026-10-04 landing
  (8bce70cb1) shipped process.ts unpinned from the start.
- 2026-12-20 (feature role): the three repair passes' caller sentences are now incomplete —
  dropReaddedArchiveCopies (src/merge/merge-readded-archives.ts), dropStrayPlaceholders
  (src/merge/merge-stray-placeholders.ts) and dropReaddedPlannedCopies
  (src/merge/merge-readded-planned.ts) each document "Callers run this under the merge lock,
  between `rebaseOntoMain` and the fast-forward", but since the land-arm wiring (this run's
  entry, under `## Done`) `steerToMain`'s replay arm (src/operator/operator-land.ts) also
  calls all three under the same merge lock, between the successful `replayIn` and
  `ffMainToOrWhy`, re-reading the worktree head after them because the drops amend it — and
  the waiting fourth-pass entry will add a fourth call site on the team path. My entry scoped
  "no src/merge edit", so the comments stand; recorded for the clean role to name both call
  sites in the three sentences.

## Done
