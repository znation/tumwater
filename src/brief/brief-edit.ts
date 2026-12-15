import fs from "node:fs";
import path from "node:path";
import { BRIEF_TEXT_MAX_CHARS, NO_BRIEF_MESSAGE, PROMPT_END, PROMPT_START, briefPath, replaceBriefText } from "./brief.js";
import { commitOperatorBacklogEdit } from "../backlog/backlog-commit.js";
import { withPrimaryWorktreeLock } from "../concurrency/lock.js";
import { loadConfigSafe } from "../config/config.js";
import { currentBranch, targetBranch } from "../git/git.js";
import { writeTextAtomic } from "../files/files.js";
import { stampedSubject } from "../run/commit-message.js";
import { BRIEF_MARKER_REFUSAL, PREFILL_REASON } from "../text/phrases.js";
import { tooLongMessage } from "../text/text.js";

/** The outcome of replacing the brief text: a refusal's message, or the brief file's
 * basename with whether the text changed, whether that change was committed, and the
 * branch the commit landed on (null when nothing was committed). */
type BriefEditOutcome =
  | { ok: false; error: string }
  | { ok: true; file: string; changed: boolean; committed: boolean; branch: string | null };

/** Replace the brief text with `text` under the checks init applies (non-empty, at most
 * BRIEF_TEXT_MAX_CHARS, no prompt marker), write it under the primary-worktree lock, and
 * commit that one file on the branch the commit guard accepts — the configured base branch
 * when set, else the branch the primary checkout holds. The one writer behind `tumwater
 * brief --file` and the dashboard's Settings card, so the two cannot drift. */
export async function editBriefText(root: string, text: string): Promise<BriefEditOutcome> {
  const prompt = text.trim();
  if (prompt === "") return { ok: false, error: "the new brief is empty" };
  if (prompt.length > BRIEF_TEXT_MAX_CHARS)
    return { ok: false, error: tooLongMessage("the new brief", prompt.length, BRIEF_TEXT_MAX_CHARS, PREFILL_REASON) };
  if (prompt.includes(PROMPT_START) || prompt.includes(PROMPT_END))
    return { ok: false, error: `the new brief ${BRIEF_MARKER_REFUSAL}` };
  const file = briefPath(root);
  if (file === null) return { ok: false, error: NO_BRIEF_MESSAGE };
  const name = path.basename(file);
  const changed = withPrimaryWorktreeLock(root, (): boolean | string => {
    const current = fs.readFileSync(file, "utf8");
    const next = replaceBriefText(current, prompt);
    if (next === null) return `${name} no longer carries a prompt block`;
    if (next === current) return false;
    writeTextAtomic(file, next);
    return true;
  });
  if (typeof changed === "string") return { ok: false, error: changed };
  const committed = changed && (await commitOperatorBacklogEdit(root, name, stampedSubject("operator", "Edit brief"))); // vocabulary-ok: commit prefix stays
  // The commit landed on the branch the guard accepted — not always "main": with no baseBranch
  // configured it is the branch the primary checkout holds — so name that branch, never the
  // literal "main" the checkout may not be on.
  const branch = committed
    ? targetBranch(loadConfigSafe(root).config?.baseBranch, await currentBranch(root))
    : null;
  // A commit that fails is rolled back by commitOperatorBacklogEdit, so on disk the brief is
  // unchanged: report changed accordingly (nothing persisted) instead of claiming the edit landed.
  return { ok: true, file: name, changed: changed && committed, committed, branch };
}
