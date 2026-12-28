# Invariants

What each subsystem promises, stated where a fixer can read it. A bug report often says what
broke without saying what the code was supposed to guarantee; this register is that guarantee,
grouped by the boundary it binds. Read the section for the code you are about to change before
you reconstruct its contract from the tests and the surrounding code.

Each entry:

- **id** — stable, so a bug or a review can name it (`INV-A1`). Ids never change; an entry that
  is retired is struck through and dated, never renumbered. Each section takes the next unused prefix; after `INV-Z`
  prefixes run on in two letters (`INV-AA`, `INV-AB`, …).
- **Guarantee** — one sentence, described from the code's side.
- **Binds** — the modules and surfaces the guarantee spans.
- **Pinned by** — the `test/...` case(s) that enforce it. A cited test must exercise the
  guarantee, not merely touch the module; if a test is renamed or moved, update the citation in
  the same commit.

**Keep it honest.** A merge that adds or changes a guarantee updates this file in the same
commit, and every invariant keeps a resolvable test citation: a stale citation is a visible
broken link, not silent drift. Do not state a guarantee here that no test pins — add the test
with the entry, or leave the guarantee out. Each title quoted after a cited test path must name
a test in that file, and a trailing `…` cites by prefix.

## Cross-surface agreement: one fact, one computation

When two surfaces show the same fact, one module computes it and both read that computation.
Two independent derivations drift, and the drift is invisible until one surface contradicts the
other.

### INV-A1: one rule decides which backend binaries the team needs

**Guarantee.** The set of backends the team will actually spawn is computed once by
`backendsInUse`, so doctor checks exactly the binaries the startup gate would require — neither a
binary the team never runs nor a missing one it does.

**Binds.** `src/gates/startup-gates.ts` (`backendsInUse`), `src/doctor/doctor-checks.ts`
(`checkBackendBinary`), `src/agent/backend-bin.ts` (`resolveBackendBin`).

**Pinned by.** `test/doctor-checks.test.ts` — "checkBackendBinary checks the enabled seams'
agents, not always pi" (a claude-only team passes with `claude` present and fails when it is
absent, rather than checking pi).

### INV-A2: both stall surfaces apply the same piped-hang threshold

**Guarantee.** A command whose stdout is piped or redirected carries no silence signal, so both
stall surfaces judge it by the same wall-clock threshold from `bufferedCommandStallMs`, and both
classify the command with the same `commandBuffersOutput` — the event feed's warning and the
dashboard's flag agree on when a buffered command is stalled. The buffered/live fork that turns a
call into one of the two thresholds lives in `stallThresholdMs` in `command-shape.ts`, so the
surfaces cannot drift apart on which threshold a call gets.

**Binds.** `src/pi/command-shape.ts` (`stallThresholdMs`, `bufferedCommandStallMs`,
`commandBuffersOutput`), `src/pi/pi-watchdogs.ts` (runPi's stall warning), `src/ui/progress-data.ts`
(`stalledToolLabel`, the in-flight flag).

**Pinned by.** `test/pi.test.ts` — "a piped command open past the buffered wall-clock threshold
warns even though it holds its bytes" and "a stalled piped-stdout call warns nothing; the
redirect is found in the full command, not the truncated label"; `test/progress.test.ts` — "a
piped call is flagged past the buffered wall-clock threshold, not the silence one".

### INV-A3: one rule shapes the event feed and one decides its grep

**Guarantee.** The dashboard's activity rows are computed once: `eventFeedItem` shapes each
`HarnessEvent` for both the status payload's `eventItems` and `GET /api/logs`, and
`eventMatchesGrep` decides both the CLI's `tumwater logs --grep` and the endpoint's `grep`, so
the surfaces cannot disagree on a feed row's fields or on what a pattern matches.

**Binds.** `src/events/event-format.ts` (`eventFeedItem`, `eventMatchesGrep`),
`src/ui/status-payload.ts` (`eventItems`), `src/cli/cli-log-commands.ts` (`cmdLogs`),
`src/gui/gui-history-endpoints.ts` (`handleLogs`).

**Pinned by.** `test/gui-endpoints.test.ts` — "handleLogs serves the matched tail oldest-first
as feed items, composing grep and role" (the handler's answer equals
`readEventsTailWithEnd(...).events.filter(eventMatchesGrep).map(eventFeedItem)`) and "the live
server routes GET /api/logs to the slice handler".

### INV-A4: the config help example names no key the writer refuses as legacy-only

**Guarantee.** No key `tumwater help config` presents as a settable top-level example is
refused by `tumwater config set` as a legacy-only key absent a prior value — notably the
legacy-only `fallbackModel`, which `setConfigKey` declines to add to a config that lacks it.

**Binds.** `src/cli/cli-help.ts` (the `config` stanza's example list), `src/config/config-write.ts`
(`setConfigKey`'s legacy `provider`/`fallbackModel` refusal).

**Pinned by.** `test/config-write.test.ts` — "the config help example names no key the writer
refuses as legacy-only" (reads the example's key list out of `helpTopic("config")` and asserts
`setConfigKey` does not refuse each as legacy, and that the list names `fallback` and not
`fallbackModel`).

### INV-A5: a Markdown table's separator always matches its header

**Guarantee.** `markdownTable` derives the separator row from the header, one `---` cell per
header cell (`---:` where `align` says `right`, left past the end of `align`), and renders cells
verbatim. So the failure digest's tables and the usage report's day table can never emit a
separator that collapses the table into plain text.

**Binds.** `src/text/markdown.ts` (`markdownTable`), `src/failure/failure-render.ts`,
`src/report/report-render.ts`.

**Pinned by.** `test/markdown.test.ts` — "markdownTable's separator always carries as many cells
as the header" and "markdownTable defaults every column to left alignment".

### INV-A6: the prompt and CLI numbered lists number through one helper

**Guarantee.** `numberedList` numbers items from 1 as `N. item`, one per line, and returns its
`empty` argument verbatim for no items. The review prompt's prior objections and findings, the
rejected/revision notes, `tumwater questions`' list and `wake --list` all build through it.

**Binds.** `src/text/markdown.ts` (`numberedList`), `src/prompt/gate-prompts.ts`,
`src/prompt/gate-notes.ts`, `src/backlog/backlog-question-answer.ts`, `src/operator/operator-intent.ts`
(`renderWakeList`).

**Pinned by.** `test/markdown.test.ts` — "numberedList numbers items from 1, one per line" and
"numberedList returns the empty fallback verbatim for no items"; `test/operator-intent.test.ts` —
"renderWakeList numbers wakes and words the empty case".

### INV-A7: a seam with no model names its backend default through one label

**Guarantee.** `backendDefaultLabel` is the one home of the `<backend> default` wording a seam
without a provider or model prints: `backendDefaultLabel("pi")` (and an unknown or undefined id,
which reads as pi) returns `pi default`, any other backend `— claude`, `opencode`, `codex` — returns
`<backend> default`. `tumwater role <id>`'s Model line (`role-render.ts`'s `backendDefault`) and
`collectRoleRows`'s no-model row both read it, so a role that resolves neither half reads the
same name on both surfaces instead of one surface showing an empty model cell.

**Binds.** `src/agent/backend-traits.ts` (`backendDefaultLabel`), `src/roles/role-render.ts`
(`backendDefault`), `src/status/status-roles.ts` (`collectRoleRows`).

**Pinned by.** `test/backend-traits.test.ts` — "backendDefaultLabel names pi and non-pi seams";
`test/status-data-models.test.ts` — "a role that resolves no provider or model names its backend
default" (an opencode role without a model carries `opencode default`, a pi seam with no readable
pi default carries `pi default`, and the readable-pi-default case keeps `modelFromPi`).

### INV-A8: one label says which build the team is running

**Guarantee.** `buildLabel` is the one home of the decision about which half of the build stamp
names the running harness to an operator: the npm release version when the build `release` is set
(a build compiled from that release's tag), the 8-character commit otherwise, and `""` for no
stamp at all. `buildStampPhrase` puts that same decision into one phrase — `version 0.8.1
(build a1b2c3d4)` for a release build, `build a1b2c3d4` otherwise, `""` for no stamp — and leads
both build badges with it, so a release install reads its version on every surface and a bug
report still has the commit. The status payload ships `buildLabel` beside the preformatted
`buildBadge`, the dashboard's Version row renders that field (falling back to the raw sha only for
a payload from a server that predates it) and its tooltip strips whichever lead the badge carries,
`doctor`'s running line prints the label, `tumwater start`'s banner prints the phrase, and
`tumwater-team status`'s header prints the phrase (with the same suffixes), so no
surface can drift on whether a release install reads `0.8.1` or a commit.

**Binds.** `src/build/build-info.ts` (`buildLabel`, `buildStampPhrase`),
`src/ui/status-payload.ts` (`buildLabel`), `src/ui/badges.ts` (`buildBadge`),
`src/ui/gui/gui-client-team.ts` (the sidebar's Version row and its tooltip),
`src/cli/cli-start.ts` (`startBannerBuildNote`), `src/doctor/doctor.ts` (`doctorHeader`), `src/team-cli.ts` (`buildText`, `statusLines`).

**Pinned by.** `test/build-info.test.ts` — "buildLabel names a release build by its version and
every other build by its 8-character sha"; `test/status-payload.test.ts` — "status payload
carries the build badge pre-formatted by buildBadge" (its `buildLabel` assertions);
`test/doctor.test.ts` — "runDoctor's header names a release build by its npm version, a checkout
build by its sha"; `test/gui-client-sidebar.test.ts` — "a release build's Version row names the
release, with the commit in its tooltip" and "a payload with build but no buildLabel still
renders the sha, unchanged"; `test/badges.test.ts` — "buildBadge leads a release build with its
version and keeps the commit, suffixes unchanged"; `test/status-render.test.ts` — "the status
header names a release build by its npm version and a checkout build by its sha";
`test/cli-start.test.ts` — "the start banner names a release build by its version, a checkout
build by its sha, and none at all without a stamp"; `test/team-cli.test.ts` — "a running team
with a checkout build names it in the header", "a running team with a release build names the
version with the commit in a parenthetical", "a running team with a stale build carries the
update-available suffix" and "a running team with no build stamp prints the header it prints
today".

### INV-A9: the quiet watch reads every silence in awake time, and a host sleep is never silence

**Guarantee.** The pi run's quiet watch (`startQuietWatch`) measures each silence it judges — the
quiet kill against the last progress, the per-call stall kill and stall warning against a tool
call's last activity, and the unanswered-model warning against the request's start — in awake
time: the wall time since that mark, less the part of each recorded host-sleep span that fell
after it. A check that comes late by more than its period plus `SLEEP_SPAN_TOLERANCE_MS` is a
suspended host; it samples the sleep clocks, and no silence is judged until that sample's span is
recorded. A platform with no readable sleep clock records no span and keeps the wall-clock reading.

**Binds.** `src/pi/pi-watchdogs.ts` (`startQuietWatch`, `sampleHostSleep`, `awakeMsSince`),
`src/build/host-sleep.ts` (`sampleSleepClock`, `sleptMsBetween`),
`src/build/build-check-events.ts` (`SLEEP_SPAN_TOLERANCE_MS`).

**Pinned by.** `test/pi-watchdogs.test.ts` — "a run silent only across a recorded host sleep is
not quiet-killed", "the same silence with no host sleep recorded is still quiet-killed", "a model
reply waited across a host sleep warns on its awake wait only", "an open tool call silent
across a host sleep is warned on its awake silence only" and "a sleep sampler that reads no sleep
clock keeps the wall-clock quiet kill".

### INV-A10: a surface's remedy sentence names a config key the key parser accepts

**Guarantee.** A dotted config key is valid only under a head `parseConfigKey` claims — a
per-role map in `DOTTED_MAP_KEYS`, the `roles.`/`model.`/`backends` heads, or a section listed
in `DOTTED_SECTION_FIELDS` with its schema's field list. The GitHub mirror's section is in that
last group, so every field its schema lists (`GITHUB_ISSUES_KEYS`) is addressable by
`config get/set/unset` and by shell completion. Because the gh-unreadable remedy sentence names
`githubIssues.enabled`, the sentence and the parser cannot drift: a sentence that told the
operator to set a key the parser refuses is not a remedy. A dotted key that joins an existing
numeric family joins that family's shape screen too: `githubIssues.scanIntervalMinutes` is
refused on an exponent spelling, like every other plain-integer key, so the newly addressable
form cannot land the silent `6e1` → 60 misread.

**Binds.** `src/config/config-keys.ts` (`DOTTED_SECTION_FIELDS`, `DOTTED_KEY_HEADS`,
`parseConfigKey`), `src/cli/cli-completion.ts` (`completionConfigKeys`, `configValueWords`),
`src/github/gh.ts` (`ghUnreadableSentence`).

**Pinned by.** `test/config-write.test.ts` — "githubIssues keys set, unset, parse and complete
one field of the mirror section" and "the gh-unreadable sentence names a config key the key
parser accepts"; `test/completion.test.ts` — "completion --config-keys prints parseable keys for
this repo's roles, or the catalog on a broken config"; `test/cli-config-commands.test.ts` — "set
of an exponent spelling of a plain-integer key fails without writing".

### INV-A11: every `capped at` bound the CLI help states is stated in docs/cli.md too

**Guarantee.** The reference doc the README sends operators to and the built-in `tumwater help`
are two surfaces for the same flag rules, so a bound the help states as `capped at <bound>` must
also appear on a `docs/cli.md` line that documents that command: a reader who follows the
reference literally is refused by a cap the reference never mentioned. The 7-day
`--since`/`--until` windows (`LOGS_SINCE_MAX_MS`, `REPORT_SINCE_MAX_MS`) and the 90-day
`pause --for` and `prompt --at` bounds are each enforced in one module and stated on both
surfaces.

**Binds.** `src/cli/cli-help-text.ts` (the help's stated bounds), `docs/cli.md` (the reference
rows), `src/events/event-window.ts` (`LOGS_SINCE_MAX_MS`, `REPORT_SINCE_MAX_MS`),
`src/cli/cli-args.ts` (`failOverDurationCap`).

**Pinned by.** `test/cli-doc.test.ts` — "docs/cli.md names every numeric cap `tumwater help`
states for a command" and "the cap scan sees the caps the help states".

### INV-A12: a model check names its pair by one label, and a pi seam with no model reads `pi default`

**Guarantee.** A model check's pair (`provider/model`, `?/?` for a pi seam that names neither)
stays the identity key for its verdict, cost and ledger, while every surface that names the check
— the modelcheck alert, the doctor `model check` row, the feed warning — shows one label computed
once by `pairDisplayLabel`: the pair itself, or `pi default` when the seam resolves neither half.
That is the label the status row's fallback prints for the same seam (`rowModelFields`), so the
alert that stops the team names a model the operator can act on.

**Binds.** `src/model-check/model-check-gate.ts` (`pairDisplayLabel`, the publish and the warning),
`src/team/team-orchestrator-info-types.ts` (`ModelCheckInfo.label`), `src/ui/team-alert-status.ts`
(`pushModelCheckAlert`), `src/doctor/doctor-fallback-checks.ts` (`checkModelChecks`).

**Pinned by.** `test/team-alert-status.test.ts` — "a failed pi seam with no provider or model names
its check `pi default`, not the `?/?` key"; `test/model-check.test.ts` — "a pi seam that names
neither provider nor model labels its check `pi default`; a named pair keeps its name".

### INV-A13: the notify hook and the Paseo watcher page a burst through one gap rule

**Guarantee.** A burst of same-type notify-worthy events pages once when the type's gap has
passed and once when the gap ends, carrying the newest held event and the count of the others —
identically on the orchestrator's notify command and on `tumwater paseo watch`'s `{ kind: "notify"
}` lines. Both pagers run their timing through `createNotifyGapGate` (the gate state machine) and
their burst wording through `notifyBurstSuffix`, so neither surface can drift on what a burst
pages as; the watcher's line set is the allowlist plus `paseo_notify_test`, which the notifier's
allowlist deliberately does not include.

**Binds.** `src/events/event-notify.ts` (`NOTIFY_EVENT_TYPES`, `NOTIFY_MIN_GAP_MS`,
`createNotifyGapGate`, `notifyBurstSuffix`, `newNotifier`), `src/paseo/paseo-watch.ts`
(`runPaseoWatch`), `src/paseo/paseo-notify-line.ts` (`isPaseoNotifyWorthy`).

**Pinned by.** `test/event-notify.test.ts` — "a held burst pages the newest event with a count
when the gap ends, and the bound holds after"; `test/paseo-watch.test.ts` — "a burst pages once
now and one held line at gap end carrying the count, as the notifier pages".

### INV-A14: the row pause and the streak gate pause instance 1 through one key rule

**Guarantee.** A pause writes the row's pause marker key through `instancePauseKey`: while a
role runs several instances, instance 1's row pauses under `<role>-1`, never the bare whole-role
key — the bare key is a whole-role pause that `runnerPaused` reads for every instance, and only
`tumwater pause --role <base>` writes it. The streak gate's auto-pause writes the same key as the
dashboard's row pause, and a row's Resume lifts every key that can pause it: its own id, its base
role's, and instance 1's `<role>-1`.

**Binds.** `src/gui/gui-team-commands.ts` (`handlePauseRole`, `pauseKeyFor`, `resumeRunnerKeys`),
`src/roles/runner-ids.ts` (`instancePauseKey`, `runnerPaused`), `src/gates/gate-polls.ts`
(`pollStreakGate`'s key), `src/team/team-state.ts` (`pauseRole`, `resumeRole`).

**Pinned by.** `test/gui-client-roles-pause-payload.test.ts` — "the instance-1 row's pause
writes the instance's own pause key and leaves sibling rows running";
`test/gui-operator.test.ts` — "POST /api/pause-role writes the per-role marker, is idempotent,
and rejects bad bodies".

## Reader and writer over a persisted or appended file

A file that one process appends to or persists and another reads has two ends to agree on: the
byte at which the reader stops, and how a hand-edited or partially written value reads. The
reader must tolerate what the writer can produce.

### INV-B1: the event-log window consumes complete lines, not torn ones

**Guarantee.** The window reader consumes a complete trailing JSON line even when its newline is
still in flight, and leaves a torn (mid-JSON) fragment unconsumed, with `liveEnd` at the last
complete line, so a resumed ingest re-reads only what the writer had not finished.

**Binds.** `src/events/event-window.ts` (`readWindowEvents`), `src/events/event-read.ts`,
`src/events/events.ts`.

**Pinned by.** `test/event-window.test.ts` — "a trailing complete-JSON line without its newline
is consumed and moves liveEnd past it" and "a trailing torn fragment is left unconsumed, with
liveEnd at the last complete line".

### INV-B2: non-finite, out-of-range, or incomplete slot records read as absent

**Guarantee.** A `slots.json` value that a hand edit can write but `JSON.stringify` cannot
(`1e999` parses to a non-finite number) reads as absent: a non-finite `pinnedAt` or
`lastReleasedAt` is no pin and no last release, and an incomplete lease frees the slot rather
than reading as a live claim. A finite stamp past Date's ±8.64e15 range — a hand edit's
`1e16`, year 318870, whose `new Date` is Invalid — reads as absent the same way, through
`dateStamp` (the non-negative finite floor plus `isDateInstant`, the one home of the range
test): such a stamp would win or lose every `now - stamp` comparison its consumers fold, so
an out-of-range `pinnedAt` is no dateable pin, an out-of-range `lastReleasedAt` is no last
release, and a lease whose `since` is out of range is incomplete and frees the slot.
`pinnedAt` and `lastReleasedAt` are event stamps, read through `stampAtOrBefore` — `dateStamp`'
gates plus an in-range-future horizon against one `now` shared per read: a stamp ahead of the
read instant was not written within any interval (every writer stamps `Date.now()` at the
write), and the same consumers fold it the same way — doctor's stale-pin filter never ages a
future `pinnedAt` (its `now - pinnedAt` stays negative below any window) and the
most-recently-released affinity prefers a future `lastReleasedAt` forever — so an in-range
future `pinnedAt` or `lastReleasedAt` reads as absent too. A lease's `since` keeps its
`dateStamp` read deliberately: `clearDeadLeases` frees a lease on the owner pid alone and no
consumer folds `since` into now-minus arithmetic, so a future `since` harms no gate. A record whose `dir` is not a direct child of the project's
worktrees directory (`.tumwater/worktrees`) also reads as absent: `dir` is used as a real path
downstream — the checkout cwd `ensureDetachedWorktree` resets and `removeWorktreeDir`/`removeTree`
deletes on release — so a foreign value (an absolute path outside the team root, a `..` traversal)
never reaches those sinks; a role-id field (`pinnedFor`/`lastRole`/`unsettledRun`) that is not
id-shaped reads as null for the same reason. The parent-directory comparison is spelling-tolerant
(realpath of the deepest existing ancestor plus the missing suffix), so a record written under one
spelling of the root — a CLI child process's getcwd path, macOS `/var` vs `/private/var` — still
reads, including when its slot directory is already gone.

**Binds.** `src/git/slots-state.ts` (`readSlotsState`, `writeSlotsState`),
`src/text/datetime.ts` (`dateStamp`, `stampAtOrBefore`), with `src/git/worktree-pool.ts` and
`src/git/worktree-pool-startup.ts` as the readers' consumers.

**Pinned by.** `test/worktree-pool.test.ts` — "a slot record's non-finite timestamps read as
absent, not as a stuck pin", "a slot record's non-finite lease numbers read as no lease", "a
slot record's past-Date-range timestamps read as absent", "a slot record's in-range future
timestamps read as absent", "a slot record's unsafe role-id
fields read as null, not as a path", and "a slot record's dir outside the worktrees directory
reads as absent, not as a path".

### INV-B3: a whole-config write preserves the file's own roles section

**Guarantee.** Any `config set`/`unset` that does not name the `roles` section itself —
top-level, a dotted per-role map/tier/agent key, and the budget setter both dashboards use —
carries the raw file's `roles` section back exactly as it found it (and writes no section when
the file had none); the director's config request (`applyConfigRequest`, in `config-request.ts`) does the same while
stripping the entries of custom roles it removes. A dotted `roles.<id>.<field>` write updates
only that field and leaves the file's other role entries untouched. No such edit re-expands the
built-in catalog into tumwater.json; `roles` still merges per entry at load, so omission never
disables a role and the dotted `roles.<id>.enabled false` is the disable verb. The whole-file
writer behind `config edit` (`replaceConfigText`) writes exactly the object the editor (or `--file`)
supplied, so a `roles` section in the saved buffer is written verbatim — no such write re-expands
the built-in catalog either, because it never merges the catalog into what it lands.

**Binds.** `src/config/config-write.ts` (`setConfigKey`, `unsetConfigKey`),
`src/config/config-write-whole.ts` (`setDailyBudgetUsd`, `setRoleModelFields`,
`replaceConfigText`), `src/config/config-write-core.ts` (`preserveFileRoles`) and
`src/config/config-request.ts` (`applyConfigRequest`).

**Pinned by.** `test/config-write.test.ts` — "a whole-config write preserves the file's own
roles section", "a whole-config write does not add a roles section the file never had",
"dotted writes preserve the file's own roles section", and "a whole-config replaceConfigText
keeps the file's own roles section verbatim" — and `test/config-request.test.ts` —
"applyConfigRequest preserves the file's own roles section".

### INV-B4: an unreadable event feed is named, not rendered as idle

**Guarantee.** A windowed or one-shot read of `events.jsonl` reports its outcome as
`ok`/`empty`/`unreadable`: a present file whose bytes yield no parseable event line (a directory
at the path, a permission failure, or every complete line corrupt) reads `unreadable` and is
distinct from a missing or zero-byte feed's `empty`; an unreadable file outranks a readable
sibling, so a readable rotated archive cannot mask an unreadable live log. The failure digest renders
`log unreadable — evidence missing` for the unreadable case instead of `no events retained`, so
the selfcheck role can tell "the team was idle" from "I could not read the log"; a
newline-less trailing fragment remains a write in flight and never by itself makes a feed
unreadable.

**Binds.** `src/events/event-window.ts` (`readWindowEvents`, `scanEventsFile`, `eventLogState`,
`EventLogState`), `src/failure/failure-types.ts` (`FailureReportData.logState`),
`src/failure/failure-render.ts` (`renderFailureMarkdown`), `src/doctor/doctor-project-checks.ts`
(`checkEventLog`).

**Pinned by.** `test/failure-render.test.ts` — "a present-but-unreadable feed is named
unreadable, not 'no events retained'" and "a log whose only lines are torn in flight still reads
as empty, not unreadable" and "a readable archive does not mask an unreadable live log";
`test/doctor-checks.test.ts` — "checkEventLog passes an absent log, fails an unreadable one, and
passes a readable one".

### INV-B5: an entry you filed is committed on main under the primary-worktree lock

**Guarantee.** `tumwater bug`/`tumwater plan`, the dashboard's New form, Paseo's `/plan` and `/bug`
(the same sequence in `src/backlog/backlog-file-entry.ts`), and
`tumwater brief --file`/`--edit` and the dashboard's brief Save (the brief file, as `tumwater(operator): Edit brief`)
commit the one file they wrote as `tumwater(operator): File <kind>: <title>` while
holding the primary-worktree lock `ffMainTo` takes, so the entry reaches main and the primary
checkout stays clean for the next fast-forward. Only that file is committed (other staged paths
stay staged). Your cancel, edit, and question answer (`--cancel`, `--edit`, `questions answer`, and the dashboard equivalents) commit their file the same way, as `Cancel <kind>: <title>`, `Edit <kind>: <title>`, and `Answer question: <title>`; your release (`--release` and the dashboard's Release, `handleBacklogRelease`) commits `Release <kind>: <title>` and wakes the kind's role unless the entry stays held, which every surface reports with `stillHeldNote` and which wakes no role; your reorder (`--top`, the dashboard's Move to top `handleBacklogTop`) commits `Prioritize <kind>: <title>` and wakes no role; your deferral (`--bottom`, the dashboard's Move to bottom `handleBacklogBottom`) commits `Defer <kind>: <title>` and wakes no role; a refused or no-op write commits nothing. A filing wakes the role the kind owns with the filed entry's title, and a question answer also wakes the role named in the heading's `(asked by <role> …)` clause when it is a known role — both wakes riding the landed commit only, a rolled-back write waking no role; an unknown or missing asker wakes no role (`test/question-asker.test.ts`). A wake tail that fails after the filing's commit landed — an unwritable inbox or wake marker, a full disk, a marker path held by something that is not a file — never fails the filing or rolls the entry back: each surface reports the filed entry with the wake failure beside it and names the `tumwater wake <role>` step (the CLI warns on stderr and exits 0; the dashboard carries `wakeError`, the ACP reply and Paseo tool answer append the failure clause). A write whose file content already matches HEAD — a re-answer byte-identical to the committed one, an edit back to the committed text — has nothing to commit: the edit is recorded in the committed state, so `commitOperatorBacklogEdit` returns true and the write is landed with no new commit. A file the base branch does not hold — one the operator deleted from HEAD and a later write recreated — can never match HEAD (`git diff HEAD` ignores an untracked path), so the helper stages and commits it like any other write: the true ack always means the entry reached the committed state. When the primary is not on the base branch, or git fails, the commit fails and the file is rolled back to its committed state
(`commitOperatorBacklogEdit` returns false, never throws), so the write is discarded: every surface reports the rolled-back write as such — never as filed or answered — and the entry or answer must be redone; the CLI's `--json` acks keep their landed shape and carry `committed: false` when the write rolled back, so a script steering the backlog through the machine surface can tell a landed write from a discarded one. The doctor repair is the one caller that opts out of the rollback: `tumwater doctor --commit-backlog` (and the Health card's Commit backlog) commits pre-existing dirty edits through `rollbackOnFailure: false`, so a failed repair commit leaves the file dirty with its edit intact — the `could not commit <file> — commit it by hand` sentence stays actionable and the repair never destroys the work it exists to land.

**Binds.** `src/backlog/backlog-commit.ts` (`commitOperatorBacklogEdit`), `src/backlog/backlog-file-entry.ts`
(`fileBacklogEntry` — the New form's file, commit and wake), `src/operator/operator-intent.ts`
(`submitRolePromptAndWakeGuarded`, `filingWakeFailureClause`), `src/cli/cli-backlog.ts`
(`announceFiled`), `src/cli/cli-question-commands.ts` (`sayAnswered`, `commitAndReportAnswer`), `src/gui/gui-endpoint-commands.ts` (`handleBacklogFile`), `src/paseo/paseo-tools.ts` (`filedText`), `src/cli/cli-brief-command.ts`, `src/brief/brief-edit.ts`, `src/gui/gui-endpoint-commands.ts` (`handleBriefEdit`), `src/gui/gui-backlog-commands.ts` (`handleBacklogRelease`, `handleBacklogTop`).

**Pinned by.** `test/backlog-commit.test.ts`, `test/backlog-file-entry.test.ts` — "a rolled-back filing wakes no role and leaves the file at HEAD" and "a wake write that fails after the commit lands keeps the filing and reports wakeFailure", `test/backlog-write.test.ts` — "a CLI filing whose wake write fails exits 0, keeps the entry, and warns on stderr", `test/acp-backlog-commands.test.ts` — "/plan answers the filed line plus the wake-failure clause when the wake tail failed after the commit", `test/gui-endpoints.test.ts` — "handleBacklogFile serves wakeError and no 500 when the wake write fails after a landed filing", `test/paseo-tools.test.ts` — "tumwater_file_bug reports the filed entry and the wake failure when the wake write fails", `test/cli-brief-command.test.ts`, `test/gui-endpoints.test.ts` — "handleQuestionAnswer serves committed false and no wake on a rolled-back answer", `test/doctor-backlog.test.ts` — "a failed commit in commitUncommittedBacklog leaves the file dirty with its edit intact", `test/cli-backlog-ack-rollback.test.ts` — "a filed plan's --json ack keeps its { file, title, stamp } keys landed and adds committed: false rolled back", `test/backlog-commit.test.ts` — "a write whose file the base branch does not hold commits it for real, never a no-op ack", `test/backlog-commit.test.ts` — "a write whose file the base branch does not hold is gone after a failed commit, never left staged-and-dirty".

### INV-B6: a scheduled stop fires once, is consumed when it fires, and is cleared at a fresh `start`

**Guarantee.** `tumwater stop --in` writes `.tumwater/stop-at.json`; the running team's
`armScheduledStopWatch` calls its stop closure exactly once when `until` passes and removes the
marker first. A fresh unsupervised `tumwater start` clears a stale marker. `scheduledStopAt` never
throws: a missing, torn, or corrupt-deadline marker (non-finite, negative, or past Date's
range) reads as no stop.

**Binds.** `src/team/team-state.ts` (`scheduleStop`, `scheduledStopAt`, `cancelScheduledStop`), `src/cli/cli-start.ts` (`armScheduledStopWatch`).

**Pinned by.** `test/scheduled-stop.test.ts`.

### INV-B7: a throwing event subscriber does not stop the others or the event write

**Guarantee.** `logEvent` commits the event line to the log before dispatching to its
subscribers, and isolates each subscriber: one subscriber's throw surfaces loudly on stderr
(sanitized) and the dispatch moves on, so the remaining subscribers still receive the event,
the event write does not appear to have failed to the caller, and an unwrapped writer (the
orchestrator's poll-loop warn site) is not crashed for one listener's bug.

**Binds.** `src/events/events.ts` (`logEvent`, `subscribeEvents`).

**Pinned by.** `test/events.test.ts` — "a throwing event subscriber does not stop the other
subscribers or the event write".

### INV-B8: a bugfix run's director request is queued once, before staging, and never committed

**Guarantee.** When a bugfix run leaves `.tumwater-director-request.md` at its worktree root
(the cannot-reproduce handoff, role-catalog.ts's bugfix find), the run verdict consumes it in
`resolveRunVerdict`'s bugfix block — after the abort return and before every staging path,
beside the config-request block — and queues exactly one director prompt whose text carries the
request body between the fixed preamble and the fixed ask, logging the `prompt_enqueued` event
under `director`. A body too long to ride the fixed framing (104-char preamble + 329-char ask +
four newlines = 437) under `DIRECTOR_PROMPT_MAX_CHARS` (4096) is truncated to fit first — with a
visible `…[body over the prompt cap; truncated]` note and a surrogate-safe cut — so the composed
prompt always fits the cap and the request is always queued: it is never rejected and dropped,
so the handoff entry is never latched behind a director prompt that was never sent. The request
file is deleted on every path — absent (no file reads null, no prompt), empty or whitespace-only
body, over-cap body (truncated to fit and queued), and enqueue throw — so it never enters a
commit's diff, a review prompt, or the project's history, and a re-run starts clean instead of
retrying a stale request. A symlink (or other non-regular file) squatting at the request path is
never followed: the lstat-guarded read reads it as absent — no outside file's text rides into the
director's prompt — and the squatting entry is removed (the link itself, never its target) so
nothing survives at the path into a diff (INV-G3's lstat policy). Only a bugfix instance consumes the file; every other role's run leaves
it untouched. A failed unlink surfaces as an error the run warns, so a surviving file is never
silent.

**Binds.** `src/inbox/director-request.ts` (`applyDirectorRequest`, `fitBody`), `src/paths.ts`
(`directorRequestPath`), `src/run/run-verdict.ts` (the bugfix `applyDirectorRequest` call),
`src/files/files.ts` (`readOneShotRequestFile`, `discardSquattedRequestFile`).

**Pinned by.** `test/director-request.test.ts` (absent/valid/empty/over-cap-truncated/over-cap-
surrogate-cut/throw paths, the failed-unlink path — a valid request whose file cannot be deleted
is still queued, still on disk, and surfaces the deletion as the error rather than a clean queue —
the delete-on-every-path guarantee, and "a symlinked director request never injects the outside
file's text into the director prompt"), `test/prompt-roles.test.ts`
(the bugfix find text names the body's ~3659-char bound), `test/run-verdict.test.ts` (a bugfix
run consumes the file before a dirty/staging outcome and a feature run leaves it).

### INV-B9: an append log is never rotated while a live run in the process still writes it

**Guarantee.** `openAppendLog` rotates an oversized log (rename to `<file>.1` via `rotateIfLarge`)
only when no run in this process still holds the path open, and skips the rename otherwise. The
orchestrator runs a role's agent and its post-merge reviews in one process, and they share a
role's pi log path (`piLogPath(root, role)`); an unconditional rotate on open would rename the
file out from under a live run's open descriptor, so the run's later output lands in the `.1`
archive and the progress reader, which tails the live path, reports the review instead of the run
(its row shows one turn and no output, so the stall alert fires). A held count also keeps a later
rotation from deleting the `.1` a live run writes to. The first open after the last writer's
stream closes rotates the grown log, so rotation is deferred, never lost.

**Binds.** `src/agent/agent-spawn.ts` (`openAppendLog`, the per-path `openAppendLogs` count),
`src/files/files.ts` (`rotateIfLarge`), `src/agent/agent-run.ts` (`openRunFiles`, the raw and
native logs it opens).

**Pinned by.** `test/agent-append-log.test.ts` — "openAppendLog does not rotate a log another
live run in the process still writes" (a held second open leaves the live file and the earlier
`.1` generation unchanged, and the first open after both streams close rotates the grown log),
"openAppendLog rotates again once the only holder of a just-rotated file has closed" (a held open
does not shift the first generation), and "openAppendLog still rotates an oversized file nobody
else in the process holds" (an unheld oversized file rotates as before).

### INV-B10: an append log opens onto a complete line, never gluing its first record onto a torn tail

**Guarantee.** When `openAppendLog` opens a log no run in the process still holds, it first
appends a newline to the file only if its last byte is not already one — terminating the torn
trailing line a killed run left — before the stream opens. The orchestrator shares a role's pi
log path between a run and its post-merge reviews; a run killed before its final newline (the
SIGTERM → SIGKILL group sweep, a write failure, a power loss) leaves that line torn, and
without the repair the next run's first record would glue onto the fragment into one unparseable
line that every reader of the pi log drops (`readCompleteLines` and `readTranscriptTail` hold
back a line without its newline), silently losing the run's output. The repair runs
synchronously in `openAppendLog`, not in the stream's async `open` handler: a handler could fire
after an unrelated append or after a later rotation renamed the path, appending a newline into the
wrong file. It is gated on the path being unheld, so a held open (a live run still writing it) is
never touched, and on `terminateTornTail`'s own no-ops, so an empty or already-newline-terminated
file is left byte-identical.

**Binds.** `src/agent/agent-spawn.ts` (`openAppendLog`), `src/files/files.ts` (`terminateTornTail`,
`statOrNull`), `src/agent/agent-stream.ts` (the raw and native log writes it feeds).

**Pinned by.** `test/agent-append-log.test.ts` — "a next open terminates a torn tail the previous
run left, so no reader glues two records into one" (the next open appends the missing newline so
the two records each parse on their own line), "a held live writer's file is not torn-tail-repaired
by another open of the same path" (a held open leaves the file byte-identical), "a next open leaves
an already-newline-terminated log untouched (the repair is a no-op)", and "a destroyed or ended
append log reports finished" (openAppendLog sets the flag on both a destroy and a normal end), and
`test/agent-stream.test.ts` — "a finished append log is
neither written nor ended again at settle" (the raw and native writes are skipped and the settle
flush does not end a dead stream twice).

### INV-B11: a Codex rollout is read as a bounded tail window, never decoded whole

**Guarantee.** Every reader of a `$CODEX_HOME/sessions/**/rollout-*.jsonl` takes the file's last
`ROLLOUT_TAIL_MAX_BYTES` (1 MiB), not the file: `readBoundedTailText` walks the file backwards in
tail-scan chunks, stops at the first chunk that reaches the bound, and drops the leading partial
line of a windowed read. A rollout is Codex's own JSONL record of one thread and grows with every
run in it — a heavy operator's home holds hundreds of MB — so a whole-file `readFileSync` plus
`split("\n")` materializes several times the file's bytes at once and put tumwater out of memory
seconds after startup. Both readers want the end of the file anyway (the adapter selects the last
`task_started` block; the doctor's credit regex hits a trailing `token_count`), so the window is
the same reading. When the block a reader wants is larger than the window it misses its own
opening record and takes that reader's documented miss path — the usage fallback, or no credit
reading — rather than reporting a stale figure as this run's.

**Binds.** `src/files/tail.ts` (`readBoundedTailText`, `forEachTailChunk`),
`src/agent/codex/codex-rollout.ts` (`ROLLOUT_TAIL_MAX_BYTES`, `readRolloutLines`),
`src/agent/codex/codex-backend.ts` (`afterRun`), `src/doctor/doctor-codex-checks.ts`
(`codexSessionCredits`).

**Pinned by.** `test/tail.test.ts` — "readBoundedTailText returns a small file whole and a large
file's last maxBytes, minus its torn first line" and "readBoundedTailText bounds a single-line
file at or under the bound and returns nothing above"; `test/codex-rollout.test.ts` —
"readRolloutLines reads a long rollout's turn from its tail window, not the whole file" and "a
turn larger than the read window misses its task_started and reads nothing"; `test/codex-run.test.ts` —
"afterRun reads a grown rollout's usage from its tail, with no whole-file read of it" (it patches
`fs.readFileSync` to throw for the rollout path, so a return to the whole-file read fails); and
`test/doctor-checks.test.ts` — "checkCodexAccount reads has_credits from a grown rollout's tail,
never the file whole" (same patch).

## Sibling result shapes a classifier treats alike

When a classifier groups outcomes into classes, every result shape that belongs to a class must
be treated as that class. A shape added later is easy to leave behind, and the omission shows as
a count that does not match the table it summarizes.

### INV-C1: the error section itemizes the `error` run outcomes

**Guarantee.** The failure report's error section selects exactly the run outcomes whose
`result` is `error` — caused or cause-less, with no error-text test — so its total equals the
Outcome table's error column, and a run counted in the table never vanishes from the section
built to itemize it.

**Binds.** `src/failure/failure-data.ts` (`collectFailureReport`), `src/failure/failure-render.ts`
(`renderFailureMarkdown`), `src/failure/failure-cluster.ts`.

**Pinned by.** `test/failure-render.test.ts` — "the error section itemizes the error runs,
caused or cause-less" (asserts the section total equals the Outcome table's error column).

### INV-C2: every failed merge prices its authoring span as error-class

**Guarantee.** The time-spend classifier prices a change whose merge failed — `rejected`,
`review_error`, and `merge_conflict` alike — as error-class authoring hours, and each such span
is itemized under a loss cause matching its result: a review rejection as a `review-rejected`
cause carrying its rejection reason, a `review_error` under the matching review-failure cluster,
and a conflict under a `merge-conflict` cause taking the shared no-text placeholder — a conflict
names no rejection and is not invented as one.

**Binds.** `src/failure/failure-time-spend.ts` (`timeAndSpend`), `src/failure/failure-data.ts`
(`collectFailureReport`).

**Pinned by.** `test/failure-time-spend.test.ts` — "a review-rejected change's authoring hours
price into error-class, not merged" (its `coverage` fixture prices a rejected merge's span as
error-class under a `review-rejected` cause carrying the reason; its `organize` fixture prices
the `merge_conflict` arm as error-class under a `merge-conflict` cause with the shared no-text
placeholder, not a review-rejection), and "a review_error merge prices its authoring hours
under the matching review_failed cause".

## Disclosed cuts and recorded causes

A bounded view and a terminal decision each owe the reader the same thing: what the view left
out, and what the outcome was decided from. A silent cut reads as a complete list; a defaulted
outcome reads as evidence the run never produced. Both rules are stated here so a merge that
adds a capped view or a terminal outcome updates the record shape in the same commit.

### INV-D1: a capped failure-digest section discloses the count its cut dropped

**Guarantee.** Every failure-digest list section that cuts its list — the top-N error, warning,
review-failure and rejection clusters, the top-`LOSS_TOP` loss-cause ranking, the newest-
`STATE_CHANGE_TOP` state transitions, and the newest-`MERGED_TOP` merges — prints a remainder
line whose dropped count is derived from the same list the section itemized, so a cut section
never reads as a complete itemization of the window.

**Binds.** `src/failure/failure-data.ts` (the `*_TOP` caps) and `src/failure/failure-types.ts`
(the `hiddenClusters` / `lossCausesHidden` / `stateChangesTotal` / `mergedTotal` fields the render reads),
`src/failure/failure-render.ts` (`renderFailureMarkdown`, `renderClusters`), `src/failure/failure-time-spend.ts`
(`LOSS_TOP`), `src/failure/failure-state-change.ts` (`STATE_CHANGE_TOP`).

**Pinned by.** `test/failure-render.test.ts` — "the top-N cluster sections mark their cut:
remainder line, no silent truncation", "a state changes section over the newest-6 cap names its
remainder instead of truncating silently", "a merged list over the newest-10 cap names its
remainder instead of reading as the whole window", and "the loss-cause ranking's top-5 cut
discloses its remainder, like every other capped section".

### INV-D2: an unparseable FLOW line and a signal-killed check record a cause, not a pass or a timeout

**Guarantee.** A malformed or truncated `FLOW:` line yields no `FlowResult` — `extractFlow`
requires the `passed|bug` verdict — so the qa rotation records nothing rather than defaulting to
`passed`, and a check killed by a signal is reported as a signal kill distinct from a timeout:
`killedPhrase` names the signal, and `tscVerdict` returns a signal-death rejection rather than a
timeout.

**Binds.** `src/verdict/reply-contract.ts` (`extractFlow`), `src/run/run-verdict.ts` (the
`ctx.flow && !diagnosis.cutOff` guard around `recordFlow`), `src/build/build-check-events.ts`
(`killedPhrase`, `timedOutPhrase`), `src/build/build-stage.ts` (`tscVerdict`).

**Pinned by.** `test/reply-contract.test.ts` — "extractFlow requires the verdict and keeps
hyphens in the name" and "extractFlow returns null when absent, empty, or only mid-sentence";
`test/build-check.test.ts` — "a merge-scope check killed by an external signal rejects, naming
the signal and real duration"; `test/build-stage.test.ts` — "compileStaged reads a tsc that died
by signal as a rejection even with output attached".

### INV-D3: a malformed FILED line and a cut-off run record no filing, and a failed ledger write never fails the run

**Guarantee.** A malformed or truncated `FILED:` line yields no `FiledResult` — `extractFiled`
requires the issue number and a non-empty title — so the feedback per-install ledger records
nothing rather than latching a filing a run never declared, and recording is bookkeeping that
never fails the run: a non-cut-off fulfilled `feedback` filing writes the ledger and logs
`issue_filed` best-effort, while a cut-off run (the `diagnosis.cutOff` guard, as for the FLOW
line) and a failed ledger write record nothing and warn at most.

**Binds.** `src/verdict/reply-contract.ts` (`extractFiled`), `src/observer/feedback-filings.ts`
(`readFeedbackFilings`, `recordFiled`), `src/run/run-verdict.ts` (the
`ctx.filed && !diagnosis.cutOff` guard), `src/run/run-stage.ts` (the changed-branch `ctx.filed`
recording), `src/events/event-format-inbox.ts` (the `issue_filed` line).

**Pinned by.** `test/reply-contract.test.ts` — "extractFiled requires the number and a non-empty
title" and "extractFiled returns null when absent, empty, or only mid-sentence";
`test/feedback-filings.test.ts` — "a malformed ledger reads as empty"; `test/run-verdict.test.ts`
— "a cut-off feedback run with filed records nothing" and "a failed feedback ledger write warns
and the no_change run stands".

### INV-D4: the digest classifies every event type in one exhaustive table, so an unclassified type is a compile error

**Guarantee.** One `Record<HarnessEvent["type"], builder | null>` object is the whole
classification of the event union as a state change or not, and the replayed set and the excluded
set are both *derived* from it. A type the union gains must be classified in that same edit — a
missing member is `TS2741` — and a type cannot be named twice (an object literal with duplicate
constant keys is a TS error), so no event type can reach main unclassified. The runtime partition
is a second line of defence, not the guarantee: the budgeted gate may skip its test file, but
`test:gate` type-checks every change.

**Binds.** `src/failure/failure-state-change.ts` (`STATE_CHANGE_CLASSIFICATION`, the derived
`STATE_CHANGE_TYPES` and `STATE_CHANGE_EXCLUDED_TYPES`), `src/events/events.ts` (the union).

**Pinned by.** `test/failure-state-change.test.ts` — "the digest classifies every event type
exactly once in one exhaustive table" (parses the module: one table, no `Partial`, a `null` member
available, one key per event type) and "every event type is replayed or explicitly excluded";
`test/agent-backend.test.ts` and `test/event-format.test.ts` pin the union's label and feed-table
totality, which the injection reproduction exercised alongside this one.

## Bounded waits: a step that produces no verdict cannot hold its caller forever

A wait on something outside tumwater — a spawned child, a probe — is bounded so a hang is
reported as a hang instead of stalling the caller. State the bound here so a later change
cannot drop it silently.

### INV-E1: `tumwater notify --test` bounds its hook wait

**Guarantee.** `tumwater notify --test` stops waiting for a hook that does not finish within
`NOTIFY_TEST_TIMEOUT_MS` and reports the timeout with a non-zero exit, rather than awaiting the
hook forever; the bound is cleared on every outcome, so a hook that exits promptly never keeps
the CLI alive. The dashboard's `POST /api/notify-test` runs the same test under the same bound.

**Binds.** `src/events/notify-test.ts` (`runNotifyHook`, `testNotifyHook`, `cmdNotify`, `NOTIFY_TEST_TIMEOUT_MS`) and
`src/gui/gui-config-commands.ts` (`handleNotifyTest`).

**Pinned by.** `test/notify-test.test.ts` — "a hook that never exits is killed at the timeout
and reported, not awaited forever" and "runNotifyHook resolves a never-ending hook at the
injected timeout"; `test/gui-endpoints.test.ts` — the `handleNotifyTest` tests.

### INV-E2: a team that goes down unasked runs the configured notify hook once

**Guarantee.** When the supervisor logs `supervisor_exit` (a generation died unasked or the
crash guard tripped), it runs the `notify` command from tumwater.json once, with no
throttle; a missing or invalid tumwater.json or an absent `notify` pages nothing and never throws.
A once round's `ONCE_FAILED_EXIT_CODE` is an asked-for ending and pages nothing.

**Binds.** `src/events/event-notify.ts` (`notifyTeamDown`) and
`src/cli/cli-start-supervisor.ts` (`superviseStartCommand`'s `onTeamDown`).

**Pinned by.** `test/cli-start-shutdown.test.ts` — "a team that goes down unasked runs the notify
hook once"; `test/event-notify.test.ts` — the `notifyTeamDown` tests; `test/supervisor.test.ts` — "a
once round's failed exit code passes through without paging".

### INV-E3: a notify hook that exits nonzero leaves a warning naming the paged type

**Guarantee.** When the notify hook exits nonzero or is killed by a signal while the team is
still running, one `warning` from role `harness` names the paged event type and the exit code or
signal; a clean exit logs nothing and the page is not retried.

**Binds.** `src/events/event-notify.ts` (`notifyExitWarning` and the `exit` listener in
`spawnNotifyCommand`).

**Pinned by.** `test/event-notify.test.ts` — the `notifyExitWarning` test and "a notify hook that exits
nonzero logs one warning naming the paged type".

### INV-E4: the supervisor's abort escalates a SIGTERM-trapping child to SIGKILL after the grace

**Guarantee.** When the supervisor is asked to stop (a plain `kill`'s SIGTERM), it SIGTERMs the
supervised child generation and SIGKILLs it after `KILL_GRACE_MS` while the child is still alive —
a child whose graceful stop never settles cannot hold the supervisor's wait, the terminal, and the
team lease forever. A child that exits on SIGTERM (the normal case) gets no second signal, and the
grace timer is unref'd and cleared on exit, so a prompt ending leaves nothing armed.

**Binds.** `src/process/supervisor.ts` (`spawnSupervised`'s abort wiring, `spawnStartChild`,
`spawnGuiChild`) and `src/process/process.ts` (`KILL_GRACE_MS`).

**Pinned by.** `test/supervisor.test.ts` — "a child that traps SIGTERM is SIGKILLed after the
grace, so the supervisor's wait stays bounded" and "aborting the signal terminates a live child
with SIGTERM" (the well-behaved child's SIGTERM exit is unchanged).

## Hermetic, deterministic gating tests

The gating tier (`npm test`'s `*.test.ts` files, which run on every merge) reads the host's
state and time only through hooks a test controls: a live probe or a real listener makes the
suite answer the machine it happens to run on, and a live clock lets a loaded host report a
spent budget as a product failure (the `no-repro` gap in BUGS.md). State the rule here so a new
gating test reaches the host through the hook, not around it.

### INV-F1: the gating tier probes no live host and takes its clock from a hook

**Guarantee.** In the gating tier — every `test/*.test.ts` except the `*.e2e.test.ts`
live-orchestrator files — a test probes no live host (it spawns no `lsof`/`top`/`sysctl` and
reads no literal `/proc` path) and binds no real listener (no `.listen(`/`createServer(`),
unless the guard's explicit allowlist names the file and why; and a test that asserts a
deadline, window, retry delay, or poll interval takes its clock from an injected hook
(`test/fakes/time.ts`'s `fakeClock`/`sleepRecorder`, `test/helpers/sleep-clock.ts`'s
`scriptedSampler`, or `test/helpers/wait.ts`'s `watchdogClock`) rather than the live one, with a
flake fixed by converting the failing case into a deterministic regression instead of widening
its budget.

**Binds.** `test/invariants-doc.test.ts` (`hermeticProblems`, `HERMETIC_ALLOWLIST`),
`test/fakes/time.ts`, `test/helpers/sleep-clock.ts`, `test/helpers/wait.ts`.

**Pinned by.** `test/invariants-doc.test.ts` — "a planted live-host probe and a planted listener
bind are reported; an e2e source is not" and "this repo's gating test sources probe no live host
and bind no real listener". The flake-regression half is pinned by `test/orchestrator-probe.test.ts`
— "a demoted fallback admits exactly one probe run per cool-down; other due roles wait", whose
hold assertions wait on the injected breaker clock's own reads instead of a wall-clock sleep. The
deadline-clock half and the remaining flake regressions are pinned by the cases the plan's parts
2/5–5/5 add.

### INV-F2: the e2e tier's quiet-host bar carries headroom below the core count, at admission and on the re-check

**Guarantee.** A load-sensitive live-orchestrator e2e file samples the host through
`test/helpers/wait.ts` and defers itself (skip, not verdict) unless BOTH the one-minute and the
five-minute load averages sit at or below 80% of the core count — the same bar at admission
(`awaitQuietHost`), on the single-sample re-check just before a wall-clock spawn wait
(`recheckQuietHost`), and on the mid-wait re-sample a spawn wait itself runs (`waitForQuietHost`).
A bar set at the core count itself admits a host that has just peaked: the
5-minute average is a trailing mean, so it reads under the count and re-saturates inside the 150 s
wait the admission bought, redning the e2e tier for a verdict the starved host never reached
(BUGS.md 2026-11-12, 2026-11-14, 2026-11-17). Even a host under the bar at those point-in-time
checks can re-saturate INSIDE the 150 s spawn wait, and only that wait (a real child scheduled on
a host only stall postpones) is the one the bound exists for — so a spawn wait run through
`waitForQuietHost` re-samples the host on its sampling cadence (every 2 s by default) and defers
the moment a sample crosses the same
bar, instead of reddening a verdict the starved host never fairly reached (BUGS.md 2026-11-20). The
headroom is one fixed fraction, not a knob, and no production budget behaviour depends on it.

**Binds.** `test/helpers/wait.ts` (`QUIET_HOST_HEADROOM`, `quietHostBar`, `isQuietHost`,
`awaitQuietHost`, `recheckQuietHost`, `waitForQuietHost`).

**Pinned by.** `test/wait.test.ts` — "recheckQuietHost defers a near-bar host whose 5-minute
average sits just under the core count", "the quiet-host bar admits a host with headroom and
defers one at the headroom boundary", "awaitQuietHost defers a near-bar host for the whole bounded
wait instead of admitting it", "awaitQuietHost defers a near-bar host whose 5-minute average is
still elevated", "recheckQuietHost defers a host that re-saturated after it was admitted",
"waitForQuietHost defers the moment a mid-wait sample crosses, without living the wait",
"waitForQuietHost returns deferred:false once the predicate holds and reports no crossing",
"waitForQuietHost does not flip the verdict on a crossing sample after the predicate held" and
"waitForQuietHost expires a hung marker under the injected clock's deadline";
`test/orchestrator-quiet-gate.test.ts` — "the pin-drain e2e test gates on awaitQuietHost before it
runs".

### INV-F3: a live-orchestrator test reads a merge's queue events only after the shared settle waiter has seen that merge settle

**Guarantee.** A test that drives the live orchestrator (`test/*.e2e.test.ts` and
`test/orchestrator-director.test.ts`, which starts the same orchestrator but runs in the gating
tier because its name carries no `.e2e.` part) asserts a merge's queue events
(`merge_done`/`merge_failed`) or their fields only after `test/fixtures/orchestrator-fixtures.ts`'
`awaitMergeSettled` has seen that role's terminal settle event, never immediately after a ref-,
runner-state-, or queue-shaped wait. The ordering is fixed by the code: a merged change's pin is
deleted inside the merge on `result === "changed"` (`src/merge/merge-core.ts`), and the role's
runner state is saved in `settleMergeOutcome` (`src/merge/merge-slot.ts`) before the
`merge_done`/`merge_failed` event is appended. The queue entry is dropped by `writeMergeOutcome`
(`dropMerge`) and the merge marker is removed by `removeMergeChange` after that event. So a ref- or
state-shaped effect can be true while the event is still unwritten, and on a loaded host the gap
widens past a poll cycle: an exact event count or a `deepEqual` over the settle events is the first
thing to notice (six BUGS.md records in this area, most closed by hand-writing a wait for the
settle's event at one site each). A wait on the queue entry's drop is already past the event. The
waiter keys on the role's `source`, so another role's settle never answers; it returns the role's
latest settle, so a caller that could see an earlier same-role settle must not mistake it for the
current merge's (the unit test pins latest-settle behavior).
No production behaviour depends on it; the fix stays in the tests — the pin is deleted at the gate
on purpose so a restart cannot re-merge a change whose merge already ran, and the settle's later
event stays the record of the outcome. A wait for a marker's removal needs no converter: the
marker's removal follows the event, so it already implies the settle.

**Binds.** `test/fixtures/orchestrator-fixtures.ts` (`awaitMergeSettled`, `mergeSettlement`).

**Pinned by.** `test/orchestrator-fixtures.test.ts` — "awaitMergeSettled returns the merge_done
event a landed settle logged", "awaitMergeSettled returns the merge_failed event a rejected settle
logged", "awaitMergeSettled keys on the settling role, so another role's merge never answers",
"awaitMergeSettled times out on a log with no settle for the role" and "awaitMergeSettled answers
with the role's latest settle when an earlier one is in the log". The converted live sites are
driven by `test/orchestrator-3.e2e.test.ts` — "a user abort during a merge kills it and discards
the pinned ref", "a pin surviving a restart drains through the gate on next start", "an entry whose
sha main already holds is dropped at the drain without a merge run" and "an abort for the verifying
role discards its pin and the next queued change starts and merges" — and by
`test/orchestrator-director.test.ts` — "restart hand-off: an in-flight merge outliving its deadline
is aborted, not waited out".

### INV-F4: a fixture repo's commits are its own, so the SHA-keyed verdict cache answers no other fixture

**Guarantee.** Every fixture project built by `test/fixtures/runner-fixtures.ts`'s
`baselineFixture` (and everything built on it, including `test/fixtures/main-watch-fixtures.ts`'s
`culpritFixture`) has a commit chain no other fixture shares: its seed commit's subject carries
that fixture's own temp-directory name, so two fixtures built in the same wall-clock second get
different seed SHAs and therefore different SHAs for every later commit of the same edit. The
reason is a shared cache behind the gate: `src/baseline/main-baseline.ts`'s `baselineCache` is
process-wide and keyed by SHA alone, so byte-identical fixture commits — the same tree, the same
`gitInit` identity, the same messages, the same recorded commit date — make one fixture's verdict
visible to another, and a test that expects "no verdict recorded yet" reads a sibling's red. A
commit date is wall-clock, not monotonic, so the collision is a function of test scheduling, not
test content: it fires when two such fixtures happen to be built in the same second and passes on
re-run. The fixture is what makes the guarantee true; clearing the cache between tests would leave
the shared-key assumption in place and hide the collision. Nothing in src/ depends on this — the
fixture tree, every other commit subject and every diff a test reads stay byte-identical, only the
seed subject carries the nonce.

**Binds.** `test/fixtures/runner-fixtures.ts` (`baselineFixture`),
`test/fixtures/main-watch-fixtures.ts` (`culpritFixture`), `test/fixtures/precheck-fixtures.ts`
(`makeRepo`, whose shared seed SHA is why a test needing an unverdicted main calls `uniqueMain`).

**Pinned by.** `test/main-watch.test.ts` — "two fixtures built under one commit date share no sha, so the verdict cache cannot answer across them", which pins `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE` to one stamp so the collision is forced every run rather than waited for.

## The merge gate's deterministic rejections

The gate rejects some changes without running a reviewer, because the exempt fast path for
markdown would otherwise merge them unreviewed.

The main watch (part 1/3 of the every-commit-verified-on-main plan) runs the same deterministic
diff rules on main's new tip after it lands, in the rules' own order — the full set of six,
while the pre-merge gate (part 3m/3) runs only the three findings a later commit cannot repair:
the other three (a conflict marker, a false fix claim and a broken backlog structure) are all
repairable by a later commit, so the gate lets them land and the watch reports them — naming the
rule and the head in a warning when one fires. The pre-merge rejections here stay in place.

### INV-G1: a role cannot merge a change to the brief block, or to PRINCIPLES.md unless it is the director or steward

**Guarantee.** A change that alters, removes, or deletes the text between the `tumwater:prompt`
markers of README.md or TUMWATER.md (a block that merely moves passes), or that touches
PRINCIPLES.md from a role whose base is neither `director` nor `steward`, is rejected before
review — md-only diffs included — and flagged at staging for one fix-up turn.

**Binds.** `src/review/protected-edits.ts`, `src/review/review.ts`, `src/stage/stage-check.ts`,
`src/baseline/main-watch-rules.ts` (the tip check).

**Pinned by.** `test/protected-edits.test.ts` (the per-case reasons), `test/review.test.ts` — "gate
rejects an md-only edit to the brief text block with no pi run" and "gate rejects an md-only
PRINCIPLES.md edit except from the steward" — and `test/stage-check.test.ts` — "an uncommitted
PRINCIPLES.md edit is a finding for a non-steward role only".

### INV-G2: a role cannot merge a change that writes a secret environment variable's value or a credential pi stores in `auth.json`/`models.json` into a file

**Guarantee.** A changed file whose content holds the value of a secret-named environment
variable (name matching token, secret, password, credential, or key; value of 16+ characters, no
whitespace, not a path), or a literal credential pi stores in `auth.json`/`models.json` (`apiKey`,
header values, `key`/`access`/`refresh`; not `$NAME` or `!command` values), that its merge-base
content did not hold is rejected before review —
md-only diffs included — and flagged at staging for one fix-up turn. The reason names the file and
variable or pi source, never the value.

**Binds.** `src/review/secret-leaks.ts`, `src/review/review.ts`, `src/stage/stage-check.ts`,
`src/baseline/main-watch-rules.ts` (the tip check).

**Pinned by.** `test/secret-leaks.test.ts` — "piCredentialValues returns literal apiKey, header,
key, access and refresh values", "piCredentialValues skips interpolations, commands and short dummy
keys", "secretLeakReason names the pi models.json source, never the value" — `test/review.test.ts` — "gate rejects an md-only change
that writes a secret env value, with no pi run" — and `test/stage-check.test.ts` — "an uncommitted
file holding a secret env value is a finding".

### INV-G3: a changed file that cannot be read for conflict markers is rejected as if it held them; only a path with no file counts as resolved

**Guarantee.** The conflict-marker check reads each changed file. A path with no file (ENOENT,
ENOTDIR, EISDIR) counts as resolved; any other read error counts as still conflicted, and the
reason names the file after `could not be read to check for conflict markers: `. A symlink (or
directory/gitlink) counts as resolved too — it is never followed (lstat, not stat), because a
symlink holds no text of its own and its target could point out of the worktree (the same policy
INV-G4 pins for the secret-leak check). The stage check flags it (the author's pre-commit
self-check), the main watch reports it on main's tip (a conflict marker is repairable by a later
commit, so the pre-merge gate — part 3m/3 — lets it land unrejected), and the merge resolver's
resolution is not accepted. The
deterministic backlog-conflict resolver (merge-backlog-conflicts.ts) reads a conflicted root backlog
file only when lstat shows it is a regular file; a symlink (or directory/gitlink, or an
unreadable path) is left to the pi resolver, never followed out of the worktree. The backlog-
structure heading gate (backlog-structure.ts) and the false-fix heading guard (fix-claim.ts) read
a changed backlog file's head only when lstat shows it is a regular file, so a symlinked
BUGS.md/PLANS.md/BUGS-FIXED.md cannot pull an outside file's headings into either verdict,
both reading through files.ts's readRegularTextOrEmpty.
The prompt readers for PRINCIPLES.md (prompt/principles.ts), a role's notes (run/run-
prompt.ts), a role's lessons (roles/role-notes-write.ts's readRoleLessons), and the team's
LESSONS.md (run/run-prompt.ts's readTeamLessons) hold the same
line, and so do their operator readers (doctor/doctor-principles.ts, status/status-role-
notes.ts, roles/role-view-notes.ts): each reads only when lstat shows a regular file, so a symlink
dropped at those paths cannot inject an arbitrary host file's text into a model's run prompt,
and the operator surfaces cannot disagree with the prompt. The backlog markdown readers (stat-cache.ts's cachedTextByStat,
serving backlog.ts, backlog-structure.ts, backlog-index-data.ts, and backlog-index.ts's
renderBacklogIndexBlock) hold the same line through readRegularTextOrNull: a symlink dropped at
BUGS.md/PLANS.md/QUESTIONS.md reads as absent, so a hostile entry cannot pull an outside file's
parseable headings into the backlog-index block every run prompt carries. The merge lock's two
in-lock backlog repairs — merge-stray-placeholders.ts and merge-readded-archives.ts — read the
worktree's live backlog and archive files through readRegularTextOrNull too, so a symlink at
PLANS.md, BUGS.md, or an archive path reads as absent and can never pull an outside file's text
into the repaired commit that lands on main. The backlog read-modify-write writers hold the same
line: backlog-write.ts, backlog-file-bugs.ts, backlog-bug-waits.ts, backlog-question-answer.ts,
backlog-self-heal.ts, backlog-archive.ts and mirror-upstream-note.ts read the live and archive
backlog files through readRegularTextIfExists/readRegularTextOrNull, so a symlink at BUGS.md,
PLANS.md, QUESTIONS.md or an archive path reads as absent and its outside target's text can never
be pulled into a filed entry, an answered question, a repaired file, or a committed archive move.
The project brief's candidate scan holds the same line: `src/brief/brief.ts`'s firstBriefText —
the one read behind readBrief, briefFile and readBriefText, whose resolved text `tumwater brief`,
the doctor's brief check, init's re-init guard and the dashboard's GET /api/brief all carry —
lstats each candidate (TUMWATER.md, then README.md) and skips a symlink, so a symlink dropped at
either path reads as absent and cannot pull an outside file's text into any of those surfaces.
The two readers of a claim's backlog file hold the same line: run/run-prompt.ts's missing-entry
scan and prompt/since-last-run.ts's touched-files scan read the persisted claim's file through
readRegularTextOrNull, and runner/runner-state-load.ts screens the persisted claim at load to the
two backlog names (a foreign file reads as no claim), so neither a hand-edited state file nor a
symlinked backlog file can point either scan outside the checkout.
The prompt-queue readers hold the same line: inbox.ts's cachedPromptText — the one stat-cached
read behind every listing, count, preview, and deliverability filter — and its takeQueuedFile
(the dequeue and the resume reclaim), the cancel/edit/top readers (inbox-cancel.ts's id search,
inbox-edit.ts's rewrite and body fetch, inbox-top.ts's reorders), and the director migration read
each queue file through files.ts's readRegularTextIfExists, and the migration lstats each root
.md entry before moving it, so a symlink named like a prompt is never moved; an image sibling's
move is a rename that never follows or reads the entry. A symlink planted in a role's inbox
directory reads as absent everywhere a real prompt reads: its target's text can never ride into
a run prompt, a listing, or a rewritten file.
The two one-shot worktree request readers hold the same line: inbox/director-request.ts's
`applyDirectorRequest` and config/config-request.ts's `applyConfigRequest` read their staged
request path (the worktree root's `.tumwater-director-request.md` and
`.tumwater-config-request.json`) through files.ts's shared `readOneShotRequestFile` — the
lstat-guarded read (`readRegularTextOrNull`) plus the removal of a non-regular file squatting
at the path (`discardSquattedRequestFile`, unlink drops the link itself, never its target) —
so a symlink planted there can neither ride an outside file's text into the
director's prompt or a config write, nor survive into the run's diff.

**Binds.** `src/merge/merge-git.ts`, `src/merge/merge-backlog-conflicts.ts`,
`src/backlog/backlog-structure.ts`, `src/verdict/fix-claim.ts`,
`src/stage/stage-check.ts`,
`src/baseline/main-watch.ts`, `src/merge/merge-to-main.ts`, `src/prompt/principles.ts`, `src/run/run-prompt.ts`,
`src/doctor/doctor-principles.ts`, `src/status/status-role-notes.ts`,
`src/roles/role-view-notes.ts`, `src/roles/role-notes-write.ts`, `src/files/stat-cache.ts`, `src/brief/brief.ts`,
`src/prompt/since-last-run.ts`, `src/runner/runner-state-load.ts`,
`src/files/files.ts`, `src/inbox/inbox.ts`, `src/inbox/inbox-cancel.ts`,
`src/inbox/inbox-edit.ts`, `src/inbox/inbox-top.ts`, `src/inbox/director-request.ts`,
`src/config/config-request.ts`.

**Pinned by.** `test/merge-git.test.ts` — "hasConflictMarkers and conflictMarkerReason fail closed on a file that cannot be read", "hasConflictMarkers sees start/end markers but not a bare ======= separator", and "does not follow a symlink out of the worktree" — and `test/stage-check.test.ts` — "a changed file still holding a conflict marker yields the conflict finding" — `test/merge-backlog-conflicts.test.ts` — "resolveBacklogInsertConflicts does not follow a symlinked backlog file out of the worktree" — `test/backlog-structure.test.ts` — "backlogStructureReason never follows a symlinked backlog file out of the worktree" — `test/fix-claim.test.ts` — "falseFixReason never follows a symlinked BUGS.md out of the worktree" — `test/run-prompt.test.ts` — "a symlinked role notes file never injects the outside file's text into the run prompt", "a symlinked role lessons file never injects the outside file's text into the run prompt", and "a symlinked PRINCIPLES.md never injects the outside file's text into the run prompt", and "a symlinked LESSONS.md never injects the outside file's text into the run prompt" — `test/role-lessons.test.ts` — "readRoleLessons never follows a symlink at the path (reads the empty store, INV-G3)" — and `test/stat-cache.test.ts` — "cachedTextByStat reads a symlinked file as absent and never follows it out of the worktree" — and `test/brief.test.ts` — "a symlinked brief candidate never injects the outside file's text into the prompt" and "a symlinked TUMWATER.md falls through to a real marked README.md" — and `test/run-prompt.test.ts` — "the claimed entry's missing-paths scan never follows a symlinked backlog file" — and `test/since-last-run.test.ts` — "the touched-files scan never follows a symlinked backlog file" — and `test/runner-state.test.ts` — "loadRunnerState drops a persisted claim whose file is not a backlog file" — and `test/merge-stray-placeholders.test.ts` — "a symlinked PLANS.md reads as absent — the repair never follows it out of the worktree" — and `test/inbox.test.ts` — "a symlinked queued prompt never injects the outside file's text into the run prompt" — and `test/director-request.test.ts` — "a symlinked director request never injects the outside file's text into the director prompt" — and `test/config-request.test.ts` — "a symlinked config request is never followed — its target's text rides into no config write" — and `test/backlog-symlink-writes.test.ts` — "fileBug never pulls a symlinked BUGS.md's outside target into the written file", "fileBugsOnMain never commits a symlinked BUGS.md's outside target text", "tryAnswerQuestion reads a symlinked QUESTIONS.md as absent and never answers from outside text", "archiveFinishedOnMain reads a symlinked PLANS.md as absent and moves nothing", and "archiveNewFinishedEntries never archives a symlinked worktree PLANS.md's outside target".

### INV-G4: a changed file that exists but cannot be read is a secret-leak finding; only a path with no file is skipped

**Guarantee.** When the secret-leak check cannot stat or read a changed file for any reason
other than the path holding no file (`ENOENT`, `ENOTDIR`), it names the file as a finding
("could not be read to check for leaked secrets") instead of passing it, so a credential the
gate could not see never merges unchecked. Directories, gitlinks, oversized files, and symlinks
stay deliberately skipped — a symlink is never followed, because a change that adds one writes
no content and its target (which could point out of the worktree) is not what the change put
there.

**Binds.** `src/review/secret-leaks.ts`, `src/review/review.ts`, `src/stage/stage-check.ts`.

**Pinned by.** `test/secret-leaks.test.ts` — "secretLeakReason names a changed file it cannot
read, and skips a missing one", "secretLeakReason skips a file that vanishes between stat and
read", "secretLeakReason passes a value already at the merge-base, a
directory, and no secrets", "secretLeakReason does not follow a symlink out of the worktree".

### INV-G5: a consumed abort fails the gate closed — on a green pre-check or an already-approved head

**Guarantee.** When a user abort or shutdown is consumed, the review gate fails the change
aborted before anything approves it. Two seams let a late kill slip through; both are closed so a
stopped change never sails into the merge. (1) The build pre-check: `reviewPinnedChange` observes
the signal before the gate and the merge's step boundaries keep observing it, but a green (or
known-failure) pre-check approving is the seam — a late kill that lands after the check's own
subprocess finished was otherwise waved into review and approved, so `gateBuildPrecheck` fails
closed. (2) The `lastApprovedHead` short-circuit in `reviewAttempt` returns `approved` on a
cached head before the pre-check even runs, and `reviewPinnedChange` reads the signal only before
it opens the gate — so a stop landing in that window was otherwise never observed and the change
merged as `changed`; `reviewAttempt` now fails closed on a consumed abort at the bypass.

**Binds.** `src/review/review-precheck.ts` (`gateBuildPrecheck`); `src/review/review.ts`
(`reviewAttempt`).

**Pinned by.** `test/review-precheck-verdict.test.ts` — "a consumed abort overrides a green
pre-check: the gate fails closed, not approved" — and `test/review.test.ts` — "an
already-approved head under a fired abort fails closed as aborted, never approved".

### INV-G6: overlapping merge drains start at most one gate-then-merge task per kept pin

**Guarantee.** A kept pin is held by at most one gate-then-merge task at a time, no
matter how the drains overlap. `drainMerge` checks the slot before its first await and re-checks
it synchronously right before each `startMerge` (pin path), and a settling task
frees the slot only if it still owns it (`p.merge === merge`). The re-check and the assignment
are one synchronous block, so two drains that both pass the first check while the slot is still
null — the overlap a background `pump` plus a `pumpUntil` produces — still start exactly one
task: whichever reaches the re-check first assigns the slot, and the other sees it taken and
backs off. Without the re-check, both assigned and the second overwrote the first, leaving an
orphaned task that no longer owns the slot, never receives a role abort (so it settles its own
result, e.g. `merge_conflict`, instead of `aborted`), and races the owning task over the shared
merge worktree. This is the root cause of the merge-pipeline-2 abort-test flakes.

**Binds.** `src/merge/merge-drain.ts` (`drainMerge`, `startMerge`'s slot-release, the
`mergeTaskStarts` counter).

**Pinned by.** `test/merge-drain.test.ts` — "overlapping merge drains start at most one task for
the same kept pin (single-flight)" (two overlapping drains; the gate's check is blocked on a
release file the test never writes until cleanup, so the start count is observable; fails at 2
without the re-check, passes at 1 with it).

### INV-G7: a role cannot merge a change to LESSONS.md unless it is the director or steward, and the file must parse and stand under the lessons store caps

**Guarantee.** A change that touches LESSONS.md — the tracked shared-lessons store at the repo
root — from a role whose base is neither `director` nor `steward` is rejected before review —
md-only diffs included — and flagged at staging for one fix-up turn, with the PRINCIPLES.md
rule's own wording. A LESSONS.md change from a director or steward is refused too when the file
does not parse as a lessons store — the all-roles lessons come before the first `## <role>`
heading, each heading appears at most once, each heading is a base role id — an instance-shaped
heading (`## feature-2`, `## bugfix-10`) is refused, because instances share their base's
section and the prompt reader's lookup never yields an instance id — a blank line may precede a
heading and nowhere else,
ids are unique across the file and increase within a section, the next-id marker is past the
file's highest id, and a lesson may end with a ` [from <store> L<n>, …]` provenance tag that does
not count toward the caps — or when a section stands over the caps (12 lessons, 300 bytes per
lesson, 2 KB rendered per section), the refusal naming the section and the cap it hit — so a
malformed or over-cap shared store never merges and never rides into a run or director prompt.
The prompt reader degrades the same way on a hand-edited worktree file: no `<team-lessons>` block,
and a warning once per process.

**Binds.** `src/review/protected-edits.ts`, `src/roles/team-lessons.ts` (`validateLessonsFile`,
`parseTeamLessonsFile`), `src/run/run-prompt.ts` (`readTeamLessons`), `src/paths.ts`
(`teamLessonsPath`).

**Pinned by.** `test/protected-edits.test.ts` — "LESSONS.md is editable only by the director and
steward", "a steward LESSONS.md edit is refused when the file does not parse or is over a cap",
and "a steward LESSONS.md edit with an over-cap section is refused naming the section";
`test/run-prompt.test.ts` — "a LESSONS.md at the repo root rides into the run prompt as a
team-lessons block before the role-lessons block", "the director prompt carries the team-lessons
block too", "a missing or empty LESSONS.md renders no team-lessons block", "a LESSONS.md that
does not parse renders no block and warns once per process", "a feature-2 run's team-lessons block
carries the all-roles lessons and the feature section, never plan's, and no provenance tags", "the
director prompt carries the director section under its For-the-director line", and "a LESSONS.md
whose only section is another role's gives a feature run no team-lessons block";
`test/role-lessons.test.ts` — "parseTeamLessonsFile refuses an instance-shaped section heading —
instances share their base's section".

## Tumwater owns every commit

### INV-H1: a run's authoring, SUMMARY follow-up, and stage-fix runs cannot add a commit of their own to the merged history

**Guarantee.** Whatever commits an authoring, SUMMARY follow-up, or stage-fix run makes in its worktree are folded
(`git reset --soft` to the pre-run HEAD, or to HEAD's merge-base with main when that is newer, so
commits main already holds stay as history) before the verdict is read, so they end up inside the
run's single tumwater-stamped commit, and a clean tree after such a run is not `no_change`.

**Binds.** `src/git/git.ts`, `src/runner/runner-run.ts`, `src/run/run-summary-recovery.ts` (`foldAgentCommitsSince`).

**Pinned by.** `test/agent-commit-fold.test.ts` — "an agent commit beside uncommitted edits becomes
one harness commit", "an agent commit with a clean tree is not dropped as no_change", and the
two `foldCommitsSince` unit tests; `test/run-stage.test.ts` — "a commit made in the missing-SUMMARY
follow-up folds into the harness commit" and "a commit made in the over-long-SUMMARY follow-up folds
into the harness commit".

## The reviewer cannot author the merge

### ~~INV-I1: a gate exit that keeps the change leaves the worktree at the head the gate reviewed~~ (retired 2026-10-25)

~~**Guarantee.** A gate exit that keeps the change after the reviewer ran (approved, or failed
without discard) resets the worktree to the head the gate reviewed, so neither the merge pin
nor the next re-review can include a commit the reviewer made. The reject and strike-cap discard
paths reset to main instead.~~

~~**Binds.** `src/review/review.ts`.~~

~~**Pinned by.** the reviewer-commit-drop cases in `test/review.test.ts`, retired with this
invariant.~~

## A blind image read cannot become an answered run

### INV-J1: a run whose agent reads an image its model cannot see is stopped and fails

**Guarantee.** When a pi authoring run's agent reads an image pi will strip from the request
(a model that does not support images — pi's non-vision note, or a model job whose effective image
input is false), the runner kills the run before its next event and the run ends `error` with
`lastError` naming the file and the model gap. A gate run's blind read is not killed; it is
recorded on the run and logged as `image_blind` with `action: "logged"`. An authoring run's
blind read logs `image_blind` with `action: "fail"`, and the run ends error.

**Binds.** `src/pi/pi-stream.ts` (`PiStreamParser.detectBlindRead`), `src/agent/agent-spawn.ts`
(the onBlindRead action, the kill armed on spawn), `src/agent/agent-run.ts`
(the blindRead settle getter), `src/agent/agent-settle.ts` (the result),
`src/run/run-verdict.ts` (the fail branch).

**Pinned by.** `test/pi-parser.test.ts` — the blind-read detection cases; `test/pi.test.ts` —
"an authoring run that reads an image on a blind model is killed and fails" and "a gate run
that reads an image on a blind model is logged, not killed"; `test/run-verdict.test.ts` — "a
blind image read fails the run with an error naming the file and the model";
`test/runner-2.test.ts` — "a run whose agent reads an image on a blind model stops and fails".

### INV-J2: a blind read on a tier with an image-capable peer reroutes to it, and a rerouted run never hops twice

**Guarantee.** A blind read on a role whose tier has an image-capable reroute target (a peer
tier in the borrow order — the free fallback pairs only while the budget gate is on fallback)
ends the run `aborted` with the `image-reroute`
resume cause and records a one-shot `RunnerState.imageReroute` marker naming the target model and backend
and the image. The next run starts directly on the target in a FRESH session over the kept
worktree — never `--continue` — carrying the handoff note that names the prior model and the
image (the path collapsed to one line, so a newline it carries cannot break the note into fresh
prompt lines), and its `run_start` is stamped `reroute: "image"`. A run that already started on the
target (`imageRerouteActive` true, the marker consumed at its start) does not reroute again: a
second blind read fails it. The marker is one-shot for the director too: a rerouted director
prompt runs fresh on the target and is delivered exactly once, then the director is back on its
own tier (its marker clears in `runOncePhase`, since the director never resumes and so never
reaches planRunStart's image-reroute branch). A queued prompt attaching an image hops straight
to the target at model choice when the role's model reads no images (`image_reroute`,
`preflight: true`); with no target the run errors without spawning pi.

**Binds.** `src/run/run-verdict.ts` (the reroute arm), `src/runner/runner-run.ts` (model choice
+ attachment preflight), `src/runner/runner.ts` (`runConfig`), `src/run/run-resume.ts` (the
image-reroute handoff), `src/prompt/prompt-followup.ts` (`buildHandoffPrompt`'s image-reroute
note), `src/events/event-format-image-restart.ts` (the `image_reroute` and image-reroute resume lines).

**Pinned by.** `test/run-verdict.test.ts` — the reroute verdict tests (target + one-hop);
`test/runner-2.test.ts` — "a blind read on a text-only role reroutes to the vision target, then
back to its own tier" and "a rerouted director prompt runs fresh on the vision target and is
delivered once"; `test/prompt-followup.test.ts` — "buildHandoffPrompt collapses a newline-carrying
image path onto one line" and the handoff-note test;
`test/event-format.test.ts` — the `image_reroute` and image-reroute resume rendering tests.

## Self-redeploy runs only verified code

### INV-K1: self-redeploy only runs a commit with a green full-check verdict

**Guarantee.** The commit self-redeploy targets is main's newest first-parent commit newer than
the running build whose full-check verdict is green (observed or inherited), looking at most 64
commits down. While the main watch verifies main (a declared check and a `check.mergeCommand` in
effect), the target always carries a cached green and is never an unchecked tip; a cached red is
walked past, and with no green newer than the build nothing is targeted (the build stays the
target and reads fresh, so no full check starts until the watch calls a newer commit green). That
holds when the build sits deeper than the 64-commit walk, is off main's history, or git cannot
walk main: the newest green on the walk is the target, else the build.
Outside that mode a cached-red tip falls back to the newest older green; with none the unchecked
red tip stays the target and is blocked alone. An older commit with no green verdict is never a
fallback, and the verdict cache holds only full-check verdicts.

**Binds.** `src/redeploy/redeploy-target.ts` (`redeployTarget`),
`src/baseline/main-baseline.ts` (`watchVerifiesMain`), `src/orchestrator/orchestrator-poll.ts`
(`pollRedeploy`), `src/redeploy/redeployer.ts`.

**Pinned by.** `test/redeploy-wiring.test.ts` — "redeployTarget picks main's newest green commit
newer than the running build, never a red or unverified-green one", "redeployTarget never
targets an older commit that no check has called green", "redeployTarget in watch mode targets
the newest cached green and never an unchecked tip", "redeployTarget in watch mode targets the
build itself when nothing newer is green", "redeployTarget in watch mode never targets the tip
when the build sits deeper than the walk", "redeployTarget in watch mode holds on the build while
git cannot walk main, and walks again next poll", and "watchVerifiesMain is true only with a
declared check and a merge command in effect".

### INV-K2: the redeploy mirror worktree runs one green check or compile at a time

**Guarantee.** Every green check and staged compile the redeployer runs — cooldown pre-warm and
episode alike — starts through one gate, and none starts (so nothing re-points the shared `_main`
mirror worktree) while an earlier one is unsettled, including a step whose episode a moved main
superseded. An episode that opens meanwhile holds in its check or compile step and starts it on
the first poll after the earlier step settles, at main's newest head.

**Binds.** `src/redeploy/redeploy-probes.ts` (`MirrorSteps`, `PrewarmProbes`),
`src/redeploy/redeployer.ts`, `src/redeploy/redeploy.ts` (the mirror both steps run in).

**Pinned by.** `test/redeployer.test.ts` — "main moving during a pending restart supersedes it:
the new head is evaluated afresh once the old compile settles" and "a superseded check keeps the
mirror until it settles; the episode then checks only the newest head";
`test/redeploy-prewarm.test.ts` — "an episode that opens while the pre-warm's check still runs
waits for it, then checks only the newest head", "an episode that opens while the pre-warm's
compile still runs starts its check only once that compile settles", and "a head that moves while
the pre-warm's green check runs starts no second check until it settles".

## The fallback breaker: a free fallback that cannot serve is demoted, not retried forever

The engaged free fallback is only worth running while it can serve. The breaker watches the runs
the fallback pair produces, demotes the pair when they keep failing, and lets it back one probe
run at a time. It binds the daily-cap path.

### INV-M1: consecutive fallback failures demote the fallback, and a demoted fallback admits one probe run per cool-down

**Guarantee.** `FALLBACK_BREAKER_POLICY.failureLimit` consecutive `error` outcomes on an engaged
fallback pair demote it. The count is team-wide; any served run in between resets the streak.
While the pair is demoted, `fallbackServing` is false and roles on it are paused. After the
cool-down, exactly one probe run is admitted while other due roles wait. A served probe closes the
breaker. A failed probe re-opens it with the cool-down doubled, capped at `maxCooldownMs`. A probe
that never ran, or produced no evidence, hands its slot back.

**Binds.** `src/budget/fallback-breaker.ts` (`fallbackServing`, `fallbackProbeDue`,
`startFallbackProbe`, `abandonFallbackProbe`), `src/orchestrator/orchestrator-launch.ts`.

**Pinned by.** `test/orchestrator-budget.e2e.test.ts` — "a free fallback whose runs keep failing is
demoted to a pause, then probed back once it serves"; `test/orchestrator-probe.test.ts` — "a
demoted fallback admits exactly one probe run per cool-down; other due roles wait";
`test/budget.test.ts` — "each failed probe doubles the cool-down up to its cap; a probe with no
evidence frees the slot"; `test/fallback-breaker.test.ts` — "fallbackServing is false exactly while
the breaker holds a demotion, probe included"; `test/orchestrator-launch.test.ts` — "a probe turned
away by the held start gate has its claim handed back".

### INV-M2: a change of subject re-trusts the fallback

**Guarantee.** Editing the cap, changing the fallback pair, or the gate leaving the fallback (local
midnight) replaces a demoted breaker with a fresh, trusted one on the next poll. Evidence about a
pair that is no longer engaged is dropped.

**Binds.** `src/budget/fallback-breaker.ts` (`rekeyFallbackBreaker`, `rekeyFallbackBreakers`),
`src/gates/gate-polls.ts`.

**Pinned by.** `test/fallback-breaker.test.ts` — "rekey keeps the same breaker while the subject is
unchanged, re-trusts on any change"; `test/budget.test.ts` — "rekeyFallbackBreaker clears a
demotion when the cap, the pair, or the day changes" and "a served straggler closes a demoted
breaker; evidence about another subject is dropped".


## Claims: one entry, one holder, in queue order

A claim decides which work-role instance takes which backlog entry. The queue is file order, a
dependency holds only through the heading's `requires` clause, and what releases a claim depends on
whether the runner is idle.

### INV-N1: each listed, eligible entry has at most one claim holder, and assignment takes the first free entry in file order

**Guarantee.** `assignNext` returns the first free entry in `## Planned` / `## Open` file order.
`heldKeys` keeps every same-base claim that is still listed and eligible out of the free set, and a
busy base runner with no claim holds the group. `eligibleEntries` drops an entry claimed by another
base role, but keeps the queried base's own claims.

**Binds.** `src/scheduling/claims.ts` (`assignNext`, `heldKeys`), `src/backlog/backlog-eligibility.ts`
(`eligibleEntries`), `src/scheduling/admit.ts` (the scheduling poll's admit tail that calls
`assignNext`).

**Pinned by.** `test/claims.test.ts` — "assignNext takes the first free entry in file order" and
"heldKeys counts a claim still listed and eligible and drops the rest";
`test/orchestrator-scheduling.test.ts` — "two feature instances take distinct entry claims in one
poll" and "a busy unclaimed base holds the group so a new instance cannot take its entry";
`test/backlog-eligibility.test.ts` — "eligibleEntries holds a plan another role's base has claimed,
but keeps the owner's own claim".

### INV-N2: a plan is held while a prerequisite named in its heading's requires clause is still planned, and only that clause holds it

**Guarantee.** `entryHoldAgainst` holds an entry whose heading's parentheticals name, through
`requiredParts`, a part still listed under `## Planned` — read across every top-level
parenthetical in heading order (the trailing one, a parenthetical left open by a wrapped heading,
and any earlier group), taking the first that holds the clause, so a filed `(requires … landed)`
in a first group is still read once `appendOperatorEntry` appends the `(reported by the user
<date>)` stamp as a second group. Once no named part is planned, the hold lifts. A `requires`
mention in the body
never holds. A note line (Refused or Needs review) holds
as well. `planDependencyProblems` reports a still-planned prerequisite named without the clause.
The parse treats the keyword `parts`/`part` as belonging to neither a named series nor a bare ref,
and a bare ref (e.g. `3/4` in `reviewer-as-role parts 1/4 and 3/4`) inherits the series the clause
last named, falling back to the entry's own series only when the clause names none — so a ref never
carries the keyword in its series name and never resolves to the entry's own series when the clause
names another. A range whose ends are not safe integers, or whose span exceeds MAX_RANGE_PARTS
(1000 parts), reads as no refs — the same degrade an unparseable clause takes — so a corrupt or
mistyped heading never expands an unbounded loop (past 2^53 `p++` does not increment, which would
hang every reader of the heading), and a ref whose `of` total is not a safe integer reads as no
ref rather than rendering as `1e+20`.

**Binds.** `src/backlog/backlog-parts.ts` (`requiredParts`, `prerequisitesMerged`,
`planDependencyProblems`), `src/backlog/backlog-eligibility.ts` (`entryHoldAgainst`), `src/stage/stage-backlog-checks.ts` and
`src/doctor/doctor-backlog-plans.ts` (where the wording problem is reported).

**Pinned by.** `test/backlog-eligibility.test.ts` — "requiredParts reads the trailing
parenthetical, expands ranges, and resolves bare refs to the own series", "requiredParts reads a
corrupt or oversized requires range as no refs, not an unbounded expansion", "requiredParts reads a
requires clause that a later appended stamp group no longer shadows", "requiredParts keeps the
parts keyword out of a named series and bare refs inherit the clause's last named series", "a body mentioning
'requires' never blocks — only the heading's clause does", "entryHold blocks a wrapped heading while
its prerequisite is planned", "prerequisitesMerged returns the refs only when none is still
planned", "entryHold reports blocked, refused and needs-review, and null when
eligible", "entryHold resolves a <Series> parts a/n and b/n clause to the named series, not the entry's own", "planDependencyProblems does not dangle a <Series> parts a/n and b/n clause" and
"planDependencyProblems flags a still-planned prerequisite named without a requires clause".

### INV-N3: a claim on an entry that turned ineligible is released outright, one on an entry that left once its run has settled; disabled, paused and stale release only an idle runner

**Guarantee.** `claimReleaseReason` returns `ineligible` whatever the runner is doing. For an
entry that left its section it returns null while the runner is running (amended 2026-11-02: it
used to return `left` here too), `withdrawn` while the runner owes the entry a resume or a
revision (INV-N5), and `left` otherwise. It returns `disabled`, `paused` (own instance id paused
while the base role is not) or `stale` (idle past `CLAIM_IDLE_MAX_MS`) only for an idle runner: one
that is not running and has no outstanding work. Pausing the whole base role keeps every claim. A
released claim is saved before the runner runs again. A still-listed claim whose entry the runner's
own queued merge already records is released as `queued` by the scope's release pass (scope.ts,
not claimReleaseReason) while the runner is idle and owes the entry nothing else; the queue's claim
record keeps the entry held for the group until the change merges or is withdrawn, so the entry is
never re-assigned to the same runner (amended 2026-11-04). A runner that is running or owes a
revision or resume keeps its claim, since the owed run IS the same entry's work.

**Binds.** `src/scheduling/claims.ts` (`claimReleaseReason`, `CLAIM_IDLE_MAX_MS`, the `queued`
reason), `src/scheduling/scope.ts` (the release pass's queued-claim arm, `queuedMergeClaimKeys`),
`src/runner/runner-state.ts` (`hasOutstandingWork`).

**Pinned by.** `test/claims.test.ts` — "claimReleaseReason releases left, ineligible,
disabled-idle, paused-idle and stale-idle claims", "an idle extra with a revision, a resume or a
run in progress keeps its claim" and "a claim whose entry left is withdrawn while a resume or
revision is owed, kept while its run runs, else left"; `test/orchestrator-scheduling.test.ts` — "a
claimed entry that merges releases the claim on the next poll", "pausing one instance releases its
claim so a sibling can take the entry", "pausing the whole feature role keeps every instance's
claim", "a released claim is saved to disk before the runner runs again", "a primary whose queued
change already claims its entry is not handed the entry again" and "a primary owed a revision
keeps its claim while its earlier change is queued".

### INV-N4: a newly added Refused note must ground the refusal in its own entry, not in another entry's hold or a different series part

**Guarantee.** A Refused note a change adds to a PLANS.md or BUGS.md entry is judged by
`ungroundedRefusalFinding` at staging: it is flagged when its reason cites another entry's
Refused or Needs note, rests on a role's own notes, or names a series part other than the entry's
own (for an entry with no part, any series-part reference). A refusal already on main is never
this change's fault and is skipped. A refusal naming only its own entry's conflict with
PRINCIPLES.md is grounded and passes.

**Binds.** `src/stage/stage-backlog-checks.ts` (`ungroundedRefusalFinding`,
`groundedRefusalReason`), `src/stage/stage-check.ts`.

**Pinned by.** `test/stage-check.test.ts` — "ungroundedRefusalFinding flags a Refused note citing
another part or a role's notes", "ungroundedRefusalFinding flags a cross-series part named without a
comma", "ungroundedRefusalFinding flags a cross-series part named with comma and space",
"ungroundedRefusalFinding stays quiet for a grounded refusal that merely says notes",
"ungroundedRefusalFinding stays quiet for a PRINCIPLES-grounded refusal and a pre-existing one",
"ungroundedRefusalFinding names a BUGS.md bug and counts the others" and
"stageCheckFindings flags a PLANS.md refusal citing another part, for any role".

### INV-N5: work on a backlog entry main no longer lists never resumes and never merges

**Guarantee.** When a claimed `## Planned` / `## Open` entry leaves main while its runner owes it a
resume or a revision, the scheduling poll releases the claim as `withdrawn`, drops that resume (its
cause flags and image reroute) and, only when its rejected commit's `Claim:` trailer names this
entry, the revision (and its rejected ref), logs a warning naming the entry, and assigns the runner
its next free entry in the same poll. A sibling's revision stays. A resume that owns a re-queued
user request is the request's and stays. The drop also leaves a `withdrawn` marker on the
runner's state (amended 2026-11-02). The runner's next
fresh run reads the marker before leftover recovery and sets aside the unmerged work the
interrupted run left with no claim on it: commits on the role's branch ahead of main, a merge pin
that no queue entry holds, and salvaged patches waiting for the run. Commits and pins are kept
under `refs/tumwater/withdrawn/<role>/<sha>`, and the patches stay under the salvage directory.
The pin is deleted and the branch is reset to main, one warning names the refs, and the marker is
cleared. Recovery then has nothing of the withdrawn work to queue. If a backup ref cannot be
written, the run fails and keeps both the work and the marker. A queued change records the claim
its run worked
(`MergeEntry.claim`; not for a user request). The one-step merge checks withdrawal before its
gate's rebase (mergeApprovedChangeIn) and again inside the merge lock before its rebase
(mergeToMain's tryMerge): either check drops a feature or bugfix change whose recorded claim, or
any entry its diff moved out of the role's section since its merge-base with main, main's tip no
longer lists there: the pin is deleted, main does not move, the role's `lastError` and a warning
carry the reason, and the merge settles `withdrawn` with no error streak and no revision. A change
whose entry is still listed is untouched, and an unreadable `PLANS.md`/`BUGS.md` on either side
never drops one.

**Binds.** `src/scheduling/claims.ts` (`claimReleaseReason`, `dropWithdrawnWork`),
`src/scheduling/scope.ts` (the poll's release loop), `src/runner/runner-leftover.ts`
(`setAsideWithdrawnWork`), `src/runner/runner-leftover-recovery.ts`
(`recoverLeftoversForRun`), `src/runner/runner-run.ts`
(`restoreSalvagedPhase`), `src/merge/merge-withdrawn.ts`
(`withdrawnEntries`, `dropWithdrawnPin`), `src/merge/merge-to-main.ts` (`tryMerge`),
`src/merge/merge-core.ts` (`mergeApprovedChangeIn`),
`src/run/run-stage.ts` (the enqueue), `src/run/run-apply.ts` (`applyMergeOutcome`).

**Pinned by.** `test/orchestrator-scheduling.test.ts` — "a claimed entry the operator deletes
while its run waits to resume drops the resume and takes the next entry", "a claimed entry the
operator deletes while its rejected change waits for revision drops the revision and its ref", "a
run in flight keeps its claim on a deleted entry, and a restart that cuts it short does not resume
it", "a deleted claimed entry leaves an interrupted user request's resume alone", "a withdrawn
run's own commit on the role branch is set aside, not recovered into the merge queue", "a
withdrawn run's merge pin that no queue entry holds is set aside, not re-queued" and "a withdrawn
run's salvaged edits are kept for the operator, not restored into the next run";
`test/merge-withdrawn.test.ts` — "the one-step merge drops a change for a plan the operator
deleted from main: nothing merges and the pin is gone", "the one-step merge drops a change whose
recorded claim main deleted, though its diff never touched PLANS.md", "the one-step merge's in-lock
check drops a change whose plan main withdraws mid-gate", "a plan still listed on main merges: the
guard leaves a
change that finishes its own entry alone" and "withdrawnEntries reads only the work roles' own
sections, and an unreadable side never drops work"; `test/run-stage.test.ts` — "a queued merge
records the claim its run worked, so the merge can drop it once main deletes the entry";
`test/claims.test.ts` — "dropWithdrawnWork clears the resume, its cause flags, the image reroute
and the revision, and marks the entry"; `test/run-apply.test.ts` — "a withdrawn merge ends the change's life without a
strike against its author".

### INV-N6: a change that adds a duplicate `## Planned` entry, re-plans a finished plan, or retires a plan on evidence that does not check out, gets its fix-up turn at staging

**Guarantee.** `stageCheckFindings` (given the pending snapshot) reports (a) a `## Planned`
entry the change adds over its merge-base with main whose entry key or series part label a planned
entry on main's tip at staging or in an unmerged change already carries — the latter named with
its role and short SHA (`duplicatePlanFinding`) — (b) a plan entry it newly retires over the
change's merge-base
whose Retired note cites a short SHA main's tip does not contain, or a double-quoted surviving
title no `## Planned` or done (not retired) `## Done` heading carries by `finishedKey`
(`retireEvidenceFinding`), and (c) a `## Planned` entry the change adds over its merge-base whose
finished identity (`finishedKey` with `FINISHED_PLAN_RE`, so the `(planned …)` stamp and the
done/retired epitaph are invisible) a non-retired `## Done` entry in PLANS-DONE.md **at main's tip
at staging** already holds — the plan-side twin of INV-N7: on 2026-11-22 two plan runs re-added
under `## Planned` plans main had built and archived minutes earlier, and no guard compared the
two files, so finished work was handed back out as open work. The archive arm keys on finished
identity, not exact title text, because the re-added copies were reworded and restamped; a retired
archive entry is skipped, since re-planning a plan that was never built is a reconsideration. As
in INV-N7, reading the archive at main's tip is what catches the shape where the archive move
lands while the run works; a git hiccup falls back to the worktree's copy. Only newly added and
newly retired entries count; evidence with
neither a SHA nor a quoted title passes, for the post-merge review to judge. This is a staging
finding only — a duplicate is repairable by a later edit, so it is never a merge-gate refusal.
A read that yields nothing anywhere yields no finding.

**Binds.** `src/stage/stage-backlog-checks.ts` (`duplicatePlanFinding`,
`retireEvidenceFinding`), `src/stage/stage-check.ts` (`plansFindings`, `stageCheckFindings`),
`src/runner/runner-outcome.ts` (`pendingForStageCheck`).

**Pinned by.** `test/stage-check.test.ts` — "duplicatePlanFinding names a base entry and a
pending change, and stays quiet for edits and pre-existing duplicates", "retireEvidenceFinding
checks a cited SHA against main's tip", "retireEvidenceFinding quotes a survivor a planned or
done heading carries, and flags one that does not", "stageCheckFindings carries both the
duplicate and the retire-evidence findings" and "stageCheckFindings names a duplicate of a plan
main gained while the change ran", plus the archive arm's four: "stageCheckFindings flags a
PLANS.md planned entry the finished archive already holds", "a re-added plan whose planned date
and body differ still matches the archived copy", "a re-added plan main archived while the change
ran is flagged from main's tip" and "a fresh plan, a pre-existing planned twin, a done move, and a
re-planned retiree stay quiet".

### INV-N7: a change that adds a `## Open` bug a closed record already holds gets its fix-up turn at staging

**Guarantee.** `stageCheckFindings` reports a `## Open` bug entry the change adds over its
merge-base with main whose stamp-insensitive heading identity (`finishedKey` with `FIXED_DATE_RE`,
so a closing `— fixed YYYY-MM-DD …` stamp and a `(found …)` parenthetical are both invisible) a
`## Fixed` entry in BUGS-FIXED.md **at main's tip at staging**, or in BUGS.md's own `## Fixed`
section, already holds — the 2026-11-22 incident, where a selfcheck run re-filed under `## Open`
a bug another run had fixed and archived 100 minutes earlier and the next bugfix run spent itself
on work already done. Reading the archive at main's tip, not the merge-base, is what catches that
shape: the fix landed while the filing run worked, so the worktree's copy of the archive never
saw it. Only entries new over the merge-base count — a twin already on main is another change's
and stays the director's to retire. At most one finding, the first such entry in file order. Like
`duplicatePlanFinding`, this is a staging finding only: a re-filed copy is repairable by a later
edit, so it is never a merge-gate refusal. A git hiccup falls back to the worktree's archive copy;
a read that yields nothing anywhere yields no finding. When no exact key matches, a second arm
(`rewordedTwin`) catches the same re-file under a **reworded heading** — the 2026-11-23 incident,
where a qa filing was fixed and archived 31 minutes later and re-filed in different words, so
neither key overlapped and the index kept handing the dead entry out. It matches on citations, not
prose: the closed record's own `### ` heading must cite at least two names, at least one a file and
at least one not, and the open entry's heading-or-body must cite every one of them — the heading is
the narrow side, since a closed body ranges over Symptom, Plan and Fix narrative that later changes
to the same code share. The same merge-base skip applies, and its finding is worded as a suspicion
for the author to confirm, because the arm is a heuristic: an author may mean a different defect at
the same site. Calibrated over this repo's 542 historical `## Open` filings, it fires on 2, both
genuine twins.

**Binds.** `src/stage/stage-backlog-checks.ts` (`refiledFixedBugFinding`, `rewordedTwin`),
`src/stage/stage-check.ts` (`bugsFindings`, `stageCheckFindings`),
`src/verdict/fix-claim.ts` (`citedNames`, the span normalization both this guard's arm and
`fixSymbols` read).

**Pinned by.** `test/stage-check.test.ts` — "stageCheckFindings flags a BUGS.md open entry a
fixed-bug record already holds", "an open copy whose heading carries no closing stamp still
matches the stamped one", "a re-filed entry main archived while the change ran is flagged from
main's tip" and "a fresh open bug, a pre-existing open twin, and a fix move all stay quiet", plus
the reworded-heading arm's three: "a reworded open copy whose every name a closed heading cites
matches that record", "an open entry that cites only some of a closed heading's names stays quiet"
and "a closed heading citing no file never matches, and a reworded twin already on the base stays
quiet".

## The backlog archive: finished entries move once, and only the ones a change added

The archive moves finished entries out of PLANS.md / BUGS.md into PLANS-DONE.md / BUGS-FIXED.md: at
commit time (`archiveNewFinishedEntries`), in bulk (`archiveFinishedOnMain`, behind `tumwater
archive`) and at team start. Each rule below is the pure `archiveFinishedText`'s.

### INV-O1: the commit-time sweep moves only the entries the change added, to the top of the archive

**Guarantee.** `archiveFinishedText` with a `baseKeys` selection moves only the finished-section
entries whose heading key (`archiveKey`) the change's merge-base did not hold. They go above the
archive's existing entries, in their live order. Entries the base already held stay in the live
section, and — for PLANS.md — so does a `## Done` entry whose heading carries `(planned …)` but no
`done YYYY-MM-DD` (parked by `archiveNewFinishedEntries` so the review gate names PLANS.md, the file
the author can fix, instead of the archive it may not edit). A `_None yet._` placeholder and the
next section's heading are left in place.
`archiveNewFinishedEntries` computes the base from the worktree's merge-base with main.

**Binds.** `src/backlog/backlog-archive.ts` (`archiveFinishedText`, `archiveNewFinishedEntries`),
`src/run/run-stage.ts` (its call before the commit).

**Pinned by.** `test/backlog-archive.test.ts` — "the commit-time sweep moves only the entries the
change added, newest first, into a new archive", "the sweep prepends to an existing archive and
leaves entries the base already had", "the sweep keeps a placeholder in the live section and a
following section's heading intact", "archiveNewFinishedEntries writes the move in a worktree
against its merge-base" and "the commit-time sweep leaves a Done plan with no done date in PLANS.md
instead of archiving a form the gate rejects".

### INV-O2: an entry the archive already holds is never archived twice

**Guarantee.** A selected entry whose heading key the archive already holds does not move
(`entryFates`). With the same text (blank edges and trailing whitespace ignored, `entryText`) it is
dropped from the live section. With other text it stays in the live section, where the author and
the reviewer see it. This holds for the commit-time sweep, the bulk archive whatever it keeps, and
`archiveFinishedOnMain`.

**Binds.** `src/backlog/backlog-archive.ts` (`entryFates`, `entryText`, `archiveFinishedText`,
`archiveFinishedOnMain`).

**Pinned by.** `test/backlog-archive.test.ts` — "the sweep drops an added entry the archive holds
verbatim and leaves an edited copy in the live section", "a sweep that only finds re-pasted entries
empties the live section and leaves the archive as it was", "the bulk archive skips entries the
archive already holds, whatever it keeps" and "archiveFinishedOnMain drops a hand commit's re-pasted
entries instead of archiving them twice".

### INV-O3: with no archive file, the commit-time sweep leaves a live section that holds older entries as it is

**Guarantee.** When the archive file does not exist and the live finished section would still hold
other entries after the move, `archiveFinishedText` returns null for a `baseKeys` selection. Nothing
is written, so an archive never sits above older live history. The bulk archive (`keep`) still
creates the archive from `archiveTemplate`.

**Binds.** `src/backlog/backlog-archive.ts` (`archiveFinishedText`, `archiveTemplate`).

**Pinned by.** `test/backlog-archive.test.ts` — "the sweep moves nothing while legacy entries sit in
the live section and no archive exists" and "the bulk archive moves the whole body, one-line records
included, or all but the newest kept entries".

## Provider concurrency: every run holds one team permit

The counting semaphore (`maxConcurrent`) bounds how many runs the team has in flight — the one
place a run is admitted. There is no per-provider cap or key any more: a role run, a verify, a
conflict resolver and a review all wait on the one team total. A run's lease rides in the
run-permit store (`src/concurrency/run-permit.ts`) so an idle stretch inside it can hand the
permit back and re-take it. The build-check cap (`check-permit.ts`) and the cross-process mutex
(`lock.ts`) are separate subsystems and not covered here.

### INV-P1: admission needs a free team permit, and runs wait FIFO within a tier

**Guarantee.** `acquireLease(tier)` — the lease form of `acquire` — is granted only while the team
total has a free permit for the tier (after the reserve). A run admitted at once never logs, and a
run that waits queues FIFO within its tier.

**Binds.** `src/concurrency/semaphore.ts` (`Semaphore.acquire`, `Semaphore.acquireLease`),
`src/merge/merge-pipeline.ts`, `src/orchestrator/orchestrator-launch.ts`.

**Pinned by.** `test/semaphore.test.ts` — "semaphore bounds concurrency" and "release wakes waiters
in FIFO order".

### INV-P2: a cap change never preempts, and permits never leak

**Guarantee.** Growing the cap wakes parked waiters up to the new headroom and no further. Shrinking
below the in-use count stops nothing already in flight and grants nothing until releases drain under
the cap. Repeated resizes leave the counts whole, and capacity is fully restored after a burst.

**Binds.** `src/concurrency/semaphore.ts` (`setCapacity`), `src/orchestrator/config-live.ts`.

**Pinned by.** `test/semaphore.test.ts` — "growing capacity wakes queued acquirers up to the new
headroom, never beyond it", "shrinking below current in-use admits no new work until releases drain
under the cap", "repeated grow/shrink cycles leak no permits and starve no waiter" and "capacity
fully restores after a burst: no slot leak".

### INV-P3: wait order is by tier, FIFO within a tier, and the reserve holds a permit for work roles

**Guarantee.** Parked waiters are ordered by tier, a lower tier ahead of a higher one, and FIFO
within a tier. A higher tier is not starved: once no lower-tier waiter is parked, it drains FIFO.
The reserve withholds permits from tier 1 and above (maintenance), so a work acquirer finds one
free; the verify and merge tiers ignore the reserve. Against it stands the maintenance floor:
while maintenance holds fewer permits than the floor, the longest-parked maintenance waiter takes
the next free permit ahead of every work waiter and of a fresh work arrival's fast path, the
reserve notwithstanding; a parked verify-tier waiter is still granted ahead of it, the floor is
found by scanning the parked waiters (a waiter's queue position is fixed when it inserts), it is
counted by the tier a lease asked for and stays exact across pause and resume. Floor 0 leaves
the ordering above as it was above cap 1; at cap 1 it adds a bounded share: once work has taken one
permit in a row while a maintenance waiter is parked, the longest-parked maintenance waiter takes
the next free permit ahead of work, then the count resets so back-to-back maintenance waiters
cannot starve work. A negative-tier (verify/merge) grant is neither work nor maintenance and
leaves the work-run count unchanged. That cap-1 share state (the work-run count and the oldest
parked maintenance wait's stamp) survives an auto-restart through the orchestrator's persisted
state, and a parked maintenance waiter whose grant is turned away at the start gate hands its
place back, so a restarted team still grants it within the share.

**Binds.** `src/concurrency/semaphore.ts` (`acquire`, `acquireLease`, `setFloor`,
`maintenanceFloorCount`, `shareState`, `restoreMaintenanceWait`),
`src/concurrency/semaphore-state.ts`, `src/orchestrator/orchestrator.ts` (`new Semaphore`),
`src/orchestrator/orchestrator-launch.ts` (`launchOneRun`),
`src/orchestrator/orchestrator-poll.ts` (`pollReserveAndExit`).

**Pinned by.** `test/semaphore.test.ts` — "a lower-tier arrival jumps ahead of parked higher-tier
waiters, FIFO within a tier", "tier ordering never starves a higher tier: once no lower-tier waiter
is parked, it drains FIFO", "a reserve keeps a permit free for a work acquirer while maintenance
sits at its cap", "the verify and merge tiers ignore the reserve", "the maintenance floor hands
the next free permit to the parked maintenance waiter ahead of a parked work waiter", "a held
maintenance permit fills the floor, so the next free one goes to the work waiter", "the floor
grants through the reserve, and the reserve still withholds a second maintenance waiter", "a parked
verify-tier waiter is granted ahead of the floor waiter", "pause drops the floor's maintenance
count and resume restores it, exactly", "a filled floor leaves the reserve in force against a later
maintenance waiter", "the floor gives the next permit to the maintenance waiter that parked first,
not the queue head", "floor 0 keeps the old order: a fresh
work arrival still jumps ahead of a young maintenance waiter", "at cap 1 a parked tier-1 waiter is
granted after a bounded run of work grants", "at cap 1 back-to-back maintenance waiters do not
starve tier-0 work", "at cap 1 a negative-tier grant does not advance the bounded maintenance
share", "a cap-1 maintenance waiter's share survives an auto-restart", and "a maintenance waiter
turned away at the start gate keeps its place";
`test/orchestrator-permits.e2e.test.ts` — "the director's run waits for the busy team's
permit, then runs ahead of the next role run".

### INV-P4: a paused lease holds no permit, and a paused lease owes nothing

**Guarantee.** A paused lease hands its team permit to parked waiters, and `resume` re-admits it at
its own tier in queue order. Releasing a paused lease, or one whose resume is still queued, frees
nothing twice and leaves no waiter behind. Once the caller is aborted, the pause takes nothing
back. Without a lease in context, `idleWithoutPermit` only runs the wait. The failed review's
in-place retry pause is the caller: with one team permit, a reviewer that keeps failing must not
hold it through two 30 s pauses and starve the other roles.

**Binds.** `src/concurrency/semaphore.ts` (`SemaphoreLease.pause`, `SemaphoreLease.resume`) and
`src/concurrency/run-permit.ts` (`idleWithoutPermit`, `withRunPermit`).

**Pinned by.** `test/semaphore.test.ts` — "a paused lease hands its permit to a parked waiter, and
resume queues for the next free one" and "releasing a paused lease, or one whose resume is still
queued, owes nothing"; `test/run-permit.test.ts` — "idleWithoutPermit runs the wait without the
lease's permit, then takes it back" and "idleWithoutPermit just waits without a lease in context,
and takes nothing back once aborted".

## Init: a user's repo loses nothing to tumwater init

`initProject` is the one command that writes into a user's existing project. It validates first,
then creates only what is absent, then commits only what it created. A dry run goes through the
same steps and writes nothing.

### INV-Q1: every refusal comes before any side effect

**Guarantee.** An unknown template, an over-long brief (a template preamble included), a brief
carrying a `tumwater:prompt` marker in its own text (which would cut the managed block short and
hide its tail from every reader), an empty prompt with no brief to read, an invalid branch name,
`--branch` on an existing repo, and a team workspace are each refused before any write, `git init`
or commit, in a dry run too. The marker refusal's wording is the one `tumwater brief --file` gives
(`BRIEF_MARKER_REFUSAL`), so the two writers of one block cannot disagree.

**Binds.** `src/init/init.ts` (`resolveInitPlan`, `refuseBriefMarker`), `src/paths.ts`
(`owningTeamRoot`), `src/text/phrases.ts` (`BRIEF_MARKER_REFUSAL`).

**Pinned by.** `test/init.test.ts` — "initProject validates before seeding: a bad prompt leaves no
repo behind", "initProject rejects an over-long brief text before seeding", "initProject rejects a
brief carrying a prompt marker before seeding", "initProject
refuses --branch on an existing repo instead of silently ignoring it" and "initProject refuses
inside a team workspace and writes nothing"; `test/cli.test.ts` — "init refuses a brief carrying a
stray prompt marker and leaves nothing behind"; `test/init-templates.test.ts` — "an unknown template
id and an overflowing preamble fail before any side effect".

### INV-Q2: init creates only what is absent, so a re-run is idempotent

**Guarantee.** Every seeded file and starter directory that already exists is left alone and
reported in `leftAlone`. An existing .gitignore only gains the missing ignore lines, each on its
own line. A README.md without the managed markers is adopted (the brief goes to TUMWATER.md) and
never rewritten.

**Binds.** `src/init/init.ts` (`seedWriters`'s `claim`, `ensureGitignore`),
`src/brief/brief.ts` (`briefFile`).

**Pinned by.** `test/init.test.ts` — "initProject never clobbers existing files and is
idempotent", "initProject never clobbers an existing PRINCIPLES.md", "initProject appends both
ignore entries to an existing .gitignore on their own lines" and "initProject adopts a repo whose
README has no tumwater markers instead of refusing"; `test/init-templates.test.ts` — "initProject
--template leaves existing starter directories alone and reports them as leftAlone".

### INV-Q3: a prompt is never silently dropped

**Guarantee.** A prompt that differs from the brief an existing file already carries is refused,
and the refusal names the file that owns the brief. Adopting over a TUMWATER.md without markers is
refused. A marked TUMWATER.md never gains a duplicate README.md. A bare init re-seeds from the
existing brief.

**Binds.** `src/init/init.ts` (`resolveInitPlan`), `src/brief/brief.ts` (`briefFile`).

**Pinned by.** `test/init.test.ts` — "initProject refuses a prompt that differs from the one a
README-owned brief carries", "a TUMWATER.md-owned brief refuses a different prompt instead of
writing it into a new README.md", "initProject refuses to adopt over a TUMWATER.md without
markers", "a TUMWATER.md-owned brief never gains a duplicate README.md on a matching or bare init"
and "a bare init re-seeds a lost config from the README's prompt (portability 4a/7)".

### INV-Q4: the init commit holds only the files init created, and none is half-written

**Guarantee.** The commit pathspec is the created files minus tumwater.json and the starter
directories, so a user's unrelated dirty files stay uncommitted and the config stays untracked. A
repo that only gained a config gets no commit. Seeded files are written atomically.

**Binds.** `src/init/init.ts` (`seedProject`), `src/files/files.ts` (`writeTextAtomic`).

**Pinned by.** `test/init.test.ts` — "initProject leaves user's unrelated dirty files
uncommitted", "initProject seeds the config from a tracked tumwater.example.json and keeps it
untracked", "a repo that only gains a config reports it and stays uncommitted" and "initProject
leaves no half-written file when a seeded write dies mid-way".

### INV-Q5: a dry run writes nothing

**Guarantee.** `dryRun` does the same validation and returns the same created and left-alone
lists, but writes no file, edits no .gitignore, calls no `git init` and makes no commit. Listing
templates touches nothing either.

**Binds.** `src/init/init.ts` (`resolveInitPlan`, `seedProject`, `ensureGitignore`), `src/cli/cli-init.ts`
(`cmdInit`).

**Pinned by.** `test/init.test.ts` — "initProject --dry-run writes nothing: no files, no gitignore
edit, no commit"; `test/init-templates.test.ts` — "cmdInit --list-templates prints the catalog and
exits 0 without touching the repo".

### INV-Q6: bootstrap is seeded only on a fresh project

**Guarantee.** `bootstrap.untilPlansDone` goes into a newly created config only when
`isFreshProject` holds: no commits, or history that holds only scaffolding. A repo that already
carries code gets none.

**Binds.** `src/init/init.ts` (`isFreshProject`, `isScaffoldingPath`).

**Pinned by.** `test/init.test.ts` — "initProject seeds bootstrap on a fresh project",
"initProject seeds bootstrap in a repo with no commits", "initProject seeds bootstrap when a
repo's only history is scaffolding" and "initProject seeds no bootstrap when the repo already
carries code".

## The usage report fold: a warm read equals a cold one

`collectReport` (`src/report/report-data.ts`) and `collectReportSince`
(`src/report/report-since-data.ts`) both fold the event log through `foldWindowEvents`. It keeps a bounded memo (`reportFoldCache`, `REPORT_FOLD_CACHE_MAX`)
and either reuses it, folds the appended complete lines, or falls back to a full
`readWindowEvents` pass. The memo is correct only if every warm answer equals the cold one.

### INV-R1: a warm fold equals the cold read, and an appended event counts once

**Guarantee.** A cache hit on an unchanged log (same dev, ino, mtime and size, by
`sameStatIdentity`) returns the stored fold. Growth on the same file folds only the lines past the
stored offset. The offset a full pass seeds is the scan's own end (`raw.liveEnd`), not the earlier
stat's size, so an event appended between the stat and the read is never folded twice. A legacy
`merged` line appended to a warm fold folds as `merge_done`.

**Binds.** `src/report/report-fold.ts` (`foldWindowEvents`, `foldLineInto`, `foldEventInto`),
`src/files/files.ts` (`sameStatIdentity`).

**Pinned by.** `test/report-fold-cache.test.ts` — "warm collectReport equals the cold read before
and after appends", "a merge appended after a warm fold counts once, including in the role split"
and "a legacy `merged` line appended after a warm fold folds as merge_done";
`test/report-data.test.ts` — "collectReport does not double-count an event appended between the
cache's stat and its read".

### INV-R2: a torn trailing write folds only once its newline lands

**Guarantee.** The append arm reads through `readCompleteLines`, which holds back a newline-less
tail. A grown log with no complete new line returns the stored fold unchanged, and the next call
folds the completed line whole.

**Binds.** `src/report/report-fold.ts` (`foldWindowEvents`), `src/files/tail.ts`
(`readCompleteLines`).

**Pinned by.** `test/report-fold-cache.test.ts` — "a torn trailing write is ignored until its
newline lands".

### INV-R3: a replaced or shrunken log refolds from scratch

**Guarantee.** The append arm runs only when the size grew and dev and ino match the stored
entry. A log replaced by a different file (even one larger than the stored offset) or a shrunken
one takes the full `readWindowEvents` pass, so no fold mixes two files' bytes.

**Binds.** `src/report/report-fold.ts` (`foldWindowEvents`, `ReportFoldEntry`'s `dev` and `ino`).

**Pinned by.** `test/report-fold-cache.test.ts` — "a rotated log replaced by a fresh larger one
refolds instead of folding the new log's bytes" and "a shrunken log (rotation) refolds instead of
misaligning the byte offset".

### INV-R4: the coverage proof follows the window

**Guarantee.** The memo key includes `fromKey`, so a moved window gets a fresh entry and its own
`fileCovers` instead of carrying an older window's proof. An empty or missing log reads as fully
covered, not truncated, and the proof updates when the first event is appended.

**Binds.** `src/report/report-fold.ts` (`foldWindowEvents`), `src/report/report-data.ts`
(`collectReport`), `src/report/report-since-data.ts` (`collectReportSince`).

**Pinned by.** `test/report-fold-cache.test.ts` — "the coverage proof follows the window, not the
memo's seed: empty-log vacuous arm flips on first append"; `test/report-data.test.ts` —
"collectReportSince treats an empty or missing event log as fully covered, not truncated" and
"collectReportSince proves coverage on a same-day log start and notes a log born inside the
window".

### INV-R5: both reports aggregate through one fold, with the merge share named

**Guarantee.** `collectReport` and `collectReportSince` fold every event through
`foldUsageEvent`, so a trailing window and a same-seed day slice agree. Merge-slot tokens and cost
go into `mergeTokens` and `mergeCostUsd`, never into `tokensOut` or `costUsd` inside the fold, and
each collector adds the merge share to its surfaced totals. A role-scoped window excludes the
merge share. The GitHub-issues mirror's four outcome events fold into one team-only
`githubIssuesByOutcome` map keyed by outcome (`queued`, `closed`, `declined`, `lost`), each event
contributing exactly one issue to exactly one bucket, so the day series and the trailing window
name the same outcomes and a lost issue is never counted as closed as well.
Each `review_dropped` event folds into `droppedReviewsByRole` by its source role through the one `foldUsageEvent`, absent when the window saw none.

**Binds.** `src/report/report-usage-fold.ts` (`foldUsageEvent`) and `src/report/report-usage-types.ts` (`UsageFold`, `DayFold` — the
per-day slot shape the memoized window fold caches),
`src/report/report-data.ts` (`collectReport`), `src/report/report-since-data.ts`
(`collectReportSince`).

**Pinned by.** `test/report-data.test.ts` — "collectReportSince aggregation matches a same-seed
collectReport slice", "collectReport folds merge_done/merge_failed usage into the day and totals,
with the merge share named", "collectReportSince folds merge_done/merge_failed usage into the
window totals" and "collectReportSince scopes a trailing window to one role, excluding the merge
share"; `test/report-usage-fold.test.ts` — "the GitHub-issues mirror events name each outcome
once, keyed by outcome not source"; `test/report-data.test.ts` — "collectReport and
collectReportSince tally the GitHub-issues mirror by outcome, zero meaning absent, team scope
only".

## History rows: each merge verdict shows once, and missing evidence keeps the raw label

`runRows` (`src/history/history-data.ts`) is the pure collector the CLI, the GUI and the tests
share. `readRunRows` (the last-N view) and `readRunRowsSince` (`--since`) read the event log and
feed it. Each row is one finished run, and a queued row joins the merge outcome of the change it
queued.

### INV-S1: a row's duration and model come only from its own run_start

**Guarantee.** `runRows` pairs each run_end with its run_start through the shared
`runStartMap` and `runStartModelMap`. A row whose start is not in the read gets `durationMs: null`
(a dash), never a made-up span, and its model is null when the start is absent or carries no
model. A start or end `ts` that a hand edit can write but `new Date` cannot represent — a finite
`1e16`, past Date's ±8.64e15 ms range — reads as no instant the same way: `eventTs`, the one home
of the usable-instant test, guards both ends of the pairing, so the corrupt start pairs no entry
and the corrupt end reads unpaired, never a fabricated ~1e16 ms span. The role view's fold reads
each run_end's `ts` through the same test: a line whose stamp carries no usable instant
contributes neither an outcome row nor its usage to the role's spend. Rows come back newest
first, at most `limit` of them, filtered by role.

**Binds.** `src/history/history-data.ts` (`runRows`, `RunRow`), `src/events/event-read.ts`
(`runStartMap`, `runSpanMs`, `runStartModel`, and the pairing's keyed lookups `runStartTs` and
`applyRunStartModel`, which the report's streaming folds use instead of re-formatting the key),
`src/roles/role-view-history.ts` (`historyOf`'s outcome filter and usage fold).

**Pinned by.** `test/event-read.test.ts` — "run timestamps finite but past Date's range pair and
span to nothing"; `test/history-data.test.ts` — "runRows pairs each run_end with its run_start for
the duration", "runRows renders no duration when the run's start is outside the scanned window",
"runRows names the model its run_start carried, or none when the start is absent or unnamed" and
"runRows returns the newest limit rows, newest first, and filters by role" and "runRows keeps a
base id's instances only under the withInstances scope"; `test/docs-cli-role.test.ts` —
"docs-cli-role: historyOf drops a run_end whose ts carries no usable instant from both the
outcome list and the usage fold".

### INV-S2: the last-N view grows its window, and only up to a ceiling

**Guarantee.** `readRunRows` re-reads with a four-times larger tail window while the rows fall
short of `limit` or a row's start is unpaired, but only if the read filled the window. It stops at
`HISTORY_SCAN_MAX_EVENTS`. `history -n` accepts only 1..`HISTORY_MAX_RUNS`.

**Binds.** `src/history/history-data.ts` (`readRunRows`, `HISTORY_SCAN_MAX_EVENTS`,
`HISTORY_MAX_RUNS`).

**Pinned by.** `test/cli-history.test.ts` — "history grows the scan window to pair a run_start the
first window's boundary cut off", "history --role grows its scan window until it reaches the
role's runs" and "history -n accepts 1..200 and fails zero, negative, non-numeric, and over-large
values".

### INV-S3: a queued row reads its change's verdict, and each attempt's verdict shows on one row

**Guarantee.** The authoring row takes the change's final verdict, walking forward through
recovery re-pins (`isRecoveryPin`) and stopping at a pin that starts a fresh change. A
recovery row takes the retriable verdict of the attempt it re-pinned (`recoveredAttemptVerdict`).
While a re-pinned attempt is pending, the authoring row keeps "queued". The `claimTop` cursor
hands each queued run the newest unclaimed pin at or before its end, so two runs never claim one
pin.

**Binds.** `src/history/history-queued.ts` (`resolveQueuedResult`, `recoveredAttemptVerdict`,
`isRecoveryPin`, `endsChange`, `bucketMergeEvents`), `src/runner/runner-leftover.ts` (`recoverLeftover`,
the "recovered leftover work from " summary prefix).

**Pinned by.** `test/history-data.test.ts` — "a queued run resolves to its change's merge outcome
— merged or merge_failed (BUGS.md 2026-09-30)", "a queued run resolves past a rebased retriable
failure to the recovery's merged verdict (BUGS.md 2026-10-10)", "while a re-queued attempt is
pending, the recovery row shows the failure and the authoring row waits to merge", "a change
re-queued after seven review timeouts and then rejected reads each attempt once (feature-3,
2026-10-18)", "a recovery pin after a change that ended is a fresh change's first attempt, read by
the authoring rule" and "a retriable verdict is not swept up by the next FRESH change's merge
(BUGS.md 2026-10-10)".

### INV-S4: missing evidence keeps the raw label, and the join never crosses roles

**Guarantee.** `resolveQueuedResult` returns null (the row stays "queued") when the merge has no
outcome yet, when no outcome matches the pin's sha, when the run_end carries `heldOnBranch` (a
held relief run enqueued nothing, so nothing claims the earlier change's pin), when the row's
run_start sits before a since-read's `floorTs`, or when the row's end, the pin it would claim, or
the outcome it would read carries no usable instant: `eventTs`, the one home of the
usable-instant test, guards every stamp the join orders by, so a corrupt stamp fabricates no
ordering — a past-Date-range `1e16` end claims no pin outright, and a corrupt pin or outcome ts
matches nothing. Pins and outcomes are bucketed per role
(`bucketMergeEvents`), so a `--role` filter or a role list never lends one role's verdict to
another. A torn outcome falls back to its type's default text.

**Binds.** `src/history/history-queued.ts` (`resolveQueuedResult`, `claimQueuedPin`, `attemptVerdict`,
`bucketMergeEvents`), `src/history/history-data.ts` (`runRows`).

**Pinned by.** `test/history-data.test.ts` — "a queued run whose merge is still in the pipeline
keeps the raw label", "a queued run stays raw when no merge outcome matches its pinned sha", "a
queued row whose run_start predates the join read's floor keeps the raw label", "a heldOnBranch
run_end is not joined, and the earlier queued run keeps its own verdict (interlock relief 1/4)",
"the resolution survives the --role filter and never crosses roles", "runRows takes a list of role
ids, joining each queued row's merge verdict" and "a queued run's torn merge outcome reads as its
type default, never [object Object]". `test/history-queued.test.ts` — "a queued row whose run_end
carries no usable instant (an out-of-range 1e16, a torn string stamp) claims no pin and keeps the
raw queued label", "a merge_done whose ts carries no usable instant matches no pin, so the queued
row keeps the raw queued label" and "a merge_queued pin whose ts carries no usable instant is
claimed by no row, so the queued row keeps the raw queued label".

### INV-S5: the --since view holds exactly the window's runs, with a wider read for the join

**Guarantee.** `readRunRowsSince` returns the run_ends at or after the cutoff and drops everything
before it. A run that spans the cutoff renders a dash, because the ts filter removes its start
too. Its queued verdict still resolves, because the join reads `RUN_ROW_JOIN_BACKSLACK_MS` further
back through `readEventsSinceJoined`. `covered` stays false while the log starts inside the
window, and a missing or empty log reads as no rows over a covered window.

**Binds.** `src/history/history-data.ts` (`readRunRowsSince`, `RUN_ROW_JOIN_BACKSLACK_MS`,
`RunRowJoin`), `src/events/event-window.ts` (`readEventsSinceJoined`).

**Pinned by.** `test/history-data.test.ts` — "rows keep the in-window runs, newest first, and drop
everything before the cutoff", "a run spanning the cutoff renders a dash: the ts filter removes
its start too", "a queued run whose pin sits before the --since cutoff still resolves (BUGS.md
2026-09-30)", "covered is false while the log starts inside the window, true once an event
predates the cutoff" and "a missing or empty log reads as no rows over a covered window".

## Status polls: an observer never throws, and shows only what is still true

`tumwater status`, `tumwater doctor` and the GUI read the cached readers
in `src/status/status-polls.ts` (the main-check reader, `src/status/status-main-check.ts`, was
split out of it, and the throttled declared-check reader sits in
`src/build/build-check-poll.ts`) every second, in a process separate from the orchestrator. Every
reader must therefore tolerate a torn, foreign or stale file, and show only what is still true.

### INV-T1: main's badge is the newest merge-scope check, and an unproven check shows nothing

**Guarantee.** `mainCheckForPoll` reports the newest build_check whose scope `isFullCheckScope`
accepts: `merge`, `batch` or `baseline`, and never a `gate` check or one with `full: false`. A
pre-merge merge/batch check takes its sha from the merge_done event that follows it; a `baseline`
check runs on main's tip after the merge that put it there, so its sha is the newest merge_done at
or before its run's spawn (its log time when the event carries no spawn stamp; main's branch
head when no merge precedes it), never a merge that landed while the run was in flight or after
it.
Each falls back to main's branch head, then to the other merge. The event tail grows up to
`MAIN_CHECK_SCAN_MAX_EVENTS`, past which the badge drops. A check whose status is not one of the
three (`isMainCheckStatus`) or which has no numeric ts reads as no check. The window scan reads
each event's stamp through `eventTs`, the one home of the usable-instant test, so a hand-edited
stamp a `new Date` cannot represent — a finite `1e16` past Date's ±8.64e15 ms range — is no data
here: it neither becomes the newest check, nor joins the merge_done pairing that names the sha a
check covers, nor holds the cleared state live against the newest full build_check, nor closes the open red spell, nor wins the
blame the red detail publishes — a corrupt `main_culprit` neither takes the last-wins culprit pick
nor opens the red spell, so it replaces no real verdict's blame and fabricates none. A verdict that ran
carries `checkedAt` (the event's settle stamp, else its log time) and, when it passed,
`nextDueAt` (`checkedAt` + `check.fullIntervalMinutes`, absent when the interval is 0 or the
check was skipped); a red carries no clock due because the watch rechecks the next head rather
than waiting for the interval. So the surfaces say how old main's full verdict is and when the
next is due (Hourly full check part 4/4). A red that cleared when its one confirming
full run has not settled — the newest `main_check` carrying `cleared: true`, newer than the
newest full build_check and followed by no settled `main_check` — reads as `cleared` (the
clearing head at its clearing time), never as the older red verdict.

**Binds.** `src/status/status-main-check.ts` (`mainCheckForPoll`, `scanMainCheck`, `scanMainCheckWindow`, `isMainCheckStatus`,
`MAIN_CHECK_SCAN_MAX_EVENTS`, `MainCheckStatus`), `src/build/build-check-events.ts`
(`isFullCheckScope`).

**Pinned by.** `test/status-data-team.test.ts` — "snapshot carries mainCheck from the newest
merge-scope build_check event" and "a merge-scope check with a foreign status reads as no
mainCheck"; `test/status-header.test.ts` — "the status header carries a mainCheck badge only after
a merge-scope check"; `test/status-polls.test.ts` — "mainCheckForPoll derives nextDueAt from the
verdict's checked time and the interval (part 4/4)", "mainCheckForPoll prefers the run's settle
time as checkedAt when the event carries it", "a red verdict carries checkedAt but no interval
nextDueAt (a red is rechecked on each new head)", "a baseline check names the head it covered,
not a merge that landed after it (part 4/4)", "a baseline check names the head it ran on when a
merge lands during its run", "an interval of 0 (one full run per new head)
leaves nextDueAt absent", "a cleared red whose confirming full run has not settled reads cleared
(part 4/4)", "a cleared red ends when its confirming full run settles", "a corrupt future-stamped
cleared red is no data, so the confirming verdict still reads", "a corrupt future-stamped merge
is no data, so the check still names the head it covered", "a corrupt future-stamped cleared red
does not end a live cleared state", "a corrupt future-stamped passing main_check does not close the open red spell", "a corrupt future-stamped main_culprit is no data, so the real
verdict still blames" and "a corrupt future-stamped main_culprit alone carries no red detail".

### INV-T3: the merge marker displays only while the orchestrator lives and a queued change it names is unfinished

**Guarantee.** `queueInFlight` returns nothing unless `running` is true. `liveMergeMarker` shows an
older-format marker only while its sha is queued. A per-change marker keeps only its well-formed
records whose sha is queued, and shows only while one of them is not `done`. A malformed record is
dropped, never read.

**Binds.** `src/status/status-polls.ts` (`queueInFlight`, `liveMergeMarker`),
`src/merge/merge-slot.ts` (`isMergeChange`, `readMergeMarker`).

**Pinned by.** `test/status-polls.test.ts` — "liveMergeMarker shows a single-change marker
only while its sha is queued", "liveMergeMarker keeps only the queued records and hides a marker
whose queued records are all done" and "liveMergeMarker drops a null or malformed record instead of
throwing".

### INV-T4: a broken tumwater.json never blinds an observer

**Guarantee.** `configForStatus` never throws. It returns the fresh config when it is valid,
otherwise the last valid config this process loaded for that root, otherwise defaults. A fixed file
is picked up on the next poll. The same read (`configStateForStatus` under `configForStatus`)
exposes the load failure to observers: an invalid config reports its error text and a missing
config the missing-file sentence, neither ever throwing, while the observer keeps the last
known-good config — so a running team never silently keeps its last good config.

**Binds.** `src/status/status-polls.ts` (`configStateForStatus`, `configForStatus`),
`src/config/config.ts` (`loadConfigCached`).

**Pinned by.** `test/status-data.test.ts` — "snapshot survives a broken tumwater.json and recovers
when it is fixed" and the `configProblem` assertions in it; `test/status-polls.test.ts` —
"configStateForStatus reports why the live config is not fresh while configForStatus keeps the last
known-good one".

### INV-T5: each poll owns its runner state, and an unchanged file is not re-read

**Guarantee.** `runnerStateForPoll` serves an unchanged state file from the stat-keyed cache and
returns a copy, so a caller's mutation never reaches the next poll. A missing file yields a fresh
state.

**Binds.** `src/status/status-polls.ts` (`runnerStateForPoll`), `src/files/stat-cache.ts`
(`cachedByStat`).

**Pinned by.** `test/status-data.test.ts` — "snapshot serves unchanged runner state from the
stat-keyed cache without re-reading" (it pins the cache hit and the per-poll copy) and
"runnerStateForPoll yields a fresh state for a role with no state file".

### INV-T6: each standing doctor-twin alert is gated by its snapshot flag and worded by its doctor row

**Guarantee.** The eight standing doctor-twin alerts — no-check, no-brief, brief-truncated,
role-notes-truncated, role-lessons-over-cap, salvage-patches, instance-pool, config-problem — are
raised by `buildStandingAlerts` (team-alert-standings.ts) only when their snapshot flag stands
(`noDeclaredCheck`, `noBrief`, `briefTruncated`, a non-empty `roleNotesOverCap`, a non-empty
`roleLessonsOverCap`, a non-empty
`salvagePatches`, or a non-empty `configProblem`; instance-pool by the
configured pool itself, `smallPoolProblems`). Seven are amber. no-check is the one blue info alert
(titled "Declaring a build check"): its row reads ok while tumwater declares the check itself, so
its detail is checkBuildCheck's ok sentence, whole. The amber detail is the warn sentence of the
doctor row it twins (checkBrief, checkRoleNotes — read once per poll and shared by the
`role-notes-truncated` and `role-lessons-over-cap` arms, so both carry the same joined sentence
when both halves warn, checkSalvagePatches,
smallPoolProblems; config-problem phrases the `init` row's config-validity
failure from the `configProblem` string, with the remedy) — so the rendered alert and the
`tumwater doctor` row cannot disagree on the trigger, the caps, or the remedy, and both
surfaces (`tumwater status`'s banners, the dashboard's `alerts`) show
them from the one `teamAlerts` source. A caller that passes no standing inputs raises none of
them (the pre-alert rendering), never a false one. An over-cap PRINCIPLES.md raises none of the
eight: the `principlesTruncated` snapshot key and the doctor `principles` row stay the diagnostic,
and the orchestrator instead queues the director a one-shot consolidation prompt
(`requestPrinciplesConsolidation`, `src/prompt/principles-consolidation.ts`) — one at a time, gated
so an over-cap episode never repeats the assignment. The same poll covers a project that declares
no deterministic check: `requestCheckDeclaration` (`src/prompt/check-declaration-request.ts`) queues
the director one declaration prompt, at most one at a time, never while a check is declared, and
retries only when main's head has moved and at least 24 hours have passed since the last attempt
(`.tumwater/check-declaration.json`) — a stamp the file holds that no clock can reach (a hand edit's
`1e400`, which parses to Infinity and would keep the one day-gate shut forever) reads as no record,
so the gate opens and the prompt is requested. A thrown attempt-record write (an unwritable
`.tumwater`, a full disk) reports `{ requested: true, error }` — the prompt is already queued —
and the poll warns instead of ending the team; the attempt is remembered in-process (keyed by
root), so a write that keeps failing cannot reopen the retry gate every poll — the gate stays
shut until the write works again or the process restarts, and the queued-prompt guard holds the
episode to one assignment meanwhile.

**Binds.** `src/ui/team-alert-standings.ts` (`buildStandingAlerts`),
`src/ui/team-alerts.ts` (`teamAlerts`' `standings` argument),
`src/status/status-data.ts` (the per-poll `collectRoleLessonsOverCap` read that fills the flag),
`src/ui/status-render.ts` (`renderStatus`), `src/ui/status-payload.ts`
(`alertFields`) — the two call sites that pass `{ snap, config, root }` — and
`src/prompt/principles-consolidation.ts` (`requestPrinciplesConsolidation`), the
over-cap assignment that replaces the removed `principles-truncated` alert.

**Pinned by.** `test/team-alerts.test.ts` — "the standing amber alerts raise from the
snapshot's raw flags, worded like their doctor rows" (each flag raises its amber alert with
the row's own wording; the flag gates it, and an over-cap `principlesTruncated` snapshot raises
no `principles-truncated` alert) and "tumwater status prints the standing no-check
banner from the snapshot's flag", and "the standing role-lessons-over-cap alert twins the doctor
role notes row's lessons clause" (the lessons flag alone raises only `role-lessons-over-cap`, its
detail is `checkRoleNotes(root)`' warn sentence whole, a store inside both caps raises nothing, and
both halves together emit note first then lessons, each carrying the one joined sentence);
`test/status-payload.test.ts` — the raw-flag suites (they
assert the `principlesTruncated` key stands while no `principles-truncated` alert accompanies
it) and "the payload's roleLessonsOverCap follows the lessons store caps and clears under them"
(the `roleLessonsOverCap` key and its alert stand at 13 lessons and clear at 12);
`test/principles-consolidation.test.ts` — the one-assignment-at-a-time gate over an
over-cap file; `test/check-declaration-request.test.ts` — one declaration request at a time, the
retry gate, a hand-edited out-of-range stamp reading as no record, no request while a check is
declared, an attempt-record write that throws reporting the error with the prompt still counted
as queued, and a record write that keeps failing not reopening the day-gate — the process holds
the attempt.

## Runner ids: only feature and bugfix split, and everything about a role resolves through its base

A base role may run several runner ids (`feature`, `feature-2`, `bugfix-3`, …), each keying its own
state, branch and session, while every lookup about the role resolves through `baseRoleOf`. The id
arithmetic lives in `src/roles/runner-ids.ts`; scheduling, the gate polls, doctor's holds, status,
the pause commands and config validation all go through it.

### INV-U1: only a feature or bugfix id with an index of 2 or more is an instance

**Guarantee.** `baseRoleOf` maps `<feature|bugfix>-N` (N ≥ 2) to its base and returns every other id
unchanged, including `feature-1`, `clean-2` and custom names. `instanceIndex` is N for an instance
and 1 for anything else. Both read the one `INSTANCE_ID_SOURCE` pattern.

**Binds.** `src/roles/runner-ids.ts` (`INSTANCE_ROLES`, `INSTANCE_ID_SOURCE`, `baseRoleOf`,
`instanceIndex`).

**Pinned by.** `test/runner-ids.test.ts` — "baseRoleOf and instanceIndex map only a base role's -N
ids".

### INV-U2: the runner set is the enabled roles in config order, with twice the instances once a role splits

**Guarantee.** `runnerIds` lists each enabled role's bare id in `config.roles` order. For an
`INSTANCE_ROLES` base at `instances: N > 1` it then lists `-2` through `-2N`. At the default count
it is exactly the enabled bare ids. A disabled base contributes no id. `runnerEnabled` agrees: an
id runs only while its base is enabled and its index is within that runner count, so lowering the
count turns the surplus off.

**Binds.** `src/roles/runner-ids.ts` (`runnerIds`, `runnerEnabled`, `runnerCount`,
`RUNNERS_PER_INSTANCE`).

**Pinned by.** `test/runner-ids.test.ts` — "runnerEnabled reads the base role and its configured
instance count", "runnerIds enumerates enabled roles and each instance base's extra runners" and
"runnerIds omits disabled roles and their instances".

### INV-U3: instance 1 pauses under <role>-1 only while the role has siblings, and a base pause stops every instance

**Guarantee.** `instancePauseKey` gives the bare id of a split role the key `<role>-1`, and every
other id its own id. `runnerPaused` is true for the runner's own key, its base role's key, or (for
an instance role's bare id) `<role>-1`. A `<role>-1` pause therefore stops instance 1 and not its
siblings.

**Binds.** `src/roles/runner-ids.ts` (`instancePauseKey`, `runnerPaused`); callers include
`src/scheduling/skip.ts` (`runnerPaused`).

**Pinned by.** `test/runner-ids.test.ts` — "instancePauseKey and runnerPaused give instance 1 its
own pause key only while the role has siblings".

### INV-U4: an instance shares its base role's catalog entry, tier, model and spend cap

**Guarantee.** `roleById`, `roleTier`, `yieldScaledRole`
(`src/roles/roles.ts`) and `configForRole` (`src/config/config-views.ts`) answer for an instance
exactly as for its base. `pollRoleCapGate` sums the instances' spend against the base role's cap,
pauses every instance together, and emits one `role_cap_paused` naming the base.

**Binds.** `src/roles/roles.ts`, `src/config/config-views.ts`, `src/gates/role-cap-gates.ts`
(`pollRoleCapGate`, `roleCapVerdicts`).

**Pinned by.** `test/runner-ids.test.ts` — "role helpers resolve an instance id through its base
role", "configForRole resolves an instance id's model through its base role" and "the per-role cap
groups instances: their spend sums against the base role's cap".

### INV-U5: a custom role cannot take an instance-shaped name

**Guarantee.** `validateConfig` rejects a custom role whose name `baseRoleOf` maps to a different
id, so a custom role can never shadow a feature or bugfix instance's state.

**Binds.** `src/config/config-validation-roles.ts` (`validateCustomRoles`).

**Pinned by.** `test/runner-ids.test.ts` — "a custom role name shaped like an instance id is a
validation error".

## Context shake: old bulky output becomes a recoverable pointer, never the recent window

Every pi run loads `src/pi-extension/context-shake.ts`. Once the context fills past a crossing, it
replaces old tool results with pointers through persisted `context_edit` entries. `shakePlan` is
the pure selector; the default export `contextShake` is the thin adapter that maps pi's `turn_end`
onto it and carries the summary note.

### INV-V1: only an old, bulky, successful read or bash result is elided, and never twice

**Guarantee.** A candidate is a `toolResult` from `read` or `bash` that is not an error, has a
session entry id, is longer than `SHAKE_MIN_CHARS`, does not already start with `ELIDED_PREFIX`,
and has at least the protected slice of estimated tokens newer than it. Edit, write, user and
assistant messages are never touched.

**Binds.** `src/pi-extension/context-shake.ts` (`shakePlan` and its private `isCandidate`,
`SHAKE_MIN_CHARS`, `ELIDED_PREFIX`, `estimateTokens`).

**Pinned by.** `test/context-shake.test.ts` — "shakePlan elides the old bulky result and leaves the
newest slice alone", "shakePlan never selects edit, write, error, user or assistant messages",
"shakePlan leaves short and already-elided results alone", "shakePlan leaves a long already-elided
result alone instead of re-eliding it", "shakePlan skips a bulky result with no session entry to
edit" and "a result exactly at the size floor is skipped while an over-floor companion is
elided".

### INV-V2: every pointer leads back to the full text

**Guarantee.** A bash result is elided only with a recoverable path: pi's `details.fullOutputPath`,
or else one that `writeFullOutput` returns. When neither exists, the result is kept. A read
pointer names the file and a whole-line range that starts at the offset, after `nonNegativeNumber`
heals it and it is floored, clamped to line 1.

**Binds.** `src/pi-extension/context-shake.ts` (`shakePlan`, private `replacementFor`),
`src/pi-extension/full-output.ts` (`writeFullOutput`).

**Pinned by.** `test/context-shake.test.ts` — "a bash result without a pi full-output path gets
one written", "a bash result with no recoverable path is kept rather than lost", "a read pointer
names the file and the range it elided", "a read pointer counts the lines of a multi-line
result", "a read pointer without a path or offset names the file from line 1", "a read pointer
clamps a non-positive, non-finite, or missing offset to line 1", "a read pointer floors a
fractional offset to a whole line" and "the adapter writes a bash result's full output and points
the edit at it".

### INV-V3: no pass runs on an unknown fill, below the crossing, or for less than the reclaim floor

**Guarantee.** `shakePlan` is empty when the fill percentage cannot be known, when the fill is
below the first crossing, or when the whole pass would reclaim less than the floor. `percentOf`
uses a finite percent when pi gives one, else tokens over window; a non-finite or negative token
count or window, or a window of 0, is unknown, not a fill. A team-sized context on the 1M primary
therefore plans nothing.

**Binds.** `src/pi-extension/context-shake.ts` (`shakePlan`, private `percentOf`,
`SHAKE_MIN_RECLAIM_TOKENS`).

**Pinned by.** `test/context-shake.test.ts` — "shakePlan stays empty below the first crossing",
"shakePlan is empty when the whole pass would reclaim under the floor", "percentOf falls back to
tokens/contextWindow when pi gives no percent", "percentOf ignores a non-finite percent and uses
the token ratio instead", "percentOf reads a non-finite token count or window as unknowable, not
as a fill" and "a team-sized context on the 1M primary plans nothing".

### INV-V4: on a small window both passes stay under pi's compaction line

**Guarantee.** `shakeLimits` returns the tuned `SHAKE_*` constants at and above the 128k reference
window and when the window is unknown. Below 128k, the second pass sits
`COMPACTION_MARGIN_PERCENT` under `compactionPercent(window)` and the first pass keeps its
15-point lead. The protected slice and the reclaim floor scale by `windowScale`.

**Binds.** `src/pi-extension/context-shake.ts` (`shakeLimits`, `SHAKE_PERCENT`,
`SHAKE_MAX_PERCENT`, `SHAKE_PROTECTED_TOKENS`), `src/pi-extension/context-window.ts`
(`compactionPercent`, `windowScale`, `REFERENCE_WINDOW_TOKENS`, `PI_COMPACTION_RESERVE_TOKENS`).

**Pinned by.** `test/context-shake.test.ts` — "shakeLimits keeps the tuned thresholds at and above
128k and when the window is unknown", "shakeLimits keeps both passes under pi's compaction line on
a 64k window", "shakeLimits moves the passes down smoothly between 64k and 128k" and "a 64k run
is shaken at its scaled crossing with its scaled protected slice".

### INV-V5: the adapter shakes once per crossing, and its note rides exactly one tool result

**Guarantee.** `contextShake` runs at most one pass when the first crossing is reached and at most
one more when the run climbs to the second; a pass that plans nothing still uses up its crossing.
A repeat `turn_end` above an already-used crossing returns nothing. Missing or unreducible usage
and an empty context are no-ops. The summary note from `shakeNote` is appended to the next
`tool_result` only, through `appendToolResultNote`.

**Binds.** `src/pi-extension/context-shake.ts` (`contextShake`, `shakeNote`),
`src/pi-extension/tool-result-content.ts` (`appendToolResultNote`),
`src/pi-extension/context-usage.ts` (`readContextUsage`).

**Pinned by.** `test/context-shake.test.ts` — "the adapter shakes once at 70%, again at 85%, and
notes the next tool result", "the adapter shakes a 64k run at 57.5% and again at 72.5%" and "the
adapter tolerates missing usage and an empty context".

## Bounded output: an oversized read or bash result shrinks to head and tail, never past its limit and never unrecoverably

Every pi run loads `src/pi-extension/bounded-output.ts`. It rewrites every oversized `read` and
`bash` result before the model sees it. `boundText`, `boundReadResult` and `boundBashResult` are
the pure bounders, `outputLimits` picks the budgets for the model's window, and the default export
`boundedOutput` is the thin adapter on pi's `tool_result` event.

### INV-W1: a bounded text never exceeds its limit and never splits a character

**Guarantee.** `boundText` returns empty and under-limit text byte-identical. Over the limit it
keeps head and tail around a marker naming the omitted count (and the full-output path when given),
counted in code points. When the marker alone outgrows the budget, the head and tail clamp to zero
and a final hard cut keeps the result within the limit.

**Binds.** `src/pi-extension/bounded-output.ts` (`boundText`, private `cpsWhenOverLimit`).

**Pinned by.** `test/bounded-output.test.ts` — "boundText returns text under the limit
byte-identical", "boundText over the limit returns head + marker + tail within the limit",
"boundText marker names the full-output path when one is given", "boundText never splits
multi-byte UTF-8 mid-character", "boundText keeps its limit when the full-output path alone
swallows the budget", "boundText with a tiny limit and no path still stays within the limit" and
"boundText returns astral-heavy text with cps within the limit unchanged".

### INV-W2: a bounded read keeps whole lines and tells the model how to read the middle

**Guarantee.** `boundReadResult` passes ranged reads (`offset` or `limit` set), short and empty
text through untouched. Otherwise its cuts snap to line boundaries, and its marker names the file
and asks for an offset/limit re-read; nothing is copied to disk. When snapping cannot fit (lines
too long, the snap swallowing the text, or the snapped result overgrowing the limit), it falls
back to `boundText` with no path.

**Binds.** `src/pi-extension/bounded-output.ts` (`boundReadResult`, private `snapHeadForward`,
`snapTailStartForward`, `SNAP_SLACK`).

**Pinned by.** `test/bounded-output.test.ts` — "boundReadResult keeps whole lines and reports the
omitted amount", "boundReadResult passes through ranged, short, and empty results",
"boundReadResult of a 1000-line file stays under the read limit without input ranges",
"boundReadResult clamps a path-swollen marker to the marker-alone bound, not a dropped tail",
"boundReadResult falls back to a plain cut when lines are too long to snap", "boundReadResult
passes astral-heavy text through when the code-point count fits the limit", "boundReadResult falls
back to a plain cut when the line snap swallows the whole text" and "boundReadResult falls back to
a plain cut when snapping overgrows the kept head past the limit".

### INV-W3: a bounded bash result points at its complete output, and only an over-limit one earns a write

**Guarantee.** `boundBashResult` prefers pi's `details.fullOutputPath` and then never calls the
writer; otherwise it uses the path the writer returns, and with no path the marker carries none.
Empty and under-limit output (by code points, so astral-heavy text within the limit included) is
returned unchanged and the writer is never called.

**Binds.** `src/pi-extension/bounded-output.ts` (`boundBashResult`),
`src/pi-extension/full-output.ts` (`writeFullOutput`).

**Pinned by.** `test/bounded-output.test.ts` — "boundBashResult keeps the first and last line on
either side of the marker", "boundBashResult prefers pi's own fullOutputPath and never calls the
writer", "boundBashResult with no fullOutputPath and no harness root writes nothing",
"boundBashResult uses the writer's path when it provides one", "boundBashResult passes short
results through untouched", "boundBashResult returns astral-heavy under-limit text unchanged and
never writes it", "boundBashResult truncates astral-heavy text just past the code-point limit" and
"boundBashResult returns empty output untouched".

### INV-W4: the limits shrink with a small window, but never below a quarter

**Guarantee.** `outputLimits` returns `READ_LIMIT_CHARS` and `BASH_LIMIT_CHARS` at and above the
128k reference window and when the window is unknown, and scales both by `windowScale` below it,
floored at `MIN_LIMIT_SHARE`.

**Binds.** `src/pi-extension/bounded-output.ts` (`outputLimits`, `READ_LIMIT_CHARS`,
`BASH_LIMIT_CHARS`, `MIN_LIMIT_SHARE`), `src/pi-extension/context-window.ts` (`windowScale`).

**Pinned by.** `test/bounded-output.test.ts` — "outputLimits keeps the tuned limits at and above
the 128k window and when it is unknown" and "outputLimits scales both limits with a smaller
window, down to a quarter".

### INV-W5: the adapter rewrites only an oversized read or bash text result

**Guarantee.** `boundedOutput` returns nothing for any other tool, a non-array content payload, a
result with no text block (an image), and a result its bounder leaves unchanged. Otherwise it
returns a one-text-block `content` patch at the budgets `outputLimits` gives for
`ctx.model.contextWindow`, read per result; for bash it hands the bounder a writer that calls
`writeFullOutput` with the tool call id.

**Binds.** `src/pi-extension/bounded-output.ts` (`boundedOutput`).

**Pinned by.** `test/bounded-output.test.ts` — "adapter bounds oversized read results and passes
everything else through", "adapter bounds oversized bash results using pi's fullOutputPath",
"adapter persists the full output itself when pi's bash tool left no file", "adapter leaves a
non-array content payload untouched" and "adapter bounds a 64k model's results to its scaled
limits".

## Terminal text: a clipped line never overflows its columns, and a did-you-mean names only a near miss

`displayWidth`, `clipToWidth` and `padToWidth` in `src/text/text-width.ts` measure in terminal
columns, not UTF-16 code units (`truncate` in `src/text/text.ts` budgets by characters, a different
unit). `suggestClosest`, `didYouMean` and `typoSuffix` in `src/text/suggest.ts` are the one home of
the did-you-mean hint's threshold and wording.

### INV-X1: width is counted in terminal columns, per code point

**Guarantee.** `displayWidth` counts each code point as one column, except those in the
`WIDE_RANGES` table (East Asian wide and fullwidth characters and common emoji), which count two.
An astral character is one unit of width two, never two halves. Combining marks count one, so the
measure can only overestimate.

**Binds.** `src/text/text-width.ts` (`displayWidth`, private `codePointWidth`, `WIDE_RANGES`).

**Pinned by.** `test/text-width.test.ts` — "clipToWidth counts wide characters as two columns and
holds the invariant at every width".

### INV-X2: a clipped line never exceeds its width and never splits a character

**Guarantee.** `clipToWidth` returns text that fits unchanged and the empty string for a
non-positive width. Over the budget it cuts on a code-point boundary, drops a wide character that
cannot fit whole, and ends in `…`, which takes one column. A width of one clips bare, with no
ellipsis. At every width the result's `displayWidth` is at most the width and holds no lone
surrogate.

**Binds.** `src/text/text-width.ts` (`clipToWidth`).

**Pinned by.** `test/text-width.test.ts` — "clipToWidth never exceeds the requested width, even at
degenerate widths", "clipToWidth never splits a surrogate pair (no lone surrogates in clipped
lines)" and "clipToWidth counts wide characters as two columns and holds the invariant at every
width".

### INV-X3: padding reaches the exact column and never clips

**Guarantee.** `padToWidth` appends spaces until the text's `displayWidth` equals the width, so a
cell holding wide characters gets fewer spaces. Text already at or past the width is returned
unchanged, so a caller clips first when a cell must not overflow.

**Binds.** `src/text/text-width.ts` (`padToWidth`).

**Pinned by.** `test/text-width.test.ts` — "padToWidth pads with spaces to the exact display
column, and never past it".

### INV-X4: a suggestion names only a near miss

**Guarantee.** `suggestClosest` compares case-insensitively by Levenshtein distance and returns the
closest candidate within `maxDistance` (two by default), else null. A candidate more than one edit
away must share the input's first character. That filter runs inside the scan, so a disqualified
nearer candidate cannot hide a farther one that qualifies. An empty candidate list gives null.

**Binds.** `src/text/suggest.ts` (`suggestClosest`, private `editDistance`).

**Pinned by.** `test/suggest.test.ts` — "suggestClosest names the closest candidate within two
edits, case-insensitively".

### INV-X5: the hint has one wording, and the suffix is its composition

**Guarantee.** `didYouMean` renders `` — did you mean `x`?`` for a suggestion and the empty string
for none. `typoSuffix` is exactly `didYouMean(suggestClosest(input, candidates))`, so every
unknown-name error that uses it spells the hint the same way.

**Binds.** `src/text/suggest.ts` (`didYouMean`, `typoSuffix`).

**Pinned by.** `test/suggest.test.ts` — "didYouMean wraps a suggestion in the pinned wording, empty
string for none" and "typoSuffix appends the did-you-mean wording for a close typo, nothing
otherwise".

## Thinking strip and context notes: a small window sends no old thinking, and each threshold warns once

`src/pi-extension/strip-thinking.ts` and `src/pi-extension/context-budget.ts` are pi extensions
loaded on every pi run. Their rules are pure exported functions (`stripsThinking`, `stripThinking`,
`contextNote`) behind a thin default-export adapter. The strip edits only what one request sends
(pi's `context` event), never the session file.

### INV-Y1: only a small-window chat-completions model loses its thinking

**Guarantee.** `stripsThinking` holds only when the model's `api` is `STRIP_THINKING_API`
(`openai-completions`) and `declaredWindow` gives a positive window of at most
`STRIP_THINKING_MAX_WINDOW` (262,144). Any other API keeps its thinking whatever the window, and a
missing model, or a missing, non-finite, negative or zero window, keeps it too.

**Binds.** `src/pi-extension/strip-thinking.ts` (`stripsThinking`, `STRIP_THINKING_API`,
`STRIP_THINKING_MAX_WINDOW`), `src/pi-extension/context-window.ts` (`declaredWindow`).

**Pinned by.** `test/strip-thinking.test.ts` — "stripsThinking holds for a chat-completions model at
or under the 256k window", "stripsThinking keeps the thinking of a large-window model",
"stripsThinking keeps signed thinking on every other API, whatever the window" and "stripsThinking
keeps the thinking when the model or its window is unknown or unusable".

### INV-Y2: the strip removes every thinking block, copies only what it changes, and says when it changed nothing

**Guarantee.** `stripThinking` drops every `thinking` block from every assistant message, the newest
included. Messages it does not change come back as the same objects, the input is never mutated, an
assistant message that only thought stays with empty content, and it returns null when no message
carried thinking.

**Binds.** `src/pi-extension/strip-thinking.ts` (`stripThinking`).

**Pinned by.** `test/strip-thinking.test.ts` — "stripThinking removes every thinking block, the
newest message's included", "stripThinking passes untouched messages through as the same objects and
never mutates", "stripThinking returns null when no message carries thinking" and "stripThinking
leaves an assistant message that only thought with empty content".

### INV-Y3: each stripped request is a prefix of the next

**Guarantee.** Because every thought is stripped, not all but the newest, the messages sent for
request k are a prefix of those sent for request k+1, so a server that can only rewind its prompt
cache to a checkpoint never re-reads the transcript. The adapter reads the model per request and
leaves the context untouched (returns undefined) for a non-qualifying model, no model, no message
list, or nothing to strip.

**Binds.** `src/pi-extension/strip-thinking.ts` (`stripThinking`, default export
`stripThinkingExtension`).

**Pinned by.** `test/strip-thinking.test.ts` — "each request's stripped history is a prefix of the
next request's" and "the extension strips a qualifying model's request and leaves the rest alone".

### INV-Y4: a context note fires once per threshold, for the highest one crossed

**Guarantee.** `contextNote` returns null below the first of `CONTEXT_THRESHOLDS` (50, 70, 85), for
a null, undefined or non-finite percent, and for a threshold at or below `lastWarned`. When several
are crossed at once it names only the highest. The note's advice depends only on the threshold, not
the role, and an unusable token count or window drops the count parenthetical rather than printing
half a reading.

**Binds.** `src/pi-extension/context-budget.ts` (`contextNote`, `CONTEXT_THRESHOLDS`).

**Pinned by.** `test/context-budget.test.ts` — "contextNote stays silent below the first threshold
and on unknown usage", "contextNote fires once per threshold and names the numbers", "contextNote
jumps to the highest crossed threshold instead of replaying the lower ones", "contextNote advice is
role-agnostic, so the reviewer and conflict runs can carry it" and "contextNote omits the token
counts when they are unknown".

### INV-Y5: the note follows the tool result, and usage is never asked for once nothing is left to say

**Guarantee.** The extension appends the note after the result's own content (a result with no
content array gets the note alone), and composed after bounded-output it follows the bounded result.
A context without usage or with a throwing getter yields no note and no throw (`readContextUsage`).
With no thresholds, or once the last threshold has fired, it returns without calling
`getContextUsage`.

**Binds.** `src/pi-extension/context-budget.ts` (default export `contextBudget`),
`src/pi-extension/context-usage.ts` (`readContextUsage`), `src/pi-extension/tool-result-content.ts`
(`appendToolResultNote`).

**Pinned by.** `test/context-budget.test.ts` — "the extension appends the note after the tool
result's own content, once per threshold", "a tool result with no content array still gets the note
alone", "the extension tolerates a context without usage or a throwing getter", "empty thresholds
warn at nothing and never ask for a projection", "the extension stops asking for usage once the last
threshold has fired" and "composed after bounded-output the way pi composes handlers, the note
follows the bounded result".

## Local time: a day is the local calendar day, and an age or countdown never reads negative

`src/text/datetime.ts` is the one home of the local calendar-day rule and of `humanSeconds`'s
s/m/h/d phrasing behind every relative time; the `<n><unit>` duration grammar, its
`durationLabel`/`betweenWindow` echoes and `spanLabel` (a measured span rounded to the whole
second) live in `src/text/duration.ts`. The GUI's browser script
keeps its own twins of a few of these, which this section does not bind.

### INV-Z1: a day key is the local calendar day, never the UTC date

**Guarantee.** `formatDate` renders `YYYY-MM-DD` from the local date parts, and `dayKey` is
`formatDate` of the instant. `dayAt(n, now)` is local midnight n days before `now`, with the Date
constructor rolling month and year edges.

**Binds.** `src/text/datetime.ts` (`formatDate`, `dayKey`, `dayAt`).

**Pinned by.** `test/datetime.test.ts` — "dayKey is the LOCAL calendar day of the instant, never the
UTC date", "formatDate renders the local calendar date, zero-padded, from date parts alone" and
"dayAt returns local midnight offset from the given instant, rolling month/year edges".

### INV-Z2: a trailing window holds exactly its days, and a day count survives DST

**Guarantee.** `dayWindow(days, now)` gives inclusive `from` and `to` keys for `days` local calendar
days ending on `now`'s day, both derived from the one `now`. `daysBetween` counts whole days between
two keys through `Date.UTC`, so a DST shift cannot move it by one, and it is negative when `toKey`
is earlier.

**Binds.** `src/text/datetime.ts` (`dayWindow`, `daysBetween`).

**Pinned by.** `test/datetime.test.ts` — "dayWindow bounds a trailing window of `days` local
calendar days ending today" and "daysBetween counts whole calendar days, across DST and in either
direction".

### INV-Z3: a timestamp's date and clock come from one Date, and a corrupt instant reads as the em dash

**Guarantee.** `formatTimestamp` builds both halves from one `Date`, so they cannot disagree across
midnight. It renders a `ms` the `Date` constructor cannot represent — non-finite, or finite but
past Date's ±8.64e15 range (`isDateInstant` is the one home of the test) — as `—`, never `NaN`.
`formatTime` and `pad2` zero-pad to two digits and leave longer numbers alone.

**Binds.** `src/text/datetime.ts` (`formatTimestamp`, `formatTime`, `pad2`).

**Pinned by.** `test/datetime.test.ts` — "formatTimestamp renders date and clock from ONE Date, so
its halves cannot disagree", "formatTimestamp renders a non-finite instant as the em dash, never
NaN", "formatTime renders the zero-padded local wall clock from date parts alone" and "pad2
zero-pads to two digits and leaves longer numbers alone".

### INV-Z4: an age or a countdown is whole seconds and never negative

**Guarantee.** `secondsSince` and `secondsUntil` round to whole seconds and clamp at zero. A future
instant reads 0 ago, and a passed deadline reads 0 until. `humanUntil` and `humanSince` are
`humanSeconds` over them, with `humanAgo` adding ` ago` to `humanSince`.

**Binds.** `src/text/datetime.ts` (`secondsSince`, `secondsUntil`, `humanUntil`, `humanSince`, `humanAgo`).

**Pinned by.** `test/datetime.test.ts` — "humanUntil renders how-long-until an instant in one call"
and "secondsSince and secondsUntil round to whole seconds and never go negative, and humanAgo reads
the same span with the ago suffix".

### INV-Z5: a duration reads in one of four buckets, and a rounding carry moves up a bucket

**Guarantee.** `humanSeconds` reads seconds under a minute, then minutes, hours and days, rounding
within each bucket. A count that rounds up to 60 minutes or 24 hours is shown in the next bucket
(`1h`, `1d`), never as `60m` or `24h`. A day or more reads days, never an hour count.

**Binds.** `src/text/datetime.ts` (`humanSeconds`).

**Pinned by.** `test/datetime.test.ts` — "humanSeconds buckets sub-second-to-day spans compactly".

### INV-Z6: a refused duration names its slip, and no spelling the grammar accepts gains one

**Guarantee.** `durationSlipClause` answers a value `parseDurationMs` refused with one appended
clause naming which slip it is (a missing unit, a unit spelled as a word or in the wrong case,
whitespace, a negative, a fractional or zero count, a repeated or out-of-order unit, or a final
number left without a unit), or `""` when it cannot name one better than the grammar line does. It
never quotes the value and never rewords the standing message, so both refusals keep their existing
shape. No spelling the grammar accepts gains a clause — checked over a generated space of valid
composites, which is what holds the branches in order.

**Binds.** `src/text/duration.ts` (`durationSlipClause`); consumers `src/cli/cli-args.ts`
(`parseDurationFlag`, the `--since`/`--until`/`--for`/`--in`/`--at` family) and
`src/gui/gui-prompt-commands.ts` (`checkedPromptDefer`).

**Pinned by.** `test/duration-slip.test.ts` — "durationSlipClause answers empty for every spelling
the grammar accepts", "durationSlipClause orders the slips so the first fix is the one named" and
"durationSlipClause is always an appended clause, never a report of its own".

## Full tool output: a pointer names a complete file inside the harness, or there is no pointer

The module is the side-effect half of the two context extensions, kept apart so their rules stay
pure. It finds the harness root itself because a pi run's working directory may be a worktree.

### INV-AC1: the root walk is bounded and finds the nearest .tumwater/

**Guarantee.** `findTumwaterRoot` checks `startDir` and its ancestors for a `.tumwater/` directory,
at most 64 directories including `startDir` — `paths.ts`'s `nearestTumwaterRoot`'s
`walkUp(startDir, 63, …)` climb, with the undefined answer spelled null. It returns the first one it
finds, and null when none is within the bound or the filesystem root comes first.

**Binds.** `src/pi-extension/full-output.ts` (`findTumwaterRoot`), `src/paths.ts`
(`nearestTumwaterRoot`), `src/files/files.ts` (`walkUp`).

**Pinned by.** `test/full-output.test.ts` — "findTumwaterRoot walks up to the harness root" and
"findTumwaterRoot gives up after 64 levels without .tumwater/ instead of looping forever".

### INV-AC2: with no harness root or a failed write, the result is null and nothing throws

**Guarantee.** `writeFullOutput` returns null when there is no root, and turns any mkdir or write
error into null, so its callers keep the result rather than point at a missing file.

**Binds.** `src/pi-extension/full-output.ts` (`writeFullOutput`).

**Pinned by.** `test/full-output.test.ts` — "writeFullOutput returns null when no ancestor has
.tumwater/" and "writeFullOutput returns null when the write fails instead of throwing".

### INV-AC3: a returned path holds the whole output, never a truncated one

**Guarantee.** The write goes through `writeTextAtomic`, so a process that dies mid-write leaves no
file at the target, and a returned path names a file holding the exact text passed in.

**Binds.** `src/pi-extension/full-output.ts` (`writeFullOutput`), `src/files/files.ts`
(`writeTextAtomic`).

**Pinned by.** `test/full-output.test.ts` — "writeFullOutput leaves no truncated log when the
process dies mid-write" and "writeFullOutput writes into .tumwater/log/tool-output named by
toolCallId".

### INV-AC4: the file is named by the tool call id, and the name stays inside tool-output

**Guarantee.** The file is `<id>.log` under `toolOutputDir(root)`, where `<id>` is `toolCallId` with
each character outside `[\w-]` replaced by `_`. A missing, non-string or empty id gets
`result-<ms>.log` instead.

**Binds.** `src/pi-extension/full-output.ts` (`writeFullOutput`), `src/paths.ts` (`toolOutputDir`).

**Pinned by.** `test/full-output.test.ts` — "writeFullOutput writes into .tumwater/log/tool-output
named by toolCallId", "writeFullOutput falls back to a timestamped name when the tool call has no
id" and "writeFullOutput keeps a toolCallId with path characters inside tool-output".

### INV-AC5: the OS temp root is never claimed as a team root

**Guarantee.** All three `.tumwater`-root walks — `findTeamRoot`, `findTumwaterRoot`,
`nearestTumwaterRoot` — reject the resolved OS temp root (`os.tmpdir()` realpath'd on both sides,
`isOsTempRoot`) even when it holds a `.tumwater` dir, so a stale one leaked there by an earlier
run is never claimed as a team root and never rewritten by the next (the poison cannot renew
itself); a real root in a *child* of the temp root is still found, so the guard is not overbroad.

**Binds.** `src/paths.ts` (`isOsTempRoot`, `nearestTumwaterRoot`), `src/concurrency/check-slots.ts`
(`findTeamRoot`), `src/pi-extension/full-output.ts` (`findTumwaterRoot`).

**Pinned by.** `test/paths.test.ts` — "isOsTempRoot matches the resolved OS temp root and rejects a
child of it" and "nearestTumwaterRoot never claims a stale .tumwater at the OS temp root";
`test/check-slots.test.ts` — "findTeamRoot never claims a stale .tumwater/state at the OS temp
root"; `test/full-output.test.ts` — "findTumwaterRoot never claims a stale .tumwater at the OS temp
root".

## System-prompt trim: pi's docs section never goes out, and nothing else in the prompt changes

`src/pi-extension/trim-system-prompt.ts` is a pi extension loaded on every pi run. Its rule is a
pure exported function (`withoutDocsSection`) behind a thin default-export adapter. It edits only
the system prompt that pi's `before_agent_start` event hands it.

### INV-AB1: the docs section goes with the blank lines before it, and every other byte stays

**Guarantee.** `withoutDocsSection` removes the first `<docs>`…`</docs>` span (the match is
non-greedy) together with the newlines directly before it, so the sections around it keep the one
blank line between them and a docs section last in the prompt leaves no trailing blank lines.
Everything outside that span is returned byte for byte.

**Binds.** `src/pi-extension/trim-system-prompt.ts` (`withoutDocsSection`, `DOCS_SECTION`).

**Pinned by.** `test/trim-system-prompt.test.ts` — "withoutDocsSection cuts the docs section and
keeps every other section byte for byte" and "withoutDocsSection leaves a prompt with no docs
section alone" (its second assertion covers the docs-last case).

### INV-AB2: a prompt with no docs section, or none at all, is left to pi

**Guarantee.** `withoutDocsSection` returns null for a prompt with no docs section (a custom
prompt, or a pi that no longer renders one), and the handler then returns undefined, so pi keeps
its own prompt; a missing or non-string `systemPrompt` also returns undefined. The extension never
substitutes text of its own.

**Binds.** `src/pi-extension/trim-system-prompt.ts` (`withoutDocsSection`, default export
`trimSystemPrompt`).

**Pinned by.** `test/trim-system-prompt.test.ts` — "withoutDocsSection leaves a prompt with no docs
section alone" and "the extension trims on every model, whatever window it declares".

### INV-AB3: the trim applies on every model, whatever window it declares

**Guarantee.** The `before_agent_start` handler does not read the model, so a 64k, 128k or 1M
window, or no model at all, gets the same trimmed prompt.

**Binds.** `src/pi-extension/trim-system-prompt.ts` (default export `trimSystemPrompt`).

**Pinned by.** `test/trim-system-prompt.test.ts` — "the extension trims on every model, whatever
window it declares".

## Team map: a run's `<team>` block lists exactly the enabled roles

`src/prompt/team-map.ts` renders the `<team>` block from a roster the run prompt builds from
config and the role catalog (`teamRoster` in src/run/run-prompt.ts).

### INV-TM1: a run's `<team>` block lists exactly the enabled roles, in config order, plus director and reviewer

**Guarantee.** The roster is `enabledRoleIds(config)` in `config.roles` order, minus the director.
A disabled role never appears in any run's block. Each run's block opens with the fixed director
and reviewer rows, then one row per enabled role, and marks only the run's own base role with
`(you)`. A role with more than one instance says so in its row.

**Binds.** `src/prompt/team-map.ts` (`teamMapBlock`), `src/run/run-prompt.ts` (`teamRoster`).

**Pinned by.** `test/prompt-team-map.test.ts` — "teamMapBlock lists the two fixed rows, then every
roster role in roster order, and only the self row carries (you)", "a roster instance count above
one shows in its row, and a count of one shows nothing", and "a run's team block omits a disabled
role and marks its own base role for a feature-2 run" — and `test/prompt-roles.test.ts` — "the team block sits between the identity line and the worktree
preamble in a run prompt".

## Shared phrases: a count agrees with its noun, a hold or budget never reads NaN, and an unreadable field falls back to fixed wording

`src/text/phrases.ts` is the single home of these wordings, so the event feed, the failure digest,
the status surfaces and the CLI cannot drift apart. It is pure presentation over `format.ts`'s
tokens.

### INV-AE1: a count's word is singular for exactly one and plural for every other count

**Guarantee.** `plural(n, one, many)` renders `n === 1` with `one` and every other count, zero
included, with `many` (default `one` plus `s`); `agree` makes the same choice without printing the
count. The GUI keeps its own JS copy in `gui-client.ts`, which this entry does not bind.

**Binds.** `src/text/phrases.ts` (`plural`, `agree`).

**Pinned by.** `test/phrases.test.ts` — "plural and agree treat exactly one as singular and every
other count as plural".

### INV-AE2: a span under two minutes reads in seconds, and a hold never reads negative

**Guarantee.** `shortSpanPhrase` reads a span in seconds while the rounded seconds count is under
120, and in whole minutes otherwise, so a span that rounds up to two minutes reads `2m`, never
`120s`. `holdPhrase` clamps a negative or unreadable hold to `for 0s` and names `(relapse N)` only
when the escalation count is above zero.

**Binds.** `src/text/phrases.ts` (`shortSpanPhrase`, `holdPhrase`).

**Pinned by.** `test/phrases.test.ts` — "shortSpanPhrase rounds a near-two-minute span into the
minute arm, never 120s" and "holdPhrase clamps an unreadable or negative hold to 0s and adds the
relapse only past zero".

### INV-AE3: a budget phrase reads a non-numeric field as $0.00, never $NaN

**Guarantee.** `budgetPhrase` coerces the spent and cap fields through `finiteNumber` with a
fallback of 0 before the money format renders them, so a string, `NaN` or infinite value reads
`$0.00`.

**Binds.** `src/text/phrases.ts` (`budgetPhrase`).

**Pinned by.** `test/phrases.test.ts` — "budgetPhrase reads a non-numeric or non-finite event field
as $0.00, never $NaN".

### INV-AE4: a tool-call label is one bounded line naming the path's basename or the command after any leading cd

**Guarantee.** `describeToolCall` takes the first string among `path`, `file_path`, `command`,
`cmd`, `pattern` and `url`; a `path` or `file_path` reduces to its basename, a `command` or `cmd`
loses any leading `cd <dir> &&` (or `;`) prefixes, and the others stay verbatim. The detail is
squashed to one line of at most 32 characters. The label is the tool name and the detail, the bare
detail when the name is empty, and the bare name when the args give no string detail.

**Binds.** `src/text/phrases.ts` (`describeToolCall`, `withoutLeadingCd`).

**Pinned by.** `test/phrases.test.ts` — "describeToolCall summarizes common arg shapes tersely",
"describeToolCall with an omitted toolName yields the bare detail, no leading space",
"describeToolCall basenames path-like keys and shows the others verbatim", "describeToolCall
prefers the first present key in path, file_path, command, cmd, pattern, url order",
"describeToolCall falls back to the bare tool name for non-object or non-string args" and
"describeToolCall drops a leading cd so the label names the command".

### INV-AE5: an unreadable reason or failure kind falls back to fixed wording

**Guarantee.** `firstReason` returns the first reason when it is a string and the fixed
no-reasons wording otherwise. `backendKindPhrase` names each known backend-failure kind and reads
any other kind, or none, as `backend failure`.

**Binds.** `src/text/phrases.ts` (`firstReason`, `backendKindPhrase`).

**Pinned by.** `test/phrases.test.ts` — "firstReason returns the first string reason and falls back
when there is none" and "backendKindPhrase names each backend-failure kind and falls back on an
unreadable kind".

## Display formats: each number, money, size and hash format has one home and one rule

`src/text/format.ts` is presentation only: it imports nothing but `text.ts`, so any layer can
render through it. The GUI's browser script keeps its own twins of some of these formats
(`fmtTokens`, the money and cap cells, the file-size label), which this section does not bind.

### INV-AA1: a token count is bare below 10,000, then one-decimal k, then one-decimal M

**Guarantee.** `compactTokens` renders an integer as-is below 10,000, `(n/1000).toFixed(1)` plus
`k` from 10,000, and `(n/1e6).toFixed(1)` plus `M` from 1,000,000. 999,999 reads `1000.0k`, the
same as the report's table.

**Binds.** `src/text/format.ts` (`compactTokens`).

**Pinned by.** `test/format.test.ts` — "compactTokens renders bare integers below 10,000",
"compactTokens renders one-decimal k at and above 10,000" and "compactTokens renders one-decimal M
at and above 1,000,000".

### INV-AA2: a short hash is its first 8 characters, and a missing hash reads "?"

**Guarantee.** `shortSha` slices `textOr` of its argument to 8 characters. A string or finite
number abbreviates; `undefined`, `null`, an object, NaN or Infinity reads `?`, never `undefined`.

**Binds.** `src/text/format.ts` (`shortSha`), `src/text/text.ts` (`textOr`).

**Pinned by.** `test/format.test.ts` — "shortSha abbreviates a hash to its first 8 characters".

### INV-AA3: money always shows cents, and a cap drops only a whole-dollar .00

**Guarantee.** `usd` renders `$` and exactly two decimals. `usdCap` renders the same, then strips
a trailing `.00` only, so `$50` and `$12.34`, never `$12.3`.

**Binds.** `src/text/format.ts` (`usd`, `usdCap`).

**Pinned by.** `test/format.test.ts` — "usd always keeps two decimals; usdCap drops a whole-dollar
.00".

### INV-AA4: a disk size is always GB, and a byte count takes the largest 1024-based tier

**Guarantee.** `formatGB` renders one decimal and ` GB` at any magnitude. `formatBytes` picks GB,
MB or KB at 1024-based thresholds with one decimal, and renders a count under 1024 as a bare
integer with ` B`.

**Binds.** `src/text/format.ts` (`formatGB`, `formatBytes`).

**Pinned by.** `test/format.test.ts` — "formatGB renders one decimal and the unit" and
"formatBytes picks the largest of the B/KB/MB/GB tiers, one decimal each".

### INV-AA5: a prompt note is joined by exactly one blank line, unconditionally

**Guarantee.** `appendPromptNote` returns the prompt, `\n\n`, then the note, with no trimming and
no skip for an empty note, so the separator lives in one place.

**Binds.** `src/text/format.ts` (`appendPromptNote`).

**Pinned by.** `test/format.test.ts` — "appendPromptNote joins a note to the prompt with one blank
line, even an empty note".

### INV-AA6: a token count in a window label is thousands-separated and carries its unit

**Guarantee.** `tokenWindowLabel` renders a token count with `toLocaleString("en-US")` grouping
(`128000` reads `128,000`, `999` stays bare) and appends `-token window`, so a window that reads
without its separator or with a drifted unit cannot slip into the doctor's model checks, which
print a cataloged model's window as `<model> — <label>` through it.

**Binds.** `src/text/format.ts` (`tokenWindowLabel`), `src/doctor/doctor-codex-checks.ts`,
`src/doctor/doctor-opencode-checks.ts`.

**Pinned by.** `test/format.test.ts` — "tokenWindowLabel thousands-separates a token count and
appends the unit".

### INV-AA7: the ci surfaces name a commit or lock hash by its first 7 characters

**Guarantee.** `shortCiId` slices its string argument to 7 characters, so the parity block's tip
and lock hash (`src/observer/ci-parity.ts`), the remote-CI prompt block's sha
(`src/observer/remote-ci.ts`), the status table's github badge (`src/ui/badges.ts`) and the ci
role view's parity line (`src/roles/role-render.ts`) all abbreviate through one home and the
length cannot drift per consumer. Each surface keeps its own absent-value placeholder (the badge
renders the empty string, the prompt block `?`). The event feed's and the doctor's hash
abbreviation is `shortSha`'s 8-character format (INV-AA2) — a different convention, deliberately
not unified with this one.

**Binds.** `src/text/format.ts` (`shortCiId`), `src/observer/ci-parity.ts`,
`src/observer/remote-ci.ts`, `src/ui/badges.ts`, `src/roles/role-render.ts`.

**Pinned by.** `test/format.test.ts` — "shortCiId abbreviates a ci-surface id to its first 7
characters"; each surface's rendered row is pinned by its own test (`test/ci-parity.test.ts`,
`test/remote-ci.test.ts`, `test/badges.test.ts`, `test/role-view.test.ts`).

## Text shaping: a bounded line never overflows or splits a character, and a count is plain decimal

`src/text/text.ts` is the single home of these one-line text rules, so a display surface, a prompt
cap and an input parser cannot drift apart. It is presentation and parsing only: it uses node
built-ins alone and can be imported from any layer.

### INV-AD1: a truncated line is at most max characters and never ends on a lone surrogate

**Guarantee.** `truncate` returns `s` unchanged when it fits. Otherwise it cuts to `max - 1` code
units, backing off one more when the cut would split a surrogate pair (`cutSplitsSurrogatePair`),
drops trailing whitespace the cut leaves behind, and appends `…`. A non-positive `max` gives `""`.

**Binds.** `src/text/text.ts` (`truncate`, `cutSplitsSurrogatePair`).

**Pinned by.** `test/text.test.ts` — "truncate leaves a string unchanged when it fits, including the
exact boundary", "truncate cuts to at most max characters, ellipsis included", "truncate drops a
trailing space the cut leaves behind before appending the ellipsis", "truncate never splits a
surrogate pair (no lone surrogates in clipped labels)", "truncate never returns a string longer than
max (the display-width invariant)" and "truncate with a non-positive max fits nothing and returns the
empty string".

### INV-AD2: a squashed detail is one line, collapsed before it is bounded

**Guarantee.** `squash` is `truncate(collapseWhitespace(s), max)`. Every whitespace run becomes one
space and both ends are trimmed before the cut, so the budget is spent on words, not on newlines.

**Binds.** `src/text/text.ts` (`squash`, `collapseWhitespace`).

**Pinned by.** `test/text.test.ts` — "collapseWhitespace folds runs of spaces, tabs, and newlines to
single spaces" and "squash collapses whitespace before it bounds the line".

### INV-AD3: a capped prompt text keeps a plain prefix and always says it was cut

**Guarantee.** `truncateWithNote` returns text of at most `max` characters unchanged. Past that it
keeps exactly the first `max` code units (`max - 1` when that cut would split a surrogate pair),
with no ellipsis or trim, and then appends `\n…[<label> truncated at <max> chars]`, which names
`max`, not the number of units kept.

**Binds.** `src/text/text.ts` (`truncateWithNote`, `cutSplitsSurrogatePair`).

**Pinned by.** `test/text.test.ts` — "truncateWithNote passes short text through and appends its
marker past the cap" and "truncateWithNote never splits a surrogate pair at the cut boundary".

### INV-AD4: a count parses only as a plain decimal digit run that is a safe integer

**Guarantee.** `parsePositiveInt` and `parseNonNegativeInt` accept only `^\d+$` with no leading zero
(a lone `"0"` is allowed) that `Number()` gives as a safe integer. Hex, exponent, sign, whitespace
padding, a decimal point, zero-padding and an overflowing run all give null. `parsePositiveInt` also
rejects 0, and `parseNonNegativeInt` accepts it.

**Binds.** `src/text/text.ts` (`parsePositiveInt`, `parseNonNegativeInt`).

**Pinned by.** `test/text.test.ts` — "parsePositiveInt accepts plain decimal only — hex, scientific,
signed, and padded forms are null" and "parseNonNegativeInt accepts plain decimal only and allows
zero".

### INV-AD5: untrusted text reaches the terminal without control characters except newline and tab

**Guarantee.** `stripTerminalControls` removes every C0 control except `\n` and `\t`, plus DEL and
the C1 block U+0080–U+009F. ESC goes with the rest, so no OSC or CSI sequence survives. The CLI's
output helpers (`src/terminal.ts`) apply it, as do several stderr diagnostics and the notify command's message text; event JSON is
not stripped, so machine-readable output stays byte-exact.

**Binds.** `src/text/text.ts` (`stripTerminalControls`).

**Pinned by.** `test/text.test.ts` — "stripTerminalControls removes ESC/C0/C1/DEL and keeps only
newline and tab".

### INV-AD6: a refused count names its slip, and no spelling the parsers accept gains one

**Guarantee.** `decimalSlipClause` answers a value `parsePositiveInt`/`parseNonNegativeInt` refused
with one appended clause naming which slip it is (whitespace, an inner space, digit grouping, a
sign, a hexadecimal, binary, or octal spelling, scientific notation, a fractional part, a zero
where the caller's kind wants a positive one, leading-zero padding, or a digit run past
`MAX_SAFE_INTEGER`), or `""` when it cannot name one better than the standing refusal does —
including the empty value and a leading `-` with no digits after it, which is a dropped flag
rather than a signed count. It never quotes the value and never rewords the standing message, so
every existing `… (got "…")` refusal keeps its shape. No spelling the parsers accept gains a
clause — checked over a generated space of accepted counts, which is what holds the branches in
order. The `kind` argument decides the zero clause alone.

**Binds.** `src/text/text.ts` (`decimalSlipClause`); consumers `src/cli/cli-args.ts`
(`parseCountFlag`, `parsePositionFlag`, `parsePortFlag`), `src/cli/cli-question-commands.ts`
(`questions answer <n>`), and `src/gui/gui-args.ts` (`intQuery`, the GUI's count/position
validator).

**Pinned by.** `test/text-count-slip.test.ts` — "decimalSlipClause names nothing for a count the
parsers accept", "decimalSlipClause names the shape of each rejected count",
"decimalSlipClause's zero clause follows the caller's kind" and "decimalSlipClause is always an
appended clause, never a report of its own"; `test/gui-args.test.ts` — "intQuery names the count
slip in its 400"; and `test/gui-issues.test.ts` — "GET /api/issues-show refuses a missing or
malformed position with the shared 400 wording"; end-to-end shape pins in
`test/cli-flag-value-errors.test.ts`.

## Untrusted JSON: a torn, foreign or wrong-shaped value reads as no data, never as a throw or a stand-in

`src/files/json-object.ts` and `src/files/json-files.ts` are the one home of the reads every state
file, event-log line, pi or backend wire line and request body goes through. Keeping the rule in
one place means one consumer cannot accept a value the others reject.

### INV-AF1: null, an array and a scalar are never a JSON object, and a non-object section reads as empty

**Guarantee.** `isJsonObject` is true only for a non-null, non-array object, so JSON null,
an array and every scalar are refused. `objectOrEmpty` returns the same object when given one and
a fresh empty object for anything else, so a caller can index a section without a guard.

**Binds.** `src/files/json-object.ts` (`isJsonObject`, `objectOrEmpty`).

**Pinned by.** `test/json-object.test.ts` — "a plain object is a JSON object, narrowed to an
indexable record", "an array is not a JSON object (an array is an object in JS)", "scalar values are not JSON objects" and
"objectOrEmpty keeps a plain object and reads every other value as an empty section".

### INV-AF2: a line that does not parse to an object reads as null, never a throw

**Guarantee.** `parseJsonObject` returns the parsed object for text that is a JSON object, and
null for a torn line, an empty string, or valid JSON that is null, an array or a scalar.

**Binds.** `src/files/json-object.ts` (`parseJsonObject`).

**Pinned by.** `test/json-object.test.ts` — "parseJsonObject parses an object and reads every
other JSON value as no data".

### INV-AF3: a list field keeps only its strings, and a number field is finite or the caller's fallback

**Guarantee.** `stringList` keeps the string entries of an array and reads a non-array as the empty
list. `finiteNumber` accepts any finite number, negative included, and `nonNegativeNumber` accepts
zero and positives; each returns the caller's fallback for NaN, an infinity or a non-number (and
`nonNegativeNumber` for a negative). It matters because a NaN or negative cost makes every
budget-cap comparison false.

**Binds.** `src/files/json-object.ts` (`stringList`, `finiteNumber`, `nonNegativeNumber`).

**Pinned by.** `test/json-object.test.ts` — "stringList keeps only the string entries of a mixed
array", "stringList reads a non-array field as the empty list", "finiteNumber accepts any finite
number, negative included, and rejects poison" and "nonNegativeNumber keeps zero and positives,
rejects negatives and poison".

### INV-AF4: a missing, torn or non-object state file reads as null, and an atomic write never leaves a torn file or a tmp remnant

**Guarantee.** `readJsonFile` returns null for a missing file, a torn file, or valid JSON that is
not an object. `writeJsonAtomic` replaces the target in one step with the caller's newline
convention; a failed write is rethrown, its tmp file is removed and the target keeps its old bytes.

**Binds.** `src/files/json-files.ts` (`readJsonFile`, `writeJsonAtomic`).

**Pinned by.** `test/json-files.test.ts` — "readJsonFile treats missing or torn files as no data,
not errors", "readJsonFile treats a valid JSON non-object as no data", "writeJsonAtomic replaces
the target atomically, honoring the caller's newline convention" and "writeJsonAtomic rethrows a
failed write, removes its tmp, and leaves the target untouched".

### INV-AF5: both backends' usage blocks carry totalTokens as the sum of the four counts

**Guarantee.** `canonicalUsageBlock` builds the usage block with `totalTokens` equal to input plus
cache read plus cache write plus output, and the cost wrapped as `{ total }`, so the two stream
translators cannot drift apart on the sum or the envelope.

**Binds.** `src/files/json-object.ts` (`canonicalUsageBlock`); consumers
`src/agent/claude/claude-stream.ts` and `src/agent/opencode/opencode-stream.ts`.

**Pinned by.** `test/json-object.test.ts` — "canonicalUsageBlock sums the four counts into
totalTokens and wraps the cost".

### INV-AF6: a config file a hand edit wrote in JSONC is named as such, and only when it really is

**Guarantee.** When a strict `JSON.parse` of a config file fails, `jsonSlipSuffix` adds one clause
naming the JSONC convenience the text actually holds — a comment (at its opening line/column) or a
trailing comma (at the closer it precedes) — and adds nothing when it holds neither, so the clause
is a true statement about the file rather than a guess at the parser's reason, and the parser's own
report is kept in front of it. The scan tracks double-quoted strings, so a `//` in a command or a
`,}` in a note is never named. `stripJsonc` is the same scanner on the removing side, so the two
cannot disagree about what counts as a comment.

**Binds.** `src/files/json-syntax.ts` (`jsonSlipSuffix`, `stripJsonc`); consumers
`src/config/config.ts` (`parseJsonConfig`), `src/config/config-write-whole.ts` (`replaceConfigText`) and
`src/agent/opencode/opencode-config.ts` (`operatorMcpNames`, which stays there and calls the moved
`stripJsonc`).

**Pinned by.** `test/json-syntax.test.ts` — "a line comment in otherwise valid JSON names the rule
and the position", "a trailing comma names the closer it precedes, not the comma", "a slip inside a
string value is never named" and "a file with neither slip keeps the parser's bare report";
`test/config-validation.test.ts` — "loadConfig names the JSONC spelling a hand-edited tumwater.json
carries"; `test/config-write.test.ts` — "replaceConfigText names the JSONC spelling in a rejected
whole-file write".

## Queue files: one file per entry, ordered by name, and a missing queue reads as empty

The director's prompt inbox (`src/inbox/inbox.ts`) and the durable merge queue
(`src/merge/merge-queue.ts`) both list, name, stamp and remove entries through
`src/files/file-queue.ts`. Keeping those rules in one file stops the ordering and the race
handling from drifting between the two queues.

### INV-AG1: a listing is the exact-extension entries oldest first by filename, a missing or non-directory queue reads as empty, and any other read error is thrown

**Guarantee.** `listQueueFiles` returns the full paths of the entries whose names end in exactly
the given extension (case-sensitive), sorted by filename. A directory that is missing (ENOENT) or a
path that is not a directory (ENOTDIR) reads as an empty list; any other read error, such as EACCES,
is thrown, so an unreadable queue never reads as an empty one and hides queued work.

**Binds.** `src/files/file-queue.ts` (`listQueueFiles`).

**Pinned by.** `test/file-queue.test.ts` — "listQueueFiles reads a missing directory as an empty
queue", "listQueueFiles keeps only matching extensions, oldest-first by filename", "listQueueFiles
reads a queue path that is a regular file as an empty queue" and "listQueueFiles rethrows an
unreadable queue directory instead of reading it as empty".

### INV-AG2: an entry's name sorts by stamp, then by zero-padded sequence, with the pid keeping two processes apart

**Guarantee.** `queueFileName` returns `<stamp>-<seq padded to 6 digits>-<pid><ext>`. Names with
same-width stamps sort by stamp first, then by the padded sequence (10 after 9), and the pid is
part of the name so two processes using the same stamp and sequence do not collide.

**Binds.** `src/files/file-queue.ts` (`queueFileName`).

**Pinned by.** `test/file-queue.test.ts` — "queueFileName orders across processes and breaks ties
with seq and pid".

### INV-AG3: a stamp is read back only from a leading run of exactly 13 digits, and anything else is unstamped

**Guarantee.** `queueFileStamp` returns the number from a name that starts with exactly 13 digits
followed by `-`, which is the stamp `queueFileName` wrote. A shorter or longer digit run, a name with
no digits and the empty string return null, never a guessed date.

**Binds.** `src/files/file-queue.ts` (`queueFileStamp`).

**Pinned by.** `test/file-queue.test.ts` — "queueFileStamp round-trips queueFileName's stamp and
rejects non-conforming names".

### INV-AG4: removing an entry that already vanished reports false, and any other removal error is thrown

**Guarantee.** `removeQueueFile` returns true when it removed the file and false when the file was
already gone (ENOENT), the normal race with a concurrent dequeue or cancel. Any other error is
rethrown.

**Binds.** `src/files/file-queue.ts` (`removeQueueFile`).

**Pinned by.** `test/file-queue.test.ts` — "removeQueueFile reports true for a file it removed",
"removeQueueFile reports false for a file that already vanished" and "removeQueueFile rethrows
errors other than ENOENT".

## Deferred prompts: only the writer's exact marker defers or is stripped, and a prompt is due at its stamp

`tumwater prompt --at` keeps the deferral inside the queue file's text, so no queue format migrates.
One module both composes and reads the marker, so the delivery and display surfaces cannot disagree.

### INV-AI1: only a marker in the writer's exact shape, the stamp line plus the blank separator, defers a prompt, and a stamp that does not parse reads as deliverable

**Guarantee.** `notBeforeMs` returns a time only for text that starts with the stamp line
`notBeforeMarker` writes followed by the blank separator line. Operator content that merely starts
with the prefix, a marker without the blank separator, and a stamp in the writer's shape that
`Date.parse` rejects all read as null, which is deliverable.

**Binds.** `src/inbox/prompt-not-before.ts` (`notBeforeMarker`, `notBeforeMs` and the
`NOT_BEFORE_MARKER` pattern).

**Pinned by.** `test/prompt-not-before.test.ts` — "notBeforeMarker round-trips through notBeforeMs
to the millisecond and strips to the body" and "a writer-shaped stamp that Date.parse rejects is
neither deferred nor stripped"; `test/inbox.test.ts` — "operator content that merely starts with a
marker-shaped line is never treated as plumbing" and "a marker line without the writer's blank
separator is content, not a deferral".

### INV-AI2: the stripper removes exactly what the parser accepts, once, and passes every other text through unchanged

**Guarantee.** `stripNotBeforeMarker` removes the leading marker only when `notBeforeMs` accepts it,
and removes just that one marker. Any other text, including a stamp that does not parse, is returned
as given. Its consumers are `inbox.ts`, `inbox-edit.ts` and `run-prompt.ts`.

**Binds.** `src/inbox/prompt-not-before.ts` (`stripNotBeforeMarker`).

**Pinned by.** `test/prompt-not-before.test.ts` — "notBeforeMarker round-trips through notBeforeMs
to the millisecond and strips to the body" and "a writer-shaped stamp that Date.parse rejects is
neither deferred nor stripped".

### INV-AI3: a deferred prompt is due when now reaches its stamp, and a prompt without a marker is due at once

**Guarantee.** `deliverableAt` is true for a null stamp and for a stamp at or before now, so a prompt
is due at its stamp's own millisecond. `deliverableNow` parses the text's marker and applies the
same check.

**Binds.** `src/inbox/prompt-not-before.ts` (`deliverableAt`, `deliverableNow`).

**Pinned by.** `test/prompt-not-before.test.ts` — "deliverableAt delivers at the stamp's own
millisecond, not before"; `test/inbox.test.ts` — "counts exclude deferred prompts and include them
once due".

## Pending prompts: an unfulfilled request goes back to its own role's queue, a resume reclaims exactly that file, and images follow the request

The queue file is the durable store for a dequeued request, so every outcome that leaves the request
undone hands it back before the run ends. One class holds that policy beside the queue mechanics in
`src/inbox/inbox.ts`.

### INV-AJ1: an unfulfilled request is re-queued into the running role's own queue, and a null or empty prompt queues nothing

**Guarantee.** `requeueUnfulfilled` enqueues the prompt into the queue of the role the
`PendingPrompt` was built for, so a re-queued request never crosses roles, and returns without
queueing for a null or empty prompt. `requeuePendingUnfulfilled` re-queues whatever is still
recorded and then clears the memory copy. Callers are `src/run/run-verdict.ts`,
`src/runner/runner-recovery.ts` and `src/runner/runner-run.ts`.

**Binds.** `src/inbox/pending-prompt.ts` (`requeueUnfulfilled`, `requeuePendingUnfulfilled`).

**Pinned by.** `test/pending-prompt.test.ts` — "requeueUnfulfilled puts the prompt back in the
role's own queue — never across roles" and "requeueUnfulfilled ignores null;
requeuePendingUnfulfilled requeues and clears memory".

### INV-AJ2: a non-director requeue for resume records its queue file, and the resume reclaims exactly that file or nothing; the record is consumed either way

**Guarantee.** For a non-director role `requeueForResume` stores the new queue file in
`state.resumePromptFile`; a director takes the plain requeue path and records nothing, and a null or
empty prompt leaves the record untouched. `reclaimForResume` clears the record on every call, takes
the recorded file only when the run is resuming, and reclaims nothing when that file has vanished.
It never takes another prompt enqueued meanwhile. Its caller is `src/run/run-resume.ts`.

**Binds.** `src/inbox/pending-prompt.ts` (`requeueForResume`, `reclaimForResume`).

**Pinned by.** `test/pending-prompt.test.ts` — "requeueForResume: director takes the plain path; a
role records the queue file", "requeueForResume ignores null without touching the resume record",
"reclaimForResume consumes the flag even when not resuming — a stale record never survives",
"reclaimForResume takes the exact recorded file, not whatever enqueued meanwhile" and
"reclaimForResume reclaims nothing when the file was cancelled meanwhile".

### INV-AJ3: a request's images are removed by its queue file's stem only when it was not handed back; a requeue moves them to the new stem and replaces a vanished reference with one loss note

**Guarantee.** `settleImages` removes the same-stem images of the recorded queue file unless a
requeue marked them retained, and always forgets the request afterwards. A requeue moves each
attachment to the new queue file's stem, and a reference whose file is gone is dropped and replaced
by one loss note. A resume that reclaims the requeued file records it as its queue file, so the
resume's own fulfilment sweeps the moved images.

**Binds.** `src/inbox/pending-prompt.ts` (`settleImages` and the private `enqueueCarryingImages`),
via `movePromptImages` and `stripVanishedImageReferences` in `src/inbox/inbox-attachments.ts`.

**Pinned by.** `test/pending-prompt.test.ts` — "settleImages removes a fulfilled request's images
and keeps a requeued request's", "cancel removes an image a requeue moved to the new queue file's
stem", "a requeue whose prompt lost one attachment still carries the survivors", "settleImages never
deletes a file named by hand-typed prompt text" and "a resumed request's images survive the
interrupted run and are swept from the reclaimed file's stem once the resume fulfils it".

## Prompt images: an attachment is exactly a same-stem image sibling, a reference is exactly the writer's line, and no save or move overwrites another image

Images live beside the prompt's queue file under its stem, so the stem decides which files every
sweep and move touches. One module, `src/inbox/inbox-attachments.ts`, holds that shape, the
reference-line format and the dedup rule.

### INV-AK1: an image sibling of a stem is exactly `<stem><ext>` or `<stem>-<digits><ext>`, with ext one of PROMPT_IMAGE_EXTENSIONS in any case

**Guarantee.** `isPromptImageSibling` is true for a name that is the stem followed by an image
extension, or by a hyphen, digits and an image extension; extension case does not matter. Any
other name, including a longer stem (`ab.png` for `a`), a word after the hyphen (`a-notes.png`)
and a non-image extension, is not a sibling, so no sweep or move touches it.

**Binds.** `src/inbox/inbox-attachments.ts` (`isPromptImageSibling`) and its callers
(`takenImageSiblings` there, `removeSameStemSiblings` in `src/inbox/inbox.ts`).

**Pinned by.** `test/inbox-attachments.test.ts` — "isPromptImageSibling matches exactly the shapes
savePromptImages writes" and "cancelling a prompt does not delete a hyphen-named sibling prompt's
queue file".

### INV-AK2: a reference is only a line that, trimmed, is exactly `[image attached: <path>]`; any other line is content

**Guarantee.** The private `referencedImagePath` accepts a line only in the writer's shape, and
`imageReferencePaths`, `stripImageReferenceLines`, `stripVanishedImageReferences` and
`movePromptImages` all use it. `movePromptImages` moves only a referenced same-stem sibling inside
`fromFile`'s directory; a writer-shaped line naming any other file passes through untouched and
the file stays where it is.

**Binds.** `src/inbox/inbox-attachments.ts` (`referencedImagePath` and the four functions above).

**Pinned by.** `test/inbox-attachments.test.ts` — "imageReferenceLines appends one absolute-path
line per image", "stripVanishedImageReferences drops only vanished references and records the
loss" and "movePromptImages carries saved attachments to the new stem and rewrites their lines".

### INV-AK3: saving or moving an image never overwrites one already on the target stem, and a vanished or unmovable attachment never stops the others moving

**Guarantee.** `uniqueStemName` picks `<stem><ext>` when free and otherwise the first free
`<stem>-<n><ext>` from 2, against the siblings `takenImageSiblings` found plus the names already
chosen. `savePromptImages` and `movePromptImages` both name files through it. In
`movePromptImages` a vanished attachment keeps its line and an attachment whose rename fails is
recorded as a problem; the remaining attachments still move. When a request's images are swept or
moved is INV-AJ3's policy; this entry holds the mechanics.

**Binds.** `src/inbox/inbox-attachments.ts` (`uniqueStemName`, `takenImageSiblings`,
`savePromptImages`, `movePromptImages`).

**Pinned by.** `test/inbox-attachments.test.ts` — "savePromptImages does not overwrite an image
already beside the queue file" and "movePromptImages never overwrites an image already under the
new stem"; `test/pending-prompt.test.ts` — "a requeue whose prompt lost one attachment still
carries the survivors".

### INV-AK4: one module states every image rule (count, extension, size, base64), so every surface rejects with the same wording

**Guarantee.** `promptImagesProblem` composes `promptImagesCountProblem`,
`promptImageExtensionProblem` and `promptImageSizeProblem` with the base64 check, and the limits
come from `PROMPT_IMAGES_MAX_COUNT` and `PROMPT_IMAGE_MAX_BYTES`. Surfaces outside `src/inbox`
import these instead of restating them: `src/ui/gui/gui-client-composer.ts`
and `src/gui/gui-prompt-commands.ts`.

**Binds.** `src/inbox/inbox-attachments.ts` (`promptImagesProblem`, `promptImagesCountProblem`,
`promptImageExtensionProblem`, `promptImageSizeProblem`, `PROMPT_IMAGE_MAX_BYTES`,
`PROMPT_IMAGES_MAX_COUNT`).

**Pinned by.** `test/inbox-attachments.test.ts` — "promptImagesProblem accepts valid images and
names every rule it enforces" and "promptImageExtensionProblem names the near miss on a mistyped
extension, the list alone otherwise".

## Run markers: a mark names exactly one run, and the exit sweep signals only that run's processes and never fails a run

Process groups cannot attribute a detached grandchild to its run (the `RUN_MARKER_VAR` doc comment
explains why), so an environment mark does. Two modules, `src/process/run-marker.ts` and
`src/process/run-marker-sweep.ts`, write the mark, read it and sweep by it: the first mints and
exports the env composition and the pure parsers, the second owns the ps/proc reads and the
SIGTERM/SIGKILL escalation.

### INV-AL1: a fresh mark is <harness pid>-<12 hex>, unique per run, and a nested run appends its mark to the inherited one

**Guarantee.** `makeRunMarker` returns the harness pid, a hyphen and 12 hex digits of fresh random
bytes, so two runs of one harness never share a mark. `runMarkerEnv` appends the new mark to an
inherited `TUMWATER_RUN` value, comma-separated, and sets it alone when none was inherited.
`backendBaseEnv` builds every backend's environment from it and prepends a given `binDir` to PATH.

**Binds.** `src/process/run-marker.ts` (`makeRunMarker`, `runMarkerEnv`, `backendBaseEnv`).

**Pinned by.** `test/run-marker.test.ts` — "runMarkerEnv appends to an inherited mark and makes fresh
markers unique" and "backendBaseEnv prepends a given binDir to PATH (the notes shim dir)".

### INV-AL2: a process carries a mark only when one comma-separated value equals it exactly, empty values are no mark, and the reader's own pid is never reported

**Guarantee.** Each reader splits a `TUMWATER_RUN` value on commas and matches a whole value, so a
prefix of a run id, or an id with extra characters around it, does not match. Empty values are
dropped and duplicates collapse. `runMarkersInPs` and `pidsMarkedInPs` skip the reader's own pid.
The ps reader counts any `TUMWATER_RUN=` token in the command column, argv included, as the
grep row in the "pidsMarkedInPs" test shows.

**Binds.** `src/process/run-marker.ts` (`runMarkersInEnviron`, `runMarkersInPs`, `pidsMarkedInPs`,
`procEnvironCarriesMarker` and the private `markerValueCarries`).

**Pinned by.** `test/run-marker.test.ts` — "pidsMarkedInPs picks the marked rows only, never the
scanner itself", "runMarkersInEnviron and runMarkersInPs extract a mark's comma-separated values,
skipping the reader's own pid", "procEnvironCarriesMarker reads NUL-separated environ entries" and
"the ps readers match a mark as a whole comma-separated run id, never as a prefix, and drop empty
values".

### INV-AL3: the exit sweep sends SIGTERM to exactly the marked same-user processes, escalates to SIGKILL after 10 s, and an unreadable table makes it report 0 instead of throwing

**Guarantee.** `sweepRunMarker` finds the same-user processes carrying the mark (a `/proc` walk on
Linux, one `ps -wwE -U <uid>` pass elsewhere), sends each SIGTERM and returns how many it signaled.
Unmarked neighbors are left alone. A survivor gets SIGKILL 10 s later on an unref'd timer. When the
table cannot be read, the sweep returns 0 and throws nothing.

**Binds.** `src/process/run-marker-sweep.ts` (`sweepRunMarker`, the private `findMarkedPids`,
`readProcEnvironEntries` and `psEnvironTable`).

**Pinned by.** `test/run-marker.test.ts` — "sweepRunMarker signals the marked orphan and spares the
unmarked neighbor", "sweepRunMarker on Linux walks /proc environ and signals only the marked pid",
"sweepRunMarker escalates to SIGKILL when a marked victim survives the SIGTERM leg" and
"sweepRunMarker reports 0 and throws nothing when the process table cannot be read".

### INV-AL4: a leftover warning is logged only when a run tumwater did not kill left marked processes running

**Guarantee.** `leftoversSweptMessage` returns a warning only when the sweep signaled at least one
process and tumwater did not kill the run. A killed run's own group SIGTERM would otherwise be
counted as a leak. `runAgent` passes it the sweep's count and its killed flag.

**Binds.** `src/process/run-marker.ts` (`leftoversSweptMessage`) and its caller in
`src/agent/agent-settle.ts`.

**Pinned by.** `test/run-marker.test.ts` — "leftoversSweptMessage words the sweep's count and stays
silent for a killed or clean run".

### INV-AL5: a suite the test runner starts keeps the run's mark, and its node processes exit once the runner is gone

**Guarantee.** `suiteEnv` passes an inherited `TUMWATER_RUN` through to node --test, so a suite
started inside a run carries that run's mark and the run's exit sweep reaches node --test and its
workers. It also makes the runner the owner of every node process in the suite through the
exit-with-owner preload, so when the runner dies, by SIGTERM or SIGKILL, node --test and its
workers exit within the preload's poll. main() blocks in spawnSync, where no signal handler can
forward a kill, so the preload is the only way the suite follows the runner out.

**Binds.** `test/test-runner.ts` (`suiteEnv`) and `test/helpers/exit-with-owner.ts`.

**Pinned by.** `test/test-runner.test.ts` — "suiteEnv drops every variable the harness resolves but
the run's mark, and makes the runner the suite's owner", "a runner killed with SIGTERM takes its
node --test run down with it" and "a run's exit sweep reaches the node --test run of a suite
started inside the run".

### INV-AL6: a non-e2e suite sizes its concurrency by the suites in flight and degrades to node's default on a failed census

**Guarantee.** main() asks a non-e2e suite for
`--test-concurrency=floor(2 × parallelism / inFlight)` workers (two slots per core, because a suite
file waits about as much as it computes), where `inFlight` is the project's runner processes currently in the host's process table (each
running suite, its own runner included, counted once: the shell and `check-permit.mjs` wrappers an
npm script puts around a runner name it too, and are not runners) and `parallelism` is
`os.availableParallelism()`, never below one worker. So N suites running at once each take a fair
slice of the worker slots instead of every suite grabbing node's default `parallelism - 1` workers
and overloading the host. The pure census and math (`suitesInFlight`, `sizeTestConcurrency`) run
against a fake process table in tests. When node predates `--test-concurrency` (v20.10,
`nodeSupportsTestConcurrency`) or the table cannot be read, the suite falls back to node's default
concurrency — a census failure degrades a suite, never breaks it. The pure e2e tier is unaffected:
it still runs one file at a time (`--test-concurrency=1`).

**Binds.** `test/test-runner.ts` (`suitesInFlight`, `sizeTestConcurrency`, `sharedSuiteConcurrency`, main's non-e2e concurrency).

**Pinned by.** `test/test-runner.test.ts` — "suitesInFlight counts only this project's runner
processes, self included", "suitesInFlight counts an npm-launched suite once, not once per wrapper
naming the runner", "sizeTestConcurrency shares the cores across the suites in flight, never below
1" and "sharedSuiteConcurrency sizes non-e2e concurrency from a fake table, degrading on census
failure".

## Process table: the parsers skip what does not fit, cwds fails loudly, and the marker and port reads never fail

`src/process/process-table.ts` only reads the host's process table: it never spawns or signals a
process beyond its ps, lsof and top calls. Every consumer reaches it through the `ProcessProbe`
interface, so tests run against a fake host.

### INV-AM1: the ps, lsof and top parsers keep only lines that fit and never fail a scan

**Guarantee.** `parsePsOutput`, `parseLsofCwds` and `parseTopPorts` skip a line that does not
match their shape instead of throwing. A zombie row with no argv parses with an empty `command`.
`parseLsofCwds` counts an `n` line only under a `p` line whose id is an integer, so a name line
before any process line or under a non-numeric one belongs to no pid. `parseTopPorts` matches the
process name exactly and keeps the largest count when several rows match.

**Binds.** `src/process/process-table.ts` (`parsePsOutput`, `parseLsofCwds`, `parseTopPorts`).

**Pinned by.** `test/process.test.ts` — "parsePsOutput reads BSD and procps rows, keeps argv
spaces, and skips junk", "parseLsofCwds maps each pid to its cwd and leaves out a process lsof
could not read", "parseTopPorts reads the named process's #PORTS from a top sample, the largest
of several" and "parseLsofCwds keeps a name line only under a numeric process line".

### INV-AM2: cwds answers lsof's partial output on a numeric exit, leaves out unreadable pids, and rejects only when no lookup could run

**Guarantee.** `systemProcessProbe.cwds` returns an empty map for an empty pid list without
running a lookup. On Linux it reads the `/proc/<pid>/cwd` link, strips a trailing ` (deleted)`,
and leaves out a pid whose read fails. Elsewhere `readLsofCwds` keeps lsof's output on a numeric
nonzero exit, because lsof exits 1 when any named pid is gone, and rejects when lsof could not
run at all (missing, timed out, or killed by a signal), since a silent empty map would read as
"no orphans". `list` likewise rejects when ps cannot run; doctor's side of that is pinned
by the `checkOrphans` test below.

**Binds.** `src/process/process-table.ts` (`readLsofCwds`, `systemProcessProbe.cwds`).

**Pinned by.** `test/process.test.ts` — "readLsofCwds answers lsof's parsed map on exit 0 and
keeps its partial output on a nonzero exit", "readLsofCwds rejects when the runner could not run
at all — no lsof, a timeout, or a signal", "systemProcessProbe.cwds rejects when no lookup could
run at all — no lsof on PATH", "systemProcessProbe.cwds on Linux reads /proc, strips ' (deleted)',
and skips vanished pids" and "systemProcessProbe.cwds answers an empty pid list without running
lsof" and "systemProcessProbe.list rejects when ps cannot run"; `test/doctor-orphans.test.ts` — "checkOrphans degrades instead of crashing doctor: no table
warns, unreadable cwds fall back to argv".

### INV-AM3: runMarkers and launchServicesPorts never reject: an unreadable source answers an empty map or null

**Guarantee.** `systemProcessProbe.runMarkers` answers an empty map when its source cannot be
read (for example ps failing), and on Linux it skips the scanner's own pid and vanished pids.
`readLaunchServicesPorts` and `systemProcessProbe.launchServicesPorts` answer null when the
sample fails, and off macOS they answer null without sampling. How a mark is matched lives in
`src/process/run-marker.ts` (INV-AL2).

**Binds.** `src/process/process-table.ts` (`systemProcessProbe.runMarkers`,
`readLaunchServicesPorts`, `systemProcessProbe.launchServicesPorts`).

**Pinned by.** `test/process.test.ts` — "systemProcessProbe.runMarkers on Linux reads /proc
environ, skipping the scanner and vanished pids", "systemProcessProbe.runMarkers degrades to an
empty map when the ps table cannot be read", "readLaunchServicesPorts answers null off macOS
without asking for a sample" and "readLaunchServicesPorts parses an injected top sample on macOS
and answers null when the sample fails".

## launchservicesd port watch: one warning per step past the threshold, a restart re-arms it, and a poll never waits or rejects

On 2026-09-25 a launchservicesd that ran out of Mach ports wedged the GUI session of the Mac running
the team (see the header of `src/process/launch-services.ts`). The running team's watch and
`tumwater doctor` share one set of thresholds and one warning text, both defined in that module.

### INV-AN1: a team warns at the threshold, again only a full step past its last warning, and a count back under the threshold re-arms it

**Guarantee.** The first sample at or past `LAUNCH_SERVICES_WARN_PORTS` warns; after that a sample
warns only when it is `LAUNCH_SERVICES_REWARN_PORTS` past the last warning. A count back under the
threshold means launchservicesd restarted: it ends the episode, so the next climb warns afresh,
through `LaunchServicesWatch.poll` as well as through the pure function. An unreadable sample
(`null`) changes nothing: it neither warns nor ends the episode.

**Binds.** `src/process/launch-services.ts` (`nextLaunchServicesWarning`, `LaunchServicesWatch.poll`,
`LAUNCH_SERVICES_WARN_PORTS`, `LAUNCH_SERVICES_REWARN_PORTS`).

**Pinned by.** `test/launch-services.test.ts` — "a team warns at the threshold, again every step
past its last warning, and re-arms once the daemon restarts", "the team's watch samples on its first
poll, then at most once per interval, warning through the event feed", "an unreadable sample
mid-episode neither warns nor ends the episode" and "the watch re-arms once the count drops under
the threshold, warning on the next climb past it".

### INV-AN2: a poll samples at most once per interval, never overlaps a sample in flight, and never rejects

**Guarantee.** A poll samples when `LAUNCH_SERVICES_SAMPLE_MS` has passed since the last sample and
none is in flight; the first poll samples at once. A failed sample (a rejecting probe, an unwritable
events log) still advances the schedule and clears the in-flight flag, and `poll` resolves either
way. Only a daemon team builds a watch (`src/cli/cli-start.ts`); a `--once` round runs without
it.

**Binds.** `src/process/launch-services.ts` (`LaunchServicesWatch.poll`, `LAUNCH_SERVICES_SAMPLE_MS`).

**Pinned by.** `test/launch-services.test.ts` — "the watch never overlaps samples and stays quiet on
an unreadable count" and "a poll that cannot warn — a rejecting probe, an unwritable events log —
still resolves"; `test/launch-services.e2e.test.ts` — "a daemon team samples launchservicesd on its
first poll and warns once through the event feed" and "a once round runs without the watch even when
one is passed".

### INV-AN3: doctor and the team print the same warning from the same threshold, and doctor is ok off macOS

**Guarantee.** `launchServicesWarning` words the count, the kill ceiling, the consequence and the
only remedy (restart the Mac), and both surfaces print it. Doctor's `checkLaunchServicesPorts` also
warns on an unreadable count, where the team stays quiet. The count is read by
`readLaunchServicesPorts` in `src/process/process-table.ts`.

**Binds.** `src/process/launch-services.ts` (`launchServicesWarning`);
`src/doctor/doctor-launch-services.ts` (`checkLaunchServicesPorts`).

**Pinned by.** `test/launch-services.test.ts` — "the warning names the count, the kill ceiling, the
consequence and the only remedy" and "doctor's port check: ok with the count, a warning past the
threshold or when unreadable, and nothing to do off macOS".

## Detached process groups: a timed-out tree is gone when the run settles, and the runner never throws

A timeout is group-wide because killing only the leader once leaked `node --test` workers for up to
twelve days (2026-09-21, quoted in `runScriptGroup`'s doc comment). The build check and the lockfile
install (`runScriptGroup`) and git-run's `execGitBounded` share one deadline home, `armGroupDeadline`.

### INV-AO1: the escalation is armed when the deadline fires, never at spawn, and a timed-out run settles once the group is gone or at deadline + grace

**Guarantee.** A healthy run that outlasts the SIGKILL grace is not mistaken for a timeout. When
the deadline fires the group gets SIGTERM, then SIGKILL after `KILL_GRACE_MS`; the run settles as
soon as the group is gone (polled every `GROUP_POLL_MS`), or at deadline + grace at the latest,
never on the leader's `close` alone while a member survives.

**Binds.** `src/process/process-group.ts` (`armGroupDeadline`, `KILL_GRACE_MS`, `GROUP_POLL_MS`,
`runScriptGroup`).

**Pinned by.** `test/build-check-process.test.ts` — "a healthy check that outlasts the SIGKILL grace
is not mistaken for a timeout", "a timed-out check whose tree ignores SIGTERM and holds its pipes
settles at deadline + grace with the group gone (regression)", "a timed-out check does not settle on
its leader's close while a grandchild survives", "a timed-out check whose tree dies on SIGTERM
settles right after the deadline, not after the grace" and "a timed-out build check takes its
process tree with it (regression)".

### INV-AO2: a group is alive while a signal-0 probe of it succeeds or fails with EPERM, and no pid is no group

**Guarantee.** `groupAlive` probes `-pid` with signal 0: success and EPERM (a member exists that we
may not signal) both count as alive; any other error, and an undefined pid, count as gone.

**Binds.** `src/process/process-group.ts` (`groupAlive`).

**Pinned by.** `test/process-group.test.ts` — "groupAlive: no pid is no group, EPERM is a live
member, any other error is gone".

### INV-AO3: the runner never throws: a spawn failure is spawnError, each stream keeps at most the chunks that arrive before it reaches maxBuffer, and the tree runs with the LaunchServices preload

**Guarantee.** A command missing from PATH resolves with `spawnError` set and no exit code, not
with the `close` event's code. Each of stdout and stderr stops accumulating once it reaches
`maxBuffer`; later chunks are dropped. The tree's env carries the LaunchServices preload on macOS.

**Binds.** `src/process/process-group.ts` (`runScriptGroup`).

**Pinned by.** `test/process-group.test.ts` — "runScriptGroup caps each stream at maxBuffer,
dropping later chunks", "runScriptGroup reports a command missing from PATH as spawnError, never a
code, and resolves" and "runScriptGroup starts its tree with the LaunchServices preload on macOS,
and the env unchanged elsewhere"; `test/build-check.test.ts` — "runBuildCheck skips (not fails
closed) when npm is missing from PATH".

## Queue-file names: a file-addressed request names a plain .md basename inside its role's inbox, or nothing is touched

The dashboard addresses a queued prompt by its file name so a stale snapshot cannot hit
the wrong entry. The name is joined onto the role's inbox directory, so one guard decides which
names are safe.

### INV-AH1: a name is accepted only as a non-empty .md basename with no separator, NUL or bare ..

**Guarantee.** A non-string or empty value is "file required" with no suffix. A `/`, `\`, NUL or
exactly `..` is the plain-basename refusal, and any other non-`.md` name is the extension refusal.
Both detailed refusals echo the name through `gotSuffix`.

**Binds.** `src/inbox/inbox-cancel.ts` (`queueFileNameProblem`).

**Pinned by.** `test/inbox.test.ts` — "queueFileNameProblem echoes the rejected name and names the
accepted shape" and "every file-addressed queue function refuses a name failing
queueFileNameProblem, touching nothing".

### INV-AH2: every file-addressed queue function throws the guard's reason before touching disk

**Guarantee.** `cancelQueuedFile`, `editQueuedFile`, `readQueuedPromptBody`, `topQueuedFile` and
`bottomQueuedFile` each run `assertQueueFileName` first and throw the reason
`queueFileNameProblem` gives, so a caller that skips the dashboard's check fails closed: the
inbox listing, the queued texts and the event log stay as they were.

**Binds.** `src/inbox/inbox-cancel.ts` (`assertQueueFileName`, `cancelQueuedFile`);
`src/inbox/inbox-edit.ts` (`editQueuedFile`, `readQueuedPromptBody`); `src/inbox/inbox-top.ts`
(`topQueuedFile`, `bottomQueuedFile`).

**Pinned by.** `test/inbox.test.ts` — "every file-addressed queue function refuses a name failing
queueFileNameProblem, touching nothing"; `test/inbox-edit.test.ts` — "editQueuedFile refuses a name
failing queueFileNameProblem, touching nothing".

### INV-AH3: the dashboard answers a bad name with the guard's reason as a 400, before any read

**Guarantee.** `requireQueueFileName` sends `queueFileNameProblem`'s reason as the shared 400 and
returns null, so the handler stops; on a pass it returns the validated name, never a cast of the
unvalidated input. It is called once in `src/gui/gui-admin-endpoints.ts` — the shared
`queuedPromptTarget` both queued-prompt GETs read through — and once in
`src/gui/gui-prompt-commands.ts`.

**Binds.** `src/gui/gui-args.ts` (`requireQueueFileName`).

**Pinned by.** `test/gui-server-api.test.ts` — "gui /api/prompt-cancel removes one queued prompt by
file, answers gone on a race".

## Git execution: every git call is bounded in time and output, decodes UTF-8 whole, and fails with a GitError that says why

Every harness git call goes through `execGitBounded` in its own detached process group, because a
timeout that signalled only git once leaked grandchildren for days (2026-09-21, in `execGitBounded`'s
doc comment). The `GitError` text is what a person reads as a role's lastError, so it has to say why.

### INV-AP1: a failed git call is a GitError naming the argv, the exit code or spawn errno, and the cause when there is one

**Guarantee.** An argv value containing whitespace is JSON-quoted in the message, so the failing
command reads unambiguously. A silent nonzero exit is reported by its code alone, with no dangling
colon. A spawn failure with empty stderr falls back to the spawn error's message. A noisy nonzero
exit keeps git's stderr as the cause.

**Binds.** `src/git/git-run.ts` (`GitError`, `runGit`).

**Pinned by.** `test/git.test.ts` — "runGit names the spawn failure when git cannot be started
(empty stderr)", "runGit reports a silent nonzero exit by its code alone, with no dangling colon",
"runGit quotes a whitespace-bearing argv value so the failing command reads unambiguously" and
"runGit keeps git's stderr on a noisy nonzero exit (format unchanged)".

### INV-AP2: a git call settles by timeoutMs + killGraceMs, takes its whole process group down, and fails rather than truncate past EXEC_MAX_BUFFER on either stream

**Guarantee.** A hung git is stopped at `timeoutMs` and the error names the deadline; a git that
ignores SIGTERM is SIGKILLed after the grace, together with its grandchild. A git whose stdout or
stderr passes `EXEC_MAX_BUFFER` is killed and fails with `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`, never
with truncated output. The deadline itself is `armGroupDeadline` (see INV-AO1).

**Binds.** `src/git/git-run.ts` (`execGitBounded`, `GIT_TIMEOUT_MS`, `runGit`).

**Pinned by.** `test/git.test.ts` — "runGit times out a hung git and names the deadline instead of
stalling forever", "runGit SIGKILLs a git that ignores SIGTERM, taking its grandchild with it",
"runGit SIGKILLs a git that floods stdout past the buffer cap and reports the overflow" and "runGit
SIGKILLs a git that floods stderr past the buffer cap and reports the overflow".

### INV-AP3: output is decoded as UTF-8 across chunk boundaries, and extraEnv overlays the inherited environment

**Guarantee.** A multibyte character split across two output chunks is reassembled, because both
streams are `setEncoding("utf8")`. `extraEnv` is merged over `process.env` by `childEnv`, so an
override adds a variable and the child keeps PATH and the rest.

**Binds.** `src/git/git-run.ts` (`execGitBounded`), `src/process/process.ts` (`childEnv`).

**Pinned by.** `test/git.test.ts` — "runGit reassembles a UTF-8 character split across two output
chunks" and "runGit's extraEnv adds to the inherited environment rather than replacing it".

### INV-AP4: `gitTryStarted` is null only when git ran, and throws when git could not start

**Guarantee.** `gitTryStarted` returns git's output, or null when git ran and exited nonzero (an
answer such as "no merge-base"), and rethrows a failure `gitCouldNotStart` classifies as a spawn
errno, which answers nothing about the repository.

**Binds.** `src/git/git-run.ts` (`gitTryStarted`, `gitCouldNotStart`).

**Pinned by.** `test/git.test.ts` — "gitTryStarted is null when git ran and failed, and throws when
git could not start".

## Operator requests: a marker reaches exactly the roles it names, and the poll always acknowledges it

The orchestrator's poll consumes the request markers that the CLI and GUI drop
(`src/operator/operator-requests.ts`). The poll body has no catch, so a consumer must not throw out
of it.

### INV-AQ1: a role-list marker targets the runners it names by id or base role, and a requested role with no runner is reached through its state file

**Guarantee.** A marker listing roles reaches each runner whose `role` or `baseRole` is listed, so
`wake --role feature` also wakes `feature-2`. A retired id reads as its current id (`dry` reaches
`dedupe`). A requested role with no live runner is reached through its existing state file. A
corrupt marker targets every runner. With no team running, the CLI's own direct write expands a
listed base id through the same family (`runnerIds`) and writes only ids that already have a state
file, so the offline command reaches the instances the live consumer would have; a listed instance
id stays one instance.

**Binds.** `src/operator/operator-requests.ts` (`roleRequestTargets`, `requestedRoles`,
`runnerlessTargets`); `src/operator/operator-intent.ts` (`offlineWriteTargets`).

**Pinned by.** `test/operator-requests.test.ts` — "consumeResetRequest resets only the named roles
and logs one role event", "consumeResetRequest treats a corrupt marker as all roles (superset is
safe)", "consumeResetRequest zeroes a named role that has no live runner through its state file",
"consumeWakeRequest clears the schedule of a named role that has no live runner" and
"consumeWakeRequest wakes every instance of a named base role and the current id of a legacy one".
`test/cli-operator-commands.test.ts` — "offline reset-counters --role <base> zeroes every instance
runner's counters too", "offline wake --role <base> clears every instance runner's backoff and
nextRunAt too", "offline reset-counters --role <instance> leaves its siblings alone" and "offline
wake --role <instance> leaves its siblings asleep".

### INV-AQ2: an unloggable event or a failed state save does not end the poll or skip later roles

**Guarantee.** A consumer never throws out of the poll. When its event cannot be logged, the reset,
wake or abort still takes effect and the marker is consumed. A state save that fails for one role
does not skip the roles after it.

**Binds.** `src/operator/operator-requests.ts` (`logRequestEvent`, `warnStatePersistFailed`,
`consumeAbortRequests`).

**Pinned by.** `test/operator-requests.test.ts` — "consumeWakeRequest wakes every named role when a
wake event cannot be logged", "consumeResetRequest resets and acknowledges when its event cannot be
logged", "consumeAbortRequests consumes every marker when one run abort cannot be logged",
"consumeAbortRequests keeps a marker whose abort side effect throws, without skipping later ones",
"consumeResetRequest survives an unwritable runnerless state file instead of ending the poll",
"consumeWakeRequest survives an unwritable runnerless state file" and "consumeWakeRequest keeps a
live runner whose wake save fails from skipping later ones".

### INV-AQ3: a scheduled wake applies only once its deadline passes

**Guarantee.** A scheduled wake with a future `notBeforeMs` stays in place. A missing, non-numeric,
non-finite, or past-Date-range `notBeforeMs`, or a corrupt file, reads as due. Listing pending wakes
deletes nothing, and cancelling removes only files that are still pending, optionally limited to
the listed roles.

**Binds.** `src/operator/operator-requests.ts` (`wakeDeadlineMs`, `wakeNotDue`,
`pendingScheduledWakes`, `cancelScheduledWakes`).

**Pinned by.** `test/operator-requests.test.ts` — "consumeWakeRequest leaves a scheduled wake in
place before its deadline", "consumeWakeRequest consumes a scheduled wake at its deadline",
"consumeWakeRequest reads a non-numeric notBeforeMs as immediate", "consumeWakeRequest reads a
non-finite notBeforeMs as immediate", "consumeWakeRequest reads a past-Date-range notBeforeMs as
immediate", "consumeWakeRequest applies an immediate wake.json but leaves
a future scheduled file", "consumeWakeRequest wakes everyone for a corrupt scheduled file and
ignores tmp leftovers", "pendingScheduledWakes lists future entries by deadline and deletes
nothing", "cancelScheduledWakes removes pending files and leaves a due one", "cancelScheduledWakes
with a role drops only that role" and "cancelScheduledWakes with a role list drops each listed
role".

### INV-AQ4: a marker whose presence is the request is removed even when nothing can act on it

**Guarantee.** A reclaim marker with no controller, and an abort marker for an idle role or one
with no runner, are removed.

**Binds.** `src/operator/operator-requests.ts` (`consumeMarkerRequest`, `consumeReclaimRequest`,
`consumeAbortRequests`).

**Pinned by.** `test/operator-requests.test.ts` — "consumeReclaimRequest with no controller
still removes the marker", "consumeAbortRequests silently clears a marker for an idle role" and
"consumeAbortRequests clears a marker for a role with no runner at all".

### INV-AQ5: the dashboard's all-roles default names the configured base ids, as the CLI's wake default does

**Guarantee.** `POST /api/wake` and `POST /api/reset-counters` with a `{}` body target exactly
`tumwater.json`'s `roles` keys — the base ids, a custom role included, never an instance id — which
is what bare `tumwater wake` targets (cli-operator-commands.ts's targetRoles); bare
`tumwater reset-counters` is wider and adds the runner ids the team would run (its
`resetTargetRoles`), so the endpoint's `{}` list is that list's base-id subset. A base id in the
marker still reaches every instance of it while the team is live. A broken tumwater.json answers
with the built-in catalog and never throws out of the endpoint.

**Binds.** `src/gui/gui-args.ts` (`configuredRoleIds`); callers `src/gui/gui-team-commands.ts`
(`handleWake`) and `src/gui/gui-operator-commands.ts` (`handleResetCounters`).

**Pinned by.** `test/gui-args.test.ts` — "configuredRoleIds is the configured role list, not the
instance ids validRoleIds adds"; `test/gui-operator.test.ts` — "POST /api/wake writes the same
state as `tumwater wake` and rejects bad bodies" and "POST /api/wake with inSeconds schedules the
wake like `tumwater wake --in`".

## Retire: a role's leftovers go only when nothing unmerged or in use goes with them

`tumwater retire --role <id>` (`src/operator/operator-retire.ts`) deletes a role's worktree, branch and merge
ref. Its rails are the only thing between an operator and lost work.

### INV-AR1: without --force, retire refuses and removes nothing while the role is in use or holds unmerged work

**Guarantee.** Without `--force`, retire refuses, leaving every artifact in place, when the role is
enabled (a work instance id included), when its branch or an unmerged merge-ref pin holds unmerged
commits, when the worktree is dirty or unusable, or when a run is in flight. The branch's commits are
counted from the branch ref, even when the worktree directory is gone, and a merge-ref pin counts as
one unmerged commit even while the branch sits at main. `--force` overrides those rails. A
`tumwater.json` that cannot be read refuses even with `--force`.

**Binds.** `src/operator/operator-retire.ts` (`collectRetire`, `objections`, `retireRole`).

**Pinned by.** `test/operator-retire.test.ts` — "retire refuses an enabled role, unmerged commits, a dirty
worktree, and a mid-run role; --force goes through", "retire refuses a dirty worktree and a mid-run
role before removing anything", "retire refuses an unusable worktree it cannot check for uncommitted
changes", "retire counts a dead worktree's unmerged branch commits even when the directory is gone",
"retire refuses an enabled work instance id, not just its bare base role (part 5b/7)" and "retire
refuses when tumwater.json cannot be read, even with --force"; `test/operator-retire-merge-ref.test.ts` —
"retire refuses a merge ref pinning an unmerged commit while the branch sits at main".

### INV-AR2: a pooled slot is unpinned and reset in place, and anything already gone is skipped

**Guarantee.** A pooled slot is unpinned and reset, never removed, even when its directory is gone. A
legacy worktree is removed, and a dead registration is cleared with it. An artifact already gone is
reported as skipped, so a second retire exits 0.

**Binds.** `src/operator/operator-retire.ts` (`retireRole`).

**Pinned by.** `test/operator-retire.test.ts` — "retire a pinned slot clears the pin and resets it in place
instead of removing it", "retire clears a pinned slot whose directory is already gone", "a second
retire is idempotent: skipped artifacts, exit 0" and "retire removes a dead worktree registration
(directory already gone, branch remains)".

### INV-AR3: the merge ref is found and deleted under its current and its legacy name

**Guarantee.** A merge ref is found under either spelling and `retireRole` deletes it, so a pin under
the legacy name is reported and removed. A pin already merged into main does not block.
`hasRetirableLeftovers` accepts only a well-formed, non-director id that still has a branch or a pin.

**Binds.** `src/operator/operator-retire.ts` (`mergeRefSha`, `hasRetirableLeftovers`, `retireRole`).

**Pinned by.** `test/operator-retire.test.ts` — "retire removes a disabled role's worktree, branch, and merge
ref", "hasRetirableLeftovers gates on a well-formed non-director id with a branch or merge ref" and
"hasRetirableLeftovers counts a legacy-named pin"; `test/operator-retire-merge-ref.test.ts` — "retire reports
and deletes a legacy-named merge ref that is the role's only pin".

### INV-AR4: --dry-run previews the removal and changes nothing

**Guarantee.** `retire --dry-run` lists what a real run would remove or skip, leaves the worktree,
branch and merge ref in place, and `previewRetire` leaves a paused marker in place.

**Binds.** `src/operator/operator-retire.ts` (`previewRetire`).

**Pinned by.** `test/operator-retire.test.ts` — "retire --dry-run previews the removal and changes nothing"
and "previewRetire lists a paused marker and leaves it in place".

## Prompt submission: a prompt is capped, gated and queued in one step, or nothing is queued

`src/inbox/inbox-submit.ts` is the one submit pipeline the GUI and CLI share: the length cap,
the image gate and the enqueue.

### INV-AS1: an over-cap prompt is refused before anything is queued or logged

**Guarantee.** A prompt over the cap is refused before anything is queued or logged. The cap
applies to the composed text (body plus image reference lines), and an over-cap composition leaves
no image files behind. The error names the target role's run.

**Binds.** `src/inbox/inbox-submit.ts` (`promptLengthProblem`, `submitRolePrompt`,
`submitPromptWithImages`).

**Pinned by.** `test/inbox-submit.test.ts` — "submitPrompt rejects an over-long prompt before
anything is queued or logged", "a role prompt's over-cap error names the target role's run, not the
director's", "the director prompt length cap applies to role prompts too" and "an image-carrying
prompt is capped on its composed text, not its body alone".

### INV-AS2: an image no configured model can read, or a malformed image, is refused at submit

**Guarantee.** An image no configured model can read is refused at submit. A reroute tier accepts
it, with a notice. A malformed image is refused
before the role's inbox directory is created.

**Binds.** `src/inbox/inbox-submit.ts` (`imagePromptGuidance`, `submitRolePrompt`).

**Pinned by.** `test/inbox-submit.test.ts` — "image prompts are refused when no configured model
reads images, accepted when a tier reroutes", "imagePromptGuidance returns a refusal or a reroute
notice, and nothing when the role reads images"; `test/inbox-submit-guards.test.ts` — "a malformed image
is refused before the role's inbox is touched".

### INV-AS3: the queue write is the durable effect, and notBeforeMs defers a prompt on both paths

**Guarantee.** An unwritable events feed does not fail a submit on either the text or the image
path. `notBeforeMs` defers the prompt on both paths: it is listed but not deliverable until the
time passes.

**Binds.** `src/inbox/inbox-submit.ts` (`submitRolePrompt`, `submitPromptWithImages`).

**Pinned by.** `test/inbox-event-best-effort.test.ts` — "submitPrompt queues the prompt and reports
success when the events feed is unwritable" and "submitRolePrompt's image path queues the prompt
when the events feed is unwritable"; `test/status-data-inbox.test.ts` — "snapshot's director inbox
deliverability advances with its pinned clock" (text path); `test/inbox-submit-guards.test.ts` — "an
image-carrying prompt submitted with notBeforeMs is queued deferred" (image path).

## Backlog release and reorder: a release lifts one hold from one entry, and a refused write leaves the file as it was

`src/backlog/backlog-release.ts` holds the writers behind `tumwater plan|bug --release <n>`,
`--top <n>` and `--bottom <n>`, and the non-exiting `try…` twins the dashboard calls.

### INV-AT1: a release lifts every Refused or Needs-review note, Refused first, from the addressed entry only

**Guarantee.** A release drops the addressed entry's Refused note lines or, when it has none, its
Needs-review note lines: every line of the chosen kind goes in a single release, so an entry
carrying both kinds needs two releases and loses the Refused notes first. Only the addressed
entry's lines are filtered. An entry with no released hold is refused and the file is left as it was.

**Binds.** `src/backlog/backlog-release.ts` (`liftRefusal`, `releaseEntry`, `tryReleaseEntry`),
`src/backlog/backlog-eligibility.ts` (`withoutRefusalNotes`, `withoutNeedsReviewNotes`).

**Pinned by.** `test/backlog-release-holds.test.ts` — "a release lifts the Refused note first and
leaves a Needs review note for a second release", "a release touches only the addressed entry
and keeps its Needs review note", "a release lifts a Needs review note" and "a release lifts a
Needs review note that carries an old held tag"; `test/backlog-write-cancel.test.ts` — "releaseEntry
lifts a Needs review note"; `test/backlog-eligibility.test.ts` — "withoutRefusalNotes drops
Refused note lines and the blank line after one between blanks" and "withoutNeedsReviewNotes
drops every Needs-review note line and keeps the rest".

### INV-AT2: the try… twins write the CLI writers' bytes and refuse as data without writing

**Guarantee.** `tryReleaseEntry`, `tryMoveEntryToTop` and `tryMoveEntryToBottom` leave the same file
bytes as `releaseEntry`, `moveEntryToTop` and `moveEntryToBottom`. They answer `gone` (no such
position), `moved` (the title at that position differs from the expected one), `not_refused`,
`already_first` and `already_last` as data, and write nothing. In the code, each decision is made inside `withPrimaryWorktreeLock`; no test checks the
lock itself.

**Binds.** `src/backlog/backlog-release.ts` (`tryReleaseEntry`, `tryMoveEntryToTop`, `tryMoveEntryToBottom`); `src/backlog/backlog-write.ts` (`locateDashboardEntry` reads the file, locates the `n`th entry and answers the `gone`/`moved` refusal, which the twins return as data).

**Pinned by.** `test/backlog-write-cancel.test.ts` — "tryReleaseEntry leaves the bytes
releaseEntry leaves and refuses without writing"; `test/backlog-write-top.test.ts` —
"tryMoveEntryToTop leaves the bytes moveEntryToTop leaves and refuses without writing"; `test/backlog-write-top.test.ts` — "tryMoveEntryToBottom leaves the bytes moveEntryToBottom leaves and refuses without writing".

### INV-AT3: a move to the top moves the entry whole, and a refused move changes no byte

**Guarantee.** A move to the top moves the entry's lines whole (a fenced `###` line and a Refused
note included), leaves `## Done` untouched and keeps the file's trailing newline. Position 1 and
an out-of-range position fail and leave the file byte-identical.

**Binds.** `src/backlog/backlog-release.ts` (`moveEntryToTop`, `spliceEntryToTop`).

**Pinned by.** `test/backlog-write-top.test.ts` — "moveEntryToTop moves the last entry first and
leaves ## Done untouched", "moveEntryToTop moves a middle entry above the first", "moving the
file's last entry keeps the file's trailing newline and doubles no blank", "a body holding a
fenced ### line and a Refused note move whole" and "position 1 and an out-of-range position fail
and leave the file byte-identical".

## Role change view: every known role answers, degraded rather than failing, with a bounded patch

`src/change/change-data.ts` collects what `tumwater diff`, `tumwater diff --role <id>` and the
dashboard's diff endpoint show: `collectRoleChange` for one role, `collectTeamChanges` for all. `tumwater diff --overlaps`, the dashboard's `GET /api/diff?overlaps=1` and the dashboard's Pending pane list files held by two or more roles (`collectChangeOverlaps`); `diff --overlaps --role <ids>` and `GET /api/diff?overlaps=1&role=<ids>` filter the computed overlaps to entries naming a listed role (a base role id taking its instances too) (`scopeChangeOverlaps`). `diff --role <id> --path <path>` scopes `collectRoleChange` to one file or directory through a literal pathspec, and so does the dashboard's `GET /api/diff?role=<id>&path=<path>`, both normalising the path through `normalizeDiffPath`. `GET /api/diff?role=<id>&stat=1` serves `collectRoleChange(…, { stat: true })`. The dashboard's Pending drill-down reads `collectRoleChange` with `{ path }` and renders through `renderRoleChanges`.

### INV-AU1: a role query never fails on a degraded team

**Guarantee.** A missing baseline is `no-base`, a missing or half-deleted worktree is `absent`,
and a malformed slots.json falls back to the legacy worktree. Every degraded field is zero or
empty.

**Binds.** `src/change/change-data.ts` (`collectRoleChange`), `src/git/slots-state.ts`
(`roleWorktreeDir`), `src/git/worktree.ts` (`isUsableWorktree`).

**Pinned by.** `test/change-data.test.ts` — "a configured base branch that does not exist degrades
to no-base" and "a malformed slots.json degrades to no pooled slot instead of crashing the
reader"; `test/change-render.test.ts` — "a half-deleted worktree — the directory survives, its git
link does not — degrades to absent"; `test/cli-diff.test.ts` — "a role with no worktree yet
degrades to a line, exit 0".

### INV-AU2: the baseline is the configured baseBranch, then the primary checkout's branch

**Guarantee.** A configured `baseBranch` is the diff's baseline; without one the primary checkout's
branch is. The role's checkout is a slot leased for its run when one exists, else the legacy
worktree.

**Binds.** `src/change/change-data.ts` (`collectRoleChange`), `src/git/slots-state.ts`
(`roleWorktreeDir`).

**Pinned by.** `test/cli-diff.test.ts` — "a configured baseBranch is the diff's baseline, not the
checked-out branch"; `test/change-data.test.ts` — "a slot leased for a role's run serves its
change to the diff reader".

### INV-AU3: the uncommitted half is `git diff HEAD`, bounded by DIFF_MAX_BYTES

**Guarantee.** Staged and unstaged tracked edits both appear in the patch below the cap. Untracked
paths appear in `dirtyFiles` only. Over `DIFF_MAX_BYTES` — counted in UTF-8 bytes, never string
code units — the patch becomes a truncation note (reporting the byte count) plus the `--stat`
summary.

**Binds.** `src/change/change-data.ts` (`cappedWorkingDiff`).

**Pinned by.** `test/change-data-scope.test.ts` — "a staged and an unstaged edit below the cap
both appear in the uncommitted patch"; `test/change-render.test.ts` — "untracked files show in the
dirty list with no patch text", "an uncommitted diff over the cap truncates to a note plus the
--stat summary" and "the uncommitted-diff cap counts UTF-8 bytes, not string units".

### INV-AU4: the team view has one entry per known role and no patch fields

**Guarantee.** `collectTeamChanges` lists the catalog, then custom roles, then parallel instance
ids, selfcheck (disabled by default) included, each with its counts and commit subjects. Neither
patch field rides the team view.

**Binds.** `src/change/change-data.ts` (`collectTeamChanges`), `src/config/config.ts`
(`knownRoleIdsCached`).

**Pinned by.** `test/change-data-scope.test.ts` — "the team view lists custom roles and parallel
instances after the catalog, each with its own change"; `test/change-data.test.ts` — "the team
view keeps the counts and drops the patch fields"; `test/cli-diff.test.ts` — "team diff --json
prints the roster: one entry per known role, no patch fields".

### INV-AU5: an overlap names a path only when two or more roles hold it, each role once

**Guarantee.** `fileOverlaps` keeps a path only when two or more distinct roles hold it; a role's
duplicate path counts once and roles keep holdings order.

**Binds.** `src/change/change-data.ts` (`fileOverlaps`, `collectChangeOverlaps`, `scopeChangeOverlaps`).

**Pinned by.** `test/change-render.test.ts` — "fileOverlaps keeps only paths two or more roles hold,
each role once"; `test/cli-diff.test.ts` — "diff --overlaps names each file two roles' pending
changes touch"; `test/change-render.test.ts` — "scopeChangeOverlaps keeps entries naming a listed
role, each with every holder"; `test/change-render.test.ts` — "scopeChangeOverlaps takes a base role
id's instances, keeping every holder"; `test/cli-diff.test.ts` — "diff --overlaps --role keeps the
listed roles' shared files".

## Pause markers: a pause stands until resumed or expired, a wrong-shaped marker never throws, and the role set reads in canonical ids

### INV-AV1: the team marker's presence is the pause, and a missing or expired one never throws

**Guarantee.** A missing or expired team marker reads as unpaused and never throws; a
corrupt `until` — non-finite, negative, or past Date's range — reads as an indefinite pause,
never a countdown.

**Binds.** `src/team/team-state.ts` (`standingMarker`, `isTeamPaused`, `pausedUntil`).

**Pinned by.** `test/team-state.test.ts` — "isTeamPaused reads false with no .tumwater dir and no
marker", "an expired team deadline reads as unpaused everywhere and a re-pause starts fresh", "a
non-finite team deadline reads as an indefinite pause, never a bogus countdown", "a
past-Date-range or negative team deadline reads as an indefinite pause".

### INV-AV2: pauseTeam reports whether it changed state and keeps one folded reason

**Guarantee.** A plain pause on a standing one is a no-op that keeps the reason; a `--for`
overwrites the deadline. The reason is folded to one line, capped at `PAUSE_REASON_MAX`, and
cleared by a reasonless write.

**Binds.** `src/team/team-state.ts` (`pauseTeam`, `pausedReason`).

**Pinned by.** `test/team-state.test.ts` — "pauseTeam writes the marker once and is idempotent",
"a fresh --for over a standing team pause overwrites the deadline; a plain pause no-ops",
"pauseTeam carries the operator reason: trimmed, capped, last-write-wins, cleared by a reasonless
write", "a standing marker's reason is folded, capped, and type-guarded on read, whoever wrote
it".

### INV-AV3: the per-role set is idempotent and its writers serialize

**Guarantee.** `pauseRole` and `resumeRole` are idempotent, the last removal deletes the file, a
sibling write keeps the shared deadline, and concurrent writers serialize through the state lock,
which a crashed writer's stale lock does not hold forever.

**Binds.** `src/team/team-state.ts` (`pauseRole`, `resumeRole`, `standingRolesUntil`,
`withPausedRolesLock`).

**Pinned by.** `test/team-state.test.ts` — "pauseRole and resumeRole maintain the marker set
idempotently", "a sibling pause or resume keeps the paused-roles marker's standing shared
deadline", "simultaneous cross-process pauseRole calls all survive in the marker", "a crashed
pause writer's lock is stolen, not waited on forever".

### INV-AV4: the role set reads in canonical ids, and its deadline shows only while it is non-empty

**Guarantee.** `readPausedRoles` maps each stored id through `canonicalRoleId`, so a marker
written before a rename still pauses and resumes the renamed role. An expired deadline releases
the whole set, and the deadline is reported only while the set is non-empty.

**Binds.** `src/team/team-state.ts` (`readPausedRoles`, `standingRolePause`,
`pausedRolesUntil`).

**Pinned by.** `test/team-state-pause-read.test.ts` — "a paused-roles marker naming a legacy id
pauses and resumes the canonical role", "an empty paused-roles set carries no deadline, and a
non-empty one carries its future deadline"; `test/team-state.test.ts` — "pauseRole with a
deadline writes { roles, at, until } and expiry releases the set", "a non-finite per-role
deadline is dropped on a rewrite instead of becoming an expired marker".

## Worktree reclaim: a clean stays inside idle linked worktrees, removes only ignored files, and runs once per drop

`src/team/team-reclaim.ts` deletes the gitignored files of idle harness worktrees (`git clean -fdX`)
under disk pressure, when a worktree goes idle, and on `tumwater reclaim`.

### INV-AW1: a clean refuses what it must not touch and removes only ignored files

**Guarantee.** A clean throws, deleting nothing, outside `worktreesDir` or on a directory that is
not a linked worktree. It returns false without cleaning a worktree in use by a run, and the
refusal leaves no claim behind. It removes only ignored files, keeping tracked edits, untracked
files and nested repositories, and counts as a reclaim only when git removed something.

**Binds.** `src/team/team-reclaim.ts` (`reclaimWorktree`, `isLinkedWorktree`, `cleanIgnored`).

**Pinned by.** `test/team-reclaim.test.ts` — "reclaimWorktree removes only gitignored files, keeping
edits and nested repos", "reclaimWorktree throws and deletes nothing outside worktreesDir",
"reclaimWorktree throws for a plain repo inside worktreesDir (not a linked worktree)" and
"reclaimWorktree reports false when a worktree has nothing ignored to clean";
`test/team-reclaim-guards.test.ts` — "reclaimWorktree refuses a worktree in use, deleting nothing, and
cleans it once the use ends".

### INV-AW2: candidates come least recently used first, and the unsafe ones are left out

**Guarantee.** Candidates are ordered least recently used first, with resume-pending roles last.
Reserved mirrors and in-use worktrees are left out. A never-seen worktree is seeded as used now and
skipped for this pass, and the dry-run listing never seeds.

**Binds.** `src/team/team-reclaim.ts` (`reclaimCandidates`, `inspectReclaimCandidates`).

**Pinned by.** `test/team-reclaim.test.ts` — "reclaimCandidates seeds unknown worktrees as used and
excludes them from the pass", "a non-finite registry timestamp reads as never seen, not as used
forever", "reclaimCandidates orders least-recently-used first, resume-pending last, and skips
reserved and in-use", "inspectReclaimCandidates lists idle age and ignored-path count without
cleaning" and "inspectReclaimCandidates never seeds the use registry".

### INV-AW3: a pass stops at the floor and logs one event with freed space clamped at zero

**Guarantee.** A pressure pass stops once free space reaches the floor. An idle pass cleans only
expired candidates. A guard failure skips that one candidate. A pass logs one `disk_reclaim`, and
only when it cleaned something, with freed space as after minus before, clamped at zero. An
unwritable event feed does not lose the result.

**Binds.** `src/team/team-reclaim.ts` (`reclaimPass`, `isIdleExpired`).

**Pinned by.** `test/team-reclaim.test.ts` — "reclaimPass cleans least-recently-used first and stops
once the sampler reaches diskReclaimGB", "reclaimPass returns null and logs nothing when there is
nothing to clean", "reclaimPass still returns its result when the events feed is unwritable",
"reclaimPass idle mode cleans only worktrees unused past the threshold", "reclaimPass idle mode
with idleHours 0 cleans nothing" and "reclaimPass continues past a guard-failing candidate and one
with nothing to clean"; `test/team-reclaim-guards.test.ts` — "reclaimPass reports freed space as after
minus before, clamped at zero when another writer consumed it".

### INV-AW4: the controller starts one pressure pass per drop and arms idle passes at most hourly

**Guarantee.** The controller starts one pressure pass per drop and then lets the disk hold
engage, arms idle passes at most hourly, and runs a manual request over every candidate.

**Binds.** `src/team/team-reclaim.ts` (`ReclaimController`).

**Pinned by.** `test/team-reclaim.test.ts` — "ReclaimController runs one pass per drop, then lets the
disk hold engage", "ReclaimController.pollIdle cleans once, throttles the next arm, and honors
reclaimedAt" and "ReclaimController.requestManual runs a manual pass over every candidate".

## False-fix claim: an md-only fix claim names only code the tree holds, wherever the Fixed entry lives

`src/verdict/fix-claim.ts` is the check on a diff that touches only Markdown and moves a bug to
Fixed. A real claim usually arrives as a BUGS-FIXED.md edit, because the archive move happens right
before the commit. Since part 3m/3 the pre-merge gate no longer runs this check — a false fix claim is
repairable by a later commit — so the main watch runs `falseFixReason` in its watch scope and reports
it on main's tip instead.

### INV-AX1: a Fixed entry the diff writes or rewrites names only code the tree holds

**Guarantee.** A new Fixed entry, or an already-Fixed entry whose body the diff rewrites (including
text after a quoted fence), is reported by the main watch (a false fix claim is repairable by a later
commit, so since part 3m/3 the pre-merge gate lets it land unrejected) when a name in any of its Fix
paragraphs is on neither the code haystack nor the tree. A paragraph counts as a Fix paragraph when
it carries a fix label in any shape the team writes one (`**Fix:**`, `**Fix.**`, `**Fixed.**`,
`**Fix (bugfix 2026-11-21).**`, …), excluding `**Fix sketch:**`/`**Fix direction:**`, which plan a
fix rather than claim one landed; an entry with no such label is scanned whole, which is how the
label-free one-line records keep their names checked. An untouched entry is not checked. This
holds for an edit to BUGS.md and for an edit to BUGS-FIXED.md, measured against the diff's
merge-base.

**Binds.** `src/verdict/fix-claim.ts` (`falseFixReason`, `fixSymbols`, `unbackedSymbols`).

**Pinned by.** `test/fix-claim.test.ts` — "falseFixReason flags a new Fixed entry whose Fix names
nothing on the tree", "falseFixReason flags a later Fix paragraph in a Fixed body, not only the
first", "falseFixReason checks an already-Fixed entry whose narrative the diff rewrites",
"falseFixReason leaves an already-Fixed entry with an untouched body alone", "falseFixReason
measures an Open→Fixed restoration against the merge-base, not main's tip" and "falseFixReason
checks a Fixed entry whose narrative after its quoted fence the diff rewrites";
"falseFixReason does not flag a moved entry whose Symptom quotes a non-commit hex value" and
"fixSymbols recognizes every Fix-label shape the team writes, not only **Fix:**" (the 2026-11-21
false positive: a lock-file md5 quoted in a Symptom read as a missing commit because the entry's
variant Fix label went unrecognised and its whole body was scanned);
`test/fix-claim-archive.test.ts` — "falseFixReason checks a fix claim that reaches the gate as a
BUGS-FIXED.md edit, and leaves an untouched archive entry alone".

### INV-AX2: a one-line record carries forward only names the base already holds

**Guarantee.** A one-line record may carry forward any name the base's Fixed section holds. A name
it introduces must exist on the tree, and a compression that makes a different entry last passes.

**Binds.** `src/verdict/fix-claim.ts` (`fixedSection`, `isOneLineRecord`).

**Pinned by.** `test/fix-claim.test.ts` — "fixedSection ends an entry's own body at its first
one-line record", "isOneLineRecord matches the compressed record forms and never a body bullet",
"falseFixReason passes a compression that makes a different full entry last", "falseFixReason lets
an edited record carry a name the base's Fixed section already holds" and "falseFixReason flags a
new one-line record that introduces a name the tree lacks".

### INV-AX3: the code haystack covers source in any language and fails open

**Guarantee.** The code haystack covers the whole tree in any language and any layout — a project
whose code lives in tools/ and tests/ rather than src/ backs its symbols like a src/ one — skips
node_modules, dist, .git and .tumwater trees plus unambiguous build output (target, __pycache__,
.next, .nuxt) at any depth, skips any file above 1 MiB except a root package.json or
tsconfig.json (always read), so a large build artifact is never decoded, excludes Markdown, and
tolerates unreadable files. A deleted BUGS.md passes this check and leaves the report to the
structure check.

**Binds.** `src/verdict/fix-claim.ts` (`sourceHaystack`).

**Pinned by.** `test/fix-claim.test.ts` — "sourceHaystack covers code but excludes markdown (the bug
entry names its own symbols)", "sourceHaystack walks nested subdirectories — a symbol defined under
src/ui backs a claim", "sourceHaystack skips node_modules and dist trees at any depth but keeps
other subdirs", "sourceHaystack tolerates unreadable files and stays usable", "sourceHaystack reads
non-JS source, so a Rust symbol backs a claim", "sourceHaystack still excludes markdown living under
the walked source dirs", "sourceHaystack is layout-neutral: a tree whose code lives in tools/ and
tests/ backs its symbols", "sourceHaystack skips .git and .tumwater trees at any depth",
"sourceHaystack skips build-output dirs and oversized files at any depth",
"falseFixReason passes an md-only Fixed edit in a non-JS (Rust) project"
and "falseFixReason tolerates a deleted BUGS.md instead of throwing out of the gate".

### INV-AX4: the doctor reads Fixed entries BUGS.md first, then BUGS-FIXED.md

**Guarantee.** `fixedEntriesAt` lists BUGS.md's Fixed entries (from the `bugsMd` text when given),
then BUGS-FIXED.md's, and reads a missing file as empty.

**Binds.** `src/verdict/fix-claim.ts` (`fixedEntriesAt`).

**Pinned by.** `test/fix-claim-archive.test.ts` — "fixedEntriesAt lists BUGS.md's Fixed entries
before BUGS-FIXED.md's, reads the bugsMd text when given, and reads a missing file as empty".

### INV-AX5: a role that resolves no model reads `<backend> default` on the role Model line and drawer Model row

**Guarantee.** When a seam resolves neither half of its model — an opencode role with no `model`
(BACKEND_DEFAULT_MODELS.opencode is `{}`, so routeModel fills no default) or a pi role whose
settings hold no readable default — both the dashboard role drawer's Model row and the CLI's
`tumwater role <id>` Model line (modelLine's `<backend> default` branch) name the backend default,
so the two surfaces agree on what an unresolved role runs on.

**Binds.** `src/ui/gui/gui-client-drawer-config.ts` (`drawerConfigHtml`'s `modelLine` fallback),
`src/roles/role-render.ts` (`modelLine`/`backendDefault`).

**Pinned by.** `test/gui-client-drawer.test.ts` — "the Configuration Model row names the backend
default when no model resolves" (an opencode and a pi role each render `<backend> default`).

### INV-AX6: the drawer Model row and the role Model line carry the same resolved `(thinking: …)` suffix

**Guarantee.** When the resolved pair is shown and the payload carries a `thinking` level,
both the dashboard role drawer's Model row and the CLI's `tumwater role <id>` Model line
(role-render's `modelLine` thinking branch) append the same ` (thinking: <level>)` suffix, read
from the same `RoleViewPayload.thinking` field — so the two surfaces agree on what a role runs
at. A `piDefault` selector already embeds its winning level, so neither surface appends a
second suffix for it.

**Binds.** `src/ui/gui/gui-client-drawer-config.ts` (`drawerConfigHtml`'s `thinking` suffix),
`src/roles/role-render.ts` (`modelLine`).

**Pinned by.** `test/gui-client-drawer.test.ts` — "the Configuration Model row names the resolved
thinking level" (a resolved pair with `thinking` renders the suffixed row, a `piDefault`-plus-
thinking payload asserts the suffix is not doubled, and a payload without `thinking` renders the
row unchanged).

### INV-AX7: the drawer's fallback rows and the role fallback lines name a non-pi fallback's backend namespace the same way

**Guarantee.** When a fallback pair's backend is non-pi, the dashboard role drawer's Budget
fallback row and the CLI's `tumwater role <id>` Over-cap model line (role-render's
`fallbackPairLabel`) render the pair the same way, naming a non-pi backend as its selector
namespace. A budget pair's provider already holds the backend, so its row stays byte-identical;
a pi pair (whose provider names the selector) renders without a namespace.

**Binds.** `src/ui/gui/gui-client-drawer-config.ts` (`drawerConfigHtml`'s `fallbackLabel`),
`src/roles/role-render.ts` (`fallbackPairLabel`).

**Pinned by.** `test/gui-client-drawer.test.ts` — "the Configuration fallback row names a non-pi
fallback's backend namespace" (a non-pi `fallback` with `backend` renders its namespace once in
the Budget fallback row).

## Backlog conflicts: a backlog rebase conflict settles without a model only when no authored bytes need judgment

`src/merge/merge-backlog-conflicts.ts` settles backlog rebase conflicts without a model run in two
passes: `resolveInsertOnlyText` hunk by hunk, then `mergeBacklogEntries` entry by entry.

### INV-AY1: a hunk settles only in its insert-only shapes

**Guarantee.** A hunk settles only in its three insert-only shapes. Any other hunk, a malformed
conflict, or a non-diff3 conflict leaves the file to the resolver. An entry above a deleted entry
settles only when the base lines are whole `### ` entries with no `## ` heading outside a fence,
so a moved section heading is left to the entry-by-entry merge.

**Binds.** `src/merge/merge-backlog-conflicts.ts` (`resolveInsertOnlyText`).

**Pinned by.** `test/merge-backlog-conflicts.test.ts` — "resolveInsertOnlyText refuses a hunk with a
non-empty base section", "resolveInsertOnlyText refuses a hunk with an empty side",
"resolveInsertOnlyText leaves near misses of an entry above a deleted entry to the resolver",
"resolveInsertOnlyText refuses main's entries above a moved ## heading, in either direction" and
"resolveInsertOnlyText refuses a malformed (non-diff3) conflict".

### INV-AY2: the entry merge keeps each side's changes and returns null when judgment is needed

**Guarantee.** The entry-by-entry merge keeps each side's finished and added entries and places an
added entry after its nearest surviving predecessor. It returns null for an entry both sides
edited, an edit against a delete, a duplicate heading, a renamed section, an unclosed fence, and
a preamble or section header both sides changed.

**Binds.** `src/merge/merge-backlog-conflicts.ts` (`mergeBacklogEntries`).

**Pinned by.** `test/merge-backlog-conflicts.test.ts` — "mergeBacklogEntries merges entries each side
finished or added", "mergeBacklogEntries bails out when judgment is needed" and
"mergeBacklogEntries keeps a heading inside a fence as body text";
`test/merge-backlog-conflicts-entries.test.ts` — "mergeBacklogEntries places the change's new entry
after its nearest surviving predecessor, keeps one copy of an entry both sides added, and settles
a preamble or header only one side changed".

### INV-AY3: only settled repo-root backlog files are written; the rest stay conflicted

**Guarantee.** A settled file is written atomically and staged. An unreadable file, a non-backlog
file, or an archive file the hunk settler cannot settle is returned as still conflicted with its
markers kept.

**Binds.** `src/merge/merge-backlog-conflicts.ts` (`resolveBacklogInsertConflicts`,
`mergeStagedEntries`).

**Pinned by.** `test/merge-backlog-conflicts.test.ts` — "resolveBacklogInsertConflicts rewrites and
stages an insert-only PLANS.md", "resolveBacklogInsertConflicts leaves a non-insert-only backlog
file untouched", "resolveBacklogInsertConflicts ignores non-backlog and non-root files",
"resolveBacklogInsertConflicts treats an unreadable path as still conflicted" and
"resolveBacklogInsertConflicts leaves the conflicted file intact when a write dies mid-way";
`test/merge-backlog-conflicts-entries.test.ts` — "resolveBacklogInsertConflicts leaves an archive
conflict the hunk settler cannot settle to the resolver".

## Red-main healer: a red main pages once per SHA and queues ci once per failing set

### INV-AZ1: `main_red_hold` logs at most once per red SHA per process

**Guarantee.** Whichever of `mainRedHealNote` or `mainTipVerdict` sees a red SHA
first logs the `main_red_hold` event; the others stay silent for that SHA.

**Binds.** `src/baseline/main-red.ts` (`warnMainRedOnce`).

**Pinned by.** `test/main-red.test.ts` — "mainRedHealNote hands the healer the failing script, headline, and output tail, warning once" and "mainTipVerdict reports red with the team-wide warning, once per
SHA".

### INV-AZ2: a heal prompt is queued once per failing set, and again after green

**Guarantee.** ci is queued one heal prompt per failing set, keyed order-blind (by the SHA when
the red names no complete set). A green main clears the key, so a set that returns is healed again:
the main watch's settled green calls `clearHealKeyOnGreen`, and the ci hand-off's own green
observation clears it too. A red that ci found itself queues nothing.

**Binds.** `src/baseline/main-red.ts` (`warnMainRedOnce`, `mainRedHealNote`, `clearHealKeyOnGreen`);
`src/baseline/main-watch-full.ts` (`fullPass`).

**Pinned by.** `test/main-red.test.ts` — "ci's own red-main note queues nothing and still returns
the note and warning"; `test/main-red-heal.test.ts` — "a failing set queues one heal prompt in any order, and queues
another after main turns green".

### INV-AZ3: the heal prompt is one self-limiting line, with clauses only when it has them

**Guarantee.** A culprit prompt names the culprit's short SHA and adds the failing-tests and
output-tail clauses only when it has them.

**Binds.** `src/baseline/main-red.ts` (`mainRedHealPrompt`, `queueCulpritHeal`).

**Pinned by.** `test/main-red.test.ts` — "mainRedHealPrompt returns one self-limiting line naming
the short SHA"; `test/main-red-heal.test.ts` — "mainRedHealPrompt with a
culprit names it and adds the failing and tail clauses only when it has them".

### INV-AZ4: an ongoing red keeps the commit that opened it as its named culprit

**Guarantee.** The main watch names the commit that OPENED the red as its culprit — never a
broken batch's newest red tip, whose own diff may not be the first to turn the suite red. When the
failing tests can be re-run alone, the opener is found by bisecting the first-parent commits above
the newest full green (INV-AZ7): the oldest commit at which re-running only those tests still
fails. Otherwise it is the oldest first-parent commit since the previous settled green head whose
tree the declared check reads red — the first commit to turn the suite red — found by walking each
first-parent commit from the previous green to the newly-checked red tip and running the declared
check on each tree (BUGS.md 2026-11-04: a multi-commit batch whose breaker was not the tip named
the newest red tip instead). A red naming only quarantined tests settles as non-red (INV-BI1), so
the walk treats it as a green boundary rather than a breaker; a checkout that fails mid-walk stops
conservatively at the newest red already held. The leftmost red found, not the tip, is the breaker,
covering both a non-exempt code tip and the earlier doc-exempt walk: a doc-exempt tip whose tree is
still red yields the code commit below it, and a code tip above an intermediate breaker yields that
intermediate breaker. That same opener is named in the `main_culprit` event AND stamped as the sha
of the spell's first-red `main_check`, so G1's "red since <sha>", the dashboard red detail and
ci's heal prompt all name the breaker. While a red spell is open, a tip that re-settles red
re-checks the suite without re-naming the culprit and its `main_check` keeps its own tip sha (no
re-attribution); a green closes the spell, so the next red names its own opener. While a red
spell is open, a new head re-runs ONLY the spell's still-open failing tests — never the full
check — and a test that passes leaves the open set (and main's known failures), narrowing the
spell to the tests that failed again. When none of the open tests fail, the red clears: the
watch logs one `main_check` with `status: "passed"` and `cleared: true` (no full verdict written,
`durationMs` 0, so the cleared head is not yet deployable) and starts one confirming full run at
once on that head; its verdict decides the head. If the open tests cannot be re-run alone (no
re-run command, a cut-off failing list, or a re-run that reaches no verdict), the head falls back
to a full check instead, preserving the pre-narrowing behavior. The G1 clause and the dashboard
red detail publish a blame whose commit is the spell's opener or its newest red tip, so a red
re-checked on a later tip keeps naming the opener instead of dropping or moving its blame. The trailing-window scan reads each
event's stamp through `eventTs`, the one home of the usable-instant test, so a hand-edited stamp a `new Date` cannot represent —
a finite `1e16` past Date's ±8.64e15 ms range — is no data here: it neither joins the red set nor becomes the spell's newest,
whose verdict would settle G1's phrase, nor wins the newest-culprit pick over a real event's stamp.

**Binds.** `src/baseline/main-settle.ts` (`settleOpener`, `redOpener`, `reportCulprit`), `src/baseline/main-known-failures.ts` (the `redSpellOpeners` map and its spell transitions),
`src/baseline/main-guardrails.ts` (`redBlameClause`, `scanRedWindow`, `redMainWarning`), `src/status/status-main-check.ts`
(`scanMainCheck`'s `spellOpener`, `mainCheckForPoll`'s red detail).

**Pinned by.** `test/main-watch-spells.test.ts` — "a doc-exempt tip that lands after a red
keeps the opener as the named culprit", "a settled green closes the red spell, so the next red
names its own opener", "an open red is cleared with a cleared main_check and confirmed by one full run starting at
once" and "a doc-exempt tip on top of a code commit that broke main names the
code commit as the opener"; `test/main-watch-failures.test.ts` — "a new head while red is open re-runs only the open
failures and drops a passed test from knownMainFailures" and "a new head while red is open falls
back to a full check when the open failures cannot be re-run alone"; `test/main-watch.test.ts` — "a multi-commit batch whose breaker is
intermediate names the breaking commit, not the newest tip", "a quarantined-only red in a batch is
a green boundary, so the later real breaker is named" and "a checkout that fails mid-walk stops
with the newest red already held"; `test/main-guardrails.test.ts` —
"redMainWarning: a culprit that names the spell's opener blames the opener, not the newest tip",
"redMainWarning: a corrupt future-stamped pass is no data, so the red still warns" and "redMainWarning: a corrupt
future-stamped culprit is no data, so the real culprit still blames"; `test/status-polls.test.ts` — "a main_culprit
naming the open spell's opener carries red detail even when it is not the newest tip" and "a
main_culprit whose spell a later passing check closed carries no red detail".

### INV-AZ7: a red's opener is found by bisecting the first-parent commits since the last full green, re-running only the failing tests

**Guarantee.** When the failing tests of a freshly-confirmed red can be re-run alone (INV-CZ2),
the watch bisects the first-parent commits strictly above the newest full green — the newest cached
verdict a full check actually produced (`checkedAt`, part 2a/4) that is green — and finds the
oldest commit at which re-running only those tests still fails. That commit is the spell's
culprit, the opener stamped on the first-red `main_check`, and the commit the one `main_culprit`
event and the ci heal prompt name (INV-AZ4). Bisecting on a checkout of each candidate in the
`_gate-main` mirror (withMainTipWorktree) and leaving the mirror at main's tip afterwards. A
bisection that cannot run — no re-run command, no full green, a one-commit range, or a candidate
whose re-run reaches no verdict — names the fallback opener (INV-AZ4) instead, so the tip is still
named as today.

**Binds.** `src/baseline/main-baseline.ts` (`commitsAboveFullGreen`), `src/baseline/main-settle.ts`
(`settleOpener`, `bisectAt`).

**Pinned by.** `test/main-watch.test.ts` — "a red whose breaking commit is intermediate is
bisected: the opener is named, not the tip", "the bisection finds the middle commit where a
three-commit range's failure starts", "a red whose bisection re-runs reach no verdict still names
the tip" and "a red with no full green below it still names the tip"; `test/main-red-heal.test.ts`
— "a bisected red opener is the culprit the heal prompt names"; `test/main-watch-spells.test.ts` —
"a bisected opener stays the spell's culprit across a doc re-check".

### INV-AZ5: ci's inbox holds at most one heal prompt, and a green main drops the ones it passed

**Guarantee.** Queueing a heal prompt (the culprit hand-off or a red-main hold) removes every
heal prompt already waiting in ci's inbox, so a long red leaves ci one prompt to act on, not one
per red commit. A green main, settled by the main watch or found by the ci hand-off, drops every
waiting heal prompt whose red commit the green tip contains, and keeps one naming a commit it
does not contain. Each removal logs a `prompt_cancelled` under ci; other prompts in ci's inbox
are never touched. The cap holds across restarts because it reads the inbox, not process memory.

**Binds.** `src/baseline/main-red.ts` (`queueHealPrompt`, `dropHealPromptsCoveredBy`,
`queuedHealPrompts`, `mainRedHealNote`); `src/baseline/main-watch-full.ts` (`fullPass`).

**Pinned by.** `test/main-red-heal.test.ts` — "a heal prompt for a new failing set replaces the
heal prompt waiting, and other prompts stay", "queueCulpritHeal replaces the heal prompt
waiting, so a long red leaves ci one prompt", "a green main drops the waiting heal prompts for
reds it contains and keeps the rest", and "a failing set queues one heal prompt in any order,
and queues another after main turns green".

### INV-AZ6: a red-main heal run is admitted ahead of every parked role waiter

**Guarantee.** A due role run whose inbox holds a red-main heal prompt waits at VERIFY_TIER in
the team semaphore, ahead of every parked role waiter, even though its role (ci) otherwise
schedules at tier 1 — so a red main is never left unhealed behind a full bench of long work runs
(BUGS.md 2026-11-05), the way a post-merge verification already is. A due run whose inbox holds
no heal prompt keeps its role's own tier and parks FIFO, so the heal run alone is the one
admitted ahead of the parked waiters.

**Binds.** `src/orchestrator/orchestrator-launch.ts` (`launchDueRuns`'s `runTier`); `src/baseline/main-red.ts`
(`runCarriesHealPrompt`); `src/merge/merge-author.ts` (`VERIFY_TIER`).

**Pinned by.** `test/orchestrator-launch.test.ts` — "a ci run that carries a heal prompt is admitted
ahead of every parked role waiter; one that does not is not".

## Maintenance allowance: maintenance merges stop at the rolling-day allowance, counted from the event log

`src/gates/maintenance-quota-gates.ts` caps code-maintenance merges in a rolling 24 h window:
`maintenanceQuota` is the pure verdict, `pollMaintenanceQuotaGate` adds the roles in flight and
logs transitions, and `countMaintenanceWindow` counts `merged` events from the events log.

### INV-BA1: the allowance is the floor plus a share of work merges, and in-flight maintenance roles spend it

**Guarantee.** The allowance is `maintenancePerWorkMerge × work merges + MAINTENANCE_DAILY_FLOOR`
over the trailing 24 h, and the gate holds while merged maintenance plus enabled maintenance roles
in flight (running a role run) reach it. Disabled roles, work roles and a queued merge add nothing
to the in-flight figure — the queue is not a scheduling gate.

**Binds.** `src/gates/maintenance-quota-gates.ts` (`maintenanceQuota`, `pollMaintenanceQuotaGate`).

**Pinned by.** `test/maintenance-quota-gates.test.ts` — "maintenanceQuota computes the allowance, used,
and held verdict", "the floor keeps the allowance at 12 when no work merged", "running maintenance
roles count as in flight toward the used figure"; `test/maintenance-quota-gates-edges.test.ts`
— "the in-flight figure skips disabled and work roles, and a legacy dry merge counts as maintenance".

### INV-BA2: the window counts merges by tier and a vanished log never drops them

**Guarantee.** The window counts `merged` events by tier (legacy ids under their canonical role),
folds only appended complete lines, reseeds after rotation, a missing, vanished or non-file log
never throws and never drops counted merges, and a merged line whose `ts` is absent, non-finite,
or past Date's ±8.64e15 range contributes nothing — a finite `1e16` would otherwise sit past
every cutoff, count as a merge forever, and never age out of the memo (event-read.ts's
`eventTs` is the one home of the usable-instant test).

**Binds.** `src/gates/maintenance-quota-gates.ts` (`countMaintenanceWindow`).

**Pinned by.** `test/maintenance-quota-gates.test.ts` — "countMaintenanceWindow counts merged events by
tier inside the last 24 h", "a rotated log is reseeded from the live file and its archive, not
folded from the old offset", "a torn trailing merged line is counted once, not again when its
newline arrives", "a missing events log counts zero and seeds an empty memo", "a merged line whose
ts is finite but past the Date range contributes nothing";
`test/maintenance-quota-gates-edges.test.ts` — "a vanished or replaced events log keeps the window's
counted merges and does not throw".

### INV-BA3: the gate logs one hold per transition and the scheduler spends headroom one role at a time

**Guarantee.** The gate logs one `maintenance_quota_hold` per open-to-held transition and one
`maintenance_quota_resumed` per re-open, and the scheduler starts at most one due maintenance role
per poll while headroom remains.

**Binds.** `src/gates/maintenance-quota-gates.ts` (`pollMaintenanceQuotaGate`).

**Pinned by.** `test/maintenance-quota-gates.test.ts` — "pollMaintenanceQuotaGate computes the allowance
verdict and logs one hold per transition"; `test/orchestrator-scheduling.test.ts` — "the
allowance's in-flight headroom starts at most one of two due maintenance roles per poll".

## Commit messages: the harness's stamps and trailers read back only in their exact stamped form

`src/run/commit-message.ts` builds every run commit message, and the harness reads it back later:
leftover recovery calls `parseCommitMetadata`, a rejection's round counter calls `revisionRoundOf`, and
`revertFollowUp` calls `stampedRole`.

### INV-BB1: a run commit is the stamped subject, the body, then the trailer, each its own paragraph

**Guarantee.** A run commit is the stamped subject, then the WHY/RISK/VERIFIED body when present,
then the harness trailer, with each part a separate paragraph. The trailer's Model line comes right
after Run; the Claim and Prior-review lines, when stamped, come after Friction; and Revision comes
last.

**Binds.** `src/run/commit-message.ts` (`buildCommitMessage`, `commitTrailer`, `stampedSubject`).

**Pinned by.** `test/commit-message.test.ts` — "buildCommitMessage assembles subject, body, and
trailer as separate paragraphs", "commitTrailer appends a sibling Friction line only when flagged
high-friction", "commitTrailer puts the Model line right after Run, with Revision last" and
"commitTrailer puts the Claim and Prior-review lines after Friction, with Revision last".

### INV-BB2: the Friction, Claim, and Prior-review trailers count only as whole lines

**Guarantee.** The Friction, Claim, and Prior-review trailers count only as whole lines, so prose in
a body cannot flag friction, claim a round, or be read as a backlog claim or a prior review.
Leftover recovery gets the round, claim, and prior review back from the trailers.

**Binds.** `src/run/commit-message.ts` (`hasFrictionTrailer`, `revisionRoundOf`, `claimOf`,
`priorReviewOf`, `parseCommitMetadata`).

**Pinned by.** `test/commit-message.test.ts` — "hasFrictionTrailer matches only the
harness-stamped Friction line", "claimOf reads a whole Claim line, and a malformed, wrong-shape, or
prose line reads absent" and "priorReviewOf reads a whole Prior-review line, and a malformed,
wrong-shape, or prose line reads absent"; `test/runner-revision.test.ts` — "leftover recovery
rebuilds a revision's round from its commit trailer"; `test/commit-message-stamps.test.ts` —
"revisionRoundOf reads only a whole harness Revision line, and parseCommitMetadata carries it" and
"parseCommitMetadata carries a whole harness Prior-review line, and reads prose as absent".

### INV-BB3: a subject is stamped only as `tumwater(<role>):` plus a space or the line's end

**Guarantee.** A subject counts as stamped only as `tumwater(<role>):` followed by a space or the
line's end. `stampedRole` and `commitSubject` read only the first line, and a hand-made subject
passes through whole.

**Binds.** `src/run/commit-message.ts` (`stampedRole`, `commitSubject`).

**Pinned by.** `test/commit-message.test.ts` — "commitSubject returns the message's first line with
the harness stamp stripped"; `test/operator-revert.test.ts` — "stampedRole reads the role of a
stamped subject only" and "revertFollowUp names a role, and is null when no role made the commit";
`test/commit-message-stamps.test.ts` — "the subject stamp needs a space or the line's end after its
colon, and stampedSubject round-trips through both readers".

## Quiet hours: a daily local-time window holds every role but the director, and only a well-formed window holds

`src/scheduling/quiet-hours.ts` owns the quiet-hours gate. The orchestrator polls it once per cycle
through `src/gates/gate-polls.ts` with the live `quietHours` value.

### INV-BC1: a window is `HH:MM-HH:MM` in local time, and the end is excluded

**Guarantee.** A window is `HH:MM-HH:MM` local time with one dash, hours 0-23 in one or two digits,
minutes in exactly two, and distinct ends. An absent, empty or whitespace value means off.
Membership is the half-open `[start, end)`, wrapping midnight when start is after end.

**Binds.** `src/scheduling/quiet-hours.ts` (`parseQuietHours`, `inQuietHours`).

**Pinned by.** `test/quiet-hours.test.ts` — "parseQuietHours: valid windows, empty means off,
absent means off", "parseQuietHours: malformed values fail with an actionable message",
"inQuietHours: same-day window boundaries — start in, end out" and "inQuietHours: wrapping window
spans midnight"; `test/quiet-hours-edges.test.ts` — "parseQuietHours takes one- or two-digit hours
but exactly two minute digits, and quietWindowEnd reads the end back as written".

### INV-BC2: the team gate logs one event per crossing, and an off or malformed value ends the hold

**Guarantee.** The team gate logs exactly one `quiet_hours_started` or `quiet_hours_ended` per
crossing, none while settled, and one on a restart mid-window. An off or malformed live value ends
the hold, and the event's `window` is the value only when it is a string. The director runs through
the window.

**Binds.** `src/scheduling/quiet-hours.ts` (`pollQuietHoursGate`, `newQuietHoursGateState`).

**Pinned by.** `test/quiet-hours.test.ts` — "pollQuietHoursGate: one started/ended event per
crossing, none while settled", "pollQuietHoursGate: unset window is silent, restart mid-window logs
one event" and "pollQuietHoursGate: a live edit from a window to off logs the ended crossing";
`test/orchestrator-quiet-hours.e2e.test.ts` — "quiet hours block role runs while the director runs;
emptying the window unblocks live"; `test/quiet-hours-edges.test.ts` — "pollQuietHoursGate reads a
malformed or non-string value as off, ending a held window with one event that carries only a
string window".

### INV-BC3: a per-role window holds only its role, and the dashboards advertise only a parsed window

**Guarantee.** A per-role window means what the same string means team-wide and holds only the
role it names, and an unparseable value never holds. The dashboards advertise a window only when it
parses, and read its end back as written.

**Binds.** `src/scheduling/quiet-hours.ts` (`roleQuietHold`, `quietHoursStatus`,
`quietWindowEnd`).

**Pinned by.** `test/quiet-hours.test.ts` — "roleQuietHold: the per-role window holds the role it
names and no other" and "quietHoursStatus: the window string plus the gate's own membership
predicate"; `test/quiet-hours-edges.test.ts` — "parseQuietHours takes one- or two-digit hours but
exactly two minute digits, and quietWindowEnd reads the end back as written".

## Disk hold: below the floor the team starts no new work, the hold lifts only clear of a 5 GB band, and an unmeasurable disk never holds

`src/gates/disk-gates.ts` owns the disk floor's hold. The orchestrator polls it once per cycle
through `pollTeamGates` in `src/gates/gate-polls.ts`.

### INV-BD1: free space is `bavail * bsize` on the worktrees volume, and null when statfs throws

**Guarantee.** Free space is `bavail * bsize` measured on the worktrees dir once it exists, else on
the root. It is null when statfs throws.

**Binds.** `src/gates/disk-gates.ts` (`diskVolumePath`, `sampleFreeBytes`).

**Pinned by.** `test/disk-gates.test.ts` — "sampleFreeBytes measures the worktrees volume once it
exists, else the root", "sampleFreeBytes returns null when statfs throws" and "pollDiskGate:
measured path detail is the worktrees dir when it exists".

### INV-BD2: the hold enters strictly below the floor, lifts clear of the band, and logs once per crossing

**Guarantee.** The hold enters strictly below `diskHoldGB` (GB = 10^9 bytes), and only once no
reclaim pass is running. It lifts at `diskHoldGB + DISK_HOLD_HYSTERESIS_GB` or when the floor is
edited to 0. Each crossing logs exactly one `disk_low` (with `freeGB`, `holdGB`) or `disk_ok` (with
`freeGB`).

**Binds.** `src/gates/disk-gates.ts` (`pollDiskGate`, `newDiskGateState`, `BYTES_PER_GB`,
`DISK_HOLD_HYSTERESIS_GB`).

**Pinned by.** `test/disk-gates.test.ts` — "pollDiskGate holds below the floor and one disk_low logs
per crossing", "pollDiskGate hysteresis: stays held until floor + 5, lifts with one disk_ok",
"pollDiskGate: diskHoldGB 0 disables the hold at any free space", "pollDiskGate: a live edit to
diskHoldGB 0 lifts an active hold on the next poll", "pollDiskGate: waitForReclaim defers entering
the hold until the pass settles" and "pollDiskGate: an unwritable events feed does not throw out of
the poll"; `test/disk-gates-edges.test.ts` — "pollDiskGate: the floor itself does not hold, a null
sample lifts an active hold, and the unmeasurable warning fires once per process";
`test/gate-polls.test.ts` — "pollTeamGates: a low disk holds new work; recovery and a live floor
edit lift it" and "pollTeamGates publishes the measured disk state for observers".

### INV-BD3: an unmeasurable sample never holds, lifts an active hold, and warns once per process

**Guarantee.** A null sample never holds and lifts an active hold. It logs one `warning` per
process, however the samples alternate with measurable ones.

**Binds.** `src/gates/disk-gates.ts` (`pollDiskGate`).

**Pinned by.** `test/disk-gates.test.ts` — "pollDiskGate: a null sample never holds and warns once
per process"; `test/disk-gates-edges.test.ts` — "pollDiskGate: the floor itself does not hold, a
null sample lifts an active hold, and the unmeasurable warning fires once per process".

## Backlog index: every role's prompt lists the actionable entries and the newest closed ones by line range, marked with the same holds the claim gate reads

`renderBacklogIndexBlock` in `src/backlog/backlog-index.ts` builds the `<backlog-index>` block that
`src/run/run-prompt.ts` puts in every role's prompt.

### INV-BE1: the actionable lines cover PLANS.md Planned, BUGS.md Open and QUESTIONS.md Open as `<start>-<end>: <title>`

**Guarantee.** The actionable lines cover PLANS.md `## Planned`, BUGS.md `## Open` and QUESTIONS.md
`## Open`, in that order. Each entry is `- <start>-<end>: <title>` with 1-based ranges, its stamp
stripped and its title clipped to 160 characters. An empty backlog gives no block, and a changed
file is re-read.

**Binds.** `src/backlog/backlog-index.ts` (`renderBacklogIndexBlock`, `INDEX_SECTIONS`,
`indexTitle`).

**Pinned by.** `test/backlog-structure.test.ts` — "renderBacklogIndexBlock lists actionable entries
with ranges and strips stamp suffixes", "renderBacklogIndexBlock re-reads a backlog file whose stat
changed" and "renderBacklogIndexBlock returns undefined when the actionable sections are empty";
`test/backlog-index-edges.test.ts` — "renderBacklogIndexBlock clips a long heading to 160
characters, in the actionable and the closed lines alike".

### INV-BE2: an entry carries its hold mark, and `[in flight by <role>]` while a live claim names it

**Guarantee.** An entry carries the hold mark `entryHoldAgainst`/`holdMark`
(`src/backlog/backlog-eligibility.ts`) give it, including a BUGS.md entry waiting on an unmerged
plan, and `[in flight by <role>]` while any role's live claim names it.

**Binds.** `src/backlog/backlog-index.ts` (`renderBacklogIndexBlock`);
`src/backlog/backlog-eligibility.ts` (`entryHoldAgainst`, `holdMark`).

**Pinned by.** `test/backlog-structure.test.ts` — "renderBacklogIndexBlock marks an entry carrying a
final-round-rejection Needs-review note", "renderBacklogIndexBlock marks a held entry as blocked, refused or needing
review", "renderBacklogIndexBlock blocks a BUGS.md entry whose prerequisite plan is unmerged",
"renderBacklogIndexBlock marks an entry another role has claimed as in flight" and
"renderBacklogIndexBlock marks an entry a parallel-work instance has claimed as in flight by that
instance".

### INV-BE3: only PLANS.md collapses a series' contiguous blocked parts into one line

**Guarantee.** Only PLANS.md collapses a series' contiguous blocked parts into one line. Refused or
claimed parts keep their own lines, and BUGS.md entries never collapse.

**Binds.** `src/backlog/backlog-index-data.ts` (`groupBlockedSeries`); `src/backlog/backlog-index.ts`
(`collapseBlockedSeries`).

**Pinned by.** `test/backlog-structure.test.ts` — "renderBacklogIndexBlock collapses a multi-part
series' blocked parts to one line", "renderBacklogIndexBlock joins non-contiguous blocked parts into
separate ranges", "renderBacklogIndexBlock keeps a refused and a claimed blocked part out of the
collapsed line" and "renderBacklogIndexBlock does not collapse a BUGS.md entry blocked by a plan".

### INV-BE4: at most five closed entries per kind follow, newest first, live section before archive

**Guarantee.** After the actionable lines come at most five closed entries per kind, newest first:
first from the live section, then from its archive file. They carry no hold mark or claimer.

**Binds.** `src/backlog/backlog-index.ts` (`CLOSED_SECTIONS`, `RECENT_CLOSED_MAX`);
`src/backlog/backlog-md.ts` (`FINISHED_ARCHIVES`).

**Pinned by.** `test/backlog-structure.test.ts` — "renderBacklogIndexBlock lists the newest five Done
entries with stripped stamps", "renderBacklogIndexBlock lists Fixed entries after the QUESTIONS.md
Open lines" and "renderBacklogIndexBlock re-reads a Done section whose stat changed";
`test/backlog-index-edges.test.ts` — "renderBacklogIndexBlock takes the newest five closed entries
from the live section first, then its archive".

## Team hold: two roles failing alike on one provider hold that provider, and the hold re-opens by itself

`teamHold` in `src/team/team-hold.ts` steps one provider's `TeamHold` per poll from the recent
backend-failure observations; `heldProviders`, `standingHolds` and `windowHeldProviders` read the map.

### INV-BG1: a hold trips only when two distinct roles failed alike on one provider within the window

**Guarantee.** A hold trips only when `HOLD_STORM_ROLES` distinct roles failed on the same provider
and kind within `HOLD_STORM_WINDOW_MS` (the edge counts). One role never trips it, and different
kinds or providers never add up. When two groups qualify in one poll, the first one seen wins.

**Binds.** `src/team/team-hold.ts` (`teamHold`, `HOLD_STORM_WINDOW_MS`).

**Pinned by.** `test/team-hold.test.ts` — "one role's 429s never trip the hold — the per-run retry
already answers them", "two distinct roles' 429s within the window trip a base hold naming them",
"429s further apart than the storm window do not add up" and "failures of different kinds are
different incidents: neither storms alone"; `test/team-polls.test.ts` — "pollTeamHold separates the
same kind at different providers: no cross-provider storm"; `test/team-hold-edges.test.ts` — "when
two provider+kind groups both storm in one poll, the first one seen wins".

### INV-BG2: the hold lasts the longer of the escalated base and the furthest Retry-After, up to the cap

**Guarantee.** The hold lasts the longer of `HOLD_BASE_MS` doubled once per relapse and the
furthest Retry-After, measured from its own 429, and never more than `HOLD_CAP_MS`. A relapse is the
same provider and kind re-tripping within `HOLD_RELAPSE_MS` of the re-open; anything else starts at
the base.

**Binds.** `src/team/team-hold.ts` (`HOLD_BASE_MS`, `HOLD_RELAPSE_MS`, `HOLD_CAP_MS`,
`escalatedHoldMs` — the doubling-and-cap ladder, shared with the post-merge review's transient-
failure backoff).

**Pinned by.** `test/team-hold.test.ts` — "the hold honors the largest Retry-After seen, measured
from its own 429, and caps it", "backend failures of one kind trip the same hold, but carry no
Retry-After", "a storm that resumes right after re-open doubles the hold; one after a calm spell
starts fresh", "a relapse is per kind: the same kind escalates, a different kind starts at the base"
and "a storm that outlasts every re-open escalates to the cap and stays there".

### INV-BG3: a held provider re-opens by itself at its deadline, and a failure at the re-open never counts

**Guarantee.** A held provider stays held until its deadline and then re-opens by itself. No failure
stamped at or before the re-open counts toward the next storm. A lifted hold stays in the map as
relapse memory, but `heldProviders` does not read it as held.

**Binds.** `src/team/team-hold.ts` (`teamHold`, `heldProviders`).

**Pinned by.** `test/team-hold.test.ts` — "a held team stays held until its deadline, then
re-opens by itself"; `test/team-polls.test.ts` — "a lifted provider's hold stays in the map with its
relapse memory but stops reading as held"; `test/team-hold-edges.test.ts` — "a failure stamped at
the re-open poll never re-trips the hold; one a millisecond later does".

### INV-BG4: a rejected subscription window no longer holds its provider — its hold kind survives only in constructed states

**Guarantee.** No subscription-window hold is produced on a real poll: the per-backend window
observations and their crossing events were removed with their last reader (Subtract parts
5u/6–5x/6), so a rejected subscription window never holds a provider in operation and
`windowHeldProviders` reads empty over a real poll. The reducer keeps the `subscription-window`
kind for directly-constructed `HoldObservation`s (the tests below): given one it holds its
provider until `resetsAt`, however many roles failed, a window with no future `resetsAt` holds
nothing, a reserve hold is re-checked every poll, only that kind holds the director, and
`standingHolds` lists neither lifted nor subscription-window holds.

**Binds.** `src/team/team-hold.ts` (`windowHeldProviders`, `standingHolds`).

**Pinned by.** `test/team-hold.test.ts` — "a rejected subscription window holds its provider until
resetsAt, whatever the role count", "a standing reserve hold is re-evaluated: a rejected window
replaces it, a vanished one drops it" and "standingHolds names each standing provider hold and skips
lifted and subscription-window ones"; `test/orchestrator-scheduling.test.ts` — "a subscription-window
hold stops the director too, while a 429-storm hold still exempts it".

## Flake quarantine: a test that failed then passed on one tree is quarantined until its filed bug leaves ## Open, and a possibly truncated list never counts

### INV-BI1: a flake that passed on a re-run quarantines each failing test it names, and a failure naming only quarantined tests goes on without a re-run

**Guarantee.** A check that failed and then passed on the same tree quarantines each failing test
it names, at the gate's re-run and main-watch's confirming
re-run. A test already listed counts another flake. A failure naming only quarantined tests goes
on without a re-run.

**Binds.** `src/review/known-flakes.ts` (`quarantineTests`, `onlyQuarantined`).

**Pinned by.** `test/known-flakes.test.ts` — "quarantine: a new test is added once, a repeat
counts, and only-quarantined needs every test listed"; `test/main-watch-failures.test.ts` — "a
red whose confirming re-run passes quarantines the failing tests and files one BUGS.md entry on
main" and "a red naming only quarantined tests is recorded passed and starts no culprit".

### INV-BI2: an empty list, or one at `FAILING_TESTS_MAX`, is neither quarantined nor counted as only quarantined

**Guarantee.** A list that may have been cut short by the parser is never recorded and never
counts as only quarantined, even when every name in it is listed.

**Binds.** `src/review/known-flakes.ts` (`quarantineTests`, `onlyQuarantined`).

**Pinned by.** `test/known-flakes-quarantine.test.ts` — "quarantine: a failing list at the parser's
cap is neither quarantined nor counted as only quarantined".

### INV-BI3: the store keeps the `QUARANTINE_MAX` most recently seen tests and reads a malformed file as defaults

**Guarantee.** The store keeps the `QUARANTINE_MAX` most recently seen tests. A malformed file or
entry reads as no data or as defaults, never as a throw.

**Binds.** `src/review/known-flakes.ts` (`loadQuarantine`, `QUARANTINE_MAX`).

**Pinned by.** `test/known-flakes-quarantine.test.ts` — "quarantine: the store keeps the most
recently seen tests, reads malformed entries as defaults, and counts a name once per call".

### INV-BI4: a test leaves quarantine only once its filed bug is no longer under `## Open`

**Guarantee.** A test leaves quarantine only once it has a filed BUGS.md heading and that heading
is no longer under `## Open`. An unfiled test, or any test while BUGS.md is missing, stays.

**Binds.** `src/review/known-flakes.ts` (`markQuarantineFiled`, `releaseQuarantine`).

**Pinned by.** `test/known-flakes.test.ts` — "quarantine: a filed test leaves the list once its
entry is not under ## Open"; `test/main-watch-failures.test.ts` — "moving a quarantined
test's bug out of ## Open releases it"; `test/known-flakes-quarantine.test.ts` — "quarantine: a
missing BUGS.md releases nothing, even a filed test".

### INV-BI5: a failed quarantine write warns and never throws out of the check that passed

**Guarantee.** `quarantineTests` never throws on a failed store write. It warns once per failed
call, records nothing, and returns `[]`, so the gate's re-run and main-watch's confirming re-run
main-watch's confirming re-run go on with their passing result.

**Binds.** `src/review/known-flakes.ts` (`quarantineTests`).

**Pinned by.** `test/known-flakes-quarantine.test.ts` — "quarantine: a failed quarantine.json write
warns and records nothing instead of throwing".

### INV-BI6: a quarantine read-modify-write loses no concurrent writer's update

**Guarantee.** Every WRITE to `quarantine.json` — `quarantineTests`, `releaseQuarantinedTest`,
`markQuarantineFiled`, and `releaseQuarantine` when it actually releases — holds the
`quarantine.lock` for its whole read-and-rewrite, so a writer in the orchestrator (the main-watch
settlement or the review gate) and a writer in a separate `tumwater quarantine --release` process
(CLI, GUI) can never interleave: no release is overwritten back into the list, and no newly
quarantined flake is dropped by a last-writer overwrite. An update a write cannot land is still
warned (INV-BI5), never silently lost. `releaseQuarantine` makes its release DECISION without the
lock, so a steady-state poll (nothing releasable) takes no lock at all; the decision is a pure
read, so a stale one can only DELAY a release to the next poll — it can never drop a concurrent
writer's update, because the actual write still recomputes under the lock from a fresh read.

**Binds.** `src/review/known-flakes.ts` (`withQuarantineStore`, `releaseQuarantine`); `src/paths.ts`
(`quarantineLockPath`).

**Pinned by.** `test/known-flakes-quarantine.test.ts` — "quarantine: a --release in another process
is not overwritten by a concurrent quarantineTests".

### INV-BI7: a flake of a test whose open bug waits for a recurrence is recorded under that bug and lifts the wait

**Guarantee.** A bug held only by bugfix wait notes (`**Needs review <date> by bugfix: …**`) is
held as `awaiting-recurrence`, marked `[blocked: waiting for a recurrence]`, never as needs review.
When the quarantine records a flake of a test that an open bug covers — the test's own quarantine
entry, whether newly quarantined again or already filed and marked `recurred`, or a bug whose
heading quotes the test name — the main watch's settlement records the flake (date and output)
under that bug and drops every bugfix wait note, wrapped lines included, in one
`tumwater(operator):` commit, so the bugfix role takes the bug again. Nothing new is filed for it,
and a bug that waits for nothing gets no commit.

**Binds.** `src/backlog/backlog-eligibility.ts` (`entryHoldAgainst`, `holdMark`,
`withoutBugfixWaitNotes`), `src/backlog/backlog-file-bugs.ts` (`recordRecurrence`,
`fileQuarantineBugsOnMain`), `src/review/known-flakes.ts` (`quarantineTests`,
`markQuarantineFiled`), `src/baseline/main-watch-quarantine.ts` (`settleQuarantine`).

**Pinned by.** `test/bug-waits.test.ts` — "a bugfix wait is held as waiting for a recurrence, and
any other Needs-review note keeps it needs review", "recordRecurrence lifts a bugfix wait, wrapped
lines included, and records the flake with its output under the entry", "recordRecurrence leaves a
bug that waits for nothing, or is gone, untouched", "a flake of a test whose waiting bug is open is
recorded under it on main, and a heading that quotes the test counts" and "quarantine: a flake of a
filed test is marked recurred, and the main watch records it under its waiting bug".

### INV-BI8: a bugfix wait that sees no recurrence for `BUGFIX_WAIT_QUIET_DAYS` closes its bug

**Guarantee.** An open bug held only by bugfix wait notes whose newest note is at least
`BUGFIX_WAIT_QUIET_DAYS` days old leaves `## Open` and lands at the top of BUGS-FIXED.md's
`## Fixed` as `<heading> — closed <date> by tumwater`, its body kept, with a `**Fix:**` paragraph
that names no code and a `no-repro` validation-gap line, in one `tumwater(operator):` commit. A
younger wait, a director or plan-role Needs-review note, and a Refused note never close. A dirty
BUGS.md or BUGS-FIXED.md, or a checkout off the base branch, closes nothing.

The record is checked before any of it is written: the gate's declared check runs in the
`_gate-main` clone of the base tip carrying the two rendered files (`closeRecordCheckReason`), and
a `failed` verdict withholds the close — `BUGS.md` untouched, `BUGS-FIXED.md` uncreated, no
commit — with one `skipped` reason naming the failing check, so an auto-close can never be the
commit that turns main red. A skipped run, a repo declaring no check, an unreadable base ref, and
a `_gate-main` mirror that cannot be prepared keep the close (a failed close must not stall the
watch); the withheld verdict is remembered per base tip, so a poll of the same entry at the same
tip runs the check once.

**Binds.** `src/backlog/backlog-bug-waits.ts` (`closeQuietWaitsText`, `closeQuietBugWaitsOnMain`,
`closeRecordCheckReason`), `src/roles/role-guidance.ts` (`BUGFIX_WAIT_QUIET_DAYS`),
`src/baseline/main-watch-quarantine.ts` (`settleQuarantine`).

**Pinned by.** `test/bug-waits.test.ts` — "closeQuietWaitsText closes only a bugfix wait past the
quiet days, into the archive with a Fix and a validation-gap line", "closeQuietBugWaitsOnMain
commits the close on main, does nothing while every wait is young, and skips a dirty BUGS.md",
"a close whose record the project's own check refuses is withheld: nothing written, no commit, one
verdict per tip, and it lands once the tip goes green", and "a close whose record cannot be checked
because the gate mirror cannot be prepared still lands".

## Review verdict and revision finality: a reply without a verdict never approves, a rejected change revises until one objection survives two revisions or the backstop, and a git that could not start never drops a revision

### INV-BH1: a reply with no verdict line is no verdict, and the last verdict line wins

**Guarantee.** A reply with no VERDICT line at line start is no verdict, and the gate fails closed
on it, never approving. When a reply carries several verdict lines, the last one wins.

**Binds.** `src/review/review-verdict.ts` (`parseVerdict`).

**Pinned by.** `test/review-verdict.test.ts` — "parseVerdict returns null when no verdict line
exists", "parseVerdict ignores a VERDICT mention that is not at line start" and "parseVerdict reads
the verdict from the LAST verdict line".

### INV-BH2: reasons are capped and clipped, and only a leading resolution is dropped

**Guarantee.** At most `MAX_REASONS` reasons are recorded, each clipped to the shared per-line cap.
A rejection drops only leading lines that state prior objections resolved and carry no outstanding
signal.

**Binds.** `src/review/review-verdict.ts` (`parseVerdict`, `MAX_REASONS`).

**Pinned by.** `test/review-verdict.test.ts` — "parseVerdict caps recorded reasons at ten",
"parseVerdict clips an over-long reason to the shared per-line cap", "a leading prior-objection
resolution is not recorded as a rejection's first reason" and "a line mixing a resolution with an
open objection is kept whole".

### INV-BH3: a repeat tag is exactly a leading `(prior N)` with N of at least one

**Guarantee.** A repeat tag is a leading `(prior N)`, case-insensitive, with integer N of at least
1. Anything else is an untagged reason.

**Binds.** `src/review/review-verdict.ts` (`priorObjectionNumber`).

**Pinned by.** `test/revision-prior-tags.test.ts` — "priorObjectionNumber reads only a leading
(prior N) tag with N of at least one".

### INV-BH4: a rejection is final when one objection survives two revisions or the round hits the backstop

**Guarantee.** An untagged reason counts 0. A tagged one counts 1 plus the prior round's count for
objection N, taking that count as 0 when the prior list has no entry N. The rejection is final,
with the ref deleted and `exhausted` set, when any count reaches `REVISION_FINAL_ON_REPEAT` or the
round reaches `REVISION_BACKSTOP`. On that final rejection, when the role holds a claim to a
PLANS.md entry, the plan is held for the plan role with a `**Needs review …**` note whose text
names the surviving objections verbatim, so it is not left re-pickable to restart the same
non-converging cycle (the convergence rule); the hold is committed on main by
`commitOperatorBacklogEdit`, like every other backlog write, and is best-effort, never turning
the already-terminal exhaustion into a throw. The hold's `could not converge` marker
(`CONVERGENCE_HOLD_MARKER`) is the same literal the plan role's charter names, so the plan role
rewrites the plan from the note's quoted objections rather than leaving it parked. A BUGS.md claim is never held — the convergence hold is PLANS.md-only by design, parking a
revised plan for the plan role to clear; a bug's hold reaches the plan role and is resolved by
splitting instead of parking (`tumwater bug --release` keeps the note, INV-AT1). Otherwise the ref points at the judged head and the round
advances. The director never revises.

**Binds.** `src/merge/merge-core.ts` (`recordRejectedChange`); `src/runner/runner-revision.ts`
(`REVISION_FINAL_ON_REPEAT`, `REVISION_BACKSTOP`, `holdEntryAfterExhaustion`).

**Pinned by.** `test/runner-revision.test.ts` — "a gate rejection points the rejected ref at the judged
head and records round 1", "a repeat (prior N) objection that has survived two revisions is final
and deletes the rejected ref", "an out-of-range (prior N) tag, or one with no prior round, counts
one revision and is not final", "a converging chain whose revisions raise only new objections keeps
revising", "a chain whose objections never repeat ends at the backstop", "an exhausted chain holds
the entry with the surviving objections, not a fresh pick" and "the director never
gets a revision: a rejection leaves no revision state"; `test/prompt-roles.test.ts` — "the plan
role prioritizes a Needs review plan, clears the note after splitting, and stops while plans
wait"; `test/role-guidance.test.ts` — "the convergence-hold marker is embedded in the plan
charter and pinned to its literal"; `test/revision-prior-tags.test.ts` — "priorObjectionNumber
reads only a leading (prior N) tag with N of at least one".

### INV-BH5: a re-apply git could not start keeps the revision and its ref

**Guarantee.** `applyRevision` and `applyWithConflicts` throw, instead of reporting a diff that no
longer applies, when git could not start for `pickBase`'s reads (`gitTryStarted`). The run then
ends in `error` with no agent run, and `state.revision` and the rejected ref wait for the next run.
Only git's own answer, a missing object or a conflict no settler resolves, drops them.

**Binds.** `src/runner/runner-revision.ts` (`pickBase`, `pickSettlingBacklog`, `applyRevision`,
`applyWithConflicts`), `src/git/git-run.ts` (`gitTryStarted`) and `src/runner/runner-run.ts`.

**Pinned by.** `test/runner-revision.test.ts` — "a re-apply git could not start throws, rather than
reporting a diff that no longer applies" and "a revision whose re-apply git could not start keeps
the revision and its ref for the next run".

### INV-BH6: a red check's reasons name the finding, never the checking machinery, and only in the verified branch

**Guarantee.** `checkFailureReasons`' verified branch returns the headline plus only the clipped-tail
lines that describe the finding: `checkingMachinery` drops the runner's framing lines (any `at …`
frame, node:test's `ℹ` counters, its `✖ failing tests:` header and `test at <file>:<line>` marker),
node:assert's mechanics keys (`generatedMessage: true,`, `code: 'ERR_ASSERTION',`, `operator: '…',`,
`diff: '…'`) with the bare `{`/`}` bracketing its dump, and scripts/lint-changed.mjs's no-finding
status lines (`lint: clean`, `lint: N changed file(s)`, `lint: the whole tree`, `lint: no changed
file to lint`). An assertion's `actual:`/`expected:` diff, a compiler error, eslint's own report
lines and its `lint: failed` status all survive, as does a compared object whose own field happens
to be named `code` or `diff`. The unverified branch filters nothing: its lines are the report of
the check itself. The guarantee exists because those lines become the author's numbered objections
(INV-BH4's persistence counts included): one failing `deepStrictEqual` under `test:gate` printed 11
objections, 8 of them machinery no diff could change, and the chain ended on them (BUGS.md
2026-11-22). `clipBuildTail`'s tail, which the red-main heal note prints whole, is untouched — the
filter is on the reasons, not the recorded output.

**Binds.** `src/build/build-check-report.ts` (`checkFailureReasons`, `checkingMachinery`,
`FRAMING_LINE`, `ASSERTION_MECHANICS_KEY`, `LINT_STATUS_LINE`), `src/review/review-precheck.ts`,
`scripts/lint-changed.mjs` (its status wording).

**Pinned by.** `test/build-check-report.test.ts` — "a red check's reasons name the finding, not
node:assert's dump, the runner's frames or the lint status", "a red check's reasons keep eslint's
failure status and a diff line that reuses its key words", "a red check's unverified reasons keep
the machinery lines that carry the diagnosis", "a red check's reasons lead with the headline and
drop the framing lines with it" and "a tail that is all framing still names its first line as the
headline"; `test/review-precheck-verdict.test.ts` — "gate pre-check names the failing assertion,
not the stack frame the tail opens on".

## Staging self-check: each git-level finding stops at its cap, and a check that cannot run adds nothing

### INV-BK1: a finding names at most ten paths, files or hits, and a change emits at most ten stale-reference findings

**Guarantee.** A missing-path or lost-final-newline finding names at most 10 paths or files and
counts the rest as ` (+N more)`. A stale-reference finding lists at most 10 `file:line` hits. A
change emits at most 10 stale-reference findings, however many referenced paths it deletes.

**Binds.** `src/stage/stage-path-checks.ts` (`gitLevelFindings`, `MAX_MISSING_PATHS`),
`src/stage/stage-checks-shared.ts` (`cappedList`, `MAX_STALE_PATHS`, `MAX_STALE_HITS`) and
`src/stage/stage-prose-checks.ts` (`MAX_NEWLINE_FILES`).

**Pinned by.** `test/stage-path-caps.test.ts` — "a missing-path finding names the first ten paths
and counts the rest", "a lost-final-newline finding names the first ten files and counts the
rest", "a change deleting more referenced paths than the cap reports only the cap's worth" and
"one stale reference lists at most ten of its hits".

### INV-BK2: the git-level checks are best-effort, and the index is restored

**Guarantee.** A failed git command adds no finding and does not throw.
`gitLevelFindings` resets the index to HEAD in `finally`, so the run's change detection still sees
the worktree.

**Binds.** `src/stage/stage-path-checks.ts` (`gitLevelFindings`); `src/stage/stage-check.ts`
(`stageCheckFindings`, its `.catch(() => [])`).

**Pinned by.** `test/stage-check.test.ts` — "a git failure yields no findings instead of
throwing", "the git-level check leaves the index clean, so change detection still sees the
worktree" and "a clean change yields no findings".

### INV-BK3: a change whose own RISK or VERIFIED declares it incomplete or the suite red is never queued

**Guarantee.** A RISK or VERIFIED line that says "not complete", "incomplete", "not suite-green",
"leaves the suite red", or "the suite is/stays red" (case-insensitive) adds one self-check finding
that quotes the phrase, so the fix-up turn runs. A line that blames main's known-red tests
("main already fails", "known red"), states a conditional risk, or retracts the declaration it
quotes — carries a retraction marker ("no longer", "was red"/"were red", "green now", "exit 0",
case-insensitive) — does not fire, so a fix-up reply that closed the finding while naming its
phrase is not read as still declaring it (BUGS.md 2026-12-15). The exemption is per line: a
retraction on one line never masks a declaration on the other. When the declaration survives the
turn, the worktree is reset to main, the findings are routed as INV-BK4 says, and the run ends
`no_change` flagged `selfCheckReverted`; nothing is pinned or queued. A line the fix-up reply
leaves out keeps its authored text for this check.

**Binds.** `src/stage/stage-declared-red.ts` (`declaredRedPhrase`) and `src/run/run-stage.ts`
(`runStageSelfCheck`, `applyStageFixUp`).

**Pinned by.** `test/stage-declared-red.test.ts` — "a RISK line that declares the change incomplete
or the suite red is detected", "a line that blames main's known-red tests does not fire the
detector", "a conditional risk does not fire the detector" and "a fix-up reply that retracts the
declaration while quoting its phrase does not fire"; `test/run-stage.test.ts` — "a declared-red
change whose fix-up reply still declares red is reverted, not queued", "a declared-red change
whose fix-up reply retracts the declaration while quoting its phrase is queued" and "a VERIFIED
line the fix-up reply leaves out still stands as authored".

### INV-BK4: a reverted change's findings go back to its plan, or to BUGS.md only when they recur

**Guarantee.** When the self-check reverts a run's whole change, its findings never become one
BUGS.md entry each. Every stage finding describes the reverted change, not main. If the run
claimed a PLANS.md plan that is still in `## Planned`, the plan gets a plan-defect
**Needs review …** note quoting at most three findings, committed on main, so the plan role
rewrites or splits it. Nothing is filed in BUGS.md. Otherwise each finding is recorded in
`.tumwater/state/self-check-reverts.json`, which matches findings with line numbers and
whitespace ignored, over 30 days and at most 200 records. A first revert files nothing. When
findings already reverted an earlier change, they get one BUGS.md entry for the run, which names
every revert. A later revert on the same first finding reuses that open entry. A failed hold,
ledger write or filing warns and never throws.

**Binds.** `src/run/run-stage.ts` (`routeRevertedFindings`); `src/run/self-check-reverts.ts`
(`recordRevertedFindings`, `revertKey`); `src/runner/runner-revision.ts` (`holdPlannedEntry`).

**Pinned by.** `test/run-stage.test.ts` — "a first reverted finding outside a plan files nothing
and records the revert", "a finding that reverts a second change files one BUGS.md entry naming
both runs", "a third revert on the same finding reuses its filed entry", "several findings
recurring in one run file one entry, not one per finding", "a reverted run that worked a plan
hands the plan back to the plan role and files no bug" and "a reverted run whose claimed plan is
gone falls back to the revert ledger"; `test/self-check-reverts.test.ts`.

## Run timing: a drain sample counts only a run's own work, and a restart's hand-off waits on every merge task for at most two windows

### INV-BL1: a run's drain sample is its own work

**Guarantee.** A run's drain sample is null when the run never started (the signal had already
aborted, or `held()` was true when the permit was granted), when it ended `aborted`/`user_aborted`,
or when it ended `no_change`/`skipped`. Otherwise it is the time from the permit grant to the end
of the run, and the permit is released on every path, including a throw. `p75RunDurationMs` is null
below `DRAIN_P75_MIN_SAMPLES` (10) samples.

**Binds.** `src/run/run-timing.ts` (`runTimedRoleRun`, `p75RunDurationMs`).

**Pinned by.** `test/orchestrator.e2e.test.ts` — "runTimedRoleRun measures the run, not its
semaphore queue wait" (the clock starts at the permit grant); `test/orchestrator-seams.test.ts` —
"runTimedRoleRun returns the run's
wall-clock duration measured by the now seam", "runTimedRoleRun skips an already-aborted run but
still releases its permit", "runTimedRoleRun returns null for an aborted run outcome so it cannot
drag the p75 window", "runTimedRoleRun returns null for a run that ended without work so the window
is not sized to re-checks", "runTimedRoleRun releases its permit when the run throws",
"p75RunDurationMs: null below the sample floor, then the p75 of the samples" and "a waiter parked
before a restart hold is turned away at its permit, which it hands on unused".

### INV-BL2: a restart's hand-off waits on every merge task for at most two windows

**Guarantee.** An operator stop waits for the runs and every merge task without a bound and never
aborts. A restart folds every in-flight task — the gate-then-merge task, a post-merge review's
record, and the reviewer-fix landing a `fixed` verdict's settle started — into one hand-off that
names all of their roles. A post-merge review is a run of its author's runner (plans/review-as-run.md
part 2c), so it waits or aborts at a restart as any run does: the hand-off's window covers it and
the caller's internal stop ends it at the deadline, and the run's abort path keeps its entry
queued with its session for the next attempt (INV-BT9). The merge hand-off gets one window, then an
abort, then one more window. After that it clears the merge marker and hands off without waiting on
the reserved runs.

**Binds.** `src/run/run-timing.ts` (`drainInFlightWork`,
`awaitMergeForHandoff`, `HANDOFF_MERGE_WINDOW_MS`).

**Pinned by.** `test/run-timing-edges.test.ts` — "a restart's hand-off waits for every merge task
and names all their roles", "a restart waits an in-flight review task inside its hand-off window
like any task" and "a wedged review task gets the hand-off window and the settle floor like any
task"; `test/run-timing.test.ts` — "drainInFlightWork on an operator stop
waits out runs and merges, announcing the merge", "drainInFlightWork on a restart with a merge
inside its window waits out the runs too" and "drainInFlightWork hands off without a wedged merge
and without waiting on reserved runs"; `test/orchestrator-seams.test.ts` — "awaitMergeForHandoff
announces the wait and lets a merge that finishes in time complete", "awaitMergeForHandoff aborts a
merge past its window and waits for it to stop" and "awaitMergeForHandoff hands off without a
merge still running after the abort, clearing its marker".

### INV-BL3: an events feed that cannot be written never shortens the shutdown drain or makes it reject

**Guarantee.** The announcements `drainInFlightWork` and `awaitMergeForHandoff` write to the events
feed are best-effort. When the feed cannot be written, an operator stop still waits out the merge,
a restart's hand-off still aborts past its window, and the drain resolves instead of rejecting.

**Binds.** `src/run/run-timing.ts` (`drainInFlightWork`, `awaitMergeForHandoff`).

**Pinned by.** `test/run-timing-edges.test.ts` — "an operator stop with an unwritable events feed
still waits out the merge before it returns" and "a restart's hand-off with an unwritable events
feed still aborts past its window and resolves".

## Git diff paths: a tree diff tells an unreadable answer from an empty one, lists both ends of a move, and decodes every name

### INV-BM1: a tree diff is null when git fails, `[]` when the trees match, and lists both ends of a move

**Guarantee.** `treeDiffFiles` returns null when git fails (an unknown commit) and `[]` for
identical trees. It passes `--no-renames`, so a file moved from `src/` to `docs/` lists both its
old and its new path. `exemptTreeDelta` treats null as not exempt, so an unreadable diff is never
review-exempt and a code-to-docs move never reads as a docs-only delta.

**Binds.** `src/git/git-diff.ts` (`treeDiffFiles`, `aheadOfMainFiles`).

**Pinned by.** `test/git-diff-paths.test.ts` — "treeDiffFiles is null for an unknown commit and
empty for identical trees" and "treeDiffFiles lists a moved file under both its old and its new
path".

### INV-BM2: path lists hold decoded real paths, and the ahead range is three-dot

**Guarantee.** `aheadOfMainFiles` and `treeDiffFiles` hand back decoded paths: `héllo.md` is not
`"h\303\251llo.md"`. `aheadOfMainFiles` diffs from the branch's fork point (three-dot), so files
only main gained are left out.

**Binds.** `src/git/git-diff.ts` (`aheadOfMainFiles`, `treeDiffFiles`, `unquotePorcelainPath`).

**Pinned by.** `test/git-diff-paths.test.ts` — "treeDiffFiles and aheadOfMainFiles decode a
non-ASCII name to its real path"; `test/git-diff.test.ts` — "aheadOfMainFiles omits files only
main gained after the branch forked (three-dot range)" and "unquotePorcelainPath keeps malformed
and unrecognized escapes as-is".

### INV-BM3: a capped `aheadOfMainDiff` stays within its budget on two git calls

**Guarantee.** An `aheadOfMainDiff` over `maxBytes` is a truncation note, then `--stat`, then the
largest files' whole sections while they fit, and it never exceeds `maxBytes`. It takes two git
calls, not one per file.

**Binds.** `src/git/git-diff.ts` (`aheadOfMainDiff`).

**Pinned by.** `test/git-diff.test.ts` — "aheadOfMainDiff over the cap keeps --stat plus the
largest files within budget" and "aheadOfMainDiff over the cap spawns only two git calls, not one
per file".

### INV-BM4: the ahead-of-main reads throw when git fails, and only a view reads that as no change

**Guarantee.** `aheadOfMainFiles` and `aheadOfMainDiff` (its capped `--stat` read included) throw
when `git diff` fails. Read as empty, the file list was vacuously review-exempt, so the gate
skipped its reviewer, and the reviewer judged an empty
diff. `tumwater diff`'s role and overlap views catch the error and show no ahead-of-main change.

**Binds.** `src/git/git-diff.ts` (`aheadOfMainFiles`, `aheadOfMainDiff`); their deciding caller
`src/review/review.ts`;
the views in `src/change/change-data.ts` (`collectRoleChange`,
`collectChangeOverlaps`).

**Pinned by.** `test/git-diff.test.ts` — "aheadOfMainFiles and aheadOfMainDiff throw when git
cannot diff, rather than reporting no change" and "a capped aheadOfMainDiff throws when its --stat
read fails, rather than dropping the file list"; `test/change-data.test.ts` — "the change views
still answer when git cannot diff a role's branch".

## Fallback chain reasons: a moved tier names why the step before it cannot run, in a fixed order

### INV-BN1: only a moved tier with a pair gets a chain entry, and its reason is read in a fixed order

**Guarantee.** Only a tier the poll moved, with a non-null pair, gets an entry in the `chain`
block. Its reason comes from the position just before the active step (the previous step, or the
primary at step 0), checked in this order: demoted, step-cap, overage, cap. A
prior step the breaker has demoted reads "demoted" even when its step cap is also spent. A prior
step whose own daily cap is spent (spend at or over the cap) reads "step-cap". "overage" needs a
prior Claude step that has extra usage, which is a Claude step after a Claude primary, on an
account that refuses overage; a pi primary's first Claude step reads "cap".

**Binds.** `src/budget/budget-fallback-view.ts` (`chainInfo`, `fallbackServingPair`, `pairDailyCost`).

**Pinned by.** `test/budget-chain-info.test.ts` — "chainInfo names a demoted prior step, ahead of
its spent step cap", "chainInfo names a prior step whose own cap is spent as step-cap, back at
local midnight; under it the reason is cap", "chainInfo names overage only for an extra-usage
Claude step on an account that refuses it" and "chainInfo lists only moved tiers, and prices a step
only when it is priced".

### INV-BN2: a reason carries the time the position before it comes back, and a cap only for a priced capped step

**Guarantee.** `returnsAt` is the next local midnight for "step-cap" and "cap". "demoted" and
"overage" carry none (the window/reserve reasons are gone with part 5d/6). `spentUsd` and
`capUsd` appear only when the active step has its own cap and is priced.

**Binds.** `src/budget/budget-fallback-view.ts` (`chainInfo`).

**Pinned by.** `test/budget-chain-info.test.ts` — "chainInfo names a prior step whose own cap is
spent as step-cap, back at local midnight; under it the reason is cap" and "chainInfo lists only
moved tiers, and prices a step only when it is priced"; `test/budget-gates.test.ts` — "chain: at
the cap a priced tier lists its fallback step, a free primary stays unlisted";
`test/gate-polls.test.ts` — "pollTeamGates: fallback_switched is logged once per chain change and
orchestrator info carries chain".

## Orchestrator info: a publish writes once for a changed batch and never for an unchanged one, a failed write warns rather than throws, and a reader drops a wrong-shaped field

### INV-BO1: a publish stages every field, writes once when any changed and not at all otherwise

**Guarantee.** A publish stages every field of the batch, compares each by JSON serialization, writes
once when any changed and not at all otherwise, and a field published as `undefined` leaves the file.

**Binds.** `src/team/team-orchestrator-info.ts` (`publishInfoFields`, `assignInfoFieldIfChanged`).

**Pinned by.** `test/team-orchestrator-info-publish.test.ts` — "publishInfoFields writes every field of a
changed batch in one publish", "publishInfoFields leaves the file untouched when no field changed"
and "publishInfoFields removes a field published as undefined".

### INV-BO2: a publish never throws, and startup's write stays strict

**Guarantee.** A publish never throws: a failed write logs one `warning`, keeps the new value in
memory, and is not retried until the value changes again. Startup's `writeOrchestratorInfo` stays
strict and atomic.

**Binds.** `src/team/team-orchestrator-info.ts` (`publishInfoFields`, `writeOrchestratorInfoBestEffort`,
`writeOrchestratorInfo`).

**Pinned by.** `test/team-orchestrator-info-publish.test.ts` — "publishInfoFields warns instead of throwing
when the info file cannot be written"; `test/team-orchestrator-info.test.ts` — "writeOrchestratorInfo
leaves the previous file intact when a write is killed mid-flight".

### INV-BO3: a reader drops a foreign-shaped field and keeps the well-formed ones

**Guarantee.** `readOrchestratorInfo` returns null for a missing, torn or non-object file, and drops
each nested field whose shape is foreign while it keeps well-formed ones; `orchestratorAlive` is
false with no info.

**Binds.** `src/team/team-orchestrator-info.ts` (`readOrchestratorInfo`, `normalizeInfoFields`,
`orchestratorAlive`).

**Pinned by.** `test/team-orchestrator-info.test.ts` — "readOrchestratorInfo returns null for missing,
torn, and non-object files", "readOrchestratorInfo drops nested fields with a foreign shape and keeps
well-formed ones", "readOrchestratorInfo round-trips a well-formed providerHolds and drops foreign
entries" and "orchestratorAlive is false with no info and reflects pid liveness otherwise";
`test/gate-polls.test.ts` — "pollTeamGates publishes the measured disk state for observers".

## Session ledger: a write or trim never throws, a reader skips what is not a record, and pi continues only into the newest line's own session

### INV-BP1: recording never throws, and reading skips what is not a whole record

**Guarantee.** `recordSession` never throws and repairs a torn previous line before it appends;
`readSessions` skips torn, malformed and incomplete lines — including one whose `kind` is outside
the `PiRunKind` union (`"author"` | `"gate"`) the record type declares, and one whose `at` is a
non-finite number (JSON's `1e400` parses to Infinity).

**Binds.** `src/agent/session-ledger.ts` (`recordSession`, `readSessions`, `isSessionRecord`).

**Pinned by.** `test/session-ledger-prune.test.ts` — "recordSession into a path it cannot create
drops the record without throwing"; `test/session-ledger.test.ts` — "recordSession and readSessions
round-trip records, skipping malformed lines", "recordSession repairs a torn previous line so the
next record is not lost", "readSessions skips a line that parses but is not a complete record" and
"readSessions skips a line whose kind drifted off the run kinds" and "readSessions skips a line
whose at stamp parses to Infinity".

### INV-BP2: a resume continues only into a session of its own kind, agent and cwd

**Guarantee.** An id-selecting resume takes the newest record of its own kind, agent and cwd; pi's
`--continue` needs a session file and, with a ledger, the newest line overall to be its own; the
ledger never counts as a session file.

**Binds.** `src/agent/session-ledger.ts` (`latestSession`, `resumableSession`, `sessionResumable`,
`hasResumableSession`).

**Pinned by.** `test/session-ledger-prune.test.ts` — "hasResumableSession counts a backend session
file but never the ledger itself"; the `latestSession`, `resumableSession` and `sessionResumable`
tests in `test/session-ledger.test.ts`.

### INV-BP3: the retention trim never throws and leaves what it cannot rewrite as it was

**Guarantee.** The retention trim drops lines past the window or without a finite numeric stamp
(a typeof check would keep JSON's `1e400`, which parses to Infinity, forever), rewrites
only a ledger that changed, leaves an emptied ledger in place, and leaves a ledger it cannot rewrite
as it was, uncounted and without throwing. The OpenCode and Codex purges count only deletes that
exited 0; a missing or failing binary costs nothing but the count. A Codex delete that fails (or a
missing one) still has its rollout file unlinked under CODEX_HOME, so no expired session's rollout
outlives the window while that team home is in view. On an unavailable config no team home is in
view, so the purge acts on nothing — it never runs the inherited CODEX_HOME, and the operator's own
rollouts are left untouched (never unlinked). A Codex id that is not a thread UUID (a session name)
is never passed to the CLI, and an id whose rollout is already absent is not passed either: it is
counted handled, not deleted. One pass walks the Codex sessions tree once. Each handled id is
appended to the backend's resume record, so an interrupted pass's next run deletes none of them
again; the retention pass clears those records once the ledger lines are trimmed. An aborted pass
(`RetentionPruner.stop()` at shutdown) starts no further delete, kills each running one and leaves
its id unrecorded, so the next pass redoes it; the file passes do not run after an abort.

**Binds.** `src/agent/session-ledger.ts` (`pruneSessionLedgers`, `pruneOpencodeSessions`,
`pruneCodexSessions`) and `src/agent/codex/codex-rollout.ts` (`indexRollouts`).

**Pinned by.** `test/session-ledger-prune.test.ts` — "pruneSessionLedgers leaves a ledger it cannot
rewrite as it was and counts nothing for it", "pruneSessionLedgers does not rewrite a ledger with
nothing past the window", "pruneSessionLedgers empties a fully stale ledger in place and ages out a
non-numeric stamp", "pruneSessionLedgers ages out an Infinity stamp (JSON 1e400), which a typeof
check would keep", "pruneOpencodeSessions counts only deletes that succeeded and never throws",
"pruneCodexSessions deletes each expired codex session with --force and keeps the fresh one",
"pruneCodexSessions removes the rollout when the delete fails", "pruneCodexSessions spares a session
whose id was resumed fresh within the window", "pruneCodexSessions never passes a session name to
codex, and the line pass still trims it", "pruneCodexSessions skips codex delete for an expired id
whose rollout is already gone", "pruneCodexSessions walks the rollout tree once per pass, however
many ids are expired", "pruneCodexSessions resumes an interrupted pass without deleting an id it
already handled" and "pruneOpencodeSessions resumes an interrupted pass without deleting an id it
already handled"; `test/retention.test.ts` — "RetentionPruner: a codex id an interrupted pass
already handled is not deleted again, and the resume record is cleared", "RetentionPruner: stop()
kills the running codex deletes, resolves promptly, and clears the marker" and "RetentionPruner: a
stopped pass keeps the ids it handled, and a fresh pass does not delete them again";
`test/session-ledger.test.ts` — "pruneSessionLedgers drops lines past the window and keeps the recent
ones" and "pruneOpencodeSessions deletes expired opencode sessions and prunes old spill files".

## Session retention: the once-per-day gate, a re-prune on a window change, and a prune pass that never throws

### INV-BQ1: a prune is due for a positive window once a day, and startup prunes at once

**Guarantee.** A prune is due when the window is positive and a full day has passed since the last
prune or none has run; a window of 0 disables pruning; startup prunes at once.

**Binds.** `src/orchestrator/retention.ts` (`dueForPrune`, the `RetentionPruner` constructor).

**Pinned by.** `test/retention.test.ts` — "dueForPrune: the once-per-day gate with fake timestamps",
"RetentionPruner: construction runs the startup prune at a positive window" and "RetentionPruner:
retention 0 disables the startup prune".

### INV-BQ2: a window change re-prunes at once and logs one event per distinct value

**Guarantee.** A change in the live window logs one `retention_changed` per distinct value and
re-prunes at once, even inside the daily window.

**Binds.** `src/orchestrator/retention.ts` (`RetentionPruner.poll`).

**Pinned by.** `test/retention.test.ts` — "RetentionPruner: poll re-prunes immediately on a window
change and logs one event".

### INV-BQ3: the OpenCode and Codex purges read a ledger before the file pass can age it out

**Guarantee.** The OpenCode and Codex session purges run before the file pass, so an idle role's
ledger is read before its file ages out. The pass runs as one background task, so the constructor
and `poll()` return before its session deletes finish, and `poll()` starts no pass while one is in
flight.

**Binds.** `src/orchestrator/retention.ts` (`RetentionPruner.prune`, order of its passes, and
`RetentionPruner.startPrune`, the background task).

**Pinned by.** `test/retention.test.ts` — "RetentionPruner: an idle role's expired opencode session is
purged before its ledger ages out", "RetentionPruner: an idle role's expired codex session is
purged before its ledger ages out", "RetentionPruner: an unavailable config never unlinks
rollouts from the inherited CODEX_HOME", "RetentionPruner: the constructor returns before the
first delete finishes" and "RetentionPruner: a second poll while a pass is in flight starts no
second pass".

### INV-BQ4: a prune pass never throws

**Guarantee.** A prune pass never throws. An unwritable event feed costs only its warnings, and an
OpenCode DB directory that cannot be created costs only the OpenCode session deletes.

**Binds.** `src/orchestrator/retention.ts` (`RetentionPruner.prune`) and `warnEventBestEffort`.

**Pinned by.** `test/retention.test.ts` — "RetentionPruner: a window change and a prune survive an
unwritable events feed" and "RetentionPruner: an OpenCode DB dir that cannot be created skips the
session deletes and still prunes the rest".

### INV-BQ5: salvaged workspace patches age out on the session window

**Guarantee.** A prune pass deletes salvaged slot patches older than the window, both those waiting
for a role's next run and those kept for the operator, and warns with the count when it deleted any.

**Binds.** `src/orchestrator/retention.ts` (`RetentionPruner.prune`) and `src/paths.ts`
(`salvageDir`, `salvagePendingDir`).

**Pinned by.** `test/retention.test.ts` — "RetentionPruner: salvaged workspace patches past the
window are pruned, waiting or kept".

### INV-BQ6: a prune pass publishes its progress marker and always removes it

**Guarantee.** While a prune pass runs, `.tumwater/state/maintenance.json` names the writing
process, the task, the backend it is in, and a `done`/`total` pair whose `total` is known before
the delete loop starts; `done` never runs ahead of the pass nor lags further than the write
throttle allows. The marker is gone once the pass ends, including when a half throws.

**Binds.** `src/orchestrator/retention.ts` (`SessionPruneMarker`, `RetentionPruner.prune`) and
`src/paths.ts` (`maintenancePath`).

**Pinned by.** `test/retention.test.ts` — "RetentionPruner: the prune pass publishes
maintenance.json while it deletes and removes it after" and "RetentionPruner: a throw part-way
through the pass still removes the marker".

### INV-BQ7: each prune half that reports progress logs a maintenance_start/maintenance_done pair

**Guarantee.** A half of a prune pass that reports progress per id — today the Codex and OpenCode
session halves — logs one `maintenance_start` (with its task, backend and total) and one
`maintenance_done` (with what it handled and its span); a pass with nothing to handle logs
neither, and both names stay out of the legacy-event table. The file, ledger-line and salvage half
has no per-id reporter, so it logs neither name: `backend: "files"` reaches a reader only through
the marker (INV-BQ6), never through this pair.

**Binds.** `src/orchestrator/retention.ts` (`SessionPruneMarker.onProgress` and `endHalf`) and
`src/agent/session-ledger.ts` (the `onProgress` option in `pruneCodexSessions` and
`pruneOpencodeSessions`).

**Pinned by.** `test/retention.test.ts` — "RetentionPruner: a prune with work logs one
maintenance_start and one maintenance_done for that half, and a prune with none logs neither";
`test/event-legacy.test.ts` — "the session-cleanup pair is a current name, not a legacy rewrite".

### INV-BQ8: the snapshot shows a prune marker only while the live orchestrator wrote it

**Guarantee.** The status snapshot's `maintenance` field is the marker of INV-BQ6, read fresh each
poll, and present only when its `pid` is the live orchestrator's pid: no marker, a marker another
pid wrote (a SIGKILLed orchestrator never removes its own), or no live orchestrator reads as
absent. Its `etaMs` is `(updatedAt − halfStartedAt) / done × (total − done)` — the current half's
rate, since `done`/`total` reset each half — and is absent below ten deletes. While it is present, the team alert leads the status alerts in blue, titled `Cleaning up expired sessions in the background`; no role row is held by it, so every row keeps the phase it shows without the marker.

**Binds.** `src/status/status-data.ts` (`maintenanceForPoll`), `src/ui/team-alert-status.ts`
(`pushMaintenanceAlert`) and `src/ui/status-model.ts` (`roleRowCells`, which no longer reads the marker).

**Pinned by.** `test/status-data.test.ts` — "maintenanceForPoll reads the marker only for the live
orchestrator's pid" and "the maintenance ETA is linear over the progress so far, and absent below
ten deletes"; `test/team-alert-status.test.ts` — "a session-prune pass raises a blue banner that
leads the status alerts"; `test/status-model.test.ts` — "a session-prune marker leaves each row's
phase unchanged".

### INV-BQ9: a stalled poll loop shows an amber alert only while no prune pass explains it

**Guarantee.** The orchestrator stamps `{ pid, lastPollAt }` into `.tumwater/state/heartbeat.json`
(`heartbeatPath`) at the top of each poll. The status snapshot's `pollStalled` is set only when the
live orchestrator's pid wrote the heartbeat, its last stamp is more than `POLL_STALL_MS` old, and no
maintenance marker stands (INV-BQ8). No heartbeat file, a dead pid, or another pid's heartbeat
reads as absent. While it is set, the team alert is amber, carries no action, and names the last
stamp.

**Binds.** `src/status/status-data.ts` (`pollStallForPoll`, `POLL_STALL_MS`),
`src/ui/team-alert-status.ts` (`pushPollStallAlert`) and `src/orchestrator/orchestrator-poll.ts`
(`stampHeartbeat`).

**Pinned by.** `test/status-data.test.ts` — "a live orchestrator's heartbeat four minutes old, with
no marker, reads as stalled" and "a heartbeat one minute old is fresh, not stalled";
`test/team-alert-status.test.ts` — "a stalled poll loop raises an amber alert naming the threshold
and the last stamp".

## Runner state in the poll loop: a failed save costs only that save

### INV-BR1: a skip-reason or claim-release save that fails warns and the poll goes on

**Guarantee.** A skip-reason or claim-release save that fails logs one warning under the role's id,
and the poll goes on with the in-memory state; the next successful save writes it.

**Binds.** `src/runner/runner-state.ts` (`saveRunnerStateBestEffort`),
`src/scheduling/scope.ts` (`noteSkip`),
`src/scheduling/skip.ts` (the skip path's `noteSkip` calls),
`src/orchestrator/orchestrator-scheduling.ts` (`pollRunnerReasons`) and
`src/scheduling/admit.ts` (`admitRunner`'s skip paths).

**Pinned by.** `test/orchestrator-scheduling.test.ts` — "a skip reason that cannot be saved warns and
leaves the poll running" and "a claim release that cannot be saved warns and leaves the poll running";
the saves still land when the disk is fine: "a released claim is saved to disk before the runner runs
again" and "a sibling held by an unclaimed mid-entry runner records claim-hold, cleared once admitted".

### INV-BR2: a dead run's persisted running marker heals on disk when its role's runner is constructed

**Guarantee.** When a RoleRunner is constructed and the state file it loaded holds `running: true`,
the constructor clears `running` and `parkedSince` in memory, sets `resumePending` for a non-director
role whose clock says the run died mid-run (a start newer than the last end), and persists the healed
state best-effort — a failed save warns once and construction goes on. Construction is the one point
that knows the flag is dead: every RoleRunner site builds only when the process holds no runner for
that role (the orchestrator's startup, config-live's syncRunners, merge-author's resolveAuthor), and
the repo-wide team lease keeps one orchestrator per repository, so no live run can own the file there.
Observers that read the state files — `reviewingRuns`, the derivation the Post-merge reviews card and
`tumwater reviews` annotate with the in-flight review — therefore never name a run the previous process
died in, however long the role waits without running again (paused, disabled, or a CLI read after the
crash). A construction over a state with no dead-run marker writes nothing.

**Binds.** `src/runner/runner.ts` (the RoleRunner constructor), `src/runner/runner-state.ts`
(`saveRunnerStateBestEffort`), `src/runner/runner-state-load.ts` (`reviewingRuns`).

**Pinned by.** `test/runner-state.test.ts` — "a run the previous process died in leaves no reviewing
marker on disk after construction", "an ended run's leftover running reservation heals on disk
without a resume" and "constructing a runner over a state with no dead-run marker writes nothing to
disk".

## Post-merge reviews: post-review.json never throws out of the merge drain, and a commit is never reviewed over a diff git could not produce

### INV-BT1: a torn post-review.json entry is dropped

**Guarantee.** An entry that is not an object with a string commit, role and summary is dropped, as
is one whose `rejected` is not an array. The next write leaves it out.

**Binds.** `src/review/post-merge-review.ts` (`readPostReviews`).

**Pinned by.** `test/post-merge-review.test.ts` — "a torn post-review.json entry is dropped and the
well-formed one is still reviewed".

### INV-BT2: a failed post-review.json write warns and never throws

**Guarantee.** A failed post-review.json write warns under `tumwater` and never throws, so a
rejection's settle leaves the entry for the next poll instead of wedging the pipeline and no
revert starts.

**Binds.** `src/review/post-merge-review.ts` (`writePostReviews`, `addPostReview`,
`settlePostReview`).

**Pinned by.** `test/post-merge-review.test.ts` — "a failed post-review.json write on a rejection
warns and does not wedge the pipeline".

### INV-BT3: a commit whose diff git cannot produce fails its review, and a git that could not start counts nothing

**Guarantee.** `reviewMergedCommit` reads `git diff C^ C` with `git`, so a diff git fails to
produce is a `failed` outcome with no reviewer run, never a review of an empty diff. A git that
could not start (`gitCouldNotStart`) rethrows, and the drain's catch leaves the entry as it was for
the next poll instead of counting a failed run toward `POST_REVIEW_FAILURE_LIMIT`.

**Binds.** `src/review/post-merge-review.ts` (`reviewMergedCommit`).

**Pinned by.** `test/post-merge-review.test.ts` — "a merged commit whose diff git cannot produce
fails its review, never approving an empty diff" and "a post-merge review git could not start keeps
its entry without counting a failed run".

### INV-BT4: an accepted post-merge review is removed without a review run, rejected or pending alike

**Guarantee.** `acceptPostReview` removes only the named FIFO entry (resolved by position against
`readPostReviews`, the same list `tumwater reviews` numbers), leaves every other entry in order, and
logs one `warning` under the entry's role. An out-of-range position writes nothing and reports the
current depth. An entry carrying `rejected` is accepted like any pending one — its rejection stays
recorded on main (Forward, never back), so there is no revert to skip. The sha-addressed `acceptPostReviewBySha` removes
only the entry whose commit matches and reports `{ status: "gone" }` (writing nothing) when none
matches, so the dashboard's Accept and the CLI's `--accept <n>` share one removal and can never
drift on what accepting means. A failed store write warns and never throws (INV-BT2's write path),
so neither accept variant can throw out of its command.

**Binds.** `src/review/post-merge-review-accept.ts` (`acceptPostReview`, `acceptPostReviewBySha`).

**Pinned by.** `test/post-merge-review-accept.test.ts`, `test/gui-post-review-accept.test.ts`.

### INV-BT5: a post-merge review that ended on a transient provider failure is never counted, dropped, or filed

**Guarantee.** A review run that ended on a transient provider failure (`transientRateLimit`,
`transientBackend`, `transientServerTimeout`, `transientPiCrash`) carries the
`infrastructure` flag in its `failed` outcome. The settle keeps the entry queued — without
incrementing its `failures` count, without dropping it at `POST_REVIEW_FAILURE_LIMIT`, and without
filing a `BUGS.md` entry — so a multi-hour provider quota wall never generates one fake product
bug per merged commit (BUGS.md 2026-11-09: 821 entries over 20 minutes). The entry stays in the
post-review queue where a later successful review settles it, and the failed run's detail rides it
as `lastFailure`. The retry's brake is the reviewer's team hold, not a per-entry clock
(plans/review-as-run.md part 5): the failed review run is a run of the author's runner, so its own
fold stamps the runner's rate-limit / backend-failure observation (INV-BT7), the team hold trips on
it and parks the review runs while it stands (INV-BT6), and the entry itself carries no deadline —
`parsePostReview` drops the retired per-entry backoff fields an older
file may carry, so the next write leaves them out.
A plain content failure keeps the today retry (counted, limit-braked).

**Binds.** `src/review/post-merge-review.ts` (`reviewMergedCommit`, the `infrastructure` flag on
the `failed` outcome, `parsePostReview`'s parse tolerance),
`src/review/post-merge-review-settle.ts` (`settlePostReviewOutcome`'s `infrastructure` arm), and
`src/orchestrator/orchestrator-launch.ts` (`launchOneReview`, the review run the settle keeps the
entry queued for).

**Pinned by.** `test/post-merge-review.test.ts` — "a post-merge review that ended on a transient
provider failure keeps its entry without counting or filing (regression, BUGS.md 2026-11-09)",
"a transient-failed review is re-offered on the next poll: the reviewer's hold is the brake, not a
per-entry clock", and "an older queue file's retired backoff fields read as absent and leave on
the next write".

### INV-BT6: a post-merge review that ended on a transient provider failure is not re-run while the reviewer's hold stands

**Guarantee.** The reviewer's team hold is the review's one backoff (plans/review-as-run.md
part 5, which retired the per-entry backoff clock): the scheduling pass offers owed reviews only while reviews are not held
(`reviewHeldNow` — the reviewer's provider hold, its model-load pair hold, or the reviewer pair's
model check; the failed review run's own fold is what stamps those holds, INV-BT7), so a review
that ended on the wall is not re-run on the next poll while the hold stands — and while it stands
no other entry's review runs either, the hold parking every review run, not just the wall-fed
one. Once the hold lifts, the entry — uncounted, its `failures` unchanged — is offered again on
the next poll, and so is every other one. The selection itself reads no clock: `unreviewed` gates only on
the verdict arms, and `parsePostReview` drops the retired deadline fields an older file may carry,
so no entry holds itself out of the selection on a deadline of its own.

**Binds.** `src/scheduling/scope.ts` (`owedReviewMap`'s owed-review selection and its
`reviewsHeld` gate), `src/orchestrator/orchestrator-poll.ts` (`reviewHeldNow`, the reviewer-seam
hold read), `src/review/post-merge-review.ts` (`unreviewed`, `parsePostReview`), and the fold that
stamps the hold (`src/runner/runner-pi.ts`, `foldFinalGateRun` — INV-BT7).

**Pinned by.** `test/orchestrator-scheduling.test.ts` — "a transient-failed review is not re-run
while the reviewer hold is on and runs again once it lifts, uncounted"; `test/post-merge-review.test.ts`
— "an older queue file's retired backoff fields read as absent and leave on the next write".

### INV-BT7: a post-merge review's final run is folded into the author's usage and failure stamps

**Guarantee.** The review-run arm (`reviewRunBody`, src/runner/runner-run.ts — the arm a review
run starts on, part 2d) folds the reviewer's final run into the authoring role exactly
once, through `foldFinalGateRun` (src/runner/runner-pi.ts) calling the author's `foldMergeUsage`
on the run's own seam — the reviewer seam the run actually executed on (`seamHoldKey` /
`seamPairName` of the run's `config`) — the same fold the pre-merge gate applies to its final
reviewer run (merge-core's `reviewPinnedChange` folds `gate.run`).
`runGatePi` folds only a RETRIED first attempt, never the final run, so the final run is folded
once, not twice. Without this fold a post-merge review's cost and tokens never reach the
authoring role's counters (so `maxDailyCostUsd` and the daily report undercount review spend),
and its 429 / backend-failure stamps (`lastRateLimit` / `lastBackendFailure`) never write, so a
quota wall on the reviewer never feeds the team failure hold (BUGS.md 2026-11-16) — and that hold
is the review's one retry brake since the per-entry backoff retired (INV-BT6, plans/review-as-run.md
part 5).

**Binds.** `src/runner/runner-pi.ts` (`foldFinalGateRun`, the fold's one home), whose caller folds
the final run returned by `reviewMergedCommit`'s single `runGatePi` call:
`src/runner/runner-run.ts` (`reviewRunBody`, the review-run arm the launch pass starts owed reviews
on, part 2d, so the pipeline itself never wraps the reviewer's run).

**Pinned by.** `test/post-merge-review.test.ts` — "a post-merge review's final run is folded into
the author's usage and failure stamps (regression, BUGS.md 2026-11-16)".

### INV-BT8: a reviewer's fix withheld by its own pre-check keeps the review open and keeps the finding

**Guarantee.** When the reviewer's repair of a rejected post-merge commit fails its gate check
before it may land, the harness withholds the fix from main and the reviewed entry stays
**open**: the repair lands as an ordinary merge-drain pin (plans/review-as-run.md part 3), the
ordinary pre-merge gate (`reviewQueuedChange` over the synced fix pin) is the check that
withholds it, and the drain's reviewer-fix settle (`settleReviewFixOutcome`) records one failed
review run (`failures`, `lastFailure` = the gate's reason) and keeps the reviewer's finding in
`PostReview.finding`, never the terminal `rejected` settle. A settled entry is terminal, so the
old settle made a lint line the review's last word — the finding, the only thing worth acting on,
was overwritten, and a repair one mechanical rewrap would fix was abandoned after one attempt.
The withholding is also final for the pin: the gate's rejection discards the review-fix ref (the
ordinary path's terminal discard over the request's `pinRef`), `fixed` clears, and the entry is
reviewable again — a fresh review run tries again. The failed-run count is the brake: at
`POST_REVIEW_FAILURE_LIMIT` the entry is dropped and filed to BUGS.md naming both the finding and
the withholding reason, and the ref is deleted so a withheld commit pins nothing forever. The
gate's rejection sets NO rejected ref and no revision round on the author: the rejected bytes are
the reviewer's own repair, not the author's change to revise — the review entry's fresh retry is
the path (`applyGateVerdictBookkeeping` and the resolution recheck skip the revision bookkeeping
when the request carries a `pinRef`). `finding` survives the JSON round trip (a
non-empty string array is parsed and copied on read) and is searchable in
`postReviewMatchesGrep` and printed by `renderPostReviewDetail`, so an operator can read what the
reviewer found. The kept finding is also named on every scannable observer of the queue —
`postReviewFindingNote` appends a `[reviewer's finding — <first> (+N more)]` bracket to
`renderPostReviews`' list line and `postReviewsHtml`'s dashboard card row prints the same bytes —
and only on a still-open `failing` row: a `rejected` row already prints those reasons in its own
bracket, and a `fixed` row can carry a stale `finding` that the merged settle spread along with
`...current`, so neither may reprint an objection its landed repair answered.

The withholding's **event** reads the same way as its entry. The merged-tree check's withholding
(`checkReviewFixMergedTree`, INV-BT10) logs a `review_rejected` whose `head` stays the *reviewed*
commit (not the reviewer's own fix sha — the one on main a reader can act on), carries the
reviewer's `finding`, and stamps `withheldFix: <the merged head sha>` as its discriminator (read
only through `eventWithheldFix`), with `reasons` staying the check's own lines and
`afterMerge: true`. The ordinary gate's own rejection event (review.ts's reject path) names the
fix's head and carries no `afterMerge`, so it is not a post-merge rejection of the author either.
Every observer of the post-merge-rejection class excludes both shapes — the digest's
`postMergeRejections` count and its never-re-reviewed footer, the doctor's `post-merge churn` row
(`postMergeRejectionCounts`), and the usage report's `postMergeRejectionsByRole` — because the
review is still open and re-runs, and the reasons name REVIEWER-authored bytes, so counting them
charged the author with the reviewer's own lint slip and reported a failing-but-open review as a
settled one (BUGS.md 2026-11-22). The digest clusters the withheld event under its own
`reviewer fix withheld:` line naming the finding, and the event feed renders it as a withheld fix
whose review stays open, never as `review rejected`.

**Binds.** `src/merge/merge-review-fix.ts` (`settleReviewFixOutcome`'s withheld arm and
`checkReviewFixMergedTree`'s reject callback), `src/merge/merge-core.ts` (`reviewPinnedChange`'s
discardPin over the request's `pinRef`, `applyGateVerdictBookkeeping` and the resolution recheck
skipping the revision bookkeeping for a reviewer-fix pin), `src/review/post-merge-review.ts`
(`PostReview.finding`, `parsePostReview`, `postMergeRejectionCounts`),
`src/review/post-merge-review-render.ts`, `src/ui/gui/gui-client-pending-table.ts`
(`postReviewFindingNote`'s browser twin), `src/events/event-read.ts` (`eventWithheldFix`),
`src/events/event-format-review.ts`, `src/failure/failure-data.ts` (`rejectionSection` /
`rejectionClusterMessage`), `src/report/report-usage-fold.ts` (`foldReviewRejected`).

**Pinned by.** `test/post-merge-review.test.ts` — "a reviewer's fix that fails its pre-check is
withheld from main (BUGS.md 2026-11-04)", "a withheld fix at the failure limit files both the
reviewer's finding and the pre-check's reason"; `test/post-merge-review-render.test.ts` —
"postReviewMatchesGrep finds the text in every searched field, case-insensitively",
"renderPostReviewDetail adds each optional block only when its field is present",
"postReviewFindingNote names a kept finding only on a still-failing entry",
"the list names a withheld fix's kept finding after the status bracket";
`test/gui-client-pending.test.ts` — "the Post-merge reviews card names a withheld fix's kept
finding"; `test/cli-reviews.test.ts` — "reviews names a withheld fix's kept finding on the list and
carries it unchanged in --json"; the same event
shape's readers — `test/failure-render.test.ts` — "a withheld reviewer fix is not counted as a
post-merge rejection of the author"; `test/doctor-checks.test.ts` — "checkPostMergeChurn warns on a
day's post-merge rejection burst and stays quiet below the bar"; `test/report-usage-fold.test.ts` —
"review_rejected: one rejection per role, the post-merge subset, a duration when one ran";
`test/event-format.test.ts` — "formatEvent names the after-merge tier on the review lines".

### INV-BT9: an aborted post-merge review keeps its entry queued with its session marked for resume

**Guarantee.** When a post-merge review's run ends on an abort — an operator stop, a restart's
stop, or `tumwater abort --role` — `settlePostReviewOutcome` settles nothing about the verdict, but
it does rewrite the still-unreviewed entry with `resume: true`, so the next attempt continues the
aborted run's session (`continueSession`) instead of starting a fresh one. The entry stays queued
and counts no failed run, exactly as before. An entry settled during the run (`tumwater
review --accept`, INV-BT4) is left settled: the resume write only touches an entry that is still
unreviewed. Without the kept session, every restart threw away the review's whole progress: the
2026-11-21 review of `2c4b1ddb` was aborted 38 minutes in and its next attempt opened a fresh
session 3 seconds later (BUGS.md 2026-11-21).

**Binds.** `src/review/post-merge-review-settle.ts` (`settlePostReviewOutcome`'s abort arm) and
`src/runner/runner-run.ts` (`reviewRunBody`, which reads the run's abort flag at the point the
ladder read it and passes it to the settle — the run's signal carries the harness shutdown, a
restart's internal stop and `tumwater abort --role` alike), consumed by
`src/review/post-merge-review.ts` (`reviewMergedCommit`'s `continueSession`).

**Pinned by.** `test/post-merge-review-permit.test.ts` — "a restart's abort of a running
post-merge review keeps its entry and marks its session for resume", "an abort of a running
post-merge review leaves an entry accepted mid-run settled", and "a shutdown settles a
parked post-merge review at once, keeping its entry".

### INV-BT10: a reviewer's fix is checked on the tree that fast-forwards onto main, not only on the tree the reviewer wrote

**Guarantee.** Even after the gate's pre-check synced the fix pin onto main's tip (INV-DI1), that
check runs OUTSIDE the merge lock: main can still move between it and `mergeToMain`'s in-lock
rebase, and that rebase is a tree nobody authored or checked — git resolves a line BOTH sides
added without a conflict, keeping both copies. `mergeToMain` therefore offers the caller
a `verifyMergedTree(wt, mergedHead)` hook, awaited under the merge lock immediately after
`rebaseOntoMain` rewrote the head and BEFORE `ffMainToOrWhy` — and only when the rebase actually
rewrote it (`target !== preRebaseHead && mainBefore !== target`), so a fix landing on an unmoved
main pays no extra check. Returning false withholds the landing: main keeps its old tip and the
merge settles `merge_blocked`. The merge drain's reviewer-fix task answers that hook with
`checkReviewFixMergedTree` — `gateBuildPrecheck` over the post-rebase worktree (deterministic, no
model run, no reviewer budget) — forwarded by `mergeApprovedChangeIn` from
`MergerContext.verifyMergedTree`. On a `rejected` verdict it records the same shared shape INV-BT8
pins — the author's rejection carrying the finding, and a `review_rejected` event whose `head`
stays the reviewed commit and whose `withheldFix` names the MERGED head (the bytes that actually
failed) — and records the holding in the task's `MergedTreeHeld`, which tells
`settleReviewFixOutcome` to settle the entry open exactly once after the merge lock is released
(a drop-limit settle files a BUGS.md entry, which takes that same lock) and never through the
failed-merge arm: one attempt spends one failure, not two. A
`failed` verdict (sleep- or signal-killed check) makes no claim about the tree, so it withholds
the landing, counts nothing, and leaves the entry and its fix ref for the next poll's retry. The
synced pre-check stays as the cheap early withhold, outside the lock; this hook covers the window
between it and the in-lock rebase. An authored change's merge task does not pass the hook: its
sync-then-gate covers the tree the gate judged, and the same window between that sync and the
in-lock rebase remains there (BUGS-FIXED.md's "second face" note) — outside this invariant's
scope. The reviewer-fix path is where the gap bit: BUGS.md 2026-11-23, main's tip `1706a712`, a
duplicated import, TS2300, reached main unchecked on a tree no pre-check of the pinned tree could
see.

**Binds.** `src/merge/merge-to-main.ts` (`MergeContext.verifyMergedTree` and `tryMerge`'s gate
between `rebaseOntoMain` and `ffMainToOrWhy`), `src/merge/merge-core.ts`
(`MergerContext.verifyMergedTree`, `mergeApprovedChangeIn`'s forward), `src/merge/merge-review-fix.ts`
(`checkReviewFixMergedTree`, the task's `MergedTreeHeld` holding, `settleReviewFixOutcome`'s
tree-rejected arm).

**Pinned by.** `test/post-merge-review.test.ts` — "a fix whose rebase onto a main that moved
mid-precheck breaks the build is withheld (BUGS.md 2026-11-23)", "a merged-tree withholding at the
failure limit settles after the merge lock is released".

### INV-BT11: the post-merge queue keeps its newest 100 settled records and every pending entry

**Guarantee.** Each write of post-review.json keeps every pending entry and at most
POST_REVIEW_SETTLED_KEEP (100) settled records — `rejected` or `fixed` — the newest by file order, which
is recency because a settle or an add re-appends its entry. The older settled records leave the
file on that write. A commit whose record was pruned is never re-reviewed from the queue, since a
settled record is never re-selected; `tumwater reviews --requeue-dropped` only re-adds commits the
log names as dropped, and a dropped commit was pending, not settled.

**Binds.** `src/review/post-merge-review.ts` (`pruneSettledPostReviews`, `writePostReviews`,
`POST_REVIEW_SETTLED_KEEP`).

**Pinned by.** `test/post-merge-review.test.ts` — "the post-merge queue keeps the newest settled
records and every pending entry".

### INV-BT12: the post-review queue's read-modify-write takes the cross-process lock

**Guarantee.** `addPostReview` and `settlePostReview` run their read-and-rewrite of
post-review.json under one cross-process lock (`postReviewLockPath`, the mkdir-and-pid mutex of
quarantine.json's INV-BI6), so the orchestrator's drain and the separate `tumwater reviews
--accept` process (CLI, GUI) cannot interleave: an unguarded last-writer overwrite would drop one
side's update — an accepted or settled entry re-entering the queue for a second review, or a
just-merged commit's review being lost. A lock the queue cannot take within its budget warns
under INV-BT2's never-throws contract ("could not update post-review.json: …") and leaves the
file as it was, so the next poll retries.

**Binds.** `src/review/post-merge-review.ts` (`addPostReview`, `settlePostReview`),
`src/paths.ts` (`postReviewLockPath`).

**Pinned by.** `test/post-merge-review.test.ts` — "the queue's read-modify-write takes the
cross-process lock: a live holder's lock warns and writes nothing".

## Observer run ledgers: a failed ledger write never fails a run

### INV-BW1: a failed qa-coverage.json write warns and the run keeps its outcome

**Guarantee.** A `recordFlow` write failure in `stageRunMerge` or `resolveRunVerdict` warns once and
the run keeps its `queued` or `no_change` outcome, so a full disk or read-only `.tumwater` does not
count toward the role's error streak.

**Binds.** `src/run/run-stage.ts` (`stageRunMerge`), `src/run/run-verdict.ts` (`resolveRunVerdict`),
`src/observer/qa-coverage.ts` (`recordFlow`).

**Pinned by.** `test/run-stage.test.ts` — "a failed qa coverage write warns and the run still ends
queued" and "a qa flow record from the reply is written into the coverage file" (on the healthy path
the flow is still recorded); `test/run-verdict.test.ts` — "a failed qa coverage write warns and the
no_change run stands" and "a no_change run records its qa flow".

### INV-BW2: a failed ci-parity write warns and the run keeps its outcome

**Guarantee.** A `recordParity` write failure in `resolveRunVerdict` warns once and the run keeps
its `no_change` outcome, so a full disk or read-only `.tumwater` does not count toward the role's
error streak — the same degraded-bookkeeping policy as the qa coverage ledger (INV-BW1). A `ci` run
records its declared `CI:` coverage only on a success return, never on a cut-off run, so the parity
block cannot advance on a truncated reply. The staged path records nothing: a run that changed the
tree has not verified main (its work is not on main until the queued merge lands), so a rejected or
unlanded fix cannot leave a false `current` that makes the next ci run skip the full suite.

**Binds.** `src/run/run-verdict.ts` (`resolveRunVerdict`),
`src/observer/ci-parity.ts` (`recordParity`).

**Pinned by.** `test/run-verdict.test.ts` — "a no_change ci run with a CI line records its parity
coverage" and "a cut-off ci run's CI line records nothing"; `test/ci-parity.test.ts` — the
read/record/render and missing-or-malformed-degrades-to-no-data unit coverage. The staged path
records nothing is structurally guaranteed: `RunStageContext` (src/run/run-stage.ts) has no `ci`
field and `recordParity` has a single call site in `resolveRunVerdict`.

### INV-BW3: the qaCoverageStalled predicate is the one home of the qa stall decision

**Guarantee.** `qaCoverageStalled` (src/observer/qa-coverage.ts) is the single predicate deciding when
the `qa` observer's flow coverage has gone quiet, read by the doctor `qa coverage` warn
(`checkQaCoverage`) and by the status surfaces' poll reader (`qaCoverageForPoll`, feeding the
`QA: fresh`/`QA: stale` badge that `qaBadge` renders and `qaBadgeTone` colours), so the row, the
badge and the ledger cannot disagree on when a quiet qa is a problem. It is true only for a non-empty well-formed
ledger whose newest exercise is older than `QA_COVERAGE_STALE_MS`; an empty ledger — a missing
file, or a project that never ran qa — is not a stall, mirroring `ciParityStalled`'s rule for a
missing parity record.

**Binds.** `src/observer/qa-coverage.ts` (`newestExercise`, `qaCoverageStalled`,
`QA_COVERAGE_STALE_MS`), `src/doctor/doctor-activity-checks.ts` (`checkQaCoverage`),
`src/status/status-polls.ts` (`qaCoverageForPoll`), `src/ui/badges.ts` (`qaBadge`, `qaBadgeTone`).

**Pinned by.** `test/qa-coverage.test.ts` — the `newestExercise` cases (empty ledger null, greatest
`lastRunAt` wins whatever its insertion position, a tie keeps the first entry that reached it) and
the `qaCoverageStalled` cases (empty false, boundary
false, one past true, mixed fresh+old false, malformed-only reads empty); `test/doctor-checks.test.ts`
— "checkQaCoverage reads ok for a missing or fresh ledger and warns once stale past the window";
`test/status-polls.test.ts` — "qaCoverageForPoll reads the newest flow, reads none without a
ledger, and caches the ledger but not the verdict"; `test/status-header.test.ts` — "the status
header carries a QA badge only while a coverage ledger exists".

### INV-BW4: a failed remote-ci write warns and the run keeps its outcome; a cut-off run records nothing; both dismissal paths record

**Guarantee.** A `recordRemoteCi` write failure in `recordDismissedRemote` warns once (`remote CI
result not recorded`) and the run keeps its outcome, so a full disk or read-only `.tumwater` does
not count toward the role's error streak — the same degraded-bookkeeping policy as the ci-parity
ledger (INV-BW2). Unlike parity, the remote-CI record is filed on BOTH dismissal paths: the
no-change path records only when the run is not cut-off (`ctx.remote && !cutOff` in
`recordNoChangeBookkeeping`), and the changed path records whenever `ctx.remote` is set
(`recordStageRecords`). The record says what GitHub reported on a pushed sha, which a run's own
diff cannot make false, so a run that committed a fix for a remote red still advances the ledger —
stopping the next run from re-fixing the same remote red while the first fix waits to merge. A
cut-off run records nothing: truncation is not a verdict the run declared (the same guard the CI
line carries). The runner tags `remote.repo` only when the run's prompt carried the Remote CI
block, so a stray `REMOTE:` line in a block-less reply records nothing.

**Binds.** `src/run/run-dismiss.ts` (`recordDismissedRemote`),
`src/observer/remote-ci.ts` (`recordRemoteCi`), `src/run/run-verdict.ts` (`recordNoChangeBookkeeping`),
`src/run/run-stage.ts` (`recordStageRecords`).

**Pinned by.** `test/run-dismiss.test.ts` — the `recordDismissedRemote` record and failed-write
cases; `test/run-verdict.test.ts` — "a no_change ci run with a REMOTE line records its remote-CI
verdict", "a cut-off ci run's REMOTE line records nothing" and "a failed remote-CI ledger write
warns and the no_change run stands"; `test/run-stage.test.ts` — "a changed-branch ci run still
records its remote-CI verdict" and "a failed remote-CI ledger write warns and the run still ends
queued".

### INV-BW5: remoteCiStalled is the one home of the remote CI stall decision

**Guarantee.** `remoteCiStalled` (src/observer/remote-ci.ts) is the one predicate that decides
when the remote-CI ledger is stale — no record, or a record older than `CI_PARITY_STALE_MS`
(imported from src/observer/ci-parity.ts, the same three-day window the ci parity stall reads).
The doctor's `remote CI` row (checkRemoteCi in src/doctor/doctor-activity-checks.ts) is the only
consumer of that decision, and it applies the stall before the result — a stale `failed` record
reads as stalled, so the row and the ledger cannot disagree on when no recent check is a
problem (the same one-predicate shape as `ciParityStalled`, the ci parity row's stall
half).

**Binds.** `src/observer/remote-ci.ts` (`remoteCiStalled`), `src/doctor/doctor-activity-checks.ts`
(`checkRemoteCi`).

**Pinned by.** `test/remote-ci.test.ts` — the `remoteCiStalled` boundary cases; `test/doctor-checks.test.ts` —
"checkRemoteCi omits the row without a hosted-CI target" and "checkRemoteCi reads every remote-CI ledger
state and warns stalled over the window".

### INV-BW6: one ci wake per moved remote-tracking base ref

**Guarantee.** `pollRemoteCiRef` (src/observer/remote-ci-watch.ts) reads `refs/remotes/<remote>/<base>`
at most once per `REMOTE_CI_REF_POLL_MS`, stamps `polledAt` before any await, and — when the ref has
moved past the watch's seen sha and ci is enabled, a hosted-CI target exists, and the ref reads —
calls the injected wake (default `requestWake`) with `["ci"]` and `REMOTE_CI_WAKE_DELAY_MS`. The
ledger's recorded sha for the same repo suppresses a wake for a sha ci already checked; a ledger
record for a different repo is ignored. No wake is written when ci is off, the target is null, or
the ref cannot be read; no network call, fetch or GitHub client is made; the ref read is local.

**Binds.** `src/observer/remote-ci-watch.ts` (`pollRemoteCiRef`, `remoteRefWake`),
`src/orchestrator/orchestrator-poll.ts` (`pollRequestsAndWatch`'s call).

**Pinned by.** `test/remote-ci-watch.test.ts` — the fresh-watch seeding case, the advance-wakes-once
case, the ledger-suppression and different-repo cases, the disabled/no-workflow/no-ref cases,
and the throttle boundary case.

## OpenCode catalog cache: a foreign entry reads as an unknown model

### INV-BV1: readOpencodeCache returns only well-formed catalog entries

**Guarantee.** `readOpencodeCache` returns only well-formed catalog entries — a `billedAt` stamp
must be a real Date instant (`isDateInstant`), so a finite-out-of-range hand edit drops the entry
rather than printing `NaN-NaN-NaN` in doctor's demotion line — so a missing, torn or
foreign cache file or entry never throws out of `pollBudgetGate`, `collectBudget` or
`observeOpencodeRun`, and a dropped entry reads as not free.

**Binds.** `src/agent/opencode/opencode-catalog.ts` (`readOpencodeCache`, `isOpencodeCatalogModel`).

**Pinned by.** `test/opencode-catalog.test.ts` — "readOpencodeCache drops a foreign catalog entry
and keeps the valid ones", "opencodeModelFree: free and unbilled is free; priced, unknown, or
billed are not" and "observeOpencodeRun demotes a cached free model on a priced run, once" (a valid
entry still round-trips); `test/status-budget.test.ts` — "a foreign entry in the opencode catalog
cache leaves collectBudget standing, read as not free".

## Merge write-back: a settled entry is always dropped

### INV-BX1: writeMergeOutcome drops the entry's queue file for every result

**Guarantee.** `writeMergeOutcome` drops the entry's queue file for every result, even when the role's
state save or the event write fails; each failure warns and nothing throws.

**Binds.** `src/merge/merge-slot.ts` (`writeMergeOutcome`), `src/runner/runner-state.ts`
(`saveRunnerStateBestEffort`).

**Pinned by.** `test/merge-slot.test.ts` — "a failed role-state save still logs the outcome and drops
the settled entry", "an unwritable events feed still drops the settled entry — the queue never
retries" and "a merge's nonzero usage rides its merge_done event and the entry is dropped".

## Run end: a failed state save still ends the run

### INV-BY1: a failed role-state save warns and the run still ends

**Guarantee.** `finalizeRun` resolves with the run's outcome and logs `run_end` even when the role's
state save or the events feed fails; a failed save warns under the role's id.

**Binds.** `src/run/run-finalize.ts` (`finalizeRun`); `src/runner/runner-state.ts`
(`saveRunnerStateBestEffort`).

**Pinned by.** `test/run-finalize.test.ts` — "a failed role-state save cannot reject finalizeRun — run_end still logs and the run warns", "an unwritable events feed cannot reject finalizeRun — the outcome still folds and saves" and "finalizeRun folds the outcome onto the state, persists it, and logs run_end".

## OpenCode catalog seed: a refresh never rejects the startup check

### INV-BZ1: refreshOpencodeCatalog resolves for any fetched body and any cache-write failure

**Guarantee.** `refreshOpencodeCatalog` resolves for any fetched body and any cache-write failure. It
drops a malformed upstream provider or model rather than storing it or throwing, and a failed write
warns through `opts.warn` and still returns the fetched catalog.

**Binds.** `src/agent/opencode/opencode-catalog.ts` (`parseOpencodeCatalog`, `refreshOpencodeCatalog`,
`isOpencodeCatalogModel`).

**Pinned by.** `test/opencode-catalog.test.ts` — "parseOpencodeCatalog skips a malformed provider or
model instead of throwing", "a failed catalog write warns and still returns the fetched catalog" and
"a failed fetch keeps the old cache and logs one warning".

## Claude account seed: a failed write never throws out of startup

### INV-CA1: seedClaudeAccount returns null when the account write fails

**Guarantee.** `seedClaudeAccount` returns null instead of throwing when the account write fails, so
`runStartupCheck` keeps its never-throws contract on a claude team.

**Binds.** `src/agent/claude/claude-account.ts` (`seedClaudeAccount`); `src/gates/startup-gates.ts`
(`runStartupCheck`).

**Pinned by.** `test/claude-account.test.ts` — "seedClaudeAccount: a failed account write returns null instead of throwing"; `test/startup-gates.test.ts` — "an unwritable claude account file does not fail the startup gate".

## Live config reload: a newly routed opencode backend gets its catalog

### INV-CB1: the first reload that routes a seam to opencode seeds the catalog without blocking poll

**Guarantee.** The first successful reload that routes a seam to opencode, when the previous config
did not, starts one catalog refresh per root per process. That refresh never blocks or throws out of
`poll()`, and a failed fetch warns through the reload's event log.

**Binds.** `src/orchestrator/config-live.ts` (`newLiveConfigReload`); `src/gates/startup-gates.ts`
(`seedOpencodeCatalog`).

**Pinned by.** `test/config-live.test.ts` — "a live edit routing a seam to opencode seeds the models
catalog once" and "a failed live catalog seed warns instead of crashing the poll".

## Worktree pool release: a failed slots.json write never throws out of a release

### INV-CC1: a release whose slots.json write fails warns, and the next claim in this process reclaims the slot

**Guarantee.** A lease's `release` (and the prepare-failure path of `prepareLeased`) does not throw when the slots.json write or its lock fails: it warns that it could not free the slot and remembers the slot, and the next `tryClaim` in this process clears that stale lease so the slot is leasable again. The pin and `lastRole` the failed release would have recorded are not replayed.

**Binds.** `src/git/worktree-pool.ts` (`freeSlot`, `tryClaim`, `prepareLeased`).

**Pinned by.** `test/worktree-pool.test.ts` — "a release whose slots.json write fails warns instead of throwing, and the next lease reclaims the slot"; "a release whose use-record write fails still frees the slot".

## OpenCode catalog refresh: a running team re-fetches a stale catalog

### INV-CD1: the poll refetches a missing or stale opencode catalog at most once per OPENCODE_CATALOG_RETRY_MS, only while opencode is routed, and never throws

**Guarantee.** While a team runs, each poll refetches the opencode models catalog when the cache is missing or older than its 24 h trust window, only when a seam routes to opencode, and at most once per `OPENCODE_CATALOG_RETRY_MS` (the throttle starts at construction and moves on every attempt, failed or not). The poll checks the cache's age only; it never throws, and a failed fetch warns once per interval.

**Binds.** `src/gates/startup-gates.ts` (`newOpencodeCatalogRefresh`); `src/agent/opencode/opencode-catalog.ts` (`opencodeCatalogStale`).

**Pinned by.** `test/startup-gates.test.ts` — "newOpencodeCatalogRefresh refetches a missing or stale catalog at most once per retry interval, only while opencode is routed"; "a failing periodic catalog refresh warns once per retry interval and never throws out of poll".

## Doctor: one failing check never takes down the report

### INV-CE1: a doctor check that throws becomes its own fail row

**Guarantee.** A doctor check that throws or rejects is reported as its own `fail` row ("the check threw: …") and every other check still runs.

**Binds.** `src/doctor/doctor.ts` (`runDoctorCheck`, `runDoctor`).

**Pinned by.** `test/doctor.test.ts` — "runDoctorCheck turns a throwing or rejecting check into a fail row and passes other outcomes through".

### INV-CE2: the doctor's codex-home row warns whenever the resolved team home is the operator's own `~/.codex`

**Guarantee.** `checkCodexHome` compares the resolved team home (the `<root>/.tumwater/codex-home` default when `backends.codex.configDir` is unset, or the expanded configured dir) against the operator's personal `~/.codex`. An equal home (only ever an explicitly configured dir that resolves there, since the unset default is the team's own home) warns naming the shared trust entries, sessions, skills and `AGENTS.md`; any other home reads ok naming it, an unset `configDir` saying so in the row. An unisolated team home is thus a visible doctor row, never a silent default.

**Binds.** `src/doctor/doctor-codex-checks.ts` (`checkCodexHome`), `src/agent/codex/codex-catalog.ts` (`codexHome`).

**Pinned by.** `test/doctor-checks.test.ts` — "checkCodexHome defaults unset configDir to the team home and names it when set" and "checkCodexHome warns when a configured configDir resolves to the operator's own ~/.codex".

## Quarantine filing: a landed filing is never repeated

### INV-CF1: a quarantined test whose entry is already under ## Open is not filed again

**Guarantee.** `fileQuarantineBugsOnMain` reuses the BUGS.md `## Open` heading of a quarantined test whose entry is already there (a filing whose `markQuarantineFiled` failed after the commit) instead of appending a duplicate, and commits nothing when every test already has its entry.

**Binds.** `src/backlog/backlog-file-bugs.ts` (`fileQuarantineBugsOnMain`).

**Pinned by.** `test/main-watch-failures.test.ts` — "a filing whose quarantine.json write failed is not filed again on the next poll".

## OpenCode catalog seed: startup reports its failures

### INV-CG1: the startup seed's failed catalog fetch or cache write logs one warning event per process and never fails the startup check

**Guarantee.** `runStartupCheck` seeds the opencode models catalog once per root per process and passes the seed a `warn` that logs through `warnEventBestEffort`. A failed fetch or a failed cache save therefore logs one warning event (stderr when the events log is unwritable), a second startup check on the same root adds none, and the check still returns no `problem`.

**Binds.** `src/gates/startup-gates.ts` (`runStartupCheck`, `seedOpencodeCatalog`).

**Pinned by.** `test/startup-gates.test.ts` — "the startup seed logs a warning when the catalog fetch fails or the cache cannot be saved".

## Backlog bulk archive: a failed move leaves the checkout as it was

### INV-CH1: a bulk archive whose file write or commit fails restores every file it touched and returns skipped

**Guarantee.** `archiveFinishedOnMain` writes each planned move inside the same `try` as its `git add` and commit. A throwing write (disk full) or a failed commit unstages the files, restores the tracked ones, removes the archive files it created, and returns `skipped`, so the checkout is clean and the next call archives.

**Binds.** `src/backlog/backlog-archive.ts` (`archiveFinishedOnMain`, `writeMove`).

**Pinned by.** `test/backlog-archive.test.ts` — "archiveFinishedOnMain restores the checkout when a file write fails, and archives on the next call".

### INV-CH2: a quarantine filing whose BUGS.md append or commit fails restores BUGS.md and returns skipped

**Guarantee.** `fileQuarantineBugsOnMain` appends its entries inside a `try` whose catch restores BUGS.md to its prior text (or removes it when it did not exist) and returns `skipped`. A failed commit restores it the same way. A half-filed BUGS.md never blocks the next filing.

**Binds.** `src/backlog/backlog-file-bugs.ts` (`fileQuarantineBugsOnMain`).

**Pinned by.** `test/backlog-archive.test.ts` — "fileQuarantineBugsOnMain restores BUGS.md when a second entry's write fails, and files both on the next call".

### INV-CH3: a quarantine filing or archive move whose BUGS.md or archive file cannot be read returns skipped (or rejects, for the commit-time sweep) and never deletes or overwrites that file

**Guarantee.** A file that exists but cannot be read (EMFILE, EIO) is not treated as absent. `fileQuarantineBugsOnMain` and `archiveFinishedOnMain` return `skipped` before writing anything, and `archiveNewFinishedEntries` rejects, so BUGS.md, PLANS-DONE.md and BUGS-FIXED.md are neither removed nor replaced by a fresh template.

**Binds.** `src/backlog/backlog-file-bugs.ts` (`fileQuarantineBugsOnMain`); `src/backlog/backlog-archive.ts` (`archiveFinishedOnMain`, `planArchiveAll`, `archiveNewFinishedEntries`).

**Pinned by.** `test/backlog-archive.test.ts` — "fileQuarantineBugsOnMain skips and leaves BUGS.md in place when BUGS.md cannot be read"; "archiveFinishedOnMain skips and leaves the archive intact when an archive file cannot be read"; "archiveNewFinishedEntries rejects and writes nothing when the archive file cannot be read".

## Merge fast-forward: a failed config write-back never undoes a merge, and an unreadable index never skips the preserve

### INV-CI1: a fast-forward that moved main returns success even when the live tumwater.json write-back fails, and logs one warning

**Guarantee.** `ffMainToOrWhy` wraps the working-tree arm's `restoreConfigBytes` in a `try`; a failed write-back (full disk, EACCES) logs one warning event naming the config and returns `null`, so the callers still run their post-merge steps for a merge that already moved main. `restoreConfigBytes` itself still rethrows.

**Binds.** `src/merge/merge-git.ts` (`ffMainToOrWhy`, `restoreConfigBytes`).

**Pinned by.** `test/merge-config.test.ts` — "a failed config write-back after the fast-forward warns and still reports the merge".

### INV-CI2: the preserve step throws when git cannot say whether the config is tracked

**Guarantee.** `configBytesToPreserve` reads "untracked" only from `git ls-files --error-unmatch`'s
exit code 1. Any other failure, an unreadable index or a git that could not start, throws before
the fast-forward, rather than skipping the preserve so that a merge untracking the config deletes
the live one.

**Binds.** `src/merge/merge-git.ts` (`configBytesToPreserve`, `configTracked`, `ffMainToOrWhy`).

**Pinned by.** `test/merge-config.test.ts` — "configBytesToPreserve throws when git cannot read the
index, rather than skipping the preserve".

## Prompt move-to-top: a failed write leaves the prompt and its images where they were

### INV-CJ1: a move-to-top whose new queue file cannot be written, or whose old one cannot be removed, renames every moved attachment back, rethrows, and logs no prompt_topped

**Guarantee.** `moveFileToStem` (the rename behind `moveFileToTop` and `moveFileToBottom`) moves the prompt's images to the new stem before writing the new queue file. When the write throws, or the old queue file's removal throws after it, it removes the new copy (best effort), renames each image back (one failed rename does not stop the others), rethrows the error, and logs no `prompt_topped`, so the prompt stays queued once, at its old position, with its images.

**Binds.** `src/inbox/inbox-top.ts` (`moveFileToStem`), `src/inbox/inbox-attachments.ts` (`movePromptImages`'s `moves`).

**Pinned by.** `test/inbox-top.test.ts` — "movePromptToTop whose queue-file write fails moves the image back and leaves the queue as it was"; "movePromptToTop whose old queue file cannot be removed takes the new copy back out, so the prompt is not queued twice".

## Refusal: a failed PLANS.md strip never fails the refusal

### INV-CK1: a refusal whose stripped PLANS.md cannot be written logs one warning, leaves PLANS.md out of the commit, and still merges its other notes

**Guarantee.** `handleRefusal` wraps the write of the Refused-note-stripped PLANS.md in a `try`; a failed write (full disk, EACCES) logs one warning naming the blocked plans and drops PLANS.md from the notes it commits, so the other notes (a BUGS.md Refused note) still merge and the unstripped note never reaches main.

**Binds.** `src/verdict/refusal.ts` (`handleRefusal`, `withoutBlockedPlanRefusals`).

**Pinned by.** `test/refusal.test.ts` — "a failed PLANS.md strip write warns, leaves PLANS.md out of the commit, and still merges the BUGS.md note".

## Review gate: a failed state save never fails the verify

### INV-CL1: a verify whose role-state saves fail still folds its reviewer runs, deletes a rejected pin and logs review_rejected, warning once per failed save

**Guarantee.** The role-state saves inside a merge's verify (the phase and the two `recheckResolved` saves, the verdict save) are best-effort: a failed write (full disk, EACCES) logs a "could not save the role's state" warning instead of throwing, so the reviewer's usage still folds, a rejected pin is still deleted and `review_rejected` is still logged. The merge write-back saves the same in-memory state later.

**Binds.** `src/merge/merge-core.ts` (`reviewPinnedChange`, `mergeApprovedChangeIn`'s `recheckResolved` and its `saveRunnerStateBestEffort` calls), `src/runner/runner-state.ts` (`saveRunnerStateBestEffort`).

**Pinned by.** `test/merger.test.ts` — "an unwritable state file mid-review still folds the reviewer runs and settles a rejected re-review" (covers the phase, verdict and `recheckResolved` saves).

## Runner run path: a failed state save never fails the run

### INV-CN1: a run whose role-state saves fail resolves with its agent run's own result and warns, never rejecting

**Guarantee.** The run context's `save` is best-effort: a failed write (full disk, EACCES) of the start-of-run state logs a "could not save the role's state" warning instead of throwing, so `run()` keeps its never-throws contract and the agent run's own result is kept. The end-of-run save persists the same in-memory state later.

**Binds.** `src/runner/runner.ts` (`runContext`), `src/runner/runner-run.ts` (`runPhase`), `src/runner/runner-state.ts` (`saveRunnerStateBestEffort`).

**Pinned by.** `test/runner-state.test.ts` — "an unwritable state file cannot reject a run or turn it into an error (skip …)", which drives a full run with a failing state-file write and asserts it resolves with its own result and warns.

## Red-main healer: a heal prompt that cannot be queued never fails the gate

### INV-CP1: a red main whose heal prompt cannot be queued resolves the gate, warns once that the prompt was not queued, and queues it at the next red verification

**Guarantee.** `warnMainRedOnce` catches a failed heal-prompt enqueue (full disk, EACCES), warns under the verifying role and clears the heal key, so the healer's red-main hand-off still resolves and the next red SHA queues the prompt again. The `mainTipVerdict` attribution path goes through the same guard: an unwritable ci inbox still resolves a `red` verdict rather than `unavailable`, so a genuinely red main is never blamed on the change under judgment.

**Binds.** `src/baseline/main-red.ts` (`warnMainRedOnce`, `mainRedHealNote`, `mainTipVerdict`).

**Pinned by.** `test/main-red-heal.test.ts` — "a heal prompt that cannot be queued warns and is queued at the next red commit" and "a heal prompt that mainTipVerdict cannot queue still settles the red verdict and warns"; the latter drives the `mainTipVerdict` path so an unwritable inbox still yields a `red` verdict rather than `unavailable`.

## Agent run setup: a run that cannot be prepared fails, never rejects

### INV-CQ1: a session dir, log file or scratch dir that cannot be created resolves runAgent as a failed run naming the error, and closes any log it opened

**Guarantee.** `runAgent` keeps its never-throws contract when its synchronous setup fails (session dir, raw or native log, scratch dir): it resolves `ok: false` with "could not prepare the agent run: <error>" and spawns nothing. A log opened before the failure is ended so no fd stays open.

**Binds.** `src/agent/agent-run.ts` (`runAgent`) and `src/agent/agent-settle.ts`
(`setupFailureResult`).

**Pinned by.** `test/pi.test.ts` — "an agent run whose session dir or log cannot be created resolves as a failed run instead of rejecting", "an agent run whose scratch dir cannot be created resolves as a failed run" and "an agent run that cannot open its second log ends the first". The scratch-dir test asserts the two opened log streams both report `writableEnded`; the second-log test asserts the raw log opened before the failed open is ended.

## Notes command: a note file that fails refuses in one line, never a stack trace

### INV-CS1: tumwater-notes write, clear and show on a note file that cannot be written or read exit 1 with one stderr line naming the failure, and show never reports an unreadable note as empty

**Guarantee.** A note write or clear that fails (ENOSPC, EACCES, a directory in the way) prints one "could not save the note: <error>" or "could not clear the note: <error>" line to stderr and exits 1, with no stack trace. `show` reads through `readTextIfExists`: a missing note prints nothing and exits 0, while any other read failure prints "could not read the note: <error>" and exits 1 with empty stdout.

**Binds.** `src/notes-cli.ts` (`writeNote`, `readNote`, `main`).

**Pinned by.** `test/notes-cli.test.ts` — "write to a note that cannot be written exits 1 with one 'could not save the note' line and no stack trace", "clear on a note that cannot be written exits 1 with one 'could not clear the note' line" and "show on a note that cannot be read exits 1 naming the failure instead of printing nothing".

### INV-CS2: tumwater-team only reads: it never writes under the team's .tumwater, takes its root only from TUMWATER_TEAM_ROOT, and cuts each view at 4,096 bytes

**Guarantee.** `tumwater-team status` and `tumwater-team runs` read the team through `snapshotForStatus`, `readRunRows` and `backlogHolds` and write nothing under `<root>/.tumwater`: a recursive listing of it, with each file's size and mtime, is the same after either view. The root comes only from `TUMWATER_TEAM_ROOT` (unset, the command exits 1 with one line), never from an argument or the cwd. Each view is cut at a line boundary to at most 4,096 bytes, the cut ending in `… (<k> more lines)`. The `tumwater-team` shim that `ensureNotesShim` writes beside `tumwater-notes` bakes the root in, so every backend's run reads the same team.

**Binds.** `src/team-cli.ts` (`boundedView`, `statusLines`, `main`), `src/backlog/backlog-eligibility.ts` (`backlogHolds`), `src/agent/notes-shim.ts` (`ensureNotesShim`).

**Pinned by.** `test/team-cli.test.ts` — "status prints the header, one line per role in runner order with a cut title, and the queued line", "a status view that would pass 4,096 bytes cuts at a line boundary and names the dropped lines", "neither view writes anything under the team root's .tumwater" and "with TUMWATER_TEAM_ROOT unset the command exits 1 with the one-line message"; `test/notes-shim.test.ts` — "ensureNotesShim writes both shims executable, the team shim with its root baked in".

## Refusal-note merge: a merge holding merge.lock never errors the refusing run

### INV-CT1: handleRefusal never throws on a failed note merge, and the refusal path waits MERGE_LOCK_WAIT_MS for merge.lock

**Guarantee.** `handleRefusal` catches a note merge that throws (a lock timeout, `cannot acquire lock`): it records `state.lastError` as "refusal note merge failed: <error>", logs no `entry_refused`, and still returns the "refused" outcome with the note commit, which stays on the branch for leftover recovery. The refusal path's merge waits `MERGE_LOCK_WAIT_MS` (15 minutes) for `merge.lock` rather than `withLock`'s 120 s default; the merge queue's own callers set no `lockTimeoutMs` and keep the default.

**Binds.** `src/verdict/refusal.ts` (`handleRefusal`), `src/runner/runner-outcome.ts` (`mergePhase`) and `src/merge/merge-to-main.ts` (`tryMerge`, `MergeContext.lockTimeoutMs`).

**Pinned by.** `test/refusal.test.ts` — "a note merge that throws records lastError and still returns the refusal"; `test/merge-to-main.test.ts` — "mergeToMain waits for merge.lock up to ctx.lockTimeoutMs and names the lock when it gives up".

## Worktree pool lease: a slot a killed run left dirty is saved and reset, never handed on broken, and the work goes back to its role

### INV-CU1: a lease saves a slot's uncommitted leftovers as a patch, then resets it, and a dirty worktree never fails the reset

**Guarantee.** Before `prepareLeased` resets a slot it is not preserving for its role's resume, `salvageSlotLeftovers` writes any modified, deleted or untracked (not ignored, and not build output) files in it as a patch against the slot's HEAD, named by time, slot and the slot's last holder, and logs a warning naming all three. Build output means the paths under the denylist directories `.build/`, `dist/`, `node_modules/` and `target/`, applied through a gitignore-style `core.excludesFile` written for the capture, because a role branch's checked-out `.gitignore` can predate the repo's ignore rules (GitHub issue #9); tracked files inside those directories are still saved. A slot whose only leftovers are build output writes nothing and warns nothing. The patch goes under `.tumwater/salvage/pending/<role>/` when the slot record's `unsettledRun` names that role, and directly under `.tumwater/salvage/` otherwise. A clean slot writes nothing and warns nothing. The reset's detach (`checkoutDetached`) is forced, so uncommitted edits never fail it. A salvage that fails is logged as a warning and the reset still runs.

**Binds.** `src/git/slot-salvage.ts` (`salvageSlotLeftovers`), `src/git/worktree-pool.ts` (`prepareLeased`) and `src/git/worktree.ts` (`checkoutDetached`, `ensureDetachedWorktree`).

**Pinned by.** `test/worktree-pool.test.ts` — "a slot a killed run left with uncommitted edits is saved as a patch and reset for the next role" and "a clean slot is reset with nothing saved and no warning"; `test/slot-salvage.test.ts` — "salvage skips untracked build output a stale worktree .gitignore would let through" and "a slot whose only leftovers are build output is not salvaged at all"; `test/worktree.test.ts` — "ensureDetachedWorktree re-points a worktree whose tracked files a killed run left modified".

### INV-CU2: a run that never settled its worktree gets its edits back on the role's next run

**Guarantee.** A slot's `unsettledRun` names the role whose run gave it up without settling its worktree: a run lease released `unsettled` (an exception escaped `runOnceInLeasePhase`), or a run lease whose process died, which `clearDeadLeases` also records as the slot's `lastRole`. Any other release or dead lease clears it. The role's next run on a fresh checkout restores the newest patch waiting for it as unstaged edits, unless it is a promptless recovery run or a user's request. A pending patch whose every path is build output (the denylist directories `.build/`, `dist/`, `node_modules/`, `target/`) is junk queued before that exclusion landed: it is neither restored into the checkout nor settled out to the operator's dir, and stays waiting until retention prunes it, so it never re-fires the salvaged-patches notification. A fresh run then becomes a `salvaged` handoff (a fresh session whose prompt says the edits are there), while a resume keeps its plan. The run's `resume` event names the patch, which moves out of `pending/` with any older one there. When the role's branch has moved under the patch, each file goes back by a three-way merge, which leaves conflict markers where both sides changed, else hunk by hunk. A deletion the branch already made counts as done. The run's prompt carries a `<salvage-restore>` note listing the conflicted files' hunks and quoting, within a size cap, the hunks git could not place (git's `.rej` text, removed from the worktree). The note names the saved patch for the rest. When git cannot start or the patch cannot be read, the checkout is left clean, the patch stays waiting for the next run, and a warning says so.

**Binds.** `src/git/worktree-pool.ts` (`clearDeadLeases`, `releaseSlot`, `prepareLeased`), `src/git/slots-state.ts` (`unsettledRun`), `src/git/slot-salvage.ts` (`restoreSalvagedWork`), `src/runner/runner-run.ts` (`runOnceInLeasePhase`, `restoreSalvagedPhase`), `src/run/run-resume.ts` (`takesSalvagedWork`, `planWithSalvagedWork`), `src/prompt/prompt-followup.ts` (`buildHandoffPrompt`) and `src/prompt/gate-prompts.ts` (`buildSalvageRestoreNote`).

**Pinned by.** `test/runner-salvage.test.ts` — "edits a run left when git failed under it come back to the role's next run as a handoff" and "saved edits the role's branch moved under come back with conflict markers for the run to resolve"; `test/gate-prompts.test.ts` — "buildSalvageRestoreNote is undefined when the salvaged work went back cleanly", "buildSalvageRestoreNote names conflicted hunks and quotes unplaced hunks, binary only named" and "buildSalvageRestoreNote caps what it quotes and points at the patch for the rest"; `test/worktree-pool.test.ts` — "an unsettled run's leftovers wait for that role's next run; a settled run's are kept", "a verification released unsettled leaves nothing waiting: its edits are not a role's work" and "a run lease its process died holding is attributed to its role and saved as unfinished work"; `test/slot-salvage.test.ts` — "restoreSalvagedWork restores the newest waiting patch as unstaged edits and moves it out", "restoreSalvagedWork finds nothing for a role with no waiting patch", "restore skips a pending patch that is pure build output", "real work waiting behind a junk patch still restores", "a patch the branch moved under goes back with conflict markers where both sides changed", "a saved edit to a file the branch deleted reaches the run as text to apply by hand", "hunks that still fit go back and the rest come back as git's rejected-hunk text" and "a patch that cannot be read stays waiting for the next run, with the checkout left clean".


### INV-CU3: a run the previous process died in resumes in its own slot

**Guarantee.** At startup, before any run leases, `pinCrashedRuns` pins each slot that still carries a dead process's run lease for that lease's role. It does so when the role is configured, holds no other pin, and its persisted runner state says `running` or `resumePending`. The role's resume then leases that slot with its edits in place. A removed or idle role, a verification's lease, and a role that already holds a pin are left unpinned.

**Binds.** `src/git/worktree-pool-startup.ts` (`pinCrashedRuns`) and `src/orchestrator/orchestrator.ts` (startup, after `retireLegacyRoleWorktrees`).

**Pinned by.** `test/worktree-pool.test.ts` — "startup pins a run the previous process died in, so its resume keeps the slot and its edits" and "the crash pin skips a role that is not configured, not resuming, already pinned, or verifying".

### INV-CU4: a git that fails to answer never reads as a clean worktree where the answer decides what is discarded

**Guarantee.** `changedFiles` throws when `git status` fails, so the refusal path's contradiction check and the stage self-check's tests end the run unsettled instead of discarding its work. Views and the stray-write warning catch the error themselves. The self-check's empty-tree test uses `isDirty`, which also throws. `commitPathsAndDiscardRest` throws when `git add` could not start, rather than returning "nothing stageable". `salvageSlotLeftovers` rethrows a git that could not start on a usable worktree (`gitCouldNotStart`, a spawn errno), which fails the lease with the slot untouched.

**Binds.** `src/git/git-diff.ts` (`changedFiles`), `src/git/git-run.ts` (`gitCouldNotStart`), `src/git/git.ts` (`commitPathsAndDiscardRest`), `src/git/slot-salvage.ts` (`salvageSlotLeftovers`), `src/run/run-stage.ts` and `src/run/run-summary-recovery.ts` (the discard-deciding reads), `src/verdict/refusal.ts`, `src/runner/runner-run.ts` and `src/change/change-data.ts`.

**Pinned by.** `test/git-diff.test.ts` — "changedFiles throws when git cannot answer, rather than reporting no changes"; `test/refusal.test.ts` — "refusalContradiction throws on a git that cannot read the worktree instead of letting the refusal discard it"; `test/run-stage.test.ts` — "a git failure after the fix-up throws instead of reading as a reverted change"; `test/git.test.ts` — "gitCouldNotStart is true for a git that never ran and false for git's own failure".


## Merge conflict path: a git that fails to answer fails the merge, never reads as no conflict or an unchanged resolution

### INV-CV1: a conflict list git fails to produce throws, and a rebase git could not start is not a conflict

**Guarantee.** `conflictedFiles` throws when `git diff --diff-filter=U` fails, so `resolveConflict`
never goes on to `continueRebase`, which stages every marker, on a list git could not produce.
`attemptRebase` rethrows a rebase git could not start (`gitCouldNotStart`), so neither
`rebaseOntoMain` nor `rebaseOntoMainLeaveConflicts` reports it as a conflict or a failed rebase.

**Binds.** `src/merge/merge-git.ts` (`conflictedFiles`, `attemptRebase`, `rebaseOntoMain`,
`rebaseOntoMainLeaveConflicts`) and `src/merge/merge-to-main.ts` (`resolveConflict`).

**Pinned by.** `test/merge-git.test.ts` — "conflictedFiles throws when git cannot read the index,
rather than reporting no conflicts" and "a rebase git could not start throws, rather than reading
as a conflict or a failed rebase".

### INV-CV2: a resolution whose diff git cannot produce never skips its re-review

**Guarantee.** `resolvedDiffDiverges` throws when either diff fails, rather than comparing an
empty resolved diff, a subset of any approved one, and merging the resolution on the build check
alone.

**Binds.** `src/merge/merge-diff.ts` (`resolvedDiffDiverges`) and `src/merge/merge-to-main.ts`
(`mergeToMain`).

**Pinned by.** `test/merge-diff.test.ts` — "a resolution whose diff git cannot produce throws
instead of skipping its re-review".

## Write guard: a run's file-writing tools never write under the team root outside its worktree

### INV-CW1: a write under the team root but outside the run's worktree is refused, naming the same file inside the worktree

**Guarantee.** `strayWriteRefusal` finds the run's checkout from its directory's path, the innermost `<root>/.tumwater/worktrees/<name>`, never from the nearest `.tumwater`, so a `.tumwater` a run left inside its checkout cannot hide the primary checkout. It resolves the target as pi's tools do (`@` dropped, `~` expanded, relative to the run) and through realpath, and refuses a path under the root outside the checkout. The refusal names the same file inside the checkout for the primary checkout or another checkout. The primary's `node_modules` and tumwater's own state get no such path, and a role note points at `tumwater-notes write`. A path inside the checkout or outside the root passes, as does every path from a run that is in no team checkout. pi's bundled `write-guard` extension blocks `edit` and `write` through `tool_call` with the refusal as the reason, and lets the call run if it fails itself.

**Binds.** `src/agent/write-guard.ts` (`strayWriteRefusal`, `runCheckoutOf`), `src/pi-extension/write-guard.ts` and `src/pi/pi-args.ts` (`bundledExtensionPaths`).

**Pinned by.** `test/write-guard.test.ts` — "a write that drops the worktree's path infix is refused and names the same file inside the worktree", "writes inside the worktree, outside the team root, and from outside any worktree pass", "a write into another run's checkout is refused and pointed at the same path in the run's own", "tumwater's state and the primary's node_modules are refused with no twin path to write", "a .tumwater directory or a symlink inside the worktree does not let a primary write through" and "the pi extension blocks a stray edit or write and lets other tools and in-worktree writes run"; `test/pi-args.test.ts` — "piArgs loads the context-shake extension right after bounded-output".

### INV-CW2: every claude run carries the write guard as a PreToolUse hook that denies a stray write

**Guarantee.** `claudeArgs` passes `--settings` with one PreToolUse hook on `Edit|Write` that runs the compiled `claude-write-guard-hook.js` with the run's worktree as its argument, and `--settings` is a reserved passthrough flag. The hook prints a `deny` decision whose reason is `strayWriteRefusal`'s text, resolving a relative path from the payload's `cwd`, and prints nothing for any other write or for input it cannot read.

**Binds.** `src/agent/claude/claude-args.ts` (`claudeArgs`, `HARNESS_CLAUDE_FLAGS`), `src/agent/claude/claude-write-guard.ts` (`writeGuardSettings`, `claudeWriteRefusal`) and `src/agent/claude/claude-write-guard-hook.ts`.

**Pinned by.** `test/write-guard.test.ts` — "claudeWriteRefusal refuses a stray Edit or Write and resolves relative paths from claude's cwd" and "the hook claude runs denies a stray write with the refusal as its reason and stays silent otherwise"; `test/claude-args.test.ts` — "claudeArgs builds the design's argv in order and pairs the prompt with stdin" and "claudeArgs rejects a passthrough arg that repeats a flag tumwater sets".

### INV-CW3: every OpenCode run loads the write guard as a plugin that denies a stray file write

**Guarantee.** `opencodeConfigContent` puts `writeGuardPluginEntry()` in the injected config's `plugins`: a `file://` URL of the directory holding the compiled `write-guard-plugin/index.js`, since OpenCode 2.x loads a configured plugin path only as a directory. The plugin's `setup` registers a permission `evaluate` hook for the run's `location.directory` and registers nothing when the context names none. The hook turns an `edit` or `write` decision whose resources include a path `strayWriteRefusal` refuses into `deny`, with that refusal as the `message`. It leaves every other decision alone, `external_directory` and `read` included.

**Binds.** `src/agent/opencode/opencode-config.ts` (`opencodeConfigContent`, `writeGuardPluginEntry`) and `src/agent/opencode/write-guard-plugin/index.ts` (`guardEvaluate`, the default export's `setup`).

**Pinned by.** `test/opencode-config.test.ts` — "opencodeConfigContent loads the write-guard plugin from a directory holding its compiled index.js"; `test/write-guard.test.ts` — "the opencode plugin denies an edit or write decision for a stray path and leaves every other decision alone".

### INV-CW4: a codex `apply_patch` outside the run's worktree is denied, and the hook stays silent for every other call

**Guarantee.** `codexWriteRefusal` acts only on a payload whose `tool_name` is `"apply_patch"` and whose `tool_input.command` is a string, taking the run's directory from the payload's `cwd` (codex's session cwd, which a shell `cd` cannot move since every shell call is its own `zsh -lc`). For each path `patchWritePaths` lists from the command, in order, it refuses the first that `strayWriteRefusal` refuses, a relative path resolving from `cwd`; a payload naming no `cwd` returns null. The hook entry (codex-write-guard-hook.ts) prints a `deny` decision whose reason is that refusal, prints nothing for any other call or for input it cannot read, and exits 0 either way.

**Binds.** `src/agent/codex/codex-write-guard.ts` (`codexWriteRefusal`) and `src/agent/codex/codex-write-guard-hook.ts`.

**Pinned by.** `test/codex-write-guard.test.ts` — "codexWriteRefusal refuses an Update at the primary's absolute path and names the same file in the worktree", "an in-worktree relative Update, a Bash call and a payload with no cwd pass", "a patch whose Move leaves the worktree is refused", "a first in-worktree path does not hide a later stray path in the same patch" and "the hook codex runs denies a stray apply_patch with the refusal as its reason and stays silent otherwise".

### INV-CW5: the trust key and hash come from codex's own `hooks/list` for the exact definition, are cached per codex version and definition, and a lookup that times out leaves no child behind

**Guarantee.** `lookupCodexHookTrust` spawns `<bin> -c <codexHookArg(definition)> app-server` in its own process group under the run's env and a wall-clock bound (default 15 s, `timeoutMs`), sends the JSON-RPC `initialize` / `initialized` / `hooks/list` sequence over stdio, and resolves with the first hook in the reply whose `source` is `sessionFlags`, `eventName` `preToolUse` and `command` exactly the guard definition's, taking its `key` and `currentHash` as reported — never hardcoding or computing them. It rejects on a JSON-RPC error, on the child exiting before the reply, on a timeout, on stdout passing `TRUST_PROBE_MAX_OUTPUT_BYTES` (1 MiB) before the reply, and when no session-flag PreToolUse hook carries this command, and kills the child's whole process group whether it settles by success, failure, or timeout. `codexHookTrust` caches the answer in `.tumwater/state/codex-hook-trust.json` (never creating the `.tumwater` directory, so a hand run with no root writes nothing), keyed by the trimmed `<bin> --version` output plus `JSON.stringify(definition)`; a hit spawns no `app-server`, and a different codex version or a changed definition (a changed `timeout` included) looks up again. The version half of that key comes from a probe capped at a third of the deadline, and a probe that fails, exceeds that slice, or exceeds `TRUST_PROBE_MAX_OUTPUT_BYTES` reports `""`; such a probe-less lookup bypasses the cache in both directions — it consults no entry and writes none — because an entry keyed without a version would be a hit for every later probe-less run and could carry one codex build's `trusted` verdict across an upgrade (BUGS.md 2026-11-19), and an entry keyed on a flooded log would never match a clean probe while bloating the cache file. So the probe's outcome is not a fact the caller may assume when deriving a cache key by hand (BUGS.md 2026-11-17 quarantine). It requires no login and makes no model request.

**Binds.** `src/agent/codex/codex-hook-trust.ts` (`lookupCodexHookTrust`, `codexHookTrust`), `src/paths.ts` (`codexHookTrustPath`).

**Pinned by.** `test/codex-hook-trust.test.ts` — "a lookup returns the fake's key and sha256: hash", "a second codexHookTrust with the same version and definition starts no app-server", "a changed definition timeout looks up again", "a changed --version output looks up again", "a hanging fake rejects within timeoutMs and its child is gone afterwards", "a fake whose list holds no matching hook rejects with the message" and "root undefined looks up and writes no file". The cache-robustness half — a cached value that is not a `{key, hash}` pair is ignored and re-looked-up, whichever version half the probe produced — is pinned by "a corrupted cache entry is ignored and re-looked-up" and "a corrupted cache entry is ignored when the --version probe times out and reports no version", and the probe-less bypass (no read, no write) by "a lookup whose --version probe times out caches nothing and reuses nothing". The bounded-capture half — a version probe flooded past `TRUST_PROBE_MAX_OUTPUT_BYTES` reads as probe-less and caches nothing, and a `hooks/list` stream flooded past it is rejected inside the deadline instead of being waited out — is pinned by "a --version probe whose output floods the capture cap keys nothing and caches nothing" and "an app-server that floods stdout is cut off by the cap, not waited out to the deadline".

### INV-CW6: a codex run carries the guards' hooks and their trust entries together or neither, and never `--dangerously-bypass-hook-trust`

**Guarantee.** The codex backend's `invocation` reads the trust its `prepare` step resolved for every guard definition at the run's (home, definition) and, only when ALL are `trust` results, passes two `-c` values to `codexArgs` — `codexHookArg(definitions)` installing every PreToolUse hook group (the write guard's `apply_patch` and the kill guard's `Bash`) as one inline array, and `codexHookTrustArg(trusts)` trusting them all in one `hooks.state` table (codex is last-wins on the same key, so the groups cannot ride two `-c` values) — which land together after the harness's own `-c` keys and before `-m`, on a fresh (`exec`) and a resumed (`exec resume`) run alike. With any definition `off`, or with no state (no `prepare`), it passes neither, so today's argv is unchanged: the together-or-neither rule covers both definitions. The passthrough cannot add them, because `hooks` keys are reserved. No codex argv ever contains `--dangerously-bypass-hook-trust`, which would run the target repo's own `.codex` hooks unreviewed and add an `error` item to every run's stream.

**Binds.** `src/agent/codex/codex-args.ts` (`codexArgs`, `CodexArgOptions.guardArgs`), `src/agent/codex/codex-write-guard.ts` (`codexHookArg`, `codexHookTrustArg`), `src/agent/codex/codex-kill-guard.ts` (the second definition) and `src/agent/codex/codex-backend.ts` (`invocation`).

**Pinned by.** `test/codex-args.test.ts` — "codexArgs places guardArgs after the harness -c keys and before -m on fresh and resumed runs (part 6/9)" and "codexArgs omits guardArgs when unset"; `test/codex-run.test.ts` — "a fresh and a resumed run carry the write guard's hook and trust, and never bypass hook trust (part 6/9)" and "a codex run whose trust lookup fails carries neither guard -c value (part 6/9)".

## Kill guard: a run's bash tool never kills processes by pattern

### INV-KG1: a `bash` call that kills by pattern is refused at pi's tool layer, naming `kill $!` and the run's exit sweep

**Guarantee.** The bundled `kill-guard` pi extension (loaded on every pi run) blocks a `bash` `tool_call` whose command `patternKillRefusal` refuses, returning the refusal as the tool's error. It refuses `pkill`/`killall` spelled as a command word (behind a command-boundary so a line that only mentions them passes), and a command that reads the process table (`ps`/`pgrep`) and feeds it into `kill`, whether through `xargs … kill` or a `$(ps|pgrep)` substitution next to a `kill`. A specific-PID kill like `kill $!` and a command that only reads or mentions the table pass, as does a non-string command, a missing input, or any non-`bash` tool. It fails open like the write guard: an unexpected failure lets the call through rather than stopping every bash command of the run, and the run's prompt rule (KILL_BY_PID_RULE) and its process-group sweep stay as the backstops.

**Binds.** `src/agent/kill-guard.ts` (`patternKillRefusal`, `PATTERN_KILL_REFUSAL` — the rule, shared with claude) and the pi adapter `src/pi-extension/kill-guard.ts` (`guardKillToolCall`, the default export), loaded by `src/pi/pi-args.ts` (`bundledExtensionPaths`).

**Pinned by.** `test/kill-guard.test.ts` — "pkill and killall used as a command word are refused", "ps or pgrep output fed into kill is refused", "commands that only read or mention the process table pass", "non-bash tools and malformed calls pass (fail-open)" and "the extension registers the guard as the tool_call handler"; `test/pi-args.test.ts` — "piArgs loads the context-shake extension right after bounded-output" and "piArgs no longer loads the role-notes extension (notes ride tumwater-notes)".

### INV-KG2: a claude run's Bash tool refuses pattern kills through a PreToolUse hook beside the write guard's

**Guarantee.** Every claude run's `--settings` value is one JSON object whose `hooks.PreToolUse` array holds the unchanged "Edit|Write" write-guard group and a "Bash" group that runs the compiled claude-kill-guard-hook.js with this process's node (`nodeFallbackExec`, HOOK_TIMEOUT_SECONDS). The hook reads the payload (`tool_name` "Bash", `tool_input.command` through `patternKillRefusal`) and prints a `deny` decision with exactly PATTERN_KILL_REFUSAL as its `permissionDecisionReason` when the command is a pattern kill. A specific-PID kill like `kill $! 123`, a bare `ps aux` read, any non-Bash tool, and a payload too broken to read print nothing — the call runs — the same fail-open shape as the write guard's hook.

**Binds.** `src/agent/kill-guard.ts` (the rule), `src/agent/claude/claude-kill-guard.ts` (the payload reader), `src/agent/claude/claude-kill-guard-hook.ts` (the hook entry point), `src/agent/claude/claude-write-guard.ts` (the two `PreToolUse` groups in the `--settings` value) and `src/agent/claude/claude-args.ts` (the `--settings` flag).

**Pinned by.** `test/claude-kill-guard.test.ts` — "a claude run's --settings carries the write guard's group and a Bash kill-guard group", "a Bash payload that pattern-kills is denied with the refusal as its reason" and "the kill-guard refusal reads only a Bash tool's command".

### INV-KG3: a codex run's Bash tool refuses pattern kills through a trusted PreToolUse hook beside the write guard's

**Guarantee.** Every codex run carries two PreToolUse hook definitions — the write guard's `apply_patch` group and a `^Bash$` kill-guard group running the compiled codex-kill-guard-hook.js with this process's node (`nodeFallbackExec`, HOOK_TIMEOUT_SECONDS) — in ONE `hooks.PreToolUse` `-c` value, and trusts both through one `hooks.state` value whose entries come from codex's own `hooks/list`. One batch trust lookup (`lookupCodexHookTrusts`) spawns a single `app-server` with the whole definition set installed, so the keys it reports are the positions the run carries, resolves each definition by its exact `command`, and rejects unless EVERY definition matches; `codexHookTrusts` caches the answers per codex version and definition, under INV-CW5's rules. The hook reads the payload (`tool_name` "Bash", `tool_input.command` through `patternKillRefusal`) and prints a `deny` decision with exactly PATTERN_KILL_REFUSAL as its `permissionDecisionReason` when the command is a pattern kill. A specific-PID kill like `kill $!`, a bare `ps aux` read, an `apply_patch` payload, any non-Bash tool, and a payload too broken to read print nothing — the call runs — the same fail-open shape as the write guard's hook. A failed lookup for any definition leaves the run carrying neither `-c` value (INV-CW6 covers both definitions), never `--dangerously-bypass-hook-trust`.

**Binds.** `src/agent/kill-guard.ts` (the rule), `src/agent/codex/codex-kill-guard.ts` (the payload reader and the definition), `src/agent/codex/codex-kill-guard-hook.ts` (the hook entry point), `src/agent/codex/codex-write-guard.ts` (`codexHookArg`, `codexHookTrustArg` — both definitions in one value), `src/agent/codex/codex-hook-trust.ts` (`lookupCodexHookTrusts`, `codexHookTrusts`) and `src/agent/codex/codex-backend.ts` (`codexGuardDefinitions`, `prepare`, `invocation`).

**Pinned by.** `test/codex-kill-guard.test.ts` — "codexKillRefusal denies a pattern kill and passes every other payload", "the hook codex runs denies a Bash pattern kill with the refusal as its reason and stays silent otherwise", "codexKillGuardDefinition's command round-trips a tricky nodeBin through sh -c and still denies a pattern kill" and "codexHookArg carries both definitions in ONE hooks.PreToolUse value and codexHookTrustArg both trusts (part 2/2)"; `test/codex-hook-trust.test.ts` — "a lookup returns the fake's key and sha256: hash" and "a second codexHookTrust with the same version and definition starts no app-server"; `test/codex-run.test.ts` — "a fresh and a resumed run carry the write guard's hook and trust, and never bypass hook trust (part 6/9)" and "a codex run whose trust lookup fails carries neither guard -c value (part 6/9)".

## Run deadline progress grace: a fired deadline grants at most one short grace, and a run reaches that branch at most once

### INV-CX1: the run deadline arms the 250 ms progress grace once, and "once per run" equals "once per deadline"

**Guarantee.** `startDeadlineWatch`'s grace is armed once per run, not once per deadline moment: `graceArmed` is a closure local reached once per `startPiWatchdogs` call, so a run whose count was flat at a deadline gets at most one short (250 ms) re-check before the discard. That is the same grant a per-deadline reading would give, because a run reaches the grace branch at most once — an authoring run has a single deadline firing, and a gate run's earlier base deadline is handled by its one-time extension (the `extended` guard), never by the grace, so only the final deadline firing can arm it. A run still flat after its single grace — or one that never produced a progress event — keeps the discard path; a run that proves progress in the grace is classified `timedOutProgressing` (resumed like a quiet kill, not re-read from scratch). A genuinely stalled run is never granted two graces, and a progressing gate run is never left without one.

**Binds.** `src/pi/pi-watchdogs.ts` (`startDeadlineWatch`, `fireDeadline`, `graceArmed`, `extended`).

**Pinned by.** `test/pi-watchdogs.test.ts` — "a deadline whose checkpoint read the same drained count resumes a run that proves progress in the grace (regression)", "a gate run's extension is one-shot: the second deadline kills it at twice the budget" and "an authoring run is not extended even while it is progressing"; `test/runner-4.test.ts` — the 3500-vs-3000 deadline pin.

## Gate attribution at main's tip: a twice-failed check is decided at once, never by waiting on the main watch

### INV-CY1: a twice-failed gate check is attributed at main's tip at once, named failures by a re-run and nameless ones by the gate command

**Guarantee.** A pre-check that fails twice (naming no known main failure and no recorded flake) is decided against main's tip immediately, under any config, with no watch wait and no pin kept pending the main watch. When the failure names tests, they are re-run alone on main's tip when a re-run command is in effect, else main's full check runs fresh: a test that passes there is the change's (green tip rejects it), and one that fails there too is main's (the change goes on to review). When the failure names no test (a compile or lint error, a crash), the gate command itself runs fresh at main's tip: green there rejects the change, red there too makes the failure main's, and a run that reaches no verdict — an environmental skip, no declared command, or a mirror that never came up — falls back to the verdict cache's red at that exact tip, which attributes the nameless failure to main even when it names no test; only when no such red exists does an unavailable verdict reject, with the reason attribution could not be made as its first reason.

**Binds.** `src/review/review-precheck.ts` (`gateBuildPrecheck`), `src/baseline/main-red.ts` (`mainTipGateVerdict`, `mainTipFailures`, `rerunAtMainTip`).

**Pinned by.** `test/review-precheck-watch.test.ts` — "a twice-failed gate with no re-run command runs main's check fresh", "a twice-failed gate whose base the watch checked red is rejected for the failures main does not share", "a twice-failed gate asks main's tip even when the watch has not caught up" and "a twice-failed gate re-runs only its failing tests on main's tip, not main's check"; `test/review-precheck-main-tip.test.ts` — "mainTipGateVerdict is green when the gate command passes at main's tip", "mainTipGateVerdict is red with the failing tests when the gate command fails at main's tip", "mainTipGateVerdict is unavailable when the check is skipped (no declared check)" and "mainTipGateVerdict is red from the tip's recorded red when its fresh run is skipped".

## Red main: it excuses only its own failures, and its failures are re-run alone

### INV-CZ1: a red main never keeps a change for a failure main does not share

**Guarantee.** A pre-check that fails twice while main's verdict is red is judged against main's failures (the red's named tests, the watch's newest known failures and the quarantined tests): a check that names only those goes on to review; one that names any other test is rejected for those tests, as on a green main. A check that names no test is decided by the gate command at main's tip: failing there too makes it main's, while passing there rejects it. A red that names no test is first asked about the change's named tests by re-running them on main's tip, when they can be. The known-failure read survives a restart into a red main: the previous generation's newest saved red seeds it at startup, so a change that adds no new failure is excused even before this generation's watch settles a verdict. When the fresh check of main's tip reaches no verdict (it skips, or ran while the host slept), the verdict that very tip already carries answers: a cached red keyed to that exact sha, naming a complete set of failing tests, attributes the change's failure as main's; an ancestor's red, a red naming no test, and any cached green still answer nothing for that subtraction, and the change is convicted with the unavailable reason leading. The gate command's nameless arm reads the same cache more permissively — a red keyed to the exact sha answers there even naming no test, because a nameless failure has no tests to subtract — and only an absent such red convicts. In every rejection the deciding attribution is `reasons[0]` — the line `mergeFailureReason` quotes — with the check's own output after it.

**Binds.** `src/review/review-precheck.ts` (`gateBuildPrecheck`, `attributeOnRedMain`, `rejectionReasons`), `src/baseline/main-red.ts` (`rerunAtMainTip`, `recordedRedAtTip`, `recordedRedEntry`, `mainTipGateVerdict`), `src/baseline/main-baseline.ts` (`persistBaselineVerdicts`, `baselineCache`), `src/baseline/main-known-failures.ts` (`seedKnownFailures`).

**Pinned by.** `test/review-precheck.test.ts` — "a gate failure of a known failure plus another test is rejected for the other test", "a restart that restores a red main excuses the failures that saved red names", "a skipped check of main's tip still excuses what main's recorded red at that tip names", "a gate failure naming no test goes on to review when main's gate command fails too" and "a nameless pre-check failure that also fails main's tip goes on to review"; `test/review-precheck-watch.test.ts` — "a failing test the re-run finds failing on main's tip too is main's, and the change goes on" and "a twice-failed gate on a red main that names no test goes on to review"; `test/main-red-tip-failures.test.ts` — "a full check of main's tip that skips falls back to that tip's recorded red" and "a recorded red naming no test leaves the tip's verdict unavailable"; `test/main-baseline-persist.test.ts` — "a restart reloads a saved red with its failing tests, and a new run keeps them".

### INV-CZ2: the main watch runs the full check at most once per `check.fullIntervalMinutes` when the failing tests can be re-run alone

**Guarantee.** With a re-run command in effect (`check.rerunCommand`, or an npm `test:rerun` script) and a complete list of failing tests, the watch confirms a red tip by re-running only those tests on the same tree, never the full check a second time. A test that passes alone is quarantined, and the red narrows to the tests that failed again; none failing again records the tip green. A re-run that reaches no verdict leaves the first red standing. The heal prompt and the `<main-red>` note name that re-run command for the healer. The full check itself runs at most once per `check.fullIntervalMinutes` (default 60) on main's latest tip, and only while a non-exempt code commit sits above the newest verdict a full check actually produced (`checkedAt`, part 2a/4); a verdict without `checkedAt` reads as due now, a doc-only range inherits green and starts no run, and `fullIntervalMinutes: 0` restores one full run per new code head. The deterministic diff rules run on every new head either way, and a red anchor is re-checked on the next new head, never delayed by the hour.

**Binds.** `src/baseline/main-watch.ts` (`createMainWatch`), `src/baseline/main-baseline.ts` (`settleRedByRerun`), `src/build/build-check-rerun.ts` (`rerunTests`, `rerunCommandLine`), `src/build/build-check-detect.ts` (`rerunCommandOf`), `src/baseline/main-red.ts` (`queueCulpritHeal`, `mainRedHealNote`).

**Pinned by.** `test/main-watch-failures.test.ts` — "a red tip is confirmed by re-running only its failing tests: the full check runs once", "a red whose failing tests all pass when re-run alone is recorded passed and quarantined" and "a re-run that reaches no verdict leaves the first red standing, with no second full run"; `test/main-watch.test.ts` — "a culprit's heal prompt names the command that re-runs only its failing tests".

### INV-CZ3: the main watch's full check runs in its own mirror, so no `_gate-main` pass waits behind it

**Guarantee.** The main watch's full check — which runs at most once per `check.fullIntervalMinutes`, on main's latest tip, and only while a non-exempt code commit sits above the newest verdict a full check actually produced — runs in its own `_main-full` mirror, queued on its own in-flight pass. The per-head deterministic diff rules and the review gate's main-tip verdict (`mainTipVerdict`) run in the shared `_gate-main` mirror and never wait behind a full run: a new head's diff rules finish and a gate's main-tip re-run completes while a full run is still in flight. `poll` starts the rules pass and, when the full check is due, the full-check pass independently; `idle()` resolves only after both passes and the watch's housekeeping have finished. A head that moves while a full run is in flight is checked on the latest tip by the next poll.

**Binds.** `src/paths.ts` (`fullMainWorktreePath`), `src/baseline/main-red.ts` (`withFullMainTipWorktree`, `queueBehindFullMain`), `src/baseline/main-watch.ts` (`createMainWatch`'s rules pass and full pass), `src/baseline/main-baseline.ts` (`checkMainBaseline`'s worktree-scoped in-flight key, so the full pass and a gate's check of the same SHA never join each other).

**Pinned by.** `test/main-watch-mirror.test.ts` — "the full check runs in _main-full, a mirror the gate's main-tip verdict does not use" and "the full check's run happens in _main-full, and the gate's main-tip verdict is served from _gate-main"; `test/main-watch.test.ts` — "idle() drains a slow full run".

## Director leftover: a kept pin owes an authoring run only while no queue entry will settle it

### INV-DA1: the director's `leftoverPending` is owed by a kept pin whose change has no queued entry

**Guarantee.** The director is owed a leftover authoring run exactly while its kept merge pin has no queued entry to settle it. A pin with no queued entry is always owed (the leftover run re-pins the held change — a non-terminal merge failure's kept pin, or a crash between the commit and the queue write). A pin whose entry is still draining is owed nothing: both of leftover recovery's queued-pin arms end `skipped` and re-queue nothing — `relief_wait` with a second commit held on the branch, `already_queued` without one — so offering the run every poll is pure waste (BUGS.md 2026-11-04 for the relief-wait spin, 2026-11-09 for the same spin with no second commit, ~3 skipped runs a minute for the whole queue wait). The held commit is never stranded by the suppression: it stays on the branch, and once the drain deletes the pin, the director's next run (any reason, e.g. a new inbox prompt) takes leftover recovery's no-pin branch and re-pins it. The queued entry's drain deletes the pin, which clears `leftoverPending` on its own. A held tail that CONTAINS the pinned commit rejoins the pin instead of waiting beside it: the tip is the pin plus the role's own later work, so recovery re-points the role's merge ref to the tip and ends `pinned` — one combined change for the drain, the worktree reset, nothing discarded. A held tail that does not contain the pin (a reset or rebase left the pinned commit a sibling) is still held and the run ends `skipped`, because adopting such a tip would orphan the pinned commit. A contained tail is never joined while the role's change holds a live in-flight merge-marker record — invariant 3's one change per role must not have its sha re-pointed under the merge slot (BUGS.md 2026-11-23: an undrainable pin plus a held tail ended every run of a blocked role before authoring, team-wide).

**Binds.** `src/scheduling/scope.ts` (`directorPinOwedRun`), `src/scheduling/skip.ts` (`leftoverPending`), `src/runner/runner-leftover.ts` (`relief_wait`, `already_queued`, `joinHeldTailIntoPin`, `joinableHeldTail`, the no-pin `aheadOfMain` re-pin).

**Pinned by.** `test/orchestrator-scheduling.test.ts` — "a director with a live draining pin and a second commit on its branch is not offered leftover" (the held-commit case, the first bug) and "a director with a stale merge pin is due as leftover, but a live draining pin is not" (the kept pin owed and the queued pin not, the second bug's rule). `test/runner-leftover.test.ts` — "a commit held on the branch beside the role's own pin waits (relief_wait), never reset away" and "a held tail that does NOT contain the pin still waits beside it: nothing is re-pointed" (the held tail that stays held), "a held tail that contains the role's own pin joins it instead of waiting beside it" (the join: ref re-pointed to the tip, one fresh `merge_queued`, branch never reset) and "a held tail is not joined while the role's change is in flight: the wait keeps the old pin" (the in-flight guard).

### INV-DA2: a director run with a queued prompt and an under-cap kept pin declines to dequeue the prompt

**Guarantee.** When the director holds a kept merge pin that leftover recovery will END on (the `pinned` arm — a live pin under the conflict cap) while a user prompt is queued, the run admits itself promptless (`recoveryOnly`) and does not dequeue the prompt: the ending recovery would otherwise re-queue it unrun, starving the request in a dequeue/requeue churn while the pin cannot clear (BUGS.md 2026-11-11). The prompt stays in the inbox untouched until the pin's drain merges it, when the next eligible run serves it. A pin at the conflict cap is instead handed back or discarded — those recovery arms author WITH the run's prompt — so `recoveryOnly` stays false there and the prompt is served, never held.

**Binds.** `src/runner/runner-run.ts` (`runOncePhase`'s `recoveryOnly` via `pinnedRetrySha`), `src/run/run-resume.ts` (`buildRunStartPrompt`, the decline branch).

**Pinned by.** `test/runner-leftover-recovery.test.ts` — "a director run with queued prompt and an under-cap pin declines to dequeue it and re-pins the leftover" and `test/run-resume.test.ts` — "a recoveryOnly run with a queued prompt returns a promptless plan without invoking runPrompt".

## The gate's policy scans: a budgeted gate always runs the repo-wide scans, so a new offender fails its own merge

### INV-DB1: a budgeted gate always selects the repo-wide policy scans for any code or data-file change, even when the time budget would crowd them out

**Guarantee.** The gate's affected-test selection (`test/affected-tests.ts`) ranks the repo-wide policy scans — the tests that read every file and fail on any offender anywhere (comment width, the design-doc status scan, the glossary-table sync scan, unused exports, the final-newline scan, the brace-list readers doc scan, the invariants register's citation honesty, the archive heading duplicate scan, the live-vs-archive duplicate scan, the test temp-dir guard, retired names, the stray-placeholder scan, the unlanded-series-claim scan, the backlog filing-stamp scan, the validation-gaps scan, the runtime-dependency scan, the timing-bound scan, the live bug-duplicate scan, the live planned-duplicate scan, the live questions-duplicate scan, plain-terms vocabulary, the qa menu-completeness scan, the seen-title-guard scan) — at distance 0 for any change to `src/` or `test/` code when nothing nearer reaches them, ahead of a test that imports the changed module; one an import chain already reaches keeps that nearer distance. A second arm does the same for data: `POLICY_SCAN_DATA` maps each scan that reads data files to the files it reads — the live backlog files, the two archives, the `plans/` design docs, `docs/glossary.md`, `docs/invariants.md`, and every tracked file for the final-newline scan — and a change to a file in a scan's set ranks that scan at distance 0 too, force-kept like the code arm's, because the scans police those files as data and a malformed edit is the change that could violate them. Either way the budget (`fitBudget`) keeps them in the run even when the time budget would otherwise leave them out — registration in the set is the whole of that guarantee, since a scan's distance never saves it: a scan with a distance that reaches it is force-run, its cost paid first, and only what is left of the budget is spent on the rest. A scan with no distance (the change mapped to no code and to no data file the scan reads, so no new offender is possible) is ranked like every other test and not force-kept. The scans are the only tests that catch a new policy offender, so leaving them out of a budgeted gate is what let new offenders merge and leave main red (BUGS.md 2026-11-05): a change that adds one must fail the gate that merges it. A new repo-wide policy scan joins `POLICY_SCANS` in `test/affected-tests.ts` to inherit this guarantee, and one that reads data files joins `POLICY_SCAN_DATA` beside it so a change to those files selects it too; one added to the tree and left out of the set ranks behind the change's own importers and the budgeted gate passes over it, which let a raw-`os.tmpdir()` offender merge and leave main red (BUGS.md 2026-11-19).

**Binds.** `test/affected-tests.ts` (`POLICY_SCANS`, `POLICY_SCAN_DATA`, `isPolicyScan`, `selectAffected`, `fitBudget`), `test/test-runner.ts` (`affectedTestFiles`, the `--budget` path that calls `fitBudget`).

**Pinned by.** `test/affected-tests.test.ts` — "a repo-wide policy scan ranks at distance 0 for a code change, ahead of a direct importer" (the ranking, including that a doc change no data map names reaches no scan), "a data-file change ranks each scan that reads the file at distance 0, and no other scan" (the data arm over the real compiled graph, the code arm preserved, and every `POLICY_SCAN_DATA` key a `POLICY_SCANS` member), "a policy scan is in the gate's run even when the budget would crowd it out" (the force-keep) and "the real tree's registered policy scans survive a budget that fits only one file" (each scan that test names, over the real compiled graph — a name it carries that `POLICY_SCANS` no longer registers fails it; the pin does not see a scan registered in the set but left out of that list, or one added to the tree and left out of both, so `POLICY_SCANS` stays the one place a scan is registered).

## A closed stdout pipe: a CLI command ends quietly when the reader stops reading

### INV-DC1: a CLI whose stdout or stderr pipe reader closes exits 0, never an uncaught EPIPE crash

**Guarantee.** The CLI entry (`src/cli.ts` main) installs an `error` listener on
`process.stdout` and `process.stderr` before any command writes: a write that fails EPIPE — the
reader (`head`, a `grep` a follow view pipes into, a `tee` that died) closed the pipe — exits 0
quietly, because the output up to the close was delivered and a follow view's only purpose is
its stdout. Without the listener Node throws that failure from the event loop as an uncaught
exception: a stack trace and a crash exit where the reader deliberately stopped reading, and on
`tumwater start` a crash that takes the whole team process down. Any other write error (ENOSPC,
EIO) still throws through the normal uncaught-exception path, so a real failure is never turned
silent.

**Binds.** `src/cli.ts` (`main`), `src/errno.ts` (`errCode`).

**Pinned by.** `test/cli-epipe.test.ts` — "a follow view whose stdout pipe closes exits 0
quietly, not with an EPIPE crash".

## Compaction evidence: the parser marks a session compacted only on a completed compaction

### INV-DD1: `compacted` records a compaction the session holds, so a run that only saw a `compaction_start` is never treated as compacted

**Guarantee.** `PiStreamParser` sets `compacted` from a `compaction_end` event that carries a
result object and is not `aborted: true`, or from an `entry_appended` event whose `entry` is
itself a `compaction` entry; a `compaction_start` on its own never sets it, neither does an end
whose `result` is absent (pi's failed and cancelled arms), nor an `entry_appended` of any other
entry type (a `context_edit`, a message). The flag is
monotonic: one completed compaction stands. The reason is what real pi 1.5.2 did at a
checkpoint: its fire-and-forget `compact()` emitted `compaction_start` and pi then exited once the
aborted turn settled, so a start-only stream proved nothing was written. Reading the start as
compaction made every checkpoint abort look like a context-ceiling cut-off — the no-change
warning blamed the ceiling, and the resume bridge promised a summary that does not exist
(BUGS.md 2026-11-18). The flag feeds `diagnoseNoChange`'s `checkpointAborted` arm and the
cut-off resume decision, so the evidence rule is what keeps an uncompacted session from being
resumed as compacted. The second arm is what a checkpoint produces now: the extension writes its
compaction entry as a `turn_end` boundary draft (`src/pi-extension/checkpoint.ts`), and pi
appends that entry and emits `entry_appended` for it (`_commitBoundaryDrafts`), so the entry is
already in the session when the event fires — the same completion bar a completed `compaction_end`
meets, and no `compaction_end` ever reaches a print-mode run's stream for it. A compaction event
still counts as forward progress for the hang
watchdog whether or not it completes — the two rules are decided separately. The count of completed
compactions (`compactions`) follows the same evidence rule as the flag, read as a number: each
completed `compaction_end` and each `entry_appended` of a `compaction` entry adds one, and a start,
an aborted or failed end, or any other entry type adds none, so the flag and the count can never
disagree about what counts. Each completed compaction is also classified by its payload's
`details.kind`: only `"checkpoint"` — the shape `src/pi-extension/checkpoint.ts` writes on the entry
it drafts — counts as checkpoint-driven (`checkpointCompactions`); a payload carrying no `kind`
(pi's own `compact()` details, or none at all, as the claude translator emits) counts toward the
total only, so `compactions` never shows fewer than `checkpointCompactions` and `tumwater report`
can never rank more checkpoint compactions than compactions for a role. The claude
translator, whose `system/compact_boundary` marker appears only after claude has rewritten the
context, therefore emits the completed pair rather than a bare start.

**Binds.** `src/pi/pi-stream.ts` (`applyCompaction`, `isCheckpointOrigin`, `countProgress`,
`compacted`, `compactions`, `checkpointCompactions`),
`src/agent/claude/claude-stream.ts` (`compact_boundary`), `src/verdict/no-change.ts`
(`checkpointAborted`), `src/agent/agent-settle.ts` (`resultFromParser`).

**Pinned by.** `test/pi-parser.test.ts` — "parser records that pi auto-compacted the session",
"parser counts a completed compaction from either arm, never more than one per event",
"parser ignores a compaction_end that aborted or failed", "a boundary-draft compaction
entry_appended marks the session compacted" and "an entry_appended of any other entry type is
not compaction evidence", "the parser splits the compaction count by origin: only a checkpoint's
details kind counts" and "the origin split sums across a mixed run: one checkpoint-driven and one
automatic rewrite"; `test/run-usage.test.ts` —
"fold counts compactions from every run and reset clears the window" and
"fold splits the compaction window by origin, and reset clears both counters"; `test/runner-interrupted.test.ts`
— "a checkpoint abort whose compaction never completed is not a cut-off and arms no resume" and
"a run cut off at the context ceiling warns, skips backoff, and resumes";
`test/claude-stream.test.ts` — "retries and compaction translate to the canonical events the
transcript renders".

## The GitHub issues mirror: its re-offer holds each have one home, and its read's counts are the ledger's

### INV-DE2: an unsettled director run returns its issue prompt and shortens the mirror's hold to one retry interval

**Guarantee.** A director run that dequeued a mirror-composed issue prompt and recorded no verdict
— a checkpoint abort, an error, an abort — is unfulfilled on both sides of the mirror. Its prompt
must go back to the inbox: `noChangeArm` re-queues a cut-off through `requeueForResume` and a
checkpoint abort through `requeueUnfulfilled` (`src/run/run-verdict.ts`). A checkpoint abort is
deliberately not a cut-off, because the session was never compacted (INV-DD1), so no resume is
armed for it — `resumePending` and `resumePromptFile` stay unset, even for a role's per-role
prompt. And the ledger's `queued` record must not keep the issue out of the next offer: the
record's 24 h hold is the default only, and `issueQueueHoldMs`
(src/github/github-issues-state.ts) is the one place that reads a record's own
`recheckAfterMs`, falling back to the default for anything that is not a finite non-negative
number so a hand-edited ledger cannot turn the hold into a per-poll retry loop.
`releaseIssueRetryHold` (src/github/issue-outcome.ts) restarts the record's hold at the release
time and writes that shortened span (`ISSUE_RETRY_HOLD_MS`, an hour — never 0) for a director run
that recorded no verdict and left no pinned change (`DIRECTOR_PINNED_RESULTS` in src/runner/runner-run.ts).
A run that committed its mirroring entry instead restores the full timed hold
(`restoreIssueTimedHold`), because that entry reaches the mirror's `mirrors` set when the merge
lands and a re-offer in between would mirror the issue twice — and a retry release from an
earlier unsettled run may already have shortened the record it inherits,
and only for a prompt opening `GitHub issue #<n>` (`queuedIssueNumber` in src/github/issue-queue.ts
reads the number from the same phrase that blocks the queue, so a prompt merely mentioning an issue
names nothing). A recorded decline or fix already holds the issue by its own record, so that run
shortens nothing; a `queued` record `queueOneIssue` rewrites fresh, so a shortened hold never
outlives the next queue.

**Binds.** `src/run/run-verdict.ts` (`noChangeArm`), `src/verdict/no-change.ts`
(`checkpointAborted`), `src/inbox/pending-prompt.ts` (`requeueForResume`, `requeueUnfulfilled`),
`src/github/github-issues-state.ts` (`issueQueueHoldMs`, `ISSUE_RETRY_HOLD_MS`, `queued`),
`src/github/issue-queue.ts` (`nextIssuePrompt`, `queuedIssueNumber`),
`src/github/issue-outcome.ts` (`releaseIssueRetryHold`, `restoreIssueTimedHold`),
`src/runner/runner-run.ts`
(`DIRECTOR_SUCCESS_RESULTS`, `DIRECTOR_PINNED_RESULTS`).

**Pinned by.** `test/run-verdict.test.ts` — "a checkpoint-abort director run puts its issue prompt
back in the queue and arms no resume", "a checkpoint-abort role run returns its per-role prompt
without arming a resume" and "a checkpoint-abort no_change is not a cut-off and its warning names
the real cause"; `test/runner-interrupted.test.ts` — "a checkpoint-aborted director
run on an issue prompt returns it and shortens the mirror's hold", "a director run that commits
without an ISSUE line keeps the mirror's timed hold" and "a checkpoint abort whose compaction
never completed is not a cut-off and arms no resume"; `test/github-issue-queue.test.ts`
— "an unsettled run's shortened hold re-offers the issue next interval, and a broken value falls
back to 24 h" and "a queued issue is not re-offered within 24 h, then is offered again; a declined
issue waits for its updatedAt; a fixed issue is never offered"; `test/github-issue-outcome.test.ts`
— "an unsettled director run releases the 24 h hold to one retry interval, and the queue
re-offers" and "a non-issue prompt, a missing record, and no ledger all release nothing".

### INV-DE3: the issues read's counts are the ledger's, so a filtered or following frame restates them

**Guarantee.** `issuesHeader` (src/github/github-issues-render.ts) takes both of the list header's
counts from the ledger it was handed — `openCount` from `open`, `closedCount` from `closedRows` —
and `renderIssues` prints those, never a count of the rows it was given. The rows and the counts
can legitimately differ: `--grep` hands the renderer only its kept rows while each row keeps its
whole-list position, and `-f/--follow` renders a fresh read per frame. A count taken from the rows
would therefore report a filter's subset as the whole mirror (a frame reading `0 open, 1 closed by
tumwater` over a mirror with two open issues), and a follow's frames would disagree with each other
whenever the filter or the scan changed between them. `tumwater issues --show <n>`'s out-of-range
refusal follows the same rule in the other direction: it counts the whole positioned list, which
holds the issues tumwater closed as well as the open ones, and says `holds <N> issues`, never
`open issues`, because position N addresses both kinds.

**Binds.** `src/github/github-issues-render.ts` (`issuesHeader`, `IssuesHeader`, `renderIssues`),
`src/cli/cli-query-commands.ts` (`cmdIssues`, `cmdIssuesShow`).

**Pinned by.** `test/github-issues-render.test.ts` — "the header's counts are the ledger's, so a
filtered frame restates nothing"; `test/cli-issues.test.ts` — "issues lists the issues tumwater
closed after the open ones, under a header counting them" and "issues --show <n> past the end fails
with the quarantine detail's wording"; `test/cli-issues-follow.test.ts` — "issues -f --grep keeps
the whole-list numbering and repaints its no-match line".

### INV-DE4: the mirror counts a declined issue as settled, so its standing banner clears

**Guarantee.** `isDeclinedHold` (src/github/github-issues-state.ts) is the one gate deciding when a
director-declined issue still holds its row: true exactly when the ledger's `declined` record for the
row's number carries an `updatedAt` equal (exact string equality, never `Date.parse`) to the row's
change stamp — `changeStamp` (src/github/github-issues-state.ts): the row's `changedAt` when the scan
set one, else its `updatedAt`. An edit a maintainer stands behind is the signal that the issue is
worth another look; an untrusted comment's bump moves GitHub's `updatedAt` but not the stamp, so it
cannot re-offer the issue. A record stamped with a string the row never carries matches nothing, so
it fails open and the issue is offered again. Both readers ask it: `githubIssuesSummary`'s
`unmirrored` fold drops such a row, and `nextIssuePrompt` (src/github/issue-queue.ts) skips it — and
also skips a row whose comment read is still owed (`commentsOwed`: the row carries comments and its
`commentsReadAt` lags its `updatedAt`), so a thread the scan has not filtered is never offered. The same readers ask one more gate for a
mirrored row: `isMirroredChanged` (src/github/github-issues-state.ts) is true exactly when the row
is mirrored, the ledger's `mirrored` record for its number carries an `updatedAt` differing from
the row's change stamp (exact string equality again, so a mismatch fails open toward offering), and then
`nextIssuePrompt` offers the issue again — its preamble naming the edit or comment — so the
director updates the existing entry in place, and the fold counts it as waiting. The scan
(src/github/issue-scan.ts `recordMirroredBaselines`) writes that record when it first observes the
mirror, holds it through an edit, and moves it to the edited state once the queue has re-offered;
no record, or an equal one, reads unchanged. So the standing blue `github-mirror` banner —
titled `GitHub issues are waiting to be mirrored`, whose clause counts `unmirrored` — can never keep
telling the operator that the director still owes work on an issue tumwater has already refused, while
an issue merely inside its `queued` hold still counts as waiting. The fold's other fields
(`untrusted`, `waitingPush`, `mirrorLabel`, `gh`, `reason`) are untouched, so the gray/amber scan
banners and the amber `github-gh` banner cannot move with this change.

**Binds.** `src/github/github-issues-state.ts` (`isDeclinedHold`, `isMirroredChanged`, `changeStamp`,
`commentsOwed`, `githubIssuesSummary`, `GithubIssuesSummary.unmirrored`,
`GithubIssuesLedger.mirrored`),
`src/github/issue-scan.ts` (`recordMirroredBaselines`),
`src/github/issue-queue.ts` (`nextIssuePrompt`, `composePrompt`),
`src/ui/team-alert-status.ts` (`pushGithubMirrorAlert`).

**Pinned by.** `test/status-data.test.ts` — "the snapshot's unmirrored count spares a
director-declined issue and still counts a queued one"; `test/github-issue-queue.test.ts` — "a queued
issue is not re-offered within 24 h, then is offered again; a declined issue waits for its
updatedAt; a fixed issue is never offered" and "isDeclinedHold is the queue's only decline gate: a
decline stamped with a foreign updatedAt never holds" and "a mirrored issue whose baseline moved
is offered again past the mirror skip, and its prompt names the edit";
`test/github-issues-state.test.ts` — "isMirroredChanged reads the mirror baseline: no record or an
equal updatedAt is unchanged, a differing one is changed" and "the summary's unmirrored fold
counts a changed-mirrored trusted issue and not an unchanged one";
`test/github-issue-scan.test.ts` — "a scan baselines a mirrored issue's updatedAt, keeps the
baseline through an edit, and re-baselines once the queue re-offered" and "an issue leaving the
open list drops its mirror baseline, a gh failure keeps it, and an unmirrored scan writes none";
`test/team-alert-status.test.ts` — "two unmirrored and three untrusted issues name the configured
label in one blue alert" and "a zero count drops its clause from the blue alert".

### INV-DE5: a fix commit is a commit that moved a `### ` mirror heading, never one that quotes the phrase

**Guarantee.** `fixCommits` (src/github/issue-close.ts) selects the commits a close cites with one
`git log -p -G` walk over the finished archives, and its diff-grep pattern is anchored to a heading
— `^### [^[:cntrl:]]*mirrors GitHub issue`, matched against each changed line's own text, diff
marker aside. That is the mirror's own rule seen from the other side: `mirroredIssueNumbers`
(src/github/issue-mirrors.ts) counts a phrase only inside a `### ` heading, and the walk's commits
are grouped to issue numbers with `mirroredNumbersOf` — the same numbering, so `#1` never reads as
a fix for `#12`. A commit is cited only when its added and removed heading counts for the issue
differ, the pickaxe's rule: an in-place rewrite or a move between the two archives adds one and
removes one, so it changes no count and is not a fix. An unanchored phrase also matched a commit
that merely QUOTES a heading in archive prose, and the damage ran past the comment's wording:
`closeOne` cites a commit only when every sha it found is GitHub's copy of the branch, so one
irrelevant commit that GitHub lacks parks the issue in `waitingPush` and the issue is never closed
at all — the count rule keeps a local-only archive rewrite from doing the same. The heading anchor
does not cost the compression case: a steward commit that replaces a full entry with its one-line
record deletes the heading, so it still counts as a fix.

**Binds.** `src/github/issue-close.ts` (`fixCommits`, `FIX_WALK_PATTERN`, `groupFixWalk`,
`closeOne`), `src/github/issue-mirrors.ts` (`mirroredIssueNumbers`, `mirroredNumbersOf`,
`isFinishedMirror`).

**Pinned by.** `test/github-issue-close.test.ts` — "a commit that only quotes the mirror phrase in
prose is not the fix commit", "a fix on main closes the mirrored issue once GitHub has it, citing
the fix commit once", "the walk attributes a heading to its own numbers: #12 is never a fix for #1",
"a later heading rewrite is not a fix: it cannot park an issue on a local-only archive commit" and
"the fix walk names no pickaxe at all: one diff-grep walk answers every issue".

### INV-DE6: the mirror has two read front ends over one numbering, one count source and one state filter, and the dashboard never calls `gh`

**Guarantee.** `tumwater issues` (src/cli/cli-query-commands.ts `cmdIssues`) and the dashboard's
`GET /api/issues` (src/gui/gui-issues-commands.ts `handleIssuesList`) answer from the same render
module: `issueRows` is the only numbering either front end uses, so the issue at position N is the
same issue on both surfaces and a kept row keeps its whole-list position; `issuesHeader` is the only
source of the header's counts, so a filtered endpoint reply still states the whole mirror's
`openCount`, `closedCount` and `upstreamClosedCount` exactly as INV-DE3 pins for the terminal frame —
the endpoint takes them from the header, never from its kept rows; and `stateIssueRows` is the only
state filter, so `?state=open|closed|lost` divides the rows exactly as `--open`/`--closed`/`--lost`
does, the endpoint accepting exactly `ISSUE_STATES` — the one list the `IssueState` type is derived
from, so a state can reach one front end's filter and never be refused by the other — and any other
value is a 400 (`state must be one of open, closed, lost (got "…")`) rather than a list. `q` runs through
`grepIssueRows`, the `--grep` predicate. The card's own search box and state picker send only those
same two parameters (`?q=`, `?state=`) and paint themselves from the card's own filter, never from
the payload's echoed `state`, so the picker cannot be preselected by a reply and a filtered frame
still numbers its rows by the whole list and divides them by the whole mirror's counts. The detail read is the same pair over one rule:
`tumwater issues --show <n>` (`cmdIssuesShow`) and `GET /api/issues-show?position=<n>`
(`handleIssuesShow`) both number the position with `issueAtPosition`, so position N names the same
issue on both surfaces whatever filter the list request carried — a detail read takes no filter at
all — and a position the list does not hold gets that one function's sentence, byte-identical
between the CLI's `fail` and the endpoint's 200 `{ ok: false, message }` (a malformed or missing
`position` is instead `intQuery`'s shared 400, the same wording the salvage read answers with). The
detail body is `renderIssueDetail`'s output verbatim in the endpoint's `text` field, so every state
line, age, each mirroring entry line and the body excerpt are the CLI's words and the card renders
them without paraphrasing. The detail read also reads the backlog at the ledger's branch tip through
`mirrorsAtTip`, and prints one `  mirrored by <file> (<section>): <heading>` line per mirroring entry
for a row the ledger marks `mirrored` (its `--json` row carries the same entries as a `mirrors` array) —
still calling no `gh` and writing nothing; the numbering, count and state-filter guarantees are unchanged.
The endpoints read strictly the ledger file
(`readGithubIssues`) and never `gh` — plans/github-issues.md invariant 2 keeps `gh` inside the scan
and the doctor's check — and they write nothing: with no ledger the list answers `read: false,
empty: true` with zero counts and no `repo`/`branch` (resolving a remote is the CLI's
`issuesTarget`, not the endpoint's) and the detail answers that sentence for 0 issues, both creating
no file, so the card's
`the GitHub issues mirror has not been read yet` can never be reached by an empty mirror and the
two states cannot be conflated. One exception belongs to the operator, not the mirror: `tumwater
issues --scan` (`cmdIssues`) runs `scanGithubIssues` — the core the orchestrator's poll calls — as
the one operator-invoked `gh` call the issues surface makes, writing the ledger and printing the
fresh rows; the plain read, `--show` and the dashboard endpoints stay `gh`-free, and the scan runs
no close pass and moves no scan clock (closing stays on the team's clock, INV-DE7).

**Binds.** `src/gui/gui-issues-commands.ts` (`handleIssuesList`, `handleIssuesShow`, `noLedgerBody`), `src/github/issue-mirrors.ts` (`mirrorsAtTip`),
`src/gui/gui-routes.ts` (the `GET /api/issues` and `GET /api/issues-show` routes),
`src/gui/gui-endpoint-commands.ts` (their
re-export), `src/github/github-issues-render.ts` (`issueRows`, `issuesHeader`, `stateIssueRows`,
`grepIssueRows`, `issuesJson`, `issueAtPosition`, `renderIssueDetail`, `ISSUE_STATES`,
`isIssueState`),
`src/cli/cli-query-commands.ts` (`cmdIssues`, `cmdIssuesShow`),
`src/ui/gui/gui-client-settings-cards.ts` (`renderIssues`, `paintIssues`,
`fetchIssues`, `issueViewClick`, `issuesFilter`, `setIssuesFilter`), `src/ui/gui/gui-client-boot.ts` (the Settings-open fetch
sequence, the `button[data-action='issues-view']` delegate, and the
`select[data-action='issues-state']` / `input[data-action='issues-grep']` change delegates that
call `setIssuesFilter`).

**Pinned by.** `test/gui-issues.test.ts` — "GET /api/issues answers the whole mirror with its ledger
counts and ascending positions", "GET /api/issues with no ledger answers read:false and creates
nothing", "GET /api/issues?state=closed keeps only the closed row and echoes the state, counts
unchanged", "GET /api/issues?state=open drops the closed row and keeps the whole-mirror counts",
"GET /api/issues?state=lost keeps only the upstream-closed row at its whole-list position",
"GET /api/issues?state=lost composes with q= the way the CLI's --lost --grep does",
"GET /api/issues?state=<other> answers 400 with the got-clause and no issues list",
"GET /api/issues?q= keeps the matching rows at their whole-list positions", "GET /api/issues?q= and
state= together narrow the list and echo the state" and "the live server routes GET /api/issues to
the mirror read and refuses POST"; `test/gui-client-settings.test.ts` — "renderIssues states the
mirror's counts in tumwater issues' words and numbers every row", "renderIssues keeps the header
counts at the whole mirror whatever rows arrived, and says an empty mirror in words" and
"fetchIssues builds the card and fills it from GET /api/issues; a failed fetch is the error panel",
"renderIssues paints the state picker and search box from the filter it is given, never from the
payload", "an empty list under a filter says the filter missed, and no-filter and unread keep their
own copies", "setIssuesFilter repaints the cached document before the narrowed read settles, then
requests it", "setIssuesFilter on a card that has never fetched refetches only, and the boot routes
both controls through it" and "a filtered card's View button still reads its whole-list position";
`test/cli-issues.test.ts` — "issues --scan runs one scan now and prints the fresh rows", "issues
--scan --json and --scan --grep serve the same fresh scan", "issues --scan with gh unauthenticated
fails with the scan's reason and records the state" and "issues --scan refuses a disabled mirror, no
GitHub remote, -f/--follow and --show".
The detail pair is pinned by `test/github-issues-render.test.ts` — "issueAtPosition answers the
issue the whole list numbers at that position", "issueAtPosition's miss names the whole list count
and its valid range on both front ends" and "issueAtPosition of a mirror never read is the empty
mirror's miss, creating nothing"; `test/gui-issues.test.ts` —
"GET /api/issues-show?position=<n> answers that issue's whole detail, closed rows included",
"GET /api/issues-show carries the body excerpt inside the text, unsquashed", "GET /api/issues-show
past the end answers the CLI's miss sentence, not an empty panel", "GET /api/issues-show of a
mirror never read misses without creating a ledger", "GET /api/issues-show refuses a missing or
malformed position with the shared 400 wording", "GET /api/issues-show reads only the ledger: a
filtered list never shifts the position" and "the live server routes GET /api/issues to the mirror
read and refuses POST"; `test/gui-client-settings.test.ts` — "renderIssues states the mirror's
counts in tumwater issues' words and numbers every row", "renderIssues splices the open body only
into the row its position still matches", "issueViewClick fetches the row's detail once, opens only
that row, and a second click closes it without refetching" and "an issues View read the endpoint
refused shows that sentence in the row and leaves the card intact".
The mirror lines are pinned by `test/cli-issues.test.ts` — "issues --show <n> names the backlog
entries that mirror the issue, from the branch tip" and "issues --show <n> adds no mirror line for
a row the ledger does not mark mirrored"; `test/github-issues-render.test.ts` — "renderIssueDetail
names each mirroring entry after the state lines and before the excerpt"; and `test/gui-issues.test.ts`
— "GET /api/issues-show names each mirroring entry from the branch tip".

### INV-DE7: a `waitingPush` record is re-checked within minutes of its fix reaching GitHub, not only on the next scan

**Guarantee.** While the ledger holds a `waitingPush` record, `pollGithubIssues` (src/github/issue-scan.ts) re-runs the close pass (`closeFixedIssues`) on its own clock, `WAITING_PUSH_RECHECK_MS` (5 minutes) after the last close pass, independent of `scanIntervalMinutes`. The scan clock is not moved by that re-check. A re-check with no `waitingPush` record, or with `close` off, makes no `gh` call. So a fix pushed to GitHub closes its issue at the next re-check, not at the next hourly scan.

**Binds.** `src/github/issue-scan.ts` (`pollGithubIssues`, `recheckWaitingPush`, `WAITING_PUSH_RECHECK_MS`, `IssueScanClock.nextCloseAt`), `src/github/issue-close.ts` (`closeFixedIssues`).

**Pinned by.** `test/github-issue-close.test.ts` — "a pushed fix closes its waiting issue within minutes, between scans, without a new scan" (no close inside the window, a close at its end, the scan clock unchanged).

### INV-DE8: every writer to the issues ledger keeps what another writer recorded in its window

**Guarantee.** The ledger (src/github/github-issues-state.ts) has writers on three tasks — the hourly
scan, the close pass and the queue run on the orchestrator's poll, while a director's verdict and its
retry-hold release run on the runner's own task — and each owns only some of its fields. Every one of
them writes through `updateGithubIssuesLedger`, which takes the ledger lock (src/paths.ts
`githubIssuesLockPath`), re-reads the file, applies that writer's patch and writes the result
atomically. No writer holds the lock across a `gh` or git call, and its patch never yields, so a slow
`gh` cannot stall a verdict and a sync writer never waits on a blocked event loop. A
writer's stale snapshot can therefore never overwrite another's record: a scan that spans a director's
decline keeps the decline, so `isDeclinedHold` holds, the queue does not re-offer the refused issue,
and the close pass's `closed` record still cites the verdict that earned it.

**Binds.** The ledger file's own contract (src/github/github-issues-state.ts header): the scan owns
`repo`, `branch`, `checkedAt`, `gh`, `reason` and `open`, and the `queued`, `declined`, `fixedIn`,
`closed`, `waitingPush` and `retiredOnly` records "stay in the file, so a rewrite by the scan never
drops them" — plans/github-issues.md decision 5's one-issue-at-a-time pace and `issue-queue.ts`
`QUEUED_RECHECK_MS` hold a declined or queued issue off the queue, and both were silently undone by a
lost update.

**Pinned by.** `test/github-issue-ledger-race.test.ts` — "a director's decline that lands while a scan
is at gh survives the scan's rewrite", "a director's fix verdict that lands while a scan is at gh
survives the scan's rewrite", "a director's decline that lands while the close pass is at gh survives
the pass's rewrite", "a scan and a close pass that overlap each keep the other's fields", "a close
record that lands while a scan is at gh survives the scan's rewrite" and "a retry-hold release that
lands while a scan is at gh survives the scan's rewrite"; each waits for the writer to enter its
`gh` call, parks it there on an unsettled promise, and asserts its task is still unresolved before
the other writer lands, so the window is real rather than assumed.

### INV-DE9: the mirror counts a director-reported fix as settled, so its standing banner clears

**Guarantee.** A `fixedIn` record for a number settles that row: `githubIssuesSummary`'s `unmirrored` fold and the queue's `nextIssuePrompt` skip both read `isFixedHold`, so a director-reported fix is never counted as waiting to be mirrored and never offered again. The issues read and the dashboard card both name `fixed` on an open row carrying `fixedIn`, before its age.

**Binds.** `src/github/github-issues-state.ts` (`isFixedHold`, `githubIssuesSummary`'s `unmirrored`), `src/github/issue-queue.ts` (`nextIssuePrompt`), `src/github/github-issues-render.ts` (`renderIssues`), `src/ui/gui/gui-client-settings-cards.ts` (the issues card's `renderIssues`).

**Pinned by.** `test/status-data.test.ts` — "the snapshot's unmirrored count spares a director-reported fix and still counts a queued one"; `test/github-issues-render.test.ts` — "a fixed open row names fixed before its age; closed and lost rows keep their text"; `test/github-issue-queue.test.ts` — "the queue's fixedIn skip and the summary's fold read one gate"; `test/gui-client-settings.test.ts` — "the card names fixed between the mirrored and trusted spans, and only for an open row".

## The GitHub issues mirror: an issue GitHub closed upstream has one record

### INV-DG1: a lost issue has one record, and no capped listing writes one

**Guarantee.** The mirror only ever asks GitHub for open issues, so an issue someone closes (or
 deletes, or converts to a pull request) upstream simply stops appearing in the listing. The ledger's
 `upstreamClosed` list is the one place that loss is recorded: `scanGithubIssues` fills it through
 one helper, `recordUpstreamCloses`, with the last full row of each issue its previous scan listed
 open that the fresh listing omits, stamped `closedAt` with that scan's instant. The helper runs on
 every successful listing; only one known to be complete may record a loss — `listOpenIssues`
 reports `capped` when the walk stopped at `MAX_ISSUE_PAGES` with a full page in hand, and a capped
 listing records no new loss (a failed listing, and a scan that made no listing at all, do not run
 the helper), so the ledger never claims a loss the scan has no evidence for. A
 number the fresh listing reports open again is dropped from the list — on a capped listing too,
 since a page that lists the issue is evidence it reopened — and an issue already held in
 `closedRows` is never recorded, so the two lists stay disjoint and a reopened issue leaves no record
 behind. The list is capped at `ISSUE_ROW_LIST_MAX` records, trimmed to the newest `closedAt` and
 stored ascending by number, the shared trim `keepNewestIssueRows` applies to it and to the closed
 rows. Nothing else in the ledger is touched by a loss except `waitingPush`: `closed`, `queued` and
 `declined` records stay owed, because they are the read's history and `isReopened`'s clock, while a
 `waitingPush` record is a promise of a future close — every successful listing drops that issue's
 `waitingPush` entry, over every number its stored `upstreamClosed` list holds (so a ledger written
 before the drop existed self-heals on its next scan), and deletes the map when that leaves
 it empty; a failed or absent listing drops none, and a capped listing records no new loss to drop,
 so on a repo past `MAX_ISSUE_PAGES` a newly missed issue keeps its entry. Because of that drop the
 surfaces cannot raise the blue `github-close` push banner for
 a lost issue — `githubCloseForStatus` counts exactly that map — and the queue and the close pass
 iterate `open`, so a lost issue is neither offered nor closed. The
 same fold logs one `github_issue_upstream_closed` event per newly recorded loss — repo, issue and
 that row's `updatedAt` — so the operator's log names what the ledger alone only shows as a row; a
 row already carried in `upstreamClosed` logs nothing, so a loss is announced once and not once per
 scan, and a capped, failed or absent listing logs none. The
 read treats the row as neither open nor tumwater-closed: `issueRows` appends the list after
 `closedRows` and flags it `upstreamClosed`, `issuesHeader` counts it separately, `issueAge` answers
 `last seen open <ago>` aged from the row's `closedAt` — the scan's instant, the same clock the detail
 states in `closed upstream — last seen open <ago>` — never `closed <ago>` and never the issue's
 GitHub `updatedAt`, which the scan keeps at the issue's last content update. The detail states
 `closed upstream — last seen open <ago>` with no fix sha, and `stateIssueRows` classifies a row by
 `upstreamClosed` before `wasClosed`, so a lost issue answers `--lost` alone and neither `--open`
 nor `--closed` — listing it as open would show a loss as an issue the mirror still holds.

**Binds.** `src/github/issue-scan.ts` (`listOpenIssues`, `recordUpstreamCloses`,
`dropLostWaitingPush`, `scanGithubIssues`), `src/github/github-issues-state.ts`
(`GithubIssueRow.closedAt`, `GithubIssuesLedger.upstreamClosed`, `GithubIssuesLedger.waitingPush`,
`githubCloseForStatus`, `readGithubIssues`, `ISSUE_ROW_LIST_MAX`, `keepNewestIssueRows`),
`src/github/issue-close.ts` (`retainClosedRow`), `src/github/github-issues-render.ts`
(`issueRows`, `issuesHeader`, `issueAge`, `issueStateLines`, `stateIssueRows`, `IssueState`), the
event sites that give the type its
line (`src/events/events.ts`, `src/events/event-labels.ts`, `src/events/event-format-config.ts`,
`src/events/event-format.ts`), and `src/failure/failure-state-change.ts`
(`STATE_CHANGE_EXCLUDED_TYPES`).

**Pinned by.** `test/github-issue-scan.test.ts` — "an issue the next listing stops reporting is
recorded as closed upstream, not lost", "a listing that stopped at MAX_ISSUE_PAGES records no
upstream closes", "a capped listing clears a carried upstream close it lists open, and records no
new loss", "an upstream close skips an issue tumwater closed, and a reopen clears its
record", "an upstream-close record whose issue the ledger still lists open is never queued or
closed again", "the upstream-close list keeps the 50 newest records, stored ascending", "a gh
outage or a failed listing records no upstream close and keeps the records it holds", "losing an
issue upstream logs one github_issue_upstream_closed event, and a re-scan logs none", "a complete
listing drops a lost issue's waitingPush record and settles nothing else", and "a complete listing
drops a stale waitingPush record for a carried upstream close, keeps the others, and deletes an
emptied map";
`test/event-format.test.ts` — "formatEvent renders github_issue_upstream_closed naming the issue,
the repo, and the last sighting" and "eventMessage gives every event type its own line, never the
bare code"; `test/failure-state-change.test.ts` — "every event type is replayed or explicitly
excluded";
`test/github-issues-render.test.ts` — "issueRows appends the upstream rows last, positioned past
the closed ones, and flags them", "the header counts the upstream rows above zero only, and a
foreign upstreamClosed counts none", "a lost issue reads as last seen open, never as closed, and
says so when the instant is foreign", "the list ages a lost row's last-seen phrase from closedAt,
not the issue's updatedAt", "the detail of a lost issue names the loss and its
last-seen instant, with no close line", and "stateIssueRows keeps a lost row out of --open and
--closed and alone under --lost"; `test/cli-issues.test.ts` — "issues lists issues GitHub
closed upstream last, under a header counting them", "issues degrades a hand-edited
upstreamClosed holding a non-row to no upstream rows", "issues --lost keeps only the
upstream-closed rows, at their whole-list positions", "issues --lost composes with --show,
--grep, the flag gate and the other states", and "issues --lost names an empty loss list in
words, and an empty mirror in its header"; `test/cli-issues-follow.test.ts` — "issues -f --lost
repaints the lost subset at its whole-list position"; `test/github-issue-close.test.ts` — "a
waitingPush record the scan dropped leaves githubCloseForStatus with nothing to count".

### INV-DG2: an upstream close is counted once and said in one sentence, on the doctor row and the alert band

**Guarantee.** The record INV-DG1 keeps is invisible unless a standing surface says it: the loss
 drops its `waitingPush` promise, so `githubCloseForStatus` raises no `github-close` banner and the
 queue never offers the issue. There is exactly one count — `GithubIssuesSummary.upstreamClosed`, the
 length of the ledger's `upstreamClosed` list through `countUpstreamClosed`, over the rows
 `readGithubIssues` already screened with `isGithubIssueRow`, the same fold `issuesHeader` applies as
 `upstreamClosedCount` — and exactly one phrasing, `githubUpstreamClosedSentence(repo, n)`, singular
 for a count of exactly 1 and plural for every other count, naming the repo and saying tumwater held
 the issue open when GitHub closed it, with no age clause (a loss reads the same however fresh or
 stale the scan is). It claims no missing fix: a lost issue may have had a fix merged on main but
 not yet pushed, whose `waitingPush` record the same scan drops. Both
 standing surfaces render that sentence over that count: `checkGithubIssues` appends it to the
 `github issues` row's detail when the count is above 0 — the row is `ok` over that count unless
 an open plan or bug still mirrors one of the lost issues, in which case it is `warn`, naming the
 stranded entry and the retire-or-reopen remedy — after the readiness sentence
 `gh ready — tumwater mirrors <repo>'s open issues`, which an old `checkedAt` never replaces (the
 scan's age never warns — the row is `ok` over its count whatever the scan's age — and the row is
 the sole standing surface and the sole count source for it: the note writer of INV-DG3 reads the
 same ledger and writes onto the stranded entry itself, raising no count, banner or wording of its
 own); `buildGithubScanAlerts` raises one blue
 `github-upstream-closes` banner with that detail when the count is above 0, last among the scan
 banners, with no `actions` entry, so `alertNeedsYou` stays false and the dashboard's needs-you count
 and page title do not move while `tumwater status`'s banner block prints the line. A count of 0 —
 an absent, empty or hand-edited non-list — raises no banner and adds no clause. No surface gets its
 own count or its own wording: the summary is folded by `githubIssuesForPoll` into the snapshot both
 readers take, so a status poll spawns no `gh`, and the CLI render, the alert builder and the browser
 bundle re-read nothing.

**Binds.** `src/github/github-issues-state.ts` (`GithubIssuesSummary.upstreamClosed`,
`countUpstreamClosed`, `githubIssuesSummary`, `githubUpstreamClosedSentence`),
`src/doctor/doctor-activity-checks.ts` (`checkGithubIssues`), `src/ui/team-alert-status.ts`
(`buildGithubScanAlerts`), `src/ui/team-alerts.ts` (its section order and `alertNeedsYou`), and
`src/status/status-data.ts` (`githubIssuesForPoll`, which fills the summary both readers render).

**Pinned by.** `test/github-issues-state.test.ts` — "the summary's upstreamClosed counts the ledger's
lost-issue list", "an absent, empty or malformed upstreamClosed list counts 0" and "the upstream-close
sentence agrees with its count and names the repo"; `test/doctor-checks.test.ts` — "checkGithubIssues
names the upstream closes on its ok row over a fresh ledger", "checkGithubIssues drops the clause for
an empty or absent upstreamClosed list", "a month-old ledger stays ok and keeps its upstream-close clause"
and "the doctor row and the alert band count one written ledger the same way", "checkGithubIssues
warns when an open plan still mirrors a lost issue, naming the entry and remedy", "checkGithubIssues
warns when an open bug still mirrors a lost issue, naming the file", "checkGithubIssues names the plan
first and the bug through andMore when both mirror a lost issue" and "checkGithubIssues adds nothing
for a heading mirroring a non-lost issue, and stays ok over lost issues with no mirroring entry";
`test/status-data.test.ts` — "the snapshot counts the ledger's upstream closes, screened rows only"
and "the snapshot counts only the screened rows of a hand-edited upstreamClosed list";
`test/team-alert-status.test.ts` — "two upstream closes raise one blue github-upstream-closes banner
with the doctor's sentence", "one upstream close agrees with its count", "a zero upstream-close count
raises no banner and moves no other banner" and "the upstream-close banner sits after every existing
scan banner"; `test/team-alerts.test.ts` — "an upstream-close banner goes last in the team's order and
does not count as needing you".

### INV-DG3: the mirror's loss note lands on the stranded entry itself, one dated line that lifts on reopen

**Guarantee.** An open entry mirroring an issue GitHub closed upstream carries the reason where the
 operator steering the backlog is already reading: `noteUpstreamClosedMirrors` (run by the team's
 poll through `pollMirrorNote`, at most once per interval like the refusal heal) reads the ledger's
 `upstreamClosed` list through `readGithubIssues` — a null ledger or a hand-edited non-list changes
 nothing — and for each entry of PLANS.md's `## Planned` and BUGS.md's `## Open` whose heading
 mirrors one of the lost numbers (`mirroredNumbersOf`, the same walk and matcher the doctor's
 stranded check uses), writes one line directly under the heading:
 `**Mirror note <YYYY-MM-DD>: GitHub closed issue(s) #<n> upstream while this entry was open —
 retire the entry or reopen the issue.**` — the numbers are the entry's mirrored numbers the ledger
 holds, and the remedy sentence is the doctor row's own. An entry that already carries a mirror-note
 line is left as is: one note per entry, stamped the day it was written. The line lifts on reopen —
 when the ledger no longer lists one of its numbers, the line is rewritten with the still-lost
 numbers keeping its original date, or removed when none remain, so a reopened entry never carries
 advice to retire it. Each file whose entries changed is committed once through
 `commitOperatorBacklogEdit` under `tumwater(operator): Note upstream-closed issues on stranded
 mirrors`, and a commit that cannot land restores the file's prior content. The pass never throws
 and runs from the team's poll only — never from `tumwater issues --scan` — so a stopped team's
 stranded entries stay the doctor's to name (INV-DG2).

**Binds.** `src/backlog/mirror-upstream-note.ts` (`noteUpstreamClosedMirrors`, the note line's
 shape and its insert/lift rules), `src/orchestrator/orchestrator-poll.ts` (`PollState.lastMirrorNoteAt`,
 `pollMirrorNote`, its call after `pollRefusalHeal` in the poll step).

**Pinned by.** `test/mirror-upstream-note.test.ts` — "an open plan entry mirroring a lost issue
 gains the note line under its heading, committed", "a second pass adds no second line and commits
 nothing", "an entry mirroring a non-lost issue and an entry in Done are untouched", "a null
 ledger, an absent list and a hand-edited non-list change nothing and commit nothing", "a reopened
 issue is dropped from the line keeping its date, and the line goes when none is lost", "an open bug
 mirroring a lost issue is noted in BUGS.md, and a failed commit restores the file" and
 "newPollState starts lastMirrorNoteAt at 0 and pollMirrorNote runs once per interval".

## Once rounds: every starting hold settles its runner, so a held team still exits

A `tumwater start --once` round ends when `OnceRound.exitReady` sees a settle (a run or a skip
reason) on EVERY runner. A starting hold that declines a run without settling it therefore holds
the round open: the round cannot report the skip and hand the terminal back.

### INV-DF1: every arm of the scheduling pass's starting-hold run carries a once-mode settle label

**Guarantee.** `onceHoldLabel` names a settle for every hold `heldFromStarting` can decline a run
on — the self-redeploy hold (`waiting: update`), the disk floor (`waiting: low disk`), the per-role
and team pause (`paused`), the role's daily cap (`cap paused`), the maintenance allowance
(`held: maintenance quota <used>/<allowance>`), the bootstrap hold (`held: bootstrap`), the budget
pause (`budget paused`), the quiet window (`held: quiet hours`), and the team-failure hold
(`held: provider failure`, covering a provider storm, a model-load pair hold, and the director's
subscription-window hold). The maintenance-mode gate that follows `heldFromStarting` — the mode's
hold on every feature-role start — takes `held: maintenance mode`, last in the label order exactly
as the gate runs last. Per-role holds take their label in the gate order, so the reason a
`--json` consumer reads names the hold that declined the run first, and only the pauses
`tumwater resume` actually lifts keep bare `paused`. Whenever a pause, a quiet window (the
team's or the role's own) and a budget pause stand at once, their label takes that order —
user intent outranks spend state, and a scheduled window outranks spend state too — matching
the precedence the idle role rows of both dashboards take for a pause and a role's own quiet
window (`heldPhase` in `src/ui/status-model.ts`, which `roleRowCells` feeds to `tumwater
status` and the GUI payload; the team's own quiet window rides the header badge, not the role
rows). A run held by quiet hours while the team is also budget-paused therefore settles
`held: quiet hours`, never `budget paused`, whichever arm declined it. An arm with no label leaves
its runner unsettled, and the round idle-polls while the hold stands: a starting hold declines the
run before the due check, so no deferral episode opens and no cap times the wait out — the round
ends only once the hold itself lifts, or never on a full volume.

**Binds.** `src/scheduling/skip.ts` (`onceHoldLabel`, `heldFromStarting`, `settleOncePaused`,
`skipRunner`'s maintenance-mode gate), `src/scheduling/once-round.ts` (`exitReady`, `isSettled`),
`src/ui/status-model.ts` (`heldPhase`, which the team-gate label order mirrors).

**Pinned by.** `test/orchestrator-scheduling.test.ts` — "once-mode settles each starting hold with
its own label, so a held role never reads as paused" and "once mode settles a feature-role runner
held by maintenance mode, so the round can end".

## Salvaged patches for the operator: the list, the read and the two actions state one position on every surface

The kept patches under `.tumwater/salvage/` are reached from three surfaces — `tumwater salvage`,
the status/doctor alert rows, and the dashboard's Settings `Salvaged patches` card — and each
position a surface prints must address the same patch on the others.

### INV-SV1: GET /api/salvage-show reads the Nth kept patch back verbatim at the list position apply and drop take, writes nothing, and answers a bad position with the shared sentence

**Guarantee.** `handleSalvageShow` resolves its `position` query with the dashboard's shared
positive-integer rule — absent is `position required` and a non-decimal, zero or exponent spelling
is the `position must be a positive integer (got …)` 400 — and otherwise addresses the whole
unfiltered oldest-first list through `salvagePatchAt(collectSalvagePatches(root))`, the same
address `--apply <n>` and `--drop <n>` take, so a pending patch under `salvage/<role>/` is
addressable at no position. It answers `{ position, file, savedAt, bytes, size, stat, patch }`
where `file`/`savedAt`/`bytes`/`size` are exactly what `handleSalvageList` answers for that row,
`patch` is `readSalvagePatch`'s verbatim text with nothing added or trimmed, and `stat` is
`salvagePatchStat`'s `git apply --stat` summary — `null` when the body is not a diff git can
parse. A position off the list, and a file that cannot be read, answer the same
`{ ok: false, message }` shape apply and drop answer for an off-list position, carrying the
domain's own sentence (the CLI's out-of-range wording, or `could not read salvaged patch <file>`).
The read creates no directory, changes no file and applies nothing.

**Binds.** `src/gui/gui-salvage-commands.ts` (`handleSalvageShow`, beside
`handleSalvageList`/`handleSalvageApply`/`handleSalvageDrop`), `src/gui/gui-routes.ts` (the
`GET /api/salvage-show` route), `src/gui/gui-args.ts` (`intQuery`), and
`src/status/status-salvage.ts` (`collectSalvagePatches`, `salvagePatchAt`, `readSalvagePatch`).

**Pinned by.** `test/gui-salvage.test.ts` — "GET /api/salvage-show reads a kept patch back with
the CLI's --show fields, addressing the list position", "GET /api/salvage with q answers
whole-list positions show then reads back at the same number" (the position addressing a filtered
`GET /api/salvage` listing shares with the unfiltered one), "GET /api/salvage-show answers stat null
for a patch that is not a diff, and a non-null stat for one that is", "GET /api/salvage-show with
no salvage dir creates nothing and answers the off-list sentence", "GET /api/salvage-show with an
absent or malformed position is a 400 with the shared query wording", "GET /api/salvage-show with
a position off the list answers the sentence --drop <n> prints" and "GET /api/salvage-show of an
unreadable patch answers the CLI's could-not-read sentence".

### INV-SV2: the salvage card's View paints the read escaped inside the row it belongs to, one row at a time, and a failed read leaves that patch's Apply and Drop working

**Guarantee.** `salvageViewClick` fetches `GET /api/salvage-show?position=<n>` through the card's
own `getJson` and keeps the body; `renderSalvage` takes that open slot as its third argument
beside the confirm slot's `armed` callback and splices the body into the row whose position and
file both still match it — so a refetch that renumbers the list never slides one patch's body
under another patch's header. The body is the row's own header line, the `stat` block only when
the reply carries one, and the patch text in the shared escaped `<pre class='mono diff'>`, so
markup inside a patch reaches the DOM as text. Only one row is open, a second click on the open
row collapses it without another request, and a read the endpoint refused or whose transport
failed paints the server's sentence in that row while that row's two-click Apply and Drop keep
posting their `{ position }` bodies.

**Binds.** `src/ui/gui/gui-client-settings-cards.ts` (`renderSalvage`, `salvageViewHtml`,
`salvageViewClick`, `paintSalvage`) and `src/ui/gui/gui-client-boot.ts` (the one delegated click
handler routing `button[data-action='salvage-view']`).

**Pinned by.** `test/gui-client-settings.test.ts` — "salvageViewClick fetches the row's patch
once, opens only that row, and a second click closes it without refetching", "a salvage View read
that fails shows the server's sentence in that row and leaves Apply and Drop working",
"salvageViewClick shows the transport error in the row when the read rejects" and
"renderSalvage splices the open body only into the row its file still matches".

### INV-SV3: every salvage list surface names each patch's own prune deadline from that patch's savedAt and the live retention window, and an off window says so rather than inventing a date

**Guarantee.** `prunePhrase(savedAt, retentionDays, now)` has exactly four shapes and never
returns an empty string: a future deadline more than half a second out reads `prune deadline in
<humanUntil>`, a deadline already past reads `prune deadline passed, goes at the next prune pass`
(a team that never starts runs no pass, so the patch is still there, and `humanUntil` would read
`0s`), a deadline under half a second ahead reads `prune deadline imminent, goes at the next prune
pass` (the same next-pass promise, so the countdown never rounds to `0s`), and
`sessionRetentionDays: 0` — retention's off switch, which starts no pass at all — reads
`retention is off, so this patch is never pruned`. Each row's window comes from
`liveConfig(root).sessionRetentionDays`, the same stat-cached value
`orchestrator-poll.ts` feeds the pruner, so a live config edit shows on the next frame or request
without a restart. The clause is a row display field, not a `SalvagePatch` field:
`collectSalvagePatches` serves from a stat-keyed cache and the same array carries
`status --json`'s `salvagePatches` and counts the standing `salvage-patches` alert, so a clause
computed there would go stale against a config or clock change and would leak into a payload that
prints no deadline. `tumwater salvage --show <n>` keeps INV-SV1's exact shape with no `prune` key.

**Binds.** `src/text/datetime.ts` (`prunePhrase`), `src/cli/cli-salvage-command.ts`
(`readSalvageRows`, `renderSalvageRows`), `src/gui/gui-salvage-commands.ts`
(`handleSalvageList`) and `src/ui/gui/gui-client-settings-cards.ts` (`renderSalvage`).

**Pinned by.** `test/datetime.test.ts` — "prunePhrase names the next prune pass instead of a 0s
countdown for a cutoff just ahead"; `test/cli-salvage.test.ts` — "salvage lists the kept patches
oldest first with age and size, skipping pending and non-patch files", "salvage names each row's
prune deadline from the configured sessionRetentionDays window", "salvage calls a patch older than
the window a passed deadline, not a negative countdown" and "salvage --show <n> --json carries the
patch's diffstat as stat"; `test/gui-salvage.test.ts` — "GET /api/salvage lists the kept patches
oldest first with
size, skipping pending and non-patch files" and "GET /api/salvage names each patch's deadline from
the configured sessionRetentionDays, including 0 = never pruned";
`test/gui-client-settings.test.ts` — "renderSalvage renders one row per patch with View, Apply and
Drop, the empty sentence, and the confirm labels".

## Self-requeued prompts: a queue holding only the role's own re-queue waits its clock, on every role

A run that ends `skipped` without serving its queued prompt puts that prompt back in the same
role's queue (`requeueUnfulfilled`), stamped inside the run that just ended. A scheduling pass
that reads the queue's mere presence as fresh demand therefore admits the run again on the next
~2 s poll, which re-queues it again — a hot loop of no-op runs that never consults `nextRunAt`.
Two such loops were filed (the director's on 2026-11-19, a work role's `relief_wait` spin on
2026-11-23); the discriminator and the hold are one rule for every role.

### INV-DH1: a queue holding only the role's own re-queue is due on the min-run clock, for the director and every work role alike

**Guarantee.** `skipRunner` computes `inboxSelfRequeued` for any role whose inbox count is
positive and whose state carries a `lastRunEndedAt` — true when every deliverable prompt in that
role's queue whose name carries a `queueFileStamp` is stamped at or before the run that just
ended (a hand-placed unstamped name yields no stamp, so it counts in the inbox and reads as
self-requeued) — and the shared eligibility chain's `inboxGate` — one arm for the director and
every work role alike — resolves such an inbox through `dueOnMinInterval` instead of admitting it.
A prompt an operator
submitted after that run ended (stamped later) reads false and is due immediately, and
`tumwater wake --role <id>` clears the clock with `clearBackoff` (`nextRunAt = now`), so a held
prompt is never starved — the operator's demand outranks the hold.

**Binds.** `src/scheduling/skip.ts` (`skipRunner`'s `inboxSelfRequeued`),
`src/scheduling/scheduling.ts` (`inboxGate`, `dueOnMinInterval`),
`src/inbox/inbox.ts` (`deliverablePromptStamps`).

**Pinned by.** `test/scheduling.test.ts` — "a director whose inbox holds only its own self-requeue
is due on the min clock, not back to back" and "a work role's self-requeued inbox waits its
min-run clock; a fresh prompt does not"; `test/orchestrator-scheduling.test.ts` — "a work role's
own self-requeued prompt waits its clock through the scheduling pass, not the poll".

## Post-merge fix landing: the pre-check judges the tree the merge would land, not the pinned one

A reviewer's repair is reviewer-authored bytes main has never held. `mergeToMain` rebases the pin
onto main's current tip inside its lock and fast-forwards, and its only check of the post-rebase
tree is the `recheckResolved` gate, which fires for a conflict resolution it made. So a fix pinned
against the reviewed base was judged on bytes main had never held: git can auto-merge two
independently added identical lines into one tree that fails the check while both inputs pass it
(main sat red 82 minutes on a duplicate import no parent commit carried, BUGS.md 2026-11-23).

### INV-DI1: a reviewer's fix is pre-checked on its rebase onto main's current tip, and the ref names that commit

**Guarantee.** Before the gate judges a reviewer's fix pin, `syncPinToMain` — the sync every pin's
gate runs (`reviewQueuedChange`) — rebases the fix onto main's current head and moves the pin ref
to the result: the request's `pinRef` (the review-fix ref, `reviewFixRef(entry.commit)`, never the
author's own merge ref) tracks the synced head, so the sha the pre-check judges, the sha the merge
lands, the sha a withheld fix's event names, and the sha a reader picks up from the ref are one
commit — the tree that can actually merge. A pinned bare sha does not move when git rebase rewrites
it, so without this the pre-check would judge the pre-rebase tree while `mergeToMain` lands the
post-rebase one (BUGS.md 2026-11-23: main's tip `1706a712`, a duplicated import, TS2300, reached
main unchecked). The sync is a no-op when main is already the fix's base; on a conflicting rebase
`rebaseOntoMain` aborts and restores the pin, the gate judges the pinned tree, and the merge's
resolver plus its `recheckResolved` gate handle the resolution. A withheld fix still never moves
main, and a landing fix's recorded sha is still whatever `mergeToMain` reports: the drain's
merged settle records the actually-merged commit — from the task's own tagged `merged` event —
not the pinned one.

**Binds.** `src/merge/merge-core.ts` (`syncPinToMain`, `reviewQueuedChange`, `MergeRequest.pinRef`),
`src/merge/merge-drain.ts` (the reviewer-fix pin's task — the merge request's `pinRef` and the
review-fix ref it discards), `src/merge/merge-to-main.ts` (`tryMerge`'s `recheckResolved` arm).

**Pinned by.** `test/post-merge-review.test.ts` — "a reviewer's fix is pre-checked on the tree its
rebase onto a moved main composes (BUGS.md 2026-11-23)", "a reviewer's fix rebased onto a main that
moved still lands when the landing tree is green (BUGS.md 2026-11-23)", "a reviewer's fix that fails
its pre-check is withheld from main (BUGS.md 2026-11-04)", and "a fix that lands on a main which
moved under the review records the actually-merged sha".

## The merge lock lands a clean archive: a change cannot replay a heading main already holds

A role's tree can hold an archive entry main has already archived — a base left behind that
synced files from main's tip, or an insert-only conflict whose deterministic pass stacked the
change's pasted entry over main's side. The change's own diff adds the heading once over its
base, so every diff rule judging it against that base passes, and git replays the pasted block
as its own hunk: the duplicate lands on main and the main watch's warning was the only response
(BUGS.md 2026-12-15). `mergeToMain` repairs the tree in the lock instead.

### INV-DJ1: the tree that fast-forwards onto main holds no archive heading the change re-adds past main's tip

**Guarantee.** Under the merge lock, between `rebaseOntoMain` and the fast-forward,
`dropReaddedArchiveCopies` compares each finished archive's rebased text against main's tip
text: for every `### ` heading the tree holds more copies of than main's tip does — restricted
to headings main already holds at least once, so a new entry is never dropped (the had-before
rule `readdedHeadings` applies) — the entry blocks the landing diff's added lines overlap are
removed from the file, at most the surplus per heading, in file order, and the head is amended
to carry the clean tree. Main's own copies are never touched, and the amend carries
`--allow-empty`, so a change whose whole content was the pasted copy fast-forwards as an empty
commit instead of stranding the branch on an unmerged commit. A repair that cannot complete —
git could not produce the diff, the amend failed — restores the tree and lets the merge proceed
as before: the duplicate may land, which the main watch reports, but a failed repair never
blocks a mergeable change. The check runs on every merge, the conflict path's second attempt
included, so a deterministic insert-only resolution that stacked a pasted entry onto main's
side is repaired before main moves too. The check runs in `tumwater land`'s replay arm too:
`steerToMain` (`src/operator/operator-land.ts`) calls the same pass under the merge lock after
the successful replay and before the fast-forward — re-reading the worktree head after the
drops, because they amend it — so a stale-base operator commit cannot land a heading main
already archived.

**Binds.** `src/merge/merge-readded-archives.ts` (`dropReaddedArchiveCopies`,
`addedLineRanges`), `src/merge/merge-backlog-repairs.ts` (`runBacklogRepairs`, the four passes
in one order), `src/merge/merge-to-main.ts` (`tryMerge`'s in-lock call between
`rebaseOntoMain` and the fast-forward), `src/operator/operator-land.ts` (`steerToMain`'s
replay-arm call between the successful replay and the fast-forward).

**Pinned by.** `test/merge-to-main.test.ts` — "a stale-based change that re-adds an archive
heading main holds merges with the replayed copy dropped", "an insert-only conflict that stacks
a pasted archive heading onto main's side merges with the duplicate dropped", and "a change that
adds a new archive heading main never held merges with every entry intact";
`test/operator-land.test.ts` — "land replays an archive heading main's archive holds with the
replayed copy dropped", "land replays a fixed-bug heading main's archive holds with the
replayed copy dropped", "land drops the pasted archive heading its insert-only conflict stacked
onto main's side", and "land replays new entries main never held with every entry intact";
`test/merge-readded-archives.test.ts` — "addedLineRanges numbers each run of added lines by its
new-file lines, split on context".

## The merge lock lands a clean live backlog: a change cannot stack entries onto an empty-section placeholder

### INV-DK1: the tree that fast-forwards onto main holds no live-backlog section with the empty-section placeholder beside entries the change stacked

**Guarantee.** Under the merge lock, between `rebaseOntoMain` and the fast-forward,
`dropStrayPlaceholders` reads each live backlog file (PLANS.md, BUGS.md, QUESTIONS.md) in the
rebased tree through `placeholderSections` — the rule the staging finding and the repo-wide
scan share: a fence-aware section holding the `_None yet._` placeholder outside a fence while
also holding entries. Where the landing diff's added line ranges (main tip → HEAD, the
`addedLineRanges` identity the archive repair shares) reach into such a section, the
placeholder line is dropped — with one of the pair of blank lines it sat between, so the
section keeps its one-blank shape — and the head is amended with `--allow-empty`, so main
fast-forwards to a clean file. A stray section the diff added nothing inside is damage main
already holds — left to the main watch's red-main heal hand-off, the had-before rule the
archive repair applies. A repair that cannot complete — git could not produce the diff, the
amend failed — restores the tree and lets the merge proceed as before: a failed repair never
blocks a mergeable change. The check runs on every merge, the conflict path's second attempt
included, so the entry-by-entry resolution that stacks a change's entries onto a
placeholder-emptied section is repaired before main moves too. The check runs in
`tumwater land`'s replay arm too: `steerToMain` (`src/operator/operator-land.ts`) calls the same
pass under the merge lock after the successful replay and before the fast-forward — re-reading
the worktree head after the drops, because they amend it — so a replay that stacked entries
onto a placeholder-emptied section lands with the placeholder dropped.

**Binds.** `src/merge/merge-stray-placeholders.ts` (`dropStrayPlaceholders`,
`repairStrayPlaceholders`), `src/merge/merge-backlog-repairs.ts` (`runBacklogRepairs`, the four
passes in one order), `src/merge/merge-to-main.ts` (`tryMerge`'s in-lock call between
`rebaseOntoMain` and the fast-forward), `src/operator/operator-land.ts` (`steerToMain`'s
replay-arm call between the successful replay and the fast-forward).

**Pinned by.** `test/merge-to-main.test.ts` — "a change stacked onto a placeholder-emptied
section merges with the placeholder dropped" and "a stray placeholder main already holds that
the landing diff does not reach merges with the damage left";
`test/operator-land.test.ts` — "land replays entries onto a placeholder-emptied section with
the placeholder dropped" and "land leaves a stray placeholder main already holds that the
replay's diff does not reach";
`test/merge-stray-placeholders.test.ts` — "the repair drops the placeholder the added ranges
stacked beside entries, with one of the pair of blanks".

## The merge lock lands a clean live queue: a change cannot replay a planned heading main already holds

A role branch authored on a base behind main can replay a `## Planned` heading main's tip already
holds — the plan run's rebuild copied PLANS.md from a newer tip than its git base, the
2026-12-15 incident's shape — git applies the pasted block as its own hunk with no conflict,
every diff rule judges the change against the base it was authored on, and the merge keeps both
copies: the claim queue offers the same entry twice and two feature instances can build the same
file. The live-planned-duplicates scan detects the twin only after main moves, so today the twin
lands and a role retires it by hand. `mergeToMain` repairs the tree in the lock instead.

### INV-DL1: the tree that fast-forwards onto main holds no planned heading the change re-adds past main's tip

**Guarantee.** Under the merge lock, between `rebaseOntoMain` and the fast-forward,
`dropReaddedPlannedCopies` compares the queue file's rebased text against main's tip text: for
every `## Planned` identity the tree holds more copies of than main's tip does — the entry key
(`entryKey`) and, for a series title, the series part label (`seriesPart` → `partKey`), the two
identity spaces `duplicatePlannedEntries` groups by — restricted to identities main already holds
at least once, so a new entry or a new part of a running series is never dropped (the had-before
rule `readdedHeadings` applies) — the entry blocks the landing diff's added lines overlap are
removed from the file, at most the surplus per identity, in file order, a dropped block
decrementing every identity it belongs to, and the head is amended to carry the clean tree.
Main's own copies are never touched, a duplicate the landing diff does not reach stays for the
scan and the main watch's red-main hand-off, and the amend carries `--allow-empty`, so a change
whose whole content was the pasted copy fast-forwards as an empty commit instead of stranding the
branch. A repair that cannot complete — git could not produce the diff, the amend failed —
restores the tree and lets the merge proceed as before: a failed repair never blocks a mergeable
change. The check runs on every merge, the conflict path's second attempt included, so a twin the
rebase replayed is repaired before main moves and the scan has nothing to find. The check runs in
`tumwater land`'s replay arm too: `steerToMain` (`src/operator/operator-land.ts`) calls the same
pass under the merge lock after the successful replay and before the fast-forward — re-reading
the worktree head after the drops, because they amend it — so a stale-base operator commit
cannot land a planned twin main's queue already holds.

**Binds.** `src/merge/merge-readded-planned.ts` (`dropReaddedPlannedCopies`,
`repairReaddedPlannedCopies`), `src/merge/merge-backlog-repairs.ts` (`runBacklogRepairs`, the
four passes in one order), `src/merge/merge-to-main.ts` (`tryMerge`'s in-lock call between
`rebaseOntoMain` and the fast-forward), `src/operator/operator-land.ts` (`steerToMain`'s
replay-arm call between the successful replay and the fast-forward).

**Pinned by.** `test/merge-to-main.test.ts` — "a stale-based change that re-adds a planned entry
heading main holds merges with the replayed copy dropped" and "a change that adds a new planned
entry main never held merges with every entry intact";
`test/operator-land.test.ts` — "land replays a planned twin main's queue holds with the
replayed copy dropped" and "land replays new entries main never held with every entry intact";
`test/merge-readded-planned.test.ts` — "the repair drops the replayed copy of a planned heading
main holds and keeps main's copy", "a re-add under a drifted stamp groups by the entry key and
drops", "two copies sharing one series part label under different titles group by the label and
the replayed copy drops", "a duplicate the landing diff does not reach stays for the main watch",
and "a symlinked PLANS.md reads as absent — the planned-twin repair never follows it out of the
worktree".

## The merge lock lands a clean finished backlog: a change cannot replay a heading the archive holds as finished

A role branch authored on a base behind main can replay a live backlog heading main's tip archive
already holds as finished — main moved the entry into PLANS-DONE.md between the branch base and
the merge, and the three repair passes' had-before rule counts the key against main's live
section, which the move emptied, so the replay reads as new work (measured: surplusOverMain
returns an empty surplus for exactly that pair while the same input fires when main still holds
the key). The replay lands beside its done record as the design-doc-headers shape did
(2026-12-14): a stray in the claim queue that a feature instance claimed mid-run and began
rebuilding landed work. duplicatePlanFinding's archive arm refuses the shape at staging and the
live-archive-duplicates scan guards after the fact, but both compare one tree at one moment and
stay blind to the concurrent-merge race. `mergeToMain` repairs the tree in the lock instead.

### INV-DM1: the tree that fast-forwards onto main holds no live heading the archive holds as finished and the change re-adds

**Guarantee.** Under the merge lock, between `rebaseOntoMain` and the fast-forward,
`dropReaddedFinishedCopies` pairs each live backlog section against its finished archive exactly
as the live-archive-duplicates scan does — PLANS.md's `## Planned` against PLANS-DONE.md's
`## Done` under FINISHED_PLAN_RE, BUGS.md's `## Open` against BUGS-FIXED.md's `## Fixed` under
FIXED_DATE_RE — and removes from the live file the entry blocks whose finishedKey a non-retired
archive record holds and the landing diff's added lines overlap, in file order, and amends the
head to carry the clean tree. No surplus computation joins: the added-range overlap, not a
had-before count, is what protects main's own copies — a copy main already holds is context,
never an added line — so a genuinely new entry is never dropped, a heading the archive never held
is new work, a retired archive twin stays (a re-plan of retired work is a reconsideration, the
rule the scan's archive arm applies), and a replay under a drifted done date still matches and
drops because finishedKey strips the completion stamp. The amend carries `--allow-empty`, so a
change whose whole content was the pasted copy fast-forwards as an empty commit instead of
stranding the branch. A repair that cannot complete — git could not produce the diff, the amend
failed — restores the tree and lets the merge proceed as before: the scan backstops a landed
stray, and a failed repair never blocks a mergeable change. The check runs on every team merge
and every `tumwater land` replay, the conflict path's second attempt included, so the replay is
repaired before main moves and the scan has nothing to find.

**Binds.** `src/merge/merge-readded-finished.ts` (`dropReaddedFinishedCopies`,
`repairReaddedFinishedCopies`), `src/merge/merge-backlog-repairs.ts` (`runBacklogRepairs`, the
four passes in one order), `src/merge/merge-to-main.ts` (`tryMerge`'s in-lock call between
`rebaseOntoMain` and the fast-forward), `src/operator/operator-land.ts` (`steerToMain`'s
replay-arm call between the successful replay and the fast-forward).

**Pinned by.** `test/merge-to-main.test.ts` — "a stale-based change that replays a heading the
archive holds as finished merges with the replay dropped", "a change that adds a new heading the
archive never held merges with every entry intact" and "a bug re-filed under ## Open that main's
archive holds as fixed drops at merge";
`test/operator-land.test.ts` — "land replays a heading main's archive holds as finished with the
replayed copy dropped";
`test/merge-readded-finished.test.ts` — "the repair drops the finished heading the archive holds
when the landing diff pastes it", "the bugs pair fires the same way under FIXED_DATE_RE", "a live
heading whose only archive twin is retired stays", "a replay under a drifted done date still
matches and drops", "a heading the archive never held is new work, and a twin the diff does not
reach stays", "a symlinked live queue file reads as absent — the finished replay never follows it
out of the worktree", "an archive missing from main's tip fires nothing" and "a repair that
cannot complete restores the tree and lets the merge proceed".
