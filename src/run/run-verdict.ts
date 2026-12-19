/** The UNFULFILLED-VERDICT half of a finished pi run's classification (see runner-outcome.ts's
 * handlePiResultPhase for the seam): everything that decides a run left nothing landable — abort,
 * config request, quiet kill, timeout, refusal, failure without changes, or no change at all —
 * with the staging handoff (src/run/run-stage.ts) staying in the run pipeline. Returns null when
 * the run IS fulfillable, which the pipeline answers with stageRunMerge. Split out of runner.ts so
 * the runner keeps only its plumbing (state saves, prompt assembly, the pi wiring) and the verdict
 * tree reads next to its sibling outcome modules (run-outcome, run-apply, run-stage). */
import type { RunnerState } from "../runner/runner-state-types.js";
import type { PiRunResult } from "../pi/pi-run-result.js";
import type { TumwaterConfig } from "../config/config-schema.js";
import { imageReroute } from "../agent/image-input.js";
import type { RunOutcome } from "./run-outcome.js";
import type { CiResult, FlowResult, FiledResult, RemoteResult } from "../verdict/reply-contract.js";
import type { PendingPrompt } from "../inbox/pending-prompt.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { baseRoleOf } from "../roles/runner-ids.js";
import { isDirty, deleteRef } from "../git/git.js";
import { applyConfigRequest } from "../config/config-request.js";
import { applyDirectorRequest } from "../inbox/director-request.js";
import { queueSweepIfQuestionsAdded } from "../inbox/no-decision-sweep.js";
import { diagnoseNoChange, extractNoChangeAnswer } from "../verdict/no-change.js";
import { handleRefusal, refusalContradiction } from "../verdict/refusal.js";
import { extractSummary } from "./commit-message.js";
import { errorMessage } from "../text/text.js";
import { recordParity } from "../observer/ci-parity.js";
import { resetWorktreeToMain } from "../git/worktree.js";
import { recordDismissedFiling, recordDismissedFlow, recordDismissedRemote } from "./run-dismiss.js";
import { readPiListedModels } from "../pi/pi-listed-models.js";
import { rejectedRefName } from "../paths.js";
import { logEventBestEffort } from "../events/events.js";
import { subscriptionWindowRejected } from "../agent/claude/claude-account.js";

interface RunVerdictContext {
  /** The trailer's Model line for the seam this run ran on (see modelTrailerLine). */
  modelLine?: string;
  root: string;
  role: string;
  mainBranch: string;
  /** The role's live state object — mutated in place (`lastError`), not swapped. */
  state: RunnerState;
  /** The dequeued prompt's requeue policy (src/inbox/pending-prompt.ts): unfulfilled outcomes
   * re-queue the raw director request through it. */
  pending: PendingPrompt;
  /** Assistant turns folded into this run so far — the same field handleRefusal reads. */
  turns: number;
  /** The raw director prompt this run is executing (null for role runners). */
  userPrompt: string | null;
  /** The team config, when the caller can provide it, used to resolve an image-reroute
   * target (plans/image-input.md part 4/5). Absent in the unit harness, so those contexts
   * keep the part-3 behavior (a blind read errors) rather than routing to a phantom tier. */
  config?: TumwaterConfig;
  /** Which pair set the image reroute may look among (plans/image-input.md "Reroute target"
   * "Regime"): the primary tiers normally, the free fallback pairs while the budget gate is
   * on fallback. Defaults to the primary regime. */
  rerouteRegime?: "primary" | "fallback";
  /** The selector string of the model this run's runs started on — the `from` half of the
   * image_reroute event and the handoff note (the model the blind run was on). */
  runModel?: string;
  /** The revision round this run holds the rejected diff for (plans/revise-rejected.md), or
   * undefined when the run is not a revision. A per-role user-request or resume run leaves
   * `state.revision` set by design but passes undefined here, so the drop branch can never
   * discard a pending revision from a run that did not apply it. */
  revisionRound?: number;
  wt: string;
  pi: PiRunResult;
  flow: FlowResult | null;
  /** The `feedback` observer's FILED record, or null for every other role. */
  filed: FiledResult | null;
  /** The `ci` observer's CI record, or null for every other role. */
  ci: CiResult | null;
  /** The `ci` observer's REMOTE record, or null for every other role and for a ci run whose
   * prompt carried no Remote CI block (plans/remote-ci.md "The ledger"). */
  remote: RemoteResult | null;
  warn(message: string): void;
  /** Merge the worktree branch on main with the role's shared wiring (refusal-note merges). */
  merge(wt: string, summary: string): Promise<RunOutcome["result"]>;
  finishAbortedRun(): Promise<RunOutcome>;
}

/** End a run as an abort that arms a resume, the arming the subscription-rejected and
 * budget-capped arms share: the lease release reads `resumePending` as soon as the run
 * returns (runOnceInLeasePhase), before applyRunOutcome runs, so without this the slot is
 * detached and the kept worktree/session edits are lost. Filed here so that arming's timing
 * invariant cannot drift between the two arms (the error-dirty arm arming itself inline). */
function abortWithResume(
  s: RunnerState,
  ctx: RunVerdictContext,
  pi: PiRunResult,
  lastError: string,
  result: "error" | "aborted",
  resumeCause: "rate-limit" | "budget-capped",
): RunOutcome {
  s.lastError = pi.errorMessage ?? lastError;
  s.resumePending = true;
  ctx.pending.requeueForResume(s, ctx.userPrompt);
  return { result, resumeCause };
}

/** End a run as an unfulfilled error: record `lastError`, re-queue the raw prompt for a later
 * fresh run (requeueUnfulfilled) and return the error outcome — the terminal the timeout and
 * image-blind arms share, filed here so the "record lastError, re-queue unfulfilled, end as
 * error" contract cannot drift between them (the resume-arming twin is abortWithResume above;
 * failedRunArm's error path keeps its own split because it arms a resume for a dirty worktree
 * and sets lastError before that choice). */
function unfulfilledError(s: RunnerState, ctx: RunVerdictContext, message: string): RunOutcome {
  s.lastError = message;
  ctx.pending.requeueUnfulfilled(ctx.userPrompt);
  return { result: "error" };
}

/** Consume the worktree's harness-mediated config request, when this role leaves one
 * (plans/portability.md §3/7): the director (and the feature role, for a declared
 * `check.command`) may have left a config request in its worktree. Consume it here — after
 * the abort return (a deliberate abort still discards an unfulfilled request) and before
 * every staging path (quiet-kill, timeout, refusal, isDirty, commitAll) — so the request
 * file never enters a diff or a review prompt, and a quiet-killed/timeout re-run starts
 * clean instead of losing the request to the reset. Applied names are announced by the
 * orchestrator's ~2 s live reload (one config_changed event naming the keys); this run
 * logs only the rejection paths. */
async function consumeConfigRequest(ctx: RunVerdictContext): Promise<void> {
  if (ctx.role === DIRECTOR_ROLE || baseRoleOf(ctx.role) === "feature") {
    const request = await applyConfigRequest(ctx.root, ctx.wt);
    if (request) {
      if (request.error) ctx.warn(`config request rejected: ${request.error}`);
      if (request.ignored.length)
        ctx.warn(
          `config request ignored key(s): ${request.ignored.join(", ")} — only customRoles and check.command are accepted`,
        );
    }
  }
}

/** Consume a bugfix run's director-review request (role-catalog.ts's bugfix find): a bugfix
 * run that could not reproduce its bug leaves one in its worktree — consume it here, after
 * the abort return and before every staging path, beside the config-request block — so the
 * file is queued as one director prompt and deleted before it can enter a diff (INV-B8). */
function consumeDirectorRequest(ctx: RunVerdictContext): void {
  if (baseRoleOf(ctx.role) === "bugfix") {
    const request = applyDirectorRequest(ctx.root, ctx.wt);
    if (request !== null && "error" in request) ctx.warn(`director request rejected: ${request.error}`);
  }
}

/** Queue the no-decision question sweep (PLANS.md's No-decision mode part 3/3): with autoDecide
 * on, a finished role run that left a question in its worktree's QUESTIONS.md that main's copy
 * does not carry queues one director prompt to answer them — here, after the abort return and
 * before every staging path, beside the two request consumers, so the prompt is queued whether
 * the run stages or not. The director role never sweeps: its answer run only moves entries out
 * of `## Open` (so its edits never add a title main lacks), and a director run that files a
 * question for the operator must not wake the director for its own entry. A queue failure
 * warns like the consumers' warnings and never blocks staging; resolveRunVerdict never throws,
 * so an unexpected sweep failure warns too. */
async function queueNoDecisionSweep(ctx: RunVerdictContext): Promise<void> {
  if (ctx.config?.autoDecide !== true || ctx.role === DIRECTOR_ROLE) return;
  try {
    const out = await queueSweepIfQuestionsAdded(ctx.root, ctx.wt, ctx.mainBranch, ctx.config);
    if (out !== null && "error" in out) ctx.warn(`no-decision sweep failed: ${out.error}`);
  } catch (err) {
    ctx.warn(`no-decision sweep failed: ${errorMessage(err)}`);
  }
}

/** Classify what the finished run left behind; null means the run is fulfillable and staging
 * should take over. Never throws: every branch returns an outcome, recording what went wrong
 * in `state.lastError` or a warning event. */
export async function resolveRunVerdict(ctx: RunVerdictContext): Promise<RunOutcome | null> {
  const { pi, state: s } = ctx;
  // A run whose `--resume` target the backend no longer holds records why before any branch
  // returns: the resume guard the next run consults is the transcript FILE, which can outlive
  // the conversation (a torn/empty file, or the fake's planted one), so this verdict must
  // outrank it. The failed-dirty arm below is the common case, but an aborted, quiet-killed, or
  // progressing-timeout run keeps the same session and arms the same resume (run-apply.ts), so
  // recording it once here covers every path that resumes (BUGS.md 2026-10-09). Director runs
  // never resume, so the flag is role-only.
  if (pi.resumeMissing && ctx.role !== DIRECTOR_ROLE) s.resumeMissing = true;
  // A killed run (shutdown or timeout) may leave half-done edits; never commit those.
  // The next run's reset discards them.
  if (pi.aborted) return ctx.finishAbortedRun();
  ctx.pending.clear();
  await consumeConfigRequest(ctx);
  consumeDirectorRequest(ctx);
  await queueNoDecisionSweep(ctx);
  const early = await earlyVerdict(ctx);
  if (early !== undefined) return early;
  const changed = await isDirty(ctx.wt);
  const late = await changedVerdict(ctx, changed);
  if (late !== undefined) return late;
  return null;
}

/** Run the early verdict arms in the table's order and short-circuit on the first that
 * applies so the verdict tree reads as a list: every arm decides on the run's result alone
 * and returns undefined to fall through; undefined back here means none applied. */
async function earlyVerdict(ctx: RunVerdictContext): Promise<RunOutcome | undefined> {
  for (const arm of EARLY_VERDICT_ARMS) {
    const outcome = await arm(ctx);
    if (outcome !== undefined) return outcome;
  }
  return undefined;
}

/** Run the changed verdict arms in the table's order against the worktree's dirty state and
 * short-circuit on the first that applies: every arm returns undefined to fall through; undefined
 * back here means none applied, so the run is fulfillable and staging takes over. */
async function changedVerdict(
  ctx: RunVerdictContext,
  changed: boolean,
): Promise<RunOutcome | undefined> {
  for (const arm of CHANGED_VERDICT_ARMS) {
    const outcome = await arm(ctx, changed);
    if (outcome !== undefined) return outcome;
  }
  return undefined;
}

/** A verdict arm: one named decision over the run's result alone. Every arm returns
 * undefined to fall through; a run reaches null only when no arm applies. */
type VerdictArm = (
  ctx: RunVerdictContext,
) => RunOutcome | undefined | Promise<RunOutcome | undefined>;

/** A verdict arm that also reads whether the finished run left the worktree dirty. */
type ChangedVerdictArm = (
  ctx: RunVerdictContext,
  changed: boolean,
) => RunOutcome | undefined | Promise<RunOutcome | undefined>;

/** The verdict arms that decide on the run's result alone, in the order they run.
 * A new early verdict arm is one row here. */
const EARLY_VERDICT_ARMS: readonly VerdictArm[] = [
  quietKillArm,
  progressingTimeoutArm,
  timeoutArm,
  subscriptionRejectedArm,
  budgetCappedArm,
  imageBlindArm,
  refusalArm,
];

/** The verdict arms that read the worktree's dirty state, in the order they run.
 * A new changed verdict arm is one row here. */
const CHANGED_VERDICT_ARMS: readonly ChangedVerdictArm[] = [failedRunArm, revisionDropArm, noChangeArm];

/** The `pi.quietKilled || pi.stallKilled` decision: a hung tool call — or one that the
 * per-call stall-kill stopped while the run was otherwise progressing — keeps the session and
 * the worktree's edits, so applyRunOutcome resumes them promptly (Director runs re-queue
 * their prompt fresh). The two kill flags are mutually exclusive, and the resume bridge must
 * name the right cause: a total-silence kill reads as "hung-tool" (the runner's default when
 * no cause is passed), the per-call one as "stalled-tool" — the run WAS making progress, so
 * the bridge must not tell the resumed session its whole run went quiet. */
function quietKillArm(ctx: RunVerdictContext): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  if (pi.quietKilled || pi.stallKilled) {
    // A hung tool call, not a slow run: the session and the worktree's edits are intact.
    // Preserve both — applyRunOutcome resumes them promptly like an interruption instead of
    // leaving hours of work for the next run's reset to discard. Director runs never resume;
    // their prompt goes back to the inbox to run fresh, as on any other unfulfilled kill.
    s.lastError = pi.errorMessage ?? "killed as hung";
    ctx.pending.requeueForResume(s, ctx.userPrompt);
    // A quiet kill with no named cause resumes with the default "hung-tool" bridge (the
    // runner's fallback in scheduleQuietKilledOutcome); only the per-call stall-kill must
    // name its own cause, because that run WAS making progress.
    return pi.stallKilled
      ? { result: "quiet_killed", resumeCause: "stalled-tool" }
      : { result: "quiet_killed" };
  }
  return undefined;
}

/** The `pi.timedOut && pi.timedOutProgressing` decision: a slow run still making progress is
 * kept (session and worktree edits) and resumed, bounded by the quiet-kill streak. */
function progressingTimeoutArm(ctx: RunVerdictContext): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  if (pi.timedOut && pi.timedOutProgressing) {
    // The deadline fired on a run still making progress: a slow run, not a failed one, and
    // the slow run is exactly the case where discarding costs the most (BUGS.md 2026-09-29:
    // 97 timeouts in 8 hours, ~55 agent-hours discarded). Handle it the way a quiet kill is
    // handled — keep the session and the worktree's edits, resume promptly, bounded by the
    // same quiet-kill streak — while a run with no recent progress keeps the discard path
    // below. Director runs never resume; requeueForResume re-queues their prompt
    // fresh (src/inbox/pending-prompt.ts), and applyRunOutcome schedules the immediate retry
    // without a resume.
    s.lastError = pi.errorMessage ?? "timed out while still making progress";
    ctx.pending.requeueForResume(s, ctx.userPrompt);
    return { result: "quiet_killed", resumeCause: "timeout" };
  }
  return undefined;
}

/** The plain `pi.timedOut` decision: an unfulfilled run with no recent progress re-queues to
 * run fresh (its half-done edits are discarded by the reset). */
function timeoutArm(ctx: RunVerdictContext): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  if (pi.timedOut) {
    // The request never ran to completion and no work merged: put it back so the next
    // run retries it. (A killed run's half-done edits are discarded by the reset.)
    return unfulfilledError(s, ctx, pi.errorMessage ?? "timed out");
  }
  return undefined;
}

/** The subscription-window-rejected decision: a hold, arming the resume so the kept worktree
 * and session survive the wait until `resetsAt` (plans/agent-backends.md §8, parts 6c/7
 * and 6e/7). */
function subscriptionRejectedArm(ctx: RunVerdictContext): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  // A subscription claude run the usage window rejected is a hold, not a run failure: the
  // team hold keeps every subscription claude seam from starting until `resetsAt`
  // (plans/agent-backends.md §8, part 6c), and this run's session and worktree edits must
  // survive the wait — the next eligible run resumes them (part 6e) instead of committing
  // partial work or resetting the worktree to main. The rejected-window reading is the
  // signal (subscriptionWindowRejected), so a pi 429, an API-billed run, or an overage
  // window keeps the paths below.
  if (!pi.ok && ctx.role !== DIRECTOR_ROLE && subscriptionWindowRejected(pi)) {
    // The rejection is a hold, not a run failure: arm the resume (the arming the lease
    // release reads as soon as the run returns, before applyRunOutcome) so the kept worktree
    // and session survive the wait. This is the same arming the budget-capped arm below does.
    return abortWithResume(s, ctx, pi, "claude subscription usage window rejected", "error", "rate-limit");
  }
  return undefined;
}

/** The budget-capped decision: a budget handback that keeps the session and worktree edits and
 * arms the resume so the next run hands off over the kept worktree (part 7a/7). */
function budgetCappedArm(ctx: RunVerdictContext): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  // An API-billed claude run cut off at its per-run `--max-budget-usd` cap is a budget
  // handback, not a failed run: the remaining daily budget is spent, so the run stopped with
  // its session and worktree edits intact. Keep both and let the next run hand off over the
  // kept worktree (plans/agent-backends.md §7, part 7a/7); the cap is what keeps one runaway
  // run from overshooting the daily cap. `aborted` is the budget-handback result
  // (src/runner/runner-recovery.ts) and schedules the resume promptly.
  if (!pi.ok && ctx.role !== DIRECTOR_ROLE && pi.budgetCapped) {
    // The per-run cap is a handback, not a failure: arm the resume (shared with the
    // subscription-rejected arm above) so the next run hands off over the kept worktree.
    return abortWithResume(s, ctx, pi, "claude per-run budget cap reached", "aborted", "budget-capped");
  }
  return undefined;
}

/** The failure message a run that ended on a blind read names when the agent gave none of its
 * own: the image path the model could not see, unless the kill carried a more specific reason
 * (pi.errorMessage). Shared by the two failing arms of imageBlindArm below — the one-hop-already
 * branch and the no-reroute-target branch — so the "could not read the image" wording cannot
 * drift between them. The reroute arm does NOT use it: its own lastError names the target's
 * tier too. */
function blindReadFailureMessage(pi: PiRunResult, path: string): string {
  return pi.errorMessage ?? `read ${path}, but the model cannot read images`;
}

/** The image-blind decision: a run stopped the moment its agent read an image its model cannot
 * see. One hop to an image-capable reroute target is taken when one exists; otherwise the
 * run fails and the prompt re-queues (plans/image-input.md "Failing the tick"). */
function imageBlindArm(ctx: RunVerdictContext): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  // A run the runner killed the moment its agent read an image its model cannot see
  // (plans/image-input.md "Failing the tick"): pi strips such an image from the request, so
  // the agent was about to answer about a picture it never saw. The run was deliberately
  // stopped before it could work on, so its half-done edits are discarded exactly as a
  // timed-out run's are — nothing to resume, and the prompt re-queues to run fresh on a
  // model that CAN see, with one reroute hop to an image-capable target (the arm below). The
  // error backoff and streak apply as for any error.
  if (pi.imageBlind) {
    // One hop only (plans/image-input.md "Rerunning on a model that can read images"): a
    // run that ALREADY started on the image-capable target and still read blind is not
    // rerouted a second time — it fails, so a misreadable image cannot bounce the role
    // between tiers forever. Set at run start by runPhase when it routes a run onto the
    // target (blind-read handoff or attachment preflight).
    if (s.imageRerouteActive) {
      // No work was done (the run was killed at the first read): nothing to resume, and the
      // prompt re-queues to run fresh later like any other error. The error backoff/streak
      // apply as usual.
      return unfulfilledError(s, ctx, blindReadFailureMessage(pi, pi.imageBlind.path));
    }
    // Otherwise, when the role's tier has an image-capable reroute target, the failed work
    // is not discarded: the next run starts directly on that target over the kept worktree.
    // The one-shot field carries the target seam plus the `from`/`path` facts the handoff
    // note needs; the run ends `aborted` with the `image-reroute` resume cause, and
    // applyRunOutcome schedules it promptly (nextRunAt = now) while planRunStart hands the
    // kept worktree off to a FRESH session on the target.
    const regime = ctx.rerouteRegime ?? "primary";
    const target =
      ctx.config !== undefined ? imageReroute(ctx.config, ctx.role, regime, undefined, null, null, readPiListedModels(ctx.root))
        : null;
    if (target) {
      const from = ctx.runModel ?? target.config.model ?? "the model";
      s.imageReroute = {
        tier: target.tier,
        backend: target.config.agent ?? "pi",
        provider: target.config.provider,
        model: target.config.model,
        thinking: target.config.thinking,
        from,
        path: pi.imageBlind.path,
      };
      s.lastError = `read ${pi.imageBlind.path}, but ${from} cannot read images — rerouting to ${target.tier}`;
      ctx.pending.requeueForResume(s, ctx.userPrompt);
      logEventBestEffort(ctx.root, {
        source: ctx.role,
        type: "image_reroute",
        run: s.runs,
        from,
        to: target.config.model,
        tier: target.tier,
        preflight: false,
      });
      return { result: "aborted", resumeCause: "image-reroute" };
    }
    return unfulfilledError(s, ctx, blindReadFailureMessage(pi, pi.imageBlind.path));
  }
  return undefined;
}

/** The `pi.refused` decision: a refusal is a decision, not a failure — the sentinel and any
 * note it left are the run's verdict (src/verdict/refusal.ts). A refusal contradicted by its
 * own reply is only warned about and falls through to the normal flow: it returns the
 * refusal outcome, or undefined when the refusal is contradicted (keep the work). */
async function refusalArm(ctx: RunVerdictContext): Promise<RunOutcome | undefined> {
  const { pi, state: s } = ctx;
  // A refusal is a decision, not a failure: even when pi's exit was abnormal, the sentinel
  // and any note it left are the run's verdict — classify what it left behind
  // (src/verdict/refusal.ts).
  if (pi.refused) {
    // A refusal contradicted by its own reply — a SUMMARY beside non-markdown work — is
    // surfaced, not obeyed: the work is finished output a discard would destroy, so the
    // normal flow keeps it and the review gate judges it (BUGS.md 2026-09-23).
    const contradicted = await refusalContradiction(ctx.wt, pi.finalText);
    if (contradicted.length > 0) {
      ctx.warn(
        `refusal contradicted by its own reply: SUMMARY beside non-markdown work ` +
          `(${contradicted.slice(0, 3).join(", ")}) — keeping the work; the normal flow judges it`,
      );
    } else {
      return handleRefusal(
        {
          role: ctx.role,
          root: ctx.root,
          mainBranch: ctx.mainBranch,
          turns: ctx.turns,
          modelLine: ctx.modelLine,
          merge: (w, sum) => ctx.merge(w, sum),
        },
        s,
        ctx.wt,
        pi,
      );
    }
  }
  return undefined;
}

/** The failed-dirty decision: a failed run that produced no assistant content of its own did
 * nothing to the worktree. A dirty worktree on such a run is a prior run's work, kept for the
 * next resume; a clean one re-queues the prompt (BUGS.md 2026-10-06). */
function failedRunArm(ctx: RunVerdictContext, changed: boolean): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  // A failed run that produced no assistant content of its own did nothing to the worktree: a
  // 4xx config error, an auth failure, or a dead backend ends on an assistant message_end with
  // empty `content` and stopReason "error" — one completed turn, zero content — so
  // `producedAssistantContent` stays false, while a run that did real work (tool calls, text)
  // before failing sets it true. On a resume the dirty files are the interrupted run's
  // half-done edits, which the abort branch above deliberately refuses to commit; staging them
  // would ship unfinished work under a diff-derived subject and drop the resumable session
  // (BUGS.md 2026-10-06). Keep the worktree and session for the next resume.
  if (!pi.ok && (!changed || !pi.producedAssistantContent)) {
    s.lastError = pi.errorMessage ?? "the agent failed";
    // A dirty worktree on a run that added nothing of its own is a prior run's work: arm the
    // resume so the next run continues that session instead of resetting the edits. A role
    // runner re-queues through requeueForResume, so the resume reclaims exactly this prompt
    // rather than leaving a duplicate for a later fresh run to run again (BUGS.md 2026-09-25);
    // the director never resumes, so its prompt always re-runs fresh. A clean worktree has
    // nothing to carry forward, so the plain re-queue still applies.
    if (changed && ctx.role !== DIRECTOR_ROLE) {
      s.resumePending = true;
      ctx.pending.requeueForResume(s, ctx.userPrompt);
    } else {
      // No work merged, so the request was not fulfilled: re-queue it. A no_change outcome
      // IS fulfillment (a question-type prompt answered without file changes) — never
      // re-queue that, or such prompts would loop forever.
      ctx.pending.requeueUnfulfilled(ctx.userPrompt);
    }
    return { result: "error" };
  }
  return undefined;
}

/** The revision-drop decision: a revision run that declares nothing-to-do drops the rejected
 * change — reset the re-applied diff away, delete the rejected ref, and end no_change
 * (the revise-rejected plan in PLANS.md). */
async function revisionDropArm(ctx: RunVerdictContext): Promise<RunOutcome | undefined> {
  const { pi, state: s } = ctx;
  // A revision run that declares nothing-to-do drops the rejected change (the revise-rejected plan
  // in PLANS.md): the author judged the objections show the change should not exist, so reset the
  // re-applied diff away, delete the rejected ref, and end no_change without staging anything.
  // Guarded on the run's own revisionRound, not state.revision: a dirty user-request run that
  // happens to leave a pending revision untouched must not drop it. Checked before the
  // clean-worktree branch because the re-applied diff can leave the worktree clean — an empty
  // cherry-pick range, or the author reverting the edits while deciding — and the author's
  // NOTHING_TO_DO must end the change anyway, or every later run re-applies the same rejected
  // diff.
  if (pi.nothingToDo && ctx.revisionRound !== undefined && s.revision !== undefined) {
    const { sha } = s.revision;
    s.revision = undefined;
    await resetWorktreeToMain(ctx.wt, ctx.mainBranch);
    await deleteRef(ctx.root, rejectedRefName(ctx.role));
    // The drop's durable effects — the worktree reset, the rejected ref's deletion, and the
    // cleared state — have all taken effect; the event is observability, so an unwritable feed must
    // not end the run as an error and mask a change that really was dropped.
    logEventBestEffort(ctx.root, { source: ctx.role, type: "revision", action: "dropped", round: ctx.revisionRound, sha });
    return { result: "no_change" };
  }
  return undefined;
}

/** The no-change decision: no sentinel anywhere in the reply is either non-compliance or
 * truncation — diagnoseNoChange tells which — with the flow/filed/ci recordings and a
 * summary kept for a prompt-driven (director) question in prose (BUGS.md 2026-10-14). */
function noChangeArm(ctx: RunVerdictContext, changed: boolean): RunOutcome | undefined {
  const { pi, state: s } = ctx;
  if (!changed) {
    // No sentinel anywhere in the reply is either non-compliance or truncation —
    // diagnoseNoChange (src/verdict/no-change.ts) tells which, so the warning event below is
    // diagnosable on its own.
    const diagnosis = diagnoseNoChange(pi);
    warnUndeclaredNoChange(ctx, pi, diagnosis.notes);
    // A cut-off run did real work and was NOT fulfilled: a director prompt goes back
    // to the inbox to rerun fresh; a role runner resumes the just-compacted session
    // next run (see the cutOff handling in run()).
    // A checkpoint abort is unfulfilled work too: it arms no resume — the session was never
    // compacted, so `cutOff` stays false and no resume state may be set — but its prompt still
    // has to come back, or a director run that ended this way discarded the request it
    // dequeued and the issues mirror waited its full 24 h to offer the issue again
    // (BUGS.md 2026-11-22). A cut-off keeps requeueForResume (its role session resumes); a
    // checkpoint abort takes the plain re-queue, so even a per-role prompt (a role runner may
    // carry one) is returned for a fresh run without a resumePromptFile for a session that
    // must never be resumed.
    if (diagnosis.cutOff) ctx.pending.requeueForResume(s, ctx.userPrompt);
    else if (diagnosis.checkpointAborted) ctx.pending.requeueUnfulfilled(ctx.userPrompt);
    recordNoChangeBookkeeping(ctx, pi, diagnosis.cutOff);
    return {
      result: "no_change",
      cutOff: diagnosis.cutOff || undefined,
      summary: noChangeSummary(ctx, pi, diagnosis.cutOff),
      undeclared: (!pi.nothingToDo && !diagnosis.cutOff) || undefined,
    };
  }
  return undefined;
}

/** Warn when a no-change run declared neither a sentinel nor nothing-to-do, so the non-
 * compliance or truncation the diagnosis saw is diagnosable on its own. */
function warnUndeclaredNoChange(
  ctx: RunVerdictContext,
  pi: PiRunResult,
  notes: readonly string[],
): void {
  if (!pi.nothingToDo) {
    ctx.warn(
      `the agent finished without changes and without declaring nothing-to-do` +
        (notes.length ? ` (${notes.join(", ")})` : ""),
    );
  }
}

/** A no-change run's bookkeeping: the qa flow, the filed feedback ledger entry and the ci
 * parity coverage, each recorded only when its observer saw it and the run was not cut off. */
function recordNoChangeBookkeeping(
  ctx: RunVerdictContext,
  pi: PiRunResult,
  cutOff: boolean,
): void {
  // A cut-off run did real work but was truncated before declaring its outcome: the FLOW
  // line it left mid-stream is not a finished verdict, so recording it would advance the
  // rotation past a check that did not complete. Only a run that was not cut off records.
  if (ctx.flow && !cutOff) {
    // The ledger only orders the qa menu, so a failed write warns rather than failing the run.
    recordDismissedFlow(
      ctx,
      ctx.root,
      ctx.flow.flow,
      ctx.flow.result,
      extractSummary(pi.finalText) ?? undefined,
    );
  }
  // A fulfilled feedback run that filed records its per-install ledger entry and logs the
  // issue_filed event so the filing is visible in the operator's activity feed. Recording is
  // bookkeeping that never fails the run: a failed ledger write warns and the no_change
  // outcome stands. A cut-off run records nothing — truncation is not a filing the run
  // declared (the same guard the FLOW line carries).
  if (ctx.filed && !cutOff) {
    recordDismissedFiling(ctx, ctx.root, ctx.filed);
  }
  // A fulfilled ci run that declared its coverage records it in the parity ledger so the
  // next fresh session's block knows what the last run covered (part 3/3). The ledger is
  // bookkeeping that never fails the run: a failed write warns and the no_change outcome
  // stands. A cut-off run records nothing — truncation is not a coverage the run declared.
  if (ctx.ci && !cutOff) {
    try {
      recordParity(ctx.root, ctx.ci.sha, ctx.ci.result);
    } catch (err) {
      ctx.warn(`ci parity not recorded: ${errorMessage(err)}`);
    }
  }
  // A fulfilled ci run that checked the hosted CI records its verdict in the remote-CI ledger
  // (plans/remote-ci.md "The ledger"). Recorded like the filing above — the record is what
  // GitHub reported on a pushed sha, which this no-change run cannot have made false. A
  // cut-off run records nothing: truncation is not a verdict the run declared.
  if (ctx.remote && !cutOff) {
    recordDismissedRemote(ctx, ctx.root, ctx.remote);
  }
}

/** A prompt-driven (director) run that answers a question in prose ends `no_change` with
 * no SUMMARY block, so its reply would be lost — the dashboard reads a bare "No change"
 * and the feed carries nothing (BUGS.md 2026-10-14). Keep the prose above the sentinel as
 * the run's summary so `lastSummary` and the run_end event show the answer where the
 * operator asked the question. A role runner's bare nothing-to-do stays summary-less. */
function noChangeSummary(
  ctx: RunVerdictContext,
  pi: PiRunResult,
  cutOff: boolean,
): string | undefined {
  return ctx.userPrompt !== null && !cutOff
    ? (extractNoChangeAnswer(pi.finalText) ?? undefined)
    : undefined;
}
