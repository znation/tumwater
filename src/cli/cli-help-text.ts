/** The CLI’s help text — the one template literal behind `tumwater help`, `help <command>
 * topics and shell completion. The text is the single source of truth: the parsers in
 * `cli-help.ts` (helpStanzas/helpTopic/searchHelp) and `cli-completion.ts` split and search it
 * rather than re-listing the commands, so a new command is discoverable the run it gains a
 * stanza and can never drift out of sync with the full listing. Lives in its own module so
 * `cli-help.ts` holds only the parsing, one responsibility per file.
 */
import { RUN_DETAIL_USAGE } from "../history/run-detail-usage.js";
/* The role-grouped summary’s JSON keys, quoted verbatim in `history --summary --json` help
 * (its `--by model` twin is the hardcoded `{ models, total }` beside it). */
const SUMMARY_JSON_KEYS = "{ roles, total }";
/** The full help text: the single source of truth the parsers and the shell completion
 * derive their behavior from (see the module doc above). */
export const HELP = `tumwater — a development team you steer, running on pi, Claude Code, OpenCode or Codex

Usage:
  tumwater init <prompt...> [--file <path>] [--adopt] [--branch <name>] [--template <id>] [--list-templates] [--dry-run] [--json]   Initialize this repo (--file <prompt.md>, --adopt: brief in
                                   TUMWATER.md, --branch <name> seeds a new repo only,
                                   --template <id> seeds a starter brief+backlog (--list-templates
                                   lists them), --dry-run: write nothing; a brief whose own text
                                   carries a tumwater:prompt marker is refused before anything is
                                   written, since it would cut the managed block short;
                                   --json prints one acknowledgement object — command, status
                                   (initialized or already_initialized), dryRun, template,
                                   adopted, readmeExists, wasRepo, repoInitialized, branch,
                                   created, leftAlone, committedFiles, committed, bootstrap —
                                   in place of the prose report, and --list-templates --json
                                   prints the template catalog as a templates array)
  tumwater start [--branch <name>] [--once] [--json] [--for <duration>] [--role <id>[,<id>...]] [--detach] [--gui [--port <n>] [--all-interfaces] [--token <secret>]]
                                   Start the team: every enabled role runs in turn (headless;
                                   Ctrl+C finishes current work, then stops);
                                   --detach launches the team in the background — this terminal
                                   exits once the team is up, its output appends to
                                   .tumwater/log/start.log, and \`tumwater stop\` stops it; with
                                   --json the launch acks { command, status, log, pid (pid only
                                   when the launch started) };
                                   --detach refuses --once and --role (it combines with --gui,
                                   --port, --all-interfaces, --token and --for);
                                   --once does one round of runs, finishes the
                                   merges it produced, and exits (for cron/CI);
                                   exits 3 when a run ended in error, review failed,
                                   a merge conflicted or was blocked;
                                   --once --role <id>[,<id>...] limits that round to the listed roles;
                                   --once --json prints the round's { runs, outcomes, skipped, failures } as one JSON object on stdout (no banner or event stream) (the --once report; --json is refused without --once, --for or --detach);
                                   --for <duration> runs for that window then finishes current work, prints a per-role summary
                                   (one window across self-redeploys),
                                   --for --json prints the window report { window, covered, roles, total } as one JSON object on stdout at exit (no banner or event stream); --json with --gui is refused;
                                   and exits like Ctrl+C would (for an overnight
                                   trial, a demo, a CI step);
                                   --gui also serves the browser dashboard at
                                   http://127.0.0.1:7180 and forwards to it the
                                   dashboard flags \`--port <n>\` (pick another
                                   port), \`--all-interfaces\` (serve the LAN) and
                                   \`--token <secret>\` (the auth gate), exactly as
                                   \`tumwater gui\` takes them)
  tumwater gui [--port N] [--all-interfaces] [--token <secret>]
                                   The dashboard in the browser (default port 7180,
                                   localhost only; --all-interfaces serves the whole
                                   network — without --token there is no auth, anyone
                                   reaching it can message the director); booting with
                                   \`tumwater start --gui\` serves it the same way from
                                   the one-command start, forwarding \`--port N\`,
                                   \`--all-interfaces\` and \`--token <secret>\`
  tumwater status [--role <id>[,<id>...]] [-f/--follow] [--json]
                                   One-shot status table (--json prints machine-readable
                                   team state — the GUI's /api/status payload minus the
                                   serving process's serverBuildSha); --role keeps only the
                                   listed roles' rows (a base id includes its instances);
                                   -f/--follow repaints the table until Ctrl+C or the
                                   process that started it exits, so a backgrounded follow
                                   does not outlive its parent; the header and budget stay
                                   team-wide
  tumwater report [--days N] [--role <id>[,<id>...]] [-f/--follow] [--json]
                                   Markdown usage report — tokens/runs/commits per day (default
                                   14 days); totals also include merge runs (reviewer + conflict
                                   resolution); --role <id>[,<id>...] scopes the report to the
                                   listed roles' runs, tokens, cost, and commits (merge runs
                                   and backlog tallies omitted); names the window's held
                                   wall-clock by gate — budget cap, quiet hours, disk floor and
                                   the maintenance allowance (team-only, so scoped reports omit
                                   it) — and a role's own daily-cap holds by role the same way,
                                   narrowed to the scoped roles (--json's totals carries
                                   heldByRoleCapMs only when non-empty), absent when none was
                                   held; also names the window's provider-failure holds by
                                   provider as a Held by provider holds line (--json's totals
                                   carries heldByProviderMs only when non-empty, team-only so
                                   scoped reports omit it), absent when none was held;
                                   --json prints machine-readable usage data — the
                                   collector's own payload, not the Markdown render —
                                   { days, from, to, role (role only when --role scoped
                                   the report), series, totals, coversFullWindow };
                                   -f/--follow repaints the report, or with --failures the
                                   failure digest, every couple of seconds until Ctrl+C or the
                                   process that started it exits, so a backgrounded follow does
                                   not outlive its parent; it refuses --json and --since;
  tumwater report --failures [--days N] [--since <duration>] [--role <id>[,<id>...]] [--json]
                                   Markdown failure digest — run outcomes, deltas,
                                   clustered errors, and team state changes (default
                                   14 days); --role <id>[,<id>...] scopes the digest to the listed roles'
                                   rows; --since windows the digest over a trailing
                                   span (capped at 7d); --json prints machine-readable
                                   failure data — the collector's own payload, not the
                                   Markdown render —
                                   { days, from, to, sinceMs (sinceMs only on the --since
                                   form), fromIso (fromIso only on the --since form),
                                   untilMs (untilMs only with --until), toIso (toIso only
                                   with --until), role (role only when --role scoped the
                                   digest), runs, hasEvents, emptyLog, logState, partial,
                                   oldestEventDate, outcomes, failedRunsByModel
                                   (failedRunsByModel only on a team digest and non-empty),
                                   deltas, timeSpend, lossCauses, lossCausesHidden,
                                   lossCausesBySpend, lossCausesBySpendHidden, promptStats,
                                   promptStatsByModel (promptStatsByModel only on a team
                                   digest and non-empty), errors, warnings, reviewFailures,
                                   rejections, postMergeRejections, mergeFailures, merged,
                                   mergedTotal, stateChanges, stateChangesTotal };
  tumwater report --failures --since <duration> [--until <duration>] [--role <id>[,<id>...]] [--json]
                                   The failure digest over a trailing window, compared
                                   against the equal-length window before it; --until
                                   <duration> ends both windows' span that long ago
  tumwater report --since <duration> [--until <duration>] [--role <id>[,<id>...]] [--json]
                                   Totals over a trailing window (capped at 7d) —
                                   tokens/runs/commits/cost since a point in time; totals
                                   also include merge runs (reviewer + conflict
                                   resolution); --role <id>[,<id>...] scopes the totals to the listed roles
                                   (merge runs and backlog tallies omitted); --until <duration>
                                   ends that window the given duration ago (requires --since);
                                   not combinable with --days; prints a comparison line under
                                   the Totals line naming the equal-length window before the
                                   reported one (prior → current output-token, prompt-token and cache-share, runs, commits and cost pairs, and both windows' estimated subscription spend after them), and
                                   carries the same figures as the priorTotals key in --json;
                                   also names the window's held wall-clock by gate — budget cap,
                                   quiet hours, disk floor and the maintenance allowance
                                   (team-only, so scoped reports omit it) — and a role's own
                                   daily-cap holds by role the same way, narrowed to the scoped roles
                                   (--json's totals carries heldByRoleCapMs only when non-empty),
                                   absent when none was held; also names the window's
                                   provider-failure holds by provider as a Held by provider
                                   holds line (--json's totals carries heldByProviderMs only
                                   when non-empty, team-only so scoped reports omit it);
                                   --json prints machine-readable totals — the
                                   collector's own payload, not the Markdown render —
                                   { sinceMs, fromIso, untilMs (untilMs only with --until),
                                   toIso (toIso only with --until), role (role only when
                                   --role scoped the totals), totals, priorTotals
                                   (priorTotals only when the retained log covers the
                                   equal-length prior window), runsByRole, costByRole,
                                   rejectionsByRole, postMergeRejectionsByRole,
                                   revisionsByRole, refusalsByRole, cutOffRunsByRole
                                   (cutOffRunsByRole only when the window held cut-off
                                   runs), selfCheckRevertedRunsByRole
                                   (selfCheckRevertedRunsByRole only when non-empty),
                                   highFrictionRunsByRole (highFrictionRunsByRole only
                                   when non-empty), failedRunsByRole, imageReroutesByRole,
                                   compactionsByRole, checkpointCompactionsByRole,
                                   tokensByRole, promptTokensByRole (promptTokensByRole
                                   only when the window's runs reported prompts),
                                   cacheReadTokensByRole (cacheReadTokensByRole only when
                                   the window reported cache reads), preEditPromptTokensByRole
                                   (preEditPromptTokensByRole only when the window reported
                                   pre-edit tokens), commitsByRole, mergedByRole,
                                   mergeFailedByRole, mergeFailedByReason, notionalByRole
                                   (notionalByRole only when the window's notional spend
                                   is non-zero), costByProvider, notionalByProvider,
                                   notionalByBackend (notionalByBackend only when the
                                   window had notional backend spend), runsByModel,
                                   tokensByModel, promptTokensByModel (promptTokensByModel
                                   only when the window's modelled runs reported prompts),
                                   cacheReadTokensByModel (cacheReadTokensByModel only
                                   when the window reported model cache reads),
                                   preEditPromptTokensByModel
                                   (preEditPromptTokensByModel only when the window
                                   reported model pre-edit tokens), costByModel,
                                   notionalByModel, cutOffRunsByModel, failedRunsByModel,
                                   selfCheckRevertedRunsByModel, compactionsByModel,
                                   checkpointCompactionsByModel, deferredByReason
                                   (deferredByReason only when the window deferred runs),
                                   githubIssuesByOutcome (githubIssuesByOutcome only when
                                   the window had issue-mirror outcomes), droppedReviewsByRole
                                   (droppedReviewsByRole only when the window dropped
                                   reviews), mainRedMs, mainRedByTest (mainRedByTest only
                                   when the window's red events named a test),
                                   mainRedByCulprit (mainRedByCulprit only when the
                                   window's red events blamed a merge), coversFullWindow };
  tumwater doctor [<check>...] [--list-checks [--json]] [--grep <text>] [-f/--follow] [--json] [--problems] [--kill-orphans] [--commit-backlog] [--resync-install] [--drop-broken-pins] [--retire-leftovers]
                                   Pre-flight check: node, git, repo, config, fallback
                                   model, pi, locks, update, orphans, macOS port leak
                                   (-f/--follow reruns the named checks (or all) and repaints the report
                                   every couple of seconds until Ctrl+C or its parent exits, composing with
                                   check names and --problems; it refuses --json and every repair flag (--grep <text>
                                   keeps only the checks whose name contains the text, case-insensitively, composing
                                   with check names (the intersection), --problems, --json, -f/--follow and the repair
                                   flags, and with --list-checks — where a text miss prints \`no doctor check names match
                                   "<text>"\` and exits 0, while the run path exits 1); the live form is read-only);
                                   (read-only unless --kill-orphans, --commit-backlog
                                   or --resync-install or --drop-broken-pins or --retire-leftovers:
                                   --kill-orphans first kills the orphaned processes the orphans
                                   check lists, each with its descendants; --commit-backlog first commits each uncommitted tracked
                                   backlog or brief file (PLANS.md, BUGS.md, QUESTIONS.md, their archives, the
                                   brief) on the base branch under the primary-worktree lock, so a merge the
                                   dirty file blocks can proceed; --resync-install re-syncs the root checkout's
                                   install on demand under the merge lock, so the always-on install alert's
                                   advice is one command; --drop-broken-pins first drops each refs/tumwater/
                                   pin whose commit is gone — the manual git update-ref -d the tumwater pins
                                   row names; --retire-leftovers first retires each disabled role's leftover
                                   worktree, branch and merge ref, like tumwater retire --role <id> per role,
                                   never --force; exit 0/1; --json prints the report object —
                                   { header, checks, routing, verdict, leftoverRetire (leftoverRetire only
                                   when --retire-leftovers was asked), brokenPinDrop (brokenPinDrop only
                                   when --drop-broken-pins was asked), resyncInstall (resyncInstall only
                                   when --resync-install was asked), backlogCommit (backlogCommit only
                                   when --commit-backlog was asked), orphanKill (orphanKill only when
                                   --kill-orphans was asked) }; --problems prints only the warn
                                   and fail rows (and how many ok rows it hid), the same
                                   verdict and exit code; with --json the checks array holds
                                   only those rows; naming checks (as the report prints them, any case; quote names
                                   with spaces) runs only those, and the verdict and exit code cover only them;
                                   --list-checks prints every check name in report order without running a check,
                                   for choosing a \`tumwater doctor <check>...\` target (with --json, { checks })
  tumwater config [get <key> | set <key> <value> [--json] | unset <key> [--json] | edit [--file <path>] [--json] | --diff]
                                   Show the effective config (defaults + tumwater.json) as
                                   JSON; get one key's resolved value as JSON; set one
                                   top-level key — quietHours ("23:00-07:00" or ""),
                                   quietHoursPerRole (per-role windows), maxDailyCostUsd,
                                   fallback, among others
                                   (JSON-parsed when parseable, else a literal string) —
                                   and confirm it; unset one key, removing its value so it
                                   reverts to its default or disappears from its map or
                                   section; edit replaces the whole file, opening tumwater.json in $VISUAL/$EDITOR or taking its replacement from --file, then validating it the way a load does and writing it atomically (it leaves the file byte-identical when the saved text is unchanged, and refuses malformed JSON, a non-object, or an invalid value); --diff
                                   prints only the resolved settings that
                                   differ from the built-in defaults, naming a changed
                                   role as roles.<id>. Dotted keys
                                   (maxDailyCostUsdPerRole.feature
                                   1.5, roles.qa.model x) merge one entry into the existing
                                   map or role entry; bare keys replace the whole value.
                                   roles still merges the built-in catalog per entry, so
                                   disable a role with roles.<id>.enabled false, not by
                                   omitting it. With [--json], each write prints one
                                   acknowledgement object instead of the confirmation prose —
                                   set's {command, action:"set", key, value,
                                   status:"set"|"unchanged", note (note only when the write
                                   carries one)}, unset's {command, action:"unset", key,
                                   status:"removed"|"not_set", oldValue (oldValue only when
                                   the file held the key), resolved (resolved only when the
                                   key still resolves after removal)}, and edit's
                                   {command, action:"edit", file, status:"set"|"unchanged"}
  tumwater logs [-f/--follow] [-n N] [--since <duration>] [--until <duration>] [--role <id>[,<id>...]] [--grep <text>] [--type <event type>[,<event type>...]] [--result <class>[,<class>...]] [--count] [--notable] [--json]
                                   Show (and follow) tumwater events; --since shows the
                                   events of the past window (capped at 7d); --until ends that
                                   window the given duration ago (requires --since); --grep shows
                                   only events whose type or rendered line matches,
                                   case-insensitively (-n bounds the scanned window, not
                                   the printed rows; it composes with --since); --type shows only events of the listed
                                   exact event types (comma-separated), and an older event name matches its current one (it
                                   composes with --since); --count
                                   prints one \`N \u00d7 <type>\` line per present event type
                                   (most-frequent first) over the selected window instead
                                   of the rows; --notable
                                   keeps only non-routine events, the dashboard feed's Notable
                                   choice (it composes with --since, --grep, --type, --role,
                                   -n, -f and --json); --result shows only run_end events whose outcome falls in the listed
                                   history classes (merged = changed/queued, none = no_change/skipped/user_aborted,
                                   refused = refused, problems = any other result) and drops every non-run_end event
                                   (it composes with --since, --grep, --type, --role, -n, -f, --count and --json); --json
                                   prints each event as one
                                   JSON object per line (NDJSON) — the raw event objects
                                   as stored in the log, instead of the rendered text
                                   (with --count, one JSON object mapping type \u2192 count)
  tumwater logs --transcript <id> [-f/--follow] [-n N] [--prompt] [--grep <text>] [--json]
                                   Show (and follow) that role's pi transcript
                                   (--prompt also shows each run's exact prompt text)
                                   (--grep keeps only the entries containing the text, under their run's separator)
                                   (--json prints one { "transcript": [...] } document of the rendered lines, an empty transcript an empty array; it refuses -f/--follow and composes with -n, --prompt and --grep)
  tumwater logs --start-log [-f/--follow] [--grep <text>]
                                   Show the raw stdout/stderr \`tumwater start --detach\` appends to
                                   .tumwater/log/start.log, verbatim (--grep keeps only the lines
                                   containing the text, case-insensitively; -f prints the current
                                   file's lines and then follows every line appended after, a
                                   missing log one it begins anyway; every other logs flag refuses
                                   beside it)
  tumwater notify --test [--json]     Run the configured notify hook once with a synthetic event
                                   so the command can be checked before a real page
                                   (--json answers one { "command", "status", "exitCode", "timedOut" }
                                   object instead of prose — status passed or failed, exitCode the
                                   hook's own code (null on a timeout, which sets timedOut) — and
                                   ignores the hook's own output; a missing notify setting still
                                   fails with the same wording and no JSON)
  tumwater history [--role <id>[,<id>...]] [-n N] [-f/--follow] [--since <duration>]
                   [--until <duration>] [--grep <text>]
                   [--result <merged|none|refused|problems>[,...]] [--model <selector>[,...]]
                   [--summary] [--by role|model] [--json]
                                   One row per completed run, newest first — time, role,
                                   run number, result, duration, tokens/cost, and the
                                   summary (or error), each row one line; --since <duration>
                                   shows the window's runs instead of the last N (capped at
                                   7d, like logs --since); --until <duration> ends that
                                   window the given duration ago (requires --since);
                                   --grep <text> keeps only rows whose line matches,
                                   case-insensitively (like logs --grep);
                                   -f prints the last N rows oldest first, then one row
                                   per run as it ends, until Ctrl+C or its parent exits (not
                                   with --since); with --json, one compact
                                   JSON row per line (the --json row shape), like logs -f --json;
                                   --role takes a comma list, keeping the rows of any listed role (a base id takes its instances too);
                                   --result <class>[,<class>...] narrows to the listed outcome classes — merged
                                   (merged or waiting to merge), none (no_change/skipped/user_aborted),
                                   refused (a run that deliberately declined its entry), or
                                   problems (everything else) — composed with --role, --since,
                                   -n, and --grep; --model <selector>[,...] keeps only the
                                   runs that started on the listed models (the exact selectors --by model prints); --json prints the rows as
                                   machine-readable history data — ts, tokens, and costUsd
                                   kept raw, the GUI's /api/history payload; --summary prints one line per role
                                   counting its runs by outcome class and its run time, with the time of its newest change (and a total line)
                                   instead of the rows; with -f/--follow it repaints the tally
                                   every couple of seconds until Ctrl+C or its parent exits (it
                                   refuses --json — the live form is read-only — and --since);
                                   with --json, ${SUMMARY_JSON_KEYS}
                                   --by model groups the summary by the model each run started on instead
                                   of by role; with --json, { models, total }
  ${RUN_DETAIL_USAGE}
                                   One run's full event trail — a summary header (result, or
                                   in flight, with duration, tokens and cost, and the commit)
                                   then every event of that run in time order; a run still in
                                   flight shows its events so far; a run waiting to merge
                                   shows its merge verdict once the merge finishes; -f/--follow
                                   repaints the same trail every couple of seconds until Ctrl+C
                                   or the process that started it exits, so a backgrounded follow
                                   does not outlive its parent, and refuses --json because the
                                   live form is read-only (it pins the run it resolved on its
                                   first frame — with --last, a newer completed run does not take
                                   over the view); --last
                                   shows the role's newest finished run instead of numbering
                                   one (with no <role>, the newest finished run of any
                                   role); --result <class>[,...] (with --last) picks the newest
                                   run in the listed outcome classes instead (the listing's
                                   --result classes; scans the role's last 200 runs);
                                   --model <selector>[,...] (with --last) picks the newest
                                   run that started on a listed model (the listing's --model
                                   match; composes with --result);
                                   --stat appends the commit's per-file git show --stat
                                   summary; --patch appends the commit's full git show patch
                                   (after --stat's summary when both are given);
                                   --transcript appends the agent transcript of the
                                   runs that started in that run's window;
                                   --prompt (with --transcript) also shows each run's exact
                                   prompt text;
                                   --grep <text> (with --transcript) keeps only the transcript
                                   entries containing the text, case-insensitively, under their
                                   run's separator (like logs --transcript --grep);
                                   --json prints the collector's payload
  tumwater diff [-f/--follow] [--json]
                                   One line per role holding pending work — the ahead-of-main
                                   commit count and uncommitted-file count, no patch; roles
                                   with no worktree or nothing pending are skipped, and a
                                   missing baseline prints the per-role view's degradation
                                   line; --json prints the {mainBranch, roles} roster;
                                   -f/--follow repaints the same view every couple of seconds
                                   until Ctrl+C or the process that started it exits, so a
                                   backgrounded follow does not outlive its parent; it refuses --json
  tumwater diff --role <id>[,<id>...] [--stat] [--path <path>] [-f/--follow] [--json]
                                   Show the change that role holds: its branch's unmerged
                                   commits (one line each, plus the ahead-of-main patch) and
                                   its worktree's uncommitted edits (the file list, plus the
                                   patch — staged and unstaged alike); a role with no workspace
                                   yet prints \`no worktree for <id>\`; --stat prints each patch's per-file
                                   \`git diff --stat\` summary instead; --path keeps only the commits, patch and
                                   uncommitted edits under that repo-relative file or directory
                                   (composes with --stat, --json and a comma list); --json prints the
                                   collector's payload as machine-readable data; a comma list prints each listed
                                   role's view in that order, separated by a blank line (--json: {mainBranch, roles})
  tumwater diff --overlaps [--role <id>[,<id>...]] [--path <path>] [-f/--follow] [--json]
                                   List each file two or more roles' pending changes touch
                                   (committed ahead of main or uncommitted), one line per path
                                   naming those roles; --role keeps only the files a listed
                                   role holds (a base id includes its instances), each still
                                   naming every holder; --path keeps only the files
                                   at or under that repo-relative file or directory;
                                   --json prints {mainBranch, state, overlaps}
  tumwater reviews [-f/--follow] [--accept <n> [--expect-commit <sha>]] [--role <id>[,<id>...]] [--status <state>[,<state>...]] [--grep <text>] [--json]
                                   List the post-merge review queue (\.tumwater/state
                                   /post-review.json) in FIFO order: one line per merged commit
                                   waiting for its review — position, role, short sha, summary,
                                   and either its rejected reasons
                                   (\`[rejected — <reasons>]\`) or its
                                   failed-review-run count (\`[N failed review runs]\`); a review
                                   its reviewer's withheld fix pre-check left failing carries that
                                   objection too (\`[reviewer's finding — <first finding> (+N
                                   more)]\`), so the row names what to act on, not just how many
                                   runs failed; an entry
                                   a runner is reviewing right now carries the reviewing bracket
                                   (\`[reviewing — <runner> <elapsed>]\`) naming the runner
                                   and the elapsed since its review run began, read from the
                                   runner state, not the queue file; an empty
                                   queue prints \`post-merge review queue empty\`; --json prints
                                   the normalized { pending: [...] } list for scripts, each row
                                   carrying \`position\` — the 1-based whole-queue number the
                                   list prints and \`--show <n>\`/\`--accept <n>\` address, kept
                                   even when a filter narrows the list; --role
                                   keeps only the listed roles' entries (a base role id taking
                                   its instances too), each under its position in the whole
                                   queue; --status keeps only the entries in the listed states
                                   (waiting, failing, reviewing, rejected, fixed; reviewing is
                                   an entry a runner is reviewing right now, derived from the
                                   runner state rather than the queue file; an entry turned back
                                   is rejected first, and fixed means its repair already merged
                                   on main — the terminal record), each under its position in
                                   the whole queue, and composes with --role; --grep <text>
                                   keeps
                                   only the entries whose role, role label, commit, summary,
                                   body, a rejection reason, a kept finding or the last failure
                                   contains the text, case-insensitively, each under its
                                   position in the whole queue, matching before the list's
                                   80/60-character squashes;
                                   composes with --role, --status and -f/--follow;
                                   -f/--follow repaints the queue every
                                   couple of seconds until Ctrl+C or the process that started it
                                   exits, so a backgrounded follow does not outlive its parent;
                                   it refuses --json; --accept <n>
                                   removes the Nth queued entry (the position \`tumwater reviews\`
                                   prints) as deliberately accepted unreviewed, logging a warning;
                                   --expect-commit <sha> pins that position to the commit the list
                                   printed (the row's 8-character short sha or the full commit, any
                                   case); a position now holding another commit refuses with
                                   \`post-merge review <n> is now <roleLabel> <shortSha> — the list
                                   changed since you read it; nothing changed\`, writing nothing;
                                   it refuses an entry whose repair already merged (\`fixed\`);
                                   --accept <n> --json prints {accepted: {role, commit,
                                   summary}} in place of that prose; no ready-repo gate for
                                   the read, a missing or torn file degrades to the empty or
                                   well-formed list
  tumwater reviews --show <n> [--json]
                                   Print the Nth entry as \`tumwater reviews\` numbers it, in
                                   full — the whole summary, the whole commit body, every
                                   rejection reason, and the failed-run count with the last
                                   failure's whole text (the fields the list squashes to
                                   80/60 characters or never prints) — so you can read
                                   why a merged commit was turned back without opening
                                   post-review.json; read-only and needing no ready repo, like
                                   the list; --json prints the entry object unsquashed for
                                   scripts (no header text) — the same object, plus the
                                   \`position\` its list row carries
  tumwater reviews --requeue-dropped --since <YYYY-MM-DD> [--json]
                                   Queue again the post-merge reviews the event log records as
                                   dropped on or after that local day, for commits on main the
                                   queue does not already hold; --json prints the counts. Refused
                                   with --role, --status, --grep, --show and --accept.
  tumwater backlog [--ready] [--held] [--grep <text>] [--done] [-f/--follow] [--json]
                                   Show planned features, open bugs, and open questions (the
                                   dashboards' backlog view); --json prints machine-readable
                                   backlog data — the plans, bugs, questions, holds, inProgress
                                   keys: plan and bug rows carry position, title, body, hold,
                                   inProgress, plus — on a row whose heading carries a filing
                                   stamp — since and ageDays, the same pair the entry's own list
                                   prints; question rows carry position, title, body, askedBy,
                                   plus the same pair on a dated heading; position is the
                                   1-based number the entry's own list prints and plan|bug
                                   --show/--cancel <n> or
                                   questions answer <n> take; a series with two or more
                                   blocked parts prints as one heading (--json still lists every
                                   entry); an entry a role is
                                   working on carries \`[working on it: feature #2]\` (--json:
                                   an \`inProgress\` key parallel to the arrays); --ready keeps only the
                                   planned plans and open bugs no hold keeps from being
                                   picked (entries a role is working on stay), and --held its
                                   inverse, only the ones a hold keeps from being picked (mutually
                                   exclusive); --grep keeps the
                                   entries whose heading or body contains the text, case-insensitively;
                                   the --json filters keep each kept row's unfiltered position and
                                   its since/ageDays;
                                   --done lists the newest done plans and fixed bugs instead
                                   (PLANS-DONE.md and BUGS-FIXED.md, plus any still under the
                                   live files' ## Done / ## Fixed), in two labeled sections,
                                   newest first, numbered within each section (10 per section by
                                   default; -n <count> caps each; --grep keeps matches under
                                   their unfiltered numbers); --json prints the { donePlans,
                                   fixedBugs } document, each { entries, older } with its rows
                                   carrying position, title, body, completedOn; --done composes
                                   with -n, --grep, -f/--follow and --json, and refuses --ready
                                   and --held;
                                   -f/--follow repaints the backlog every couple of seconds until
                                   Ctrl+C or the process that started it exits, so a backgrounded
                                   follow does not outlive its parent; it refuses --json
  tumwater quarantine [-f/--follow] [--show <n>] [--release <n> [--expect-test <test>]] [--grep <text>] [--json]
                                   List the flake quarantine — the tests the review gate recorded
                                   as failing then passing on the same tree
                                   (.tumwater/state/quarantine.json), oldest first, each naming
                                   its first-seen and last-seen age, flake count, and the BUGS.md
                                   entry filed for it (or "not filed"); empty prints
                                   "flake quarantine is empty"; --json prints the same rows as
                                   { tests: [...] }; --grep <text> keeps only the entries whose
                                   test path or filed-bug heading contains the text,
                                   case-insensitively, each under its whole-list number, and
                                   composes with -f/--follow and --json;
                                   -f/--follow repaints the list every couple of
                                   seconds until Ctrl+C or the process that started it exits, so a
                                   backgrounded follow does not outlive its parent, and it refuses
                                   --json; read-only except --release <n>, which
                                   removes the Nth entry the list prints at the user's
                                   request, logging a warning — for a flake fixed or judged gone
                                   before its bug closes; --expect-test <test> pins that position
                                   to the test name the list printed; a position now holding
                                   another test refuses with \`quarantined test <n> is now
                                   "<test>" — the list changed since you read it; nothing
                                   changed\`, writing nothing; otherwise a test leaves the list when
                                   its filed bug leaves BUGS.md ## Open; --show <n> prints the
                                   Nth entry as the list numbers it, in full — the whole test
                                   path, first-seen and last-seen ages, flake count, the whole
                                   filed bug (or "not filed"), a recurred flag and, when one is
                                   stored, the kept failing output verbatim — read-only, needing
                                   no ready repo, like the list; --release <n> --json prints
                                   {released: {position, test}} in place of the prose
                                   acknowledgement; --show <n> --json prints that entry's
                                   object
  tumwater issues [-f/--follow] [--scan] [--open|--closed|--lost] [--show <n>] [--grep <text>] [--json]
                                   List what the GitHub-issues mirror last saw — the open issues
                                   of the project's GitHub remote and what tumwater did about
                                   each, read from its ledger (.tumwater/state/github-issues.json)
                                   and never by calling gh, so the command works with gh nowhere
                                   on PATH; a header names the repo, branch, open count and how
                                   long ago the scan ran, then each open issue numbered 1..N by
                                   issue number, naming its title, trusted or untrusted, mirrored
                                   or not mirrored, fixed for an issue a director reported fixed,
                                   and its age; a mirror with no ledger prints
                                   "the GitHub issues mirror has not been read yet"; --json prints
                                   { read, repo, branch, checkedAt, gh, reason (reason only when the
                                   gh probe was not ok), issues: [...] }, each issue with its
                                   position, number, title, url, author, trusted, mirrored, labels
                                   and updatedAt plus the mirror's own state — a mirror that has
                                   never been read prints { read: false, repo, branch } instead; a
                                   ledger whose gh probe was not ok lists its issues and adds one
                                   line naming that state and its reason; --grep <text> keeps only
                                   the issues whose number or title contains the text,
                                   case-insensitively, each under its whole-list number, so --show
                                   addresses the same issue, and no match in a non-empty mirror
                                   prints "no GitHub issues match <text>"; --open, --closed and
                                   --lost each keep one state of the mirror — --closed the issues
                                   tumwater closed, listed last, --lost the issues GitHub closed
                                   upstream, listed after those, --open the issues still open —
                                   each kept row under its whole-list number, and spelling any
                                   two is refused as mutually exclusive: each keeps the issues
                                   the other hides; a state filter finding nothing in a
                                   non-empty mirror prints "no open GitHub issues", "no closed
                                   GitHub issues" or "no lost GitHub issues", and composes with
                                   --grep, whose no-match line wins; --show <n> prints the
                                   Nth issue as the list numbers it, in full — the whole title,
                                   url, author and its association, labels, the update time,
                                   tumwater's state for it (queued, declined with its reason, fixed
                                   by a sha, closed, waiting for a push, or every mirroring entry
                                   retired), each backlog entry (file, section and heading) whose
                                   heading mirrors it, read at the ledger's branch tip, and the
                                   body excerpt when the ledger holds one;
                                   --scan runs one mirror scan on demand before the read — a GitHub
                                   read now instead of waiting for the team's hourly clock — through
                                   the same core the orchestrator's poll
                                   calls, then prints the fresh list; --scan is the one gh call
                                   the read makes, so it needs a ready repo and writes the ledger;
                                   it runs no close pass and does not move the poll's scan
                                   clock; --scan refuses -f/--follow ("--scan runs one read and
                                   prints; -f/--follow repaints — drop one of them"), a disabled
                                   mirror ("the GitHub issues mirror is off —
                                   githubIssues.enabled is false") and a project with no GitHub
                                   remote ("this project pushes to no GitHub repo — the mirror
                                   has nothing to read"), and a scan whose gh probe was not ok
                                   fails with the scan's own reason line and prints no list;
                                   read-only, needing no ready repo and no gh; -f/--follow
                                   repaints this read every couple of seconds until Ctrl+C or the
                                   process that started it exits, re-reading the ledger each frame
                                   so a scan that lands while it runs shows in the next repaint;
                                   --json refuses -f/--follow
  tumwater salvage [-f/--follow] [--grep <text>] [--show <n>] [--drop <n> [--expect-file <path>]] [--apply <n> [--dry-run] [--expect-file <path>]] [--json]
                                   List the workspace patches kept for you under
                                   .tumwater/salvage/ — a settled run's discarded edits or a
                                   verification's scratch output — as the doctor's "salvage
                                   patches" row counts them, oldest first, each naming its file,
                                   how long ago it was saved, its size and the session retention
                                   deadline it goes at (with sessionRetentionDays: 0 that row
                                   says retention is off and the patch is never pruned); an
                                   empty dir prints
                                   "no salvaged workspace patches are kept for you"; --json
                                   prints the same patches as { patches: [...] }, each with
                                   position, file, savedAt, bytes and prune; read-only and
                                   needing no
                                   ready repo, like the list; --grep <text> keeps only the
                                   patches whose file name or patch text contains the text,
                                   case-insensitively, each under its whole-list number, so
                                   --show <n> still addresses the same patch; a non-empty dir
                                   where nothing matches prints "no salvaged workspace patches
                                   match \"<pattern>\"" while an empty dir keeps "no salvaged
                                   workspace patches are kept for you";
                                   -f/--follow repaints the list every couple of seconds until
                                   Ctrl+C or the process that started it exits, so a backgrounded
                                   follow does not outlive its parent, re-reading
                                   .tumwater/salvage/ each frame so a patch a run keeps appears
                                   without a rerun; it composes with --grep and refuses
                                   --json; --show <n> prints the
                                   Nth patch as the list numbers it, in full — a header naming
                                   the position and file, the saved-ago and size line, git's
                                   per-file diffstat (git apply --stat) when the patch is a
                                   valid diff (omitted otherwise), then the patch text
                                   verbatim; --show <n> --json prints that patch's object —
                                   position, file, savedAt, bytes, the diffstat as stat
                                   (null when it is not a valid diff) and the exact patch
                                   text as patch; --drop <n> deletes the
                                   Nth patch as the list numbers it, leaving every other kept
                                   patch and pending/<role>/ alone, printing "dropped
                                   salvaged workspace patch <n>: <file>"
                                   (or { dropped: { position, file } } with --json);
                                   --expect-file <path> pins --drop and --apply to the file the
                                   list printed; a position now holding another patch refuses
                                   with "salvage patch <n> is now <file> — the list changed
                                   since you read it; nothing changed", writing nothing;
                                   --apply <n> applies the Nth patch to the
                                   current checkout as unstaged edits — it needs a git
                                   checkout, refuses when the patch does not apply cleanly
                                   (changing no files), and never commits or deletes the
                                   patch, printing "applied salvaged workspace patch <n>:
                                   <file>" (or { applied: { position, file } } with --json);
                                   --apply <n> --dry-run asks the apply's git apply --check
                                   question alone and writes nothing — it needs a git checkout,
                                   prints "would apply …" and exits 0 when the patch fits
                                   ("nothing was written"), and fails (exit 1) with the apply's
                                   refusal when it no longer does ("no files were changed");
                                   --json prints { dryRun: true, position, file, applies },
                                   exit 1 when applies is false; --dry-run is an unknown flag
                                   on the list, --show and --drop
  tumwater archive [--dry-run] [--json]
                                   Move the finished entries still under PLANS.md ## Done and
                                   BUGS.md ## Fixed to the top of PLANS-DONE.md and BUGS-FIXED.md
                                   and commit them on the base branch, waiting for a merge in
                                   progress; a starting team does the same, and a role's own
                                   finished entry moves when its change commits;
                                   --dry-run lists the entries it would move and drop, writing
                                   nothing and making no commit (--json with it prints the same
                                   moved rows with dryRun: true and commit: null);
                                   --json prints { dryRun (dryRun only on the --dry-run
                                   form), archived, commit, moved }: commit is the full sha
                                   when a real archive committed, null on the dry-run and
                                   nothing-to-move forms; each moved row carries file (the
                                   live file), archive (the archive file), titles (the
                                   headings that moved) and dropped (the entries dropped
                                   because the archive already held them)
  tumwater bug "<symptom>" [--json]
                                   File a bug into BUGS.md ## Open as you (stamped
                                   with today's date) and wake the bugfix role; --json prints
                                   the {file, title, stamp} payload as data
  tumwater bug --file <path> [--json]
                                   File a bug from a markdown file ("-" reads stdin): the first
                                   non-blank line is the symptom, the rest is the body kept
                                   line for line; wakes the bugfix role
  tumwater bug --release <n> [--expect-title <title>] [--json]
                                   Lift the Refused or the
                                   Needs review notes from the Nth entry in BUGS.md ## Open (as
                                   \`tumwater bug --list\` lists it), commit it on main, and wake
                                   the bugfix role; --expect-title <title> refuses the write —
                                   nothing changes — when the entry at <n> is no longer titled
                                   <title>; --json prints {file, title, lifted}
  tumwater bug --top <n> [--expect-title <title>] [--json]
                                   Move the Nth entry (as \`tumwater bug --list\` lists it) to
                                   the head of BUGS.md ## Open, so bugfix claims it next; commit
                                   it on main; no wake; --expect-title <title> refuses the write
                                   — nothing changes — when the entry at <n> is no longer titled
                                   <title>; --json prints {file, title}
  tumwater bug --bottom <n> [--expect-title <title>] [--json]
                                   Move the Nth entry (as \`tumwater bug --list\` lists it) to
                                   the end of BUGS.md ## Open, so bugfix claims it last; commit
                                   it on main; no wake; --expect-title <title> refuses the write
                                   — nothing changes — when the entry at <n> is no longer titled
                                   <title>; --json prints {file, title}
  tumwater bug --cancel <n> [--expect-title <title>] [--json]
                                   Remove the Nth entry in BUGS.md ## Open (as \`tumwater
                                   bug --list\` lists it); no wake; --expect-title <title>
                                   refuses the write — nothing changes — when the entry at
                                   <n> is no longer titled <title>; --json prints {file, title}
  tumwater bug --retire <n> [--reason <text>] [--expect-title <title>] [--json]
                                   Move the Nth entry in BUGS.md ## Open (as \`tumwater
                                   bug --list\` lists it) to ## Fixed as retired — closed
                                   without being fixed — keeping its body and adding a
                                   retired-YYYY-MM-DD-by-the-user stamp and a **Retired
                                   YYYY-MM-DD by the user[: <reason>]** first body line; no
                                   wake; --expect-title <title> refuses the write — nothing
                                   changes — when the entry at <n> is no longer titled
                                   <title>; --json prints {file, title, retiredOn, reason?}
  tumwater bug --edit <n> "<symptom>" [--expect-title <title>] [--json]
                                   Replace the Nth entry's text in BUGS.md ## Open in place,
                                   keeping its position and original filing stamp; no wake;
                                   --expect-title <title> refuses the write — nothing
                                   changes — when the entry at <n> is no longer titled
                                   <title>; --json prints {file, title}
  tumwater bug --edit <n> --file <path> [--expect-title <title>] [--json]
                                   Replace the Nth entry from a markdown file ("-" reads
                                   stdin): the first non-blank line is the title (symptom), the rest
                                   the body kept line for line; position and original stamp
                                   kept; no wake; --expect-title <title> refuses the write —
                                   nothing changes — when the entry at <n> is no longer
                                   titled <title>; --json prints {file, title}
  tumwater bug --edit <n> [--expect-title <title>] [--json]
                                   With neither text nor --file, open the Nth entry as --show
                                   prints it in $VISUAL or $EDITOR and write it back on save;
                                   an unchanged buffer writes nothing; an --expect-title
                                   mismatch refuses at the write after the editor closes —
                                   the buffer is discarded, the file untouched, nothing
                                   changed
  tumwater bug --list [-f/--follow] [--ready] [--held] [--older-than <days>] [--grep <text>] [--json]
                                   List the entries in BUGS.md ## Open, numbered (the read
                                   half of --edit/--cancel), each with its eligibility mark;
                                   --json prints the {entries} array — position, title, body,
                                   hold, inProgress, since, ageDays, waitClosesInDays — as data;
                                   since and ageDays only on a heading that carries a filing
                                   stamp; waitClosesInDays only on an awaiting-recurrence bug;
                                   \`[working on it: …]\` marks an entry a role is working on;
                                   --ready keeps only the entries
                                   no hold keeps from being picked (entries a role is working
                                   on stay), and --held its inverse, only the ones a hold
                                   keeps from being picked, each under their unfiltered
                                   numbers (mutually exclusive); --older-than <days> keeps
                                   only the entries whose filing stamp is at least <days> days
                                   old (0 admits every dated entry; an undated entry is always
                                   kept; refused with --done); --grep keeps the
                                   entries whose heading or body contains the text,
                                   case-insensitively; -f/--follow repaints the list every
                                   couple of seconds until Ctrl+C or the process that started
                                   it exits, composing with --ready/--held and --grep and refusing
                                   --json
  tumwater bug --list --done [-f/--follow] [-n <count>] [--grep <text>] [--json]
                                   List the newest entries, numbered, in BUGS.md ## Fixed, newest first
                                   (default 10); --json prints {entries, older}, each entry
                                   with position, title, body, completedOn
                                   --grep keeps the entries whose heading or body contains the
                                   text, case-insensitively, numbered as without it; -f/--follow
                                   repaints the list until Ctrl+C or the process that started
                                   it exits and refuses --json
  tumwater bug --show <n> [--json] Print the Nth entry as the markdown file --edit <n> --file
                                   reads (title, blank line, body with indentation kept);
                                   --json prints {position, title, body, hold}
  tumwater bug --show <n> --done [--json]
                                   Print the Nth entry of \`bug --list --done\` (newest first) in
                                   full; --json prints {position, title, body, completedOn}
  tumwater plan "<title>" [body...] [--json]
                                   File a plan request into PLANS.md ## Planned as you
                                   (stamped with today's date; the feature role fleshes the stub
                                   out on pickup) and wake the feature role; --json prints the
                                   {file, title, stamp} payload as data
  tumwater plan --file <path> [--json]
                                   File a plan request from a markdown file ("-" reads stdin):
                                   the first non-blank line is the title, the rest is the body
                                   kept line for line; wakes the feature role
  tumwater plan --release <n> [--expect-title <title>] [--json]
                                   Lift the Refused or the
                                   Needs review notes from the Nth entry in PLANS.md ## Planned
                                   (as \`tumwater plan --list\` lists it), commit it on main,
                                   and wake the feature role; --expect-title <title> refuses the
                                   write — nothing changes — when the entry at <n> is no longer
                                   titled <title>; --json prints {file, title, lifted}
  tumwater plan --top <n> [--expect-title <title>] [--json]
                                   Move the Nth entry (as \`tumwater plan --list\` lists it) to
                                   the head of PLANS.md ## Planned, so feature claims it next;
                                   commit it on main; no wake; --expect-title <title> refuses the
                                   write — nothing changes — when the entry at <n> is no longer
                                   titled <title>; --json prints {file, title}
  tumwater plan --bottom <n> [--expect-title <title>] [--json]
                                   Move the Nth entry (as \`tumwater plan --list\` lists it) to
                                   the end of PLANS.md ## Planned, so feature claims it last;
                                   commit it on main; no wake; --expect-title <title> refuses the
                                   write — nothing changes — when the entry at <n> is no longer
                                   titled <title>; --json prints {file, title}
  tumwater plan --cancel <n> [--expect-title <title>] [--json]
                                   Remove the Nth entry in PLANS.md ## Planned (as \`tumwater
                                   plan --list\` lists it); no wake; --expect-title <title>
                                   refuses the write — nothing changes — when the entry at
                                   <n> is no longer titled <title>; --json prints {file, title}
  tumwater plan --retire <n> [--reason <text>] [--expect-title <title>] [--json]
                                   Move the Nth entry in PLANS.md ## Planned (as \`tumwater
                                   plan --list\` lists it) to ## Done as retired — closed
                                   without being built — keeping its body and adding a
                                   retired-YYYY-MM-DD-by-the-user stamp and a **Retired YYYY-MM-DD
                                   by the user[: <reason>]** first body line; no wake; --expect-title
                                   <title> refuses the write — nothing changes — when the
                                   entry at <n> is no longer titled <title>; --json prints
                                   {file, title, retiredOn, reason?}
  tumwater plan --edit <n> "<title>" [body...] [--expect-title <title>] [--json]
                                   Replace the Nth entry's heading and body in PLANS.md ##
                                   Planned in place, keeping its position and original stamp;
                                   no wake; --expect-title <title> refuses the write —
                                   nothing changes — when the entry at <n> is no longer
                                   titled <title>; --json prints {file, title}
  tumwater plan --edit <n> --file <path> [--expect-title <title>] [--json]
                                   Replace the Nth entry from a markdown file ("-" reads
                                   stdin): the first non-blank line is the title, the rest
                                   the body kept line for line; position and original stamp
                                   kept; no wake; --expect-title <title> refuses the write —
                                   nothing changes — when the entry at <n> is no longer
                                   titled <title>; --json prints {file, title}
  tumwater plan --edit <n> [--expect-title <title>] [--json]
                                   With neither text nor --file, open the Nth entry as --show
                                   prints it in $VISUAL or $EDITOR and write it back on save;
                                   an unchanged buffer writes nothing; an --expect-title
                                   mismatch refuses at the write after the editor closes —
                                   the buffer is discarded, the file untouched, nothing
                                   changed
  tumwater plan --list [-f/--follow] [--ready] [--held] [--older-than <days>] [--grep <text>] [--json]
                                   List the entries in PLANS.md ## Planned, numbered (the
                                   read half of --edit/--cancel), each with its eligibility
                                   mark; --json prints the {entries} array — position, title,
                                   body, hold, inProgress, since, ageDays — as data; since and
                                   ageDays only on a heading that carries a filing stamp;
                                   \`[working on it: …]\`
                                   marks an entry a role is working on; a series' blocked
                                   parts show as one line naming their positions; --ready keeps
                                   only the entries no hold keeps from being picked (entries a
                                   role is working on stay), and --held its inverse, only the
                                   ones a hold keeps from being picked, each under their
                                   unfiltered numbers (mutually exclusive); --older-than <days>
                                   keeps only the entries whose filing stamp is at least
                                   <days> days old (0 admits every dated entry; an undated
                                   entry is always kept; refused with --done); --grep keeps the
                                   entries whose heading or body contains the text,
                                   case-insensitively; -f/--follow repaints the list
                                   every couple of seconds until Ctrl+C or the process that
                                   started it exits, composing with --ready/--held and --grep and
                                   refusing --json
  tumwater plan --list --done [-f/--follow] [-n <count>] [--grep <text>] [--json]
                                   List the newest entries, numbered, in PLANS.md ## Done, newest first
                                   (default 10); --json prints {entries, older}, each entry
                                   with position, title, body, completedOn
                                   --grep keeps the entries whose heading or body contains the
                                   text, case-insensitively, numbered as without it; -f/--follow
                                   repaints the list until Ctrl+C or the process that started
                                   it exits and refuses --json
  tumwater plan --show <n> [--json]
                                   Print the Nth entry as the markdown file --edit <n> --file
                                   reads (title, blank line, body with indentation kept);
                                   --json prints {position, title, body, hold}
  tumwater plan --show <n> --done [--json]
                                   Print the Nth entry of \`plan --list --done\` (newest first) in
                                   full; --json prints {position, title, body, completedOn}
  tumwater questions [-f/--follow] [--grep <text>] [--role <id>[,<id>...]] [--json]
                                   List open questions numbered (the read half of the
                                   question outbox); --grep keeps the questions whose
                                   heading or body contains the text, case-insensitively,
                                   numbered as without it; --role keeps only the questions whose
                                   heading's "(asked by <role> …)" clause names a listed role
                                   (a base id includes its instances), composing with --grep
                                   and -f; --json prints the {questions}
                                   array — position, title, body, askedBy — as data
                                   -f/--follow repaints the outbox every couple of seconds
                                   until Ctrl+C or the process that started it exits, so a
                                   backgrounded follow does not outlive its parent; it refuses
                                   --json, --show and the answer form
  tumwater questions --answered [-f/--follow] [-n <count>] [--grep <text>] [--role <id>[,<id>...]] [--json]
                                   List the newest answered questions, numbered, newest first
                                   (default 10), each with its answer line; --json prints {questions,
                                   older}, each with position, title, body, askedBy, answeredOn
                                   --grep keeps the questions whose heading or body contains the
                                   text, case-insensitively, numbered as without it; --role keeps
                                   only the questions whose heading's "(asked by <role> …)" clause
                                   names a listed role (a base id includes its instances), and
                                   composes with --grep, -n and -f
                                   -f/--follow repaints the list every couple of seconds until
                                   Ctrl+C or the process that started it exits, so a backgrounded
                                   follow does not outlive its parent; it refuses --json, --show
                                   and the answer form
  tumwater questions --show <n> --answered [--json]
                                   Print the Nth entry of "questions --answered" (newest
                                   first) in full, context and recorded answer; --json
                                   prints {position, title, body, askedBy, answeredOn}
  tumwater questions --show <n> [--json]
                                   Print the Nth open question in full (heading, blank line,
                                   body), the numbering "questions" lists and "questions
                                   answer <n>" takes; --json prints {position, title, body,
                                   askedBy, since, ageDays}
  tumwater questions answer [--json] <n> "<decision>" [--expect-title <title>]
                                   Answer the Nth open question: stamps today's date on the
                                   entry and moves it to ## Answered with your decision.
                                   --json prints the result as data and must precede <n>:
                                   a --json after the decision is recorded as part of it;
                                   roles read the answer at their next run; --expect-title
                                   <title> answers only while position <n> still holds that
                                   title — a list that moved since you read it refuses and
                                   nothing changes
  tumwater questions answer [--json] <n> --file <path> [--expect-title <title>]
                                   Read the decision from the file (- for stdin, as a lone
                                   - decision also does) with its lines kept; a ## or ###
                                   heading line outside a code fence, or an unclosed fence,
                                   is refused; --expect-title <title> guards the position
                                   the same way it guards the inline form
  tumwater questions answer [--json] <n>
                                   With no decision, open the question in $VISUAL/$EDITOR;
                                   only the text above the marker line is recorded
  tumwater brief [--json]          Show the project's brief and the file that holds it; the
                                   read form prints a "brief: N of 4096 chars" usage line and
                                   --json carries { file, prompt, chars, maxChars }
  tumwater brief --file <path> [--json]
                                   Replace the brief with the file's text (- for
                                   stdin), refused when empty, over the length cap, or
                                   containing a tumwater:prompt marker; commits that one
                                   file on main; no wake; --json prints the edit
                                   acknowledgement { file, changed, committed, branch }
  tumwater brief --edit [--json]   Open the brief in $VISUAL/$EDITOR and save it as
                                   --file would; prints the same acknowledgement as
                                   --file; an unchanged buffer writes nothing
  tumwater principles [--json]     Show PRINCIPLES.md and its "principles: N of 4000 chars"
                                   usage line against the prompt cap; the file is printed
                                   whole (never truncated) and --json carries chars/maxChars
  tumwater role <id> [-f/--follow] [--json]
                                   Show one role's instructions and resolved
                                   settings — its built-in instructions, the roles.<id>.instructions override, the resolved
                                   provider/model (naming the budget fallback pair when one is
                                   configured), that model's declared context window, the
                                   min-run interval, enabled/paused state, and
                                   the next run's assembled prompt (the oldest inbox message appears in it
                                   and is NOT consumed — one is dequeued per run); --json prints the collector's payload
                                   as machine-readable data; -f/--follow repaints the same view every couple of
                                   seconds until Ctrl+C or the parent exits, and refuses --json and every write
                                   flag because the live form is read-only. The four hold writes
                                   (--quiet-hours, --cap, --min-run-interval, --instances) each take
                                   [--json], which prints one acknowledgement object in place of the prose
                                   confirmation — a set is { command:"role", action:"set", role, key,
                                   status (set or unchanged), value } and a clear is { command:"role",
                                   action:"clear", role, key, status (cleared or not_set; oldValue only
                                   when cleared) } — where
                                   key is the config key written (e.g. quietHoursPerRole.<base>) and role is the
                                   base role, so a script can hold or release a role without parsing the prose; the
                                   four model-override writes (--provider, --model, --thinking, --backend and their
                                   clears) take [--json] the same way, naming the roles.<base>.<field> key they write
                                   (e.g. roles.<base>.model); the notes, instructions and enable/disable writes
                                   each take [--json] too (their own key — notes, the instructions key,
                                   roles.<base>.enabled — and their own statuses)
  tumwater role <id> --clear-notes [--json]
                                   Clear that role's notes; [--json] prints one
                                   { command:"role", action:"clear", role, key:"notes",
                                   status:"cleared" } object in place of the prose line
  tumwater role <id> --clear-lessons [--json]
                                   Empty that role's lessons store (it leaves the note
                                   untouched); [--json] prints one
                                   { command:"role", action:"clear", role, key:"lessons",
                                   status:"cleared" } object in place of the prose line
  tumwater role <id> --retire-lesson L<n> [--json]
                                   Drop one lesson from that role's lessons store by its id
                                   (the id is never reused); [--json] prints one
                                   { command:"role", action:"retire", role, key:"lessons",
                                   status:"retired", value:"L<n>" } object in place of the
                                   prose line
  tumwater role <id> --notes-file <path> [--json]
                                   Replace that role's notes from a file ("-" reads stdin;
                                   4 KB cap); a run in progress at that moment may still
                                   overwrite it through its own tumwater-notes call;
                                   [--json] prints { command:"role", action:"set", role,
                                   key:"notes", status:"set", value } with the note text
  tumwater role <id> --clear-instructions [--json]
                                   Clear that role's instructions override; [--json] prints
                                   one { command:"role", action:"clear", role, key,
                                   status (cleared or not_set; oldValue only when
                                   cleared) } object
  tumwater role <id> --instructions-file <path> [--json]
                                   Replace that role's instructions override from a file
                                   ("-" reads stdin; 4 KB cap), written to roles.<id>.instructions;
                                   [--json] prints { command:"role", action:"set", role,
                                   key, status:"set", value } with the file's text
  tumwater role <id> --clear-quiet-hours [--json]
                                   Clear that role's own quiet-hours window
  tumwater role <id> --quiet-hours <window> [--json]
                                   Set that role's own daily local-time quiet-hours
                                   window (e.g. "23:00-07:00"; empty clears it),
                                   written to quietHoursPerRole.<id> for the base id
  tumwater role <id> --cap <usd> [--json]  Set that role's daily cap in USD (0
                                   disables it), written to
                                   maxDailyCostUsdPerRole.<id> for the base id
  tumwater role <id> --clear-cap [--json]  Clear that role's daily cap
  tumwater role <id> --min-run-interval <seconds> [--json]
                                   Set that role's own minimum-run interval (0 allows
                                   back-to-back runs), written to roles.<id>.minRunIntervalSeconds
                                   for the base id; clearing falls back to the team-wide interval
  tumwater role <id> --clear-min-run-interval [--json]
                                   Clear that role's own minimum-run interval
  tumwater role <id> --provider <id> [--json]
                                   Set that role's model provider (e.g. openai), written to
                                   roles.<id>.provider for the base id
  tumwater role <id> --clear-provider [--json]
                                   Clear that role's model provider
  tumwater role <id> --model <id> [--json]  Set that role's model (a model id or a tier name like
                                   strong), written to roles.<id>.model for the base id
  tumwater role <id> --clear-model [--json]
                                   Clear that role's model
  tumwater role <id> --thinking <level> [--json]
                                   Set that role's pi thinking level (off|minimal|low|
                                   medium|high|xhigh|max), written to roles.<id>.thinking
                                   for the base id
  tumwater role <id> --clear-thinking [--json]
                                   Clear that role's thinking level
  tumwater role <id> --backend <id> [--json]
                                   Set that role's backend (pi|claude|opencode|codex — the
                                   agent that runs the model); a model that cannot pair with
                                   the backend is refused (e.g. a claude backend with a
                                   provider/model id, or a pi backend with a bare model id),
                                   written to roles.<id>.backend for the base id
  tumwater role <id> --clear-backend [--json]
                                   Clear that role's backend (back to the team/tier
                                   default backend)
  tumwater role <id> --enable      Enable the role, written to roles.<id>.enabled
                                   (the base id for an instance) [--json]
  tumwater role <id> --disable     Disable it (refused for the director); clean up
                                   leftovers with tumwater retire --role <id> [--json]
                                   Both print one { command:"role", action:"set", role,
                                   key:"roles.<base>.enabled", status (set or
                                   unchanged), value } object in place of the prose line
  tumwater role <id> --instances <n> [--json]
                                   Set how many parallel runners this role may have
                                   (an integer from 1 to 8; only feature and bugfix split),
                                   written to roles.<id>.instances for the base id
  tumwater role <id> --clear-instances [--json]
                                   Clear that role's instance count (back to the default)
  tumwater prompt <text...> [--json]     Send a message to the director's inbox
  tumwater prompt --file <path> [--json] Send a message read from a file ("-" reads stdin)
  tumwater prompt --role <id> <text...> [--json]
                                   Send a message to that role's inbox for its next run (wakes it)
  tumwater prompt --at <duration> <text...> [--json]
                                   Send a message that stays hidden until the duration has
                                   passed (45s, 90m, 1h30m, 1d; capped at 90d — listed and
                                   cancellable while it waits, delivered to the run only
                                   once due)
  tumwater prompt --attach <path> <text...> [--json]
                                   Send a message with an image attached (repeat up to 4
                                   images: png, jpg, jpeg, gif, webp, bmp; each at most 5
                                   MiB — saved beside the inbox file for the role's next
                                   run)
                                   [--json] on any submit form prints one
                                   { command:"prompt", role, status:"queued" } acknowledgement
                                   object (adding notBefore, the delivery time, on the
                                   --at form) instead of the prose lines; a role the model
                                   cannot read images with still rides stderr
  tumwater prompt --list [-f/--follow] [--role <id>[,<id>...]] [--grep <text>] [--json]
                                   Show inbox messages, numbered, grouped by role;
                                   --role keeps only the listed roles' sections (a base id
                                   includes its instances);
                                   --grep <text> keeps only the messages containing the
                                   text, case-insensitively, under the same numbers
                                   (-f/--follow repaints the list every couple of seconds
                                   until Ctrl+C or the parent process exits, composing with
                                   --role and --grep; it refuses --json);
                                   (--json prints the {prompts} array as
                                   machine-readable data)
  tumwater prompt --show <n> [--role <id>] [--json]       Print the Nth inbox message in full, as --list numbers
                                   them — read-only, so a long steering message needs no
                                   editor; --role <id> disambiguates like --cancel;
                                   --json prints the message as data, with its role,
                                   position, queue file, queued time and not-before
                                   deferral
  tumwater prompt --cancel <n> [--expect-id <id>] [--role <id>] [--json]     Remove the Nth inbox message as --list shows them; when
                                   several roles show that N, name one with --role <id>;
                                   --expect-id <id> pins the cancel to the prompt id
                                   --list --json shows for it; a position now holding
                                   another prompt refuses with \`prompt <n> is now <id> —
                                   the list changed since you read it; nothing changed\`,
                                   writing nothing;
                                   --json prints one { position, role, status, preview }
                                   acknowledgement object instead of the prose reply (status
                                   \`cancelled\` or \`gone\` — a concurrent dequeue; preview is
                                   what the text reply shows, absent for \`gone\`; a list-wide
                                   ambiguity or miss still fails without JSON, as the prose
                                   line)
  tumwater prompt --top <n> [--expect-id <id>] [--role <id>] [--json]        Move the Nth inbox message as --list shows them to the
                                   head of its role's inbox, so it dequeues next; a pending
                                   --at deferral still holds until its time; --role <id>
                                   disambiguates like --cancel; --expect-id <id> pins the move
                                   to the prompt id --list --json shows for it; a position now
                                   holding another prompt refuses with \`prompt <n> is now <id> —
                                   the list changed since you read it; nothing changed\`,
                                   writing nothing; --json prints one { position,
                                   role, status, preview } acknowledgement object (status
                                   \`topped\` or \`gone\`; preview is what the text reply shows)
  tumwater prompt --bottom <n> [--expect-id <id>] [--role <id>] [--json]     Move the Nth inbox message as --list shows them to the
                                   back of its role's inbox, so it dequeues after every other
                                   queued message; a pending --at deferral still holds until its
                                   time; --role <id> disambiguates like --cancel; --expect-id
                                   <id> pins the move to the prompt id --list --json shows for
                                   it; a position now holding another prompt refuses with
                                   \`prompt <n> is now <id> — the list changed since you read
                                   it; nothing changed\`, writing nothing; --json prints one
                                   { position, role, status, preview } acknowledgement object
                                   (status \`bottomed\` or \`gone\`; preview is what the text reply
                                   shows)
  tumwater prompt --edit <n> <text...> [--expect-id <id>] [--attach <path>] [--at <duration>] [--role <id>] [--json]
                                   Replace the Nth inbox message's text in place (position,
                                   age in the inbox, and a pending --at deferral are kept, as
                                   shown by --list); --at <duration> replaces that deferral
                                   (capped at 90d) and --at now clears it so the prompt
                                   delivers at once; --attach (repeat up to 4) appends images
                                   after any the prompt already carries; when several roles
                                   show that N, name one with --role <id>; --expect-id <id>
                                   pins the edit to the prompt id --list --json shows for it;
                                   a position now holding another prompt refuses with
                                   \`prompt <n> is now <id> — the list changed since you read
                                   it; nothing changed\`, writing nothing; --json prints one
                                   { position, role, status, preview } acknowledgement object
                                   (status \`edited\` or \`gone\`; preview is what the text reply
                                   shows), with notBefore when --at was given
  tumwater prompt --edit <n> --file <path> [--expect-id <id>] [--attach <path>] [--at <duration>] [--role <id>] [--json]
                                   Replace the Nth inbox message's text with the file's
                                   contents ("-" reads stdin), kept line for line; position,
                                   age, and a pending --at deferral are kept, --at <duration>
                                   replaces that deferral (--at now clears it, capped at 90d),
                                   and --role <id> disambiguates like --edit; --expect-id <id>
                                   pins the edit to the prompt id --list --json shows for it;
                                   a position now holding another prompt refuses with
                                   \`prompt <n> is now <id> — the list changed since you read
                                   it; nothing changed\`, writing nothing; --json prints one
                                   { position, role, status, preview } acknowledgement object
                                   (status \`edited\` or \`gone\`)
  tumwater prompt --edit <n> [--expect-id <id>] [--attach <path>] [--at <duration>] [--role <id>] [--json]
                                   Open the Nth inbox message in $VISUAL/$EDITOR and save it
                                   as the text form would; an unchanged buffer writes
                                   nothing (unless --at is given: then the deferral is set or
                                   cleared by --at now); --role <id> disambiguates like --edit;
                                   --expect-id <id> pins the edit to the prompt id --list
                                   --json shows for it; the editor opens first and a position
                                   now holding another prompt refuses the write with
                                   \`prompt <n> is now <id> — the list changed since you read
                                   it; nothing changed\`, the buffer discarded, nothing
                                   written; --json
                                   prints one { position, role, status } acknowledgement
                                   object (status \`edited\` (with the saved preview),
                                   \`noChange\` — the unchanged-buffer no-op — or \`gone\`)
  tumwater reset-counters [--role <id>[,<id>...]] [--json]
                                   Zero lifetime runs/commits/tokens/cost (fresh
                                   observation window; today's budget spend is kept — the
                                   daily cap cannot be reset past); --json prints one
                                   { command, roles, status:"reset" } acknowledgement
                                   object (roles the resolved targets) instead of the
                                   prose line
  tumwater wake [--role <id>[,<id>...]] [--in <dur> [--json] | --cancel [<n>] [--expect-id <wakeId>] [--json] | --list [--json]]
                                   Wake sleeping roles — the named roles (or all) run
                                   within one poll; --in schedules the wake for later;
                                   --cancel drops pending scheduled wakes (the named roles' share),
                                   or --cancel <n> drops just the NTH whole wake as wake --list
                                   numbers it under that --role scope; --expect-id <wakeId> pins
                                   the cancel to the wake id --list --json shows for it — a
                                   position now holding another wake refuses with \`wake <n> is
                                   now in <duration> — <roles> — the list changed since you read
                                   it; nothing changed\`, writing nothing, and the flag on any
                                   other wake form refuses; --list shows every pending
                                   scheduled wake, earliest first (--json prints {position,
                                   wakeId, roles, atMs}); --json on the immediate, --in, or --cancel forms
                                   prints the one acknowledgement object instead of the prose
                                   line: {command:"wake", status:"requested" | "scheduled",
                                   roles, inMs (inMs only when the form is scheduled), atMs (atMs
                                   only when the form is scheduled), live, disabled} — or
                                   {command:"wake", status:"cancelled" | "no_scheduled_wake",
                                   count, roles (roles only when the call named roles)} for a bare
                                   --cancel, and {command:"wake", status:"cancelled", position,
                                   wakeRoles, atMs, pending, roles (roles only when the call
                                   named roles)} / {command:"wake", status:"not_found", position,
                                   pending, roles (roles only when the call named roles)} for
                                   --cancel <n>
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
  tumwater revert <sha>|<role> <n>|<role> --last [--dry-run] [--json]
                                   Undo one merged change on main, committing the inverse
                                   under the primary-worktree lock; refuses off the base
                                   branch, on an unknown or unmerged ref, and on a conflict;
                                   --dry-run names the commit and the paths its inverse touches
                                   and says whether it applies cleanly on main, writing nothing
                                   (exit 1 when the revert would conflict or refuse); the run
                                   forms revert the commit the run merged as, the sha
                                   'history <role> <n>' names;
                                   --json prints the preview { dryRun: true, run, sha, subject,
                                   paths, head, primary, applies, dirty } or the new head's ack
                                   { dryRun: false, run, subject, headSha, beforeSha, followUp }
                                   as data; run is the role/run pair the ref resolved from, or null
  tumwater land [<ref>] [--dry-run] [--json]
                                   Put your own commit(s) on main under the team's
                                   merge lock, so an interactive-agent edit (to PLANS.md, BUGS.md,
                                   or code) reaches main while a team runs; takes the merge lock a
                                   team merge takes, so it waits behind an in-flight merge instead
                                   of racing it. Default ref is the cwd's HEAD. Fast-forwards main
                                   when it is behind, or replays the commit(s) onto a moved main
                                   in a throwaway worktree, settling backlog insert conflicts and
                                   refusing (exit 1) on a code conflict, an already-merged ref, a
                                   merge commit, or a range into .tumwater/ — never moving main
                                   through one; runs no model or check. --dry-run names the
                                   commits, the paths they touch, and says whether it would apply,
                                   writing nothing; --json prints that preview { dryRun: true,
                                   commits, paths, replay, applies } or the merged head's ack
                                   { dryRun: false, steered, beforeSha, headSha, replayed,
                                   commits, refNote } as data; each commits row a sha/subject pair
  tumwater abort [--role <id>[,<id>...]] [--all] [--json]
                                   Stop each named role's run in progress (work discarded;
                                   the role keeps going); --all aborts every enabled role's
                                   in-flight run and any merge it owns in one request (one
                                   abort marker per role, applied by the next poll), for
                                   stopping all work now; bare abort still fails asking for
                                   --role or --all; --json prints one acknowledgement object
                                   ({command, scope, roles (roles only for scope "roles"),
                                   status:"requested"}, scope "roles" with the resolved role
                                   list, or "all")
  tumwater restart [--json]        Apply a pending self-redeploy now, waiving the restart
                                   cooldown (the dashboard's update-alert refresh button; a
                                   passing check on main, a successful compile, and in-flight
                                   runs finishing still apply); --json prints {command,
                                   status:"requested"}
  tumwater pause [--role <id>[,<id>...]] [--for <dur>] [--reason <text>] [--json]
                                   Stop roles (or just the named roles) starting new
                                   runs; --role takes a comma list, pausing each listed
                                   role; --reason states why the whole team is paused (no
                                   per-role reason); --for auto-resumes (capped at 90d);
                                   --json prints one acknowledgement object: the team form
                                   {command, scope:"team", status "paused"|"already_paused",
                                   untilMs, reason}, or the --role form {command,
                                   scope:"roles", roles, untilMs} carrying one {role, status}
                                   per named role
  tumwater resume [--role <id>[,<id>...]] [--json]
                                   Lift a team or per-role pause; --json prints one
                                   acknowledgement object: the team form {command, scope,
                                   status, stillPaused} lists the roles still individually
                                   paused, the --role form {command, scope, roles} carries
                                   one {role, status} per named role
  tumwater retire --role <id> [--force] [--dry-run] [--json]
                                   Remove a disabled role's workspace, branch, and per-role
                                   state (merge ref, pause marker); --force overrides the
                                   safety rails; --json prints what was removed, and on a
                                   dry run {role, dryRun: true, wouldRemove, skipped,
                                   objections}, otherwise {role, removed, skipped};
                                   --dry-run lists what would be removed and any objections,
                                   changing nothing; an id no longer configured (feature-4
                                   after lowering instances, a removed custom role) is
                                   accepted while its branch or merge ref remains
  tumwater stop [--in <duration> | --cancel] [--json]
                                   Stop a running team (finishes current work, like Ctrl+C);
                                   --in schedules the stop, --cancel drops it; --json prints
                                   one acknowledgement object ({command, status
                                   "requested"|"not_running"|"scheduled"|"cancelled"|
                                   "no_scheduled_stop", inMs (inMs only for a scheduled stop)})
  tumwater guide                 Print the working rules for an interactive agent that steers
                                   this project's backlog: what to investigate, how to write a
                                   plan or bug entry, and how to get an edit onto main. Inside a
                                   ready repo it ends with that project's base branch, declared
                                   check, and whether a team is running. Takes no arguments and
                                   needs no ready repo, like help
  tumwater completion <bash|zsh|fish>   Print a shell completion script (eval "$(tumwater completion zsh)" in your rc; fish: tumwater completion fish | source)
  tumwater completion --roles      Print the role ids --role completes (this repo's; the catalog when tumwater.json is unreadable)
  tumwater completion --config-keys  Print the keys config get/set/unset complete (this repo's role keys; the catalog's when tumwater.json is unreadable)
  tumwater completion --config-value <key>  Print what config set <key> <value> completes for a discrete-valued key (boolean/backend/model/thinking); nothing for a free-form value
  tumwater completion --models     Print the model selectors history --model completes (those the recent runs started on; nothing when the log is unreadable)
  tumwater acp                    Speak the Agent Client Protocol (ACP) on stdin/stdout so Paseo
                                   can open this repo's team as an agent. Takes no flags and
                                   needs no ready repo — it opens any checkout, initialized or
                                   not, and answers /help inside the session
  tumwater paseo status --contract <n> [--cwd <dir>]…
                                   Answer the Paseo plugin's status question as one JSON value:
                                   with no --cwd the handshake ({contract, tumwaterVersion,
                                   checkouts: []}), with --cwd (repeatable, one row per
                                   directory in order) each checkout's team state, badges,
                                   usage and dashboard address. A missing or unsupported
                                   --contract prints a contract error and exits 2; needs no
                                   ready repo — a directory with no git answers state
                                   "none", a checkout with no tumwater.json answers
                                   "uninitialized"
  tumwater paseo control --contract <n> --cwd <dir>
                         --action pause|resume|wake|stop|answer [--question <n>
                         --decision <text> --expect-title <title>]
                                   Run one team control over the checkout at --cwd and answer
                                   one JSON value: {contract, ok, message} — the pause,
                                   resume, all-roles wake, stop and question answer the CLI
                                   and the dashboard run, with the same sentences they print;
                                   answer's --expect-title <title> answers only while
                                   position <n> still holds that title, a moved list
                                   answering ok: false with the shared moved sentence.
                                   A contract or flag problem prints the usage/contract error
                                   document and exits 2; an action the checkout refuses (stop
                                   with no team, answer on a missing question) answers ok: false
                                   with its sentence
  tumwater paseo context --contract <n> --cwd <dir> --provider <id>
                         The Paseo plugin's system-prompt answer: {contract, systemPrompt} for an
                         agent of <id> opened on an initialized team checkout — the sentences
                         naming the team's merge branch, the team's own branches and state
                         directory, \`tumwater land\` and the plugin's tools — or systemPrompt:
                         null for provider tumwater, a directory with no git, or a checkout
                         with no tumwater.json
  tumwater paseo tool <name> --contract <n> --cwd <dir> [--input <json>]
                         Run one of the plugin's agent tools — tumwater_status,
                         tumwater_questions (read-only), tumwater_file_bug (--input {"symptom",
                         "details?"}), tumwater_file_plan (--input {"title", "body?"}) — over
                         the checkout at --cwd and answer {contract, text, isError}: the tool's
                         text for the agent, or the sentence naming the problem with isError
                         true (bad input JSON, a directory with no git, a refused entry)
  tumwater paseo worktree-created --contract <n> --source <dir> --worktree <dir>
                         The Paseo plugin's worktree hook: copy an ignored tumwater.json from
                         the source checkout into a new worktree — {contract, copied:
                         ["tumwater.json"]}, or {contract, copied: [], reason} (no-config, exists,
                         tracked) when left alone. Never overwrites
  tumwater paseo search --contract <n> --query <text> [--cwd <dir>]…
                         Answer the plugin's search question as one JSON value: {contract,
                         items} — at most 10 hits (id, identifier, title, subtitle, url, text,
                         resourceType) across the given checkouts, each text cut at 64 KiB with
                         a truncation note. Runs match by "<role> <run>" or words in their
                         summary; PLANS.md's Planned, BUGS.md's Open and QUESTIONS.md's Open
                         match by entry number or words. A --cwd with no tumwater.json (or no
                         git) contributes no items and is not an error; a missing or unsupported
                         --contract prints a contract error and exits 2
  tumwater paseo watch --contract <n> --cwd <dir> [--since <iso>]
                         Follow one checkout's events log and print one JSON line per
                         notify-worthy event: {kind: "notify", type, title, body, key}, paged
                         through the notify hook's own per-type gap, plus {kind: "cursor", ts}
                         at most once a minute. With --since it replays the events newer than
                         the stamp (24 h back, at most 20 lines, then one {kind: "summary"}).
                         Ends with exit 0 when stdin closes, on SIGTERM, or when the checkout's
                         tumwater.json goes away
  tumwater paseo test-notify --contract <n> --cwd <dir>
                         Append one paseo_notify_test event to the checkout's events log — a
                         running \`paseo watch\` on it must print a notify line for the test —
                         and answer {contract, ok: true, ts}
  tumwater paseo set-model --contract <n> --cwd <dir> --backend <id> --model <id> [--thinking <level>]
                         Set the team's default model (model.default) to the pick and answer
                         {contract, ok, message}; a refusal writes nothing and says why
  tumwater help [<command>]        Show all commands, or one command's usage
  tumwater help --grep <text>     Print the usage stanzas containing the text,
                                   case-insensitively
  tumwater version                 Print the version

tumwater runs inside a git repo. Each role owns a persistent workspace and branch
under .tumwater/, does one task per run with pi, commits, and merges to main. Roles
sleep while there is nothing to do and wake when main moves. Everything is local: no remotes.
`;
