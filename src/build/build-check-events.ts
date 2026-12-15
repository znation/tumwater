/** The presentation half of the build check: the scope vocabulary, the environmental-skip
 * warning's wording, and the build_check event's shape. Split out of build-check.ts — which
 * keeps the deterministic execution and classification (detect → spawn → classify) — because
 * wording and event construction are how the check is *described*, not how it *runs*: they
 * change when feed wording or event fields change, and several surfaces outside build-check.ts
 * (main-red.ts's baseline logger, redeploy.ts's mirror) construct the same event without ever
 * running a check. This module imports only types from build-check.js, so no runtime cycle.
 * runScopedBuildCheck (build-check-scoped.ts) is the only caller that both runs a check and
 * uses this wording; the baseline surfaces use the event/warning helpers alone. */

import { type HarnessEvent, type HarnessEventInput, logEventBestEffort } from "../events/events.js";
import type { ParkedBehind } from "../concurrency/check-permit.js";
import type { BuildCheckOutcome, BuildCheckRun, BuildSkipReason } from "./build-check.js";
import { hostLoadStarved } from "./host-sleep.js";

/** The scopes named in a build_check event logged from runScopedBuildCheck. The red-main
 * baseline names its own ("baseline") from main-red.ts, because the one-run-per-SHA cache and
 * in-flight dedup live in checkMainBaseline — the event there is logged by the paying role via
 * the onRun hook. */
export type BuildCheckScope = "gate" | "merge" | "batch";

/** Does this build_check scope stand for a full-suite verdict — merge, batch, or the red-main
 * baseline? A gate check can run a subset of the tree, so a scope outside this set is never a
 * full-suite check. The one vocabulary the three predicates that recognize a full-suite check
 * select on — isPassingFullCheck, isRedFullCheck, and the main-check reader's newest-merge-check
 * scan (status-main-check.ts) — so they cannot drift on which scopes count. The deadline-killed
 * failure costing in failure-time-spend.ts is a narrower pair (merge/batch only, with a status
 * and a timeout required), so it keeps its own check. `full` is the event's `full` field: false
 * (a check.mergeCommand run) is never a full-suite check. */
export function isFullCheckScope(scope: unknown, full?: unknown): boolean {
  // A merge or batch run of check.mergeCommand carries `full: false` (buildCheckEvent): it ran
  // the cheaper command, so it is no full-suite verdict whatever its scope.
  if (full === false) return false;
  return scope === "merge" || scope === "batch" || scope === "baseline";
}

/** Is this a passing build_check over the full suite? The scopes doctor's check row counts —
 * merge, batch and the red-main baseline — are isFullCheckScope's set; a gate check can run a
 * subset, so it is left out. */
export function isPassingFullCheck(ev: HarnessEvent): boolean {
  return ev.type === "build_check" && ev.status === "passed" && isFullCheckScope(ev.scope, ev.full);
}

/** The red sibling of isPassingFullCheck: a failed build_check over the same three scopes
 * (isFullCheckScope's set). A `skipped` check made no verdict about the tree, and a merge-scope
 * timeout is already remapped to `failed` by runScopedBuildCheck (`MERGE_SCOPES`), so `failed`
 * alone is the rule. The two predicates are mutually exclusive on `status`, so a fold branch on
 * them never sees the other's events. */
export function isRedFullCheck(ev: HarnessEvent): boolean {
  return ev.type === "build_check" && ev.status === "failed" && isFullCheckScope(ev.scope, ev.full);
}

/** How late a check's deadline timer may fire before the timeout's wording stops naming the
 * configured bound alone. Normal timer lag is milliseconds; past this the warning and the
 * merge-scope reason name the wall-clock time the deadline actually fired and how late (see
 * BuildCheckRun.deadlineLateMs), because "timed out after 300s" for a check that ran 712 s is
 * the false claim BUGS.md 2026-09-21 recorded. The exact lateness is on the build_check event
 * either way; this only keeps sub-second jitter out of the one-line warning. */
export const DEADLINE_LATE_TOLERANCE_MS = 5_000;

/** How much measured sleep (BuildCheckRun.sleptMs, host-sleep.ts) inside one check's run the
 * harness treats as none. Normal dark wakes are seconds; the sleep-caused failures BUGS.md
 * 2026-09-30 recorded spanned 59–252 s of a 116–275 s run. A run carrying more than this much
 * measured suspension is not a verdict about the tree: it is retried once from a clean attempt,
 * and a retry that also sleeps is recorded as unverified. Aligned with the deadline tolerance
 * above so neither measurement's noise floor crosses into policy on its own. */
export const SLEEP_SPAN_TOLERANCE_MS = 5_000;

/** Does a first attempt owe one clean retry before its outcome stands? True for weather that
 * says nothing about the tree: a skip from a signal the harness did not send, a timeout whose
 * deadline demonstrably fired late, and a failure the host slept through. The one rule for every
 * scope — runScopedBuildCheck and the red-main baseline (checkMainBaseline) both ask it. */
function owesCleanRetry(first: BuildCheckOutcome): boolean {
  if (first.status === "failed") return (first.run?.sleptMs ?? 0) > SLEEP_SPAN_TOLERANCE_MS;
  if (first.status !== "skipped") return false;
  return (
    first.skipReason === "killed" ||
    (first.skipReason === "timeout" && (first.run?.deadlineLateMs ?? 0) > DEADLINE_LATE_TOLERANCE_MS)
  );
}

/** Run one build-check attempt, priced, and give a verdict-less first attempt one clean retry
 * — the timing-and-counting discipline shared by runScopedBuildCheck (build-check-scoped.ts)
 * and the red-main baseline (checkMainBaseline, main-baseline.ts), so the two surfaces cannot
 * drift on how long one check "took" or on how many attempts a weather-killed run owes
 * (BUGS.md 2026-09-30). `run` starts one attempt; the returned `durationMs` prices the attempt
 * whose verdict stands — the first, unless owesCleanRetry, in which case the retry's. `onFirst`
 * prices the verdict-less first attempt the way the caller's surface reports runs
 * (runScopedBuildCheck logs a build_check event; checkMainBaseline feeds its onRun hook), so a
 * retried attempt's cost is still recorded even though its verdict is discarded.` */
export async function runWithCleanRetry(
  run: () => Promise<BuildCheckOutcome>,
  onFirst?: (outcome: BuildCheckOutcome, durationMs: number) => void,
): Promise<{ outcome: BuildCheckOutcome; durationMs: number }> {
  const startedAt = Date.now();
  const first = await run();
  let durationMs = Date.now() - startedAt;
  if (!owesCleanRetry(first)) return { outcome: first, durationMs };
  onFirst?.(first, durationMs);
  const retryStart = Date.now();
  const retry = await run();
  durationMs = Date.now() - retryStart;
  return { outcome: retry, durationMs };
}

/** Per-scope wording for the environmental-skip warning. The call sites' current messages
 * are identical apart from these words, so keying them on the scope keeps each surface's feed
 * line byte-for-byte what it is today. */
export const SCOPE_WORDS: Record<BuildCheckScope, { label: string; proceeding: string }> = {
  gate: { label: "check", proceeding: "proceeding to model review" },
  merge: { label: "merge check", proceeding: "proceeding to merge" },
  // The batch's next step after the check is the fast-forward — the same phrase the merge scope
  // uses (gate says "proceeding to model review" because its next step is the reviewer).
  batch: { label: "batch check", proceeding: "proceeding to merge" },
};

/** Scopes whose outcome used to gate a merge to main: runScopedBuildCheck still remaps a timeout
 * or an external signal kill at these scopes to a deterministic "failed", though parts 4l/3 and
 * 4m/3 removed their live callers. The gate scope's pre-check stays fail-open because the model
 * reviewer still stands behind it (BUGS.md: a build check that times out must not be read as a
 * pass). */
export const MERGE_SCOPES: ReadonlySet<BuildCheckScope> = new Set(["merge", "batch"]);

/** The proceeding reason a merge-scope check that made no verdict about the tree carries: the
 * run was killed, timed out, or spanned a host sleep, so nothing it saw is the change's
 * failure. The single home of that wording, shared by runScopedBuildCheck's four merge-scope
 * reasons (build-check-scoped.ts) and the gate pre-check's unverified-sleep detail
 * (review-precheck.ts), so the two surfaces cannot drift on it. */
export const UNVERIFIED_TREE = "the tree is unverified";

/** Format a millisecond measurement as seconds to one decimal place (`712.4`), the
 * granularity the timeout/sleep wording needs to name a wall-clock time without dragging in
 * sub-second noise. The one home of that format in this module: timedOutPhrase uses it for
 * both the elapsed time and the lateness it names, and sleptPhrase for the measured sleep. */
function oneDecimalSeconds(ms: number): number {
  return Math.round(ms / 100) / 10;
}

/** How a timed-out check is described: "timed out after <bound>s" when the deadline fired on
 * time, and otherwise the wall-clock time it actually fired at, with the configured bound and
 * the lateness beside it — so no warning or reject reason claims a bound the run did not keep
 * (BUGS.md 2026-09-21: "timed out after 300s" for checks that ran 331–1158 s, each one a host
 * that slept through the deadline). The bound is the run's own when it has one — what
 * runScriptGroup actually armed — and the caller's otherwise. Shared by buildCheckSkipWarning
 * and runScopedBuildCheck's merge-scope reason. */
export function timedOutPhrase(timeoutMs: number, run?: BuildCheckRun): string {
  const bound = run?.timeoutMs ?? timeoutMs;
  const late = run?.deadlineLateMs ?? 0;
  if (late <= DEADLINE_LATE_TOLERANCE_MS) return `timed out after ${bound / 1000}s`;
  // Name only what was measured: a sampled sleep span supports "the host was asleep"; without
  // one the lateness is a timer that ran late for an unmeasured reason (a starved or
  // swap-thrashing host, a harness stall), so it is reported as such rather than as a sleep.
  const cause =
    (run?.sleptMs ?? 0) > SLEEP_SPAN_TOLERANCE_MS
      ? "the host was asleep"
      : "no host sleep measured: the host was starved or tumwater stalled";
  return (
    `timed out after ${oneDecimalSeconds(bound + late)}s (its ${bound / 1000}s deadline fired ` +
    `${oneDecimalSeconds(late)}s late: ${cause})`
  );
}

/** Most a merge-scope deadline stretch contributes: the load-to-cores ratio and the diff-size
 * ratio each cap here, so a runaway load average or an outsized diff cannot turn a hung suite or
 * a slow review into an unbounded wait. Shared by starvedDeadlineMs and diffScaledMs. */
const STARVED_DEADLINE_MAX_FACTOR = 2;

/** Stretch `baseMs` by a stretch ratio capped at STARVED_DEADLINE_MAX_FACTOR, rounded to whole
 * milliseconds: the single home of the cap-and-round both merge-scope stretches apply, so the
 * load stretch and the diff stretch cannot drift from each other on the cap or the rounding.
 * Callers own the ratio and the guard that decides whether the stretch applies at all. */
function cappedStretchMs(baseMs: number, ratio: number): number {
  return Math.round(baseMs * Math.min(ratio, STARVED_DEADLINE_MAX_FACTOR));
}

/** The deadline a merge-scope check runs under: `baseMs` stretched by the host's load-to-cores
 * ratio (at most STARVED_DEADLINE_MAX_FACTOR) when the load average exceeds the core count,
 * else `baseMs` itself. 46 of 50 merge-scope rejections in one window were the 300 s deadline
 * firing on time under the team's own load, with a passing tail at 299.97 s — the check was
 * measuring the load, not the tree (BUGS.md 2026-10-12). */
export function starvedDeadlineMs(baseMs: number, load: { load1: number; cpus: number }): number {
  if (!hostLoadStarved(load)) return baseMs;
  return cappedStretchMs(baseMs, load.load1 / load.cpus);
}

/** The reviewed diff's size against which the post-merge reviewer's wall stretches. Calibrated
 * to the class this exists for: the largest-diff member (BUGS-FIXED.md "post-merge review of
 * 3b682bed …", a 270/247-line split, ~41 KB of diff) timed out 21× at the 900 s wall even after
 * the load-only stretch landed, so a diff of that size must already sit past the reference and
 * earn the 2× factor. It is deliberately NOT the reviewer's own `DIFF_MAX_BYTES` diff cap
 * (src/git/git-diff.ts, 200 KB): that cap bounds the prompt's text, not how many turns a
 * strong-tier review of the diff needs, and it sits well above every diff that has timed out,
 * so referencing it would stretch none of the class's members. */
export const REVIEW_DIFF_REFERENCE_BYTES = 20_000;

/** The budget the post-merge reviewer's wall gets for the reviewed diff's size: `baseMs` at or
 * under REVIEW_DIFF_REFERENCE_BYTES (see its calibration), and above it the overage ratio capped
 * at STARVED_DEADLINE_MAX_FACTOR — the same cap as the load stretch, so load and diff each
 * contribute at most 2× and a wedged review's quiet-watchdog wall is untouched (it is
 * independent of the run budget). A review of a large diff needs the diff's proportionally more
 * turns, so a wall that ignores its size kills a progressing review before its VERDICT. */
export function diffScaledMs(baseMs: number, diffBytes: number): number {
  if (!(diffBytes > REVIEW_DIFF_REFERENCE_BYTES)) return baseMs;
  return cappedStretchMs(baseMs, diffBytes / REVIEW_DIFF_REFERENCE_BYTES);
}
/** The note an on-time deadline kill carries when the host was starved: the load average
 * beyond the core count means the check shared the machine with the rest of the team, so the
 * 300 s kill is a statement about the deadline under load, not a measured verdict on the
 * change (BUGS.md 2026-10-12). Empty when the host had a core to spare. */
export function loadedHostPhrase(load: { load1: number; cpus: number }): string {
  if (!hostLoadStarved(load)) return "";
  return ` (host load average ${Math.round(load.load1)} on ${load.cpus} cores: the check ran starved, so the kill says nothing about the change itself)`;
}

/** The `<label> was killed by <signal> after <secs>s; <proceeding>` sentence for an external
 * signal kill — the one home of that phrasing, shared by buildCheckSkipWarning's "killed" skip
 * warning and runScopedBuildCheck's merge-scope unverified reason, so the two surfaces render
 * the same kill identically. A kill the caller could not attribute to a signal is described as
 * an external signal rather than pretending the timeout fired. */
export function killedPhrase(
  label: string,
  killed: { signal: string; durationMs: number } | undefined,
  proceeding: string,
): string {
  return killed
    ? `${label} was killed by ${killed.signal} after ${killed.durationMs / 1000}s; ${proceeding}`
    : `${label} was killed by an external signal; ${proceeding}`;
}

/** The `<label> ran while the host slept <secs>s mid-run; <proceeding>` sentence for a check
 * whose run spanned a measured host sleep — the one home of that phrasing, beside killedPhrase
 * and timedOutPhrase, so the merge-scope unverified reason and any later warning render the
 * same sleep identically. The measured amount is the run's own sleptMs (host-sleep.ts); it is
 * what makes this a statement about the host rather than a guess at one. */
export function sleptPhrase(label: string, sleptMs: number, proceeding: string): string {
  return `${label} ran while the host slept ${oneDecimalSeconds(sleptMs)}s mid-run; ${proceeding}`;
}

/** The `the dependency install (<pkgs>) failed[: <detail>]; skipping <label>; <proceeding>`
 * sentence for an "install" skip — the tree's lockfile pinned dependencies the walk-up did not
 * provide and installing them failed (dep-install.ts). One home, beside killedPhrase and
 * sleptPhrase, for the skip warning and the merge-scope unverified reason. A caller with no
 * install record (the red-main baseline's MainBaselineCheck) gets the name-less form. */
export function installFailedPhrase(
  label: string,
  install: { packages: string[]; detail?: string } | undefined,
  proceeding: string,
): string {
  const pkgs = install && install.packages.length > 0 ? ` (${install.packages.join(", ")})` : "";
  const detail = install?.detail ? `: ${install.detail}` : "";
  return `the dependency install${pkgs} failed${detail}; skipping ${label}; ${proceeding}`;
}

/** Did this outcome make no verdict about the tree? runScopedBuildCheck records that verdict-
 * less shape explicitly (`unverified: true`) at the merge scopes; a gate-scope failure carries
 * only the run's own sleep evidence (BuildCheckRun.sleptMs), so both spellings count. The
 * consumer that attributes a red — the review gate (review-precheck.ts) — asks this instead of
 * re-deriving the evidence, so the attribution policy cannot drift (BUGS.md 2026-09-30). */
export function unverifiedTreeOutcome(outcome: { unverified?: boolean; run?: BuildCheckRun }): boolean {
  return outcome.unverified === true || (outcome.run?.sleptMs ?? 0) > SLEEP_SPAN_TOLERANCE_MS;
}

/** The one-line warning for an environmental check skip, keyed on why the check could not run.
 * `label` names the check in the feed and `proceeding` says what happens despite the skip; the
 * scoped check (SCOPE_WORDS above) and the main-red hand-off's baseline check
 * (main-baseline.ts) differ only in
 * those two words, so the mapping lives here once instead of drifting per surface. A "killed"
 * skip carries the caller's `killed` info when it has it — the signal and the check's real
 * wall-clock, not the timeout bound — and a signal-less form otherwise, so the warning never
 * again names a timeout that did not fire. A "timeout" skip names the bound the run was armed
 * with, and when the caller passes the run and its deadline fired late, the time it really
 * fired at (timedOutPhrase). An "install" skip names the drifted packages and how the install
 * failed when the caller has the outcome's install record (installFailedPhrase). */
export function buildCheckSkipWarning(
  skipReason: BuildSkipReason,
  label: string,
  proceeding: string,
  timeoutMs: number,
  killed?: { signal: string; durationMs: number },
  run?: BuildCheckRun,
  install?: { packages: string[]; detail?: string },
): string {
  if (skipReason === "no-npm") return `no npm on PATH; skipping ${label}`;
  if (skipReason === "install") return installFailedPhrase(label, install, proceeding);
  if (skipReason === "toolchain") return `the toolchain is broken; skipping ${label}; ${proceeding}`;
  if (skipReason === "killed") return killedPhrase(label, killed, proceeding);
  return `${label} ${timedOutPhrase(timeoutMs, run)}; ${proceeding}`;
}

/** The build_check event's record of when the check itself ran (BuildCheckRun): spawn and
 * settle times on every run, plus the armed bound and the deadline's lateness when it fired.
 * Spread into every build_check event by buildCheckEvent below, so the feed can separate the
 * check's own wall-clock from the probe around it, and a deadline that fired late from one
 * that fired on time. Empty when nothing was spawned. */
function buildCheckRunFields(outcome: BuildCheckOutcome): Record<string, number> {
  const run = outcome.run;
  if (!run) return {};
  return {
    spawnedAt: run.spawnedAt,
    settledAt: run.settledAt,
    ...(run.deadlineLateMs === undefined
      ? {}
      : { timeoutMs: run.timeoutMs, deadlineLateMs: run.deadlineLateMs }),
    // The measured host sleep inside the run (host-sleep.ts), when the platform could measure
    // one — the field BUGS.md 2026-09-30 added so a sleep that finishes inside the deadline
    // still leaves its trace on the feed.
    ...(run.sleptMs === undefined ? {} : { sleptMs: run.sleptMs }),
  };
}

/** The one home of the build_check event's shape — `{ source, type: "build_check", scope,
 * status, script, durationMs }` plus the run-timing fields (buildCheckRunFields above) —
 * so the feed's most expensive event type cannot drift a field between its four surfaces:
 * runScopedBuildCheck's two priced events in build-check-scoped.ts (the killed retry and the
 * final verdict) and the red-main baseline loggers (main-red.ts's baselineCheckLogger,
 * redeploy.ts's redeploy mirror), which all paid the run whose timings the event carries. */
export function buildCheckEvent(
  source: string,
  scope: BuildCheckScope | "baseline" | "rerun",
  outcome: Pick<BuildCheckOutcome, "status" | "script" | "run" | "counts" | "install" | "failingTests">,
  durationMs: number,
  /** True for a historical merge/batch run of check.mergeCommand: the event then carries `full:
   * false`. */
  cheaper = false,
): HarnessEventInput {
  return {
    source,
    type: "build_check",
    scope,
    ...(cheaper ? { full: false } : {}),
    status: outcome.status,
    script: outcome.script,
    durationMs,
    ...buildCheckRunFields(outcome),
    // The harness's own attestation of the runner's summary (parseTestCounts), carried on
    // passed and failed outcomes when the check printed a summary block.
    ...(outcome.counts ? { counts: outcome.counts } : {}),
    // The failing test titles (parseFailingTests) when a failure named them: the feed, the
    // logs and the GUI read this event, so a red check names WHAT failed like its main_red_hold
    // sibling (BUGS.md 2026-11-11: a red check that named nothing read as a bare failure).
    ...(outcome.failingTests && outcome.failingTests.length > 0 ? { failingTests: outcome.failingTests } : {}),
    // The lockfile install the check ran first (dep-install.ts): which direct dependencies had
    // drifted, and what the install cost — priced apart from the check's own durationMs.
    ...(outcome.install
      ? {
          installed: outcome.install.packages,
          installMs: outcome.install.durationMs,
          ...(outcome.install.detail ? { installError: outcome.install.detail } : {}),
        }
      : {}),
  };
}

/** A scoped check that waited at least this long for a process-wide check permit is worth an
 * event: it is the operator's signal that `maxConcurrentChecks` is too small for the team. */
export const CHECK_WAIT_EVENT_MS = 30_000;

/** Log one `check_wait` when a scoped check waited at least CHECK_WAIT_EVENT_MS for a check
 * permit; a shorter wait is ordinary queueing and stays silent. The one home of the event's
 * shape, beside buildCheckEvent. Best-effort: an unwritable feed must not fail the check. */
export function logCheckWaitEvent(
  root: string,
  role: string,
  scope: BuildCheckScope,
  waitedMs: number,
  parked?: ParkedBehind,
): void {
  if (waitedMs < CHECK_WAIT_EVENT_MS) return;
  logEventBestEffort(root, { source: role, type: "check_wait", role, scope, waitedMs, ...parked });
}

/** One baseline check run as checkMainBaseline's onRun hook reports it: the outcome that ran
 * and its wall-clock. Named once so the hook signatures that take it — main-baseline.ts's
 * checkMainBaseline and mainIsGreen and main-red.ts's baselineCheckLogger — cannot drift apart
 * from the logger below. */
export interface BaselineCheckRun {
  outcome: BuildCheckOutcome;
  durationMs: number;
}

/** The onRun hook that logs one baseline check's build_check event through `log` under `source`:
 * main-red.ts's baseline logger (logEventBestEffort) and redeploy.ts's green-check and witness
 * hooks
 * all turn the same run shape into the same baseline event, so that mapping lives here once
 * instead of as three hand-rolled closures. `log` receives the event alone; a caller binds its
 * root (logEventBestEffort) or its RedeployEvent sink. */
export function baselineCheckEventLogger(
  source: string,
  log: (event: HarnessEventInput) => void,
): (run: BaselineCheckRun) => void {
  return ({ outcome, durationMs }) => log(buildCheckEvent(source, "baseline", outcome, durationMs));
}
