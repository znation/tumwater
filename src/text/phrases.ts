import path from "node:path";
import { finiteNumber, isJsonObject, nonNegativeNumber, stringList } from "../files/json-object.js";
import { squash } from "./text.js";
import { shortSha, usd } from "./format.js";

/** The single home of each human-facing PHRASE the team renders — the wording fragments (a pause
 * reason's suffix, a rate-limit hold's "for 60s", a backend hold's kind, a budget transition's "$x
 * of $y", main's red-tip naming, a tool call's one-line label, the plural helper) shared by the
 * event feed (event-format.ts), the failure digest (src/failure/failure-render.ts and
 * src/failure/failure-state-change.ts), the status surfaces (ui/), and the CLI messages
 * (cli-operator-commands.ts, cli/cli-start-summary.ts), so their phrasing
 * cannot drift per consumer.
 * Pure presentation: every phrase composes the shared formats format.ts pins (shortSha, usd,
 * squash) into words. Pure value formats — the token a number or hash renders as (compactTokens,
 * shortSha, usd, usdCap) — stay in format.ts; this module is where those tokens become words. */
const NO_REASONS_GIVEN = "no reasons given";

/** The reason an over-long prompt or config field carries: the text rides into a run's
 * prefill, so a longer value bloats every run's context. The single home of that tail,
 * shared by init's seed check (init/init.ts) and config-validation's customRoles task and
 * roles-instructions caps (config/config-validation.ts), so the three cannot drift on the
 * wording. inbox-submit's promptLengthProblem renders a role-scoped variant ("it rides into
 * the <role> run's prefill") and keeps its own wording. */
export const PREFILL_REASON = "it rides into every run's prefill";

/** The refusal both brief writers give for text that carries a managed marker: `tumwater init`
 * (init/init.ts's brief-marker refusal) and `tumwater brief --file`/`--edit`
 * (brief/brief-edit.ts) wrap the same text between the markers, so one wording keeps the two
 * writers of the same block from disagreeing on what is acceptable (BUGS.md 2026-11-22). */
export const BRIEF_MARKER_REFUSAL =
  "contains a tumwater:prompt marker, which would break the block for every reader";

/** The reason a review rejection leads with — its first listed reason, or `no reasons given`
 * when the list is empty or its first entry is not a string. One home so the fallback cannot
 * drift across the four surfaces that show just that first reason: the review gate's returned
 * detail (review.ts), the event feed's one-line reject (event-format-review.ts), the failure
 * digest's rejection clusters (failure-data.ts), and the error a role's next run records
 * (run-apply.ts).
 * Sites that render the whole reason list, or intentionally omit the fallback
 * (failure-time-spend.ts's first-reason example, review.ts's rejection event `reason`), keep
 * their own handling. */
export function firstReason(reasons: readonly unknown[] | undefined): string {
  const first = reasons?.[0];
  return typeof first === "string" ? first : NO_REASONS_GIVEN;
}

/** A count and its noun as one phrase (`plural(3, "run")` → `3 runs`) — the single home of the
 * singular/plural selection the CLI's once summary (cli/cli-start-summary.ts), the
 * day window's day label
 * (datetime.ts), the failure digest's loss-cause lines (src/failure/failure-render.ts), and the
 * team alerts' banner titles (ui/team-alerts.ts, whose local copy this replaces), and the
 * build_stale lines' "N commit(s) ahead" (event-format-image-restart.ts,
 * src/failure/failure-state-change.ts — the singular/plural wording their tests pin, once
 * "N commit(s)" with the old literal, now "N commits"/"1 commit"), and the stage self-check
 * and dropped-attachment notes
 * (src/run/run-stage.ts, inbox/inbox-attachments.ts) all rendered inline before. Its
 * count-noun sites now include the operator position rejections (status/status-salvage.ts,
 * cli/cli-query-commands.ts), the dashboard's backlog index rejection
 * (gui/gui-backlog-endpoints.ts), the doctor's enabled-role count
 * (doctor/doctor-checks.ts) and `tumwater land`'s commit/path counts
 * (cli/cli-land-command.ts). `many` accepts a
 * whole replacement form (`plural(n, "role is", "roles are")`) so verb-agreement titles share the
 * helper; the plural-by-`s` default covers regular nouns. (The GUI keeps its own JS copy in
 * gui-client.ts: a separate runtime that cannot import TypeScript.) */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The number form of a word that agrees with `n`, without the count — `agree(1, "is", "are")`
 * → `is`, `agree(2, "cause", "causes")` → `causes` — the companion to plural for the slots
 * plural's count-plus-noun shape cannot fill: a subject or noun whose count is printed elsewhere in
 * the sentence (a subject phrase such as listRoles's role list, a count named earlier) still needs
 * the right number form. The team alerts' banner titles (ui/team-alerts.ts), the resume
 * confirmation's still-paused note (cli-operator-commands.ts), the dropped-attachment note
 * (inbox-attachments.ts), the failure digest's loss-cause and cluster remainders
 * (failure/failure-render.ts), the doctor's oh-my-pi and model notes
 * (doctor/doctor-model-checks.ts), and `tumwater role`'s queued-prompt remainder
 * (roles/role-render.ts) all rendered the same `=== 1 ? … : …` selection inline before, so the
 * singular/plural decision now has one home beside plural's. */
export function agree(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** The "N commit(s) behind" tail every update-available surface renders after its "update
 * available" head: the status header's build badge (badges.ts), the event feed's build_stale
 * line (event-format-image-restart.ts), and the failure digest's build_stale line
 * (failure-state-change.ts) each spelled the count-then-pluralize by hand — event-format and
 * failure-state-change
 * coercing the torn `aheadCommits` through finiteNumber to 0, badges through `?? 0` — so the
 * plural/wording has one home and cannot drift. The count is coerced to 0 here when unusable
 * (a non-finite or negative value reads zero, the same corrupt-field rule the other update
 * surfaces apply), so a torn line renders "0 commits behind" rather than NaN. */
export function commitsBehindPhrase(raw: unknown): string {
  const n = finiteNumber(raw, 0);
  return `${plural(n, "commit")} behind`;
}

/** What a self-redeploy's hold is waiting on (BuildStatus.restartHold's stage), in the words
 * every surface shares — `checking main 21b55874`, `compiling 21b55874`, `finishing 3 runs` —
 * so the build badge and the held roles' rows (badges.ts), doctor's build row, the event feed's
 * restart_pending line and the failure digest cannot drift. Torn fields degrade like
 * commitsBehindPhrase's: an unknown stage reads as the check, and an unusable run count as
 * "current runs". */
export function restartHoldStagePhrase(stage: unknown, head: unknown, runs?: unknown): string {
  if (stage === "compiling") return `compiling ${shortSha(head)}`;
  if (stage === "finishing") {
    const n = nonNegativeNumber(runs, null);
    return n === null ? "finishing current runs" : `finishing ${plural(n, "run")}`;
  }
  return `checking main ${shortSha(head)}`;
}

/** The held team's whole sentence — `holding new runs: checking main 21b55874 before restarting
 * (5m)` — around restartHoldStagePhrase, `elapsed` being how long the hold has been in that step
 * (the caller's humanSince: datetime.ts imports this module, so it cannot be imported back). The
 * build badge (badges.ts's restartHoldText) and doctor's build row both say it. */
export function restartHoldPhrase(stage: unknown, head: unknown, runs: unknown, elapsed: string): string {
  return `holding new runs: ${restartHoldStagePhrase(stage, head, runs)} before restarting (${elapsed})`;
}

/** The spine of every phrase naming main's tip as red — `main <short-sha> is red` — built here
 * once so the team-wide red-main warning (main-red.ts), the review gate's attribution detail
 * (review.ts, via mainRedNotMine), and the redeploy hold's block reason
 * (src/redeploy/redeployer.ts) cannot drift over how main's red is worded. Each caller
 * appends its own consequence — the gate's "— not this change's failure", the hold's
 * "— holding the restart until main is green". */
export function mainRedPhrase(sha: unknown): string {
  return `main ${shortSha(sha)} is red`;
}

/** The main-red attribution detail — main's redness is not this change's failure — the review
 * pre-check's reject detail (review-precheck.ts) builds it as mainRedPhrase plus the consequence
 * suffix. One home beside mainRedPhrase so the gate's attribution wording cannot drift from the
 * spine its tests pin. The other mainRedPhrase callers keep their own consequences: main-red.ts
 * names the failing script and its action, src/redeploy/redeployer.ts holds the restart. */
export function mainRedNotMine(sha: unknown): string {
  return `${mainRedPhrase(sha)} — not this change's failure`;
}

/** The rejection reason a gate failure carries when main is red too but the change fails more than
 * main does (review-precheck.ts): main's red does not excuse `own`, the failures main's own check
 * does not share — or, when the gate named no test, a failure outside main's named ones. */
export function mainRedNotTheseFailures(sha: unknown, own: readonly string[]): string {
  const what = own.length > 0 ? `these failures are this change's own: ${own.join(", ")}` : "this check failed outside the tests main fails, so the failure is this change's own";
  return `${mainRedPhrase(sha)} too, but ${what}`;
}

/** The ` — "<reason>"` suffix the operator's pause reason (`pause --reason <text>`) rides on —
 * one home so the CLI's confirmation line (cli-operator-commands.ts), the status header's
 * pause badge (ui/badges.ts), and the paused alert's title (ui/team-alert-tail.ts) cannot
 * drift on the quoting. No reason, no suffix: every caller's reasonless phrasing keeps
 * today's byte-exact form.
 * (The GUI keeps its own JS copies in gui-client.ts: a separate runtime that cannot import
 * TypeScript.) */
export function pauseReasonSuffix(reason: string | undefined): string {
  return reason ? ` — "${reason}"` : "";
}

/** The harness warning a role crossing the error-streak threshold raises — `3 consecutive
 * run failures: <reason>` — shared by the run-side crossing (run-finalize.ts, an error or
 * recovery failure) and the merge-side crossing a review rejection resolves
 * (merge-slot.ts), the two sites that build the message, so the operator-facing wording
 * their tests pin cannot drift between them. */
export function consecutiveFailuresWarning(count: number, reason: string): string {
  return `${count} runs failed in a row: ${reason}`;
}

/** The base line for an operator team pause — `team paused — roles stop starting new
 * runs` — built here so the event feed (event-format-hold.ts, which appends its own `(director
 * keeps running)` consequence) and the failure digest's Team state changes lines
 * (src/failure/failure-state-change.ts, which keeps the short form) cannot drift on the base
 * wording. `tumwater pause`'s confirmation (cli-operator-commands.ts) interleaves its
 * `--for`/`--reason` spans before the dash, so it composes its own line and keeps that wording
 * inline. */
export function teamPausePhrase(): string {
  return "team paused — roles start no new runs";
}

/** The base line for lifting the team pause — `team resumed — roles run again` —
 * shared by the event feed (event-format-hold.ts), the failure digest's Team state changes
 * lines (src/failure/failure-state-change.ts), and `tumwater resume`'s confirmation
 * (cli-operator-commands.ts, which appends its `--for` and still-paused-role spans), so the
 * three cannot drift. */
export function teamResumePhrase(): string {
  return "team resumed — roles run again";
}

/** Appended to a resume line whose `expired: true` event says the pause's deadline lifted it
 * rather than `tumwater resume` — read by the event feed (event-format-hold.ts) and the
 * failure digest (src/failure/failure-state-change.ts). */
export const PAUSE_EXPIRED_SUFFIX = " (its timed pause ran out)";

/** The base line for a per-role pause — `role <id> paused — it starts no new runs` —
 * shared by the event feed (event-format-hold.ts, which appends
 * `(the rest of the team keeps running)`) and the failure digest's Team state changes lines
 * (src/failure/failure-state-change.ts, which
 * deliberately keeps the short form), so the two cannot drift on the base wording. The role is
 * coerced, so the digest's byte-sliced `field()` output and the feed's raw field both render. */
export function rolePausePhrase(role: unknown): string {
  return `role ${String(role)} paused — it starts no new runs`;
}

/** The base line for a per-role resume — `role <id> resumed — it runs again` — shared by the
 * event feed (event-format-hold.ts) and the failure digest's Team state changes lines
 * (src/failure/failure-state-change.ts), so the two cannot drift. The role is coerced, like
 * rolePausePhrase. */
export function roleResumePhrase(role: unknown): string {
  return `role ${String(role)} resumed — it runs again`;
}

/** The line for an orchestrator shutdown — the event feed (event-format-config.ts) and the
 * failure digest's Team state changes lines (src/failure/failure-state-change.ts) both render
 * it. */
const ORCHESTRATOR_STOPPED = "tumwater stopped";

/** The orchestrator shutdown line with its `cause` (restart, once, signal, error): the event feed
 * (event-format-config.ts) and the failure digest (src/failure/failure-state-change.ts) both
 * render it.
 * A missing or unknown cause — every event logged before the field existed — renders the bare
 * ORCHESTRATOR_STOPPED. */
export function orchestratorStopPhrase(cause: unknown): string {
  switch (cause) {
    case "restart":
      return `${ORCHESTRATOR_STOPPED} to restart onto the new build`;
    case "once":
      return `${ORCHESTRATOR_STOPPED} — the --once round settled`;
    case "signal":
      return `${ORCHESTRATOR_STOPPED} on a stop signal`;
    case "error":
      return `${ORCHESTRATOR_STOPPED} — its polling failed`;
    default:
      return ORCHESTRATOR_STOPPED;
  }
}

/** A HarnessEvent's loosely typed `roles` list as a `A, B, C` phrase — the single home of the
 * array coercion and join, shared by the event feed (event-format-run.ts's counters_reset
 * scope, event-format-budget.ts's budget_handback list, and event-format-resource.ts's
 * rate_limit_hold line) and the failure digest's state-
 * change lines (src/failure/failure-state-change.ts, whose hold lines cap the list and slice each
 * role), so the two surfaces cannot disagree on how an absent or malformed roles field renders. A
 * non-array falls back to `fallback`, and a foreign entry inside the array is dropped the same way
 * stringList drops one, so a hand-edited field never joins to "[object Object]"; with `max`, extra
 * roles are dropped from the tail; with `format`, each role is rendered through it (the digest
 * passes its byte-slicing field()). */
export function rolesPhrase(
  roles: unknown,
  fallback: string,
  max?: number,
  format: (role: unknown) => string = String,
): string {
  const list = stringList(roles).map(format);
  if (max !== undefined) list.length = Math.min(list.length, max);
  return list.length > 0 ? list.join(", ") : fallback;
}

/** The trailing-day median-and-extreme clause every doctor timing row renders — `… median, …
 * slowest|longest (N unit)` — the one home of that bucketing, shared by the `check` row's
 * durationPhrase ("passing merge checks … took … slowest") and the `merge queue` row's
 * mergeWaitPhrase ("merges … waited … longest"), so the `shortSpanPhrase` median/extreme shape
 * cannot drift between them. Each caller supplies its own verbed prefix ("took"/"waited", the
 * one differing word) and the extreme's label and unit. */
export function trailingDayMedianPhrase(
  medianMs: number,
  extremeMs: number,
  extreme: string,
  n: number,
  unit: string,
): string {
  return `${shortSpanPhrase(medianMs)} median, ${shortSpanPhrase(extremeMs)} ${extreme} (${plural(n, unit)})`;
}

/** The `$<spent> of $<cap>` fragment every budget-transition event renders — the one home of that
 * phrasing, shared by the event feed (event-format-budget.ts and event-format-hold.ts) and the
 * failure digest's Team state changes lines (src/failure/failure-state-change.ts), so a budget
 * transition reads the same on both surfaces. Both fields arrive loosely typed on HarnessEvent,
 * so each is coerced through finiteNumber (a non-number or non-finite value reads as 0, exactly
 * as event-read.ts's eventUsage reads a corrupt usage field) before the cents-pinned money format
 * (usd) renders it — a string or NaN must never reach usd, which would print "$NaN". */
export function budgetPhrase(spentUsd: unknown, capUsd: unknown): string {
  return `${usd(finiteNumber(spentUsd, 0))} of ${usd(finiteNumber(capUsd, 0))}`;
}

/** A short duration as `Ns` while the rounded seconds count is under two minutes, else whole
 * `Nm` — the one home of that cutoff and rounding, shared by holdPhrase ("for 60s") and the
 * event feed's countdowns ("(in 90s)"), so the threshold or the units cannot drift between the
 * two renderings. */
export function shortSpanPhrase(ms: number): string {
  const seconds = Math.round(ms / 1000);
  // A seconds count that rounds up to two minutes belongs to the minute arm, not "120s".
  return seconds < 120 ? `${seconds}s` : `${Math.round(ms / 60_000)}m`;
}

/** The `for <duration>[ (relapse N)]` fragment the rate_limit_hold event renders — the one home
 * of that phrasing, shared by the event feed (event-format-resource.ts) and the failure digest's
 * Team state changes lines (src/failure/failure-state-change.ts), like budgetPhrase. The
 * duration is shortSpanPhrase (seconds under two minutes, so the one-minute base hold reads
 * `60s`); the relapse count is named only when the storm resumed right after an earlier hold,
 * the one fact that says the hold doubled. Both fields arrive loosely typed on HarnessEvent, so
 * each is coerced here. */
export function holdPhrase(holdMs: unknown, escalation: unknown): string {
  const ms = Math.max(0, Number(holdMs ?? 0)) || 0;
  const span = shortSpanPhrase(ms);
  const relapse = Number(escalation ?? 0);
  return `for ${span}${relapse > 0 ? ` (relapse ${relapse})` : ""}`;
}

/** The human phrase for a team hold's backend-failure kind — the one home of that phrasing,
 * shared by the event feed (event-format-resource.ts) and the failure digest's Team state changes
 * lines (src/failure/failure-state-change.ts), like holdPhrase above. A "rate-limit" hold (or a
 * hold with no readable kind — a torn line) never renders through this: those keep the 429
 * wording, which is the shape every historical event already has. */
export function backendKindPhrase(kind: unknown): string {
  switch (kind) {
    case "connection":
      return "connection error";
    case "timeout":
      return "request timed out";
    case "server":
      return "server error";
    case "memory":
      return "memory guard abort";
    case "model-load":
      return "model load failure";
    case "stream-severed":
      return "stream severed";
    default:
      return "backend failure";
  }
}

/** True when a hold/resume event's kind names an actual backend failure rather than a
 * rate-limit (or an unreadable, torn-line kind). The one home of the "not a 429"
 * discriminator: an absent, blank, or `"rate-limit"` kind keeps the 429 wording every
 * historical event already has, and only a real non-empty backend kind names itself
 * (through backendKindPhrase). Shared by the event feed
 * (event-format-resource.ts's rate_limit_hold/recovered lines) and the failure digest's Team
 * state-change lines
 * (src/failure/failure-state-change.ts's rate_limit_hold/resumed), so the two cannot
 * disagree. Not to be confused with isBackendFailureKind in pi-failure.ts, which is a
 * strict enum-membership guard for the 6 BACKEND_FAILURE_KINDS: this predicate instead
 * accepts any non-empty kind that isn't "rate-limit". */
export function rendersAsBackendFailure(kind: unknown): boolean {
  return !!kind && kind !== "rate-limit";
}
const LEADING_CD = /^\s*cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/;

function withoutLeadingCd(command: string): string {
  let rest = command;
  while (LEADING_CD.test(rest)) rest = rest.replace(LEADING_CD, "");
  return rest.trim() ? rest : command;
}

/** The first present candidate string in a tool call's args, or "" when none is a string.
 * The read order — path, file_path, command, cmd, pattern, url — is the order INV-AE4 pins. */
function toolCallCandidate(args: Record<string, unknown>): string {
  const candidate = args.path ?? args.file_path ?? args.command ?? args.cmd ?? args.pattern ?? args.url;
  return typeof candidate === "string" ? candidate : "";
}

/** How one candidate reads as a detail: a path-like key reduces to its file name, a
 * command-like key drops a leading `cd`, and any other key shows verbatim. */
function toolCallDetail(candidate: string, args: Record<string, unknown>): string {
  if (candidate === args.path || candidate === args.file_path) return path.basename(candidate);
  if (candidate === args.command || candidate === args.cmd) return withoutLeadingCd(candidate);
  return candidate;
}

/** One-line description of a tool call from its name and args — shared by live progress data
 * collection (LiveProgress.lastTool), transcript rendering, and the harness's stalled-tool-call
 * warning (src/pi/pi-stream.ts builds the label src/pi/pi-watchdogs.ts renders). Path-like keys
 * reduce to the file name; the other candidate keys are shown verbatim. A leading `cd <dir> &&`
 * is dropped from a command, because the run's cwd is implied and the path would use up the
 * 32-character budget. */
export function describeToolCall(toolName: string, args: unknown): string {
  const raw = isJsonObject(args) ? toolCallDetail(toolCallCandidate(args), args) : "";
  const detail = squash(raw, 32);
  // An empty name (pi omits toolName on some start events) yields the bare detail — no
  // leading space in front of it.
  return detail ? (toolName ? `${toolName} ${detail}` : detail) : toolName;
}

/** The ` (+N more)` remainder suffix a capped list appends when `count` entries were omitted —
 * empty when none were, so the item fits an already-built line either way. The single home of
 * that parenthesized remainder: capped-list callers keep their own count and wording, so the
 * spacing and the parenthesized form cannot drift between them. The other remainder phrasings
 * keep their own wording: the failure digest's bare `+N more` role list and its `_+N
 * more …_` lines (failure/failure-render.ts), doctor's `and N more` (doctor/doctor-orphans.ts),
 * and the review-reject reasons, whose extra clause
 * sits inside the parentheses (events/event-format-review.ts). */
export function moreSuffix(count: number): string {
  return count > 0 ? ` (+${count} more)` : "";
}

/** The ` — valid: 1-N` tail every position-rejection message appends when the named list is
 * non-empty — empty for an empty list, which names no range (its tests pin that). The single
 * home of the tail's bytes, shared by the 13 position-miss sites in the inbox store
 * (inbox/inbox.ts, inbox/prompt-commands.ts), the backlog writes (backlog/backlog-write.ts),
 * the salvage read (status/status-salvage.ts), and the reviews, bug/plan, questions, and
 * quarantine CLI shells (cli/), so the wording cannot drift between them. The surrounding
 * message ("no X at position N (M in …)") stays with each caller; this supplies only the tail. */
export function validPositionRange(count: number): string {
  return count > 0 ? ` — valid: 1-${count}` : "";
}

/** The refusal sentence a position-keyed verb's `--expect-*` identity guard prints when the
 * addressed position now holds a different row than the list the operator read: the row's own
 * subject and now-identity in the `<subject> <position> is now <current> — the list changed
 * since you read it; nothing changed` shape. One home for the backlog entry guard
 * (`entryMovedSentence`, src/backlog/backlog-write.ts), the salvage `--drop`/`--apply` guard,
 * the reviews `--accept` guard and the quarantine `--release` guard, so the tail cannot drift
 * among them. `shape.hash` prefixes the position with `#` (the backlog entry's `entry #N`
 * addressing); `shape.quote` wraps the current identity in double quotes (the entry title and
 * the test name); the queue verbs leave both off. The tests pin the sentence byte-for-byte. */
export function listChangedSentence(
  subject: string,
  position: number,
  current: string,
  shape: { hash?: boolean; quote?: boolean } = {},
): string {
  const pos = shape.hash ? `#${position}` : String(position);
  const now = shape.quote ? `"${current}"` : current;
  return `${subject} ${pos} is now ${now} — the list changed since you read it; nothing changed`;
}

/** The success flash for a config write that found the key already unset and, on an empty
 * line, had nothing to clear: `<subject> is not set in tumwater.json, so nothing was cleared`.
 * One home for the sentence's bytes, shared by the CLI's per-role write
 * (cli/cli-role-command.ts), and the dashboard's role-key write (gui/gui-config-commands.ts),
 * so the wording cannot drift between the surfaces that report it. `<subject>` is what was
 * named to the operator (a config key, `min run interval`-style noun, or a role's field);
 * the tests pin the sentence byte-for-byte. */
export function configClearedNoopFlash(subject: string): string {
  return `${subject} is not set in tumwater.json, so nothing was cleared`;
}

/** The success flash for a config write whose value was already in place (an unchanged set):
 * `<subject> is already <value>, so tumwater.json was not written`. One home for the sentence's
 * bytes, shared by the CLI (cli/cli-config-commands.ts's `config set`,
 * cli/cli-role-command.ts's per-role write), and the dashboard (gui/gui-config-commands.ts's
 * min-run-interval and instances role writes); `value` renders through string interpolation,
 * so a number and the text spelling of it read identically. The two `…unchanged, so
 * tumwater.json was not written` sites (no value token) are a different sentence and stay
 * with their callers. `<subject>` is what was named to the operator; the tests pin the
 * sentence byte-for-byte. */
export function configUnchangedFlash(subject: string, value: string | number): string {
  return `${subject} is already ${value}, so tumwater.json was not written`;
}
