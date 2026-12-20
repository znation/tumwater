/** The team-wide backend-failure hold — the generalization of the 429 storm hold (BUGS.md
 * 2026-09-21, spun out of the fixed 429-retry entry 2026-09-22; generalized 2026-09-29,
 * PLANS.md): when several roles see the provider fail them the same way within a short window
 * — a 429 storm, or the connection down, a 5xx spell, or the model failing to load —
 * roles start no new runs until the hold re-opens. The per-run transient retry
 * (src/runner/runner-pi.ts) already gives each transient failure one wait-and-retry, but it has no
 * cross-role view — with maxConcurrent roles issuing requests against one backend, each burns
 * its retry straight into a storm the team is collectively sustaining. POLICY only, on the
 * shape of the budget gate (src/budget/budget.ts): pure functions of the observations the
 * orchestrator collects each poll and the previous hold, so the rule is unit-testable without
 * a team and the orchestrator owns only the wiring (the transition events and the scheduling
 * skip). Unlike the budget gate this one has memory — when the hold ends and how often it has
 * relapsed are facts about the past no single poll's inputs carry — so it is a reducer over
 * TeamHold rather than a stateless function.
 *
 * One storm is one KIND of failure: observations count together only when their kinds match
 * (a "rate-limit" kind for 429s, a backend-failure kind — "connection", "timeout", "server",
 * "model-load" — from src/pi/pi-failure.ts backendKind otherwise). Two roles hitting the provider
 * with two different failures are two unrelated incidents, each still answered by the per-run
 * retry; a hold is for the team collectively sustaining one failure. */
import { getOrCreate } from "../collections.js";
import { sortedRoles } from "../failure/failure-cluster.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import type { BackendFailureKind } from "../pi/pi-failure.js";

/** Distinct roles whose pi runs ended on the SAME failure kind within
 * HOLD_STORM_WINDOW_MS that trip the hold. Two, not one: a single role's failure is
 * exactly what the per-run retry already answers, and the hold exists for the cross-role
 * amplification it cannot see. Two, not three: calibrated on the 2026-09-21 storm, whose
 * clusters (improve + coverage 48 s apart at 18:13, dedupe + feature 6 s apart at 19:06, bugfix +
 * perf 18 s apart on 09-22 05:50) had two roles in the window as often as three, while the six
 * isolated 429s logged since the retry landed sit 4–20 minutes apart and trip nothing. A false
 * trip costs one base hold; a missed storm costs the day. */
const HOLD_STORM_ROLES = 2;

/** How recent a failure must be to count toward a storm. Two minutes: wide enough that roles
 * whose requests are staggered by a turn's generation time still read as one storm (the
 * observed clusters span 6–80 s), narrow enough that unrelated one-off failures minutes apart
 * never add up. */
export const HOLD_STORM_WINDOW_MS = 2 * 60_000;

/** The first hold of a fresh storm. One minute: provider rate limits are metered in
 * per-minute buckets, so a minute is the shortest pause that lets the bucket refill — and
 * short enough that a false trip barely dents the team's throughput. Backend-failure kinds
 * carry no Retry-After hint, so this base is their whole first hold too. */
export const HOLD_BASE_MS = 60_000;

/** Upper bound on any single hold, whatever Retry-After or the relapse doubling asks for: one
 * generous hint, or a storm that outlasts every re-open (2026-09-21's ran from 16:00 to past
 * 23:30), must still re-probe the provider a few times an hour rather than park the team for
 * it. Doubling from the base reaches it on the fourth consecutive relapse (1, 2, 4, 8, 15 min). */
export const HOLD_CAP_MS = 15 * 60_000;

/** A storm that trips again within this long of the previous hold re-opening is the same
 * storm — the hold was too short — so the next one doubles instead of restarting at the base.
 * Five minutes: longer than the storm window, because the re-opened team's first runs take a
 * few turns to reach the provider again; a team that stays clear that long has recovered, and
 * its next storm starts fresh at the base. A RELAPSE IS PER KIND: the same kind re-tripping
 * inside the window escalates, while a different kind after a re-open is a new incident at the
 * base — one failure recovering into another says nothing about the first one's depth. */
export const HOLD_RELAPSE_MS = 5 * 60_000;

/** The failure kinds a hold can be about: the rate-limit kind for 429 storms, and the
 * backend-failure kinds src/pi/pi-failure.ts's classifier produces for the non-429 texts —
 * imported as a type rather than re-spelled, so the classifier's kind list and the hold's
 * stay one list by construction: a kind the classifier starts producing is holdable without
 * a second edit here, and the two spellings cannot drift apart. */
export type HoldKind = "rate-limit" | BackendFailureKind | "subscription-window";

/** One role's most recent pi run that ended on a provider failure (RoleRunner.lastRateLimit
 * for the "rate-limit" kind, RoleRunner.lastBackendFailure for the backend kinds). Only the
 * latest per role matters: the storm test counts distinct roles, never a role's repeats. */
export interface HoldObservation {
  role: string;
  /** Which backend served the failing run (the resolved config's provider; undefined when
   * none is configured — pi's own default backend, which every unconfigured role shares).
   * The second axis the storm test groups by (PLANS.md 2026-10-05): a 429 storm at the
   * reviewer's provider must not stop authors on a healthy one, so observations count
   * together only when both provider AND kind match. */
  provider?: string;
  /** The provider:model pair the run ran on (the resolved config's pair; undefined when the
   * failure cannot name one — a non-model failure, or a backend that reports no pair). A
   * `model-load` storm whose every observation names its pair scopes the hold to those pairs
   * (heldPairs), so the roles on another model at the same provider keep running; one
   * pair-less observation keeps the conservative provider-wide scope. */
  pair?: string;
  /** Which failure the run ended on — the field the storm test groups by. The
   * "subscription-window" kind is the account-level throttle beside the per-role storm: a
   * provider-wide hold `resetsAt` places regardless of how many roles have failed. */
  kind: HoldKind;
  /** Epoch ms the run ended on the failure. */
  at: number;
  /** A subscription-window observation only: the account's own window type (`five_hour`,
   * plus any longer window) and the epoch ms it resets at, so the hold can name and lift at
   * the right deadline. Absent for failure observations. */
  windowType?: string;
  resetsAt?: number;
  /** A subscription-window observation only: the window is held by the config's reserve
   * crossing (utilization past its window type's fraction), not rejected by the account. */
  reserve?: true;
  /** The provider's Retry-After hint from that run's error text, when it sent one. Only the
   * rate-limit kind carries one; backend kinds leave it undefined, and the hold math gives
   * them the base. */
  retryAfterSeconds?: number;
}

/** The hold's state across polls. Open while `until` is null. */
export interface TeamHold {
  /** Which backend this hold is about — the provider the storm's failures came from
   * (undefined when the runs ran on pi's default, no provider configured). Kept across a
   * re-open like `kind`, for the same reason: the relapse test compares the NEXT storm's
   * provider and kind against the hold that just ended. */
  provider: string | undefined;
  /** Epoch ms the current hold re-opens at; null while the team is open. */
  until: number | null;
  /** Which failure kind the current (or last) hold is about — null before the team's first
   * hold. Kept across a re-open (unlike `roles`, which clears) because the same-kind relapse
   * test below compares the NEXT storm's kind against it: nulling it while open would erase
   * the one fact the relapse rule needs. A relapse of the same kind escalates; a different
   * kind starts at the base. */
  kind: HoldKind | null;
  /** The distinct roles (sorted) whose failures tripped the current hold — empty while open.
   * The rate_limit_hold event's answer to "who saw it". */
  roles: string[];
  /** A `model-load` hold's pair scope: the provider:model pairs whose failures tripped the
   * storm, when every observation named its pair (the hold the roles on ANOTHER model at the
   * same provider keep running through — heldPairs reads it, heldProviders skips that
   * provider). Absent for every other kind and for a model-load storm one of whose
   * observations could not name its pair: the failure is then not attributable to one model,
   * so the hold keeps its conservative provider-wide scope (heldProviders still names it). */
  pairs?: string[];
  /** Consecutive relapses behind the current (or last) hold: 0 for a fresh storm, +1 for each
   * hold that tripped within HOLD_RELAPSE_MS of the previous re-open with the same
   * kind. Doubles the base. */
  escalation: number;
  /** Epoch ms the last hold re-opened; null before the first. A failure observed at or before
   * it never counts toward the next storm: it is the storm that hold already answered (the
   * observations that tripped it, and any an in-flight run hit while it held — that run's
   * own retry is already waiting it out). Also the reference point for a relapse. */
  reopenedAt: number | null;
  /** True while the standing subscription-window hold is a reserve crossing (utilization
   * past its window type's fraction) rather than a rejected window: the director is not held
   * on it. */
  reserve?: true;
}

/** The team's starting state: open, with no history. Providers are map keys elsewhere
 * (pollTeamHold keeps one hold per provider), so undefined means "pi's default backend" —
 * the grouping an unconfigured team (every existing config before providers) lands in. */
export const TEAM_OPEN: TeamHold = {
  provider: undefined,
  until: null,
  kind: null,
  roles: [],
  escalation: 0,
  reopenedAt: null,
};

/** The shared walk behind the provider hold selectors: iterate the holds map and add each
 * provider (undefined = pi's default backend) whose hold stands (`until` non-null) and that
 * `isHeld` accepts. heldProviders and windowHeldProviders differ only in that predicate. */
function standingHeldProviders(
  holds: ReadonlyMap<string | undefined, TeamHold>,
  isHeld: (hold: TeamHold) => boolean,
): ReadonlySet<string | undefined> {
  const held = new Set<string | undefined>();
  for (const [provider, hold] of holds)
    if (hold.until !== null && isHeld(hold)) held.add(provider);
  return held;
}

/** The providers (pi's default included as undefined) whose team hold STANDS — `until`
 * non-null. A provider whose hold has re-opened stays in the holds map (its kind, relapse
 * count, and re-open time are the memory the next storm's relapse test needs), so key
 * presence alone must never read as "held": this is the one predicate every consumer —
 * the scheduling pass and both permit-time closures — goes through. A standing
 * `model-load` hold that names its pairs does NOT name its provider here: the model, not
 * the provider, is what failed to load, and the roles on another model at the same
 * provider keep running — they read the pair scope through heldPairs below.
 * A model-load hold without a `pairs` list (a storm whose observations carried no pair)
 * still names its provider, the conservative fallback. */
export function heldProviders(
  holds: ReadonlyMap<string | undefined, TeamHold>,
): ReadonlySet<string | undefined> {
  return standingHeldProviders(
    holds,
    (hold) => !(hold.kind === "model-load" && hold.pairs?.length),
  );
}

/** The pairs of every standing (`until` non-null) `model-load` hold that names its pairs:
 * the pair scope of the model-load storm rule — a role whose next run uses one of these
 * pairs starts no new run, while a role on another model at the same provider keeps
 * running (heldProviders above skips that provider). Other kinds name no pairs: their
 * failures say the provider, not one model, is unhealthy, and their provider-wide scope
 * is read through heldProviders. */
export function heldPairs(holds: ReadonlyMap<string | undefined, TeamHold>): ReadonlySet<string> {
  const held = new Set<string>();
  for (const hold of holds.values())
    if (hold.until !== null && hold.kind === "model-load")
      for (const pair of hold.pairs ?? []) held.add(pair);
  return held;
}

/** One provider's standing hold as the info file and status surfaces publish it
 * (src/team/team-orchestrator-info-types.ts `providerHolds`, src/status/status-data.ts): the
 * provider (omitted for pi's default backend — the same meaning `heldProviders` gives
 * undefined), the epoch ms it re-opens at, and the failure kind it is about. */
interface StandingHold {
  provider?: string;
  until: number;
  kind: HoldKind;
}

/** The holds that STAND, as a structured list for observers (the dashboards and `tumwater
 * status` name them; the event feed and failure digest already do): iterate the map, skip an
 * entry whose `until` is null (a lifted hold kept only for relapse memory) and one whose kind
 * is `"subscription-window"` (the account-level window throttle, not a failure-storm hold the
 * standing list names; its display and crossing events are gone — parts 5u/6–5x/6), then
 * emit one `StandingHold` each, sorted by provider name so two reads of one map agree. An
 * `undefined` provider means pi's default backend, the same meaning `heldProviders` gives it,
 * so it is omitted rather than written as null. */
export function standingHolds(
  holds: ReadonlyMap<string | undefined, TeamHold>,
): Array<StandingHold> {
  const out: StandingHold[] = [];
  for (const [provider, hold] of holds) {
    // A lifted hold (until null) and a null kind (never standing) never publish; a
    // subscription-window hold is an account-level throttle, not a storm hold for this list,
    // and its display and crossing events are gone (parts 5u/6–5x/6).
    if (hold.until === null || hold.kind === null || hold.kind === "subscription-window") continue;
    out.push({ ...(provider !== undefined ? { provider } : {}), until: hold.until, kind: hold.kind });
  }
  out.sort((a, b) => (a.provider ?? "").localeCompare(b.provider ?? ""));
  return out;
}

/** Decide whether the current hold still stands or the deadline re-opens it: return `prev`
 * itself while open or still held (and not a re-evaluated reserve), else the re-opened
 * skeleton. A reserve hold is re-evaluated every poll: the window may since have been
 * rejected (the director keeps running) or the reserve removed from the config, and either
 * must show now. The deadline passed: re-open, keeping provider/kind/escalation as the next
 * storm's relapse memory, then fall through so a still-rejected subscription window (or a
 * storm whose observations survived) holds again on this very poll rather than leaving one
 * poll open. kind and provider stay because the next storm's relapse test compares against
 * the hold that just ended. */
function reopenTeamHold(prev: TeamHold, now: number): TeamHold {
  if (prev.until === null) return prev;
  if (now < prev.until && prev.reserve !== true) return prev;
  return {
    provider: prev.provider,
    until: null,
    kind: prev.kind,
    roles: [],
    escalation: prev.escalation,
    reopenedAt: prev.reserve === true ? prev.reopenedAt : now,
  };
}

/** The account-level subscription window hold, or undefined when none is rejected. A rejected
 * subscription usage window is the account-level throttle: it holds every seam on its
 * provider until `resetsAt`, whatever the role count — the one observation kind the
 * per-role storm rule below does not gate. Overage is real money and never holds (the run
 * continues into paid overflow); a window with no future `resetsAt` holds nothing. */
function subscriptionWindowHold(
  observations: readonly HoldObservation[],
  now: number,
  reopenedAt: number | null,
): TeamHold | undefined {
  const window = observations.find(
    (o) => o.kind === "subscription-window" && (o.resetsAt ?? 0) > now,
  );
  if (window === undefined) return undefined;
  return {
    provider: window.provider,
    until: window.resetsAt!,
    kind: "subscription-window",
    roles: [],
    escalation: 0,
    reopenedAt,
    ...(window.reserve === true ? { reserve: true as const } : {}),
  };
}

/** The observations that can still count toward the next storm: failures after the last
 * re-open (the storm that hold already answered, and any an in-flight run hit while it
 * held — that run's own retry is already waiting it out) and inside the storm window. */
function recentStormObservations(
  prev: TeamHold,
  observations: readonly HoldObservation[],
  now: number,
): HoldObservation[] {
  return observations.filter(
    (o) => (prev.reopenedAt === null || o.at > prev.reopenedAt) && now - o.at <= HOLD_STORM_WINDOW_MS,
  );
}

/** The first provider+kind group (in first-seen order, so the pick is deterministic) with
 * HOLD_STORM_ROLES distinct roles behind it, or undefined when none qualifies — the answer
 * to "which storm wins one poll?", since one poll can hold about only one kind. Undefined
 * providers share one key: an unconfigured team is one backend by construction. */
function firstStormGroup(
  recent: readonly HoldObservation[],
): { provider: string | undefined; kind: HoldKind; storm: HoldObservation[] } | undefined {
  const byProviderKind = new Map<string, { provider: string | undefined; kind: HoldKind; group: HoldObservation[] }>();
  for (const o of recent) {
    const key = `${o.provider ?? ""}\n${o.kind}`;
    getOrCreate(byProviderKind, key, () => ({ provider: o.provider, kind: o.kind, group: [] })).group.push(o);
  }
  for (const entry of byProviderKind.values()) {
    const roles = new Set(entry.group.map((o) => o.role));
    if (roles.size >= HOLD_STORM_ROLES) {
      return { provider: entry.provider, kind: entry.kind, storm: entry.group };
    }
  }
  return undefined;
}

/** The hold severity this storm earns: +1 on the previous escalation when it is a relapse of
 * the just-ended hold, else 0. A relapse is per provider AND kind: the same storm re-tripping
 * inside the window escalates, while a different kind — or the same kind at a DIFFERENT
 * provider — after a re-open is a new incident at the base. */
function holdEscalation(
  prev: TeamHold,
  provider: string | undefined,
  kind: HoldKind,
  now: number,
): number {
  const relapse =
    prev.kind !== null &&
    prev.kind === kind &&
    prev.provider === provider &&
    prev.reopenedAt !== null &&
    now - prev.reopenedAt <= HOLD_RELAPSE_MS;
  return relapse ? prev.escalation + 1 : 0;
}

/** The hold ladder itself: the base doubled once per escalation, floored to `retryAfterMs`
 * when the provider asked for more than that, capped at HOLD_CAP_MS. Every wait this ladder
 * answers is measured from now, so `retryAfterMs` is a DURATION, not a deadline. One caller
 * reads it: this module's storm hold. The post-merge review's per-entry transient backoff
 * re-used the ladder until plans/review-as-run.md part 5 — the
 * reviewer's team hold, which this module already owns, is the review's one brake now. */
function escalatedHoldMs(escalation: number, retryAfterMs: number): number {
  return Math.min(HOLD_CAP_MS, Math.max(HOLD_BASE_MS * 2 ** escalation, retryAfterMs));
}

/** How long this storm's hold lasts: the longest of the escalated base hold and, for a
 * rate-limit storm, the furthest Retry-After deadline among its observations (each measured
 * from its own 429, since that is when the provider said it), capped at HOLD_CAP_MS. */
function holdDurationMs(
  escalation: number,
  storm: readonly HoldObservation[],
  now: number,
): number {
  const retryAfterMs = Math.max(0, ...storm.map((o) => o.at + (o.retryAfterSeconds ?? 0) * 1000 - now));
  return escalatedHoldMs(escalation, retryAfterMs);
}

/** Step the hold by one orchestrator poll: from `prev` and every role's latest failure
 * observations, decide what holds at `now`. A held team stays held until `until` and then
 * re-opens by itself — nothing can get stuck, the same guarantee the budget gate's stateless
 * re-evaluation gives. An open team trips when HOLD_STORM_ROLES distinct roles each
 * ended a run on the same failure kind within the storm window (and after the last re-open) —
 * the first qualifying kind in observation order wins, since one poll can hold about only one
 * kind — for the longest of the escalated base hold and, for a rate-limit storm, the furthest
 * Retry-After deadline among those observations (each measured from its own 429, since that is
 * when the provider said it), capped at HOLD_CAP_MS. Returns `prev` itself when
 * nothing changed, so a caller can compare `until` across the step to find transitions. */
export function teamHold(
  prev: TeamHold,
  observations: readonly HoldObservation[],
  now: number,
): TeamHold {
  const reopened = reopenTeamHold(prev, now);
  if (reopened.until !== null) return reopened;
  const window = subscriptionWindowHold(observations, now, reopened.reopenedAt);
  if (window !== undefined) return window;
  const group = firstStormGroup(recentStormObservations(reopened, observations, now));
  if (group === undefined) return reopened;
  const escalation = holdEscalation(reopened, group.provider, group.kind, now);
  const roles = sortedRoles(new Set(group.storm.map((o) => o.role)));
  // The pair scope of a model-load storm (PLANS.md "One unavailable model pair stops only
  // the roles on that pair", part 2/2): the hold names the pairs whose model-load failures
  // tripped it, so the roles on another model at the same provider keep running — but ONLY
  // when every observation in the storm carried a pair. One pair-less observation means
  // the failure cannot be attributed to a model, and the hold keeps its conservative
  // provider-wide scope instead (heldProviders then still names the provider). Other kinds
  // carry no pairs at all: their failures say the provider, not one model, is unhealthy.
  const pairs =
    group.kind === "model-load" && group.storm.every((o) => o.pair !== undefined)
      ? [...new Set(group.storm.map((o) => o.pair as string))].sort()
      : undefined;
  return {
    provider: group.provider,
    until: now + holdDurationMs(escalation, group.storm, now),
    kind: group.kind,
    roles,
    escalation,
    reopenedAt: reopened.reopenedAt,
    ...(pairs !== undefined ? { pairs } : {}),
  };
}

/** The providers whose standing hold is the account's rejected subscription window (kind
 * "subscription-window", not a reserve crossing — the director is exempt from the reserve): the
 * one hold the director honors, because the per-run 429 retry never answers a window rejection
 * (src/runner/runner-pi.ts subscriptionWindowRejected), so a director prompt
 * started under it would only fail and re-queue every poll. */
export function windowHeldProviders(
  holds: ReadonlyMap<string | undefined, TeamHold>,
): ReadonlySet<string | undefined> {
  return standingHeldProviders(
    holds,
    (hold) => hold.kind === "subscription-window" && hold.reserve !== true,
  );
}

/** The team-failure-hold half of the run-start gate, as one rule shared by the two surfaces
 * that gate a ROLE run's start — the scheduling pass (src/scheduling/skip.ts heldFromStarting)
 * and the launch pass (src/orchestrator/orchestrator-poll.ts startHeld). (The post-merge review
 * drain is a separate surface: it applies no director branch and adds the model check's hold,
 * so it keeps its own rule in src/orchestrator/orchestrator-poll.ts reviewHeldNow.) A role is
 * held when ITS run model's provider or pair stands under the team
 * failure hold, with the director the single exception: it honors ONLY the subscription-window
 * hold (windowHeldProviders) — the per-run 429 retry that backs the other kinds does not answer
 * a window rejection, so a director prompt started under a storm would fail and re-queue every
 * poll. The director is exempt from every other kind, and every non-director role is held by its
 * provider's storm (heldProviders) or by its pair under a model-load hold that names its pairs
 * (heldPairs — a role on another model at the same provider keeps running). A role whose next
 * run resolves no provider (no provider configured) passes the provider test as undefined and
 * is held only by a scope that names nothing, i.e. it runs — matching the pre-change
 * `heldProviders.has(undefined)` behavior exactly. The three sets are the team-hold selectors
 * over the team's holds map (windowHeldProviders, heldProviders, heldPairs): the scheduling
 * pass holds only the per-poll scope (not the map) and the launch pass recomputes the live set
 * per waiter, but both read the same three selectors, so the sets mean the same thing at each
 * call. Naming the rule once is what keeps the director-exempt + provider-storm + pair-scope
 * logic (PLANS.md "One unavailable model pair stops only the roles on that pair", part 2/2)
 * from drifting between the two surfaces. */
export function heldStarts(
  role: string,
  provider: string | undefined,
  pair: string | undefined,
  windowHeld: ReadonlySet<string | undefined>,
  held: ReadonlySet<string | undefined>,
  pairs: ReadonlySet<string>,
): boolean {
  if (role === DIRECTOR_ROLE) return windowHeld.has(provider);
  return held.has(provider) || pairs.has(pair!);
}
