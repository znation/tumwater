/** The actions half of `tumwater paseo control` (plans/paseo-plugin.md part 1b/13): the
 * pause, resume, wake, stop, abort and answer controls the Command Center and question
 * cards run, served as `{ contract, ok, message }` over the contract part 1a/13 opened.
 * Every action runs the same non-exiting core the dashboard and `tumwater questions answer`
 * use (`pauseTeam`, `resumeTeam`, `requestWakeOutcome`, `requestAbortAll`, `stopTeamNow`,
 * `tryAnswerQuestion` + `wakeQuestionAskerGuarded`) and answers with the same sentences the CLI
 * prints — no core here exits the process, so a refusal comes back as `ok: false` with its
 * wording as data. */

import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { answerRefusalMessage, tryAnswerQuestion } from "../backlog/backlog-question-answer.js";
import { loadConfig } from "../config/config.js";
import {
  markerApplyNote,
  NO_HARNESS_ERROR,
  requestAbortAll,
  requestWakeOutcome,
  stopTeamNow,
  wakeFailureClause,
  wakeQuestionAskerGuarded,
} from "../operator/operator-intent.js";
import { stampedSubject } from "../run/commit-message.js";
import { pausedRoles, pauseTeam, resumeTeam } from "../team/team-state.js";
import { agree, teamResumePhrase } from "../text/phrases.js";
import { errorMessage } from "../text/text.js";
import { rolledBackSentence } from "../terminal.js";

/** The actions `tumwater paseo control --action <a>` runs. */
export type PaseoControlAction = "pause" | "resume" | "wake" | "stop" | "abort" | "answer";

/** Every action name the CLI parser accepts (the CLI checks against this list). */
export const PASEO_CONTROL_ACTIONS: readonly string[] = [
  "pause",
  "resume",
  "wake",
  "stop",
  "abort",
  "answer",
];

/** Whether `value` names a control action. */
export function isPaseoControlAction(value: string): value is PaseoControlAction {
  return PASEO_CONTROL_ACTIONS.includes(value);
}

/** One action's answer: whether it succeeded, and the sentence the CLI would print. */
interface PaseoControlResult {
  ok: boolean;
  message: string;
}

/** Run one control action over `root`. A core that throws (an unreadable config, a filesystem
 * failure) comes back as `ok: false` with its sentence — the plugin prints `message` as is,
 * so no path here reaches `fail()` or an unhandled throw. The answer action's `expectedTitle`
 * is the optional seen-title guard the CLI's `--expect-title` carries: a position now holding
 * another question refuses with the shared moved sentence, writing nothing. */
export async function runPaseoControlAction(
  root: string,
  action: PaseoControlAction,
  question: number | null,
  decision: string | null,
  expectedTitle?: string,
): Promise<PaseoControlResult> {
  try {
    switch (action) {
      case "pause":
        return pauseResult(root);
      case "resume":
        return resumeResult(root);
      case "wake":
        return wakeResult(root);
      case "stop":
        return stopResult(root);
      case "abort":
        return abortResult(root);
      case "answer":
        return await answerResult(root, question ?? 0, decision ?? "", expectedTitle);
    }
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}

/** `pause`: the CLI's team-pause confirmation (pauseTeamGroup's sentence with no `--for`
 * or `--reason` to fill), or "already paused" — the idempotent no-op the CLI prints — with
 * `ok: true` either way: the pause is standing after the call in both cases. */
function pauseResult(root: string): PaseoControlResult {
  if (!pauseTeam(root)) return { ok: true, message: "already paused" };
  const { when, tail } = markerApplyNote(root);
  return {
    ok: true,
    message:
      `team paused — roles start no new runs${when} ` +
      `(current runs finish; the director keeps running your messages)${tail}`,
  };
}

/** `resume`: the CLI's team-resume confirmation, naming the roles still individually paused
 * the way cmdResume does, or "not paused" — `ok: true` either way: no team marker stands
 * after the call in both cases. */
function resumeResult(root: string): PaseoControlResult {
  if (!resumeTeam(root)) return { ok: true, message: "not paused" };
  const { when, tail } = markerApplyNote(root);
  const still = pausedRoles(root);
  const roleNote =
    still.length > 0
      ? ` (${still.join(", ")} ${agree(still.length, "is", "are")} still individually paused` +
        ` — \`tumwater resume --role <id>\` lifts each)`
      : "";
  return { ok: true, message: `${teamResumePhrase()}${when}${roleNote}${tail}` };
}

/** `wake` for every configured role — the bare `tumwater wake` target list (targetRoles'
 * default) — through requestWakeOutcome's own confirmation, the sentence the CLI prints. */
function wakeResult(root: string): PaseoControlResult {
  const roles = Object.keys(loadConfig(root).roles);
  const { message } = requestWakeOutcome(root, roles);
  return { ok: true, message };
}

/** `stop`: the same three readings `tumwater stop` branches on — the signal asked for is
 * `ok: true`; a pid that died before the signal and nothing running are `ok: false`, with
 * the CLI's own sentences (cmdStop's prose). */
function stopResult(root: string): PaseoControlResult {
  const stopped = stopTeamNow(root);
  if (stopped === "signalled")
    return {
      ok: true,
      message: "stop requested — the team finishes current work, then stops (the same path as Ctrl+C)",
    };
  if (stopped === "gone")
    return { ok: false, message: "the orchestrator exited before the stop signal arrived — nothing is running" };
  return { ok: false, message: NO_HARNESS_ERROR };
}

/** `abort`: the team-wide twin of `tumwater abort --all` — `requestAbortAll`'s own
 * confirmation over a live team, or its two refusals (nothing running, no enabled roles)
 * as `ok: false` data, never a throw. */
function abortResult(root: string): PaseoControlResult {
  const outcome = requestAbortAll(root);
  if (!outcome.ok) return { ok: false, message: outcome.error };
  return { ok: true, message: outcome.message };
}

/** `answer`: record the decision on the nth open question, commit QUESTIONS.md the way
 * `tumwater questions answer` and ACP's `/answer` do, and wake the asking role — the CLI's
 * confirmation plus the wake sentence. A missing, fenced or moved question — with an
 * `expectedTitle`, a position whose title is not the one the caller saw — answers
 * `ok: false` with the shared answerRefusalMessage sentence as data, never a throw. A
 * commit that failed rolls QUESTIONS.md back to HEAD and answers `ok: false` with the
 * rolled-back sentence, waking no role. */
async function answerResult(
  root: string,
  n: number,
  rawDecision: string,
  expectedTitle?: string,
): Promise<PaseoControlResult> {
  const outcome = tryAnswerQuestion(root, n, rawDecision, expectedTitle);
  if (outcome.status !== "answered")
    return { ok: false, message: answerRefusalMessage(n, outcome) };
  const committed = await commitOperatorBacklogEdit(
    root,
    "QUESTIONS.md",
    stampedSubject("operator", `Answer question: ${outcome.title}`), // vocabulary-ok: the commit prefix stays tumwater(operator):
  );
  if (!committed)
    return {
      ok: false,
      message: rolledBackSentence(
        "Answer",
        "QUESTIONS.md",
        `the answer is discarded; question ${n} is still open, redo it.`,
      ),
    };
  const { wake, failure } = wakeQuestionAskerGuarded(root, outcome.title);
  return {
    ok: true,
    message:
      `answered question ${n}: ${outcome.title} — moved to ## Answered` +
      (wake === null ? "" : ` — ${wake}`) +
      (failure === null ? "" : ` — ${wakeFailureClause(failure)}`),
  };
}
