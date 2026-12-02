/** The run's watchdog clocks, split out of pi.ts's runPi (2026-10-04, organize): the run
 * deadline and the quiet watchdog (quiet-kill plus the stalled-tool-call and
 * unanswered-model-request warnings) — the
 * timing policy of one pi run, which changes for different reasons than the spawn, stream,
 * and result-distillation wiring that drives it (src/agent/agent-run.ts keeps those). The
 * factory owns all the mutable state the two timers kept in runPi's closure (the progress
 * window, the zero-byte grace, the warned-call set) and exposes the flags the run's close
 * handler reads back; agent-run.ts feeds the parser live through the deps accessors, so no
 * notification path is needed when events land. */
import { callBuffersOutput, stallThresholdMs } from "./command-shape.js";
import type { OpenToolCall, PendingReply } from "./pi-event-line.js";
import { SLEEP_SPAN_TOLERANCE_MS, sleptPhrase } from "../build/build-check-events.js";
import { sampleSleepClock, sleptMsBetween, type SleepSample, type SleepSampler } from "../build/host-sleep.js";

interface PiWatchdogDeps {
  /** The parser's forward-progress counter, read live at each check. */
  progressCount(): number;
  /** The currently open tool calls, read live at each check. */
  openToolCalls(): OpenToolCall[];
  /** The model request still waiting on its answer, read live at each check (pi alone opens
   * one: the other backends' translators emit no `message_start`). Absent means none tracked. */
  pendingReply?(): PendingReply | undefined;
  runTimeoutMs: number;
  quietMs: number;
  stallMs: number;
  /** The unanswered-request threshold in ms for one pending target (`<provider>/<model>` as pi
   * names it): a slow local model's long prefill of a large context is not a hang, while a
   * cloud model stays on the short default. Falls back to `stallMs` when absent or unlisted;
   * a returned 0 disables the unanswered warning for that model. Only the unanswered-request
   * warning reads it — the stalled-tool-call warning and the quiet kill keep `stallMs`/
   * `quietMs`. The state cell uses the same resolution so they agree (config-views.ts
   * unansweredStallSecondsFor). */
  unansweredStallMs?: (target: string) => number;
  /** The run's agent backend id (plans/agent-backends.md "Watchdogs and progress"): claude
   * never emits content-bearing tool updates, so every open call gets the buffered wall-clock
   * threshold instead of the silence threshold; pi keeps its per-command classification.
   * Absent means pi, the historical default. */
  agent?: string;
  /** Give the deadline one extension when a progress event landed within the last
   * `progressWindowMs` of the base budget (the gate's fresh-session reviewer and conflict
   * resolver; authoring agent runs resume next run and keep one deadline). */
  extendOnProgress?: boolean;
  /** Kill the agent run's process tree (terminateChild on the spawned child). */
  kill(): void;
  /** Receives each stall warning: a tool call silent (or open) past its threshold, or a model
   * request unanswered past its threshold (stallMs, or the target's per-model override).
   * Warns only; the quiet watchdog still owns the kill. */
  onStallWarning?: (message: string) => void;
  /** The unanswered-request warning's structured twin: true when it fires, false once that
   * wait ends (the model answered, or the run settled with the request still open). The model
   * check acts on it (src/model-check/model-check-gate.ts); the warning text stays for people. */
  onUnansweredReply?: (waiting: boolean) => void;
  /** Reads the host's sleep clocks (src/build/host-sleep.ts); a test's script stands in for a
   * host it cannot suspend. The deadline samples whenever it is armed and again before it
   * kills: a window that held a measured sleep re-arms for the slept time instead, so the
   * budget counts awake time (BUGS.md host sleep part 2/3). The quiet watch reads every
   * silence through the same sampler, judging it in awake time across a host sleep. Absent
   * means no sampling, and the deadline kills synchronously as it always did. The production
   * wiring passes sampleSleepClock. */
  sampleSleep?: SleepSampler;
}

/** The flags the run's close handler and finish() read back, plus the feed and teardown
 * calls the data handlers and settle path make. The booleans are live getters: they change
 * while the run is in flight, so a copied field would go stale. */
interface PiWatchdogs {
  /** The run deadline fired. */
  readonly timedOut: boolean;
  /** The wall-clock budget the deadline actually used: the base budget, doubled when a
   * progressing gate run took its one extension. Feeds the kill message's seconds. */
  readonly timeoutBudgetMs: number;
  /** The deadline fired on a run still making progress — the same `progressWindowMs` the
   * extension test uses, so the kill's classification matches the extension decision even
   * when the quiet window is longer than the run budget (BUGS.md 2026-09-29, 2026-10-09). */
  readonly timedOutProgressing: boolean;
  /** The quiet watchdog killed the run as hung. */
  readonly quietKilled: boolean;
  /** The per-call stall-kill fired on a tool call that stayed silent past its bound. */
  readonly stallKilled: boolean;
  /** The label of the call the stall-kill fired on. */
  readonly stallKilledLabel?: string;
  /** Any byte arrived (stdout or stderr): the run has demonstrably begun. */
  readonly sawOutput: boolean;
  /** A stdout byte: ends the zero-byte starting phase without touching progress. */
  noteByte(): void;
  /** A stderr byte: rare and meaningful (crash traces, warnings) — ends the starting phase
   * and counts as progress, so a crashing run's last words refresh the quiet window. */
  noteStderr(): void;
  /** Stop both timers: the run settled (finished, or settled early on a broken raw log). */
  stop(): void;
}

/** The live mutable state the two watchdog helpers and the returned facade share: the
 * deadline's outcome flags and budget, the quiet watchdog's progress/silence bookkeeping,
 * and the three timer handles `stop` clears. */
interface WatchdogState {
  lastProgressAt: number;
  lastProgressCount: number;
  sawOutput: boolean;
  timedOut: boolean;
  timedOutProgressing: boolean;
  quietKilled: boolean;
  stallKilled: boolean;
  /** The label of the tool call the per-call stall-kill fired on, when it did. */
  stallKilledLabel?: string;
  timeoutBudgetMs: number;
  /** The start (PendingReply.since) of the unanswered stretch the warning last named, until
   * that stretch ends; undefined when none is open. */
  replyWaitSince?: number;
  /** The host's sleep clocks at the last sample (the watch's start, or the last gap): the
   * baseline the next gap is measured from. Undefined until the first sample lands. */
  sleepBaseline?: SleepSample;
  /** The detection time of a host-sleep gap whose sample is still in flight: no silence is
   * judged until that sample's span, if any, is recorded. */
  pendingGapAt?: number;
  /** The host sleep the quiet watch measured: each span ended at `endAt` and lasted `ms`. */
  sleepSpans: { endAt: number; ms: number }[];
  /** Epoch ms of the quiet watch's previous check; the gap since it reveals a host sleep. */
  lastCheckAt: number;
  checkpoint?: ReturnType<typeof setTimeout>;
  timeout?: ReturnType<typeof setTimeout>;
  quietCheck?: ReturnType<typeof setInterval>;
  /** The run settled (stop ran): a sleep-sample read still in flight must not kill it. */
  stopped?: boolean;
}

/** The run-deadline clock: kills the process tree when it fires, after giving a
 * progressing gate run one extension, and records whether the run was still progressing
 * (BUGS.md 2026-09-29, 2026-10-09, 2026-10-07). */
function startDeadlineWatch(state: WatchdogState, deps: PiWatchdogDeps): void {
  // A gate run earns one deadline extension while it is still making progress, so a large
  // diff's review can finish instead of timing out mid-verification and being re-read from
  // scratch on the next attempt (BUGS.md 2026-10-07). "Still making progress" means a
  // progress event landed within `progressWindowMs` of the deadline — the quiet watchdog's
  // own recency window, but never more than half the run budget, so a quiet window
  // configured longer than the budget cannot let a run that stopped progressing past the
  // base deadline. The window does not depend on the quiet watchdog being enabled: a
  // progressing gate run earns its extension even when quietTimeoutSeconds is 0. One
  // checkpoint timer snapshots the progress count `progressWindowMs` before the deadline;
  // only progress since that snapshot counts, so a run that progressed early and then
  // stalled keeps today's bound.
  const progressWindowMs =
    deps.quietMs > 0 ? Math.min(deps.quietMs, deps.runTimeoutMs / 2) : deps.runTimeoutMs / 2;
  let checkpointProgress = 0;
  // Arm (or re-arm) the checkpoint `progressWindowMs` before the upcoming deadline: the
  // progress count at that instant is the bar a run must beat to count as progressing. One
  // checkpoint covers the extension test and the kill's classification, so the two cannot
  // disagree, and re-arming it for the extended deadline keeps the bar at `progressWindowMs`
  // before whichever deadline finally fires.
  const armCheckpoint = (deadlineMs: number) => {
    clearTimeout(state.checkpoint);
    state.checkpoint = setTimeout(
      () => {
        checkpointProgress = deps.progressCount();
      },
      Math.max(0, deadlineMs - progressWindowMs),
    );
  };
  armCheckpoint(deps.runTimeoutMs);

  // One short beat the deadline gives a run that has begun producing progress but whose
  // count was flat at fire time: time for a drain-delayed run's output to land before the
  // discard (BUGS.md 2026-10-26).
  const progressGraceMs = 250;

  let extended = false;
  let graceArmed = false; // one grace for the whole run, so a genuinely stalled run is never granted two
  // (see the deadline comment below: a run reaches this branch at most once, so per-run and
  // per-deadline scope grant the same single short re-check)
  state.timeoutBudgetMs = deps.runTimeoutMs;

  // The sleep sample the current deadline was armed with: a promise, since the real clock reads
  // the host through a subprocess. Set only when the deps carry a sampler. The base arming takes
  // a fresh one and a sleep re-arm takes the sample it just read; the gate extension keeps the
  // base sample, so the doubled budget still covers a sleep in the first slice.
  let sleepBaseline: Promise<SleepSample> | undefined;
  const armDeadline = (ms: number, baseline = deps.sampleSleep?.()) => {
    sleepBaseline = baseline;
    state.timeout = setTimeout(fireDeadline, ms);
  };

  const killRun = () => {
    state.timedOut = true;
    state.timedOutProgressing = deps.progressCount() > 0 && deps.progressCount() > checkpointProgress;
    deps.kill();
  };

  // The kill decision once the sleep samples are read. A window that held a measured sleep
  // re-arms the deadline for the slept time, so the budget runs out on awake time only; the
  // fresh sample is the next baseline. An empty or awake window kills as it always did.
  const settleAfterSleep = async (baseline: Promise<SleepSample>, sample: Promise<SleepSample>) => {
    const now = await sample;
    const slept = sleptMsBetween(await baseline, now);
    if (state.stopped) return; // the run settled while the samples were read: nothing to kill
    if (slept === undefined || slept < SLEEP_SPAN_TOLERANCE_MS) {
      killRun();
      return;
    }
    armCheckpoint(slept);
    deps.onStallWarning?.(
      sleptPhrase("the run", slept, "its deadline is re-armed for the slept time, so only awake time counts"),
    );
    armDeadline(slept, Promise.resolve(now));
  };

  const fireDeadline = () => {
    if (deps.extendOnProgress && !extended && deps.progressCount() > checkpointProgress) {
      extended = true;
      state.timeoutBudgetMs = deps.runTimeoutMs * 2;
      armCheckpoint(deps.runTimeoutMs); // the extended deadline gets its own progress window
      // Keep the base arm's sleep baseline: the doubled budget covers the whole run, so a
      // sleep in the first slice must still count when the extended deadline finally fires.
      armDeadline(deps.runTimeoutMs, sleepBaseline); // one more slice; the next firing is final
      return;
    }
    // A deadline that fires on a run still making progress killed a slow run, not a hung
    // one: "recent progress" is progress since the checkpoint `progressWindowMs` before this
    // deadline — the same window the extension test uses, so the kill's classification
    // cannot contradict the extension decision when the quiet window is longer than the run
    // budget (BUGS.md 2026-09-29, 2026-10-09). A run with no progress event at all — never
    // emitted a byte, or bytes without one structured event — keeps today's discard path: it
    // has not demonstrably begun.
    //
    // The checkpoint comparison can mis-classify a run that IS still emitting: the checkpoint
    // and this deadline can fire in the same drain (a firing timers phase precedes the poll
    // phase that delivers stdout), so on a main-thread stall both read the same already-final
    // count and a progressing run looks stalled (BUGS.md 2026-10-26). A run that has begun
    // producing structured progress therefore gets ONE short grace to drain queued output and
    // re-prove itself; only a run still flat after the grace — or one that never progressed —
    // keeps the discard path. The grace is one short beat, armed once for the whole run:
    // graceArmed is a closure local of startDeadlineWatch, one per run, and the branch is
    // reached at most once because a gate run's earlier base deadline is handled by its
    // one-time extension (the block above) while an authoring run has a single deadline — so
    // "once per run" and "once per deadline" grant the very same single re-check, and a
    // progressing gate run is never left without one while a genuinely stalled run is never
    // granted two.
    if (!graceArmed && deps.progressCount() > 0) {
      graceArmed = true;
      state.timeout = setTimeout(fireDeadline, progressGraceMs);
      return;
    }
    // Only a run the host did not sleep through is killed for its budget: the window's sleep
    // is sampled first, so a deadline that fired after a sleep re-arms instead (BUGS.md host
    // sleep part 2/3). Without a sampler the kill stays synchronous.
    const baseline = sleepBaseline;
    if (!deps.sampleSleep || !baseline) {
      killRun();
      return;
    }
    void settleAfterSleep(baseline, deps.sampleSleep());
  };
  armDeadline(deps.runTimeoutMs);
}

/** Sample the host's sleep clocks and record the host sleep since the previous sample as a span
 * ending at `gapAt`, the check that found the gap. Called with no `gapAt`, it only takes the
 * baseline the first gap is measured from. An empty sample (no clock on this platform, or a
 * failed read) records no span, so that platform keeps the wall-clock reading (BUGS.md
 * 2026-11-21). */
function sampleHostSleep(state: WatchdogState, deps: PiWatchdogDeps, gapAt?: number): void {
  const sampler = deps.sampleSleep ?? sampleSleepClock;
  if (gapAt !== undefined) state.pendingGapAt = gapAt;
  void sampler()
    .catch((): SleepSample => ({}))
    .then((sample) => {
      const previous = state.sleepBaseline;
      state.sleepBaseline = sample;
      const sleptMs = previous ? sleptMsBetween(previous, sample) : undefined;
      if (gapAt !== undefined && sleptMs !== undefined && sleptMs >= SLEEP_SPAN_TOLERANCE_MS)
        state.sleepSpans.push({ endAt: gapAt, ms: sleptMs });
      if (gapAt !== undefined) state.pendingGapAt = undefined;
    });
}

/** The awake milliseconds since `t`: the wall time since then, less the part of each recorded
 * host-sleep span that fell after `t`. A host sleep is not silence from a model or a tool. */
function awakeMsSince(state: WatchdogState, t: number): number {
  let sleptMs = 0;
  for (const span of state.sleepSpans) {
    const from = Math.max(t, span.endAt - span.ms);
    if (span.endAt > from) sleptMs += span.endAt - from;
  }
  return Math.max(0, Date.now() - t - sleptMs);
}

/** Whole minutes read cleaner in the feed; sub-minute thresholds stay in seconds. */
function silenceLabel(ms: number): string {
  return ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)}m`;
}

/** The quiet/stall clock: quiet-kills a run that stopped making progress and warns on
 * stalled tool calls and unanswered model requests, on one interval against the wall clock
 * (BUGS.md 2026-09-23, 2026-09-28, 2026-09-29, 2026-10-06, 2026-10-29). */
function startQuietWatch(state: WatchdogState, deps: PiWatchdogDeps): void {
  // Quiet watchdog: a healthy run makes PROGRESS continuously even when slow — messages
  // start and end, turns and tool calls complete. Prolonged lack of progress means a hung
  // tool (an interactive command waiting for input) or a zombie stream (a dead generation
  // whose connection drips content-free keepalive updates for hours) that would otherwise
  // burn the whole run timeout. Raw output bytes deliberately do NOT reset the clock:
  // keepalives are bytes without progress. Checked on an interval, and every silence it judges
  // is measured in awake time (awakeMsSince): a host sleep is not model silence, and a suspended
  // interval would otherwise read the whole sleep as a hang on the first tick after wake
  // (BUGS.md 2026-11-21). The stall warning below rides the same interval: it needs no kill of
  // its own, only a periodic look at which open tool calls have gone silent.
  // A run that has not yet produced progress is starting, not hung: process creation and
  // model connect are legitimately slow on a loaded machine (a full test suite, a busy
  // team), and charging that startup latency as pi silence quiet-kills runs that never
  // had the chance to speak (BUGS.md 2026-09-23). The one extra quiet window that fix
  // granted a zero-progress run still false-killed under merge-check load: the kill runs
  // on an interval against the wall clock, so the firing check can predate the child's
  // first bytes entirely — fork/exec starved by the same load, or bytes already written
  // but not yet drained (a firing timer phase precedes the poll phase that delivers
  // stdout, and a suspended machine resumes the same way). The 2026-09-23 fix therefore
  // gave a byte-silent run no quiet kill at all, delegating its bound to the run timeout
  // — which holds only while runTimeoutSeconds is near the quiet window's scale (BUGS.md
  // 2026-09-29: the live 54000 s config left a wedged model connection 15 hours in a
  // concurrency slot). A zero-byte run now gets a finite bound of its own, independent of
  // the run timeout: max(two quiet windows, 30 min). Startup latency under healthy load
  // stays far below it, so the runs the 2026-09-23 fix protected are still protected; a
  // run that is genuinely wedged before its first byte (dead connection, unscheduled
  // fork/exec) is reaped at half an hour instead of at the run timeout. The false
  // positive it can cost — a machine so loaded the child has not been scheduled in 30
  // minutes — is a quiet kill, which resumes the session and the worktree's edits like
  // an interruption: a restart, not discarded work. Once bytes have flowed the run has
  // begun; bytes without progress keep the doubled window (the zombie-stream case), and
  // once real progress has landed quietTimeoutSeconds applies unchanged.
  const zeroByteSilenceMs = Math.max(deps.quietMs * 2, 30 * 60_000);
  const allowedSilenceMs = () =>
    deps.progressCount() > 0 ? deps.quietMs : state.sawOutput ? deps.quietMs * 2 : zeroByteSilenceMs;
  // The stall-kill bound, derived from the same quiet window (0 follows quietMs, so "0
  // disables" holds for both kills): an open tool call with no content-bearing activity
  // for two quiet windows kills the run, even while the run as a whole keeps making
  // progress and the total-silence quiet kill would not fire. Two quiet windows, never
  // less: a call's age is measured from its last content-bearing update (INV-A8), and the
  // bound must never sit below the silence a run that made exactly one progress event is
  // allowed — it would false-kill the very runs the quiet window's scale protects.
  const stallKillMs = deps.quietMs > 0 ? deps.quietMs * 2 : 0;
  // The stall warning's threshold (distinct from the kill above): one hung tool call is
  // surfaced by name even while sibling calls keep streaming, so total silence is not
  // required. One warning per stalled call — the interval keeps firing until the kill or
  // the call ends.
  const warnedStalledCalls = new Set<string>();
  // The per-call stall-kill: the kill half of the stall measurement (the warnings below are
  // the warn half). A single hung call that holds its process tree alive while the rest of
  // the run keeps trickling progress would otherwise hold the "looks stuck" banner until the
  // run deadline (PLANS.md 2026-11-11, the user's Option A — a stalled tool self-resolves).
  // The two kills are mutually exclusive on the state flags: the total-silence quiet kill
  // reports "killed as hung", and only when it has not fired does the per-call stall-kill
  // fire — in a fully silent run the quiet window is always shorter than the stall-kill
  // bound (one vs two quiet windows from the same last activity), so it always wins there.
  // A call still receiving content-bearing updates refreshes `lastActivityAt` and never
  // reaches the bound (INV-A8). Gated on quietMs, not stallMs: "0 disables" on
  // quietTimeoutSeconds must disable the kill even when stall warnings stay on. Also gated
  // on `state.sawOutput`: the kill engages only once the run has begun (emitted a byte), so
  // the zero-byte startup grace (BUGS.md 2026-09-29's finite 30-minute bound) stays the sole
  // reaper of a run that never speaks — a hung tool call exists only after the model emitted
  // `tool_execution_start`, itself a byte. The interval checks the total-silence quiet kill
  // first, and in a run that stopped progressing at all its window (quietMs with progress,
  // or the phase-scaled bound without) fires at the same or a shorter threshold than this
  // two-window bound, so it owns that kill; only a run that keeps trickling progress reaches
  // here.
  const killStalledCallCheck = () => {
    if (stallKillMs <= 0 || !state.sawOutput || state.quietKilled || state.stallKilled) return;
    for (const call of deps.openToolCalls()) {
      const ageMs = awakeMsSince(state, call.lastActivityAt);
      if (ageMs >= stallKillMs) {
        state.stallKilled = true;
        state.stallKilledLabel = call.label;
        deps.kill();
        return;
      }
    }
  };
  // Warn once per call that has been open past its threshold.
  const warnStalledToolCalls = () => {
    for (const call of deps.openToolCalls()) {
      if (warnedStalledCalls.has(call.id)) continue;
      // A command whose stdout is piped or redirected holds its bytes away from
      // pi until it exits, so "no output" there is the prescribed shape, not
      // evidence of a hang (BUGS.md 2026-09-28: the run prompt tells every role
      // to pipe its verification through `tail`, and the resulting false alarms
      // were the digest's top warning cluster, drowning real hangs). Silence is
      // not the only way such a command hangs, though: a leaked grandchild
      // holding the pipe open keeps `tail` from ever seeing EOF (BUGS.md
      // 2026-10-06: a 19-min piped verify raised no warning and held a restart's
      // drain). So a buffered call gets a wall-clock threshold instead — open
      // far longer than any healthy verify run — with the duration, not
      // silence, named as the evidence. The call's full raw command is
      // classified, never its display label: the label truncates at 32 chars,
      // so an operator past that point would be invisible there.
      // claude never sends content updates, so silence carries no hang signal for
      // ANY of its calls — every one is judged by the buffered wall-clock threshold
      // (plans/agent-backends.md "Watchdogs and progress"); pi keeps its per-command
      // classification, where only a piped or redirected command is buffered.
      const thresholdMs = stallThresholdMs(deps.agent, call, deps.stallMs);
      if (callBuffersOutput(deps.agent, call.command || call.label)) {
        const openMs = awakeMsSince(state, call.lastActivityAt);
        if (openMs >= thresholdMs) {
          warnedStalledCalls.add(call.id);
          deps.onStallWarning?.(
            `tool call stalled: ${call.label} — no exit for ${silenceLabel(openMs)}`,
          );
        }
        continue;
      }
      const silentMs = awakeMsSince(state, call.lastActivityAt);
      if (silentMs >= thresholdMs) {
        warnedStalledCalls.add(call.id);
        deps.onStallWarning?.(`tool call stalled: ${call.label} — no output for ${silenceLabel(silentMs)}`);
      }
    }
  };
  // The unanswered-request warning, the model-side twin of the stall warning: a provider can
  // accept a request and never answer it (BUGS.md 2026-10-29: deepinfra's DeepSeek-V4.1-Flash
  // sent plan only SSE keepalives, which pi never surfaces). pi then waits out its own idle
  // timeout and retries, and each retry is progress to the quiet watchdog, so nothing else
  // names the hang for hours. Like the stall warning it only warns: a slow local prefill can
  // legitimately run this long, and pi's own timeout still owns each attempt. One warning per
  // unanswered stretch, keyed by its start, not one per retry. A stretch that has since ended
  // (the model answered, or a new request opened another) reports its end before a new one is
  // judged, so onUnansweredReply's true/false pairs up.
  const warnUnansweredReply = () => {
    const pending = deps.pendingReply?.();
    if (state.replyWaitSince !== undefined && pending?.since !== state.replyWaitSince) {
      state.replyWaitSince = undefined;
      deps.onUnansweredReply?.(false);
    }
    if (!pending || pending.since === state.replyWaitSince) return;
    const waitedMs = awakeMsSince(state, pending.since);
    // A per-model threshold (config unansweredStallSeconds) decides for this target when a
    // long wait is a hang: a slow local model's prefill of a large context is legitimate and
    // far outlives the tool-call stall default, while a cloud model stays on it. 0 disables
    // the warning for that model. Falls back to `stallMs` for an unlisted target.
    const thresholdMs = deps.unansweredStallMs?.(pending.target) ?? deps.stallMs;
    if (thresholdMs <= 0) return;
    if (waitedMs < thresholdMs) return;
    state.replyWaitSince = pending.since;
    deps.onStallWarning?.(
      `model request unanswered: ${pending.target || "model"} — no reply for ${silenceLabel(waitedMs)}`,
    );
    deps.onUnansweredReply?.(true);
  };
  const checkEveryMs = deps.quietMs > 0 ? deps.quietMs : deps.stallMs;
  if (checkEveryMs <= 0) return;
  const periodMs = Math.min(Math.max(checkEveryMs / 2, 250), 30_000);
  // The first sample is the baseline every later gap is measured from.
  sampleHostSleep(state, deps);
  state.quietCheck = setInterval(() => {
    const now = Date.now();
    // A suspended host runs no timers, so a check that comes late by more than the tolerance
    // means the host slept: sample the clocks now, without blocking this check. The silence
    // readings below wait for that sample, so the sleep is subtracted before it is judged.
    const gapMs = now - state.lastCheckAt;
    state.lastCheckAt = now;
    if (state.sleepBaseline && state.pendingGapAt === undefined && gapMs > periodMs + SLEEP_SPAN_TOLERANCE_MS)
      sampleHostSleep(state, deps, now);
    if (state.pendingGapAt !== undefined) return;
    if (deps.progressCount() > state.lastProgressCount) {
      state.lastProgressCount = deps.progressCount();
      state.lastProgressAt = now;
    } else if (
      deps.quietMs > 0 &&
      !state.stallKilled &&
      awakeMsSince(state, state.lastProgressAt) > allowedSilenceMs()
    ) {
      state.quietKilled = true;
      deps.kill();
    }
    if (deps.quietMs > 0) {
      killStalledCallCheck();
    }
    if (deps.stallMs > 0) {
      warnStalledToolCalls();
      warnUnansweredReply();
    }
  }, periodMs);
}

/** Start one pi run's two watchdog clocks: the run deadline (kills the process tree when it
 * fires, recording whether the run was still progressing) and the quiet/stall interval
 * (quiet-kills a run that stopped making progress and warns on stalled tool calls). Returns
 * the live flags the run's close handler reads and the note/stop calls its data handlers and
 * settle path make. */
export function startPiWatchdogs(deps: PiWatchdogDeps): PiWatchdogs {
  const state: WatchdogState = {
    lastProgressAt: Date.now(),
    lastProgressCount: 0,
    sawOutput: false,
    timedOut: false,
    timedOutProgressing: false,
    quietKilled: false,
    stallKilled: false,
    timeoutBudgetMs: deps.runTimeoutMs,
    sleepSpans: [],
    lastCheckAt: Date.now(),
  };

  // Each watchdog owns its own timer and the rule it enforces: the deadline/extension rule
  // and the quiet/stall rule are each found by name here, and `stop` clears all three below.
  startDeadlineWatch(state, deps);
  startQuietWatch(state, deps);

  return {
    get timedOut() {
      return state.timedOut;
    },
    get timeoutBudgetMs() {
      return state.timeoutBudgetMs;
    },
    get timedOutProgressing() {
      return state.timedOutProgressing;
    },
    get quietKilled() {
      return state.quietKilled;
    },
    get stallKilled() {
      return state.stallKilled;
    },
    get stallKilledLabel() {
      return state.stallKilledLabel;
    },
    get sawOutput() {
      return state.sawOutput;
    },
    noteByte() {
      state.sawOutput = true; // any byte ends the starting phase, progress or not
    },
    noteStderr() {
      state.sawOutput = true;
      state.lastProgressAt = Date.now();
    },
    stop() {
      state.stopped = true;
      clearTimeout(state.timeout);
      clearTimeout(state.checkpoint);
      if (state.quietCheck) clearInterval(state.quietCheck);
      // The run settled: nothing waits on its reply any more.
      if (state.replyWaitSince !== undefined) {
        state.replyWaitSince = undefined;
        deps.onUnansweredReply?.(false);
      }
    },
  };
}
