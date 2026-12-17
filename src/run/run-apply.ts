import type { TumwaterConfig } from "../config/config-schema.js";
import type { MergeEntry } from "../merge/merge-queue.js";
import { conflictAttempts, hasOutstandingWork } from "../runner/runner-state.js";
import { addTo } from "../collections.js";
import type { RunnerState } from "../runner/runner-state-types.js";
import { DIRECTOR_ROLE, OBSERVER_ROLES } from "../roles/roles.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import {
  ERROR_BACKOFF,
  pushYieldOutcome,
  scheduleAtMinInterval,
  scheduleBackoff,
  scheduleResetToMinInterval,
} from "../scheduling/backoff.js";
import type { RunOutcome, RunResult } from "./run-outcome.js";
import { firstReason } from "../text/phrases.js";

/** The state machine that applies a finished run or merge to the role's state: the
 * outcome application (applyRunOutcome — which outcomes count which streaks, when a
 * cut-off or quiet-killed session resumes and when it is abandoned), its merge sibling
 * (applyMergeOutcome), the error-streak thresholds, the resume limits, and the
 * review-verdict record the next run's prompt reads. Split out of run-outcome.ts — which
 * keeps the RunResult/RunOutcome vocabulary the dashboards and call sites share — because
 * "what an outcome is" and "what applying it records" are different concerns that happen to
 * touch the same RunnerState object. The role's CLOCK side of the same policy — the wake
 * semantics, the backoff ladders, the yield-scaled clock — lives next door in backoff.ts,
 * which this module drives. No I/O here: the outcome appliers mutate the caller's state in
 * place (the caller's object is authoritative across an in-flight run and saves it itself),
 * while the streak/resume predicates and the threshold constants are pure, so the policy is
 * unit-testable without touching a disk. */
export function recordReview(s: RunnerState, verdict: string, reasons: string[], head?: string): void {
  s.lastReview = { verdict, reasons, ...(head === undefined ? {} : { head }), at: Date.now() };
}

/** Drop a stale review rejection once the change it objected to is superseded (BUGS.md
 * 2026-10-07): the review-exempt and refusal-note merges record no new verdict, so a reject
 * would otherwise ride every later run prompt as if it were the role's last review outcome.
 * Called from the points a change merges (`applyMergeOutcome`'s changed branch and
 * `handleRefusal`'s note merge), never while a revision is still owed: a merge that leaves
 * `state.revision` set — a per-role user-request run did not apply the rejected change — did
 * not resolve it, and its next revision run still needs the objections (runner-run.ts's revision
 * note). A model-reviewed merge already overwrote `lastReview` with its approve; this only
 * clears a standing `reject`. */
export function clearSupersededRejection(s: RunnerState): void {
  if (s.revision === undefined && (s.lastReview?.verdict === "reject" || s.lastReview?.verdict === "reverted")) s.lastReview = undefined;
}

/** Consecutive failed runs after which the role raises a harness warning and its state
 * cell reads "failing" (BUGS.md 2026-09-15: every role failing identically looked like a
 * quiet team). Small on purpose — at 3 the error ladder has already doubled twice and
 * the failure is clearly not transient. */
export const ERROR_STREAK_WARN = 3;

/** Whether a role's consecutive-error count is at or past the warn bar (ERROR_STREAK_WARN) —
 * the "failing" predicate onErrorStreak (below) composes with the quiet-kill threshold for the
 * status phase cell, both dashboards, and the status poll's slot-demand read, and the doctor's
 * error-streaks check (doctor-holds.ts) tests directly, so the threshold comparison cannot
 * drift between them. The
 * `=== ERROR_STREAK_WARN` crossing edges (run-finalize.ts, merge-slot.ts) are a different
 * comparison (the single run that reached the bar, not the at-or-past state) and stay
 * inline. */
export function errorStreakAtWarn(s: Pick<RunnerState, "consecutiveErrors">): boolean {
  return (s.consecutiveErrors ?? 0) >= ERROR_STREAK_WARN;
}

/** Consecutive failed runs after which the error-streak circuit breaker (src/gates/streak-gates.ts)
 * auto-pauses the role through the per-role pause marker — the same act-on-it escalation the
 * budget gate and the pause gates perform, applied to a role failing on its own cause. Ten,
 * not the warn bar: at 3 the failure is diagnosed but possibly transient, and by run 4 the
 * error ladder has already doubled to its 10-minute rung, so 10 consecutive failures is 45+
 * minutes of a role failing on the slowest rung — long enough to ride out genuine transience,
 * short enough to stop the burn well before an all-day failure. One sensible default, no knob. */
export const ERROR_STREAK_BREAKER = 10;

/** Resumes granted to one context-ceiling cut-off streak before the role stops resuming the
 * task and falls back to a fresh run: a task that outruns the ceiling on every attempt (even
 * from a freshly compacted context) is too big to converge, and each cycle costs an hour-plus
 * of model time on local hardware. The streak itself keeps counting (RunnerState.cutOffStreak)
 * so one warning per episode can be raised (run-finalize.ts) and the resting cell can read
 * ` · cut off ×N` (status-model.ts rolePhase). */
export const CUT_OFF_RESUME_LIMIT = 3;

/** The bar the status cell and the doctor's `cut-off streaks` row share: two or more consecutive
 * cut-off runs is a pattern; one is ordinary. One sensible default, no knob. */
export const CUT_OFF_STREAK_WARN = 2;

/** The bar the doctor's `self-check reverts` row shares: two or more consecutive reverted runs
 * is a pattern; one is ordinary — the same "two is a pattern, one is ordinary" rationale as
 * CUT_OFF_STREAK_WARN. One sensible default, no knob. */
export const REVERTED_STREAK_WARN = 2;

/** The bar the resting cell's ` · high friction ×N` suffix shares: two or more consecutive
 * high-friction runs is an episode; one is ordinary — the same "two is a pattern, one is
 * ordinary" rationale as CUT_OFF_STREAK_WARN. The status cell is the shared home: unlike the
 * cut-off and reverted streaks it carries no resume-limit or breaker action, and the day
 * report's per-role ranking ("High-friction runs by role") is its doctor-side surface — no
 * doctor twin row. One sensible default, no knob. */
export const FRICTION_STREAK_WARN = 2;

/** Resumes granted to one quiet-kill streak before the role abandons the starved pi session
 * and takes a fresh run on the idle ladder. A session the backend defers past the quiet
 * watchdog every attempt would otherwise re-send the same input immediately and forever,
 * burning an hour of slot time per retry with no output (BUGS.md 2026-09-18: 41 quiet kills
 * consumed 44% of the team over two days). Mirrors CUT_OFF_RESUME_LIMIT; the streak itself
 * keeps counting (RunnerState.quietKillStreak) so one warning per episode can be raised. */
export const QUIET_KILL_RESUME_LIMIT = 3;

/** One role's failure-streak tell: an error streak at the warning threshold, or a quiet-kill
 * streak at the give-up threshold (QUIET_KILL_RESUME_LIMIT) — the exact condition heldPhase
 * (status-model.ts) renders as "failing". Split out so the team alert (team-alert-status.ts),
 * both dashboards (status-payload.ts, status-render.ts), and the status poll's surplus-runner
 * filter (status-roles.ts) key their red "failing run after run" banner on the streak itself
 * rather than on the rendered phase: an in-flight run hides the streak behind a
 * `working`/`merge` label, but the alert must stay up while the role's next run is in flight
 * and clear only when the streak resets (BUGS.md 2026-10-14). */
export function onErrorStreak(s: Pick<RunnerState, "consecutiveErrors" | "lastResult" | "quietKillStreak">): boolean {
  return (
    errorStreakAtWarn(s) ||
    (s.lastResult === "quiet_killed" && (s.quietKillStreak ?? 0) >= QUIET_KILL_RESUME_LIMIT)
  );
}

/** Bump a streak counter to `current + 1` when `hit`, and reset it to 0 otherwise — the one
 * home of the shared streak shape in applyRunOutcome (cut-off, quiet-kill, no-change, skipped,
 * self-check-reverted and high-friction), so each counts identically. (The consecutive-error streak
 * does NOT share it: it resumes from a `queued`-ended run rather than resetting, so it
 * keeps its own longer arm.) */
function bumpOrResetStreak(current: number | undefined, hit: boolean | undefined): number {
  return hit ? (current ?? 0) + 1 : 0;
}

/** Record a finished run on the role's state and schedule its next run from the outcome.
 * Split out of RoleRunner.run() (runner.ts) so the scheduling policy — which outcomes retry
 * promptly, which back off and on which ladder, how cut-off resumes are bounded — sits with
 * the other scheduling helpers here instead of inline in the run lifecycle. Mutates `s` in place:
 * the caller's state object is authoritative across an in-flight run (see resetCounters).
 * `cfg` is the role-resolved config (configForRole): its minRunIntervalSeconds carries any
 * per-role slow clock, and idleBackoff passes through it unchanged from the top level. */
export function applyRunOutcome(
  s: RunnerState,
  cfg: TumwaterConfig,
  role: string,
  outcome: RunOutcome,
): void {
  s.running = false;
  s.parkedSince = undefined;
  // A review run is not an authoring outcome (plans/review-as-run.md part 2a): the review
  // neither pushes back the role's next authoring run nor reads as one — lastRunEndedAt,
  // every streak, the yield ring, lastResult and lastSummary keep their authoring values,
  // and no schedule helper runs (the next authoring run stays on the clock it was on).
  // The review-run markers clear here, aborted included: the run is over. An authoring
  // outcome in the same state still updates every field below.
  if (outcome.reviewCommit !== undefined) {
    s.phase = undefined;
    s.reviewing = undefined;
    return;
  }
  applyRunStreaks(s, outcome);
  recordCompletedOutcome(s, outcome);
  scheduleRunAfterOutcome(s, cfg, role, outcome);
  clearSpentConflictHandback(s, outcome);
}

/** Fold the finished run's outcome onto the role's streak counters and yield ring — the
 * cut-off, error, quiet-kill and no-change streaks, plus the yield ring's record of the
 * result. Each streak's arm answers "which outcomes grow which streak?" by its condition
 * alone (split out of applyRunOutcome's body). */
function applyRunStreaks(s: RunnerState, outcome: RunOutcome): void {
  // The cut-off streak counts EVERY consecutive run truncated at the context ceiling, past the
  // resume limit too: the next fresh run's prompt names how many attempts the window has eaten
  // (buildCutOffNote), so the count must not freeze at the limit. Any other outcome resets it.
  s.cutOffStreak = bumpOrResetStreak(s.cutOffStreak, outcome.cutOff);
  // A reverted run is also a `no_change`, but only the discarded-work subset grows this count.
  s.revertedStreak = bumpOrResetStreak(s.revertedStreak, outcome.selfCheckReverted === true);
  // The friction streak counts consecutive high-friction runs (the flag run-stage.ts's
  // frictionSnapshot sets past BOTH thrash thresholds — authoring turns and wall clock). The
  // flag is true-only on the outcome whatever the run's result, so any other outcome resets it,
  // the cut-off arm's shape; a friction run that ends `changed` grows it, unlike noChangeStreak,
  // which only a `no_change` result grows. Observational only — the resting cell's
  // ` · high friction ×N` suffix (status-model.ts rolePhase) is its live surface, and nothing
  // warns off it.
  s.frictionStreak = bumpOrResetStreak(s.frictionStreak, outcome.highFriction === true);
  // The error streak counts consecutive failed runs; any other result resets it
  // (BUGS.md 2026-09-15: 44 identical failures raised no alarm). A run whose leftover
  // recovery re-pinned a pin its last merge failed counts too, even though the run
  // itself ends `queued` (outcome.recoveryFailure): a dead reviewer backend would otherwise
  // reset the streak every run and never raise the alarm (BUGS.md 2026-09-21).
  // run-finalize.ts emits one warning when the streak crosses ERROR_STREAK_WARN — once per
  // episode, since the reset re-arms it — and the dashboards read "failing" from the same field.
  // A plain `queued` run is not yet a verdict about anything: it committed and enqueued, and
  // its MERGE resolves the streak — applyMergeOutcome resets it when the change merges and
  // counts a review rejection into it (BUGS.md 2026-09-30: review-rejected authoring, the
  // digest's #1 loss cause, fell straight through — the run's `queued` reset and the merge's
  // `rejected` increment met nowhere, so the streak read 0 through the whole episode and the
  // re-author ran at min interval, warning-free and pause-proof). Resetting here would pin a
  // rejection streak at 1 forever, since every authoring run in a rejection episode ends
  // `queued` before its merge is decided.
  const failed = outcome.result === "error" || outcome.recoveryFailure !== undefined;
  if (failed) addTo(s, "consecutiveErrors", 1);
  else if (outcome.result !== "queued") s.consecutiveErrors = 0;
  // The quiet-kill streak counts consecutive watchdog kills; any other result resets it.
  // run-finalize.ts warns once when it crosses QUIET_KILL_RESUME_LIMIT, and the branch below uses
  // it to bound how many times a starved session is resumed (BUGS.md 2026-09-18).
  s.quietKillStreak = bumpOrResetStreak(s.quietKillStreak, outcome.result === "quiet_killed");
  // The no-change streak counts consecutive completed runs that ended `no_change` (the
  // resting state cell's ` · no change ×N` suffix — status-model.ts rolePhase). Any other
  // completed result resets it, so a role that merges between no-ops never shows a stale
  // streak. Every completed result reaches this block (run-finalize.ts calls
  // applyRunOutcome for every outcome), so `changed`/`queued`/`error`/`aborted`/
  // `quiet_killed`/`user_aborted` all reset it and only a `no_change` run grows it.
  // Observational only — never warns, unlike the error/quiet-kill streaks: a legitimately
  // idle maintenance role with an empty backlog can hold a long streak and that is expected.
  s.noChangeStreak = bumpOrResetStreak(s.noChangeStreak, outcome.result === "no_change");
  // The skip streak counts consecutive runs that DECLINED to run (`skipped`: nothing worth
  // doing, a deliberate deferral, a skip gate). The skipped arm's clock escalates on the shared
  // backoff ladder (scheduleSkippedOutcome), not off this count; any completed result other than
  // `skipped` resets it, so the count still lines up with the ladder's reset arms. Observational
  // like noChangeStreak: nothing warns off it, since a legitimately empty backlog makes skipping
  // expected.
  s.skippedStreak = bumpOrResetStreak(s.skippedStreak, outcome.result === "skipped");
  // The yield ring records the result beside the streaks: a merge or a counted empty
  // stretches the role's min-run gap (yieldMultiplier, read by isEligible), an error-class
  // result is skipped entirely — no evidence either way (yield-scaled clocks, PLANS.md).
  pushYieldOutcome(s, outcome.result);
}

/** Record the completed result beside its summary (or stash a queued change's summary for
 * applyMergeOutcome to pair with the merge's result), and clear the review phase — the
 * "what does a completed run record beside its summary?" half of applyRunOutcome (split out
 * of its body; the phase-clear and the summary-pair rules are the two jobs this stage does). */
function recordCompletedOutcome(s: RunnerState, outcome: RunOutcome): void {
  // The review gate persists phase="review" around its run so a dashboard mid-review shows
  // "reviewing". A completed run clears it so the label never lingers — except an aborted
  // one: there the interruption hit mid-review, and the next launch must recover (and
  // re-review) the committed work fresh instead of resuming an author session whose task is
  // already committed.
  if (outcome.result !== "aborted") s.phase = undefined;
  s.lastRunEndedAt = Date.now();
  // `lastResult`/`lastSummary` are the last COMPLETED result, the pair the dashboards' "last
  // result" cell renders, and they must describe ONE run: a completed outcome without a
  // summary CLEARS `lastSummary`, so a summary-less result never renders beside another
  // run's work description (BUGS.md 2026-09-30: a no_change run read "No change — Implement
  // the … plan" beside work that had merged, because the prior summary was retained).
  // A `queued` run is not a completed result: its change is committed but in flight —
  // the state column shows that (`merge <elapsed>`, the merge-queue badge) — so the pair
  // keeps the prior outcome WITH its own summary while the change waits (BUGS.md 2026-09-23),
  // and the run's summary is stashed under the pinned sha for applyMergeOutcome to pair with
  // the merge's result. The stash outlives the role's later runs (no merge interlock: the role
  // keeps running while its change waits) and only a merge outcome clears it: leftover recovery
  // reads it to tell the role's own waiting pin from leftover work (BUGS.md 2026-11-15
  // recovery-spin). A held run (heldOnBranch) pinned nothing, so its commit never replaces the
  // stash of the pin that is waiting. Every reader matches the stash by sha, so a stash whose
  // pin went away without a merge outcome (dropped, discarded) is inert.
  if (outcome.result === "queued") {
    if (!outcome.heldOnBranch) {
      s.queuedSummary =
        outcome.commit && outcome.summary ? { sha: outcome.commit, summary: outcome.summary } : undefined;
    }
  } else {
    s.lastResult = outcome.result;
    s.lastSummary = outcome.summary; // a summary-less outcome wipes the prior run's text
  }
}

/** True when a quiet-killed role still has resume attempts left: the streak bounds how many times
 * a starved session is resumed, and director runs never resume. */
function canResumeQuietKill(s: RunnerState, role: string): boolean {
  return role !== DIRECTOR_ROLE && (s.quietKillStreak ?? 0) <= QUIET_KILL_RESUME_LIMIT;
}

/** True when a cut-off run should resume its compacted session: not a director, and the cut-off
 * streak is still within CUT_OFF_RESUME_LIMIT. */
function canResumeCutOff(s: RunnerState, role: string, outcome: RunOutcome): boolean {
  return Boolean(outcome.cutOff) && role !== DIRECTOR_ROLE && (s.cutOffStreak ?? 0) <= CUT_OFF_RESUME_LIMIT;
}

/** Schedule the role's next run from the finished run's outcome — which outcomes resume and
 * which back off: the changed/queued minimum-interval arm, the rejected minimum-interval retry
 * and the skipped idle-ladder arm, the aborted and quiet-killed resumes (and their bounds), the
 * rate-limit and error backoffs, the cut-off resume ladder, and the observer and idle ladders
 * (split out of applyRunOutcome's body; its ten-armed chain is the stage this helper holds
 * whole). */
function scheduleRunAfterOutcome(s: RunnerState, cfg: TumwaterConfig, role: string, outcome: RunOutcome): void {
  if (outcome.result === "changed" || outcome.result === "queued") scheduleCompletedOutcome(s, cfg, outcome);
  else if (outcome.result === "rejected") scheduleRejectedOutcome(s, cfg);
  else if (outcome.result === "skipped") scheduleSkippedOutcome(s, cfg, role);
  else if (outcome.result === "aborted") scheduleAbortedOutcome(s, role, outcome);
  else if (outcome.result === "quiet_killed") scheduleQuietKilledOutcome(s, cfg, role, outcome);
  else if (outcome.result === "user_aborted") scheduleUserAbortedOutcome(s, cfg);
  else if (outcome.result === "error") scheduleErrorOutcome(s, role, outcome);
  else if (canResumeCutOff(s, role, outcome)) scheduleCutOffOutcome(s, cfg);
  else if (OBSERVER_ROLES.has(baseRoleOf(role))) scheduleObserverOutcome(s, cfg);
  else scheduleIdleOutcome(s, cfg);
}

/** Schedule a role that just committed or enqueued new work — the "changed"/"queued" arm:
 * a change is the least idle outcome, so the role runs again at the minimum interval with its
 * backoff ladder reset (the commit count itself waits for the merge; see applyMergeOutcome). */
function scheduleCompletedOutcome(s: RunnerState, cfg: TumwaterConfig, outcome: RunOutcome): void {
  // "queued" schedules exactly like "changed" — the run committed and enqueued — but the
  // commit count waits for the merge: `commits` keeps meaning "merged to main", and
  // applyMergeOutcome increments it when the change actually merges. The phase-clear above
  // (`result !== "aborted"`) covers both.
  if (outcome.result === "changed") s.commits += 1;
  // The role committed new work, so the note about its discarded change has been delivered.
  s.conflictDiscard = undefined;
  scheduleResetToMinInterval(s, cfg);
}

/** Schedule a role whose change the review gate rejected — the "rejected" arm: address the
 * recorded reasons on the next eligible run, promptly, without counting a commit. */
function scheduleRejectedOutcome(s: RunnerState, cfg: TumwaterConfig): void {
  // The reviewer objected and the gate already reset the branch: the author should address
  // the recorded reasons on its next eligible run, not sleep through them — schedule like
  // a change without counting a commit (nothing merged).
  scheduleResetToMinInterval(s, cfg);
}

/** Schedule a role whose run was skipped — the "skipped" arm: a role that declines to run
 * climbs the idle ladder like any other unproductive outcome, so consecutive skips never push
 * it past `cfg.idleBackoff.maxSeconds`; the director stays on the minimum interval. */
function scheduleSkippedOutcome(s: RunnerState, cfg: TumwaterConfig, role: string): void {
  // The director runs on inbox demand: an operator prompt is the only thing that starts it, and
  // isEligible's director arm admits a fresh prompt without consulting nextRunAt. It still
  // stays on the minimum interval on purpose: escalating a skipping director's clock would park
  // a queued operator request behind an idle backoff of up to an hour (the skip itself proves
  // nothing about demand — an empty inbox skips, and so does a prompt the director re-queued).
  if (role === DIRECTOR_ROLE) {
    scheduleAtMinInterval(s, cfg);
    return;
  }
  // Every other role: a skip is an unproductive run, so it escalates on the idle ladder the
  // idle arm uses — capped at idleBackoff.maxSeconds by nextBackoffSeconds, so a role
  // permanently unable to act sleeps at most its idle ceiling instead of paying the fixed
  // per-role minimum every time it is woken (BUGS.md 2026-11-23).
  scheduleBackoff(s, cfg.idleBackoff);
}

/** Schedule a role whose run was aborted mid-flight — the "aborted" arm: a shutdown is not a
 * verdict about the project, so non-director roles resume their session promptly (a director
 * re-queues its user prompt, which runs fresh). */
function scheduleAbortedOutcome(s: RunnerState, role: string, outcome: RunOutcome): void {
  // Shutdown, not a verdict about the project: resume promptly on restart. The pi
  // session and the worktree's uncommitted edits were left in place, so the next run
  // picks up exactly where this one was interrupted (director runs instead re-queue
  // their user prompt, which runs fresh).
  if (role !== DIRECTOR_ROLE) {
    s.resumePending = true;
    // A budget handback names its own cause (the bridge prompt must say the model moved,
    // not that the harness restarted); a plain shutdown's stays derived.
    if (outcome.resumeCause) s.resumeCause = outcome.resumeCause;
  }
  s.nextRunAt = Date.now();
}

/** Schedule a role the quiet watchdog killed — the "quiet_killed" arm: resume the intact
 * session within QUIET_KILL_RESUME_LIMIT, abandon it past the limit (fresh run on the idle
 * ladder), and never resume a director. The arm names the cause: "hung-tool" (the default) for
 * a total-silence kill, "stalled-tool" for the per-call stall-kill that stopped one hung call
 * while the run was otherwise progressing (PLANS.md 2026-11-11); the bridge prompt tells the
 * resumed session which it was, so a repeatedly-re-hanging call is bounded by the same streak
 * as any quiet kill — past the limit the session is abandoned to a fresh run rather than
 * starving the slot again. */
function scheduleQuietKilledOutcome(s: RunnerState, cfg: TumwaterConfig, role: string, outcome: RunOutcome): void {
  // A hung tool call, not an idle verdict or a shutdown: the kill left the pi session and
  // the worktree's uncommitted edits intact, so resume them promptly like an interruption.
  // The cause is named in state so the bridge prompt tells the resumed session its run died
  // on a stalled tool call (director runs never resume — their prompt was re-queued fresh).
  // Bounded like a cut-off streak: past QUIET_KILL_RESUME_LIMIT the session is
  // abandoned — the backend has refused to schedule it every attempt, so re-sending it only
  // starves the slot again — and the role takes a fresh run on the idle ladder instead
  // (BUGS.md 2026-09-18).
  if (canResumeQuietKill(s, role)) {
    s.resumePending = true;
    s.resumeCause = outcome.resumeCause ?? "hung-tool";
    s.nextRunAt = Date.now();
  } else if (role !== DIRECTOR_ROLE) {
    s.resumePending = false;
    s.resumeCause = undefined;
    scheduleBackoff(s, cfg.idleBackoff);
  } else {
    s.nextRunAt = Date.now();
  }
}

/** Schedule a role the operator deliberately stopped — the "user_aborted" arm: the worktree
 * was already reset and the director prompt dropped, so back off like an unproductive run. */
function scheduleUserAbortedOutcome(s: RunnerState, cfg: TumwaterConfig): void {
  // A deliberate stop, not an interruption: the worktree was already reset to main and a
  // director prompt deliberately dropped, so there is nothing to resume — schedule like an
  // unproductive run (idle backoff) instead of resuming promptly. phase is cleared by the
  // `result !== "aborted"` check above.
  scheduleBackoff(s, cfg.idleBackoff);
}

/** Schedule a role whose run failed — the "error" arm: retry on the short error ladder, and
 * hold the run on the team's subscription hold when the failure was a usage-window rate limit
 * (the kept session resumes when the hold lifts, instead of retrying in-place). */
function scheduleErrorOutcome(s: RunnerState, role: string, outcome: RunOutcome): void {
  // A failed run, not an idle verdict: it often never reached the model, so it retries on
  // the short error ladder (capped in minutes) instead of the idle ladder, whose cap prices
  // hour-long model runs. backoffSeconds is shared: each ladder advances from the current
  // value, so an error streak capped at the error ceiling never sleeps LESS than the role
  // already was sleeping, and the idle ladder picks up from there if the failures stop.
  // A subscription claude usage-window rejection is a transient hold, not a failure of the
  // session: the team hold keeps runs from starting until `resetsAt` (plans/agent-backends.md
  // §8, part 6c), and the kept session and worktree edits resume when it lifts (part 6e).
  // The named cause is what the bridge prompt reads, so it does not tell the session the
  // harness merely restarted.
  if (outcome.resumeCause === "rate-limit" && role !== DIRECTOR_ROLE) {
    s.resumePending = true;
    s.resumeCause = "rate-limit";
  }
  scheduleBackoff(s, ERROR_BACKOFF);
}

/** Schedule a run truncated at the context ceiling — the "cut_off" arm: resume the compacted
 * session promptly within CUT_OFF_RESUME_LIMIT; past it the role gives up on the task and the
 * next fresh run carries the streak. */
function scheduleCutOffOutcome(s: RunnerState, cfg: TumwaterConfig): void {
  // Truncated at the context ceiling, not idle: the hour(s) of work survive in the
  // session pi just compacted, so resume it promptly instead of idle-backing-off.
  // Each resume restarts from the compacted (small) context, so repeated cut-offs on
  // one task still converge — but a task that outruns the ceiling every single time
  // would cycle forever, so after CUT_OFF_RESUME_LIMIT resumes the role gives up on it
  // and falls back to a fresh run with normal backoff (its prompt carrying the streak).
  s.resumePending = true;
  scheduleAtMinInterval(s, cfg);
}

/** Schedule an observer whose run ended no_change — the observer arm: a no_change verdict for
 * an observer is a success, so it runs at the minimum interval instead of climbing the idle
 * ladder, which would punish the role for the product being healthy. */
function scheduleObserverOutcome(s: RunnerState, cfg: TumwaterConfig): void {
  // An observer's no_change is a success ("checked, all well"), not an idle verdict: it must
  // not climb the idle ladder, which would punish the role monotonically for the product
  // being healthy. With no ladder, minRunIntervalSeconds is the sole, honest cadence
  // (plans/observer-roles.md). The error/user_aborted arms above are untouched — a broken
  // toolchain and a deliberate operator stop still back off like any other role.
  scheduleResetToMinInterval(s, cfg);
}

/** Schedule a role whose completed run found nothing to do — the idle arm: back off on the
 * idle ladder, which prices unproductive runs and caps at the hour-long-model-run ceiling. */
function scheduleIdleOutcome(s: RunnerState, cfg: TumwaterConfig): void {
  scheduleBackoff(s, cfg.idleBackoff);
}

/** Clear the conflict hand-back's record once it is spent — the "when is a conflict
 * hand-back spent?" rule of applyRunOutcome (split out of its body; it runs after the
 * resume branches have set `resumePending`, so it stays the last stage). */
function clearSpentConflictHandback(s: RunnerState, outcome: RunOutcome): void {
  // A hand-back's marker-bearing edits ARE the resolution its author owes, so the record lives
  // only while that resolution is still in play: a `queued` run committed it, a pending
  // `revision` still owes it, and a resumable session still holds the edits. Every other
  // outcome abandons them (the next fresh run resets the worktree to main), so the hand-back
  // is spent: clear the record, or it would make a later change's cap conflict discard the
  // pin instead of handing it back (PLANS.md "Robust conflict landing, part 2/2"). `changed`
  // clears too — the resolved change merged in-run, so its life is over. This runs after the
  // resume branches above have set `resumePending`.
  if (
    s.conflictHandback &&
    outcome.result !== "queued" &&
    !hasOutstandingWork(s)
  ) {
    s.conflictHandback = undefined;
  }
}

/** Fold a merge's outcome into the two records the state reads: the raw result and the
 * summary of the change it resolved — the "what does a merge record beside its result?"
 * rule of applyMergeOutcome (the stashed queuedSummary wins when it names this sha; the
 * entry's own summary covers a missing or other-named stash). */
function recordMergeResult(
  s: RunnerState,
  result: RunResult,
  change: Pick<MergeEntry, "sha" | "summary">,
): void {
  s.lastResult = result;
  s.lastSummary = s.queuedSummary?.sha === change.sha ? s.queuedSummary.summary : change.summary;
  s.queuedSummary = undefined;
}

/** Apply what a successful merge resets on the authoring state — the "what does a merged
 * change reset?" rule of applyMergeOutcome: the commit count, the last-merged timestamp,
 * a stale rejection's cleared verdict and the error streak. Called only on "changed". */
function applyMergedChange(s: RunnerState): void {
  s.commits += 1;
  // The last-merged timestamp: set only on a successful merge, so the rendered age means
  // "time since the role last actually merged to main" — a rejected/merge_conflict/aborted
  // merge, like a no_change run, leaves the prior value standing (PLANS.md "Each loop's
  // last-landed age").
  s.lastMergedAt = Date.now();
  // A merge supersedes a stale rejection: a model-reviewed merge has already overwritten
  // lastReview with its approve, but a review-exempt (or review-disabled) merge records no
  // verdict, so a stale reject would otherwise ride every later run prompt (BUGS.md
  // 2026-10-07). Cleared only with no revision pending — see clearSupersededRejection.
  clearSupersededRejection(s);
  // A merged change resets the error streak exactly as an error-free run does (BUGS.md
  // 2026-09-30): the queued run that authored it preserved the streak — a rejection counts
  // into it below — so the merge, the episode's only clean verdict, ends it.
  s.consecutiveErrors = 0;
}

/** Apply a final rejection verdict on the authoring state — the "when does a rejection count
 * into the error streak and back off?" rule of applyMergeOutcome: only a final rejection
 * (no revision still owed) increments the streak, records the reason text and climbs the
 * error-ladder rung at the warn bar. Called only on "rejected". */
function applyRejectedChange(s: RunnerState): void {
  // A review rejection is a failure the streak must count ONLY when it is final (BUGS.md
  // 2026-10-14): recordRejectedChange (src/merge/merge-core.ts) already decided finality
  // by the time this runs — it sets `state.revision` when the change goes back for another
  // round and clears it when the chain is exhausted (or never sets it for a role that cannot
  // revise, the director). A rejection that leaves a revision to work on is not a verdict
  // about the author yet: counting every round of ONE change made an exhausted chain's third
  // round cross the warn bar and flash a red "failing run after run" alert that needed
  // nothing from the operator and was gone before it could be read (0–30 s). Counting only
  // final rejections makes a streak of 3 mean three changes ended rejected (or errored) —
  // the non-converging author the 2026-09-30 fix meant to catch — while a chain's rounds
  // leave the streak unchanged and keep the fast minimum-interval retry the queued run
  // scheduled. This merge outcome is the accumulation point (the authoring run ends
  // `queued`, which no longer resets the streak, see applyRunOutcome) — the same field the
  // warn, the breaker (src/gates/streak-gates.ts), and the error-storm observation
  // (src/team/team-polls.ts) already read. No new machinery, no new constants: the warn
  // bar and the breaker bar are ERROR_STREAK_WARN and ERROR_STREAK_BREAKER themselves.
  if (s.revision === undefined) {
    addTo(s, "consecutiveErrors", 1);
    const lastReasons = s.lastReview?.verdict === "reject" || s.lastReview?.verdict === "reverted" ? s.lastReview.reasons : undefined;
    s.lastError = `review rejected: ${firstReason(lastReasons).slice(0, 200)}`;
    // Past the warn bar the re-author backs off on the error ladder instead of the minimum
    // interval the queued run scheduled: the fast first retries stay — the rejected branch's
    // design intent, letting the author address the recorded reasons at once — but a
    // non-converging author slows down instead of re-authoring at full price all day. The
    // rung derives from the streak (not from backoffSeconds, which every queued run zeroes
    // on its way out, pinning a state-derived ladder at its first rung), and never pulls
    // nextRunAt earlier than the already-scheduled minimum interval.
    const streak = s.consecutiveErrors ?? 0;
    if (streak >= ERROR_STREAK_WARN) {
      const rung = Math.min(
        ERROR_BACKOFF.initialSeconds * 2 ** (streak - ERROR_STREAK_WARN),
        ERROR_BACKOFF.maxSeconds,
      );
      s.backoffSeconds = rung;
      s.nextRunAt = Math.max(s.nextRunAt ?? 0, Date.now() + rung * 1000);
    }
  }
}

/** Settle the resolved change's lifetime on a merge outcome — the "how do the conflict count,
 * hand-back and phase end with the change?" rule of applyMergeOutcome: a changed/rejected/
 * withdrawn merge drops the per-sha conflict pin and the hand-back budget with the change's
 * life, a merge_conflict grows the pin's count, and every outcome but aborted clears the
 * review phase. Runs last, after the result and branch resets above. */
function applyChangeLifetime(
  s: RunnerState,
  result: RunResult,
  change: Pick<MergeEntry, "sha" | "summary">,
): void {
  // A merge, a rejection or a withdrawn drop is the end of the change's life; a merge_conflict
  // keeps its pin. A withdrawn change is no verdict about its author: no streak, no backoff.
  const changeGone = result === "changed" || result === "rejected" || result === "withdrawn";
  // The conflict streak counts failed resolutions of one pinned sha; a merge or a rejection
  // ends that pin's life. Every other outcome kept the pin as it was, so its count stands.
  if (result === "merge_conflict") {
    const prior = conflictAttempts(s.mergeConflicts, change.sha);
    s.mergeConflicts = { sha: change.sha, count: prior + 1 };
  } else if (changeGone) {
    s.mergeConflicts = undefined;
  }
  // A hand-back ends with its change's life too: once the resolved change merges or is rejected,
  // a later change gets its own one-hand-back budget (PLANS.md "Robust conflict landing, part
  // 2/2"). A merge_conflict keeps it, so the resolved change's own cap discard fires.
  if (changeGone) s.conflictHandback = undefined;
  if (result !== "aborted") s.phase = undefined;
}

/** Record a completed MERGE on the authoring role's state (plans/merge-queue.md 3/5):
 * the orchestrator calls this on the state object the merge ran against — the runner's live
 * copy when one exists, a disk load otherwise — then saves it, the same in-place discipline
 * applyRunOutcome has (the caller's state object is authoritative; a role with a queued or
 * in-flight merge never runs, so no other writer holds it meanwhile). Sets `lastResult`
 * to the merger's outcome, increments `commits` only on a success (the "merged to main"
 * counter applyRunOutcome's "queued" branch left to the merge), and clears `phase` — the
 * gate persisted `phase = "review"` on this same state object during the run, exactly as it
 * did inside a run, so the label must not linger past the merge (mirroring
 * applyRunOutcome's rule: every outcome except "aborted" clears it — an aborted merge
 * keeps it, because the interruption hit mid-review and the next launch must recover and
 * re-review the pinned work). `lastSummary` becomes the summary of the change this merge
 * resolved — `change` is its merge-queue entry — so the merge's result, success or failure,
 * reads beside the work it names (BUGS.md 2026-09-23: the queued run held its summary back
 * rather than pair it with the prior result). The run's stashed `queuedSummary` wins when it
 * names this sha: it is the text the run reported, high-friction annotation included. The
 * entry's own summary (the commit subject) covers a stash that is missing or names another
 * change — a crash between enqueue and the run's state save, or a merge that finished before
 * its run's outcome was applied. Either way the stash is consumed. The failure detail rides
 * in `lastReview` and the merge_done/merge_failed events. */
export function applyMergeOutcome(
  s: RunnerState,
  result: RunResult,
  change: Pick<MergeEntry, "sha" | "summary">,
): void {
  recordMergeResult(s, result, change);
  if (result === "changed") applyMergedChange(s);
  if (result === "rejected") applyRejectedChange(s);
  applyChangeLifetime(s, result, change);
}
