/** The no-decision question sweep (PLANS.md's No-decision mode part 3/3): the director runs on
 * inbox demand, so a question a role posts would otherwise wait for the next operator prompt.
 * With `autoDecide` on, a finished role run whose worktree QUESTIONS.md holds an open question
 * main's committed copy does not carry queues exactly one director prompt — fixed framing
 * naming the new questions' titles — through the same injectable queue seam applyDirectorRequest
 * uses, so the director answers them on its next run.
 *
 * Loop safety: the director's answer run only moves entries out of `## Open`, so its own edits
 * never add a title main's copy lacks and it never re-triggers; the caller (run-verdict.ts)
 * additionally excludes the director role, so a director run that files a question for the
 * operator never wakes the director for its own entry. A queued prompt is fresh demand, not a
 * self-requeue: the director's inbox gate runs it immediately, subject to min-run-interval. */
import path from "node:path";
import type { TumwaterConfig } from "../config/config-schema.js";
import { readRegularTextOrNull } from "../files/files.js";
import { gitTry } from "../git/git-run.js";
import { openQuestionsFromText } from "../backlog/backlog.js";
import { submitRolePrompt } from "./inbox-submit.js";
import { DIRECTOR_ROLE } from "../roles/roles.js";
import { errorMessage } from "../text/text.js";
import { fitBody } from "./director-request.js";

/** The fixed framing around the sweep prompt: the preamble says why a director prompt is
 * queued and that no-decision mode is on; the ask gives the director its two mechanics — pick
 * the choice for each named question and record the decision under the routing rule for an
 * answer to an open question — so the prompt works with or without the standing
 * no-decision-mode block part 2/3 adds to the director's prompt. */
const SWEEP_PREAMBLE =
  "No-decision mode is on: a finished role run added open questions to QUESTIONS.md that main's copy does not carry yet. Decide them yourself instead of waiting for the user:";
const SWEEP_ASK =
  "For each question listed above, pick the choice that moves the work forward (normally the asker's recommendation), then answer it under your routing rule for an answer to an open question: move the entry from QUESTIONS.md's ## Open to ## Answered, recording the decision with today's date and that you decided under no-decision mode, and apply or route any follow-on work the answer implies.";

/** The fixed framing overhead: the preamble and ask plus the four newlines between the three
 * parts. The body must fit under DIRECTOR_PROMPT_MAX_CHARS (fitBody enforces the cap) so the
 * composed prompt always rides under it. */
const SWEEP_FRAMING_OVERHEAD = SWEEP_PREAMBLE.length + SWEEP_ASK.length + 4;

/** The queue seam this module enqueues through: submitRolePrompt by default (which validates
 * the length cap and logs the `prompt_enqueued` event under director). Injectable only so the
 * tests drive it with a fake queue, the same seam director-request.ts uses. */
type QueueFn = typeof submitRolePrompt;

/** Queue one director prompt when a finished run's worktree left an open question in its
 * QUESTIONS.md that main's committed copy does not carry. Returns null when `autoDecide` is not
 * true or no title says a question was added — the common case for every run that touched
 * nothing.
 * Otherwise the new questions' titles (the worktree's titles main's copy does not carry, an
 * ellipsized title list under DIRECTOR_PROMPT_MAX_CHARS with the visible over-cap note) are
 * composed into the fixed framing and queued, and the result is `{ queued: true }`, or
 * `{ error }` when the queue threw — the caller warns on the error and never blocks staging.
 *
 * Both counts go through one fence-aware `## Open` parse (backlog.ts's openQuestionsFromText,
 * the same parse the on-disk readers use). Main's copy is read through the harness's git
 * (`git show <mainBranch>:QUESTIONS.md`); an unreadable or missing main copy counts 0, and the
 * worktree's copy reads through the lstat-guarded reader (INV-G3's prompt-input policy, the
 * same one cachedTextByStat applies to every other QUESTIONS.md read): a missing, unreadable,
 * or symlinked worktree file reads as absent, so a run whose QUESTIONS.md vanished or was
 * swapped for a symlink pointing outside the worktree never queues — an outside file's
 * questions never ride the sweep prompt into the director. */
export async function queueSweepIfQuestionsAdded(
  root: string,
  wt: string,
  mainBranch: string,
  config: TumwaterConfig,
  queue: QueueFn = submitRolePrompt,
): Promise<{ queued: true } | { error: string } | null> {
  if (!config.autoDecide) return null;
  // The worktree's copy: the run's own QUESTIONS.md edit, uncommitted at verdict time.
  const wtTitles = openQuestionsFromText(readRegularTextOrNull(path.join(wt, "QUESTIONS.md")) ?? "");
  // Main's committed copy through the harness's git: null (unreadable, missing branch, or no
  // such file on main) reads as no questions, so a repo whose main lacks the file still
  // sweeps the worktree's questions.
  const mainText = (await gitTry(wt, "show", `${mainBranch}:QUESTIONS.md`)) ?? "";
  const mainTitles = openQuestionsFromText(mainText);
  // The gate reads the titles, not the counts: a title main's copy does not carry was added by
  // this run's edits even when a concurrent merge raised main's count to tie it (the worktree
  // never re-syncs mid-run), or the run answered one question and asked another, which ties too.
  // The degenerate fallback (all of the worktree's titles) covers a count up with no new title —
  // a duplicate title on both sides — so the prompt still names what to answer.
  const mainSet = new Set(mainTitles);
  const added = wtTitles.filter((title) => !mainSet.has(title));
  if (added.length === 0 && wtTitles.length <= mainTitles.length) return null;
  const named = added.length === 0 ? wtTitles : added;
  const body = named.map((title) => `- ${title}`).join("\n");
  try {
    queue(
      root,
      DIRECTOR_ROLE,
      `${SWEEP_PREAMBLE}\n\n${fitBody(body, SWEEP_FRAMING_OVERHEAD)}\n\n${SWEEP_ASK}`,
    );
  } catch (err) {
    return { error: errorMessage(err) };
  }
  return { queued: true };
}
