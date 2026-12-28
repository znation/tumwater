/** The orchestrator's per-poll steps (src/orchestrator/orchestrator.ts keeps the setup, the loop
 * skeleton and the shutdown drain): each step names what it reads from the PollContext and what
 * it reads or writes in the PollState, so one poll's passes read apart from one another. Called
 * in this order every poll — requests and watch, gates, redeploy, merge drain, scheduling,
 * reserve and exit — and moved here without reordering any of them. */
import type { TumwaterConfig } from "../config/config-schema.js";
import { publishInfoFields } from "../team/team-orchestrator-info.js";
import type { OrchestratorInfo } from "../team/team-orchestrator-info-types.js";
import { configuredInstances, runnerEnabled } from "../roles/runner-ids.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import type { newLiveConfigReload } from "./config-live.js";
import type { FallbackBreakerPolicy } from "../budget/fallback-breaker.js";
import { reviewHoldKey, reviewPairKey, pollDeferralInputs, pollRunnerReasons } from "./orchestrator-scheduling.js";
import { seamPairName } from "../config/config-views.js";
import { refreshPendingPlans } from "../backlog/backlog-pending.js";
import { launchDueRuns } from "./orchestrator-launch.js";
import type { RoleRunner } from "../runner/runner.js";
import { branchHead, currentBranch } from "../git/git.js";
import { readMergePins } from "../merge/merge-pins.js";
import { drainMergeQueue } from "../merge/merge-drain.js";
import { abortableMerges, mergeTasks, type MergePipeline, type MergePipelineContext } from "../merge/merge-pipeline.js";
import { TUMWATER_SOURCE, type HarnessEventInput } from "../events/events.js";
import type { OnceRound } from "../scheduling/once-round.js";
import type { newNotifier } from "../events/event-notify.js";
import {
  consumeAbortRequests,
  consumeModelCheckRequest,
  consumeReclaimRequest,
  consumeRestartRequest,
  consumeResetRequest,
  consumeWakeRequest,
} from "../operator/operator-requests.js";
import { checkPermitSnapshot } from "../concurrency/check-permit.js";
import { slotPoolSnapshot } from "../git/worktree-pool.js";
import { maintenanceFloorCount } from "../concurrency/semaphore.js";
import { writeSemaphoreShareStateBestEffort } from "../concurrency/semaphore-state.js";
import type { Semaphore } from "../concurrency/semaphore.js";
import type { createMainWatch } from "../baseline/main-watch.js";
import { watchVerifiesMain } from "../baseline/main-baseline.js";
import { redeployTarget } from "../redeploy/redeploy-target.js";
import type { Redeployer } from "../redeploy/redeployer.js";
import type { LaunchServicesWatch } from "../process/launch-services.js";
import type { RetentionPruner } from "./retention.js";
import type { newOpencodeCatalogRefresh } from "../gates/startup-gates.js";
import type { WorkMergedCache } from "../scheduling/work-merged-cache.js";
import { p75RunDurationMs } from "../run/run-timing.js";
import { dueForOrphanReap, reapAttributableOrphans, type OrphanSignals } from "../doctor/doctor-orphans.js";
import type { ProcessProbe } from "../process/process-table.js";
import { pollTeamGates, type TeamGateStates } from "../gates/gate-polls.js";
import type { ReclaimController } from "../team/team-reclaim.js";
import { heldProviders, heldPairs, heldStarts, windowHeldProviders } from "../team/team-hold.js";
import { workReserveCount } from "../scheduling/claims.js";
import type { ModelCheckGate } from "../model-check/model-check-gate.js";
import { requestPrinciplesConsolidation } from "../prompt/principles-consolidation.js";
import { requestCheckDeclaration } from "../prompt/check-declaration-request.js";
import { newIssueScanClock, pollGithubIssues, type IssueScanClock } from "../github/issue-scan.js";
import { pollRemoteCiRef, type RemoteCiRefWatch } from "../observer/remote-ci-watch.js";
import { releaseStaleRefusals, REFUSAL_HEAL_INTERVAL_MS } from "../backlog/backlog-self-heal.js";
import { noteUpstreamClosedMirrors } from "../backlog/mirror-upstream-note.js";
import { writeJsonAtomic } from "../files/json-files.js";
import { heartbeatPath } from "../paths.js";
import { migrateRootInboxPrompts } from "../inbox/inbox.js";

/** The setup's constants and collaborators, fixed for the whole run. */
export interface PollContext {
  root: string;
  mainBranch: string;
  /** Once mode (`run --once`): no main watch, and the poll may fire the internal stop. */
  onceMode: boolean;
  /** The full stop signal (caller's plus internalStop); roleSignal adds the role-only stop. */
  signal: AbortSignal;
  roleSignal: AbortSignal;
  internalStop: AbortController;
  internalRoleStop: AbortController;
  runners: RoleRunner[];
  semaphore: Semaphore;
  merges: MergePipeline;
  gateStates: TeamGateStates;
  once: OnceRound;
  info: OrchestratorInfo;
  modelsPath: string;
  redeploy: Redeployer | null;
  launchServicesWatch: LaunchServicesWatch | null;
  reclaim: ReclaimController;
  liveReload: ReturnType<typeof newLiveConfigReload>;
  notifier: ReturnType<typeof newNotifier>;
  retentionPruner: RetentionPruner;
  opencodeCatalogRefresh: ReturnType<typeof newOpencodeCatalogRefresh>;
  mainWatch: ReturnType<typeof createMainWatch>;
  workMergedSince: WorkMergedCache;
  deferredDue: Map<string, boolean>;
  /** The model check (src/model-check/model-check-gate.ts), or null while it is off (a
   * `--once` round, an in-process test that injects no prober). */
  modelCheck: ModelCheckGate | null;
  breakerPolicy: FallbackBreakerPolicy;
  breakerNow: () => number;
  /** The in-flight runs, one set for every role and the director alike (the restart drain
   * splits the permit holders by `resumes` instead of two buckets). */
  inFlight: Set<Promise<void>>;
  /** The runs actually holding a permit — the restart drain's in-flight split and the
   * restart abort's target. */
  permitHolders: Set<RoleRunner>;
  roleRunDurationsMs: number[];
  emit: (event: HarnessEventInput) => void;
  warn: (message: string) => void;
}

/** The flags that outlive one poll. */
export interface PollState {
  /** dist/ already holds the new build: set by the redeploy step, read by the shutdown drain
   * and the exit value. */
  restart: boolean;
  /** Whether the last poll found a self-redeploy pending (`hold`). Read at scheduling (no new
   * run is reserved) and — through runStartHeld — whenever a parked waiter is granted its
   * permit, which happens between polls. */
  holdForRestart: boolean;
  /** Whether the last poll's disk gate held new work (plans/disk-floor.md, part 1/4); read at
   * permit time by runStartHeld, like holdForRestart. */
  diskHeld: boolean;
  /** The primary checkout moved off the target branch and the one warning was logged; re-armed
   * when the checkout returns. */
  warnedBranchDivergence: boolean;
  /** The maintenance permits withheld for work roles that have work to take (part 7/7), so the
   * event logs only the crossings into and out of a reserved state. */
  lastReserve: number;
  /** The last share state written to disk, serialized, so an unchanged poll writes nothing. */
  lastShareState?: string;
  /** The last poll at which the orphan reap ran (src/doctor/doctor-orphans.ts's
   * reapAttributableOrphans), 0 before the first reap so the first poll reaps immediately. */
  lastOrphanReapAt: number;
  /** The last poll at which the stale-refusal self-heal ran (src/backlog/backlog-self-heal.ts),
   * 0 before the first heal so the first poll heals immediately. */
  lastRefusalHealAt: number;
  /** The last poll at which the mirror-note pass ran (src/backlog/mirror-upstream-note.ts),
   * 0 before the first pass so the first poll notes immediately. */
  lastMirrorNoteAt: number;
  /** The GitHub issues scan's clock (src/github/issue-scan.ts): when the next hourly read of the
   * project's open issues is due, and whether one is still running. */
  githubScan: IssueScanClock;
  /** The remote-tracking base ref watch (src/observer/remote-ci-watch.ts): when the last ref
   * read happened, and the sha already seen. */
  remoteCiRef: RemoteCiRefWatch;
}

/** A fresh PollState — every poll-derived counter at its starting value, so the first poll reaps
 * orphans immediately and holds no restart or disk state. */
export function newPollState(): PollState {
  return {
    restart: false,
    holdForRestart: false,
    diskHeld: false,
    warnedBranchDivergence: false,
    lastReserve: 0,
    lastOrphanReapAt: 0,
    lastRefusalHealAt: 0,
    lastMirrorNoteAt: 0,
    githubScan: newIssueScanClock(),
    remoteCiRef: { polledAt: 0 },
  };
}

/** The start gate every reserved run passes the moment its permit is granted
 * (runTimedRoleRun's `held`): closed while a restart is pending, and after one is decided so
 * no waiter the shutdown hands a permit to starts on the build being replaced. One predicate,
 * so another team-wide hold on new runs can close the same gate point. */
function runStartHeld(state: PollState): boolean {
  return state.holdForRestart || state.restart || state.diskHeld;
}

/** The one start-gate rule for merges: a restart/disk hold's `held` counts against every role,
 * while a hold on the reviewer's provider (`reviewHeld`) parks only the entries a caller that
 * names no role admits — the owed post-merge review runs (reviewStartHeld's start gate and the
 * reviewHeld retry hook). A role named (every merge entry) is never
 * held by the reviewer: no role start or landing waits on the reviewer. Shared by
 * pollMergeDrain's startHeld, reviewStartHeld and the merge tests, so the production wiring and
 * its coverage cannot drift. */
export function mergeStartHeld(held: boolean, reviewHeld: boolean, role?: string): boolean {
  return held || (reviewHeld && role === undefined);
}

/** The team's standing self-heal sweep (PLANS.md 2026-11-11): at most once per interval, kill
 * the orphans the doctor row already reports that are old enough that no live run can still own
 * them — the automatic counterpart to the human click `doctor --kill-orphans`/dashboard
 * makes. The time is stamped before the await, so a slow scan cannot overlap the next poll's
 * reap (this is the running team's only caller). A stopped team never runs the sweep — nothing
 * polls — so it never calls this; the dashboards and status read the standing alert's show-rule
 * (alert-feeds.ts's orphanAlertVisible) instead, which is what shows for a stopped team. `reap`
 * is injectable for tests, which stub
 * the kill and pin the stamp-then-reap call shape without a real process table. */
export async function pollOrphanReap(
  root: string,
  state: PollState,
  reap: (root: string, probe?: ProcessProbe, signals?: OrphanSignals) => Promise<unknown> = reapAttributableOrphans,
): Promise<void> {
  if (dueForOrphanReap(state.lastOrphanReapAt, Date.now())) {
    state.lastOrphanReapAt = Date.now();
    await reap(root);
  }
}

/** The stale-refusal self-heal (src/backlog/backlog-self-heal.ts): at most once per interval,
 * lifting every Refused note whose own text names a prerequisite that has since landed. The
 * time is stamped before the await, so a slow read cannot overlap the next poll's heal — the
 * same shape as the orphan reap. `heal` is injectable for tests, which stub the lift. */
export async function pollRefusalHeal(
  root: string,
  state: PollState,
  heal: (root: string) => Promise<unknown> = releaseStaleRefusals,
): Promise<void> {
  if (Date.now() - state.lastRefusalHealAt >= REFUSAL_HEAL_INTERVAL_MS) {
    state.lastRefusalHealAt = Date.now();
    await heal(root);
  }
}

/** The mirror's upstream-close note (src/backlog/mirror-upstream-note.ts): at most once per
 * interval, one dated line under each open backlog entry mirroring an issue GitHub closed
 * upstream, lifted when the issue is listed open again. The time is stamped before the await,
 * so a slow pass cannot overlap the next poll's — the same shape as the refusal heal. `note`
 * is injectable for tests, which stub the pass. */
export async function pollMirrorNote(
  root: string,
  state: PollState,
  note: (root: string) => Promise<unknown> = noteUpstreamClosedMirrors,
): Promise<void> {
  if (Date.now() - state.lastMirrorNoteAt >= REFUSAL_HEAL_INTERVAL_MS) {
    state.lastMirrorNoteAt = Date.now();
    await note(root);
  }
}

/** What the request-and-watch step hands the rest of the poll. */
interface PollInputs {
  liveConfig: TumwaterConfig;
  mainHead: string;
  now: number;
}

/** Stamp the poll heartbeat (src/paths.ts heartbeatPath): this pid and the poll's start time, so
 * an observer can tell a poll loop that has stopped from one that is merely idle. A small file,
 * rewritten each poll, rather than a rewrite of the larger orchestrator.json. Best-effort: a
 * failed write costs the heartbeat, never the poll. */
export function stampHeartbeat(root: string, now: number = Date.now()): void {
  try {
    writeJsonAtomic(heartbeatPath(root), { pid: process.pid, lastPollAt: now });
  } catch {
    // Best-effort, like the maintenance marker: a full disk must not end the team.
  }
}

/** Whether the director is busy with a run right now — the automatic director-prompt
 * requesters' (check declaration, PRINCIPLES.md consolidation) busy gate. Reads the director
 * runner's `state.running`, which the launch pass reserves before the permit wait: true while
 * the run is PARKED for a permit as well as while it is in flight (plans/director-counts.md
 * part 1/6 — the run now takes a permit, so a busy director can wait like any run). */
function directorRunBusy(ctx: PollContext): boolean {
  return ctx.runners.find((r) => r.role === DIRECTOR_ROLE)?.state.running === true;
}

/** Live-reload, the director-queue migration, notify/retention/launchservices, CLI request
 * markers, abort settling, the branch-divergence watch, and the over-cap PRINCIPLES.md
 * consolidation request (one assignment
 * at a time; the doctor `principles` row and the `principlesTruncated` key stay the diagnostic).
 * Writes state.warnedBranchDivergence. */
export async function pollRequestsAndWatch(ctx: PollContext, state: PollState): Promise<PollInputs> {
  const { root, mainBranch, runners } = ctx;
  // The heartbeat first, so a pass below that blocks the loop leaves it stale (status-data.ts
  // pollStallForPoll reads that as "the poll has stopped").
  stampHeartbeat(root);
  // The director-queue migration (plans/director-counts.md 6/6) runs before any queue read
  // below — the issue scan's listing, the scheduling counts — so a prompt an older installed
  // CLI still drops at the inbox root joins inbox/director/ on this poll. It never throws.
  migrateRootInboxPrompts(root);
  // Live-reload tumwater.json — the single reload point shared by all roles.
  // src/orchestrator/config-live.ts owns the last-known-good retention and the edge-triggered
  // warnings/events around it.
  const liveConfig = ctx.liveReload.poll();
  // The notify command rides the same last-known-good reload (src/events/event-notify.ts): a live
  // `config set notify` edit takes effect on the next poll, no restart.
  ctx.notifier.update(liveConfig);

  // Live session retention (the last restart-only setting): the edge-triggered
  // retention_changed event, the once-per-day gate, and the prune itself live in
  // src/orchestrator/retention.ts. The live config (last-known-good while the file is broken or
  // missing) drives the check, like the budget gate.
  ctx.retentionPruner.poll(root, liveConfig.sessionRetentionDays);
  // The orphan self-reap (doctor-orphans.ts): the throttled sweep pollOrphanReap owns — kill
  // each listed orphan old enough that no live run can still own it, at most once per
  // interval. This await holds the poll step, so a slow scan cannot overlap the next poll's.
  await pollOrphanReap(root, state);
  // The stale-refusal self-heal: lift a refusal whose own note names a prerequisite that has
  // landed, so the entry is claimable in the same poll and the indigo refused alert clears.
  await pollRefusalHeal(root, state);
  // The mirror's own loss note: one dated line under each open entry mirroring an issue GitHub
  // closed upstream, lifted when the issue is listed open again, so the operator steering the
  // backlog sees why the entry is stranded where they are already reading.
  await pollMirrorNote(root, state);
  // The GitHub issues scan (src/github/issue-scan.ts): an hourly read of the project's open issues
  // through the operator's gh. The clock keeps it to one scan per interval, and a failed scan only
  // warns.
  await pollGithubIssues(root, liveConfig, state.githubScan, ctx.warn);
  // The remote-CI ref watch (src/observer/remote-ci-watch.ts): queues one ci wake a few minutes
  // after the remote-tracking base ref moves, once per new sha. Same poll, so a due wake is
  // consumed here.
  await pollRemoteCiRef(root, liveConfig, state.remoteCiRef);
  // A missing or stale opencode catalog is refetched at most once an hour while opencode is routed.
  ctx.opencodeCatalogRefresh.poll(liveConfig);

  // launchservicesd's Mach-port budget (src/process/launch-services.ts owns it):
  // a background sample at most every 15 minutes, and a warning days before the kernel
  // kills the daemon and wedges the Mac's GUI session. Never awaited — a poll does not
  // wait on `top`.
  void ctx.launchServicesWatch?.poll();

  // Consume CLI request markers: a reset-counters request, a wake request, a forced-restart
  // request, a model-check re-check request (before pollGatesAndHolds runs the model-check
  // poll, so a
  // requested re-check takes effect on the same poll), and per-role abort requests.
  consumeResetRequest(root, runners);
  consumeWakeRequest(root, runners);
  consumeRestartRequest(root, ctx.redeploy);
  consumeReclaimRequest(root, ctx.reclaim);
  consumeModelCheckRequest(root, ctx.modelCheck);
  consumeAbortRequests(root, runners, abortableMerges(ctx.merges));

  // branchHead reads the ref files first (microsecond-scale; this runs every poll) and
  // spawns `git rev-parse` only when they cannot resolve it. "" means main does not exist
  // yet — isEligible treats an empty head as "no wake".
  const mainHead = (await branchHead(root, mainBranch)) ?? "";
  // Branch-divergence watch, once per poll: the team keeps fast-forwarding the branch it
  // resolved at startup — the safe behavior, since role worktrees are based on it — and one
  // warning names the divergence instead of leaving it mysterious. Back on the target branch
  // re-arms the check.
  const liveBranch = await currentBranch(root);
  if (liveBranch !== null && liveBranch !== mainBranch) {
    if (!state.warnedBranchDivergence) {
      state.warnedBranchDivergence = true;
      ctx.warn(`your checkout moved to ${liveBranch} — the team keeps merging into ${mainBranch}`);
    }
  } else {
    state.warnedBranchDivergence = false;
  }
  // PRINCIPLES.md over its prompt cap: the orchestrator queues the director (the role allowed
  // to edit PRINCIPLES.md) a one-shot consolidation prompt instead of the team surfacing the
  // old standing amber `principles-truncated` alert. `principlesBlockOverCap` is stat-cached
  // per root, so the under-cap common case is one cheap read per poll; the queued/busy/pin
  // checks inside keep an over-cap episode to one assignment at a time. An enqueue failure
  // only warns — it never ends the poll loop.
  {
    const consolidation = await requestPrinciplesConsolidation(root, {
      directorBusy: directorRunBusy(ctx),
    });
    if (!consolidation.requested && consolidation.error) {
      ctx.warn(`could not queue the PRINCIPLES.md consolidation: ${consolidation.error}`);
    }
  }
  // No deterministic check declared: the orchestrator queues the director one declaration prompt
  // (src/prompt/check-declaration-request.ts) instead of leaving the operator the amber warning.
  // The retry gate keeps a project with nothing to verify to one director run a day per main head.
  {
    const declaration = await requestCheckDeclaration(root, liveConfig, {
      directorBusy: directorRunBusy(ctx),
      mainHead,
    });
    if (declaration.error) {
      ctx.warn(
        declaration.requested
          ? `the check declaration was queued, but recording the attempt failed: ${declaration.error}`
          : `could not queue the check declaration: ${declaration.error}`,
      );
    }
  }
  return { liveConfig, mainHead, now: Date.now() };
}

/** One poll's gate verdicts (src/gates/gate-polls.ts) plus the failure-hold views derived
 * from them. */
type PollGates = ReturnType<typeof pollTeamGates> & {
  teamHeldProviders: ReadonlySet<string | undefined>;
  teamHeldPairs: ReadonlySet<string>;
  /** Fresh reads for the permit-time closures: they run after later polls have advanced
   * gateStates.teamHold, so they re-derive from the LATEST poll's map, not this snapshot. */
  teamHeldNow: () => ReadonlySet<string | undefined>;
  reviewHeldNow: () => boolean;
  roleProviders: Map<string, string | undefined>;
  rolePairs: Map<string, string>;
  /** The roles the model check holds this poll (empty while the check is off). */
  modelCheckHeld: ReadonlySet<string>;
};

/** The team's gates and alarms, one poll of the family (src/gates/gate-polls.ts): the daily
 * budget gate — with its derived-state publish and the fallback handback to the primary — the
 * operator and per-role pause gates, quiet hours, the team-wide failure hold, and the two
 * observational storm alarms. The family's cross-poll memory lives in gateStates, advanced in
 * place. The failure hold is deliberately not among the returned verdicts — its provider scope
 * (teamHeldNow) re-derives from the LATEST gateStates.teamHold at permit time, so a waiter
 * granted its permit after later polls ran meets the provider hold as it stands then; a
 * model-load hold's PAIR scope (teamHeldPairs) is this poll's snapshot and does not re-derive —
 * a waiter met after later polls still reads this poll's pair set.
 * Writes state.diskHeld. */
export function pollGatesAndHolds(
  ctx: PollContext,
  state: PollState,
  { liveConfig, now }: PollInputs,
): PollGates {
  const { root, runners, gateStates } = ctx;
  const modelCheck = ctx.modelCheck;
  const gates = pollTeamGates(gateStates, {
    root,
    runners,
    liveConfig,
    modelsPath: ctx.modelsPath,
    now,
    info: ctx.info,
    reclaim: ctx.reclaim,
    ...(modelCheck !== null
      ? {
          modelCheckFailed: (pair: string) => modelCheck.failed(pair),
          modelCheckVerified: (pair: string) => modelCheck.verified(pair),
        }
      : {}),
  });
  // The model check (src/model-check/model-check-gate.ts), after the budget gate has assigned
  // each runner the config its next run uses: re-key to the pairs in use (the primaries of the
  // tiers it moved included), start the due probes in the background, and hold the roles whose
  // pair has not answered.
  const modelCheckHeld: ReadonlySet<string> =
    modelCheck?.poll({
      runners,
      liveConfig,
      roleConfig: gates.roleConfig,
      checkMoved: gates.checkMoved,
      info: ctx.info,
    }) ?? new Set<string>();
  // The latest poll's disk verdict, hoisted for runStartHeld's permit-time reads
  // (plans/disk-floor.md, part 1/4).
  state.diskHeld = gates.diskHeld;
  // Publish the permit pool's live state (plans/provider-concurrency.md §8): observers
  // (status, GUI) read one file instead of coupling to this Semaphore, and the team
  // line shows the team total. Written only when it changes, like budget and disk. The
  // check-permit pool rides along, so status can show checks
  // running and waiting while merges stall. The workspace pool's live state rides along too:
  // one small slots.json read per poll, and publishInfoFields rewrites the info file only
  // when a value changed.
  publishInfoFields(root, ctx.info, [
    ["permits", ctx.semaphore.snapshot()],
    ["checkPermits", checkPermitSnapshot()],
    ["slotPool", slotPoolSnapshot(root)],
  ]);

  // The failure hold, keyed per provider (PLANS.md 2026-10-05): a role is held when ITS
  // run model's provider stands under a hold. A model-load hold that names its pairs is the
  // exception (PLANS.md "One unavailable model pair stops only the roles on that pair",
  // part 2/2): it holds exactly the roles on the pairs whose model failed to load, and a
  // role on another model at the same provider keeps running — heldProviders skips that
  // provider, and heldPairs is the pair scope the scheduling and start passes read. A hold
  // on the reviewer's provider parks only the owed post-merge review runs, never a role start,
  // verify or landing. Key presence in the
  // map is relapse memory, not a hold: heldProviders() reads only standing holds (`until`
  // non-null), so a lifted hold never keeps blocking.
  const teamHeldProviders = heldProviders(gateStates.teamHold);
  const teamHeldNow = () => heldProviders(gateStates.teamHold);
  const teamHeldPairs = heldPairs(gateStates.teamHold);
  // The reviewer's seam is read from the config merges actually review under — the poll's
  // roleConfig, which a used-up claude window or the cap has already moved to a fallback —
  // so a reviewer that left claude no longer parks the owed post-merge review runs on the
  // claude hold. Its PAIR is the model-load scope: a standing model-load hold naming the
  // reviewer's pair parks the review runs, because the review run would fail to load the same
  // model — exactly as the provider-wide kinds do via reviewHoldKey.
  const reviewSeamKey = reviewHoldKey(gates.roleConfig);
  const reviewSeamPair = reviewPairKey(gates.roleConfig);
  return {
    ...gates,
    teamHeldProviders,
    teamHeldNow,
    teamHeldPairs,
    // `modelCheck.poll` ran above in this same poll, so its verdict is this poll's: the
    // failed-or-checking reviewer pair parks the review runs beside the reviewer's provider hold
    // and its model-load pair hold.
    reviewHeldNow: () =>
      liveConfig.review.enabled &&
      (teamHeldNow().has(reviewSeamKey) ||
        teamHeldPairs.has(reviewSeamPair) ||
        (modelCheck?.reviewHeld() ?? false)),
    roleProviders: new Map(runners.map((r) => [r.role, r.runProvider()])),
    rolePairs: new Map(runners.map((r) => [r.role, seamPairName(r.runConfig())])),
    modelCheckHeld,
  };
}

/** Self-redeploy (src/redeploy/redeployer.ts): with main's head in hand, let the state
 * machine observe it. `hold` starts no new runs at all — director included; a restart
 * takes effect within the drain's window plus a bounded merge hand-off, and its prompt waits
 * in the inbox for the new build — while the green check/compile/drain run in the
 * background. That covers runs reserved before the hold too: a waiter parked in the
 * semaphore queue that is granted a permit mid-drain meets the closed start gate
 * (runStartHeld), releases the permit, and hands its reservation back so it re-schedules
 * once the hold lifts or on the new build. `restart` means dist/ already holds the new
 * build: stop scheduling, abort whatever role runs the drain gave up waiting for — the
 * permit holders; they resume on the new build — and return true. A director run can never
 * be in flight here — poll only returns `restart` once it has finished. (holdForRestart keeps
 * the previous poll's verdict until this one's is in: resetting it before the await
 * would open the gate for a waiter granted a permit while poll runs.)
 * Main watch (src/baseline/main-watch.ts): records the full check's verdict on main's new
 * tip in the background; nothing here waits for it. Writes state.restart and
 * state.holdForRestart; returns whether the loop should stop. */
export async function pollRedeploy(
  ctx: PollContext,
  state: PollState,
  { liveConfig, mainHead, now }: PollInputs,
): Promise<boolean> {
  const { redeploy } = ctx;
  if (!ctx.onceMode) ctx.mainWatch.poll(mainHead, state.holdForRestart || state.diskHeld, liveConfig);
  if (!redeploy) return false;
  const action = await redeploy.poll(
    await redeployTarget(ctx.root, mainHead, redeploy.build.sha, watchVerifiesMain(ctx.root, liveConfig)),
    {
      abortable: [...ctx.permitHolders].filter((r) => r.resumes).length,
      waitedOut: [...ctx.permitHolders].filter((r) => !r.resumes).length,
      roleRunP75Ms: p75RunDurationMs(ctx.roleRunDurationsMs),
    },
    liveConfig.autoRestart,
    now,
  );
  // The tip beside the target: a tip no passing check covers yet is published as waitingForCheck.
  await redeploy.noteTip(mainHead);
  publishInfoFields(ctx.root, ctx.info, [["build", redeploy.status(now)]]);
  if (action === "restart") {
    state.restart = true;
    // Only permit holders have a pi run to cut off (the waited-out director runs are
    // guaranteed finished by then — the drain holds while any is in flight): a parked waiter
    // meets the closed start gate whenever the shutdown hands it a permit, so it needs no
    // abort — and aborting for it alone would also cut off an in-flight merge that no
    // permit-holding run put at stake. The role-only controller keeps that promise: the
    // merge, wired to the full signal, runs on into the hand-off window the wait announces
    // (BUGS.md 2026-09-30).
    if (ctx.permitHolders.size > 0) ctx.internalRoleStop.abort();
    return true;
  }
  state.holdForRestart = action === "hold";
  return false;
}

/** The merge pipeline's per-poll context (merge-pipeline.ts's MergePipelineContext): the poll's
 * root, branch, signal, semaphore, runners and configs, with the start gate the merge drain and
 * the launch pass's review arm both read — mergeStartHeld's shared rule: a restart/disk hold
 * counts against every role, while the reviewer hold parks only the no-role form (the review
 * starts), never a named entry. Built once per poll and shared by pollMergeDrain and
 * pollSchedule's launch wiring, so the two cannot drift. */
function buildMergeContext(
  ctx: PollContext,
  state: PollState,
  liveConfig: TumwaterConfig,
  gates: PollGates,
): MergePipelineContext {
  const { root, mainBranch } = ctx;
  return {
    root,
    mainBranch,
    signal: ctx.signal,
    semaphore: ctx.semaphore,
    runners: ctx.runners,
    liveConfig,
    roleConfig: gates.roleConfig,
    directorConfig: liveConfig,
    startHeld: (role) => mergeStartHeld(runStartHeld(state), gates.reviewHeldNow(), role),
  };
}

/** Merge queue 3/5 — drain the durable merge queue while neither a restart nor a disk hold is
 * pending (the scheduler's WHEN; merge-drain.ts owns the HOW — the verification stage, its
 * merge slot, and the dedupe against main). A restart or disk hold stops the whole drain, as it
 * starts no run; what is already in flight carries on, and a verify parked for its permit
 * meets the same start gate as a parked run when the permit comes. A hold on the reviewer's
 * provider parks nothing in the drain — no merge entry is held by the reviewer (its hold parks
 * only the review starts the scheduling pass owes, plans/review-as-run.md part 2d). */
export async function pollMergeDrain(
  ctx: PollContext,
  state: PollState,
  { liveConfig }: PollInputs,
  gates: PollGates,
): Promise<void> {
  if (state.holdForRestart || state.diskHeld) return;
  await drainMergeQueue(buildMergeContext(ctx, state, liveConfig, gates), ctx.merges);
}

/** The scheduling pass: the deferral inputs feed pollRunnerReasons, whose reasons map
 * launchDueRuns starts runs from and whose reviews map (the entries its `review` reasons
 * claimed, plans/review-as-run.md part 2d) it starts the review runs from. */
export async function pollSchedule(
  ctx: PollContext,
  state: PollState,
  { liveConfig, mainHead, now }: PollInputs,
  gates: PollGates,
): Promise<void> {
  const { root, runners, gateStates, mainBranch } = ctx;
  // The plan role's stop count reads `## Planned` as it will be once every unmerged change
  // merges (refreshPendingPlans, plans/duplicate-plans.md "Decision" 1): one refresh per poll
  // before the deferral inputs, so a pin written by a merge this poll is seen before the
  // plan deferral decides. A git failure leaves the previous snapshot in place and never
  // throws into the poll.
  await refreshPendingPlans(root, mainBranch);
  const inputs = pollDeferralInputs(root, runners, liveConfig, gateStates, gates, ctx.breakerNow());
  const { reasons, reviews } = await pollRunnerReasons({
    root,
    mainBranch,
    runners,
    once: ctx.once,
    now,
    mainHead,
    userPaused: gates.userPaused,
    quietNow: gates.quietNow,
    pausedRoles: gates.pausedRoles,
    capPaused: gates.capPaused,
    maintenanceQuota: gates.maintenanceQuota,
    bootstrapHeld: gates.bootstrapHeld,
    budgetPausedRoles: gates.budgetPausedRoles,
    probeRoles: inputs.probeRoles,
    roleQuietHeld: gates.roleQuietHeld,
    holdForRestart: state.holdForRestart,
    diskHeld: state.diskHeld,
    heldProviders: gates.teamHeldProviders,
    windowHeldProviders: windowHeldProviders(gateStates.teamHold),
    roleProviders: gates.roleProviders,
    heldPairs: gates.teamHeldPairs,
    rolePairs: gates.rolePairs,
    openBugsNow: inputs.openBugsNow,
    workBacklogOpen: inputs.workBacklogOpen,
    planBacklogFull: inputs.plansFull,
    deferredDue: ctx.deferredDue,
    workMergedSince: ctx.workMergedSince,
    modelCheckHeld: gates.modelCheckHeld,
    // The reviewer hold this poll (part 2d): a held review is not owed — the owning runner
    // authors instead, and the owed map stays empty.
    reviewsHeld: gates.reviewHeldNow(),
  });
  const modelCheck = ctx.modelCheck;
  launchDueRuns({
    root,
    reasons,
    reviews,
    // The review run's permit-time gate: the drain's retired no-role start gate — a restart or
    // disk hold, or the reviewer hold landing while the review waited. The role-run gate's
    // provider-storm and model-check arms do not join (the review runs on the reviewer seam).
    reviewStartHeld: () => mergeStartHeld(runStartHeld(state), gates.reviewHeldNow()),
    // roleSignal, not signal: the timed run wrapper watches the full signal PLUS the
    // role-only stop, exactly as the pre-extraction inline pass did — the restart drain's
    // give-up abort must also turn away a waiter granted its permit at that moment.
    signal: ctx.roleSignal,
    gateStates,
    breakerPolicy: ctx.breakerPolicy,
    breakerNow: ctx.breakerNow,
    probePair: inputs.probePair,
    probeRoles: inputs.probeRoles,
    budgetActive: gates.budgetActive,
    semaphore: ctx.semaphore,
    permitHolders: ctx.permitHolders,
    inFlight: ctx.inFlight,
    roleRunDurationsMs: ctx.roleRunDurationsMs,
    startHeld: (role) =>
      runStartHeld(state) ||
      // The model check's LATEST verdict (the gate keeps the newest poll's held set), so a
      // waiter parked before its pair failed does not start on it.
      (modelCheck?.held.has(role) ?? false) ||
      // The team-failure hold, as the same shared rule the scheduling pass applies (team-hold.ts
      // heldStarts — the director honors only the subscription-window hold; every other role is
      // held by ITS provider's storm or, under a model-load hold that names its pairs, by ITS
      // pair). Recomputed per waiter from the live teamHold, so a hold that lands mid-poll
      // (a model-load failure) is honored by a waiter still in the queue.
      heldStarts(role, gates.roleProviders.get(role), gates.rolePairs.get(role) ?? "", windowHeldProviders(gateStates.teamHold), gates.teamHeldNow(), gates.teamHeldPairs),
    // A run that ended without changes and without declaring nothing-to-do (2026-10-30 Flint),
    // or failed before its model replied (2026-10-29 deepinfra), is the shape a serving fault
    // takes: have the model check look at its pair again. A run still waiting on its reply
    // reaches the check sooner, through the check's own poll (RoleRunner.unansweredRunPair).
    ...(modelCheck !== null ? { suspectPair: (pair: string) => modelCheck.suspect(pair) } : {}),
  });
}

/** Priority headroom, then once mode's exit; returns whether the loop should stop. Writes
 * state.lastReserve and, in once mode, fires internalStop. */
export async function pollReserveAndExit(ctx: PollContext, state: PollState, { liveConfig }: PollInputs): Promise<boolean> {
  const { root, runners, semaphore } = ctx;
  // Priority headroom (plans/parallel-work-instances.md part 7/7): withhold a few permits
  // from maintenance while a work role has work to take, so a due work run never waits out
  // a whole maintenance run. Sized after the launch pass, so a runner launched this poll
  // already reads as running and reserves nothing for itself.
  const reserve = workReserveCount(root, runners, {
    maxConcurrent: liveConfig.maxConcurrent,
    enabled: new Set(runners.filter((r) => runnerEnabled(r.config, r.role)).map((r) => r.role)),
    instancesOf: (base) => configuredInstances(liveConfig, base),
  });
  semaphore.setReserve(reserve);
  // The maintenance permit floor (PLANS.md 2026-11-19), the mirror of the reserve set just
  // above: while maintenance holds fewer permits than this, the longest-parked maintenance run
  // takes the next freed permit ahead of every work run, the reserve notwithstanding. Sized as
  // the same third of the team cap the reserve is capped at, so neither side claims more than a
  // third — 2 at the default 6, 1 at 4, 0 at cap 1 where a floor would be the whole team.
  semaphore.setFloor(maintenanceFloorCount(liveConfig.maxConcurrent));
  // Persist the cap-1 share state so an auto-restart resumes a parked maintenance waiter's
  // place: written only when the state changed, and never after a restart's drain.
  const share = semaphore.shareState();
  const shareKey = JSON.stringify(share);
  if (state.lastShareState !== shareKey) {
    writeSemaphoreShareStateBestEffort(root, share);
    state.lastShareState = shareKey;
  }
  if ((state.lastReserve === 0) !== (reserve === 0)) {
    ctx.emit({ source: TUMWATER_SOURCE, type: "permit_reserve", reserve });
  }
  state.lastReserve = reserve;

  // Once mode's exit: every enabled role settled, no run in flight, and no live merge pin
  // with no merge in flight for one full poll cycle — then fire the internal stop, the same
  // graceful shutdown the restart drain uses (the `finally` awaits in-flight merge tasks to
  // the end). The one-poll-cycle requirement is the guard against dropping a queued-but-
  // not-yet-started merge: a stop that arrives during the shutdown drain drops the queue
  // entry, so the slot gets its poll to pick the entry up before the stop is trusted.
  // The waiting changes are the LIVE PINS (readMergePins), not the queue directory: a
  // production run writes no queue file (part 3e/7), so the old count read 0 even while pins
  // waited and a non-empty queue dir with no live pin never held the round. The count is the
  // honest source of "every waiting change merged or cleared." Read it only in once mode: a
  // daemon round (`once.active` false) makes exitReady return false regardless of the count, so
  // the pin enumeration — a `for-each-ref` spawn the drain already did earlier this same poll —
  // would cost a redundant read every poll for a value that is never used.
  const livePins = ctx.once.active ? (await readMergePins(root)).entries.length : 0;
  if (
    ctx.once.exitReady({
      runs: ctx.inFlight.size,
      merges: mergeTasks(ctx.merges).length,
      queuedMerges: livePins,
    })
  ) {
    ctx.internalStop.abort();
    return true;
  }
  return false;
}
