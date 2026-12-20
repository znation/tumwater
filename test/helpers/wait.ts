/** Wait-for-something helpers shared across the test suite: polling (waitFor, waitForFile,
 * waitForLogLines), the settle-within-a-budget check (within), the logical clock for
 * runPi's watchdog (watchdogClock), the quiet-host gate (awaitQuietHost and its skip
 * wrappers), the mid-wait re-sample gate (waitForQuietHost), the scripted one-shot deadline
 * scheduler (scriptedTimers), the plain real-time sleep (sleep), and the event-loop flush
 * (flushImmediate). Split from the old util.ts grab-bag, whose shared name made these
 * unfindable. */
import type { TestContext } from "node:test";
import fs from "node:fs";
import { sampleHostLoad, type HostLoad, type LoadSampler } from "../../src/build/host-sleep.js";
import type { AfterDelay } from "../../src/run/run-timing.js";

/** A host load reading beside its quiet verdict: the shape both quiet-host helpers return, so a
 * caller that gates on admission (awaitQuietHost) or re-applies the bar (recheckQuietHost) reads
 * the same fields. */
type HostLoadReading = HostLoad & { quiet: boolean };

/** The real setTimeout, captured when this module loads — before any test installs node:test
 * mock timers — so the wait helpers below keep polling in real time under a test that mocks
 * setTimeout itself (watchdogClock with `timeouts`). */
const realSetTimeout = globalThis.setTimeout;

/** A plain real-time sleep — the one home for the suite's sleeps: every test or fixture that
 * pauses in real time calls this instead of hand-rolling `new Promise((r) => setTimeout(r, ms))`.
 * It always uses the captured real setTimeout, so it keeps sleeping in real time under a test
 * that mocks the timer APIs instead. Deliberately not sleeps, and left as-is: the zero-delay
 * `setTimeout(r, 0)` yields in gui-report, gui-client-pause-click,
 * gui-client-report-change-wiring and gui-client-budget-keydown-save (they yield to queued
 * work, not wait a timed gap), the timeout promises that race a verdict instead of waiting a
 * gap — they resolve a sentinel or reject when the wait runs long (semaphore.test.ts,
 * process.test.ts, orchestrator.e2e.test.ts, session-ledger-prune.test.ts,
 * github-issue-ledger-race.test.ts, cli-operators-team.test.ts, acp-server.test.ts,
 * supervisor.test.ts, cli-gui.test.ts, pi.test.ts, cli-epipe.test.ts,
 * cli-start-shutdown.test.ts, helpers/cli-harness.ts's exitCode,
 * gui-server-transport.test.ts's probe and the orchestrator fixtures), the child-process
 * script strings in build-check-process.test.ts, lock.test.ts and fixtures/race-fixtures.ts
 * (executed by a child process that cannot import this module), and the src-side waits, which
 * cannot import a test helper: the six inline sites (runner/runner-pi.ts,
 * doctor/doctor-orphans.ts, cli/cli-start-detach.ts, concurrency/lock.ts,
 * concurrency/check-slots.ts and orchestrator/orchestrator.ts's unref'd handoff window) plus
 * run/run-timing.ts's sleepInterruptible, the abort-aware seam review.ts's retry waits share. */
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => realSetTimeout(resolve, ms));

/** Yield to the event loop once: setImmediate's callback runs after every microtask already
 * queued, so continuations a promise chain scheduled — a woken semaphore waiter, an ink effect
 * mounted or torn down at unmount — have run by the time this resolves. The suite's one home
 * for the flush idiom: the tests that queue chained work await it after queueing (semaphore,
 * check-permit, pi-watchdogs and others). Deliberately not this helper:
 * test/pi.test.ts's
 * setImmediate callbacks, which schedule work instead of awaiting a flush. */
export const flushImmediate = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** A one-shot deadline scheduler the test fires by hand: `after` records each requested window
 * and its callback, its cancel drops a window that has not fired, and `fire` runs the oldest
 * pending one. `delays` is the assertion surface — the window is crossed on command, never
 * lived through, so host load cannot decide the verdict. The single home of this seam, injected
 * wherever a run-timing or hand-off window is tested (run-timing, run-timing-edges,
 * orchestrator-seams); it was a per-file copy in each of those three that the cross-file
 * "see test/run-timing.test.ts" comments already flagged as one helper. */
export function scriptedTimers(): { after: AfterDelay; delays: number[]; fire(): void; pending(): number } {
  const pending: Array<() => void> = [];
  const delays: number[] = [];
  return {
    after: (ms, fn) => {
      delays.push(ms);
      pending.push(fn);
      return () => {
        const i = pending.indexOf(fn);
        if (i >= 0) pending.splice(i, 1);
      };
    },
    delays,
    fire: () => void pending.shift()?.(),
    pending: () => pending.length,
  };
}

/** The monotonic clock and pause a deadline wait reads. Defaults to the live host —
 * `performance.now()` and the real `sleep` — so a caller that passes nothing keeps today's
 * behavior. A test passes `test/fakes/time.ts`'s `fakeClock` (or an equivalent) to make the
 * deadline logical: `now` answers the fake time and `sleep` moves it, so a loaded host can
 * never spend a budget the test set. */
export interface WaitClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

/** The live host's `WaitClock`: what every deadline wait below uses unless a test injects one. */
export const liveWaitClock: WaitClock = { now: () => performance.now(), sleep };

/** How long a load-sensitive e2e file waits, in real time, for the host to drop to a quiet
 * load before deferring itself (option-2 isolation, PLANS.md 2026-10-29 part 1/2). A file
 * whose post-switch observation depends on scheduling its child runs on time either waits
 * under the bar (and runs exactly as today) or skips naming the load instead of reddening a
 * verdict a starved host never gave it a fair chance to reach. */
const QUIET_HOST_WAIT_MS = 300_000;

/** The quiet-host gate a load-sensitive e2e file gates itself on: samples the host's load
 * averages from `src/build/host-sleep.ts` (the same `sampleHostLoad` the doctor's contention
 * check and the build check read) and returns true at once when BOTH the one-minute average
 * and the sustained (five-minute) average sit at or below the headroom bar (`quietHostBar`,
 * 80% of the core count) — a near-bar host whose 1-minute value has dipped below the count but
 * whose 5-minute average is still elevated would otherwise be admitted and then starve the
 * file's wall-clock spawn wait (BUGS.md 2026-11-12), and a host just under the count re-
 * saturates inside the 150 s window the same way (BUGS.md 2026-11-17).
 * Under a higher load it polls every few seconds up to `waitMs`, then returns false — the caller
 * defers the file rather than run it starved. The sampler is injectable (like the doctor's `load`
 * seam) so a test can pin it offline; the wait is real time by default, but a test may inject
 * `test/fakes/time.ts`'s `fakeClock` to make the bounded deferral deterministic. A sampler that
 * reports no 5-minute average (the doctor's and build check's seams predate it) is judged on the
 * 1-minute reading alone, against the same headroom bar. */
export async function awaitQuietHost(
  waitMs = QUIET_HOST_WAIT_MS,
  sample: LoadSampler = sampleHostLoad,
  clock: WaitClock = liveWaitClock,
): Promise<HostLoadReading> {
  for (;;) {
    const { load1, load5, cpus } = sample();
    if (isQuietHost({ load1, load5, cpus })) return { quiet: true, load1, load5, cpus };
    // Sample again a few seconds out, bounded by waitMs: the caller would rather defer than
    // hold the host in view past its patience. A saturated host never quite crosses, so the
    // loop spends the whole wait and returns quiet:false.
    if (clock.now() > waitMs) return { quiet: false, load1, load5, cpus };
    await clock.sleep(5_000);
  }
}

/** One sample of the host judged by the quiet-host bar, with no bounded wait — the single-sample
 * half of awaitQuietHost. A load-sensitive e2e file re-applies it one sample just before a
 * wall-clock spawn wait and defers itself if the load re-saturated in the meantime, because the
 * at-admission gate (awaitQuietHost) rules out a host already elevated when the test begins but
 * not one that calms to a below-bar sample, gets admitted, and re-saturates during the run
 * (BUGS.md 2026-11-14) — that rise is what starves the 150 s spawn wait and reddens a verdict a
 * starved host never fairly reached. */
export function recheckQuietHost(sample: LoadSampler = sampleHostLoad): HostLoadReading {
  const { load1, load5, cpus } = sample();
  return { quiet: isQuietHost({ load1, load5, cpus }), load1, load5, cpus };
}

/** The quiet-host admission gate as one call: samples the host exactly as awaitQuietHost does
 * and, when the host is not quiet, skips the test with the load-named deferral reason and
 * returns false — the caller returns at once on false, so a starved host never runs the test
 * body. The sampler and clock inject through as awaitQuietHost's, so a test pins the skip
 * reason offline. Used at the head of every test in orchestrator-budget, -once, -permits and
 * -resize; orchestrator-3 gates its two drain tests with it. */
export async function admitQuietHostOrSkip(
  t: Pick<TestContext, "skip">,
  waitMs = QUIET_HOST_WAIT_MS,
  sample: LoadSampler = sampleHostLoad,
  clock: WaitClock = liveWaitClock,
): Promise<boolean> {
  const host = await awaitQuietHost(waitMs, sample, clock);
  if (!host.quiet) {
    t.skip(`host load ${host.load1} on ${host.cpus} cores: e2e deferred, not a verdict`);
    return false;
  }
  return true;
}

/** The single-sample re-check as one call: re-applies the quiet-host bar exactly as
 * recheckQuietHost does and, when the load has risen back over it, skips the test with the
 * load-risen deferral reason and returns false — the caller returns at once on false. Used by
 * orchestrator-budget and orchestrator-resize just before a wall-clock spawn wait. */
export function recheckQuietHostOrSkip(
  t: Pick<TestContext, "skip">,
  sample: LoadSampler = sampleHostLoad,
): boolean {
  const recheck = recheckQuietHost(sample);
  if (!recheck.quiet) {
    t.skip(`host load ${recheck.load1} (5-min ${recheck.load5}) on ${recheck.cpus} cores: e2e deferred after the load rose, not a verdict`);
    return false;
  }
  return true;
}

/** The verdict of a mid-wait quiet-host re-sample gate: `deferred: true` naming the load that
 * crossed the bar, or `deferred: false` once the predicate held. The `deferred` shape carries
 * the crossing reading so the caller's skip names the load — the same load-named message the
 * at-admission gate and the single-sample re-check use. */
type QuietHostWaitResult = DeferredQuietHostWait | { deferred: false };

interface DeferredQuietHostWait {
  deferred: true;
  load1: number;
  load5?: number;
  cpus: number;
}

/** A marker wait that re-samples the host mid-wait and defers when a sample crosses the
 * quiet-host bar — the at-admission gate (awaitQuietHost) rules out a host already elevated
 * when the test begins and the single-sample re-check (recheckQuietHost) rules out one that
 * calms to a below-bar reading only to re-saturate in the instant before the wait, but neither
 * covers a host that re-saturates INSIDE the long wall-clock spawn wait itself — that rise is
 * what starves the 150 s bound and reds a verdict the starved host never fairly reached
 * (BUGS.md 2026-11-17, 2026-11-20). It polls `pred` exactly like `waitFor` — a deadline, not
 * a fixed sleep, 100 ms cadence — and every `pollEvery` ms (default the burn-poll cadence
 * 2_000 ms) takes one quiet-host sample through the same injectable `sample`; the first
 * crossing sample returns `{ deferred: true, load1, load5, cpus }` and stops polling, and a
 * `pred` that holds returns `{ deferred: false }` the moment it does — a crossing sample after
 * the predicate already held never flips the verdict. No helper holds a TestContext: the call
 * site `t.skip`s on `deferred: true`. The sampler and clock are injectable (defaults
 * `sampleHostLoad`, `liveWaitClock`) so a unit test pins the crossing deterministically. It
 * keeps `awaitQuietHost`'s bar (`isQuietHost`/`quietHostBar`), the single home of the bar. */
export async function waitForQuietHost(
  pred: () => boolean | Promise<boolean>,
  what: string,
  waitMs: number,
  opts: { pollEvery?: number; sample?: LoadSampler; clock?: WaitClock } = {},
): Promise<QuietHostWaitResult> {
  const { pollEvery = 2_000, sample = sampleHostLoad, clock = liveWaitClock } = opts;
  const deadline = clock.now() + waitMs;
  // A late-enough start so the first sample is taken immediately, before the first sleep.
  let lastSampleAt = -Infinity;
  for (;;) {
    if (await pred()) return { deferred: false };
    const now = clock.now();
    // A deadline, not a fixed sleep: a marker that never holds expires like waitFor's, so a
    // genuinely hung spawn still reports instead of spinning forever.
    if (now > deadline) throw new Error(quietHostDeadlineMessage(what, sample()));
    if (now - lastSampleAt >= pollEvery) {
      const { load1, load5, cpus } = sample();
      if (!isQuietHost({ load1, load5, cpus })) return { deferred: true, load1, load5, cpus };
      lastSampleAt = now;
    }
    await clock.sleep(100);
  }
}

/** The deadline error for waitForQuietHost: it names the host load read at expiry, so a starved
 * spawn (load over the bar) reads apart from a hung one (load under it) in the failure itself. */
function quietHostDeadlineMessage(what: string, l: { load1: number; load5?: number; cpus: number }): string {
  const load5 = (l.load5 ?? l.load1).toFixed(2);
  return `timed out waiting for ${what}; host load ${l.load1.toFixed(2)} / ${load5} on ${l.cpus} cpus`;
}

/** How far below the core count a load-sensitive e2e file may be admitted: the quiet-host bar is
 * this fraction of the core count, not the count itself. A 5-minute average is a trailing mean,
 * so a host that has just PEAKED reads under a bar set at the core count and re-saturates inside
 * the 150 s spawn wait the admission buys — the 2026-11-14 single-sample re-check admitted a host
 * at 17.63 on 18 cores and the test then starved (BUGS.md 2026-11-17). One fraction, no knob: the
 * bar is the same at admission and on the re-check. */
const QUIET_HOST_HEADROOM = 0.8;

/** The load average a host must not exceed to run a load-sensitive e2e file. */
function quietHostBar(cpus: number): number {
  return cpus * QUIET_HOST_HEADROOM;
}

/** The quiet-host bar applied to one load reading: BOTH the one-minute and the sustained
 * five-minute averages at or below `quietHostBar(cpus)` — 80% of the core count, with headroom
 * for a host that is about to re-saturate (see QUIET_HOST_HEADROOM). The 1-minute value alone
 * dips below the bar on a host still saturated on the longer timescale, and it is that sustained
 * load that starves a child run's spawn. `load5 ?? load1`: a sampler without a 5-minute reading
 * falls back to the 1-minute average as its sustained reading. The one home of the bar:
 * awaitQuietHost polls it, recheckQuietHost applies it to a single sample. */
function isQuietHost(l: { load1: number; load5?: number; cpus: number }): boolean {
  const bar = quietHostBar(l.cpus);
  return l.load1 <= bar && (l.load5 ?? l.load1) <= bar;
}

/** Poll until `fn` holds. `ms` is a DEADLINE, not a sleep — this returns the moment the
 * condition is true, so a generous budget costs nothing on the success path and buys only
 * slower reporting of a genuine hang. The default was 20s until 2026-09-18, when it became the
 * proximate cause of merge rejections: the team runs this suite concurrently with its own
 * runs, and waits that complete in ~2s idle took past 20s loaded (BUGS.md). */
export async function waitFor(
  fn: () => boolean | Promise<boolean>,
  what: string,
  ms = 60_000,
  clock: WaitClock = liveWaitClock,
): Promise<void> {
  // The default clock reads performance.now(), not Date.now(): a test on watchdogClock has Date
  // frozen between its advances, and a deadline read off it would never expire. A test may pass
  // a `fakeClock` whose `sleep` advances `now`, making expiry instant and deterministic.
  // The predicate may be async (snapshot/statusPayload are async now); `await` passes a sync
  // boolean straight through, so existing sync callers poll exactly as before. (A bare Promise
  // is truthy, so `await` is essential — dropping it would let an async predicate exit early.)
  const deadline = clock.now() + ms;
  while (!(await fn())) {
    if (clock.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await clock.sleep(100);
  }
}

/** Poll until `file` exists (bounded), so a test can act only after the fake pi run has
 * done its work — a fixed sleep races process startup when the suite runs in parallel.
 * 30s: the merge gate runs the whole suite concurrently on a saturated machine, where
 * worktree setup plus fake-pi startup can blow a 10s budget (BUGS.md load-sensitive tests). */
export async function waitForFile(
  file: string,
  timeoutMs = 30_000,
  clock: WaitClock = liveWaitClock,
): Promise<void> {
  const start = clock.now(); // monotonic, and live under watchdogClock (see waitFor)
  while (!fs.existsSync(file)) {
    if (clock.now() - start > timeoutMs) throw new Error(`timed out waiting for ${file}`);
    await clock.sleep(25);
  }
}

/** Resolve true when `p` settles within `ms`, false otherwise — an unref'd timer, so a
 * resolved race leaves nothing keeping the test process alive. The one home of the suite's
 * boolean settle-within-a-budget check, shared by the merge fixtures, the pipeline seams, and the
 * drain slices; it uses the real timer captured above so it keeps its budget under a test
 * that mocks the timer APIs. */
export function within(p: Promise<unknown>, ms = 1_000): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = realSetTimeout(() => resolve(false), ms);
    timer.unref();
    void p.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/** Put runPi's watchdog (src/pi/pi-watchdogs.ts: the quiet kill and the stall warning) on
 * logical time for the rest of test `t`. The watchdog is a setInterval that reads Date.now(),
 * and open tool calls are stamped with Date.now() (pi-event-line.ts); both become node:test
 * mock timers, started at the real current time. setTimeout stays real, so everything else a
 * start or a role run does — spawns, git, locks, the run timeout — keeps the wall clock.
 * `timeouts: true` puts setTimeout on the same clock, for a test of the run timeout itself;
 * it is safe only on a path with no other timer to wait out (no contended lock, no
 * rate-limit wait, no build check). The wait helpers here poll on a real timer captured at
 * load, so they work either way.
 *
 * The test moves the watchdog's time with `advance(ms)` at the points it chooses — once the
 * run's raw log shows what it is waiting on (waitForLogLines) — and every check due in that
 * span runs, in order, before advance returns. A real-time watchdog test can only pick
 * margins, which a loaded machine eats (BUGS.md 2026-09-18, 2026-09-21); logical time has no
 * jitter to eat, and a ten-second window costs nothing to cross. `release()` hands the clock
 * back early, for a later phase whose regression should end in a real-time kill rather than
 * hang on a clock nobody advances. */
export function watchdogClock(
  t: TestContext,
  opts: { timeouts?: boolean } = {},
): { advance(ms: number): void; suspend(ms: number): void; release(): void } {
  t.mock.timers.enable({
    apis: opts.timeouts ? ["Date", "setInterval", "setTimeout"] : ["Date", "setInterval"],
    now: Date.now(),
  });
  return {
    // In steps of the watchdog's shortest check interval (250 ms): one tick(ms) sets the clock
    // to the END of the span before running what fell due, so every check in it would read the
    // same Date.now() and never see silence grow.
    advance: (ms) => {
      for (let left = ms; left > 0; left -= 250) t.mock.timers.tick(Math.min(250, left)); // retired-name-ok: node:test mock clock
    },
    // One host sleep: a single tick jumps the clock across the span, so the first check after
    // it sees the whole gap and the checks it skipped see none — how a suspended host resumes.
    suspend: (ms) => t.mock.timers.tick(ms), // retired-name-ok: node:test mock clock
    release: () => t.mock.timers.reset(),
  };
}

/** Wait, in real time, until `file` holds at least `count` lines containing `needle` — how a
 * watchdogClock test knows runPi has parsed the fake pi's output before it advances the
 * clock: runPi writes each stdout line to its raw log in the same synchronous step that feeds
 * the parser, so a line on disk is a line the watchdog has already seen. Resolves true once
 * the lines are there — or false as soon as `stop()` holds, for a test that interleaves
 * advances with fresh output until the run it drives has ended and will print nothing more. */
export async function waitForLogLines(
  file: string,
  needle: string,
  count = 1,
  stop?: () => boolean,
): Promise<boolean> {
  const start = performance.now();
  for (;;) {
    let n = 0;
    try {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) if (line.includes(needle)) n++;
    } catch {
      // Not written yet.
    }
    if (n >= count) return true;
    if (stop?.()) return false;
    if (performance.now() - start > 30_000)
      throw new Error(`timed out waiting for ${count} line(s) containing ${JSON.stringify(needle)} in ${file}`);
    await sleep(10);
  }
}
