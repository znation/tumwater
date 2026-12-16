/** Wording half of the failure digest's Team state changes section: which transition event types
 * the digest replays and the bounded one-liner describing each. Split out of failure-data.ts (the
 * same seam build/build-check-events.ts split from build/build-check.ts) so the per-event-type
 * wording — which changes whenever the harness grows a new self-decision — stays apart from the
 * collection rules (clustering, window math, section cuts) in failure-data.ts. Every free string is
 * sliced here, so the digest's byte bound holds for any event shape; the render adds the timestamp
 * and a roleCell-sliced role, so no unbounded field reaches the page. */
import { truncateExample } from "./failure-cluster.js";
import { cutSplitsSurrogatePair, isNonBlankString } from "../text/text.js";
import { isJsonObject, stringList } from "../files/json-object.js";
import type { HarnessEvent } from "../events/events.js";
import { orchestratorStopPhrase, backendKindPhrase, budgetPhrase, commitsBehindPhrase, teamPausePhrase, teamResumePhrase, holdPhrase, restartHoldStagePhrase, rolePausePhrase, roleResumePhrase, rolesPhrase, rendersAsBackendFailure, PAUSE_EXPIRED_SUFFIX } from "../text/phrases.js";

import { shortSha } from "../text/format.js";
import { deferredReasonText, untilClockSuffix, gigabytes, windowSuffix, windowResetPhrase, backendLabel } from "../events/event-format.js";

/** Every event type, classified once: the builder that renders its Team state change line, or
 * `null` for a type the digest deliberately does not replay. The replayed half is the decisions
 * the harness made about itself (the cap/team gates and the team hold, the error-streak breaker's
 * pause, the role's own daily cap, live-config edits, self-hosted redeploys, need-based
 * deferrals, orchestrator lifecycle, and the gate holds/lifts that stop and restart work — low
 * disk, quiet hours, the maintenance allowance and the subscription-window reserve). The wiring
 * twins `fallback_switched` and `budget_handback` are the run-side consequence of
 * `budget_resumed` — the budget/window reopening that aborts in-flight fallback runs so their
 * next run continues on the primary. The `null` half is the evidence the selfcheck role's
 * load-bearing rule asks it to judge — whether the harness's RESPONSE to a failure was wrong
 * (plans/telemetry-role.md) — so it sits beside the outcomes rather than being dropped.
 *
 * The type is the guarantee, not a test: an exhaustive `Record` over the union, so a new event
 * type is a compile error until its author classifies it, exactly as `EVENT_TYPE_LABELS` already
 * demands its label, and a type named twice is a compile error too. That is why the table is one
 * literal instead of a replayed set plus a separate excluded list: a classification the budgeted
 * gate checked only with a runtime test let an unclassified type reach main (BUGS.md 2026-11-23).
 * `STATE_CHANGE_TYPES` and `STATE_CHANGE_EXCLUDED_TYPES` are derived from it. */
const STATE_CHANGE_CLASSIFICATION: Record<
  HarnessEvent["type"],
  ((ev: HarnessEvent) => string) | null
> = {
  // Budget and window reopening.
  budget_paused: budgetStateChange,
  budget_fallback: budgetStateChange,
  budget_resumed: budgetStateChange,
  // Pauses and resumes of teams, roles and caps (team, role, streak and cap builders).
  team_paused: teamPauseStateChange,
  team_resumed: teamPauseStateChange,
  role_paused: rolePauseStateChange,
  role_resumed: rolePauseStateChange,
  role_streak_paused: roleStreakStateChange,
  role_cap_paused: roleCapStateChange,
  role_cap_resumed: roleCapStateChange,
  // Model and fallback wiring.
  model_changed: modelStateChange,
  fallback_switched: modelStateChange,
  budget_handback: modelStateChange,
  // Provider hold and resume.
  rate_limit_hold: providerHoldStateChange,
  rate_limit_resumed: providerHoldStateChange,
  model_check_passed: providerHoldStateChange,
  // Live-config edits.
  max_concurrent_changed: liveConfigStateChange,
  retention_changed: liveConfigStateChange,
  config_changed: liveConfigStateChange,
  // Self-hosted redeploys.
  build_stale: updateStateChange,
  restart_pending: updateStateChange,
  restart: updateStateChange,
  restart_refused: updateStateChange,
  restart_blocked: updateStateChange,
  // Need-based deferrals and gate holds/lifts.
  run_deferred: waitStateChange,
  disk_low: waitStateChange,
  disk_ok: waitStateChange,
  quiet_hours_started: waitStateChange,
  quiet_hours_ended: waitStateChange,
  maintenance_quota_hold: waitStateChange,
  maintenance_quota_resumed: waitStateChange,
  subscription_window_limited: waitStateChange,
  subscription_window_reset: waitStateChange,
  // Orchestrator lifecycle.
  orchestrator_start: lifecycleStateChange,
  orchestrator_stop: lifecycleStateChange,
  supervisor_exit: lifecycleStateChange,
  bootstrap_complete: lifecycleStateChange,

  // Excluded: run, merge and main-watch outcomes and per-run bookkeeping.
  run_start: null,
  run_end: null,
  merge_queued: null,
  merge_cancelled: null,
  merge_topped: null,
  merge_done: null,
  merge_failed: null,
  merged: null,
  counters_reset: null,
  run_aborted: null,
  resume: null,
  wake: null,
  operator_revert: null,
  build_check: null,
  dep_install: null,
  budget_warning: null,
  role_cap_warning: null,
  main_check: null,
  main_culprit: null,
  main_red_hold: null,
  // The Paseo notify route's test event: it changes no team state, so the digest excludes it.
  paseo_notify_test: null,
  warning: null,
  // Excluded: reviews and revisions.
  review_start: null,
  review_verdict: null,
  review_rejected: null,
  review_failed: null,
  review_dropped: null,
  revision: null,
  conflict_handback: null,
  // Excluded: inbox and backlog.
  question_posted: null,
  issue_filed: null,
  remote_ci_failed: null,
  github_issues_unavailable: null,
  github_issue_closed: null,
  github_issue_declined: null,
  github_issue_queued: null,
  github_issue_upstream_closed: null,
  entry_refused: null,
  prompt_enqueued: null,
  prompt_cancelled: null,
  prompt_edited: null,
  prompt_topped: null,
  prompt_bottomed: null,
  prompt_taken: null,
  prompt_requeued: null,
  prompt_discarded: null,
  // Excluded: per-run advisories and assignments.
  claim: null,
  permit_reserve: null,
  slot_wait: null,
  provider_wait: null,
  check_wait: null,
  // Excluded: observations and actions.
  disk_reclaim: null,
  model_check_busy: null,
  maintenance_start: null,
  maintenance_done: null,
  image_blind: null,
  // Excluded: state-adjacent but not self-decisions.
  state_migrated: null,
  restart_forced: null,
  backend_binary: null,
  opencode_free_model_billed: null,
  image_reroute: null,
  // The steward's cross-role lesson edit (plans/shared-lessons.md "Shared design"): a
  // grooming act on untracked state, not a harness state change the digest replays.
  lesson_groomed: null,
};

/** The event types the digest replays — the classification table's function entries, derived from
 * it so the filter set can never drift from the dispatch. */
export const STATE_CHANGE_TYPES = new Set<string>(
  Object.entries(STATE_CHANGE_CLASSIFICATION)
    .filter(([, build]) => build !== null)
    .map(([type]) => type),
);

/** The event types the digest deliberately does not replay — the classification table's `null`
 * entries. Together with STATE_CHANGE_TYPES it partitions EVENT_TYPE_LABELS' keys, so every event
 * type is classified in exactly one set or the other — the disjoint-and-covering commitment the
 * digest's Team state changes section rests on, and the one the compiler now enforces. */
export const STATE_CHANGE_EXCLUDED_TYPES = new Set<string>(
  Object.entries(STATE_CHANGE_CLASSIFICATION)
    .filter(([, build]) => build === null)
    .map(([type]) => type),
);

/** The Team state changes section's caps: newest N transitions, each line's payload capped at
 * STATE_CHANGE_MAX (a marked word-boundary cut per truncateExample), each free field within it
 * at STATE_CHANGE_FIELD_MAX. Together with the fixed timestamp/role cells these make the
 * section's bytes a constant-plus-marker, so the digest's ~6 KB bound holds no matter how many
 * transitions the window holds or how long a field is. */
export const STATE_CHANGE_TOP = 6;
const STATE_CHANGE_MAX = 72;
const STATE_CHANGE_FIELD_MAX = 24;

/** Join a list of `items` into one comma/`;`-separated line that fits STATE_CHANGE_MAX: pop
 * tail items until `prefix + items.join(separator)` — with a `… +N more <noun>` marker naming
 * the drop, or a bare `bare` fallback once none remain — stays under the cap, so the cut never
 * lands mid-item and the marker survives the final pass. Shared by the fallback_switched and
 * config_changed lines, which both bounded-drop a hand-edited/list payload that can overshoot
 * the cap (BUGS.md 2026-10-01), so the loop shape and marker wording cannot drift between them. */
function joinToCap(
  bare: string,
  prefix: string,
  separator: string,
  noun: string,
  items: string[],
): string {
  let text = items.length > 0 ? prefix + items.join(separator) : bare;
  let hidden = 0;
  while (text.length > STATE_CHANGE_MAX) {
    items.pop();
    hidden += 1;
    text =
      items.length > 0
        ? `${prefix}${items.join(separator)} … +${hidden} more ${noun}`
        : `${bare} … +${hidden} more ${noun}`;
  }
  return text;
}

/** A free event field, sliced so one hand-edited or future payload cannot blow the section's
 * byte budget. Takes unknown because HarnessEvent carries its fields loosely typed. A cut that
 * would land between an astral character's two UTF-16 units backs off one unit — dropping the
 * whole character rather than leaving a lone high surrogate the terminal renders as a
 * replacement box (text.ts's truncate rule, shared rather than re-derived). */
function field(v: unknown): string {
  if (v === undefined || v === null) return ""; // A torn event must never render "undefined".
  const s = String(v);
  let cut = STATE_CHANGE_FIELD_MAX;
  if (cutSplitsSurrogatePair(s, cut)) cut -= 1; // Never emit a lone high surrogate.
  return s.slice(0, cut);
}

/** The backend a fallback-ish decision line names, as "provider/model", defaulting each half
 * to pi's own default when the event omits it and slicing both through field. Shared by the
 * budget_fallback line so the default and its slice rule stay in one place. */
function providerModel(ev: HarnessEvent): string {
  return `${field(ev.provider ?? "pi default")}/${field(ev.model ?? "pi default")}`;
}

/** A per-family builder of one state-change line, one per event family, so the budget, pause,
 * model-wiring, provider-hold, live-config, update, wait and lifecycle wordings are each found
 * by name. Each is a total function over any HarnessEvent — its `default` returns the bare type
 * name, unreachable through the dispatcher below — and each returns the untruncated line; the
 * caller truncates exactly once, so the byte bound and its marker apply as before. */
function budgetStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "budget_paused": {
      // A breaker demotion (BUGS.md 2026-09-20) leads with its cause instead of the spend: the
      // spend line is the budget_fallback just before it, and the line cap would cut the pair.
      if (ev.fallbackDemoted) {
        text = `budget paused — ${field(ev.failures ?? "?")} runs failed on over-cap model ${field(ev.fallbackDemoted)}`;
        break;
      }
      const refused = ev.fallbackRejected
        ? ` (fallback ${field(ev.fallbackRejected)} refused)`
        : "";
      text = `budget paused — ${budgetPhrase(ev.spentUsd, ev.capUsd)} daily cost reached${refused}`;
      break;
    }
    case "budget_fallback":
      text = `over-cap model — ${budgetPhrase(ev.spentUsd, ev.capUsd)} daily cost reached; roles continue on ${providerModel(ev)} (cost n/a)`;
      break;
    case "budget_resumed":
      text = `budget resumed (${budgetPhrase(ev.spentUsd, ev.capUsd)} today)`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function teamPauseStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "team_paused":
      text = teamPausePhrase() + untilClockSuffix(ev.until);
      if (isNonBlankString(ev.reason)) text += `: ${field(ev.reason)}`;
      break;
    case "team_resumed":
      text = teamResumePhrase() + (ev.expired === true ? PAUSE_EXPIRED_SUFFIX : "");
      break;
    default:
      return ev.type;
  }
  return text;
}

function rolePauseStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "role_paused":
      text = rolePausePhrase(field(ev.role ?? "?")) + untilClockSuffix(ev.until);
      break;
    case "role_resumed":
      text = roleResumePhrase(field(ev.role ?? "?")) + (ev.expired === true ? PAUSE_EXPIRED_SUFFIX : "");
      break;
    default:
      return ev.type;
  }
  return text;
}

function roleStreakStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "role_streak_paused":
      // The error-streak breaker auto-paused the role; the digest names the depth so the
      // operator can connect the pause to the failing runs the clusters above show.
      text = `role ${field(ev.role ?? "?")} paused — ${field(ev.streak ?? "?")} runs failed in a row`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function roleCapStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "role_cap_paused":
      // The role reached its own daily spend cap and stopped starting runs.
      text = `role ${field(ev.role ?? "?")} paused — ${budgetPhrase(ev.spentUsd, ev.capUsd)} of its daily cap spent`;
      break;
    case "role_cap_resumed":
      text = `role ${field(ev.role ?? "?")} resumed — under its daily cap again`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function modelStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "model_changed":
      // A model_cleared (or a roles.<id>.model-only) live edit arrives with `to: null`;
      // name pi's default the way the feed does so the digest never renders a bare
      // `model changed — now `.
      text = `model changed — now ${field(ev.to ?? "pi's default")}`;
      break;
    case "fallback_switched": {
      // A tier's fallback pair or step changed (or returned to the primary) this poll. Null
      // `to`/`from` read `primary`, matching the feed's fallback_switched line. Whole parts
      // only, dropped from the tail with a marker when the tier list overshoots the cap — the
      // same bounded-drop rule config_changed uses, because a hand-edited `tiers` object can
      // carry more entries than MODEL_TIERS; an empty or torn object reads `fallback switched`.
      const tiers = isJsonObject(ev.tiers) ? ev.tiers : {};
      const parts = Object.entries(tiers).map(([tier, v]) => {
        const t = isJsonObject(v) ? v : {};
        return `${field(tier)}: ${field(t.from ?? "primary")} → ${field(t.to ?? "primary")} (${field(t.reason ?? "available")})`;
      });
      text = joinToCap("fallback switched", "fallback switched — ", "; ", "tiers", parts);
      break;
    }
    case "budget_handback":
      // The budget/window reopened and aborted in-flight fallback runs; their next run
      // continues on the primary. Mirrors the feed's budget_handback wording in the digest's
      // compact form; the window's backend is not named since subscription_window_reset
      // already carries it.
      text =
        ev.reason === "window"
          ? `window reset — handed ${rolesPhrase(ev.roles, "?", 4, field)} back to the primary`
          : `budget reopened — handed ${rolesPhrase(ev.roles, "?", 4, field)} back to the primary`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function providerHoldStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "rate_limit_hold": {
      // Same split as the event feed's rendering (event-format.ts): a rate-limit hold keeps
      // the 429 wording; a backend-failure kind names itself. The role list caps at four and
      // each role is byte-sliced through field() so the section's bound holds.
      const roles = rolesPhrase(ev.roles, "?", 4, field);
      text =
        rendersAsBackendFailure(ev.kind)
          ? `backend hold (${backendKindPhrase(ev.kind)}) ${holdPhrase(ev.holdMs, ev.escalation)} — ${roles}`
          : `429 hold ${holdPhrase(ev.holdMs, ev.escalation)} — ${roles}`;
      break;
    }
    case "rate_limit_resumed":
      // Same split as the hold line above (and the event feed's rendering): the resumed event
      // carries the ended hold's kind, so a backend hold's lift names itself.
      text =
        rendersAsBackendFailure(ev.kind)
          ? `backend hold lifted (${backendKindPhrase(ev.kind)}) — roles run again`
          : "429 hold lifted — roles run again";
      break;
    case "model_check_passed":
      // The model-check hold's lift: the failed check itself is a warning, which the digest
      // reads with the other warnings.
      text = `model check passed — ${field(ev.pair)} answers again`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function liveConfigStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "max_concurrent_changed":
      text = `maxConcurrent ${field(ev.from)} → ${field(ev.to)}`;
      break;
    case "retention_changed":
      text = `sessionRetentionDays ${field(ev.from)} → ${field(ev.to)}`;
      break;
    case "config_changed": {
      // Whole keys only, and a marked drop when any are cut (BUGS.md 2026-10-01): the old
      // slice(0, 6) could leave a mid-word fragment standing in for a key and hid the rest of
      // the edit with no marker. Keys are dropped from the tail until the line — plus the
      // marker naming the drop — fits the section cap, so the final STATE_CHANGE_MAX pass
      // below can never cut the marker or a key mid-word.
      const keys = stringList(ev.keys).map(field);
      text = joinToCap("config changed", "config changed: ", ", ", "keys", keys);
      break;
    }
    default:
      return ev.type;
  }
  return text;
}

function updateStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "build_stale":
      // The digest's 72-char line cap (§ STATE_CHANGE_MAX) cannot hold the full alert phrase
      // "restarts after cooldown; work continues" beside the ahead-count prefix, so it says
      // the same thing compactly: the restart waits while work continues (cooldown scope,
      // PLANS.md 2026-10-23).
      text = `update available (${commitsBehindPhrase(ev.aheadCommits)}) — restart waits; work continues`;
      break;
    case "restart_pending":
      // The step the hold entered (restartHoldStagePhrase, the badge's words) — a stage-less
      // event predates the hold-begin event and was logged as the compile started.
      text = ev.stage === undefined
        ? `restart pending — main ${shortSha(ev.head)} green`
        : `restart pending — ${restartHoldStagePhrase(ev.stage, ev.head, ev.runs)}`;
      break;
    case "restart":
      text = `restarting onto update ${shortSha(ev.to)}`;
      break;
    case "restart_refused":
      text = `restart onto ${shortSha(ev.to)} refused: ${field(ev.reason)}`;
      break;
    case "restart_blocked":
      text = `restart blocked — ${field(ev.reason)}; staying on build ${shortSha(ev.from)}`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function waitStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "run_deferred":
      text = `deferred — ${deferredReasonText(ev)}`;
      break;
    case "disk_low":
      // The disk floor stopped the team from starting runs; the free space and floor read
      // through the feed's own gigabytes so the digest and the event feed cannot drift.
      text = `waiting: low disk — ${gigabytes(ev.freeGB)} free (floor ${gigabytes(ev.holdGB)})`;
      break;
    case "disk_ok":
      text = `disk recovered — ${gigabytes(ev.freeGB)} free`;
      break;
    case "quiet_hours_started":
      text = `waiting: quiet hours${windowSuffix(ev)}`;
      break;
    case "quiet_hours_ended":
      text = `quiet hours ended${windowSuffix(ev)}`;
      break;
    case "maintenance_quota_hold":
      text = `waiting: maintenance allowance used — ${field(ev.maint)}/${field(ev.allowance)} in 24h (${field(ev.work)} work)`;
      break;
    case "maintenance_quota_resumed":
      text = `maintenance allowance reopened — ${field(ev.maint)}/${field(ev.allowance)} in 24h`;
      break;
    case "subscription_window_limited":
      text = `waiting: ${backendLabel(ev)} window ${field(ev.windowType)} rejected${windowResetPhrase(ev)}`;
      break;
    case "subscription_window_reset":
      text = `${backendLabel(ev)} window reset — model jobs run again`;
      break;
    default:
      return ev.type;
  }
  return text;
}

function lifecycleStateChange(ev: HarnessEvent): string {
  let text: string;
  switch (ev.type) {
    case "orchestrator_start":
      text = `tumwater started (pid ${field(ev.pid)}${ev.build ? `, build ${shortSha(ev.build)}` : ""})`;
      break;
    case "orchestrator_stop":
      text = orchestratorStopPhrase(ev.cause);
      break;
    case "supervisor_exit":
      text = `tumwater down — restart ${field(ev.generation)} ${ev.signal ? `killed by ${field(ev.signal)}` : `exited ${field(ev.code)}`}${ev.reason ? `: ${field(ev.reason)}` : ""}`;
      break;
    case "bootstrap_complete":
      text = `bootstrap complete — ${field(ev.plansDone)}/${field(ev.untilPlansDone)} plans done`;
      break;
    default:
      return ev.type;
  }
  return text;
}

/** A compact, bounded one-liner for one harness decision event, for the Team state changes
 * section. Every free string is sliced (field) and the whole line is capped again at
 * STATE_CHANGE_MAX so the digest's byte bound holds for any event shape — the cap cut falls on
 * a word boundary and carries truncateExample's `… (+N chars)` marker, so a cut line can never
 * read as complete or stand mid-word where a key or value should be; the render adds the
 * timestamp and a roleCell-sliced role, so no unbounded field reaches the page. */
export function describeStateChange(ev: HarnessEvent): string {
  return truncateExample(
    STATE_CHANGE_CLASSIFICATION[ev.type]?.(ev) ?? ev.type,
    STATE_CHANGE_MAX,
  );
}
