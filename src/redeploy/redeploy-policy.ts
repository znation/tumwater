import { HOUR_MS, DAY_MS } from "../text/datetime.js";
import type { BuildStaleness } from "../build/build-info.js";
import type { CompileResult } from "../build/build-stage.js";

/** Self-redeploy for a self-hosting team (see build/build-info.ts for why): when main's build
 * inputs have moved past the running build, verify that main is green, compile it into a staging
 * dir, drain the team (no new runs; in-flight ones finish or are aborted resumably after
 * RESTART_DRAIN_MAX_MS), swap the compiled tree into dist/, and ask the supervisor
 * (src/process/supervisor.ts) to respawn the harness onto it by exiting RESTART_EXIT_CODE. Every
 * step is non-blocking from the orchestrator's poll: the green check and the compile run in the
 * background and are consulted on later polls, so a slow `npm test` never stalls scheduling.
 * Completed restarts are rate-limited to one per RESTART_COOLDOWN_MS (BUGS.md 2026-09-11), so
 * sustained main churn cannot halt the team for a drain over and over.
 *
 * This module is the POLICY — the injectable effects interface (RedeployDeps), the
 * cooldown/escalation knobs the state machine decides with, and the RESTART_EXIT_CODE handshake
 * the supervisor respawns on. Pure policy: every effect arrives through RedeployDeps, so the
 * tests drive it with scripted fakes. The state machine that consumes this policy is Redeployer
 * in redeployer.ts; the production wiring — the mirror worktree, the baseline check, the staged
 * compile, the dist swap, the state-file record — lives beside it in redeploy.ts. The behavior
 * contract both halves serve:
 *
 * Nothing here is fail-open: a red main, a failed compile, or a swap error blocks the restart for
 * that head and the team keeps running the old build until main moves again. A green check that
 * REJECTS is the one non-verdict — it could not run, so it says nothing about the tree: the
 * pending head is dropped, one warning is logged per episode, and the next poll re-runs the
 * check (BUGS.md 2026-09-16). A block says so out loud — one warning event, and the reason in
 * BuildStatus.restartBlocked, which the dashboards and doctor render — because a stale build that
 * is about to be replaced and one that never will be look identical otherwise (BUGS.md
 * 2026-09-08). A green, compiled build can still be unable to START here — the environment, not
 * the code, fails `tumwater start`'s startup gate — so that gate is asked before the team is held
 * and again right before the swap, and a failure refuses the restart with a `restart_refused`
 * event instead of trading a running team for a child that exits on its first line (BUGS.md
 * 2026-09-23). Every run a restart interrupts resumes on the new build through the same resume
 * machinery a Ctrl+C uses, so a restart loses no work. */

/** The exit code a supervised `tumwater start` child uses to say "rebuilt; respawn me" —
 * EX_TEMPFAIL, distinct from success (0), fail() (1) and a forced Ctrl+C (130). */
export const RESTART_EXIT_CODE = 75;

/** The COLD-START drain window: how long a pending restart waits for in-flight ROLE runs before
 * aborting them (they resume on the new build) when the orchestrator has too few completed-run
 * samples to derive one. Measured across the whole unbroken hold, not per head — see
 * Redeployer.drainSince. Director runs are exempt: an in-flight human prompt extends the hold
 * without any cap (see poll).
 *
 * The live window tracks the team's real run duration: the orchestrator passes the p75 of recent
 * completed work-bearing role runs (InFlightCounts.roleRunP75Ms) and poll uses it in place of
 * this constant once it has enough samples (BUGS.md 2026-09-18). The hand-set 30 minutes had not
 * been re-derived since an earlier backend; measured p50 was 46 min and p75 82 min, so the drain
 * timed out on 60% of runs — paying the full idle cost of waiting plus the interruption cost of
 * not waiting. */
export const RESTART_DRAIN_MAX_MS = 30 * 60_000;

/** How often a COMPLETED auto-restart may land — at most once per this window (BUGS.md
 * 2026-09-11): under sustained main churn every stale head would otherwise drive a full
 * hold+drain+swap episode back to back, halting the team for a drain over and over. Bounds
 * frequency across episodes; RESTART_DRAIN_MAX_MS bounds the drain within one. Cut from twelve
 * hours to four on 2026-10-20: the last eight drains took a median of about 7 min (2 s to
 * 26 min) and only one aborted runs, so the longer wait cost more than the drains it prevented. */
export const RESTART_COOLDOWN_MS = 4 * HOUR_MS;

/** The cooldown in whole hours — the one home of that ms→h division, for the warning text. */
export const RESTART_COOLDOWN_HOURS = RESTART_COOLDOWN_MS / HOUR_MS;

/** The cooldown's urgency carve-out (BUGS.md 2026-09-30): when the RUNNING build's own commit
 * carries a red baseline verdict, the deferral is cut to this window instead of the ordinary
 * cooldown — a red running build is not churn but the exact predicament the self-redeploy exists
 * to end, and the rate limit protects against storms, not against a team knowingly executing
 * code its own tree fails. Still a real delay, so consecutive reds cannot storm: one episode
 * per this window at most, each swap giving the team a chance to merge on green. */
export const RESTART_URGENT_COOLDOWN_MS = 15 * 60_000;

/** The urgent carve-out in whole minutes — the one home of that ms→min division, beside the
 * constant it derives from, so the three redeployer.ts warnings that restate the length in
 * their operator-facing text cannot disagree with the ms value if either is ever retuned. */
export const RESTART_URGENT_COOLDOWN_MIN = RESTART_URGENT_COOLDOWN_MS / 60_000;

/** How long a build may stay CONTINUOUSLY stale before the pin itself — not any one head's
 * failure — is warned about (BUGS.md 2026-09-29): under churn each per-head warning names a
 * different commit, so the aggregate — hours pinned on a stale build while every rebuild dies —
 * raised no alarm anywhere the operator reads. One warning at this age, then at most one per
 * STALE_ESCALATE_EVERY_MS for as long as the episode lasts. */
export const STALE_ESCALATE_AFTER_MS = 6 * HOUR_MS;

/** The sustained-pin warning's repeat cadence: daily, not per poll and not per head. */
export const STALE_ESCALATE_EVERY_MS = DAY_MS;

/** What the orchestrator should do this poll: `hold` starts no new runs (a restart is pending),
 * `restart` means dist/ now holds the new build — stop and exit RESTART_EXIT_CODE. */
export type RedeployAction = "none" | "hold" | "restart";

/** How many runs are in flight, split by whether the drain may abort them: resumable runs
 * (every role's) get one drain window, a director run (an explicit human prompt, never
 * resumed) holds the restart open without any cap (plans/director-counts.md part 1/6). */
export interface InFlightCounts {
  /** Resumable runs holding a maxConcurrent permit — the ones with an agent run to wait for
   * or abort, and what `abortedRuns` reports. A run reserved but still parked in the semaphore
   * queue is not counted: the orchestrator's start gate keeps it from starting while a restart
   * is pending, so there is nothing of it to drain (BUGS.md 2026-09-23). Counted from the
   * orchestrator's permit-holder set by `RoleRunner.resumes`. */
  abortable: number;
  /** Director runs holding a permit — never resumed, so a restart waits them out instead of
   * aborting them ("a restart waits it out", plans/director-counts.md). Same permit-holder
   * set as `abortable`, split by `resumes`. */
  waitedOut: number;
  /** p75 of recent completed work-bearing role-run durations (ms) — runs that ended with
   * something to show, never a seconds-long `no_change` re-check (runTimedRoleRun filters
   * them out; BUGS.md 2026-09-30) — or null/absent when too few samples: the drain window
   * tracks the team's real run duration instead of the cold-start constant
   * (BUGS.md 2026-09-18). */
  roleRunP75Ms?: number | null;
}

/** The effects the redeploy policy drives, injectable so the policy is testable without git,
 * tsc, or a real team. Production wiring is createRedeployer below. */
export interface RedeployDeps {
  /** How far the running build is behind `mainHead` (null: not this repo's build). */
  staleness(mainHead: string): Promise<BuildStaleness | null>;
  /** Is main's own build/test suite green at `mainHead`? A project with no declared check (or
   * an environmental skip) reads as green — the same warn-and-proceed the gates use. */
  mainGreen(mainHead: string): Promise<boolean>;
  /** Compile `mainHead` into its staging dir and stamp it; `detail` explains a failure, and
   * `rejected` marks a compile that never ran (a spawn failure — a rejection, not a verdict).
   * A rejected promise says the same — the environment failed before a verdict could be
   * produced — and is retried on the next poll rather than latched. */
  compile(mainHead: string): Promise<CompileResult>;
  /** Move `mainHead`'s staged build into place as the live dist/. Throws on failure. */
  swap(mainHead: string): void;
  /** Would a new generation pass `tumwater start`'s startup gate in this repo right now? The
   * problem it would exit on, or null when it would boot — production asks startup-gates.ts's
   * runStartupProblem, the same function the child's own cmdStart runs (BUGS.md 2026-09-23). */
  bootProblem(): Promise<string | null>;
  /** Does `buildSha` — the RUNNING build's own commit — carry a red baseline verdict? The
   * cooldown's urgency carve-out asks this (BUGS.md 2026-09-30): a red running build cuts the
   * ordinary deferral to RESTART_URGENT_COOLDOWN_MS. A verdict already in the team-shared cache
   * answers free; a cold cache — no worktree has baselined this SHA in this process, which is
   * the standing state for a stale build since checkMainBaseline only ever runs at main's tip
   * — is recovered by running the baseline check ONCE on the build SHA itself, in a dedicated
   * witness worktree, which fills the same cache for every later consult. null means no
   * verdict was obtainable (no declared check, or an environmental skip) — never read as red. */
  buildRed(buildSha: string): Promise<boolean | null>;
}

/** The record of COMPLETED auto-restarts — where poll reads the cooldown's start from and
 * writes a new completion right before it returns "restart" (BUGS.md 2026-09-11). It must
 * survive the process exit that IS the restart: orchestrator.json is per-process-lifetime, so
 * production keeps this in its own small file under .tumwater/state/; tests inject their own. */
export interface AutoRestartRecord {
  /** When the last completed auto-restart landed (epoch ms) — null when none yet. Read once at
   * construction. */
  readonly lastAt: number | null;
  /** Persist a completion at `at` (epoch ms). Called inside poll immediately before it returns
   * "restart": the process exits right after, so no later cleanup could write it. */
  record(at: number): void;
}
