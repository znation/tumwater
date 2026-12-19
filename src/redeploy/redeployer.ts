import type { BuildInfo, BuildStaleness, BuildStatus, RestartHold, RestartHoldStage } from "../build/build-info.js";
import { TUMWATER_SOURCE } from "../events/events.js";
import type { CompileResult } from "../build/build-stage.js";
import type { HarnessEventInput } from "../events/events.js";
import { errorMessage, stripTerminalControls } from "../text/text.js";
import { shortSha } from "../text/format.js";
import { HOUR_MS } from "../text/datetime.js";
import { mainRedPhrase } from "../text/phrases.js";
import {
  type AutoRestartRecord,
  type InFlightCounts,
  type RedeployAction,
  type RedeployDeps,
  RESTART_COOLDOWN_HOURS,
  RESTART_COOLDOWN_MS,
  RESTART_DRAIN_MAX_MS,
  RESTART_URGENT_COOLDOWN_MIN,
  RESTART_URGENT_COOLDOWN_MS,
  STALE_ESCALATE_AFTER_MS,
  STALE_ESCALATE_EVERY_MS,
} from "./redeploy-policy.js";
import { MirrorSteps, PrewarmProbes, track, type Tracked } from "./redeploy-probes.js";

/** The self-redeploy STATE MACHINE (see redeploy-policy.ts for the policy it decides with and
 * the behavior contract both halves serve): one Redeployer per orchestrator process. The
 * production effects wiring is createRedeployer in redeploy.ts. */

/** Event input as the orchestrator logs it (logEvent stamps ts). */
export type RedeployEvent = HarnessEventInput;

/** Wrap the event sink so an unwritable feed cannot throw out of the redeploy state machine.
 * `poll` runs inside the orchestrator's catch-less poll loop and `forceRestart` inside the
 * restart-marker consumer's, so a `logEvent` throw (ENOSPC, EACCES, the path replaced by a
 * directory) on the first build_stale/restart_refused/restart_blocked transition would end the
 * team, and for a forced restart leave its marker unacknowledged — the same "logging must not
 * throw" policy the orchestrator poll body's `emit` and the abort-request consumer apply. The
 * redeploy wiring (redeploy.ts's redeployDeps) wraps its sink with this too: the green and
 * witness checks call that sink from inside checkMainBaseline's run hook, whose throw would
 * reject the whole check and make the redeployer treat a green main as a check that could not
 * run. The state change the event describes has already applied, so the failed write is
 * swallowed here but still made loud on stderr, the fallback warnEventBestEffort uses when the feed
 * cannot take a warning. */
export function bestEffortLog(log: (event: RedeployEvent) => void): (event: RedeployEvent) => void {
  return (event) => {
    try {
      log(event);
    } catch (err) {
      // A terminal boundary: the error text can carry control characters. Sanitize like
      // terminal.ts's say()/fail(), so the fallback line cannot drive the operator's shell.
      process.stderr.write(
        `tumwater: could not record ${event.type} event: ${stripTerminalControls(errorMessage(err))}\n`,
      );
    }
  };
}

/** The runs a drain waits for: resumable and waited-out runs alike hold the restart back. */
function runsInFlight(inFlight: InFlightCounts): number {
  return inFlight.abortable + inFlight.waitedOut;
}

/** The redeploy state machine — one per orchestrator process. `poll` is called every scheduler
 * cycle with main's current head and how many role/director runs are in flight, and returns what
 * to do; it never throws and never awaits anything slower than a git query. */
export class Redeployer {
  private lastHead: string | null = null;
  private staleness: BuildStaleness | null = null;
  /** Main's tip as noteTip last saw it, and the build's staleness against it. Differs from
   * lastHead only while redeploy's target is an older passing commit (redeployTarget). */
  private lastTip: string | null = null;
  private tipStaleness: BuildStaleness | null = null;
  /** The head a restart is pending for. */
  private pendingHead: string | null = null;
  /** When the team's current unbroken hold began — 0 when it is not being held. The drain
   * deadline is measured from here and NOT from when the current head became pending: a busy
   * self-hosting team merges while it drains, and giving each new head its own full window
   * handed the same in-flight runs another 30 minutes every time main moved. On 2026-09-08 that
   * held the team for 38 minutes under a 30-minute cap and reported the last 30 (BUGS.md).
   * Nothing new starts during a hold, so the runs a drain waits on can only be the ones it
   * began with — one window is all they are owed. */
  private drainSince = 0;
  /** The drain window captured when the current hold began: the team's observed p75 run
   * duration when the orchestrator has enough samples, else the cold-start RESTART_DRAIN_MAX_MS.
   * Captured once per unbroken hold so a sample change mid-episode cannot move a deadline that
   * is already running (see drainSince). */
  private drainWindowMs = 0;
  private green: Tracked<boolean> | null = null;
  private compiled: Tracked<CompileResult> | null = null;
  /** The head whose compile already warned that it could not run (a rejection or a thrown
   * compile — neither is a verdict about the tree) — one warning per episode, mirroring
   * checkFailedHead. */
  private compileFailedHead: string | null = null;
  /** The hold stages that already logged `restart_pending` for one head — one in-progress state
   * event per head and stage, not one per doomed retry: a rejection drops the episode and the
   * next poll starts a fresh one, which would otherwise re-emit "checking" and "compiling" on
   * every poll while the environment stays broken (BUGS.md 2026-09-28). Cleared when an episode
   * ends in a state other than a hold (a refusal or a completed restart), so a later episode for
   * the same head is a real transition again. */
  private loggedHold: { head: string; stages: Set<RestartHoldStage> } | null = null;
  /** The stage the current hold is in and when it entered it — status() publishes it as
   * BuildStatus.restartHold, so a held team says what it is waiting on instead of showing every
   * role idle (2026-10-30). Null whenever poll is not holding. */
  private holdStage: RestartHold | null = null;
  /** A head whose restart was blocked (red main, compile failure, swap error): no retry until
   * main moves — the warning was logged once. */
  private blockedHead: string | null = null;
  /** Why, in a few words, for status() to publish alongside the staleness verdict. */
  private blockedReason: string | null = null;
  /** Process-lifetime latch: the running build is self-divergent — its own check accepted a tip
   * its own build rejected (see blockSelfDivergent). Unlike blockedHead (per head, so a moved
   * main re-enters the episode), this survives every tip: the divergence is a property of the
   * running binary, not the head. It exists to keep the self-divergence diagnostic to ONE
   * warning for the life of the process rather than re-emitting it on every tip (the 20× cluster
   * BUGS.md 2026-11-14 was filed against); the per-head block() still latches so a frozen main
   * stays quiet. A clean tip a self-divergent build CAN compile still reaches the swap and
   * self-heals — the dedup does not gate the episode, so nothing is pinned behind it; the latch
   * is simply cleared on a completed swap (the process exits right after). */
  private selfDiverged = false;
  /** When the last completed auto-restart landed (epoch ms), or null when none yet — copied from
   * restartRecord at construction and updated when this process completes one. The cooldown is
   * measured from here on every poll (BUGS.md 2026-09-11). */
  private lastAutoRestartAt: number | null = null;
  /** The operator's forced-restart request (the dashboard's build-stale alert's refresh
   * button): one armed flag, consumed by the next poll that reaches the cooldown check. Its
   * lifetime is the pending restart it targeted: the poll that sees the build go fresh clears
   * it, so an evaporated press cannot waive a later stale head's deferral (BUGS.md 2026-09-30). */
  private forcedRestart = false;
  /** When the current unbroken stale episode began (epoch ms), or null while the build is fresh.
   * Deliberately head-independent: main moving under a stale build CONTINUES the episode rather
   * than restarting the clock, because the team's predicament — running code main has left
   * behind — is the same whatever the head, and a per-head clock is exactly what let the
   * 2026-09-29 pin produce 109 warnings without ever saying the pin was the story. In-memory,
   * per process: a completed restart (and the process exit that follows it) is a new world. */
  private staleSince: number | null = null;
  /** When a restart attempt last failed during the current stale episode, or null. The
   * escalation's second condition: a stale build with NO failed attempt is a cooldown deferral
   * or an intentional off switch, not a pin. Set by noteFailure from every dead-end shape
   * EXCEPT a red-main verdict, which is a correct deferral rather than a failure. */
  private lastRestartFailureAt: number | null = null;
  /** When the sustained-pin warning last fired, or null — spaces the repeats (see
   * escalateIfSustained). Cleared with the episode. */
  private lastEscalationAt: number | null = null;
  /** The cooldown deadline the current episode's deferral was last warned about — one warning
   * per distinct deadline, not one per poll and not one per head: the cooldown condition is
   * head-independent, so a merge mid-cooldown adds no new information (BUGS.md 2026-09-19).
   * Keyed to the deadline rather than a bare flag so an urgency onset mid-episode — the running
   * build's red verdict arriving after the ordinary warning (BUGS.md 2026-09-30) — is a real
   * transition and warns once more with the earlier deadline. Cleared when the deadline lapses,
   * so the next episode warns once. */
  private cooldownWarnedUntil: number | null = null;
  /** The ordinary cooldown deadline whose urgent lapse has already warned: when the red-carved
   * deadline sits in the past, the deferred-branch warning above cannot fire, and the episode
   * would otherwise start with no event naming why the announced deadline was abandoned
   * (BUGS.md 2026-09-30). Keyed to the ordinary deadline — one warning per cooldown, the same
   * discipline as cooldownWarnedUntil. */
  private urgentLapseWarnedFor: number | null = null;
  /** The RUNNING build's own red verdict (the urgency carve-out's input), tracked in the
   * background — poll must never await a suite run. Keyed to the SHA it was asked about: a
   * verdict belongs to one immutable tree, and the SHA changes only when a swap (and with it a
   * new process) replaces the build. A rejected check latches as unknown — never red — so a
   * broken environment leaves the ordinary cooldown standing instead of retrying a doomed git
   * call on every poll. */
  private buildRed: Tracked<boolean | null> | null = null;
  private buildRedSha: string | null = null;
  /** Pre-warm during a cooldown (BUGS.md 2026-09-30): the head whose restart the cooldown defers
   * still gets its green check and staged compile — once per SHA — so the lapse reaches the
   * swap directly instead of paying green-check + compile + drain from zero while the team sits on
   * a build it already knows is stale. The check and compile are the same side-effect-free effects
   * the episode itself runs (mirror worktree, staging dir under .tumwater/build); what the episode
   * adopts is decided by the adopt helpers, not by the pre-warm. The probes themselves live in
   * src/redeploy/redeploy-probes.ts; see there. */
  private readonly probes: PrewarmProbes;
  /** The one gate every green check and compile starts through, pre-warm and episode alike: the
   * mirror worktree they share runs one step at a time (see MirrorSteps). */
  private readonly mirror: MirrorSteps;
  /** The event sink, guarded so a failed write cannot throw out of `poll` or `forceRestart`
   * (see bestEffortLog). */
  private readonly log: (event: RedeployEvent) => void;
  /** The head whose green check already warned that it could not run (a rejection, not a red
   * verdict) — one warning per episode. */
  private checkFailedHead: string | null = null;
  /** Why the last restart attempt was refused because a new generation could not boot here
   * (see refuse), or null when the startup gate last passed. Not latched to a head like
   * blockedHead: the gate is asked again on every poll, so repairing the environment lets the
   * same head proceed without main moving. Also the dedupe key — one `restart_refused` per
   * distinct reason, not one per poll, and head-independent like the cooldown warning: a
   * merge mid-refusal adds no new information. */
  private refusedReason: string | null = null;
  /** The live autoRestart flag as last seen by poll — status() publishes the cooldown reason only
   * while it is on (off means no restart will ever be attempted, so a deadline would mislead). */
  private autoRestartOn = true;

  constructor(
    readonly build: BuildInfo,
    /** False when this project is not the harness itself: the build is then never stale with
     * respect to this main, and poll is a no-op (see isSelfHosted). */
    readonly selfHosted: boolean,
    private readonly deps: RedeployDeps,
    log: (event: RedeployEvent) => void,
    /** Cold-start drain window (default RESTART_DRAIN_MAX_MS): the fallback poll uses until the
     * orchestrator supplies enough observed run durations; a test seam. */
    private readonly drainMaxMs: number = RESTART_DRAIN_MAX_MS,
    /** The completed-auto-restart record (see AutoRestartRecord) — production reads it from its
     * state file at construction via autoRestartRecord(root), tests inject one. */
    private readonly restartRecord: AutoRestartRecord = { lastAt: null, record: () => {} },
  ) {
    this.lastAutoRestartAt = restartRecord.lastAt;
    this.log = bestEffortLog(log);
    this.mirror = new MirrorSteps(deps);
    this.probes = new PrewarmProbes(this.mirror);
  }

  /** What orchestrator.json publishes (see BuildStatus). `now` is the same clock poll was given
   * — a test seam, since the cooldown deadline is only meaningful against it. */
  status(now = Date.now()): BuildStatus {
    const s: BuildStatus = { sha: this.build.sha, builtAt: this.build.builtAt };
    // The release version rides to every observer (orchestrator.json, the dashboards, doctor)
    // exactly when the stamp has one; the commit stays in `sha` either way.
    if (this.build.release !== undefined) s.release = this.build.release;
    if (this.lastHead !== null && this.staleness) {
      s.stale = this.staleness.stale;
      s.aheadCommits = this.staleness.aheadCommits;
      s.checkedHead = this.lastHead;
      this.applyRestartStatus(s, now);
      this.applyWaitingForCheck(s);
    }
    return s;
  }

  /** Why a stale build is still the one running — the pending/blocked/cooldown explanation
   * status publishes beside the staleness verdict (see the branch comments below). */
  private applyRestartStatus(s: BuildStatus, now: number): void {
    // Why a stale build is still the one running. Staleness alone cannot say: a restart that
    // is minutes away and one that was refused hours ago look identical, and on 2026-09-08
    // that gap is what let a blocked restart sit unnoticed while the team ran on stale
    // code (BUGS.md). Mutually exclusive by construction — block() clears the pending head,
    // and an episode cannot start inside the cooldown, so no two branches can hold at once.
    if (this.pendingHead === this.lastHead) {
      s.restartPending = true;
      if (this.holdStage) s.restartHold = { ...this.holdStage };
    } else if (this.blockedHead === this.lastHead && this.blockedReason) s.restartBlocked = this.blockedReason;
    // Inside the post-restart cooldown the team deliberately keeps running on the stale build
    // — say so with a deadline, through the same channel as a refused restart
    // (BUGS.md 2026-09-11).
    // Past it, a startup gate that keeps failing holds the team on the stale build just as
    // surely, and says why the same way (BUGS.md 2026-09-23).
    else if (s.stale && this.autoRestartOn) {
      const { until, urgent } = this.effectiveCooldownUntil(now);
      if (now < until)
        s.restartBlocked =
          this.cooldownPhrase(until) +
          (urgent ? ` (the running version's own commit fails its check — cut to ${RESTART_URGENT_COOLDOWN_MIN} min)` : "");
      else if (this.refusedReason !== null) s.restartBlocked = `the update could not start: ${this.refusedReason}`;
    }
  }

  /** Whether main's tip has code no passing commit carries yet — the uncovered-tip verdict
   * status publishes (the build is current against the newest passing commit, so only the tip
   * can show an uncovered one). */
  private applyWaitingForCheck(s: BuildStatus): void {
    // A tip whose code no passing commit carries yet: nothing above can say so, since the
    // target is the newest passing commit and the build is current against it.
    if (!s.stale && this.lastTip !== null && this.lastTip !== this.lastHead && this.tipStaleness?.stale)
      s.waitingForCheck = { head: this.lastTip, aheadCommits: this.tipStaleness.aheadCommits };
  }

  /** Record main's tip beside the redeploy target poll is given. When the main watch verifies
   * main, the target is the newest commit that passed main's check, so a tip whose check keeps
   * timing out or failing leaves the target — and with it `stale` — behind; status() then
   * publishes the tip as waitingForCheck. Computes the tip's staleness once per moved tip, and
   * not at all on a project that is not the harness itself. */
  async noteTip(tip: string): Promise<void> {
    if (!this.selfHosted || tip === this.lastTip) return;
    this.lastTip = tip;
    this.tipStaleness = tip === "" ? null : await this.deps.staleness(tip);
  }

  /** When the current post-restart cooldown expires (epoch ms), or 0 when none is running. */
  private cooldownUntil(): number {
    return this.lastAutoRestartAt !== null ? this.lastAutoRestartAt + RESTART_COOLDOWN_MS : 0;
  }

  /** The published cooldown reason's opening phrase. Its literal `cooldown until ` prefix is a
   * contract: ui/badges.ts keys the build-stale alert off it with a startsWith check. */
  private cooldownPhrase(untilMs: number): string {
    return `cooldown until ${new Date(untilMs).toISOString()}`;
  }

  /** Arm the operator's forced restart (the dashboard's build-stale alert's refresh button):
   * the next poll that reaches the cooldown check waives the deferral — it nulls the cooldown's
   * start, so the whole episode proceeds now and later polls of it stay un-deferred. It clears
   * ONLY the cooldown — a red main verdict, a failed compile, a swap error, or a boot refusal
   * still blocks through the ordinary paths, and in-flight runs still drain through the
   * ordinary window. One `restart_forced` event records the operator's hand, so the feed shows
   * why an episode started mid-cooldown. */
  forceRestart(): void {
    this.forcedRestart = true;
    this.log({ source: TUMWATER_SOURCE, type: "restart_forced", build: this.build.sha });
  }

  /** Read and clear the forced flag — one-shot: the poll that consumes it acts on it. */
  private consumeForcedRestart(): boolean {
    if (!this.forcedRestart) return false;
    this.forcedRestart = false;
    return true;
  }

  /** Start the RUNNING build's own baseline check in the background when the cooldown is
   * deferring a restart and this process has no verdict for the build SHA yet (BUGS.md
   * 2026-09-30). This is the cold-cache recovery the team-shared cache cannot give by itself:
   * checkMainBaseline only ever runs at main's tip, so a stale build's SHA gains an entry no
   * other way. The witness check costs at most one suite run per process per build SHA — the
   * cache answers every later consult — and its result can only shorten the wait safely: a
   * false red brings forward a restart the episode still gates on the new head's own green
   * check, staged compile, and boot gate; anything but a settled red leaves the ordinary
   * deadline standing. */
  private ensureBuildRedCheck(): void {
    if (this.buildRed !== null && this.buildRedSha === this.build.sha) return;
    this.buildRedSha = this.build.sha;
    this.buildRed = track(this.deps.buildRed(this.build.sha));
  }

  /** The deadline this deferral holds to: the ordinary cooldown, cut to the urgent
   * window when the RUNNING build's own commit carries a settled red verdict (BUGS.md
   * 2026-09-30). The verdict is whatever the background check has produced so far — an
   * unsettled or unknown verdict reads as not-red, so a cold cache leaves the ordinary
   * deadline standing until the check lands — and it is re-consulted on every poll, so a red
   * arriving mid-cooldown shortens the remaining wait immediately. */
  private effectiveCooldownUntil(now: number): { until: number; urgent: boolean } {
    const until = this.cooldownUntil();
    const red =
      this.buildRed !== null &&
      this.buildRedSha === this.build.sha &&
      this.buildRed.done &&
      this.buildRed.result === true;
    if (until === 0 || now >= until || !red) return { until, urgent: false };
    return { until: Math.min(until, (this.lastAutoRestartAt ?? 0) + RESTART_URGENT_COOLDOWN_MS), urgent: true };
  }

  /** Decide this poll's action. `autoRestart` is the live config flag: off keeps the staleness
   * verdict (dashboards still show it) but never drains or restarts. */
  async poll(
    mainHead: string,
    inFlight: InFlightCounts,
    autoRestart: boolean,
    now = Date.now(),
  ): Promise<RedeployAction> {
    this.autoRestartOn = autoRestart;
    if (!this.selfHosted || !mainHead) return this.endDrain();
    await this.observeHead(mainHead, now);
    // The sustained-pin escalation runs BEFORE the early returns below: a latched block on a
    // frozen main never re-enters the episode logic, and that pinned-and-stuck state is exactly
    // what must escalate (BUGS.md 2026-09-29).
    if (this.staleness?.stale && autoRestart) this.escalateIfSustained(now);
    if (!this.staleness?.stale || !autoRestart || this.blockedHead === mainHead) return this.endDrain();

    const cooldown = this.cooldownStage(mainHead, now);
    if (cooldown !== null) return cooldown;
    const start = await this.startEpisode(mainHead, inFlight, now);
    if (start !== null) return start;
    const green = this.greenStage(mainHead, now, inFlight);
    if (green !== null) return green;
    const compile = this.compileStage(mainHead, now, inFlight);
    if (compile !== null) return compile;
    return this.drainAndSwap(mainHead, inFlight, now);
  }

  /** Observe a moved main head (a no-op on an unchanged head): update staleness, log build_stale
   * on the fresh transition, run the sustained-pin clock and its forced-restart waiver, and drop
   * any restart pending for a superseded head. */
  private async observeHead(mainHead: string, now: number): Promise<void> {
    if (mainHead !== this.lastHead) {
      const wasStale = this.staleness?.stale ?? false;
      this.lastHead = mainHead;
      this.staleness = await this.deps.staleness(mainHead);
      const stale = this.staleness?.stale ?? false;
      if (stale && !wasStale) {
        this.log({
          source: TUMWATER_SOURCE,
          type: "build_stale",
          build: this.build.sha,
          head: mainHead,
          aheadCommits: this.staleness?.aheadCommits ?? 0,
        });
      }
      // The sustained-pin clock (see staleSince): a moved main under a stale build continues the
      // episode rather than restarting it, and the episode's end clears the escalation schedule.
      if (stale && this.staleSince === null) this.staleSince = now;
      else if (!stale) {
        this.staleSince = null;
        this.lastEscalationAt = null;
        // The build going fresh ends the stale episode the forced restart was pressed into:
        // the pending restart it targeted is gone, so the armed flag dies with it. A later
        // stale head is a new pending restart whose deferral only a fresh press waives
        // (BUGS.md 2026-09-30).
        this.forcedRestart = false;
      }
      // A moved main supersedes any restart in progress for the previous head: its compile
      // (if running) finishes into its own staging dir and is simply never swapped in. Its
      // running step keeps the mirror until it settles, so the new head's check waits for it.
      if (this.pendingHead !== null && this.pendingHead !== mainHead) this.clearPending();
    }
  }

  /** The restart cooldown / forced-restart waiver gate: while the deferral holds, warn once, keep
   * the team running on the stale build, prewarm the deferred head's green check and compile, and
   * end any drain. Once lapsed, say why a red running build starts the episode early. Returns
   * null when the cooldown has passed and the episode may begin. */
  private cooldownStage(mainHead: string, now: number): RedeployAction | null {
    // Completed auto-restarts are rate-limited to one per RESTART_COOLDOWN_MS (BUGS.md 2026-09-11):
    // under sustained churn every stale head would otherwise drive a full hold+drain+swap episode
    // back to back. Inside the cooldown the team keeps running on the stale build exactly as when
    // a restart is blocked — no pendingHead, no hold, no drain, no new-run block — but the
    // deferred head's green check and staged compile still run (prewarm, BUGS.md 2026-09-30), so
    // the lapse reaches the swap directly instead of paying green-check + compile + drain from
    // zero. This is re-evaluated on every poll rather than latched like blockedHead: once the
    // deadline passes, the same head proceeds even if main never moves again.
    //
    // The deferral has one urgency carve-out (BUGS.md 2026-09-30): when the RUNNING build's own
    // commit carries a red baseline verdict, the deadline is cut to RESTART_URGENT_COOLDOWN_MS —
    // a red running build is the exact predicament the self-redeploy exists to end, not churn.
    // Its verdict is established in the background (ensureBuildRedCheck) and consulted fresh on
    // every poll, so a red observed mid-cooldown shortens the remaining wait at once.
    if (now < this.cooldownUntil()) this.ensureBuildRedCheck();
    // A forced restart (forceRestart) consumes its one-shot flag here by nulling the cooldown's
    // start — the deferral is waived for the whole episode, not one poll, since every later
    // poll of a pending episode re-enters this check. Only the deferral is waived: the episode
    // below — verify-green, compile, drain, swap, and every refusal — runs exactly as an
    // unforced lapse would.
    if (this.consumeForcedRestart()) this.lastAutoRestartAt = null;
    const { until: cooldownUntil, urgent } = this.effectiveCooldownUntil(now);
    if (now < cooldownUntil) {
      if (this.cooldownWarnedUntil !== cooldownUntil) {
        this.cooldownWarnedUntil = cooldownUntil;
        this.warn(
          `auto-restart of ${shortSha(mainHead)} deferred — ${this.cooldownPhrase(cooldownUntil)}` +
            (urgent
              ? ` (the running version ${shortSha(this.build.sha)} fails its check — the cooldown is cut to ${RESTART_URGENT_COOLDOWN_MIN} min)`
              : ` (at most one completed restart per ${RESTART_COOLDOWN_HOURS} h)`),
        );
      }
      this.probes.prewarm(mainHead, this.pendingHead !== null);
      return this.endDrain();
    }
    // The cooldown has lapsed (or never started): the next episode warns once more.
    this.cooldownWarnedUntil = null;
    // The carve-out's second silence (BUGS.md 2026-09-30): a red verdict arriving after the
    // 15 min urgent window has passed cuts the deadline to a point already gone, so the
    // deferred-branch warning above never ran and the episode below started with no word of
    // why the announced deadline was abandoned. urgent here means now is still inside the
    // ordinary cooldown and the running build is red — say why the episode starts early, once
    // per ordinary deadline.
    if (urgent && this.urgentLapseWarnedFor !== this.cooldownUntil()) {
      this.urgentLapseWarnedFor = this.cooldownUntil();
      this.warn(
        `auto-restart of ${shortSha(mainHead)} proceeding early — the running version ${shortSha(this.build.sha)} fails its check, ` +
          `the cooldown was cut to ${RESTART_URGENT_COOLDOWN_MIN} min and that deadline has already passed`,
      );
    }
    return null;
  }

  /** The boot gate behind which an episode opens: refuse to hold onto a generation that cannot
   * boot here, else adopt the pre-warmed green/compile verdicts and hold the team until the
   * staged tree is ready. Returns null when an episode is already pending. */
  private async startEpisode(mainHead: string, inFlight: InFlightCounts, now: number): Promise<RedeployAction | null> {
    if (this.pendingHead === null) {
      // Before holding anything: could a new generation even boot here? A refusal here costs
      // nothing — no hold, no green check, no compile — so asking again every poll is how a
      // repaired environment (the config restored, pi back on PATH) lets the restart proceed.
      const problem = await this.bootProblem();
      if (problem !== null) return this.refuse(mainHead, problem, now);
      this.refusedReason = null;
      this.pendingHead = mainHead;
      // Only when the team was not already being held: a superseded head hands its drain over
      // to the new one rather than starting a fresh window (see drainSince).
      if (!this.drainSince) {
        this.drainSince = now;
        // Capture the window with the hold: the observed p75 when the orchestrator has it,
        // otherwise the cold-start constant.
        const p75 = inFlight.roleRunP75Ms;
        this.drainWindowMs = typeof p75 === "number" && p75 > 0 ? p75 : this.drainMaxMs;
      }
      // Adopt the cooldown's pre-warm (BUGS.md 2026-09-30): verdicts already in hand mean the
      // lapse reaches the swap directly instead of paying green-check + compile from zero. With
      // nothing to adopt and an earlier step still running in the mirror (a pre-warm, or the
      // superseded head's), the green is null and greenStage starts it once that settles.
      this.green = this.probes.adoptGreen(mainHead);
      this.compiled = this.probes.adoptCompile(mainHead);
      // Announce the hold the moment it begins, in the stage the adopted verdicts put it in: the
      // check of main can take 5–15 minutes, and a hold that logged nothing until its compile
      // started left a resumed team idle with no word of why (2026-10-30). An adopted compile
      // skips compileStage's start, so the event says it came from the pre-warm.
      return this.hold(mainHead, this.openingStage(), now, runsInFlight(inFlight), this.compiled !== null);
    }
    return null;
  }

  /** The stage a hold opens in, from the verdicts the episode adopted: a check still running
   * (or one the next poll will drop or block on) is `checking`; a green check with no finished
   * compile is `compiling` (compileStage starts one on the next poll when none was adopted); an
   * adopted compile that already finished leaves only the drain. */
  private openingStage(): RestartHoldStage {
    if (!this.green?.done || this.green.error || this.green.result !== true) return "checking";
    return this.compiled?.done ? "finishing" : "compiling";
  }

  /** Hold new runs in `stage`: record the stage and when it began for status(), and log
   * `restart_pending` on entering it (once per head and stage — see loggedHold). `runs` is the
   * in-flight count a drain waits on, refreshed on every poll. */
  private hold(mainHead: string, stage: RestartHoldStage, now: number, runs: number, prewarmed = false): "hold" {
    if (this.holdStage?.stage !== stage) {
      this.holdStage = { stage, since: now };
      this.logHoldStage(mainHead, stage, runs, prewarmed);
    }
    if (stage === "finishing") this.holdStage.runs = runs;
    return "hold";
  }

  /** The green check: start it once the mirror is free, hold while it is unresolved, drop the
   * episode when it could not run, block when it returns a red verdict. Returns null (proceed to
   * compile) only on a green verdict. */
  private greenStage(mainHead: string, now: number, inFlight: InFlightCounts): RedeployAction | null {
    this.green ??= this.probes.adoptGreen(mainHead);
    if (!this.green?.done) return this.hold(mainHead, "checking", now, runsInFlight(inFlight));
    // A REJECTED check is not a verdict: it could not run (git broke inside the mirror worktree,
    // or the check itself threw), so it says nothing about the tree. Drop the pending head — no
    // blockedHead, no latched "main is red" — warn once per episode, and let the next poll
    // re-run the check on the same head; a team whose toolchain recovers redeploys itself
    // without main ever moving (BUGS.md 2026-09-16). A red VERDICT below still blocks.
    if (this.green.error) {
      this.noteFailure(now);
      if (this.checkFailedHead !== mainHead) {
        this.checkFailedHead = mainHead;
        this.warn(`green check of ${shortSha(mainHead)} could not run: ${this.green.error} — retrying on the next poll`);
      }
      this.clearPending();
      return this.endDrain();
    }
    if (this.green.result !== true) {
      const reason = mainRedPhrase(mainHead);
      this.block(mainHead, reason, `${reason} — holding the restart until main is green`);
      return this.endDrain();
    }
    return null;
  }

  /** The compile stage: kick off (or hold on) the staged build — once the mirror is free — and on
   * a verdict block or drop the episode when the tree failed to build. Returns null (proceed to
   * drain) only on a successful compile. */
  private compileStage(mainHead: string, now: number, inFlight: InFlightCounts): RedeployAction | null {
    if (!this.compiled) {
      const adopted = this.probes.adoptCompile(mainHead);
      this.compiled = adopted ?? this.mirror.compile(mainHead);
      return this.hold(mainHead, "compiling", now, runsInFlight(inFlight), adopted !== null);
    }
    if (!this.compiled.done) return this.hold(mainHead, "compiling", now, runsInFlight(inFlight));
    const c = this.compiled.result;
    if (!c?.ok) {
      const detail = c?.detail ?? this.compiled.error ?? "compile threw";
      this.noteFailure(now);
      // A compile that never produced a verdict is not a verdict about the tree, in either shape
      // it arrives in: an explicit rejection (ENOENT-class spawn failure — the environment is
      // broken, not the commit) and a promise that rejected without a CompileResult (the
      // production wrapper throws when the mirror worktree cannot be checked out or staging hits
      // a disk error — a compiler verdict always returns, because compileStaged's catch converts
      // every tsc exit into a result). Like the REJECTED green check above, no blockedHead —
      // warn once per head, drop the pending head, and re-attempt on the next poll, so
      // repairing the mirror or the toolchain redeploys the current head without main moving
      // (BUGS.md 2026-09-28). A real compiler exit below still blocks — but the noteFailure
      // above covers it too: block() never records a failure, and a failed verdict is one.
      if (c === undefined || c.rejected) {
        if (this.compileFailedHead !== mainHead) {
          this.compileFailedHead = mainHead;
          this.warn(
            c === undefined
              ? `the update to ${shortSha(mainHead)} could not be built: ${detail} — retrying on the next poll`
              : `the update could not start: ${detail} — retrying on the next poll`,
          );
        }
        this.clearPending();
        return this.endDrain();
      }
      // A real compiler verdict that failed here is a self-divergence signal, not a bad commit:
      // this branch is reached only after greenStage returned null, i.e. the green check PASSED,
      // and the green check is the declared suite (npm test, which runs tsc) on the SAME mirror
      // worktree and HEAD as compileStaged. In a self-consistent build the check and the build
      // share one compiler, so a check that passed and a build that failed on the same tree is
      // impossible — it can only happen when the running build's own check and build disagree
      // (BUGS.md 2026-11-14: a self-divergent running build, pinned behind the green gate, that
      // re-compiled and re-blocked on every tip until an operator restarted it). blockSelfDivergent
      // says the running build cannot verify itself and latches for the life of the process.
      this.blockSelfDivergent(mainHead, detail);
      return this.endDrain();
    }
    return null;
  }

  /** The drain and swap: hold while runs keep the drain open, re-ask the boot gate before the
   * point of no return, then swap the staged tree in and record the completed restart. */
  private async drainAndSwap(mainHead: string, inFlight: InFlightCounts, now: number): Promise<RedeployAction> {
    // The drain rule, split by whether the drain may abort the work (BUGS.md 2026-09-08):
    // a director run is an
    // explicit human prompt and outranks the redeploy — while one is in flight the hold has
    // no time cap: no swap and no abort until it finishes. The per-run watchdogs already
    // bound how long one run can take, so this cannot hang the team beyond what a single run
    // can do.
    if (inFlight.waitedOut > 0) return this.hold(mainHead, "finishing", now, runsInFlight(inFlight));
    if (inFlight.abortable > 0 && now - this.drainSince < this.drainWindowMs)
      return this.hold(mainHead, "finishing", now, runsInFlight(inFlight));
    // Ask the startup gate once more, right before the point of no return: the environment can
    // change during a long drain — a merge already in flight when the hold began can still
    // delete tumwater.json (the 2026-09-22 incident's own cause). Refused, the episode is
    // dropped rather than latched, so the next poll starts over at the gate above: nothing is
    // held while it keeps failing, and a fixed environment gets a full episode with its own drain.
    const problem = await this.bootProblem();
    if (problem !== null) {
      this.clearPending();
      return this.refuse(mainHead, problem, now);
    }
    try {
      this.deps.swap(mainHead);
    } catch (err) {
      this.noteFailure(now);
      const reason = "swapping the update into place failed";
      this.block(mainHead, reason, `${reason}: ${errorMessage(err)}`);
      return this.endDrain();
    }
    // Record the completion BEFORE returning "restart": the process exits right after (the
    // supervisor respawns it), so nothing later could persist this — and the respawned process
    // must see it to honor the cooldown (BUGS.md 2026-09-11). A failed write costs at most one
    // extra restart next time; the swap itself already succeeded.
    try {
      this.restartRecord.record(now);
    } catch {
      // An unpersistable timestamp degrades to no cooldown rather than failing the restart.
    }
    this.lastAutoRestartAt = now;
    // A completed restart ends the stale episode; the next one (a fresh build going stale again)
    // starts its own clock and its own escalation schedule.
    this.staleSince = null;
    this.lastEscalationAt = null;
    // A completed restart installed the new head — the self-divergence latch (in memory) dies with
    // the pre-fix binary this process was running, so a successor that is not self-divergent starts
    // clean. (The process exits right after; the respawn clears it too.)
    this.selfDiverged = false;
    // The waited-out runs are guaranteed finished by here (poll only reaches the swap with
    // waitedOut === 0), so what gets aborted — and counted — are the resumable runs only, and
    // only those holding a permit (see InFlightCounts). A waited-out-extended hold reports
    // finishedMs past the window: correct and informative.
    this.log({
      source: TUMWATER_SOURCE,
      type: "restart",
      from: this.build.sha,
      to: mainHead,
      finishedMs: now - this.drainSince,
      abortedRuns: inFlight.abortable,
      finishWindowMs: this.drainWindowMs,
    });
    // The state stream left the hold; a later episode for this same head is a new transition.
    this.loggedHold = null;
    return "restart";
  }

  /** Nothing is being waited for any more — the team schedules normally again, so whatever
   * drain was running is over and the next one starts its clock from scratch. Every path out of
   * poll that is not a `hold` goes through here. */
  private endDrain(): "none" {
    this.drainSince = 0;
    this.holdStage = null;
    return "none";
  }

  // Once per head and stage, not once per episode: a rejected compile drops the episode and
  // the next poll starts a fresh one, and a state stream that re-enters a stage it never left
  // is noise on top of the missing terminal event (BUGS.md 2026-09-28). `prewarmed` marks a
  // stage entered with the cooldown's pre-warmed compile adopted rather than started here.
  private logHoldStage(mainHead: string, stage: RestartHoldStage, runs: number, prewarmed: boolean): void {
    if (this.loggedHold?.head !== mainHead) this.loggedHold = { head: mainHead, stages: new Set() };
    if (this.loggedHold.stages.has(stage)) return;
    this.loggedHold.stages.add(stage);
    this.log({
      source: TUMWATER_SOURCE,
      type: "restart_pending",
      build: this.build.sha,
      head: mainHead,
      aheadCommits: this.staleness?.aheadCommits ?? 0,
      stage,
      ...(stage === "finishing" ? { runs } : {}),
      ...(prewarmed ? { prewarmed: true } : {}),
    });
  }

  /** deps.bootProblem, fail-closed: a gate that throws cannot vouch for the successor, so its
   * error is the refusal's reason (and, like any refusal, it is asked again next poll). */
  private async bootProblem(): Promise<string | null> {
    try {
      return await this.deps.bootProblem();
    } catch (err) {
      return `the startup check could not run: ${errorMessage(err)}`;
    }
  }

  /** Refuse to swap onto a generation that could not boot here: keep the running one, end any
   * drain, and log `restart_refused` once per distinct reason (see refusedReason). */
  private refuse(head: string, reason: string, now: number): "none" {
    this.noteFailure(now);
    if (reason !== this.refusedReason) {
      this.refusedReason = reason;
      this.log({ source: TUMWATER_SOURCE, type: "restart_refused", from: this.build.sha, to: head, reason });
    }
    // The state stream left the hold via the refusal event; a later episode for the same
    // head — the gate re-asked after the environment was repaired — is a new transition.
    this.loggedHold = null;
    return this.endDrain();
  }

  private clearPending(): void {
    this.pendingHead = null;
    this.green = null;
    this.compiled = null;
    this.holdStage = null;
  }

  /** Refuse the restart for `head` until main moves: `reason` is the short form status()
   * publishes, `message` the full sentence the one warning event carries. */
  private block(head: string, reason: string, message: string): void {
    this.blockedHead = head;
    this.blockedReason = reason;
    this.clearPending();
    // A typed transition, not only a warning: the digest's Team state changes section replays
    // the decisions, and a stream that entered "compiling" must leave it when the compile dies
    // — its two other endings (restart, restart_refused) each have an event, so the third does
    // too (BUGS.md 2026-09-28). Logged before the warning, so the warning is never the state
    // stream's only trace of the episode's end.
    this.log({ source: TUMWATER_SOURCE, type: "restart_blocked", from: this.build.sha, to: head, reason });
    this.warn(message);
  }

  /** A real-verdict compile failure after a passed green check: the running build is self-divergent
   * (its own check accepted a tip its own build rejected). Latch for the life of the process — no
   * tip fixes a self-inconsistent binary, only a restart does — and publish one distinct, operator-
   * actionable diagnostic (the BUILD is the problem, not any commit) instead of the generic
   * "failed to build — staying on version <build>: tsc exited N" that re-emitted on every tip and
   * named the wrong culprit (BUGS.md 2026-11-14). blockedHead is still latched, so a FROZEN main
   * early-returns and is quiet; and the selfDiverged latch keeps a MOVED main quiet too, so the
   * one warning is the only trace. The restart_blocked event and the daily sustained-pin escalation
   * (escalateIfSustained, which ran before poll reached this branch) both still fire, so the state
   * stream and the aggregate pin stay loud. */
  private blockSelfDivergent(mainHead: string, detail: string): void {
    this.blockedHead = mainHead;
    this.blockedReason = "the running build cannot verify itself";
    this.clearPending();
    this.log({ source: TUMWATER_SOURCE, type: "restart_blocked", from: this.build.sha, to: mainHead, reason: this.blockedReason });
    if (!this.selfDiverged) {
      this.selfDiverged = true;
      this.warn(
        `the running build cannot verify itself — its own check passed ${shortSha(mainHead)} but its own build failed (${detail}); ` +
          `running ${shortSha(this.build.sha)}, staying put: this is the binary, not the commit — restart the tumwater process to recover`,
      );
    }
  }

  /** A restart attempt just failed — record when, so sustained staleness WITH failures can
   * escalate (see escalateIfSustained). Every dead-end shape feeds this: a refused boot gate
   * (both asks — before the hold and before the swap — share refuse(), so neither can be
   * forgotten), a green check or compile that could not run, a failed compile verdict, a swap
   * error. A red main is a correct deferral, not a failure, and never feeds the escalation. */
  private noteFailure(now: number): void {
    this.lastRestartFailureAt = now;
  }

  /** The sustained-pin warning (BUGS.md 2026-09-29): once the build has stayed stale past
   * STALE_ESCALATE_AFTER_MS and a restart attempt has failed within this same stale episode,
   * say the aggregate out loud — at most once per STALE_ESCALATE_EVERY_MS while it lasts.
   * Healthy churn never feeds it: a merge restart clears the episode, and a cooldown
   * deferral or red main produces no failed attempt, so no warning. */
  private escalateIfSustained(now: number): void {
    const since = this.staleSince;
    if (since === null || now - since < STALE_ESCALATE_AFTER_MS) return;
    if (this.lastRestartFailureAt === null || this.lastRestartFailureAt < since) return;
    if (this.lastEscalationAt !== null && now - this.lastEscalationAt < STALE_ESCALATE_EVERY_MS) return;
    this.lastEscalationAt = now;
    const hours = Math.max(1, Math.round((now - since) / HOUR_MS));
    this.warn(
      `an update has waited ~${hours} h to install (running ${shortSha(this.build.sha)}, ${this.staleness?.aheadCommits ?? 0} commits behind main) while update attempts keep failing — the stuck version itself is the problem, not any one commit`,
    );
  }

  /** Log one warning event for the harness loop — the shape the class's warn sites share. */
  private warn(message: string): void {
    this.log({ source: TUMWATER_SOURCE, type: "warning", message });
  }
}
