/** The orchestrator's launch pass: the half of the per-poll runner sweep that admits due
 * roles to their runs. The decision half (isEligible, the pause/backoff/deferral gates,
 * once-mode settling) stays in runOrchestrator (src/orchestrator/orchestrator.ts) — it reads
 * the poll's gate verdicts and the backlog state; this module takes its output, the
 * `reasons` map of due runners, and turns each into a reserved, semaphore-gated, in-flight
 * run: the probe admission for the fallback breaker, the wake event, the
 * reservation/parking bookkeeping, runTimedRoleRun's wiring (slot acquisition, the start
 * gate, breaker evidence), and the in-flight-bucket bookkeeping the drain and the p75
 * duration sample read. Split out of orchestrator.ts — whose poll loop otherwise reads as
 * one decision after another — so the launch mechanics read as one step of that loop. The
 * shared in-flight state (buckets, permit holders, duration samples, gateStates) is passed
 * in and mutated in place, exactly as the inline version did: the drain's `finally` and the
 * redeployer read it between polls. */
import {
  abandonFallbackProbeAt,
  recordFallbackRunAt,
  startFallbackProbeAt,
  type FallbackBreaker,
  type FallbackBreakerPolicy,
} from "../budget/fallback-breaker.js";
import { seamHoldKey, seamPairName } from "../config/config-views.js"
import { runCarriesHealPrompt } from "../baseline/main-red.js"
import { VERIFY_TIER } from "../merge/merge-author.js"
import { startReviewerFix } from "../merge/merge-post-review-drain.js"
import { acquireUnlessAborted, type MergePipeline, type MergePipelineContext } from "../merge/merge-pipeline.js"
import { fileDroppedReview, type PostReviewSettleHooks } from "../review/post-merge-review-settle.js"
import { readPostReviews, unreviewed, type PostReview } from "../review/post-merge-review.js"
import { saveRunnerStateBestEffort } from "../runner/runner-state.js"
import type { TeamGateStates } from "../gates/gate-polls.js";
import { logEventBestEffort, warnEventBestEffort, TUMWATER_SOURCE } from "../events/events.js";
import { errorMessage } from "../text/text.js";
import type { RoleRunner } from "../runner/runner.js";
import { fairOrder } from "../scheduling/scheduling.js";
import { modelPairName } from "../budget/budget.js";
import type { Semaphore } from "../concurrency/semaphore.js";
import { withRunPermit } from "../concurrency/run-permit.js";
import { DIRECTOR_ROLE, roleTier } from "../roles/roles.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { runTimedRoleRun } from "../run/run-timing.js";
import type { RunOutcome } from "../run/run-outcome.js";

/** How many recent work-bearing run durations the p75 sample keeps (drainInFlightWork's
 * HANDOFF_MERGE_WINDOW_MS input): the drain window tracks recent run pace, not all-time
 * pace, so the sample is a ring buffer. */
export const ROLE_RUN_DURATION_SAMPLES = 50;

/** The admission wait threshold below which a role run's semaphore wait logs no event — a
 * run that starts at once stays silent. Mirrors SLOT_WAIT_EVENT_MS in src/git/worktree-pool.ts:
 * the wait that signals maxConcurrent caps the team. */
export const PROVIDER_WAIT_EVENT_MS = 30_000;

/** What the launch pass needs from the orchestrator: the poll's inputs and the team's
 * shared mutable state, passed by reference so updates arrive where the drain, the redeployer,
 * and the next poll read them. Not exported — callers pass an object literal and the
 * structural type is only this module's parameter shape. */
interface LaunchContext {
  /** The repo root, for the wake events. */
  root: string;
  /** The decision pass's output: the runner → due-reason map, in poll order. */
  reasons: ReadonlyMap<RoleRunner, string | undefined>;
  /** The role run signal (the full shutdown signal plus the role-only stop): a restart
   * cuts off permit holders through it. */
  signal: AbortSignal;
  /** The team gates' shared memory: the fallback breakers' probe and evidence bookkeeping
   * is reassigned onto gateStates.budget.breakers in place. */
  gateStates: TeamGateStates;
  /** The breaker's policy knobs (drain window and probe timing), fixed at startup. */
  breakerPolicy: FallbackBreakerPolicy;
  /** The fallback breaker's clock (default Date.now; see RunOptions.breakerNow): the evidence
   * fold stamps its cool-down deadline from this, never from the run's own wall clock. */
  breakerNow: () => number;
  /** The pair whose demoted fallback this poll admits a probe run for, or null when none
   * (the decision pass computed it from the breaker map). */
  probePair: string | null;
  /** The roles whose model tier resolves to the probed pair (part 5c/8): the ONLY runners
   * this pass may admit as the probe, one per poll. Continuing only these runners — never
   * the rest of the team — when none of them can carry the claim is what keeps a probe
   * whose tier has no due runner from deadlocking the pass (an objection to an earlier
   * draft, which continued every non-director runner). */
  probeRoles: ReadonlySet<string>;
  /** Whether the cap is reached this poll (gate-polls.ts's budgetActive): a budget hold puts
   * role runs on fallback pairs, so then a run's outcome folds as evidence into the breakers. */
  budgetActive: boolean;
  /** The team's run semaphore; the director never queues behind it. */
  semaphore: Semaphore;
  /** Role runs actually holding a permit — the redeployer's in-flight count and the
   * restart abort's target. */
  rolePermitHolders: Set<RoleRunner>;
  /** The two in-flight buckets: role runs (the drain awaits these) and director runs
   * (the drain waits for them to finish first). */
  roleInFlight: Set<Promise<void>>;
  directorInFlight: Set<Promise<void>>;
  /** The recent work-bearing role-run duration ring buffer the drain window samples. */
  roleRunDurationsMs: number[];
  /** The run semaphore's admission wait threshold (default PROVIDER_WAIT_EVENT_MS): a test
   * seam mirroring breakerNow — providerWaitMs: 0 forces every admission's wait to be logged. */
  providerWaitMs?: number;
  /** The admission tier of a due run, by runner: the role's own scheduling tier, raised to
   * VERIFY_TIER for a role whose inbox holds a red-main heal prompt — healing main is work, so
   * the healer is admitted ahead of every parked role waiter even though its role otherwise
   * schedules at tier 1 (BUGS.md 2026-11-05), the way a post-merge verification already is.
   * Defaults to roleTier alone: the test seams and every pre-heal call site keep the
   * historical behavior. */
  runTier?: (runner: RoleRunner) => number;
  /** The start gate a waiter meets at permit time: the restart hold plus the failure hold
   * for role runs (the director is exempt, as at scheduling). */
  startHeld: (role: string) => boolean;
  /** The post-review entries the scheduling pass claimed for its `review`-reason runners
   * (plans/review-as-run.md part 2d): this pass starts each one as a review run of kind
   * `review` through the runner's reviewRun arm, parked at VERIFY_TIER. Empty outside a
   * poll that claimed a review. */
  reviews: ReadonlyMap<RoleRunner, PostReview>;
  /** The merge pipeline and its context: a review run's settle hooks start the reviewer-fix
   * landing as a task in the pipeline's fix-landing slot (part 2c's rename), so this pass
   * needs both to wire the hooks the way the retired drain start did. */
  merges: MergePipeline;
  mergeCtx: MergePipelineContext;
  /** The permit-time start gate for review runs: a restart or disk hold, or the reviewer hold
   * (the review's own seam) landing while the review waited. The role-run gate's provider-storm
   * and model-check arms do not join — a review runs on the reviewer seam, not the author's,
   * and the drain this replaces read no such hold (mergeStartHeld's no-role form). */
  reviewStartHeld: () => boolean;
  /** Called with the pair a run ran on when the run ended without changes and without
   * declaring nothing-to-do (RunOutcome.undeclared), or failed before its model replied at all
   * (RunOutcome.unanswered) — the model check's re-check trigger. Absent while the check is
   * off. */
  suspectPair?: (pair: string) => void;
}

/** The pair a started run actually ran on, resolved from the runner's config at start
 * time — the budget-fallback pair when a cap episode is active, since the gate's per-tier
 * view was installed in the runner's config — plus the breaker entry for that pair, read
 * before the run. Null when no evidence pair applies: the budget is not active, the
 * resolved config names no model, or the run is the director's. A per-pair breaker fed a
 * fallback run under the primary's name would misprice a healthy pair and miss a dead one
 * (PLANS.md "Mixed claude + pi fleets, part 2/4"). */
function startedPairFor(
  ctx: LaunchContext,
  runner: RoleRunner,
): { pair: string; entry: FallbackBreaker | undefined } | null {
  const cfg = runner.role === DIRECTOR_ROLE ? null : runner.runConfig();
  if (!ctx.budgetActive || cfg?.model === undefined) return null;
  // The breaker is keyed by the seam that ran (seamHoldKey), like the run pair and
  // the team-hold stamps (PLANS.md "Mixed claude + pi fleets, part 2/4"): a claude
  // fallback run demotes the `claude/<model>` breaker entry, never `?/…`.
  const pair = modelPairName({ provider: seamHoldKey(cfg), model: cfg.model });
  return { pair, entry: ctx.gateStates.budget.breakers[pair] };
}

/** The pair the run starts on, for the model check's re-check trigger (any role, the
 * director included: its runs are evidence about its pair too). Resolved before the run,
 * as the check reads it, so a config change made during the run cannot change the pair
 * the check later names. Null while the check is off. */
function startedCheckPair(ctx: LaunchContext, runner: RoleRunner): string | null {
  return ctx.suspectPair ? seamPairName(runner.runConfig()) : null;
}

/** Execute the role's run under the team run permit when it holds a slot, or bare
 * otherwise: its lease rides in the run-permit store for the length of the run, so an idle wait
 * inside it (a failed review's in-place retry pause) can hand the team permit back and
 * re-take it before the next attempt. The director holds no lease. */
async function runUnderPermit(
  runner: RoleRunner,
  usesSlot: boolean,
  lease: Awaited<ReturnType<Semaphore["acquireLease"]>>,
): Promise<RunOutcome> {
  return usesSlot ? withRunPermit(lease, () => runner.run()) : runner.run();
}

/** Notify the model check's re-check trigger with the pair the run started on when the
 * run ended without changes and without declaring nothing-to-do (RunOutcome.undeclared),
 * or failed before its model replied at all (RunOutcome.unanswered); other outcomes name
 * no pair. */
function noteSuspectPair(
  ctx: LaunchContext,
  checkPair: string | null,
  outcome: RunOutcome,
): void {
  if (checkPair !== null && (outcome.undeclared || outcome.unanswered)) ctx.suspectPair?.(checkPair);
}

/** Fold the started run's outcome into the fallback breaker's evidence: record it on the
 * pair the run actually ran on (a recovered leftover counts as "skipped", not the run's
 * result), or, for a probe that started on no engaged pair, hand its claim back. */
function foldStartEvidence(
  ctx: LaunchContext,
  startedPair: { pair: string; entry: FallbackBreaker | undefined } | null,
  outcome: RunOutcome,
  probe: boolean,
): void {
  if (startedPair?.entry !== undefined) {
    const evidence = outcome.recoveredLeftover ? "skipped" : outcome.result;
    ctx.gateStates.budget.breakers = recordFallbackRunAt(
      ctx.gateStates.budget.breakers,
      startedPair.pair,
      startedPair.entry,
      evidence,
      probe,
      ctx.breakerNow(),
      ctx.breakerPolicy,
    );
  } else if (probe && ctx.probePair !== null) {
    // A probe whose run started on no engaged pair — the budget gate reopened
    // between admission and start (the cap raised, or midnight reset spend) — folds
    // no evidence, so its claim would hang on the pair's entry forever: probing
    // blocks both fallbackProbeDuePair and startFallbackProbeAt, and nothing but a
    // rekey clears it, so the demoted fallback could never earn another probe. Hand
    // the claim back exactly as the !started path below does for a run turned away
    // at its permit.
    ctx.gateStates.budget.breakers = abandonFallbackProbeAt(ctx.gateStates.budget.breakers, ctx.probePair);
  }
}

/** Whether this poll's due runner starts the fallback probe run, and whether that runner then
 * proceeds to launch. The one-probe-per-poll latch lives on `state` (shared across the pass's
 * runners, never re-allocated per runner); the probe-role gate reads the breaker entry. A
 * probe-role runner whose claim is already taken, or whose pair's entry is missing or already
 * probing, *waits* — `{ skip: true }` — instead of launching; the one runner that starts the
 * probe launches with `probe: true`; every other runner launches normally. */
function admitProbe(
  ctx: LaunchContext,
  runner: RoleRunner,
  state: { admittedProbe: boolean },
): { skip: boolean; probe: boolean } {
  const { probePair, probeRoles, gateStates } = ctx;
  if (probePair === null || !probeRoles.has(runner.role)) return { skip: false, probe: false };
  if (state.admittedProbe) return { skip: true, probe: false }; // this poll's claim is taken: waits
  const b = gateStates.budget.breakers[probePair];
  if (b === undefined || b.probing) return { skip: true, probe: false }; // no entry, or a claim already in flight: waits
  gateStates.budget.breakers = startFallbackProbeAt(gateStates.budget.breakers, probePair);
  state.admittedProbe = true;
  return { skip: false, probe: true }; // this runner starts the probe
}

/** The per-runner launch lifecycle: reserve the runner, park it in the team semaphore (the
 * director never queues), run it under runTimedRoleRun with the breaker-evidence wiring, and
 * track it in its in-flight bucket with its work-bearing duration sample. Mutates the shared
 * state in place through `ctx` (buckets, permit holders, duration ring, breakers), exactly as
 * the inline version did. `probe` marks a run that started this poll's fallback probe. */
function launchOneRun(ctx: LaunchContext, runner: RoleRunner, probe: boolean): void {
  const {
    root,
    reasons,
    signal,
    gateStates,
    probePair,
    semaphore,
    rolePermitHolders,
    roleInFlight,
    directorInFlight,
    roleRunDurationsMs,
    startHeld,
    runTier = (runner) => (baseRoleOf(runner.role) === "ci" && runCarriesHealPrompt(root, runner.role) ? VERIFY_TIER : roleTier(runner.role)),
  } = ctx;
  const reason = reasons.get(runner);
  if (reason && reason !== "scheduled" && reason !== "startup") {
    logEventBestEffort(root, { source: runner.role, type: "wake", reason });
  }
  runner.state.running = true; // Reserve before the semaphore wait so we don't double-schedule.
  // The director never queues behind roles: a user prompt starts immediately,
  // even when maxConcurrent slots are busy. Parked waiters keep fairOrder's tier order
  // across polls too: a work-role arrival jumps ahead of maintenance runs that queued
  // in an earlier poll (in-flight runs always finish).
  const usesSlot = runner.role !== DIRECTOR_ROLE;
  // Mark the parked waiter while it waits: it holds no permit yet, so the dashboards
  // render `awaiting slot` (an inactive state) and the active rows keep tracking
  // maxConcurrent (BUGS.md 2026-09-24). Cleared the moment the permit is granted. The
  // director never queues, so it is never a parked waiter.
  runner.state.parkedSince = usesSlot ? Date.now() : undefined;
  // The run's own duration (null when it never started, was cut off, or ended without
  // work): the drain-window sample is taken only for a work-bearing run that finished
  // on its own (runTimedRoleRun; BUGS.md 2026-09-30).
  let durationMs: number | null = null;
  // Whether runner.run() was ever called — false when the start gate (or a shutdown)
  // turned the run away at its permit.
  let started = false;
  // The run's team semaphore lease, acquired at admission and released in place of the bare
  // team release. The director never queues, so its lease is never created here.
  let lease: Awaited<ReturnType<Semaphore["acquireLease"]>> | null = null;
  const task = (async () => {
    durationMs = await runTimedRoleRun(
      signal,
      usesSlot
        ? async () => {
            // The run is admitted by the one team total (maxConcurrent) alone — there is no
            // per-provider key or cap any more. Which cap holds the run is always the team
            // total.
            const admittedAt = Date.now();
            lease = await semaphore.acquireLease(runTier(runner));
            // A wait of PROVIDER_WAIT_EVENT_MS or more for the team slot is
            // contention worth surfacing: name it so `tumwater doctor`'s provider
            // contention row can sum it and the operator can size maxConcurrent from real
            // waits. Best-effort like the launch pass's other
            // events, so an unwritable log never blocks a start; a run admitted at once
            // stays silent.
            if (Date.now() - admittedAt >= (ctx.providerWaitMs ?? PROVIDER_WAIT_EVENT_MS)) {
              logEventBestEffort(ctx.root, {
                source: TUMWATER_SOURCE,
                type: "provider_wait",
                role: runner.role,
                waitedMs: Date.now() - admittedAt,
              });
            }
            // Permit granted: the run is now an active, permit-holding state until the
            // release below. A run the start gate turns away releases within the same
            // microtask chain, so no poll ever counts it as a permit holder.
            runner.state.parkedSince = undefined;
            rolePermitHolders.add(runner);
          }
        : async () => {
            // The director never queues behind roles: a user prompt starts at once, taking
            // no semaphore permit (never counting toward maxConcurrent).
          },
      usesSlot
        ? () => {
            rolePermitHolders.delete(runner);
            lease!.release();
          }
        : () => {},
      async () => {
        started = true;
        const pair = startedPairFor(ctx, runner);
        const checkPair = startedCheckPair(ctx, runner);
        const outcome = await runUnderPermit(runner, usesSlot, lease!);
        noteSuspectPair(ctx, checkPair, outcome);
        foldStartEvidence(ctx, pair, outcome, probe);
        return outcome;
      },
      Date.now,
      // The restart start gate, plus the failure hold for role runs (the director is
      // exempt, as at scheduling): a waiter granted its permit mid-storm must not start
      // into it.
      () => startHeld(runner.role),
    );
    // A reservation whose run never started hands itself back, so the role re-schedules
    // once the hold lifts (or on the new build) instead of sitting `running` forever with
    // nothing in flight. Memory only, on purpose: nothing started, so no state write and
    // no run_start/run_end — the persisted state still reads exactly as the last real
    // run left it, and the next generation schedules the role from that.
    if (!started) runner.state.running = false;
    // A probe turned away the same way answered nothing: hand its claim back (see
    // abandonFallbackProbeAt) so the next poll can admit a probe that actually runs.
    if (!started && probe && probePair !== null)
      gateStates.budget.breakers = abandonFallbackProbeAt(gateStates.budget.breakers, probePair);
  })();
  const bucket = runner.role === DIRECTOR_ROLE ? directorInFlight : roleInFlight;
  bucket.add(task);
  // A RoleRunner.run folds every failure it handles into an `error` outcome, so this task
  // should resolve. A throw outside that fold (a finalize-time file write, a runner bug)
  // rejects it instead; the drain awaits the bucket with allSettled, but chaining cleanup
  // off a bare `void task.finally(...)` would leave the derived promise's rejection
  // unhandled and take the whole team down. Surface it as a warning (warnEventBestEffort,
  // which keeps a failed warning write from becoming that unhandled rejection) and hand the
  // reservation back so the role can schedule again, exactly as the unstarted path above
  // does; the drain's allSettled is otherwise silent about the failure.
  void task
    .catch((err: unknown) => {
      runner.state.running = false;
      warnEventBestEffort(root, runner.role, `run task rejected: ${errorMessage(err)}`);
    })
    .finally(() => {
      bucket.delete(task);
      if (bucket === roleInFlight && durationMs !== null) {
        roleRunDurationsMs.push(durationMs);
        if (roleRunDurationsMs.length > ROLE_RUN_DURATION_SAMPLES) roleRunDurationsMs.shift();
      }
    });
}

/** Whether the entry still owes its review at permit time: still in the queue, still
 * `unreviewed` — not settled by an accept, not re-reviewed, not inside a fresh transient
 * backoff. A stat-cached read: the queue file is unchanged across polls, so the re-check costs
 * nothing until a write lands. */
function reviewEntryOwed(root: string, entry: PostReview): boolean {
  return readPostReviews(root).some((e) => e.commit === entry.commit && unreviewed(e));
}

/** Release a review claim that never became a run, so the entry is free for the next owner:
 * the claim is cleared only while it still names this entry (a later poll may have moved it),
 * and the release is persisted — the claim outlives the poll that set it. */
function releaseReviewClaim(root: string, runner: RoleRunner, entry: PostReview): void {
  if (runner.state.reviewClaim?.commit !== entry.commit) return;
  runner.state.reviewClaim = undefined;
  saveRunnerStateBestEffort(root, runner.state);
}

/** The per-runner review-run lifecycle (plans/review-as-run.md part 2d): this pass's answer to
 * the drain's retired startPostReview — retired-name-ok: this line records the retirement.
 * Reserve the runner, park at VERIFY_TIER (the tier the drain's task rode, ahead of every queued
 * role run), meet the review start gate at the permit,
 * re-check the entry is still owed, then run it through the runner's reviewRun arm (part 2a)
 * with the settle hooks the drain built: a `fixed` verdict's fix lands as a task in the
 * pipeline's fix-landing slot, and a dropped review is filed by the settle module's own filer.
 * The review claim is cleared when the run begins (`reviewing` supersedes it) and released on
 * every path that starts no run, so the entry is free for the next owner. The run rides the
 * role-in-flight bucket (shutdown and restart wait for it) and the permit-holder set (the
 * restart abort's target); its duration does NOT join the authoring-run ring the restart
 * window samples — a review is not authoring work. */
function launchOneReview(ctx: LaunchContext, runner: RoleRunner, entry: PostReview): void {
  const {
    root,
    signal,
    semaphore,
    rolePermitHolders,
    roleInFlight,
    merges,
    mergeCtx,
    reviewStartHeld,
  } = ctx;
  logEventBestEffort(root, { source: runner.role, type: "wake", reason: "review" });
  runner.state.running = true; // Reserve before the semaphore wait so we don't double-schedule.
  runner.state.parkedSince = Date.now();
  // Whether runner.reviewRun() was ever called — false when the start gate (or a shutdown, or
  // a settled entry) turned the run away at its permit.
  let started = false;
  let lease: Awaited<ReturnType<Semaphore["acquireLease"]>> | null = null;
  const hooks: PostReviewSettleHooks = {
    // Fire-and-forget by design: the landing is its own pipeline task, and the review run must
    // end (and hand its permit back) when the verdict settles, not when the fix lands.
    mergeFix: async (reviewed, fix, reasons) => {
      startReviewerFix(mergeCtx, merges, reviewed, fix, reasons, runner);
    },
    fileDropped: (reviewed, detail) => fileDroppedReview(root, reviewed, detail),
  };
  const task = (async () => {
    await runTimedRoleRun(
      signal,
      async () => {
        // The parked wait races the shutdown signal the way the retired drain's permit wait did:
        // a restart that fires while the review waits settles it at once instead of holding the
        // restart drain until a permit frees, and a grant that arrives after the signal is
        // handed straight back (acquireUnlessAborted's race).
        lease = await acquireUnlessAborted(semaphore, VERIFY_TIER, signal);
        if (lease === null) return; // the signal won the race before the grant
        // Permit granted: the run is now an active, permit-holding state until the release
        // below. A run the start gate turns away releases within the same microtask chain.
        runner.state.parkedSince = undefined;
        rolePermitHolders.add(runner);
      },
      () => {
        rolePermitHolders.delete(runner);
        if (lease !== null) lease.release();
      },
      async () => {
        started = true;
        // The run begins: `reviewing` supersedes the claim — reviewRunPhase sets it, and its
        // beginRun save persists the cleared claim.
        if (runner.state.reviewClaim?.commit === entry.commit) runner.state.reviewClaim = undefined;
        return withRunPermit(lease!, () => runner.reviewRun(entry, hooks));
      },
      Date.now,
      // The permit-time gate: a restart or disk hold, or the reviewer hold landing while the
      // review waited, turns it away — and so does an entry settled meanwhile (`tumwater
      // review --accept`) or re-reviewed. The turn-away leaves the entry queued and the permit
      // free, never a stuck record (the 2026-11-03 park wedge's other half).
      () => reviewStartHeld() || !reviewEntryOwed(root, entry),
    );
    if (!started) {
      // The review never began: hand the reservation back so the role re-schedules, and
      // release the claim for the next owner — the entry stays queued, uncounted, exactly as
      // the drain's turn-away paths left it.
      runner.state.running = false;
      releaseReviewClaim(root, runner, entry);
    }
  })();
  roleInFlight.add(task);
  // The review arm never throws (reviewRunPhase's contract) and the hooks are fire-and-forget,
  // so this task should resolve; a throw outside that fold is surfaced as a warning with the
  // reservation and the claim handed back, exactly as the authoring arm's reject path does.
  void task
    .catch((err: unknown) => {
      runner.state.running = false;
      releaseReviewClaim(root, runner, entry);
      warnEventBestEffort(root, runner.role, `review task rejected: ${errorMessage(err)}`);
    })
    .finally(() => {
      roleInFlight.delete(task);
    });
}

/** The per-poll launch pass: for each due runner (in fairOrder), start its owed review run
 * (plans/review-as-run.md part 2d), or admit its probe (the one-per-poll fallback-probe latch)
 * and, if the runner is not skipped, launch its run. The decision half — which runners are due,
 * and which post-review entry each `review` reason claimed — stays in the scheduling pass; this
 * module turns each due runner into a reserved, semaphore-gated, in-flight run. */
export function launchDueRuns(ctx: LaunchContext): void {
  const { reasons, signal } = ctx;
  const probeState = { admittedProbe: false };
  for (const runner of fairOrder([...reasons.keys()])) {
    if (signal.aborted) continue;
    // The owed review (part 2d): the review reason starts the review run through the runner's
    // reviewRun arm — the probe admission and the authoring run stay out of its way. A review
    // reason with no claimed entry (a binder inconsistency) falls through to the authoring
    // path rather than stranding the runner.
    const reviewEntry = reasons.get(runner) === "review" ? ctx.reviews.get(runner) : undefined;
    if (reviewEntry !== undefined) {
      launchOneReview(ctx, runner, reviewEntry);
      continue;
    }
    const d = admitProbe(ctx, runner, probeState);
    if (d.skip) continue;
    launchOneRun(ctx, runner, d.probe);
  }
}
