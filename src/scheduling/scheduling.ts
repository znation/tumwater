/** Run-scheduling POLICY, split out of orchestrator.ts (the poll-loop runtime that calls it):
 * pure decisions over a runner's state and the world — when a role may run, in what order
 * eligible roles take slots, and whether merged work or an open backlog defers idle
 * maintenance. No I/O, no process state: every function
 * takes plain data (a RoleRunner's observable fields, timestamps, commit subjects) so the
 * policy is unit-tested without running an orchestrator, and a future change to how runs are
 * driven (e.g. the merge queue's async merge, PLANS.md 3/5) reuses these decisions instead of
 * re-deriving them inside the poll loop. Dependency direction: orchestrator → scheduling; this
 * module only reads RoleRunner through its public fields and imports no runtime from it. */

import type { RoleRunner } from "../runner/runner.js";
import { freshlyWoken, hasOutstandingWork } from "../runner/runner-state.js";
import type { RunnerState, SkipReason } from "../runner/runner-state-types.js";
import { scheduleConfigForRole } from "../config/config-views.js";
import {
  BUGFIX_ROLE,
  DEFERRABLE_ROLES,
  DIRECTOR_ROLE,
  roleTier,
} from "../roles/roles.js";
import { baseRoleOf, runnerEnabled } from "../roles/runner-ids.js";
import { HOUR_MS } from "../text/datetime.js";
import { yieldMultiplierFor } from "./backoff.js";

/** Options that vary isEligible's gates without changing their shape. */
interface EligibilityOptions {
  /** Once mode (`tumwater run --once`): the min-run-interval clock is overridden — a
   * one-shot is an explicit demand for a round now, and without this a round started
   * shortly after a daemon run does nothing because every role's clock is still fresh.
   * The clock lives in two fields that must be overridden together: the gap check
   * (`lastRunEndedAt`) and `nextRunAt`, which scheduleAtMinInterval also writes after a
   * productive run. Error and idle backoff share `nextRunAt` with the clock, so the
   * override keys on `backoffSeconds === 0` — only scheduleAtMinInterval leaves it at
   * zero; every backoff ladder leaves it raised. Resume gating, `s.running`, and
   * per-role enablement are kept as-is. */
  once?: boolean;
  /** PLANS.md still has planning room (planBacklogFull false): while true, the plan role's
   * min-run gap is ZERO rather than its per-role default (3600 s), so a productive plan run
   * reruns on the next poll and an unproductive one drops to the idle backoff. Every other
   * role's gap is unchanged. */
  planBacklogOpen?: boolean;
  /** The role holds a kept merge pin a previous merge failed to land. Reaches only the
   * director arm: its next run is otherwise only ever an operator prompt, so a pin kept by a
   * non-terminal merge failure would never be retried. The run is due on `nextRunAt` (the
   * min-interval clock a `queued` outcome wrote), never earlier, so a persistently blocked
   * fast-forward cannot spin the merge queue. */
  leftoverPending?: boolean;
  /** The queued prompts are all self-requeued (skip.ts computes it, for every role): every
   * deliverable prompt in the queue was stamped at or before the run that just ended, so
   * honoring it immediately re-runs the same unfulfillable request back to back at the ~2 s
   * poll cadence (BUGS.md hot loop). Such an inbox is due only on the min-run-interval clock,
   * like the leftover-pinned arm. Reaches both arms: the director's (the 2026-11-19 2 s loop)
   * and every work role's (the 2026-11-23 relief_wait loop). A prompt an operator submitted
   * since the run ended (inboxSelfRequeued false) runs immediately, as before, and
   * `tumwater wake --role <id>` clears the clock for a prompt the operator wants now. */
  inboxSelfRequeued?: boolean;
  /** The director's own queued change is still draining: its merge pin is live under the
   * conflict cap and is the sha its last queued run stashed (skip.ts computes it). A run now
   * would be the promptless recovery run (runner-run.ts `recoveryOnly`): it declines the inbox
   * prompt, finds the pin `already_queued`, and ends `skipped` — so honoring the inbox only
   * spins one no-op run per min-run interval until the merge settles (2026-11-22: ~180 an hour
   * for 3 h behind the merge queue). The inbox is held instead; the merge outcome clears the
   * stash and the prompt runs on the next poll. Reaches only the director arm. */
  ownPinDraining?: boolean;
}

/** The decision one gate returns: run now — always carrying the due reason the admit tail
 * starts the run from — or hold with an optional reason/skip, or, for a gate that merely
 * declines to claim the slot, undefined so a later gate may admit the runner. Module-private:
 * isEligible's exported shape is this type. The union makes "a due verdict always has a
 * reason" a compile-time fact instead of a convention every gate must remember; the run:false
 * arm keeps the optional fields so callers can read them without narrowing first. */
type Eligibility =
  | { run: true; reason: string; skip?: SkipReason }
  | { run: false; reason?: string; skip?: SkipReason };

/** Can the runner start at all right now? A role disabled in tumwater.json stops running
 * immediately (live-reload; re-enabling resumes within one poll cycle because the runner and
 * its persisted state survive), and an already-running role is never eligible. Either way the
 * runner holds this poll — the single gate behind isEligible's two early returns. */
function blockedFromRunning(runner: RoleRunner, s: RunnerState): boolean {
  return !runnerEnabled(runner.config, runner.role) || s.running === true;
}

/** One arm of a gate that admits a demand on the min-run-interval clock: the demand is due
 * when its clock (`nextRunAt`) has elapsed, held until then. Only the admitted reason differs —
 * the director's self-requeued inbox, the leftover-pinned arm, and a cut-off resume all wait on
 * the same clock, so the one shape they share is named here rather than spelled at each site. */
function dueOnMinInterval(s: RunnerState, now: number, reason: string): Eligibility {
  return now >= s.nextRunAt ? { run: true, reason } : { run: false };
}

/** The director carries the user's own requests: no min-gap, no backoff — a queued prompt
 * runs as soon as the previous one finishes. Reaches either arm and always resolves. */
function directorGate(s: RunnerState, now: number, inboxCount: number, opts: EligibilityOptions): Eligibility {
  if (inboxCount > 0) {
    // The run could only skip while its own change drains (ownPinDraining): hold the inbox.
    if (opts.ownPinDraining) return { run: false };
    // A prompt the director re-queued for itself at the end of the run that just ended (every
    // deliverable prompt stamped at or before lastRunEndedAt, inboxSelfRequeued) is not fresh
    // demand: honoring it immediately re-runs the same unfulfillable request back to back at
    // the ~2 s poll cadence (BUGS.md hot loop). Such an inbox is due only on the min-run-
    // interval clock, like the leftover-pinned arm. A prompt an operator submitted since the
    // run ended (inboxSelfRequeued false) runs immediately, as before.
    if (opts.inboxSelfRequeued) return dueOnMinInterval(s, now, "inbox");
    return { run: true, reason: "inbox" };
  }
  if (opts.leftoverPending) return dueOnMinInterval(s, now, "leftover");
  return { run: false };
}

/** An interrupted run (graceful abort or crash) resumes promptly on restart; nextRunAt still
 * gates cut-off resumes, which deliberately wait one interval. A queued prompt never preempts
 * this gate. Resolves only when a resume is pending, else undefined. */
function resumeGate(s: RunnerState, now: number): Eligibility | undefined {
  if (s.resumePending) {
    return dueOnMinInterval(s, now, "resume");
  }
  return undefined;
}

/** A queued per-role prompt is due on its own existence, exactly like the director's inbox: no
 * min-gap, no backoff, no scheduled clock. The queue is the durable record of the demand —
 * except when the queue holds only the run's own re-queue (inboxSelfRequeued), which is due
 * only on the min-run-interval clock, exactly as in the director arm. */
function inboxGate(s: RunnerState, now: number, inboxCount: number, opts: EligibilityOptions): Eligibility | undefined {
  if (inboxCount <= 0) return undefined;
  if (opts.inboxSelfRequeued) return dueOnMinInterval(s, now, "inbox");
  return { run: true, reason: "inbox" };
}

/** The per-role interval (a slow clock) gates scheduled runs and "main moved" early wakes.
 * Yield scaling multiplies the gap; an operator wake overrides it. Resolves with the hold when
 * the runner is inside the (possibly stretched) gap, else undefined. */
function gapGate(runner: RoleRunner, s: RunnerState, now: number, opts: EligibilityOptions): Eligibility | undefined {
  const mult = yieldMultiplierFor(runner.state);
  const minGapSeconds = scheduleConfigForRole(
    runner.config,
    runner.role,
    opts.planBacklogOpen === true,
  ).minRunIntervalSeconds;
  const minGap = opts.once ? 0 : minGapSeconds * 1000 * mult;
  const sinceLast = now - (s.lastRunEndedAt ?? 0);
  const woken = freshlyWoken(s);
  if (sinceLast < minGap && !woken) {
    return mult > 1 ? { run: false, skip: "yield-gap" } : { run: false };
  }
  return undefined;
}

/** The scheduled clock, then the "main moved" wake. Once mode overrides the clock when
 * backoffSeconds is 0 (a productive run scheduled it); a raised backoff honors the deadline.
 * Resolves only once a scheduled reason applies, else undefined. */
function scheduledGate(s: RunnerState, now: number, mainHead: string, opts: EligibilityOptions): Eligibility | undefined {
  if (now >= s.nextRunAt || (opts.once && s.backoffSeconds === 0)) {
    return { run: true, reason: s.runs === 0 ? "startup" : "scheduled" };
  }
  if (s.lastMainHead && mainHead && mainHead !== s.lastMainHead) {
    return { run: true, reason: "main moved" };
  }
  return undefined;
}

/** Should this role run now? `inboxCount` is the calling role's own queued-prompt count
 * (the director's queue for the director, the per-role queue for everyone else) — see the
 * inbox check below. Exported for tests. */
export function isEligible(
  runner: RoleRunner,
  now: number,
  mainHead: string,
  inboxCount: number,
  opts: EligibilityOptions = {},
): Eligibility {
  const s = runner.state;
  if (blockedFromRunning(runner, s)) return { run: false };
  if (runner.role === DIRECTOR_ROLE) return directorGate(s, now, inboxCount, opts);
  return (
    resumeGate(s, now) ??
    inboxGate(s, now, inboxCount, opts) ??
    gapGate(runner, s, now, opts) ??
    scheduledGate(s, now, mainHead, opts) ??
    { run: false }
  );
}

/** Fair scheduling order for one poll's eligible roles: the director always leads (it runs
 * the user's prompts), then the work tier (feature/bugfix/plan) before maintenance — a long-idle
 * feature takes a slot over a just-run steward, because shipping work is what the
 * team exists to do — and within a tier the role that ran longest ago first, so roles alternate
 * instead of the same ones re-claiming freed slots. Never-run roles tie at zero and the stable
 * sort keeps them in role-catalog (priority) order. */
export function fairOrder(runners: RoleRunner[]): RoleRunner[] {
  return [...runners].sort((a, b) => {
    if ((a.role === DIRECTOR_ROLE) !== (b.role === DIRECTOR_ROLE)) {
      return a.role === DIRECTOR_ROLE ? -1 : 1;
    }
    const tier = roleTier(a.role) - roleTier(b.role);
    if (tier !== 0) return tier;
    return (a.state.lastRunEndedAt ?? 0) - (b.state.lastRunEndedAt ?? 0);
  });
}

/** Did work merge on main since a head? (Need-based prioritization, PLANS.md "Prioritize loops
 * by need".) A commit counts when its subject starts with `tumwater(feature):`,
 * `tumwater(bugfix):`, `tumwater(director):`, or `tumwater(operator):` — the harness stamps
 * that prefix itself (buildCommitMessage), so attribution needs no new metadata; a director
 * commit is user-directed work, and after a pure-director burst the maintenance roles must
 * resync. Or the subject carries no `tumwater(` prefix at all: a human commit, where the world
 * changed in a way the team cannot generate itself. An operator commit (the stamp the CLI
 * and dashboard backlog/brief edits write) is the human's own change made through tumwater, so
 * it counts like an unstamped human commit. Every other role's merge is markdown or hygiene;
 * waking maintenance roles on it is exactly what the need-based deferral removes.
 */
export function workMerged(subjects: string[]): boolean {
  return subjects.some(
    (subject) => /^tumwater\((feature|bugfix|director|operator)\):/.test(subject) || !subject.startsWith("tumwater("),
  );
}

/** How long a due maintenance run may stay deferred before it is forced to run anyway. The
 * deferral predicate keys off `lastResult`, which only a completed run updates, so without a
 * bound an open backlog (permanently true for a healthy project) plus one `no_change` run
 * defers a role forever — the predicate's precondition is frozen by its own effect. This cap
 * breaks that latch: a deferred role runs at least once per window, which refreshes
 * `lastResult` and lets the next deferral episode start. Three hours is a compromise between
 * the backlog-aware intent (queued feature/bugfix work outranks idle maintenance) and
 * liveness (five roles had been off for days; BUGS.md 2026-09-17). */
export const DEFER_MAX_MS = 3 * HOUR_MS;

/** Has a due run been deferred past DEFER_MAX_MS? `nextRunAt` is the reference: a deferred
 * run leaves it untouched, so `now - nextRunAt` measures how long the run has been waiting
 * past its scheduled time, survives an orchestrator restart (it is persisted state), and does
 * not fire for a `main moved` wake that arrives before the role's own clock (nextRunAt is
 * still in the future). A never-scheduled role (nextRunAt 0) is never expired. */
function deferralExpired(s: RunnerState, now: number): boolean {
  return s.nextRunAt > 0 && now - s.nextRunAt >= DEFER_MAX_MS;
}

/** Should a due maintenance run be deferred? (Need-based prioritization.) All must hold: the
 * role is one of the ten deferrable built-ins — other work roles and unknown/custom never
 * defer, the harness cannot judge what an arbitrary custom role needs; its last run did
 * nothing; it has seen main before (a never-ran role always runs its first run); either
 * the backlog is open — PLANS.md `## Planned` or BUGS.md `## Open` non-empty, so queued
 * feature/bugfix work outranks idle maintenance regardless of what merged — or no
 * feature/bugfix/director/operator/human commit merged since that head; and the deferral has not
 * outlasted DEFER_MAX_MS. Only `no_change` defers: every other outcome carries pending
 * business (retry an error, address recorded review-rejection reasons, recover a merge
 * failure) that must not stall until unrelated work merges. Nor does a role that owes
 * follow-up (hasOutstandingWork: a revision or a resume) defer, whatever its last run ended:
 * a rejection that settles while a no-change run is still in flight records its revision
 * beside that run's `no_change`, and the fix run must not wait for unrelated work to merge
 * (planDeferral's same exemption). A blocked backlog keeps maintenance
 * deferred until the cap, then a forced run resets the episode; clearing or revising the entry
 * lifts it on the next poll. A fresh operator wake overrides all of it: `wokenAt` newer than
 * the gap window's opening run (the same demand predicate isEligible's min-gap exemption keys
 * on) is an explicit "try again now", not idle maintenance — the demand runs even with the
 * backlog open, and a wake older than the last run's end was already consumed by the run that
 * ran after it.
 *
 * `bugfix` is the one work role that can defer: while BUGS.md `## Open` is empty (`openBugsNow`
 * false) it has no assigned work and behaves as a search role, so it schedules like a
 * maintenance role — same predicate, including the wake override and the DEFER_MAX_MS cap —
 * except the backlog-open clause is dropped: its backlog is empty by precondition, so it defers
 * only while no feature/bugfix/director/operator/human commit merged since its last run (a feature
 * merge is exactly the kind of change that creates bugs, so it wakes the search). With one or
 * more open bugs it never defers here; pollRunnerReasons stands it down while all of them are
 * held (refused, needs-review, blocked).
 */
/** Which clause deferred a due run: the open feature/bugfix backlog ("backlog"), or no
 * feature/bugfix/director/operator/human commit having merged since its last no-change run
 * ("no-work"). The `tick_deferred` event carries it, so the feed and the failure digest name
 * the clause that actually held the role back instead of spelling the no-work case over a
 * need-based deferral. */
export type DeferReason = "backlog" | "no-work" | "plans-full";

/** The plan role's own deferral: a due run (no fresh wake, nothing outstanding, main seen
 * before, inside DEFER_MAX_MS) while PLANS.md already holds its eligible-plan target
 * (planBacklogFull). `lastResult` does not matter: the charter would stop either way. */
function planDeferral(s: RunnerState, planBacklogFull: boolean, now: number): DeferReason | null {
  const woken = freshlyWoken(s);
  return planBacklogFull &&
    !woken &&
    !hasOutstandingWork(s) &&
    s.lastMainHead !== "" &&
    !deferralExpired(s, now)
    ? "plans-full"
    : null;
}

/** The deferral verdict as its clause, or null when the run is admitted. The one home of the
 * predicate (deferRun is this function's null test) and of the clause order: a deferrable
 * maintenance role with the backlog open reports "backlog" even when work also merged — the
 * backlog clause stands in for the merge verdict, which the caller short-circuits — while the
 * bugfix-in-search-mode branch ignores the backlog and reports "no-work". */
export function deferRunReason(
  s: RunnerState,
  role: string,
  workMergedSinceLast: boolean,
  workBacklogOpen: boolean,
  openBugsNow: boolean,
  now: number,
  planBacklogFull = false,
): DeferReason | null {
  const base = baseRoleOf(role);
  if (base === "plan") return planDeferral(s, planBacklogFull, now);
  const searchBugfix = base === BUGFIX_ROLE && !openBugsNow;
  const due =
    !freshlyWoken(s) &&
    (DEFERRABLE_ROLES.has(base) || searchBugfix) &&
    s.lastResult === "no_change" &&
    !hasOutstandingWork(s) &&
    s.lastMainHead !== "" &&
    !deferralExpired(s, now);
  if (!due) return null;
  if (!searchBugfix && workBacklogOpen) return "backlog";
  return workMergedSinceLast ? null : "no-work";
}

/** The boolean projection of deferRunReason: does this due maintenance run defer? */
export function deferRun(
  s: RunnerState,
  role: string,
  workMergedSinceLast: boolean,
  workBacklogOpen: boolean,
  openBugsNow: boolean,
  now: number,
): boolean {
  return deferRunReason(s, role, workMergedSinceLast, workBacklogOpen, openBugsNow, now) !== null;
}
