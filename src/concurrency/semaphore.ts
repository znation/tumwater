/** In-process counting semaphore bounding concurrent work (the orchestrator uses it to
 * cap simultaneous pi runs). The cross-PROCESS mutex lives in lock.ts; this one only
 * coordinates within a single harness process. A run is admitted by the one team total
 * (`maxConcurrent`) alone — there is no per-provider cap any more (the cap, its surfaces
 * and its keyed machinery were subtracted in parts 5b/6 and 5i/6); a lease is a team
 * permit that can pause and resume so an idle wait (a failed review's in-place retry)
 * hands the slot back and re-takes it before the next attempt. */

/** The handle one acquired lease owns: a release that hands the team permit back, and a
 * pause/resume pair for an idle wait inside its work. */
export interface SemaphoreLease {
  /** Return the team permit, then hand it to a parked waiter. */
  release(): void;
  /** Hand the team permit back while the lease stays open, for an idle wait inside its work
   * (a failed review's in-place retry pause), so a parked waiter can use it. A no-op on a
   * released or already paused lease. */
  pause(): void;
  /** Take a paused lease's permit back, re-admitted at its own tier in queue order like any
   * admission waiter. A no-op unless paused. A release() while it waits cancels it and owes
   * nothing. */
  resume(): Promise<void>;
}

/** A parked WAITING (admission) waiter: its scheduling tier, the clock tick it parked at
 * (`since`, recorded the moment it enqueues), and the resolver that hands it the permit.
 * `since` picks the longest-parked tier ≥ 1 waiter for the maintenance floor and the cap-1
 * bounded share, and the snapshot reports it as `waitingMs`. The two-hour age bound that used
 * to promote tier ≥ 1 waiters was subtracted (PLANS.md 2026-12-19): from cap 2 up the floor
 * bounds a maintenance wait by the next release, and at cap 1 the bounded share does. */
interface Waiter {
  tier: number;
  /** Clock tick when the waiter parked; stamped by enqueue at the moment it inserts. Optional
   * in the type so an acquirer's `{ tier, resolve }` literal is assignable; the floor scan and
   * `waitingMs` read it as absent when it is. */
  since?: number;
  /** True for a waiter parked by `acquireLease` (or a paused lease's resume): its grant counts
   * toward `maintenanceInUse`, the count the maintenance floor compares against. Recorded here
   * rather than derived from the tier because the unpaired `release()` — used only by the
   * check-permit pool, whose admissions go through `acquire` — cannot know the releasing tier,
   * so a grant it counted would never be given back. */
  counted?: boolean;
  resolve: () => void;
}

/** The maintenance permit floor for a team cap: how many permits maintenance may keep in hand
 * while work runs queue behind it — the mirror of the work reserve, and the same
 * `floor(maxConcurrent / 3)` the reserve is capped at, so neither side can claim more than a
 * third of the team. 1 at cap 2–5, 2 at the default 6, 0 at cap 1 where a floor would be the
 * whole team (PLANS.md "Maintenance permit floor", 2026-11-19); cap 1 is bounded instead by
 * the semaphore's work-run share. */
export function maintenanceFloorCount(maxConcurrent: number): number {
  return maxConcurrent >= 2 ? Math.max(1, Math.floor(maxConcurrent / 3)) : 0;
}

/** How many work permits in a row a parked maintenance waiter waits through at cap 1 before
 * the next free permit goes to maintenance. One bounds both sides at that cap: maintenance
 * waits at most one work run, and work waits at most one maintenance run when maintenance
 * waiters arrive back to back. */
const CAP_ONE_WORK_RUNS_IN_A_ROW = 1;

/** The cap-1 bounded-share state that survives an orchestrator restart: the work-run count and,
 * when a maintenance waiter was parked, the oldest park stamp. The orchestrator persists this
 * under .tumwater/state/ and hands it to the next process's `new Semaphore`. */
export interface SemaphoreShareState {
  workRunsWhileMaintenanceParked: number;
  maintenanceWaitSince?: number;
}

/** The in-process counting semaphore: admitted runs take a team permit here (see the module
 * doc above) and release it on completion. The orchestrator, the check permit pool and the
 * merge pipeline all share this class. */
export class Semaphore {
  /** A parked WAITING (admission) waiter: its scheduling tier, the clock tick at which it
   * parked, and the resolver that hands it the permit. */
  private readonly waiters: Array<Waiter> = [];
  /** The clock for park stamps — injectable so a test can advance it. Defaults to Date.now. */
  private readonly now: () => number;
  /** Permits currently held, tracked separately from capacity (rather than as an "available"
   * count): setCapacity can shrink below the current in-use, and a free-permit count cannot
   * represent that state — it would over-admit new work after a shrink. */
  private inUse = 0;
  /** Permits withheld from tier ≥ 1 acquirers so a work role that has work to take can claim
   * one without waiting for a maintenance run to release (plans/parallel-work-instances.md
   * "Priority headroom", part 7/7). Tiers ≤ 0 (work, VERIFY_TIER, MERGE_TIER) ignore it. */
  private reserve = 0;
  /** Permits held by leases that asked for tier ≥ 1, counted by the tier they asked for. The
   * floor compares against this. */
  private maintenanceInUse = 0;
  /** The maintenance floor: while `maintenanceInUse` sits below it, the longest-parked tier ≥ 1
   * waiter takes the next free permit ahead of every tier ≥ 0 waiter and the reserve does not
   * apply to it (PLANS.md "Maintenance permit floor"). 0, the default, is the previous behavior
   * above cap 1; at cap 1 the bounded share below still applies. */
  private floor = 0;
  /** Work permits granted in a row while a tier ≥ 1 waiter was parked. At cap 1 with floor 0
   * this bounds how long maintenance waits behind a stream of work arrivals: once it reaches
   * `CAP_ONE_WORK_RUNS_IN_A_ROW`, the longest-parked maintenance waiter takes the next free
   * permit ahead of work, then the count resets so maintenance cannot starve work either. */
  private workRunsWhileMaintenanceParked = 0;
  /** The oldest maintenance wait carried from before a restart (or returned when a grant was
   * turned away at the start gate), until a tier ≥ 1 waiter parks and adopts its stamp. It
   * counts as maintenance parked for the share while it waits to be adopted. */
  private carriedMaintenanceSince: number | undefined;
  /** Whether a cap-1 semaphore applies that maintenance share. The team semaphore does; the
   * check-permit pool opts out because its tier 1 is other checks, not maintenance, and its
   * merge tier must still lead every queued gate/baseline check. */
  private readonly capOneShare: boolean;

  constructor(
    private capacity: number,
    options: {
      now?: () => number;
      capOneShare?: boolean;
      /** The persisted cap-1 share state a restarted team resumes from. */
      shareState?: SemaphoreShareState;
    } = {},
  ) {
    this.now = options.now ?? Date.now;
    this.capOneShare = options.capOneShare ?? true;
    const saved = options.shareState;
    if (saved !== undefined) {
      const count = saved.workRunsWhileMaintenanceParked;
      if (Number.isFinite(count) && count >= 0) {
        this.workRunsWhileMaintenanceParked = Math.floor(count);
      }
      const since = saved.maintenanceWaitSince;
      if (since !== undefined && Number.isFinite(since)) this.carriedMaintenanceSince = since;
    }
  }

  /** The current cap — the live `maxConcurrent`, for callers that size work against it. */
  get limit(): number {
    return this.capacity;
  }

  /** How many acquirers are parked for a permit right now. */
  get waiting(): number {
    return this.waiters.length;
  }

  /** Take a free permit without parking: true when one was granted (the same fast path
   * acquire takes), false when acquire would have to wait. */
  tryAcquire(): boolean {
    if (this.inUse >= this.capacity) return false;
    this.inUse += 1;
    return true;
  }

  /** Acquire a permit, parking in the wait queue when none is free. `tier` orders WAITING
   * requests only: on arrival a waiter inserts ahead of every parked waiter with a strictly
   * greater tier (the orchestrator passes roleTier so work roles beat maintenance across
   * polls), keeping stable FIFO within a tier. A fresh tier-0 arrival queues ahead of a tier ≥ 1
   * waiter; the maintenance floor (or, at cap 1, the bounded work-run share) is what bounds a
   * maintenance wait. In-flight holders are never preempted — they run to completion and their
   * release hands out the permit. */
  async acquire(tier: number): Promise<void> {
    this.grantAheadOf(tier);
    if (this.inUse < this.capacity - this.reserveFor(tier)) {
      this.inUse += 1;
      this.recordGrant(tier);
      return;
    }
    await new Promise<void>((resolve) => {
      this.enqueue({ tier, resolve });
    });
  }

  /** Take one team permit for a `tier` acquirer. `counted` marks a lease admission — the only
   * grants that move `maintenanceInUse`, which the unpaired release() cannot give back. */
  private takePermit(tier: number, counted: boolean): void {
    this.inUse += 1;
    if (counted && tier >= 1) this.maintenanceInUse += 1;
    this.recordGrant(tier);
  }

  /** Track the cap-1 work-run share: a maintenance grant resets the run count and consumes any
   * carried wait, a work grant while maintenance is parked (or carried from before a restart)
   * advances it, and a work grant with no maintenance parked clears it so a later maintenance
   * arrival starts from zero. A negative-tier (verify/merge) grant is neither work nor
   * maintenance and leaves the count alone. */
  private recordGrant(tier: number): void {
    if (tier >= 1) {
      this.workRunsWhileMaintenanceParked = 0;
      this.carriedMaintenanceSince = undefined;
      return;
    }
    if (tier < 0) return;
    if (this.carriedMaintenanceSince !== undefined || this.waiters.some((w) => w.tier >= 1)) {
      this.workRunsWhileMaintenanceParked += 1;
    } else {
      this.workRunsWhileMaintenanceParked = 0;
    }
  }

  /** The share state the orchestrator persists across restarts. */
  shareState(): SemaphoreShareState {
    const since = this.longestParkedMaintenance()?.since ?? this.carriedMaintenanceSince;
    const state: SemaphoreShareState = {
      workRunsWhileMaintenanceParked: this.workRunsWhileMaintenanceParked,
    };
    if (since !== undefined) state.maintenanceWaitSince = since;
    return state;
  }

  /** Return a parked maintenance waiter's place after its grant was turned away at the start
   * gate (a restart hold), so a restart or a later poll does not reset its bounded share. */
  restoreMaintenanceWait(since: number): void {
    if (!this.capOneShare || this.capacity !== 1 || this.floor > 0) return;
    if (!Number.isFinite(since)) return;
    const prior = this.carriedMaintenanceSince;
    this.carriedMaintenanceSince = prior === undefined ? since : Math.min(prior, since);
    this.workRunsWhileMaintenanceParked = Math.max(
      this.workRunsWhileMaintenanceParked,
      CAP_ONE_WORK_RUNS_IN_A_ROW,
    );
  }

  /** Give one team permit back for a tier ≥ 1 lease holder, never taking the maintenance count
   * below 0 whatever sequence of pause/release reached it. A negative-tier (verify/merge) grant
   * is not a work run, so its return also undoes the cap-1 share advance recordGrant made; a
   * tier-0 holder leaves both counts alone. */
  private givePermitBack(tier: number): void {
    this.inUse -= 1;
    if (tier >= 1) this.maintenanceInUse = Math.max(0, this.maintenanceInUse - 1);
    if (tier < 0) {
      this.workRunsWhileMaintenanceParked = Math.max(
        0,
        this.workRunsWhileMaintenanceParked - 1,
      );
    }
  }

  /** Admit by the team total alone and return a lease handle. `tier` orders the wait exactly
   * as acquire does. FIFO holds within a tier. */
  async acquireLease(tier: number): Promise<SemaphoreLease> {
    // True once release() has run: a released lease owns no slot and must not undo one again —
    // a second release must be a no-op, never a negative count. The orchestrator releases each
    // lease exactly once, but a cancelled parked resume relies on this guard so a cancelled
    // lease never re-decrements what it took.
    let closed = false;
    // True while pause() has handed the team permit back: release() then owes nothing, and
    // resume() re-admits at this lease's tier in queue order.
    let paused = false;
    // resume()'s admission waiter while it is queued. release() cancels it if drive has not
    // granted it yet, and gives the grant back if it has.
    let parkedResume: { tier: number; resolve: () => void } | null = null;
    const release = (): void => {
      if (closed) return;
      closed = true;
      if (parkedResume !== null) {
        const w = parkedResume;
        parkedResume = null;
        const idx = this.waiters.indexOf(w);
        if (idx >= 0) {
          // Still queued: it took nothing, so cancel it and owe nothing.
          this.waiters.splice(idx, 1);
          w.resolve();
          return;
        }
        // drive granted it this microtask: its permit is taken, so give it back.
        paused = false;
      }
      if (paused) return; // pause() already gave the permit back
      this.givePermitBack(tier);
      this.drive();
    };
    const pause = (): void => {
      if (closed || paused) return;
      paused = true;
      this.givePermitBack(tier);
      this.drive();
    };
    const resume = async (): Promise<void> => {
      if (closed || !paused || parkedResume !== null) return;
      this.grantAheadOf(tier);
      if (this.inUse < this.capacity - this.withheldAtOnce(tier)) {
        this.takePermit(tier, true);
        paused = false;
        return;
      }
      await new Promise<void>((resolve) => {
        const waiter = { tier, resolve, counted: true };
        parkedResume = waiter;
        this.enqueue(waiter);
      });
      parkedResume = null;
      // drive granted it (the permit is taken), unless release() cancelled it.
      if (!closed) paused = false;
    };
    const lease: SemaphoreLease = { release, pause, resume };

    this.grantAheadOf(tier);
    if (this.inUse < this.capacity - this.withheldAtOnce(tier)) {
      this.takePermit(tier, true);
      return lease;
    }
    await new Promise<void>((resolve) => {
      this.enqueue({ tier, resolve, counted: true });
    });
    return lease;
  }

  /** Queue an admission waiter behind every waiter whose tier is not strictly greater, so it
   * inserts before strictly-greater tiers only (tier order, FIFO within a tier) — the one home
   * of the queue's ordering, shared by acquire, acquireLease and a paused lease's resume.
   * `since` is stamped here, at the moment the waiter parks. */
  private enqueue(waiter: Waiter): void {
    waiter.since = this.now(); // stamp the park time for the floor's longest-parked pick
    if (waiter.tier >= 1 && this.carriedMaintenanceSince !== undefined) {
      waiter.since = Math.min(waiter.since, this.carriedMaintenanceSince);
      this.carriedMaintenanceSince = undefined;
    }
    let i = this.waiters.length;
    while (i > 0) {
      const prev = this.waiters[i - 1];
      if (!prev || prev.tier <= waiter.tier) break;
      i -= 1;
    }
    this.waiters.splice(i, 0, waiter);
  }

  /** Synchronously report whether acquireLease(tier) would return at once — no parked waiter
   * ahead of it would take the remaining permits first, and the team total still has headroom
   * for the tier after its reserve. Mirrors acquireLease's grant-ahead and fast-path steps, so
   * a caller can decide whether to show a "waiting for a slot" state before awaiting a lease
   * that would actually park (merge-drain.ts's resolver wrapper). */
  canLeaseAtOnce(tier: number): boolean {
    // A fast-path admission still queues behind every parked waiter whose tier is not greater
    // than its own, so account for the permits those waiters would take first.
    let inUse = this.inUse;
    // The floor's maintenance waiter — one a tier ≥ 0 arrival queues behind — takes the first
    // free permit and leaves nothing withheld; only a negative-tier (verify/merge) arrival skips
    // it, since that tier leads the floor.
    const leadWaiter = this.maintenanceLead(tier);
    if (leadWaiter !== null) {
      if (inUse >= this.capacity) return false;
      inUse += 1;
    }
    for (const w of this.waiters) {
      if (w === leadWaiter) continue; // its permit was counted above
      if (w.tier > tier) break;
      if (inUse >= this.capacity - this.reserveFor(w.tier)) return false;
      inUse += 1;
    }
    // With no lead waiter parked, the loop granted only tier ≤ 0 waiters, so the floor a tier ≥ 1
    // arrival would take through the reserve is still exactly as open as it is now.
    return inUse < this.capacity - (leadWaiter === null ? this.withheldAtOnce(tier) : this.reserveFor(tier));
  }

  /** Hand every parked waiter a permit it can take in one pass. The one home of the permit
   * hand-off: release, setCapacity, setReserve and a pause/resume all drive it, and growth
   * loops it to fill new headroom. It never admits past the team cap. Admission waiters are
   * scanned in queue (tier, then FIFO) order; the reserve stops the scan at the first waiter
   * it withholds from, since the tier-ascending queue means everything behind is withheld
   * too. */
  private drive(): void {
    this.grantAheadOf(Number.POSITIVE_INFINITY);
  }

  /** Hand permits to the parked waiters a fresh `tier` arrival would queue behind (tier at or
   * below its own), so an immediate admission cannot barge a waiter already due a permit.
   * Stops at the first waiter the cap or reserve withholds from: the arriving tier is withheld
   * there too, because reserveFor is monotone in tier. */
  private grantAheadOf(tier: number): void {
    for (;;) {
      const next = this.nextGrantAheadOf(tier);
      if (next === null) return;
      if (this.inUse >= this.capacity - next.withhold) return;
      this.waiters.splice(this.waiters.indexOf(next.waiter), 1);
      this.takePermit(next.waiter.tier, next.waiter.counted === true);
      next.waiter.resolve();
    }
  }

  /** Which parked waiter the next free permit belongs to ahead of a fresh `tier` arrival, and
   * how many permits that waiter's tier must leave withheld. In order:
   * 1. a negative-tier (verify/merge) waiter at the queue head — it leads everything, the floor
   *    included, so a red-main heal or a landing never waits behind the floor;
   * 2. the maintenance lead waiter (the floor's waiter, or at cap 1 the bounded-share waiter),
   *    when the arriving tier is not negative — it leads every tier ≥ 0 waiter and the reserve
   *    does not apply to it;
   * 3. the queue head, when its tier is at or below the arriving tier, at that tier's reserve.
   * Null when nothing parked queues ahead of the arriving tier. */
  private nextGrantAheadOf(tier: number): { waiter: Waiter; withhold: number } | null {
    const head = this.waiters[0];
    if (head === undefined) return null;
    if (head.tier < 0) {
      return head.tier > tier ? null : { waiter: head, withhold: 0 };
    }
    const leadWaiter = this.maintenanceLead(tier);
    if (leadWaiter !== null) return { waiter: leadWaiter, withhold: 0 };
    if (head.tier > tier) return null;
    return { waiter: head, withhold: this.reserveFor(head.tier) };
  }

  /** The maintenance waiter that leads tier ≥ 0 arrivals: the floor's waiter when the floor
   * applies, else the cap-1 bounded-share waiter when it is due; null for a negative-tier
   * arrival (verify/merge leads everything). */
  private maintenanceLead(tier: number): Waiter | null {
    if (tier < 0) return null;
    return this.floorWaiter() ?? this.shareWaiter();
  }

  /** The floor's waiter: the longest-parked tier ≥ 1 waiter, while maintenance holds fewer than
   * `floor` permits; null when the floor is 0, is already filled, or no tier ≥ 1 waiter is
   * parked. */
  private floorWaiter(): Waiter | null {
    if (this.floor <= 0 || this.maintenanceInUse >= this.floor) return null;
    return this.longestParkedMaintenance();
  }

  /** The cap-1 bounded-share waiter: at capacity 1 with floor 0, once work has taken
   * `CAP_ONE_WORK_RUNS_IN_A_ROW` permits in a row while maintenance was parked, the
   * longest-parked tier ≥ 1 waiter leads the next free permit. Null elsewhere. */
  private shareWaiter(): Waiter | null {
    if (!this.capOneShare || this.capacity !== 1 || this.floor > 0) return null;
    if (this.workRunsWhileMaintenanceParked < CAP_ONE_WORK_RUNS_IN_A_ROW) return null;
    return this.longestParkedMaintenance();
  }

  /** The longest-parked tier ≥ 1 waiter, found by scanning for the smallest `since` rather than
   * by queue position: a waiter's queue position is fixed when it inserts, and a tier-0 arrival
   * jumps ahead of a tier-1 waiter, so the maintenance waiter that has waited longest is not the
   * deepest tier ≥ 1 entry. Null when no tier ≥ 1 waiter is parked. */
  private longestParkedMaintenance(): Waiter | null {
    let best: Waiter | null = null;
    for (const w of this.waiters) {
      if (w.tier < 1) continue;
      if (best === null || (w.since ?? 0) < (best.since ?? 0)) best = w;
    }
    return best;
  }

  /** The permits a lease's fast path must leave free for a fresh `tier` arrival: the reserve,
   * except for a tier ≥ 1 arrival while the floor is open (or the cap-1 share is due) — after
   * grantAheadOf no other tier ≥ 1 waiter can take a free permit, so the arrival is the lead
   * waiter and the reserve does not apply to it, exactly as drive would grant it once parked. */
  private withheldAtOnce(tier: number): number {
    if (tier >= 1 && (this.maintenanceInUse < this.floor || this.shareWaiter() !== null)) return 0;
    return this.reserveFor(tier);
  }

  /** The permits withheld from `tier`: `reserve` for tier ≥ 1 (maintenance), 0 for every tier
   * that ships work or merges a change (work, VERIFY_TIER, MERGE_TIER). */
  private reserveFor(tier: number): number {
    return tier >= 1 ? this.reserve : 0;
  }

  /** Release a held permit. The finishing work gives back its permit first, and a queued waiter
   * takes it over only if there is headroom (drive): after a shrink, inUse can sit at or above
   * the cap for a while (the in-flight work admitted before it), and no new grant may proceed
   * until releases bring in-use under the cap. In the normal case this is exactly the classic
   * hand-off — one release wakes one waiter, net in-use unchanged. */
  release(): void {
    // The unpaired form, used only by the check-permit pool: it cannot know the releasing tier,
    // so it leaves `maintenanceInUse` alone — exact, because that pool admits through `acquire`,
    // whose grants are never counted (see Waiter.counted), and it never sets a floor.
    this.inUse -= 1;
    this.drive();
  }

  /** Live-resize the cap (a mid-run tumwater.json edit). Growing admits queued waiters up to
   * the new headroom — one permit per woken waiter. Shrinking never preempts in-flight work:
   * it only caps future grants until releases bring in-use under the new cap. */
  setCapacity(n: number): void {
    this.capacity = n;
    this.drive();
  }

  /** Live-resize the permits withheld from tier ≥ 1 acquirers. Lowering it re-runs the hand-off
   * so a parked maintenance waiter can take a permit the reserve had held; raising it never
   * preempts an in-flight holder — it only withholds future grants. */
  setReserve(n: number): void {
    this.reserve = Math.max(0, n);
    this.drive();
  }

  /** Live-resize the maintenance floor — the mirror of setReserve (PLANS.md "Maintenance permit
   * floor"). Raising it re-runs the hand-off, so a parked maintenance waiter can take a permit
   * the queue order had left to work; lowering it never preempts a maintenance run already
   * holding one, it only stops reopening the floor for later grants. */
  setFloor(n: number): void {
    this.floor = Math.max(0, n);
    this.drive();
  }

  /** The pool's live state for observability: the team in-use/cap and the reserve, plus the
   * wait in progress — each parked waiter's scheduling tier and how long it has waited
   * (BUGS.md 2026-11-08). The orchestrator publishes it as `permits`, so the doctor's
   * provider-contention view can surface a live tier-1 starve before the wait ends and emits
   * its `provider_wait` event. */
  snapshot(): {
    inUse: number;
    limit: number;
    reserve: number;
    waiting: Array<{ tier: number; waitingMs: number }>;
  } {
    const now = this.now();
    return {
      inUse: this.inUse,
      limit: this.capacity,
      reserve: this.reserve,
      waiting: this.waiters.map((w) => ({
        tier: w.tier,
        waitingMs: now - (w.since ?? now),
      })),
    };
  }
}
