import { knownRoleIds, loadConfig } from "../config/config.js";
import { fail, CliExit, say, sayJson, sayJsonOrRender } from "../terminal.js";
import { failOverDurationCap, flagValue, optionalFlagValue, parseDurationFlag, parsePositionFlag, parseRoleFlag, rejectFlagLookingValue } from "./cli-args.js";
import { errorMessage, splitCommaList } from "../text/text.js";
import { PAUSE_FOR_OVERFLOW_HINT, REASON_VALUE_ERROR } from "./cli-flag-specs.js";
import { ROLE_VALUE_ERROR } from "./cli-args.js";
import { distinctOrdered } from "../collections.js";
import { agree, listChangedSentence, plural, teamResumePhrase, pauseReasonSuffix } from "../text/phrases.js";
import { INSTANCE_ROLES, runnerIds } from "../roles/runner-ids.js";
import { allRoleIds } from "../roles/roles.js";
import {
  cancelScheduledStop,
  normalizePauseReason,
  pauseTeam,
  pauseRole,
  pausedRoles,
  resumeTeam,
  resumeRole,
} from "../team/team-state.js";
import { inspectReclaimCandidates } from "../team/team-reclaim.js";
import {
  markerApplyNote,
  NO_HARNESS_ERROR,
  PAUSE_FOR_MAX_MS,
  cancelScheduledStopMessage,
  cancelWakeAtOutcome,
  cancelWakesOutcome,
  listWakes,
  renderWakeList,
  wakeRowFragment,
  requestAbort,
  requestAbortAll,
  requestResetCounters,
  requestRestart,
  requestScheduledStop,
  requestWakeOutcome,
  stopTeamNow,
  rolePauseMessage,
  roleResumeMessage,
  runManualReclaimOutcome,
  timedPauseBits,
} from "../operator/operator-intent.js";

/** The CLI layer of the operator commands: the `reset-counters`, `wake`, `reclaim`, `abort`,
 * `pause`, `resume`, and `stop` commands, split out of cli.ts so the command bodies
 * live beside their shared `--role` resolution. The `retire` command acts immediately, not
 * via a request marker, so it lives beside them in src/cli/cli-retire-command.ts. The
 * marker-writing cores and shared confirmations they print live in
 * src/operator/operator-intent.ts (shared with the
 * dashboard); the team-side consumer half is src/operator/operator-requests.ts;
 * the `prompt` command, which drives the durable per-role queues rather than the marker
 * protocol, lives beside them in src/inbox/prompt-commands.ts, and the `config` command,
 * which reads and writes tumwater.json directly rather than touching team state, in
 * src/cli/cli-config-commands.ts. Every command here is deliberately usable without a live
 * harness except `abort` and `stop`, which have nothing to reach when no team is up. */

/** The `--role <id>` value when given, resolved WITHOUT tumwater.json when it names a
 * built-in catalog role: the team itself tolerates a broken config (the live reload keeps
 * the last-known-good one), so an operator marker aimed at a built-in role must not depend
 * on the file parsing — the same resilience `logs --transcript` already has. A custom-role id or
 * an unknown id falls through to the config-backed check, which fails with the honest error
 * (the config problem, or "unknown role" naming every valid id). Returns null when no
 * --role is given. */
function namedRole(root: string, args: string[]): string | null {
  const role = flagValue(args, "--role");
  if (role === null) return null;
  if (role && allRoleIds().includes(role)) return role;
  try {
    return parseRoleFlag(args, knownRoleIds(loadConfig(root)));
  } catch (err) {
    // parseRoleFlag's own refusal and fail() both throw CliExit inside a runCli pass; rethrow
    // it rather than re-wrapping it as a generic error (the message is already on the sink).
    if (err instanceof CliExit) throw err;
    fail(errorMessage(err)); // same message main().catch would print, but via the standard fail()
  }
}

/** The trimmed, non-empty pieces of a comma-separated `--role` value; null when `--role` is
 * absent, and a failure with ROLE_VALUE_ERROR when no piece remains (bare `--role`, `,`). */
function rolePieces(args: string[]): string[] | null {
  const value = flagValue(args, "--role");
  if (value === null) return null;
  const pieces = splitCommaList(value ?? "");
  if (pieces.length === 0) fail(ROLE_VALUE_ERROR);
  return pieces;
}

/** namedRole over a comma list (`--role clean,dedupe`): every piece resolves through namedRole
 * before the caller writes anything, so a bad id writes no marker. Deduplicated in first-seen
 * order; null when `--role` is absent. */
function namedRoleList(root: string, args: string[]): string[] | null {
  const pieces = rolePieces(args);
  if (pieces === null) return null;
  return distinctOrdered(pieces.map((piece) => namedRole(root, ["--role", piece])!));
}

/** namedRole for the commands that write or lift the per-role pause marker, over a comma list
 * (`--role clean,dedupe`, like `history --role`): `feature-1` (`bugfix-1`) is the pause key of
 * instance 1 of a multi-instance role (src/roles/runner-ids.ts's instancePauseKey), kept
 * verbatim; every other piece resolves through namedRole. Every piece resolves before the
 * caller writes anything, so a bad id writes no marker. Deduplicated in first-seen order;
 * null when `--role` is absent. */
function pauseTargetRoles(root: string, args: string[]): string[] | null {
  const pieces = rolePieces(args);
  if (pieces === null) return null;
  const roles = pieces.map((piece) =>
    [...INSTANCE_ROLES].some((base) => piece === `${base}-1`) ? piece : namedRole(root, ["--role", piece])!,
  );
  return distinctOrdered(roles);
}

/** The role(s) wake targets: the `--role <id>[,<id>...]` value when given, otherwise every
 * role in the config. reset-counters' bare form also reaches the instance runners
 * (resetTargetRoles). */
function targetRoles(root: string, args: string[]): string[] {
  return namedRoleList(root, args) ?? Object.keys(loadConfig(root).roles);
}

/** The bare `reset-counters` target list: every configured role id plus every runner id the team
 * would run (`feature-2`, …), so the instance rows the dashboards show are zeroed too. The base
 * ids stay in so a disabled role's counters still reset; `--role` resolves as namedRoleList does.
 * `targetRoles` (wake's default) is left as it is. */
function resetTargetRoles(root: string, args: string[]): string[] {
  return namedRoleList(root, args) ?? allConfiguredRunners(loadConfig(root));
}

/** Every configured role id, then every runner id: the one bare-form list both reset-counters and
 * its acknowledgement name, so the two cannot drift. */
function allConfiguredRunners(config: ReturnType<typeof loadConfig>): string[] {
  return distinctOrdered([...Object.keys(config.roles), ...runnerIds(config)]);
}

/** `tumwater reset-counters [--role <id>[,<id>...]] [--json]`: zero the per-role counters
 * shown in the dashboards so a fresh observation window can begin. Scheduling fields and pi
 * session continuity are untouched: roles keep sleeping/waking exactly as before. `--json`
 * prints one acknowledgement object (`{ command: "reset-counters", roles, status: "reset" }`
 * — `roles` the resolved target list, every role when no `--role` is given) instead of the
 * prose confirmation; resolution happens before the marker write, so an unknown `--role` fails
 * with the existing wording and prints no JSON, the same no-partial-ack rule as
 * `cmdAbort`/`cmdPause`. */
export async function cmdResetCounters(root: string, args: string[]): Promise<void> {
  // Resolve once, before any marker or state write: an unknown --role fails here (via
  // namedRoleList) so a bad id writes nothing. requestResetCounters runs in BOTH modes (the
  // zeroing and the marker write); only the output branches.
  const roles = resetTargetRoles(root, args);
  const message = requestResetCounters(root, roles);
  if (args.includes("--json")) sayJson({ command: "reset-counters", roles, status: "reset" });
  else say(message);
}

/** `tumwater wake [--role <id>[,<id>...]] [--in <duration> | --cancel [<n>] | --list] [--json]`:
 * tell the team "whatever the roles were failing on is fixed — try again", so the named roles
 * run within one poll instead of
 * sleeping until their backoff expires. With `--in`, the wake is scheduled: the marker is
 * written now but consumed no earlier than now + duration, the same shape `pause --for`'s
 * auto-resume takes — the wake applies at the deadline, not at submit. With `--cancel`, the
 * pending scheduled wakes (or the named roles' share) are dropped instead; no wake is
 * written. With `--list`, every pending scheduled wake (or the named roles')
 * is printed, earliest first — `--json` as an array of {position, wakeId, roles, atMs};
 * read-only. `--cancel <n>` also takes `--expect-id <wakeId>`, pinning the cancel to the wake
 * id the list showed at that position: a position now holding another wake refuses with the
 * shared list-changed sentence and writes nothing, and the flag on any other wake form
 * refuses with a usage sentence.
 * `--json` takes every form: each of the three mutating forms prints one acknowledgement
 * object (the outcome core's payload) instead of its prose line; every refusal keeps its
 * existing stderr wording and exit 1 and prints no JSON, and every text form prints exactly
 * what it prints today. */
export async function cmdWake(root: string, args: string[]): Promise<void> {
  // `--in <duration>` (the scheduled wake): the command's own gate (runMarkerCommand's
  // rejectUnknownArgs, not cli.ts — the marker dispatch moved out from under main()'s switch)
  // has already restricted the flag to this command and validated its value — shape and the
  // 90-day cap both, via WAKE_IN_FLAG's validate — so its value is read once here and re-parsed
  // beside its writer. The cap is pause --for's: a longer horizon is a queued prompt or a
  // standing schedule's job, not a one-shot wake. Each mode then runs itself and reports
  // through the shared `--json`-or-prose tail; the mode-selection order is unchanged.
  const inRaw = flagValue(args, "--in");
  if (args.includes("--list")) return wakeList(root, args);
  if (args.includes("--cancel")) return wakeCancel(root, args, inRaw);
  return wakeRequest(root, args, inRaw);
}

/** `wake --list`: the `--in`/`--cancel` rival gate (re-reading `--in` itself, since the gate is
 * this mode's own — the command's flag gate has already validated its shape and 90-day cap), the
 * one clock read, the optional `--role` scope, and the `--json`-array / prose-list report. The
 * `--json` and prose branches render from the same already-computed `wakes` from one `say` (the
 * shared `sayJsonOrRender` callback does not change what prints), so this form keeps its tail. */
function wakeList(root: string, args: string[]): void {
  const inRaw = flagValue(args, "--in");
  if (inRaw !== null || args.includes("--cancel")) fail("wake --list cannot be combined with --in or --cancel");
  rejectWakeExpectIdMisplaced(args);
  const now = Date.now();
  const roles = namedRoleList(root, args) ?? undefined;
  const wakes = listWakes(root, roles, now);
  say(args.includes("--json") ? JSON.stringify(wakes) : renderWakeList(wakes, now, roles));
}

/** The `--expect-id` usage refusal for wake's forms the guard does not ride: the flag pins
 * `wake --cancel <n>`'s position, so a bare `--cancel`, `--in`, `--list` or the immediate
 * request fails with the usage sentence and changes nothing — the same shape the prompt
 * guard's non-position modes and the questions answer refusals carry. */
function rejectWakeExpectIdMisplaced(args: string[]): void {
  if (args.includes("--expect-id")) fail("--expect-id only applies to wake --cancel <n>");
}

/** `wake --cancel`: the `--in` rival gate, then the one-by-position vs drop-all fork. `wake
 * --cancel <n>` drops ONE pending wake by the number `wake --list` prints under the same --role
 * scope, and takes the `--expect-id <wakeId>` guard the prompt family's position verbs carry:
 * a position now holding another wake refuses with the shared list-changed sentence, writing
 * nothing. A bare `wake --cancel` keeps dropping every pending wake (or the named roles'
 * share), and the guard flag on any form but the positional one refuses with the usage sentence.
 * `optionalFlagValue` is the gate's own read (cli-flag-specs') so the two cannot disagree about
 * whether a value token was claimed; each path reports via the shared `--json`/prose tail. */
function wakeCancel(root: string, args: string[], inRaw: string | null | undefined): void {
  if (inRaw !== null) fail("wake --cancel and --in cannot be combined");
  const positionRaw = optionalFlagValue(args, "--cancel");
  if (positionRaw !== null) {
    const position = parsePositionFlag("--cancel", positionRaw, "wake --cancel 2");
    const now = Date.now();
    const o = cancelWakeAtOutcome(root, position, namedRoleList(root, args) ?? undefined, now, flagValue(args, "--expect-id") ?? undefined);
    // The guard's refusal: exit 1 with the shared sentence, prose and --json alike (a refusal
    // is a refusal), the writer having removed and rewritten no marker file.
    if (o.moved) fail(listChangedSentence("wake", position, wakeRowFragment(o.moved, now)));
    sayJsonOrRender(args, o.payload, () => o.message);
    return;
  }
  rejectWakeExpectIdMisplaced(args);
  const o = cancelWakesOutcome(root, namedRoleList(root, args) ?? undefined);
  sayJsonOrRender(args, o.payload, () => o.message);
}

/** `wake [--in <duration>]`: the duration parse and the 90-day cap, then the request. A bare
 * `wake` with no `--in` requests an immediate wake (the marker is consumed within one poll). */
function wakeRequest(root: string, args: string[], inRaw: string | null | undefined): void {
  rejectWakeExpectIdMisplaced(args);
  const inMs = inRaw !== null ? parseDurationFlag("wake --in", inRaw) : undefined;
  if (inMs !== undefined) failOverDurationCap("wake --in", inMs, PAUSE_FOR_MAX_MS);
  // requestWakeOutcome takes the duration, not a deadline: it reads the clock once for both the
  // marker's deadline and its "wakes in" phrase, so no clock advance between two reads can reword
  // "45m" as "2699999ms".
  const o = requestWakeOutcome(root, targetRoles(root, args), inMs);
  sayJsonOrRender(args, o.payload, () => o.message);
}

/** `tumwater reclaim [--dry-run] [--json]`: run one manual reclaim pass over every harness
 * worktree (plans/disk-floor.md, part 3/4). `--dry-run` lists each candidate with its idle
 * age and how many ignored paths `git clean -ndX` would remove, and changes nothing — it
 * neither cleans a worktree nor writes the worktree-use registry; `--json` prints those rows
 * as data. The real pass, with `--json`, prints one acknowledgement object instead of the prose
 * line: `{command:"reclaim", status:"requested"}` with a live team (the running team does the
 * cleaning), or `{command:"reclaim", status:"reclaimed", worktrees, freedGB, freeGB,
 * durationMs}`, or `{command:"reclaim", status:"nothing_to_reclaim"}`. With a live team the
 * pass is requested through the marker the orchestrator consumes, so in-use worktrees are
 * respected; with none running it runs in-process, since nothing is in use. */
export async function cmdReclaim(root: string, args: string[]): Promise<void> {
  const dryRun = args.includes("--dry-run");
  const json = args.includes("--json");
  const idleHours = loadConfig(root).worktreeIdleReclaimHours;
  if (dryRun) {
    const candidates = await inspectReclaimCandidates(root, idleHours);
    if (json) {
      sayJson({ dryRun: true, idleReclaimHours: idleHours, candidates });
      return;
    }
    if (candidates.length === 0) {
      say("nothing to reclaim — no reclaimable worktrees");
      return;
    }
    for (const c of candidates) {
      const notes = [
        `idle ${c.idleHours.toFixed(1)}h`,
        plural(c.paths, "ignored path"),
        ...(c.resumePending ? ["resume pending"] : []),
        ...(c.reclaimable ? [] : ["not idle-reclaimable"]),
      ];
      say(`${c.name}: ${notes.join(", ")}`);
    }
    return;
  }
  const outcome = await runManualReclaimOutcome(root);
  if (json) sayJson(outcome.payload);
  else say(outcome.message);
}

/** `tumwater abort [--role <id>[,<id>...]] [--all] [--json]`: kill the named roles' in-flight
 * runs right now (a comma list writes one marker per role), or with `--all` every enabled
 * role's in flight run in one request (one marker per enabled runner). The CLI cannot
 * reach into the orchestrator process, so the request rides on disk like reset-counters':
 * a per-role marker file a running team consumes within one poll cycle (the runner's
 * abortRun kills the pi child and resets the worktree to main). Requires a live harness —
 * with no team there is nothing to consume the marker. The roles stay enabled: they back
 * off normally and later runs proceed as usual. `--json` prints one acknowledgement naming
 * the resolved target(s) and status instead of the per-request prose lines; every refusal
 * (no live harness, a bad flag value) still fails with its existing wording and prints no
 * JSON, so no partial acknowledgement is ever emitted. */
export async function cmdAbort(root: string, args: string[]): Promise<void> {
  const json = args.includes("--json");
  if (args.includes("--all")) {
    if (flagValue(args, "--role") !== null) {
      fail("abort takes either --role <id>[,<id>...] or --all, not both");
    }
    const result = requestAbortAll(root);
    if (!result.ok) fail(result.error);
    if (json) sayJson({ command: "abort", scope: "all", status: "requested" });
    else say(result.message);
    return;
  }
  // As in cmdLogs: the config exists only to validate the id against built-ins plus
  // user-defined roles; a missing --role fails before it is ever needed.
  const roles = namedRoleList(root, args) ?? fail("abort requires --role <id>[,<id>...] or --all (e.g. `--role feature`)");
  for (const role of roles) {
    const result = requestAbort(root, role);
    if (!result.ok) fail(result.error);
    // Text mode keeps one prose line per role request; --json defers to one object for the
    // whole invocation, printed only after every request has succeeded (a fail() above
    // exits first, so no partial JSON is ever emitted).
    if (!json) say(result.message);
  }
  if (json) sayJson({ command: "abort", scope: "roles", roles, status: "requested" });
}

/** `tumwater restart [--json]`: apply a pending self-redeploy now, waiving the restart
 * cooldown — the terminal twin of the dashboard update alert's refresh button (POST
 * /api/restart, handleRestart in src/gui/gui-operator-commands.ts). Both call the same
 * marker-writing core requestRestart, so the confirmation (or refusal) is byte-for-byte the
 * GUI's. Takes only `--json`, which prints one acknowledgement object; a refusal (a current
 * build) still fails with the existing wording and prints no JSON. */
export async function cmdRestart(root: string, args: string[]): Promise<void> {
  const result = requestRestart(root);
  if (!result.ok) fail(result.error);
  if (args.includes("--json")) sayJson({ command: "restart", status: "requested" });
  else say(result.message);
}

/** Parse and validate the `--for`/`--reason` flags, failing fast on a bad value before any
 * marker is written: "how is `--reason` validated?" is answered here. */
function pauseFlags(args: string[]): { forMs: number | undefined; reason: string | undefined } {
  // `--for <duration>` (the timed pause): the ms-epoch deadline pauseTeam/pauseRole write
  // into the marker and every consumer honors — the command's own gate (runMarkerCommand's
  // rejectUnknownArgs) has already restricted the flag to this command and validated its
  // value — shape and the 90-day cap both, via durationFlagSpec("pause --for")'s validate —
  // so its value is re-parsed here, beside the writers it feeds.
  const forRaw = flagValue(args, "--for");
  const forMs = forRaw !== null ? parseDurationFlag("pause --for", forRaw) : undefined;
  // `--reason <text>` (the operator pause's why): the gate in cli.ts has already restricted
  // the flag to this command, and its trailing-no-value slip to the spec's wording, so here
  // a valueless or empty reason fails with that same line beside the writer it feeds. The
  // reason folds to one line (normalizePauseReason, the same home pauseTeam writes through)
  // so the confirmation line, the marker, and every single-line surface carry the same text
  // — a raw newline in the flag's value would otherwise break the header's one-line badge.
  const reasonRaw = flagValue(args, "--reason");
  // A flag-shaped token in the reason slot is a rival flag, not a reason — refuse it up
  // front with the shared rejectFlagLookingValue wording, rather than silently writing the
  // literal text (e.g. `pause --reason --json` paused with the reason "--json").
  rejectFlagLookingValue("pause --reason", reasonRaw);
  if (reasonRaw !== null && (reasonRaw === undefined || reasonRaw.trim() === ""))
    fail(REASON_VALUE_ERROR);
  const reason = normalizePauseReason(reasonRaw ?? undefined);
  // Fail fast beside the parse, before any marker is written: an over-cap deadline is a
  // standing pause in disguise, and the message names the command that is one (the same
  // capped-flag idiom the --since windows in cli.ts use).
  if (forMs !== undefined)
    failOverDurationCap("pause --for", forMs, PAUSE_FOR_MAX_MS, PAUSE_FOR_OVERFLOW_HINT);
  return { forMs, reason };
}

/** The timed-pause deadline shape from `--for` and the single `now` instant the deadline and
 * the confirmation both read, injected by tests so the wording they pin cannot drift with
 * the wall clock — the same single-clock discipline timedPauseBits's own `now` parameter
 * follows: "what deadline does `--for` resolve to?" is answered here. */
function pauseTiming(forMs: number | undefined, now: number): { timed: { ms: number; untilMs: number } | undefined; untilMs: number | undefined } {
  // `now` is the one instant the deadline and the confirmation both read, injected by tests
  // so the wording they pin cannot drift with the wall clock — the same single-clock
  // discipline timedPauseBits's own `now` parameter follows.
  const timed = forMs === undefined ? undefined : { ms: forMs, untilMs: now + forMs };
  return { timed, untilMs: timed?.untilMs };
}

/** The per-role pause branch: rejects a reason aimed at a role pause (a per-role reason would
 * need a per-role map for no observed need), then pauses each named role through
 * `rolePauseMessage`/`pauseRole`. */
function pauseRoleGroup(root: string, roles: string[], forMs: number | undefined, now: number, reason: string | undefined, json: boolean): void {
  const { timed, untilMs } = pauseTiming(forMs, now);
  // The plan keeps per-role pauses anonymous (a per-role reason would need a per-role map
  // for no observed need), so a reason aimed at a role pause fails fast here — accepting
  // the flag and silently dropping the note would tell the operator the reason stands
  // when no marker carries it. Before any marker is written, beside the other fail-fasts.
  if (reason !== undefined)
    fail(
      "pause --reason states why the whole team is paused — a per-role pause carries no reason (drop --role, or run bare `tumwater pause --reason <text>`)",
    );
  // Per-role branch: pauseRole in src/team/team-state.ts is the single writer of the role
  // marker (the dashboard's /api/pause-role toggle calls it too), so
  // the CLI and GUI cannot drift on format or idempotence; a false return means the
  // role was already in the set, which rolePauseMessage words — unless a `--for` stands,
  // which overwrites the deadline and reports the fresh confirmation.
  const statuses: string[] = [];
  for (const role of roles) {
    const changed = pauseRole(root, role, untilMs);
    statuses.push(changed ? "paused" : "already_paused");
    if (!json) say(rolePauseMessage(root, role, changed, timed, now));
  }
  if (json)
    sayJson({
      command: "pause",
      scope: "roles",
      roles: roles.map((role, i) => ({ role, status: statuses[i] })),
      untilMs: untilMs ?? null,
    });
}

/** The team pause branch: writes the pause marker through pauseTeam (the single writer, the
 * GUI's /api/pause toggle calls it too), reports "already paused" on a false return, and
 * prints the confirmation template. The reason rides the fresh pause write (or a `--for`
 * overwrite): the same last-write-wins rule as the deadline, so an "already paused" no-op
 * keeps the standing note as-is. */
function pauseTeamGroup(root: string, forMs: number | undefined, now: number, reason: string | undefined, json: boolean): void {
  const { timed, untilMs } = pauseTiming(forMs, now);
  // pauseTeam in src/team/team-state.ts is the single writer of the pause marker — the GUI's
  // /api/pause toggle calls it too, so the CLI and the dashboard cannot drift on format
  // or idempotence; a false return means the marker was already there (a `--for` never
  // no-ops: it overwrites the standing deadline instead).
  // The reason rides the fresh pause write (or a `--for` overwrite): the same last-write-wins
  // rule as the deadline, so an "already paused" no-op keeps the standing note as-is.
  if (!pauseTeam(root, untilMs, reason)) {
    if (json) sayJson({ command: "pause", scope: "team", status: "already_paused", untilMs: untilMs ?? null, reason: reason ?? null });
    else say("already paused");
    return;
  }
  if (json)
    sayJson({ command: "pause", scope: "team", status: "paused", untilMs: untilMs ?? null, reason: reason ?? null });
  else {
    const { when, tail } = markerApplyNote(root);
    const { forPhrase, note } = timedPauseBits(timed, now);
    const why = pauseReasonSuffix(reason);
    say(
      `team paused${forPhrase}${why} — roles start no new runs${when} (current runs finish; the director keeps running your messages)${note}${tail}`,
    );
  }
}

/** `tumwater pause [--role <id>[,<id>...]] [--for <duration>]`: with roles (a comma list pauses
 * each), stop THAT role from
 * starting new runs — in-flight ones finish, every other role (the director included)
 * keeps running; without one, stop every role from starting NEW runs while in-flight
 * ones finish and the director keeps running (its prompts outrank operator gates, like
 * under the budget cap). The markers
 * are persistent state, not one-shot requests: presence means paused until `resume` removes
 * it — so pausing before startup starts an already-paused team. Unlike abort, no live
 * harness is required; when none runs, say where the pause takes effect instead of failing.
 * Idempotent: a second pause reports the existing marker as-is. */
export async function cmdPause(root: string, args: string[] = [], now: number = Date.now()): Promise<void> {
  const { forMs, reason } = pauseFlags(args);
  const json = args.includes("--json");
  const roles = pauseTargetRoles(root, args);
  if (roles) pauseRoleGroup(root, roles, forMs, now, reason, json);
  else pauseTeamGroup(root, forMs, now, reason, json);
}

/** `tumwater stop`: SIGTERM the running orchestrator, which drains its in-flight runs and
 * exits — exactly the shutdown the supervised child's own SIGINT/SIGTERM handler performs, so
 * Ctrl+C and `stop` from another terminal are the same code path (the supervisor needs no
 * signal of its own: a clean child exit already ends its loop). Unlike the marker commands
 * above this reaches a real process, so a live harness is required. The pid-recycling risk
 * that `orchestratorAlive` already accepts everywhere (status, abort, pause) applies here
 * too: the info file is refreshed by the live orchestrator, so the window is small, and the
 * signal is the same one a human `kill <pid>` would send. `--json` prints one
 * acknowledgement naming the branch taken (scheduled, cancelled, requested, or not_running)
 * instead of the prose line; every refusal still exits 1 with its existing wording and
 * prints no JSON. */
export async function cmdStop(root: string, args: string[] = []): Promise<void> {
  const json = args.includes("--json");
  const inRaw = flagValue(args, "--in");
  if (args.includes("--cancel")) {
    if (inRaw !== null) fail("stop --cancel and --in cannot be combined");
    // The prose and the JSON read the same removed-marker fact: the text path renders
    // cancelScheduledStopMessage (which performs the removal), so the JSON branch removes
    // first and renders the removed fact through the same cancelScheduledStop.
    if (json) {
      const removed = cancelScheduledStop(root);
      sayJson({ command: "stop", status: removed ? "cancelled" : "no_scheduled_stop" });
      return;
    }
    say(cancelScheduledStopMessage(root));
    return;
  }
  if (inRaw !== null) {
    // The gate (STOP_IN_FLAG's validate) checked shape and cap; re-parse beside the writer.
    const ms = parseDurationFlag("stop --in", inRaw);
    failOverDurationCap("stop --in", ms, PAUSE_FOR_MAX_MS);
    const result = requestScheduledStop(root, ms);
    if (!result.ok) fail(result.error);
    if (json) sayJson({ command: "stop", status: "scheduled", inMs: ms });
    else say(result.message);
    return;
  }
  // The non-exiting core the ACP `/stop` command shares (part 6): the same liveness gate and
  // wording `requestAbort` uses — an unreadable info file (torn write) and a dead recorded pid
  // both read as nothing running to stop. A pid that dies between the liveness check and the
  // signal (ESRCH) means the team is already stopped — say so and exit clean rather than
  // surfacing Node's raw kill error; anything else (EPERM on a recycled pid, …) comes back as
  // signalOrchestrator's message, thrown through stopTeamNow.
  const stopped = stopTeamNow(root);
  if (stopped === "not running") {
    fail(NO_HARNESS_ERROR);
  }
  if (stopped === "signalled") {
    if (json) sayJson({ command: "stop", status: "requested" });
    else say("stop requested — the team finishes current work, then stops (the same path as Ctrl+C)");
  } else {
    if (json) sayJson({ command: "stop", status: "not_running" });
    else say("the orchestrator exited before the stop signal arrived — nothing is running");
  }
}

/** `tumwater resume [--role <id>[,<id>...]]`: with roles (a comma list lifts
 * each), lift that role's pause (removed from the per-role marker set); without one,
 * lift a team pause by removing its marker. Idempotent like pause: with no marker there
 * is nothing to do. No live harness required — resuming before startup just means the
 * next `tumwater run` starts unpaused. `--json` prints one acknowledgement naming the
 * scope, the resolved status, and (for a team resume) the roles still individually paused;
 * every refusal path is unchanged. */
export async function cmdResume(root: string, args: string[] = []): Promise<void> {
  const json = args.includes("--json");
  const roles = pauseTargetRoles(root, args);
  if (roles) {
    // resumeRole (src/team/team-state.ts) is the single remover of the per-role marker; a false
    // return means the role was never paused — the changed-state contract roleResumeMessage
    // words ("is already paused" vs "was not paused").
    const statuses: string[] = [];
    for (const role of roles) {
      const changed = resumeRole(root, role);
      statuses.push(changed ? "resumed" : "not_paused");
      if (!json) say(roleResumeMessage(root, role, changed));
    }
    if (json)
      sayJson({
        command: "resume",
        scope: "roles",
        roles: roles.map((role, i) => ({ role, status: statuses[i] })),
      });
    return;
  }
  // resumeTeam (src/team/team-state.ts) is the single remover, shared with the GUI toggle;
  // a false return means there was no marker to lift.
  if (!resumeTeam(root)) {
    // Keep the payload shape stable across both team outcomes: the still-individually-paused
    // set is read even when no team marker stood, so a script always sees the same keys.
    if (json) sayJson({ command: "resume", scope: "team", status: "not_paused", stillPaused: pausedRoles(root) });
    else say("not paused");
    return;
  }
  const { when, tail } = markerApplyNote(root);
  // The per-role pause outlives a team resume (the markers are independent), so the resumed
  // team's confirmation must name the roles still individually paused instead of claiming
  // "roles run again" for roles the scheduler keeps gated.
  const still = pausedRoles(root);
  if (json)
    sayJson({ command: "resume", scope: "team", status: "resumed", stillPaused: still });
  else {
    const roleNote = still.length > 0
      ? ` (${still.join(", ")} ${agree(still.length, "is", "are")} still individually paused — \`tumwater resume --role <id>\` lifts each)`
      : "";
    say(`${teamResumePhrase()}${when}${roleNote}${tail}`);
  }
}
